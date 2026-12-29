import nodemailer from "nodemailer";
import pool from "../../../../../lib/database.js";
import type { RowDataPacket } from "mysql2/promise";
import { inTransaction } from "../tickets/TicketService";
import { publicUrl } from "../auth/AuthSecurity";

export async function deliverOneEmail() {
    if (!process.env.SMTP_HOST) return false;
    const secure = process.env.SMTP_SECURE === "true";
    return inTransaction(async (db) => {
        const [rows] = await db.execute<
            RowDataPacket[]
        >(`SELECT id, notification_id, to_email, subject, body, attempts
           FROM email_outbox WHERE deleted_at IS NULL AND status='pending'
           ORDER BY attempts,created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED`);
        const item = rows[0];
        if (!item) return false;
        const [notices] = await db.execute<RowDataPacket[]>(
            `SELECT n.ticket_id,n.page_id,u.email FROM notifications n
                                                           JOIN users u ON u.id=n.user_id AND u.deleted_at IS NULL AND u.is_active=1
                                                           LEFT JOIN notification_preferences p ON p.user_id=u.id AND p.deleted_at IS NULL
             WHERE n.id=? AND n.deleted_at IS NULL AND n.is_suppressed=FALSE AND COALESCE(p.email_enabled,1)=1 AND
                 CASE WHEN n.type='ticket_due_soon' THEN COALESCE(p.email_due_soon,1)=1 ELSE COALESCE(p.email_ticket_change,1)=1 END
               AND (n.ticket_id IS NULL OR can_view_ticket(n.ticket_id,n.user_id)=1)
               AND (n.page_id IS NULL OR can_view_page(n.page_id,n.user_id)=1)`,
            [item.notification_id],
        );
        if (!notices.length || notices[0].email !== item.to_email) {
            await db.execute(
                "UPDATE email_outbox SET status='failed',last_error='Notification no longer deliverable' WHERE id=?",
                [item.id],
            );
            return true;
        }
        const n = notices[0],
            path = n.ticket_id
                ? "/tasks/tickets/" + n.ticket_id
                : n.page_id
                  ? "/pages/" + n.page_id
                  : "/notifications";
        const transport = nodemailer.createTransport({
            host: process.env.SMTP_HOST,
            port: Number(process.env.SMTP_PORT ?? (secure ? 465 : 587)),
            secure,
            requireTLS: process.env.SMTP_REQUIRE_TLS === "true",
            auth: process.env.SMTP_USER
                ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD ?? "" }
                : undefined,
            connectionTimeout: 5000,
            greetingTimeout: 5000,
            socketTimeout: 10000,
        });
        try {
            await transport.sendMail({
                from:
                    process.env.SMTP_FROM || "Ticket Management <no-reply@ticket-management.local>",
                to: item.to_email,
                subject: item.subject,
                text: item.body + "\n\nOpen: " + new URL(path, publicUrl()).href,
            });
            await db.execute(
                "UPDATE email_outbox SET status='sent',attempts=attempts+1,sent_at=NOW(3),last_error=NULL WHERE id=?",
                [item.id],
            );
        } catch {
            await db.execute(
                "UPDATE email_outbox SET status=IF(attempts>=2,'failed','pending'),attempts=attempts+1,last_error='SMTP delivery failed' WHERE id=?",
                [item.id],
            );
        } finally {
            transport.close();
        }
        return true;
    });
}
// The old MySQL routine remains intact on existing deployments. This additional,
// deduplicated scan gives high/urgent tasks an earlier reminder without needing
// SYSTEM_USER or altering a root-owned procedure.
export async function enqueuePriorityDueNotifications() {
    await pool.execute(`INSERT IGNORE INTO notifications (user_id,type,ticket_id,title,body,dedupe_key)
    SELECT a.user_id,'ticket_due_soon',t.id,LEFT(CONCAT('Due soon: ',t.title),500),
        CONCAT('Deadline: ',DATE_FORMAT(t.deadline,'%Y-%m-%d %H:%i')),
        CONCAT('due:',DATE_FORMAT(t.deadline,'%Y-%m-%d %H:%i:%s'))
    FROM tickets t JOIN workspaces w ON w.id=t.workspace_id AND w.deleted_at IS NULL
        JOIN ticket_assignees a ON a.ticket_id=t.id AND a.deleted_at IS NULL
        JOIN users u ON u.id=a.user_id AND u.is_active=1 AND u.deleted_at IS NULL
        LEFT JOIN notification_preferences p ON p.user_id=u.id AND p.deleted_at IS NULL
    WHERE t.deleted_at IS NULL AND t.done_at IS NULL AND t.deadline>NOW(3)
      AND t.deadline<=TIMESTAMPADD(HOUR,CASE t.priority
        WHEN 'urgent' THEN COALESCE(p.due_soon_hours,24)*2
        WHEN 'high' THEN CEIL(COALESCE(p.due_soon_hours,24)*1.5)
        ELSE COALESCE(p.due_soon_hours,24) END,NOW(3))`);
}
export function startEmailWorker() {
    let scanning = false;
    const scan = async () => {
        if (scanning) return;
        scanning = true;
        try {
            await enqueuePriorityDueNotifications();
        } catch {
            console.error("Reminder scan failed");
        } finally {
            scanning = false;
        }
    };
    const reminders = setInterval(() => void scan(), 60000);
    reminders.unref();
    void scan();
    if (!process.env.SMTP_HOST || process.env.EMAIL_WORKER_ENABLED === "false") return;
    let busy = false;
    const timer = setInterval(async () => {
        if (busy) return;
        busy = true;
        try {
            for (let i = 0; i < 5; i++) {
                if (!(await deliverOneEmail())) break;
            }
        } catch {
            console.error("Notification email worker could not process outbox");
        } finally {
            busy = false;
        }
    }, 5000);
    timer.unref();
}
