import { createHash } from "node:crypto";
import { Router } from "express";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { HttpError, uuid } from "../../http";
import { limitAccount } from "../auth/AuthSecurity";
import {
    createTicketInTransaction,
    getTicket,
    inTransaction,
    listTickets,
} from "../tickets/TicketService";
import { workspaceRole } from "../tickets/WorkspaceAccess";
import { exportCsv, inspectCsv } from "./TicketCsv";

export const dataRoutes = Router();

async function writeAccess(db: PoolConnection | typeof pool, space: string, user: string) {
    if ((await workspaceRole(db, space, user)) === "viewer")
        throw new HttpError(403, "Workspace write permission required");
}
async function lockSpace(db: PoolConnection, space: string) {
    await db.execute("SELECT id FROM workspaces WHERE id=? AND deleted_at IS NULL FOR UPDATE", [
        space,
    ]);
}
const pageSize = 50;
function offset(value: unknown) {
    const page = value === undefined ? 1 : Number(value);
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000)
        throw new HttpError(400, "Invalid page");
    return (page - 1) * pageSize;
}
dataRoutes.get("/:space/export", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        user = res.locals.userId;
    await workspaceRole(pool, space, user);
    limitAccount("csv-export", user, 30);
    const tickets = await listTickets(user, space, 2001);
    if (tickets.length > 2000)
        throw new HttpError(
            400,
            "Export supports at most 2,000 visible tickets; use a database backup for larger archives",
        );
    const csv = exportCsv(tickets);
    if (Buffer.byteLength(csv) > 8 * 1024 * 1024)
        throw new HttpError(400, "CSV exceeds 8 MiB; use a database backup for large archives");
    res.json({ data: { csv, count: tickets.length } });
});
dataRoutes.post("/:space/preview", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        user = res.locals.userId;
    await writeAccess(pool, space, user);
    limitAccount("csv-preview", user, 60);
    res.json({ data: inspectCsv(req.body?.csv, space).preview });
});
dataRoutes.post("/:space/import", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        user = res.locals.userId;
    const requestId = uuid(req.body?.requestId, "request ID");
    limitAccount("csv-import", user, 20);
    const { inputs, preview } = inspectCsv(req.body?.csv, space);
    if (preview.errors.length) throw new HttpError(400, "Fix all CSV errors before importing");
    const hash = createHash("sha256").update(req.body.csv).digest("hex");
    const result = await inTransaction(async (db) => {
        // Serialize retry keys for this account, even across different Spaces.
        await db.execute("SELECT id FROM users WHERE id=? FOR UPDATE", [user]);
        await lockSpace(db, space);
        await writeAccess(db, space, user);
        const [previous] = await db.execute<RowDataPacket[]>(
            "SELECT workspace_id,csv_hash,ticket_count FROM ticket_import_batches WHERE user_id=? AND request_id=?",
            [user, requestId],
        );
        if (previous.length) {
            if (previous[0].workspace_id !== space || previous[0].csv_hash !== hash)
                throw new HttpError(409, "Import request ID was already used for different data");
            return { count: Number(previous[0].ticket_count), replayed: true };
        }
        for (const input of inputs) await createTicketInTransaction(db, user, input);
        await db.execute(
            "INSERT INTO ticket_import_batches (user_id,request_id,workspace_id,csv_hash,ticket_count) VALUES (?,?,?,?,?)",
            [user, requestId, space, hash, inputs.length],
        );
        return { count: inputs.length, replayed: false };
    });
    res.status(result.replayed ? 200 : 201).json({ data: result });
});
dataRoutes.get("/:space/trash", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        user = res.locals.userId;
    await writeAccess(pool, space, user);
    const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT id,title,DATE_FORMAT(deleted_at,'%Y-%m-%d %H:%i:%s.%f') deletedAt
        FROM tickets WHERE workspace_id=? AND created_by=? AND deleted_at IS NOT NULL
        ORDER BY deleted_at DESC,id DESC LIMIT 51 OFFSET ?`,
        [space, user, offset(req.query.page)],
    );
    res.json({ data: { rows: rows.slice(0, pageSize), hasMore: rows.length > pageSize } });
});
dataRoutes.post("/:space/trash/:ticket/restore", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        id = uuid(req.params.ticket, "ticket ID"),
        user = res.locals.userId;
    limitAccount("trash-restore", user, 60);
    const ticket = await inTransaction(async (db) => {
        await lockSpace(db, space);
        await writeAccess(db, space, user);
        const [rows] = await db.execute<RowDataPacket[]>(
            "SELECT DATE_FORMAT(deleted_at,'%Y-%m-%d %H:%i:%s.%f') deletedAt FROM tickets WHERE id=? AND workspace_id=? AND created_by=? AND deleted_at IS NOT NULL FOR UPDATE",
            [id, space, user],
        );
        if (!rows.length) throw new HttpError(404, "Deleted ticket not found");
        const when = rows[0].deletedAt;
        // Exclude memberships interrupted since deletion, including account re-invitations.
        await db.execute(
            `UPDATE ticket_assignees a LEFT JOIN workspace_members m ON m.workspace_id=? AND m.user_id=a.user_id
            LEFT JOIN users u ON u.id=a.user_id SET a.deleted_at=TIMESTAMPADD(MICROSECOND,-1000,a.deleted_at)
            WHERE a.ticket_id=? AND a.deleted_at=? AND (m.user_id IS NULL OR m.deleted_at IS NOT NULL OR m.joined_at>? OR u.id IS NULL OR u.deleted_at IS NOT NULL OR u.is_active=0)`,
            [space, id, when, when],
        );
        await db.execute(
            `UPDATE ticket_shares a LEFT JOIN workspace_members m ON m.workspace_id=? AND m.user_id=a.shared_with_user_id
            LEFT JOIN users u ON u.id=a.shared_with_user_id SET a.deleted_at=TIMESTAMPADD(MICROSECOND,-1000,a.deleted_at)
            WHERE a.ticket_id=? AND a.deleted_at=? AND (m.user_id IS NULL OR m.deleted_at IS NOT NULL OR m.joined_at>? OR u.id IS NULL OR u.deleted_at IS NOT NULL OR u.is_active=0)`,
            [space, id, when, when],
        );
        // Historical notifications do not become unread or trigger another delivery.
        await db.execute(
            "UPDATE notifications SET deleted_at=TIMESTAMPADD(MICROSECOND,-1000,deleted_at) WHERE ticket_id=? AND deleted_at=?",
            [id, when],
        );
        await db.execute("UPDATE tickets SET deleted_at=NULL,updated_by=? WHERE id=?", [user, id]);
        await db.execute(
            "INSERT INTO ticket_activity (ticket_id,actor_id,action,changes) VALUES (?,?,'restored',JSON_OBJECT())",
            [id, user],
        );
        return getTicket(user, id, db);
    });
    res.json({ data: ticket });
});
dataRoutes.get("/:space/audit", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        user = res.locals.userId;
    const role = await workspaceRole(pool, space, user);
    if (role !== "owner" && role !== "admin")
        throw new HttpError(403, "Space management permission required");
    const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT CAST(a.id AS CHAR) id,a.action,a.details,u.full_name actor,v.full_name target,
        DATE_FORMAT(a.created_at,'%Y-%m-%d %H:%i:%s.%f') createdAt
        FROM workspace_audit_log a LEFT JOIN users u ON u.id=a.actor_id
        LEFT JOIN users v ON v.id=a.target_user_id WHERE a.workspace_id=?
        ORDER BY a.id DESC LIMIT 51 OFFSET ?`,
        [space, offset(req.query.page)],
    );
    res.json({ data: { rows: rows.slice(0, pageSize), hasMore: rows.length > pageSize } });
});
