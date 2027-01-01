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
const route = (s) => "/incidents/spaces/" + s;
const member = (owner, s, u, role = "member") =>
    api(owner, "/workspaces/" + s + "/members", "POST", { handle: u.handle, role }, 201);
const fields = (owner, overrides = {}) => ({
    title: "Service outage",
    summary: "Customers cannot access the service",
    severity: "P1",
    ownerId: owner.id,
    rootCause: "",
    workaround: "",
    ...overrides,
});
const create = async (user, s, kind, input) =>
    (await api(user, route(s), "POST", { kind, ...input }, 201)).data;
const view = async (user, s, id) => (await api(user, route(s) + "/" + id)).data;
const stage = async (user, s, record, status, note = "Investigation update", http = 200) =>
    (
        await api(
            user,
            route(s) + "/" + record.id + "/status",
            "POST",
            { revision: record.revision, status, note },
            http,
        )
    ).data;

test("Incident and problem lifecycle, ownership, revision protection, problem links and post-mortem publishing", async () => {
    const owner = await account("Space owner"),
        agent = await account("Incident commander"),
        observer = await account("Observer"),
        viewer = await account("Viewer"),
        outsider = await account("Portal customer");
    const s = await space(owner, "Service recovery"),
        other = await space(owner, "Unrelated Space");
    await member(owner, s, agent);
    await member(owner, s, observer);
    await member(owner, s, viewer, "viewer");
    await api(
        owner,
        "/portal/spaces/" + s + "/admin/customers",
        "POST",
        { handle: outsider.handle },
        201,
    );
    await api(outsider, route(s), "GET", undefined, 403);
    await api(viewer, route(s), "POST", { kind: "incident", ...fields(viewer) }, 403);
    await api(agent, route(s), "POST", { kind: "incident", ...fields(owner) }, 403);
    await api(owner, route(s), "POST", { kind: "incident", ...fields(viewer) }, 400);
    let inc = await create(owner, s, "incident", fields(agent));
    assert.equal(inc.status, "investigating");
    assert.equal(inc.revision, 1);
    assert.equal(inc.events[0].kind, "created");
    assert.equal((await view(viewer, s, inc.id)).canWrite, false);
    await api(
        observer,
        route(s) + "/" + inc.id + "/notes",
        "POST",
        { body: "Not authorized" },
        403,
    );
    await api(outsider, route(s) + "/" + inc.id, "GET", undefined, 403);
    await api(owner, route(other) + "/" + inc.id, "GET", undefined, 404);
    await api(
        agent,
        route(s) + "/" + inc.id,
        "PATCH",
        { ...fields(owner), revision: inc.revision },
        403,
    );
    inc = (
        await api(agent, route(s) + "/" + inc.id, "PATCH", {
            ...fields(agent, { severity: "P2" }),
            revision: inc.revision,
        })
    ).data;
    assert.equal(inc.revision, 2);
    assert.equal(inc.severity, "P2");
    await api(agent, route(s) + "/" + inc.id, "PATCH", { ...fields(agent), revision: 1 }, 409);
    await api(
        agent,
        route(s) + "/" + inc.id + "/status",
        "POST",
        { revision: inc.revision, status: "known_error", note: "Wrong status" },
        400,
    );
    await api(
        agent,
        route(s) + "/" + inc.id + "/status",
        "POST",
        { revision: inc.revision, status: "identified", note: " " },
        400,
    );
    // Concurrent edits cannot silently overwrite an update.
    const concurrent = await Promise.all(
        [3, 4].map((i) =>
            fetch(base + "/api" + route(s) + "/" + inc.id, {
                method: "PATCH",
                headers: {
                    Cookie: agent.cookie,
                    Origin: base,
                    "Content-Type": "application/json",
                    "X-TM-Request": "tickets",
                },
                body: JSON.stringify({
                    ...fields(agent, { severity: "P2", summary: "Update " + i }),
                    revision: inc.revision,
                }),
            }),
        ),
    );
    assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 409]);
    inc = await view(agent, s, inc.id);
    let problem = await create(
        owner,
        s,
        "problem",
        fields(owner, { title: "Connection pool exhaustion", severity: "P2" }),
    );
    const foreign = await create(
        owner,
        other,
        "problem",
        fields(owner, { title: "Other tenant problem" }),
    );
    await api(
        owner,
        route(s) + "/" + inc.id + "/problem",
        "PUT",
        { problemId: foreign.id, revision: inc.revision },
        404,
    );
    await api(
        owner,
        route(s) + "/" + inc.id + "/problem",
        "PUT",
        { problemId: inc.id, revision: inc.revision },
        404,
    );
    inc = (
        await api(agent, route(s) + "/" + inc.id + "/problem", "PUT", {
            problemId: problem.id,
            revision: inc.revision,
        })
    ).data;
    assert.equal(inc.problem.id, problem.id);
    assert.deepEqual(
        (await view(viewer, s, problem.id)).relatedIncidents.map((x) => x.id),
        [inc.id],
    );
    await api(
        owner,
        route(s) + "/" + problem.id + "/problem",
        "PUT",
        { problemId: problem.id, revision: problem.revision },
        400,
    );
    await stage(owner, s, problem, "resolved", "Skipping investigation", 409);
    problem = await stage(owner, s, problem, "investigating");
    await stage(owner, s, problem, "known_error", "RCA absent", 409);
    problem = (
        await api(owner, route(s) + "/" + problem.id, "PATCH", {
            ...fields(owner, {
                title: problem.title,
                rootCause: "Unclosed connections",
                workaround: "Restart the affected pool",
                severity: "P2",
            }),
            revision: problem.revision,
        })
    ).data;
    problem = await stage(owner, s, problem, "known_error");
    await api(
        owner,
        route(s) + "/" + problem.id,
        "PATCH",
        { ...fields(owner, { title: problem.title }), revision: problem.revision },
        409,
    );
    problem = await stage(owner, s, problem, "resolved", "Pool leak patched");
    assert.ok(problem.resolvedAt);
    const post = {
        impact: "Customer login unavailable",
        rootCause: "Unclosed connections",
        resolution: "Restore service and patch leak",
        lessons: "Alert on pool saturation",
        prevention: "Add load tests and connection metrics",
    };
    await api(
        agent,
        route(s) + "/" + inc.id + "/postmortem",
        "PUT",
        { revision: inc.revision, postmortem: post, publish: true },
        409,
    );
    inc = (
        await api(agent, route(s) + "/" + inc.id + "/postmortem", "PUT", {
            revision: inc.revision,
            postmortem: post,
            publish: false,
        })
    ).data;
    assert.equal(inc.postmortem.rootCause, post.rootCause);
    inc = await stage(agent, s, inc, "identified");
    inc = await stage(agent, s, inc, "monitoring", "Service restored");
    inc = await stage(agent, s, inc, "resolved", "Stable after monitoring");
    assert.ok(inc.resolvedAt);
    await api(
        agent,
        route(s) + "/" + inc.id + "/postmortem",
        "PUT",
        { revision: inc.revision, postmortem: { ...post, prevention: "" }, publish: true },
        400,
    );
    inc = (
        await api(agent, route(s) + "/" + inc.id + "/postmortem", "PUT", {
            revision: inc.revision,
            postmortem: post,
            publish: true,
        })
    ).data;
    assert.ok(inc.publishedAt);
    assert.equal((await view(viewer, s, inc.id)).postmortem.impact, post.impact);
    await api(
        agent,
        route(s) + "/" + inc.id + "/postmortem",
        "PUT",
        { revision: inc.revision, postmortem: post, publish: false },
        409,
    );
    const report = (
        await api(owner, route(s) + "?kind=incident&status=resolved&severity=P2&q=Service")
    ).data;
    assert.equal(report.total, 1);
    assert.equal(report.summary.active, 0);
    assert.equal(report.summary.resolved, 1);
    assert.equal((await api(owner, route(s) + "?kind=problem")).data.summary.resolved, 1);
    inc = await stage(agent, s, inc, "investigating", "Incident recurred");
    assert.equal(inc.publishedAt, null);
    assert.equal(inc.resolvedAt, null);
    assert.equal(inc.postmortem.impact, post.impact);
    assert.ok(inc.events.some((e) => e.body.includes("returned to draft")));
    inc = (
        await api(
            agent,
            route(s) + "/" + inc.id + "/notes",
            "POST",
            { body: "Recovery verification ongoing" },
            201,
        )
    ).data;
    assert.equal(inc.events[0].body, "Recovery verification ongoing");
    await api(owner, route(s) + "/" + inc.id + "/problem", "PUT", {
        problemId: null,
        revision: inc.revision,
    });
    assert.equal((await view(owner, s, problem.id)).relatedIncidents.length, 0);
    const [[audit]] = await pool.execute(
        "SELECT COUNT(*) n FROM workspace_audit_log WHERE workspace_id=? AND action='incident_case_status'",
        [s],
    );
    assert.ok(Number(audit.n) >= 5);
    // A revoked commander cannot mutate even though still listed on historical records.
    await pool.execute(
        "UPDATE workspace_members SET role='viewer' WHERE workspace_id=? AND user_id=?",
        [s, agent.id],
    );
    await api(agent, route(s) + "/" + inc.id + "/notes", "POST", { body: "Denied" }, 403);
    inc = await view(owner, s, inc.id);
    inc = (
        await api(owner, route(s) + "/" + inc.id, "PATCH", {
            ...fields(owner),
            revision: inc.revision,
        })
    ).data;
    assert.equal(inc.ownerId, owner.id);
});

