# Spec 051 — Gap audit: the canonical plan vs the console today

Audited on 2026-10-08 against `apps/academorix/console/src` (302 `.tsx` files, about 195 routes in
`app/router.tsx`), `packages/{iam,i18n,forms,theming,settings}` and `services/{identity,settings}`.
The Phase 1 rows that changed since were re-checked against the tree on 2026-11-18 (rows 1.1, 2, 3.2 sidebar toggle,
4–9, 12–14, 17, 82–84, 88, 97, 99–100; the other rows were not re-read; the sections below keep their own dates).
This file also replaces the 14 October gap snapshot, which is removed. Source plan: [plan.md](plan.md).
Status: ✅ meets the plan · 🟡 partial · ❌ missing.

Open work is tracked in `cbc6fc6270:docs/history/REMAINING-TASKS.md` section 12 (rows 12.26–12.36), 15.40 and 15.57–15.60,
not here; this file records what was found and where it stands.

The console is further along than the plan assumed on 8 October. The 18-section IA, HeroUI-first
components, drawers with stacking and dirty-state prompts, module gating, permission-aware navigation,
breadcrumbs, user preferences and the command center are in place. What is left is mostly
**consistency** (two page-header primitives, per-entity status maps) and a few
**platform capabilities** (Dashboard Studio, the journey engine, OCR, the realtime event layer).

## Phase 1 — Foundation

