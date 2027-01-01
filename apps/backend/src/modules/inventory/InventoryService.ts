import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type { InventoryDetail, InventorySummary } from "@ticket-management/shared";
import { HttpError } from "../../http";
import { canWrite } from "../incidents/IncidentService";
import { reachable } from "./InventoryPolicy";

export const select = `SELECT i.*,u.full_name owner_name,
    DATE_FORMAT(i.maintenance_due,'%Y-%m-%d') due_iso,DATE_FORMAT(i.warranty_until,'%Y-%m-%d') warranty_iso,
    DATE_FORMAT(i.updated_at,'%Y-%m-%dT%H:%i:%s') updated_iso FROM inventory_items i
    LEFT JOIN users u ON u.id=i.owner_id`;
export function summary(r: RowDataPacket): InventorySummary {
    return {
        id: r.id,
        code: r.code,
        name: r.name,
        kind: r.kind,
        category: r.category,
        status: r.status,
        criticality: r.criticality,
        ownerId: r.owner_id,
        ownerName: r.owner_name,
        maintenanceDue: r.due_iso,
        warrantyUntil: r.warranty_iso,
        revision: Number(r.revision),
        updatedAt: r.updated_iso,
    };
}
export async function item(db: PoolConnection, space: string, id: string) {
    const [[r]] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM inventory_items WHERE workspace_id=? AND id=? FOR UPDATE",
        [space, id],
    );
    if (!r) throw new HttpError(404, "Inventory record not found");
    return r;
}
export async function writer(
    db: PoolConnection,
    space: string,
    id: string,
    user: string,
    role: string,
) {
    const r = await item(db, space, id);
    if (!canWrite(role, r.owner_id, user))
        throw new HttpError(403, "Only the record owner or a Space admin can change it");
    return r;
}
export function editable(r: RowDataPacket) {
    if (r.status === "retired")
        throw new HttpError(409, "Restore this retired record before editing");
}
export async function event(
    db: PoolConnection,
    id: string,
    user: string,
    kind: string,
    body: string,
) {
    await db.execute("INSERT INTO inventory_events(item_id,actor_id,kind,body) VALUES (?,?,?,?)", [
        id,
        user,
        kind,
        body,
    ]);
}
export async function history(db: PoolConnection, id: string, page: number) {
    const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT CAST(e.id AS CHAR) id,e.kind,e.body,u.full_name actorName,
        DATE_FORMAT(e.created_at,'%Y-%m-%dT%H:%i:%s') createdAt FROM inventory_events e LEFT JOIN users u ON u.id=e.actor_id
        WHERE e.item_id=? ORDER BY e.id DESC LIMIT 51 OFFSET ?`,
        [id, (page - 1) * 50],
    );
    return { items: rows.slice(0, 50), hasMore: rows.length > 50 };
}
export async function edges(db: PoolConnection, space: string) {
    const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT source_id,target_id FROM inventory_dependencies WHERE workspace_id=?",
        [space],
    );
    return rows.map((r) => ({ source_id: String(r.source_id), target_id: String(r.target_id) }));
}
export async function detail(
    db: PoolConnection,
    space: string,
    id: string,
    user: string,
    role: string,
): Promise<InventoryDetail> {
    const [[r]] = await db.execute<RowDataPacket[]>(select + " WHERE i.workspace_id=? AND i.id=?", [
        space,
        id,
    ]);
    if (!r) throw new HttpError(404, "Inventory record not found");
    const [out] = await db.execute<RowDataPacket[]>(
        select +
            " JOIN inventory_dependencies d ON d.target_id=i.id AND d.workspace_id=i.workspace_id WHERE d.workspace_id=? AND d.source_id=? ORDER BY i.name,i.id",
        [space, id],
    );
    const [incoming] = await db.execute<RowDataPacket[]>(
        select +
            " JOIN inventory_dependencies d ON d.source_id=i.id AND d.workspace_id=i.workspace_id WHERE d.workspace_id=? AND d.target_id=? ORDER BY i.name,i.id",
        [space, id],
    );
    const impacted = reachable(await edges(db, space), id, true);
    const [all] = await db.execute<RowDataPacket[]>(
        select + " WHERE i.workspace_id=? ORDER BY i.name,i.id",
        [space],
    );
    const impact = all.filter((v) => impacted.has(v.id) && v.status !== "retired").map(summary);
    const [tickets] = await db.execute<RowDataPacket[]>(
        `SELECT t.id,t.title,t.status,'ticket' kind FROM inventory_tickets l JOIN tickets t ON t.id=l.ticket_id
        WHERE l.item_id=? AND t.workspace_id=? AND t.deleted_at IS NULL AND tm_can_view_ticket(t.id,?)=1 ORDER BY t.title,t.id`,
        [id, space, user],
    );
    const [cases] = await db.execute<RowDataPacket[]>(
        `SELECT c.id,c.title,c.status,c.kind FROM inventory_cases l JOIN incident_cases c ON c.id=l.case_id
        WHERE l.item_id=? AND c.workspace_id=? ORDER BY c.title,c.id`,
        [id, space],
    );
    const h = await history(db, id, 1);
    return {
        ...summary(r),
        description: r.description,
        location: r.location,
        vendor: r.vendor,
        model: r.model,
        serial: r.serial,
        canWrite: canWrite(role, r.owner_id, user),
        dependsOn: out.map(summary),
        dependedOnBy: incoming.map(summary),
        impact: impact.slice(0, 100),
        impactTotal: impact.length,
        links: [...tickets, ...cases].map((l) => ({
            id: l.id,
            title: l.title,
            status: l.status,
            kind: l.kind,
        })),
        events: h.items.map((e) => ({
            id: e.id,
            kind: e.kind,
            body: e.body,
            actorName: e.actorName,
            createdAt: e.createdAt,
        })),
        eventsMore: h.hasMore,
    };
}
