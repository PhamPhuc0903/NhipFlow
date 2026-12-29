import { Router } from "express";

import type { PoolConnection, RowDataPacket, ResultSetHeader } from "mysql2/promise";
import type { NotificationPreferences, SpaceMessage, WorkTimer } from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { HttpError, uuid } from "../../http";
import { limitAccount } from "../auth/AuthSecurity";
import { getTicket, inTransaction } from "../tickets/TicketService";
import { workspaceRole } from "../tickets/WorkspaceAccess";
import { mentionAudience } from "./Mentions";

export const personalRoutes = Router();

async function touchPersonal(db: PoolConnection, user: string) {
    await db.execute(
        "INSERT INTO personal_timer_versions(user_id) VALUES (?) ON DUPLICATE KEY UPDATE revision=revision+1",
        [user],
    );
}
async function touchSpace(db: PoolConnection, space: string) {
    await db.execute(
        "INSERT INTO realtime_space_versions(workspace_id) VALUES (?) ON DUPLICATE KEY UPDATE revision=revision+1",
        [space],
    );
}
async function lockedSpace(db: PoolConnection, space: string, user: string, write = false) {
    // Same lock order as membership management. A leave/removal can't race a chat write.
    await db.execute("SELECT id FROM workspaces WHERE id=? AND deleted_at IS NULL FOR UPDATE", [
        space,
    ]);
    const role = await workspaceRole(db, space, user);
    if (write && role === "viewer") throw new HttpError(403, "Space write permission required");
    return role;
}
function message(row: RowDataPacket): SpaceMessage {
    return {
        id: row.id,
        authorId: row.authorId,
        authorName: row.authorName,
        avatarUrl: row.avatarUrl,
        body: row.body,
        createdAt: row.createdAt,
        own: Boolean(row.own),
    };
}
const messageSelect = `SELECT CAST(c.id AS CHAR) id,c.author_id authorId,COALESCE(u.full_name,'Former member') authorName,u.avatar_url avatarUrl,
    c.body,DATE_FORMAT(c.created_at,'%Y-%m-%d %H:%i:%s.%f') createdAt,(c.author_id=?) own,c.deleted_at
    FROM workspace_messages c LEFT JOIN users u ON u.id=c.author_id AND u.deleted_at IS NULL
    WHERE c.workspace_id=?`;
