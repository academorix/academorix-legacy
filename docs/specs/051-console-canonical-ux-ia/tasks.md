# Spec 051 — Tasks

Tracks [plan.md](plan.md) §101 (phases) against the decisions in [design.md](design.md). Status:
`[ ]` open · `[~]` in progress · `[x]` done (commit hash after it). The process every task follows
is in [workflow.md](workflow.md).

**Owners.** **Claude**: contracts, design-bearing code, anything touching session, settings,
i18n infrastructure or CI, and every review. **GLM** (opencode, `amazon-bedrock/zai.glm-5`):
mechanical, pattern-following edits from a brief under `docs/briefs/051/`. **Human**: decisions,
secrets, device and visual sign-off.

**Done so far (2026-10-08, uncommitted):** 1.1–1.15. **Running:** `delegate-loop.mjs docs/briefs/051/loop-phase1-2.json` (waves: e2e-platform → notify ×6 → tables ×7, with verify, auto-fix and review after each wave; summary in `.agents/briefs/logs/loop-loop-phase1-2.md`). Delegated: 1.8 and 1.11 (GLM, both passed review). Verified: console typecheck, lint, 17 node tests, format, `vite build`; backend typecheck; `settings:gen:check`; `services/platform/identity/settings.test.ts` (8). **Not run yet:** Playwright e2e, which needs `encore run` + `/dev/seed` with the demo password (human step).

**Gate per task.** `pnpm --filter @academorix/console typecheck` · `lint` · `test`, plus the
task's own Verify line. **Gate per phase.** `pnpm verify` green, `tests/e2e/console` green against
fixtures, and the [checklist](checklist.md) passed for every changed screen.

---

## Phase 0 — Set-up

- [x] 0.1 Move the plan to `docs/specs/051-console-canonical-ux-ia/plan.md`. Move the stray `.p8` key out of the repo and ignore `*.p8` / `*.p12`. — Claude
- [x] 0.2 Gap audit → `audit.md`; decisions → `design.md`; this file; `workflow.md`; `checklist.md`. — Claude
- [x] 0.3 Agent roster for this repo in `.claude/agents/` (console-builder, service-builder, mobile-builder, test-engineer, platform-reviewer), projected to `.opencode/agents/` by `pnpm agents:sync`. — Claude
- [x] 0.4 `tools/scripts/delegate-queue.mjs`: runs a list of briefs through `delegate.mjs` within the caps and writes a summary table. — Claude
- [ ] 0.5 **Human:** rotate App Store Connect key `5N7FA2XD53` (it sat in the working tree) and point EAS at the new key outside the repo.

## Phase 1 — Foundation (design.md D4–D15)

