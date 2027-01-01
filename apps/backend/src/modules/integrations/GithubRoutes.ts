import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import type { Request } from "express";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type { Status } from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { HttpError, uuid } from "../../http";
import { limitAccount, limitIp, tokenHash, publicUrl } from "../auth/AuthSecurity";
import { getTicket, inTransaction, updateTicketInTransaction } from "../tickets/TicketService";
import { lockWorkspace } from "../spaceWorkflows/SpaceWorkflowService";
import { object } from "../workflows/WorkflowValidation";
import { syncIssueEvent } from "./GithubIssueRoutes";
import { activeRole, isManager, requireRole } from "./IntegrationAccess";
import {
    githubAppConfig,
    githubNumber,
    githubRepoName as repoName,
    requireGithubApp,
} from "./GithubAppConfig";

export const githubRoutes = Router();
export const githubHooks = Router();
const hookPath = (id: string) => "/api/hooks/github/" + id;

function secret(salt: string) {
    const key = process.env.TM_INTEGRATIONS_KEY ?? "";
    if (!/^[a-f0-9]{64}$/i.test(key))
        throw new HttpError(503, "GitHub secret key is not configured");
    return createHmac("sha256", Buffer.from(key, "hex"))
        .update("tm-github-v1:" + salt)
        .digest("hex");
}
async function lockConfig(db: PoolConnection, id: string) {
    const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM github_integrations WHERE id=? FOR UPDATE",
        [id],
    );
    if (!rows.length) throw new HttpError(404, "Integration not found");
    return rows[0];
}
githubRoutes.get("/spaces/:space/github", async (req, res) => {
    const space = uuid(req.params.space, "space"),
        user = res.locals.userId;
    await requireRole(pool, space, user, true);
    const [repos] = await pool.execute<RowDataPacket[]>(
        "SELECT id,repo,enabled,auto_status AS autoStatus,app_installation_id,app_access_revoked,verified_at FROM github_integrations WHERE workspace_id=? ORDER BY repo",
        [space],
    );
    const [deliveries] = await pool.execute<RowDataPacket[]>(
        `SELECT d.delivery_id AS id,g.repo,d.event_type AS event,d.matched,d.moved,d.created_at AS createdAt
         FROM github_deliveries d JOIN github_integrations g ON g.id=d.integration_id WHERE g.workspace_id=? ORDER BY d.created_at DESC,d.delivery_id DESC LIMIT 50`,
        [space],
    );
    res.json({
        data: {
            repos: repos.map((r) => ({
                id: r.id,
                repo: r.repo,
                enabled: Boolean(r.enabled),
                autoStatus: Boolean(r.autoStatus),
                mode: r.app_installation_id ? "app" : "webhook",
                revoked: Boolean(r.app_access_revoked),
                lastDeliveryAt: r.verified_at,
                url: r.app_installation_id ? null : publicUrl().origin + hookPath(r.id),
            })),
            deliveries,
            configured: /^[a-f0-9]{64}$/i.test(process.env.TM_INTEGRATIONS_KEY ?? ""),
        },
    });
});
githubRoutes.post("/spaces/:space/github", async (req, res) => {
    const space = uuid(req.params.space, "space"),
        user = res.locals.userId;
    const b = object(req.body, "repository"),
        repo = repoName(b.repo);
    if (b.autoStatus !== undefined && typeof b.autoStatus !== "boolean")
        throw new HttpError(400, "Invalid auto status setting");
    const id = randomUUID(),
        salt = randomBytes(32).toString("hex"),
        sharedSecret = secret(salt);
    limitAccount("github-config", user, 40);
    await inTransaction(async (db) => {
        await db.execute("SELECT id FROM workspaces WHERE id=? FOR UPDATE", [space]);
        await requireRole(db, space, user, true, true);
        const [[count]] = await db.execute<RowDataPacket[]>(
            "SELECT COUNT(*) AS total FROM github_integrations WHERE workspace_id=?",
            [space],
        );
        if (Number(count.total) >= 10)
            throw new HttpError(409, "Maximum 10 repositories per Space");
        const [previous] = await db.execute<RowDataPacket[]>(
            "SELECT id FROM github_integrations WHERE workspace_id=? AND repo=?",
            [space, repo],
        );
        if (previous.length) throw new HttpError(409, "Repository already configured");
        await db.execute(
            "INSERT INTO github_integrations(id,workspace_id,configured_by,repo,secret_salt,auto_status) VALUES (?,?,?,?,?,?)",
            [id, space, user, repo, salt, b.autoStatus === true],
        );
    });
    res.status(201).json({
        data: { id, secret: sharedSecret, url: publicUrl().origin + hookPath(id) },
    });
});
githubRoutes.patch("/github/:id", async (req, res) => {
    const id = uuid(req.params.id, "integration"),
        user = res.locals.userId,
        b = object(req.body);
    if (
        !Object.keys(b).length ||
        Object.keys(b).some(
            (k) => !["autoStatus", "enabled"].includes(k) || typeof b[k] !== "boolean",
        )
    )
        throw new HttpError(400, "Invalid settings");
    await inTransaction(async (db) => {
        const r = await lockConfig(db, id);
        await requireRole(db, r.workspace_id, user, true, true);
        if (b.enabled === true) {
            if (r.app_installation_id) {
                requireGithubApp();
                if (r.app_access_revoked)
                    throw new HttpError(
                        409,
                        "Authorize GitHub App again to reconnect this repository",
                    );
            } else secret(r.secret_salt);
        }
        await db.execute(
            "UPDATE github_integrations SET enabled=?,auto_status=?,configured_by=?,verified_at=IF(?=0,NULL,verified_at) WHERE id=?",
            [
                b.enabled ?? r.enabled,
                b.autoStatus ?? r.auto_status,
                user,
                b.enabled ?? r.enabled,
                id,
            ],
        );
    });
    res.json({ data: true });
});
githubRoutes.post("/github/:id/rotate", async (req, res) => {
    const id = uuid(req.params.id, "integration"),
        user = res.locals.userId,
        salt = randomBytes(32).toString("hex"),
        sharedSecret = secret(salt);
    await inTransaction(async (db) => {
        const r = await lockConfig(db, id);
        await requireRole(db, r.workspace_id, user, true, true);
        if (r.app_installation_id)
            throw new HttpError(409, "GitHub App uses the server webhook secret");
        await db.execute(
            "UPDATE github_integrations SET secret_salt=?,configured_by=?,verified_at=NULL WHERE id=?",
            [salt, user, id],
        );
    });
    res.json({ data: { id, secret: sharedSecret, url: publicUrl().origin + hookPath(id) } });
});
githubRoutes.delete("/github/:id", async (req, res) => {
    const id = uuid(req.params.id, "integration"),
        user = res.locals.userId;
    await inTransaction(async (db) => {
        const r = await lockConfig(db, id);
        await requireRole(db, r.workspace_id, user, true, true);
        await db.execute("DELETE FROM github_integrations WHERE id=?", [id]);
    });
    res.json({ data: true });
});
githubRoutes.get("/tickets/:id", async (req, res) => {
    const id = uuid(req.params.id, "ticket"),
        user = res.locals.userId,
        t = await getTicket(user, id);
    await requireRole(pool, t.workspaceId, user);
    const [repos] = await pool.execute<RowDataPacket[]>(
        `SELECT g.id,g.repo,g.enabled,IF(g.app_installation_id IS NULL,'webhook','app') AS mode,l.id AS linkId FROM github_integrations g
                                                                                                                        LEFT JOIN github_ticket_links l ON l.integration_id=g.id AND l.ticket_id=? WHERE g.workspace_id=? AND (g.enabled=1 OR l.id IS NOT NULL) ORDER BY g.repo`,
        [id, t.workspaceId],
    );
    const [artifacts] = await pool.execute<RowDataPacket[]>(
        `SELECT g.repo,a.kind,a.title,a.ref,a.url,a.state,a.updated_at AS updatedAt FROM github_artifacts a JOIN github_ticket_links l ON l.id=a.link_id
                                                                                                            JOIN github_integrations g ON g.id=l.integration_id WHERE l.ticket_id=? AND g.workspace_id=? ORDER BY a.updated_at DESC LIMIT 100`,
        [id, t.workspaceId],
    );
    res.json({ data: { repos, artifacts } });
});
githubRoutes.put("/tickets/:id/repos/:repo", async (req, res) => {
    const id = uuid(req.params.id, "ticket"),
        repo = uuid(req.params.repo, "repository"),
        user = res.locals.userId;
    await inTransaction(async (db) => {
        const r = await lockConfig(db, repo);
        const t = await getTicket(user, id, db);
        await requireRole(db, t.workspaceId, user, false, true);
        if (!t.canEdit || t.workspaceId !== r.workspace_id || !r.enabled)
            throw new HttpError(403, "Cannot link repository");
        await db.execute(
            "INSERT INTO github_ticket_links(id,integration_id,ticket_id,actor_id) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE actor_id=VALUES(actor_id)",
            [randomUUID(), repo, id, user],
        );
    });
    res.json({ data: true });
});
githubRoutes.delete("/tickets/:id/repos/:repo", async (req, res) => {
    const id = uuid(req.params.id, "ticket"),
        repo = uuid(req.params.repo, "repository"),
        user = res.locals.userId;
    await inTransaction(async (db) => {
        const r = await lockConfig(db, repo),
            t = await getTicket(user, id, db);
        await requireRole(db, t.workspaceId, user, false, true);
        if (!t.canEdit || t.workspaceId !== r.workspace_id)
            throw new HttpError(403, "Cannot unlink repository");
        await db.execute("DELETE FROM github_ticket_links WHERE integration_id=? AND ticket_id=?", [
            repo,
            id,
        ]);
    });
    res.json({ data: true });
});

