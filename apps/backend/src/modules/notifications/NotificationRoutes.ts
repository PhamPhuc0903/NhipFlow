import { Router } from "express";
import { NOTIFICATION_FOLDERS } from "@ticket-management/shared";
import { HttpError, uuid } from "../../http";
import {
    changeNotification,
    clearNotifications,
    listNotifications,
    undoClearAll,
    unreadCount,
} from "./NotificationService";

export const notificationRoutes = Router();

notificationRoutes.get("/", async (req, res) => {
    const folder = NOTIFICATION_FOLDERS.find((value) => value === (req.query.folder ?? "News"));
    if (!folder) throw new HttpError(400, "Invalid notification folder");
    const before = req.query.before === undefined ? undefined : uuid(req.query.before, "cursor");
    res.json(await listNotifications(res.locals.userId, folder, before));
});

notificationRoutes.get("/unread-count", async (_req, res) => {
    res.json({ count: await unreadCount(res.locals.userId) });
});

notificationRoutes.patch("/clear-all", async (_req, res) => {
    res.json(await clearNotifications(res.locals.userId));
});

notificationRoutes.patch("/undo-clear-all", async (req, res) => {
    await undoClearAll(res.locals.userId, uuid(req.body?.batchId, "batchId"));
    res.sendStatus(204);
});

notificationRoutes.patch("/:id", async (req, res) => {
    await changeNotification(
        res.locals.userId,
        uuid(req.params.id, "notification ID"),
        req.body?.action,
    );
    res.sendStatus(204);
});
