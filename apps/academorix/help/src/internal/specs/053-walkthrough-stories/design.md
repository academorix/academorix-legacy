# Design Document

## Overview

Spec 053 has five parts:

1. **Content model.** `packages/academorix/domain/src/core/walkthroughs/` holds the types, `defineStories()`
   and the pure functions `isStoryDue` and `pickStory`. It contains no product value. Each
   app defines its own Story Catalogue.
2. **Console player.** A Story Dialog (HeroUI `Modal`) built on a carousel core extracted
   from the sign-in carousel. It opens on the first visit to a section, from an info button
   in the one `PageTitle` row, and from Preferences. "Learn more" hands off to the page help
   panel.
3. **Mobile player.** A full-screen story route with progress bars, auto-advance, hold to
   pause, tap and swipe navigation and Skip. It is triggered on the first focus of each
   persona tab and from Settings → Tours.
4. **Seen state.** Two user-scope settings keys in `services/platform/identity/accounts/src/modules/identity/functions/settings.function.ts`
   (`tours.seen` json, `tours.autoplay` boolean). They are read and written through the
   existing Settings Service, with a local per-user store as the offline fallback. No new
   service.
5. **Push priming and analytics.** One Push Primer component, offered once after the first
   tab story. Nine catalogued analytics events with no personal data.

## Applicable Standards

| Standard | Applies to |
| --- | --- |
| `AGENTS.md` rules 1, 2, 5, 6, 7, 10 | hooks only; `terminology()`; persona is presentation (`canOpenConsolePath`, `MemberConfig`); tokens + light/dark; native feel (fullScreenModal, haptics); tenant from session |
| `module-boundary.md` "packages hold factories, apps hold definitions" | `defineStories()` in `@academorix/domain`, catalogues in `apps/*` |
| `module-boundary.md` "no shared React components across web and native" | two players, one data model |
| Spec 051 D3, D4, D12, §98 checklist | no new console package; user keys in identity settings; `PageTitle` is the one title row; reuse first |
| Spec 044 Requirement 3 | the sign-in carousel's APG behaviour (reused) |
| Spec 050 Requirements 3, 5, 12 | RTL and Arabic type, testIDs and VoiceOver, sign-out clears per-user stores |
| WCAG 2.2 AA: 1.4.3, 1.4.11, 1.4.10, 2.1.1, 2.2.1, 2.2.2, 2.4.3, 2.5.8, 4.1.2 | both players |
| Apple HIG "Onboarding" + "Requesting permission"; Android 13 `POST_NOTIFICATIONS` | push primer |
| `AGENTS.md` PII table, analytics row; `PII_KEY_PATTERN` | events |

## Glossary

Terms are defined in requirements.md § Glossary.

## Architecture

```mermaid
flowchart LR
  subgraph packages/academorix/domain
    M[walkthroughs/model.ts\nStory · Slide · StoryCta · IllustrationRef]
    F[walkthroughs/define.ts\ndefineStories]
    S[walkthroughs/select.ts\nisStoryDue · pickStory · mergeSeen\nSTORY_INTERVAL_MS]
  end
  subgraph apps/academorix/console
    CC[walkthroughs/stories.ts\nconsole catalogue] --> F
    CI[components/platform/story-illustration.tsx\nlazy UI snippets]
    CT[platform/page-title.tsx\nStoryInfoButton]
    CD[platform/story-dialog.tsx]
    CK[platform/story-carousel.tsx\nextracted APG core]
    CR[walkthroughs/use-section-story.ts\nfirst-visit trigger]
    HP[help/help-panel.tsx\nHelpPanelProvider]
    CK --> CD
    CK --> AUTH[auth/carousel.tsx]
    CT --> CD
    CR --> CD
    CD -- Learn more --> HP
  end
  subgraph apps/academorix/mobile
    MC[walkthroughs/stories.ts\nmobile catalogue] --> F
    MI[walkthroughs/story-art.ts\nbrand set drawing per slide]
    MS[app/story/[id].tsx\nStory Screen]
    MT[walkthroughs/use-tab-story.ts\nuseFocusEffect trigger]
    PP[components/notifications/push-primer.tsx]
    MT --> MS
    MS -- first tab story done --> PP
  end
  subgraph packages/academorix/api
    H[react/tours.ts\nuseTours · useMarkStorySeen · useResetTours]
  end
  subgraph services
    ID[identity/settings.ts\ntours.seen · tours.autoplay]
    SET[settings\nGET /settings/effective/:key\nPUT /settings/values]
  end
  CR --> S
  MT --> S
  CD --> H
  MS --> H
  H --> SET
  ID -. definitions .-> SET
  CD --> AN[analytics catalogue\nstory_* · tours_* · push_primer_*]
  MS --> AN
```

