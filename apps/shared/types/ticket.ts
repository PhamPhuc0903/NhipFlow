// The API keeps the labels used by the existing calendar and ticket clients.
export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export const STATUSES = ["open", "in progress", "in review", "done", "completed"] as const;
export type Priority = (typeof PRIORITIES)[number];
export type Status = (typeof STATUSES)[number];

export interface CreateTicketInput {
    workspaceId: string;
    title: string;
    description?: string | null;
    status?: Status;
    assignees?: string[];
    estimate?: number | null; // hours
    priority?: Priority;
    endDate?: string | null; // YYYY-MM-DD, day of deadline
}

export interface Ticket extends CreateTicketInput {
    id: string;
    status: Status;
    priority: Priority;
    assignees: string[];
    createdBy: string;
    createdAt: string; // MySQL local datetime
    canEdit: boolean;
    canMove: boolean;
    deadline: string | null; // MySQL DATETIME in the database's local time
}

export interface ScheduleItem {
    id: string;
    title: string;
    start: string;
    end: string; // exclusive
    extendedProps: { status: Status; priority: Priority };
}

export type WorkspaceRole = "owner" | "admin" | "member" | "viewer";

export interface TaskWorkspace {
    id: string;
    name: string;
    role: WorkspaceRole;
}

export interface WorkspaceMember {
    id: string;
    fullName: string;
    avatarUrl: string | null;
}

export interface UpdateTicketInput {
    title?: string;
    description?: string | null;
    status?: Status;
    priority?: Priority;
    assignees?: string[];
    estimate?: number | null;
    endDate?: string | null;
}
