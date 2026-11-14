# Plan: the console revamp

- Date: 2026-11-13. Base: `origin/integrate/launch` at `3ea449e59`.
- Canvas: <https://claude.ai/artifact/AnrfxMbgEabEWW8Hu4YKfN> (163 boards on 16 pages on the evening of
  2026-11-13; it opens on a Cover, then "Start here"). Board names below are the file names in the canvas
  project (`Main`, `ListAnatomy`).
- Read with: `docs/standards/ui.md` section 5e (the rules), `docs/plans/radius-and-field-unification.md`
  (PRs R1-01 to R1-03 in detail), `docs/plans/stackra-and-brand-engine-recommendation.md`,
  `docs/plans/settings-inventory-2026-11-13.md` and `docs/plans/settings-findings-2026-11-13.md` (371 settings,
  60 findings), and section 14 (the amendment of the same evening: nothing is deferred).
- What is known was read from the code or measured. What is an estimate says so. Sizes and the bundle
  figures in section 9 are estimates.
- Task rows: `REMAINING-TASKS.md` is the only task list. This plan holds the design and the order. The launch
  session adds one row per PR below when the work starts (section 12).

## 1. Decisions (owner, 2026-11-13)

| # | Decision |
| --- | --- |
| 1 | A full shell revamp before the pilot, built with HeroUI Pro. This overrides the feature freeze of 2026-11-11 for this work only |
| 2 | Replaced by decision 20 on the same evening. It read: two releases, with dashboard sharing and kiosk, Integrations Discover, in-place cell editing, app tabs, the demo generator, the sales pipeline and the other role homes after the pilot |
| 3 | One name: "Integrations" |
| 4 | The bell becomes "Activity": Needs you, Jobs, Updates |
| 5 | Back, forward and history only in the desktop app header. Recent in both the app and the browser |
| 6 | The Assistant is a docked panel with a "Looking at" chip and a first-open consent |
| 7 | Dev seed accounts only in a local Dev tools drawer |
| 8 | The two-panel sign-in stays, with a new form. The brand panel is inset |
| 9 | Ops sign-in by email or passkey only |
| 10 | Settings split into "Your settings" (everyone) and "Academy settings" (owners and admins) |
| 11 | Keyboard keys shown in menus, tooltips, search and the shortcuts sheet, not on buttons |
| 12 | Row swipe on phones only |
| 13 | Glass in exactly three places (sticky top bar, floating bulk bar, backdrop behind search and dialogs), an explicit exception to the kit's "no glass" |
| 14 | One radius scale (marks 2, controls 4, surfaces 6, pills full) and one field look, set once in the theme |
| 15 | The standards of owner review 3: spacing scale, notice placement, tabs versus segments, the new-tab mark, danger actions, avatar groups, flags, the timeline on every record, the Assistant's fixed place per page type |
| 16 | The rail is option A, "Grouped and calmer": three labels (Today, People and teams, Business), pages on a hairline guide, a search field, an icon-only New, a set-up line in the footer |
| 17 | All three rail styles ship in release 1, on day 1, as a personal preference "Navigation" under Your settings, Appearance: Grouped (the default), Two-level, Workspace. Same sections and pages in all three. Stored per person, like theme and row height |
| 18 | The accent colour follows the academy's brand (Academorix lime when none is set), never the sport. Sport uses the programme colours only on tags, stripes, dots, calendar blocks and chart series |
| 19 | The Money pages and the finance Home move to the pilot ("move money pages and finance home to the pilot too"): balance and payouts, payout detail, Academorix Pay set-up, refunds and disputes, wallets, Settings Money (Payments and Invoicing), and the Home for finance |
| 20 | Nothing drawn on the canvas is deferred ("implement all day 1 no defers"). This replaces decision 2: section 11 is release 1 work, built after R1-20 in the order of section 14 |
| 21 | One language switcher (a globe, the language in its own name, a small arrow). A language is never shown with a flag; flags stand for countries and regions only |
| 22 | The rail, the top bar, the settings list and a page can be arranged by each person, by drag and drop or from a menu, with a default per role set by owners and admins |
| 23 | In dark, Night stays as the brand defines it and only the surfaces on it lift (Brand Definition 1.1, for the console, the mobile app and email). Approved ("Six yes") |
| 24 | The settings clean-up of `docs/plans/settings-findings-2026-11-13.md` goes ahead: 60 findings, one place and one name for each setting, and the Payer wallets and Languages pages are removed. Approved ("Six yes") |
| 25 | The canvas keeps a "Light mode" page generated from the dark boards. Light and dark are both checked on every PR (section 8) |
| 26 | The brand has its own reference, the Academorix Brand System (<https://claude.ai/artifact/U7ECft9sJNp9386kNU76ni>), built from `packages/academorix/brand`. The package stays the source of truth |
| 27 | Organization becomes a settings level after the pilot, not before. The one deferral the owner approved ("Six yes") |
| 28 | The sign-in art panel stays Night in light mode |
| 29 | Layout mode's rules: the strip sits above the top bar; a page moves only inside its own section; six places in the top bar; Home, Activity, and Data and privacy cannot be hidden |
| 30 | White label limits: an academy's own sending domain comes later; its own app in the stores and hiding "Powered by Academorix" are not offered |
| 31 | One theme controls the look: `docs/standards/theming.md` (the HeroUI round of the same evening) |

## 2. Goals and non-goals

### Goals

- One frame for every page: a rail with nine sections, a slim top bar, one side panel slot, one Settings window.
- Every page has exactly one home. Nothing is removed, except the two settings pages of decision 24.
- Quiet pages: no banner stack, one notice per level, help behind one "i".
- One list page that every list uses.
- One look: the radius scale, the field, the spacing scale.
- `main` can ship the pilot at any point. The new shell sits behind a flag until its gate (R1-16).

### Non-goals for release 1

- No new server features beyond the small changes named in R1-07, R1-08, R1-09, R1-14, R1-17 and R1-19, and
  the server work section 14 names (M3 to M5, the two layout keys of R1-24, the settings moves of R1-25).
- No change to the landing, the mobile app, the academy public website, email or PDF.
- No page address is renamed (section 6).
- No move to `@stackra/ui` or `@stackra/panel`.
- No redesign of Coach Studio, the calendar or the widgets themselves. They sit in the new frame.
- The Builders page of the canvas (page, form, automation, report, console builder) is built last, each
  builder from its own plan (decision 20, R1-36).

## 3. The launch freeze: what is on the launch path

| On the launch path from the start | Added to release 1 by decision 20 (section 14) |
| --- | --- |
| Radius and field unification | Dashboard sharing by role, kiosk mode |
| New shell: rail, top bar, panel slot, account menu | Integrations Discover (a marketplace) |
| Settings as two windows | In-place cell editing in lists |
| Sign-in form, Ops sign-in, Dev tools drawer | App tabs in the desktop app |
| Activity | Demo generator, sales pipeline (Ops leads beyond today's page) |
| Docked Assistant with consent | Role homes beyond owner, coach, front desk and finance |
| Quiet pages: notices, page info card, page states | Declared pages (`defineResource`), the Builders |
| The action system and the list page | Board and Calendar layouts for every list |
| Search, Recent, the desktop header | Address renames (`/finance` to `/money` and so on), only if question 6 says so |
| Ops shell | The landing and the mobile app on the radius scale, with the next store release (not canvas work) |
| Money pages: balance and payouts, set-up, refunds and disputes, wallets, Settings Money (decision 19) | From the Money boards: the balance chart, the payments inside a payout, the bank reference (section 5, R1-17) |
| Role homes: owner, coach, front desk, finance | |

Bugs on the pilot's path (sign-up, onboarding, imports, invites, payments, emails) keep their priority over
every PR here.

## 4. How the work runs

- **Flag.** One capability flag, `console.shell.v2`, in `packages/academorix/api/src/flags.ts`
  (`CAPABILITY_FLAGS`): off in production, on in development and staging, overridable per academy and per user.
  The old shell stays until R1-16. The Ops console uses no flag: it has no customers and one small shell.
- **Not flagged.** R1-01 to R1-03 (the look). They are CSS and class names, they fix a defect, and a revert
  is one PR.
- **Merge policy** (`AGENTS.md` rule 9): normal risk merges after an independent review and green CI; high
  risk gets the `ready-to-merge` label and waits for the owner. `AGENTS.md` names the two levels and does not
  define them. In this plan a PR is **high** when it touches sign-in, sessions, permissions, consent, money,
  special-category data, or a theme file that other surfaces read. Everything else is **normal**.
- **Every console PR** carries `docs/standards/console-pr-checklist.md` in its body and passes
  `platform-reviewer`. Ops PRs follow `apps/operator/AGENTS.md`.
- **Checks on every PR:** `pnpm --filter @academorix/console typecheck`, `lint`, `test`, `build` (the build
  runs the bundle budget), and the e2e specs named in the PR. Strings in `en`, `ar` and `ru`.
- **Sizes** (estimates): S is under a day and about 300 changed lines; M is one to three days and up to about
  1,000 lines; L is more.
- **Shared kit.** New shell parts go in `apps/console/src/components/platform/` (spec 051 D3). A part the Ops
  console also needs is copied there in R1-14, and moved to a package only by an ADR.

## 5. Release 1: the PRs, in order

Dependencies in short: R1-01 before everything visual. R1-04 before R1-05 to R1-13. R1-11 before R1-12.
R1-17 to R1-20 need R1-06, R1-11 and R1-12, and come before R1-15. R1-16 last.

### R1-01 Theme: radius roles and the one field look

| | |
| --- | --- |
| Scope | Section 3 and step 1 of the radius plan: `css/roles.css` (tokens, HeroUI's eight radius steps mapped onto the four roles, the component layer for HeroUI and the Pro parts in use), real field edge colours, the runtime stops writing radius and stops blanking the edge, a new version of the record replayed before first paint (so an old one is ignored), the corner control removed from Branding and onboarding |
| Touches | `packages/figentra/theming` (`src/core/semantic.ts`, `derive.ts`, `src/build/theme-css.ts`, `scripts/build.ts`, `src/web/vars.ts`, `storage.ts`, `prepaint.ts`, tests, `LICENSES/NOTICE`); `apps/console/src/styles.css`; `apps/operator/src/styles.css`; `settings/branding-editor/editor.tsx` and `controls.tsx`; `onboarding/academy-journey.tsx`; `apps/console/scripts/dark-field-borders.test.mjs` (moves to theming) |
| Components | none new; every HeroUI and HeroUI Pro part is restyled by the layer |
| Replaces | the console's field-border patch; `BASE_RADIUS` as the console's radius |
| Flag | none |
| Tests | theming drift, role-map and contrast tests; console `test`; a probe of the built CSS; the page list of the radius plan, section 8.2 |
| Risk | high (a theme file other surfaces read; a visible change on every screen) |
| Size | M |
| Depends on | nothing |

### R1-02 The corner counter and the codemod script

| | |
| --- | --- |
| Scope | Sections 4 and 5 of the radius plan: the ceilings in `typography-ratchet.test.mjs`, `radius-codemod.mjs` with `--dry-run`, the allow-list |
| Touches | `apps/console/scripts/`; the Ops console's `test` script |
| Flag | none |
| Tests | the script's own unit tests on sample tags |
| Risk | normal |
| Size | S |
| Depends on | R1-01 |

### R1-03 The sweep

| | |
| --- | --- |
| Scope | Run the script on the console and Ops. Decide the listed lines (pills, marks, one-off forms). Lower both ceilings |
| Touches | about 260 console files and 11 Ops files, class names only |
| Replaces | 647 hand-typed corner classes in the console and 15 in Ops (measured) |
| Flag | none |
| Tests | counter; the page list; `rtl.spec.ts`, `a11y.spec.ts` |
| Risk | normal. Split by folder if the diff is hard to review |
| Size | L by file count, small per file |
| Depends on | R1-02 |

### R1-04 The flag and the new frame: rail with nine sections

| | |
| --- | --- |
| Scope | The flag. A new `ConsoleShellV2` chosen in `app/root.tsx`. The rail: academy switcher at the top, New, Search, Recent, nine sections with counts, pinned pages, the account button at the foot, "Powered by". Sections open in place when full, as a flyout when folded. A section model in `nav.ts` (section 6) |
| Boards | `Main`, `MainLight`, `Rail`, `ShellMenus`, `FoundMap`, `Tenant` |
| Touches | `packages/academorix/api/src/flags.ts`; `apps/console/src/app/root.tsx`; new `components/platform/shell/` (frame, rail, section flyout, switcher, new menu); `components/dashboard/nav.ts`, `nav-model.ts`, `nav.test.ts`; `workspace/workspace-switcher.tsx`; `pickers` (`HeaderScopeCombobox` moves into the switcher) |
| Components | Pro `AppLayout`, `Sidebar` (icon collapse), `Sheet` (phone); HeroUI `Popover`, `Menu`, `Tooltip`, `Badge`, `SearchField`, `Disclosure`; `RoleAvatar`; brand pictograms |
| Replaces | `NavPanel`, `NavTree` and `AcademyHeader` in `shell.tsx`, behind the flag |
| Flag | `console.shell.v2` |
| Tests | new `tests/e2e/console/shell-v2.spec.ts` (sections, flyout, switcher, keyboard path, folded rail, RTL); `nav.test.ts` proves every one of today's 96 destinations has exactly one section; `platform-rail.spec.ts` stays green with the flag off |
| Risk | normal |
| Size | L |
| Depends on | R1-01 |

Details a builder needs:

- The switcher has two columns (`ShellMenus`): who you work for, and where you are looking (branch, then
  season). Level words come from the academy's structure (`useScopeLabel`), never from us. Search appears above
  seven places. A past season opens read only.
- The "New" menu reads `create` from `nav.ts` and the action registry (R1-11). Until R1-11 it reads `nav.ts` only.
- Counts on sections come from data the console already loads: registrations waiting, overdue invoices, unread
  messages. A count has words in its accessible name ("Enrolment, 7 waiting").
- Pinned pages are a personal setting (`appearance.pinned`, user scope, in `services/platform/identity/settings.ts`,
  then `pnpm settings:gen`). If that is not wanted in release 1, keep pins in the console's local preference
  cache and say so in the PR.
- Accent (decision 18): the academy's brand accent, or Academorix lime when none is set. Never the sport. A
  sport shows only through programme colours on tags, stripes, dots, calendar blocks and chart series.
- The academy's own look in the rail (`Tenant`): its crest, the band colour behind its name, the keyline and
  one accent. Nothing else of the theme changes with the academy.

### R1-04a Three rail styles as a personal preference

Decisions 16 and 17. R1-04 builds the Grouped rail as the default. This PR adds the other two and the setting.

| | |
| --- | --- |
| Scope | One rail model, three renderers. **Grouped**: three labels (Today, People and teams, Business), pages on a hairline guide, a search field, an icon-only New, a two-line footer (set-up progress, then the account; "Powered by Academorix" returns when set-up is done). **Two-level**: a 56 px strip of the nine sections and a 208 px panel of the current section's pages; folding hides the panel. **Workspace**: the switcher as a card, a Today card, pinned items with their programme colour and a reorder handle, a what's-new card. The setting "Navigation" in Your settings, Appearance, as `ChoiceCards` with a drawn preview |
| Boards | `RailOptions`, `RailStyles`, and the parts `Rail`, `RailTwo`, `RailWork` |
| Touches | `components/platform/shell/rail/` (model, three renderers); `platform/preferences-model.ts`, `preferences-view.tsx`, `choice-previews-model.ts`; `services/platform/identity/settings.ts` (user key `appearance.navigation`: `grouped`, `two-level`, `workspace`; default `grouped`), then `pnpm settings:gen` |
| Components | Pro `Sidebar`; HeroUI `SearchField`, `Tooltip`, `Card`; `ChoiceCards` |
| Flag | `console.shell.v2` |
| Tests | `nav.test.ts`: all three styles list the same sections and pages from one model. e2e in `shell-v2.spec.ts`, each style in English and Arabic, light and dark, full and folded: 3 styles by 8 states, 24 screenshots, plus the keyboard path per style. The setting survives a reload and a second device |
| Risk | normal (one new user setting; no permission change) |
| Size | L. Estimate: Grouped is inside R1-04; Two-level adds about 2 days; Workspace about 3, because its Today card needs live data on every page; the setting and tests about 1. About 6 agent days in all, on top of R1-04 |
| Depends on | R1-04 |

The Workspace style's Today card reads the same data as Home's "on now" and "needs you". If that costs a request
on every page, it loads after the page and never blocks it.

### R1-05 Top bar, glass and the panel slot

| | |
| --- | --- |
| Scope | The slim top bar: breadcrumb, then Activity, Assistant and Help buttons. One side panel slot (400 px) that pushes content; one panel open at a time. Glass in the three places, with the solid fallbacks. App strips above the bar |
| Boards | `Main`, `Glass`, `Panels`, `Notices` (strip), `Desktop` |
| Touches | `components/platform/shell/` (top bar, panel slot, strip host); `layout/shell-layout.tsx`; `components/help/help-panel.tsx` (moves into the slot); `impersonation-banner.tsx`; the 9 files that use `backdrop-blur` today |
| Components | Pro `AppLayout` aside, `Navbar`; HeroUI `Breadcrumbs`, `Button`, `Tooltip` |
| Replaces | the header row of `shell.tsx`; `ContextAside`; every other blur (11 uses in 9 files, measured) |
| Flag | `console.shell.v2` |
| Tests | e2e: one panel at a time, Escape closes, focus returns; a unit test that counts `backdrop-blur` outside the three shared parts and holds it at zero under the new shell; reduced-transparency check by hand |
| Risk | normal |
| Size | M |
| Depends on | R1-04 |

### R1-06 The account menu and Settings as two windows

| | |
| --- | --- |
| Scope | The account menu at the foot of the rail (identity, Your settings, Academy settings, theme segment, language, Help, shortcuts, What's new, Get the apps, Sign out). Settings as one window over the page with the "Academy / You" switch, search, and the save bar for academy pages |
| Boards | `Account`, `SettingsNav`, `SettingsAcademy`, `SettingsProfile`, `SettingsData`, `SettingsRoles`, `SettingsBilling`, `SettingsAssistant`, `Integrations`, `IntegrationDetail` |
| Touches | `components/platform/account-drawer.tsx` (retired under the flag); new `components/platform/settings-window/`; `dashboard/settings/registry.ts`, `settings-shell.tsx`, `settings-page-header.tsx`; `routes/settings.tsx`, `routes/me-security.tsx`; `platform/preferences-view.tsx`; `app/router.tsx` (settings as an overlay route) |
| Components | HeroUI `Modal` (large), `Menu`, `SearchField`, `Switch`; Pro `Segment`; `ChoiceCards`; the settings registry rows; `ContextualSaveBar` |
| Replaces | the account drawer; the Shopify-style settings shell with its own sidebar |
| Flag | `console.shell.v2` |
| Tests | `settings.spec.ts` and `settings-scope-switcher.spec.ts` updated to run in both shells; e2e: an admin sees both lists, a coach sees "You" only (server decides); deep links `/settings/<page>` and `/me/notifications` still open the right page; dirty guard on close |
| Risk | high (it moves Roles and permissions and Sign-in and security; no permission logic changes, but the review must prove it) |
| Size | L |
| Depends on | R1-04 |

Details:

- The settings map is in section 6.3. The 35 registry items keep their ids and their page components. Only
  the frame and the grouping change, so settings pages are not rewritten in this PR.
- Per-branch pages keep the scope picker, at the top of the page body ("Applies to all 3 branches").
- "Branches and seasons" lists rows that open the existing full pages in release 1 (open question 5).
- The name is "Integrations" everywhere: nav label, page title, search keywords. "Integrations & API" and
  "Apps" as a name for connectors go.
- Your settings save as you go with Undo. Academy settings wait for Save.

### R1-07 Sign-in: the new form, and the Dev tools drawer

| | |
| --- | --- |
| Scope | The form side of every sign-in page: email first with one accent button, the code and link step, the second step, choose or find your academy, first-time second-step setup, the three dead ends with a way out, invitation accept, the region step of sign-up. The art panel becomes an inset card (12 px from the edge, 6 px corners). Seed accounts move to a Dev tools drawer that exists only in a local build |
| Boards | `AuthSignIn`, `AuthCode`, `AuthFactor`, `AuthAcademy`, `AuthSetup`, `AuthRecovery`, `AuthInvite`, `AuthRegion`, `AuthArt`, `DevAccounts` |
| Touches | `routes/sign-in.tsx` (1,110 lines, to be split into steps), `routes/auth-status.tsx`, `forgot-password.tsx`, `reset-password.tsx`, `sign-up.tsx`; `components/auth/*`; new `components/dev/dev-tools-drawer.tsx`, loaded only when `import.meta.env.DEV` |
| Components | HeroUI `TextField`, `InputOTP`, `Button`, `Tabs` (second step), `Link`; Pro `Stepper` where steps show; `Notice`; brand illustrations |
| Replaces | the demo account list under the form; the method step with the password first |
| Flag | none for the form. Sign-in pages are outside the shell |
| Server | "Email me a link and a code" needs a one-time email code for the console. The magic link exists; whether a typed code exists was not checked. If it does not, a small change in `services/platform/identity` comes first, as its own PR by `service-builder` |
| Tests | `sign-in.spec.ts`, `auth-flows.spec.ts`, `invite-accept.spec.ts`, `sign-up.spec.ts` updated; a build test that the production bundle holds no Dev tools code and no seed email; no account enumeration: the "staff account" message appears only after a successful sign-in |
| Risk | high |
| Size | L |
| Depends on | R1-01 |

Open points are questions 2 and 3 in section 10 (passwords; UAE PASS).

### R1-08 Activity

| | |
| --- | --- |
| Scope | One panel in the slot with three tabs. Needs you: things waiting for this person, each with one action; the only tab that counts on the badge. Jobs: running and recent imports, exports and bulk sends, grouped when alike. Updates: read-only news, kept 30 days, never counted. Hover actions and keys (E, H) on a desktop |
| Boards | `Activity`, `Panels` (What's new) |
| Touches | `dashboard/notifications/bell.tsx`, `jobs-centre.tsx`, `running-jobs.tsx`, `jobs-centre-model.ts`; `platform/whats-new.tsx`; new `components/platform/activity/` |
| Components | HeroUI `Tabs`, `Badge`, `Button`; Pro `ListView`, `EmptyState`; `ActivityTimeline` rows; `LifecycleChip` |
| Replaces | `NotificationBell` and the separate jobs centre drawer |
| Flag | `console.shell.v2` |
| Server | The inbox has categories and inline actions but no "needs you" split. Estimate: one derived boolean per notification kind and one count in `services/platform/notifications`. Own PR, with tests, before this one |
| Tests | `jobs-centre.spec.ts` updated; new e2e for the three tabs and the badge; optimistic mark-read still rolls back on error |
| Risk | normal |
| Size | M |
| Depends on | R1-05 |

Assistant approvals appear in Needs you with their time limit. Nothing that reaches families or moves money is
done by a swipe or a single key.

### R1-09 The docked Assistant

| | |
| --- | --- |
| Scope | The Assistant moves from a floating drawer into the panel slot. A "Looking at" chip from the page context registry, removable. A standing line on what it cannot see. The first-open choice (read only, read and act, custom) |
| Boards | `AssistantPanel`, `AssistantBlocks`, `AssistantConsent`, `AiKit`, `Search` (the Assistant row) |
| Touches | `dashboard/assistant/assistant-panel.tsx` (1,054 lines), `assistant-context.tsx`; new consent view; `settings/ai-page.tsx` for the link to settings |
| Components | Pro `PromptInput`, `ChatConversation`, `ChatMessage`, `ChainOfThought`, `ChatSource`; the existing `AnswerBlocks`, `AskCard`, `ApprovalCard` |
| Replaces | the `OverlaySheet` frame of the panel. The blocks and the turn logic do not change |
| Flag | `console.shell.v2`; the AI flags keep deciding what the Assistant may do |
| Server | The first-open choice must be stored and enforced on the server. Phase 4's permission layers exist; whether a per-person choice key exists was not checked. If not, a user-scope setting, own PR |
| Tests | `assistant.spec.ts` updated; the choice is asked once and survives a reload; with AI off the panel says so; medical and safeguarding pages still pass no context |
| Risk | high (consent) |
| Size | M |
| Depends on | R1-05 |

The fixed places of the Assistant on a record, a list, a widget and a message box (`AiKit`) are built with the
pages that own them: the list place in R1-12, the others as those pages are touched. The docked panel alone is
enough for the pilot.

### R1-10 Quiet pages

| | |
| --- | --- |
| Scope | Notices to their places: the nine banner components mounted above the content in `shell.tsx` are sorted into app strip, the Setup chip, the page info card, What's new, or Activity. One page header with the "i" info card (what this page is, what you can do, a guide, a video, a tour). The tour with one set of controls. Page states: empty, loading after 300 ms, failed, no access, offline, success |
| Boards | `Notices`, `PageHelp`, `Tour`, `PageStates`, `FoundSurfaces` |
| Touches | `shell.tsx` banners (`SandboxBanner`, `PlanBanner`, `VatBanner`, `SetupBanner`, `FactorBanner`, `SampleBanner`, `AcademyNotice`, `AppBanner`, `OpenInApp`); `platform/notice.tsx`; `platform/page-title.tsx`, `crud/page-header.tsx`; `platform/story-info-button.tsx`, `story-dialog.tsx`; `onboarding/welcome-tour.tsx`; `platform/empty-state.tsx`, `error-state.tsx`; `scripts/check-notices.mjs` |
| Components | Pro `HoverCard`, `EmptyState`; HeroUI `Popover`, `Skeleton`; `SpotIllustration`; `InlineHelp` stays for fields |
| Replaces | the banner stack; the "Get started" strip on each page; the welcome tour's own buttons |
| Flag | `console.shell.v2` for the banner moves; the states and the info card are shared parts and need none |
| Tests | `walkthroughs.spec.ts`, `page-audit.spec.ts`; a unit test that each of the nine banners has exactly one new home; reduced motion: no autoplay |
| Risk | normal. `FactorBanner` and the billing lock are security and money notices: they become app strips and must stay visible. The review checks both |
| Size | L |
| Depends on | R1-05, R1-08 |

Each page declares its help once (summary, three actions, guide, video, tour). The card, the Help panel and
Search read the same record. A part with nothing behind it is left out.

### R1-11 The action system

| | |
| --- | --- |
| Scope | An action is declared once: its name, what it needs (nothing, one record, many) and what it costs. The shell places it in up to five spots: page, view, row, bulk, record. Six states in order (ready, working, done, failed, not now, long). Confirmation by cost, on top of the existing confirm rule |
| Boards | `Actions`, `ListRows`, `FoundControls` |
| Touches | new `components/platform/actions/` (registry, placement, runner); `crud/bulk-action-bar.tsx`, `crud/types.ts`, `row-actions-visibility.ts`; `platform/command-center/registry.ts`; `platform/context-menu.tsx`; `crud/confirm-dialog.tsx`, `platform/confirm-press-button.tsx` |
| Components | HeroUI `Button`, `Menu`, `Tooltip`; Pro `ActionBar`, `ContextMenu`; `notify`; `ShortcutKbd` |
| Replaces | hand-placed buttons, one resource at a time. Athletes is the first and the model |
| Flag | none; a resource opts in by declaring its actions |
| Tests | unit tests of placement and of the cost levels; `athletes.spec.ts`; the server still decides who may run an action, and a hidden action stays refused when called |
| Risk | normal. The money and message actions on Athletes are reviewed as high |
| Size | L |
| Depends on | R1-04 |

Two additions to "Confirming (one rule)" come with this PR and go into `docs/standards/ui.md` in the same PR:
confirm in place for an action that reaches people, and type-the-name-then-hold for one that cannot be undone.

### R1-12 The list page

| | |
| --- | --- |
| Scope | One list anatomy on `ResourceTable`: header with at most three page actions; figures that filter; saved views as tabs with a "Changed" state; layout segment; search and filter chips changed in place; sort, group, columns; sticky head; footer with count and totals; the glass bulk bar with "Select all N"; row menu in a fixed order with two quick icons on hover; keys J, K, X, Enter, Esc. State lives in the page address |
| Boards | `ListAnatomy`, `ListControls`, `ListRows`, `ListLayouts`, `WidgetStates` (the list behind a number), `ImportExport` |
| Touches | `crud/resource-table.tsx`, `filter-bar.tsx`, `saved-views-menu.tsx`, `bulk-action-bar.tsx`, `page-header.tsx`, `url-state.ts`, `table-memory.ts`; `platform/column-customizer*.tsx`, `resource-kpis.tsx`; `athletes-view.tsx` first |
| Components | Pro `DataGrid` or the present HeroUI `Table` inside `ResourceTable` (decide in the PR by bundle cost), `Segment`, `KPI`, `ActionBar`, `ItemCard` for the cards layout; HeroUI `Tabs`, `Tag`, `Popover`, `Pagination` |
| Replaces | the saved-views menu; per-page toolbars |
| Flag | `console.shell.v2` for the anatomy; Athletes first, then Families, Staff, Invoices, Registrations |
| Tests | `athletes.spec.ts`, `families.spec.ts`, `finance.spec.ts`, `live-tables.spec.ts`, `records.spec.ts`; `table-url-state.test.mjs`; virtualised rows keep their speed |
| Risk | normal |
| Size | L. Split: anatomy and Athletes, then the other lists |
| Depends on | R1-11 |

Release 1 ships Table and Cards on every list. Board and Calendar stay where a page already has them (Trials,
Schedule). In-place cell editing is R1-34. Row swipe is for phones only and uses a small shared swipe row
of our own, since HeroUI Pro for the web has none.

### R1-13 Search, Recent and the desktop header

| | |
| --- | --- |
| Scope | Search with the Assistant as its first row, actions for what was found, a useful empty state, Command K only. Recent as a rail button and the first group in Search. In the desktop app only: back, forward and Recent in the title bar |
| Boards | `Search`, `Desktop`, `Apps` |
| Touches | `platform/command-center/*`; `lib/desktop-feel.ts`, `dashboard/desktop-menu.tsx`; `apps/console/src-tauri` only if the title bar needs a new drag region |
| Components | Pro `Command`; `ShortcutKbd` |
| Replaces | the Shift Command F binding (removed); the header's jump button |
| Flag | `console.shell.v2` |
| Tests | `command-center.test.mjs`, `shortcuts.test.mjs`, `desktop-feel.test.mjs`; in a browser the back and forward buttons do not render |
| Risk | normal |
| Size | M |
| Depends on | R1-05, R1-11 |

Back closes a drawer before it leaves a list, and filters survive it. App tabs are R1-34.

### R1-14 The Ops console: shell and sign-in

| | |
| --- | --- |
| Scope | The Ops rail and frame in the same look. Sign-in by passkey, or by work email with a code followed by the second step. No password, no sign-up. A new operator lands on "Add a second step" and cannot skip it. The record timeline on an academy's page |
| Boards | `OpsRail`, `OpsHome`, `OpsAcademies`, `OpsAcademy`, `OpsRegions`, `OpsSettings`, `OpsLeads`, `OpsCalculator`, `OpsReleases`, `OpsSupport`, `AuthOps` |
| Touches | `apps/operator/src/components/app-shell.tsx`, `auth-frame.tsx`, `screens/sign-in.tsx`, `forgot-password.tsx` and `reset-password.tsx` (removed), `components/password-field.tsx` (removed), `lib/sign-in.ts`, `lib/nav.ts`, `ui.tsx` |
| Components | Pro `AppLayout`, `Sidebar`; HeroUI `InputOTP`, `Button` |
| Replaces | the password step |
| Flag | none |
| Server | An email code that works through the Ops Worker's cookie proxy. A magic link opened elsewhere cannot give an `ops.` session (`apps/operator/AGENTS.md` rule 7), so the code must be typed on the Ops origin. Operator password sign-in is then refused on the server, not only hidden. Own PR in `services/platform/identity`, reviewed as high |
| Tests | `apps/operator` `test`; new e2e for both ways in and for the forced second step; a server test that an operator password no longer signs in |
| Risk | high |
| Size | M for the shell, M for sign-in. Two PRs |
| Depends on | R1-01 |

Release 1 restyles the Ops screens that exist. Regions, the price calculator and the leads pipeline boards
show screens that are partly new; anything not in the Ops console today is R1-32 and R1-37.

### R1-15 Phone, Arabic and the access pass

| | |
| --- | --- |
| Scope | The console on a phone: the rail becomes a bottom bar with "More"; every drawer, menu and dialog is a sheet with three rest points; two deep at most. The Arabic pass with a native review of the new strings. An access pass over the new shell |
| Boards | `Phone`, `Rtl`, `Drawers` |
| Touches | `components/platform/shell/`; `dashboard/drawer/overlay-sheet.tsx`, `sizes.ts`, `stacked.tsx` |
| Components | Pro `Sheet`, `Resizable` (drawer widths 440, 560, 760, 1040 with snap), `Stepper` |
| Flag | `console.shell.v2` |
| Tests | `mobile-smoke.spec.ts`, `rtl.spec.ts`, `a11y.spec.ts`, `platform-a11y.spec.ts`, `drawers.spec.ts`, all with the flag on |
| Risk | normal |
| Size | M |
| Depends on | R1-04 to R1-13 |

The drawer stack is three deep today (`StackedOverlayProvider`). The board says two, and a third opens as a
full page. That change is in this PR.

### R1-16 The gate: switch on, then remove the old shell

| | |
| --- | --- |
| Scope | The phase gate of spec 051 with the flag on: `pnpm verify`, the console e2e suite, screenshots in light, dark, Arabic and phone, the owner's sign-off. Then the flag defaults to on in production. One release later: delete the old shell, the account drawer, the old settings shell, the bell, and the flag |
| Touches | `flags.ts`; later `dashboard/shell.tsx`, `nav-tree.tsx`, `platform/account-drawer.tsx`, `settings/settings-shell.tsx`, `notifications/bell.tsx` |
| Risk | high (the switch). The removal is normal |
| Size | S for the switch, M for the removal |
| Depends on | all of the above |

### R1-17 Money: balance and payouts, payout detail, set-up

Decision 19.

| | |
| --- | --- |
| Scope | A page "Balance and payouts" under Money: four figures (Available, On the way to your bank, Held, Next payout), this month's statement, the payout list, a payout's detail in a drawer, a page notice when Stripe needs information. "Set up Academorix Pay" as a four-step page with the status in words (Not active, In review, Needs information, Active). Every link to Stripe carries the new-tab mark |
| Boards | `MoneyBalance`, `MoneyPayout`, `MoneyPaySetup` |
| Touches | `settings/pay-page.tsx`, `pay-parts.tsx` (`PayoutRows`), `pay-model.ts`, `connect-card.tsx`, `connect-oauth.ts`; `finance-ops/overview-view.tsx`, `money-alerts.tsx`; `nav.ts` (a "Balance and payouts" tab under Money, Payments; address `/finance/payouts`, new); `packages/academorix/api/src/commerce.ts` and `http/routes-money.ts` for the server change below |
| Components | Pro `KPI`, `KPIGroup`, `Stepper`; `ResourceTable`, `ResourceDrawer`, `Notice`, `LifecycleChip`; `formatMoney` |
| Replaces | the balance and payout cards inside Settings, Payments |
| Flag | `console.shell.v2`; the page also needs the `payments` module |
| Tests | unit tests of the status words and of each figure from fixtures; e2e in `finance.spec.ts`; money as integer minor units; an operator in a support session is still refused (`services/lib/support-access.ts`); nothing cached that holds a bank detail |
| Risk | high (money) |
| Size | L. Two PRs: the server read, then the pages |
| Depends on | R1-06, R1-12 |

What the boards draw against what the product has. Read from `ConnectStatus`, `ConnectPayout` and
`MerchantBalance` in `packages/academorix/api/src/commerce.ts`.

| On the board | Today | Needs | Recommendation |
| --- | --- | --- | --- |
| Available, On the way, Held as three figures | one net `balanceMinor` from the ledger | server: read the connected account's Stripe balance (available, pending) and sum open disputes for Held | **Pilot.** Server change M1 |
| Next payout date and amount | payouts list only | none new: the earliest payout not yet paid, from the same list | **Pilot**, in M1 |
| This month's statement (carried over, collected, fees, refunded, held, paid out) | lifetime totals, no period | server: the same ledger sums for a period, with an opening balance | **Pilot.** In M1 |
| "Matches Stripe" | `lastReconciledAt`, `driftMinor` | none | **Pilot** |
| Masked payout bank account (`AE07 •••• 3456`) | not returned | server: the external account's last 4 and bank name from Stripe, read on demand, never stored | **Pilot**, as "•••• 3456" with the bank name. Stripe gives the last 4 only, so the IBAN's first characters as drawn cannot be shown. Server change M2 |
| Payout schedule ("every [n] working days") | not returned | server: the account's payout schedule from Stripe, in M2 | **Pilot**, read only, with "Change on Stripe" |
| Why a payout failed | `status` only | server: Stripe's failure reason as a fixed code the console words, in M2 | **Pilot** |
| What Stripe still needs, in words | `currentlyDue` keys | none: the console maps keys to sentences | **Pilot** |
| Balance over time (chart, 30 days, 90 days, term) | nothing | server: a daily balance series from the ledger | **Day one (decision 20), R1-35.** The statement ships first and the chart follows; server change M3 |
| The payments inside a payout, and their count | nothing | server: Stripe balance transactions per payout, matched to invoices | **Day one (decision 20), R1-35.** It is the largest item and has a second call per payout; server change M4. The payout drawer shows amount, dates and status until it lands |
| Bank reference per payout | nothing | server: Stripe's trace id, where the bank returns one. Whether UAE banks do was not checked | **Day one (decision 20), R1-35.** Server change M5; the column stays empty where the bank returns nothing |
| The four set-up steps with "Done", "Now", "Next" | one state: not started, onboarding, restricted, active | none: steps 1 and 2 read `detailsSubmitted` and `currentlyDue`; the bank step reads `external_account` in `currentlyDue` | **Pilot** |

Server changes, both in `services/money/commerce` (`api-connect.ts`, `stripe.ts`), each its own PR by
`service-builder`, reviewed as high, with tests that never call Stripe:

- **M1** `GET /commerce/admin/connect/balance`: available, on the way, held, next payout, and the period
  statement. Needs `finance.manage`. Amounts in minor units.
- **M2** adds to `connectStatus` and `connectPayouts`: bank last 4 and bank name, payout schedule, failure
  code. Read from Stripe per request and never stored or logged. One new row in the PII table of `AGENTS.md`
  (masked bank account, shown to `finance.manage` only).

### R1-18 Money: refunds, disputes and wallets

| | |
| --- | --- |
| Scope | The refund drawer opened from a paid invoice: full or part, reason, note, back to the card or to wallet credit, who can approve, what the family will see. The dispute record: the deadline as a strip, the facts, evidence, the text for the bank. Wallets as a list page with four figures, Balances and Activity tabs, "Adjust a wallet" |
| Boards | `MoneyRefunds`, `MoneyWallet` |
| Touches | `commerce/refund-flow.tsx`, `refund-destinations.ts`, `refunds-view.tsx`, `disputes-view.tsx`, `wallets-view.tsx`, `invoice-actions.tsx`, `invoice-money.tsx`, `kit.tsx` |
| Components | `ResourceDrawer`, `ResourceTable`, `ViewSegment` (Full, Part), `ChoiceCards` (destination), `Notice`, `FileDropzone`, `ActivityTimeline`, Pro `KPI` |
| Replaces | the present refund flow's layout and the three list pages' toolbars. The rules do not change |
| Flag | `console.shell.v2` |
| Server | none expected. Second approval above a threshold and "never the person who asked" already live in `services/money/commerce/refunds.ts`. Dispute deadlines and evidence, wallet expiry and the wallet ledger exist. To confirm in the PR: that the family preview text and the working-day estimate come from the server |
| Tests | `finance.spec.ts`; unit tests that the requester cannot approve in the UI and that the server's refusal shows as a toast; the confirm level is "money" (a dialog naming amount and person) |
| Risk | high (money, and it reaches families) |
| Size | L |
| Depends on | R1-11, R1-12 |

Day one (decision 20), R1-35: the "Assistant brief" on a dispute. It needs the Assistant to read registers and
messages for one family, which is an AI permission question before it is a layout. R1-35 settles that
permission first (what the Assistant may read for a dispute, and for whom), then fills the slot.

### R1-19 Settings, Money: two tabs

| | |
| --- | --- |
| Scope | Academy settings, Money becomes two tabs. **Payments**: Academorix Pay status, payouts (masked bank account and schedule from M2), ways families can pay, fees and currency. **Invoicing**: VAT, invoice numbers and due dates, late fees and reminders, refunds (policy, the second-approval amount, who may refund) |
| Boards | `SettingsPayments`, `SettingsInvoicing` |
| Touches | `settings/pay-page.tsx`, `sales-billing-page.tsx`, `vat-status.tsx`, `id-formats-card.tsx`, `policies-page.tsx`; `commerce/settings-invoicing.tsx`, `settings-memberships.tsx`, `pricing-settings.tsx`; `settings/registry.ts` |
| Components | `PageTabs`, the settings registry rows, `Switch`, `ContextualSaveBar`, `LockedReason` (VAT rate, currency) |
| Replaces | nine separate Money items of today (`sales-billing`, `payments`, `wallets`, `referrals`, `invoicing`, `memberships`, `pricing`, `booking-policies`, `policies`). Pricing, memberships, booking policies and referrals keep their own pages under Money in release 1; only what the two boards draw moves into the tabs |
| Flag | `console.shell.v2` |
| Server | to confirm in the PR. Late fees, due days and reminders exist in `services/money/commerce`, and the console has no screen for late fees or due days today. If any is not a settings key, the key is added first |
| Tests | `settings.spec.ts`; a change applies to new invoices only; branch overrides still show their badge |
| Risk | high (money rules) |
| Size | M |
| Depends on | R1-06, R1-17 |

### R1-20 Role homes: owner, coach, front desk, finance

| | |
| --- | --- |
| Scope | Home in the new frame for four roles, each a starting layout of the dashboard studio that the person can change: a greeting, an Assistant prompt, "Needs you", then that role's widgets. Finance: collected today and this month, overdue by age, next payout, the worst overdue invoices |
| Boards | `HomeRoles`, `HomeFrontDesk`, `HomeCoach`, `HomeFinance`, `HomeHero` |
| Touches | `dashboard/studio/dashboard-studio.tsx`; `dashboard/analytics/academy-dashboard.tsx`, `finance-dashboard.tsx`, `front-desk-dashboard.tsx`; `dashboard/coach-dashboard.tsx`; `overview-view.tsx` |
| Components | `DashboardStudio`, Pro `KPI`, `Widget`, charts; `AttentionChip` |
| Replaces | the fixed per-role dashboards as the default layouts |
| Flag | `console.shell.v2` |
| Server | the "Next payout" widget reads M1. The rest uses reads the finance dashboard has today; the overdue age bands are to confirm |
| Tests | each role lands on its Home (the server says the role); a widget the role may not see says so; `coach-console.spec.ts`, `front-desk-access.spec.ts` |
| Risk | normal; the finance widgets are reviewed as high |
| Size | L |
| Depends on | R1-04, R1-08, R1-17 |

The medical dashboard keeps working as it is. The other four role homes are R1-31.

## 6. Migration

### 6.1 Addresses do not change in release 1

Today the rail has 18 top-level entries: Overview, 16 groups and Settings, with 94 pages inside the groups
(counted from `nav.ts`). The canvas says "seventeen menu groups"; it counts the groups and Overview.

Release 1 regroups the rail and keeps every page address. Reasons:

- Console addresses are stored. Notifications keep a `deepLink.console` path in the database, and emails
  already sent carry them (`services/platform/notifications/core.ts`). A renamed address must redirect for as
  long as those live.
- 60 e2e files name console paths.
- Console addresses share their prefixes with the API (`/people/athletes`). A rename would split the two.
- The first move to these addresses (spec 051 D1) is recent, and its redirects are still in place.

So `nav.ts` gains a section layer: nine sections, each a list of existing item ids, some of them tabs under a
hub page. `currentNavItem` and the breadcrumb read the section from the item, not from the address.

### 6.2 Where each page goes

"Board" means the page is named on the `FoundMap` board. "Proposed" means the board does not name it and this
plan places it. Proposed rows need the owner's yes (question 1).

| Section | Page on the rail | Today's item and address | Tabs under it (today's pages, addresses kept) | Source |
| --- | --- | --- | --- | --- |
| Home | Home | Overview `/` | dashboards: My day, Academy, Money, your own | Board |
| People | Athletes | `/people/athletes` | Global ID links `/people/global-id` | Board; tab proposed |
| People | Families | `/people/guardians` | | Board |
| People | Staff and coaches | `/people/staff` | Coaches `/people/coaches`; Staff credentials `/health/credentials` | Board; credentials proposed |
| People | Documents and forms | `/people/documents` | | Board |
| People | Medical and clearances | `/health/medical` | Incidents and injuries `/health/incidents` | Board; tab proposed |
| People | Consents | `/health/consents` | Access log `/health/access-log` | Board; tab proposed |
| People | Safeguarding (restricted) | `/health/safeguarding` | | Board |
| Teams | Teams and rosters | `/teams` | Rosters `/teams/rosters` | Board |
| Teams | Trials | `/teams/trials` | | Board |
| Teams | Coach Studio | `/studio` | | Board |
| Teams | Development and skill cards | `/development/overview` | Progress, Performance tests, Team load, Footbar suggestions, Pathways, Goals, Drills, Curricula, Gradings, Awards (all `/development/*`) | Board; tabs proposed |
| Teams | Assessments | `/development/assessments` | | Board |
| Teams | Competitions and fixtures | `/competition/competitions` | Fixtures, Standings, Ladders, Analytics and history | Board; tabs proposed |
| Schedule | Calendar | `/schedule/calendar` | | Board |
| Schedule | Training | `/schedule/training` | | Board |
| Schedule | Matches | `/schedule/matches` | | Board |
| Schedule | Private sessions | `/schedule/private-sessions` | | Board |
| Schedule | Facility bookings | `/schedule/facility-bookings` | Recurring hires `/schedule/facility-hires`; Facilities `/academy/facilities` | Board; tabs proposed |
| Attendance | Registers | `/attendance/registers` | Emergency roll-call `/health/emergency` | Board; tab proposed |
| Attendance | Check-in and reception | `/attendance/check-in` | Reception `/front-desk`; Approvals `/front-desk/approvals`; Ratios and pickup `/health/pickup` | Board; last two proposed |
| Attendance | Visitors | `/front-desk/visitors` | | Board |
| Attendance | Analytics | `/attendance/analytics` | | Board |
| Enrolment | Registrations, Waitlist, Offers, Leads | `/enrollment/*` | | Board |
| Money | Overview | `/finance/overview` | | Board |
| Money | Invoices | `/finance/invoices` | Instalment plans `/commerce/payment-plans` | Board; tab proposed |
| Money | Payments | `/finance/payments` | Balance and payouts `/finance/payouts` (new, R1-17); Wallets `/commerce/wallets`; Exceptions `/finance/exceptions` | Board; tabs proposed |
| Money | Memberships and plans | `/finance/memberships` | Plans `/finance/memberships/plans`; Entitlements `/finance/entitlements` | Board; entitlements proposed |
| Money | Pricing | `/finance/pricing` | Discounts `/commerce/discounts`; Booking policies `/finance/booking-policies` | Board; tabs proposed |
| Money | Orders and refunds | `/commerce/orders` | Refunds, Returns, Disputes, Resolution cases (`/commerce/*`) | Board; last three proposed |
| Money | Expenses | `/finance/expenses` | | Board |
| Money | Payroll | `/finance/payroll` | | Board |
| Messages | Announcements | `/communication/announcements` | | Board |
| Messages | Messages | `/communication/messages` | | Board |
| Messages | Community | `/communication/community` | | Board |
| Messages | Campaigns and automations | `/marketing/campaigns` | Automations, Audiences, Referrals, Short links, Results (`/marketing/*`) | Board; tabs proposed |
| Messages | Templates | `/communication/notifications/templates` | Marketing templates `/marketing/templates` | Board |
| Messages | Delivery log | `/communication/notifications/log` | | Board |
| Reports | Overview, All reports, Saved views, Schedules | `/reports` and its `?tab=` forms | Onboarding funnel `/reports/onboarding` under All reports | Board; funnel proposed |
| Settings window | see 6.3 | Organisations and branches, Regions, Seasons, Sports and terminology, Notification settings, Marketing settings | | Board |

Module flags keep deciding what shows. A page that is switched off is absent from its section, as today.

Eleven tabs under "Development and skill cards" is more than a tab row should hold. It is accepted for the
pilot, because tabs scroll and Search reaches each page. Trimming it is a day-one addition (section 11).

### 6.3 Settings: 35 items into two windows

| New page | Today's registry items |
| --- | --- |
| Academy: General | `organization`, `profile`, `general`, `appearance` (academy default), `languages`, `domains`, `member-defaults`, `forms` (proposed) |
| Academy: Branding | `branding`, `email-branding`, `website` |
| Academy: Branches and seasons | `structure`, `seasons`, `sports`, `locations`; links to Organisations and branches, Regions, Seasons |
| Academy: Roles and permissions | `users`, `security` |
| Academy: Money | `sales-billing`, `payments`, `wallets`, `referrals`, `invoicing`, `memberships`, `pricing`, `booking-policies`, `policies` |
| Academy: Messages | `notifications`; Marketing settings |
| Academy: Assistant | `ai` |
| Academy: Integrations | `integrations`, `calendar` |
| Academy: Data and privacy | `privacy`, `audit`, `documents` |
| Academy: Plan and billing | `plan` |
| You: Profile | My profile |
| You: Sign-in and security | `/me/security` |
| You: Appearance | Preferences (theme, density, sidebar, digits, dates) |
| You: Notifications | `/me/notifications` |
| You: Apps and devices | Get the apps |

`safeguarding` (Ratios and pickup) already left Settings for `/health/pickup`.

### 6.4 Redirects and saved links

| Link | What happens |
| --- | --- |
| Any page address of today | unchanged; opens the same page in the new frame |
| `/settings` and `/settings/<page>` | opens the Settings window on that page, over the last console page, or over Home on a cold load |
| `/me/notifications`, the preferences shortcut | opens "Your settings" on that page |
| Addresses from before spec 051 (`/athletes`, `/finance?status=`) | still redirected by `lib/legacy-routes.ts` |
| A link in an old email or a stored notification | works, because nothing was renamed |
| Recent pages, pinned pages, saved views | keyed by address or table id; unchanged |
| Bookmarks to a drawer (`/people/athletes/ath_1`) | unchanged; each drawer layer stays in the address |

`legacy-routes.ts` says its redirects are kept for one release. Sent emails carry those addresses, so this plan
keeps the file until after the pilot. Change the comment in R1-04.

If the owner later wants addresses to match the nine sections (question 6), the mechanism is ready: add pairs
to `LEGACY_PREFIXES`, keep them for at least 12 months, and change `deepLink.console` at the source. That is
done only if question 6 says so, one section per PR.

## 7. Canvas to code

| Canvas page | Boards | Code area | PR |
| --- | --- | --- | --- |
| Foundations | `FoundRadius` | `packages/figentra/theming` (`roles.css`) | R1-01 to R1-03 |
| Foundations | `FoundColour`, `FoundSurfaces` | `packages/academorix/brand/tokens.css`, theming `semantic.ts`; no change beyond R1-01 and the glass rule | R1-01, R1-05 |
| Foundations | `FoundControls` | HeroUI parts under the component layer; `platform/command-center/shortcut-kbd.tsx` | R1-01, R1-11 |
| Foundations | `FoundIcons`, `FoundIllustrations`, `FoundAvatars` | `@academorix/brand` (`pictograms.ts`, `illustrations.ts`, `avatars.ts`), `dashboard/pictogram.tsx`, `spot-illustration.tsx`, `role-avatar.tsx`; already built | none |
| Foundations | `FoundMap` | `dashboard/nav.ts`, section 6 | R1-04, R1-06 |
| Shell | `Main`, `MainLight`, `ShellMenus`, `Tenant` | `components/platform/shell/` | R1-04 |
| Shell | `RailOptions`, `RailStyles`, `Rail`, `RailTwo`, `RailWork` | `components/platform/shell/rail/`, the Navigation setting | R1-04, R1-04a |
| Foundations | `FoundFields`, `FoundSpacing`, `FoundNotices`, `FoundChoices` | the rules of `docs/standards/ui.md` section 5e; theming `roles.css`; `platform/notice.tsx`; `platform/choice-cards.tsx` | R1-01, R1-10 |
| Home and dashboards | `HomeRoles`, `HomeFrontDesk`, `HomeCoach`, `HomeFinance` | `dashboard/studio/dashboard-studio.tsx`, `dashboard/analytics/*-dashboard.tsx`, `coach-dashboard.tsx` | R1-20 |
| Lists and records | `MoneyBalance`, `MoneyPayout`, `MoneyPaySetup` | `settings/pay-page.tsx`, `pay-parts.tsx`, `connect-card.tsx`, `finance-ops/overview-view.tsx`; `services/money/commerce/api-connect.ts` | R1-17 |
| Lists and records | `MoneyRefunds`, `MoneyWallet` | `commerce/refund-flow.tsx`, `refunds-view.tsx`, `disputes-view.tsx`, `wallets-view.tsx` | R1-18 |
| Settings and integrations | `SettingsPayments`, `SettingsInvoicing` | `dashboard/settings/pay-page.tsx`, `sales-billing-page.tsx`, `commerce/settings-invoicing.tsx`, inside Academy settings, Money | R1-19 |
| Lists and records | `Timeline`, `RecordAthleteAi` | `platform/activity-timeline.tsx`, `platform/records/*`; `dashboard/athletes/athlete-profile.tsx` | after R1-12, per page |
| Assistant | `AssistantEverywhere` | the fixed places of section 5e; `dashboard/assistant/summarise-chip.tsx` | R1-09, R1-12, then per page |
| Ops | `OpsPipeline`, `OpsProposal`, `OpsDemos`, `OpsDemoBuild`, `OpsSalesMap` | `apps/operator/src/screens/leads.tsx` and new screens | R1-32 |
| Onboarding, white label | boards being drawn on 2026-11-13 | `components/onboarding/*`, `settings/branding-editor/*` | not planned yet |
| Shell | `Glass`, `Panels`, `Desktop` | shell top bar and panel slot; `lib/desktop-feel.ts` | R1-05, R1-13 |
| Shell | `Account` | account menu; settings window | R1-06 |
| Shell | `Drawers` | `dashboard/drawer/*` | R1-15 |
| Shell | `Search`, `Apps` | `platform/command-center/*`; `dashboard/apps/*` | R1-13 |
| Shell | `Activity` | `components/platform/activity/`, `dashboard/notifications/*` | R1-08 |
| Shell | `PageHelp`, `Tour`, `Notices`, `PageStates` | `platform/page-title.tsx`, `story-*`, `notice.tsx`, `empty-state.tsx`, `error-state.tsx` | R1-10 |
| Shell | `Actions` | `components/platform/actions/` | R1-11 |
| Shell | `Phone`, `Rtl` | shell, drawers, i18n | R1-15 |
| Sign-in | `AuthSignIn`, `AuthCode`, `AuthFactor`, `AuthAcademy`, `AuthRegion`, `AuthSetup`, `AuthRecovery`, `AuthInvite`, `DevAccounts` | `routes/sign-in.tsx`, `sign-up.tsx`, `auth-status.tsx`, `components/auth/*`, `components/dev/` | R1-07 |
| Sign-in | `AuthOps` | `apps/operator/src/screens/sign-in.tsx` | R1-14 |
| Home and dashboards | `HomeHero`, `WidgetStates`, `KpiCharts` | `dashboard/studio/dashboard-studio.tsx`, `dashboard/analytics/*`, `overview-view.tsx`; in the new frame, restyled by R1-01 | R1-04; widget polish as touched |
| Home and dashboards | `StudioEdit`, `StudioDialogs` (new dashboard) | `dashboard/studio/dashboard-studio.tsx`; own dashboards exist; sharing is R1-33 | R1-33 for Share |
| Home and dashboards | `Kiosk`, `Analytics`, `Community` | `platform/focus-mode.tsx`; `dashboard/reports/*`; `dashboard/community/*` | R1-33 (Kiosk); others as they are |
| Lists and records | `ListAnatomy`, `ListControls`, `ListRows`, `ListLayouts`, `ImportExport` | `dashboard/crud/*`, `platform/column-customizer*.tsx`, `platform/import-drawer.tsx` | R1-12 |
| Lists and records | `CreateFlow`, `Calendar` | `dashboard/flows/*`; `dashboard/schedule/*`; in the new frame, no redesign | none in release 1 |
| Lists and records | `RecordAthlete`, `RecordTeam`, `RecordSession`, `RecordInvoice` | `dashboard/athletes/*`, `teams/*`, `registers/*`, `finance-view.tsx`; the timeline and the Assistant brief are added as each is touched | after R1-12, per page |
| Settings and integrations | all eight | `dashboard/settings/*`, `platform/settings-window/` | R1-06 |
| Assistant | `AssistantPanel`, `AssistantBlocks`, `AssistantConsent`, `AiKit` | `dashboard/assistant/*` | R1-09 |
| Ops | all nine | `apps/operator/src` | R1-14 |
| Builders | all five | not built | R1-36, last |
| Parts | `Rail`, `OpsRail`, `AuthArt`, `SettingsNav` | shell rail; Ops `app-shell.tsx`; `components/auth/auth-frame.tsx`; settings window nav | R1-04, R1-14, R1-07, R1-06 |

The canvas boards were drawn and not rendered or checked visually (the canvas notes say so). Ten boards were
flagged as tight. A builder who finds a board that cannot fit as drawn follows the rules in
`docs/standards/ui.md` and says so in the PR.

## 8. Checks on every PR: access, Arabic, themes

| Check | How |
| --- | --- |
| Keyboard | every new control reached and used by keyboard; focus visible; Escape closes the top layer and focus returns to the opener |
| Names | every pressable has an accessible name; a count has words ("Money, 3 overdue"); decorative art is `aria-hidden` |
| Colour | never the only signal: a status has an icon and a word |
| Contrast | AA for text; 3:1 for field edges and focus rings; text over glass checked over a busy table |
| Motion | reduced motion: no autoplay, no slide; reduced transparency: glass is solid |
| Automated | `a11y.spec.ts` and `platform-a11y.spec.ts` (axe) with the flag on |
| Arabic | logical classes only (`check-rtl.mjs`); the rail on the right; arrows and slanted marks flip; numbers, times, chart time axes, the wordmark and email addresses do not; `rtl.spec.ts` |
| Arabic wording | new strings in `ar` and `ru`; Arabic reviewed by a native speaker before the gate; terms from `docs/standards/arabic-glossary.md` |
| Themes | each new screen in light and dark, and on an academy with a brand colour |
| Density | comfortable, compact and dense |
| Phone | 375 px: sheet for every overlay, no sideways scroll |
| Evidence | screenshots in the PR: light, dark, Arabic, phone |

## 9. Bundle budget

The budget file (`ci/scripts/console-bundle-budget.json`) holds: initial 1,341 KiB gzip, total 3,900 KiB,
largest chunk 512 KiB. Its last notes say about 1,269 KiB initial and 3,696 KiB total were measured before the
Community, Website editor and Assistant screens. The total was raised to 3,900 on 2026-11-13 and the initial
was not.

| Change | Effect | Estimate |
| --- | --- | --- |
| R1-01 `roles.css` | CSS on the first load | under 3 KiB gzip |
| Two shells behind a flag (R1-04 to R1-15) | the new shell must be a lazy chunk chosen in `root.tsx`, so only one shell loads | 0 on the initial load if lazy; about 40 to 60 KiB if not |
| Settings window, Activity, Assistant panel, Search | each lazy, loaded on first open, as the Assistant is today | 0 initial; 60 to 120 KiB total |
| Action registry | in the shell chunk | 5 to 10 KiB |
| Three rail styles (R1-04a) | each style is its own lazy chunk, so a person loads only the one they chose | 0 extra on the initial load beyond one rail; 15 to 30 KiB total for the other two |
| Pro `DataGrid`, if chosen in R1-12 | a list chunk | unknown; measure before choosing |
| Money pages and role homes (R1-17 to R1-20) | lazy route chunks; the pages mostly exist today | 0 initial; 30 to 60 KiB total |
| Removing the old shell (R1-16) | gives back its size | minus 30 to 60 KiB total |
| Dev tools drawer | never in a production build | 0 |

Rules for the builders: the initial budget is not raised for this work. Every new surface that is not on the
first screen is `lazy()`. Each PR pastes the output of `pnpm --filter @academorix/console size` in its body. If
the total passes 3,900 KiB, stop and split, do not raise.

None of the estimates above was measured.

## 10. Open questions for the owner

1. **Pages the map does not name.** Section 6.2 places about 40 pages as tabs (for example Wallets under
   Payments, Staff credentials under Staff and coaches, Ratios and pickup under Check-in and reception).
   Recommended: accept the table as it is for the pilot and adjust after watching the first academy use it.
2. **Passwords on the console.** The sign-in board says "No password anywhere". Staff with a password exist in
   the seed and the code. Recommended: build the board's form, and keep a quiet "Use a password instead" link
   for release 1. Remove it after the pilot, once the email code is proven to arrive.
3. **UAE PASS.** The board draws passkey, Google and Apple. The console also has UAE PASS today. Recommended:
   keep it as a third account button wherever it is switched on.
4. **If the revamp is not finished when the pilot is otherwise ready.** The flag allows a pilot on the old
   shell. Recommended: decide then, with the gate's results in hand; R1-01 to R1-03 and the new sign-in ship
   either way, since they are not behind the flag.
5. **Branches and seasons inside Settings.** They are full pages with a map, drawers and season detail.
   Recommended: in release 1 the Settings row opens those pages; fold them into the window after the pilot.
6. **Addresses.** Recommended: keep today's addresses for good. They work, they match the API, and old emails
   depend on them. Rename only if a real user is confused by one.
7. **Row heights.** Review 3 sets minimum row heights of 44 and 40 px. The dense setting uses 32. Recommended:
   the minimums apply at the comfortable density and on touch screens; compact and dense stay a personal choice.
8. **An academy's font.** The "An academy's own look" board keeps type as Academorix's. An academy can pick a
   vetted font today. Recommended: leave the font choice until you confirm that board; the radius choice goes
   now (radius plan, question 2).
9. **Drawer depth.** Today three deep, the board says two. Recommended: two, as drawn.

## 11. Day-one additions (was the release 2 backlog)

Decision 20 moves every row of this table into release 1. Section 14 gives each a PR id and the order. A row
that says so still needs its own plan before work starts.

| Item | Boards | Note |
| --- | --- | --- |
| Dashboard sharing by role | `StudioDialogs` | the server answers each widget for the viewer, so a shared layout cannot leak a figure |
| Kiosk mode | `Kiosk` | on `FocusModeShell`; PIN to leave; first names only |
| Integrations Discover | `Integrations` | eight built-in today; no marketplace before |
| In-place cell editing | `ListRows` | only where a mistake is cheap and can be undone |
| App tabs in the desktop app | `Desktop` | |
| Board and Calendar layouts for every list | `ListLayouts` | |
| Demo generator | none | |
| Sales pipeline | `OpsLeads`, `OpsCalculator`, `OpsPipeline`, `OpsProposal`, `OpsDemos`, `OpsDemoBuild`, `OpsSalesMap` | beyond today's Ops pages |
| Money: balance chart, the payments inside a payout, bank reference, the Assistant brief on a dispute | `MoneyBalance`, `MoneyPayout`, `MoneyRefunds` | R1-35; each needs a server change (M3 to M5 in section 14) |
| Role homes beyond owner, coach, front desk, finance | `HomeRoles` | the medical dashboard exists and keeps working |
| Declared pages (`defineResource`) | `BuilderConsole`, `BuilderPage` | ideas from `@stackra/panel`; see the recommendation |
| Form, automation and report builders | `BuilderForm`, `BuilderAutomation`, `BuilderReport` | spec 056 D2 decides the form builder |
| The Assistant's fixed places on every record and widget | `AiKit` | |
| The timeline on every record | `RecordAthlete` and the other record boards | built per page as touched; finished here |
| Trim the Development tabs; fold Branches and seasons into Settings | `FoundMap` | |
| Landing and mobile on the radius scale | `FoundRadius` | radius plan, question 3 |
| Address renames | `FoundMap` | only if question 6 says so |
| Old shell and flag removed | | second half of R1-16 |

## 12. Open work

The rows belong in `REMAINING-TASKS.md`, as a new section after section 20, one row per PR id above (R1-01 to
R1-38, with R1-04a, and the server changes M1 to M5), priority P0 because the owner placed the revamp before the pilot, and one row for the questions in
section 10. They were not added with this plan, so the task list is still missing them.

## 13. Not verified

- Whether a typed email code exists for the console and for Ops sign-in (R1-07, R1-14).
- Whether a per-person Assistant choice is already stored on the server (R1-09).
- The Pro selector list for the component layer (R1-01).
- Every bundle estimate in section 9.
- For the Money PRs: whether Stripe returns a bank reference for UAE payouts; whether late fees, due days and
  reminders are settings keys today; whether the family's refund preview text comes from the server.
- How any board looks when rendered. The canvas was read as text.
- The boards added on 2026-11-13 after the first read, apart from `RailOptions`. They are placed in section 7 by
  their names only.
- Whether GitHub CI is running. The session notes say it was blocked by billing on 2026-11-12. If it still
  is, the local gate (`pnpm ci:local`) stands in for "green CI" until it returns.

## 14. Amendment, evening of 2026-11-13: nothing is deferred

The owner said "implement all day 1 no defers", after "yes on all all in day 1" (the three rail styles) and
"move money pages and finance home to the pilot too". Decision 20 reads this as: nothing drawn on the canvas
is left for a second release. It replaces decision 2 and turns section 11 into release 1 work.

What this costs, plainly. Section 11 held about as much work as R1-01 to R1-20 together. Several rows need a
server change or a plan of their own, and none of the sizes below was measured. The flag (`console.shell.v2`)
still lets the pilot start on the old shell if the gate is not green, so the order in 14.2 puts first what the
first academy touches every day.

### 14.1 The added PRs

| Id | What | Boards | Needs |
| --- | --- | --- | --- |
| R1-21 | Brand Definition 1.1: lift the dark surfaces, keep Night (decision 23) | `FoundColour`, and every board shows it | the values that reach the apps are `SEMANTIC_TOKENS_BY_MODE` in `packages/figentra/theming/src/core/semantic.ts`, which generates `css/theme.css` and `css/native.css`; the brand file is brought to the same values; the academy tint in `compute.ts` must keep the ladder; a ladder gate in `status-contrast.test.ts` (14.4) |
| R1-22 | Colour is never the only signal: an overdue count is an outline, amber text uses the warning text colour, the Combat tag takes the keyline in dark | `FoundColour`, `Rail` | the theme's component layer |
| R1-23 | The language switcher: one control in three places, a searchable dialog above seven languages | `Language` | none |
| R1-24 | Layout mode: arrange the rail, the top bar, the settings list and a page | `ArrangeMap`, `ArrangeRail`, `ArrangeTopbar`, `BuilderPage` | two settings keys, `appearance.layout` (person) and `appearance.layout.roleDefaults` (academy; the registry has no role level); `@dnd-kit` is already in the console, and `column-customizer-panel.tsx` has the keyboard pattern to copy |
| R1-25 | Settings clean-up: names and pages, one store per idea, homes for keys with no editor, levels | `SettingsAll`, `SettingsLevels`, `SettingsDupes`, `SettingsNames`, `SettingsStates`, and the settings pages | decision 24; four parts (14.3) |
| R1-26 | Finding a setting: search inside the window, an address per row, old addresses that land on the new row, "Explain this setting" | `SettingsSearch` | a keyword list per key, in English and Arabic |
| R1-27 | Onboarding: the owner's first run, a staff member's first run, the set-up checklist, one console for four sizes | `OnbMap`, `OnbWelcome`, `OnbBasics`, `OnbBrand`, `OnbPeople`, `OnbChecklist`, `OnbStaff`, `ScaleSizes` | reads the arrival journey of spec 057 |
| R1-28 | The branding studio, the preview wall, the academy's own address, the guard rails | `BrandMap`, `BrandStudio`, `BrandPreview`, `BrandTwo`, `BrandDomain`, `BrandGuards`, `BrandSport` | the branding editor exists; this is its new shape |
| R1-29 | How the Assistant shows itself (edge, tint, speed bars) and the hand-off | `AiGlow`, `AiStates`, `AiHandoff`, `AssistantEverywhere`, `AiKit`, `RecordAthleteAi` | the brand mark only, never a sparkle |
| R1-30 | The timeline on every record | `Timeline` and the record boards | |
| R1-31 | Role homes for the other four roles | `HomeRoles` | |
| R1-32 | Ops sales: the board, the proposal, demo academies, the demo builder | `OpsPipeline`, `OpsProposal`, `OpsDemos`, `OpsDemoBuild`, `OpsSalesMap`, `OpsLeads`, `OpsCalculator` | its own plan first |
| R1-33 | Dashboard sharing by role, and kiosk mode | `StudioDialogs`, `Kiosk` | |
| R1-34 | Integrations Discover, in-place cell editing, app tabs, board and calendar layouts for every list | `Integrations`, `ListRows`, `Desktop`, `ListLayouts` | |
| R1-35 | Money, the four rows left out of R1-17 and R1-18: balance over time, the payments inside a payout, the bank reference, the Assistant brief on a dispute | `MoneyBalance`, `MoneyPayout`, `MoneyRefunds` | server changes M3 (a daily balance series from the ledger), M4 (the payments inside a payout, matched to invoices), M5 (the bank's reference, where the bank returns one); the dispute brief needs its AI permission settled first |
| R1-36 | The builders: declared pages, the form, automation and report builders | `BuilderConsole`, `BuilderPage`, `BuilderForm`, `BuilderAutomation`, `BuilderReport` | each from its own plan; spec 056 D2 decides the form builder |
| R1-37 | Ops platform settings on one page, and the three new Ops settings pages | `OpsSettingsAll` | the Ops part of R1-25 |
| R1-38 | Theme alignment with HeroUI: one component layer for the console and Ops, our variables out of app stylesheets, a run time that writes source variables only, three new gates | `FoundTheme` | `docs/standards/theming.md`; follows R1-01 (14.5) |

### 14.2 The order

1. R1-21, R1-22, R1-23, then R1-38 straight after R1-01: small, in the theme, and every later PR is drawn on them.
2. R1-27 onboarding and R1-30 the timeline: the first academy meets both on its first day.
3. R1-25 and R1-26, the settings clean-up and search.
4. R1-29 the Assistant's look, then R1-35 Money.
5. R1-31 role homes, R1-28 branding, R1-24 layout mode.
6. R1-33 and R1-34.
7. R1-32 and R1-37, for Ops.
8. R1-36, the builders, last.

### 14.3 The settings clean-up, in four parts

Findings are numbered as in `docs/plans/settings-findings-2026-11-13.md`.

| Part | What | Findings |
| --- | --- | --- |
| a | Names, pages and redirects: 25 page names, every old address lands on its new page | N1 to N20, D7, D8, D13 to D16, O4, O8, O9 |
| b | One store per idea, with the values moved: currency, time zone, email sender, quiet hours, prefixes, booking rules, refund text, entities, low balance, idle lock | D1 to D6, D9 to D12, D17 to D21 |
| c | A home for the 56 keys with no editor, and the four pages that save values nothing reads | O1 to O3, O5 to O7, O10 |
| d | Levels: an academy default for language, delivery and summary time; pages that follow the branch say so | W1 to W9 |

Part c removes two pages (Payer wallets, Languages). That needs the owner's yes, like any removal.

### 14.4 Decided the same night ("Six yes")

The owner answered yes to all six. Each is drawn on the canvas and listed on its "Start here" board.

| Decision | What was approved | Why |
| --- | --- | --- |
| The dark ground (23) | Keep `--night` exactly. Lift only the surfaces on it: `--surface` 0.215, `--surface-secondary` 0.255, `--surface-tertiary` 0.295, `--overlay` 0.235, `--border` 0.39, `--separator` 0.30 (lightness in oklch, chroma 0.008, hue 125) | A card's edge is 1.27:1 against the page today and 1.45:1 after; text on a card stays 16:1. Night does not change, so the logo rules, patterns, illustrations, emails and the pitch stay valid. True black and a lifted page were both tried and rejected |
| A gate for the ladder | Each surface level at least 1.1:1 over the one below, a line at least 1.25:1 on its surface, a field edge at least 3:1, for the baseline, every preset and a sample of academies | so the ladder cannot drift back, and an academy's tint cannot flatten it |
| The settings clean-up (24) | All 60 findings, including the removal of two pages | 14.3 |
| Organization as a settings level (27) | After the pilot | it is a new level in the settings service; the pilot academy is one academy |
| The sign-in stage in light (28) | It stays Night in both themes | it is a stage, not a page |
| Layout mode's rules (29) | As drawn on the three Arrange boards | |
| White label limits (30) | Own sending domain: later. Own app in the stores and hiding "Powered by Academorix": not offered | as marked on `BrandMap` |

Still open: the Arabic wording on the boards is a draft and needs a native review before any of it is copied
into the product.

### 14.5 Theming: the HeroUI round

The owner asked for a round on HeroUI and HeroUI Pro theming, so that one global theme controls the look.
Three readers went through the installed HeroUI v3 (3.2.6), HeroUI Pro, HeroUI Native (1.0.10) and our own
theme files. The result is `docs/standards/theming.md`. In short:

- **We are on the right track.** The theme engine uses HeroUI's own variable names, sets the source
  variables and the hover and soft forms for both themes, generates web and mobile from one definition, and
  writes only variables for an academy.
- **The look is not yet controlled from one place.** The brand file and the theme file both declare the
  roles and disagree (4px against 8px, a field edge against none). The console repairs the look in its own
  stylesheet with about 52 rules that Ops and mobile do not get. The run time writes radius, the field edge
  and fonts inline, which beats every stylesheet.
- **R1-01 already moves the right way.** R1-38 finishes it:

| Part | What |
| --- | --- |
| a | The component layer of R1-01 is shared by the console and Ops, and the console's rules on HeroUI and Pro parts move into it, without `!important` and without doubled selectors |
| b | Our own variables leave app stylesheets for the theme: `--warning-text`, `--surface-selected`, `--brand-mark`, `--density-*`, `--certificate-*`, `--settings-accent-*`. The console stops redefining `--surface-hover` |
| c | The run time writes source variables only: not the field edge, not fonts picked by script |
| d | The status soft fills get their hover partners in both themes |
| e | Fonts and the cursor block are declared once, in the theme package |
| f | The brand file stops declaring roles, or is regenerated to the same values. This needs the brand kit's owner |
| g | Three gates: a contract with the installed HeroUI variables, a ratchet on look rules in app stylesheets, the dark ladder |

Adding a variable from now on follows `docs/standards/theming.md` section 4.

### 14.6 Not verified, added by this amendment

- The sizes and the order above.
- Whether the brand file can be regenerated for R1-21 and R1-38 without the brand kit's owner: the kit lives
  outside this repository. The theme engine's own values can be changed here.
- For the theming round: nothing was rendered in a browser or a simulator; HeroUI's current online docs were
  not read; the effect of the inline font variables on Arabic was inferred from the cascade.
- The findings' own "not verified" list (the end of `settings-findings-2026-11-13.md`).
- How the layout composer the Arrange boards follow stores a role default: the reference dashboard saves a
  default with no role check in its interface, which this product must not copy.
