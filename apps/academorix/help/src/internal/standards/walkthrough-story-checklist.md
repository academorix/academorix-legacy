# Walkthrough story checklist (spec 053)

Copy this list into every PR that adds or changes a story, a player or the seen state. Tick
each item or write why it doesn't apply. Console PRs also include
`apps/academorix/help/src/internal/standards/console-pr-checklist.md`.

**Content (per story)**

- [ ] The story is defined in the app's catalogue (`apps/academorix/console/src/components/walkthroughs/stories.ts` or `apps/academorix/mobile/src/components/walkthroughs/stories.ts`). No copy, role or module literal is in `packages/*`.
- [ ] The id is stable and dot-separated. The `surface`, `module` (or `null`) and `audience` match `apps/academorix/help/src/internal/specs/053-walkthrough-stories/stories.md`.
- [ ] It has 3–4 slides. Titles are ≤ 40 characters and bodies ≤ 140, in the second person, with sport words only through `terminology()` placeholders.
- [ ] The last slide names one real first action. The CTA is a known route or a registered action with `available(viewer)`.
- [ ] `version` is bumped only when the owner wants the story re-shown. A copy fix doesn't bump it.
- [ ] Every key exists in `packages/figentra/i18n/assets/lang/{en,ar,ru}.json`, and `ar` and `ru` are reviewed before the flag is on in production.
- [ ] The illustration is our own (a UI snippet with sample props, or a render of the seeded demo screens). No stock photo, no real data, no personal name other than the seeded demo names. It is lazy-loaded and has light and dark variants.

**Gating**

- [ ] The story is hidden when its module is off, whether by plan or by flag (`MemberConfig.modules.enabled` ∩ build flags).
- [ ] Console: it is Due only when `canOpenConsolePath` allows the surface. No client-side permission logic.
- [ ] It never stacks over onboarding, the update gate, sign-in, another modal or sheet, or the push primer.
- [ ] Autoplay off ⇒ nothing plays by itself, while the info button and Settings → Tours still play it.

**Player (console)**

- [ ] It uses `platform/story-dialog.tsx` (the dialog holds the carousel). No new carousel.
- [ ] APG roles: `carousel` / `slide`, "n of m", focus on the heading, Escape closes, Left/Right mirrored in RTL.
- [ ] It is full screen below 640 px, works at 200 % zoom, and passes axe in light, dark and `ar`.
- [ ] The info button sits in `PageTitle` (not hand-placed). Without a story it opens the help panel.

**Player (mobile)**

- [ ] It uses `app/story/[id].tsx`. HeroUI Native, Uniwind tokens, `font-heading` (the Arabic face in `ar`, no tracking).
- [ ] Bars over 5 s; hold pauses; tap thirds and swipes are mirrored in RTL; swipe down closes; Skip is 44 × 44 pt.
- [ ] VoiceOver and TalkBack: no auto-advance, `adjustable` slide, labelled Skip and CTA, the illustration hidden.
- [ ] Reduce Motion: instant changes and stepped bars. Dynamic type at XXL doesn't clip.
- [ ] testIDs `story.root`, `story.next`, `story.skip`, `story.cta`, `story.done` and `story.progress.<n>` are present.

**Seen state**

- [ ] Writes go through `useMarkStorySeen` (idempotency key, `expectedVersion`, merge and retry). There are no direct settings calls from a screen.
- [ ] The local store is keyed by user id and cleared on sign-out.
- [ ] The value holds only story ids, versions, outcomes and timestamps.

**Push primer**

- [ ] `push.requestPermission()` is called only from `components/notifications/push-primer.tsx` (`lib/push.test.ts` is green).
- [ ] A `denied` permission shows "Open Settings" and never shows the system prompt again.

**Analytics**

- [ ] Only catalogued events (`story_*`, `tours_*`, `push_primer_*`) with enum, number, boolean or label properties. No ids of people, athletes or tenants, and no copy.
- [ ] They are sent through `useTrack()` after consent. `trigger` tells first-run reach apart from replays.

**Done**

- [ ] `pnpm verify` is green. Unit and property tests are green. `apps/academorix/journeys/src/__tests__/console/walkthroughs.spec.ts` and the Maestro `story-*` journeys are green where they are touched.
- [ ] Screenshots in light, dark, `ar` and phone or 375 px are in the PR.
- [ ] `accessibility-reviewer` PASS for player changes.
