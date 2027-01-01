import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type {
    ChangeDetail,
    ChangeSummary,
    ReleaseDetail,
    ReleaseSummary,
    ChangeLinkType,
} from "@ticket-management/shared";
import { HttpError } from "../../http";
import { activeOwner, canWrite, visibleTicket } from "../incidents/IncidentService";
import { isManager } from "../integrations/IntegrationAccess";
import { changeActions, changeEditable, releaseActions, readyChange } from "./ChangePolicy";

export const tables = { change: "change_records", release: "release_records" } as const;
export type RecordKind = keyof typeof tables;
export const links = {
    inventory: ["change_inventory", "item_id", "inventory_items"],
    ticket: ["change_tickets", "ticket_id", "tickets"],
    case: ["change_cases", "case_id", "incident_cases"],
} as const;
export const select = (kind: RecordKind) =>
    "SELECT r.*,u.full_name owner_name,DATE_FORMAT(r.updated_at,'%Y-%m-%dT%H:%i:%s') updated_iso FROM " +
    tables[kind] +
    " r LEFT JOIN users u ON u.id=r.owner_id";
const nullableNumber = (v: unknown) => (v == null ? null : Number(v));
export function changeSummary(r: RowDataPacket): ChangeSummary {
    return {
        id: r.id,
        title: r.title,
        type: r.type,
        risk: r.risk,
        status: r.status,
        ownerId: r.owner_id,
        ownerName: r.owner_name,
        startMs: nullableNumber(r.start_ms),
        endMs: nullableNumber(r.end_ms),
        revision: Number(r.revision),
        updatedAt: r.updated_iso,
    };
}
export function releaseSummary(r: RowDataPacket): ReleaseSummary {
    return {
        id: r.id,
        version: r.version,
        title: r.title,
        status: r.status,
        ownerId: r.owner_id,
        ownerName: r.owner_name,
        repository: r.repository,
        commit: r.commit_sha,
        plannedMs: nullableNumber(r.planned_ms),
        revision: Number(r.revision),
        updatedAt: r.updated_iso,
    };
}
export async function record(db: PoolConnection, kind: RecordKind, space: string, id: string) {
    const [[r]] = await db.execute<RowDataPacket[]>(
        select(kind) + " WHERE r.workspace_id=? AND r.id=?",
        [space, id],
    );
    if (!r) throw new HttpError(404, "Record not found");
    return r;
}
export async function attached(db: PoolConnection, id: string) {
    const [[r]] = await db.execute<RowDataPacket[]>(
        "SELECT 1 found FROM release_change_links l JOIN release_records r ON r.id=l.release_id WHERE l.change_id=? AND r.status<>'cancelled' LIMIT 1",
        [id],
    );
    return !!r;
}
export async function event(
    db: PoolConnection,
    kind: RecordKind,
    id: string,
    user: string,
    name: string,
    note: string,
) {
    await db.execute(
        "INSERT INTO " + kind + "_events(" + kind + "_id,actor_id,event,note) VALUES (?,?,?,?)",
        [id, user, name, note],
    );
}
export async function history(db: PoolConnection, kind: RecordKind, id: string, page: number) {
    const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT CAST(e.id AS CHAR) id,e.event,e.note,u.full_name actorName,DATE_FORMAT(e.created_at,'%Y-%m-%dT%H:%i:%s') createdAt FROM " +
            kind +
            "_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e." +
            kind +
            "_id=? ORDER BY e.id DESC LIMIT 51 OFFSET ?",
        [id, (page - 1) * 50],
    );
    return {
        items: rows.slice(0, 50).map((r) => ({
            id: r.id,
            event: r.event,
            note: r.note,
            actorName: r.actorName,
            createdAt: r.createdAt,
        })),
        hasMore: rows.length > 50,
    };
}
export async function targetVisible(
    db: PoolConnection,
    space: string,
    user: string,
    type: ChangeLinkType,
    id: string,
    adding = false,
) {
    if (type === "ticket") return visibleTicket(db, space, user, id);
    const [[r]] = await db.execute<RowDataPacket[]>(
        "SELECT status FROM " + links[type][2] + " WHERE workspace_id=? AND id=?",
        [space, id],
    );
    if (!r) throw new HttpError(404, "Related record not found");
    if (adding && type === "inventory" && r.status === "retired")
        throw new HttpError(409, "Cannot link retired inventory");
}
export async function checkInventory(db: PoolConnection, r: RowDataPacket) {
    const [[retired]] = await db.execute<RowDataPacket[]>(
        "SELECT 1 FROM change_inventory l JOIN inventory_items i ON i.id=l.item_id WHERE l.change_id=? AND i.status='retired' LIMIT 1",
        [r.id],
    );
    if (retired) throw new HttpError(409, "A linked inventory item is retired");
}
export async function checkWindow(db: PoolConnection, r: RowDataPacket) {
    await checkInventory(db, r);
    const [[conflict]] = await db.execute<RowDataPacket[]>(
        "SELECT c.title FROM change_inventory a JOIN change_inventory b ON a.item_id=b.item_id JOIN change_records c ON c.id=b.change_id WHERE a.change_id=? AND c.workspace_id=? AND c.id<>? AND c.status IN ('scheduled','implementing') AND c.start_ms<? AND c.end_ms>? LIMIT 1",
        [r.id, r.workspace_id, r.id, r.end_ms, r.start_ms],
    );
    if (conflict) throw new HttpError(409, "Overlapping inventory change: " + conflict.title);
}
export async function changeDetail(
    db: PoolConnection,
    space: string,
    id: string,
    user: string,
    role: string,
): Promise<ChangeDetail> {
    const r = await record(db, "change", space, id),
        linked = await attached(db, id);
    const [inventory] = await db.execute<RowDataPacket[]>(
        "SELECT i.id,CONCAT(i.code,' · ',i.name) title,i.status,i.kind FROM change_inventory l JOIN inventory_items i ON i.id=l.item_id WHERE l.change_id=? AND i.workspace_id=? ORDER BY i.name",
        [id, space],
    );
    const [tickets] = await db.execute<RowDataPacket[]>(
        "SELECT t.id,t.title,t.status,'ticket' kind FROM change_tickets l JOIN tickets t ON t.id=l.ticket_id WHERE l.change_id=? AND t.workspace_id=? AND t.deleted_at IS NULL AND tm_can_view_ticket(t.id,?)=1 ORDER BY t.title",
        [id, space, user],
    );
    const [cases] = await db.execute<RowDataPacket[]>(
        "SELECT c.id,c.title,c.status,c.kind FROM change_cases l JOIN incident_cases c ON c.id=l.case_id WHERE l.change_id=? AND c.workspace_id=? ORDER BY c.title",
        [id, space],
    );
    const [releases] = await db.execute<RowDataPacket[]>(
        "SELECT r.id,r.version,r.status FROM release_change_links l JOIN release_records r ON r.id=l.release_id WHERE l.change_id=? AND r.workspace_id=? ORDER BY r.updated_at DESC",
        [id, space],
    );
    const [[reviewer]] = await db.execute<RowDataPacket[]>(
        "SELECT full_name FROM users WHERE id=?",
        [r.reviewer_id],
    );
    const h = await history(db, "change", id, 1);
    return {
        ...changeSummary(r),
        description: r.description,
        implementation: r.implementation,
        validation: r.validation_plan,
        rollback: r.rollback_plan,
        creatorId: r.creator_id,
        reviewerName: reviewer?.full_name ?? null,
        decisionNote: r.decision_note,
        canEdit: changeEditable(r, user, role, linked),
        actions: changeActions(r, user, role, linked),
        links: [
            ...inventory.map((x) => ({
                id: x.id,
                title: x.title,
                status: x.status,
                kind: x.kind,
                type: "inventory" as const,
            })),
            ...tickets.map((x) => ({
                id: x.id,
                title: x.title,
                status: x.status,
                kind: x.kind,
                type: "ticket" as const,
            })),
            ...cases.map((x) => ({
                id: x.id,
                title: x.title,
                status: x.status,
                kind: x.kind,
                type: "case" as const,
            })),
        ],
        releases: releases.map((x) => ({ id: x.id, version: x.version, status: x.status })),
        events: h.items,
        eventsMore: h.hasMore,
    };
}
export async function releaseChanges(db: PoolConnection, space: string, id: string) {
    const [rows] = await db.execute<RowDataPacket[]>(
        select("change") +
            " JOIN release_change_links l ON l.change_id=r.id WHERE l.release_id=? AND r.workspace_id=? ORDER BY r.title,r.id",
        [id, space],
    );
    return rows;
}
export async function verifyRelease(db: PoolConnection, r: RowDataPacket) {
    if (!r.commit_sha || r.planned_ms == null || !r.notes.trim() || !r.owner_id)
        throw new HttpError(409, "Complete release notes, commit SHA, planned date and owner");
    await activeOwner(db, r.workspace_id, r.owner_id);
    const changes = await releaseChanges(db, r.workspace_id, r.id);
    if (!changes.length) throw new HttpError(409, "Link at least one scheduled change");
    for (const c of changes) {
        if (c.status !== "scheduled")
            throw new HttpError(409, "All linked changes must be scheduled");
        readyChange(c);
        await activeOwner(db, r.workspace_id, c.owner_id);
        await checkInventory(db, c);
    }
    return changes;
}
export async function releaseDetail(
    db: PoolConnection,
    space: string,
    id: string,
    user: string,
    role: string,
): Promise<ReleaseDetail> {
    const r = await record(db, "release", space, id);
    const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT CAST(d.id AS CHAR) id,d.environment,d.outcome,d.commit_sha commitSha,d.note,d.run_id runId,u.full_name actorName,DATE_FORMAT(d.created_at,'%Y-%m-%dT%H:%i:%s') createdAt FROM release_deployments d LEFT JOIN users u ON u.id=d.actor_id WHERE d.release_id=? ORDER BY d.id DESC LIMIT 100",
        [id],
    );
    const h = await history(db, "release", id, 1);
    return {
        ...releaseSummary(r),
        notes: r.notes,
        canEdit: r.status === "draft" && canWrite(role, r.owner_id, user),
        actions: releaseActions(r, user, role),
        canStage: r.status === "ready" && canWrite(role, r.owner_id, user),
        canDeploy: r.status === "staged" && isManager(role),
        canRollback: ["deployed", "failed"].includes(r.status) && isManager(role),
        changes: (await releaseChanges(db, space, id)).map(changeSummary),
        deployments: rows.map((x) => ({
            id: x.id,
            environment: x.environment,
            outcome: x.outcome,
            commit: x.commitSha,
            note: x.note,
            runId: x.runId,
            actorName: x.actorName,
            createdAt: x.createdAt,
        })),
        events: h.items,
        eventsMore: h.hasMore,
    };
}
