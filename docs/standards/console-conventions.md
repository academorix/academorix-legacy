# Console conventions and RTL rules

Reference moved out of the retired TASKS mission log (2026-10-15). Open work lives in `/REMAINING-TASKS.md`.

## Console app — `apps/console` (owner: agent-dashboard, 2026-09-28)

The academy console left Next: `apps/console` (`@academorix/console`) is a Vite 7 + React Router 7 (data mode) + Refine 5 SPA, HeroUI v3 + Pro, Tailwind v4 (`@tailwindcss/vite`), fonts via @fontsource, installable PWA (`vite-plugin-pwa`, network-first shell, no API caching), `wrangler.jsonc` ready (assets `dist`, SPA fallback; not deployed). Dev: `pnpm --filter @academorix/console dev` → :3200. `apps/web` is landing-only (dashboard routes, components and `lib/console-session.tsx` removed).

- Routes live at the app root (`/`, `/athletes`, `/sign-in`, …); every page is `lazy()` (one chunk per module) behind a Suspense skeleton (`src/app/router.tsx`).
- **Refine** (`components/dashboard/refine/`): DataProvider over `AcademorixClient` (not simple-rest; per-resource handlers; client-side filter/sort/page; `ApiError → HttpError` with `code`; idempotency key from `meta.idempotencyKey` or fresh; `updateMany` derives per-record keys), authProvider over the console session, accessControlProvider from `consoleRole` (writes per resource; "Available in M#" when a module's API isn't there; `tenant-settings` gates reads too), notificationProvider → HeroUI Toast, resources generated from `nav.ts`. One shared QueryClient; any successful mutation invalidates `["admin"]`, `["tenant"]`, `["data"]`. Typed read hooks in `refine/hooks.ts`.

### Console overlays (`components/dashboard/drawer/`) — Medusa pattern on HeroUI Pro Sheet

