import assert from "node:assert/strict";
import {
    randomBytes,
    randomUUID,
    createHash,
    createHmac,
    generateKeyPairSync,
    verify,
} from "node:crypto";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { app } from "../apps/backend/dist/App.js";

import pool from "../lib/database.js";
import { isLocalCompose } from "./NotificationFixture.mjs";

if (
    process.env.NODE_ENV === "production" ||
    (!isLocalCompose() && !["localhost", "127.0.0.1", "::1"].includes(process.env.DB_HOST))
) {
    throw new Error("Run against a disposable local development database.");
}
let server, base;
const ids = [],
    spaces = [];
before(async () => {
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
    for (const id of spaces) await pool.execute("DELETE FROM workspaces WHERE id = ?", [id]);
    for (const id of ids) await pool.execute("DELETE FROM users WHERE id = ?", [id]);
    server?.close();
    await pool.end();
});
async function account(label) {
    const id = randomUUID(),
        token = randomBytes(32).toString("hex"),
        suffix = randomBytes(6).toString("hex");
    await pool.execute("INSERT INTO users (id,email,username,full_name) VALUES (?,?,?,?)", [
        id,
        suffix + "@example.invalid",
        suffix,
        label,
    ]);
    ids.push(id);
    await pool.execute(
        "INSERT INTO user_sessions (user_id,token_hash,expires_at) VALUES (?,?,DATE_ADD(NOW(),INTERVAL 1 HOUR))",
        [id, createHash("sha256").update(token).digest("hex")],
    );
    return { id, handle: suffix, cookie: "tm_session=" + token };
}
async function api(user, path, method = "GET", body, status = 200, headers = {}) {
    const response = await fetch(base + "/api" + path, {
        method,
        headers: {
            Cookie: user.cookie,
            Origin: base,
            "Content-Type": "application/json",
            "X-TM-Request": "tickets",
            ...headers,
        },
        body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
    });
    const json = await response.json();
    assert.equal(response.status, status, JSON.stringify({ path, method, json }));
    return json;
}

