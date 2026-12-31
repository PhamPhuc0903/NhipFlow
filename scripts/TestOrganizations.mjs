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
    spaces = [],
    organizations = [];
before(async () => {
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
    for (const id of spaces) await pool.execute("DELETE FROM workspaces WHERE id = ?", [id]);
    for (const id of organizations)
        await pool.execute("DELETE FROM organizations WHERE id = ?", [id]);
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

async function createOrg(user, name) {
    const { data } = await api(user, "/organizations", "POST", { name }, 201);
    organizations.push(data.id);
    return data;
}
async function createSpace(user, name, organizationId) {
    const { data } = await api(user, "/workspaces", "POST", { name, organizationId }, 201);
    spaces.push(data.id);
    return data;
}
const invite = (actor, org, user, role = "member") =>
    api(actor, `/organizations/${org}/members`, "POST", { handle: user.handle, role }, 201);
const addToSpace = (actor, space, user, role = "member", status = 201) =>
    api(actor, `/workspaces/${space}/members`, "POST", { handle: user.handle, role }, status);

test("Organizations isolate membership, resource visibility and manager permissions", async () => {
    const owner = await account("Organization owner"),
        admin = await account("Organization admin"),
        member = await account("Organization member"),
        outsider = await account("Other organization owner");
    const alpha = await createOrg(owner, "Alpha QA");
    const beta = await createOrg(outsider, "Beta QA");
    const a = "/organizations/" + alpha.id;
    const secret = "Tenant private " + randomBytes(8).toString("hex");
    assert.deepEqual(
        (await api(owner, "/organizations")).data.map((o) => o.id),
        [alpha.id],
    );
    assert.deepEqual(
        (await api(outsider, "/organizations")).data.map((o) => o.id),
        [beta.id],
    );
    await api(outsider, a + "/members", "GET", undefined, 403);
    await api(outsider, a, "PATCH", { name: "wrong" }, 403);
    await api(
        outsider,
        "/workspaces",
        "POST",
        { name: "Cross tenant", organizationId: alpha.id },
        403,
    );
    await invite(owner, alpha.id, admin, "admin");
    await invite(admin, alpha.id, member);
    await api(admin, a + "/members/" + member.id, "PATCH", { role: "admin" }, 403);
    await api(member, a + "/members", "POST", { handle: outsider.handle }, 403);
    await api(
        member,
        "/workspaces",
        "POST",
        { name: "Member blocked", organizationId: alpha.id },
        403,
    );
    const team = await createSpace(admin, "Alpha delivery", alpha.id);
    const other = await createSpace(outsider, "Beta delivery", beta.id);
    const w = "/workspaces/" + team.id;
    assert.equal(team.organizationId, alpha.id);
    assert.equal(other.organizationId, beta.id);
    // Organization ownership must not confer access to another member's Space.
    assert.equal(
        (await api(owner, "/workspaces")).data.some((s) => s.id === team.id),
        false,
    );
    await api(owner, w + "/members", "GET", undefined, 403);
    await addToSpace(admin, team.id, outsider, "member", 403);
    await addToSpace(admin, team.id, member);
    const ticket = await api(
        member,
        "/tickets",
        "POST",
        { workspaceId: team.id, title: secret },
        201,
    );
    const { data: page } = await api(
        member,
        "/pages",
        "POST",
        { spaceId: team.id, title: secret },
        201,
    );
    await api(outsider, "/tickets/" + ticket.id, "GET", undefined, 404);
    await api(outsider, "/pages/" + page.id, "GET", undefined, 404);
    await api(outsider, "/tickets", "POST", { workspaceId: team.id, title: "Unauthorized" }, 403);
    await api(owner, "/tickets/" + ticket.id, "GET", undefined, 404);
    assert.equal(
        JSON.stringify(
            (await api(outsider, "/experience/search?q=" + encodeURIComponent(secret))).data,
        ).includes(secret),
        false,
    );
    assert.equal(
        JSON.stringify(
            (await api(member, "/experience/search?q=" + encodeURIComponent(secret))).data,
        ).includes(secret),
        true,
    );
    await api(owner, a + "/members/" + member.id, "DELETE", undefined, 409);
    await api(admin, w + "/members/" + member.id, "DELETE");
    // Most important: authorship alone must no longer grant managed Space reads.
    await api(member, "/tickets/" + ticket.id, "GET", undefined, 404);
    await api(member, "/pages/" + page.id, "GET", undefined, 404);
    assert.equal(
        JSON.stringify(
            (await api(member, "/experience/search?q=" + encodeURIComponent(secret))).data,
        ).includes(secret),
        false,
    );
    await api(owner, a + "/members/" + member.id, "DELETE");
    await api(member, a + "/members", "GET", undefined, 403);
    await addToSpace(admin, team.id, member, "member", 403);
    await api(owner, a + "/members/" + admin.id, "DELETE", undefined, 409);
    await api(owner, a, "DELETE", undefined, 409);
    await api(owner, a + "/members/" + owner.id, "DELETE", undefined, 403);
});

test("Legacy Spaces are preserved; owner adoption requires all existing memberships", async () => {
    const owner = await account("Legacy owner"),
        member = await account("Legacy member"),
        outsider = await account("Legacy outsider");
    const legacy = await createSpace(owner, "Existing independent Space");
    assert.equal(legacy.organizationId, null);
    await addToSpace(owner, legacy.id, member);
    const ticket = await api(
        owner,
        "/tickets",
        "POST",
        { workspaceId: legacy.id, title: "Keep existing ticket" },
        201,
    );
    const org = await createOrg(owner, "Adoption QA");
    const path = "/organizations/" + org.id;
    await api(outsider, path + "/spaces", "POST", { spaceId: legacy.id }, 403);
    await api(owner, path + "/spaces", "POST", { spaceId: legacy.id }, 409);
    await invite(owner, org.id, member);
    await api(owner, path + "/spaces", "POST", { spaceId: legacy.id });
    assert.equal(
        (await api(owner, "/workspaces")).data.find((s) => s.id === legacy.id).organizationId,
        org.id,
    );
    assert.equal((await api(owner, "/tickets/" + ticket.id)).data.title, "Keep existing ticket");
    await api(owner, path + "/spaces", "POST", { spaceId: legacy.id }, 409);
    await addToSpace(owner, legacy.id, outsider, "viewer", 403);
    const empty = await createOrg(owner, "Empty organization");
    await api(owner, "/organizations/" + empty.id, "DELETE");
    assert.equal(
        (await api(owner, "/organizations")).data.some((o) => o.id === empty.id),
        false,
    );
});
