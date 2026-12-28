import { Router } from "express";
import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import { normalizeViewQuery, type SavedTicketView } from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { HttpError, uuid } from "../../http";
import { workspaceRole } from "../tickets/WorkspaceAccess";
import { inTransaction } from "../tickets/TicketService";

export const savedViewRoutes = Router();

function parseInput(body: unknown) {
    if (!body || typeof body !== "object" || Array.isArray(body))
        throw new HttpError(400, "Invalid view");
    const b = body as Record<string, unknown>;
    if (typeof b.name !== "string" || !b.name.trim() || [...b.name.trim()].length > 80)
        throw new HttpError(400, "View name must have 1–80 characters");
    if (typeof b.query !== "string" || b.query.length > 4096)
        throw new HttpError(400, "Invalid view filters");
    let query: string;
    try {
        query = normalizeViewQuery(b.query, true);
    } catch {
        throw new HttpError(400, "Invalid view filters");
    }
    return { name: b.name.trim(), query };
}

function scope(value: unknown) {
    return value == null ? null : uuid(value, "workspace ID");
}
function toView(r: RowDataPacket): SavedTicketView {
    return { id: r.id, name: r.name, workspaceId: r.workspace_id, query: r.view_query };
}
function duplicate(err: unknown): never {
    if (err && typeof err === "object" && "code" in err && err.code === "ER_DUP_ENTRY")
        throw new HttpError(409, "A view with this name already exists");
    throw err;
}

savedViewRoutes.get("/", async (req, res) => {
    const user = res.locals.userId,
        workspace = scope(req.query.workspaceId);
    if (workspace) await workspaceRole(pool, workspace, user);
    const [rows] = await pool.execute<RowDataPacket[]>(
        "SELECT id,name,workspace_id,view_query FROM ticket_saved_views WHERE user_id=? AND scope_key=? ORDER BY name,id",
        [user, workspace ?? "all"],
    );
    res.json({ data: rows.map(toView) });
});
savedViewRoutes.post("/", async (req, res) => {
    const user = res.locals.userId,
        input = parseInput(req.body),
        workspace = scope(req.body.workspaceId);
    const id = randomUUID();
    try {
        await inTransaction(async (db) => {
            await db.execute("SELECT id FROM users WHERE id=? FOR UPDATE", [user]);
            if (workspace) await workspaceRole(db, workspace, user);
            const [[count]] = await db.execute<RowDataPacket[]>(
                "SELECT COUNT(*) AS n FROM ticket_saved_views WHERE user_id=? AND scope_key=?",
                [user, workspace ?? "all"],
            );
            if (Number(count.n) >= 30)
                throw new HttpError(400, "Maximum 30 views per workspace or global list");
            await db.execute(
                "INSERT INTO ticket_saved_views(id,user_id,workspace_id,name,view_query) VALUES (?,?,?,?,?)",
                [id, user, workspace, input.name, input.query],
            );
        });
    } catch (err) {
        duplicate(err);
    }
    res.status(201).json({
        data: { id, name: input.name, workspaceId: workspace, query: input.query },
    });
});
savedViewRoutes.patch("/:id", async (req, res) => {
    const user = res.locals.userId,
        id = uuid(req.params.id, "view ID"),
        input = parseInput(req.body);
    const data = await inTransaction(async (db) => {
        const [rows] = await db.execute<RowDataPacket[]>(
            "SELECT workspace_id FROM ticket_saved_views WHERE id=? AND user_id=? FOR UPDATE",
            [id, user],
        );
        if (!rows.length) throw new HttpError(404, "View not found");
        const workspace = rows[0].workspace_id as string | null;
        if (workspace) await workspaceRole(db, workspace, user);
        try {
            await db.execute(
                "UPDATE ticket_saved_views SET name=?,view_query=? WHERE id=? AND user_id=?",
                [input.name, input.query, id, user],
            );
        } catch (err) {
            duplicate(err);
        }
        return { id, name: input.name, workspaceId: workspace, query: input.query };
    });
    res.json({ data });
});
savedViewRoutes.delete("/:id", async (req, res) => {
    const id = uuid(req.params.id, "view ID");
    const [r] = await pool.execute<import("mysql2/promise").ResultSetHeader>(
        "DELETE FROM ticket_saved_views WHERE id=? AND user_id=?",
        [id, res.locals.userId],
    );
    if (!r.affectedRows) throw new HttpError(404, "View not found");
    res.json({ success: true });
});
