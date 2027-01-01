import cors from "cors";
import { existsSync } from "node:fs";
import path from "node:path";
import express, { type ErrorRequestHandler } from "express";
import pool from "../../../lib/database.js";
import {
    HttpError,
    requireAttachmentSession,
    requireNotificationSession,
    requireSession,
    requireTicketSession,
} from "./http";
import { accountStatsRoutes } from "./modules/auth/AccountStatsRoutes";
import { securityRoutes } from "./modules/security/SecurityRoutes";
import { governanceRoutes } from "./modules/security/GovernanceRoutes";
import { authRoutes } from "./modules/auth/AuthRoutes";
import { agileRoutes } from "./modules/agile/AgileRoutes";
import { googleRoutes } from "./modules/google/GoogleRoutes";
import { notificationRoutes } from "./modules/notifications/NotificationRoutes";
import { eventRoutes } from "./modules/schedule/EventRoutes";
import { scheduleRoutes } from "./modules/schedule/ScheduleRoutes";
import { spaceWorkflowRoutes } from "./modules/spaceWorkflows/SpaceWorkflowRoutes";
import { organizationRoutes } from "./modules/organizations/OrganizationRoutes";
import { workspaceRoutes } from "./modules/tickets/WorkspaceRoutes";
import { pageRoutes } from "./modules/pages/PageRoutes";
import { shareRoutes } from "./modules/resources/ShareRoutes";
import { savedViewRoutes } from "./modules/views/SavedViewRoutes";
import { workflowRoutes } from "./modules/workflows/WorkflowRoutes";
import { attachmentRoutes } from "./modules/attachments/AttachmentRoutes";
import { fieldRoutes } from "./modules/fields/FieldRoutes";
import { timelineRoutes } from "./modules/timeline/TimelineRoutes";
import { analyticsRoutes } from "./modules/analytics/AnalyticsRoutes";
import { ticketHistoryRoutes } from "./modules/tickets/TicketHistory";
import { realtimeRoutes } from "./modules/realtime/RealtimeRoutes";
import { ticketRoutes } from "./modules/tickets/TicketRoutes";

import { experienceRoutes } from "./modules/experience/ExperienceRoutes";

import { personalRoutes } from "./modules/personal/PersonalRoutes";
import { dataRoutes } from "./modules/production/DataRoutes";

import { tokenRoutes, publicTicketRoutes } from "./modules/integrations/ApiTokenRoutes";
import { githubIssueRoutes } from "./modules/integrations/GithubIssueRoutes";
import { githubRoutes, githubHooks } from "./modules/integrations/GithubRoutes";
import { githubAppRoutes } from "./modules/integrations/GithubAppRoutes";

import { communicationRoutes } from "./modules/portal/CommunicationRoutes";
import { portalFileRoutes } from "./modules/portal/PortalFileRoutes";
import { knowledgeRoutes } from "./modules/knowledge/KnowledgeRoutes";
import { portfolioRoutes } from "./modules/portfolio/PortfolioRoutes";
import { changeRoutes } from "./modules/changes/ChangeRoutes";
import { inventoryRoutes } from "./modules/inventory/InventoryRoutes";
import { incidentRoutes } from "./modules/incidents/IncidentRoutes";
import { serviceOperationsRoutes } from "./modules/portal/ServiceOperationsRoutes";
import { portalRoutes } from "./modules/portal/PortalRoutes";
import { requestRoutes } from "./modules/requests/RequestRoutes";

import { releaseCommit } from "./ReleaseInfo";

export const app = express();
app.disable("x-powered-by");
if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);
if (process.env.FRONTEND_ORIGIN) {
    app.use(cors({ origin: process.env.FRONTEND_ORIGIN, credentials: true }));
}
app.use((_req, res, next) => {
    res.set({
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
        "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    });
    if (process.env.APP_PUBLIC_URL?.startsWith("https://"))
        res.set("Strict-Transport-Security", "max-age=31536000");
    next();
});
app.use(
    "/api/hooks/github",
    express.raw({ type: "application/json", limit: "1mb", inflate: false }),
    githubHooks,
);
app.use(express.json());

app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", message: "NhipFlow API is running" });
});

// The commit is compiled into the deployed application, not supplied at startup.
app.get("/api/version", (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ commit: releaseCommit });
});

