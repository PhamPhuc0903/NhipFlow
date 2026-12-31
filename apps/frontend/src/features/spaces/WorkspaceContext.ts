import { createContext, useContext } from "react";
import type { TaskWorkspace } from "@ticket/shared";

export const WorkspaceContext = createContext<{
    workspaces: TaskWorkspace[] | null;
    error: string;
    reload: () => void;
    createSpace: (name: string, organizationId?: string) => Promise<TaskWorkspace>;
} | null>(null);

export function useWorkspaces() {
    const context = useContext(WorkspaceContext);
    if (!context) throw new Error("WorkspaceProvider is required");
    return context;
}
