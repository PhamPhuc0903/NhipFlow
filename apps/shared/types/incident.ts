export const CASE_KINDS = ["incident", "problem"] as const;
export type CaseKind = (typeof CASE_KINDS)[number];
export const CASE_SEVERITIES = ["P1", "P2", "P3", "P4"] as const;
export type CaseSeverity = (typeof CASE_SEVERITIES)[number];
export const INCIDENT_STATES = ["investigating", "identified", "monitoring", "resolved"] as const;
export const PROBLEM_STATES = ["open", "investigating", "known_error", "resolved"] as const;
export type CaseState = (typeof INCIDENT_STATES)[number] | (typeof PROBLEM_STATES)[number];
export interface CaseSummary {
    id: string;
    kind: CaseKind;
    title: string;
    severity: CaseSeverity;
    status: CaseState;
    ownerId: string | null;
    ownerName: string | null;
    createdAt: string;
    updatedAt: string;
    resolvedAt: string | null;
    revision: number;
    problem: { id: string; title: string } | null;
}
export interface CaseFields {
    title: string;
    summary: string;
    severity: CaseSeverity;
    ownerId: string;
    rootCause: string;
    workaround: string;
}
export interface CaseEvent {
    id: string;
    kind: "created" | "updated" | "status" | "note" | "problem" | "postmortem";
    body: string;
    actorName: string | null;
    createdAt: string;
}
export interface CasePostmortem {
    impact: string;
    rootCause: string;
    resolution: string;
    lessons: string;
    prevention: string;
}
export interface CaseTicket {
    id: string;
    title: string;
    status: string;
    relation: "related" | "follow_up";
}
export interface CaseDetail extends CaseSummary {
    summary: string;
    rootCause: string;
    workaround: string;
    canWrite: boolean;
    postmortem: CasePostmortem | null;
    publishedAt: string | null;
    tickets: CaseTicket[];
    relatedIncidents: CaseSummary[];
    relatedIncidentsMore: boolean;
    events: CaseEvent[];
    eventsMore: boolean;
}
export interface CaseList {
    items: CaseSummary[];
    total: number;
    summary: {
        active: number;
        critical: number;
        resolved: number;
        averageResolutionMinutes: number | null;
    };
    canCreate: boolean;
}
export interface CaseMember {
    id: string;
    name: string;
}
