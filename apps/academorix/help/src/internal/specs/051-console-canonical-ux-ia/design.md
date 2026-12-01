# Spec 051 — Design: decisions and Phase 1 contracts

Reads with [plan.md](plan.md) (the canonical source) and [audit.md](audit.md) (the gaps). This
file records the decisions the plan leaves open and fixes the contracts Phase 1 builds. A brief
may cite a section here. It may not reopen a decision; a change goes here first.

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | Canonical routes (`/people/athletes`) vs today's flat ones (`/athletes`) | **Phase 1 keeps today's URLs.** Phase 2 moves each domain to its canonical prefix (§88) in one task, with `<Navigate replace>` redirects from every old path, kept for one release. The nav registry (`nav.ts`) stays the only place a path is written. Breadcrumbs, ⌘K and `lib/modules.ts` read it. | Moving 195 routes, 24 e2e specs and email deep links in one go breaks bookmarks and tests together. Doing it per domain keeps each change small enough to review. |
| D2 | Permission keys `domain.resource.action` (§91) | **Keep `resource.action`** from `@academorix/iam` (`athletes.view`). The domain is the nav group the resource sits in (`console-areas.ts`). No rename. | The keys are persisted in grants, roles and audit rows. The plan says "conceptually", and a rename would need a data migration for no behaviour gain. |
| D3 | New packages (`packages/ui`, `tables`, `drawers` …, §86) | **No new packages in Phase 1.** Platform primitives live in `apps/academorix/console/src/components/platform/` (new folder), re-exported from `components/platform/index.ts`. A primitive moves to a package only when a second app (`apps/studio`, `apps/web`) needs it, through an ADR (`docs-adr` skill). | Each package needs build, lint and catalog wiring, and only the console uses these. §86 itself says "the exact package boundaries can evolve". |
| D4 | Where preferences live (§5) | **Settings user-scope keys** (spec 049) owned by `services/platform/identity/accounts/src/modules/identity/functions/settings.function.ts`, alongside `appearance.locale` and `appearance.digits`: `appearance.density` (`comfortable`·`compact`·`dense`, default `comfortable`), `appearance.sidebar` (`expanded`·`collapsed`·`auto`, default `auto`), `locale.dateFormat` (`locale`·`dmy`·`mdy`·`ymd`, default `locale`), `locale.timeFormat` (`locale`·`h12`·`h24`, default `locale`), `locale.timezone` (IANA id or `academy`, default `academy`). Mode, preset and text size stay in `appearance.ts` (INTEGRATION(049) unchanged). The console caches values in localStorage (`academorix.console.prefs`) so the first paint doesn't wait on the network. | One store per person, so it follows them across devices. The tenant can lock a key (`lockable`), the same way digits works. |
| D5 | Language control | **Header icon button** (`LanguageMenu`) between Help and Notifications on ≥ 640 px. Below that it's the first row of the nav sheet. It's removed from the account menu. Digits move to the Preferences dialog. | Plan §4 "important rule". |
| D6 | Breadcrumbs | `Breadcrumbs` (HeroUI) in the header on ≥ 1024 px: `Group › Item › Record`. Group and item come from `currentNavItem` and `groupOf`. A page adds the record crumb through `usePageCrumb(label)` from `PageShell`. Phones keep the title-only header. | One source (nav.ts). Pages never hand-build trails. |
| D7 | Command center scope in Phase 1 | Navigation (existing), **Recent** (last 8 routes from `rememberRoute`, stored per user), **Create** (nav items gain an optional `create?: { href; label; permission }`), **Commands** (toggle theme, density, sidebar, open preferences, sign out), **Help** and a **Shortcuts** sheet (`?`), all shown with `Kbd`. **Entity search is Phase 2.** It needs a `search` read model, and nothing server-side exists yet. The group is defined now and stays empty, so the layout doesn't move when it arrives. | Everything except entity search uses data the console already has. |
| D8 | Table (§9) | Keep **`ResourceTable`** as the one table. Add: page sizes 10/20/50/100 (default 20, remembered per table), density from the preference (D4), column resize (`allowsResizing`, widths remembered per table), column order (in the "Columns" menu, saved per table), `savedViews` generalised from `athletes/saved-views.ts` (personal views in localStorage; shared and default views are Phase 6 with a backend), and every string through i18n. Server-side paging is opt-in: `resource.paged`, used when a hook exposes a cursor. The 14 hand-built HeroUI `Table` files move to `ResourceTable` in Phase 2, domain by domain. | One implementation (§9 "do not implement separate table behaviour"). |
| D9 | Status semantics (§11) | `components/platform/status.tsx`: `LifecycleChip` (active · inactive · pending · suspended · archived · draft · published · processing · failed), `EligibilityChip` (eligible · ineligible · partial · unknown), `AttentionChip` (action_required · review · warning · blocked). Each status has a fixed tone, a Gravity icon and an i18n label (`status.lifecycle.<key>`). Entity maps in `dashboard/status.tsx` map their domain status onto a lifecycle key and keep their own words where the domain needs them (invoice "Past due"). | Colour is never the only signal. Tones come from tokens only. |
| D10 | Empty and error states (§83, §84) | `EmptyState` (platform) wraps HeroUI Pro `EmptyState` and requires `what`, `why` and `action?`. `ErrorState` classifies by `ApiError.code` and HTTP status into validation · permission · network · conflict · server · not_found · expired · integration, each with its own copy and action (retry, reload, sign in again, open settings). `ErrorNote` and `EmptyNote` become thin aliases and are then removed in Phase 2. | One primitive per state, with copy that says what to do next. |
| D11 | Toasts (§82) | `notify` in `components/platform/notify.ts`, over the HeroUI `toast`: `notify.success · info · warning · danger(message, { description?, action? })`. Durations are fixed: success and info 4 s, warning 6 s, danger stays until dismissed. `notify.apiError(err)` maps `ApiError` the same way `ErrorState` does, and `aborted` offers "Reload". The Refine provider calls `notify`. Call sites migrate in Phase 2 (GLM codemod). | Same appearance and timing everywhere (AGENTS.md rule 4). |
| D12 | One page header | *Revised after the audit:* `crud/page-header.tsx` `ResourcePageHeader` (list pages: count, module chip, the one primary action, sticky) and `ui.tsx` `PageHeader` (document pages) do different jobs, so both stay. They share one `PageTitle` row (title, description, actions), so typography and spacing can't drift. `PageShell` uses the same row. A new `KpiGroup` (HeroUI Pro `KPI`) sits under either. | §8 asks for one layout: one title row, two densities of chrome. |
| D13 | Sidebar (§3.2) | `appearance.sidebar` drives it: `expanded` always open, `collapsed` always rail, `auto` (default) keeps today's behaviour (rail in Settings and Focus, open elsewhere). `Sidebar.Provider onOpenChange` writes the preference, and the toggle shortcut is `⌘B` / `Ctrl+B`. The rail shows a tooltip and `aria-label` on every item. | It's a user preference, not a page setting. |
| D14 | Density (§14) | `data-density="comfortable|compact|dense"` on `<html>`. Density tokens in `apps/academorix/console/src/styles/styles.css` (`--row-h`, `--cell-px`, `--control-h`, `--gap`) are consumed by `ResourceTable`, `ResourceForm`, the drawers and the nav. HeroUI `size` maps: comfortable → `md`, compact and dense → `sm`. | One switch, applied everywhere. |
| D15 | Governance (§98–100) | `.claude/agents/*.md` encode §98 and the §99 definition of done. `apps/academorix/help/src/internal/standards/console-pr-checklist.md` is §100 as a copyable list that every console PR body includes. `apps/academorix/console/scripts/check-platform.mjs` (lint) fails when a route file imports `@heroui/react` `Table` directly, a hex colour appears outside `styles.css` and charts, or `toast` is imported outside `platform/notify.ts`. It starts in warn mode with an allow-list of today's offenders that shrinks to zero by the end of Phase 2. | Rules an agent can't read get broken. A check in `lint` keeps them in place. |

