import { Router } from "express";
import { PRIORITIES, STATUSES, type BulkTicketResult } from "@ticket-management/shared";
import { HttpError, uuid } from "../../http";
import { validStageId } from "../spaceWorkflows/SpaceWorkflowService";
import { listTickets, getTicket, createTicket, deleteTicket, updateTicket } from "./TicketService";

import { getThread, addComment } from "./TicketThreadService";

export const ticketRoutes = Router();

ticketRoutes.get("/", async (req, res) => {
    const workspace = req.query.workspaceId;
    const data = await listTickets(
        res.locals.userId,
        workspace === undefined ? undefined : uuid(workspace, "workspaceId"),
    );
    res.json({ success: true, data });
});

ticketRoutes.get("/:id", async (req, res) => {
    const data = await getTicket(res.locals.userId, uuid(req.params.id, "ticket ID"));
    res.json({ success: true, data });
});

ticketRoutes.post("/", async (req, res) => {
    const ticket = await createTicket(res.locals.userId, req.body);
    res.status(201).json(ticket);
});

// Each ticket uses the existing transactional update, permission checks and activity log.
ticketRoutes.post("/bulk", async (req, res) => {
    const body = req.body;
    if (!body || !Array.isArray(body.ids) || !body.ids.length || body.ids.length > 100)
        throw new HttpError(400, "Select between 1 and 100 tickets");
    const ids = [...new Set<string>(body.ids.map((id: unknown) => uuid(id, "ticket ID")))];
    const patch = body.patch;
    if (
        !patch ||
        typeof patch !== "object" ||
        Array.isArray(patch) ||
        Object.keys(patch).length !== 1 ||
        !(
            STATUSES.includes(patch.status) ||
            PRIORITIES.includes(patch.priority) ||
            validStageId(patch.stageId)
        )
    )
        throw new HttpError(400, "Choose one valid status or priority");
    const result: BulkTicketResult = { succeeded: [], failed: [] };
    for (const id of ids) {
        try {
            result.succeeded.push(await updateTicket(res.locals.userId, id, patch));
        } catch (err) {
            if (!(err instanceof HttpError)) console.error("Bulk update failed", id);
            result.failed.push({
                id,
                message: err instanceof HttpError ? err.message : "Unable to update ticket",
            });
        }
    }
    res.json({ data: result });
});

ticketRoutes.patch("/:id", async (req, res) => {
    const data = await updateTicket(res.locals.userId, uuid(req.params.id, "ticket ID"), req.body);
    res.json({ success: true, data });
});

ticketRoutes.delete("/:id", async (req, res) => {
    const ticket = await deleteTicket(res.locals.userId, uuid(req.params.id, "ticket ID"));
    res.json({ message: "Ticket deleted", ticket });
});

ticketRoutes.get("/:id/thread", async (req, res) => {
    const data = await getThread(res.locals.userId, uuid(req.params.id, "ticket ID"));
    res.json({ success: true, data });
});

ticketRoutes.post("/:id/comments", async (req, res) => {
    const data = await addComment(res.locals.userId, uuid(req.params.id, "ticket ID"), req.body);
    res.status(201).json({ success: true, data });
});
