import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type { AutomationAction, Status } from "@ticket-management/shared";
import { apiPriority, priorities } from "../tickets/TicketLabels";

// Called inside the ticket transaction, after the user's authorized mutation.
// Never creates recursive rule events or grants edit/share access.
export async function applyWorkflowRules(
    db: PoolConnection,
    ticketId: string,
    workspaceId: string,
    actor: string,
    trigger: "created" | "status_changed",
    status: Status,
) {
    const [rules] = await db.execute<RowDataPacket[]>(
        "SELECT id,name,rule_action,condition_priority FROM workflow_rules WHERE workspace_id=? AND enabled=1 AND trigger_type=? AND (target_status IS NULL OR target_status=?) ORDER BY created_at,id FOR UPDATE",
        [workspaceId, trigger, status],
    );
    // First matching rule that can change a field wins. Subsequent rules for that field
    // are skipped, so contradictory rules cannot oscillate the value.
    if (!rules.length) return;
    const [[initial]] = await db.execute<RowDataPacket[]>(
        "SELECT priority FROM tickets WHERE id=?",
        [ticketId],
    );
    const initialPriority = apiPriority(initial.priority);
    const applied = new Set<string>();
    async function log(rule: RowDataPacket, action: string, result: string) {
        await db.execute(
            "INSERT INTO automation_executions(workspace_id,ticket_id,rule_id,rule_name,trigger_type,action_type,result) VALUES (?,?,?,?,?,?,?)",
            [workspaceId, ticketId, rule.id, rule.name, trigger, action, result],
        );
    }
    for (const rule of rules) {
        const action = rule.rule_action as AutomationAction;
        if (rule.condition_priority && rule.condition_priority !== initialPriority) {
            await log(rule, action.kind, "skipped_priority");
            continue;
        }
        if (applied.has(action.kind)) {
            await log(rule, action.kind, "skipped_conflict");
            continue;
        }
        const [result] = await (action.kind === "priority"
            ? db.execute<import("mysql2/promise").ResultSetHeader>(
                  "UPDATE tickets SET priority=?,updated_by=? WHERE id=? AND priority<>?",
                  [priorities[action.priority], actor, ticketId, priorities[action.priority]],
              )
            : db.execute<import("mysql2/promise").ResultSetHeader>(
                  `UPDATE tickets SET deadline=CONCAT(DATE_ADD(GREATEST(CURRENT_DATE,COALESCE(start_date,CURRENT_DATE)),INTERVAL ? DAY),' 23:59:59.999'),updated_by=?
                 WHERE id=? AND deadline IS NULL AND status NOT IN ('done','completed')`,
                  [action.days, actor, ticketId],
              ));
        if (result.affectedRows) {
            await db.execute(
                "UPDATE workflow_rules SET run_count=run_count+1,last_run_at=NOW(3) WHERE id=?",
                [rule.id],
            );
            await db.execute(
                "INSERT INTO ticket_activity (ticket_id,actor_id,action,changes) VALUES (?,?,'automation',JSON_OBJECT('rule',?,'action',?))",
                [ticketId, actor, rule.name, action.kind],
            );
        }
        // Even if the ticket already has the target value, the oldest matching rule
        // takes precedence; an unchanged preferred priority is not overwritten.
        applied.add(action.kind);
        await log(rule, action.kind, result.affectedRows ? "applied" : "no_change");
    }
}
