import { randomBytes } from "node:crypto";
import { Router } from "express";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { HttpError, requireAuthSession } from "../../http";
import { account, issueSession } from "../auth/AuthRoutes";
import { limitAccount, limitIp, protectAuthMutation, setSession } from "../auth/AuthSecurity";
import { password, text } from "../auth/AuthValidation";
import { verifyPassword } from "../auth/Password";
import { inTransaction } from "../tickets/TicketService";
import { base32, decryptSecret, encryptSecret, matchingStep, mfaConfigured } from "./Totp";
import {
    challengeHash,
    clearChallenge,
    newRecoveryCodes,
    securityEvent,
    verifyFactor,
} from "./SecurityService";

export const securityRoutes = Router();
securityRoutes.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

async function lockAccount(db: PoolConnection, user: string) {
    const [[row]] = await db.execute<RowDataPacket[]>(
        "SELECT password_hash,email FROM users WHERE id=? AND is_active=1 AND deleted_at IS NULL FOR UPDATE",
        [user],
    );
    if (!row) throw new HttpError(401, "Account unavailable");
    return row;
}
async function lockSession(db: PoolConnection, user: string, hash: string) {
    const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT id FROM user_sessions WHERE user_id=? AND token_hash=? AND revoked_at IS NULL AND deleted_at IS NULL AND expires_at>NOW(3) FOR UPDATE",
        [user, hash],
    );
    if (!rows.length) throw new HttpError(401, "Session expired");
}
async function verifyCurrentPassword(user: string, value: unknown) {
    limitAccount("mfa-password", user, 10);
    const [[record]] = await pool.execute<RowDataPacket[]>(
        "SELECT password_hash FROM users WHERE id=?",
        [user],
    );
    if (!(await verifyPassword(password(value, false), record?.password_hash ?? null)))
        throw new HttpError(403, "Incorrect password or no local password.");
    return record.password_hash as string;
}

securityRoutes.post("/verify", protectAuthMutation, async (req, res) => {
    limitIp(req, "mfa-login", 30);
    const hash = challengeHash(req),
        code = text(req.body?.code, "verification code", 32);
    const [[pending]] = await pool.execute<RowDataPacket[]>(
        "SELECT user_id FROM account_mfa_challenges WHERE token_hash=? AND expires_at>NOW(3)",
        [hash],
    );
    if (!pending) throw new HttpError(401, "Verification expired. Sign in again.");
    const user = String(pending.user_id);
    limitAccount("mfa-login", user, 15);
    const result = await inTransaction(async (db) => {
        await lockAccount(db, user);
        const [[challenge]] = await db.execute<RowDataPacket[]>(
            "SELECT method,attempts FROM account_mfa_challenges WHERE user_id=? AND token_hash=? AND expires_at>NOW(3) FOR UPDATE",
            [user, hash],
        );
        if (!challenge || challenge.attempts >= 5) return null;
        const [[factor]] = await db.execute<RowDataPacket[]>(
            "SELECT * FROM account_mfa WHERE user_id=? AND enabled=1 FOR UPDATE",
            [user],
        );
        if (!factor) return null;
        const valid = await verifyFactor(db, user, factor, code);
        if (!valid) {
            await db.execute(
                "UPDATE account_mfa_challenges SET attempts=attempts+1 WHERE user_id=?",
                [user],
            );
            await securityEvent(db, user, "mfa_failed", req);
            return null;
        }
        await db.execute("DELETE FROM account_mfa_challenges WHERE user_id=?", [user]);
        if (valid === "recovery") await securityEvent(db, user, "recovery_code_used", req);
        return {
            profile: await account(user, db),
            token: await issueSession(db, user, req, true, challenge.method + "_mfa"),
        };
    }, true);
    if (!result)
        throw new HttpError(
            401,
            "Incorrect code or expired challenge. Sign in again after five attempts.",
        );
    clearChallenge(res);
    setSession(res, result.token);
    res.json(result.profile);
});

securityRoutes.get("/", requireAuthSession, async (_req, res) => {
    const user = res.locals.userId;
    const [[factor]] = await pool.execute<RowDataPacket[]>(
        "SELECT enabled FROM account_mfa WHERE user_id=?",
        [user],
    );
    const [[codes]] = await pool.execute<RowDataPacket[]>(
        "SELECT COUNT(*) total FROM account_recovery_codes WHERE user_id=? AND used_at IS NULL",
        [user],
    );
    const [events] = await pool.execute<RowDataPacket[]>(
        `SELECT CAST(id AS CHAR) id,action,ip_address ipAddress,user_agent userAgent,
        DATE_FORMAT(created_at,'%Y-%m-%d %H:%i:%s') createdAt
        FROM account_security_events WHERE user_id=? ORDER BY id DESC LIMIT 100`,
        [user],
    );
    res.json({
        data: {
            enabled: Boolean(factor?.enabled),
            configured: mfaConfigured(),
            recoveryRemaining: Number(codes.total),
            events,
        },
    });
});