### Where each thing lives

```text
packages/academorix/domain/src/core/walkthroughs/
  model.ts         Story, Slide, StoryCta, IllustrationRef, SeenRecord, ToursValue, Viewer
  define.ts        defineStories<Surface, Role, Module, Key, Route>(defs, { roleOrder, routes })
  select.ts        isStoryDue, pickStory, mergeSeen, STORY_INTERVAL_MS (5_000)
  select.test.ts   properties P1–P6 (fast-check)
  index.ts         re-exported from packages/academorix/domain/src/index.ts
apps/academorix/console/src/components/walkthroughs/
  stories.ts       the console catalogue (18 sections + variants)
  actions.ts       registered CTA actions (open a create drawer, open the command center…)
  use-section-story.ts   first-visit trigger + "is anything else open" guard
apps/academorix/console/src/components/platform/
  story-carousel.tsx     APG core extracted from auth/carousel.tsx (index, timer, live region, RTL)
  story-dialog.tsx       Modal + progress + controls + CTA + Learn more
  story-illustration.tsx the slide's UI snippet (lazy chunk, sample counts only)
  story-info-button.tsx  rendered by page-title.tsx
apps/academorix/console/src/components/help/help-panel.tsx   HelpPanelProvider + useHelpPanel()
4ac8364c97:apps/mobile/walkthroughs/
  stories.ts       the mobile catalogue (per persona tab)
  story-art.ts     brand set drawing per slide: Illustration Ref → BrandIllustrationName
  actions.ts       registered CTA actions
  use-tab-story.ts trigger used by each tab's _layout.tsx
apps/academorix/mobile/src/app/story/[id].tsx                     Story Screen (fullScreenModal)
apps/academorix/mobile/src/components/story/{progress-bars,story-slide}.tsx
apps/academorix/mobile/src/components/notifications/push-primer.tsx   the one primer
apps/academorix/mobile/src/functions/tours-store.function.ts                     local Seen Records per user (SecureStore)
packages/academorix/api/src/core/react/tours.ts                    hooks
services/platform/identity/accounts/src/modules/identity/functions/settings.function.ts                      tours.seen, tours.autoplay
packages/figentra/analytics/src/core/events.ts              new events
packages/figentra/i18n/assets/lang/{en,ar,ru}.json              story.*, tours.*, push.primer.*
```

`@academorix/domain` is chosen over a new `packages/walkthroughs` because it already holds
coded journeys (`onboarding.ts`), so no build, lint or catalogue wiring is added (the spirit of
spec 051 D3). `package-steward` reviews the new module. Decision O2 records the alternative.

## Components

### Content model (`packages/academorix/domain/src/core/walkthroughs/model.ts`)

```ts
/** A string id the app resolves to a lazily loaded illustration — never a URL. */
export type IllustrationRef = string & { readonly __illustration: unique symbol };

export type StoryCta<Key extends string, Route extends string> =
  | { id: string; label: Key; kind: "route"; href: Route }
  | { id: string; label: Key; kind: "action"; action: string };

export interface Slide<Key extends string, Route extends string> {
  title: Key;
  body: Key;
  illustration: IllustrationRef;
  cta?: StoryCta<Key, Route>;
}

export interface Story<Surface extends string, Role extends string, Module extends string,
                       Key extends string, Route extends string> {
  /** Stable, dot-separated ("console.schedule.coach"); the analytics story_id. */
  id: string;
  surface: Surface;
  /** Bump to re-show to everyone who saw an older version. */
  version: number;
  /** Hidden (no autoplay, no replay) when the module is not enabled; null = always on. */
  module: Module | null;
  /** Empty = everyone who can open the surface. Roles or personas; presentation only. */
  audience: readonly Role[];
  /** A path the viewer must be able to open (console: canOpenConsolePath); defaults to the surface's href. */
  href?: Route;
  slides: readonly Slide<Key, Route>[];
}

export interface SeenRecord { version: number; outcome: "completed" | "skipped"; at: string }
export interface ToursValue { v: 1; seen: Record<string, SeenRecord> }

export interface Viewer<Role extends string, Module extends string> {
  roles: readonly Role[];          // console: the caller's role keys; mobile: [persona]
  modulesEnabled: ReadonlySet<Module>; // MemberConfig.modules.enabled ∩ build flags
  canOpen: (href: string) => boolean;  // console: canOpenConsolePath; mobile: route enabled
  autoplay: boolean;
}
```

