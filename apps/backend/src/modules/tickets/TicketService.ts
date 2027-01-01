import { portalEvent } from "../portal/PortalEvents";
import { randomUUID } from "node:crypto";
import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import type { Ticket } from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { HttpError } from "../../http";
import { apiPriority, apiStatus, priorities, statuses } from "./TicketLabels";
import { parseCreate, parseUpdate } from "./TicketValidation";
import { enforceRequestApproval, finishResolution } from "../requests/RequestGovernanceService";
import { applyWorkflowRules } from "../workflows/WorkflowRules";
import {
    checkStageRequirements,
    currentStage,
    lockWorkspace,
    readWorkflow,
    resolveStage,
    workflowFromRow,
} from "../spaceWorkflows/SpaceWorkflowService";

const selectTickets = `
    SELECT t.id, t.workspace_id, t.created_by, t.title, t.description, t.status, t.priority,
           t.visibility, t.estimate_minutes, w.name AS workspace_name, t.workflow_stage_id,
           wf.definition AS workflow_definition, wf.revision AS workflow_revision, r.id request_id, g.approval_state request_approval_state,
           (SELECT m.sprint_id FROM agile_sprint_tickets m WHERE m.active_ticket=t.id) AS sprint_id,
           (SELECT s.name FROM agile_sprint_tickets m JOIN agile_sprints s ON s.id=m.sprint_id WHERE m.active_ticket=t.id) AS sprint_name,
           (SELECT COUNT(*) FROM agile_checklist_items c WHERE c.ticket_id=t.id) AS checklist_total,
           (SELECT COUNT(*) FROM agile_checklist_items c WHERE c.ticket_id=t.id AND c.is_done=1) AS checklist_done,
           (SELECT COALESCE(SUM(l.minutes),0) FROM agile_worklogs l WHERE l.ticket_id=t.id) AS logged_minutes,
           EXISTS (SELECT 1 FROM agile_dependencies d JOIN tickets b ON b.id=d.blocker_id AND b.deleted_at IS NULL
                   WHERE d.ticket_id=t.id AND b.status<>'completed' AND tm_can_view_ticket(b.id,?)=1) AS blocked, DATE_FORMAT(t.start_date, '%Y-%m-%d') AS start_date,
           DATE_FORMAT(t.created_at, '%Y-%m-%d %H:%i:%s.%f') AS created_at,
           (m.role IN ('owner','admin','member') AND t.created_by=m.user_id) AS can_delete,
           (m.user_id IS NOT NULL AND COALESCE((SELECT f.following FROM ticket_follow_preferences f WHERE f.ticket_id=t.id AND f.user_id=m.user_id),1)=1) AS following,
           (m.role IN ('owner','admin','member') AND (
               t.created_by = m.user_id OR EXISTS (
                   SELECT 1 FROM ticket_shares s WHERE s.ticket_id = t.id
                   AND s.shared_with_user_id = m.user_id AND s.permission = 'edit'
                   AND s.deleted_at IS NULL AND t.visibility = 'shared'
               )
           )) AS can_edit,
           (m.role IN ('owner','admin','member') AND EXISTS (
               SELECT 1 FROM ticket_assignees a WHERE a.ticket_id = t.id
               AND a.user_id = m.user_id AND a.deleted_at IS NULL
           )) AS can_move,
           (m.role IN ('owner','admin','member') AND (
               t.created_by = m.user_id OR EXISTS (
                   SELECT 1 FROM ticket_assignees a WHERE a.ticket_id = t.id
                   AND a.user_id = m.user_id AND a.deleted_at IS NULL
               ) OR EXISTS (
                   SELECT 1 FROM ticket_shares s WHERE s.ticket_id = t.id
                   AND s.shared_with_user_id = m.user_id AND s.permission IN ('comment','edit')
                   AND s.deleted_at IS NULL AND t.visibility = 'shared'
               )
           )) AS can_comment,
           (SELECT JSON_ARRAYAGG(JSON_OBJECT('id', u.id, 'fullName', u.full_name, 'avatarUrl', u.avatar_url))
              FROM ticket_assignees a JOIN users u ON u.id = a.user_id
              WHERE a.ticket_id = t.id AND a.deleted_at IS NULL AND u.deleted_at IS NULL AND u.is_active = 1
           ) AS assignee_members,
           DATE_FORMAT(t.deadline, '%Y-%m-%d %H:%i:%s.%f') AS deadline,
           (SELECT JSON_ARRAYAGG(tag.name) FROM ticket_tags tt JOIN tags tag ON tag.id=tt.tag_id
             WHERE tt.ticket_id=t.id AND tt.deleted_at IS NULL AND tag.deleted_at IS NULL) AS tags,
           (SELECT JSON_ARRAYAGG(a.user_id) FROM ticket_assignees a
             WHERE a.ticket_id = t.id AND a.deleted_at IS NULL) AS assignees
    FROM tickets t JOIN workspaces w ON w.id = t.workspace_id AND w.deleted_at IS NULL
    LEFT JOIN request_submissions r ON r.ticket_id=t.id
    LEFT JOIN request_governance g ON g.request_id=r.id
    LEFT JOIN space_status_workflows wf ON wf.workspace_id=t.workspace_id
    LEFT JOIN workspace_members m ON m.workspace_id = t.workspace_id AND m.user_id = ? AND m.deleted_at IS NULL
    WHERE t.deleted_at IS NULL AND tm_can_view_ticket(t.id, ?) = 1`;