test("GitHub Issues: scoped tokens, import/publish, conflict handling, signed webhooks and workflow gates", async () => {
    const owner = await account("Issue owner"),
        member = await account("Issue member"),
        outsider = await account("Issue outsider");
    const { data: space } = await api(owner, "/workspaces", "POST", { name: "Issue QA" }, 201);
    const { data: other } = await api(
        outsider,
        "/workspaces",
        "POST",
        { name: "Other issue QA" },
        201,
    );
    spaces.push(space.id, other.id);
    await api(
        owner,
        "/workspaces/" + space.id + "/members",
        "POST",
        { handle: member.handle, role: "member" },
        201,
    );
    const integrationId = randomUUID();
    const otherIntegration = randomUUID();
    for (const [id, workspace, actor, repo, repoId] of [
        [integrationId, space.id, owner.id, "example/issue-qa", 41],
        [otherIntegration, other.id, outsider.id, "example/other", 42],
    ]) {
        await pool.execute(
            "INSERT INTO github_integrations(id,workspace_id,configured_by,repo,secret_salt,app_installation_id,app_repository_id) VALUES (?,?,?,?,?,61,?)",
            [id, workspace, actor, repo, randomBytes(32).toString("hex"), repoId],
        );
    }
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const env = {
        GITHUB_APP_SLUG: "test-app",
        GITHUB_APP_CLIENT_ID: "test-client",
        GITHUB_APP_CLIENT_SECRET: "test-secret",
        GITHUB_APP_WEBHOOK_SECRET: randomBytes(32).toString("hex"),
        GITHUB_APP_PRIVATE_KEY_BASE64: Buffer.from(
            privateKey.export({ type: "pkcs8", format: "pem" }),
        ).toString("base64"),
    };
    const previousEnv = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
    Object.assign(process.env, env);
    const originalFetch = globalThis.fetch;
    const remote = new Map();
    let counter = 40,
        clock = Date.parse("2029-01-01T00:00:00Z"),
        posts = 0,
        patches = 0,
        omitPermission = false,
        uncertain = false;
    const now = () => new Date((clock += 1000)).toISOString();
    function makeIssue(fields) {
        const number = ++counter;
        const issue = {
            id: 1000 + number,
            number,
            title: "Remote #" + number,
            body: "Description",
            state: "open",
            updated_at: now(),
            ...fields,
        };
        remote.set(number, issue);
        return issue;
    }
    const editRemote = (number, patch) => {
        const updated = { ...remote.get(number), ...patch, updated_at: now() };
        remote.set(number, updated);
        return updated;
    };
    globalThis.fetch = async (input, init) => {
        const url = new URL(String(input));
        if (url.origin !== "https://api.github.com") return originalFetch(input, init);
        assert.equal(init.redirect, "error");
        if (url.pathname === "/app/installations/61/access_tokens") {
            const jwt = init.headers.Authorization.slice(7);
            const [header, payload, signature] = jwt.split(".");
            assert.ok(
                verify(
                    "RSA-SHA256",
                    Buffer.from(header + "." + payload),
                    publicKey,
                    Buffer.from(signature, "base64url"),
                ),
            );
            assert.equal(
                JSON.parse(Buffer.from(payload, "base64url")).iss,
                env.GITHUB_APP_CLIENT_ID,
            );
            assert.deepEqual(JSON.parse(init.body), {
                repository_ids: [41],
                permissions: { issues: "write" },
            });
            return Response.json({
                token: "scoped-test-installation-token",
                permissions: { issues: omitPermission ? "read" : "write" },
            });
        }
        assert.equal(init.headers.Authorization, "Bearer scoped-test-installation-token");
        if (url.pathname === "/repos/example/issue-qa")
            return Response.json({ id: 41, full_name: "example/issue-qa", has_issues: true });
        if (url.pathname === "/repos/example/issue-qa/issues" && init.method === "POST") {
            posts++;
            const issue = makeIssue(JSON.parse(init.body));
            if (uncertain) throw new Error("Network dropped after GitHub accepted creation");
            return Response.json(issue, { status: 201 });
        }
        const match = /^\/repos\/example\/issue-qa\/issues\/(\d+)$/.exec(url.pathname);
        assert.ok(match, "Unexpected GitHub API route");
        const number = Number(match[1]);
        if (!remote.has(number)) return new Response(null, { status: 404 });
        if (init.method === "PATCH") {
            patches++;
            return Response.json(editRemote(number, JSON.parse(init.body)));
        }
        assert.equal(init.method, "GET");
        return Response.json(remote.get(number));
    };
    const prefix = "/integrations/spaces/" + space.id + "/issues";
    const issuePath = (id) => "/integrations/tickets/" + id + "/issue";
    const get = (id) => api(owner, "/tickets/" + id).then((x) => x.data);
    const state = (id) => api(owner, issuePath(id)).then((x) => x.data.link);
    const sync = (id, direction, status = 200, force = false) =>
        api(owner, issuePath(id) + "/sync", "POST", { direction, force, confirm: true }, status);
    const importIssue = (issue, status = 201) =>
        api(owner, prefix + "/import", "POST", { integrationId, number: issue.number }, status);
    const create = (id, status = 201) =>
        api(owner, issuePath(id) + "/create", "POST", { integrationId, confirm: true }, status);
    async function hook(
        issue,
        action = "edited",
        overrides = {},
        secret = env.GITHUB_APP_WEBHOOK_SECRET,
        status = 200,
        delivery = randomUUID(),
    ) {
        const raw = JSON.stringify({
            action,
            installation: { id: 61 },
            repository: { id: 41, full_name: "example/issue-qa" },
            issue,
            ...overrides,
        });
        const response = await originalFetch(base + "/api/hooks/github/app", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-GitHub-Event": "issues",
                "X-GitHub-Delivery": delivery,
                "X-Hub-Signature-256":
                    "sha256=" + createHmac("sha256", secret).update(raw).digest("hex"),
            },
            body: raw,
        });
        const json = await response.json();
        assert.equal(response.status, status, JSON.stringify(json));
        return json.data;
    }
    try {
        assert.equal((await api(owner, prefix)).data.configured, true);
        await api(member, prefix, "GET", undefined, 403);
        await api(outsider, prefix, "GET", undefined, 403);
        const original = makeIssue({ title: "Existing issue" });
        await api(
            owner,
            prefix + "/import",
            "POST",
            { integrationId: otherIntegration, number: original.number },
            404,
        );
        omitPermission = true;
        await importIssue(original, 409);
        omitPermission = false;
        const pr = makeIssue({ pull_request: { url: "not an issue" } });
        await importIssue(pr, 409);
        const imported = (await importIssue(original)).data.ticketId;
        assert.equal((await get(imported)).title, original.title);
        assert.equal((await state(imported)).number, String(original.number));
        await importIssue(original, 409);
        await api(
            member,
            issuePath(imported) + "/sync",
            "POST",
            { direction: "push", confirm: true },
            403,
        );
        await api(outsider, issuePath(imported), "GET", undefined, 404);
        const ticket = await api(
            owner,
            "/tickets",
            "POST",
            { workspaceId: space.id, title: "Publish me", description: "Safe description" },
            201,
        );
        await api(owner, issuePath(ticket.id) + "/create", "POST", { integrationId }, 400);
        await create(ticket.id);
        await create(ticket.id, 409);
        assert.equal(posts, 1);
        const n = Number((await state(ticket.id)).number);
        assert.equal(remote.get(n).title, ticket.title);
        await api(owner, "/tickets/" + ticket.id, "PATCH", {
            title: "Local edit",
            status: "in progress",
        });
        assert.equal((await state(ticket.id)).localChanged, true);
        await sync(ticket.id, "push");
        assert.equal(remote.get(n).title, "Local edit");
        assert.equal(remote.get(n).state, "open");
        // Signed webhook applies the new remote fields but does not reset an active local stage.
        const event = editRemote(n, { title: "GitHub edit", body: "Remote body" });
        const delivery = randomUUID();
        await hook(event, "edited", {}, env.GITHUB_APP_WEBHOOK_SECRET, 200, delivery);
        await hook(event, "edited", {}, env.GITHUB_APP_WEBHOOK_SECRET, 200, delivery);
        assert.equal((await get(ticket.id)).title, "GitHub edit");
        assert.equal((await get(ticket.id)).status, "in progress");
        await hook({ ...event, title: "Out of order", updated_at: "2028-01-01T00:00:00Z" });
        await hook(
            { ...event, title: "Forged", updated_at: now() },
            "edited",
            {},
            "wrong-key",
            401,
        );
        await hook({ ...event, title: "Wrong repo", updated_at: now() }, "edited", {
            repository: { id: 999, full_name: "example/issue-qa" },
        });
        assert.equal((await get(ticket.id)).title, "GitHub edit");
        await api(owner, "/tickets/" + ticket.id, "PATCH", { title: "Local conflict" });
        const conflicting = editRemote(n, { title: "Remote conflict" });
        await hook(conflicting);
        assert.equal((await state(ticket.id)).state, "conflict");
        assert.equal((await get(ticket.id)).title, "Local conflict");
        await sync(ticket.id, "push", 409);
        await sync(ticket.id, "pull", 409);
        assert.equal(patches, 1);
        await sync(ticket.id, "pull", 200, true);
        assert.equal((await get(ticket.id)).title, "Remote conflict");
        assert.equal((await state(ticket.id)).state, "synced");
        // Closing/reopening maps only the completion state, not intermediate stages.
        await hook(editRemote(n, { state: "closed" }), "closed");
        assert.equal((await get(ticket.id)).status, "completed");
        await hook(editRemote(n, { state: "open" }), "reopened");
        assert.equal((await get(ticket.id)).status, "open");
        const workflow = (await api(owner, "/space-workflows/" + space.id)).data;
        await api(owner, "/space-workflows/" + space.id, "PUT", {
            ...workflow,
            stages: workflow.stages.map((s) =>
                s.category === "completed" ? { ...s, requireAssignee: true } : s,
            ),
        });
        await hook(editRemote(n, { state: "closed", title: "Blocked title" }), "closed");
        assert.equal((await get(ticket.id)).status, "open");
        assert.equal((await get(ticket.id)).title, "Remote conflict");
        assert.equal((await state(ticket.id)).state, "blocked");
        await sync(ticket.id, "pull", 409);
        await api(owner, "/tickets/" + ticket.id, "PATCH", { assignees: [owner.id] });
        await sync(ticket.id, "pull");
        assert.equal((await get(ticket.id)).status, "completed");
        const attach = await api(
            owner,
            "/tickets",
            "POST",
            { workspaceId: space.id, title: "Existing local" },
            201,
        );
        const existing = makeIssue({ title: "Existing remote" });
        await api(
            owner,
            issuePath(attach.id) + "/attach",
            "POST",
            { integrationId, number: existing.number },
            201,
        );
        assert.equal((await get(attach.id)).title, "Existing local");
        assert.equal((await state(attach.id)).state, "conflict");
        await sync(attach.id, "push", 200, true);
        assert.equal(remote.get(existing.number).title, "Existing local");
        // Uncertain create must have one durable reservation and no automatic duplicate.
        const pending = await api(
            owner,
            "/tickets",
            "POST",
            { workspaceId: space.id, title: "Pending issue" },
            201,
        );
        uncertain = true;
        await create(pending.id, 502);
        uncertain = false;
        const createdNumber = counter;
        assert.equal((await state(pending.id)).state, "pending");
        await create(pending.id, 409);
        assert.equal(posts, 2);
        await api(owner, issuePath(pending.id) + "/recover", "POST", { number: createdNumber });
        assert.equal((await state(pending.id)).number, String(createdNumber));
        await api(owner, issuePath(pending.id), "DELETE");
        assert.equal(await state(pending.id), null);
        assert.ok(remote.has(createdNumber));
        await pool.execute(
            "UPDATE github_integrations SET enabled=FALSE,app_access_revoked=TRUE WHERE id=?",
            [integrationId],
        );
        await sync(ticket.id, "push", 409);
        await hook(editRemote(n, { title: "Revoked change" }));
        assert.equal((await get(ticket.id)).title, "Blocked title");
        // No secret, scoped token, or private key escapes in integration reads.
        const response = await api(owner, issuePath(ticket.id));
        assert.ok(!JSON.stringify(response).includes("scoped-test-installation-token"));
        assert.ok(!JSON.stringify(response).includes(env.GITHUB_APP_PRIVATE_KEY_BASE64));
    } finally {
        globalThis.fetch = originalFetch;
        for (const [key, value] of Object.entries(previousEnv)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
});
