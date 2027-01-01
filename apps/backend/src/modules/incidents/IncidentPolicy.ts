import {
    CASE_KINDS,
    CASE_SEVERITIES,
    INCIDENT_STATES,
    PROBLEM_STATES,
    type CaseFields,
    type CaseKind,
    type CaseState,
    type CasePostmortem,
} from "@ticket-management/shared";
import { HttpError, uuid } from "../../http";
import { revision } from "../requests/RequestValidation";

export function object(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value))
        throw new HttpError(400, "Expected an object");
    return value as Record<string, unknown>;
}
export function text(value: unknown, label: string, max: number, required = true): string {
    if (typeof value !== "string" || [...value.trim()].length > max || (required && !value.trim()))
        throw new HttpError(
            400,
            label + " must contain " + (required ? "1 to " : "at most ") + max + " characters",
        );
    return value.trim();
}
export function choice<T extends string>(value: unknown, options: readonly T[], label: string): T {
    if (!options.includes(value as T)) throw new HttpError(400, "Invalid " + label);
    return value as T;
}
export const kindOf = (v: unknown) => choice(v, CASE_KINDS, "record type");
export const stateOf = (kind: CaseKind, v: unknown): CaseState =>
    choice(v, kind === "incident" ? INCIDENT_STATES : PROBLEM_STATES, "status");
export const severityOf = (v: unknown) => choice(v, CASE_SEVERITIES, "severity");
export function fieldsOf(v: Record<string, unknown>, kind: CaseKind): CaseFields {
    return {
        title: text(v.title, "Title", 200),
        summary: text(v.summary ?? "", "Summary", 4000, false),
        severity: severityOf(v.severity),
        ownerId: uuid(v.ownerId, "Owner"),
        rootCause: kind === "problem" ? text(v.rootCause ?? "", "Root cause", 4000, false) : "",
        workaround: kind === "problem" ? text(v.workaround ?? "", "Workaround", 4000, false) : "",
    };
}
export function assertRevision(current: number, v: unknown) {
    if (revision(v) !== current)
        throw new HttpError(409, "Record changed. Reload before saving again.");
}
export function transition(kind: CaseKind, from: CaseState, to: CaseState, rootCause: string) {
    if (from === to) throw new HttpError(400, "Choose a different status");
    const allowed: Partial<Record<CaseState, CaseState[]>> =
        kind === "incident"
            ? {
                  investigating: ["identified", "monitoring", "resolved"],
                  identified: ["investigating", "monitoring", "resolved"],
                  monitoring: ["investigating", "identified", "resolved"],
                  resolved: ["investigating"],
              }
            : {
                  open: ["investigating"],
                  investigating: ["open", "known_error", "resolved"],
                  known_error: ["investigating", "resolved"],
                  resolved: ["investigating"],
              };
    if (!(allowed[from] ?? []).includes(to))
        throw new HttpError(409, "Invalid lifecycle transition");
    if (kind === "problem" && (to === "known_error" || to === "resolved") && !rootCause.trim())
        throw new HttpError(
            409,
            "Document the root cause before marking a problem as known or resolved",
        );
}
export function postmortemOf(v: unknown, publish: boolean): CasePostmortem {
    const p = object(v);
    return {
        impact: text(p.impact, "Impact", 4000, publish),
        rootCause: text(p.rootCause, "Root cause", 4000, publish),
        resolution: text(p.resolution, "Resolution", 4000, publish),
        lessons: text(p.lessons, "Lessons learned", 4000, publish),
        prevention: text(p.prevention, "Prevention", 4000, publish),
    };
}
