import pool from "../lib/database.js";

const db = await pool.getConnection();
let locked = false;
try {
    const [[lock]] = await db.query("SELECT GET_LOCK('tm-enterprise-security-schema',60) acquired");
    if (Number(lock.acquired) !== 1) throw new Error("Security migration lock unavailable");
    locked = true;
    const [columns] = await db.query("SHOW COLUMNS FROM user_sessions LIKE 'last_seen_at'");
    if (!columns.length)
        await db.query("ALTER TABLE user_sessions ADD COLUMN last_seen_at DATETIME(3) NULL");
    for (const statement of [
        `CREATE TABLE IF NOT EXISTS account_mfa (
            user_id CHAR(36) PRIMARY KEY,
            encrypted_secret VARCHAR(255) NOT NULL,
            enabled BOOLEAN NOT NULL DEFAULT FALSE,
            setup_session_hash CHAR(64) NULL,
            setup_expires_at DATETIME(3) NULL,
            last_step BIGINT NOT NULL DEFAULT -1,
            FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
        `CREATE TABLE IF NOT EXISTS account_recovery_codes (
            user_id CHAR(36) NOT NULL,
            code_hash CHAR(64) NOT NULL,
            used_at DATETIME(3) NULL,
            PRIMARY KEY(user_id,code_hash),
            FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
        `CREATE TABLE IF NOT EXISTS account_mfa_challenges (
            user_id CHAR(36) PRIMARY KEY,
            token_hash CHAR(64) NOT NULL UNIQUE,
            method ENUM('password','google') NOT NULL,
            attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
            expires_at DATETIME(3) NOT NULL,
            FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
        `CREATE TABLE IF NOT EXISTS account_security_events (
            id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
            user_id CHAR(36) NOT NULL,
            action VARCHAR(48) NOT NULL,
            ip_address VARCHAR(45) NULL,
            user_agent VARCHAR(512) NULL,
            created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            INDEX idx_security_user(user_id,id),
            FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
        `CREATE TABLE IF NOT EXISTS organization_security_policies (
            organization_id CHAR(36) PRIMARY KEY,
            api_mode ENUM('allow','read_only','disabled') NOT NULL DEFAULT 'allow',
            token_max_days SMALLINT UNSIGNED NOT NULL DEFAULT 90,
            verified_email_required BOOLEAN NOT NULL DEFAULT FALSE,
            allowed_domain VARCHAR(253) NULL,
            retention_days SMALLINT UNSIGNED NOT NULL DEFAULT 365,
            revision INT UNSIGNED NOT NULL DEFAULT 1,
            FOREIGN KEY(organization_id) REFERENCES organizations(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
        `CREATE TABLE IF NOT EXISTS organization_security_events (
            id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
            organization_id CHAR(36) NOT NULL,
            actor_id CHAR(36) NULL,
            action VARCHAR(48) NOT NULL,
            details JSON NOT NULL,
            created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            INDEX idx_org_security(organization_id,id),
            INDEX idx_org_security_retention(organization_id,created_at),
            FOREIGN KEY(organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
            FOREIGN KEY(actor_id) REFERENCES users(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    ])
        await db.query(statement);
    await db.execute(
        "INSERT IGNORE INTO tm_schema_features(feature) VALUES ('enterprise_security_v1')",
    );
    console.log("Enterprise security and governance ready.");
} finally {
    if (locked) await db.query("SELECT RELEASE_LOCK('tm-enterprise-security-schema')");
    db.release();
    await pool.end();
}
