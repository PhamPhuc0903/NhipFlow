import { chooseServiceReviewer, snapshotServiceOperations } from "../portal/ServiceRouting";
import { portalEvent } from "../portal/PortalEvents";
import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type {
    RequestForm,
    RequestEntry,
    RequestDetail,
    RequestField,
    RequestGovernancePolicy,
    RequestSubmissionInput,
    ApprovalStep,
} from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { HttpError, uuid } from "../../http";
import { recordAudit } from "../production/AuditService";
import { limitAccount } from "../auth/AuthSecurity";
import { activeRole, requireRole, isManager } from "../integrations/IntegrationAccess";
import {
    lockWorkspace,
    currentStage,
    workflowFromRow,
} from "../spaceWorkflows/SpaceWorkflowService";
import { createTicketInTransaction, getTicket, inTransaction } from "../tickets/TicketService";
import { requireCustomer } from "../portal/PortalAccess";
import { emptyPolicy } from "./RequestGovernancePolicy";
import {
    decideApproval,
    finishResponse,
    governanceDetail,
    governanceSummary,
    initializeGovernance,
    notifyRequest,
    validatePolicyMembers,
} from "./RequestGovernanceService";
import { apiPriority, apiStatus } from "../tickets/TicketLabels";
import {
    parseForm,
    parseSubmission,
    revision,
    submissionHash,
    validateAnswers,
} from "./RequestValidation";

export const requestRoutes = Router();
const base = "/spaces/:space";
type Db = PoolConnection | typeof pool;
function form(r: RowDataPacket): RequestForm {
    return {
        id: r.id,
        name: r.name,
        description: r.description,
        reviewerId: r.reviewer_id,
        reviewerName: r.reviewer_name,
        priority: r.priority,
        enabled: Boolean(r.enabled),
        revision: Number(r.revision),
        fields: r.fields,
        governance: r.governance_policy ?? emptyPolicy(),
    };
}
async function readForm(db: Db, space: string, id: string, lock = false) {
    const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT f.*,u.full_name reviewer_name FROM request_forms f JOIN users u ON u.id=f.reviewer_id WHERE f.workspace_id=? AND f.id=?" +
            (lock ? " FOR UPDATE" : ""),
        [space, id],
    );
    if (!rows[0]) throw new HttpError(404, "Request form not found");
    return rows[0];
}
async function checkReviewer(db: Db, space: string, id: string) {
    const role = await activeRole(db, space, id, true);
    if (!role || role === "viewer")
        throw new HttpError(409, "Choose an active Space member with write access as the reviewer");
}
function canTriage(r: RowDataPacket, user: string, role: string) {
    return (
        role !== "viewer" &&
        (r.requester_id !== user || r.reviewer_id === user) &&
        Boolean(r.can_edit)
    );
}
function entry(r: RowDataPacket, user: string, role: string): RequestEntry {
    const status = apiStatus(r.status);
    return {
        id: r.id,
        formId: r.form_id,
        formName: r.form_name,
        ticketId: r.ticket_id,
        title: r.title,
        requesterName: r.requester_name,
        reviewerName: r.reviewer_name,
        status,
        priority: apiPriority(r.priority),
        stageLabel: currentStage(workflowFromRow(r), r.workflow_stage_id, status).label,
        createdAt: r.created_at,
        reviewedAt: r.reviewed_at,
        reviewedBy: r.reviewed_by_name,
        canReview: canTriage(r, user, role),
        mine: r.requester_id === user,
        governance: governanceSummary(r, user, role),
        portal: Boolean(r.portal_id),
    };
}
const queueFrom = `FROM request_submissions r JOIN request_forms f ON f.id=r.form_id
 JOIN tickets t ON t.id=r.ticket_id AND t.workspace_id=f.workspace_id AND t.deleted_at IS NULL
 JOIN users u ON u.id=r.requester_id JOIN users v ON v.id=r.reviewer_id
 LEFT JOIN users rb ON rb.id=r.reviewed_by
 LEFT JOIN request_governance g ON g.request_id=r.id
 LEFT JOIN portal_requests pr ON pr.request_id=r.id
 LEFT JOIN space_status_workflows wf ON wf.workspace_id=t.workspace_id
 WHERE f.workspace_id=? AND tm_can_view_ticket(t.id,?)=1`;
