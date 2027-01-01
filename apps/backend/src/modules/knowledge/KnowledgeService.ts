import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type {
    KnowledgeDetail,
    KnowledgeEvent,
    KnowledgeFields,
    KnowledgeList,
    KnowledgeSummary,
    KnowledgeVersion,
    KnowledgeView,
} from "@ticket-management/shared";
import { HttpError } from "../../http";
import { isManager, requireRole } from "../integrations/IntegrationAccess";
import { inTransaction } from "../tickets/TicketService";
import { limitAccount } from "../auth/AuthSecurity";
import { kindOf, searchPattern } from "./KnowledgePolicy";

export async function scope<T>(
    space: string,
    user: string,
    write: boolean,
    fn: (db: PoolConnection, role: string) => Promise<T>,
) {
    if (write) limitAccount("knowledge-write", user, 120);
    return inTransaction(async (db) => {
        const [[w]] = await db.execute<RowDataPacket[]>(
            "SELECT id FROM workspaces WHERE id=? AND deleted_at IS NULL " +
                (write ? "FOR UPDATE" : "FOR SHARE"),
            [space],
        );
        if (!w) throw new HttpError(404, "Space not found");
        return fn(db, await requireRole(db, space, user, false, true));
    }, true);
}
export function canEdit(role: string, user: string, article: RowDataPacket) {
    return isManager(role) || (role !== "viewer" && article.author_id === user);
}
export function requireEditor(role: string, user: string, article: RowDataPacket) {
    if (!canEdit(role, user, article))
        throw new HttpError(403, "Article author or Space admin required");
}
export function requireManager(role: string) {
    if (!isManager(role)) throw new HttpError(403, "Space admin permission required");
}
export async function articleRow(db: PoolConnection, space: string, id: string) {
    const [[row]] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM knowledge_articles WHERE workspace_id=? AND id=?",
        [space, id],
    );
    if (!row) throw new HttpError(404, "Article not found");
    return row;
}
export async function event(
    db: PoolConnection,
    id: string,
    user: string,
    action: string,
    reason = "",
) {
    await db.execute(
        "INSERT INTO knowledge_events(article_id,actor_id,action,reason) VALUES (?,?,?,?)",
        [id, user, action, reason],
    );
}
function fieldSelect(alias: string) {
    return (
        alias +
        ".title," +
        alias +
        ".category," +
        alias +
        ".kind," +
        alias +
        ".summary," +
        alias +
        ".body," +
        alias +
        ".tags,DATE_FORMAT(" +
        alias +
        ".review_date,'%Y-%m-%d') reviewDate,(" +
        alias +
        ".review_date IS NOT NULL AND " +
        alias +
        ".review_date<=CURRENT_DATE()) reviewDue"
    );
}
export function fields(r: RowDataPacket): KnowledgeFields {
    return {
        title: r.title,
        category: r.category,
        kind: r.kind,
        summary: r.summary,
        body: r.body,
        tags: typeof r.tags === "string" ? JSON.parse(r.tags) : r.tags,
        reviewDate: r.reviewDate ?? null,
    };
}
export function values(f: KnowledgeFields) {
    return [f.title, f.category, f.kind, f.summary, f.body, JSON.stringify(f.tags), f.reviewDate];
}
function summary(r: RowDataPacket, role: string, user: string): KnowledgeSummary {
    const { title, category, kind, summary, tags, reviewDate } = fields(r);
    return {
        id: r.id,
        title,
        category,
        kind,
        summary,
        tags,
        reviewDate,
        state: r.state,
        authorName: r.authorName,
        updatedAt: r.updatedAt,
        version: r.version == null ? null : Number(r.version),
        canEdit: canEdit(role, user, r),
        bookmarked: Boolean(r.bookmarked),
        reviewDue: Boolean(r.reviewDue),
    };
}
function from(published: boolean) {
    return (
        " FROM knowledge_articles a " +
        (published
            ? "JOIN knowledge_versions v ON v.article_id=a.id AND v.version=a.current_version "
            : "") +
        "LEFT JOIN users u ON u.id=a.author_id AND u.deleted_at IS NULL LEFT JOIN knowledge_bookmarks b ON b.article_id=a.id AND b.user_id=?"
    );
}
function select(published: boolean, includeBody = true) {
    return (
        "SELECT a.id,a.author_id,u.full_name authorName," +
        (published ? "'published'" : "a.state") +
        " state,a.current_version version," +
        "DATE_FORMAT(" +
        (published ? "v.published_at" : "a.updated_at") +
        ",'%Y-%m-%dT%H:%i:%s') updatedAt,b.user_id IS NOT NULL bookmarked," +
        (includeBody
            ? fieldSelect(published ? "v" : "a")
            : fieldSelect(published ? "v" : "a").replace(/,[av]\.body,/, ",")) +
        (published ? "" : ",a.revision")
    );
}
export async function list(
    db: PoolConnection,
    space: string,
    user: string,
    role: string,
    view: KnowledgeView,
    query: unknown,
    kind: unknown,
    page: number,
    reviewDue: boolean,
): Promise<KnowledgeList> {
    const published = view === "published" || view === "saved",
        alias = published ? "v" : "a";
    if (!published && role === "viewer") throw new HttpError(403, "Editorial access required");
    const where = ["a.workspace_id=?"];
    const params: (string | number)[] = [user, space];
    if (published) {
        where.push("a.state<>'archived'");
        if (view === "saved") where.push("b.user_id IS NOT NULL");
    } else {
        where.push(view === "archived" ? "a.state='archived'" : "a.state<>'archived'");
        if (!isManager(role)) {
            where.push("a.author_id=?");
            params.push(user);
        }
    }
    const pattern = searchPattern(query);
    if (pattern !== "%%") {
        where.push(
            "(" +
                ["title", "summary", "body", "category", "tags"]
                    .map((c) => alias + "." + c + " LIKE ? ESCAPE '!'")
                    .join(" OR ") +
                ")",
        );
        params.push(...Array(5).fill(pattern));
    }
    if (kind !== undefined && kind !== "all") {
        where.push(alias + ".kind=?");
        params.push(kindOf(kind));
    }
    if (reviewDue) where.push(alias + ".review_date<=CURRENT_DATE()");
    const tail = from(published) + " WHERE " + where.join(" AND ");
    const [[count]] = await db.execute<RowDataPacket[]>("SELECT COUNT(*) n" + tail, params);
    const [rows] = await db.execute<RowDataPacket[]>(
        select(published, false) +
            tail +
            " ORDER BY " +
            (published ? "v.published_at" : "a.updated_at") +
            " DESC,a.id LIMIT 20 OFFSET ?",
        [...params, (page - 1) * 20],
    );
    return {
        items: rows.map((r) => summary(r, role, user)),
        total: Number(count.n),
        page,
        canCreate: role !== "viewer",
        canManage: isManager(role),
    };
}
export async function versionRow(db: PoolConnection, id: string, version: number) {
    const [[r]] = await db.execute<RowDataPacket[]>(
        "SELECT " +
            fieldSelect("v") +
            ",v.version,DATE_FORMAT(v.published_at,'%Y-%m-%dT%H:%i:%s') publishedAt,u.full_name publishedBy FROM knowledge_versions v LEFT JOIN users u ON u.id=v.published_by AND u.deleted_at IS NULL WHERE v.article_id=? AND v.version=?",
        [id, version],
    );
    if (!r) throw new HttpError(404, "Published version not found");
    return r;
}
export async function detail(
    db: PoolConnection,
    space: string,
    id: string,
    user: string,
    role: string,
    mode: "published" | "editorial",
): Promise<KnowledgeDetail> {
    const published = mode === "published";
    const [[r]] = await db.execute<RowDataPacket[]>(
        select(published) +
            from(published) +
            " WHERE a.workspace_id=? AND a.id=?" +
            (published ? " AND a.state<>'archived'" : ""),
        [user, space, id],
    );
    if (!r || (!published && !canEdit(role, user, r)))
        throw new HttpError(404, "Article not found");
    let versions: KnowledgeVersion[] = [],
        events: KnowledgeEvent[] = [],
        helpful = 0,
        notHelpful = 0,
        vote: boolean | null = null,
        portalDraftId: string | null = null;
    if (!published) {
        const [vs] = await db.execute<RowDataPacket[]>(
            "SELECT v.version,v.title,u.full_name publishedBy,DATE_FORMAT(v.published_at,'%Y-%m-%dT%H:%i:%s') publishedAt FROM knowledge_versions v LEFT JOIN users u ON u.id=v.published_by AND u.deleted_at IS NULL WHERE v.article_id=? ORDER BY v.version DESC",
            [id],
        );
        versions = vs.map((v) => ({
            version: Number(v.version),
            title: v.title,
            publishedAt: v.publishedAt,
            publishedBy: v.publishedBy,
        }));
        const [es] = await db.execute<RowDataPacket[]>(
            "SELECT CAST(e.id AS CHAR) id,e.action,e.reason,u.full_name actorName,DATE_FORMAT(e.created_at,'%Y-%m-%dT%H:%i:%s') createdAt FROM knowledge_events e LEFT JOIN users u ON u.id=e.actor_id AND u.deleted_at IS NULL WHERE e.article_id=? ORDER BY e.id DESC LIMIT 50",
            [id],
        );
        events = es.map((e) => ({
            id: e.id,
            action: e.action,
            reason: e.reason,
            actorName: e.actorName,
            createdAt: e.createdAt,
        }));
    }
    if (r.version != null) {
        const [[f]] = await db.execute<RowDataPacket[]>(
            "SELECT COALESCE(SUM(helpful=TRUE),0) helpful,COALESCE(SUM(helpful=FALSE),0) notHelpful,MAX(IF(user_id=?,helpful,NULL)) vote FROM knowledge_feedback WHERE article_id=? AND version=?",
            [user, id, r.version],
        );
        helpful = Number(f.helpful);
        notHelpful = Number(f.notHelpful);
        vote = f.vote == null ? null : Boolean(f.vote);
        if (isManager(role)) {
            const [[p]] = await db.execute<RowDataPacket[]>(
                "SELECT portal_article_id FROM knowledge_portal_exports WHERE article_id=? AND version=?",
                [id, r.version],
            );
            portalDraftId = p?.portal_article_id ?? null;
        }
    }
    return {
        ...summary(r, role, user),
        body: r.body,
        mode,
        revision: published ? null : Number(r.revision),
        canManage: isManager(role),
        versions,
        events,
        helpful,
        notHelpful,
        vote,
        portalDraftId,
    };
}
