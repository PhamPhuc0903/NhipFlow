import { Router } from "express";
import { randomUUID } from "node:crypto";
import type { PoolConnection, RowDataPacket, ResultSetHeader } from "mysql2/promise";
import type { AgilePlan, SprintInput, TicketExecution } from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { day, HttpError, uuid } from "../../http";
import { getTicket, inTransaction, listTickets } from "../tickets/TicketService";
import { workspaceRole } from "../tickets/WorkspaceAccess";
import { apiStatus } from "../tickets/TicketLabels";

export const agileRoutes = Router();

function record(body: unknown): Record<string, unknown> {
    if (!body || typeof body !== "object" || Array.isArray(body))
        throw new HttpError(400, "Invalid request body");
    return body as Record<string, unknown>;
}
function text(value: unknown, label: string, max: number, optional = false) {
    if (typeof value !== "string" || [...value.trim()].length > max || (!optional && !value.trim()))
        throw new HttpError(400, "Invalid " + label);
    return value.trim();
}
function sprintInput(body: unknown): SprintInput {
    const b = record(body),
        startDate = day(b.startDate, "start date"),
        endDate = day(b.endDate, "end date");
    if (startDate > endDate) throw new HttpError(400, "End date must be on or after start");
    return {
        name: text(b.name, "sprint name", 150),
        goal: text(b.goal ?? "", "sprint goal", 2000, true),
        startDate,
        endDate,
    };
}
async function lockSpace(db: PoolConnection, space: string, user: string, manage = false) {
    await db.execute("SELECT id FROM workspaces WHERE id=? AND deleted_at IS NULL FOR UPDATE", [
        space,
    ]);
    const role = await workspaceRole(db, space, user);
    if (manage && !["owner", "admin"].includes(role))
        throw new HttpError(403, "Sprint management permission required");
    if (role === "viewer") throw new HttpError(403, "Space write permission required");
}
async function lockTicket(db: PoolConnection, id: string, user: string) {
    await db.execute("SELECT id FROM tickets WHERE id=? AND deleted_at IS NULL FOR UPDATE", [id]);
    return getTicket(user, id, db);
}
async function sprintRow(db: PoolConnection, space: string, sprint: string) {
    const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT id,status FROM agile_sprints WHERE id=? AND workspace_id=? FOR UPDATE",
        [sprint, space],
    );
    if (!rows.length) throw new HttpError(404, "Sprint not found");
    return rows[0];
}

