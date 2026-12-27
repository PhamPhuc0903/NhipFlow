// Integration test for local development only. Google responses are simulated;
// actual consent and provider configuration must be verified with real OAuth credentials.
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { app } from "../apps/backend/dist/App.js";
import { isLocalCompose } from "./NotificationFixture.mjs";
import pool from "../lib/database.js";

if (
    process.env.NODE_ENV === "production" ||
    (!isLocalCompose() && !["localhost", "127.0.0.1", "::1"].includes(process.env.DB_HOST))
) {
    throw new Error("Run against a disposable local development database.");
}

const origin = process.env.APP_PUBLIC_URL || "http://localhost:5173";
assert.match(origin, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/);
process.env.GOOGLE_CLIENT_ID = "test-client";
process.env.GOOGLE_CLIENT_SECRET = "test-secret";
const unique = randomUUID();
const realFetch = globalThis.fetch;
const profile = {
    sub: unique,
    email: unique + "@example.invalid",
    email_verified: true,
    name: "Google test",
};
globalThis.fetch = async (input, init) => {
    const url = new URL(input);
    if (url.hostname === "oauth2.googleapis.com") {
        assert.equal(init.body.get("client_secret"), "test-secret");
        assert.ok(init.body.get("code_verifier"));
        return Response.json({ access_token: "fixture-token" });
    }
    if (url.hostname === "openidconnect.googleapis.com") return Response.json(profile);
    if (url.hostname === "www.googleapis.com") {
        assert.equal(init.headers.Authorization, "Bearer fixture-token");
        assert.equal(url.searchParams.get("timeMin"), "2028-02-01T00:00:00+07:00");
        if (url.searchParams.get("pageToken") === "next")
            return Response.json({
                items: [
                    {
                        id: "two",
                        summary: "Imported all day",
                        start: { date: "2028-02-12" },
                        end: { date: "2028-02-14" },
                    },
                ],
            });
        return Response.json({
            items: [
                {
                    id: "one",
                    summary: "Imported meeting",
                    start: { dateTime: "2028-02-10T02:00:00Z" },
                    end: { dateTime: "2028-02-10T03:00:00Z" },
                },
            ],
            nextPageToken: "next",
        });
    }
    return realFetch(input, init);
};
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const base = "http://127.0.0.1:" + server.address().port + "/api";
const authHeaders = { Origin: origin, "Content-Type": "application/json", "X-TM-Request": "auth" };
const sessionCookies = (response) => response.headers.getSetCookie().map((c) => c.split(";")[0]);
async function flow(kind, session = "") {
    const start = await realFetch(base + "/google/" + kind, {
        method: "POST",
        headers: { ...authHeaders, Cookie: session },
        body: JSON.stringify({ month: "2028-02" }),
    });
    assert.equal(start.status, 200, await start.clone().text());
    const url = new URL((await start.json()).url);
    const cookie = sessionCookies(start).find((c) => c.startsWith("tm_google_state="));
    const response = await realFetch(
        base + "/google/callback?code=fixture&state=" + url.searchParams.get("state"),
        { redirect: "manual", headers: { Cookie: [session, cookie].filter(Boolean).join("; ") } },
    );
    assert.equal(response.status, 303);
    return response;
}

try {
    const loggedIn = await flow("login");
    assert.equal(new URL(loggedIn.headers.get("location")).pathname, "/dashboard");
    const session = sessionCookies(loggedIn).find(
        (c) => c.startsWith("tm_session=") && c.length > 15,
    );
    assert.ok(session);
    const me = await realFetch(base + "/auth/me", { headers: { Cookie: session } });
    assert.equal(me.status, 200);
    const account = await me.json();
    assert.equal(account.email, profile.email);
    assert.equal(account.hasPassword, false);
    assert.equal(account.emailVerified, true);
    const again = await flow("login");
    const secondSession = sessionCookies(again).find(
        (c) => c.startsWith("tm_session=") && c.length > 15,
    );
    const againMe = await realFetch(base + "/auth/me", { headers: { Cookie: secondSession } });
    assert.equal((await againMe.json()).id, account.id);
    const imported = await flow("calendar", session);
    assert.equal(new URL(imported.headers.get("location")).searchParams.get("count"), "2");
    const schedule = async () => {
        const response = await realFetch(base + "/schedule?from=2028-02-01&to=2028-02-29", {
            headers: { Cookie: session },
        });
        assert.equal(response.status, 200);
        return response.json();
    };
    const items = await schedule();
    assert.equal(items.length, 2);
    const event = items.find((e) => e.title === "Imported meeting").event;
    assert.equal(event.startTime, "09:00");
    assert.equal(items.find((e) => e.title === "Imported all day").event.endDate, "2028-02-13");
    const updated = await realFetch(base + "/events/" + event.id, {
        method: "PATCH",
        headers: {
            ...authHeaders,
            Origin: new URL(base).origin,
            "X-TM-Request": "tickets",
            Cookie: session,
        },
        body: JSON.stringify({ ...event, title: "Edited locally" }),
    });
    assert.equal(updated.status, 200, await updated.clone().text());
    const next = await flow("calendar", session);
    assert.equal(new URL(next.headers.get("location")).searchParams.get("count"), "0");
    assert.ok((await schedule()).some((e) => e.title === "Edited locally"));
    console.log(
        "PASS Google mocked integration: account, session, repeat sign-in, pagination, local time, all-day dates, deduplication and local editing",
    );
} finally {
    globalThis.fetch = realFetch;
    await new Promise((resolve) => server.close(resolve));
    try {
        await pool.execute("DELETE FROM users WHERE email=?", [profile.email]);
    } finally {
        await pool.end();
    }
}
