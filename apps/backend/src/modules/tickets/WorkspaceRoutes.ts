import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { HttpError, uuid } from "../../http";
import { inTransaction } from "./TicketService";

import { workspaceRole } from "./WorkspaceAccess";

export const workspaceRoutes = Router();

function spaceName(value: unknown) {
    if (typeof value !== "string" || !value.trim() || [...value.trim()].length > 255)
        throw new HttpError(400, "Space name must contain 1 to 255 characters");
    return value.trim();
}
function memberRole(value: unknown) {
    if (value !== "admin" && value !== "member" && value !== "viewer")
        throw new HttpError(400, "Choose admin, member or viewer");
    return value;
}
async function manager(db: PoolConnection, id: string, user: string) {
    await db.execute("SELECT id FROM workspaces WHERE id=? AND deleted_at IS NULL FOR UPDATE", [
        id,
    ]);
    const role = await workspaceRole(db, id, user);
    if (role !== "owner" && role !== "admin")
        throw new HttpError(403, "Space management permission required");
    return role;
}
async function members(id: string) {
    const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT u.id, u.full_name AS fullName, u.avatar_url AS avatarUrl, u.username, m.role
         FROM workspace_members m JOIN users u ON u.id=m.user_id
         WHERE m.workspace_id=? AND m.deleted_at IS NULL AND u.deleted_at IS NULL AND u.is_active=1
         ORDER BY FIELD(m.role,'owner','admin','member','viewer'), u.full_name, u.id`,
        [id],
    );
    return rows;
}
workspaceRoutes.get("/", async (_req, res) => {
    const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT w.id, w.name, m.role FROM workspace_members m
         JOIN workspaces w ON w.id=m.workspace_id AND w.deleted_at IS NULL
         WHERE m.user_id=? AND m.deleted_at IS NULL ORDER BY w.name,w.id`,
        [res.locals.userId],
    );
    res.json({ success: true, data: rows });
});
workspaceRoutes.post("/", async (req, res) => {
    const name = spaceName(req.body?.name);
    const id = randomUUID();
    await pool.execute("INSERT INTO workspaces (id,name,owner_id) VALUES (?,?,?)", [
        id,
        name,
        res.locals.userId,
    ]);
    res.status(201).json({ success: true, data: { id, name, role: "owner" } });
});
workspaceRoutes.patch("/:id", async (req, res) => {
    const id = uuid(req.params.id, "workspace ID");
    const name = spaceName(req.body?.name);
    const role = await inTransaction(async (db) => {
        const role = await manager(db, id, res.locals.userId);
        await db.execute("UPDATE workspaces SET name=? WHERE id=?", [name, id]);
        return role;
    });
    res.json({ success: true, data: { id, name, role } });
});
workspaceRoutes.delete("/:id", async (req, res) => {
    const id = uuid(req.params.id, "workspace ID");
    await inTransaction(async (db) => {
        if ((await manager(db, id, res.locals.userId)) !== "owner")
            throw new HttpError(403, "Only the owner can delete a Space");
        await db.execute("UPDATE workspaces SET deleted_at=NOW(3) WHERE id=?", [id]);
    });
    res.json({ success: true });
});
workspaceRoutes.get("/:id/members", async (req, res) => {
    const id = uuid(req.params.id, "workspace ID");
    await workspaceRole(pool, id, res.locals.userId);
    res.json({ success: true, data: await members(id) });
});
workspaceRoutes.post("/:id/members", async (req, res) => {
    const id = uuid(req.params.id, "workspace ID");
    const role = memberRole(req.body?.role ?? "member");
    const handle = req.body?.handle;
    if (typeof handle !== "string" || !handle.trim() || handle.length > 255)
        throw new HttpError(400, "Enter a registered username or email");
    await inTransaction(async (db) => {
        const actor = await manager(db, id, res.locals.userId);
        if (role === "admin" && actor !== "owner")
            throw new HttpError(403, "Only the owner can appoint admins");
        const [users] = await db.execute<RowDataPacket[]>(
            "SELECT id FROM users WHERE is_active=1 AND deleted_at IS NULL AND (username=? OR email=?) LIMIT 2",
            [handle.trim(), handle.trim()],
        );
        if (users.length !== 1) throw new HttpError(404, "Registered account not found");
        const target = users[0].id;
        const [existing] = await db.execute<RowDataPacket[]>(
            "SELECT role,deleted_at FROM workspace_members WHERE workspace_id=? AND user_id=? FOR UPDATE",
            [id, target],
        );
        if (existing.length && !existing[0].deleted_at)
            throw new HttpError(409, "Account is already a Space member");
        await db.execute(
            `INSERT INTO workspace_members (workspace_id,user_id,role) VALUES (?,?,?)
          ON DUPLICATE KEY UPDATE role=?,deleted_at=NULL,joined_at=NOW(3)`,
            [id, target, role, role],
        );
    });
    res.status(201).json({ success: true, data: await members(id) });
});
workspaceRoutes.patch("/:id/members/:user", async (req, res) => {
    const id = uuid(req.params.id, "workspace ID"),
        target = uuid(req.params.user, "member ID");
    const role = memberRole(req.body?.role);
    await inTransaction(async (db) => {
        const actor = await manager(db, id, res.locals.userId);
        const old = await workspaceRole(db, id, target);
        if (
            target === res.locals.userId ||
            old === "owner" ||
            (actor !== "owner" && (old === "admin" || role === "admin"))
        )
            throw new HttpError(403, "Cannot change this member's role");
        await db.execute("UPDATE workspace_members SET role=? WHERE workspace_id=? AND user_id=?", [
            role,
            id,
            target,
        ]);
    });
    res.json({ success: true, data: await members(id) });
});
workspaceRoutes.delete("/:id/members/:user", async (req, res) => {
    const id = uuid(req.params.id, "workspace ID"),
        target = uuid(req.params.user, "member ID");
    await inTransaction(async (db) => {
        const actor = await manager(db, id, res.locals.userId);
        const old = await workspaceRole(db, id, target);
        if (
            target === res.locals.userId ||
            old === "owner" ||
            (actor !== "owner" && old === "admin")
        )
            throw new HttpError(403, "Cannot remove this member");
        await db.execute(
            "UPDATE workspace_members SET deleted_at=NOW(3) WHERE workspace_id=? AND user_id=?",
            [id, target],
        );
        await db.execute(
            `UPDATE ticket_assignees a JOIN tickets t ON t.id=a.ticket_id
            SET a.deleted_at=NOW(3) WHERE t.workspace_id=? AND a.user_id=? AND a.deleted_at IS NULL`,
            [id, target],
        );
        await db.execute(
            `UPDATE ticket_shares s JOIN tickets t ON t.id=s.ticket_id
            SET s.deleted_at=NOW(3) WHERE t.workspace_id=? AND s.shared_with_user_id=? AND s.deleted_at IS NULL`,
            [id, target],
        );
        await db.execute(
            `UPDATE page_shares s JOIN pages p ON p.id=s.page_id
            SET s.deleted_at=NOW(3) WHERE p.workspace_id=? AND s.shared_with_user_id=? AND s.deleted_at IS NULL`,
            [id, target],
        );
    });
    res.json({ success: true, data: await members(id) });
});
