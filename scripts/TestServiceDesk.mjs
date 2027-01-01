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
const portal = (s) => "/portal/spaces/" + s;
const forms = (s) => "/requests/spaces/" + s + "/forms";
const queue = (s) => "/requests/spaces/" + s + "/queue";
const member = (owner, s, u, role = "member") =>
    api(owner, "/workspaces/" + s + "/members", "POST", { handle: u.handle, role }, 201);
const invite = (owner, s, u) =>
    api(owner, portal(s) + "/admin/customers", "POST", { handle: u.handle }, 201);
const form = async (owner, s, reviewer, approver) =>
    (
        await api(
            owner,
            forms(s),
            "POST",
            {
                name: "Software access",
                description: "Request a license",
                reviewerId: reviewer.id,
                priority: "normal",
                enabled: true,
                fields: [],
                governance: {
                    approverIds: approver ? [approver.id] : [],
                    sla: {
                        responseMinutes: 60,
                        resolutionMinutes: 120,
                        warningMinutes: 15,
                        calendar: null,
                        escalationUserId: null,
                    },
                },
            },
            201,
        )
    ).data;
const publish = (owner, s, f, published = true) =>
    api(owner, portal(s) + "/admin/forms/" + f.id, "PATCH", { published });
const submit = (c, s, f, input, status = 201) =>
    api(c, portal(s) + "/services/" + f.id + "/submit", "POST", input, status);

test("Customer catalog and knowledge base are invitation-only, tenant-isolated and explicitly published", async () => {
    const owner = await account("Owner"),
        customer = await account("Customer"),
        stranger = await account("Stranger"),
        viewer = await account("Viewer");
    const s = await space(owner, "Service desk A"),
        other = await space(stranger, "Service desk B");
    await member(owner, s, viewer, "viewer");
    const f = await form(owner, s, owner),
        hidden = await form(owner, s, owner),
        otherForm = await form(stranger, other, stranger);
    await api(customer, portal(s) + "/catalog", "GET", undefined, 403);
    await api(viewer, portal(s) + "/admin", "GET", undefined, 403);
    await api(customer, portal(s) + "/admin/customers", "POST", { handle: customer.handle }, 403);
    await invite(owner, s, customer);
    assert.deepEqual(
        (await api(customer, "/portal/spaces")).data.map((x) => x.id),
        [s],
    );
    assert.deepEqual((await api(customer, "/workspaces")).data, []);
    assert.deepEqual((await api(customer, portal(s) + "/catalog")).data.services, []);
    await publish(owner, s, f);
    await publish(stranger, other, otherForm);
    await api(owner, portal(s) + "/admin/forms/" + otherForm.id, "PATCH", { published: true }, 404);
    const kb = portal(s) + "/admin/articles";
    await api(
        owner,
        kb,
        "POST",
        {
            title: "Public help",
            category: "Access",
            body: "Open the service catalog.",
            published: true,
        },
        201,
    );
    await api(
        owner,
        kb,
        "POST",
        { title: "Private draft", category: "Internal", body: "Never exposed", published: false },
        201,
    );
    const catalog = (await api(customer, portal(s) + "/catalog")).data;
    assert.deepEqual(
        catalog.services.map((x) => x.id),
        [f.id],
    );
    assert.deepEqual(Object.keys(catalog.services[0]).sort(), [
        "description",
        "fields",
        "id",
        "name",
        "revision",
    ]);
    assert.deepEqual(
        catalog.articles.map((x) => x.title),
        ["Public help"],
    );
    assert.ok(!JSON.stringify(catalog).includes("Never exposed"));
    await api(customer, portal(other) + "/catalog", "GET", undefined, 403);
    const input = {
        requestKey: randomUUID(),
        revision: f.revision,
        title: "Test",
        description: "",
        answers: {},
    };
    await submit(customer, s, hidden, input, 404);
    await submit(customer, s, otherForm, input, 404);
    const draft = (await api(owner, portal(s) + "/admin")).data.articles.find(
        (x) => x.title === "Private draft",
    );
    await api(
        owner,
        kb + "/" + draft.id,
        "PUT",
        {
            title: draft.title,
            category: draft.category,
            body: draft.body,
            published: true,
            revision: draft.revision,
        },
        200,
    );
    await api(
        owner,
        kb + "/" + draft.id,
        "PUT",
        {
            title: draft.title,
            category: draft.category,
            body: draft.body,
            published: false,
            revision: draft.revision,
        },
        409,
    );
    assert.equal((await api(customer, portal(s) + "/catalog")).data.articles.length, 2);
    await publish(owner, s, f, false);
    await submit(customer, s, f, input, 404);
    await api(owner, portal(s) + "/admin/customers/" + customer.id, "PATCH", { enabled: false });
    assert.deepEqual((await api(customer, "/portal/spaces")).data, []);
    const [audit] = await pool.execute(
        "SELECT action FROM workspace_audit_log WHERE workspace_id=? AND action LIKE 'portal_%'",
        [s],
    );
    assert.ok(audit.some((r) => r.action === "portal_customer_access"));
    assert.ok(audit.some((r) => r.action === "portal_form_publication"));
    assert.ok(audit.some((r) => r.action === "portal_article_created"));
    await api(customer, portal(s) + "/catalog", "GET", undefined, 403);
});

