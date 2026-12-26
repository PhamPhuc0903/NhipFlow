import type { ScheduleItem } from "@ticket/shared";
import dayjs, { type Dayjs } from "dayjs";

// Keep SQL calendar dates as strings, rather than converting them across time zones.
export function eventsOnDay(events: ScheduleItem[], day: string) {
    return events.filter((event) => {
        const last = event.extendedProps.dueDate ?? event.extendedProps.startDate;
        return last !== null && event.start <= day && day <= last;
    });
}

export function eventDayLabel(event: ScheduleItem, day: string) {
    const { startDate, dueDate } = event.extendedProps;
    if (day === dueDate) return day === startDate ? "Start & due" : "Due";
    if (day === startDate) return "Start";
    return "Scheduled";
}

export function scheduleTicketPath(id: string, day: string) {
    return "/schedule/tickets/" + id + "?day=" + day;
}

export function parseCalendarDay(value: string | null): Dayjs | null {
    if (!value || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return null;
    const date = dayjs(value);
    return date.isValid() && date.format("YYYY-MM-DD") === value ? date : null;
}
