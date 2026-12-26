import { Router } from "express";
import { day, HttpError } from "../../http";
import { getSchedule } from "./ScheduleService";

import { localEvents } from "./EventRoutes";

export const scheduleRoutes = Router();
scheduleRoutes.get("/", async (req, res) => {
    const from = day(req.query.from, "from");
    const to = day(req.query.to, "to");
    if (from > to) throw new HttpError(400, "Invalid from/to range");
    const [tickets, events] = await Promise.all([
        getSchedule(res.locals.userId, from, to),
        localEvents(res.locals.userId, from, to),
    ]);
    res.json([...tickets, ...events].sort((a, b) => a.start.localeCompare(b.start)));
});
