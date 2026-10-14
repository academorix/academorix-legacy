# Implementation Plan

## Overview

This plan builds walkthrough stories in six waves. The model and the seen state come first.
The two players and the push primer follow. Copy, translation and the quality gates come
last.

**Ordering.**

- **Wave 0** is everything with no dependency: the owner's decisions, the content model
  types, the settings keys, the analytics events, the feature flag, the i18n check, two
  extractions (carousel core, help panel provider) and the permission call-site test.
- **Wave 1** builds the pure selection logic and the app catalogue scaffolds.
- **Wave 2** builds the hooks and both players.
- **Wave 3** wires the triggers, the info button and the Settings rows, and has the owner
  review the copy.
- **Wave 4** adds the push trigger after a story, the end-to-end tests, translation and the
  accessibility pass.
- **Wave 5** measures performance and turns the flag on.

**Owners.** These follow the TASKLIST convention.

- **C (Claude):** design-bearing code. The agent is named on each task: `console-builder`,
  `mobile-builder`, `service-builder` or `test-engineer`.
- **G (GLM):** mechanical work that follows a pattern (catalogue entries, i18n keys, events),
  reviewed by Claude.
- **Y (Human / owner):** decisions, copy review, translation sign-off, and device checks
  with VoiceOver or TalkBack.

**Rules for every task.**

- Do not implement past the task.
- Hooks come from `@academorix/api/react` only.
- Every string goes in `packages/figentra/i18n/locales/{en,ar,ru}.json`.
- Stage explicit paths.
- `pnpm verify` stays green.
- Console PRs include `docs/specs/051-console-canonical-ux-ia/checklist.md`. Every PR in this
  spec includes `docs/specs/053-walkthrough-stories/checklist.md`.
- No secret, token or personal value goes in a fixture, a story or an analytics property.

**Counts.**

- 39 leaf tasks: C 29 (two of them, 9.1 and 9.3, include a human device pass), G 6, Y 4.
- 3 checkpoints and 6 waves (0–5).
- All 77 acceptance criteria in requirements.md (Requirements 1–13) are referenced by at
  least one `_Requirements:_` trailer.

## Tasks

