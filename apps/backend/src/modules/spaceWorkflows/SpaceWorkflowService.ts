import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import {
    DEFAULT_SPACE_WORKFLOW,
    STATUSES,
    allowsMove,
    stageForCategory,
    type Status,
    type WorkflowStage,
    type SpaceWorkflow,
} from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { HttpError } from "../../http";
import { statuses } from "../tickets/TicketLabels";

export function validStageId(value: unknown): value is string {
    return (
        typeof value === "string" &&
        (/^(open|in_progress|done|review|completed)$/.test(value) ||
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value))
    );
}
export function workflowFromRow(row?: RowDataPacket): SpaceWorkflow {
    if (!row?.workflow_definition) return DEFAULT_SPACE_WORKFLOW;
    return { ...row.workflow_definition, revision: Number(row.workflow_revision) };
}
export async function readWorkflow(db: PoolConnection | typeof pool, space: string, lock = false) {
    const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT definition workflow_definition,revision workflow_revision FROM space_status_workflows WHERE workspace_id=?" +
            (lock ? " FOR SHARE" : ""),
        [space],
    );
    return workflowFromRow(rows[0]);
}
// Ticket moves/creation share the workspace lock; workflow publishing takes it exclusively.
// This prevents a stage from disappearing or changing policy during a ticket mutation.
export async function lockWorkspace(db: PoolConnection, space: string, exclusive = false) {
    const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT id FROM workspaces WHERE id=? AND deleted_at IS NULL" +
            (exclusive ? " FOR UPDATE" : " FOR SHARE"),
        [space],
    );
    if (!rows.length) throw new HttpError(404, "Space not found");
}
export function currentStage(
    workflow: SpaceWorkflow,
    id: string | null,
    category: Status,
): WorkflowStage {
    return (
        workflow.stages.find((stage) => stage.id === (id ?? statuses[category])) ??
        stageForCategory(workflow, category) ??
        stageForCategory(DEFAULT_SPACE_WORKFLOW, category)!
    );
}
export function resolveStage(
    workflow: SpaceWorkflow,
    stageId: string | undefined,
    status: Status,
    current?: WorkflowStage,
) {
    const target = stageId
        ? workflow.stages.find((stage) => stage.id === stageId)
        : current?.category === status
          ? current
          : workflow.stages.find(
                (stage) =>
                    stage.category === status &&
                    (!current || allowsMove(workflow, current.id, stage.id)),
            );
    if (!target)
        throw new HttpError(
            409,
            "This stage or status category is not available in the Space workflow",
        );
    if (current && !allowsMove(workflow, current.id, target.id))
        throw new HttpError(409, "This transition is not allowed by the Space workflow");
    return target;
}
export function checkStageRequirements(
    stage: WorkflowStage,
    assignees: string[],
    checklistTotal: number,
    checklistDone: number,
) {
    if (stage.requireAssignee && !assignees.length)
        throw new HttpError(409, "Assign at least one member before entering " + stage.label);
    if (stage.requireChecklist && (checklistTotal === 0 || checklistDone !== checklistTotal))
        throw new HttpError(409, "Complete a non-empty checklist before entering " + stage.label);
}
export function parseWorkflow(input: unknown): SpaceWorkflow {
    if (!input || typeof input !== "object" || Array.isArray(input))
        throw new HttpError(400, "Expected a workflow");
    const body = input as Record<string, unknown>;
    if (
        !Number.isInteger(body.revision) ||
        Number(body.revision) < 0 ||
        Number(body.revision) >= 4294967295
    )
        throw new HttpError(400, "Invalid workflow revision");
    if (!Array.isArray(body.stages) || body.stages.length < 2 || body.stages.length > 20)
        throw new HttpError(400, "Choose between 2 and 20 stages");
    const stages: WorkflowStage[] = body.stages.map((value: unknown) => {
        if (!value || typeof value !== "object" || Array.isArray(value))
            throw new HttpError(400, "Invalid stage");
        const s = value as Record<string, unknown>;
        const category = STATUSES.find((c) => c === s.category);
        if (
            !validStageId(s.id) ||
            typeof s.label !== "string" ||
            !s.label.trim() ||
            [...s.label.trim()].length > 50 ||
            typeof s.color !== "string" ||
            !/^#[0-9a-f]{6}$/i.test(s.color) ||
            !category ||
            (s.wipLimit !== null &&
                (!Number.isInteger(s.wipLimit) ||
                    Number(s.wipLimit) < 1 ||
                    Number(s.wipLimit) > 999)) ||
            typeof s.requireAssignee !== "boolean" ||
            typeof s.requireChecklist !== "boolean"
        )
            throw new HttpError(400, "Invalid stage name, color, category, limit or requirements");
        const defaultStage = DEFAULT_SPACE_WORKFLOW.stages.find((stage) => stage.id === s.id);
        if (defaultStage && defaultStage.category !== category)
            throw new HttpError(400, "Default stage IDs cannot change category");
        return {
            id: s.id,
            label: s.label.trim(),
            color: s.color.toLowerCase(),
            category,
            wipLimit: s.wipLimit as number | null,
            requireAssignee: s.requireAssignee,
            requireChecklist: s.requireChecklist,
        };
    });
    const ids = new Set(stages.map((s) => s.id));
    if (
        ids.size !== stages.length ||
        new Set(stages.map((s) => s.label.toLowerCase())).size !== stages.length
    )
        throw new HttpError(400, "Stage IDs and names must be unique");
    if (
        !stages.some((s) => s.category === "open") ||
        !stages.some((s) => s.category === "completed")
    )
        throw new HttpError(400, "Include at least one Open and one Completed category stage");
    if (stages.find((stage) => stage.category === "open")?.requireChecklist)
        throw new HttpError(
            400,
            "The first Open stage cannot require a checklist because new tickets have none",
        );
    let transitions: SpaceWorkflow["transitions"] = null;
    if (body.transitions !== null) {
        if (!Array.isArray(body.transitions) || body.transitions.length > 380)
            throw new HttpError(400, "Invalid transitions");
        transitions = body.transitions.map((value: unknown) => {
            if (!value || typeof value !== "object" || Array.isArray(value))
                throw new HttpError(400, "Invalid transition");
            const e = value as Record<string, unknown>;
            if (
                typeof e.from !== "string" ||
                typeof e.to !== "string" ||
                !ids.has(e.from) ||
                !ids.has(e.to) ||
                e.from === e.to
            )
                throw new HttpError(400, "Transitions must connect two different existing stages");
            return { from: e.from, to: e.to };
        });
        if (new Set(transitions.map((e) => e.from + "/" + e.to)).size !== transitions.length)
            throw new HttpError(400, "Duplicate transition");
        // Every non-completed stage must be able to reach a Completed stage.
        for (const stage of stages) {
            const reached = new Set([stage.id]);
            let changed = true;
            while (changed) {
                changed = false;
                for (const e of transitions)
                    if (reached.has(e.from) && !reached.has(e.to)) {
                        reached.add(e.to);
                        changed = true;
                    }
            }
            if (!stages.some((s) => s.category === "completed" && reached.has(s.id)))
                throw new HttpError(400, "Every stage must have a path to Completed");
        }
    }
    return { revision: Number(body.revision), stages, transitions };
}
