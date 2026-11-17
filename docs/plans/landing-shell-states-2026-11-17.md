# Landing shell: first-paint blink and shell states (F5, 17 Nov 2026)

Scope: `components/land/shell/**`, the enter runtime (`kit/enter-client.ts`), the mount timing in `kit/motion-client.tsx`
(outside the named files: it sets `data-motion-ready` and `data-in`). No behaviour of sign-in, money, consent or permissions touched.

## 1. The blink on first paint (backlog item N5)

**Cause.** The server render and a visit without script show the settled page, and that is what is painted first. After hydration
`MotionRuntime` set `<html data-motion-ready>`, which switches on every hidden start state (`:root[data-motion-ready] ... :not([data-in])`),
so the hero line, buttons and cards that were already on screen were hidden; the IntersectionObserver then set `data-in` and the entrance
played. The eye saw visible, hidden, visible. The enter runtime (cards, frames, numbers) did the same one beat (80 ms) after hydration.

**Fix** (commit `bf11b2b5b`). When the runtime starts, an element that is already inside the first window is marked entered (`data-in`
before `data-motion-ready` is set; `data-ld-in` in the enter runtime) and its finite CSS animations are finished in the same task
(`finishEntrances`, `Animation.finish()`), so no frame is ever drawn from the start state. Infinite loops (live frames) are left alone.
Below the fold nothing changes: hidden start state, one play on arrival. A server-side hidden state (a `scripting: enabled` media rule)
was rejected: it would hide the hero until JavaScript loads (LCP) and needs a failsafe for a failed hydration. No inline script is used
(AGENTS.md rule 15). Rules kept: no script shows the settled page, reduced motion shows the settled state (the runtime never starts),
an entrance plays once per page load, only opacity, translate, scale and stroke offset move, no layout shift.

**Hero wipe restored** (commit `cca272428`, supersedes the first version of this fix). The first version settled everything in the first
window, which dropped the hero's brand entrances. A page's hero (`section#hero`) now plays its wipe, headline lines, button and card rows
and fan as CSS animations from the first paint (`motion.css`, block "First window"): the same keyframes, delays and `backwards` fill as the
`[data-in]` rules, so when the script later marks the hero `data-in` the running animation carries on (nothing restarts). Reduced motion
shows the settled state (the block is inside `no-preference`), no script plays and ends settled. Still settled instead of played in a
hero: the marker sweep on a `.ld-hl` word, the scoreboard roll, rises, the runner line and codes (they need script-set markup); the
add-on heroes' own sequences keyed on `[data-in]` in `addons-*.css`; and the first-window enter-runtime parts (frame rows, count-ups,
card entrances).

Two facts for the reader of this rule: (1) a tall element settles as a whole when even one pixel of it is in the first view, its
below-fold parts do not animate later; (2) a first-window entrance now plays zero times by script on a direct load (the hero plays by CSS
only), and it still plays on client (SPA) navigation, where the page is inserted and marked before its first paint.

Sentence for AGENTS.md "The enter runtime", replacing "an entrance plays **once per page load**": "An entrance plays at most once per page
load: what is in the first window when the runtime starts was painted settled and is marked entered without playing (a hero plays its own
entrance from first paint in CSS, `motion.css` section 'First window'); only what comes into view later plays, once."

**Measurement** (dev server, port 4081, Chromium; a per-frame requestAnimationFrame sampler records opacity, transform, translate, scale
and clip-path of 14 to 26 above-the-fold elements from navigation to 3 s after `data-motion-ready`; a screenshot every 20 to 50 ms
compared with the final frame).

| Route and width | Before | After |
| --- | --- | --- |
| `/` 1440 | 9 elements settled, moved, settled again; 1 opacity blink (hero image); screenshot diff to final: 2.8 at first paint, 23.2 right after ready | 0 entrance replays; diff after ready 0 |
| `/` 390 | 9 replays | 0 entrance replays |
| `/product/schedule` 1440 | 4 replays (headline line, 2 buttons, a line child) | 0 entrance replays; diff after ready 3.0 and falling (the cookie bar sliding in) |
| `/product/schedule` 390 | 4 replays; diff 14.9 right after ready | 0 entrance replays |
| `/pricing` 1440, 390 | 2 and 1 cards painted visible, then hidden by the enter runtime | 0 (all marked entered at once) |

