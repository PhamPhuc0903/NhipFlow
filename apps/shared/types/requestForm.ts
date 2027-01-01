import type { Priority, Status } from "./ticket";

export type RequestFieldKind = "text" | "textarea" | "select";
export interface RequestField {
    id: string;
    label: string;
    kind: RequestFieldKind;
    required: boolean;
    options: string[];
}
export interface RequestFormInput {
    name: string;
    description: string;
    reviewerId: string;
    priority: Priority;
    enabled: boolean;
    fields: RequestField[];
}
export interface RequestForm extends RequestFormInput {
    id: string;
    revision: number;
    reviewerName: string;
}
export interface RequestSubmissionInput {
    requestKey: string;
    revision: number;
    title: string;
    description: string;
    answers: Record<string, string>;
}
export interface RequestAnswer {
    label: string;
    value: string;
}
export interface RequestEntry {
    id: string;
    formId: string;
    formName: string;
    ticketId: string;
    title: string;
    requesterName: string;
    reviewerName: string;
    status: Status;
    priority: Priority;
    stageLabel: string;
    createdAt: string;
    reviewedAt: string | null;
    reviewedBy: string | null;
    canReview: boolean;
    mine: boolean;
}
export interface RequestDetail extends RequestEntry {
    submittedTitle: string;
    description: string;
    answers: RequestAnswer[];
}
export interface RequestQueue {
    items: RequestEntry[];
    total: number;
    page: number;
}
