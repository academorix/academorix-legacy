# Requirements Document

## Intake

**Problem:** The mobile app (`apps/academorix/mobile`, 102 screen routes under three persona tab sets) has
four Maestro journeys, three fixture-era smoke flows that can no longer sign in, zero `testID`s,
and no tablet, RTL, Russian, dark-mode or dynamic-type coverage. The owner's device pass found
defects that no test would have caught: Arabic needs a restart to flip and its large titles break
into isolated glyphs, many strings stay English, the iPad sign-in is stretched, the iPad tab bar
floats across the split view, entry points lead to switched-off modules, the Pay button shows with
card payments off, and signing out and in as another person can show the previous person's data.
There is no single inventory of what "every piece of the app" is, so nobody can say when the app
is tested.

**Risk class:** critical — the app shows children's personal and special-category data
(medical, pickup people, safeguarding), takes payments, and is about to be submitted to the App
Store, where account deletion (guideline 5.1.1(v)) is mandatory.

**Lifecycle path:** full spec — an inventory, a test matrix, an automation plan with CI, and a
fix list that spans the app, the seed, `apps/web` (AASA) and the release workflows.

## Discovery

**Current behaviour:**

- Routes: `apps/academorix/mobile/src/app` holds 122 files: 102 screens, 19 `_layout.tsx`, `+native-intent.tsx`.
  Tab sets: coach `Today · Roster · Plans · Notes · Me`, family `Home · Schedule · Progress ·
Payments · Family`, athlete `Home · Schedule · Progress · Goals · Me`, all `NativeTabs` with
  `sidebarAdaptable` (`app/{coach,family,athlete}/_layout.tsx`). 31 routes are native formSheets
  or modals (`app/_layout.tsx`).
- Personas: `coach`, `family`, `athlete` (`lib/persona.ts`). Console-only staff (owner, finance,
  medical, DSL) are refused on mobile (`lib/session.tsx` `isConsoleOnly`). Front desk is a coach
  holding `reception.checkin` (`components/front-desk/front-desk-entry.tsx`).
- Module flags: `MODULE_FLAGS` (`packages/academorix/api/src/core/flags.ts`), mapped by `lib/modules.ts`;
  28 of the 102 routes belong to a module that is off in staging and production
  (`studio`, `globalIds`, `financeOps`, `competition`, `performance`, `wearables`,
  `frontDesk`, `messages`, `medicalRecords`, `raiseConcern`). An off route redirects to
  `app/coming-soon.tsx`; entries are supposed to be hidden but several are not (Requirement 10).
- Tests: `apps/academorix/mobile/__tests__/maestro/journeys/` (4 flows: `parent-pay-invoice`,
  `coach-attendance-message`, `athlete-profile`, `sign-out`) on the real local backend with
  `-e DEMO_PASSWORD`; `apps/academorix/mobile/__tests__/maestro/{family,coach,athlete,complete-qa}.yaml` and
  `subflows/{launch,sign-in}.yaml` target a fixture list that no longer exists. The shared
  `subflows/sign-out.yaml` taps "Me", which the family tab set does not have (its tab is "Family"),
  so `journeys/sign-out.yaml` (Sara, a parent) cannot pass. `grep -r testID apps/academorix/mobile` → 0.
- i18n: `packages/figentra/i18n` has `en`, `ar` and the QA pseudo-locales `en-XA`, `ar-XB`; no `ru`.
  Only 40 of 261 `.tsx` files under `app/` and `components/` call `t()`; `QueryState`'s "Couldn't
  load" / "Try again" / "Not available yet" are literal English (`components/ui/screen.tsx`).
  Direction is fixed at launch (`applyStoredDirection`, `lib/i18n.tsx`); switching asks to
  restart via `Updates.reloadAsync()` / `DevSettings.reload()`.
- Typography: tab large titles and `PageTitle` use `BarlowCondensed_800ExtraBold_Italic`,
  uppercase (`components/tab-stack.tsx`, `components/ui/typography.tsx`); Barlow has no Arabic
  glyphs, and `Eyebrow` adds `tracking-wider`, which splits joined Arabic letters.