| Size   | Width  | Use                                             |
| ------ | ------ | ----------------------------------------------- |
| `sm`   | 400    | one-or-two-field edits, filters (age rule)      |
| `md`   | 560    | standard create / edit — default                |
| `lg`   | 760    | record detail with sections (branch)            |
| `xl`   | 1040   | a drawer holding a sub-table (a branch's teams) |
| `full` | screen | focus flows (stepped creates)                   |

≥ 900px right placement; below, bottom sheet with snap points [0.6, 1] and a handle.

- **RouteFocusSheet** — full-screen, route-bound: multi-step creates (`/seasons/new`, `/structure/branches/new`, `/athletes/new`).
- **RouteDrawer** — route-bound drawer: record detail and edit forms (`/structure/branches/:id`, `…/edit`, `/seasons/:id/windows/:windowId`). Overlays are **child routes** rendered through the parent page's `<Outlet/>`, so refresh/share rebuilds page + overlay; closing plays the exit animation then navigates to `prev` (default `..`, `replace`). A route overlay inside another (branch → edit) nests automatically.
- **StackedDrawer / StackedFocusSheet** + **StackedOverlayProvider** — layers over the current overlay by id (`useStackedOverlay().setIsOpen(id, true)`); host recedes (Sheet.NestedRoot + dimmed); max depth 3; parent state untouched ("Add guardian" inside "Register athlete").
- **OverlaySheet** — the primitive, for page-local drawers (ResourceForm md, ResourceDetail lg, academy switcher sm).
- **ResourceDrawer** — anatomy: header (title, subtitle, meta chips, close) / scrolling body / sticky footer (secondaries + ONE primary; `access` → `useCan`; no handler → gated "Available in M#").
- **OverlayForm / RouteOverlayForm** — dirty guard: ×, Cancel, Esc, backdrop, drag ask "Discard unsaved changes?"; route forms add `useBlocker`; `useRouteOverlay().handleSuccess(path?)` closes without asking.
- **Sequencing** — every layer holds `transition-gate` during enter/exit; stacked opens and prompts await `whenOverlaysIdle()` (fixes the Modal-while-Drawer-closing bug). Focus returns to the opener.
- ConfirmDialog (AlertDialog) only for confirmations (discard, season transitions, rollover). No Modal forms remain.

### CreateFlow (`components/dashboard/flows/`)

One `<CreateFlow flow data onSubmit mode>` for every create; definitions are coded (`defineCreateFlow`), tier per resource: `focus` (RouteFocusSheet + ProgressTabs on Pro Stepper: not-started / in-progress / completed; Continue validates the step, Back, Enter advances, last step saves), `drawer` (RouteDrawer or StackedDrawer), `inline` (`<InlineEdit>` popover). Shared: Field components, per-step validation, guard, permission-aware footer, Review step for money/notification creates, local draft (resumed, cleared on success). Edit drawers reuse it with `action: "edit"`.

- Live: M1 Season (focus: Details → Windows → Age rules → Review; season then children, each with a derived idempotency key), M1 Branch (focus: Details → Region & currency → Sports & facilities → Review), branch/window/age-rule/sport-terms edits.
- Typed stubs (`flows/stubs.ts`, gated): M1 Region; M2 Register athlete (route `/athletes/new`, + stacked Add guardian), Transfer, Document, Guardian; M3 Team, Trial; M4 Registration, Offer; M5 Training schedule, Match, One-off session; M6 Invoice, Refund/credit; M7 Plan, Membership; M8 Staff member, Leave; M9 Visitor; M10 Announcement; M11 Competition.

### Other console work

- Workspace sign-in: email → workspace picker (skipped for one / hinted) → password · passkey · magic link (fixture stubs, Better Auth shaped) → membership check on the session. "Find your academy" (UI only). `lib/workspace-host.ts` parses `<slug>.academorix.app` / `?workspace=` as a hint only. Sidebar academy card → switcher (same picker). Directory fixture in `lib/workspace-directory.ts`.
- Academorix AI "Coming soon": sidebar group (badge + New dots), `/ai`, `/ai/{coach,academy,athlete,parent,video}` — detail, labelled illustrative mock, principles, local "Notify me".
- Settings shell (Shopify-style): `/settings/*` collapses the sidebar to its icon rail, secondary sidebar (back, search, tenant block for owners/admins, scope picker + scope items, user), 720px column, contextual save bar. Routes: `organization` (+ `entities/new`, `entities/:entityId`, `academies/new`), `general`, `users`, `structure`, `sports` (+ `:sportKey`), and `:page` / `:page/:row` for profile, plan, billing, domains, security, audit, privacy, integrations, seasons, payments, invoicing, memberships, notifications, safeguarding, documents, locations, calendar, languages, website, policies. Fixture adapter `lib/fixture-settings.ts` served through Refine. Domain: `packages/academorix/domain/src/entities.ts` (Account, BusinessEntity, `missingTaxDetails`, `maskTaxNumber`, `invoicingEntityFor` + tests).

### Console page layouts (`components/dashboard/layout/`) — agent-console-ux, 2026-09-28

Every page picks ONE frame. `import { PageShell, DateNav, ViewSwitcher, FiltersPopover, usePersistentFlag } from "@/components/dashboard/layout"`.

| Variant    | For                                | Frame                                                                                                                                                                                                                                                    |
| ---------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `document` | settings, forms, a record's detail | centred column ≤ 720px; title (+ `eyebrow`, `description`, `actions`)                                                                                                                                                                                    |
| `list`     | tables, card grids                 | wide (shell max 1600px); sticky toolbar row: title · `search` · `filters` (popover, `filterCount` badge) · `actions`                                                                                                                                     |
| `canvas`   | calendars, boards, maps, kanbans   | full-bleed, viewport height; one-row header: title · `dateNav` · `views` · `search` · Filters (`filterMode="popover"` or `"rail"` = collapsible slim start rail ≥ 900px) · Focus · `actions`; content fills the rest and scrolls inside (`h-full` works) |

```tsx
<PageShell variant="list" title="Orders" search={{ value: q, onChange: setQ, label: "Search orders" }}
  filters={<FilterSelect … />} filterCount={active} actions={<Button>New order</Button>}>
  <DataTable … />
</PageShell>

<PageShell variant="canvas" pageId="schedule" title="Schedule"
  dateNav={<DateNav label={heading} onPrev={…} onNext={…} onToday={…} />}
  views={<ViewSwitcher value={view} onChange={setView} options={[{ id: "day", label: "Day" }, …]} />}
  filters={…} filterMode="rail" actions={…}>
  <Board className="h-full" />
</PageShell>
```

- **Focus** (canvas, ≥ 900px): collapses the primary sidebar to its icon rail; remembered per page (`pageId`, default = the nav item id) in localStorage. The rail's open state is remembered the same way.
- The shell reads the frame from `useShellChrome()` (`layout/shell-layout.tsx`); a custom full-screen page can call `useShellChrome("canvas", focus)` directly. Unmigrated pages keep the old `max-w-7xl` frame.
- Route drawers still render through RoutePage's `<Outlet/>` — no change for overlays.
- **Floating drawers:** every right placement (RouteDrawer, OverlaySheet, StackedDrawer, RouteFocusSheet) is a detached Pro Sheet — 8px inset, `--radius`×2 corners, one place (`drawer/overlay-sheet.tsx`). Bottom sheets (< 900px) unchanged.
- **Maps:** `LazyVenueMap` (`components/dashboard/map/`) — HeroUI Pro Map (MapLibre 6, own lazy chunk + bundled worker via `?worker&url`), CARTO keyless styles, pins `{ id, name, location, count?, detail? }`, `onSelect`. Used by Schedule → Map (venues, per-venue session list, click → session drawer) and Structure (list ↔ map, pin → branch drawer). Facilities should reuse it.
- [x] Migrated: Schedule + Coach Studio board → canvas; every `ResourcePageHeader` table page → list (sticky title row); Structure → list; Season detail → document. Settings keep their own 720px shell. Trials kanban doesn't exist yet → canvas when built.
- [x] Schedule session drawer: docked on the canvas ≥ 900px (no backdrop, grid stays live), bottom sheet below. `?view=resources|map|…` deep-links a view.
- [x] `nav.ts`: Progress & skill cards / Assessments → athlete profile (`/athletes?tab=…`, partial), Medical & clearances → `/health/incidents?status=clearance`, Check-in & credentials → `/health/credentials?view=board`, Facilities & resources → `/schedule?view=resources`, Membership plans → `/settings/memberships` (live), Payments → `/orders?tab=payments` (live). Registers stays planned (no attendance page). `assertUniqueNavIds` throws in dev on a duplicate group/item id.

### Console conventions — pickers, segments, tabs (agent-console-audit, 2026-09-29)

**Pickers (`components/dashboard/pickers/`).** Every dropdown renders `SelectField`: a **select-style trigger** (a button — nothing to type over; 2026-10-04, replacing the type-in ComboBox). ≤ 7 options → HeroUI v3 **`Select`** (type-ahead jumps); > 7 options, any `EntityCombobox` and async searches → HeroUI v3 **`Autocomplete`**: the same trigger, with a search field at the top of the popover filtering the list. Both keep `↑/↓` `Enter` `Esc`, grouped sections with headers, a description line per option, empty + loading states, optional clear, single or multiple (the list stays open; removable chips under the field). React Aria keys can't be `""`, so options with an empty id ("None", "All") are mapped internally. E2E: `picker(scope, /Label$/)` + `choose` / `pickMany` in `tests/e2e/support/ui.ts` (the trigger's name is "<value> <label>").

