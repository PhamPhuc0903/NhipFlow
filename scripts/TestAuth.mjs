import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { after, test } from "node:test";
import pool from "../lib/database.js";
import { isLocalCompose } from "./NotificationFixture.mjs";

// Refuse remote or production databases, as with the notifications integration tests.
if (
    process.env.NODE_ENV === "production" ||
    (!isLocalCompose() && !["localhost", "127.0.0.1", "::1"].includes(process.env.DB_HOST))
) {
    throw new Error("Use a local development database for authentication tests.");
}
// Only run against a disposable/local database and Mailpit instance.
const api = process.env.TM_AUTH_TEST_API ?? "http://127.0.0.1:3000";
const mail = process.env.TM_AUTH_TEST_MAIL ?? "http://127.0.0.1:8025";
const origin = process.env.APP_PUBLIC_URL ?? "http://localhost:5173";
const ids = [];
const emails = [];
after(async () => {
    for (const id of ids) await pool.execute("DELETE FROM users WHERE id = ?", [id]);
    for (const email of emails) {
        const response = await fetch(mail + "/api/v1/messages").catch(() => null);
        if (!response?.ok) continue;
        const data = await response.json();
        for (const message of data.messages ?? []) {
            if (message.To?.some((to) => to.Address === email)) {
                await fetch(mail + "/api/v1/message/" + message.ID, { method: "DELETE" }).catch(
                    () => null,
                );
            }
        }
    }
    await pool.end();
});

async function request(path, method = "GET", body, cookie, expected = 200) {
    const response = await fetch(api + "/api/auth" + path, {
        method,
        headers: {
            Origin: origin,
            "Content-Type": "application/json",
            "X-TM-Request": "auth",
            ...(cookie ? { Cookie: cookie } : {}),
        },
        body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
    });
    assert.equal(response.status, expected, path);
    return response;
}

function sessionCookieHeader(response) {
    return response.headers.getSetCookie().find((value) => /Path=\/api(?:;|$)/.test(value)) ?? "";
}

function cookie(response) {
    const header = sessionCookieHeader(response);
    assert.match(header, /HttpOnly/i);
    assert.match(header, /SameSite=Lax/i);
    assert.match(header, /Path=\/api(?:;|$)/);
    return header.split(";")[0];
}

