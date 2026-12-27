import { createHash } from "node:crypto";

const timezone = "Asia/Ho_Chi_Minh";
const formatter = new Intl.DateTimeFormat("sv-SE", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
});

type GoogleEvent = {
    id?: string;
    status?: string;
    summary?: string;
    description?: string;
    location?: string;
    start?: { date?: string; dateTime?: string };
    end?: { date?: string; dateTime?: string };
};

export function monthRange(month: string) {
    if (!/^[2-9]\d{3}-(0[1-9]|1[0-2])$/.test(month) || month >= "9999-12")
        throw new Error("Invalid month");
    const next = new Date(month + "-01T00:00:00Z");
    next.setUTCMonth(next.getUTCMonth() + 1);
    return {
        timeMin: month + "-01T00:00:00+07:00",
        timeMax: next.toISOString().slice(0, 10) + "T00:00:00+07:00",
    };
}

function dateOnly(value: string | undefined) {
    if (!value || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return null;
    const date = new Date(value + "T00:00:00Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
        ? date
        : null;
}

function timestamp(value: string | undefined) {
    if (!value || !/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date : null;
}

const truncate = (value: unknown, max: number) =>
    typeof value === "string" ? [...value.trim()].slice(0, max).join("") : "";

export function mapGoogleEvent(event: GoogleEvent, subject: string) {
    if (!event || event.status === "cancelled" || typeof event.id !== "string" || !event.id)
        return null;
    const allDay = Boolean(event.start?.date);
    const start = allDay ? dateOnly(event.start?.date) : timestamp(event.start?.dateTime);
    const end = allDay ? dateOnly(event.end?.date) : timestamp(event.end?.dateTime);
    if (!start || !end || end <= start) return null;
    const startsAt = allDay
        ? start.toISOString().slice(0, 10) + " 00:00:00"
        : formatter.format(start);
    if (allDay) end.setUTCDate(end.getUTCDate() - 1);
    const endsAt = allDay ? end.toISOString().slice(0, 10) + " 23:59:59" : formatter.format(end);
    if (
        !/^[1-9]\d{3}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(startsAt) ||
        !/^[1-9]\d{3}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(endsAt)
    )
        return null;
    return {
        externalId:
            "google:" +
            createHash("sha256")
                .update(JSON.stringify([subject, event.id]))
                .digest("hex"),
        title: truncate(event.summary, 1000) || "Untitled event",
        description: truncate(event.description, 10000),
        location: truncate(event.location, 1000),
        startsAt,
        endsAt,
        allDay,
    };
}
