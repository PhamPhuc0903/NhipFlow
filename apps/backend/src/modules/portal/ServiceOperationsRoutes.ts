import { Router } from "express";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type { RequestGovernancePolicy, ServiceRoutingForm } from "@ticket-management/shared";
import { HttpError, uuid } from "../../http";
import { limitAccount } from "../auth/AuthSecurity";
import { activeRole, requireRole } from "../integrations/IntegrationAccess";
import { recordAudit } from "../production/AuditService";
import { lockWorkspace } from "../spaceWorkflows/SpaceWorkflowService";
import { inTransaction } from "../tickets/TicketService";
import { manager } from "./PortalRoutes";
import { routingFrom } from "./ServiceRouting";
import { serviceReport } from "./ServiceReport";

export const serviceOperationsRoutes = Router();
const base = "/spaces/:space/admin";
const actor = (res: { locals: Record<string, unknown> }) => String(res.locals.userId);
const selectForms = `SELECT f.id,f.name,f.enabled,f.reviewer_id,f.governance_policy,
    u.full_name reviewer_name, p.form_id IS NOT NULL published, sr.mode,sr.candidate_ids,sr.followup_minutes,sr.revision rule_revision
    FROM request_forms f JOIN users u ON u.id=f.reviewer_id
    LEFT JOIN portal_forms p ON p.form_id=f.id LEFT JOIN service_routing_rules sr ON sr.form_id=f.id
    WHERE f.workspace_id=?`;
function policyOf(row: RowDataPacket): RequestGovernancePolicy {
    return row.governance_policy ?? { approverIds: [], sla: null };
}
function routingForm(row: RowDataPacket): ServiceRoutingForm {
    const policy = policyOf(row);
    return {
        ...routingFrom(row, row.id),
        name: row.name,
        enabled: Boolean(row.enabled),
        published: Boolean(row.published),
        defaultReviewerId: row.reviewer_id,
        defaultReviewerName: row.reviewer_name,
        approverIds: policy.approverIds,
        escalationContact: policy.sla?.escalationUserId ?? null,
        hasSla: Boolean(policy.sla),
    };
}
async function getSettings(db: PoolConnection, space: string) {
    const [forms] = await db.execute<RowDataPacket[]>(selectForms + " ORDER BY f.name,f.id", [
        space,
    ]);
    const [members] = await db.execute<RowDataPacket[]>(
        `SELECT u.id,u.full_name name FROM workspace_members m
        JOIN users u ON u.id=m.user_id AND u.deleted_at IS NULL AND u.is_active=1
        JOIN workspaces w ON w.id=m.workspace_id AND w.deleted_at IS NULL
        WHERE m.workspace_id=? AND m.deleted_at IS NULL AND m.role<>'viewer'
        AND (w.organization_id IS NULL OR EXISTS(SELECT 1 FROM organization_members o WHERE o.organization_id=w.organization_id AND o.user_id=u.id))
        ORDER BY u.full_name,u.id`,
        [space],
    );
    return { forms: forms.map(routingForm), members };
}
serviceOperationsRoutes.get(base + "/routing", async (req, res) => {
    const space = uuid(req.params.space, "Space");
    res.json({ data: await manager(space, actor(res), (db) => getSettings(db, space)) });
});
serviceOperationsRoutes.put(base + "/routing/:form", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        form = uuid(req.params.form, "Form"),
        user = actor(res);
    limitAccount("service-routing", user, 60);
    const { mode, candidateIds, followupMinutes, revision } = req.body ?? {};
    if (
        !["fixed", "balanced"].includes(mode) ||
        !Array.isArray(candidateIds) ||
        candidateIds.length > 20 ||
        (mode === "fixed" && candidateIds.length !== 0) ||
        (mode === "balanced" && candidateIds.length === 0) ||
        (followupMinutes !== null &&
            (!Number.isInteger(followupMinutes) ||
                followupMinutes < 15 ||
                followupMinutes > 1440)) ||
        !Number.isInteger(revision) ||
        revision < 0 ||
        revision >= 4294967295
    )
        throw new HttpError(400, "Invalid routing rule");
    const candidates: string[] = candidateIds.map((id) => uuid(id, "Candidate"));
    if (new Set(candidates).size !== candidates.length)
        throw new HttpError(400, "Duplicate candidate");
    res.json({
        data: await manager(
            space,
            user,
            async (db) => {
                const [[row]] = await db.execute<RowDataPacket[]>(selectForms + " AND f.id=?", [
                    space,
                    form,
                ]);
                if (!row) throw new HttpError(404, "Service not found");
                if (routingFrom(row, form).revision !== revision)
                    throw new HttpError(409, "Routing rule changed. Reload settings.");
                const policy = policyOf(row);
                for (const id of candidates) {
                    const role = await activeRole(db, space, id, true);
                    if (!role || role === "viewer" || policy.approverIds.includes(id))
                        throw new HttpError(400, "Choose active reviewers who are not approvers");
                }
                if (followupMinutes !== null) {
                    const contact = policy.sla?.escalationUserId;
                    const role = contact ? await activeRole(db, space, contact, true) : null;
                    if (!role || role === "viewer")
                        throw new HttpError(
                            400,
                            "Configure an active SLA escalation contact on the request form first",
                        );
                }
                await db.execute(
                    `INSERT INTO service_routing_rules(form_id,mode,candidate_ids,followup_minutes,revision) VALUES(?,?,?,?,?)
            ON DUPLICATE KEY UPDATE mode=?,candidate_ids=?,followup_minutes=?,revision=?`,
                    [
                        form,
                        mode,
                        JSON.stringify(candidates),
                        followupMinutes,
                        revision + 1,
                        mode,
                        JSON.stringify(candidates),
                        followupMinutes,
                        revision + 1,
                    ],
                );
                await recordAudit(db, space, user, "service_routing_updated", null, {
                    formId: form,
                    mode,
                    revision: revision + 1,
                });
                return { ok: true };
            },
            true,
        ),
    });
});
serviceOperationsRoutes.get(base + "/operations", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res);
    const days = Number(req.query.days ?? 30);
    if (![7, 30, 90].includes(days)) throw new HttpError(400, "Choose 7, 30 or 90 days");
    const form = req.query.formId == null ? null : uuid(req.query.formId, "Form");
    res.json({
        data: await inTransaction(async (db) => {
            await lockWorkspace(db, space);
            await requireRole(db, space, user, true, true);
            if (form) {
                const [[row]] = await db.execute<RowDataPacket[]>(
                    "SELECT id FROM request_forms WHERE id=? AND workspace_id=?",
                    [form, space],
                );
                if (!row) throw new HttpError(404, "Service not found");
            }
            return serviceReport(db, space, user, days, form);
        }),
    });
});
