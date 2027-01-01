import { lockWorkspace } from "../spaceWorkflows/SpaceWorkflowService";
import { randomUUID, randomBytes } from "node:crypto";
import { Router, type Request } from "express";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { HttpError, uuid } from "../../http";
import { tokenHash, limitIp, limitAccount } from "../auth/AuthSecurity";
import {
    inTransaction,
    listTicketsPage,
    getTicket,
    createTicketInTransaction,
    updateTicketInTransaction,
} from "../tickets/TicketService";
import { object } from "../workflows/WorkflowValidation";
import { enforceApiPolicy, governanceEvent } from "../security/GovernanceService";
import { requireRole } from "./IntegrationAccess";

export const tokenRoutes = Router();
export const publicTicketRoutes = Router();

tokenRoutes.get("/spaces/:space/tokens", async (req, res) => {
    const space = uuid(req.params.space, "space"),
        user = res.locals.userId;
    await requireRole(pool, space, user);
    const [rows] = await pool.execute<RowDataPacket[]>(
        "SELECT id,name,scope,expires_at AS expiresAt,created_at AS createdAt,last_used_at AS lastUsedAt,revoked_at AS revokedAt FROM tm_api_tokens WHERE workspace_id=? AND user_id=? ORDER BY created_at DESC LIMIT 100",
        [space, user],
    );
    res.json({ data: rows });
});

tokenRoutes.post("/spaces/:space/tokens", async (req, res) => {
    const space = uuid(req.params.space, "space"),
        user = res.locals.userId;
    const b = object(req.body, "token");
    if (
        typeof b.name !== "string" ||
        !b.name.trim() ||
        [...b.name.trim()].length > 100 ||
        !["read", "write"].includes(String(b.scope)) ||
        ![7, 30, 90].includes(Number(b.days))
    )
        throw new HttpError(400, "Provide a name, read or write scope, and 7, 30 or 90 days");
    const name = b.name.trim(),
        scope = String(b.scope),
        days = Number(b.days);
    limitAccount("api-token-create", user, 30);
    const id = randomUUID(),
        secret = "tm_api_" + randomBytes(32).toString("hex");
    await inTransaction(async (db) => {
        await db.execute("SELECT id FROM users WHERE id=? FOR UPDATE", [user]);
        const role = await requireRole(db, space, user, false, true);
        const org = await enforceApiPolicy(db, space, scope === "write", days);
        if (scope === "write" && role === "viewer")
            throw new HttpError(403, "Viewer cannot create a write token");
        const [[count]] = await db.execute<RowDataPacket[]>(
            "SELECT COUNT(*) AS total FROM tm_api_tokens WHERE user_id=? AND workspace_id=? AND revoked_at IS NULL AND expires_at>NOW(3)",
            [user, space],
        );
        if (Number(count.total) >= 20)
            throw new HttpError(409, "Maximum 20 active tokens per Space");
        await db.execute(
            "INSERT INTO tm_api_tokens(id,workspace_id,user_id,name,token_hash,scope,expires_at) VALUES (?,?,?,?,?,?,DATE_ADD(NOW(3),INTERVAL ? DAY))",
            [id, space, user, name, tokenHash(secret), scope, days],
        );
        if (org)
            await governanceEvent(db, org, user, "token_created", {
                tokenId: id,
                spaceId: space,
                scope,
                days,
            });
    });
    res.status(201).json({ data: { id, secret } });
});

tokenRoutes.delete("/tokens/:id", async (req, res) => {
    const id = uuid(req.params.id, "token"),
        user = String(res.locals.userId);
    await inTransaction(async (db) => {
        const [[token]] = await db.execute<RowDataPacket[]>(
            "SELECT workspace_id,revoked_at FROM tm_api_tokens WHERE id=? AND user_id=? FOR UPDATE",
            [id, user],
        );
        if (!token) throw new HttpError(404, "Token not found");
        if (token.revoked_at) return;
        const [[space]] = await db.execute<RowDataPacket[]>(
            "SELECT organization_id FROM workspaces WHERE id=? FOR SHARE",
            [token.workspace_id],
        );
        await db.execute("UPDATE tm_api_tokens SET revoked_at=NOW(3) WHERE id=?", [id]);
        if (space?.organization_id)
            await governanceEvent(db, String(space.organization_id), user, "token_revoked", {
                tokenId: id,
                spaceId: token.workspace_id,
            });
    }, true);
    res.json({ data: true });
});

