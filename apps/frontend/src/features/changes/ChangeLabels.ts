import dayjs from "dayjs";
export const label = (v: string) => v.replace(/_/g, " ").replace(/^./, (s) => s.toUpperCase());
export const options = (items: readonly string[]) =>
    items.map((value) => ({ value, label: label(value) }));
export const date = (v: number | null) =>
    v === null ? "Not planned" : dayjs(v).format("DD MMM YYYY, HH:mm");