- Layout: width breakpoints `compact < 600 ≤ medium < 900 ≤ expanded` (`lib/layout.ts`);
  master/detail on Today, Roster, Plans (`components/ui/adaptive.tsx`). `app.json` has
  `"orientation": "portrait"` and `"supportsTablet": true`.
- Sign-out (`lib/session.tsx`): clears onboarding drafts, identity, bearer, persona key, member
  config and `queryClient.clear()`; it does **not** unregister the push device, clear the
  per-academy scope keys (`lib/tenancy.tsx`), the pending document files (`lib/media.ts`), the
  card-tier keys (`lib/card-tiers.ts`) or analytics identity, and `qc.clear()` runs while the tab
  screens are still mounted.
- Lists: 0 `FlatList` / `FlashList` in the app; every list is `ScrollView` + `.map()`
  (`cbc6fc6270:docs/history/MOBILE-UI-AUDIT.md` row 19).
- Missing features found: no account deletion anywhere in `apps/academorix/mobile`; onboarding links
  `/security/passkeys` and `/security/two-factor`, which are not routes (BACKLOG 4.1); the offline
  queue is not built (BACKLOG 4.10); AASA / `assetlinks.json` are not served (BACKLOG 4.3).
- Seed: `services/platform/identity/tenancy/src/database/seeders/dev-seed-world.seeder.ts` falls back to the first name "Guardian" (line 266)
  and titles a session "Today's session" (line 399); athletes are not eligible, ratings and
  progress are empty in the owner's device pass.
- CI: EAS workflows `apps/academorix/mobile/.eas/workflows/{preview,staging,production}.yml` build and ship;
  none runs a test. GitHub workflows (`.github/workflows/`) have no macOS job.

**Repository topology:** `apps/academorix/mobile` (screens, `.maestro`, `.eas/workflows`, `lib/session.tsx`,
`lib/i18n.tsx`), `packages/figentra/i18n` (catalogues, a `ru` locale), `packages/academorix/api` (flags, hooks),
`services/platform/identity/tenancy/src/database/seeders/dev-seed-world.seeder.ts` and `services/platform/service-kit/seed` (seed), `services/platform/identity/accounts`
(account deletion endpoint), `services/platform/notifications` (push device delete), `apps/web`
(`/.well-known` files), `apps/academorix/journeys` (API contract specs), `.github/workflows` (macOS runner).

**Dependencies:** Maestro CLI ≥ 1.39 (local + EAS `maestro` job type); EAS Workflows
(`type: build` with `ios.simulator`, `type: maestro`); Expo SDK 57, `expo-router` NativeTabs;
`@shopify/flash-list` (new); Playwright for API contract specs (`apps/academorix/journeys`).

**Ownership:** `test-engineer` (matrix, suites), `accessibility-reviewer` (VoiceOver, dynamic
type, RTL), `release-operations` (EAS / GitHub CI), the owner (device checks on a physical iPad and
iPhone, Russian translation sign-off, account-deletion policy).

**Constraints:** `AGENTS.md` rules 1–10 (hooks only, sport-agnostic, money in minor units,
persona is presentation, light + dark, accessible labels, tenant from session);
`.agents/rules/secrets.md` (no password, key or token in a flow, a fixture or a log — Maestro
reads `-e DEMO_PASSWORD`); `apps/academorix/help/src/internal/runbooks/testing.md` (real backend, no fixture mode); no simulator is
assumed free during authoring — flows are written, not run, by this spec's first wave.

**Sources:**