`defineStories(defs, { roleOrder, routes, keys? })` returns a frozen catalogue with an index
by surface. It checks the rules in Requirement 1.4 and throws `StoryCatalogueError` with the
story id. The type parameters are inferred from the app's arguments. The console passes its
nav-derived `Surface` union, `CONSOLE_ROLE_KEYS`, `ModuleKey` and `AcademorixMessageKey`.

### Selection (`select.ts`)

```ts
export const STORY_INTERVAL_MS = 5_000;

/** Highest version wins; at equal version `completed` beats `skipped`; later `at` breaks ties. */
export function mergeSeen(a: ToursValue["seen"], b: ToursValue["seen"]): ToursValue["seen"];

/** The variant for this viewer, or null. A role-matched variant beats a generic one; ties follow roleOrder. */
export function pickStory(catalogue, surface, viewer): Story | null;

/** Autoplay decision for a first visit. */
export function isStoryDue(story, viewer, seen): boolean;
//   viewer.autoplay
//   && (story.module === null || viewer.modulesEnabled.has(story.module))
//   && viewer.canOpen(story.href ?? hrefOf(story.surface))
//   && (seen[story.id]?.version ?? 0) < story.version

/** Replay (info button, Settings): same as isStoryDue without the autoplay and seen checks. */
export function isStoryAvailable(story, viewer): boolean;
```

### Console: carousel core extraction

`auth/carousel.tsx` currently holds index state, the timer, hover and focus pause, the
reduced-motion rule, the live region, RTL mirroring and dot controls. Task 4.1 moves the
non-visual parts into `platform/story-carousel.tsx`:

- `useCarousel({ count, intervalMs | null, held })` returns `{ index, go, next, prev, paused,
  setPaused, bind }`. Here `bind` holds the hover and focus handlers and the key handler
  (Left/Right mirrored when `dir=rtl`).
- `CarouselLiveRegion`.
- `shouldAutoAdvance`, kept as is and re-exported for its existing tests.

`auth/carousel.tsx` keeps its look, `SLIDE_INTERVAL_MS = 7_000` and `auth_slide_viewed`, and
renders through the hook. Its existing tests must pass unchanged. That is the regression
check for the extraction.

### Console: Story Dialog

- A HeroUI v3 `Modal`, size `lg` (`full` below 640 px, spec 051 §85). The `Modal.Header`
  holds the progress segments and "Skip tour". The `Modal.Body` holds the illustration (16:9
  on the top, or the start side at ≥ 1024 px) and the title (`type-title`) and body. The
  `Modal.Footer` holds Previous, Next, and on the last slide "Learn more" plus the CTA as the
  primary button.
- Progress: one segment per slide (`role="presentation"`). The text "2 of 4" sits in the
  slide's `aria-roledescription` label.
- Auto-advance: **off** by default (O3). Inside a modal, focus is always within the dialog,
  so the APG "pause while focused" rule would stop rotation anyway. Manual navigation is
  the honest behaviour. `intervalMs` is a prop, so O3 can switch it on.
- Close paths: Skip, ×, Escape and the backdrop all record `skipped` at the current
  `slide_index`. Reaching the last slide and pressing Done, the CTA or "Learn more" records
  `completed`.
