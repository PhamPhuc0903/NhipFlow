# NhipFlow 1.0 release acceptance

This checklist closes the fifteen-phase implementation roadmap. The code is a release candidate until the staging and production checks are accepted. Passing build and integration tests is not a guarantee of availability or security at arbitrary load.

## Runtime contract

| Endpoint / mechanism | Expected behavior                                                                                                                                   |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET /api/health      | HTTP 200 for a running process; independent of MySQL                                                                                                |
| GET /api/ready       | HTTP 200 with `status: ready` after all schema checks; HTTP 503 if unavailable or draining                                                          |
| GET /api/version     | Compiled full Git SHA on Railway; `local` for ordinary local builds                                                                                 |
| X-Request-Id         | New UUID per backend response; useful for matching the structured error log                                                                         |
| Database pool        | Ten active connections, at most 100 queued acquisitions, five-second connection timeout; saturated queue returns 503/Retry-After                    |
| Readiness            | Coalesces concurrent probes, uses a single connection, overall 3.5-second deadline, caches success for five seconds and failure for one second      |
| Shutdown             | Stops workers and SSE streams, stops accepting requests, waits for in-flight HTTP and scheduled jobs, closes the pool; forces exit after 20 seconds |
| Frontend             | Render/chunk errors show a reload action instead of a blank workspace; no automatic replay of writes                                                |

The 25-second Compose stop grace period accommodates normal draining. Hosts may enforce their own shorter termination deadline: check Railway behavior before declaring rollout interruption-free. API writes may have committed even when a client loses its response. Verify state before retrying a non-idempotent action. SMTP delivery can be duplicated if an external server accepts the message before a failed database commit; Resend's idempotency key reduces that risk.

Logs intentionally omit request URLs, query strings, bodies and authentication headers from application error records and Nginx access logs. The status, request ID, method and duration are sufficient for initial diagnosis. Infrastructure/provider logs and Nginx error logs are separate; configure their own redaction and retention. Readiness failures log state transitions, not schema details or credentials.

## Local and CI gate

From the root, use a local test database, not a live workspace.

```powershell
npm ci --include=optional
npm run check
npm audit --omit=dev --audit-level=high --registry=https://registry.npmjs.org
node --test scripts/TestDeployment.mjs
node scripts/CheckMigrationWiring.mjs
docker compose up -d --build --wait --wait-timeout 240
docker compose run --rm --build demo node --test scripts/TestRuntime.mjs
```

GitHub Actions also runs the complete MySQL regression suite, the cloud image smoke test, the runtime dependency audit and the isolated backup/restore test. Do not disable a failing gate to release. Keep official npm registry audit access available.

Use a unique output filename for each local backup (these commands never overwrite the SQL or its checksum):

```powershell
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
npm run db:backup -- "backups/nhipflow-$stamp.sql"
npm run db:restore-check -- "backups/nhipflow-$stamp.sql"
```

Keep the dump and its checksum together, encrypted at rest; separately protect the integration encryption key. The recovery utility is an inspection drill, not a live-restore command. Recovering a new database for real users requires a controlled cutover and explicit review of MFA, sessions, OAuth, outgoing email and automation. Use Railway's own isolated database snapshot/backup process for cloud environments; the Compose utility backs up the local Compose database only. See [data management](data-management.md).

## Staging acceptance (same commit that will go to production)

1. Feature PR → `development`, then `development` → `production`. All required checks must pass.
2. Record the automatically successful staging workflow run ID and compiled SHA. Do not approve an older run after a newer commit is merged.
3. Open the staging URL in a clean browser. Confirm the SPA loads on direct navigation and refresh, not just from sidebar links.
4. Register a new account, log out/in, request a password reset, confirm reset-email delivery, reset the password, enroll and recover MFA. Confirm revoked sessions cannot access tickets or live events. Test with two accounts and separate organizations.
5. Create an organization and Space, invite a member, assign tickets, move stages, edit dates, log work, open sprint reports, confirm notifications and realtime updates. Confirm the second organization cannot read restricted resources or use another organization's API token.
6. Check form submission through Requests, approvals, SLA, customer portal support and files. Review incidents, assets, changes/releases, portfolios, knowledge and governance.
7. Connect the staging Google OAuth client/calendar with a test account; confirm callback and disconnect. Install the staging GitHub App in a disposable repository; validate issue sync, signed webhook delivery and permissions. Ensure staging does not send real customer email or write to production repositories.
8. Check light/dark UI plus desktop/mobile, keyboard controls, empty states and retry paths. Open an old tab before deploying a new commit and verify the reload recovery.
9. Confirm the staging backup/snapshot can be restored separately, and review the staging database/storage usage and application logs. A passing smoke check cannot replace human acceptance of these workflows.

## Production promotion

- Confirm production and staging use distinct databases/volumes, URLs, OAuth/GitHub Apps, webhook credentials and environment-scoped Railway tokens. Do not copy staging data to production.
- Record a recent recoverable production backup, the previous known-good commit, capacity headroom and a support/rollback owner. Review the actual migration plan before approval. This release adds no database migration.
- From GitHub Actions run **Production Deploy** on branch `production`, enter the verified staging run ID and approve the protected GitHub environment. Keep the deployment-enable flags and existing PR rulesets.
- The workflow rechecks the current production tip and staging SHA, deploys the approved source, then checks health, schema readiness, version, several deep links, JavaScript MIME/content, missing-asset 404, unknown-API JSON 404 and auth guard. It does not execute the UI or authenticate with real providers.
- Confirm production manually using a designated test account with minimal access, without creating demo data in customer Spaces. Verify live provider callbacks with controlled resources. Check logs, latency/errors, database connections and usage during the first rollout.

Only after these checks pass, tag the **actual accepted production commit** as `v1.0.0` and publish release notes. Do not tag a different HEAD. The root package already uses version 1.0.0; a version string is not release acceptance.

## Incident and rollback

1. Inspect the deployment and compare `/api/version` with the accepted SHA. Check `/api/health` versus `/api/ready`; an unavailable database should not be treated as a frontend route error.
2. Capture the timestamp, status, request ID if available, affected environment and steps to reproduce. Do not send secrets or unredacted backup/log contents.
3. Stop further promotion. If a rollback is needed, prefer a previously verified application deployment only after checking schema compatibility. Reconcile the branch with a revert PR via development; never force-push production.
4. If schema/data recovery is required, stop writes and use a new isolated/restored database first. Confirm the recovery point and verify access and record counts. A live database restore can lose later writes; it needs explicit operator approval.
5. Re-run staging/production smoke and manually verify impacted flows before closing the incident.

## Remaining operational work after 1.0

These are ongoing operations, not newly promised business modules:

- Set uptime/error alerts, capacity and retention budgets; measure realistic concurrent users and large workspaces before scaling. Shared/distributed rate limiting, event fanout and worker coordination need deliberate design for multiple replicas.
- Schedule encrypted off-site backups and practice isolated recovery. Test external provider credentials, OAuth consent and webhook scopes independently.
- Review dependencies and access regularly; run penetration testing and accessibility testing before broader adoption. Existing limited CSP, process-local rate limits, and SMTP at-least-once delivery are not full enterprise security/compliance guarantees.
- Keep a bug backlog, collect feedback from actual teams and improve features incrementally rather than adding unvalidated modules.
