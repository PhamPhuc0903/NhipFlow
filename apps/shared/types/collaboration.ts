import type { Status } from "./ticket";
export interface SprintDay {
    date: string;
    total: number;
    remaining: number;
    remainingMinutes: number;
    statuses: Record<Status, number>;
    ideal: number | null;
}
export interface SprintAnalytics {
    trackedFrom: string | null;
    today: string;
    baseline: number;
    truncated: boolean;
    days: SprintDay[];
    velocity: {
        id: string;
        name: string;
        endDate: string;
        committed: number;
        completed: number;
        committedMinutes: number;
        completedMinutes: number;
    }[];
}
export interface TicketHistoryEntry {
    id: string;
    actor: string;
    action: string;
    fields: { name: string; from?: string; to?: string }[];
    createdAt: string;
}
