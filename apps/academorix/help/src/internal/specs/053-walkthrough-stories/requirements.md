# Requirements Document

## Intake

**Problem:** A new member who opens the console or the mobile app sees a full product with
no guide. The console has 18 nav sections and about 100 pages. The app has three tab sets
(coach, family, athlete). Nothing explains what a section is for, what to do first, or where
help lives. The sign-in page has a carousel (spec 044) and the app has a push primer, but
neither explains a section once the person is inside. The owner approved the scope on
2026-10-10 (TASKLIST §4b, items 5.1–5.6 and 5.9), after reviewing SportEasy's onboarding:
short story slides per feature, priming before the system permission prompt, and our own
illustrations made from our real screens. No stock photos. No paywall in the app.

**Risk class:** standard. No money moves and no special-category data is read. Two things need
care. The "seen" state is per person and must not leak across a sign-out (spec 050
Requirement 12). Analytics must carry no personal data (`AGENTS.md` PII table, analytics row).

**Lifecycle path:** full spec. It covers a shared content model, two players (web and native),
two user-scope settings keys, an analytics catalogue change, 38 stories (24 console, 14 mobile) with copy in
three languages, and an accessibility gate.

## Discovery

**Current behaviour:**

- **Console sign-in carousel.** It lives in `apps/academorix/console/src/components/auth/carousel.tsx`
  (`Carousel`, `SLIDE_INTERVAL_MS = 7_000`, `shouldAutoAdvance`) and
  `components/auth/slides.tsx` (the Slide Registry). Each `Slide` is `{ id, title, body,
  Visual }`, with i18n keys typed as `AcademorixMessageKey`. The carousel follows the WAI-ARIA
  APG pattern. It pauses on hover and focus, follows reduced motion, mirrors in RTL, and
  records `auth_slide_viewed`. Visuals are UI Snippets: real components with sample props,
  marked `aria-hidden` and `inert`.
- **Console page title.** Every console page renders its title through the one title row,
  `components/platform/page-title.tsx` `PageTitle` (spec 051 D12). Both `PageHeader`
  (`dashboard/ui.tsx`) and `ResourcePageHeader` (`dashboard/crud/page-header.tsx`) use it.
- **Console nav.** The nav is defined in `components/dashboard/nav.ts` (`NAV`, `NAV_ITEMS`,
  `currentNavItem`, `groupOf`). There are 18 top-level entries: Overview, Academy, People,
  Teams, Enrollment, Schedule, Attendance, Coach Studio, Development, Health & safeguarding,
  Competition, Finance, Commerce, Front desk, Communication, Marketing, Reports & exports,
  Settings.
- **Route to module.** `apps/academorix/console/src/functions/modules.function.ts` maps a route to a module through
  `moduleForPath` and `pathEnabled`, using `MODULE_FLAGS` in `packages/academorix/api/src/core/flags.ts`.
  The app's equivalent is `apps/academorix/mobile/src/functions/modules.function.ts`. The member payload `/me/config`
  (`MemberConfig.modules.enabled`) is the plan's modules ∩ effective flags.
- **Who may open a console path.** `canOpenConsolePath(holds, path)` in
  `packages/figentra/iam/src/academorix/console-areas.ts` decides from the caller's server-granted
  permissions. Console roles are `CONSOLE_ROLE_KEYS`: owner, admin, branch_manager,
  front_desk, finance, medical, coach.
- **Page help.** `components/help/help-panel.tsx` `HelpButton` opens a top-bar Sheet with the
  articles for the current route (`useHelpForRoute`). Its open state is local to the
  component, so nothing else can open it. TASKLIST 3.9 ("page help drawer on every page") is
  open.
- **Mobile tabs.** The tab sets are NativeTabs in `apps/academorix/mobile/src/app/{coach,family,athlete}/_layout.tsx`:
  - coach: `Today · Roster · Plans · Me`. Plans is hidden when `studio` is off. A hidden
    `Notes` tab also exists.
  - family: `Home · Schedule · Progress · Payments · Family`. Payments is hidden when
    `invoices` is off.
  - athlete: `Home · Schedule · Progress · Goals · Me`. Goals is hidden when `goals` is off.

  TASKLIST 5.3 names "Home, Schedule, Athletes, Messages, Me", which is not a tab set that
  exists (decision O1).
