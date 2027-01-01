import "dotenv/config";
import pool from "../../../lib/database.js";
import { startEmailWorker } from "./modules/notifications/EmailWorker";
import { startRecurringWorker } from "./modules/workflows/RecurringWorker";
import { startRequestSlaWorker } from "./modules/requests/RequestSlaWorker";
import { runtime } from "./modules/operations/Runtime";
import { app } from "./App";

const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, () => {
    if (runtime.draining) return;
    startEmailWorker();
    startRecurringWorker();
    startRequestSlaWorker();
    console.log(`API server running at http://localhost:${port}`);
});

// Bound header/body receipt without imposing a short timeout on valid SSE responses.
server.headersTimeout = 15000;
server.requestTimeout = 60000;
server.keepAliveTimeout = 5000;

async function shutdown(signal: string) {
    if (runtime.draining) return;
    console.info(JSON.stringify({ event: "shutdown_started", signal }));
    const workers = runtime.beginDrain();
    const deadline = setTimeout(() => {
        console.error(JSON.stringify({ event: "shutdown_deadline" }));
        server.closeAllConnections();
        process.exit(1);
    }, 20000);
    try {
        await Promise.all([
            new Promise<void>((resolve, reject) => {
                server.close((error) => (error ? reject(error) : resolve()));
                server.closeIdleConnections();
            }),
            workers,
        ]);
        await pool.end();
        console.info(JSON.stringify({ event: "shutdown_complete" }));
        process.exitCode = 0;
    } catch {
        console.error(JSON.stringify({ event: "shutdown_failed" }));
        process.exitCode = 1;
    } finally {
        clearTimeout(deadline);
    }
}
process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));
