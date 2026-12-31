import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { HttpError } from "../../http";

export async function workspaceRole(db: PoolConnection | typeof pool, id: string, user: string) {
    const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT m.role FROM workspace_members m JOIN workspaces w ON w.id=m.workspace_id
         WHERE m.workspace_id=? AND m.user_id=? AND m.deleted_at IS NULL AND w.deleted_at IS NULL
           AND (w.organization_id IS NULL OR EXISTS (SELECT 1 FROM organization_members o WHERE o.organization_id=w.organization_id AND o.user_id=m.user_id))`,
        [id, user],
    );
    if (!rows.length) throw new HttpError(403, "Workspace membership required");
    return String(rows[0].role);
}