- [ ] 1. Content model, selection and catalogues of record
  - [ ] 1.1 Create `packages/academorix/domain/src/walkthroughs/{model,define,index}.ts`: the `Story`, `Slide`, `StoryCta`, `IllustrationRef`, `SeenRecord`, `ToursValue` and `Viewer` types, plus `defineStories(defs, { roleOrder, routes })`, generic over Surface, Role, Module, Key and Route, throwing `StoryCatalogueError` on every rule in Requirement 1.4. Re-export it from `packages/academorix/domain/src/index.ts`. It contains no product literal.
    - Owner: C (`console-builder`), reviewed by `package-steward` · Files: `packages/academorix/domain/src/walkthroughs/*`, `packages/academorix/domain/src/index.ts`
    - Acceptance: a catalogue with a duplicate id, 0 or 6 slides, version 0, an unknown CTA route or two stories with the same surface and audience throws with the story id in the message. A valid one returns a frozen catalogue indexed by surface. `grep -E '"(owner|coach|football|en|ar)"' packages/academorix/domain/src/walkthroughs` finds nothing.
    - Verify: `pnpm --filter @academorix/domain test -- walkthroughs/define`
      _Requirements: 1.1, 1.2, 1.3, 1.4, 1.6_
  - [ ] 1.2 Add `select.ts` with `STORY_INTERVAL_MS = 5_000`, `pickStory`, `isStoryDue` and `isStoryAvailable`, plus fast-check properties P1, P2, P3, P5, P6 and P7 in `select.test.ts`.
    - Owner: C (`test-engineer` writes the properties first) · Files: `packages/academorix/domain/src/walkthroughs/select.ts`, `select.test.ts`
    - Acceptance: all six properties pass at 1 000 runs. A role Variant beats the generic story, and ties follow `roleOrder`.
    - Verify: `pnpm --filter @academorix/domain test -- walkthroughs/select`
      _Requirements: 2.1, 2.2, 2.3, 6.7, 8.3_
  - [ ] 1.3 Add `mergeSeen` (the highest version wins, `completed` beats `skipped` at equal version, the later `at` breaks ties) and property P4: commutative, associative, idempotent and monotone.
    - Owner: C · Files: `packages/academorix/domain/src/walkthroughs/select.ts`, `select.test.ts`
    - Acceptance: P4 passes at 1 000 runs. Merging any permutation of three device copies gives the same result.
      _Requirements: 6.3, 6.4, 6.8_
  - [ ] 1.4 Extend the `packages/figentra/i18n` key check so every `story.*`, `tours.*` and `push.primer.*` key exists in `en`, `ar` and `ru` (P8). Add the `tours.*` UI strings: info label, Skip tour, Learn more, Done, n of m, Replay tours, Reset all tours, Autoplay label, confirm copy.
    - Owner: G · Files: `packages/figentra/i18n/scripts/*`, `packages/figentra/i18n/locales/{en,ar,ru}.json`
    - Acceptance: deleting one `ar` key makes `pnpm --filter @academorix/i18n check` fail and name the key.
      _Requirements: 1.7, 11.8_
  - [ ] 1.5 Add the nine events from design.md § Analytics and `help_opened.category: "story"` to `packages/figentra/analytics/src/core/events.ts`.
    - Owner: G · Files: `packages/figentra/analytics/src/core/events.ts`, its catalogue test
    - Acceptance: the catalogue test passes (PII key pattern, property types). A property named `slide_text` would fail it, which proves the guard covers the new events.
      _Requirements: 10.1, 10.2, 10.4_
  - [ ] 1.6 Add the `walkthroughs` capability flag to `FLAG_CATALOGUE` (`packages/academorix/api/src/flags.ts`): on in `development`, off in `staging` and `production`, overridable per tenant for pilots.
    - Owner: G · Files: `packages/academorix/api/src/flags.ts`, `flags.test.ts`
    - Acceptance: `useFlag("walkthroughs")` is `true` locally and `false` against the staging defaults.
      _Requirements: 13.6_
  - [ ] 1.7 The owner decides O1–O8 (design.md § Owner Decisions) and records each answer in that table.
    - Owner: Y · Files: `docs/specs/053-walkthrough-stories/design.md`
    - Acceptance: every row has a decision and a date. O1 and O3 are decided before 3.2 and 4.3 start.
      _Requirements: 3.4, 5.9, 13.6_

