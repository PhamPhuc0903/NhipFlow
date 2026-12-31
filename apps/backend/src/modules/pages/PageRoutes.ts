import { Router } from "express";
import { randomUUID } from "node:crypto";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import {
    PAGE_BLOCK_TYPES,
    PAGE_FONTS,
    type NoteBlock,
    type NotePage,
} from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { HttpError, uuid } from "../../http";
import { inTransaction } from "../tickets/TicketService";
import { workspaceRole } from "../tickets/WorkspaceAccess";

export const pageRoutes = Router();
const select = `SELECT p.id,p.workspace_id,p.title,p.created_by,p.visibility,w.name AS workspace_name,
                       DATE_FORMAT(p.updated_at,'%Y-%m-%d %H:%i:%s.%f') AS version,
                       (m.role IN ('owner','admin','member') AND p.created_by=m.user_id) AS can_delete,
                       (m.role IN ('owner','admin','member') AND (p.created_by=m.user_id OR
                                                                  (p.visibility='shared' AND EXISTS (SELECT 1 FROM page_shares s WHERE s.page_id=p.id AND s.shared_with_user_id=m.user_id AND s.permission='edit' AND s.deleted_at IS NULL)))) AS can_edit
                FROM pages p JOIN workspaces w ON w.id=p.workspace_id AND w.deleted_at IS NULL
                             LEFT JOIN workspace_members m ON m.workspace_id=p.workspace_id AND m.user_id=? AND m.deleted_at IS NULL
                WHERE p.deleted_at IS NULL AND p.is_archived=0 AND tm_can_view_page(p.id,?)=1`;
