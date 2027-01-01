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
const config = (user, id) => api(user, "/space-workflows/" + id).then((r) => r.data);
const publish = (user, id, workflow, status = 200) =>
    api(user, "/space-workflows/" + id, "PUT", workflow, status).then((r) => r.data);
const makeTicket = (user, id, patch = {}) =>
    api(user, "/tickets", "POST", { workspaceId: id, title: "Workflow QA", ...patch }, 201);
const change = (user, id, patch, status = 200) =>
    api(user, "/tickets/" + id, "PATCH", patch, status).then((r) => r.data);

test("Space status workflow isolates configuration, preserves legacy data and validates publishing", async () => {
    const owner = await account("Workflow owner"),
        member = await account("Workflow member"),
        outsider = await account("Other Space owner");
    const id = await space(owner, "Workflow QA"),
        other = await space(outsider, "Other QA");
    await api(
        owner,
        "/workspaces/" + id + "/members",
        "POST",
        { handle: member.handle, role: "member" },
        201,
    );
    const initial = await config(owner, id);
    assert.equal(initial.revision, 0);
    assert.equal(initial.stages.length, 5);
    await api(outsider, "/space-workflows/" + id, "GET", undefined, 403);
    await publish(member, id, initial, 403);
    await publish(outsider, id, initial, 403);
    // A pre-migration ticket has no explicit stage ID, but remains in its original category.
    const legacy = await makeTicket(owner, id, { status: "done" });
    await pool.execute("UPDATE tickets SET workflow_stage_id=NULL WHERE id=?", [legacy.id]);
    await publish(
        owner,
        id,
        { ...initial, stages: initial.stages.filter((s) => s.id !== "done") },
        409,
    );
    const duplicate = { ...initial, stages: initial.stages.map((s) => ({ ...s, label: "Same" })) };
    await publish(owner, id, duplicate, 400);
    await publish(owner, id, { ...initial, transitions: [] }, 400);
    const added = {
        ...initial.stages[1],
        id: randomUUID(),
        label: "Quality assurance",
        color: "#6644cc",
        wipLimit: 3,
    };
    const next = await publish(owner, id, {
        ...initial,
        stages: [...initial.stages.slice(0, 2), added, ...initial.stages.slice(2)],
    });
    assert.equal(next.revision, 1);
    assert.equal((await config(member, id)).stages[2].label, "Quality assurance");
    assert.equal((await config(outsider, other)).revision, 0);
    await publish(owner, id, initial, 409);
    const created = await makeTicket(owner, id, {
        stageId: added.id,
        startDate: "2028-03-01",
        endDate: "2028-03-02",
    });
    assert.equal(created.status, "in progress");
    assert.equal(created.stageId, added.id);
    assert.equal(created.workflowStage.label, "Quality assurance");
    const scheduled = (await api(owner, "/schedule?from=2028-03-01&to=2028-03-02")).find(
        (item) => item.id === created.id,
    );
    assert.equal(scheduled.extendedProps.workflowStage.label, "Quality assurance");
    assert.equal((await api(owner, "/tickets/" + legacy.id)).data.stageId, "done");
    await api(
        outsider,
        "/tickets",
        "POST",
        { workspaceId: other, title: "Cross Space stage", stageId: added.id },
        409,
    );
    await change(outsider, created.id, { stageId: "open" }, 404);
    await publish(
        owner,
        id,
        { ...next, stages: next.stages.filter((s) => s.id !== added.id) },
        409,
    );
    await api(owner, "/tickets/" + created.id, "DELETE");
    await publish(
        owner,
        id,
        { ...next, stages: next.stages.filter((s) => s.id !== added.id) },
        409,
    );
});

test("Directed transitions and entry requirements apply to explicit, legacy and bulk moves", async () => {
    const owner = await account("Workflow transition owner"),
        member = await account("Workflow assignee");
    const id = await space(owner, "Transition QA");
    await api(
        owner,
        "/workspaces/" + id + "/members",
        "POST",
        { handle: member.handle, role: "member" },
        201,
    );
    const initial = await config(owner, id);
    const qa = {
        ...initial.stages[1],
        id: randomUUID(),
        label: "QA",
        requireAssignee: true,
        requireChecklist: true,
    };
    const stages = [initial.stages[0], initial.stages[1], qa, initial.stages[4]];
    const transitions = [
        { from: "open", to: "in_progress" },
        { from: "in_progress", to: qa.id },
        { from: qa.id, to: "completed" },
        { from: "completed", to: "open" },
    ];
    await publish(owner, id, { ...initial, stages, transitions });
    await api(
        owner,
        "/tickets",
        "POST",
        { workspaceId: id, title: "Cannot start completed", status: "completed" },
        409,
    );
    const t = await makeTicket(owner, id, { assignees: [member.id] });
    await change(owner, t.id, { stageId: "completed" }, 409);
    await change(owner, t.id, { status: "completed" }, 409);
    await change(owner, t.id, { status: "in review" }, 409);
    await api(
        owner,
        "/tickets",
        "POST",
        { workspaceId: id, title: "Cannot start in QA", stageId: qa.id, assignees: [member.id] },
        409,
    );
    const bulk = (
        await api(owner, "/tickets/bulk", "POST", { ids: [t.id], patch: { stageId: "completed" } })
    ).data;
    assert.equal(bulk.failed.length, 1);
    await change(member, t.id, { stageId: "in_progress" });
    assert.equal((await api(owner, "/tickets/" + t.id)).data.status, "in progress");
    await change(member, t.id, { stageId: qa.id }, 409);
    const checklist = (
        await api(
            owner,
            "/agile/tickets/" + t.id + "/checklist",
            "POST",
            { title: "Review acceptance criteria" },
            201,
        )
    ).data;
    await change(member, t.id, { stageId: qa.id }, 409);
    await api(
        owner,
        "/agile/tickets/" + t.id + "/checklist/" + checklist.checklist[0].id,
        "PATCH",
        { done: true },
    );
    const moved = await change(member, t.id, { stageId: qa.id });
    assert.equal(moved.status, "in progress");
    assert.equal(moved.workflowStage.label, "QA");
    const history = (await api(owner, "/history/" + t.id)).data;
    assert.ok(
        history.entries.some((e) =>
            e.fields.some((f) => f.name === "Workflow stage" && f.to === "QA"),
        ),
    );
    await change(owner, t.id, { status: "completed" });
    await change(owner, t.id, { stageId: "open" });
    const unassigned = await makeTicket(owner, id);
    await change(owner, unassigned.id, { stageId: "in_progress" });
    await change(owner, unassigned.id, { stageId: qa.id }, 409);
    const [rows] = await pool.execute("SELECT status,workflow_stage_id FROM tickets WHERE id=?", [
        t.id,
    ]);
    assert.equal(rows[0].status, "open");
    assert.equal(rows[0].workflow_stage_id, "open");
});

