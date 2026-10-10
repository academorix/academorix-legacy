# Spec 056 — Academorix Console UX standard (owner brief, 2026-10-10)

Status: **governing standard**. Owner review of the live console, 2026-10-10. Where this brief and
spec 051 disagree, this brief wins; spec 051 remains the route / IA plan. Decisions on the brief's
open questions are in `decisions.md`.

**The rule above all others:** do not let individual agents invent UI patterns. Before building,
find the interaction in the Academorix design system. If it exists: reuse → configure → compose.
If not: check HeroUI / HeroUI Pro (web) or HeroUI Native / Native Pro (mobile) → extend the theme →
create one reusable primitive → use it everywhere. Never a one-off component. No shims, stubs,
placeholders, TODOs, "coming soon" or fake controls: what ships works end to end.

## 1. Principles

- HeroUI / HeroUI Pro first: their components, theme tokens, variants, slots and composition.
  Inspect the Pro catalogue before building anything. No parallel custom primitives.
- Tokens, not per-component colours or styles.
- Consolidate features different agents built separately into shared patterns: search, filters,
  compact mode, column customisation, KPI groups, action bars, page actions, bulk actions, drawers,
  pagination, status badges, context menus.

## 2. Application shell

HeroUI Pro App Layout as the shell: collapsible + auto-collapsing sidebar with persistent
preference and an obvious expand/collapse control, header, breadcrumb / context, global search,
command center, account menu, right-side contextual sidebar, Dashboard Studio, mobile sheets.
Stronger academy switcher and logo presence (on brand).

**Mobile web** is not a squeezed desktop: sheets for navigation, filters, account, preferences,
command / search, contextual workflows, column customisation, multi-step flows — same IA.

**Header** (first-class component): sidebar toggle, academy / context switcher, breadcrumb, global
search / command center, **language switcher (moved out of the account menu)**, account menu
(account things only).

**Preferences drawer** (desktop + mobile, global, never per page): appearance (light / dark /
system), density (comfortable / compact, maybe dense), sidebar (always expanded / auto-collapse /
remember), language, digit format, date format, time format, timezone.

## 3. Command center (⌘K / Ctrl+K)

Raycast-like, native to Academorix: navigation, pages, people, athletes, teams, branches,
documents, settings, actions, filters, recent, frequent, contextual actions (on an athlete: edit,
documents, register, transfer, invoices, send message), help. Architecture ready for AI from day
one. Every action with a shortcut shows HeroUI `Kbd`.

## 4. Dashboard Studio

A real dashboard per role (KPI groups, trends, charts, activity, alerts, progress, operational
widgets), editable: add / remove / reorder / drag / configure / resize widgets, saved layouts, the
right contextual panel as widget library / config.

## 5. Help & support

FAQ, topics, tutorials, getting started, contact (phone, email, WhatsApp), contextual help, branded
banners + restrained animated illustrations. A data-driven help library (100–150+ topics) managed in
Academorix Studio, never hard-coded in pages.

## 6. Authentication

Academy discovery: input width, spacing, action placement, icons, placeholders, hierarchy. Methods:
email + password, magic link, Google, Apple, passkeys. Redesigned card hierarchy; the back button on
the expected side everywhere; brand-themed inputs and actions.

## 7. Performance

Interactions feel slow (navigation, menus, onboarding, auth transitions, drawers, mutations); a
refresh sometimes makes it faster. Investigate DOM size, re-renders, network waterfalls, client
fetching, loading states. Immediate feedback, no artificial delays; optimistic updates where safe,
skeletons, progressive rendering, caching, correct invalidation.

## 8. Page layout, KPI groups, tables, actions

Every CRUD page: Page Header (title, subtitle, page actions) → KPI group → Action bar (search,
filters, view controls, bulk actions) → content (table / cards).

KPI groups on every relevant CRUD (total, active, inactive, pending, trends, growth, warnings,
revenue, capacity, utilisation, completion…), composable — never raw numbers.

