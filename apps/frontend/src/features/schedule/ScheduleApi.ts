import type { ScheduleItem } from "@ticket/shared";
import dayjs from "dayjs";

const apiBase = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

function isScheduleItem(item: unknown): item is ScheduleItem {
    if (!item || typeof item !== "object") return false;
    const event = item as Partial<ScheduleItem>;
    return (
        typeof event.id === "string" &&
        typeof event.title === "string" &&
        typeof event.start === "string" &&
        typeof event.end === "string" &&
        typeof event.extendedProps?.priority === "string" &&
        typeof event.extendedProps.status === "string"
    );
}

export async function fetchSchedule(month: string, signal: AbortSignal): Promise<ScheduleItem[]> {
    // The calendar renders six weeks, including days outside the selected month.
    const first = dayjs(month + "-01").startOf("week");
    const query = new URLSearchParams({
        from: first.format("YYYY-MM-DD"),
        to: first.add(41, "day").format("YYYY-MM-DD"),
    });
    const response = await fetch(`${apiBase}/api/schedule?${query}`, {
        credentials: "include",
        signal,
    });
    if (response.status === 401) throw new Error("Cần đăng nhập để xem lịch cá nhân.");
    if (!response.ok) throw new Error("Không tải được lịch.");
    const data: unknown = await response.json();
    if (!Array.isArray(data) || !data.every(isScheduleItem)) {
        throw new Error("Dữ liệu lịch không hợp lệ.");
    }
    return data;
}
