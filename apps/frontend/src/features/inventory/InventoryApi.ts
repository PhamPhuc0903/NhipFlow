import type {
    InventoryDetail,
    InventoryFields,
    InventoryKind,
    InventoryList,
    InventoryState,
    InventoryEvent,
} from "@ticket/shared";
import { request } from "../tickets/TicketApi";
const path = (space: string, id?: string) => "/inventory/spaces/" + space + (id ? "/" + id : "");
function get<T>(url: string, signal?: AbortSignal) {
    return request<{ data: T }>(url, "GET", undefined, signal).then((r) => r.data);
}
function mutate(url: string, method: string, body?: unknown) {
    return request<{ data: InventoryDetail }>(url, method, body).then((r) => r.data);
}
export type InventoryOption = { id: string; title: string; status: string; kind: string };
export const inventoryApi = {
    list: (space: string, params: URLSearchParams, signal?: AbortSignal) =>
        get<InventoryList>(path(space) + "?" + params, signal),
    detail: (space: string, id: string, signal?: AbortSignal) =>
        get<InventoryDetail>(path(space, id), signal),
    options: (
        space: string,
        type: "inventory" | "tickets" | "cases",
        q: string,
        signal?: AbortSignal,
    ) =>
        get<InventoryOption[]>(
            path(space) + "/options/" + type + "?" + new URLSearchParams({ q }),
            signal,
        ),
    create: (space: string, kind: InventoryKind, code: string, fields: InventoryFields) =>
        mutate(path(space), "POST", { kind, code, ...fields }),
    edit: (space: string, id: string, fields: InventoryFields, revision: number) =>
        mutate(path(space, id), "PATCH", { ...fields, revision }),
    status: (space: string, id: string, status: InventoryState, note: string, revision: number) =>
        mutate(path(space, id) + "/status", "POST", { status, note, revision }),
    maintenance: (
        space: string,
        id: string,
        note: string,
        nextDue: string | null,
        revision: number,
    ) => mutate(path(space, id) + "/maintenance", "POST", { note, nextDue, revision }),
    dependency: (space: string, id: string, target: string, remove = false) =>
        mutate(path(space, id) + "/dependencies/" + target, remove ? "DELETE" : "PUT"),
    link: (space: string, id: string, type: "ticket" | "case", target: string, remove = false) =>
        mutate(path(space, id) + "/links/" + type + "/" + target, remove ? "DELETE" : "PUT"),
    events: (space: string, id: string, page: number, signal?: AbortSignal) =>
        get<{ items: InventoryEvent[]; hasMore: boolean }>(
            path(space, id) + "/events?page=" + page,
            signal,
        ),
};
