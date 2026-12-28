import type { Ticket } from "./ticket";

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_ATTACHMENT_COUNT = 10;
export const MAX_TICKET_ATTACHMENT_BYTES = 25 * 1024 * 1024;
export const ATTACHMENT_EXTENSIONS = [
    "pdf",
    "png",
    "jpg",
    "jpeg",
    "webp",
    "txt",
    "csv",
    "docx",
    "xlsx",
    "pptx",
] as const;
export interface TicketAttachment {
    id: string;
    name: string;
    size: number;
    uploadedBy: string;
    uploadedAt: string;
}

export const FIELD_TYPES = ["text", "number", "date", "select", "checkbox"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export type FieldValue = string | number | boolean | null;
export interface FieldInput {
    name: string;
    type: FieldType;
    options: string[];
}
export interface CustomField extends FieldInput {
    id: string;
}
export interface TicketCustomField extends CustomField {
    value: FieldValue;
}
export interface TimelineEdge {
    ticketId: string;
    blockerId: string;
}
export interface TimelineData {
    today: string;
    tickets: Ticket[];
    dependencies: TimelineEdge[];
}

const DAY_MS = 86400000;
// ISO date-only calculations are timezone independent.
export function calendarIndex(date: string) {
    return Date.parse(date + "T00:00:00Z") / DAY_MS;
}
export function calendarDay(index: number) {
    return new Date(index * DAY_MS).toISOString().slice(0, 10);
}
export function timelineSpan(
    ticket: Pick<Ticket, "startDate" | "endDate">,
    first: string,
    days: number,
) {
    const start = ticket.startDate ?? ticket.endDate;
    const end = ticket.endDate ?? ticket.startDate;
    if (!start || !end || start > end || days <= 0) return null;
    const left = calendarIndex(start) - calendarIndex(first);
    const right = calendarIndex(end) - calendarIndex(first);
    if (!Number.isFinite(left) || !Number.isFinite(right) || right < 0 || left >= days) return null;
    return {
        start: Math.max(0, left),
        end: Math.min(days - 1, right),
        milestone: !ticket.startDate || !ticket.endDate,
        clippedStart: left < 0,
        clippedEnd: right >= days,
    };
}
