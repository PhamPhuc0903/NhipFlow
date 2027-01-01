import type {
    ServiceOperationsReport,
    ServiceRoutingRule,
    ServiceRoutingSettings,
} from "@ticket/shared";
import { request } from "../tickets/TicketApi";

const path = (space: string) => "/portal/spaces/" + space + "/admin";
export const operationsApi = {
    report: (space: string, days: number, form: string | undefined, signal?: AbortSignal) =>
        request<{ data: ServiceOperationsReport }>(
            path(space) +
                "/operations?" +
                new URLSearchParams({ days: String(days), ...(form ? { formId: form } : {}) }),
            "GET",
            undefined,
            signal,
        ).then((r) => r.data),
    settings: (space: string, signal?: AbortSignal) =>
        request<{ data: ServiceRoutingSettings }>(
            path(space) + "/routing",
            "GET",
            undefined,
            signal,
        ).then((r) => r.data),
    save: (space: string, rule: ServiceRoutingRule) =>
        request<{ data: { ok: boolean } }>(path(space) + "/routing/" + rule.formId, "PUT", rule),
};