- **Push primer.** One already exists. `apps/academorix/mobile/src/app/notifications/push.tsx` is the primer
  sheet. `components/notifications/push-primer-card.tsx` is the inbox banner. The onboarding
  notifications step is `app/onboarding.tsx` `turnOn()`. `lib/push.ts` provides
  `push.requestPermission()`, `primerDismissedRecently()` (14 days) and `dismissPrimer()`. The
  system prompt is requested from two call sites, both behind a "Turn on" press. There is no
  "open Settings" path once iOS has answered `denied`. The primer is not offered at a moment
  of value after onboarding.
- **Settings framework (spec 049).** Definitions files use `defineSettings(module, {...})`,
  for example `services/platform/identity/accounts/src/modules/identity/functions/settings.function.ts`, which owns `appearance.locale` (user scope)
  and, per spec 051 D4, the console preference keys. User values are written with
  `PUT /settings/values { scope: "user", key, value, expectedVersion }` and read with
  `GET /settings/effective/:key?scope=user`, both with an ETag. Clients use
  `useEffectiveSettings` and `useSaveSetting` in `@academorix/api/react`. The `json` type is
  supported (`services/academorix/comms/marketing/src/modules/campaigns/services/settings.service.ts`). User values are global per person unless
  `perTenantUser: true`. Every write appends a history row and one `setting.changed` audit
  event.
- **Onboarding (spec 045).** `services/academorix/academy/onboarding` runs the personal and academy journeys and
  auto-opens a run before the home screen. A tour must never stack on top of it.
- **Analytics.** The catalogue is `packages/figentra/analytics/src/core/events.ts`
  (`defineEvents`, `p.enum`, `p.label`, `p.number`, `p.boolean`, `p.path`). `PII_KEY_PATTERN`
  rejects property names that look personal (`text`, `message`, `name`, `image` …). Existing
  neighbours are `auth_slide_viewed` and `help_opened`.
- **Packages.** `@academorix/domain` already holds coded journeys (`onboarding.ts`) and has
  one export (`.`). No package holds a story or tour model today.

**Repository topology:** `packages/academorix/domain` (content model, factory, pure selection),
`packages/figentra/analytics` (catalogue), `packages/academorix/api` (hooks), `packages/figentra/i18n` (en/ar/ru copy),
`services/platform/identity/accounts` (settings definitions), `apps/academorix/console` (definitions, dialog, title
button, help-panel provider, preferences), `apps/academorix/mobile` (definitions, player route, tab
triggers, settings row, primer), `apps/academorix/journeys/src/__tests__/console`, `apps/academorix/mobile/__tests__/maestro`.

**Dependencies:** HeroUI v3 and HeroUI Pro (`Modal`, `Button`, `Sheet`); `motion/react`
(already in the console); HeroUI Native, Uniwind, `react-native-reanimated` 4.5,
`react-native-gesture-handler` 2.32, `expo-image`, `expo-haptics`, `expo-router` (all already
in the app). No new runtime dependency.

**Ownership:** `console-builder`, `mobile-builder`, `service-builder` (settings key only),
`accessibility-reviewer` (WCAG gate), `test-engineer`, `package-steward` (the new domain
module), the owner (copy review, decisions O1–O8), translators (ar, ru).

**Constraints:**

- `AGENTS.md` rules 1, 2, 5, 6, 7 and 10. Hooks only. Sport-agnostic wording through
  `terminology()`. Persona is presentation. Uniwind plus HeroUI Native tokens. Native feel.
  Tenant from the session.
- Module boundary rule: shared packages hold factories, apps hold definitions.
- No shared React components across web and native.
- Spec 051 D3: no new console package. D12: one title row. Checklist §98: reuse first.
- `not-built-yet.md`: no runtime schema engine and no SDUI. Stories are coded data shipped in
  the app bundle and never served as UI by the backend.
- No new service unless justified (see Requirement 7).

**Sources:**