- [ ] 2. Seen state
  - [ ] 2.1 Declare `tours.autoplay` (boolean) and `tours.seen` (json, `customPage: "tours"`, `validateToursValue`) in `services/platform/identity/settings.ts`, run `pnpm --filter @academorix/backend settings:gen`, and add the label keys. Add tests in `services/platform/settings/settings.test.ts`: a user-scope write and read, a stale `expectedVersion` conflict, and validator rejections (bad shape, more than 200 entries, a 65-character id, version 0).
    - Owner: C (`service-builder`) · Files: `services/platform/identity/settings.ts`, `packages/academorix/api/src/generated/settings.ts`, `services/platform/settings/settings.test.ts`, `packages/figentra/i18n/locales/*.json`
    - Acceptance: `settings:gen:check` is clean. `encore test settings/settings.test.ts` is green. No migration or service is added.
    - Verify: `encore test ./settings/...`
      _Requirements: 6.2, 7.1, 7.3_
  - [ ] 2.2 Add `packages/academorix/api/src/react/tours.ts`:
    - `useTours()`: the merged Seen Records plus Autoplay, read through the existing user-settings query, with no new request on navigation.
    - `useMarkStorySeen()`: write the local record first, then `PUT` with `expectedVersion` and an idempotency key. On a conflict, re-read, `mergeSeen` and retry once.
    - `useResetTours()`: all stories, or one id.

    Export them from `@academorix/api/react`.
    - Owner: C · Files: `packages/academorix/api/src/react/tours.ts`, `packages/academorix/api/src/react/index.ts`, `tours.test.ts`
    - Acceptance: with a mocked transport, a 409 then 200 sequence ends with the merged value. Two concurrent marks from two clients both survive. Navigation issues zero requests.
      _Requirements: 6.1, 6.3, 7.2, 12.4_
  - [ ] 2.3 Add local per-user stores: `apps/mobile/lib/tours-store.ts` (SecureStore, key `academorix.tours.<usr_…>`) and the console's `localStorage` key `academorix.console.tours.<usr_…>`. Each holds a `dirty` flag and syncs on foreground or focus with backoff (1 s, 5 s, 30 s). Wire both in through an adapter that `useTours` accepts.
    - Owner: C (`mobile-builder` + `console-builder`) · Files: `apps/mobile/lib/tours-store.ts`, `apps/console/src/walkthroughs/tours-store.ts`, `packages/academorix/api/src/react/tours.ts`
    - Acceptance: offline, a skipped story is not auto-played again, and it reaches the server after reconnecting. When the server read fails, the local records alone decide.
      _Requirements: 6.4, 6.5_
  - [ ] 2.4 Clear the local tours store on sign-out: mobile `lib/session.tsx`, before `queryClient.clear()`, next to the other per-user keys from spec 050 task 14.x; console `console-session.tsx`. Add property P11 as a unit test.
    - Owner: C · Files: `apps/mobile/lib/session.tsx`, `apps/console/src/lib/console-session.tsx`, tests
    - Acceptance: sign out as A, sign in as B on the same device, and B's Due set ignores A's records.
      _Requirements: 6.6, 6.8_

- [ ] 3. Checkpoint: the model, selection and merge properties are green; the settings keys round-trip through `encore test`; the analytics catalogue and i18n parity checks cover the new keys; O1–O8 are decided.

