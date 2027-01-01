import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { HttpError } from "../../http";

export type Policy = {
    apiMode: "allow" | "read_only" | "disabled";
    tokenMaxDays: number;
    verifiedEmailRequired: boolean;
    allowedDomain: string | null;
    retentionDays: number;
    revision: number;
};
export async function policy(
    db: PoolConnection | typeof pool,
    org: string,
    lock = false,
): Promise<Policy> {
    const [[row]] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM organization_security_policies WHERE organization_id=?" +
            (lock ? " FOR SHARE" : ""),
        [org],
    );
    return {
        apiMode: row?.api_mode ?? "allow",
        tokenMaxDays: Number(row?.token_max_days ?? 90),
        verifiedEmailRequired: Boolean(row?.verified_email_required),
        allowedDomain: row?.allowed_domain ?? null,
        retentionDays: Number(row?.retention_days ?? 365),
        revision: Number(row?.revision ?? 0),
    };
}
export async function governanceEvent(
    db: PoolConnection,
    org: string,
    actor: string,
    action: string,
    details: Record<string, unknown> = {},
) {
    await db.execute(
        "INSERT INTO organization_security_events(organization_id,actor_id,action,details) VALUES (?,?,?,?)",
        [org, actor, action, JSON.stringify(details)],
    );
}
export async function enforceAdmission(db: PoolConnection, org: string, user: RowDataPacket) {
    const p = await policy(db, org, true);
    if ((p.verifiedEmailRequired || p.allowedDomain) && !user.email_verified)
        throw new HttpError(403, "Organization requires a verified email for new members.");
    if (p.allowedDomain && String(user.email).toLowerCase().split("@").at(-1) !== p.allowedDomain)
        throw new HttpError(403, "Email domain is not allowed by organization policy.");
}

// Lock the parent organization on the same transaction as token use / issuance.
// A policy change takes the exclusive lock; a Space adoption cannot race this check.
export async function enforceApiPolicy(
    db: PoolConnection,
    space: string,
    write: boolean,
    days?: number,
    createdAt?: Date | string,
) {
    const [[w]] = await db.execute<RowDataPacket[]>(
        "SELECT organization_id FROM workspaces WHERE id=? AND deleted_at IS NULL FOR SHARE",
        [space],
    );
    if (!w?.organization_id) return null;
    const org = String(w.organization_id);
    await db.execute("SELECT id FROM organizations WHERE id=? FOR SHARE", [org]);
    const p = await policy(db, org, true);
    if (p.apiMode === "disabled" || (p.apiMode === "read_only" && write))
        throw new HttpError(403, "API access is restricted by organization policy.");
    if (days !== undefined && days > p.tokenMaxDays)
        throw new HttpError(403, "Token lifetime exceeds organization policy.");
    if (createdAt) {
        const [[row]] = await db.execute<RowDataPacket[]>(
            "SELECT TIMESTAMPADD(DAY,?,?)>NOW(3) active",
            [p.tokenMaxDays, createdAt],
        );
        if (!row.active)
            throw new HttpError(403, "Token has exceeded the organization lifetime limit.");
    }
    return org;
}
