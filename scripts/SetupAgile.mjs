import { readFile } from "node:fs/promises";
import pool from "../lib/database.js";

try {
    const ddl = await readFile(
        new URL("../database/migrations/03-agile.sql", import.meta.url),
        "utf8",
    );
    for (const statement of ddl
        .split(";")
        .map((value) => value.trim())
        .filter(Boolean)) {
        await pool.query(statement);
    }
    console.log("Agile sprint, checklist, worklog and dependency tables ready.");
} finally {
    await pool.end();
}