- [ ] 4. Console player
  - [ ] 4.1 Extract `components/platform/story-carousel.tsx` (`useCarousel`, `CarouselLiveRegion`, `shouldAutoAdvance`) from `components/auth/carousel.tsx`, and render the auth carousel through it unchanged (7 s, `auth_slide_viewed`).
    - Owner: C (`console-builder`) · Files: `apps/console/src/components/platform/story-carousel.tsx`, `components/auth/carousel.tsx`, `components/platform/index.ts`
    - Acceptance: the existing auth carousel tests and e2e pass with no edits. Left and Right are mirrored under `dir=rtl`.
      _Requirements: 3.6_
  - [ ] 4.2 Build `components/platform/story-dialog.tsx`: a HeroUI `Modal` (`lg`, and `full` below 640 px), progress segments, Previous, Next, Skip tour, CTA, Learn more and Done. It uses the APG roles and labels and moves focus to the slide heading. Auto-advance is off unless O3 says otherwise (`intervalMs` prop). Illustrations come through `React.lazy` per story, with the next one prefetched. Every close path records `skipped` and the last slide records `completed`, both through `useMarkStorySeen`.
    - Owner: C (`console-builder`) · Files: `apps/console/src/components/platform/story-dialog.tsx`, `apps/console/src/walkthroughs/illustrations/index.ts`
    - Acceptance: an axe scan is clean in light, dark and `ar`. Keyboard alone completes a story. 200 % zoom doesn't clip. An illustration that fails to load leaves a text-only slide.
      _Requirements: 3.2, 3.3, 3.4, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 12.1_
  - [ ] 4.3 Send `story_shown`, `story_slide_viewed`, `story_completed`, `story_skipped` and `story_cta_tapped` from the dialog through `useTrack()`, after consent only.
    - Owner: C · Files: `story-dialog.tsx`
    - Acceptance: the debug adapter shows the events with only catalogue properties. Nothing is sent before consent.
      _Requirements: 10.1, 10.3, 10.4_
  - [ ] 4.4 Add `apps/console/src/walkthroughs/use-section-story.ts`, mounted in `shell.tsx`. It resolves the section Surface from `currentNavItem` and `groupOf`, builds the Viewer (`canOpenConsolePath`, `MemberConfig.modules.enabled` ∩ `pathEnabled`, Autoplay, `walkthroughs` flag) and holds the guard (any open `aria-modal`, the command center, the onboarding run, a Focus canvas). It opens once `PageShell` fires its new `onReady`. Add the `onReady` callback to `PageShell`.
    - Owner: C (`console-builder`) · Files: `apps/console/src/walkthroughs/use-section-story.ts`, `components/dashboard/shell.tsx`, `components/dashboard/layout/page-shell.tsx`
    - Acceptance: first visit to `/finance` as owner opens the Finance story once, and a reload doesn't. A coach visiting `/schedule` gets `console.schedule.coach`. With `invoices` off, `/finance` shows Coming soon and no story. With a drawer open, the story waits.
      _Requirements: 2.1, 2.2, 2.3, 3.1, 3.5_
  - [ ] 4.5 Lift the help panel's open and view state into `HelpPanelProvider` and `useHelpPanel()` in `components/help/help-panel.tsx`. `HelpButton` becomes a consumer, and `help_opened` is unchanged.
    - Owner: C (`console-builder`) · Files: `apps/console/src/components/help/help-panel.tsx`, `components/dashboard/shell.tsx`
    - Acceptance: the existing help e2e passes. Calling `useHelpPanel().open()` from any component opens the same panel.
      _Requirements: 4.5_
  - [ ] 4.6 Add `components/platform/story-info-button.tsx` and render it from `PageTitle` (`storyButton` prop, default `true`). With a story, it opens the dialog from slide 1 (`trigger: "info_button"`, ignoring seen state and Autoplay). Without one, it opens the help panel. "Learn more" opens the help panel after the dialog closes.
    - Owner: C (`console-builder`) · Files: `components/platform/page-title.tsx`, `components/platform/story-info-button.tsx`, `story-dialog.tsx`
    - Acceptance: every console route shows the button next to its title, with the accessible name "About {title}". Settings → Billing (no story of its own) opens help. Overview replays the overview story.
      _Requirements: 4.1, 4.2, 4.3, 4.4_
  - [ ] 4.7 Add a "Tours" group to the Preferences dialog: an Autoplay switch and "Replay all tours" (with `ConfirmDialog`, then `useResetTours`, then `notify.success`). Send `tours_reset` and `tours_autoplay_changed`.
    - Owner: C (`console-builder`) · Files: `components/platform/preferences-dialog.tsx`, `preferences-model.ts`
    - Acceptance: with Autoplay off, no story opens anywhere and the info button still plays. After a reset, the next section visit plays its story again.
      _Requirements: 8.1, 8.3, 8.4, 10.1_
  - [ ] 4.8 Scaffold `apps/console/src/walkthroughs/{stories,actions}.ts`: the 24 story entries from `stories.md` with ids, surfaces, modules, audiences, versions and illustration ids (copy keys stubbed), plus the action registry (`openCommandCenter`, `openCreate:<navId>`, `openPreferences`, each with `available(viewer)`). Add `stories.test.ts`: every href is in `NAV_ITEMS`, every module key exists in `MODULE_FLAGS`, and every illustration id resolves.
    - Owner: C (`console-builder`) · Files: `apps/console/src/walkthroughs/*`
    - Acceptance: `defineStories` accepts the catalogue. The test fails when a nav href is renamed.
      _Requirements: 1.5, 2.4, 13.1_
  - [ ] 4.9* Add an e2e spec, `tests/e2e/console/walkthroughs.spec.ts`. It covers: the first visit opens once; Skip records; the record survives a reload and a second browser context for the same user; the info button replays; Learn more opens help; a module that is off shows no story; a coach never gets the Finance story; RTL keyboard mirroring.
    - Owner: C (`test-engineer`) · Files: `tests/e2e/console/walkthroughs.spec.ts`
    - Acceptance: green against `encore run` plus the seed, in `en` and `ar`.
      _Requirements: 3.1, 3.3, 4.2, 4.3, 6.8, 2.1, 2.2_

