import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { app } from "../apps/backend/dist/App.js";
import {
    totp,
    base32,
    matchingStep,
    decryptSecret,
    encryptSecret,
} from "../apps/backend/dist/modules/security/Totp.js";
import pool from "../lib/database.js";
import { isLocalCompose } from "./NotificationFixture.mjs";

if (
    process.env.NODE_ENV === "production" ||
    (!isLocalCompose() && !["localhost", "127.0.0.1", "::1"].includes(process.env.DB_HOST))
)
    throw new Error("Use a disposable development database");
const origin = process.env.APP_PUBLIC_URL ?? "http://localhost:5173";
const ids = [],
    spaces = [],
    orgs = [];
let server, base;
before(async () => {
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    base = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
    for (const id of spaces) await pool.execute("DELETE FROM workspaces WHERE id=?", [id]);
    for (const id of orgs) await pool.execute("DELETE FROM organizations WHERE id=?", [id]);
    for (const id of ids) await pool.execute("DELETE FROM users WHERE id=?", [id]);
    server?.close();
    await pool.end();
});
const hash = (s) => createHash("sha256").update(s).digest("hex");
async function request(path, method = "GET", body, cookie = "", status = 200, additional = {}) {
    const auth = path.startsWith("/auth") || path.startsWith("/google");
    const response = await fetch(base + "/api" + path, {
        method,
        headers: {
            Cookie: cookie,
            Origin: auth ? origin : base,
            "Content-Type": "application/json",
            "X-TM-Request": auth ? "auth" : "tickets",
            ...additional,
        },
        body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
        redirect: "manual",
    });
    assert.equal(
        response.status,
        status,
        method + " " + path + " " + (await response.clone().text()),
    );
    return response;
}
const getCookie = (r, name) =>
    r.headers
        .getSetCookie()
        .map((s) => s.split(";")[0])
        .find((s) => s.startsWith(name + "=") && s.length > name.length + 1);
