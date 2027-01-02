import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import pool from "../lib/database.js";
import { createTestInbox, isLocalCompose } from "./NotificationFixture.mjs";
import {
    createReadiness,
    startPeriodic,
    runtime,
} from "../apps/backend/dist/modules/operations/Runtime.js";

if (
    process.env.NODE_ENV === "production" ||
    (!isLocalCompose() && !["localhost", "127.0.0.1", "::1"].includes(process.env.DB_HOST))
) {
    throw new Error("Use a disposable local development database.");
}
after(() => pool.end());

test("readiness coalesces simultaneous checks, caches briefly and aborts stalled work", async () => {
    let probes = 0;
    const ready = createReadiness(
        async () => {
            probes++;
            await sleep(10);
        },
        { timeoutMs: 200, healthyMs: 40, unhealthyMs: 10 },
    );
    assert.deepEqual(
        await Promise.all(Array.from({ length: 25 }, () => ready.check())),
        Array(25).fill(true),
    );
    assert.equal(probes, 1);
    assert.equal(await ready.check(), true);
    assert.equal(probes, 1);
    await sleep(60);
    await ready.check();
    assert.equal(probes, 2);
    let aborted = false,
        attempts = 0;
    const unavailable = createReadiness(
        async (signal) => {
            attempts++;
            if (attempts > 1) return;
            await new Promise((_, reject) =>
                signal.addEventListener(
                    "abort",
                    () => {
                        aborted = true;
                        reject(signal.reason);
                    },
                    { once: true },
                ),
            );
        },
        { timeoutMs: 25, healthyMs: 100, unhealthyMs: 20 },
    );
    assert.equal(await unavailable.check(), false);
    assert.equal(aborted, true);
    assert.equal(await unavailable.check(), false);
    await sleep(35);
    assert.equal(await unavailable.check(), true);
});

test("worker shutdown waits for the active job and never launches another", async () => {
    let started = 0,
        finished = false;
    let release;
    const hold = new Promise((resolve) => {
        release = resolve;
    });
    const stop = startPeriodic("test", 5, async () => {
        started++;
        await hold;
        finished = true;
    });
    await sleep(20);
    assert.equal(started, 1);
    let stopped = false;
    const stopping = stop().then(() => {
        stopped = true;
    });
    await sleep(20);
    assert.equal(stopped, false);
    release();
    await stopping;
    assert.equal(finished, true);
    await sleep(15);
    assert.equal(started, 1);
    assert.equal(runtime.workers.size, 0);
});

test(
    "compiled server is ready, correlates requests, and exits cleanly with an active SSE connection",
    { timeout: 35000 },
    async (t) => {
        const fixture = await createTestInbox();
        t.after(fixture.remove);
        const reservation = createServer();
        reservation.listen(0, "127.0.0.1");
        await once(reservation, "listening");
        const port = reservation.address().port;
        await new Promise((resolve) => reservation.close(resolve));
        const child = spawn(process.execPath, ["apps/backend/dist/index.js"], {
            env: {
                ...process.env,
                PORT: String(port),
                NODE_ENV: "production",
                TM_SERVE_FRONTEND: "false",
                WORKFLOW_WORKER_ENABLED: "false",
                EMAIL_WORKER_ENABLED: "false",
            },
            stdio: ["ignore", "pipe", "pipe"],
        });
        let logs = "";
        for (const stream of [child.stdout, child.stderr])
            stream.on("data", (chunk) => {
                logs += chunk.toString();
            });
        const exited = once(child, "exit");
        t.after(async () => {
            if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
            await exited;
        });
        const base = "http://127.0.0.1:" + port;
        let ready;
        for (let i = 0; i < 75; i++) {
            ready = await fetch(base + "/api/ready", { signal: AbortSignal.timeout(4500) }).catch(
                () => null,
            );
            if (ready?.ok) break;
            if (child.exitCode !== null) break;
            await sleep(100);
        }
        assert.equal(ready?.status, 200, logs);
        assert.deepEqual(await ready.json(), { status: "ready" });
        assert.equal(ready.headers.get("cache-control"), "no-store");
        const replies = await Promise.all(
            Array.from({ length: 15 }, () =>
                fetch(base + "/api/ready", { headers: { "X-Request-Id": "attacker-controlled" } }),
            ),
        );
        const ids = new Set();
        for (const response of replies) {
            assert.equal(response.status, 200);
            const id = response.headers.get("x-request-id");
            assert.match(id, /^[\da-f-]{36}$/);
            ids.add(id);
            await response.json();
        }
        assert.equal(ids.size, 15);
        const live = await fetch(base + "/api/live", {
            headers: { Authorization: "Bearer " + fixture.token },
        });
        assert.equal(live.status, 200);
        const reader = live.body.getReader();
        try {
            const first = await reader.read();
            assert.match(Buffer.from(first.value).toString(), /retry:/);
            child.kill("SIGTERM");
            const [code, signal] = await exited;
            assert.equal(code, 0, logs);
            assert.equal(signal, null);
            assert.match(logs, /shutdown_complete/);
            let result;
            do {
                result = await reader.read();
            } while (!result.done);
        } finally {
            await reader.cancel();
        }
    },
);
