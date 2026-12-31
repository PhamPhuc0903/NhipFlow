import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { HttpError } from "../../http";

export async function activeRole(
    db: PoolConnection | typeof pool,
    space: string,
    user: string,
    lock = false,
) {
    const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT m.role FROM workspace_members m
                                JOIN workspaces w ON w.id=m.workspace_id AND w.deleted_at IS NULL
                                JOIN users u ON u.id=m.user_id AND u.deleted_at IS NULL AND u.is_active=1
         WHERE m.workspace_id=? AND m.user_id=? AND m.deleted_at IS NULL
           AND (w.organization_id IS NULL OR EXISTS (SELECT 1 FROM organization_members o WHERE o.organization_id=w.organization_id AND o.user_id=m.user_id)) ${lock ? "FOR SHARE" : ""}`,
        [space, user],
    );
    return rows.length ? String(rows[0].role) : null;
}
export function isManager(role: string | null) {
    return role === "owner" || role === "admin";
}
export async function requireRole(
    db: PoolConnection | typeof pool,
    space: string,
    user: string,
    manager = false,
    lock = false,
) {
    const role = await activeRole(db, space, user, lock);
    if (!role || (manager && !isManager(role)))
        throw new HttpError(
            403,
            manager ? "Space admin permission required" : "Space membership required",
        );
    return role;
}
