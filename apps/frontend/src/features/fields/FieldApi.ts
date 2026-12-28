import type { CustomField, FieldInput, FieldValue, TicketCustomField } from "@ticket/shared";
import { request } from "../tickets/TicketApi";
const space = (id: string, field?: string) => "/fields/spaces/" + id + (field ? "/" + field : "");
const ticket = (id: string, field?: string) => "/fields/tickets/" + id + (field ? "/" + field : "");
export const fieldApi = {
    definitions: (id: string, signal?: AbortSignal) =>
        request<{ data: CustomField[] }>(space(id), "GET", undefined, signal).then((r) => r.data),
    save: (id: string, input: FieldInput, field?: string) =>
        request<{ data: CustomField[] }>(space(id, field), field ? "PATCH" : "POST", input).then(
            (r) => r.data,
        ),
    remove: (id: string, field: string) =>
        request<{ data: CustomField[] }>(space(id, field), "DELETE").then((r) => r.data),
    values: (id: string, signal?: AbortSignal) =>
        request<{ data: TicketCustomField[] }>(ticket(id), "GET", undefined, signal).then(
            (r) => r.data,
        ),
    set: (id: string, field: string, value: FieldValue) =>
        request<{ data: TicketCustomField[] }>(ticket(id, field), "PUT", { value }).then(
            (r) => r.data,
        ),
};
