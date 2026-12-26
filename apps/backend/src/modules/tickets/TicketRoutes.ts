import { Router } from "express";
import { uuid } from "../../http";
import { listTickets, getTicket, createTicket, deleteTicket, updateTicket } from "./TicketService";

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

ticketRoutes.patch("/:id", async (req, res) => {
    const data = await updateTicket(res.locals.userId, uuid(req.params.id, "ticket ID"), req.body);
    res.json({ success: true, data });
});

ticketRoutes.delete("/:id", async (req, res) => {
    const ticket = await deleteTicket(res.locals.userId, uuid(req.params.id, "ticket ID"));
    res.json({ message: "Ticket deleted", ticket });
});
