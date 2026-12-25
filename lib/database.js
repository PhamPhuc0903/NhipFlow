import { readFileSync } from "node:fs";
import mysql from "mysql2/promise";

const host = process.env.DB_HOST;
const caFile = process.env.DB_SSL_CA_FILE;
const localHost = ["localhost", "127.0.0.1", "::1", "db"].includes(host);

const pool = mysql.createPool({
    host,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl: caFile
        ? { ca: readFileSync(caFile, "utf8"), rejectUnauthorized: true, verifyIdentity: true }
        : undefined,
    // MySQL 8.4 uses caching_sha2_password. Opt in only on a trusted local network.
    allowPublicKeyRetrieval:
        !caFile && localHost && process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === "true",
    waitForConnections: true,
    connectionLimit: 10,
});

export default pool;
