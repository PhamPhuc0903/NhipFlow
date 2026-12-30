import type {
    MentionCandidate,
    NotificationPreferences,
    SpaceMessage,
    SpaceMessagePage,
    WorkTimer,
} from "@ticket/shared";
import { request } from "../tickets/TicketApi";

export function requestId() {
    // getRandomValues also works on local-network HTTP origins where randomUUID
    // is not available. These IDs are idempotency keys, not session secrets.
    if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    return [
        hex.slice(0, 8),
        hex.slice(8, 12),
        hex.slice(12, 16),
        hex.slice(16, 20),
        hex.slice(20),
    ].join("-");
}
const base = "/personal";
export const personalApi = {
    messages: (space: string, before?: string, signal?: AbortSignal) =>
        request<{ data: SpaceMessagePage }>(
            base +
                "/spaces/" +
                space +
                "/messages" +
                (before ? "?before=" + encodeURIComponent(before) : ""),
            "GET",
            undefined,
            signal,
        ).then((r) => r.data),
    send: (space: string, body: string, clientId: string) =>
        request<{ data: SpaceMessage }>(base + "/spaces/" + space + "/messages", "POST", {
            body,
            clientId,
        }).then((r) => r.data),
    deleteMessage: (space: string, id: string) =>
        request(base + "/spaces/" + space + "/messages/" + id, "DELETE"),
    mentions: (ticket: string, q: string, signal?: AbortSignal) =>
        request<{ data: MentionCandidate[] }>(
            base + "/tickets/" + ticket + "/mentions?q=" + encodeURIComponent(q),
            "GET",
            undefined,
            signal,
        ).then((r) => r.data),
    follow: (ticket: string, following: boolean) =>
        request<{ data: { following: boolean } }>(
            base + "/tickets/" + ticket + "/following",
            "PUT",
            { following },
        ).then((r) => r.data),
    timer: (signal?: AbortSignal) =>
        request<{ data: WorkTimer | null }>(base + "/timer", "GET", undefined, signal).then(
            (r) => r.data,
        ),
    start: (ticketId: string, id: string) =>
        request<{ data: WorkTimer }>(base + "/timer/start", "POST", {
            ticketId,
            requestId: id,
        }).then((r) => r.data),
    act: (action: "pause" | "resume" | "stop" | "discard", timerId: string) =>
        request<{ data: { timer: WorkTimer | null; savedMinutes?: number } }>(
            base + "/timer/" + action,
            "POST",
            { timerId },
        ).then((r) => r.data),
    preferences: (signal?: AbortSignal) =>
        request<{ data: NotificationPreferences }>(
            base + "/notification-preferences",
            "GET",
            undefined,
            signal,
        ).then((r) => r.data),
    savePreferences: (data: NotificationPreferences) =>
        request<{ data: NotificationPreferences }>(
            base + "/notification-preferences",
            "PUT",
            data,
        ).then((r) => r.data),
};
