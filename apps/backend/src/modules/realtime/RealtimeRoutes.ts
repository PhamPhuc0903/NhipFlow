import { Router } from "express";
import { createHash } from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { runtime } from "../operations/Runtime";
import { HttpError } from "../../http";

export const realtimeRoutes = Router();
let total = 0;
const counts = new Map<string, number>();
// Never return ticket IDs, revision counters, or data from other users in events.
// Re-evaluate permissions on each poll; a revocation changes the visible set.
async function fingerprint(user: string) {
    const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT 't' kind,t.id,CAST(COALESCE(v.revision,0) AS CHAR) revision,
                COALESCE(m.role,'') role
         FROM tickets t JOIN workspaces w ON w.id=t.workspace_id AND w.deleted_at IS NULL
                        LEFT JOIN realtime_ticket_versions v ON v.ticket_id=t.id
                        LEFT JOIN workspace_members m ON m.workspace_id=t.workspace_id AND m.user_id=? AND m.deleted_at IS NULL
         WHERE t.deleted_at IS NULL AND tm_can_view_ticket(t.id,?)=1
         UNION ALL
         SELECT 's',m.workspace_id,CAST(COALESCE(v.revision,0) AS CHAR),m.role
         FROM workspace_members m JOIN workspaces w ON w.id=m.workspace_id AND w.deleted_at IS NULL
                                  LEFT JOIN realtime_space_versions v ON v.workspace_id=m.workspace_id
         WHERE m.user_id=? AND m.deleted_at IS NULL AND (w.organization_id IS NULL OR EXISTS (SELECT 1 FROM organization_members o WHERE o.organization_id=w.organization_id AND o.user_id=m.user_id))
         UNION ALL
         SELECT 'p',v.user_id,CAST(v.revision AS CHAR),'' FROM personal_timer_versions v WHERE v.user_id=?
         ORDER BY kind,id`,
        [user, user, user, user],
    );
    const [organizations] = await pool.execute<RowDataPacket[]>(
        "SELECT o.id,o.name,m.role FROM organization_members m JOIN organizations o ON o.id=m.organization_id WHERE m.user_id=? ORDER BY o.id",
        [user],
    );
    return createHash("sha256")
        .update(JSON.stringify([rows, organizations]))
        .digest("hex");
}
realtimeRoutes.get("/", async (req, res) => {
    if (runtime.draining) throw new HttpError(503, "Server restarting. Please retry.");
    const user = String(res.locals.userId),
        hash = String(res.locals.sessionHash);
    if (total >= 100 || (counts.get(user) ?? 0) >= 5)
        throw new HttpError(429, "Too many live connections");
    // Cookie sessions and bearer tokens already authenticated by requireTicketSession.
    total++;
    counts.set(user, (counts.get(user) ?? 0) + 1);
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let previous: string | undefined;
    function close() {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        runtime.streams.delete(close);
        total--;
        const n = (counts.get(user) ?? 1) - 1;
        if (n) counts.set(user, n);
        else counts.delete(user);
        if (!res.writableEnded) res.end();
    }
    runtime.streams.add(close);
    res.on("close", close);
    req.on("aborted", close);
    res.set({
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "private, no-store, no-transform",
        "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    if (!res.write("retry: 4000\n\n")) {
        close();
        return;
    }
    async function tick() {
        try {
            const [sessions] = await pool.execute<RowDataPacket[]>(
                `SELECT 1 FROM user_sessions s JOIN users u ON u.id=s.user_id AND u.is_active=1 AND u.deleted_at IS NULL
                 WHERE s.token_hash=? AND s.user_id=? AND s.revoked_at IS NULL AND s.deleted_at IS NULL AND s.expires_at>NOW(3) LIMIT 1`,
                [hash, user],
            );
            if (closed) return;
            if (!sessions.length) {
                res.write("event: expired\ndata: {}\n\n");
                close();
                return;
            }
            const next = await fingerprint(user);
            if (closed) return;
            const payload = previous === next ? ": heartbeat\n\n" : "event: refresh\ndata: {}\n\n";
            previous = next;
            if (!res.write(payload)) {
                close();
                return;
            }
        } catch {
            close();
            return;
        }
        if (!closed) timer = setTimeout(() => void tick(), 2500);
    }
    void tick();
});
