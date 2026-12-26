import { Router } from "express";
import type { RowDataPacket } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { HttpError } from "../../http";
export const accountStatsRoutes = Router();
accountStatsRoutes.get("/", async (_req, res) => {
    const user = res.locals.userId;
    const [rows] = await pool.execute<RowDataPacket[]>(
        "SELECT assigned_count,done_count,done_on_time_count,done_late_count,efficiency FROM user_ticket_stats WHERE user_id=?",
        [user],
    );
    const r = rows[0];
    const [prefs] = await pool.execute<RowDataPacket[]>(
        "SELECT email_enabled,email_ticket_change,email_due_soon,due_soon_hours FROM notification_preferences WHERE user_id=? AND deleted_at IS NULL",
        [user],
    );
    const p = prefs[0];
    res.json({
        data: {
            assigned: Number(r?.assigned_count ?? 0),
            done: Number(r?.done_count ?? 0),
            onTime: Number(r?.done_on_time_count ?? 0),
            late: Number(r?.done_late_count ?? 0),
            efficiency: Number(r?.efficiency ?? 0),
            preferences: {
                emailEnabled: Boolean(p?.email_enabled ?? 1),
                ticketChanges: Boolean(p?.email_ticket_change ?? 1),
                dueSoon: Boolean(p?.email_due_soon ?? 1),
                dueSoonHours: Number(p?.due_soon_hours ?? 24),
            },
        },
    });
});
accountStatsRoutes.patch("/preferences", async (req, res) => {
    const { emailEnabled, ticketChanges, dueSoon, dueSoonHours } = req.body ?? {};
    if (
        typeof emailEnabled !== "boolean" ||
        typeof ticketChanges !== "boolean" ||
        typeof dueSoon !== "boolean" ||
        !Number.isInteger(dueSoonHours) ||
        dueSoonHours < 1 ||
        dueSoonHours > 168
    )
        throw new HttpError(400, "Invalid notification preferences");
    await pool.execute(
        `INSERT INTO notification_preferences (user_id,email_enabled,email_ticket_change,email_due_soon,due_soon_hours)
      VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE email_enabled=?,email_ticket_change=?,email_due_soon=?,due_soon_hours=?,deleted_at=NULL`,
        [
            res.locals.userId,
            emailEnabled,
            ticketChanges,
            dueSoon,
            dueSoonHours,
            emailEnabled,
            ticketChanges,
            dueSoon,
            dueSoonHours,
        ],
    );
    res.json({ success: true });
});