async function findReset(email, previous = "") {
    for (let i = 0; i < 60; i++) {
        const response = await fetch(mail + "/api/v1/messages");
        assert.equal(response.status, 200);
        const list = (await response.json()).messages ?? [];
        for (const message of list) {
            if (message.ID === previous || !message.To?.some((to) => to.Address === email))
                continue;
            const detail = await (await fetch(mail + "/api/v1/message/" + message.ID)).json();
            const match = detail.Text?.match(/\/reset-password#token=([0-9a-f]{64})/);
            if (match) return { token: match[1], id: message.ID };
        }
        await delay(250);
    }
    throw new Error("Reset email did not arrive");
}

test("registration, cross-session profile, password reset and logout against MySQL + Mailpit", async () => {
    const suffix = randomBytes(8).toString("hex");
    const email = "test-" + suffix + "@example.invalid";
    emails.push(email);
    const username = "test-" + suffix;
    const password = "Test-password-" + suffix;
    const newPassword = password + "-new";
    const changedPassword = newPassword + "-changed";
    const registration = { email, username, fullName: "Test User", password };
    const created = await request("/register", "POST", registration, undefined, 201);
    assert.match(sessionCookieHeader(created), /Max-Age=604800(?:;|$)/i);
    const initialCookie = cookie(created);
    const profile = await created.json();
    ids.push(profile.id);
    assert.equal(profile.email, email);
    assert.equal(profile.hasPassword, true);
    assert.equal(profile.password_hash, undefined);
    assert.equal(profile.emailVerified, false);
    const [[user]] = await pool.execute("SELECT password_hash FROM users WHERE id = ?", [
        profile.id,
    ]);
    assert.match(user.password_hash, /^scrypt-v1:/);
    assert.notEqual(user.password_hash, password);
    const [[session]] = await pool.execute(
        "SELECT token_hash FROM user_sessions WHERE user_id = ?",
        [profile.id],
    );
    assert.equal(
        session.token_hash,
        createHash("sha256").update(initialCookie.split("=")[1]).digest("hex"),
    );
    await request("/register", "POST", registration, undefined, 409);
    await request("/login", "POST", { identifier: username, password: "wrong" }, undefined, 401);
    const second = cookie(await request("/login", "POST", { identifier: email, password }));
    assert.equal(
        (await (await request("/me", "GET", undefined, initialCookie)).json()).id,
        profile.id,
    );
    const updated = await (
        await request(
            "/profile",
            "PATCH",
            { username, fullName: "Updated User", dob: "2000-01-01", nation: "Vietnam" },
            second,
        )
    ).json();
    assert.equal(updated.fullName, "Updated User");
    assert.equal(updated.dob, "2000-01-01");
    const missing = await (
        await request("/forgot-password", "POST", { email: "missing-" + email }, undefined, 202)
    ).json();
    const existing = await (
        await request("/forgot-password", "POST", { email }, undefined, 202)
    ).json();
    assert.deepEqual(existing, missing);
    const first = await findReset(email);
    await request("/forgot-password", "POST", { email }, undefined, 202);
    const reset = await findReset(email, first.id);
    await request(
        "/reset-password",
        "POST",
        { token: first.token, password: newPassword },
        undefined,
        400,
    );
    const [[stored]] = await pool.execute(
        "SELECT token_hash FROM auth_tokens WHERE user_id = ? AND used_at IS NULL",
        [profile.id],
    );
    assert.equal(stored.token_hash, createHash("sha256").update(reset.token).digest("hex"));
    // Exactly one concurrent request can redeem the same token.
    const results = await Promise.all(
        [1, 2].map(() =>
            fetch(api + "/api/auth/reset-password", {
                method: "POST",
                headers: {
                    Origin: origin,
                    "Content-Type": "application/json",
                    "X-TM-Request": "auth",
                },
                body: JSON.stringify({ token: reset.token, password: newPassword }),
            }),
        ),
    );
    assert.deepEqual(results.map((response) => response.status).sort(), [204, 400]);
    await request("/me", "GET", undefined, initialCookie, 401);
    await request("/me", "GET", undefined, second, 401);
    await request("/login", "POST", { identifier: username, password }, undefined, 401);
    const fresh = cookie(
        await request("/login", "POST", { identifier: username, password: newPassword }),
    );
    const other = cookie(
        await request("/login", "POST", { identifier: email, password: newPassword }),
    );
    const changed = cookie(
        await request(
            "/change-password",
            "POST",
            { currentPassword: newPassword, password: changedPassword },
            fresh,
            204,
        ),
    );
    await request("/me", "GET", undefined, other, 401);
    await request("/me", "GET", undefined, fresh, 401);
    await request("/me", "GET", undefined, changed);
    await request("/logout", "POST", {}, changed, 204);
    await request("/me", "GET", undefined, changed, 401);
});

test("register remember-me controls browser persistence and server expiration", async () => {
    const suffix = randomBytes(8).toString("hex");
    const email = "remember-" + suffix + "@example.invalid";
    const username = "remember-" + suffix;
    const password = "Test-password-" + suffix;
    const data = { email, username, fullName: "Remember Test", password };
    await request("/register", "POST", { ...data, rememberMe: "false" }, undefined, 400);
    const created = await request(
        "/register",
        "POST",
        { ...data, rememberMe: false },
        undefined,
        201,
    );
    assert.doesNotMatch(sessionCookieHeader(created), /(?:Max-Age|Expires)=/i);
    const initial = cookie(created);
    const profile = await created.json();
    ids.push(profile.id);
    const expectedLifetime = 12 * 60 * 60;
    async function lifetime(session) {
        const hash = createHash("sha256").update(session.split("=")[1]).digest("hex");
        const [[row]] = await pool.execute(
            "SELECT TIMESTAMPDIFF(SECOND, created_at, expires_at) AS lifetime FROM user_sessions WHERE token_hash = ?",
            [hash],
        );
        return { hash, seconds: Number(row.lifetime) };
    }
    assert.equal((await lifetime(initial)).seconds, expectedLifetime);
    await request("/me", "GET", undefined, initial);
    const rotated = await request(
        "/change-password",
        "POST",
        { currentPassword: password, password: password + "-new" },
        initial,
        204,
    );
    assert.doesNotMatch(sessionCookieHeader(rotated), /(?:Max-Age|Expires)=/i);
    const active = cookie(rotated);
    const session = await lifetime(active);
    assert.equal(session.seconds, expectedLifetime);
    await request("/me", "GET", undefined, initial, 401);
    await request("/me", "GET", undefined, active);
    await pool.execute(
        "UPDATE user_sessions SET expires_at = CURRENT_TIMESTAMP(3) - INTERVAL 1 SECOND WHERE token_hash = ?",
        [session.hash],
    );
    await request("/me", "GET", undefined, active, 401);
});