- CTA: `kind: "route"` → `navigate(href)` after close. `kind: "action"` → `actions.ts`
  registry (`openCreate(navItemId)`, `openCommandCenter`, `openPreferences`), each with an
  `available(viewer)` check.
- "Learn more" → `useHelpPanel().open("home")` after the dialog closes, so focus moves to
  the panel.

### Console: first-visit trigger (`use-section-story.ts`)

Mounted once in `shell.tsx`. On each pathname change:

1. `item = currentNavItem(pathname)` and `section = groupOf(item.id) ?? item.id`, giving the
   Surface `console:<section>`.
2. `story = pickStory(catalogue, surface, viewer)`. If `story` is set and
   `isStoryDue(story, viewer, seen)`, mark it pending.
3. The pending story opens when the guard is clear and the page has settled. The guard is
   clear when no `[role=dialog][aria-modal=true]` is open, the command center is closed, no
   onboarding run is open (`MemberConfig.onboarding.personal.status !== "in_progress"` with
   auto-open), and `PageShell` chrome is not `canvas` with Focus. The page has settled when
   `PageShell` reports `ready`: a new `onReady` from the first non-skeleton render. Then it
   opens through `requestIdleCallback` (fallback `setTimeout(0)`).
4. A visit opens at most one story. Navigating away cancels the pending story, which stays
   Due.

### Console: info button and help hand-off

`PageTitle` gains an optional `storyButton?: boolean` (default `true`). It renders
`<StoryInfoButton title={title} />` inside the title's flex row, after `meta`. The button is
HeroUI `Button isIconOnly size="sm" variant="ghost"` with the Gravity `CircleInfo` icon,
`aria-label={t("tours.info.label", { page: title })}`, and a `Tooltip`. It resolves the
section story like the trigger does (with `isStoryAvailable`). With a story it opens the
dialog with `trigger: "info_button"`. Without one it calls `useHelpPanel().open()`.

`HelpPanelProvider` lifts `HelpButton`'s `open` and `view` state into context. `HelpButton`
becomes a consumer, so its behaviour and `help_opened` stay the same, plus a new `category:
"story"` value when opened from the dialog.

### Console: Preferences → Tours

The Preferences dialog (`platform/preferences-dialog.tsx`) gets a "Tours" group:

- a HeroUI `Switch` bound to `tours.autoplay`;
- a "Replay all tours" button → `ConfirmDialog` → `useResetTours()` → `notify.success`.

### Mobile: Story Screen (`app/story/[id].tsx`)

- Registered in `app/_layout.tsx` as `presentation: "fullScreenModal"`, `animation: "fade"`
  (`"none"` under Reduce Motion), `gestureEnabled: false`. Swipe down is handled inside the
  screen, so the progress state can record `skipped`.
- Params: `id` and `trigger` (`first_visit` · `settings`). The screen reads the story from
  the catalogue and calls `isStoryAvailable`. If the story is not available, the screen calls `router.back()`
  before rendering anything, so a deep link to a disabled story never shows content.
- Layout: a safe-area top row with `ProgressBars` (one `View` per slide, the current one
  filled by a Reanimated shared value `progress` 0→1 over `STORY_INTERVAL_MS`) and the ×
  button (`accessibilityLabel="Skip tour"`, 44 × 44 pt). Below it the illustration (aspect
  4:5 on phones, max 480 pt wide on tablets, centred), the title (`font-heading`, Arabic face
  in `ar`, no tracking), the body (`font-body`, scrolls if it overflows), and the footer: CTA
  (HeroUI Native `Button` primary) plus "Done" on the last slide.
- Gestures (`react-native-gesture-handler` v2 `Gesture.Exclusive`):
  - `LongPress(minDuration 200)` → pause (`cancelAnimation`), and resume on end.
  - `Tap` → `x < width/3` = back, `x > 2·width/3` = next (swapped when
    `I18nManager.isRTL`); the middle third does nothing.
  - `Pan` → horizontal `|dx| > 60` = next or back (mirrored), vertical `dy > 80` = close.
- Timer: `withTiming(1, { duration: STORY_INTERVAL_MS })`. On finish, `runOnJS(next)`. It does
  not run while paused, while the screen-reader flag
  (`AccessibilityInfo.isScreenReaderEnabled` plus its change listener) is on, while the body
  is scrolled, or while the app is in the background (`AppState`).
