import {
    MILESTONE_STATES,
    PORTFOLIO_HEALTH,
    PORTFOLIO_STATES,
    calendarIndex,
    type AllocationFields,
    type GoalFields,
    type MilestoneFields,
    type PortfolioFields,
} from "@ticket-management/shared";
import { day, HttpError, uuid } from "../../http";

function text(v: unknown, label: string, max: number, optional = false) {
    if (typeof v !== "string" || (!optional && !v.trim()) || [...v.trim()].length > max)
        throw new HttpError(
            400,
            label + " must contain " + (optional ? "0" : "1") + " to " + max + " characters",
        );
    return v.trim();
}
function choice<T extends string>(v: unknown, allowed: readonly T[], label: string): T {
    if (typeof v !== "string" || !allowed.includes(v as T))
        throw new HttpError(400, "Invalid " + label);
    return v as T;
}
function date(v: unknown, label: string) {
    const d = day(v, label);
    if (d < "2000-01-01" || d > "2100-12-31") throw new HttpError(400, label + " is out of range");
    return d;
}
function optionalDate(v: unknown, label: string) {
    return v == null || v === "" ? null : date(v, label);
}
function numeric(v: unknown, label: string, min: number, max: number, integer = true) {
    if (
        typeof v !== "number" ||
        !Number.isFinite(v) ||
        v < min ||
        v > max ||
        (integer ? !Number.isInteger(v) : Math.abs(v * 100 - Math.round(v * 100)) > 0.00001)
    )
        throw new HttpError(400, "Invalid " + label);
    return v;
}
export function revision(v: unknown) {
    return numeric(v, "revision", 0, 4294967294);
}
export function expectRevision(current: number, supplied: unknown) {
    if (revision(supplied) !== current)
        throw new HttpError(409, "This record changed. Refresh and try again.");
}
export function portfolioFields(v: Record<string, unknown>): PortfolioFields {
    return {
        name: text(v.name, "Portfolio name", 150),
        description: text(v.description ?? "", "Description", 2000, true),
        status: choice(v.status, PORTFOLIO_STATES, "status"),
        health: choice(v.health, PORTFOLIO_HEALTH, "health"),
        leadId: v.leadId == null || v.leadId === "" ? null : uuid(v.leadId, "lead"),
        targetDate: optionalDate(v.targetDate, "Target date"),
    };
}
export function goalFields(v: Record<string, unknown>): GoalFields {
    return {
        title: text(v.title, "Goal title", 150),
        unit: text(v.unit, "Unit", 30),
        target: numeric(v.target, "target", 0.01, 1000000000, false),
        current: numeric(v.current, "current value", 0, 1000000000, false),
        targetDate: optionalDate(v.targetDate, "Target date"),
    };
}
export function milestoneFields(v: Record<string, unknown>): MilestoneFields {
    return {
        title: text(v.title, "Milestone title", 150),
        dueDate: date(v.dueDate, "Due date"),
        status: choice(v.status, MILESTONE_STATES, "milestone status"),
    };
}
export function capacityMinutes(v: unknown) {
    return numeric(v, "weekday capacity (minutes)", 0, 1440);
}
export function allocationFields(v: Record<string, unknown>): AllocationFields {
    const startDate = date(v.startDate, "Start date");
    const endDate = date(v.endDate, "End date");
    if (endDate < startDate || calendarIndex(endDate) - calendarIndex(startDate) >= 366)
        throw new HttpError(400, "Allocation must span 1 to 366 calendar days");
    return {
        spaceId: uuid(v.spaceId, "Space"),
        memberId: uuid(v.memberId, "Member"),
        startDate,
        endDate,
        dailyMinutes: numeric(v.dailyMinutes, "allocated minutes per weekday", 1, 1440),
        note: text(v.note ?? "", "Allocation note", 500, true),
    };
}
export function weekStart(v: unknown) {
    const d = date(v, "Week start");
    if (d > "2100-12-25") throw new HttpError(400, "Week is out of range");
    return d;
}
