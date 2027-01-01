import { createHash, randomUUID } from "node:crypto";
import { Router } from "express";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { HttpError, uuid } from "../../http";
import { limitAccount } from "../auth/AuthSecurity";
import { lockWorkspace } from "../spaceWorkflows/SpaceWorkflowService";
import {
    createTicketInTransaction,
    getTicket,
    inTransaction,
    updateTicketInTransaction,
} from "../tickets/TicketService";
import { requireRole, activeRole, isManager } from "./IntegrationAccess";
import { githubNumber, githubRecord, githubRepoName } from "./GithubAppConfig";
import {
    githubIssuesConfigured,
    issueClient,
    parseRemoteIssue,
    type IssueFields,
    type RemoteIssue,
} from "./GithubIssueClient";

export const githubIssueRoutes = Router();
type Ticket = Awaited<ReturnType<typeof getTicket>>;
const projection = (t: Ticket): IssueFields => ({
    title: t.title,
    body: t.description ?? "",
    state: t.status === "completed" ? "closed" : "open",
});
const hash = (x: IssueFields) =>
    createHash("sha256")
        .update(JSON.stringify([x.title, x.body, x.state]))
        .digest("hex");

async function config(db: PoolConnection, integration: string, user: string, space?: string) {
    const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM github_integrations WHERE id=? FOR UPDATE",
        [integration],
    );
    const r = rows[0];
    if (!r || (space && r.workspace_id !== space)) throw new HttpError(404, "Repository not found");
    await lockWorkspace(db, r.workspace_id);
    await requireRole(db, r.workspace_id, user, true, true);
    if (
        !r.enabled ||
        r.app_access_revoked ||
        !r.app_installation_id ||
        !r.app_repository_id ||
        !isManager(await activeRole(db, r.workspace_id, r.configured_by, true))
    )
        throw new HttpError(409, "Connect an active GitHub App repository first");
    return r;
}
function client(r: RowDataPacket) {
    const installationId = githubNumber(String(r.app_installation_id));
    const repositoryId = githubNumber(String(r.app_repository_id));
    if (!installationId || !repositoryId) throw new HttpError(409, "Invalid repository identity");
    return issueClient({ repo: githubRepoName(r.repo), installationId, repositoryId });
}
async function editable(db: PoolConnection, r: RowDataPacket, id: string, user: string) {
    await db.execute("SELECT id FROM tickets WHERE id=? AND deleted_at IS NULL FOR UPDATE", [id]);
    const t = await getTicket(user, id, db);
    if (t.workspaceId !== r.workspace_id || !t.canEdit)
        throw new HttpError(403, "Ticket edit permission required in this Space");
    return t;
}
async function linkRow(db: PoolConnection, id: string) {
    const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM github_issue_links WHERE ticket_id=? FOR UPDATE",
        [id],
    );
    return rows[0];
}
async function bump(db: PoolConnection, id: string) {
    await db.execute(
        "INSERT INTO realtime_ticket_versions(ticket_id,revision) VALUES (?,1) ON DUPLICATE KEY UPDATE revision=revision+1",
        [id],
    );
}
async function recordSync(db: PoolConnection, id: string, remote: RemoteIssue, actor: string) {
    await db.execute(
        "UPDATE github_issue_links SET issue_number=?,issue_id=?,sync_hash=?,remote_updated=?,sync_state='synced',synced_at=NOW(3),actor_id=? WHERE ticket_id=?",
        [remote.number, remote.id, hash(remote), remote.updated, actor, id],
    );
    await bump(db, id);
}
async function flag(
    db: PoolConnection,
    id: string,
    state: "conflict" | "blocked",
    observed?: string,
) {
    await db.execute(
        "UPDATE github_issue_links SET sync_state=?,remote_updated=COALESCE(?,remote_updated) WHERE ticket_id=?",
        [state, observed ?? null, id],
    );
    await bump(db, id);
}
async function ensureUnique(
    db: PoolConnection,
    integration: string,
    number: string,
    ticketId?: string,
) {
    const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT ticket_id FROM github_issue_links WHERE integration_id=? AND issue_number=? FOR UPDATE",
        [integration, number],
    );
    if (rows.length && rows[0].ticket_id !== ticketId)
        throw new HttpError(409, "This issue is already linked to a ticket in this Space");
}
async function addDevLink(db: PoolConnection, integration: string, ticket: string, actor: string) {
    await db.execute(
        "INSERT IGNORE INTO github_ticket_links(id,integration_id,ticket_id,actor_id) VALUES (?,?,?,?)",
        [randomUUID(), integration, ticket, actor],
    );
}
async function applyRemote(db: PoolConnection, ticket: Ticket, actor: string, remote: RemoteIssue) {
    const local = projection(ticket);
    const patch: Record<string, unknown> = {};
    if (local.title !== remote.title) patch.title = remote.title;
    if (local.body !== remote.body) patch.description = remote.body || null;
    if (local.state !== remote.state)
        patch.status = remote.state === "closed" ? "completed" : "open";
    if (Object.keys(patch).length) await updateTicketInTransaction(db, actor, ticket.id, patch);
    return Object.keys(patch).length > 0;
}
async function available(space: string) {
    const [rows] = await pool.execute<RowDataPacket[]>(
        "SELECT id,repo FROM github_integrations WHERE workspace_id=? AND enabled=TRUE AND app_access_revoked=FALSE AND app_installation_id IS NOT NULL ORDER BY repo",
        [space],
    );
    return rows;
}
async function linkedIntegration(id: string) {
    const [rows] = await pool.execute<RowDataPacket[]>(
        "SELECT integration_id FROM github_issue_links WHERE ticket_id=?",
        [id],
    );
    if (!rows.length) throw new HttpError(404, "No linked GitHub Issue");
    return String(rows[0].integration_id);
}
function issueNumber(value: unknown) {
    const number = githubNumber(value);
    if (!number) throw new HttpError(400, "Enter a valid issue number, without #");
    return number;
}
function verifyIdentity(remote: RemoteIssue, row: RowDataPacket) {
    if (remote.id !== String(row.issue_id) || remote.number !== String(row.issue_number))
        throw new HttpError(409, "The issue identity changed. Reconnect it before synchronizing.");
}