type Artifact = {
    kind: "branch" | "commit" | "pull_request" | "review" | "check_run" | "workflow_run";
    ref: string;
    title: string;
    url: string;
    state: string;
    ids: string[];
    next: Status | null;
    related?: { kind: "commit" | "pull_request" | "branch"; ref: string }[];
};
const str = (v: unknown) => (typeof v === "string" ? v : "");
function keys(text: string) {
    return [
        ...new Set(
            [
                ...text
                    .slice(0, 20000)
                    .matchAll(
                        /(?:^|[^a-z0-9])TM-([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})(?![a-f0-9-])/gi,
                    ),
            ].map((m) => m[1].toLowerCase()),
        ),
    ].slice(0, 10);
}
function record(v: unknown): Record<string, unknown> {
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
function artifacts(event: string, body: Record<string, unknown>, repo: string): Artifact[] {
    const base = "https://github.com/" + repo;
    const result: Artifact[] = [];
    if (event === "push" && body.deleted !== true && str(body.ref).startsWith("refs/heads/")) {
        const branch = str(body.ref).slice(11);
        if (!branch || branch.length > 255) return [];
        const ids = keys(branch);
        if (ids.length)
            result.push({
                kind: "branch",
                ref: branch,
                title: branch,
                url: base + "/tree/" + encodeURIComponent(branch),
                state: "active",
                ids,
                next: "in progress",
            });
        for (const raw of Array.isArray(body.commits) ? body.commits.slice(0, 30) : []) {
            const c = record(raw),
                sha = str(c.id),
                title = str(c.message);
            if (!/^[a-f0-9]{40}$/i.test(sha)) continue;
            const linked = [...new Set([...ids, ...keys(title)])].slice(0, 10);
            if (linked.length)
                result.push({
                    kind: "commit",
                    ref: sha,
                    title: title.slice(0, 255) || sha,
                    url: base + "/commit/" + sha,
                    state: "pushed",
                    ids: linked,
                    next: "in progress",
                });
        }
    } else if (
        event === "pull_request" &&
        [
            "opened",
            "reopened",
            "synchronize",
            "ready_for_review",
            "closed",
            "converted_to_draft",
            "edited",
        ].includes(str(body.action))
    ) {
        const pr = record(body.pull_request),
            num = body.number,
            title = str(pr.title);
        if (typeof num !== "number" || !Number.isSafeInteger(num) || num < 1) return [];
        const ids = keys(title + " " + str(pr.body) + " " + str(record(pr.head).ref));
        const merged = body.action === "closed" && pr.merged === true;
        const state = merged
            ? "merged"
            : body.action === "closed"
              ? "closed"
              : pr.draft === true
                ? "draft"
                : "open";
        if (ids.length)
            result.push({
                kind: "pull_request",
                ref: String(num),
                title: title.slice(0, 255) || "Pull request #" + num,
                url: base + "/pull/" + num,
                state,
                ids,
                next: merged ? "completed" : state === "open" ? "in review" : null,
            });
    } else if (
        event === "pull_request_review" &&
        ["submitted", "edited", "dismissed"].includes(str(body.action))
    ) {
        const pr = record(body.pull_request),
            review = record(body.review);
        const number = githubNumber(pr.number),
            id = githubNumber(review.id);
        if (!number || !id) return [];
        const branch = str(record(pr.head).ref);
        const state = body.action === "dismissed" ? "dismissed" : str(review.state).toLowerCase();
        if (!["approved", "changes_requested", "commented", "dismissed"].includes(state)) return [];
        result.push({
            kind: "review",
            ref: id,
            title: (
                "Review · " +
                (str(record(review.user).login) || "GitHub") +
                " · #" +
                number
            ).slice(0, 255),
            url: base + "/pull/" + number + "#pullrequestreview-" + id,
            state,
            ids: keys(str(pr.title) + " " + str(pr.body) + " " + branch),
            next: null,
            related: [{ kind: "pull_request", ref: number }],
        });
    } else if (event === "workflow_run" || event === "check_run") {
        if (
            !["requested", "in_progress", "completed", "created", "rerequested"].includes(
                str(body.action),
            )
        )
            return [];
        const run = record(body[event]);
        const id = githubNumber(run.id);
        if (!id) return [];
        const sha = str(run.head_sha),
            branch = str(run.head_branch);
        const suiteBranch = str(record(run.check_suite).head_branch);
        const related: NonNullable<Artifact["related"]> = [];
        if (/^[a-f0-9]{40}$/i.test(sha)) related.push({ kind: "commit", ref: sha });
        if (branch && branch.length <= 255) related.push({ kind: "branch", ref: branch });
        if (suiteBranch && suiteBranch.length <= 255)
            related.push({ kind: "branch", ref: suiteBranch });
        for (const pr of Array.isArray(run.pull_requests) ? run.pull_requests.slice(0, 10) : []) {
            const number = githubNumber(record(pr).number);
            if (number) related.push({ kind: "pull_request", ref: number });
        }
        const state = (str(run.conclusion) || str(run.status) || str(body.action)).toLowerCase();
        if (
            ![
                "queued",
                "requested",
                "waiting",
                "pending",
                "in_progress",
                "completed",
                "success",
                "failure",
                "cancelled",
                "skipped",
                "neutral",
                "timed_out",
                "action_required",
                "stale",
                "startup_failure",
                "created",
                "rerequested",
            ].includes(state)
        )
            return [];
        // Do not follow untrusted URLs from check providers; generate GitHub URLs ourselves.
        const attempt = githubNumber(run.run_attempt) ?? "1";
        result.push({
            kind: event,
            ref: event === "workflow_run" ? id + ":" + attempt : id,
            title: (
                str(run.name) || (event === "workflow_run" ? "Workflow" : "Check") + " #" + id
            ).slice(0, 255),
            url:
                event === "workflow_run"
                    ? base + "/actions/runs/" + id
                    : /^[a-f0-9]{40}$/i.test(sha)
                      ? base + "/commit/" + sha + "/checks"
                      : base + "/actions",
            state,
            ids: keys(branch + " " + suiteBranch + " " + str(run.display_title)),
            next: null,
            related,
        });
    }
    return result;
}
function advance(current: Status, next: Status | null) {
    if (!next || current === "completed" || current === next) return false;
    if (next === "in progress") return current === "open";
    if (next === "in review") return ["open", "in progress", "done"].includes(current);
    return next === "completed";
}

function webhookRequest(req: Request) {
    const delivery = uuid(req.get("x-github-delivery"), "delivery");
    const event = req.get("x-github-event") ?? "";
    const signature = req.get("x-hub-signature-256") ?? "";
    if (
        !Buffer.isBuffer(req.body) ||
        !/^[a-z_]{1,40}$/.test(event) ||
        !/^sha256=[a-f0-9]{64}$/i.test(signature)
    )
        throw new HttpError(401, "Invalid webhook signature or body");
    return { delivery, event, signature, raw: req.body as Buffer };
}
type HookRequest = ReturnType<typeof webhookRequest>;
function verifySignature(hook: HookRequest, key: string) {
    const expected = createHmac("sha256", key).update(hook.raw).digest();
    if (!timingSafeEqual(expected, Buffer.from(hook.signature.slice(7), "hex")))
        throw new HttpError(401, "Invalid webhook signature");
}
function parsePayload(raw: Buffer) {
    try {
        return object(JSON.parse(raw.toString("utf8")), "payload");
    } catch {
        throw new HttpError(400, "Invalid webhook JSON");
    }
}
type AppIdentity = { installationId: string; repositoryId: string };
async function processDelivery(
    id: string,
    hook: HookRequest,
    appIdentity?: AppIdentity,
    parsed?: Record<string, unknown>,
) {
    return inTransaction(async (db) => {
        const r = await lockConfig(db, id);
        if (appIdentity) {
            if (
                String(r.app_installation_id) !== appIdentity.installationId ||
                String(r.app_repository_id) !== appIdentity.repositoryId ||
                r.app_access_revoked
            )
                return { matched: 0, moved: 0, replayed: false, ignored: true };
        } else {
            if (r.app_installation_id) throw new HttpError(403, "Repository uses GitHub App");
            verifySignature(hook, secret(r.secret_salt));
        }
        limitAccount("github-hook", id, 300);
        if (!r.enabled || !isManager(await activeRole(db, r.workspace_id, r.configured_by, true))) {
            if (appIdentity) return { matched: 0, moved: 0, replayed: false, ignored: true };
            throw new HttpError(403, "Integration disabled or manager unavailable");
        }
        const body = parsed ?? parsePayload(hook.raw);
        const name = str(record(body.repository).full_name).toLowerCase();
        if (name !== r.repo) {
            // Stable IDs prevent impersonation; a rename is deliberately reconciled by reauthorizing.
            if (appIdentity) return { matched: 0, moved: 0, replayed: false, ignored: true };
            throw new HttpError(403, "Repository mismatch");
        }
        const [prior] = await db.execute<RowDataPacket[]>(
            "SELECT matched,moved FROM github_deliveries WHERE integration_id=? AND delivery_id=?",
            [id, hook.delivery],
        );
        if (prior.length)
            return { matched: prior[0].matched, moved: prior[0].moved, replayed: true };
        const incoming = artifacts(hook.event, body, r.repo);
        // Checks and review events often omit the ticket key. Match already-linked PRs,
        // branches and commits within this repository only.
        for (const a of incoming) {
            for (const relation of a.related ?? []) {
                const [related] = await db.execute<RowDataPacket[]>(
                    `SELECT l.ticket_id FROM github_artifacts a JOIN github_ticket_links l ON l.id=a.link_id
                     WHERE l.integration_id=? AND a.kind=? AND a.external_key=? ORDER BY l.ticket_id LIMIT 10`,
                    [id, relation.kind, tokenHash(relation.ref)],
                );
                a.ids = [
                    ...new Set([...a.ids, ...related.map((row) => String(row.ticket_id))]),
                ].slice(0, 10);
            }
        }
        const ticketIds = [...new Set(incoming.flatMap((a) => a.ids))].slice(0, 10);
        await lockWorkspace(db, r.workspace_id);
        const issues =
            appIdentity && hook.event === "issues"
                ? await syncIssueEvent(db, r, body)
                : { matched: 0, moved: 0 };
        let matched = issues.matched,
            moved = issues.moved;
        for (const ticketId of ticketIds.sort()) {
            const [rows] = await db.execute<RowDataPacket[]>(
                "SELECT id,actor_id FROM github_ticket_links WHERE integration_id=? AND ticket_id=?",
                [id, ticketId],
            );
            if (!rows.length) continue;
            const link = rows[0];
            const role = await activeRole(db, r.workspace_id, link.actor_id, true);
            if (!role || role === "viewer") continue;
            await db.execute(
                "SELECT id FROM tickets WHERE id=? AND deleted_at IS NULL FOR UPDATE",
                [ticketId],
            );
            let ticket;
            try {
                ticket = await getTicket(link.actor_id, ticketId, db);
            } catch (e) {
                if (e instanceof HttpError && e.status === 404) continue;
                throw e;
            }
            if (ticket.workspaceId !== r.workspace_id || !ticket.canEdit) continue;
            matched++;
            let next: Status | null = null;
            for (const a of incoming.filter((a) => a.ids.includes(ticketId))) {
                await db.execute(
                    `INSERT INTO github_artifacts(link_id,kind,external_key,title,ref,url,state) VALUES (?,?,?,?,?,?,?)
                        ON DUPLICATE KEY UPDATE title=IF(state='merged',title,VALUES(title)),
                                             state=IF(state='merged' OR (kind IN ('check_run','workflow_run') AND state IN ('success','failure','cancelled','skipped','neutral','timed_out','action_required','stale','startup_failure','completed') AND VALUES(state) IN ('queued','requested','waiting','pending','in_progress','created','rerequested')),state,VALUES(state))`,
                    [link.id, a.kind, tokenHash(a.ref), a.title, a.ref, a.url, a.state],
                );
                next = a.next ?? next;
            }
            if (r.auto_status && advance(ticket.status, next)) {
                try {
                    await updateTicketInTransaction(db, link.actor_id, ticketId, { status: next });
                    moved++;
                } catch (error) {
                    // Keep verified development activity even if the workflow disallows the move.
                    if (!(error instanceof HttpError && error.status === 409)) throw error;
                }
            }
            await db.execute(
                "INSERT INTO realtime_ticket_versions(ticket_id,revision) VALUES (?,1) ON DUPLICATE KEY UPDATE revision=revision+1",
                [ticketId],
            );
        }
        await db.execute(
            "INSERT INTO github_deliveries(integration_id,delivery_id,event_type,matched,moved) VALUES (?,?,?,?,?)",
            [id, hook.delivery, hook.event, matched, moved],
        );
        await db.execute("UPDATE github_integrations SET verified_at=NOW(3) WHERE id=?", [id]);
        return { matched, moved, replayed: false };
    }, true);
}

// GitHub App sends a single signed webhook for all installations. Route by immutable
// installation/repository IDs, never by user-supplied names or callback parameters.
githubHooks.post("/app", async (req, res) => {
    limitIp(req, "github-app-hook", 1200);
    const hook = webhookRequest(req);
    const config = githubAppConfig();
    if (!config.configured) throw new HttpError(503, "GitHub App is not configured");
    verifySignature(hook, config.webhookSecret);
    const body = parsePayload(hook.raw);
    const installationId = githubNumber(record(body.installation).id);
    if (hook.event === "ping") {
        res.json({ data: { ok: true } });
        return;
    }
    if (!installationId) throw new HttpError(400, "Missing GitHub installation");
    if (hook.event === "installation" && ["deleted", "suspend"].includes(str(body.action))) {
        await pool.execute(
            "UPDATE github_integrations SET enabled=FALSE,app_access_revoked=TRUE,verified_at=NULL WHERE app_installation_id=?",
            [installationId],
        );
        res.json({ data: { ok: true } });
        return;
    }
    if (hook.event === "installation_repositories" && body.action === "removed") {
        const removed = Array.isArray(body.repositories_removed) ? body.repositories_removed : [];
        const ids = removed
            .map((r) => githubNumber(record(r).id))
            .filter((r): r is string => Boolean(r));
        // A malformed payload must never disable all repositories.
        for (let i = 0; i < ids.length; i += 100) {
            const chunk = ids.slice(i, i + 100);
            await pool.execute(
                "UPDATE github_integrations SET enabled=FALSE,app_access_revoked=TRUE,verified_at=NULL WHERE app_installation_id=? AND app_repository_id IN (" +
                    chunk.map(() => "?").join(",") +
                    ")",
                [installationId, ...chunk],
            );
        }
        res.json({ data: { ok: true } });
        return;
    }
    if (
        ![
            "push",
            "pull_request",
            "pull_request_review",
            "check_run",
            "workflow_run",
            "issues",
        ].includes(hook.event)
    ) {
        res.json({ data: { ignored: true } });
        return;
    }
    const repositoryId = githubNumber(record(body.repository).id);
    if (!repositoryId) throw new HttpError(400, "Missing GitHub repository");
    const [rows] = await pool.execute<RowDataPacket[]>(
        "SELECT id FROM github_integrations WHERE app_installation_id=? AND app_repository_id=? AND enabled=TRUE AND app_access_revoked=FALSE ORDER BY id",
        [installationId, repositoryId],
    );
    let matched = 0,
        moved = 0,
        connections = 0;
    for (const row of rows) {
        const result = await processDelivery(
            String(row.id),
            hook,
            { installationId, repositoryId },
            body,
        );
        matched += Number(result.matched);
        moved += Number(result.moved);
        if (!result.ignored) connections++;
    }
    res.json({ data: { matched, moved, connections } });
});
githubHooks.post("/:id", async (req, res) => {
    const id = uuid(req.params.id, "integration");
    limitIp(req, "github-hook", 600);
    res.json({ data: await processDelivery(id, webhookRequest(req)) });
});

githubRoutes.get("/spaces/:space/executions", async (req, res) => {
    const space = uuid(req.params.space, "space"),
        user = res.locals.userId;
    await requireRole(pool, space, user, true);
    const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT CAST(e.id AS CHAR) AS id,e.ticket_id AS ticketId,t.title,e.rule_name AS rule,e.trigger_type AS triggerType,
                e.action_type AS action,e.result,e.created_at AS createdAt FROM automation_executions e JOIN tickets t ON t.id=e.ticket_id
         WHERE e.workspace_id=? AND t.deleted_at IS NULL AND tm_can_view_ticket(t.id,?)=1 ORDER BY e.id DESC LIMIT 100`,
        [space, user],
    );
    res.json({ data: rows });
});