| Component        | For                                                                                                                                                                                                                                                                                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `EntityCombobox` | a record: athlete, guardian, team, staff, vendor, calendar — a loaded list (`options`) or an async search (`load(query)`, 200ms debounce, stale answers dropped), `selectedOptions` for labels not loaded yet                                                                                                                                                |
| `ScopeCombobox`  | a scope node — grouped by level with the tenant's own level words (Branches / Squads), trail as the description; `allow`, `showSingle`, `multiple`. `ScopePicker` / `ScopeField` (flows, forms) delegate to it. `HeaderScopeCombobox` is the header's "All branches" switcher (full ≥ 1024px, icon + short label 640–1023px, top of the nav sheet on phones) |
| `EnumCombobox`   | a fixed list (status, category, role, period); `allLabel` adds the "All …" option (id `all`)                                                                                                                                                                                                                                                                 |

- **Rule:** an entity or **> 7 options → search in the popover** (Entity / Enum, automatic); **≤ 5 mutually exclusive _view_ options → `ViewSegment`**; everything else → `EnumCombobox`. **No raw `Select`, `NativeSelect` or `<select>`.**
- `@academorix/forms/web` renders `select` / `multiselect` as a ComboBox by default and takes `select` / `multiselect` / `scope` slots; the console's `Field` passes `EnumCombobox` / `ScopeField`, so every `defineForm` and CreateFlow field is a ComboBox.
- **Check:** `pnpm --filter @academorix/console check:pickers` (also the tail of `lint`) fails on a raw `<select>`, a `Select` import from `@heroui/react`, or `NativeSelect` anywhere in `apps/console/src` or `packages/figentra/forms/src/web` outside `pickers/`.
- Menus stay menus: a Dropdown of _actions_ (row actions, bulk bar, column visibility, the account menu with language / digits / theme / sign out) is not a picker. RadioGroups stay for form decisions that need an explanation per choice (registration decision, "this / following / all" series edits).

