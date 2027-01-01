import type { SpaceWorkflow } from "@ticket/shared";
import { request } from "../tickets/TicketApi";

export const spaceWorkflowApi = {
    get: (space: string, signal?: AbortSignal) =>
        request<{ data: SpaceWorkflow }>(
            "/space-workflows/" + space,
            "GET",
            undefined,
            signal,
        ).then((r) => r.data),
    save: (space: string, workflow: SpaceWorkflow) =>
        request<{ data: SpaceWorkflow }>("/space-workflows/" + space, "PUT", workflow).then(
            (r) => r.data,
        ),
};
