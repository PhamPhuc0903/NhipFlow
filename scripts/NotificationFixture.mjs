import { createHash, randomBytes, randomUUID } from "node:crypto";
import pool from "../lib/database.js";

export function isLocalCompose() {
    return (
        process.env.NODE_ENV === "development" &&
        process.env.TM_LOCAL_COMPOSE === "1" &&
        process.env.DB_HOST === "db"
    );
}

export async function createTestInbox() {
    if (
        process.env.NODE_ENV === "production" ||
        (!isLocalCompose() && !["localhost", "127.0.0.1", "::1"].includes(process.env.DB_HOST))
    ) {
        throw new Error("Use a local development database for the inbox demo or tests.");
    }
    const id = randomUUID();
    const email = id + "@example.invalid";
    const token = randomBytes(32).toString("hex");
    const hash = createHash("sha256").update(token).digest("hex");

    const db = await pool.getConnection();
    try {
        await db.query("SELECT notification_id FROM notification_inbox LIMIT 0");
        await db.beginTransaction();
        await db.execute(
            "INSERT INTO users (id, email, username, full_name) VALUES (?, ?, ?, 'Notifications demo')",
            [id, email, "tm_demo_" + id.slice(0, 18)],
        );
        await db.execute(
            "INSERT INTO notification_preferences (user_id, email_enabled) VALUES (?, 0)",
            [id],
        );
        await db.execute(
            `INSERT INTO user_sessions (user_id, token_hash, expires_at)
             VALUES (?, ?, NOW(3) + INTERVAL 30 MINUTE)`,
            [id, hash],
        );
        for (let index = 0; index < 4; index++) {
            await db.execute(
                `INSERT INTO notifications (user_id, type, title, body, is_read, created_at)
                 VALUES (?, 'ticket_updated', 'Ticket Title', ?, ?,
                    TIMESTAMP(CURDATE(), '16:30:30') - INTERVAL ? DAY - INTERVAL ? SECOND)`,
                [
                    id,
                    index === 0 ? "Updated content (change status/add comment)" : "Ticket Title",
                    index === 0 ? 1 : 0,
                    Math.floor(index / 2),
                    index % 2,
                ],
            );
        }
        await db.commit();
        return {
            id,
            token,
            async remove() {
                // Only cascade from this disposable user.
                await pool.execute("DELETE FROM users WHERE id = ? AND email = ?", [id, email]);
            },
        };
    } catch (error) {
        await db.rollback();
        throw error;
    } finally {
        db.release();
    }
}
