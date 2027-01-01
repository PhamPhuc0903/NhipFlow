import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import {
    INVENTORY_KINDS,
    INVENTORY_STATES,
    INVENTORY_CRITICALITIES,
} from "@ticket-management/shared";
import { HttpError, uuid } from "../../http";
import { limitAccount } from "../auth/AuthSecurity";
import { requireRole, isManager } from "../integrations/IntegrationAccess";
import { lockWorkspace } from "../spaceWorkflows/SpaceWorkflowService";
import { inTransaction } from "../tickets/TicketService";
import { activeOwner, visibleTicket } from "../incidents/IncidentService";
import { object, text, choice, assertRevision } from "../incidents/IncidentPolicy";
import { recordAudit } from "../production/AuditService";
import { codeOf, fieldsOf, dateOf, transition, reachable } from "./InventoryPolicy";
import {
    select,
    summary,
    item,
    writer,
    editable,
    event,
    history,
    edges,
    detail,
} from "./InventoryService";

export const inventoryRoutes = Router();
const base = "/spaces/:space";
const actor = (res: { locals: Record<string, unknown> }) => String(res.locals.userId);
async function scope<T>(
    space: string,
    user: string,
    write: boolean,
    action: (db: PoolConnection, role: string) => Promise<T>,
) {
    if (write) limitAccount("inventory-write", user, 120);
    return inTransaction(async (db) => {
        // Serialize graph edits and per-Space limits, including opposite edges submitted concurrently.
        await lockWorkspace(db, space, write);
        const role = await requireRole(db, space, user, false, true);
        return action(db, role);
    }, true);
}
const pageOf = (v: unknown) => {
    const p = Number(v ?? 1);
    if (!Number.isInteger(p) || p < 1 || p > 100000) throw new HttpError(400, "Invalid page");
    return p;
};
async function caseVisible(db: PoolConnection, space: string, id: string) {
    const [[r]] = await db.execute<RowDataPacket[]>(
        "SELECT id FROM incident_cases WHERE workspace_id=? AND id=? FOR SHARE",
        [space, id],
    );
    if (!r) throw new HttpError(404, "Incident or problem not found");
}
async function related(
    db: PoolConnection,
    space: string,
    user: string,
    type: "ticket" | "case",
    id: string,
) {
    if (type === "ticket") await visibleTicket(db, space, user, id);
    else await caseVisible(db, space, id);
}
const linkTables = {
    ticket: { table: "inventory_tickets", column: "ticket_id" },
    case: { table: "inventory_cases", column: "case_id" },
} as const;

