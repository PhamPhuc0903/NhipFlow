import { Router } from "express";
import type { RowDataPacket } from "mysql2/promise";
import {
    calendarDay,
    calendarIndex,
    STATUSES,
    type SprintAnalytics,
    type SprintDay,
    type Status,
} from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { HttpError, uuid } from "../../http";
import { workspaceRole } from "../tickets/WorkspaceAccess";
import { apiStatus } from "../tickets/TicketLabels";

export const analyticsRoutes = Router();
type State = { included: boolean; status: Status; minutes: number };
analyticsRoutes.get("/:space/:sprint", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        sprint = uuid(req.params.sprint, "sprint ID"),
        user = res.locals.userId;
    await workspaceRole(pool, space, user);
    const [sprints] = await pool.execute<RowDataPacket[]>(
        `SELECT s.id,s.status,DATE_FORMAT(s.end_date,'%Y-%m-%d') endDate,
                DATE_FORMAT(s.closed_at,'%Y-%m-%d') closedDate,DATE_FORMAT(st.tracked_from,'%Y-%m-%d') trackedFrom,
                DATE_FORMAT(CURRENT_DATE,'%Y-%m-%d') today FROM agile_sprints s LEFT JOIN sprint_tracking st ON st.sprint_id=s.id
         WHERE s.id=? AND s.workspace_id=?`,
        [sprint, space],
    );
    if (!sprints.length) throw new HttpError(404, "Sprint not found");
    const row = sprints[0];
    // Frozen close counts are subject to current ticket visibility, not Space membership alone.
    const [velocityRows] = await pool.execute<RowDataPacket[]>(
        `SELECT s.id,s.name,DATE_FORMAT(s.end_date,'%Y-%m-%d') endDate,
                COUNT(t.id) committed,COALESCE(SUM(IF(t.id IS NOT NULL AND m.final_completed=1,1,0)),0) completed,
                COALESCE(SUM(IF(t.id IS NOT NULL,m.final_estimate_minutes,0)),0) committedMinutes,
                COALESCE(SUM(IF(t.id IS NOT NULL AND m.final_completed=1,m.final_estimate_minutes,0)),0) completedMinutes
         FROM agile_sprints s LEFT JOIN agile_sprint_tickets m ON m.sprint_id=s.id
                              LEFT JOIN tickets t ON t.id=m.ticket_id AND t.deleted_at IS NULL AND tm_can_view_ticket(t.id,?)=1
         WHERE s.workspace_id=? AND s.status='closed' GROUP BY s.id,s.name,s.end_date,s.closed_at ORDER BY s.closed_at DESC,s.id LIMIT 12`,
        [user, space],
    );
    const velocity = velocityRows.reverse().map((r) => ({
        id: r.id,
        name: r.name,
        endDate: r.endDate,
        committed: Number(r.committed),
        completed: Number(r.completed),
        committedMinutes: Number(r.committedMinutes),
        completedMinutes: Number(r.completedMinutes),
    }));
    const data: SprintAnalytics = {
        trackedFrom: row.trackedFrom ?? null,
        today: row.today,
        baseline: 0,
        truncated: false,
        days: [],
        velocity,
    };
    if (row.trackedFrom) {
        const [events] = await pool.execute<RowDataPacket[]>(
            `SELECT e.ticket_id,DATE_FORMAT(e.event_date,'%Y-%m-%d') day,
                    e.baseline,e.included,e.status,e.estimate_minutes FROM sprint_tracking_events e
                                                                               JOIN tickets t ON t.id=e.ticket_id AND t.deleted_at IS NULL AND t.workspace_id=?
             WHERE e.sprint_id=? AND tm_can_view_ticket(t.id,?)=1 ORDER BY e.event_date,e.id`,
            [space, sprint, user],
        );
        const baseline = events.filter(
            (e) => e.baseline && e.included && e.status !== "completed",
        ).length;
        data.baseline = baseline;
        const first = calendarIndex(row.trackedFrom),
            last = calendarIndex(row.closedDate ?? row.today);
        const end = calendarIndex(row.endDate);
        const visibleStart = Math.max(first, last - 119);
        data.truncated = visibleStart > first;
        const state = new Map<string, State>();
        let cursor = 0;
        for (let index = visibleStart; index <= last; index++) {
            const date = calendarDay(index);
            while (cursor < events.length && events[cursor].day <= date) {
                const e = events[cursor++];
                state.set(e.ticket_id, {
                    included: Boolean(e.included),
                    status: apiStatus(e.status),
                    minutes: Number(e.estimate_minutes ?? 0),
                });
            }
            const statuses = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<
                Status,
                number
            >;
            let total = 0,
                remaining = 0,
                remainingMinutes = 0;
            for (const t of state.values())
                if (t.included) {
                    total++;
                    statuses[t.status]++;
                    if (t.status !== "completed") {
                        remaining++;
                        remainingMinutes += t.minutes;
                    }
                }
            const ideal =
                end > first ? Math.max(0, (baseline * (end - index)) / (end - first)) : null;
            const day: SprintDay = { date, total, remaining, remainingMinutes, statuses, ideal };
            data.days.push(day);
        }
    }
    res.json({ data });
});
