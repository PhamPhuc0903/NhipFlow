import { readFile } from "node:fs/promises";
import pool from "../lib/database.js";

try {
    const ddl = await readFile(
        new URL("../database/migrations/06-project-tools.sql", import.meta.url),
        "utf8",
    );
    for (const statement of ddl
        .split(";")
        .map((value) => value.trim())
        .filter(Boolean)) {
        await pool.query(statement);
    }
    console.log("Attachments and custom field tables ready.");
} finally {
    await pool.end();
}
