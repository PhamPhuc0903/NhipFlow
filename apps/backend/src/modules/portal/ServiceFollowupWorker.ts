import type { RowDataPacket } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { inTransaction } from "../tickets/TicketService";
import { lockWorkspace } from "../spaceWorkflows/SpaceWorkflowService";
import { activeRole } from "../integrations/IntegrationAccess";
import { databaseNow, notifyRequest } from "../requests/RequestGovernanceService";

export async function runServiceFollowupBatch(limit = 50) {
    const [candidates] = await pool.execute<RowDataPacket[]>(
        `SELECT sf.request_id,sf.kind,r.ticket_id,t.workspace_id FROM service_followups sf
        JOIN request_submissions r ON r.id=sf.request_id JOIN tickets t ON t.id=r.ticket_id
        JOIN workspaces w ON w.id=t.workspace_id AND w.deleted_at IS NULL
        WHERE sf.state='pending' AND sf.due_ms<=UNIX_TIMESTAMP(NOW(3))*1000
        ORDER BY sf.due_ms,sf.request_id,sf.kind LIMIT ?`,
        [Math.max(1, Math.min(100, Math.floor(limit)))],
    );
    let processed = 0;
    for (const c of candidates) {
        try {
            if (
                await inTransaction(async (db) => {
                    await lockWorkspace(db, c.workspace_id);
                    const [[ticket]] = await db.execute<RowDataPacket[]>(
                        "SELECT status,deleted_at FROM tickets WHERE id=? FOR UPDATE",
                        [c.ticket_id],
                    );
                    const [[g]] = await db.execute<RowDataPacket[]>(
                        "SELECT approval_state,response_finished_ms,resolution_finished_ms FROM request_governance WHERE request_id=? FOR UPDATE",
                        [c.request_id],
                    );
                    const [[item]] = await db.execute<RowDataPacket[]>(
                        "SELECT * FROM service_followups WHERE request_id=? AND kind=? FOR UPDATE",
                        [c.request_id, c.kind],
                    );
                    if (
                        !item ||
                        item.state !== "pending" ||
                        Number(item.due_ms) > (await databaseNow(db))
                    )
                        return false;
                    const role = await activeRole(db, c.workspace_id, item.target_user_id, true);
                    const [[access]] = await db.execute<RowDataPacket[]>(
                        "SELECT tm_can_view_ticket(?,?) allowed",
                        [c.ticket_id, item.target_user_id],
                    );
                    const allowed =
                        ticket &&
                        !ticket.deleted_at &&
                        ticket.status !== "completed" &&
                        g &&
                        g.approval_state !== "rejected" &&
                        g[item.kind + "_finished_ms"] == null &&
                        role &&
                        role !== "viewer" &&
                        Boolean(access.allowed);
                    if (allowed)
                        await notifyRequest(
                            db,
                            c.ticket_id,
                            c.workspace_id,
                            item.target_user_id,
                            `Second-level escalation: request ${item.kind} SLA is still overdue. Review the request queue.`,
                            "service-followup-" + item.kind,
                        );
                    await db.execute(
                        "UPDATE service_followups SET state=?,processed_at=NOW(3) WHERE request_id=? AND kind=?",
                        [allowed ? "notified" : "skipped", c.request_id, c.kind],
                    );
                    return true;
                }, true)
            )
                processed++;
        } catch (error) {
            console.error(
                "Service follow-up scan failed; will retry",
                c.request_id,
                error instanceof Error ? error.name : "UnknownError",
            );
        }
    }
    return processed;
}
