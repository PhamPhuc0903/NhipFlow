export interface BusinessCalendar {
    /** Fixed UTC offset in minutes; no daylight-saving changes. */
    offsetMinutes: number;
    /** ISO weekdays (Monday = 1). */
    weekdays: number[];
    startMinute: number;
    endMinute: number;
    holidays: string[];
}

export interface RequestSlaPolicy {
    responseMinutes: number;
    resolutionMinutes: number;
    warningMinutes: number;
    calendar: BusinessCalendar | null;
    escalationUserId: string | null;
}
export interface RequestGovernancePolicy {
    approverIds: string[];
    sla: RequestSlaPolicy | null;
}
export type ApprovalState = "none" | "pending" | "approved" | "rejected";
export interface ApprovalStep {
    userId: string;
    name: string;
    decision: "approved" | "rejected" | null;
    decidedAt: string | null;
    comment: string;
}
export type SlaState = "running" | "at risk" | "breached" | "met" | "missed" | "cancelled";
export interface SlaClock {
    dueAt: string;
    warningAt: string;
    finishedAt: string | null;
    state: SlaState;
}
export interface RequestGovernanceSummary {
    approvalState: ApprovalState;
    currentApproverId: string | null;
    canDecide: boolean;
    response: SlaClock | null;
    resolution: SlaClock | null;
}
export interface RequestGovernanceDetail extends RequestGovernanceSummary {
    steps: ApprovalStep[];
    canReassign: boolean;
    policy: RequestGovernancePolicy;
}
export interface RequestGovernanceStats {
    pending: number;
    rejected: number;
    atRisk: number;
    overdue: number;
    met: number;
    missed: number;
}