| Source | What it established |
| --- | --- |
| the retired TASKLIST §4b (git history; open rows are in `cbc6fc6270:docs/history/REMAINING-TASKS.md` section 15) | owner-approved scope 5.1–5.6, 5.9 |
| `apps/academorix/console/src/components/auth/{carousel,slides,tip-line}.tsx` | carousel pattern, interval, snippet visuals |
| `apps/academorix/console/src/components/platform/page-title.tsx`, `dashboard/nav.ts` | one title row, 18 sections |
| `apps/academorix/console/src/components/help/help-panel.tsx` | help panel, local open state |
| `apps/academorix/console/src/functions/modules.function.ts`, `apps/academorix/mobile/src/functions/modules.function.ts`, `packages/academorix/api/src/core/flags.ts`, `packages/academorix/api/src/core/config.ts` | module gating, `MemberConfig.modules.enabled` |
| `packages/figentra/iam/src/academorix/{console-areas,roles}.ts` | `canOpenConsolePath`, role keys |
| `apps/academorix/mobile/src/app/{coach,family,athlete}/_layout.tsx` and tab screens | real tab sets and their content |
| `apps/academorix/mobile/src/functions/push.function.ts`, `app/notifications/push.tsx`, `components/notifications/push-primer-card.tsx`, `app/onboarding.tsx` | existing primer |
| `services/platform/identity/accounts/src/modules/identity/functions/settings.function.ts`, `services/platform/settings/README.md`, `packages/figentra/settings/src/core/define.ts` | user-scope keys, `json` type, writes, audit |
| `services/academorix/academy/onboarding/README.md` | journeys that auto-open first |
| `packages/figentra/analytics/src/core/{events,catalog}.ts` | catalogue rules, PII key pattern |
| `apps/academorix/help/src/internal/specs/050-mobile-e2e`, `apps/academorix/help/src/internal/specs/051-console-canonical-ux-ia` | format, session isolation, D3/D4/D12 |

## Introduction

Spec 053 adds **walkthrough stories**: short, illustrated, three-to-four-slide introductions
to each main console section and each mobile tab. A story plays once, the first time a
person reaches that place, and can be replayed at any time. The content is defined once as
typed data. The console plays it in a carousel dialog. The app plays it in a full-screen,
story-style player. The person's "seen" state is stored server-side so it follows them across
devices. The spec also tidies up the push notification primer so the system prompt is only
ever asked after a value-first screen.

**Users:** the Owner, Admin, Branch Manager, Front Desk, Finance, Medical and Coach (console);
the Coach, Guardian and Athlete (mobile); the Content Author (writes story data); the
Translator; the Product Owner (reads story analytics).

**Business outcome:** a new member understands each section in under 30 seconds and lands on
a real first action. The owner can see which stories are completed, skipped or acted on.

**In scope:** the content model, factory and selection logic; the console dialog, the
page-title info button and help-panel hand-off; the mobile player and tab triggers; seen state
(server plus local fallback) and Replay tours; push priming; analytics events; accessibility,
i18n, dark mode and performance; the initial story list in `stories.md` (English drafts with
ar/ru keys).

**Out of scope:** "What's new" release sheets (5.11), sample data (5.10), mobile staff mode
(5.7, spec 054), in-app paywall (never), video or Lottie stories, server-delivered or
tenant-authored stories, and coach-marks or spotlight tours over live UI.

## Glossary

| Term | Definition |
| --- | --- |
| Story | One walkthrough: an ordered list of 1–5 Slides about one Surface, with an id, version, audience and module. |
| Slide | One page of a Story: title key, body key, Illustration Ref, optional CTA. |
| Surface | Where a Story belongs: a console section (`console:<navEntryId>`, for example `console:schedule`) or a mobile tab (`mobile:<persona>:<tab>`, for example `mobile:family:payments`). |
| Variant | A Story targeted at a subset of roles or personas for the same Surface (for example `console.overview.coach`). |
| Story Catalogue | One app's list of Story definitions, made with `defineStories()`: `apps/academorix/console/src/components/walkthroughs/stories.ts` or `apps/academorix/mobile/src/components/walkthroughs/stories.ts`. |
| Illustration Ref | A string id that the app resolves to a lazily loaded illustration component or image. It is never a URL and never a screenshot of real data. |
| CTA | A slide's optional call to action: a real route (`{ kind: "route", href }`) or a registered app action (`{ kind: "action", id }`). |
| Story Player | The console Story Dialog or the mobile Story Screen. |
| Seen Record | Per person and per Story: the highest version seen, the outcome (`completed` · `skipped`) and the time. |
| Tours Key | The user-scope settings key `tours.seen` (json) that holds Seen Records. Defined in `services/platform/identity/accounts/src/modules/identity/functions/settings.function.ts`. |
| Autoplay | Whether due Stories open by themselves. User-scope key `tours.autoplay` (boolean, default `true`). |
| Due | A Story is Due for a viewer when its Surface is reached, its module is enabled, the viewer is in its audience, Autoplay is on, and no Seen Record has a version ≥ the Story's version. |
| Push Primer | The value-first screen shown before the operating system's notification permission prompt. |
| Viewer | The signed-in person plus what the server says about them: role keys or persona, granted permissions, enabled modules, locale. |

