import { createHash, randomBytes } from "node:crypto";
import type { Request, RequestHandler, Response } from "express";
import { HttpError } from "../../http";

const rememberedSessionSeconds = 7 * 24 * 60 * 60;
const browserSessionSeconds = 12 * 60 * 60;

export function sessionLifetime(rememberMe: boolean) {
    return rememberMe ? rememberedSessionSeconds : browserSessionSeconds;
}
export const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
export const newToken = () => randomBytes(32).toString("hex");

export function publicUrl() {
    const url = new URL(process.env.APP_PUBLIC_URL || "http://localhost:5173");
    if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.pathname !== "/" ||
        url.search ||
        url.hash
    )
        throw new Error("APP_PUBLIC_URL must be an HTTP(S) origin");
    return url;
}

function cookieOptions() {
    return {
        httpOnly: true,
        sameSite: "lax" as const,
        secure: publicUrl().protocol === "https:",
        path: "/api",
    };
}

export function setSession(res: Response, token: string, rememberMe = true) {
    res.clearCookie("tm_session", { ...cookieOptions(), path: "/api/notifications" });
    res.cookie("tm_session", token, {
        ...cookieOptions(),
        ...(rememberMe ? { maxAge: sessionLifetime(true) * 1000 } : {}),
    });
}

export function clearSession(res: Response) {
    res.clearCookie("tm_session", { ...cookieOptions(), path: "/api/notifications" });
    res.clearCookie("tm_session", cookieOptions());
}

export const protectAuthMutation: RequestHandler = (req, res, next) => {
    res.set("Cache-Control", "no-store");
    const origin = req.get("origin");
    // The configured public origin is authoritative behind a reverse proxy.
    const allowed =
        origin && (origin === publicUrl().origin || origin === process.env.FRONTEND_ORIGIN);
    if (!allowed || !req.is("application/json") || req.get("x-tm-request") !== "auth") {
        throw new HttpError(403, "Invalid authentication request");
    }
    next();
};

const buckets = new Map<string, { count: number; expires: number }>();
const windowMs = 15 * 60 * 1000;
let nextSweep = 0;

function consume(key: string, limit: number) {
    const now = Date.now();
    if (now >= nextSweep) {
        for (const [id, bucket] of buckets) if (bucket.expires <= now) buckets.delete(id);
        nextSweep = now + 60_000;
    }
    const previous = buckets.get(key);
    if (previous && previous.expires > now) {
        if (previous.count >= limit)
            throw new HttpError(429, "Too many requests. Try again later.");
        previous.count++;
        return;
    }
    if (buckets.size >= 20000) throw new HttpError(429, "Too many requests. Try again later.");
    buckets.set(key, { count: 1, expires: now + windowMs });
}

export function limitIp(req: Request, operation: string, limit: number) {
    consume(operation + ":ip:" + (req.ip ?? "unknown"), limit);
}

export function limitAccount(operation: string, account: string, limit: number) {
    consume(operation + ":account:" + tokenHash(account.toLowerCase()), limit);
}
