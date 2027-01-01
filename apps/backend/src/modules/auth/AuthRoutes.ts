import { Router, type Request } from "express";
import type { PoolConnection, RowDataPacket, ResultSetHeader } from "mysql2/promise";
import type { AccountProfile } from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { HttpError, requireAuthSession, uuid } from "../../http";
import { hashPassword, verifyPassword } from "./Password";
import { birthday, bodyRecord, email, nation, password, text, username } from "./AuthValidation";
import {
    clearSession,
    limitAccount,
    limitIp,
    newToken,
    protectAuthMutation,
    setSession,
    sessionLifetime,
    tokenHash,
} from "./AuthSecurity";
import { sendPasswordChangedMail, sendResetMail } from "./ResetMail";

import {
    clearChallenge,
    invalidateMfaAttempt,
    securityEvent,
    setChallenge,
    startMfaChallenge,
} from "../security/SecurityService";

export const authRoutes = Router();
authRoutes.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

async function transaction<T>(run: (db: PoolConnection) => Promise<T>) {
    const db = await pool.getConnection();
    try {
        await db.beginTransaction();
        const result = await run(db);
        await db.commit();
        return result;
    } catch (error) {
        await db.rollback();
        throw error;
    } finally {
        db.release();
    }
}

export async function account(
    id: string,
    db: PoolConnection | typeof pool = pool,
): Promise<AccountProfile> {
    const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT id, email, username, full_name, DATE_FORMAT(dob, '%Y-%m-%d') dob, nation,
           avatar_url, email_verified, password_hash IS NOT NULL has_password
         FROM users WHERE id = ? AND deleted_at IS NULL AND is_active = 1`,
        [id],
    );
    const row = rows[0];
    if (!row) throw new HttpError(401, "Account unavailable");
    return {
        id: row.id,
        email: row.email,
        username: row.username,
        fullName: row.full_name,
        dob: row.dob,
        nation: row.nation,
        avatarUrl: row.avatar_url,
        emailVerified: Boolean(row.email_verified),
        hasPassword: Boolean(row.has_password),
    };
}

export async function issueSession(
    db: PoolConnection,
    id: string,
    req: Request,
    rememberMe = true,
    method = "session_created",
) {
    const token = newToken();
    await db.execute(
        `INSERT INTO user_sessions (user_id, token_hash, user_agent, ip_address, expires_at)
         VALUES (?, ?, ?, ?, TIMESTAMPADD(SECOND, ?, CURRENT_TIMESTAMP(3)))`,
        [
            id,
            tokenHash(token),
            req.get("user-agent")?.slice(0, 512) ?? null,
            req.ip?.slice(0, 45) ?? null,
            sessionLifetime(rememberMe),
        ],
    );
    await securityEvent(db, id, method, req);
    return token;
}

function duplicate(error: unknown): never {
    if (typeof error === "object" && error && "code" in error && error.code === "ER_DUP_ENTRY") {
        throw new HttpError(409, "Username or email is already in use.");
    }
    throw error;
}

async function lockUser(db: PoolConnection, id: string) {
    const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT password_hash, email FROM users WHERE id = ? AND is_active = 1 AND deleted_at IS NULL FOR UPDATE",
        [id],
    );
    return rows[0];
}

async function invalidateResets(db: PoolConnection, id: string) {
    await db.execute(
        `UPDATE auth_tokens SET used_at = CURRENT_TIMESTAMP(3)
         WHERE user_id = ? AND purpose = 'password_reset' AND used_at IS NULL AND deleted_at IS NULL`,
        [id],
    );
}

async function revokeSessions(db: PoolConnection, id: string) {
    await db.execute(
        "UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP(3) WHERE user_id = ? AND revoked_at IS NULL AND deleted_at IS NULL",
        [id],
    );
}

authRoutes.post("/register", protectAuthMutation, async (req, res) => {
    limitIp(req, "register", 10);
    const body = bodyRecord(req.body);
    const address = email(body.email);
    const handle = username(body.username);
    const fullName = text(body.fullName, "full name", 255);
    if (body.rememberMe !== undefined && typeof body.rememberMe !== "boolean")
        throw new HttpError(400, "Remember me must be a boolean");
    // Preserve the behavior of clients created before the checkbox was added.
    const rememberMe = body.rememberMe !== false;
    const digest = await hashPassword(password(body.password));
    const result = await transaction(async (db) => {
        const [[row]] = await db.query<RowDataPacket[]>("SELECT UUID() id");
        const id: string = row.id;
        await db.execute(
            "INSERT INTO users (id, email, username, full_name, password_hash) VALUES (?, ?, ?, ?, ?)",
            [id, address, handle, fullName, digest],
        );
        await db.execute(
            "INSERT INTO auth_identities (user_id, provider, provider_user_id) VALUES (?, 'local', ?)",
            [id, id],
        );
        const session = await issueSession(db, id, req, rememberMe, "registered");
        return { profile: await account(id, db), session };
    }).catch(duplicate);
    clearChallenge(res);
    setSession(res, result.session, rememberMe);
    res.status(201).json(result.profile);
});

authRoutes.post("/login", protectAuthMutation, async (req, res) => {
    limitIp(req, "login", 25);
    const body = bodyRecord(req.body);
    const identifier = text(body.identifier, "email or username", 255);
    limitAccount("login", identifier, 10);
    const secret = password(body.password, false);
    const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT id, password_hash FROM users WHERE ${identifier.includes("@") ? "email" : "username"} = ?
                                               AND is_active = 1 AND deleted_at IS NULL LIMIT 1`,
        [identifier],
    );
    const row = rows[0];
    if (!(await verifyPassword(secret, row?.password_hash ?? null)) || !row) {
        if (row) await securityEvent(pool, row.id, "password_login_failed", req);
        throw new HttpError(401, "Incorrect email, username or password.");
    }
    const result = await transaction(async (db) => {
        const current = await lockUser(db, row.id);
        if (!current || current.password_hash !== row.password_hash)
            throw new HttpError(401, "Incorrect email, username or password.");
        const challenge = await startMfaChallenge(db, row.id, "password", req);
        if (challenge) return { challenge };
        return {
            profile: await account(row.id, db),
            session: await issueSession(db, row.id, req, true, "password_login"),
        };
    });
    if ("challenge" in result && result.challenge) {
        clearSession(res);
        setChallenge(res, result.challenge);
        res.status(202).json({ mfaRequired: true });
        return;
    }
    clearChallenge(res);
    setSession(res, result.session!);
    res.json(result.profile);
});

