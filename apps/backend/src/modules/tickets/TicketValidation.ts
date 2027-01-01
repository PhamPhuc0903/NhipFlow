import { PRIORITIES, STATUSES } from "@ticket-management/shared";
import { day, HttpError, uuid } from "../../http";
import { validStageId } from "../spaceWorkflows/SpaceWorkflowService";

export function parseCreate(body: unknown) {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new HttpError(400, "Expected a ticket");
    }
    const data = body as Record<string, unknown>;
    const workspaceId = uuid(data.workspaceId, "workspaceId");
    if (
        typeof data.title !== "string" ||
        !data.title.trim() ||
        [...data.title.trim()].length > 500
    ) {
        throw new HttpError(400, "Title must contain 1 to 500 characters");
    }
    const description = data.description ?? null;
    if (
        description !== null &&
        (typeof description !== "string" || Buffer.byteLength(description) > 65535)
    ) {
        throw new HttpError(400, "Invalid description");
    }
    const status = STATUSES.find((s) => s === (data.status ?? "open"));
    if (data.stageId !== undefined && !validStageId(data.stageId))
        throw new HttpError(400, "Invalid workflow stage");
    const stageId = data.stageId as string | undefined;
    const priority = PRIORITIES.find((p) => p === (data.priority ?? "normal"));
    if (!status || !priority) throw new HttpError(400, "Invalid status or priority");

    const rawTags = data.tags ?? [];
    if (
        !Array.isArray(rawTags) ||
        rawTags.length > 12 ||
        rawTags.some((t) => typeof t !== "string" || !t.trim() || [...t.trim()].length > 100)
    )
        throw new HttpError(400, "Tags must contain 1 to 100 characters (maximum 12)");
    const tags = [
        ...new Map(
            (rawTags as string[]).map((t) => [t.trim().toLocaleLowerCase(), t.trim()]),
        ).values(),
    ];
    const ids = data.assignees ?? [];
    if (!Array.isArray(ids)) throw new HttpError(400, "Assignees must be an array");
    const assignees = [...new Set(ids.map((id) => uuid(id, "assignee")))];
    let minutes: number | null = null;
    if (data.estimate != null) {
        if (
            typeof data.estimate !== "number" ||
            data.estimate < 0 ||
            !Number.isFinite(data.estimate) ||
            data.estimate * 60 > 4294967295
        ) {
            throw new HttpError(400, "Invalid estimate in hours");
        }
        minutes = Math.round(data.estimate * 60);
    }
    const endDate = data.endDate == null ? null : day(data.endDate, "endDate");
    const startDate = data.startDate == null ? null : day(data.startDate, "startDate");
    if (startDate && endDate && startDate > endDate) {
        throw new HttpError(400, "Start date cannot be after due date");
    }
    return {
        title: data.title.trim(),
        workspaceId,
        description,
        status,
        stageId,
        priority,
        assignees,
        tags,
        minutes,
        startDate,
        deadline: endDate ? endDate + " 23:59:59.999" : null,
    };
}

export function parseUpdate(body: unknown) {
    if (!body || typeof body !== "object" || Array.isArray(body))
        throw new HttpError(400, "Expected ticket changes");
    const data = body as Record<string, unknown>;
    const allowed = [
        "title",
        "tags",
        "description",
        "status",
        "stageId",
        "priority",
        "assignees",
        "estimate",
        "startDate",
        "endDate",
    ];
    if (!Object.keys(data).length || Object.keys(data).some((key) => !allowed.includes(key)))
        throw new HttpError(400, "Unsupported ticket changes");
    if ("stageId" in data && (!validStageId(data.stageId) || "status" in data))
        throw new HttpError(400, "Choose a workflow stage or a status category, not both");
    if ("status" in data && !STATUSES.some((status) => status === data.status))
        throw new HttpError(400, "Invalid status");
    if ("priority" in data && !PRIORITIES.some((priority) => priority === data.priority))
        throw new HttpError(400, "Invalid priority");
    if ("assignees" in data && !Array.isArray(data.assignees))
        throw new HttpError(400, "Assignees must be an array");
    return data;
}
