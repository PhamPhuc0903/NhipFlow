import {
    FIELD_TYPES,
    type FieldInput,
    type FieldValue,
    type CustomField,
} from "@ticket-management/shared";
import { day, HttpError } from "../../http";

export function fieldInput(input: unknown): FieldInput {
    if (!input || typeof input !== "object" || Array.isArray(input))
        throw new HttpError(400, "Invalid field");
    const b = input as Record<string, unknown>;
    const type = FIELD_TYPES.find((t) => t === b.type);
    if (!type) throw new HttpError(400, "Invalid field type");
    if (typeof b.name !== "string" || !b.name.trim() || [...b.name.trim()].length > 80)
        throw new HttpError(400, "Field name must contain 1–80 characters");
    const raw = b.options ?? [];
    if (
        !Array.isArray(raw) ||
        raw.length > 30 ||
        raw.some((s) => typeof s !== "string" || !s.trim() || [...s.trim()].length > 80)
    )
        throw new HttpError(400, "Use up to 30 options, each 1–80 characters");
    const options = (raw as string[]).map((s) => s.trim());
    if (new Set(options.map((s) => s.toLocaleLowerCase())).size !== options.length)
        throw new HttpError(400, "Duplicate options");
    if (type === "select" ? !options.length : options.length > 0)
        throw new HttpError(
            400,
            type === "select" ? "Add at least one option" : "Only select fields have options",
        );
    return { name: b.name.trim(), type, options };
}
export function fieldValue(field: CustomField, value: unknown): FieldValue {
    if (value === null) return null;
    switch (field.type) {
        case "text":
            if (typeof value === "string" && [...value].length <= 2000) return value;
            break;
        case "number":
            if (typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1e12)
                return value;
            break;
        case "date":
            return day(value, "field date");
        case "select":
            if (typeof value === "string" && field.options.includes(value)) return value;
            break;
        case "checkbox":
            if (typeof value === "boolean") return value;
    }
    throw new HttpError(400, "Invalid value for " + field.type + " field");
}
