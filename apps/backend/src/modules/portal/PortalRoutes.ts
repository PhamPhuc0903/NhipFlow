import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type {
    PortalArticle,
    PortalConversation,
    PortalRequest,
    PortalRequestDetail,
} from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { HttpError, uuid } from "../../http";
import { limitAccount } from "../auth/AuthSecurity";
import { requireRole } from "../integrations/IntegrationAccess";
import { lockWorkspace } from "../spaceWorkflows/SpaceWorkflowService";
import { getTicket, inTransaction } from "../tickets/TicketService";
import { submitRequest } from "../requests/RequestRoutes";
import { parseSubmission, revision } from "../requests/RequestValidation";
import { notifyRequest } from "../requests/RequestGovernanceService";
import { recordAudit } from "../production/AuditService";
import { portalEvent } from "./PortalEvents";
import { requireCustomer } from "./PortalAccess";

export const portalRoutes = Router();
const base = "/spaces/:space";
const userId = (res: { locals: Record<string, unknown> }) => String(res.locals.userId);
function text(value: unknown, label: string, max: number, required = true) {
    if (typeof value !== "string" || value.trim().length > max || (required && !value.trim()))
        throw new HttpError(400, "Invalid " + label + " (maximum " + max + " characters)");
    return value.trim();
}
function flag(value: unknown) {
    if (typeof value !== "boolean") throw new HttpError(400, "Choose enabled or disabled");
    return value;
}
function status(r: RowDataPacket): PortalRequest["status"] {
    if (r.approval_state === "rejected") return "Rejected";
    if (r.approval_state === "pending") return "Awaiting approval";
    if (r.status === "completed") return "Resolved";
    return r.status === "open" && !r.reviewed_at ? "Received" : "In progress";
}
function summary(r: RowDataPacket): PortalRequest {
    return {
        id: r.id,
        title: r.submitted_title,
        service: r.form_name,
        status: status(r),
        createdAt: r.created_at,
        rating: r.rating == null ? null : Number(r.rating),
    };
}
function article(r: RowDataPacket): PortalArticle {
    return { id: r.id, title: r.title, category: r.category, body: r.body };
}
const selectRequest = `SELECT r.id,r.requester_id,r.reviewer_id,r.ticket_id,r.submitted_title,r.form_name,r.description,r.answers,r.reviewed_at,
                              DATE_FORMAT(r.created_at,'%Y-%m-%dT%H:%i:%s') created_at,t.status,g.approval_state,p.rating,p.feedback
                       FROM portal_requests p JOIN request_submissions r ON r.id=p.request_id
                                              JOIN request_forms f ON f.id=r.form_id JOIN tickets t ON t.id=r.ticket_id AND t.workspace_id=f.workspace_id AND t.deleted_at IS NULL
                                              LEFT JOIN request_governance g ON g.request_id=r.id WHERE f.workspace_id=?`;

