# Landing lint warnings left on 17 Nov 2026

- Count of `oxlint` warnings in `apps/web`: 109 at the start of the second landing branch, 78 after the mechanical pass (commit `e8503a77c`), 47 now (commit `d49202b0f`). No errors.
- All 47 are react-compiler or react-hygiene rules. Each was left on purpose: fixing it by a lint-driven edit would risk a stale closure, a render loop, or a change in when a scroll, observer or timer runs. Run `cd apps/web && ../../node_modules/.bin/oxlint -c ../../.oxlintrc.json .` to reproduce.
- Rows are grouped by rule. "Fix" is the safe change for whoever owns the file next; none of them has been applied, and each wants a check in the browser (header, product bar and journeys in particular) before it ships.

| Rule | Count |
| --- | --- |
| `react/set-state-in-effect` | 19 |
| `react/exhaustive-effect-dependencies` | 13 |
| `react/memo-dependencies` | 4 |
| `react/capitalized-calls` | 3 |
| `react/refs` | 3 |
| `react/style-prop-object` | 3 |
| `react/immutability` | 2 |

## react/set-state-in-effect (19)

Each of these reads something that only exists in the browser (the address, a media query, an observer, `Date.now`, a stored value) and writes it to state after mount. Deriving it during render would give a server and client mismatch.

| File:line | What the code does | Why it was left | Safe fix |
| --- | --- | --- | --- |
| `components/land/kit/form-states.tsx:110` | Countdown hook: resets `left` to 0 when `seconds` is null, then starts the timer. | Timer runtime; the state is keyed to `seconds` and `key` so a new wait restarts cleanly. | Keep the reset in the interval callback and derive `left` from a stored deadline with `useSyncExternalStore`. |
| `components/land/sections/company/contact-form.tsx:86` | Clears the rate-limit notice when the wait reaches 0. | Moving it risks the visitor's typed text being reset with the notice. | Compute `limited` as `limit !== null && left > 0` and clear `limit` in the countdown callback. |
| `components/land/sections/demo/booking-client.tsx:77` | Reads `?plan=` after mount, sets the plan and the page's `data-plan` attribute. | Reading the address during render would break the static page (server and client differ). | Pass the plan from the page's `searchParams` as a prop and keep only the attribute write in the effect. |
| `components/land/sections/flows/certificate-form.tsx:79` | Writes the spoken countdown text for the live region at set steps. | Announcing every second would be noisy; the effect gates it to every 30 s. | Hold the spoken text in the countdown callback that already ticks. |
| `components/land/sections/home/day-scene.tsx:57` | Marks step 0 as soon as the scene is seen. | Scene runtime: `seen` comes from an observer and `active` drives the rail timer. | Initialise `active` from `seen` inside the observer callback instead of an effect. |
| `components/land/sections/home/languages-client.tsx:183` | Resets the chat and typed text when the scene is not live. | Typing animation runtime; the reset must happen before the next run starts. | Move the reset into the handler that sets `live` to false. |
| `components/land/sections/home/sticky-bar.tsx:28` | Shows the bar at once when the watched element is missing. | The element is only known after mount. | Default `show` to the missing-element case in an initialiser and let the observer only turn it off. |
| `components/land/sections/library/hub-controls.tsx:89` | Reads `?type=` once after mount and finds the empty-state slot. | Address and DOM reads that exist only on the client. | Pass `type` from the page's `searchParams`; keep the slot lookup in a ref callback. |
| `components/land/sections/library/hub-controls.tsx:95` | Applies the filter to the page's cards and stores shown and found counts. | `apply` changes the server-rendered DOM, so the counts can only come after it runs. | Have `apply` return the counts inside the event handlers that change `kind` and `query`. |
| `components/land/sections/library/playbook-client.tsx:90` | Loads the ticked tasks from storage when the key changes. | Storage is client only; reading it in render would mismatch the server. | Read it with `useSyncExternalStore` and a storage subscription. |
| `components/land/sections/oversight/sticky-bar.tsx:39` | Sets `heroGone` when there is no hero on the page. | Observer setup depends on elements found after mount. | Compute the no-hero case in an initialiser that runs on first client render. |
| `components/land/sections/trust/hero-map.tsx:83` | Opens the stored point on a phone (media query). | `matchMedia` is client only; it must not run on the server. | Read the query with `useSyncExternalStore` and derive the open point. |
| `components/land/sections/trust/residency-map.tsx:101` | Same as `hero-map.tsx:83` for the residency map. | Same. | Same; share one hook for both maps. |
| `components/land/shell/header.tsx:220` | Closes the open menu on a route change (`close` sets state and clears a timer). | Header runtime: `close` also resets the pinned ref; a missed close leaves a menu open across pages. | Close from the link click handlers, or key the menu component on `pathname` so it remounts closed. |
| `components/land/shell/mobile-menu.tsx:122` | Closes the mobile menu on a route change. | Same as the header: the menu also locks page scroll. | Key the menu on `pathname` so state resets with a remount. |
| `components/land/shell/product-bar-client.tsx:207` | Sets `settled` to false when the bar is not stuck, then true after two frames. | Product bar runtime; the two-frame delay is what avoids a flash at pin time. | Move the reset into the observer callback that sets `stuck`. |
| `components/land/shell/stage-tone.ts:18` | Clears the tone when the stage is not active. | Scroll journey runtime: the tone is read each frame from the stage. | Clear it in the cleanup of the effect that sets it. |
| `components/land/shell/theme-switch.tsx:31` | Sets `mounted` so the switch renders its state only after hydration. | Standard hydration guard; the theme is unknown on the server. | Replace with `useSyncExternalStore` returning true on the client and false on the server. |
| `components/land/states/last-resort.tsx:80` | Reads the language from the address after mount (the server uses English). | The page renders outside the layout, with no locale prop. | Read it with `useSyncExternalStore` on `location.pathname`. |

