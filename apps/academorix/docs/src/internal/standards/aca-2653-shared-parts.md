# ACA-2653: shared parts for the Venue app, and the boards in scope

- Date: 2026-11-28 (R0, docs only)
- Issue: ACA-2653 (HIGH, due 12 Dec 2026). Decision: [ADR 0079](../adr/0079-product-apps-own-a-path-on-the-academy-host.md).
  Look and shell: [ui.md 5k](../standards/ui.md#5k-product-apps-on-a-path).
- Base read: `70e4baf4b5`. Every path below is under `apps/academorix/console/src/` unless it starts with `packages/`.

Venue leaves the console for `apps/venue` (`@academorix/venue-app`). Its views import about twenty console parts. In
R1 each one moves to a shared package **before** the views move (R3): moved, never copied (ui.md 5k, §2). Neither
app imports the other.

## How a part moves (R1)

- One part (with its private helpers) per commit. The behaviour stays the console's. The console keeps a one-line
  re-export at the old path, as `@academorix/console-kit` already does for `useMediaQuery`, so console call sites do
  not change in R1.
- Target by rule:
  - `@academorix/console-kit` (`packages/platform/console-kit`): product-neutral. No router, no
    `@academorix/api` or `@academorix/domain`, no product words.
  - `@academorix/web-ui` (`packages/platform/web-ui`): Academorix parts. A router, the API error shape and the brand
    are allowed. Never `@stackra/ui`.
- Tests move with the code into the package's `__tests__/` (ADR 0072). Both packages' AGENTS tables gain a row per
  part.
- **Strings.** A moved part's keys leave the `console.*` namespace for a shared one that both catalogues carry. They
  move by script, keeping all 15 languages, in the same commit as the part. The namespaces each part reads today are
  listed below.
- **Prerequisite.** Shared parts call `useT`. Item 1 must land first, so that a moved part can read the
  catalogue without importing `@/lib/i18n`.

## 1. The parts the Venue views import (20)

Measured by import scan of `components/dashboard/venue/` (60 files, 12,356 lines).

| # | Part (symbols Venue uses) | Current path | Target | Its own dependencies | Console-only coupling to cut | Keys today |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `useT`, `useI18n` (24 imports) | `lib/i18n.tsx` (423 lines) | `@academorix/i18n/react` (`packages/figentra/i18n`): one typed instance of `createI18nHooks<AcademorixMessageKey, AcademorixLocale>()` both apps and every shared part import | `@academorix/i18n/react`, `/definitions` | The file also holds `ConsoleI18n` (the console's catalogue loader, boot splash, `boot-academy`, `remote-config`), `TenantLabels`, `LocaleSync` and the deferred `help` / `story` catalogues. These stay in the console. Venue gets its own provider that loads the `venue` part plus the shared namespaces. | none |
| 2 | `ViewSegment`, `useUrlView` (5) | `components/dashboard/layout/view-segment.tsx` (115) | `@academorix/web-ui` (`src/segment/`) | `./fit-segment` (142: `@heroui-pro/react/segment`, `lib/segment-fit.ts` 21 lines, `pickers/enum-combobox`), `react-router` | `useUrlView` needs the router, so the part goes to web-ui, not console-kit. `fit-segment` falls back to `EnumCombobox`, so it moves after #17. | none |
| 3 | `useMediaQuery` (4) | `components/dashboard/crud/use-media-query.ts` | already `@academorix/console-kit` (ACA-1292) | none | Venue imports the kit directly; the `crud` barrel (29 modules) is never imported. | none |
| 4 | `notify` (3) | `components/platform/notify.ts` (203) | `@academorix/web-ui` (`src/feedback/notify.ts`) | `@academorix/ui/web` (shared already), `./errors` (306), `./events` (31), `./feedback-rules` (134), `./security-prompt` (47) | `ENTITY_SETTINGS_PATH` (`/settings/invoicing`) and `moneyErrorSentence` are console money wording. They stay in a console wrapper or register through a hook. `setNotifyNavigator` is set by each app's router. | `console.error`, `console.jobs`, `console.money` |
| 5 | `ErrorState` (3) | `components/platform/error-state.tsx` (132) | `@academorix/web-ui` (`src/states/`) | `./errors`, `./security-prompt` (with #4), `@heroui/react`, `@gravity-ui/icons`, `react-router` | none beyond #1 | `console.error`, `console.state` |
| 6 | `Notice` (2) | `components/platform/notice.tsx` (145) | `@academorix/web-ui` (`src/feedback/`) | `./feedback-rules` (with #4), `@heroui/react`, `@gravity-ui/icons` | none beyond #1 | `console.notice` |
| 7 | `EmptyState` (2) | `components/platform/empty-state.tsx` (49) | `@academorix/web-ui` (`src/states/`) | `components/dashboard/pictogram.tsx` (53, `@academorix/brand/pictograms`), `components/dashboard/spot-illustration.tsx` (55, `@academorix/brand/illustrations`), `@heroui-pro/react/empty-state` | `pictogram` and `spot-illustration` move with it and keep console re-exports (many console importers). | none |
| 8 | `AiMark` (3) | `components/platform/ai-mark.tsx` (68) | `@academorix/web-ui` (`src/ai/`) | `@academorix/brand/ai-mark`, `clsx` | `scripts/check-ai-mark.mjs` must also scan `packages/platform/web-ui` and `apps/venue`. | `console.ai` |
| 9 | `AiThinking` (1) | `components/platform/ai-thinking.tsx` (30) | `@academorix/web-ui` (`src/ai/`) | `@academorix/brand/ai-states`, `./ai-mark`, `./ai-motion` (20, React only) | none | `ai.status` |
| 10 | `AiDraftLabel` (1) | `components/platform/ai-draft-label.tsx` (34) | `@academorix/web-ui` (`src/ai/`) | `./ai-mark`, `./mark` (20, React only) | none | `ai.draftLabel` |
| 11 | `AiAction` (1) | `components/platform/ai-action.tsx` (123) | `@academorix/web-ui` (`src/ai/`) | `@academorix/brand/ai-states`, `./ai-mark`, `./ai-motion`, `@heroui/react`, `react-router` | none | `console.ai` |
| 12 | `AI_FAILURE_KEY`, `aiFailureOf` (1) | `components/dashboard/assistant/ai-errors.ts` (23) | `@academorix/web-ui` (`src/ai/`) | `@academorix/api` (the error shape), `@academorix/i18n/definitions` | The file sits in the Assistant folder, whose barrel is heavy. Venue must import the file, never `dashboard/assistant`. | `console.assistant` |
| 13 | `MetricKpi` (4 tiles in `live-aside`) | `components/dashboard/analytics/metric-kpi.tsx` (86) | `@academorix/web-ui` (`src/kpi/`) | `components/platform/kpi.tsx` (415: `./figure` 38, `./kpi-model` 48, `./selected-mark` 65, `@heroui-pro/react/kpi`, `kpi-group`, `trend-chip`, `react-router`), `components/dashboard/analytics/format.ts` (90: `@academorix/api`, `@academorix/domain` `currencyExponent`) | `format.ts` needs `@academorix/domain` for money digits. Either web-ui gains that dependency for the formatter, or R1 splits a count-only formatter for Venue's tiles. Decide in R1; the `KpiGroup` fixed choice (ui.md §3) stays. | `console.kpi`, `console.analytics` |
| 14 | `formatTime`, `formatTimeRange` (3) | `components/dashboard/datetime.ts` (243) | `@academorix/console-kit` (`src/datetime.ts`) | `lib/number-format.ts` (43, no imports) | `lib/i18n.tsx` imports it too; it re-exports from the kit. | none |
| 15 | `ToolbarToggle` (1) | `components/platform/toolbar-toggle.tsx` (36) | `@academorix/console-kit` | `@heroui/react` | none | none |
| 16 | `usePageCrumb` (via `use-venue-crumb`) | `components/platform/shell/page-crumb.ts` (48) | `@academorix/console-kit` (the crumb store) | React only | The console's `Breadcrumbs` (top bar) and Venue's top bar each read the store; the nav registry stays per app. | none |
| 17 | `EnumCombobox` (5, editor properties) | `components/dashboard/pickers/enum-combobox.tsx` (59) | `@academorix/web-ui` (`src/pickers/`) | `./select-field` (327: `@heroui/react`, `clsx`), `./types` (61) | Only the enum picker and `SelectField` move. `entity-`, `scope-` and `team-combobox` call the API with console data and stay. | `console.picker` |
| 18 | `useLeaveGuard` (editor) | `components/dashboard/drawer/leave-guard.tsx` (104) | `@academorix/web-ui` (`src/overlays/`), core only | `crud/confirm-dialog.tsx` (143: `drawer-model`, `command-center/shortcut-kbd`, `shortcuts`, `use-shortcut`, `responsive-menu`, `shell/phone-sheet`), `drawer/layer.tsx` (195: `inline-confirm`, `sizes`, `transition-gate`), `lib/use-latest.ts`, `react-router` | **The largest coupling.** The guard registers with the console's drawer layer stack. Split it: a layer-free core (router blocker plus the shared `ConfirmDialog`) moves; the console wrapper keeps the layer integration. `ConfirmDialog` needs `ShortcutKbd` (ui.md fixed choice) and the phone sheet: they move with it, or take the shortcut hint as a prop. | `console.drawer` |
| 19 | `usePersistentFlag` (live, bench) | inside `components/dashboard/layout/page-shell.tsx` (427) | `@academorix/console-kit` (`src/use-persistent-flag.ts`) | React only (`localStorage`, guarded) | Split the hook out of `page-shell.tsx` first. That file imports the help registry, `page-help` (388, the Assistant) and the shell, and none of them may follow. | none |
| 20 | `useShellChrome` (live, editor, bench) | `components/dashboard/layout/shell-layout.tsx` (200) | **not moved**: replaced | `react`, `react-dom` | It is the console shell's own context (`ShellLayoutProvider`: chrome, export owner). In Venue every screen is a canvas in the Venue shell, so the three calls are removed in R3 and the Venue shell sets its layout itself. | none |

Package dependency changes in R1 (manifests change in R1, not here):

- **`@academorix/web-ui`:** may gain `@heroui-pro/react` subpaths (`segment`, `empty-state`, `kpi`, `kpi-group`,
  `trend-chip`), `react-router` as a peer, and `@academorix/domain` if #13 keeps the money formatter.
- **`@academorix/console-kit`:** gains nothing new; its parts above use React and HeroUI only.

## 2. Shell, session and theme pieces the app needs (from the plan, §2.2 and §3)

These are not imported by today's Venue views; the console shell gives them. The Venue app needs them to keep
parity, so they move in R1 too.

| Piece | Current path | Target | Coupling to cut |
| --- | --- | --- | --- |
| API client factory: cookie or support bearer, `X-Tenant-Hint`, `X-Scope-Path`, same-origin `/api` on custom domains and workers.dev, maintenance block, step-up | `lib/live.ts` (109), `lib/workspace-host.ts` (157), `lib/remote-config.ts` (147, `hostTenantHint`) | a web entry in `@academorix/api/http`, host helpers in `@academorix/tenancy` (`packages/figentra/tenancy`) | The desktop bearer, Dev-tools and realtime branches stay console-only behind parameters. |
| Support session token (acting-for) | `lib/support-session.ts` (98) | `@academorix/api/http` web entry | none |
| Product local stores (names only): IndexedDB `academorix-venue-editor` / `underlays`, `localStorage` prefix `academorix.venue-draft` | today in `components/dashboard/venue/editor/local-data-core.ts`, reached by `lib/console-session.tsx` | `PRODUCT_LOCAL_STORES.venue` in `@academorix/logic` (`packages/figentra/logic`) | `lib/storage-housekeeping.ts` (23) deletes by name on sign-out (all) and on expiry (IndexedDB only), with no Venue import; Venue purges another person's drafts at boot before render. Privacy-compliance read in R4. |
| Session lock, idle and step-up | already `@academorix/web-ui/lock` | none | Venue mounts `LockGate` like the console. |
| Lockup (rail head, the way back to the console) | already `@academorix/web-ui` `Wordmark` | none | none |
| Rail primitives: rail parts, tip, open and flyout models (`Rail`, `RailCore` on the boards) | `components/platform/shell/rail/` (`rail-parts.tsx`, `rail-tip.tsx`, `rail-model.ts`, `rail-open-model.ts`, `rail-flyout-model.ts`) | `@academorix/web-ui` (`src/rail/`) | The rail's data (`nav.ts`, `lib/access`, `console-session`) stays per app. Venue's rail lists console items as full-document links. R1 confirms the split file by file. |
| Scope switcher in the rail head | `components/dashboard/workspace/workspace-switcher` via `rail/rail-head.tsx` | compare in R1: share the switcher, or a Venue switcher over `@academorix/tenancy` (`useActiveScope`, `useScopeLabel`) | Never hard-code a level word or scope id (AGENTS rule 10). |
| `@stackra/ui` theme bridge | removed (ACA-2863): the console has no `@stackra/*` dependency, so nothing reads Stackra's tokens | none | ADR 0052 decisions 2 and 3: copy, don't depend. |

## 3. Not moved

- `components/dashboard/map/venue-map.tsx` (`LazyVenueMap`, MapLibre): a console part used by facilities, the
  schedule map and branches (ui.md 5g.7). It stays, and the bundle guard must let `venue-map-*.js` pass.
- `@academorix/venue` and `@academorix/venue/scene`: already a package (ADR 0058); only the console's dependency on
  it goes.
- Hire, residents and facility bookings: console pages (money and customers), even though their boards sit on
  `venue-canvas`.

## 4. Boards in scope for 12 Dec: move plus parity (13)

From `venue-canvas` (`https://claude.ai/artifact/U1yD69BZaZT5xmsicj6KYJ`; local copy in the design repository,
`venue-canvas/project/<Board>.dc.html`). CTO ruling, 28 Nov: ACA-2653 is the move plus parity with these boards.

| # | Board | What it holds | Venue route |
| --- | --- | --- | --- |
| 1 | `Rail` (with its core part `RailCore`) | The console rail with the Venue item, folded to icons on Venue | every screen |
| 2 | `VenueOverview` | All branches and organization: one tile per venue, grouped by branch or academy; a coach's one branch | `/venue` |
| 3 | `VenueLive` | The focus layout: plan full width, views in the top bar, one toolbar row, the 360 px side panel | `/venue/:venueId` |
| 4 | `LightVenueLive` | `VenueLive` in the light theme | `/venue/:venueId` |
| 5 | `VenueDay` | The day scrubber, the clash and the Assistant's move | `/venue/:venueId?at=` |
| 6 | `VenueSpace` | A space opened as a route drawer | `/venue/:venueId` (drawer) |
| 7 | `VenueMap` | The document board: where Venue lives, one venue per page | reference |
| 8 | `Facility3dView` | The 3D view | `/venue/:venueId?view=3d` |
| 9 | `VenueSetup` | The editor (draw, trace, publish, restore) as a focus modal | `/venue/:venueId/edit` |
| 10 | `VenueAssistant` | The Assistant drafting a venue from text | `/venue/:venueId/edit` |
| 11 | `VenueStates` | Empty, loading, error, no access, tablet and Arabic | every route |
| 12 | `VenuePhone` | Phone width | every route |
| 13 | `VenueWall` | The wall: no shell, 18 px and up, only the way back | `/venue/wall` |

The developer bench (`/venue/bench`, behind `facilities.manage`) has no board and moves as it is.

## 5. Venue boards not built yet: each its own issue (7)

Never in the console either. Each becomes its own Venue issue after the move; none is part of the 12 Dec scope.

| # | Issue (to open) | Boards |
| --- | --- | --- |
| 1 | Venue: Pickups view | `VenuePickups` |
| 2 | Venue: Issues view | `VenueIssues` |
| 3 | Venue: Building view | `VenueBuilding` |
| 4 | Venue: Emergency | `VenueEmergency`, `VenueEmergency3d`, `VenueEmergencyPhone`, `VenueEmergencyStates`, `LightVenueEmergency`, `LightVenueEmergency3d` |
| 5 | Venue: Conditions | `VenueConditions`, `VenueConditionsPhone`, `VenueConditionsStates`, `LightVenueConditions` |
| 6 | Venue: Tournament | `VenueTournament`, `VenueUse` |
| 7 | Venue: Living venue (owner, 18 Nov: after the pilot starts) | `VenueLiving`, `VenueWallLiving`, `LightVenueLiving` |

## 6. Boards on `venue-canvas` that are not Venue's

- **Console hire** (facilities and money): `HireEndings`, `HireExtras`, `HirePricesSheet`, `HireRules`,
  `HireSettingsPlan`, `HireSettingsPlanP2`, `Resident*`, `ScheduleFacilities`.
- **Vision and cameras** (product boundary): `VenueCamera*`, `LightVenueCamera*`, `SessionRecording`,
  `VenueRecordSetting`, `VenueSignsConsent`, `SponsorBoards*`.
- **Landing:** `LandModuleVenue*`.

## 7. R1 status (29 Nov 2026): where each part landed

R1 moved the parts below, mechanically, with the console re-exporting each old path. Numbers are the rows of §1 and §2.

| Rows | Part | Now |
| --- | --- | --- |
| 1 | `useT`, `useI18n` | `@academorix/web-ui` `src/core/i18n.ts`: the one typed instance the shared parts read (the app's own provider fills the same context); the console's `lib/i18n.tsx` keeps its catalogue loader |
| 2, 17 | `ViewSegment`, `useUrlView`, `FitSegment`, `EnumCombobox`, `SelectField` | `@academorix/web-ui` `core/segment/`, `core/pickers/` |
| 3, 14, 15, 16, 19 | `useMediaQuery`, `formatTime`, `ToolbarToggle`, the crumb store, `usePersistentFlag` | `@academorix/console-kit` |
| 4, 5, 6, 7 | `notify`, `ErrorState`, `Notice`, `EmptyState` (and `pictogram`, `spot-illustration`) | `@academorix/web-ui` `core/feedback/`, `core/states/` (the `EmptyState` is the kit's with the brand pictures) |
| 8 to 12 | `AiMark`, `AiThinking`, `AiDraftLabel`, `AiAction`, `ai-errors` | `@academorix/web-ui` `core/ai/`, `core/mark.tsx` |
| 13 | `MetricKpi`, the tile model, the metric formatter | `@academorix/web-ui` `core/kpi/` (the formatter keeps money through `@academorix/domain`) |
| 18 | `useLeaveGuard`, `ConfirmDialog`, `PhoneSheet`, the phone rules | `@academorix/web-ui` `core/overlays/`: the guard takes the dialog as a parameter and the dialog takes the confirm key (and its tooltip) and the sheet rule as props, so the console passes its shortcut system and its drawer layer stays in the console |
| 20 | `useShellChrome` | not moved (replaced in R3, as planned) |
| §2 | API client factory, support session | `@academorix/api/http/web` (`createWebHttpClient`, `usesSameOriginApi`, `webApiBaseURL`, the support-session credential); the desktop bearer, Dev tools and the live streams stay in the console and are passed in |
| §2 | host tenant hint, workspace host rules | `@academorix/tenancy` (`src/core/host/`); the console binds its apex and keeps what needs its Worker's host map |
| §2 | product local stores | `PRODUCT_LOCAL_STORES` in `@academorix/domain` (the editor reads it; the housekeeping still deletes by the same names until R4) |
| strings | `console.venue*` (430 keys in en, ar, ru, fr, es, pt-BR, hi, ur, de, tr, fa, fil; 365 in bn; 1 in ml, zh-Hans) | the `venue` catalogue part, `packages/figentra/i18n/assets/lang/<lang>/venue.json`, moved by `scripts/move-part.mjs`; the shared loader is `@academorix/web-ui/parts` (`createPartLoader`, `PartStrings`), which the Website editor uses too |

Not in R1 (the plan puts them later): the rail primitives and the scope switcher (§2), the `@stackra/ui` theme bridge,
and moving the other parts' keys out of `console.*` into shared namespaces (a moved part still reads its `console.*`
keys from the catalogue the app loads; R2's Venue provider loads the `venue` part and those namespaces).

## 8. R2 status (2 Dec 2026): the shell, and where the rest of §2 landed

The Venue app is `apps/academorix/venue` (`@academorix/venue-app`): ADR 0072 puts every app under its product folder, so
the `apps/venue` of the ADR and of ui.md 5k reads `apps/academorix/venue` on this layout. Its Vite `base` is `/venue/`
and its router's basename is `/venue`. R2 builds the shell and an empty canvas at `/venue`; the views are R3, the deploy
wiring is R4. The pieces §2 left for later, and the few the shell needed that no row named, moved in R2 the same way
(mechanically, the console keeping a re-export at the old path):

| Piece | Now |
| --- | --- |
| Rail primitives: count chip and pip, pin action, icon tooltip (the key cap comes in as a node), the open-groups and folded-flyout models, the count types | `@academorix/web-ui/rail` (`src/core/rail/`); `rail-model.ts` keeps what counts which page |
| The app base both apps draw with (corner roles, brand colours, collapse motion, `type-*` roles, bidi rules) | `@academorix/theming/app-base.css`; Venue imports it. The console still carries its own copy until its ratchet and typography tests read the import instead |
| Boot splash, full-page `StatePage` | `@academorix/web-ui` (root export), `@academorix/web-ui/states` |
| The one code field (the lock screen needs it) | `@academorix/web-ui/code-field` |
| The signed-in page's lock wiring (store, server follow, idle, ⌘L) | `useSessionLock` in `@academorix/web-ui/lock` |
| Purging what another person left in this browser, by the names of `PRODUCT_LOCAL_STORES` | `@academorix/web-ui/local-stores`; the rules of whose a key is: `localKeyPerson`, `indexedKeyPerson`, `keysOfOthers` in `@academorix/domain` (the editor's `mirrorPersonOf` and `underlayPersonOf` read them) |
| The active scope's path outside React, the scope's browser storage | `activeScope` in `@academorix/tenancy`, `browserScopeStorage` in `@academorix/tenancy/web` |
| `TenantLabels` (the academy's level renames) | `@academorix/tenancy` |
| `consoleCan` (`useCan` over iam) | `consoleCan` in `@academorix/iam` |
| Which host is an academy's own custom domain | `customDomainFromHost`, `isCustomHost`, `PLATFORM_SUFFIXES` in `@academorix/tenancy/host`; the console Worker keeps its own list (a Worker bundle cannot import a workspace package) and a console test fails if the two differ |
| The region English dates and numbers follow | `@academorix/console-kit/format-region` |

What the shell does: the Bootstrap Config before the session (the host's academy as the tab's `X-Tenant-Hint`,
maintenance), the session read (a visitor with no session goes to `/sign-in?next=/venue/…` by a full-document load; a
read with no answer is an outage state with Retry), the lock gate and lock screen (the console's store and channel, so
one unlock opens both apps), the tenancy provider (tenant and scope from the session, `useCan`), the rail (the
console's places as full-document links, Venue marked current, the lockup as the way back, the scope switcher), the top
bar, the `venue` catalogue part and the states. Product local stores are purged at boot by name.

Not in R2, and why (each is reported with the wave): the `ThemeProvider` and `ThemeSync` stay in the console, so Venue
applies the stored pre-paint theme (the academy's colours and the person's mode, written by the console on this origin)
and does not recompute it; the "Confirm it's you" step-up prompt is still the console's, so a request refused with
`step_up_required` shows the server's refusal; the catalogue's build plugins (pruning, trie, index) live in the
console's `src/build`, so Venue loads the unpruned catalogues until R3 measures the budget; the realm sign-in redirect
(`me.realmSignIn`) is not mirrored (the server already withholds the academy).


## 9. R3 status (2 Dec 2026): the views moved, the console holds none of Venue

The views of §4 moved from `apps/academorix/console/src/components/dashboard/venue/` into `apps/academorix/venue/src/`
(`git mv`, so their history follows). Nothing was copied: the parts of §1 are the shared packages' (R1), and the console
keeps no Venue file, string, dependency or module.

| Board (§4) | Route | Now |
| --- | --- | --- |
| `VenueLive`, `LightVenueLive`, `VenueDay`, `Facility3dView`, `VenueStates`, `VenuePhone` | `/venue` (`?space=`) | `screens/live.tsx` over `components/live/` and `components/plan/`: the console's live page as it was (hour slider, Plan or 3D, floor rail, list of spaces, aside, states, phone width) |
| `VenueSetup`, `VenueAssistant` | `/venue/:venueId/edit` | `screens/editor.tsx` over `components/editor/` |
| `VenueWall` | `/venue/wall` (`?venue=`) | `screens/wall.tsx` over `components/wall/`; the route's `handle.bare` drops the shell and the idle lock, as the console's kiosk gate did |
| the developer bench (no board) | `/venue/bench` | `screens/bench.tsx` over `components/bench/` |
| `Rail` | every screen | R2's shell |
| `VenueOverview`, `VenueSpace` (a route drawer), `VenueMap` | `/venue`, `/venue/:venueId`, reference | not routes of this wave: R3 is the move of the views that existed, as they were. The per-venue address and the day link `?at=` of §4 are a follow-up (reported) |

- **`useShellChrome` (§1 row 20)** is called nowhere in Venue: every screen is a canvas in the Venue shell.
- **Going to an address** is `useOpenPath` (`hooks/use-open-path.ts`): `/venue/…` navigates inside the app, any other address is
  the console's and is a full-document load. The data goes through the hooks of `@academorix/api/react` over the app's one
  API client (`functions/backend.function.ts`), so cookie (web) against bearer (desktop, ACA-2666) is the client's transport.
- **Who may open a page** is the server's answer (`useCan`, `shell/venue-access.tsx`): `facilities.view` for the live page and
  the wall, `facilities.manage` for the editor and the bench; the API refuses on its own too.
- **Three.js** arrives only through `lazy()` in the three `*-3d.tsx` twins (`src/__tests__/lazy-three.test.ts`); `three` and
  `@academorix/venue` moved from the console's dependencies to Venue's.
- **The cameras are not Venue's** (§6). Their page stays in the console and moved to `/vision/cameras`, because `/venue/*` is
  Venue's prefix; the Vision home, the sign-in `next` rule and the persona table follow.

What the console keeps (ADR 0079 decisions 4 and 5):

- the nav item `venue` (the "Open Venue" entry, a link to `/venue`) and the help page of `/venue`;
- the `/venue/*` stub and the two old addresses (`/academy/facilities/venue-bench`, `/academy/facilities/venues/:id/edit`),
  `routes/product-stub.tsx` over `functions/product-apps.function.ts` (`PRODUCT_APPS`, `isProductPath`, `movedAddress`, the
  loop guard); each is a full-document `window.location.replace`, never a client-side navigation;
- the sign-in `next` rule for a path under a product prefix with the bounded query (`isProductNext` in `safeNext`);
- the browser-data purge by name (`PRODUCT_LOCAL_STORES.venue` through `@academorix/web-ui/local-stores`, no Venue import).

The two guards of ADR 0079 decision 6 are in place, one row per product in `console/src/build/product-guards.ts`:

- **source guard** (`console/scripts/__tests__/product-guards.test.mjs`): the console's `package.json` lists no `three`,
  `@types/three`, `@academorix/venue` or `@academorix/venue-app`; no file under `src/` (the Worker included) imports them; the old
  `components/dashboard/venue` folder does not exist. The rules are tested with planted failures and look-alikes.
- **build-output guard**: after every build `bundle-meta.plugin.ts` records each module id that sits under
  `packages/venue/venue/`, `apps/academorix/venue/`, the old folder or `node_modules/three/` in any chunk (`productModules`), by
  module path and never by chunk name (`venue-map-*.js` is the console's MapLibre map and passes). The console bundle budget
  (`console-bundle-budget.script.mjs`, `productProblems`) fails when the record is missing or not empty, so a pull through a
  shared package is caught. Tests: `packages/academorix/cli/__tests__/check/console-bundle-budget.test.mjs`.

Not in R3, each reported with the wave: the "Open Venue →" words and arrow on the entry in every console surface (the nav item
still reads "Venue"; the stub makes the link a full-document load), the single `isProductPath` check over the notification inbox,
⌘K and help links, and the measured console and Venue totals (the HeroUI Pro build is not licensed on the build box). R4's deploy wiring is section 10.

## 10. R4 status (2 Dec 2026): Venue deploys as its own Worker behind the console

Deploy wiring for staging, staging-aws, dev and production (production behind the existing GitHub Environment approval).
No `.github` file is edited: the gate-file change is `R4-gate-files.patch`, written for the owner's digest.

| Part | Where | What |
| --- | --- | --- |
| Venue's Worker | `apps/academorix/venue/src/worker/index.ts`, `src/functions/worker-route.function.ts` | Serves `dist/venue/` (Vite `base` `/venue/`, `outDir` `dist/venue`): a file as asked (hashed `assets/` for a year, the rest `no-cache`), the page shell `/venue/index.html` for any address with no file extension, 404 for a missing file (a stale chunk never answers with HTML), 405 for anything but GET and HEAD, 404 outside `/venue`. No cookie, header or query is read; no variable, secret or log. |
| Venue's config | `apps/academorix/venue/wrangler.jsonc` | `academorix-venue` (production), `-staging`, `-staging-aws`, `-dev`; `workers_dev` off, no route, `html_handling: none`, `not_found_handling: none`, `run_worker_first`. |
| The forward | `apps/academorix/console/src/worker/index.ts`, `src/functions/product-apps.function.ts` (`binding` per row) | After the retired and reserved host steps, the slug and host redirects and `customHostRoute`, and before the console's own page: `productAppOf(pathname)` matches `/venue` and `/venue/…` exactly; the answer is wrapped by `secured()`; a `101` passes untouched; no binding means the console answers as before. The edge Worker hands every console host to the console, so `/venue` reaches Venue through it as well and the edge table has no row. |
| The binding | `apps/academorix/console/wrangler.jsonc` `services` | `VENUE` in the top level and in `staging`, `staging-aws` and `dev`, each to its own Venue Worker. **None in `preview`**: the dev Venue Worker exists only once the dev deploy has run (`DEV_ENCORE_ENV` set), and a binding to a missing Worker fails the whole preview deploy, so a preview answers `/venue` with the console's stub (a change to ADR 0079's "a preview binds the dev Worker's live version"). |
| The deploy | `packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh` | Target `venue` (not in previews); `all` runs it first, before the console, in staging, staging-aws, dev and prod. A failed Venue step stops that step only, as every step. The box wrapper's `all` carries it with no change. |
| The unit | `apps/academorix/venue/runway.yaml` | Deploy by the script's `venue` target; no host and no `edge` block. |

Tests: `apps/academorix/venue/src/worker/__tests__/worker.test.ts`, `apps/academorix/console/scripts/__tests__/product-forward.test.mjs`,
`packages/academorix/cli/__tests__/deploy/deploy-frontends.test.mjs` and `.../box/academorix-deploy-frontends.test.mjs`.

First deploy after R4 lands: `all` (CI after the patch, or the box wrapper) creates the Venue Worker and then binds it;
`deploy-frontends.sh <env> console` alone before that fails at Cloudflare.
