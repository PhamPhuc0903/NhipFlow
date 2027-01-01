import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { RowDataPacket } from "mysql2/promise";
import { HttpError, uuid } from "../../http";
import { object } from "../incidents/IncidentPolicy";
import { recordAudit } from "../production/AuditService";
import { actionOf, expectRevision, fieldsOf, reasonOf, versionOf, viewOf } from "./KnowledgePolicy";
import {
    articleRow,
    canEdit,
    detail,
    event,
    fields,
    list,
    requireEditor,
    requireManager,
    scope,
    values,
    versionRow,
} from "./KnowledgeService";

export const knowledgeRoutes = Router();
const base = "/spaces/:space";
const article = base + "/articles/:id";
const userId = (res: { locals: Record<string, unknown> }) => String(res.locals.userId);
const modeOf = (value: unknown) => {
    if (value === undefined || value === "published") return "published";
    if (value === "editorial") return "editorial";
    throw new HttpError(400, "Invalid article mode");
};
knowledgeRoutes.get(base, async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = userId(res),
        view = viewOf(req.query.view ?? "published"),
        page = Number(req.query.page ?? 1);
    if (!Number.isInteger(page) || page < 1 || page > 25) throw new HttpError(400, "Invalid page");
    if (
        req.query.reviewDue !== undefined &&
        req.query.reviewDue !== "true" &&
        req.query.reviewDue !== "false"
    )
        throw new HttpError(400, "Invalid review filter");
    res.json({
        data: await scope(space, user, false, (db, role) =>
            list(
                db,
                space,
                user,
                role,
                view,
                req.query.q,
                req.query.kind,
                page,
                req.query.reviewDue === "true",
            ),
        ),
    });
});
knowledgeRoutes.post(base + "/articles", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        user = userId(res),
        f = fieldsOf(object(req.body)),
        id = randomUUID();
    res.status(201).json({
        data: await scope(space, user, true, async (db, role) => {
            if (role === "viewer") throw new HttpError(403, "Space write permission required");
            const [[count]] = await db.execute<RowDataPacket[]>(
                "SELECT COUNT(*) n FROM knowledge_articles WHERE workspace_id=?",
                [space],
            );
            if (Number(count.n) >= 500) throw new HttpError(409, "Article limit reached");
            await db.execute(
                "INSERT INTO knowledge_articles(id,workspace_id,author_id,title,category,kind,summary,body,tags,review_date) VALUES (?,?,?,?,?,?,?,?,?,?)",
                [id, space, user, ...values(f)],
            );
            await event(db, id, user, "created");
            return detail(db, space, id, user, role, "editorial");
        }),
    });
});
knowledgeRoutes.get(article, async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "Article"),
        user = userId(res),
        mode = modeOf(req.query.mode);
    res.json({
        data: await scope(space, user, false, (db, role) =>
            detail(db, space, id, user, role, mode),
        ),
    });
});
knowledgeRoutes.patch(article, async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "Article"),
        user = userId(res),
        v = object(req.body),
        f = fieldsOf(v);
    res.json({
        data: await scope(space, user, true, async (db, role) => {
            const a = await articleRow(db, space, id);
            requireEditor(role, user, a);
            expectRevision(Number(a.revision), v.revision);
            if (a.state !== "draft")
                throw new HttpError(409, "Create or return to a draft before editing");
            await db.execute(
                "UPDATE knowledge_articles SET title=?,category=?,kind=?,summary=?,body=?,tags=?,review_date=?,revision=revision+1 WHERE id=?",
                [...values(f), id],
            );
            await event(db, id, user, "edited");
            return detail(db, space, id, user, role, "editorial");
        }),
    });
});
knowledgeRoutes.post(article + "/actions", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "Article"),
        user = userId(res),
        v = object(req.body),
        action = actionOf(v.action),
        reason = reasonOf(
            v.reason,
            action === "return" || action === "archive" || action === "restore_version",
        );
    res.json({
        data: await scope(space, user, true, async (db, role) => {
            const a = await articleRow(db, space, id);
            requireEditor(role, user, a);
            expectRevision(Number(a.revision), v.revision);
            const allowed: Record<typeof action, string[]> = {
                submit: ["draft"],
                withdraw: ["in_review"],
                return: ["in_review"],
                publish: ["in_review"],
                revise: ["published"],
                archive: ["draft", "in_review", "published"],
                restore: ["archived"],
                restore_version: ["draft"],
            };
            if (!allowed[action].includes(a.state))
                throw new HttpError(409, "Invalid editorial transition");
            if (["publish", "return", "archive", "restore"].includes(action)) requireManager(role);
            if (action === "submit" && (!a.body.trim() || !a.summary.trim()))
                throw new HttpError(400, "Write a summary and article body before submitting");
            if (action === "publish") {
                if (!a.body.trim() || !a.summary.trim())
                    throw new HttpError(400, "Article is incomplete");
                const next = Number(a.version_count) + 1;
                if (next > 100) throw new HttpError(409, "Published version limit reached");
                await db.execute(
                    "INSERT INTO knowledge_versions(article_id,version,title,category,kind,summary,body,tags,review_date,published_by) SELECT id,?,title,category,kind,summary,body,tags,review_date,? FROM knowledge_articles WHERE id=?",
                    [next, user, id],
                );
                await db.execute(
                    "UPDATE knowledge_articles SET state='published',current_version=?,version_count=?,revision=revision+1 WHERE id=?",
                    [next, next, id],
                );
                await recordAudit(db, space, user, "knowledge_published", null, {
                    articleId: id,
                    version: next,
                });
            } else if (action === "restore_version") {
                const old = await versionRow(db, id, versionOf(v.version));
                await db.execute(
                    "UPDATE knowledge_articles SET title=?,category=?,kind=?,summary=?,body=?,tags=?,review_date=?,revision=revision+1 WHERE id=?",
                    [...values(fields(old)), id],
                );
            } else if (action === "archive") {
                await db.execute(
                    "UPDATE knowledge_articles SET state='archived',current_version=NULL,revision=revision+1 WHERE id=?",
                    [id],
                );
                await recordAudit(db, space, user, "knowledge_archived", null, { articleId: id });
            } else {
                const state = action === "submit" ? "in_review" : "draft";
                await db.execute(
                    "UPDATE knowledge_articles SET state=?,revision=revision+1 WHERE id=?",
                    [state, id],
                );
            }
            await event(db, id, user, action, reason);
            return detail(db, space, id, user, role, "editorial");
        }),
    });
});
knowledgeRoutes.get(article + "/versions/:version", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "Article"),
        user = userId(res),
        version = versionOf(req.params.version);
    res.json({
        data: await scope(space, user, false, async (db, role) => {
            const a = await articleRow(db, space, id);
            if (!canEdit(role, user, a)) throw new HttpError(404, "Article not found");
            const r = await versionRow(db, id, version);
            return {
                ...fields(r),
                version,
                publishedAt: r.publishedAt,
                publishedBy: r.publishedBy,
            };
        }),
    });
});
knowledgeRoutes.put(article + "/bookmark", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "Article"),
        user = userId(res),
        v = object(req.body);
    if (typeof v.saved !== "boolean") throw new HttpError(400, "Invalid bookmark value");
    res.json({
        data: await scope(space, user, true, async (db, role) => {
            await detail(db, space, id, user, role, "published");
            if (v.saved)
                await db.execute(
                    "INSERT IGNORE INTO knowledge_bookmarks(article_id,user_id) VALUES (?,?)",
                    [id, user],
                );
            else
                await db.execute(
                    "DELETE FROM knowledge_bookmarks WHERE article_id=? AND user_id=?",
                    [id, user],
                );
            return detail(db, space, id, user, role, "published");
        }),
    });
});
knowledgeRoutes.put(article + "/feedback", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "Article"),
        user = userId(res),
        v = object(req.body),
        version = versionOf(v.version);
    const helpful = v.helpful;
    if (helpful !== null && typeof helpful !== "boolean")
        throw new HttpError(400, "Invalid feedback");
    res.json({
        data: await scope(space, user, true, async (db, role) => {
            const current = await detail(db, space, id, user, role, "published");
            if (current.version !== version)
                throw new HttpError(409, "A new version is published. Reload before rating.");
            if (helpful === null)
                await db.execute(
                    "DELETE FROM knowledge_feedback WHERE article_id=? AND version=? AND user_id=?",
                    [id, version, user],
                );
            else
                await db.execute(
                    "INSERT INTO knowledge_feedback(article_id,version,user_id,helpful) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE helpful=?",
                    [id, version, user, helpful, helpful],
                );
            return detail(db, space, id, user, role, "published");
        }),
    });
});
knowledgeRoutes.post(article + "/portal-draft", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "Article"),
        user = userId(res),
        v = object(req.body),
        version = versionOf(v.version);
    if (v.confirm !== true)
        throw new HttpError(
            400,
            "Explicit confirmation required to create a customer portal draft",
        );
    res.json({
        data: await scope(space, user, true, async (db, role) => {
            requireManager(role);
            const p = await detail(db, space, id, user, role, "published");
            if (p.version !== version) throw new HttpError(409, "Article version changed. Reload.");
            if (p.portalDraftId) return { portalArticleId: p.portalDraftId };
            const [[count]] = await db.execute<RowDataPacket[]>(
                "SELECT COUNT(*) n FROM portal_articles WHERE workspace_id=?",
                [space],
            );
            if (Number(count.n) >= 100)
                throw new HttpError(409, "Customer portal article limit reached");
            const portalId = randomUUID();
            // This is a deliberate one-time copy, never customer publication or sync.
            await db.execute(
                "INSERT INTO portal_articles(id,workspace_id,title,category,body,published) VALUES (?,?,?,?,?,FALSE)",
                [portalId, space, p.title, p.category, p.body],
            );
            await db.execute(
                "INSERT INTO knowledge_portal_exports(article_id,version,portal_article_id) VALUES (?,?,?)",
                [id, version, portalId],
            );
            await recordAudit(db, space, user, "portal_article_created", null, {
                articleId: portalId,
                published: 0,
            });
            await event(db, id, user, "portal_draft_created", "Published version " + version);
            return { portalArticleId: portalId };
        }),
    });
});
