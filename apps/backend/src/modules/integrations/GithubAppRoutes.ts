import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Router } from "express";
import type { RowDataPacket } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { HttpError, uuid } from "../../http";
import { limitAccount, limitIp, newToken, publicUrl } from "../auth/AuthSecurity";
import { inTransaction } from "../tickets/TicketService";
import { requireRole } from "./IntegrationAccess";
import {
    githubAppConfig,
    githubNumber,
    githubRecord,
    githubRepoName,
    requireGithubApp,
} from "./GithubAppConfig";

export const githubAppRoutes = Router();
const callbackPath = "/api/integrations/github-app/callback";
const ttl = 10 * 60 * 1000;
type Scope = { space: string; user: string; session: string };
type Flow = Scope & { verifier: string; expires: number };
type Candidate = { installationId: string; repositoryId: string; repo: string; private: boolean };
type Grant = {
    token: string;
    login: string;
    expires: number;
    repos: Candidate[];
    truncated: boolean;
};
const flows = new Map<string, Flow>();
const grants = new Map<string, Grant>();
const grantKey = (scope: Scope) => scope.session + ":" + scope.space;
function sweep() {
    const now = Date.now();
    for (const [key, value] of flows) if (value.expires <= now) flows.delete(key);
    for (const [key, value] of grants) if (value.expires <= now) grants.delete(key);
}
const cleanup = setInterval(sweep, 60_000);
cleanup.unref();

function callbackUrl() {
    return publicUrl().origin + callbackPath;
}
function redirectUrl(space: string, status: string) {
    const url = new URL("/integrations", publicUrl());
    url.searchParams.set("space", space);
    url.searchParams.set("githubApp", status);
    return url.toString();
}

async function githubApi(token: string, path: string) {
    // All paths are constructed from fixed API routes and validated numeric IDs.
    const response = await fetch("https://api.github.com" + path, {
        headers: {
            Accept: "application/vnd.github+json",
            Authorization: "Bearer " + token,
            "X-GitHub-Api-Version": "2026-03-10",
            "User-Agent": "NhipFlow-GitHub-App",
        },
        signal: AbortSignal.timeout(10_000),
        redirect: "error",
    });
    if (!response.ok)
        throw new HttpError(502, "GitHub could not verify repository access. Authorize again.");
    return githubRecord(await response.json());
}
function adminRepo(raw: unknown, installationId: string): Candidate | null {
    const row = githubRecord(raw);
    const repositoryId = githubNumber(row.id);
    if (
        !repositoryId ||
        githubRecord(row.permissions).admin !== true ||
        row.archived === true ||
        row.disabled === true
    )
        return null;
    try {
        return {
            installationId,
            repositoryId,
            repo: githubRepoName(row.full_name),
            private: row.private === true,
        };
    } catch {
        return null;
    }
}
async function repositories(token: string, installationId: string) {
    const repos: Candidate[] = [];
    let truncated = false;
    for (let page = 1; page <= 3; page++) {
        const result = await githubApi(
            token,
            "/user/installations/" + installationId + "/repositories?per_page=100&page=" + page,
        );
        const rows = Array.isArray(result.repositories) ? result.repositories : [];
        for (const row of rows) {
            const candidate = adminRepo(row, installationId);
            if (candidate) repos.push(candidate);
        }
        if (rows.length < 100 || Number(result.total_count) <= page * 100) break;
        if (page === 3) truncated = true;
    }
    return { repos, truncated };
}