## react/exhaustive-effect-dependencies (13)

The list is either longer than the effect body needs (an extra value is deliberately a trigger) or shorter (a missing value is a ref or a stable function that must not retrigger).

| File:line | What the code does | Why it was left | Safe fix |
| --- | --- | --- | --- |
| `components/land/help-chat/panel.tsx:91` | Scrolls the log to the end when `turns` or `failed` change. | The values are triggers, not reads; removing them stops the scroll. | Keep the list and add a short `// trigger` comment, or move the scroll to a ref callback on the last turn. |
| `components/land/sections/ai/scroll-journey.tsx:350` | Fires `land:journey-chapter` when the chapter anchor changes. | Scroll journey runtime: the product bar listens for that event. | Dispatch the event from the handler that sets the active chapter. |
| `components/land/sections/home/day-scene.tsx:68` | Restarts the hold timer when `running`, `active` or step count change. | `active` restarts the timer for each step; without it the rail stops. | Use a keyed timer hook that takes `active` as an explicit argument. |
| `components/land/sections/home/sport-cards-client.tsx:120` | Sets up the media query, visibility and observer; cleanup calls `clear`. | Sport cards runtime; adding `clear` would reinstall the observers each render. | Make `clear` a ref-based function so it is stable and can be listed. |
| `components/land/sections/trust/hero-map.tsx:116` | Moves focus to the close button when a point is opened by keyboard. | `focusPop` is a ref; it must not retrigger the effect. | Add `focusPop` to the list (refs are stable, so behaviour does not change). |
| `components/land/sections/trust/residency-map.tsx:139` | Same as `hero-map.tsx:116`. | Same. | Same. |
| `components/land/shell/announcement-bar-client.tsx:101` | Removes the page's "bar off" attribute when the bar is not hidden; `key` retriggers it for a new bar. | The key is the trigger for a different bar or revision. | Keep it and comment it, or fold the key into the hidden calculation. |
| `components/land/shell/header.tsx:58` | Reads the product bar's stuck attribute with a mutation observer; `pathname` re-reads it. | Header runtime: a route change must re-read the attribute. | Observe once for the life of the header and read on the route-change event. |
| `components/land/shell/header.tsx:145` | Header headroom: show and hide on scroll; `pathname` restarts from the top. | Headroom runtime; the route change resets the last scroll position. | Reset `last` in a route-change listener and drop `pathname` from the list. |
| `components/land/shell/header.tsx:220` | Closes the menu on a route change (see the set-state row above). | Same. | Same. |
| `components/land/shell/header.tsx:225` | Clears the close timer on unmount. | `timer` is a ref; the cleanup must read its latest value. | List `timer` (a ref, so no behaviour change). |
| `components/land/shell/mobile-menu.tsx:122` | Closes on a route change. | Same as above. | Same. |
| `components/land/shell/volt.ts:47` | Header volt: observes the page's lime actions; `pathname` rebuilds the observer for the new page. | Observer runtime; a new page has new elements. | Keep the mutation observer (it already catches new nodes) and drop `pathname`, after a browser check. |

