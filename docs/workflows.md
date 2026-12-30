# Workflows

## Upgrade

From the Productivity version, extract the changed files over the repository root, back up MySQL, then run:

```sh
docker compose up -d --build --wait
docker compose logs migrate
```

Migration `05-workflows.sql` adds three tables to the existing database; it does not reset tickets or seed data. On a non-Docker development installation with the earlier migrations installed, use `npm run db:workflows`.

## Ticket templates

Open Workflows and select a Space. Owners and admins can create, modify and delete up to 50 templates per Space. All members can view templates; writers can use them on the Workflows page or from a ticket creation card. A template contains editable title, description, priority, estimated hours, tags and default assignees. Template tickets are independent copies; no date, checklist, comment, dependency, sprint membership or share permissions are copied. Template contents are shared with Space members; don't put confidential personal notes in a shared template.

## Recurring tasks

Writers can configure up to 30 personal schedules per Space, with a ticket draft (optionally copied from a template), daily/weekly/monthly recurrence, next date and optional relative deadline from the creation day. Each schedule belongs to its creator; tickets are created with their account and the normal ticket permissions and notifications. Editing or deleting a template does not affect schedule snapshots. Pause, edit, resume or delete a schedule without deleting tickets that were generated. Changing a schedule that has already run requires its current revision; refresh if the worker advanced it.

The backend checks for due schedules at startup and every 30 seconds (up to 20 per scan). Dates use MySQL's calendar date (Compose uses UTC+07:00). Monthly recurrence remembers the original day (31 January -> 28/29 February -> 31 March). When a server has been offline, one recovery ticket is generated on the current database date, and the cadence advances to the next future occurrence. It does not generate one ticket for each missed day. The new ticket and next occurrence are committed in the same transaction under a schedule row lock, preventing duplicate creation by multiple running workers. Validation or permission failures pause the schedule with a visible error; transient database failures retry on the next scan. Resume after correcting the draft and membership.

To stop background generation without deleting configuration, set `WORKFLOW_WORKER_ENABLED=false` in the root Compose environment and recreate the backend. The same variable can be set in the backend environment outside Docker. The worker is part of the Node.js process, not a separate queue service.

## Automation rules

Owners/admins can configure up to 30 rules per Space. A rule matches ticket creation (optionally matching initial status) or a real transition into a chosen status. There are two actions:

- Set priority.
- Set a deadline only if missing, calculated from the later of today and the planned start date. Completed/done tickets are excluded from this deadline action.

Rules execute as part of the ticket creation or update transaction, including bulk status updates and recurring ticket creation. Status-transition rules only run when the actor has full ticket edit permission; a user with status-only permission cannot cause automatic changes to other fields. The oldest enabled matching rule takes precedence per field; rule-generated updates never trigger more rules. Only actual changes count as executions. The ticket timeline shows generic automation activity without exposing private schedule/rule names. Rules do not change permissions or retroactively modify existing tickets.

## Verification

Use a disposable local development database only. The integration test temporarily creates users, Spaces, tickets and workflow configurations, invokes the worker (which scans due schedules in the test database), and cleans its fixtures.

```sh
docker compose run --rm --build demo node --test scripts/TestWorkflows.mjs
```

The Docker CI job also runs this test. The backend readiness check verifies that the new tables exist.