- Accessibility: the slide container is `accessible`, with `accessibilityRole="adjustable"`,
  `accessibilityLabel="Slide {n} of {m}. {title}. {body}"`,
  `accessibilityActions=[increment, decrement]` and `onAccessibilityAction` → next or back.
  The illustration is hidden from AT. On a slide change, `AccessibilityInfo.announceForAccessibility(title)`
  runs only when the person moved it. testIDs: `story.root`, `story.next`, `story.skip`,
  `story.cta`, `story.done`, `story.progress.<n>` (spec 050 Requirement 5).
- Haptics: `selectionAsync` on manual next or back, and `notificationAsync(Success)` on CTA
  or Done.

### Mobile: tab trigger (`use-tab-story.ts`)

Each persona tab's `_layout.tsx` (or tab index screen) calls
`useTabStory("mobile:family:payments", { ready })`, where `ready` is the screen's first
non-loading render (`QueryState` settled). The hook:

1. Runs in `useFocusEffect`. It resolves `pickStory` and checks `isStoryDue` against
   `useTours()` and `useLoadedMemberConfig()`.
2. Checks the global presenter lock (`lib/story-gate.ts`). The lock blocks while the
   onboarding run is open, while the update gate or the sign-in stack is mounted, while any
   other modal or sheet route is on top (`useNavigationState`), and within 2 minutes of the
   last auto story, with at most one per foreground session (O4).
3. Calls `router.push({ pathname: "/story/[id]", params: { id, trigger: "first_visit" } })`.

### Mobile: Settings → Tours

The `app/settings.tsx` "Tours" section has three rows:

- an Autoplay switch (`tours.autoplay`);
- "Replay tours", which pushes `app/settings/tours.tsx`, a list of the persona's available
  stories, each row playing with `trigger: "settings"`;
- "Reset all tours", which asks for confirmation (`Alert`) and then calls `useResetTours()`.

### Push Primer (Requirement 9)

One component, `components/notifications/push-primer.tsx`, is extracted from
`app/notifications/push.tsx` (its `REASONS` list becomes persona-keyed) and from the onboarding
`turnOn()`. It has three states:

| Permission | Primary | Secondary | Body |
| --- | --- | --- | --- |
| `undetermined` | Turn on → `push.requestPermission()` | Not now → `dismissPrimer()` | three reasons for the persona |
| `denied` | Open Settings → `Linking.openSettings()` | Not now | "Notifications are off in your phone's settings." |
| `granted` / `unavailable` | — (not shown) | — | — |

Triggers: the onboarding notifications step (unchanged placement), the inbox card → the
`/notifications/push` sheet (unchanged), and the post-story trigger. When the Story Screen
records `completed` for the persona's first tab story (`mobile:coach:today`,
`mobile:family:home`, `mobile:athlete:home`), it closes. Then, if all of these hold, it pushes
`/notifications/push` with `trigger=story` once:

- `push.getPermission() === "undetermined"`;
- `!primerDismissedRecently()`;
- `pushDevices === 0`.

A unit test (`lib/push.test.ts`) greps the app source, and fails if `requestPermission(` is
called outside `push-primer.tsx` and `lib/push.ts`.

### Analytics

Added to `packages/figentra/analytics/src/core/events.ts`:

| Event | Properties |
| --- | --- |
| `story_shown` | `story_id: p.label()`, `surface: p.enum(["console","mobile"])`, `trigger: p.enum(["first_visit","info_button","settings"])`, `version: p.number()`, `slide_count: p.number()` |
| `story_slide_viewed` | `story_id`, `surface`, `slide_index: p.number()`, `advance: p.enum(["auto","tap","swipe","key","button","a11y"])` |
| `story_completed` | `story_id`, `surface`, `trigger`, `version`, `seconds: p.number()` (rounded to whole seconds) |
| `story_skipped` | `story_id`, `surface`, `trigger`, `slide_index`, `method: p.enum(["skip","close","escape","backdrop","swipe_down"])` |
| `story_cta_tapped` | `story_id`, `surface`, `cta_id: p.label()`, `cta_kind: p.enum(["route","action"])` |
| `tours_reset` | `surface`, `scope: p.enum(["all","one"])` |
| `tours_autoplay_changed` | `surface`, `enabled: p.boolean()` |
| `push_primer_shown` | `trigger: p.enum(["onboarding","inbox","story","settings"])`, `permission: p.enum(["undetermined","denied"])` |
| `push_primer_answered` | `trigger`, `choice: p.enum(["turn_on","not_now","open_settings"])`, `result: p.enum(["granted","denied","undetermined","unavailable"])` |

