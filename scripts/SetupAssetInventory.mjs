import pool from "../lib/database.js";
const db = await pool.getConnection();
let locked = false;
try {
    const [[lock]] = await db.query("SELECT GET_LOCK('tm-asset-inventory-schema',30) acquired");
    if (Number(lock.acquired) !== 1) throw new Error("Could not lock asset inventory migration");
    locked = true;
    await db.query(`CREATE TABLE IF NOT EXISTS inventory_items (
        id CHAR(36) PRIMARY KEY,
        workspace_id CHAR(36) NOT NULL,
        code VARCHAR(40) NOT NULL,
        name VARCHAR(200) NOT NULL,
        kind ENUM('asset','service') NOT NULL,
        category VARCHAR(30) NOT NULL,
        status ENUM('planned','active','maintenance','retired') NOT NULL DEFAULT 'planned',
        criticality ENUM('low','normal','high','critical') NOT NULL DEFAULT 'normal',
        owner_id CHAR(36) NULL,
        description TEXT NOT NULL,
        location VARCHAR(200) NOT NULL DEFAULT '',
        vendor VARCHAR(120) NOT NULL DEFAULT '',
        model VARCHAR(120) NOT NULL DEFAULT '',
        serial VARCHAR(120) NOT NULL DEFAULT '',
        warranty_until DATE NULL,
        maintenance_due DATE NULL,
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        UNIQUE KEY uq_inventory_code(workspace_id,code),
        UNIQUE KEY uq_inventory_scope(workspace_id,id),
        INDEX idx_inventory_list(workspace_id,kind,status,criticality,updated_at),
        FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
        FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS inventory_dependencies (
        workspace_id CHAR(36) NOT NULL,
        source_id CHAR(36) NOT NULL,
        target_id CHAR(36) NOT NULL,
        PRIMARY KEY(workspace_id,source_id,target_id),
        INDEX idx_inventory_target(workspace_id,target_id,source_id),
        FOREIGN KEY(workspace_id,source_id) REFERENCES inventory_items(workspace_id,id) ON DELETE CASCADE,
        FOREIGN KEY(workspace_id,target_id) REFERENCES inventory_items(workspace_id,id) ON DELETE CASCADE,
        CHECK(source_id<>target_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS inventory_events (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        item_id CHAR(36) NOT NULL,
        actor_id CHAR(36) NULL,
        kind ENUM('created','updated','status','maintenance','dependency','link') NOT NULL,
        body TEXT NOT NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX idx_inventory_events(item_id,id),
        FOREIGN KEY(item_id) REFERENCES inventory_items(id) ON DELETE CASCADE,
        FOREIGN KEY(actor_id) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS inventory_tickets (
        item_id CHAR(36) NOT NULL,
        ticket_id CHAR(36) NOT NULL,
        PRIMARY KEY(item_id,ticket_id),
        INDEX idx_inventory_ticket(ticket_id,item_id),
        FOREIGN KEY(item_id) REFERENCES inventory_items(id) ON DELETE CASCADE,
        FOREIGN KEY(ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS inventory_cases (
        item_id CHAR(36) NOT NULL,
        case_id CHAR(36) NOT NULL,
        PRIMARY KEY(item_id,case_id),
        INDEX idx_inventory_case(case_id,item_id),
        FOREIGN KEY(item_id) REFERENCES inventory_items(id) ON DELETE CASCADE,
        FOREIGN KEY(case_id) REFERENCES incident_cases(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query("INSERT IGNORE INTO tm_schema_features(feature) VALUES ('asset_inventory_v1')");
    console.log("Asset and service inventory ready.");
} finally {
    if (locked) await db.query("SELECT RELEASE_LOCK('tm-asset-inventory-schema')");
    db.release();
    await pool.end();
}
