# NhipFlow Design System — Phase 16

Target release: v1.1.0 (User Experience Update). This phase establishes the shared visual foundation without changing the data model, permissions, workflows, or deployment process.

## Design direction

Adapted from the team's EeasyShopping UI Design Guideline v1.0 (09/10/2026): semantic tokens, one brand across all roles, 60–30–10 visual hierarchy, Light/Dark/System and accessible states. NhipFlow keeps its own blue identity instead of inheriting the ecommerce teal or sale/voucher semantics.

| Visual role  | Target share | Light     | Dark      | Use                                                           |
| ------------ | ------------ | --------- | --------- | ------------------------------------------------------------- |
| Canvas       | ~60%         | `#f8fafc` | `#0b1220` | Main workspace, page background, negative space               |
| Surface      | ~30%         | `#ffffff` | `#172236` | Cards, sidebar, header, forms, panels                         |
| Brand/accent | Up to ~10%   | `#3457ba` | `#a4b8ff` | Primary CTA, active navigation, selected control, link, focus |

This is a visual hierarchy heuristic, not a fixed pixel quota. A dense data table, dialog, or focused form may legitimately devote more area to surfaces. Never color a large section just to reach 10%. Text, borders, charts and functional statuses are not counted as branding.

## Token architecture

- Single source: `apps/frontend/src/config/designTokens.json`.
- `config/theme.ts` maps the same palette into Ant Design.
- `design-tokens.css` is generated from JSON for first paint and custom components.
- CSS roles include `--tm-canvas`, `--tm-surface`, `--tm-ink`, `--tm-muted`, `--tm-brand`, `--tm-on-brand`, `--tm-accent`, `--tm-focus`, `--tm-border`, and `--tm-control-border`.
- `theme-colors.css` retains compatibility for older feature styles; new UI must not add color-name or hexadecimal aliases. Migrate feature-specific legacy tokens during the following page-level UX passes.
- To modify a palette, update both theme entries in JSON, run `node scripts/SyncDesignTokens.mjs`, and run `npm run check:design`. The quality CI job rejects desynchronized CSS and failed contrast assertions.

### Typography and spacing

Inter Variable (SIL OFL 1.1) is self-hosted in the frontend with its license served at `/licenses/Inter-OFL.txt`, 100–900 weights, Latin and Vietnamese glyph coverage. No runtime font CDN request is needed. A system font remains the fallback.

Use 14px for dense productivity UI, 13px metadata, 26px page headings (22px on small screens), and 16px section/card headers. Spacing scale: 4 / 8 / 12 / 16 / 24 / 32px. Shared radius: 8px controls, 12px cards. Standard controls remain 36px for desktop information density; use the 44px large/auth control size for touch-oriented primary actions. Full mobile navigation and density options are later phases.

### Semantic colors

| Role    | Light     | Dark      | Usage                                   |
| ------- | --------- | --------- | --------------------------------------- |
| Neutral | `#59677a` | `#a5b3c7` | Open, low priority                      |
| Info    | `#245d9b` | `#93c5fd` | In progress, normal priority            |
| Done    | `#0f766e` | `#5eead4` | Work finished, pending final completion |
| Review  | `#6941b5` | `#c4b5fd` | In review                               |
| Success | `#16794c` | `#6ee7a5` | Completed, successful operation         |
| Warning | `#995600` | `#fbbf24` | High priority, attention                |
| Danger  | `#b42332` | `#fda4af` | Urgent, errors, destructive actions     |

Each role has a matching subtle background. Use text and icons together with color; standard workflow categories and priorities share their palette between board, ticket, report, schedule and timeline. Custom workflow stage colors remain saved and are rendered as configured, with contrast-aware text where they form a filled badge/bar. The workflow editor continues to use actual stored hex values.

## Theme and interaction

System is the default if there is no saved preference. Manual Light or Dark overrides it. The HTML bootstrap applies the preference before React renders; the AppearanceProvider follows system changes and persists choices in local storage. Primary solid controls use white text in Light and dark navy text in Dark. Focus rings use the semantic focus color. Destructive actions must remain distinct from brand actions.

