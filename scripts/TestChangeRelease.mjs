import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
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
    spaces = [],
    organizations = [];
before(async () => {
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
    for (const id of spaces) await pool.execute("DELETE FROM workspaces WHERE id = ?", [id]);
    for (const id of organizations)
        await pool.execute("DELETE FROM organizations WHERE id = ?", [id]);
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

async function space(owner, name) {
    const { data } = await api(owner, "/workspaces", "POST", { name }, 201);
    spaces.push(data.id);
    return data.id;
}
const routes = (s) => "/changes/spaces/" + s;
const addMember = (owner, s, u, role = "member") =>
    api(owner, "/workspaces/" + s + "/members", "POST", { handle: u.handle, role }, 201);
const changeData = (u, overrides = {}) => ({
    title: "Upgrade database",
    description: "Improve reliability",
    type: "normal",
    risk: "high",
    ownerId: u.id,
    implementation: "Apply patch",
    validation: "Run smoke test",
    rollback: "Restore previous revision",
    startMs: Date.UTC(2027, 0, 20, 1),
    endMs: Date.UTC(2027, 0, 20, 2),
    ...overrides,
});
const create = async (u, s, kind, body, code = 201) =>
    (await api(u, routes(s) + "/" + kind + "s", "POST", body, code)).data;
const get = async (u, s, kind, id, code = 200) =>
    (await api(u, routes(s) + "/" + kind + "s/" + id, "GET", undefined, code)).data;
const act = async (u, s, kind, r, action, body, code = 200) =>
    (
        await api(
            u,
            routes(s) + "/" + kind + "s/" + r.id + "/" + action,
            "POST",
            { revision: r.revision, ...body },
            code,
        )
    ).data;
const state = (u, s, kind, r, status, code = 200) =>
    act(u, s, kind, r, "status", { status, note: "Lifecycle evidence" }, code);
const link = (u, s, r, type, target, code = 200) =>
    act(u, s, "change", r, "links", { action: "add", type, target }, code);
const compose = (u, s, r, c, code = 200) =>
    act(u, s, "release", r, "changes", { action: "add", target: c.id }, code);
const deploy = (u, s, r, environment, outcome, code = 200) =>
    act(
        u,
        s,
        "release",
        r,
        "deployments",
        { environment, outcome, note: "Pipeline evidence" },
        code,
    );
test("Independent approval, schedule conflicts, ticket ACL, revision and tenant checks", async () => {
    const owner = await account("Space owner"),
        admin = await account("Reviewer"),
        writer = await account("Engineer"),
        viewer = await account("Observer"),
        outsider = await account("Outsider");
    const s = await space(owner, "Change approval"),
        other = await space(outsider, "Other tenant");
    await addMember(owner, s, admin, "admin");
    await addMember(owner, s, writer);
    await addMember(owner, s, viewer, "viewer");
    await create(viewer, s, "change", changeData(viewer), 403);
    await create(writer, s, "change", changeData(admin), 403);
    const asset = (
        await api(
            owner,
            "/inventory/spaces/" + s,
            "POST",
            {
                kind: "asset",
                code: "DB-001",
                name: "Database",
                category: "hardware",
                criticality: "critical",
                ownerId: owner.id,
            },
            201,
        )
    ).data;
    let c = await create(writer, s, "change", changeData(writer, { rollback: "" }));
    await state(writer, s, "change", c, "review", 409);
    c = (
        await api(writer, routes(s) + "/changes/" + c.id, "PATCH", {
            ...changeData(writer),
            revision: c.revision,
        })
    ).data;
    await get(outsider, s, "change", c.id, 403);
    await get(outsider, other, "change", c.id, 404);
    await link(writer, s, c, "inventory", randomUUID(), 404);
    c = await link(writer, s, c, "inventory", asset.id);
    const secret = await api(
        writer,
        "/tickets",
        "POST",
        { workspaceId: s, title: "Private remediation", assignees: [writer.id] },
        201,
    );
    c = await link(writer, s, c, "ticket", secret.id);
    assert.equal(
        (await get(viewer, s, "change", c.id)).links.some((x) => x.id === secret.id),
        false,
    );
    await api(
        viewer,
        routes(s) + "/changes?relatedType=ticket&relatedId=" + secret.id,
        "GET",
        undefined,
        404,
    );
    assert.equal(
        (await get(writer, s, "change", c.id)).links.some((x) => x.id === secret.id),
        true,
    );
    const stale = c;
    c = await state(writer, s, "change", c, "review");
    await state(writer, s, "change", c, "approved", 409);
    await state(viewer, s, "change", c, "approved", 409);
    await state(admin, s, "change", stale, "approved", 409);
    c = await state(admin, s, "change", c, "approved");
    assert.equal(c.reviewerName, "Reviewer");
    c = await state(writer, s, "change", c, "scheduled");
    const filter = await api(
        viewer,
        routes(s) + "/changes?relatedType=inventory&relatedId=" + asset.id,
    );
    assert.equal(filter.data.total, 1);
    const window = await api(
        viewer,
        routes(s) + "/changes?from=" + (c.startMs - 1) + "&to=" + (c.endMs + 1),
    );
    assert.equal(window.data.total, 1);
    let d = await create(writer, s, "change", changeData(writer, { title: "Conflicting patch" }));
    d = await link(writer, s, d, "inventory", asset.id);
    d = await state(writer, s, "change", d, "review");
    d = await state(admin, s, "change", d, "approved");
    await state(writer, s, "change", d, "scheduled", 409);
    c = await state(writer, s, "change", c, "implementing");
    c = await state(writer, s, "change", c, "completed");
    d = await state(writer, s, "change", d, "scheduled");
    assert.equal(d.status, "scheduled");
    const own = await create(owner, s, "change", changeData(owner));
    const submitted = await state(owner, s, "change", own, "review");
    await state(owner, s, "change", submitted, "approved", 409);
});
test("Frozen release composition, exact staging commit, production gate and rollback", async () => {
    const owner = await account("Release admin"),
        writer = await account("Release engineer"),
        reviewer = await account("Independent admin");
    const s = await space(owner, "Release gate");
    await addMember(owner, s, writer);
    await addMember(owner, s, reviewer, "admin");
    let c = await create(writer, s, "change", changeData(writer));
    c = await state(writer, s, "change", c, "review");
    c = await state(reviewer, s, "change", c, "approved");
    c = await state(writer, s, "change", c, "scheduled");
    const fields = {
        title: "January maintenance",
        version: "v1.2.0",
        notes: "Release notes",
        ownerId: writer.id,
        commit: "a".repeat(40),
        plannedMs: Date.UTC(2027, 0, 20, 1),
        repository: null,
    };
    await create(writer, s, "release", { ...fields, repository: "unknown/repo" }, 400);
    let r = await create(writer, s, "release", fields);
    await create(writer, s, "release", fields, 409);
    await state(owner, s, "release", r, "ready", 409);
    await deploy(owner, s, r, "production", "success", 409);
    r = await compose(writer, s, r, c);
    c = await get(writer, s, "change", c.id);
    assert.deepEqual(c.actions, []);
    await state(writer, s, "change", c, "implementing", 409);
    const another = await create(writer, s, "release", { ...fields, version: "v1.2.1" });
    await compose(writer, s, another, c, 409);
    await state(writer, s, "release", r, "ready", 409);
    r = await state(owner, s, "release", r, "ready");
    assert.equal(r.canEdit, false);
    await api(
        writer,
        routes(s) + "/releases/" + r.id,
        "PATCH",
        { ...fields, revision: r.revision, commit: "b".repeat(40) },
        409,
    );
    r = await deploy(writer, s, r, "staging", "failure");
    assert.equal(r.status, "ready");
    await deploy(owner, s, r, "production", "success", 409);
    r = await deploy(writer, s, r, "staging", "success");
    assert.equal(r.status, "staged");
    assert.equal(r.deployments[0].commit, fields.commit);
    await deploy(writer, s, r, "production", "success", 403);
    // Two release promotions with the same revision must not both succeed.
    const [a, b] = await Promise.all(
        [owner, reviewer].map((u) =>
            fetch(base + "/api" + routes(s) + "/releases/" + r.id + "/deployments", {
                method: "POST",
                headers: {
                    Cookie: u.cookie,
                    Origin: base,
                    "Content-Type": "application/json",
                    "X-TM-Request": "tickets",
                },
                body: JSON.stringify({
                    revision: r.revision,
                    environment: "production",
                    outcome: "success",
                    note: "Actual result",
                }),
            }),
        ),
    );
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    r = await get(owner, s, "release", r.id);
    assert.equal(r.status, "deployed");
    assert.equal(r.deployments.length, 3);
    assert.equal((await get(writer, s, "change", c.id)).status, "completed");
    r = await deploy(owner, s, r, "production", "rollback");
    assert.equal(r.status, "rolled_back");
    assert.equal((await get(writer, s, "change", c.id)).status, "rolled_back");
    const events = await api(owner, routes(s) + "/releases/" + r.id + "/events");
    assert.ok(events.data.items.length >= 5);
    let d = await create(writer, s, "change", changeData(writer, { title: "Cancel candidate" }));
    d = await state(writer, s, "change", d, "review");
    d = await state(reviewer, s, "change", d, "approved");
    d = await state(writer, s, "change", d, "scheduled");
    let draft = await compose(writer, s, another, d);
    draft = await state(writer, s, "release", draft, "cancelled");
    assert.equal(draft.status, "cancelled");
    const unlocked = await get(writer, s, "change", d.id);
    assert.ok(unlocked.actions.includes("implementing"));
});
