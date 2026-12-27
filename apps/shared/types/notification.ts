export const NOTIFICATION_FOLDERS = ["News", "Cleared", "Deleted"] as const;
export type NotificationFolder = (typeof NOTIFICATION_FOLDERS)[number];

export interface NotificationItem {
    id: string;
    ticketId?: string | null;
    pageId?: string | null;
    title: string;
    message: string;
    createdAt: string;
    isRead: boolean;
}

export interface NotificationList {
    items: NotificationItem[];
    nextCursor: string | null;
}

export type NotificationAction = "read" | "unread" | "clear" | "unclear" | "trash" | "restore";
