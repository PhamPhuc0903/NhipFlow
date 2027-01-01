import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { HttpError, uuid } from "../../http";
import { limitAccount, newToken, tokenHash, publicUrl } from "../auth/AuthSecurity";
import { mailConfigured, sendMail } from "../mail/MailService";
import { lockWorkspace } from "../spaceWorkflows/SpaceWorkflowService";
import { inTransaction } from "../tickets/TicketService";
import { recordAudit } from "../production/AuditService";
import { revision } from "../requests/RequestValidation";
import { agent, customer, manager } from "./PortalRoutes";

export const communicationRoutes = Router();
const base = "/spaces/:space";
function clean(value: unknown, max: number) {
    if (typeof value !== "string" || !value.trim() || value.trim().length > max)
        throw new HttpError(400, "Invalid text (maximum " + max + " characters)");
    return value.trim();
}
const actor = (res: { locals: Record<string, unknown> }) => String(res.locals.userId);
const inviteStatus =
    "CASE WHEN accepted_at IS NOT NULL THEN 'accepted' WHEN revoked_at IS NOT NULL THEN 'revoked' WHEN expires_at<=NOW(3) THEN 'expired' ELSE 'pending' END";
communicationRoutes.get(base + "/admin/invitations", async (req, res) => {
    const space = uuid(req.params.space, "Space");
    res.json({
        data: await manager(space, actor(res), async (db) => {
            const [rows] = await db.execute<RowDataPacket[]>(
                `SELECT id,email,${inviteStatus} state,DATE_FORMAT(expires_at,'%Y-%m-%dT%H:%i:%s') expiresAt
              FROM portal_invites WHERE workspace_id=? ORDER BY created_at DESC,id LIMIT 100`,
                [space],
            );
            return { items: rows, mailConfigured: mailConfigured() };
        }),
    });
});
communicationRoutes.post(base + "/admin/invitations", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res);
    const email = clean(req.body?.email, 255).toLowerCase();
    if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,63}$/.test(email))
        throw new HttpError(400, "Enter a valid email address");
    limitAccount("portal-invite", user, 10);
    const id = randomUUID(),
        token = newToken();
    const link = new URL("/portal", publicUrl());
    link.hash = "invite=" + token;
    await manager(
        space,
        user,
        async (db) => {
            if (!mailConfigured()) throw new HttpError(409, "Email delivery is not configured");
            const [[count]] = await db.execute<RowDataPacket[]>(
                "SELECT COUNT(*) n FROM portal_invites WHERE workspace_id=? AND created_at>DATE_SUB(NOW(3),INTERVAL 1 DAY)",
                [space],
            );
            if (Number(count.n) >= 100) throw new HttpError(429, "Daily invitation limit reached");
            const [[active]] = await db.execute<RowDataPacket[]>(
                "SELECT c.user_id FROM portal_customers c JOIN users u ON u.id=c.user_id WHERE c.workspace_id=? AND c.enabled=TRUE AND u.is_active=1 AND u.deleted_at IS NULL AND LOWER(u.email)=?",
                [space, email],
            );
            if (active) throw new HttpError(409, "This account already has customer access");
            limitAccount("portal-invite-address", email, 4);
            await db.execute(
                "UPDATE portal_invites SET revoked_at=NOW(3) WHERE workspace_id=? AND email=? AND accepted_at IS NULL AND revoked_at IS NULL",
                [space, email],
            );
            await db.execute(
                "INSERT INTO portal_invites(id,workspace_id,email,token_hash,expires_at) VALUES (?,?,?,?,DATE_ADD(NOW(3),INTERVAL 7 DAY))",
                [id, space, email, tokenHash(token)],
            );
            await recordAudit(db, space, user, "portal_invitation_created", null, {
                invitationId: id,
            });
        },
        true,
    );
    try {
        await sendMail({
            to: email,
            subject: "NhipFlow – customer portal invitation",
            text:
                "You were invited to a NhipFlow service desk. Sign in or register with this email address, then accept the invitation. The link expires in 7 days. If you did not expect this email, ignore it.\n\n" +
                link.href,
            idempotencyKey: "tm-portal-invite/" + id,
        });
    } catch {
        // The raw token is never persisted; a failed or ambiguous send is revoked.
        await pool.execute(
            "UPDATE portal_invites SET revoked_at=NOW(3) WHERE id=? AND accepted_at IS NULL",
            [id],
        );
        throw new HttpError(
            502,
            "Invitation email could not be delivered. Create a new invitation to retry.",
        );
    }
    res.status(201).json({ data: { ok: true } });
});
communicationRoutes.delete(base + "/admin/invitations/:id", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "invitation"),
        user = actor(res);
    limitAccount("portal-admin", user, 60);
    await manager(
        space,
        user,
        async (db) => {
            const [result] = await db.execute<ResultSetHeader>(
                "UPDATE portal_invites SET revoked_at=NOW(3) WHERE id=? AND workspace_id=? AND accepted_at IS NULL AND revoked_at IS NULL",
                [id, space],
            );
            if (!result.affectedRows) throw new HttpError(404, "Pending invitation not found");
            await recordAudit(db, space, user, "portal_invitation_revoked", null, {
                invitationId: id,
            });
        },
        true,
    );
    res.json({ data: { ok: true } });
});
communicationRoutes.post("/invitations/accept", async (req, res) => {
    const user = actor(res),
        token = req.body?.token;
    limitAccount("portal-accept-invite", user, 20);
    if (typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token))
        throw new HttpError(400, "Invalid invitation");
    const hash = tokenHash(token);
    const space = await inTransaction(async (db) => {
        const [[candidate]] = await db.execute<RowDataPacket[]>(
            "SELECT workspace_id FROM portal_invites WHERE token_hash=?",
            [hash],
        );
        if (!candidate) throw new HttpError(404, "Invitation is invalid or expired");
        const space = String(candidate.workspace_id);
        await lockWorkspace(db, space, true);
        const [[row]] = await db.execute<RowDataPacket[]>(
            "SELECT id,email FROM portal_invites WHERE token_hash=? AND workspace_id=? AND expires_at>NOW(3) AND accepted_at IS NULL AND revoked_at IS NULL FOR UPDATE",
            [hash, space],
        );
        if (!row) throw new HttpError(404, "Invitation is invalid or expired");
        const [[account]] = await db.execute<RowDataPacket[]>(
            "SELECT email FROM users WHERE id=? AND is_active=1 AND deleted_at IS NULL FOR SHARE",
            [user],
        );
        if (!account || account.email.toLowerCase() !== row.email)
            throw new HttpError(
                403,
                "Sign in using the email address that received this invitation",
            );
        const [[count]] = await db.execute<RowDataPacket[]>(
            "SELECT COUNT(*) n FROM portal_customers WHERE workspace_id=?",
            [space],
        );
        const [[existing]] = await db.execute<RowDataPacket[]>(
            "SELECT user_id FROM portal_customers WHERE workspace_id=? AND user_id=?",
            [space, user],
        );
        if (!existing && Number(count.n) >= 500) throw new HttpError(409, "Customer limit reached");
        await db.execute(
            "INSERT INTO portal_customers(workspace_id,user_id) VALUES (?,?) ON DUPLICATE KEY UPDATE enabled=TRUE",
            [space, user],
        );
        await db.execute("UPDATE portal_invites SET accepted_at=NOW(3) WHERE id=?", [row.id]);
        await recordAudit(db, space, user, "portal_invitation_accepted", user, {
            invitationId: row.id,
        });
        return space;
    }, true);
    res.json({ data: { spaceId: space } });
});
const scopedEvents = `FROM portal_events e JOIN request_submissions r ON r.id=e.request_id
    JOIN tickets t ON t.id=r.ticket_id AND t.deleted_at IS NULL
    WHERE t.workspace_id=? AND r.requester_id=?`;
