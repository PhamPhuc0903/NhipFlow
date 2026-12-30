import { readFile } from "node:fs/promises";
import pool from "../lib/database.js";

const touchTicket = (expression) =>
    `INSERT INTO realtime_ticket_versions(ticket_id) VALUES (${expression}) ON DUPLICATE KEY UPDATE revision=revision+1`;
const touchSpace = (expression) =>
    `INSERT INTO realtime_space_versions(workspace_id) VALUES (${expression}) ON DUPLICATE KEY UPDATE revision=revision+1`;
async function trigger(name, timing, table, statements) {
    await pool.query(
        `CREATE TRIGGER IF NOT EXISTS tm_live_${name} AFTER ${timing} ON ${table} FOR EACH ROW BEGIN ${statements.join("; ")}; END`,
    );
}
try {
    for (const statement of (
        await readFile(
            new URL("../database/migrations/07-collaboration.sql", import.meta.url),
            "utf8",
        )
    )
        .split(";")
        .map((v) => v.trim())
        .filter(Boolean))
        await pool.query(statement);
    // Revisions change in the same transaction as the data; the SSE audience is
    // computed at read time from the existing ticket visibility and membership rules.
    await trigger("ticket_ins", "INSERT", "tickets", [touchTicket("NEW.id")]);
    await trigger("ticket_upd", "UPDATE", "tickets", [
        touchTicket("NEW.id"),
        `IF NOT(OLD.status <=> NEW.status AND OLD.estimate_minutes <=> NEW.estimate_minutes AND OLD.deleted_at <=> NEW.deleted_at) THEN
        INSERT INTO sprint_tracking_events(sprint_id,ticket_id,event_date,included,status,estimate_minutes)
        SELECT m.sprint_id,NEW.id,CURRENT_DATE,NEW.deleted_at IS NULL,NEW.status,NEW.estimate_minutes
        FROM agile_sprint_tickets m JOIN agile_sprints s ON s.id=m.sprint_id AND s.status='active'
        JOIN sprint_tracking st ON st.sprint_id=s.id WHERE m.active_ticket=NEW.id;
        END IF`,
    ]);
    for (const [table, key] of [
        ["ticket_activity", "ticket_id"],
        ["ticket_assignees", "ticket_id"],
        ["ticket_shares", "ticket_id"],
        ["ticket_comments", "ticket_id"],
        ["ticket_tags", "ticket_id"],
        ["ticket_attachments", "ticket_id"],
        ["ticket_custom_values", "ticket_id"],
        ["agile_checklist_items", "ticket_id"],
        ["agile_worklogs", "ticket_id"],
    ]) {
        // ticket_activity is append-only except base-schema soft-delete cascades.
        const actions = table === "ticket_activity" ? ["INSERT"] : ["INSERT", "UPDATE", "DELETE"];
        for (const action of actions)
            await trigger(table + "_" + action.toLowerCase(), action, table, [
                touchTicket((action === "DELETE" ? "OLD." : "NEW.") + key),
            ]);
    }
    for (const action of ["INSERT", "DELETE"]) {
        const row = action === "DELETE" ? "OLD" : "NEW";
        await trigger("dependency_" + action.toLowerCase(), action, "agile_dependencies", [
            touchTicket(row + ".ticket_id"),
            touchTicket(row + ".blocker_id"),
        ]);
    }
    for (const table of ["workspace_members", "workspace_custom_fields", "agile_sprints"]) {
        for (const action of ["INSERT", "UPDATE", "DELETE"]) {
            const row = action === "DELETE" ? "OLD" : "NEW";
            await trigger(table + "_" + action.toLowerCase(), action, table, [
                touchSpace(row + ".workspace_id"),
            ]);
        }
    }
    await trigger("workspace_upd", "UPDATE", "workspaces", [touchSpace("NEW.id")]);
    for (const action of ["INSERT", "UPDATE", "DELETE"]) {
        const row = action === "DELETE" ? "OLD" : "NEW";
        // Closing a sprint is not a removal: its last actual state stays frozen.
        const fields =
            action === "UPDATE"
                ? []
                : [
                      `INSERT INTO sprint_tracking_events(sprint_id,ticket_id,event_date,included,status,estimate_minutes)
            SELECT ${row}.sprint_id,${row}.ticket_id,CURRENT_DATE,${action === "DELETE" ? "FALSE" : "t.deleted_at IS NULL"},t.status,t.estimate_minutes
            FROM tickets t JOIN agile_sprints s ON s.id=${row}.sprint_id AND s.status='active'
            JOIN sprint_tracking st ON st.sprint_id=s.id WHERE t.id=${row}.ticket_id`,
                  ];
        await trigger("membership_" + action.toLowerCase(), action, "agile_sprint_tickets", [
            touchTicket(row + ".ticket_id"),
            ...fields,
        ]);
    }
    // Upgrade already-active sprints once. Historical data before today is not invented.
    const db = await pool.getConnection();
    try {
        await db.beginTransaction();
        const [sprints] = await db.query(
            "SELECT s.id FROM agile_sprints s LEFT JOIN sprint_tracking st ON st.sprint_id=s.id WHERE s.status='active' AND st.sprint_id IS NULL FOR UPDATE",
        );
        for (const { id } of sprints) {
            await db.execute(
                "INSERT INTO sprint_tracking(sprint_id,tracked_from) VALUES (?,CURRENT_DATE)",
                [id],
            );
            await db.execute(
                `INSERT INTO sprint_tracking_events(sprint_id,ticket_id,event_date,baseline,included,status,estimate_minutes)
                SELECT m.sprint_id,t.id,CURRENT_DATE,TRUE,TRUE,t.status,t.estimate_minutes FROM agile_sprint_tickets m
                JOIN tickets t ON t.id=m.ticket_id AND t.deleted_at IS NULL WHERE m.sprint_id=? AND m.closed_at IS NULL`,
                [id],
            );
        }
        await db.commit();
    } catch (e) {
        await db.rollback();
        throw e;
    } finally {
        db.release();
    }
    console.log("Realtime revisions and sprint tracking ready.");
} finally {
    await pool.end();
}
