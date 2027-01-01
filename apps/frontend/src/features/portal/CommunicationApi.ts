import type { PortalFile, PortalInbox, PortalInvite, PortalTemplate } from "@ticket/shared";
import { MAX_ATTACHMENT_BYTES } from "@ticket/shared";
import { request } from "../tickets/TicketApi";

const base = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "") + "/api";
const path = (space: string) => "/portal/spaces/" + space;
const files = (space: string, id: string, agent: boolean) =>
    "/portal-files/spaces/" + space + "/" + (agent ? "agent" : "customer") + "/" + id;
function get<T>(url: string, signal?: AbortSignal) {
    return request<{ data: T }>(url, "GET", undefined, signal).then((r) => r.data);
}
function mutate<T = { ok: boolean }>(url: string, method: string, body?: unknown) {
    return request<{ data: T }>(url, method, body).then((r) => r.data);
}
export const communicationApi = {
    invites: (space: string, signal?: AbortSignal) =>
        get<{ items: PortalInvite[]; mailConfigured: boolean }>(
            path(space) + "/admin/invitations",
            signal,
        ),
    invite: (space: string, email: string) =>
        mutate(path(space) + "/admin/invitations", "POST", { email }),
    revoke: (space: string, id: string) =>
        mutate(path(space) + "/admin/invitations/" + id, "DELETE"),
    accept: (token: string) =>
        mutate<{ spaceId: string }>("/portal/invitations/accept", "POST", { token }),
    inbox: (space: string, page: number, signal?: AbortSignal) =>
        get<PortalInbox>(path(space) + "/inbox?page=" + page, signal),
    read: (space: string, id: string | null) => mutate(path(space) + "/inbox/read", "POST", { id }),
    preference: (space: string, emailEnabled: boolean) =>
        mutate(path(space) + "/preferences", "PATCH", { emailEnabled }),
    templates: (space: string, signal?: AbortSignal, id?: string) =>
        get<PortalTemplate[]>(
            path(space) + (id ? "/agent/" + id : "/admin") + "/templates",
            signal,
        ),
    saveTemplate: (
        space: string,
        values: { title: string; body: string },
        existing?: PortalTemplate,
    ) =>
        mutate(
            path(space) + "/admin/templates" + (existing ? "/" + existing.id : ""),
            existing ? "PUT" : "POST",
            { ...values, ...(existing ? { revision: existing.revision } : {}) },
        ),
    deleteTemplate: (space: string, id: string) =>
        mutate(path(space) + "/admin/templates/" + id, "DELETE"),
    files: (space: string, id: string, agent: boolean, signal?: AbortSignal) =>
        get<PortalFile[]>(files(space, id, agent), signal),
    removeFile: (space: string, id: string, agent: boolean, file: string) =>
        mutate<PortalFile[]>(files(space, id, agent) + "/" + file, "DELETE"),
    download: (space: string, id: string, agent: boolean, file: string) =>
        base + files(space, id, agent) + "/" + file,
    async upload(space: string, id: string, agent: boolean, file: File) {
        if (!file.size || file.size > MAX_ATTACHMENT_BYTES)
            throw new Error("Choose a non-empty file no larger than 5 MB.");
        if (!/\.(pdf|png|jpe?g|webp|txt)$/i.test(file.name))
            throw new Error("Supported file types: PDF, PNG, JPEG, WebP and TXT.");
        const response = await fetch(base + files(space, id, agent), {
            method: "POST",
            credentials: "include",
            headers: {
                "Content-Type": "application/octet-stream",
                "X-TM-Request": "tickets",
                "X-TM-Filename": encodeURIComponent(file.name),
            },
            body: file,
        });
        const result = await response.json().catch(() => null);
        if (!response.ok) throw new Error(result?.message ?? "Could not upload file");
        return result.data as PortalFile[];
    },
};