Tables, one system: sort, search, filter, pagination (10 / 20 / 50 / 100, `1 2 3 4 … 20`,
prev / next, "Showing 21–40 of 238"), page size, column visibility / order / resize, responsive,
density. **Column customizer**, one shared component: show / hide, reorder (drag, dnd-kit), rename
where allowed, reset.

Actions: page actions (create, import, export, configure), bulk actions (activate, suspend,
archive, export, assign, delete), row actions (concise menu with icons; dangerous actions visually
separated).

## 9. Status semantics, radius, dark mode, toasts

- Status (active, inactive, pending, suspended, archived, draft, published, processing, failed),
  eligibility (eligible, ineligible, partially eligible, unknown) and attention (action required,
  review required, warning, blocked) are **separate dimensions**. Brand sport colours stay
  authoritative. All via tokens; later user-customisable within the system.
- Radius from the Academorix brand tokens for cards, inputs, buttons, tables, drawers, modals,
  badges, containers — not HeroUI defaults where they conflict.
- Dark mode: distinct background / surface / elevated / card / border / hover / selected levels,
  set globally in the theme.
- Toasts: HeroUI toast themed via variants (contrast, close button, icon, status, spacing,
  placement); success / warning / danger / info; operational warnings look like warnings.

## 10. Drawers and the drawer stack

Drawer primitive: Header (back, title, context, close) · Sub-header (tabs / steps / context) ·
Content · Footer (secondary, primary). Widths only `sm md lg xl full` tokens.

`DrawerStack` (one reusable implementation): Athlete → Guardian → Edit guardian. The active drawer
has focus; previous ones stay visible behind — slightly scaled, subtle shadow, reduced opacity,
correct z-index, no interaction (native layered-sheet feel, not overdone). Escape / backdrop close
the current layer only; unsaved changes → "Cancel / Discard changes"; closing returns to the
previous drawer. **Cancel in a stacked flow returns to the drawer below, never cancels the stack.**

**Drawer vs page rule:** drawer for contextual CRUD; full page for a substantial workspace (e.g.
season detail). Standardise per this rule everywhere.

## 11. Imports

Drawer stepper by default: Upload → Map → Validate → Confirm → Complete; header back / step /
close, footer back / next / finish. Full page only for very large flows.

## 12. Documents

View (PDF opens), edit, **replace**, archive, delete where authorised, expiry management, validation
status, drop-zone upload. Metadata explained with info: type (combobox), name, number (what it is),
issued, expiry, status. Replacing an expired / invalid document with a valid one makes the status
valid again. View icon in the list.

## 13. People 360

One profile architecture for Athlete, Guardian, Staff, Coach; same shell, role-specific modules:
`← Back · [Avatar / cover] Name [Status] [•••] · ID · Role · Organization` → tabs (Overview,
Documents, Activity, History, Finance, …) → content → footer.

- **Athlete 360:** wider; photo; cover / banner; Global ID; status; team; age / category;
  guardians; documents; consents; enrollment; transfers (normal-width drawer, not full width);
  goals; billing (with KPIs); history (HeroUI Pro Timeline); attendance; performance; player card
  **with the player photo**. ••• menu with icons (suspend, archive, …); the summary must not shift.
  Fix the toggles that don't work.
- **Guardians:** relationship badges (Mother, Father, Primary guardian, Emergency contact), never
  "Guardian 1". Guardian edit stacks over the athlete; wider edit with grouped sections instead of
  toggle-toggle-toggle; info popovers. "All invoices" from a guardian opens Finance filtered to that
  payer. "Link a guardian": better layout; Cancel returns to the guardian drawer.
- **Staff 360:** profile, documents, certificates, experience, CV, passport, visa, expiry tracking,
  expenses (staff record their own where authorised), payroll, salary, insurance, flights, annual
  benefits, compensation, other benefits, timeline, audit.
- **Coach 360:** profile, teams, matches, schedule, sessions, KPIs, performance, achievements,
  milestones, attendance, player outcomes, career timeline from joining to now, documents,
  certifications, experience.
