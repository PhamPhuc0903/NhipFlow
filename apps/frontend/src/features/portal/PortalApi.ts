import dayjs from "dayjs";
import type {
    ManagedPortalArticle,
    PortalAdmin,
    PortalArticle,
    PortalConversation,
    PortalRequest,
    PortalRequestDetail,
    PortalService,
    PortalSpace,
    RequestSubmissionInput,
} from "@ticket/shared";
import { request } from "../tickets/TicketApi";

const path = (space: string) => "/portal/spaces/" + space;
function get<T>(url: string, signal?: AbortSignal) {
    return request<{ data: T }>(url, "GET", undefined, signal).then((r) => r.data);
}
function change(url: string, method: string, input: unknown) {
    return request<{ data: { ok: boolean } }>(url, method, input);
}
export const portalApi = {
    spaces: (signal?: AbortSignal) => get<PortalSpace[]>("/portal/spaces", signal),
    catalog: (space: string, signal?: AbortSignal) =>
        get<{ services: PortalService[]; articles: PortalArticle[] }>(
            path(space) + "/catalog",
            signal,
        ),
    submit: (space: string, id: string, input: RequestSubmissionInput) =>
        request<{ data: { id: string; replayed: boolean } }>(
            path(space) + "/services/" + id + "/submit",
            "POST",
            input,
        ).then((r) => r.data),
    requests: (space: string, page: number, signal?: AbortSignal) =>
        get<{ items: PortalRequest[]; page: number; hasMore: boolean }>(
            path(space) + "/requests?page=" + page,
            signal,
        ),
    detail: (space: string, id: string, signal?: AbortSignal) =>
        get<PortalRequestDetail>(path(space) + "/requests/" + id, signal),
    reply: (space: string, id: string, body: string, agent = false) =>
        change(path(space) + (agent ? "/agent/" : "/requests/") + id + "/replies", "POST", {
            body,
        }),
    rate: (space: string, id: string, rating: number, feedback: string) =>
        change(path(space) + "/requests/" + id + "/rating", "POST", { rating, feedback }),
    conversation: (space: string, id: string, signal?: AbortSignal) =>
        get<PortalConversation>(path(space) + "/agent/" + id, signal),
    admin: (space: string, signal?: AbortSignal) =>
        get<PortalAdmin>(path(space) + "/admin", signal),
    invite: (space: string, handle: string) =>
        change(path(space) + "/admin/customers", "POST", { handle }),
    customer: (space: string, id: string, enabled: boolean) =>
        change(path(space) + "/admin/customers/" + id, "PATCH", { enabled }),
    publish: (space: string, id: string, published: boolean) =>
        change(path(space) + "/admin/forms/" + id, "PATCH", { published }),
    saveArticle: (
        space: string,
        input: Omit<ManagedPortalArticle, "id" | "revision">,
        existing?: ManagedPortalArticle,
    ) =>
        change(
            path(space) + "/admin/articles" + (existing ? "/" + existing.id : ""),
            existing ? "PUT" : "POST",
            { ...input, ...(existing ? { revision: existing.revision } : {}) },
        ),
};

export const portalDate = (value: string) =>
    new Date(value).toLocaleString(dayjs.locale() === "vi" ? "vi-VN" : "en-US", {
        dateStyle: "medium",
        timeStyle: "short",
    });
