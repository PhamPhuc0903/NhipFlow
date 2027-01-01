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
const route = (s) => "/inventory/spaces/" + s;
const member = (owner, s, u, role = "member") =>
    api(owner, "/workspaces/" + s + "/members", "POST", { handle: u.handle, role }, 201);
const fields = (owner, overrides = {}) => ({
    kind: "asset",
    code: "ASSET-" + randomBytes(4).toString("hex"),
    name: "Database host",
    category: "hardware",
    description: "Internal inventory record",
    ownerId: owner.id,
    criticality: "critical",
    location: "Rack A",
    vendor: "Example",
    model: "Server",
    serial: "REF-123",
    warrantyUntil: "2026-01-01",
    maintenanceDue: "2026-01-01",
    ...overrides,
});
const create = async (owner, s, f) => (await api(owner, route(s), "POST", f, 201)).data;
const view = async (owner, s, id) => (await api(owner, route(s) + "/" + id)).data;
const status = async (owner, s, r, state, http = 200) =>
    (
        await api(
            owner,
            route(s) + "/" + r.id + "/status",
            "POST",
            { revision: r.revision, status: state, note: "Lifecycle review" },
            http,
        )
    ).data;
const dep = async (owner, s, r, t, verb = "PUT", http = 200) =>
    (await api(owner, route(s) + "/" + r.id + "/dependencies/" + t.id, verb, {}, http)).data;
