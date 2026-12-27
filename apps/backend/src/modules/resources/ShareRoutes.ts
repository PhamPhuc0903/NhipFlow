import { Router } from "express";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { randomUUID } from "node:crypto";
import { HttpError, uuid } from "../../http";
import { inTransaction } from "../tickets/TicketService";
import { workspaceRole } from "../tickets/WorkspaceAccess";

export const shareRoutes = Router();
function kind(value: unknown) {
    if (value !== "tickets" && value !== "pages") throw new HttpError(404, "Unknown resource");
    return value;
}
async function owner(db: PoolConnection, table: "tickets" | "pages", id: string, user: string) {
    const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT r.workspace_id,r.created_by,r.title,r.visibility FROM ${table} r JOIN workspaces w ON w.id=r.workspace_id WHERE r.id=? AND r.deleted_at IS NULL AND w.deleted_at IS NULL FOR UPDATE`,
        [id],
    );
    const row = rows[0];
    if (!row || row.created_by !== user) throw new HttpError(404, "Resource unavailable");
    if ((await workspaceRole(db, row.workspace_id, user)) === "viewer")
        throw new HttpError(403, "Owner write permission required");
    return row;
}
function shareTable(table: "tickets" | "pages") {
    return table === "tickets"
        ? { name: "ticket_shares", col: "ticket_id", type: "ticket_shared" }
        : { name: "page_shares", col: "page_id", type: "page_shared" };
}
async function list(db: PoolConnection, table: "tickets" | "pages", id: string) {
    const { name, col } = shareTable(table);
    const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT s.id,s.shared_with_user_id AS userId,u.full_name AS name,s.permission FROM ${name} s JOIN users u ON u.id=s.shared_with_user_id WHERE s.${col}=? AND s.deleted_at IS NULL AND u.deleted_at IS NULL AND u.is_active=1 ORDER BY u.full_name`,
        [id],
    );
    return rows;
}
shareRoutes.get("/:kind/:id/shares", async (req, res) => {
    const table = kind(req.params.kind),
        id = uuid(req.params.id, "resource ID");
    const data = await inTransaction(async (db) => {
        const row = await owner(db, table, id, res.locals.userId);
        return { visibility: row.visibility, shares: await list(db, table, id) };
    });
    res.json({ data });
});
shareRoutes.post("/:kind/:id/shares", async (req, res) => {
    const table = kind(req.params.kind),
        id = uuid(req.params.id, "resource ID"),
        user = uuid(req.body?.userId, "member ID"),
        permission = req.body?.permission;
    if (
        permission !== "view" &&
        permission !== "edit" &&
        !(table === "tickets" && permission === "comment")
    )
        throw new HttpError(400, "Invalid share permission");
    const data = await inTransaction(async (db) => {
        const row = await owner(db, table, id, res.locals.userId);
        if (user === res.locals.userId) throw new HttpError(400, "You own this resource");
        const [active] = await db.execute<RowDataPacket[]>(
            `SELECT m.role FROM workspace_members m JOIN users u ON u.id=m.user_id WHERE m.workspace_id=? AND m.user_id=? AND m.deleted_at IS NULL AND u.deleted_at IS NULL AND u.is_active=1 FOR SHARE`,
            [row.workspace_id, user],
        );
        if (!active.length) throw new HttpError(400, "Choose an active Space member");
        if (active[0].role === "viewer" && permission !== "view")
            throw new HttpError(400, "Viewers can only view");
        const { name, col, type } = shareTable(table);
        const [old] = await db.execute<RowDataPacket[]>(
            `SELECT id,permission FROM ${name} WHERE ${col}=? AND shared_with_user_id=? AND deleted_at IS NULL`,
            [id, user],
        );
        await db.execute(`UPDATE ${table} SET visibility='shared' WHERE id=?`, [id]);
        if (old.length)
            await db.execute(`UPDATE ${name} SET permission=? WHERE id=?`, [permission, old[0].id]);
        else {
            await db.execute(
                `INSERT INTO ${name} (id,${col},shared_with_user_id,permission,shared_by) VALUES (?,?,?,?,?)`,
                [randomUUID(), id, user, permission, res.locals.userId],
            );
            await db.execute(
                `INSERT INTO notifications (user_id,type,${col},title,body) VALUES (?,?,?,LEFT(CONCAT('Shared with you: ',?),500),'A resource has been shared with you.')`,
                [user, type, id, row.title],
            );
        }
        return { visibility: "shared", shares: await list(db, table, id) };
    });
    res.status(201).json({ data });
});
shareRoutes.delete("/:kind/:id/shares/:share", async (req, res) => {
    const table = kind(req.params.kind),
        id = uuid(req.params.id, "resource ID"),
        share = uuid(req.params.share, "share ID");
    const data = await inTransaction(async (db) => {
        await owner(db, table, id, res.locals.userId);
        const { name, col } = shareTable(table);
        await db.execute(
            `UPDATE ${name} SET deleted_at=NOW(3) WHERE id=? AND ${col}=? AND deleted_at IS NULL`,
            [share, id],
        );
        const shares = await list(db, table, id);
        if (!shares.length)
            await db.execute(`UPDATE ${table} SET visibility='private' WHERE id=?`, [id]);
        return { visibility: shares.length ? "shared" : "private", shares };
    });
    res.json({ data });
});
shareRoutes.delete("/:kind/:id/shares", async (req, res) => {
    const table = kind(req.params.kind),
        id = uuid(req.params.id, "resource ID");
    await inTransaction(async (db) => {
        await owner(db, table, id, res.locals.userId);
        const { name, col } = shareTable(table);
        await db.execute(
            `UPDATE ${name} SET deleted_at=NOW(3) WHERE ${col}=? AND deleted_at IS NULL`,
            [id],
        );
        await db.execute(`UPDATE ${table} SET visibility='private' WHERE id=?`, [id]);
    });
    res.json({ data: { visibility: "private", shares: [] } });
});
