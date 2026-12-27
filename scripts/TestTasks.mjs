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
test("task board workspace, ticket mutations, permissions and notifications", async () => {
    const owner = await account("Owner"),
        member = await account("Assignee"),
        outsider = await account("Outsider"),
        viewer = await account("Viewer");
    const { data: space } = await api(
        owner,
        "/workspaces",
        "POST",
        { name: "Task integration test" },
        201,
    );
    spaces.push(space.id);
    await pool.query("INSERT INTO workspace_members (workspace_id,user_id,role) VALUES ?", [
        [
            [space.id, member.id, "member"],
            [space.id, viewer.id, "viewer"],
        ],
    ]);
    assert.equal((await api(owner, "/workspaces")).data[0].id, space.id);
    assert.equal((await api(owner, `/workspaces/${space.id}/members`)).data.length, 3);
    await api(outsider, `/workspaces/${space.id}/members`, "GET", undefined, 403);
    await api(owner, "/tickets", "POST", { title: "CSRF", workspaceId: space.id }, 403, {
        Origin: "https://example.invalid",
    });
    await api(viewer, "/tickets", "POST", { title: "No permission", workspaceId: space.id }, 403);
    await api(
        owner,
        "/tickets",
        "POST",
        { title: "Wrong member", workspaceId: space.id, assignees: [outsider.id] },
        400,
    );
    const ticket = await api(
        owner,
        "/tickets",
        "POST",
        { title: "Test ticket", workspaceId: space.id, assignees: [member.id], status: "open" },
        201,
    );
    assert.equal(ticket.canEdit, true);
    const path = "/tickets/" + ticket.id;
    assert.equal((await api(member, path)).data.canMove, true);
    assert.equal((await api(member, path)).data.canEdit, false);
    await api(outsider, path, "GET", undefined, 404);
    await api(viewer, path, "PATCH", { status: "completed" }, 404);
    await api(member, path, "PATCH", { title: "Unauthorized" }, 403);
    await api(member, path, "PATCH", { status: "nonsense" }, 400);
    assert.equal(
        (await api(member, path, "PATCH", { status: "in progress" })).data.status,
        "in progress",
    );
    await api(owner, path, "PATCH", { assignees: [outsider.id] }, 400);
    const edited = (
        await api(owner, path, "PATCH", {
            title: "Updated",
            description: "New details",
            endDate: "2028-01-01",
            status: "in review",
            assignees: [],
        })
    ).data;
    assert.equal(edited.status, "in review");
    assert.deepEqual(edited.assignees, []);
    await api(member, path, "GET", undefined, 404);
    assert.deepEqual((await api(owner, path, "PATCH", { assignees: [member.id] })).data.assignees, [
        member.id,
    ]);
    const [notifications] = await pool.execute(
        "SELECT type FROM notifications WHERE user_id=? AND ticket_id=? AND type='ticket_assigned'",
        [member.id, ticket.id],
    );
    assert.equal(notifications.length, 2);
    assert.equal(
        (await api(owner, `/tickets?workspaceId=${space.id}`)).data[0].endDate,
        "2028-01-01",
    );
    assert.equal((await api(member, path)).data.description, "New details");

    const { data: second } = await api(owner, "/workspaces", "POST", { name: "Space B" }, 201);
    spaces.push(second.id);
    await pool.execute("INSERT INTO workspace_members (workspace_id,user_id,role) VALUES (?,?,?)", [
        second.id,
        member.id,
        "member",
    ]);
    const other = await api(
        owner,
        "/tickets",
        "POST",
        { title: "Second space ticket", workspaceId: second.id },
        201,
    );
    const hidden = await api(
        member,
        "/tickets",
        "POST",
        { title: "Private ticket", workspaceId: second.id },
        201,
    );
    const shared = await api(
        member,
        "/tickets",
        "POST",
        { title: "Shared ticket", workspaceId: second.id },
        201,
    );
    await pool.execute("UPDATE tickets SET visibility = 'shared' WHERE id = ?", [shared.id]);
    await pool.execute(
        "INSERT INTO ticket_shares (ticket_id,shared_with_user_id,permission,shared_by) VALUES (?,?,?,?)",
        [shared.id, owner.id, "view", member.id],
    );
    const all = (await api(owner, "/tickets")).data;
    assert.deepEqual(
        new Set(all.map((item) => item.id)),
        new Set([ticket.id, other.id, shared.id]),
    );
    assert.equal(all.find((item) => item.id === other.id).workspaceName, "Space B");
    assert.equal(all.find((item) => item.id === shared.id).canEdit, false);
    assert.deepEqual(
        (await api(owner, "/tickets?workspaceId=" + space.id)).data.map((item) => item.id),
        [ticket.id],
    );
    assert.deepEqual(
        new Set(
            (await api(owner, "/tickets?workspaceId=" + second.id)).data.map((item) => item.id),
        ),
        new Set([other.id, shared.id]),
    );
    assert.ok(!all.some((item) => item.id === hidden.id));
    assert.deepEqual((await api(outsider, "/tickets")).data, []);
    assert.deepEqual((await api(outsider, "/tickets?workspaceId=" + second.id)).data, []);
});
