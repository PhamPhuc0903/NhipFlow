import type {
    AllocationFields,
    GoalFields,
    MilestoneFields,
    PortfolioDetail,
    PortfolioEvent,
    PortfolioFields,
    PortfolioIndex,
    PortfolioResources,
} from "@ticket/shared";
import { request } from "../tickets/TicketApi";

const base = (org: string) => "/portfolio/organizations/" + org;
const path = (org: string, id?: string) => base(org) + "/portfolios" + (id ? "/" + id : "");
const get = <T>(path: string, signal?: AbortSignal) =>
    request<{ data: T }>(path, "GET", undefined, signal).then((r) => r.data);
const mutate = <T>(path: string, method: string, body: unknown) =>
    request<{ data: T }>(path, method, body).then((r) => r.data);
export const portfolioApi = {
    list: (org: string, signal?: AbortSignal) => get<PortfolioIndex>(base(org), signal),
    detail: (org: string, id: string, signal?: AbortSignal) =>
        get<PortfolioDetail>(path(org, id), signal),
    events: (org: string, id: string, page: number, signal?: AbortSignal) =>
        get<{ items: PortfolioEvent[]; hasMore: boolean }>(
            path(org, id) + "/events?page=" + page,
            signal,
        ),
    create: (org: string, fields: PortfolioFields) =>
        mutate<PortfolioDetail>(path(org), "POST", fields),
    edit: (org: string, id: string, fields: PortfolioFields, revision: number) =>
        mutate<PortfolioDetail>(path(org, id), "PATCH", { ...fields, revision }),
    project: (
        org: string,
        id: string,
        spaceId: string,
        action: "add" | "remove",
        revision: number,
    ) =>
        mutate<PortfolioDetail>(path(org, id) + "/projects", "POST", { spaceId, action, revision }),
    goal: (org: string, id: string, fields: GoalFields, revision: number, child?: string) =>
        mutate<PortfolioDetail>(
            path(org, id) + "/goals" + (child ? "/" + child : ""),
            child ? "PATCH" : "POST",
            { ...fields, revision },
        ),
    milestone: (
        org: string,
        id: string,
        fields: MilestoneFields,
        revision: number,
        child?: string,
    ) =>
        mutate<PortfolioDetail>(
            path(org, id) + "/milestones" + (child ? "/" + child : ""),
            child ? "PATCH" : "POST",
            { ...fields, revision },
        ),
    remove: (
        org: string,
        id: string,
        kind: "goals" | "milestones",
        child: string,
        revision: number,
    ) => mutate<PortfolioDetail>(path(org, id) + "/" + kind + "/" + child, "DELETE", { revision }),
    resources: (org: string, start: string, signal?: AbortSignal) =>
        get<PortfolioResources>(
            base(org) + "/resources?start=" + encodeURIComponent(start),
            signal,
        ),
    capacity: (org: string, member: string, dailyMinutes: number, revision: number) =>
        mutate<{ revision: number }>(base(org) + "/resources/capacity/" + member, "PUT", {
            dailyMinutes,
            revision,
        }),
    allocation: (org: string, f: AllocationFields, record?: { id: string; revision: number }) =>
        mutate<{ id: string; revision: number }>(
            base(org) + "/resources/allocations" + (record ? "/" + record.id : ""),
            record ? "PATCH" : "POST",
            { ...f, revision: record?.revision },
        ),
    removeAllocation: (org: string, id: string, revision: number) =>
        mutate<{ id: string }>(base(org) + "/resources/allocations/" + id, "DELETE", { revision }),
};
