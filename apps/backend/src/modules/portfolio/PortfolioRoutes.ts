import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { HttpError, uuid } from "../../http";
import { limitAccount } from "../auth/AuthSecurity";
import { recordAudit } from "../production/AuditService";
import { inTransaction } from "../tickets/TicketService";
import { object } from "../incidents/IncidentPolicy";
import {
    allocationFields,
    capacityMinutes,
    expectRevision,
    goalFields,
    milestoneFields,
    portfolioFields,
    weekStart,
} from "./PortfolioPolicy";
import {
    access,
    eligible,
    event,
    history,
    manageSpace,
    orgMember,
    portfolioDetail,
    portfolioIndex,
    portfolioRecord,
    resourceReport,
} from "./PortfolioService";

export const portfolioRoutes = Router();
const base = "/organizations/:org";
const userId = (res: { locals: Record<string, unknown> }) => String(res.locals.userId);
async function scope<T>(
    org: string,
    user: string,
    write: boolean,
    fn: (db: PoolConnection, role: string) => Promise<T>,
) {
    if (write) limitAccount("portfolio-write", user, 120);
    return inTransaction(async (db) => fn(db, await access(db, org, user, write)), true);
}
async function uniqueName(db: PoolConnection, org: string, name: string, except: string) {
    const [[r]] = await db.execute<RowDataPacket[]>(
        "SELECT id FROM portfolio_records WHERE organization_id=? AND name=? AND id<>?",
        [org, name, except],
    );
    if (r) throw new HttpError(409, "Portfolio name already exists in this organization");
}
async function checkLimit(
    db: PoolConnection,
    table:
        | "portfolio_records"
        | "portfolio_spaces"
        | "portfolio_goals"
        | "portfolio_milestones"
        | "resource_allocations",
    scopeId: string,
    max: number,
) {
    const column =
        table === "portfolio_records" || table === "resource_allocations"
            ? "organization_id"
            : "portfolio_id";
    const [[r]] = await db.execute<RowDataPacket[]>(
        "SELECT COUNT(*) n FROM " + table + " WHERE " + column + "=?",
        [scopeId],
    );
    if (Number(r.n) >= max) throw new HttpError(409, "Record limit reached");
}
async function editable(db: PoolConnection, org: string, id: string, revision: unknown) {
    const p = await portfolioRecord(db, org, id);
    expectRevision(Number(p.revision), revision);
    if (p.status === "archived")
        throw new HttpError(409, "Restore the portfolio before editing its contents");
    return p;
}
async function bump(db: PoolConnection, id: string) {
    await db.execute("UPDATE portfolio_records SET revision=revision+1 WHERE id=?", [id]);
}
portfolioRoutes.get(base, async (req, res) => {
    const org = uuid(req.params.org, "Organization"),
        user = userId(res);
    res.json({
        data: await scope(org, user, false, (db, role) => portfolioIndex(db, org, user, role)),
    });
});
portfolioRoutes.get(base + "/portfolios/:id", async (req, res) => {
    const org = uuid(req.params.org, "Organization"),
        id = uuid(req.params.id, "Portfolio"),
        user = userId(res);
    res.json({
        data: await scope(org, user, false, (db, role) => portfolioDetail(db, org, id, user, role)),
    });
});
portfolioRoutes.get(base + "/portfolios/:id/events", async (req, res) => {
    const org = uuid(req.params.org, "Organization"),
        id = uuid(req.params.id, "Portfolio"),
        user = userId(res),
        page = Number(req.query.page ?? 1);
    if (!Number.isInteger(page) || page < 1 || page > 100000)
        throw new HttpError(400, "Invalid page");
    res.json({
        data: await scope(org, user, false, async (db) => {
            await portfolioRecord(db, org, id);
            return history(db, id, page);
        }),
    });
});
portfolioRoutes.post(base + "/portfolios", async (req, res) => {
    const org = uuid(req.params.org, "Organization"),
        user = userId(res),
        f = portfolioFields(object(req.body)),
        id = randomUUID();
    res.status(201).json({
        data: await scope(org, user, true, async (db, role) => {
            if (f.status === "archived")
                throw new HttpError(400, "Create an active or planned portfolio");
            if (f.leadId) await orgMember(db, org, f.leadId);
            await checkLimit(db, "portfolio_records", org, 100);
            await uniqueName(db, org, f.name, id);
            await db.execute(
                "INSERT INTO portfolio_records(id,organization_id,name,description,status,health,lead_id,target_date) VALUES (?,?,?,?,?,?,?,?)",
                [id, org, f.name, f.description, f.status, f.health, f.leadId, f.targetDate],
            );
            await event(db, id, user, "Portfolio created");
            return portfolioDetail(db, org, id, user, role);
        }),
    });
});
portfolioRoutes.patch(base + "/portfolios/:id", async (req, res) => {
    const org = uuid(req.params.org, "Organization"),
        id = uuid(req.params.id, "Portfolio"),
        user = userId(res),
        v = object(req.body),
        f = portfolioFields(v);
    res.json({
        data: await scope(org, user, true, async (db, role) => {
            const p = await portfolioRecord(db, org, id);
            expectRevision(Number(p.revision), v.revision);
            if (p.status === "archived" && f.status === "archived")
                throw new HttpError(409, "Restore the portfolio before editing");
            if (f.leadId) await orgMember(db, org, f.leadId);
            await uniqueName(db, org, f.name, id);
            await db.execute(
                "UPDATE portfolio_records SET name=?,description=?,status=?,health=?,lead_id=?,target_date=?,revision=revision+1 WHERE id=?",
                [f.name, f.description, f.status, f.health, f.leadId, f.targetDate, id],
            );
            await event(
                db,
                id,
                user,
                p.status === f.status ? "Portfolio updated" : "Portfolio status changed",
            );
            return portfolioDetail(db, org, id, user, role);
        }),
    });
});
portfolioRoutes.post(base + "/portfolios/:id/projects", async (req, res) => {
    const org = uuid(req.params.org, "Organization"),
        id = uuid(req.params.id, "Portfolio"),
        user = userId(res),
        v = object(req.body),
        space = uuid(v.spaceId, "Space");
    if (v.action !== "add" && v.action !== "remove") throw new HttpError(400, "Invalid action");
    res.json({
        data: await scope(org, user, true, async (db, role) => {
            await editable(db, org, id, v.revision);
            await manageSpace(db, org, space, user);
            const [[existing]] = await db.execute<RowDataPacket[]>(
                "SELECT 1 found FROM portfolio_spaces WHERE portfolio_id=? AND workspace_id=?",
                [id, space],
            );
            if (v.action === "add") {
                if (existing) throw new HttpError(409, "Project is already linked");
                await checkLimit(db, "portfolio_spaces", id, 100);
                await db.execute(
                    "INSERT INTO portfolio_spaces(portfolio_id,workspace_id) VALUES (?,?)",
                    [id, space],
                );
            } else {
                if (!existing) throw new HttpError(404, "Project link not found");
                await db.execute(
                    "DELETE FROM portfolio_spaces WHERE portfolio_id=? AND workspace_id=?",
                    [id, space],
                );
            }
            await bump(db, id);
            // Workspace audit, not shared portfolio history: do not expose hidden Space activity.
            await recordAudit(db, space, user, "portfolio_project_changed", null, {
                portfolioId: id,
                action: v.action as string,
            });
            return portfolioDetail(db, org, id, user, role);
        }),
    });
});
for (const kind of ["goals", "milestones"] as const) {
    const table = kind === "goals" ? "portfolio_goals" : "portfolio_milestones";
    async function write(
        db: PoolConnection,
        id: string,
        child: string,
        v: Record<string, unknown>,
        create: boolean,
    ) {
        if (kind === "goals") {
            const f = goalFields(v);
            if (create)
                await db.execute(
                    "INSERT INTO portfolio_goals(id,portfolio_id,title,unit,target_value,current_value,target_date) VALUES (?,?,?,?,?,?,?)",
                    [child, id, f.title, f.unit, f.target, f.current, f.targetDate],
                );
            else
                await db.execute(
                    "UPDATE portfolio_goals SET title=?,unit=?,target_value=?,current_value=?,target_date=? WHERE id=? AND portfolio_id=?",
                    [f.title, f.unit, f.target, f.current, f.targetDate, child, id],
                );
        } else {
            const f = milestoneFields(v);
            if (create)
                await db.execute(
                    "INSERT INTO portfolio_milestones(id,portfolio_id,title,due_date,status) VALUES (?,?,?,?,?)",
                    [child, id, f.title, f.dueDate, f.status],
                );
            else
                await db.execute(
                    "UPDATE portfolio_milestones SET title=?,due_date=?,status=? WHERE id=? AND portfolio_id=?",
                    [f.title, f.dueDate, f.status, child, id],
                );
        }
    }
    portfolioRoutes.post(base + "/portfolios/:id/" + kind, async (req, res) => {
        const org = uuid(req.params.org, "Organization"),
            id = uuid(req.params.id, "Portfolio"),
            user = userId(res),
            v = object(req.body);
        res.status(201).json({
            data: await scope(org, user, true, async (db, role) => {
                await editable(db, org, id, v.revision);
                await checkLimit(db, table, id, 100);
                await write(db, id, randomUUID(), v, true);
                await bump(db, id);
                await event(db, id, user, kind === "goals" ? "Goal added" : "Milestone added");
                return portfolioDetail(db, org, id, user, role);
            }),
        });
    });
    for (const method of ["patch", "delete"] as const)
        portfolioRoutes[method](base + "/portfolios/:id/" + kind + "/:child", async (req, res) => {
            const org = uuid(req.params.org, "Organization"),
                id = uuid(req.params.id, "Portfolio"),
                child = uuid(req.params.child, "Record"),
                user = userId(res),
                v = object(req.body);
            res.json({
                data: await scope(org, user, true, async (db, role) => {
                    await editable(db, org, id, v.revision);
                    const [[r]] = await db.execute<RowDataPacket[]>(
                        "SELECT id FROM " + table + " WHERE portfolio_id=? AND id=?",
                        [id, child],
                    );
                    if (!r) throw new HttpError(404, "Record not found");
                    if (method === "patch") await write(db, id, child, v, false);
                    else
                        await db.execute(
                            "DELETE FROM " + table + " WHERE id=? AND portfolio_id=?",
                            [child, id],
                        );
                    await bump(db, id);
                    await event(
                        db,
                        id,
                        user,
                        (kind === "goals" ? "Goal" : "Milestone") +
                            (method === "patch" ? " updated" : " removed"),
                    );
                    return portfolioDetail(db, org, id, user, role);
                }),
            });
        });
}
portfolioRoutes.get(base + "/resources", async (req, res) => {
    const org = uuid(req.params.org, "Organization"),
        user = userId(res),
        start = weekStart(req.query.start);
    res.json({
        data: await scope(org, user, false, (db, role) =>
            resourceReport(db, org, user, role, start),
        ),
    });
});
portfolioRoutes.put(base + "/resources/capacity/:member", async (req, res) => {
    const org = uuid(req.params.org, "Organization"),
        member = uuid(req.params.member, "Member"),
        user = userId(res),
        v = object(req.body),
        minutes = capacityMinutes(v.dailyMinutes);
    res.json({
        data: await scope(org, user, true, async (db) => {
            await orgMember(db, org, member);
            const [[r]] = await db.execute<RowDataPacket[]>(
                "SELECT revision FROM organization_resource_capacity WHERE organization_id=? AND user_id=?",
                [org, member],
            );
            expectRevision(Number(r?.revision ?? 0), v.revision);
            await db.execute(
                "INSERT INTO organization_resource_capacity(organization_id,user_id,daily_minutes) VALUES (?,?,?) ON DUPLICATE KEY UPDATE daily_minutes=?,revision=revision+1",
                [org, member, minutes, minutes],
            );
            return { dailyMinutes: minutes, revision: Number(r?.revision ?? 0) + 1 };
        }),
    });
});
async function allocationRecord(db: PoolConnection, org: string, id: string) {
    const [[r]] = await db.execute<RowDataPacket[]>(
        "SELECT * FROM resource_allocations WHERE organization_id=? AND id=?",
        [org, id],
    );
    if (!r) throw new HttpError(404, "Allocation not found");
    return r;
}
async function overlapping(
    db: PoolConnection,
    org: string,
    space: string,
    member: string,
    start: string,
    end: string,
    except: string,
) {
    const [[r]] = await db.execute<RowDataPacket[]>(
        "SELECT id FROM resource_allocations WHERE organization_id=? AND workspace_id=? AND user_id=? AND start_date<=? AND end_date>=? AND id<>? LIMIT 1",
        [org, space, member, end, start, except],
    );
    if (r) throw new HttpError(409, "Allocation dates overlap for this member and Space");
}
portfolioRoutes.post(base + "/resources/allocations", async (req, res) => {
    const org = uuid(req.params.org, "Organization"),
        user = userId(res),
        f = allocationFields(object(req.body)),
        id = randomUUID();
    res.status(201).json({
        data: await scope(org, user, true, async (db) => {
            await manageSpace(db, org, f.spaceId, user);
            await eligible(db, org, f.spaceId, f.memberId);
            await checkLimit(db, "resource_allocations", org, 2000);
            await overlapping(db, org, f.spaceId, f.memberId, f.startDate, f.endDate, id);
            await db.execute(
                "INSERT INTO resource_allocations(id,organization_id,workspace_id,user_id,start_date,end_date,daily_minutes,note) VALUES (?,?,?,?,?,?,?,?)",
                [id, org, f.spaceId, f.memberId, f.startDate, f.endDate, f.dailyMinutes, f.note],
            );
            await recordAudit(db, f.spaceId, user, "resource_allocation_changed", f.memberId, {
                allocationId: id,
                action: "created",
                dailyMinutes: f.dailyMinutes,
            });
            return { id, revision: 1 };
        }),
    });
});
portfolioRoutes.patch(base + "/resources/allocations/:id", async (req, res) => {
    const org = uuid(req.params.org, "Organization"),
        id = uuid(req.params.id, "Allocation"),
        user = userId(res),
        v = object(req.body),
        f = allocationFields(v);
    res.json({
        data: await scope(org, user, true, async (db) => {
            const r = await allocationRecord(db, org, id);
            await manageSpace(db, org, r.workspace_id, user);
            expectRevision(Number(r.revision), v.revision);
            if (r.workspace_id !== f.spaceId || r.user_id !== f.memberId)
                throw new HttpError(
                    400,
                    "Remove and recreate an allocation to change its Space or member",
                );
            await eligible(db, org, f.spaceId, f.memberId);
            await overlapping(db, org, f.spaceId, f.memberId, f.startDate, f.endDate, id);
            await db.execute(
                "UPDATE resource_allocations SET start_date=?,end_date=?,daily_minutes=?,note=?,revision=revision+1 WHERE id=?",
                [f.startDate, f.endDate, f.dailyMinutes, f.note, id],
            );
            await recordAudit(db, f.spaceId, user, "resource_allocation_changed", f.memberId, {
                allocationId: id,
                action: "updated",
                dailyMinutes: f.dailyMinutes,
            });
            return { id, revision: Number(r.revision) + 1 };
        }),
    });
});
portfolioRoutes.delete(base + "/resources/allocations/:id", async (req, res) => {
    const org = uuid(req.params.org, "Organization"),
        id = uuid(req.params.id, "Allocation"),
        user = userId(res),
        v = object(req.body);
    res.json({
        data: await scope(org, user, true, async (db) => {
            const r = await allocationRecord(db, org, id);
            await manageSpace(db, org, r.workspace_id, user);
            expectRevision(Number(r.revision), v.revision);
            await db.execute("DELETE FROM resource_allocations WHERE id=?", [id]);
            await recordAudit(db, r.workspace_id, user, "resource_allocation_changed", r.user_id, {
                allocationId: id,
                action: "removed",
            });
            return { id };
        }),
    });
});
