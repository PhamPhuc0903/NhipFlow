export interface ServiceRoutingRule {
    formId: string;
    mode: "fixed" | "balanced";
    candidateIds: string[];
    followupMinutes: number | null;
    revision: number;
}
export interface ServiceRoutingForm extends ServiceRoutingRule {
    name: string;
    published: boolean;
    enabled: boolean;
    defaultReviewerId: string;
    defaultReviewerName: string;
    escalationContact: string | null;
    approverIds: string[];
    hasSla: boolean;
}
export interface ServiceRoutingSettings {
    forms: ServiceRoutingForm[];
    members: { id: string; name: string }[];
}
export interface ServiceSlaMetrics {
    met: number;
    missed: number;
    running: number;
    atRisk: number;
    breached: number;
    cancelled: number;
}
export interface ServiceOperationsReport {
    days: number;
    from: string;
    through: string;
    intake: number;
    cohortResolved: number;
    cohortRejected: number;
    cohortRatings: number;
    cohortCsat: number | null;
    backlog: number;
    unreviewed: number;
    awaitingApproval: number;
    atRisk: number;
    overdue: number;
    response: ServiceSlaMetrics;
    resolution: ServiceSlaMetrics;
    avgResponseMinutes: number | null;
    avgResolutionMinutes: number | null;
    followups: { pending: number; notified: number; skipped: number };
    routing: { fixed: number; balanced: number; fallback: number; legacy: number };
    daily: { date: string; intake: number; ratings: number; csat: number | null }[];
    reviewers: {
        id: string;
        name: string;
        intake: number;
        resolved: number;
        backlog: number;
        ratings: number;
        csat: number | null;
        resolutionMet: number;
        resolutionMissed: number;
    }[];
    services: { id: string; name: string; intake: number; resolved: number; backlog: number }[];
    attention: {
        id: string;
        title: string;
        service: string;
        reviewer: string;
        responseState: "at risk" | "breached" | null;
        resolutionState: "at risk" | "breached" | null;
        dueAt: string;
    }[];
}
