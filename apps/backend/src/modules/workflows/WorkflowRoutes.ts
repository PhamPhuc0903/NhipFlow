import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import type {
    AutomationRule,
    RecurringTask,
    TicketTemplate,
    WorkflowData,
    WorkflowTicketDraft,
} from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { HttpError, uuid } from "../../http";
import { inTransaction } from "../tickets/TicketService";
import { workspaceRole } from "../tickets/WorkspaceAccess";
import { draft, name, object, recurringInput, ruleInput } from "./WorkflowValidation";

export const workflowRoutes = Router();

const tables = {
    templates: "workflow_templates",
    recurring: "workflow_recurring",
    rules: "workflow_rules",
} as const;
type Kind = keyof typeof tables;

function kind(value: unknown): Kind {
    if (value === "templates" || value === "recurring" || value === "rules") return value;
    throw new HttpError(404, "Workflow endpoint not found");
}
const manager = (role: string) => role === "owner" || role === "admin";

async function today(db: PoolConnection | typeof pool) {
    const [[row]] = await db.query<RowDataPacket[]>(
        "SELECT DATE_FORMAT(CURRENT_DATE,'%Y-%m-%d') AS today",
    );
    return String(row.today);
}

async function access(
    db: PoolConnection,
    space: string,
    user: string,
    k: Kind,
    allowPauseOrDelete = false,
) {
    // Match the workspace membership mutation locking order, preventing a concurrent
    // role change from authorizing an otherwise invalid configuration change.
    const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT m.role FROM workspace_members m JOIN workspaces w ON w.id=m.workspace_id AND w.deleted_at IS NULL
                                                JOIN users u ON u.id=m.user_id AND u.is_active=1 AND u.deleted_at IS NULL
         WHERE m.workspace_id=? AND m.user_id=? AND m.deleted_at IS NULL FOR SHARE`,
        [space, user],
    );
    const role = rows[0]?.role;
    if (
        !role ||
        (k !== "recurring" && !manager(role)) ||
        (k === "recurring" && role === "viewer" && !allowPauseOrDelete)
    )
        throw new HttpError(
            403,
            k === "recurring"
                ? "Workspace write permission required"
                : "Space management permission required",
        );
}

async function validateMembers(db: PoolConnection, space: string, d: WorkflowTicketDraft) {
    if (!d.assignees.length) return;
    const [rows] = await db.query<RowDataPacket[]>(
        `SELECT m.user_id FROM workspace_members m JOIN users u ON u.id=m.user_id AND u.is_active=1 AND u.deleted_at IS NULL
         WHERE m.workspace_id=? AND m.deleted_at IS NULL AND m.user_id IN (?) FOR SHARE`,
        [space, d.assignees],
    );
    if (rows.length !== d.assignees.length)
        throw new HttpError(400, "Assignees must be active workspace members");
}

async function templates(space: string): Promise<TicketTemplate[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
        "SELECT id,name,draft FROM workflow_templates WHERE workspace_id=? ORDER BY name,id",
        [space],
    );
    return rows.map((r) => ({ id: r.id, name: r.name, draft: r.draft }));
}

workflowRoutes.get("/:space/templates", async (req, res) => {
    const space = uuid(req.params.space, "space ID");
    await workspaceRole(pool, space, res.locals.userId);
    res.json({ data: await templates(space) });
});

workflowRoutes.get("/:space", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        user = res.locals.userId;
    const role = await workspaceRole(pool, space, user);
    const [recurring] = await pool.execute<RowDataPacket[]>(
        `SELECT r.*,DATE_FORMAT(r.next_date,'%Y-%m-%d') AS next_day,
                DATE_FORMAT(r.last_run_date,'%Y-%m-%d') AS last_day,
                IF(tm_can_view_ticket(r.last_ticket_id,?)=1,r.last_ticket_id,NULL) AS visible_ticket
         FROM workflow_recurring r WHERE r.workspace_id=? AND r.user_id=? ORDER BY r.name,r.id`,
        [user, space, user],
    );
    const [rules] = manager(role)
        ? await pool.execute<RowDataPacket[]>(
              "SELECT *,DATE_FORMAT(last_run_at,'%Y-%m-%d %H:%i') AS last_run FROM workflow_rules WHERE workspace_id=? ORDER BY created_at,id",
              [space],
          )
        : [[] as RowDataPacket[], []];
    const data: WorkflowData = {
        today: await today(pool),
        templates: await templates(space),
        recurring: recurring.map((r): RecurringTask => ({
            id: r.id,
            name: r.name,
            draft: r.draft,
            cadence: r.cadence,
            nextDate: r.next_day,
            dueDays: r.due_days,
            enabled: Boolean(r.enabled),
            revision: r.revision,
            lastRunDate: r.last_day,
            lastTicketId: r.visible_ticket,
            lastError: r.last_error,
            runCount: Number(r.run_count),
        })),
        rules: rules.map((r): AutomationRule => ({
            id: r.id,
            name: r.name,
            trigger: r.trigger_type,
            targetStatus: r.target_status,
            conditionPriority: r.condition_priority,
            action: r.rule_action,
            enabled: Boolean(r.enabled),
            runCount: Number(r.run_count),
            lastRunAt: r.last_run,
        })),
    };
    res.json({ data });
});

function duplicate(err: unknown): never {
    if (err && typeof err === "object" && "code" in err && err.code === "ER_DUP_ENTRY")
        throw new HttpError(409, "A workflow with this name already exists");
    throw err;
}

function scope(k: Kind) {
    return k === "recurring" ? " AND user_id=?" : "";
}

async function lockedRow(db: PoolConnection, k: Kind, space: string, user: string, id: string) {
    const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT *,${k === "recurring" ? "DATE_FORMAT(next_date,'%Y-%m-%d') AS next_day,DATE_FORMAT(last_run_date,'%Y-%m-%d') AS last_day" : "id AS record_id"}
         FROM ${tables[k]} WHERE id=? AND workspace_id=?${scope(k)} FOR UPDATE`,
        k === "recurring" ? [id, space, user] : [id, space],
    );
    if (!rows.length) throw new HttpError(404, "Workflow not found");
    return rows[0];
}

