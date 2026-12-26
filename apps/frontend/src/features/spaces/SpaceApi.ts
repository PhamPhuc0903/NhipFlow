import type { ManagedMember, TaskWorkspace, WorkspaceRole } from "@ticket/shared";
import { request } from "../tickets/TicketApi";
type Role = Exclude<WorkspaceRole, "owner">;
export const spaceApi = {
    members: (id: string, signal?: AbortSignal) =>
        request<{ data: ManagedMember[] }>(
            `/workspaces/${id}/members`,
            "GET",
            undefined,
            signal,
        ).then((r) => r.data),
    rename: (id: string, name: string) =>
        request<{ data: TaskWorkspace }>(`/workspaces/${id}`, "PATCH", { name }),
    remove: (id: string) => request(`/workspaces/${id}`, "DELETE"),
    add: (id: string, handle: string, role: Role) =>
        request<{ data: ManagedMember[] }>(`/workspaces/${id}/members`, "POST", {
            handle,
            role,
        }).then((r) => r.data),
    role: (id: string, user: string, role: Role) =>
        request<{ data: ManagedMember[] }>(`/workspaces/${id}/members/${user}`, "PATCH", {
            role,
        }).then((r) => r.data),
    kick: (id: string, user: string) =>
        request<{ data: ManagedMember[] }>(`/workspaces/${id}/members/${user}`, "DELETE").then(
            (r) => r.data,
        ),
};
