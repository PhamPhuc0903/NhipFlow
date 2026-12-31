import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash, createHmac } from "node:crypto";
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

test("Scoped tokens, signed GitHub deliveries and conditional automation", async () => {
    const owner = await account("Integration owner"),
        member = await account("Integration member"),
        viewer = await account("Integration viewer");
    const { data: space } = await api(
        owner,
        "/workspaces",
        "POST",
        { name: "Integrations QA" },
        201,
    );
    spaces.push(space.id);
    const { data: other } = await api(owner, "/workspaces", "POST", { name: "Separate QA" }, 201);
    spaces.push(other.id);
    const w = "/workspaces/" + space.id,
        i = "/integrations/spaces/" + space.id,
        v = "/v1/spaces/" + space.id + "/tickets";
    await api(owner, w + "/members", "POST", { handle: member.handle, role: "member" }, 201);
    await api(owner, w + "/members", "POST", { handle: viewer.handle, role: "viewer" }, 201);
    await api(viewer, i + "/tokens", "POST", { name: "No writes", scope: "write", days: 7 }, 403);
    const { data: reader } = await api(
        owner,
        i + "/tokens",
        "POST",
        { name: "Reader", scope: "read", days: 7 },
        201,
    );
    const { data: writer } = await api(
        owner,
        i + "/tokens",
        "POST",
        { name: "Writer", scope: "write", days: 30 },
        201,
    );
    const { data: memberToken } = await api(
        member,
        i + "/tokens",
        "POST",
        { name: "Member", scope: "read", days: 7 },
        201,
    );
    assert.match(writer.secret, /^tm_api_[a-f0-9]{64}$/);
    const auth = (secret) => ({ Authorization: "Bearer " + secret });
    await api(owner, v, "GET", undefined, 401);
    await api(owner, "/tickets", "GET", undefined, 401, auth(writer.secret));
    await api(owner, v, "POST", { title: "Denied" }, 403, auth(reader.secret));
    await api(
        owner,
        "/v1/spaces/" + other.id + "/tickets",
        "GET",
        undefined,
        403,
        auth(writer.secret),
    );
    const rule = {
        name: "Escalate normal review",
        trigger: "status_changed",
        targetStatus: "in review",
        conditionPriority: "normal",
        action: { kind: "priority", priority: "high" },
    };
    await api(owner, "/workflows/" + space.id + "/rules", "POST", rule, 201);
    const { data: t } = await api(
        owner,
        v,
        "POST",
        { title: "Linked development", priority: "normal" },
        201,
        auth(writer.secret),
    );
    const { data: separate } = await api(
        owner,
        "/tickets",
        "POST",
        { workspaceId: other.id, title: "Separate ticket" },
        201,
    ).then((t) => ({ data: t }));
    await api(owner, v + "/" + separate.id, "GET", undefined, 404, auth(writer.secret));
    await api(
        owner,
        v + "/" + separate.id,
        "PATCH",
        { status: "completed" },
        404,
        auth(writer.secret),
    );
    const page = await api(owner, v, "GET", undefined, 200, auth(reader.secret));
    assert.equal(page.data.items.length, 1);
    assert.equal(page.data.items[0].id, t.id);
    assert.equal(page.data.nextCursor, null);
    assert.ok(
        !(await api(member, v, "GET", undefined, 200, auth(memberToken.secret))).data.items.some(
            (x) => x.id === t.id,
        ),
    );
    await api(owner, v + "/" + t.id, "PATCH", { title: "Denied" }, 400, auth(writer.secret));
    const keys = await api(owner, i + "/tokens");
    assert.ok(keys.data.every((k) => !k.secret && !k.token_hash));
    await api(member, i + "/github", "POST", { repo: "example/qa" }, 403);
    const { data: g } = await api(
        owner,
        i + "/github",
        "POST",
        { repo: "example/qa", autoStatus: true },
        201,
    );
    const link = "/integrations/tickets/" + t.id;
    await api(owner, link + "/repos/" + g.id, "PUT");
    const ref = "feature/TM-" + t.id;
    async function hook(event, body, key = g.secret, delivery = randomUUID(), expected = 200) {
        const raw = JSON.stringify(body),
            sig = createHmac("sha256", key).update(raw).digest("hex");
        const response = await fetch(base + "/api/hooks/github/" + g.id, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-GitHub-Event": event,
                "X-GitHub-Delivery": delivery,
                "X-Hub-Signature-256": "sha256=" + sig,
            },
            body: raw,
        });
        const json = await response.json();
        assert.equal(response.status, expected, JSON.stringify({ event, json }));
        return json.data;
    }
    const push = {
        repository: { full_name: "example/qa" },
        ref: "refs/heads/" + ref,
        commits: [{ id: "a".repeat(40), message: "Implement change" }],
    };
    await hook("push", push, "wrong", randomUUID(), 401);
    await hook(
        "push",
        { ...push, repository: { full_name: "example/other" } },
        g.secret,
        randomUUID(),
        403,
    );
    const delivery = randomUUID();
    assert.equal((await hook("push", push, g.secret, delivery)).moved, 1);
    assert.equal((await hook("push", push, g.secret, delivery)).replayed, true);
    assert.equal(
        (await api(owner, v + "/" + t.id, "GET", undefined, 200, auth(reader.secret))).data.status,
        "in progress",
    );
    const pr = {
        repository: push.repository,
        action: "opened",
        number: 12,
        pull_request: { title: "Implement TM-" + t.id, head: { ref }, draft: false },
    };
    await hook("pull_request", pr);
    const review = (await api(owner, v + "/" + t.id, "GET", undefined, 200, auth(reader.secret)))
        .data;
    assert.equal(review.status, "in review");
    assert.equal(review.priority, "high");
    assert.equal((await api(owner, i + "/executions")).data[0].result, "applied");
    const urgent = (
        await api(
            owner,
            v,
            "POST",
            { title: "Urgent work", priority: "urgent" },
            201,
            auth(writer.secret),
        )
    ).data;
    await api(
        owner,
        v + "/" + urgent.id,
        "PATCH",
        { status: "in review" },
        200,
        auth(writer.secret),
    );
    assert.equal((await api(owner, i + "/executions")).data[0].result, "skipped_priority");
    await hook("pull_request", {
        ...pr,
        action: "closed",
        pull_request: { ...pr.pull_request, merged: true },
    });
    await hook("push", push);
    assert.equal(
        (await api(owner, v + "/" + t.id, "GET", undefined, 200, auth(reader.secret))).data.status,
        "completed",
    );
    assert.equal((await api(owner, link)).data.artifacts.length, 3);
    const { data: rotation } = await api(owner, "/integrations/github/" + g.id + "/rotate", "POST");
    await hook("push", push, g.secret, randomUUID(), 401);
    await hook("push", push, rotation.secret);
    await api(owner, "/integrations/github/" + g.id, "PATCH", { enabled: false });
    await hook("push", push, rotation.secret, randomUUID(), 403);
    await api(owner, "/integrations/tokens/" + writer.id, "DELETE");
    await api(owner, v, "GET", undefined, 401, auth(writer.secret));
    await api(owner, w + "/members/" + member.id, "DELETE");
    await api(member, v, "GET", undefined, 401, auth(memberToken.secret));
    await api(owner, w + "/members", "POST", { handle: member.handle, role: "member" }, 201);
    await api(member, v, "GET", undefined, 401, auth(memberToken.secret));
});