// Liveness stays independent of MySQL. Readiness gates Docker startup.
app.get("/api/ready", async (_req, res) => {
    res.set("Cache-Control", "no-store");
    try {
        await pool.query({
            sql: "SELECT notification_id FROM notification_inbox LIMIT 0",
            timeout: 3000,
        });
        await pool.query({ sql: "SELECT start_date FROM tickets LIMIT 0", timeout: 3000 });
        await pool.query({ sql: "SELECT id FROM agile_sprints LIMIT 0", timeout: 3000 });
        await pool.query({
            sql: "SELECT ticket_id FROM agile_dependencies LIMIT 0",
            timeout: 3000,
        });
        await pool.query({ sql: "SELECT id FROM ticket_saved_views LIMIT 0", timeout: 3000 });
        await pool.query({ sql: "SELECT id FROM workflow_templates LIMIT 0", timeout: 3000 });
        await pool.query({ sql: "SELECT id FROM workflow_recurring LIMIT 0", timeout: 3000 });
        await pool.query({ sql: "SELECT id FROM workflow_rules LIMIT 0", timeout: 3000 });
        await pool.query({ sql: "SELECT id FROM ticket_attachments LIMIT 0", timeout: 3000 });
        await pool.query({ sql: "SELECT id FROM workspace_custom_fields LIMIT 0", timeout: 3000 });
        await pool.query({
            sql: "SELECT field_id FROM ticket_custom_values LIMIT 0",
            timeout: 3000,
        });
        await pool.query({
            sql: "SELECT revision FROM realtime_ticket_versions LIMIT 0",
            timeout: 3000,
        });
        await pool.query({
            sql: "SELECT revision FROM realtime_space_versions LIMIT 0",
            timeout: 3000,
        });
        await pool.query({ sql: "SELECT id FROM sprint_tracking_events LIMIT 0", timeout: 3000 });
        await pool.query({
            sql: "SELECT layout FROM dashboard_preferences LIMIT 0",
            timeout: 3000,
        });
        await pool.query({
            sql: "SELECT daily_minutes FROM workspace_capacity LIMIT 0",
            timeout: 3000,
        });
        await pool.query({ sql: "SELECT id FROM workspace_audit_log LIMIT 0", timeout: 3000 });
        await pool.query({
            sql: "SELECT request_id FROM ticket_import_batches LIMIT 0",
            timeout: 3000,
        });
        await pool.query({ sql: "SELECT is_suppressed FROM notifications LIMIT 0", timeout: 3000 });
        await pool.query({
            sql: "SELECT comment_id FROM pending_comment_mentions LIMIT 0",
            timeout: 3000,
        });
        await pool.query({ sql: "SELECT id FROM workspace_messages LIMIT 0", timeout: 3000 });
        await pool.query({ sql: "SELECT id FROM active_work_timers LIMIT 0", timeout: 3000 });
        await pool.query({
            sql: "SELECT following FROM ticket_follow_preferences LIMIT 0",
            timeout: 3000,
        });
        await pool.query({
            sql: "SELECT revision FROM personal_timer_versions LIMIT 0",
            timeout: 3000,
        });
        const [feature] = await pool.query<import("mysql2/promise").RowDataPacket[]>({
            sql: "SELECT feature FROM tm_schema_features WHERE feature IN ('advanced_collaboration_v1','integrations_v1','github_app_v1','organizations_v1','space_status_workflows_v1','github_issues_v1','request_forms_v1','request_governance_v1','service_desk_v1','customer_communication_v1','service_operations_v1','incident_management_v1','asset_inventory_v1','change_release_v1','portfolio_resources_v1','knowledge_management_v1','enterprise_security_v1')",
            timeout: 3000,
        });
        for (const sql of [
            "SELECT last_seen_at FROM user_sessions LIMIT 0",
            "SELECT enabled,last_step FROM account_mfa LIMIT 0",
            "SELECT code_hash,used_at FROM account_recovery_codes LIMIT 0",
            "SELECT token_hash,attempts FROM account_mfa_challenges LIMIT 0",
            "SELECT action FROM account_security_events LIMIT 0",
            "SELECT revision,api_mode FROM organization_security_policies LIMIT 0",
            "SELECT action,details FROM organization_security_events LIMIT 0",
            "SELECT state,current_version,revision FROM knowledge_articles LIMIT 0",
            "SELECT article_id,version FROM knowledge_versions LIMIT 0",
            "SELECT article_id,action FROM knowledge_events LIMIT 0",
            "SELECT article_id,user_id FROM knowledge_bookmarks LIMIT 0",
            "SELECT version,helpful FROM knowledge_feedback LIMIT 0",
            "SELECT portal_article_id FROM knowledge_portal_exports LIMIT 0",
            "SELECT revision,health FROM portfolio_records LIMIT 0",
            "SELECT workspace_id FROM portfolio_spaces LIMIT 0",
            "SELECT target_value,current_value FROM portfolio_goals LIMIT 0",
            "SELECT due_date,status FROM portfolio_milestones LIMIT 0",
            "SELECT id FROM portfolio_events LIMIT 0",
            "SELECT daily_minutes,revision FROM organization_resource_capacity LIMIT 0",
            "SELECT start_date,end_date,revision FROM resource_allocations LIMIT 0",
            "SELECT revision,start_ms FROM change_records LIMIT 0",
            "SELECT revision,commit_sha FROM release_records LIMIT 0",
            "SELECT change_id FROM release_change_links LIMIT 0",
            "SELECT item_id FROM change_inventory LIMIT 0",
            "SELECT ticket_id FROM change_tickets LIMIT 0",
            "SELECT case_id FROM change_cases LIMIT 0",
            "SELECT id FROM change_events LIMIT 0",
            "SELECT id FROM release_events LIMIT 0",
            "SELECT commit_sha FROM release_deployments LIMIT 0",
            "SELECT revision,maintenance_due FROM inventory_items LIMIT 0",
            "SELECT source_id,target_id FROM inventory_dependencies LIMIT 0",
            "SELECT id FROM inventory_events LIMIT 0",
            "SELECT ticket_id FROM inventory_tickets LIMIT 0",
            "SELECT case_id FROM inventory_cases LIMIT 0",
            "SELECT revision,postmortem FROM incident_cases LIMIT 0",
            "SELECT problem_id FROM incident_problem_links LIMIT 0",
            "SELECT id FROM incident_case_events LIMIT 0",
            "SELECT relation FROM incident_case_tickets LIMIT 0",
            "SELECT request_hash FROM incident_followup_keys LIMIT 0",
            "SELECT revision FROM service_routing_rules LIMIT 0",
            "SELECT reason FROM service_routing_results LIMIT 0",
            "SELECT state,due_ms FROM service_followups LIMIT 0",
        ])
            await pool.query({ sql, timeout: 3000 });
        if (feature.length !== 17) throw new Error("Missing schema migration");
        await pool.query({
            sql: "SELECT tm_can_view_ticket(NULL,NULL),tm_can_view_page(NULL,NULL)",
            timeout: 3000,
        });
        await pool.query({ sql: "SELECT id FROM tm_api_tokens LIMIT 0", timeout: 3000 });
        await pool.query({
            sql: "SELECT id,app_installation_id,verified_at FROM github_integrations LIMIT 0",
            timeout: 3000,
        });
        await pool.query({ sql: "SELECT id FROM automation_executions LIMIT 0", timeout: 3000 });
        await pool.query({
            sql: "SELECT definition FROM space_status_workflows LIMIT 0",
            timeout: 3000,
        });
        await pool.query({ sql: "SELECT workflow_stage_id FROM tickets LIMIT 0", timeout: 3000 });
        await pool.query({
            sql: "SELECT ticket_id,sync_hash FROM github_issue_links LIMIT 0",
            timeout: 3000,
        });
        await pool.query({
            sql: "SELECT revision,fields,governance_policy FROM request_forms LIMIT 0",
            timeout: 3000,
        });
        await pool.query({
            sql: "SELECT ticket_id,reviewed_at FROM request_submissions LIMIT 0",
            timeout: 3000,
        });
        await pool.query({
            sql: "SELECT request_id,approval_state,response_due_ms,resolution_due_ms FROM request_governance LIMIT 0",
            timeout: 3000,
        });
        await pool.query({ sql: "SELECT revision FROM portal_articles LIMIT 0", timeout: 3000 });
        await pool.query({
            sql: "SELECT request_id,rating FROM portal_requests LIMIT 0",
            timeout: 3000,
        });
        await pool.query({
            sql: "SELECT request_id,author_kind FROM portal_replies LIMIT 0",
            timeout: 3000,
        });
        await pool.query({
            sql: "SELECT user_id,enabled FROM portal_customers LIMIT 0",
            timeout: 3000,
        });
        await pool.query({ sql: "SELECT form_id FROM portal_forms LIMIT 0", timeout: 3000 });
        await pool.query({
            sql: "SELECT id,token_hash FROM portal_invites LIMIT 0",
            timeout: 3000,
        });
        await pool.query({
            sql: "SELECT request_id,email_state FROM portal_events LIMIT 0",
            timeout: 3000,
        });
        await pool.query({
            sql: "SELECT request_id,content FROM portal_files LIMIT 0",
            timeout: 3000,
        });
        await pool.query({
            sql: "SELECT workspace_id,email_enabled FROM portal_preferences LIMIT 0",
            timeout: 3000,
        });
        await pool.query({
            sql: "SELECT workspace_id,revision FROM portal_templates LIMIT 0",
            timeout: 3000,
        });
        res.json({ status: "ready" });
    } catch {
        res.status(503).json({ status: "unavailable" });
    }
});

