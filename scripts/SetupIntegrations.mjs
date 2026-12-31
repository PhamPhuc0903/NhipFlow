import { readFile } from "node:fs/promises";
import pool from "../lib/database.js";

const db = await pool.getConnection();
let locked = false;
try {
    const [[lock]] = await db.query("SELECT GET_LOCK('tm-integrations-schema',30) AS acquired");
    if (Number(lock.acquired) !== 1) throw new Error("Could not lock integrations migration");
    locked = true;
    const ddl = await readFile(
        new URL("../database/migrations/11-integrations.sql", import.meta.url),
        "utf8",
    );
    for (const sql of ddl
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean))
        await db.query(sql);
    const [columns] = await db.query("SHOW COLUMNS FROM workflow_rules LIKE 'condition_priority'");
    if (!columns.length)
        await db.query("ALTER TABLE workflow_rules ADD COLUMN condition_priority VARCHAR(16) NULL");
    const additions = [
        ["app_installation_id", "BIGINT UNSIGNED NULL"],
        ["app_repository_id", "BIGINT UNSIGNED NULL"],
        ["app_access_revoked", "BOOLEAN NOT NULL DEFAULT FALSE"],
        ["verified_at", "DATETIME(3) NULL"],
    ];
    for (const [name, definition] of additions) {
        const [existing] = await db.query("SHOW COLUMNS FROM github_integrations LIKE ?", [name]);
        if (!existing.length)
            await db.query(
                "ALTER TABLE github_integrations ADD COLUMN `" + name + "` " + definition,
            );
    }
    const [index] = await db.query(
        "SHOW INDEX FROM github_integrations WHERE Key_name='idx_github_app'",
    );
    if (!index.length)
        await db.query(
            "ALTER TABLE github_integrations ADD INDEX idx_github_app(app_installation_id,app_repository_id)",
        );
    const [[kind]] = await db.query("SHOW COLUMNS FROM github_artifacts LIKE 'kind'");
    if (!kind.Type.includes("workflow_run"))
        await db.query(
            "ALTER TABLE github_artifacts MODIFY kind ENUM('branch','commit','pull_request','review','check_run','workflow_run') NOT NULL",
        );
    await db.execute(
        "INSERT IGNORE INTO tm_schema_features(feature) VALUES ('integrations_v1'),('github_app_v1')",
    );
    console.log("GitHub integrations, API tokens and automation execution history ready.");
} finally {
    if (locked) await db.query("SELECT RELEASE_LOCK('tm-integrations-schema')");
    db.release();
    await pool.end();
}