test("GitHub App OAuth, repository authorization, signed CI events and revocation", async () => {
    const owner = await account("App owner"),
        outsider = await account("App outsider");
    const { data: space } = await api(owner, "/workspaces", "POST", { name: "GitHub App QA" }, 201);
    spaces.push(space.id);
    const prefix = "/integrations/spaces/" + space.id;
    const config = {
        GITHUB_APP_SLUG: "nhipflow-test",
        GITHUB_APP_CLIENT_ID: "test-client",
        GITHUB_APP_CLIENT_SECRET: "test-secret",
        GITHUB_APP_WEBHOOK_SECRET: randomBytes(32).toString("hex"),
    };
    const previousEnv = Object.fromEntries(
        Object.keys(config).map((key) => [key, process.env[key]]),
    );
    Object.assign(process.env, config);
    const originalFetch = globalThis.fetch;
    const repo = {
        id: 41,
        full_name: "example/app-qa",
        private: true,
        permissions: { admin: true },
    };
    const readOnly = { id: 42, full_name: "example/read-only", permissions: { admin: false } };
    let allowAdmin = true,
        expectedVerifier = "";
    const installation = { id: 61 };
    globalThis.fetch = async (input, init) => {
        const url = new URL(String(input));
        if (url.origin === "https://github.com" && url.pathname === "/login/oauth/access_token") {
            const payload = new URLSearchParams(init.body);
            assert.equal(payload.get("client_id"), config.GITHUB_APP_CLIENT_ID);
            assert.equal(payload.get("client_secret"), config.GITHUB_APP_CLIENT_SECRET);
            assert.equal(payload.get("code"), "mock-oauth-code");
            expectedVerifier = createHash("sha256")
                .update(payload.get("code_verifier"))
                .digest("base64url");
            return Response.json({ access_token: "transient-test-token", token_type: "bearer" });
        }
        if (url.origin === "https://api.github.com") {
            assert.equal(init.headers.Authorization, "Bearer transient-test-token");
            if (url.pathname === "/user") return Response.json({ login: "test-owner" });
            if (url.pathname === "/user/installations")
                return Response.json({ total_count: 1, installations: [installation] });
            if (url.pathname === "/user/installations/61/repositories")
                return Response.json({
                    total_count: 2,
                    repositories: [{ ...repo, permissions: { admin: allowAdmin } }, readOnly],
                });
            throw new Error("Unexpected GitHub request");
        }
        return originalFetch(input, init);
    };
    async function appHook(
        event,
        body,
        key = config.GITHUB_APP_WEBHOOK_SECRET,
        expected = 200,
        delivery = randomUUID(),
    ) {
        const raw = JSON.stringify(body);
        const response = await fetch(base + "/api/hooks/github/app", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-GitHub-Event": event,
                "X-GitHub-Delivery": delivery,
                "X-Hub-Signature-256":
                    "sha256=" + createHmac("sha256", key).update(raw).digest("hex"),
            },
            body: raw,
        });
        const json = await response.json();
        assert.equal(response.status, expected, JSON.stringify({ event, json }));
        return json.data;
    }
    async function authorize() {
        const auth = await api(owner, prefix + "/github-app/authorize", "POST");
        const url = new URL(auth.data.url);
        assert.equal(url.origin, "https://github.com");
        assert.equal(url.searchParams.get("code_challenge_method"), "S256");
        const state = url.searchParams.get("state");
        const path =
            base + "/api/integrations/github-app/callback?code=mock-oauth-code&state=" + state;
        const wrong = await fetch(path, {
            headers: { Cookie: outsider.cookie },
            redirect: "manual",
        });
        assert.equal(wrong.status, 400);
        const callback = await fetch(path, {
            headers: { Cookie: owner.cookie },
            redirect: "manual",
        });
        assert.equal(callback.status, 303);
        assert.match(callback.headers.get("location"), /githubApp=authorized/);
        assert.equal(url.searchParams.get("code_challenge"), expectedVerifier);
        const repeated = await fetch(path, {
            headers: { Cookie: owner.cookie },
            redirect: "manual",
        });
        assert.equal(repeated.status, 400);
        const stateData = (await api(owner, prefix + "/github-app")).data;
        assert.deepEqual(
            stateData.repos.map((r) => r.repositoryId),
            ["41"],
        );
        assert.equal(stateData.login, "test-owner");
        assert.ok(!JSON.stringify(stateData).includes("transient-test-token"));
    }
    try {
        await api(outsider, prefix + "/github-app", "GET", undefined, 403);
        await authorize();
        const connect = prefix + "/github-app/connect";
        const selection = { installationId: "61", repositoryId: "41", autoStatus: true };
        await api(owner, connect, "POST", { ...selection, repositoryId: "42" }, 403);
        await api(owner, connect, "POST", { ...selection, installationId: "62" }, 403);
        allowAdmin = false;
        await api(owner, connect, "POST", selection, 403);
        allowAdmin = true;

        // Upgrade a manual connection and preserve its existing ticket link.
        const { data: manual } = await api(
            owner,
            prefix + "/github",
            "POST",
            { repo: repo.full_name },
            201,
        );
        const ticket = await api(
            owner,
            "/tickets",
            "POST",
            { workspaceId: space.id, title: "GitHub App test" },
            201,
        );
        const link = "/integrations/tickets/" + ticket.id;
        await api(owner, link + "/repos/" + manual.id, "PUT");
        const { data: connected } = await api(owner, connect, "POST", selection, 201);
        assert.equal(connected.id, manual.id);
        const state = () => api(owner, prefix + "/github").then((res) => res.data.repos[0]);
        assert.equal((await state()).mode, "app");
        assert.equal((await state()).url, null);
        assert.equal((await state()).lastDeliveryAt, null);
        assert.equal((await api(owner, link)).data.repos[0].linkId !== null, true);
        await api(owner, "/integrations/github/" + connected.id + "/rotate", "POST", {}, 409);
        const branch = "feature/TM-" + ticket.id;
        const sha = "b".repeat(40),
            payload = { installation, repository: repo };
        const push = {
            ...payload,
            ref: "refs/heads/" + branch,
            commits: [{ id: sha, message: "Implement feature" }],
        };
        await appHook("push", push, "wrong", 401);
        assert.equal((await state()).lastDeliveryAt, null);
        assert.equal((await appHook("push", { ...push, installation: { id: 999 } })).matched, 0);
        assert.equal(
            (await appHook("push", { ...push, repository: { ...repo, id: 999 } })).matched,
            0,
        );
        const delivery = randomUUID();
        assert.equal((await appHook("push", push, undefined, 200, delivery)).moved, 1);
        assert.equal((await appHook("push", push, undefined, 200, delivery)).moved, 1); // replay returns original result, not a second transition
        assert.ok((await state()).lastDeliveryAt);
        const pr = {
            ...payload,
            action: "opened",
            number: 9,
            pull_request: {
                number: 9,
                title: "Implement",
                body: "",
                head: { ref: branch },
                draft: false,
            },
        };
        await appHook("pull_request", pr);
        await appHook("pull_request_review", {
            ...payload,
            action: "submitted",
            pull_request: { number: 9, title: "Implement", head: { ref: "other" } },
            review: { id: 77, state: "approved", user: { login: "reviewer" } },
        });
        const run = {
            ...payload,
            action: "completed",
            workflow_run: {
                id: 88,
                run_attempt: 1,
                name: "CI",
                head_sha: sha,
                status: "completed",
                conclusion: "success",
            },
        };
        // The workflow lacks a ticket key; the previously linked commit is enough.
        assert.equal((await appHook("workflow_run", run)).matched, 1);
        await appHook("workflow_run", {
            ...run,
            action: "in_progress",
            workflow_run: { ...run.workflow_run, conclusion: null, status: "in_progress" },
        });
        await appHook("check_run", {
            ...payload,
            action: "completed",
            check_run: {
                id: 99,
                name: "build",
                status: "completed",
                conclusion: "failure",
                head_sha: sha,
                html_url: "https://evil.invalid",
            },
        });
        const artifacts = (await api(owner, link)).data.artifacts;
        assert.equal(artifacts.find((a) => a.kind === "workflow_run").state, "success");
        assert.equal(artifacts.find((a) => a.kind === "review").state, "approved");
        assert.equal(artifacts.find((a) => a.kind === "check_run").state, "failure");
        assert.ok(artifacts.every((a) => a.url.startsWith("https://github.com/example/app-qa/")));
        assert.equal((await api(owner, "/tickets/" + ticket.id)).data.status, "in review");
        await appHook("pull_request", {
            ...pr,
            action: "closed",
            pull_request: { ...pr.pull_request, merged: true },
        });
        assert.equal((await api(owner, "/tickets/" + ticket.id)).data.status, "completed");

        await appHook("installation_repositories", {
            installation,
            action: "removed",
            repositories_removed: [repo],
        });
        assert.equal((await state()).revoked, true);
        assert.equal((await state()).enabled, false);
        assert.equal((await appHook("push", push)).matched, 0);
        await api(owner, "/integrations/github/" + connected.id, "PATCH", { enabled: true }, 409);
        await api(owner, connect, "POST", selection, 201);
        assert.equal((await state()).revoked, false);
        await appHook("installation", { installation, action: "suspend" });
        assert.equal((await state()).enabled, false);
        await api(owner, prefix + "/github-app/authorization", "DELETE");
        await api(owner, connect, "POST", selection, 409);
    } finally {
        globalThis.fetch = originalFetch;
        for (const [key, value] of Object.entries(previousEnv)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
});