const selectQueue =
    `SELECT r.id,r.form_id,r.form_name,r.ticket_id,r.requester_id,r.reviewer_id,
            r.submitted_title,r.description,r.answers,t.title,t.status,t.priority,t.workflow_stage_id,
            pr.request_id portal_id,g.*,UNIX_TIMESTAMP(NOW(3))*1000 clock_ms,
            wf.definition workflow_definition,wf.revision workflow_revision,
            u.full_name requester_name,v.full_name reviewer_name,rb.full_name reviewed_by_name,
            DATE_FORMAT(r.created_at,'%Y-%m-%dT%H:%i:%s') created_at,
            DATE_FORMAT(r.reviewed_at,'%Y-%m-%dT%H:%i:%s') reviewed_at,
            (t.created_by=? OR (t.visibility='shared' AND EXISTS(SELECT 1 FROM ticket_shares s
                                                                 WHERE s.ticket_id=t.id AND s.shared_with_user_id=? AND s.permission='edit' AND s.deleted_at IS NULL))) can_edit ` +
    queueFrom;
async function readEntry(
    db: Db,
    space: string,
    id: string,
    user: string,
    role: string,
): Promise<RequestDetail> {
    const [rows] = await db.execute<RowDataPacket[]>(selectQueue + " AND r.id=?", [
        user,
        user,
        space,
        user,
        id,
    ]);
    const r = rows[0];
    if (!r) throw new HttpError(404, "Request not found");
    return {
        ...entry(r, user, role),
        submittedTitle: r.submitted_title,
        description: r.description,
        answers: r.answers,
        governance: governanceDetail(r, user, role),
    };
}

requestRoutes.get(base + "/forms", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = String(res.locals.userId);
    const role = await requireRole(pool, space, user);
    const [rows] = await pool.execute<RowDataPacket[]>(
        "SELECT f.*,u.full_name reviewer_name FROM request_forms f JOIN users u ON u.id=f.reviewer_id WHERE f.workspace_id=?" +
            (isManager(role) ? "" : " AND f.enabled=TRUE") +
            " ORDER BY f.enabled DESC,f.name,f.id",
        [space],
    );
    res.json({ data: rows.map(form) });
});
requestRoutes.post(base + "/forms", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = String(res.locals.userId),
        data = parseForm(req.body);
    limitAccount("request-form-write", user, 40);
    const result = await inTransaction(async (db) => {
        await lockWorkspace(db, space, true);
        await requireRole(db, space, user, true, true);
        await checkReviewer(db, space, data.reviewerId);
        const policy = data.governance ?? emptyPolicy();
        await validatePolicyMembers(db, space, policy);
        const [[count]] = await db.execute<RowDataPacket[]>(
            "SELECT COUNT(*) n FROM request_forms WHERE workspace_id=?",
            [space],
        );
        if (Number(count.n) >= 100)
            throw new HttpError(409, "This Space has reached its 100 form limit");
        const id = randomUUID();
        await db.execute(
            "INSERT INTO request_forms(id,workspace_id,name,description,reviewer_id,priority,enabled,fields,governance_policy) VALUES (?,?,?,?,?,?,?,?,?)",
            [
                id,
                space,
                data.name,
                data.description,
                data.reviewerId,
                data.priority,
                data.enabled,
                JSON.stringify(data.fields),
                JSON.stringify(policy),
            ],
        );
        await recordAudit(db, space, user, "request_form_created", data.reviewerId, {
            formId: id,
            name: data.name,
            revision: 1,
            enabled: Number(data.enabled),
        });
        return form(await readForm(db, space, id));
    }, true);
    res.status(201).json({ data: result });
});
requestRoutes.put(base + "/forms/:id", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "form"),
        user = String(res.locals.userId);
    const data = parseForm(req.body),
        version = revision(req.body.revision);
    limitAccount("request-form-write", user, 40);
    const result = await inTransaction(async (db) => {
        await lockWorkspace(db, space, true);
        await requireRole(db, space, user, true, true);
        const old = await readForm(db, space, id, true);
        if (Number(old.revision) !== version)
            throw new HttpError(409, "Form changed. Reload before saving.");
        // A closed form can be disabled even if the former reviewer has left the Space.
        if (data.enabled || data.reviewerId !== old.reviewer_id)
            await checkReviewer(db, space, data.reviewerId);
        const policy = data.governance ?? old.governance_policy ?? emptyPolicy();
        if (data.enabled) await validatePolicyMembers(db, space, policy);
        await db.execute(
            "UPDATE request_forms SET name=?,description=?,reviewer_id=?,priority=?,enabled=?,fields=?,governance_policy=?,revision=revision+1 WHERE id=?",
            [
                data.name,
                data.description,
                data.reviewerId,
                data.priority,
                data.enabled,
                JSON.stringify(data.fields),
                JSON.stringify(policy),
                id,
            ],
        );
        await recordAudit(db, space, user, "request_form_updated", data.reviewerId, {
            formId: id,
            name: data.name,
            revision: version + 1,
            enabled: Number(data.enabled),
        });
        return form(await readForm(db, space, id));
    }, true);
    res.json({ data: result });
});
requestRoutes.post(base + "/forms/:id/submit", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "form"),
        user = String(res.locals.userId);
    const result = await submitRequest(space, id, user, parseSubmission(req.body), false);
    res.status(result.replayed ? 200 : 201).json({ data: result });
});