- Team selectors show the team avatar / logo, name, sport, age group.

## 14. Timeline and collaboration (platform-wide)

History is a **HeroUI Pro Timeline**, reusable everywhere. Every relevant entity (athlete, team,
session, drill, plan, document, invoice, order, staff, coach, Studio document) gets an Activity
section like Shopify / Linear: timeline + comments with mentions, replies, attachments, reactions,
edit, delete, resolve, pin; presence. Studio comments can anchor to objects / coordinates.

## 15. Forms

HeroUI Pro controls; **every select with real option volume is a searchable ComboBox**. Group
settings in sections / cards / info blocks instead of repeated toggles; toolbar toggles keep the
label on the same line. Errors clear, actionable, localised, consistent, backend-authoritative with
immediate client feedback; improve every error message across the app.

**Form builder:** schema-driven (sections, fields, validation, conditional logic, visibility,
required, submission config), versioned schema rendered on web and mobile, visual drag-and-drop
builder — for registration, seasons, enrollment, applications, custom academy forms. Not raw HTML,
not a Google-Docs editor.

**Document templates:** type, variables, branding, versioning, preview, publish, archive, edited in
a structured rich-text editor (not raw HTML).

## 16. Global ID (day one, every entity)

`global_id, entity_type, tenant_id, created_at, updated_at, version`; readable ids such as
`ATH-000123, GRD-000456, STF-000231, COA-000087, BRN-000012, SEA-2026-001, DOC-000981`, used in
URLs, forms, documents, audit, import / export, search, ⌘K, QR, API, integrations, collaboration,
support. Every entity has **Copy ID**. Wire the Global ID link end to end.

## 17. Academy, branches, facilities, regions, seasons, teams

- Academy is the top-level area. Branch detail: overview, map, opening hours, facilities,
  resources, teams, staff, capacity, operations, maintenance, notes, activity. Hierarchy explicit:
  Academy → Branch → Facility → Sport → Team → Age group; every tree node shows its entity type.
- Facilities: type, location, capacity, availability, opening hours (easy copy of days / times),
  resources, maintenance, notes, operational status, history, icons. (3D academy / pitch view:
  later, after the hierarchy is stable.)
- Regions: name, country, branches, currency (searchable selectors) — editable; nothing more unless
  needed.
- Seasons: upcoming / active / closed / archived lifecycle in subtitle + status. Season detail is a
  full page (workspace rule).
- Teams: unified drawer (name, sport, age group, level, capacity, branch, season, head coach).
  Tables with KPI groups, status, progress bars (roster capacity, attendance, registration,
  performance, season progress), coach, season, density, column customizer.
- **Roster Focus Mode** (also attendance, sessions, match ops, live dashboards only): full screen,
  key numbers, progress, live metrics, minimal chrome.
- Real-time UI from backend events (attendance, roster, sessions, capacity, check-ins, trials,
  bookings, collaboration) — animations show real state changes.

## 18. Settings (revise every page, one by one)

Each settings area: hero / banner (small, 50–100 px OK) with illustration, short explanation, docs
/ video, theme-backed section colour per domain (sport, terminology, finance…), info popovers,
**sticky / floating Save · Discard bar** while scrolling. Specific issues:

- Regions not editable → fix. Invoicing entity wrongly lives under Organization → refactor
  invoicing (who invoices whom) to be seamless. Units & ID formats "coming soon" → implement.
- Support & programme: toolbar toggle label on the same line.
- Seasons & registration: only the system-wide season-registration settings.
- Payments: introduce **Academorix Pay** + a **merchant wallet** (collect, withdraw); payment
  methods as apps in the **App directory / marketplace**, shown in Payments once enabled; show
  cards / methods properly. Clarify parent wallet settings.
- Memberships & discounts: add **coupon codes / promotions** usable for sessions and memberships,
  not only orders; **referral program** (dashboard, mobile invite flow, landing page sign-up,
  under Marketing).
- Notifications: categories, quiet hours, templates at scale (search / filter / paging — 1,000
  templates must be manageable).
