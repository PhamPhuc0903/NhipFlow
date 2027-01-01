import type { RowDataPacket } from "mysql2/promise";
import { inTransaction } from "../tickets/TicketService";
import { publicUrl } from "../auth/AuthSecurity";
import { mailConfigured, sendMail } from "../mail/MailService";

export async function deliverPortalEmail() {
    if (!mailConfigured()) return false;
    return inTransaction(async (db) => {
        const [[item]] = await db.execute<RowDataPacket[]>(
            "SELECT id,request_id,to_email FROM portal_events WHERE email_state='pending' ORDER BY attempts,created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED",
        );
        if (!item) return false;
        const [[recipient]] = await db.execute<RowDataPacket[]>(
            `SELECT u.email,w.id space FROM request_submissions r
            JOIN tickets t ON t.id=r.ticket_id AND t.deleted_at IS NULL
            JOIN workspaces w ON w.id=t.workspace_id AND w.deleted_at IS NULL
            JOIN portal_customers c ON c.workspace_id=w.id AND c.user_id=r.requester_id AND c.enabled=TRUE
            JOIN portal_preferences pref ON pref.workspace_id=c.workspace_id AND pref.user_id=c.user_id AND pref.email_enabled=TRUE
            JOIN users u ON u.id=c.user_id AND u.is_active=1 AND u.deleted_at IS NULL
            WHERE r.id=?`,
            [item.request_id],
        );
        if (!recipient || recipient.email !== item.to_email) {
            await db.execute(
                "UPDATE portal_events SET email_state='skipped',to_email=NULL WHERE id=?",
                [item.id],
            );
            return true;
        }
        const link = new URL("/portal", publicUrl());
        link.searchParams.set("space", recipient.space);
        link.searchParams.set("request", item.request_id);
        try {
            await sendMail({
                to: recipient.email,
                subject: "NhipFlow – service request update",
                text:
                    "There is an update to your service request. Sign in to view details or reply.\n\n" +
                    link.href,
                idempotencyKey: "tm-portal/" + item.id,
            });
            await db.execute(
                "UPDATE portal_events SET email_state='sent',attempts=attempts+1,to_email=NULL WHERE id=?",
                [item.id],
            );
        } catch {
            await db.execute(
                "UPDATE portal_events SET email_state=IF(attempts>=2,'failed','pending'),to_email=IF(attempts>=2,NULL,to_email),attempts=attempts+1 WHERE id=?",
                [item.id],
            );
        }
        return true;
    });
}
