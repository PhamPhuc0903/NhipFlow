import { createHash, randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import type { RowDataPacket } from "mysql2/promise";
import { HttpError, requireAuthSession } from "../../http";
import { issueSession } from "../auth/AuthRoutes";
import {
    clearSession,
    limitIp,
    newToken,
    protectAuthMutation,
    publicUrl,
    setSession,
    tokenHash,
} from "../auth/AuthSecurity";
import { clearChallenge, setChallenge, startMfaChallenge } from "../security/SecurityService";
import { email } from "../auth/AuthValidation";
import { inTransaction } from "../tickets/TicketService";
import { mapGoogleEvent, monthRange } from "./GoogleEvents";

export const googleRoutes = Router();
const enabled = () =>
    Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
const ttl = 10 * 60 * 1000;
const cookieName = "tm_google_state";
const cookieOptions = () => ({
    httpOnly: true,
    sameSite: "lax" as const,
    secure: publicUrl().protocol === "https:",
    path: "/api/google",
});
const cookie = (req: Request, name: string) =>
    req
        .get("cookie")
        ?.split(/;\s*/)
        .find((value) => value.startsWith(name + "="))
        ?.slice(name.length + 1);
type Intent =
    { kind: "login" } | { kind: "calendar"; user: string; session: string; month: string };
type Flow = Intent & { nonce: string; verifier: string; expires: number };
const flows = new Map<string, Flow>();
const redirectUri = () => publicUrl().origin + "/api/google/callback";

googleRoutes.get("/status", (_req, res) => {
    res.set("Cache-Control", "no-store").json({ enabled: enabled() });
});

function begin(req: Request, res: Response, intent: Intent) {
    if (!enabled()) throw new HttpError(503, "Google integration is not configured.");
    limitIp(req, "google-start", 20);
    const now = Date.now();
    for (const [key, flow] of flows) if (flow.expires <= now) flows.delete(key);
    if (flows.size >= 5000) throw new HttpError(429, "Too many pending Google requests.");
    const state = newToken(),
        nonce = newToken(),
        verifier = newToken();
    flows.set(state, { ...intent, nonce, verifier, expires: now + ttl });
    res.cookie(cookieName, nonce, { ...cookieOptions(), maxAge: ttl });
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID!,
        redirect_uri: redirectUri(),
        response_type: "code",
        scope:
            intent.kind === "login"
                ? "openid email profile"
                : "openid https://www.googleapis.com/auth/calendar.events.readonly",
        state,
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        code_challenge_method: "S256",
        prompt: "select_account",
    }).toString();
    res.json({ url: url.toString() });
}

googleRoutes.post("/login", protectAuthMutation, (req, res) => begin(req, res, { kind: "login" }));
googleRoutes.post("/calendar", protectAuthMutation, requireAuthSession, (req, res) => {
    const month = req.body?.month;
    if (typeof month !== "string") throw new HttpError(400, "Invalid month");
    try {
        monthRange(month);
    } catch {
        throw new HttpError(400, "Invalid month");
    }
    begin(req, res, {
        kind: "calendar",
        user: res.locals.userId,
        session: res.locals.sessionHash,
        month,
    });
});

async function googleJson(url: string | URL, init: RequestInit = {}) {
    const response = await fetch(url, {
        ...init,
        signal: init.signal
            ? AbortSignal.any([init.signal, AbortSignal.timeout(10000)])
            : AbortSignal.timeout(10000),
        redirect: "error",
    });
    if (!response.ok) throw new Error("Google request failed");
    return response.json();
}

async function login(
    req: Request,
    profile: { sub: string; email?: string; email_verified?: boolean; name?: string },
) {
    if (profile.email_verified !== true) throw new HttpError(403, "Unverified email");
    const address = email(profile.email);
    return inTransaction(async (db) => {
        const [identities] = await db.execute<RowDataPacket[]>(
            "SELECT i.user_id,u.is_active,u.deleted_at FROM auth_identities i JOIN users u ON u.id=i.user_id WHERE i.provider='google' AND i.provider_user_id=? AND i.deleted_at IS NULL FOR UPDATE",
            [profile.sub],
        );
        let id: string;
        if (identities.length) {
            if (!identities[0].is_active || identities[0].deleted_at)
                throw new HttpError(403, "Account unavailable");
            id = identities[0].user_id;
        } else {
            const [existing] = await db.execute<RowDataPacket[]>(
                "SELECT id FROM users WHERE email=? AND deleted_at IS NULL FOR UPDATE",
                [address],
            );
            if (existing.length) throw new HttpError(409, "Existing account");
            id = randomUUID();
            const name =
                typeof profile.name === "string"
                    ? [...profile.name.trim()].slice(0, 255).join("")
                    : "";
            await db.execute(
                "INSERT INTO users (id,email,username,full_name,email_verified) VALUES (?,?,?,?,1)",
                [id, address, "google_" + newToken().slice(0, 16), name || address],
            );
            await db.execute(
                "INSERT INTO auth_identities (user_id,provider,provider_user_id) VALUES (?,'google',?)",
                [id, profile.sub],
            );
        }
        const challenge = await startMfaChallenge(db, id, "google", req);
        if (challenge) return { challenge };
        return { session: await issueSession(db, id, req, true, "google_login") };
    });
}

