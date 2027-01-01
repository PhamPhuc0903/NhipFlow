import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { app } from "../apps/backend/dist/App.js";

import pool from "../lib/database.js";
import { runRequestSlaBatch } from "../apps/backend/dist/modules/requests/RequestSlaWorker.js";
import {
    addBusinessMinutes,
    clockState,
    parseGovernance,
} from "../apps/backend/dist/modules/requests/RequestGovernancePolicy.js";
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
const decision = (u, s, id, step, choice = "approved", comment = "", status = 200) =>
    api(u, queue(s) + "/" + id + "/decision", "POST", { decision: choice, comment, step }, status);
const detail = async (u, s, id) => (await api(u, queue(s) + "/" + id)).data;
const move = (u, ticket, status, expected = 200) =>
    api(u, "/tickets/" + ticket, "PATCH", { status }, expected);
const createForm = async (u, s, reviewer, governance, expected = 201) =>
    (
        await api(
            u,
            forms(s),
            "POST",
            {
                name: "Access request",
                description: "",
                reviewerId: reviewer.id,
                priority: "normal",
                enabled: true,
                fields: [],
                governance,
            },
            expected,
        )
    ).data;
const send = async (u, s, f, expected = 201) =>
    (
        await api(
            u,
            forms(s) + "/" + f.id + "/submit",
            "POST",
            {
                requestKey: randomUUID(),
                revision: f.revision,
                title: "Request access",
                description: "Need test access",
                answers: {},
            },
            expected,
        )
    ).data;

test("Business hours, offset, holidays, leap days and exact SLA boundary", () => {
    const c = {
        offsetMinutes: 420,
        weekdays: [1, 2, 3, 4, 5],
        startMinute: 540,
        endMinute: 1020,
        holidays: ["2027-01-04"],
    };
    const start = Date.parse("2027-01-01T09:00:00Z"); // Fri 16:00 local
    assert.equal(
        new Date(addBusinessMinutes(start, 120, c)).toISOString(),
        "2027-01-05T03:00:00.000Z",
    );
    assert.equal(
        new Date(addBusinessMinutes(Date.parse("2027-01-02T01:00:00Z"), 60, c)).toISOString(),
        "2027-01-05T03:00:00.000Z",
    );
    assert.equal(addBusinessMinutes(start, 120, null), start + 7200000);
    assert.equal(clockState(100, 90, 100, false, 120), "met");
    assert.equal(clockState(100, 90, 101, false, 120), "missed");
    assert.equal(clockState(100, 90, null, false, 99), "at risk");
    assert.equal(clockState(100, 90, null, false, 101), "breached");
    assert.equal(clockState(100, 90, null, true, 101), "cancelled");
    assert.throws(() =>
        parseGovernance({
            approverIds: [],
            sla: {
                responseMinutes: 60,
                resolutionMinutes: 120,
                warningMinutes: 10,
                escalationUserId: null,
                calendar: { ...c, holidays: ["2027-02-29"] },
            },
        }),
    );
});

test("Sequential approvals, private permissions, immutable SLA snapshot and ticket gate", async () => {
    const owner = await account("Governance owner"),
        requester = await account("Requester"),
        first = await account("First approver"),
        second = await account("Second approver"),
        reviewer = await account("Reviewer"),
        outsider = await account("Unrelated"),
        viewer = await account("Viewer");
    const s = await space(owner, "Approval QA");
    for (const u of [requester, first, second, reviewer, outsider]) await member(owner, s, u);
    await member(owner, s, viewer, "viewer");
    const policy = {
        approverIds: [first.id, second.id],
        sla: {
            responseMinutes: 60,
            resolutionMinutes: 120,
            warningMinutes: 15,
            calendar: null,
            escalationUserId: null,
        },
    };
    await createForm(owner, s, reviewer, { ...policy, approverIds: [first.id, first.id] }, 400);
    await createForm(owner, s, reviewer, { ...policy, approverIds: [viewer.id] }, 409);
    await createForm(
        owner,
        s,
        reviewer,
        { ...policy, sla: { ...policy.sla, warningMinutes: 60 } },
        400,
    );
    const f = await createForm(owner, s, reviewer, policy);
    await send(first, s, f, 409); // no self-approval
    const a = await send(requester, s, f);
    const initial = await detail(requester, s, a.id);
    assert.equal(initial.governance.approvalState, "pending");
    assert.equal(initial.governance.steps.length, 2);
    assert.equal(initial.governance.response.state, "running");
    assert.equal((await api(first, "/tickets/" + a.ticketId)).data.canEdit, false);
    assert.equal((await api(first, "/tickets/" + a.ticketId)).data.requestId, a.id);
    assert.equal((await api(first, queue(s) + "?scope=approvals")).data.total, 1);
    assert.equal((await api(second, queue(s) + "?scope=approvals")).data.total, 0);
    assert.equal((await api(owner, queue(s))).data.total, 0);
    await api(outsider, queue(s) + "/" + a.id, "GET", undefined, 404);
    await decision(second, s, a.id, 1, "approved", "", 403);
    await decision(requester, s, a.id, 0, "approved", "", 403);
    await decision(reviewer, s, a.id, 0, "approved", "", 403);
    await move(reviewer, a.ticketId, "in progress", 409);
    await move(requester, a.ticketId, "completed", 409);
    const bulk = (
        await api(reviewer, "/tickets/bulk", "POST", {
            ids: [a.ticketId],
            patch: { status: "completed" },
        })
    ).data;
    assert.equal(bulk.failed.length, 1);
    assert.match(bulk.failed[0].message, /approval/i);
    const { data: token } = await api(
        reviewer,
        "/integrations/spaces/" + s + "/tokens",
        "POST",
        { name: "Approval gate", scope: "write", days: 7 },
        201,
    );
    const auth = { Authorization: "Bearer " + token.secret };
    await api(
        reviewer,
        "/v1/spaces/" + s + "/tickets/" + a.ticketId,
        "PATCH",
        { status: "completed" },
        409,
        auth,
    );

    await api(owner, forms(s) + "/" + f.id, "PUT", {
        ...f,
        governance: { approverIds: [], sla: null },
        revision: f.revision,
    });
    assert.equal((await detail(requester, s, a.id)).governance.steps.length, 2);
    const reviewed = (await api(reviewer, queue(s) + "/" + a.id, "PATCH", { reviewed: true })).data;
    assert.equal(reviewed.governance.response.state, "met");
    await api(reviewer, queue(s) + "/" + a.id, "PATCH", { reviewed: false });
    assert.equal(
        (await detail(reviewer, s, a.id)).governance.response.finishedAt,
        reviewed.governance.response.finishedAt,
    );
    const step1 = (await decision(first, s, a.id, 0)).data;
    assert.equal(step1.governance.approvalState, "pending");
    await decision(first, s, a.id, 0, "approved", "", 403);
    await move(reviewer, a.ticketId, "completed", 409);
    assert.equal((await api(second, queue(s) + "?scope=approvals")).data.total, 1);
    const step2 = (await decision(second, s, a.id, 1, "approved", "OK")).data;
    assert.equal(step2.governance.approvalState, "approved");
    await move(reviewer, a.ticketId, "in progress");
    await move(reviewer, a.ticketId, "completed");
    const complete = await detail(requester, s, a.id);
    assert.equal(complete.governance.resolution.state, "met");
    await move(reviewer, a.ticketId, "open");
    assert.equal(
        (await detail(requester, s, a.id)).governance.resolution.finishedAt,
        complete.governance.resolution.finishedAt,
    );
    assert.equal((await api(requester, queue(s))).data.governanceStats.met, 1);
});

