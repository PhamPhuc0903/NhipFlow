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

test("Space chat, mentions, preferences and persistent timer", async () => {
    const owner = await account("Personal owner"),
        member = await account("Personal member"),
        viewer = await account("Personal viewer"),
        outsider = await account("Personal outsider");
    const { data: space } = await api(owner, "/workspaces", "POST", { name: "Personal QA" }, 201);
    spaces.push(space.id);
    const w = "/workspaces/" + space.id,
        p = "/personal",
        chat = p + "/spaces/" + space.id + "/messages";
    await api(owner, w + "/members", "POST", { handle: member.handle, role: "member" }, 201);
    await api(owner, w + "/members", "POST", { handle: viewer.handle, role: "viewer" }, 201);
    await api(outsider, chat, "GET", undefined, 403);
    await api(outsider, chat, "POST", { clientId: randomUUID(), body: "No" }, 403);
    await api(viewer, chat, "POST", { clientId: randomUUID(), body: "No" }, 403);
    assert.equal((await api(viewer, chat)).data.items.length, 0);
    const peer = await live(member),
        stranger = await live(outsider);
    const draft = { clientId: randomUUID(), body: "Space discussion" };
    try {
        const { data: sent } = await api(owner, chat, "POST", draft, 201);
        await peer.wait("refresh", 2);
        assert.equal(stranger.events.filter((e) => e === "refresh").length, 1);
        assert.equal((await api(owner, chat, "POST", draft)).data.id, sent.id);
        await api(owner, chat, "POST", { ...draft, body: "Different" }, 409);
        await api(member, chat + "/" + sent.id, "DELETE", undefined, 404);
        const { data: received } = await api(member, chat);
        assert.equal(received.items[0].body, draft.body);
        assert.equal(received.items[0].own, false);
        await api(owner, chat + "/" + sent.id, "DELETE");
        await peer.wait("refresh", 3);
        assert.equal((await api(viewer, chat)).data.items.length, 0);
        await api(owner, chat, "POST", draft, 409);
        await api(owner, chat, "POST", { clientId: randomUUID(), body: "CSRF" }, 401, {
            "X-TM-Request": "",
        });
    } finally {
        await peer.close();
        await stranger.close();
    }
    // Populate more than one page using only disposable fixture rows.
    for (let i = 0; i < 52; i++)
        await pool.execute(
            "INSERT INTO workspace_messages(workspace_id,author_id,client_id,body) VALUES (?,?,?,?)",
            [space.id, owner.id, randomUUID(), "Page " + i],
        );
    const latest = (await api(member, chat)).data;
    assert.equal(latest.items.length, 50);
    assert.ok(latest.nextCursor);
    const earlier = (await api(member, chat + "?before=" + latest.nextCursor)).data;
    assert.equal(earlier.items.length, 2);
    assert.equal(earlier.nextCursor, null);
    assert.equal(earlier.items[0].body, "Page 0");
    await api(member, chat + "?before=bad", "GET", undefined, 400);

    const t = await api(
        owner,
        "/tickets",
        "POST",
        { workspaceId: space.id, title: "Tracked work", assignees: [member.id] },
        201,
    );
    const other = await api(
        owner,
        "/tickets",
        "POST",
        { workspaceId: space.id, title: "Private work" },
        201,
    );
    const personalTicket = p + "/tickets/" + t.id,
        ticket = "/tickets/" + t.id;
    const recipients = (await api(owner, personalTicket + "/mentions")).data;
    assert.deepEqual(
        recipients.map((x) => x.id),
        [member.id],
    );
    await api(outsider, personalTicket + "/mentions", "GET", undefined, 404);
    assert.equal((await api(member, ticket)).data.following, true);
    await api(outsider, personalTicket + "/following", "PUT", { following: false }, 404);
    await api(member, personalTicket + "/following", "PUT", { following: false });
    assert.equal((await api(member, ticket)).data.following, false);
    async function comment(text) {
        await api(owner, ticket + "/comments", "POST", { body: text }, 201);
    }
    async function alerts() {
        const [rows] = await pool.execute(
            "SELECT n.id,n.type,n.is_suppressed,n.body,(SELECT COUNT(*) FROM email_outbox e WHERE e.notification_id=n.id) emails FROM notifications n WHERE n.ticket_id=? AND n.user_id=? AND n.type IN ('ticket_comment','ticket_mentioned','ticket_updated') ORDER BY n.created_at,n.id",
            [t.id, member.id],
        );
        return rows;
    }
    await comment("Ordinary comment");
    let rows = await alerts();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].is_suppressed, 1);
    assert.equal(Number(rows[0].emails), 0);
    await comment(
        "Hello @" +
            member.handle +
            " @" +
            member.handle +
            " @" +
            outsider.handle +
            " @" +
            viewer.handle,
    );
    rows = await alerts();
    assert.equal(rows.length, 2);
    const mentioned = rows.find((r) => r.type === "ticket_mentioned");
    assert.ok(mentioned);
    assert.equal(mentioned.is_suppressed, 0);
    assert.equal(Number(mentioned.emails), 1);
    const [[leak]] = await pool.execute(
        "SELECT COUNT(*) n FROM notifications WHERE ticket_id=? AND type='ticket_mentioned' AND user_id<>?",
        [t.id, member.id],
    );
    assert.equal(Number(leak.n), 0);
    const [[pending]] = await pool.query(
        "SELECT COUNT(*) n FROM pending_comment_mentions WHERE ticket_id='" + t.id + "'",
    );
    assert.equal(Number(pending.n), 0);
    const prefs = {
        emailEnabled: false,
        emailTicketChange: true,
        emailDueSoon: true,
        dueSoonHours: 48,
    };
    assert.deepEqual(
        (await api(member, p + "/notification-preferences", "PUT", prefs)).data,
        prefs,
    );
    assert.deepEqual((await api(member, p + "/notification-preferences")).data, prefs);
    await api(member, p + "/notification-preferences", "PUT", { ...prefs, dueSoonHours: 0 }, 400);
    await comment("Second mention @" + member.handle);
    rows = await alerts();
    assert.equal(rows.filter((r) => r.type === "ticket_mentioned").length, 2);
    assert.equal(Number(rows.find((r) => r.body.includes("Second mention")).emails), 0);
    await api(owner, ticket, "PATCH", { title: "Tracked work updated" });
    rows = await alerts();
    assert.equal(rows.find((r) => r.type === "ticket_updated").is_suppressed, 1);
    await api(member, personalTicket + "/following", "PUT", { following: true });
    await comment("Following again");
    rows = await alerts();
    assert.equal(rows.find((r) => r.body === "Following again").is_suppressed, 0);
    assert.equal(rows.find((r) => r.body === "Ordinary comment").is_suppressed, 1);
    const inbox = await api(member, "/notifications?folder=News");
    assert.ok(
        !inbox.items.some((n) => n.id === rows.find((r) => r.body === "Ordinary comment").id),
    );
    assert.ok(inbox.items.some((n) => n.id === mentioned.id));

    const start = { ticketId: t.id, requestId: randomUUID() };
    await api(outsider, p + "/timer/start", "POST", { ...start, requestId: randomUUID() }, 404);
    await api(
        member,
        p + "/timer/start",
        "POST",
        { ticketId: other.id, requestId: randomUUID() },
        404,
    );
    const timer = (await api(owner, p + "/timer/start", "POST", start, 201)).data;
    assert.equal(timer.id, start.requestId);
    assert.equal(timer.running, true);
    assert.equal((await api(owner, p + "/timer/start", "POST", start, 201)).data.id, timer.id);
    await api(
        owner,
        p + "/timer/start",
        "POST",
        { ticketId: other.id, requestId: randomUUID() },
        409,
    );
    const memberTimer = (
        await api(
            member,
            p + "/timer/start",
            "POST",
            { ticketId: t.id, requestId: randomUUID() },
            201,
        )
    ).data;
    assert.notEqual(memberTimer.id, timer.id);
    const action = (user, name, id, status = 200) =>
        api(user, p + "/timer/" + name, "POST", { timerId: id }, status);
    assert.equal((await action(owner, "pause", timer.id)).data.timer.running, false);
    assert.equal((await action(owner, "resume", timer.id)).data.timer.running, true);
    assert.equal((await action(owner, "pause", timer.id)).data.timer.running, false);
    await pool.execute("UPDATE active_work_timers SET elapsed_ms=65000 WHERE user_id=?", [
        owner.id,
    ]);
    assert.equal((await api(owner, p + "/timer")).data.elapsedMs, 65000);
    assert.equal((await action(owner, "stop", timer.id)).data.savedMinutes, 2);
    assert.equal((await action(owner, "stop", timer.id)).data.savedMinutes, 2);
    const [[logged]] = await pool.execute(
        "SELECT COUNT(*) n,SUM(minutes) mins FROM agile_worklogs WHERE id=?",
        [timer.id],
    );
    assert.equal(Number(logged.n), 1);
    assert.equal(Number(logged.mins), 2);
    assert.equal((await api(owner, p + "/timer")).data, null);
    const discard = (
        await api(
            owner,
            p + "/timer/start",
            "POST",
            { ticketId: other.id, requestId: randomUUID() },
            201,
        )
    ).data;
    await action(owner, "discard", discard.id);
    const [[discarded]] = await pool.execute("SELECT COUNT(*) n FROM agile_worklogs WHERE id=?", [
        discard.id,
    ]);
    assert.equal(Number(discarded.n), 0);
    await api(owner, w + "/members/" + member.id, "DELETE");
    await api(member, chat, "GET", undefined, 403);
    const lost = (await api(member, p + "/timer")).data;
    assert.equal(lost.ticketTitle, null);
    assert.equal(lost.canWork, false);
    await action(member, "stop", memberTimer.id, 404);
    await action(member, "pause", memberTimer.id);
    await action(member, "discard", memberTimer.id);
    assert.equal((await api(member, p + "/timer")).data, null);
});
