import assert from "node:assert/strict";
import { test } from "node:test";
import { checkLive, checkRelease, validateOrigin } from "./VerifyDeployment.mjs";

const sha = "a".repeat(40);
const origin = "https://staging.example.com";
function fakeFetch(overrides = {}) {
    const replies = {
        "/api/version": () => Response.json({ commit: sha }),
        "/api/health": () => Response.json({ status: "ok" }),
        "/api/ready": () => Response.json({ status: "ready" }),
        "/": () =>
            new Response('<div id="root"></div>', { headers: { "content-type": "text/html" } }),
        "/tasks": () =>
            new Response('<div id="root"></div>', { headers: { "content-type": "text/html" } }),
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
