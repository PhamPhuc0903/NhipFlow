import type { Status, Priority } from "@ticket/shared";

export const boardStatuses = [
    { value: "open", label: "Open", color: "#9ca3af" },
    { value: "in progress", label: "In Progress", color: "#438ae8" },
    { value: "done", label: "Done", color: "#14b8a6" },
    { value: "in review", label: "In Review", color: "#d7b220" },
    { value: "completed", label: "Completed", color: "#22a55e" },
] as const satisfies readonly { value: Status; label: string; color: string }[];

export const priorities = [
    { value: "low", label: "Low", color: "#b7b7b7" },
    { value: "normal", label: "Normal", color: "#4966d9" },
    { value: "high", label: "High", color: "#e7b817" },
    { value: "urgent", label: "Urgent", color: "#dc2838" },
] as const satisfies readonly { value: Priority; label: string; color: string }[];
