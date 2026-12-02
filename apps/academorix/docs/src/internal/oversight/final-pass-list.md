# Oversight final pass list

Written on 17 Nov 2026. Method (owner): everything was built with static checks only (format, typecheck, lint scripts, i18n
check, spec drift check). **No screen below was seen in a browser after it was written**, and no test of this run was
executed. This list is the one pass at the end of the web work. Sources: the agents' commit messages since 16 Nov 20:30
("not seen in a browser", "tests written, not run", "static checks only"), `apps/oversight/oversight/AGENTS.md`, the hand-over's
"untested visually" list and the gaps recorded in the contract package.

The matrix for every screen: **English and Arabic** (right to left: logical edges, mirrored arrows, Latin digits, no
clipped long words), **light and dark** (tokens only, status chips, the brand accent on the band and active mark only),
**phone (390 px)** and **tablet (768 and 1024 px)**; a screen reader name on every icon button; Escape closes every
sheet; focus returns where it came from; nothing under 12 px; chips one height (28 px). Also look once at **density**
compact and dense on every list, and at **reduced motion**.

Run order that saves time: dev server with the sample official; the Demo menu for the states (offline, rate limit, wall
connection lost, governed actions wait for approval); then the hybrid build for the sign-in (`tests/e2e-auth`).

## Record of the code-side final pass (2 Dec 2026, ACA-824, branch `chore/aca-824-oversight-final-pass-2026-12-01`)

Under the owner rule (no browser, no screenshots) only the code-side pieces were run, on box 1:

