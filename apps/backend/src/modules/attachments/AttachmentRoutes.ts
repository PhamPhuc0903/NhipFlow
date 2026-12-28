import express, { Router } from "express";
import { randomUUID } from "node:crypto";
import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import {
    MAX_ATTACHMENT_BYTES,
    MAX_ATTACHMENT_COUNT,
    MAX_TICKET_ATTACHMENT_BYTES,
    type TicketAttachment,
} from "@ticket-management/shared";
import { HttpError, uuid } from "../../http";
import { getTicket, inTransaction } from "../tickets/TicketService";
import { validateAttachment } from "./AttachmentValidation";

export const attachmentRoutes = Router();

async function lockEditor(db: PoolConnection, id: string, user: string) {
    await db.execute("SELECT id FROM tickets WHERE id=? AND deleted_at IS NULL FOR UPDATE", [id]);
    const t = await getTicket(user, id, db);
    if (!t.canEdit) throw new HttpError(403, "Ticket edit permission required");
}
async function list(db: PoolConnection, id: string): Promise<TicketAttachment[]> {
    const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT a.id,a.name,a.size_bytes,COALESCE(u.full_name,'Former member') AS uploaded_by,
         DATE_FORMAT(a.created_at,'%Y-%m-%d %H:%i:%s') AS uploaded_at
         FROM ticket_attachments a LEFT JOIN users u ON u.id=a.uploaded_by AND u.deleted_at IS NULL
         WHERE a.ticket_id=? ORDER BY a.created_at DESC,a.id`,
        [id],
    );
    return rows.map((r) => ({
        id: r.id,
        name: r.name,
        size: Number(r.size_bytes),
        uploadedBy: r.uploaded_by,
        uploadedAt: r.uploaded_at,
    }));
}
attachmentRoutes.get("/:ticket", async (req, res) => {
    const id = uuid(req.params.ticket, "ticket ID"),
        user = res.locals.userId;
    res.json({
        data: await inTransaction(async (db) => {
            await getTicket(user, id, db);
            return list(db, id);
        }),
    });
});
attachmentRoutes.post(
    "/:ticket",
    express.raw({ type: "application/octet-stream", limit: MAX_ATTACHMENT_BYTES, inflate: false }),
    async (req, res) => {
        if (!req.is("application/octet-stream"))
            throw new HttpError(415, "Upload binary file content");
        const id = uuid(req.params.ticket, "ticket ID"),
            user = res.locals.userId;
        // Use a header, not a URL query, so filenames are not written to access logs.
        let decoded: string;
        try {
            decoded = decodeURIComponent(req.get("x-tm-filename") ?? "");
        } catch {
            throw new HttpError(400, "Invalid file name");
        }
        const { name, content } = validateAttachment(decoded, req.body);
        const data = await inTransaction(async (db) => {
            await lockEditor(db, id, user);
            const [[quota]] = await db.execute<RowDataPacket[]>(
                "SELECT COUNT(*) n,COALESCE(SUM(size_bytes),0) AS bytes FROM ticket_attachments WHERE ticket_id=?",
                [id],
            );
            if (
                Number(quota.n) >= MAX_ATTACHMENT_COUNT ||
                Number(quota.bytes) + content.length > MAX_TICKET_ATTACHMENT_BYTES
            )
                throw new HttpError(409, "Ticket attachment limit reached (10 files / 25 MB)");
            const attachment = randomUUID();
            await db.execute(
                "INSERT INTO ticket_attachments(id,ticket_id,uploaded_by,name,size_bytes,content) VALUES (?,?,?,?,?,?)",
                [attachment, id, user, name, content.length, content],
            );
            await db.execute(
                "INSERT INTO ticket_activity(ticket_id,actor_id,action,changes) VALUES (?,?,'attachment_added',JSON_OBJECT('id',?))",
                [id, user, attachment],
            );
            return list(db, id);
        });
        res.status(201).json({ data });
    },
);
attachmentRoutes.get("/:ticket/:attachment", async (req, res) => {
    const id = uuid(req.params.ticket, "ticket ID"),
        attachment = uuid(req.params.attachment, "attachment ID"),
        user = res.locals.userId;
    const result = await inTransaction(async (db) => {
        await getTicket(user, id, db);
        const [rows] = await db.execute<RowDataPacket[]>(
            "SELECT name,content FROM ticket_attachments WHERE id=? AND ticket_id=?",
            [attachment, id],
        );
        if (!rows.length) throw new HttpError(404, "Attachment not found");
        return rows[0];
    });
    res.set("X-Content-Type-Options", "nosniff").set(
        "Content-Security-Policy",
        "sandbox; default-src 'none'",
    );
    res.attachment(result.name);
    res.type("application/octet-stream").send(result.content);
});
attachmentRoutes.delete("/:ticket/:attachment", async (req, res) => {
    const id = uuid(req.params.ticket, "ticket ID"),
        attachment = uuid(req.params.attachment, "attachment ID"),
        user = res.locals.userId;
    const data = await inTransaction(async (db) => {
        await lockEditor(db, id, user);
        const [r] = await db.execute<ResultSetHeader>(
            "DELETE FROM ticket_attachments WHERE id=? AND ticket_id=?",
            [attachment, id],
        );
        if (!r.affectedRows) throw new HttpError(404, "Attachment not found");
        await db.execute(
            "INSERT INTO ticket_activity(ticket_id,actor_id,action,changes) VALUES (?,?,'attachment_removed',JSON_OBJECT('id',?))",
            [id, user, attachment],
        );
        return list(db, id);
    });
    res.json({ data });
});
