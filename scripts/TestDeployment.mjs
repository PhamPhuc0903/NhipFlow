import assert from "node:assert/strict";
import { test } from "node:test";
import { checkLive, checkRelease, validateOrigin } from "./VerifyDeployment.mjs";
import { recoveryPlan } from "./RecoveryChecks.mjs";

const sha = "a".repeat(40);
const origin = "https://staging.example.com";
const html = () =>
    new Response(
        '<script type="module" src="/assets/index-Abc123.js"></script><div id="root"></div>',
        { headers: { "content-type": "text/html" } },
    );
function fakeFetch(overrides = {}) {
    const replies = {
        "/api/version": () => Response.json({ commit: sha }),
        "/api/health": () => Response.json({ status: "ok" }),
        "/api/ready": () => Response.json({ status: "ready" }),
        "/": html,
        "/tasks": html,
        "/requests": html,
        "/integrations": html,
        "/assets/index-Abc123.js": () =>
            new Response("console.log('ready')", {
                headers: { "content-type": "text/javascript" },
            }),
        "/assets/__nhipflow_smoke_missing__.js": () => new Response("Not found", { status: 404 }),
        "/api/__nhipflow_smoke_missing__": () =>
            Response.json({ message: "API endpoint not found" }, { status: 404 }),
        "/api/tickets": () => Response.json({ message: "Session required" }, { status: 401 }),
        ...overrides,
    };
    return async (url, options) => {
        assert.equal(new URL(url).origin, origin);
        assert.equal(options.redirect, "error");
        return replies[new URL(url).pathname]();
    };
}
test("accepts only HTTPS origins", () => {
    assert.equal(validateOrigin(origin + "/"), origin);
    for (const invalid of [
        "http://example.com",
        origin + "/tasks",
        origin + "?x=1",
        "https://u:p@example.com",
    ]) {
        assert.throws(() => validateOrigin(invalid));
    }
});
test("accepts exact ready release", async () => {
    await checkRelease(origin, sha, fakeFetch());
});
test("rejects stale commit even if otherwise healthy", async () => {
    await assert.rejects(
        checkRelease(
            origin,
            sha,
            fakeFetch({ "/api/version": () => Response.json({ commit: "b".repeat(40) }) }),
        ),
        /commit does not match/,
    );
});
test("rejects database not ready", async () => {
    await assert.rejects(
        checkRelease(
            origin,
            sha,
            fakeFetch({
                "/api/ready": () => Response.json({ status: "unavailable" }, { status: 503 }),
            }),
        ),
        /expected HTTP 200, got 503/,
    );
});
test("rejects missing SPA and an unprotected API", async () => {
    await assert.rejects(
        checkRelease(origin, sha, fakeFetch({ "/tasks": () => new Response("missing") })),
        /React entry point unavailable/,
    );
    await assert.rejects(
        checkRelease(origin, sha, fakeFetch({ "/api/tickets": () => Response.json([]) })),
        /expected HTTP 401, got 200/,
    );
});

test("scheduled smoke checks the live build without requiring the branch tip", async () => {
    assert.equal(await checkLive(origin, fakeFetch()), sha);
    await assert.rejects(
        checkLive(origin, fakeFetch({ "/api/version": () => Response.json({ commit: "local" }) })),
        /full Git commit SHA/,
    );
});

test("rejects an HTML fallback in place of JavaScript or a broken lazy route entry", async () => {
    await assert.rejects(
        checkRelease(origin, sha, fakeFetch({ "/assets/index-Abc123.js": html })),
        /replaced by HTML/,
    );
    await assert.rejects(
        checkRelease(
            origin,
            sha,
            fakeFetch({
                "/requests": () =>
                    new Response('<div id="root"></div>', {
                        headers: { "content-type": "text/html" },
                    }),
            }),
        ),
        /inconsistent JavaScript entry/,
    );
    await assert.rejects(
        checkRelease(origin, sha, fakeFetch({ "/api/__nhipflow_smoke_missing__": html })),
        /expected HTTP 404/,
    );
});
test("rejects a rolling deployment that switches commit during verification", async () => {
    let calls = 0;
    await assert.rejects(
        checkRelease(
            origin,
            sha,
            fakeFetch({
                "/api/version": () => Response.json({ commit: calls++ ? "b".repeat(40) : sha }),
            }),
        ),
        /changed during smoke check/,
    );
});

test("recovery handles older dumps and refuses incomplete enterprise security schema", () => {
    const legacy = recoveryPlan(new Set(), new Set());
    assert.equal(legacy.statements.length, 4);
    assert.equal(legacy.verify.length, 4);
    assert.ok(legacy.checks.every((q) => !q.includes("tm_can_view")));
    assert.throws(
        () => recoveryPlan(new Set(["account_mfa"]), new Set(["enterprise_security_v1"])),
        /missing a required enterprise security table/,
    );
    const tables = new Set([
        "account_mfa",
        "account_recovery_codes",
        "account_mfa_challenges",
        "account_security_events",
        "organization_security_policies",
        "organization_security_events",
        "portal_events",
        "github_integrations",
        "workflow_recurring",
        "tm_api_tokens",
    ]);
    const modern = recoveryPlan(tables, new Set(["organizations_v1", "enterprise_security_v1"]));
    assert.ok(modern.checks.some((q) => q.includes("tm_can_view_ticket")));
    assert.ok(modern.statements.includes("DELETE FROM account_mfa_challenges"));
    assert.ok(
        modern.statements.every(
            (q) =>
                !q.includes("DELETE FROM account_recovery_codes") &&
                !q.startsWith("UPDATE account_mfa SET enabled"),
        ),
    );
    assert.ok(modern.verify.some((q) => q.table === "account_mfa_challenges"));
});
