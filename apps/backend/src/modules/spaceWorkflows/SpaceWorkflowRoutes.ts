import { Router } from "express";
import type { RowDataPacket } from "mysql2/promise";
import pool from "../../../../../lib/database.js";
import { HttpError, uuid } from "../../http";
import { inTransaction } from "../tickets/TicketService";
import { workspaceRole } from "../tickets/WorkspaceAccess";
import { recordAudit } from "../production/AuditService";
import { apiStatus } from "../tickets/TicketLabels";
import { currentStage, lockWorkspace, parseWorkflow, readWorkflow } from "./SpaceWorkflowService";

export const spaceWorkflowRoutes = Router();
spaceWorkflowRoutes.get("/:space", async (req, res) => {
    const space = uuid(req.params.space, "space ID");
    await workspaceRole(pool, space, res.locals.userId);
    res.json({ data: await readWorkflow(pool, space) });
});
spaceWorkflowRoutes.put("/:space", async (req, res) => {
    const space = uuid(req.params.space, "space ID"),
        user = res.locals.userId;
    const next = parseWorkflow(req.body);
    const saved = await inTransaction(async (db) => {
        await workspaceRole(db, space, user);
        await lockWorkspace(db, space, true);
        const role = await workspaceRole(db, space, user);
        if (role !== "owner" && role !== "admin")
            throw new HttpError(403, "Space management permission required");
        const existing = await readWorkflow(db, space, true);
        if (existing.revision !== next.revision)
            throw new HttpError(409, "Workflow changed. Reload before saving");
        for (const old of existing.stages) {
            const replacement = next.stages.find((s) => s.id === old.id);
            if (replacement && replacement.category !== old.category)
                throw new HttpError(
                    409,
                    "Create a new stage instead of changing an existing stage category",
                );
        }
        // Include soft-deleted tickets: restoring a ticket must not resurrect an invalid stage.
        const [used] = await db.execute<RowDataPacket[]>(
            "SELECT workflow_stage_id,status FROM tickets WHERE workspace_id=? GROUP BY workflow_stage_id,status",
            [space],
        );
        for (const row of used) {
            const category = apiStatus(row.status);
            const old = currentStage(existing, row.workflow_stage_id, category);
            const stage = next.stages.find((s) => s.id === old.id && s.category === category);
            if (!stage)
                throw new HttpError(
                    409,
                    "Move or restore and move tickets out of " +
                        old.label +
                        " before removing this stage",
                );
            // Null-stage legacy records always resolve by stable default stage ID.
            if (!row.workflow_stage_id && !next.stages.some((s) => s.id === row.status))
                throw new HttpError(
                    409,
                    "Legacy tickets still use " +
                        old.label +
                        ". Move them before removing this stage",
                );
        }
        const revision = existing.revision + 1;
        const definition = JSON.stringify({ stages: next.stages, transitions: next.transitions });
        await db.execute(
            "INSERT INTO space_status_workflows(workspace_id,revision,definition) VALUES (?,?,?) ON DUPLICATE KEY UPDATE revision=VALUES(revision),definition=VALUES(definition)",
            [space, revision, definition],
        );
        await db.execute(
            "INSERT INTO realtime_space_versions(workspace_id,revision) VALUES (?,1) ON DUPLICATE KEY UPDATE revision=revision+1",
            [space],
        );
        await recordAudit(db, space, user, "workflow_published", null, {
            revision,
            stages: next.stages.length,
        });
        return { ...next, revision };
    }, true);
    res.json({ data: saved });
});
