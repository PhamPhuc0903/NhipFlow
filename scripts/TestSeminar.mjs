import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { app } from "../apps/backend/dist/App.js";
import { enqueuePriorityDueNotifications } from "../apps/backend/dist/modules/notifications/EmailWorker.js";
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

test("member management, ticket tags, sharing and revocation, notes, calendar events and stats", async () => {
    const owner = await account("Seminar Owner"),
        member = await account("Seminar Member"),
        viewer = await account("Seminar Viewer"),
        outsider = await account("Seminar Outsider");
    const { data: space } = await api(owner, "/workspaces", "POST", { name: "Seminar test" }, 201);
    spaces.push(space.id);
    const w = "/workspaces/" + space.id;
    await api(owner, w, "PATCH", { name: "Renamed" });
    await api(outsider, w + "/members", "POST", { handle: member.handle, role: "member" }, 403);
    await api(owner, w + "/members", "POST", { handle: member.handle, role: "member" }, 201);
    await api(owner, w + "/members", "POST", { handle: viewer.handle, role: "viewer" }, 201);
    await api(owner, w + "/members", "POST", { handle: member.handle, role: "member" }, 409);
    await api(member, w + "/members", "POST", { handle: outsider.handle, role: "member" }, 403);
    await api(owner, w + "/members/" + owner.id, "DELETE", {}, 403);
    await api(owner, w + "/members/" + member.id, "PATCH", { role: "admin" });
    await api(member, w + "/members/" + viewer.id, "PATCH", { role: "admin" }, 403);
    await api(owner, w + "/members/" + member.id, "PATCH", { role: "member" });
    const t = await api(
        owner,
        "/tickets",
        "POST",
        {
            workspaceId: space.id,
            title: "Tagged and shared",
            tags: ["Bug", "bug", "API"],
            assignees: [member.id],
        },
        201,
    );
    assert.deepEqual([...t.tags].sort(), ["API", "bug"]);
    const tp = "/tickets/" + t.id;
    assert.deepEqual((await api(owner, tp, "PATCH", { tags: ["New"] })).data.tags, ["New"]);
    await api(member, tp, "DELETE", {}, 403);
    await api(viewer, tp, "GET", undefined, 404);
    const shares = "/resources/tickets/" + t.id + "/shares";
    await api(owner, shares, "POST", { userId: viewer.id, permission: "edit" }, 400);
    await api(owner, shares, "POST", { userId: outsider.id, permission: "view" }, 400);
    const granted = await api(
        owner,
        shares,
        "POST",
        { userId: viewer.id, permission: "view" },
        201,
    );
    assert.equal(granted.data.shares[0].permission, "view");
    assert.equal((await api(viewer, tp)).data.canEdit, false);
    await api(viewer, tp, "PATCH", { title: "No" }, 403);
    await api(owner, shares + "/" + granted.data.shares[0].id, "DELETE");
    await api(viewer, tp, "GET", undefined, 404);
    const { data: note } = await api(
        owner,
        "/pages",
        "POST",
        { spaceId: space.id, title: "Notes" },
        201,
    );
    const np = "/pages/" + note.id;
    await api(viewer, np, "GET", undefined, 404);
    const block = {
        type: "bulleted_list_item",
        text: "<script>Plain text</script>",
        font: "Georgia",
        size: 24,
        color: "#123456",
        highlight: "#ffff00",
        bold: true,
        italic: true,
        underline: true,
    };
    const { data: saved } = await api(owner, np, "PATCH", {
        title: "Edited",
        version: note.version,
        blocks: [block],
    });
    assert.deepEqual(saved.blocks, [block]);
    await api(owner, np, "PATCH", { title: "Stale", version: note.version, blocks: [] }, 409);
    const ps = "/resources/pages/" + note.id + "/shares";
    await api(owner, ps, "POST", { userId: member.id, permission: "edit" }, 201);
    const { data: shared } = await api(member, np);
    assert.equal(shared.canEdit, true);
    await api(member, np, "PATCH", {
        title: "Shared edit",
        version: shared.version,
        blocks: [block],
    });
    await api(owner, ps, "DELETE");
    await api(member, np, "GET", undefined, 404);
    const event = {
        title: "Meeting",
        description: "Seminar",
        location: "Room",
        startDate: "2028-02-02",
        endDate: "2028-02-03",
        allDay: true,
        startTime: "09:00",
        endTime: "10:00",
    };
    const created = (await api(owner, "/events", "POST", event, 201)).data;
    const range = "/schedule?from=2028-02-03&to=2028-02-03";
    assert.ok((await api(owner, range)).some((e) => e.event?.id === created.id));
    assert.ok(!(await api(member, range)).some((e) => e.event?.id === created.id));
    await api(member, "/events/" + created.id, "PATCH", event, 404);
    await api(owner, "/events/" + created.id, "PATCH", { ...event, title: "Edited event" });
    await api(owner, "/events/" + created.id, "DELETE");
    assert.ok(!(await api(owner, range)).some((e) => e.event?.id === created.id));
    await pool.execute(
        "UPDATE tickets SET deadline=NOW(3)+INTERVAL 36 HOUR, priority='urgent' WHERE id=?",
        [t.id],
    );
    await enqueuePriorityDueNotifications();
    await enqueuePriorityDueNotifications();
    const [reminders] = await pool.execute(
        "SELECT id FROM notifications WHERE user_id=? AND ticket_id=? AND type='ticket_due_soon'",
        [member.id, t.id],
    );
    assert.equal(reminders.length, 1);
    await api(owner, tp, "PATCH", { status: "completed" });
    const stats = (await api(member, "/account-stats")).data;
    assert.equal(stats.assigned, 1);
    assert.equal(stats.done, 1);
    assert.equal(stats.efficiency, 1);
    await api(member, "/account-stats/preferences", "PATCH", {
        emailEnabled: false,
        ticketChanges: true,
        dueSoon: true,
        dueSoonHours: 12,
    });
    assert.equal((await api(member, "/account-stats")).data.preferences.emailEnabled, false);
    const inbox = await api(member, "/notifications");
    assert.ok(inbox.items.some((n) => n.ticketId === t.id));
    assert.ok((await api(member, "/notifications/unread-count")).count > 0);
    await api(owner, w + "/members/" + member.id, "DELETE");
    await api(member, tp, "GET", undefined, 404);
    assert.equal((await api(owner, tp)).data.assignees.length, 0);
    await api(owner, np, "DELETE");
    await api(owner, np, "GET", undefined, 404);
    await api(owner, tp, "DELETE");
    await api(owner, tp, "GET", undefined, 404);
    await api(owner, w, "DELETE");
    assert.ok(!(await api(owner, "/workspaces")).data.some((s) => s.id === space.id));
});
