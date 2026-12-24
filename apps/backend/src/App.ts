import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import { HttpError, requireNotificationSession, requireSession } from "./http";
import { notificationRoutes } from "./modules/notifications/NotificationRoutes";
import { scheduleRoutes } from "./modules/schedule/ScheduleRoutes";
import { ticketRoutes } from "./modules/tickets/TicketRoutes";

export const app = express();
app.disable("x-powered-by");
if (process.env.FRONTEND_ORIGIN) {
    app.use(cors({ origin: process.env.FRONTEND_ORIGIN, credentials: true }));
}
app.use(express.json());

app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", message: "Ticket Management API is running" });
});

app.use("/api/tickets", requireSession, ticketRoutes);
app.use("/api/schedule", requireSession, scheduleRoutes);
app.use("/api/notifications", requireNotificationSession, notificationRoutes);
app.use("/api", (_req, res) => {
    res.status(404).json({ message: "API endpoint not found" });
});

const handleError: ErrorRequestHandler = (err, _req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof HttpError) {
        res.status(err.status).json({ message: err.message });
        return;
    }
    if (err.type === "entity.parse.failed" || err.type === "entity.too.large") {
        res.status(err.status).json({ message: "Invalid request body" });
        return;
    }
    console.error("Request failed", err.code ?? err.name);
    res.status(500).json({ message: "Unable to process request" });
};
app.use(handleError);
