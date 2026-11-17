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
- Run: `node scripts/land-form-behaviour.mjs --form contact|enterprise|briefing --out a.json`, then `--diff a.json b.json`. The goldens are in the repo as fixtures (see below).

## Proofs

- Determinism: each form run twice on the unchanged code: identical (48 steps, 10 flows, three forms).
- After the switch, each form against its golden: 45 of 48 steps equal in nine flows (the whole list above except `sync`), including the request in every flow (URL, headers, `x-page-locale`, body with the honeypot field last).
- The one intended difference, `sync`: two submit events before React renders sent two requests on the old code (the first request equals); the hook's submit gate sends one. The real double click (`main`) sends one in both.
- html-snapshot of `/contact`, `/enterprise`, `/oversight`, en and ar, idle: identical before and after (Arabic is proven by html-snapshot and by reading, not by the behaviour harness).
- `scripts/run-node-tests.mjs` on `post-form`, `land-form-machine`, `forms-acknowledge`, `forms-rate-limit`, `forms-crm-handoff`: 492 checks green; typecheck of apps/web, oxlint and oxfmt clean.
- Behaviour kept on purpose, even where odd: after a 400 the old Contact form does not move focus to the first field (the fields are still disabled at that moment); the hook does the same.

## What the switch changed in each form

Contact keeps `postForm` (through `fromAnswer`), the banner, the countdown and the disabled-until-typed button. Enterprise and Briefing keep `submitLeadForm` (through `fromSubmit`) and the alert; their focus targets include `label` (radio and check groups) through the hook's `focusTargets`. Each form kept its `validate`, fields, words, ids and class names.

## Reproduce the proof from the repo (follow-up, 17 Nov)

1. Start a local dev server on any free port: `cd apps/web && SANITY_DISABLED=1 NEXT_DIST_DIR=.next-4085 pnpm exec next dev --port 4085` (Chromium needs its system libraries on the box: `LD_LIBRARY_PATH`).
2. `node scripts/land-form-behaviour.mjs --check --base http://localhost:4085`. It runs the three forms (13 flows, 60 steps each) and compares each step with `apps/web/scripts/fixtures/land-form-behaviour/<form>.json`: PASS or FAIL per form, a line per differing step, exit 1 on any FAIL. Remove `.next-4085` afterwards and revert `tsconfig.json` and `next-env.d.ts`.
3. The fixtures hold the behaviour RECORDED on the old code (before the move to `useLandForm`): text, focus, live regions, buttons, field values, the requests; the HTML is stored as sha256 and length; the port is renamed `PORT`. Fake test values only. For the flows added later (`e503`, `e413`, `e415`) the old code was not re-run (it could not be run without changing the tree); they are recorded from the committed hook versions, and the old code's result for those answers is pinned by the oracle rows of `post-form.test.mjs`.
4. The documented difference is listed in each fixture as `expected` (flow `sync`, fields `requests` and `held`: the old code sent two requests for two submit events before a render, the hook sends one); the check prints it as EXPECTED and does not fail on it.
5. Without a browser: `scripts/land-form-behaviour.test.mjs` (in the second `test` chain) checks the fixtures (three forms, every flow, requests on localhost only with the form's endpoint, the honeypot last, no real data) and that the compare function flags a changed step, a missing flow or step, a changed request, and lets only the documented difference through.
6. Determinism on the committed code: two runs of all 13 flows per form, identical (60 steps each); the harness also aborts every request to a non-local host and fails the run if one was attempted (none was).

Result of the last `--check` on 797800979 plus this change: PASS for contact, enterprise and briefing, 57 steps equal and 3 expected differences each.

## Stage B (17 Nov): the other six forms

Harness: `beta` (page `/download`, with an `event` flow for the notify-me buttons elsewhere on the page that tick a device) and `dpa` (page `/trust`) added; goldens recorded on the unchanged code twice, identical (beta 69 steps in 14 flows, DPA 60 steps in 13), fixtures `beta.json` and `dpa.json`; the no-browser test covers five forms.

Switched, one commit each, `--check` PASS (only the documented double-submit difference), request byte equal in every flow, html-snapshot en and ar identical:
- Beta (`apps/beta-form.tsx`): 66 of 69 steps equal. The machine gained one move, `adopt` (the hook's `adopt(update)`): the page's notify-me buttons change the values from outside, which takes the sent view away and re-validates nothing; a machine test pins it. The post adapter keeps the request order (`name`, `email`, `role`, `consent`, `platforms`, `website`) and the server's `platforms` error is mapped to the choices field as before.
- Data processing request (`trust/dpa-form.tsx`): 57 of 60 steps equal.

Left on the old code, with the reason (the machine cannot reproduce them exactly, and a "close" version would move a state):
- Newsletter (`library/subscribe-form.tsx`) and Notify (`addons/shared/notify.tsx`): the sent view and the "already subscribed" view are two different views (the machine has one `sent`); the one error line is a plain string that is NOT re-checked when the visitor types (the machine re-validates on change after a submit, so the line would disappear early); a rate limit shows the server's words with the "Try again" button and no countdown (the machine starts a countdown); the client-side email check does not set the "Try again" state. Changing these would change what the visitor sees.
- Founding (`founding/apply-form.tsx`): checks run when a field loses focus (a `shown` set), a separate list of server errors, an attention counter, focus to a notice on failure and to the first named field after a render; none of this is in the machine.
- Demo (`demo/booking-client.tsx`, `demo/form.tsx`): phases (form, failed, done), a summary list of fields, its own wait-until countdown, blur checks and a plan from the URL; none of this is in the machine.
Next step for these four: extend the machine on purpose (a second kind of "sent", blur-shown errors, a phase), record the goldens first (the harness takes a new form in a few lines), then switch one by one; this needs the owner or the forms lane to accept a wider machine.