`help_opened.category` gains `"story"`. No property name matches `PII_KEY_PATTERN`. `cta_id`
and `story_id` are coded ids (`p.label()` is scrubbed). No role is sent. A role-specific
Variant has its own `story_id`, so role reach is visible without a person property.

## Data Model

There are no new tables, migrations or services. There are two settings definitions in
`services/platform/identity/accounts/src/modules/identity/functions/settings.function.ts`:

```ts
"tours.autoplay": {
  type: "boolean", default: true, scopes: ["user"], permission: {},
  sensitivity: "public",
  i18n: { label: "setting.tours.autoplay", description: "setting.tours.autoplay.description" },
  keywords: ["tour", "walkthrough", "onboarding", "intro"],
  page: "appearance", group: "tours", order: 1, surfaces: ["console", "mobile"],
},
"tours.seen": {
  type: "json", default: { v: 1, seen: {} }, scopes: ["user"], permission: {},
  sensitivity: "public",
  validate: validateToursValue,        // shape, ≤ 200 entries, id ≤ 64 chars, version ≥ 1
  i18n: { label: "setting.tours.seen" },
  page: "appearance", group: "tours", order: 2,
  ui: { customPage: "tours" },        // never rendered by the generic settings page
  surfaces: ["console", "mobile"],
},
```

Wire: read `GET /settings/effective/tours.seen?scope=user` (ETag; `If-None-Match` → 304).
Write `PUT /settings/values` with this body:

```json
{ "scope": "user", "key": "tours.seen", "value": { … }, "expectedVersion": <n> }
```

plus an `Idempotency-Key`. Reset uses `DELETE /settings/values?scope=user&key=tours.seen`.
The read is folded into the client's existing user-settings fetch, so navigation adds no
extra request (Requirement 12.4).

**Why settings and not `services/academorix/academy/onboarding`:**

- Seen state is a per-person preference that has to follow the person across devices. That
  is exactly what user scope is for (spec 051 D4 precedent).
- It needs no tenant isolation. User values are global per person, and the value holds only
  coded ids.
- The settings service already provides ETags, idempotency, optimistic concurrency and
  history.
- `services/academorix/academy/onboarding` stores journey runs per tenant. Adding a table there would need RLS
  and an isolation test for a value with no tenant meaning.

**The cost:** each write appends a history row and a `setting.changed` audit event. A
person writes about 25 records in a lifetime, so the volume is small. Decision O5 asks
whether to exempt these keys from audit instead.

**Local store** (`apps/academorix/mobile/src/functions/tours-store.function.ts`, console `localStorage
academorix.console.tours.<usr_…>`) holds a `ToursValue` and a `dirty` flag. On sign-out it is
cleared by the existing per-user clean-up lists: mobile `lib/session.tsx` sign-out and
console `console-session.tsx`.

## Correctness Properties

1. **Module gate.** For every story s and viewer v, if `s.module ∉ v.modulesEnabled` then
   `isStoryDue(s, v, *) = false` and `isStoryAvailable(s, v) = false`.
   _Validates: 2.1_
2. **Permission gate.** If `v.canOpen(s.href) = false` then s is neither Due nor available.
   _Validates: 2.2, 2.4_
3. **Variant choice.** `pickStory` returns a role-matched variant whenever one exists for the
   viewer's roles, the generic story otherwise, and is deterministic under `roleOrder`.
   _Validates: 2.3_
4. **Seen monotonicity.** `mergeSeen` is commutative, associative and idempotent. The merged
   version per id is the max of the inputs. At equal version `completed` dominates. So the
   order of device syncs never makes a story Due again.
   _Validates: 6.3, 6.4, 6.8_
