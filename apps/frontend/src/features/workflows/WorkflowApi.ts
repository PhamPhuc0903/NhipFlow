import type { TicketTemplate, WorkflowData } from "@ticket/shared";
import { request } from "../tickets/TicketApi";

export type WorkflowKind = "templates" | "recurring" | "rules";
const url = (space: string, kind?: WorkflowKind, id?: string) =>
    "/workflows/" + space + (kind ? "/" + kind : "") + (id ? "/" + id : "");

export const workflowApi = {
    list: (space: string, signal?: AbortSignal) =>
        request<{ data: WorkflowData }>(url(space), "GET", undefined, signal).then((r) => r.data),
    templates: (space: string, signal?: AbortSignal) =>
        request<{ data: TicketTemplate[] }>(url(space, "templates"), "GET", undefined, signal).then(
            (r) => r.data,
        ),
    save: (space: string, kind: WorkflowKind, body: unknown, id?: string) =>
        request(url(space, kind, id), id ? "PATCH" : "POST", body),
    state: (
        space: string,
        kind: "recurring" | "rules",
        id: string,
        enabled: boolean,
        revision?: number,
    ) => request(url(space, kind, id) + "/state", "PATCH", { enabled, revision }),
    remove: (space: string, kind: WorkflowKind, id: string) =>
        request(url(space, kind, id), "DELETE"),
};
