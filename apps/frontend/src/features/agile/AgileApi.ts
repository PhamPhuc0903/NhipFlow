import type { AgilePlan, SprintInput, TicketExecution } from "@ticket/shared";
import { request } from "../tickets/TicketApi";

const plan = <T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal) =>
    request<{ data: T }>("/agile" + path, method, body, signal).then((r) => r.data);
export const agileApi = {
    plan: (space: string, signal?: AbortSignal) =>
        plan<AgilePlan>("/spaces/" + space, "GET", undefined, signal),
    createSprint: (space: string, input: SprintInput) =>
        plan<AgilePlan>("/spaces/" + space + "/sprints", "POST", input),
    sprintAction: (
        space: string,
        sprint: string,
        action: "start" | "complete" | "edit",
        input?: SprintInput,
    ) => plan<AgilePlan>("/spaces/" + space + "/sprints/" + sprint, "PATCH", { action, ...input }),
    deleteSprint: (space: string, sprint: string) =>
        plan<AgilePlan>("/spaces/" + space + "/sprints/" + sprint, "DELETE"),
    move: (space: string, ticket: string, sprintId: string | null) =>
        plan<AgilePlan>("/spaces/" + space + "/tickets/" + ticket + "/sprint", "PUT", { sprintId }),
    execution: (id: string, signal?: AbortSignal) =>
        plan<TicketExecution>("/tickets/" + id, "GET", undefined, signal),
    addItem: (id: string, title: string) =>
        plan<TicketExecution>("/tickets/" + id + "/checklist", "POST", { title }),
    updateItem: (id: string, item: string, patch: { title?: string; done?: boolean }) =>
        plan<TicketExecution>("/tickets/" + id + "/checklist/" + item, "PATCH", patch),
    deleteItem: (id: string, item: string) =>
        plan<TicketExecution>("/tickets/" + id + "/checklist/" + item, "DELETE"),
    log: (id: string, input: { date: string; minutes: number; note: string }) =>
        plan<TicketExecution>("/tickets/" + id + "/worklogs", "POST", input),
    deleteLog: (id: string, log: string) =>
        plan<TicketExecution>("/tickets/" + id + "/worklogs/" + log, "DELETE"),
    addDependency: (id: string, blockerId: string) =>
        plan<TicketExecution>("/tickets/" + id + "/dependencies", "POST", { blockerId }),
    deleteDependency: (id: string, blocker: string) =>
        plan<TicketExecution>("/tickets/" + id + "/dependencies/" + blocker, "DELETE"),
};
