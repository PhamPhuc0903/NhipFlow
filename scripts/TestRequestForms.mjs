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
const forms = (s) => "/requests/spaces/" + s + "/forms";
const queue = (s) => "/requests/spaces/" + s + "/queue";
const member = (owner, s, user, role = "member") =>
    api(owner, "/workspaces/" + s + "/members", "POST", { handle: user.handle, role }, 201);
test("Form lifecycle, validation, idempotent ticket creation and private triage", async () => {
    const owner = await account("Intake admin"),
        reviewer = await account("Intake reviewer"),
        requester = await account("Requester"),
        member2 = await account("Unrelated member"),
        viewer = await account("Viewer"),
        outsider = await account("Outsider");
    const s = await space(owner, "Request forms QA"),
        other = await space(outsider, "Other Space QA");
    for (const u of [reviewer, requester, member2]) await member(owner, s, u);
    await member(owner, s, viewer, "viewer");
    const q1 = randomUUID(),
        q2 = randomUUID();
    const input = {
        name: "IT request",
        description: "Report a problem",
        reviewerId: reviewer.id,
        priority: "high",
        enabled: false,
        fields: [
            {
                id: q1,
                label: "System",
                kind: "select",
                required: true,
                options: ["Laptop", "Network"],
            },
            { id: q2, label: "Details", kind: "textarea", required: false, options: [] },
        ],
    };
    await api(outsider, forms(s), "GET", undefined, 403);
    await api(requester, forms(s), "POST", input, 403);
    await api(owner, forms(s), "POST", { ...input, reviewerId: outsider.id }, 409);
    await api(owner, forms(s), "POST", { ...input, reviewerId: viewer.id }, 409);
    await api(
        owner,
        forms(s),
        "POST",
        { ...input, fields: [input.fields[0], input.fields[0]] },
        400,
    );
    const { data: f } = await api(owner, forms(s), "POST", input, 201);
    assert.equal(f.enabled, false);
    assert.deepEqual((await api(requester, forms(s))).data, []);
    assert.equal((await api(owner, forms(s))).data.length, 1);
    const endpoint = forms(s) + "/" + f.id + "/submit";
    const body = {
        requestKey: randomUUID(),
        revision: f.revision,
        title: "Network unavailable",
        description: "Cannot sign in",
        answers: { [q1]: "Network", [q2]: "Desk 7" },
    };
    await api(requester, endpoint, "POST", body, 409);
    const published = (
        await api(owner, forms(s) + "/" + f.id, "PUT", {
            ...input,
            enabled: true,
            revision: f.revision,
        })
    ).data;
    assert.equal(published.revision, 2);
    await api(
        owner,
        forms(s) + "/" + f.id,
        "PUT",
        { ...input, enabled: true, revision: f.revision },
        409,
    );
    assert.equal((await api(requester, forms(s))).data[0].id, f.id);
    await api(viewer, endpoint, "POST", { ...body, revision: 2 }, 403);
    await api(outsider, endpoint, "POST", { ...body, revision: 2 }, 403);
    await api(
        outsider,
        forms(other) + "/" + f.id + "/submit",
        "POST",
        { ...body, revision: 2 },
        404,
    );
    await api(requester, endpoint, "POST", body, 409);
    await api(requester, endpoint, "POST", { ...body, revision: 2, answers: {} }, 400);
    await api(
        requester,
        endpoint,
        "POST",
        { ...body, revision: 2, answers: { [q1]: "Fake" } },
        400,
    );
    await api(
        requester,
        endpoint,
        "POST",
        { ...body, revision: 2, answers: { [q1]: "Network", [randomUUID()]: "Injected" } },
        400,
    );
    // Open stage requires assignment. Form routing must go through the same gate as tickets.
    const { data: workflow } = await api(owner, "/space-workflows/" + s);
    await api(owner, "/space-workflows/" + s, "PUT", {
        ...workflow,
        stages: workflow.stages.map((st) =>
            st.category === "open" ? { ...st, requireAssignee: true } : st,
        ),
    });
    body.revision = 2;
    const send = () =>
        fetch(base + "/api" + endpoint, {
            method: "POST",
            headers: {
                Cookie: requester.cookie,
                Origin: base,
                "Content-Type": "application/json",
                "X-TM-Request": "tickets",
            },
            body: JSON.stringify(body),
        });
    const results = await Promise.all([send(), send()]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 201]);
    const [a, b] = await Promise.all(results.map((r) => r.json().then((x) => x.data)));
    assert.equal(a.ticketId, b.ticketId);
    assert.equal(a.id, b.id);
    await api(requester, endpoint, "POST", { ...body, title: "Changed body" }, 409);
    const { data: ticket } = await api(reviewer, "/tickets/" + a.ticketId);
    assert.equal(ticket.canEdit, true);
    assert.equal(ticket.priority, "high");
    assert.equal(ticket.status, "open");
    assert.ok(ticket.assignees.includes(reviewer.id));
    assert.match(ticket.description, /System:\nNetwork/);
    await api(owner, "/tickets/" + a.ticketId, "GET", undefined, 404);
    await api(member2, "/tickets/" + a.ticketId, "GET", undefined, 404);
    assert.equal((await api(member2, queue(s))).data.total, 0);
    assert.equal((await api(owner, queue(s))).data.total, 0);
    assert.equal(
        (await api(requester, queue(s) + "?scope=mine&state=new&q=Network")).data.total,
        1,
    );
    const mine = (await api(requester, queue(s) + "/" + a.id)).data;
    assert.equal(mine.canReview, false);
    assert.equal(mine.answers[0].label, "System");
    assert.equal(mine.answers[0].value, "Network");
    await api(requester, queue(s) + "/" + a.id, "PATCH", { reviewed: true }, 403);
    await api(member2, queue(s) + "/" + a.id, "GET", undefined, 404);
    await api(member2, queue(s) + "/" + a.id, "PATCH", { reviewed: true }, 404);
    await api(outsider, queue(s), "GET", undefined, 403);
    await api(reviewer, queue(s) + "/" + a.id, "PATCH", { reviewed: true });
    assert.equal((await api(reviewer, queue(s) + "?scope=assigned&state=reviewed")).data.total, 1);
    assert.ok((await api(requester, queue(s) + "/" + a.id)).data.reviewedAt);
    await api(reviewer, "/tickets/" + a.ticketId, "PATCH", { title: "Working on network" });
    assert.equal((await api(requester, queue(s) + "/" + a.id)).data.title, "Working on network");
    await api(reviewer, queue(s) + "/" + a.id, "PATCH", { reviewed: false });
    assert.equal((await api(reviewer, queue(s) + "?state=new")).data.total, 1);
    // Close and edit the form without reinterpreting historic answers, retry safely even after closure.
    await api(owner, forms(s) + "/" + f.id, "PUT", {
        ...input,
        name: "Updated form",
        revision: 2,
        enabled: false,
        fields: [],
    });
    assert.deepEqual((await api(requester, forms(s))).data, []);
    const saved = (await api(requester, queue(s) + "/" + a.id)).data;
    assert.equal(saved.formName, "IT request");
    assert.equal(saved.submittedTitle, body.title);
    assert.equal(saved.answers.length, 2);
    assert.equal((await api(requester, endpoint, "POST", body)).data.ticketId, a.ticketId);
    await api(requester, endpoint, "POST", { ...body, requestKey: randomUUID(), revision: 3 }, 409);
    // Removing share while retaining assignment prevents review. The ticket is still visible.
    await api(requester, "/resources/tickets/" + a.ticketId + "/shares", "DELETE", {});
    await api(reviewer, queue(s) + "/" + a.id, "PATCH", { reviewed: true }, 403);
    // Soft deleted ticket must not leak through request endpoints.
    await api(requester, "/tickets/" + a.ticketId, "DELETE", {});
    assert.equal((await api(requester, queue(s))).data.total, 0);
    await api(requester, queue(s) + "/" + a.id, "GET", undefined, 404);
    await api(requester, endpoint, "POST", body, 404);
});
test("Reviewer membership is checked again and a failed submission creates no ticket", async () => {
    const owner = await account("Second admin"),
        reviewer = await account("Departed reviewer"),
        requester = await account("Second requester");
    const s = await space(owner, "Second forms QA");
    await member(owner, s, reviewer);
    await member(owner, s, requester);
    const data = {
        name: "Facilities",
        description: "",
        reviewerId: reviewer.id,
        priority: "normal",
        enabled: true,
        fields: [],
    };
    const { data: f } = await api(owner, forms(s), "POST", data, 201);
    await api(owner, "/workspaces/" + s + "/members/" + reviewer.id, "DELETE", {});
    const body = {
        requestKey: randomUUID(),
        revision: f.revision,
        title: "Maintenance",
        description: "",
        answers: {},
    };
    await api(requester, forms(s) + "/" + f.id + "/submit", "POST", body, 409);
    const [[row]] = await pool.execute("SELECT COUNT(*) n FROM tickets WHERE workspace_id=?", [s]);
    assert.equal(Number(row.n), 0);
    const updated = (
        await api(owner, forms(s) + "/" + f.id, "PUT", {
            ...data,
            reviewerId: owner.id,
            revision: f.revision,
        })
    ).data;
    const result = (
        await api(
            requester,
            forms(s) + "/" + f.id + "/submit",
            "POST",
            { ...body, revision: updated.revision },
            201,
        )
    ).data;
    assert.equal((await api(owner, queue(s) + "/" + result.id)).data.canReview, true);
});