function assertRevision(revision: unknown, row: RowDataPacket) {
    if (typeof revision !== "number" || revision !== row.revision)
        throw new HttpError(409, "Schedule changed. Refresh and try again.");
}

async function save(
    db: PoolConnection,
    k: Kind,
    space: string,
    user: string,
    id: string,
    body: unknown,
    row?: RowDataPacket,
) {
    const b = object(body);
    if (k === "templates") {
        const d = draft(space, b.draft),
            n = name(b.name);
        await validateMembers(db, space, d);
        if (row)
            await db.execute("UPDATE workflow_templates SET name=?,draft=? WHERE id=?", [
                n,
                JSON.stringify(d),
                id,
            ]);
        else
            await db.execute(
                "INSERT INTO workflow_templates(id,workspace_id,name,draft) VALUES (?,?,?,?)",
                [id, space, n, JSON.stringify(d)],
            );
    } else if (k === "recurring") {
        const v = recurringInput(space, b);
        if (row) assertRevision(b.revision, row);
        // Existing paused/overdue dates may be retained when correcting configuration,
        // but users cannot backdate a new schedule or another occurrence.
        if ((!row || row.next_day !== v.nextDate) && v.nextDate < (await today(db)))
            throw new HttpError(400, "Choose today or a future date");
        if (row?.last_day && v.nextDate <= row.last_day)
            throw new HttpError(400, "Next date must be after the last generated ticket");
        await validateMembers(db, space, v.draft);
        const anchor =
            row && row.next_day === v.nextDate && row.cadence === v.cadence
                ? row.anchor_day
                : Number(v.nextDate.slice(-2));
        const values = [v.name, JSON.stringify(v.draft), v.cadence, v.nextDate, anchor, v.dueDays];
        if (row)
            await db.execute(
                "UPDATE workflow_recurring SET name=?,draft=?,cadence=?,next_date=?,anchor_day=?,due_days=?,last_error=NULL,revision=revision+1 WHERE id=?",
                [...values, id],
            );
        else
            await db.execute(
                "INSERT INTO workflow_recurring(id,workspace_id,user_id,name,draft,cadence,next_date,anchor_day,due_days) VALUES (?,?,?,?,?,?,?,?,?)",
                [id, space, user, ...values],
            );
    } else {
        const v = ruleInput(b);
        const values = [
            v.name,
            v.trigger,
            v.targetStatus,
            v.conditionPriority ?? null,
            JSON.stringify(v.action),
        ];
        if (row)
            await db.execute(
                "UPDATE workflow_rules SET name=?,trigger_type=?,target_status=?,condition_priority=?,rule_action=? WHERE id=?",
                [...values, id],
            );
        else
            await db.execute(
                "INSERT INTO workflow_rules(id,workspace_id,name,trigger_type,target_status,condition_priority,rule_action) VALUES (?,?,?,?,?,?,?)",
                [id, space, ...values],
            );
    }
}

