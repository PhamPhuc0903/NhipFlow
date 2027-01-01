import dayjs from "dayjs";

export const label = (value: string) =>
    value.replace(/_/g, " ").replace(/^./, (s) => s.toUpperCase());
export const choices = (values: readonly string[]) =>
    values.map((value) => ({ value, label: label(value) }));
export const pct = (current: number, total: number) =>
    total > 0 ? Math.round(Math.min(1, current / total) * 100) : 0;
export const formatHours = (minutes: number) => Number((minutes / 60).toFixed(1)) + "h";
export const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
export const monday = () => {
    const now = dayjs();
    return now.subtract((now.day() + 6) % 7, "day").format("YYYY-MM-DD");
};
export const dateLabel = (value: string | null) =>
    value ? dayjs(value).format("DD MMM YYYY") : "Not set";
export const stateColors: Record<string, string> = {
    active: "processing",
    planned: "default",
    on_hold: "orange",
    completed: "green",
    archived: "default",
    on_track: "green",
    at_risk: "orange",
    off_track: "red",
    blocked: "red",
    in_progress: "processing",
};
