import pool from "../lib/database.js";

// Existing Spaces remain independent until their owner explicitly adopts them.
const db = await pool.getConnection();
let locked = false;
try {
    const [[lock]] = await db.query("SELECT GET_LOCK('tm-organizations-schema',30) AS acquired");
    if (Number(lock.acquired) !== 1) throw new Error("Could not lock organization migration");
    locked = true;
    await db.query(`CREATE TABLE IF NOT EXISTS organizations (
        id CHAR(36) NOT NULL PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        owner_id CHAR(36) NOT NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        CONSTRAINT fk_org_owner FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE RESTRICT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS organization_members (
        organization_id CHAR(36) NOT NULL,
        user_id CHAR(36) NOT NULL,
        role ENUM('owner','admin','member') NOT NULL DEFAULT 'member',
        joined_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY(organization_id,user_id),
        KEY idx_org_member_user(user_id),
        CONSTRAINT fk_org_member_org FOREIGN KEY(organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
        CONSTRAINT fk_org_member_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    const [columns] = await db.query("SHOW COLUMNS FROM workspaces LIKE 'organization_id'");
    if (!columns.length)
        await db.query(`ALTER TABLE workspaces ADD COLUMN organization_id CHAR(36) NULL,
            ADD KEY idx_workspace_org(organization_id),
            ADD CONSTRAINT fk_workspace_org FOREIGN KEY(organization_id) REFERENCES organizations(id) ON DELETE RESTRICT`);

    // Don't alter the base schema's root-owned routines. Keep legacy resource visibility,
    // while managed Spaces additionally require both active membership grants.
    for (const resource of ["ticket", "page"]) {
        await db.query(`CREATE FUNCTION IF NOT EXISTS tm_can_view_${resource}(p_id CHAR(36), p_user CHAR(36))
            RETURNS TINYINT(1) READS SQL DATA SQL SECURITY INVOKER
            RETURN EXISTS (
                SELECT 1 FROM ${resource}s r JOIN workspaces w ON w.id=r.workspace_id AND w.deleted_at IS NULL
                WHERE r.id=p_id AND can_view_${resource}(p_id,p_user)=1 AND (
                    w.organization_id IS NULL OR EXISTS (
                        SELECT 1 FROM workspace_members m
                        JOIN organization_members o ON o.organization_id=w.organization_id AND o.user_id=m.user_id
                        JOIN users u ON u.id=m.user_id AND u.deleted_at IS NULL AND u.is_active=1
                        WHERE m.workspace_id=w.id AND m.user_id=p_user AND m.deleted_at IS NULL
                    )
                )
            )`);
    }
    await db.query("SELECT tm_can_view_ticket(NULL,NULL),tm_can_view_page(NULL,NULL)");
    await db.execute("INSERT IGNORE INTO tm_schema_features(feature) VALUES ('organizations_v1')");
    console.log("Organization membership and tenant-aware resource visibility ready.");
} finally {
    if (locked) await db.query("SELECT RELEASE_LOCK('tm-organizations-schema')");
    db.release();
    await pool.end();
}
