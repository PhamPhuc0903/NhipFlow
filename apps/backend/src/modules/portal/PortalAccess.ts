import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { HttpError } from "../../http";

export async function requireCustomer(
    db: PoolConnection | typeof pool,
    space: string,
    user: string,
    lock = false,
) {
    const [[row]] = await db.execute<RowDataPacket[]>(
        `SELECT c.user_id FROM portal_customers c
        JOIN workspaces w ON w.id=c.workspace_id AND w.deleted_at IS NULL
        JOIN users u ON u.id=c.user_id AND u.is_active=1 AND u.deleted_at IS NULL
        WHERE c.workspace_id=? AND c.user_id=? AND c.enabled=TRUE${lock ? " FOR SHARE" : ""}`,
        [space, user],
    );
    if (!row) throw new HttpError(403, "Customer portal access required");
}
