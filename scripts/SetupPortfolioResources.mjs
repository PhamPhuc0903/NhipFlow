import pool from "../lib/database.js";

const db = await pool.getConnection();
let locked = false;
try {
    const [[lock]] = await db.query("SELECT GET_LOCK('tm-portfolio-resources-schema',30) acquired");
    if (Number(lock.acquired) !== 1) throw new Error("Could not lock portfolio migration");
    locked = true;
    await db.query(`CREATE TABLE IF NOT EXISTS portfolio_records (
        id CHAR(36) PRIMARY KEY,
        organization_id CHAR(36) NOT NULL,
        name VARCHAR(150) NOT NULL,
        description VARCHAR(2000) NOT NULL DEFAULT '',
        status ENUM('planned','active','on_hold','completed','archived') NOT NULL DEFAULT 'planned',
        health ENUM('on_track','at_risk','off_track') NOT NULL DEFAULT 'on_track',
        lead_id CHAR(36) NULL,
        target_date DATE NULL,
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        UNIQUE KEY uq_portfolio_name(organization_id,name),
        FOREIGN KEY(organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
        FOREIGN KEY(lead_id) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS portfolio_spaces (
        portfolio_id CHAR(36) NOT NULL,
        workspace_id CHAR(36) NOT NULL,
        PRIMARY KEY(portfolio_id,workspace_id),
        FOREIGN KEY(portfolio_id) REFERENCES portfolio_records(id) ON DELETE CASCADE,
        FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS portfolio_goals (
        id CHAR(36) PRIMARY KEY,
        portfolio_id CHAR(36) NOT NULL,
        title VARCHAR(150) NOT NULL,
        unit VARCHAR(30) NOT NULL,
        target_value DECIMAL(12,2) NOT NULL,
        current_value DECIMAL(12,2) NOT NULL DEFAULT 0,
        target_date DATE NULL,
        KEY idx_portfolio_goal(portfolio_id),
        CHECK(target_value>0 AND current_value>=0),
        FOREIGN KEY(portfolio_id) REFERENCES portfolio_records(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS portfolio_milestones (
        id CHAR(36) PRIMARY KEY,
        portfolio_id CHAR(36) NOT NULL,
        title VARCHAR(150) NOT NULL,
        due_date DATE NOT NULL,
        status ENUM('planned','in_progress','blocked','completed') NOT NULL DEFAULT 'planned',
        KEY idx_portfolio_milestone(portfolio_id,due_date),
        FOREIGN KEY(portfolio_id) REFERENCES portfolio_records(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS portfolio_events (
        id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
        portfolio_id CHAR(36) NOT NULL,
        actor_id CHAR(36) NULL,
        event VARCHAR(100) NOT NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        KEY idx_portfolio_event(portfolio_id,id),
        FOREIGN KEY(portfolio_id) REFERENCES portfolio_records(id) ON DELETE CASCADE,
        FOREIGN KEY(actor_id) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS organization_resource_capacity (
        organization_id CHAR(36) NOT NULL,
        user_id CHAR(36) NOT NULL,
        daily_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 480,
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        PRIMARY KEY(organization_id,user_id),
        CHECK(daily_minutes<=1440),
        FOREIGN KEY(organization_id,user_id) REFERENCES organization_members(organization_id,user_id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS resource_allocations (
        id CHAR(36) PRIMARY KEY,
        organization_id CHAR(36) NOT NULL,
        workspace_id CHAR(36) NOT NULL,
        user_id CHAR(36) NOT NULL,
        start_date DATE NOT NULL,
        end_date DATE NOT NULL,
        daily_minutes SMALLINT UNSIGNED NOT NULL,
        note VARCHAR(500) NOT NULL DEFAULT '',
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        KEY idx_resource_period(organization_id,start_date,end_date),
        KEY idx_resource_member(workspace_id,user_id,start_date,end_date),
        CHECK(start_date<=end_date AND daily_minutes BETWEEN 1 AND 1440),
        FOREIGN KEY(organization_id,user_id) REFERENCES organization_members(organization_id,user_id) ON DELETE CASCADE,
        FOREIGN KEY(workspace_id,user_id) REFERENCES workspace_members(workspace_id,user_id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.execute(
        "INSERT IGNORE INTO tm_schema_features(feature) VALUES ('portfolio_resources_v1')",
    );
    console.log("Portfolio and resource planning ready.");
} finally {
    if (locked) await db.query("SELECT RELEASE_LOCK('tm-portfolio-resources-schema')");
    db.release();
    await pool.end();
}