async function tokenAction<T>(
    req: Request,
    write: boolean,
    action: (db: PoolConnection, user: string, space: string) => Promise<T>,
) {
    limitIp(req, "public-api", 600);
    const token = /^Bearer (tm_api_[a-f0-9]{64})$/i.exec(req.get("authorization") ?? "")?.[1];
    if (!token) throw new HttpError(401, "API token required");
    const space = uuid(req.params.space, "space");
    return inTransaction(async (db) => {
        const [rows] = await db.execute<RowDataPacket[]>(
            "SELECT id,user_id,workspace_id,scope,created_at FROM tm_api_tokens WHERE token_hash=? AND revoked_at IS NULL AND expires_at>NOW(3) FOR UPDATE",
            [tokenHash(token)],
        );
        if (!rows.length) throw new HttpError(401, "Invalid or expired API token");
        const row = rows[0],
            user = String(row.user_id);
        limitAccount("public-api-token", String(row.id), 240);
        if (row.workspace_id !== space)
            throw new HttpError(403, "Token is scoped to another Space");
        const role = await requireRole(db, space, user, false, true);
        await enforceApiPolicy(db, space, write, undefined, row.created_at);
        if (write && (row.scope !== "write" || role === "viewer"))
            throw new HttpError(403, "Write permission required");
        const data = await action(db, user, space);
        await db.execute("UPDATE tm_api_tokens SET last_used_at=NOW(3) WHERE id=?", [row.id]);
        return data;
    }, true);
}
publicTicketRoutes.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});
publicTicketRoutes.get("/spaces/:space/tickets", async (req, res) => {
    const after = req.query.after === undefined ? null : uuid(req.query.after, "cursor");
    res.json({
        data: await tokenAction(req, false, (db, user, space) =>
            listTicketsPage(db, user, space, after),
        ),
    });
});
publicTicketRoutes.get("/spaces/:space/tickets/:id", async (req, res) => {
    const id = uuid(req.params.id, "ticket");
    res.json({
        data: await tokenAction(req, false, async (db, user, space) => {
            const t = await getTicket(user, id, db);
            if (t.workspaceId !== space) throw new HttpError(404, "Ticket not found");
            return t;
        }),
    });
});
publicTicketRoutes.post("/spaces/:space/tickets", async (req, res) => {
    const b = object(req.body, "ticket");
    res.status(201).json({
        data: await tokenAction(req, true, (db, user, space) => {
            if (b.workspaceId !== undefined && b.workspaceId !== space)
                throw new HttpError(400, "Space mismatch");
            if (b.assignees !== undefined || b.tags !== undefined)
                throw new HttpError(400, "API creation does not accept assignees or tags");
            return createTicketInTransaction(db, user, { ...b, workspaceId: space });
        }),
    });
});
publicTicketRoutes.patch("/spaces/:space/tickets/:id", async (req, res) => {
    const id = uuid(req.params.id, "ticket"),
        b = object(req.body, "ticket patch");
    if (Object.keys(b).length !== 1 || !("status" in b || "stageId" in b))
        throw new HttpError(400, "Only status or workflow stage can be updated by this API");
    res.json({
        data: await tokenAction(req, true, async (db, user, space) => {
            await lockWorkspace(db, space);
            await db.execute(
                "SELECT id FROM tickets WHERE id=? AND deleted_at IS NULL FOR UPDATE",
                [id],
            );
            const t = await getTicket(user, id, db);
            if (t.workspaceId !== space) throw new HttpError(404, "Ticket not found");
            return updateTicketInTransaction(db, user, id, b);
        }),
    });
});