Avoid large tinted hero blocks, excessive shadows, and ornamental gradients. Use named tokens rather than raw colors for the refreshed shell, authentication, dashboard, task cards and customer portal. Data visualization and custom user-defined colors can remain exceptions where their purpose warrants it.

## Acceptance checklist

- Run format, lint, TypeScript, production build, and design token/contrast checks.
- Test Light, Dark, System, persisted preference after reload, first paint, and keyboard focus.
- Verify primary buttons (including header Create), navigation selection, error/warning/success information, input boundaries, board cards and portal surfaces.
- Test desktop and mobile; preserve access to existing functionality and custom workflow colors.
- Verify Vietnamese glyphs and wrapping before the bilingual release. Automated token-pair tests are not a complete WCAG audit; page-level checks continue through later phases.

## Next phases

17. Navigation grouping, favorites and responsive shell.
18. Onboarding and empty states.
19. Dashboard, Kanban, Ticket Detail and data-table interaction polish.
20. Accessibility, mobile and density settings.
21. English/Vietnamese internationalization.
22. UI regression, performance audit and release.

## Phase 17 — Navigation and favorites

The desktop shell and mobile drawer use the same navigation catalog and preferences. All 24 existing destinations remain available in the command palette and are organized into Workspace, Project management, Service management, Collaboration, and Configuration. Workspace and Project management start expanded; other groups can be opened as needed. Common workspace links remain one-click destinations on the collapsed rail, with grouped keyboard-accessible menus for other destinations.

- The Favorites section supports pages and individual Spaces. Star a row to pin it, or star it again to remove it. On desktop the star is shown on hover/focus or when pinned; on touch it is always visible. The collapsed rail exposes existing favorites; expand it to edit favorites.
- Compact sidebar mode, expanded groups, the Space tree and favorite paths are scoped to the signed-in account in versioned local browser storage. Preferences persist after refresh but are not synchronized between devices. No names, email addresses, or tokens are stored by this preference record.
- Entering a destination opens its parent group and, for a Space route, the Space tree. A user can close a group again on the same route; a closed active group remains highlighted.
- Space links are resolved only from the authorized Workspace API result. Existing backend membership and role checks remain authoritative; no new permissions are granted by Favorites. A missing or inaccessible Space is not displayed.
- The surface remains neutral; only selected destinations, pinned stars and actionable focus use the brand accent. Mobile navigation uses the same hierarchy in a drawer with 44px touch targets.

Run `npm run check:navigation` to verify route grouping, deep-link matching, preference validation and isolation, favorites, and missing Space visibility. The quality job runs this check separately from Docker integration tests, and `node scripts/CheckMigrationWiring.mjs` validates the CI wiring.

## Phase 18 — Onboarding and empty states

Overview offers a dismissible, nonmodal setup guide after the Space and ticket API results load successfully. The two core milestones are based on real accessible Spaces and tickets, not simulated interactions. A user with existing tickets is not prompted automatically; Setup guide in the Overview toolbar reopens the guide. Dismissal and an explicitly opened guide persist per account on the current browser. The guide never blocks navigation, creates demo rows, or grants extra permissions.

- Create an independent Space and a ticket through the existing forms. The ticket form opens the actual ticket after saving.
- The optional teammate step checks members of one accessible owner/admin Space. It reuses Space membership settings to add a registered account, not an email invitation. Viewers cannot create tickets or manage membership in a read-only Space. Completion of the optional step does not affect core progress.
- Shared EmptyState presents a plain neutral surface, an actionable next step, and a short contextual explanation. Spaces, Tasks, Pages and Notifications distinguish missing data from search/filter misses and read-only access. Loading and API failures are not first-use empty states.
- Run `npm run check:onboarding` for setup state and role rules. The quality job runs this with the other frontend checks and the migration wiring check validates its presence.

## Phase 19 — Core workspace UX