async function plan(space: string, user: string): Promise<AgilePlan> {
    const role = await workspaceRole(pool, space, user);
    const [sprints] = await pool.execute<RowDataPacket[]>(
        `SELECT id,name,goal,status,DATE_FORMAT(start_date,'%Y-%m-%d') startDate,DATE_FORMAT(end_date,'%Y-%m-%d') endDate,
                DATE_FORMAT(started_at,'%Y-%m-%d %H:%i:%s') startedAt,DATE_FORMAT(closed_at,'%Y-%m-%d %H:%i:%s') closedAt
         FROM agile_sprints WHERE workspace_id=? ORDER BY FIELD(status,'active','planned','closed'),start_date DESC,created_at DESC`,
        [space],
    );
    const [memberships] = await pool.execute<RowDataPacket[]>(
        `SELECT m.sprint_id AS sprintId,m.ticket_id AS ticketId,m.final_completed AS finalCompleted,m.final_estimate_minutes AS finalEstimateMinutes
         FROM agile_sprint_tickets m JOIN agile_sprints s ON s.id=m.sprint_id
                                     JOIN tickets t ON t.id=m.ticket_id AND t.deleted_at IS NULL AND t.workspace_id=s.workspace_id
         WHERE s.workspace_id=? AND can_view_ticket(t.id,?)=1`,
        [space, user],
    );
    return {
        sprints: sprints as AgilePlan["sprints"],
        tickets: await listTickets(user, space),
        memberships: memberships.map((m) => ({
            sprintId: m.sprintId,
            ticketId: m.ticketId,
            finalCompleted: m.finalCompleted === null ? null : Boolean(m.finalCompleted),
            finalEstimateMinutes:
                m.finalEstimateMinutes === null ? null : Number(m.finalEstimateMinutes),
        })),
        canManage: role === "owner" || role === "admin",
    };
}
agileRoutes.get("/spaces/:space", async (req, res) => {
    res.json({ data: await plan(uuid(req.params.space, "space ID"), res.locals.userId) });
});
agileRoutes.post("/spaces/:space/sprints", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        user = res.locals.userId,
        input = sprintInput(req.body);
    await inTransaction(async (db) => {
        await lockSpace(db, space, user, true);
        await db.execute(
            "INSERT INTO agile_sprints(id,workspace_id,name,goal,start_date,end_date) VALUES (?,?,?,?,?,?)",
            [randomUUID(), space, input.name, input.goal, input.startDate, input.endDate],
        );
    });
    res.status(201).json({ data: await plan(space, user) });
});
agileRoutes.patch("/spaces/:space/sprints/:sprint", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        sprint = uuid(req.params.sprint, "sprint ID"),
        user = res.locals.userId;
    const b = record(req.body),
        action = b.action;
    await inTransaction(async (db) => {
        await lockSpace(db, space, user, true);
        const row = await sprintRow(db, space, sprint);
        if (row.status === "closed") throw new HttpError(409, "Closed sprints cannot be changed");
        if (action === "start") {
            if (row.status !== "planned") throw new HttpError(409, "Sprint already started");
            const [active] = await db.execute<RowDataPacket[]>(
                "SELECT id FROM agile_sprints WHERE workspace_id=? AND status='active'",
                [space],
            );
            if (active.length) throw new HttpError(409, "Complete the active sprint first");
            await db.execute(
                "UPDATE agile_sprints SET status='active',started_at=NOW(3) WHERE id=?",
                [sprint],
            );
            await db.execute(
                "INSERT INTO sprint_tracking(sprint_id,tracked_from) VALUES (?,CURRENT_DATE)",
                [sprint],
            );
            await db.execute(
                `INSERT INTO sprint_tracking_events(sprint_id,ticket_id,event_date,baseline,included,status,estimate_minutes)
                SELECT m.sprint_id,t.id,CURRENT_DATE,TRUE,TRUE,t.status,t.estimate_minutes FROM agile_sprint_tickets m
                JOIN tickets t ON t.id=m.ticket_id AND t.deleted_at IS NULL WHERE m.sprint_id=? AND m.closed_at IS NULL`,
                [sprint],
            );
        } else if (action === "complete") {
            if (row.status !== "active")
                throw new HttpError(409, "Only an active sprint can be completed");
            // Freeze completion and effort at close; incomplete tickets automatically rejoin backlog.
            await db.execute(
                `UPDATE agile_sprint_tickets m JOIN tickets t ON t.id=m.ticket_id
                    SET m.closed_at=NOW(3),m.final_completed=(t.status='completed'),m.final_estimate_minutes=t.estimate_minutes
                 WHERE m.sprint_id=? AND m.closed_at IS NULL`,
                [sprint],
            );
            await db.execute(
                "UPDATE agile_sprints SET status='closed',closed_at=NOW(3) WHERE id=?",
                [sprint],
            );
        } else if (action === "edit") {
            const input = sprintInput(b);
            await db.execute(
                "UPDATE agile_sprints SET name=?,goal=?,start_date=?,end_date=? WHERE id=?",
                [input.name, input.goal, input.startDate, input.endDate, sprint],
            );
        } else {
            throw new HttpError(400, "Invalid sprint action");
        }
    });
    res.json({ data: await plan(space, user) });
});
agileRoutes.delete("/spaces/:space/sprints/:sprint", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        sprint = uuid(req.params.sprint, "sprint ID"),
        user = res.locals.userId;
    await inTransaction(async (db) => {
        await lockSpace(db, space, user, true);
        const row = await sprintRow(db, space, sprint);
        if (row.status !== "planned")
            throw new HttpError(409, "Only planned sprints can be deleted");
        await db.execute("DELETE FROM agile_sprints WHERE id=?", [sprint]);
    });
    res.json({ data: await plan(space, user) });
});
agileRoutes.put("/spaces/:space/tickets/:ticket/sprint", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        id = uuid(req.params.ticket, "ticket ID"),
        user = res.locals.userId;
    const target = record(req.body).sprintId,
        sprint = target === null ? null : uuid(target, "sprint ID");
    await inTransaction(async (db) => {
        await lockSpace(db, space, user);
        const ticket = await lockTicket(db, id, user);
        if (ticket.workspaceId !== space)
            throw new HttpError(404, "Ticket not found in this space");
        if (!ticket.canEdit) throw new HttpError(403, "Ticket edit permission required");
        if (sprint !== null) {
            const row = await sprintRow(db, space, sprint);
            if (row.status === "closed")
                throw new HttpError(409, "Cannot add tickets to a closed sprint");
        }
        await db.execute("DELETE FROM agile_sprint_tickets WHERE active_ticket=?", [id]);
        if (sprint !== null)
            await db.execute("INSERT INTO agile_sprint_tickets(sprint_id,ticket_id) VALUES (?,?)", [
                sprint,
                id,
            ]);
    });
    res.json({ data: await plan(space, user) });
});

