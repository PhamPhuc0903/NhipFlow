import { request } from "../tickets/TicketApi";

export type TokenRow = {
    id: string;
    name: string;
    scope: "read" | "write";
    expiresAt: string;
    createdAt: string;
    lastUsedAt: string | null;
    revokedAt: string | null;
};
export type RepoRow = {
    id: string;
    repo: string;
    enabled: boolean;
    autoStatus: boolean;
    url: string;
};
export type Delivery = {
    id: string;
    repo: string;
    event: string;
    matched: number;
    moved: number;
    createdAt: string;
};
export type GithubConfig = { repos: RepoRow[]; deliveries: Delivery[]; configured: boolean };
export type Secret = { id: string; secret: string; url?: string };
export type TicketIntegration = {
    repos: { id: string; repo: string; enabled: boolean; linkId: string | null }[];
    artifacts: {
        repo: string;
        kind: string;
        title: string;
        ref: string;
        url: string;
        state: string;
    }[];
};
export type Execution = {
    id: string;
    ticketId: string;
    title: string;
    rule: string;
    triggerType: string;
    action: string;
    result: string;
    createdAt: string;
};
export async function integration<T>(
    path: string,
    method = "GET",
    body?: unknown,
    signal?: AbortSignal,
) {
    return (await request<{ data: T }>("/integrations" + path, method, body, signal)).data;
}
