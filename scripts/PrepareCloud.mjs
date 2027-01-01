import { createPrivateKey } from "node:crypto";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const required = ["APP_PUBLIC_URL", "DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME"];
for (const name of required) {
    if (!process.env[name]) throw new Error(`Cloud configuration missing: ${name}`);
}
const origin = new URL(process.env.APP_PUBLIC_URL);
if (
    origin.protocol !== "https:" ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
)
    throw new Error("Cloud APP_PUBLIC_URL must be an HTTPS origin");
if (process.env.DB_USER.toLowerCase() === "root")
    throw new Error("The application must not use MySQL root");
if (process.env.DB_NAME !== "noteapp")
    throw new Error("DB_NAME must match the initialized noteapp schema");
if (process.env.TM_INTEGRATIONS_KEY && !/^[a-f0-9]{64}$/i.test(process.env.TM_INTEGRATIONS_KEY))
    throw new Error("TM_INTEGRATIONS_KEY must contain exactly 64 hexadecimal characters");
if (Boolean(process.env.GOOGLE_CLIENT_ID) !== Boolean(process.env.GOOGLE_CLIENT_SECRET))
    throw new Error("Configure both Google OAuth credentials or neither");

const githubApp = [
    "GITHUB_APP_SLUG",
    "GITHUB_APP_CLIENT_ID",
    "GITHUB_APP_CLIENT_SECRET",
    "GITHUB_APP_WEBHOOK_SECRET",
];
if (
    githubApp.some((name) => process.env[name]?.trim()) &&
    (!githubApp.every((name) => process.env[name]?.trim()) ||
        !/^[a-z0-9][a-z0-9-]{0,99}$/i.test(process.env.GITHUB_APP_SLUG.trim()) ||
        process.env.GITHUB_APP_WEBHOOK_SECRET.trim().length < 32)
)
    throw new Error("Configure all GitHub App variables together, with a strong webhook secret");

if (process.env.GITHUB_APP_PRIVATE_KEY_BASE64?.trim()) {
    if (!githubApp.every((name) => process.env[name]?.trim()))
        throw new Error("Configure the GitHub App before enabling Issue sync");
    try {
        const key = createPrivateKey(
            Buffer.from(process.env.GITHUB_APP_PRIVATE_KEY_BASE64.trim(), "base64").toString(
                "utf8",
            ),
        );
        if (key.asymmetricKeyType !== "rsa") throw new Error("Invalid key type");
    } catch {
        throw new Error(
            "GITHUB_APP_PRIVATE_KEY_BASE64 must contain a valid base64-encoded RSA private key",
        );
    }
}

if (Boolean(process.env.RESEND_API_KEY) !== Boolean(process.env.MAIL_FROM))
    throw new Error("Configure both RESEND_API_KEY and MAIL_FROM or neither");

const { default: pool } = await import("../lib/database.js");

const migrations = [
    "SetupNotifications.mjs",
    "SetupTicketDates.mjs",
    "SetupAgile.mjs",
    "SetupViews.mjs",
    "SetupWorkflows.mjs",
    "SetupProjectTools.mjs",
    "SetupCollaboration.mjs",
    "SetupExperience.mjs",
    "SetupProduction.mjs",
    "SetupPersonal.mjs",
    "SetupIntegrations.mjs",
    "SetupOrganizations.mjs",
    "SetupSpaceWorkflows.mjs",
    "SetupGithubIssues.mjs",
    "SetupRequestForms.mjs",
    "SetupRequestGovernance.mjs",
    "SetupServiceDesk.mjs",
    "SetupCustomerCommunication.mjs",
    "SetupServiceOperations.mjs",
    "SetupIncidentManagement.mjs",
    "SetupAssetInventory.mjs",
    "SetupChangeRelease.mjs",
    "SetupPortfolioResources.mjs",
    "SetupKnowledgeManagement.mjs",
    "SetupEnterpriseSecurity.mjs",
];

async function waitForSchema() {
    const deadline = Date.now() + 120_000;
    let lastCode = "unknown";
    while (Date.now() < deadline) {
        try {
            // The final base-schema view is created only after the routines and due-date event.
            // The official MySQL image listens on TCP after its initialization script finishes.
            await pool.query({ sql: "SELECT id FROM user_profile LIMIT 0", timeout: 3000 });
            await pool.query({
                sql: "SELECT can_view_ticket(NULL,NULL), can_view_page(NULL,NULL)",
                timeout: 3000,
            });
            return;
        } catch (error) {
            lastCode = error.code ?? error.name;
        }
        await delay(3000);
    }
    throw new Error(`MySQL base schema not ready: ${lastCode}`);
}

function migrate(filename) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [`scripts/${filename}`], { stdio: "inherit" });
        child.once("error", reject);
        child.once("exit", (code, signal) =>
            code === 0 ? resolve() : reject(new Error(`${filename} failed: ${code ?? signal}`)),
        );
    });
}

let connection;
let locked = false;
try {
    await waitForSchema();
    connection = await pool.getConnection();
    const [[lock]] = await connection.query(
        "SELECT GET_LOCK('tm-cloud-migrations', 120) AS acquired",
    );
    if (Number(lock.acquired) !== 1) throw new Error("Cloud migration lock unavailable");
    locked = true;
    for (const filename of migrations) await migrate(filename);
    console.log("Cloud schema and migrations ready.");
} finally {
    if (connection) {
        try {
            if (locked) await connection.query("SELECT RELEASE_LOCK('tm-cloud-migrations')");
        } finally {
            connection.release();
        }
    }
    await pool.end();
}
