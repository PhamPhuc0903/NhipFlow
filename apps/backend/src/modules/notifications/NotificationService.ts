import { randomUUID } from "node:crypto";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import type { NotificationFolder, NotificationList } from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { HttpError } from "../../http";

// Notifications may outlive a share or an assignment. Recheck access on reads and writes.
const visible = `n.user_id = ? AND n.deleted_at IS NULL AND n.is_suppressed=FALSE
    AND (n.ticket_id IS NULL OR tm_can_view_ticket(n.ticket_id, n.user_id) = 1)
    AND (n.page_id IS NULL OR tm_can_view_page(n.page_id, n.user_id) = 1)`;
const inbox = "LEFT JOIN notification_inbox i ON i.notification_id = n.id";
const folders = {
    News: "i.trashed_at IS NULL AND i.clear_batch_id IS NULL",
    Cleared: "i.trashed_at IS NULL AND i.clear_batch_id IS NOT NULL",
    Deleted: "i.trashed_at IS NOT NULL",
} satisfies Record<NotificationFolder, string>;
const pageSize = 50;

export async function listNotifications(
    userId: string,
    folder: NotificationFolder,
    before?: string,
): Promise<NotificationList> {
    const cursor = before
        ? "AND (n.created_at, n.id) < (SELECT created_at, id FROM notifications WHERE user_id = ? AND id = ?)"
        : "";
    const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT n.id, n.ticket_id, n.page_id, n.is_read, n.title AS subject, n.body,
                COALESCE(t.title, p.title) AS item_title, UNIX_TIMESTAMP(n.created_at) * 1000 AS created_ms
         FROM notifications n
             ${inbox}
         LEFT JOIN tickets t ON t.id = n.ticket_id
             LEFT JOIN pages p ON p.id = n.page_id
         WHERE ${visible} AND ${folders[folder]} ${cursor}
         ORDER BY n.created_at DESC, n.id DESC LIMIT ${pageSize + 1}`,
        before ? [userId, userId, before] : [userId],
    );
    const items = rows.slice(0, pageSize).map((row) => ({
        id: row.id,
        ticketId: row.ticket_id ?? null,
        pageId: row.page_id ?? null,
        title: row.item_title || row.subject,
        message: row.body || (row.item_title ? row.subject : ""),
        createdAt: new Date(Number(row.created_ms)).toISOString(),
        isRead: Boolean(row.is_read),
    }));
    return { items, nextCursor: rows.length > pageSize ? items[items.length - 1].id : null };
}

function requireMatch(result: ResultSetHeader) {
    if (!result.affectedRows) throw new HttpError(404, "Notification unavailable or already moved");
}

// The same statement handles one row and Clear All. A batch lets Undo skip items that
// arrived later or were cleared separately.
export async function clearNotifications(userId: string, id?: string) {
    const batchId = randomUUID();
    const [result] = await pool.execute<ResultSetHeader>(
        `INSERT INTO notification_inbox (notification_id, clear_batch_id)
         SELECT n.id, ? FROM notifications n ${inbox}
         WHERE ${visible} AND ${folders.News} ${id ? "AND n.id = ?" : ""}
         ON DUPLICATE KEY UPDATE clear_batch_id = ?`,
        id ? [batchId, userId, id, batchId] : [batchId, userId, batchId],
    );
    if (id) requireMatch(result);
    return { batchId: result.affectedRows ? batchId : null };
}

export async function undoClearAll(userId: string, batchId: string) {
    const [result] = await pool.execute<ResultSetHeader>(
        `UPDATE notification_inbox i JOIN notifications n ON n.id = i.notification_id
            SET i.clear_batch_id = NULL
         WHERE ${visible} AND i.clear_batch_id = ? AND i.trashed_at IS NULL`,
        [userId, batchId],
    );
    requireMatch(result);
}

export async function changeNotification(userId: string, id: string, action: unknown) {
    if (action === "read" || action === "unread") {
        const [result] = await pool.execute<ResultSetHeader>(
            `UPDATE notifications n SET n.is_read = ? WHERE ${visible} AND n.id = ?`,
            [action === "read" ? 1 : 0, userId, id],
        );
        requireMatch(result);
    } else if (action === "clear") {
        await clearNotifications(userId, id);
    } else if (action === "trash") {
        const [result] = await pool.execute<ResultSetHeader>(
            `INSERT INTO notification_inbox (notification_id, trashed_at)
             SELECT n.id, CURRENT_TIMESTAMP(3) FROM notifications n ${inbox}
             WHERE ${visible} AND n.id = ? AND i.trashed_at IS NULL
             ON DUPLICATE KEY UPDATE trashed_at = CURRENT_TIMESTAMP(3)`,
            [userId, id],
        );
        requireMatch(result);
    } else if (action === "restore" || action === "unclear") {
        // Restoring from Deleted keeps the original folder and independent read state.
        const restore = action === "restore";
        const [result] = await pool.execute<ResultSetHeader>(
            `UPDATE notification_inbox i JOIN notifications n ON n.id = i.notification_id
                SET ${restore ? "i.trashed_at" : "i.clear_batch_id"} = NULL
             WHERE ${visible} AND n.id = ? AND ${restore ? folders.Deleted : folders.Cleared}`,
            [userId, id],
        );
        requireMatch(result);
    } else {
        throw new HttpError(400, "Invalid notification action");
    }
}

export async function unreadCount(userId: string) {
    const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT COUNT(*) AS total FROM notifications n ${inbox} WHERE ${visible} AND ${folders.News} AND n.is_read=0`,
        [userId],
    );
    return Number(rows[0].total);
}
