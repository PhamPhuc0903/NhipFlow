import pool from "../lib/database.js";

const db = await pool.getConnection();
let locked = false;
try {
    const [[lock]] = await db.query(
        "SELECT GET_LOCK('tm-customer-communication-schema',30) AS acquired",
    );
    if (Number(lock.acquired) !== 1)
        throw new Error("Could not lock customer communication migration");
    locked = true;
    await db.query(`CREATE TABLE IF NOT EXISTS portal_invites (
        id CHAR(36) PRIMARY KEY,
        workspace_id CHAR(36) NOT NULL,
        email VARCHAR(255) NOT NULL,
        token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        expires_at DATETIME(3) NOT NULL,
        accepted_at DATETIME(3) NULL,
        revoked_at DATETIME(3) NULL,
        INDEX idx_portal_invite_space(workspace_id,created_at),
        FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS portal_preferences (
        workspace_id CHAR(36) NOT NULL,
        user_id CHAR(36) NOT NULL,
        email_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        PRIMARY KEY(workspace_id,user_id),
        FOREIGN KEY (workspace_id,user_id) REFERENCES portal_customers(workspace_id,user_id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS portal_events (
        id CHAR(36) PRIMARY KEY,
        request_id CHAR(36) NOT NULL,
        kind ENUM('received','reply','reviewed','approved','rejected','progress','resolved','reopened','attachment') NOT NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        read_at DATETIME(3) NULL,
        email_state ENUM('skipped','pending','sent','failed') NOT NULL DEFAULT 'skipped',
        to_email VARCHAR(255) NULL,
        attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
        INDEX idx_portal_event_request(request_id,created_at,id),
        INDEX idx_portal_email(email_state,attempts,created_at,id),
        FOREIGN KEY (request_id) REFERENCES portal_requests(request_id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS portal_files (
        id CHAR(36) PRIMARY KEY,
        request_id CHAR(36) NOT NULL,
        uploader_id CHAR(36) NOT NULL,
        uploader_kind ENUM('customer','agent') NOT NULL,
        name VARCHAR(255) NOT NULL,
        size_bytes INT UNSIGNED NOT NULL,
        content MEDIUMBLOB NOT NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX idx_portal_file_request(request_id,created_at),
        FOREIGN KEY (request_id) REFERENCES portal_requests(request_id) ON DELETE CASCADE,
        FOREIGN KEY (uploader_id) REFERENCES users(id) ON DELETE RESTRICT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS portal_templates (
        id CHAR(36) PRIMARY KEY,
        workspace_id CHAR(36) NOT NULL,
        title VARCHAR(100) NOT NULL,
        body VARCHAR(4000) NOT NULL,
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        INDEX idx_portal_template_space(workspace_id,title,id),
        FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.execute(
        "INSERT IGNORE INTO tm_schema_features(feature) VALUES ('customer_communication_v1')",
    );
    console.log("Customer communication ready.");
} finally {
    if (locked) await db.query("SELECT RELEASE_LOCK('tm-customer-communication-schema')");
    db.release();
    await pool.end();
}