githubAppRoutes.get("/spaces/:space/github-app", async (req, res) => {
    const space = uuid(req.params.space, "space"),
        user = String(res.locals.userId);
    await requireRole(pool, space, user, true);
    sweep();
    const config = githubAppConfig();
    const grant = grants.get(grantKey({ space, user, session: String(res.locals.sessionHash) }));
    res.json({
        data: {
            configured: config.configured,
            installUrl: config.configured
                ? "https://github.com/apps/" + config.slug + "/installations/new"
                : null,
            login: grant?.login ?? null,
            repos: grant?.repos ?? [],
            truncated: grant?.truncated ?? false,
        },
    });
});
githubAppRoutes.post("/spaces/:space/github-app/authorize", async (req, res) => {
    const scope = {
        space: uuid(req.params.space, "space"),
        user: String(res.locals.userId),
        session: String(res.locals.sessionHash),
    };
    await requireRole(pool, scope.space, scope.user, true);
    const config = requireGithubApp();
    limitAccount("github-app-authorize", scope.user, 15);
    sweep();
    if (flows.size >= 1000 || grants.size >= 1000)
        throw new HttpError(429, "Too many pending GitHub authorizations");
    for (const [key, flow] of flows) if (grantKey(flow) === grantKey(scope)) flows.delete(key);
    grants.delete(grantKey(scope));
    const state = newToken(),
        verifier = randomBytes(48).toString("base64url");
    flows.set(state, { ...scope, verifier, expires: Date.now() + ttl });
    const url = new URL("https://github.com/login/oauth/authorize");
    url.search = new URLSearchParams({
        client_id: config.clientId,
        redirect_uri: callbackUrl(),
        state,
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        code_challenge_method: "S256",
    }).toString();
    res.json({ data: { url: url.toString() } });
});
githubAppRoutes.get("/github-app/callback", async (req, res) => {
    limitIp(req, "github-app-callback", 100);
    sweep();
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const flow = flows.get(state);
    if (!flow || flow.user !== res.locals.userId || flow.session !== res.locals.sessionHash)
        throw new HttpError(
            400,
            "Invalid or expired GitHub authorization. Start again from Integrations.",
        );
    flows.delete(state);
    const key = grantKey(flow);
    try {
        await requireRole(pool, flow.space, flow.user, true);
        const config = requireGithubApp();
        const code = typeof req.query.code === "string" ? req.query.code : "";
        if (!code || code.length > 2048 || req.query.error) throw new Error("Authorization denied");
        const response = await fetch("https://github.com/login/oauth/access_token", {
            method: "POST",
            headers: {
                Accept: "application/json",
                "Content-Type": "application/x-www-form-urlencoded",
            },
            body: new URLSearchParams({
                client_id: config.clientId,
                client_secret: config.clientSecret,
                code,
                redirect_uri: callbackUrl(),
                code_verifier: flow.verifier,
            }),
            signal: AbortSignal.timeout(10_000),
            redirect: "error",
        });
        const credentials = githubRecord(await response.json());
        const token = credentials.access_token;
        if (!response.ok || typeof token !== "string" || !token || credentials.error)
            throw new Error("Token exchange failed");
        const [account, installations] = await Promise.all([
            githubApi(token, "/user"),
            githubApi(token, "/user/installations?per_page=100"),
        ]);
        const all = Array.isArray(installations.installations) ? installations.installations : [];
        const ids = all
            .filter((value) => !githubRecord(value).suspended_at)
            .map((value) => githubNumber(githubRecord(value).id))
            .filter((id): id is string => Boolean(id));
        const found = await Promise.all(ids.slice(0, 10).map((id) => repositories(token, id)));
        const repos = found
            .flatMap((list) => list.repos)
            .sort((a, b) => a.repo.localeCompare(b.repo));
        if (grants.size >= 1000) throw new Error("Grant capacity reached");
        grants.set(key, {
            token,
            login: String(account.login ?? "GitHub"),
            expires: Date.now() + ttl,
            repos,
            truncated:
                ids.length > 10 ||
                Number(installations.total_count) > all.length ||
                found.some((list) => list.truncated),
        });
        res.redirect(303, redirectUrl(flow.space, "authorized"));
    } catch {
        // Never expose or log the authorization code, token or provider response.
        grants.delete(key);
        res.redirect(303, redirectUrl(flow.space, "failed"));
    }
});
githubAppRoutes.post("/spaces/:space/github-app/connect", async (req, res) => {
    const scope = {
        space: uuid(req.params.space, "space"),
        user: String(res.locals.userId),
        session: String(res.locals.sessionHash),
    };
    await requireRole(pool, scope.space, scope.user, true);
    requireGithubApp();
    limitAccount("github-app-connect", scope.user, 40);
    sweep();
    const grant = grants.get(grantKey(scope));
    if (!grant) throw new HttpError(409, "GitHub authorization expired. Authorize again.");
    const body = githubRecord(req.body);
    const installationId = githubNumber(body.installationId),
        repositoryId = githubNumber(body.repositoryId);
    const autoStatus = body.autoStatus;
    if (!installationId || !repositoryId || typeof autoStatus !== "boolean")
        throw new HttpError(400, "Invalid repository selection");
    if (
        !grant.repos.some(
            (r) => r.installationId === installationId && r.repositoryId === repositoryId,
        )
    )
        throw new HttpError(403, "Repository was not authorized");
    // Revalidate against GitHub before persisting; a forged installation ID or stale UI
    // cannot link a repository the current GitHub user cannot administer.
    const fresh = await repositories(grant.token, installationId);
    const candidate = fresh.repos.find((r) => r.repositoryId === repositoryId);
    if (!candidate) throw new HttpError(403, "GitHub repository access has changed");
    const id = await inTransaction(async (db) => {
        await db.execute("SELECT id FROM workspaces WHERE id=? FOR UPDATE", [scope.space]);
        await requireRole(db, scope.space, scope.user, true, true);
        const [existing] = await db.execute<RowDataPacket[]>(
            "SELECT id,app_installation_id,app_repository_id FROM github_integrations WHERE workspace_id=? AND (repo=? OR app_repository_id=?) FOR UPDATE",
            [scope.space, candidate.repo, repositoryId],
        );
        if (
            existing.length > 1 ||
            (existing.length &&
                existing[0].app_repository_id &&
                String(existing[0].app_repository_id) !== repositoryId)
        )
            throw new HttpError(
                409,
                "Conflicting repository connection. Remove the old connection first.",
            );
        if (existing.length) {
            // Upgrade an existing manual webhook in place, preserving ticket links and history.
            await db.execute(
                "UPDATE github_integrations SET repo=?,app_installation_id=?,app_repository_id=?,configured_by=?,enabled=TRUE,app_access_revoked=FALSE,auto_status=?,verified_at=NULL WHERE id=?",
                [
                    candidate.repo,
                    installationId,
                    repositoryId,
                    scope.user,
                    autoStatus,
                    existing[0].id,
                ],
            );
            return String(existing[0].id);
        }
        const [[count]] = await db.execute<RowDataPacket[]>(
            "SELECT COUNT(*) AS total FROM github_integrations WHERE workspace_id=?",
            [scope.space],
        );
        if (Number(count.total) >= 10)
            throw new HttpError(409, "Maximum 10 repositories per Space");
        const id = randomUUID();
        await db.execute(
            "INSERT INTO github_integrations(id,workspace_id,configured_by,repo,secret_salt,auto_status,app_installation_id,app_repository_id) VALUES (?,?,?,?,?,?,?,?)",
            [
                id,
                scope.space,
                scope.user,
                candidate.repo,
                randomBytes(32).toString("hex"),
                autoStatus,
                installationId,
                repositoryId,
            ],
        );
        return id;
    });
    res.status(201).json({ data: { id } });
});
githubAppRoutes.delete("/spaces/:space/github-app/authorization", async (req, res) => {
    const scope = {
        space: uuid(req.params.space, "space"),
        user: String(res.locals.userId),
        session: String(res.locals.sessionHash),
    };
    await requireRole(pool, scope.space, scope.user, true);
    grants.delete(grantKey(scope));
    for (const [key, flow] of flows) if (grantKey(flow) === grantKey(scope)) flows.delete(key);
    res.json({ data: true });
});
