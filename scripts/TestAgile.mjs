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

test("Agile planning, execution, access control, dependency cycles and frozen history", async () => {
    const owner = await account("Agile Owner"),
        member = await account("Agile Member"),
        viewer = await account("Agile Viewer"),
        outsider = await account("Agile Outsider");
    const { data: space } = await api(owner, "/workspaces", "POST", { name: "Agile test" }, 201);
    const { data: otherSpace } = await api(
        owner,
        "/workspaces",
        "POST",
        { name: "Other space" },
        201,
    );
    spaces.push(space.id, otherSpace.id);
    const w = "/workspaces/" + space.id;
    await api(owner, w + "/members", "POST", { handle: member.handle, role: "member" }, 201);
    await api(owner, w + "/members", "POST", { handle: viewer.handle, role: "viewer" }, 201);
    const a = await api(
        owner,
        "/tickets",
        "POST",
        { workspaceId: space.id, title: "Delivery", assignees: [member.id], estimate: 2 },
        201,
    );
    const b = await api(
        owner,
        "/tickets",
        "POST",
        { workspaceId: space.id, title: "Precondition", estimate: 1 },
        201,
    );
    const foreign = await api(
        owner,
        "/tickets",
        "POST",
        { workspaceId: otherSpace.id, title: "Foreign" },
        201,
    );
    const p = "/agile/spaces/" + space.id;
    const details = "/agile/tickets/" + a.id;
    const input = {
        name: "Sprint 1",
        goal: "Ship",
        startDate: "2027-01-01",
        endDate: "2027-01-14",
    };
    await api(outsider, p, "GET", undefined, 403);
    await api(member, p + "/sprints", "POST", input, 403);
    await api(owner, p + "/sprints", "POST", { ...input, endDate: "2026-01-01" }, 400);
    const { data: first } = await api(owner, p + "/sprints", "POST", input, 201);
    const s1 = first.sprints[0].id;
    const { data: second } = await api(
        owner,
        p + "/sprints",
        "POST",
        { ...input, name: "Sprint 2" },
        201,
    );
    const s2 = second.sprints.find((s) => s.id !== s1).id;
    const move = p + "/tickets/" + a.id + "/sprint";
    await api(owner, move, "PUT", { sprintId: s1 });
    await api(owner, p + "/tickets/" + b.id + "/sprint", "PUT", { sprintId: s1 });
    await api(owner, p + "/tickets/" + foreign.id + "/sprint", "PUT", { sprintId: s1 }, 404);
    await api(viewer, move, "PUT", { sprintId: s2 }, 403);
    assert.equal((await api(viewer, p)).data.tickets.length, 0);
    await api(owner, p + "/sprints/" + s1, "PATCH", { action: "start" });
    await api(owner, p + "/sprints/" + s2, "PATCH", { action: "start" }, 409);
    await api(owner, p + "/sprints/" + s1, "DELETE", {}, 409);
    await api(viewer, details, "GET", undefined, 404);
    const { data: checked } = await api(
        owner,
        details + "/checklist",
        "POST",
        { title: "Review tests" },
        201,
    );
    const item = checked.checklist[0].id;
    await api(member, details + "/checklist", "POST", { title: "No" }, 403);
    await api(member, details + "/checklist/" + item, "PATCH", { done: true });
    await api(owner, details + "/checklist/" + item, "PATCH", { title: "Review CI" });
    assert.equal((await api(owner, "/tickets/" + a.id)).data.checklistDone, 1);
    const { data: logged } = await api(
        member,
        details + "/worklogs",
        "POST",
        { date: "2025-01-01", minutes: 45, note: "Tests" },
        201,
    );
    const log = logged.worklogs[0].id;
    await api(owner, details + "/worklogs/" + log, "DELETE", {}, 404);
    await api(member, details + "/worklogs", "POST", { date: "2099-01-01", minutes: 45 }, 400);
    await api(member, details + "/worklogs", "POST", { date: "2025-01-01", minutes: 0 }, 400);
    assert.equal((await api(owner, "/tickets/" + a.id)).data.loggedMinutes, 45);
    await api(member, details + "/worklogs/" + log, "DELETE");
    await api(owner, details + "/dependencies", "POST", { blockerId: foreign.id }, 400);
    await api(owner, details + "/dependencies", "POST", { blockerId: a.id }, 400);
    await api(owner, details + "/dependencies", "POST", { blockerId: b.id }, 201);
    assert.equal((await api(owner, "/tickets/" + a.id)).data.blocked, true);
    await api(owner, "/agile/tickets/" + b.id + "/dependencies", "POST", { blockerId: a.id }, 409);
    await api(owner, "/tickets/" + b.id, "PATCH", { status: "completed" });
    assert.equal((await api(owner, "/tickets/" + a.id)).data.blocked, false);
    const { data: closed } = await api(owner, p + "/sprints/" + s1, "PATCH", {
        action: "complete",
    });
    assert.equal(closed.tickets.find((t) => t.id === a.id).sprintId, null);
    assert.equal(closed.memberships.find((m) => m.ticketId === a.id).finalCompleted, false);
    assert.equal(closed.memberships.find((m) => m.ticketId === b.id).finalCompleted, true);
    await api(owner, "/tickets/" + b.id, "PATCH", { status: "open" });
    assert.equal(
        (await api(owner, p)).data.memberships.find((m) => m.ticketId === b.id).finalCompleted,
        true,
    );
    await api(owner, move, "PUT", { sprintId: s1 }, 409);
    await api(owner, move, "PUT", { sprintId: s2 });
    await api(owner, p + "/sprints/" + s2, "PATCH", { action: "start" });
    await api(owner, details + "/dependencies/" + b.id, "DELETE");
    await api(owner, details + "/checklist/" + item, "DELETE");
    assert.equal((await api(owner, details)).data.checklist.length, 0);
});
