import pool from "../lib/database.js";
const db = await pool.getConnection();
let locked = false;
try {
    const [[lock]] = await db.query("SELECT GET_LOCK('tm-change-release-schema',30) acquired");
    if (Number(lock.acquired) !== 1) throw new Error("Could not lock change/release migration");
    locked = true;
    await db.query(`CREATE TABLE IF NOT EXISTS change_records (
        id CHAR(36) PRIMARY KEY,
        workspace_id CHAR(36) NOT NULL,
        title VARCHAR(200) NOT NULL,
        description TEXT NOT NULL,
        type ENUM('standard','normal','emergency') NOT NULL,
        risk ENUM('low','medium','high','critical') NOT NULL,
        status ENUM('draft','review','approved','rejected','scheduled','implementing','completed','failed','rolled_back','cancelled') NOT NULL DEFAULT 'draft',
        creator_id CHAR(36) NULL,
        owner_id CHAR(36) NULL,
        reviewer_id CHAR(36) NULL,
        decision_note TEXT NULL,
        implementation TEXT NOT NULL,
        validation_plan TEXT NOT NULL,
        rollback_plan TEXT NOT NULL,
        start_ms BIGINT UNSIGNED NULL,
        end_ms BIGINT UNSIGNED NULL,
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        UNIQUE KEY uq_change_scope(workspace_id,id),
        INDEX idx_change_status(workspace_id,status,start_ms,updated_at),
        FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
        FOREIGN KEY(creator_id) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY(reviewer_id) REFERENCES users(id) ON DELETE SET NULL,
        CHECK((start_ms IS NULL AND end_ms IS NULL) OR (start_ms IS NOT NULL AND end_ms>start_ms))
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS release_records (
        id CHAR(36) PRIMARY KEY,
        workspace_id CHAR(36) NOT NULL,
        version VARCHAR(80) NOT NULL,
        title VARCHAR(200) NOT NULL,
        notes TEXT NOT NULL,
        status ENUM('draft','ready','staged','deployed','failed','rolled_back','cancelled') NOT NULL DEFAULT 'draft',
        owner_id CHAR(36) NULL,
        repository VARCHAR(150) NULL,
        commit_sha CHAR(40) NOT NULL,
        planned_ms BIGINT UNSIGNED NULL,
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        UNIQUE KEY uq_release_version(workspace_id,version),
        UNIQUE KEY uq_release_scope(workspace_id,id),
        INDEX idx_release_status(workspace_id,status,updated_at),
        FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
        FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS release_change_links (
        workspace_id CHAR(36) NOT NULL,
        release_id CHAR(36) NOT NULL,
        change_id CHAR(36) NOT NULL,
        PRIMARY KEY(release_id,change_id),
        INDEX idx_release_change(change_id,release_id),
        FOREIGN KEY(workspace_id,release_id) REFERENCES release_records(workspace_id,id) ON DELETE CASCADE,
        FOREIGN KEY(workspace_id,change_id) REFERENCES change_records(workspace_id,id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    for (const [table, column, target] of [
        ["change_inventory", "item_id", "inventory_items"],
        ["change_tickets", "ticket_id", "tickets"],
        ["change_cases", "case_id", "incident_cases"],
    ]) {
        await db.query(`CREATE TABLE IF NOT EXISTS ${table} (
            change_id CHAR(36) NOT NULL,
            ${column} CHAR(36) NOT NULL,
            PRIMARY KEY(change_id,${column}),
            INDEX idx_target(${column},change_id),
            FOREIGN KEY(change_id) REFERENCES change_records(id) ON DELETE CASCADE,
            FOREIGN KEY(${column}) REFERENCES ${target}(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    }
    for (const [table, column, target] of [
        ["change_events", "change_id", "change_records"],
        ["release_events", "release_id", "release_records"],
    ]) {
        await db.query(`CREATE TABLE IF NOT EXISTS ${table} (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            ${column} CHAR(36) NOT NULL,
            actor_id CHAR(36) NULL,
            event VARCHAR(40) NOT NULL,
            note TEXT NOT NULL,
            created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            INDEX idx_record_events(${column},id),
            FOREIGN KEY(${column}) REFERENCES ${target}(id) ON DELETE CASCADE,
            FOREIGN KEY(actor_id) REFERENCES users(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    }
    await db.query(`CREATE TABLE IF NOT EXISTS release_deployments (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        release_id CHAR(36) NOT NULL,
        actor_id CHAR(36) NULL,
        environment ENUM('staging','production') NOT NULL,
        outcome ENUM('success','failure','rollback') NOT NULL,
        commit_sha CHAR(40) NOT NULL,
        note TEXT NOT NULL,
        run_id VARCHAR(30) NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX idx_release_deploy(release_id,id),
        FOREIGN KEY(release_id) REFERENCES release_records(id) ON DELETE CASCADE,
        FOREIGN KEY(actor_id) REFERENCES users(id) ON DELETE SET NULL,
        CHECK(environment='production' OR outcome<>'rollback')
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query("INSERT IGNORE INTO tm_schema_features(feature) VALUES ('change_release_v1')");
    console.log("Change and release management ready.");
} finally {
    if (locked) await db.query("SELECT RELEASE_LOCK('tm-change-release-schema')");
    db.release();
    await pool.end();
}
