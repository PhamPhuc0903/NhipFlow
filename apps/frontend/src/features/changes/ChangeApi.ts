import type {
    ChangeList,
    ReleaseList,
    ChangeDetail,
    ReleaseDetail,
    ChangeEvent,
} from "@ticket/shared";
import { request } from "../tickets/TicketApi";
export type Kind = "change" | "release";
export type Detail = ChangeDetail | ReleaseDetail;
const path = (space: string, kind: Kind, id?: string) =>
    "/changes/spaces/" + space + "/" + kind + "s" + (id ? "/" + id : "");
export const changeApi = {
    list: (space: string, kind: Kind, params: URLSearchParams, signal?: AbortSignal) =>
        request<{ data: ChangeList | ReleaseList }>(
            path(space, kind) + "?" + params,
            "GET",
            undefined,
            signal,
        ).then((r) => r.data),
    detail: (space: string, kind: Kind, id: string, signal?: AbortSignal) =>
        request<{ data: Detail }>(path(space, kind, id), "GET", undefined, signal).then(
            (r) => r.data,
        ),
    save: (space: string, kind: Kind, id: string | undefined, body: unknown) =>
        request<{ data: Detail }>(path(space, kind, id), id ? "PATCH" : "POST", body).then(
            (r) => r.data,
        ),
    action: (space: string, kind: Kind, id: string, action: string, body: unknown) =>
        request<{ data: Detail }>(path(space, kind, id) + "/" + action, "POST", body).then(
            (r) => r.data,
        ),
    events: (space: string, kind: Kind, id: string, page: number, signal?: AbortSignal) =>
        request<{ data: { items: ChangeEvent[]; hasMore: boolean } }>(
            path(space, kind, id) + "/events?page=" + page,
            "GET",
            undefined,
            signal,
        ).then((r) => r.data),
};
