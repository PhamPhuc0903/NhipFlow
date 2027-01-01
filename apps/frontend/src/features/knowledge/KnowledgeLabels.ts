import { KNOWLEDGE_KINDS } from "@ticket/shared";
import dayjs from "dayjs";
export const label = (s: string) =>
    s === "faq" ? "FAQ" : s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
export const kindChoices = KNOWLEDGE_KINDS.map((value) => ({ value, label: label(value) }));
export const stateColor: Record<string, string> = {
    draft: "default",
    in_review: "orange",
    published: "green",
    archived: "default",
};
export const dateLabel = (s: string | null) =>
    s ? dayjs(s).format("DD MMM YYYY") : "Not scheduled";
