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