securityRoutes.post("/setup", protectAuthMutation, requireAuthSession, async (req, res) => {
    const user = String(res.locals.userId),
        hash = String(res.locals.sessionHash);
    const digest = await verifyCurrentPassword(user, req.body?.password);
    const secret = randomBytes(20);
    await inTransaction(async (db) => {
        const row = await lockAccount(db, user);
        if (row.password_hash !== digest) throw new HttpError(409, "Password changed. Try again.");
        await lockSession(db, user, hash);
        const [[factor]] = await db.execute<RowDataPacket[]>(
            "SELECT enabled FROM account_mfa WHERE user_id=? FOR UPDATE",
            [user],
        );
        if (factor?.enabled) throw new HttpError(409, "Two-step verification is already enabled.");
        await db.execute(
            `INSERT INTO account_mfa(user_id,encrypted_secret,setup_session_hash,setup_expires_at)
          VALUES (?,?,?,DATE_ADD(NOW(3),INTERVAL 10 MINUTE))
          ON DUPLICATE KEY UPDATE encrypted_secret=VALUES(encrypted_secret),setup_session_hash=VALUES(setup_session_hash),setup_expires_at=VALUES(setup_expires_at),last_step=-1`,
            [user, encryptSecret(user, secret), hash],
        );
    }, true);
    res.json({ data: { secret: base32(secret) } });
});
securityRoutes.post("/enable", protectAuthMutation, requireAuthSession, async (req, res) => {
    const user = String(res.locals.userId),
        hash = String(res.locals.sessionHash);
    const code = text(req.body?.code, "verification code", 32);
    limitAccount("mfa-enable", user, 10);
    const codes = await inTransaction(async (db) => {
        await lockAccount(db, user);
        await lockSession(db, user, hash);
        const [[factor]] = await db.execute<RowDataPacket[]>(
            "SELECT encrypted_secret FROM account_mfa WHERE user_id=? AND enabled=0 AND setup_session_hash=? AND setup_expires_at>NOW(3) FOR UPDATE",
            [user, hash],
        );
        if (!factor) throw new HttpError(409, "Set up your authenticator again.");
        const step = matchingStep(decryptSecret(user, factor.encrypted_secret), code, -1);
        if (step === null) throw new HttpError(400, "Incorrect authenticator code.");
        await db.execute(
            "UPDATE account_mfa SET enabled=1,last_step=?,setup_session_hash=NULL,setup_expires_at=NULL WHERE user_id=?",
            [step, user],
        );
        await db.execute(
            "UPDATE user_sessions SET revoked_at=NOW(3) WHERE user_id=? AND token_hash<>? AND revoked_at IS NULL AND deleted_at IS NULL",
            [user, hash],
        );
        await db.execute("DELETE FROM account_mfa_challenges WHERE user_id=?", [user]);
        await securityEvent(db, user, "mfa_enabled", req);
        return newRecoveryCodes(db, user);
    }, true);
    res.json({ data: { codes } });
});

for (const action of ["disable", "rotate-recovery"] as const) {
    securityRoutes.post("/" + action, protectAuthMutation, requireAuthSession, async (req, res) => {
        const user = String(res.locals.userId),
            hash = String(res.locals.sessionHash);
        const digest = await verifyCurrentPassword(user, req.body?.password);
        const code = text(req.body?.code, "verification code", 32);
        limitAccount("mfa-change", user, 10);
        const result = await inTransaction(async (db) => {
            const row = await lockAccount(db, user);
            if (row.password_hash !== digest)
                throw new HttpError(409, "Password changed. Try again.");
            await lockSession(db, user, hash);
            const [[factor]] = await db.execute<RowDataPacket[]>(
                "SELECT * FROM account_mfa WHERE user_id=? AND enabled=1 FOR UPDATE",
                [user],
            );
            if (!factor) throw new HttpError(409, "Two-step verification is not enabled.");
            if (!(await verifyFactor(db, user, factor, code))) {
                await securityEvent(db, user, "mfa_failed", req);
                return null;
            }
            await db.execute("DELETE FROM account_mfa_challenges WHERE user_id=?", [user]);
            await db.execute(
                "UPDATE user_sessions SET revoked_at=NOW(3) WHERE user_id=? AND token_hash<>? AND revoked_at IS NULL AND deleted_at IS NULL",
                [user, hash],
            );
            if (action === "disable") {
                await db.execute("DELETE FROM account_recovery_codes WHERE user_id=?", [user]);
                await db.execute("DELETE FROM account_mfa WHERE user_id=?", [user]);
                await securityEvent(db, user, "mfa_disabled", req);
                return { codes: [] as string[] };
            }
            await securityEvent(db, user, "recovery_codes_rotated", req);
            return { codes: await newRecoveryCodes(db, user) };
        }, true);
        if (!result) throw new HttpError(403, "Incorrect verification code.");
        res.json({ data: result });
    });
}
