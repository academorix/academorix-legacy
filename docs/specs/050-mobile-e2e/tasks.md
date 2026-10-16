# Implementation Plan

## Overview

This plan makes the mobile app testable end to end, fixes the known defects behind a test that
proves each fix, and wires the suite into CI as a release gate.

**Ordering.** Wave 0 is everything with no dependency: generators, scanners, seed fixes, the
decisions only a human can make, and the module-map fix. Wave 1 adds `testID`s and the
small, isolated UI fixes (they touch disjoint files, so five agents can run in parallel). Wave 2
rewires the existing flows and lands the session-isolation and i18n fixes. Wave 3 runs and
stabilises the journeys, which needs the seed (wave 0), the `testID`s (wave 1) and the sign-out
fix (wave 2) to go green. Waves 4–5 add visual baselines, account deletion, offline, push and
performance. Wave 6 changes the release runbook once the suite is trustworthy.

**Owners.** **Claude** — design-bearing code or anything touching session, payments, i18n
infrastructure, CI. **GLM** — mechanical, pattern-following edits (adding `testID`s, moving
literals into catalogues, deleting stale flows), reviewed by Claude. **Human** — decisions,
secrets, translation review, and every check that needs a physical device or Split View.

**Rules for every task.** No simulator or build is assumed free: a task that must run Maestro
says so in **Verify** and is scheduled by the human running the simulators. No password, key or
token is written anywhere (`-e DEMO_PASSWORD` only). Stage explicit paths. `pnpm --filter
@academorix/mobile typecheck` and `lint` stay green.

