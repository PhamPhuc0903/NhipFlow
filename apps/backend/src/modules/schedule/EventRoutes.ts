import { Router } from "express";
import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import type { PersonalEvent, ScheduleItem } from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { day, HttpError, uuid } from "../../http";
import { inTransaction } from "../tickets/TicketService";

export const eventRoutes = Router();
const select = `SELECT e.id,e.title,e.description,e.location,e.all_day,
 DATE_FORMAT(e.starts_at,'%Y-%m-%d') AS start_date,DATE_FORMAT(e.ends_at,'%Y-%m-%d') AS end_date,
 DATE_FORMAT(e.starts_at,'%H:%i') AS start_time,DATE_FORMAT(e.ends_at,'%H:%i') AS end_time
 FROM calendar_events e JOIN calendar_connections c ON c.id=e.connection_id
 WHERE c.user_id=? AND c.provider='local' AND c.deleted_at IS NULL AND e.deleted_at IS NULL`;
function event(r: RowDataPacket): PersonalEvent {
    return {
        id: r.id,
        title: r.title ?? "Untitled",
        description: r.description ?? "",
        location: r.location ?? "",
        startDate: r.start_date,
        endDate: r.end_date ?? r.start_date,
        startTime: r.start_time ?? "09:00",
        endTime: r.end_time ?? "10:00",
        allDay: Boolean(r.all_day),
    };
}
function text(v: unknown, max: number, required = false) {
    if (typeof v !== "string" || [...v.trim()].length > max || (required && !v.trim()))
        throw new HttpError(400, "Invalid event text");
    return v.trim();
}
function parse(body: unknown) {
    if (!body || typeof body !== "object" || Array.isArray(body))
        throw new HttpError(400, "Expected an event");
    const b = body as Record<string, unknown>;
    const start = day(b.startDate, "start date"),
        end = day(b.endDate, "end date");
    if (typeof b.allDay !== "boolean") throw new HttpError(400, "Invalid all-day value");
    const time = (v: unknown) => {
        if (typeof v !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v))
            throw new HttpError(400, "Invalid time");
        return v;
    };
    const from = start + " " + (b.allDay ? "00:00" : time(b.startTime)) + ":00",
        to = end + " " + (b.allDay ? "23:59:59" : time(b.endTime) + ":00");
    if (from >= to) throw new HttpError(400, "End must be after start");
    return [
        text(b.title, 1000, true),
        text(b.description ?? "", 10000),
        text(b.location ?? "", 1000),
        from,
        to,
        b.allDay,
    ] as const;
}
export async function localEvents(user: string, from: string, to: string): Promise<ScheduleItem[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
        select + " AND DATE(e.starts_at)<=? AND DATE(e.ends_at)>=? ORDER BY e.starts_at,e.id",
        [user, to, from],
    );
    return rows.map((r) => {
        const e = event(r);
        const end = new Date(e.endDate + "T00:00:00Z");
        end.setUTCDate(end.getUTCDate() + 1);
        return {
            id: e.id,
            title: e.title,
            start: e.startDate,
            end: end.toISOString().slice(0, 10),
            event: e,
            extendedProps: {
                status: "open",
                priority: "normal",
                workspaceName: "Personal event",
                startDate: e.startDate,
                dueDate: e.endDate,
                estimate: null,
            },
        };
    });
}
eventRoutes.post("/", async (req, res) => {
    const user = res.locals.userId,
        values = parse(req.body),
        id = randomUUID();
    const data = await inTransaction(async (db) => {
        await db.execute(
            `INSERT INTO calendar_connections (id,user_id,provider,provider_calendar_id) VALUES (?,?,'local','personal')
          ON DUPLICATE KEY UPDATE provider_calendar_id=provider_calendar_id`,
            [randomUUID(), user],
        );
        const [rows] = await db.execute<RowDataPacket[]>(
            "SELECT id FROM calendar_connections WHERE user_id=? AND provider='local' AND provider_calendar_id='personal' AND deleted_at IS NULL",
            [user],
        );
        await db.execute(
            `INSERT INTO calendar_events (id,connection_id,external_event_id,title,description,location,starts_at,ends_at,all_day)
          VALUES (?,?,?,?,?,?,?,?,?)`,
            [id, rows[0].id, id, ...values],
        );
        const [saved] = await db.execute<RowDataPacket[]>(select + " AND e.id=?", [user, id]);
        return event(saved[0]);
    });
    res.status(201).json({ data });
});
eventRoutes.patch("/:id", async (req, res) => {
    const user = res.locals.userId,
        id = uuid(req.params.id, "event ID"),
        values = parse(req.body);
    await inTransaction(async (db) => {
        const [rows] = await db.execute<RowDataPacket[]>(select + " AND e.id=? FOR UPDATE", [
            user,
            id,
        ]);
        if (!rows.length) throw new HttpError(404, "Event not found");
        await db.execute(
            "UPDATE calendar_events SET title=?,description=?,location=?,starts_at=?,ends_at=?,all_day=? WHERE id=?",
            [...values, id],
        );
    });
    const [rows] = await pool.execute<RowDataPacket[]>(select + " AND e.id=?", [user, id]);
    res.json({ data: event(rows[0]) });
});
eventRoutes.delete("/:id", async (req, res) => {
    const user = res.locals.userId,
        id = uuid(req.params.id, "event ID");
    await inTransaction(async (db) => {
        const [rows] = await db.execute<RowDataPacket[]>(select + " AND e.id=? FOR UPDATE", [
            user,
            id,
        ]);
        if (!rows.length) throw new HttpError(404, "Event not found");
        await db.execute("UPDATE calendar_events SET deleted_at=NOW(3) WHERE id=?", [id]);
    });
    res.json({ success: true });
});
