import { createHash, randomUUID } from "node:crypto";
import { Router } from "express";
import type { RowDataPacket } from "mysql2/promise";
import type { CaseKind } from "@ticket-management/shared";
import { HttpError, uuid } from "../../http";
import { limitAccount } from "../auth/AuthSecurity";
import { createTicketInTransaction } from "../tickets/TicketService";
import { isManager } from "../integrations/IntegrationAccess";
import { recordAudit } from "../production/AuditService";
import {
    object,
    text,
    choice,
    kindOf,
    stateOf,
    severityOf,
    fieldsOf,
    assertRevision,
    transition,
    postmortemOf,
} from "./IncidentPolicy";
import {
    scope,
    requireWriter,
    activeOwner,
    selectCases,
    summary,
    detail,
    events,
    addEvent,
    visibleTicket,
} from "./IncidentService";

export const incidentRoutes = Router();
const base = "/spaces/:space";
const actor = (res: { locals: Record<string, unknown> }) => String(res.locals.userId);
const pageNumber = (v: unknown) => {
    const page = Number(v ?? 1);
    if (!Number.isInteger(page) || page < 1 || page > 100000)
        throw new HttpError(400, "Invalid page");
    return page;
};
function throttle(user: string) {
    limitAccount("incident-write", user, 120);
}

