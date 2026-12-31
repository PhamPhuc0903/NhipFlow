import { Router } from "express";
import type { RowDataPacket } from "mysql2/promise";
import type { TimelineData } from "@ticket-management/shared";
import pool from "../../../../../lib/database.js";
import { uuid } from "../../http";
import { listTickets } from "../tickets/TicketService";

export const timelineRoutes = Router();
timelineRoutes.get("/", async (req, res) => {
    const user = res.locals.userId,
        space =
            req.query.workspaceId === undefined
                ? undefined
                : uuid(req.query.workspaceId, "workspace ID");
    const tickets = await listTickets(user, space);
    const ids = new Set(tickets.map((t) => t.id));
    const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT d.ticket_id,d.blocker_id FROM agile_dependencies d
                                                  JOIN tickets t ON t.id=d.ticket_id AND t.deleted_at IS NULL
                                                  JOIN tickets b ON b.id=d.blocker_id AND b.deleted_at IS NULL AND b.workspace_id=t.workspace_id
                                                  JOIN workspaces w ON w.id=t.workspace_id AND w.deleted_at IS NULL
         WHERE tm_can_view_ticket(t.id,?)=1 AND tm_can_view_ticket(b.id,?)=1${space ? " AND t.workspace_id=?" : ""}`,
        space ? [user, user, space] : [user, user],
    );
    const [[date]] = await pool.query<RowDataPacket[]>(
        "SELECT DATE_FORMAT(CURRENT_DATE,'%Y-%m-%d') AS today",
    );
    const data: TimelineData = {
        today: date.today,
        tickets,
        dependencies: rows
            .filter((r) => ids.has(r.ticket_id) && ids.has(r.blocker_id))
            .map((r) => ({ ticketId: r.ticket_id, blockerId: r.blocker_id })),
    };
    res.json({ data });
});
