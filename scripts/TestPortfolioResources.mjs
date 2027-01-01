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

const route = (org) => "/portfolio/organizations/" + org;
const fields = (overrides = {}) => ({
    name: "Product delivery",
    description: "Shared planning overview",
    status: "active",
    health: "on_track",
    leadId: null,
    targetDate: "2027-03-31",
    ...overrides,
});
const get = async (user, org, id, code = 200) =>
    (await api(user, route(org) + "/portfolios/" + id, "GET", undefined, code)).data;
const create = async (user, org, f, code = 201) =>
    (await api(user, route(org) + "/portfolios", "POST", f, code)).data;
const modify = async (user, org, p, path, method, input, code = 200) =>
    (
        await api(
            user,
            route(org) + "/portfolios/" + p.id + path,
            method,
            { ...input, revision: p.revision },
            code,
        )
    ).data;
const link = (user, org, p, spaceId, action = "add", code = 200) =>
    modify(user, org, p, "/projects", "POST", { spaceId, action }, code);
test("Portfolio isolation, visible-only progress, goals and milestones, optimistic revisions and archive", async () => {
    const owner = await account("Portfolio owner"),
        admin = await account("Portfolio admin"),
        member = await account("Portfolio member"),
        outsider = await account("Other tenant");
    const org = (await createOrg(owner, "Product team")).id,
        foreign = (await createOrg(outsider, "Another company")).id;
    await invite(owner, org, admin, "admin");
    await invite(owner, org, member);
    const visible = (await createSpace(owner, "Visible project", org)).id,
        hidden = (await createSpace(owner, "Confidential project", org)).id,
        other = (await createSpace(outsider, "Foreign project", foreign)).id,
        independent = (await createSpace(owner, "Independent project")).id;
    await addToSpace(owner, visible, admin, "member");
    await addToSpace(owner, visible, member);
    await api(outsider, route(org), "GET", undefined, 403);
    await create(member, org, fields(), 403);
    await create(owner, org, fields({ leadId: outsider.id }), 400);
    let p = await create(owner, org, fields({ leadId: admin.id }));
    await create(owner, org, fields(), 409);
    await link(admin, org, p, visible, "add", 403);
    await link(owner, org, p, other, "add", 404);
    await link(owner, org, p, independent, "add", 404);
    const old = p;
    p = await link(owner, org, p, visible);
    await link(owner, org, old, hidden, "add", 409);
    await link(owner, org, p, visible, "add", 409);
    p = await link(owner, org, p, hidden);
    await api(
        owner,
        "/tickets",
        "POST",
        {
            workspaceId: visible,
            title: "Member-visible work",
            assignees: [member.id],
            status: "done",
            endDate: "2027-01-01",
        },
        201,
    );
    await api(owner, "/tickets", "POST", { workspaceId: visible, title: "Private task" }, 201);
    await api(
        owner,
        "/tickets",
        "POST",
        { workspaceId: hidden, title: "Hidden project task" },
        201,
    );
    const memberDetail = await get(member, org, p.id);
    assert.equal(memberDetail.projects.length, 1);
    assert.equal(memberDetail.total, 1);
    assert.equal(memberDetail.completed, 1);
    assert.ok(!JSON.stringify(memberDetail).includes(hidden));
    assert.ok(!JSON.stringify(memberDetail).includes("Confidential project"));
    const ownerDetail = await get(owner, org, p.id);
    assert.equal(ownerDetail.total, 3);
    assert.equal((await api(member, route(org))).data.portfolios[0].projects, 1);
    assert.equal((await api(member, route(org))).data.portfolios[0].total, 1);
    await get(owner, foreign, p.id, 403);
    await get(outsider, foreign, p.id, 404);
    p = await modify(
        owner,
        org,
        p,
        "/goals",
        "POST",
        {
            title: "Complete rollout",
            unit: "sites",
            target: 10,
            current: 4,
            targetDate: "2027-03-01",
        },
        201,
    );
    assert.equal(p.goals[0].current, 4);
    const goal = p.goals[0].id;
    await modify(
        owner,
        org,
        p,
        "/goals/" + goal,
        "PATCH",
        { title: "Complete rollout", unit: "sites", target: 0, current: 4 },
        400,
    );
    p = await modify(owner, org, p, "/goals/" + goal, "PATCH", {
        title: "Complete rollout",
        unit: "sites",
        target: 10,
        current: 11.5,
        targetDate: "2027-03-01",
    });
    assert.equal(p.achievedGoals, 1);
    p = await modify(
        owner,
        org,
        p,
        "/milestones",
        "POST",
        { title: "Pilot completion", dueDate: "2027-01-20", status: "planned" },
        201,
    );
    const milestone = p.milestones[0].id;
    p = await modify(owner, org, p, "/milestones/" + milestone, "PATCH", {
        title: "Pilot completion",
        dueDate: "2027-01-20",
        status: "completed",
    });
    assert.equal(p.completedMilestones, 1);
    await modify(member, org, p, "/goals/" + goal, "DELETE", {}, 403);
    const another = await create(owner, org, fields({ name: "Another portfolio" }));
    await modify(owner, org, another, "/goals/" + goal, "DELETE", {}, 404);
    p = await modify(owner, org, p, "", "PATCH", fields({ status: "archived" }));
    await modify(owner, org, p, "/goals/" + goal, "DELETE", {}, 409);
    p = await modify(owner, org, p, "", "PATCH", fields({ status: "active" }));
    p = await modify(owner, org, p, "/goals/" + goal, "DELETE", {});
    assert.equal(p.goals.length, 0);
    p = await link(owner, org, p, hidden, "remove");
    assert.equal(p.projects.length, 1);
    assert.ok(p.events.length >= 5);
    const events = (await api(member, route(org) + "/portfolios/" + p.id + "/events")).data;
    assert.ok(!JSON.stringify(events).includes(hidden));
});
test("Cross-project capacity, allocation overlap and private workload, revision and role enforcement", async () => {
    const owner = await account("Resource manager"),
        member = await account("Engineer"),
        observer = await account("Observer"),
        outsider = await account("External");
    const org = (await createOrg(owner, "Planning org")).id,
        foreign = (await createOrg(outsider, "Foreign planning org")).id;
    await invite(owner, org, member);
    await invite(owner, org, observer);
    const a = (await createSpace(owner, "Project A", org)).id,
        b = (await createSpace(owner, "Project B", org)).id,
        c = (await createSpace(outsider, "Other project", foreign)).id;
    await addToSpace(owner, a, member);
    await addToSpace(owner, b, member);
    await addToSpace(owner, a, observer, "viewer");
    const r = route(org) + "/resources",
        week = "2027-01-04";
    const report = async (u) => (await api(u, r + "?start=" + week)).data;
    const allocation = {
        spaceId: a,
        memberId: member.id,
        startDate: week,
        endDate: "2027-01-08",
        dailyMinutes: 300,
        note: "Design work",
    };
    const add = async (u, f, code = 201) =>
        (await api(u, r + "/allocations", "POST", f, code)).data;
    await api(
        observer,
        r + "/capacity/" + member.id,
        "PUT",
        { revision: 0, dailyMinutes: 420 },
        403,
    );
    await api(
        owner,
        r + "/capacity/" + outsider.id,
        "PUT",
        { revision: 0, dailyMinutes: 480 },
        400,
    );
    await api(owner, r + "/capacity/" + member.id, "PUT", { revision: 0, dailyMinutes: 420 });
    await api(owner, r + "/capacity/" + member.id, "PUT", { revision: 0, dailyMinutes: 480 }, 409);
    await add(observer, allocation, 403);
    await add(owner, { ...allocation, spaceId: c }, 404);
    await add(owner, { ...allocation, memberId: observer.id }, 400);
    await add(owner, { ...allocation, dailyMinutes: 1500 }, 400);
    await add(owner, { ...allocation, endDate: "2026-12-01" }, 400);
    const first = await add(owner, allocation);
    await add(owner, { ...allocation, startDate: "2027-01-08", endDate: "2027-01-12" }, 409);
    const second = await add(owner, {
        ...allocation,
        spaceId: b,
        dailyMinutes: 180,
        note: "Hidden project allocation",
    });
    await api(
        owner,
        "/tickets",
        "POST",
        {
            workspaceId: a,
            title: "Private estimate",
            estimate: 10,
            startDate: week,
            endDate: "2027-01-08",
            assignees: [member.id],
        },
        201,
    );
    await api(
        owner,
        "/tickets",
        "POST",
        {
            workspaceId: b,
            title: "Hidden project estimate",
            estimate: 5,
            startDate: week,
            endDate: "2027-01-08",
            assignees: [member.id],
        },
        201,
    );
    await api(
        owner,
        "/tickets",
        "POST",
        {
            workspaceId: a,
            title: "Unassigned estimate",
            estimate: 5,
            startDate: week,
            endDate: "2027-01-08",
        },
        201,
    );
    let data = await report(owner);
    let row = data.rows.find((x) => x.id === member.id);
    assert.deepEqual(row.capacity, [420, 420, 420, 420, 420, 0, 0]);
    assert.deepEqual(row.allocated, [480, 480, 480, 480, 480, 0, 0]);
    assert.deepEqual(row.estimated, [180, 180, 180, 180, 180, 0, 0]);
    assert.equal(data.unassignedEstimated, 300);
    const observerData = await report(observer),
        hiddenRow = observerData.rows.find((x) => x.id === member.id);
    assert.deepEqual(hiddenRow.allocated, [300, 300, 300, 300, 300, 0, 0]);
    assert.deepEqual(hiddenRow.estimated, [0, 0, 0, 0, 0, 0, 0]);
    assert.equal(observerData.unassignedEstimated, 0);
    assert.ok(!JSON.stringify(observerData).includes("Hidden project allocation"));
    assert.ok(!JSON.stringify(observerData).includes(b));
    await api(
        observer,
        r + "/allocations/" + first.id,
        "PATCH",
        { ...allocation, revision: 1 },
        403,
    );
    const updated = (
        await api(owner, r + "/allocations/" + first.id, "PATCH", {
            ...allocation,
            dailyMinutes: 200,
            revision: first.revision,
        })
    ).data;
    await api(owner, r + "/allocations/" + first.id, "DELETE", { revision: first.revision }, 409);
    await api(owner, r + "/allocations/" + second.id, "DELETE", { revision: second.revision });
    data = await report(owner);
    row = data.rows.find((x) => x.id === member.id);
    assert.equal(row.allocated[0], 200);
    await api(owner, r + "/allocations/" + first.id, "DELETE", { revision: updated.revision });
    const responses = await Promise.all(
        [1, 2].map(() =>
            fetch(base + "/api" + r + "/allocations", {
                method: "POST",
                headers: {
                    Cookie: owner.cookie,
                    Origin: base,
                    "Content-Type": "application/json",
                    "X-TM-Request": "tickets",
                },
                body: JSON.stringify(allocation),
            }),
        ),
    );
    assert.deepEqual(responses.map((x) => x.status).sort(), [201, 409]);
    // A removed Space member is excluded from capacity allocation; a manager can remove the stale plan.
    const record = (await report(owner)).allocations[0];
    await api(owner, "/workspaces/" + a + "/members/" + member.id, "DELETE");
    const removed = await report(owner);
    assert.equal(removed.rows.find((x) => x.id === member.id).allocated[0], 0);
    assert.equal(removed.allocations.find((x) => x.id === record.id).active, false);
    await api(owner, r + "/allocations/" + record.id, "DELETE", { revision: record.revision });
});
