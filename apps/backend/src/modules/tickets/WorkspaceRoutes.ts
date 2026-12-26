import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { RowDataPacket } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { HttpError, uuid } from "../../http";

export const workspaceRoutes = Router();

workspaceRoutes.get("/", async (_req, res) => {
    const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT w.id, w.name, m.role FROM workspace_members m
         JOIN workspaces w ON w.id = m.workspace_id AND w.deleted_at IS NULL
         WHERE m.user_id = ? AND m.deleted_at IS NULL ORDER BY w.name, w.id`,
        [res.locals.userId],
    );
    res.json({ success: true, data: rows });
});

workspaceRoutes.post("/", async (req, res) => {
    const name = req.body?.name;
    if (typeof name !== "string" || !name.trim() || [...name.trim()].length > 255)
        throw new HttpError(400, "Space name must contain 1 to 255 characters");
    const id = randomUUID();
    // The existing workspace trigger automatically grants owner membership.
    await pool.execute("INSERT INTO workspaces (id, name, owner_id) VALUES (?, ?, ?)", [
        id,
        name.trim(),
        res.locals.userId,
    ]);
    res.status(201).json({ success: true, data: { id, name: name.trim(), role: "owner" } });
});

workspaceRoutes.get("/:id/members", async (req, res) => {
    const id = uuid(req.params.id, "workspace ID");
    const [membership] = await pool.execute<RowDataPacket[]>(
        `SELECT m.role FROM workspace_members m
         JOIN workspaces w ON w.id = m.workspace_id AND w.deleted_at IS NULL
         WHERE m.workspace_id = ? AND m.user_id = ? AND m.deleted_at IS NULL`,
        [id, res.locals.userId],
    );
    if (!membership.length) throw new HttpError(403, "Workspace membership required");
    const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT u.id, u.full_name AS fullName, u.avatar_url AS avatarUrl
         FROM workspace_members m JOIN users u ON u.id = m.user_id
         WHERE m.workspace_id = ? AND m.deleted_at IS NULL AND u.deleted_at IS NULL
           AND u.is_active = 1 ORDER BY u.full_name, u.id`,
        [id],
    );
    res.json({ success: true, data: rows });
});