| Source                                                                                                                                                                                       | What it established                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `apps/academorix/mobile/src/app/**` (walked), `app/_layout.tsx`                                                                                                                                             | 102 routes, guards, 31 sheets/modals                 |
| `apps/academorix/mobile/src/functions/modules.function.ts`, `packages/academorix/api/src/core/flags.ts`                                                                                                                                    | route → module, pilot set                            |
| `apps/academorix/mobile/src/components/session/session.tsx`, `lib/tenancy.tsx`, `lib/push.ts`, `lib/media.ts`                                                                                                              | sign-out clears and does not clear                   |
| `apps/academorix/mobile/src/components/i18n/i18n.tsx`, `packages/figentra/i18n/src/core/definitions/index.ts`                                                                                                                             | locales, restart flow, no `ru`                       |
| `apps/academorix/mobile/src/components/tab-stack/tab-stack.tsx`, `components/ui/typography.tsx`                                                                                                                       | Latin heading font, tracking                         |
| `apps/academorix/mobile/src/components/commerce/shortcuts.tsx`, `components/front-desk/front-desk-entry.tsx`, `app/safety/index.tsx`, `components/player-card/enrollment-card.tsx`, `app/invoices/[id].tsx` | unguarded entries, Pay button                        |
| `apps/academorix/mobile/__tests__/maestro/**`, `apps/academorix/help/src/internal/runbooks/testing.md`                                                                                                                                                 | current flows, prerequisites, persona accounts       |
| `cbc6fc6270:docs/history/REMAINING-TASKS.md` section 4, `cbc6fc6270:docs/history/MOBILE-UI-AUDIT.md`, `apps/academorix/help/src/internal/runbooks/mobile-release.md`                                                                                                                    | open mobile items, list virtualisation, EAS profiles |
| `services/platform/identity/tenancy/src/database/seeders/dev-seed-world.seeder.ts`                                                                                                                                                         | seed fallbacks                                       |

## Introduction

This spec defines what "the mobile app is tested" means and the work to get there. It has three
parts: an **inventory** of every route with what it reads, writes, which module it belongs to and
which states it must show; a **test matrix** of route × device class × locale × theme × dynamic
type × screen reader, with each cell marked automated or manual; and a **fix list** of every known
defect as a requirement with acceptance criteria, so each fix has a test that proves it.

Automation runs Maestro persona journeys against a seeded backend (local `encore run` with the
dev seed, or staging once seeded), captures screenshots per locale and device class, and checks
the API contracts the screens depend on. It runs on simulators in CI through an EAS workflow, with
a GitHub macOS job as fallback.

**Users:** the Coach, the Guardian, the Athlete (13+ and adult), the Front-Desk Coach, the
Tester (person running the device checklist), the CI Runner, the Mobile App.

**Business outcome:** every release candidate passes the automated suite on phone and tablet in
English and Arabic, the device checklist is signed off, and the App Store submission has no known
rejection reason.

**In scope:** all 102 routes; iPhone 6.1" and 6.9", iPad 11" and 13" in portrait, landscape and
Split View; `en`, `ar`, `ru`; light and dark; default and XXL (accessibility) text; VoiceOver;
Maestro flows, screenshot assertions, API contract specs, CI; the fixes listed in Requirements
10–19; the seed data the journeys need.

**Out of scope:** Android device coverage beyond a smoke run on one emulator (a later spec);
console and landing tests (`apps/academorix/journeys` projects already cover them); building the modules that
are off (studio, wallet, messages …) — this spec only makes their entry points honest; Apple Pay
and real cards (physical-device checklist in `apps/academorix/help/src/internal/runbooks/testing.md`).

**Measurable success:** the six top journeys pass on iPhone 17 Pro and iPad Pro 13" simulators in
`en` and `ar` in CI (criterion 6.1, 9.2); the inventory check reports 0 routes missing from the
inventory (criterion 1.3); the sign-out isolation flow passes across three personas (criterion
12.1); account deletion exists and is reachable in ≤ 3 taps from Settings (criterion 16.1).

## Glossary