**Segment vs Tabs.**

- **`ViewSegment`** (`layout/view-segment.tsx`, HeroUI Pro `Segment`): switches the _view or filter of the same content in place_, 2–5 short options — Unread / All, Day / Week / Month / Resources / List / Map, List / Map, Queue / Closed, Active / Archived, Upcoming / Results, weeks 4 / 6 / 8, monthly / annual. Optional URL sync (`param="view"`). `PageShell`'s `ViewSwitcher` is a ViewSegment. Items are radios (`getByRole("radio")` in tests).
- **`PageTabs`** (`layout/page-tabs.tsx`, HeroUI `Tabs`): switches between _different panels / sections_ of a record or page — athlete profile, Expenses / Recurring / Vendors, Payroll runs / profiles, Wallet balances / activity. URL-synced (`?tab=`) by default; `value` + `onChange` for a page that syncs the URL itself; the tab list scrolls sideways on phones; `<PageTabs.Panel id>` children or `content` per tab. `useUrlView(param, ids, fallback)` keeps the last choice while a child route drops the param (a drawer's own query).

**Pickers inventory (before → after).** 12 raw HeroUI `Select` sites, 2 native `<select>`, 1 custom listbox (header scope switcher), 3 forms-adapter controls (select, multiselect checkbox group, scope fallback) and 1 scope checkbox tree — all now ComboBoxes. Call sites: 159 coded `select` / `multiselect` / `scope` form fields (136 · 13 · 10) through the adapter, 19 `FilterSelect`, 6 `PickSelect`, 1 `PickOne`, 31 Studio `SelectInput`, 2 `ScopePicker`.

| File:line (today)                                                                                                                                        | Was                                                      | Now                                                     | Purpose                                     | Options   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------- | --------- |
| `dashboard/shell.tsx:628` (+ `:579` nav sheet)                                                                                                           | `@academorix/tenancy/web` ScopeSwitcher (custom listbox) | `HeaderScopeCombobox`                                   | header scope ("All branches")               | tree, 4–8 |
| `dashboard/filters.tsx:28` `FilterSelect` (19 sites: athletes ×6, schedule ×4, leads ×2, competition ×2, credentials, resource-table filters, Studio ×4) | HeroUI Select                                            | `EnumCombobox` + "All …"                                | list filters                                | 3–20      |
| `dashboard/development/kit.tsx:147` `PickSelect` (pathways, performance ×3, competition)                                                                 | HeroUI Select                                            | `EnumCombobox`                                          | team / test picker                          | 4–20      |
| `dashboard/structure-kit.tsx:110` `PickOne` (season detail)                                                                                              | HeroUI Select                                            | `EnumCombobox`                                          | required single choice                      | 2–6       |
| `dashboard/tenancy/scope-picker.tsx:80` `ScopePicker` / `ScopeField`                                                                                     | HeroUI Select + checkbox tree                            | `ScopeCombobox` (single / multiple chips)               | where a record sits (flows, Structure move) | tree      |
| `dashboard/crud/resource-form.tsx:184,198` (all `defineForm` / CreateFlow fields)                                                                        | forms adapter Select / CheckboxGroup                     | `EnumCombobox` (single / multiple)                      | every coded select / multiselect            | 2–60      |
| `packages/figentra/forms/src/web/field-control.tsx`                                                                                                               | HeroUI Select / CheckboxGroup                            | HeroUI ComboBox (+ chips), `select`/`multiselect` slots | package default                             | —         |
| `dashboard/athletes-view.tsx:880`                                                                                                                        | HeroUI Select                                            | `EnumCombobox` (grouped built-in / yours)               | saved athlete views                         | 4–10      |
| `dashboard/settings/settings-shell.tsx:201`                                                                                                              | HeroUI Select                                            | `EnumCombobox` (Academy / Branches)                     | settings scope                              | 3–8       |
| `dashboard/settings/organization-page.tsx:255, 267`                                                                                                      | HeroUI Select ×2                                         | `EnumCombobox` ×2                                       | entity type filter, sort                    | 3 · 3     |
| `dashboard/settings/structure-builder.tsx:527`                                                                                                           | HeroUI Select                                            | `EnumCombobox`                                          | node level                                  | 1–4       |
| `dashboard/schedule/subscribe-drawer.tsx:159`                                                                                                            | HeroUI Select                                            | `EntityCombobox`                                        | calendar feed owner                         | 2–12      |
| `dashboard/notifications/settings-page.tsx:180`                                                                                                          | HeroUI Select (per row)                                  | `EnumCombobox`                                          | instant / digest per category               | 2         |
| `dashboard/footbar/team-load-view.tsx:50`                                                                                                                | HeroUI Select                                            | `EntityCombobox` (grouped by branch)                    | team                                        | 12        |
| `dashboard/player-card/assessment-entry.tsx:258`                                                                                                         | HeroUI Select                                            | `EnumCombobox`                                          | attribute choice (belt, position)           | 3–12      |
| `dashboard/reports/attendance-analytics-view.tsx:94`                                                                                                     | native `<select>`                                        | `EntityCombobox`                                        | coach filter                                | 8         |
| `studio/studio-kit.tsx:164` `SelectInput` (31 sites)                                                                                                     | native `<select>`                                        | `EnumCombobox`                                          | surface, team, session, lane, equipment…    | 2–20      |

**Tabs / segments inventory (before → after).** 15 `Tabs` sites + 1 `ToggleButtonGroup` + 9 `ViewSwitcher` call sites.

| File                                                                                                                                                                                                                                                            | Was                               | Now                                             | Why                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `notifications/bell.tsx`                                                                                                                                                                                                                                        | Tabs Unread / All                 | `ViewSegment`                                   | same inbox, filtered                                                                       |
| `safety/safeguarding-view.tsx`                                                                                                                                                                                                                                  | Tabs Queue / Closed               | `ViewSegment`                                   | same cases, filtered                                                                       |
| `settings/organization-page.tsx`                                                                                                                                                                                                                                | Tabs Active / Archived            | `ViewSegment`                                   | same entities, filtered                                                                    |
| `competition/competition-views.tsx` (fixtures)                                                                                                                                                                                                                  | Tabs Upcoming / Results           | `ViewSegment`                                   | same fixtures, filtered                                                                    |
| `footbar/team-load-view.tsx`                                                                                                                                                                                                                                    | ToggleButtonGroup 4 / 6 / 8 weeks | `ViewSegment`                                   | range of the same chart                                                                    |
| `layout/page-shell.tsx` `ViewSwitcher` (schedule, structure, facilities, global-id links, finance overview, attendance analytics, reports home, messages ×2)                                                                                                    | Tabs                              | `ViewSegment`                                   | view of the same content                                                                   |
| `finance-ops/expenses-view.tsx`, `payroll-view.tsx`, `commerce/wallets-view.tsx`, `payment-plans-view.tsx`, `care/documents-view.tsx`, `development/awards-view.tsx`, `pathways-view.tsx`, `performance-view.tsx`, `competition/competition-views.tsx` (detail) | Tabs (some URL-synced by hand)    | `PageTabs`                                      | different panels                                                                           |
| `athletes/athlete-profile.tsx`                                                                                                                                                                                                                                  | Tabs (local state)                | Tabs, URL-synced via `useUrlView` (`?tab=card`) | record sections (the tab list sits in the drawer header, so it keeps HeroUI Tabs directly) |


## RTL rules (agent-rtl, 2026-09-29)

Every surface ships in Arabic (landing `/ar`, console via `@academorix/i18n`, mobile via `I18nManager`). Nothing is LTR-only.

**Rules**

- **Logical, not physical.** Web: `ms-/me-/ps-/pe-`, `start-/end-`, `text-start/end`, `rounded-s/e`, `border-s/e`, `float-start/end`; CSS `margin-inline-*`, `inset-inline-*`, `text-align: start/end`; inline styles `marginInlineStart`, `insetInlineStart`. RN: `marginStart/End`, `start/end`, `writingDirection`. The app sets `swapLeftAndRightInRTL(true)`, so a view that must stay physical needs `direction: "ltr"` on its container.
- **Physical only when the direction is physical** — the tactics pitch, a chart's time axis, a centring `left-1/2 -translate-x-1/2`, a Latin wordmark, email-client CSS — each with a `rtl-physical: <reason>` comment on the same line or the line above. A class under `rtl:` / `ltr:` is already direction-aware.
- **Directional icons mirror** (`rtl:-scale-x-100`; RN `<Icon mirror>`): next/back arrows, list-row chevrons, breadcrumbs, pagination, "open"/external-link, sign-out/check-out, undo/redo. **Non-directional icons never mirror** (search, check, clock, play, refresh). A bare `→` glyph never mirrors (Unicode has no mirrored arrow) — use an icon, or `<FromTo>` (console) / `transition()` (mobile) for "A → B". `›` / `«»` are bidi-mirrored and may stay as text.
- **Drawers open from the inline end**, the nav drawer from the start. HeroUI Pro `Sheet` placement is physical, so resolve it: `physicalSide("end", dir)` (console `useOverlayPlacement`). Popovers/tooltips/toasts use `start`/`end` placements; HeroUI Switch, Slider, Tabs and Toast are already logical.
- **Mixed content is isolated.** Keyboard shortcuts, phone numbers, emails, URLs → `direction: ltr; unicode-bidi: isolate` (global CSS covers `kbd`, `tel:`/`mailto:` links, `input[type=email|tel|url]`, and `.bidi-ltr`). User-entered names that can be Latin or Arabic → `dir="auto"` + `.bidi-name` (truncates at its own end, stays on the start edge). Signed numbers / "N unit" → `<bdi>`. Plain table cells are wrapped in `<bdi>` by `ResourceTable`; inline `.type-data` / `.tabular-nums` spans take their own direction.
- **Guard:** `ci/scripts/check-rtl.mjs` runs in the `lint` script of `apps/web`, `apps/console` and every `packages/*` (`pnpm --filter <member> check:rtl` alone). It fails on physical Tailwind classes, physical CSS / inline-style properties and directional icons without a mirror; escape hatches are `rtl-physical: <reason>` and `rtl-mirrored: <where>` (a parent flips it).
- **E2E:** `tests/e2e/landing/rtl.spec.ts` (home, pricing, AI, footer, consent card, mega menu at 1440 + 375) and `tests/e2e/console/rtl.spec.ts` (shell, table, drawer, settings at 1440; overflow, nav drawer, bottom sheet at 375).

**Done (2026-09-29)**

- [x] Console: drawers from the end (every overlay, via `useOverlayPlacement`); 34 directional icons mirrored (22 files) + the Footbar "← Integrations" glyph → icon; agenda now-line and Footbar alert marker → `insetInlineStart`; facilities hour labels centre correctly in RTL; `<FromTo>` in 6 "A → B" places (move dialog, transfer, pathways, register flow, performance, card evolution); `⌘K` / `⌘J` kept LTR; academy / workspace / agenda-event names `dir="auto"` (no more "…ports Academy"); KPI deltas `<bdi>`; `ResourceTable` isolates plain cells ("06:00–22:00", not "-06:00 22:00"); global RTL CSS for truncation, inline suffix spans ("Owner Reem Aziz", not "Reem AzizOwner"), inline data, contact inputs/links.
- [x] Landing: mobile-menu group links `→` glyph → mirrored icon; illustrative mockups (`role="img"`) keep English demo lines readable in Arabic ("6 sessions running", not "sessions running 6"); contact inputs/links/kbd isolation. Already correct and verified: arrows on AI / home / sections, mega menu, footer columns, prices ("AED 750"), consent card (bottom-start = right, its switches, its back chevron).
- [x] Packages: tenancy switchers' names `dir="auto"`; forms native email / phone / date values `writingDirection: "ltr"` (web ones via the global CSS); emails' RTL wordmark margin documented.
- [x] Mobile (see the agent report in the session): `Icon mirror` on 38 directional icons, NativeTabs order follows the app language, 14 physical → logical classes/styles, `SpeedMeter` fills from the start, LTR contact inputs, isolated phone numbers, "A → B" transitions, the Studio pitch pinned LTR (players were pushed off it in Arabic) while the tool rail mirrors.

**Kept physical (with a comment):** Coach Studio pitch / lineup coordinates (web + mobile); Footbar session timeline and the SVG charts' time axes (console, landing, mobile sparkline / splits); the Academorix wordmark and crest (mobile); the email wordmark margin (email clients have no logical margins); the OG image (satori, English only).

**Open**