async function execution(id: string, user: string): Promise<TicketExecution> {
    await getTicket(user, id);
    const [checklist] = await pool.execute<RowDataPacket[]>(
        "SELECT id,title,is_done AS done FROM agile_checklist_items WHERE ticket_id=? ORDER BY created_at,id",
        [id],
    );
    const [logs] = await pool.execute<RowDataPacket[]>(
        `SELECT l.id,l.user_id userId,u.full_name name,DATE_FORMAT(l.work_date,'%Y-%m-%d') date,l.minutes,l.note
         FROM agile_worklogs l JOIN users u ON u.id=l.user_id WHERE l.ticket_id=? ORDER BY l.work_date DESC,l.created_at DESC,l.id`,
        [id],
    );
    const [blockers] = await pool.execute<RowDataPacket[]>(
        `SELECT t.id,t.title,t.status FROM agile_dependencies d JOIN tickets t ON t.id=d.blocker_id
        WHERE d.ticket_id=? AND t.deleted_at IS NULL AND can_view_ticket(t.id,?)=1 ORDER BY t.title,t.id`,
        [id, user],
    );
    const [blocking] = await pool.execute<RowDataPacket[]>(
        `SELECT t.id,t.title,t.status FROM agile_dependencies d JOIN tickets t ON t.id=d.ticket_id
        WHERE d.blocker_id=? AND t.deleted_at IS NULL AND can_view_ticket(t.id,?)=1 ORDER BY t.title,t.id`,
        [id, user],
    );
    return {
        checklist: checklist.map((r) => ({ id: r.id, title: r.title, done: Boolean(r.done) })),
        worklogs: logs.map((r) => ({
            id: r.id,
            userId: r.userId,
            name: r.name,
            date: r.date,
            minutes: Number(r.minutes),
            note: r.note,
        })),
        blockers: blockers.map((r) => ({ id: r.id, title: r.title, status: apiStatus(r.status) })),
        blocking: blocking.map((r) => ({ id: r.id, title: r.title, status: apiStatus(r.status) })),
    };
}
agileRoutes.get("/tickets/:id", async (req, res) => {
    res.json({ data: await execution(uuid(req.params.id, "ticket ID"), res.locals.userId) });
});
agileRoutes.post("/tickets/:id/checklist", async (req, res) => {
    const id = uuid(req.params.id, "ticket ID"),
        user = res.locals.userId,
        title = text(record(req.body).title, "checklist item", 500);
    await inTransaction(async (db) => {
        const ticket = await lockTicket(db, id, user);
        if (!ticket.canEdit) throw new HttpError(403, "Ticket edit permission required");
        const [[row]] = await db.execute<RowDataPacket[]>(
            "SELECT COUNT(*) cnt FROM agile_checklist_items WHERE ticket_id=?",
            [id],
        );
        if (Number(row.cnt) >= 100) throw new HttpError(400, "Maximum 100 checklist items");
        await db.execute("INSERT INTO agile_checklist_items(id,ticket_id,title) VALUES (?,?,?)", [
            randomUUID(),
            id,
            title,
        ]);
    });
    res.status(201).json({ data: await execution(id, user) });
});
agileRoutes.patch("/tickets/:id/checklist/:item", async (req, res) => {
    const id = uuid(req.params.id, "ticket ID"),
        item = uuid(req.params.item, "checklist ID"),
        user = res.locals.userId,
        b = record(req.body);
    const changeTitle = "title" in b,
        changeDone = "done" in b;
    if (
        (!changeTitle && !changeDone) ||
        Object.keys(b).some((key) => key !== "title" && key !== "done") ||
        (changeDone && typeof b.done !== "boolean")
    )
        throw new HttpError(400, "Invalid checklist change");
    await inTransaction(async (db) => {
        const ticket = await lockTicket(db, id, user);
        if (changeTitle ? !ticket.canEdit : !ticket.canMove)
            throw new HttpError(403, "Checklist write permission required");
        const [rows] = await db.execute<RowDataPacket[]>(
            "SELECT id,title,is_done FROM agile_checklist_items WHERE id=? AND ticket_id=?",
            [item, id],
        );
        if (!rows.length) throw new HttpError(404, "Checklist item not found");
        await db.execute(
            "UPDATE agile_checklist_items SET title=?,is_done=? WHERE id=? AND ticket_id=?",
            [
                changeTitle ? text(b.title, "checklist item", 500) : rows[0].title,
                changeDone ? b.done : rows[0].is_done,
                item,
                id,
            ],
        );
    });
    res.json({ data: await execution(id, user) });
});
agileRoutes.delete("/tickets/:id/checklist/:item", async (req, res) => {
    const id = uuid(req.params.id, "ticket ID"),
        item = uuid(req.params.item, "checklist ID"),
        user = res.locals.userId;
    await inTransaction(async (db) => {
        if (!(await lockTicket(db, id, user)).canEdit)
            throw new HttpError(403, "Ticket edit permission required");
        const [result] = await db.execute<ResultSetHeader>(
            "DELETE FROM agile_checklist_items WHERE id=? AND ticket_id=?",
            [item, id],
        );
        if (!result.affectedRows) throw new HttpError(404, "Checklist item not found");
    });
    res.json({ data: await execution(id, user) });
});
agileRoutes.post("/tickets/:id/worklogs", async (req, res) => {
    const id = uuid(req.params.id, "ticket ID"),
        user = res.locals.userId,
        b = record(req.body),
        date = day(b.date, "work date"),
        minutes = b.minutes,
        note = text(b.note ?? "", "work note", 1000, true);
    if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440)
        throw new HttpError(400, "Log 1–1440 minutes");
    await inTransaction(async (db) => {
        if (!(await lockTicket(db, id, user)).canMove)
            throw new HttpError(403, "Ticket work permission required");
        const [[today]] = await db.query<RowDataPacket[]>(
            "SELECT DATE_FORMAT(CURDATE(),'%Y-%m-%d') today",
        );
        if (date > today.today) throw new HttpError(400, "Work date cannot be in the future");
        const [[row]] = await db.execute<RowDataPacket[]>(
            "SELECT COUNT(*) cnt FROM agile_worklogs WHERE ticket_id=? AND user_id=?",
            [id, user],
        );
        if (Number(row.cnt) >= 2000) throw new HttpError(400, "Worklog limit reached");
        await db.execute(
            "INSERT INTO agile_worklogs(id,ticket_id,user_id,work_date,minutes,note) VALUES (?,?,?,?,?,?)",
            [randomUUID(), id, user, date, minutes, note],
        );
    });
    res.status(201).json({ data: await execution(id, user) });
});
agileRoutes.delete("/tickets/:id/worklogs/:log", async (req, res) => {
    const id = uuid(req.params.id, "ticket ID"),
        log = uuid(req.params.log, "worklog ID"),
        user = res.locals.userId;
    await inTransaction(async (db) => {
        if (!(await lockTicket(db, id, user)).canMove)
            throw new HttpError(403, "Ticket work permission required");
        const [result] = await db.execute<ResultSetHeader>(
            "DELETE FROM agile_worklogs WHERE id=? AND ticket_id=? AND user_id=?",
            [log, id, user],
        );
        if (!result.affectedRows) throw new HttpError(404, "Own worklog not found");
    });
    res.json({ data: await execution(id, user) });
});
agileRoutes.post("/tickets/:id/dependencies", async (req, res) => {
    const id = uuid(req.params.id, "ticket ID"),
        blocker = uuid(record(req.body).blockerId, "blocker ID"),
        user = res.locals.userId;
    if (id === blocker) throw new HttpError(400, "A ticket cannot depend on itself");
    const first = await getTicket(user, id);
    await inTransaction(async (db) => {
        await lockSpace(db, first.workspaceId, user);
        const ticket = await lockTicket(db, id, user);
        const other = await getTicket(user, blocker, db);
        if (!ticket.canEdit) throw new HttpError(403, "Ticket edit permission required");
        if (other.workspaceId !== ticket.workspaceId)
            throw new HttpError(400, "Dependencies must belong to the same space");
        const [rows] = await db.execute<RowDataPacket[]>(
            `SELECT d.ticket_id,d.blocker_id FROM agile_dependencies d JOIN tickets t ON t.id=d.ticket_id
                                                                       JOIN tickets b ON b.id=d.blocker_id WHERE t.workspace_id=? AND t.deleted_at IS NULL AND b.deleted_at IS NULL`,
            [ticket.workspaceId],
        );
        const edges = new Map<string, string[]>();
        for (const row of rows)
            edges.set(row.ticket_id, [...(edges.get(row.ticket_id) ?? []), row.blocker_id]);
        const seen = new Set<string>(),
            pending = [blocker];
        while (pending.length) {
            const next = pending.pop()!;
            if (next === id) throw new HttpError(409, "This dependency would create a cycle");
            if (seen.has(next)) continue;
            seen.add(next);
            pending.push(...(edges.get(next) ?? []));
        }
        await db.execute(
            "INSERT INTO agile_dependencies(ticket_id,blocker_id) VALUES (?,?) ON DUPLICATE KEY UPDATE blocker_id=blocker_id",
            [id, blocker],
        );
    });
    res.status(201).json({ data: await execution(id, user) });
});
agileRoutes.delete("/tickets/:id/dependencies/:blocker", async (req, res) => {
    const id = uuid(req.params.id, "ticket ID"),
        blocker = uuid(req.params.blocker, "blocker ID"),
        user = res.locals.userId;
    const first = await getTicket(user, id);
    await inTransaction(async (db) => {
        await lockSpace(db, first.workspaceId, user);
        const ticket = await lockTicket(db, id, user);
        if (!ticket.canEdit) throw new HttpError(403, "Ticket edit permission required");
        const [result] = await db.execute<ResultSetHeader>(
            "DELETE FROM agile_dependencies WHERE ticket_id=? AND blocker_id=?",
            [id, blocker],
        );
        if (!result.affectedRows) throw new HttpError(404, "Dependency not found");
    });
    res.json({ data: await execution(id, user) });
});
