import { readFile } from "node:fs/promises";
import pool from "../lib/database.js";

// Extend the schema through additive DDL. Do not drop root-defined procedures
// or triggers or grant SYSTEM_USER to the application database account.
const db = await pool.getConnection();
let locked = false;
try {
    const [[lock]] = await db.query(
        "SELECT GET_LOCK('tm-advanced-collaboration-schema',30) AS acquired",
    );
    if (Number(lock.acquired) !== 1) throw new Error("Could not lock collaboration migration");
    locked = true;
    const ddl = await readFile(
        new URL("../database/migrations/10-advanced-collaboration.sql", import.meta.url),
        "utf8",
    );
    for (const statement of ddl
        .split(";")
        .map((x) => x.trim())
        .filter(Boolean))
        await db.query(statement);
    const [[column]] = await db.query("SHOW COLUMNS FROM notifications LIKE 'type'");
    if (!column.Type.includes("'ticket_mentioned'")) {
        await db.query(
            "ALTER TABLE notifications MODIFY COLUMN type ENUM('ticket_assigned','ticket_updated','ticket_comment','ticket_due_soon','ticket_shared','page_shared','ticket_mentioned') NOT NULL",
        );
    }
    const [suppressed] = await db.query("SHOW COLUMNS FROM notifications LIKE 'is_suppressed'");
    if (!suppressed.length)
        await db.query(
            "ALTER TABLE notifications ADD COLUMN is_suppressed BOOLEAN NOT NULL DEFAULT FALSE",
        );
    // This runs before the original email trigger. The app writes and clears
    // pending mention rows in the SAME ticket/comment transaction, so a mention
    // becomes the original alert instead of creating a second notification.
    await db.query(`CREATE TRIGGER IF NOT EXISTS tm_notification_personal BEFORE INSERT ON notifications FOR EACH ROW
    BEGIN
        DECLARE v_comment CHAR(36) DEFAULT NULL;
        IF NEW.ticket_id IS NOT NULL AND NEW.type IN ('ticket_comment','ticket_updated') THEN
            IF NEW.type='ticket_comment' THEN
                SET v_comment=(SELECT comment_id FROM pending_comment_mentions
                               WHERE ticket_id=NEW.ticket_id AND user_id=NEW.user_id);
            END IF;
            IF v_comment IS NOT NULL THEN
                SET NEW.type='ticket_mentioned';
                SET NEW.title='You were mentioned';
                SET NEW.body=CONCAT('You were mentioned in a comment: ',COALESCE(NEW.body,''));
                SET NEW.dedupe_key=CONCAT('comment:',v_comment);
            ELSEIF EXISTS(SELECT 1 FROM ticket_follow_preferences WHERE ticket_id=NEW.ticket_id AND user_id=NEW.user_id AND following=FALSE) THEN
                SET NEW.is_suppressed=TRUE;
            END IF;
        END IF;
    END`);
    // The existing root-defined AFTER trigger may have queued email. A muted
    // notification is kept as a permanently suppressed record, with no outbox.
    await db.query(`CREATE TRIGGER IF NOT EXISTS tm_notification_muted_email AFTER INSERT ON notifications FOR EACH ROW FOLLOWS trg_notification_email
    BEGIN
        IF NEW.is_suppressed=TRUE THEN
            DELETE FROM email_outbox WHERE notification_id=NEW.id;
        END IF;
    END`);
    await db.execute(
        "INSERT IGNORE INTO tm_schema_features(feature) VALUES ('advanced_collaboration_v1')",
    );
    console.log("Space chat, following, mentions and personal timers ready.");
} finally {
    if (locked) await db.query("SELECT RELEASE_LOCK('tm-advanced-collaboration-schema')");
    db.release();
    await pool.end();
}
