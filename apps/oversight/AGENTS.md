# apps/oversight — agent guide

Read `docs/standards/ui.md`, `docs/specs/oversight-api.md` and the package guide
(`packages/academorix/oversight-api/AGENTS.md`) first. The screens are drawn on the design canvas
"Academorix command centre"; never invent a pattern that is not on the canvas or in `ui.md`.

1. **Screens use hooks from `@academorix/oversight-api/react` only.** Never an adapter, never
   `fetch`. Only `src/lib/backend.ts` imports the fixture and HTTP adapters
   (`scripts/check-no-fixtures.mjs`).
1a. **Writes in a form use the form's intent key.** A sheet or page with a form calls `useIntentKey()`
    where the form mounts and passes `mutate(input, { intentKey })` (see `components/case-open-sheet.tsx`
    and `components/request-sheet.tsx`), so a retry after a network failure replays the first attempt
    instead of duplicating it. An edit of a record that more than one official can change sends the
    `revision` its read carried and treats `aborted` as "reload and decide again". A cancelled call
    (`isCancelled`) is never shown as an error.
2. **Never compute privacy or permission.** Print `Count`, `Rate` and `BandedCount` through
   `CountValue`, `RateValue` and `usePrivacyText`. Hide by `session.can.*` and row flags, never by
   the role name.
