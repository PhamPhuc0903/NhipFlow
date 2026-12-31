import type { PoolConnection, RowDataPacket } from "mysql2/promise";

function usernames(text: string) {
    // Handles are the existing ASCII username format. Separate them with whitespace
    // or punctuation other than the characters allowed in a username.
    return [
        ...new Set(
            [...text.matchAll(/(?:^|[^a-z0-9_.@-])@([a-z0-9_.-]{3,32})(?![a-z0-9_.-])/gi)].map(
                (m) => m[1].toLowerCase(),
            ),
        ),
    ].slice(0, 20);
}

export const mentionAudience = `FROM workspace_members m
    JOIN users u ON u.id=m.user_id AND u.is_active=1 AND u.deleted_at IS NULL
    WHERE m.workspace_id=? AND m.deleted_at IS NULL AND u.id<>? AND tm_can_view_ticket(?,u.id)=1`;

export async function prepareMentions(
    db: PoolConnection,
    space: string,
    ticket: string,
    actor: string,
    comment: string,
    text: string,
) {
    const names = usernames(text);
    if (!names.length) return;
    const [rows] = await db.query<RowDataPacket[]>(
        "SELECT u.id " + mentionAudience + " AND u.username IN (?)",
        [space, actor, ticket, names],
    );
    if (rows.length) {
        // The caller holds the ticket row lock. These rows never leave the
        // comment transaction; the before-insert notification trigger consumes
        // the context without altering the original schema's privileged trigger.
        await db.query(
            "INSERT INTO pending_comment_mentions(ticket_id,user_id,comment_id) VALUES ?",
            [rows.map((row) => [ticket, row.id, comment])],
        );
    }
}