**Already done in the PR that adds this spec:** the inventory and matrix in design.md (generated
from the source, to be replaced by task 1.1's script), and **scaffolds** (written, not run) of
`subflows/sign-in-email.yaml`, `subflows/skip-onboarding.yaml`, `subflows/sign-out-persona.yaml`
and journeys J1–J6.

**Counts.** 83 leaf tasks (Claude-led 55 — of which 3 end in a human device check —, GLM 16,
Human 12), 5 checkpoints, 7 waves (0–6). All 74 acceptance criteria in requirements.md are
referenced by at least one `_Requirements:_` trailer, and no trailer points at a criterion that
does not exist.

## Tasks

- [ ] 1. Route inventory
  - [ ] 1.1 Write `apps/mobile/scripts/check-route-inventory.mjs`: walk `apps/mobile/app` (skip `_layout.tsx`, `+*.tsx`), follow `@/` imports three levels into `components/` to collect `@academorix/api/react` hooks, classify mutation hooks, map each route through `lib/modules.ts` + `MODULE_FLAGS`, and emit `docs/specs/050-mobile-e2e/inventory.generated.md`; `--check` exits 1 when the committed file differs. Port the logic used to build design.md's tables.
    - Owner: Claude · Files: `apps/mobile/scripts/check-route-inventory.mjs`, `docs/specs/050-mobile-e2e/inventory.generated.md`, `apps/mobile/package.json` (`"inventory": "node scripts/check-route-inventory.mjs"`)
    - Acceptance: 102 rows today; adding a dummy `app/x.tsx` makes `--check` fail with the route named.
    - Verify: `pnpm --filter @academorix/mobile inventory -- --check`
      _Requirements: 1.1, 1.2, 1.3, 1.4_
  - [ ] 1.2 Run the inventory check in `.github/workflows/verify.yml` (mobile job) and in `pnpm verify`.
    - Owner: GLM · Files: `.github/workflows/verify.yml`, `apps/mobile/package.json` (`verify` script)
    - Acceptance: CI fails on a PR that adds a route without regenerating the inventory.
    - Verify: push a throw-away branch with a dummy route; job red; remove; green.
      _Requirements: 1.3_

- [ ] 2. Phone and tablet layout
  - [ ] 2.1 Land the in-flight tablet Auth Frame PR and extend the same centred frame (max 560 pt, `breakpointFor` ≥ medium) to `app/forgot-password.tsx` and `app/onboarding.tsx`.
    - Owner: Claude · Files: `app/sign-in.tsx`, `app/forgot-password.tsx`, `app/onboarding.tsx`, `components/auth/*`
    - Acceptance: on iPad Pro 13" portrait and landscape the form is ≤ 560 pt wide and centred; iPhone unchanged.
    - Verify: J1 screenshots `signin-*` on tablet; `lib/layout.test.ts` case for the frame width.
      _Requirements: 2.1, 2.3_
  - [ ] 2.2 iPad tab bar: confirm `sidebarAdaptable` NativeTabs render the iPadOS sidebar/top tab bar on iPadOS 18+ and 26; when the bar floats centred across a Split View partner, anchor it to the app window (expo-router `NativeTabs` `tabBarPosition`/`minimizeBehavior`, or fall back to a sidebar layout on `expanded` via `components/ui/adaptive.tsx`). Record the result with screenshots in the PR.
    - Owner: Claude (code) + Human (device check on a physical iPad in Split View) · Files: `app/{coach,family,athlete}/_layout.tsx`, `components/ui/adaptive.tsx`
    - Acceptance: in ½ and ⅓ Split View the tabs sit inside the app's window; in full screen they are the iPadOS tab bar / sidebar.
    - Verify: Device Checklist M1; J1/J3 tablet screenshots in full screen.
      _Requirements: 2.4_
  - [ ] 2.3 Decide iPad orientations (Open Question 2) and set `ios.infoPlist.UISupportedInterfaceOrientations~ipad` to all four while phones stay portrait.
    - Owner: Human (decision) → Claude · Files: `apps/mobile/app.json`
    - Acceptance: iPad rotates to landscape and offers Split View; iPhone stays portrait; native fingerprint change noted (needs a new build).
    - Verify: `npx expo config --type introspect | grep -A6 'Orientations~ipad'`; Device Checklist M1.
      _Requirements: 2.2_
  - [ ] 2.4 Master/detail keeps the selected team/plan/session and scroll position when the width class changes (rotate, Split View resize).
    - Owner: Claude · Files: `components/ui/adaptive.tsx`, `app/coach/(roster)/roster.tsx`, `app/coach/(today)/index.tsx`, `app/coach/(plans)/plans.tsx`
    - Acceptance: select a team on 13" landscape, rotate to portrait ⅓ → team route is shown; back → list at the same position.
    - Verify: unit test for the selection reducer; Device Checklist M1.
      _Requirements: 2.5, 2.6_
  - [ ] 2.5 Device check M1 (Split View, Slide Over, rotation during a sheet) on a physical iPad for all three personas; file defects as new tasks.
    - Owner: Human · Files: Device Checklist record (task 20.2)
    - Acceptance: checklist row signed with device, OS, build.
    - Verify: n/a (manual)
      _Requirements: 2.1, 2.2, 2.4, 20.2_

- [ ] 3. Languages: Arabic, Russian, no literals
  - [ ] 3.1 RTL flip without manual quit: in `lib/i18n.tsx` `reloadApp`, when `Updates.isEnabled` is false or `reloadAsync` rejects, use `DevSettings.reload()` in dev and a native restart (`expo-updates` `reloadAsync` with embedded update, or `react-native-restart`) in Release; keep the "Close and reopen" text only as the last fallback.
    - Owner: Claude · Files: `apps/mobile/lib/i18n.tsx`, `apps/mobile/package.json` (if a restart module is added)
    - Acceptance: on a Release simulator build with no update URL, choosing العربية → "إعادة التشغيل الآن" restarts once and the app is mirrored.
    - Verify: J6 on the `e2e` build; unit test of the fallback order.
      _Requirements: 3.2_
  - [ ] 3.2 Arabic headings: load an Arabic-capable display face (e.g. `@expo-google-fonts/noto-kufi-arabic` or IBM Plex Sans Arabic, owner picks), add `--font-heading*-ar` tokens, switch `FONT.pageTitle`, `PageTitle` and `Eyebrow` by direction, drop `uppercase` and set letter spacing 0 / `tracking-normal` when `ar`.
    - Owner: Claude · Files: `app/_layout.tsx` (fonts), `components/tab-stack.tsx`, `components/ui/typography.tsx`, `global.css`
    - Acceptance: every large title and eyebrow in J6 screenshots shows joined Arabic letters; English unchanged.
    - Verify: J6 screenshots `ar` light/dark; Device Checklist M4.
      _Requirements: 3.3, 3.6_
  - [ ] 3.3 Write `apps/mobile/scripts/check-i18n-literals.mjs`: AST scan (TypeScript compiler API) of `app/**` and `components/**` for JSX text, `title=`/`label=`/`accessibilityLabel=`/`placeholder=` string literals and `Alert.alert` string args; allow-list brand words and `testID`s; report count per file; `--max N` ratchet so the count can only go down.
    - Owner: Claude · Files: `apps/mobile/scripts/check-i18n-literals.mjs`, `apps/mobile/package.json`
    - Acceptance: reports today's count (≈ 220 files); fails when a new literal is added.
    - Verify: `pnpm --filter @academorix/mobile i18n:literals -- --max <today>`
      _Requirements: 3.4, 5.1_
  - [ ] 3.4 Move literals to `packages/figentra/i18n/locales/en.json` + `ar.json` for `components/ui`, `components/shared`, `components/auth`, `components/settings`, `components/config-gate.tsx`, `app/coming-soon.tsx`, `app/switch-*.tsx` (incl. `QueryState` "Couldn't load", "Try again", "Not available yet", "Not found"; the sign-out alert).
    - Owner: GLM · Files: listed, `packages/figentra/i18n/locales/{en,ar}.json`
    - Acceptance: literal scanner reports 0 for these paths; Arabic values filled (flag machine-translated keys in the PR for review).
    - Verify: `i18n:literals`; `pnpm --filter @academorix/i18n test`
      _Requirements: 3.4, 5.1_
  - [ ] 3.5 Same as 3.4 for `components/{family,commerce,safety,care,enrollment,notifications}` and the matching `app/` routes (`invoices`, `pay*`, `payment-methods`, `wallet`, `orders`, `refund`, `return`, `cases`, `enrollment`, `facilities`, `documents`, `safety/**`, `notifications/**`, `academorix-id/**`).
    - Owner: GLM · Files: listed, catalogues
    - Acceptance: scanner 0 for these paths.
    - Verify: `i18n:literals`
      _Requirements: 3.4, 5.1_
  - [ ] 3.6 Same as 3.4 for `components/{coach,event,schedule,studio,athlete,athlete-profile,player-card,goals,development,competition,wearables,front-desk,reports,ai,onboarding,marketing,share}` and the matching `app/` routes.
    - Owner: GLM · Files: listed, catalogues
    - Acceptance: scanner reports 0 for the whole app; the ratchet is set to 0.
    - Verify: `i18n:literals -- --max 0`
      _Requirements: 3.4, 5.1_
  - [ ] 3.7 Add `ru` to `ACADEMORIX_LOCALES` and `ACADEMORIX_CATALOGS`, create `packages/figentra/i18n/locales/ru.json` (machine draft), add Russian plural rules to ICU messages, expose it in Settings and the onboarding language step; human review by a Russian reader.
    - Owner: Claude (wiring) + Human (translation review) · Files: `packages/figentra/i18n/definitions/index.ts`, `packages/figentra/i18n/locales/ru.json`, `apps/mobile/app/settings.tsx`, `app/onboarding.tsx`
    - Acceptance: Settings lists Русский; switching needs no restart (LTR → LTR); tab labels fit on Phone S.
    - Verify: `pnpm --filter @academorix/i18n test`; J6 variant with `ru` screenshots; Device Checklist M4.
      _Requirements: 3.1, 3.7_
  - [ ] 3.8 Catalogue parity test: every key in `en.json` exists and is non-empty in `ar.json` and `ru.json`; ICU placeholders match.
    - Owner: GLM · Files: `packages/figentra/i18n/src/core/catalog-parity.test.ts`
    - Acceptance: test fails when a key is missing in any catalogue.
    - Verify: `pnpm --filter @academorix/i18n test`
      _Requirements: 3.5_

- [ ] 4. Seed the demo world for the journeys
  - [ ] 4.1 Replace the "Guardian" fallback with real names: every guardian and pickup person in the world definition gets a first and last name; the fallback throws in tests instead of inventing a name.
    - Owner: Claude · Files: `services/platform/tenancy/dev-seed-world.ts` (line ~266), `services/lib/seed/demo-world.ts`
    - Acceptance: `SELECT count(*) FROM … WHERE first_name = 'Guardian'` → 0 after `seed:dev`; Sara's pickup list shows names.
    - Verify: `encore test ./lib/seed/...`; J2 asserts a named pickup person.
      _Requirements: 13.1_
  - [ ] 4.2 Session titles from the sport and team ("U12 Swim — technique", "U10 Football — passing"), never "Today's session".
    - Owner: Claude · Files: `services/platform/tenancy/dev-seed-world.ts` (line ~399), `services/lib/seed/demo-world.ts`
    - Acceptance: no event title equals "Today's session"; Lina's today session has a sport title.
    - Verify: `encore test`; J3 screenshot.
      _Requirements: 13.2_
  - [ ] 4.3 Eligibility and ratings: at least one eligible athlete per team (documents + consents + clearance in date), card ratings for every enrolled athlete via the sport's attribute set.
    - Owner: Claude · Files: `services/lib/seed/demo-world.ts`, `services/lib/seed/tenant-data.ts`
    - Acceptance: coach roster shows "Eligible" for ≥ 1 per team; every player card has non-empty attributes.
    - Verify: contract spec 8.2 asserts `attributes` non-empty for seeded athletes.
      _Requirements: 13.3_
  - [ ] 4.4 Progress history for Zain Rahman and Maya Khoury: 8 weeks of attendance, 3 PBs, 2 active goals with check-ins, 1 achieved goal; Lina has a session today whose register opens inside the run window; Sara has ≥ 2 open invoices.
    - Owner: Claude · Files: `services/lib/seed/demo-world.ts`
    - Acceptance: Progress tab shows a populated card and history for both athletes; E1 can run twice.
    - Verify: contract spec 8.2 seed-expectation checks; J4.
      _Requirements: 13.3, 13.4_
  - [ ] 4.5 Seed expectations list for the journeys (who, what, how many) as `tests/e2e/mobile-contract/seed-expectations.ts`, consumed by 8.2 and printed by a `mobile-journeys-setup` step that fails naming the missing data.
    - Owner: Claude · Files: `tests/e2e/mobile-contract/seed-expectations.ts`
    - Acceptance: against an empty DB the setup prints each missing item and exits 1.
    - Verify: `pnpm --filter @academorix/e2e test:mobile-contract -- --grep setup`
      _Requirements: 6.6, 13.4_

- [ ] 5. testIDs (design § Missing testIDs)
  - [ ] 5.1 `state.*` on `QueryState`/`Empty`/`ListSkeleton`, `comingSoon.*`, `banner.offline`/`banner.unreachable`.
    - Owner: GLM · Files: `components/ui/screen.tsx`, `components/ui/empty.tsx`, `app/coming-soon.tsx`, `components/config-gate.tsx`
    - Acceptance: `grep -c testID` ≥ 9 across these files; no visual change.
    - Verify: typecheck; Maestro Studio inspection (human, optional).
      _Requirements: 5.2_
  - [ ] 5.2 `signIn.*`, `onboarding.*`, `me.*`, `settings.*`.
    - Owner: GLM · Files: `app/sign-in.tsx`, `components/auth/*`, `app/onboarding.tsx`, `components/shared/me-screen.tsx`, `app/switch-profile.tsx`, `app/settings.tsx`, `components/settings/*`
    - Acceptance: every id in the design table for these screens exists.
    - Verify: `grep -rn 'testID="signIn\.\|testID={`signIn' apps/mobile`
      _Requirements: 5.2, 11.2_
  - [ ] 5.3 Family home, payments, invoice ids (`home.*`, `payments.*`, `invoice.*`).
    - Owner: GLM · Files: `app/family/(home)/index.tsx`, `components/family/*`, `components/schedule/*`, `components/commerce/*`, `app/invoices/[id].tsx`, `app/family/(payments)/payments.tsx`
    - Acceptance: ids per design table, entity ids are public prefixed ids.
    - Verify: typecheck; grep.
      _Requirements: 5.2_
  - [ ] 5.4 Safety ids (`safety.*`, `pickup.*`, `pickupCode.*`, `verifyPickup.*`).
    - Owner: GLM · Files: `app/safety/**`, `components/safety/*`
    - Acceptance: ids per design table.
    - Verify: typecheck; grep.
      _Requirements: 5.2_
  - [ ] 5.5 Coach ids (`today.*`, `attendance.*`, `event.*`, `sessionSafety.*`).
    - Owner: GLM · Files: `app/coach/(today)/index.tsx`, `components/coach/*`, `components/event/*`, `app/attendance/[eventId].tsx`, `app/safety/session/[eventId].tsx`
    - Acceptance: ids per design table.
    - Verify: typecheck; grep.
      _Requirements: 5.2_
  - [ ] 5.6 Athlete ids (`progress.*`, `goals.*`, `goalForm.*`) and announce toasts/errors/sheets to VoiceOver (`AccessibilityInfo.announceForAccessibility` in the toast helper).
    - Owner: GLM (ids) + Claude (announce) · Files: `components/player-card/*`, `app/athlete/(goals)/goals.tsx`, `components/goals/*`, toast helper in `components/ui/`
    - Acceptance: ids exist; a failed save announces its message.
    - Verify: typecheck; Device Checklist M2.
      _Requirements: 5.2, 5.3_

- [ ] 6. Checkpoint: inventory check, literal scanner and parity test run in CI; seed has names, titles, ratings, progress; every id in the design table exists.

- [ ] 7. Maestro journeys
  - [ ] 7.1 Delete the fixture-era flows (`.maestro/{family,coach,athlete,complete-qa}.yaml`, `subflows/{launch,sign-in}.yaml`), point `config.yaml` at `journeys/*.yaml`, move `complete-qa.yaml`'s native-module checks into the Device Checklist.
    - Owner: GLM · Files: `apps/mobile/.maestro/**`, task 20.2's checklist
    - Acceptance: `maestro test apps/mobile/.maestro` runs only real-backend flows.
    - Verify: `maestro check-syntax` (or `maestro test --dry-run` if available) on the folder.
      _Requirements: 6.4_
  - [ ] 7.2 Replace `subflows/sign-out.yaml` with `subflows/sign-out-persona.yaml` (scaffolded) in E1–E4; then delete the old subflow.
    - Owner: Claude · Files: `apps/mobile/.maestro/journeys/*.yaml`, `subflows/sign-out*.yaml`
    - Acceptance: E4 (`sign-out.yaml`, Sara) passes.
    - Verify: Human runs `maestro test -e DEMO_PASSWORD=… apps/mobile/.maestro/journeys/sign-out.yaml` on the iPhone 17 Pro simulator.
      _Requirements: 6.2, 6.4_
  - [ ] 7.3 Verify the scaffolded `subflows/sign-in-email.yaml` and `skip-onboarding.yaml` on a staging (`e2e`) build and the dev client; add `skip-onboarding` to `sign-in-live.yaml`'s tail.
    - Owner: Claude · Files: `apps/mobile/.maestro/subflows/*.yaml`
    - Acceptance: both sign-in variants reach the persona root for a member whose journey auto-opens.
    - Verify: Human-scheduled simulator run.
      _Requirements: 6.3, 11.2_
  - [ ] 7.4 Split E2: attendance part runs everywhere (tag `smoke`); the message part moves to `coach-message-parent.yaml` with tag `dev-only` until the `messages` module is on.
    - Owner: GLM · Files: `apps/mobile/.maestro/journeys/coach-attendance-message.yaml`, new `coach-message-parent.yaml`
    - Acceptance: on a staging build the attendance flow passes and the message flow is excluded by tag.
    - Verify: simulator run with `--exclude-tags dev-only`.
      _Requirements: 6.1, 10.1_
  - [ ] 7.5 Run and stabilise J1 `family-home-payments.yaml` and J2 `family-safety-pickup-code.yaml` (scaffolded) on Phone S and Tablet L.
    - Owner: Claude · Files: the two flows
    - Acceptance: green twice in a row on each device (idempotent: J2 cancels the code it issues).
    - Verify: Human-scheduled run, both devices.
      _Requirements: 6.1, 6.2, 6.5_
  - [ ] 7.6 Run and stabilise J3 `coach-session-safety.yaml` and J4 `athlete-progress-goals.yaml` on Phone S and Tablet L (J3 on tablet exercises Today's master/detail).
    - Owner: Claude · Files: the two flows
    - Acceptance: green twice in a row on each device.
    - Verify: Human-scheduled run.
      _Requirements: 6.1, 6.2, 2.5_
  - [ ] 7.7 Run J5 `session-isolation.yaml` before task 12.x lands and record the failure (expected red: the bug); re-run after 12.1–12.3 and keep it green.
    - Owner: Claude · Files: `session-isolation.yaml`
    - Acceptance: red on the pre-fix commit with a screenshot of the leaked data; green after.
    - Verify: Human-scheduled run on both commits.
      _Requirements: 6.1, 12.1_
  - [ ] 7.8 Run J6 `locale-arabic-rtl.yaml`; it must restart automatically after 3.1 and show joined glyphs after 3.2.
    - Owner: Claude · Files: `locale-arabic-rtl.yaml`
    - Acceptance: asserts `الرئيسية`/`حسابي` tab labels, screenshots `ar`, returns to English.
    - Verify: Human-scheduled run.
      _Requirements: 6.1, 3.2, 3.6_
  - [ ] 7.9 Coming-soon sweep: generate `journeys/coming-soon-sweep.yaml` from the inventory (one `openLink: academorix://<route>` per off-module route with a seeded id) and assert `comingSoon.root`; tag `staging-flags`.
    - Owner: Claude · Files: `apps/mobile/scripts/check-route-inventory.mjs` (`--emit-sweep`), the flow
    - Acceptance: 28 routes checked on a staging-flag build; a route that renders instead fails.
    - Verify: Human-scheduled run on the `e2e` build.
      _Requirements: 10.1, 6.1_
  - [ ] 7.10 Screenshot tour: a generated flow per persona that deep-links to every pilot route with seeded ids (from `seed-expectations.ts`) and screenshots it; turns the 48 `M` rows into `A` for layout/locale/theme.
    - Owner: Claude · Files: `apps/mobile/scripts/check-route-inventory.mjs` (`--emit-tour`), `journeys/tour-*.yaml`
    - Acceptance: every pilot route is screenshotted per device × locale × theme.
    - Verify: Human-scheduled run; screenshot count = pilot routes × variants.
      _Requirements: 2.1, 4.1, 7.1_
  - [ ] 7.11 Switch every journey to `id:` selectors where task 5.x added one.
    - Owner: GLM · Files: `apps/mobile/.maestro/**`
    - Acceptance: no text selector remains where a `testID` exists (except tab labels).
    - Verify: grep `tapOn: "` count drops; journeys green.
      _Requirements: 6.5_

- [ ] 8. Checkpoint: J1–J6 and E1–E4 green on iPhone 17 Pro and iPad Pro 13" simulators against the local seeded backend in `en`; J5 green only after wave 2's session fix.

- [ ] 9. Visual and accessibility assertions
  - [ ] 9.1 `apps/mobile/scripts/compare-screenshots.mjs` (pixelmatch, masks from `baselines/masks.json`, 1 % threshold, `--update` for humans only), writes `diffs/`.
    - Owner: Claude · Files: the script, `apps/mobile/package.json` (devDependency `pixelmatch`, `pngjs`)
    - Acceptance: identical images pass; a 2 % change fails and writes a diff.
    - Verify: vitest unit test with fixture PNGs.
      _Requirements: 7.2, 7.3_
  - [ ] 9.2 Create and review the first baselines: Phone S + Tablet L × `en`/`ar` × light/dark for J1–J6.
    - Owner: Human (review) · Files: `apps/mobile/.maestro/baselines/**`
    - Acceptance: each PNG reviewed; obvious defects filed as tasks, not baselined.
    - Verify: n/a (review)
      _Requirements: 7.1, 7.2_
  - [ ] 9.3 Dark and XXL runs: a wrapper script sets `xcrun simctl ui <udid> appearance dark` and `content_size accessibility-extra-extra-extra-large` before a run, suffixing screenshot names.
    - Owner: Claude · Files: `apps/mobile/scripts/run-matrix.sh`
    - Acceptance: one command runs a tag across {light, dark} × {default, XXL}.
    - Verify: Human-scheduled run.
      _Requirements: 4.1, 4.2, 7.1_
  - [ ] 9.4 Accessibility Inspector audit (contrast, hit area, missing labels) of every tab per persona on Phone S; file each finding as a task.
    - Owner: Human · Files: Device Checklist M2/M3
    - Acceptance: audit recorded; zero "missing label" findings left open.
    - Verify: n/a (manual)
      _Requirements: 4.1, 4.3, 5.1, 5.4_
  - [ ] 9.5 XXL fixes: raise `heroConfig.textProps.maxFontSizeMultiplier` (1.4 → 2.0 for body, keep 1.4 for tab labels/data numbers), wrap rows instead of truncating, and honour Reduce Motion for transitions and the elite-card sheen.
    - Owner: Claude · Files: `app/_layout.tsx`, `components/ui/*`, `components/player-card/*`
    - Acceptance: XXL screenshots show every primary action; no truncated button label.
    - Verify: 9.3 XXL run; Device Checklist M3.
      _Requirements: 4.2, 4.4_

- [ ] 10. API contract specs
  - [ ] 10.1 Scaffold the `mobile-contract` Playwright project (request context only): persona sign-in via `POST /dev/sign-in` locally and password on staging (`ACADEMORIX_DEMO_PASSWORD`), base URL `E2E_API_URL`.
    - Owner: Claude · Files: `tests/e2e/mobile-contract/*`, `tests/e2e/playwright.config.ts`, `tests/e2e/package.json` (`test:mobile-contract`)
    - Acceptance: a smoke spec reads `GET /me` for each persona.
    - Verify: `pnpm --filter @academorix/e2e test:mobile-contract`
      _Requirements: 8.1, 8.3_
  - [ ] 10.2 One spec per persona calling every pilot route's read endpoints (map generated from the inventory and `packages/academorix/api/src/http/routes-*.ts`), asserting type fit and non-empty seed expectations (4.5).
    - Owner: Claude · Files: `tests/e2e/mobile-contract/{coach,family,athlete}.spec.ts`
    - Acceptance: every pilot read hook in the inventory has a call; `not_available` → skip with reason.
    - Verify: same command, local and staging.
      _Requirements: 8.1, 8.3_
  - [ ] 10.3 Isolation negatives: Sara → Zain's athlete, another family's invoice and pickup overview → `not_found`; Zain → any invoice → `not_found`/`permission_denied`.
    - Owner: Claude · Files: `tests/e2e/mobile-contract/isolation.spec.ts`
    - Acceptance: all negatives asserted by server answer.
    - Verify: same command.
      _Requirements: 8.2_

- [ ] 11. CI on simulators
  - [ ] 11.1 Add the `e2e` build profile: iOS simulator, Release, `environment: preview` (staging API), channel none.
    - Owner: Claude · Files: `apps/mobile/eas.json`
    - Acceptance: `eas build --profile e2e -p ios` produces a `.app` tarball.
    - Verify: `npx -y eas-cli@latest config --profile e2e --platform ios`
      _Requirements: 9.1_
  - [ ] 11.2 `apps/mobile/.eas/workflows/e2e.yml`: build `e2e`, then `maestro` jobs on an iPhone and an iPad (PR: `smoke`; main/dispatch: all, `en` then `ar`); resolve Open Question 1 (iPad + env support in the EAS `maestro` job).
    - Owner: Claude · Files: `apps/mobile/.eas/workflows/e2e.yml`
    - Acceptance: `workflow:validate` passes; a dispatch run shows both device jobs.
    - Verify: `npx -y eas-cli@latest workflow:validate .eas/workflows/e2e.yml`; `eas workflow:run .eas/workflows/e2e.yml` (human triggers).
      _Requirements: 9.1, 9.2_
  - [ ] 11.3 GitHub fallback `.github/workflows/mobile-e2e.yml` on `macos-15`: prebuild, `xcodebuild` Release simulator, boot iPhone 17 + iPad Pro 13", Maestro, compare screenshots, upload artefacts; licence tokens and demo password via Infisical OIDC (`/ci`).
    - Owner: Claude · Files: `.github/workflows/mobile-e2e.yml`
    - Acceptance: `workflow_dispatch` run completes; password masked in logs.
    - Verify: `actionlint`; a dispatch run (human triggers).
      _Requirements: 9.3, 9.4_
  - [ ] 11.4 Gate `production.yml`: a first job that fails unless the latest `e2e` run for the commit is green (EAS `get-build`/workflow status or a required GitHub check).
    - Owner: Claude · Files: `apps/mobile/.eas/workflows/production.yml`, `docs/MOBILE-RELEASE.md`
    - Acceptance: production run on a commit without a green e2e stops before building.
    - Verify: `workflow:validate`; dry run on a branch.
      _Requirements: 9.2, 20.1_
  - [ ] 11.5 Put `DEMO_PASSWORD` (= Infisical `DemoAccountPassword`) and the persona e-mails into Infisical `/ci` and the EAS `preview` environment as a **secret**; never in a file.
    - Owner: Human · Files: none (vault)
    - Acceptance: `eas env:list preview` shows the names; values hidden.
    - Verify: 11.2 run signs in.
      _Requirements: 9.4_

- [ ] 12. Checkpoint: the `e2e` workflow is green on main for `en` and `ar` on iPhone and iPad; production is gated.

- [ ] 13. Entry points and payments (fixes)
  - [ ] 13.1 Gate entries by module: Wallet / Orders / Help requests rows (`financeOps`, `payments`), "Who viewed my child's data" (`accessLog`), Front desk (`frontDesk`), award special card (`awards`), Footbar connect/sessions (`wearables`), development link (`performance`), competition links (`competition`) — `moduleOn()` in each entry component; add a unit test that renders each entry with the module off.
    - Owner: Claude · Files: `components/commerce/shortcuts.tsx`, `app/safety/index.tsx`, `components/front-desk/front-desk-entry.tsx`, `components/player-card/enrollment-card.tsx`, `components/player-card/*`, `app/players/[id].tsx`, `components/coach/*`
    - Acceptance: with staging flags, none of these rows/buttons render; development unchanged.
    - Verify: vitest entry-gating test; coming-soon sweep (7.9) finds no reachable entry; screenshots.
      _Requirements: 10.1_
  - [ ] 13.2 Hide the coach Notes tab (`hidden` like Plans) until a notes read model exists (Open Question 5).
    - Owner: Claude · Files: `app/coach/_layout.tsx`, `packages/academorix/api/src/flags.ts` (a `coachNotes` flag, `pilot: false`)
    - Acceptance: coach tab bar shows Today · Roster · Me in staging.
    - Verify: J3 screenshot; unit test on flags.
      _Requirements: 10.2_
  - [ ] 13.3 Route map: `/safety/access` → `accessLog` (before the `/safety` prefix), awards UI keyed to `awards`; extend `lib/modules` tests.
    - Owner: Claude · Files: `apps/mobile/lib/modules.ts`, `apps/mobile/lib/modules.test.ts`
    - Acceptance: `moduleForPath("/safety/access/ath_x") === "accessLog"`.
    - Verify: `pnpm --filter @academorix/mobile test`
      _Requirements: 10.4_
  - [ ] 13.4 Pay button predicate: show "Pay …" only when `cardPaymentsState() === "ready"` or wallet usable > 0; otherwise show `invoice.howToPay` (bank transfer / cash at the academy, from the academy's settings) — same rule on the family Home "what's due" card and order screen.
    - Owner: Claude · Files: `app/invoices/[id].tsx`, `components/commerce/*`, `components/family/*`, `lib/stripe.ts`
    - Acceptance: staging build without a Stripe key shows no Pay button and shows how to pay; with the key, unchanged.
    - Verify: unit test of the predicate; J1 asserts per state.
      _Requirements: 10.3_
  - [ ] 13.5 Onboarding/Settings security links: render passkey / two-step links only when the routes exist (`SECURITY_ENROLMENT_READY`); until then the security step offers biometric unlock only.
    - Owner: Claude · Files: `app/onboarding.tsx`, `app/settings.tsx`
    - Acceptance: no link to `/security/*` renders; tapping through onboarding never hits "Unmatched route".
    - Verify: J1 runs through the journey once (fresh account variant); unit test.
      _Requirements: 11.1_

- [ ] 14. Session isolation (the multi-user bug)
  - [ ] 14.1 Sign-out order: set status `signedOut` and persona `null` first (Stack.Protected unmounts the persona stacks), `await` a frame, then `queryClient.cancelQueries()` + `clear()`; same in `enter()` before loading the next person.
    - Owner: Claude · Files: `apps/mobile/lib/session.tsx`
    - Acceptance: J5 shows none of Sara's children after Zain signs in; no request with Sara's token after sign-out (network log).
    - Verify: unit test with a mounted observer; J5.
      _Requirements: 12.1, 12.4_
  - [ ] 14.2 Unregister the push device on sign-out: call a `DELETE /notifications/push-devices/:token` (add it to `services/platform/notifications` if missing, owner-scoped, idempotent) before `identity.signOut()`; tolerate offline by queuing.
    - Owner: Claude · Files: `apps/mobile/lib/session.tsx`, `apps/mobile/lib/push.ts`, `packages/academorix/api/src/notifications.ts`, `services/platform/notifications/api.ts` (+ test)
    - Acceptance: after sign-out, a push to the previous user does not reach the device (`push_devices` row gone).
    - Verify: `encore test ./notifications/...`; contract spec asserts the device list is empty.
      _Requirements: 12.2, 15.2_
  - [ ] 14.3 Clear the person's device keys on sign-out: tenancy scope keys, pending document files (`lib/media.ts`), card tiers, assistant notice; reset analytics identity (`posthog.reset()`), keep device-level choices (language, appearance, analytics consent).
    - Owner: Claude · Files: `apps/mobile/lib/{session.tsx,tenancy.tsx,media.ts,card-tiers.ts,analytics.tsx}`, `components/ai/assistant.tsx`
    - Acceptance: SecureStore holds no key containing the previous user or tenant id after sign-out.
    - Verify: unit test enumerating keys written during a session vs after sign-out.
      _Requirements: 12.3_
  - [ ] 14.4 Unit tests for Property 8 (session isolation) covering sign-out, support-session end and academy switch.
    - Owner: Claude · Files: `apps/mobile/lib/session.test.tsx`
    - Acceptance: tests fail on the pre-fix code.
    - Verify: `pnpm --filter @academorix/mobile test`
      _Requirements: 12.1, 12.2, 12.3, 12.4_

- [ ] 15. Account deletion (App Store 5.1.1(v))
  - [ ] 15.1 Decide the policy (Open Question 3): grace period, what is kept (ledger, safeguarding records), sole-payer/owner refusals, notice to the academy.
    - Owner: Human (+ lawyer) · Files: decision recorded in `docs/adr/`
    - Acceptance: ADR merged.
    - Verify: n/a
      _Requirements: 16.2, 16.3_
  - [ ] 15.2 Identity endpoint `POST /identity/account/delete` (auth, re-auth within 5 min, idempotent): schedules deletion, revokes every session, publishes `account.deletion_requested` for owners to react; refusals as `failed_precondition` with a stable reason.
    - Owner: Claude · Files: `services/platform/identity/*`, `packages/academorix/api/src/identity*.ts`, tests
    - Acceptance: `encore test` covers success, re-auth required, sole payer refusal, owner refusal.
    - Verify: `encore test ./identity/...`
      _Requirements: 16.2, 16.3_
  - [ ] 15.3 Settings → "Delete account" (`settings.deleteAccount`): explanation, re-auth (password or Face ID + password), confirm, then signed-out confirmation screen; reachable from Me / Family → Settings.
    - Owner: Claude · Files: `app/settings.tsx`, new `app/account-delete.tsx` (formSheet), `app/_layout.tsx`, catalogues
    - Acceptance: ≤ 3 taps from the Me/Family tab; refusal reasons shown.
    - Verify: unit test; 15.4.
      _Requirements: 16.1, 16.2, 16.3_
  - [ ] 15.4 Maestro `account-delete.yaml` on a throw-away seeded account (a `deletable` persona added to the dev seed), tag `dev-only`.
    - Owner: Claude · Files: `apps/mobile/.maestro/journeys/account-delete.yaml`, `services/lib/seed/demo-accounts.ts`
    - Acceptance: flow deletes, lands on sign-in, sign-in with that account fails.
    - Verify: Human-scheduled run.
      _Requirements: 16.1_

- [ ] 16. Offline, push, biometrics, links, performance
  - [x] 16.1 Banner: NetInfo distinguishes device offline from API unreachable ("Can't reach Academorix right now", BACKLOG 0.5); cached screens stay readable. (done — verified 2026-10-15)
    - Owner: Claude · Files: `components/config-gate.tsx`, `lib/remote-config.ts`
    - Acceptance: airplane mode → "You're offline"; API down, Wi-Fi on → "Can't reach Academorix".
    - Verify: unit test; Device Checklist M6.
      _Requirements: 14.1_
  - [ ] 16.2 Offline mutation queue for attendance and RSVP: persist the mutation + idempotency key (expo-sqlite or MMKV), replay on reconnect, show pending state.
    - Owner: Claude · Files: `apps/mobile/lib/offline-queue.ts` (new), `packages/academorix/api/src/react/*` (attendance, RSVP hooks), `app/attendance/[eventId].tsx`
    - Acceptance: submit a register offline, reconnect → saved once (server dedupes by key).
    - Verify: unit tests with a fake network; Device Checklist M6.
      _Requirements: 14.2_
  - [ ] 16.3 Conflict list for rejected queued writes (`aborted`, `failed_precondition`) with "Review" opening the register.
    - Owner: Claude · Files: `apps/mobile/app/sync-conflicts.tsx` (new), `lib/offline-queue.ts`
    - Acceptance: a stale register version after reconnect appears in the list.
    - Verify: unit test.
      _Requirements: 14.3_
  - [ ] 16.4 Notification tap routing: resolve the payload's route through `hiddenModuleAt` (Coming soon when off) and the signed-out resume (16.8).
    - Owner: Claude · Files: `apps/mobile/lib/push.ts`, `app/_layout.tsx`
    - Acceptance: a payload for `/invoices/inv_x` opens the invoice; for `/wallet` opens Coming soon in staging.
    - Verify: 16.5.
      _Requirements: 15.1_
  - [ ] 16.5 Maestro push test: `xcrun simctl push <udid> app.academorix.mobile payload.apns` from a wrapper, then assert the screen; payload text names no child.
    - Owner: Claude · Files: `apps/mobile/.maestro/journeys/push-routing.yaml`, `apps/mobile/scripts/sim-push.sh`, `apps/mobile/.maestro/payloads/*.apns`
    - Acceptance: two payloads (invoice, announcement) route correctly.
    - Verify: Human-scheduled run.
      _Requirements: 15.3, 15.2_
  - [ ] 16.6 Push on a physical device (APNs + FCM): primer, registration, an announcement and an invoice reminder with the app closed, tap → screen.
    - Owner: Human · Files: Device Checklist M5
    - Acceptance: recorded pass.
    - Verify: n/a
      _Requirements: 15.1, 15.2_
  - [ ] 16.7 Privacy cover in the app switcher on special-category screens (medical, pickup, safeguarding, incidents) and on every screen when biometric unlock is on.
    - Owner: Claude · Files: `apps/mobile/lib/biometrics.tsx`, `app/_layout.tsx`
    - Acceptance: app switcher snapshot shows the cover.
    - Verify: Device Checklist M5; screenshot via `xcrun simctl io` after backgrounding (manual).
      _Requirements: 17.2_
  - [ ] 16.8 Resume a deep link after sign-in: remember the target when `Stack.Protected` redirects to sign-in; continue after sign-in (or Coming soon).
    - Owner: Claude · Files: `app/_layout.tsx`, `app/index.tsx`, `lib/session.tsx`
    - Acceptance: `academorix://invoices/<id>` opened signed out → sign in → invoice.
    - Verify: Maestro `deep-link-resume.yaml` (new, small); unit test.
      _Requirements: 18.3_
  - [x] 16.9 Serve `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` from `apps/web` exactly as `docs/MOBILE-RELEASE.md` step 8 (JSON, no redirect). (done — verified 2026-10-15)
    - Owner: Claude · Files: `apps/web/public/.well-known/*` or a route handler, `apps/web` headers config
    - Acceptance: `curl -sI https://academorix.com/.well-known/apple-app-site-association` → 200 `application/json`.
    - Verify: curl after deploy; Apple's AASA validator.
      _Requirements: 18.1_
  - [ ] 16.10 Universal links and biometric lock on a physical device: `/s/<token>` and `/ar/s/<token>` open the app; lock after 30 s; passcode fallback.
    - Owner: Human · Files: Device Checklist M5
    - Acceptance: recorded pass.
    - Verify: n/a
      _Requirements: 18.2, 17.1_
  - [ ] 16.11 Virtualise the roster, register, schedule lists with `@shopify/flash-list`.
    - Owner: Claude · Files: `app/coach/(roster)/roster.tsx`, `app/attendance/[eventId].tsx`, `components/schedule/*`
    - Acceptance: 200-row synthetic list scrolls at 60 fps in the perf monitor; RTL order preserved.
    - Verify: unit render test; Device Checklist.
      _Requirements: 19.1_
  - [ ] 16.12 Virtualise messages, notifications and orders lists.
    - Owner: GLM (pattern from 16.11) · Files: `app/messages/*.tsx`, `app/notifications/index.tsx`, `app/orders/index.tsx`
    - Acceptance: same as 16.11.
    - Verify: typecheck; screenshots unchanged.
      _Requirements: 19.1_
  - [ ] 16.13 Image caching: `expo-image` with `cachePolicy="disk"` for avatars and card photos (object-storage refs stay signed URLs, cache keyed by object id).
    - Owner: Claude · Files: `components/ui/avatar*`, `components/player-card/*`, `lib/card-photo.ts`
    - Acceptance: second open of the roster loads avatars from disk (no network).
    - Verify: network log in the dev client.
      _Requirements: 19.2_
  - [ ] 16.14 Performance check: a Maestro flow with timestamps around first content of Today, Home, Roster after a warm launch; report in CI summary, alert above 1.5 s.
    - Owner: Claude · Files: `apps/mobile/.maestro/journeys/perf-first-content.yaml`, `apps/mobile/scripts/perf-report.mjs`
    - Acceptance: numbers reported per device.
    - Verify: Human-scheduled run.
      _Requirements: 19.3_

- [ ] 17. Device checks (manual)
  - [ ] 17.1 M2 VoiceOver pass (iPhone + iPad) over sign-in, each tab, register, pay sheet, pickup code, settings.
    - Owner: Human · Files: Device Checklist
    - Acceptance: recorded; findings filed.
    - Verify: n/a
      _Requirements: 5.1, 5.3, 5.4_
  - [ ] 17.2 M3 XXL + Bold Text + Increase Contrast on iPhone.
    - Owner: Human · Files: Device Checklist
    - Acceptance: recorded.
    - Verify: n/a
      _Requirements: 4.2, 4.3_
  - [ ] 17.3 M4 Arabic and Russian read-through of every baseline screenshot by a reader of the language.
    - Owner: Human · Files: Device Checklist
    - Acceptance: recorded; wording fixes filed.
    - Verify: n/a
      _Requirements: 3.3, 3.6, 3.7_
  - [ ] 17.4 M6 Offline pass (airplane mode, poor network via Network Link Conditioner).
    - Owner: Human · Files: Device Checklist
    - Acceptance: recorded.
    - Verify: n/a
      _Requirements: 14.1, 14.2, 14.3_

- [ ] 18. Checkpoint: fixes K1–K20 each have a green test or a signed checklist row.

- [ ] 19. Release gate
  - [ ] 19.1 Update `docs/MOBILE-RELEASE.md` (production requires green `e2e` + signed Device Checklist), `docs/TESTING.md` (new journeys, contract project, CI), `apps/mobile/.maestro/journeys/README.md`, `REMAINING-TASKS.md` §4 (link this spec, tick items).
    - Owner: Claude · Files: listed
    - Acceptance: docs name every flow and the gate.
    - Verify: review.
      _Requirements: 20.1_
  - [ ] 19.2 Device Checklist template `docs/DEVICE-CHECKLIST.md`: groups M1–M6 plus `docs/TESTING.md` physical-only checks; columns who / device / OS / build / result / date; ported checks from `complete-qa.yaml`.
    - Owner: GLM · Files: `docs/DEVICE-CHECKLIST.md`
    - Acceptance: every `M` matrix group appears.
    - Verify: review.
      _Requirements: 20.2_

- [ ] 20. Checkpoint: a release candidate passes the `e2e` workflow and a signed Device Checklist.

## Task Dependency Graph

```json
{
  "waves": [
    {
      "id": 0,
      "tasks": [
        "1.1",
        "2.3",
        "3.3",
        "4.1",
        "4.2",
        "4.3",
        "4.4",
        "7.1",
        "9.1",
        "10.1",
        "11.1",
        "11.5",
        "13.3",
        "13.5",
        "15.1"
      ]
    },
    {
      "id": 1,
      "tasks": [
        "1.2",
        "2.1",
        "3.1",
        "3.2",
        "4.5",
        "5.1",
        "5.2",
        "5.3",
        "5.4",
        "5.5",
        "5.6",
        "13.1",
        "13.2",
        "13.4",
        "14.1",
        "14.3"
      ]
    },
    {
      "id": 2,
      "tasks": [
        "2.2",
        "2.4",
        "3.4",
        "3.5",
        "3.6",
        "7.2",
        "7.3",
        "7.4",
        "10.2",
        "10.3",
        "11.2",
        "14.2",
        "14.4",
        "15.2",
        "16.1",
        "16.4",
        "16.7",
        "16.8",
        "16.9",
        "16.13"
      ]
    },
    {
      "id": 3,
      "tasks": [
        "3.7",
        "7.5",
        "7.6",
        "7.7",
        "7.8",
        "7.9",
        "11.3",
        "15.3",
        "16.2",
        "16.5",
        "16.11",
        "16.12"
      ]
    },
    {
      "id": 4,
      "tasks": [
        "3.8",
        "7.10",
        "7.11",
        "9.2",
        "9.3",
        "11.4",
        "15.4",
        "16.3",
        "16.14"
      ]
    },
    {
      "id": 5,
      "tasks": [
        "2.5",
        "9.4",
        "9.5",
        "16.6",
        "16.10",
        "17.1",
        "17.2",
        "17.3",
        "17.4"
      ]
    },
    { "id": 6, "tasks": ["19.1", "19.2"] }
  ]
}
```

Dependencies that set the waves: 7.5–7.8 need the seed (4.x), the sign-out subflow (7.2) and the
sign-in variants (7.3); 7.7 is run once before 14.x (red) and again after (green); 7.9 and 7.10 need
the inventory script (1.1) and seed expectations (4.5); 7.11 needs every 5.x; 9.2 needs green
journeys; 11.2 needs the `e2e` profile (11.1) and the secret (11.5); 11.4 needs 11.2; 14.2 needs
the backend endpoint in the same task; 15.2 needs the decision 15.1; 3.8 needs `ru` (3.7); 16.5
needs routing (16.4); 16.3 needs the queue (16.2); manual wave 5 needs the fixes it checks.

## Notes

### Execution Log

| Task | Criteria | Command | Exit | Evidence                                            |
| ---- | -------- | ------- | ---- | --------------------------------------------------- |
| —    | —        | —       | —    | spec authored 2026-10-04; flows scaffolded, not run |
