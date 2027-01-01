import { portalEvent } from "../portal/PortalEvents";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type {
    ApprovalStep,
    RequestGovernancePolicy,
    RequestGovernanceDetail,
    RequestGovernanceSummary,
    SlaClock,
    Status,
} from "@ticket-management/shared";
import { HttpError } from "../../http";
import { activeRole, isManager } from "../integrations/IntegrationAccess";
import { addBusinessMinutes, clockState } from "./RequestGovernancePolicy";

export async function databaseNow(db: PoolConnection): Promise<number> {
    const [[row]] = await db.query<RowDataPacket[]>("SELECT UNIX_TIMESTAMP(NOW(3))*1000 AS ms");
    return Number(row.ms);
}

export async function validatePolicyMembers(
    db: PoolConnection,
    space: string,
    policy: RequestGovernancePolicy,
) {
    for (const id of new Set([
        ...policy.approverIds,
        ...(policy.sla?.escalationUserId ? [policy.sla.escalationUserId] : []),
    ])) {
        const role = await activeRole(db, space, id, true);
        if (!role || role === "viewer")
            throw new HttpError(
                409,
                "Approvers and escalation contacts must be active Space members with write access",
            );
    }
}

export async function notifyRequest(
    db: PoolConnection,
    ticket: string,
    space: string,
    recipient: string,
    body: string,
    key: string,
) {
    if (!(await activeRole(db, space, recipient, true))) return;
    // Never send an approval or SLA alert to a user whose current ticket access was revoked.
    await db.execute(
        `INSERT IGNORE INTO notifications(user_id,type,ticket_id,title,body,dedupe_key)
        SELECT ?,'ticket_updated',t.id,LEFT(CONCAT('Request: ',t.title),500),?,?
        FROM tickets t WHERE t.id=? AND t.deleted_at IS NULL AND tm_can_view_ticket(t.id,?)=1`,
        [recipient, body, key, ticket, recipient],
    );
}

