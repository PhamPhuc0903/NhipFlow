import type { RowDataPacket } from "mysql2/promise";
import type { ScheduleItem } from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { apiPriority, apiStatus } from "../tickets/TicketLabels";

// A MySQL ticket has a deadline, not a start/end interval. Use the database's date
// directly to avoid shifting a late-night deadline in the browser's time zone.
export async function getSchedule(
    userId: string,
    from: string,
    to: string,
): Promise<ScheduleItem[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT t.id, t.title, t.status, t.priority,
                DATE_FORMAT(t.deadline, '%Y-%m-%d') AS due
         FROM tickets t JOIN workspaces w ON w.id=t.workspace_id AND w.deleted_at IS NULL
         WHERE t.deleted_at IS NULL AND t.deadline BETWEEN ? AND ?
           AND can_view_ticket(t.id, ?) = 1
         ORDER BY t.deadline, t.id`,
        [from + " 00:00:00.000", to + " 23:59:59.999", userId],
    );
    return rows.map(({ id, title, due, status, priority }) => {
        const next = new Date(due + "T00:00:00Z");
        next.setUTCDate(next.getUTCDate() + 1);
        return {
            id,
            title,
            start: due,
            end: next.toISOString().split("T")[0],
            extendedProps: { status: apiStatus(status), priority: apiPriority(priority) },
        };
    });
}
