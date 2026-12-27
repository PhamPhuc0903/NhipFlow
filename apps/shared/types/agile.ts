import type { Ticket } from "./ticket";

export type SprintStatus = "planned" | "active" | "closed";

export interface SprintInput {
    name: string;
    goal: string;
    startDate: string;
    endDate: string;
}
export interface Sprint extends SprintInput {
    id: string;
    status: SprintStatus;
    startedAt: string | null;
    closedAt: string | null;
}

export interface SprintTicket {
    sprintId: string;
    ticketId: string;
    finalCompleted: boolean | null;
    finalEstimateMinutes: number | null;
}

export interface AgilePlan {
    sprints: Sprint[];
    tickets: Ticket[];
    memberships: SprintTicket[];
    canManage: boolean;
}

export interface ChecklistItem {
    id: string;
    title: string;
    done: boolean;
}
export interface Worklog {
    id: string;
    userId: string;
    name: string;
    date: string;
    minutes: number;
    note: string;
}
export interface TicketDependency {
    id: string;
    title: string;
    status: Ticket["status"];
}
export interface TicketExecution {
    checklist: ChecklistItem[];
    worklogs: Worklog[];
    blockers: TicketDependency[];
    blocking: TicketDependency[];
}
