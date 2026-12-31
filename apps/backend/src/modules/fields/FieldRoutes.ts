import { Router } from "express";
import { randomUUID } from "node:crypto";
import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import type { CustomField, TicketCustomField } from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { HttpError, uuid } from "../../http";
import { workspaceRole } from "../tickets/WorkspaceAccess";
import { getTicket, inTransaction } from "../tickets/TicketService";
import { fieldInput, fieldValue } from "./FieldValidation";

export const fieldRoutes = Router();
const toField = (r: RowDataPacket): CustomField => ({
    id: r.id,
    name: r.name,
    type: r.field_type,
    options: r.field_options,
});
async function manage(db: PoolConnection, space: string, user: string) {
    await db.execute("SELECT id FROM workspaces WHERE id=? AND deleted_at IS NULL FOR UPDATE", [
        space,
    ]);
    if (!["owner", "admin"].includes(await workspaceRole(db, space, user)))
        throw new HttpError(403, "Space management permission required");
}
async function definitions(db: PoolConnection | typeof pool, space: string) {
    const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT id,name,field_type,field_options FROM workspace_custom_fields WHERE workspace_id=? ORDER BY created_at,id",
        [space],
    );
    return rows.map(toField);
}
async function values(
    db: PoolConnection,
    space: string,
    ticket: string,
): Promise<TicketCustomField[]> {
    const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT f.id,f.name,f.field_type,f.field_options,v.field_value
         FROM workspace_custom_fields f LEFT JOIN ticket_custom_values v ON v.field_id=f.id AND v.ticket_id=?
         WHERE f.workspace_id=? ORDER BY f.created_at,f.id`,
        [ticket, space],
    );
    return rows.map((r) => ({ ...toField(r), value: r.field_value ?? null }));
}
function duplicate(err: unknown): never {
    if (err && typeof err === "object" && "code" in err && err.code === "ER_DUP_ENTRY")
        throw new HttpError(409, "A field with this name already exists");
    throw err;
}
fieldRoutes.get("/spaces/:space", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        user = res.locals.userId;
    await workspaceRole(pool, space, user);
    res.json({ data: await definitions(pool, space) });
});
fieldRoutes.post("/spaces/:space", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        user = res.locals.userId,
        input = fieldInput(req.body);
    try {
        const data = await inTransaction(async (db) => {
            await manage(db, space, user);
            const [[r]] = await db.execute<RowDataPacket[]>(
                "SELECT COUNT(*) n FROM workspace_custom_fields WHERE workspace_id=?",
                [space],
            );
            if (Number(r.n) >= 30) throw new HttpError(400, "Maximum 30 custom fields per Space");
            await db.execute(
                "INSERT INTO workspace_custom_fields(id,workspace_id,name,field_type,field_options) VALUES (?,?,?,?,?)",
                [randomUUID(), space, input.name, input.type, JSON.stringify(input.options)],
            );
            return definitions(db, space);
        });
        res.status(201).json({ data });
    } catch (err) {
        duplicate(err);
    }
});
fieldRoutes.patch("/spaces/:space/:field", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        id = uuid(req.params.field, "field ID"),
        user = res.locals.userId,
        input = fieldInput(req.body);
    try {
        const data = await inTransaction(async (db) => {
            await manage(db, space, user);
            const [rows] = await db.execute<RowDataPacket[]>(
                "SELECT id,name,field_type,field_options FROM workspace_custom_fields WHERE id=? AND workspace_id=? FOR UPDATE",
                [id, space],
            );
            if (!rows.length) throw new HttpError(404, "Field not found");
            const old = toField(rows[0]);
            if (old.type !== input.type) throw new HttpError(409, "Field type cannot change");
            if (old.options.some((s) => !input.options.includes(s)))
                throw new HttpError(409, "Existing options cannot be removed or renamed");
            await db.execute(
                "UPDATE workspace_custom_fields SET name=?,field_options=? WHERE id=?",
                [input.name, JSON.stringify(input.options), id],
            );
            return definitions(db, space);
        });
        res.json({ data });
    } catch (err) {
        duplicate(err);
    }
});
fieldRoutes.delete("/spaces/:space/:field", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        id = uuid(req.params.field, "field ID"),
        user = res.locals.userId;
    const data = await inTransaction(async (db) => {
        await manage(db, space, user);
        const [r] = await db.execute<ResultSetHeader>(
            "DELETE FROM workspace_custom_fields WHERE id=? AND workspace_id=?",
            [id, space],
        );
        if (!r.affectedRows) throw new HttpError(404, "Field not found");
        return definitions(db, space);
    });
    res.json({ data });
});
fieldRoutes.get("/tickets/:ticket", async (req, res) => {
    const ticket = uuid(req.params.ticket, "ticket ID"),
        user = res.locals.userId;
    res.json({
        data: await inTransaction(async (db) => {
            const t = await getTicket(user, ticket, db);
            return values(db, t.workspaceId, ticket);
        }),
    });
});
fieldRoutes.put("/tickets/:ticket/:field", async (req, res) => {
    const ticket = uuid(req.params.ticket, "ticket ID"),
        id = uuid(req.params.field, "field ID"),
        user = res.locals.userId;
    if (
        !req.body ||
        typeof req.body !== "object" ||
        Array.isArray(req.body) ||
        !("value" in req.body)
    )
        throw new HttpError(400, "Field value required");
    const data = await inTransaction(async (db) => {
        await db.execute("SELECT id FROM tickets WHERE id=? AND deleted_at IS NULL FOR UPDATE", [
            ticket,
        ]);
        const t = await getTicket(user, ticket, db);
        if (!t.canEdit) throw new HttpError(403, "Ticket edit permission required");
        const [rows] = await db.execute<RowDataPacket[]>(
            "SELECT id,name,field_type,field_options FROM workspace_custom_fields WHERE id=? AND workspace_id=? FOR SHARE",
            [id, t.workspaceId],
        );
        if (!rows.length) throw new HttpError(404, "Field not found");
        const field = toField(rows[0]),
            value = fieldValue(field, req.body.value);
        if (value === null)
            await db.execute("DELETE FROM ticket_custom_values WHERE ticket_id=? AND field_id=?", [
                ticket,
                id,
            ]);
        else
            await db.execute(
                "INSERT INTO ticket_custom_values(ticket_id,field_id,field_value) VALUES (?,?,?) ON DUPLICATE KEY UPDATE field_value=?",
                [ticket, id, JSON.stringify(value), JSON.stringify(value)],
            );
        await db.execute(
            "INSERT INTO ticket_activity(ticket_id,actor_id,action,changes) VALUES (?,?,'custom_field',JSON_OBJECT('fieldId',?))",
            [ticket, user, id],
        );
        return values(db, t.workspaceId, ticket);
    });
    res.json({ data });
});

fieldRoutes.get("/spaces/:space/match", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        id = uuid(req.query.field, "field ID"),
        user = res.locals.userId;
    await workspaceRole(pool, space, user);
    const [fields] = await pool.execute<RowDataPacket[]>(
        "SELECT id,name,field_type,field_options FROM workspace_custom_fields WHERE id=? AND workspace_id=?",
        [id, space],
    );
    if (!fields.length) throw new HttpError(404, "Field not found");
    const field = toField(fields[0]),
        op = req.query.op;
    if (op !== "equals" && op !== "contains" && op !== "empty" && op !== "set")
        throw new HttpError(400, "Invalid filter operation");
    let value: unknown;
    if (op === "equals" || op === "contains") {
        if (typeof req.query.value !== "string") throw new HttpError(400, "Filter value required");
        try {
            value = JSON.parse(req.query.value);
        } catch {
            throw new HttpError(400, "Invalid filter value");
        }
        value = fieldValue(field, value);
        if (
            value === null ||
            (op === "contains" &&
                (field.type !== "text" || typeof value !== "string" || !value.trim()))
        )
            throw new HttpError(400, "Invalid filter value");
    }
    const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT t.id,v.field_value FROM tickets t JOIN workspaces w ON w.id=t.workspace_id AND w.deleted_at IS NULL
                                                  LEFT JOIN ticket_custom_values v ON v.ticket_id=t.id AND v.field_id=? WHERE t.workspace_id=? AND t.deleted_at IS NULL AND tm_can_view_ticket(t.id,?)=1`,
        [id, space, user],
    );
    res.json({
        data: rows
            .filter((r) =>
                op === "empty"
                    ? r.field_value === null
                    : op === "set"
                      ? r.field_value !== null
                      : op === "contains"
                        ? typeof r.field_value === "string" &&
                          r.field_value
                              .toLocaleLowerCase()
                              .includes(String(value).toLocaleLowerCase())
                        : r.field_value === value,
            )
            .map((r) => r.id),
    });
});
