import type { RequestAnswer, RequestField } from "./requestForm";

export interface PortalSpace {
    id: string;
    name: string;
}
export interface PortalService {
    id: string;
    name: string;
    description: string;
    revision: number;
    fields: RequestField[];
}
export interface PortalArticle {
    id: string;
    title: string;
    category: string;
    body: string;
}
export interface ManagedPortalArticle extends PortalArticle {
    revision: number;
    published: boolean;
}
export interface PortalCustomer {
    id: string;
    name: string;
    username: string;
    enabled: boolean;
}
export interface PortalFormSetting {
    id: string;
    name: string;
    enabled: boolean;
    published: boolean;
}
export interface PortalRequest {
    id: string;
    title: string;
    service: string;
    status: "Received" | "Awaiting approval" | "In progress" | "Resolved" | "Rejected";
    createdAt: string;
    rating: number | null;
}
export interface PortalReply {
    id: string;
    author: "customer" | "agent";
    body: string;
    createdAt: string;
}
export interface PortalConversation {
    replies: PortalReply[];
    rating: number | null;
    feedback: string;
    canReply: boolean;
    canRate: boolean;
}
export interface PortalRequestDetail extends PortalRequest, PortalConversation {
    description: string;
    answers: RequestAnswer[];
}
export interface PortalAdmin {
    customers: PortalCustomer[];
    forms: PortalFormSetting[];
    articles: ManagedPortalArticle[];
    stats: {
        requests: number;
        resolved: number;
        ratings: number;
        averageRating: number | null;
        resolutionMet: number;
        resolutionMissed: number;
    };
}
