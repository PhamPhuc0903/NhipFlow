import type {
    BulkTicketResult,
    CreateTicketInput,
    TaskWorkspace,
    Ticket,
    TicketThread,
    TicketComment,
    UpdateTicketInput,
    WorkspaceMember,
} from "@ticket/shared";

const base = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "") + "/api";

export async function request<T>(
    path: string,
    method = "GET",
    body?: unknown,
    signal?: AbortSignal,
): Promise<T> {
    const response = await fetch(base + path, {
        method,
        credentials: "include",
        signal,
        ...(method === "GET"
            ? {}
            : {
                  headers: { "Content-Type": "application/json", "X-TM-Request": "tickets" },
                  body: JSON.stringify(body ?? {}),
              }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) throw new Error(result?.message ?? "Unable to complete request.");
    return result as T;
}

export const ticketApi = {
    workspaces: (signal?: AbortSignal) =>
        request<{ data: TaskWorkspace[] }>("/workspaces", "GET", undefined, signal).then(
            (r) => r.data,
        ),
    createWorkspace: (name: string, organizationId?: string) =>
        request<{ data: TaskWorkspace }>("/workspaces", "POST", { name, organizationId }).then(
            (r) => r.data,
        ),
    members: (id: string, signal?: AbortSignal) =>
        request<{ data: WorkspaceMember[] }>(
            `/workspaces/${id}/members`,
            "GET",
            undefined,
            signal,
        ).then((r) => r.data),
    list: (workspaceId?: string, signal?: AbortSignal) =>
        request<{ data: Ticket[] }>(
            workspaceId ? `/tickets?workspaceId=${encodeURIComponent(workspaceId)}` : "/tickets",
            "GET",
            undefined,
            signal,
        ).then((r) => r.data),
    get: (id: string, signal?: AbortSignal) =>
        request<{ data: Ticket }>(`/tickets/${id}`, "GET", undefined, signal).then((r) => r.data),
    thread: (id: string, signal?: AbortSignal) =>
        request<{ data: TicketThread }>(`/tickets/${id}/thread`, "GET", undefined, signal).then(
            (r) => r.data,
        ),
    comment: (id: string, body: string, parentId: string | null) =>
        request<{ data: TicketComment }>(`/tickets/${id}/comments`, "POST", {
            body,
            parentId,
        }).then((r) => r.data),
    create: (data: CreateTicketInput) => request<Ticket>("/tickets", "POST", data),
    remove: (id: string) => request<{ message: string }>(`/tickets/${id}`, "DELETE"),
    bulk: (ids: string[], patch: UpdateTicketInput) =>
        request<{ data: BulkTicketResult }>("/tickets/bulk", "POST", { ids, patch }).then(
            (r) => r.data,
        ),
    update: (id: string, data: UpdateTicketInput) =>
        request<{ data: Ticket }>(`/tickets/${id}`, "PATCH", data).then((r) => r.data),
};

export function ticketError(error: unknown) {
    return error instanceof Error ? error.message : "Unable to connect to the server.";
}
