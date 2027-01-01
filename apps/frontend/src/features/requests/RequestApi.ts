import type {
    RequestForm,
    RequestFormInput,
    RequestSubmissionInput,
    RequestQueue,
    RequestDetail,
} from "@ticket/shared";
import { request } from "../tickets/TicketApi";

const path = (space: string) => "/requests/spaces/" + space;
export const requestApi = {
    forms: (space: string, signal?: AbortSignal) =>
        request<{ data: RequestForm[] }>(path(space) + "/forms", "GET", undefined, signal).then(
            (r) => r.data,
        ),
    create: (space: string, input: RequestFormInput) =>
        request<{ data: RequestForm }>(path(space) + "/forms", "POST", input).then((r) => r.data),
    edit: (space: string, id: string, input: RequestFormInput & { revision: number }) =>
        request<{ data: RequestForm }>(path(space) + "/forms/" + id, "PUT", input).then(
            (r) => r.data,
        ),
    submit: (space: string, id: string, input: RequestSubmissionInput) =>
        request<{ data: { id: string; ticketId: string; replayed: boolean } }>(
            path(space) + "/forms/" + id + "/submit",
            "POST",
            input,
        ).then((r) => r.data),
    queue: (
        space: string,
        options: { scope: string; state: string; page: number; q: string },
        signal?: AbortSignal,
    ) =>
        request<{ data: RequestQueue }>(
            path(space) +
                "/queue?" +
                new URLSearchParams({ ...options, page: String(options.page) }),
            "GET",
            undefined,
            signal,
        ).then((r) => r.data),
    detail: (space: string, id: string, signal?: AbortSignal) =>
        request<{ data: RequestDetail }>(
            path(space) + "/queue/" + id,
            "GET",
            undefined,
            signal,
        ).then((r) => r.data),
    decide: (
        space: string,
        id: string,
        input: { decision: "approved" | "rejected"; comment: string; step: number },
    ) =>
        request<{ data: RequestDetail }>(
            path(space) + "/queue/" + id + "/decision",
            "POST",
            input,
        ).then((r) => r.data),
    reassign: (space: string, id: string, userId: string, currentApproverId: string) =>
        request<{ data: RequestDetail }>(
            path(space) + "/queue/" + id + "/reassign-approval",
            "POST",
            { userId, currentApproverId },
        ).then((r) => r.data),
    review: (space: string, id: string, reviewed: boolean) =>
        request<{ data: RequestDetail }>(path(space) + "/queue/" + id, "PATCH", { reviewed }).then(
            (r) => r.data,
        ),
};