- [ ] 5. Mobile player
  - [ ] 5.1 Build `app/story/[id].tsx` (`fullScreenModal`) with `components/story/{progress-bars,story-slide}.tsx`:
    - Reanimated bars over `STORY_INTERVAL_MS`;
    - hold to pause;
    - tap thirds and horizontal swipe, mirrored in RTL;
    - swipe down to close;
    - Skip (×) and, on the last slide, the CTA and Done;
    - haptics;
    - instant changes under Reduce Motion;
    - pause while the app is in the background or the body is scrolled;
    - testIDs `story.*`.

    Every close path records `skipped` and the last slide records `completed`.
    - Owner: C (`mobile-builder`) · Files: `apps/mobile/app/story/[id].tsx`, `apps/mobile/components/story/*`, `apps/mobile/app/_layout.tsx`
    - Acceptance: on an iPhone 17 simulator in `en` and `ar`, the bars fill in 5 s, hold freezes them, a trailing-third tap advances (the left third in `ar`), and a swipe down closes and records `skipped`. A deep link to a story whose module is off returns before rendering.
      _Requirements: 5.2, 5.3, 5.4, 5.5, 5.7, 5.8, 11.5, 11.6_
  - [ ] 5.2 Add screen-reader mode: no auto-advance while VoiceOver or TalkBack is on, an `adjustable` slide with increment and decrement, title announcements on a manual change, and a hidden illustration. Send the `story_*` events through `useTrack()`.
    - Owner: C (`mobile-builder`) · Files: `apps/mobile/components/story/story-slide.tsx`, `app/story/[id].tsx`
    - Acceptance: with VoiceOver on, swiping up and down moves between slides, Skip and the CTA are reachable, and nothing advances by itself. The debug adapter shows the events with only catalogue properties.
      _Requirements: 5.6, 11.2, 11.3, 11.4, 11.7, 10.1, 10.3_
  - [ ] 5.3 Add `apps/mobile/walkthroughs/use-tab-story.ts` and `lib/story-gate.ts`, and call `useTabStory(surface, { ready })` from each persona tab screen. The gate blocks during onboarding, the update gate, sign-in and any modal or sheet on top, and allows one auto story per foreground session, at least 2 minutes apart (O4). It respects Autoplay and the `walkthroughs` flag.
    - Owner: C (`mobile-builder`) · Files: `apps/mobile/walkthroughs/use-tab-story.ts`, `apps/mobile/lib/story-gate.ts`, `apps/mobile/app/{coach,family,athlete}/(*)/*.tsx`
    - Acceptance: a first open of family Home plays its story after the content renders. Opening Schedule 30 s later doesn't, and does after 2 minutes. During the onboarding run nothing plays. With Payments hidden (`invoices` off), its story is never Due.
      _Requirements: 2.1, 5.1, 5.9, 5.10_
  - [ ] 5.4 Add `apps/mobile/walkthroughs/illustrations.ts`, a lazy map from id to a `require`d component or `expo-image` source, resolved only when a story opens, with the next slide prefetched. Raster assets are WebP at most 60 kB each, with light and dark variants.
    - Owner: C (`mobile-builder`) · Files: `apps/mobile/walkthroughs/illustrations.ts`, `apps/mobile/assets/stories/*`
    - Acceptance: the cold-start JS bundle doesn't include the illustration modules (checked with `expo export --dump-sourcemap`). A size check script fails on an asset over 60 kB.
      _Requirements: 12.1, 12.5_
  - [ ] 5.5 Scaffold `apps/mobile/walkthroughs/{stories,actions}.ts`: the 14 tab stories from `stories.md` (copy keys stubbed) and the action registry (`openNextRegister`, `openFirstTeam`, `openFirstChildProgress`, `openMyCard`, `openGoalForm`, each with `available(viewer)`). Add `stories.test.ts`: every href is a route in `apps/mobile/app`, every module key exists, and every illustration id resolves.
    - Owner: C (`mobile-builder`) · Files: `apps/mobile/walkthroughs/*`
    - Acceptance: `defineStories` accepts the catalogue, and the test fails on a renamed route.
      _Requirements: 1.5, 2.4, 13.2_
  - [ ] 5.6 Add a "Tours" section to `app/settings.tsx` (Autoplay switch, Replay tours, Reset all tours) and a new `app/settings/tours.tsx` that lists the persona's available stories (`isStoryAvailable`) and plays one with `trigger: "settings"`. Send `tours_reset` and `tours_autoplay_changed`.
    - Owner: C (`mobile-builder`) · Files: `apps/mobile/app/settings.tsx`, `apps/mobile/app/settings/tours.tsx`
    - Acceptance: the list shows only the stories whose modules are on. Reset makes every tab story Due again. Autoplay off stops auto-play while the list still plays.
      _Requirements: 8.2, 8.3, 8.4, 10.1_
  - [ ] 5.7* Add Maestro journeys `apps/mobile/.maestro/journeys/story-family.yaml` and `story-coach.yaml`:
    - sign in;
    - first Home → story → hold → swipe → CTA lands on the route;
    - sign out;
    - sign in on a cleared app (second device) → no story;
    - Settings → Replay tours plays it.
    - Owner: C (`test-engineer`) · Files: `apps/mobile/.maestro/journeys/story-*.yaml`
    - Acceptance: green on iPhone 17 Pro and iPad Pro 13" simulators against the seeded backend, with `-e DEMO_PASSWORD` only.
      _Requirements: 5.1, 5.5, 5.8, 6.8, 8.2_

