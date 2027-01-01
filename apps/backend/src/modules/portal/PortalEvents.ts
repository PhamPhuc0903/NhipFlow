import { randomUUID } from "node:crypto";
import type { PoolConnection } from "mysql2/promise";
import type { PortalEventKind } from "@ticket-management/shared";

// Events carry no internal notes or attachments; only their kind and public request reference.
// Insertion is part of the originating transaction, including the email delivery intent.
export async function portalEvent(
    db: PoolConnection,
    reference: string,
    kind: PortalEventKind,
    byTicket = false,
) {
    await db.execute(
        `INSERT INTO portal_events(id,request_id,kind,email_state,to_email)
        SELECT ?,r.id,?,IF(COALESCE(pref.email_enabled,0)=1,'pending','skipped'),
            IF(COALESCE(pref.email_enabled,0)=1,u.email,NULL)
        FROM portal_requests p JOIN request_submissions r ON r.id=p.request_id
        JOIN tickets t ON t.id=r.ticket_id AND t.deleted_at IS NULL
        JOIN workspaces w ON w.id=t.workspace_id AND w.deleted_at IS NULL
        JOIN portal_customers c ON c.workspace_id=w.id AND c.user_id=r.requester_id AND c.enabled=TRUE
        JOIN users u ON u.id=c.user_id AND u.is_active=1 AND u.deleted_at IS NULL
        LEFT JOIN portal_preferences pref ON pref.workspace_id=c.workspace_id AND pref.user_id=c.user_id
        WHERE ${byTicket ? "r.ticket_id" : "r.id"}=?`,
        [randomUUID(), kind, reference],
    );
}
