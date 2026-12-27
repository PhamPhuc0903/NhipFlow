import { randomUUID, randomBytes } from "node:crypto";
import pool from "../lib/database.js";
import { hashPassword } from "../apps/backend/dist/modules/auth/Password.js";
import { createTicket } from "../apps/backend/dist/modules/tickets/TicketService.js";
import { isLocalCompose } from "./NotificationFixture.mjs";

if (
    process.env.NODE_ENV === "production" ||
    (!isLocalCompose() && !["localhost", "127.0.0.1", "::1"].includes(process.env.DB_HOST))
)
    throw new Error("Use a local demo database only.");
const suffix = randomBytes(3).toString("hex");
const password = randomBytes(16).toString("base64url");
const digest = await hashPassword(password);
const users = ["Demo Lead", "Demo Developer", "Demo Viewer"].map((name, i) => ({
    id: randomUUID(),
    name,
    username: ["demo_lead", "demo_dev", "demo_viewer"][i] + "_" + suffix,
}));
const spaces = ["Seminar Web", "UI / UX"].map((name) => ({
    id: randomUUID(),
    name: name + " (" + suffix + ")",
}));
const db = await pool.getConnection();
try {
    await db.beginTransaction();
    for (const u of users) {
        await db.execute(
            "INSERT INTO users (id,email,username,full_name,password_hash) VALUES (?,?,?,?,?)",
            [u.id, u.username + "@example.invalid", u.username, u.name, digest],
        );
        await db.execute(
            "INSERT INTO notification_preferences (user_id,email_enabled) VALUES (?,0)",
            [u.id],
        );
    }
    for (const s of spaces) {
        await db.execute("INSERT INTO workspaces (id,name,owner_id) VALUES (?,?,?)", [
            s.id,
            s.name,
            users[0].id,
        ]);
        await db.query("INSERT INTO workspace_members (workspace_id,user_id,role) VALUES ?", [
            [
                [s.id, users[1].id, "member"],
                [s.id, users[2].id, "viewer"],
            ],
        ]);
    }
    await db.commit();
    const date = new Date();
    const base = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Ho_Chi_Minh",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(date);
    const day = (n) => {
        const d = new Date(base + "T00:00:00Z");
        d.setUTCDate(d.getUTCDate() + n);
        return d.toISOString().slice(0, 10);
    };
    const fixtures = [
        ["Implement API validation", "open", "high", 0, 1, 0],
        ["Fix authentication flow", "in progress", "urgent", 0, 2, 0],
        ["Write integration tests", "done", "normal", -3, 0, 0],
        ["Review ticket detail", "in review", "normal", 0, 3, 1],
        ["Finalize Figma layout", "completed", "low", -4, -1, 1],
    ];
    for (const [title, status, priority, start, end, s] of fixtures) {
        const ticket = await createTicket(users[0].id, {
            workspaceId: spaces[s].id,
            title,
            description: "Seminar demonstration ticket",
            status,
            priority,
            startDate: day(start),
            endDate: day(end),
            estimate: 2,
            assignees: [users[1].id, users[0].id],
            tags: [s ? "UI" : "Backend", "Demo"],
        });
        if (status === "in progress") {
            await db.execute(
                "INSERT INTO ticket_comments (ticket_id,author_id,body) VALUES (?,?,?)",
                [ticket.id, users[1].id, "Validation and regression tests are in progress."],
            );
        }
    }
    const connection = randomUUID();
    await db.execute(
        "INSERT INTO calendar_connections (id,user_id,provider,provider_calendar_id) VALUES (?,?,'local','personal')",
        [connection, users[0].id],
    );
    await db.execute(
        "INSERT INTO calendar_events (id,connection_id,external_event_id,title,description,location,starts_at,ends_at,all_day) VALUES (?,?,?,?,?,?,?,?,0)",
        [
            randomUUID(),
            connection,
            randomUUID(),
            "Seminar rehearsal",
            "Walk through the ticket workflow",
            "Online",
            day(1) + " 14:00:00",
            day(1) + " 15:00:00",
        ],
    );
    const page = randomUUID(),
        block = randomUUID();
    await db.execute("INSERT INTO pages (id,workspace_id,title,created_by) VALUES (?,?,?,?)", [
        page,
        spaces[0].id,
        "Seminar demo checklist",
        users[0].id,
    ]);
    await db.execute(
        "INSERT INTO page_blocks (id,page_id,position,type) VALUES (?,?,0,'bulleted_list_item')",
        [block, page],
    );
    await db.execute(
        "INSERT INTO block_text_spans (block_id,position,content,font_family,font_size,color) VALUES (?,0,?,'Inter',16,'#1f2937')",
        [
            block,
            "Create a Space, assign a ticket, update status, review notifications and schedule.",
        ],
    );
    console.log("Created demo data. Sign-in usernames:");
    for (const u of users) console.log(u.username + " (" + u.name + ")");
    console.log("Temporary password for these three local demo accounts: " + password);
} catch (error) {
    await db.rollback();
    console.error(
        "Demo seed failed. Only the newly generated suffix may contain partial data:",
        suffix,
    );
    throw error;
} finally {
    db.release();
    await pool.end();
}
