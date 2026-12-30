import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { app } from "../apps/backend/dist/App.js";
import {
    timelineSpan,
    calendarDay,
    calendarIndex,
    MAX_ATTACHMENT_BYTES,
} from "@ticket-management/shared";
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

async function upload(user, ticket, name, body, status = 201, headers = {}) {
    const response = await fetch(base + "/api/attachments/" + ticket, {
        method: "POST",
        headers: {
            Cookie: user.cookie,
            Origin: base,
            "Content-Type": "application/octet-stream",
            "X-TM-Request": "tickets",
            "X-TM-Filename": encodeURIComponent(name),
            ...headers,
        },
        body,
    });
    const json = await response.json();
    assert.equal(response.status, status, JSON.stringify(json));
    return json.data;
}
test("timeline arithmetic uses calendar days and clips ranges", () => {
    assert.equal(calendarDay(calendarIndex("2028-02-28") + 1), "2028-02-29");
    assert.deepEqual(
        timelineSpan({ startDate: "2028-02-25", endDate: "2028-03-04" }, "2028-02-28", 5),
        { start: 0, end: 4, milestone: false, clippedStart: true, clippedEnd: true },
    );
    assert.deepEqual(timelineSpan({ startDate: null, endDate: "2028-02-29" }, "2028-02-28", 5), {
        start: 1,
        end: 1,
        milestone: true,
        clippedStart: false,
        clippedEnd: false,
    });
    assert.equal(timelineSpan({ startDate: null, endDate: null }, "2028-02-28", 5), null);
    assert.equal(
        timelineSpan({ startDate: "2028-03-12", endDate: "2028-03-12" }, "2028-02-28", 5),
        null,
    );
});
test("attachments, custom fields and timeline enforce existing ticket ACL and persist in MySQL", async () => {
    const owner = await account("Tools Owner"),
        member = await account("Tools Member"),
        viewer = await account("Tools Viewer"),
        outsider = await account("Tools Outsider");
    const { data: space } = await api(owner, "/workspaces", "POST", { name: "Project Tools" }, 201);
    const { data: other } = await api(
        owner,
        "/workspaces",
        "POST",
        { name: "Other Tools Space" },
        201,
    );
    spaces.push(space.id, other.id);
    await api(
        owner,
        "/workspaces/" + space.id + "/members",
        "POST",
        { handle: member.handle, role: "member" },
        201,
    );
    await api(
        owner,
        "/workspaces/" + space.id + "/members",
        "POST",
        { handle: viewer.handle, role: "viewer" },
        201,
    );
    const t = await api(
        owner,
        "/tickets",
        "POST",
        {
            workspaceId: space.id,
            title: "Delivery",
            assignees: [member.id],
            startDate: "2028-02-28",
            endDate: "2028-03-04",
        },
        201,
    );
    const blocker = await api(
        owner,
        "/tickets",
        "POST",
        {
            workspaceId: space.id,
            title: "Private blocker",
            startDate: "2028-02-25",
            endDate: "2028-02-27",
        },
        201,
    );
    const foreign = await api(
        owner,
        "/tickets",
        "POST",
        { workspaceId: other.id, title: "Foreign" },
        201,
    );
    const ap = "/attachments/" + t.id,
        fp = "/fields/spaces/" + space.id,
        tp = "/fields/tickets/" + t.id;
    const body = Buffer.from("Kiểm thử tài liệu UTF-8");
    await upload(owner, t.id, "../test.txt", body, 400);
    await upload(owner, t.id, "script.html", body, 415);
    await upload(owner, t.id, "spoof.pdf", body, 415);
    await upload(owner, t.id, "bad.txt", Buffer.from([0xff, 0xfe]), 415);
    await upload(owner, t.id, "empty.txt", Buffer.alloc(0), 400);
    await upload(owner, t.id, "too-large.txt", Buffer.alloc(MAX_ATTACHMENT_BYTES + 1, 65), 413);
    await upload(owner, t.id, "notes.txt", body, 401, { "X-TM-Request": "" });
    await upload(owner, t.id, "notes.txt", body, 403, { Origin: "https://example.invalid" });
    await upload(member, t.id, "notes.txt", body, 403);
    await api(outsider, ap, "GET", undefined, 404);
    const [attachment] = await upload(owner, t.id, "Ghi chú.txt", body);
    const listed = await api(member, ap);
    assert.equal(listed.data[0].name, "Ghi chú.txt");
    assert.equal(listed.data[0].size, body.length);
    const response = await fetch(base + "/api" + ap + "/" + attachment.id, {
        headers: { Cookie: member.cookie },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "application/octet-stream");
    assert.match(response.headers.get("content-disposition"), /^attachment;/);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), body);
    const denied = await fetch(base + "/api" + ap + "/" + attachment.id, {
        headers: { Cookie: outsider.cookie },
    });
    assert.equal(denied.status, 404);
    await api(member, ap + "/" + attachment.id, "DELETE", undefined, 403);
    await api(owner, "/attachments/" + foreign.id + "/" + attachment.id, "GET", undefined, 404);
    await api(owner, ap + "/" + attachment.id, "DELETE");
    assert.equal((await api(owner, ap)).data.length, 0);
    for (let i = 0; i < 5; i++)
        await upload(owner, t.id, "large-" + i + ".txt", Buffer.alloc(MAX_ATTACHMENT_BYTES, 65));
    await upload(owner, t.id, "overflow.txt", body, 409);
    for (const a of (await api(owner, ap)).data) await api(owner, ap + "/" + a.id, "DELETE");
    for (let i = 0; i < 9; i++) await upload(owner, t.id, "note-" + i + ".txt", body);
    const race = await Promise.all(
        [0, 1].map(
            async (i) =>
                (
                    await fetch(base + "/api" + ap, {
                        method: "POST",
                        headers: {
                            Cookie: owner.cookie,
                            Origin: base,
                            "Content-Type": "application/octet-stream",
                            "X-TM-Request": "tickets",
                            "X-TM-Filename": "race-" + i + ".txt",
                        },
                        body,
                    })
                ).status,
        ),
    );
    assert.deepEqual(race.sort(), [201, 409]);
    assert.equal((await api(owner, ap)).data.length, 10);
    const defs = [
        { name: "Customer", type: "text", options: [] },
        { name: "Points", type: "number", options: [] },
        { name: "Release", type: "date", options: [] },
        { name: "Environment", type: "select", options: ["Dev", "Prod"] },
        { name: "QA approved", type: "checkbox", options: [] },
    ];
    await api(member, fp, "POST", defs[0], 403);
    await api(viewer, fp, "POST", defs[0], 403);
    await api(outsider, fp, "GET", undefined, 403);
    await api(outsider, tp, "GET", undefined, 404);
    await api(owner, fp, "POST", { name: "Bad", type: "select", options: ["A", "a"] }, 400);
    let fields = [];
    for (const d of defs) fields = (await api(owner, fp, "POST", d, 201)).data;
    assert.equal(fields.length, 5);
    await api(owner, fp, "POST", defs[0], 409);
    const byName = Object.fromEntries(fields.map((f) => [f.name, f.id]));
    const foreignField = (await api(owner, "/fields/spaces/" + other.id, "POST", defs[0], 201))
        .data[0];
    await api(owner, tp + "/" + foreignField.id, "PUT", { value: "foreign" }, 404);
    await api(member, tp + "/" + byName.Customer, "PUT", { value: "denied" }, 403);
    const pairs = [
        ["Customer", "ACME"],
        ["Points", 0],
        ["Release", "2028-02-29"],
        ["Environment", "Prod"],
        ["QA approved", false],
    ];
    for (const [name, value] of pairs) await api(owner, tp + "/" + byName[name], "PUT", { value });
    const saved = (await api(member, tp)).data;
    for (const [name, value] of pairs)
        assert.equal(saved.find((f) => f.name === name).value, value);
    for (const [name, value] of [
        ["Points", "3"],
        ["Release", "2027-02-29"],
        ["Environment", "invalid"],
        ["QA approved", 0],
        ["Customer", 123],
    ])
        await api(owner, tp + "/" + byName[name], "PUT", { value }, 400);
    await api(owner, fp + "/" + byName.Environment, "PATCH", { ...defs[3], options: ["Dev"] }, 409);
    await api(owner, fp + "/" + byName.Environment, "PATCH", {
        ...defs[3],
        options: ["Dev", "Prod", "Staging"],
    });
    await api(
        owner,
        fp + "/" + byName.Points,
        "PATCH",
        { name: "Points", type: "text", options: [] },
        409,
    );
    await api(owner, tp + "/" + byName.Points, "PUT", { value: null });
    assert.equal((await api(owner, tp)).data.find((f) => f.id === byName.Points).value, null);
    await api(owner, fp + "/" + byName.Customer, "DELETE");
    assert.equal(
        (await api(owner, tp)).data.some((f) => f.id === byName.Customer),
        false,
    );
    const [[count]] = await pool.execute(
        "SELECT COUNT(*) n FROM ticket_custom_values WHERE field_id=?",
        [byName.Customer],
    );
    assert.equal(Number(count.n), 0);
    await api(
        owner,
        "/agile/tickets/" + t.id + "/dependencies",
        "POST",
        { blockerId: blocker.id },
        201,
    );
    const { data: timeline } = await api(owner, "/timeline?workspaceId=" + space.id);
    assert.ok(
        timeline.tickets.some(
            (x) => x.id === t.id && x.startDate === "2028-02-28" && x.endDate === "2028-03-04",
        ),
    );
    assert.ok(timeline.dependencies.some((e) => e.ticketId === t.id && e.blockerId === blocker.id));
    assert.ok(!timeline.tickets.some((x) => x.id === foreign.id));
    const { data: limited } = await api(member, "/timeline");
    assert.ok(limited.tickets.some((x) => x.id === t.id));
    assert.ok(!limited.tickets.some((x) => x.id === blocker.id));
    assert.ok(!limited.dependencies.some((e) => e.ticketId === t.id));
    assert.equal((await api(outsider, "/timeline")).data.tickets.length, 0);
    await api(owner, "/timeline?workspaceId=bad", "GET", undefined, 400);
    await api(owner, "/tickets/" + t.id, "DELETE");
    await api(owner, ap, "GET", undefined, 404);
    await api(owner, tp, "GET", undefined, 404);
});
