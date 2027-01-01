import pool from "../lib/database.js";

const db = await pool.getConnection();
let locked = false;
try {
    const [[lock]] = await db.query("SELECT GET_LOCK('tm-request-forms-schema',30) AS acquired");
    if (Number(lock.acquired) !== 1) throw new Error("Could not lock request forms migration");
    locked = true;
    await db.query(`CREATE TABLE IF NOT EXISTS request_forms (
        id CHAR(36) PRIMARY KEY,
        workspace_id CHAR(36) NOT NULL,
        name VARCHAR(120) NOT NULL,
        description VARCHAR(1000) NOT NULL,
        reviewer_id CHAR(36) NOT NULL,
        priority ENUM('low','normal','high','urgent') NOT NULL,
        enabled BOOLEAN NOT NULL DEFAULT FALSE,
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        fields JSON NOT NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        INDEX idx_request_forms_space (workspace_id,enabled,name,id),
        FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
        FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE RESTRICT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS request_submissions (
        id CHAR(36) PRIMARY KEY,
        form_id CHAR(36) NOT NULL,
        ticket_id CHAR(36) NOT NULL UNIQUE,
        requester_id CHAR(36) NOT NULL,
        reviewer_id CHAR(36) NOT NULL,
        request_key CHAR(36) NOT NULL,
        request_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
        form_revision INT UNSIGNED NOT NULL,
        form_name VARCHAR(120) NOT NULL,
        submitted_title VARCHAR(200) NOT NULL,
        description TEXT NOT NULL,
        answers JSON NOT NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        reviewed_at DATETIME(3) NULL,
        reviewed_by CHAR(36) NULL,
        UNIQUE KEY uq_request_replay (form_id,requester_id,request_key),
        INDEX idx_request_queue (form_id,reviewed_at,created_at,id),
        FOREIGN KEY (form_id) REFERENCES request_forms(id) ON DELETE CASCADE,
        FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
        FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE RESTRICT,
        FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE RESTRICT,
        FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.execute("INSERT IGNORE INTO tm_schema_features(feature) VALUES ('request_forms_v1')");
    console.log("Request forms and intake queue ready.");
} finally {
    if (locked) await db.query("SELECT RELEASE_LOCK('tm-request-forms-schema')");
    db.release();
    await pool.end();
}
