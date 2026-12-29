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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function live(user) {
    const controller = new AbortController();
    const res = await fetch(base + "/api/live", {
        headers: { Cookie: user.cookie },
        signal: controller.signal,
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/event-stream/);
    const events = [];
    let buffer = "";
    const reading = (async () => {
        try {
            for await (const part of res.body) {
                buffer += new TextDecoder().decode(part);
                let index;
                while ((index = buffer.indexOf("\n\n")) >= 0) {
                    const chunk = buffer.slice(0, index);
                    buffer = buffer.slice(index + 2);
                    const event = /event: (\w+)/.exec(chunk);
                    if (event) events.push(event[1]);
                }
            }
        } catch (e) {
            if (!controller.signal.aborted) throw e;
        }
    })();
    async function wait(event, count) {
        for (let i = 0; i < 85; i++) {
            if (events.filter((e) => e === event).length >= count) return;
            await sleep(100);
        }
        assert.fail("Missing " + event + " event: " + events.join(","));
    }
    await wait("refresh", 1);
    return {
        events,
        wait,
        close: async () => {
            controller.abort();
            await reading;
        },
    };
}
test("authorized SSE, analytics, audit history and typed filters", async () => {
    const owner = await account("Owner"),
        member = await account("Member"),
        outsider = await account("Outsider");
    const { data: space } = await api(
        owner,
        "/workspaces",
        "POST",
        { name: "Collaboration test" },
        201,
    );
    spaces.push(space.id);
    await api(
        owner,
        "/workspaces/" + space.id + "/members",
        "POST",
        { handle: member.handle, role: "member" },
        201,
    );
    const a = await api(
        owner,
        "/tickets",
        "POST",
        { workspaceId: space.id, title: "Visible task", assignees: [member.id], estimate: 2 },
        201,
    );
    const b = await api(
        owner,
        "/tickets",
        "POST",
        { workspaceId: space.id, title: "Private task", estimate: 3 },
        201,
    );
    assert.equal((await fetch(base + "/api/live")).status, 401);
    const peer = await live(member),
        stranger = await live(outsider);
    try {
        await api(owner, "/tickets/" + a.id, "PATCH", { title: "Renamed visible task" });
        await peer.wait("refresh", 2);
        await api(owner, "/tickets/" + b.id, "PATCH", { title: "Renamed private task" });
        await sleep(3100);
        assert.equal(
            peer.events.filter((e) => e === "refresh").length,
            2,
            "private ticket update must not notify unrelated member",
        );
        assert.equal(stranger.events.filter((e) => e === "refresh").length, 1);
        await api(owner, "/tickets/" + a.id, "PATCH", { assignees: [] });
        await peer.wait("refresh", 3);
        await api(member, "/tickets/" + a.id, "GET", undefined, 404);
        await api(owner, "/tickets/" + a.id, "PATCH", { assignees: [member.id] });
        await peer.wait("refresh", 4);
        // Revocation of a logged-in session closes its stream.
        await pool.execute("UPDATE user_sessions SET revoked_at=NOW(3) WHERE user_id=?", [
            member.id,
        ]);
        await peer.wait("expired", 1);
    } finally {
        await peer.close();
        await stranger.close();
    }
    // Restore disposable fixture only.
    await pool.execute("UPDATE user_sessions SET revoked_at=NULL WHERE user_id=?", [member.id]);
    const spacePath = "/agile/spaces/" + space.id;
    const [[today]] = await pool.query(
        "SELECT DATE_FORMAT(CURRENT_DATE,'%Y-%m-%d') day,DATE_FORMAT(DATE_ADD(CURRENT_DATE,INTERVAL 14 DAY),'%Y-%m-%d') due",
    );
    const plan = await api(
        owner,
        spacePath + "/sprints",
        "POST",
        { name: "Sprint 1", goal: "Ship", startDate: today.day, endDate: today.due },
        201,
    );
    const sprint = plan.data.sprints[0].id,
        path = "/analytics/" + space.id + "/" + sprint;
    const attach = (id) =>
        api(owner, spacePath + "/tickets/" + id + "/sprint", "PUT", { sprintId: sprint });
    await attach(a.id);
    await attach(b.id);
    assert.equal((await api(owner, path)).data.trackedFrom, null);
    await api(owner, spacePath + "/sprints/" + sprint, "PATCH", { action: "start" });
    let analytics = (await api(owner, path)).data;
    assert.equal(analytics.baseline, 2);
    assert.equal(analytics.days.at(-1).remaining, 2);
    assert.equal(analytics.days.at(-1).remainingMinutes, 300);
    assert.equal((await api(member, path)).data.days.at(-1).total, 1);
    await api(outsider, path, "GET", undefined, 403);
    await api(owner, "/tickets/" + a.id, "PATCH", { status: "completed" });
    analytics = (await api(owner, path)).data;
    assert.equal(analytics.days.at(-1).remaining, 1);
    assert.equal(analytics.days.at(-1).statuses.completed, 1);
    assert.equal(analytics.days.at(-1).remainingMinutes, 180);
    const c = await api(
        owner,
        "/tickets",
        "POST",
        { workspaceId: space.id, title: "Scope increase", estimate: 1 },
        201,
    );
    await attach(c.id);
    assert.equal((await api(owner, path)).data.days.at(-1).total, 3);
    await api(owner, spacePath + "/tickets/" + c.id + "/sprint", "PUT", { sprintId: null });
    assert.equal((await api(owner, path)).data.days.at(-1).total, 2);
    await api(owner, spacePath + "/sprints/" + sprint, "PATCH", { action: "complete" });
    const closed = (await api(owner, path)).data;
    assert.equal(closed.velocity[0].completed, 1);
    assert.equal(closed.velocity[0].committed, 2);
    assert.equal(closed.velocity[0].completedMinutes, 120);
    await api(owner, "/tickets/" + a.id, "PATCH", { status: "open", estimate: 6 });
    assert.deepEqual((await api(owner, path)).data.velocity, closed.velocity);
    assert.deepEqual((await api(owner, path)).data.days, closed.days);
    const history = (await api(member, "/history/" + a.id)).data.entries;
    assert.ok(history.some((e) => e.action === "Created ticket"));
    assert.ok(
        history.some((e) => e.fields.some((f) => f.name === "Status" && f.to === "completed")),
    );
    assert.ok(
        history.some((e) => e.fields.some((f) => f.name === "Title" && f.from === undefined)),
    );
    await api(member, "/history/" + b.id, "GET", undefined, 404);
    await api(outsider, "/history/" + a.id, "GET", undefined, 404);
    const fp = "/fields/spaces/" + space.id;
    const fields = (
        await api(owner, fp, "POST", { name: "Approved", type: "checkbox", options: [] }, 201)
    ).data;
    const field = fields[0].id,
        match = (user, op, value) =>
            api(
                user,
                fp +
                    "/match?" +
                    new URLSearchParams({
                        field,
                        op,
                        ...(value === undefined ? {} : { value: JSON.stringify(value) }),
                    }),
            );
    await api(owner, "/fields/tickets/" + a.id + "/" + field, "PUT", { value: false });
    await api(owner, "/fields/tickets/" + b.id + "/" + field, "PUT", { value: false });
    assert.deepEqual((await match(member, "equals", false)).data, [a.id]);
    assert.equal((await match(owner, "equals", false)).data.length, 2);
    assert.deepEqual((await match(owner, "empty")).data, [c.id]);
    assert.deepEqual((await match(member, "set")).data, [a.id]);
    await api(
        owner,
        fp + "/match?field=" + field + "&op=contains&value=123",
        "GET",
        undefined,
        400,
    );
    await api(outsider, fp + "/match?field=" + field + "&op=set", "GET", undefined, 403);
});