export async function initializeGovernance(
    db: PoolConnection,
    space: string,
    request: string,
    ticket: string,
    requester: string,
    reviewer: string,
    policy: RequestGovernancePolicy,
    owner = requester,
) {
    if (!policy.approverIds.length && !policy.sla) return;
    const steps: ApprovalStep[] = [];
    for (const userId of policy.approverIds) {
        const [[u]] = await db.execute<RowDataPacket[]>("SELECT full_name FROM users WHERE id=?", [
            userId,
        ]);
        steps.push({ userId, name: u.full_name, decision: null, decidedAt: null, comment: "" });
    }
    const recipients = new Set([
        ...policy.approverIds,
        ...(policy.sla?.escalationUserId ? [policy.sla.escalationUserId] : []),
    ]);
    // The form states explicitly who will receive read access. Do not upgrade approvers to editors.
    for (const member of recipients) {
        if (member === requester || member === reviewer) continue;
        await db.execute("UPDATE tickets SET visibility='shared' WHERE id=?", [ticket]);
        await db.execute(
            "INSERT INTO ticket_shares(ticket_id,shared_with_user_id,permission,shared_by) VALUES (?,?,'view',?)",
            [ticket, member, owner],
        );
    }
    const now = await databaseNow(db);
    const sla = policy.sla;
    const deadline = (minutes: number) => addBusinessMinutes(now, minutes, sla?.calendar ?? null);
    await db.execute(
        `INSERT INTO request_governance(request_id,policy,approval_steps,approval_state,current_approver_id,
                                        response_due_ms,response_warn_ms,resolution_due_ms,resolution_warn_ms)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [
            request,
            JSON.stringify(policy),
            JSON.stringify(steps),
            steps.length ? "pending" : "none",
            steps[0]?.userId ?? null,
            sla ? deadline(sla.responseMinutes) : null,
            sla ? deadline(sla.responseMinutes - sla.warningMinutes) : null,
            sla ? deadline(sla.resolutionMinutes) : null,
            sla ? deadline(sla.resolutionMinutes - sla.warningMinutes) : null,
        ],
    );
    if (steps[0])
        await notifyRequest(
            db,
            ticket,
            space,
            steps[0].userId,
            "Your approval is required. Open Requests → Request queue → My approvals.",
            "approval-step-0",
        );
}

export function governanceSummary(
    r: RowDataPacket,
    user: string,
    role: string,
): RequestGovernanceSummary | null {
    if (!r.approval_state) return null;
    const rejected = r.approval_state === "rejected";
    const now = Number(r.clock_ms ?? Date.now());
    function clock(kind: "response" | "resolution"): SlaClock | null {
        if (r[kind + "_due_ms"] == null) return null;
        const due = Number(r[kind + "_due_ms"]),
            warning = Number(r[kind + "_warn_ms"]);
        const finished = r[kind + "_finished_ms"] == null ? null : Number(r[kind + "_finished_ms"]);
        return {
            dueAt: new Date(due).toISOString(),
            warningAt: new Date(warning).toISOString(),
            finishedAt: finished === null ? null : new Date(finished).toISOString(),
            state: clockState(due, warning, finished, rejected, now),
        };
    }
    return {
        approvalState: r.approval_state,
        currentApproverId: r.current_approver_id,
        canDecide:
            r.approval_state === "pending" &&
            r.current_approver_id === user &&
            r.requester_id !== user &&
            role !== "viewer",
        response: clock("response"),
        resolution: clock("resolution"),
    };
}
export function governanceDetail(
    r: RowDataPacket,
    user: string,
    role: string,
): RequestGovernanceDetail | null {
    const summary = governanceSummary(r, user, role);
    return summary
        ? {
              ...summary,
              steps: r.approval_steps,
              policy: r.policy,
              canReassign:
                  summary.approvalState === "pending" &&
                  isManager(role) &&
                  Boolean(r.can_edit) &&
                  r.requester_id !== user,
          }
        : null;
}

// Every supported ticket status mutation uses TicketService. Ticket lock is held first.
export async function enforceRequestApproval(db: PoolConnection, ticket: string, target: Status) {
    if (target === "open") return;
    const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT g.approval_state FROM request_governance g JOIN request_submissions r ON r.id=g.request_id WHERE r.ticket_id=? FOR UPDATE",
        [ticket],
    );
    if (rows[0]?.approval_state === "pending" || rows[0]?.approval_state === "rejected")
        throw new HttpError(
            409,
            rows[0].approval_state === "pending"
                ? "Request approval is required before leaving Open"
                : "This request was rejected. Submit a new request instead.",
        );
}
export async function finishResolution(db: PoolConnection, ticket: string) {
    await db.execute(
        `UPDATE request_governance g JOIN request_submissions r ON r.id=g.request_id
            SET g.resolution_finished_ms=UNIX_TIMESTAMP(NOW(3))*1000
         WHERE r.ticket_id=? AND g.resolution_due_ms IS NOT NULL AND g.resolution_finished_ms IS NULL AND g.approval_state<>'rejected'`,
        [ticket],
    );
}
export async function finishResponse(db: PoolConnection, request: string) {
    await db.execute(
        `UPDATE request_governance SET response_finished_ms=UNIX_TIMESTAMP(NOW(3))*1000
         WHERE request_id=? AND response_due_ms IS NOT NULL AND response_finished_ms IS NULL AND approval_state<>'rejected'`,
        [request],
    );
}

export async function decideApproval(
    db: PoolConnection,
    r: RowDataPacket,
    space: string,
    user: string,
    decision: "approved" | "rejected",
    comment: string,
    expectedStep: number,
) {
    if (r.approval_state !== "pending" || r.current_approver_id !== user || r.requester_id === user)
        throw new HttpError(403, "Only the current approver can decide this request");
    const steps = r.approval_steps as ApprovalStep[];
    const index = steps.findIndex((s) => s.decision === null);
    if (index !== expectedStep || steps[index]?.userId !== user)
        throw new HttpError(409, "Approval has changed. Reload.");
    steps[index] = {
        ...steps[index],
        decision,
        comment,
        decidedAt: new Date(await databaseNow(db)).toISOString(),
    };
    const next = decision === "approved" ? steps[index + 1] : undefined;
    const state = next ? "pending" : decision;
    await db.execute(
        "UPDATE request_governance SET approval_steps=?,approval_state=?,current_approver_id=? WHERE request_id=?",
        [JSON.stringify(steps), state, next?.userId ?? null, r.id],
    );
    await db.execute(
        "INSERT INTO ticket_activity(ticket_id,actor_id,action,changes) VALUES (?,?,'updated',JSON_OBJECT('request_approval',?, 'step',?))",
        [r.ticket_id, user, decision, index + 1],
    );
    if (next)
        await notifyRequest(
            db,
            r.ticket_id,
            space,
            next.userId,
            "Your approval is required. Open Requests → Request queue → My approvals.",
            "approval-step-" + (index + 1),
        );
    if (!next) await portalEvent(db, r.id, decision);
    if (!next)
        for (const recipient of new Set<string>([r.requester_id, r.reviewer_id])) {
            if (recipient !== user)
                await notifyRequest(
                    db,
                    r.ticket_id,
                    space,
                    recipient,
                    decision === "approved"
                        ? "Request approved. Work may now proceed."
                        : "Request rejected. Open the request details for the decision.",
                    "approval-final",
                );
        }
}
