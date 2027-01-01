# Changelog

## 1.0.0 — unreleased (release candidate)

The original seminar ticket-management project has been extended into NhipFlow, a team workspace for day-to-day project and service management. The release is not tagged until staging acceptance and production verification are complete.

### Product

- Ticket lifecycle, configurable Space workflows, Kanban, assignments, comments, attachments, dependencies, checklists and personal work tracking.
- Agile planning, sprints, estimates, worklogs, reports, dashboards, saved views, timeline, capacity and portfolio goals.
- Spaces, organization membership and roles, shared pages, team chat, notifications, customer portal, structured intake forms, approvals and SLA management.
- Incident/problem tracking, inventory and change/release management, knowledge base, versioned publishing and reader feedback.
- Google sign-in and calendar integration, GitHub App integration and issue synchronization, scoped API tokens and automation.
- Account recovery, session management, authenticator MFA, recovery codes, organization governance and security activity.

### Release hardening

- Bounded, coalesced schema readiness; independent liveness and compiled deployment SHA.
- Graceful shutdown for HTTP, realtime connections and scheduled workers; bounded database acquisition queue.
- Per-request correlation IDs and sanitized application/access logging.
- Frontend render/chunk failure recovery and consistent unknown-route messages.
- Stronger staging/production smoke checks for deep links, JavaScript assets, API fallback and authenticated access boundaries.
- Isolated backup verification checks access routines and disables restored transient credentials, pending email deliveries and scheduled jobs while preserving business data and enrolled MFA.
- Runtime audit fix: body-parser 2.4.0 via the existing Express dependency. All other locked packages are unchanged.

### Upgrade

Apply the release delta over the Enterprise Security & Governance version. No additional migration, environment variable, container or cloud service is introduced in the final hardening phase. Rebuild the images to install the new dependency lockfile; do not delete existing database volumes. See [release acceptance](docs/release-readiness.md) for CI, staging, production, recovery and rollback checks.

### Known boundaries

Cloud provider configuration, live delivery and OAuth/webhook consent require separate environment-specific acceptance. Capacity/load limits, shared rate limiting for multi-replica deployments, full accessibility and penetration testing, and disaster-recovery objectives remain operational validation tasks.
