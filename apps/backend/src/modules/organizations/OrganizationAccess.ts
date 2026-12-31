import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { HttpError } from "../../http";

export async function organizationRole(
    db: PoolConnection | typeof pool,
    id: string,
    user: string,
    lock = false,
) {
    const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT m.role FROM organization_members m JOIN users u ON u.id=m.user_id
         WHERE m.organization_id=? AND m.user_id=? AND u.is_active=1 AND u.deleted_at IS NULL${lock ? " FOR SHARE" : ""}`,
        [id, user],
    );
    if (!rows.length) throw new HttpError(403, "Organization membership required");
    return String(rows[0].role);
}

// Serialize organization administration, Space adoption, and managed Space creation.
export async function organizationManager(db: PoolConnection, id: string, user: string) {
    await db.execute("SELECT id FROM organizations WHERE id=? FOR UPDATE", [id]);
    const role = await organizationRole(db, id, user, true);
    if (role !== "owner" && role !== "admin")
        throw new HttpError(403, "Organization management permission required");
    return role;
}