async function importCalendar(
    flow: Extract<Flow, { kind: "calendar" }>,
    accessToken: string,
    subject: string,
) {
    const events = new Map<string, NonNullable<ReturnType<typeof mapGoogleEvent>>>();
    let pageToken: string | undefined;
    const deadline = AbortSignal.timeout(35000);
    for (let page = 0; page < 10; page++) {
        const url = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
        url.search = new URLSearchParams({
            ...monthRange(flow.month),
            timeZone: "Asia/Ho_Chi_Minh",
            singleEvents: "true",
            maxResults: "250",
            showDeleted: "false",
            ...(pageToken ? { pageToken } : {}),
        }).toString();
        const data = await googleJson(url, {
            headers: { Authorization: "Bearer " + accessToken },
            signal: deadline,
        });
        if (!data || (data.items !== undefined && !Array.isArray(data.items)))
            throw new Error("Invalid calendar response");
        for (const raw of data.items ?? []) {
            const mapped = mapGoogleEvent(raw, subject);
            if (mapped) events.set(mapped.externalId, mapped);
        }
        pageToken = typeof data.nextPageToken === "string" ? data.nextPageToken : undefined;
        if (!pageToken) break;
    }
    if (pageToken) throw new Error("Import limit exceeded");
    return inTransaction(async (db) => {
        const [sessions] = await db.execute<RowDataPacket[]>(
            "SELECT s.id FROM user_sessions s JOIN users u ON u.id=s.user_id AND u.is_active=1 AND u.deleted_at IS NULL WHERE s.user_id=? AND s.token_hash=? AND s.deleted_at IS NULL AND s.revoked_at IS NULL AND s.expires_at>NOW(3) FOR UPDATE",
            [flow.user, flow.session],
        );
        if (!sessions.length) throw new HttpError(401, "Session expired");
        await db.execute(
            "INSERT INTO calendar_connections (id,user_id,provider,provider_calendar_id) VALUES (?,?,'local','personal') ON DUPLICATE KEY UPDATE provider_calendar_id=provider_calendar_id",
            [randomUUID(), flow.user],
        );
        const [[connection]] = await db.execute<RowDataPacket[]>(
            "SELECT id FROM calendar_connections WHERE user_id=? AND provider='local' AND provider_calendar_id='personal' AND deleted_at IS NULL FOR UPDATE",
            [flow.user],
        );
        let count = 0;
        for (const event of events.values()) {
            const [existing] = await db.execute<RowDataPacket[]>(
                "SELECT id FROM calendar_events WHERE connection_id=? AND external_event_id=? LIMIT 1",
                [connection.id, event.externalId],
            );
            if (existing.length) continue;
            await db.execute(
                "INSERT INTO calendar_events (id,connection_id,external_event_id,title,description,location,starts_at,ends_at,all_day) VALUES (?,?,?,?,?,?,?,?,?)",
                [
                    randomUUID(),
                    connection.id,
                    event.externalId,
                    event.title,
                    event.description,
                    event.location,
                    event.startsAt,
                    event.endsAt,
                    event.allDay,
                ],
            );
            count++;
        }
        return count;
    });
}

googleRoutes.get("/callback", async (req, res) => {
    res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const flow = flows.get(state);
    if (!flow || flow.expires <= Date.now() || cookie(req, cookieName) !== flow.nonce) {
        res.status(400).send(
            "Invalid or expired Google request. Return to NhipFlow and try again.",
        );
        return;
    }
    flows.delete(state);
    res.clearCookie(cookieName, cookieOptions());
    const landing = (status: string, count?: number) => {
        const path = flow.kind === "calendar" ? "/schedule" : "/login";
        const url = new URL(path, publicUrl());
        url.searchParams.set("google", status);
        if (flow.kind === "calendar") url.searchParams.set("month", flow.month);
        if (count !== undefined) url.searchParams.set("count", String(count));
        return res.redirect(303, url.toString());
    };
    if (req.query.error || typeof req.query.code !== "string") return landing("cancelled");
    if (flow.kind === "calendar" && tokenHash(cookie(req, "tm_session") || "") !== flow.session)
        return landing("expired");
    try {
        const token = await googleJson("https://oauth2.googleapis.com/token", {
            method: "POST",
            body: new URLSearchParams({
                code: req.query.code,
                client_id: process.env.GOOGLE_CLIENT_ID!,
                client_secret: process.env.GOOGLE_CLIENT_SECRET!,
                redirect_uri: redirectUri(),
                code_verifier: flow.verifier,
                grant_type: "authorization_code",
            }),
        });
        if (typeof token.access_token !== "string") throw new Error("Missing access token");
        const profile = await googleJson("https://openidconnect.googleapis.com/v1/userinfo", {
            headers: { Authorization: "Bearer " + token.access_token },
        });
        if (typeof profile.sub !== "string" || !profile.sub || profile.sub.length > 255)
            throw new Error("Missing identity");
        if (flow.kind === "login") {
            const result = await login(req, profile);
            if ("challenge" in result && result.challenge) {
                clearSession(res);
                setChallenge(res, result.challenge);
                return res.redirect(303, new URL("/login?mfa=1", publicUrl()).toString());
            }
            clearChallenge(res);
            setSession(res, result.session!);
            return res.redirect(303, new URL("/dashboard", publicUrl()).toString());
        }
        return landing("imported", await importCalendar(flow, token.access_token, profile.sub));
    } catch (error) {
        // Never log or expose tokens, authorization codes or Google account data.
        if (error instanceof HttpError && error.status === 409) return landing("conflict");
        if (error instanceof HttpError && error.status === 401) return landing("expired");
        return landing("failed");
    }
});
