# Landing forms on `useLandForm`, stage A (17 Nov 2026)

HIGH RISK (forms that send personal data). Stage A: Contact, Enterprise, Briefing. Stage B (not started): Beta, DPA, Newsletter, Notify, Founding, Demo.

## The method (why the first attempt switched nothing)

The first attempt compared the old code with itself and found differences (sent-view steps), and Arabic pages crashed the local Chromium. The method is now fixed in `apps/web/scripts/land-form-behaviour.mjs`:

- A real Chromium (Playwright from `tests/e2e`) against a LOCAL dev server only (`http://localhost:4085`; the script refuses any other base). Every `/api/forms/<kind>` call is answered by `page.route`: nothing is sent to anyone.
- `reducedMotion: reduce`, fixed viewport, locale and time zone; a fake clock (`page.clock.install` then `pauseAt`): `Date.now`, timers, intervals and animation frames move only when the script ticks (the focus move on the sent view is an animation frame, the limit countdown an interval).
- The stub's answer is held on a promise while the sending state is snapshotted. After each step the script waits until two snapshots in a row are equal.
- Two real causes of drift were found and fixed in the harness: (1) the "initial" snapshot was taken before hydration added `aria-describedby`; (2) react-aria restores focus to a Select trigger in an animation frame, so `data-focused` landed in one run and not in the other: every pick now runs the frames before the next event. React ids (`:r5:`, `react-aria-_R_..._`) are renamed by first appearance per snapshot (which element has which id stays).
- A snapshot: visible text of the form region, normalized HTML of it, the active element (tag, name, id, data-field, role, class), every `aria-live` and `role=alert|status` text, the buttons (text, disabled, aria-busy, pending), the field values, and the requests the stub received (URL, method, headers, body).
- Flows (per form, 48 steps in 10 flows): `main` (initial, submit empty, invalid email typed, filled, sending, double click, sent, send another), `ref` (200 with reference), `already`, `e400` (field errors, then fix and clear), `e429` (Retry-After 3, countdown 1 to 4 s, retry), `e500`, `e404`, `abort`, `offline` (context offline), `sync` (two submit events before a render).
- Run: `node scripts/land-form-behaviour.mjs --form contact|enterprise|briefing --out a.json`, then `--diff a.json b.json`. The goldens are not in the repo (they are scratch output).

## Proofs

- Determinism: each form run twice on the unchanged code: identical (48 steps, 10 flows, three forms).
- After the switch, each form against its golden: 45 of 48 steps equal in nine flows (the whole list above except `sync`), including the request in every flow (URL, headers, `x-page-locale`, body with the honeypot field last).
- The one intended difference, `sync`: two submit events before React renders sent two requests on the old code (the first request equals); the hook's submit gate sends one. The real double click (`main`) sends one in both.
- html-snapshot of `/contact`, `/enterprise`, `/oversight`, en and ar, idle: identical before and after (Arabic is proven by html-snapshot and by reading, not by the behaviour harness).
- `scripts/run-node-tests.mjs` on `post-form`, `land-form-machine`, `forms-acknowledge`, `forms-rate-limit`, `forms-crm-handoff`: 492 checks green; typecheck of apps/web, oxlint and oxfmt clean.
- Behaviour kept on purpose, even where odd: after a 400 the old Contact form does not move focus to the first field (the fields are still disabled at that moment); the hook does the same.

## What the switch changed in each form

Contact keeps `postForm` (through `fromAnswer`), the banner, the countdown and the disabled-until-typed button. Enterprise and Briefing keep `submitLeadForm` (through `fromSubmit`) and the alert; their focus targets include `label` (radio and check groups) through the hook's `focusTargets`. Each form kept its `validate`, fields, words, ids and class names.

## Left (stage B)

Beta, DPA (same shape as Enterprise), Newsletter and Notify (small state), Founding and Demo (extra state), the Oversight briefing endpoint (missing, owner decision pending, not touched), Arabic behaviour (the local Chromium crashes on Arabic pages). Next step: extend `FORMS` in the harness with the form's route, region and fill, take the golden on the old code twice, then switch.

Doc line for `apps/web/AGENTS.md` (not edited here): "A landing form that holds its own state is moved to `useLandForm` only with `scripts/land-form-behaviour.mjs` equal to its golden."