## Requirements

### Requirement 1: Define stories once as typed data

**User Story:** As a Content Author, I want to write a story as plain typed data in one
place per app, so that adding or changing a story never touches a player.

#### Acceptance Criteria

1. THE domain package SHALL export `defineStories()`, the `Story`, `Slide`, `StoryCta` and `IllustrationRef` types, and the pure functions `isStoryDue()` and `pickStory()` from `packages/academorix/domain/src/core/walkthroughs/`, with no product literal (role, module, surface or locale value) in the package. Types are inferred from the app's definition.
2. EACH Story SHALL declare `id` (stable, dot-separated, used as the analytics `story_id`), `surface`, `version` (positive integer), `module` (a module key, or `null` for always-on surfaces), `audience` (role keys or personas; empty means everyone who can open the Surface), and 1–5 `slides`.
3. EACH Slide SHALL declare a `title` and a `body` as i18n message keys, an `illustration` Illustration Ref, and an optional `cta`.
4. `defineStories()` SHALL fail at definition time (app start and unit test) on a duplicate id, an empty or over-long slide list, a version below 1, a CTA route that is not a known route of that app, or two Stories with the same Surface and the same audience.
5. THE console Story Catalogue SHALL live in `apps/academorix/console/src/components/walkthroughs/` and THE mobile Story Catalogue in `4ac8364c97:apps/mobile/walkthroughs/`. Neither SHALL import the other or any shared React component.
6. WHEN a Story's content changes in a way the owner wants re-shown, THE Content Author SHALL bump `version`. A change of copy only (typo, translation) SHALL NOT bump it.
7. THE i18n check SHALL fail when any title, body or CTA key of any Story is missing from `en`, `ar` or `ru`.

### Requirement 2: Show only stories that fit the viewer

**User Story:** As a coach, I want to see stories about what I can actually use, so that I'm
never toured through a section I can't open.

#### Acceptance Criteria

1. THE Story Player SHALL show a Story only when the Story's module is in `MemberConfig.modules.enabled` and enabled in this build (`pathEnabled` / `moduleOn`). A Story whose module is off SHALL be neither auto-played nor replayable.
2. IN the console, THE Story SHALL be Due only when `canOpenConsolePath(holds, surfaceHref)` is true for the viewer, using the server-granted permissions. No permission is recomputed on the client.
3. WHEN more than one Story matches a Surface, `pickStory()` SHALL choose the Variant whose audience names one of the viewer's roles or persona over the generic Story. Among role Variants it SHALL follow a fixed role order declared by the app (owner → admin → branch_manager → finance → medical → front_desk → coach).
4. A CTA SHALL be rendered only when its target route is enabled and openable by the viewer, or, for an action CTA, when the app's action registry reports it available. Otherwise the final slide ends with "Done".
5. THE Story text SHALL use sport-agnostic wording through `terminology()` placeholders (`{team}`, `{session}`, `{athlete}`), never a sport-specific word.

### Requirement 3: Play stories in the console

**User Story:** As an owner opening a section for the first time, I want a short guided
carousel, so that I know what the section is for and what to do first.

#### Acceptance Criteria

1. WHEN a Viewer first lands on any page of a console section whose Story is Due, THE console SHALL open the Story Dialog after the page's first content has rendered (no skeleton visible), at most once per page load.
2. THE Story Dialog SHALL be a HeroUI `Modal` with the illustration, title, body, a segmented progress indicator ("2 of 4"), Previous, Next, "Skip tour" and, on the last slide, the CTA (if any) plus "Learn more". It renders full screen below 640 px.
3. THE Story Dialog SHALL follow the WAI-ARIA APG carousel pattern of the sign-in carousel: `aria-roledescription="carousel"` on the region and `"slide"` with "n of m" on each slide, keyboard Left/Right to move (mirrored in RTL), Escape to close, focus moved to the slide heading on change, and a live region that announces the new slide title only when the person moves it.
4. THE Story Dialog SHALL NOT auto-advance by default (decision O3). If O3 is decided "auto", it SHALL use `STORY_INTERVAL_MS` (5 s), pause on hover, focus and the pause button, and stop under reduced motion, as `shouldAutoAdvance` does today.
5. THE Story Dialog SHALL NOT open while another modal, drawer, the onboarding run (spec 045), the command center or a Focus-mode canvas (Coach Studio) is open. It SHALL wait until they close, within the same page visit.
6. THE console SHALL reuse the sign-in carousel's pure logic and APG structure by extracting it into `components/platform/story-carousel.tsx`, used by both the auth `Carousel` and the Story Dialog. The auth carousel keeps its 7 s interval and `auth_slide_viewed`.