function toTicket(row: RowDataPacket): Ticket {
    return {
        id: row.id,
        createdAt: row.created_at.slice(0, 23),
        canEdit: Boolean(row.can_edit),
        canDelete: Boolean(row.can_delete),
        visibility: row.visibility,
        tags: row.tags ?? [],
        canComment: Boolean(row.can_comment),
        workspaceName: row.workspace_name,
        assigneeMembers: row.assignee_members ?? [],
        startDate: row.start_date ?? null,
        canMove: Boolean(row.can_edit || row.can_move),
        workspaceId: row.workspace_id,
        createdBy: row.created_by,
        title: row.title,
        description: row.description,
        priority: apiPriority(row.priority),
        status: apiStatus(row.status),
        stageId: currentStage(workflowFromRow(row), row.workflow_stage_id, apiStatus(row.status))
            .id,
        workflowStage: currentStage(
            workflowFromRow(row),
            row.workflow_stage_id,
            apiStatus(row.status),
        ),
        assignees: row.assignees ?? [],
        estimate: row.estimate_minutes === null ? null : row.estimate_minutes / 60,
        deadline: row.deadline?.slice(0, 23) ?? null,
        sprintId: row.sprint_id ?? null,
        sprintName: row.sprint_name ?? null,
        checklistTotal: Number(row.checklist_total ?? 0),
        checklistDone: Number(row.checklist_done ?? 0),
        loggedMinutes: Number(row.logged_minutes ?? 0),
        blocked: Boolean(row.blocked),
        following: Boolean(row.following),
        ...(row.request_id
            ? {
                  requestId: row.request_id,
                  requestApprovalState: row.request_approval_state ?? "none",
              }
            : {}),
        endDate: row.deadline?.slice(0, 10) ?? null,
    };
}

export async function listTickets(userId: string, workspaceId?: string, limit?: number) {
    const filter = workspaceId ? " AND t.workspace_id = ?" : "";
    const [rows] = await pool.execute<RowDataPacket[]>(
        selectTickets +
            filter +
            " ORDER BY t.created_at DESC, t.id" +
            (limit === undefined ? "" : " LIMIT " + Math.max(1, Math.floor(limit))),
        workspaceId ? [userId, userId, userId, workspaceId] : [userId, userId, userId],
    );
    return rows.map(toTicket);
}

export async function getTicket(
    userId: string,
    id: string,
    db: PoolConnection | typeof pool = pool,
) {
    const [rows] = await db.execute<RowDataPacket[]>(selectTickets + " AND t.id = ?", [
        userId,
        userId,
        userId,
        id,
    ]);
    if (!rows.length) throw new HttpError(404, "Ticket not found");
    return toTicket(rows[0]);
}