test("Approval reassignment, rejection, warning and breach escalation are scoped and idempotent", async () => {
    const owner = await account("Intake manager"),
        requester = await account("Service requester"),
        approver = await account("Original approver"),
        substitute = await account("New approver"),
        escalator = await account("Escalation contact"),
        unrelated = await account("Other member");
    const s = await space(owner, "Escalation QA");
    for (const u of [requester, approver, substitute, escalator, unrelated])
        await member(owner, s, u);
    const policy = {
        approverIds: [approver.id],
        sla: {
            responseMinutes: 60,
            resolutionMinutes: 120,
            warningMinutes: 15,
            calendar: null,
            escalationUserId: escalator.id,
        },
    };
    const f = await createForm(owner, s, owner, policy);
    const a = await send(requester, s, f);
    const path = queue(s) + "/" + a.id + "/reassign-approval";
    await api(
        requester,
        path,
        "POST",
        { userId: substitute.id, currentApproverId: approver.id },
        403,
    );
    await api(owner, path, "POST", { userId: substitute.id, currentApproverId: approver.id }, 404);
    await api(
        requester,
        "/resources/tickets/" + a.ticketId + "/shares",
        "POST",
        { userId: substitute.id, permission: "view" },
        201,
    );
    await api(owner, path, "POST", { userId: substitute.id, currentApproverId: approver.id });
    await decision(approver, s, a.id, 0, "approved", "", 403);
    await decision(substitute, s, a.id, 0, "rejected", "", 400);
    const rejected = (await decision(substitute, s, a.id, 0, "rejected", "Needs justification"))
        .data;
    assert.equal(rejected.governance.approvalState, "rejected");
    assert.equal(rejected.governance.resolution.state, "cancelled");
    await move(owner, a.ticketId, "completed", 409);
    const b = await send(requester, s, f);
    // Deterministically advance test deadlines (no real wait; test-only writes).
    const now = Date.now();
    await pool.execute(
        "UPDATE request_governance SET response_warn_ms=?,response_due_ms=? WHERE request_id=?",
        [now - 2000, now + 600000, b.id],
    );
    await runRequestSlaBatch();
    await runRequestSlaBatch();
    async function notifications(key, user) {
        const [[r]] = await pool.execute(
            "SELECT COUNT(*) n FROM notifications WHERE ticket_id=? AND dedupe_key=? AND user_id=?",
            [b.ticketId, key, user.id],
        );
        return Number(r.n);
    }
    assert.equal(await notifications("sla-response-warning", owner), 1);
    assert.equal(await notifications("sla-response-warning", approver), 1);
    assert.equal(await notifications("sla-response-warning", escalator), 0);
    await pool.execute(
        "UPDATE request_governance SET response_due_ms=?,resolution_warn_ms=?,resolution_due_ms=? WHERE request_id=?",
        [now - 1000, now - 2000, now - 1000, b.id],
    );
    await Promise.all([runRequestSlaBatch(), runRequestSlaBatch()]);
    assert.equal(await notifications("sla-response-breach", escalator), 1);
    assert.equal(await notifications("sla-resolution-breach", owner), 1);
    assert.equal(await notifications("sla-response-breach", unrelated), 0);
    assert.equal((await detail(requester, s, b.id)).governance.response.state, "breached");
    await api(owner, queue(s) + "/" + b.id, "PATCH", { reviewed: true });
    assert.equal((await detail(owner, s, b.id)).governance.response.state, "missed");
    await decision(approver, s, b.id, 0);
    await move(owner, b.ticketId, "completed");
    assert.equal((await detail(owner, s, b.id)).governance.resolution.state, "missed");
    assert.equal((await api(owner, queue(s))).data.governanceStats.missed, 1);
    await api(owner, "/workspaces/" + s + "/members/" + approver.id, "DELETE", {});
    await send(requester, s, f, 409);
});
