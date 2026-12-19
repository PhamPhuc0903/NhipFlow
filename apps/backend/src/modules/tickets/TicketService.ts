import { randomUUID } from "node:crypto";
import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import type { Ticket } from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { HttpError } from "../../http";
import { apiPriority, apiStatus, priorities, statuses } from "./TicketLabels";
import { parseCreate } from "./TicketValidation";

const selectTickets = `
    SELECT t.id, t.workspace_id, t.created_by, t.title, t.description, t.status, t.priority,
           t.estimate_minutes, DATE_FORMAT(t.deadline, '%Y-%m-%d %H:%i:%s.%f') AS deadline,
           (SELECT JSON_ARRAYAGG(a.user_id) FROM ticket_assignees a
             WHERE a.ticket_id = t.id AND a.deleted_at IS NULL) AS assignees
    FROM tickets t JOIN workspaces w ON w.id = t.workspace_id AND w.deleted_at IS NULL
    WHERE t.deleted_at IS NULL AND can_view_ticket(t.id, ?) = 1`;

function toTicket(row: RowDataPacket): Ticket {
    return {
        id: row.id,
        workspaceId: row.workspace_id,
        createdBy: row.created_by,
        title: row.title,
        description: row.description,
        priority: apiPriority(row.priority),
        status: apiStatus(row.status),
        assignees: row.assignees ?? [],
        estimate: row.estimate_minutes === null ? null : row.estimate_minutes / 60,
        deadline: row.deadline?.slice(0, 23) ?? null,
        endDate: row.deadline?.slice(0, 10) ?? null,
    };
}

export async function listTickets(userId: string, workspaceId?: string) {
    const filter = workspaceId ? " AND t.workspace_id = ?" : "";
    const [rows] = await pool.execute<RowDataPacket[]>(
        selectTickets + filter + " ORDER BY t.created_at DESC, t.id",
        workspaceId ? [userId, workspaceId] : [userId],
    );
    return rows.map(toTicket);
}

export async function getTicket(
    userId: string,
    id: string,
    db: PoolConnection | typeof pool = pool,
) {
    const [rows] = await db.execute<RowDataPacket[]>(selectTickets + " AND t.id = ?", [userId, id]);
    if (!rows.length) throw new HttpError(404, "Ticket not found");
    return toTicket(rows[0]);
}

async function inTransaction<T>(action: (db: PoolConnection) => Promise<T>): Promise<T> {
    const db = await pool.getConnection();
    try {
        await db.beginTransaction();
        const result = await action(db);
        await db.commit();
        return result;
    } catch (error) {
        await db.rollback();
        throw error;
    } finally {
        db.release();
    }
}

export async function createTicket(userId: string, body: unknown) {
    const ticket = parseCreate(body);
    const { workspaceId, assignees } = ticket;
    return inTransaction(async (db) => {
        const [members] = await db.query<RowDataPacket[]>(
            `SELECT m.user_id, m.role FROM workspace_members m
             JOIN workspaces w ON w.id = m.workspace_id AND w.deleted_at IS NULL
             JOIN users u ON u.id = m.user_id AND u.is_active = 1 AND u.deleted_at IS NULL
             WHERE m.workspace_id = ? AND m.deleted_at IS NULL AND m.user_id IN (?) FOR SHARE`,
            [workspaceId, [userId, ...assignees]],
        );
        const roles = new Map(members.map((m) => [m.user_id.toLowerCase(), m.role]));
        if (!roles.has(userId.toLowerCase()) || roles.get(userId.toLowerCase()) === "viewer") {
            throw new HttpError(403, "Workspace write permission required");
        }
        if (assignees.some((id) => !roles.has(id))) {
            throw new HttpError(400, "Assignees must be active workspace members");
        }
        const id = randomUUID();
        await db.execute(
            `INSERT INTO tickets
                (id, workspace_id, title, description, status, priority, estimate_minutes, deadline,
                 created_by, updated_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                id,
                workspaceId,
                ticket.title,
                ticket.description,
                statuses[ticket.status],
                priorities[ticket.priority],
                ticket.minutes,
                ticket.deadline,
                userId,
                userId,
            ],
        );
        await db.execute(
            "INSERT INTO ticket_activity (ticket_id, actor_id, action, changes) VALUES (?, ?, 'created', JSON_OBJECT())",
            [id, userId],
        );
        if (assignees.length) {
            await db.query(
                "INSERT INTO ticket_assignees (ticket_id, user_id, assigned_by) VALUES ?",
                [assignees.map((user) => [id, user, userId])],
            );
        }
        return getTicket(userId, id, db);
    });
}

export async function deleteTicket(userId: string, id: string) {
    return inTransaction(async (db) => {
        const ticket = await getTicket(userId, id, db);
        if (ticket.createdBy !== userId)
            throw new HttpError(403, "Only the creator can delete this ticket");
        // The schema's trigger also soft-deletes assignments, comments, tags and shares.
        const [result] = await db.execute<ResultSetHeader>(
            `UPDATE tickets SET deleted_at = CURRENT_TIMESTAMP(3), updated_by = ?
             WHERE id = ? AND created_by = ? AND deleted_at IS NULL`,
            [userId, id, userId],
        );
        if (!result.affectedRows) throw new HttpError(404, "Ticket not found");
        return ticket;
    });
}