| Term                | Definition                                                                                                                                                                                                 |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Route               | One file under `apps/academorix/mobile/src/app` that renders a screen (not `_layout.tsx`, not `+native-intent.tsx`).                                                                                                      |
| Route Inventory     | The table in design.md § "Route inventory" listing every Route with persona, purpose, read hooks, module, write hooks, states and deep link.                                                               |
| Device Class        | One of: Phone S (iPhone 6.1", e.g. iPhone 17), Phone L (iPhone 6.9", e.g. iPhone 17 Pro Max), Tablet M (iPad 11"), Tablet L (iPad 13"); each in portrait or landscape; tablets also in Split View ½ and ⅓. |
| Width Class         | `compact` (< 600 pt), `medium` (600–899), `expanded` (≥ 900), from `lib/layout.ts`.                                                                                                                        |
| Locale              | `en`, `ar` (right-to-left), `ru`.                                                                                                                                                                          |
| Text Size           | `default` or `XXL` (iOS Accessibility Extra Extra Extra Large, the largest accessibility size).                                                                                                            |
| Matrix Cell         | One combination of Route × Device Class × Locale × Theme × Text Size × Screen Reader, marked `auto`, `manual` or `n/a`.                                                                                    |
| Journey             | A Maestro flow that signs in as a seeded Persona Account, performs a task and signs out.                                                                                                                   |
| Persona Account     | A seeded person from `apps/academorix/help/src/internal/standards/demo-accounts.md`: Lina Park (coach), Omar Haddad (coach + parent), Sara Al Mansoori and Khalid Al Mansoori (guardians), Zain Rahman (athlete, 15), Maya Khoury (athlete, 19).  |
| Seeded Backend      | Local `encore run` after `pnpm --filter @academorix/backend seed:dev`, or staging after `packages/academorix/cli/src/core/scripts/deploy/seed-env.sh staging`.                                                                               |
| Screenshot Baseline | A reviewed PNG per Journey step × Device Class × Locale × Theme stored under `apps/academorix/mobile/__tests__/maestro/baselines/`.                                                                                            |
| Contract Spec       | A Playwright API test in `apps/academorix/journeys/src/__tests__/mobile-contract/` that calls the endpoint behind a screen's hooks as a Persona Account and checks the response shape and the data the screen needs.                    |
| Disabled Module     | A module whose `MODULE_FLAGS` entry has `pilot: false`, in a staging or production build.                                                                                                                  |
| Entry Point         | A tab, row, button or link that navigates to a Route.                                                                                                                                                      |
| Session Isolation   | After sign-out and a different person's sign-in, no data, setting or device registration of the previous person is visible or active.                                                                      |
| Device Checklist    | The manual checks in design.md § "Manual matrix" plus `apps/academorix/help/src/internal/runbooks/testing.md` § "Physical-device-only checks".                                                                                                   |

## Requirements

### Requirement 1: Keep a complete route inventory

**User Story:** As the Tester, I want one list of every screen with its data, module and states,
so that I know what "test every piece" means and when it is done.

#### Acceptance Criteria

1. THE Route Inventory SHALL list every Route with its persona group, purpose, read hooks, module flag, write hooks, states handled in code and deep link.
2. THE Route Inventory SHALL mark every Route that belongs to a Disabled Module and every Route presented as a sheet or modal.
3. WHEN a Route is added, renamed or removed under `apps/academorix/mobile/src/app`, THE inventory check (`apps/academorix/mobile/scripts/check-route-inventory.mjs`) SHALL fail CI until the Route Inventory is updated.
4. THE Route Inventory SHALL group Routes by persona: entry and auth, coach, coach and staff, family, athlete, shared.

### Requirement 2: Work on every device class

**User Story:** As a coach on an iPad or a parent on a large phone, I want every screen to fit and
read well, so that the app is usable on the device I own.

#### Acceptance Criteria

1. THE Mobile App SHALL render every Route without clipped text, overlapping elements or horizontal scroll on Phone S, Phone L, Tablet M and Tablet L in portrait.
2. WHERE the device is a tablet, THE Mobile App SHALL support landscape and Split View ½ and ⅓, and SHALL pick the layout from the Width Class, never from the device type.
3. WHERE the Width Class is `medium` or `expanded`, THE sign-in, forgot-password and onboarding screens SHALL render inside a centred frame no wider than 560 pt.
4. WHERE the device is a tablet, THE persona tab set SHALL render as an iPadOS sidebar-adaptable tab bar anchored to the app's own window, never centred across a Split View partner.
5. WHERE the Width Class is `medium` or `expanded`, THE Today, Roster and Plans tabs SHALL show master and detail side by side, and THE detail pane SHALL update without pushing a route.
6. WHEN the window is resized across a Width Class boundary, THE Mobile App SHALL keep the selected item and scroll position.

### Requirement 3: Speak English, Arabic and Russian correctly

**User Story:** As a guardian who reads Arabic or Russian, I want the whole app in my language and
laid out for it, so that I do not meet English or broken text.

