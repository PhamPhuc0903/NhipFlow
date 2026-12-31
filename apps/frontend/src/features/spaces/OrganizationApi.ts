import { request } from "../tickets/TicketApi";

export type OrganizationRole = "owner" | "admin" | "member";
export interface Organization {
    id: string;
    name: string;
    role: OrganizationRole;
}
export interface OrganizationMember {
    id: string;
    username: string;
    fullName: string;
    avatarUrl: string | null;
    role: OrganizationRole;
}
type MemberRole = Exclude<OrganizationRole, "owner">;

export const organizationApi = {
    list: (signal?: AbortSignal) =>
        request<{ data: Organization[] }>("/organizations", "GET", undefined, signal).then(
            (r) => r.data,
        ),
    create: (name: string) =>
        request<{ data: Organization }>("/organizations", "POST", { name }).then((r) => r.data),
    rename: (id: string, name: string) =>
        request<{ data: Organization }>("/organizations/" + id, "PATCH", { name }).then(
            (r) => r.data,
        ),
    remove: (id: string) => request("/organizations/" + id, "DELETE"),
    members: (id: string, signal?: AbortSignal) =>
        request<{ data: OrganizationMember[] }>(
            "/organizations/" + id + "/members",
            "GET",
            undefined,
            signal,
        ).then((r) => r.data),
    add: (id: string, handle: string, role: MemberRole) =>
        request<{ data: OrganizationMember[] }>("/organizations/" + id + "/members", "POST", {
            handle,
            role,
        }).then((r) => r.data),
    role: (id: string, user: string, role: MemberRole) =>
        request<{ data: OrganizationMember[] }>(
            "/organizations/" + id + "/members/" + user,
            "PATCH",
            { role },
        ).then((r) => r.data),
    kick: (id: string, user: string) =>
        request<{ data: OrganizationMember[] }>(
            "/organizations/" + id + "/members/" + user,
            "DELETE",
        ).then((r) => r.data),
    adopt: (id: string, spaceId: string) =>
        request("/organizations/" + id + "/spaces", "POST", { spaceId }),
};
