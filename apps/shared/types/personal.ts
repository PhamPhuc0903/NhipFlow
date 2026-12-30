export interface MentionCandidate {
    id: string;
    username: string;
    fullName: string;
    avatarUrl: string | null;
}
export interface SpaceMessage {
    id: string;
    authorId: string | null;
    authorName: string;
    avatarUrl: string | null;
    body: string;
    createdAt: string;
    own: boolean;
}
export interface SpaceMessagePage {
    items: SpaceMessage[];
    nextCursor: string | null;
}
export interface WorkTimer {
    id: string;
    ticketId: string;
    ticketTitle: string | null;
    workspaceName: string | null;
    canWork: boolean;
    running: boolean;
    elapsedMs: number;
}
export interface NotificationPreferences {
    emailEnabled: boolean;
    emailTicketChange: boolean;
    emailDueSoon: boolean;
    dueSoonHours: number;
}