### Requirement 4: Replay from every page title and hand off to help

**User Story:** As a staff member, I want an info button next to every page title, so that I
can replay the tour and reach the help articles for the page.

#### Acceptance Criteria

1. THE `PageTitle` component SHALL render an icon-only info button immediately after the title on every console page. Its accessible name is "About {page title}" and it shows a tooltip.
2. WHEN pressed on a page whose section has a Story the Viewer may see, THE info button SHALL open that Story Dialog from slide 1, regardless of Seen Records and Autoplay.
3. WHEN the Story is finished or closed from the info button, and the person pressed "Learn more", THE console SHALL open the page help panel for the current route (`useHelpForRoute`).
4. WHEN the page's section has no Story available to the Viewer, THE info button SHALL open the page help panel directly.
5. THE help panel's open state SHALL move into a `HelpPanelProvider` with `useHelpPanel().open(view?)`, so the top-bar `HelpButton`, the info button and the Story Dialog all open the same panel. Opening it still records `help_opened`.

### Requirement 5: Play stories on mobile

**User Story:** As a parent opening a tab for the first time, I want a quick full-screen story
I can tap through, so that I know what the tab does without reading a manual.

#### Acceptance Criteria

1. WHEN a Viewer focuses a persona tab for the first time and its Story is Due, THE app SHALL present the Story Screen (`app/story/[id].tsx`, `presentation: "fullScreenModal"`) after the tab's first data has rendered.
2. THE Story Screen SHALL show one progress bar per slide at the top, the illustration, title, body, a close (×) control labelled "Skip tour", and on the last slide the CTA (if any) as the primary button plus "Done".
3. THE Story Screen SHALL auto-advance every `STORY_INTERVAL_MS` (5 s, shared from the domain package), filling the current bar as time passes.
4. A press-and-hold anywhere on the slide SHALL pause the timer and the bar, and releasing SHALL resume. While paused, the title and body stay fully visible.
5. A tap on the trailing third SHALL go next, a tap on the leading third SHALL go back, a horizontal swipe SHALL go next or back, and a downward swipe SHALL close. "Trailing" and "leading" and the swipe directions SHALL mirror in RTL.
6. WHEN VoiceOver or TalkBack is running, THE Story Screen SHALL NOT auto-advance. Each slide SHALL be one accessibility element ("Slide 2 of 4. {title}. {body}") with `accessibilityRole="adjustable"`, where increment and decrement move next and back, and Skip and the CTA are separate, labelled buttons.
7. WHEN Reduce Motion is on, THE Story Screen SHALL replace slide transitions with an instant change and show the bars as steps, not animated fills. Auto-advance still follows 5.3 and 5.4.
8. THE last slide's CTA SHALL navigate to its real route (closing the Story first) or run its registered action. It fires a success haptic.
9. THE app SHALL present at most one auto-played Story per foreground session and never within 2 minutes of the previous one (decision O4). A Story not shown stays Due.
10. THE Story Screen SHALL NOT be presented over the onboarding run, the force-update gate, the sign-in flow, another sheet or modal, or the Push Primer.

### Requirement 6: Remember what was seen, per person

**User Story:** As a member who uses both the console and two phones, I want a tour I've seen
to stay seen everywhere, so that I'm not shown it again on each device.

#### Acceptance Criteria