function messageId(value: unknown) {
    if (
        typeof value !== "string" ||
        !/^[1-9]\d{0,19}$/.test(value) ||
        BigInt(value) > 18446744073709551615n
    )
        throw new HttpError(400, "Invalid message cursor");
    return value;
}
personalRoutes.get("/spaces/:space/messages", async (req, res) => {
    const space = uuid(req.params.space, "Space ID"),
        user = res.locals.userId;
    const before = req.query.before === undefined ? null : messageId(req.query.before);
    const data = await inTransaction(async (db) => {
        await workspaceRole(db, space, user);
        const [rows] = await db.execute<RowDataPacket[]>(
            messageSelect +
                " AND c.deleted_at IS NULL" +
                (before ? " AND c.id<CAST(? AS UNSIGNED)" : "") +
                " ORDER BY c.id DESC LIMIT 51",
            before ? [user, space, before] : [user, space],
        );
        const items = rows.slice(0, 50).map(message).reverse();
        return { items, nextCursor: rows.length > 50 ? items[0].id : null };
    });
    res.json({ data });
});
personalRoutes.post("/spaces/:space/messages", async (req, res) => {
    const space = uuid(req.params.space, "Space ID"),
        user = res.locals.userId,
        client = uuid(req.body?.clientId, "Request ID");
    const body: unknown = req.body?.body;
    if (typeof body !== "string" || !body.trim() || [...body.trim()].length > 2000)
        throw new HttpError(400, "Message must contain 1–2000 characters");
    const text = body.trim();
    limitAccount("space-chat", user, 240);
    const result = await inTransaction(async (db) => {
        await lockedSpace(db, space, user, true);
        const [previous] = await db.execute<RowDataPacket[]>(
            messageSelect + " AND c.author_id=? AND c.client_id=?",
            [user, space, user, client],
        );
        if (previous.length) {
            if (previous[0].body !== text || previous[0].deleted_at)
                throw new HttpError(409, "Message request was already used");
            return { row: message(previous[0]), replayed: true };
        }
        await db.execute(
            "INSERT INTO workspace_messages(workspace_id,author_id,client_id,body) VALUES (?,?,?,?)",
            [space, user, client, text],
        );
        const [rows] = await db.execute<RowDataPacket[]>(
            messageSelect + " AND c.author_id=? AND c.client_id=?",
            [user, space, user, client],
        );
        await touchSpace(db, space);
        return { row: message(rows[0]), replayed: false };
    });
    res.status(result.replayed ? 200 : 201).json({ data: result.row });
});
personalRoutes.delete("/spaces/:space/messages/:message", async (req, res) => {
    const space = uuid(req.params.space, "Space ID"),
        id = messageId(req.params.message),
        user = res.locals.userId;
    limitAccount("space-chat", user, 240);
    await inTransaction(async (db) => {
        await lockedSpace(db, space, user, true);
        const [result] = await db.execute<ResultSetHeader>(
            "UPDATE workspace_messages SET deleted_at=NOW(3) WHERE id=CAST(? AS UNSIGNED) AND workspace_id=? AND author_id=? AND deleted_at IS NULL",
            [id, space, user],
        );
        if (!result.affectedRows) throw new HttpError(404, "Own message not found");
        await touchSpace(db, space);
    });
    res.json({ success: true });
});

personalRoutes.get("/tickets/:id/mentions", async (req, res) => {
    const id = uuid(req.params.id, "Ticket ID"),
        user = res.locals.userId;
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 64) : "";
    const data = await inTransaction(async (db) => {
        const ticket = await getTicket(user, id, db);
        if (!ticket.canComment) throw new HttpError(403, "Ticket comment permission required");
        const [rows] = await db.execute<RowDataPacket[]>(
            "SELECT u.id,u.username,u.full_name fullName,u.avatar_url avatarUrl " +
                mentionAudience +
                " AND (LOCATE(?,u.username)>0 OR LOCATE(?,u.full_name)>0) ORDER BY u.full_name,u.id LIMIT 50",
            [ticket.workspaceId, user, id, q, q],
        );
        return rows;
    });
    res.json({ data });
});
personalRoutes.put("/tickets/:id/following", async (req, res) => {
    const id = uuid(req.params.id, "Ticket ID"),
        user = res.locals.userId,
        following: unknown = req.body?.following;
    if (typeof following !== "boolean") throw new HttpError(400, "Choose following or muted");
    limitAccount("following", user, 120);
    await inTransaction(async (db) => {
        const ticket = await getTicket(user, id, db);
        await workspaceRole(db, ticket.workspaceId, user);
        await db.execute(
            "INSERT INTO ticket_follow_preferences(ticket_id,user_id,following) VALUES (?,?,?) ON DUPLICATE KEY UPDATE following=?",
            [id, user, following, following],
        );
        await touchPersonal(db, user);
    });
    res.json({ data: { following } });
});

const maxMs = 86400000;
const timerSelect = `SELECT id,ticket_id,running_since,LEAST(86400000,elapsed_ms+
    IF(running_since IS NULL,0,GREATEST(0,TIMESTAMPDIFF(MICROSECOND,running_since,NOW(3)) DIV 1000))) duration
    FROM active_work_timers WHERE user_id=?`;