What still changes after ready by design: the static `clip-path` that the `land` line gets under `data-motion-ready` (a larger box, nothing
visible), and the hero's live loop (`ld-mo-live-*`, one element, tab visible), which starts when the loop starts, not on first paint.
The cookie bar sliding in is its own component.

CLS 0.0000 at 1440 and 390 on `/`, `/pricing`, `/product/schedule` over a full slow scroll. Reduced motion: no start state, no marks,
0 replays. No script (curl): the headline, text and buttons are in the HTML, `data-motion-ready` is not set server-side.
`scripts/enter-format.test.mjs` 10/10, `shadow-clip-lists.test.mjs` 5/5, `shadow-sweep.mjs` (`/`, `/pricing`, 1440 and 390) 0 findings;
`check-states`, `check-words`, `check-rtl`, `check-cursors`, oxlint on `kit/` and `shell/` clean apart from the three existing
`product-bar-client.tsx` React Compiler warnings (browser needed, excluded X20).

Doc line for AGENTS.md "The enter runtime" (owed to the F3 agent, which alone edits that file): "What is inside the first window when the
runtime starts is marked entered at once and its entrance animations are finished before the next paint (`finishEntrances`), so nothing
painted settled is hidden and replayed; only what is below the fold gets the hidden start state."

## 2. Shell states audit (ui.md: rest, hover, pressed, focus visible, selected or current, disabled, open and closed, Escape, focus return)

Checked by reading the source and in a browser (keyboard and pointer) at 1440 and 390.

| Part | Hover | Pressed | Focus visible | Current page | Open, Escape, focus return | Result |
| --- | --- | --- | --- | --- | --- | --- |
| Header wordmark | opacity | opacity | ring | n/a | n/a | ok |
| Header menus (`.ld-menu`) | tint (hover devices) | tint step | ring | `aria-current="page"` or `.on`, stronger than hover | Esc on trigger or in panel closes, focus on the trigger; Tab walks into the panel; arrows move | ok |
| Mega panel links | tint | tint step | ring | `aria-current` set on open | closes with the panel | ok |
| Header sign in link | tint | missing | ring | n/a | n/a | fixed `51444133a` |
| Header action (Cta) | kit | kit | kit | n/a | n/a | ok |
| Language menu (desktop) | tint | missing on trigger and rows | ring | current row has tint, check, `aria-current` | Esc closes, focus on the trigger; outside press closes; Tab out left it open | fixed `4e6270670` |
| Phone menu (dialog) | tint | tint step | ring | rows `aria-current`, accordion opens on the current group | native dialog: Esc closes, focus returns to the burger (verified) | ok |
| Product bar | tint (hover devices) | tint step | ring | `aria-current` page or location, tint kept while hovered | Esc closes, focus on the name or More (verified); sheet at 390 returns focus to the name | ok |
| Footer links | tint | `:active` | ring | `aria-current="page"`, own page only | n/a | ok |
| Theme switch | tint | tint step | ring | selected keeps tint and check state, `role="radio"` | n/a | ok |
| Announcement bar | link and close tint | close scales and tints | ring | n/a | closing dropped focus to the document | fixed `a8479f585` (focus to the header's first link) |
| Plain shell | menus are not drawn; footer and language menu follow the rows above | | | | | ok |

Disabled: nothing in the shell is ever disabled (no disabled control to style); a "Coming" topic is a chip, not a disabled link.
Spacing grep for T09 and the help link name (T10) belong to the F5 spacing step and are not part of this change set.

Not verified: touch devices (hover-less pressed feedback was read from the CSS, not tried on a device); the Arabic and Russian shells
were not driven by keyboard (RTL arrows are in the code: `onTriggerKey` flips them).
