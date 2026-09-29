# Academorix — mission log

Status: `[x]` done · `[~]` in progress · `[ ]` todo · `[!]` blocked

Product spec: `/Users/akouta/Projects/academorix-domain-blueprint.md` (tenant hierarchy,
four-layer access, sport registry, modules §10–§16, waves §17, locked decisions D1–D6).

## Decisions (2026-09-27, confirmed by the user)

- **Fresh repo**, drs-lounge style: `apps/*` + `packages/*`, Turborepo, pnpm.
- **Stage order:** 1 mobile app → 2 landing page → 3 dashboard (academy console) → 4 Encore backend.
- **One role-aware mobile app.** Persona (coach / family / athlete) picks the tab set; people
  holding several personas switch in the profile sheet. Persona is presentation only — the
  server re-checks every request against grants.
- **Data:** screens use `@academorix/api` (one `AcademorixClient` interface + React hooks).
  Today it runs on the in-memory fixture adapter (Elite Sports Academy); the Encore adapter
  replaces it later with no screen changes.
- **Blueprint → stack mapping** (rules-compliant): Stripe (not Paddle), coded attribute
  sets in the Sport Registry (no SDUI / runtime schema), scope tree paths for grants,
  Academorix ID (central person registry) for cross-academy people — standalone product, no Figentra dependency, Expo (not
  Capacitor), no shared web+native component library.

## Phase 1a — foundation (owner: main) ✅

- [x] Repo, workspace, turbo, `.gitignore`
- [x] `@academorix/domain` — ids, sport registry (+ overlay, scoring, attribute sets), tenancy/scope, people/personas/grants, schedule/RSVP/attendance, billing (integer minor units). 13 tests.
- [x] `@academorix/api` — `AcademorixClient`, read models, `ApiError`, fixture adapter enforcing scoping / payer-only billing / coach-only attendance / RSVP machine / optimistic lock / idempotency; `/react` hooks. 16 tests.
- [x] `apps/mobile` shell — Expo 57, Expo Router, HeroUI Native + Pro, Uniwind Pro, TanStack Query, SecureStore session, `Stack.Protected` guards, three native tab sets, profile switcher sheet, sign-in with demo accounts.
- [x] Shared UI: `components/ui/*` (Icon, Avatar, Pill, Screen/QueryState, Section/Card, Empty, typography), `EventCard`, `status.ts`, `tab-stack.tsx`.
- [x] Seam stubs: `components/event/coach-panel.tsx`, `components/event/family-panel.tsx`, `components/shared/progress-card.tsx`.

## Phase 1b — screens (three agents in parallel)

### Coach (owner: agent-coach)

- [x] C1 Today — `app/coach/(today)/index.tsx`: greeting, next-up hero with countdown, today list, attendance-due CTA, pending-RSVP count
- [x] C2 Attendance register — `app/attendance/[eventId].tsx`: roster with P/L/A/E toggles, "mark all present", save draft / submit, `aborted` → reload prompt, haptics
- [x] C3 Teams — `app/coach/(teams)/teams.tsx`
- [x] C4 Team detail — `app/teams/[id].tsx`: roster (captain/trialist, attendance %), coaches, capacity, upcoming; family view (no roster) too
- [x] C5 Schedule — `app/coach/(schedule)/schedule.tsx`: week strip + agenda, team filter
- [x] C6 Player profile — `app/players/[id].tsx` (coach **and** family view): header, teams, guardians (call/email), medical note, attendance %, recent, `ProgressCard`; coach-only assess sheet → `useUpdateAttributes`
- [x] C7 `components/event/coach-panel.tsx`: RSVP buckets, chase (24h throttle), cancel with reason (head coach), take attendance

### Family + athlete (owner: agent-family)

- [x] F1 Home — `app/family/(home)/index.tsx`: child cards, next event per child with quick RSVP, open-invoice banner, pinned announcement
- [x] F2 `components/event/family-panel.tsx`: per-child going / not going, cancel-with-reason sheet
- [x] F3 Schedule — `app/family/(schedule)/schedule.tsx`: agenda with child filter chips
- [x] F5 Payments — `app/family/(payments)/payments.tsx`: memberships per child (payer vs read-only, D5), open invoices, history, payment methods
- [x] F6 Invoice — `app/invoices/[id].tsx`: lines, tax, total, pay with method sheet (payer only)
- [x] F7 Membership actions: pause / resume / cancel at period end / reactivate (payer only)
- [x] A1 Athlete home — `app/athlete/(home)/index.tsx`
- [x] A2 Athlete schedule + self-RSVP — `app/athlete/(schedule)/schedule.tsx`
- [x] A3 Athlete progress — `app/athlete/(progress)/progress.tsx` (uses `ProgressCard`)

### Shared (owner: agent-shared)

- [x] S2 Me tab — `components/shared/me-screen.tsx` used by all three `(me)/me.tsx`; `app/settings.tsx` (appearance, notifications, language placeholder, about)
- [x] S3 Event detail — `app/events/[id].tsx`: header (sport terminology), time/meet/venue, opponent/result, coaches, notes; mounts `CoachPanel` / `FamilyPanel`
- [x] S4 Announcements — `app/announcements.tsx` + `components/shared/announcement-card.tsx`
- [x] S5 `components/shared/progress-card.tsx`: rating card (overall + tier), time-trial card, belt card
- [x] S6 Empty-state line illustrations (`components/shared/illustrations.tsx`)
- [x] S7 Sign-in polish (brand hero), profile switcher polish

## Ownership rules (Phase 1b)

- Edit only files your section lists, plus new files under `components/<your-area>/`.
- `packages/*`, `components/ui/*`, `app/_layout.tsx`, `lib/*` are **main's**. Need a change there?
  Add it under **Requests** below and work around it on the screen side.
- Verify with `pnpm --filter @academorix/mobile typecheck` (must be green). Don't drive the
  simulator — main does visual QA with Metro hot-reload.

## Requests (to main)

