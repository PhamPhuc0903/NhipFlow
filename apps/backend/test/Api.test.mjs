import assert from "node:assert/strict";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { app } from "../dist/App.js";
import { releaseCommit } from "../dist/ReleaseInfo.js";
import { parseCreate } from "../dist/modules/tickets/TicketValidation.js";
import { nextOccurrence } from "../dist/modules/workflows/RecurringWorker.js";
import { mapGoogleEvent, monthRange } from "../dist/modules/google/GoogleEvents.js";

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

test("version exposes the compiled release identity without caching", async () => {
    const response = await fetch(baseUrl + "/version");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { commit: releaseCommit });
});

// These requests must be rejected before a database connection is needed.
for (const [method, path] of [
    ["GET", "/workflows/123"],
    ["POST", "/workflows/123/recurring"],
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

test("Google OAuth uses a one-time browser-bound state and PKCE", async () => {
    const previous = [process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET];
    try {
        delete process.env.GOOGLE_CLIENT_ID;
        delete process.env.GOOGLE_CLIENT_SECRET;
        const headers = {
            Origin: process.env.APP_PUBLIC_URL ?? "http://localhost:5173",
            "Content-Type": "application/json",
            "X-TM-Request": "auth",
        };
        assert.deepEqual(await (await fetch(baseUrl + "/google/status")).json(), {
            enabled: false,
        });
        assert.equal(
            (await fetch(baseUrl + "/google/login", { method: "POST", headers, body: "{}" }))
                .status,
            503,
        );
        process.env.GOOGLE_CLIENT_ID = "test-client";
        process.env.GOOGLE_CLIENT_SECRET = "test-secret";
        const start = await fetch(baseUrl + "/google/login", {
            method: "POST",
            headers,
            body: "{}",
        });
        assert.equal(start.status, 200);
        const url = new URL((await start.json()).url);
        assert.equal(url.origin, "https://accounts.google.com");
        assert.equal(url.searchParams.get("code_challenge_method"), "S256");
        assert.ok(url.searchParams.get("code_challenge"));
        const state = url.searchParams.get("state");
        assert.ok(state);
        const browser = start.headers.getSetCookie()[0].split(";")[0];
        const callback = baseUrl + "/google/callback?error=access_denied&state=" + state;
        assert.equal((await fetch(callback, { redirect: "manual" })).status, 400);
        const cancelled = await fetch(callback, {
            headers: { Cookie: browser },
            redirect: "manual",
        });
        assert.equal(cancelled.status, 303);
        assert.equal(
            new URL(cancelled.headers.get("location")).searchParams.get("google"),
            "cancelled",
        );
        assert.equal(
            (await fetch(callback, { headers: { Cookie: browser }, redirect: "manual" })).status,
            400,
        );
        assert.equal(
            (
                await fetch(baseUrl + "/google/calendar", {
                    method: "POST",
                    headers,
                    body: '{"month":"2028-02"}',
                })
            ).status,
            401,
        );
    } finally {
        for (const [i, key] of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"].entries()) {
            if (previous[i] === undefined) delete process.env[key];
            else process.env[key] = previous[i];
        }
    }
});

test("Google event conversion handles exclusive all-day end, local timezone and identity", () => {
    const item = {
        id: "a",
        summary: "Test",
        start: { date: "2028-02-28" },
        end: { date: "2028-03-01" },
    };
    const allDay = mapGoogleEvent(item, "subject");
    assert.equal(allDay.startsAt, "2028-02-28 00:00:00");
    assert.equal(allDay.endsAt, "2028-02-29 23:59:59");
    assert.notEqual(allDay.externalId, mapGoogleEvent(item, "other").externalId);
    assert.equal(mapGoogleEvent({ ...item, status: "cancelled" }, "subject"), null);
    const timed = mapGoogleEvent(
        {
            id: "b",
            start: { dateTime: "2028-02-28T20:00:00Z" },
            end: { dateTime: "2028-02-28T21:00:00Z" },
        },
        "subject",
    );
    assert.equal(timed.startsAt, "2028-02-29 03:00:00");
    assert.equal(timed.endsAt, "2028-02-29 04:00:00");
    assert.equal(monthRange("2028-12").timeMax, "2029-01-01T00:00:00+07:00");
    assert.throws(() => monthRange("2028-13"));
});

test("monthly recurrence preserves the original day in short months", () => {
    assert.equal(nextOccurrence("2027-01-31", "2027-01-31", "monthly", 31), "2027-02-28");
    assert.equal(nextOccurrence("2027-02-28", "2027-02-28", "monthly", 31), "2027-03-31");
    assert.equal(nextOccurrence("2028-01-31", "2028-01-31", "monthly", 31), "2028-02-29");
});

test("HTTPS email provider sends and rejects safely without an SMTP server", async (t) => {
    const { mailConfigured, sendMail } = await import("../dist/modules/mail/MailService.js");
    const original = { key: process.env.RESEND_API_KEY, from: process.env.MAIL_FROM };
    t.after(() => {
        for (const [name, value] of [
            ["RESEND_API_KEY", original.key],
            ["MAIL_FROM", original.from],
        ]) {
            if (value === undefined) delete process.env[name];
            else process.env[name] = value;
        }
    });
    process.env.RESEND_API_KEY = "test-not-a-real-key";
    process.env.MAIL_FROM = "Ticket Management <sender@example.invalid>";
    const receiver = { to: "user@example.invalid", subject: "Test", text: "Notification" };
    const mock = t.mock.method(globalThis, "fetch", async (url, options) => {
        assert.equal(url, "https://api.resend.com/emails");
        assert.equal(options.method, "POST");
        assert.equal(options.headers.Authorization, "Bearer test-not-a-real-key");
        assert.equal(options.headers["Idempotency-Key"], "outbox/test-id");
        assert.equal(options.redirect, "error");
        assert.deepEqual(JSON.parse(options.body), {
            from: process.env.MAIL_FROM,
            to: [receiver.to],
            subject: receiver.subject,
            text: receiver.text,
        });
        return new Response("{}", { status: 200 });
    });
    assert.equal(mailConfigured(), true);
    await sendMail({ ...receiver, idempotencyKey: "outbox/test-id" });
    assert.equal(mock.mock.callCount(), 1);
    mock.mock.mockImplementation(async () => new Response("secret details", { status: 429 }));
    await assert.rejects(sendMail(receiver), /Email provider rejected the request \(429\)/);
});
