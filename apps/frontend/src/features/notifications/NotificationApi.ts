import type { NotificationAction, NotificationFolder, NotificationList } from "@ticket/shared";

const base = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "") + "/api/notifications";

export class NotificationError extends Error {
    readonly status: number;
    constructor(status: number, message: string) {
        super(message);
        this.status = status;
    }
}

async function request(path: string, init: RequestInit) {
    const response = await fetch(base + path, { credentials: "include", ...init });
    if (!response.ok) {
        const message = {
            401: "Sign in to view your notifications.",
            403: "Unable to verify this request. Refresh the page and try again.",
            404: "This notification is no longer available. Refresh the list.",
        }[response.status];
        throw new NotificationError(
            response.status,
            message ?? "Could not process notifications. Please try again.",
        );
    }
    return response;
}

export async function listNotifications(
    folder: NotificationFolder,
    before?: string,
    signal?: AbortSignal,
): Promise<NotificationList> {
    const query = new URLSearchParams({ folder });
    if (before) query.set("before", before);
    const response = await request("?" + query, { signal });
    const result = await response.json();
    if (!Array.isArray(result?.items)) throw new Error("Invalid notification list");
    return result;
}

function patch(path: string, body: Record<string, string>) {
    return request("/" + path, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-TM-Request": "notifications" },
        body: JSON.stringify(body),
    });
}

export async function changeNotification(id: string, action: NotificationAction) {
    await patch(encodeURIComponent(id), { action });
    window.dispatchEvent(new Event("tm-notifications-changed"));
}

export async function clearAll(): Promise<{ batchId: string | null }> {
    const response = await patch("clear-all", {});
    window.dispatchEvent(new Event("tm-notifications-changed"));
    return response.json();
}

export async function undoClearAll(batchId: string) {
    await patch("undo-clear-all", { batchId });
    window.dispatchEvent(new Event("tm-notifications-changed"));
}

export async function unreadCount(signal?: AbortSignal): Promise<number> {
    const r = await request("/unread-count", { signal });
    return (await r.json()).count;
}
