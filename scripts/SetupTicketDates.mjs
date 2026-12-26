import pool from "../lib/database.js";

try {
    // Existing installations keep all tickets and deadlines. Fresh databases already have the column.
    const [rows] = await pool.query(
        "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tickets' AND COLUMN_NAME = 'start_date'",
    );
    if (!rows.length) {
        try {
            await pool.query(
                "ALTER TABLE tickets ADD COLUMN start_date DATE NULL AFTER estimate_minutes",
            );
        } catch (error) {
            if (error.code !== "ER_DUP_FIELDNAME") throw error;
        }
    }
    await pool.query("SELECT start_date FROM tickets LIMIT 0");
    console.log("Ticket start dates ready.");
} finally {
    await pool.end();
}
