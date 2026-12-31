import { useLiveRevision } from "../realtime/LiveStore";
import { useEffect, useState, type ReactNode } from "react";
import type { TaskWorkspace } from "@ticket/shared";
import { ticketApi, ticketError } from "../tickets/TicketApi";
import { WorkspaceContext } from "./WorkspaceContext";

export function WorkspaceProvider({ children }: { children: ReactNode }) {
    const [workspaces, setWorkspaces] = useState<TaskWorkspace[] | null>(null);
    const [error, setError] = useState("");
    const [revision, setRevision] = useState(0);

    const live = useLiveRevision();
    useEffect(() => {
        const controller = new AbortController();
        ticketApi
            .workspaces(controller.signal)
            .then((rows) => {
                if (controller.signal.aborted) return;
                setWorkspaces((old) => (JSON.stringify(old) === JSON.stringify(rows) ? old : rows));
                setError("");
            })
            .catch((err) => {
                if (!controller.signal.aborted) setError(ticketError(err));
            });
        return () => controller.abort();
    }, [revision, live]);

    async function createSpace(name: string, organizationId?: string) {
        const saved = await ticketApi.createWorkspace(name, organizationId);
        setWorkspaces((current) =>
            [...(current ?? []).filter((space) => space.id !== saved.id), saved].sort((a, b) =>
                a.name.localeCompare(b.name),
            ),
        );
        return saved;
    }

    return (
        <WorkspaceContext.Provider
            value={{
                workspaces,
                error,
                reload: () => setRevision((n) => n + 1),
                createSpace,
            }}
        >
            {children}
        </WorkspaceContext.Provider>
    );
}
