# Spec 057 — tasks (v1.1)

Brief: `brief.md`. Library ADR: `docs/adr/0002-alternate-app-icons.md`. Release: **v1.1, after
1.0**. Nothing here blocks the launch line.

**Sizes.** S ≤ ½ day · M ≈ 1–2 days · L ≈ 3–5 days (one PR each; split an L if it grows).

**Owners** (TASKLIST convention). **C** = Claude, with the agent named (`mobile-builder`,
`console-builder`, `service-builder`, `test-engineer`). **G** = GLM, mechanical work reviewed by
Claude. **Y** = the owner or a human.

**Rules for every task.**

- Do not implement past the task.
- Hooks come from `@academorix/api/react` only.
- Strings go in `packages/figentra/i18n/locales/{en,ar,ru}.json`.
- Settings keys: `settings.ts` → `pnpm settings:gen` → EN / AR labels.
- Stage explicit paths. `pnpm verify` stays green, and so does `encore test` for service tasks.
- Console PRs include the 051 checklist. Mobile PRs keep light and dark, RTL, and the a11y
  labels.

Order: waves run top to bottom. Tasks inside a wave can run in parallel unless **Deps** says
otherwise.

## Wave 0 — decisions and spikes

| Id | Task | Size | Owner | Deps | Done means |
| --- | --- | --- | --- | --- | --- |
| V.1 | Owner decisions in brief §8: icon colourways, account-mail branding rule, BIMI yes/no, minor own-login age and peer DMs, digest day/time; mark the brief's MVP cut accepted | S | Y | — | the answers are recorded in a `decisions.md` beside this file; the brief's §8 points to it |
| V.2 | Spike: `expo-alternate-app-icons` 8.x on SDK 57. Prebuild iOS + Android, one alternate icon with light/dark/tinted, the iOS 18 home screen in dark and tinted, the Android 13 themed icon, the alias switch on background, `supportsAlternateIcons`; also try an Icon Composer `.icon` primary for iOS 26 | S | C `mobile-builder` | — | ADR 0002 is Accepted (or names the fallback) with device screenshots; the exact version is pinned in the workspace catalog; the spike branch is deleted |
| V.3 | Icon art: 4 base variants + 6 colourways, each as iOS light/dark/tinted 1024 px and Android foreground/monochrome + background colour, plus picker previews | M | Y (designer) → G (export) | V.1 | the files are under `apps/mobile/assets/brand/icons/<id>/`; a script check confirms every variant has all 6 files at the right sizes |

## Wave 1 — foundations

