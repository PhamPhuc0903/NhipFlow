import type { RowDataPacket } from "mysql2/promise";
import type { Cadence } from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { HttpError } from "../../http";
import { createTicketInTransaction, inTransaction } from "../tickets/TicketService";
import { draft } from "./WorkflowValidation";

const DAY_MS = 86_400_000;
const utc = (date: string) => new Date(date + "T00:00:00Z");
export function addDays(date: string, days: number) {
    return new Date(utc(date).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

// A missed recurrence generates one ticket at recovery, not an unbounded backlog.
// Daily/weekly preserve their interval, monthly preserves the original day (e.g.
// Jan 31 -> Feb 28 -> Mar 31), including leap years.
export function nextOccurrence(
    nextDate: string,
    today: string,
    cadence: Cadence,
    anchorDay: number,
) {
    if (nextDate > today) return nextDate;
    if (cadence !== "monthly") {
        const interval = cadence === "daily" ? 1 : 7;
        const missed = Math.floor(
            (utc(today).getTime() - utc(nextDate).getTime()) / DAY_MS / interval,
        );
        return addDays(nextDate, (missed + 1) * interval);
    }
    const d = utc(today);
    const candidate = (month: number) => {
        const last = new Date(Date.UTC(d.getUTCFullYear(), month + 1, 0)).getUTCDate();
        return new Date(Date.UTC(d.getUTCFullYear(), month, Math.min(anchorDay, last)))
            .toISOString()
            .slice(0, 10);
    };
    const current = candidate(d.getUTCMonth());
    return current > today ? current : candidate(d.getUTCMonth() + 1);
}

async function runSchedule(id: string) {
    return inTransaction(async (db) => {
        const [rows] = await db.execute<RowDataPacket[]>(
            `SELECT *,DATE_FORMAT(next_date,'%Y-%m-%d') AS next_day,
             DATE_FORMAT(CURRENT_DATE,'%Y-%m-%d') AS today
             FROM workflow_recurring WHERE id=? AND enabled=1 AND next_date<=CURRENT_DATE FOR UPDATE`,
            [id],
        );
        if (!rows.length) return false;
        const r = rows[0];
        await db.query("SAVEPOINT recurring_ticket");
        try {
            const t = await createTicketInTransaction(db, r.user_id, {
                ...draft(r.workspace_id, r.draft),
                workspaceId: r.workspace_id,
                status: "open",
                startDate: r.today,
                endDate: r.due_days === null ? null : addDays(r.today, r.due_days),
            });
            const next = nextOccurrence(r.next_day, r.today, r.cadence, r.anchor_day);
            await db.execute(
                `UPDATE workflow_recurring SET next_date=?,last_run_date=?,last_ticket_id=?,last_error=NULL,
                 run_count=run_count+1,revision=revision+1 WHERE id=?`,
                [next, r.today, t.id, id],
            );
            await db.execute(
                "INSERT INTO ticket_activity(ticket_id,actor_id,action,changes) VALUES (?,?,'recurring',JSON_OBJECT('schedule',?))",
                [t.id, r.user_id, r.name],
            );
            return true;
        } catch (error) {
            // Permanent validation or membership failures pause this schedule. Roll
            // back any ticket writes before marking it paused. Transient DB errors
            // roll back the whole transaction and remain retryable.
            if (!(error instanceof HttpError)) throw error;
            await db.query("ROLLBACK TO SAVEPOINT recurring_ticket");
            await db.execute(
                "UPDATE workflow_recurring SET enabled=0,last_error=?,revision=revision+1 WHERE id=?",
                [error.message.slice(0, 250), id],
            );
            return false;
        }
    });
}

export async function runRecurringBatch(limit = 20) {
    const [rows] = await pool.execute<RowDataPacket[]>(
        "SELECT id FROM workflow_recurring WHERE enabled=1 AND next_date<=CURRENT_DATE ORDER BY next_date,id LIMIT ?",
        [Math.min(100, Math.max(1, Math.floor(limit)))],
    );
    let generated = 0;
    for (const row of rows) {
        try {
            if (await runSchedule(row.id)) generated++;
        } catch (err) {
            console.error(
                "Recurring schedule failed; will retry",
                row.id,
                err instanceof Error ? err.name : "UnknownError",
            );
        }
    }
    return generated;
}

export function startRecurringWorker() {
    if (process.env.WORKFLOW_WORKER_ENABLED === "false") return;
    let busy = false;
    async function tick() {
        if (busy) return;
        busy = true;
        try {
            await runRecurringBatch();
        } catch {
            console.error("Recurring worker could not scan schedules");
        } finally {
            busy = false;
        }
    }
    const timer = setInterval(() => void tick(), 30000);
    timer.unref();
    void tick();
}
