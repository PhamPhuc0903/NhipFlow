import pool from "../lib/database.js";

const db = await pool.getConnection();
let locked = false;
try {
    const [[lock]] = await db.query("SELECT GET_LOCK('tm-space-workflows-schema',30) AS acquired");
    if (Number(lock.acquired) !== 1) throw new Error("Could not lock Space workflow migration");
    locked = true;
    await db.query(`CREATE TABLE IF NOT EXISTS space_status_workflows (
        workspace_id CHAR(36) NOT NULL PRIMARY KEY,
        revision INT UNSIGNED NOT NULL DEFAULT 1,
        definition JSON NOT NULL,
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        CONSTRAINT fk_space_status_workflows_workspace FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    const [columns] = await db.query("SHOW COLUMNS FROM tickets LIKE 'workflow_stage_id'");
    if (!columns.length)
        await db.query(
            "ALTER TABLE tickets ADD COLUMN workflow_stage_id VARCHAR(36) NULL, ADD KEY idx_ticket_workflow_stage(workspace_id,workflow_stage_id)",
        );
    await db.execute(
        "INSERT IGNORE INTO tm_schema_features(feature) VALUES ('space_status_workflows_v1')",
    );
    console.log("Custom Space workflows ready.");
} finally {
    if (locked) await db.query("SELECT RELEASE_LOCK('tm-space-workflows-schema')");
    db.release();
    await pool.end();
}