githubIssueRoutes.get("/spaces/:space/issues", async (req, res) => {
    const space = uuid(req.params.space, "space");
    await requireRole(pool, space, res.locals.userId, true);
    res.json({ data: { configured: githubIssuesConfigured(), repos: await available(space) } });
});
githubIssueRoutes.post("/spaces/:space/issues/import", async (req, res) => {
    const space = uuid(req.params.space, "space"),
        user = String(res.locals.userId);
    const b = githubRecord(req.body),
        integration = uuid(b.integrationId, "integration"),
        number = issueNumber(b.number);
    limitAccount("github-issue-write", user, 30);
    const data = await inTransaction(async (db) => {
        const r = await config(db, integration, user, space);
        await ensureUnique(db, integration, number);
        const remote = await (await client(r)).read(number);
        if (remote.number !== number) throw new HttpError(409, "Issue identity changed");
        const ticket = await createTicketInTransaction(db, user, {
            workspaceId: space,
            title: remote.title,
            description: remote.body || null,
            status: remote.state === "closed" ? "completed" : "open",
        });
        await db.execute(
            "INSERT INTO github_issue_links(ticket_id,integration_id,actor_id) VALUES (?,?,?)",
            [ticket.id, integration, user],
        );
        await addDevLink(db, integration, ticket.id, user);
        await recordSync(db, ticket.id, remote, user);
        return { ticketId: ticket.id };
    }, true);
    res.status(201).json({ data });
});
githubIssueRoutes.get("/tickets/:id/issue", async (req, res) => {
    const id = uuid(req.params.id, "ticket"),
        user = String(res.locals.userId);
    const t = await getTicket(user, id);
    const manager = isManager(await requireRole(pool, t.workspaceId, user));
    const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT l.*,g.repo,g.enabled,g.app_access_revoked FROM github_issue_links l
         JOIN github_integrations g ON g.id=l.integration_id WHERE l.ticket_id=? AND g.workspace_id=?`,
        [id, t.workspaceId],
    );
    const l = rows[0];
    res.json({
        data: {
            configured: githubIssuesConfigured(),
            canManage: manager && t.canEdit,
            repos: manager && t.canEdit && !l ? await available(t.workspaceId) : [],
            link: l
                ? {
                      repo: l.repo,
                      number: l.issue_number ? String(l.issue_number) : null,
                      state: l.sync_state,
                      enabled: Boolean(l.enabled && !l.app_access_revoked),
                      localChanged: l.sync_hash !== hash(projection(t)),
                      syncedAt: l.synced_at,
                  }
                : null,
        },
    });
});
// Reserve before posting. If the outcome is uncertain, never create a second issue
// automatically; the user can attach the issue that actually appeared on GitHub.
githubIssueRoutes.post("/tickets/:id/issue/create", async (req, res) => {
    const id = uuid(req.params.id, "ticket"),
        user = String(res.locals.userId);
    const b = githubRecord(req.body),
        integration = uuid(b.integrationId, "integration");
    if (b.confirm !== true) throw new HttpError(400, "Confirm publication to GitHub");
    if (!githubIssuesConfigured()) throw new HttpError(503, "GitHub Issues is not configured");
    limitAccount("github-issue-write", user, 30);
    await inTransaction(async (db) => {
        const r = await config(db, integration, user);
        const t = await editable(db, r, id, user);
        if (t.status === "completed")
            throw new HttpError(409, "Create issues from an active ticket");
        if (await linkRow(db, id))
            throw new HttpError(409, "Ticket already has a linked or pending issue");
        await db.execute(
            "INSERT INTO github_issue_links(ticket_id,integration_id,actor_id) VALUES (?,?,?)",
            [id, integration, user],
        );
    }, true);
    await inTransaction(async (db) => {
        const r = await config(db, integration, user);
        const t = await editable(db, r, id, user);
        const l = await linkRow(db, id);
        if (!l || l.integration_id !== integration || l.actor_id !== user || l.issue_number)
            throw new HttpError(409, "Issue reservation changed. Refresh the ticket.");
        if (t.status === "completed")
            throw new HttpError(409, "Create issues from an active ticket");
        const remote = await (await client(r)).create(projection(t));
        await ensureUnique(db, integration, remote.number, id);
        await addDevLink(db, integration, id, user);
        await recordSync(db, id, remote, user);
    }, true);
    res.status(201).json({ data: true });
});
githubIssueRoutes.post("/tickets/:id/issue/attach", async (req, res) => {
    const id = uuid(req.params.id, "ticket"),
        user = String(res.locals.userId);
    const b = githubRecord(req.body),
        integration = uuid(b.integrationId, "integration"),
        number = issueNumber(b.number);
    limitAccount("github-issue-write", user, 30);
    await inTransaction(async (db) => {
        const r = await config(db, integration, user);
        const t = await editable(db, r, id, user);
        if (await linkRow(db, id))
            throw new HttpError(409, "Ticket already has a linked or pending issue");
        await ensureUnique(db, integration, number, id);
        const remote = await (await client(r)).read(number);
        if (remote.number !== number) throw new HttpError(409, "Issue identity changed");
        await db.execute(
            "INSERT INTO github_issue_links(ticket_id,integration_id,actor_id) VALUES (?,?,?)",
            [id, integration, user],
        );
        await linkExisting(db, integration, t, user, remote);
    }, true);
    res.status(201).json({ data: true });
});
async function linkExisting(
    db: PoolConnection,
    integration: string,
    t: Ticket,
    user: string,
    remote: RemoteIssue,
) {
    await addDevLink(db, integration, t.id, user);
    await recordSync(db, t.id, remote, user);
    if (hash(projection(t)) !== hash(remote)) {
        await db.execute(
            "UPDATE github_issue_links SET sync_hash=NULL,sync_state='conflict',synced_at=NULL WHERE ticket_id=?",
            [t.id],
        );
        await bump(db, t.id);
    }
}
githubIssueRoutes.post("/tickets/:id/issue/recover", async (req, res) => {
    const id = uuid(req.params.id, "ticket"),
        user = String(res.locals.userId);
    const number = issueNumber(githubRecord(req.body).number);
    limitAccount("github-issue-write", user, 30);
    const integration = await linkedIntegration(id);
    await inTransaction(async (db) => {
        const r = await config(db, integration, user);
        const t = await editable(db, r, id, user);
        const l = await linkRow(db, id);
        if (!l || l.integration_id !== integration || l.issue_number)
            throw new HttpError(409, "No pending issue");
        await ensureUnique(db, integration, number, id);
        const remote = await (await client(r)).read(number);
        if (remote.number !== number) throw new HttpError(409, "Issue identity changed");
        await linkExisting(db, integration, t, user, remote);
    }, true);
    res.json({ data: true });
});
githubIssueRoutes.post("/tickets/:id/issue/sync", async (req, res) => {
    const id = uuid(req.params.id, "ticket"),
        user = String(res.locals.userId);
    const b = githubRecord(req.body);
    if (
        (b.direction !== "push" && b.direction !== "pull") ||
        (b.force !== undefined && typeof b.force !== "boolean")
    )
        throw new HttpError(400, "Choose pull or push");
    if (b.direction === "push" && b.confirm !== true)
        throw new HttpError(400, "Confirm publication to GitHub");
    limitAccount("github-issue-write", user, 30);
    const integration = await linkedIntegration(id);
    const conflict = await inTransaction(async (db) => {
        const r = await config(db, integration, user);
        const t = await editable(db, r, id, user);
        const l = await linkRow(db, id);
        if (!l || l.integration_id !== integration || !l.issue_number)
            throw new HttpError(409, "Recover the pending issue first");
        const gh = await client(r);
        const remote = await gh.read(String(l.issue_number));
        verifyIdentity(remote, l);
        const local = projection(t),
            localHash = hash(local),
            remoteHash = hash(remote);
        if (localHash === remoteHash) {
            await recordSync(db, id, remote, user);
            return false;
        }
        if (
            !b.force &&
            (b.direction === "push" ? remoteHash !== l.sync_hash : localHash !== l.sync_hash)
        ) {
            await flag(db, id, "conflict", remote.updated);
            return true;
        }
        if (b.direction === "push") {
            const patch: Partial<IssueFields> = {};
            if (local.title !== remote.title) patch.title = local.title;
            if (local.body !== remote.body) patch.body = local.body;
            if (local.state !== remote.state) patch.state = local.state;
            const changed = await gh.update(remote.number, patch);
            verifyIdentity(changed, l);
            await recordSync(db, id, changed, user);
        } else {
            await applyRemote(db, t, user, remote);
            await recordSync(db, id, remote, user);
        }
        return false;
    }, true);
    if (conflict)
        throw new HttpError(
            409,
            "Changes would be overwritten. Review both sides, then choose an explicit resolution.",
        );
    res.json({ data: true });
});
githubIssueRoutes.delete("/tickets/:id/issue", async (req, res) => {
    const id = uuid(req.params.id, "ticket"),
        user = String(res.locals.userId);
    const integration = await linkedIntegration(id);
    await inTransaction(async (db) => {
        const [rows] = await db.execute<RowDataPacket[]>(
            "SELECT * FROM github_integrations WHERE id=? FOR UPDATE",
            [integration],
        );
        const r = rows[0];
        if (!r) throw new HttpError(404, "Repository not found");
        await lockWorkspace(db, r.workspace_id);
        await requireRole(db, r.workspace_id, user, true, true);
        await editable(db, r, id, user);
        const l = await linkRow(db, id);
        if (!l || l.integration_id !== integration) throw new HttpError(409, "Issue link changed");
        await db.execute("DELETE FROM github_issue_links WHERE ticket_id=?", [id]);
        await bump(db, id);
    }, true);
    res.json({ data: true });
});

// Called only from the verified GitHub App webhook, in its delivery transaction.
// A signed issue event cannot create a ticket or bypass the ticket's workflow.
export async function syncIssueEvent(
    db: PoolConnection,
    r: RowDataPacket,
    payload: Record<string, unknown>,
) {
    if (!["edited", "closed", "reopened"].includes(String(payload.action)))
        return { matched: 0, moved: 0 };
    let remote: RemoteIssue;
    try {
        remote = parseRemoteIssue(payload.issue);
    } catch {
        return { matched: 0, moved: 0 };
    }
    const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM github_issue_links WHERE integration_id=? AND issue_number=? AND issue_id=? FOR UPDATE",
        [r.id, remote.number, remote.id],
    );
    const l = rows[0];
    if (!l) return { matched: 0, moved: 0 };
    const role = await activeRole(db, r.workspace_id, l.actor_id, true);
    if (!isManager(role)) return { matched: 0, moved: 0 };
    const id = String(l.ticket_id);
    let t: Ticket;
    try {
        t = await editable(db, r, id, l.actor_id);
    } catch (e) {
        if (e instanceof HttpError && [403, 404].includes(e.status))
            return { matched: 0, moved: 0 };
        throw e;
    }
    // Out-of-order deliveries must not roll back newer changes. GitHub's timestamps
    // have second-level granularity; differing same-second events require manual pull.
    if (l.remote_updated && remote.updated < l.remote_updated) return { matched: 1, moved: 0 };
    const remoteHash = hash(remote),
        localHash = hash(projection(t));
    if (remoteHash === localHash) {
        await recordSync(db, id, remote, l.actor_id);
        return { matched: 1, moved: 0 };
    }
    if (remoteHash === l.sync_hash) {
        if (remote.updated > (l.remote_updated ?? "")) await recordSync(db, id, remote, l.actor_id);
        return { matched: 1, moved: 0 };
    }
    if (l.sync_hash !== localHash || remote.updated === l.remote_updated) {
        await flag(db, id, "conflict", remote.updated);
        return { matched: 1, moved: 0 };
    }
    await db.query("SAVEPOINT github_issue_apply");
    try {
        const changed = await applyRemote(db, t, l.actor_id, remote);
        await recordSync(db, id, remote, l.actor_id);
        await db.query("RELEASE SAVEPOINT github_issue_apply");
        return { matched: 1, moved: changed && projection(t).state !== remote.state ? 1 : 0 };
    } catch (e) {
        if (!(e instanceof HttpError && [400, 403, 409].includes(e.status))) throw e;
        await db.query("ROLLBACK TO SAVEPOINT github_issue_apply");
        await db.query("RELEASE SAVEPOINT github_issue_apply");
        await flag(db, id, "blocked", remote.updated);
        return { matched: 1, moved: 0 };
    }
}
