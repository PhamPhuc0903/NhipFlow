import {
    KNOWLEDGE_ACTIONS,
    KNOWLEDGE_KINDS,
    KNOWLEDGE_VIEWS,
    type KnowledgeFields,
} from "@ticket-management/shared";
import { day, HttpError } from "../../http";
import { choice, text } from "../incidents/IncidentPolicy";

export const kindOf = (v: unknown) => choice(v, KNOWLEDGE_KINDS, "article type");
export const viewOf = (v: unknown) => choice(v, KNOWLEDGE_VIEWS, "view");
export const actionOf = (v: unknown) => choice(v, KNOWLEDGE_ACTIONS, "action");
export function fieldsOf(v: Record<string, unknown>): KnowledgeFields {
    if (!Array.isArray(v.tags) || v.tags.length > 10)
        throw new HttpError(400, "Use at most 10 tags");
    const tags = [...new Set(v.tags.map((x) => text(x, "Tag", 40).toLocaleLowerCase()))];
    const reviewDate =
        v.reviewDate == null || v.reviewDate === "" ? null : day(v.reviewDate, "Review date");
    if (reviewDate && (reviewDate < "2000-01-01" || reviewDate > "2100-12-31"))
        throw new HttpError(400, "Review date out of range");
    return {
        title: text(v.title, "Title", 160),
        category: text(v.category, "Category", 80),
        kind: kindOf(v.kind),
        summary: text(v.summary ?? "", "Summary", 500, false),
        body: text(v.body ?? "", "Article body", 12000, false),
        tags,
        reviewDate,
    };
}
export function expectRevision(current: number, supplied: unknown) {
    if (!Number.isInteger(supplied) || Number(supplied) < 1)
        throw new HttpError(400, "Invalid revision");
    if (current !== supplied) throw new HttpError(409, "Article changed. Reload before saving.");
}
export function versionOf(v: unknown) {
    const number = typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v;
    if (typeof number !== "number" || !Number.isInteger(number) || number < 1 || number > 100)
        throw new HttpError(400, "Invalid version");
    return number;
}
export const reasonOf = (v: unknown, required = false) => text(v ?? "", "Reason", 500, required);
export function searchPattern(v: unknown) {
    return "%" + text(v ?? "", "Search", 150, false).replace(/[!%_]/g, (s) => "!" + s) + "%";
}
