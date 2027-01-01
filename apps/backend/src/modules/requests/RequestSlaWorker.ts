import type { RowDataPacket } from "mysql2/promise";
import type { RequestGovernancePolicy } from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { inTransaction } from "../tickets/TicketService";
import { lockWorkspace } from "../spaceWorkflows/SpaceWorkflowService";
import { runServiceFollowupBatch } from "../portal/ServiceFollowupWorker";
import { databaseNow, notifyRequest } from "./RequestGovernanceService";

const kinds = ["response", "resolution"] as const;
const eligible = (kind: (typeof kinds)[number]) => `(g.${kind}_finished_ms IS NULL AND
    ((g.${kind}_warned=0 AND g.${kind}_warn_ms<=UNIX_TIMESTAMP(NOW(3))*1000)
    OR (g.${kind}_breached=0 AND g.${kind}_due_ms<UNIX_TIMESTAMP(NOW(3))*1000)))`;

export async function runRequestSlaBatch(limit = 50) {
    const [candidates] = await pool.execute<RowDataPacket[]>(
        `SELECT r.id,r.ticket_id,t.workspace_id FROM request_governance g
                                                         JOIN request_submissions r ON r.id=g.request_id JOIN tickets t ON t.id=r.ticket_id
                                                         JOIN workspaces w ON w.id=t.workspace_id
         WHERE t.deleted_at IS NULL AND w.deleted_at IS NULL AND g.approval_state<>'rejected'
           AND (${kinds.map(eligible).join(" OR ")}) ORDER BY r.id LIMIT ?`,
        [Math.max(1, Math.min(100, Math.floor(limit)))],
    );
    let processed = 0;
    for (const candidate of candidates) {
        try {
            const changed = await inTransaction(async (db) => {
                await lockWorkspace(db, candidate.workspace_id);
                const [[ticket]] = await db.execute<RowDataPacket[]>(
                    "SELECT id FROM tickets WHERE id=? AND deleted_at IS NULL FOR UPDATE",
                    [candidate.ticket_id],
                );
                if (!ticket) return false;
                const [[r]] = await db.execute<RowDataPacket[]>(
                    `SELECT r.reviewer_id,r.requester_id,g.* FROM request_submissions r
                                                                      JOIN request_governance g ON g.request_id=r.id WHERE r.id=? FOR UPDATE`,
                    [candidate.id],
                );
                if (!r || r.approval_state === "rejected") return false;
                const now = await databaseNow(db);
                const escalation = (r.policy as RequestGovernancePolicy).sla?.escalationUserId;
                let changed = false;
                for (const kind of kinds) {
                    if (r[kind + "_finished_ms"] !== null || r[kind + "_due_ms"] === null) continue;
                    const breach = now > Number(r[kind + "_due_ms"]) && !r[kind + "_breached"];
                    const warning =
                        now >= Number(r[kind + "_warn_ms"]) &&
                        !r[kind + "_warned"] &&
                        !r[kind + "_breached"];
                    if (!breach && !warning) continue;
                    const recipients = new Set<string>([r.reviewer_id]);
                    const [assigned] = await db.execute<RowDataPacket[]>(
                        "SELECT user_id FROM ticket_assignees WHERE ticket_id=? AND deleted_at IS NULL",
                        [candidate.ticket_id],
                    );
                    for (const a of assigned) recipients.add(a.user_id);
                    if (r.current_approver_id) recipients.add(r.current_approver_id);
                    if (breach) {
                        recipients.add(r.requester_id);
                        if (escalation) recipients.add(escalation);
                    }
                    for (const recipient of recipients)
                        await notifyRequest(
                            db,
                            candidate.ticket_id,
                            candidate.workspace_id,
                            recipient,
                            breach
                                ? `Request ${kind} SLA overdue. Please check the request queue.`
                                : `Request ${kind} SLA is approaching its deadline.`,
                            `sla-${kind}-${breach ? "breach" : "warning"}`,
                        );
                    // On recovery after the due date, skip the obsolete warning and send the breach only.
                    await db.execute(
                        `UPDATE request_governance SET ${kind}_warned=TRUE,${kind}_breached=IF(?,TRUE,${kind}_breached) WHERE request_id=?`,
                        [breach, candidate.id],
                    );
                    changed = true;
                }
                return changed;
            }, true);
            if (changed) processed++;
        } catch (error) {
            console.error(
                "Request SLA scan failed; will retry",
                candidate.id,
                error instanceof Error ? error.name : "UnknownError",
            );
        }
    }
    return processed;
}
export function startRequestSlaWorker() {
    if (process.env.WORKFLOW_WORKER_ENABLED === "false") return;
    let busy = false;
    async function tick() {
        if (busy) return;
        busy = true;
        try {
            await runRequestSlaBatch();
            await runServiceFollowupBatch();
        } catch {
            console.error("Request SLA worker could not scan deadlines");
        } finally {
            busy = false;
        }
    }
    const timer = setInterval(() => void tick(), 30000);
    timer.unref();
    void tick();
}
