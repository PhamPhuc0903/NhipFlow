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

async function createOrg(user, name) {
    const { data } = await api(user, "/organizations", "POST", { name }, 201);
    organizations.push(data.id);
    return data;
}
async function createSpace(user, name, organizationId) {
    const { data } = await api(user, "/workspaces", "POST", { name, organizationId }, 201);
    spaces.push(data.id);
    return data;
}
const invite = (actor, org, user, role = "member") =>
    api(actor, `/organizations/${org}/members`, "POST", { handle: user.handle, role }, 201);
const addToSpace = (actor, space, user, role = "member", status = 201) =>
    api(actor, `/workspaces/${space}/members`, "POST", { handle: user.handle, role }, status);

const basePath = (s) => "/knowledge/spaces/" + s;
const articlePath = (s, id) => basePath(s) + "/articles/" + id;
const fields = (overrides = {}) => ({
    title: "Database recovery handbook",
    category: "Operations",
    kind: "runbook",
    summary: "Restore the service safely.",
    body: "Verify backup before recovery.",
    tags: ["database", "Recovery"],
    reviewDate: "2026-12-01",
    ...overrides,
});
const act = async (user, path, a, action, more = {}, status = 200) =>
    (await api(user, path + "/actions", "POST", { action, revision: a.revision, ...more }, status))
        .data;
const read = async (user, path, editorial = false) =>
    (await api(user, path + (editorial ? "?mode=editorial" : ""))).data;

test("Editorial workflow preserves the published snapshot, search privacy, revision history and reader feedback", async () => {
    const owner = await account("Knowledge manager"),
        author = await account("Author"),
        reader = await account("Reader"),
        viewer = await account("Viewer"),
        outsider = await account("Outsider");
    const s = (await createSpace(owner, "Knowledge workflow")).id;
    await addToSpace(owner, s, author);
    await addToSpace(owner, s, reader);
    await addToSpace(owner, s, viewer, "viewer");
    const base = basePath(s);
    await api(outsider, base, "GET", undefined, 403);
    await api(viewer, base + "/articles", "POST", fields(), 403);
    let a = (await api(author, base + "/articles", "POST", fields(), 201)).data;
    const path = articlePath(s, a.id);
    assert.equal(a.state, "draft");
    assert.deepEqual(a.tags, ["database", "recovery"]);
    assert.equal((await api(reader, base + "?q=database")).data.total, 0);
    assert.equal((await api(reader, base + "?view=editorial")).data.total, 0);
    await api(viewer, base + "?view=editorial", "GET", undefined, 403);
    await api(reader, path + "?mode=editorial", "GET", undefined, 404);
    await api(viewer, path, "GET", undefined, 404);
    await api(reader, path, "PATCH", { ...fields(), revision: a.revision }, 403);
    a = await act(author, path, a, "submit");
    await act(author, path, a, "publish", {}, 403);
    await act(owner, path, a, "return", {}, 400);
    a = await act(owner, path, a, "return", { reason: "Add a recovery checklist" });
    assert.equal(a.state, "draft");
    assert.equal(a.events[0].reason, "Add a recovery checklist");
    const stale = a.revision;
    a = (
        await api(author, path, "PATCH", {
            ...fields({ body: "Validated recovery checklist." }),
            revision: stale,
        })
    ).data;
    await api(author, path, "PATCH", { ...fields(), revision: stale }, 409);
    a = await act(author, path, a, "submit");
    const [x, y] = await Promise.all([
        fetch(
            baseUrlFor(path + "/actions"),
            writeRequest(owner, { action: "publish", revision: a.revision }),
        ),
        fetch(
            baseUrlFor(path + "/actions"),
            writeRequest(owner, { action: "publish", revision: a.revision }),
        ),
    ]);
    assert.deepEqual([x.status, y.status].sort(), [200, 409]);
    a = await read(owner, path, true);
    assert.equal(a.version, 1);
    assert.equal(a.versions.length, 1);
    let published = await read(viewer, path);
    assert.equal(published.body, "Validated recovery checklist.");
    assert.equal(published.revision, null);
    assert.deepEqual(published.events, []);
    assert.equal(
        (await api(reader, base + "?q=checklist&kind=runbook&reviewDue=true")).data.total,
        1,
    );
    assert.equal((await api(reader, base + "?q=%25")).data.total, 0);
    await api(viewer, path + "/versions/1", "GET", undefined, 404);
    await api(viewer, path + "/bookmark", "PUT", { saved: true });
    assert.equal((await api(viewer, base + "?view=saved")).data.total, 1);
    assert.equal((await api(reader, base + "?view=saved")).data.total, 0);
    published = (await api(viewer, path + "/feedback", "PUT", { version: 1, helpful: true })).data;
    assert.equal(published.helpful, 1);
    published = (await api(viewer, path + "/feedback", "PUT", { version: 1, helpful: false })).data;
    assert.equal(published.helpful, 0);
    assert.equal(published.notHelpful, 1);
    await api(reader, path + "/feedback", "PUT", { version: 1, helpful: true });
    a = await act(author, path, a, "revise");
    a = (
        await api(author, path, "PATCH", {
            ...fields({ title: "Confidential draft phrase", body: "Draft-only revision content" }),
            revision: a.revision,
        })
    ).data;
    assert.equal((await read(reader, path)).title, "Database recovery handbook");
    assert.equal((await api(reader, base + "?q=Confidential")).data.total, 0);
    assert.equal((await api(author, base + "?view=editorial&q=Confidential")).data.total, 1);
    a = await act(author, path, a, "submit");
    a = await act(owner, path, a, "publish");
    assert.equal(a.version, 2);
    assert.equal(a.versions.length, 2);
    assert.equal(a.helpful, 0);
    await api(viewer, path + "/feedback", "PUT", { version: 1, helpful: true }, 409);
    assert.equal(
        (await api(owner, path + "/versions/1")).data.body,
        "Validated recovery checklist.",
    );
    a = await act(author, path, a, "revise");
    a = await act(author, path, a, "restore_version", {
        version: 1,
        reason: "Reuse verified content",
    });
    assert.equal(a.body, "Validated recovery checklist.");
    assert.equal((await read(reader, path)).title, "Confidential draft phrase");
    await act(author, path, a, "archive", { reason: "Retire" }, 403);
    a = await act(owner, path, a, "archive", { reason: "Retire outdated documentation" });
    await api(viewer, path, "GET", undefined, 404);
    assert.equal((await api(viewer, base + "?view=saved")).data.total, 0);
    assert.equal((await api(owner, base + "?view=archived")).data.total, 1);
    a = await act(owner, path, a, "restore");
    assert.equal(a.state, "draft");
    assert.equal(a.version, null);
    await api(viewer, path, "GET", undefined, 404);
    a = await act(author, path, a, "submit");
    a = await act(owner, path, a, "publish");
    assert.equal(a.version, 3);
    await api(owner, "/workspaces/" + s + "/members/" + author.id, "DELETE");
    await api(author, path + "?mode=editorial", "GET", undefined, 403);
});
function baseUrlFor(path) {
    return base + "/api" + path;
}
function writeRequest(user, body) {
    return {
        method: "POST",
        headers: {
            Cookie: user.cookie,
            Origin: base,
            "Content-Type": "application/json",
            "X-TM-Request": "tickets",
        },
        body: JSON.stringify(body),
    };
}

