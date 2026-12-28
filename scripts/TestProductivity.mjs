import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { app } from "../apps/backend/dist/App.js";
import {
    filterTicketView,
    normalizeViewQuery,
    summarizeTicketReport,
    ticketReportCsv,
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

test("personal saved views, bulk updates, filter semantics, workload and CSV", async () => {
    const owner = await account("Owner"),
        member = await account("Member"),
        viewer = await account("Viewer"),
        outsider = await account("Outsider");
    const { data: space } = await api(owner, "/workspaces", "POST", { name: "Productivity" }, 201);
    const { data: other } = await api(outsider, "/workspaces", "POST", { name: "Separate" }, 201);
    spaces.push(space.id, other.id);
    const w = "/workspaces/" + space.id;
    await api(owner, w + "/members", "POST", { handle: member.handle, role: "member" }, 201);
    await api(owner, w + "/members", "POST", { handle: viewer.handle, role: "viewer" }, 201);
    const scoped = "/views?workspaceId=" + space.id;
    await api(outsider, scoped, "GET", undefined, 403);
    const { data: view } = await api(
        owner,
        "/views",
        "POST",
        {
            name: "My overdue",
            workspaceId: space.id,
            query: "view=list&due=overdue&sort=due&priority=all",
        },
        201,
    );
    assert.equal(view.query, "due=overdue&sort=due&view=list");
    assert.equal((await api(owner, scoped)).data[0].id, view.id);
    assert.equal((await api(member, scoped)).data.length, 0);
    assert.equal((await api(owner, "/views")).data.length, 0);
    await api(
        owner,
        "/views",
        "POST",
        { name: "My overdue", workspaceId: space.id, query: "" },
        409,
    );
    await api(
        owner,
        "/views",
        "POST",
        { name: "Bad", query: "redirect=https://example.invalid" },
        400,
    );
    await api(owner, "/views", "POST", { name: "Bad", query: "due=overdue&due=today" }, 400);
    await api(outsider, "/views", "POST", { name: "Bad", workspaceId: space.id, query: "" }, 403);
    await api(
        viewer,
        "/views",
        "POST",
        { name: "My view", workspaceId: space.id, query: "scope=assigned" },
        201,
    );
    await api(member, "/views/" + view.id, "PATCH", { name: "No", query: "" }, 404);
    await api(member, "/views/" + view.id, "DELETE", {}, 404);
    const { data: updated } = await api(owner, "/views/" + view.id, "PATCH", {
        name: "Renewed",
        query: "q=all&blocked=yes",
    });
    assert.equal(updated.query, "blocked=yes&q=all");
    assert.equal(updated.name, "Renewed");
    await api(owner, "/views/" + view.id, "DELETE");
    assert.equal((await api(owner, scoped)).data.length, 0);

    const a = await api(
        owner,
        "/tickets",
        "POST",
        {
            workspaceId: space.id,
            title: "=SUM(1,2)",
            estimate: 2,
            endDate: "2026-12-26",
            assignees: [owner.id, member.id],
        },
        201,
    );
    const b = await api(
        owner,
        "/tickets",
        "POST",
        {
            workspaceId: space.id,
            title: "Due tomorrow",
            estimate: 4,
            endDate: "2026-12-29",
            priority: "urgent",
        },
        201,
    );
    const foreign = await api(
        outsider,
        "/tickets",
        "POST",
        { workspaceId: other.id, title: "Private" },
        201,
    );
    let result = (
        await api(owner, "/tickets/bulk", "POST", {
            ids: [a.id, a.id, b.id, foreign.id],
            patch: { priority: "high" },
        })
    ).data;
    assert.equal(result.succeeded.length, 2);
    assert.equal(result.failed.length, 1);
    assert.equal(result.failed[0].id, foreign.id);
    await api(
        owner,
        "/tickets/bulk",
        "POST",
        { ids: [a.id], patch: { priority: "urgent", status: "open" } },
        400,
    );
    await api(owner, "/tickets/bulk", "POST", { ids: [a.id], patch: { status: "invalid" } }, 400);
    await api(
        owner,
        "/tickets/bulk",
        "POST",
        { ids: Array(101).fill(a.id), patch: { status: "open" } },
        400,
    );
    result = (
        await api(member, "/tickets/bulk", "POST", { ids: [a.id], patch: { priority: "urgent" } })
    ).data;
    assert.equal(result.failed.length, 1);
    result = (
        await api(member, "/tickets/bulk", "POST", {
            ids: [a.id, b.id],
            patch: { status: "in progress" },
        })
    ).data;
    assert.equal(result.succeeded.length, 1);
    assert.equal(result.failed.length, 1);
    assert.equal((await api(owner, "/tickets/" + a.id)).data.status, "in progress");
    await api(
        owner,
        "/agile/tickets/" + a.id + "/worklogs",
        "POST",
        { date: "2025-01-01", minutes: 45 },
        201,
    );
    const rows = (await api(owner, "/tickets?workspaceId=" + space.id)).data;
    const day = "2026-12-28";
    assert.deepEqual(
        filterTicketView(rows, "due=overdue", owner.id, day).map((t) => t.id),
        [a.id],
    );
    assert.deepEqual(
        filterTicketView(rows, "due=next7&assignee=unassigned", owner.id, day).map((t) => t.id),
        [b.id],
    );
    assert.deepEqual(
        filterTicketView(rows, "scope=assigned", member.id, day).map((t) => t.id),
        [a.id],
    );
    assert.equal(filterTicketView(rows, "sort=due", owner.id, day)[0].id, a.id);
    assert.equal(normalizeViewQuery("view=list&q=all&sort=newest"), "q=all&view=list");
    const report = summarizeTicketReport(rows, day);
    assert.equal(report.total, 2);
    assert.equal(report.overdue, 1);
    assert.equal(report.soon, 1);
    assert.equal(report.unassigned, 1);
    assert.equal(report.estimateMinutes, 360);
    assert.equal(report.actualMinutes, 45);
    assert.equal(report.workload.length, 2);
    assert.equal(report.workload[0].estimateMinutes, 120);
    assert.equal(report.workload[1].estimateMinutes, 120);
    assert.ok(ticketReportCsv(rows).includes('"\'=SUM(1,2)"'));
    await api(owner, "/tickets/bulk", "POST", { ids: [a.id], patch: { status: "completed" } });
    assert.equal(
        summarizeTicketReport((await api(owner, "/tickets?workspaceId=" + space.id)).data, day)
            .overdue,
        0,
    );
});
