# Customer Portal & Service Desk

This additive upgrade builds on Request Forms, Custom Space Workflows, and
Request Approvals & SLA. Existing forms are **not** exposed to customers by default.

## Administrator setup

1. Create a form in **Requests → Forms**. Choose an active internal reviewer,
   questions, priority, and optional approval/SLA policy.
2. In **Service desk**, select a Space you own or administer. In **Catalog**,
   publish the enabled form explicitly. Published forms reflect subsequent edits.
   Turning off the form hides it from the portal (unpublishing also hides it).
3. In **Customers**, enter an existing registered NhipFlow username or email,
   then grant access. Share the sign-in link `/portal?space=<space-id>` privately
   with the customer. The invitation is an administrator-managed access grant,
   not an emailed or anonymous invitation token.
4. In **Knowledge base**, create an article with a title, category and plain
   text body, then publish when ready. Drafts never appear in the customer
   catalog. Edit/unpublish to correct or retire content.
5. Customer portal lists only service desks that granted the signed-in
   account access. Customers can use their independent existing workspaces;
   portal access never creates workspace or organization membership.

## Customer and agent workflow

- Customer opens `/portal` (also available via the workspace sidebar),
  chooses a service desk, searches published catalog or knowledge base, and
  submits a structured request. Idempotency keys prevent duplicate tickets.
- The system creates the real ticket owned by the internal reviewer on behalf of the
  customer; the original requester remains the external account. Existing
  approvals, workflow stages, SLA deadlines and escalation continue to apply.
  The customer never receives the ticket ID, internal description, title edits,
  comments, activity, approval details, assignees, or integration data.
- A customer sees only their own original submissions, simplified statuses
  (Received, Awaiting approval, In progress, Resolved, Rejected), public
  conversation and their own satisfaction rating. Resolved means the ticket
  reached a Completed-category stage. Internal details remain internal.
- In **Requests → Request queue → Request details**, an internal agent with
  ticket edit rights can send **public replies**. Ticket comments remain
  internal. Ticket viewers can read the portal conversation but cannot reply.
  Customer replies notify the authorized initial reviewer/current assignees.
  Customer UI polls open conversations every 15 seconds; there is no separate
  customer email delivery or realtime socket in this phase.
- After resolution, a customer can submit a single 1–5 star CSAT rating and
  optional feedback. The rating is retained on reopen. It cannot be changed
  or submitted twice. Feedback is visible to staff with ticket view access.
- Service desk stats report only portal requests whose internal ticket the
  manager can currently view (requests, currently resolved, average CSAT,
  rating count, resolution SLA met/missed). They are not organization-wide.
- Customer access, service publication and article changes are recorded in the
  existing Space audit log (without storing article or reply content there).
- Revocation blocks access to the service desk and its previous requests.
  Restoring access restores that customer's existing portal history.
  Unpublishing a service does not remove existing submitted requests.
  Archived/deleted tickets are hidden; hard deletion cascades their portal
  records. Existing internal ticket access remains independently governed.

## Migration and checks

The new tables are additive: portal_customers, portal_forms, portal_requests,
portal_replies and portal_articles. No new secrets, packages or database
volumes are needed. Compose and Railway run the migration automatically;
`npm run db:service-desk` is available for manual local migrations after
all previous schema scripts.

```powershell
git switch development
git pull --ff-only origin development
git switch -c feature/customer-portal
# Extract the upgrade ZIP at repository root.
node scripts/CheckMigrationWiring.mjs
docker compose up -d --build --wait --wait-timeout 240
docker compose logs migrate --tail 80
docker compose run --rm --build demo node --test scripts/TestServiceDesk.mjs
```

Expected log: `Service Desk and Customer Portal ready.`

## Boundaries

Registered, administrator-granted customer access only; no anonymous
submissions, automatic customer registration, separate customer-only account
type, automated invitations, customer email replies, attachments, full rich
text/Markdown, article deletion, or customer organization sharing in this
phase. Public replies are plain text; do not share secrets. The service desk
manager role alone does not override the existing ticket visibility model.
Maximum 500 customer grants, 100 articles, and 500 replies per request.
