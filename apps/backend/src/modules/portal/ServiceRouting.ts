import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type { RequestGovernancePolicy, ServiceRoutingRule } from "@ticket-management/shared";
import { activeRole } from "../integrations/IntegrationAccess";

export function defaultRouting(formId: string): ServiceRoutingRule {
    return { formId, mode: "fixed", candidateIds: [], followupMinutes: null, revision: 0 };
}
export function routingFrom(row: RowDataPacket | undefined, formId: string): ServiceRoutingRule {
    if (!row || row.mode == null) return defaultRouting(formId);
    return {
        formId,
        mode: row.mode,
        candidateIds: row.candidate_ids,
        followupMinutes: row.followup_minutes == null ? null : Number(row.followup_minutes),
        revision: Number(row.rule_revision ?? row.revision),
    };
}

// The caller holds workspace SHARE + form UPDATE, serializing portal submissions for this service.
export async function chooseServiceReviewer(
    db: PoolConnection,
    space: string,
    formId: string,
    defaultReviewer: string,
    requester: string,
    policy: RequestGovernancePolicy,
) {
    const [[row]] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM service_routing_rules WHERE form_id=?",
        [formId],
    );
    const rule = routingFrom(row, formId);
    if (rule.mode === "fixed") return { reviewer: defaultReviewer, reason: "fixed" as const, rule };
    const eligible: string[] = [];
    for (const id of rule.candidateIds) {
        if (id === requester || policy.approverIds.includes(id)) continue;
        const role = await activeRole(db, space, id, true);
        if (role && role !== "viewer") eligible.push(id);
    }
    if (!eligible.length) return { reviewer: defaultReviewer, reason: "fallback" as const, rule };
    const [counts] = await db.execute<RowDataPacket[]>(
        `SELECT r.reviewer_id,COUNT(*) n,MAX(r.created_at) last_received
        FROM portal_requests p JOIN request_submissions r ON r.id=p.request_id
        JOIN tickets t ON t.id=r.ticket_id AND t.deleted_at IS NULL
        LEFT JOIN request_governance g ON g.request_id=r.id
        WHERE r.form_id=? AND t.workspace_id=? AND t.status<>'completed' AND COALESCE(g.approval_state,'none')<>'rejected'
        AND r.reviewer_id IN (${eligible.map(() => "?").join(",")}) GROUP BY r.reviewer_id`,
        [formId, space, ...eligible],
    );
    const byId = new Map(counts.map((r) => [String(r.reviewer_id), r]));
    // Break load ties by least recently received assignment (then configured order).
    eligible.sort(
        (a, b) =>
            Number(byId.get(a)?.n ?? 0) - Number(byId.get(b)?.n ?? 0) ||
            Number(new Date(byId.get(a)?.last_received ?? 0)) -
                Number(new Date(byId.get(b)?.last_received ?? 0)),
    );
    return { reviewer: eligible[0], reason: "balanced" as const, rule };
}

export async function snapshotServiceOperations(
    db: PoolConnection,
    request: string,
    policy: RequestGovernancePolicy,
    route: Awaited<ReturnType<typeof chooseServiceReviewer>>,
) {
    await db.execute(
        "INSERT INTO service_routing_results(request_id,reason,rule_revision) VALUES (?,?,?)",
        [request, route.reason, route.rule.revision],
    );
    const delay = route.rule.followupMinutes,
        contact = policy.sla?.escalationUserId;
    if (!delay || !contact) return;
    // The SLA deadline and the second-level contact are snapshotted, never changed retroactively.
    await db.execute(
        `INSERT INTO service_followups(request_id,kind,target_user_id,due_ms)
        SELECT request_id,'response',?,response_due_ms+? FROM request_governance WHERE request_id=? AND response_due_ms IS NOT NULL
        UNION ALL
        SELECT request_id,'resolution',?,resolution_due_ms+? FROM request_governance WHERE request_id=? AND resolution_due_ms IS NOT NULL`,
        [contact, delay * 60000, request, contact, delay * 60000, request],
    );
}
