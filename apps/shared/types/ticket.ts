import type { ApprovalState } from "./requestGovernance";
import type { WorkflowStage } from "./spaceWorkflow";

// The API keeps the labels used by the existing calendar and ticket clients.
export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export const STATUSES = ["open", "in progress", "in review", "done", "completed"] as const;
export type Priority = (typeof PRIORITIES)[number];
export type Status = (typeof STATUSES)[number];

export interface CreateTicketInput {
    workspaceId: string;
    tags?: string[];
    title: string;
    description?: string | null;
    status?: Status;
    stageId?: string;
    assignees?: string[];
    estimate?: number | null; // hours
    priority?: Priority;
    startDate?: string | null; // YYYY-MM-DD, planned start
    endDate?: string | null; // YYYY-MM-DD, day of deadline
}

export interface Ticket extends CreateTicketInput {
    id: string;
    status: Status;
    workflowStage?: WorkflowStage;
    priority: Priority;
    assignees: string[];
    createdBy: string;
    createdAt: string; // MySQL local datetime
    canEdit: boolean;
    canDelete: boolean;
    visibility: "private" | "shared";
    tags: string[];
    canMove: boolean;
    canComment: boolean;
    workspaceName: string;
    assigneeMembers: WorkspaceMember[];
    deadline: string | null; // MySQL DATETIME in the database's local time
    sprintId: string | null;
    sprintName: string | null;
    checklistTotal: number;
    checklistDone: number;
    loggedMinutes: number;
    blocked: boolean;
    following?: boolean;
    requestId?: string;
    requestApprovalState?: ApprovalState;
}

export interface ScheduleItem {
    event?: PersonalEvent;
    id: string;
    title: string;
    start: string;
    end: string; // exclusive
    extendedProps: {
        status: Status;
        workflowStage?: WorkflowStage;
        priority: Priority;
        workspaceName: string;
        startDate: string | null;
        dueDate: string | null;
        estimate: number | null;
    };
}

export type WorkspaceRole = "owner" | "admin" | "member" | "viewer";

export interface TaskWorkspace {
    id: string;
    name: string;
    role: WorkspaceRole;
    organizationId?: string | null;
}

export interface WorkspaceMember {
    id: string;
    fullName: string;
    avatarUrl: string | null;
}

export interface UpdateTicketInput {
    tags?: string[];
    title?: string;
    description?: string | null;
    status?: Status;
    stageId?: string;
    priority?: Priority;
    assignees?: string[];
    estimate?: number | null;
    startDate?: string | null;
    endDate?: string | null;
}

export interface TicketComment {
    id: string;
    authorId: string;
    authorName: string;
    authorAvatarUrl: string | null;
    parentId: string | null;
    body: string;
    createdAt: string;
}

export interface TicketStatusActivity {
    id: string;
    actorName: string;
    status: Status;
    createdAt: string;
}

export interface TicketWorkflowActivity {
    id: string;
    kind: "recurring" | "priority" | "due";
    createdAt: string;
}
export interface TicketThread {
    comments: TicketComment[];
    activities: TicketStatusActivity[];
    workflowActivities: TicketWorkflowActivity[];
}

export interface ManagedMember extends WorkspaceMember {
    username: string;
    role: WorkspaceRole;
}
export type SharePermission = "view" | "comment" | "edit";
export interface ResourceShare {
    id: string;
    userId: string;
    name: string;
    permission: SharePermission;
}

export interface PersonalEventInput {
    title: string;
    description: string;
    location: string;
    startDate: string;
    endDate: string;
    allDay: boolean;
    startTime: string;
    endTime: string;
}
export interface PersonalEvent extends PersonalEventInput {
    id: string;
}