incidentRoutes.get(base, async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res);
    const kind = kindOf(req.query.kind ?? "incident"),
        page = pageNumber(req.query.page);
    const search = text(req.query.q ?? "", "Search", 120, false);
    const status =
        req.query.status && req.query.status !== "all" ? stateOf(kind, req.query.status) : null;
    const severity =
        req.query.severity && req.query.severity !== "all" ? severityOf(req.query.severity) : null;
    res.json({
        data: await scope(space, user, async (db, role) => {
            const where =
                " WHERE c.workspace_id=? AND c.kind=?" +
                (search ? " AND LOCATE(?,c.title)>0" : "") +
                (status ? " AND c.status=?" : "") +
                (severity ? " AND c.severity=?" : "");
            const args = [
                space,
                kind,
                ...(search ? [search] : []),
                ...(status ? [status] : []),
                ...(severity ? [severity] : []),
            ];
            const [[total]] = await db.execute<RowDataPacket[]>(
                "SELECT COUNT(*) n FROM incident_cases c" + where,
                args,
            );
            const [rows] = await db.execute<RowDataPacket[]>(
                selectCases +
                    where +
                    " ORDER BY (c.status='resolved'),c.severity,c.updated_at DESC,c.id LIMIT 25 OFFSET ?",
                [...args, (page - 1) * 25],
            );
            const [[stats]] = await db.execute<RowDataPacket[]>(
                `SELECT COALESCE(SUM(status<>'resolved'),0) active,
            COALESCE(SUM(status<>'resolved' AND severity IN ('P1','P2')),0) critical,
            COALESCE(SUM(status='resolved'),0) resolved,
            AVG(IF(status='resolved',TIMESTAMPDIFF(SECOND,created_at,resolved_at)/60,NULL)) avg_minutes
            FROM incident_cases WHERE workspace_id=? AND kind=?`,
                [space, kind],
            );
            return {
                items: rows.map(summary),
                total: Number(total.n),
                canCreate: role !== "viewer",
                summary: {
                    active: Number(stats.active),
                    critical: Number(stats.critical),
                    resolved: Number(stats.resolved),
                    averageResolutionMinutes:
                        stats.avg_minutes == null ? null : Number(stats.avg_minutes),
                },
            };
        }),
    });
});
incidentRoutes.get(base + "/options/members", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res);
    res.json({
        data: await scope(space, user, async (db) => {
            const [rows] = await db.execute<RowDataPacket[]>(
                `SELECT u.id,u.full_name name FROM workspace_members m
            JOIN users u ON u.id=m.user_id AND u.is_active=1 AND u.deleted_at IS NULL
            JOIN workspaces w ON w.id=m.workspace_id WHERE m.workspace_id=? AND m.deleted_at IS NULL AND m.role<>'viewer'
            AND (w.organization_id IS NULL OR EXISTS(SELECT 1 FROM organization_members o WHERE o.organization_id=w.organization_id AND o.user_id=u.id))
            ORDER BY u.full_name,u.id`,
                [space],
            );
            return rows;
        }),
    });
});
incidentRoutes.get(base + "/options/tickets", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res),
        q = text(req.query.q ?? "", "Search", 120, false);
    res.json({
        data: await scope(space, user, async (db) => {
            const [rows] = await db.execute<RowDataPacket[]>(
                `SELECT id,title,status FROM tickets WHERE workspace_id=? AND deleted_at IS NULL
            AND tm_can_view_ticket(id,?)=1 AND (?='' OR LOCATE(?,title)>0) ORDER BY updated_at DESC,id LIMIT 40`,
                [space, user, q, q],
            );
            return rows;
        }),
    });
});
incidentRoutes.get(base + "/options/problems", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res),
        q = text(req.query.q ?? "", "Search", 120, false);
    res.json({
        data: await scope(space, user, async (db) => {
            const [rows] = await db.execute<RowDataPacket[]>(
                `SELECT id,title,status FROM incident_cases WHERE workspace_id=? AND kind='problem'
            AND (?='' OR LOCATE(?,title)>0) ORDER BY (status='resolved'),updated_at DESC,id LIMIT 40`,
                [space, q, q],
            );
            return rows;
        }),
    });
});
incidentRoutes.post(base, async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res);
    throttle(user);
    const v = object(req.body),
        kind = kindOf(v.kind),
        f = fieldsOf(v, kind);
    res.status(201).json({
        data: await scope(space, user, async (db, role) => {
            if (role === "viewer") throw new HttpError(403, "Space write permission required");
            if (!isManager(role) && f.ownerId !== user)
                throw new HttpError(403, "Only Space admins assign new records to other members");
            await activeOwner(db, space, f.ownerId);
            const id = randomUUID();
            await db.execute(
                `INSERT INTO incident_cases(id,workspace_id,kind,title,summary,severity,status,owner_id,root_cause,workaround)
            VALUES (?,?,?,?,?,?,?,?,?,?)`,
                [
                    id,
                    space,
                    kind,
                    f.title,
                    f.summary,
                    f.severity,
                    kind === "incident" ? "investigating" : "open",
                    f.ownerId,
                    f.rootCause,
                    f.workaround,
                ],
            );
            await addEvent(
                db,
                id,
                user,
                "created",
                kind === "incident" ? "Incident recorded" : "Problem recorded",
            );
            await recordAudit(db, space, user, "incident_case_created", null, { caseId: id, kind });
            return detail(db, space, user, role, id);
        }),
    });
});
incidentRoutes.get(base + "/:id", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res),
        id = uuid(req.params.id, "Record");
    res.json({ data: await scope(space, user, (db, role) => detail(db, space, user, role, id)) });
});
incidentRoutes.get(base + "/:id/events", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res),
        id = uuid(req.params.id, "Record"),
        page = pageNumber(req.query.page);
    res.json({
        data: await scope(space, user, async (db) => {
            const [[row]] = await db.execute<RowDataPacket[]>(
                "SELECT id FROM incident_cases WHERE workspace_id=? AND id=?",
                [space, id],
            );
            if (!row) throw new HttpError(404, "Record not found");
            return events(db, id, page);
        }),
    });
});
incidentRoutes.patch(base + "/:id", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "Record"),
        user = actor(res),
        v = object(req.body);
    throttle(user);
    res.json({
        data: await scope(space, user, async (db, role) => {
            const row = await requireWriter(db, space, user, role, id),
                kind = row.kind as CaseKind;
            assertRevision(Number(row.revision), v.revision);
            const f = fieldsOf(v, kind);
            if (!isManager(role) && f.ownerId !== row.owner_id)
                throw new HttpError(403, "Only a Space admin can transfer ownership");
            await activeOwner(db, space, f.ownerId);
            if (
                kind === "problem" &&
                ["known_error", "resolved"].includes(row.status) &&
                !f.rootCause
            )
                throw new HttpError(409, "A known or resolved problem must retain its root cause");
            await db.execute(
                `UPDATE incident_cases SET title=?,summary=?,severity=?,owner_id=?,root_cause=?,workaround=?,revision=revision+1 WHERE id=?`,
                [f.title, f.summary, f.severity, f.ownerId, f.rootCause, f.workaround, id],
            );
            const changes: string[] = [];
            if (row.title !== f.title) changes.push("title");
            if (row.summary !== f.summary) changes.push("summary");
            if (row.severity !== f.severity)
                changes.push("severity (" + row.severity + " → " + f.severity + ")");
            if (row.owner_id !== f.ownerId) changes.push("owner");
            if (row.root_cause !== f.rootCause) changes.push("root cause");
            if (row.workaround !== f.workaround) changes.push("workaround");
            await addEvent(
                db,
                id,
                user,
                "updated",
                changes.length ? "Updated " + changes.join(", ") : "Record saved",
            );
            await recordAudit(db, space, user, "incident_case_updated", null, { caseId: id });
            return detail(db, space, user, role, id);
        }),
    });
});
incidentRoutes.post(base + "/:id/status", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "Record"),
        user = actor(res),
        v = object(req.body);
    const note = text(v.note, "Transition note", 2000);
    throttle(user);
    res.json({
        data: await scope(space, user, async (db, role) => {
            const row = await requireWriter(db, space, user, role, id);
            assertRevision(Number(row.revision), v.revision);
            const to = stateOf(row.kind, v.status);
            transition(row.kind, row.status, to, row.root_cause);
            const reopening = row.status === "resolved";
            await db.execute(
                `UPDATE incident_cases SET status=?,resolved_at=IF(?='resolved',NOW(3),NULL),
            published_at=IF(?,NULL,published_at),revision=revision+1 WHERE id=?`,
                [to, to, reopening, id],
            );
            await addEvent(
                db,
                id,
                user,
                "status",
                row.status.replaceAll("_", " ") +
                    " → " +
                    to.replaceAll("_", " ") +
                    ": " +
                    note +
                    (reopening && row.published_at ? " (Post-mortem returned to draft.)" : ""),
            );
            await recordAudit(db, space, user, "incident_case_status", null, {
                caseId: id,
                from: row.status,
                to,
            });
            return detail(db, space, user, role, id);
        }),
    });
});
incidentRoutes.post(base + "/:id/notes", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "Record"),
        user = actor(res);
    const body = text(req.body?.body, "Update", 4000);
    throttle(user);
    res.status(201).json({
        data: await scope(space, user, async (db, role) => {
            await requireWriter(db, space, user, role, id);
            await addEvent(db, id, user, "note", body);
            await db.execute("UPDATE incident_cases SET updated_at=NOW(3) WHERE id=?", [id]);
            return detail(db, space, user, role, id);
        }),
    });
});
incidentRoutes.put(base + "/:id/problem", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "Record"),
        user = actor(res),
        v = object(req.body);
    const problem = v.problemId === null ? null : uuid(v.problemId, "Problem");
    throttle(user);
    res.json({
        data: await scope(space, user, async (db, role) => {
            const row = await requireWriter(db, space, user, role, id);
            assertRevision(Number(row.revision), v.revision);
            if (row.kind !== "incident")
                throw new HttpError(400, "Only incidents can be linked to a problem");
            if (problem) {
                const [[p]] = await db.execute<RowDataPacket[]>(
                    "SELECT id FROM incident_cases WHERE id=? AND workspace_id=? AND kind='problem' FOR SHARE",
                    [problem, space],
                );
                if (!p) throw new HttpError(404, "Problem not found");
                await db.execute(
                    "INSERT INTO incident_problem_links(incident_id,problem_id) VALUES (?,?) ON DUPLICATE KEY UPDATE problem_id=?",
                    [id, problem, problem],
                );
            } else await db.execute("DELETE FROM incident_problem_links WHERE incident_id=?", [id]);
            await db.execute("UPDATE incident_cases SET revision=revision+1 WHERE id=?", [id]);
            await addEvent(
                db,
                id,
                user,
                "problem",
                problem ? "Related problem set" : "Related problem removed",
            );
            return detail(db, space, user, role, id);
        }),
    });
});
incidentRoutes.put(base + "/:id/postmortem", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "Record"),
        user = actor(res),
        v = object(req.body);
    if (typeof v.publish !== "boolean") throw new HttpError(400, "Choose draft or publish");
    const publish = v.publish,
        p = postmortemOf(v.postmortem, publish);
    throttle(user);
    res.json({
        data: await scope(space, user, async (db, role) => {
            const row = await requireWriter(db, space, user, role, id);
            assertRevision(Number(row.revision), v.revision);
            if (row.kind !== "incident")
                throw new HttpError(400, "Post-mortems are available for incidents");
            if (row.published_at)
                throw new HttpError(
                    409,
                    "Published report is locked. Reopen the incident to revise it.",
                );
            if (publish && row.status !== "resolved")
                throw new HttpError(409, "Resolve the incident before publishing its post-mortem");
            await db.execute(
                "UPDATE incident_cases SET postmortem=?,published_at=IF(?,NOW(3),NULL),revision=revision+1 WHERE id=?",
                [JSON.stringify(p), publish, id],
            );
            await addEvent(
                db,
                id,
                user,
                "postmortem",
                publish ? "Post-mortem published" : "Post-mortem draft saved",
            );
            await recordAudit(db, space, user, "incident_postmortem_saved", null, {
                caseId: id,
                published: publish ? 1 : 0,
            });
            return detail(db, space, user, role, id);
        }),
    });
});
incidentRoutes.put(base + "/:id/tickets/:ticket", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "Record"),
        ticket = uuid(req.params.ticket, "Ticket"),
        user = actor(res);
    const relation = choice(req.body?.relation, ["related", "follow_up"], "relationship");
    throttle(user);
    res.json({
        data: await scope(space, user, async (db, role) => {
            await requireWriter(db, space, user, role, id);
            await visibleTicket(db, space, user, ticket);
            const [[existing]] = await db.execute<RowDataPacket[]>(
                "SELECT relation FROM incident_case_tickets WHERE case_id=? AND ticket_id=?",
                [id, ticket],
            );
            if (!existing) {
                const [[count]] = await db.execute<RowDataPacket[]>(
                    "SELECT COUNT(*) n FROM incident_case_tickets WHERE case_id=?",
                    [id],
                );
                if (Number(count.n) >= 200)
                    throw new HttpError(409, "Record has reached the link limit");
            }
            await db.execute(
                "INSERT INTO incident_case_tickets(case_id,ticket_id,relation) VALUES (?,?,?) ON DUPLICATE KEY UPDATE relation=?",
                [id, ticket, relation, relation],
            );
            return detail(db, space, user, role, id);
        }),
    });
});
incidentRoutes.delete(base + "/:id/tickets/:ticket", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "Record"),
        ticket = uuid(req.params.ticket, "Ticket"),
        user = actor(res);
    throttle(user);
    res.json({
        data: await scope(space, user, async (db, role) => {
            await requireWriter(db, space, user, role, id);
            await visibleTicket(db, space, user, ticket);
            await db.execute("DELETE FROM incident_case_tickets WHERE case_id=? AND ticket_id=?", [
                id,
                ticket,
            ]);
            return detail(db, space, user, role, id);
        }),
    });
});
incidentRoutes.post(base + "/:id/followups", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "Record"),
        user = actor(res),
        v = object(req.body);
    const key = uuid(v.requestKey, "Request key"),
        title = text(v.title, "Task title", 200),
        description = text(v.description ?? "", "Description", 4000, false),
        assignee = uuid(v.assigneeId, "Assignee"),
        priority = choice(v.priority, ["low", "normal", "high", "urgent"], "priority");
    const hash = createHash("sha256")
        .update(JSON.stringify({ title, description, assignee, priority }))
        .digest("hex");
    throttle(user);
    res.status(201).json({
        data: await scope(space, user, async (db, role) => {
            await requireWriter(db, space, user, role, id);
            const [[existing]] = await db.execute<RowDataPacket[]>(
                "SELECT request_hash,ticket_id FROM incident_followup_keys WHERE case_id=? AND request_key=?",
                [id, key],
            );
            if (existing) {
                if (existing.request_hash !== hash)
                    throw new HttpError(
                        409,
                        "Request key already used with different task details",
                    );
                await visibleTicket(db, space, user, existing.ticket_id);
                return { ticketId: existing.ticket_id, replayed: true };
            }
            const [[count]] = await db.execute<RowDataPacket[]>(
                "SELECT COUNT(*) n FROM incident_case_tickets WHERE case_id=?",
                [id],
            );
            if (Number(count.n) >= 200)
                throw new HttpError(409, "Record has reached the link limit");
            await activeOwner(db, space, assignee);
            const ticket = await createTicketInTransaction(db, user, {
                workspaceId: space,
                title,
                description,
                assignees: [assignee],
                status: "open",
                priority,
            });
            await db.execute(
                "INSERT INTO incident_case_tickets(case_id,ticket_id,relation) VALUES (?,?,'follow_up')",
                [id, ticket.id],
            );
            await db.execute(
                "INSERT INTO incident_followup_keys(case_id,request_key,request_hash,ticket_id) VALUES (?,?,?,?)",
                [id, key, hash, ticket.id],
            );
            return { ticketId: ticket.id, replayed: false };
        }),
    });
});
