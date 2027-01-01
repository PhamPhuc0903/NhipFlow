import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import {
    calendarDay,
    calendarIndex,
    plannedMinutes,
    workday,
    type Goal,
    type Milestone,
    type PortfolioDetail,
    type PortfolioEvent,
    type PortfolioIndex,
    type PortfolioMember,
    type PortfolioProject,
    type PortfolioResources,
    type PortfolioSpace,
    type PortfolioSummary,
    type ProjectProgress,
    type ResourceAllocation,
    type ResourceRow,
} from "@ticket-management/shared";
import { HttpError } from "../../http";
import { isManager, requireRole } from "../integrations/IntegrationAccess";
import { organizationManager, organizationRole } from "../organizations/OrganizationAccess";

export async function access(db: PoolConnection, org: string, actor: string, write: boolean) {
    if (write) return organizationManager(db, org, actor);
    await db.execute("SELECT id FROM organizations WHERE id=? FOR SHARE", [org]);
    return organizationRole(db, org, actor, true);
}
export async function manageSpace(db: PoolConnection, org: string, space: string, actor: string) {
    // Lock organization first (via access), then Space, then memberships.
    const [[r]] = await db.execute<RowDataPacket[]>(
        "SELECT id FROM workspaces WHERE id=? AND organization_id=? AND deleted_at IS NULL FOR UPDATE",
        [space, org],
    );
    if (!r) throw new HttpError(404, "Organization Space not found");
    await requireRole(db, space, actor, true, true);
}
export async function orgMember(db: PoolConnection, org: string, id: string) {
    const [[r]] = await db.execute<RowDataPacket[]>(
        "SELECT m.user_id FROM organization_members m JOIN users u ON u.id=m.user_id AND u.deleted_at IS NULL AND u.is_active=1 WHERE m.organization_id=? AND m.user_id=? FOR SHARE",
        [org, id],
    );
    if (!r) throw new HttpError(400, "Active organization member required");
}
export async function eligible(db: PoolConnection, org: string, space: string, member: string) {
    await orgMember(db, org, member);
    const [[r]] = await db.execute<RowDataPacket[]>(
        "SELECT user_id FROM workspace_members WHERE workspace_id=? AND user_id=? AND deleted_at IS NULL AND role<>'viewer' FOR SHARE",
        [space, member],
    );
    if (!r) throw new HttpError(400, "Choose an active Space member with write access");
}
export async function visibleSpaces(
    db: PoolConnection,
    org: string,
    actor: string,
    role: string,
): Promise<PortfolioSpace[]> {
    const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT w.id,w.name,m.role,s.user_id memberId
        FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id AND m.user_id=? AND m.deleted_at IS NULL
        LEFT JOIN (workspace_members s JOIN users u ON u.id=s.user_id AND u.deleted_at IS NULL AND u.is_active=1
        JOIN organization_members o ON o.user_id=s.user_id AND o.organization_id=?)
        ON s.workspace_id=w.id AND s.deleted_at IS NULL AND s.role<>'viewer'
        WHERE w.organization_id=? AND w.deleted_at IS NULL
        ORDER BY w.name,w.id,s.user_id`,
        [actor, org, org],
    );
    const byId = new Map<string, PortfolioSpace>();
    for (const r of rows) {
        if (!byId.has(r.id))
            byId.set(r.id, {
                id: r.id,
                name: r.name,
                canManage: isManager(role) && isManager(r.role),
                memberIds: [],
            });
        if (r.memberId) byId.get(r.id)!.memberIds.push(r.memberId);
    }
    return [...byId.values()];
}
export async function members(db: PoolConnection, org: string): Promise<PortfolioMember[]> {
    const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT u.id,u.full_name fullName FROM organization_members m JOIN users u ON u.id=m.user_id AND u.is_active=1 AND u.deleted_at IS NULL WHERE m.organization_id=? ORDER BY u.full_name,u.id",
        [org],
    );
    return rows.map((r) => ({ id: r.id, fullName: r.fullName }));
}
const PORTFOLIOS = `SELECT p.id,p.name,p.description,p.status,p.health,p.revision,
    DATE_FORMAT(p.target_date,'%Y-%m-%d') targetDate,
    IF(u.id IS NULL,NULL,p.lead_id) leadId,u.full_name leadName,
    (SELECT COUNT(*) FROM portfolio_goals g WHERE g.portfolio_id=p.id) goals,
    (SELECT COUNT(*) FROM portfolio_goals g WHERE g.portfolio_id=p.id AND g.current_value>=g.target_value) achievedGoals,
    (SELECT COUNT(*) FROM portfolio_milestones m WHERE m.portfolio_id=p.id) milestones,
    (SELECT COUNT(*) FROM portfolio_milestones m WHERE m.portfolio_id=p.id AND m.status='completed') completedMilestones
    FROM portfolio_records p LEFT JOIN
    (users u JOIN organization_members om ON om.user_id=u.id)
    ON u.id=p.lead_id AND u.deleted_at IS NULL AND u.is_active=1 AND om.organization_id=p.organization_id`;
function summarize(r: RowDataPacket, projects: PortfolioProject[]): PortfolioSummary {
    return {
        id: r.id,
        name: r.name,
        description: r.description,
        status: r.status,
        health: r.health,
        leadId: r.leadId,
        leadName: r.leadName,
        targetDate: r.targetDate,
        revision: Number(r.revision),
        projects: projects.length,
        goals: Number(r.goals),
        achievedGoals: Number(r.achievedGoals),
        milestones: Number(r.milestones),
        completedMilestones: Number(r.completedMilestones),
        total: projects.reduce((s, p) => s + p.total, 0),
        completed: projects.reduce((s, p) => s + p.completed, 0),
        overdue: projects.reduce((s, p) => s + p.overdue, 0),
    };
}
export async function portfolioRecord(db: PoolConnection, org: string, id: string) {
    const [[r]] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM portfolio_records WHERE organization_id=? AND id=?",
        [org, id],
    );
    if (!r) throw new HttpError(404, "Portfolio not found");
    return r;
}
async function projectMap(
    db: PoolConnection,
    org: string,
    actor: string,
    spaces: PortfolioSpace[],
) {
    // Permission checks precede aggregation. Hidden Spaces/tickets must never affect totals.
    const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT t.workspace_id id,COUNT(*) total,SUM(t.status IN ('done','completed')) completed,
        SUM(t.status NOT IN ('done','completed') AND t.deadline<CURRENT_DATE()) overdue
        FROM tickets t JOIN workspaces w ON w.id=t.workspace_id AND w.organization_id=? AND w.deleted_at IS NULL
        JOIN workspace_members m ON m.workspace_id=w.id AND m.user_id=? AND m.deleted_at IS NULL
        WHERE t.deleted_at IS NULL AND tm_can_view_ticket(t.id,?)=1
        GROUP BY t.workspace_id`,
        [org, actor, actor],
    );
    const progress = new Map<string, ProjectProgress>(
        rows.map((r) => [
            r.id,
            {
                total: Number(r.total),
                completed: Number(r.completed),
                overdue: Number(r.overdue ?? 0),
            },
        ]),
    );
    const byId = new Map(spaces.map((s) => [s.id, s]));
    const [links] = await db.execute<RowDataPacket[]>(
        `SELECT l.portfolio_id portfolioId,l.workspace_id spaceId
        FROM portfolio_spaces l JOIN portfolio_records p ON p.id=l.portfolio_id AND p.organization_id=?
        JOIN workspaces w ON w.id=l.workspace_id AND w.organization_id=p.organization_id AND w.deleted_at IS NULL
        JOIN workspace_members m ON m.workspace_id=w.id AND m.user_id=? AND m.deleted_at IS NULL
        ORDER BY w.name,w.id`,
        [org, actor],
    );
    const result = new Map<string, PortfolioProject[]>();
    for (const link of links) {
        const space = byId.get(link.spaceId);
        if (!space) continue;
        const row = {
            id: space.id,
            name: space.name,
            canManage: space.canManage,
            ...(progress.get(space.id) ?? { total: 0, completed: 0, overdue: 0 }),
        };
        if (!result.has(link.portfolioId)) result.set(link.portfolioId, []);
        result.get(link.portfolioId)!.push(row);
    }
    return result;
}
export async function portfolioIndex(
    db: PoolConnection,
    org: string,
    actor: string,
    role: string,
): Promise<PortfolioIndex> {
    const spaces = await visibleSpaces(db, org, actor, role);
    const projects = await projectMap(db, org, actor, spaces);
    const [rows] = await db.execute<RowDataPacket[]>(
        PORTFOLIOS +
            " WHERE p.organization_id=? ORDER BY (p.status='archived'),p.updated_at DESC,p.id",
        [org],
    );
    return {
        canManage: isManager(role),
        members: await members(db, org),
        spaces,
        portfolios: rows.map((r) => summarize(r, projects.get(r.id) ?? [])),
    };
}
export async function history(
    db: PoolConnection,
    id: string,
    page: number,
): Promise<{ items: PortfolioEvent[]; hasMore: boolean }> {
    const [rows] = await db.execute<RowDataPacket[]>(
        "SELECT CAST(e.id AS CHAR) id,e.event,u.full_name actorName,DATE_FORMAT(e.created_at,'%Y-%m-%dT%H:%i:%s') createdAt FROM portfolio_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.portfolio_id=? ORDER BY e.id DESC LIMIT 51 OFFSET ?",
        [id, (page - 1) * 50],
    );
    return {
        items: rows.slice(0, 50).map((r) => ({
            id: r.id,
            event: r.event,
            actorName: r.actorName,
            createdAt: r.createdAt,
        })),
        hasMore: rows.length > 50,
    };
}
export async function event(db: PoolConnection, id: string, actor: string, name: string) {
    await db.execute("INSERT INTO portfolio_events(portfolio_id,actor_id,event) VALUES (?,?,?)", [
        id,
        actor,
        name,
    ]);
}
export async function portfolioDetail(
    db: PoolConnection,
    org: string,
    id: string,
    actor: string,
    role: string,
): Promise<PortfolioDetail> {
    const [[r]] = await db.execute<RowDataPacket[]>(
        PORTFOLIOS + " WHERE p.organization_id=? AND p.id=?",
        [org, id],
    );
    if (!r) throw new HttpError(404, "Portfolio not found");
    const spaces = await visibleSpaces(db, org, actor, role);
    const projects = (await projectMap(db, org, actor, spaces)).get(id) ?? [];
    const [goals] = await db.execute<RowDataPacket[]>(
        "SELECT id,title,unit,target_value targetValue,current_value currentValue,DATE_FORMAT(target_date,'%Y-%m-%d') targetDate FROM portfolio_goals WHERE portfolio_id=? ORDER BY target_date IS NULL,target_date,title,id",
        [id],
    );
    const [milestones] = await db.execute<RowDataPacket[]>(
        "SELECT id,title,status,DATE_FORMAT(due_date,'%Y-%m-%d') dueDate FROM portfolio_milestones WHERE portfolio_id=? ORDER BY due_date,title,id",
        [id],
    );
    const h = await history(db, id, 1);
    return {
        ...summarize(r, projects),
        projects,
        goals: goals.map((g): Goal => ({
            id: g.id,
            title: g.title,
            unit: g.unit,
            target: Number(g.targetValue),
            current: Number(g.currentValue),
            targetDate: g.targetDate,
        })),
        milestones: milestones.map((m): Milestone => ({
            id: m.id,
            title: m.title,
            status: m.status,
            dueDate: m.dueDate,
        })),
        events: h.items,
        eventsMore: h.hasMore,
    };
}
export async function resourceReport(
    db: PoolConnection,
    org: string,
    actor: string,
    role: string,
    start: string,
): Promise<PortfolioResources> {
    const spaces = await visibleSpaces(db, org, actor, role);
    const map = new Map(spaces.map((s) => [s.id, s]));
    const first = calendarIndex(start);
    const dates = Array.from({ length: 7 }, (_, i) => calendarDay(first + i));
    const end = dates[6];
    const [m] = await db.execute<RowDataPacket[]>(
        `SELECT u.id,u.full_name fullName,COALESCE(c.daily_minutes,480) dailyCapacity,COALESCE(c.revision,0) revision
        FROM organization_members o JOIN users u ON u.id=o.user_id AND u.is_active=1 AND u.deleted_at IS NULL
        LEFT JOIN organization_resource_capacity c ON c.organization_id=o.organization_id AND c.user_id=o.user_id
        WHERE o.organization_id=? ORDER BY u.full_name,u.id`,
        [org],
    );
    const rows: ResourceRow[] = m.map((r) => ({
        id: r.id,
        fullName: r.fullName,
        dailyCapacity: Number(r.dailyCapacity),
        capacityRevision: Number(r.revision),
        capacity: dates.map((_, i) => (workday(first + i) ? Number(r.dailyCapacity) : 0)),
        allocated: Array(7).fill(0),
        estimated: Array(7).fill(0),
    }));
    const people = new Map(rows.map((r) => [r.id, r]));
    const [a] = await db.execute<RowDataPacket[]>(
        `SELECT a.id,a.workspace_id spaceId,a.user_id memberId,DATE_FORMAT(a.start_date,'%Y-%m-%d') startDate,
        DATE_FORMAT(a.end_date,'%Y-%m-%d') endDate,a.daily_minutes dailyMinutes,a.note,a.revision
        FROM resource_allocations a JOIN workspaces w ON w.id=a.workspace_id AND w.organization_id=a.organization_id AND w.deleted_at IS NULL
        JOIN workspace_members m ON m.workspace_id=w.id AND m.user_id=? AND m.deleted_at IS NULL
        WHERE a.organization_id=? AND a.start_date<=? AND a.end_date>=? ORDER BY a.start_date,a.id`,
        [actor, org, end, start],
    );
    const allocations: ResourceAllocation[] = [];
    for (const r of a) {
        const space = map.get(r.spaceId),
            person = people.get(r.memberId);
        if (!space || !person) continue;
        const active = space.memberIds.includes(r.memberId);
        if (!active && !space.canManage) continue;
        allocations.push({
            id: r.id,
            spaceId: r.spaceId,
            memberId: r.memberId,
            startDate: r.startDate,
            endDate: r.endDate,
            dailyMinutes: Number(r.dailyMinutes),
            note: r.note,
            revision: Number(r.revision),
            spaceName: space.name,
            fullName: person.fullName,
            active,
            canManage: space.canManage,
        });
        if (active)
            dates.forEach((d, i) => {
                if (workday(first + i) && d >= r.startDate && d <= r.endDate)
                    person.allocated[i] += Number(r.dailyMinutes);
            });
    }
    const [tickets] = await db.execute<RowDataPacket[]>(
        `SELECT t.workspace_id spaceId,t.estimate_minutes,
        DATE_FORMAT(t.start_date,'%Y-%m-%d') startDate,DATE_FORMAT(t.deadline,'%Y-%m-%d') endDate,
        (SELECT JSON_ARRAYAGG(a.user_id) FROM ticket_assignees a WHERE a.ticket_id=t.id AND a.deleted_at IS NULL) assignees
        FROM tickets t JOIN workspaces w ON w.id=t.workspace_id AND w.organization_id=? AND w.deleted_at IS NULL
        JOIN workspace_members m ON m.workspace_id=w.id AND m.user_id=? AND m.deleted_at IS NULL
        WHERE t.deleted_at IS NULL AND t.status NOT IN ('done','completed') AND t.estimate_minutes IS NOT NULL
        AND COALESCE(t.start_date,DATE(t.deadline))<=? AND COALESCE(DATE(t.deadline),t.start_date)>=?
        AND tm_can_view_ticket(t.id,?)=1 LIMIT 10001`,
        [org, actor, end, start, actor],
    );
    if (tickets.length > 10000)
        throw new HttpError(
            422,
            "Too many visible tickets in this week. Reduce the planning volume.",
        );
    let unassignedEstimated = 0;
    for (const t of tickets) {
        const space = map.get(t.spaceId);
        if (!space) continue;
        const assignees = [
            ...new Set<string>(
                (t.assignees ?? []).filter(
                    (id: string) => space.memberIds.includes(id) && people.has(id),
                ),
            ),
        ];
        dates.forEach((d, i) => {
            const effort = plannedMinutes(
                t.startDate,
                t.endDate,
                Number(t.estimate_minutes),
                assignees.length,
                d,
            );
            if (assignees.length)
                for (const id of assignees) people.get(id)!.estimated[i] += effort;
            else unassignedEstimated += effort;
        });
    }
    return {
        start,
        dates,
        canManage: isManager(role),
        spaces,
        rows,
        allocations,
        unassignedEstimated,
    };
}