workflowRoutes.post("/:space/:kind", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        k = kind(req.params.kind),
        user = res.locals.userId,
        id = randomUUID();
    try {
        await inTransaction(async (db) => {
            // Serialize configuration quotas, which are checked only when adding.
            await db.execute(
                "SELECT id FROM workspaces WHERE id=? AND deleted_at IS NULL FOR UPDATE",
                [space],
            );
            await access(db, space, user, k);
            const [[count]] = await db.execute<RowDataPacket[]>(
                `SELECT COUNT(*) AS n FROM ${tables[k]} WHERE workspace_id=?${scope(k)}`,
                k === "recurring" ? [space, user] : [space],
            );
            const limit = k === "templates" ? 50 : 30;
            if (Number(count.n) >= limit)
                throw new HttpError(400, `Maximum ${limit} ${k} in this scope`);
            await save(db, k, space, user, id, req.body);
        });
    } catch (err) {
        duplicate(err);
    }
    res.status(201).json({ data: { id } });
});

workflowRoutes.patch("/:space/:kind/:id", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        k = kind(req.params.kind),
        id = uuid(req.params.id, "workflow ID"),
        user = res.locals.userId;
    try {
        await inTransaction(async (db) => {
            await access(db, space, user, k);
            const row = await lockedRow(db, k, space, user, id);
            await save(db, k, space, user, id, req.body, row);
        });
    } catch (err) {
        duplicate(err);
    }
    res.json({ success: true });
});

workflowRoutes.patch("/:space/:kind/:id/state", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        k = kind(req.params.kind),
        id = uuid(req.params.id, "workflow ID"),
        user = res.locals.userId;
    if (k === "templates") throw new HttpError(400, "Templates do not have an enabled state");
    const b = object(req.body);
    const enabled = b.enabled;
    if (typeof enabled !== "boolean") throw new HttpError(400, "Choose enabled or paused");
    await inTransaction(async (db) => {
        await access(db, space, user, k, !enabled);
        const row = await lockedRow(db, k, space, user, id);
        if (k === "recurring") {
            // Pausing is always safe, even if an occurrence was generated after
            // the UI loaded. Resuming uses optimistic concurrency.
            if (enabled) {
                assertRevision(b.revision, row);
                await validateMembers(db, space, draft(space, row.draft));
            }
            await db.execute(
                "UPDATE workflow_recurring SET enabled=?,revision=revision+1,last_error=IF(?,NULL,last_error) WHERE id=?",
                [enabled, enabled, id],
            );
        } else await db.execute("UPDATE workflow_rules SET enabled=? WHERE id=?", [enabled, id]);
    });
    res.json({ success: true });
});

workflowRoutes.delete("/:space/:kind/:id", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        k = kind(req.params.kind),
        id = uuid(req.params.id, "workflow ID"),
        user = res.locals.userId;
    await inTransaction(async (db) => {
        await access(db, space, user, k, true);
        const [result] = await db.execute<ResultSetHeader>(
            `DELETE FROM ${tables[k]} WHERE id=? AND workspace_id=?${scope(k)}`,
            k === "recurring" ? [id, space, user] : [id, space],
        );
        if (!result.affectedRows) throw new HttpError(404, "Workflow not found");
    });
    res.json({ success: true });
});
