import assert from "node:assert/strict";
import { plannedMinutes } from "@ticket-management/shared";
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

test("allocation handles weeks, single dates, fractional effort and weekend plans", () => {
    assert.equal(plannedMinutes("2027-01-04", "2027-01-15", 600, 2, "2027-01-04"), 30);
    assert.equal(plannedMinutes("2027-01-04", "2027-01-15", 600, 2, "2027-01-09"), 0);
    assert.equal(plannedMinutes("2027-01-09", "2027-01-10", 120, 2, "2027-01-10"), 30);
    assert.equal(plannedMinutes("2027-01-04", null, 1, 3, "2027-01-04"), 1 / 3);
    assert.equal(plannedMinutes(null, null, 60, 1, "2027-01-04"), 0);
    assert.equal(plannedMinutes("2027-01-04", "2027-01-08", 600, 1, "2027-01-11"), 0);
});
test("dashboard isolation, authorized search, weekly allocation and capacity management", async () => {
    const owner = await account("Experience owner"),
        peer = await account("Experience member"),
        outsider = await account("Experience outsider"),
        viewer = await account("Experience viewer");
    const { data: space } = await api(
        owner,
        "/workspaces",
        "POST",
        { name: "Experience 100% space" },
        201,
    );
    spaces.push(space.id);
    for (const [user, role] of [
        [peer, "member"],
        [viewer, "viewer"],
    ]) {
        await api(
            owner,
            "/workspaces/" + space.id + "/members",
            "POST",
            { handle: user.handle, role },
            201,
        );
    }
    const endpoint = "/experience/dashboard";
    const defaults = (await api(owner, endpoint)).data;
    const layout = { order: defaults.order.toReversed(), hidden: ["progress", "assigned"] };
    assert.deepEqual((await api(owner, endpoint, "PUT", layout)).data, layout);
    assert.deepEqual((await api(owner, endpoint)).data, layout);
    assert.deepEqual((await api(peer, endpoint)).data, defaults);
    await api(owner, endpoint, "PUT", { order: [], hidden: [] }, 400);
    await api(owner, endpoint, "PUT", { order: defaults.order, hidden: defaults.order }, 400);
    await api(owner, endpoint, "PUT", layout, 403, { Origin: "https://wrong.invalid" });
    assert.equal((await fetch(base + "/api" + endpoint)).status, 401);

    const start = "2027-01-04",
        end = "2027-01-08";
    const make = (title, extra = {}) =>
        api(owner, "/tickets", "POST", { workspaceId: space.id, title, ...extra }, 201);
    const shared = await make("Experience 100% allocated", {
        estimate: 10,
        startDate: start,
        endDate: end,
        assignees: [owner.id, peer.id],
    });
    const hidden = await make("Experience hidden ticket", {
        estimate: 40,
        startDate: start,
        endDate: "2027-01-15",
        assignees: [owner.id],
    });
    const weekend = await make("Weekend ticket", {
        estimate: 2,
        endDate: "2027-01-09",
        assignees: [owner.id],
    });
    const incomplete = await make("Needs estimate", {
        startDate: start,
        endDate: end,
        assignees: [peer.id],
    });
    await make("Undated work", { estimate: 3, assignees: [peer.id] });
    const unassigned = await make("Unassigned zero estimate", {
        startDate: start,
        endDate: end,
        estimate: 0,
    });
    const completed = await make("Completed 40 hours", {
        startDate: start,
        endDate: end,
        estimate: 40,
        status: "completed",
        assignees: [owner.id],
    });
    const removed = await make("Experience deleted", {
        estimate: 20,
        startDate: start,
        endDate: end,
    });
    await api(owner, "/tickets/" + removed.id, "DELETE");
    const { data: note } = await api(
        owner,
        "/pages",
        "POST",
        { spaceId: space.id, title: "Experience 100% note" },
        201,
    );
    const { data: archived } = await api(
        owner,
        "/pages",
        "POST",
        { spaceId: space.id, title: "Experience archived note" },
        201,
    );
    await pool.execute("UPDATE pages SET is_archived=1 WHERE id=?", [archived.id]);

    const search = (user, q) =>
        api(user, "/experience/search?q=" + encodeURIComponent(q)).then((r) => r.data);
    const found = await search(owner, "Experience");
    assert.deepEqual(
        new Set(found.map((h) => h.id)),
        new Set([space.id, shared.id, hidden.id, note.id]),
    );
    assert.deepEqual(
        new Set((await search(peer, "Experience")).map((h) => h.id)),
        new Set([space.id, shared.id]),
    );
    assert.deepEqual(await search(outsider, "Experience"), []);
    assert.equal((await search(owner, "%")).length, 3);
    assert.deepEqual(await search(owner, "_"), []);
    assert.deepEqual(await search(owner, "' OR 1=1 --"), []);
    await api(owner, "/experience/search?q=", "GET", undefined, 400);
    await api(owner, "/experience/search?q=" + "a".repeat(121), "GET", undefined, 400);
    const pageShare = (
        await api(
            owner,
            "/resources/pages/" + note.id + "/shares",
            "POST",
            { userId: peer.id, permission: "view" },
            201,
        )
    ).data.shares[0];
    assert.ok((await search(peer, "100%")).some((h) => h.id === note.id));
    await api(owner, "/resources/pages/" + note.id + "/shares/" + pageShare.id, "DELETE");
    assert.ok(!(await search(peer, "100%")).some((h) => h.id === note.id));

    const path = "/experience/workload/" + space.id;
    const workload = (user, first = start) =>
        api(user, path + "?start=" + first).then((r) => r.data);
    const row = (d, id) => d.rows.find((r) => r.member.id === id);
    const ownerData = await workload(owner);
    assert.equal(ownerData.canManage, true);
    assert.deepEqual(row(ownerData, owner.id).days, [300, 300, 300, 300, 300, 120, 0]);
    assert.deepEqual(row(ownerData, peer.id).days, [60, 60, 60, 60, 60, 0, 0]);
    assert.equal(ownerData.totals.plannedMinutes, 1920);
    assert.equal(ownerData.totals.plannedTickets, 4);
    assert.equal(ownerData.totals.unplannedTickets, 2);
    assert.equal(ownerData.totals.unassignedTickets, 1);
    assert.equal(ownerData.unassigned.tickets[0].id, unassigned.id);
    assert.equal(ownerData.unassigned.tickets[0].issue, null);
    assert.ok(!ownerData.rows.some((r) => r.tickets.some((t) => t.id === completed.id)));
    const peerData = await workload(peer);
    assert.equal(peerData.canManage, false);
    assert.deepEqual(row(peerData, owner.id).days, [60, 60, 60, 60, 60, 0, 0]);
    assert.equal(peerData.totals.plannedMinutes, 600);
    assert.ok(!JSON.stringify(peerData).includes(hidden.id));
    assert.equal((await workload(viewer)).totals.plannedMinutes, 0);
    const following = await workload(owner, "2027-01-11");
    assert.deepEqual(row(following, owner.id).days, [240, 240, 240, 240, 240, 0, 0]);
    assert.equal(following.totals.unplannedTickets, 1);
    await api(outsider, path + "?start=" + start, "GET", undefined, 403);
    await api(owner, path + "?start=2027-02-30", "GET", undefined, 400);
    const capacity = path + "/capacity/" + peer.id;
    const [[revision]] = await pool.execute(
        "SELECT revision FROM realtime_space_versions WHERE workspace_id=?",
        [space.id],
    );
    await api(peer, capacity, "PUT", { dailyMinutes: 240 }, 403);
    await api(viewer, capacity, "PUT", { dailyMinutes: 240 }, 403);
    await api(owner, capacity, "PUT", { dailyMinutes: -1 }, 400);
    await api(owner, capacity, "PUT", { dailyMinutes: 1441 }, 400);
    await api(owner, capacity, "PUT", { dailyMinutes: 0 });
    assert.equal(row(await workload(peer), peer.id).dailyCapacity, 0);
    const [[after]] = await pool.execute(
        "SELECT revision FROM realtime_space_versions WHERE workspace_id=?",
        [space.id],
    );
    assert.ok(Number(after.revision) > Number(revision.revision));
    await api(owner, capacity, "PUT", { dailyMinutes: 360 });
    assert.equal(row(await workload(owner), peer.id).dailyCapacity, 360);
    await api(owner, "/workspaces/" + space.id + "/members/" + peer.id, "DELETE");
    await api(owner, capacity, "PUT", { dailyMinutes: 360 }, 404);
    await api(peer, path + "?start=" + start, "GET", undefined, 403);
    assert.deepEqual(await search(peer, "Experience"), []);
    assert.equal(incomplete.title, "Needs estimate");
    assert.equal(weekend.title, "Weekend ticket");
});
