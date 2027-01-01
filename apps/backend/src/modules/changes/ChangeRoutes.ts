import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { CHANGE_STATES, RELEASE_STATES } from "@ticket-management/shared";
import { HttpError, uuid } from "../../http";
import { limitAccount } from "../auth/AuthSecurity";
import { requireRole, isManager } from "../integrations/IntegrationAccess";
import { lockWorkspace } from "../spaceWorkflows/SpaceWorkflowService";
import { inTransaction } from "../tickets/TicketService";
import { activeOwner, canWrite } from "../incidents/IncidentService";
import { object, text, choice, assertRevision } from "../incidents/IncidentPolicy";
import { recordAudit } from "../production/AuditService";
import {
    changeFields,
    releaseFields,
    changeActions,
    changeEditable,
    releaseActions,
    readyChange,
    epoch,
} from "./ChangePolicy";
import {
    tables,
    links,
    select,
    record,
    attached,
    event,
    history,
    targetVisible,
    checkWindow,
    changeDetail,
    releaseDetail,
    releaseChanges,
    verifyRelease,
    changeSummary,
    releaseSummary,
    type RecordKind,
} from "./ChangeService";

export const changeRoutes = Router();
const base = "/spaces/:space";
const actor = (res: { locals: Record<string, unknown> }) => String(res.locals.userId);
const pageOf = (v: unknown) => {
    const p = Number(v ?? 1);
    if (!Number.isInteger(p) || p < 1 || p > 100000) throw new HttpError(400, "Invalid page");
    return p;
};
async function scope<T>(
    space: string,
    user: string,
    write: boolean,
    action: (db: PoolConnection, role: string) => Promise<T>,
) {
    if (write) limitAccount("change-release-write", user, 120);
    return inTransaction(async (db) => {
        await lockWorkspace(db, space, write);
        const role = await requireRole(db, space, user, false, true);
        return action(db, role);
    }, true);
}
function ownerPermission(role: string, user: string, owner: string) {
    if (!canWrite(role, owner, user))
        throw new HttpError(403, "Choose yourself or ask a Space admin");
}
async function repoCheck(db: PoolConnection, space: string, repo: string | null) {
    if (!repo) return;
    const [[r]] = await db.execute<RowDataPacket[]>(
        "SELECT id FROM github_integrations WHERE workspace_id=? AND repo=? AND enabled=1 AND app_access_revoked=0",
        [space, repo],
    );
    if (!r) throw new HttpError(400, "Choose an enabled GitHub repository connected to this Space");
}
async function updateAudit(
    db: PoolConnection,
    kind: RecordKind,
    space: string,
    user: string,
    id: string,
    status?: string,
) {
    await recordAudit(
        db,
        space,
        user,
        kind === "change"
            ? status
                ? "change_record_status"
                : "change_record_updated"
            : status
              ? "release_record_status"
              : "release_record_updated",
        null,
        { id, ...(status ? { status } : {}) },
    );
}
for (const kind of ["change", "release"] as const) {
    const path = base + "/" + kind + "s";
    changeRoutes.get(path, async (req, res) => {
        const space = uuid(req.params.space, "Space"),
            user = actor(res),
            page = pageOf(req.query.page),
            q = text(req.query.q ?? "", "Search", 120, false);
        const status =
            req.query.status && req.query.status !== "all"
                ? choice(
                      req.query.status,
                      kind === "change" ? CHANGE_STATES : RELEASE_STATES,
                      "status",
                  )
                : null;
        const type =
            kind === "change" && req.query.relatedType
                ? choice(req.query.relatedType, ["inventory", "ticket", "case"], "related type")
                : null;
        const target = type ? uuid(req.query.relatedId, "Related record") : null;
        const from =
            kind === "change" && req.query.from ? epoch(Number(req.query.from), "from") : null;
        const to = kind === "change" && req.query.to ? epoch(Number(req.query.to), "to") : null;
        if (
            (from === null) !== (to === null) ||
            (from !== null && to !== null && (to <= from || to - from > 370 * 86400000))
        )
            throw new HttpError(400, "Invalid calendar interval");
        res.json({
            data: await scope(space, user, false, async (db, role) => {
                if (type && target) await targetVisible(db, space, user, type, target);
                const args: (string | number)[] = [space];
                let where = " WHERE r.workspace_id=?";
                if (q) {
                    where +=
                        " AND (LOCATE(?,r.title)>0" +
                        (kind === "release" ? " OR LOCATE(?,r.version)>0" : "") +
                        ")";
                    args.push(q);
                    if (kind === "release") args.push(q);
                }
                if (status) {
                    where += " AND r.status=?";
                    args.push(status);
                }
                if (type && target) {
                    const [table, column] = links[type];
                    where +=
                        " AND EXISTS(SELECT 1 FROM " +
                        table +
                        " l WHERE l.change_id=r.id AND l." +
                        column +
                        "=?)";
                    args.push(target);
                }
                if (from !== null && to !== null) {
                    where += " AND r.start_ms<? AND r.end_ms>?";
                    args.push(to, from);
                }
                const [[count]] = await db.execute<RowDataPacket[]>(
                    "SELECT COUNT(*) n FROM " + tables[kind] + " r" + where,
                    args,
                );
                const [rows] = await db.execute<RowDataPacket[]>(
                    select(kind) +
                        where +
                        (from !== null
                            ? " ORDER BY r.start_ms,r.id"
                            : " ORDER BY r.updated_at DESC,r.id") +
                        " LIMIT 25 OFFSET ?",
                    [...args, (page - 1) * 25],
                );
                const metrics =
                    kind === "change"
                        ? "SUM(status='review') review,SUM(status='scheduled') scheduled,SUM(status='implementing') implementing,SUM(risk IN ('high','critical') AND status NOT IN ('completed','rolled_back','cancelled')) highRisk"
                        : "SUM(status='draft') draft,SUM(status='staged') staged,SUM(status='deployed') deployed,SUM(status='failed') failed";
                const [[stats]] = await db.execute<RowDataPacket[]>(
                    "SELECT " + metrics + " FROM " + tables[kind] + " WHERE workspace_id=?",
                    [space],
                );
                return {
                    items: kind === "change" ? rows.map(changeSummary) : rows.map(releaseSummary),
                    total: Number(count.n),
                    canCreate: role !== "viewer",
                    metrics: Object.fromEntries(
                        Object.entries(stats).map(([k, v]) => [k, Number(v ?? 0)]),
                    ),
                };
            }),
        });
    });
    changeRoutes.get(path + "/:id", async (req, res) => {
        const space = uuid(req.params.space, "Space"),
            id = uuid(req.params.id, "Record"),
            user = actor(res);
        res.json({
            data: await scope(space, user, false, async (db, role) =>
                kind === "change"
                    ? changeDetail(db, space, id, user, role)
                    : releaseDetail(db, space, id, user, role),
            ),
        });
    });
    changeRoutes.get(path + "/:id/events", async (req, res) => {
        const space = uuid(req.params.space, "Space"),
            id = uuid(req.params.id, "Record"),
            user = actor(res);
        res.json({
            data: await scope(space, user, false, async (db) => {
                await record(db, kind, space, id);
                return history(db, kind, id, pageOf(req.query.page));
            }),
        });
    });
    changeRoutes.post(path, async (req, res) => {
        const space = uuid(req.params.space, "Space"),
            user = actor(res),
            v = object(req.body),
            id = randomUUID();
        res.status(201).json({
            data: await scope(space, user, true, async (db, role) => {
                const [[count]] = await db.execute<RowDataPacket[]>(
                    "SELECT COUNT(*) n FROM " + tables[kind] + " WHERE workspace_id=?",
                    [space],
                );
                if (Number(count.n) >= 5000) throw new HttpError(409, "Record limit reached");
                if (kind === "change") {
                    const f = changeFields(v);
                    ownerPermission(role, user, f.ownerId);
                    await activeOwner(db, space, f.ownerId);
                    await db.execute(
                        "INSERT INTO change_records(id,workspace_id,title,description,type,risk,creator_id,owner_id,implementation,validation_plan,rollback_plan,start_ms,end_ms) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                        [
                            id,
                            space,
                            f.title,
                            f.description,
                            f.type,
                            f.risk,
                            user,
                            f.ownerId,
                            f.implementation,
                            f.validation,
                            f.rollback,
                            f.startMs,
                            f.endMs,
                        ],
                    );
                } else {
                    const f = releaseFields(v);
                    ownerPermission(role, user, f.ownerId);
                    await activeOwner(db, space, f.ownerId);
                    await repoCheck(db, space, f.repository);
                    const [[dupe]] = await db.execute<RowDataPacket[]>(
                        "SELECT id FROM release_records WHERE workspace_id=? AND version=?",
                        [space, f.version],
                    );
                    if (dupe) throw new HttpError(409, "Release version already exists");
                    await db.execute(
                        "INSERT INTO release_records(id,workspace_id,version,title,notes,owner_id,repository,commit_sha,planned_ms) VALUES (?,?,?,?,?,?,?,?,?)",
                        [
                            id,
                            space,
                            f.version,
                            f.title,
                            f.notes,
                            f.ownerId,
                            f.repository,
                            f.commit,
                            f.plannedMs,
                        ],
                    );
                }
                await event(db, kind, id, user, "created", "Draft created");
                await updateAudit(db, kind, space, user, id);
                return kind === "change"
                    ? changeDetail(db, space, id, user, role)
                    : releaseDetail(db, space, id, user, role);
            }),
        });
    });
    changeRoutes.patch(path + "/:id", async (req, res) => {
        const space = uuid(req.params.space, "Space"),
            id = uuid(req.params.id, "Record"),
            user = actor(res),
            v = object(req.body);
        res.json({
            data: await scope(space, user, true, async (db, role) => {
                const r = await record(db, kind, space, id);
                ownerPermission(role, user, r.owner_id);
                assertRevision(Number(r.revision), v.revision);
                if (r.status !== "draft" || (kind === "change" && (await attached(db, id))))
                    throw new HttpError(409, "Only an editable draft can be changed");
                if (kind === "change") {
                    const f = changeFields(v);
                    ownerPermission(role, user, f.ownerId);
                    await activeOwner(db, space, f.ownerId);
                    await db.execute(
                        "UPDATE change_records SET title=?,description=?,type=?,risk=?,owner_id=?,implementation=?,validation_plan=?,rollback_plan=?,start_ms=?,end_ms=?,revision=revision+1 WHERE id=?",
                        [
                            f.title,
                            f.description,
                            f.type,
                            f.risk,
                            f.ownerId,
                            f.implementation,
                            f.validation,
                            f.rollback,
                            f.startMs,
                            f.endMs,
                            id,
                        ],
                    );
                } else {
                    const f = releaseFields(v);
                    ownerPermission(role, user, f.ownerId);
                    await activeOwner(db, space, f.ownerId);
                    await repoCheck(db, space, f.repository);
                    const [[dupe]] = await db.execute<RowDataPacket[]>(
                        "SELECT id FROM release_records WHERE workspace_id=? AND version=? AND id<>?",
                        [space, f.version, id],
                    );
                    if (dupe) throw new HttpError(409, "Release version already exists");
                    await db.execute(
                        "UPDATE release_records SET version=?,title=?,notes=?,owner_id=?,repository=?,commit_sha=?,planned_ms=?,revision=revision+1 WHERE id=?",
                        [
                            f.version,
                            f.title,
                            f.notes,
                            f.ownerId,
                            f.repository,
                            f.commit,
                            f.plannedMs,
                            id,
                        ],
                    );
                }
                await event(db, kind, id, user, "updated", "Draft updated");
                await updateAudit(db, kind, space, user, id);
                return kind === "change"
                    ? changeDetail(db, space, id, user, role)
                    : releaseDetail(db, space, id, user, role);
            }),
        });
    });
    changeRoutes.post(path + "/:id/status", async (req, res) => {
        const space = uuid(req.params.space, "Space"),
            id = uuid(req.params.id, "Record"),
            user = actor(res),
            v = object(req.body),
            note = text(v.note, "Reason", 2000);
        res.json({
            data: await scope(space, user, true, async (db, role) => {
                const r = await record(db, kind, space, id);
                assertRevision(Number(r.revision), v.revision);
                if (kind === "change") {
                    const status = choice(v.status, CHANGE_STATES, "status");
                    if (!changeActions(r, user, role, await attached(db, id)).includes(status))
                        throw new HttpError(409, "Transition unavailable for this state or role");
                    if (
                        status === "review" ||
                        status === "scheduled" ||
                        status === "implementing"
                    ) {
                        readyChange(r);
                        await activeOwner(db, space, r.owner_id);
                    }
                    if (status === "scheduled" || status === "implementing")
                        await checkWindow(db, r);
                    if (status === "approved" || status === "rejected")
                        await db.execute(
                            "UPDATE change_records SET reviewer_id=?,decision_note=? WHERE id=?",
                            [user, note, id],
                        );
                    if (status === "draft")
                        await db.execute(
                            "UPDATE change_records SET reviewer_id=NULL,decision_note=NULL WHERE id=?",
                            [id],
                        );
                    await db.execute(
                        "UPDATE change_records SET status=?,revision=revision+1 WHERE id=?",
                        [status, id],
                    );
                } else {
                    const status = choice(v.status, RELEASE_STATES, "status");
                    if (!releaseActions(r, user, role).includes(status))
                        throw new HttpError(409, "Transition unavailable for this state or role");
                    if (status === "ready") await verifyRelease(db, r);
                    if (status === "cancelled")
                        await db.execute(
                            "UPDATE change_records c JOIN release_change_links l ON l.change_id=c.id SET c.revision=c.revision+1 WHERE l.release_id=?",
                            [id],
                        );
                    await db.execute(
                        "UPDATE release_records SET status=?,revision=revision+1 WHERE id=?",
                        [status, id],
                    );
                }
                await event(db, kind, id, user, String(v.status), note);
                await updateAudit(db, kind, space, user, id, String(v.status));
                return kind === "change"
                    ? changeDetail(db, space, id, user, role)
                    : releaseDetail(db, space, id, user, role);
            }),
        });
    });
}
changeRoutes.post(base + "/changes/:id/links", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "Change"),
        user = actor(res),
        v = object(req.body),
        type = choice(v.type, ["inventory", "ticket", "case"], "link type"),
        target = uuid(v.target, "Target"),
        action = choice(v.action, ["add", "remove"], "action");
    res.json({
        data: await scope(space, user, true, async (db, role) => {
            const r = await record(db, "change", space, id);
            assertRevision(Number(r.revision), v.revision);
            if (!changeEditable(r, user, role, await attached(db, id)))
                throw new HttpError(409, "Only editable drafts can change links");
            await targetVisible(db, space, user, type, target, action === "add");
            const [table, column] = links[type];
            const [[existing]] = await db.execute<RowDataPacket[]>(
                "SELECT 1 FROM " + table + " WHERE change_id=? AND " + column + "=?",
                [id, target],
            );
            if ((action === "add" && existing) || (action === "remove" && !existing))
                throw new HttpError(409, "Link already in requested state");
            if (action === "add") {
                const [[count]] = await db.execute<RowDataPacket[]>(
                    "SELECT COUNT(*) n FROM " + table + " WHERE change_id=?",
                    [id],
                );
                if (Number(count.n) >= 100) throw new HttpError(409, "Link limit reached");
                await db.execute(
                    "INSERT INTO " + table + "(change_id," + column + ") VALUES (?,?)",
                    [id, target],
                );
            } else
                await db.execute(
                    "DELETE FROM " + table + " WHERE change_id=? AND " + column + "=?",
                    [id, target],
                );
            await db.execute("UPDATE change_records SET revision=revision+1 WHERE id=?", [id]);
            // Never disclose link targets, including private tickets, in shared history.
            await updateAudit(db, "change", space, user, id);
            return changeDetail(db, space, id, user, role);
        }),
    });
});
changeRoutes.post(base + "/releases/:id/changes", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "Release"),
        user = actor(res),
        v = object(req.body),
        target = uuid(v.target, "Change"),
        action = choice(v.action, ["add", "remove"], "action");
    res.json({
        data: await scope(space, user, true, async (db, role) => {
            const r = await record(db, "release", space, id);
            ownerPermission(role, user, r.owner_id);
            assertRevision(Number(r.revision), v.revision);
            if (r.status !== "draft") throw new HttpError(409, "Release composition is frozen");
            const c = await record(db, "change", space, target);
            const [[existing]] = await db.execute<RowDataPacket[]>(
                "SELECT 1 FROM release_change_links WHERE release_id=? AND change_id=?",
                [id, target],
            );
            if (action === "add") {
                if (!isManager(role) && c.owner_id !== user)
                    throw new HttpError(403, "Only a change owner or Space admin may attach it");
                if (existing || c.status !== "scheduled" || (await attached(db, target)))
                    throw new HttpError(
                        409,
                        "Change must be scheduled and not linked to another active release",
                    );
                if ((await releaseChanges(db, space, id)).length >= 100)
                    throw new HttpError(409, "Release change limit reached");
                await db.execute(
                    "INSERT INTO release_change_links(workspace_id,release_id,change_id) VALUES (?,?,?)",
                    [space, id, target],
                );
            } else {
                if (!existing) throw new HttpError(409, "Change is not linked");
                await db.execute(
                    "DELETE FROM release_change_links WHERE release_id=? AND change_id=?",
                    [id, target],
                );
            }
            await db.execute("UPDATE change_records SET revision=revision+1 WHERE id=?", [target]);
            await db.execute("UPDATE release_records SET revision=revision+1 WHERE id=?", [id]);
            await event(
                db,
                "release",
                id,
                user,
                "composition",
                action === "add" ? "Change attached" : "Change removed",
            );
            await updateAudit(db, "release", space, user, id);
            return releaseDetail(db, space, id, user, role);
        }),
    });
});
changeRoutes.post(base + "/releases/:id/deployments", async (req, res) => {
    const space = uuid(req.params.space, "Space"),
        id = uuid(req.params.id, "Release"),
        user = actor(res),
        v = object(req.body),
        environment = choice(v.environment, ["staging", "production"], "environment"),
        outcome = choice(v.outcome, ["success", "failure", "rollback"], "outcome"),
        note = text(v.note, "Deployment note", 2000),
        runId = v.runId ? text(v.runId, "Run ID", 30) : null;
    if (runId && !/^\d{1,30}$/.test(runId)) throw new HttpError(400, "Run ID must be numeric");
    res.json({
        data: await scope(space, user, true, async (db, role) => {
            const r = await record(db, "release", space, id);
            assertRevision(Number(r.revision), v.revision);
            if (runId && !r.repository)
                throw new HttpError(400, "Link a repository before recording a run ID");
            let status: string = r.status;
            if (environment === "staging") {
                ownerPermission(role, user, r.owner_id);
                if (r.status !== "ready" || outcome === "rollback")
                    throw new HttpError(409, "Release must be ready for staging");
                await verifyRelease(db, r);
                if (outcome === "success") status = "staged";
            } else {
                if (!isManager(role)) throw new HttpError(403, "Production requires a Space admin");
                let changes: RowDataPacket[];
                if (outcome === "rollback") {
                    if (!["deployed", "failed"].includes(r.status))
                        throw new HttpError(409, "Release must have a production attempt");
                    changes = await releaseChanges(db, space, id);
                    status = "rolled_back";
                } else {
                    if (r.status !== "staged")
                        throw new HttpError(
                            409,
                            "Successful staging is required before production",
                        );
                    const [[staged]] = await db.execute<RowDataPacket[]>(
                        "SELECT id FROM release_deployments WHERE release_id=? AND commit_sha=? AND environment='staging' AND outcome='success' LIMIT 1",
                        [id, r.commit_sha],
                    );
                    if (!staged) throw new HttpError(409, "Staging commit has not been validated");
                    changes = await verifyRelease(db, r);
                    status = outcome === "success" ? "deployed" : "failed";
                }
                const next =
                    outcome === "rollback"
                        ? "rolled_back"
                        : outcome === "success"
                          ? "completed"
                          : "failed";
                for (const c of changes) {
                    await db.execute(
                        "UPDATE change_records SET status=?,revision=revision+1 WHERE id=?",
                        [next, c.id],
                    );
                    await event(
                        db,
                        "change",
                        c.id,
                        user,
                        next,
                        "Release " + r.version + ": " + note,
                    );
                    await updateAudit(db, "change", space, user, c.id, next);
                }
            }
            const [[count]] = await db.execute<RowDataPacket[]>(
                "SELECT COUNT(*) n FROM release_deployments WHERE release_id=?",
                [id],
            );
            if (Number(count.n) >= 100)
                throw new HttpError(409, "Deployment history limit reached");
            await db.execute(
                "INSERT INTO release_deployments(release_id,actor_id,environment,outcome,commit_sha,note,run_id) VALUES (?,?,?,?,?,?,?)",
                [id, user, environment, outcome, r.commit_sha, note, runId],
            );
            await db.execute("UPDATE release_records SET status=?,revision=revision+1 WHERE id=?", [
                status,
                id,
            ]);
            await event(db, "release", id, user, environment + "_" + outcome, note);
            await recordAudit(db, space, user, "release_deployment_recorded", null, {
                id,
                environment,
                outcome,
            });
            return releaseDetail(db, space, id, user, role);
        }),
    });
});