test("Ticket linking respects existing ACL, follow-up requests are idempotent and notes are paginated", async () => {
    const owner = await account("Owner"),
        agent = await account("Responder"),
        other = await account("Other member"),
        viewer = await account("Viewer");
    const s = await space(owner, "Linked work"),
        foreign = await space(owner, "Other");
    await member(owner, s, agent);
    await member(owner, s, other);
    await member(owner, s, viewer, "viewer");
    const incident = await create(owner, s, "incident", fields(agent));
    const path = route(s) + "/" + incident.id;
    const privateTicket = await api(
        agent,
        "/tickets",
        "POST",
        { workspaceId: s, title: "Private investigation", assignees: [agent.id] },
        201,
    );
    const foreignTicket = await api(
        owner,
        "/tickets",
        "POST",
        { workspaceId: foreign, title: "Foreign ticket" },
        201,
    );
    const secret = privateTicket.id;
    assert.ok(secret);
    await api(owner, path + "/tickets/" + foreignTicket.id, "PUT", { relation: "related" }, 404);
    await api(other, path + "/tickets/" + secret, "PUT", { relation: "related" }, 403);
    await api(agent, path + "/tickets/" + secret, "PUT", { relation: "related" });
    const own = await view(agent, s, incident.id);
    assert.equal(own.tickets[0].id, secret);
    const hidden = await view(other, s, incident.id);
    assert.equal(hidden.tickets.length, 0);
    assert.ok(!JSON.stringify(hidden).includes("Private investigation"));
    assert.equal((await api(other, route(s) + "/options/tickets?q=Private")).data.length, 0);
    // A Space owner cannot bypass a private ticket ACL just because the record is visible.
    const [[access]] = await pool.execute("SELECT tm_can_view_ticket(?,?) allowed", [
        secret,
        owner.id,
    ]);
    if (!access.allowed) await api(owner, path + "/tickets/" + secret, "DELETE", undefined, 404);
    const input = {
        requestKey: randomUUID(),
        title: "Add prevention check",
        description: "Implement health monitoring",
        assigneeId: agent.id,
        priority: "high",
    };
    const a = await Promise.all([
        api(agent, path + "/followups", "POST", input, 201),
        api(agent, path + "/followups", "POST", input, 201),
    ]);
    assert.equal(a[0].data.ticketId, a[1].data.ticketId);
    assert.deepEqual(a.map((v) => v.data.replayed).sort(), [false, true]);
    await api(agent, path + "/followups", "POST", { ...input, title: "Different" }, 409);
    await api(
        agent,
        path + "/followups",
        "POST",
        { ...input, requestKey: randomUUID(), assigneeId: viewer.id },
        400,
    );
    const ticketId = a[0].data.ticketId;
    const linked = await view(agent, s, incident.id);
    assert.ok(linked.tickets.some((t) => t.id === ticketId && t.relation === "follow_up"));
    const ticket = (await api(agent, "/tickets/" + ticketId)).data;
    assert.equal(ticket.status, "open");
    assert.equal(ticket.priority, "high");
    await api(agent, path + "/tickets/" + ticketId, "DELETE");
    assert.equal((await api(agent, "/tickets/" + ticketId)).data.id, ticketId);
    await api(agent, "/tickets/" + secret, "DELETE");
    assert.equal((await view(agent, s, incident.id)).tickets.length, 0);
    const history = Array.from({ length: 52 }, (_, i) => [
        incident.id,
        agent.id,
        "note",
        "Update " + i,
    ]);
    await pool.query("INSERT INTO incident_case_events(case_id,actor_id,kind,body) VALUES ?", [
        history,
    ]);
    const latest = await view(agent, s, incident.id);
    assert.equal(latest.events.length, 50);
    assert.equal(latest.eventsMore, true);
    const older = (await api(viewer, path + "/events?page=2")).data;
    assert.ok(older.items.length >= 3);
    assert.equal(older.hasMore, false);
    assert.ok(older.items.some((e) => e.kind === "created"));
});
