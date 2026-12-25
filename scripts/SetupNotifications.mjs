import { readFile } from "node:fs/promises";
import pool from "../lib/database.js";

try {
    const file = new URL("../database/migrations/NotificationInbox.sql", import.meta.url);
    await pool.query(await readFile(file, "utf8"));
    await pool.query(
        "SELECT notification_id, clear_batch_id, trashed_at FROM notification_inbox LIMIT 0",
    );
    console.log("Notification inbox ready.");
} finally {
    await pool.end();
}
