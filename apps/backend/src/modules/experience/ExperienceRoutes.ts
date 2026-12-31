import { recordAudit } from "../production/AuditService";
import { Router } from "express";
import type { RowDataPacket } from "mysql2/promise";
import {
    calendarDay,
    calendarIndex,
    defaultDashboardLayout,
    plannedMinutes,
    validDashboardLayout,
    type SearchHit,
    type WorkloadData,
    type WorkloadRow,
    type WorkloadTicket,
} from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { day, HttpError, uuid } from "../../http";
import { workspaceRole } from "../tickets/WorkspaceAccess";
import { inTransaction } from "../tickets/TicketService";
import { apiStatus } from "../tickets/TicketLabels";

export const experienceRoutes = Router();

experienceRoutes.get("/dashboard", async (_req, res) => {
    const [rows] = await pool.execute<RowDataPacket[]>(
        "SELECT layout FROM dashboard_preferences WHERE user_id=?",
        [res.locals.userId],
    );
    const layout: unknown = rows[0]?.layout;
    res.json({ data: validDashboardLayout(layout) ? layout : defaultDashboardLayout() });
});
experienceRoutes.put("/dashboard", async (req, res) => {
    if (!validDashboardLayout(req.body)) throw new HttpError(400, "Invalid dashboard layout");
    const layout = { order: req.body.order, hidden: req.body.hidden };
    await pool.execute(
        "INSERT INTO dashboard_preferences (user_id,layout) VALUES (?,?) ON DUPLICATE KEY UPDATE layout=?",
        [res.locals.userId, JSON.stringify(layout), JSON.stringify(layout)],
    );
    res.json({ data: layout });
});

experienceRoutes.get("/search", async (req, res) => {
    if (typeof req.query.q !== "string" || [...req.query.q.trim()].length > 120)
        throw new HttpError(400, "Search must contain 1 to 120 characters");
    const q = req.query.q.trim();
    if (!q) throw new HttpError(400, "Enter a search term");
    const escaped = q.replace(/[!%_]/g, (c) => "!" + c);
    const match = "%" + escaped + "%";
    const prefix = escaped + "%";
    const user = res.locals.userId;
    // Filter permissions in SQL before LIMIT, never send titles of hidden resources.
    const [tickets, pages, spaces] = await Promise.all([
        pool.execute<RowDataPacket[]>(
            `SELECT t.id,t.title,w.name spaceName FROM tickets t
                                                           JOIN workspaces w ON w.id=t.workspace_id AND w.deleted_at IS NULL
             WHERE t.deleted_at IS NULL AND t.title LIKE ? ESCAPE '!' AND tm_can_view_ticket(t.id,?)=1
             ORDER BY (t.title LIKE ? ESCAPE '!') DESC,t.updated_at DESC,t.id LIMIT 12`,
            [match, user, prefix],
        ),
        pool.execute<RowDataPacket[]>(
            `SELECT p.id,p.title,w.name spaceName FROM pages p
                                                           JOIN workspaces w ON w.id=p.workspace_id AND w.deleted_at IS NULL
             WHERE p.deleted_at IS NULL AND p.is_archived=0 AND p.title LIKE ? ESCAPE '!' AND tm_can_view_page(p.id,?)=1
             ORDER BY (p.title LIKE ? ESCAPE '!') DESC,p.updated_at DESC,p.id LIMIT 12`,
            [match, user, prefix],
        ),
        pool.execute<RowDataPacket[]>(
            `SELECT w.id,w.name title,m.role spaceName FROM workspaces w JOIN workspace_members m
                                                                              ON m.workspace_id=w.id AND m.user_id=? AND m.deleted_at IS NULL
             WHERE w.deleted_at IS NULL AND w.name LIKE ? ESCAPE '!' AND (w.organization_id IS NULL OR EXISTS (SELECT 1 FROM organization_members o WHERE o.organization_id=w.organization_id AND o.user_id=m.user_id))
             ORDER BY (w.name LIKE ? ESCAPE '!') DESC,w.name,w.id LIMIT 12`,
            [user, match, prefix],
        ),
    ]);
    const hits: SearchHit[] = [
        ...tickets[0].map((r) => ({
            kind: "ticket" as const,
            id: r.id,
            title: r.title,
            spaceName: r.spaceName,
        })),
        ...pages[0].map((r) => ({
            kind: "page" as const,
            id: r.id,
            title: r.title,
            spaceName: r.spaceName,
        })),
        ...spaces[0].map((r) => ({
            kind: "space" as const,
            id: r.id,
            title: r.title,
            spaceName: r.spaceName,
        })),
    ];
    res.json({ data: hits });
});

