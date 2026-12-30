import { readFile } from "node:fs/promises";
import pool from "../lib/database.js";

try {
    const ddl = await readFile(
        new URL("../database/migrations/04-saved-views.sql", import.meta.url),
        "utf8",
    );
    for (const statement of ddl
        .split(";")
        .map((value) => value.trim())
        .filter(Boolean)) {
        await pool.query(statement);
    }
    console.log("Personal saved views table ready.");
} finally {
    await pool.end();
}