const json = async (...args) => (await request(...args)).json();
async function account(label, verified = false) {
    const id = randomUUID(),
        handle = randomBytes(7).toString("hex"),
        token = randomBytes(32).toString("hex");
    await pool.execute(
        "INSERT INTO users(id,email,username,full_name,email_verified) VALUES(?,?,?,?,?)",
        [id, handle + "@example.invalid", handle, label, verified],
    );
    ids.push(id);
    await pool.execute(
        "INSERT INTO user_sessions(user_id,token_hash,expires_at) VALUES(?,?,NOW(3)+INTERVAL 1 HOUR)",
        [id, hash(token)],
    );
    return { id, handle, cookie: "tm_session=" + token };
}
test("RFC 6238 SHA-1 test vectors, anti-replay, account-bound encryption", () => {
    const secret = Buffer.from("12345678901234567890");
    assert.equal(base32(secret), "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    for (const [time, value] of [
        [59, "94287082"],
        [1111111109, "07081804"],
        [1111111111, "14050471"],
        [1234567890, "89005924"],
        [2000000000, "69279037"],
        [20000000000, "65353130"],
    ])
        assert.equal(totp(secret, Math.floor(time / 30), 8), value);
    assert.equal(matchingStep(secret, "287082", -1, 59000), 1);
    assert.equal(matchingStep(secret, "287082", 1, 59000), null);
    const encrypted = encryptSecret("abc", secret);
    assert.notEqual(encrypted, secret.toString("base64"));
    assert.deepEqual(decryptSecret("abc", encrypted), secret);
    assert.throws(() => decryptSecret("other", encrypted));
});
test("MFA enrollment, challenge, recovery, replay, Google bypass prevention and password reset preservation", async () => {
    const handle = "sec-" + randomBytes(6).toString("hex"),
        password = "Security-test-" + handle;
    let resp = await request(
        "/auth/register",
        "POST",
        { username: handle, email: handle + "@example.invalid", fullName: "MFA tester", password },
        "",
        201,
    );
    const first = getCookie(resp, "tm_session"),
        profile = await resp.json();
    ids.push(profile.id);
    resp = await request("/auth/login", "POST", { identifier: handle, password });
    const other = getCookie(resp, "tm_session");
    // An unrelated session cannot confirm this enrollment.
    await request("/auth/security/setup", "POST", { password: "wrong" }, first, 403);
    const setup = (await json("/auth/security/setup", "POST", { password }, first)).data;
    assert.match(setup.secret, /^[A-Z2-7]{32}$/);
    const [[factor]] = await pool.execute(
        "SELECT encrypted_secret FROM account_mfa WHERE user_id=?",
        [profile.id],
    );
    const secret = decryptSecret(profile.id, factor.encrypted_secret);
    const code = totp(secret, Math.floor(Date.now() / 30000));
    await request("/auth/security/enable", "POST", { code }, other, 409);
    const recovery = (await json("/auth/security/enable", "POST", { code }, first)).data.codes;
    assert.equal(recovery.length, 10);
    await request("/auth/me", "GET", undefined, other, 401);
    const state = (await json("/auth/security", "GET", undefined, first)).data;
    assert.equal(state.enabled, true);
    assert.equal(state.recoveryRemaining, 10);
    assert.ok(!JSON.stringify(state).includes(setup.secret));
    const [stored] = await pool.execute(
        "SELECT code_hash FROM account_recovery_codes WHERE user_id=?",
        [profile.id],
    );
    assert.ok(stored.some((c) => c.code_hash === hash(recovery[0])));
    assert.ok(!stored.some((c) => c.code_hash === recovery[0]));

    async function challenge(p = password) {
        const r = await request(
            "/auth/login",
            "POST",
            { identifier: handle, password: p },
            "",
            202,
        );
        assert.deepEqual(await r.json(), { mfaRequired: true });
        assert.ok(!getCookie(r, "tm_session"));
        return getCookie(r, "tm_mfa");
    }
    const pending = await challenge();
    await request("/auth/me", "GET", undefined, pending, 401);
    await request("/auth/security/verify", "POST", { code: recovery[0] }, "", 401);
    await request("/auth/security/verify", "POST", { code }, pending, 401); // enrolled step cannot be reused
    const results = await Promise.all(
        [1, 2].map(() =>
            fetch(base + "/api/auth/security/verify", {
                method: "POST",
                headers: {
                    Cookie: pending,
                    Origin: origin,
                    "Content-Type": "application/json",
                    "X-TM-Request": "auth",
                },
                body: JSON.stringify({ code: recovery[0] }),
            }),
        ),
    );
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 401]);
    const authenticated = getCookie(
        results.find((r) => r.status === 200),
        "tm_session",
    );
    await request("/auth/me", "GET", undefined, authenticated);
    const second = await challenge();
    await request("/auth/security/verify", "POST", { code: recovery[0] }, second, 401);
    await request(
        "/auth/security/verify",
        "POST",
        { code: "000000000000000000000000" },
        second,
        401,
    );
    for (let i = 0; i < 3; i++)
        await request(
            "/auth/security/verify",
            "POST",
            { code: "111111111111111111111111" },
            second,
            401,
        );
    await request("/auth/security/verify", "POST", { code: recovery[1] }, second, 401);

    // Simulated linked Google identity: a provider callback must not issue a normal session.
    const sub = randomUUID(),
        fetchReal = globalThis.fetch;
    await pool.execute(
        "INSERT INTO auth_identities(user_id,provider,provider_user_id) VALUES(?,'google',?)",
        [profile.id, sub],
    );
    process.env.GOOGLE_CLIENT_ID = "fixture";
    process.env.GOOGLE_CLIENT_SECRET = "fixture";
    globalThis.fetch = async (input, init) => {
        const url = new URL(input);
        if (url.hostname === "oauth2.googleapis.com")
            return Response.json({ access_token: "fixture" });
        if (url.hostname === "openidconnect.googleapis.com")
            return Response.json({ sub, email: profile.email, email_verified: true });
        return fetchReal(input, init);
    };
    try {
        const start = await request("/google/login", "POST", {});
        const oauthCookie = getCookie(start, "tm_google_state");
        const state = new URL((await start.json()).url).searchParams.get("state");
        const callback = await request(
            "/google/callback?code=fixture&state=" + state,
            "GET",
            undefined,
            oauthCookie,
            303,
        );
        assert.match(callback.headers.get("location"), /\/login\?mfa=1$/);
        assert.ok(!getCookie(callback, "tm_session"));
        const googleChallenge = getCookie(callback, "tm_mfa");
        await request("/auth/security/verify", "POST", { code: recovery[1] }, googleChallenge);
    } finally {
        globalThis.fetch = fetchReal;
        delete process.env.GOOGLE_CLIENT_ID;
        delete process.env.GOOGLE_CLIENT_SECRET;
    }

    const resetToken = randomBytes(32).toString("hex");
    await pool.execute(
        "INSERT INTO auth_tokens(user_id,purpose,token_hash,expires_at) VALUES(?,'password_reset',?,NOW(3)+INTERVAL 5 MINUTE)",
        [profile.id, hash(resetToken)],
    );
    const preReset = await challenge();
    const updated = password + "-new";
    await request(
        "/auth/reset-password",
        "POST",
        { token: resetToken, password: updated },
        "",
        204,
    );
    await request("/auth/security/verify", "POST", { code: recovery[2] }, preReset, 401);
    await request("/auth/me", "GET", undefined, first, 401);
    const afterReset = await challenge(updated);
    const recovered = getCookie(
        await request("/auth/security/verify", "POST", { code: recovery[2] }, afterReset),
        "tm_session",
    );
    assert.equal((await json("/auth/security", "GET", undefined, recovered)).data.enabled, true);
    const next = (
        await json(
            "/auth/security/rotate-recovery",
            "POST",
            { password: updated, code: recovery[3] },
            recovered,
        )
    ).data.codes;
    assert.equal(next.length, 10);
    await request(
        "/auth/security/disable",
        "POST",
        { password: updated, code: recovery[4] },
        recovered,
        403,
    );
    await request(
        "/auth/security/disable",
        "POST",
        { password: updated, code: next[0] },
        recovered,
    );
    assert.equal((await json("/auth/security", "GET", undefined, recovered)).data.enabled, false);
    const signedIn = getCookie(
        await request("/auth/login", "POST", { identifier: handle, password: updated }),
        "tm_session",
    );
    const activity = (await json("/auth/security", "GET", undefined, signedIn)).data.events;
    for (const action of [
        "mfa_enabled",
        "mfa_failed",
        "google_mfa",
        "password_reset",
        "recovery_codes_rotated",
        "mfa_disabled",
    ])
        assert.ok(
            activity.some((e) => e.action === action),
            action,
        );
    assert.equal(
        (await json("/auth/sessions", "GET", undefined, signedIn)).data[0].isCurrent,
        true,
    );
    assert.ok((await json("/auth/sessions", "GET", undefined, signedIn)).data[0].lastSeenAt);
});