communicationRoutes.get(base + "/inbox", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res),
        page = Number(req.query.page ?? 1);
    if (!Number.isInteger(page) || page < 1 || page > 100000)
        throw new HttpError(400, "Invalid page");
    res.json({
        data: await customer(space, user, async (db) => {
            const [rows] = await db.execute<RowDataPacket[]>(
                "SELECT e.id,e.request_id requestId,r.submitted_title title,e.kind,DATE_FORMAT(e.created_at,'%Y-%m-%dT%H:%i:%s') createdAt,(e.read_at IS NOT NULL) isRead " +
                    scopedEvents +
                    " ORDER BY e.created_at DESC,e.id DESC LIMIT 31 OFFSET ?",
                [space, user, (page - 1) * 30],
            );
            const [[count]] = await db.execute<RowDataPacket[]>(
                "SELECT COUNT(*) n " + scopedEvents + " AND e.read_at IS NULL",
                [space, user],
            );
            const [[pref]] = await db.execute<RowDataPacket[]>(
                "SELECT email_enabled FROM portal_preferences WHERE workspace_id=? AND user_id=?",
                [space, user],
            );
            return {
                items: rows
                    .slice(0, 30)
                    .map(({ isRead, ...row }) => ({ ...row, read: Boolean(isRead) })),
                unread: Number(count.n),
                hasMore: rows.length > 30,
                emailEnabled: Boolean(pref?.email_enabled),
            };
        }),
    });
});
communicationRoutes.post(base + "/inbox/read", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res);
    const id = req.body?.id === null ? null : uuid(req.body?.id, "notification");
    limitAccount("portal-inbox", user, 120);
    await customer(space, user, async (db) => {
        await db.execute(
            `UPDATE portal_events e JOIN request_submissions r ON r.id=e.request_id
            JOIN tickets t ON t.id=r.ticket_id AND t.deleted_at IS NULL
            SET e.read_at=COALESCE(e.read_at,NOW(3)) WHERE t.workspace_id=? AND r.requester_id=? AND (? IS NULL OR e.id=?)`,
            [space, user, id, id],
        );
    });
    res.json({ data: { ok: true } });
});
communicationRoutes.patch(base + "/preferences", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res),
        enabled = req.body?.emailEnabled;
    if (typeof enabled !== "boolean") throw new HttpError(400, "Choose enabled or disabled");
    limitAccount("portal-inbox", user, 120);
    await customer(space, user, async (db) => {
        await db.execute(
            "INSERT INTO portal_preferences(workspace_id,user_id,email_enabled) VALUES (?,?,?) ON DUPLICATE KEY UPDATE email_enabled=VALUES(email_enabled)",
            [space, user, enabled],
        );
        if (!enabled)
            await db.execute(
                `UPDATE portal_events e JOIN request_submissions r ON r.id=e.request_id JOIN tickets t ON t.id=r.ticket_id
                SET e.email_state='skipped',e.to_email=NULL WHERE t.workspace_id=? AND r.requester_id=? AND e.email_state='pending'`,
                [space, user],
            );
    });
    res.json({ data: { ok: true } });
});
async function listTemplates(db: PoolConnection, space: string) {
    const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT id,title,body,revision FROM portal_templates WHERE workspace_id=? ORDER BY title,id",
        [space],
    );
    return rows;
}
communicationRoutes.get(base + "/admin/templates", async (req, res) => {
    const space = uuid(req.params.space, "Space");
    res.json({ data: await manager(space, actor(res), (db) => listTemplates(db, space)) });
});
communicationRoutes.get(base + "/agent/:id/templates", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "request");
    res.json({
        data: await agent(space, id, actor(res), false, (db, _row, canEdit) =>
            canEdit ? listTemplates(db, space) : Promise.resolve([]),
        ),
    });
});
communicationRoutes.post(base + "/admin/templates", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = actor(res),
        title = clean(req.body?.title, 100),
        body = clean(req.body?.body, 4000);
    limitAccount("portal-admin", user, 60);
    await manager(
        space,
        user,
        async (db) => {
            const [[count]] = await db.execute<RowDataPacket[]>(
                "SELECT COUNT(*) n FROM portal_templates WHERE workspace_id=?",
                [space],
            );
            if (Number(count.n) >= 100) throw new HttpError(409, "Template limit reached");
            await db.execute(
                "INSERT INTO portal_templates(id,workspace_id,title,body) VALUES (?,?,?,?)",
                [randomUUID(), space, title, body],
            );
        },
        true,
    );
    res.status(201).json({ data: { ok: true } });
});
communicationRoutes.put(base + "/admin/templates/:id", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "template"),
        user = actor(res),
        title = clean(req.body?.title, 100),
        body = clean(req.body?.body, 4000),
        version = revision(req.body?.revision);
    limitAccount("portal-admin", user, 60);
    await manager(
        space,
        user,
        async (db) => {
            const [result] = await db.execute<ResultSetHeader>(
                "UPDATE portal_templates SET title=?,body=?,revision=revision+1 WHERE workspace_id=? AND id=? AND revision=?",
                [title, body, space, id, version],
            );
            if (!result.affectedRows)
                throw new HttpError(409, "Template changed or removed. Reload.");
        },
        true,
    );
    res.json({ data: { ok: true } });
});
communicationRoutes.delete(base + "/admin/templates/:id", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "template"),
        user = actor(res);
    limitAccount("portal-admin", user, 60);
    await manager(
        space,
        user,
        async (db) => {
            const [result] = await db.execute<ResultSetHeader>(
                "DELETE FROM portal_templates WHERE workspace_id=? AND id=?",
                [space, id],
            );
            if (!result.affectedRows) throw new HttpError(404, "Template not found");
        },
        true,
    );
    res.json({ data: { ok: true } });
});