- [ ] 6. Push primer
  - [ ] 6.1 Extract `components/notifications/push-primer.tsx` from `app/notifications/push.tsx` and the onboarding `turnOn()`. It has persona-keyed reasons, `undetermined` → Turn on / Not now, `denied` → Open Settings (`Linking.openSettings()`) / Not now, and registers the device on `granted` with an idempotency key and a haptic. Both existing call sites render it.
    - Owner: C (`mobile-builder`) · Files: `apps/mobile/components/notifications/push-primer.tsx`, `app/notifications/push.tsx`, `app/onboarding.tsx`
    - Acceptance: on iOS, after a denial, the primer shows Open Settings and never calls the system prompt again. "Not now" suppresses every trigger for 14 days except Settings → Notifications.
      _Requirements: 9.2, 9.4, 9.5, 9.6_
  - [ ] 6.2 After `completed` on `mobile:coach:today`, `mobile:family:home` or `mobile:athlete:home`, present `/notifications/push?trigger=story` once, when the permission is `undetermined`, it was not dismissed recently and `pushDevices === 0`. Send `push_primer_shown` and `push_primer_answered` from the primer for every trigger.
    - Owner: C (`mobile-builder`) · Files: `apps/mobile/app/story/[id].tsx`, `components/notifications/push-primer.tsx`
    - Acceptance: a fresh install shows the family Home story, then the primer. Skipping the story doesn't show the primer. With a device already registered, it doesn't show.
      _Requirements: 9.3, 10.1, 10.2_
  - [ ] 6.3 Add `apps/mobile/lib/push.test.ts`, which scans `apps/mobile/{app,components,lib}` and fails if `requestPermission(` from `lib/push` appears outside `push-primer.tsx` (P9).
    - Owner: G · Files: `apps/mobile/lib/push.test.ts`
    - Acceptance: it lands in wave 0 with today's two call sites (`app/notifications/push.tsx`, `app/onboarding.tsx`) in an allow-list. 6.1 empties the allow-list. A new call site anywhere fails CI.
      _Requirements: 9.1_

