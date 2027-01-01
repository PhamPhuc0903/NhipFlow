# Request forms & intake queue

This phase adds internal authenticated intake. It is designed for IT support, facilities, access
requests and other team workflows. Keep Custom Space Workflows and GitHub integrations enabled.

## Getting started

From a fresh branch based on the GitHub Issues Sync release, apply the patch at the repository root.

```powershell
git switch development
git pull --ff-only origin development
git switch -c feature/request-forms
# Extract the upgrade ZIP here.
node scripts/CheckMigrationWiring.mjs
docker compose up -d --build --wait --wait-timeout 240
docker compose logs migrate --tail 80
docker compose run --rm --build demo node --test scripts/TestRequestForms.mjs
docker compose run --rm demo node --test scripts/TestSpaceWorkflows.mjs
docker compose run --rm demo node --test scripts/TestGithubIssues.mjs
```

Migration log: `Request forms and intake queue ready.` The migration creates two additive tables,
`request_forms` and `request_submissions`, and marker `request_forms_v1`. Docker Compose and
Railway PrepareCloud run it automatically. No new environment variable, new MySQL instance, seed,
or volume deletion is required. Local without Docker: `npm run db:request-forms` after prior
migrations. The CI migration-wiring check detects missing or differently ordered Setup scripts.

## Use a form

1. Open **Requests** in the sidebar and select a Space.
2. Owner/Admin selects **New form**. Enter its name, instructions, assigned intake reviewer and
   default ticket priority. Add up to ten optional or required Short text, Long text or Single
   choice questions; reorder them using the arrow buttons. Title and description are built in.
3. Turn on **Accept requests**, then save. A disabled form is a draft or closed form; edit it to
   start accepting requests. Closing never deletes submissions or tickets.
4. A member with Space write permission opens the form. Copy link provides an authenticated
   internal link that requires Space membership, not a public form. Fill out the questions.
5. Submit. The server creates a real ticket, assigns the selected reviewer, gives that reviewer
   edit sharing permission, records an immutable snapshot of the original answers and opens the
   ticket. The ticket uses the first Open stage of the Space workflow. All stage requirements,
   automations and notifications continue to apply. The reviewer sees the ticket on Tasks/My Work.
6. In **Request queue**, filter by accessible requests, my requests, assigned requests, review
   state or title/form search. Click the request title to see original answers, initial reviewer
   and linked ticket. Use **Mark reviewed** or **Mark as new**; this is an intake acknowledgement,
   not a ticket transition. Open the ticket to assign, comment, set deadlines and move stages.
7. Edit or close the form later. Previously submitted answers retain the original question labels
   and the form name. Changes apply only to future requests.

## Security and lifecycle

- A form is specific to one Space. Owner/Admin manages definitions; only active members with
  write access can submit. Viewers cannot submit or review. Access to an organization's Space also
  requires organization membership.
- The reviewer must be an active writable Space member at save/publish and at submission. If the
  reviewer leaves, change the form's reviewer before accepting requests. This does not change old
  tickets; reassign/share those individually using existing ticket actions.
- Submitting creates a ticket as the requester, assigned to and explicitly shared with the selected
  reviewer. Other Space members, including admins without ticket access, cannot read the request
  queue entry or original answers. The requester can change ticket shares normally. Original answer
  snapshots are visible to people who can view that ticket; tell users to avoid passwords, tokens
  and other secrets. The ticket creator remains its owner.
- Review state requires current edit permission and a writable Space role, and can be changed by
  the initial reviewer or another ticket editor other than the requester. When the requester is also
  the selected reviewer, that person can review their own request.
- Duplicate submissions using the same form, requester and request key return the existing ticket.
  If the network fails, retry the same unchanged open form. If the page was closed/reloaded after
  an uncertain result, inspect My requests before submitting again. Reusing a key with different
  answers is rejected. Form revision checks prevent submitting against a changed definition.
- Deleted tickets disappear from queues while soft deleted; restoring the same ticket preserves its
  request record. Hard-deleting a ticket or Space also deletes its submission records. Closing a
  form keeps its history. Request forms are capped at 100 per Space, including closed forms.
- Limits: ten questions, up to 12 choices, 200-character title, 4000-character description,
  1000-character answers. API requires the existing authenticated session and CSRF checks.
- No public anonymous intake, external customer portal, attachments in forms, approval gates,
  or automatic SLA escalation in this phase. Use existing ticket attachments and workflow
  features after submission. Review is a separate acknowledgement, not approval.

## Deployment checklist

Merge feature into development after CI quality, Docker integration, Railway image smoke test
and security checks pass. Merge development into production; staging deploys as usual.
Test creating, publishing and closing a form on staging; submit as an ordinary member; verify that
the reviewer sees the ticket, unrelated members cannot see it, and review state works. Then approve
the verified commit for production through the existing release workflow.
