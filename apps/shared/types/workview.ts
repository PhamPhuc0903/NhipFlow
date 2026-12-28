import { PRIORITIES, STATUSES } from "./ticket";
import type { Ticket } from "./ticket";

export interface SavedTicketView {
    id: string;
    name: string;
    workspaceId: string | null;
    query: string;
}

export interface BulkTicketResult {
    succeeded: Ticket[];
    failed: { id: string; message: string }[];
}

const enums: Record<string, readonly string[]> = {
    scope: ["all", "assigned", "created"],
    priority: ["all", ...PRIORITIES],
    status: ["all", "active", ...STATUSES],
    due: ["all", "overdue", "today", "next7", "none"],
    blocked: ["all", "yes", "no"],
    sort: ["newest", "oldest", "due", "priority", "title"],
    view: ["board", "list"],
};
const defaultValues: Record<string, string> = { sort: "newest", view: "board" };
const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

/** Canonical, allowlisted filter query — never an arbitrary redirect URL. */
export function normalizeViewQuery(raw: string, strict = false): string {
    const output = new URLSearchParams();
    const seen = new Set<string>();
    for (const [key, rawValue] of new URLSearchParams(raw)) {
        let value = rawValue;
        let valid = !seen.has(key);
        seen.add(key);
        if (key === "q") {
            value = value.trim();
            valid = valid && [...value].length <= 200;
        } else if (key === "space" || key === "sprint" || key === "assignee") {
            value = value.toLowerCase();
            valid =
                valid &&
                (uuidPattern.test(value) ||
                    value === "all" ||
                    (key === "sprint" && value === "backlog") ||
                    (key === "assignee" && value === "unassigned"));
        } else {
            valid = valid && Object.hasOwn(enums, key) && enums[key].includes(value);
        }
        if (!valid) {
            if (strict) throw new Error("Invalid view filter: " + key);
            continue;
        }
        if (value && (key === "q" || value !== (defaultValues[key] ?? "all")))
            output.set(key, value);
    }
    output.sort();
    return output.toString();
}

export function activeTicket(ticket: Ticket) {
    return ticket.status !== "completed";
}
export function overdueTicket(ticket: Ticket, today: string) {
    return activeTicket(ticket) && Boolean(ticket.endDate && ticket.endDate < today);
}
export function nextSevenDays(today: string) {
    const date = new Date(today + "T00:00:00Z");
    date.setUTCDate(date.getUTCDate() + 7);
    return date.toISOString().slice(0, 10);
}
export function dueSoon(ticket: Ticket, today: string, last = nextSevenDays(today)) {
    return (
        activeTicket(ticket) &&
        Boolean(ticket.endDate && ticket.endDate >= today && ticket.endDate <= last)
    );
}

export function filterTicketView(
    tickets: Ticket[],
    query: string,
    accountId: string,
    today: string,
    workspaceId?: string,
) {
    const params = new URLSearchParams(normalizeViewQuery(query));
    const search = (params.get("q") ?? "").toLocaleLowerCase(),
        priority = params.get("priority"),
        status = params.get("status"),
        scope = params.get("scope"),
        space = workspaceId ?? params.get("space"),
        sprint = params.get("sprint"),
        assignee = params.get("assignee"),
        due = params.get("due"),
        blocked = params.get("blocked"),
        sort = params.get("sort") ?? "newest",
        until = nextSevenDays(today);
    const order = { urgent: 0, high: 1, normal: 2, low: 3 };
    return tickets
        .filter(
            (t) =>
                (!priority || t.priority === priority) &&
                (!status || (status === "active" ? activeTicket(t) : t.status === status)) &&
                (!space || t.workspaceId === space) &&
                (!sprint ||
                    (sprint === "backlog"
                        ? !t.sprintId && activeTicket(t)
                        : t.sprintId === sprint)) &&
                (!scope ||
                    (scope === "assigned"
                        ? t.assignees.includes(accountId)
                        : t.createdBy === accountId)) &&
                (!assignee ||
                    (assignee === "unassigned"
                        ? !t.assignees.length
                        : t.assignees.includes(assignee))) &&
                (!blocked ||
                    (blocked === "yes"
                        ? activeTicket(t) && t.blocked
                        : !t.blocked || !activeTicket(t))) &&
                (!due ||
                    (due === "overdue"
                        ? overdueTicket(t, today)
                        : due === "today"
                          ? activeTicket(t) && t.endDate === today
                          : due === "next7"
                            ? dueSoon(t, today, until)
                            : activeTicket(t) && !t.endDate)) &&
                (!search ||
                    [
                        t.title,
                        t.description,
                        t.workspaceName,
                        ...t.tags,
                        ...t.assigneeMembers.map((m) => m.fullName),
                    ]
                        .join(" ")
                        .toLocaleLowerCase()
                        .includes(search)),
        )
        .sort((a, b) => {
            const byDate = a.createdAt.localeCompare(b.createdAt);
            const diff =
                sort === "oldest"
                    ? byDate
                    : sort === "due"
                      ? (a.endDate ?? "9999-12-31").localeCompare(b.endDate ?? "9999-12-31")
                      : sort === "priority"
                        ? order[a.priority] - order[b.priority]
                        : sort === "title"
                          ? a.title.localeCompare(b.title)
                          : -byDate;
            return diff || -byDate || a.id.localeCompare(b.id);
        });
}