export async function inTransaction<T>(
    action: (db: PoolConnection) => Promise<T>,
    readCommitted = false,
): Promise<T> {
    const db = await pool.getConnection();
    try {
        if (readCommitted) await db.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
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

async function replaceTags(db: PoolConnection, id: string, space: string, names: string[]) {
    await db.execute(
        "UPDATE ticket_tags SET deleted_at=NOW(3) WHERE ticket_id=? AND deleted_at IS NULL",
        [id],
    );
    for (const name of names) {
        await db.execute(
            "INSERT INTO tags (id,workspace_id,name) VALUES (?,?,?) ON DUPLICATE KEY UPDATE name=name",
            [randomUUID(), space, name],
        );
        const [rows] = await db.execute<RowDataPacket[]>(
            "SELECT id FROM tags WHERE workspace_id=? AND name=? AND deleted_at IS NULL",
            [space, name],
        );
        await db.execute(
            "INSERT INTO ticket_tags (ticket_id,tag_id) VALUES (?,?) ON DUPLICATE KEY UPDATE deleted_at=NULL",
            [id, rows[0].id],
        );
    }
}

export async function createTicket(userId: string, body: unknown) {
    return inTransaction((db) => createTicketInTransaction(db, userId, body), true);
}

// Recurring occurrences use the same permission checks, notifications and activity
// in the transaction that advances the schedule.
export async function createTicketInTransaction(db: PoolConnection, userId: string, body: unknown) {
    const ticket = parseCreate(body);
    const { workspaceId, assignees } = ticket;
    await lockWorkspace(db, workspaceId);
    const [members] = await db.query<RowDataPacket[]>(
        `SELECT m.user_id, m.role FROM workspace_members m
         JOIN workspaces w ON w.id = m.workspace_id AND w.deleted_at IS NULL
         JOIN users u ON u.id = m.user_id AND u.is_active = 1 AND u.deleted_at IS NULL
         WHERE m.workspace_id = ? AND m.deleted_at IS NULL AND m.user_id IN (?)
           AND (w.organization_id IS NULL OR EXISTS(SELECT 1 FROM organization_members o WHERE o.organization_id=w.organization_id AND o.user_id=m.user_id)) FOR SHARE`,
        [workspaceId, [userId, ...assignees]],
    );
    const roles = new Map(members.map((m) => [m.user_id.toLowerCase(), m.role]));
    if (!roles.has(userId.toLowerCase()) || roles.get(userId.toLowerCase()) === "viewer") {
        throw new HttpError(403, "Workspace write permission required");
    }
    if (assignees.some((id) => !roles.has(id))) {
        throw new HttpError(400, "Assignees must be active workspace members");
    }
    const workflow = await readWorkflow(db, workspaceId, true);
    const stage = resolveStage(workflow, ticket.stageId, ticket.status);
    if (workflow.transitions !== null && stage.category !== "open")
        throw new HttpError(
            409,
            "New tickets must start in an Open stage in this restricted workflow",
        );
    checkStageRequirements(stage, assignees, 0, 0);
    const id = randomUUID();
    await db.execute(
        `INSERT INTO tickets
            (id, workspace_id, title, description, status, workflow_stage_id, priority, estimate_minutes, start_date, deadline,
             created_by, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            id,
            workspaceId,
            ticket.title,
            ticket.description,
            statuses[stage.category],
            stage.id,
            priorities[ticket.priority],
            ticket.minutes,
            ticket.startDate,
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
        await db.query("INSERT INTO ticket_assignees (ticket_id, user_id, assigned_by) VALUES ?", [
            assignees.map((user) => [id, user, userId]),
        ]);
    }
    if (ticket.tags.length) await replaceTags(db, id, workspaceId, ticket.tags);
    await applyWorkflowRules(db, id, workspaceId, userId, "created", stage.category);
    return getTicket(userId, id, db);
}

export async function deleteTicket(userId: string, id: string) {
    return inTransaction(async (db) => {
        const ticket = await getTicket(userId, id, db);
        if (!ticket.canDelete) throw new HttpError(403, "Only the creator can delete this ticket");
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

export async function updateTicket(userId: string, id: string, body: unknown) {
    return inTransaction((db) => updateTicketInTransaction(db, userId, id, body), true);
}

export async function updateTicketInTransaction(
    db: PoolConnection,
    userId: string,
    id: string,
    body: unknown,
) {
    const patch = parseUpdate(body);
    // Lock the workspace before the ticket; publishing is serialized against moves.
    const [locations] = await db.execute<RowDataPacket[]>(
        "SELECT workspace_id FROM tickets WHERE id=? AND deleted_at IS NULL",
        [id],
    );
    if (!locations.length) throw new HttpError(404, "Ticket not found");
    await lockWorkspace(db, locations[0].workspace_id);
    // Serialize concurrent moves and assignment changes on the same ticket.
    await db.execute("SELECT id FROM tickets WHERE id = ? AND deleted_at IS NULL FOR UPDATE", [id]);
    const ticket = await getTicket(userId, id, db);
    const fields = Object.keys(patch);
    if (
        !ticket.canEdit &&
        !(ticket.canMove && fields.every((field) => field === "status" || field === "stageId"))
    )
        throw new HttpError(403, "Ticket write permission required");

    const updated = parseCreate({
        ...ticket,
        ...patch,
    });
    const moving = "status" in patch || "stageId" in patch;
    const workflow = moving ? await readWorkflow(db, ticket.workspaceId, true) : null;
    const previous = workflow
        ? currentStage(workflow, ticket.stageId ?? null, ticket.status)
        : ticket.workflowStage;
    const target = workflow
        ? resolveStage(
              workflow,
              "stageId" in patch ? updated.stageId : undefined,
              updated.status,
              previous,
          )
        : previous;
    const stageChanged = Boolean(moving && target && previous && target.id !== previous.id);
    if (stageChanged && target) {
        await enforceRequestApproval(db, id, target.category);
        let eligibleAssignees = updated.assignees;
        if (target.requireAssignee && eligibleAssignees.length) {
            const [rows] = await db.query<RowDataPacket[]>(
                `SELECT m.user_id FROM workspace_members m JOIN users u ON u.id=m.user_id AND u.deleted_at IS NULL AND u.is_active=1
                 JOIN workspaces w ON w.id=m.workspace_id
                 WHERE m.workspace_id=? AND m.deleted_at IS NULL AND m.user_id IN (?)
                   AND (w.organization_id IS NULL OR EXISTS(SELECT 1 FROM organization_members o WHERE o.organization_id=w.organization_id AND o.user_id=m.user_id)) FOR SHARE`,
                [ticket.workspaceId, eligibleAssignees],
            );
            eligibleAssignees = rows.map((row) => String(row.user_id));
        }
        checkStageRequirements(
            target,
            eligibleAssignees,
            ticket.checklistTotal,
            ticket.checklistDone,
        );
    }
    if (patch.assignees !== undefined) {
        if (updated.assignees.length) {
            const [members] = await db.query<RowDataPacket[]>(
                `SELECT m.user_id FROM workspace_members m
                    JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.is_active = 1
                    WHERE m.workspace_id = ? AND m.deleted_at IS NULL AND m.user_id IN (?) FOR SHARE`,
                [ticket.workspaceId, updated.assignees],
            );
            if (members.length !== updated.assignees.length)
                throw new HttpError(400, "Assignees must be active workspace members");
        }
        const removed = ticket.assignees.filter((user) => !updated.assignees.includes(user));
        const added = updated.assignees.filter((user) => !ticket.assignees.includes(user));
        for (const user of removed) {
            await db.execute(
                "UPDATE ticket_assignees SET deleted_at = CURRENT_TIMESTAMP(3) WHERE ticket_id = ? AND user_id = ? AND deleted_at IS NULL",
                [id, user],
            );
            await db.execute(
                "INSERT INTO ticket_activity (ticket_id, actor_id, action, changes) VALUES (?, ?, 'unassigned', JSON_OBJECT('assignee', ?))",
                [id, userId, user],
            );
        }
        for (const user of added) {
            const [result] = await db.execute<ResultSetHeader>(
                "UPDATE ticket_assignees SET deleted_at = NULL, assigned_by = ?, assigned_at = CURRENT_TIMESTAMP(3) WHERE ticket_id = ? AND user_id = ? AND deleted_at IS NOT NULL",
                [userId, id, user],
            );
            if (!result.affectedRows) {
                // The existing INSERT trigger writes activity and notification.
                await db.execute(
                    "INSERT INTO ticket_assignees (ticket_id, user_id, assigned_by) VALUES (?, ?, ?)",
                    [id, user, userId],
                );
            } else {
                // A restored assignment does not invoke the INSERT trigger.
                await db.execute(
                    "INSERT INTO ticket_activity (ticket_id, actor_id, action, changes) VALUES (?, ?, 'assigned', JSON_OBJECT('assignee', ?))",
                    [id, userId, user],
                );
                if (user !== userId)
                    await db.execute(
                        "INSERT INTO notifications (user_id, type, ticket_id, title, body) VALUES (?, 'ticket_assigned', ?, LEFT(CONCAT('You were assigned: ', ?), 500), 'A ticket was assigned to you.')",
                        [user, id, updated.title],
                    );
            }
        }
    }
    if ("tags" in patch) {
        await replaceTags(db, id, ticket.workspaceId, updated.tags);
        await db.execute(
            "INSERT INTO ticket_activity (ticket_id,actor_id,action,changes) VALUES (?,?,'updated',JSON_OBJECT('tags',JSON_ARRAY()))",
            [id, userId],
        );
    }
    // Only update supplied fields. Existing triggers record activity & notify watchers.
    const columns = {
        title: ["title", updated.title],
        description: ["description", updated.description],
        status: ["status", statuses[target?.category ?? updated.status]],
        stageId: ["workflow_stage_id", target?.id ?? null],
        priority: ["priority", priorities[updated.priority]],
        estimate: ["estimate_minutes", updated.minutes],
        startDate: ["start_date", updated.startDate],
        endDate: ["deadline", updated.deadline],
    } as const;
    const changes = (Object.keys(columns) as (keyof typeof columns)[])
        .filter((key) => (key === "status" || key === "stageId" ? moving : key in patch))
        .map((key) => columns[key]);
    if (changes.length) {
        await db.execute(
            `UPDATE tickets SET ${changes.map(([column]) => column + " = ?").join(", ")}, updated_by = ? WHERE id = ?`,
            [...changes.map(([, value]) => value), userId, id],
        );
    }
    if (stageChanged && target?.category === "completed") await finishResolution(db, id);
    if (moving && target && ticket.status !== target.category) {
        if (target.category === "completed") await portalEvent(db, id, "resolved", true);
        else if (ticket.status === "completed") await portalEvent(db, id, "reopened", true);
        else if (ticket.status === "open" && target.category !== "open")
            await portalEvent(db, id, "progress", true);
    }
    if ("startDate" in patch && ticket.startDate !== updated.startDate) {
        await db.execute(
            "INSERT INTO ticket_activity (ticket_id, actor_id, action, changes) VALUES (?, ?, 'updated', JSON_OBJECT('start_date', JSON_OBJECT('from', ?, 'to', ?)))",
            [id, userId, ticket.startDate ?? null, updated.startDate],
        );
        // The old trigger already notifies deadline edits. Notify start-only changes here.
        if (
            Object.keys(patch).every(
                (key) =>
                    key === "startDate" ||
                    (key === "endDate" &&
                        ticket.endDate === (updated.deadline?.slice(0, 10) ?? null)),
            )
        ) {
            await db.execute(
                "CALL notify_ticket_watchers(?, ?, ?, 'ticket_updated', LEFT(CONCAT('Ticket updated: ', ?), 500), 'Changed: start date')",
                [id, ticket.createdBy, userId, updated.title],
            );
        }
    }
    if (stageChanged && previous && target) {
        await db.execute(
            "INSERT INTO ticket_activity(ticket_id,actor_id,action,changes) VALUES (?,?,'updated',JSON_OBJECT('workflow_stage',JSON_OBJECT('from',?,'to',?)))",
            [id, userId, previous.label, target.label],
        );
        if (previous.category === target.category)
            await db.execute(
                "CALL notify_ticket_watchers(?,?,?,'ticket_updated',LEFT(CONCAT('Ticket updated: ',?),500),?)",
                [id, ticket.createdBy, userId, updated.title, "Stage changed to " + target.label],
            );
    }
    if (ticket.canEdit && moving && target && ticket.status !== target.category) {
        await applyWorkflowRules(
            db,
            id,
            ticket.workspaceId,
            userId,
            "status_changed",
            target.category,
        );
    }
    return getTicket(userId, id, db);
}

export async function listTicketsPage(
    db: PoolConnection,
    userId: string,
    workspaceId: string,
    after: string | null,
) {
    const [rows] = await db.execute<RowDataPacket[]>(
        selectTickets +
            " AND m.user_id IS NOT NULL AND t.workspace_id=? AND (? IS NULL OR t.id>?) ORDER BY t.id LIMIT 101",
        [userId, userId, userId, workspaceId, after, after],
    );
    const items = rows.slice(0, 100).map(toTicket);
    return { items, nextCursor: rows.length > 100 ? items[99].id : null };
}
