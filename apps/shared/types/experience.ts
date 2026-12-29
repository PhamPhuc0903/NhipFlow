import { calendarIndex } from "./projecttools";
import type { Status, WorkspaceMember } from "./ticket";

export const DASHBOARD_WIDGETS = [
    "progress",
    "upcoming",
    "assigned",
    "spaces",
    "priority",
    "overdue",
    "planning",
] as const;
export type DashboardWidget = (typeof DASHBOARD_WIDGETS)[number];
export interface DashboardLayout {
    order: DashboardWidget[];
    hidden: DashboardWidget[];
}
export function defaultDashboardLayout(): DashboardLayout {
    return { order: [...DASHBOARD_WIDGETS], hidden: ["priority", "overdue", "planning"] };
}
export function validDashboardLayout(value: unknown): value is DashboardLayout {
    if (!value || typeof value !== "object") return false;
    const { order, hidden } = value as DashboardLayout;
    return (
        Array.isArray(order) &&
        order.length === DASHBOARD_WIDGETS.length &&
        new Set(order).size === order.length &&
        order.every((id) => DASHBOARD_WIDGETS.includes(id)) &&
        Array.isArray(hidden) &&
        hidden.length < order.length &&
        new Set(hidden).size === hidden.length &&
        hidden.every((id) => DASHBOARD_WIDGETS.includes(id))
    );
}

export interface SearchHit {
    kind: "ticket" | "page" | "space";
    id: string;
    title: string;
    spaceName: string;
}
export interface WorkloadTicket {
    id: string;
    title: string;
    status: Status;
    startDate: string | null;
    endDate: string | null;
    estimateMinutes: number | null;
    minutes: number;
    issue: "undated" | "unestimated" | "both" | null;
}
export interface WorkloadRow {
    member: WorkspaceMember | null;
    dailyCapacity: number;
    days: number[];
    tickets: WorkloadTicket[];
}
export interface WorkloadData {
    start: string;
    dates: string[];
    canManage: boolean;
    rows: WorkloadRow[];
    unassigned: WorkloadRow;
    totals: {
        plannedTickets: number;
        unplannedTickets: number;
        unassignedTickets: number;
        plannedMinutes: number;
    };
}

// UTC calendar indexes avoid local DST differences.
export function workday(index: number) {
    const weekday = (((index + 4) % 7) + 7) % 7;
    return weekday >= 1 && weekday <= 5;
}
function countWorkdays(first: number, last: number) {
    const length = last - first + 1;
    const whole = Math.floor(length / 7) * 5;
    let rest = 0;
    for (let i = 0; i < length % 7; i++) if (workday(first + i)) rest++;
    return whole + rest;
}
// Allocate the TOTAL estimate over the original span, not the selected week.
// Single-date tickets use that date; weekend-only plans use actual calendar days.
export function plannedMinutes(
    startDate: string | null,
    endDate: string | null,
    estimate: number,
    assignees: number,
    date: string,
) {
    const first = calendarIndex(startDate ?? endDate ?? "");
    const last = calendarIndex(endDate ?? startDate ?? "");
    const current = calendarIndex(date);
    if (
        !Number.isFinite(first) ||
        !Number.isFinite(last) ||
        first > last ||
        current < first ||
        current > last
    )
        return 0;
    const weekdays = countWorkdays(first, last);
    if (weekdays && !workday(current)) return 0;
    return estimate / (weekdays || last - first + 1) / Math.max(1, assignees);
}