export async function customer<T>(
    space: string,
    user: string,
    action: (db: PoolConnection) => Promise<T>,
) {
    return inTransaction(async (db) => {
        await lockWorkspace(db, space);
        await requireCustomer(db, space, user, true);
        return action(db);
    }, true);
}
export async function manager<T>(
    space: string,
    user: string,
    action: (db: PoolConnection) => Promise<T>,
    write = false,
) {
    return inTransaction(async (db) => {
        await lockWorkspace(db, space, write);
        await requireRole(db, space, user, true, true);
        return action(db);
    }, true);
}
export async function requestRow(
    db: PoolConnection,
    space: string,
    id: string,
    user: string,
    mode: "customer" | "agent",
    write = false,
) {
    const [[row]] = await db.execute<RowDataPacket[]>(
        selectRequest + " AND r.id=?" + (mode === "customer" ? " AND r.requester_id=?" : ""),
        mode === "customer" ? [space, id, user] : [space, id],
    );
    if (!row) throw new HttpError(404, "Portal request not found");
    // Serialize replies and rating with ticket status mutations, preserving workspace → ticket lock order.
    if (write) {
        const [[ticket]] = await db.execute<RowDataPacket[]>(
            "SELECT id FROM tickets WHERE id=? AND deleted_at IS NULL FOR UPDATE",
            [row.ticket_id],
        );
        if (!ticket) throw new HttpError(404, "Portal request not found");
        const [[fresh]] = await db.execute<RowDataPacket[]>(selectRequest + " AND r.id=?", [
            space,
            id,
        ]);
        if (!fresh) throw new HttpError(404, "Portal request not found");
        return fresh;
    }
    return row;
}
async function conversation(
    db: PoolConnection,
    row: RowDataPacket,
    canReply: boolean,
    customerMode: boolean,
): Promise<PortalConversation> {
    const [replies] = await db.execute<RowDataPacket[]>(
        "SELECT id,author_kind,body,DATE_FORMAT(created_at,'%Y-%m-%dT%H:%i:%s') created_at FROM portal_replies WHERE request_id=? ORDER BY created_at,id",
        [row.id],
    );
    return {
        replies: replies.map((r) => ({
            id: r.id,
            author: r.author_kind,
            body: r.body,
            createdAt: r.created_at,
        })),
        rating: row.rating == null ? null : Number(row.rating),
        feedback: row.feedback,
        canReply: canReply && replies.length < 500,
        canAttach: canReply,
        canRate: customerMode && status(row) === "Resolved" && row.rating == null,
    };
}
async function addReply(
    db: PoolConnection,
    row: RowDataPacket,
    user: string,
    kind: "customer" | "agent",
    body: string,
    space: string,
) {
    const [[count]] = await db.execute<RowDataPacket[]>(
        "SELECT COUNT(*) n FROM portal_replies WHERE request_id=?",
        [row.id],
    );
    if (Number(count.n) >= 500) throw new HttpError(409, "Conversation limit reached");
    const id = randomUUID();
    await db.execute(
        "INSERT INTO portal_replies(id,request_id,author_id,author_kind,body) VALUES (?,?,?,?,?)",
        [id, row.id, user, kind, body],
    );
    if (kind === "agent") await portalEvent(db, row.id, "reply");
    if (kind === "customer") {
        const [assignees] = await db.execute<RowDataPacket[]>(
            "SELECT user_id FROM ticket_assignees WHERE ticket_id=? AND deleted_at IS NULL",
            [row.ticket_id],
        );
        for (const recipient of new Set<string>([
            row.reviewer_id,
            ...assignees.map((a) => a.user_id),
        ])) {
            await notifyRequest(
                db,
                row.ticket_id,
                space,
                recipient,
                "A customer sent a portal reply. Open the request conversation.",
                "portal-reply-" + id,
            );
        }
    }
}

