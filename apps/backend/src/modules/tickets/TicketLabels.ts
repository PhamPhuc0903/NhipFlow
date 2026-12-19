import type { Status, Priority } from "@ticket-management/shared";

export const statuses = {
    open: "open",
    "in progress": "in_progress",
    "in review": "review",
    done: "done",
    completed: "completed",
} as const satisfies Record<Status, string>;

export const priorities = {
    low: "low",
    normal: "medium",
    high: "high",
    urgent: "urgent",
} as const satisfies Record<Priority, string>;

export function apiStatus(value: (typeof statuses)[Status]): Status {
    if (value === "in_progress") return "in progress";
    if (value === "review") return "in review";
    return value;
}

export function apiPriority(value: (typeof priorities)[Priority]): Priority {
    return value === "medium" ? "normal" : value;
}
