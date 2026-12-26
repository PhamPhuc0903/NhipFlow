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
    return { id, cookie: "tm_session=" + token };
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

test("ticket detail dates, comments, status history, reply and visibility", async () => {
    const owner = await account("Owner"),
        member = await account("Assignee"),
        viewer = await account("Viewer"),
        outsider = await account("Outsider");
    const { data: space } = await api(
        owner,
        "/workspaces",
        "POST",
        { name: "Ticket detail integration" },
        201,
    );
    spaces.push(space.id);
    await pool.query("INSERT INTO workspace_members (workspace_id,user_id,role) VALUES ?", [
        [
            [space.id, member.id, "member"],
            [space.id, viewer.id, "viewer"],
        ],
    ]);
    const input = {
        workspaceId: space.id,
        title: "Ticket detail",
        assignees: [member.id, viewer.id],
        startDate: "2028-01-01",
        endDate: "2028-02-01",
    };
    const ticket = await api(owner, "/tickets", "POST", input, 201);
    const path = "/tickets/" + ticket.id;
    assert.equal(ticket.startDate, "2028-01-01");
    assert.equal(ticket.workspaceName, "Ticket detail integration");
    assert.equal(ticket.assigneeMembers.length, 2);
    assert.equal(ticket.canComment, true);
    assert.equal((await api(member, path)).data.canComment, true);
    assert.equal((await api(viewer, path)).data.canComment, false);
    await api(owner, path, "PATCH", { startDate: "2028-03-01" }, 400);
    const dates = (
        await api(owner, path, "PATCH", { startDate: "2028-01-15", endDate: "2028-02-15" })
    ).data;
    assert.equal(dates.startDate, "2028-01-15");
    assert.equal(dates.endDate, "2028-02-15");
    await api(member, path, "PATCH", { startDate: "2028-01-20" }, 403);
    await api(outsider, path + "/thread", "GET", undefined, 404);
    await api(outsider, path + "/comments", "POST", { body: "No" }, 404);
    await api(viewer, path + "/comments", "POST", { body: "No" }, 403);
    await api(owner, path + "/comments", "POST", { body: "   " }, 400);
    const { data: first } = await api(
        owner,
        path + "/comments",
        "POST",
        { body: "  Please review.  " },
        201,
    );
    assert.equal(first.body, "Please review.");
    assert.equal(first.authorName, "Owner");
    const { data: reply } = await api(
        member,
        path + "/comments",
        "POST",
        { body: "Reviewed.", parentId: first.id },
        201,
    );
    assert.equal(reply.parentId, first.id);
    // A reply cannot reference another ticket, even in the same workspace.
    const other = await api(
        owner,
        "/tickets",
        "POST",
        { workspaceId: space.id, title: "Other ticket" },
        201,
    );
    await api(
        owner,
        "/tickets/" + other.id + "/comments",
        "POST",
        { body: "Invalid reply", parentId: first.id },
        400,
    );
    await api(member, path, "PATCH", { status: "in progress" });
    await api(owner, path, "PATCH", { status: "completed" });
    const { data: thread } = await api(viewer, path + "/thread");
    assert.equal(thread.comments.length, 2);
    assert.deepEqual(
        thread.activities.map((a) => a.status),
        ["in progress", "completed"],
    );
    const [notices] = await pool.execute(
        "SELECT user_id FROM notifications WHERE ticket_id=? AND type='ticket_comment'",
        [ticket.id],
    );
    assert.ok(notices.some((n) => n.user_id === member.id));
    assert.ok(notices.some((n) => n.user_id === owner.id));
    const cleared = (await api(owner, path, "PATCH", { startDate: null, endDate: null })).data;
    assert.equal(cleared.startDate, null);
    assert.equal(cleared.endDate, null);
    await api(owner, path + "/comments", "POST", { body: "CSRF" }, 403, {
        Origin: "https://evil.invalid",
    });
});

test("schedule ranges include boundary days, legacy deadlines and permitted tickets only", async () => {
    const owner = await account("Schedule owner"),
        member = await account("Schedule member"),
        outsider = await account("Schedule outsider");
    const { data: space } = await api(
        owner,
        "/workspaces",
        "POST",
        { name: "Calendar integration" },
        201,
    );
    spaces.push(space.id);
    await pool.execute("INSERT INTO workspace_members (workspace_id,user_id,role) VALUES (?,?,?)", [
        space.id,
        member.id,
        "member",
    ]);

    const create = (title, dates) =>
        api(owner, "/tickets", "POST", { workspaceId: space.id, title, ...dates }, 201);
    const range = await create("Across months", {
        startDate: "2028-01-29",
        endDate: "2028-02-03",
        estimate: 1.5,
        assignees: [member.id],
    });
    const dueOnly = await create("Legacy deadline", { endDate: "2028-02-01" });
    const startOnly = await create("Start only", { startDate: "2028-02-01" });
    const single = await create("Same day", { startDate: "2028-02-01", endDate: "2028-02-01" });
    await create("Undated", {});
    await create("Outside range", { endDate: "2028-02-04" });
    const deleted = await create("Deleted", { endDate: "2028-02-01" });
    await api(owner, "/tickets/" + deleted.id, "DELETE");
    const query = "/schedule?from=2028-02-01&to=2028-02-01";
    const results = await api(owner, query);
    assert.deepEqual(
        new Set(results.map((item) => item.id)),
        new Set([range.id, dueOnly.id, startOnly.id, single.id]),
    );
    const interval = results.find((item) => item.id === range.id);
    assert.equal(interval.start, "2028-01-29");
    assert.equal(interval.end, "2028-02-04");
    assert.deepEqual(interval.extendedProps, {
        status: "open",
        priority: "normal",
        workspaceName: "Calendar integration",
        startDate: "2028-01-29",
        dueDate: "2028-02-03",
        estimate: 1.5,
    });
    for (const item of results.filter((item) => item.id !== range.id)) {
        assert.equal(item.start, "2028-02-01");
        assert.equal(item.end, "2028-02-02");
    }
    assert.deepEqual(
        (await api(member, query)).map((item) => item.id),
        [range.id],
    );
    assert.deepEqual(await api(outsider, query), []);
    assert.deepEqual(
        (await api(owner, "/schedule?from=2028-02-03&to=2028-02-03")).map((item) => item.id),
        [range.id],
    );
    await api(owner, "/schedule?from=2028-02-02&to=2028-02-01", "GET", undefined, 400);
    await api(owner, "/tickets/" + range.id, "PATCH", { startDate: null, endDate: null });
    assert.ok(!(await api(owner, query)).some((item) => item.id === range.id));
});
