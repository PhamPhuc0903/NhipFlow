# Agile workflow

## Upgrade

Docker Compose runs the additive migration automatically:

```sh
docker compose up -d --build --wait
docker compose logs migrate
```

Keep the current database volume. Never use `docker compose down -v` to upgrade. Back up the database before a deployment. For a local MySQL installation with the existing backend environment configured, run `npm run db:notifications`, `node --env-file-if-exists=apps/backend/.env scripts/SetupTicketDates.mjs`, then `npm run db:agile`. The Agile migration can safely be run again.

## Planning

- Open a Space and choose **Planning**. Incomplete tickets not assigned to a current sprint appear in Backlog.
- Space owners and admins can create, edit and delete planned sprints, start one sprint per Space, and complete it. Use the goal and start/end dates to communicate the scope.
- Ticket editors can move tickets into a planned or active sprint, or return them to Backlog. Use **Board** for the sprint-filtered Kanban.
- Completing a sprint records the completion flag and estimate for its tickets; unfinished tickets return to Backlog. Closed sprints remain available in History.
- Progress and CSV exports use only tickets visible to the signed-in user; historical completion and estimate are fixed at closure, while labels, access and other ticket metadata may change. This is a snapshot report, not a daily burndown chart.

## Execution

Open a ticket to manage its checklist, dependencies and worklogs. Ticket editors create, rename and delete checklist items and dependencies. Users who can move the ticket can check items and record time; each user can delete their own worklogs. Logged time is entered manually in minutes, not recorded by a live timer. Work dates cannot be future dates.

Dependencies link visible tickets in the same Space. Cycles and self-references are rejected. A ticket waiting for a visible unfinished ticket shows a Blocked indicator; the warning does not prevent an intentional status change. Existing ticket access rules remain in effect.

## Verification

```sh
docker compose run --rm demo node --test scripts/TestAgile.mjs
```

Run against a disposable local development or Compose database, not a production database. The integration test creates isolated users, spaces and tickets, checks role restrictions, sprint lifecycle, checklist, logs, dependency cycles and historical snapshots, then removes its fixtures.
