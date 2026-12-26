import assert from "node:assert/strict";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { app } from "../dist/App.js";
import { parseCreate } from "../dist/modules/tickets/TicketValidation.js";

let server;
let baseUrl;
before(async () => {
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    baseUrl = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server?.close());

test("health is public", async () => {
    const response = await fetch(baseUrl + "/health");
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, "ok");
});

// These requests must be rejected before a database connection is needed.
for (const [method, path] of [
    ["GET", "/tickets"],
    ["GET", "/tickets/123"],
    ["POST", "/tickets"],
    ["DELETE", "/tickets/123"],
    ["GET", "/schedule?from=2026-12-01&to=2026-12-31"],
    ["GET", "/notifications"],
    ["PATCH", "/notifications/123"],
    ["PATCH", "/notifications/clear-all"],
    ["PATCH", "/notifications/undo-clear-all"],
]) {
    test(`${method} ${path} requires a session`, async () => {
        const response = await fetch(baseUrl + path, { method });
        assert.equal(response.status, 401);
        assert.deepEqual(await response.json(), { message: "Session required" });
    });
}

for (const [reason, headers] of [
    ["missing application header", {}],
    ["untrusted origin", { Origin: "https://example.invalid", "X-TM-Request": "notifications" }],
    ["non-JSON body", { "Content-Type": "text/plain", "X-TM-Request": "notifications" }],
]) {
    test(`refuses notification cookie writes with ${reason}`, async () => {
        const response = await fetch(baseUrl + "/notifications/clear-all", {
            method: "PATCH",
            headers: {
                Cookie: "tm_session=unused",
                Origin: new URL(baseUrl).origin,
                "Content-Type": "application/json",
                ...headers,
            },
            body: "{}",
        });
        assert.equal(response.status, 403);
    });
}

test("notification cookie support does not authorize ticket writes", async () => {
    const response = await fetch(baseUrl + "/tickets", {
        method: "POST",
        headers: {
            Cookie: "tm_session=unused",
            Origin: new URL(baseUrl).origin,
            "Content-Type": "application/json",
            "X-TM-Request": "notifications",
        },
        body: "{}",
    });
    assert.equal(response.status, 401);
});

test("malformed JSON gets a client error", async () => {
    const response = await fetch(baseUrl + "/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{",
    });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { message: "Invalid request body" });
});

test("unknown API path returns a JSON 404", async () => {
    const response = await fetch(baseUrl + "/missing");
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { message: "API endpoint not found" });
});

const input = { workspaceId: "c5830cae-8224-4134-b933-e43aa3117ee7", title: "  Fix layout  " };
test("ticket defaults and date conversion follow the MySQL schema", () => {
    const ticket = parseCreate({
        ...input,
        startDate: "2028-02-01",
        endDate: "2028-02-29",
        estimate: 1.5,
    });
    assert.equal(ticket.title, "Fix layout");
    assert.equal(ticket.status, "open");
    assert.equal(ticket.priority, "normal");
    assert.equal(ticket.minutes, 90);
    assert.equal(ticket.startDate, "2028-02-01");
    assert.equal(ticket.deadline, "2028-02-29 23:59:59.999");
});

test("invalid dates and negative estimates are rejected before creating a ticket", () => {
    for (const invalid of [
        { endDate: "2026-02-29" },
        { startDate: "2028-03-01", endDate: "2028-02-29" },
        { estimate: -1 },
        { title: "  " },
    ]) {
        assert.throws(() => parseCreate({ ...input, ...invalid }), { status: 400 });
    }
});

test("auth rejects unauthenticated profile access", async () => {
    const response = await fetch(baseUrl + "/auth/me");
    assert.equal(response.status, 401);
});

test("auth rejects cross-origin and unmarked cookie mutations before DB", async () => {
    const origin = process.env.APP_PUBLIC_URL ?? "http://localhost:5173";
    for (const headers of [
        { Origin: origin, "Content-Type": "application/json" },
        {
            Origin: "https://evil.invalid",
            "Content-Type": "application/json",
            "X-TM-Request": "auth",
        },
    ]) {
        const response = await fetch(baseUrl + "/auth/login", {
            method: "POST",
            headers,
            body: "{}",
        });
        assert.equal(response.status, 403);
    }
});

test("auth validates registration and profile mutations before DB", async () => {
    const headers = {
        Origin: process.env.APP_PUBLIC_URL ?? "http://localhost:5173",
        "Content-Type": "application/json",
        "X-TM-Request": "auth",
    };
    const registration = await fetch(baseUrl + "/auth/register", {
        method: "POST",
        headers,
        body: JSON.stringify({
            email: "tester@example.invalid",
            username: "tester",
            fullName: "Tester",
            password: "short",
        }),
    });
    assert.equal(registration.status, 400);
    const profile = await fetch(baseUrl + "/auth/profile", {
        method: "PATCH",
        headers,
        body: "{}",
    });
    assert.equal(profile.status, 401);
});