- [x] 1.1 Preference keys: `appearance.density`, `appearance.sidebar`, `locale.dateFormat`, `locale.timeFormat`, `locale.timezone` in `services/platform/identity/settings.ts`; `pnpm settings:gen`; en/ar/ru labels; tests in `services/platform/identity` (defaults, user scope, timezone validation; the keys are user-only, so there's no tenant lock). — Claude
  - Verify: `pnpm settings:gen:check` · `pnpm --filter @academorix/backend test -- identity`
- [x] 1.2 `platform/preferences.tsx`: `PreferencesProvider` + `usePreferences()` (read, write, localStorage cache, `data-density` on `<html>`), mounted in `app/providers.tsx`; `formatDate` / `formatTime` honour the preference. — Claude
- [x] 1.3 `platform/preferences-dialog.tsx`: appearance (reuses `AppearanceDialog` content), density, sidebar, language, digits, date, time, timezone; opened from the account menu and ⌘K. — Claude
- [x] 1.4 `platform/language-menu.tsx` in the header; language and digits removed from `UserMenu`; phone: first row of the nav sheet (D5). — Claude
- [x] 1.5 Sidebar preference (D13): `Sidebar.Provider` controlled by `appearance.sidebar`, ⌘B toggle and a header toggle button. **Open:** rail tooltip audit; e2e for "collapse survives reload" (goes to 1.16). — Claude
- [x] 1.6 `platform/breadcrumbs.tsx` + `usePageCrumb` from `PageShell` (D6). — Claude
- [x] 1.7 Command center (D7): move the palette out of `shell.tsx` into `platform/command-center/`; add Recent, Create (`NavItem.create`), Commands, Help, Shortcuts sheet (`?`). The "Search" group is added with 2.4, since an empty group can't render in HeroUI `Command`. — Claude
- [x] 1.8 `NavItem.pageKind` classification (named `pageKind`: `NavEntry` already uses `kind`) (design.md "Nav classification") + `create` entries for athletes, teams, staff invite, sessions, invoices, campaigns, leads. — GLM (brief `051/1.8-nav-kind.md`)
- [x] 1.9 Density tokens in `styles.css` + consumption by table cells, nav items and sheet bodies; forms opt in with `data-density-stack`. Pre-paint in `index.html`. Forms: `ResourceForm` opts in (done). — Claude
- [x] 1.10 `ResourceTable` (D8): page sizes 10/20/50/100 + range, column resize, column order, per-table memory, `views` prop + personal saved views, i18n for every string. **Open:** move the athletes list off its own `athletes/saved-views.ts` onto `views` (Phase 2, 2.2). — Claude
- [x] 1.11 `platform/status.tsx` (D9) + `status.*` i18n keys; `dashboard/status.tsx` uses its `StatusChip`. — GLM (brief `051/1.11-status-chips.md`), keys by Claude
- [x] 1.12 `platform/errors.ts` (9 categories + one next step each), `error-state.tsx`, `empty-state.tsx` (D10); `ErrorNote` renders `ErrorState`. `EmptyNote` stays until its callers move (2.2). Tests: `scripts/errors.test.mjs`. — Claude
- [x] 1.13 `platform/notify.ts` (D11: fixed durations, `apiError`, `errorSentence`) + `NotifyBridge` (catalog outside React); the Refine provider uses it. — Claude
- [x] 1.14 Page header (D12, revised): `PageHeader` (document pages) and `ResourcePageHeader` (list pages) both render one shared `PageTitle` row; `KpiGroup`. — Claude. `platform/page-title.tsx` is used by both headers; `KpiGroup` / `Kpi` re-export the existing `KpiStrip` / `MetricKpi` (HeroUI Pro), which the audit had missed.
- [x] 1.15 `apps/console/scripts/check-platform.mjs` as a **ratchet** (D17), wired into `lint`. Baseline: 95 toast + 14 table (hex cleared: certificate tokens; branding surfaces allowed as data). `.github/pull_request_template.md` links `checklist.md`. — Claude
- [~] 1.16 e2e `tests/e2e/console/platform.spec.ts`: preferences persist, language in header, crumbs, ⌘K recent/create/shortcuts, table page size + density, sidebar collapse; RTL pass. — Claude (+ GLM for selectors)
- [ ] 1.17 Phase 1 gate: `pnpm verify`, e2e green, checklist, screenshots light/dark/RTL/phone attached to the PR. — Claude + Human sign-off

## Phase 2 — Core academy operations (Overview, Academy, People, Teams, Enrollment, Schedule, Attendance)

Per domain, run plan §102 (IA → routes → contracts → permissions → list → filters → detail →
drawer → activity → documents → bulk → import/export → reports → states → mobile → dark → tests).

- [x] 2.1 Canonical routes per domain with legacy redirects (D1): `academy/*`, `people/*`, `teams/*`, `enrollment/*`, `schedule/*`, `attendance/*`; e2e + email deep links updated. — Claude design, GLM per domain
- [~] 2.2 Migrate the 14 hand-built `Table` files to `ResourceTable` or `SummaryTable` (D16). — GLM, `docs/briefs/051/2.2-tables-{1..7}.md` (loop wave 3)
- [~] 2.3 `toast` → `notify` codemod (95 files); the ratchet shrinks as each file moves. — GLM, `docs/briefs/051/2.3-notify-{1..6}.md` (loop wave 2)
- [ ] 2.4 Global entity search: read model + `search.query` endpoint (athletes, guardians, staff, teams, invoices) honouring grants; ⌘K "Search" group. — Claude (service-builder) + test-engineer isolation test
- [ ] 2.5 Dashboard Studio (§7): widget registry, layout persistence (user + academy), Overview on it. — Claude
- [ ] 2.6 People 360 frame (§20–24) shared by athlete / guardian / staff / coach; Activity (§25) and Documents (§19) as capabilities. — Claude
- [ ] 2.7 Reusable import stepper (§17) extracted from athletes import; used by guardians, staff, teams. — Claude + GLM
- [ ] 2.8 Check-in & credentials page under Attendance. — Claude
- [ ] 2.9 Phase 2 gate (`check-platform` allow-list empty for these domains).

## Phase 3 — Coach and athlete operations (Coach Studio, Development, Health & Safeguarding, Competition)

- [ ] 3.1 Studio audit against §70–77 (document model, tools, timeline, collaboration, menus, export, AI) → own task list.
- [ ] 3.2 Development: Assessments and Progress & skill cards as distinct routes; drills & curriculum outside the Studio (§26–35).
- [x] 3.3 Health: Ratios & pickup under the domain (move from `/settings/safeguarding`, redirect); special-category rules from `AGENTS.md` PII table re-checked by `security-tenancy` review. (done — verified 2026-10-15)
- [ ] 3.4 Competition operations workspace (§44).
- [ ] 3.5 Canonical routes + redirects (D1) for these domains; Phase 3 gate.

## Phase 4 — Financial and commercial (Finance, Commerce, Front Desk)

- [ ] 4.1 Wallet split: customer vs merchant (§47); Academrix Pay surfaces (§48); discounts/promotions/coupons (§49).
- [ ] 4.2 Canonical routes (`/finance/*`, `/commerce/*`, `/front-desk/*`) + redirects; Phase 4 gate.

## Phase 5 — Communication and growth (Communication, Marketing)

- [ ] 5.1 Notification system matrix (§52); templates and settings per §54–55; automations from "soon" to live.
- [ ] 5.2 Canonical routes + redirects; Phase 5 gate.

## Phase 6 — Intelligence and control plane

- [ ] 6.1 Reports & Exports as overview / catalog / saved / scheduled / exports (§56).
- [ ] 6.2 Settings control plane gaps: domains & workspace (§63), developer tools (§66), app directory (§67), tenant CMS (§68).
- [ ] 6.3 Shared + default saved views with permissions (§94) — backend.
- [ ] 6.4 Realtime event layer (§80) over presence; journey engine (§78); OCR (§79) — each starts with an ADR.
- [ ] 6.5 Mobile parity review (`apps/mobile`) for every domain touched in 2–5.
- [ ] 6.6 Final gate: `check-platform` in error mode with an empty allow-list.