| Id | Task | Size | Owner | Deps | Done means |
| --- | --- | --- | --- | --- | --- |
| V.4 | Primary icon: `app.json` `ios.icon` → `{ light, dark, tinted }` (or the `.icon` file, if V.2 picked it) | S | C `mobile-builder` | V.2, V.3 | an EAS preview build shows the right icon in iOS 18 light, dark and tinted; Android is unchanged |
| V.5 | `APP_ICON_VARIANTS` in `@academorix/domain` (id, i18n label, preview); settings key `appearance.appIcon` (academy + member, lockable, validated against the variant ids) | S | C `service-builder` | V.1 | the key appears in `/me/config` effective values; a domain test fails on an unknown id; EN/AR labels exist |
| V.6 | `brandingFor(tenantId)` in `services/platform/tenancy` (internal endpoint): name, short name, logo pair, email palette, theme wire, sender name, reply-to, `source`; plan gate on `academyBranding`; fallback chain; cache invalidated by `tenant-updated`; 2 s deadline at the callers | M | C `service-builder` | — | unit tests cover full branding, no logo, no theme, a failing contrast, a missing entitlement (fallback) and a tenant-update invalidation; the `INTEGRATION(042)` comment in `theme.ts` is gone |
| V.7 | Branding settings keys: `branding.email.fromName` (sanitiser), `branding.email.replyTo` (verified by code), `branding.push.academyName`, platform `branding.fallback`; `marketing.emailFromName` falls back to `fromName` | S | C `service-builder` | V.6 | the sanitiser tests reject CR/LF, quotes, `<>`, `@`, URLs, over-64 names and "Academorix" impersonation; reply-to stays unused until verified |
| V.8 | Account-scope keys: `appearance.mode`/`preset`/`textSize` (043's), `appearance.reduceMotion`, `appearance.haptics`, `locale.calendar`, `locale.weekStart`, `privacy.analytics` | M | G → C review | — | the keys are declared and generated, EN/AR labels exist, and `UserSettings` renders the mobile ones with no screen change |

## Wave 2 — app icon and branding surfaces

| Id | Task | Size | Owner | Deps | Done means |
| --- | --- | --- | --- | --- | --- |
| V.9 | `lib/app-icon.ts`, the only importer of the library (unit test enforces it); the plugin config in `app.json` with every variant | S | C `mobile-builder` | V.2, V.3, V.5 | `expo prebuild` lists every alternate icon (iOS) and alias (Android); the grep test is green |
| V.10 | Mobile Settings → Appearance → **App icon** picker: preview grid, check + label for the current one, the iOS alert explainer, the Android "applies when you leave the app" note, haptics, hidden when unsupported or locked; event `app_icon_changed` | M | C `mobile-builder` | V.9 | a device test switches each variant on iOS and Android; VoiceOver/TalkBack read the name and selection; light/dark/RTL screenshots are attached |
| V.11 | Academy-default offer sheet on foreground or academy switch (never auto-switch; a dismissed offer stays dismissed per variant) | S | C `mobile-builder` | V.10 | a unit test covers the offer logic (member override, locked, dismissed, academy switch); the device check shows the sheet once |
| V.12 | Console Settings → Branding → **App icon** card: picker, phone previews light/dark/tinted, "Members can change it" (lock) | S | C `console-builder` | V.5 | saving updates `/me/config` for members; the lock hides the mobile picker; the 051 checklist passes |
| V.13 | Notifications: every send takes `brandingFor` (frame + From display name + reply-to); `fromWithName` used for every academy mail, not only marketing | S | C `service-builder` | V.6, V.7 | `emails.test.ts` covers the academy name in From, the address unchanged, reply-to set only when verified, and fallback when the entitlement is off |
| V.14 | Identity mailer: academy frame for verify / magic-link / reset when exactly one academy context is known (invite token, workspace hint, single membership); security mails stay Academorix | M | C `service-builder` | V.1, V.6 | tests cover each context source, two memberships (→ Academorix) and new-sign-in (always Academorix) |
| V.15 | Email dark mode: `prefers-color-scheme: dark` styles with the academy dark band + dark logo; the forced-inversion guards are kept | M | C `service-builder` | V.6 | the PR carries screenshots in Apple Mail light/dark, the Gmail app dark and Outlook dark; the `theming.test.tsx` snapshot is updated |
| V.16 | Email RTL polish: `<bdi>`/`dir="auto"` around the academy name, person names and amounts; the recipient's `appearance.digits`; native Arabic review of templates + `frameCopy` | S | C `service-builder` + Y review | — | a test renders an Arabic mail with a Latin academy name in the right order; the reviewer's sign-off is noted in `docs/EMAILS.md` (closes open item 6) |
| V.17 | Deliverability: DMARC `p=none` → `p=quarantine` after 2 weeks of reports; `List-Unsubscribe` one-click on non-mandatory mail; BIMI only if V.1 says yes (VMC/CMC + SVG Tiny PS) | S | Y (DNS, certificate) + C docs | V.1 | DNS records are live (checked with `dig`); `docs/EMAILS.md` is updated, saying BIMI only ever shows the Academorix logo |
| V.18 | Push: the academy short name in the iOS `subtitle` / Android title prefix for members of 2+ academies; `branding.push.academyName` off switch; safeguarding pushes unchanged | S | C `service-builder` | V.6, V.7 | tests cover 1 vs 2 academies, the switch off, and a safeguarding push with no child name |
| V.19 | D4 PDFs take `AcademyBranding`: letterhead logo + name + primary rule, "Powered by" footer, RTL with the embedded Arabic font, fallback letterhead | M | C `service-builder` | V.6, X.63 | invoice PDFs in EN and AR for a branded and an unbranded academy are attached to the PR |
| V.20 | Console sign-in on the subdomain reads the bootstrap `academy` hint (the local-memory fallback is removed once 042's bootstrap is live); academy name in `<title>` | S | C `console-builder` | V.6 | an e2e test on `<slug>.academorix.app/sign-in` shows the logo and name; an unknown slug shows the product carousel; the 051 checklist passes |
| V.21 | Plan-gate proof: one test per surface (email, push, PDF, sign-in, app-icon academy default) showing Academorix branding when `academyBranding` is not in the plan | S | C `test-engineer` | V.13–V.20 | all the tests are green in `encore test` + console e2e |

## Wave 3 — settings by persona

| Id | Task | Size | Owner | Deps | Done means |
| --- | --- | --- | --- | --- | --- |
| V.22 | Mobile Settings IA (brief §5.2): sections Account · Appearance · Language and region · Notifications · persona section · Privacy and data · Connected · Help/About; a section shows only when the persona has a key in it; rows come from 049 definitions + `ui.customPage` | L | C `mobile-builder` | V.8 | each persona (family, adult athlete, minor athlete, coach, front desk, owner) gets a screenshot set; nothing a persona can't use is shown; no hard-coded persona checks (driven by definitions + server answers) |
| V.23 | Notifications as 049 keys with `ui.customPage: "notifications"` (the store stays in `services/platform/notifications`); one quiet-hours default (settles 21:00 vs 22:00 between `ONBOARDING_QUIET_HOURS` and the domain default); academy can lock a channel off | M | C `service-builder` | V.1 | a single default constant is used in both places; the lock test passes; mandatory kinds still bypass quiet hours |
| V.24 | Accessibility settings wired: text size (font scale cap 200 %), the reduce-motion override fed into every `useReducedMotion` caller, the haptics switch through one `lib/haptics.ts` wrapper (a grep test bans direct `expo-haptics` imports elsewhere); added to the personal journey's appearance step | M | C `mobile-builder` | V.8 | the device check at the largest text size shows no clipped labels on Settings, Home and the onboarding steps; the grep test is green |
| V.25 | Guardian: `payments.autopay.enabled` (per academy) + academy `payments.autopay.allowed`; 3-day heads-up notice before each charge (G8); `payments.receipts.email` | M | C `service-builder` + `mobile-builder` | V.22 | an e2e test turns on autopay, gets the heads-up and is charged with Stripe test mode; an academy with autopay disabled hides the row |
| V.26 | Minor child-safety keys: `privacy.profile.visibility` (platform floor for minors, `stricterOnly`), `privacy.leaderboards`, `minor.messaging.guardianCopy` (platform locked), `minor.messaging.peers`, `minor.ownLogin.minAge` | M | C `service-builder` | V.1 | tests show that a minor cannot loosen visibility, the academy cannot turn off guardian copy, and peer DMs are refused when off |
| V.27 | Coach keys + screens: `coach.availability` (custom page, with exceptions, C5), `coach.session.defaultMinutes`, `coach.session.reminderMinutes`, `coach.rsvpSummary.at`, `attendance.defaultStatus` / `lateAfterMinutes` / `closeAfterHours` / `offline` | L | C `service-builder` + `mobile-builder` | V.22 | scheduling reads availability for conflicts; attendance uses the defaults; device screenshots of the coaching section |
| V.28 | Front-desk keys: `frontDesk.defaultBranch`, `frontDesk.scanner.feedback`, `frontDesk.kiosk.autoSignOutMinutes`, `reception.checkin.requireCode` | S | C `service-builder` + `mobile-builder` | V.22 | the kiosk signs out after the set minutes (test with a mocked clock); the scanner honours feedback |
| V.29 | Console Settings → **Member defaults**: every academy-scope member key with its default + lock, on the 049 framework page, with the audit trail visible (O7) | M | C `console-builder` | V.8, V.23, V.26–V.28 | an admin changes a default and a lock; the member sees the effective value and the lock state; the audit row shows who and when |
| V.30 | Account data export: `POST /me/data-export` (async; branded email with a signed, expiring link; rate-limited), plus a row in Privacy and data | M | C `service-builder` + `mobile-builder` | V.13 | the export contains the caller's own data only (isolation test); the link expires; the request is audited |

## Wave 4 — first run

| Id | Task | Size | Owner | Deps | Done means |
| --- | --- | --- | --- | --- | --- |
| V.31 | Land PR #34 (spec 053: stories, push primer, verify-email, first-run checklist) — prerequisite, tracked as TASKLIST 5.3 / 5.5 / 5.8 | — | C | — | #34 is merged; the rest of wave 4 builds on its checklist and primer |
| V.32 | Welcome screen before sign-in: 3 value slides, "Sign in", "I have an invite", "Find my academy"; branded from the bootstrap `academy` hint (invite / universal link) | M | C `mobile-builder` | V.6, V.31 | a fresh install shows the welcome; an invite link shows the academy's logo; reduce motion stops the slide animation; RTL screenshots are attached |
| V.33 | Academy pick in the first run for 2+ memberships (reuses `switch-academy`, sets the session via `useSwitchTenant`) | S | C `mobile-builder` | V.31 | a test account with 2 academies is asked once and lands in the chosen one |
| V.34 | Generalise `push-primer` into one permission primer (push, camera, calendar, biometrics), asked at first use only | M | C `mobile-builder` | V.31 | a unit test enforces that the primer is the only caller of each OS prompt; denied shows "Open Settings" |
| V.35 | Profile completion step: photo, phone, preferred name; guardian emergency contact | M | C `mobile-builder` + `service-builder` | V.31 | skippable; progress counts in the first-run checklist; the PII table in `AGENTS.md` is updated where needed |
| V.36 | Guardian child setup per child: medical card, pickup people, consents, documents (links into the TASKLIST 4.4 checklist) | L | C `mobile-builder` | V.31, 4.4 | a guardian with 2 children completes setup for both; each item deep-links to its existing screen; e2e test |
| V.37 | Coach roster intro: my teams → my athletes (medical-card access explained) → first-attendance walk-through → set availability | M | C `mobile-builder` | V.27, V.31 | shown once per coach per academy; replayable from Settings → Tours |
| V.38 | Athlete first run: adult (goals, wearable connect) and minor (the minor-safe explainer, guardian-managed items read-only, own login gated by `minor.ownLogin.minAge`) | M | C `mobile-builder` | V.26, V.31 | separate e2e tests for an adult and a minor account |
| V.39 | Front-desk first run: branch pick, camera primer, practice scan, kiosk explainer | S | C `mobile-builder` | V.28, V.34 | the device check runs a practice scan with no real check-in written |
| V.40 | First-run quality gate: Maestro flow per persona (family, adult athlete, minor athlete, coach, front desk, owner), translations ar/ru, VoiceOver/TalkBack pass | M | C `test-engineer` + G (strings) + Y (device a11y) | V.32–V.39 | all 6 flows are green in CI; the a11y findings are fixed or ticketed |

## Wave 5 — MVP recommendations

| Id | Task | Size | Owner | Deps | Done means |
| --- | --- | --- | --- | --- | --- |
| V.41 | Smart RSVP reminder (G1): nudge only when the child usually attends and has no answer 24 h before | M | C `service-builder` | V.23 | a test shows that regular attendees get it, irregular ones and children with an answer don't, and quiet hours are honoured |
| V.42 | Weekly digests: family (G2), coach (C10), owner (O1), as branded emails using the `digest` template family | M | C `service-builder` | V.13, V.1 | each digest renders in EN/AR, is opt-out per member, and is sent at the V.1 day/time in the academy timezone |
| V.43 | Coach workload insights (C1) + attendance-at-risk list (C3) on coach Today | M | C `service-builder` + `mobile-builder` | — | the numbers match a fixture-free seeded academy; over 25 h is flagged with text, not only colour |
| V.44 | Progress nudges + goal check-ins (A1, A4) and the match-day card (A6) | M | C `mobile-builder` | V.23 | nudges respect `goals.reminders` and quiet hours; the copy is positive (owner copy review) |
| V.45 | Front-desk arrivals board (S1) + late-pickup alert (S2) | M | C `service-builder` + `mobile-builder` | V.28 | the alert fires 15 min after the session ends while a child is still unreleased; no child name in the push |
| V.46 | Branding health check card in console Branding (O2): logo contrast, dark logo missing, sender name, reply-to verified | S | C `console-builder` | V.7, V.12 | each finding links to its control; an all-green state is shown when nothing is wrong |
| V.47 | Guardian quick wins: sibling schedule (G11), two-tap absence report (G12), document-expiry countdown (G9) | M | C `mobile-builder` | V.22 | e2e test: a guardian with 2 children reports an absence and the coach sees it |
