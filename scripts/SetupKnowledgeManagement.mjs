import pool from "../lib/database.js";

const db = await pool.getConnection();
let locked = false;
try {
    const [[lock]] = await db.query(
        "SELECT GET_LOCK('tm-knowledge-management-schema',30) acquired",
    );
    if (Number(lock.acquired) !== 1) throw new Error("Could not lock knowledge migration");
    locked = true;
    await db.query(`CREATE TABLE IF NOT EXISTS knowledge_articles (
        id CHAR(36) PRIMARY KEY,
        workspace_id CHAR(36) NOT NULL,
        author_id CHAR(36) NULL,
        title VARCHAR(160) NOT NULL,
        category VARCHAR(80) NOT NULL,
        kind ENUM('guide','runbook','faq','troubleshooting','policy') NOT NULL,
        summary VARCHAR(500) NOT NULL DEFAULT '',
        body TEXT NOT NULL,
        tags JSON NOT NULL,
        review_date DATE NULL,
        state ENUM('draft','in_review','published','archived') NOT NULL DEFAULT 'draft',
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        current_version INT UNSIGNED NULL,
        version_count INT UNSIGNED NOT NULL DEFAULT 0,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        INDEX idx_knowledge_space(workspace_id,state,updated_at),
        FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
        FOREIGN KEY(author_id) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS knowledge_versions (
        article_id CHAR(36) NOT NULL,
        version INT UNSIGNED NOT NULL,
        title VARCHAR(160) NOT NULL,
        category VARCHAR(80) NOT NULL,
        kind ENUM('guide','runbook','faq','troubleshooting','policy') NOT NULL,
        summary VARCHAR(500) NOT NULL,
        body TEXT NOT NULL,
        tags JSON NOT NULL,
        review_date DATE NULL,
        published_by CHAR(36) NULL,
        published_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY(article_id,version),
        FOREIGN KEY(article_id) REFERENCES knowledge_articles(id) ON DELETE CASCADE,
        FOREIGN KEY(published_by) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS knowledge_events (
        id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
        article_id CHAR(36) NOT NULL,
        actor_id CHAR(36) NULL,
        action VARCHAR(40) NOT NULL,
        reason VARCHAR(500) NOT NULL DEFAULT '',
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX idx_knowledge_event(article_id,id),
        FOREIGN KEY(article_id) REFERENCES knowledge_articles(id) ON DELETE CASCADE,
        FOREIGN KEY(actor_id) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS knowledge_bookmarks (
        article_id CHAR(36) NOT NULL,
        user_id CHAR(36) NOT NULL,
        PRIMARY KEY(article_id,user_id),
        FOREIGN KEY(article_id) REFERENCES knowledge_articles(id) ON DELETE CASCADE,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS knowledge_feedback (
        article_id CHAR(36) NOT NULL,
        version INT UNSIGNED NOT NULL,
        user_id CHAR(36) NOT NULL,
        helpful BOOLEAN NOT NULL,
        PRIMARY KEY(article_id,version,user_id),
        FOREIGN KEY(article_id,version) REFERENCES knowledge_versions(article_id,version) ON DELETE CASCADE,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.query(`CREATE TABLE IF NOT EXISTS knowledge_portal_exports (
        article_id CHAR(36) NOT NULL,
        version INT UNSIGNED NOT NULL,
        portal_article_id CHAR(36) NOT NULL,
        PRIMARY KEY(article_id,version),
        UNIQUE KEY uq_knowledge_portal(portal_article_id),
        FOREIGN KEY(article_id,version) REFERENCES knowledge_versions(article_id,version) ON DELETE CASCADE,
        FOREIGN KEY(portal_article_id) REFERENCES portal_articles(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await db.execute(
        "INSERT IGNORE INTO tm_schema_features(feature) VALUES ('knowledge_management_v1')",
    );
    console.log("Knowledge management ready.");
} finally {
    if (locked) await db.query("SELECT RELEASE_LOCK('tm-knowledge-management-schema')");
    db.release();
    await pool.end();
}
