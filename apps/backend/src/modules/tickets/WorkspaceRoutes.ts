import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { HttpError, uuid } from "../../http";
import { inTransaction } from "./TicketService";

import { recordAudit } from "../production/AuditService";
import { workspaceRole } from "./WorkspaceAccess";
import { organizationManager, organizationRole } from "../organizations/OrganizationAccess";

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
        `SELECT w.id, w.name, m.role, w.organization_id AS organizationId FROM workspace_members m
                                                                                   JOIN workspaces w ON w.id=m.workspace_id AND w.deleted_at IS NULL
         WHERE m.user_id=? AND m.deleted_at IS NULL AND (w.organization_id IS NULL OR EXISTS (SELECT 1 FROM organization_members o WHERE o.organization_id=w.organization_id AND o.user_id=m.user_id)) ORDER BY w.name,w.id`,
        [res.locals.userId],
    );
    res.json({ success: true, data: rows });
});
workspaceRoutes.post("/", async (req, res) => {
    const name = spaceName(req.body?.name);
    const id = randomUUID();
    const organizationId =
        req.body?.organizationId == null ? null : uuid(req.body.organizationId, "organization ID");
    await inTransaction(async (db) => {
        if (organizationId) await organizationManager(db, organizationId, res.locals.userId);
        await db.execute(
            "INSERT INTO workspaces (id,name,owner_id,organization_id) VALUES (?,?,?,?)",
            [id, name, res.locals.userId, organizationId],
        );
        await recordAudit(db, id, res.locals.userId, "space_created", null, { name });
    });
    res.status(201).json({ success: true, data: { id, name, role: "owner", organizationId } });
});
workspaceRoutes.patch("/:id", async (req, res) => {
    const id = uuid(req.params.id, "workspace ID");
    const name = spaceName(req.body?.name);
    const data = await inTransaction(async (db) => {
        const role = await manager(db, id, res.locals.userId);
        await db.execute("UPDATE workspaces SET name=? WHERE id=?", [name, id]);
        await recordAudit(db, id, res.locals.userId, "space_renamed", null, { name });
        const [[space]] = await db.execute<RowDataPacket[]>(
            "SELECT organization_id AS organizationId FROM workspaces WHERE id=?",
            [id],
        );
        return { id, name, role, organizationId: space.organizationId };
    });
    res.json({ success: true, data });
});
workspaceRoutes.delete("/:id", async (req, res) => {
    const id = uuid(req.params.id, "workspace ID");
    await inTransaction(async (db) => {
        if ((await manager(db, id, res.locals.userId)) !== "owner")
            throw new HttpError(403, "Only the owner can delete a Space");
        await recordAudit(db, id, res.locals.userId, "space_deleted");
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
        const [[space]] = await db.execute<RowDataPacket[]>(
            "SELECT organization_id FROM workspaces WHERE id=?",
            [id],
        );
        if (space.organization_id) await organizationRole(db, space.organization_id, target, true);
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
        await recordAudit(db, id, res.locals.userId, "member_added", target, { role });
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
        if (role === "viewer") {
            await db.execute(
                "UPDATE tm_api_tokens SET revoked_at=NOW(3) WHERE workspace_id=? AND user_id=? AND scope='write' AND revoked_at IS NULL",
                [id, target],
            );
        }
        if (old === "admin" && role !== "admin") {
            await db.execute(
                "UPDATE github_integrations SET enabled=FALSE WHERE workspace_id=? AND configured_by=?",
                [id, target],
            );
        }
        await recordAudit(db, id, res.locals.userId, "role_changed", target, {
            from: old,
            to: role,
        });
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
        // Tombstones made by the ticket-delete cascade must not restore a revoked grant.
        // Use an earlier timestamp so even rejoining in the same millisecond cannot revive it.
        await db.execute(
            `UPDATE ticket_assignees a JOIN tickets t ON t.id=a.ticket_id
                SET a.deleted_at=TIMESTAMPADD(MICROSECOND,-1000,a.deleted_at)
             WHERE t.workspace_id=? AND a.user_id=? AND t.deleted_at=a.deleted_at`,
            [id, target],
        );
        await db.execute(
            `UPDATE ticket_shares s JOIN tickets t ON t.id=s.ticket_id
                SET s.deleted_at=TIMESTAMPADD(MICROSECOND,-1000,s.deleted_at)
             WHERE t.workspace_id=? AND s.shared_with_user_id=? AND t.deleted_at=s.deleted_at`,
            [id, target],
        );
        await db.execute(
            `UPDATE page_shares s JOIN pages p ON p.id=s.page_id
                SET s.deleted_at=NOW(3) WHERE p.workspace_id=? AND s.shared_with_user_id=? AND s.deleted_at IS NULL`,
            [id, target],
        );
        await db.execute(
            "UPDATE tm_api_tokens SET revoked_at=NOW(3) WHERE workspace_id=? AND user_id=? AND revoked_at IS NULL",
            [id, target],
        );
        await db.execute(
            "UPDATE github_integrations SET enabled=FALSE WHERE workspace_id=? AND configured_by=?",
            [id, target],
        );
        await db.execute(
            "DELETE l FROM github_ticket_links l JOIN github_integrations g ON g.id=l.integration_id WHERE g.workspace_id=? AND l.actor_id=?",
            [id, target],
        );
        await recordAudit(db, id, res.locals.userId, "member_removed", target, { role: old });
    });
    res.json({ success: true, data: await members(id) });
});