5. **Version bump re-shows.** If `seen[s.id].version < s.version` and every other gate passes,
   s is Due. If `≥`, it is not.
   _Validates: 6.7_
6. **Autoplay off means silence.** `v.autoplay = false ⇒ ∀s: isStoryDue(s, v, *) = false`,
   while `isStoryAvailable` is unchanged.
   _Validates: 8.3_
7. **Catalogue validity.** `defineStories` rejects every catalogue that violates 1.4. Every
   accepted catalogue has unique ids and 1–5 slides per story.
   _Validates: 1.2, 1.4_
8. **Key parity.** For every story key k, k ∈ en ∩ ar ∩ ru.
   _Validates: 1.7, 11.8_
9. **One prompt path.** The only call sites of `push.requestPermission` are in
   `push-primer.tsx`.
   _Validates: 9.1_
10. **No PII in events.** Every new event's property names pass `PII_KEY_PATTERN` and every
    value type is enum, number, boolean or label.
    _Validates: 10.1, 10.2_
11. **Session isolation.** After sign-out(A) → sign-in(B), no local Seen Record of A is read
    and B's Due set is computed from B's records only.
    _Validates: 6.6_
12. **At most one auto story per visit.** In the console, one per page load. On mobile, one
    per foreground session and none within 2 minutes of the previous one.
    _Validates: 3.1, 5.9_

### Requirement coverage

| Requirement | Properties | Tasks |
| --- | --- | --- |
| 1 | 7, 8 | 1.1, 1.4, 4.8, 5.5 |
| 2 | 1, 2, 3 | 1.2, 4.4, 4.8, 4.9, 5.3, 5.5, 8.1, 8.2 |
| 3 | 12 | 1.7, 4.1, 4.2, 4.4, 4.9 |
| 4 | — | 4.5, 4.6, 4.9 |
| 5 | 12 | 1.7, 5.1, 5.2, 5.3, 5.7, 9.1 |
| 6 | 4, 5, 11 | 1.2, 1.3, 2.1, 2.2, 2.3, 2.4, 4.9, 5.7 |
| 7 | — | 2.1, 2.2 |
| 8 | 6 | 1.2, 4.7, 5.6, 5.7 |
| 9 | 9 | 6.1, 6.2, 6.3 |
| 10 | 10 | 1.5, 4.3, 4.7, 5.2, 5.6, 6.2, 9.4 |
| 11 | 8 | 1.4, 4.2, 5.1, 5.2, 8.4, 8.5, 9.1, 9.2 |
| 12 | — | 2.2, 4.2, 5.4, 9.3 |
| 13 | — | 1.6, 1.7, 4.8, 5.5, 8.1, 8.2, 8.3, 8.4, 8.5, 9.4 |

## Error Handling

- **Tours Key read fails** (offline, 5xx, `aborted`). The client uses local records
  (Requirement 6.5). No toast, because the read is silent.
- **Tours Key write fails.** The record stays `dirty` locally and retries on the next app
  foreground or console focus, with backoff (1 s, 5 s, 30 s, then stop until the next
  session). No toast.
- **Version conflict** (`failed_precondition` or `aborted` on `expectedVersion`). Re-read,
  `mergeSeen`, retry once. On a second conflict, keep it `dirty`.
- **Unknown story id** in a route param or a stale Settings list. The Story Screen closes. The
  console ignores it.
- **Illustration chunk fails to load.** The slide renders without the illustration (text
  only) and logs once to the error reporter with the story id.
- **Catalogue invalid.** `defineStories` throws at app start in development and in the unit
  test, so CI fails. Production never sees an invalid catalogue.
- **Permission API unavailable** (web, simulator without push). The primer is not shown
  (`unavailable`).

## Testing Strategy

