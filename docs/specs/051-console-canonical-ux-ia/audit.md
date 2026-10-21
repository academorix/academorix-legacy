# Spec 051 — Gap audit: the canonical plan vs the console today

Audited on 2026-10-08 against `apps/console/src` (302 `.tsx` files, about 195 routes in
`app/router.tsx`), `packages/{iam,i18n,forms,theming,settings}` and `services/{identity,settings}`.
Source plan: [plan.md](plan.md). Status: ✅ meets the plan · 🟡 partial · ❌ missing.

The console is further along than the plan assumes. The 18-section IA, HeroUI-first components,
drawers with stacking and dirty-state prompts, module gating and permission-aware navigation are
already in place. What's missing is mostly **consistency** (two page headers, two status-chip
systems, English strings inside shared primitives) and a handful of **platform capabilities**
(user preferences beyond theme, breadcrumbs, a richer command center, server-backed saved views).

## Phase 1 — Foundation

| Plan § | Capability | Status | Where it lives today | Gap |
| --- | --- | --- | --- | --- |
| 1.1 | 18 top-level sections | ✅ | `components/dashboard/nav.ts` (`NAV`, 1,035 lines) | Labels match the plan. Reports & Exports' six sub-items are one entry today. |
| 2 | Domain classification (CRUD / workspace / focused / control plane) | 🟡 | `PageShell` chrome `document · list · canvas` (`layout/page-shell.tsx`) | The four classes aren't written down per nav item, so no check can catch a misclassified page. |
| 3.2 | Sidebar expanded / collapsed / auto, saved per user | 🟡 | `shell.tsx` `Sidebar.Provider collapsible="icon" open={!railed}`; `onOpenChange` does nothing | Users can't collapse it. It only rails inside Settings or Focus, and the state isn't saved. |
| 3.2 | Mobile sheet, active highlight, nested nav, keyboard | ✅ | `shell.tsx` (`Sheet` below 900 px), HeroUI Pro `Sidebar` | — |
| 3.2 | Collapsed-rail tooltips | 🟡 | HeroUI Pro rail | Needs a check that every rail item has a tooltip and an accessible name. |
| 4 | Header: menu, breadcrumb, ⌘K, language, notifications, help, account | 🟡 | `shell.tsx` header | **No breadcrumbs.** **Language sits in the account menu**, which the plan forbids (§4). Phones show only the page title. |
| 5 | Preferences: appearance, density, sidebar, language, digits, date, time, timezone | 🟡 | Appearance (mode, preset, text size) in `services/platform/identity/appearance.ts`; `appearance.locale` and `appearance.digits` are settings user keys (`services/platform/identity/settings.ts`) | **Density, sidebar, date format, time format and timezone don't exist.** No single preferences surface. |
| 6 | Command center: navigation, entity search, recents, commands, create, settings, help, shortcuts | 🟡 | `CommandPalette` in `shell.tsx` (nav, settings, assistant) | **No entity search, recents, create actions, help or shortcut list.** `rememberRoute` already records the last route, so recents is cheap to add. |
| 7 | Dashboard Studio (widget registry, layout persistence) | ❌ | `overview-view.tsx` and `coach-dashboard.tsx` are fixed layouts | Phase 2 (Overview). Needs a widget registry and a layout store. |
| 8 | Standard page layout | 🟡 | `layout/page-shell.tsx` (32 users); **two `PageHeader`s**: `dashboard/ui.tsx` (14 users) and `crud/page-header.tsx` (10 users) | Two headers drift apart. No shared KPI group primitive. |
| 9 | One table: sort, search, filters, pagination 10/20/50/100, range, column visibility / reorder / resize, density, selection, bulk, saved views, responsive, loading / empty / error | 🟡 | `crud/resource-table.tsx` (39 users, HeroUI Pro `DataGrid` and a card list below md); 14 files still use a hand-built HeroUI `Table` | Page size is fixed at 25. **No column reorder or resize** (DataGrid supports `allowsResizing`). Density is local to the table, not a preference. **Saved views exist only for athletes** (localStorage, `athletes/saved-views.ts`). The empty and no-match text is English, outside i18n. Paging is client-side only. |
| 10 | Page / bulk / row actions, danger separated | ✅ | `crud/{bulk-action-bar,row-actions,gated-button,confirm-dialog}.tsx` | — |
| 11 | Status semantics: lifecycle, eligibility, attention as separate dimensions | 🟡 | `dashboard/status.tsx` (per-entity maps), `tone-chip.tsx` | The three dimensions aren't modelled. Each entity has its own map with English labels. |
| 12–14 | HeroUI-first, theme tokens, radius, density | 🟡 | `packages/figentra/theming` (spec 043 baseline, presets) | Nine `.tsx` files hold hex literals (some may be legitimate, such as charts and brand). Density tokens don't exist. |
| 15–16 | Drawer anatomy, widths sm–full, drawer stack, Escape, back, unsaved-change confirm | ✅ | `components/dashboard/drawer/*` (`OVERLAY_WIDTH`, `MAX_OVERLAY_DEPTH = 3`, `layer.tsx` dirty prompt, `route-overlay.tsx`) | Only a written contract is missing (`drawers.spec.ts` covers the behaviour). |
| 17 | Import: Upload → Map → Validate → Confirm → Complete | 🟡 | Athletes only (`routes/athletes` → `ImportAthletes`) | Not a reusable stepper. Phase 2 extracts it. |
| 18 | Forms: definition → schema → renderer → server errors | ✅ | `packages/figentra/forms` (`define-form`, `errors`, web renderer), `crud/resource-form.tsx` | — |
| 82 | Toasts: semantic variants, duration policy, actions | 🟡 | HeroUI `toast` (96 call sites), Refine `notification-provider.tsx` | No shared helper, so durations and wording differ by call site. |
| 83 | Contextual empty states (what, why, what to do) | 🟡 | `ResourceTable` `empty`, `ui.tsx` `EmptyNote` | Two primitives. Many lists pass only a title. |
| 84 | Error categories: validation, permission, network, conflict, server, not found, expired, integration | 🟡 | `ui.tsx` `ErrorNote` (not available, permission, offline, other) | Conflict, not found, expired session and integration failure fall back to the generic message. |
| 85 | Responsive: sheet nav, mobile filters, card lists, sticky actions | ✅ | Sheet nav, card list in `ResourceTable`, bottom-sheet drawers | — |
| 88 | Routes mirror the IA (`/people/athletes`, `/academy/seasons` …) | ❌ | Flat paths (`/athletes`, `/seasons`, `/orders`, `/cases`) | See design decision D1. |
| 91 | Permissions `domain.resource.action` | 🟡 | `packages/figentra/iam/src/academorix/permissions.ts`: `resource.action` (`athletes.view`) | See design decision D2. |
| 92 | Permission-aware nav; hidden ≠ empty; flags constrain nav | ✅ | `availableIn`, `lib/modules.ts` `pathEnabled`, `route-gate.tsx`, `ComingSoonPage` | — |
| 95 | UI → domain API → client → backend; no stray fetch | ✅ | `@academorix/api/react` hooks, Refine data provider | — |
| 97 | Route-level splitting, Studio isolated | 🟡 | Studio routes are lazy | No bundle budget is enforced. |
| 99–100 | Definition of done and review checklist | ❌ | — | Not encoded anywhere an agent or CI reads it. Task 1.15 fixes this. |

