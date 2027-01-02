import {
    DEFAULT_SPACE_WORKFLOW,
    type Status,
    type Priority,
    type WorkflowStage,
} from "@ticket/shared";

export const boardStatuses = [
    {
        value: "open",
        label: "Open",
        color: "var(--tm-neutral)",
        background: "var(--tm-neutral-subtle)",
    },
    {
        value: "in progress",
        label: "In Progress",
        color: "var(--tm-info)",
        background: "var(--tm-info-subtle)",
    },
    { value: "done", label: "Done", color: "var(--tm-done)", background: "var(--tm-done-subtle)" },
    {
        value: "in review",
        label: "In Review",
        color: "var(--tm-review)",
        background: "var(--tm-review-subtle)",
    },
    {
        value: "completed",
        label: "Completed",
        color: "var(--tm-success)",
        background: "var(--tm-success-subtle)",
    },
] as const satisfies readonly { value: Status; label: string; color: string; background: string }[];

export const priorityColors = {
    low: "var(--tm-neutral)",
    normal: "var(--tm-info)",
    high: "var(--tm-warning)",
    urgent: "var(--tm-danger)",
} satisfies Record<Priority, string>;

const priorityBackgrounds = {
    low: "var(--tm-neutral-subtle)",
    normal: "var(--tm-info-subtle)",
    high: "var(--tm-warning-subtle)",
    urgent: "var(--tm-danger-subtle)",
} satisfies Record<Priority, string>;

export function getPriorityAppearance(priority: Priority) {
    return { color: priorityColors[priority], backgroundColor: priorityBackgrounds[priority] };
}

export const priorities = [
    { value: "low", label: "Low", color: priorityColors.low },
    { value: "normal", label: "Normal", color: priorityColors.normal },
    { value: "high", label: "High", color: priorityColors.high },
    { value: "urgent", label: "Urgent", color: priorityColors.urgent },
] as const satisfies readonly { value: Priority; label: string; color: string }[];

// Only replace the original default stage colors. The saved color of a customized
// workflow remains authoritative; its label stays visible independently of hue.
function customStageColor(stage?: WorkflowStage) {
    if (!stage) return undefined;
    const original = DEFAULT_SPACE_WORKFLOW.stages.find(
        (item) => item.id === stage.id && item.category === stage.category,
    );
    return original?.color.toLowerCase() === stage.color.toLowerCase() ? undefined : stage.color;
}

export function getStatusColor(status: Status, stage?: WorkflowStage) {
    return customStageColor(stage) ?? boardStatuses.find((item) => item.value === status)!.color;
}

export function getStatusAppearance(status: Status, stage?: WorkflowStage) {
    const custom = customStageColor(stage);
    if (custom && /^#[\da-f]{6}$/i.test(custom)) {
        const rgb = [1, 3, 5]
            .map((index) => parseInt(custom.slice(index, index + 2), 16) / 255)
            .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        const luminance = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
        return { backgroundColor: custom, color: luminance > 0.179 ? "#000000" : "#ffffff" };
    }
    const item = boardStatuses.find((entry) => entry.value === status)!;
    return { backgroundColor: item.background, color: item.color };
}