portalRoutes.get("/spaces", async (_req, res) => {
    const [rows] = await pool.execute<RowDataPacket[]>(
        "SELECT w.id,w.name FROM portal_customers c JOIN workspaces w ON w.id=c.workspace_id AND w.deleted_at IS NULL WHERE c.user_id=? AND c.enabled=TRUE ORDER BY w.name,w.id",
        [userId(res)],
    );
    res.json({ data: rows.map((r) => ({ id: r.id, name: r.name })) });
});
portalRoutes.get(base + "/catalog", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = userId(res);
    const data = await customer(space, user, async (db) => {
        const [forms] = await db.execute<RowDataPacket[]>(
            "SELECT f.id,f.name,f.description,f.revision,f.fields FROM portal_forms p JOIN request_forms f ON f.id=p.form_id WHERE f.workspace_id=? AND f.enabled=TRUE ORDER BY f.name,f.id",
            [space],
        );
        const [articles] = await db.execute<RowDataPacket[]>(
            "SELECT id,title,category,body FROM portal_articles WHERE workspace_id=? AND published=TRUE ORDER BY title,id",
            [space],
        );
        return {
            services: forms.map((r) => ({
                id: r.id,
                name: r.name,
                description: r.description,
                revision: Number(r.revision),
                fields: r.fields,
            })),
            articles: articles.map(article),
        };
    });
    res.json({ data });
});
portalRoutes.post(base + "/services/:id/submit", async (req, res) => {
    const result = await submitRequest(
        uuid(req.params.space, "Space"),
        uuid(req.params.id, "service"),
        userId(res),
        parseSubmission(req.body),
        true,
    );
    // Never expose the internal ticket URL or ID.
    res.status(result.replayed ? 200 : 201).json({
        data: { id: result.id, replayed: result.replayed },
    });
});
portalRoutes.get(base + "/requests", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = userId(res),
        page = Number(req.query.page ?? 1);
    if (!Number.isInteger(page) || page < 1 || page > 100000)
        throw new HttpError(400, "Invalid page");
    const data = await customer(space, user, async (db) => {
        const [rows] = await db.execute<RowDataPacket[]>(
            selectRequest +
                " AND r.requester_id=? ORDER BY r.created_at DESC,r.id DESC LIMIT 31 OFFSET ?",
            [space, user, (page - 1) * 30],
        );
        return { items: rows.slice(0, 30).map(summary), page, hasMore: rows.length > 30 };
    });
    res.json({ data });
});
portalRoutes.get(base + "/requests/:id", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "request"),
        user = userId(res);
    const data = await customer(space, user, async (db): Promise<PortalRequestDetail> => {
        const row = await requestRow(db, space, id, user, "customer");
        return {
            ...summary(row),
            description: row.description,
            answers: row.answers,
            ...(await conversation(db, row, true, true)),
        };
    });
    res.json({ data });
});
portalRoutes.post(base + "/requests/:id/replies", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "request"),
        user = userId(res),
        body = text(req.body?.body, "reply", 4000);
    limitAccount("portal-reply", user, 60);
    await customer(space, user, async (db) =>
        addReply(
            db,
            await requestRow(db, space, id, user, "customer", true),
            user,
            "customer",
            body,
            space,
        ),
    );
    res.status(201).json({ data: { ok: true } });
});
portalRoutes.post(base + "/requests/:id/rating", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "request"),
        user = userId(res);
    const rating = req.body?.rating,
        feedback = text(req.body?.feedback ?? "", "feedback", 1000, false);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5)
        throw new HttpError(400, "Choose a rating from 1 to 5");
    limitAccount("portal-rating", user, 30);
    await customer(space, user, async (db) => {
        const row = await requestRow(db, space, id, user, "customer", true);
        if (status(row) !== "Resolved" || row.rating != null)
            throw new HttpError(409, "Rating is available once after resolution");
        await db.execute(
            "UPDATE portal_requests SET rating=?,feedback=?,rated_at=NOW(3) WHERE request_id=?",
            [rating, feedback, id],
        );
    });
    res.json({ data: { ok: true } });
});

export async function agent<T>(
    space: string,
    id: string,
    user: string,
    write: boolean,
    action: (db: PoolConnection, row: RowDataPacket, canEdit: boolean) => Promise<T>,
) {
    return inTransaction(async (db) => {
        await lockWorkspace(db, space);
        const role = await requireRole(db, space, user, false, true);
        const row = await requestRow(db, space, id, user, "agent", write);
        const ticket = await getTicket(user, row.ticket_id, db);
        const canEdit = role !== "viewer" && ticket.canEdit;
        if (write && !canEdit) throw new HttpError(403, "Ticket edit access required");
        return action(db, row, canEdit);
    }, true);
}
portalRoutes.get(base + "/agent/:id", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "request"),
        user = userId(res);
    res.json({
        data: await agent(space, id, user, false, (db, row, edit) =>
            conversation(db, row, edit, false),
        ),
    });
});
portalRoutes.post(base + "/agent/:id/replies", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "request"),
        user = userId(res),
        body = text(req.body?.body, "reply", 4000);
    limitAccount("portal-reply", user, 60);
    await agent(space, id, user, true, (db, row) => addReply(db, row, user, "agent", body, space));
    res.status(201).json({ data: { ok: true } });
});

