# Data management & production readiness

## Upgrade an existing installation

Use the new Compose migration job. It creates two additional tables and does not drop or recreate the database:

```powershell
docker compose up -d --build --wait
docker compose logs migrate
```

For a local non-Docker development database, run the existing migrations in sequence and then `npm run db:production`. This migration is safe to rerun.

## Import, export and recovery

Open **Data management** in the sidebar, then choose a Space.

- **Import & export**: download the template. CSV uses UTF-8, comma separators, quoted fields, and the exact template header. Each import supports 1–100 records and up to 32 KiB. Each valid row creates a new ticket; blank status and priority default to `open` and `normal`. Use statuses `open`, `in progress`, `in review`, `done`, `completed`; priorities `low`, `normal`, `high`, `urgent`. Estimates are hours, dates use YYYY-MM-DD, and tags are a JSON string array inside the CSV cell. Invalid rows block the entire import. Preview before confirming. Retrying the same upload request is idempotent; deliberately reselecting the CSV starts a new batch. Existing tickets are never updated by import. The regular creation workflow and automation still apply.
- Export includes only tickets the caller can view in the selected Space, up to 2,000 tickets and 8 MiB per export. This is a field transfer, not a complete backup. Comments, assignees, access rules, attachments, custom fields, sprint links and other relations are not included. Import large exports in smaller batches. Formula-like values are escaped with a leading apostrophe for spreadsheet safety; the importer preserves it.
- **Trash**: restore your own deleted tickets in an active Space where you have write access. The original ticket ID, comments, tags and history are preserved when they were soft-deleted with the ticket. Former or re-invited members do not regain old grants, and old notifications are not restored. There is no permanent-delete button or automatic purge. This does not restore deleted Spaces or Pages.
- **Audit log**: Space owners and admins can inspect new Space creation/rename, membership changes, and capacity changes. Deletion of a Space is recorded but inaccessible through the UI while that Space is deleted. No private ticket content, tokens or credentials are included. Logging starts after migration; it is not a complete or tamper-proof security audit.

## Active sessions and appearance

Open **Account settings** from the avatar menu. The session list shows up to 100 active sessions, excluding expired and revoked sessions, without exposing session tokens or IP addresses. Sign out individual other sessions, or all others. The current device is kept signed in. To log out the current device, use the normal Log out action. Revocation affects subsequent authenticated requests; it cannot undo a request already being processed.

Appearance can be Light, Dark, or System; the preference is stored in this browser. Use the avatar menu to switch directly between light and dark.

## Operator-only database backup and recovery

Run from the repository root with Docker Desktop running and the existing Compose database healthy. Keep backups under the ignored `backups/` directory or a protected directory outside the repository. Never expose the SQL file in a public URL or commit it.

```powershell
npm run db:backup -- backups/tm-2026-12-29.sql
npm run db:restore-check -- backups/tm-2026-12-29.sql
```

The first command creates the SQL dump and a separate SHA-256 checksum. Neither file is overwritten if it already exists. It uses a transactional MySQL dump (including binary attachment content, routines, triggers and events). Do not run database schema migrations while taking a dump. A checksum detects accidental corruption; it is not proof of authenticity.

The second command checks the checksum and creates a **separate isolated MySQL 8.4 container**, with no host ports or Docker networking. It imports the backup, checks core tables and tenant access routines when present, revokes restored sessions and temporary authentication tokens (including MFA login challenges), disconnects restored Google credentials, disables API tokens, GitHub integrations, pending invitations, recurring schedules and pending email deliveries when those tables exist, and leaves the event scheduler disabled. Enrolled MFA factors and their recovery codes are retained. The source dump is not modified. The command prints the recovery container's name and inspection/removal commands. It does **not** overwrite the active Compose database or automatically reconnect the app. When finished, remove only that recovery container and its anonymous volume using the printed command.

The recovered data contains personal information, password hashes, attachment contents and possibly OAuth credentials. Encrypt backups at rest, protect their directory with OS permissions, keep copies off-device, and set a retention policy. On Windows, Unix file modes do not reliably restrict NTFS access; set folder ACLs. Keep recovery containers private and discard them after verification. For a live disaster recovery cutover, arrange downtime, verify the recovered schema and data, rotate sensitive credentials as needed, invalidate restored authentication/OAuth state, then have an operator replace the database using a controlled process. Never run `docker compose down -v` on a live stack.

## Deployment checklist

- Set APP_PUBLIC_URL to the exact HTTPS public origin and configure a trusted TLS reverse proxy.
- Keep MySQL private; use distinct root/application credentials and a secret manager on the deployment platform.
- Keep auth cookies, Origin checks, session revocation and per-account rate limits enabled. The built-in limits are per-process, not a distributed rate limiter.
- Nginx adds browser security headers, including frame-ancestor restrictions; a more restrictive full CSP, shared rate limiting, monitoring, backup rotation and disaster-recovery drills are deployment-specific tasks.
- Run `npm run lint`, `npm run format:check`, `npm test` and integration tests on a disposable database. The CI Docker job includes `TestProduction.mjs`.

This release improves operational readiness but does not certify the application for unsupervised Internet-facing production.
