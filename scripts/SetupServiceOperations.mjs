import pool from "../lib/database.js";

const db = await pool.getConnection();
let locked = false;
try {
    const [[lock]] = await db.query(
        "SELECT GET_LOCK('tm-service-operations-schema',30) AS acquired",
    );
    if (Number(lock.acquired) !== 1) throw new Error("Could not lock service operations migration");
    locked = true;
    await db.query(`CREATE TABLE IF NOT EXISTS service_routing_rules (
        form_id CHAR(36) PRIMARY KEY,
        mode ENUM('fixed','balanced') NOT NULL DEFAULT 'fixed',
        candidate_ids JSON NOT NULL,
        followup_minutes SMALLINT UNSIGNED NULL,
        revision INT UNSIGNED NOT NULL,
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        FOREIGN KEY(form_id) REFERENCES request_forms(id) ON DELETE CASCADE,
        CHECK(followup_minutes IS NULL OR followup_minutes BETWEEN 15 AND 1440)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS service_routing_results (
        request_id CHAR(36) PRIMARY KEY,
        reason ENUM('fixed','balanced','fallback') NOT NULL,
        rule_revision INT UNSIGNED NOT NULL,
        FOREIGN KEY(request_id) REFERENCES portal_requests(request_id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS service_followups (
        request_id CHAR(36) NOT NULL,
        kind ENUM('response','resolution') NOT NULL,
        target_user_id CHAR(36) NOT NULL,
        due_ms BIGINT UNSIGNED NOT NULL,
        state ENUM('pending','notified','skipped') NOT NULL DEFAULT 'pending',
        processed_at DATETIME(3) NULL,
        PRIMARY KEY(request_id,kind),
        INDEX idx_service_followup_due(state,due_ms,request_id),
        FOREIGN KEY(request_id) REFERENCES portal_requests(request_id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.execute(
        "INSERT IGNORE INTO tm_schema_features(feature) VALUES ('service_operations_v1')",
    );
    console.log("Service operations ready.");
} finally {
    if (locked) await db.query("SELECT RELEASE_LOCK('tm-service-operations-schema')");
    db.release();
    await pool.end();
}