portalRoutes.get(base + "/admin", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = userId(res);
    const data = await manager(space, user, async (db) => {
        const [customers] = await db.execute<RowDataPacket[]>(
            "SELECT u.id,u.full_name name,u.username,(c.enabled AND u.is_active AND u.deleted_at IS NULL) enabled FROM portal_customers c JOIN users u ON u.id=c.user_id WHERE c.workspace_id=? ORDER BY u.full_name,u.id",
            [space],
        );
        const [forms] = await db.execute<RowDataPacket[]>(
            "SELECT f.id,f.name,f.enabled,(p.form_id IS NOT NULL) published FROM request_forms f LEFT JOIN portal_forms p ON p.form_id=f.id WHERE f.workspace_id=? ORDER BY f.name,f.id",
            [space],
        );
        const [articles] = await db.execute<RowDataPacket[]>(
            "SELECT * FROM portal_articles WHERE workspace_id=? ORDER BY title,id",
            [space],
        );
        const [[stats]] = await db.execute<RowDataPacket[]>(
            `SELECT COUNT(*) requests,
                    COALESCE(SUM(t.status='completed'),0) resolved,COUNT(p.rating) ratings,AVG(p.rating) averageRating,
                    COALESCE(SUM(g.resolution_finished_ms<=g.resolution_due_ms),0) resolutionMet,
                    COALESCE(SUM(g.resolution_finished_ms>g.resolution_due_ms),0) resolutionMissed
             FROM portal_requests p JOIN request_submissions r ON r.id=p.request_id
                                    JOIN request_forms f ON f.id=r.form_id JOIN tickets t ON t.id=r.ticket_id AND t.workspace_id=f.workspace_id AND t.deleted_at IS NULL
                                    LEFT JOIN request_governance g ON g.request_id=r.id WHERE f.workspace_id=? AND tm_can_view_ticket(t.id,?)=1`,
            [space, user],
        );
        return {
            customers: customers.map((r) => ({
                id: r.id,
                name: r.name,
                username: r.username,
                enabled: Boolean(r.enabled),
            })),
            forms: forms.map((r) => ({
                id: r.id,
                name: r.name,
                enabled: Boolean(r.enabled),
                published: Boolean(r.published),
            })),
            articles: articles.map((r) => ({
                ...article(r),
                published: Boolean(r.published),
                revision: Number(r.revision),
            })),
            stats: {
                requests: Number(stats.requests),
                resolved: Number(stats.resolved),
                ratings: Number(stats.ratings),
                averageRating: stats.averageRating == null ? null : Number(stats.averageRating),
                resolutionMet: Number(stats.resolutionMet),
                resolutionMissed: Number(stats.resolutionMissed),
            },
        };
    });
    res.json({ data });
});
portalRoutes.post(base + "/admin/customers", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = userId(res),
        handle = text(req.body?.handle, "username or email", 255);
    limitAccount("portal-admin", user, 60);
    await manager(
        space,
        user,
        async (db) => {
            const [users] = await db.execute<RowDataPacket[]>(
                "SELECT id FROM users WHERE is_active=TRUE AND deleted_at IS NULL AND (username=? OR email=?) LIMIT 2",
                [handle, handle],
            );
            if (users.length !== 1) throw new HttpError(404, "Registered account not found");
            const [[count]] = await db.execute<RowDataPacket[]>(
                "SELECT COUNT(*) n FROM portal_customers WHERE workspace_id=?",
                [space],
            );
            const [[existing]] = await db.execute<RowDataPacket[]>(
                "SELECT user_id FROM portal_customers WHERE workspace_id=? AND user_id=?",
                [space, users[0].id],
            );
            if (!existing && Number(count.n) >= 500)
                throw new HttpError(409, "Customer limit reached");
            await db.execute(
                "INSERT INTO portal_customers(workspace_id,user_id) VALUES (?,?) ON DUPLICATE KEY UPDATE enabled=TRUE",
                [space, users[0].id],
            );
            await recordAudit(db, space, user, "portal_customer_access", users[0].id, {
                enabled: 1,
            });
        },
        true,
    );
    res.status(201).json({ data: { ok: true } });
});
portalRoutes.patch(base + "/admin/customers/:id", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = userId(res),
        id = uuid(req.params.id, "customer"),
        enabled = flag(req.body?.enabled);
    limitAccount("portal-admin", user, 60);
    await manager(
        space,
        user,
        async (db) => {
            const [[existing]] = await db.execute<RowDataPacket[]>(
                "SELECT user_id FROM portal_customers WHERE workspace_id=? AND user_id=?",
                [space, id],
            );
            if (!existing) throw new HttpError(404, "Customer not found");
            await db.execute(
                "UPDATE portal_customers SET enabled=? WHERE workspace_id=? AND user_id=?",
                [enabled, space, id],
            );
            if (!enabled) {
                await db.execute(
                    "UPDATE portal_invites i JOIN users u ON u.id=? AND LOWER(u.email)=i.email SET i.revoked_at=NOW(3) WHERE i.workspace_id=? AND i.accepted_at IS NULL AND i.revoked_at IS NULL",
                    [id, space],
                );
                await db.execute(
                    "UPDATE portal_preferences SET email_enabled=FALSE WHERE workspace_id=? AND user_id=?",
                    [space, id],
                );
                await db.execute(
                    `UPDATE portal_events e JOIN request_submissions r ON r.id=e.request_id JOIN tickets t ON t.id=r.ticket_id
                    SET e.email_state='skipped',e.to_email=NULL WHERE t.workspace_id=? AND r.requester_id=? AND e.email_state='pending'`,
                    [space, id],
                );
            }
            await recordAudit(db, space, user, "portal_customer_access", id, {
                enabled: Number(enabled),
            });
        },
        true,
    );
    res.json({ data: { ok: true } });
});
portalRoutes.patch(base + "/admin/forms/:id", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = userId(res),
        id = uuid(req.params.id, "form"),
        published = flag(req.body?.published);
    limitAccount("portal-admin", user, 60);
    await manager(
        space,
        user,
        async (db) => {
            const [[row]] = await db.execute<RowDataPacket[]>(
                "SELECT enabled FROM request_forms WHERE workspace_id=? AND id=?",
                [space, id],
            );
            if (!row) throw new HttpError(404, "Form not found");
            if (published && !row.enabled) throw new HttpError(409, "Enable the form first");
            if (published)
                await db.execute("INSERT IGNORE INTO portal_forms(form_id) VALUES (?)", [id]);
            else await db.execute("DELETE FROM portal_forms WHERE form_id=?", [id]);
            await recordAudit(db, space, user, "portal_form_publication", null, {
                formId: id,
                published: Number(published),
            });
        },
        true,
    );
    res.json({ data: { ok: true } });
});
function articleInput(body: Record<string, unknown>) {
    return {
        title: text(body?.title, "title", 160),
        category: text(body?.category, "category", 80),
        body: text(body?.body, "article", 12000),
        published: flag(body?.published),
    };
}
portalRoutes.post(base + "/admin/articles", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = userId(res),
        input = articleInput(req.body);
    limitAccount("portal-admin", user, 60);
    await manager(
        space,
        user,
        async (db) => {
            const [[count]] = await db.execute<RowDataPacket[]>(
                "SELECT COUNT(*) n FROM portal_articles WHERE workspace_id=?",
                [space],
            );
            if (Number(count.n) >= 100) throw new HttpError(409, "Article limit reached");
            const articleId = randomUUID();
            await db.execute(
                "INSERT INTO portal_articles(id,workspace_id,title,category,body,published) VALUES (?,?,?,?,?,?)",
                [articleId, space, input.title, input.category, input.body, input.published],
            );
            await recordAudit(db, space, user, "portal_article_created", null, {
                articleId,
                published: Number(input.published),
            });
        },
        true,
    );
    res.status(201).json({ data: { ok: true } });
});
portalRoutes.put(base + "/admin/articles/:id", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = userId(res),
        id = uuid(req.params.id, "article"),
        input = articleInput(req.body),
        version = revision(req.body?.revision);
    limitAccount("portal-admin", user, 60);
    await manager(
        space,
        user,
        async (db) => {
            const [[row]] = await db.execute<RowDataPacket[]>(
                "SELECT revision FROM portal_articles WHERE workspace_id=? AND id=?",
                [space, id],
            );
            if (!row) throw new HttpError(404, "Article not found");
            if (Number(row.revision) !== version)
                throw new HttpError(409, "Article changed. Reload.");
            await db.execute(
                "UPDATE portal_articles SET title=?,category=?,body=?,published=?,revision=revision+1 WHERE id=?",
                [input.title, input.category, input.body, input.published, id],
            );
            await recordAudit(db, space, user, "portal_article_updated", null, {
                articleId: id,
                published: Number(input.published),
                revision: version + 1,
            });
        },
        true,
    );
    res.json({ data: { ok: true } });
});
