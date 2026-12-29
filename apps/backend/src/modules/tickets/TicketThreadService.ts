import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import type { TicketComment, TicketThread } from "@ticket-management/shared";
import { HttpError, uuid } from "../../http";
import { apiStatus, statuses } from "./TicketLabels";
import { prepareMentions } from "../personal/Mentions";
import { getTicket, inTransaction } from "./TicketService";

function toComment(row: RowDataPacket): TicketComment {
    return {
        id: row.id,
        authorId: row.author_id,
        authorName: row.author_name,
        authorAvatarUrl: row.avatar_url,
        parentId: row.parent_id,
        body: row.body,
        createdAt: row.created_at,
    };
}
const selectComment = `
    SELECT c.id, c.author_id, c.parent_id, c.body,
           COALESCE(u.full_name, 'Former member') AS author_name, u.avatar_url,
           DATE_FORMAT(c.created_at, '%Y-%m-%d %H:%i:%s.%f') AS created_at
    FROM ticket_comments c LEFT JOIN users u ON u.id = c.author_id AND u.deleted_at IS NULL
    WHERE c.ticket_id = ? AND c.deleted_at IS NULL`;

export async function getThread(userId: string, id: string): Promise<TicketThread> {
    // The same ticket visibility rule applies to all comments and audit events.
    return inTransaction(async (db) => {
        await getTicket(userId, id, db);
        const [comments] = await db.execute<RowDataPacket[]>(
            selectComment + " ORDER BY c.created_at, c.id",
            [id],
        );
        const [activity] = await db.execute<RowDataPacket[]>(
            `SELECT CAST(a.id AS CHAR) AS id, COALESCE(u.full_name, 'Former member') AS actor_name,
                    JSON_UNQUOTE(JSON_EXTRACT(a.changes, '$.status.to')) AS status,
                    DATE_FORMAT(a.created_at, '%Y-%m-%d %H:%i:%s.%f') AS created_at
             FROM ticket_activity a LEFT JOIN users u ON u.id = a.actor_id AND u.deleted_at IS NULL
             WHERE a.ticket_id = ? AND a.deleted_at IS NULL AND a.action = 'updated'
               AND JSON_EXTRACT(a.changes, '$.status.to') IS NOT NULL
             ORDER BY a.created_at, a.id`,
            [id],
        );
        const [workflow] = await db.execute<RowDataPacket[]>(
            `SELECT CAST(id AS CHAR) AS id,
                    IF(action='recurring','recurring',JSON_UNQUOTE(JSON_EXTRACT(changes,'$.action'))) AS kind,
                    DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s.%f') AS created_at
             FROM ticket_activity WHERE ticket_id=? AND deleted_at IS NULL AND action IN ('automation','recurring')
             ORDER BY created_at,id`,
            [id],
        );
        return {
            // Do not expose private schedule/rule names in a shared ticket.
            workflowActivities: workflow
                .filter((row) => ["recurring", "priority", "due"].includes(row.kind))
                .map((row) => ({ id: row.id, kind: row.kind, createdAt: row.created_at })),
            comments: comments.map(toComment),
            activities: activity
                .filter((row) => Object.values(statuses).includes(row.status))
                .map((row) => ({
                    id: row.id,
                    actorName: row.actor_name,
                    status: apiStatus(row.status),
                    createdAt: row.created_at,
                })),
        };
    });
}

export async function addComment(userId: string, id: string, body: unknown) {
    if (!body || typeof body !== "object" || Array.isArray(body))
        throw new HttpError(400, "Expected comment");
    const data = body as Record<string, unknown>;
    if (typeof data.body !== "string" || !data.body.trim() || [...data.body.trim()].length > 4000)
        throw new HttpError(400, "Comment must contain 1 to 4000 characters");
    const text = data.body.trim();
    const parent = data.parentId == null ? null : uuid(data.parentId, "parent comment ID");
    return inTransaction(async (db) => {
        await db.execute("SELECT id FROM tickets WHERE id = ? AND deleted_at IS NULL FOR UPDATE", [
            id,
        ]);
        const ticket = await getTicket(userId, id, db);
        if (!ticket.canComment) throw new HttpError(403, "Ticket comment permission required");
        if (parent) {
            const [rows] = await db.execute<RowDataPacket[]>(
                "SELECT id FROM ticket_comments WHERE id = ? AND ticket_id = ? AND deleted_at IS NULL FOR SHARE",
                [parent, id],
            );
            if (!rows.length)
                throw new HttpError(400, "Reply must refer to an existing comment on this ticket");
        }
        const commentId = randomUUID();
        await prepareMentions(db, ticket.workspaceId, id, userId, commentId, text);
        await db.execute(
            "INSERT INTO ticket_comments (id, ticket_id, author_id, parent_id, body) VALUES (?, ?, ?, ?, ?)",
            [commentId, id, userId, parent, text],
        );
        // MySQL has generated at most one alert for each eligible recipient.
        await db.execute(
            "DELETE FROM pending_comment_mentions WHERE ticket_id=? AND comment_id=?",
            [id, commentId],
        );
        const [rows] = await db.execute<RowDataPacket[]>(selectComment + " AND c.id = ?", [
            id,
            commentId,
        ]);
        return toComment(rows[0]);
    });
}