/** Snapshot of visible tickets, not a historical trend or a time attribution report. */
export function summarizeTicketReport(tickets: Ticket[], today: string) {
    const active = tickets.filter(activeTicket);
    const completed = tickets.length - active.length;
    const overdue = active.filter((t) => overdueTicket(t, today));
    const soon = active.filter((t) => dueSoon(t, today));
    const blocked = active.filter((t) => t.blocked);
    const unassigned = active.filter((t) => !t.assignees.length);
    const estimated = tickets.filter((t) => t.estimate != null);
    const estimateMinutes = estimated.reduce((sum, t) => sum + Math.round(t.estimate! * 60), 0);
    const actualMinutes = tickets.reduce((sum, t) => sum + t.loggedMinutes, 0);
    const actualOnEstimated = estimated.reduce((sum, t) => sum + t.loggedMinutes, 0);
    const members = new Map<
        string,
        {
            id: string;
            name: string;
            active: number;
            overdue: number;
            blocked: number;
            estimateMinutes: number;
            estimated: number;
        }
    >();
    const spaces = new Map<
        string,
        {
            id: string;
            name: string;
            total: number;
            completed: number;
            overdue: number;
            blocked: number;
            estimateMinutes: number;
            loggedMinutes: number;
        }
    >();
    for (const t of tickets) {
        let space = spaces.get(t.workspaceId);
        if (!space) {
            space = {
                id: t.workspaceId,
                name: t.workspaceName,
                total: 0,
                completed: 0,
                overdue: 0,
                blocked: 0,
                estimateMinutes: 0,
                loggedMinutes: 0,
            };
            spaces.set(t.workspaceId, space);
        }
        space.total++;
        if (!activeTicket(t)) space.completed++;
        if (overdueTicket(t, today)) space.overdue++;
        if (activeTicket(t) && t.blocked) space.blocked++;
        space.estimateMinutes += Math.round((t.estimate ?? 0) * 60);
        space.loggedMinutes += t.loggedMinutes;
        if (!activeTicket(t)) continue;
        // Multi-assignee tickets count for each assignee — no time-log ownership is inferred.
        for (const id of new Set(t.assignees)) {
            let member = members.get(id);
            if (!member) {
                member = {
                    id,
                    name: t.assigneeMembers.find((m) => m.id === id)?.fullName ?? "Former member",
                    active: 0,
                    overdue: 0,
                    blocked: 0,
                    estimateMinutes: 0,
                    estimated: 0,
                };
                members.set(id, member);
            }
            member.active++;
            if (overdueTicket(t, today)) member.overdue++;
            if (t.blocked) member.blocked++;
            if (t.estimate != null) {
                member.estimateMinutes += Math.round(t.estimate * 60);
                member.estimated++;
            }
        }
    }
    return {
        total: tickets.length,
        active: active.length,
        completed,
        overdue: overdue.length,
        soon: soon.length,
        blocked: blocked.length,
        unassigned: unassigned.length,
        estimateMinutes,
        actualMinutes,
        actualOnEstimated,
        estimatedCount: estimated.length,
        statuses: STATUSES.map((status) => ({
            status,
            count: tickets.filter((t) => t.status === status).length,
        })),
        priorities: PRIORITIES.map((priority) => ({
            priority,
            count: active.filter((t) => t.priority === priority).length,
        })),
        workload: [...members.values()].sort(
            (a, b) => b.overdue - a.overdue || b.active - a.active || a.name.localeCompare(b.name),
        ),
        spaces: [...spaces.values()].sort(
            (a, b) => b.overdue - a.overdue || a.name.localeCompare(b.name),
        ),
    };
}

export function ticketReportCsv(tickets: Ticket[]) {
    const cell = (value: unknown) => {
        const str = String(value ?? "");
        // Protect spreadsheet users from formulas in user-created ticket names and text.
        const safe = /^[\s\uFEFF]*[=+\-@\t\r\n]/.test(str) ? "'" + str : str;
        return '"' + safe.replaceAll('"', '""') + '"';
    };
    return (
        "\uFEFF" +
        [
            [
                "Ticket ID",
                "Title",
                "Space",
                "Status",
                "Priority",
                "Assignees",
                "Start",
                "Due",
                "Sprint",
                "Estimated hours",
                "Logged hours",
                "Checklist done",
                "Checklist total",
                "Blocked",
            ],
            ...tickets.map((t) => [
                t.id,
                t.title,
                t.workspaceName,
                t.status,
                t.priority,
                t.assigneeMembers.map((m) => m.fullName).join("; "),
                t.startDate,
                t.endDate,
                t.sprintName,
                t.estimate,
                Math.round((t.loggedMinutes / 60) * 100) / 100,
                t.checklistDone,
                t.checklistTotal,
                t.blocked ? "Yes" : "No",
            ]),
        ]
            .map((row) => row.map(cell).join(","))
            .join("\r\n")
    );
}
