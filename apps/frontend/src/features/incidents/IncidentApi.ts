import type {
    CaseKind,
    CaseFields,
    CaseDetail,
    CaseList,
    CaseMember,
    CaseEvent,
    CaseState,
    CasePostmortem,
    Priority,
} from "@ticket/shared";
import { request } from "../tickets/TicketApi";
const path = (space: string, id?: string) => "/incidents/spaces/" + space + (id ? "/" + id : "");
function get<T>(url: string, signal?: AbortSignal) {
    return request<{ data: T }>(url, "GET", undefined, signal).then((r) => r.data);
}
function mutate<T = CaseDetail>(url: string, method: string, input?: unknown) {
    return request<{ data: T }>(url, method, input).then((r) => r.data);
}
type Option = { id: string; title: string; status: string };
export const incidentApi = {
    list: (
        space: string,
        kind: CaseKind,
        page: number,
        query: string,
        status: string,
        severity: string,
        signal?: AbortSignal,
    ) =>
        get<CaseList>(
            path(space) +
                "?" +
                new URLSearchParams({ kind, page: String(page), q: query, status, severity }),
            signal,
        ),
    detail: (space: string, id: string, signal?: AbortSignal) =>
        get<CaseDetail>(path(space, id), signal),
    members: (space: string, signal?: AbortSignal) =>
        get<CaseMember[]>(path(space) + "/options/members", signal),
    options: (space: string, type: "tickets" | "problems", query: string, signal?: AbortSignal) =>
        get<Option[]>(
            path(space) + "/options/" + type + "?" + new URLSearchParams({ q: query }),
            signal,
        ),
    create: (space: string, kind: CaseKind, fields: CaseFields) =>
        mutate(path(space), "POST", { ...fields, kind }),
    edit: (space: string, id: string, fields: CaseFields, revision: number) =>
        mutate(path(space, id), "PATCH", { ...fields, revision }),
    transition: (space: string, id: string, status: CaseState, note: string, revision: number) =>
        mutate(path(space, id) + "/status", "POST", { status, note, revision }),
    note: (space: string, id: string, body: string) =>
        mutate(path(space, id) + "/notes", "POST", { body }),
    problem: (space: string, id: string, problemId: string | null, revision: number) =>
        mutate(path(space, id) + "/problem", "PUT", { problemId, revision }),
    postmortem: (
        space: string,
        id: string,
        postmortem: CasePostmortem,
        publish: boolean,
        revision: number,
    ) => mutate(path(space, id) + "/postmortem", "PUT", { postmortem, publish, revision }),
    link: (space: string, id: string, ticketId: string, relation: "related" | "follow_up") =>
        mutate(path(space, id) + "/tickets/" + ticketId, "PUT", { relation }),
    unlink: (space: string, id: string, ticketId: string) =>
        mutate(path(space, id) + "/tickets/" + ticketId, "DELETE"),
    followup: (
        space: string,
        id: string,
        fields: {
            requestKey: string;
            title: string;
            description: string;
            assigneeId: string;
            priority: Priority;
        },
    ) =>
        mutate<{ ticketId: string; replayed: boolean }>(
            path(space, id) + "/followups",
            "POST",
            fields,
        ),
    events: (space: string, id: string, page: number, signal?: AbortSignal) =>
        get<{ items: CaseEvent[]; hasMore: boolean }>(
            path(space, id) + "/events?page=" + page,
            signal,
        ),
};