| Piece | Result |
| --- | --- |
| Production build (`VITE_OVERSIGHT_MODE=production vite build`) | **Not completed on the box.** It first failed on a dangling `tsconfig.base.json` (fixed here: four packages still extended the file that moved to `packages/academorix/typescript-config/base.json`); it then stops at `Can't resolve '@heroui-pro/react/css'`: the box holds only the licence stub of HeroUI Pro (its `postinstall` needs the owner's licence, which a lane never uses). CI, which has the licence, is the place to run the build |
| `check-no-fixtures --dist`, `check oversight-bundle-budget` | **Not run**: both read `dist/`, which the build above makes. Source mode `check-no-fixtures` passes in demo and in production mode |
| Two-tab test, code side | the transport sends no tenant or scope header on any verb (`http.transport.test.ts`), the mock server answers a request carrying `X-Tenant-Hint` / `X-Scope-Path` exactly as one without (`http.mock-server.test.ts`); the outbox leader and engine two-tab cases pass (`outbox-leader.test.ts` 5, `outbox-engine.test.ts` 31) |
| Browser looks, a real two-tab look | left to the owner's own hand test (the matrix below) |

## A. The whole shell (every signed-in screen)

| Look at | Detail |
| --- | --- |
| The live feed word in the top bar | live, delayed, offline; the "as of" chip on alerts, requests, cases, evidence and the call desk; the rail badge counts (approvals, alerts) change when a change arrives |
| The app strip | offline replaces the preview strip; "Waiting for a connection" in skeletons; the stale line with Refresh above rows; go offline in the browser and back |
| Failed reads (`ErrorState`) | no access, "Not available", no connection, a wait counted down, a step-up; the request id shown; Retry works; a part of a page that fails alone (`Widget`) leaves the rest standing |
| Refused writes (`FailureHost`) | one toast, no duplicate with the screen's own; "Already done. Nothing was changed this time."; "try again in 0:45" counting down; a button disabled while waiting |
| `NotAvailableScreen` | an address the official cannot open; the beta page only for an unknown address in the preview |
| The step-up sheet (`CodeField`) | opens on `reauth_required` / `second_factor_required`; cells land 90 ms each; one shake on a wrong code; reduced motion settled; the person presses the action again afterwards |
| The session-ending notice | counts down two minutes before the end; "Keep working" |
| Error pages | the request id and the build id both shown; a render fault shows the route error page, not React Router's default |
| Language picker | English and Arabic; the other thirteen not offered (no catalogue); the pseudo-locales with `VITE_OVERSIGHT_ALL_LOCALES=1` (text grows, `ar-XB` mirrors) |
| Density | compact and dense on every `ResourceTable`; the 28 px chip rule survives |

## B. Sign-in, session, devices

| Screen | Look at (not seen in a browser) |
| --- | --- |
| Authority sign-in (`sign-in.tsx`, production mode) | one button per method, linking to `/auth/start`; no field; why a session ended is said in place (idle, absolute, method, ended); brand panel in light and dark; phone layout |
| Unknown host, signed-out (`state`, `link`), invitation (open, expired, used, unknown) | the four invitation states; Continue goes to the sign-in host (404 there until its page exists: a known gap) |
| Demo sign-in and the Demo menu | the sample officials, the second authority (the crest, the areas drawing), Reset demo data, the states switches (offline, wall lost, governed actions wait for approval) |
| Your devices (`settings-devices`) | the current device named, others "Unknown device", end one or every other, the link to the security log; a passkey-only official's step-up message |
| Request access (`/request-access`, `/request-access/invitation`) | both modes; two links back to the demo host in the demo only |
| Live (hybrid) auth run | `realm_second_factor_required` on the session read; the invitation page against a live instance (the sign-in host has none yet); a session ended by policy |

## C. Command centre, wall, overview, national view

| Screen | Look at |
| --- | --- |
| Overview (`overview.tsx`) | each figure's own menu (`figure-menu`) and its "Download as CSV" (Bands, Scores by office, Trend), the export status sheet; a failing figure leaves the others; the first-run state; charts with a "Show as table" |
| Command centre `/` and the wall `/wall` | the live counters and the live word; the wall under 1280, 1280 to 1700 and 1920 x 1080; "Connection lost" demo state; map controls and alive pins |
| National view | the by-office list; export with the screen's filters ("Fewer than 6" in the file) |

## D. Map (work surface)

Already browser-checked on 16 Nov (en and ar, light and dark, 1440, 1024, 390 with a mouse). Still to see: **touch drag of the
phone sheet on a real phone**; "In view" list after a pan; reduced motion (no arrival, flight or pulse); the tiles (flaky in the
sandbox: needs network); the locate button refused; the draw tool with touch; the details in the aside from the search, the
Assistant and links; the export sheet of the map (scope only, said on screen); the map rules page.

## E. Academies, register, registration

| Screen | Look at |
| --- | --- |
| Academies list, the register | paging foot ("20 of 1,240", Load more, the next page by itself when the foot scrolls into view, "Try again" on a failed page); **Load more on the 214th row**; the header tick ("All 20 rows loaded are selected. 214 match"); server-search field and picker; the "Waiting for approval" chip; bulk bar (Compare up to four, Plan visits) |
| Start a registration sheet (replaces Add an academy) | options from the server, "how the academy reports" choice, intent key and stale handling, refused answers by field |
| Applications list and an application page | status filter, search, timeline, request more information, decide with a reason and step-up, the link to the register entry; phone |
| An academy (overview, licence, people, scorecard, shared, visits) | an evidence or academy document opens through a signed link in a new tab (new link per press, "Open again" when it ended); the person avatar rule (drawn or verified photo, never initials for a person who has a picture); the licence tab's small map |
| Compare | the grace, measure and verifiers rows, the fields that differ named per standard |
| Public register and a public academy | no session; map controls; Ctrl or Command + wheel inside a page; indexing says noindex |

## F. Alerts, standards, evidence

| Screen | Look at |
| --- | --- |
| Alerts, the alert drawer | "as of" chip; the rules editor sheet: enable switch, threshold with the server's range and step, the audience limited to the offered roles, statutory locks with the reason, the 30-day banded preview, "counts from the next nightly run", stale notice |
| Standards, a standard, publish a pack, score guide | "Sent for approval" with a link on change and publish; the standard's own pending approval notice; compare versions; charts with "Show as table" |
| Evidence queue and review | the decision sheet on its revision; "This changed while you were editing" and "Load the current version"; the document opens in a new tab; a refused decision in words |

## G. Inspections and the inspector's app

Never seen in a browser: the inspector app on its own outbox (the whole of it), the installable app, the quick note.

| Screen | Look at |
| --- | --- |
| Inspections, a day's route, plan-visit sheet | revision and conflict notice; the route list with a map beside it |
| Visit checklist (tablet) and the inspector's app (`/inspector/*`) | answers with notes and photos written on the device ("On this device, not sent yet"); the Outbox tab: queued, sending, sent, failed, blocked, the reason words, Retry and Discard behind a question, the items behind a failed one on hold; the lock and "Confirm now"; sign-out held while anything waits; airplane mode at the first screen, mid-visit and at the close; the pack kept on the device and its expiry; the photo through the camera first on a **real phone and a real tablet**; the quick note (`/inspector/note`, a visit picker, 500 characters, one photo of a place); the four-tab capsule (the board's other tab set is a design question); install to the home screen; the app in Arabic right to left |
| Corrective actions | intent keys; row menus |
| Two tabs open | one tab (the Web Locks leader) sends, the other only shows and refreshes from the store (`outbox-leader.function.ts`, engine `refresh()`; code-side proof in `outbox-leader.test.ts` and the two-tab cases of `outbox-engine.test.ts`); look once with two real tabs: close the leader tab and the other takes over and sends what waited |

