import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { app } from "../apps/backend/dist/App.js";
import { runServiceFollowupBatch } from "../apps/backend/dist/modules/portal/ServiceFollowupWorker.js";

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
                        escalationUserId: owner.id,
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

test("Service routing balances concurrent intake, preserves replay and validates membership and revisions", async () => {
    const owner = await account("Owner"),
        a = await account("Reviewer A"),
        b = await account("Reviewer B"),
        customer = await account("Customer"),
        viewer = await account("Viewer"),
        admin = await account("Separate admin");
    const s = await space(owner, "Operations"),
        other = await space(owner, "Other space");
    await member(owner, s, a);
    await member(owner, s, b);
    await member(owner, s, viewer, "viewer");
    await member(owner, s, admin, "admin");
    await invite(owner, s, customer);
    const f = await form(owner, s, owner),
        foreign = await form(owner, other, owner);
    await publish(owner, s, f);
    const routing = portal(s) + "/admin/routing",
        report = portal(s) + "/admin/operations";
    const settings = (await api(owner, routing)).data;
    assert.equal(settings.forms[0].revision, 0);
    assert.ok(!settings.members.some((m) => m.id === viewer.id));
    await api(viewer, routing, "GET", undefined, 403);
    await api(customer, report, "GET", undefined, 403);
    await api(owner, report + "?days=1", "GET", undefined, 400);
    await api(owner, report + "?formId=" + foreign.id, "GET", undefined, 404);
    const rule = { mode: "balanced", candidateIds: [a.id, b.id], followupMinutes: 15, revision: 0 };
    await api(owner, routing + "/" + foreign.id, "PUT", rule, 404);
    await api(owner, routing + "/" + f.id, "PUT", { ...rule, candidateIds: [viewer.id] }, 400);
    await api(owner, routing + "/" + f.id, "PUT", { ...rule, candidateIds: [a.id, a.id] }, 400);
    await api(owner, routing + "/" + f.id, "PUT", rule);
    await api(owner, routing + "/" + f.id, "PUT", rule, 409);
    const submitInput = (title) => ({
        requestKey: randomUUID(),
        revision: f.revision,
        title,
        description: "",
        answers: {},
    });
    const inputs = Array.from({ length: 4 }, (_, i) => submitInput("Incoming " + i));
    const incoming = await Promise.all(inputs.map((input) => submit(customer, s, f, input)));
    const requestIds = incoming.map((x) => x.data.id);
    assert.equal(new Set(requestIds).size, 4);
    assert.equal((await submit(customer, s, f, inputs[0], 200)).data.id, requestIds[0]);
    const [rows] = await pool.execute(
        "SELECT r.id,r.reviewer_id,r.ticket_id FROM request_submissions r WHERE r.form_id=?",
        [f.id],
    );
    assert.equal(rows.filter((r) => r.reviewer_id === a.id).length, 2);
    assert.equal(rows.filter((r) => r.reviewer_id === b.id).length, 2);
    const [[snapshots]] = await pool.execute(
        "SELECT COUNT(*) n FROM service_followups sf JOIN request_submissions r ON r.id=sf.request_id WHERE r.form_id=?",
        [f.id],
    );
    assert.equal(Number(snapshots.n), 8);
    // Report access is the same as ticket access, not implicit manager access.
    const inaccessible = (await api(admin, report)).data;
    const [[visible]] = await pool.execute(
        "SELECT COUNT(*) n FROM request_submissions r WHERE r.form_id=? AND tm_can_view_ticket(r.ticket_id,?)=1",
        [f.id, admin.id],
    );
    assert.equal(inaccessible.intake, Number(visible.n));
    const data = (await api(owner, report + "?days=7&formId=" + f.id)).data;
    assert.equal(data.intake, 4);
    assert.equal(data.backlog, 4);
    assert.equal(data.routing.balanced, 4);
    assert.equal(data.daily.length, 7);
    assert.equal(
        data.daily.reduce((sum, d) => sum + d.intake, 0),
        4,
    );
    assert.equal(data.response.running, 4);
    assert.equal(data.cohortCsat, null);
    // Advance one request past both clocks without waiting in real time.
    const overdue = rows[0],
        resolved = rows[1];
    await pool.execute(
        `UPDATE request_governance SET response_due_ms=UNIX_TIMESTAMP(NOW(3))*1000-3600000,
        resolution_due_ms=UNIX_TIMESTAMP(NOW(3))*1000-1800000,response_warn_ms=UNIX_TIMESTAMP(NOW(3))*1000-4500000,
        resolution_warn_ms=UNIX_TIMESTAMP(NOW(3))*1000-2700000 WHERE request_id=?`,
        [overdue.id],
    );
    await pool.execute(
        "UPDATE service_followups SET due_ms=UNIX_TIMESTAMP(NOW(3))*1000-1000 WHERE request_id IN (?,?)",
        [overdue.id, resolved.id],
    );
    const reviewer = resolved.reviewer_id === a.id ? a : b;
    await api(reviewer, queue(s) + "/" + resolved.id, "PATCH", { reviewed: true });
    await api(reviewer, "/tickets/" + resolved.ticket_id, "PATCH", { status: "completed" });
    await api(customer, portal(s) + "/requests/" + resolved.id + "/rating", "POST", {
        rating: 5,
        feedback: "Helpful",
    });
    await Promise.all([runServiceFollowupBatch(), runServiceFollowupBatch()]);
    const [notifications] = await pool.execute(
        "SELECT dedupe_key FROM notifications WHERE ticket_id=? AND user_id=? AND dedupe_key LIKE 'service-followup-%'",
        [overdue.ticket_id, owner.id],
    );
    assert.equal(notifications.length, 2);
    const [processed] = await pool.execute(
        "SELECT state,COUNT(*) n FROM service_followups WHERE request_id IN (?,?) GROUP BY state",
        [overdue.id, resolved.id],
    );
    assert.equal(Number(processed.find((r) => r.state === "notified").n), 2);
    assert.equal(Number(processed.find((r) => r.state === "skipped").n), 2);
    const updated = (await api(owner, report)).data;
    assert.equal(updated.cohortResolved, 1);
    assert.equal(updated.cohortCsat, 5);
    assert.equal(updated.backlog, 3);
    assert.equal(updated.overdue, 1);
    assert.equal(updated.response.met, 1);
    assert.equal(updated.resolution.met, 1);
    assert.equal(updated.attention[0].id, overdue.id);
    assert.equal(updated.followups.notified, 2);
    assert.equal(updated.followups.skipped, 2);
    assert.equal(
        updated.daily.reduce((sum, d) => sum + d.ratings, 0),
        1,
    );
    // Membership changes do not modify old assignments. New requests fall back safely.
    await pool.execute(
        "UPDATE workspace_members SET role='viewer' WHERE workspace_id=? AND user_id IN (?,?)",
        [s, a.id, b.id],
    );
    const fallback = (await submit(customer, s, f, submitInput("Fallback"))).data;
    const [[assigned]] = await pool.execute(
        "SELECT r.reviewer_id,sr.reason FROM request_submissions r JOIN service_routing_results sr ON sr.request_id=r.id WHERE r.id=?",
        [fallback.id],
    );
    assert.equal(assigned.reviewer_id, owner.id);
    assert.equal(assigned.reason, "fallback");
    const final = (await api(owner, report + "?days=90")).data;
    assert.equal(final.routing.fallback, 1);
    assert.equal(final.intake, 5);
    assert.equal(final.daily.length, 90);
    // Old requests without operations metadata remain in reporting; no retroactive routing.
    await pool.execute("DELETE FROM service_routing_results WHERE request_id=?", [fallback.id]);
    assert.equal((await api(owner, report)).data.routing.legacy, 1);
    // Fixed routing and follow-up disabled for future requests only.
    await api(owner, routing + "/" + f.id, "PUT", {
        mode: "fixed",
        candidateIds: [],
        followupMinutes: null,
        revision: 1,
    });
    const fixed = (await submit(customer, s, f, submitInput("Fixed"))).data;
    const [[fixedRow]] = await pool.execute(
        "SELECT reason FROM service_routing_results WHERE request_id=?",
        [fixed.id],
    );
    assert.equal(fixedRow.reason, "fixed");
    const [[none]] = await pool.execute(
        "SELECT COUNT(*) n FROM service_followups WHERE request_id=?",
        [fixed.id],
    );
    assert.equal(Number(none.n), 0);
});
