import type { RequestHandler } from "express";
import { createHash } from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import pool from "../../../lib/database.js";

export class HttpError extends Error {
    constructor(
        public readonly status: number,
        message: string,
    ) {
        super(message);
    }
}

export function uuid(value: unknown, field: string) {
    if (
        typeof value !== "string" ||
        !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
    ) {
        throw new HttpError(400, "Invalid " + field);
    }
    return value.toLowerCase();
}

export function day(value: unknown, field: string) {
    if (typeof value === "string" && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) {
        const parsed = new Date(value + "T00:00:00Z");
        if (Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value) {
            return value;
        }
    }
    throw new HttpError(400, "Invalid " + field + ". Expected YYYY-MM-DD.");
}

// Bind every query to an active session. Never accept an actor ID in the request body.
function sessionGuard(allowNotificationPatch = false, allowAuthMutation = false): RequestHandler {
    return async (req, res, next) => {
        const auth = req.get("authorization");
        const cookie = req.get("cookie")?.match(/(?:^|;\s*)tm_session=([^;]+)/)?.[1];
        const cookiePatch = allowNotificationPatch && req.method === "PATCH";
        if (cookiePatch && cookie && !auth) {
            const origin = req.get("origin");
            const sameOrigin =
                req.get("sec-fetch-site") === "same-origin" ||
                origin === req.protocol + "://" + req.get("host");
            const allowed = sameOrigin || (origin && origin === process.env.FRONTEND_ORIGIN);
            if (
                !allowed ||
                !req.is("application/json") ||
                req.get("x-tm-request") !== "notifications"
            ) {
                throw new HttpError(403, "Invalid notification request");
            }
        }
        const token = auth
            ? /^Bearer (\S+)$/i.exec(auth)?.[1]
            : req.method === "GET" || cookiePatch || allowAuthMutation
              ? cookie
              : undefined;
        if (!token) throw new HttpError(401, "Session required");
        const hash = createHash("sha256").update(token).digest("hex");
        const [rows] = await pool.execute<RowDataPacket[]>(
            `SELECT s.user_id,s.id, (s.last_seen_at IS NULL OR s.last_seen_at < NOW(3) - INTERVAL 1 MINUTE) needs_touch FROM user_sessions s
                                                                                                                                 JOIN users u ON u.id = s.user_id AND u.is_active = 1 AND u.deleted_at IS NULL
             WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.deleted_at IS NULL
               AND s.expires_at > CURRENT_TIMESTAMP(3) LIMIT 1`,
            [hash],
        );
        if (!rows.length) throw new HttpError(401, "Invalid or expired session");
        if (rows[0].needs_touch)
            await pool.execute(
                "UPDATE user_sessions SET last_seen_at=NOW(3) WHERE id=? AND revoked_at IS NULL AND deleted_at IS NULL AND (last_seen_at IS NULL OR last_seen_at < NOW(3)-INTERVAL 1 MINUTE)",
                [rows[0].id],
            );
        res.locals.userId = rows[0].user_id;
        res.locals.sessionHash = hash;
        res.set("Cache-Control", "private, no-store");
        next();
    };
}

export const requireSession = sessionGuard();
export const requireNotificationSession = sessionGuard(true);
export const requireAuthSession = sessionGuard(false, true);

// Browser ticket mutations use the existing HttpOnly session, with a separate CSRF guard.
// Bearer clients continue to work without browser-specific headers.
function ticketGuard(binaryUpload = false): RequestHandler {
    return async (req, res, next) => {
        if (req.method !== "GET" && !req.get("authorization")) {
            if (req.get("x-tm-request") !== "tickets") throw new HttpError(401, "Session required");
            const origin = req.get("origin");
            const allowed =
                origin &&
                (origin === req.protocol + "://" + req.get("host") ||
                    origin === process.env.FRONTEND_ORIGIN ||
                    req.get("sec-fetch-site") === "same-origin");
            if (
                !allowed ||
                !(
                    req.is("application/json") ||
                    (binaryUpload && req.method === "POST" && req.is("application/octet-stream"))
                )
            )
                throw new HttpError(403, "Invalid ticket request");
        }
        return requireAuthSession(req, res, next);
    };
}
export const requireTicketSession = ticketGuard();
export const requireAttachmentSession = ticketGuard(true);