inventoryRoutes.get(base, async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res),
        kind = choice(req.query.kind ?? "asset", INVENTORY_KINDS, "kind"),
        page = pageOf(req.query.page),
        q = text(req.query.q ?? "", "Search", 120, false);
    const status =
        req.query.status && req.query.status !== "all"
            ? choice(req.query.status, INVENTORY_STATES, "status")
            : null;
    const criticality =
        req.query.criticality && req.query.criticality !== "all"
            ? choice(req.query.criticality, INVENTORY_CRITICALITIES, "criticality")
            : null;
    const attention =
        req.query.attention && req.query.attention !== "all"
            ? choice(req.query.attention, ["maintenance", "warranty"], "attention")
            : null;
    const type = req.query.relatedType
        ? choice(req.query.relatedType, ["ticket", "case"], "related type")
        : null;
    const target = type ? uuid(req.query.relatedId, "Related record") : null;
    if (req.query.relatedId && !type) throw new HttpError(400, "Select a related type");
    res.json({
        data: await scope(space, user, false, async (db, role) => {
            if (type && target) await related(db, space, user, type, target);
            const l = type ? linkTables[type] : null;
            const where =
                " WHERE i.workspace_id=? AND i.kind=?" +
                (q ? " AND (LOCATE(?,i.name)>0 OR LOCATE(?,i.code)>0)" : "") +
                (status ? " AND i.status=?" : "") +
                (criticality ? " AND i.criticality=?" : "") +
                (attention === "maintenance"
                    ? " AND i.status<>'retired' AND i.maintenance_due<=CURRENT_DATE"
                    : "") +
                (attention === "warranty"
                    ? " AND i.status<>'retired' AND i.warranty_until<=DATE_ADD(CURRENT_DATE,INTERVAL 30 DAY)"
                    : "") +
                (l
                    ? ` AND EXISTS(SELECT 1 FROM ${l.table} x WHERE x.item_id=i.id AND x.${l.column}=?)`
                    : "");
            const args = [
                space,
                kind,
                ...(q ? [q, q] : []),
                ...(status ? [status] : []),
                ...(criticality ? [criticality] : []),
                ...(target ? [target] : []),
            ];
            const [[count]] = await db.execute<RowDataPacket[]>(
                "SELECT COUNT(*) n FROM inventory_items i" + where,
                args,
            );
            const [rows] = await db.execute<RowDataPacket[]>(
                select +
                    where +
                    " ORDER BY (i.status='retired'),i.updated_at DESC,i.id LIMIT 25 OFFSET ?",
                [...args, (page - 1) * 25],
            );
            const [[stats]] = await db.execute<RowDataPacket[]>(
                `SELECT
            COALESCE(SUM(status='active'),0) active,
            COALESCE(SUM(status<>'retired' AND criticality='critical'),0) critical,
            COALESCE(SUM(status<>'retired' AND maintenance_due<=CURRENT_DATE),0) due,
            COALESCE(SUM(status<>'retired' AND warranty_until<=DATE_ADD(CURRENT_DATE,INTERVAL 30 DAY)),0) warranty
            FROM inventory_items WHERE workspace_id=? AND kind=?`,
                [space, kind],
            );
            return {
                items: rows.map(summary),
                total: Number(count.n),
                canCreate: isManager(role),
                metrics: {
                    active: Number(stats.active),
                    critical: Number(stats.critical),
                    maintenanceDue: Number(stats.due),
                    warrantyExpiring: Number(stats.warranty),
                },
            };
        }),
    });
});
inventoryRoutes.get(base + "/options/:type", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res),
        q = text(req.query.q ?? "", "Search", 120, false),
        type = choice(req.params.type, ["inventory", "tickets", "cases"], "option type");
    res.json({
        data: await scope(space, user, false, async (db) => {
            if (type === "inventory") {
                const [r] = await db.execute<RowDataPacket[]>(
                    `SELECT id,CONCAT(code,' · ',name) title,status,kind FROM inventory_items
                WHERE workspace_id=? AND status<>'retired' AND (?='' OR LOCATE(?,name)>0 OR LOCATE(?,code)>0) ORDER BY name,id LIMIT 40`,
                    [space, q, q, q],
                );
                return r;
            }
            if (type === "tickets") {
                const [r] = await db.execute<RowDataPacket[]>(
                    `SELECT id,title,status,'ticket' kind FROM tickets WHERE workspace_id=? AND deleted_at IS NULL
                AND tm_can_view_ticket(id,?)=1 AND (?='' OR LOCATE(?,title)>0) ORDER BY updated_at DESC,id LIMIT 40`,
                    [space, user, q, q],
                );
                return r;
            }
            const [r] = await db.execute<RowDataPacket[]>(
                `SELECT id,title,status,kind FROM incident_cases WHERE workspace_id=?
            AND (?='' OR LOCATE(?,title)>0) ORDER BY updated_at DESC,id LIMIT 40`,
                [space, q, q],
            );
            return r;
        }),
    });
});
inventoryRoutes.post(base, async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res),
        v = object(req.body),
        kind = choice(v.kind, INVENTORY_KINDS, "kind"),
        code = codeOf(v.code),
        f = fieldsOf(v, kind);
    res.status(201).json({
        data: await scope(space, user, true, async (db, role) => {
            if (!isManager(role))
                throw new HttpError(403, "Only Space admins create inventory records");
            await activeOwner(db, space, f.ownerId);
            const [[dupe]] = await db.execute<RowDataPacket[]>(
                "SELECT id FROM inventory_items WHERE workspace_id=? AND code=?",
                [space, code],
            );
            if (dupe) throw new HttpError(409, "Inventory code already exists");
            const [[count]] = await db.execute<RowDataPacket[]>(
                "SELECT COUNT(*) n FROM inventory_items WHERE workspace_id=?",
                [space],
            );
            if (Number(count.n) >= 1000)
                throw new HttpError(409, "Space inventory limit reached (1000 records)");
            const id = randomUUID();
            await db.execute(
                `INSERT INTO inventory_items(id,workspace_id,code,name,kind,category,criticality,owner_id,description,location,vendor,model,serial,warranty_until,maintenance_due)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
                [
                    id,
                    space,
                    code,
                    f.name,
                    kind,
                    f.category,
                    f.criticality,
                    f.ownerId,
                    f.description,
                    f.location,
                    f.vendor,
                    f.model,
                    f.serial,
                    f.warrantyUntil,
                    f.maintenanceDue,
                ],
            );
            await event(db, id, user, "created", "Inventory record created");
            await recordAudit(db, space, user, "inventory_created", null, { itemId: id, kind });
            return detail(db, space, id, user, role);
        }),
    });
});
inventoryRoutes.get(base + "/:id", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res),
        id = uuid(req.params.id, "Record");
    res.json({
        data: await scope(space, user, false, (db, role) => detail(db, space, id, user, role)),
    });
});
inventoryRoutes.get(base + "/:id/events", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res),
        id = uuid(req.params.id, "Record"),
        page = pageOf(req.query.page);
    res.json({
        data: await scope(space, user, false, async (db) => {
            const [[r]] = await db.execute<RowDataPacket[]>(
                "SELECT id FROM inventory_items WHERE workspace_id=? AND id=?",
                [space, id],
            );
            if (!r) throw new HttpError(404, "Inventory record not found");
            return history(db, id, page);
        }),
    });
});
inventoryRoutes.patch(base + "/:id", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res),
        id = uuid(req.params.id, "Record"),
        v = object(req.body);
    res.json({
        data: await scope(space, user, true, async (db, role) => {
            const r = await writer(db, space, id, user, role);
            editable(r);
            assertRevision(Number(r.revision), v.revision);
            const f = fieldsOf(v, r.kind);
            if (!isManager(role) && f.ownerId !== r.owner_id)
                throw new HttpError(403, "Only Space admins can transfer ownership");
            await activeOwner(db, space, f.ownerId);
            await db.execute(
                `UPDATE inventory_items SET name=?,category=?,criticality=?,owner_id=?,description=?,location=?,vendor=?,model=?,serial=?,warranty_until=?,maintenance_due=?,revision=revision+1 WHERE id=?`,
                [
                    f.name,
                    f.category,
                    f.criticality,
                    f.ownerId,
                    f.description,
                    f.location,
                    f.vendor,
                    f.model,
                    f.serial,
                    f.warrantyUntil,
                    f.maintenanceDue,
                    id,
                ],
            );
            await event(db, id, user, "updated", "Inventory details updated");
            await recordAudit(db, space, user, "inventory_updated", null, { itemId: id });
            return detail(db, space, id, user, role);
        }),
    });
});
inventoryRoutes.post(base + "/:id/status", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res),
        id = uuid(req.params.id, "Record"),
        v = object(req.body),
        status = choice(v.status, INVENTORY_STATES, "status"),
        note = text(v.note, "Reason", 2000);
    res.json({
        data: await scope(space, user, true, async (db, role) => {
            const r = await writer(db, space, id, user, role);
            assertRevision(Number(r.revision), v.revision);
            transition(r.status, status, isManager(role));
            if (status === "retired" && !isManager(role))
                throw new HttpError(403, "Only Space admins retire records");
            if (status === "active") await activeOwner(db, space, r.owner_id);
            await db.execute("UPDATE inventory_items SET status=?,revision=revision+1 WHERE id=?", [
                status,
                id,
            ]);
            await event(db, id, user, "status", r.status + " → " + status + ": " + note);
            await recordAudit(db, space, user, "inventory_status", null, {
                itemId: id,
                from: r.status,
                to: status,
            });
            return detail(db, space, id, user, role);
        }),
    });
});
inventoryRoutes.post(base + "/:id/maintenance", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res),
        id = uuid(req.params.id, "Record"),
        v = object(req.body),
        note = text(v.note, "Maintenance record", 4000),
        next = dateOf(v.nextDue);
    res.json({
        data: await scope(space, user, true, async (db, role) => {
            const r = await writer(db, space, id, user, role);
            editable(r);
            assertRevision(Number(r.revision), v.revision);
            await db.execute(
                "UPDATE inventory_items SET maintenance_due=?,revision=revision+1 WHERE id=?",
                [next, id],
            );
            await event(
                db,
                id,
                user,
                "maintenance",
                note + "\nNext maintenance: " + (next ?? "Not scheduled"),
            );
            await recordAudit(db, space, user, "inventory_maintenance", null, { itemId: id });
            return detail(db, space, id, user, role);
        }),
    });
});
inventoryRoutes.put(base + "/:id/dependencies/:target", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res),
        id = uuid(req.params.id, "Record"),
        target = uuid(req.params.target, "Dependency");
    res.json({
        data: await scope(space, user, true, async (db, role) => {
            const r = await writer(db, space, id, user, role);
            editable(r);
            if (id === target) throw new HttpError(400, "An item cannot depend on itself");
            const t = await item(db, space, target);
            editable(t);
            const graph = await edges(db, space);
            if (graph.some((e) => e.source_id === id && e.target_id === target))
                return detail(db, space, id, user, role);
            if (
                graph.length >= 5000 ||
                graph.filter((e) => e.source_id === id || e.target_id === target).length >= 200
            )
                throw new HttpError(409, "Dependency limit reached");
            if (reachable(graph, target).has(id))
                throw new HttpError(409, "This dependency would create a cycle");
            await db.execute(
                "INSERT INTO inventory_dependencies(workspace_id,source_id,target_id) VALUES (?,?,?)",
                [space, id, target],
            );
            await event(db, id, user, "dependency", "Dependency added: " + t.code);
            await event(db, target, user, "dependency", "Dependent added: " + r.code);
            return detail(db, space, id, user, role);
        }),
    });
});
inventoryRoutes.delete(base + "/:id/dependencies/:target", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res),
        id = uuid(req.params.id, "Record"),
        target = uuid(req.params.target, "Dependency");
    res.json({
        data: await scope(space, user, true, async (db, role) => {
            const r = await writer(db, space, id, user, role);
            editable(r);
            const t = await item(db, space, target);
            const [result] = await db.execute<import("mysql2/promise").ResultSetHeader>(
                "DELETE FROM inventory_dependencies WHERE workspace_id=? AND source_id=? AND target_id=?",
                [space, id, target],
            );
            if (result.affectedRows) {
                await event(db, id, user, "dependency", "Dependency removed: " + t.code);
                await event(db, target, user, "dependency", "Dependent removed: " + r.code);
            }
            return detail(db, space, id, user, role);
        }),
    });
});
inventoryRoutes.put(base + "/:id/links/:type/:target", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res),
        id = uuid(req.params.id, "Record"),
        target = uuid(req.params.target, "Linked record"),
        type = choice(req.params.type, ["ticket", "case"], "link type"),
        l = linkTables[type];
    res.json({
        data: await scope(space, user, true, async (db, role) => {
            const r = await writer(db, space, id, user, role);
            editable(r);
            await related(db, space, user, type, target);
            const [[existing]] = await db.execute<RowDataPacket[]>(
                `SELECT item_id FROM ${l.table} WHERE item_id=? AND ${l.column}=?`,
                [id, target],
            );
            if (existing) return detail(db, space, id, user, role);
            const [[count]] = await db.execute<RowDataPacket[]>(
                `SELECT COUNT(*) n FROM ${l.table} WHERE item_id=?`,
                [id],
            );
            if (Number(count.n) >= 200) throw new HttpError(409, "Link limit reached");
            await db.execute(`INSERT INTO ${l.table}(item_id,${l.column}) VALUES (?,?)`, [
                id,
                target,
            ]);
            // Do not expose private ticket existence, identifiers or titles in shared history.
            if (type === "case") await event(db, id, user, "link", "Incident / problem linked");
            return detail(db, space, id, user, role);
        }),
    });
});
inventoryRoutes.delete(base + "/:id/links/:type/:target", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res),
        id = uuid(req.params.id, "Record"),
        target = uuid(req.params.target, "Linked record"),
        type = choice(req.params.type, ["ticket", "case"], "link type"),
        l = linkTables[type];
    res.json({
        data: await scope(space, user, true, async (db, role) => {
            const r = await writer(db, space, id, user, role);
            editable(r);
            await related(db, space, user, type, target);
            const [result] = await db.execute<import("mysql2/promise").ResultSetHeader>(
                `DELETE FROM ${l.table} WHERE item_id=? AND ${l.column}=?`,
                [id, target],
            );
            if (result.affectedRows && type === "case")
                await event(db, id, user, "link", "Incident / problem unlinked");
            return detail(db, space, id, user, role);
        }),
    });
});