function summary(row: RowDataPacket): NotePage {
    return {
        id: row.id,
        title: row.title,
        spaceId: row.workspace_id,
        spaceName: row.workspace_name,
        createdBy: row.created_by,
        canEdit: Boolean(row.can_edit),
        canDelete: Boolean(row.can_delete),
        visibility: row.visibility,
        version: row.version,
    };
}
async function getPage(db: PoolConnection | typeof pool, user: string, id: string) {
    const [rows] = await db.execute<RowDataPacket[]>(select + " AND p.id=?", [user, user, id]);
    if (!rows.length) throw new HttpError(404, "Page not found");
    return summary(rows[0]);
}
function title(value: unknown) {
    if (typeof value !== "string" || !value.trim() || [...value.trim()].length > 500)
        throw new HttpError(400, "Page title must contain 1 to 500 characters");
    return value.trim();
}
function blocks(value: unknown): NoteBlock[] {
    const hex = (v: unknown): v is string => typeof v === "string" && /^#[0-9A-Fa-f]{6}$/.test(v);
    if (!Array.isArray(value) || value.length > 100)
        throw new HttpError(400, "A page supports at most 100 blocks");
    let total = 0;
    return value.map((b) => {
        if (
            !b ||
            typeof b !== "object" ||
            !PAGE_BLOCK_TYPES.includes(b.type) ||
            !PAGE_FONTS.includes(b.font) ||
            typeof b.text !== "string" ||
            b.text.length > 5000 ||
            !Number.isInteger(b.size) ||
            b.size < 10 ||
            b.size > 48 ||
            !hex(b.color) ||
            (b.highlight !== null && !hex(b.highlight)) ||
            typeof b.bold !== "boolean" ||
            typeof b.italic !== "boolean" ||
            typeof b.underline !== "boolean"
        )
            throw new HttpError(400, "Invalid note block");
        total += Buffer.byteLength(b.text);
        if (total > 48000) throw new HttpError(400, "Note exceeds the 48 KB text limit");
        return {
            type: b.type,
            text: b.text,
            font: b.font,
            size: b.size,
            color: b.color,
            highlight: b.highlight,
            bold: b.bold,
            italic: b.italic,
            underline: b.underline,
        };
    });
}
async function detail(db: PoolConnection | typeof pool, user: string, id: string) {
    const page = await getPage(db, user, id);
    const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT b.id,b.type,s.content,s.font_family,s.font_size,s.color,s.highlight_color,s.bold,s.italic,s.underline
         FROM page_blocks b LEFT JOIN block_text_spans s ON s.block_id=b.id AND s.deleted_at IS NULL
         WHERE b.page_id=? AND b.deleted_at IS NULL ORDER BY b.position,s.position`,
        [id],
    );
    const result: NoteBlock[] = rows.map((r) => ({
        type: PAGE_BLOCK_TYPES.includes(r.type) ? r.type : "paragraph",
        text: r.content ?? "",
        font: PAGE_FONTS.includes(r.font_family) ? r.font_family : "Inter",
        size: Math.min(48, Math.max(10, Math.round(Number(r.font_size ?? 16)))),
        color: r.color ?? "#1f2937",
        highlight: r.highlight_color ?? null,
        bold: Boolean(r.bold),
        italic: Boolean(r.italic),
        underline: Boolean(r.underline),
    }));
    return { ...page, blocks: result };
}
pageRoutes.get("/", async (req, res) => {
    const space = req.query.spaceId === undefined ? null : uuid(req.query.spaceId, "workspace ID");
    const [rows] = await pool.execute<RowDataPacket[]>(
        select + (space ? " AND p.workspace_id=?" : "") + " ORDER BY p.updated_at DESC,p.id",
        space
            ? [res.locals.userId, res.locals.userId, space]
            : [res.locals.userId, res.locals.userId],
    );
    res.json({ data: rows.map(summary) });
});
pageRoutes.post("/", async (req, res) => {
    const space = uuid(req.body?.spaceId, "workspace ID"),
        name = title(req.body?.title ?? "Untitled"),
        user = res.locals.userId,
        id = randomUUID();
    const data = await inTransaction(async (db) => {
        if ((await workspaceRole(db, space, user)) === "viewer")
            throw new HttpError(403, "Space write permission required");
        await db.execute(
            "INSERT INTO pages (id,workspace_id,title,created_by,updated_by) VALUES (?,?,?,?,?)",
            [id, space, name, user, user],
        );
        return detail(db, user, id);
    });
    res.status(201).json({ data });
});
pageRoutes.get("/:id", async (req, res) => {
    res.json({
        data: await inTransaction((db) =>
            detail(db, res.locals.userId, uuid(req.params.id, "page ID")),
        ),
    });
});
pageRoutes.patch("/:id", async (req, res) => {
    const id = uuid(req.params.id, "page ID"),
        user = res.locals.userId,
        name = title(req.body?.title),
        items = blocks(req.body?.blocks);
    const data = await inTransaction(async (db) => {
        await db.execute("SELECT id FROM pages WHERE id=? FOR UPDATE", [id]);
        const page = await getPage(db, user, id);
        if (!page.canEdit) throw new HttpError(403, "Page write permission required");
        if (req.body?.version !== page.version)
            throw new HttpError(409, "Page changed elsewhere. Reload before editing.");
        // Keep historical blocks via soft delete; never render raw HTML.
        await db.execute(
            "UPDATE page_blocks SET deleted_at=NOW(3) WHERE page_id=? AND deleted_at IS NULL",
            [id],
        );
        for (const [i, b] of items.entries()) {
            const blockId = randomUUID();
            await db.execute(
                "INSERT INTO page_blocks (id,page_id,position,type) VALUES (?,?,?,?)",
                [blockId, id, i, b.type],
            );
            await db.execute(
                `INSERT INTO block_text_spans (id,block_id,position,content,font_family,font_size,color,highlight_color,bold,italic,underline)
                 VALUES (?,?,0,?,?,?,?,?,?,?,?)`,
                [
                    randomUUID(),
                    blockId,
                    b.text,
                    b.font,
                    b.size,
                    b.color,
                    b.highlight,
                    b.bold,
                    b.italic,
                    b.underline,
                ],
            );
        }
        await db.execute(
            "UPDATE pages SET title=?,updated_by=?,updated_at=GREATEST(NOW(3),updated_at+INTERVAL 1000 MICROSECOND) WHERE id=?",
            [name, user, id],
        );
        return detail(db, user, id);
    });
    res.json({ data });
});
pageRoutes.delete("/:id", async (req, res) => {
    const id = uuid(req.params.id, "page ID");
    await inTransaction(async (db) => {
        await db.execute("SELECT id FROM pages WHERE id=? FOR UPDATE", [id]);
        const page = await getPage(db, res.locals.userId, id);
        if (!page.canDelete) throw new HttpError(403, "Only the author can delete the page");
        await db.execute("CALL soft_delete_page(?)", [id]);
    });
    res.json({ success: true });
});