async function timerView(
    db: PoolConnection | typeof pool,
    user: string,
    row?: RowDataPacket,
): Promise<WorkTimer | null> {
    if (!row) return null;
    let ticketTitle: null | string = null,
        workspaceName: null | string = null,
        canWork = false;
    try {
        const ticket = await getTicket(user, row.ticket_id, db);
        await workspaceRole(db, ticket.workspaceId, user);
        ticketTitle = ticket.title;
        workspaceName = ticket.workspaceName;
        canWork = ticket.canMove;
    } catch (e) {
        if (!(e instanceof HttpError) || ![403, 404].includes(e.status)) throw e;
    }
    const elapsedMs = Number(row.duration);
    return {
        id: row.id,
        ticketId: row.ticket_id,
        ticketTitle,
        workspaceName,
        canWork,
        running: row.running_since !== null && elapsedMs < maxMs,
        elapsedMs,
    };
}
async function lockAccount(db: PoolConnection, user: string) {
    await db.execute(
        "SELECT id FROM users WHERE id=? AND deleted_at IS NULL AND is_active=1 FOR UPDATE",
        [user],
    );
}
async function workPermission(db: PoolConnection, user: string, id: string) {
    await db.execute("SELECT id FROM tickets WHERE id=? AND deleted_at IS NULL FOR UPDATE", [id]);
    const ticket = await getTicket(user, id, db);
    if (!ticket.canMove) throw new HttpError(403, "Ticket work permission required");
    return ticket;
}
async function readTimer(db: PoolConnection | typeof pool, user: string) {
    const [rows] = await db.execute<RowDataPacket[]>(timerSelect, [user]);
    return timerView(db, user, rows[0]);
}
personalRoutes.get("/timer", async (_req, res) => {
    const data = await inTransaction((db) => readTimer(db, res.locals.userId));
    res.json({ data });
});
personalRoutes.post("/timer/start", async (req, res) => {
    const user = res.locals.userId,
        ticket = uuid(req.body?.ticketId, "Ticket ID"),
        id = uuid(req.body?.requestId, "Timer ID");
    limitAccount("timer", user, 180);
    const data = await inTransaction(async (db) => {
        await lockAccount(db, user);
        const [rows] = await db.execute<RowDataPacket[]>(timerSelect + " FOR UPDATE", [user]);
        if (rows.length) {
            if (rows[0].id === id && rows[0].ticket_id === ticket)
                return timerView(db, user, rows[0]);
            throw new HttpError(409, "You already have a running or paused timer");
        }
        const [logged] = await db.execute<RowDataPacket[]>(
            "SELECT id FROM agile_worklogs WHERE id=? AND user_id=?",
            [id, user],
        );
        if (logged.length) throw new HttpError(409, "This timer was already saved");
        await workPermission(db, user, ticket);
        await db.execute(
            "INSERT INTO active_work_timers(user_id,id,ticket_id,running_since) VALUES (?,?,?,NOW(3))",
            [user, id, ticket],
        );
        await touchPersonal(db, user);
        return readTimer(db, user);
    });
    res.status(201).json({ data });
});
personalRoutes.post("/timer/:action", async (req, res) => {
    const user = res.locals.userId,
        id = uuid(req.body?.timerId, "Timer ID"),
        action = req.params.action;
    if (!["pause", "resume", "stop", "discard"].includes(action))
        throw new HttpError(400, "Invalid timer action");
    limitAccount("timer", user, 180);
    const result = await inTransaction(async (db) => {
        await lockAccount(db, user);
        const [rows] = await db.execute<RowDataPacket[]>(timerSelect + " FOR UPDATE", [user]);
        const row = rows[0];
        if (!row || row.id !== id) {
            if (action === "stop") {
                const [logs] = await db.execute<RowDataPacket[]>(
                    "SELECT minutes FROM agile_worklogs WHERE id=? AND user_id=?",
                    [id, user],
                );
                if (logs.length)
                    return {
                        timer: await timerView(db, user, row),
                        savedMinutes: Number(logs[0].minutes),
                    };
            }
            throw new HttpError(409, "Timer changed on another device. Refresh and try again.");
        }
        const duration = Number(row.duration);
        let savedMinutes: number | undefined;
        if (action === "discard") {
            await db.execute("DELETE FROM active_work_timers WHERE user_id=? AND id=?", [user, id]);
        } else if (action === "pause") {
            // Pausing never requires retained ticket permissions; prevents unwanted accumulation.
            await db.execute(
                "UPDATE active_work_timers SET elapsed_ms=?,running_since=NULL WHERE user_id=? AND id=?",
                [duration, user, id],
            );
        } else if (action === "resume") {
            await workPermission(db, user, row.ticket_id);
            if (duration >= maxMs)
                throw new HttpError(400, "Timer reached 24 hours. Save or discard it.");
            await db.execute(
                "UPDATE active_work_timers SET running_since=COALESCE(running_since,NOW(3)) WHERE user_id=? AND id=?",
                [user, id],
            );
        } else {
            await workPermission(db, user, row.ticket_id);
            const [[count]] = await db.execute<RowDataPacket[]>(
                "SELECT COUNT(*) cnt FROM agile_worklogs WHERE ticket_id=? AND user_id=?",
                [row.ticket_id, user],
            );
            if (Number(count.cnt) >= 2000) throw new HttpError(400, "Worklog limit reached");
            savedMinutes = Math.min(1440, Math.max(1, Math.ceil(duration / 60000)));
            await db.execute(
                "INSERT INTO agile_worklogs(id,ticket_id,user_id,work_date,minutes,note) VALUES (?,?,?,CURDATE(),?,'Tracked time')",
                [id, row.ticket_id, user, savedMinutes],
            );
            await db.execute("DELETE FROM active_work_timers WHERE user_id=? AND id=?", [user, id]);
        }
        await touchPersonal(db, user);
        return {
            timer: await readTimer(db, user),
            ...(savedMinutes === undefined ? {} : { savedMinutes }),
        };
    });
    res.json({ data: result });
});