authRoutes.get("/me", requireAuthSession, async (_req, res) => {
    res.json(await account(res.locals.userId));
});

authRoutes.post("/logout", protectAuthMutation, requireAuthSession, async (req, res) => {
    await pool.execute(
        "UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP(3) WHERE token_hash = ? AND user_id = ? AND revoked_at IS NULL",
        [res.locals.sessionHash, res.locals.userId],
    );
    await securityEvent(pool, res.locals.userId, "logout", req);
    clearChallenge(res);
    clearSession(res);
    res.status(204).end();
});

authRoutes.patch("/profile", protectAuthMutation, requireAuthSession, async (req, res) => {
    const body = bodyRecord(req.body);
    const values = [
        username(body.username),
        text(body.fullName, "full name", 255),
        birthday(body.dob),
        nation(body.nation),
    ];
    try {
        await pool.execute(
            "UPDATE users SET username = ?, full_name = ?, dob = ?, nation = ? WHERE id = ? AND is_active = 1 AND deleted_at IS NULL",
            [...values, res.locals.userId],
        );
    } catch (error) {
        duplicate(error);
    }
    res.json(await account(res.locals.userId));
});

authRoutes.post("/forgot-password", protectAuthMutation, async (req, res) => {
    limitIp(req, "forgot", 12);
    const address = email(bodyRecord(req.body).email);
    // Account throttling is intentionally not distinguishable from success.
    const accepted = () =>
        res
            .status(202)
            .json({ message: "If an account exists, a password reset email will be sent." });
    try {
        limitAccount("forgot", address, 4);
    } catch {
        accepted();
        return;
    }
    // Respond before lookup or SMTP, so response timing doesn't reveal account existence.
    accepted();
    try {
        const [rows] = await pool.execute<RowDataPacket[]>(
            "SELECT id, email FROM users WHERE email = ? AND is_active = 1 AND deleted_at IS NULL AND password_hash IS NOT NULL LIMIT 1",
            [address],
        );
        const row = rows[0];
        if (!row) return;
        const token = newToken();
        const hash = tokenHash(token);
        const created = await transaction(async (db) => {
            if (!(await lockUser(db, row.id))?.password_hash) return false;
            await invalidateResets(db, row.id);
            await db.execute(
                "INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at) VALUES (?, 'password_reset', ?, CURRENT_TIMESTAMP(3) + INTERVAL 30 MINUTE)",
                [row.id, hash],
            );
            return true;
        });
        if (created) {
            try {
                await sendResetMail(row.email, token);
            } catch (error) {
                await pool.execute(
                    "UPDATE auth_tokens SET used_at = CURRENT_TIMESTAMP(3) WHERE token_hash = ? AND used_at IS NULL",
                    [hash],
                );
                throw error;
            }
        }
    } catch {
        console.error("Password reset delivery failed");
    }
});

