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
    await db.execute("INSERT IGNORE INTO tm_schema_features(feature) VALUES ('integrations_v1')");
    console.log("GitHub integrations, API tokens and automation execution history ready.");
} finally {
    if (locked) await db.query("SELECT RELEASE_LOCK('tm-integrations-schema')");
    db.release();
    await pool.end();
}
