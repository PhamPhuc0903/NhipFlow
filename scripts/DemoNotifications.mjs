// Optional CLI for local testing until the login page is available.
// No demo routes or credentials are registered in the application.
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import pool from "../lib/database.js";
import { createTestInbox } from "./NotificationFixture.mjs";

const port = Number(process.argv[2] ?? 5173);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Use a valid Vite port.");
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
        req.headers.host !== "localhost:" + server.address()?.port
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
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    console.log(
        "Open once in a private window within 2 minutes. Press Ctrl+C to remove demo data.",
    );
    console.log(`http://localhost:${server.address().port}${path}`);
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