const defaults: NotificationPreferences = {
    emailEnabled: true,
    emailTicketChange: true,
    emailDueSoon: true,
    dueSoonHours: 24,
};
async function preferences(user: string): Promise<NotificationPreferences> {
    const [rows] = await pool.execute<RowDataPacket[]>(
        "SELECT email_enabled,email_ticket_change,email_due_soon,due_soon_hours FROM notification_preferences WHERE user_id=? AND deleted_at IS NULL",
        [user],
    );
    const r = rows[0];
    return r
        ? {
              emailEnabled: Boolean(r.email_enabled),
              emailTicketChange: Boolean(r.email_ticket_change),
              emailDueSoon: Boolean(r.email_due_soon),
              dueSoonHours: Number(r.due_soon_hours),
          }
        : defaults;
}
personalRoutes.get("/notification-preferences", async (_req, res) =>
    res.json({ data: await preferences(res.locals.userId) }),
);
personalRoutes.put("/notification-preferences", async (req, res) => {
    const user = res.locals.userId,
        { emailEnabled, emailTicketChange, emailDueSoon, dueSoonHours } = req.body ?? {};
    if (
        [emailEnabled, emailTicketChange, emailDueSoon].some((v) => typeof v !== "boolean") ||
        !Number.isInteger(dueSoonHours) ||
        dueSoonHours < 1 ||
        dueSoonHours > 168
    )
        throw new HttpError(400, "Choose email options and a reminder window of 1–168 hours");
    limitAccount("notification-preferences", user, 60);
    await pool.execute(
        `INSERT INTO notification_preferences(user_id,email_enabled,email_ticket_change,email_due_soon,due_soon_hours) VALUES (?,?,?,?,?)
       ON DUPLICATE KEY UPDATE email_enabled=?,email_ticket_change=?,email_due_soon=?,due_soon_hours=?,deleted_at=NULL`,
        [
            user,
            emailEnabled,
            emailTicketChange,
            emailDueSoon,
            dueSoonHours,
            emailEnabled,
            emailTicketChange,
            emailDueSoon,
            dueSoonHours,
        ],
    );
    res.json({ data: await preferences(user) });
});
