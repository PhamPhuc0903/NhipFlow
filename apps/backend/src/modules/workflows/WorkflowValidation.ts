import {
    CADENCES,
    PRIORITIES,
    STATUSES,
    type AutomationInput,
    type RecurringInput,
    type WorkflowTicketDraft,
} from "@ticket-management/shared";
import { day, HttpError } from "../../http";
import { parseCreate } from "../tickets/TicketValidation";

export function object(value: unknown, label = "workflow") {
    if (!value || typeof value !== "object" || Array.isArray(value))
        throw new HttpError(400, "Invalid " + label);
    return value as Record<string, unknown>;
}

export function name(value: unknown) {
    if (typeof value !== "string" || !value.trim() || [...value.trim()].length > 80)
        throw new HttpError(400, "Name must contain 1–80 characters");
    return value.trim();
}

export function draft(workspaceId: string, input: unknown): WorkflowTicketDraft {
    const raw = object(input, "ticket draft");
    if (Array.isArray(raw.assignees) && raw.assignees.length > 50)
        throw new HttpError(400, "Maximum 50 assignees");
    const t = parseCreate({
        workspaceId,
        title: raw.title,
        description: raw.description,
        priority: raw.priority,
        estimate: raw.estimate,
        tags: raw.tags,
        assignees: raw.assignees,
    });
    return {
        title: t.title,
        description: t.description,
        priority: t.priority,
        estimate: t.minutes === null ? null : t.minutes / 60,
        tags: t.tags,
        assignees: t.assignees,
    };
}

export function offset(value: unknown) {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 365)
        throw new HttpError(400, "Days must be a whole number between 0 and 365");
    return value;
}

export function recurringInput(workspaceId: string, input: unknown): RecurringInput {
    const b = object(input);
    const cadence = CADENCES.find((c) => c === b.cadence);
    if (!cadence) throw new HttpError(400, "Invalid recurrence");
    const nextDate = day(b.nextDate, "next date");
    // Keep date arithmetic in the supported SQL date range.
    if (nextDate > "9998-12-31") throw new HttpError(400, "Next date is too far in the future");
    return {
        name: name(b.name),
        draft: draft(workspaceId, b.draft),
        nextDate,
        cadence,
        dueDays: b.dueDays == null ? null : offset(b.dueDays),
    };
}

export function ruleInput(input: unknown): AutomationInput {
    const b = object(input);
    const trigger = b.trigger;
    if (trigger !== "created" && trigger !== "status_changed")
        throw new HttpError(400, "Invalid trigger");
    const targetStatus = b.targetStatus == null ? null : STATUSES.find((s) => s === b.targetStatus);
    if (targetStatus === undefined || (trigger === "status_changed" && !targetStatus))
        throw new HttpError(400, "Select a target status");
    const a = object(b.action, "action");
    let action: AutomationInput["action"];
    if (a.kind === "priority") {
        const priority = PRIORITIES.find((p) => p === a.priority);
        if (!priority) throw new HttpError(400, "Invalid priority");
        action = { kind: "priority", priority };
    } else if (a.kind === "due") {
        action = { kind: "due", days: offset(a.days) };
    } else throw new HttpError(400, "Invalid rule action");
    const conditionPriority =
        b.conditionPriority == null ? null : PRIORITIES.find((p) => p === b.conditionPriority);
    if (conditionPriority === undefined) throw new HttpError(400, "Invalid condition priority");
    return { name: name(b.name), trigger, targetStatus, conditionPriority, action };
}