test("Portal draft export is explicit, idempotent, tenant-scoped and never publishes automatically", async () => {
    const owner = await account("Portal admin"),
        customer = await account("Customer"),
        member = await account("Member"),
        other = await account("Other tenant");
    const org = (await createOrg(owner, "Customer operations")).id;
    const s = (await createSpace(owner, "Help desk", org)).id;
    await invite(owner, org, member);
    await addToSpace(owner, s, member);
    const foreign = (await createSpace(other, "Other space")).id;
    const p = "/portal/spaces/" + s;
    await api(owner, p + "/admin/customers", "POST", { handle: customer.handle }, 201);
    let a = (
        await api(
            owner,
            basePath(s) + "/articles",
            "POST",
            fields({ title: "Customer-safe article", body: "Answer for customer after review" }),
            201,
        )
    ).data;
    const path = articlePath(s, a.id);
    await api(customer, basePath(s), "GET", undefined, 403);
    await api(other, articlePath(foreign, a.id), "GET", undefined, 404);
    a = await act(owner, path, a, "submit");
    a = await act(owner, path, a, "publish");
    await api(member, path + "/portal-draft", "POST", { version: 1, confirm: true }, 403);
    await api(owner, path + "/portal-draft", "POST", { version: 1, confirm: false }, 400);
    assert.equal((await api(customer, p + "/catalog")).data.articles.length, 0);
    const body = { version: 1, confirm: true };
    const first = (await api(owner, path + "/portal-draft", "POST", body)).data;
    const again = (await api(owner, path + "/portal-draft", "POST", body)).data;
    assert.equal(first.portalArticleId, again.portalArticleId);
    const draft = (await api(owner, p + "/admin")).data.articles.find(
        (x) => x.id === first.portalArticleId,
    );
    assert.equal(draft.published, false);
    assert.equal(draft.body, "Answer for customer after review");
    assert.equal((await api(customer, p + "/catalog")).data.articles.length, 0);
    a = await act(owner, path, a, "revise");
    a = (
        await api(owner, path, "PATCH", {
            ...fields({ title: "Internal-only updates", body: "New internal text" }),
            revision: a.revision,
        })
    ).data;
    a = await act(owner, path, a, "submit");
    a = await act(owner, path, a, "publish");
    await api(owner, path + "/portal-draft", "POST", { version: 1, confirm: true }, 409);
    const unchanged = (await api(owner, p + "/admin")).data.articles.find(
        (x) => x.id === first.portalArticleId,
    );
    assert.equal(unchanged.body, draft.body);
    assert.equal(unchanged.published, false);
    await api(owner, p + "/admin/articles/" + draft.id, "PUT", {
        title: draft.title,
        category: draft.category,
        body: "Reviewed customer answer",
        published: true,
        revision: draft.revision,
    });
    const catalog = (await api(customer, p + "/catalog")).data;
    assert.equal(catalog.articles.length, 1);
    assert.equal(catalog.articles[0].body, "Reviewed customer answer");
    await api(owner, "/workspaces/" + s + "/members/" + member.id, "DELETE");
    await api(owner, "/organizations/" + org + "/members/" + member.id, "DELETE");
    await api(member, path, "GET", undefined, 403);
});
