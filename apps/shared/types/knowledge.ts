export const KNOWLEDGE_KINDS = ["guide", "runbook", "faq", "troubleshooting", "policy"] as const;
export const KNOWLEDGE_STATES = ["draft", "in_review", "published", "archived"] as const;
export const KNOWLEDGE_VIEWS = ["published", "saved", "editorial", "archived"] as const;
export const KNOWLEDGE_ACTIONS = [
    "submit",
    "withdraw",
    "return",
    "publish",
    "revise",
    "archive",
    "restore",
    "restore_version",
] as const;
export type KnowledgeKind = (typeof KNOWLEDGE_KINDS)[number];
export type KnowledgeState = (typeof KNOWLEDGE_STATES)[number];
export type KnowledgeView = (typeof KNOWLEDGE_VIEWS)[number];
export type KnowledgeAction = (typeof KNOWLEDGE_ACTIONS)[number];
export interface KnowledgeFields {
    title: string;
    category: string;
    kind: KnowledgeKind;
    summary: string;
    body: string;
    tags: string[];
    reviewDate: string | null;
}
export interface KnowledgeSummary extends Omit<KnowledgeFields, "body"> {
    id: string;
    state: KnowledgeState;
    authorName: string | null;
    updatedAt: string;
    version: number | null;
    canEdit: boolean;
    bookmarked: boolean;
    reviewDue: boolean;
}
export interface KnowledgeVersion {
    version: number;
    title: string;
    publishedBy: string | null;
    publishedAt: string;
}
export interface KnowledgeEvent {
    id: string;
    action: string;
    reason: string;
    actorName: string | null;
    createdAt: string;
}
export interface KnowledgeDetail extends KnowledgeSummary, KnowledgeFields {
    mode: "published" | "editorial";
    revision: number | null;
    canManage: boolean;
    helpful: number;
    notHelpful: number;
    vote: boolean | null;
    versions: KnowledgeVersion[];
    events: KnowledgeEvent[];
    portalDraftId: string | null;
}
export interface KnowledgeList {
    items: KnowledgeSummary[];
    total: number;
    page: number;
    canCreate: boolean;
    canManage: boolean;
}