#### Acceptance Criteria

1. THE Mobile App SHALL offer `en`, `ar` and `ru` in Settings and in the onboarding language step.
2. WHEN a member switches between a left-to-right and a right-to-left Locale, THE Mobile App SHALL show the new layout direction after one automatic restart without requiring the member to quit the app manually.
3. WHILE the Locale is `ar`, THE Mobile App SHALL render every heading, large title and eyebrow in a font that has Arabic glyphs and with letter spacing 0.
4. THE Mobile App SHALL take every user-visible string, accessibility label and alert text from the `packages/figentra/i18n` catalogues; THE i18n check SHALL report 0 literal user-visible strings under `apps/academorix/mobile/src/app` and `4ac8364c97:apps/mobile/components`.
5. THE `ar` and `ru` catalogues SHALL have a value for every key in `en`.
6. WHILE the Locale is `ar`, THE Mobile App SHALL mirror navigation chevrons, the tab order and progress fills, and SHALL keep numbers, money and codes left-to-right.
7. WHILE the Locale is `ru`, THE Mobile App SHALL fit labels up to 40 % longer than English without truncating buttons or tab labels.

### Requirement 4: Respect theme, text size and contrast

**User Story:** As a member with low vision or a dark-mode preference, I want readable screens,
so that I can use the app comfortably.

#### Acceptance Criteria

1. THE Mobile App SHALL render every Route in light and dark theme using theme tokens only, with text contrast of at least 4.5:1 (3:1 for text ≥ 18 pt bold).
2. WHILE the Text Size is XXL, THE Mobile App SHALL keep every primary action reachable and every label readable, wrapping or scrolling instead of truncating.
3. WHERE iOS "Increase Contrast" is on, THE Mobile App SHALL keep borders and muted text at the contrast in criterion 4.1.
4. WHERE iOS "Reduce Motion" is on, THE Mobile App SHALL replace animated transitions and the elite-card sheen with static states.

### Requirement 5: Be fully operable with VoiceOver and addressable by tests

**User Story:** As a blind guardian, I want every control announced with its purpose, so that I can
use the app with VoiceOver; as the Tester, I want stable handles for automation.

#### Acceptance Criteria

1. THE Mobile App SHALL give every pressable element an accessibility role and a translated accessibility label that names its action and its object.
2. THE Mobile App SHALL give every element a Journey taps or asserts a stable `testID` following `<route>.<element>` (for example `attendance.submit`).
3. WHEN a toast, error or sheet appears, THE Mobile App SHALL announce it to VoiceOver.
4. THE Mobile App SHALL never use colour as the only signal of a state (attendance, overdue, status pills).

### Requirement 6: Automate the persona journeys

**User Story:** As the Tester, I want each persona's core tasks automated end to end, so that a
regression is caught before a release.

#### Acceptance Criteria

1. THE Journey suite SHALL include at least: family home → RSVP → schedule → payments → invoice; family safety → pickup code issue → cancel; coach today → attendance submit → session safety → verify pickup; athlete home → progress → goals; multi-user sign-out isolation; Arabic switch and RTL check.
2. EVERY Journey SHALL sign in as a Persona Account with the password read from `-e DEMO_PASSWORD`, and SHALL sign out at its end.
3. THE Journey suite SHALL sign in through the account list on development and through typed email (`-e EMAIL`) on staging.
4. THE fixture-era flows (`apps/academorix/mobile/__tests__/maestro/{family,coach,athlete,complete-qa}.yaml`, `subflows/launch.yaml`, `subflows/sign-in.yaml`) SHALL be removed or ported, and THE sign-out subflow SHALL work for every persona tab set.
5. EVERY Journey SHALL tap and assert by `testID` where one exists, and by translated text only where no `testID` exists.
6. IF a Journey's prerequisite seed data is missing, THEN THE Journey SHALL fail at its first step with a message naming the missing data.

### Requirement 7: Assert screenshots per locale and device

**User Story:** As the owner, I want screenshots of every journey step per locale and device, so
that I can see layout regressions without a device.

#### Acceptance Criteria

