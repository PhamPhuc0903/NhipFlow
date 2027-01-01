import express, { Router } from "express";
import { randomUUID } from "node:crypto";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import {
    MAX_ATTACHMENT_BYTES,
    MAX_ATTACHMENT_COUNT,
    MAX_TICKET_ATTACHMENT_BYTES,
} from "@ticket-management/shared";
import { HttpError, uuid } from "../../http";
import { limitAccount } from "../auth/AuthSecurity";
import { validateAttachment } from "../attachments/AttachmentValidation";
import { agent, customer, requestRow } from "./PortalRoutes";
import { portalEvent } from "./PortalEvents";
import { notifyRequest } from "../requests/RequestGovernanceService";

export const portalFileRoutes = Router();
const base = "/spaces/:space/:mode/:request";
function params(raw: Record<string, unknown>) {
    const mode = raw.mode;
    if (mode !== "customer" && mode !== "agent") throw new HttpError(404, "Invalid file scope");
    return {
        space: uuid(raw.space, "Space"),
        id: uuid(raw.request, "request"),
        mode: mode as "agent" | "customer",
    };
}
async function access<T>(
    raw: Record<string, unknown>,
    user: string,
    write: boolean,
    fn: (
        db: PoolConnection,
        row: RowDataPacket,
        editable: boolean,
        mode: "customer" | "agent",
    ) => Promise<T>,
) {
    const { space, id, mode } = params(raw);
    if (mode === "agent")
        return agent(space, id, user, write, (db, row, edit) => fn(db, row, edit, mode));
    return customer(space, user, async (db) =>
        fn(db, await requestRow(db, space, id, user, "customer", write), true, mode),
    );
}
async function list(
    db: PoolConnection,
    id: string,
    user: string,
    edit: boolean,
    mode: "customer" | "agent",
) {
    const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT id,name,size_bytes,uploader_id,uploader_kind,DATE_FORMAT(created_at,'%Y-%m-%dT%H:%i:%s') createdAt FROM portal_files WHERE request_id=? ORDER BY created_at DESC,id",
        [id],
    );
    return rows.map((r) => ({
        id: r.id,
        name: r.name,
        size: Number(r.size_bytes),
        author: r.uploader_kind,
        createdAt: r.createdAt,
        canDelete:
            edit &&
            (mode === "agent" || (r.uploader_id === user && r.uploader_kind === "customer")),
    }));
}
portalFileRoutes.get(base, async (req, res) => {
    const user = String(res.locals.userId);
    res.json({
        data: await access(req.params, user, false, (db, row, edit, mode) =>
            list(db, row.id, user, edit, mode),
        ),
    });
});
portalFileRoutes.post(
    base,
    express.raw({ type: "application/octet-stream", limit: MAX_ATTACHMENT_BYTES, inflate: false }),
    async (req, res) => {
        const user = String(res.locals.userId);
        limitAccount("portal-upload", user, 30);
        if (!req.is("application/octet-stream"))
            throw new HttpError(415, "Upload binary file content");
        let filename: string;
        try {
            filename = decodeURIComponent(req.get("x-tm-filename") ?? "");
        } catch {
            throw new HttpError(400, "Invalid file name");
        }
        const { name, content } = validateAttachment(filename, req.body);
        if (!/\.(pdf|png|jpe?g|webp|txt)$/i.test(name))
            throw new HttpError(415, "Supported: PDF, PNG, JPEG, WebP and TXT");
        const data = await access(req.params, user, true, async (db, row, edit, mode) => {
            const [[quota]] = await db.execute<RowDataPacket[]>(
                "SELECT COUNT(*) n,COALESCE(SUM(size_bytes),0) bytes FROM portal_files WHERE request_id=?",
                [row.id],
            );
            if (
                Number(quota.n) >= MAX_ATTACHMENT_COUNT ||
                Number(quota.bytes) + content.length > MAX_TICKET_ATTACHMENT_BYTES
            )
                throw new HttpError(409, "Request attachment limit reached (10 files / 25 MB)");
            const id = randomUUID();
            await db.execute(
                "INSERT INTO portal_files(id,request_id,uploader_id,uploader_kind,name,size_bytes,content) VALUES (?,?,?,?,?,?,?)",
                [id, row.id, user, mode, name, content.length, content],
            );
            if (mode === "agent") await portalEvent(db, row.id, "attachment");
            else {
                const [assignees] = await db.execute<RowDataPacket[]>(
                    "SELECT user_id FROM ticket_assignees WHERE ticket_id=? AND deleted_at IS NULL",
                    [row.ticket_id],
                );
                for (const recipient of new Set<string>([
                    row.reviewer_id,
                    ...assignees.map((a) => a.user_id),
                ]))
                    await notifyRequest(
                        db,
                        row.ticket_id,
                        params(req.params).space,
                        recipient,
                        "A customer shared a request attachment.",
                        "portal-file-" + id,
                    );
            }
            return list(db, row.id, user, edit, mode);
        });
        res.status(201).json({ data });
    },
);
portalFileRoutes.get(base + "/:file", async (req, res) => {
    const user = String(res.locals.userId),
        id = uuid(req.params.file, "file");
    const file = await access(req.params, user, false, async (db, row) => {
        const [[file]] = await db.execute<RowDataPacket[]>(
            "SELECT name,content FROM portal_files WHERE request_id=? AND id=?",
            [row.id, id],
        );
        if (!file) throw new HttpError(404, "Attachment not found");
        return file;
    });
    res.set("Content-Security-Policy", "sandbox; default-src 'none'").set(
        "X-Content-Type-Options",
        "nosniff",
    );
    res.attachment(file.name).type("application/octet-stream").send(file.content);
});
portalFileRoutes.delete(base + "/:file", async (req, res) => {
    const user = String(res.locals.userId),
        id = uuid(req.params.file, "file");
    const data = await access(req.params, user, true, async (db, row, edit, mode) => {
        const [[file]] = await db.execute<RowDataPacket[]>(
            "SELECT uploader_id,uploader_kind FROM portal_files WHERE request_id=? AND id=?",
            [row.id, id],
        );
        if (!file) throw new HttpError(404, "Attachment not found");
        if (mode === "customer" && (file.uploader_id !== user || file.uploader_kind !== "customer"))
            throw new HttpError(403, "Only your own uploads can be removed");
        await db.execute("DELETE FROM portal_files WHERE request_id=? AND id=?", [row.id, id]);
        return list(db, row.id, user, edit, mode);
    });
    res.json({ data });
});