experienceRoutes.get("/workload/:space", async (req, res) => {
    const space = uuid(req.params.space, "space ID");
    const start = day(req.query.start, "start");
    const first = calendarIndex(start);
    // Bounded date window; support navigation without ISO overflow.
    if (start > "9999-12-25") throw new HttpError(400, "Date is out of range");
    const dates = Array.from({ length: 7 }, (_, i) => calendarDay(first + i));
    const user = res.locals.userId;
    const data = await inTransaction(async (db) => {
        const role = await workspaceRole(db, space, user);
        const [members] = await db.execute<RowDataPacket[]>(
            `SELECT u.id,u.full_name fullName,u.avatar_url avatarUrl,COALESCE(c.daily_minutes,480) capacity
             FROM workspace_members m JOIN users u ON u.id=m.user_id AND u.deleted_at IS NULL AND u.is_active=1
                                      LEFT JOIN workspace_capacity c ON c.workspace_id=m.workspace_id AND c.user_id=m.user_id
             WHERE m.workspace_id=? AND m.deleted_at IS NULL ORDER BY u.full_name,u.id`,
            [space],
        );
        const [tickets] = await db.execute<RowDataPacket[]>(
            `SELECT t.id,t.title,t.status,t.estimate_minutes,
                    DATE_FORMAT(t.start_date,'%Y-%m-%d') startDate,DATE_FORMAT(t.deadline,'%Y-%m-%d') endDate,
                    (SELECT JSON_ARRAYAGG(a.user_id) FROM ticket_assignees a WHERE a.ticket_id=t.id AND a.deleted_at IS NULL) assignees
             FROM tickets t WHERE t.workspace_id=? AND t.deleted_at IS NULL AND t.status<>'completed' AND tm_can_view_ticket(t.id,?)=1
             ORDER BY t.deadline IS NULL,t.deadline,t.id`,
            [space, user],
        );
        const rows: WorkloadRow[] = members.map((m) => ({
            member: { id: m.id, fullName: m.fullName, avatarUrl: m.avatarUrl },
            dailyCapacity: Number(m.capacity),
            days: Array(7).fill(0),
            tickets: [],
        }));
        const byMember = new Map(rows.map((r) => [r.member!.id, r]));
        const unassigned: WorkloadRow = {
            member: null,
            dailyCapacity: 0,
            days: Array(7).fill(0),
            tickets: [],
        };
        const result: WorkloadData = {
            start,
            dates,
            canManage: role === "owner" || role === "admin",
            rows,
            unassigned,
            totals: {
                plannedTickets: 0,
                unplannedTickets: 0,
                unassignedTickets: 0,
                plannedMinutes: 0,
            },
        };
        for (const t of tickets) {
            const assignees = [
                ...new Set<string>((t.assignees ?? []).filter((id: string) => byMember.has(id))),
            ];
            const targets = assignees.length
                ? assignees.map((id) => byMember.get(id)!)
                : [unassigned];
            const undated = !t.startDate && !t.endDate;
            const unestimated = t.estimate_minutes == null;
            const issue =
                undated && unestimated
                    ? "both"
                    : undated
                      ? "undated"
                      : unestimated
                        ? "unestimated"
                        : null;
            const intersects =
                !undated &&
                (t.startDate ?? t.endDate) <= dates[6] &&
                (t.endDate ?? t.startDate) >= dates[0];
            // Undated backlog appears in each week, dated items only in their intersecting week.
            if (!undated && !intersects) continue;
            if (issue) result.totals.unplannedTickets++;
            else result.totals.plannedTickets++;
            if (!assignees.length) result.totals.unassignedTickets++;
            const allocation = dates.map((d) =>
                issue
                    ? 0
                    : plannedMinutes(
                          t.startDate,
                          t.endDate,
                          Number(t.estimate_minutes),
                          targets.length,
                          d,
                      ),
            );
            const effort = allocation.reduce((a, b) => a + b, 0);
            result.totals.plannedMinutes += effort * targets.length;
            for (const row of targets) {
                allocation.forEach((minutes, i) => (row.days[i] += minutes));
                const ticket: WorkloadTicket = {
                    id: t.id,
                    title: t.title,
                    status: apiStatus(t.status),
                    startDate: t.startDate,
                    endDate: t.endDate,
                    estimateMinutes: unestimated ? null : Number(t.estimate_minutes),
                    minutes: effort,
                    issue,
                };
                row.tickets.push(ticket);
            }
        }
        return result;
    });
    res.json({ data });
});

experienceRoutes.put("/workload/:space/capacity/:member", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        member = uuid(req.params.member, "member ID");
    const minutes: unknown = req.body?.dailyMinutes;
    if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 0 || minutes > 1440)
        throw new HttpError(400, "Capacity must be between 0 and 1440 minutes per weekday");
    await inTransaction(async (db) => {
        // Serialize with workspace member management to prevent editing a removed member.
        await db.execute("SELECT id FROM workspaces WHERE id=? AND deleted_at IS NULL FOR UPDATE", [
            space,
        ]);
        const role = await workspaceRole(db, space, res.locals.userId);
        if (role !== "owner" && role !== "admin")
            throw new HttpError(403, "Space management permission required");
        const [members] = await db.execute<RowDataPacket[]>(
            `SELECT m.user_id FROM workspace_members m JOIN users u ON u.id=m.user_id
             WHERE m.workspace_id=? AND m.user_id=? AND m.deleted_at IS NULL AND u.deleted_at IS NULL AND u.is_active=1`,
            [space, member],
        );
        if (!members.length) throw new HttpError(404, "Active member not found");
        await db.execute(
            "INSERT INTO workspace_capacity (workspace_id,user_id,daily_minutes) VALUES (?,?,?) ON DUPLICATE KEY UPDATE daily_minutes=?",
            [space, member, minutes, minutes],
        );
        await recordAudit(db, space, res.locals.userId, "capacity_changed", member, {
            dailyMinutes: minutes,
        });
        await db.execute(
            "INSERT INTO realtime_space_versions (workspace_id,revision) VALUES (?,1) ON DUPLICATE KEY UPDATE revision=revision+1",
            [space],
        );
    });
    res.json({ data: { dailyMinutes: minutes } });
});
