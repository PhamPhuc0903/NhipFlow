import pool from "../lib/database.js";

const db = await pool.getConnection();
let locked = false;
try {
    const [[lock]] = await db.query("SELECT GET_LOCK('tm-incident-management-schema',30) acquired");
    if (Number(lock.acquired) !== 1)
        throw new Error("Could not lock incident management migration");
    locked = true;
    await db.query(`CREATE TABLE IF NOT EXISTS incident_cases (
        id CHAR(36) PRIMARY KEY,
        workspace_id CHAR(36) NOT NULL,
        kind ENUM('incident','problem') NOT NULL,
        title VARCHAR(200) NOT NULL,
        summary VARCHAR(4000) NOT NULL DEFAULT '',
        severity ENUM('P1','P2','P3','P4') NOT NULL,
        status ENUM('open','investigating','identified','monitoring','known_error','resolved') NOT NULL,
        owner_id CHAR(36) NULL,
        root_cause VARCHAR(4000) NOT NULL DEFAULT '',
        workaround VARCHAR(4000) NOT NULL DEFAULT '',
        postmortem JSON NULL,
        published_at DATETIME(3) NULL,
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        resolved_at DATETIME(3) NULL,
        INDEX idx_incident_space(workspace_id,kind,status,severity,updated_at),
        FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
        FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE SET NULL,
        CHECK((kind='incident' AND status IN ('investigating','identified','monitoring','resolved')) OR
            (kind='problem' AND status IN ('open','investigating','known_error','resolved')))
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS incident_problem_links (
        incident_id CHAR(36) PRIMARY KEY,
        problem_id CHAR(36) NOT NULL,
        INDEX idx_incident_problem(problem_id,incident_id),
        FOREIGN KEY(incident_id) REFERENCES incident_cases(id) ON DELETE CASCADE,
        FOREIGN KEY(problem_id) REFERENCES incident_cases(id) ON DELETE CASCADE,
        CHECK(incident_id<>problem_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS incident_case_events (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        case_id CHAR(36) NOT NULL,
        actor_id CHAR(36) NULL,
        kind ENUM('created','updated','status','note','problem','postmortem') NOT NULL,
        body VARCHAR(4500) NOT NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX idx_incident_events(case_id,id),
        FOREIGN KEY(case_id) REFERENCES incident_cases(id) ON DELETE CASCADE,
        FOREIGN KEY(actor_id) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS incident_case_tickets (
        case_id CHAR(36) NOT NULL,
        ticket_id CHAR(36) NOT NULL,
        relation ENUM('related','follow_up') NOT NULL,
        PRIMARY KEY(case_id,ticket_id),
        INDEX idx_incident_ticket(ticket_id),
        FOREIGN KEY(case_id) REFERENCES incident_cases(id) ON DELETE CASCADE,
        FOREIGN KEY(ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS incident_followup_keys (
        case_id CHAR(36) NOT NULL,
        request_key CHAR(36) NOT NULL,
        request_hash CHAR(64) NOT NULL,
        ticket_id CHAR(36) NOT NULL,
        PRIMARY KEY(case_id,request_key),
        FOREIGN KEY(case_id) REFERENCES incident_cases(id) ON DELETE CASCADE,
        FOREIGN KEY(ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(
        "INSERT IGNORE INTO tm_schema_features(feature) VALUES ('incident_management_v1')",
    );
    console.log("Incident and problem management ready.");
} finally {
    if (locked) await db.query("SELECT RELEASE_LOCK('tm-incident-management-schema')");
    db.release();
    await pool.end();
}
