import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { app } from "../apps/backend/dist/App.js";
import {
    addDays,
    nextOccurrence,
    runRecurringBatch,
} from "../apps/backend/dist/modules/workflows/RecurringWorker.js";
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

test("templates, rules, recurring tasks, permissions and exactly-once schedule advancement", async () => {
    const owner = await account("Owner"),
        member = await account("Member"),
        viewer = await account("Viewer"),
        outsider = await account("Outsider");
    const { data: space } = await api(
        owner,
        "/workspaces",
        "POST",
        { name: "Workflows test" },
        201,
    );
    const { data: other } = await api(
        outsider,
        "/workspaces",
        "POST",
        { name: "Foreign Space" },
        201,
    );
    spaces.push(space.id, other.id);
    const w = "/workspaces/" + space.id,
        path = "/workflows/" + space.id;
    await api(owner, w + "/members", "POST", { handle: member.handle, role: "member" }, 201);
    await api(owner, w + "/members", "POST", { handle: viewer.handle, role: "viewer" }, 201);
    await api(outsider, path, "GET", undefined, 403);
    const { data: initial } = await api(owner, path),
        today = initial.today;
    const future = addDays(today, 7);
    const draft = {
        title: "Weekly QA",
        description: "Review test results",
        priority: "low",
        estimate: 1.5,
        tags: ["qa"],
        assignees: [member.id],
    };
    const templateBody = { name: "QA review", draft };
    const { data: template } = await api(owner, path + "/templates", "POST", templateBody, 201);
    await api(owner, path + "/templates", "POST", templateBody, 409);
    await api(member, path + "/templates", "POST", { name: "Unauthorized", draft }, 403);
    await api(viewer, path + "/templates/" + template.id, "DELETE", {}, 403);
    await api(
        owner,
        path + "/templates",
        "POST",
        { name: "Invalid", draft: { ...draft, assignees: [outsider.id] } },
        400,
    );
    assert.deepEqual((await api(member, path + "/templates")).data[0].draft, draft);
    assert.equal((await api(viewer, path + "/templates")).data[0].name, "QA review");
    assert.equal((await api(outsider, "/workflows/" + other.id + "/templates")).data.length, 0);
    await api(owner, path + "/templates/" + template.id, "PATCH", { name: "QA checklist", draft });
    assert.equal((await api(member, path)).data.templates[0].name, "QA checklist");

    const createRule = {
        name: "Escalate new tasks",
        trigger: "created",
        targetStatus: null,
        action: { kind: "priority", priority: "high" },
    };
    const { data: rule } = await api(owner, path + "/rules", "POST", createRule, 201);
    await api(member, path + "/rules", "POST", createRule, 403);
    await api(
        owner,
        path + "/rules",
        "POST",
        { ...createRule, name: "Invalid stage", trigger: "status_changed" },
        400,
    );
    await api(
        owner,
        path + "/rules",
        "POST",
        { ...createRule, name: "Invalid offset", action: { kind: "due", days: 366 } },
        400,
    );
    // Ensure deterministic creation order even on a very fast database.
    await pool.execute(
        "UPDATE workflow_rules SET created_at=DATE_SUB(NOW(3),INTERVAL 1 SECOND) WHERE id=?",
        [rule.id],
    );
    const { data: conflict } = await api(
        owner,
        path + "/rules",
        "POST",
        { ...createRule, name: "Lower priority", action: { kind: "priority", priority: "low" } },
        201,
    );
    const { data: deadlineRule } = await api(
        owner,
        path + "/rules",
        "POST",
        {
            name: "Review deadline",
            trigger: "status_changed",
            targetStatus: "in review",
            action: { kind: "due", days: 2 },
        },
        201,
    );
    assert.equal((await api(member, path)).data.rules.length, 0);
    const own = await api(member, "/tickets", "POST", { ...draft, workspaceId: space.id }, 201);
    assert.equal(own.priority, "high");
    assert.equal(own.estimate, 1.5);
    assert.deepEqual(own.tags, ["qa"]);
    let moved = (await api(member, "/tickets/" + own.id, "PATCH", { status: "in review" })).data;
    assert.equal(moved.endDate, addDays(today, 2));
    moved = (
        await api(member, "/tickets/" + own.id, "PATCH", {
            status: "in review",
            endDate: addDays(today, 9),
        })
    ).data;
    assert.equal(moved.endDate, addDays(today, 9)); // same-state submission does not run rules
    await api(member, "/tickets/" + own.id, "PATCH", { status: "open" });
    moved = (await api(member, "/tickets/" + own.id, "PATCH", { status: "in review" })).data;
    assert.equal(moved.endDate, addDays(today, 9)); // preserve custom due date
    const assignedOnly = await api(
        owner,
        "/tickets",
        "POST",
        { workspaceId: space.id, title: "Assignee only", assignees: [member.id] },
        201,
    );
    moved = (await api(member, "/tickets/" + assignedOnly.id, "PATCH", { status: "in review" }))
        .data;
    assert.equal(moved.endDate, null); // move permission does not imply edit permission
    const futureTicket = await api(
        owner,
        "/tickets",
        "POST",
        { workspaceId: space.id, title: "Future", startDate: future },
        201,
    );
    moved = (await api(owner, "/tickets/" + futureTicket.id, "PATCH", { status: "in review" }))
        .data;
    assert.equal(moved.endDate, addDays(future, 2));
    const foreign = await api(
        outsider,
        "/tickets",
        "POST",
        { workspaceId: other.id, title: "Foreign", priority: "low" },
        201,
    );
    assert.equal(foreign.priority, "low");
    await api(owner, path + "/rules/" + rule.id + "/state", "PATCH", { enabled: false });
    const unEscalated = await api(
        owner,
        "/tickets",
        "POST",
        { workspaceId: space.id, title: "After pause", priority: "normal" },
        201,
    );
    assert.equal(unEscalated.priority, "low"); // second rule now enabled as only match
    await api(owner, path + "/rules/" + conflict.id, "DELETE", {});
    const state = (await api(owner, path)).data;
    assert.equal(state.rules.find((r) => r.id === deadlineRule.id).runCount, 2);
    assert.equal(state.rules.find((r) => r.id === rule.id).enabled, false);
    const [[audit]] = await pool.execute(
        "SELECT COUNT(*) AS n FROM ticket_activity WHERE ticket_id=? AND action='automation'",
        [own.id],
    );
    assert.equal(Number(audit.n), 2);
    const thread = (await api(member, "/tickets/" + own.id + "/thread")).data;
    assert.deepEqual(thread.workflowActivities.map((a) => a.kind).sort(), ["due", "priority"]);
    assert.ok(thread.workflowActivities.every((a) => !("name" in a)));

    const recurringBody = {
        name: "Weekly QA",
        draft,
        cadence: "weekly",
        nextDate: future,
        dueDays: 3,
    };
    await api(viewer, path + "/recurring", "POST", recurringBody, 403);
    await api(
        member,
        path + "/recurring",
        "POST",
        { ...recurringBody, name: "Invalid date", nextDate: "2027-02-30" },
        400,
    );
    await api(
        member,
        path + "/recurring",
        "POST",
        { ...recurringBody, name: "Past", nextDate: addDays(today, -1) },
        400,
    );
    const { data: recur } = await api(member, path + "/recurring", "POST", recurringBody, 201);
    assert.equal((await api(owner, path)).data.recurring.length, 0);
    await api(owner, path + "/recurring/" + recur.id, "DELETE", {}, 404);
    // Template changes/deletion must not change existing schedule snapshots.
    await api(owner, path + "/templates/" + template.id, "DELETE", {});
    assert.deepEqual((await api(member, path)).data.recurring[0].draft, draft);
    await api(member, path + "/recurring/" + recur.id + "/state", "PATCH", { enabled: false });
    let r = (await api(member, path)).data.recurring[0];
    assert.equal(r.enabled, false);
    await api(
        member,
        path + "/recurring/" + recur.id + "/state",
        "PATCH",
        { enabled: true, revision: r.revision - 1 },
        409,
    );
    await api(member, path + "/recurring/" + recur.id + "/state", "PATCH", {
        enabled: true,
        revision: r.revision,
    });
    // Force a missed occurrence only for this test fixture.
    await pool.execute("UPDATE workflow_recurring SET next_date=?,anchor_day=? WHERE id=?", [
        addDays(today, -15),
        Number(today.slice(-2)),
        recur.id,
    ]);
    await Promise.all([runRecurringBatch(), runRecurringBatch(), runRecurringBatch()]);
    r = (await api(member, path)).data.recurring[0];
    assert.equal(r.runCount, 1);
    assert.equal(r.lastRunDate, today);
    assert.equal(r.nextDate, addDays(today, 6));
    const generated = (await api(member, "/tickets/" + r.lastTicketId)).data;
    assert.equal(generated.title, "Weekly QA");
    assert.equal(generated.startDate, today);
    assert.equal(generated.endDate, addDays(today, 3));
    assert.equal(generated.createdBy, member.id);
    assert.equal(generated.status, "open");
    assert.deepEqual(generated.assignees, [member.id]);
    await runRecurringBatch();
    assert.equal((await api(member, path)).data.recurring[0].runCount, 1);
    const [[row]] = await pool.execute(
        "SELECT COUNT(*) n FROM ticket_activity WHERE ticket_id=? AND action='recurring'",
        [generated.id],
    );
    assert.equal(Number(row.n), 1);
    assert.ok(
        (await api(member, "/tickets/" + generated.id + "/thread")).data.workflowActivities.some(
            (a) => a.kind === "recurring",
        ),
    );

    await api(
        member,
        path + "/recurring/" + recur.id,
        "PATCH",
        { ...recurringBody, revision: r.revision - 1 },
        409,
    );
    await api(
        member,
        path + "/recurring/" + recur.id,
        "PATCH",
        { ...recurringBody, revision: r.revision, nextDate: r.nextDate },
        200,
    );
    // A revoked writer cannot continue creating tickets in a Space.
    await api(owner, w + "/members/" + member.id, "PATCH", { role: "viewer" });
    await pool.execute("UPDATE workflow_recurring SET next_date=CURRENT_DATE WHERE id=?", [
        recur.id,
    ]);
    await runRecurringBatch();
    r = (await api(member, path)).data.recurring[0];
    assert.equal(r.enabled, false);
    assert.match(r.lastError, /permission/);
    assert.equal(r.runCount, 1);
    await api(
        member,
        path + "/recurring/" + recur.id + "/state",
        "PATCH",
        { enabled: true, revision: r.revision },
        403,
    );
    await api(member, path + "/recurring/" + recur.id, "DELETE", {});
    assert.equal((await api(member, path)).data.recurring.length, 0);
    await api(member, "/tickets/" + generated.id); // deleting config preserves generated tickets
});

test("calendar cadence clamps end of month without drifting", () => {
    assert.equal(nextOccurrence("2027-01-31", "2027-01-31", "monthly", 31), "2027-02-28");
    assert.equal(nextOccurrence("2027-02-28", "2027-02-28", "monthly", 31), "2027-03-31");
    assert.equal(nextOccurrence("2028-01-31", "2028-01-31", "monthly", 31), "2028-02-29");
    assert.equal(nextOccurrence("2027-01-31", "2027-03-01", "monthly", 31), "2027-03-31");
    assert.equal(nextOccurrence("2027-01-01", "2027-01-28", "weekly", 1), "2027-01-29");
    assert.equal(nextOccurrence("2027-01-01", "2027-01-28", "daily", 1), "2027-01-29");
    assert.equal(nextOccurrence("2027-03-31", "2027-03-01", "monthly", 31), "2027-03-31");
});