test("Portal ticket governance, customer isolation, public conversation, one-time CSAT and revocation", async () => {
    const owner = await account("Agent"),
        customer = await account("Customer A"),
        other = await account("Customer B"),
        approver = await account("Approver"),
        memberWithoutAccess = await account("Other staff");
    const s = await space(owner, "Service desk flow");
    await member(owner, s, approver);
    await member(owner, s, memberWithoutAccess);
    await invite(owner, s, customer);
    await invite(owner, s, other);
    const f = await form(owner, s, owner, approver);
    await publish(owner, s, f);
    const input = {
        requestKey: randomUUID(),
        revision: f.revision,
        title: "My license",
        description: "Original customer request",
        answers: {},
    };
    const created = (await submit(customer, s, f, input)).data;
    assert.deepEqual(Object.keys(created).sort(), ["id", "replayed"]);
    assert.equal((await submit(customer, s, f, input, 200)).data.id, created.id);
    await submit(customer, s, f, { ...input, title: "Different" }, 409);
    const custPath = portal(s) + "/requests/" + created.id;
    const agentPath = portal(s) + "/agent/" + created.id;
    const internal = (await api(owner, queue(s) + "/" + created.id)).data;
    const ticket = internal.ticketId;
    assert.equal(internal.portal, true);
    assert.equal(internal.governance.approvalState, "pending");
    assert.equal((await api(customer, custPath)).data.status, "Awaiting approval");
    assert.equal((await api(customer, portal(s) + "/requests")).data.items.length, 1);
    assert.equal((await api(other, portal(s) + "/requests")).data.items.length, 0);
    await api(other, custPath, "GET", undefined, 404);
    await api(other, custPath + "/replies", "POST", { body: "guess" }, 404);
    await api(customer, agentPath, "GET", undefined, 403);
    await api(customer, "/tickets/" + ticket, "GET", undefined, 404);
    await api(customer, queue(s) + "/" + created.id, "GET", undefined, 403);
    await api(memberWithoutAccess, agentPath, "GET", undefined, 404);
    await api(approver, agentPath + "/replies", "POST", { body: "view only" }, 403);
    await api(owner, "/tickets/" + ticket, "PATCH", { status: "in progress" }, 409);
    await api(customer, custPath + "/rating", "POST", { rating: 5 }, 409);
    await api(customer, custPath + "/replies", "POST", { body: "Customer reply" }, 201);
    await api(owner, agentPath + "/replies", "POST", { body: "Public support reply" }, 201);
    await api(
        owner,
        "/tickets/" + ticket + "/comments",
        "POST",
        { body: "INTERNAL_SECRET_TEST", parentId: null },
        201,
    );
    await api(owner, "/tickets/" + ticket, "PATCH", {
        title: "PRIVATE_INTERNAL_TITLE",
        description: "PRIVATE_INTERNAL_DESCRIPTION",
    });
    const detail = (await api(customer, custPath)).data;
    assert.equal(detail.title, input.title);
    assert.equal(detail.description, input.description);
    assert.deepEqual(detail.replies.map((r) => r.body).sort(), [
        "Customer reply",
        "Public support reply",
    ]);
    for (const secret of [
        "INTERNAL_SECRET_TEST",
        "PRIVATE_INTERNAL_TITLE",
        "PRIVATE_INTERNAL_DESCRIPTION",
        ticket,
        approver.id,
    ])
        assert.ok(!JSON.stringify(detail).includes(secret), secret);
    await api(owner, queue(s) + "/" + created.id, "PATCH", { reviewed: true });
    await api(approver, queue(s) + "/" + created.id + "/decision", "POST", {
        step: 0,
        decision: "approved",
        comment: "Internal approval reason",
    });
    await api(owner, "/tickets/" + ticket, "PATCH", { status: "completed" });
    assert.equal((await api(customer, custPath)).data.status, "Resolved");
    await api(customer, custPath + "/rating", "POST", { rating: 6 }, 400);
    const ratingResults = await Promise.all(
        [1, 2].map(() =>
            fetch(base + "/api" + custPath + "/rating", {
                method: "POST",
                headers: {
                    Cookie: customer.cookie,
                    Origin: base,
                    "Content-Type": "application/json",
                    "X-TM-Request": "tickets",
                },
                body: JSON.stringify({ rating: 5, feedback: "Helpful" }),
            }).then((r) => r.status),
        ),
    );
    assert.deepEqual(ratingResults.sort(), [200, 409]);
    const admin = (await api(owner, portal(s) + "/admin")).data;
    assert.equal(admin.stats.requests, 1);
    assert.equal(admin.stats.resolved, 1);
    assert.equal(admin.stats.averageRating, 5);
    assert.equal(admin.stats.resolutionMet, 1);
    await api(owner, portal(s) + "/admin/customers/" + customer.id, "PATCH", { enabled: false });
    await api(customer, custPath, "GET", undefined, 403);
    await api(customer, custPath + "/replies", "POST", { body: "revoked" }, 403);
    await submit(customer, s, f, input, 403);
    await api(owner, portal(s) + "/admin/customers/" + customer.id, "PATCH", { enabled: true });
    assert.equal((await api(customer, custPath)).data.rating, 5);
    await api(owner, "/tickets/" + ticket, "DELETE", undefined, 200);
    await api(customer, custPath, "GET", undefined, 404);
});