1. EVERY Journey step that changes the screen SHALL take a screenshot named `<journey>-<step>-<device>-<locale>-<theme>`.
2. THE screenshot comparison SHALL fail when a screenshot differs from its Screenshot Baseline by more than 1 % of pixels outside masked dynamic regions (clock, countdowns, avatars).
3. THE CI run SHALL publish the screenshots and the diffs as build artefacts.

### Requirement 8: Check the API contracts the screens depend on

**User Story:** As the Tester, I want the data each screen needs checked at the API, so that an
empty or broken screen is traced to the backend or the seed, not guessed at.

#### Acceptance Criteria

1. THE Contract Specs SHALL call, as each Persona Account, the endpoints behind the read hooks of every Route in the pilot set and SHALL assert the response matches the `@academorix/api` type and is non-empty where the Journey needs data.
2. THE Contract Specs SHALL assert that a guardian receives `not_found` for another family's athlete, invoice and pickup overview.
3. THE Contract Specs SHALL run against the local Seeded Backend and against staging, skipping only with a printed reason.

### Requirement 9: Run the suite on simulators in CI

**User Story:** As the release operator, I want the suite to run on every main-branch change and
before every production release, so that a red suite blocks shipping.

#### Acceptance Criteria

1. THE EAS workflow `apps/academorix/mobile/.eas/workflows/e2e.yml` SHALL build an iOS simulator binary of the `e2e` profile and run the Journey suite on an iPhone and an iPad simulator.
2. THE `e2e` workflow SHALL run on pull requests touching `apps/academorix/mobile/**` (smoke tag) and on pushes to `main` and before `production.yml` (full suite in `en` and `ar`).
3. WHERE the EAS `maestro` job is unavailable, THE GitHub workflow `.github/workflows/mobile-e2e.yml` SHALL run the same suite on a `macos-15` runner.
4. THE CI run SHALL obtain the demo password from the CI secret store (Infisical `/ci` via OIDC or an EAS secret) and SHALL never print it.

### Requirement 10: Hide entries to disabled modules and to unavailable actions

**User Story:** As a guardian on the pilot, I want no button that leads to "Coming soon" or to a
payment that cannot happen, so that the app feels finished.

#### Acceptance Criteria

1. WHILE a module is a Disabled Module, THE Mobile App SHALL render no Entry Point to its Routes — including Wallet, Orders, Help requests (financeOps), the access log, front desk, award a special card and Footbar.
2. THE Coach tab set SHALL not show the Notes tab until a notes read model exists, or SHALL show real notes.
3. WHILE card payments are `not_set_up` and the wallet has no usable credit, THE invoice screen SHALL not show the Pay button and SHALL show how to pay the academy instead.
4. THE route-to-module map SHALL map `/safety/access` to `accessLog` and the awards UI to `awards`.

### Requirement 11: Keep the onboarding and security links honest

**User Story:** As a new member, I want every onboarding step to open something real.

#### Acceptance Criteria

1. IF a Route linked from onboarding or Settings does not exist (`/security/passkeys`, `/security/two-factor`), THEN THE Mobile App SHALL not render the link.
2. WHEN the personal journey auto-opens, THE Journey suite SHALL be able to finish it or put it off with a `testID`-addressable "Finish later".

### Requirement 12: Isolate sessions on sign-out

**User Story:** As a parent who shares a family iPad, I want the next person to see none of my
children's data after I sign out.

#### Acceptance Criteria

1. WHEN a member signs out and a different member signs in on the same device, THE Mobile App SHALL show none of the previous member's people, invoices, messages, scope choice or cached screens.
2. WHEN a member signs out, THE Mobile App SHALL unregister the device's push token for that member before the session ends.
3. WHEN a member signs out, THE Mobile App SHALL delete that member's device-stored keys (scope per academy, pending document files, card tiers, assistant notice) and SHALL reset the analytics identity.
4. WHEN a member signs out, THE Mobile App SHALL unmount every persona stack before clearing the query cache, so that no mounted screen refetches with the next session.

### Requirement 13: Seed what the journeys need

**User Story:** As the Tester, I want the demo world to look like a real academy, so that screens
are tested with realistic data.

#### Acceptance Criteria