## Phases 2–6 (status per domain, detail work deferred to the phase)

| Domain | Pages exist | Notable gaps against the plan |
| --- | --- | --- |
| Overview | ✅ | Dashboard Studio (§7) |
| Academy | ✅ | Canonical routes. Organisations and branches are split across `/structure` and `/settings/organization`. |
| People | ✅ | One People 360 frame shared by athlete, guardian, staff and coach (§20–24). Activity as a capability (§25). Documents as a capability (§19). |
| Teams, Enrollment, Schedule, Attendance | ✅ | Reusable import. (Check-in & credentials page landed, #413.) |
| Coach Studio | ✅ (focused mode) | Audited below (§70–77): Layers tab, operation-batch history, animated export. |
| Development | ✅ | Assessments and "Progress & skill cards" route targets. Drills & curriculum outside the Studio. |
| Health & Safeguarding | ✅ | Ratios & pickup page under the domain (today it's `/settings/safeguarding`). |
| Competition, Finance, Commerce, Front Desk | ✅ | Wallet split, customer vs merchant (§47). Academrix Pay (§48). |
| Communication, Marketing | ✅ | Notification system matrix (§52). |
| Reports & Exports | 🟡 | Catalog, saved, scheduled and exports as separate views (§56). |
| Settings | 🟡 | Developer tools (§66), app directory (§67), tenant CMS (§68), domains (§63). |
| Platform | ❌ | Journey engine (§78), OCR (§79), normalised realtime event layer (§80; presence exists). |

## Coach Studio against plan §70–77 (task 3.1, audited 2026-10-18)

Code read: `apps/console/src/components/studio/*`, `packages/academorix/domain/src/studio/*`.

| Plan § | Capability | Status | Where it lives today | Gap |
| --- | --- | --- | --- | --- |
| 70 | Distinct mode: sidebar collapses, Studio header + toolbar | ✅ | `studio-shell.tsx` (`useShellChrome("canvas", …)`), `board-toolbar.tsx` | — |
| 70 | Context Panel: Properties · Formation · Layers · Board · Comments · Inspector | 🟡 | `studio-shell.tsx` has two tabs (Properties, Comments); formation is a popover (`formation-picker.tsx`); board settings render inside the editor (`board-editor.tsx` `boardSettings`) | No Layers tab: `BoardContent.layers` carries `visible` / `locked`, but no UI lists layers or toggles them (only a per-element layer select in `inspector.tsx`). Formation and Board aren't panel tabs. |
| 71 | Document model + operation layer (create · update · move · delete · reorder · transform · annotate) | 🟡 | `schema.ts` (`BoardContent`), `commands.ts` (add · remove · translate · update · frame_* · replace, each with an inverse) | `document.ts` (`StudioDocument`, `OperationBatch` with actor, `source: "user" \| "ai"`, `StudioConflict`) is built and tested but **not used** — `board-editor.tsx` keeps a plain `BoardHistory`. So there is no per-batch history, no replay, and an applied AI proposal isn't recorded as an `ai` batch. |
| 72 | Tools: select, move, draw, arrow, line, zone, text, player, ball, cone, marker, measure; formation first-class | ✅ | `board-canvas.tsx` `Tool`; `schema.ts` `formationId`, `formations.ts` | — |
| 73 | Steps as states with transitions; play · pause · previous · next; animated players and ball | ✅ | `FrameSchema` stores per-step positions / patches (not copied boards); `playback.ts` keyframes + interpolation; `timeline.tsx` | — |
| 74 | Cursors, presence, comments, mentions, activity, conflict detection / resolution / override | ✅ | `live/use-live-board.ts` (Yjs awareness cursors + selections), `PresenceAvatars`, `ActivityPanel` (comments, mentions), `ConflictDialog` (reload or confirmed overwrite) | Only with Live Boards on; off, it's soft-lock + version guard (by design, spec 047). |
| 75 | Contextual menus: context-, object-, permission-aware, keyboard accessible | ✅ | `studio-context-menu.tsx`, `context-menu-model.ts` (empty when read-only, items disabled by state) | — |
| 76 | Export PDF · PNG · SVG; modes Normal · Focus · Presentation | ✅ | `export.ts`, `share-menu.tsx`, `studio-modes.ts` | MP4 / GIF (plan: future) not built. |
| 77 | AI on the structured model: Proposal → Preview → Apply / Reject | ✅ | `ai-proposal.ts` (typed ops, ≤ 40, validated against the board), `studio-ai.tsx` | Apply lands as an ordinary undo step (see §71). |

**Rows to add** (proposed for REMAINING-TASKS; the owner files them):

1. Studio Layers tab: list `content.layers`, toggle visible / locked, move the selection between layers (§70). P2.
2. Studio context panel tabs for Formation and Board, replacing the popover and in-editor settings card (§70). P3.
3. Wire `StudioDocument` into the board editor: record each edit as an `OperationBatch` (actor, `user` / `ai`), so history, replay and AI attribution work (§71, §77). P2.
4. Animated export (MP4 / GIF) of a stepped drill (§76, plan says future). P3.

## Housekeeping done with this audit

- `docs/academrix-console-canonical-ux-ia-plan (1).md` → `docs/specs/051-console-canonical-ux-ia/plan.md`.
- `docs/AuthKey_5N7FA2XD53.p8` (Apple key, untracked) → `~/.secrets/academorix/` (mode 600).
  `*.p8` and `*.p12` added to `.gitignore`. **Rotate the key in App Store Connect**: it sat in a
  working tree that sessions and delegated agents read.
