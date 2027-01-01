import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { createServer } from "node:net";
import { deliverPortalEmail } from "../apps/backend/dist/modules/portal/PortalEmailWorker.js";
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
let server, base, smtp;
const mails = [];
let rejectMail = false;
const ids = [],
    spaces = [],
    organizations = [];
before(async () => {
    // Never contact a real provider, even if a developer has SMTP or Resend configured.
    smtp = createServer((socket) => {
        socket.setEncoding("utf8");
        socket.write("220 localhost test SMTP\r\n");
        let pending = "",
            data = false,
            body = "";
        socket.on("data", (chunk) => {
            pending += chunk;
            while (pending.includes("\r\n")) {
                const i = pending.indexOf("\r\n"),
                    line = pending.slice(0, i);
                pending = pending.slice(i + 2);
                if (data) {
                    if (line === ".") {
                        data = false;
                        mails.push(body);
                        body = "";
                        socket.write("250 accepted\r\n");
                    } else body += line + "\r\n";
                } else if (/^EHLO|^HELO/i.test(line)) socket.write("250 localhost\r\n");
                else if (/^MAIL FROM/i.test(line))
                    socket.write(rejectMail ? "550 rejected\r\n" : "250 OK\r\n");
                else if (/^RCPT TO/i.test(line)) socket.write("250 OK\r\n");
                else if (line === "DATA") {
                    data = true;
                    socket.write("354 end with dot\r\n");
                } else if (line === "QUIT") {
                    socket.end("221 bye\r\n");
                } else socket.write("250 OK\r\n");
            }
        });
    });
    smtp.listen(0, "127.0.0.1");
    await once(smtp, "listening");
    Object.assign(process.env, {
        RESEND_API_KEY: "",
        SMTP_HOST: "127.0.0.1",
        SMTP_PORT: String(smtp.address().port),
        SMTP_USER: "",
        SMTP_PASSWORD: "",
        SMTP_SECURE: "false",
        SMTP_REQUIRE_TLS: "false",
    });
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
    smtp?.close();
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
    return {
        id,
        handle: suffix,
        email: suffix + "@example.invalid",
        cookie: "tm_session=" + token,
    };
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

async function space(owner, name) {
    const { data } = await api(owner, "/workspaces", "POST", { name }, 201);
    spaces.push(data.id);
    return data.id;
}
const portal = (s) => "/portal/spaces/" + s;
const forms = (s) => "/requests/spaces/" + s + "/forms";
const queue = (s) => "/requests/spaces/" + s + "/queue";
const member = (owner, s, u, role = "member") =>
    api(owner, "/workspaces/" + s + "/members", "POST", { handle: u.handle, role }, 201);
const invite = (owner, s, u) =>
    api(owner, portal(s) + "/admin/customers", "POST", { handle: u.handle }, 201);
const form = async (owner, s, reviewer, approver) =>
    (
        await api(
            owner,
            forms(s),
            "POST",
            {
                name: "Software access",
                description: "Request a license",
                reviewerId: reviewer.id,
                priority: "normal",
                enabled: true,
                fields: [],
                governance: {
                    approverIds: approver ? [approver.id] : [],
                    sla: {
                        responseMinutes: 60,
                        resolutionMinutes: 120,
                        warningMinutes: 15,
                        calendar: null,
                        escalationUserId: null,
                    },
                },
            },
            201,
        )
    ).data;
const publish = (owner, s, f, published = true) =>
    api(owner, portal(s) + "/admin/forms/" + f.id, "PATCH", { published });
const submit = (c, s, f, input, status = 201) =>
    api(c, portal(s) + "/services/" + f.id + "/submit", "POST", input, status);

function lastMail() {
    return mails
        .at(-1)
        ?.replace(/=\r?\n/g, "")
        .replace(/=3D/g, "=");
}
function invitationToken() {
    const token = lastMail()?.match(/#invite=([0-9a-f]{64})/)?.[1];
    assert.ok(token, "Email contains the one-time invitation link");
    return token;
}
test("Email invite is scoped, hashed, expiring, revocable and single-use", async () => {
    const owner = await account("Owner"),
        customer = await account("Customer"),
        other = await account("Other");
    const s = await space(owner, "Invitations"),
        cross = await space(other, "Other space");
    const path = portal(s) + "/admin/invitations",
        accept = "/portal/invitations/accept";
    await api(customer, path, "POST", { email: customer.email }, 403);
    await api(owner, path, "POST", { email: "not,email" }, 400);
    await api(owner, path, "POST", { email: customer.email }, 201);
    const token = invitationToken(),
        pending = (await api(owner, path)).data.items[0];
    assert.equal(pending.state, "pending");
    assert.ok(!JSON.stringify(pending).includes(token));
    const [[stored]] = await pool.execute("SELECT token_hash FROM portal_invites WHERE id=?", [
        pending.id,
    ]);
    assert.equal(stored.token_hash, createHash("sha256").update(token).digest("hex"));
    await api(other, portal(cross) + "/admin/invitations/" + pending.id, "DELETE", undefined, 404);
    await api(other, accept, "POST", { token }, 403);
    await api(customer, portal(s) + "/catalog", "GET", undefined, 403);
    await api(owner, path + "/" + pending.id, "DELETE");
    await api(customer, accept, "POST", { token }, 404);
    await api(owner, path, "POST", { email: customer.email }, 201);
    const expired = invitationToken();
    await pool.execute(
        "UPDATE portal_invites SET expires_at=DATE_SUB(NOW(3),INTERVAL 1 SECOND) WHERE token_hash=?",
        [createHash("sha256").update(expired).digest("hex")],
    );
    await api(customer, accept, "POST", { token: expired }, 404);
    await api(owner, path, "POST", { email: customer.email }, 201);
    const valid = invitationToken();
    assert.equal((await api(customer, accept, "POST", { token: valid })).data.spaceId, s);
    await api(customer, accept, "POST", { token: valid }, 404);
    assert.deepEqual((await api(customer, "/workspaces")).data, []);
    await api(customer, portal(s) + "/catalog");
    await api(owner, path, "POST", { email: customer.email }, 409);
    rejectMail = true;
    try {
        await api(owner, path, "POST", { email: other.email }, 502);
    } finally {
        rejectMail = false;
    }
    const failed = (await api(owner, path)).data.items.find((i) => i.email === other.email);
    assert.equal(failed.state, "revoked");
});

async function fileCall(user, path, method = "GET", data, expected = 200, name = "sample.txt") {
    const response = await fetch(base + "/api" + path, {
        method,
        headers: {
            Cookie: user.cookie,
            Origin: base,
            "X-TM-Request": "tickets",
            ...(method === "POST"
                ? {
                      "Content-Type": "application/octet-stream",
                      "X-TM-Filename": encodeURIComponent(name),
                  }
                : method === "DELETE"
                  ? { "Content-Type": "application/json" }
                  : {}),
        },
        body: method === "POST" ? data : method === "DELETE" ? "{}" : undefined,
    });
    assert.equal(
        response.status,
        expected,
        path +
            " " +
            method +
            " " +
            (await response
                .clone()
                .text()
                .catch(() => "")),
    );
    return response;
}
test("Customer updates, email preferences, saved replies and shared file ACLs", async () => {
    const owner = await account("Agent"),
        customer = await account("Customer"),
        other = await account("Other"),
        approver = await account("Approver"),
        viewer = await account("Viewer");
    const s = await space(owner, "Communication");
    await member(owner, s, approver);
    await member(owner, s, viewer, "viewer");
    await invite(owner, s, customer);
    await invite(owner, s, other);
    const f = await form(owner, s, owner, approver);
    await publish(owner, s, f);
    const inbox = portal(s) + "/inbox",
        prefs = portal(s) + "/preferences",
        templates = portal(s) + "/admin/templates";
    await api(customer, prefs, "PATCH", { emailEnabled: true });
    const payload = {
        requestKey: randomUUID(),
        revision: f.revision,
        title: "Public title",
        description: "Customer description",
        answers: {},
    };
    const created = (await submit(customer, s, f, payload)).data;
    await submit(customer, s, f, payload, 200);
    const request = created.id,
        task = (await api(owner, queue(s) + "/" + request)).data.ticketId;
    let events = (await api(customer, inbox)).data;
    assert.equal(events.unread, 1);
    assert.equal(events.items[0].kind, "received");
    assert.equal((await api(other, inbox)).data.unread, 0);
    await api(other, inbox + "/read", "POST", { id: events.items[0].id });
    assert.equal((await api(customer, inbox)).data.unread, 1);
    assert.equal(await deliverPortalEmail(), true);
    assert.ok(lastMail().includes("/portal?space=" + s + "&request=" + request));
    assert.ok(!lastMail().includes("Public title"));
    assert.ok(!lastMail().includes(task));
    await api(customer, inbox + "/read", "POST", { id: events.items[0].id });
    assert.equal((await api(customer, inbox)).data.unread, 0);
    await api(viewer, templates, "POST", { title: "Greeting", body: "Thank you" }, 403);
    await api(owner, templates, "POST", { title: "Greeting", body: "Thank you" }, 201);
    const [template] = (await api(owner, templates)).data;
    await api(owner, templates + "/" + template.id, "PUT", {
        title: "Welcome",
        body: "Thank you for contacting us",
        revision: template.revision,
    });
    await api(
        owner,
        templates + "/" + template.id,
        "PUT",
        { title: "Conflict", body: "Old", revision: template.revision },
        409,
    );
    assert.equal(
        (await api(owner, portal(s) + "/agent/" + request + "/templates")).data[0].title,
        "Welcome",
    );
    await api(customer, portal(s) + "/agent/" + request + "/templates", "GET", undefined, 403);
    await api(
        owner,
        portal(s) + "/agent/" + request + "/replies",
        "POST",
        { body: "Support update SECRET MESSAGE" },
        201,
    );
    rejectMail = true;
    try {
        for (let attempt = 0; attempt < 3; attempt++)
            assert.equal(await deliverPortalEmail(), true);
    } finally {
        rejectMail = false;
    }
    const [[failedDelivery]] = await pool.execute(
        "SELECT email_state,attempts FROM portal_events WHERE request_id=? AND kind='reply'",
        [request],
    );
    assert.equal(failedDelivery.email_state, "failed");
    assert.equal(Number(failedDelivery.attempts), 3);
    await api(owner, queue(s) + "/" + request, "PATCH", { reviewed: true });
    await api(approver, queue(s) + "/" + request + "/decision", "POST", {
        step: 0,
        decision: "approved",
        comment: "PRIVATE APPROVAL NOTE",
    });
    await api(owner, "/tickets/" + task, "PATCH", { status: "in progress" });
    await api(owner, "/tickets/" + task, "PATCH", { status: "completed" });
    const cf = "/portal-files/spaces/" + s + "/customer/" + request,
        af = "/portal-files/spaces/" + s + "/agent/" + request;
    await fileCall(other, cf, "GET", undefined, 404);
    await fileCall(customer, af, "GET", undefined, 403);
    await fileCall(customer, cf, "POST", Buffer.from("malicious"), 415, "page.html");
    await fileCall(customer, cf, "POST", Buffer.from("fake image"), 415, "photo.png");
    const bytes = Buffer.from("customer log");
    const cfile = (await (await fileCall(customer, cf, "POST", bytes, 201)).json()).data[0];
    const afile = (
        await (
            await fileCall(owner, af, "POST", Buffer.from("support file"), 201, "response.txt")
        ).json()
    ).data.find((r) => r.author === "agent");
    assert.ok(afile);
    const download = await fileCall(owner, af + "/" + cfile.id);
    assert.equal(download.headers.get("content-type"), "application/octet-stream");
    assert.match(download.headers.get("content-disposition"), /attachment/);
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), bytes);
    await fileCall(other, cf + "/" + cfile.id, "GET", undefined, 404);
    await fileCall(customer, cf + "/" + afile.id, "DELETE", undefined, 403);
    await fileCall(customer, cf + "/" + cfile.id, "DELETE", undefined, 200);
    assert.equal((await (await fileCall(customer, cf)).json()).data.length, 1);
    for (let i = 0; i < 8; i++)
        await fileCall(customer, cf, "POST", Buffer.from("log"), 201, "log-" + i + ".txt");
    const concurrent = await Promise.all(
        [0, 1].map((i) =>
            fetch(base + "/api" + cf, {
                method: "POST",
                headers: {
                    Cookie: customer.cookie,
                    Origin: base,
                    "X-TM-Request": "tickets",
                    "Content-Type": "application/octet-stream",
                    "X-TM-Filename": "last-" + i + ".txt",
                },
                body: Buffer.from("log"),
            }).then((r) => r.status),
        ),
    );
    assert.deepEqual(concurrent.sort(), [201, 409]);
    assert.equal((await (await fileCall(customer, cf)).json()).data.length, 10);

    // Portal files are not returned by the internal attachments API.
    assert.deepEqual((await api(owner, "/attachments/" + task)).data, []);
    events = (await api(customer, inbox)).data;
    for (const kind of ["reply", "reviewed", "approved", "progress", "resolved", "attachment"])
        assert.ok(
            events.items.some((e) => e.kind === kind),
            kind,
        );
    assert.ok(!JSON.stringify(events).includes("SECRET MESSAGE"));
    assert.ok(!JSON.stringify(events).includes("PRIVATE APPROVAL NOTE"));
    await api(customer, prefs, "PATCH", { emailEnabled: false });
    const [[pending]] = await pool.execute(
        "SELECT COUNT(*) n FROM portal_events WHERE request_id=? AND email_state='pending'",
        [request],
    );
    assert.equal(Number(pending.n), 0);
    await api(customer, inbox + "/read", "POST", { id: null });
    assert.equal((await api(customer, inbox)).data.unread, 0);
    await api(owner, templates + "/" + template.id, "DELETE");
    await api(owner, portal(s) + "/admin/customers/" + customer.id, "PATCH", { enabled: false });
    await fileCall(customer, cf, "GET", undefined, 403);
    await api(customer, inbox, "GET", undefined, 403);
});
