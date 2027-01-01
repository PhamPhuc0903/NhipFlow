export const CHANGE_TYPES = ["standard", "normal", "emergency"] as const;
export const CHANGE_RISKS = ["low", "medium", "high", "critical"] as const;
export const CHANGE_STATES = [
    "draft",
    "review",
    "approved",
    "rejected",
    "scheduled",
    "implementing",
    "completed",
    "failed",
    "rolled_back",
    "cancelled",
] as const;
export const RELEASE_STATES = [
    "draft",
    "ready",
    "staged",
    "deployed",
    "failed",
    "rolled_back",
    "cancelled",
] as const;
export type ChangeType = (typeof CHANGE_TYPES)[number];
export type ChangeRisk = (typeof CHANGE_RISKS)[number];
export type ChangeState = (typeof CHANGE_STATES)[number];
export type ReleaseState = (typeof RELEASE_STATES)[number];
export interface ChangeFields {
    title: string;
    description: string;
    type: ChangeType;
    risk: ChangeRisk;
    ownerId: string;
    implementation: string;
    validation: string;
    rollback: string;
    startMs: number | null;
    endMs: number | null;
}
export interface ChangeSummary {
    id: string;
    title: string;
    type: ChangeType;
    risk: ChangeRisk;
    status: ChangeState;
    ownerId: string | null;
    ownerName: string | null;
    startMs: number | null;
    endMs: number | null;
    revision: number;
    updatedAt: string;
}
export type ChangeLinkType = "inventory" | "ticket" | "case";
export interface ChangeLink {
    id: string;
    title: string;
    status: string;
    type: ChangeLinkType;
    kind: string;
}
export interface ChangeEvent {
    id: string;
    event: string;
    note: string;
    actorName: string | null;
    createdAt: string;
}
export interface ChangeDetail extends ChangeSummary {
    description: string;
    implementation: string;
    validation: string;
    rollback: string;
    creatorId: string | null;
    reviewerName: string | null;
    decisionNote: string | null;
    canEdit: boolean;
    actions: ChangeState[];
    links: ChangeLink[];
    releases: { id: string; version: string; status: ReleaseState }[];
    events: ChangeEvent[];
    eventsMore: boolean;
}
export interface ReleaseFields {
    version: string;
    title: string;
    notes: string;
    ownerId: string;
    repository: string | null;
    commit: string;
    plannedMs: number | null;
}
export interface ReleaseSummary {
    id: string;
    version: string;
    title: string;
    status: ReleaseState;
    ownerId: string | null;
    ownerName: string | null;
    repository: string | null;
    commit: string;
    plannedMs: number | null;
    revision: number;
    updatedAt: string;
}
export interface DeploymentAttempt {
    id: string;
    environment: "staging" | "production";
    outcome: "success" | "failure" | "rollback";
    commit: string;
    note: string;
    runId: string | null;
    actorName: string | null;
    createdAt: string;
}
export interface ReleaseDetail extends ReleaseSummary {
    notes: string;
    canEdit: boolean;
    actions: ReleaseState[];
    canStage: boolean;
    canDeploy: boolean;
    canRollback: boolean;
    changes: ChangeSummary[];
    deployments: DeploymentAttempt[];
    events: ChangeEvent[];
    eventsMore: boolean;
}
export interface ChangeList {
    items: ChangeSummary[];
    total: number;
    canCreate: boolean;
    metrics: { review: number; scheduled: number; implementing: number; highRisk: number };
}
export interface ReleaseList {
    items: ReleaseSummary[];
    total: number;
    canCreate: boolean;
    metrics: { draft: number; staged: number; deployed: number; failed: number };
}
