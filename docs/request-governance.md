# Request approvals & SLA

This upgrade builds on Request Forms and Custom Space Workflows. Approval and
SLA policies are optional and attached to each form. Existing forms and requests
continue to work with no approval gate or SLA; publishing a policy does not
retroactively change already submitted requests.

## Configure and use

1. In **Requests → Forms**, create or edit a form as a Space Owner/Admin.
2. Under **Approval workflow**, add up to five distinct active writable members
   and arrange their sequence. Leave the list empty if no approval is needed.
3. Optionally enable **Service level targets**. Set response, resolution and
   warning minutes. Resolution must be at least response; warning must be less
   than response. Choose an optional escalation contact (active writable member).
4. Use the default 24/7 clock, or enable **Count working hours only** with the
   fixed UTC offset, weekdays, one daily working interval (at least one hour),
   and up to 60 holiday dates. UTC+07:00 suits Vietnam. Fixed UTC offsets do not
   automatically follow daylight saving; the clock has no lunch break.
5. Publish the form. A member submits it; the existing reviewer gets edit access,
   configured approvers and escalation contact get view access, and the first
   approver receives a notification. The submitter cannot be one of the configured
   approvers, so use a separate form or different independent approvers in that case.
   Never collect passwords, tokens or confidential secrets in request forms.
6. Approvers open **Requests → Request queue → My approvals**, then request
   details. Only the currently assigned approver can approve or reject.
   Rejection requires a reason. All decisions and comments are visible to people
   who can view the linked ticket; subsequent approvers are notified in order.
7. Tickets cannot leave the Open category before all approvals. This applies to
   normal ticket moves, bulk moves and integrations through TicketService. If
   rejected, the request remains in Open, and a fresh submission is required.
   Approval does not automatically change the stage; the reviewer still moves
   the ticket through the configured Space workflow.
8. Use **Request details** on the ticket to access the original request, SLA
   deadlines and approval history. Review state is separate from approval;
   marking reviewed is not approval.
9. If an approver leaves or loses ticket access, a non-requester Space manager
   who also has ticket edit access can replace the current pending approver.
   The replacement must be independent, an active writable member and already
   have ticket view access (the ticket owner explicitly shares first). No
   implicit grants or manager visibility bypass. Prior completed steps are
   retained, and the replacement is recorded in ticket activity.

## SLA definition

- Two deadlines are snapshotted at submission. First response means the first
  time the intake reviewer marks the request reviewed. First resolution means
  the first transition to a Completed-category stage, not merely Done.
- Both clocks begin at submission and include approval waiting time. Working
  hours mode excludes time outside the configured windows and holiday dates.
- Deadlines are stored as epoch milliseconds and returned as ISO timestamps.
  UI displays browser-local time. Warning begins at the configured number of
  working minutes before each deadline. A clock completed exactly at its
  deadline is met; completion after the deadline is missed.
- Marking a request new again or reopening a ticket does not reset a finished
  clock. Rejecting a request cancels unfinished clocks (already completed
  clocks retain their outcome). A rejected ticket can be archived normally.
- A 30-second backend worker sends warnings and breaches to the initial
  reviewer, current assignees and current approver, only while they still have
  access. Breaches also notify the requester and configured escalation contact.
  Alerts are deduplicated in transactions; if a worker wakes after a deadline,
  it sends only the breach. Existing notification/email preferences apply.
  Escalation means alerting a person, not reassignment or automatic approval.
  The existing WORKFLOW_WORKER_ENABLED=false setting disables the scan.
- Queue metrics apply to the current Space, scope, review-state and search
  filters, and to all matching accessible requests, not just the current
  page. A request can have one clock overdue and the other at risk; the two
  counters are therefore not mutually exclusive.
- Policies are frozen for each submission. Changing form settings affects
  future requests only. Soft-deleted tickets are omitted from metrics and
  alerts; restoring the same ticket restores its original deadlines/history.
  Hard deletion removes governance records by foreign key cascade.

## Migration and CI

The additive migration creates request_governance and adds a nullable
governance_policy column to request_forms. It is independent of local
database data and is automatically run by Compose and Railway PrepareCloud.
No extra environment variables or new dependencies.

```powershell
git switch development
git pull --ff-only origin development
git switch -c feature/request-governance
# Extract the upgrade ZIP in the repository root.
node scripts/CheckMigrationWiring.mjs
docker compose up -d --build --wait --wait-timeout 240
docker compose logs migrate --tail 80
docker compose run --rm --build demo node --test scripts/TestRequestGovernance.mjs
docker compose run --rm demo node --test scripts/TestRequestForms.mjs
docker compose run --rm demo node --test scripts/TestSpaceWorkflows.mjs
```

Expected migration log: `Request approvals and SLA ready.`
Local without Docker: `npm run db:request-governance` after prior migrations.
Do not delete the database volume. Confirm staging has the same release
commit and migration marker as production before promotion. Test submit,
sequential approve/reject, permission isolation, SLA display and workflow
moves on staging before approving production.

## Scope

Sequential approvals only, not parallel voting/quorums or conditional
branches. No automatic suspension for customer wait, repeated SLA cycles,
or automatic reassignment. No public/anonymous form endpoint. Policy settings
do not grant blanket access to resources outside the request ticket.
