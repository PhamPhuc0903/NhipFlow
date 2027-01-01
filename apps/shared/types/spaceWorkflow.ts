import type { Status } from "./ticket";

export interface WorkflowStage {
    id: string;
    label: string;
    color: string;
    category: Status;
    wipLimit: number | null;
    requireAssignee: boolean;
    requireChecklist: boolean;
}
export interface WorkflowTransition {
    from: string;
    to: string;
}
export interface SpaceWorkflow {
    revision: number;
    stages: WorkflowStage[];
    // null allows any move. An explicit list allows only its directed edges.
    transitions: WorkflowTransition[] | null;
}
export const DEFAULT_SPACE_WORKFLOW: SpaceWorkflow = {
    revision: 0,
    stages: [
        { id: "open", label: "Open", color: "#9ca3af", category: "open" },
        { id: "in_progress", label: "In Progress", color: "#438ae8", category: "in progress" },
        { id: "done", label: "Done", color: "#14b8a6", category: "done" },
        { id: "review", label: "In Review", color: "#d7b220", category: "in review" },
        { id: "completed", label: "Completed", color: "#22a55e", category: "completed" },
    ].map((stage) => ({
        ...stage,
        category: stage.category as Status,
        wipLimit: null,
        requireAssignee: false,
        requireChecklist: false,
    })),
    transitions: null,
};
export function stageForCategory(workflow: SpaceWorkflow, category: Status) {
    return workflow.stages.find((stage) => stage.category === category);
}
export function allowsMove(workflow: SpaceWorkflow, from: string, to: string) {
    return (
        from === to ||
        workflow.transitions === null ||
        workflow.transitions.some((edge) => edge.from === from && edge.to === to)
    );
}