app.use("/api/auth/security", securityRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/governance", requireTicketSession, governanceRoutes);
app.use("/api/google", googleRoutes);
app.use("/api/account-stats", requireTicketSession, accountStatsRoutes);
app.use("/api/agile", requireTicketSession, agileRoutes);
app.use("/api/workflows", requireTicketSession, workflowRoutes);
app.use("/api/views", requireTicketSession, savedViewRoutes);
app.use("/api/attachments", requireAttachmentSession, attachmentRoutes);
app.use("/api/fields", requireTicketSession, fieldRoutes);
app.use("/api/timeline", requireTicketSession, timelineRoutes);
app.use("/api/analytics", requireTicketSession, analyticsRoutes);
app.use("/api/history", requireTicketSession, ticketHistoryRoutes);
app.use("/api/v1", publicTicketRoutes);
app.use(
    "/api/integrations",
    requireTicketSession,
    tokenRoutes,
    githubAppRoutes,
    githubRoutes,
    githubIssueRoutes,
);
app.use("/api/portal-files", requireAttachmentSession, portalFileRoutes);
app.use(
    "/api/portal",
    requireTicketSession,
    serviceOperationsRoutes,
    communicationRoutes,
    portalRoutes,
);
app.use("/api/requests", requireTicketSession, requestRoutes);
app.use("/api/personal", requireTicketSession, personalRoutes);
app.use("/api/data", requireTicketSession, dataRoutes);
app.use("/api/experience", requireTicketSession, experienceRoutes);
app.use("/api/live", requireTicketSession, realtimeRoutes);
app.use("/api/incidents", requireTicketSession, incidentRoutes);
app.use("/api/knowledge", requireTicketSession, knowledgeRoutes);
app.use("/api/portfolio", requireTicketSession, portfolioRoutes);
app.use("/api/changes", requireTicketSession, changeRoutes);
app.use("/api/inventory", requireTicketSession, inventoryRoutes);
app.use("/api/tickets", requireTicketSession, ticketRoutes);
app.use("/api/space-workflows", requireTicketSession, spaceWorkflowRoutes);
app.use("/api/organizations", requireTicketSession, organizationRoutes);
app.use("/api/workspaces", requireTicketSession, workspaceRoutes);
app.use("/api/pages", requireTicketSession, pageRoutes);
app.use("/api/resources", requireTicketSession, shareRoutes);
app.use("/api/events", requireTicketSession, eventRoutes);
app.use("/api/schedule", requireSession, scheduleRoutes);
app.use("/api/notifications", requireNotificationSession, notificationRoutes);
app.use("/api", (_req, res) => {
    res.status(404).json({ message: "API endpoint not found" });
});

// On Railway the API and React app share an HTTPS origin. Local Compose still uses nginx.
if (process.env.TM_SERVE_FRONTEND === "true") {
    const frontend = path.resolve(__dirname, "../../frontend/dist");
    const index = path.join(frontend, "index.html");
    if (!existsSync(index)) throw new Error("Missing frontend build");
    app.use(
        "/assets",
        express.static(path.join(frontend, "assets"), {
            index: false,
            immutable: true,
            maxAge: "1y",
        }),
    );
    app.use("/assets", (_req, res) => res.sendStatus(404));
    app.use(express.static(frontend, { index: false, maxAge: 0 }));
    app.get("/{*spa}", (req, res, next) => {
        // A missing asset must not return the SPA's HTML as a successful file response.
        if (!req.accepts("html") || path.extname(req.path)) return next();
        res.set("Cache-Control", "no-cache");
        res.sendFile(index);
    });
}

const handleError: ErrorRequestHandler = (err, _req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof HttpError) {
        res.status(err.status).json({ message: err.message });
        return;
    }
    if (
        err.type === "entity.parse.failed" ||
        err.type === "entity.too.large" ||
        err.type === "encoding.unsupported"
    ) {
        res.status(err.status).json({ message: "Invalid request body" });
        return;
    }
    console.error("Request failed", err.code ?? err.name);
    res.status(500).json({ message: "Unable to process request" });
};
app.use(handleError);
