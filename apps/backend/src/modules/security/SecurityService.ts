import { randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import type { PoolConnection, RowDataPacket, ResultSetHeader } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { HttpError } from "../../http";
import { newToken, publicUrl, tokenHash } from "../auth/AuthSecurity";
import { decryptSecret, matchingStep } from "./Totp";

export async function securityEvent(
    db: PoolConnection | typeof pool,
    user: string,
    action: string,
    req: Request,
) {
    await db.execute(
        "INSERT INTO account_security_events(user_id,action,ip_address,user_agent) VALUES (?,?,?,?)",
        [user, action, req.ip?.slice(0, 45) ?? null, req.get("user-agent")?.slice(0, 512) ?? null],
    );
}
export async function invalidateMfaAttempt(db: PoolConnection, user: string) {
    await db.execute("DELETE FROM account_mfa_challenges WHERE user_id=?", [user]);
    await db.execute("DELETE FROM account_mfa WHERE user_id=? AND enabled=0", [user]);
}
export async function startMfaChallenge(
    db: PoolConnection,
    user: string,
    method: "password" | "google",
    req: Request,
) {
    // All factor changes and login completion serialize on the user row.
    await db.execute("SELECT id FROM users WHERE id=? FOR UPDATE", [user]);
    const [[factor]] = await db.execute<RowDataPacket[]>(
        "SELECT enabled FROM account_mfa WHERE user_id=? FOR UPDATE",
        [user],
    );
    if (!factor?.enabled) return null;
    const token = newToken();
    await db.execute(
        `INSERT INTO account_mfa_challenges(user_id,token_hash,method,expires_at)
        VALUES (?,?,?,DATE_ADD(NOW(3),INTERVAL 5 MINUTE))
        ON DUPLICATE KEY UPDATE token_hash=VALUES(token_hash),method=VALUES(method),expires_at=VALUES(expires_at),attempts=0`,
        [user, tokenHash(token), method],
    );
    await securityEvent(db, user, method + "_mfa_challenge", req);
    return token;
}
const challengeCookie = "tm_mfa";
const options = () => ({
    httpOnly: true,
    sameSite: "lax" as const,
    secure: publicUrl().protocol === "https:",
    path: "/api/auth/security",
});
export function setChallenge(res: Response, token: string) {
    res.cookie(challengeCookie, token, { ...options(), maxAge: 300000 });
}
export function clearChallenge(res: Response) {
    res.clearCookie(challengeCookie, options());
}
export function challengeHash(req: Request) {
    const token = req.get("cookie")?.match(/(?:^|;\s*)tm_mfa=([a-f0-9]{64})(?:;|$)/)?.[1];
    if (!token) throw new HttpError(401, "Verification expired. Sign in again.");
    return tokenHash(token);
}
export async function verifyFactor(
    db: PoolConnection,
    user: string,
    factor: RowDataPacket,
    code: string,
) {
    if (/^[0-9a-f]{24}$/i.test(code)) {
        const [result] = await db.execute<ResultSetHeader>(
            "UPDATE account_recovery_codes SET used_at=NOW(3) WHERE user_id=? AND code_hash=? AND used_at IS NULL",
            [user, tokenHash(code.toLowerCase())],
        );
        return result.affectedRows === 1 ? "recovery" : null;
    }
    const step = matchingStep(
        decryptSecret(user, factor.encrypted_secret),
        code,
        Number(factor.last_step),
    );
    if (step === null) return null;
    await db.execute("UPDATE account_mfa SET last_step=? WHERE user_id=?", [step, user]);
    return "totp";
}
export async function newRecoveryCodes(db: PoolConnection, user: string) {
    await db.execute("DELETE FROM account_recovery_codes WHERE user_id=?", [user]);
    const codes = Array.from({ length: 10 }, () => randomBytes(12).toString("hex"));
    for (const code of codes)
        await db.execute("INSERT INTO account_recovery_codes(user_id,code_hash) VALUES (?,?)", [
            user,
            tokenHash(code),
        ]);
    return codes;
}
