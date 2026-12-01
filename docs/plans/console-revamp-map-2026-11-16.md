# Console revamp: the map and the order

- Date: 2026-11-16. Branch `claude/console-revamp-5e9f89`, cut from `build/integrate-2026-11-15` at `8397ea33e`.
- This file is the progress record of the console revamp build. It maps every board of the design to code,
  gives each a pull request id, names what the server lacks, and sets the order of work.
- Read with: `docs/plans/console-revamp-2026-11-13.md` (the plan: R1-01 to R1-38 and its decisions),
  `docs/standards/ui.md` (sections 5e, 5f, 5g), and the design copy at
  `/Users/akouta/Projects/figentra/academorix-console-design/` (`BOARDS.md`, `site/<canvas>/b/<Board>.png` and
  `.html`, `rules/`). Where the plan and a board disagree, the dated owner decisions in `rules/decisions/`
  decide.
- The design has 670 boards on three canvases. The plan's section 7 mapped about 100.

## 1. How to read the rows

| Column | Meaning |
| --- | --- |
| Board | the board's file name in `BOARDS.md`; a light twin is named beside it |
| Today | the address or the screen that holds this today, or "new" when nothing does. "map board" is a drawing of rules, built through the screens it describes |
| Code area | where the work lands. `d/` is `apps/console/src/components/dashboard/`, `p/` is `apps/console/src/components/platform/`, `c/` is `apps/console/src/components/`, `op/` is `apps/operator/src/` |
| PR | the plan's id (R1-01 to R1-38) or a new id (R1-39 onward, section 2). "hold" waits for the owner's word. "not ours" belongs to another session |
| Server gap | what the server lacks for the board. Empty means none is known |

How the "Server gap" column was filled, plainly: each board's needs were checked by keyword against the
generated client (`packages/academorix/api/src/generated/encore-client.ts`, 1,228 endpoint names) and the hook
files of `@academorix/api/react`. "No endpoint" or "no service" means the search found nothing. "To check" means
something close exists and the wave that builds the board reads it before the brief is written. No endpoint was
read line by line for this file.

Counted by the generator: 670 boards in `BOARDS.md`; 553 rows with a pull request id, 30 light twins grouped with their board, 80 boards that are not this session's (the mobile app, the archive, family-app phones, the landing session's Ops website screens, the sites session's page), 1 held for the owner's word, 6 that are not screens or are already built parts.

### Status

| Wave | State |
| --- | --- |
| A, the look and the frame | starting 2026-11-16 |
| B, what the pilot academy uses on day one | not started |
| C, everything else drawn | not started |

A row is done when its screen was compared with its board in English and Arabic, light and dark, at 1440 wide
and at phone width, its checks pass and `platform-reviewer` said PASS. Done rows are marked in section 5 as the
work lands.

### What was checked in the code for this file (the plan's section 13)

| Plan said "not verified" | Found on 2026-11-16 |
| --- | --- |
| A typed email code for the console | Not there. `services/platform/identity/better-auth.ts` loads `magicLink`, `passkey`, `twoFactor`, `phoneNumber`; no email code plugin. Server work before R1-07's code step |
| An email code for Ops | Not there on this branch. Branch `wip/ops-passwordless-2026-11-13` (`3d480f40e`) holds an unfinished, unreviewed `operator-sign-in.ts` with identity migration 27 |
| A per-person Assistant choice | `ai.permissions` exists (preset and custom switches, on from launch). Whether "asked once" is stored is still to read |
| The flag `console.shell.v2` | Not in `packages/academorix/api/src/flags.ts`. No revamp code exists |
| The balance read (M1) | `GET /commerce/admin/connect/balance` exists and returns the ledger's net balance; the three figures and the statement do not |
| A "needs you" split for Activity | Not there |
| Search across kinds | `react/search.tsx` exists |

## 2. New pull request ids

The plan's ids R1-01 to R1-38 keep their meaning. The boards drawn after the plan get the ids below.
R1-87, R1-99, R1-101 and R1-110 to R1-114 were added on 16 Nov, when the owner put everything drawn into the launch (section 6).