Overview metrics and stage counts link directly to filtered ticket lists, including the selected Space. Upcoming deadlines now mean the next seven days (inclusive), using the same shared rule as Tasks. Deadline labels distinguish today and overdue; completed tickets are not overdue.

Tasks uses a semantic, horizontally scrollable List table instead of reusing Kanban cards as rows. Title, Space, description, tags, status, assignees, priority, due date, estimate, sprint, checklist and logged time remain available. Select tickets and inline status/assignee edits use the existing permission-aware API. Sort by title, priority or deadline from the list headings; the current URL remains shareable. Applied filter chips can be removed one at a time even when advanced filters are closed. Applying a saved view clears transient custom-field and stage filters that are not saved in its query. The global board continues to group by standard categories while Space boards use configured stages; jump-to-stage navigation and valid-drop checks now use the actual Space workflow. Server-side rules remain authoritative.

Ticket Detail separates properties and description from Work, Custom fields, Attachments, Development & links, and History tabs. Panels mount on first visit and remain mounted while switching tabs. Saving and confirmed saved feedback use the existing asynchronous update flow. Comments are available via the visible Comments control; on compact screens they open on demand. No database schema, routes or credentials are changed.

The workspace UX test runs via `npm run check:workspace-ux` on Node 22+ with explicit TypeScript stripping, and is registered in quality CI and the migration wiring check.

## Phase 20 — Accessibility, mobile and display density

Account settings now expose Comfortable and Compact density and an independent Single-key shortcuts switch. Preferences persist per browser in the versioned `tm-display-v1` local-storage record; they are not account-synced. Comfortable is the default. The first-paint HTML applies the saved density, and compact Ant Design sizing and workspace spacing only activate at widths of at least 768px with a fine primary pointer. Fonts and contrast tokens stay unchanged.

On small screens, the ticket List renders the same semantic table as stacked cards with visible field labels, sorting, bulk selection, inline status and assignee controls. Desktop retains the table and pins the identifying column during horizontal scroll. The mobile filter toggle hides secondary controls but not the current search or applied filter chips; saved views and custom filters are available by expanding it. Other specialist data tables retain their horizontal scroll areas.

Keyboard users can Tab to the Skip to main content link, navigate directly to the main landmark on path changes without disrupting query-only filters, use status selection instead of dragging cards, and search/close the assignee popup with keyboard focus restored on explicit close. Letter shortcuts can be disabled while Ctrl/Command + K remains enabled; shortcuts ignore interactive controls, open dialogs, IME composition, repetitions and unintended modifiers. The built-in reduced-motion policy remains active.

Run `npm run check:display` (explicit TypeScript stripping on Node 22+) alongside the other quality gates. This phase improves selected workspace controls and mobile layouts; it is not a claim of formal WCAG conformance. Full application-wide accessibility/performance regression continues in Phase 22.

## Language and localization

NhipFlow supports English and Vietnamese UI copy through `apps/frontend/src/i18n`.
`LocaleProvider` keeps the preference in `tm-language-v1` in browser storage. English is
the default and unknown values fall back to English. The account menu, authentication
screen and Profile language setting switch locale without a router reload or data
migration. The HTML language attribute and Ant Design locale follow the preference.

Use `useLocale().t` for static interface text, with English source phrases as catalog
keys and named placeholders for dynamic values. Add corresponding Vietnamese entries
in `vi.ts`. Do not translate URL paths, API enum values, record keys, user names, ticket
titles or user-authored text. Display built-in workflow stage names with
`displayStage`; a renamed stage or a custom stage is preserved. Dates and numbers can
use the selected locale; retain ISO dates and numeric payloads for APIs.

Server-generated errors, stored notifications, user-defined workflow content, integration
payloads and some specialist explanatory messages can remain in their original language.
This release localizes navigation and the principal frontend controls without changing
the backend data model or translating historical content. Audit additional business
terms and long-form notices in future feature reviews.

Run `npm run check:locale` in quality CI. These tests cover fallback, navigation labels,
interpolation, Intl formatting and stable workflow keys.