test("Asset lifecycle, due dates, unique codes, ownership, tenancy, revision and maintenance audit", async () => {
    const owner = await account("Admin"),
        custodian = await account("Custodian"),
        viewer = await account("Viewer"),
        outsider = await account("Customer"),
        otherMember = await account("Other member");
    const s = await space(owner, "Asset management"),
        foreign = await space(owner, "Foreign inventory");
    await member(owner, s, custodian);
    await member(owner, s, viewer, "viewer");
    await member(owner, s, otherMember);
    await api(
        owner,
        "/portal/spaces/" + s + "/admin/customers",
        "POST",
        { handle: outsider.handle },
        201,
    );
    const f = fields(custodian, { code: "DB-001" });
    await api(outsider, route(s), "GET", undefined, 403);
    await api(viewer, route(s), "POST", f, 403);
    await api(custodian, route(s), "POST", f, 403);
    await api(owner, route(s), "POST", { ...f, ownerId: viewer.id }, 400);
    await api(owner, route(s), "POST", { ...f, warrantyUntil: "2026-02-30" }, 400);
    await api(owner, route(s), "POST", { ...f, category: "application" }, 400);
    let r = await create(owner, s, f);
    assert.equal(r.code, "DB-001");
    assert.equal(r.status, "planned");
    assert.equal(r.maintenanceDue, "2026-01-01");
    await api(owner, route(s), "POST", { ...f, code: "db-001" }, 409);
    await api(owner, route(foreign) + "/" + r.id, "GET", undefined, 404);
    assert.equal((await view(viewer, s, r.id)).canWrite, false);
    await api(otherMember, route(s) + "/" + r.id, "PATCH", { ...f, revision: 1 }, 403);
    await api(
        custodian,
        route(s) + "/" + r.id,
        "PATCH",
        { ...f, ownerId: owner.id, revision: 1 },
        403,
    );
    r = (
        await api(custodian, route(s) + "/" + r.id, "PATCH", {
            ...f,
            name: "Database host 2",
            revision: r.revision,
        })
    ).data;
    assert.equal(r.revision, 2);
    await api(custodian, route(s) + "/" + r.id, "PATCH", { ...f, revision: 1 }, 409);
    await status(owner, s, r, "maintenance", 409);
    r = await status(custodian, s, r, "active");
    await status(custodian, s, r, "retired", 403);
    const list = (
        await api(viewer, route(s) + "?kind=asset&q=DB-001&status=active&criticality=critical")
    ).data;
    assert.equal(list.total, 1);
    assert.equal(list.metrics.active, 1);
    assert.equal(list.metrics.maintenanceDue, 1);
    assert.equal(list.metrics.warrantyExpiring, 1);
    r = await status(custodian, s, r, "maintenance");
    r = (
        await api(custodian, route(s) + "/" + r.id + "/maintenance", "POST", {
            revision: r.revision,
            note: "Patched and verified",
            nextDue: "2035-03-01",
        })
    ).data;
    assert.equal(r.maintenanceDue, "2035-03-01");
    assert.equal(r.events[0].kind, "maintenance");
    assert.ok(r.events[0].body.includes("Patched and verified"));
    assert.equal((await api(viewer, route(s) + "?kind=asset")).data.metrics.maintenanceDue, 0);
    r = await status(custodian, s, r, "active");
    r = await status(owner, s, r, "retired");
    await api(owner, route(s) + "/" + r.id, "PATCH", { ...f, revision: r.revision }, 409);
    await status(custodian, s, r, "planned", 409);
    r = await status(owner, s, r, "planned");
    assert.equal(r.status, "planned");
    await pool.execute(
        "UPDATE workspace_members SET role='viewer' WHERE workspace_id=? AND user_id=?",
        [s, custodian.id],
    );
    await api(custodian, route(s) + "/" + r.id, "PATCH", { ...f, revision: r.revision }, 403);
    const [[audit]] = await pool.execute(
        "SELECT COUNT(*) n FROM workspace_audit_log WHERE workspace_id=? AND action LIKE 'inventory_%'",
        [s],
    );
    assert.ok(Number(audit.n) >= 7);
    const history = Array.from({ length: 52 }, (_, i) => [
        r.id,
        owner.id,
        "maintenance",
        "Maintenance " + i,
    ]);
    await pool.query("INSERT INTO inventory_events(item_id,actor_id,kind,body) VALUES ?", [
        history,
    ]);
    const latest = await view(viewer, s, r.id);
    assert.equal(latest.events.length, 50);
    assert.equal(latest.eventsMore, true);
    assert.ok(
        (await api(viewer, route(s) + "/" + r.id + "/events?page=2")).data.items.some(
            (e) => e.kind === "created",
        ),
    );
});
test("Directional dependencies and transitive impact, concurrent cycle detection and cross-Space prevention", async () => {
    const owner = await account("Catalog owner"),
        s = await space(owner, "Dependency catalog"),
        foreign = await space(owner, "Other catalog");
    const asset = await create(owner, s, fields(owner, { code: "DB" }));
    const svc = (code, name) =>
        fields(owner, { kind: "service", category: "application", code, name });
    const app = await create(owner, s, svc("APP", "Application")),
        portal = await create(owner, s, svc("PORTAL", "Portal"));
    const other = await create(owner, foreign, svc("FOREIGN", "Foreign"));
    assert.equal(app.vendor, "");
    assert.equal(app.warrantyUntil, null);
    await dep(owner, s, app, other, "PUT", 404);
    await dep(owner, s, app, app, "PUT", 400);
    await dep(owner, s, app, asset);
    await dep(owner, s, portal, app);
    const result = await view(owner, s, asset.id);
    assert.deepEqual(
        result.dependedOnBy.map((r) => r.id),
        [app.id],
    );
    assert.deepEqual(new Set(result.impact.map((r) => r.id)), new Set([app.id, portal.id]));
    assert.equal(result.impactTotal, 2);
    await dep(owner, s, asset, portal, "PUT", 409);
    await dep(owner, s, portal, app);
    assert.equal((await view(owner, s, portal.id)).dependsOn.length, 1);
    const a = await create(owner, s, svc("A", "A")),
        b = await create(owner, s, svc("B", "B"));
    const outcomes = await Promise.all(
        [
            [a, b],
            [b, a],
        ].map(([from, to]) =>
            fetch(base + "/api" + route(s) + "/" + from.id + "/dependencies/" + to.id, {
                method: "PUT",
                headers: {
                    Cookie: owner.cookie,
                    Origin: base,
                    "Content-Type": "application/json",
                    "X-TM-Request": "tickets",
                },
                body: "{}",
            }),
        ),
    );
    assert.deepEqual(outcomes.map((r) => r.status).sort(), [200, 409]);
    await dep(owner, s, portal, app, "DELETE");
    assert.equal((await view(owner, s, asset.id)).impactTotal, 1);
    const retired = await status(owner, s, asset, "retired");
    assert.equal(retired.dependedOnBy[0].id, app.id);
    await dep(owner, s, portal, retired, "PUT", 409);
});
test("Ticket links honor ACL, incidents and problems link bidirectionally, unlink does not delete work", async () => {
    const owner = await account("Owner"),
        custodian = await account("Custodian"),
        observer = await account("Observer"),
        viewer = await account("Viewer"),
        s = await space(owner, "Linked inventory"),
        foreign = await space(owner, "Other Space");
    await member(owner, s, custodian);
    await member(owner, s, observer);
    await member(owner, s, viewer, "viewer");
    const r = await create(owner, s, fields(custodian));
    const p = route(s) + "/" + r.id;
    const secret = await api(
        custodian,
        "/tickets",
        "POST",
        { workspaceId: s, title: "Private maintenance investigation", assignees: [custodian.id] },
        201,
    );
    const other = await api(
        owner,
        "/tickets",
        "POST",
        { workspaceId: foreign, title: "Other ticket" },
        201,
    );
    const createCase = async (space, kind) =>
        (
            await api(
                owner,
                "/incidents/spaces/" + space,
                "POST",
                {
                    kind,
                    title: kind + " record",
                    summary: "Test",
                    severity: "P2",
                    ownerId: owner.id,
                    rootCause: "",
                    workaround: "",
                },
                201,
            )
        ).data;
    const inc = await createCase(s, "incident"),
        problem = await createCase(s, "problem"),
        foreignProblem = await createCase(foreign, "problem");
    await api(custodian, p + "/links/ticket/" + other.id, "PUT", {}, 404);
    await api(observer, p + "/links/ticket/" + secret.id, "PUT", {}, 403);
    await api(custodian, p + "/links/ticket/" + secret.id, "PUT", {});
    await api(custodian, p + "/links/case/" + foreignProblem.id, "PUT", {}, 404);
    await api(custodian, p + "/links/case/" + inc.id, "PUT", {});
    await api(custodian, p + "/links/case/" + problem.id, "PUT", {});
    const own = await view(custodian, s, r.id);
    assert.equal(own.links.length, 3);
    const hidden = await view(observer, s, r.id);
    assert.equal(hidden.links.length, 2);
    assert.ok(!JSON.stringify(hidden).includes(secret.id));
    assert.ok(!JSON.stringify(hidden).includes("Private maintenance investigation"));
    assert.equal((await api(observer, route(s) + "/options/tickets?q=Private")).data.length, 0);
    await api(
        observer,
        route(s) + "?kind=asset&relatedType=ticket&relatedId=" + secret.id,
        "GET",
        undefined,
        404,
    );
    assert.equal(
        (await api(custodian, route(s) + "?kind=asset&relatedType=ticket&relatedId=" + secret.id))
            .data.total,
        1,
    );
    assert.equal(
        (await api(viewer, route(s) + "?kind=asset&relatedType=case&relatedId=" + inc.id)).data
            .total,
        1,
    );
    await api(custodian, p + "/links/case/" + inc.id, "DELETE");
    assert.equal((await api(owner, "/incidents/spaces/" + s + "/" + inc.id)).data.id, inc.id);
    await api(custodian, p + "/links/ticket/" + secret.id, "DELETE");
    assert.equal((await api(custodian, "/tickets/" + secret.id)).data.id, secret.id);
    assert.equal((await view(owner, s, r.id)).links.length, 1);
});