| Id | Wave | What |
| --- | --- | --- |
| R1-39 | A | Route drawers: 560, 760, 1040 and full; resize and remember; steps; the stack (three layers, two visible); focus modal; the live preview pane; the scrim |
| R1-40 | A | `Kpi` and `KpiGroup`: one KPI tile in every state, used by every stat tile |
| R1-42 | A | The 15 Nov night rules: the shared code field in motion, the external mark on links that leave, one size per row of chips and buttons, numbers and Latin digits |
| R1-41 | B | One rich text editor (toolbar, mentions, slash commands, field tokens, counter) |
| R1-44 | B | Dashboards per role: owner, marketing, enrolment; the role picker and reset |
| R1-45 | B | Set-up mode strip, the floating set-up guide, Home before go-live, the Requirements page |
| R1-46 | B | Practice academy, copy to live, the readiness check |
| R1-47 | B | The import workbook, the sheet editor, bulk edit in a sheet, the import stepper |
| R1-48 | B | White label, the brand kit, passes, the instant brand, the branded app pages (as Coming) |
| R1-49 | B | Registers and attendance |
| R1-50 | B | Check-in, reception, visitors, gates, bands and cards |
| R1-51 | B | Schedule: the calendar on the Pro agenda, the builder, term preview, matches, facilities, private sessions, maps |
| R1-52 | B | Imported history |
| R1-53 | B | Records: athlete, team, people 360, the create flow, the file scan states, athlete characters |
| R1-54 | B | Academorix ID links, staff assignments and transfers |
| R1-55 | B | Registration review, register an athlete, document check, e-signatures |
| R1-56 | B | Trials, offers and waitlist, leads |
| R1-57 | B | Safeguarding, the access log, consents, pickup |
| R1-58 | B | Medical, clearances, incidents |
| R1-59 | B | Emergency alert and hand-off; safety while suspended or read-only |
| R1-60 | B | Messages |
| R1-61 | B | Own senders: WhatsApp number and templates, SMS sender ID, email domain |
| R1-62 | B | Finance overview, invoices, the invoice record, part payments, the pay link page |
| R1-63 | B | Membership plans, pricing, booking policies, promotions, freeze, trial grant, notices |
| R1-64 | B | Session money: entitlements, exceptions, funding |
| R1-65 | B | Payroll and expenses |
| R1-66 | B | Disputes and pay methods |
| R1-67 | B | Schools that pay |
| R1-68 | B | ZATCA e-invoicing |
| R1-69 | B | The front desk till |
| R1-70 | B | Shop (console screens; the server is the build lane's freeze exception) |
| R1-71 | B | Plans: compare, change, Gulf prices, the first payment after a trial |
| R1-72 | B | Apps: the store front, a category, one app, your apps, buying, outside-app approval. It replaces the "Integrations Discover" part of R1-34, and the name "Integrations" (plan decision 3) gives way to "Apps" (owner, 13 Nov night) |
| R1-73 | B | Billing and usage: meters, caps, overage, packs |
| R1-74 | B | App pages: wearables, live streaming, accounting |
| R1-75 | B | Ops: catalogue, prices, publish, billing sync, usage ledger |
| R1-78 | B | Settings pages redrawn (You and Academy), branches on the map, the season calendar, staff photos in the new frame |
| R1-79 | B | Confirm it's you, stations and the station lock screen |
| R1-80 | B | Support centre, developer workbench and API, vendor keys |
| R1-81 | B | Modules off and on, enrolment fields, season rollover, family invites by text |
| R1-82 | B | Close academy and the certificate of erasure |
| R1-83 | B | Weekly digests, calendar sync, notification wording |
| R1-76 | C | Reports: the index, one report, scheduled reports |
| R1-77 | C | Finance reports: session funding, budgets, ledger export, two currencies |
| R1-84 | C | Sports: set-up, fixtures, a meet, assessments and rounds |
| R1-85 | C | The player card: system, tiers, studio, team cards, flip, image, stylised figure |
| R1-86 | C | Match day: live panels and reports |
| R1-88 | C | Coach Studio: boards, live, sports, surfaces, comments, formations, export, Studio AI |
| R1-89 | C | Coach Studio: session plans, drills, season |
| R1-90 | C | Coach Studio parity: zone instructions, ball starter and cue, find your moment (the owner named it "before Oryx": it is pulled to the front of wave C) |
| R1-91 | C | Match video and highlight reels |
| R1-92 | C | Coach notes, self and peer assessment |
| R1-93 | C | Community: home, spaces, post, composer, moderation, rules, sharing, before it opens |
| R1-94 | C | Live and replays |
| R1-95 | C | Marketing: overview, campaigns, composer, audiences, results, A/B, WhatsApp |
| R1-96 | C | Marketing: consent ledger, templates, automations, referrals, contact import |
| R1-97 | C | Reputation |
| R1-98 | C | Media library, the one media picker, take-down |
| R1-100 | C | In-app messages |
| R1-102 | C | Analytics: overview, website and sign-up, search, social |
| R1-103 | C | The Assistant's composer, answer, pill, @ menu, attach, citations, guides |
| R1-104 | C | The Assistant leads: Home brief, the Today queue, prepared actions on attendance, money and marketing |
| R1-105 | C | Assistant settings: yours (memory, permissions) and the academy's (autonomy) |
| R1-106 | C | Term report drafts |
| R1-107 | C | Organization: overview, members, add an academy, the map, billing |
| R1-108 | C | Ops: workbench, Ops assistant, step-up policy, module switches, triage, incidents |
| R1-109 | C | Routines |
| R1-87 | C | Media day: set-up, team sets, review, the app page. Built and kept switched off until its privacy assessment is signed |
| R1-99 | C | Showcase: home, editor, clip, collage, output, the render queue |
| R1-101 | C | Ads: the app and the Marketing page. Built and kept switched off until its privacy assessment is signed |
| R1-110 | C | Recognition: awards catalogue, templates, issue and revoke, trophies, certificates, awards night |
| R1-111 | C | Gradings: list, plan a grading, the record |
| R1-112 | C | Verification: academy and coach verification, renewals, staff credentials, identity checks, verified marks, the person hover card |
| R1-113 | C | Workforce (Operations): tasks today, task templates, opening and closing, the duty rota, the overview |
| R1-114 | C | Inventory (Operations): the list, one item, issuing equipment |
| R1-115 | B0 | The settings banner (owner, 17 Nov; UI-STANDARD-NOTICE B1 to B9): one platform primitive `SettingsBanner`, a strip at the top of every settings page (168 px computer, 120 px phone, the settings column's width, the card's radius and keyline, fading at the foot), drawn from tokens and real components like the `ChoiceCards` previews, never a screenshot; an optional foot row with the page's one action; still by default (a clip of 30 s or less only with a play button, muted, captioned, never under Less motion); dimmed with the plan or add-on chip where the academy lacks the capability; folds with "Pictures in settings"; a found row (R1 to R12) scrolls past it; one composition per settings page, drawn by the design lane |
| R1-116 | B0 | Records open in a side panel (default) or a full page (P1): the route-drawer host (R1-39) reads the person's choice and draws the same address as a page with Back; work surfaces, wizards and create flows keep their own layout and say so in the row; "Open in a new tab" always gives the page; phones always full screen and no row |
| R1-117 | B0 | Personal preferences completed (P2 to P7): numbers, dates with the month as a word, time zone "my device's", week start; every "follow" option names what it resolves to now (P6, on every settings page); an academy default and lock for each (P7) |

## 3. The boards

### Canvas 1: core


**Cover**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `Cover` | not a screen | none | none |  |

**Start here**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `StartHere` | not a screen (the canvas map and the decided list) | none | none |  |

**Foundations**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `FoundTheme` | theme, every screen | packages/figentra/theming; apps/console/src/styles.css; apps/operator/src/styles.css | R1-01, R1-38 |  |
| `FoundChoices` | ChoiceCards, ViewSegment, PageTabs, pickers | p/choice-cards.tsx; d/layout/view-segment.tsx; d/pickers | R1-01, R1-10 |  |
| `FoundNotices` (light: `LightFoundNotices`) | Notice and the nine shell banners | p/notice.tsx; d/shell.tsx banners | R1-10 |  |
| `FoundSpacing` | every screen (spacing scale, stacked items) | theming component layer; shared menu, listbox and rail parts | R1-38 |  |
| `FoundFields` | every field | theming css/roles.css; HeroUI field parts | R1-01 |  |
| `FoundControls` | buttons, key caps, switches | theming component layer; p/command-center/shortcut-kbd.tsx | R1-01, R1-11 |  |
| `FoundSurfaces` | cards, overlays, toasts, feedback | theming semantic.ts; p/notify.ts | R1-21, R1-10 |  |
| `FoundIcons` | built (pictograms, Gravity icons) | d/pictogram.tsx; @academorix/brand | none |  |
| `FoundIllustrations` | built (63 illustrations) | d/spot-illustration.tsx; @academorix/brand | none |  |
| `FoundAvatars` | built; athletes move to the cast v2 characters | d/role-avatar.tsx; d/avatar-picker.tsx; d/staff-avatar.tsx | R1-53 | the character library ships with the build lane's athlete-characters work (ATHLETE-CHARACTERS-DAY1.md) |
| `FoundMap` | rail of 18 entries in nav.ts | d/nav.ts; new p/shell/ | R1-04, R1-06 |  |
| `FoundColour` | theme (Brand Definition 1.0 in code) | theming semantic.ts, compute.ts | R1-21, R1-22 |  |
| `FoundRadius` | 8px base in code | theming css/roles.css | R1-01 to R1-03 |  |
| `DrawerSystem` | d/drawer/* (sm 440, md, lg; three deep) | d/drawer/sizes.ts, overlay-sheet.tsx, stacked.tsx | R1-39 |  |
| `RailHead` | AcademyHeader in shell.tsx | p/shell/rail/ | R1-04 |  |
| `KpiSystem` | p/resource-kpis.tsx, MetricKpi, KpiStrip | p/ (Kpi, KpiGroup on HeroUI Pro KPI) | R1-40 |  |
| `RichTextSystem` | several editors (announcements, templates, notes) | new p/rich-text/ | R1-41 |  |
| `FoundFrames` | rule board: one frame component per kind wherever the console previews another surface (phone, browser, email, pass, card, the live preview pane) | p/frames/ (PhoneFrame, BrowserFrame, EmailFrame, Stage) | R1-39 |  |
| `FoundStates` | every control | theming component layer; shared pressable | R1-38 |  |

**Parts**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `RailWork` | new | p/shell/rail/ (Workspace renderer) | R1-04a |  |
| `RailTwo` | new | p/shell/rail/ (Two-level renderer) | R1-04a |  |
| `Rail` | NavPanel, NavTree in shell.tsx | p/shell/rail/ (Grouped renderer) | R1-04 |  |
| `OpsRail` | op/components/app-shell.tsx | op/components/app-shell.tsx, op/lib/nav.ts | R1-14 |  |
| `AuthArt` | c/auth/auth-frame.tsx | c/auth/auth-frame.tsx | R1-07 |  |
| `SettingsNav` | d/settings/settings-shell.tsx | new p/settings-window/ | R1-06 |  |
| `Kpi` | MetricKpi | p/ (Kpi) | R1-40 |  |
| `KpiGroup` | KpiStrip, p/resource-kpis.tsx | p/ (KpiGroup) | R1-40 |  |
| `RichText` | several editors | p/rich-text/ | R1-41 |  |
| `HoloCardPart` | d/player-card/* | d/player-card/ | R1-85 |  |

**Shell**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `ArrangeTopbar` | new | p/shell/ (layout mode) | R1-24 | two settings keys: appearance.layout (person), appearance.layout.roleDefaults (academy) |
| `ArrangeRail` | new | p/shell/rail/ (layout mode) | R1-24 | same two keys |
| `ArrangeMap` | new | p/shell/ (layout mode, four hosts) | R1-24 | same two keys |
| `Language` | p/language-menu.tsx (three places today) | p/language-menu.tsx; c/auth/auth-frame.tsx | R1-23 |  |
| `RailStyles` | new | p/shell/rail/; p/preferences-view.tsx | R1-04a | user key appearance.navigation (grouped, two-level, workspace) |
| `Glass` | backdrop-blur in 9 files | p/shell/ (top bar, bulk bar, scrim) | R1-05 |  |
| `Desktop` | d/desktop-menu.tsx, lib/desktop-feel.ts | p/shell/ top bar; apps/console/src-tauri | R1-13 |  |
| `Rtl` | every screen | p/shell/; d/drawer/* | R1-15 |  |
| `Tenant` | theme run time (applyTheme) | p/shell/rail/ (crest, band, keyline) | R1-04 |  |
| `Drawers` | d/drawer/* | d/drawer/* | R1-39, R1-15 |  |
| `Main` | / (Overview) in d/shell.tsx | app/root.tsx; new p/shell/ (ConsoleShellV2) | R1-04, R1-05 | flag console.shell.v2 in packages/academorix/api/src/flags.ts |
| `ShellMenus` | d/workspace/workspace-switcher.tsx, HeaderScopeCombobox | p/shell/ (flyout, switcher, New menu) | R1-04 |  |
| `Account` | p/account-drawer.tsx, /me, /me/security | p/shell/ account menu; p/settings-window/ | R1-06 |  |
| `Search` | p/command-center/* | p/command-center/* | R1-13 |  |
| `Activity` | d/notifications/bell.tsx, jobs-centre.tsx | new p/activity/ | R1-08 | a "needs you" flag per notification kind and its count (services/platform/notifications); not there today |
| `Panels` | c/help/help-panel.tsx, p/whats-new.tsx | p/shell/ panel slot | R1-05, R1-08 | What's new entries from Sanity through our API (owner, 15 Nov): no endpoint today |
| `Apps` | d/apps/* (Get the apps) | d/apps/* | R1-13 |  |
| `PageStates` | p/empty-state.tsx, error-state.tsx | p/ (page states) | R1-10 |  |
| `Phone` | d/shell.tsx phone sheet | p/shell/ (bottom bar, sheets) | R1-15 |  |
| `PageHelp` | p/page-title.tsx, story-info-button.tsx | p/page-title.tsx, d/crud/page-header.tsx | R1-10 |  |
| `Tour` | c/onboarding/welcome-tour.tsx | c/onboarding/welcome-tour.tsx | R1-10 |  |
| `Actions` | hand-placed buttons, d/crud/bulk-action-bar.tsx | new p/actions/ | R1-11 |  |
| `Notices` | nine banners in d/shell.tsx | p/shell/ strip host; p/notice.tsx | R1-10 |  |
| `MainLight` | the light check of `Main` | as `Main` | R1-04, R1-05 |  |
| `IdeaConfirmYou` | p/security-prompt.ts (step-up exists in the transport) | p/ (confirm it's you dialog) | R1-79 | which actions ask is configurable in Ops: check the policy read in the wave |
| `IdeaRoutines` | new | new d/routines/ | R1-109 | routines (saved steps, run, confirm before families): no service |
| `DrawerStack` | /people/athletes/new with stacked Add guardian | d/flows/*; d/drawer/stacked.tsx | R1-39 |  |
| `DrawerSteps` | /marketing/campaigns/new | d/marketing/*; d/drawer/* | R1-39, R1-95 |  |
| `DrawerPreview` | /communication/announcements (create) | d/announcements-view.tsx; d/drawer/ (preview pane) | R1-39, R1-60 |  |
| `FocusModal` | new (focus modal host); Showcase itself is not built | d/drawer/ (RouteFocusSheet) | R1-39 | the Showcase content is after launch (owner, 14 Nov); the modal host is built now |
| `SearchResults` | command palette only | p/command-center/*; new results page | R1-13 | search across kinds exists (react/search.tsx); "by kind and role" grouping to check |
| `HelpArticles` | c/help/help-panel.tsx | c/help/* | R1-10 | help topics per page: source to confirm (Help Centre apps/docs) |

**Sign-in**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `AuthSignIn` (light: `LightAuthSignIn`) | /sign-in (routes/sign-in.tsx, 1,110 lines) | routes/sign-in.tsx; c/auth/* | R1-07 |  |
| `AuthCode` | /sign-in (magic link step) | routes/sign-in.tsx; c/auth/*; shared code field | R1-07, R1-42 | a typed 6-digit email code: Better Auth has magicLink only, no email code plugin (services/platform/identity/better-auth.ts) |
| `AuthFactor` | /sign-in (second step) | c/auth/* | R1-07 |  |
| `AuthAcademy` | /sign-in (workspace picker, find your academy: UI only) | c/auth/*; lib/workspace-directory.ts | R1-07 | "My academy is not listed" lookup: today a fixture directory; needs a server answer with no existence leak |
| `AuthSetup` | c/security/* (two-step set-up) | c/auth/*; c/security/* | R1-07 |  |
| `AuthRecovery` | /forgot-password, /reset-password, /signed-out, /session-expired | routes/auth-status.tsx, forgot-password.tsx, reset-password.tsx | R1-07 |  |
| `AuthInvite` | /invite, /invite/accept | routes (invite); c/auth/* | R1-07 |  |
| `AuthOps` | op/screens/sign-in.tsx (password) | op/screens/sign-in.tsx, op/lib/sign-in.ts | R1-14 | operator email code on the Ops origin and password refused on the server: unfinished on branch wip/ops-passwordless-2026-11-13 (identity migration 27) |
| `DevAccounts` | demo account list under the form | new c/dev/dev-tools-drawer.tsx (DEV only) | R1-07 |  |
| `AuthRegion` | /sign-up (region step) | routes/sign-up.tsx; c/signup/* | R1-07 |  |
| `AuthMotion` | c/auth/auth-frame.tsx (slides) | c/auth/auth-frame.tsx | R1-07 |  |
| `AuthSlidesSource` | built-in slides | c/auth/auth-frame.tsx | R1-07 | slides from Sanity through our API with a cache: no endpoint today; built-in slides until it exists |
| `AuthPin` | /front-desk/kiosk lock (ADR 0036, PIN in the webview) | d/front-desk/* (station lock) | R1-79 |  |
| `DevToolsButton` | none | c/dev/ (DEV only) | R1-07 |  |

**Onboarding and set-up**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `ScaleSizes` | one console today | p/shell/ (what shows by size) | R1-27 |  |
| `OnbStaff` | /onboarding/personal | c/onboarding/* | R1-27 |  |
| `OnbChecklist` | SetupBanner, d/setup/* | d/setup/* | R1-45 |  |
| `OnbPeople` | /onboarding/academy (people step), import drawer | c/onboarding/*; p/import-drawer.tsx | R1-27, R1-47 |  |
| `OnbBrand` | /onboarding/academy (brand step) | c/onboarding/academy-journey.tsx; d/settings/branding-editor/* | R1-27 |  |
| `OnbBasics` | /onboarding/academy | c/onboarding/academy-journey.tsx | R1-27 |  |
| `OnbWelcome` | /onboarding/academy | c/onboarding/* | R1-27 |  |
| `OnbMap` | map board (the journey's rules) | c/onboarding/* | R1-27 |  |
| `SetupMode` | /setup/go-live, p/hold-invites.tsx | d/setup/*; p/shell/ strip | R1-45 | held messages and Stripe test mode per academy: goLive and held invites exist; "test sends to yourself only" to check |
| `PracticeAcademy` | d/sandbox/* (createSandbox, sandboxStatus) | d/sandbox/* | R1-46 | reset and delete of a practice academy to check |
| `IdeaCopyToLive` | d/sandbox/* (copySandboxToLive) | d/sandbox/* | R1-46 | pick, diff and undo: only the copy exists |
| `IdeaReadiness` | /setup/go-live (getReadiness) | d/setup/* | R1-46 | readiness by area to check against getReadiness |
| `OnbPlan` | /onboarding/academy (plan step), choosePlan | c/onboarding/*; d/plan/* | R1-27 | codes (coupon) at sign-up to check |
| `OnbWebsite` | /onboarding/academy (website step) | c/onboarding/* (the editor itself is the sites session's) | R1-27 |  |
| `ImportSheet` | p/import-drawer.tsx (one CSV at a time) | new p/import-sheet/ | R1-47 | one workbook with tabs: importAthletes, importGuardians, importStaffInvites, importTeams exist one by one; Assistant fixes exist (p/import-fixes.ts) |
| `OnbGuided` | new | c/onboarding/* | R1-27 | guided onboarding bookings and orders (a paid service): no endpoint |

**Branding and white label**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `BrandSport` | /settings/branding | d/settings/branding-editor/* | R1-28 |  |
| `BrandGuards` | /settings/branding | d/settings/branding-editor/* | R1-28 |  |
| `BrandDomain` | /settings/domains (customDomains, verifyCustomDomain) | d/settings/* | R1-28 | own email sender (DNS): no endpoint (owner: own sending domain later, on Business and Enterprise) |
| `BrandTwo` | theme run time | theming; d/settings/branding-editor/* | R1-28 |  |
| `BrandPreview` | /settings/branding | d/settings/branding-editor/* | R1-28 |  |
| `BrandStudio` (light: `LightBrandStudio`) | /settings/branding, /settings/branding/email | d/settings/branding-editor/* | R1-28 |  |
| `BrandMap` | map board (free look and priced add-ons) | d/settings/branding-editor/*; d/apps/* | R1-28, R1-72 | add-on entitlement gate (ADR 0047 is a document; no gate endpoint) |
| `BrandOwnApp` | new | d/apps/* | R1-48 | Branded store app add-on: after launch (owner); the page shows it as Coming |
| `BrandTransition` | p/logo-handover.tsx, theming prepaint | theming src/web/prepaint.ts; p/logo-handover.tsx | R1-48 |  |
| `BrandInstant` | map board (how the brand loads before paint) | theming prepaint, storage | R1-48 | brand payload at the edge: to check with the build lane |
| `BrandKit` | new | d/settings/branding-editor/* (brand kit) | R1-48 | brand kit (nine parts, voice): no store today |
| `BrandKitInUse` | new | drafts, emails, certificates read the kit | R1-48 | same as BrandKit |
| `BrandWhiteLabel` | new | d/settings/* | R1-48 | Full white label add-on (hide Powered by, own fonts): no entitlement |
| `BrandDomainStates` | /settings/domains | d/settings/* | R1-48 | sender DNS states: no endpoint |
| `BrandOwnAppBuild` | new | d/apps/* | R1-48 | branded app builds: after launch |
| `BrandPasses` (light: `LightBrandPasses`) | new | d/settings/branding-editor/* (passes) | R1-48 | Wallet pass design per academy: issuePass, listPasses exist; pass look settings to check; Apple and Google certificates are the owner's (deferred) |

**Home and dashboards**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `HomeCoach` | / (d/coach-dashboard.tsx) | d/studio/dashboard-studio.tsx; d/coach-dashboard.tsx | R1-20 |  |
| `HomeFrontDesk` | / (d/analytics/front-desk-dashboard.tsx) | d/analytics/front-desk-dashboard.tsx | R1-20 |  |
| `HomeRoles` | / (fixed per-role dashboards) | d/studio/dashboard-studio.tsx; d/analytics/* | R1-20, R1-31 |  |
| `HomeHero` | / (d/overview-view.tsx) | d/overview-view.tsx | R1-20 |  |
| `StudioEdit` | d/studio/dashboard-studio.tsx | d/studio/dashboard-studio.tsx | R1-33 |  |
| `StudioDialogs` | d/studio/dashboard-studio.tsx (own dashboards) | d/studio/* | R1-33 | sharing a dashboard by role: no endpoint; the server must answer each widget for the viewer |
| `Kiosk` | p/focus-mode.tsx | p/focus-mode.tsx; d/studio/* | R1-33 |  |
| `WidgetStates` | d/studio widgets | d/studio/*; d/crud/* | R1-40, R1-12 |  |
| `KpiCharts` (light: `LightKpiCharts`) | d/analytics/* charts | p/ (Kpi, KpiGroup); HeroUI Pro charts | R1-40 |  |
| `DashOwner` | / (d/analytics/academy-dashboard.tsx) | d/analytics/academy-dashboard.tsx | R1-44 | safety counts for the owner tile to check |
| `DashMarketing` | new default layout | d/analytics/* | R1-44 | first-party visits widget needs site analytics (see Analytics) |
| `DashEnrolment` | new default layout | d/analytics/* | R1-44 |  |
| `DashRolePicker` | new | d/studio/* | R1-44 | a default dashboard per role set by owners and admins: needs a role-level default store |
| `HomeSetup` | / before go-live (SetupBanner) | d/overview-view.tsx; d/setup/* | R1-45 |  |
| `SetupGuide` | d/setup/* (Home card, banner) | new p/shell/setup-guide (floating card from the rail foot) | R1-45 |  |
| `HomeBand` | d/overview-view.tsx greeting | d/overview-view.tsx | R1-20 |  |
| `HomeAiLeads` | none (assistant waits) | d/overview-view.tsx; d/assistant/* | R1-104 | an owner brief with prepared actions: workflows exist for the coach brief and the family weekly only |

**Schedule and attendance**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `AttendanceMap` | map board | d/attendance/*; d/registers/*; d/front-desk/* | R1-49 |  |
| `AttendanceRegister` | /attendance/registers | d/registers/* | R1-49 |  |
| `AttendanceCheckIn` | /attendance/check-in, /front-desk | d/attendance/*; d/front-desk/* | R1-50 |  |
| `FrontDeskVisitors` | /front-desk/visitors, /front-desk/approvals | d/front-desk/* | R1-50 |  |
| `AttendancePhone` | /attendance/registers at phone width | d/registers/* | R1-49 |  |
| `ScheduleBuilder` | /schedule/training | d/schedule/* | R1-51 |  |
| `ScheduleMatches` | /schedule/matches | d/schedule/*; d/competition/* | R1-51 |  |
| `ScheduleFacilities` | /schedule/facility-bookings, /schedule/facility-hires, /academy/facilities | d/facilities/* | R1-51 |  |
| `SchedulePrivate` | /schedule/private-sessions | d/private-sessions/* | R1-51 |  |
| `AwayMatchMap` | /schedule/matches (no route or meeting point) | d/schedule/*; d/map/* | R1-51 | away venue route and meeting point: to check |
| `DeskGuest` | /front-desk (day-pass, quick-add) | d/front-desk/* | R1-50 | guest booking with consent and pay at the desk: day passes and the till exist; the one flow to check |
| `AttendanceAiLeads` | none | d/registers/*; d/assistant/* | R1-104 | "cover found and asked" needs an Assistant action on staff cover: not there |
| `ScheduleMapP1` | map board | d/schedule/* | R1-51 |  |
| `ScheduleMapP2` | map board | d/schedule/* | R1-51 |  |
| `MapsMapP1` | map board | d/map/* | R1-51 |  |
| `MapsMapP2` | map board | d/map/* | R1-51 |  |
| `ScheduleSessionFunding` | /schedule/calendar (session drawer), /finance/entitlements | d/schedule/*; d/commerce/* | R1-64 |  |
| `Facility3dView` | new | d/facilities/* | R1-51 | a 3D model of spaces: no data today |
| `GateCredentials` | new screen (react/gate-credentials.tsx exists) | d/front-desk/* (bands and cards) | R1-50 |  |
| `GateCheckIns` | new screen (createGate, listGates exist) | d/front-desk/* (gates, tap log) | R1-50 | tap log and gate alerts to check |
| `ScheduleTermPreview` | /schedule/training (term builder) | d/schedule/* | R1-51 |  |
| `HistoryImport` | /schedule (import-sessions, import-attendance routes) | d/schedule/*; d/registers/* | R1-52 |  |
| `HistoryImportSteps` | import-sessions, import-attendance | same | R1-52 |  |
| `HistoryImportSession` | sessions/:sessionId | same | R1-52 |  |
| `WalletPasses` (light: `LightWalletPasses`) | new | d/front-desk/*; d/settings/* | R1-48 | Wallet certificates are deferred by the owner; issuePass, listPasses, revokePass exist |

**Lists and records**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `RecordAthleteAi` (light: `LightRecordAthleteAi`) | /people/athletes/:athleteId | d/athletes/athlete-profile.tsx | R1-53, R1-29 |  |
| `Timeline` | p/activity-timeline.tsx | p/activity-timeline.tsx; p/records/* | R1-30 |  |
| `ListAnatomy` | /people/athletes | d/crud/*; d/athletes-view.tsx | R1-12 |  |
| `ListControls` | d/crud/filter-bar.tsx, saved-views-menu.tsx | d/crud/* | R1-12 |  |
| `ListRows` (light: `LightListRows`) | d/crud/resource-table.tsx | d/crud/* | R1-12, R1-34 |  |
| `ListLayouts` | table and cards; board and calendar on some pages | d/crud/* | R1-12, R1-34 |  |
| `CreateFlow` (light: `LightCreateFlow`) | /people/athletes/new | d/flows/* | R1-39, R1-53 |  |
| `ImportExport` | p/import-drawer.tsx, export in the table toolbar | p/import-drawer.tsx; d/crud/* | R1-12 |  |
| `Calendar` (light: `LightCalendar`) | /schedule/calendar | d/schedule/* (HeroUI Pro agenda) | R1-51 |  |
| `RecordAthlete` | /people/athletes/:athleteId | d/athletes/* | R1-53 |  |
| `RecordTeam` | /teams (team drawer) | d/teams/* | R1-53 |  |
| `RecordSession` | /attendance/registers (session), sessions/:sessionId | d/registers/* | R1-49 |  |
| `ListToolbar` | d/crud/page-header.tsx, filter-bar.tsx | d/crud/* | R1-12 |  |
| `ListBulkEdit` | d/bulk/* | d/bulk/*; p/sheet-editor/ | R1-47 | bulk update of many athletes in one call to check |
| `SheetEditP1` | new | new p/sheet-editor/ | R1-47 |  |
| `SheetEditP2` | new | new p/sheet-editor/ | R1-47 |  |
| `GlobalIdLinks` | /people/global-id | d/people/* | R1-54 |  |
| `StaffAssignments` | /people/staff (profile) | d/staff/* | R1-54 |  |
| `StaffTransfers` | /people/staff (transfer) | d/staff/* | R1-54 | payroll split by branch to check |
| `ImportStepper` | p/import-drawer.tsx (5 steps) | p/import-drawer.tsx | R1-47 |  |
| `People360` | /people/guardians, /people/coaches | d/people/*; d/families/* | R1-53 |  |
| `FileScanDocuments` | /people/documents | d/care/documents-view.tsx; p/files/* | R1-53 |  |
| `AthleteCharactersConsole` | d/avatar-picker.tsx | d/avatar-picker.tsx; d/athletes/* | R1-53 | the cast v2 character library (build lane, ATHLETE-CHARACTERS-DAY1.md) |

**Safety and health**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `SafeguardingCases` | /health/safeguarding | d/safety/safeguarding-view.tsx | R1-57 |  |
| `SafeguardingCase` | /health/safeguarding/:caseId | d/safety/* | R1-57 |  |
| `AccessLog` | /health/access-log | d/safety/*; d/audit/* | R1-57 |  |
| `MedicalProfile` | /health/medical | d/care/* | R1-58 |  |
| `MedicalClearances` | /health/medical (clearance), /health/incidents | d/care/* | R1-58 |  |
| `ConsentsPage` | /health/consents | d/safety/* | R1-57 |  |
| `PickupPeople` | /health/pickup | d/safety/* | R1-57 |  |
| `EmergencyRollCall` | /health/emergency | d/safety/emergency-view.tsx | R1-59 |  |
| `SafetyMapP1` | map board | d/safety/* | R1-57 |  |
| `SafetyMapP2` | map board | d/safety/* | R1-57 |  |
| `IncidentReportP1` | /health/incidents | d/care/*; d/safety/* | R1-58 | offline pitch-side form on a phone: the console has no offline queue |
| `IncidentReportP2` | /health/incidents | same | R1-58 |  |
| `SafetyAlwaysSuspended` | built on the safety-lock branch (in integrate) | d/safety/*; p/shell/ strip | R1-59 | a suspended academy keeping every safety action waits on the owner's own edit of services/lib/read-only.ts (handover file) |
| `SafetyAlwaysReadOnly` | built (read-only keeps safety actions) | d/safety/* | R1-59 |  |
| `EmergencyHandoff` | /health/emergency (hand-off job) | d/safety/emergency-view.tsx | R1-59 |  |

**Ten sports**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `SportsMap` | map board | @academorix/domain sport(key) | R1-84 |  |
| `SportSetup` | /settings/sports, /settings/sports/:sportKey | d/sports-settings-view.tsx | R1-84 |  |
| `MatchDayFamilies` | /competition/match-live | d/competition/* | R1-86 |  |
| `CompetitionFixtures` | /competition/fixtures, /competition/standings | d/competition/* | R1-84 |  |
| `CompetitionMeet` | /competition/competitions/:competitionId | d/competition/* | R1-84 | a swimming gala end to end (heats, lanes, times): to check |
| `DevelopmentCard` | /development/overview, athlete card tab | d/player-card/* | R1-85 |  |
| `DevelopmentAssess` | /development/assessments | d/player-card/assessment-entry.tsx; d/development/* | R1-84 |  |
| `CardSystem` | d/player-card/* | d/player-card/* | R1-85 | card tiers (Elite top tier): in the domain package to check |
| `CardVariants` | d/player-card/* | d/player-card/* | R1-85 | special cards: awardSpecialCard exists |
| `CardStudio` | new | d/player-card/* (card studio) | R1-85 | createCardSetup exists; style and numbers-by-age settings to check |
| `CardTeam` | /teams (cards) | d/player-card/*; d/teams/* | R1-85 |  |
| `CardFamily` | family app (mobile); console preview only | d/player-card/* | R1-85 |  |
| `MediaDayMap` | new | new d/media-day/ | R1-87 | Media day: no service. Built and kept switched off until the privacy assessment is signed; no child's photo is processed outside the UAE |
| `MediaDaySetup` | new | new d/media-day/ | R1-87 | Media day: no service. Built and kept switched off until the privacy assessment is signed; no child's photo is processed outside the UAE |
| `MediaDayTeam` | new | new d/media-day/ | R1-87 | Media day: no service. Built and kept switched off until the privacy assessment is signed; no child's photo is processed outside the UAE |
| `MediaDayReview` | new | new d/media-day/ | R1-87 | Media day: no service. Built and kept switched off until the privacy assessment is signed; no child's photo is processed outside the UAE |
| `MediaDayFamily` | family app (mobile) | not this session | not ours |  |
| `CardFlip` | d/player-card/* | d/player-card/* (3D flip) | R1-85 |  |
| `MatchDayLive` | /competition/match-live | d/competition/* | R1-86 |  |
| `MatchDayReport` | /competition/match-reports | d/competition/* | R1-86 |  |
| `CardImage` | d/player-card/* (share image) | d/player-card/* | R1-85 |  |
| `WearablesPlayer` | athlete record, Footbar | d/footbar/* | R1-74 |  |
| `CardAvatar` | d/player-card/* (createCardAvatar; local fake provider) | d/player-card/* | R1-85 | no real provider before the signed assessment (PII table) |
| `MediaDayApp` | new | new d/media-day/ | R1-87 | Media day: no service. Built and kept switched off until the privacy assessment is signed; no child's photo is processed outside the UAE |

**Coach Studio**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `CoachStudioMap` | map board | c/studio/*; d/studio/* | R1-88 |  |
| `CoachStudioBoard` | /studio/boards/:id | c/studio/* | R1-88 |  |
| `CoachStudioLive` | /studio/boards/:id (live) | c/studio/*; d/presence/* | R1-88 |  |
| `CoachStudioSports` | /studio | c/studio/* | R1-88 |  |
| `StudioMap2` | map board | c/studio/* | R1-89 |  |
| `StudioSessionPlan` | /studio/plans/:id | c/studio/* | R1-89 |  |
| `StudioDrills` | /development/drills | d/development/*; c/studio/* | R1-89 |  |
| `StudioSeason` | /development/curricula (season plan to check) | c/studio/*; d/development/* | R1-89 | season plan (weeks, phases, load): to check |
| `StudioComments` | /studio/boards/:id (comments) | c/studio/* | R1-88 |  |
| `StudioSurfaces` | /studio | c/studio/* | R1-88 |  |
| `VideoMatches` | /competition/video/:fixtureId list | d/video/* | R1-91 |  |
| `VideoMatchReview` | /competition/video/:fixtureId | d/video/* | R1-91 |  |
| `VideoReels` | /competition/video/highlights | d/video/* | R1-91 |  |
| `AssessmentRounds` | /development/assessments | d/development/* | R1-84 | group assessment rounds: no "round" endpoint found |
| `CoachNotes` | athlete record (react/coach-notes.tsx) | d/athletes/*; d/development/* | R1-92 |  |
| `CoachNotesSelfPeer` | new | d/development/* | R1-92 | self and peer assessment: to check |
| `StudioSeasonEdit` | new or curricula | c/studio/* | R1-89 |  |
| `StudioExport` | /studio/boards/:id (PNG, SVG, PDF) | c/studio/* | R1-88 | export as video or looping GIF: no renderer |
| `StudioFormations` | /studio (formations) | c/studio/* | R1-88 |  |
| `AssistantStudio` | /studio/boards/:id (Studio AI) | c/studio/*; d/assistant/* | R1-88 |  |
| `StudioZoneAssign` | /studio/boards/:id | c/studio/* | R1-90 | zone instructions and assigned players: parity work named "before Oryx" by the owner; server to check |
| `StudioStepStart` | /studio/boards/:id | c/studio/* | R1-90 | ball starter and coach's cue per step: to check |
| `StudioFindMoment` | /studio/boards/:id | c/studio/* | R1-90 | guided player view: to check |

**Enrolment and registration**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `RegistrationReview` | /enrollment/registrations | d/enrollment/* | R1-55 |  |
| `TrialsBoard` | /teams/trials | d/trials/* | R1-56 |  |
| `OffersWaitlist` | /enrollment/offers, /enrollment/waitlist | d/enrollment/* | R1-56 |  |
| `RegisterAthlete` | /people/athletes/new | d/flows/*; d/athletes/* | R1-55 |  |
| `DocumentCheck` | /people/documents (documentQueue) | d/care/documents-view.tsx | R1-55 |  |
| `ESignature` | /people/documents (signatures) | d/care/* | R1-55 |  |
| `EnrolmentMapP1` | map board | d/enrollment/* | R1-55 |  |
| `EnrolmentMapP2` | map board | d/enrollment/* | R1-55 |  |
| `RegistrationMapP1` | map board | d/enrollment/* | R1-55 |  |
| `RegistrationMapP2` | map board | d/enrollment/* | R1-55 |  |
| `LeadsBoardP1` | /enrollment/leads | d/enrollment/* | R1-56 |  |
| `LeadsBoardP2` | /enrollment/leads | d/enrollment/* | R1-56 |  |
| `TrialsLeadAccess` | /teams/trials | d/trials/* | R1-56 |  |
| `TrialsAutoConfirm` | /teams/trials (settings) | d/trials/* | R1-56 | auto-confirm of website bookings while places are open: setting to check |

**Messaging**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `MessagesMap` | map board | d/care/messages-view.tsx | R1-60 |  |
| `MessagesInbox` | /communication/messages | d/care/messages-view.tsx | R1-60 |  |
| `MessagesMinorThread` | /communication/messages (thread) | same | R1-60 |  |
| `MessagesOversight` | /communication/messages (oversight) | same | R1-60 |  |
| `MessagesPhone` | /communication/messages at phone width | same | R1-60 |  |
| `WhatsAppNumber` | /settings/integrations/:connectorId | d/settings/*; d/apps/* | R1-61 | own WhatsApp number request and Meta checks: to check (whatsapp endpoints exist for the webhook and config) |
| `WhatsAppTemplates` | new | d/settings/* | R1-61 | WhatsApp template list and approval state: to check |
| `SmsSenderId` | /settings/integrations/sms/settings | d/settings/* | R1-61 | sender ID registration request: no endpoint |

**Community and live**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `CommunityMap` | map board | d/community/* | R1-93 |  |
| `CommunityCompose` | /communication/community (composer) | d/community/* | R1-93 |  |
| `CommunityModeration` | /communication/community (moderationQueue) | d/community/* | R1-93 |  |
| `CommunityLive` | /communication/community (live) | d/community/* | R1-94 | video is off everywhere (community.video.available) until the owner's sign-off |
| `CommunityShare` | /communication/community (external publishing) | d/community/* | R1-93 | community.externalPublishing.available is off everywhere |
| `CommunityHome` | /communication/community | d/community/* | R1-93 |  |
| `CommunitySpace` | /communication/community (team space) | d/community/* | R1-93 | spaces as a first-class thing to check |
| `CommunityPost` | /communication/community (post) | d/community/* | R1-93 |  |
| `CommunityRules` | /communication/community (settings) | d/community/* | R1-93 |  |
| `CommunityPhone` | family app (mobile) | not this session | not ours |  |
| `LiveStreamList` | /communication/community (live) | d/community/* | R1-94 | as CommunityLive |
| `LiveStreamRoom` | /communication/community (live room) | d/community/* | R1-94 | as CommunityLive |
| `CommunityOpen` | /communication/community (communityReadiness) | d/community/* | R1-93 |  |

**Marketing and ads**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `MarketingMap` | map board | d/marketing/* | R1-95 |  |
| `MarketingCampaigns` | /marketing/campaigns | d/marketing/* | R1-95 |  |
| `MarketingCompose` | /marketing/campaigns/new, /:campaignId/edit | d/marketing/* | R1-95 |  |
| `MarketingAudience` | /marketing/audiences | d/marketing/* | R1-95 |  |
| `MarketingConsent` | /marketing/settings (consent) | d/marketing/* | R1-96 | consent ledger list and audited export to check |
| `MarketingTemplates` | /marketing/templates, /marketing/automations | d/marketing/* | R1-96 |  |
| `MarketingSender` | /settings/integrations | d/settings/* | R1-61 | email domain DNS: no endpoint |
| `MarketingResults` | /marketing/campaigns/:campaignId, /marketing/reports | d/marketing/* | R1-95 |  |
| `AdsApp` | new | d/marketing/ads; d/apps/* | R1-101 | Ads: no service. Built and kept switched off until the privacy assessment is signed |
| `MarketingMap2` | map board | d/marketing/* | R1-95 |  |
| `MarketingNav` | rail groups in nav.ts | d/nav.ts; p/shell/rail/ | R1-04 |  |
| `MarketingOverview` | /marketing | d/marketing/* | R1-95 | reputation and leads tiles depend on R1-97 |
| `MarketingAutomations` | /marketing/automations | d/marketing/* | R1-96 |  |
| `MarketingReputation` | new | new d/marketing/reputation | R1-97 | reputation (score, reviews inbox, review requests): no service |
| `MediaMap` | map board | new d/media/ | R1-98 | a media library: no service (community media lives in files) |
| `MediaLibrary` | new | new d/media/ | R1-98 | same |
| `MediaPicker` | new | new p/media-picker/ | R1-98 | same |
| `ProductionMap` | new | new d/showcase/ | R1-99 | Showcase: no service and no renderer (Remotion on our own workers in the UAE, by the owner's earlier word) |
| `ProductionHome` | new | new d/showcase/ | R1-99 | Showcase: no service and no renderer (Remotion on our own workers in the UAE, by the owner's earlier word) |
| `ProductionEditor` | new | new d/showcase/ | R1-99 | Showcase: no service and no renderer (Remotion on our own workers in the UAE, by the owner's earlier word) |
| `ProductionClip` | new | new d/showcase/ | R1-99 | Showcase: no service and no renderer (Remotion on our own workers in the UAE, by the owner's earlier word) |
| `ProductionCollage` | new | new d/showcase/ | R1-99 | Showcase: no service and no renderer (Remotion on our own workers in the UAE, by the owner's earlier word) |
| `ProductionOutput` | new | new d/showcase/ | R1-99 | Showcase: no service and no renderer (Remotion on our own workers in the UAE, by the owner's earlier word) |
| `MarketingAiLeads` | /marketing/campaigns/:campaignId | d/marketing/*; d/assistant/* | R1-104 | a drafted follow-up from results: to check |
| `InAppFormats` | new | d/marketing/* | R1-100 | in-app messages (inbox card, banner, website bar, pop-up): no service |
| `InAppCompose` | new | d/marketing/* | R1-100 | same |
| `InAppResults` | new | d/marketing/* | R1-100 | same |
| `InAppPhone` | family app (mobile) | not this session | not ours |  |
| `InAppWebsite` | academy site (sites session) | not this session | not ours |  |
| `MarketingReferrals` | /marketing/referrals | d/marketing/* | R1-96 |  |
| `MarketingAutomationsBuilder` | /marketing/automations/:automationId | d/marketing/*; d/workflows/* | R1-96, R1-36 |  |
| `MarketingWhatsApp` | /marketing/campaigns (channel) | d/marketing/* | R1-95 | WhatsApp promotion cost per message to check |
| `MarketingAbTest` | new | d/marketing/* | R1-95 | A/B test of a campaign: no endpoint |
| `MarketingImport` | new | d/marketing/* | R1-96 | contact import with confirmation by email: no endpoint |
| `MarketingReputationRequest` | new | d/marketing/reputation | R1-97 | as MarketingReputation |
| `ProductionQueue` | new | new d/showcase/ | R1-99 | Showcase: no service and no renderer (Remotion on our own workers in the UAE, by the owner's earlier word) |
| `MarketingAds` | new | d/marketing/ads; d/apps/* | R1-101 | Ads: no service. Built and kept switched off until the privacy assessment is signed |
| `MediaTakeDown` | new | d/media/ | R1-98 | as MediaLibrary |

**Analytics**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `Analytics` | /reports (overview) | d/reports/* | R1-102 |  |
| `AnalyticsSite` | /reports/onboarding (analyticsOverview, onboardingAnalytics) | d/reports/*; d/analytics/* | R1-102 | first-party site visits and sources: to check what analyticsOverview returns |
| `AnalyticsOverview` | new | d/analytics/* | R1-102 | funnel, sources, city map: partly; to check |
| `AnalyticsSearch` | new | d/analytics/* | R1-102 | Google search, site health, AI-search visibility: no source |
| `AnalyticsSocial` | new | d/analytics/* | R1-102 | social channel reach: no source |
| `AnalyticsSiteStates` | as AnalyticsSite | d/analytics/* | R1-102 |  |
| `AnalyticsSocialConnect` | new | d/apps/* | R1-102 | Buffer posting exists only as the community's outside publishing |

**Settings**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `SettingsSearch` | /settings (sidebar search) | p/settings-window/ | R1-26 | a keyword list per key (en, ar) |
| `SettingsNames` | map board (findings) | d/settings/registry.ts | R1-25 |  |
| `SettingsDupes` | map board (findings) | d/settings/*; settings service | R1-25 | values move between keys (part b) |
| `SettingsLevels` | map board (findings) | d/settings/* | R1-25 | academy defaults for language, delivery, summary time (part d) |
| `SettingsAll` | map board (371 settings) | d/settings/registry.ts | R1-25 |  |
| `OpsSettingsAll` | op/screens/flags.tsx and others | op/screens/* | R1-37 |  |
| `SettingsYouApps` | /me/security (sessions), Get the apps | p/settings-window/ (You: Devices) | R1-78 |  |
| `SettingsYouNotifications` | /me/notifications | d/my-notifications-view.tsx | R1-78 |  |
| `SettingsYouAppearance` | p/preferences-view.tsx | p/preferences-view.tsx | R1-78, R1-04a |  |
| `SettingsMessages` (light: `LightSettingsMessages`) | /settings/notifications, /marketing/settings | d/notifications/settings-page.tsx | R1-78 |  |
| `SettingsMembers` | /settings/users | d/settings/* | R1-78 |  |
| `SettingsBranches` | /settings/structure, /academy/organizations, /academy/seasons | d/structure-view.tsx; d/seasons-view.tsx | R1-78 |  |
| `SettingsStates` | settings registry rows | d/settings/* | R1-25 |  |
| `SettingsRoles` | /settings/users (roles), /settings/security | d/settings/* | R1-78 |  |
| `SettingsAcademy` | /settings/general, /settings/organization | d/settings/* | R1-06 |  |
| `SettingsProfile` | /me | d/my-profile-view.tsx | R1-06 |  |
| `SettingsAssistant` | /settings/ai | d/settings/ai-page.tsx | R1-105 |  |
| `SettingsData` | /settings/privacy | d/settings/*; p/data-region.tsx | R1-06 |  |
| `DevWorkbench` | /settings/integrations/webhooks/settings | new d/dev-workbench/ | R1-80 | event log, request log, health for an academy: apiKey and webhook endpoints exist; logs to check |
| `SupportCentre` | /help/support-access, tickets | c/help/*; d/help/* | R1-80 | a file request inside a case to check |
| `StationSetup` | /front-desk/kiosk | d/front-desk/*; d/settings/* | R1-79 | registering a shared device and who may unlock: the PIN lives in the webview (ADR 0036); a server register of stations to check |
| `SettingsStepUp` | p/security-prompt.ts | d/settings/* | R1-79 |  |
| `BranchesMap` | /settings/structure (map) | d/structure-view.tsx; d/map/* | R1-78 |  |
| `SupportPremium` | new | c/help/* | R1-80 | Premium support add-on (4-hour response, quarterly review; no WhatsApp line, corrected 1 Dec 2026, ACA-2971): no entitlement |
| `DevApi` | /settings/integrations (webhooks) | d/dev-workbench/ | R1-80 | requests meter: no meter |
| `ModulesOff` | module flags | d/settings/* | R1-81 |  |
| `EnrolmentFields` | /settings/forms, /settings/forms/:key, fields/* | d/settings/* | R1-81 |  |
| `SeasonRollover` | /academy/seasons/:id (adminRolloverPreview) | d/season-detail-view.tsx | R1-81 |  |
| `SeasonRolloverSteps` | same | same | R1-81 |  |
| `InvitesByText` | family invites (previewFamilyInvite) | d/families/*; d/settings/* | R1-81 |  |
| `CloseAcademy` | closeAcademy | d/settings/* | R1-82 | erasing progress to check |
| `ErasureCertificate` | new | d/settings/* | R1-82 | certificate of erasure and service receipts: no endpoint (verifyAuditChain exists) |
| `DigestsWeekly` | /settings/notifications (previewReportDigest) | d/notifications/* | R1-83 | weekly digests for coaches and owners to check (family weekly exists as an AI workflow) |
| `SettingsSeasons` | /academy/seasons | d/seasons-view.tsx | R1-78 |  |
| `CalendarSync` | /settings/calendar | d/settings/*; d/schedule/subscribe-drawer.tsx | R1-83 |  |
| `NotificationCopy` | /communication/notifications/templates | d/notifications/* | R1-83 | wording per academy and language to check |
| `ImportApiKeys` | new | none | hold | belongs to Oversight, not live before launch; held with the "Shared with authorities" tab (design lane, 16 Nov) |

**Assistant**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `AiStates` | p/ai-mark.tsx, ai-thinking.tsx | p/ai-*.tsx | R1-29 |  |
| `AiHandoff` | d/assistant/* (ApprovalCard) | d/assistant/* | R1-29 |  |
| `AiGlow` | p/ai-motion.ts | p/ai-*.tsx | R1-29 |  |
| `AssistantEverywhere` | d/assistant/summarise-chip.tsx | d/assistant/*; per page | R1-29 |  |
| `AiKit` | d/assistant/* | d/assistant/* | R1-09, R1-29 |  |
| `AssistantPanel` (light: `LightAssistantPanel`) | d/assistant/assistant-panel.tsx (OverlaySheet) | d/assistant/assistant-panel.tsx; p/shell/ panel slot | R1-09 |  |
| `AssistantBlocks` | d/assistant/* (AnswerBlocks) | d/assistant/* | R1-09 |  |
| `AssistantConsent` | new view | d/assistant/* | R1-09 | the first-open choice: ai.permissions (preset and custom switches) exists; "asked once" marker to check |
| `AssistantMap2` | map board | d/assistant/* | R1-09 |  |
| `AssistantHome` | / (Home) | d/overview-view.tsx; d/assistant/* | R1-104 | as HomeAiLeads |
| `AssistantPill` | new | d/assistant/* (floating pill) | R1-103 |  |
| `AssistantCompose` | d/assistant/* composer | d/assistant/* (HeroUI Pro PromptInput) | R1-103 | voice in the console to check |
| `AssistantAnswer` | d/assistant/* | d/assistant/* (HeroUI Pro AI parts) | R1-103 |  |
| `AssistantMemory` | /settings/ai, credits (GET /ai/credits/me) | p/settings-window/ (You: Assistant) | R1-105 | memory: to check (the memory hits in the client are few) |
| `MentionMenu` | new | d/assistant/* | R1-103 | @ mentions in the assistant: the handover file says they are not in the assistant yet (AI-J1) |
| `AiLeadsSystem` | map board | d/assistant/* | R1-104 |  |
| `AiTodayQueue` | new | d/assistant/* | R1-104 | a Today queue: no endpoint |
| `AiAutonomySettings` | /settings/ai (saveAutonomyPolicy) | d/settings/ai-page.tsx | R1-105 |  |
| `AssistantMarkdown` | d/assistant/* | d/assistant/* | R1-103 |  |
| `AssistantAttach` | d/assistant/* | d/assistant/* | R1-103 | attach a file to a question: to check |
| `AssistantCitations` | d/assistant/* | d/assistant/* | R1-103 | citations: to check |
| `AssistantPermissions` | /settings/ai (mine) | p/settings-window/ (You: Assistant) | R1-105 |  |
| `AssistantGuides` | p/guide-anchor.tsx, p/ui-tools/* | p/ui-tools/* | R1-103 |  |
| `AssistantTermReportsList` | /reports/term-review | d/reports/* | R1-106 |  |
| `AssistantTermReports` | /reports/term-review | d/reports/* | R1-106 |  |

**Organization**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `OrgMap` | map board | d/tenancy/* | R1-107 |  |
| `OrgOverview` | /academy/organizations (organizationHome) | d/tenancy/*; d/workspace/* | R1-107 |  |
| `OrgMembers` | organizationMembersList, addOrganizationMember | d/tenancy/* | R1-107 |  |
| `OrgAddAcademy` | academies/new (createOrganizationAcademy) | d/tenancy/* | R1-107 |  |
| `OrgAcademiesMap` | new | d/tenancy/*; d/map/* | R1-107 |  |
| `OrgSettings` | new | d/settings/*; d/tenancy/* | R1-107 | organization as a settings level: a new level in the settings service |

**Ops**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `OpsSalesMap` | map board | op/screens/leads.tsx | R1-32 |  |
| `OpsDemoBuild` | new | op/screens/* | R1-32 | demo builder: demoAccounts exists; a build job to check |
| `OpsDemos` | new | op/screens/* | R1-32 | same |
| `OpsPipeline` | op/screens/leads.tsx | op/screens/leads.tsx | R1-32 | a sales board beyond operatorLeads: to check |
| `OpsAcademies` | op/screens/tenants.tsx | op/screens/tenants.tsx | R1-14 |  |
| `OpsAcademy` | op/screens/tenant-detail.tsx | op/screens/tenant-detail.tsx | R1-14 |  |
| `OpsSettings` | op/screens/flags.tsx, operators.tsx | op/screens/* | R1-14, R1-37 |  |
| `OpsLeads` | op/screens/leads.tsx, invites.tsx | op/screens/* | R1-14, R1-32 |  |
| `OpsReleases` | op/screens/releases.tsx, announcements.tsx | op/screens/* | R1-14 |  |
| `OpsSupport` | op/screens/support.tsx, access.tsx | op/screens/* | R1-14 |  |
| `OpsHome` (light: `LightOpsHome`) | op/screens/dashboard.tsx, health.tsx | op/screens/* | R1-14 |  |
| `OpsRegions` | op/screens/country-review.tsx | op/screens/* | R1-14 | regions and residency beyond the country review: to check |
| `OpsWorkbench` | new | op/screens/* | R1-108 | read-only developer workbench per academy: to check |
| `OpsAssistant` | op/screens/ai-feedback.tsx, tickets.tsx (operator assist) | op/screens/* | R1-108 | an Ops assistant with confirm cards: only triage and health summary exist |
| `OpsStepUpPolicy` | op/components/step-up-dialog.tsx, confirm-factor.tsx | op/screens/* | R1-108 | a policy of which actions ask, editable in Ops: to check |
| `ModulesSwitches` | op/components/module-flags.tsx | op/screens/flags.tsx | R1-108 |  |
| `OpsAssistTriage` | op/screens/tickets.tsx | op/screens/tickets.tsx | R1-108 |  |
| `OpsIncidents` | new | op/screens/* | R1-108 | platform incidents (declare, updates): no service; the status page is Better Stack |
| `OpsIncident` | new | op/screens/* | R1-108 | same |
| `OpsNavWebsite` (light: `LightOpsNavWebsite`) | op/lib/nav.ts | op/lib/nav.ts, app-shell.tsx (the nav entry only) | R1-14 |  |
| `OpsWebsiteHome` (light: `LightOpsWebsiteHome`) | landing session's screen | not this session | not ours |  |
| `OpsWebsitePages` (light: `LightOpsWebsitePages`) | landing session's screen | not this session | not ours |  |
| `OpsWebsitePageDetail` (light: `LightOpsWebsitePageDetail`) | landing session's screen | not this session | not ours |  |
| `OpsWebsiteAudit` (light: `LightOpsWebsiteAudit`) | landing session's screen | not this session | not ours |  |
| `OpsStatusChips` (light: `LightOpsStatusChips`) | landing session's screen | not this session | not ours |  |
| `OpsProviders` (light: `LightOpsProviders`) | landing session's screen | not this session | not ours |  |
| `OpsStructure` (light: `LightOpsStructure`) | landing session's screen | not this session | not ours |  |
| `OpsRedirects` (light: `LightOpsRedirects`) | landing session's screen | not this session | not ours |  |
| `OpsWordCatalogue` (light: `LightOpsWordCatalogue`) | landing session's screen | not this session | not ours |  |
| `OpsStarterTemplates` (light: `LightOpsStarterTemplates`) | landing session's screen | not this session | not ours |  |
| `OpsPromotions` (light: `LightOpsPromotions`) | landing session's screen | not this session | not ours |  |
| `OpsPromotionEditor` (light: `LightOpsPromotionEditor`) | landing session's screen | not this session | not ours |  |
| `OpsApprovals` (light: `LightOpsApprovals`) | landing session's screen | not this session | not ours |  |
| `OpsPricesCatalogue` (light: `LightOpsPricesCatalogue`) | landing session's screen | not this session | not ours |  |

**Builders**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `BuilderConsole` | not built | new p/resource/ (defineResource) | R1-36 | its own plan first |
| `BuilderPage` | not built | p/shell/ (page layout editor) | R1-36, R1-24 |  |
| `BuilderForm` | /settings/forms/:key | d/settings/*; packages/figentra/forms | R1-36 | spec 056 D2 decides |
| `BuilderAutomation` | /workflows, /marketing/automations/:automationId | d/workflows/* | R1-36 |  |
| `BuilderReport` | /reports/:key | d/reports/* | R1-36 | a report builder: to check |

**Mobile app (33 boards).** Not this session: the mobile canvas replaced this page. Nothing is built from it here.


**Light mode (28 boards).** Generated light twins. Each is listed beside its board above (column "Board") and is the check for the light theme, never a separate screen.


**Archive (3 boards).** History (`RailOptions`, `Community`, `CommunityFeed`), superseded. Nothing is built from it.


### Canvas 2: money, billing and reports


**Cover**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `Cover` | not a screen | none | none |  |

**Parts**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `Rail` | as the core part | p/shell/rail/ | R1-04 |  |
| `SettingsNav` | as the core part | p/settings-window/ | R1-06 |  |
| `Kpi` | as the core part | p/ (Kpi) | R1-40 |  |
| `KpiGroup` | as the core part | p/ (KpiGroup) | R1-40 |  |
| `RichText` | as the core part | p/rich-text/ | R1-41 |  |
| `OpsRail` | as the core part | op/components/app-shell.tsx | R1-14 |  |

**Money and payments**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `MoneyWallet` | /commerce/wallets | d/commerce/wallets-view.tsx | R1-18 |  |
| `MoneyRefunds` | /commerce/refunds, /commerce/disputes | d/commerce/refund-flow.tsx, refunds-view.tsx, disputes-view.tsx | R1-18, R1-35 | family preview text and the working-day estimate from the server: to confirm; the Assistant brief on a dispute needs its AI permission settled |
| `MoneyPaySetup` | /settings/pay (pay-page.tsx) | d/settings/pay-page.tsx, connect-card.tsx | R1-17 |  |
| `MoneyPayout` | payout rows inside Settings, Payments | d/settings/pay-parts.tsx | R1-17, R1-35 | M2 (bank last 4, schedule, failure code), M4 (the payments inside a payout), M5 (bank reference) |
| `MoneyBalance` (light: `LightMoneyBalance`) | /finance/payouts is new; balance card in Settings, Payments | d/settings/pay-*.tsx; d/finance-ops/overview-view.tsx | R1-17, R1-35 | M1: connectBalance gives one net balance; available, on the way, held, next payout and a period statement are missing; M3 daily balance series |
| `FinanceOverview` | /finance/overview | d/finance-ops/overview-view.tsx | R1-62 |  |
| `FinanceInvoices` | /finance/invoices | d/finance-view.tsx | R1-62 |  |
| `FinanceInvoice` | /finance/invoices (invoice drawer) | d/finance-view.tsx; d/commerce/invoice-*.tsx | R1-62 |  |
| `FinanceFees` | /finance/memberships, /finance/memberships/plans | d/memberships/* | R1-63 |  |
| `FinancePayroll` | /finance/payroll | d/finance-ops/payroll-view.tsx | R1-65 |  |
| `FinanceExpenses` | /finance/expenses | d/finance-ops/expenses-view.tsx | R1-65 |  |
| `FinancePricing` | /finance/pricing, /commerce/discounts | d/commerce/pricing-settings.tsx | R1-63 |  |
| `FinanceBookingPolicies` | /finance/booking-policies | d/settings/* (booking policies) | R1-63 |  |
| `FinanceEntitlements` | /finance/entitlements | d/commerce/entitlements-view.tsx | R1-64 |  |
| `FinanceExtras` | /finance/exceptions | d/commerce/exceptions-view.tsx | R1-64 | console panels for payg_held, pack_reversed, payment_pending (the billing "screens slice" in the handover file) |
| `FinanceSessionMoney` | /finance/overview (session money) | d/finance-ops/*; d/commerce/* | R1-64 | liability, deferred and recognised figures: to check |
| `FamilyPlans` | family app (mobile) | not this session | not ours |  |
| `FamilyWallet` | family app (mobile) | not this session | not ours |  |
| `FamilyExtraApproval` | family app (mobile) | not this session | not ours |  |
| `FamilyBillingArabic` | family app (mobile) | not this session | not ours |  |
| `MoneyAiLeads` | /finance/overview | d/finance-ops/overview-view.tsx; d/assistant/* | R1-104 | overdue handled by the Assistant (prepared reminders): the payment reminder tool exists; a prepared batch to check |
| `FinanceMapP1` | map board | d/finance-ops/*; d/commerce/* | R1-62 |  |
| `FinanceMapP2` | map board | same | R1-62 |  |
| `SessionMoneyMapP1` | map board | d/commerce/* | R1-64 |  |
| `SessionMoneyMapP2` | map board | d/commerce/* | R1-64 |  |
| `FamilyBillingMapP1` | map board (family journey) | d/commerce/* | R1-64 |  |
| `FamilyBillingMapP2` | map board | d/commerce/* | R1-64 |  |
| `FamilyBookingP1` | family app (mobile) | not this session | not ours |  |
| `FamilyBookingP2` | family app (mobile) | not this session | not ours |  |
| `FinancePlanTerms` | /finance/memberships/plans (plan drawer) | d/memberships/* | R1-63 |  |
| `FinanceTrial` | front desk and athlete record (trial grant) | d/commerce/*; d/front-desk/* | R1-63 |  |
| `FinanceNotices` | /settings/notifications, /finance/booking-policies | d/commerce/*; d/notifications/* | R1-63 | session notices to families with preview: to check |
| `FinancePromotions` | /commerce/discounts | d/commerce/discounts-view.tsx | R1-63 |  |
| `FinanceFreeze` | /finance/memberships (freeze) | d/memberships/* | R1-63 |  |
| `FinanceFamilyInvoice` | /finance/invoices (familyInvoice) | d/finance-view.tsx; d/commerce/settings-invoicing.tsx | R1-62 |  |
| `MoneyPartPayments` | /commerce/payment-plans, invoice drawer | d/commerce/payment-plans-view.tsx | R1-62 |  |
| `MoneyDisputes` | /commerce/disputes | d/commerce/disputes-view.tsx | R1-66 |  |
| `MoneyPayMethods` | /settings/pay | d/settings/pay-page.tsx | R1-66 | payment methods per academy on Academorix Pay: to check |
| `SchoolBilling` | new | new d/commerce/schools | R1-67 | schools that pay, purchase orders, split billing: no service |
| `SchoolBillingRecord` | new | same | R1-67 | same |
| `SchoolInvoiceNew` | new | same | R1-67 | same |
| `SchoolBillingSplit` | new | same | R1-67 | same |
| `PayrollRuns` | /finance/payroll (runs, profiles) | d/finance-ops/payroll-view.tsx | R1-65 |  |
| `PayrollPayslip` | /finance/payroll (runs/:id, payslip) | d/finance-ops/payroll-view.tsx | R1-65 | branch split on a payslip: to check |
| `PayrollAddOn` | /finance/payroll | d/finance-ops/*; d/plan/upgrade-prompt.tsx | R1-65 | payroll as an add-on on Starter and Pro: no entitlement gate |
| `PayLinkPage` | apps/web (app/[locale]/pay/[token]) | not this session (apps/web) | not ours |  |
| `EInvoicingInvoices` | /finance/invoices (ZATCA states) | d/finance-view.tsx | R1-68 |  |
| `HomeFinance` (light: `LightHomeFinance`) | / (d/analytics/finance-dashboard.tsx) | d/analytics/finance-dashboard.tsx | R1-20 | "Next payout" reads M1; overdue age bands to confirm |
| `RecordInvoice` | /finance/invoices (invoice drawer) | d/finance-view.tsx | R1-62, R1-30 |  |
| `SettingsPayments` | /settings/pay, /settings/payments | d/settings/pay-page.tsx | R1-19 | M2 |
| `SettingsInvoicing` | /settings/invoicing, /settings/sales-billing, /settings/policies | d/commerce/settings-invoicing.tsx; d/settings/* | R1-19 | late fees and due days as settings keys: to confirm |
| `EInvoicingSetup` | /settings (ZATCA profile; zatcaSandboxCheck) | d/settings/* | R1-68 |  |
| `DeskTill` | /front-desk (till hooks exist, no screen) | d/front-desk/* (till) | R1-69 |  |
| `DeskTillClose` | new screen (closeTill, reviewTill, tillReceipt) | d/front-desk/* | R1-69 | Z-report document: to check; USB receipt printer goes through the desktop app |
| `TapToPayPhone` | mobile app | not this session | not ours |  |
| `TapToPaySetupPhone` | mobile app | not this session | not ours |  |
| `FamilyPaySheetPhone` | family app (mobile) | not this session | not ours |  |
| `FamilyFreezeInvoicePhone` | family app (mobile) | not this session | not ours |  |
| `FamilyDisclosurePhone` | family app (mobile) | not this session | not ours |  |
| `ShopCollections` | new | new d/shop/ | R1-70 | Shop: only adminProducts, upsertProduct and orders exist; collections, stock per branch, kit windows and fulfilment are missing (a build-lane freeze exception) |
| `ShopKitWindow` | new | d/shop/ | R1-70 | same |
| `ShopMap` | map board | d/shop/ | R1-70 | same |
| `ShopOrderDetail` | /commerce/orders (order detail) | d/commerce/order-detail.tsx; d/shop/ | R1-70 | same |
| `ShopOrders` | /commerce/orders | d/commerce/orders-view.tsx; d/shop/ | R1-70 | same |
| `ShopProductEdit` | new (upsertProduct) | d/shop/ | R1-70 | same |
| `ShopProducts` | new (adminProducts) | d/shop/ | R1-70 | same |
| `ShopSettings` | new | d/shop/ | R1-70 | same |
| `ShopStates` | new | d/shop/ | R1-70 | same |
| `ShopStock` | new | d/shop/ | R1-70 | same |
| `ShopBasketPhone` | family app (mobile) | not this session | not ours |  |
| `ShopCheckoutPhone` | family app (mobile) | not this session | not ours |  |
| `ShopCoachHandoutPhone` | mobile app | not this session | not ours |  |
| `ShopFamilyPhone` | family app (mobile) | not this session | not ours |  |
| `ShopKitPromptPhone` | family app (mobile) | not this session | not ours |  |
| `ShopOrderPhone` | family app (mobile) | not this session | not ours |  |
| `ShopProductPhone` | family app (mobile) | not this session | not ours |  |

**Plans, apps and billing**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `PlansCompare` | /settings/plan (academyPlan, changeTenantPlan) | d/settings/* (plan); d/plan/* | R1-71 |  |
| `AppsMarketplace` | /settings/integrations, /apps | d/apps/apps-page.tsx; d/settings/* | R1-72 | one catalogue with price, plan inclusion and minimum plan, and one entitlement gate (ADR 0047): documents only |
| `AppDetail` | /settings/integrations/:connectorId | d/settings/* | R1-72 | Accounting has no connector (QuickBooks, Xero, Odoo are "Coming") |
| `BillingUsage` | /settings/billing, /settings/plan | d/settings/* | R1-73 | one usage ledger for every meter: AI credits, video and messaging usage exist; athletes, staff logins, storage meters and alerts to check; the billing service (D28) is not built |
| `AppsMap2` | map board | d/apps/* | R1-72 |  |
| `AppsCategory` | new | d/apps/* | R1-72 | as AppsMarketplace |
| `AppsInstalled` | /settings/integrations | d/apps/* | R1-72 | outside access exists (connectorGrants); app health to check |
| `AppConsent` | connectorConsent, createConnectorGrant | d/apps/* | R1-72 |  |
| `BillingMapP1` | map board | d/settings/* | R1-73 |  |
| `PlansGulfPrices` | /settings/plan | d/plan/* | R1-71 | Gulf v4 prices are in the price book behind a flag the build lane holds |
| `LiveStreamApp` | new | d/apps/*; d/community/* | R1-74 | live streaming meters: no meter; video off everywhere |
| `AppsBuy` | new | d/apps/* | R1-72 | add-on purchase: not built (D28); buyPack, buyAiTopUp, buyVideoTopUp exist |
| `AppsDowngrade` | /settings/plan (changeTenantPlan) | d/plan/* | R1-71 | apps that become paid or end on a move down: needs the entitlement gate |
| `BillingCap` | new | d/settings/* | R1-73 | spending caps: only setMemberAiCap exists |
| `BillingOverage` | new | d/settings/* | R1-73 | extra athletes and staff logins as invoice lines: not built (D28) |
| `BillingBranches` | new | d/settings/* | R1-73 | extra academy and branch price steps: not built |
| `BillingPacks` | /settings/billing (packCatalogue, buyPack) | d/settings/* | R1-73 | billing.packs.video and billing.packs.sidekick are off everywhere |
| `BillingTrialFirstPay` | /settings/plan (subscribeAcademyPlan) | d/plan/* | R1-71 | first payment on the trial's last day: to check (the handover notes a Stripe Checkout limit) |
| `AccountingSync` | not built | none | R1-74 | Accounting: no connector, no sync |
| `AccountingProviders` | not built | none | R1-74 | same |
| `WearablesApp` | /settings/integrations/footbar/settings | d/footbar/* | R1-74 |  |
| `SettingsBilling` | /settings/plan, /settings/billing | d/settings/* | R1-71 |  |
| `BrandOwnAppOrder` | new | d/apps/* | R1-48 | Branded store app: after launch |
| `Integrations` | /settings/integrations | d/settings/*; d/apps/* | R1-72 |  |
| `IntegrationDetail` | /settings/integrations/sms/settings | d/settings/* | R1-72 |  |
| `OpsAcademyBillingP1` | op/screens/tenant-detail.tsx, subscriptions.tsx | op/screens/* | R1-75 | per-academy apps, usage and cost: partly (subscriptions, ai-spend); to check |
| `OpsAcademyBillingP2` | same | same | R1-75 |  |
| `OpsBillingMap` | map board | op/screens/* | R1-75 |  |
| `OpsBillingSync` | op/screens/payments.tsx, jobs.tsx | op/screens/* | R1-75 | Stripe sync outbox and drift view: to check |
| `OpsCatalogue` | op/screens/prices.tsx | op/screens/prices.tsx | R1-75 | catalogue as data with versions: the pricing branch made it data; versions and publish to check |
| `OpsPriceEdit` | op/screens/prices.tsx | op/screens/* | R1-75 | margins and governance checks: to check |
| `OpsPricePublish` | new | op/screens/* | R1-75 | publish with approval and a Stripe test: to check |
| `OpsPriceReview` | new | op/screens/* | R1-75 | price reviews: to check |
| `OpsUsageLedger` | new | op/screens/* | R1-75 | usage ledger and reconciliation: not built (D28) |
| `OpsCalculator` | new or prices | op/screens/* | R1-14, R1-32 |  |
| `OpsProposal` | new | op/screens/* | R1-32 | a proposal document: no endpoint |
| `OrgBilling` | organizationBilling | d/tenancy/*; d/settings/* | R1-107 |  |

**Reports**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `ReportsMap` | map board | d/reports/* | R1-76 |  |
| `ReportsCatalogue` | /reports (?tab=reports) | d/reports/reports-home-view.tsx | R1-76 | starred reports: to check |
| `ReportView` | /reports/:key | d/reports/report-view.tsx | R1-76 |  |
| `ReportsScheduled` | /reports?tab=schedules, schedules/new, schedules/:id | d/reports/* | R1-76 |  |
| `ReportsSessionFunding` | /reports/:key (new report) | d/reports/* | R1-77 | session funding report with a reconciliation export: to check |
| `ReportsBudgets` | new | d/reports/* | R1-77 | budgets against the ledger: budget endpoints exist; to check |
| `ReportsLedgerExport` | /reports (exports run as jobs) | d/reports/* | R1-77 | an exports list and a ledger journal export: to check |
| `ReportsCurrency` | new | d/reports/* | R1-77 | reports in two currencies with frozen rates: fxRate hits exist; to check |

### Canvas 3: recognition, verification, workforce, inventory


**Cover**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `Cover` | not a screen | none | none |  |
| `Main` | as the core `Main`, with Workforce and Inventory on the rail | p/shell/ | R1-04 |  |

**Recognition**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `RecMap` | map board | d/development/* | R1-110 |  |
| `AwardsCatalogue` | /development/awards | d/development/awards-view.tsx | R1-110 | award templates and a catalogue: to check against the awards endpoints |
| `AwardTemplateEdit` | /development/awards (templates/new) | d/development/* | R1-110 | same |
| `AwardIssue` | /development/awards (issue) | d/development/* | R1-110 |  |
| `AwardRevoke` | /development/awards/:awardId | d/development/* | R1-110 | revoking an award with a reason: to check |
| `AthleteTrophies` | athlete record (awards) | d/athletes/* | R1-110 |  |
| `FamilyTrophiesPhone` | family app (mobile) | not this session | not ours |  |
| `CertificatePrint` | /development/awards (certificate) | d/development/* | R1-110 |  |
| `CertificateVerify` | public certificate page | to locate (a public page; apps/web or apps/sites) | R1-110 | a public verify address for a certificate: to check; the page itself may not be this session's |
| `AwardsNight` | new | d/development/* | R1-110 | an awards night (a planned ceremony): no endpoint found |
| `GradingsList` | /development/gradings | d/development/* | R1-111 |  |
| `GradingsNew` | /development/gradings (new) | d/development/* | R1-111 | gradingReadiness exists |
| `GradingsRecord` | /development/gradings/:gradingId | d/development/* | R1-111 |  |

**Verification**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `VerifyMap` | map board | d/settings/* | R1-112 |  |
| `AcademyVerification` | new (requestEntityVerification exists) | d/settings/* | R1-112 | academy verification beyond the legal entity check: to check |
| `CoachVerification` | /health/credentials | d/staff/* | R1-112 | coach verification as a mark: to check |
| `VerifiedMarksPublic` | public pages | not this session (academy sites) | not ours |  |
| `VerificationRenewals` | /health/credentials | d/staff/* | R1-112 | renewal reminders list: to check |
| `StaffCredentials` | /health/credentials | d/staff/* | R1-112 |  |
| `IdentityChecks` | new | new d/verification/ | R1-112 | identity checks through a provider: no service |
| `IdentityCheckRecord` | new | d/verification/ | R1-112 | same |
| `IdentityCheckPhone` | mobile app | not this session | not ours |  |
| `StaffPhotoMine` | built on `feat/staff-photo-2026-11-14` (in integrate) | d/staff/*; d/staff-avatar.tsx | R1-78 (checked in the new frame) |  |
| `StaffPhotoReview` | built (same branch) | d/staff/* | R1-78 (checked in the new frame) |  |
| `StaffPhotoReviewFlows` | built (same branch) | d/staff/* | R1-78 (checked in the new frame) |  |
| `StaffPhotoSetting` | built (same branch) | d/staff/*; d/settings/* | R1-78 (checked in the new frame) |  |
| `StaffPhotoEverywhere` | built (same branch) | d/staff-avatar.tsx | R1-78 (checked in the new frame) |  |
| `StaffPhotoMinePhone` | mobile app | not this session | not ours |  |
| `StaffPhotoEverywherePhone` | mobile app | not this session | not ours |  |
| `Requirements` | new | d/setup/* (Requirements page in Settings) | R1-45 | what a provider or the law requires, per academy: the list's source to check |
| `OpsRequirements` | new | op/screens/* | R1-108 | requirement reviews in Ops: op/screens/verification.tsx exists; to check |
| `VerifiedMarks` | staff photo verified mark exists | p/ (verified mark) | R1-112 |  |
| `MarkPopovers` | new | p/ (mark popover) | R1-112 |  |
| `PersonHoverCard` | new | p/ (person hover card on HeroUI Pro HoverCard) | R1-112 |  |

**Workforce**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `WorkforceMap` | map board | new d/workforce/ | R1-113 | Operations add-on (staff tasks, checklists, duty rota): no service |
| `TasksToday` | new | d/workforce/ | R1-113 | same |
| `TaskTemplate` | new | d/workforce/ | R1-113 | same |
| `OpeningClosing` | new | d/workforce/ | R1-113 | same |
| `StaffTasksPhone` | mobile app | not this session | not ours |  |
| `DutyRota` | new | d/workforce/ | R1-113 | same |

**Inventory**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `InventoryList` | new | new d/inventory/ | R1-114 | inventory and stocktake: no service (one stock ledger shared with Shop) |
| `InventoryItem` | new | d/inventory/ | R1-114 | same |
| `StocktakePhone` | mobile app | not this session | not ours |  |
| `EquipmentIssue` | new | d/inventory/ | R1-114 | same |
| `WorkforceOverview` | new | d/workforce/ | R1-113 | as WorkforceMap |

**Parts**

| Board | Today | Code area | PR | Server gap |
| --- | --- | --- | --- | --- |
| `Rail` | as the core part, with Workforce and Inventory | p/shell/rail/ | R1-04 |  |
| `KpiGroup` | as the core part | p/ (KpiGroup) | R1-40 |  |
| `Kpi` | as the core part | p/ (Kpi) | R1-40 |  |
| `SettingsNav` | as the core part | p/settings-window/ | R1-06 |  |
| `RichText` | as the core part | p/rich-text/ | R1-41 |  |
| `OpsRail` | as the core part | op/components/app-shell.tsx | R1-14 |  |

## 4. The order of work

One wave at a time. Inside a wave the steps run in order; steps on one line can run side by side because
they touch different files. Two agents at most while the landing session runs, four after it ends.

### Wave A: the look and the frame

| Step | Ids | What it leaves working |
| --- | --- | --- |
| A1 | R1-01, then R1-21, R1-22 | The four radius roles and the one field look come from the theme; the dark surfaces of Brand Definition 1.1; counts and tags that do not rely on colour. Not flagged: every screen of the console and Ops changes look at once |
| A2 | R1-02, R1-03, R1-38 | The corner counter and the sweep; one component layer shared by the console and Ops; the three theme gates |
| A3 | R1-04 with the Linear-style head and the Marketing and Analytics sections; R1-42 beside it | With `console.shell.v2` on: the new frame and the Grouped rail on every one of today's addresses. With it off: the old shell, unchanged |
| A4 | R1-04a, R1-05, R1-23 | The other two rail styles and the Navigation setting; the slim top bar with Back and Forward, glass in its three places, the one panel slot; the one language switcher |
| A5 | R1-06; R1-07 beside it (server first: the typed email code) | The account menu and Settings as two windows; the new sign-in form with link or code and find your workspace; the Dev tools drawer in local builds only |
| A6 | R1-08 (server first: "needs you"), R1-09, R1-10 | Activity, the docked Assistant with its first-open choice, quiet pages (notices in their places, the page info card, page states, toasts at the bottom centre) |
| A7 | R1-11, R1-39, R1-40 | The action system; route drawers, stacks and focus modals at the new widths; `Kpi` and `KpiGroup` |
| A8 | R1-12, R1-13 | The list page (Athletes first, then Families, Staff, Invoices, Registrations); search with results, Recent, the desktop header |
| A9 | R1-14 (server first: the operator email code) | The Ops shell and sign-in by passkey or email. No flag |
| A10 | R1-15, then R1-16 | Phone width, Arabic and the access pass with the flag on; then the gate. The switch itself is the build lane's and the owner's |

Server work in wave A, each built by a `service-builder` agent with tests, each reviewed as high risk and
handed to the build lane on its own: the typed email code for the console (`services/platform/identity`); the
operator email code and the refusal of operator passwords (the unfinished branch is the starting point if the
build lane agrees); the "needs you" flag and count (`services/platform/notifications`); the user settings key
`appearance.navigation`. The flag itself is one line in `flags.ts`.

### Wave B: what the pilot academy uses on day one

First, B0 (owner, 17 Nov, after the shell of wave A): R1-117's keys (server, done ahead while the boards were
missing), then R1-116 on the route-drawer host of R1-39, then R1-115's primitive in the Settings window of R1-06 and
one banner per settings page as the design lane's boards arrive.

Then the order: R1-41 and R1-30 (shared parts: the rich text editor, the timeline on every record); R1-20, R1-31,
R1-44, R1-33 (role homes and dashboards); R1-27, R1-45, R1-46, R1-47 (onboarding and set-up); R1-49 to R1-52
(schedule and attendance); R1-53, R1-54 (records); R1-55, R1-56 (enrolment); R1-57 to R1-59 (safety and
health); R1-60, R1-61 (messaging); R1-17 to R1-19, R1-35, R1-62 to R1-70 (money); R1-71 to R1-75 (plans, apps
and billing); R1-06's pages, R1-25, R1-26, R1-78 to R1-83 (settings); R1-28, R1-48 (branding); R1-24, R1-34
(layout mode, cell editing, app tabs, board and calendar layouts).

It leaves, behind the flag: every page the pilot academy opens in its first weeks in the new frame and to its
board, with the gaps of section 3 shown as the standard's "not available" or "Coming" states, never faked.

### Wave C: everything else drawn

Order: R1-90 first (the owner named Studio parity "before Oryx"), then R1-84 to R1-86 (sports, the card, match
day), R1-110 to R1-114 (recognition, gradings, verification, workforce, inventory), R1-87, R1-99, R1-101 (Media
day, Showcase and Ads; the first and the last stay switched off), R1-88, R1-89, R1-91, R1-92 (Coach Studio), R1-93, R1-94 (community and live), R1-95 to R1-98, R1-100
(marketing), R1-102 (analytics), R1-76, R1-77 (reports), R1-29, R1-103 to R1-106 (the Assistant), R1-107
(organization), R1-32, R1-37, R1-108 (Ops), R1-109 (routines), R1-36 (the builders, last, each from its own
plan).

### Not now

- The pages "Mobile app" and "Archive" of canvas 1, and every phone board of the family app.
- The Ops website screens (the landing session), the website editor (the sites session) and `PayLinkPage`
  (`apps/web`).
- `ImportApiKeys` and the "Shared with authorities" tab: Oversight stays a demo, its backend follows the launch.
- The "Venue view" (pitches, courts and pool drawn to scale as a live page): the design lane is drawing it as
  its own canvas; nothing is built until its boards are published.

## 5. Progress

Nothing is built yet. This section lists finished ids with their commit, the boards checked and any
difference from a board, as the work lands.

## 6. Questions and answers

Asked on 2026-11-16; answered the same day by the design lane ("Academorix Launching") and the build lane
("academorix-legacy-8c"). Board corrections the design lane owes are listed in the design folder's
`CHANGES.md` when they land; none changes what is built.

| # | Question | Answer | From |
| --- | --- | --- | --- |
| 1 | `Main` draws Workforce and Inventory on the rail (canvas 3) | Leave them out. The rail is built from the nav config, so a section is one entry when it ships | design |
| 2 | Reports: under Analytics (`FoundMap`) or its own row (`Main`, Start here) | Its own row under Business. Analytics has no Reports item; an analytics view that can be exported links to Reports. `AnalyticsOverview` wins over the older `Analytics` board where they differ | design |
| 3 | Media day, Showcase, Ads | Held: no screens, no rail rows. Whether a "Coming" tile shows in Apps is the server catalogue's answer | design |
| 4 | `OrgSettings` | Held (organization as a settings level is after the pilot). The other five organization boards are built | design |
| 5 | Console sign-in: passwords and UAE PASS | The board's form, a quiet "Use a password instead" link for release 1, the UAE PASS button only where it is switched on. Ops: passkey or email only, no password | design |
| 6 | `PayLinkPage` | It lives in `apps/web`; not this session | design |
| 7 | `ImportApiKeys` | A console page that belongs to Oversight: held with the "Shared with authorities" tab. Data and privacy is built without the "What we share" entry, which appears when the server says the academy has an authority link | design |
| 8 | `FoundFrames` | A rule board. It applies wherever the console previews another surface (the phone in branding, email and message previews, pass and card previews, the live preview pane): one frame component per kind, never a hand-made device | design |
| 9 | The Requirements page | Built in wave B; nothing else from canvas 3 | design |
| 10 | Back and Forward, drawer depth, toast place, "Apps" | `docs/standards/ui.md` wins over the plan on all four | design |
| 11 | Operator email code | Cherry-pick the one commit `3d480f40e` as its own commit and finish it here, every line treated as a draft. Drop its `7_operator_capabilities_trail.up.sql` (integrate has support migrations 7 and 8 already) and check the columns exist. Identity migration 27 is free. Handed over alone, high risk, with an independent review | build |
| 12 | Sign-in slides and What's new from Sanity | No endpoint and no owner yet; new server work is held until the owner says go. The console ships the built-in content behind one small reader function with the response shape of section 7, and never calls Sanity itself | build |
| 13 | Intercom's removal | The build lane's own commit. The new shell keeps one mount point for support chat so the removal is one line there | build |
| 14 | `packages/academorix/brand/tokens.css` (R1-38 part f) | The build lane regenerates it (brand 1.1, lifted dark, roles removed) as one high-risk change, after the owner's go. Until then the theme file wins by import order; nobody hand-edits `tokens.css` | build |

Owner's answers of 16 Nov 2026 (file `.claude/worktrees/OWNER-ANSWERS-2026-11-16.md` of the main checkout,
relayed by the design lane). They replace rows 1, 3, 4, 5 and 9 above where they differ:

- **Everything drawn is built before launch, and the launch waits for the whole console revamp.** Canvas 3
  (recognition, verification, workforce, inventory) and `OrgSettings` are in scope; Workforce and Inventory are
  on the rail. Showcase, Ads and Media day are built; Ads and Media day stay switched off until their privacy
  assessment is signed.
- **Self-service.** Anything Ops can do for an academy, the academy's user can do in the console and the
  Assistant can do for them. Own domain is a self-serve purchase.
- **Sign-in.** The password stays as a normal option, permanently: email code, passkey, UAE PASS where it is
  switched on, and a password field. The code is 6 digits, valid 10 minutes, 5 tries. The design lane owes
  the `AuthSignIn` board with the password field; the form is built with that slot.
- **Go given** for the Sanity sign-in slides and What's new endpoint and for Brand Definition 1.1 dark colours
  on every surface at once (the build lane has both queued).
- Still held: `ImportApiKeys` and "Shared with authorities". `PayLinkPage` is still `apps/web`.

From the build lane the same day: integrate moved to `f2180b7ae` (the eight rules of 15 Nov are now in
`docs/standards/ui.md` 5f); its Intercom removal touches `apps/console/src/lib/intercom*.ts`,
`support-chat.ts` and a few lines of `components/dashboard/shell.tsx` (one support-chat mount point stays);
its athlete characters change adds one branch in `components/dashboard/role-avatar.tsx` (a character's head
crop, or initials on the kit tile). A rewrite of either file keeps those behaviours.

Still open:

- **Arabic wording.** New strings are written in English, Arabic and Russian by this session and need the native
  reader (Qossai) before the gate.
- **AI credits and every other number.** Never copied from a board; screens show what the server returns.

Working rules from the build lane (16 Nov): one commit group per id; server work in commits apart from
screens; generated files in the commit that needs them; each high-risk item on its own (R1-01 with R1-21 and
R1-22, R1-06, R1-07, R1-09, R1-14, every server piece); one heavy job at a time through the repository's
heavy-job lock script (`tools/scripts/heavy.sh`); `mise exec` before node, pnpm and git; the all-workspace
verify is the build lane's and is on hold, so checks here are filtered to the console, Ops and the theme
package.

## 7. Contract gaps, in one list for the build lane

Taken from the "Server gap" column. Wave A first.

| Needed by | Gap |
| --- | --- |
| R1-07 | a typed 6-digit email code for the console; a "my academy is not listed" lookup with no existence leak; sign-in slides from Sanity through our API |
| R1-14 | the operator email code on the Ops origin; operator passwords refused on the server |
| R1-08 | a "needs you" flag per notification kind and its count; What's new entries through our API |
| R1-115, R1-116, R1-117 | user keys `appearance.recordsOpenIn`, `appearance.settingsPictures`, `locale.numberFormat`; `locale.dateFormat` gains the month as a word; `locale.timezone` gains "device"; academy defaults for the time zone, date and number keys (P7) |
| R1-04a, R1-24 | settings keys `appearance.navigation`, `appearance.layout`, `appearance.layout.roleDefaults`; pinned pages (`appearance.pinned`) |
| R1-17, R1-19, R1-35 | M1 to M5 of the plan |
| R1-33, R1-44 | sharing a dashboard by role; a default dashboard per role (client interface `RoleDefaultsStore` in `dashboard/studio/role-home-model.ts`: read / write / clear per console role, versioned, gated on settings.tenant.edit); "collected today" in the finance stats (months only today) |
| R1-54 | a per-transfer "can decide" flag; ending an assignment; payroll split by branch |
| R1-57 | a list of who may collect each child (`/health/pickup` keeps only its policy and log) |
| R1-58 | an offline queue for incident reports; a "pending" clearance outcome; an event on the incident report (sent as null) |
| R1-60 | a thread record type in `activityMentionable` (the @ menu lists workspace people, not thread members); "me" on the thread contract |
| R1-61 | WhatsApp number registration, Meta check state, rejection reason and the number itself; an SMS sender ID request; the email sending domain and its DNS records; the connectors directory still marks WhatsApp and Resend "Coming soon" (`@academorix/domain`) |
| R1-62 | a consolidated family invoice for admins; the athlete on an invoice line; opening the payment-plan flow with an invoice chosen |
| R1-63 | how many families a plan or price reaches; a freeze preview (bookings released); a trial-grant endpoint |
| R1-70 | `upsertProduct` in AcademorixClient, routes-money and a hook (product edit, publish, price change); a product photo field; collections; the kit order window; stock per branch from the one ledger; fulfilment; a `shop` console area in iam |
| R1-71 | a downgrade preview (what stops, add-ons kept or removed); per-plan capacity and add-ons in the plan view; the exact prorated first charge |
| R1-72 | buying an add-on (AppsBuy) |
| R1-73 | overage (price and state), top-up packs for Academorix billing (catalogue and buy), billing per branch, an academy spending cap; today's meters (plan usage, AI allowances, member AI caps) are already shown |
| R1-47 | one import workbook with tabs; a bulk update call |
| R1-48, R1-61 | own email sender and DNS states; SMS sender ID request; brand kit store; the Full white label entitlement |
| R1-70 | Shop: collections, stock per branch, kit order windows, fulfilment |
| R1-67 | schools that pay, purchase orders, split billing |
| R1-72, R1-73, R1-74 | the entitlement gate of ADR 0047; add-on purchase, meters, caps and overage (D28); an accounting connector |
| R1-82 | the certificate of erasure |
| R1-95 to R1-100, R1-102 | campaign A/B tests, contact import, reputation, a media library, in-app messages, search and social analytics |
| R1-104 | an owner brief with prepared actions, the Today queue |
| R1-108, R1-109 | platform incidents in Ops; routines |

### Response shapes this session builds against

Two reads that do not exist yet. The console ships built-in content behind one reader function each
(`lib/sign-in-slides.ts`, `lib/whats-new-source.ts`) and switches to the endpoint when it exists. Neither
carries personal data, a tenant id or markup; text is plain.

```ts
// GET /identity/public/sign-in-slides?locale=en|ar|ru   (public, cached; built-in slides on any failure)
interface SignInSlides {
  slides: {
    id: string; // stable id
    scene: string; // one of the console's built-in scene names; an unknown name is skipped
    title: string;
    body: string;
    from?: string; // ISO date: a dated announcement slide shows from this day
    until?: string; // ISO date
  }[];
}

// GET /notifications/whats-new?locale=en|ar|ru   (signed in; newest first; kept 30 days)
interface WhatsNew {
  entries: {
    id: string;
    publishedAt: string; // ISO date
    title: string;
    summary: string; // one or two sentences, plain text
    area?: string; // a nav section id, to open the page it is about
    href?: string; // a help or changelog address; opens in a new tab with the external mark
  }[];
}
```

### Values the theme needs from Brand Definition 1.1 (for the build lane's `tokens.css` regeneration)

Dark, lightness in oklch, chroma 0.008, hue 125: `--surface` 0.215, `--surface-secondary` 0.255,
`--surface-tertiary` 0.295, `--overlay` 0.235, `--border` 0.39, `--separator` 0.30, `--default` 0.32;
`--night` unchanged. Field: light fill `oklch(1 0 0)` and edge `oklch(0.58 0.008 120)`; the dark fill and edge
are settled in R1-21 against the 3:1 test and written here then. Radius roles: mark 2px, control 4px,
surface 6px, pill 9999px.

## 8. How the work runs

- Builders are `console-builder` agents, reviewers `platform-reviewer`, e2e by `test-engineer`, server work by
  `service-builder`; all on Sonnet 5.5 at high effort. Agents never share a file inside a step.
- Agents have no HeroUI Pro documentation tool. This session looks each compound component up
  (`get_component_docs`, `get_css`, `get_theme_variables`) and puts the verified structure in the brief; a
  builder also reads the installed package in `node_modules`, never an older copy.
- Every brief names the boards (picture and HTML paths), the sections of `docs/standards/ui.md` that apply,
  the files the agent owns, and the checks: `pnpm --filter @academorix/console typecheck`, `lint`, `test`,
  `build`, the e2e specs named, and the PR checklist.
- Commits are grouped by id. This session never pushes, merges, starts CI or deploys: each milestone goes to
  the build lane with the branch head, the ids, the checks and their results, and what is high risk.
