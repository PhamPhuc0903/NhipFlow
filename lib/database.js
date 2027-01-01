import { readFileSync } from "node:fs";
import mysql from "mysql2/promise";

const host = process.env.DB_HOST;
const caFile = process.env.DB_SSL_CA_FILE;
const privateHost =
    ["localhost", "127.0.0.1", "::1", "db"].includes(host) ||
    (Boolean(process.env.RAILWAY_PROJECT_ID) &&
        /^[a-z0-9-]+\.railway\.internal$/i.test(host ?? ""));

const pool = mysql.createPool({
    host,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl: caFile
        ? { ca: readFileSync(caFile, "utf8"), rejectUnauthorized: true, verifyIdentity: true }
        : undefined,
    // MySQL 8.4 uses caching_sha2_password. Opt in only on a trusted local or Railway private network.
    allowPublicKeyRetrieval:
        !caFile && privateHost && process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === "true",
    waitForConnections: true,
    connectionLimit: 10,
    // Bound outstanding waiters under load and fail rather than growing memory indefinitely.
    queueLimit: 100,
    connectTimeout: 5000,
});

export default pool;