## react/memo-dependencies (4)

| File:line | What the code does | Why it was left | Safe fix |
| --- | --- | --- | --- |
| `components/land/kit/player-card-client.tsx:155` | `useCallback` for the animation frame; it schedules itself. | It refers to its own name, so listing it is circular; a stale frame would stop the sway. | Hold the frame function in a ref and call `ref.current` inside. |
| `components/land/sections/home/sport-cards-client.tsx:140` | `useCallback` that ends the loop and resets state. | Calls `clear` (timer list). Listing it would give a new function on each render. | Make `clear` stable first (see the row at `sport-cards-client.tsx:120`). |
| `components/land/sections/home/sport-cards-client.tsx:202` | `useMemo` for the shelf's handlers, using `on`, `held`, `reduced`. | Same `clear`; the handlers must not be rebuilt mid-drag. | Same as above. |
| `components/land/shell/header.tsx:218` | `close`: sets the menu to null and clears the timer ref. | Header runtime; it is called from the effect at 220 and from handlers. | List `timer` (a ref, stable). |

## react/capitalized-calls (3)

`RelatedFor` is an async server function that returns cards or null, not a component. Calling it with `await` is the only way to get the "nothing to show" case back before rendering.

| File:line | What the code does | Why it was left | Safe fix |
| --- | --- | --- | --- |
| `components/land/sections/modules/end.tsx:24` | Awaits `RelatedFor`; if it returns something, uses it in place of the section. | Async `RelatedFor`, defined in `components/land/util/related-products.tsx:71`. | Rename it `relatedFor` (lower case, same file and callers); no behaviour change. |
| `components/land/sections/orgs/next.tsx:13` | Awaits `RelatedFor` and returns null when empty. | Same. | Same. |
| `components/land/sections/oversight/next.tsx:15` | Awaits `RelatedFor` and wraps the result in the dark panel. | Same. | Same. |

## react/refs (3)

| File:line | What the code does | Why it was left | Safe fix |
| --- | --- | --- | --- |
| `components/land/kit/player-card-client.tsx:124` | Writes `sway` into the animation state ref during render. | The frame loop reads it on the next frame; an effect would be one frame late. | Write it in a `useLayoutEffect`. |
| `components/land/shell/product-bar-client.tsx:442` | Passes `() => close()` to `siblingLinks` in the markup; the compiler sees a ref reached through `close`. | The callback only runs on click, never during render, so it is a false alarm. Product bar runtime. | Have `siblingLinks` take the close handler as a prop of a small component instead of a render function. |
| `components/land/shell/product-bar-client.tsx:581` | Same call in the dialog. | Same. | Same. |

## react/immutability (2)

| File:line | What the code does | Why it was left | Safe fix |
| --- | --- | --- | --- |
| `components/land/kit/player-card-client.tsx:153` | The animation frame schedules itself with `requestAnimationFrame(frame)` inside its own definition. | Intended recursion, and the loop runs every frame. | Hold the frame in a ref (same fix as the memo row above). |
| `components/land/sections/library/playbook-client.tsx:117` | Sets `firstOpen` while mapping the steps inside `useMemo`. | The assignment is local to the memo and runs in one pass; the compiler flags it as a reassignment. | Compute it after the map: `per.findIndex((p) => !p.complete)`. |

## react/style-prop-object (3)

A false positive: `style="slab"` and `style="kind"` are props named `style` on our own components (`MarkTitle`, `DocCard`) that pick a look; they are not the DOM `style` attribute.

| File:line | What the code does | Why it was left | Safe fix |
| --- | --- | --- | --- |
| `components/land/sections/library/entry-parts.tsx:97` | `DocCard` with `style="kind"` (card look). | False positive: a prop named `style`. | Rename the prop to `look` on `DocCard` and its callers. |
| `components/land/sections/modules/end.tsx:80` | `MarkTitle` with `style="slab"`. | Same. | Rename the prop to `look` on `MarkTitle` and its callers. |
| `components/land/sections/tours-run/run.tsx:496` | `MarkTitle` with `style="slab"`. | Same. | Same. |