- Safeguarding: explain the DSL rota, supervisor ratio, pickup policy; recent pickups paginated;
  document / consent expiry; age info popovers; illustrations.
- Locations vs facilities vs branches: remove duplication (one source, links not copies).
- Calendar & sync: make clear what "subscribe" does for whom; full calendar settings and
  integrations.
- Language: manage translations, not just pick one.
- **Website: a full tenant website system** — each academy gets a dynamic website (new web app like
  the Academorix landing, resolved by subdomain / custom domain via bootstrap settings: logo,
  colours, menu, footer, sections, SEO, OG, images). Pages with WordPress-like **templates**
  (policy, terms, membership…); policies live there.

## 19. Commerce and finance

- Order drawer wider, product image, variants, fulfilment. Catalog / products manageable and
  visible. Decide where wallet and discounts live (wallet under Payments + Commerce views).
  Payment plans = instalments (BNPL-like) — label clearly.
- Finance: Overview first with extensive KPIs (or in Reports); **invoice PDF in Arabic and
  English** (view / print / download); payments link goes to payments, not orders; expenses use
  the drop zone; **full payroll** (staff + user payroll).

## 20. Front Desk = POS

Default front-desk view is a POS: check-in, check-out, new booking, member search, QR scan,
reservation lookup, cashier open / close, cash handling, payments, receipts, daily transactions.
The dashboard stays available.

## 21. Wallet passes

Apple Wallet + Google Wallet + shareable card for athletes and reservations, QR from a secure
revocable identifier (attendance, check-in, ID, access control) — no personal data in the code.

## 22. Sessions / trials

Review end to end with the standard page / action / drawer patterns: full-screen layout, filters,
new trial, new session, invite, attendance, status, scheduling, empty / error states, real-time.

## 23. Coach Studio = an application mode

Entering Studio collapses the app sidebar; Studio owns the viewport:
`CoachStudioShell = StudioHeader (← back, sport, document type, saved state, •••) + StudioToolbar
(grouped, contextual — not 30 buttons) + StudioViewport + StudioContextPanel (right, collapsible:
Properties · Formation · Layers · Board · Comments, contextual to the selection) +
StudioCommandMenu + StudioComments + StudioStatusBar`. Modes: Normal · Focus · Presentation.

- **Own context menus** (no browser menu), object-aware: player (replace, remove from field,
  duplicate, add comment, view athlete, properties), arrow (edit, duplicate, change type, comment,
  delete), generic (edit, duplicate, copy, paste, bring forward / send backward, comment, delete).
- **Live cursors** (name, avatar / colour, selection, current object, presence; fade on idle),
  comments anchored to objects, mentions.
- **Drills as a timeline of board states** (scene / state model with per-step transformations,
  not duplicated boards): play / pause / prev / next, animated transitions, time ruler.
- Player replace (search / roster) and remove-from-board (not from team). Fix squad drag / sort.
  Canonical DnD: dnd-kit for lists (squad, layers, steps, widgets); a separate board-manipulation
  layer.
- **Formation** as a first-class object (4-3-3, 4-4-2, 4-2-3-1, custom; drag players to slots;
  reusable templates).
- Tools: select, move, draw, arrow, line, zone, text, player, ball, cone, marker, measure; with
  contextual properties (colour, width, dashed, arrowhead, animation, duration, label).
- Export PDF / PNG / SVG / share (later MP4 / GIF).
- **Architecture:** a canonical `StudioDocument` (metadata, board, objects, players, formations,
  steps, animations, annotations, comments, collaborators, history) + an operation layer (create,
  update, move, delete, reorder, transform, annotate) powering undo / redo, realtime sync, audit,
  conflict resolution and AI.
- **AI in Studio:** an agent operating the document through commands ("create a 4-step pressing
  drill vs a low block", "move the right winger 15 m wider", explain, suggest progression), always
  as a reviewable proposal (Preview / Apply / Reject), never silent mutation — after the editor is
  solid.
