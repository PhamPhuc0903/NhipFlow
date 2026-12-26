import type {
    CreateTicketInput,
    TaskWorkspace,
    Ticket,
    UpdateTicketInput,
    WorkspaceMember,
} from "@ticket/shared";

const base = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "") + "/api";

async function request<T>(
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
    createWorkspace: (name: string) =>
        request<{ data: TaskWorkspace }>("/workspaces", "POST", { name }).then((r) => r.data),
    members: (id: string, signal?: AbortSignal) =>
        request<{ data: WorkspaceMember[] }>(
            `/workspaces/${id}/members`,
            "GET",
            undefined,
            signal,
        ).then((r) => r.data),
    list: (workspaceId: string, signal?: AbortSignal) =>
        request<{ data: Ticket[] }>(
            `/tickets?workspaceId=${encodeURIComponent(workspaceId)}`,
            "GET",
            undefined,
            signal,
        ).then((r) => r.data),
    get: (id: string, signal?: AbortSignal) =>
        request<{ data: Ticket }>(`/tickets/${id}`, "GET", undefined, signal).then((r) => r.data),
    create: (data: CreateTicketInput) => request<Ticket>("/tickets", "POST", data),
    update: (id: string, data: UpdateTicketInput) =>
        request<{ data: Ticket }>(`/tickets/${id}`, "PATCH", data).then((r) => r.data),
};

export function ticketError(error: unknown) {
    return error instanceof Error ? error.message : "Unable to connect to the server.";
}