authRoutes.post("/reset-password", protectAuthMutation, async (req, res) => {
    limitIp(req, "reset", 15);
    const body = bodyRecord(req.body);
    const token = text(body.token, "reset token", 64);
    if (!/^[a-f0-9]{64}$/.test(token)) throw new HttpError(400, "Invalid or expired reset link.");
    const secret = password(body.password);
    const hash = tokenHash(token);
    const [rows] = await pool.execute<RowDataPacket[]>(
        "SELECT user_id FROM auth_tokens WHERE token_hash = ? AND purpose = 'password_reset' AND used_at IS NULL AND deleted_at IS NULL AND expires_at > CURRENT_TIMESTAMP(3)",
        [hash],
    );
    const row = rows[0];
    if (!row) throw new HttpError(400, "Invalid or expired reset link.");
    const digest = await hashPassword(secret);
    await transaction(async (db) => {
        if (!(await lockUser(db, row.user_id))?.password_hash)
            throw new HttpError(400, "Invalid or expired reset link.");
        const [changed] = await db.execute<ResultSetHeader>(
            "UPDATE auth_tokens SET used_at = CURRENT_TIMESTAMP(3) WHERE token_hash = ? AND purpose = 'password_reset' AND used_at IS NULL AND deleted_at IS NULL AND expires_at > CURRENT_TIMESTAMP(3)",
            [hash],
        );
        if (changed.affectedRows !== 1) throw new HttpError(400, "Invalid or expired reset link.");
        await db.execute("UPDATE users SET password_hash = ? WHERE id = ?", [digest, row.user_id]);
        await invalidateResets(db, row.user_id);
        await revokeSessions(db, row.user_id);
        await invalidateMfaAttempt(db, row.user_id);
        await securityEvent(db, row.user_id, "password_reset", req);
    });
    // Do not implicitly sign in after reset.
    clearChallenge(res);
    clearSession(res);
    res.status(204).end();
});

