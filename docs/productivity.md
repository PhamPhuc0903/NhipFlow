# Productivity and reports

## Upgrade from Agile

Run `docker compose up -d --build --wait`. Compose applies the new additive saved-view migration after the existing migrations. Keep the current data volume; back up MySQL before deployment. For a non-Docker development database with the previous Agile migration already installed, run `npm run db:views`.

## Smart views

In Tasks or a Space, filter by status, priority, scope, sprint, deadline, assignee and dependency status. More filters includes sorting. Save the current filters and board/list mode as a private view. Select a saved view to reapply it, edit the active view to save the current filter set, or delete it. Up to 30 private views per global Tasks list or per Space; names are unique within that scope. Views do not confer access to any tickets.

## Bulk editing

Choose Select tickets and mark up to 100 matching tickets. Pick a status or priority and confirm. Only tickets eligible for the selected operation are submitted; the existing server-side edit/status permissions are enforced individually. Successful changes remain committed even if another ticket fails. The result shows successful and failed counts, and failed tickets remain selected when visible. Filters never silently apply changes to hidden selections.

## Reports

Reports shows a current snapshot of tickets the account can access, with optional Space and assigned-to-me scope. Click a metric, status, priority, member or Space to open the matching task view. A ticket is complete only in the Completed stage. Overdue and due-soon counts exclude completed tickets; the due-soon interval includes today through seven calendar days from today. The report summarizes estimates and actual logged effort; it does not infer each assignee's logged hours. Workload counts multi-assignee tickets for each assigned member, so workload estimates must not be added as a unique project total. Export includes the visible report tickets, with spreadsheet formula guardrails. No historical capacity, velocity or burndown is implied.

## Tests

```sh
docker compose run --rm --build demo node --test scripts/TestProductivity.mjs
```

Use only a disposable local database. This test creates isolated users, spaces and tickets, exercises view isolation, role enforcement and partial bulk updates, verifies report semantics and CSV escaping, and deletes its fixtures.
