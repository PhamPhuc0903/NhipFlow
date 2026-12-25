// Optional CLI for local testing until the login page is available.
// No demo routes or credentials are registered in the application.
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import pool from "../lib/database.js";
import { createTestInbox, isLocalCompose } from "./NotificationFixture.mjs";

const compose = isLocalCompose();

function validPort(value) {
    const port = Number(value);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error("Use a valid port.");
    }
    return port;
}

const port = validPort(process.argv[2] ?? (compose ? process.env.TM_DEMO_WEB_PORT : 5173));
const listenPort = compose ? validPort(process.env.TM_DEMO_PORT) : 0;
const publicPort = compose ? validPort(process.env.TM_DEMO_PUBLIC_PORT) : 0;
function visiblePort() {
    return compose ? publicPort : server.address().port;
}

const path = "/" + randomUUID();
const done = Promise.withResolvers();
process.once("SIGINT", () => done.resolve());
process.once("SIGTERM", () => done.resolve());

let used = false;
let account;
let timer;
const server = createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (
        used ||
        req.method !== "GET" ||
        req.url !== path ||
        req.headers.host !== "localhost:" + visiblePort()
    ) {
        res.writeHead(404).end();
        return;
    }
    used = true;
    res.writeHead(303, {
        "Set-Cookie": `tm_session=${account.token}; Path=/api/notifications; Max-Age=1800; HttpOnly; SameSite=Lax`,
        Location: `http://localhost:${port}/notifications`,
    }).end();
    server.close();
    clearTimeout(timer);
    timer = setTimeout(() => done.resolve(), 30 * 60_000);
});

try {
    account = await createTestInbox();
    // The demo Compose service publishes this port on host loopback only.
    server.listen(listenPort, compose ? "0.0.0.0" : "127.0.0.1");
    await once(server, "listening");
    console.log(
        "Open once in a private window within 2 minutes. Press Ctrl+C to remove demo data.",
    );
    console.log(`http://localhost:${visiblePort()}${path}`);
    timer = setTimeout(() => done.resolve(), 2 * 60_000);
    await done.promise;
} finally {
    clearTimeout(timer);
    if (server.listening) server.close();
    try {
        if (account) {
            await account.remove();
            console.log("Demo finished.");
        }
    } finally {
        await pool.end();
    }
}
