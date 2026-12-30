import { pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

export function validateOrigin(value) {
    const url = new URL(value);
    if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.pathname !== "/" ||
        url.search ||
        url.hash
    ) {
        throw new Error("Deployment URL must be an HTTPS origin without a path or credentials");
    }
    return url.origin;
}

export async function checkRelease(origin, sha, request = fetch) {
    if (!/^[0-9a-f]{40}$/.test(sha ?? "")) throw new Error("Expected a full Git commit SHA");
    const base = validateOrigin(origin);
    async function get(path, status) {
        const response = await request(base + path, {
            redirect: "error",
            cache: "no-store",
            signal: AbortSignal.timeout(10000),
        });
        if (response.status !== status) {
            await response.body?.cancel();
            throw new Error(`${path}: expected HTTP ${status}, got ${response.status}`);
        }
        return response;
    }
    if ((await (await get("/api/version", 200)).json()).commit !== sha) {
        throw new Error("Deployed commit does not match the requested release");
    }
    if ((await (await get("/api/health", 200)).json()).status !== "ok") {
        throw new Error("Liveness failed");
    }
    if ((await (await get("/api/ready", 200)).json()).status !== "ready") {
        throw new Error("Database readiness failed");
    }
    for (const path of ["/", "/tasks"]) {
        const page = await get(path, 200);
        if (
            !page.headers.get("content-type")?.includes("text/html") ||
            !(await page.text()).includes('id="root"')
        ) {
            throw new Error(`${path}: React entry point unavailable`);
        }
    }
    const protectedApi = await get("/api/tickets", 401);
    if ((await protectedApi.json()).message !== "Session required") {
        throw new Error("Authentication guard did not respond as expected");
    }
}

export async function checkLive(origin, request = fetch) {
    const response = await request(validateOrigin(origin) + "/api/version", {
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
    });
    if (response.status !== 200) {
        await response.body?.cancel();
        throw new Error(`Version endpoint returned HTTP ${response.status}`);
    }
    const { commit } = await response.json();
    await checkRelease(origin, commit, request);
    return commit;
}

async function main() {
    const [origin, sha, timeoutArg = "600"] = process.argv.slice(2);
    const timeout = Number(timeoutArg);
    validateOrigin(origin);
    if (
        (sha !== "live" && !/^[0-9a-f]{40}$/.test(sha ?? "")) ||
        !Number.isInteger(timeout) ||
        timeout < 1 ||
        timeout > 900
    ) {
        throw new Error(
            "Usage: node scripts/VerifyDeployment.mjs HTTPS_ORIGIN SHA|live [1-900 seconds]",
        );
    }
    const deadline = Date.now() + timeout * 1000;
    do {
        try {
            const checked = sha === "live" ? await checkLive(origin) : sha;
            if (sha !== "live") await checkRelease(origin, sha);
            console.log(`Verified ${origin}: ${checked} (health, readiness, SPA, auth)`);
            return;
        } catch (error) {
            console.log(`Waiting for release: ${error.message}`);
            if (Date.now() >= deadline) break;
            await sleep(Math.min(10000, deadline - Date.now()));
        }
    } while (Date.now() < deadline);
    throw new Error("Deployment did not pass smoke tests; inspect Railway deployment logs");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
    });
}