| Level | What | Where |
| --- | --- | --- |
| Unit / property | `defineStories`, `pickStory`, `isStoryDue`, `isStoryAvailable`, `mergeSeen` (fast-check, P1–P7) | `packages/academorix/domain/src/core/walkthroughs/__tests__/select.test.ts` |
| Unit | catalogue validity per app (every CTA href is a known route, every module key exists, every illustration id resolves) | `apps/academorix/console/src/components/walkthroughs/__tests__/stories.test.ts`, `apps/academorix/mobile/src/components/walkthroughs/__tests__/stories.test.ts` |
| Unit | i18n parity for `story.*`, `tours.*`, `push.primer.*` (P8) | existing `packages/figentra/i18n` check |
| Unit | `requestPermission` call sites (P9) | `apps/academorix/mobile/src/functions/__tests__/push.test.ts` |
| Unit | analytics catalogue PII check (P10) | existing `packages/figentra/analytics` catalogue test |
| Unit | auth carousel unchanged after the extraction | existing `auth/carousel` tests |
| Service | `tours.seen` validator; user-scope write and read; conflict on a stale `expectedVersion` | `services/platform/settings/src/modules/settings/__tests__/settings.test.ts` (definitions are loaded there) |
| e2e console | first visit opens the dialog once; Skip records; reload doesn't re-open; info button replays; Learn more opens help; module off → no story; coach doesn't get Finance; RTL keyboard mirror | `apps/academorix/journeys/src/__tests__/console/walkthroughs.spec.ts` |
| e2e mobile | J-story: family first Home → story → hold → swipe → CTA; second sign-in on another device → not shown; Settings → Replay | `apps/academorix/mobile/__tests__/maestro/journeys/story-family.yaml`, `story-coach.yaml` |
| Accessibility | axe on the dialog (light, dark, `ar`); VoiceOver and TalkBack pass on the Story Screen; XXL type; contrast of bars | `accessibility-reviewer`; spec 050 Device Checklist group "Stories" |
| Performance | console `bundle-size` budget (+3 kB initial); mobile open time and fps on an iPhone 12 class device | CI `bundle-size`; Human device check |

## Owner Decisions

| # | Question | Options | Recommendation |
| --- | --- | --- | --- |
| O1 | The mobile tab list in TASKLIST 5.3 ("Home, Schedule, Athletes, Messages, Me") doesn't match the app | (a) cover the real persona tabs; (b) change the tabs first | **(a)**: coach Today · Roster · Plans · Me; family Home · Schedule · Progress · Payments · Family; athlete Home · Schedule · Progress · Goals · Me. Spec 054 (staff mode) adds its own tab stories. |
| O2 | Where the factory lives | (a) `@academorix/domain` module; (b) new `packages/walkthroughs` | **(a)**: no new package wiring, next to `onboarding.ts`. Move only if a third consumer appears. |
| O3 | Console dialog auto-advance | (a) manual only; (b) 5 s with pause | **(a)**: a modal always holds focus, so APG pausing would stop it anyway. Reading speed differs, and staff read at a desk. |
| O4 | Mobile frequency cap | (a) one auto story per foreground session and ≥ 2 min apart; (b) every first tab visit; (c) one per day | **(a)**: covers all tabs in the first sessions without stacking tours. |
| O5 | Audit rows for `tours.*` writes | (a) keep (about 25 per person, ever); (b) add a `audit: false` option to `defineSettings` for preference-noise keys | **(a)** for launch. Revisit if the audit view gets noisy. |
| O6 | One Story per section, or per page | (a) per nav section (18) plus role Variants; (b) per page (about 100) | **(a)**. The info button falls back to help articles on pages without their own story. Page stories can be added later as Variants with `href`. |
| O7 | Illustrations | (a) UI snippets from real components with sample props (console) and HeroUI Native compositions (mobile); (b) a designer draws flat illustrations; (c) captured screenshots of the seeded demo | **(a)** to ship, matching the sign-in carousel. (b) for the marketing site later. (c) risks real-looking data and goes stale. |
| O8 | When to enable in production | (a) after en+ar+ru review of all stories; (b) en first, ar/ru as they land | **(a)**: the app is used in Arabic from day one. Stories hide behind a `walkthroughs` flag in `FLAG_CATALOGUE` until then. |

## Open Questions

- Should a Variant for `head_coach` exist separately from `coach`? The draft treats them
  the same: `head_coach` matches the `coach` Variant through the app's role-alias list.
- Does the front-desk coach on mobile (a coach with `reception.checkin`) need a story for
  the front-desk entry? The draft defers this to spec 054.
