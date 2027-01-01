import type {
    KnowledgeAction,
    KnowledgeDetail,
    KnowledgeFields,
    KnowledgeList,
    KnowledgeVersion,
    KnowledgeView,
} from "@ticket/shared";
import { request } from "../tickets/TicketApi";
const base = (space: string) => "/knowledge/spaces/" + space;
const article = (space: string, id: string) => base(space) + "/articles/" + id;
const get = <T>(path: string, signal?: AbortSignal) =>
    request<{ data: T }>(path, "GET", undefined, signal).then((r) => r.data);
const mutate = <T>(path: string, method: string, body: unknown) =>
    request<{ data: T }>(path, method, body).then((r) => r.data);
export const knowledgeApi = {
    list: (
        space: string,
        view: KnowledgeView,
        q: string,
        kind: string,
        page: number,
        reviewDue: boolean,
        signal?: AbortSignal,
    ) =>
        get<KnowledgeList>(
            base(space) +
                "?" +
                new URLSearchParams({
                    view,
                    q,
                    kind,
                    page: String(page),
                    reviewDue: String(reviewDue),
                }),
            signal,
        ),
    detail: (space: string, id: string, mode: "published" | "editorial", signal?: AbortSignal) =>
        get<KnowledgeDetail>(article(space, id) + "?mode=" + mode, signal),
    create: (space: string, f: KnowledgeFields) =>
        mutate<KnowledgeDetail>(base(space) + "/articles", "POST", f),
    edit: (space: string, id: string, f: KnowledgeFields, revision: number) =>
        mutate<KnowledgeDetail>(article(space, id), "PATCH", { ...f, revision }),
    action: (
        space: string,
        id: string,
        revision: number,
        action: KnowledgeAction,
        reason: string,
        version?: number,
    ) =>
        mutate<KnowledgeDetail>(article(space, id) + "/actions", "POST", {
            revision,
            action,
            reason,
            version,
        }),
    version: (space: string, id: string, v: number, signal?: AbortSignal) =>
        get<KnowledgeFields & KnowledgeVersion>(article(space, id) + "/versions/" + v, signal),
    bookmark: (space: string, id: string, saved: boolean) =>
        mutate<KnowledgeDetail>(article(space, id) + "/bookmark", "PUT", { saved }),
    feedback: (space: string, id: string, version: number, helpful: boolean | null) =>
        mutate<KnowledgeDetail>(article(space, id) + "/feedback", "PUT", { version, helpful }),
    portalDraft: (space: string, id: string, version: number) =>
        mutate<{ portalArticleId: string }>(article(space, id) + "/portal-draft", "POST", {
            version,
            confirm: true,
        }),
};
