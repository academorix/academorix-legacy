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