### Added during Phase 1

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D16 | Tables that aren't lists (§9 "all major tables") | A list of records the person searches, filters, selects or pages through is a `ResourceTable`. A read-only, fixed-shape table (report figures, a chart's "show as table", a short activity list of ≤ 20 rows) is a `SummaryTable` (`components/platform/summary-table.tsx`). Nothing else renders HeroUI `Table` directly. `check-platform` enforces this. | §9 targets the record lists. Forcing a 5-row figure table into search, select and paging makes it worse. |
| D17 | Rule enforcement mode (D15) | **Ratchet**, not warn-only. `scripts/check-platform.baseline.json` lists today's offenders, any new offender fails `lint`, and `--update` may only shrink the baseline. | A warning nobody reads doesn't hold the line. A ratchet blocks regressions without blocking the migration. |

## Phase 1 file map

```text
apps/academorix/console/src/components/platform/        new: the Academrix primitives (D3)
  index.ts                                   re-exports
  preferences.tsx                            PreferencesProvider, usePreferences (D4, D13, D14)
  preferences-dialog.tsx                     the one Preferences surface (D4)
  language-menu.tsx                          header language control (D5)
  breadcrumbs.tsx                            header crumbs + usePageCrumb (D6)
  command-center/                            palette split out of shell.tsx (D7)
    command-center.tsx  recents.ts  commands.ts  shortcuts-sheet.tsx
  status.tsx                                 Lifecycle / Eligibility / Attention chips (D9)
  empty-state.tsx  error-state.tsx           (D10)
  notify.ts                                  (D11)
  kpi-group.tsx                              (D12)
apps/academorix/console/src/components/dashboard/
  shell.tsx                                  consumes the above; palette code moves out
  nav.ts                                     NavItem.create?, NavItem.kind (D7, §2 classification)
  crud/resource-table.tsx                    D8
  crud/page-header.tsx, ui.tsx               D12
  refine/notification-provider.tsx           calls notify (D11)
apps/academorix/console/src/styles/styles.css                  density tokens (D14)
apps/academorix/console/scripts/check-platform.mjs      D15 (+ lint script)
services/platform/identity/accounts/src/modules/identity/functions/settings.function.ts                new user keys (D4) → pnpm academorix gen settings
packages/figentra/i18n/assets/lang/{en,ar,ru}.json        every new string
apps/academorix/journeys/src/__tests__/console/platform.spec.ts           Phase 1 e2e (prefs, language, crumbs, ⌘K, table)
```

## Nav classification (§2)

`NavItem` gains `kind: "crud" | "workspace" | "focused" | "control"` (required). `PageShell`'s
chrome follows from it (crud → `list`, workspace → `document` or `canvas`, focused → `canvas` with
Focus, control → `document`), and `check-platform.mjs` warns when a route's `PageShell chrome`
contradicts its item. Initial classes: Studio is `focused`. Schedule calendar, registers,
reception, finance overview, the campaign builder and competition fixtures are `workspace`.
Settings, reports, audit and the delivery log are `control`. Everything else is `crud`.