1. WHEN a Story is completed (last slide reached, or CTA or Done pressed) or skipped (Skip, ×, Escape, swipe down, backdrop), THE client SHALL record a Seen Record `{ version, outcome, at }` under the Story id in the Tours Key at user scope.
2. THE Tours Key SHALL be a `json` setting at user scope, global per person (not `perTenantUser`), with `surfaces: ["console", "mobile"]`, `sensitivity: "public"`, and the `customPage` control, so the generic settings page never renders it.
3. THE client SHALL write the Tours Key with `PUT /settings/values` and `expectedVersion`. ON a version conflict it SHALL re-read, merge (the highest `version` per Story wins, `completed` beats `skipped` at equal version), and retry once.
4. THE client SHALL write each Seen Record to a local store keyed by the user id first, and sync it when the network returns. ON read it SHALL merge the local and server records the same way as 6.3.
5. IF the Tours Key cannot be read (offline, server error), THEN THE client SHALL use the local records alone, and SHALL NOT auto-play a Story the local store marks as seen.
6. WHEN the person signs out, THE app and the console SHALL clear the local Tours store for that user, together with the other per-user stores (spec 050 Requirement 12).
7. A Story whose `version` is greater than the Seen Record's version SHALL be Due again.
8. THE seen state SHALL be stored per person, not per device. No per-device "seen" flag remains in the shipped code.

### Requirement 7: Use the existing settings service, not a new one

**User Story:** As the platform owner, I want seen state stored where person preferences already
live, so that we don't run another service for a list of ids.

#### Acceptance Criteria

1. THE Tours Key and the Autoplay key SHALL be declared in `services/platform/identity/accounts/src/modules/identity/functions/settings.function.ts`, beside `appearance.locale`, and regenerated with `pnpm --filter @academorix/backend settings:gen`. No new Encore service, table or migration is added.
2. THE `@academorix/api/react` package SHALL expose `useTours()` (merged Seen Records plus Autoplay), `useMarkStorySeen()` (merge, write and retry, with idempotency) and `useResetTours()` (clear all or one Story). Screens use only these.
3. THE Tours Key value SHALL hold only Story ids, versions, outcomes and timestamps. No free text, no personal data, no tenant or record ids.

### Requirement 8: Replay tours from Settings

**User Story:** As a member, I want to replay or switch off tours from Settings, so that I'm in
control of them.

#### Acceptance Criteria

1. THE console Preferences dialog (spec 051 D4) SHALL have a "Tours" group with a "Show tours when I open a section" switch (Autoplay) and a "Replay all tours" button that resets the Tours Key after a confirmation.
2. THE mobile Settings screen (`app/settings.tsx`) SHALL have a "Tours" section with the Autoplay switch, a "Replay tours" row that lists the persona's available tab Stories (tapping one plays it), and "Reset all tours".
3. WHEN Autoplay is off, THE app and the console SHALL auto-play no Story. The info button (Requirement 4) and the Settings list still play them.
4. WHEN "Replay all tours" or "Reset all tours" is confirmed, every Story SHALL be Due again on its next Surface visit.

### Requirement 9: Prime before the notification permission prompt

**User Story:** As a parent, I want to know why the app wants to notify me before my phone
asks, so that I say yes for the right reasons, or know how to turn it on later.

#### Acceptance Criteria

1. THE app SHALL call `push.requestPermission()` only from the Push Primer's "Turn on" action. A unit test SHALL fail when any other module calls it.
2. THE Push Primer SHALL be one component (`components/notifications/push-primer.tsx`) used by the onboarding notifications step, the `/notifications/push` sheet and the post-story trigger. It explains three persona-specific reasons (coach: session changes and register reminders; family: schedule changes, pickup and payments; athlete: schedule changes and team news) and offers "Turn on" and "Not now".
3. WHEN the Viewer completes their persona's first tab Story (coach Today, family Home, athlete Home) AND the permission is `undetermined` AND the primer was not dismissed in the last 14 days AND no push device is registered, THE app SHALL present the Push Primer as a form sheet once.
4. WHEN the permission is `denied`, THE Push Primer SHALL replace "Turn on" with "Open Settings" (`Linking.openSettings()`) and say that the phone's settings control it. It SHALL never call the system prompt again on iOS.
5. WHEN "Not now" is pressed, THE app SHALL record the dismissal (`dismissPrimer()`) and not show the primer again for 14 days from any trigger except the explicit Settings → Notifications row.
6. WHEN the permission becomes `granted`, THE app SHALL register the push device (`useRegisterPushDevice`) with an idempotency key and fire a success haptic, as today.

### Requirement 10: Measure stories without personal data

**User Story:** As the Product Owner, I want to know which stories are completed, skipped or
acted on, so that I can rewrite the ones that don't help.

#### Acceptance Criteria

