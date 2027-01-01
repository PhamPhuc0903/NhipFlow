import { createHash } from "node:crypto";
import {
    PRIORITIES,
    type RequestField,
    type RequestFormInput,
    type RequestSubmissionInput,
    type RequestAnswer,
} from "@ticket-management/shared";
import { HttpError, uuid } from "../../http";
import { parseGovernance } from "./RequestGovernancePolicy";

function record(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value))
        throw new HttpError(400, "Expected an object");
    return value as Record<string, unknown>;
}
function text(value: unknown, label: string, max: number, required = true): string {
    if (typeof value !== "string" || [...value.trim()].length > max || (required && !value.trim()))
        throw new HttpError(
            400,
            label + " must contain " + (required ? "1 to " : "at most ") + max + " characters",
        );
    return value.trim();
}
export function revision(value: unknown) {
    if (!Number.isInteger(value) || Number(value) < 1 || Number(value) >= 4294967295)
        throw new HttpError(400, "Invalid form revision");
    return Number(value);
}
export function parseForm(value: unknown): RequestFormInput {
    const v = record(value);
    const priority = PRIORITIES.find((p) => p === v.priority);
    if (!priority || typeof v.enabled !== "boolean")
        throw new HttpError(400, "Invalid form settings");
    if (!Array.isArray(v.fields) || v.fields.length > 10)
        throw new HttpError(400, "Choose at most 10 questions");
    const fields: RequestField[] = v.fields.map((value) => {
        const f = record(value);
        if (
            (f.kind !== "text" && f.kind !== "textarea" && f.kind !== "select") ||
            typeof f.required !== "boolean"
        )
            throw new HttpError(400, "Invalid question type");
        if (!Array.isArray(f.options) || f.options.length > 12)
            throw new HttpError(400, "Choose at most 12 options per question");
        const options = f.kind === "select" ? f.options.map((o) => text(o, "Option", 80)) : [];
        if (
            f.kind === "select" &&
            (!options.length ||
                new Set(options.map((o) => o.toLowerCase())).size !== options.length)
        )
            throw new HttpError(400, "Provide distinct options for each selection question");
        return {
            id: uuid(f.id, "question ID"),
            label: text(f.label, "Question", 80),
            kind: f.kind,
            required: f.required,
            options,
        };
    });
    if (
        new Set(fields.map((f) => f.id)).size !== fields.length ||
        new Set(fields.map((f) => f.label.toLowerCase())).size !== fields.length
    )
        throw new HttpError(400, "Questions must have distinct IDs and labels");
    return {
        name: text(v.name, "Form name", 120),
        description: text(v.description, "Form instructions", 1000, false),
        reviewerId: uuid(v.reviewerId, "reviewer"),
        priority,
        enabled: v.enabled,
        fields,
        ...(v.governance === undefined ? {} : { governance: parseGovernance(v.governance) }),
    };
}
export function parseSubmission(value: unknown): RequestSubmissionInput {
    const v = record(value),
        rawAnswers = record(v.answers);
    if (Object.keys(rawAnswers).length > 10) throw new HttpError(400, "Too many answers");
    const answers = Object.fromEntries(
        Object.entries(rawAnswers)
            .map(([k, v]) => [uuid(k, "question ID"), text(v, "Answer", 1000, false)])
            .sort(([a], [b]) => a.localeCompare(b)),
    );
    return {
        requestKey: uuid(v.requestKey, "request key"),
        revision: revision(v.revision),
        title: text(v.title, "Request title", 200),
        description: text(v.description, "Description", 4000, false),
        answers,
    };
}
export function submissionHash(input: RequestSubmissionInput) {
    return createHash("sha256")
        .update(JSON.stringify([input.revision, input.title, input.description, input.answers]))
        .digest("hex");
}
export function validateAnswers(
    fields: RequestField[],
    input: RequestSubmissionInput,
): RequestAnswer[] {
    if (Object.keys(input.answers).some((id) => !fields.some((f) => f.id === id)))
        throw new HttpError(400, "Unknown question");
    return fields.map((f) => {
        const value = input.answers[f.id] ?? "";
        if (f.required && !value) throw new HttpError(400, "Answer required: " + f.label);
        if (value && f.kind === "select" && !f.options.includes(value))
            throw new HttpError(400, "Choose a valid option: " + f.label);
        return { label: f.label, value };
    });
}
