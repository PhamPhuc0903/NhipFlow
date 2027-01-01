import cors from "cors";
import { existsSync } from "node:fs";
import path from "node:path";
import express, { type ErrorRequestHandler } from "express";
import { randomUUID } from "node:crypto";
import { readiness } from "./modules/operations/Readiness";
import { runtime } from "./modules/operations/Runtime";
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
app.use((req, res, next) => {
    // Never trust an inbound request ID or record URL/query/body/credentials.
    const requestId = randomUUID();
    res.locals.requestId = requestId;
    res.set("X-Request-Id", requestId);
    if (req.path === "/api" || req.path.startsWith("/api/")) {
        res.set("Cache-Control", "no-store");
        const started = performance.now();
        res.on("finish", () => {
            if (res.statusCode >= 500 && req.path !== "/api/ready")
                console.error(
                    JSON.stringify({
                        event: "http_error",
                        requestId,
                        method: req.method,
                        status: res.statusCode,
                        durationMs: Math.round(performance.now() - started),
                    }),
                );
        });
    }
    next();
});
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
app.use((req, res, next) => {
    if (runtime.draining && req.path !== "/api/health" && req.path !== "/api/ready") {
        res.set("Retry-After", "5");
        res.status(503).json({ message: "Server restarting. Please retry." });
        return;
    }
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

// Liveness stays independent of MySQL. Readiness is bounded and coalesced.
app.get("/api/ready", async (_req, res) => {
    const ready = await readiness.check();
    res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "unavailable" });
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
    if (err.code === "POOL_ENQUEUELIMIT" || err.message === "Queue limit reached.") {
        res.set("Retry-After", "5");
        res.status(503).json({ message: "Server busy. Please retry." });
        return;
    }
    const code =
        typeof err.code === "string" && /^[A-Z0-9_]{1,64}$/.test(err.code)
            ? err.code
            : "UNEXPECTED_ERROR";
    console.error(
        JSON.stringify({ event: "request_failed", requestId: res.locals.requestId, code }),
    );
    res.status(500).json({ message: "Unable to process request" });
};
app.use(handleError);