export async function submitRequest(
    space: string,
    id: string,
    user: string,
    input: RequestSubmissionInput,
    portal: boolean,
) {
    const hash = submissionHash(input);
    limitAccount("request-submit", user, 30);
    return inTransaction(async (db) => {
        await lockWorkspace(db, space);
        if (portal) {
            await requireCustomer(db, space, user, true);
            const [[published]] = await db.execute<RowDataPacket[]>(
                "SELECT form_id FROM portal_forms WHERE form_id=? FOR SHARE",
                [id],
            );
            if (!published) throw new HttpError(404, "Service not found");
        } else {
            const role = await requireRole(db, space, user, false, true);
            if (role === "viewer") throw new HttpError(403, "Space write permission required");
        }
        const f = await readForm(db, space, id, true);
        const [seen] = await db.execute<RowDataPacket[]>(
            "SELECT r.id,r.ticket_id,r.request_hash,p.request_id portal_id FROM request_submissions r LEFT JOIN portal_requests p ON p.request_id=r.id WHERE r.form_id=? AND r.requester_id=? AND r.request_key=?",
            [id, user, input.requestKey],
        );
        if (seen.length) {
            if (seen[0].request_hash !== hash)
                throw new HttpError(
                    409,
                    "This request key was already used with different answers",
                );
            if (Boolean(seen[0].portal_id) !== portal)
                throw new HttpError(409, "Request key is already used");
            if (!portal) await getTicket(user, seen[0].ticket_id, db);
            return { id: seen[0].id, ticketId: seen[0].ticket_id, replayed: true };
        }
        if (!f.enabled) throw new HttpError(409, "This form is not accepting requests");
        if (Number(f.revision) !== input.revision)
            throw new HttpError(409, "Form changed. Reopen it before submitting.");
        const policy: RequestGovernancePolicy = f.governance_policy ?? emptyPolicy();
        await validatePolicyMembers(db, space, policy);
        if (policy.approverIds.includes(user))
            throw new HttpError(
                409,
                "A requester cannot approve their own request. Ask an administrator to use a form with independent approvers.",
            );
        const route = portal
            ? await chooseServiceReviewer(db, space, id, f.reviewer_id, user, policy)
            : null;
        const reviewer = route?.reviewer ?? f.reviewer_id;
        await checkReviewer(db, space, reviewer);
        const answers = validateAnswers(f.fields as RequestField[], input);
        const description = [
            input.description,
            "Request form: " + f.name,
            ...answers.filter((a) => a.value).map((a) => a.label + ":\n" + a.value),
        ]
            .filter(Boolean)
            .join("\n\n");
        const owner = portal ? reviewer : user;
        const ticket = await createTicketInTransaction(db, owner, {
            workspaceId: space,
            title: input.title,
            description,
            status: "open",
            priority: f.priority,
            assignees: [reviewer],
        });
        // Explicitly share only with the designated reviewer. Keep existing resource ACL semantics.
        if (reviewer !== owner) {
            await db.execute("UPDATE tickets SET visibility='shared' WHERE id=?", [ticket.id]);
            await db.execute(
                "INSERT INTO ticket_shares(ticket_id,shared_with_user_id,permission,shared_by) VALUES (?,?,'edit',?)",
                [ticket.id, reviewer, owner],
            );
        }
        const requestId = randomUUID();
        await db.execute(
            `INSERT INTO request_submissions(id,form_id,ticket_id,requester_id,reviewer_id,request_key,request_hash,form_revision,form_name,submitted_title,description,answers)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
            [
                requestId,
                id,
                ticket.id,
                user,
                reviewer,
                input.requestKey,
                hash,
                input.revision,
                f.name,
                input.title,
                input.description,
                JSON.stringify(answers),
            ],
        );
        if (portal)
            await db.execute("INSERT INTO portal_requests(request_id) VALUES (?)", [requestId]);
        await initializeGovernance(db, space, requestId, ticket.id, user, reviewer, policy, owner);
        if (route) await snapshotServiceOperations(db, requestId, policy, route);
        if (portal) await portalEvent(db, requestId, "received");
        if (portal)
            await notifyRequest(
                db,
                ticket.id,
                space,
                reviewer,
                "A customer submitted a new request. Review it in Requests.",
                "portal-submit",
            );
        return { id: requestId, ticketId: ticket.id, replayed: false };
    }, true);
}
requestRoutes.get(base + "/queue", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = String(res.locals.userId),
        role = await requireRole(pool, space, user);
    const scope = req.query.scope ?? "all",
        state = req.query.state ?? "all";
    if (
        !["all", "mine", "assigned", "approvals"].includes(String(scope)) ||
        !["all", "new", "reviewed"].includes(String(state))
    )
        throw new HttpError(400, "Invalid queue filter");
    const page = Number(req.query.page ?? 1);
    if (!Number.isInteger(page) || page < 1 || page > 100000)
        throw new HttpError(400, "Invalid queue page");
    const q = req.query.q ?? "";
    if (typeof q !== "string" || q.length > 120) throw new HttpError(400, "Invalid search");
    let where = "";
    const params: (string | number)[] = [space, user];
    if (scope === "mine") {
        where += " AND r.requester_id=?";
        params.push(user);
    }
    if (scope === "assigned") {
        where +=
            " AND (r.reviewer_id=? OR EXISTS(SELECT 1 FROM ticket_assignees a WHERE a.ticket_id=t.id AND a.user_id=? AND a.deleted_at IS NULL))";
        params.push(user, user);
    }
    if (scope === "approvals") {
        where += " AND g.approval_state='pending' AND g.current_approver_id=?";
        params.push(user);
    }
    if (state !== "all")
        where += state === "new" ? " AND r.reviewed_at IS NULL" : " AND r.reviewed_at IS NOT NULL";
    if (q.trim()) {
        where += " AND (LOCATE(?,t.title)>0 OR LOCATE(?,r.form_name)>0)";
        params.push(q.trim(), q.trim());
    }
    const [[total]] = await pool.execute<RowDataPacket[]>(
        "SELECT COUNT(*) n " + queueFrom + where,
        params,
    );
    const [[stats]] = await pool.execute<RowDataPacket[]>(
        `SELECT
        COALESCE(SUM(g.approval_state='pending'),0) pending,
        COALESCE(SUM(g.approval_state='rejected'),0) rejected,
        COALESCE(SUM(g.approval_state<>'rejected' AND (
            (g.response_finished_ms IS NULL AND g.response_warn_ms<=UNIX_TIMESTAMP(NOW(3))*1000 AND g.response_due_ms>=UNIX_TIMESTAMP(NOW(3))*1000)
            OR (g.resolution_finished_ms IS NULL AND g.resolution_warn_ms<=UNIX_TIMESTAMP(NOW(3))*1000 AND g.resolution_due_ms>=UNIX_TIMESTAMP(NOW(3))*1000))),0) atRisk,
        COALESCE(SUM(g.approval_state<>'rejected' AND (
            (g.response_finished_ms IS NULL AND g.response_due_ms<UNIX_TIMESTAMP(NOW(3))*1000)
            OR (g.resolution_finished_ms IS NULL AND g.resolution_due_ms<UNIX_TIMESTAMP(NOW(3))*1000))),0) overdue,
        COALESCE(SUM(g.resolution_finished_ms<=g.resolution_due_ms),0) met,
        COALESCE(SUM(g.resolution_finished_ms>g.resolution_due_ms),0) missed ` +
            queueFrom +
            where,
        params,
    );
    const [rows] = await pool.execute<RowDataPacket[]>(
        selectQueue + where + " ORDER BY r.created_at DESC,r.id DESC LIMIT 30 OFFSET ?",
        [user, user, ...params, (page - 1) * 30],
    );
    res.json({
        data: {
            items: rows.map((r) => entry(r, user, role)),
            total: Number(total.n),
            page,
            governanceStats: {
                pending: Number(stats.pending),
                rejected: Number(stats.rejected),
                atRisk: Number(stats.atRisk),
                overdue: Number(stats.overdue),
                met: Number(stats.met),
                missed: Number(stats.missed),
            },
        },
    });
});
requestRoutes.get(base + "/queue/:id", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "request"),
        user = String(res.locals.userId);
    const role = await requireRole(pool, space, user);
    res.json({ data: await readEntry(pool, space, id, user, role) });
});
requestRoutes.patch(base + "/queue/:id", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "request"),
        user = String(res.locals.userId),
        reviewed = req.body?.reviewed;
    if (typeof reviewed !== "boolean") throw new HttpError(400, "Choose reviewed or new");
    limitAccount("request-review", user, 60);
    const result = await inTransaction(async (db) => {
        await lockWorkspace(db, space);
        const role = await requireRole(db, space, user, false, true);
        const [rows] = await db.execute<RowDataPacket[]>(
            `SELECT r.id,r.requester_id,r.reviewer_id,r.ticket_id,r.reviewed_at
            FROM request_submissions r JOIN request_forms f ON f.id=r.form_id WHERE f.workspace_id=? AND r.id=?`,
            [space, id],
        );
        if (!rows[0]) throw new HttpError(404, "Request not found");
        const r = rows[0];
        // Lock the ticket before checking edit permission; re-use ticket ACL and no manager bypass.
        await db.execute("SELECT id FROM tickets WHERE id=? AND workspace_id=? FOR UPDATE", [
            r.ticket_id,
            space,
        ]);
        const ticket = await getTicket(user, r.ticket_id, db);
        if (!canTriage({ ...r, can_edit: ticket.canEdit } as RowDataPacket, user, role))
            throw new HttpError(
                403,
                "Only an intake reviewer with ticket edit access can review this request",
            );
        const [[fresh]] = await db.execute<RowDataPacket[]>(
            "SELECT reviewed_at FROM request_submissions WHERE id=? FOR UPDATE",
            [id],
        );
        if (!fresh) throw new HttpError(404, "Request not found");
        if (Boolean(fresh.reviewed_at) !== reviewed) {
            await db.execute(
                "UPDATE request_submissions SET reviewed_at=" +
                    (reviewed ? "NOW(3)" : "NULL") +
                    ",reviewed_by=? WHERE id=?",
                [reviewed ? user : null, id],
            );
            if (reviewed) {
                await finishResponse(db, id);
                await portalEvent(db, id, "reviewed");
            }
        }
        return readEntry(db, space, id, user, role);
    }, true);
    res.json({ data: result });
});

// Lock in the same order as ticket mutations: workspace, ticket, governance.
async function withGovernance(
    space: string,
    id: string,
    user: string,
    action: (db: PoolConnection, r: RowDataPacket, role: string, canEdit: boolean) => Promise<void>,
) {
    return inTransaction(async (db) => {
        await lockWorkspace(db, space);
        const role = await requireRole(db, space, user, false, true);
        if (role === "viewer") throw new HttpError(403, "Space write permission required");
        const [[location]] = await db.execute<RowDataPacket[]>(
            "SELECT r.ticket_id FROM request_submissions r JOIN request_forms f ON f.id=r.form_id WHERE f.workspace_id=? AND r.id=?",
            [space, id],
        );
        if (!location) throw new HttpError(404, "Request not found");
        await db.execute("SELECT id FROM tickets WHERE id=? AND workspace_id=? FOR UPDATE", [
            location.ticket_id,
            space,
        ]);
        const ticket = await getTicket(user, location.ticket_id, db);
        const [[r]] = await db.execute<RowDataPacket[]>(
            "SELECT r.id,r.ticket_id,r.requester_id,r.reviewer_id,g.* FROM request_submissions r JOIN request_governance g ON g.request_id=r.id WHERE r.id=? FOR UPDATE",
            [id],
        );
        if (!r) throw new HttpError(404, "Request governance not found");
        await action(db, r, role, ticket.canEdit);
        return readEntry(db, space, id, user, role);
    }, true);
}

requestRoutes.post(base + "/queue/:id/decision", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "request"),
        user = String(res.locals.userId);
    const { decision, comment, step } = req.body ?? {};
    if (
        (decision !== "approved" && decision !== "rejected") ||
        typeof comment !== "string" ||
        comment.trim().length > 1000 ||
        (decision === "rejected" && !comment.trim()) ||
        !Number.isInteger(step) ||
        step < 0 ||
        step > 4
    )
        throw new HttpError(
            400,
            "Choose a valid decision, step and rejection reason (up to 1000 characters)",
        );
    limitAccount("request-approval", user, 60);
    const data = await withGovernance(space, id, user, async (db, r) =>
        decideApproval(db, r, space, user, decision, comment.trim(), step),
    );
    res.json({ data });
});

requestRoutes.post(base + "/queue/:id/reassign-approval", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "request"),
        user = String(res.locals.userId);
    const replacement = uuid(req.body?.userId, "approver"),
        current = uuid(req.body?.currentApproverId, "current approver");
    limitAccount("request-approval", user, 60);
    const data = await withGovernance(space, id, user, async (db, r, role, canEdit) => {
        if (!isManager(role) || !canEdit || r.requester_id === user)
            throw new HttpError(
                403,
                "A non-requester Space manager with ticket edit access is required",
            );
        if (r.approval_state !== "pending" || r.current_approver_id !== current)
            throw new HttpError(409, "Approval changed. Reload.");
        const steps = r.approval_steps as ApprovalStep[];
        const index = steps.findIndex((s) => s.decision === null);
        if (
            index < 0 ||
            replacement === r.requester_id ||
            steps.some((s) => s.userId === replacement)
        )
            throw new HttpError(400, "Choose a new independent approver");
        await checkReviewer(db, space, replacement);
        // No implicit share grant: the ticket owner must explicitly share with the replacement first.
        await getTicket(replacement, r.ticket_id, db);
        const [[u]] = await db.execute<RowDataPacket[]>("SELECT full_name FROM users WHERE id=?", [
            replacement,
        ]);
        steps[index] = {
            userId: replacement,
            name: u.full_name,
            decision: null,
            decidedAt: null,
            comment: "",
        };
        await db.execute(
            "UPDATE request_governance SET approval_steps=?,current_approver_id=? WHERE request_id=?",
            [JSON.stringify(steps), replacement, id],
        );
        await db.execute(
            "INSERT INTO ticket_activity(ticket_id,actor_id,action,changes) VALUES (?,?,'updated',JSON_OBJECT('approval_reassigned_from',?,'approval_reassigned_to',?,'step',?))",
            [r.ticket_id, user, current, replacement, index + 1],
        );
        await notifyRequest(
            db,
            r.ticket_id,
            space,
            replacement,
            "You were selected as the replacement approver. Open Requests → Request queue → My approvals.",
            "approval-reassigned-" + index + "-" + replacement,
        );
    });
    res.json({ data });
});