## H. Cases, appeals, safeguarding, participation

| Screen | Look at |
| --- | --- |
| Cases, a case, the ladder, an appeal | the case's waiting step and chip; "Issue a step" locked with the reason; "Sent for approval" in the issue sheet; the appeal hearing on its revision; the appeal window (14 days for a fine) |
| Safeguarding and the referral hand-off | **the by-academy table**; the by-office table; counts and times only, never a case; the lead-contact message holds times and a count only, no field for a name; banded counts "none / 1 to 5 / 6+" |
| Participation and the pathway | the refused group ("group too small" with ways to widen); export says its filters; no number about children orders a list |

## I. Reports, exports, requests, approvals, calls, audit

| Screen | Look at |
| --- | --- |
| Reports, a report, the minister's report | the schedule sheet (change, recipient picker: an official, a role or a shared mailbox, the refused recipient marked by place), Send it now (confirmed, lands on that schedule's sent reports), Sent reports (`/reports?view=runs`: a delivery per message, Retry, polling while queued), the exports log with each job's state, kept-until and Download, Print or save as PDF (the job first, then the print page; print palette on white) |
| The Export menu and the export status sheet (every list) | asking, queued, making, ready, failed, refused for a small count, stopped, gone after 24 hours; Stop, Download, Try again, Make it again; a sensitive surface asks for the step-up first |
| Requests, request, the secure view | the pending chip, the link to the request's own approval, the named record view (watermark, no download, nothing printed); `gcTime: 0`: leaving the view and coming back asks again |
| The approvals inbox and the approval sheet (`/approvals`, `?sheet=approval&ref=`) | Waiting for me / Asked by me / Everyone's, state tabs with the server's counts, cursor paging, steps with who is next, decide with a reason and step-up, withdraw after a confirmation, expiry and result; the rail badge; `same_approver`, `not_your_step`, `approval_closed`, `approval_expired` in words |
| The call desk (`/calls`) | provider banner, available, away or offline (busy is the server's), the queue and Answer, the open call's timer and End call (outcome), the count of waiting calls and the oldest wait, wrap-up, recent calls, logs linked by call, no-call and provider-down states, the safety call as a time and a count |
| Audit and the auditor's workspace | the auditor's window, masked values stay masked, the security log is a Settings section |

## J. Settings

All of these were written without a browser look: officials, sign-in and directory, security log, API keys, connections,
boundaries and brand logo uploads.

| Section | Look at |
| --- | --- |
| Officials and roles | the paged list (state and source filters, search, the server's count), the reach picker (the whole authority, some offices, areas or sports; a reach the picker cannot show stays as saved), invite with administrator, edit on the revision, suspend and lift, Resend an invitation (ten minutes apart), the stale notice |
| Sign-in and directory | the SAML or OIDC form (the certificate is read from a chosen file on the device; the client secret write-only; empty keeps the saved one), group to role and reach (never administration), domains added, verified or removed after a confirmation, the test sign-in with its four typed steps, SCIM with its token shown once, the policy with no password option anywhere; phone |
| Security log (`?settings=security`) | administrators only (everyone else sees "Not available"), cursor paging, device label, no address |
| API keys (`?settings=api-keys`) | make, replace, revoke; **the secret shown once** in the one-time dialog (copy row, nothing left in the address or storage after closing) |
| Connections | connecting, connected, needs attention, expired with Reconnect, Disconnect after a confirmation, polling while one waits |
| Boundaries | the import job: a real file, the findings by shape, repair, apply on the job's revision, discard asks first |
| Brand and logos | the upload control states (limits first, progress, scan, plain reason, Cancel, Try again that resumes, Remove); preview from the file's own bytes through `createPreview`; survives a reload; the live preview of the email and letterhead |
| Approvals settings, Add a chain | the `governs` choice (one chain per action), who asks and decides, whether holding is on |
| Plan and contract | the quote; `/pricing` opens it |

## K. Portal and the academy's side

| Screen | Look at |
| --- | --- |
| Portal door | a page opens only for a signed-in academy; why the sign-in ended (session ended, not an academy member, hand-off failed with its reference); the session-ending notice with the portal's keep-alive; sign out of the portal only; the offline strip |
| Portal home, report, cases, an appeal, API guide | the report's CSV with typed field errors (row and column, a column that could hold a person never echoed back); the case list with the window to appeal; the appeal form with documents (up to five), late filings said before sending; the academy's own view of its appeal |
| Academy's side (demo build only) | requirements upload, finding replies with photos and documents, sharing a record, the log of openings and "Export the log" (the whole log as a server job), the environment strip |

## L. Production build

A production build (`VITE_OVERSIGHT_MODE=production`) must show: no Demo menu, no academy side, no invitation-code gate, no sample
crests or portraits, the production wording of each `@production` key, the strip only where the server says `beta`, the
service worker registered, the bundle within budget. Look at it once against the mock server and once against a real one.

## M. Written for pure logic, not run (run them in the final pass)

`pnpm --filter @academorix/oversight test` (the node runner) and `pnpm --filter @academorix/oversight-api test`. Added or changed
since 16 Nov 20:30: 46 new files and 4 changed in the app's `src/lib` and `worker` (alert rules, API keys, applications,
approvals, Assistant run, boundary job, call desk, config and config failure, conflict, connection states, countdown,
deliveries, directory form, dist rules, error view, export job, failure bus, failure message, file upload, inspector sync, live,
members, mode catalogue, network, no local export (a scan that fails if `downloadText`, `recordReportExport` or `toCsv` come
back), one-time secret, outbox draft, engine, send, words and the outbox itself, portal cases, import and session, PWA, reach
draft, replay, report recipients, security log, settings window, sign-in policy, signed link, visit overlay, visit photos,
write failure, `worker/headers.test.ts`, `worker/worker.test.ts`), and 23 files in the package (5 new, 18 changed: the contract tests for
members, approvals on lists, document links, export figures, call desk, deliveries, directory, field, files, quick notes,
reports, the adapter, the parity inputs, platform identity, calls, live and withheld). The privacy test in
`contract.test.ts` that can time out at 5 s under load: raise its timeout. Also run `node --test
packages/academorix/cli/__tests__/check/oversight-bundle-budget.test.mjs`, both builds, the a11y scan (the route list gained `/approvals`, `/calls`,
`/academies/applications`, `/reports?view=runs` and `/?settings=approvals` in this run, never run) and the authority-host journeys
(mock, then live).

## N. Gaps recorded by the agents (do not paper over)

From the package, the app notes and the commit messages. Each is also in `BACKEND-BRIEF.md` section 10 where it needs the
backend.

- Identity's security-events route has no cursor id, role or device label (the screen shows what arrives).
- `OBJECT_STORE_ORIGIN` is unset; `public/_headers` carries the placeholder `OBJECT_STORE_HOST`; signed file bytes cannot
  load in a browser until the deploy sets it.
- `/manifest.webmanifest` is the default for every host (the accent shows on the browser bar only).
- Two tabs of the inspector app: built since the 18 Nov analysis (Web Locks election in `outbox-leader.function.ts`, `engine.refresh()` on a channel message, engine tests on a fake store). What is left is the look with two real tabs (section G).
- No `Idempotency-Replayed` header on the fixture: "Already done" is exercised against the mock server or a real server only.
- No per-figure partial read for the overview and the wall. Analysed 18 Nov, NOT built, on purpose: `getOverview` returns seven blocks (kpis, brief, bands, expiring, scoresByOffice and more) and `getWall` five; a per-figure read means a new call, route, fixture, hook, screen state and spec row for each (and the pinned call counts), to protect against one block failing while the others work, which only a real backend can do and only it knows what each figure costs. Recommendation: build it with `services/oversight` (it chooses the split, and the screens already show each block in its own `ChartFigure` or tile, so a per-block `QueryState` is a small step then); until then one failing figure fails the call and the page says so with Retry.
- The authority invitation page on the sign-in host does not exist; a passkey step-up endpoint does not exist; no
  `extendSession` on a real server.
- Sign-off is a button, not a presence proof (the seam is `lib/outbox-send.ts`).
- The crest is a path under `/crests`, not a signed file; the schedule sheet, reminder and invitation screens show no
  delivery state or retry (the sent reports do).
- Chart summary sentences and "Show as table": confirmed 18 Nov: all seven charts (Overview bands, score histogram and trend; the participation trend; the score guide's history; the academy scorecard's history; the alert drawer's history) are drawn inside `ChartFigure`, whose `summary` and `table` are required props, so none can lack either (the typecheck enforces it). No other data graphic exists (the remaining SVGs are marks and logos). What is left is the look in a browser, section Q.
- The mobile board's tab set (Today, Visits, Notes, More against Visits, Findings, Outbox, Account) is an open question for
  the design lane.

## O. After the first check (BLOCK on `5eb94a3`, fixed) and the notes

Look at these in the final pass, in addition to the lists above.

- Portal session end: let an academy's portal session lapse (idle, then a 401 on Send on `/portal/report`, an appeal, "Keep me signed in"): the page must show the sign-in, never stay signed in with a silent failure. Also leave a portal page open past its end time on a wrong device clock: the notice asks the server, the page follows the server's answer.
- Inspector first offline start: sign in online, open nothing but the visits list, go offline, reload, then open every inspector screen (visit, finding, photo, sign-off, note, outbox) and switch to Arabic: all open. Check the service worker's cache holds the chunks after the first online start (`lib/inspector-warm.ts`).
- Shared phone: sign in as official A, queue an offline visit with a photo, end the session (idle, 401, remote revoke), sign in as official B. In IndexedDB A's packs, facts and sent items are gone while A's unsent items and photo bytes remain and send after A signs in again. With an empty outbox the end of a session clears packs, the day and sent items. In a dev build with StrictMode the unmount purge must not wipe a live session's cache.
- Photo send with the network cut right after the upload answer: reload, no `photo_missing` re-queue (a leftover blob is acceptable). Double-press "add photo": no orphan blobs.
- Installed app: the browser bar and splash stay the dark `#090b08` (one constant, `NIGHT_THEME_COLOUR`, pinned to the manifest and `index.html` by a test).
- Map: the types come from the `geojson` package; the map screens look and behave as before.
- Tests written, not run, since the check: `outbox-purge.test.ts`, four new cases in `outbox-engine.test.ts`, the manifest case in `pwa.test.ts`.
- Open by decision (owner): another official's UNSENT items stay on a shared phone until that official signs in again (an item is never dropped silently); closing it needs a decision and a screen that tells the next official or discards with consent. If the tab is closed right after a session ends, nothing purges until the next sign-in (a purge from the sign-in gate would close this).

## P. Waves 4 to 7 (presence lock, handshake, visit mode, review): what to look at

In en and ar, light and dark, phone and tablet unless said. Everything below was built and checked statically; nothing was seen in a browser and no test of these was run here.

- **Presence lock (wave 4):** the inspector's Start with the lock on: place in words (at the place, close, off site, no signal), the simulated passkey step (never real biometrics, nothing stored), a start allowed only with a stamp that says so; the sheet of the sixteen ways through (each form, the safety prompt, the licence code, the supervisor's code with five tries); the exceptions inbox for reviewers and its one-time code dialog; Settings, Visits (administrators only); bound devices with rebinds and reach; stamps queued offline in order.
- **Handshake (wave 6):** the inspector's changing code (30 s) and the academy's demo pages; the public page `/confirm-visit#<token>`: the token leaves the address once read, no referrer, a locked page opens again with a new code after the wait; never for a mystery visit.
- **Visit mode (wave 5):** the mode bar through pause and resume with no signal; the "+ Add" sheet; the incident sheet for every kind (a worry shows one question only); the supervisor's timeline; the time review (`/inspections/time`) with both filters.
- **After the visit (wave 7):** the review queue (`/inspections/reviews`) and its decision sheet; the report card on a closed visit for the inspector, for a reviewer and for an official with neither right.
- **Tests written, not run, since the first check:** `lib/visit-mode.test.ts`, `incident-form.test.ts`, `visit-times.test.ts`, `visit-reviews.test.ts`, `visit-report-card.test.ts`, `outbox-refused-words.test.ts`, `pressable-states.test.ts`, the worker's referrer cases in `worker/headers.test.ts`, and the contract cases for the supervisor code, the handshake lock and reopening, the mystery guard, the worry's refused details and the fast clock (`contract.inspection-presence.test.ts`, `contract.visit-mode-wave5.test.ts`).
- **Open by decision:** another official's unsent items stay on a shared phone until that official signs in again; `detail_not_accepted` is now registered in `core/reason-codes.ts` and `oversight-error-codes.md`; the review lookup reads one page; `awayStep` is not mounted.

## Q. The control look (C-list, 17 to 18 Nov): what to look at in a browser

Built and statically checked (lint zero, app typecheck only the missing-Pro-package errors); never seen in a browser. Light and dark, en and ar (RTL), 390 and 1440 px, keyboard and pointer. One key per screen; no one-sided accent bar anywhere.

- **Tab bars are library Tabs** (alerts, inspections, academy-side pages, the signed-out portal bar): the open page is selected, a page outside the bar selects none, a deep link opens the right tab, counts are small chips after the label.
- **Lists are library ListBoxes** (settings sections, GIS rules contents, checklist sections during a visit, map academies/offices/areas, the call desk's matches, pilot set-up steps, academy-side activity, the "I cannot start here" ways): arrow keys and Enter, a focus ring, the chosen row shows as selected, a press on a chosen map row clears it, the pin lights its row and the row lights its pin; the `ListBox` grid or flex of GIS rules and the checklist sections; the card overlay (a ghost button) hover on table cards; block entity links (drawer academy rows, open requirements) show hover and press.
- **Chips:** one recipe (status soft, eligibility tertiary, attention primary): icon plus word everywhere, no chip is colour only; `Panel` is the library Card: padding, heading and aside as before.
- **Buttons:** back, cancel and discard are ghost; a solid red button only inside a confirm step; touch screens keep 44 px buttons at every density.
- **Office in view** (Overview, Command Centre): a segmented control up to four options, the searchable picker beyond.
- **Appearance:** the header toggle and the account menu offer Light, Dark and System; System follows the device and moves when the device does; a saved choice survives a reload with no flash (`public/boot.js`); a page that opens light by default (public pages) or dark (officials) still does until a choice is saved.
- **Held, not built:** the two `card` pressables (inspector visit card, standards pack card) and the radio cards need Pro parts that cannot be checked on the box (the Pro package needs a licence token to install); the deletions that wait for the theme PR.
- **Tests written, not run:** `keyed-state.test.ts`, `pressed-key.test.ts`, `theme.test.ts`, `code.test.ts` (group starts), `react.live.test.ts` (change feed step), the updated `pressable-states.test.ts`.

