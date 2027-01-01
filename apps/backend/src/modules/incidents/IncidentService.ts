import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type { CaseDetail, CaseEvent, CaseSummary } from "@ticket-management/shared";
import { HttpError } from "../../http";
import { activeRole, isManager, requireRole } from "../integrations/IntegrationAccess";
import { lockWorkspace } from "../spaceWorkflows/SpaceWorkflowService";
import { inTransaction } from "../tickets/TicketService";

export function canWrite(role: string, owner: string | null, user: string) {
    return isManager(role) || (role === "member" && owner === user);
}
export async function scope<T>(
    space: string,
    user: string,
    action: (db: PoolConnection, role: string) => Promise<T>,
) {
    return inTransaction(async (db) => {
        await lockWorkspace(db, space);
        const role = await requireRole(db, space, user, false, true);
        return action(db, role);
    }, true);
}
export async function requireWriter(
    db: PoolConnection,
    space: string,
    user: string,
    role: string,
    id: string,
) {
    const [[row]] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM incident_cases WHERE workspace_id=? AND id=? FOR UPDATE",
        [space, id],
    );
    if (!row) throw new HttpError(404, "Record not found");
    if (!canWrite(role, row.owner_id, user))
        throw new HttpError(403, "Only the record owner or a Space admin can change it");
    return row;
}
export async function activeOwner(db: PoolConnection, space: string, id: string) {
    const role = await activeRole(db, space, id, true);
    if (!role || role === "viewer")
        throw new HttpError(400, "Choose an active Space member with write access");
}
export const selectCases = `SELECT c.*,u.full_name owner_name,p.id problem_id,p.title problem_title,
    DATE_FORMAT(c.created_at,'%Y-%m-%dT%H:%i:%s') created_iso,
    DATE_FORMAT(c.updated_at,'%Y-%m-%dT%H:%i:%s') updated_iso,
    DATE_FORMAT(c.resolved_at,'%Y-%m-%dT%H:%i:%s') resolved_iso,
    DATE_FORMAT(c.published_at,'%Y-%m-%dT%H:%i:%s') published_iso
    FROM incident_cases c LEFT JOIN users u ON u.id=c.owner_id
    LEFT JOIN incident_problem_links l ON l.incident_id=c.id
    LEFT JOIN incident_cases p ON p.id=l.problem_id AND p.workspace_id=c.workspace_id AND p.kind='problem'`;
export function summary(r: RowDataPacket): CaseSummary {
    return {
        id: r.id,
        kind: r.kind,
        title: r.title,
        severity: r.severity,
        status: r.status,
        ownerId: r.owner_id,
        ownerName: r.owner_name,
        createdAt: r.created_iso,
        updatedAt: r.updated_iso,
        resolvedAt: r.resolved_iso,
        revision: Number(r.revision),
        problem: r.problem_id ? { id: r.problem_id, title: r.problem_title } : null,
    };
}
export async function addEvent(
    db: PoolConnection,
    id: string,
    user: string,
    kind: CaseEvent["kind"],
    body: string,
) {
    await db.execute(
        "INSERT INTO incident_case_events(case_id,actor_id,kind,body) VALUES (?,?,?,?)",
        [id, user, kind, body],
    );
}
export async function events(db: PoolConnection, id: string, page: number) {
    const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT CAST(e.id AS CHAR) id,e.kind,e.body,u.full_name actorName,
        DATE_FORMAT(e.created_at,'%Y-%m-%dT%H:%i:%s') createdAt
        FROM incident_case_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.case_id=? ORDER BY e.id DESC LIMIT 51 OFFSET ?`,
        [id, (page - 1) * 50],
    );
    return { items: rows.slice(0, 50), hasMore: rows.length > 50 };
}
export async function detail(
    db: PoolConnection,
    space: string,
    user: string,
    role: string,
    id: string,
): Promise<CaseDetail> {
    const [[r]] = await db.execute<RowDataPacket[]>(
        selectCases + " WHERE c.workspace_id=? AND c.id=?",
        [space, id],
    );
    if (!r) throw new HttpError(404, "Record not found");
    const [tickets] = await db.execute<RowDataPacket[]>(
        `SELECT t.id,t.title,t.status,l.relation FROM incident_case_tickets l
        JOIN tickets t ON t.id=l.ticket_id AND t.deleted_at IS NULL AND t.workspace_id=?
        WHERE l.case_id=? AND tm_can_view_ticket(t.id,?)=1 ORDER BY l.relation,t.title,t.id`,
        [space, id, user],
    );
    const [related] =
        r.kind === "problem"
            ? await db.execute<RowDataPacket[]>(
                  selectCases +
                      " WHERE c.workspace_id=? AND c.kind='incident' AND l.problem_id=? ORDER BY c.updated_at DESC,c.id LIMIT 101",
                  [space, id],
              )
            : [[]];
    const history = await events(db, id, 1);
    return {
        ...summary(r),
        summary: r.summary,
        rootCause: r.root_cause,
        workaround: r.workaround,
        canWrite: canWrite(role, r.owner_id, user),
        postmortem: r.postmortem,
        publishedAt: r.published_iso,
        tickets: tickets.map((t) => ({
            id: t.id,
            title: t.title,
            status: t.status,
            relation: t.relation,
        })),
        relatedIncidents: related.slice(0, 100).map(summary),
        relatedIncidentsMore: related.length > 100,
        events: history.items.map((e) => ({
            id: e.id,
            kind: e.kind,
            body: e.body,
            actorName: e.actorName,
            createdAt: e.createdAt,
        })),
        eventsMore: history.hasMore,
    };
}
export async function visibleTicket(db: PoolConnection, space: string, user: string, id: string) {
    const [[row]] = await db.execute<RowDataPacket[]>(
        "SELECT id FROM tickets WHERE id=? AND workspace_id=? AND deleted_at IS NULL AND tm_can_view_ticket(id,?)=1 FOR SHARE",
        [id, space, user],
    );
    if (!row) throw new HttpError(404, "Ticket not found");
}