1. THE analytics catalogue SHALL add `story_shown`, `story_slide_viewed`, `story_completed`, `story_skipped`, `story_cta_tapped`, `tours_reset`, `tours_autoplay_changed`, `push_primer_shown` and `push_primer_answered`, with the properties in design.md § Analytics. Every property is an enum, number, boolean or catalogue label.
2. THE events SHALL carry no personal data: no person, athlete or tenant id, no names, no free text, and no slide copy. `story_id` and `cta_id` are the coded ids.
3. EACH event SHALL be sent through `useTrack()` and only after analytics consent, like every other event.
4. `story_shown` SHALL record the trigger (`first_visit`, `info_button`, `settings`) so that replays are not counted as first-run reach.

### Requirement 11: Be accessible, localised and themed

**User Story:** As a member using Arabic, a screen reader, large text or dark mode, I want the
stories to work as well for me as for anyone.

#### Acceptance Criteria

1. BOTH Story Players SHALL meet WCAG 2.2 AA: contrast ≥ 4.5:1 for body text and ≥ 3:1 for the progress bars and controls against their background, in light and dark mode.
2. Every control SHALL have an accessible name, and touch targets SHALL be at least 44 × 44 pt (mobile) and 24 × 24 CSS px (console, WCAG 2.5.8).
3. Colour SHALL never be the only signal. The current bar is filled and the position is also given as text ("2 of 4") to assistive technology.
4. Moving content SHALL be pausable (WCAG 2.2.2): hold to pause on mobile, a pause control if the console auto-advances (O3), and no auto-advance under a screen reader.
5. IN Arabic, THE players SHALL lay out right to left, mirror the controls, the gestures and the illustration composition, and use the Arabic heading font without letter-spacing (spec 050 Requirement 3).
6. THE players SHALL follow dynamic type (mobile) and browser zoom to 200 % (console) without clipping. The body scrolls inside the slide when it does not fit, which pauses auto-advance.
7. Illustrations SHALL be decorative (`aria-hidden`, `inert` on the web; `importantForAccessibility="no-hide-descendants"` and `accessibilityElementsHidden` on native). The slide's text carries the meaning.
8. All Story copy SHALL be in `packages/figentra/i18n/assets/lang/{en,ar,ru}.json`, and the `ar` and `ru` strings SHALL be translated and reviewed before the Story is enabled in production.

### Requirement 12: Stay fast

**User Story:** As a member on a slow phone, I want the first open of a tab to stay quick, so
that tours never make the app feel heavy.

#### Acceptance Criteria

1. Illustrations SHALL load lazily per Story: `React.lazy` chunks per Story in the console, and per-Story `require` maps resolved only when the Story opens on mobile. The next slide's illustration is prefetched.
2. THE console's initial route bundle SHALL grow by no more than 3 kB gzip (catalogue data plus the info button). The Story Dialog and illustrations load on demand. The `bundle-size` CI job enforces this.
3. THE Story Player SHALL open within 300 ms of being triggered on a mid-range device (iPhone 12 / Pixel 6 class), and slide changes SHALL keep 60 fps on the UI thread (Reanimated worklets for the bars).
4. Evaluating which Story is Due SHALL be synchronous over in-memory data (catalogue, Seen Records, MemberConfig) with no extra network request on navigation.
5. Raster illustrations, if any, SHALL be WebP, at most 60 kB each, with light and dark variants. Vector or component illustrations are preferred.

### Requirement 13: Ship the initial story set

**User Story:** As the owner, I want every main section and tab covered at launch, so that no
new member hits an unexplained area.

#### Acceptance Criteria

1. THE console Story Catalogue SHALL contain one Story for each of the 18 nav sections listed in `stories.md`, plus the role Variants listed there.
2. THE mobile Story Catalogue SHALL contain one Story for each visible persona tab listed in `stories.md`.
3. EACH Story SHALL have 3–4 slides. The last slide SHALL name one real first action and, where the viewer can do it, offer it as the CTA.
4. THE copy SHALL be drafted in English from the real features, reviewed by the owner, then translated to `ar` and `ru` (TASKLIST 5.6: G → Y).
5. Illustrations SHALL be drawn from our own screens rendered with sample props. Never a stock photo, never real data, never a personal name other than the seeded demo names.
6. THE stories SHALL ship behind the `walkthroughs` flag in `FLAG_CATALOGUE` (`packages/academorix/api/src/core/flags.ts`), on in development and off in staging and production until decision O8's condition is met.