- [ ] 7. Checkpoint: both players are feature-complete behind the `walkthroughs` flag in development. Stories auto-play, replay and stay seen across a second browser or device. The primer follows the first story. The e2e specs 4.9 and 5.7 are written.

- [ ] 8. Story content
  - [ ] 8.1 Write the English copy for the 24 console stories from `stories.md` into `en.json` (`story.<id>.s<n>.{title,body}`, `story.<id>.cta.<ctaId>`), using `terminology()` placeholders. Put the same English strings in `ar.json` and `ru.json` as placeholders, marked `"__todo"` in the i18n check's allow-list.
    - Owner: G · Files: `packages/figentra/i18n/locales/{en,ar,ru}.json`, `apps/console/src/walkthroughs/stories.ts`
    - Acceptance: no title is over 40 characters and no body over 140 (a script check). No sport word appears outside a placeholder.
      _Requirements: 2.5, 13.1, 13.3_
  - [ ] 8.2 Do the same for the 14 mobile stories.
    - Owner: G · Files: `packages/figentra/i18n/locales/{en,ar,ru}.json`, `apps/mobile/walkthroughs/stories.ts`
    - Acceptance: as 8.1.
      _Requirements: 2.5, 13.2, 13.3_
  - [ ] 8.3 The owner reviews the English copy on device and in the browser (the dev flag is on), and edits `stories.md` and `en.json` together.
    - Owner: Y · Files: `docs/specs/053-walkthrough-stories/stories.md`, `packages/figentra/i18n/locales/en.json`
    - Acceptance: every story is marked "approved" in `stories.md`.
      _Requirements: 13.4_
  - [ ] 8.4 Translate to Arabic and Russian, have native speakers review them, and remove the `__todo` allow-list. Check the Arabic text in the players: no letter-spacing, the Arabic heading face, RTL composition.
    - Owner: Y (translators), with C applying the changes · Files: `packages/figentra/i18n/locales/{ar,ru}.json`
    - Acceptance: the i18n check passes with an empty allow-list. Screenshots of 3 stories per player in `ar` and `ru` are attached to the PR.
      _Requirements: 11.5, 11.8, 13.4_
  - [ ] 8.5 Build the illustrations. For the console, write one lazy UI-snippet module per story (`walkthroughs/illustrations/<id>.tsx`) from real platform components with sample props, `aria-hidden` and `inert`, following the auth `slides.tsx` approach. For mobile, write HeroUI Native compositions or WebP renders of the seeded demo screens (no real data). Both mirror in RTL and follow dark mode.
    - Owner: C (`console-builder`, `mobile-builder`) · Files: `apps/console/src/walkthroughs/illustrations/*`, `apps/mobile/walkthroughs/illustrations.ts`, `apps/mobile/assets/stories/*`
    - Acceptance: every illustration id in both catalogues resolves. The illustrations contain no stock imagery and no personal names other than the seeded demo names.
      _Requirements: 11.7, 13.5_

