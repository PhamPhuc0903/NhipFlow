import { Router } from "express";
import { day, HttpError } from "../../http";
import { getSchedule } from "./ScheduleService";

export const scheduleRoutes = Router();
scheduleRoutes.get("/", async (req, res) => {
    const from = day(req.query.from, "from");
    const to = day(req.query.to, "to");
    if (from > to) throw new HttpError(400, "Invalid from/to range");
    res.json(await getSchedule(res.locals.userId, from, to));
});