| Plan § | Capability | Status | Where it lives today | Gap |
| --- | --- | --- | --- | --- |
| 1.1 | 18 top-level sections | ✅ | `components/dashboard/nav.ts` (`NAV`, 1,269 lines) | Labels match the plan. Reports & Exports has its sub-items (Overview, All reports, Saved views, Schedules) as nav entries on the page's `?tab=` views. |
| 2 | Domain classification (CRUD / workspace / focused / control plane) | ✅ | `nav.ts` `PageType`, `PAGE_TYPES`, `pageTypeOf`; `PageShell` chrome `document · list · canvas` (`layout/page-shell.tsx`) | Every nav id that isn't a CRUD page is listed; anything unlisted is `crud`. |
| 3.2 | Sidebar expanded / collapsed / auto, saved per user | ✅ | `shell.tsx` `toggleSidebar` (header button, ⌘ shortcut, palette action) over the `appearance.sidebar` preference (`auto` · `expanded` · `collapsed`, a settings user key) | It rails by itself inside Settings or Focus. |
| 3.2 | Mobile sheet, active highlight, nested nav, keyboard | ✅ | `shell.tsx` (`Sheet` below 900 px), HeroUI Pro `Sidebar` | — |
| 3.2 | Collapsed-rail tooltips | 🟡 | HeroUI Pro rail | Needs a check that every rail item has a tooltip and an accessible name. |
| 4 | Header: menu, breadcrumb, ⌘K, language, notifications, help, account | 🟡 | `shell.tsx` header; `HeaderBreadcrumb` (group › page from the nav tree, `header-breadcrumb`, wide screens only) | Language lives in the Preferences view of the account drawer (`platform/account-drawer.tsx`), not in the header; the phone nav sheet header also carries it (row 12.35). Phones show the page title without breadcrumbs. |
| 5 | Preferences: appearance, density, sidebar, language, digits, date, time, timezone | ✅ | `platform/preferences-model.ts` (`density`, `sidebar`, `dateFormat`, `timeFormat`, `timezone`, auto-close, single-key shortcuts), each a settings user key (`appearance.density`, `appearance.sidebar`, `locale.dateFormat`, `locale.timeFormat`, `locale.timezone`); `dashboard/datetime.ts` applies the date, time and zone choices; appearance and `appearance.locale` / `appearance.digits` stay in `services/platform/identity/accounts` | One Preferences view in the account drawer (`platform/preferences-view.tsx`). |
| 6 | Command center: navigation, entity search, recents, commands, create, settings, help, shortcuts | ✅ | `platform/command-center/` (`registry.ts` groups page · create · navigate · settings · action · help; `recents.ts`; `query.ts` `@kind` narrowing of entity search; `shortcuts-sheet.tsx`) | Entity search landed with row 12.26. |
| 7 | Dashboard Studio (widget registry, layout persistence) | 🟡 | `dashboard/studio/dashboard-studio.tsx`; Overview and `coach-dashboard.tsx` | Slice landed (row 12.27, #413, #495); the tracker row holds what is left. |
| 8 | Standard page layout | 🟡 | `layout/page-shell.tsx`; **two page-header primitives**: `PageHeader` in `dashboard/ui.tsx` (30 files use it) and `ResourcePageHeader` in `crud/page-header.tsx` (36 files) | Two headers still drift apart. KPI groups exist on several pages (row 12.35); the audit log's needs an aggregate endpoint. |
| 9 | One table: sort, search, filters, pagination 10/20/50/100, range, column visibility / reorder / resize, density, selection, bulk, saved views, responsive, loading / empty / error | 🟡 | `crud/resource-table.tsx` (HeroUI Pro `DataGrid`, `allowsResizing`, column reorder, density toggle, `PAGE_SIZES`, `SavedViewsMenu` with built-in / personal / shared / default groups, card list below md) | Bulk ActionBar is not on every table and export sits in the table toolbar rather than as a page action (row 12.35). Empty and no-match text goes through i18n (`console.table.*`). |
| 10 | Page / bulk / row actions, danger separated | ✅ | `crud/{bulk-action-bar,row-actions,gated-button,confirm-dialog}.tsx` | — |
| 11 | Status semantics: lifecycle, eligibility, attention as separate dimensions | 🟡 | `dashboard/status.tsx` (per-entity maps), `tone-chip.tsx` | The three dimensions aren't modelled. Each entity has its own map with English labels. |
| 12–14 | HeroUI-first, theme tokens, radius, density | 🟡 | `packages/figentra/theming` (spec 043 baseline, presets) | Six `.tsx` files hold hex literals; `check-platform.mjs` (lint) carries an allow-list of reasoned exceptions (REMAINING-TASKS 15.40). Density tokens exist (`platform/density-tokens.ts`, the `appearance.density` preference). |
| 15–16 | Drawer anatomy, widths sm–full, drawer stack, Escape, back, unsaved-change confirm | ✅ | `components/dashboard/drawer/*` (`OVERLAY_WIDTH`, `MAX_OVERLAY_DEPTH = 3`, `layer.tsx` dirty prompt, `route-overlay.tsx`) | Only a written contract is missing (`drawers.spec.ts` covers the behaviour). |
| 17 | Import: Upload → Map → Validate → Confirm → Complete | 🟡 | One drawer, `platform/import-drawer.tsx`, used by athletes (`athletes/import-flow.tsx`), guardians, staff, teams, schedule history and opening balances | The reusable stepper exists (row 12.28 slice); the tracker row holds what is left. |
| 18 | Forms: definition → schema → renderer → server errors | ✅ | `packages/figentra/forms` (`define-form`, `errors`, web renderer), `crud/resource-form.tsx` | — |
| 82 | Toasts: semantic variants, duration policy, actions | ✅ | `platform/notify.ts`, the one helper over HeroUI's toast queue (success / info 4 s, warning 6 s, danger until dismissed; `notify.apiError`) | `check-platform.mjs` flags a `toast` import outside it. |
| 83 | Contextual empty states (what, why, what to do) | ✅ | `platform/empty-state.tsx` `EmptyState` (122 files); `ResourceTable` `empty` and no-match with a hint | `EmptyNote` is gone from `apps/academorix/console/src`. |
| 84 | Error categories: validation, permission, network, conflict, server, not found, expired, integration | ✅ | `platform/errors.ts` (`classifyError`: conflict, expired, integration and the rest), `platform/error-state.tsx` | — |
| 85 | Responsive: sheet nav, mobile filters, card lists, sticky actions | ✅ | Sheet nav, card list in `ResourceTable`, bottom-sheet drawers | — |
| 88 | Routes mirror the IA (`/people/athletes`, `/academy/seasons` …) | ✅ | Canonical domain prefixes in `app/router.tsx`; the old flat paths redirect (`lib/legacy-routes.ts`, kept one release) | Design decision D1. |
| 91 | Permissions `domain.resource.action` | 🟡 | `packages/figentra/iam/src/academorix/permissions.ts`: `resource.action` (`athletes.view`) | See design decision D2. |
| 92 | Permission-aware nav; hidden ≠ empty; flags constrain nav | ✅ | `availableIn`, `lib/modules.ts` `pathEnabled`, `route-gate.tsx`, `ComingSoonPage` | — |
| 95 | UI → domain API → client → backend; no stray fetch | ✅ | `@academorix/api/react` hooks, Refine data provider | — |
| 97 | Route-level splitting, Studio isolated | 🟡 | Studio routes are lazy | A bundle budget exists (`packages/academorix/cli/src/core/scripts/check/console-bundle-budget.script.mjs`, `pnpm academorix check console-budget`). |
| 99–100 | Definition of done and review checklist | ✅ | `.claude/agents/*.md` (§98, §99), `apps/academorix/help/src/internal/standards/console-pr-checklist.md` (§100), `apps/academorix/console/scripts/check-platform.mjs` (lint) | The Phase 1 gate sign-off is still open (REMAINING-TASKS 15.40). |

## Phases 2–6 (status per domain, detail work deferred to the phase)

| Domain | Pages exist | Notable gaps against the plan |
| --- | --- | --- |
| Overview | ✅ | Dashboard Studio (§7) landed as a slice (row 12.27). |
| Academy | ✅ | Canonical routes landed (D1). Organisations and branches are split across `/structure` and `/settings/organization`. |
| People | ✅ | One People 360 frame (`people/person-360.tsx`) is shared by athlete, guardian, staff and coach (§20–24). Activity (§25) and Documents (§19) as capabilities, Coach 360 KPIs, an athlete transfers tab and the cover banner: row 12.28. |
| Teams, Enrollment, Schedule, Attendance | ✅ | Reusable import. (Check-in & credentials page landed, #413.) |
| Coach Studio | ✅ (focused mode) | Audited below (§70–77): only animated export is left. |
| Development | ✅ | Assessments and "Progress & skill cards" route targets. Drills & curriculum outside the Studio. |
| Health & Safeguarding | ✅ | Ratios & pickup page under the domain (today it's `/settings/safeguarding`). |
| Competition, Finance, Commerce, Front Desk | ✅ | Wallet split, customer vs merchant (§47). Academrix Pay (§48). |
| Communication, Marketing | ✅ | Notification system matrix (§52). |
| Reports & Exports | 🟡 | Catalog, saved, scheduled and exports as separate views (§56). |
| Settings | 🟡 | Developer tools (§66), app directory (§67), tenant CMS (§68), domains (§63). |
| Platform | ❌ | Journey engine (§78), OCR (§79), normalised realtime event layer (§80; presence exists). |

## Coach Studio against plan §70–77 (task 3.1, audited 2026-10-18)

Code read: `apps/academorix/console/src/components/studio/*`, `packages/academorix/domain/src/studio/*`.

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

**Rows to add** (re-checked 2026-10-23 for row 15.40): items 1–3 below have since landed, so only
item 4 is filed (REMAINING-TASKS 15.60).

1. ~~Studio Layers tab (§70)~~: done, `LayersPanel` in `inspector.tsx`, the board editor's Layers tab.
2. ~~Formation and Board tabs (§70)~~: done, the board editor's panel tabs (Properties · Formation · Layers · Board).
3. ~~`StudioDocument` / `OperationBatch` in the editor (§71, §77)~~: done, `board-operations.ts` (row 12.11), batches saved through `useRecordStudioBoardBatches`.
4. Animated export (MP4 / GIF) of a stepped drill (§76, plan says future). P3 → 15.60.

## Mobile parity for the domains of phases 2–5 (task 6.5, reviewed 2026-10-23)

Method: every `@academorix/api/react` hook the console uses but `apps/academorix/mobile` doesn't, read per
domain and sorted into "a phone persona needs it" (a gap, filed as a row) or "desk work, console
only" (no row). Personas: family, athlete, coach, staff (spec 054 staff mode), front desk.

| Domain | On mobile today | Console only, by design | Gap → row |
| --- | --- | --- | --- |
| Teams, Enrollment | team page, family enrollment, register, offers | team create / import, enrol / end enrollment, enrollment stats | — |
| Schedule, Attendance | event page, offline attendance register (`attendance/[eventId]`), RSVP | register analytics, rejecting marks, trial board | Coach trial-session attendance (`useTrialSessions`, `useRecordTrialAttendance`) → 15.58 |
| Check-in & credentials | desk check-in, gate scan, shared desk | credential board, issuing credentials | Visitor check-in / out and lost / revoked credentials at the desk (`useCheckInVisitor`, `useCheckOutVisitor`, `useAccessCredentials`, `useReportAccessCredentialLost`, `useRevokeAccessCredential`) → 15.59 |
| Coach Studio | board (live), plan, lineup | drill and formation library editing, AI proposals, fork | — |
| Development | athlete performance, awards, goals, player card, Footbar | pathway board, assessment history | Coach records test results pitch-side (`useTestSessions`, `useRecordTestResults`) → 15.57 |
| Health & Safeguarding | medical card / profile, clearance, incidents, pickup, roll-call, consents, access log, concerns | medical roster, medical profile edit by staff, RTP clearance record | — (RTP sign-off stays with medical staff on the console) |
| Competition | fixtures, fixture result entry and cancel, league table | create / archive competitions, entries, history | — |
| Finance, Commerce, Front Desk | invoices, pay, split pay, wallet, orders, returns, refunds request, payment methods | invoice issue / void / remind, refund decisions, wallet adjust, desk payments, ZATCA, Connect onboarding | — |
| Communication, Marketing | messages, announcements, notifications, contact preferences | campaigns, channel tests, SMS credentials | — |

## Housekeeping done with this audit

- `docs/academrix-console-canonical-ux-ia-plan (1).md` → `apps/academorix/help/src/internal/specs/051-console-canonical-ux-ia/plan.md`.
- `docs/AuthKey_5N7FA2XD53.p8` (Apple key, untracked) → `~/.secrets/academorix/` (mode 600).
  `*.p8` and `*.p12` added to `.gitignore`. **Rotate the key in App Store Connect**: it sat in a
  working tree that sessions and delegated agents read.
