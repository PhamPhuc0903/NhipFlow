import pool from "../lib/database.js";

const db = await pool.getConnection();
let locked = false;
try {
    const [[lock]] = await db.query("SELECT GET_LOCK('tm-github-issues-schema',30) AS acquired");
    if (Number(lock.acquired) !== 1) throw new Error("Could not lock GitHub Issues migration");
    locked = true;
    await db.query(`CREATE TABLE IF NOT EXISTS github_issue_links (
        ticket_id CHAR(36) PRIMARY KEY,
        integration_id CHAR(36) NOT NULL,
        actor_id CHAR(36) NOT NULL,
        issue_number BIGINT UNSIGNED NULL,
        issue_id BIGINT UNSIGNED NULL,
        sync_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
        remote_updated VARCHAR(24) NULL,
        sync_state ENUM('pending','synced','conflict','blocked') NOT NULL DEFAULT 'pending',
        synced_at DATETIME(3) NULL,
        UNIQUE KEY uq_github_issue (integration_id,issue_number),
        FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
        FOREIGN KEY (integration_id) REFERENCES github_integrations(id) ON DELETE CASCADE,
        FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.execute("INSERT IGNORE INTO tm_schema_features(feature) VALUES ('github_issues_v1')");
    console.log("GitHub Issues synchronization ready.");
} finally {
    if (locked) await db.query("SELECT RELEASE_LOCK('tm-github-issues-schema')");
    db.release();
    await pool.end();
}