authRoutes.post("/change-password", protectAuthMutation, requireAuthSession, async (req, res) => {
    const id = res.locals.userId as string;
    limitAccount("change-password", id, 8);
    const body = bodyRecord(req.body);
    const current = password(body.currentPassword, false);
    const updated = password(body.password);
    const [rows] = await pool.execute<RowDataPacket[]>(
        "SELECT password_hash FROM users WHERE id = ?",
        [id],
    );
    if (!(await verifyPassword(current, rows[0]?.password_hash ?? null)))
        throw new HttpError(400, "Incorrect current password.");
    const digest = await hashPassword(updated);
    const session = await transaction(async (db) => {
        const row = await lockUser(db, id);
        if (!row || row.password_hash !== rows[0]?.password_hash)
            throw new HttpError(409, "Password changed. Sign in again.");
        const [sessions] = await db.execute<RowDataPacket[]>(
            `SELECT TIMESTAMPDIFF(SECOND, created_at, expires_at) AS lifetime
             FROM user_sessions WHERE token_hash = ? AND user_id = ? AND revoked_at IS NULL
                                  AND deleted_at IS NULL AND expires_at > CURRENT_TIMESTAMP(3) FOR UPDATE`,
            [res.locals.sessionHash, id],
        );
        if (!sessions.length) throw new HttpError(401, "Invalid or expired session");
        const rememberMe = Number(sessions[0].lifetime) > sessionLifetime(false);
        await db.execute("UPDATE users SET password_hash = ? WHERE id = ?", [digest, id]);
        await invalidateResets(db, id);
        await revokeSessions(db, id);
        await invalidateMfaAttempt(db, id);
        await securityEvent(db, id, "password_changed", req);
        return {
            token: await issueSession(db, id, req, rememberMe),
            rememberMe,
            email: String(row.email),
        };
    });
    setSession(res, session.token, session.rememberMe);
    res.status(204).end();
    // A mail outage must never undo an already committed password change.
    void sendPasswordChangedMail(session.email).catch(() =>
        console.error("Password change email failed"),
    );
});

authRoutes.get("/sessions", requireAuthSession, async (_req, res) => {
    const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT id,user_agent userAgent,ip_address ipAddress,DATE_FORMAT(COALESCE(last_seen_at,created_at),'%Y-%m-%d %H:%i:%s.%f') lastSeenAt,DATE_FORMAT(created_at,'%Y-%m-%d %H:%i:%s.%f') createdAt,
                DATE_FORMAT(expires_at,'%Y-%m-%d %H:%i:%s.%f') expiresAt,(token_hash=?) isCurrent
         FROM user_sessions WHERE user_id=? AND revoked_at IS NULL AND deleted_at IS NULL AND expires_at>NOW(3)
         ORDER BY isCurrent DESC,created_at DESC,id DESC LIMIT 100`,
        [res.locals.sessionHash, res.locals.userId],
    );
    res.json({ data: rows.map((row) => ({ ...row, isCurrent: Boolean(row.isCurrent) })) });
});

authRoutes.delete("/sessions/:id", protectAuthMutation, requireAuthSession, async (req, res) => {
    const id = uuid(req.params.id, "session ID"),
        user = res.locals.userId;
    limitAccount("session-revoke", user, 60);
    const [result] = await pool.execute<ResultSetHeader>(
        `UPDATE user_sessions SET revoked_at=NOW(3) WHERE id=? AND user_id=?
                                                      AND token_hash<>? AND revoked_at IS NULL AND deleted_at IS NULL AND expires_at>NOW(3)`,
        [id, user, res.locals.sessionHash],
    );
    if (!result.affectedRows)
        throw new HttpError(404, "Other active session not found. Use Log out for this device.");
    await securityEvent(pool, user, "session_revoked", req);
    res.json({ success: true });
});

authRoutes.post(
    "/sessions/revoke-others",
    protectAuthMutation,
    requireAuthSession,
    async (req, res) => {
        const user = res.locals.userId;
        limitAccount("session-revoke-all", user, 10);
        const [result] = await pool.execute<ResultSetHeader>(
            `UPDATE user_sessions SET revoked_at=NOW(3) WHERE user_id=? AND token_hash<>?
                                                          AND revoked_at IS NULL AND deleted_at IS NULL AND expires_at>NOW(3)`,
            [user, res.locals.sessionHash],
        );
        if (result.affectedRows) await securityEvent(pool, user, "other_sessions_revoked", req);
        res.json({ data: { count: result.affectedRows } });
    },
);
