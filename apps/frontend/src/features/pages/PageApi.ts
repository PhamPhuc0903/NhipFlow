import type { NotePage, NoteDetail, NoteBlock } from "@ticket/shared";
import { request } from "../tickets/TicketApi";
export const pageApi = {
    list: (spaceId?: string, signal?: AbortSignal) =>
        request<{ data: NotePage[] }>(
            "/pages" + (spaceId ? "?spaceId=" + spaceId : ""),
            "GET",
            undefined,
            signal,
        ).then((r) => r.data),
    get: (id: string, signal?: AbortSignal) =>
        request<{ data: NoteDetail }>("/pages/" + id, "GET", undefined, signal).then((r) => r.data),
    create: (spaceId: string, title: string) =>
        request<{ data: NoteDetail }>("/pages", "POST", { spaceId, title }).then((r) => r.data),
    update: (id: string, title: string, blocks: NoteBlock[], version: string) =>
        request<{ data: NoteDetail }>("/pages/" + id, "PATCH", { title, blocks, version }).then(
            (r) => r.data,
        ),
    remove: (id: string) => request("/pages/" + id, "DELETE"),
};
