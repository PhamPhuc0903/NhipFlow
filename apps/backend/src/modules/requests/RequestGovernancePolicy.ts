import type {
    BusinessCalendar,
    RequestGovernancePolicy,
    SlaState,
} from "@ticket-management/shared";
import { HttpError, uuid } from "../../http";

const bad = (message: string): never => {
    throw new HttpError(400, message);
};
function obj(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value))
        return bad("Invalid governance settings");
    return value as Record<string, unknown>;
}
function int(value: unknown, minimum: number, maximum: number, label: string) {
    if (!Number.isInteger(value) || Number(value) < minimum || Number(value) > maximum)
        return bad("Invalid " + label);
    return Number(value);
}
function calendar(value: unknown): BusinessCalendar | null {
    if (value === null) return null;
    const c = obj(value);
    const startMinute = int(c.startMinute, 0, 1439, "working start");
    const endMinute = int(c.endMinute, startMinute + 60, 1440, "working end");
    const offsetMinutes = int(c.offsetMinutes, -720, 840, "UTC offset");
    if (offsetMinutes % 15) return bad("Choose a UTC offset in 15 minute increments");
    if (!Array.isArray(c.weekdays) || !c.weekdays.length || c.weekdays.length > 7)
        return bad("Choose working days");
    const weekdays = c.weekdays.map((n) => int(n, 1, 7, "weekday")).sort((a, b) => a - b);
    if (new Set(weekdays).size !== weekdays.length) return bad("Duplicate working day");
    if (!Array.isArray(c.holidays) || c.holidays.length > 60)
        return bad("Choose at most 60 holidays");
    const holidays = c.holidays
        .map((v) => {
            if (typeof v !== "string" || !/^20\d{2}-\d{2}-\d{2}$/.test(v))
                return bad("Invalid holiday");
            const d = new Date(v + "T00:00:00Z");
            if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== v)
                return bad("Invalid holiday");
            return v;
        })
        .sort();
    if (new Set(holidays).size !== holidays.length) return bad("Duplicate holiday");
    return { offsetMinutes, weekdays, startMinute, endMinute, holidays };
}
export const emptyPolicy = (): RequestGovernancePolicy => ({ approverIds: [], sla: null });
export function parseGovernance(value: unknown): RequestGovernancePolicy {
    const v = obj(value);
    if (!Array.isArray(v.approverIds) || v.approverIds.length > 5)
        return bad("Choose up to five sequential approvers");
    const approverIds = v.approverIds.map((id) => uuid(id, "approver"));
    if (new Set(approverIds).size !== approverIds.length) return bad("Approvers must be distinct");
    if (v.sla === null) return { approverIds, sla: null };
    const s = obj(v.sla);
    const responseMinutes = int(s.responseMinutes, 15, 10080, "response minutes (15–10080)");
    const resolutionMinutes = int(
        s.resolutionMinutes,
        responseMinutes,
        20160,
        "resolution minutes",
    );
    const warningMinutes = int(s.warningMinutes, 1, responseMinutes - 1, "warning minutes");
    return {
        approverIds,
        sla: {
            responseMinutes,
            resolutionMinutes,
            warningMinutes,
            escalationUserId:
                s.escalationUserId === null ? null : uuid(s.escalationUserId, "escalation contact"),
            calendar: calendar(s.calendar),
        },
    };
}

const MINUTE = 60000;
const DAY = 86400000;
/** Walk local calendar days using a fixed UTC offset. Count only minutes in working windows. */
export function addBusinessMinutes(
    start: number,
    minutes: number,
    c: BusinessCalendar | null,
): number {
    if (!c || minutes === 0) return start + minutes * MINUTE;
    const shift = c.offsetMinutes * MINUTE;
    const local = start + shift;
    let day = Math.floor(local / DAY) * DAY;
    let left = minutes * MINUTE;
    const holidays = new Set(c.holidays);
    // Policy bounds (>=1 h/week, max 60 holidays and 20160 min) bound the search.
    for (let i = 0; i < 4000; i++, day += DAY) {
        const d = new Date(day);
        if (!c.weekdays.includes(d.getUTCDay() || 7) || holidays.has(d.toISOString().slice(0, 10)))
            continue;
        const from = Math.max(local, day + c.startMinute * MINUTE);
        const to = day + c.endMinute * MINUTE;
        if (to <= from) continue;
        if (left <= to - from) return from + left - shift;
        left -= to - from;
    }
    throw new Error("Business calendar search exceeded limit");
}

export function clockState(
    due: number,
    warning: number,
    finished: number | null,
    rejected: boolean,
    now: number,
): SlaState {
    if (finished !== null) return finished <= due ? "met" : "missed";
    if (rejected) return "cancelled";
    return now > due ? "breached" : now >= warning ? "at risk" : "running";
}