1. THE dev seed SHALL give every pickup person and guardian a real first and last name; no record SHALL be named "Guardian".
2. THE dev seed SHALL give every session a sport-specific title (for example "U12 Swim — technique"), not "Today's session".
3. THE dev seed SHALL make at least one athlete per team eligible, give every enrolled athlete card ratings, and give Zain Rahman and Maya Khoury progress history (attendance, PBs, goals with check-ins).
4. THE dev seed SHALL give Lina Park a session today that opens its register within the run window, and Sara Al Mansoori at least two open invoices.

### Requirement 14: Behave predictably offline

**User Story:** As a coach at a pool with poor signal, I want to take attendance offline and have it
sent later.

#### Acceptance Criteria

1. WHILE the device is offline, THE Mobile App SHALL show cached screens with an "Offline" banner and SHALL distinguish "device offline" from "Academorix unreachable".
2. WHILE the device is offline, THE attendance register and RSVP SHALL queue writes with their idempotency keys and SHALL send them when connectivity returns.
3. IF a queued write is rejected (`aborted`, `failed_precondition`), THEN THE Mobile App SHALL show it in a conflict list for the member to resolve.

### Requirement 15: Deliver push notifications end to end

**User Story:** As a guardian, I want a push for an invoice reminder or an announcement that opens
the right screen.

#### Acceptance Criteria

1. WHEN a push arrives and is tapped, THE Mobile App SHALL open the Route named in its payload, or Coming soon when that Route's module is off.
2. THE push text SHALL name no child and carry no special-category data.
3. THE Journey suite SHALL test push routing with a simulated notification payload (`xcrun simctl push`).

### Requirement 16: Let a member delete their account in the app

**User Story:** As a member, I want to delete my account from the app, as the App Store requires.

#### Acceptance Criteria

1. THE Settings screen SHALL offer "Delete account", reachable in at most three taps from any persona's Me or Family tab.
2. WHEN a member confirms deletion (with a re-authentication), THE identity service SHALL schedule the account's deletion, sign out every session and return a confirmation the app shows.
3. IF the member is the only guardian paying an open invoice or the academy owner, THEN THE identity service SHALL refuse with a reason the app shows, and SHALL tell the member who to contact.

### Requirement 17: Lock with biometrics

**User Story:** As a guardian, I want the app to lock when I leave it, so that a borrowed phone
does not show my children's medical cards.

#### Acceptance Criteria

1. WHERE biometric unlock is on, WHEN the app returns from the background after 30 seconds, THE Mobile App SHALL cover the content and ask for Face ID / Touch ID, with the passcode as fallback.
2. WHILE the app is in the app switcher, THE Mobile App SHALL show a privacy cover on screens showing special-category data.

### Requirement 18: Open deep links and universal links

**User Story:** As a guardian tapping an academy link, I want the app to open on the right screen.

#### Acceptance Criteria

1. THE academorix.com origin SHALL serve `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` as specified in `apps/academorix/help/src/internal/runbooks/mobile-release.md` step 8.
2. WHEN `https://academorix.com/s/<token>` or `/ar/s/<token>` is opened on a device with the app, THE Mobile App SHALL open `/s/[token]`.
3. WHEN any `academorix://<route>` link from the Route Inventory is opened while signed out, THE Mobile App SHALL show sign-in and SHALL continue to the Route after sign-in.

### Requirement 19: Stay fast with real data

**User Story:** As a coach with a 40-athlete roster and a long message history, I want lists to
scroll smoothly.

#### Acceptance Criteria

1. THE roster, register, messages, notifications, orders and schedule lists SHALL use a virtualised list.
2. THE Mobile App SHALL cache remote images (avatars, card photos) on disk.
3. ON the iPhone 17 Pro simulator with the demo world, THE Today, Home and Roster tabs SHALL render their first content within 1.5 s of a warm launch.

### Requirement 20: Gate releases on the suite and the device checklist

**User Story:** As the owner, I want a release to ship only after the suite and the device checks
pass.

#### Acceptance Criteria

1. THE production release runbook SHALL require a green `e2e` workflow run for the release commit and a signed-off Device Checklist.
2. THE Device Checklist SHALL list every `manual` Matrix Cell group with who ran it, on which device, and the result.
