import pool from "../lib/database.js";

const db = await pool.getConnection();
let locked = false;
try {
    const [[lock]] = await db.query("SELECT GET_LOCK('tm-service-desk-schema',30) AS acquired");
    if (Number(lock.acquired) !== 1) throw new Error("Could not lock service desk migration");
    locked = true;
    await db.query(`CREATE TABLE IF NOT EXISTS portal_customers (
        workspace_id CHAR(36) NOT NULL,
        user_id CHAR(36) NOT NULL,
        enabled BOOLEAN NOT NULL DEFAULT TRUE,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (workspace_id,user_id),
        INDEX idx_portal_customer_user (user_id,enabled),
        FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS portal_forms (
        form_id CHAR(36) PRIMARY KEY,
        FOREIGN KEY (form_id) REFERENCES request_forms(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS portal_requests (
        request_id CHAR(36) PRIMARY KEY,
        rating TINYINT UNSIGNED NULL,
        feedback VARCHAR(1000) NOT NULL DEFAULT '',
        rated_at DATETIME(3) NULL,
        FOREIGN KEY (request_id) REFERENCES request_submissions(id) ON DELETE CASCADE,
        CHECK (rating IS NULL OR rating BETWEEN 1 AND 5)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS portal_replies (
        id CHAR(36) PRIMARY KEY,
        request_id CHAR(36) NOT NULL,
        author_id CHAR(36) NOT NULL,
        author_kind ENUM('customer','agent') NOT NULL,
        body VARCHAR(4000) NOT NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX idx_portal_replies (request_id,created_at,id),
        FOREIGN KEY (request_id) REFERENCES portal_requests(request_id) ON DELETE CASCADE,
        FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE RESTRICT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS portal_articles (
        id CHAR(36) PRIMARY KEY,
        workspace_id CHAR(36) NOT NULL,
        title VARCHAR(160) NOT NULL,
        category VARCHAR(80) NOT NULL,
        body TEXT NOT NULL,
        published BOOLEAN NOT NULL DEFAULT FALSE,
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        INDEX idx_portal_article_space (workspace_id,published,title),
        FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.execute("INSERT IGNORE INTO tm_schema_features(feature) VALUES ('service_desk_v1')");
    console.log("Service Desk and Customer Portal ready.");
} finally {
    if (locked) await db.query("SELECT RELEASE_LOCK('tm-service-desk-schema')");
    db.release();
    await pool.end();
}