test("Publishing is optimistic and simultaneous updates cannot erase a used stage", async () => {
    const owner = await account("Workflow concurrency owner"),
        id = await space(owner, "Concurrency QA");
    const initial = await config(owner, id);
    const custom = { ...initial.stages[0], id: randomUUID(), label: "Intake" };
    const published = await publish(owner, id, { ...initial, stages: [custom, ...initial.stages] });
    const ticket = await makeTicket(owner, id, { stageId: "open" });
    const next = { ...published, stages: published.stages.filter((s) => s.id !== custom.id) };
    const raw = (path, method, body) =>
        fetch(base + "/api" + path, {
            method,
            headers: {
                Cookie: owner.cookie,
                Origin: base,
                "Content-Type": "application/json",
                "X-TM-Request": "tickets",
            },
            body: JSON.stringify(body),
        });
    const [a, b] = await Promise.all([
        raw("/space-workflows/" + id, "PUT", next),
        raw("/tickets/" + ticket.id, "PATCH", { stageId: custom.id }),
    ]);
    assert.ok([200, 409].includes(a.status));
    assert.ok([200, 409].includes(b.status));
    assert.notEqual(a.status, b.status);
    const current = (await api(owner, "/tickets/" + ticket.id)).data,
        workflow = await config(owner, id);
    assert.ok(workflow.stages.some((s) => s.id === current.stageId));
});

test("Scoped API and verified GitHub deliveries respect custom workflow gates", async () => {
    const owner = await account("Workflow integration owner"),
        id = await space(owner, "Workflow integration QA");
    const initial = await config(owner, id);
    const ready = { ...initial.stages[0], id: randomUUID(), label: "Ready" };
    const stages = [initial.stages[0], ready, initial.stages[1], initial.stages[4]];
    await publish(owner, id, {
        ...initial,
        stages,
        transitions: [
            { from: "open", to: ready.id },
            { from: ready.id, to: "in_progress" },
            { from: "in_progress", to: "completed" },
        ],
    });
    const prefix = "/integrations/spaces/" + id;
    const { data: token } = await api(
        owner,
        prefix + "/tokens",
        "POST",
        { name: "Workflow writer", scope: "write", days: 7 },
        201,
    );
    const auth = { Authorization: "Bearer " + token.secret },
        v = "/v1/spaces/" + id + "/tickets";
    const { data: ticket } = await api(
        owner,
        v,
        "POST",
        { title: "GitHub workflow gate" },
        201,
        auth,
    );
    await api(owner, v + "/" + ticket.id, "PATCH", { status: "in progress" }, 409, auth);
    const { data: repo } = await api(
        owner,
        prefix + "/github",
        "POST",
        { repo: "example/workflow-qa", autoStatus: true },
        201,
    );
    const link = "/integrations/tickets/" + ticket.id;
    await api(owner, link + "/repos/" + repo.id, "PUT");
    const push = {
        repository: { full_name: "example/workflow-qa" },
        ref: "refs/heads/feature/TM-" + ticket.id,
        commits: [{ id: "a".repeat(40), message: "Implement feature" }],
    };
    async function deliver() {
        const raw = JSON.stringify(push);
        const result = await fetch(base + "/api/hooks/github/" + repo.id, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-GitHub-Event": "push",
                "X-GitHub-Delivery": randomUUID(),
                "X-Hub-Signature-256":
                    "sha256=" + createHmac("sha256", repo.secret).update(raw).digest("hex"),
            },
            body: raw,
        });
        const body = await result.json();
        assert.equal(result.status, 200, JSON.stringify(body));
        return body.data;
    }
    const denied = await deliver();
    assert.equal(denied.matched, 1);
    assert.equal(denied.moved, 0);
    assert.equal(
        (await api(owner, v + "/" + ticket.id, "GET", undefined, 200, auth)).data.stageId,
        "open",
    );
    assert.equal(
        (await api(owner, v + "/" + ticket.id, "PATCH", { stageId: ready.id }, 200, auth)).data
            .stageId,
        ready.id,
    );
    const allowed = await deliver();
    assert.equal(allowed.moved, 1);
    assert.equal(
        (await api(owner, v + "/" + ticket.id, "GET", undefined, 200, auth)).data.stageId,
        "in_progress",
    );
});
