import type { RowDataPacket } from "mysql2/promise";
import type { ScheduleItem } from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { currentStage, workflowFromRow } from "../spaceWorkflows/SpaceWorkflowService";
import { apiPriority, apiStatus } from "../tickets/TicketLabels";

// Both dates are inclusive in MySQL. The API exposes an exclusive event end.
// A ticket with only one date is a one-day event; undated tickets stay off the calendar.
export async function getSchedule(
    userId: string,
    from: string,
    to: string,
): Promise<ScheduleItem[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT t.id, t.title, t.status, t.priority, t.estimate_minutes, w.name AS workspace_name,
                t.workflow_stage_id,wf.definition workflow_definition,wf.revision workflow_revision,
                DATE_FORMAT(t.start_date, '%Y-%m-%d') AS start_date,
                DATE_FORMAT(t.deadline, '%Y-%m-%d') AS due
         FROM tickets t JOIN workspaces w ON w.id=t.workspace_id AND w.deleted_at IS NULL
                        LEFT JOIN space_status_workflows wf ON wf.workspace_id=t.workspace_id
         WHERE t.deleted_at IS NULL
           AND COALESCE(t.start_date, DATE(t.deadline)) <= ?
           AND COALESCE(DATE(t.deadline), t.start_date) >= ?
           AND tm_can_view_ticket(t.id, ?) = 1
         ORDER BY COALESCE(t.start_date, DATE(t.deadline)), t.deadline, t.id`,
        [to, from, userId],
    );
    return rows.map((row) => {
        const { id, title, start_date, due, status, priority, estimate_minutes, workspace_name } =
            row;
        const lastDay = due ?? start_date;
        const next = new Date(lastDay + "T00:00:00Z");
        next.setUTCDate(next.getUTCDate() + 1);
        return {
            id,
            title,
            start: start_date ?? due,
            end: next.toISOString().split("T")[0],
            extendedProps: {
                status: apiStatus(status),
                ...(row.workflow_revision
                    ? {
                          workflowStage: currentStage(
                              workflowFromRow(row),
                              row.workflow_stage_id,
                              apiStatus(status),
                          ),
                      }
                    : {}),
                priority: apiPriority(priority),
                workspaceName: workspace_name,
                startDate: start_date,
                dueDate: due,
                estimate: estimate_minutes === null ? null : estimate_minutes / 60,
            },
        };
    });
}