- (agent-family) Read models: add the payer's display name to `ChildSummary.membership` and `Invoice` (e.g. `payer: { userId, firstName }`). Today `components/family/payer-note.tsx` resolves "Paid by Khalid" via an extra `useAthlete(childId)` per child (guardian list); falls back to "Managed by another guardian".
- (agent-family) Optional: `lib/format` `percent(rate)` helper — attendance % is rounded inline in `components/family/child-card.tsx` and `components/athlete/attendance-stat.tsx`.
- (agent-landing) `app/layout.tsx`: load Barlow Condensed with `style: ["normal", "italic"]`. The brand's display voice is Barlow Condensed **italic** (wordmark, titles, display); marketing headings use `italic`, which is currently a synthesised oblique because only the upright face is loaded.
- (agent-landing) `@academorix/domain` sport registry: add a `programme` field to `SportConfig` (team / aquatic / individual / combat / …). `components/marketing/programmes.ts` derives it from squad size + capabilities meanwhile.
- (agent-landing) Optional `globals.css`: responsive display sizes (e.g. `type-display-xl` clamping to ~52px under 640px). Worked around with an inline `clamp()` in `components/marketing/display.tsx`.
- (agent-landing) `public/brand/wordmark.*.svg` set the name in a `<text>` element; as `<img>` they cannot reach the page's Barlow Condensed and fall back to a system face. The site draws the wordmark inline (`components/marketing/wordmark.tsx`); consider outlining the name in the brand SVGs.
- (agent-dashboard) `apps/web` dependencies: add `recharts` and `react-resizable-panels` (HeroUI Pro peers). Without them `@heroui-pro/react`'s root barrel, `AppLayout` and every Pro chart fail to resolve, so the console imports Pro by subpath only (`@heroui-pro/react/sidebar`) and draws its charts as small SVG components (`components/dashboard/charts.tsx`). Swap to `AppLayout` / `AreaChart` / `BarChart` once installed.
- (agent-dashboard) Seconds the `SportConfig.programme` request above — `components/dashboard/programme.tsx` keeps a typed `Record<SportKey, Programme>` presentation lookup meanwhile.
- (agent-dashboard) `formatMoney` renders `AED 31,846.5` (min fraction digits 0): money with a non-zero minor part should show all minor digits (`31,846.50`) — brand: "amount with the currency's minor units".
- (agent-dashboard) Console read model: `AdminAthleteRow` has no recent-attendance history and `api.athlete()` is coach-only, so the athlete drawer shows the rate only. Optional `adminAthlete(id)` with recent sessions + guardian relationship/consents.
- (agent-dashboard) Optional `globals.css` `@theme`: map `--programme-*-soft`, `-soft-foreground`, `-foreground` and `--mark` to colour utilities (the console uses `bg-(--programme-team-soft)` arbitrary values).
- (agent-mobile-ui) `TeamSummary`: add `attendanceByWeek: { weekStart, rate | null }[]` (last ~8 weeks) so the coach Roster card can draw the weekly attendance sparkline (`components/viz/sparkline.tsx` is ready). Today Roster shows capacity only; team detail derives a squad-average ring + per-athlete bars from `roster[].attendanceRate`.
- (agent-mobile-ui) Read models for the new tabs (empty states until then): coach **Plans** (session plans / drills per team), coach **Notes** (staff notes on athletes and sessions), athlete **Goals** (coach-agreed targets + progress).
- (agent-mobile-ui) Family guardians: an overview-level `guardians` list on `FamilyOverview` (the Family tab reads guardians from the first child's `useAthlete`, so a guardian linked only to a second child is missed).
- (agent-mobile-ui) Seconds `SportConfig.programme`; mobile keeps the one mapping in `apps/mobile/lib/programme.ts` meanwhile.

## Phase 1c — simulator QA (main, 2026-09-28)

Verified on iPhone 17 Pro Max (iOS 26): sign-in + demo accounts, persona routing, coach Today, event detail (registry terms: Match/Pitch/Practice/Court), coach panel (reply buckets, reminder + 24h note), attendance register (prefill from RSVPs, head-coach submit → Confirmed + locked), profile switcher (Coach ↔ Family), family Home, player card (tennis rating card, Bronze), Payments, invoice detail (520 + 26 VAT = 546). Session survives app restart.

Fixed during QA:

- [x] Attendance % shown as 10000% — family/athlete screens multiplied an already-0–100 value; scale now documented on `attendanceRate` in `client.ts`
- [x] Profile switcher opened by deep link (cold start) couldn't switch — `dismissAll()` threw with nothing to dismiss; guarded with `canDismiss()`, plus safe-area inset
- [x] Pay sheet never appeared — HeroUI `BottomSheet` portal renders beneath screens pushed on the native stack; moved to a native `formSheet` route `app/pay/[invoiceId].tsx`
- [x] "Last reminded in 0m" → "just now"

Open:

- [ ] HeroUI `Button` presses from simulator synthetic taps register late or not at all (native tab taps too); card presses (`PressableFeedback`) are immediate. Confirm by hand in the simulator / on device before assuming an app bug. Unverified: family RSVP "Going", pay flow end-to-end, membership actions.
- [ ] Audit other HeroUI `BottomSheet` uses on pushed screens (`components/family/reason-sheet.tsx` is Android-only; coach `reason-prompt.tsx`) — same portal issue likely

## Brand (2026-09-28)

- [x] `packages/brand` (`@academorix/brand`) — Academorix Brand System v1 vendored from `basalt-brand/apps/academorix/brand` (tokens.css for web, native.css for mobile, wordmarks, crest). Volt accent on Paper/Night, Barlow + Barlow Condensed, 4px radius, programme colours. Read `packages/brand/README.md` + `LOGO.md`; the full Brand System page is `/Users/akouta/Projects/basalt-brand/apps/academorix/brand/brand-system.html` (read-only reference).

## Stage 2 + 3 — web (`apps/web`, Next 16 + HeroUI React v3 + Pro)

One Next app: marketing at `/`, academy console at `/dashboard`. Main owns `app/layout.tsx`, `app/providers.tsx`, `styles/globals.css`, `lib/api.ts`. API: `@academorix/api/react` `useAdmin*` hooks; demo owner `reem@elite.academy` (console only).

### Landing (owner: agent-landing)

- [x] L1 Marketing shell: `app/(marketing)/layout.tsx` (skip link, `<main id="main">`), `components/marketing/header.tsx` (inline theme-aware wordmark, nav with skewed active bar, Sign in → /dashboard/sign-in, Book a demo, theme toggle, HeroUI Pro `Sheet` mobile menu), `footer.tsx`
- [x] L2 Home `app/(marketing)/page.tsx`: night hero (display-xl + speed bar), facts strip, audiences, every-sport grid from `SPORTS` (programme colour tabs/tags, registry terminology), feature grid, CSS phone showcase (coach / family / athlete), placeholder testimonials (labelled), pricing teaser, volt CTA band
- [x] L3 `/pricing` (3 illustrative AED tiers via `formatMoney`, monthly/annual `Segment`, included list, FAQ), L4 `/features` (6 blueprint-grounded groups + sport grid), L5 `/families` (store buttons → `#`, steps, FAQ), L6 `/demo` (client-validated form, focus-to-first-error, success state, `?plan=` preselect note; no network submit)

### Dashboard (owner: agent-dashboard)

- [x] D1 Console session + sign-in (`/dashboard/sign-in`, demo accounts with `consoleRole`)
- [x] D2 App shell: sidebar, top bar (academy, season, theme toggle, user menu)
- [x] D3 Overview: KPIs, attendance trend, revenue chart, athletes by sport, today, recent payments
- [x] D4 Athletes (search, team + membership filters, detail drawer), D5 Teams, D6 Schedule, D7 Finance (invoices, arrears), D8 Staff

### Mobile rebrand (owner: agent-mobile-brand)

- [x] M1 Apply `@academorix/brand/native.css` + Barlow / Barlow Condensed; remove the Phase-1 green palette and hard-coded colours; tight radius; wordmark on sign-in

## Later stages

- [ ] Stage 4 — Encore backend (`services/*`) implementing `AcademorixClient`; Stripe Connect; Better Auth

---

# Phase 2 — full plan, module by module (started 2026-09-28)

## Brand rules the owner flagged (from the Brand System, sections Palette / Surfaces / Numerals / Iconography)

- **Dark (Night) is the default theme**; light is supported.
- **One volt action per view.** Volt fills exactly one primary action, the focus ring, the active-nav bar and the selected tab — never a page background, never body text on light, never a status. On light, volt fills carry a 1.5px graphite keyline. Links/text on light use grass-volt; on dark, volt.
- **Status is teal, never green**; warning/danger always icon + word. Status chips are soft with icon + word.
- **Italic is display only** (wordmark, page title ≤28px, display numerals). UI, buttons, forms, tables are upright Barlow; buttons and nav are sentence case; the 12px label is the only uppercase UI text.
- **Energy per persona** (set in the shell, not per screen): Coach = 2 (italic display on session titles, thumb-sized volt check-in), Family / Athlete = 3 (italic headlines, speed-bar progress, the slash as section marker, sweep transition between tabs), Console = 1 (upright, calm, tabular).
- **Header = the academy lockup**: crest in the Academorix shield frame + academy name + persona (“[ACADEMY] · Family”), then “Hi, [NAME]” / coach: “Today [DATE] · [BRANCH]”.
- **Tab sets from the brand mocks**: Coach — Today · Roster · Plans · Notes · Me. Family — Home · Schedule · Progress · Payments · Family. Athlete — Home · Schedule · Progress · Goals · Me.
- **Pictograms**: use `@academorix/brand/pictograms` (programme, sport, product set) — not generic icon fonts — for programme tags, nav, empty states, headers; spot illustrations `empty-week`, `team-pennant`.
- **Numerals**: data = Barlow 600 tabular upright; display = Barlow Condensed 900 italic (energy 3–4 only). Numbers never count up. Currency with minor units ("96.50 SAR").

## UI revision (owner: agent-mobile-ui) — see prompt; mobile only

- [x] U1 Dark default + role fixes (one volt action, status teal, italics display-only)
- [x] U2 Header: academy lockup + persona + greeting/date/branch
- [x] U3 Tab sets per brand mocks (new tabs: Coach Roster/Plans/Notes, Family Progress/Family, Athlete Goals)
- [x] U4 Pictogram component + programme tags; illustrations in empty states; data visuals (attendance ring, speed-bar progress, sparkline, rating bars)

## Modules (each = domain types + rules + tests → API contract + fixture + tests → mobile persona screens → console screens)

| #     | Module                  | Blueprint §       | Scope                                                                                                                                        |
| ----- | ----------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| M1 ✅ | Structure & Seasons     | §10.2–10.4, §11.3 | organizations/branches/regions in console, seasons + registration windows + age cut-offs, rollover, tenant sport overlay                     |
| M2 ✅ | Athletes                | §12.1, §9.1       | profile, guardians + consents, documents w/ expiry, multi-sport enrollment, transfers (team/branch), eligibility, career timeline            |
| M3    | Teams & Coaching        | §12.2–12.3        | roster ops + capacity, captain, trials, coach assignments, availability                                                                      |
| M4    | Enrollment & Waitlist   | §12.4, §16.8      | public registration, trial booking, waitlist + auto-offer, offer expiry → athlete + membership + invoice, leads                              |
| M5    | Scheduling & Attendance | §13.1–13.2, §13.5 | recurring training (RRULE), RSVP (done) + reminders, attendance review/delegation, analytics, QR/NFC check-in                                |
| M6    | Billing & Payments      | §16.3             | invoices + lines + tax by region, ledger (transactions), full/partial refunds, credit memos, dunning, session credits (Stripe adapter later) |
| M7    | Memberships             | §16.5             | plans, proration, pause/resume/cancel, sibling discount rules, family view                                                                   |
| M8    | Staff & HR              | §10.18            | profiles, pay rates, documents w/ expiry, leave, onboarding/offboarding                                                                      |
| M9    | Reception & Approvals   | §10.20            | visitors, day passes, approval queue (registration, refunds, transfers, attendance)                                                          |
| M10   | Communication           | §16.1–16.2        | announcements (targeted publish), messaging threads, notification preferences                                                                |
| M11+  | Wave 2–3                | §13.3, §14, §15   | matches + lineups + scoring strategies, progress/belt grading, medical & clearance, safeguarding, competition, drills, reporting, awards     |

### M1 — Structure & Seasons (owner: agent-m1) ✅

- [x] Domain (`packages/domain`): `Organization` (a scope node, default org), `Branch.capacity/facilities`, `Region.countries`, `Season.organizationScopeId`, `RegistrationWindow` (`win_`), `AgeRule` (`agr_`). `seasons.ts`: status machine (`SEASON_TRANSITIONS`, `canTransitionSeason`, `checkSeasonTransition` — one ACTIVE per organization), `validateSeason` (no overlap per org), `registrationState/registrationOpen`, `validateRegistrationWindow`, `ageGroupFor`, `isEligible`, `defaultAgeRule`, `validateAgeRule`, `checkRollover`, `planRollover` (U10→U11 by season gap, keeps sport/level/branch/capacity, ages out past U19, skips teams already in the target). `structure.ts`: `BUSINESS_TYPES` (terminology, features, default roles per §4), `validateBranch`, `scopeLabel`. `sports.ts`: `REGISTRY_SPORTS`, `isSportEnabled`, `checkSportDisable`, `validate/normalizeTerminologyOverrides`. 27 tests (`structure.test.ts`).
- [x] API contract: `adminStructure`, `adminSeasons`, `adminSeason`, `adminRolloverPreview`, `adminSports`; writes `createSeason`, `updateSeasonStatus`, `upsertRegistrationWindow`, `upsertAgeRule`, `rolloverSeason`, `setSportEnabled`, `setSportTerminology`, `upsertBranch` (idempotent; owner/admin only via `STRUCTURE_ADMIN_ROLES`, `permission_denied` otherwise; `failed_precondition` on invalid transitions / blocked disable / orphaning edits). Read models carry `canManage` + blocked reasons so the console never recomputes permissions.
- [x] Fixture world: orgs Elite Sport (default) + Elite Aquatics; regions UAE (AED, 5%) + KSA (SAR, 15%); Riyadh Aquatics Club branch (KSA); seasons 2025/26 closed (archived squads), 2026/27 active, 2027/28 upcoming, Riyadh launch (Aquatics, upcoming); 7 registration windows; 11 age rules. New console account `hessa@elite.academy` (front desk, read-only). Existing ids/behaviour unchanged (structure extras are added after every `rand()` call). `adminTeams` now lists active-season teams only (same rows as before).
- [x] React hooks: `useAdminStructure/Seasons/Season/RolloverPreview/Sports`, `useCreateSeason`, `useUpdateSeasonStatus`, `useUpsertRegistrationWindow`, `useUpsertAgeRule`, `useRolloverSeason`, `useSetSportEnabled`, `useSetSportTerminology`, `useUpsertBranch` (idempotency key; invalidate `["admin"]` + `["tenant"]`). 20 API tests (`fixtures/structure.test.ts`): authorization, transitions, rollover output + re-run skip, eligibility counts, sport disable blocked, idempotent replay.
- [x] Console: `/dashboard/structure` (regions, org → branch → team tree, branch drawer, add/edit branch), `/dashboard/seasons` (list, new season), `/dashboard/seasons/[id]` (status + allowed/blocked transitions with confirm, windows + age rules with add/edit, teams, plan rollover preview → confirm), `/dashboard/settings/sports` (enable switch with blocked reason, relabel terms). Components: `structure-view.tsx`, `seasons-view.tsx`, `season-detail-view.tsx`, `sports-settings-view.tsx`, `structure-kit.tsx`. Nav links are agent-console's.
- Open (for later modules): rollover copies teams, not enrollments (athletes re-register via the new season's windows — M4); moving a branch between organizations is refused (re-homes the scope subtree); events/audit/i18n from the §9 DoD land with the Encore backend.

### M2 — Athletes (owner: agent-m2) ✅ (domain · API · mobile; console screens are agent-console's)

- [x] Domain (`packages/domain/src/athletes.ts`, `athlete-drafts.ts`; ids `doc_`, `trf_`): lifecycle `ATHLETE_STATUS_ACTIONS` (active ⇄ suspended, either → archived, archived → reactivate; reason required to suspend/archive) + append-only `AthleteStatusChange`; `GuardianLink` gains `order`, `consentLog` (who/when per consent), `custodyNote`, `canPickUp`, `communication` (channels + en/ar); `effectiveConsents` (latest guardian decision wins, ties → primary), `normalizeGuardianOrder`, `checkGuardianRemoval` (last guardian of a minor, membership payer); documents (`DocumentType`, `documentStatus` valid/expiring ≤30d/expired, `maskDocumentNumber`, `validateDocumentDraft`, `documentAlerts`); `checkEnrollment` (multi-sport, one active per team, jersey unique 0–99, capacity, archived) + `checkEndEnrollment`; `Enrollment.endReason` / `transferId`; transfers (`transferKind` team/branch, `TRANSFER_TRANSITIONS` requested → approved/rejected/cancelled → completed, `checkTransferRequest` same sport + no open transfer + capacity, `checkTransferCompletion` effective date, `planTransferCompletion` closes + opens, `defaultCarryOver` — branch moves leave skill data behind per D1); `checkEligibility` (M1 age rule + `DocumentRequirement` config + `MedicalClearance` placeholder → eligible / action_needed / ineligible with per-check detail); `buildCareerTimeline`; `validateAthleteDraft(step, draft)` for the stepped create flow; `parseCsv` + `validateAthleteImport` (typed rows, per-row errors/warnings, duplicates, capacity, jerseys). 26 tests (`athletes.test.ts`).
- [x] API contract (`client.ts`): reads `adminAthletes` (extended rows + filters status/sport/branch/eligibility/documentAlert), `adminAthletePage` (cursor), `adminAthlete`, `athleteTimeline`, `adminTransfers`, `adminEligibilityPreview`, `adminTransferPreview`, `adminPlans`; writes `createAthlete` (atomic draft incl. first membership + invoice), `updateAthlete`, `setAthleteStatus`, `bulkUpdateAthletes`, `importAthletes`, `upsertGuardianLink`, `removeGuardianLink`, `setConsents`, `setGuardianPreferences`, `addDocument`, `updateDocument`, `verifyDocument`, `enrollAthlete`, `endEnrollment`, `requestTransfer`, `decideTransfer`, `completeTransfer`. Role constants `ATHLETE_WRITE_ROLES`, `ATHLETE_STATUS_ROLES`, `TRANSFER_REQUEST_ROLES`, `TRANSFER_APPROVER_ROLES`, `AGE_OVERRIDE_ROLES`. `ApiError.details` (field errors). Mobile reads extended: `AthleteDetail` gains `consents`, `documents`, `documentAlerts`, `eligibility`, `can`; `FamilyOverview.guardians` (household across all children — closes agent-mobile-ui's request); guardians now `GuardianView` (`isPayer`).
- [x] Fixture (`fixtures/athletes.ts` module + world, all after M1's data, deterministic): documents for every athlete (Adam's passport expiring in 18 days, Layla's medical form expired, Yousef's medical form unverified, a spread of expiring/expired/missing), medical-clearance placeholder map, household details (custody notes, Khalid WhatsApp/Arabic, Khalid's later transport withdrawal for Layla), last-season placements for the demo children, completed transfers `trf_001` (Hana, U10 Boys → U12 Girls, this season) and `trf_002` (last season), pending branch transfer `trf_003` (Zain → Riyadh Performance Squad, new `tea_riyadh_swim` in the Riyadh launch season), `ath_tennis_4` suspended + a suspend/reactivate history. `adminOverview.activeTeams` now counts active-season teams only (the Riyadh squad would otherwise count). 24 API tests (`fixtures/athletes.test.ts`): roles (owner, front desk, coach, parent, athlete), transitions, transfer closes/opens, last-guardian/payer guards, import dry-run vs commit, idempotent replay, family isolation.
- [x] Hooks (`@academorix/api/react`): `useAdminAthletePage`, `useAdminAthlete`, `useAthleteTimeline`, `useAdminTransfers`, `useAdminEligibilityPreview`, `useAdminTransferPreview`, `useAdminPlans`, and a `use*` mutation per write (idempotency key; invalidate `admin` + `athlete` + `family`, plus rosters when placements change).
- [x] Mobile: `app/players/[id].tsx` (coach + family) gains eligibility (card + header badges), documents (status chips icon + word, masked numbers), consents (guardians toggle with a confirmation alert; coaches read-only), guardians (order, payer, pick-up, custody note, own contact prefs → Edit), career timeline (rail + speed bar). New formSheet routes `app/documents/new.tsx` (record only — the scan arrives with Documents & Media, noted on screen) and `app/contact-preferences/[athleteId].tsx`. Family tab household reads `FamilyOverview.guardians`; Family Progress links each child to their profile. Components in `components/athlete-profile/*`. Family: "Add document" is the one volt action.
- Open: document file upload/virus scan/signed URLs (Documents & Media §10.10); `DOCUMENT_EXPIRING` reminders + effective-date job that completes approved transfers (§9.1 "scheduled job") land with the Encore backend; medical clearance is a placeholder map until M11; cross-tenant release/join (Academorix ID) is not in M2; RSVPs for a transferred athlete's new team come with M5; per-branch data sharing on transfer (`share_scope`, D1) is modelled only as `carryOver.attributes`.

#### M2 — console integration (for agent-console)

All from `@academorix/api` (types) and `@academorix/api/react` (hooks). Errors are `ApiError` with `code`: `permission_denied` (role can't), `not_found`, `invalid_argument` (bad input — `details: {field, message}[]` for draft fields, paths like `guardians.0.email`), `failed_precondition` (a rule refused it; the message is user-facing). Every write takes an idempotency key (the hooks add one; reuse the same key when retrying the same intent).

**Who can do what** (console roles; `can` / `canDecide` / `blockedReason` in the reads already say so — never recompute):

| Action                                                                                                                | owner | admin | branch_manager | front_desk | finance |
| --------------------------------------------------------------------------------------------------------------------- | ----- | ----- | -------------- | ---------- | ------- |
| Read everything below                                                                                                 | ✓     | ✓     | ✓              | ✓          | ✓       |
| Create / edit / import / enroll / end enrollment / guardians / consents (on a guardian's behalf) / documents + verify | ✓     | ✓     | –              | ✓          | –       |
| Suspend / reactivate / archive (single + bulk)                                                                        | ✓     | ✓     | ✓              | –          | –       |
| Request a transfer                                                                                                    | ✓     | ✓     | ✓              | ✓          | –       |
| Approve / reject / complete a transfer                                                                                | ✓     | ✓     | ✓              | –          | –       |
| Enroll outside the age group (`ageOverride`)                                                                          | ✓     | ✓     | –              | –          | –       |

Guardians (family app) may only: `setConsents` / `setGuardianPreferences` for their own link, `addDocument` for their children, `updateDocument` on records they added until verified.

**Reads**

- `useAdminAthletes(q)` → `AdminAthleteRow[]` (unchanged shape + `sports`, `branches`, `eligibility`, `documentAlerts {expiring, expired, missing}`, `openTransfer`, guardians' `userId/relationship/isPrimary`). Filters: `q`, `teamId`, `membership`, `status` (default hides archived; `"all"`), `sportKey`, `branchScopeId`, `eligibility`, `documentAlert: "expiring"|"expired"|"any"`.
- `useAdminAthletePage({...filters, cursor, limit})` → `{ items, nextCursor, total }` (limit 1–100, default 50; stale cursor → `invalid_argument`). Use this for the server-paged grid; `useAdminAthletes` stays for the current client-side grid.
- `useAdminAthlete(id)` → `AdminAthleteDetail`: `athlete`, `age`, `lastStatusChange`, `statusActions [{action, blockedReason, reasonRequired}]`, `guardians` (ordered `GuardianView`: consents + `consentLog`, `order`, `custodyNote`, `canPickUp`, `communication`, `isPayer`), `consents` (effective + `byName`), `documents` (`DocumentView`: masked number, `status`, `daysToExpiry`, `verifiedByName`, `canEdit`), `enrollments` (all, active first; `endReason`, `transferId`), `transfers` (`TransferView`: names, `canDecide`, `canComplete`, `completeBlockedReason`), `timeline`, `eligibility` (per placement: checks age/documents/medical + requirement states), `attendance {rate, recent}`, `membership`, `can {...}`.
- `useAthleteTimeline(id)`, `useAdminTransfers({ status: "open" | TransferStatus, athleteId })` (the approval queue), `useAdminPlans()`.

**Create flow** (Athlete → Guardians & consents → Documents → Enrollment → Membership & first invoice → Review)

- Per step, client-side: `validateAthleteDraft(step, draft, today)` from `@academorix/domain` → `FieldError[]` (steps `athlete`, `guardians`, `documents`, `enrollment`, `membership`; `"all"` for Review). `AthleteDraft = { athlete, guardians: GuardianDraft[] ({userId} or {firstName,lastName,email,phone} + relationship, isPrimary, consents, custodyNote, canPickUp, communication), documents: DocumentDraft[], enrollment: {teamId, squadRole?, jerseyNumber?} | null, membership: {planId, payer: guardianIndex} | null }`.
- Enrollment step: `useAdminEligibilityPreview({ teamId, dateOfBirth, documents: [{type, expiresOn}] })` → `{ team {capacity, enrolled, seasonName…}, ageGroupForDob, result (checks), enrollmentBlockedReason, canOverrideAge }`. Documents/medical never block enrollment; age, capacity, duplicates and archived teams do.
- Commit: `useCreateAthlete().mutate({ ...draft, ageOverride? })` — one atomic write: athlete + guardian accounts (existing email reused) + links (first guardian primary unless set) + consents (recorded by the staff user) + document records + enrollment + membership (`status: active`, payer = `guardians[payer]`) + first invoice (issued today, due +7 days, tax from the team's branch region). Returns `CreateAthleteResult`. Refuses duplicates (same name + DOB) with `failed_precondition` before writing anything. Membership plans/proration are minimal here (M6/M7 own billing).

**Transfer flow** (From → To → What carries over → Approval → Review)

- `useAdminTransferPreview({ enrollmentId, toTeamId, effectiveOn })` → `{ kind: "team"|"branch", from, to, carryOver (defaults), eligibility (at the target), blockedReason, approverRoles, canRequest }`.
- `useRequestTransfer({ enrollmentId, toTeamId, effectiveOn, reason, carryOver? })` → `requested`. Same sport only; one open transfer per enrollment; target capacity.
- `useDecideTransfer({ transferId, decision: "approve"|"reject"|"cancel", note? })` — reject needs a note; cancel by the requester or an approver.
- `useCompleteTransfer({ transferId })` — approved and `effectiveOn` ≤ today; closes the old enrollment (`endedOn`, `endReason: "transfer"`, `transferId`) and opens the new one. Future-dated → `failed_precondition` "Takes effect on …".

**Other writes**: `useUpdateAthlete({athleteId, patch})`, `useSetAthleteStatus({athleteId, action, reason})` (archive ends active enrollments; blocked while a transfer is open), `useBulkUpdateAthletes({athleteIds (≤200), action: {kind:"status", action, reason} | {kind:"enroll", teamId}})` → `{updated, failed:[{athleteId, reason}]}` (per-athlete; wire the grid's Archive bulk action to it), `useImportAthletes({csv, dryRun})` → `{report: ImportReport (fileErrors, rows [{line, row, errors, warnings}], valid, invalid), created}` — columns `first_name,last_name,date_of_birth,gender,guardian_first_name,guardian_last_name,guardian_email,guardian_phone,relationship,team,jersey`; commit creates only valid rows, `upsertGuardianLink`, `removeGuardianLink` (last guardian of a minor / payer → `failed_precondition`), `setConsents({athleteId, consents, guardianUserId})` (staff must name the guardian), `setGuardianPreferences`, `addDocument` / `updateDocument` (edit clears verification) / `verifyDocument`, `enrollAthlete({athleteId, teamId, squadRole, jerseyNumber, startedOn, ageOverride})`, `endEnrollment({enrollmentId, reason: "left"|"season_end"|"removed"|"archived"|"other", endedOn})`.

Demo data: `reem@` (owner) and `hessa@` (front desk). Try Adam (expiring passport), Layla (ineligible — medical form expired), Zain (pending branch transfer `trf_003`), Hana `ath_u12g_5` (completed transfer), `ath_tennis_4` (suspended).

#### M2 — console athletes (owner: agent-athletes-console, 2026-09-28) ✅

Everything lives in `apps/console/src/components/dashboard/athletes/` (+ `athletes-view.tsx`, `routes/athletes.tsx`); routes under `/athletes` in `app/router.tsx`.

- [x] **List** `/athletes` — Pro DataGrid (cards below 768px) server-paged by cursor through `useAdminAthletePage` (Previous/Next keeps a cursor stack; a stale cursor restarts at page 1). Columns: photo/initials + name (open transfer note), age, sport tags, team, status chip, eligibility badge + document alerts, primary guardian, balance, last attended (+ overall %). Search + filters (status incl. archived/everyone, sport, branch, team, eligibility, documents) all run in the API; below 768px the filters sit in a bottom sheet. Saved views: 6 built-ins + your own (localStorage, per browser). Selection survives paging; "Select all" fetches up to 200 matches. ActionBar: Suspend / Reactivate / Archive (`useBulkUpdateAthletes`, reason dialog, per-athlete failures in the toast), Export CSV, Message guardians (gated M10). Export CSV (toolbar) exports every match. Row menu: open, status actions.
- [x] **Register athlete** `/athletes/new` — `buildRegisterFlow` (CreateFlow focus): Athlete → Guardians & consents (stacked "Add guardian" drawer: new or existing family account, relationship, primary, pick-up, custody note, 3 consents, channels + language) → Documents → Enrollment (live `useAdminEligibilityPreview`: capacity, age group for DOB, checks, requirement chips; a blocked placement stops Continue; "Enroll outside the age group" only when the server says `canOverrideAge`) → Membership & first invoice (plans for the team, payer, invoice preview) → Review. Every step runs `validateAthleteDraft(step, draft, today)`; domain paths map onto inputs. One idempotency key per registration (kept in the draft, reused on retry); server `invalid_argument` details map back onto the steps. Lands on the new profile.
- [x] **Profile** `/athletes/:id` — RouteDrawer xl (bottom sheet < 900px), tabs: Overview (facts, status note, eligibility per placement, recent sessions, Edit details stacked drawer), Guardians (order, payer, contacts, add/edit/make primary/remove), Documents (missing / expired / expiring first, days left, verify, add/edit stacked drawer), Consents (effective + per guardian, staff record on a named guardian's behalf, latest-decision history), Enrollments & transfers (enroll in another team with preview + override, end enrollment, request → approve / reject (note) / complete / cancel), Timeline, Billing (membership, balance, invoices), History (placeholder until the audit log). Suspend / reactivate / archive with reasons from the header menu (`statusActions`). Every button reads the server's `can` / `canDecide` / `canComplete`. (Card and Footbar tabs were added by agent-playercard / agent-footbar.)
- [x] **Transfer** `/athletes/:id/transfer?enrollment=` — nested focus flow: From → To (same sport; `useAdminTransferPreview`: kind, eligibility at the target, blocker) → What carries over (preview defaults; branch moves leave skill data behind) → Approval ("Approve it now" for approvers) → Review.
- [x] **Import** `/athletes/import` — upload or paste → server dry run (per-row errors/warnings, file errors, ignored columns) → confirm (creates the ready rows). Template download.
- [x] Role matrix in `refine/access-control.ts`: `athletes` (create/edit/import/enroll = ATHLETE_WRITE_ROLES; `status` = ATHLETE_STATUS_ROLES; `override-age` = AGE_OVERRIDE_ROLES), `guardians`, `documents`, `transfers` (create = request roles; approve/complete = approver roles). Presentation only.
- [x] API (additive): `AdminAthleteRow.balance` (open invoices' amount due) and `lastAttendedOn` (last confirmed present/late session) + fixture.
- Open: `flows/stubs.ts` still carries the M2 stubs in `CREATE_FLOWS` (the live flows replace them in the routes); guardian contact order can't be reordered by drag yet (`upsertGuardianLink.order` exists); "Message guardians" waits for M10; the profile's History tab waits for the audit log.

---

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
- Settings shell (Shopify-style): `/settings/*` collapses the sidebar to its icon rail, secondary sidebar (back, search, tenant block for owners/admins, scope picker + scope items, user), 720px column, contextual save bar. Routes: `organization` (+ `entities/new`, `entities/:entityId`, `academies/new`), `general`, `users`, `structure`, `sports` (+ `:sportKey`), and `:page` / `:page/:row` for profile, plan, billing, domains, security, audit, privacy, integrations, seasons, payments, invoicing, memberships, notifications, safeguarding, documents, locations, calendar, languages, website, policies. Fixture adapter `lib/fixture-settings.ts` served through Refine. Domain: `packages/domain/src/entities.ts` (Account, BusinessEntity, `missingTaxDetails`, `maskTaxNumber`, `invoicingEntityFor` + tests).

### Console page layouts (`components/dashboard/layout/`) — agent-console-ux, 2026-09-28

Every page picks ONE frame. `import { PageShell, DateNav, ViewSwitcher, FiltersPopover, usePersistentFlag } from "@/components/dashboard/layout"`.

| Variant    | For                                        | Frame                                                                                                                                                                                                  |
| ---------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `document` | settings, forms, a record's detail          | centred column ≤ 720px; title (+ `eyebrow`, `description`, `actions`)                                                                                                                                  |
| `list`     | tables, card grids                          | wide (shell max 1600px); sticky toolbar row: title · `search` · `filters` (popover, `filterCount` badge) · `actions`                                                                                    |
| `canvas`   | calendars, boards, maps, kanbans            | full-bleed, viewport height; one-row header: title · `dateNav` · `views` · `search` · Filters (`filterMode="popover"` or `"rail"` = collapsible slim start rail ≥ 900px) · Focus · `actions`; content fills the rest and scrolls inside (`h-full` works) |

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

**Pickers (`components/dashboard/pickers/`).** Every dropdown is a HeroUI v3 **ComboBox** (type to filter, `↑/↓` `Enter` `Esc`, grouped sections with headers, a description line per option, empty + loading states, optional clear, single or multiple with removable chips). React Aria keys can't be `""`, so options with an empty id ("None", "All") are mapped internally.

| Component | For |
| --- | --- |
| `EntityCombobox` | a record: athlete, guardian, team, staff, vendor, calendar — a loaded list (`options`) or an async search (`load(query)`, 200ms debounce, stale answers dropped), `selectedOptions` for labels not loaded yet |
| `ScopeCombobox` | a scope node — grouped by level with the tenant's own level words (Branches / Squads), trail as the description; `allow`, `showSingle`, `multiple`. `ScopePicker` / `ScopeField` (flows, forms) delegate to it. `HeaderScopeCombobox` is the header's "All branches" switcher (full ≥ 1024px, icon + short label 640–1023px, top of the nav sheet on phones) |
| `EnumCombobox` | a fixed list (status, category, role, period); `allLabel` adds the "All …" option (id `all`) |

- **Rule:** an entity or **> 7 options → ComboBox with search** (Entity / Enum); **≤ 5 mutually exclusive *view* options → `ViewSegment`**; everything else → `EnumCombobox`. **No raw `Select`, `NativeSelect` or `<select>`.**
- `@academorix/forms/web` renders `select` / `multiselect` as a ComboBox by default and takes `select` / `multiselect` / `scope` slots; the console's `Field` passes `EnumCombobox` / `ScopeField`, so every `defineForm` and CreateFlow field is a ComboBox.
- **Check:** `pnpm --filter @academorix/console check:pickers` (also the tail of `lint`) fails on a raw `<select>`, a `Select` import from `@heroui/react`, or `NativeSelect` anywhere in `apps/console/src` or `packages/forms/src/web` outside `pickers/`.
- Menus stay menus: a Dropdown of *actions* (row actions, bulk bar, column visibility, the account menu with language / digits / theme / sign out) is not a picker. RadioGroups stay for form decisions that need an explanation per choice (registration decision, "this / following / all" series edits).

**Segment vs Tabs.**

- **`ViewSegment`** (`layout/view-segment.tsx`, HeroUI Pro `Segment`): switches the *view or filter of the same content in place*, 2–5 short options — Unread / All, Day / Week / Month / Resources / List / Map, List / Map, Queue / Closed, Active / Archived, Upcoming / Results, weeks 4 / 6 / 8, monthly / annual. Optional URL sync (`param="view"`). `PageShell`'s `ViewSwitcher` is a ViewSegment. Items are radios (`getByRole("radio")` in tests).
- **`PageTabs`** (`layout/page-tabs.tsx`, HeroUI `Tabs`): switches between *different panels / sections* of a record or page — athlete profile, Expenses / Recurring / Vendors, Payroll runs / profiles, Wallet balances / activity. URL-synced (`?tab=`) by default; `value` + `onChange` for a page that syncs the URL itself; the tab list scrolls sideways on phones; `<PageTabs.Panel id>` children or `content` per tab. `useUrlView(param, ids, fallback)` keeps the last choice while a child route drops the param (a drawer's own query).

**Pickers inventory (before → after).** 12 raw HeroUI `Select` sites, 2 native `<select>`, 1 custom listbox (header scope switcher), 3 forms-adapter controls (select, multiselect checkbox group, scope fallback) and 1 scope checkbox tree — all now ComboBoxes. Call sites: 159 coded `select` / `multiselect` / `scope` form fields (136 · 13 · 10) through the adapter, 19 `FilterSelect`, 6 `PickSelect`, 1 `PickOne`, 31 Studio `SelectInput`, 2 `ScopePicker`.

| File:line (today) | Was | Now | Purpose | Options |
| --- | --- | --- | --- | --- |
| `dashboard/shell.tsx:628` (+ `:579` nav sheet) | `@academorix/tenancy/web` ScopeSwitcher (custom listbox) | `HeaderScopeCombobox` | header scope ("All branches") | tree, 4–8 |
| `dashboard/filters.tsx:28` `FilterSelect` (19 sites: athletes ×6, schedule ×4, leads ×2, competition ×2, credentials, resource-table filters, Studio ×4) | HeroUI Select | `EnumCombobox` + "All …" | list filters | 3–20 |
| `dashboard/development/kit.tsx:147` `PickSelect` (pathways, performance ×3, competition) | HeroUI Select | `EnumCombobox` | team / test picker | 4–20 |
| `dashboard/structure-kit.tsx:110` `PickOne` (season detail) | HeroUI Select | `EnumCombobox` | required single choice | 2–6 |
| `dashboard/tenancy/scope-picker.tsx:80` `ScopePicker` / `ScopeField` | HeroUI Select + checkbox tree | `ScopeCombobox` (single / multiple chips) | where a record sits (flows, Structure move) | tree |
| `dashboard/crud/resource-form.tsx:184,198` (all `defineForm` / CreateFlow fields) | forms adapter Select / CheckboxGroup | `EnumCombobox` (single / multiple) | every coded select / multiselect | 2–60 |
| `packages/forms/src/web/field-control.tsx` | HeroUI Select / CheckboxGroup | HeroUI ComboBox (+ chips), `select`/`multiselect` slots | package default | — |
| `dashboard/athletes-view.tsx:880` | HeroUI Select | `EnumCombobox` (grouped built-in / yours) | saved athlete views | 4–10 |
| `dashboard/settings/settings-shell.tsx:201` | HeroUI Select | `EnumCombobox` (Academy / Branches) | settings scope | 3–8 |
| `dashboard/settings/organization-page.tsx:255, 267` | HeroUI Select ×2 | `EnumCombobox` ×2 | entity type filter, sort | 3 · 3 |
| `dashboard/settings/structure-builder.tsx:527` | HeroUI Select | `EnumCombobox` | node level | 1–4 |
| `dashboard/schedule/subscribe-drawer.tsx:159` | HeroUI Select | `EntityCombobox` | calendar feed owner | 2–12 |
| `dashboard/notifications/settings-page.tsx:180` | HeroUI Select (per row) | `EnumCombobox` | instant / digest per category | 2 |
| `dashboard/footbar/team-load-view.tsx:50` | HeroUI Select | `EntityCombobox` (grouped by branch) | team | 12 |
| `dashboard/player-card/assessment-entry.tsx:258` | HeroUI Select | `EnumCombobox` | attribute choice (belt, position) | 3–12 |
| `dashboard/reports/attendance-analytics-view.tsx:94` | native `<select>` | `EntityCombobox` | coach filter | 8 |
| `studio/studio-kit.tsx:164` `SelectInput` (31 sites) | native `<select>` | `EnumCombobox` | surface, team, session, lane, equipment… | 2–20 |

**Tabs / segments inventory (before → after).** 15 `Tabs` sites + 1 `ToggleButtonGroup` + 9 `ViewSwitcher` call sites.

| File | Was | Now | Why |
| --- | --- | --- | --- |
| `notifications/bell.tsx` | Tabs Unread / All | `ViewSegment` | same inbox, filtered |
| `safety/safeguarding-view.tsx` | Tabs Queue / Closed | `ViewSegment` | same cases, filtered |
| `settings/organization-page.tsx` | Tabs Active / Archived | `ViewSegment` | same entities, filtered |
| `competition/competition-views.tsx` (fixtures) | Tabs Upcoming / Results | `ViewSegment` | same fixtures, filtered |
| `footbar/team-load-view.tsx` | ToggleButtonGroup 4 / 6 / 8 weeks | `ViewSegment` | range of the same chart |
| `layout/page-shell.tsx` `ViewSwitcher` (schedule, structure, facilities, global-id links, finance overview, attendance analytics, reports home, messages ×2) | Tabs | `ViewSegment` | view of the same content |
| `finance-ops/expenses-view.tsx`, `payroll-view.tsx`, `commerce/wallets-view.tsx`, `payment-plans-view.tsx`, `care/documents-view.tsx`, `development/awards-view.tsx`, `pathways-view.tsx`, `performance-view.tsx`, `competition/competition-views.tsx` (detail) | Tabs (some URL-synced by hand) | `PageTabs` | different panels |
| `athletes/athlete-profile.tsx` | Tabs (local state) | Tabs, URL-synced via `useUrlView` (`?tab=card`) | record sections (the tab list sits in the drawer header, so it keeps HeroUI Tabs directly) |

### Console page audit (agent-console-audit, 2026-09-29)

Crawler: `tests/e2e/console/page-audit.spec.ts` (opt-in: `E2E_AUDIT=1 E2E_ONLY=console pnpm --filter @academorix/e2e exec playwright test console/page-audit --project=console`). Signs in as the owner (reem@) and as front desk (hessa@), visits every route in `nav.ts` + `router.tsx` (settings pages and nested drawer routes with fixture ids — 146), classifies each (renders / blank / error boundary / planned scaffold / no-access / 404), records console + page errors, and measures horizontal page overflow at 375 / 390 / 768 / 1024 / 1440 (owner). Output: `tests/e2e/.cache/page-audit/<persona>.json`.

**Result:** 0 blank, 0 crashes, 0 console errors (owner or front desk). Before: 6 blank (`/families`, `/teams/rosters`, `/teams/trials`, `/schedule/training`, `/schedule/matches`, `/schedule/private-sessions` — nav items with no page and no catalogue entry, so `PlannedModulePage` returned `null`) and 5 pages with page-level horizontal scroll. Front desk sees a calm "Your role can't see …" note on the 17 routes its role can't read — never a blank page.

**Fixes:** Families & guardians built (below); training → the schedule's List view, matches → Competition › Fixtures (old URLs redirect); rosters / trials / private sessions get catalogue entries (honest "planned" scaffolds, nav status `planned`); `PlannedModulePage` never renders nothing. Overflow: absolutely-positioned `sr-only` text and hidden checkbox inputs escaped their `overflow-x-auto` table wrappers (now `position: relative` globally), card bodies / planned sections get `min-w-0`, charts are capped at 100%.

**Responsive pass (all routes, 375 · 390 · 768 · 1024 · 1440):** no horizontal page scroll anywhere; ResourceTable is a card list below 768; every drawer is a bottom sheet below 900; Schedule opens on List below 900 (Week / Month hidden there); the Studio board keeps its zoom in / out / fit buttons (+ `+ − 0`); the leads kanban scrolls its columns inside its own container; charts resize; `ResourceForm` is one column below 640; `/settings` is the index page on phones (each item pushes its page); stepped flows show "Step 2 of 6 · <title>" + a progress bar instead of the stepper below 640. Playwright: `mobile-smoke.spec.ts` (375: 10 key pages + header + nav-sheet scope, screenshots attached) and `screens.spec.ts` (1440: 8 key pages, screenshots attached, no horizontal scroll).

**Mobile header (< 640):** menu · A mark · page title (truncated) · search · bell · avatar, every target ≥ 44px; the scope switcher lives at the top of the nav sheet; the theme toggle is in the avatar menu (all widths); search opens ⌘K full-screen. 640–1023: menu · lockup · scope as an icon + short label · search icon · bell · avatar. ≥ 1024: full scope combobox + "Jump to… ⌘K".

**Families & guardians** (`components/dashboard/families/`, `/families`, `/families/:householdId`, `/families/link`): households derived from the M2 athlete read model (children sharing a guardian share a household; id = the lowest guardian user id) — guardians, children, payer, balance (sum of open invoices), contact preference (primary guardian's first channel + language) and consent status (photo / medical / transport across the children); search (guardian, child, email, phone) + Balance / Consents / Branch filters; household drawer (guardians in contact order with relationship, channels, pickup + custody note; children → athlete profile; per-child balances + payer; Messages link); "Link a guardian" drawer flow (existing guardian or a new person by email → `upsertGuardianLink`); bulk / single "Message" = one private `startThread` per household (families never share a thread), delivered through the notification center. **API request:** an `adminHouseholds` read (households + guardian prefs + consent summary in one call) — today the page loads each athlete's detail for contact preference and consents (N+1 on the real backend).

**Notifications:** the header bell opens a floating drawer (OverlaySheet `md`, right ≥ 900 / bottom sheet below) — Unread / All `ViewSegment`, mark all read, inline actions (Going / Can't go / Acknowledge via `actOnNotification`; Pay navigates, never charges), infinite scroll (`useInfiniteQuery` + sentinel), Delivery log + Settings links; the bell stays a single control (no nested buttons). Esc inside an open picker in a dirty drawer now closes the picker instead of asking to discard.

**Still unimplemented (planned scaffolds):**

| Route | Missing |
| --- | --- |
| `/regions` | regions read/write API (currency, tax, locale, timezone per region) and a Regions page — settings shows regions only through Structure |
| `/teams/rosters` | cross-team roster view (bulk moves, capacity alerts, shirt numbers); rosters live in the Teams drawer today |
| `/teams/trials` | trial board: invite → attend → verdict → offer (invites already go out from Pathways & scouting) |
| `/schedule/private-sessions` | session packs (Commerce products), coach free-slot booking, credit debit on attendance, expiry |
| `/attendance/registers` | a registers review page (submitted / confirmed); registers are taken on mobile only |
| `/finance/memberships` | memberships list (pause / resume / cancel); plans are live in Settings › Memberships |

<details><summary>Per-route table (146 routes)</summary>

| Route | Owner (reem@) | Front desk (hessa@) | 375 · 390 · 768 · 1024 · 1440 | Fix owner |
| --- | --- | --- | --- | --- |
| `/` | renders | renders | ✓ | — |
| `/structure` | renders | renders | ✓ | — |
| `/structure/branches/new` | renders | renders | ✓ | — |
| `/structure/branches/scp_downtown` | renders | no-access note | ✓ | — |
| `/structure/branches/scp_downtown/edit` | renders | no-access note | ✓ | — |
| `/regions` | planned scaffold | planned scaffold | ✓ | M1 — agent-scopes (regions read/write API) |
| `/seasons` | renders | renders | ✓ | — |
| `/seasons/new` | renders | renders | ✓ | — |
| `/seasons/sea_current` | renders | no-access note | ✓ | — |
| `/seasons/sea_current/windows/new` | renders | no-access note | ✓ | — |
| `/seasons/sea_current/age-rules/new` | renders | no-access note | ✓ | — |
| `/facilities` | renders | renders | ✓ | — |
| `/athletes` | renders | renders | ✓ | — |
| `/athletes/new` | renders | renders | ✓ | — |
| `/athletes/import` | renders | renders | ✓ | — |
| `/athletes/ath_adam` | renders | renders | ✓ | — |
| `/athletes/ath_adam/transfer` | renders | renders | ✓ | — |
| `/athletes?tab=card` | renders | renders | ✓ | — |
| `/athletes?tab=assessment` | renders | renders | ✓ | — |
| `/families` | renders (was **blank** → fixed) | renders | ✓ | — |
| `/families/link` | renders (new) | renders | ✓ | — |
| `/staff` | renders | renders | ✓ | — |
| `/coaches` | renders | renders | ✓ | — |
| `/people/links` | renders | renders | ✓ | — |
| `/documents` | renders | renders | ✓ | — |
| `/teams` | renders | renders | ✓ | — |
| `/teams/rosters` | planned scaffold (was **blank** → fixed) | planned scaffold | ✓ | M3 — agent-squads |
| `/teams/trials` | planned scaffold (was **blank** → fixed) | planned scaffold | ✓ | M3 — agent-squads + agent-enrollment-crm |
| `/enrollment/registrations` | renders | renders | ✓ | — |
| `/enrollment/waitlist` | renders | renders | ✓ (fixed overflow at 375–1024) | — |
| `/enrollment/offers` | renders | renders | ✓ | — |
| `/enrollment/leads` | renders | renders | ✓ | — |
| `/enrollment/leads/new` | renders | renders | ✓ | — |
| `/schedule` | renders | renders | ✓ | — |
| `/schedule/new` | renders | renders | ✓ | — |
| `/schedule?view=resources` | renders | renders | ✓ | — |
| `/schedule?view=map` | renders | renders | ✓ | — |
| `/schedule/training` | renders (was **blank** → fixed) | renders | ✓ | — |
| `/schedule/matches` | renders (was **blank** → fixed) | renders | ✓ | — |
| `/schedule/private-sessions` | planned scaffold (was **blank** → fixed) | planned scaffold | ✓ | M11 — agent-scheduling + agent-commerce (packs) |
| `/schedule/bookings` | renders | renders | ✓ | — |
| `/attendance/registers` | planned scaffold | planned scaffold | ✓ | M5 — agent-offline / agent-scheduling |
| `/health/credentials?view=board` | renders | renders | ✓ | — |
| `/attendance/analytics` | renders | no-access note | ✓ (fixed overflow at 375–390) | — |
| `/studio` | renders | renders | ✓ | — |
| `/studio/drills` | renders | renders | ✓ | — |
| `/development/performance` | renders | renders | ✓ | — |
| `/development/performance/record` | renders | renders | ✓ | — |
| `/development/team-load` | renders | renders | ✓ | — |
| `/development/suggestions` | renders | renders | ✓ | — |
| `/development/pathways` | renders | renders | ✓ | — |
| `/development/pathways/prospects/new` | renders | renders | ✓ | — |
| `/development/pathways/notes/new` | renders | renders | ✓ | — |
| `/development/awards` | renders | renders | ✓ | — |
| `/development/awards/issue` | renders | renders | ✓ | — |
| `/development/awards/templates/new` | renders | renders | ✓ | — |
| `/health/medical` | renders | no-access note | ✓ | — |
| `/health/incidents` | renders | renders | ✓ | — |
| `/health/incidents?status=clearance` | renders | renders | ✓ | — |
| `/health/incidents/inc_adam_ankle` | renders | renders | ✓ | — |
| `/health/safeguarding` | renders | renders | ✓ | — |
| `/health/credentials` | renders | renders | ✓ | — |
| `/health/credentials/new` | renders | renders | ✓ | — |
| `/health/consents` | renders | renders | ✓ | — |
| `/health/access-log` | renders | renders | ✓ | — |
| `/health/emergency` | renders | renders | ✓ | — |
| `/health/emergency/new` | renders | renders | ✓ | — |
| `/competition` | renders | renders | ✓ | — |
| `/competition/new` | renders | renders | ✓ | — |
| `/competition/fixtures` | renders | renders | ✓ | — |
| `/competition/standings` | renders | renders | ✓ | — |
| `/finance` | renders | renders | ✓ | — |
| `/orders?tab=payments` | renders | renders | ✓ | — |
| `/finance/memberships` | planned scaffold | planned scaffold | ✓ (fixed overflow at 375) | M7 — agent-commerce |
| `/finance/expenses` | renders | renders | ✓ | — |
| `/finance/expenses/new` | renders | renders | ✓ | — |
| `/finance/expenses/recurring/new` | renders | renders | ✓ | — |
| `/finance/expenses/vendors/new` | renders | renders | ✓ | — |
| `/finance/expenses/categories/new` | renders | renders | ✓ | — |
| `/finance/payroll` | renders | no-access note | ✓ | — |
| `/finance/payroll/new` | renders | no-access note | ✓ | — |
| `/finance/payroll/profiles/new` | renders | no-access note | ✓ | — |
| `/finance/overview` | renders | no-access note | ✓ (fixed overflow at 375–390) | — |
| `/orders` | renders | renders | ✓ | — |
| `/orders/new` | renders | renders | ✓ | — |
| `/refunds` | renders | renders | ✓ | — |
| `/refunds/new` | renders | renders | ✓ | — |
| `/returns` | renders | renders | ✓ | — |
| `/disputes` | renders | no-access note | ✓ | — |
| `/cases` | renders | renders | ✓ | — |
| `/cases/new` | renders | renders | ✓ | — |
| `/wallets` | renders | renders | ✓ | — |
| `/wallets/adjust` | renders | renders | ✓ | — |
| `/discounts` | renders | no-access note | ✓ | — |
| `/discounts/new` | renders | no-access note | ✓ | — |
| `/payment-plans` | renders | renders | ✓ | — |
| `/payment-plans/new` | renders | renders | ✓ | — |
| `/front-desk` | renders | renders | ✓ | — |
| `/front-desk/visitors` | renders | renders | ✓ | — |
| `/front-desk/visitors/new` | renders | renders | ✓ | — |
| `/front-desk/visitors/day-pass` | renders | renders | ✓ | — |
| `/front-desk/approvals` | renders | renders | ✓ | — |
| `/announcements` | renders | renders | ✓ | — |
| `/announcements/new` | renders | renders | ✓ | — |
| `/messages` | renders | renders | ✓ | — |
| `/notifications/log` | renders | renders | ✓ | — |
| `/ai` | renders | renders | ✓ | — |
| `/ai/coach` | renders | renders | ✓ | — |
| `/ai/academy` | renders | renders | ✓ | — |
| `/ai/athlete` | renders | renders | ✓ | — |
| `/ai/parent` | renders | renders | ✓ | — |
| `/ai/video` | renders | renders | ✓ | — |
| `/reports` | renders | no-access note | ✓ | — |
| `/reports/schedules/new` | renders | no-access note | ✓ | — |
| `/reports/attendance` | renders | no-access note | ✓ | — |
| `/settings` | renders | renders | ✓ | — |
| `/settings/organization` | renders | renders | ✓ | — |
| `/settings/organization/entities/new` | renders | renders | ✓ | — |
| `/settings/organization/academies/new` | renders | renders | ✓ | — |
| `/settings/profile` | renders | renders | ✓ | — |
| `/settings/general` | renders | renders | ✓ | — |
| `/settings/users` | renders | renders | ✓ | — |
| `/settings/structure` | renders | renders | ✓ | — |
| `/settings/sports` | renders | renders | ✓ | — |
| `/settings/sports/football` | renders | renders | ✓ | — |
| `/settings/plan` | renders | renders | ✓ | — |
| `/settings/billing` | renders | renders | ✓ | — |
| `/settings/domains` | renders | renders | ✓ | — |
| `/settings/security` | renders | renders | ✓ | — |
| `/settings/audit` | renders | renders | ✓ | — |
| `/settings/privacy` | renders | renders | ✓ | — |
| `/settings/integrations` | renders | renders | ✓ | — |
| `/settings/integrations/footbar` | renders | renders | ✓ | — |
| `/settings/seasons` | renders | renders | ✓ | — |
| `/settings/payments` | renders | renders | ✓ | — |
| `/settings/invoicing` | renders | renders | ✓ | — |
| `/settings/memberships` | renders | renders | ✓ | — |
| `/settings/notifications` | renders | renders | ✓ (fixed overflow at 375–390) | — |
| `/settings/safeguarding` | renders | renders | ✓ | — |
| `/settings/documents` | renders | renders | ✓ | — |
| `/settings/locations` | renders | renders | ✓ | — |
| `/settings/calendar` | renders | renders | ✓ | — |
| `/settings/languages` | renders | renders | ✓ | — |
| `/settings/website` | renders | renders | ✓ | — |
| `/settings/policies` | renders | renders | ✓ | — |
| `/definitely-not-a-page` | 404 page | 404 page | ✓ | — (expected) |

</details>

## Landing (agent-landing) — 2026-09-28

- [x] Page-builder content model (Sanity-shaped): `apps/web/lib/marketing/content/` — `schema/*` (doc + section types), `docs/*` (data), `navigation.ts` (`siteSettings.navigation`), one loader `getPage/getAll/getNavigation`. Pages render via `<DocPage>` → `SectionRenderer`.
- [x] Mega-menu (≥1024px morphing floating panel, sliding pill, dim/blur, per-menu zones + rails, hover intent + aim delay, keyboard) and full-screen mobile menu (accordions, sport tiles, pinned CTAs, focus trap). Footer from the same doc, collapsible < 768px.
- [x] Sports: `/sports` + `/sports/[slug]` (5 registry + gymnastics/athletics as roadmap), per-sport hero variant + `sportTheme`, live `PlayerCard` (7 layouts), terminology, attributes, OG images.
- [x] Home: persona hero, day timeline, sport switcher, safety highlight, charts, AI teaser, ROI calculator, comparison, EN⇄AR RTL demo, phone carousel (< 768px), FAQ JSON-LD.
- [x] `/safety`, `/trust`, `/ai`, `/pricing` (overhaul), `/solutions` + 10 solution pages (`/families` → 308), resources/company/legal stubs, `sitemap.xml`, `robots.txt`, Organization + SoftwareApplication + FAQPage JSON-LD.
- [ ] Move `lib/marketing/sport-cards.ts` into `SportConfig.card` (domain); `apps/studio` + Sanity schemas from the type list; ~~wire demo/waitlist/DPA forms to a real endpoint~~ (done 2026-09-28, `/api/forms/*`).

## Sanity CMS for the landing (agent-sanity) — 2026-09-28

- [x] `apps/studio` (`@academorix/studio`, Sanity Studio 4.22, standalone): schemas for `page`, `sport`, `solution`, `resource`, `legal`, `navigation` + `siteSettings` singletons and all 62 section types, mirroring `apps/web/lib/marketing/content/schema/*` field for field (option lists = the TS unions; icon/pictogram lists imported from their source); `seo` + `accessibleImage` (hotspot, required alt); desk groups Pages · Sports · Solutions · Resources · Legal (per language) · Settings; EN/AR via `@sanity/document-internationalization` 4.1; Presentation tool → `localhost:3100` + draft mode; typegen → `apps/web/lib/sanity/sanity.types.ts`. README has dev / typegen / seed / deploy / webhook steps.
- [x] Landing `apps/web/lib/sanity/*`: `next-sanity` 11 client (CDN, fail-fast), `defineQuery` GROQ, generated types, `normalize.ts` (Sanity shape → TS model), `sanityFetch` (tags `sanity`, `sanity:<type>`, `sanity:<type>:<slug>`, 1h safety net; drafts + stega on prose only in draft mode with `SANITY_API_READ_TOKEN`), `urlFor` (`@sanity/image-url`). `getPage/getAll/getNavigation/getSiteSettings` read Sanity; the TS content (`content/local.ts`) is the fallback when Sanity is unreachable or has no documents of a type. Routes: `/api/revalidate` (signed webhook, `SANITY_REVALIDATE_SECRET`), `/api/draft-mode/{enable,disable}`; `<VisualEditing />` in the marketing layout.
- [x] Seed: `pnpm --filter @academorix/studio seed` → `apps/studio/seed/landing.ndjson` (42 docs, deterministic `_id`/`_key`; fails on any TS field the schema lacks). Round-trip (seed → normalize) matches the TS content.
- [ ] **Human:** `npx sanity login`, then `cd apps/studio && pnpm seed && npx sanity dataset import seed/landing.ndjson production`; create the revalidate webhook; set `SANITY_API_READ_TOKEN` + `SANITY_REVALIDATE_SECRET` on the landing deployment; `npx sanity deploy`.
- [x] Arabic routes (`/ar`) on the landing (agent-landing, 2026-09-28 — see "Landing: Arabic, forms, page builder").

## Sport-dynamic player card & sport theming (agent-playercard) — 2026-09-28

- [x] **Domain** (`packages/domain/src`): `SportConfig.card = { layout, stats, tiers, meta, position, grade, line, pattern, pictogram }` for every registry sport (`card-config.ts`) — football rating card (PAC·SHO·PAS·DRI·DEF·PHY + overall + position), swimming lane card (PBs per stroke × distance), tennis ladder card, basketball stat line, karate belt card, generic fallback. Gymnastics (level card) and athletics (PB board) are `ROADMAP_SPORTS`, deliberately **not** `SportKey` (that would make them enable-able and break every `Record<SportKey, …>`). `buildPlayerCard()` → one `PlayerCardView` union; `TIER_LABEL` (diamond → "Elite"); `detectEvolution()`; `cardHistory()` per season; `cardShareDecision()` + `shareableCard()` (minors: guardian photo consent, first name only, no group/school/location; reuses `ADULT_AGE`). `swim.ts` (format/parse/PB/improvement/lap splits/pace), `belts.ts` (progress, stripes, grading). Karate attribute set v2 adds `stripes` (0–3). 24 tests in `player-card.test.ts`.
- [x] **Brand**: `@academorix/brand/sport-patterns` (path data, 480×240, 24-grid grammar — ported from the landing's `sport-pattern.tsx`) and `@academorix/brand/card-frames` (tier frames from the fixed palette, never volt; belt swatches).
- [x] **Mobile**: `components/player-card/` — `PlayerCard` (all 7 layouts), `CardHistory`, `ShareCardButton` (consent-gated RN `Share`, text only), `EvolvedMoment` (Reanimated spring + expo-haptics, reduced-motion aware; plays once per tier rise per device via `lib/card-tiers.ts`), `EnrollmentCard`; used by `AthleteProgress` (athlete + family Progress) and `players/[id]`. Sport theming: `lib/sport-theme.ts` + `components/brand/sport-surface.tsx`; per-child pattern on `ChildCard` and family Progress headers, sport pictogram/terms/empty state on the athlete home.
- [x] **Console**: `components/dashboard/player-card/` — `PlayerCardPreview` (HeroUI Pro `HoloCard`, sport pattern as texture, tier frame), `AttributeRadar` (HeroUI Pro `RadarChart` + value table), `AssessmentEntry` (fields from `SportConfig.card` + attribute set, swim times as m:ss.hh, live preview + "evolves the card" notice, `useUpdateAttributes`), `AthleteCardPanel` (drop-in). `useUpdateAttributes` now also invalidates `admin`.
- [ ] **agent-athletes-console**: place `AthleteCardPanel` in the athlete profile drawer (one per enrollment).
- [ ] **API (request)**: `AdminAthleteDetail.can.assess` (server-decided) so the console can show the assessment form; today only a team's coaches may assess and the API refuses console staff.
- [ ] **API (request)**: past-season enrollments (with `seasonName`) on `AthleteDetail` so mobile card history has more than the current season; external card stats (tennis ladder rank/recent results, basketball PTS/REB/AST/FG%, next grading date) — the card shows "—" until they exist.
- [ ] **Mobile (follow-up)**: export the card as an image — needs a view-snapshot native module (e.g. `react-native-view-shot`), not added (no new native modules this round); sharing is text-only.
- [ ] **agent-sanity / agent-landing**: `apps/web/lib/marketing/sport-cards.ts` should import `CARD_CONFIGS`, `ROADMAP_SPORTS`, `TIER_LABEL`, `formatSwimTime` from `@academorix/domain` and `SPORT_PATTERNS` from `@academorix/brand/sport-patterns` (left untouched — apps/web is theirs).
- [ ] **Footbar**: approved attribute deltas go to `AssessmentEntry`'s `suggested` prop (pre-fill only; saving is still the coach's action).

## Scopes & tenancy (agent-scopes) — 2026-09-28

**Account → Tenant(s) → configurable scope tree.** Security rule in AGENTS.md §10: the tenant is session state; a tenant id from the client is only a hint validated against memberships.

- **Domain** (`packages/domain/src/scopes.ts`, 40 tests): `defineScopeTypes()` (keys, labels/plural, `allowedParents`, icon, optional; exactly one root and one leaf, neither optional; no cycles; ≤ `MAX_SCOPE_DEPTH` 5) and `ACADEMORIX_SCOPE_TYPES` (academy → organization? → region? → branch? → team) with `ACADEMORIX_SCOPE_PRESETS` (single / branches / chain). `ScopeNode.type` replaces `kind` (+ optional `tenantId`, `status`). Per tenant: `TenantScopeConfig` → `resolveScopeLevels`, `validateTenantScopeConfig`, `levelLabel`, `allowedParentLevels`, `visibleScopeLevels` (a level with one node is hidden). Paths: `ancestorPaths`, `ancestors` (nearest first), `descendants`, `childrenOf`, `buildScopeTree`, `rebasePath`, `scopeLabelFromName`. Validation: `checkScopePlacement` (create / move) and `validateScopeTree`. `previewScopeLevelChange` (created default nodes, removed nodes + who owns their records after, every path rewrite, blocked reasons). `resolveScopeSettings` (region / currency / locale / tax / time zone / invoicing entity inherited down the tree, with `from`). `Tenant.accountId`; `acc_` / `ent_` live in `ids.ts` (`AccountId = Id<"account">`, `BusinessEntityId = Id<"entity">`).
- **Fixtures**: Elite's tree now has the academy root `scp_elite` (organizations' parent). `fixtures/tenancy.ts`: account `acc_elite_group` with two tenants — Elite (chain) and **Ace Tennis Club** `ten_ace` (academy → team, "Squad" labels, 3 teams). Memberships: reem@ (owner of both), sara@ (family at both), daniel@ (coach of two Ace squads — the multi-scope case). Only Elite has module data; switching to Ace changes the tenancy context (branding, levels, tree, grants). Structure terminology in `adminStructure` follows the renamed levels.
- **API** (`TenancyApi`, `react/tenancy.tsx`): `tenancy()` / `useTenancy` → `TenancySnapshot` (account, tenant, memberships, scopeConfig, visible scopes, grantedPaths, consoleRole, flags); `switchTenant` / `useSwitchTenant` (membership-checked, `not_found` otherwise; invalidates every query); `saveScopeNode` / `useSaveScopeNode` (create / rename / move, rewrites paths below, keeps Elite's teams / branches in step); `setScopeLevels` / `useSetScopeLevels` (`dryRun` preview; commit fails `failed_precondition` when records can't re-home, e.g. an organization that owns seasons). Owners / admins only. `me()` now lists every membership and the session's active tenant. `AdminAthleteDetail.can.assess` (owner, admin, the athlete's team coaches); `updateAttributes` accepts owners / admins too.
- **`packages/tenancy`** (`@academorix/tenancy`, 10 tests): core — `TenantProvider` (snapshot, injected `onSwitchTenant`, `can`, `storage`), `useTenant`, `useActiveScope`, `useScopeLabel`, `useScopeLevels`, `useCan` (fails closed without a check), `roleCheck`, `buildTenancyModel` / `resolveActiveScope` / `inActiveScope`. `/web`: `TenantSwitcher`, `ScopeSwitcher` (plain React DOM + console tokens; the console adds the folder as a Tailwind `@source`). `/native`: `TenantList`, `ScopeChip`, `ScopeList` (react-native + Uniwind; react-native resolves from the app — the package has no copy, mobile's tsconfig maps its types).
- **Console**: `lib/tenancy.tsx` `ConsoleTenancy` (localStorage per tenant, `consoleCan`); header `ScopeSwitcher` ("All branches / …") → `activeScope` → Refine `getList` filters every list (`meta.scopePath` overrides; `null` opts out; `refine/scope-filter.ts`); sidebar academy card + switch drawer read TenantProvider and switch via `identity.switchTenant`. Settings → Structure = `StructureLevelsCard` (levels on/off, labels, migration review drawer) + `StructureTreeCard` (tree, add / edit / move drawers). `ScopePicker` (`components/dashboard/tenancy/`) for create flows; the branch flow hides the organization field when there's one. Athlete profile: "Card" tab (agent-playercard's `AthleteCardPanel` per active enrollment, Footbar-suggested values) and the "Footbar" tab gated on `WEARABLE_PROVIDERS`.
- **Mobile**: `lib/tenancy.tsx` `AppTenancy` (SecureStore); the header lockup reads TenantProvider and opens `/switch-academy` (formSheet, `TenantList`) for multi-academy people; `ScopeChip` → `/switch-scope` (formSheet, `ScopeList`) only with grants on more than one scope.
- **Next**: wire `ScopePicker` into each remaining create flow as those flows land; send the active scope as a validated `X-Scope-Path` header once the Encore adapter exists (the console filters client-side today); per-tenant module data in the fixture world.

## Notification center (agent-notifications) — 2026-09-28

- [x] **Domain** `packages/domain/src/notifications.ts` (+ 20 tests): 10 categories × 5 channels (`CATEGORY_INFO`, `CHANNEL_INFO` — SMS/WhatsApp `available: false`); **`NotificationIntent`** discriminated on `category` + `kind` with typed payloads (`NotificationPayloads`; add kinds additively) and `notificationIntent(category, kind, fields)` for emitters; `isMandatory` (safeguarding, account, `payments.payment_failed`) / `isUrgent` (safeguarding + account pierce quiet hours and digest) / `isLockedCell`; `Preference` (matrix, timezone, quiet hours, instant|digest per category, `digestAt`, per-child `paused` + partial matrix); `shouldDeliver(intent, prefs, now, { pushPermitted })` → per-channel `send | defer | digest | skip` with reason and `sendAt`; `batchDigests`; `Notification` inbox model, `inFolder`, `unreadCount`; `DEEP_LINKS` table + `deepLinkFor`, `inlineActionsFor` (Going / Can't go / Pay — navigates, never charges / Acknowledge); delivery log `DeliveryStatus` transitions, `RETRY_POLICY` (5 attempts, 1m→5m→30m→2h), `recordDelivery`, `nextRetryAt`; `AnnouncementAudience` + `describeAudience`. Ids: `ntf_`, `dlv_`.
- [x] **API** `packages/api/src/notifications.ts` (`NotificationsApi`, extended by `AcademorixClient`) + fixture `packages/api/src/fixtures/notifications.ts` (+ 12 tests): `notifications(q)` / `notificationCounts()` / `markNotifications({ids|"all", action})` / `actOnNotification` (RSVP goes through `respondRsvp` rules) / `notificationPreferences` / `updateNotificationPreferences({patch})` (locked cells → `invalid_argument`) / `registerPushDevice`; console `adminNotificationSettings` / `updateNotificationDefaults` / `adminAudienceOptions` / `previewAudience` / `sendAnnouncement` (owner/admin/branch_manager; now or scheduled) / `adminDeliveryLog` / `retryDelivery`. Hooks in `@academorix/api/react` (`react/notifications.tsx`). **Other modules deliver through `notify.emit(intent)`** in `fixtures/client.ts` — it runs `shouldDeliver` and writes inbox + delivery rows.
- [x] **Mobile**: `NotificationBell` in `AcademyHeader`; `/notifications` inbox (All/Unread/Read/Archived, category chips with unread counts, inline actions, long-press/a11y action to archive, deep links, read-all); `/notifications/preferences` (matrix with locked mandatory rows + reason, instant/digest, quiet hours + digest time in the user's zone with "use this phone's timezone", per-child pause/overrides/reset); `/notifications/push` primer (formSheet) behind `lib/push.ts` `PushAdapter` (simulated in dev, `unavailable` in release). Settings' device-local toggles now link here.
- [x] **Console**: top-bar bell + popover inbox; `/settings/notifications` (category × channel defaults, delivery mode, quiet hours/digest, templates list; save bar; view-only for other roles); `/announcements/new` "Send announcement" focus CreateFlow (Audience with live recipient count → Channels → Content → Schedule → Review); `/notifications/log` delivery log (status/channel/category filters, totals, retry). Policies `announcements`, `notification-settings`, `deliveries` in `refine/access-control.ts`; nav "Notification settings" + "Delivery log" live.
- [x] **Email**: `packages/emails` (`@academorix/emails`) — React Email templates `announcement`, `session-change`, `payment-due`, `payment-failed`, `pickup-notice`, `digest`; brand tokens as hex with a drift test against `@academorix/brand/tokens.css`; RTL; mandatory templates explain instead of offering to unsubscribe; `renderEmail(name, props)` → `{subject, html, text}`; `pnpm --filter @academorix/emails preview` (:3300).
- [ ] Follow-ups: install `expo-notifications` and implement `expoPushAdapter` in `apps/mobile/lib/push.ts` (native — needs a new dev build); wire Resend in the notification service with application secret **`ResendApiKey`** (name only — a human sets the value); the unused `m10.announcement` stub in `flows/stubs.ts` is superseded by `notifications/send-announcement.tsx`; bilingual (AR) announcement content.

---

## Scheduling — agenda, recurrence, conflicts, calendar sync (owner: agent-scheduling, 2026-09-28)

**Domain** (`packages/domain/src/scheduling/`, exported from the root; `rrule` added to `@academorix/domain`):

- `timezone.ts` — wall time ↔ UTC without a date library (`zonedWallToUtc` resolves a spring-forward gap forward and a fall-back overlap to the earlier instant, like Temporal's `"compatible"`), `utcToLocal`, `localDateOf`, `formatRange`.
- `recurrence.ts` — `SessionSeries` (RRULE body, local `startLocal`, duration, resources, coaches, `skipBreaks`, `exceptions` keyed by the original local start, `rsvp: RsvpSettings`, `version`). `buildRRule` / `validateRecurrence` / `describeRecurrence` / `shortRecurrenceLabel`; `expandSeries` (expanded in the floating wall-clock frame so 17:00 stays 17:00 across DST; duration is elapsed time; season bounds + term breaks → `skipped`); `applySeriesEdit(series, key, "this" | "following" | "all", change, { now, newSeriesId })` — `this` = exception, `following` = split (COUNT totals kept, later exceptions move), `all` = shift rule + weekdays (a shift across midnight moves BYDAY); **an `all` edit of a series that already started is applied as `following` from the next occurrence — history is never rewritten**; edits of started sessions or into the past are refused.
- `conflicts.ts` — `detectConflicts(slot, ctx)` / `previewMove(slot, start, end, ctx, { resourceIds?, coachStaffIds? })` / `detectAllConflicts`. Kinds: `venue_double_booked` (a parent resource books its children), `coach_double_booked`, `athlete_double_booked` (warn), `capacity` (shared resources fill up to capacity = block; roster > exclusive space = warn), `outside_season`, `term_break` (closed day = block, else warn), `coach_unavailable` (synced free/busy, warn), `in_the_past`, `invalid_time`, plus pluggable `checks`. **Ratio:** safety owns `RatioRule`; scheduling consumes it through `RatioGuard` + `ratioCheck(guard)` (`simpleRatioGuard(n)` is the fallback until safety wires theirs in).
- `availability.ts` — `FreeBusyBlock` has no title by type; `toFreeBusy` is the one door for provider data (keeps times only, merges); `busyOverlapping`, `freeWindows`, `CalendarLink` (masked `accountHint`, push/free-busy flags, channel renewal).
- `calendar-feed.ts` — ICS (RFC 5545: escaping, 75-octet UTF-8 folding, CRLF, UTC `DTSTART`, stable `UID`, `SEQUENCE`, `STATUS:CANCELLED`, refresh hints), `feedEvents` ("Adam · U10 Boys training" — first names only), token in the URL **path** (`/feeds/:id/:token.ics`), `webcalUrl`, `googleSubscribeUrl`.
- `resources.ts` — `SchedulingResource` (venue / court / pitch / pool / lane / coach, parent, capacity, `shared`), `SeasonCalendar` + `CalendarBreak`.
- Ids: `series` `ser_`, `resource` `res_`, `calendarFeed` `cal_`, `calendarLink` `ccl_`, `calendarBreak` `brk_`.

**API** (`packages/api/src/scheduling.ts` types, `fixtures/scheduling.ts` module, `react/scheduling.tsx` hooks). `SCHEDULE_ADMIN_ROLES` = owner / admin / branch_manager write; any console role reads the board.

- `scheduleBoard({ from, to, branchScopeId?, teamId?, coachStaffId?, resourceId?, includeBusy? })` (≤ 62 days) → sessions with `series` ref, `conflicts`, `canEdit`; resources, coaches, teams, branches, `busy`, season calendar.
- `previewSessionMove` (no write) · `moveSession({ …, scope?, acknowledgeWarnings })` — blocking → `failed_precondition` with the reason; warnings need `acknowledgeWarnings`; series edits re-materialise future events only · `cancelSession({ eventId, scope?, reason })`.
- `previewSessionDraft(draft)` / `createSessions({ …draft, acknowledgeWarnings })` — the "New session" flow; any blocked occurrence refuses the whole create.
- `calendarFeeds()` / `createCalendarFeed({ owner })` (URL returned once; a new link for the same owner revokes the old) / `revokeCalendarFeed` / `calendarFeedIcs({ feedId, token })` (the public GET; unknown, revoked and wrong token all answer `not_found`).
- `calendarSync()` / `connectCalendar({ provider })` (simulated OAuth) / `disconnectCalendar` (drops that calendar's busy blocks) / `setCalendarSyncPrefs({ overlayEnabled?, linkId?, pushSessions?, readFreeBusy? })`.
- `EventSummary` gained optional `recurrence` (everyone) and `conflicts` (staff only — never families).
- Seed: resources per branch, weekly training series derived from the world plan, a mid-term break (+15–19 days) and a closed public holiday (+23), Omar (Google) + Lina (Microsoft) connected with busy blocks, one busy block over Omar's next U10 session and a seeded "U12 Girls finishing clinic" double-booked onto a U10 pitch + coach. Feed tokens are generated at run time (only a hash + last 4 are kept).
- Tests: `fixtures/scheduling.test.ts` (23).

**Console** (`apps/console/src/components/dashboard/schedule/`; `schedule-view.tsx` re-exports it). Reads/writes via Refine `useCustom` / `useCustomMutation` over `refine/schedule-routes.ts` (spread into the data provider's custom routes); `events` policy now writable by `SCHEDULE_ADMIN_ROLES`.

- HeroUI Pro `Agenda` day / week / month used as-is; the drop preview is recoloured by a **local** `previewMove` (red = blocked, amber = warning) with a pointer-following reason chip; resize tracked the same way. Dropping opens `ChangeDialog`: server re-check, scope prompt for series ("This session / This and following / All sessions"), "Move anyway" for warnings, one idempotency key per dialog.
- Resource view: one day, lanes per pitch / court / pool / lane (+ whole venue when used) and per coach, on the Agenda's time-grid classes; drag across lanes re-books (or re-assigns the coach), bottom edge resizes, double-click a lane to create; busy blocks hatched on coach lanes.
- List view (default below 900px; week/month hidden there). Filters: branch, team, coach, venue; "Coach availability" toggle.
- Create by drag → `/schedule/new?start&end&resource` → `NewSessionRoute` CreateFlow (focus): Team → Type → Venue → Coach → When & repeat (weekday picker, ends at season / date / count, skip breaks) → RSVP → Check (every occurrence with its conflicts; blocks stop the flow) → Review.
- `SubscribeDrawer` (ICS link shown once + copy, webcal / Google buttons, your links with revoke). Settings → **Calendar sync** (`/settings/calendar`): ICS card, Google / Microsoft connect stubs (staff with a coaching profile), connected coaches with push / free-busy switches, the overlay toggle.

**Mobile**: shared `components/schedule/day-strip.tsx` (coach schedule now uses it; family / athlete schedule gained it in Upcoming), `EventCard` shows the recurrence label and, for coaches, a `ConflictBanner`; event detail shows it too. `app/calendar-subscribe.tsx` (formSheet) creates a feed and hands it to the share sheet / `webcal://`; `SubscribeRow` on every schedule.

**Follow-ups:** `expo-calendar` per-event "Add to calendar" + permission primer (native module — not installed); the Encore scheduling service (real token hashing, `GET /feeds/:id/:token.ics`, Google watch channels / Graph subscriptions + sync tokens, writing sessions into coach calendars; provider client secrets are application secrets a human sets); wire safety's `RatioRule` into `RatioGuard`; the Agenda's current-time line uses the browser zone while the grid shows academy time; the M5 `trainingScheduleFlow` / `sessionFlow` stubs in `flows/stubs.ts` can be retired in favour of `m5.new-session`.

## Commerce (agent-commerce) — 2026-09-28

- [x] Domain `packages/domain/src/commerce/*` (integer minor units, 32 tests): double-entry ledger (`LedgerTransaction`/`LedgerEntry`, wallet/receivable/cash/revenue/refunds/vat/promotions/adjustments/breakage; balances always derived), credit grants with expiry (FIFO by expiry, breakage), `Order` machine + timeline, `Refund` (refundable cap, approval threshold, four-eyes), `ReturnRequest` (kit only, window), `Dispute` (deadlines, evidence), `ResolutionCase` (SLA, outcome), `SavedPaymentMethod`, discounts/promo/sibling, pro-rating, freeze policy, instalment plans, dunning, `COMMERCE_PERMISSIONS` (`wallet.adjust`, `invoices.refund`, …), line-level VAT + `resolveInvoiceIssuer` (uses `entities.ts`), credit notes, ZATCA data model + TLV QR builder/parser. Payment `NotificationIntent`s added additively (`payments.refund_requested|refund_decided|wallet_credit_added|order_updated|return_updated|case_updated|dispute_opened`).
- [x] API `packages/api/src/commerce.ts` (`CommerceApi`, merged into `AcademorixClient`), fixtures `fixtures/commerce.ts` (ledger synced with every invoice incl. `createAthlete`/`payInvoice` ones; seeded orders/refunds/returns/disputes/cases/discounts/plans; SAR Riyadh order through the KSA entity), hooks `react/commerce.tsx`. 20 tests.
- [x] Mobile: `/wallet`, `/payment-methods` (+ `/new` stub sheet), `/orders`, `/orders/[id]`, `/pay-split`, `/refund/[orderId]`, `/return/[orderId]`, `/cases`, `/cases/new`, `/cases/[id]`; entry points in family Payments + invoice screen.
- [x] Console: `/orders` (+ stepped create, detail), `/refunds` (approval queue), `/returns`, `/disputes`, `/cases`, `/wallets` (+ adjust), `/discounts`, `/payment-plans` (+ Dunning), Settings → Invoicing & tax, Memberships & discounts.
- Follow-ups: Stripe SDK (SetupIntent sheet, Apple/Google Pay, Face ID re-auth, real autopay retries); business entities live in the console's `fixture-settings.ts` and are mirrored in `fixtures/commerce.ts` — move to one API store; ZATCA signing/clearance + CSID onboarding in the service; PDF receipts; product variants on the API (exchange sizes); `IssuerView.inheritedFrom` name; old Finance → "Refunds & credit memos" planned nav item duplicates Commerce → Refunds.

## Coach Studio — tactics board, formations, session planner (agent-studio) — 2026-09-28

Separate from the Agenda (what happens _inside_ a session). The only link: a plan / lineup attaches to a session, mirrored onto the event's optional `sessionPlanId` / `lineupId` (fields owned by scheduling; Studio writes them structurally).

- [x] Domain `packages/domain/src/studio/*` (zod added to `@academorix/domain`), 42 tests:
  - `schema.ts` — versioned board JSON (`schemaVersion: 1`, v0 → v1 migration), modes `field | sets | sequence`, layers, tokens (athlete-linked or generic, role, instructions), typed arrows `pass | run | dribble | shot` with `appearsAt`, zones, equipment, notes, keyframes; `parseBoardContent` / `safeParseBoardContent`.
  - `surfaces.ts` — metres + `viewBox` (half / third pitch = same markings, smaller window), markings rendered by `markingPath()` on both Konva and RN-SVG: football 11 (full / half / third), 9, 7, 5-a-side, futsal, basketball full / half, tennis, handball, volleyball, open field.
  - `config.ts` → `SportConfig.studio` (added to every registry entry in `sports.ts`): mode, surfaces, set pieces, equipment palette, max bench. Swimming = set builder, karate = technique sequences, handball / volleyball / futsal also offered under `generic` until they get registry entries.
  - `formations.ts` (4-3-3, 4-4-2, 3-5-2, 4-2-3-1, 4-1-4-1, 5-3-2, 3-4-3; 9 / 7 / 5-a-side; futsal; basketball 1-3-1 / 2-3 / 3-2 / 5-out / 4-out / horns; handball 6-0 / 5-1 / 3-2-1; volleyball rotations; tennis doubles) + `placeFormation`; `board-ops.ts` (`applyFormation` keeps real players, `placeAthlete`, `lineupBoard`, `myRole`, `StudioBoard` / `Lineup` entities).
  - `commands.ts` undo / redo command model (add / remove / translate / update / frame_positions / replace, exact inverses, drag coalescing + `seal`); `snap.ts` (grid, anchors, alignment guides, 15° angles, viewport fit / zoom-at-point, marquee); `playback.ts` (keyframe resolve, eased interpolation, arrow reveal, capture).
  - `lineup.ts` (slots / bench / captain / set pieces, `changeFormation`, `assignSlot`, `checkLineup`), `drills.ts` (library own → academy → template, filter, zod draft, fork), `session-plan.ts` (warm-up → drill → game → cool-down, totals / load, advice, `fitToSession`), `swim.ts` ("8×50 free on 1:00 EN2" parser, lanes, zone totals), `techniques.ts`.
  - Ids: `board` `brd_`, `drill` `drl_`, `sessionPlan` `spl_`, `lineup` `lnp_`.
- [x] API `packages/api/src/studio.ts` (`StudioApi` merged into `AcademorixClient`), fixture `fixtures/studio.ts`, hooks `react/studio.tsx` (keys under `"studio"`). Team-scoped reads (coach: own teams, console: all; cross-team = `not_found`), writes for the team's coaches + owner / admin, templates read-only (fork), own drills private, zod-validated documents, optimistic locking, idempotent writes, archive-not-delete, athletes / guardians see only shared items they're on (`myRoles`, `myRole`). Squad view with RSVP, availability (medical clearance placeholder until injuries land) and eligibility. Seed: 17 drills (templates + one academy), rondo diagram, U10 attacking board with a 2-step move, U10 plan attached to the next training, U10 lineup for the next match, swim threshold set with lanes (Zain). 13 tests.
- [x] Console (`apps/console/src/components/studio/*`, nav group "Coach Studio"; Development → Drills now points at the library): `/studio`, `/studio/boards/:id` (lazy — the only chunk with Konva), `/studio/plans/:id`, `/studio/lineups/:id`, `/studio/drills`.
  - Board editor (react-konva): pan / zoom / fit, grid + formation-slot + alignment snapping with guides, select / shift / marquee multi-select, drag, typed arrows (from / to tokens, Shift = 15°), rect / ellipse zones with resize handles, equipment palette, text, layers (show / lock / order / add), formation picker (+ mirror as opponents), roster sidebar (dnd-kit → stage coordinates) with RSVP / injury / eligibility on tokens, properties panel (athlete instructions), keyframe timeline with animated playback, PNG + PDF (print) export, keyboard shortcuts, undo / redo, share-with-athletes. Swim boards open the set builder, karate boards the sortable technique sequence.
  - Session plan builder (dnd-kit sortable blocks, drag drills in, totals / load / phase bar, advice, fit to session, Attach to session); lineup builder (drag squad ↔ slots ↔ bench, sortable bench, formation / pitch, captain, set-piece takers, checks, attach to a match, share); drill library (filters, detail with diagram, edit own, copy template, draw diagram, archive).
- [x] Mobile: coach Plans tab lists lineups / plans / boards; `app/studio/board/[id]` (react-native-svg, Reanimated playback, Gesture Handler drag with 0.5 m snap, undo, save), `app/studio/lineup/[id]` (match day: shape, starting, bench, set pieces, availability), `app/studio/plan/[id]`; athlete `app/my-role` + `[id]` (highlighted token, instructions, playback, swim lane) and a "My role" teaser on athlete home.
- Follow-ups: Skia renderer on mobile (native module — not installed now); offline board drafts on mobile; video export; Encore `studio` service; real injury status from safety's incidents / RTP instead of medical clearance; handball / volleyball / futsal as first-class registry sports; the scheduling session screens can read `sessionPlanId` / `lineupId` to deep-link into Studio; set-piece routines linked to boards in the lineup UI; AI drafting onto the board.

## i18n — `@academorix/i18n` (agent-i18n) — 2026-09-28 ✅ (package + shell adoption)

**Stable API (landing's `/ar` can consume it now):**

- `@academorix/i18n` (platform-neutral, safe in RSC / Node): `createI18n({ locales, catalogs, locale, region?, timeZone?, digits?, calendar?, overrides? })` → `{ locale, dir, formatLocale, t, format }`; `defineLocales`, `createTranslator` (ICU via `intl-messageformat`), `createFormatters` (`number`, `percent`, `money` (minor units, domain `formatMoney` rules), `date`, `time`, `dateTime`, `hijri`, `relative`, `list`), `resolveFormatLocale`, RTL helpers (`dirOf`, `isRtlLocale`, `physicalSide`, `logicalSide`, `forwardSide`, `flipX`, `mirrorKeys`, `isolate`), `tenantLabelOverrides`, `pseudoLocalize`.
- `@academorix/i18n/definitions`: `ACADEMORIX_LOCALES` (`en`, `ar`, QA `en-XA` / `ar-XB`), `ACADEMORIX_CATALOGS` (`locales/en.json` source, `locales/ar.json` reviewable Arabic), type `AcademorixMessageKey`.
- `@academorix/i18n/react`: `I18nProvider` (`syncDocument` sets `<html lang dir>`), `I18nOverrides`, `useI18n`, `useT`, `useFormat`, `<T k>`, `createI18nHooks<Key>()`.
- `@academorix/i18n/native`: the React bindings + `applyNativeDirection`, `needsDirectionReload`, `promptDirectionReload` (expo-updates reload when the build has it, dev reload, else close-and-reopen instructions).
- Check: `pnpm --filter @academorix/i18n check` (AR parity + ICU argument match + hard-coded strings in `check.config.json`'s shell files).
- Landing usage: `const i18n = createI18n({ locales: ACADEMORIX_LOCALES, catalogs: { en: landingEn, ar: landingAr }, locale: "ar" })` — landing keeps its own catalogs; add them as `locales/landing.*.json` or in the app, whichever it prefers.

## Forms + analytics — `@academorix/forms`, `@academorix/analytics` (agent-forms-analytics) — 2026-09-28 [x]

**Stable API for agent-landing (route handlers can import it now):**

- `@academorix/forms/schemas` (pure zod, safe in a route handler / RSC): `waitlistSchema`, `demoSchema`, `dpaSchema` (+ `*Input` / `*Request` types, `WAITLIST_EMPTY` / `DEMO_EMPTY` / `DPA_EMPTY`, `DEMO_ROLES`, `DEMO_SIZES`, `LANDING_COUNTRIES`) and `waitlistForm` / `demoForm` / `dpaForm` field definitions. Messages are the landing's current ones; outputs are trimmed. In a handler: `const r = demoSchema.safeParse(body); if (!r.success) return 400 with zodIssuesToFieldErrors(r.error.issues)` (from `@academorix/forms`) — the client maps that back with `form.serverErrors({ details })`.
- `@academorix/forms` core: `defineForm`, `FORM_ERROR`, `zodIssuesToFieldErrors`, `serverErrorToFieldErrors` (ApiError.details paths like `guardians.0.email`), `formResolver`, `applyServerErrors`, `errorAt`.
- `@academorix/forms/web`: `FieldControl` / `FormFields` (HeroUI v3), `useZodForm` (react-hook-form). `@academorix/forms/native`: `NativeFieldControl` / `NativeFormField` (HeroUI Native).

**Done:**

- [x] `packages/forms` (19 tests): `defineForm({ id, schema, fields | (ctx) => fields, steps })` → `validate`, `validateStep` (visible fields of one step), `stepOf(path)`, `parse`, `serverErrors(apiError)`; field kinds text, email, phone, textarea, number, money (minor units), date, datetime, select, multiselect, switch, file-ref, scope (app slot). **react-hook-form chosen over TanStack Form**: one `Controller` binding for DOM and RN, its error paths are zod's and `ApiError.details` (`guardians.0.email`) verbatim, uncontrolled inputs for long flows, and our own resolver keeps the zod mapping tested here. Apps get RHF through `@academorix/forms/web|native` (one copy).
- [x] Ported, behaviour unchanged: console **New branch** (`flows/m1.tsx` steps now take fields + per-step rules from `branchForm`; messages identical) and the console `Field` now renders through `@academorix/forms/web` (`FieldControl`, console scope picker via the `scope` slot); mobile **pickup person** sheet (`app/safety/pickup-person.tsx`) on `useZodForm(pickupPersonForm)` + `NativeFormField` (FilterChip + haptics via slots), still one form-level message from `validatePickupAuthorisation`.
- [x] `packages/analytics` (23 tests): `defineEvents` + `p` builders (throws on PII-looking prop names), `ACADEMORIX_EVENTS` (page/screen views, click, impression, form step started/completed/error, submitted/failed, consent_updated, rsvp_answered, invoice_paid, athlete_registered), `sanitizeProps` (allowlist; person ids `ath_ per_ usr_ …` redacted; emails / phones / dates scrubbed; paths normalised to `:id`), consent reducer + store (necessary / analytics / replay; replay needs analytics; policy version re-asks), `createAnalytics` (provider adapters gated on consent, replay gated on consent AND route; athlete personas never identified), adapters: `debugAdapter` (local), `posthogWebAdapter` (posthog-js lazy-loaded only after consent, autocapture off, masked replay), `posthogNativeAdapter` (seam; no-op without a client), `ga4Adapter` (Consent Mode v2, gtag loaded after consent). `<Trackable>` web (onPress/onClick + impression) and native, `<ConsentBanner>` (HeroUI v3), `useTrack`, `useTrackPage`, `useTrackScreen`, `useConsent`.
- [x] Wiring: console `lib/analytics.tsx` (`VITE_POSTHOG_KEY`, optional `VITE_POSTHOG_HOST`; debug when unset) in `AppRoot`, sidebar + ⌘K nav clicks, CreateFlow step start / complete / error + submit outcome; landing `lib/analytics.tsx` (`NEXT_PUBLIC_GA_ID`, `NEXT_PUBLIC_POSTHOG_KEY`) in `app/providers.tsx`, consent banner, page views, CTA clicks by delegation on `data-cta` (CtaLink sets it; optional `track` prop); mobile `lib/analytics.tsx` in the root layout: screen view per route (tabs included), `rsvp_answered` in `useRsvpAction` (optional `eventKind`), pay button `<Trackable>` + `invoice_paid`.
- Config touched: console `vite.config.ts` dedupe `@heroui/react` + `@internationalized/date`; landing `next.config.mjs` transpiles `@academorix/analytics` and aliases `@heroui/react` (the packages carry dev copies).
- Follow-ups: PostHog RN (`posthog-react-native` needs expo-application / expo-device / expo-file-system / expo-localization native modules — then pass the client, env `EXPO_PUBLIC_POSTHOG_KEY`) + a native consent sheet; port the remaining create flows / landing forms onto `defineForm` (agent-landing owns the landing ones); a native date picker for the `date` kind; Search Console verification + GA4 / PostHog projects (human); set the env values (human).

## Repo tooling + CI (agent-tooling) — 2026-09-28

- [x] oxlint: root `.oxlintrc.json` (typescript, react + hooks, import cycles, unicorn, vitest; `no-console` except warn/error; React Compiler rules at warn). `lint` script in every member → turbo task `lint`.
- [x] oxfmt: root `.oxfmtrc.json` matching the existing style (double quotes, semicolons, width 100, trailing commas, no package.json sorting). `format` / `format:check` scripts + turbo tasks (`format` uncached). **Repo-wide `pnpm format` not run** — the lead runs it once the parallel agents finish.
- [x] lefthook: pre-commit = `oxfmt --check` + `oxlint` on staged files (check-only, never re-stages); pre-push = typecheck + test `--affected`. Root `prepare` installs it. Bypass: `LEFTHOOK=0`.
- [x] Changesets: `.changeset/config.json` — all members private, versioned only (`privatePackages.version: true`, no tags, nothing published).
- [x] Scripts: `verify` = format:check + lint + typecheck + test + build; `verify:fast` = typecheck + test; `verify:affected`; `boundaries` (turbo tags: `app` / `lib`, lib never depends on app).
- [x] CI (GitHub Actions): `verify.yml` (affected + pnpm/turbo cache + audit + expo-doctor + bundle budget + changeset status), `preview.yml` (OpenNext + console Worker preview versions, EAS Update `preview`), `release.yml` (changesets PR → landing/console/Studio deploy → EAS Build production behind `mobile-production` approval → EAS Submit). Secrets by name, from Infisical `/ci` via OIDC. `ci/README.md` = GitLab port guide.
- [x] `apps/web`: `@opennextjs/cloudflare` + `wrangler.jsonc` + `open-next.config.ts` (`build:cf`, `preview:cf`); `apps/mobile/eas.json` profiles + channels; `apps/console` `preview:cf`.
- [x] Console bundle budget `ci/scripts/console-bundle-budget.mjs`: measured gzip 1372.6 KiB total, 400.7 KiB largest (`ui-kit`); budget +10%.
- [ ] Open: 34 lint errors (14 `import/no-cycle` in `packages/api/src/react`), 304 files unformatted, `pnpm audit` high/critical (tar via uniwind-pro, adm-zip via sanity CLI), expo-doctor duplicate `react`, 4 `turbo boundaries` relative-path escapes (studio seed → web, mobile script → brand).

## Identity — `@academorix/identity` (agent-identity, 2026-09-28)

Better Auth for **authentication only**. Tenancy, IAM and audit stay ours, and the organization plugin is not used (STATUS §2).

- [x] **Core** (`packages/identity/src/core`, root entry):
  - session types (`IdentitySession`: sessionId, userId, personId, method, activeTenantId, expiresAt, token);
  - `LookupResult` / `WorkspaceHint`;
  - the `IdentityClient` contract: `lookup`, `signInPassword|Passkey|Social`, `requestMagicLink` / `verifyMagicLink`, `verify2FA`, `signOut`, `session`, `switchTenant` (server-validated), `listSessions` / `revokeSession` / `revokeOtherSessions`, passkey register/list/remove, `enrollTwoFactor` / `disableTwoFactor`;
  - `IdentityError` codes;
  - `TokenStore`.
- [x] **Policy:**
  - `routeLookup` (not_found / app_only / method / workspace picker, with the host hint);
  - `selectMethods` (server order, drops passkey without device support, last-used first);
  - `validateTenantSwitch` (→ `not_a_member`);
  - `isConsoleOnly` / `refuseOnMobile` / `refuseOnConsole`.
- [x] **BiometricGate** interface (unlock + payment re-auth) and `noopBiometricGate()`.
- [x] **`/better-auth`:**
  - `createBetterAuthIdentityClient({ baseURL, apiBaseURL?, fetch?, bearer? })` over `better-auth/client` 1.7 with the `passkeyClient` (`@better-auth/passkey`), `twoFactorClient`, `magicLinkClient` and `jwtClient` plugins;
  - `fromBetterAuthClient` for tests;
  - `lookup` and `switch-tenant` call **our** identity service (`POST /identity/lookup`, `POST /identity/switch-tenant` + Idempotency-Key).
- [x] **`/web`:** `createWebIdentityClient` (cookie session) and `localStorageTokenStore` (fixture).
- [x] **`/native`:** `secureTokenStore(SecureStore, key)`, pluggable and free of native imports. **`/native/live`:** `createNativeIdentityClient` (bearer). It is a separate subpath so fixture builds don't bundle better-auth into Metro.
- [x] **`/server`:** `defineAuthServerConfig()` + `ACADEMORIX_AUTH_SERVER` sketch, plus `src/server/README.md`. It lists the plugins and the secrets **by name**: `BetterAuthSecret`, `GoogleClientSecret`, `AppleClientSecret`, `MicrosoftClientSecret`. No server is built.
- [x] **`/fixtures`:**
  - `createFixtureIdentityClient({ api }, { surface, tokenStore, outbox })` over the demo world. Any password works, a passkey needs the email, and magic links land in `createMagicLinkOutbox()`. Demo 2FA uses code `123456` plus single-use backup codes, and `switchTenant` goes through the fixture's membership check. `signInDemo(email)` covers the mobile demo list.
  - The workspace directory (Elite + picker-only Coastal, reem → Coastal admin) moved here from the console.
- [x] **Console:**
  - `lib/identity.ts`;
  - `console-session.tsx` restores, signs in and signs out through identity, with `signIn({ email, method, password? })` and `refuseOnConsole`;
  - `routes/sign-in.tsx` uses `lookup` → `routeLookup` → method, and "Email me a link" now requests a link and opens it from the outbox;
  - `workspace-directory.ts` wraps `identity.lookup` plus the local "last active";
  - the Refine `authProvider.login` takes `{ email, password }`.
  - Behaviour is unchanged: clicked through as owner (picker → magic link → dashboard), front desk (password) and parent (the "uses the mobile app" note).
- [x] **Mobile:**
  - `lib/identity.ts` (same SecureStore key `academorix.session`, so existing sessions survive);
  - `lib/session.tsx` via identity + `isConsoleOnly` / `refuseOnMobile`;
  - `app/sign-in.tsx` maps `invalid_credentials` / `console_only`;
  - `biometricGate` (no-op).
- [x] **Tests (29):** policy 12, fixture adapter 14, Better Auth adapter mapping 3.
- **Follow-ups:**
  - `expo-local-authentication` (native module, dev-build rebuild), then a real `BiometricGate` for unlock + payment re-auth;
  - the backend identity service: Better Auth server, `/identity/lookup`, `/identity/switch-tenant`, the `authHandler`;
  - switch to the live adapters. The console session's `status` treats a null token as signed out, so it needs a session flag for cookie mode;
  - 2FA challenge UI on the console and mobile;
  - social buttons + the native OAuth session;
  - passkey / session / 2FA management screens in settings.

**Delivered:**

- [x] Package `packages/i18n` (28 tests: formatting incl. Hijri / relative / digits / money, RTL helpers, Arabic plurals, overrides, pseudo-locales, catalog parity, the hard-coded-string scanner). Deps `intl-messageformat` 12.1.2 + `@formatjs/icu-messageformat-parser` 3.5.20 (pinned, no catalog in this repo).
- [x] Catalogs: `locales/en.json` (284 keys: common, `scope.<level>.one|other`, `nav.group.*`, `nav.item.*`, `settings.item.*` (+ descriptions), `console.shell.*`, `console.palette.*`, `console.settings.*`, `mobile.tab.*`, `mobile.header.*`, `mobile.settings.*`) and `locales/ar.json` — **Arabic needs a native-speaker review** before launch.
- [x] Console: `lib/i18n.tsx` (`ConsoleI18n` in `app/providers.tsx`, React Aria locale, `TenantLabels`, typed `useT`, `useLabel`), `index.html` pre-paint `lang`/`dir`; `shell.tsx` (nav, search, academy card, header, ⌘K palette, user menu with a Language section + an Arabic-Indic digits toggle, nav sheet from the start edge) and `settings/settings-shell.tsx` translated. `nav.ts` / `settings/registry.ts` untouched: labels translate by id with the English label as fallback.
- [x] Mobile: `lib/i18n.tsx` (`AppI18n`, `applyStoredDirection()` before first render, restart prompt on an LTR↔RTL switch, `TenantLabels`, `useTabTitle`), tab labels (3 personas), tab page titles (13 nested layouts), all root stack headers, `ProfileButton`, Settings (language rows incl. Arabic, digits segment).
- Western digits are the default everywhere; Arabic-Indic is a per-person setting — **pending the owner's confirmation**.

**Follow-ups:**

- Migrate screens beyond the shell (add each file to `check.config.json` once adopted); wire `pnpm --filter @academorix/i18n check` into `verify` / CI once the shell files are stable (not wired now to avoid breaking concurrent agents).
- `expo-updates` isn't installed, so on device the restart prompt falls back to the dev reload (development) or close-and-reopen instructions. `promptDirectionReload` picks up `ExpoUpdates.reload` automatically once the module is in a build.
- Hermes: formatting degrades gracefully when `Intl.RelativeTimeFormat` / `ListFormat` / `PluralRules` are missing (absolute date, comma join, `{arg}` substitution). Check Arabic plurals on device.
- A Hijri date toggle in Settings (`calendar: "islamic-umalqura"` is supported by the provider); an Arabic font pairing; console `ScopeSwitcher` / tenancy's "All …" label still come from `@academorix/tenancy` in English (move to `scope.all`).
- The domain's scope `ScopeLabelOverride` has no per-language renames yet; `tenantLabelOverrides` accepts `localized` when it does.

## Landing: Arabic, forms, page builder (agent-landing) — 2026-09-28

- [x] **`/ar` for every page.** Two literal route trees with their own root layout (`app/(en)` unprefixed, `app/ar`), so `<html lang dir>` is static and no middleware sits in front of the pages (safe for OpenNext/Workers). Route files are two-liners over locale-aware factories (`components/marketing/page-route.tsx`, `routes/sport-route.tsx`, `routes/solutions-index.tsx`). `components/site/root-shell.tsx` renders html/body/providers/header/footer per locale; brand Arabic fonts via next/font (Tajawal text, Changa display, IBM Plex Sans Arabic endorse) mapped in `globals.css` under `:root:lang(ar)` (no italics/uppercase on Arabic display). Language switch in header + footer (`language-switch.tsx`, full reload by design). `lib/i18n/locale.ts` (routing facts only; catalogs stay in `@academorix/i18n`).
- [x] **Content per locale** (`lib/marketing/content/index.ts`): Sanity AR document → else the local AR stub (`content/ar.ts`) while the dataset has no AR docs of the type → else the EN document marked `translationPending`; every internal `href` is rewritten to `/ar/...`. New `translationPending` field on page-builder documents (TS + Studio) drives the "translation pending" notice. Navigation/siteSettings fall back the same way. Fixed-route `page` docs missing from the dataset fall back to local by slug (so `/features` + `/demo` render before their import).
- [x] **SEO:** canonical + `hreflang` (en, ar, x-default) on every document route, OG locale/alternateLocale, sitemap lists both locales with `xhtml:link` alternates.
- [x] **Seed:** `pnpm --filter @academorix/studio seed` now also writes `seed/landing-ar.ndjson` (10 docs: AR home/pricing/safety/ai with Arabic headings, their `translation.metadata` links, `navigation-ar`, `siteSettings-ar`). Not imported. 🔒 Human: `cd apps/studio && npx sanity dataset import seed/landing.ndjson production --missing` (adds `page-features`, `page-demo`), then `npx sanity dataset import seed/landing-ar.ndjson production --missing`.
- [x] **Forms:** `POST /api/forms/{demo,waitlist,dpa}` (`lib/forms/handler.ts`): JSON only, 16 KB cap, in-memory rate limit (5 / 10 min per hashed client IP per form), honeypot (`website`, silent 200), zod via `@academorix/forms/schemas` (+ `zodIssuesToFieldErrors`), email via `@academorix/emails` (`announcement` template) + Resend HTTP API with an idempotency key. Secret **`ResendApiKey`** (name only, human-set Worker secret); unset ⇒ dev logs a redacted line and returns success, production returns 503. Public config `LEADS_TO` / `LEADS_FROM`. Logs carry form kind + random ref + outcome only. Client forms post, show pending/server errors, lost the "preview only" notes.
- [x] **Page builder:** `/features` and `/demo` are `page` documents (`content/docs/product.ts`); new section types `anchorNav` and `demoBooking` (TS model, renderers, Studio schemas, insert menu). Deleted `audiences.tsx`, `testimonials.tsx`, and the now-unused `features.ts`, `feature-card.tsx`, `final-cta.tsx`, `section.tsx`, `nav.ts`.
- [ ] Follow-ups: a dedicated `lead-received` template in `@academorix/emails` (the `announcement` template stands in); shared rate limit (Workers rate-limit binding/KV) before launch; Arabic OG images (Satori needs an Arabic font); Arabic body copy + form labels; Resend send path is untested without a key.
- **Sanity v4 → v6 evaluation (not upgraded).** Latest: `sanity` 6.16, `next-sanity` 13.3, `@sanity/document-internationalization` 6.2. They must move together: next-sanity 13 peers `sanity ^5.29 || ^6`, `next ^16`, `react ^19.2.3`; doc-i18n 6 peers `sanity ^5 || ^6` **and adds `sanity-plugin-internationalized-array` ^5.3**. Breaking changes: v5 — React ≥ 19.2.2 (we have 19.3 ✓), TypeGen names `PAGE_QUERY` → `PAGE_QUERY_RESULT` (our 4 query types + imports in `content/index.ts`, `normalize.ts` change), type hoisting changes generated shapes; v6 — Node ≥ 22.12 (repo engines say `>=22` → raise), React strict mode on in `sanity dev`, `auth.providers` array replaces defaults (we don't set it), search default `groq2024`, Vite 8/Rolldown (no custom vite config ✓); next-sanity 12→13 — `<SanityLive>` `revalidateSyncTags` → `action`, removed props/hooks, `tag` → `requestTag` (we use none of Live; `VisualEditing`, `defineQuery`, `createClient`, `stegaClean` unchanged). **Effort: ~0.5–1 day** — bump 4 Studio deps + next-sanity, add the internationalized-array plugin, regenerate types and rename imports, re-run seed/typegen round-trip, smoke-test Presentation + draft mode. Recommendation: do it as one change before `sanity deploy` (so the deployed Studio starts on the auto-update channel of v6).

## IAM: `@academorix/iam` (agent-iam) — 2026-09-28

- [x] **Package `packages/iam`** (68 tests). Factory in `src/core`: `definePermissions` (dotted keys, `restricted` never reached by `*` / `prefix.*`), `defineRole` / `defineRoles` (entries with `when` conditions, `except`), `defineConditions`, grants on scope paths (role _or_ single permission, grant-level conditions, `startsAt` / `expiresAt`), `createIam` → `resolvePermissions(grants, scopePath)` (a grant covers descendants via domain `isWithin`), Zanzibar-shaped `check(subject, relation, object)` with objects `{ type, id, scopePath, ownerIds? }`, `explain` (per-grant verdicts: allowed / expired / scheduled / out-of-scope / no-permission / condition-failed), `rolesWith`, `roleCan`, `validateGrant`.
- [x] **Academorix definitions** (`src/academorix/*`): 60+ permissions across console, structure, settings, users & access, athletes/guardians/documents/transfers, teams & scheduling, communication, safety, safeguarding (DSL-only, restricted), medical card (restricted), commerce (same keys as `COMMERCE_PERMISSIONS`), coach studio, player cards, wearables, `site.content.edit`. Roles: owner, admin (all but billing/ownership), branch_manager, front_desk, finance, head_coach, coach, dsl, guardian, athlete, medical, viewer. Conditions: `own-teams`, `own-children`, `self`, `own-records`. Domain `parent_guardian` ↔ iam `guardian` via `fromDomainRole`.
- [x] **Adapters:** `@academorix/iam/refine` (`createIamAccessControl`, structurally typed — no Refine dep) + `createConsoleAccessControl` preset; `@academorix/iam/react` (`IamProvider`, `useCan`, `useCanFn`, `useExplain`, `<Can>` — no DOM, web + native); `tenancyPermissionCheck` for `@academorix/tenancy`'s `useCan`.
- [x] **Migration:**
  - console `refine/access-control.ts` is now a thin wrapper over iam (`CONSOLE_RESOURCE_POLICIES`); **parity test** (`console-resources.test.ts`) enumerates every legacy resource × 15 actions × signed-out + 5 console roles against a frozen copy of the old matrix — same `can`, same reason;
  - console `lib/tenancy.tsx` `consoleCan` → iam (was a role table; its unused `athletes.create` row wrongly included branch_manager — iam follows the API's ATHLETE_WRITE_ROLES);
  - console commerce `useCommerceCan` → `roleCan`;
  - mobile `lib/tenancy.tsx` gives `TenantProvider` an iam check over `Me.grants` (mobile had no `useCan` call sites; it was deny-all);
  - `@academorix/api` role constants (`CONSOLE_ROLES`, `STRUCTURE_ADMIN_ROLES`, `ATHLETE_*`, `TRANSFER_*`, `AGE_OVERRIDE_ROLES`, `SCHEDULE_ADMIN_ROLES`, `ANNOUNCE_ROLES`, `SAFETY_ADMIN_ROLES`) are now derived from iam (`consoleRolesWith`), so every fixture check using them goes through iam; direct swaps in fixtures: commerce `commerceCan` → `roleCan`, wearables `EPTS_ADMIN_ROLES` → `wearables.epts.fetch`, tenancy `STRUCTURE_ROLES` → `structure.edit`, studio `isAdmin` → `studio.academy.edit`.
- [x] **Console Settings → Users & access** (`settings/users-access-page.tsx`, `access-store.ts`): staff with grant chips (role @ scope name, conditions, expiry / not-started word), Add / Edit / Revoke grant drawer (role, scope picker, conditions, end date, note; validated by `validateGrant`), "Explain access" drawer (permission × scope → yes/no, iam's summary with scope names, every grant's verdict, effective permissions at the scope). Fixture-backed, in-memory; gated by the new `users-access` resource (owners + admins). Checked in the browser as owner.
- **Left alone (not a straight swap), for the backend `iam` service:** safeguarding case access (`canReadCase`, DSL rota `DSL_USER_IDS`, "people they add"); medical-card on-duty window (30 min before → after); studio `canReadTeam` / `canEditTeam` / board & drill ownership; wearables `canSee` / `coaches()` relationships; athletes `viewerKind` (staff / guardian / self), payer-only billing (D5), coach-only attendance and RSVP rules; notifications audience resolution; `consoleSession` gate in `fixtures/client.ts` (uses `CONSOLE_ROLES`, now iam-derived). These need relationship data the fixture computes inline; the target is `check()` with `own-teams` / `own-children` / `self` objects once the server resolves subjects.
- **Follow-ups:** grants API in `@academorix/api` (`iam.listGrants/grant/revoke`) to replace `access-store.ts`; audit events on grant changes (`@academorix/audit`); the console still checks list-level "anywhere" by default — pass the active scope (`getScopePath`) once branch-scoped console roles exist; `COMMERCE_PERMISSIONS` in domain could be removed once nothing reads it (iam test pins parity meanwhile).

## Audit — `@academorix/audit`, fixture wiring, audit log viewer, History tabs (agent-audit, 2026-09-28)

- [x] **Package** `packages/audit` (`@academorix/audit`, pure TS, depends on `@academorix/domain` only), 23 tests:
  - `actions.ts`: `defineAuditActions()` + the `AUDIT_ACTIONS` catalog (`<noun>.<verb>`, with module, target type, verb and retention class). `AuditAction` is its key union.
  - `event.ts`: `AuditEvent` (id `aud_…`, seq, tenantId, scopePath, actor `{ userId, personId, name, role, onBehalfOf }`, action, target `{ type, id, label, athleteId?, eventId?, parent? }`, changes, reason, requestId, idempotencyKey, ipHash / uaHash, occurredAt, retention, retainUntil, contentDigest, prevHash, hash).
  - `classification.ts` + `redaction.ts`:
    - field classes are `public` / `internal` / `pii` / `special`;
    - target floors: medical card, safeguarding, documents and incidents are special; pickup people are PII;
    - field rules: phone / email / DOB / address are PII; allergies / medical / document numbers are special;
    - `redactEvent(e, grant)` masks values (never field names) and masks the reason on special records;
    - grants come from `audit.reveal_pii` / `audit.reveal_special` (read is `audit.view`, matching `@academorix/iam`);
    - classes are re-checked at read time.
  - `diff.ts`: `diffRecords()` flattens to dotted paths, compares arrays whole, ignores `version` / `updatedAt`, and classifies each change.
  - `chain.ts`: `hash = sha256(prevHash ‖ canonical(header + contentDigest))`, with a pure-JS sync SHA-256 (`sha256.ts`). `verifyChain()` names the first break (`sequence_gap` / `prev_hash_mismatch` / `hash_mismatch` / `content_mismatch`). It takes an `anchor` for purged chains and `isRedacted`, so a redacted copy verifies link by link.
  - Also in the package:
    - `query.ts`: an allow-listed filter (actor, action, module, target / parent, athlete, from / to, scope subtree, q) plus an opaque cursor, newest first;
    - `retention.ts`: `standard` 3y, `financial` 10y, `safeguarding` 25y, `security` 1y, `access` 3y;
    - `store.ts`: `createAuditLog()`;
    - `hashClientHint(value, salt)`: the backend salt is `secret("AuditHashPepper")`, and a human sets its value.
  - `access-log.ts`: `projectAccessLog()` / `guardianAccessLog()` turn `record.viewed` / `record.exported` events into safety's existing `AccessLogEntry`. It reuses the domain type and `guardianAccessView`, and no second log shape.
- [x] **API**
  - The contract is in `src/audit.ts` (`AuditApi`, merged into `AcademorixClient`):
    - `auditLog(filter)` returns a redacted page plus the chain status, `canReveal`, and the actor / scope filter options;
    - `recordHistory(targetType, id)`: an athlete's history includes everything with `target.athleteId`, and an order's or invoice's includes refunds via `parent`;
    - `revealAuditEvent({ eventId, reason })` needs a reason and records its own `record.viewed`;
    - `verifyAuditChain()`.
  - The fixture module is `fixtures/audit.ts`:
    - `recordAudit()` takes the actor from the session, derives scope from the child's team, and hashes hints;
    - it seeds 6 events;
    - readers are owner / admin, and history readers also include branch_manager;
    - owner holds the demo reveal grant.
  - The helper is passed as an optional `recordAudit` dep into the athletes, commerce, safety and settings modules. It is called in these writes:
    - athletes: create, update, status, guardian upsert / remove, consents, document verify, transfer complete;
    - billing: `payInvoice`, order create, refund issue / decide, wallet adjust, discount save, billing settings;
    - structure: season create / status, branch upsert, sport toggle / terminology;
    - safety: medical card, pickup person, concern raised, safeguarding update, the ratio / pickup / autonomy policies, plus every `recordAccess` read as `record.viewed`;
    - settings: `saveScopeSettings`, `updateBusinessEntity`.
  - Hooks are in `react/audit.tsx`: `useAuditLog`, `useAuditLogPages` (infinite), `useRecordHistory`, `useRevealAuditEvent` and `useVerifyAuditChain`. `useWrite` now also invalidates `["audit"]`.
  - Tests: 8, in `fixtures/audit.test.ts`.
- [x] **Console** (`components/dashboard/audit/`):
  - `/settings/audit` → `AuditLogSettingsPage`:
    - a DataGrid via `ResourceTable`, with filters for who / area / action / record / date range / scope;
    - "Load older" follows the cursor;
    - a chain-verified badge plus Verify;
    - a row opens `AuditEventDrawer`, which shows the facts, a before → after diff with masked values, reveal with a reason (only where `canReveal` covers the class), and the trail (request, idempotency key, hashed IP / device, hash links).
  - `<HistoryTab targetType id limit? />` is plugged into:
    - the athlete profile's History tab (it replaces the placeholder);
    - the order drawer;
    - the invoice detail (Finance);
    - the season page;
    - the branch drawer (`routes/structure.tsx`).
  - Checked live on the dev server as owner: 6 seeded events and "Chain verified · 6".
- **Follow-ups:**
  - `@academorix/iam` should add `audit.reveal_pii` / `audit.reveal_special` to its catalog. They're not added, because that's agent-iam's file. The fixture binds both to owner for the demo, but the backend must make `reveal_special` a restricted grant: the safeguarding DSL only, never implied by owner.
  - Build the Encore `audit` service:
    - an append-only table with RLS `FORCE` and an INSERT-only grant;
    - a chain head anchored outside the table;
    - fed by a versioned event from every write.
  - Remaining work:
    - wire safety's family access log to `guardianAccessLog()` once the service exists (both logs are written today);
    - audit grant changes (iam's `access-store.ts`);
    - audit the scheduling / studio / wearables writes;
    - add a mobile "History" surface if wanted.
  - `react/audit.tsx` has the same `import(no-cycle)` lint finding as the other `react/*.tsx` hook files, which import `useApi` from `./index`.

## Console integration fixes (agent-console-fixes, 2026-09-28) ✅

1. **One business-entity store, behind the API.** `packages/api/src/settings.ts` (`SettingsApi`: `account`, `renameAccount`, `businessEntities`, `create/updateBusinessEntity`, `setBusinessEntityStatus`, `accountAcademies`, `scopeSettings`, `saveScopeSettings`) + `fixtures/settings.ts`. Same entity ids (`ent_elite_llc`, `ent_aquatics_ksa`, `ent_haddad`); the account is tenancy's `acc_elite_group`, academies are the account's tenants. Commerce gets the **same array by reference** (`CommerceModuleContext.entities`) — its mirrored `SEED_ENTITIES` is gone, so an entity edit reaches invoicing at once. Owner/admin only (reads too); scope settings namespaced by tenant. Console `lib/fixture-settings.ts` deleted; the Refine `account` / `business-entities` / `academies` / `scope-settings` handlers call the client. Tests: `fixtures/settings.test.ts`.
2. **Nav / dead code.** Finance → "Refunds & credit memos" removed (Commerce → Refunds stays). Dead stubs removed from `flows/stubs.ts` (and so from `CREATE_FLOWS`): register athlete, transfer, document, guardian (M2), training schedule, match, one-off session (live `/schedule/new`), refund (live commerce flow), announcement (M10). The shadowed `settings/specs.tsx` safeguarding spec is gone (`/settings/safeguarding` renders safety's page).
3. **Ratio guard.** `safetyRatioGuard({ rules, ageGroupOf, athletesOf })` in `domain/safety/ratio.ts` adapts safety's `RatioRule`s (`checkRatio`: youngest athlete's rule, `minStaff`) to scheduling's `RatioGuard`; no coach blocks, below ratio warns. The fixture wires it with late-bound `safety.ratioRules()` (a settings save applies to the next preview); `ratioGuard` is now required in `schedulingModule` — `simpleRatioGuard` is a test double only. Tests: `domain/src/safety/ratio-guard.test.ts`, a new case in `fixtures/scheduling.test.ts`.
4. **Agenda "now" line** — `AcademyNowLine` (schedule/agenda-board.tsx) replaces Pro's `CurrentTimeIndicator` (browser clock) with `now(board.timeZone)`, on Pro's own classes; hidden outside the grid hours, bright segment on the academy's today.
5. **ScopePicker in create flows** — new `scope` `FormField` kind (`{ kind: "scope", allow?, multiple? }`) rendered by `ScopeField` (single → `ScopePicker`, auto-selects a lone option; multiple → indented checkbox tree) and shown in review by `ScopeNames`. Used by: season + branch (organization), team stub (branch), staff stub (branches), new session + register athlete (branch narrows the team list), announcement audience ("Where"), order (branch).
6. **Archive API** — `packages/api/src/archive.ts` (`archiveRecords({ resource, ids, reason? })`, `ARCHIVABLE_RESOURCES`, `ARCHIVE_REASON_REQUIRED` = athletes). Fixture: athletes → bulk status archive (reason required); seasons → `updateSeasonStatus`; business entities → the settings store; teams (refused while athletes are enrolled) and branches (refused while active teams remain; archived branches drop out of `adminStructure`). Refine `deleteOne` / `deleteMany` → archive (`meta.reason`, `meta.idempotencyKey`; partial results return `failed`). Tests: `fixtures/archive.test.ts`. **Open for agent-iam:** `access-control.ts` has no `delete` rule per resource yet.
7. **Chunks** (`vite.config.ts`) — matched on the package path after the last `node_modules/` (pnpm dir names carry peers and matched everything). Before: `ui-kit` 1,385 KB (409 KB gz). After: `ui-kit` 135 KB (37 KB gz), `aria` 727 KB (209 KB gz), `aria-components` 140 KB (38 KB gz), `intl` 39 KB (13 KB gz); HeroUI Pro by group (`pro-agenda` 171 KB loads with Schedule only; charts/chat/editor/data-grid/kanban/map/emoji groups declared). Entry `index` grew 352 → 488 KB (shell-level Pro: sheet, sidebar, command). No chunk cycles.
8. **QA** — pages at 375px: no horizontal overflow on 10 key pages. Settings → Organization reads entities/academies from the API store. Overlay flows (DSL case drawer, EPTS, announcement, register, transfer, bulk bar, commerce forms) and the hessa@ pass are **not yet clicked through**: the shared Browser pane was hidden (overlays wait on animation frames) and the Chrome extension was offline; hessa@'s permissions are covered by API tests instead.

## Sanity v6 upgrade (agent-sanity-v6) — 2026-09-28

Follows the evaluation in "Landing: Arabic, forms, page builder". One change; nothing deployed, no dataset writes.

- [x] **Versions** — Studio: `sanity` / `@sanity/vision` / `@sanity/schema` 4.22.1 → 6.16.0; `@sanity/document-internationalization` 4.1.1 → 6.2.38; new `sanity-plugin-internationalized-array` 5.3.1 and `@sanity/language-filter` 5.0.18 (its required peer — pnpm auto-installed a v4-only 4.1.0 otherwise); `@sanity/icons` 5.2.2 (unchanged); `jiti` 2.7.0 (dev, seed runner). Landing: `next-sanity` 11.6.13 → 13.3.4; `@sanity/image-url` 2.1.1 (already current).
- [x] **Node engines** — root `package.json` `>=22` → `>=22.12` (only place it is set). Local: Node 24.21.0, pnpm 10.12.4.
- [x] **TypeGen** — regenerated via the offline `scripts/extract-schema.ts` path: `*_QUERYResult` → `*_QUERY_RESULT` (4 types, imports renamed in `lib/sanity/normalize.ts` and `lib/marketing/content/index.ts`); hoisting adds named types for inline shapes. `schema.json` unchanged. `extract-schema.ts` / `seed.ts` use `import.meta.dirname` (v6 `sanity exec` runs scripts as ESM).
- [x] **Landing** — `useDraftModeEnvironment` is gone in next-sanity 13: the "Exit preview" pill now uses `useVisualEditingEnvironment()` and shows only in `"standalone"`. `createClient`, `defineEnableDraftMode`, `parseBody`, `VisualEditing`, `stegaClean` unchanged.
- [x] **Studio config** — `sanity.config.ts`, structure and Presentation `resolve` needed no change. No custom React components, so strict mode in `sanity dev` has nothing to double-run.
- [x] **Seed** — `translation.metadata` items now carry `language` (internationalized-array v5 shape); `pnpm seed` runs under `jiti` because v6 `sanity exec` (Vite SSR runner) rejects `rrule`'s CJS named exports.
- [x] **Verify** — studio typecheck + build ✓; web typecheck ✓, `next build` ✓ with Sanity reachable and with `SANITY_DISABLED=1` (118 pages each); `sanity dev` on :3333 boots to the login screen (then stopped); landing dev :3100 `/`, `/ar`, `/pricing` 200. `verify:fast`: all Sanity/landing tasks green; red only in `@academorix/backend` (Encore runtime lib / encore.dev types) and the new untracked `packages/db` (no inputs) — other agents' work in progress.
- [ ] 🔒 **Human: migrate translation links** — the 4 `translation.metadata` docs in `production` still key languages by `_key`; until migrated, the Studio's Translations menu does not see the EN↔AR links (the site is unaffected). `cd apps/studio && npx sanity dataset export production && npx sanity migration run translation-metadata-language-field --no-dry-run` (dry run shows 8 patches on 4 docs).
- [ ] After the first `sanity deploy`: add `deployment.appId` to `sanity.cli.ts` for channel/version pinning.

## M9 Front desk — reception, visitors & day passes, approvals (agent-front-desk, 2026-09-28) ✅ on fixtures

Nav **Front desk → Reception · Visitors & day passes · Approvals** is live. Demo: `hessa@` (front desk) or `reem@` (owner); mobile: `omar@` / `lina@` (head coaches) → coach Today → "Front desk".

- **Domain** `packages/domain/src/front-desk/` (16 tests): `visitors.ts` (minimal-PII `VisitorEntry`, `validateVisitorDraft` rejects phone/ID numbers in names, `nextBadge`, `checkVisitorCheckOut`, 30-day `visitorRetainUntil` / `redactVisitor`, `visitorFlags`: `unescorted_with_minors` + `overstay`), `day-passes.ts` (`dayPassRemaining`, `checkDayPassSale` capacity/past-date/quantity, `checkDayPassUse`), `reception.ts` (`DESK_STAGES` = arrived / checked_in, `arrivalState` from safety's `SessionStage`, `countArrivals`, `sessionPhase`, `walkInLookup` — name prefix, other terms, or the last 4+ phone digits), `approvals.ts` (the `Approval` read model, `APPROVAL_KINDS` with owning module + SLA, `approvalId`/`parseApprovalId`, `sortApprovals`, `countApprovals`, `checkApprovalDecision`).
- **API** `packages/api/src/front-desk.ts` (`FrontDeskApi`, part of `AcademorixClient`), fixture `fixtures/front-desk.ts` (15 tests), hooks `react/front-desk.tsx` (`useReceptionBoard`, `useWalkInLookup`, `useVisitorLog`, `useDayPassVenues`, `useDayPasses`, `useApprovals`, `useDeskCheckIn`, `useDeskVerifyPickup`, `useCheckInVisitor`, `useCheckOutVisitor`, `useAssignVisitorEscort`, `useSellDayPass`, `useRedeemDayPass`, `useDecideApprovals`).
  - **Owns nothing of other modules.** Check-in and pickup call safety's `sessionSafety` / `advanceSession` / `verifyPickup` (late-bound client) so the family tracker, notifications and pickup rules are the gate's; a day pass is commerce `createOrder` (invoice, VAT, ledger, audit); the inbox reads `adminRefunds`, `adminTransfers`, documents, and decides through `decideRefunds`, `decideTransfer`, `verifyDocument`, `enrollAthlete({ ageOverride })`.
  - Safety change (additive): `coachEventOr404` also admits console roles holding `reception.checkin`; a non-coach can only record Arrived / Checked in (`permission_denied` for running / ended).
  - Walk-ins without a family account are sold on a desk POS payer `usr_walkin` ("Walk-in customer"), created on first use (commerce needs a payer).
  - **Interim requests** (no request API in their module yet): playing-up overrides (M2 has the override, not the request), discount requests (M7), staff leave (M8). Held in the front-desk fixture with the same `Approval` row shape; move them when those modules ship. Document "decline" = returned to the family (M2 has no reject), audited as `approval_request.decided`.
- **iam**: `reception.use`, `reception.checkin`, `visitors.manage`, `approvals.view` (Front desk group), `leave.approve` (Staff). Bundles: branch manager all five; front desk the first four; finance `approvals.view`; head coach `reception.checkin` (unconditional within the team-scoped grant, so `useCan` works on mobile). Console policy `visitors` → create/edit = `visitors.manage` (parity oracle updated with the decision). Deciding stays with each module's permission (`invoices.refund`, `transfers.approve`, `documents.manage`, `athletes.override_age`, `discounts.manage`, `leave.approve`). `front-desk.test.ts` pins it.
- **Audit**: targets `visitor` (classified PII), `day_pass`, `approval_request`; module `front_desk`; actions `visitor.checked_in|checked_out|escorted|redacted`, `day_pass.sold|redeemed`, `approval_request.decided`. Visitor events carry the badge / purpose / area — never the name.
- **Console** `components/dashboard/front-desk/`: `reception-view.tsx` (PageShell `list`: stat tiles, sessions grouped Arriving now / In session / Later / Finished with per-athlete Arrived · Check in · Pickup, "Check in N arrived", walk-in lookup in the toolbar search with Take payment → `/orders/new?payer=`, Register lead / Book trial → `/enrollment/leads?new=1|trial=1&name=`, pickup drawer: code · from the list · not on the list), `visitors-view.tsx` (visitor table with On site / Today / Earlier, red escort banner, escort drawer, sign out; day-pass capacity tiles + passes with "Let in"; `visitorFlow` drawer at `/front-desk/visitors/new`, `dayPassFlow` drawer with Review at `/front-desk/visitors/day-pass`), `approvals-view.tsx` (one table, type filter with counts, priority/overdue chips, "You can decide" vs "Someone else" + reason, bulk Approve / Decline with a required note, Open record). Router + nav edits are additive; the `visitorFlow` stub left `flows/stubs.ts`.
- **Mobile**: `app/front-desk/index.tsx` (stat row, session tabs, thumb-sized "Check in" per athlete with haptics) + `components/front-desk/front-desk-entry.tsx` on coach Today (renders only with `useCan("reception.checkin")`); `mobile.header.frontDesk` in en/ar.
- Verified: domain 16, api 15 (+ safety 15 still green), iam 73, audit 23; console pages rendered against the running dev server as owner. `pnpm verify:fast` is red only on other agents' in-progress files (development / competition / enrollment / finance-ops / services / identity timing) — none under front-desk.

**Follow-ups:** wristbands / cards with M5 credentials; a live check-in wall monitor; commerce `recordDeskPayment` (cash / terminal) to settle day-pass orders at the desk (finance-ops); request APIs for playing-up (M2), discounts (M7), leave (M8) to replace the interim store; the Encore `reception` service (retention purge as a daily job, a row lock on venue-day capacity); mobile QA of the front-desk screen on the simulator; console i18n for module screens.

## Finance ops — expenses, payroll, P&L (agent-finance-ops) — 2026-09-28

Nav: Finance → **Expenses**, **Payroll** (were `planned`, now `live`) and a new **Finance overview**. Every money effect is a balanced posting on the ONE commerce ledger (`commerce.postLedger` is handed to finance); nothing stores a balance. Demo finance user: `farah@elite.academy` (console role `finance`, added by the finance fixture).

- [x] **Domain** `packages/domain/src/finance/*` (26 tests), integer minor units:
  - `expenses.ts` — categories (`expense:<code>`, VAT-reclaimable flag), vendors (TRN), `FileRef` receipt slot, `expenseVat` (reuses commerce `splitGross`), `vatReclaim` (tax invoice + registered supplier + eligible category), `validateExpenseDraft` (receipt over AED 100), `expenseDecisionBlocker` (never the submitter, never your own reimbursement, over AED 5,000 needs `expenses.approve_large`), accrual (Dr `expense:*` + `vat_input`, Cr `payable:<ven_|stf_>`) and payment (Dr payable, Cr `bank`), recurring templates (`occurrenceOn` from the anchor — no Jan 31 → Feb 28 → Mar 28 drift).
  - `payroll.ts` — pay profile (salary + allowances pro-rated by employed days, per delivered session / per match with an assistant rate, commission bps on private sessions), `deliveredSessions` (the team's coach that day, not cancelled, over, and completed or register submitted/confirmed; the rest reported as `unconfirmed` and not paid), adjustments / deductions, `calculatePayslip` (WPS fixed / variable split, warnings), `payRunApprovalBlocker` (four-eyes, no negative net), accrual (Dr `payroll_expense`, Cr `wages_payable:<stf>` + `payroll_withholdings`) and payment, one transaction per cost centre. IBAN mod-97, `maskIban`, `maskTail`.
  - `bank-file.ts` — bank CSV (formula-injection safe) and UAE WPS SIF (EDR lines + SCR control, validated: 13-digit employer id, 9-digit routing, 14-digit MOL id, AE IBAN). `formatMinorPlain` has no floats.
  - `pnl.ts` — `profitAndLoss(txns)`: revenue − refunds − expenses − payroll, per cost centre (txn `costCentre`, or resolved invoice → athlete → team → branch) and per month, expenses by category.
  - Ledger additions (additive): accounts `expense:*`, `vat_input`, `payable:*`, `payroll_expense`, `wages_payable:*`, `payroll_withholdings`, `bank`, `cash_desk`, `terminal_clearing`; kinds `expense_accrued|expense_paid|payroll_accrued|payroll_paid|desk_payment`; optional `LedgerTransaction.costCentre`; `ref.expenseId|payRunId`.
- [x] **iam**: `expenses.view|submit|approve|approve_large|pay|manage`, `payroll.view|prepare|approve|export|manage`, `payments.record_desk` (branch manager + front desk + owner/admin). Finance prepares, only owner/admin approve payroll. Console resources `expenses`, `payroll` gate reads too. `FINANCE_OPS_PERMISSIONS` pinned by `iam/src/academorix/finance-ops.test.ts`.
- [x] **Audit**: targets `expense`, `vendor`, `pay_profile`, `pay_run`; actions `expense.submitted|decided|paid`, `vendor.saved`, `pay_profile.saved`, `pay_run.prepared|approved|exported|paid` (financial retention). Bank fields classified `pii`; pay-profile diffs carry the masked view; exports log who / format / headcount only.
- [x] **API** `packages/api/src/finance.ts` (`FinanceApi` merged into `AcademorixClient`), fixture `fixtures/finance.ts`, hooks `react/finance.tsx` (keys under `"finance"`; commerce writes now refresh `"finance"` too). Seed: 12 categories, 7 vendors, 3 recurring templates (rent, pitch hire, Workspace) raised for 3 months, one-offs incl. reimbursements, a rejected claim and an over-threshold campaign; 5 pay profiles (3 coaches + front desk + finance; Daniel is per-session + 20% commission and has no MOL number, so WPS shows a fixable problem); last month's run is paid. 10 tests (ledger nets to zero; four-eyes; threshold; reimbursement self-approval; front desk sees only own claims; sessions → pay matches `deliveredSessions`; commission; full draft → adjust → approve → CSV / WPS → paid; bank details never in a read).
- [x] **Desk payments** (front-desk request): `recordDeskPayment({ orderId, method: cash|card_terminal, reference })` settles the invoice's whole amount due, posts `desk_payment` (Dr `cash_desk` / `terminal_clearing`, Cr receivable), marks invoice + order paid (`Order.paidAtDesk`, counted by `amountPaid` so it's refundable), audits `invoice.paid` with method + reference, notifies a real payer. `OrderView.can.takePayment`; hook `useRecordDeskPayment`; console "Take payment" on the order drawer (`commerce/take-payment.tsx`). 2 tests. Day passes sold to `usr_walkin` can now be settled at the desk.
- [x] **Console** (`components/dashboard/finance-ops/*`, `PageShell variant="list"`):
  - `/finance/expenses` — tabs Expenses (approval queue default for approvers; branch filter; bulk approve / reject with note / mark paid; server `can.blocker` as tooltip), Recurring (pause / resume), Vendors & categories. Drawers: `/new` (CreateFlow: cost centre, category, payee = vendor or "Reimburse · staff", receipt file-ref slot, VAT rate → review with net / VAT / threshold note), `/:id` (facts, receipt, history, approve / reject / pay), `/recurring/new`, `/vendors/new`, `/categories/new`.
  - `/finance/payroll` — Pay runs + Pay profiles (masked IBAN / MOL id). `/new` prepare (month → live payslip preview → review), `/runs/:id` (payslip cards with lines, WPS fixed/variable, warnings; add / remove adjustments while draft; Approve (four-eyes blocker shown), Download bank CSV / WPS SIF (local Blob, no network), Mark paid), `/profiles/new|:id` (salary, allowances, session / match rates, assistant %, commission %, bank + WPS — leave IBAN empty to keep the stored one).
  - `/finance/overview` — period switcher, branch filter, KPI tiles, HeroUI Pro `BarChart` per month (+ table view), P&L per branch, expenses by category, payables / wages payable / input VAT, "Ledger balanced" chip.
- **Notes for console-ux:** every right drawer (also existing `/refunds/new`) currently renders mostly off-screen in the Browser pane at ~1500px — looks like the floating-drawer work in progress, not specific to these pages.
- **Follow-ups:** receipts through platform/files (upload + virus scan) instead of a local file-ref; WPS employer id / routing code as tenant settings (fixture constants now); pay profiles for non-coaching staff should hang off M8 staff records (finance keeps a small employee list today); refund-at-desk for cash-paid orders (a card refund currently credits `cash`); budgets per cost centre; accrual-vs-cash toggle on the P&L; per-currency P&L for the SAR entity; Encore `expenses` service (tables + RLS, `secret()`-free).

## M4 Enrollment & CRM (agent-enrollment-crm, 2026-09-28) ✅ on fixtures

- [x] **Domain** `packages/domain/src/enrollment/*` (own ids like commerce: `led_ lac_ rgn_ wle_ ofr_ tbk_`), 16 tests (`enrollment.test.ts`):
  - leads: stage machine `checkLeadMove` / `leadMoves` (trial stages follow the trial booking, lost needs a `LOST_REASONS` reason, won is final, lost reopens to New), `followUpState` (due / overdue / scheduled), `contactBlocker` + `marketingAudience` (**no marketing without recorded consent**; service replies allowed), `sourceAttribution` (conversion per source), `validateLeadDraft`;
  - trials: `checkTrialBooking` (trial kind, future, not cancelled, capacity), `checkTrialOutcome`;
  - registrations: `REGISTRATION_TRANSITIONS`, `checkRegistrationDecision` (accept needs a free place, waitlist needs a full team, decline needs a reason), `validateRegistrationRequest` (shared by family app, public link and server);
  - waitlist: `waitlistOrder` (sibling → returning → standard, then join time), `waitlistPosition`, `windowRemaining`, `freePlaces` (capacity − enrolled − open offers, capped by the open window), `planAutoOffers`, `checkJoinWaitlist`;
  - offers: `offerState` (a sent offer past its deadline reads expired), `checkOfferResponse`, `dueForExpiry`, `offerCountdown` ("2d 4h", urgent < 24h), `validateOfferDeadline` (24h–14d), `DEFAULT_OFFER_TTL_HOURS` 72.
- [x] **API** `packages/api/src/enrollment.ts` (`EnrollmentApi`, merged into `AcademorixClient`), fixture module `fixtures/enrollment.ts`, hooks `react/enrollment.tsx` (keys under `"enrollment"`; writes refresh enrollment + athlete/roster/invoice/family/audit reads; offers + waitlist + family reads refetch each minute for the countdown). 14 tests (`fixtures/enrollment.test.ts`).
  - Reads: `adminLeads` (board + attribution + `can`), `adminLead`, `trialSessions`, `adminRegistrations`, `adminRegistration` (placement options: free places, window, age fit, plan; duplicate athlete), `adminWaitlist`, `adminOffers`, `registrationOptions` (public), `familyEnrollment`.
  - Writes: `createLead`, `updateLead` (incl. consent recorded on the lead's behalf, logged), `moveLead`, `logLeadActivity`, `messageLeads` (sent / skipped with reason), `bookTrial`, `recordTrial`, `submitRegistration` (family app), `submitPublicRegistration` (no sign-in), `decideRegistration` (start review / **accept → `createAthlete`** with guardian, enrollment, first membership + invoice / waitlist — creates the guardian's family account for public requests / decline / withdraw), `joinWaitlist`, `removeFromWaitlist`, `sendOffer` (out of turn needs a reason), `runWaitlist`, `withdrawOffer`, `extendOffer`, `respondOffer` (family, or staff on the family's behalf; accepting places the child via the athletes module's placement helpers — athlete + primary guardian link + enrollment + membership + first invoice = `payLink`).
  - **The sweep** (`sweep()`, on every enrollment read and via `runWaitlist`): expires offers past their deadline (entry → lapsed), then auto-offers each team's free places to the next in line. A held offer keeps its place; nothing is double-offered.
  - Seed: 15 leads across every stage / source (consent mix, follow-ups due / overdue), 4 trial sessions (`evt_trial_*`, module-owned until Teams → Trials exists; world `trial` events are included too), 6 registrations (family app, public link, a decline, a waitlisted sibling), U10 Boys full (14/16 + 2 open offers — Sara's Hamad on the last day, Nadia's Yusuf) with 3 waiting, U12 Girls history (a declined and an expired offer).
  - `fixtures/athletes.ts` now also returns `placement` (`newAthlete`, `resolveGuardian`, `addLink`, `writeLinks`, `enroll`, `createMembership`) — additive.
- [x] **IAM** (`packages/iam`): permissions `leads.manage`, `leads.message`, `registrations.review`, `waitlist.manage`, `registrations.submit`, `offers.respond`; branch manager gets leads + waitlist, front desk gets leads + registrations.review + waitlist, guardian gets `registrations.submit` + `offers.respond` (own children). Console resources `registrations` (create / edit / approve), `waitlist`, `offers`, `leads` (+ `message`). The parity oracle's `registrations` entry was updated — M4 shipped; reviewers = the roles that create athletes.
- [x] **Audit** (`packages/audit`): targets `lead`, `registration`, `waitlist_entry`, `offer`, `trial_booking`; module `enrollment`; actions `lead.created|updated|moved|messaged`, `trial_booking.saved`, `registration.submitted|decided`, `waitlist_entry.saved`, `offer.sent|decided` (+ `athlete.created` when an accepted offer creates the athlete). The seed is not audited.
- [x] **Forms** (`packages/forms/src/schemas/registration-request.ts`): `registrationRequestForm(today)` — fields + the domain's `validateRegistrationRequest`, used by the mobile request sheet.
- [x] **Console** (`components/dashboard/enrollment/`, routes in `app/router.tsx`, nav items **live**):
  - `/enrollment/leads` — PageShell **canvas** + HeroUI Pro **Kanban** (7 stage columns, drag a card to move it; the server's rules decide — illegal drops toast the reason, dropping on Lost asks why); attribution strip; search + source / follow-up filters; "Message" (consent-aware: shows who will receive it and who is skipped, and why); one volt "Add lead". Deep links for Reception: `?new=1&name=…` opens Add lead pre-filled; `?trial=1&name=…` opens it as "Book a trial" (creates the lead, then books the session).
  - `/enrollment/leads/:id` — lead drawer: facts, Move to (the keyboard alternative to dragging), trial (book / rebook / attended + outcome / no-show, link to Teams → Trials), marketing consent (record / withdraw, logged), log activity + next follow-up (the volt action), activity timeline. `/enrollment/leads/new` — Add lead (+ optional trial session).
  - `/enrollment/registrations` (+ `/:id` review drawer: child, guardian, consent, lead link, duplicate warning, placement radio per team with free places / queue / window / age fit / first-invoice plan; Accept into team · Add to waitlist (by capacity) · Mark in review · Decline with reason; age override checkbox).
  - `/enrollment/waitlist` — per-team queues (position, priority, joined, status, offer countdown), Offer place / Offer out of turn (reason), Remove (reason), history toggle; volt "Run auto-offers".
  - `/enrollment/offers` — DataGrid: open first by deadline, live countdown (icon + word on the last day), payment link (invoice number, amount, paid / awaiting), row actions: record acceptance / decline on the family's behalf, extend 2 days, withdraw (reason).
- [x] **Mobile (family)**: `app/enrollment/index.tsx` (Places & waitlists: offers with countdown, waitlist "#2 of 3", requests + decline reasons, volt "Request a place"), `app/enrollment/register.tsx` (formSheet on `registrationRequestForm`: existing child or new, programme, team incl. "(waitlist)" hint, message, marketing opt-in), `app/enrollment/offer/[id].tsx` (formSheet: countdown, plan, Accept → straight to `/pay/<invoice>`, Decline with optional reason). Family Home shows `EnrollmentEntry` (loud when an answer is needed). i18n keys `mobile.header.enrollment|requestPlace|placeOffer` (en + ar).
- Verified: domain + API + iam + audit tests green; `verify:fast` green except `@academorix/domain#typecheck` in another agent's untracked `competition.test.ts`. Console pages checked live on :3200 as owner (board, lead drawer, Add lead via `?trial=1&name=`, registration review, waitlist, offers). Mobile typechecks; **not** driven on the simulator (shared with other agents).
- Open / follow-ups:
  - the public registration **web page** (landing `/register/<academy>` calling `submitPublicRegistration`) and its rate limit / honeypot;
  - the staff-entered stepped "Registration" create flow (`flows/stubs.ts` M4 stub is still there);
  - notifications: "place offered" / "offer expires tomorrow" / "registration decided" intents + emails (none are emitted yet);
  - Teams → Trials (M3) should own trial sessions; the module's seeded `evt_trial_*` sessions go away then;
  - offers pay through the first **invoice** (`/pay/<invoiceId>`), not a commerce order — switch to an order if the payment link must carry kit / fees;
  - backend: `academy/enrollment` sub-domain tables (tenant-scoped, RLS FORCE), the sweep as an Encore cron + on the "enrollment ended" event, an `enrollment.offer_sent` event for notifications.

## Facilities & bookings (M11) + Global ID links (agent-facilities-globalid) — 2026-09-28

**Facilities** — a facility IS a scheduling resource (`SchedulingResource`; `ResourceKind` gained `hall`); facilities add what hiring it out needs.

- [x] **Domain** `packages/domain/src/facilities/*` (22 tests): `hours.ts` (weekly opening hours, `validateOpeningHours`, `isOpenDuring` incl. past-midnight, span arithmetic), `pricing.ts` (hourly + peak windows, `quoteFacility` in integer minor units, `describePeak`), `facilities.ts` (`FacilityProfile` — hours / price inherit from the parent, `PublicBookingRules`, `FacilityBlock` blackout / maintenance with `blocksAffecting` over the parent/child tree, `planSubdivision` + `suggestSubdivisionNames`), `bookings.ts` (`FacilityBooking` hold / hire, status machine, **`checkBooking` runs scheduling's `detectConflicts`** with sessions + other bookings on the calendar, plus hours / blocks / closed days / public rules; `facilityScheduleSlots` hands bookings + blocks back to scheduling; `freeStarts` for the app's slot picker), `utilisation.ts` (used ÷ open-after-blocks per space, unioned, parent/child aware, peak utilisation, hire revenue). Ids `fbk_`, `fbl_`.
- [x] **API** `packages/api/src/facilities.ts` (`FacilitiesApi`), fixture `fixtures/facilities.ts` (shares scheduling's `resources` array; seeds hours / prices / public rules per branch, a sports hall with two courts, Pitch 1 halves, a league hire, an open-day hold, member hires with orders, a maintenance window and a venue blackout), hooks `react/facilities.tsx` (keys under `"facilities"`; writes refresh schedule + commerce + audit). 14 tests. Scheduling fixture gained an optional, late-bound `externalSlots` (additive) so **sessions can't be placed on a hired / held / closed space**. Commerce fixture gained `placeOrder` / `cancelUnpaidOrder` (additive) — a member hire is billed as an order (VAT added there), cancelling an unpaid hire voids it; external hirers are billed offline (no account → no order yet).
- [x] **IAM / audit / forms**: `facilities.view|manage|book|book_public`; console resources `facilities`, `facility-bookings`; audit target `facility`, `facility_booking`, module `facilities`, actions `facility.updated|subdivided|blocked|unblocked`, `facility_booking.created|cancelled`; `@academorix/forms/schemas` `facilityBookingForm`.
- [x] **Console** (`components/dashboard/facilities/`): `/facilities` — PageShell list with Spaces (tree table → facility drawer: details, opening hours, pricing + peak window, public-booking rules, blackouts / maintenance with a dry-run clash check that can cancel clashing bookings, divide into parts), Day (occupancy per space: sessions, holds, hires, blocks), Utilisation (last / next 7–30 days, stat tiles, per-space table), **Map** (console-ux's `LazyVenueMap`, branch `location`); "App booking" switch. `/schedule/bookings` — bookings table, New booking drawer with the live conflict check + quote + "Book anyway" for warnings, cancel with reason. Nav: Facilities & resources → `/facilities` **live**; Facility bookings **live**.
- [x] **Mobile** (family): `app/facilities/index.tsx` "Book a court or lane" (space → day → length → free start times from the server → book → order), your bookings with cancel before the cut-off; entry in Family → Services (only when the academy opened public booking).

**Global ID links (Academorix ID)** — privacy-first, **fixture only**.

- [x] **Domain** `packages/domain/src/global-id/*` (12 tests): `GlobalPerson` registry (id, DOB, home record pointer — no name, no contact, nothing medical), `formatAcademorixId` / `normalizeAcademorixId`, **`lookupPerson` → exactly `{ found }`** (id AND DOB), `rateLimitState` (10 / caller / hour) + `LookupLogEntry` (only the last 4 of the queried id), `SHARE_FIELDS` (name, DOB, photo, sport history, certificates), `NEVER_SHARED` (medical, safeguarding — refused by `validateShareFields`), `ShareableProfile` has no such field by type and `projectShared` is an allow-list, `createLinkRequest` / `decideLink` (subset of requested only) / `endLink` (revoke / withdraw) / `readShared` (null unless approved), 14-day expiry, `linkDeciders` (adult athlete with an account decides for themselves, else guardians). Id `plk_`; `Athlete.personId` (`per_`) is the pointer.
- [x] **API** `packages/api/src/person-links.ts` (`PersonLinksApi`), fixture `fixtures/person-links.ts` (registry seeded from Elite athletes + two people at unmodelled academies; seeded: Ace → Layla pending, Gulf Swim Club → Zain approved (name + sport history), Ace → Adam revoked, Elite → Rami (Dubai Hawks) approved, Elite → Mia pending), hooks `react/person-links.tsx`. 7 tests: `{ found }` only, identical misses, rate limit per caller, request / approve subset / read exactly those fields / revoke → nothing readable, only the child's guardians decide, withdraw. Every lookup, request, decision, end and shared read is audited (`person.looked_up`, `person_link.requested|decided|ended|shared_read`). Permissions `person_links.view|request|decide`; console resource `person-links`; `personLinkRequestForm`.
- [x] **Console** `/people/links` — privacy note, tabs About our athletes / Sent / Lookup log, "Request a link" drawer (Check → found / no match, then fields + reason), shared-record drawer (audited read), withdraw / end. Nav item **live**.
- [x] **Mobile** `app/academorix-id/index.tsx` (children's IDs + share, requests), `app/academorix-id/[linkId].tsx` formSheet **approval sheet** (reason, tick a subset, medical / safeguarding shown locked, approve / decline, stop sharing).
- 🔒 **The real version needs a backend person registry** (a platform service with its own database, outside every tenant) **and a data-residency decision** (where the registry lives when UAE and KSA academies link the same child; the DPIA). Until then this stays on fixtures.

Verified: domain (458), api (274), iam, audit, forms tests green; console + mobile typecheck clean for these files; console pages checked live on :3200 (spaces + drawer save, day board, utilisation, map, bookings + live check, links + shared record). Mobile screens typecheck but were **not** driven on the simulator. `verify:fast` is red only on other agents' in-progress files (`domain/src/competition.test.ts`, `mobile/app/enrollment/offer/[id].tsx`).

## Backend foundation — Encore.ts + MikroORM + Postgres (agent-backend-foundation) — 2026-09-28

Decision (user, 2026-09-28): Encore.ts + MikroORM 6 + Postgres in-region; one Encore app in `services/`; Better Auth inside identity.

- [x] **App** `services/` = `@academorix/backend` (workspace glob `services` added): `encore.app` (local id, global CORS incl. `Idempotency-Key` / `X-Scope-Path`), tsconfig mapping `@academorix/*` to source so Encore bundles the workspace packages, `vite.config.ts`, scripts `dev` (encore run), `test` (`scripts/test.mjs` ↔ `encore test`), `typecheck` (encore gen wrappers + tsc), `gen:client`, `seed:dev`; root turbo task `gen:client`.
- [x] **`@academorix/db`** (`packages/db`, 9 unit tests): UUIDv7, reversible prefixed public ids (`PublicIdType`: uuid column ↔ `ath_…`), `LtreeType`, `publicIdPk` / `tenantColumns` / `scopedColumns`, default-on `tenant` filter (throws outside `withTenant`) + `scope` filter, `withTenant` / `withScope` / `withGlobal` (fork → transaction → `set_config('app.tenant_id', …, true)`), `scopePredicate()` (OR-expanded `<@`, empty ⇒ `false`), `tenantTableSql()` / `appendOnlySql()` RLS template, cursors.
- [x] **tenancy**: accounts + tenants (global registry), business entities (account-scoped RLS), scope configs, scope nodes (ltree + GiST; provisioning → active; reconcile cron every 5 min); `GET /tenancy/context`, `POST /tenancy/scopes`, `POST /tenancy/scope-levels`, `/account`, `/account/academies`, `/account/entities` (+ PATCH, PUT status); internal `resolveScope`, `tenantSummaries`, `provisionTenant`; event `scope-changed` v1; local-only `POST /dev/seed`.
- [x] **identity**: Better Auth at `/auth/*` (email + password, magic link, passkey, twoFactor, jwt/JWKS, bearer; `activeTenantId` session field, `personId` user field, UUIDv7 ids), persons, memberships (RLS: tenant or own user); `POST /identity/lookup` (no enumeration, rate-limited), `POST /identity/switch-tenant` (membership check, not_found otherwise); the single `authHandler` (cookie / bearer session / JWKS-verified JWT → AuthData with grants from iam; `X-Scope-Path` kept only inside a grant). Secrets declared: `BetterAuthSecret`, `GoogleClientSecret`, `AppleClientSecret`, `MicrosoftClientSecret`.
- [x] **iam**: grants (scoped, soft revoke), `grant_versions`, grants cache keyed (tenant, user) + version; `GET/POST /iam/grants`, `GET/PATCH /iam/grants/:id`, `PUT /iam/grants/:id/revoke`, `POST /iam/check`, internal `resolve`; no escalation of restricted permissions; rewrites `scope_path` on `scope-changed` moves; audits `grant.given|changed|revoked` (new actions + target `grant` in `@academorix/audit`). Catalog: `audit.reveal_pii` + `audit.reveal_special` added to `@academorix/iam` (restricted; held by the DSL role only).
- [x] **audit**: `audit_events` (append-only by trigger, no bypass policy) + `audit_heads` (anchor + lock + last verification); `audit-recorded` v1 topic + subscription sealing with `@academorix/audit`; `GET /audit/log`, `GET /audit/history/:targetType/:targetId`, `POST /audit/reveal` (audited), `POST /audit/verify`.
- [x] **Domain ids**: `grant` (`grt`), `auditEvent` (`aud`), `tenantMember` (`tmb`). **Domain fix**: `scheduling/recurrence.ts` reads `rrule` through a default/named shim (Node ESM sees only `default`).
- Verified: `encore test` 53/53 (isolation × 4, migrations × 4, EXPLAIN, contracts, dev seed); `encore run` boots, `/auth/ok` + `/auth/jwks` answer, `seed:dev` loads Elite (15 nodes) + Ace (4) with 46 users and 16 grants. `turbo run typecheck test --continue`: 30/32 green — the two failures are other agents' files (`domain/src/competition.test.ts`, `tests/e2e/console/_scratch.spec.ts`).
- Open / follow-ups: deploy + `BetterAuthSecret` 🔒; magic-link / "find your academy" email delivery (notifications service + `ResendApiKey`); audit IP/UA hashing needs a pepper secret; social providers need client ids 🔒; `apiKey` / `sso` plugins (Better Auth ≥1.7 ships `apiKey` as a separate package); the HTTP client + app swap (2C-3, `gen:client`); product modules (2C-2, template in `services/README.md`).

## Development + Competition — tests, pathways & scouting, awards, competitions / fixtures / standings (agent-development, 2026-09-28)

Sport-aware through the registry: `SportConfig.performance` (test battery per age band) and `SportConfig.competition` (formats, result shape, points rule, tie-breakers, gala placing points, knockout decider) sit next to `card` and `studio` in `sports.ts`. Nothing branches on a sport's name.

- [x] **Domain** `packages/domain/src/development/*`, `competition/*` (33 tests in `development.test.ts` + `competition.test.ts`):
  - `performance-tests.ts` — 13 coded tests (20m sprint, 5-0-5, Yo-Yo IR1, vertical jump, lane agility, spider drill, serve speed, sit & reach, 50 free/back/breast/fly, 100 free) with unit, direction, precision, plausible range, and the card attribute each can inform per sport; `batteryFor(config, age | "U12")`, `parseTestValue` (swim m:ss.hh), `validateTestValue`, `formatTestValue`.
  - `norms.ts` — coded reference norms v1 (median by age × gender + spread → P10/P25/P50/P75/P90, ages 7–18); `percentileFor` is a *performance* percentile (P90 = better than 90%, whichever way the test runs); `normBand`, `rateAgainstNorm`.
  - `personal-bests.ts` — `detectPersonalBests` (direction-aware, ties aren't PBs, first result = baseline, best-in-batch only), `trendOf` (least squares → improving / steady / declining), `cardProposalForPb` (swim time → lane-card time; sprint / agility / Yo-Yo → rating from percentile, **+5 cap, upward only**).
  - `pathways.ts` — `Pathway` / stages / `PromotionCriteria` (age, months in stage, attendance, test percentiles, card overall, coach recommendation); `evaluatePromotion` (missing data never passes); scouting: `Prospect` (year of birth only), `ScoutingNote` + **`canReadScoutingNote`** (private = author, coaches = scouting access, panel = panel only; never athletes / guardians), `WatchList` + `canReadWatchList`, `checkTrialInvite`.
  - `awards.ts` — `AwardTemplate` (player of the month, belt grading, swim level, milestone, custom; levels; once-per-period; certificate title/body placeholders + accent), `checkAwardIssue` (progressions move forward only, one per period, sport match), `buildCertificate`, **`certificateShareDecision` = the player card's minors rule**, `shareableCertificate` (first name only for a minor).
  - `competition/` — `roundRobin` (circle method, byes, home/away legs), `knockoutFirstRound` (standard seeding, byes to top seeds), `nextKnockoutPairings`, `roundLabel`; results `validateResult` (football cup draws need penalties, basketball has no draws, tennis set rules best of 3/5), `validateScorers`, `galaPlacings` (ties share places and points); `computeStandings` (sport points rule + tie-breakers, head-to-head as a mini-table of the still-tied entries, shared positions) and `computeGalaStandings`; `fixtureEventFields` / `matchResultFor` (fixture → schedule match event).
  - Ids: `testSession` `tss_`, `testResult` `tsr_`, `pathway` `pwy_`, `scoutingNote` `sct_`, `prospect` `psp_`, `watchList` `wtl_`, `awardTemplate` `awt_`, `award` `awd_`, `competition` `cmp_`, `competitionEntry` `cen_`, `fixture` `fxt_`.
- [x] **IAM** keys `development.tests.record`, `development.pb.approve`, `development.pathways.manage`, `scouting.read|write|panel`, `awards.issue|manage`, `competitions.manage`, `competitions.results.enter` (branch manager: all; head coach / coach: record, approve PBs, issue awards, enter results on own teams + scouting read/write; head coach also panel). Console resources `performance-tests`, `pathways`, `scouting`, `awards`, `competition-admin`, `fixture-results` (the frozen legacy `competitions` row is untouched for parity).
- [x] **Audit** module `development` + actions `test_session.recorded`, `pb_suggestion.decided`, `pathway.saved`, `athlete.promoted`, `scouting_note.added` (records the note, never its body), `prospect.saved|invited`, `watch_list.saved`, `award_template.saved`, `award.issued|revoked`, `competition.saved`, `fixture.scheduled|result_entered`.
- [x] **API** `development.ts` (`DevelopmentApi`) + `competition.ts` (`CompetitionApi`) merged into `AcademorixClient`; fixtures `fixtures/development.ts`, `fixtures/competition.ts` (23 tests); hooks `react/development.tsx` (keys under `"development"`), `react/competition.tsx` (writes refresh schedule roots too).
  - Tests: `testBattery`, `testSessions`, `testSession`, **`recordTestResults`** (bulk grid, atomic — a bad cell leaves nothing behind), `teamTestBoard`, `athletePerformance` (coach / staff / guardian / self), `normTable`, `pbSuggestions` (staff only — families never see drafts), **`decidePbSuggestion`** (approve writes the card attribute; `aborted` if the card moved; reject needs a note). Newer PBs supersede older pending suggestions.
  - Pathways: `pathways`, `pathwayBoard` (candidates + evaluation), `savePathway`, `recommendForPromotion` (coach), **`promoteAthlete`** → opens a real M2 team transfer (late-bound `requestTransfer`; unmet criteria need an override reason).
  - Scouting: `scoutingOverview`, `scoutingNotes`, `addScoutingNote`, `saveProspect`, `saveWatchList`, `setWatchListEntry`, **`inviteProspectToTrial`** → creates an M4 **CRM lead** through the late-bound `createLead` when the viewer may (falls back to the invite alone for coaches without `leads.*`).
  - Awards: `awardTemplates`, `saveAwardTemplate`, `awards` (profile history, scoped), `issueAward`, `revokeAward`, **`shareAward`** (refused `failed_precondition` for a minor without photo consent; first name only otherwise).
  - Competition: `competitions`, `competition` (rounds, table / bracket, rules in words), **`createCompetition`** (generates fixtures; ours become schedule match events — an unlinked match event of the team that day is reused), `fixtures` (upcoming / results, ours-only for families), `fixture` (roster, scorers, gala placings with PB flags, Studio `lineupId`), **`enterFixtureResult`** (optimistic `version`; cup draws need a decider; scorers ≤ team score; gala times → performance-test history → PBs → card suggestions; knockout rounds drawn as soon as a round is decided; schedule event result + status synced), `rescheduleFixture`.
  - Seed: 10 test sessions (U10, U12 Girls, swim squad, tennis), 12 pending PB suggestions; pathways "Football — boys" (Grassroots → Development squad `tea_u10` → Elite squad, no team yet) and "Swimming — performance" (`tea_swim` → Riyadh squad); prospects Karim / Leo / Amira, notes in every visibility, watch lists; 4 award templates + 4 awards (Layla's certificate is blocked by the photo-consent rule); **Dubai Junior League U10** (6 teams, home + away, linked to the U10 match events, results from the schedule), **Elite Cup U12 Girls** (8 teams, QFs played, SFs drawn), **Dubai Junior Gala Series** (every swim meet on the schedule, 4 clubs).
- [x] **Forms** `@academorix/forms/schemas` — `scoutingNoteForm` (+ `toScoutingNote`, `SCOUTING_NOTE_EMPTY`; panel option only for panel members) and `awardIssueForm` (level / period fields appear from the chosen template).
- [x] **Console** (`components/dashboard/development/*`, `competition/*`; PageShell `list`, route drawers, CreateFlow):
  - `/development/performance` — team board (latest per test, band + percentile, trend), sessions (→ `sessions/:id` drawer), PB approvals (approve / reject with note), norms table; `record` focus flow (session → results grid for the team's battery, previous values as placeholders); `athletes/:id` drawer (sparkline, latest / best / age median, trend).
  - `/development/pathways` — stage cards with criteria, candidates with per-criterion chips, Recommend, Promote (`:pathwayId/promote/:athleteId` drawer flow → transfer); **Scouting** tab (restricted banner): prospects (rating, watch lists, trial status + CRM lead link), watch lists, recent notes; `prospects/new`, `notes/new` (fields from `scoutingNoteForm`), `prospects/:id/invite`, `subjects/:kind/:id` drawers.
  - `/development/awards` — issued (sharing column: shareable / first name only / needs consent), templates; `issue` (fields from `awardIssueForm`), `templates/new`, `:awardId` certificate preview drawer with revoke.
  - `/competition` (+ `new` focus flow: details → teams → schedule → review; `:competitionId` xl drawer: table / rounds or bracket / entries), `/competition/fixtures` (+ `:fixtureId` drawer: score + decider + scorers, tennis sets, gala times per event; schedule + Coach Studio lineup links), `/competition/standings` (sport-specific columns: no D column where there are no draws, gala 1st places / points; cups as a bracket).
  - Nav: Performance tests, Pathways & scouting, Awards & certificates, Competitions, Fixtures, Standings → **live** (Progress & skill cards / Assessments left to console-ux).
- [x] **Mobile**: `DevelopmentCard` + `FixturesCard` on athlete / family Progress (`components/shared/athlete-progress.tsx`); `app/development/[athleteId]` (tests with band, trend, age median, PBs, awards + consent-gated Share); `app/competition` (upcoming, results, competitions), `app/competition/[fixtureId]` (score, scorers, gala placings, lineup link; **coach result entry**: steppers, decider, scorer counts, gala times), `app/competition/table/[competitionId]`; coach Today gets `CoachFixturesLink` ("N results to enter").
- Verified: domain 516/516, api fixture tests 23/23 new (full api suite green before other agents' in-flight `messaging.ts`), console + mobile `tsc` clean; console pages load in the browser (competitions list, league table via the drawer, fixtures, performance, pathways/scouting, awards). Route drawers opened on a fresh load could not be checked: the Browser pane was hidden, so `requestAnimationFrame` never fired and overlays did not mount — re-check the fixture / session / certificate drawers with the pane visible. `verify:fast` fails only on files outside this work: `tests/e2e/console/_scratch.spec.ts` (another agent's scratch) and `services` tests needing a local Postgres.
- **Follow-ups:** Encore `academy/development` + `academy/competition` sub-domains (tenant-scoped, RLS FORCE); notifications on awards / results / fixture changes (new `NotificationIntent` kinds); tenant-editable norms; pathway editor UI; tennis ladders and tournament groups; coach PB review + test entry on mobile; certificate image / PDF export (needs view-shot); auto-awards from attendance milestones; `/schedule` has no `?event=` deep link yet (fixture drawer links to the list view).

## Backend events (coordination — every backend agent appends; one row per topic)

Rule: a subscriber imports only the `Topic` from the owner's `events.ts`. Payloads are versioned (`version: 1`), carry `tenantId` + a stable `dedupeKey`, and use public ids.

| Topic | Owner (file) | Payload (v1, beyond version/tenantId/dedupeKey) | Subscribers |
| --- | --- | --- | --- |
| `invoice-changed` | agent-be-money (`services/commerce/events.ts`) | `kind: issued \| paid \| payment_failed \| reminder \| overdue \| voided`, `invoiceId`, `number`, `payerUserId`, `athleteId`, `scopePath`, `total`/`amountDue` (minor + currency), `dueOn` | notifications |
| `refund-changed` | agent-be-money (`services/commerce/events.ts`) | `kind: requested \| processed \| rejected`, `refundId`, `orderId`, `invoiceId`, `payerUserId`, `amountMinor`, `currency`, `destination` | notifications |
| `wallet-credited` | agent-be-money (`services/commerce/events.ts`) | `grantId`, `payerUserId`, `amountMinor`, `currency`, `source`, `reason`, `expiresOn` | notifications |
| `athlete-registered` | agent-be-people (`services/people/events.ts`) ✅ | `athleteId`, `scopeId`, `scopePath`, `athlete {firstName,lastName,dateOfBirth}`, `guardians[] {userId,isPrimary}`, `enrollment {enrollmentId,teamId,seasonId,sportKey,startedOn} \| null`, `membership {planId,payerUserId} \| null` (price comes from commerce's plan), `source: create \| import \| registration \| offer`, `sourceId`, `actorUserId`, `occurredAt`; dedupe per (athlete, enrollment) → commerce creates the membership + first invoice and reports the invoice back on `invoice-issued-for-registration` ✅ | commerce ✅ (membership + first invoice → `invoice-issued-for-registration`), safety, development, competition, reports, scheduling (guardian links) — ✅ wired (agent-wiring, 2026-09-29) |
| `enrollment-changed` | agent-be-people (`services/people/events.ts`) ✅ | `kind: started \| ended`, `enrollmentId`, `athleteId`, `teamId`, `seasonId`, `sportKey`, `scopePath`, `on`, `endReason`, `transferId` | scheduling ✅ (rosters + RSVPs → `roster-changed`), safety, development, competition, reports, wearables — ✅ wired (agent-wiring, 2026-09-29). Additive v1 fields: `athlete {firstName,lastName,dateOfBirth}`, `jerseyNumber`, `squadRole` |
| `guardian-linked` | agent-be-people (`services/people/events.ts`) ✅ | `kind: linked \| unlinked`, `athleteId`, `userId`, `childCount` (0 ⇒ revoke) | iam ✅ (`iam-guardian-role`: grant / revoke `guardian` + `own-children` on the root, ordered by `occurredAt`, idempotent, publishes `grant-changed`), notifications, safety, development, competition, scheduling (person links) — ✅ wired (agent-wiring, 2026-09-29) |
| `offer-changed` | agent-be-people (`services/people/events.ts`) ✅ | `kind: sent \| accepted \| declined \| expired \| withdrawn \| extended`, `offerId`, `teamId`, `teamName`, `guardianUserId`, `childFirstName`, `expiresAt` | notifications |
| `lead-message-requested` | agent-be-people (`services/people/events.ts`) ✅ | `purpose: service \| marketing` (consent already checked), `channel: email \| whatsapp`, `body`, `recipients[] {leadId,name,email,phone}`, `sentByUserId` | notifications |
| `session-changed` | agent-be-ops (`services/scheduling/events.ts`, published from `publish.ts`) — **live** | notifications needs: `kind: created \| changed \| cancelled`, `eventId`, `title`, `startsAt`, `previousStartsAt?`, `venue?`, `recipientUserIds[]` (or `teamId` + roster); finance needs `status`, `coachStaffIds[]`, `completed`/register state for delivered-session payroll | notifications, finance, reports ✅ (venue / home-away), calendar-sync — ✅ wired (agent-wiring, 2026-09-29). Additive v1 fields: `sessionKind`, `status`, `venue`, `homeAway`, `coachStaffIds[]` |
| `booking-created` | agent-be-ops (`services/facilities/events.ts`) — **live** | `bookingId`, `resourceId`, `kind: hold \| hire`, `status`, `title`, `startsAt`/`endsAt`, `headcount`, `customerKind`, `customerUserId`, `quote` (`currency`, `totalMinor`, `minutes`), `awaitsPayment` | commerce ✅ (`onBookingCreated`: order + invoice → `attachBookingOrder`; paid → `confirmBookingPayment`; a tenant commerce hasn't seen yet resolves its root through `tenancy.rootScope`), notifications — tests in `commerce/wiring.test.ts` — ✅ wired (agent-wiring, 2026-09-29) |
| `booking-cancelled` | agent-be-ops (`services/facilities/events.ts`) — **live** | `bookingId`, `orderId`, `reason` | commerce ✅ (unpaid order cancelled, invoice voided by a reversing posting, once) — tested — ✅ wired (agent-wiring, 2026-09-29) |
| — (sync calls, no topic) | agent-be-ops (`services/front-desk`) → agent-be-care (`services/safety`) — **wired** | front-desk calls safety's `advanceSession` (desk check-in, Arrived / Checked in only), `sessionSafety` (board roster: stages, pickup list, medical flag) and `verifyPickup` (desk pickup) under the caller's AuthData | safety now also learns athletes from `scheduling.roster-changed` ✅, so desk pickup works on a scheduling-only roster; `front-desk.test.ts` proves a real **blocked** and a **released** pickup — ✅ wired (agent-wiring, 2026-09-29) |
| — (commerce accepts a synthetic payer) | agent-be-ops (`services/front-desk/passes.ts`) → agent-be-money (`services/commerce`) — **wired** | front-desk sells walk-in day passes on ONE synthetic payer per academy (`desk_settings.walk_in_payer_user_id`, a `usr_…` id front-desk generates, not a real identity user) via `createOrderEndpoint` | commerce ✅: internal `walkInPayer({ proposedUserId })` (one per academy, adopts front-desk's stored id; `walk_in_payers`), `payerLabels` → "Walk-in customer"; the dunning run and the admin dunning list skip it; no identity lookup. front-desk calls `commerce.walkInPayer` — ✅ wired (agent-wiring, 2026-09-29) |
| `transfer-changed` | agent-be-people (`services/people/events.ts`; added by agent-be-ops) — **live** | `transferId`, `status`, `athleteId`/`athleteName`, `fromTeamName`/`toTeamName`, `fromBranchName`/`toBranchName`, `effectiveOn`, `requestedByName`, `requestedAt`, `scopePath` | front-desk (approvals inbox) |
| `document-changed` | agent-be-people (`services/people/events.ts`; added by agent-be-ops) — **live** | `documentId`, `state: pending \| verified \| rejected`, `athleteId`/`athleteName`, `type`, `label`, `expiresOn`, `uploadedByName`, `uploadedAt`, `scopePath` | front-desk (approvals inbox) |
| `wearable-connection-changed` | agent-be-integrations (`services/wearables/events.ts`) — **live** | `kind: connected \| needs_reconnect \| revoked`, `connectionId`, `athleteId`, `provider`, `reason`, `notifyUserIds[]` (who connected) | notifications ✅ (`progress.wearable_reconnect` to `notifyUserIds` on needs_reconnect / revoked; `connected` silent) — ✅ wired (agent-wiring, 2026-09-29) |
| `wearable-session-imported` | agent-be-integrations (`services/wearables/events.ts`) — **live** | `athleteId`, `wearableSessionId`, `sportKey`, `activity`, `matchedEventId`, `matchedTeamId`, `recent[]` (≤ 10 sessions: `durationS`, `playingTimeS`, `maxSprintSpeedMps`, `accelerationS`, `shotCount`, `maxShotSpeedMps`) | development (agent-be-growth: run `suggestAttributeDeltas`, keep pending suggestions) |
| `wearable-cost-incurred` | agent-be-integrations (`services/wearables/events.ts`) — **live** | `kind: epts`, `eptsRequestId` (= dedupeKey), `wearableSessionId`, `athleteId`, `units`, `amountMinor` + `currency` (EUR, provider's), `tier`, `requestedByUserId` | finance ✅ (`finance-wearable-costs`: platform vendor "Footbar" per academy, staged `expense_accrued` Dr `expense:wearables` / Cr `payable:<ven_…>` → commerce ledger, key `wearable_cost:<eptsRequestId>`; kept in EUR — FX at the P&L) — ✅ wired (agent-wiring, 2026-09-29) |
| (consumed) `enrollment-changed`, `scope-changed` | — | wearables keeps an `athlete_placements` read model (teams, paths, sport) | wearables |
| (consumed) `session-changed` | — | calendar-sync mirrors sessions into coaches' calendars (reads `sessionInfo` for coach staff ids); busy blocks go to `scheduling.replaceBusyBlocks` (sync call to the owner's feed) | calendar-sync |
| (category, not a topic) `documents` notification category | agent-care (`packages/domain/src/notifications.ts`, 2026-09-29) | New non-mandatory category **Documents & forms** — kinds `document_expiring` (`documentId`, `athleteId`, `expiresOn`, `threshold` 30/14/7/0), `document_rejected` (`documentId`, `athleteId`), `signature_requested` (`requestId`, `athleteId`); moved off `announcements`. Defaults in-app + push + email; quiet hours / digest apply; deep links `/documents`, `/documents?tab=expiring`, `/documents/sign/:requestId`. The notifications port must add it to the category table, preference matrix + modes (existing stored preferences need a `documents` default), templates and deep links | notifications ✅ — stored preferences without `documents` get the product defaults (`defaultsFrom` / `preferenceOf` merge per category; pinned in `notifications/wiring.test.ts`) — ✅ wired (agent-wiring, 2026-09-29) |
| `card-updated` | agent-be-growth (`services/development/events.ts`) — **live** | `enrollmentId`, `athleteId`, `teamId`, `sportKey`, `seasonId`, `values` (the whole card), `changed[]`, `evolvedTo` (tier or null), `assessmentId` | people ✅ (`people-card-mirror`: `values` → `enrollments.attributes`); notifications "new assessment" still open — ✅ wired (agent-wiring, 2026-09-29) |
| `award-issued` | agent-be-growth (`services/development/events.ts`) — **live** | `kind: issued \| revoked`, `awardId`, `athleteId`, `templateName`, `level` | notifications ✅ (`progress.award_issued` → the athlete's guardians; revokes silent) — ✅ wired (agent-wiring, 2026-09-29) |
| `fixture-changed` | agent-be-growth (`services/competition/events.ts`) — **live** | `kind: scheduled \| moved \| result \| cancelled`, `fixtureId`, `competitionId`, `competitionName`, `teamId`, `scopePath`, `eventId` (once linked), `title` ("vs X · League"), `opponent`, `homeAway`, `startsAt`, `endsAt`, `venue`, `status`, `result {ours, theirs, outcome}` | scheduling ✅ (`scheduling-fixtures`: match event keyed on `fixtureId` (reuses an unlinked match that day), moves / cancels follow, `home_away` kept, then `competition.linkFixtureEvent`); notifications for fixture results still open — ✅ wired (agent-wiring, 2026-09-29) |
| `report-digest-requested` | agent-be-growth (`services/reports/events.ts`) — **live** | `scheduleId`, `recipient {userId, name, email}`, `reportTitle`, `scopeLabel`, `periodLabel`, `highlights[]`, `preview {columns, rows}`, `totalRows`, `reportUrl`, `csv {filename, csv, rows} \| null` — the `report-digest` e-mail's props; permissions already re-checked at send | notifications ✅ (`report-digest` e-mail via Resend, once per dedupe key in `digest_sends`; skipped until `ResendApiKey` is set; the CSV is named in the mail but not attached yet) — ✅ wired (agent-wiring, 2026-09-29) |
| (consumed) `athlete-registered`, `enrollment-changed`, `guardian-linked`, `attendance-submitted`, `wearable-session-imported`, `scope-changed` | — | development keeps `dev_*` read models (athletes, placements, guardian links, attendance marks); wearable metrics → `suggestAttributeDeltas` → pending card suggestions | development |
| (consumed) `athlete-registered`, `enrollment-changed`, `guardian-linked`, `scope-changed` | — | competition keeps squads + family links | competition |
| (consumed) `attendance-submitted`, `session-changed`, `invoice-changed`, `athlete-registered`, `enrollment-changed`, `scope-changed` | — | reports keeps `rpt_*` read models; **asks**: agent-be-ops add `marks[] {athleteId, status, rsvp}` to `attendance-submitted` (today late / excused / RSVP need `reports.syncRegister`) and `venue` / `homeAway` to `session-changed`; agent-be-people a `lead-changed` topic (today `reports.syncLead`); names + e-mails of staff via `reports.syncPerson` | reports — asks done ✅: `marks[]` on `attendance-submitted`, `venue` / `homeAway` on `session-changed`, `people.lead-changed`, staff names + e-mail from `tenancy.staff-changed`, teams from `tenancy.team-changed` (sync endpoints kept for the dev seed) |
| `safety-alert` | agent-be-care (`services/safety/events.ts`) — **live** | `kind: pickup_blocked \| pickup_released \| concern_raised \| incident_reported \| emergency_sent \| assignment_blocked`, `refId`, `athleteId?`, `eventId?`, `staffId?`, `severity?`, `recipientUserIds[]` — ids only (notifications are delivered separately through `notifications.emitIntents`) | scheduling (optional); notifications: **not subscribed on purpose** — every kind already reaches people through safety's `emitIntents` hand-off, a subscriber would notify twice (agent-wiring, 2026-09-29) |
| `medical-status-changed` | agent-be-care (`services/medical/events.ts`) — **live** | `athleteId`, `status: available \| injured \| cleared`, `statusNote` (coach-safe), `clearance: valid \| expired \| unknown`, `clearanceExpiresOn`, `hasAlert`, `cause` | safety (alert flag), people ✅ (`athletes.medical_clearance` → eligibility), scheduling ✅ (roster eligibility → studio), studio (availability, already) — ✅ wired (agent-wiring, 2026-09-29) |
| `medical-accessed` | agent-be-care (`services/medical/events.ts`) — **live** | `athleteId`, `actorUserId`, `actorName`, `actorRole`, `reason`, `eventId?` | safety (family access log) |
| `file-uploaded` | agent-be-care (`services/files/events.ts`) — **live** | `fileId`, `purpose`, `ownerId?`, `mime`, `sizeBytes` | files (virus-scan hook) |
| (consumed) `athlete-registered`, `guardian-linked`, `enrollment-changed` | — | safety keeps the care read model (athletes, guardians, teams) that medical / messaging / documents read via `safety.careContext` | safety |
| (consumed) `document-changed` | — | documents keeps the review-queue read model | documents |
| (request) staff + DSL rota feeds | tenancy (staff) / iam (DSL) — **live** | safety needs staff (`staffId`, `userId`, name, title, teams, office flag) and the DSL rota (holders of the `dsl` role) — call `safety.syncStaff` / `safety.syncDslRota` until events exist | safety ✅ — staff from `tenancy.staff-changed`, DSL rota from `iam.grant-changed` (role `dsl`, re-checked in iam on revoke); `syncStaff` / `syncDslRota` kept for the dev seed — ✅ wired (agent-wiring, 2026-09-29) |
| `invoice-issued-for-registration` | agent-wiring (`services/commerce/events.ts`) — **live** | `athleteId`, `source`, `sourceId` (offer / registration id), `membershipId`, `invoiceId`, `number`, `status`, `amountDue`, `dueOn`, `payPath` (`/pay/:invoiceId`) | people ✅ (offer `invoiceId` + `payLink`, registration `result.invoiceId`) |
| `team-changed` · `season-changed` · `age-rule-changed` · `window-changed` | agent-wiring (`services/tenancy/events.ts`; tenancy owns teams — a team IS a scope node — plus seasons and staff: `structure.ts`) — **live** | full snapshots with a per-row `revision`: team (branch, sport, age group, level, capacity, season, age rule, window, plan, coaches with names), season, age rule, window | people ✅ (`team_refs`), scheduling ✅ (teams + level), development ✅, competition ✅, reports ✅, safety ✅ (team names); the interim `syncTeam` endpoints stay for the dev seed |
| `staff-changed` | agent-wiring (`services/tenancy/events.ts`) — **live** | `staffId`, `userId`, name, title, work e-mail, `office`, `teamIds[]`, `status` | safety ✅, calendar-sync ✅ (user ↔ staff links), scheduling ✅ (staff person links), reports ✅ (names + e-mail) |
| `grant-changed` | agent-wiring (`services/iam/events.ts`) — **live** | `kind: given \| revoked`, `grantId`, `userId`, `role`, `permission`, `scopePath` | safety ✅ (DSL rota) |
| `athlete-updated` | agent-wiring (`services/people/events.ts`) — **live** | `athleteId`, names, `dateOfBirth`, `gender`, `photoConsent` (every linked guardian said yes), `selfUserId`, `status` — on create / edit / consent / status | development ✅ (replaces `syncAthlete` for gender / photo consent / own login) |
| `lead-changed` | agent-wiring (`services/people/events.ts`) — **live** | `leadId`, `stage`, `source`, `sportKey`, `branchScopeId`, `trialBooked`, `registered`, `lostReason`, `createdAt` (no contact details) | reports ✅ (replaces `syncLead`) |
| `trial-session-changed` | agent-wiring (`services/scheduling/events.ts`) — **live** | the trial session (`id`, scope, `teamId`, `title`, `sportKey`, `branchName`, `venue`, times, `capacity`, `status`) | people ✅ (replaces `syncTrialSession`) |
| `roster-changed` | agent-wiring (`services/scheduling/events.ts`) — **live** | `teamId`, `teamName`, `teamPath`, `joined[] {athleteId, names, dateOfBirth}`, `left[]` | safety ✅ (athletes + teams for desk pickup) |

## M5 Attendance analytics + Reports & exports (agent-reports, 2026-09-28) ✅ on fixtures

Nav **Attendance → Analytics** and **Reports & exports** are live. Demo: `reem@` (owner, everything), `farah@` (finance), `yara@` (**new** branch manager: no money reports; also signs in to the app with a coach persona and no teams, to show the snapshot cards).

- **Domain** `packages/domain/src/reports/` (23 tests): `attendance.ts` (facts → `summariseAttendance`: rate = attended / (marks − excused), late rate, no-shows = confirmed RSVP + absent, RSVP kept, walk-ins; `groupAttendance` by team / coach / athlete / branch / sport; weekly `attendanceTrend`; `attendanceStreaks`; explainable `dropoutRisk` / `dropoutRiskList` — last 4 weeks vs the 4 before: "Attendance fell 33% in 4 weeks (100% → 67%)", misses in a row, no-shows, declines, low rate — every point of the score has a sentence), `money.ts` (`revenueSeries` invoiced vs collected from receivable movements in the ledger; `arrearsAgeing` 0–30 / 31–60 / 61–90 / 90+ plus not-yet-due), `retention.ts` (cohorts by joining month, churn per month; transfers and season rollovers within 75 days are not churn), `capacity.ts` (`coachUtilisation` = delivered / weekly allowance per title × weeks; `venueOccupancy` = attendees / squad capacity), `funnel.ts` (furthest stage inferred per lead, step conversion), `catalog.ts` (report catalog + `financeSensitive`, period presets → `reportRange`, `ReportTable` + `reportCsv` (units in headers, formulas neutralised via `csvCell`), saved report + `ReportSchedule` model, `checkReportSchedule`, time-zone-aware `nextReportRun`, `describeSchedule`).
- **API** `packages/api/src/reports.ts` (`ReportsApi`, part of `AcademorixClient`), fixture `fixtures/reports.ts` (13 tests), hooks `react/reports.tsx`. **Derives, never copies**: registers / RSVPs / events / squads from the world, the ledger through commerce (`ledger.txns` + `sync`), leads through the CRM's own `adminLeads` (late-bound, so CRM permission applies too). Owns only saved reports + schedules. `ownerSnapshot()` feeds the Overview tiles and the mobile cards; money fields are `null` without `reports.finance`. `previewReportDigest` builds the per-recipient digest (re-checks the recipient's permission; `delivery: "waiting_on_provider"`).
- **iam**: `reports.view` (owner, admin, branch manager, finance, viewer), `reports.finance` (owner, admin, finance), `reports.export` (owner, admin, branch manager, finance). `iam/src/academorix/reports.test.ts`. Schedules only accept recipients whose role can open the report; CSV attachment only for recipients with `reports.export`.
- **Audit**: target types `report`, `report_schedule`; module `reports`; actions `report.exported` (access retention), `report.saved`, `report_schedule.saved`.
- **Emails**: `@academorix/emails` template `report-digest` (headline figures, first 5 rows, "and N more", CSV note, schedule line) + 2 tests. Sending waits on the Resend adapter (`ResendApiKey`, a human sets it).
- **Console** `components/dashboard/reports/`: `attendance-analytics-view.tsx` (`/attendance/analytics`: 6 stat tiles with delta vs previous period, weekly `AreaChart`, attendance-mix `PieChart`, breakdown `BarChart` + table with a Team / Coach / Athlete / Branch / Sport switcher, the drop-out risk list; drill-down drawer `/attendance/analytics/athletes/:id` with streaks, reasons, weekly rate, sessions), `reports-home-view.tsx` (`/reports`: catalog with finance reports locked + P&L link, Saved, Schedules; schedule drawer `/reports/schedules/new|:id` with a live digest preview), `report-view.tsx` (`/reports/:key`: filters branch / sport / team + period, highlights, chart, "Show as table", CSV export, print-to-PDF (A4 print stylesheet, only the report prints), Save, Schedule; `?saved=` loads a saved report), `report-charts.tsx`, `owner-kpis.tsx` (Pro `KPI` tiles on the Overview linking into the reports; the Overview hides its older duplicate attendance / collected / overdue tiles when the linked row shows). Revenue links to finance-ops' `/finance/overview` for the P&L instead of repeating it; occupancy links to `/facilities` for hours-based utilisation.
- **Mobile**: `components/reports/snapshot-cards.tsx` on coach Today (renders only with `useCan("reports.view")`): attendance, collections, arrears (finance roles), occupancy.
- Verified: domain 517 / api 306 / iam 80 / emails 12 tests green; console + mobile + web typecheck clean apart from `packages/audit/src/actions.ts` (another agent's in-progress target types) — `verify:fast` is red only on that and on `@academorix/backend` (dev-seed "you can't give medical.card.read", `people/core.ts`). Console pages checked in the browser as owner (analytics, drill-down, every report, schedule drawer, Overview).

**Follow-ups:** Encore `academy/reporting` sub-domain (read models over the owning services' events, a cron job for schedules, per-recipient permission re-check at send); Resend sending + CSV attachments; branch-scoped reports for a branch manager whose grant is below the tenant root; cross-region roll-up with FX into the reporting currency; per-staff session capacity from contracts (defaults are head coach 12 / coach 10 / assistant 8 a week); mobile QA of the snapshot cards on the simulator (not driven here); console i18n for report screens.

## Native rebuild — all native modules + real adapters (agent-native, 2026-09-28) ✅ built on the iPhone 17 Pro

- **Installed** (`npx expo install`, SDK 57 versions): expo-camera, expo-image-picker, expo-notifications, expo-device, expo-calendar, react-native-view-shot, @stripe/stripe-react-native, @shopify/react-native-skia, expo-local-authentication, expo-updates, @react-native-community/datetimepicker, expo-application, expo-file-system, expo-localization, posthog-react-native; JS-only react-native-qrcode-svg. **Security approval to review:** `@shopify/react-native-skia` added to `onlyBuiltDependencies` — its postinstall only copies the prebuilt xcframeworks from the `react-native-skia-apple-*` npm packages into `libs/` (no network); without it the pod has no Skia binaries.
- **app.json**: plugins for camera (QR scanner on, no microphone), image picker, calendar (write-only access, no reminders), Face ID, notifications, updates, localization, datetimepicker, Stripe (no merchant id → no Apple Pay entitlement yet). Family-friendly usage strings. Bundle id + scheme unchanged. `expo prebuild --platform ios` was needed to apply them (the earlier `expo run:ios` skipped prebuild because `ios/` existed; `ios/` is generated + gitignored).
- **Adapters:**
  - `lib/push.ts` — `PushAdapter` over expo-notifications (permission, device token with a `local-dev-…` fallback in dev, `sendTestNotification`); the primer fires a local test notification after "Turn on". No APNs key, no Expo push service.
  - `packages/identity/src/native` — `localAuthBiometricGate(LocalAuthentication)` (6 tests); `lib/biometrics.tsx` — prefs (unlock opt-in, payment re-auth on by default), `confirmWithBiometrics`, `BiometricLock` (cold start + back after 30 s; state per JS runtime so a remount can't drop the lock). Settings → Security & privacy (turning a lock on asks for Face ID first). Pay sheet + split pay re-auth before paying.
  - `lib/calendar.ts` + event detail "Add to my calendar" (upcoming, not cancelled).
  - Pickup QR: `pickupQrPayload` / `parsePickupQr` in `domain/safety/pickup.ts` (3 tests; the QR carries the code only); QR on `safety/code`; `components/safety/qr-scanner.tsx` (CameraView, permission states) on `safety/verify` replaces "coming soon".
  - `lib/media.ts` + `components/shared/photo-field.tsx` — take/choose photo, copied to `Documents/pending-uploads/`, local `file://` until storage exists; pickup person `photoRef`; document scan indexed by record in SecureStore (`academorix.pendingUploads`).
  - Player card share: snapshot of the SAFE card (`shareableCard` output, rendered off-screen) via view-shot; minors consent gate unchanged.
  - Stripe: `components/commerce/stripe-card-form.tsx` — native CardField + `createPaymentMethod` only when `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` starts with `pk_test_` (live keys refused); else the existing demo stub.
  - Skia: `components/studio/field-skia.tsx` draws the field layer; arrows draw on during playback; tokens stay Animated views. `BoardView renderer="svg"` (or `?renderer=svg` on the board screen) keeps the SVG fallback; web defaults to SVG.
  - Footbar OAuth: ephemeral `openAuthSessionAsync`, return URL from `Linking.createURL`.
  - Forms: `NativeFieldSlots.date` + `components/shared/native-date-field.tsx` (iOS compact picker / Android dialog, local-day ISO values, clear for optional); pickup person uses it.
  - Language switch: `Updates.reloadAsync()` (dev reload fallback).
  - PostHog: client only when `EXPO_PUBLIC_POSTHOG_KEY` is set (`EXPO_PUBLIC_POSTHOG_HOST` optional, EU default), `defaultOptIn: false`, autocapture/lifecycle/replay off; consent stored in SecureStore; native consent sheet `app/consent.tsx` (auto-asked once after sign-in when a key is set; Settings → Privacy choices).
- **QA (iPhone 17 Pro simulator, all passed unless noted):** Face ID (enrolled via `notifyutil`) — lock cover on cold start, no-match → retry, match → unlocks; Settings → Security & privacy toggles (turning one on asks for Face ID first); payment re-auth sheet ("Confirm payment of AED 94.50") before "Paying…"; push primer → iOS prompt → local banner "Notifications are on…"; "Add to my calendar" → write-only calendar prompt with our string → "Added to your calendar"; pickup-person "Choose photo" → Photos permission + crop → thumbnail "Kept on this phone…"; pickup code sheet shows the QR under the digits; verify pickup → "Scan QR code" → our pre-prompt → iOS camera prompt → scanner frame (simulator camera is black; decoding untested without a device); player card "Share card" → iOS share sheet with the PNG (Save Image worked); Studio board on Skia (stripes, markings, cones, dribble zig-zag, dashed run, pass arrows + heads, note text) and playback (tokens move, arrows draw on), `?renderer=svg` identical; pickup-person dates use the native date picker in a sheet (inline calendar, Done); Arabic switch → Arabic restart prompt → restart. **Limitation:** in a debug build the restart is a JS reload, which does not re-mirror native views — RTL appears after a cold launch (verified); release builds restart through `Updates.reloadAsync()` (not verifiable without a release build). Not QA'd: Stripe card field (no key set), PostHog/consent auto-prompt (no key set; `/consent` reachable from Settings), Footbar live auth session (fixtures are sandbox), Android. Left the simulator in English, Face ID unlock off, Fast Refresh on.
- **Not done / follow-ups:** Stripe PaymentSheet needs a SetupIntent client secret from payments (2C) — swap CardField for `initPaymentSheet` then; Apple Pay merchant id; Android image share (`expo-sharing`); storage upload of pending files; APNs key + server push; `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` / `EXPO_PUBLIC_POSTHOG_KEY` values (human); duplicate `react` (19.2.3 app vs 19.3.0 pulled via better-auth's peer from the web apps) is **not** safely dedupable — web apps pin 19.3.0, RN 0.86 requires 19.2.3; Metro's singleton resolver already keeps one copy in the bundle. The app has no icon asset (notification shows a blank icon). Metro on 8082 was restarted by agent-native (the earlier process had stopped): it now runs detached (`nohup npx expo start --port 8082 --dev-client`, log in the session scratchpad).

## Messaging, documents & e-signature, medical (agent-care, 2026-09-29) ✅ on fixtures

Nav: Communication → **Messages** (`/messages`, live), People → **Documents & forms** (`/documents`, live), Health & safeguarding → **Medical & clearances** (`/health/medical`, live). Demo: `reem@` (owner, on the DSL rota → message oversight; status-only medical), `hessa@` (front desk: verify / reject, send forms), **`noor@elite.academy` (new: medical staff, console role `medical`)**; mobile `sara@` / `khalid@` / `nadia@` (family), `omar@` / `lina@` (coach), `zain@` (athlete, 15).

- **Domain** (`packages/domain/src/`, 33 tests):
  - `messaging/threads.ts` over `safety/messaging.ts`: `planDirectThread` (staff + under-18 ⇒ first guardian copied, no guardian ⇒ refused, family ↔ family refused), `broadcastRecipients` (guardians of minors + adult athletes, never a minor directly), `checkCanPost` (broadcast replies go privately), `checkCanHide` (staff can't), `messageRetainUntil` (7y minor / 2y adult), `readReceipts` / `receiptSummary`, `unreadIn`, `messageIntents` (`messages.message`, not mandatory ⇒ quiet hours / digest apply — tested with `shouldDeliver`), `reportConcernSummary`.
  - `documents/`: `files.ts` (`StoredFile` slot — `local` object URL until storage, PDF / images ≤ 10 MB, SHA-256), `verification.ts` (`documentReviewState` pending / verified / rejected, `checkReviewDecision`, `validateRejectionReason`, `sortReviewQueue`), `reminders.ts` (`dueExpiryReminder` 30 / 14 / 7 / 0 once each, `expiryReminderIntents`), `signatures.ts` (templates + versions, `validateSignature` — typed name must match the account + drawn SVG path + agreement, `signingCanonical` → SHA-256 fingerprint, `checkCanSign`, validity / lapse).
  - `medical/medical.ts`: profile extension (immunisations, emergency plan, clinical notes), clearances (pre-participation 12 months / return-to-play closes an injury), `eligibilityClearance` → M2's `MedicalClearance`, `injuryStatus` (available / injured / cleared for 14 days), `medicalProfileAccess` (reuses safety's `medicalAccess` on-duty window: full / emergency / status / none; the profile needs the permission, never a role name), `profileForScope`.
  - Additive: ids `thr msg fil dtp sgr mcl inj`; `AthleteDocument.rejection?`; notification kinds `announcements.document_expiring | document_rejected | signature_requested`; `messages.message` deep-links to the thread.
- **iam**: `messages.send` / `.broadcast` / `.reply`, `messages.oversee` (restricted, DSL), `documents.templates.manage` / `.signatures.send` / `.sign`, `medical.status.read`, `medical.profile.read` / `.edit`, `medical.clearance.manage` (restricted — owner / admin never hold them). The `medical` role now opens the console (`console.access`, added to `CONSOLE_ROLE_KEYS`; the pinned CONSOLE_ROLES test was updated with that decision). Console resource policies `messages`, `medical`. `care.test.ts` pins it.
- **Audit**: targets `message_thread`, `message`, `document_template`, `signature_request`, `medical_profile`, `clearance`, `injury` (classified PII / special); modules `communication`, `medical`; actions `message_thread.created`, `message.sent|hidden|reported` (safeguarding retention), `document.rejected|file_attached`, `document_template.saved`, `signature_request.sent|signed|declined|cancelled`, `medical_profile.updated`, `clearance.recorded`, `injury.recorded`. Every medical read → `record.viewed` (no dedupe); message bodies never enter the chain.
- **API** (`packages/api/src/messaging.ts`, `documents.ts`, `medical.ts`, merged into `AcademorixClient`), fixtures `fixtures/messaging.ts`, `documents.ts`, `medical.ts` (19 tests), hooks `react/messaging.tsx` (`useMessageInbox`, `useMessageThread`, `useMessageContacts`, `useThreadPreview`, `useStartThread`, `useSendBroadcast`, `useSendMessage`, `useReplyPrivately`, `useHideMessage`, `useReportMessage`), `react/documents.tsx` (`useDocumentQueue`, `useRejectDocument`, `useAttachDocumentFile`, `useMyDocuments`, `useRunExpiryReminders`, templates + signature hooks), `react/medical.tsx` (`useMedicalRoster`, `useMedicalProfile` — `gcTime: 0`, `useTeamMedicalStatus`, `useUpdateMedicalProfile`, `useRecordClearance`, `useRecordInjury`).
  - Owns nothing of other modules: reports go through safety's `raiseConcern` (late-bound; athletes may now raise a concern about themselves), verify through M2's `verifyDocument`, the card part of the profile through safety (`medicalCardOf` / `setMedicalCard` / `appendAccessLog` added to the safety module's return), eligibility through `world.medicalClearance` (seed mirrors it, so nothing else moved), Studio through a late-bound `medicalStatus` (injured ⇒ `unavailable` with the label; `StudioPlayer.medicalStatus`).
  - **M2 document reject** (`rejectDocument`, reason → family push, audited); editing / verifying / attaching a file clears it. **Front desk**: approvals "Decline" on a document now calls it, and rejected records leave the inbox.
- **Console** (`components/dashboard/care/`): `messages-view.tsx` (canvas, thread list + conversation, members with "copied" chips, attachments via `fileToDraft` — object URL + SHA-256 in the browser, Report → NotePrompt, DSL "Oversight" view, New message drawer with the guardian-copy preview and team broadcast), `documents-view.tsx` (stat tiles; tabs Verification queue / Expiring (+ "Send reminders now") / Signatures (send drawer, detail drawer with SVG signature + fingerprint + text) / Templates (versioned editor)), `medical-view.tsx` (status roster, clinical columns for medical staff, profile drawer with stacked Record clearance / Record injury / Edit profile), `kit.tsx` (`useCareCan`, pills, web `SignaturePad`). Checked on the running dev server as owner (messages oversight, documents queue, medical status + locked drawer).
- **Mobile**: `app/messages/{index,[id],new}.tsx` (inbox with unread filter, thread bubbles with receipts, long-press Hide / Report, private reply to broadcasts, attachments through `expo-image-picker` loaded lazily), `app/documents/index.tsx` (forms to sign + per-child records, "Upload a new copy" on a returned record), `app/documents/sign/[id].tsx` (text, typed name, `components/care/signature-pad.tsx` — PanResponder → react-native-svg path, fingerprint, decline), `app/medical/[athleteId].tsx` (status + clearance words, emergency window banner, plan / card / immunisations / clearances), `app/medical/team.tsx` (coach team status); `components/care/care-links.tsx` in the shared Me / Family tab (Messages for every persona, Documents & forms + each child's medical profile for families, Team medical status for coaches); `_layout` screens + `mobile.header.*` keys (en / ar). Not yet QA'd on the simulator.
- **Follow-ups:** object storage + signed URLs for file slots and a rendered signed PDF; Encore `messaging` / `documents` services and `medical` with its own database (checklist §7); realtime thread streaming (`api.streamOut`) instead of polling; required-at-registration waivers feeding M2 eligibility; mapping safety incidents / RTP plans to medical injuries; iam `check()` with relationship objects to replace the inline coach / guardian checks; mobile simulator QA; the three `react/*.tsx` hook files carry the same `import(no-cycle)` finding as the other hook files.

## QA automation — Playwright + Maestro (agent-qa, 2026-09-29) — 2B-10

- [x] **`tests/e2e`** (`@academorix/e2e`, new workspace glob `tests/*`): one Playwright package for both web apps. Projects `console-setup` (signs `reem@` / `hessa@` in through the UI once → `.auth/*.json`), `console` (1440px), `console-mobile` (375px), `landing`. It starts its own servers — console `vite build` into `tests/e2e/.cache/console` + `vite preview` on **:4200** (`E2E_CONSOLE_DEV=1` → `vite` on :4201), landing `next build` + `next start` on **:4100** with `NEXT_DIST_DIR=.next-e2e` (new opt-in line in `apps/web/next.config.mjs`; `.next-e2e/` ignored; the build adds `.next-e2e/types` to `apps/web/tsconfig.json`), `SANITY_DISABLED=1`, `RESEND_API_KEY=""`. Never touches :3100 / :3200. `E2E_ONLY=console|landing` starts one server.
- [x] Support: `support/fixtures.ts` (`persona` option, `go()` = SPA navigation so the in-memory fixture keeps writes, auto-fail on uncaught page errors), `console-auth.ts` (identifier → academy → method page object), `clock.ts` (`pinClock` → Mon 28 Sep 2026 09:00 Dubai; the fixture world is generated from "now"), `ui.ts` (HeroUI helpers: `setChecked` via focus + Space, `choose`, `fillDate`, `commitFlow` reads the review step's “press …” label), `a11y.ts` (axe WCAG 2.2 AA, writes `test-results/a11y/*.json`, report only), `landing.ts` (`mockForms` intercepts `/api/forms/*`, `openLanding` waits for hydration). Selectors are roles / labels; the schedule grid uses HeroUI Pro's own `data-date` / `data-slot-index` / `data-session-id` (no `data-testid` added).
- [x] Console journeys (all green): sign-in (password, empty password, magic link, `?next=`, unknown email, coach + parent refused, redirect); register athlete (6 steps + stacked guardian drawer + eligibility + first invoice → commit); transfer request → approve → complete; bulk archive with reason; schedule create (8 steps) · drag onto a clash (live "Can't drop here" chip + blocked dialog) · drag onto a free slot (moved) · map view; refund request (over threshold, requester can't decide) → approve a queued one; wallet credit; announcement to one team; settings discard / save bar; DSL queue (reem@) vs restricted state (hessa@); Users & access explain + grant; audit log shows settings + wallet events; front-desk check-in (hessa@); drawers stack / Escape / dirty guard; ⌘K; notification bell; 375px smoke on 10 pages; axe on 13 pages.
- [x] Landing journeys (all green): mega menu by keyboard (Enter / Tab / Escape returns focus), link navigation, `/ar` + `/ar/pricing` RTL, pricing estimator (keyboard sliders, extra branches, currency, annual toggle, quote link), demo form (inline errors, invalid email, success, server failure) and AI waitlist, robots / sitemap (hreflang) / JSON-LD + canonical; axe on 6 pages.
- [x] CI: `e2e` job in `.github/workflows/verify.yml` (Chromium cached by Playwright version, report + traces uploaded). Root scripts `pnpm e2e`, `e2e:console`, `e2e:landing`, `e2e:mobile`.
- [~] **Maestro** `apps/mobile/.maestro/` — `family.yaml` (sara@: RSVP Going, open invoice), `coach.yaml` (lina@: take attendance → submit, Session safety), `athlete.yaml` (zain@: Progress → player card), shared `subflows/launch.yaml` (clear state + keychain, connect the dev client to :8082) and `sign-in.yaml`. Run: `pnpm e2e:mobile` (iPhone 17 Pro `BA001E30…` only). **Not green yet:** the installed dev client red-boxes with "Native module NativeRNFBTurboApp is not registered" — the JS needs the native rebuild (agent-native). Re-run after it.
- [x] Fixed: notification bell was a `Button` inside `Popover.Trigger` (two nested `role=button`s, axe `nested-interactive` on every page) → the Button is the trigger (`notifications/bell.tsx`).
- **Bugs / findings (not fixed — owners):**
  - Access grants (Settings → Users & access) live only in the console's `accessStore`: not written to the audit log, not enforced server-side. Pinned as an expected failure in `access-safety.spec.ts` ("a new access grant is audited").
  - Audit "Record" column shows a raw id: "Settings · scp_org_sport:general".
  - Refunds grid row actions are named with a raw ISO timestamp ("Actions for 2026-09-26T12:00:00.000Z").
  - Same nested-button pattern (`Popover.Trigger` wrapping `Button`) remains in `athletes-view.tsx`, `layout/page-shell.tsx`, `flows/inline-edit.tsx`, `reports/report-view.tsx`.
  - axe (report only): settings sidebar tooltip triggers without a name (`aria-command-name`, 18 per settings page); schedule `aria-valid-attr-value` on the Week tab, today's date header contrast, time grid not keyboard-scrollable; overview KPI links break `dt`/`dd` in a `dl` (`dlitem`); landing `/demo` 3 contrast failures.
  - Landing "Sign in" links to `http://localhost:3200` in a production build when the console URL env is unset.
  - Landing form errors announce via `role=status` (polite); an `alert` would be expected for a failed submit.

## People service — athletes, guardians, documents, transfers + enrollment / CRM (agent-be-people, 2026-09-29) — Encore
- [x] `services/people`: 17 tables (16 tenant-owned, RLS ENABLE + FORCE; `sweep_schedule` global by design), MikroORM entities, `scope-changed` subscription. Endpoints in `services/people/README.md`; wire types checked against the `@academorix/api` contract (25 lines in `lib/contracts.test.ts`).
- [x] Athletes: console list (filters + cursor) / page / mobile profile / timeline, atomic create (athlete + guardians + consents + documents + enrollment → `athlete-registered` for commerce's first membership + invoice), edit, lifecycle, bulk, CSV import (dry run), archive. Guardians (link by email reusing the identity account, primary + renumber, last-guardian / payer guards), consents (latest decision wins), preferences, documents (masked numbers, verify / reject), enrollments, transfers (request → approve → complete; auto-complete in the sweep), eligibility + transfer previews, family reads (children + household).
- [x] Enrollment / CRM: leads + activities + consent-aware messaging, trials, registrations (family app, public link — no sign-in by design), review (accept via the create flow / waitlist / decline / withdraw), waitlists with priority, offers with deadlines, cron `people-enrollment-sweep` (5m).
- [x] Tests: isolation, migrations, and the fixture tests ported (athletes, enrollment, archive).
- [ ] Structure publishes team / season / window events → replace `people.syncTeam` (today an internal upsert); scheduling publishes trial sessions → replace `people.syncTrialSession`.
- [ ] iam subscribes to `guardian-linked` (grant / revoke the guardian role); commerce reports the first invoice back (offer `payLink`, registration `result.invoiceId`); medical owns clearance (eligibility shows "unknown"); academy document requirements from settings (default requirements today).
- [ ] Rate-limit the public registration endpoints (per IP / tenant).


## HTTP client + app swap (agent-be-client, 2026-09-29) — 2C-3

- [x] **Generated client:** `pnpm gen:client` (turbo → `services/scripts/gen-client.mjs`) writes `packages/api/src/generated/encore-client.ts` (Encore TS client; the per-machine app slug normalised to `academorix` so the file is identical everywhere). `pnpm gen:client:check` fails when it is stale — `api-client` job in `.github/workflows/verify.yml` (installs the Encore CLI, no secrets). Lint / format ignore `**/generated/**`.
- [x] **`@academorix/api/http`** (own subpath — fixture builds never bundle it): `createHttpClient({ baseURL, auth, fetch, fixture, scopePath, services })` implements `AcademorixClient` per method from the map in `src/http/routes.ts` (95 methods mapped): mapped + service switched on → the generated client; otherwise → the fixture, signed in as the same person (the "fixture shadow": `GET /auth/get-session` → email → `fixture.signIn`; `me()` takes the real tenant + memberships). Idempotency-Key from each write's `idempotencyKey`; `X-Scope-Path` from the active scope; `HttpApiError` (contract code + Encore code + status, `details.fields` → field errors); 429 / 503 retried with backoff + `Retry-After`; 401 → one bearer refresh; cursor helpers (`collectAll`, `pages`, `clampLimit`). `routes.fit.ts` pins every mapped method's contract result against its wire type at typecheck (drift = a type error).
- [x] **Why "ready":** a service is switched on only when its reads are mapped too — reading athletes from the fixture and enrolling over http would send fixture ids to the real database. Default on: `tenancy`, `identity`, `audit`. `VITE_API_SERVICES` / `EXPO_PUBLIC_API_SERVICES` (`all` or a list) widen it for testing.
- [x] **Console:** `VITE_API_MODE=http` + `VITE_API_URL` → `src/lib/live.ts` (lazy, top-level `await import`): Better Auth cookie session (`createWebIdentityClient`, `credentials: include`) + the http client with the console's `activeScope`. `console-session.tsx`: `signedIn` state (`session() !== null`) replaces "null token = signed out"; sign-out also drops the fixture shadow. `:3200` added to `encore.app` CORS and Better Auth's local trusted origins.
- [x] **Mobile:** `EXPO_PUBLIC_API_MODE=http` + `EXPO_PUBLIC_API_URL` → `lib/live.ts` (required only in that mode): `createNativeIdentityClient` (bearer session token in SecureStore, same key) + `jwtBearerAuth` (new in `@academorix/identity/native`: short-lived JWT from `GET /auth/token`, cached to exp − 60s, refreshed on 401, dropped on tenant switch, rotated session tokens written back). Sign-in shows a password field in http mode.
- [x] Default stays **fixture** everywhere (`resolveApiMode`: anything but `http` + a URL is fixture). How to run against `encore run`: `services/README.md` → "Frontends against the local backend".
- [x] **Coverage:** `pnpm api:coverage` (`--markdown` prints the table below, `--services=all`, `--json`).
- [x] Tests: `packages/api/src/http/client.test.ts` (24, mock fetch: cookie + scope header, idempotency header, path / query / cursor, envelopes, bearer refresh + rotation + invalidate, retries, error mapping, fixture fallback + shadow, coverage, pagination, mode), `packages/identity/src/native/jwt-bearer.test.ts` (4). `turbo run typecheck test` green for every member except `@academorix/backend#test` (see blockers).
- [!] **Smoke test written, not run:** `pnpm --filter @academorix/api smoke:http` starts `encore run --port=4300`, seeds, signs in as the seeded owner (Better Auth, bearer), switches tenant, calls `tenancy` / `auditLog` over http and `me` / `adminTeams` through the shadow. Blocked now by (a) `ACADEMORIX_DEMO_PASSWORD` not set in the agent shell (a human sets it) and (b) the Encore parser failing on in-flight work: `services/wearables/epts.ts:354` (`maxRetries: MAX_ATTEMPTS` must be an integer literal) and `packages/domain/src/ids.ts:205` (template-literal `Id<K>` reaching a wire type). The same errors block `gen:client` regeneration and `@academorix/backend#test`; the committed client predates them.
- [ ] Per backend agent landing endpoints: regenerate, map the method (one entry in `routes.ts`), switch the service on once its reads are mapped (`DEFAULT_HTTP_SERVICES`), rerun `pnpm api:coverage --markdown` and replace the table. Endpoints that exist but whose wire differs from the contract today (not mapped): the list / detail reads of commerce, scheduling (`events`, `event`, `scheduleBoard`, `respondRsvp`), attendance, finance pay runs, facilities, people `athleteTimeline` / `createAthlete`, and `submitPublicRegistration` (tenant in the path).
- [ ] Missing for a fully live session: an identity `GET /me` (personas, grants, console role) — `me()` is fixture-backed; `renameAccount`, `scopeSettings` endpoints; 2FA / magic link in http mode (the console's demo outbox is fixture-only).

### API coverage (`pnpm api:coverage --markdown`, 2026-09-29)

**14 http (3.4%) · 81 ready (20.0%) · 311 fixture · 406 contract methods.** Switched on: tenancy, identity, audit.

| Service | http | ready (mapped, service still on fixture) |
| --- | --- | --- |
| audit | 4: `auditLog`, `recordHistory`, `revealAuditEvent`, `verifyAuditChain` | 0: — |
| commerce | 0: — | 22: `acceptDisputes`, `addDisputeEvidence`, `addPaymentMethod`, `adminWallet`, `advanceReturns`, `cancelPaymentPlans`, `createCase`, `createPaymentPlan`, `decideRefunds`, `issueRefund`, `openCase`, `paymentQuote`, `replyToCase`, `requestRefund`, `requestReturn`, `setDiscountsActive`, `submitDisputeEvidence`, `transitionOrders`, `updateCase`, `upsertDiscount`, `wallet`, `zatcaPreview` |
| facilities | 0: — | 11: `addFacilityBlock`, `bookFacility`, `bookableFacilities`, `cancelFacilityBooking`, `cancelMyFacilityBooking`, `createFacilityBooking`, `facilityDay`, `facilityUtilisation`, `previewFacilityBooking`, `removeFacilityBlock`, `updateFacility` |
| finance | 0: — | 3: `decideExpenses`, `payExpenses`, `saveVendor` |
| identity | 1: `switchTenant` | 0: — |
| people | 0: — | 36: `addDocument`, `bookTrial`, `bulkUpdateAthletes`, `completeTransfer`, `createLead`, `decideRegistration`, `decideTransfer`, `endEnrollment`, `enrollAthlete`, `extendOffer`, `family`, `familyEnrollment`, `importAthletes`, `joinWaitlist`, `logLeadActivity`, `messageLeads`, `moveLead`, `recordTrial`, `registrationOptions`, `rejectDocument`, `removeFromWaitlist`, `removeGuardianLink`, `requestTransfer`, `respondOffer`, `runWaitlist`, `sendOffer`, `setAthleteStatus`, `setConsents`, `setGuardianPreferences`, `submitRegistration`, `updateAthlete`, `updateDocument`, `updateLead`, `upsertGuardianLink`, `verifyDocument`, `withdrawOffer` |
| scheduling | 0: — | 9: `calendarFeeds`, `cancelSession`, `chaseRsvps`, `createCalendarFeed`, `createSessions`, `moveSession`, `previewSessionDraft`, `previewSessionMove`, `revokeCalendarFeed` |
| tenancy | 9: `account`, `accountAcademies`, `businessEntities`, `createBusinessEntity`, `saveScopeNode`, `setBusinessEntityStatus`, `setScopeLevels`, `tenancy`, `updateBusinessEntity` | 0: — |

## Backend integrations — Footbar, calendar sync, Global ID (agent-be-integrations, 2026-09-29) ✅ tests green

- [x] **`services/wearables`** (Footbar). Endpoints:
  - `GET /wearables/footbar/status/:athleteId`
  - `POST /wearables/footbar/connect`, which records the consent and returns an S256 authorize URL
  - `GET /integrations/footbar/callback` (public https callback, then a 302 to `academorix://integrations/footbar/connected?state=…`)
  - `POST /wearables/footbar/confirm`
  - `POST /wearables/footbar/disconnect` (purges tokens; `keepImported`)
  - `GET /wearables/sessions`, `GET /wearables/sessions/:id`
  - `GET /wearables/teams/:teamId/load`, `GET /wearables/events/:eventId/load`
  - `POST /wearables/epts/quote`, `POST /wearables/epts/fetch`, `GET /wearables/epts/timeline/:wearableSessionId`
  - `GET /wearables/footbar-integration`
  - `POST /integrations/footbar/webhook/:token`: raw, unsigned, compared against the path token, deduped, queued

  Internal queues: `footbar-webhook-received` (re-fetch worker) and `epts-job-requested` (EPTS job; 503 / 429 redeliver with backoff). The tracking aggregate is kept once billed, so a retry never bills twice.
  Tests: 23, on recorded fixtures (fake tokens, zero network).
- [x] **`services/calendar-sync`**. Endpoints:
  - `GET /calendar-sync/connections`
  - `POST /calendar-sync/connect | settings | sync | disconnect`
  - `GET /integrations/calendar/{google,microsoft}/callback` (public)
  - `POST /integrations/calendar/{google,microsoft}/notify` (public; channel token / clientState checked by hash; Graph `validationToken` echoed)
  - internal `POST /internal/calendar-sync/staff-links` (a user ↔ staff feed)
  - internal `POST /internal/calendar-sync/renew-channels`, with cron `calendar-sync-renew-channels` (1h)

  Reads are times only (Google `fields=`, Graph `$select=`; any titles are dropped in the parser). Busy blocks go to `scheduling.replaceBusyBlocks`, and sessions are written into coaches' calendars from `session-changed`. ICS feeds stay in scheduling.
  Tests: 17, on recorded payloads.
- [x] **`services/person-registry`** (Global ID). Its own database with no tenant RLS; it holds the ID, a DOB hash and the home pointer.
  - Endpoints:
    - `POST /person-registry/persons`
    - `POST /person-registry/lookup` (`{found}` only; 10 lookups per hour per caller, counted in the cache; logged with the last 4 characters)
    - `POST /person-registry/link-requests`
    - `GET …/link-requests/sent | received`
    - `POST …/link-requests/:id/decide` (the family only: a guardian of the child, or the athlete themselves)
    - `POST …/link-requests/:id/end`
    - cron `person-registry-link-expiry` (daily)
  - Every step is audited.
  - 🔒 `PERSON_REGISTRY_ENABLED` defaults to false (blocked on the data-residency decision). While it is off, endpoints answer `failed_precondition`; tests always run with it on.
  - Tests: 10.
- [x] Shared additions:
  - `services/lib/token-crypto.ts`: an AES-256-GCM keyring (`<kid>:<key>` entries, where the first encrypts), plus PKCE, hashing and constant-time compare
  - `services/lib/system-audit.ts`
  - audit catalog: targets `wearable_connection`, `epts_request`, `calendar_connection`, `global_person`, and their actions
- [ ] Open:
  - the notifications subscriber for `wearable-connection-changed`
  - the development subscriber for `wearable-session-imported` (agent-be-growth)
  - the money subscriber for `wearable-cost-incurred` (agent-be-money)
  - the staff owner feeding `syncStaffLinks`
  - wiring the `@academorix/api` http adapter to these endpoints
  - pinning the first real EPTS response as a fixture

## Growth backend — development, competition, reports (agent-be-growth, 2026-09-29) ✅ `encore test` green

Three Encore services, ported from the fixture adapters (`packages/api/src/fixtures/{development,competition,reports}.ts`, the athletes' attribute / card cases and the wearables suggestion queue) onto MikroORM + Postgres (RLS ENABLE + FORCE on every tenant table), with read models fed by the owners' events.

- [x] **`services/development`** — player card (current values per placement, append-only `assessments`, card history per season, tier evolution), `saveAssessment` (`playercard.assess`: owner / admin / the team's coaches; optimistic `version`), performance tests (bulk atomic grid, coded norms, PB detection, trends), the **suggestion queue** (PB, gala, wearable — `decidePbSuggestion`; approval only pre-fills `suggested`, the next saved assessment applies it), pathways (`promoteAthlete` → `people.requestTransfer`), scouting (restricted, `canReadScoutingNote` on every read, bodies never audited; trial invite → `people.createLead` when allowed), awards + certificates (progressions forward only, once per period, the minors photo-consent rule, first name only). Events: publishes `card-updated`, `award-issued`; consumes people, attendance, wearables. 30 tests.
- [x] **`services/competition`** — competitions + generated fixtures (round robin, seeded cup brackets with the next round drawn once decided, gala sessions), results validated by the sport (`validateResult`, scorers ≤ score, optimistic lock), standings on read, gala times → `development.recordGalaTimes` → PBs + card suggestions; `fixture-changed` for scheduling's match events + `linkFixtureEvent` back. 14 tests.
- [x] **`services/reports`** — attendance analytics, athlete drill-down, revenue / arrears (`reports.finance`), retention, coach utilisation, occupancy, funnel, owner snapshot, CSV export (audited), saved reports, schedules (recipients checked in iam), **cron `reports-digests` (15 min)** → `report-digest-requested` per recipient (re-checked at send, computed over the recipient's grants). Branch managers get branch-scoped reports. 20 tests.
- [x] Contract drift: `services/lib/contracts-growth.test.ts` (21 wire types vs `@academorix/api`). Ids: `assessment` (`asm`), `savedReport` (`srp`), `reportSchedule` (`rsc`); audit action `assessment.recorded`.
- **Follow-ups / asks:** people mirrors `card-updated` onto `enrollments.attributes` and sends `gender` / photo consent / the athlete's own user through `development.syncAthlete` (not in `athlete-registered`); teams reach development / competition / reports through their `syncTeam` until structure publishes team events; scheduling consumes `fixture-changed`; notifications consumes `report-digest-requested`, `award-issued`; attendance / session / lead event fields above.

## Care services on Encore — safety, medical, messaging, files, documents (agent-be-care, 2026-09-29) ✅ `encore test` green (63 tests incl. lib contracts)

- **safety** (`services/safety`): pickup authorisations (guardians' own rows kept in sync) + one-time codes stored as HMAC-SHA-256 only (`PickupCodePepper`; fixed dev key in local / test), single use, expiry; gate decision (`decidePickup`) with unknown ⇒ blocked + `safety-alert` + mandatory intents to the lead / DSL rota and guardians; session timeline; consent center (append-only history); access log (append-only; safeguarding reads hidden from families; medical reads arrive via `medical-accessed`); safeguarding cases in their own table behind a RESTRICTIVE RLS policy opened only after the rota check; credentials + cron `safety-credential-expiry` (reminders 30/14/7/0, assignment blocking); ratio rules (pushed to scheduling's read model; internal `ratioCheck`, `staffClearance`); graduated autonomy; incidents + RTP (+ clinician clearance); emergency broadcast + roll-call (+ optional session cancel through scheduling). Care read model + `careContext` / `relations` for the other care services.
- **medical** (`services/medical`, own `SQLDatabase`): card, profile, clinical notes (RESTRICTIVE RLS), clearances (append-only), injuries; access per `medicalProfileAccess` (guardian / medical staff / on-duty coach window / status); every read `record.viewed`; `medical-status-changed`, `medical-accessed`.
- **messaging** (`services/messaging`): guardian auto-copy, no family ↔ family, no staff delete (DB trigger refuses UPDATE and early DELETE), broadcasts + private replies, receipts, oversight (DSL, logged), report → `safety.raiseConcern`, cron `messaging-retention` (7y / 2y).
- **files** (`services/files`): private `care-files` bucket, signed upload (15 min) / download (5 min) URLs, PDF / image ≤ 10 MB, completion check (size), virus-scan hook placeholder (`file-uploaded` → marks clean).
- **documents** (`services/documents`): review queue over `people.document-changed`, reject through people, file slots, cron `documents-expiry-reminders`, versioned templates (append-only versions), immutable hash-bound signatures.
- Shared (additive): ids `pka pkc pke cns crd inc sgc emb alg`; audit targets `pickup_event`, `file` + actions `pickup_code.issued|cancelled`, `pickup.verified`, `incident.signed_off|rtp_updated`, `emergency.closed`, `credential.expired`, `file.uploaded|scanned`, `message.purged`; `lib/contracts.test.ts` care block (23 fits); root `AGENTS.md` PII row; `services/README.md` events + `PickupCodePepper`.
- **Follow-ups:** people / iam to feed `syncStaff` + `syncDslRota`; eligibility + Studio to consume `medical-status-changed`; clients send `fileIds` for attachments (the contract still has local `FileDraft`s); a scanning provider; rendered signed PDFs; realtime threads; `medical_sharing` consent is shown to coaches but not yet enforced on the on-duty window (fixture parity).

## 100% of landing content in Sanity + Arabic for every document (agent-sanity-100) — 2026-09-29

No dataset writes, no deploys, nothing committed. Live dataset read (public API) to confirm the 50 docs still match the snapshot (all `_updatedAt` = import time).

- [x] **Pricing teaser** — `components/marketing/pricing-data.ts` is now `getPlanSummaries(locale)` over `getPage("page", "pricing", locale)`; `LocalizedDocPage` loads it (only when the page has a `pricingTeaser`) and passes `site.plans` to the section. No document uses `pricingTeaser` today; the plumbing is ready for one.
- [x] **Site copy → `siteSettings`** (TS `content/schema/site.ts`, Studio `schemaTypes/documents/site-settings.ts`, five field groups): SEO defaults (default title, Organization / SoftwareApplication JSON-LD), contact (`hello@academorix.com`; phone/address optional, not invented), social links (empty — none exist yet), footer (tagline, motto, `© {year}` line), chrome (skip link, menu / theme / language labels, "new" badge word, menu footer line), notices (translation pending; legal draft), consent banner (new optional `copy` prop on `@academorix/analytics` `ConsentBanner`, defaults unchanged for the console), 404 page, form copy for demo / waitlist / DPA (labels, placeholders, options with fixed ids, validation + server messages, success copy), and ~150 component labels (pricing units/templates, sport grid/switcher, charts, ROI, sport pages, safety/AI illustrations, store badges, verdicts). `{token}` templates are filled by `lib/marketing/copy.ts`. Client components read it via `SiteCopyProvider` (RootShell); sections via `SectionProps.site`.
- [x] **Page-level copy → sections**: `appShowcase.slides` + `carouselLabel`; `/solutions` is now a `page` document (`page-solutions`: hero + two new `solutionIndex` sections) instead of a coded route; OG cards read their document (no hard-coded OG text); the sitemap drops its hard-coded `/solutions`. Server field errors are shown with the CMS message. Deleted `lib/i18n/ui.ts`, `content/ar.ts`, `routes/solutions-index.tsx`. New per-locale `not-found.tsx` + `[...missing]` catch-all.
- [x] **Guardrail** — `apps/web/scripts/content-boundary.test.mjs` (`pnpm --filter @academorix/web test`, part of `verify:fast`) fails if anything outside `lib/marketing/content/` (or the Studio seed) imports `content/local`, `content/docs/*`, `content/navigation` or `content/ar/*`. `local.ts` / loader document the snapshot as a build-time fallback; every fallback logs `[content] fallback: …` once per key in production.
- [x] **Arabic** — dictionaries `content/ar/*.ts` (2,323 strings + 71 title marks, MSA / Gulf, Western digits, product names / prices / URLs kept) applied by `ar/translate.ts` (technical keys skipped). Seed writes `seed/landing-ar-full.ndjson`: 45 AR docs (14 page, 7 sport, 10 solution, 8 resource, 4 legal, `navigation-ar`, `siteSettings-ar`; ids `<type>-<slug>-ar`, matching the existing 4) + 43 `translation.metadata` (v6 shape). Legal AR = `translationPending` + noindex + "Draft translation — the English version prevails" notice; no other AR doc is pending. The loader uses the same drafts while the dataset lacks an AR doc (pending only if a string is missing).
- [x] **Seed checks** (`pnpm --filter @academorix/studio test` = `seed --check`, in `verify:fast`): schema conformance, Studio validation rules offline (`scripts/validate.ts`: required / min / max / regex / custom), Arabic completeness + no conflicting entries + titleMark ⊂ title, and a GROQ-projection → `normalize.ts` round-trip for every EN and AR doc. Warnings only: 4 EN (and 2 AR) meta descriptions > 180 chars (pre-existing).
- [x] **English seed** — `seed/landing.ndjson` (45, adds `page-solutions`) + `seed/landing-en-replace.ndjson` (`siteSettings-en`, `page-home` — changed since the first import). Typegen regenerated.
- [x] **Verify** — web build ✓ with Sanity reachable and with `SANITY_DISABLED=1` (118 pages each); `/`, `/pricing`, `/ar`, `/ar/pricing`, `/ar/sports/football`, `/ar/solutions/academy-owners`, `/ar/safety` 200 on :3100 with `dir="rtl"` on `/ar*`; web + studio + analytics typecheck/test ✓; oxlint 0 errors; Studio build ✓.
- [ ] 🔒 **Human, in order** (from `apps/studio`, after `npx sanity login`): `npx sanity dataset export production production-backup.tar.gz --overwrite` → `npx sanity migration run translation-metadata-language-field --no-dry-run` → `npx sanity dataset import seed/landing.ndjson production --missing` → `npx sanity dataset import seed/landing-en-replace.ndjson production --replace` → `npx sanity dataset import seed/landing-ar-full.ndjson production --replace`.
- [ ] Not moved (code by design / follow-ups): device-mockup sample text inside `*/mockups/*`, `phone.tsx`, `day-timeline` cards, `tracker.tsx`, `rtl-demo.tsx`, hero art (illustrations); player-card layout labels (`player-card.tsx`, `sport-cards.ts`, allowed code); sport registry terminology / attribute names (`@academorix/domain`, English on `/ar` — belongs in `@academorix/i18n`); email subjects in `lib/forms/deliver.ts` (team-facing) and API route messages. `[slug]` OG cards keep `alt = "Academorix"` so they stay prerendered. The 404 renders client-side inside the locale layout (Next's multiple-root-layout behaviour; `global-not-found` would fix it). Arabic OG images still need an Arabic font. After the import, clear `REPLACE_EN` in `scripts/seed.ts`.
