import type { TimelineData } from "@ticket/shared";
import { request } from "../tickets/TicketApi";
export const timelineApi = {
    list: (space?: string, signal?: AbortSignal) =>
        request<{ data: TimelineData }>(
            "/timeline" + (space ? "?workspaceId=" + encodeURIComponent(space) : ""),
            "GET",
            undefined,
            signal,
        ).then((r) => r.data),
};