- [ ] 9. Quality gates
  - [ ] 9.1 Run an accessibility review of both players: axe on the console dialog (light, dark, `ar`, 200 % zoom); a VoiceOver pass on iPhone and a TalkBack pass on Android; XXL dynamic type; the contrast of the bars and controls (≥ 3:1) and the body (≥ 4.5:1); 44 pt and 24 px targets.
    - Owner: C (`accessibility-reviewer`) + Y (device passes) · Files: findings in the PR, plus fixes in the player files
    - Acceptance: PASS from `accessibility-reviewer`. The spec 050 Device Checklist gains a "Stories" group, and it is ticked.
      _Requirements: 11.1, 11.2, 11.3, 11.4, 11.6, 11.7, 5.6_
  - [ ] 9.2 Take screenshots: 3 stories per player × light and dark × `en`, `ar` and `ru` × phone and tablet (mobile) or desktop and 375 px (console), added as spec 050 baselines for the mobile journeys.
    - Owner: C (`test-engineer`) · Files: `apps/mobile/.maestro/baselines/story-*`, `tests/e2e/console/__screenshots__/walkthroughs-*`
    - Acceptance: the baselines are reviewed and committed, with no clipping at XXL or at 200 %.
      _Requirements: 11.5, 11.6_
  - [ ] 9.3 Check performance. The console `bundle-size` budget allows at most +3 kB gzip on the initial route; the dialog and illustrations are separate chunks. On an iPhone 12 class device, the time from trigger to the first painted slide is at most 300 ms, measured over 10 runs, and the bars hold 60 fps (Perf Monitor).
    - Owner: C (`test-engineer`) + Y (device) · Files: CI `bundle-size` budget, measurements in the PR
    - Acceptance: the budget is green and the device numbers are recorded.
      _Requirements: 12.2, 12.3, 12.4_
  - [ ] 9.4 Enable the `walkthroughs` flag: in staging first (owner smoke test per persona), then in production once O8's condition holds.
    - Owner: Y · Files: `packages/academorix/api/src/flags.ts`, or the config override (operator)
    - Acceptance: in production, a new academy's owner sees the Overview story on first sign-in, and analytics shows `story_shown` with `trigger=first_visit`.
      _Requirements: 13.6, 10.4_

- [ ] 10. Checkpoint: accessibility PASS, translations signed off, budgets green, flag on in production, and the TASKLIST rows 5.1–5.6 and 5.9 ticked.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.4", "1.5", "1.6", "1.7", "2.1", "4.1", "4.5", "6.3"] },
    { "id": 1, "tasks": ["1.2", "1.3", "4.8", "5.4", "5.5", "6.1"] },
    { "id": 2, "tasks": ["2.2", "2.3", "4.2", "5.1", "8.1", "8.2"] },
    { "id": 3, "tasks": ["2.4", "4.3", "4.4", "4.6", "4.7", "5.2", "5.3", "5.6", "8.3", "8.5"] },
    { "id": 4, "tasks": ["4.9", "5.7", "6.2", "8.4", "9.1", "9.2"] },
    { "id": 5, "tasks": ["9.3", "9.4"] }
  ]
}
```

These dependencies set the waves:

- 1.2 and 1.3 need the types (1.1).
- 4.8 and 5.5 need `defineStories` (1.1) and the flag (1.6).
- 2.2 needs the keys (2.1) and `mergeSeen` (1.3).
- 2.3 needs the hook's adapter (2.2, same wave, one owner) and goes in sequence after it.
- 4.2 needs the carousel core (4.1) and the catalogue (4.8).
- 5.1 needs the catalogue (5.5) and the illustration map (5.4).
- 8.1 and 8.2 need the catalogue ids (4.8, 5.5).
- 4.4, 4.6, 5.3 and 5.6 need the players (4.2, 5.1) and the hooks (2.2).
- 4.6 needs the help provider (4.5).
- 2.4 needs the stores (2.3).
- 8.5 needs the catalogues and the players.
- 8.3 needs the copy in the running app (8.1, 8.2, and 4.4 or 5.3).
- 6.2 needs the primer (6.1) and the Story Screen (5.1, 5.3).
- 6.3 lands in wave 0 with an allow-list, which 6.1 empties.
- 4.9 and 5.7 need the triggers.
- 8.4 needs the approved English (8.3).
- 9.1 and 9.2 need the content and the illustrations.
- 9.4 needs everything, plus O8.

## Notes

### Execution Log

| Task | Criteria | Command | Exit | Evidence |
| --- | --- | --- | --- | --- |
| — | — | — | — | spec authored 2026-10-10; no code |