test("Organization owner policy, tenant isolation, admission, token lifecycle and audited retention", async () => {
    const owner = await account("Owner", true),
        admin = await account("Admin", true),
        outsider = await account("Outsider"),
        member = await account("Member", true);
    const org = (await json("/organizations", "POST", { name: "Governance QA" }, owner.cookie, 201))
        .data.id;
    orgs.push(org);
    const o = "/organizations/" + org,
        g = "/governance/" + org;
    await request(
        o + "/members",
        "POST",
        { handle: admin.handle, role: "admin" },
        owner.cookie,
        201,
    );
    await request(g, "GET", undefined, outsider.cookie, 403);
    const space = (
        await json(
            "/workspaces",
            "POST",
            { name: "Managed", organizationId: org },
            owner.cookie,
            201,
        )
    ).data.id;
    spaces.push(space);
    const independent = (
        await json("/workspaces", "POST", { name: "Independent" }, owner.cookie, 201)
    ).data.id;
    spaces.push(independent);
    const t = "/integrations/spaces/" + space + "/tokens",
        v = "/v1/spaces/" + space + "/tickets";
    const writer = (
        await json(t, "POST", { name: "Writer", scope: "write", days: 30 }, owner.cookie, 201)
    ).data;
    const auth = { Authorization: "Bearer " + writer.secret };
    await request(v, "GET", undefined, "", 200, auth);
    const p = (await json(g, "GET", undefined, owner.cookie)).data.policy;
    const locked = {
        ...p,
        apiMode: "read_only",
        tokenMaxDays: 7,
        verifiedEmailRequired: true,
        allowedDomain: "example.invalid",
        retentionDays: 90,
    };
    await request(g + "/policy", "PUT", locked, admin.cookie, 403);
    let next = (await json(g + "/policy", "PUT", locked, owner.cookie)).data;
    await request(g + "/policy", "PUT", locked, owner.cookie, 409);
    await request(
        o + "/members",
        "POST",
        { handle: outsider.handle, role: "member" },
        owner.cookie,
        403,
    );
    await request(
        o + "/members",
        "POST",
        { handle: member.handle, role: "member" },
        admin.cookie,
        201,
    );
    await request(g, "GET", undefined, member.cookie, 403);
    await request(t, "POST", { name: "Too long", scope: "read", days: 30 }, owner.cookie, 403);
    await request(t, "POST", { name: "Write denied", scope: "write", days: 7 }, owner.cookie, 403);
    await request(v, "GET", undefined, "", 200, auth);
    await request(v, "POST", { title: "Denied" }, "", 403, auth);
    await pool.execute("UPDATE tm_api_tokens SET created_at=NOW(3)-INTERVAL 8 DAY WHERE id=?", [
        writer.id,
    ]);
    await request(v, "GET", undefined, "", 403, auth);
    const read = (
        await json(t, "POST", { name: "Reader", scope: "read", days: 7 }, owner.cookie, 201)
    ).data;
    await request(v, "GET", undefined, "", 200, { Authorization: "Bearer " + read.secret });
    next = (await json(g + "/policy", "PUT", { ...next, apiMode: "disabled" }, owner.cookie)).data;
    await request(v, "GET", undefined, "", 403, { Authorization: "Bearer " + read.secret });
    await request(
        "/integrations/spaces/" + independent + "/tokens",
        "POST",
        { name: "Unaffected", scope: "write", days: 90 },
        owner.cookie,
        201,
    );
    next = (await json(g + "/policy", "PUT", { ...next, apiMode: "allow" }, owner.cookie)).data;
    await request(v, "GET", undefined, "", 200, { Authorization: "Bearer " + read.secret });
    await request(g + "/tokens/" + read.id, "DELETE", undefined, admin.cookie, 403);
    await request(g + "/tokens/" + read.id, "DELETE", undefined, owner.cookie);
    await request(v, "GET", undefined, "", 401, { Authorization: "Bearer " + read.secret });
    const view = (await json(g, "GET", undefined, admin.cookie)).data;
    assert.ok(view.events.some((e) => e.action === "token_created"));
    assert.ok(view.events.some((e) => e.action === "member_added"));
    assert.ok(view.events.some((e) => e.action === "token_revoked"));
    assert.ok(!JSON.stringify(view).includes(writer.secret));
    await pool.execute(
        "INSERT INTO organization_security_events(organization_id,action,details,created_at) VALUES(?,'fixture',JSON_OBJECT(),NOW()-INTERVAL 100 DAY)",
        [org],
    );
    await request(g + "/purge", "POST", { confirm: true }, admin.cookie, 403);
    await request(g + "/purge", "POST", { confirm: false }, owner.cookie, 400);
    assert.equal((await json(g + "/purge", "POST", { confirm: true }, owner.cookie)).data.count, 1);
    assert.ok(
        (await json(g, "GET", undefined, owner.cookie)).data.events.some(
            (e) => e.action === "audit_purged",
        ),
    );
});
