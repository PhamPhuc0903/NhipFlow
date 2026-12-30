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

test("CSV validation, transactional import, retry, authorized export, Trash restore, audit and sessions", async () => {
    const owner = await account("Production owner"),
        member = await account("Production member"),
        viewer = await account("Production viewer"),
        outsider = await account("Production outsider");
    const { data: space } = await api(owner, "/workspaces", "POST", { name: "Production QA" }, 201);
    spaces.push(space.id);
    const w = "/workspaces/" + space.id,
        d = "/data/" + space.id;
    await api(owner, w + "/members", "POST", { handle: member.handle }, 201);
    await api(owner, w + "/members", "POST", { handle: viewer.handle, role: "viewer" }, 201);
    const csvHeader = "title,description,status,priority,estimateHours,startDate,dueDate,tags\r\n";
    const csv =
        csvHeader +
        '\"=1+1\",\"Line 1\nLine 2, \"\"quoted\"\"\",open,normal,1.5,2027-01-04,2027-01-05,\"[\"\"release\"\"]\"\r\nSecond,,done,high,,,,\r\n';
    const bad = csv + "Broken,,unknown,normal,,,,\r\n";
    const before = (await api(owner, "/tickets?workspaceId=" + space.id)).data.length;
    const invalid = (await api(owner, d + "/preview", "POST", { csv: bad })).data;
    assert.equal(invalid.errors.length, 1);
    await api(owner, d + "/import", "POST", { csv: bad, requestId: randomUUID() }, 400);
    assert.equal((await api(owner, "/tickets?workspaceId=" + space.id)).data.length, before);
    const preview = (await api(owner, d + "/preview", "POST", { csv })).data;
    assert.equal(preview.entries.length, 2);
    assert.equal(preview.errors.length, 0);
    await api(viewer, d + "/preview", "POST", { csv }, 403);
    await api(outsider, d + "/export", "GET", undefined, 403);
    const requestId = randomUUID();
    assert.deepEqual((await api(owner, d + "/import", "POST", { csv, requestId }, 201)).data, {
        count: 2,
        replayed: false,
    });
    assert.deepEqual((await api(owner, d + "/import", "POST", { csv, requestId })).data, {
        count: 2,
        replayed: true,
    });
    await api(
        owner,
        d + "/import",
        "POST",
        { csv: csv.replace("Second", "Changed"), requestId },
        409,
    );
    const exported = (await api(owner, d + "/export")).data;
    assert.equal(exported.count, 2);
    assert.match(exported.csv, /"'=1\+1"/);
    assert.match(exported.csv, /Line 1\nLine 2, ""quoted""/);
    assert.equal((await api(member, d + "/export")).data.count, 0);
    // Creator recovery cannot silently restore access to a former member.
    const ticket = await api(
        owner,
        "/tickets",
        "POST",
        {
            workspaceId: space.id,
            title: "Recover this",
            assignees: [owner.id, member.id],
            tags: ["keep"],
        },
        201,
    );
    assert.ok(ticket.id);
    await api(
        owner,
        "/tickets/" + ticket.id + "/comments",
        "POST",
        {
            body: "Keep my comment",
            parentId: null,
        },
        201,
    );
    await api(owner, "/tickets/" + ticket.id, "DELETE");
    assert.equal((await api(owner, d + "/trash")).data.rows[0].id, ticket.id);
    assert.equal((await api(member, d + "/trash")).data.rows.length, 0);
    await api(member, d + "/trash/" + ticket.id + "/restore", "POST", {}, 404);
    await api(owner, w + "/members/" + member.id, "DELETE");
    await new Promise((r) => setTimeout(r, 10));
    await api(owner, w + "/members", "POST", { handle: member.handle }, 201);
    const restored = (await api(owner, d + "/trash/" + ticket.id + "/restore", "POST")).data;
    assert.deepEqual(restored.assignees, [owner.id]);
    assert.deepEqual(restored.tags, ["keep"]);
    await api(member, "/tickets/" + ticket.id, "GET", undefined, 404);
    assert.equal((await api(owner, d + "/trash")).data.rows.length, 0);
    assert.equal(
        (await api(owner, "/history/" + ticket.id)).data.entries[0].action,
        "Restored ticket",
    );
    const [comments] = await pool.execute(
        "SELECT body FROM ticket_comments WHERE ticket_id=? AND deleted_at IS NULL",
        [ticket.id],
    );
    assert.ok(comments.length);
    await api(owner, w, "PATCH", { name: "Production renamed" });
    await api(owner, w + "/members/" + member.id, "PATCH", { role: "admin" });
    await api(owner, "/experience/workload/" + space.id + "/capacity/" + member.id, "PUT", {
        dailyMinutes: 300,
    });
    const audit = (await api(owner, d + "/audit")).data.rows.map((r) => r.action);
    for (const action of [
        "space_created",
        "space_renamed",
        "member_added",
        "member_removed",
        "role_changed",
        "capacity_changed",
    ])
        assert.ok(audit.includes(action), action);
    assert.equal((await api(member, d + "/audit")).data.rows.length, audit.length);
    await api(viewer, d + "/audit", "GET", undefined, 403);
    await api(outsider, d + "/audit", "GET", undefined, 403);
    // Create two more independent sessions for the owner.
    async function another() {
        const id = randomUUID(),
            token = randomBytes(32).toString("hex");
        await pool.execute(
            "INSERT INTO user_sessions (id,user_id,token_hash,expires_at) VALUES (?,?,?,DATE_ADD(NOW(),INTERVAL 1 HOUR))",
            [id, owner.id, createHash("sha256").update(token).digest("hex")],
        );
        return { id, cookie: "tm_session=" + token };
    }
    const other = await another(),
        third = await another();
    const authHeaders = {
        Origin: process.env.APP_PUBLIC_URL || "http://localhost:5173",
        "X-TM-Request": "auth",
    };
    const sessions = (await api(owner, "/auth/sessions")).data;
    assert.equal(sessions.length, 3);
    assert.equal(sessions.filter((s) => s.isCurrent).length, 1);
    assert.ok(sessions.every((s) => !("tokenHash" in s) && !("token_hash" in s)));
    await api(member, "/auth/sessions/" + other.id, "DELETE", {}, 404, authHeaders);
    await api(owner, "/auth/sessions/" + other.id, "DELETE", {}, 403, {
        ...authHeaders,
        Origin: "https://wrong.invalid",
    });
    await api(owner, "/auth/sessions/" + other.id, "DELETE", {}, 200, authHeaders);
    await api(other, "/auth/sessions", "GET", undefined, 401);
    assert.equal(
        (await api(owner, "/auth/sessions/revoke-others", "POST", {}, 200, authHeaders)).data.count,
        1,
    );
    await api(third, "/auth/sessions", "GET", undefined, 401);
    assert.equal((await api(owner, "/auth/sessions")).data.length, 1);
});
