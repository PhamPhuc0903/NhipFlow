import type { SpaceWorkflow, Status, Ticket, WorkflowStage } from "@ticket/shared";

export function deadlineState(ticket: Pick<Ticket, "status" | "endDate">, today: string) {
    if (!ticket.endDate) return "none";
    if (ticket.status === "completed") return "completed";
    if (ticket.endDate < today) return "overdue";
    if (ticket.endDate === today) return "today";
    return "upcoming";
}

export function taskViewPath(space: string, filters: Record<string, string> = {}) {
    const query = new URLSearchParams({
        ...filters,
        ...(space === "all" ? {} : { space }),
    }).toString();
    return "/tasks" + (query ? "?" + query : "");
}

export type FilterLabel = { name: string; values?: readonly { value: string; label: string }[] };

export function activeViewFilters(params: URLSearchParams, labels: Record<string, FilterLabel>) {
    return Object.entries(labels).flatMap(([key, definition]) => {
        const value = params.get(key);
        if (!value || value === "all" || (key === "sort" && value === "newest")) return [];
        return [
            {
                key,
                label:
                    definition.name +
                    ": " +
                    (definition.values?.find((v) => v.value === value)?.label ?? value),
            },
        ];
    });
}

type MoveTicket = Pick<
    Ticket,
    | "canMove"
    | "stageId"
    | "status"
    | "requestApprovalState"
    | "assignees"
    | "checklistTotal"
    | "checklistDone"
>;

export function stageRequirement(ticket: MoveTicket, stage: WorkflowStage): string | undefined {
    if (ticket.stageId === stage.id) return undefined;
    if (
        (ticket.requestApprovalState === "pending" || ticket.requestApprovalState === "rejected") &&
        stage.category !== "open"
    )
        return "Request approval is required";
    if (stage.requireAssignee && !ticket.assignees.length) return "Assign at least one member";
    if (
        stage.requireChecklist &&
        (!ticket.checklistTotal || ticket.checklistDone !== ticket.checklistTotal)
    )
        return "Complete the checklist first";
}

// Resolve a global category just as the API does (first allowed stage of that category).
// Exact Space boards supply an explicit stage ID instead. The API still validates every move.
export function boardDropStage(
    ticket: MoveTicket,
    workflow: SpaceWorkflow | undefined,
    category: Status,
    stageId: string | undefined,
    allowsMove: (workflow: SpaceWorkflow, from: string, to: string) => boolean,
) {
    if (!ticket.canMove || !workflow) return undefined;
    const current =
        workflow.stages.find((s) => s.id === ticket.stageId) ??
        workflow.stages.find((s) => s.category === ticket.status);
    if (!current || (!stageId && current.category === category)) return undefined;
    const target = stageId
        ? workflow.stages.find((s) => s.id === stageId)
        : workflow.stages.find(
              (s) => s.category === category && allowsMove(workflow, current.id, s.id),
          );
    if (
        !target ||
        target.id === current.id ||
        !allowsMove(workflow, current.id, target.id) ||
        stageRequirement(ticket, target)
    )
        return undefined;
    return target;
}
