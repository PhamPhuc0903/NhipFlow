import pool from "../lib/database.js";

const db = await pool.getConnection();
let locked = false;
try {
    const [[lock]] = await db.query(
        "SELECT GET_LOCK('tm-request-governance-schema',30) AS acquired",
    );
    if (Number(lock.acquired) !== 1) throw new Error("Could not lock request governance migration");
    locked = true;
    const [[column]] = await db.query(
        "SELECT COUNT(*) n FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='request_forms' AND column_name='governance_policy'",
    );
    if (!Number(column.n))
        await db.query("ALTER TABLE request_forms ADD COLUMN governance_policy JSON NULL");
    await db.query(`CREATE TABLE IF NOT EXISTS request_governance (
        request_id CHAR(36) PRIMARY KEY,
        policy JSON NOT NULL,
        approval_steps JSON NOT NULL,
        approval_state ENUM('none','pending','approved','rejected') NOT NULL,
        current_approver_id CHAR(36) NULL,
        response_due_ms BIGINT UNSIGNED NULL,
        response_warn_ms BIGINT UNSIGNED NULL,
        response_finished_ms BIGINT UNSIGNED NULL,
        response_warned BOOLEAN NOT NULL DEFAULT FALSE,
        response_breached BOOLEAN NOT NULL DEFAULT FALSE,
        resolution_due_ms BIGINT UNSIGNED NULL,
        resolution_warn_ms BIGINT UNSIGNED NULL,
        resolution_finished_ms BIGINT UNSIGNED NULL,
        resolution_warned BOOLEAN NOT NULL DEFAULT FALSE,
        resolution_breached BOOLEAN NOT NULL DEFAULT FALSE,
        INDEX idx_governance_approver (current_approver_id,approval_state),
        INDEX idx_governance_response (response_finished_ms,response_warned,response_warn_ms),
        INDEX idx_governance_resolution (resolution_finished_ms,resolution_warned,resolution_warn_ms),
        FOREIGN KEY (request_id) REFERENCES request_submissions(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.execute(
        "INSERT IGNORE INTO tm_schema_features(feature) VALUES ('request_governance_v1')",
    );
    console.log("Request approvals and SLA ready.");
} finally {
    if (locked) await db.query("SELECT RELEASE_LOCK('tm-request-governance-schema')");
    db.release();
    await pool.end();
}
