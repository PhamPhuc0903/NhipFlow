import {
    CHANGE_TYPES,
    CHANGE_RISKS,
    type ChangeFields,
    type ReleaseFields,
    type ChangeState,
    type ReleaseState,
} from "@ticket-management/shared";
import type { RowDataPacket } from "mysql2/promise";
import { HttpError, uuid } from "../../http";
import { choice, text } from "../incidents/IncidentPolicy";
import { isManager } from "../integrations/IntegrationAccess";
import { canWrite } from "../incidents/IncidentService";

export function epoch(v: unknown, label: string): number | null {
    if (v === undefined || v === null) return null;
    if (
        typeof v !== "number" ||
        !Number.isSafeInteger(v) ||
        v < Date.UTC(2000, 0, 1) ||
        v >= Date.UTC(2101, 0, 1)
    )
        throw new HttpError(400, "Invalid " + label + " (UTC milliseconds)");
    return v;
}
export function changeFields(v: Record<string, unknown>): ChangeFields {
    const startMs = epoch(v.startMs, "window start"),
        endMs = epoch(v.endMs, "window end");
    if (
        (startMs === null) !== (endMs === null) ||
        (startMs !== null &&
            endMs !== null &&
            (endMs <= startMs || endMs - startMs > 31 * 86400000))
    )
        throw new HttpError(400, "Choose a complete increasing window of at most 31 days");
    return {
        title: text(v.title, "Title", 200),
        description: text(v.description ?? "", "Description", 4000, false),
        type: choice(v.type, CHANGE_TYPES, "change type"),
        risk: choice(v.risk, CHANGE_RISKS, "risk"),
        ownerId: uuid(v.ownerId, "Owner"),
        implementation: text(v.implementation ?? "", "Implementation plan", 4000, false),
        validation: text(v.validation ?? "", "Validation plan", 4000, false),
        rollback: text(v.rollback ?? "", "Rollback plan", 4000, false),
        startMs,
        endMs,
    };
}
export function releaseFields(v: Record<string, unknown>): ReleaseFields {
    const version = text(v.version, "Version", 80);
    if (!/^[A-Za-z0-9][A-Za-z0-9._+-]{0,79}$/.test(version))
        throw new HttpError(400, "Use a version or tag without spaces or slashes");
    const commit = text(v.commit ?? "", "Commit SHA", 40, false).toLowerCase();
    if (commit && !/^[0-9a-f]{40}$/.test(commit))
        throw new HttpError(400, "Use the full 40-character Git commit SHA");
    const repository =
        v.repository === null || v.repository === undefined || v.repository === ""
            ? null
            : text(v.repository, "Repository", 150);
    if (repository && !/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/.test(repository))
        throw new HttpError(400, "Invalid GitHub repository");
    return {
        version,
        title: text(v.title, "Title", 200),
        notes: text(v.notes ?? "", "Release notes", 8000, false),
        ownerId: uuid(v.ownerId, "Owner"),
        repository,
        commit,
        plannedMs: epoch(v.plannedMs, "release date"),
    };
}
export function changeActions(
    r: RowDataPacket,
    user: string,
    role: string,
    linked: boolean,
): ChangeState[] {
    if (linked) return [];
    const write = canWrite(role, r.owner_id, user);
    if (r.status === "review" && isManager(role) && r.creator_id !== user && r.owner_id !== user)
        return ["approved", "rejected", "cancelled"];
    if (!write) return [];
    switch (r.status) {
        case "draft":
            return ["review", "cancelled"];
        case "review":
            return ["draft", "cancelled"];
        case "rejected":
            return ["draft", "cancelled"];
        case "approved":
            return ["scheduled", "draft", "cancelled"];
        case "scheduled":
            return ["implementing", "draft", "cancelled"];
        case "implementing":
            return ["completed", "failed"];
        case "completed":
        case "failed":
            return ["rolled_back"];
        default:
            return [];
    }
}
export function changeEditable(r: RowDataPacket, user: string, role: string, linked: boolean) {
    return !linked && r.status === "draft" && canWrite(role, r.owner_id, user);
}
export function releaseActions(r: RowDataPacket, user: string, role: string): ReleaseState[] {
    if (!canWrite(role, r.owner_id, user)) return [];
    if (r.status === "draft") return isManager(role) ? ["ready", "cancelled"] : ["cancelled"];
    if (["ready", "staged"].includes(r.status) && isManager(role)) return ["cancelled"];
    return [];
}
export function readyChange(r: RowDataPacket) {
    if (
        !r.owner_id ||
        !r.description.trim() ||
        !r.implementation.trim() ||
        !r.validation_plan.trim() ||
        !r.rollback_plan.trim() ||
        r.start_ms == null ||
        r.end_ms == null
    )
        throw new HttpError(
            409,
            "Complete the description, owner, implementation, validation, rollback and planned window first",
        );
}
