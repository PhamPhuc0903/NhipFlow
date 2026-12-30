import type { Priority, Status } from "./ticket";

export interface WorkflowTicketDraft {
    title: string;
    description: string | null;
    priority: Priority;
    estimate: number | null;
    tags: string[];
    assignees: string[];
}

export interface TicketTemplate {
    id: string;
    name: string;
    draft: WorkflowTicketDraft;
}

export const CADENCES = ["daily", "weekly", "monthly"] as const;
export type Cadence = (typeof CADENCES)[number];

export interface RecurringInput {
    name: string;
    draft: WorkflowTicketDraft;
    cadence: Cadence;
    nextDate: string;
    dueDays: number | null;
}
export interface RecurringTask extends RecurringInput {
    id: string;
    enabled: boolean;
    revision: number;
    lastRunDate: string | null;
    lastTicketId: string | null;
    lastError: string | null;
    runCount: number;
}

export type AutomationAction =
    { kind: "priority"; priority: Priority } | { kind: "due"; days: number };
export interface AutomationInput {
    name: string;
    trigger: "created" | "status_changed";
    targetStatus: Status | null;
    conditionPriority?: Priority | null;
    action: AutomationAction;
}
export interface AutomationRule extends AutomationInput {
    id: string;
    enabled: boolean;
    runCount: number;
    lastRunAt: string | null;
}
export interface WorkflowData {
    today: string;
    templates: TicketTemplate[];
    recurring: RecurringTask[];
    rules: AutomationRule[];
}