3. **Officials never see a child's name.** A named record appears only inside an approved request
   view. Safeguarding appears as counts and times. An adult (an official, an academy's staff) is
   drawn with the ONE shared avatar (`components/person-avatar.tsx`: `PersonAvatar` / `PersonLine`,
   a local copy of the console's RoleAvatar pattern, to be replaced by the shared UI kit; never
   import from apps/console, and no screen draws a face of its own). The server sends every named
   adult a `picture` with a stable id (`seed`): the approved official photo (`kind: "photo"`, the
   only picture with the verified mark) or `kind: "drawn"`, and the app draws the character that
   seed gives (`characterIndex(seed)` from the package, one of the twelve in `public/people`).
   Same person, same face on every screen; the demo's world spreads the seeds of one list so two
   neighbours differ while the pool allows. A portrait is never lent to another person and a face
   is never invented for a named person who has one on a board. Initials show only when no
   picture was sent or no image loads, never a grey circle or a glyph.
   An authority or an academy is an organisation and keeps its initials tile (`OrgTile`). A
   child never has a picture.
4. **No jurisdiction's word in a screen or in the catalogue.** No country, kind of area, national
   identity scheme, currency, emergency number, and no "licence", "inspection", "case", "warning"
   or band word written out: use the values `useI18n().t` fills in (`{licence}`, `{Inspections}`,
   `{unit}`, `{area}`, `{minCount}`), `useI18n().band()`, and `useNames()` for the authority's own
   area and office names (`scripts/check-strings.mjs`).
5. **Every string through the catalogue** (`oversight.*`; English and Arabic are written with the
   code, the other thirteen languages are produced by the translation run: a new key is added to
   `en` and `ar` only); dates and numbers through `useFmt()`. Logical `ms-` / `pe-` classes;
   geography never mirrors.
5a. **Fifteen languages** (en, ar, hi, ur, bn, ml, fil, fa, ru, zh-Hans, fr, es, pt-BR, de, tr; the
    landing page's and the console's list). One registry, `src/lib/locales.ts`: code, own-script
    name (never a flag), direction (ar, ur, fa run right to left), script, Beta flag (every language
    but en and ar), type family. A screen never writes `locale === "ar"`: it reads `useI18n().dir`
    or the registry. A language is offered (`useOfferedLocales`) when the authority's profile lists
    it AND its catalogue covers 90% of English (`packages/figentra/i18n/locales/oversight-coverage.json`,
    generated); a catalogue may hold any part of English's keys and the rest shows English, never a
    raw key. One shared picker (`components/language-picker.tsx`: the Beta chip with "Translated,
    being read by native speakers") serves the sign-in and public headers, the account menu and the
    demo menu. Digits are Latin and dates Gregorian in every language (React Aria's tag too);
    a name the authority keeps in its languages is read with `useI18n().text` (own value, else
    Arabic for ur and fa, else English). Type per script is `src/styles-languages.css` with the faces
    in `public/fonts/kit-scripts.css`. Text grows 30 to 40% (de, ru, ml): a catalogue label wraps
    (`wrap-break-word`), never `truncate`; names, figures and codes may still end in an ellipsis.
    QA: `VITE_OVERSIGHT_ALL_LOCALES=1` (or, on a dev server only, `academorix.oversight.allLocales=1`
    in localStorage) offers all fifteen and the pseudo-locales en-XA (accented, padded) and ar-XB
    (right to left). How to add a language: `docs/standards/oversight-languages.md`.
6. **Brand:** the authority's colour and heading face only (`src/lib/brand.tsx`). A brand
   reaches the band, the active page's mark, main buttons, links and page titles: after the
   theme engine runs, every token but `--accent*`, `--link`, `--mark`, `--keyline` and
   `--font-display` is taken off again. Surfaces, text, lines, status chips, privacy marks, the
   focus ring, map data colours and the Assistant's mark keep the Academorix colours in every
   brand. A data mark (a bar, ring, line, chart series or progress) takes the authority's colour
   (`--mark`, `bg-mark`) or its band's status colour, never the Academorix lime. Words on the brand colour use `text-accent-foreground`; a tile on it uses
   `OrgTile tone="brand-reversed"`. "Powered by Academorix Oversight" sits at the foot of
   the rail, the sign-in panel and public pages, never in the band.
7. **The strip** "Beta preview · sample data" is on every screen while the session's environment is
   `beta`.
8. **Navigation** lives in `src/lib/nav.ts` and follows board CcRail: one unnamed group (Command
   centre, Overview, Academies, Map, Alerts), Work, Insight; a role's own start page (call centre,
   auditor, national view) comes first. A section without a built screen is not listed, nothing is
   listed twice, each item shows its count from the session (hot with the words "serious" when one
   is), and the Assistant opens from the top bar, never from the rail.
9. **Maps** use `LazyOversightMap`; tile style URLs only in `src/lib/map-config.ts`. Heat maps come
   from aggregated hexagons in a response, never from points for people.
10. **Nothing loads from another address** except the map's tile host. `public/_headers` carries
    the Content-Security-Policy: no inline script (the before-paint script is `public/boot.js`),
    no other host. A new outside host is added there and in the README, or not used.
11. **Numbers inside a message** come from the formatter too: `{thousand}` and `{minCount}` are
    filled in by `useI18n`; never write "1,000" or "6" into a catalogue message.
12. **Deploy is prepared, not done.** `wrangler.jsonc` stays static assets only (no Worker script,
    no secret, no variable). The build lane wires CI and deploys (`README.md`).
13. **Pages and lists use `src/components/kit-console/`**: local copies of the console's page and
    list primitives, with the console's names and props, so the later swap to the shared UI kit is
    mechanical. Every file there starts with "Local copy: to be replaced by the shared UI kit
    after launch (see apps/console/src/components/<path>)". Never import from `apps/console` and
    never depend on `@figentra/ui`. Bring a console primitive over only when a screen needs it,
    under the same name; leave out console-only wiring (Refine, tenancy, the command menu) and
    say so in the file's head.
    - A page in the rail opens with `PageShell` (`list`, or `document` for a form or a text to
      read) and one `PageHeader`; a page with no place in the rail (an academy, a case, a
      request, a shared record, the minister's report) opens with `SubPageHeader`.
    - A fixed, read-only table (a few rows of a figure, a comparison, a chart's "Show as table") is
      `SummaryTable` (the console's name and props: `columns` of `{ id, header, cell, align }`; local copy
      in `kit-console/summary-table.tsx`, with the row action and phone-scroll additions). Never a raw
      `<table>` or a hand-built HeroUI `Table` (`scripts/check-console-rules.mjs`).
    - A list of records is `ResourceTable`: the page owns search, filters, sort and the page
      size (`useListPaging(tableId)`), because every list is paged, filtered and sorted by the
      server. A header is `sortable` only when the call can order by it; never sort rows in a
      screen, and never by a number about children.
    - Filters of a list or a map are one `Filters` control (count, removable chips, Clear all).
    - A table publishes its order under its `tableId` (`RECORD_LISTS` in `src/lib/drawer.ts`
      names the list of each kind of record); the entity drawer draws `RecordPager` from it. A
      list built another way calls `usePublishListOrder`.
    - An info icon is `InlineHelp`, a lock with a reason is `LockedReason`, an icon-only button
      is `IconButton` (its name is its tooltip), an empty list is `EmptyState`, a failed read is
      `ErrorState` (classed by the error; `QueryState` uses it).

14. **Cross-surface rules of 15 Nov (owner), swept over every screen.**
    - Every code is `components/code-field.tsx` (cells over one input; a code that arrives whole lands
      one `--motion-instant` (80 ms) per cell, a caret in the next cell, a success wave, one shake on a wrong code, settled under
      reduced motion). No second code input.
    - A link that leaves the app is an `ActionLink newTab` (the arrow leaving a box after the words,
      mirrored in Arabic, new tab, "(opens in a new tab)" announced). No internal link carries it, and
      an icon that looks like it is not used for anything else.
    - A standalone link is an `ActionLink`: only its arrow moves 4 px on hover and focus, never an
      underline; links inside a sentence stay underlined (`Pressable look="text"`).
    - Chips in a row are one height (28 px, `styles.css`), buttons in a row one size, one primary
      (accent) action per screen.
    - Big figures (KPI, score, count) are `type-figure` or a KPI component (display face, 900, italic,
      tabular); amounts are Barlow tabular; codes and references are `font-mono` (Geist Mono) inside
      `dir="ltr"`; digits are Latin in Arabic too (`useFmt`).
    - A point on a map is a button that names itself in a tooltip or card on hover and focus and opens
      its drawer on press or tap.

## Known gaps of the beta

- **The app runs on the fixture by default and can run on the real server.** `src/lib/backend.ts` reads `VITE_OVERSIGHT_DATA=fixture|http` (default `fixture`) and `VITE_OVERSIGHT_API_URL` (default `/api`); the fixture adapter is a dynamic import, loaded in fixture mode only, so the `http` build holds no fixture code (`check-no-fixtures.mjs --dist` fails one that does, and fails a fixture build that does not hold it). The HTTP adapter is built and tested against the package's mock server (`docs/specs/oversight-api.md` 7.9); `services/oversight` does not exist, so nothing has run against a real server. A 401 on any call refreshes the session query, so the sign-in shows in place on the same address; the sign-in screens themselves still use `startSignIn` (the sample official), not the conversation of 7.8 (Wave 3).
- **Try the app on the HTTP adapter with no backend** (development only, not the production path): `VITE_OVERSIGHT_DATA=http VITE_OVERSIGHT_MOCK=1 pnpm --filter @academorix/oversight dev` (to run beside another dev server: `... pnpm --filter @academorix/oversight exec vite --port 3401 --strictPort`). The page answers its own `/api` calls from the mock server, so the Demo menu and the academy side's sample owners do not show (`api.demo` is `null`); the session lives in memory, so a page reload signs out; in the console `__oversightMock.cookies.clear()` ends the session as an expired cookie would (the next call shows the sign-in in place) and `__oversightMock.server.inject("getWall", new ApiError("unavailable", "x"))` makes a call fail. `VITE_OVERSIGHT_MOCK=1` builds hold the fixture and `check-no-fixtures --dist` says so: never deploy one.
- The package now has cancellation, typed wire errors, intent keys, `revision` tokens on the edit-like
  writes and cursor paging (`useOversightInfiniteList`), but the screens have not all adopted them yet:
  only the open-a-case and new-request sheets use an intent key, no sheet sends a `revision` yet (the
  pack publication sheet handles `aborted` from its own token), and the lists still ask for a bigger
  `limit` (`useListPaging`, 100 at most) instead of a cursor. Later waves sweep them.
- Added chains and connections (`components/settings/add-chain-sheet.tsx`, `add-connection-sheet.tsx`) are the demo's: a chain is a list of 2 to 6 steps and the rule that N steps need N different people, kept and shown beside the built-in six; a connection is asked and the package's clock answers it (`asked`, then `connected`, `failing` or `expired`, and `testConnection`: spec section 10.3), but the card still says Not connected and the day it was asked. No other system is called. A chain can govern a real action in the package (`governs`, the approvals engine: `docs/specs/oversight-api.md` section 9), but the Add a chain sheet has no `governs` choice and the demo runs with governing off. The Alert rules sheet (Alerts button) and Compare versions (Standards) still draw the rules and the compare read only.

- **Approvals engine, alert rule editing and compare: the contract is built, the screens are not.** The package now has the generic engine (`listApprovalRules`, `listApprovals`, `getApproval`, `decideApproval` (a step-up call), `withdrawApproval`; hooks `useApprovalRules`, `useApprovalInbox`, `useApprovalInboxPages`, `useApproval`, `useDecideApproval`, `useWithdrawApproval`; `isPendingApproval`): a governed write (`issueCaseStep`, `approveRequest`, `saveStandardChange`, `requestPackPublication`) answers `pending_approval { approvalId }` and applies nothing until the last approver says yes, once, with the audit lines; a case lists `pendingSteps`. It is off in the demo (`getDemoApprovals` / `setDemoApprovals`, `FixtureOptions.approvalsEnforced`), so no screen changes. **What the screens still lack:** the approvals inbox (`listApprovals({ scope: "mine" })`) with the decision sheet and the rail badge; the `pending_approval` state on the case page and in the open-a-case, issue-step, request, standards and pack sheets (they ignore the answer: with governing on they would say done); the `governs` choice in the Add a chain sheet and the rules list; the demo menu's switch; the alert rules editor (`saveAlertRule`, `previewAlertRule`: threshold, on or off, audience, the banded 30-day preview) and the Compare versions sheet's grace, measure and verifier columns (`differs`); and the conflict sheets (no sheet sends a `revision` or handles `aborted` / `stale_revision` yet, the approvals' decisions included).

- An approved request waits for the academy: `approveRequest` moves it to `awaiting_academy` (`answerBy`), as the contract says, and the academy side's `shareRequest` / `refuseRequest` move it on. The request page's toast says so (`oversight.request.approved`); to read the record in the demo, sign the academy side in as that academy's owner and share it (the old shortcut that shared it at once is gone).

- **Operations wave (spec section 10): the contract, fixture, hooks and tests are built, the screens are not.** The package now has: the call state machine (`getCallDesk` with the queue, the call in hand, availability and the provider's status; `answerCall`, `endCall`, `setAgentAvailability`; logs take a `callId`), API keys (`listApiKeys`, `createApiKey` with the secret once, `revokeApiKey`, `rotateApiKey`; the map's exchange links name a key instead of a placeholder), the directory connection (`getDirectoryConnection`, `saveDirectoryConnection`, typed `runSignInTest` steps, `getProvisioningStatus`, `runProvisioningSync`), connection states and `testConnection`, the boundary import job (`startBoundaryImport`, `getBoundaryImport`, `applyBoundaryImport`, `discardBoundaryImport`), the registration intake (`startRegistration`, `listApplications`, `getApplication`, `decideApplication`, `requestMoreInformation`; an approved application is a counted register entry), the academy's own appeal (`listPortalCases`, `fileAppealAsAcademy`, `getPortalAppeal`) and typed report refusals, Assistant runs (`startAssistantRun`, `getAssistantRun`, `stopAssistantRun`) and live data (`getLiveStatus`, `listChanges`, hooks `useLiveStatus`, `useChanges`). **What the screens still lack:** the call desk reads the old `desk.call` and shows no ringing, missed, wrap-up, availability or provider-down state; the connections page has no states or Test button; the sign-in settings page has no directory form, typed test or provisioning panel; there is no API keys page and the map rules page shows no key state; the boundaries page uses the older inspect/import pair; "Add an academy" is the old sheet (deprecated `addAcademy`) and there is no applications list, page or decision sheet; the portal has no cases list, appeal form or typed field errors; the Assistant panel waits for one answer (no streaming, Stop or refusal state); nothing mounts `useChanges` or `useLiveStatus`. The `academy-side` screens stay in Oversight for now; the portal signs in through the academy's own Academorix sign-in (hand-off). The telephony vendor is undecided: the desk and its contract are vendor-neutral.

- Every list and figure screen's Export (`components/export-menu.tsx`: register, overview, national view, compare, corrective actions, safeguarding, rulebook, officials and roles, approval chains) records one line in the exports log and one in the audit log through `recordReportExport`, then saves a CSV sample made on the device from what the screen shows (a cut or banded figure stays cut or banded; the safeguarding file is counts and times only). The server makes no file. The overview's Bands chart has its own menu (`components/figure-menu.tsx`: show as table, open the academies, download as CSV recorded as `export_bands`, how it is worked out).

- Only English and Arabic are written; the other thirteen languages of the profile (both sample
  authorities list all fifteen) show English until the translation run adds their catalogues and
  they reach 90% coverage, then they appear in the picker marked Beta. Until then every screen
  works in all fifteen (direction, type, digits, dates, plurals) with English words, as the dev flag
  shows. A name the authority entered only in English and Arabic is shown in Arabic for Urdu and
  Persian and in English for the rest. Chips in a row keep their one height (28 px) and end in an
  ellipsis (the full words in the chip's title) when a long translation does not fit; a picker's
  chosen value does the same. Map place names stay in the tile provider's Latin script.
- Map tiles are CARTO's public styles, a placeholder until self-hosted tiles in the authority's
  data region. Place names on the map are the tile provider's and stay in Latin script.
- The brand is the sample authorities' colour, heading face and initials, edited in Settings with
  a live preview. The logo is a sample: a chosen SVG or PNG (light, dark, tab icon) is drawn by the page from
  its own memory in the preview, the email and the report letterhead, and the draft keeps only its name and
  size (nothing is uploaded or stored), so the mark is the one to three letters again after a reload until the
  file is chosen again; emails and PDF letterheads are drawn only as previews.
- Settings is one window over the page (`?settings=<section>`, `components/settings/window.tsx`),
  opened from the rail foot and the account menu, never a rail section. Officials and roles,
  approvals and the audit log read the server's answers; sign-in and directory, connections and
  boundaries run on the fixture: no real directory, other system or file reader exists (a chosen
  GeoJSON or shapefile is read by name and size, the sample findings are the fixture's). The
  auditor's start page is `/audit`.
- **Sign-in, session and step-up: the contract is built, the screens are not.** The package now has
  the whole AUTH contract with a fixture that keeps its rules (`docs/specs/oversight-api.md` 7.8):
  `session.auth` (method, absolute and idle ends, `serverNow`, step-up window, device), `extendSession`,
  `signOutEverywhere`, `listMySessions` / `revokeSession`, `beginSignIn` / `completeSignIn` with the typed
  `AuthStep` (redirect, passkey, code, second factor, locked, expired or used invitation, unknown host,
  not an official, SSO failed), passkeys (`beginPasskeyAuthentication` and friends, registration, list,
  remove), `getInvitation` / `acceptInvitation` / `requestNewInvitation`, `beginStepUp` / `completeStepUp`
  with `reauth_required` on the writes that need it, `getPortalSession` and the portal's hand-off from the
  academy's own sign-in, `getAuthorityByHost`; hooks `useSessionExpiry`, `useExtendSession`,
  `useBeginSignIn` and the rest, and `isUnauthenticated` / `authStepFromError` / `isReauthRequired`.
  **What the screens still lack** (a later wave builds them): `screens/sign-in.tsx` is still the sample
  official's button on `startSignIn` and draws only "We couldn't sign you in"; there is no
  `/auth/callback` route, no passkey or code or second-factor step, no locked, expired-invitation,
  used-invitation or unknown-host page, no invitation page (`/invitation/:token`); no "Your session
  ends in 2 minutes" notice and no keep-alive on activity (`useSessionExpiry`, `useExtendSession` exist,
  nothing mounts them); the query client has **no default `onError`** that asks `isUnauthenticated(e)` and
  refreshes the session, so a 401 mid-session still shows as a failed read; no sheet handles
  `reauth_required` (`reauthPurpose(e)`, `useBeginStepUp`, `useCompleteStepUp`), so a real server's first
  stale step-up would fail a write; no account page for devices (`useMySessions`, sign out everywhere)
  or passkeys; the portal's screens (`/portal/*`) still open as the sample owner and never call
  `beginPortalSignIn`; the demo menu has no control for `setDemoAuth` (age the step-up, shorten the
  session, end it from another device) and the demo never shows `reauth_required` by itself (every
  demo sign-in counts as just verified until a screen completes a step-up). `startSignIn`,
  `startEmailSignIn` and `redeemBetaCode` still sign the sample official in without the steps.
- The wall is drawn for 1920 × 1080. A screen between 1280 and 1700 px wide (a laptop) shows the same picture 1248 px tall and scrolls; under 1280 px wide it becomes a page that scrolls. The offices' band counts are printed under the map (`components/map/office-key.tsx`), never over it, and every list shows whole rows only. Marks keep clear of each other (`spreadMarks` in `components/map/oversight-map.tsx`: rings and pins slide to the nearest free place, a name that would sit under a mark gives way and comes back on hover or focus); no mark is ever hidden.
- The register's rows can be selected (a bulk bar: Compare up to four, Plan visits one academy after another through the plan sheet), and "Add an academy" adds a sample applicant for the demo only: it joins the register's list and head, has an overview page and a drawer, and its scorecard, people, facilities and shared records do not exist; the overview, map and national view do not count it.
- Appeals (`/cases/:caseId/appeal`), the enforcement ladder (`/cases/ladder`), Participation with its
  pathway view (`/participation`), the referral hand-off (`/safeguarding/referral`) and the call
  centre's desk (`/calls`) run on the fixture. The academy's portal does not exist (`fileAppeal` stands
  in for it), a passkey is a recorded choice, the federation's registration system is a link to an
  invented address, and the call centre has no telephony: its open call is always open. A committee
  member opens an appeal without the cases section; no inbox leads them there yet.
- Sign-in has no digit code screen yet: the only code field in use is the beta's invitation code (`/beta`), which wears the shared code field. The same field is what the e-mailed code and the second factor (`AuthStep` `code` and `second_factor_required`) will use.
- Reports: every card of `/reports` opens as its own page (`/reports/:reportId`, the minister's at `/reports/minister`) drawn from `getReport`; printing records an export first, a CSV is made on the device from the screen's own cells, there is no spreadsheet. "Schedule a report" (`components/report-schedule-sheet.tsx`) writes a schedule to the fixture state: nothing is ever sent, and the demo's reset clears every one.
- Alert rules' editing is built in the package (`saveAlertRule`, `previewAlertRule`); the Alert rules button still opens a read-only sheet of the rules (no editor, no preview, no conflict sheet).
- The top bar's search (`components/command-search.tsx`, HeroUI Pro Command over its own scrim, Command K or
  Ctrl K, Escape closes) searches academies by name, place or licence number from the register (read only,
  inside reach) and lists the rail's pages. It finds no person, and what is typed is not kept. A requirement
  opens as a drawer (`?drawer=requirement:<id>`, from the academy's requirements and from the standard page,
  at most three deep); its reminder is a recorded demo write. The map rules page (`/standards/maps`, from the
  map's layers and Settings, Boundaries) is the server's rules as a reference: its exchange links are samples
  with a placeholder key, and the tiles still come from the public style service named in
  `src/lib/map-config.ts`.
- "Contact the academy's lead" (an overdue triage on Safeguarding, the safeguarding role only) opens a message drafted from the alert's own times and hours over; counts and times only, no field to write a name. In the demo nothing is sent: the fixture keeps who sent it and when, and the alert then says "Lead contacted at …" until Reset demo data.
- "Ask for a location" (an academy with no branch location, in an area's drawer) is recorded by the fixture (who and when) and the academy's row says so until Reset demo data; the academy's portal does not list the ask.
- "Draw an area" on the coverage layer is drawn with a pointer (press and drag; touch works, the map does not pan meanwhile, Escape stops). It is a sample of the board's freehand tool: the server names the places inside the line and its size, nothing is kept, and the keyboard's way to choose places is the list's ticks.
- Documents are never opened as files: an academy's document opens through a recorded signed link that the fixture only answers (no file reader exists). The legal channel of a refused request records a reference and sends nothing.
- The inspector's tablet and app (`/inspections/:id/checklist`, `/inspector`) run on the fixture:
  there is no camera (a photo is the file name of a place, checked by the fixture for a person),
  no storage on the device (the offline switch in the app's Account tab is kept by the fixture)
  and no Face ID (the sign-off is a button). The quick note of board CcInspectorPhone (`/inspector/note`: an academy picker over the inspector's own visits, a note of up to 500 characters, one photo of a place checked like every photo of a visit) is built; its notes list under the Findings tab, and offline they wait in the Outbox. The tab bar keeps the four tabs of board CcInspectorApp (Visits, Findings, Outbox, Account) in the glass capsule of CcInspectorPhone; that board's own set (Today, Visits, Notes, More) is a question for the design lane.
- The beta pages (`/beta`, `/beta/request`, `/beta/invitation`), the pilot set-up (`/pilot/setup/:step`),
  the plan (Settings, "Plan and contract"; `/pricing` opens it), the academy's side (`/academy-side/*`, sample
  pages of the academy's own console signed in as a sample owner chosen from the demo's list) and the import
  API guide (`/portal/api`) run on the fixture: no code is sent anywhere, a file chosen on the device is only
  its name, the passkey step is a button, and the PDF of the pilot report does not exist (`docs/specs/oversight-api.md`
  section 5). The beta gate is a demo flag, off until the demo menu switches it on.
- "Connection lost" is a demo-menu state (`connectionLost`): the wall answers `stale` from 16:35 and says so; Reset demo data clears it. No real network is cut.
- **Files, exports and sends: the package is production-shaped, the screens have not moved yet.** The package now has the
  signed upload protocol (`createUpload`, `completeUpload`, `getFile`, `createDownload`, `deleteFile`; `useOversightUpload`),
  server-made export jobs (`requestExport`, `getExport`, `createExportDownload`, `cancelExport`; `useExportJob`), delivery
  state on report runs, requirement reminders and invitations (`listScheduledRuns`, `retryDelivery`, `scheduleReport({ sendNow })`)
  and `openRequestView` as the write it is (`docs/specs/oversight-api.md` section 8). What this closes in the contract and
  fixture: files carry bytes and a scan, a facility photo that shows a person is refused by the server, an export is built from
  the rows the screen shows with the suppression rules and a guard, and a send has a state. What the screens still lack and a
  later wave builds: every Export still saves a CSV made on the device and records it with `recordReportExport` (deprecated),
  report pages still print with `window.print()`; the logo slots, the boundary import, the appeal documents, the inspector's
  photo and quick note, the academy's document and finding photo and the portal CSV still send a file name (`fileName`,
  `photo`, `documents`), not a `fileId`; `/requests/:id/view` still reads `getRequestView` (a GET that writes the opening); the
  schedule sheet and the reminder and invitation screens show no delivery state, retry button or "send the first copy now";
  the DropZone states (type and size first, progress, scan, "Try again", ui.md 5g.6) are not drawn; an evidence or academy
  document still opens as a sample page (no viewer for the signed link); the crest is still a path under `/crests`, not a
  signed URL; a sensitive export's step-up (`reauth_required`) is documented, not enforced.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Sample officials and academies | `@academorix/oversight-api/fixture` | invented; no real person, academy or authority |
| Pictures of the sample adults | `public/people/` (eight cropped portraits of the fictional cast, each one person's; twelve drawn characters of the brand set, given to people without a portrait from their stable id) | generated or drawn; no real person, no child. Loaded from the app's own address only |
| Children | nowhere | counts only |
| A shared record of a named record request (sample; a child is a reference such as `ATH-•••• 7731`, adults of the academy by name) | memory of the open `/requests/:id/view` screen only | never cached (`gcTime: 0` on the read, and the write that opens it, `useOpenRequestView`, is withheld from the mutation cache), never copied into other state, not printed; every opening is logged by the server |
| Questions typed to the Assistant | memory of the signed-in shell only (`src/lib/assistant.tsx`), so the docked panel keeps its conversation from page to page | sent to `askAssistant`; never stored; gone on reload, sign-out or a change of official. A draft's text as the official edited it lives in the open panel only and goes to `sendAssistantDraft` on their yes; the demo keeps only that the draft was sent, never its text |
| Public register pages (`/register`, `/register/:slug`) | nowhere beyond the open page | level A only: no score, no number about children or staff, no person's name; no session, nothing is submitted |
| The portal's quarterly report (`/portal/report`): counts by age band and gender, staff and incident counts, the owner's typed name as signer | memory of the open form until sent; then the fixture's demo state | counts only, never a child's name; the server refuses anything that looks like a name; the authority's view of it is suppressed on receipt |
| Reports as documents and their schedules (`/reports/:reportId`, the schedule sheet) | the open page's memory; a schedule (report, cadence, recipients as sample officials, format, editions) in the fixture's demo state | counts only: a figure about children is a suppressed `Count` / `Rate`, safety is counts and times, a report about staff counts adults and the named record is asked for through a request; no child is named. A schedule sends nothing; cleared by "Reset demo data" |
| Uploaded files (brand logos, evidence and appeal documents, facility photos, boundary files, the portal's CSV) and export files | the fixture's object store (memory of the open page; metadata in the demo state, bytes lost on reload); signed URLs only (15 minutes up, 5 minutes down), never a public URL | no child, no named person: a facility photo that shows or is tagged as showing a person is refused (`photo_refused`); an export is cut and suppressed as the screen is and holds no reference to a child; files are kept 24 hours (exports) and cleared by "Reset demo data" |
| Demo state, language, light or dark | browser `localStorage` (`academorix.oversight.*`) | fake ids and preferences only |
