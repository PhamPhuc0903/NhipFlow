import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { HttpError, uuid } from "../../http";
import { inTransaction } from "../tickets/TicketService";
import { recordAudit } from "../production/AuditService";
import { enforceAdmission, governanceEvent } from "../security/GovernanceService";
import { organizationManager, organizationRole } from "./OrganizationAccess";

export const organizationRoutes = Router();

function name(value: unknown) {
    if (typeof value !== "string" || !value.trim() || [...value.trim()].length > 120)
        throw new HttpError(400, "Organization name must contain 1 to 120 characters");
    return value.trim();
}
function memberRole(value: unknown) {
    if (value !== "admin" && value !== "member") throw new HttpError(400, "Choose admin or member");
    return value;
}
async function members(db: PoolConnection | typeof pool, id: string) {
    const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT u.id,u.username,u.full_name AS fullName,u.avatar_url AS avatarUrl,m.role
         FROM organization_members m JOIN users u ON u.id=m.user_id
         WHERE m.organization_id=? AND u.deleted_at IS NULL AND u.is_active=1
         ORDER BY FIELD(m.role,'owner','admin','member'),u.full_name,u.id`,
        [id],
    );
    return rows;
}
organizationRoutes.get("/", async (_req, res) => {
    const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT o.id,o.name,m.role FROM organization_members m
                                            JOIN organizations o ON o.id=m.organization_id WHERE m.user_id=?
         ORDER BY o.name,o.id`,
        [res.locals.userId],
    );
    res.json({ data: rows });
});
organizationRoutes.post("/", async (req, res) => {
    const title = name(req.body?.name);
    const id = randomUUID();
    await inTransaction(async (db) => {
        await db.execute("INSERT INTO organizations(id,name,owner_id) VALUES (?,?,?)", [
            id,
            title,
            res.locals.userId,
        ]);
        await db.execute(
            "INSERT INTO organization_members(organization_id,user_id,role) VALUES (?,?,'owner')",
            [id, res.locals.userId],
        );
        await governanceEvent(db, id, res.locals.userId, "organization_created");
    });
    res.status(201).json({ data: { id, name: title, role: "owner" } });
});
organizationRoutes.patch("/:id", async (req, res) => {
    const id = uuid(req.params.id, "organization ID"),
        title = name(req.body?.name);
    const role = await inTransaction(async (db) => {
        const role = await organizationManager(db, id, res.locals.userId);
        await db.execute("UPDATE organizations SET name=? WHERE id=?", [title, id]);
        await governanceEvent(db, id, res.locals.userId, "organization_renamed", { name: title });
        return role;
    });
    res.json({ data: { id, name: title, role } });
});
organizationRoutes.get("/:id/members", async (req, res) => {
    const id = uuid(req.params.id, "organization ID");
    const data = await inTransaction(async (db) => {
        await organizationRole(db, id, res.locals.userId, true);
        return members(db, id);
    });
    res.json({ data });
});
organizationRoutes.post("/:id/members", async (req, res) => {
    const id = uuid(req.params.id, "organization ID"),
        role = memberRole(req.body?.role ?? "member");
    const handle = req.body?.handle;
    if (typeof handle !== "string" || !handle.trim() || handle.length > 255)
        throw new HttpError(400, "Enter a registered username or email");
    const data = await inTransaction(async (db) => {
        const actor = await organizationManager(db, id, res.locals.userId);
        if (role === "admin" && actor !== "owner")
            throw new HttpError(403, "Only the owner can appoint admins");
        const [users] = await db.execute<RowDataPacket[]>(
            "SELECT id,email,email_verified FROM users WHERE is_active=1 AND deleted_at IS NULL AND (username=? OR email=?) LIMIT 2",
            [handle.trim(), handle.trim()],
        );
        if (users.length !== 1) throw new HttpError(404, "Registered account not found");
        await enforceAdmission(db, id, users[0]);
        const [current] = await db.execute<RowDataPacket[]>(
            "SELECT role FROM organization_members WHERE organization_id=? AND user_id=?",
            [id, users[0].id],
        );
        if (current.length) throw new HttpError(409, "Account is already an organization member");
        await db.execute(
            "INSERT INTO organization_members(organization_id,user_id,role) VALUES (?,?,?)",
            [id, users[0].id, role],
        );
        await governanceEvent(db, id, res.locals.userId, "member_added", {
            userId: users[0].id,
            role,
        });
        return members(db, id);
    });
    res.status(201).json({ data });
});
organizationRoutes.patch("/:id/members/:user", async (req, res) => {
    const id = uuid(req.params.id, "organization ID"),
        target = uuid(req.params.user, "member ID"),
        role = memberRole(req.body?.role);
    const data = await inTransaction(async (db) => {
        const actor = await organizationManager(db, id, res.locals.userId);
        const old = await organizationRole(db, id, target, true);
        if (
            target === res.locals.userId ||
            old === "owner" ||
            (actor !== "owner" && (old === "admin" || role === "admin"))
        )
            throw new HttpError(403, "Cannot change this member's role");
        await db.execute(
            "UPDATE organization_members SET role=? WHERE organization_id=? AND user_id=?",
            [role, id, target],
        );
        await governanceEvent(db, id, res.locals.userId, "member_role_changed", {
            userId: target,
            before: old,
            after: role,
        });
        return members(db, id);
    });
    res.json({ data });
});
organizationRoutes.delete("/:id/members/:user", async (req, res) => {
    const id = uuid(req.params.id, "organization ID"),
        target = uuid(req.params.user, "member ID");
    const data = await inTransaction(async (db) => {
        const actor = await organizationManager(db, id, res.locals.userId);
        // Exclusive membership lock: concurrent Space invitations must first lock this row.
        const [rows] = await db.execute<RowDataPacket[]>(
            "SELECT role FROM organization_members WHERE organization_id=? AND user_id=? FOR UPDATE",
            [id, target],
        );
        if (!rows.length) throw new HttpError(404, "Organization member not found");
        if (
            target === res.locals.userId ||
            rows[0].role === "owner" ||
            (actor !== "owner" && rows[0].role === "admin")
        )
            throw new HttpError(403, "Cannot remove this organization member");
        const [remaining] = await db.execute<RowDataPacket[]>(
            `SELECT 1 FROM workspaces w
                               LEFT JOIN workspace_members m ON m.workspace_id=w.id AND m.user_id=?
                               LEFT JOIN users u ON u.id=m.user_id
             WHERE w.organization_id=? AND (w.owner_id=? OR (m.user_id IS NOT NULL AND
                                                             (m.deleted_at IS NULL OR m.deleted_at=w.deleted_at OR m.deleted_at=u.deleted_at))) LIMIT 1`,
            [target, id, target],
        );
        if (remaining.length)
            throw new HttpError(
                409,
                "Remove the member from all organization Spaces first. Space owners must retain membership.",
            );
        await db.execute("DELETE FROM organization_members WHERE organization_id=? AND user_id=?", [
            id,
            target,
        ]);
        await governanceEvent(db, id, res.locals.userId, "member_removed", {
            userId: target,
            role: rows[0].role,
        });
        return members(db, id);
    }, true);
    res.json({ data });
});
// Adoption is deliberately one-way: no transferring private data across organizations.
organizationRoutes.post("/:id/spaces", async (req, res) => {
    const id = uuid(req.params.id, "organization ID"),
        space = uuid(req.body?.spaceId, "workspace ID");
    await inTransaction(async (db) => {
        await organizationManager(db, id, res.locals.userId);
        const [rows] = await db.execute<RowDataPacket[]>(
            "SELECT owner_id,organization_id FROM workspaces WHERE id=? AND deleted_at IS NULL FOR UPDATE",
            [space],
        );
        if (!rows.length || rows[0].owner_id !== res.locals.userId)
            throw new HttpError(403, "Only the Space owner can adopt it");
        if (rows[0].organization_id)
            throw new HttpError(409, "This Space already belongs to an organization");
        const [missing] = await db.execute<RowDataPacket[]>(
            `SELECT m.user_id FROM workspace_members m
                                       LEFT JOIN organization_members o ON o.organization_id=? AND o.user_id=m.user_id
                                       LEFT JOIN users u ON u.id=m.user_id
             WHERE m.workspace_id=? AND (m.deleted_at IS NULL OR m.deleted_at=u.deleted_at)
               AND o.user_id IS NULL LIMIT 1`,
            [id, space],
        );
        if (missing.length)
            throw new HttpError(409, "Add all existing Space members to the organization first");
        await db.execute("UPDATE workspaces SET organization_id=? WHERE id=?", [id, space]);
        await governanceEvent(db, id, res.locals.userId, "space_adopted", { spaceId: space });
        await recordAudit(db, space, res.locals.userId, "organization_adopted", null, {
            organizationId: id,
        });
    }, true);
    res.json({ success: true });
});
organizationRoutes.delete("/:id", async (req, res) => {
    const id = uuid(req.params.id, "organization ID");
    await inTransaction(async (db) => {
        if ((await organizationManager(db, id, res.locals.userId)) !== "owner")
            throw new HttpError(403, "Only the owner can delete an organization");
        const [spaces] = await db.execute<RowDataPacket[]>(
            "SELECT id FROM workspaces WHERE organization_id=? LIMIT 1",
            [id],
        );
        if (spaces.length)
            throw new HttpError(409, "Only organizations without Spaces can be deleted");
        await db.execute("DELETE FROM organizations WHERE id=?", [id]);
    }, true);
    res.json({ success: true });
});
