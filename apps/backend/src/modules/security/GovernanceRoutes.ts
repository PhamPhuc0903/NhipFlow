import { Router } from "express";
import type { RowDataPacket, ResultSetHeader } from "mysql2/promise";
import { HttpError, uuid } from "../../http";
import { organizationManager, organizationRole } from "../organizations/OrganizationAccess";
import { inTransaction } from "../tickets/TicketService";
import { governanceEvent, policy } from "./GovernanceService";
import { limitAccount } from "../auth/AuthSecurity";

export const governanceRoutes = Router();
governanceRoutes.get("/:org", async (req, res) => {
    const org = uuid(req.params.org, "organization");
    const data = await inTransaction(async (db) => {
        const role = await organizationRole(db, org, res.locals.userId, true);
        if (role === "member")
            throw new HttpError(403, "Organization management permission required");
        const [events] = await db.execute<RowDataPacket[]>(
            `SELECT CAST(e.id AS CHAR) id,e.action,e.details,e.actor_id actorId,u.full_name actorName,
          DATE_FORMAT(e.created_at,'%Y-%m-%d %H:%i:%s') createdAt
          FROM organization_security_events e LEFT JOIN users u ON u.id=e.actor_id
          WHERE e.organization_id=? ORDER BY e.id DESC LIMIT 100`,
            [org],
        );
        const [[counts]] = await db.execute<RowDataPacket[]>(
            `SELECT COUNT(*) members,COALESCE(SUM(COALESCE(f.enabled,0)),0) mfaEnabled
        FROM organization_members m JOIN users u ON u.id=m.user_id AND u.is_active=1 AND u.deleted_at IS NULL
        LEFT JOIN account_mfa f ON f.user_id=m.user_id WHERE m.organization_id=?`,
            [org],
        );
        const current = await policy(db, org);
        const [tokens] = await db.execute<RowDataPacket[]>(
            `SELECT t.id,t.name,t.scope,w.name spaceName,u.full_name ownerName,
            DATE_FORMAT(t.created_at,'%Y-%m-%d %H:%i:%s') createdAt,
            DATE_FORMAT(t.expires_at,'%Y-%m-%d %H:%i:%s') expiresAt,
            DATE_FORMAT(t.last_used_at,'%Y-%m-%d %H:%i:%s') lastUsedAt,
            (t.created_at + INTERVAL ? DAY > NOW(3)) ageAllowed
         FROM tm_api_tokens t JOIN workspaces w ON w.id=t.workspace_id AND w.deleted_at IS NULL
         JOIN users u ON u.id=t.user_id
         WHERE w.organization_id=? AND t.revoked_at IS NULL AND t.expires_at>NOW(3)
         ORDER BY t.created_at DESC,t.id LIMIT 200`,
            [current.tokenMaxDays, org],
        );
        return {
            role,
            policy: current,
            events,
            counts: { members: Number(counts.members), mfaEnabled: Number(counts.mfaEnabled) },
            tokens,
        };
    });
    res.json({ data });
});
governanceRoutes.put("/:org/policy", async (req, res) => {
    const org = uuid(req.params.org, "organization"),
        actor = String(res.locals.userId);
    const b = req.body;
    const domain =
        typeof b?.allowedDomain === "string"
            ? b.allowedDomain.trim().toLowerCase()
            : b?.allowedDomain;
    if (
        !b ||
        !["allow", "read_only", "disabled"].includes(b.apiMode) ||
        ![7, 30, 90].includes(b.tokenMaxDays) ||
        ![90, 180, 365].includes(b.retentionDays) ||
        typeof b.verifiedEmailRequired !== "boolean" ||
        !Number.isSafeInteger(b.revision) ||
        b.revision < 0 ||
        (domain !== null &&
            (typeof domain !== "string" ||
                domain.length > 253 ||
                !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(
                    domain,
                )))
    )
        throw new HttpError(400, "Invalid security policy");
    limitAccount("org-security-policy", actor, 20);
    const data = await inTransaction(async (db) => {
        if ((await organizationManager(db, org, actor)) !== "owner")
            throw new HttpError(403, "Only the organization owner can update security policies");
        const before = await policy(db, org, true);
        if (before.revision !== b.revision)
            throw new HttpError(409, "Policy changed. Refresh first.");
        await db.execute(
            `INSERT INTO organization_security_policies(organization_id,api_mode,token_max_days,verified_email_required,allowed_domain,retention_days,revision)
          VALUES (?,?,?,?,?,?,1) ON DUPLICATE KEY UPDATE api_mode=VALUES(api_mode),token_max_days=VALUES(token_max_days),verified_email_required=VALUES(verified_email_required),
          allowed_domain=VALUES(allowed_domain),retention_days=VALUES(retention_days),revision=revision+1`,
            [
                org,
                b.apiMode,
                b.tokenMaxDays,
                b.verifiedEmailRequired || Boolean(domain),
                domain,
                b.retentionDays,
            ],
        );
        const after = await policy(db, org, true);
        await governanceEvent(db, org, actor, "policy_changed", { before, after });
        return after;
    }, true);
    res.json({ data });
});
governanceRoutes.delete("/:org/tokens/:token", async (req, res) => {
    const org = uuid(req.params.org, "organization"),
        actor = String(res.locals.userId),
        id = uuid(req.params.token, "token");
    limitAccount("org-token-revoke", actor, 60);
    await inTransaction(async (db) => {
        if ((await organizationManager(db, org, actor)) !== "owner")
            throw new HttpError(403, "Only the organization owner can revoke organization tokens");
        const [result] = await db.execute<ResultSetHeader>(
            `UPDATE tm_api_tokens t JOIN workspaces w ON w.id=t.workspace_id
            SET t.revoked_at=NOW(3) WHERE t.id=? AND w.organization_id=? AND t.revoked_at IS NULL`,
            [id, org],
        );
        if (!result.affectedRows) throw new HttpError(404, "Active token not found");
        await governanceEvent(db, org, actor, "token_revoked", { tokenId: id });
    }, true);
    res.json({ data: true });
});
governanceRoutes.post("/:org/purge", async (req, res) => {
    const org = uuid(req.params.org, "organization"),
        actor = String(res.locals.userId);
    if (req.body?.confirm !== true) throw new HttpError(400, "Explicit confirmation required");
    limitAccount("org-audit-purge", actor, 10);
    const data = await inTransaction(async (db) => {
        if ((await organizationManager(db, org, actor)) !== "owner")
            throw new HttpError(403, "Only the organization owner can purge old governance events");
        const p = await policy(db, org, true);
        const [result] = await db.execute<ResultSetHeader>(
            "DELETE FROM organization_security_events WHERE organization_id=? AND created_at < NOW(3)-INTERVAL ? DAY ORDER BY created_at,id LIMIT 10000",
            [org, p.retentionDays],
        );
        await governanceEvent(db, org, actor, "audit_purged", {
            count: result.affectedRows,
            retentionDays: p.retentionDays,
        });
        return { count: result.affectedRows };
    }, true);
    res.json({ data });
});
