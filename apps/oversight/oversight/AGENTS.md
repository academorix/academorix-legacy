# apps/oversight/oversight — agent guide

Read `apps/academorix/docs/src/internal/standards/ui.md`, `apps/academorix/docs/src/internal/specs/oversight-api.md` and the package guide
(`packages/oversight/api/AGENTS.md`) first. The screens are drawn on the design canvas
"Academorix command centre"; never invent a pattern that is not on the canvas or in `ui.md`.

1. **Screens use hooks from `@academorix/oversight-api/react` only.** Never an adapter, never
   `fetch`. Only `src/functions/backend.function.ts` imports the fixture and HTTP adapters
   (`scripts/check-no-fixtures.mjs`).
1a. **Writes in a form use the form's intent key.** A sheet or page with a form calls `useIntentKey()`
    where the form mounts and passes `mutate(input, { intentKey })` (see `components/case-open-sheet.tsx`
    and `components/request-sheet.tsx`), so a retry after a network failure replays the first attempt
    instead of duplicating it. An edit of a record that more than one official can change sends the
    `revision` its read carried and treats `aborted` as "reload and decide again". A cancelled call
    (`isCancelled`) is never shown as an error.
1b. **An edit of a shared record uses the one conflict guard** (`components/conflict-guard.tsx`, rules in
    `lib/conflict.ts`, tested). `useEditGuard({ revision, reload, intent })` keeps the revision the person SAW (never the
    one a background read brought in), `guard.field` goes into the write's input, `guard.failed(error)` answers true for
    `aborted` / `stale_revision` (say nothing else), `guard.notice` is "This changed while you were editing" (first child of
    the sheet; what was typed stays in the sheet's own state; "Load the current version" asks the record again, takes its
    revision and renews the intent key), `guard.changed` disables the save, and `guard.saved(answer.revision)` moves the
    baseline after the form's own write. A governed write (`isPendingApproval(answer)`, from the package root) shows
    `ApprovalSent` ("Sent for approval", `components/approval-kit.tsx`), never "done".
2. **Never compute privacy or permission.** Print `Count`, `Rate` and `BandedCount` through
   `CountValue`, `RateValue` and `usePrivacyText`. Hide by `session.can.*` and row flags, never by
   the role name.
3. **Officials never see a child's name.** A named record appears only inside an approved request
   view. Safeguarding appears as counts and times. An adult (an official, an academy's staff) is
   drawn with the ONE shared avatar (`components/person-avatar.tsx`: `PersonAvatar` / `PersonLine`,
   a local copy of the console's RoleAvatar pattern, to be replaced by the shared UI kit; never
   import from apps/academorix/console, and no screen draws a face of its own). The server sends every named
   adult a `picture` with a stable id (`seed`): the approved official photo (`kind: "photo"`, the
   only picture with the verified mark) or `kind: "drawn"`, and the app draws the character that
   seed gives (`characterIndex(seed)` from the package, one of the twelve in `public/people`).
   Same person, same face on every screen; the demo's world spreads the seeds of one list so two
   neighbours differ while the pool allows. A portrait is never lent to another person and a face
   is never invented for a named person who has one on a board. Initials show only when no
   picture was sent or no image loads, never a grey circle or a glyph.
   An authority or an academy is an organisation and keeps its initials tile (`OrgTile`). A
   child never has a picture.
   Left as it is on purpose (CTO, 27 Nov): the products' rule that a person never gets initials and
   that every letter comes from the one shared `initialsOf` (`@academorix/ui/names`) does not reach
   Oversight yet; its own `initialsOf` copies (`components/person-avatar.tsx`,
   `screens/visit-checklist.tsx`, `oversight-api` `reach.ts`) and the initials fallback above stay
   until Oversight moves onto the shared kit (`PersonAvatar` in `@academorix/ui`).
4. **No jurisdiction's word in a screen or in the catalogue.** No country, kind of area, national
   identity scheme, currency, emergency number, and no "licence", "inspection", "case", "warning"
   or band word written out: use the values `useI18n().t` fills in (`{licence}`, `{Inspections}`,
   `{unit}`, `{area}`, `{minCount}`), `useI18n().band()`, and `useNames()` for the authority's own
   area and office names (`scripts/check-strings.mjs`).
5. **Every string through the catalogue** (`oversight.*`; English and Arabic are written with the
   code, the other thirteen languages are produced by the translation run: a new key is added to
   `en` and `ar` only); dates and numbers through `useFmt()`. Logical `ms-` / `pe-` classes;
   geography never mirrors.
5-bis. **The strings load in two parts** (ACA-836; the console's mechanism, `@academorix/i18n/strings`): the core
   (`shell`, 11 KiB gzip in English) holds the keys the files `main.tsx` reaches by static imports name (the
   sign-in page, the frame, the public pages, the words an authority's terms are built from); the rest holds every
   other key. English's core is preloaded by `index.html`; every lazy module that reads the rest has its `import()`
   rewritten by `src/build/catalogue-strings.plugin.ts` to resolve only once the rest is in (English and the active
   language), so a lazy screen suspends behind its own skeleton and never paints a raw key or shifts. A screen
   needs nothing for this: write a key as a literal (or a template with a literal head, `oversight.role.${role}`)
   so the scan sees it; a key it cannot see shows nothing and asks for every part (`OversightI18n`'s
   `missingText`). Never import a catalogue file, `virtual:oversight-ns/*` or `import.meta.glob` a catalogue in a
   screen: read words through `useT()`. `scripts`-side: `check oversight-bundle-budget` reports initial, total and
   "per user" (app code + English + the worst other language; every language stays in the total).
5a. **Fifteen languages** (en, ar, hi, ur, bn, ml, fil, fa, ru, zh-Hans, fr, es, pt-BR, de, tr; the
    landing page's and the console's list). One registry, `src/functions/locales.function.ts`: code, own-script
    name (never a flag), direction (ar, ur, fa run right to left), script, Beta flag (every language
    but en and ar), type family. A screen never writes `locale === "ar"`: it reads `useI18n().dir`
    or the registry. A language is offered (`useOfferedLocales`) when the authority's profile lists
    it AND its catalogue covers 90% of English (`packages/figentra/i18n/assets/lang/oversight-coverage.json`,
    generated); a catalogue may hold any part of English's keys and the rest shows English, never a
    raw key. One shared picker (`components/language-picker.tsx`: the Beta chip with "Translated,
    being read by native speakers") serves the sign-in and public headers, the account menu and the
    demo menu. Digits are Latin and dates Gregorian in every language (React Aria's tag too);
    a name the authority keeps in its languages is read with `useI18n().text` (own value, else
    Arabic for ur and fa, else English). Type per script is `src/styles/styles-languages.css` with the faces
    in `public/fonts/kit-scripts.css`. Text grows 30 to 40% (de, ru, ml): a catalogue label wraps
    (`wrap-break-word`), never `truncate`; names, figures and codes may still end in an ellipsis.
    QA: `VITE_OVERSIGHT_ALL_LOCALES=1` (or, on a dev server only, `academorix.oversight.allLocales=1`
    in localStorage) offers all fifteen and the pseudo-locales en-XA (accented, padded) and ar-XB
    (right to left). How to add a language: `apps/academorix/docs/src/internal/standards/oversight-languages.md`.
6. **Brand:** the authority's colour and heading face only (`src/components/brand/brand.tsx`). A brand
   reaches the band, the active page's mark, main buttons, links and page titles: after the
   theme engine runs, every token but `--accent*`, `--link`, `--mark`, `--keyline` and
   `--font-display` is taken off again. Surfaces, text, lines, status chips, privacy marks, the
   focus ring, map data colours and the Assistant's mark keep the Academorix colours in every
   brand. A data mark (a bar, ring, line, chart series or progress) takes the authority's colour
   (`--mark`, `bg-mark`) or its band's status colour, never the Academorix lime. Words on the brand colour use `text-accent-foreground`; a tile on it uses
   `OrgTile tone="brand-reversed"`. "Powered by Academorix Oversight" sits at the foot of
   the rail, the sign-in panel and public pages, never in the band.
7. **The strip** (`components/environment-strip.tsx`) says "Beta preview · sample data" on every screen of a demo
   build, and, in any build, "Preview environment · test data only" where the server's answer names the
   environment `beta` (a production server never does). A production build has no demo strip.
8. **Navigation** lives in `src/functions/nav.function.ts` and follows board CcRail: one unnamed group (Command
   centre, Overview, Academies, Map, Alerts), Work, Insight; a role's own start page (call centre,
   auditor, national view) comes first. A section without a built screen is not listed, nothing is
   listed twice, each item shows its count from the session (hot with the words "serious" when one
   is), and the Assistant opens from the top bar, never from the rail.
9. **Maps** use `LazyOversightMap`; tile style URLs only in `src/functions/map-config.function.ts`. Heat maps come
   from aggregated hexagons in a response, never from points for people. Every map has the same
   controls, alive pins and selected state (rule 15); `/map` is a work surface.
10. **Nothing loads from another address** except the map's tile origins (`MAP_TILE_ORIGINS`) and, for the bytes of a
    file (a signed URL) and published crests, the object store's origin (`OBJECT_STORE_ORIGIN`). The Worker builds the
    Content-Security-Policy from those bindings (`src/worker/headers.ts`; `public/_headers` is the static-only fallback):
    no inline script (the before-paint script is `public/boot.js`), no other host. A new outside host is a binding
    and a line in the README's "Production mode", or not used.
10a. **Files and exports.** A file a person sends is `FileUpload` and the write names it by `fileId`; a file the
    server makes is an export job (`useExportRun`); a stored file opens through a link asked for on the press
    (`useSignedLink` / `OpenFileButton`: new tab, `noopener`, never cached, a new link per press). No screen builds a
    file, calls `fetch`, keeps a URL or reads a name out of a file; a file's name or column is never echoed back from a
    refusal (`lib/portal-import.ts`). A refused write is said in the catalogue's words (`lib/write-failure.ts`).
11. **Numbers inside a message** come from the formatter too: `{thousand}` and `{minCount}` are
    filled in by `useI18n`; never write "1,000" or "6" into a catalogue message.
12. **Deploy is prepared, not done.** `wrangler.jsonc` has the authority-host Worker (`worker/`, README "The
    authority host"): bindings are names only, no secret value is ever written in a file. The Worker's
    handler functions are pure and tested under Node (`src/worker/__tests__/worker.test.ts`); the page calls only its own
    origin (`/api`). The build lane wires CI and deploys (`README.md`). A page never holds a session token:
    the cookie is HttpOnly and the three device calls are answered by the Worker without tokens.
12b. **Demo and production are one flag** (`VITE_OVERSIGHT_MODE`, `src/functions/mode.function.ts`, README "Production mode"). The demo's
    own screens (the Demo menu, the invitation-code page, the sample sign-in, the academy's side as a sample owner) are
    reached only by a dynamic `import()` inside an `isDemo` branch of `app.tsx` or `components/app-shell.tsx`, and the
    only file that names them otherwise is `scripts/check-no-fixtures.mjs`. A screen reads `isDemo` from `lib/mode.ts`
    and never keeps a copy of it, and never writes a demo word of its own: a message that reads differently in
    production is the catalogue key `X` with a second wording `X@production` in both languages
    (`scripts/mode-catalogue.mjs`), and a demo-only message lives under `oversight.demo.*`. The configuration is read
    once in `lib/config.ts` (public values only; a key in an address is refused); a screen never reads `import.meta.env`.
12a. **Two modes of the e2e** (`tests/e2e-auth`): MOCK (a stand-in for identity) and LIVE (the sign-in session's
    instance); a report says which assertion ran where and never claims LIVE for the mock. The hybrid build
    (`VITE_OVERSIGHT_MOCK_SERVICES=oversight`) is for those journeys and development only.
13. **Pages and lists use the shared console kit (`@academorix/console-kit`,
    `packages/platform/console-kit`)**: `PageShell`, `PageHeader`, `SubPageHeader` (through the
    router wrapper `components/sub-page-header.tsx`), `IconButton`, `EmptyState`, the status chips,
    `InlineHelp` / `LockedReason` / `LabelWithHelp`, `RecordPager`, the list order and the list
    parts (`ResourceTable`, `SummaryTable`, `Filters`, `LoadMoreFoot` / `PageSizePicker`, the
    column customizer, `CardRow`, `MenuButton`, the cursor-list rules and the table memory) come
    from the kit, which speaks through `ConsoleKitProvider` (mounted once in `Host` by
    `components/academies-switch/console-kit-text.tsx`, words under `oversight.kit.*`). The same
    provider lends the kit's list parts Oversight's own pieces (`ConsoleKitParts`: `ErrorState`,
    `OfflineState`, the paused `StaleLine`, `Picker`, `OverlaySheet`) and the person's density.
    Oversight keeps two thin wrappers over kit parts: `components/error-state/error-state.tsx`
    (reads the error with `functions/error-view.function.ts`, step-up and the server's wait, then
    draws the kit's `ErrorNote`) and `hooks/use-cursor-list.ts` (`useOversightInfiniteList` into the
    kit's `useCursorListView`). Every kit-console local copy has moved (ACA-1292); there is no
    `components/kit-console/` any more. Never a second copy of a kit part; never import from
    `apps/academorix/console` and never depend on `@figentra/ui`. Bring a console primitive over only when a
    screen needs it, under the same name; leave out console-only wiring (Refine, tenancy, the
    command menu) and say so in the file's head.
    - A page in the rail opens with `PageShell` (`list`, or `document` for a form or a text to
      read) and one `PageHeader`; a page with no place in the rail (an academy, a case, a
      request, a shared record, the minister's report) opens with `SubPageHeader`.
    - A fixed, read-only table (a few rows of a figure, a comparison, a chart's "Show as table") is
      `SummaryTable` (the console's name and props: `columns` of `{ id, header, cell, align }`; the kit's
      part, with the row action and phone-scroll additions). Never a raw
      `<table>` or a hand-built HeroUI `Table` (`scripts/check-console-rules.mjs`).
    - A list of records is `ResourceTable`: the page owns search, filters and sort, and reads its
      rows with `useCursorList(root, method, input, { tableId, getId })` (cursor paging over
      `useOversightInfiniteList`; the first page is the remembered "20 per page"), because every
      list is paged, filtered and sorted by the server. The foot (`LoadMoreFoot`) shows the
      server's count ("20 of 1,240"), a "Load more" button (the keyboard way on), the next page
      asked for by itself when the foot scrolls into view (five pages deep, then the button only)
      and a failed following page with "Try again" while the rows stay. A changed filter, sort or
      word is another query key, so the list starts at its first page. The header box of a list
      with selection ticks the rows loaded and the table says so ("All 20 rows loaded are
      selected. 214 match"). A header is `sortable` only when the call can order by it; never
      sort, filter or sum rows in a screen (rule 13), and never by a number about children.
      Typed search words stay in component state (debounced 250 ms), never in the address.
    - Filters of a list are one `Filters` control (count, removable chips, Clear all). On a work
      surface's toolbar it is `chips={false}`: one menu with the count, "Clear all" inside it, never a
      row of chips.
    - A table publishes its order under its `tableId` (`RECORD_LISTS` in `src/functions/drawer.function.ts`
      names the list of each kind of record); the entity drawer draws `RecordPager` from it. A
      list built another way calls `usePublishListOrder`.
    - An info icon is `InlineHelp`, a lock with a reason is `LockedReason`, an icon-only button
      is `IconButton` (its name is its tooltip), an empty list is `EmptyState`, a failed read is
      `ErrorState` (classed by the error; `QueryState` uses it).

14. **Cross-surface rules of 15 Nov (owner), swept over every screen.**
    - Every code is `components/code-field.tsx` (cells over one input; a code that arrives whole lands
      90 ms per cell (the owner's number, not a token; 0 under reduced motion), a caret in the next cell, a success wave, one shake on a wrong code, settled under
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
    - A point on a map is a button that names itself in a tooltip or card on hover and focus. On a page
      press or tap opens its drawer (a tap shows the card first); on a work surface it chooses the
      point and its details open in the aside (rule 15).

15. **Work surfaces** (owner, 16 Nov 2026, `UI-STANDARD-NOTICE.md` "the work-surface layout", W1 to W12;
    `ui.md` 5f). A route that is one surface people work on is laid out by `components/work-surface/`
    and nothing else: the rail folds to icons on entry and gives the person's own state back on
    leaving (`rail-fold.tsx`; hover, focus or the top bar's menu button open it over the content, "Keep
    the menu open" pins it for work surfaces only); no page header (the breadcrumb says the place, the
    views sit in the top bar through `TopBarView`); one 48 px toolbar over the surface with panel
    toggles that are icon buttons (never the primary), one Filters menu, the mode switch and a More
    menu; two docked panels that push the surface (`WorkSurfaceLayout`, `DockedPanel`: sidebar 320,
    280 to 420; aside 360, 320 to 480; 200 ms in the `snap` token; the surface keeps 640 px, so
    opening one closes the other when both do not fit; remembered per person and kind of page in
    `localStorage`, numbers and flags only); the map fills the rest edge to edge; on a phone or a narrow
    tablet (under 920 px) the surface is the whole screen and the list, the layers and the details
    share one bottom sheet (peek, half, full). The rules are pure functions in `lib/work-surface.ts`
    (tested in `work-surface.test.ts`): panel sizes and the 640 px rule, what is remembered, what a press
    selects, which marks pulse (twelve in view at most), the staggered arrival (600 ms in all), the
    shared hover key of a list row and its mark.
    - **Details open in the aside, never in a dialog or a route drawer.** What is chosen is in the
      address (`?sel=academy:<id>`, `cell:<id>`, `gap:<id>` ...). While a work surface is on screen it
      registers with `lib/surface-selection.ts` and `useDrawers().open` hands it a record of the map
      (academy, area, office, inspection), so links, the search, the Assistant and the links inside the
      details all end in the aside; a case, an alert or a request keeps its drawer. Escape clears the
      choice. `?drawer=` for a map record in the address is moved into `?sel=` on load.
    - **Every mark is a button** that chooses it: a pin, a ring, a cell, a place outside the venues' reach,
      a venue, a zone. An office's ring also flies in so it splits into its areas; an area's ring lists its
      academies in the aside. Hovering a list row lights its mark and the other way round
      (`work-surface/hover.tsx`); choosing a row flies to the mark. The sidebar is the keyboard and
      screen-reader twin of the map.
    - **Alive marks:** pins scale in once per load (never on a pan); zooming splits and merges rings with
      motion (both zooms' rings stay in the page, the other one `data-hidden` and inert); a ring's count
      ticks when it changes; a branch below standard (and a ring holding one) carries a 2 s ring pulse, the
      only loop; hover and focus give an accent glow ring and the card; chosen is a solid accent ring, a
      larger mark, its name shown and the rest desaturated (not faded: contrast stays). The stylesheet is
      `.oversight-map [data-mark]` in `styles.css`; reduced motion switches off arrival, flight and pulse.
    - **Controls** (`work-surface/map-controls.tsx`, on every map but the wall): bottom end corner, one stack of
      40 px buttons with tooltips (zoom in and out, locate, fit everything in my reach, reset north and tilt
      only while turned); locate asks the browser once, centres the map and keeps nothing; refused or
      unavailable it fits to reach and says so. The wheel zooms on a work surface; a map inside a page needs
      Ctrl or Command (MapLibre `cooperativeGestures`). One-line legend, scale and attribution at the bottom
      start corner. No full-screen button.
    - **Hand-built parts and why:** the docked panels and their splitter (HeroUI Pro `Resizable` sizes in
      percentages and collapses by dragging; the rule needs pixel limits, a 640 px veto, an animated open and
      close and a remembered width; chosen by design, not trialled); the rail's overlay slot (Pro's Sidebar
      only pushes); the bottom sheet (Pro's Sheet is a modal with a scrim and the map stays in reach here);
      the control buttons' names (Pro's locate and compass controls have English-only labels). Used from
      HeroUI Pro: `Map` (root, markers, tooltips, controls group and buttons), `Sidebar` (the rail),
      `AppLayout`, `Segment`; from HeroUI: `Tabs`, `Tooltip`, `Dropdown`, `Popover`, `Slider`.
    - **Which Oversight routes are work surfaces** (decided from what each route is):

      | Route | Work surface? | Why, and what applies |
      | --- | --- | --- |
      | `/map` (pins, heat map, coverage and the draw tool) | Yes | one map people work on: the whole layout |
      | National view `/national` | No | KPIs, tables and a by-office list; it holds no map, so it is a dashboard |
      | Command centre `/` | No (a map component) | a dashboard of counters, feeds and a map beside them: controls and alive pins only (W8, W9) |
      | The wall `/wall` | Separate big-screen mode | no pointer, no rail, 1920 x 1080: fills the screen and its pins arrive once; no panels, no controls, no selection (it has no pointer) |
      | Inspection routes `/inspections/route` | No (a map component) | a list of routes with a map beside it: the work is reading the routes; controls and alive pins only |
      | Public register, a public academy, an academy's licence tab | No (a map component) | a small map inside a page: controls, `Ctrl`/`Command` + wheel, alive pins |
      | Inspections calendar, cases, alerts, standards, reports, settings, forms | No | lists, forms, settings and a calendar that is a view of a list page keep the page layout |
      | Inspector app, tablet checklist | No | a phone-frame app, not a map |

16. **Workflow screens built on the contract's state machines** (everything is a contract call through a hook; a screen
    never polls with its own timer except where the hook has no pace, and never decides what the server decides).
    - **Live feed** (`components/live-feed.tsx`, mounted once in `InShell`): one change feed (`useChanges`, the
      server's pace, doubling while it cannot be asked, paused in a hidden tab) refreshes the rail counts and every
      list a change names; one status read (`useLiveStatus`) gives the top bar's word (live, delayed, offline) and the
      "as of" chip (`LiveAsOf surface=...`) on alerts, requests, cases, evidence and the call desk. A screen reads
      `useLiveSurface`; it never starts a second feed. Rules: `lib/live.ts` (tested).
    - **Alert rules** (`components/alert-rules-sheet.tsx`, `lib/alert-rules.ts`): one rule edited at a time, the
      switch, the threshold with the contract's range and step, the audience among `audienceOptions`, statutory
      locks with the server's reason, the 30-day banded preview before saving, `revision` and intent key, stale
      handled, "counts from the next nightly run" said. The server decides every value.
    - **Call desk** (`/calls`, `components/call-desk.tsx`, `lib/call-desk.ts`): provider banner, the agent's
      choice of available, away or offline (busy is the server's and shows its hint instead), queue with Answer,
      open call with its timer and End call (outcome) and, behind it, the server's count of waiting calls with
      how long the oldest has rung (`waiting`), wrap-up, recent calls; every log made while a call is open or
      wrapping carries its `callId`. A safety call is a time and a count only.
    - **Registration** (`/academies/applications`, `/academies/applications/:id`): "Start a registration" replaces
      "Add an academy" and reads `getRegistrationOptions` (areas, sports, how the academy reports, name length; the
      optional `reportsThrough` is the portal when left empty); the application page asks for more information or
      decides (reason, step-up, `revision`); an approved one links to its register entry. Rules: `lib/applications.ts`.
    - **Reports**: scheduling carries `sendNow`; the schedule sheet also changes a schedule that exists
      (`?sheet=report-schedule&ref=<scheduleId>`, `updateReportSchedule` on the revision it opened on, the shared
      conflict guard); recipients are officials, everyone in a role or a shared mailbox at the authority's domains
      (`components/report-recipients.tsx`, rules in `lib/report-recipients.ts`: the server names the refused one as
      `recipients.<place>`); a schedule's row menu has Change the schedule, Send it now (`sendReportNow`, confirmed,
      lands on that schedule's sent reports), See its sends and Remove. "Sent reports" (`/reports?view=runs`) lists
      each run with a delivery per message and Retry for a failed one (`lib/deliveries.ts`); the exports log shows
      each export job's state and a Download for a ready file.
    - **Approvals on lists**: a row an approval waits on shows the "Waiting for approval" chip (cases, requests and the
      register, from `CaseRow.approvalPending`, `RequestRow.pendingApprovalId`, `RegisterRow.approvalPending`); the case,
      request and standard pages link to their own approval (`pendingApprovalId`, `ApprovalPendingNotice`) and the inbox's
      state tabs show the server's `counts.states`.
    - **Portal**: `/portal/cases` (cases, window, "File an appeal" with documents over `FileUpload`) and
      `/portal/cases/:caseId/appeal` (the academy's own view; never the committee). Rules: `lib/portal-cases.ts`.
    - **Assistant**: a question is a run (`startAssistantRun`); blocks show as they arrive, Stop keeps what was written,
      a refusal arrives whole, a rate limit is counted down, a failed run asks again, a lost connection reconnects
      (`lib/assistant-run.ts`). `askAssistant` is not used.

17. **States: one behaviour for every data view** (ui.md 5g.7; rules in `lib/error-view.ts`, `lib/network.ts`,
    `lib/countdown.ts`, `lib/failure-message.ts`, `lib/failure-bus.ts`, `lib/replay.ts`, all tested). A screen never makes
    up a state of its own:
    - **Reading a failure.** `errorViewOf(error)` is the one reading of a failed call (duck-typed: `code`, `reason`, `kind`,
      `retryAfterSeconds`, `requestId`): the category the state is drawn as, its one next step (retry, reload, step-up,
      wait, none) and the server's request id. `ErrorState` draws it; `LoadError error={q.error}` and `QueryState` use
      it, so a failed read says no access, "Not available" (`principal_not_allowed` / `authority_principal_required`, no
      reason given), no connection, a wait to count down (`resource_exhausted`) or a step-up to confirm, never a bare
      "This didn't load". A cancelled call draws nothing.
    - **Reads and rows.** `QueryState` draws rows (with the stale line above them), else the failure, else "Waiting for a
      connection" (`fetchStatus === "paused"`), else the skeleton; `ResourceTable` does the same through `isPaused`.
      The stale line (`components/stale-line.tsx`, `QueryStale`) says why rows may be old (no network, a refresh that
      failed, older than a live surface allows: `surface=` or `staleAfterSeconds=`) with the time and Refresh. A
      part of a page with its own read passes `compact`; a figure, panel or tile that can fail while it draws sits in
      `Widget` (`components/widget.tsx`), so one part never takes the page down.
    - **No network.** Reads pause offline (`networkMode: "online"`) and run again on return. Writes are never queued
      (the standard queues only a desk check-in): they fail at once (`networkMode: "always"`) and say "No connection.
      Nothing was saved."; the person presses again with the form's own intent key. The app strip
      (`components/offline-strip.tsx`: offline, or the live status says the server is not answering) takes the place of
      the beta or set-up strip in the shell, the wall, the portal and the splash; the beta notice becomes its chip.
    - **Refused writes.** The mutation cache tells `failureBus` before the screen's own `onError`; `FailureHost` (mounted
      once) says what every screen says the same way (no connection, "try again in 0:45", "Not available"; a step-up or
      a 401 gets no toast, the sheet or the sign-in is the answer) and hushes the screen's own toast for that press.
      A screen with a better sentence (fields to mark, a stale revision, a named refusal) keeps it:
      `writeFailureOf` says what the failure is, `failureMessageOf` which catalogue sentence, `useWriteFail` raises it.
    - **A wait is counted down.** `useRetryAfter(write.error)` (`components/retry-after.tsx`) gives `waiting` and the
      clock: disable the action while it is true; `<RateLimitNotice error={write.error} />` is the notice in a sheet
      (a screen reader hears one sentence, not the ticking). Wired on the decision, create, issue, change and open
      sheets; use the same pair on a new write sheet.
    - **"Already done".** The server answers a repeated key with the first result and `Idempotency-Replayed: true`.
      `lib/backend.ts` wraps the adapter's `fetch` (`observeReplays`) and tells the bus; `FailureHost` says "Already done.
      Nothing was changed this time." and hushes the screen's "Saved". No screen reads a header.
    - **Not available.** A page the official cannot open, or an address with no page, is `NotAvailableScreen`
      ("Not available", who to ask, the way back); only an unknown address in the beta preview keeps the beta words.

18. **Planning a visit: the kind, the pack, the conflicts, the lock states** (inspection wave 2; contract section 12.8; the ten
    owner answers are ASSUMED in `INSPECTION_ASSUMPTIONS`, so nothing here says one of them is final: the numbers come from the
    server, such as `options.rotation`).
    - **The kind** is one of the nine of `options.visitKinds`. `VISIT_KIND_RULES[kind]` decides what is asked
      (`lib/plan-kind.ts`, tested): an announced kind says it tells the academy, an unannounced one says it does not, a kind
      whose rule is `either` (a measure in force) asks "Is the academy told?" and sends `notice`; a follow-up lists the open
      findings it re-checks, and a note (never a refusal) says when there is nothing to re-check or no measure in force.
    - **The pack** (`components/plan-pack.tsx`) is `getVisitPackProposal` for the branch, the kind and the day of the visit: the
      modules with why each is there (`oversight.visit.moduleWhy.*`) and its source, the version in force on that day and its
      date, the items, those answered by records on file, those on site and the minutes. The day decides the version and the
      visit keeps it; a newer version the day is before is named. A supervisor adds a module (searchable picker) or takes one
      out (row menu) and the REASON is required, 10 to 500 characters, never a person (`MODULE_REASON`, `holdsAPerson`, said in
      the form before the press; the server checks again and a refusal is shown in the pack). The change is shown in words from
      two proposals the server made (`lib/plan-pack.ts`, `packDiff`): what comes in, what goes out, the items and minutes before
      and after, each with its reason and an Undo. The contract asks no second person for a module change (`planInspection` is
      not governed), so none is shown; the change is kept with who made it. If four eyes are asked later it is a governed method.
    - **Conflicts** (`lib/plan-conflicts.ts`, tested) are said before the press from what `getInspectionPlanOptions` carries:
      a declared conflict, leave, a clash (a visit within `options.visitMinutes`), the same inspector too many times in a row
      (`options.rotation`: a warning, a refusal when `enforced`), another area the same day, an office that is not theirs.
      The server still decides; its refusal is shown beside the inspector.
    - **Lock states** (`RouteStop.lock`) are said on the routes page in words, with what the inspector may do in that state: not
      today, locked until the place is confirmed, ready, started, paused, closed, reassigned (and when) and, after the close,
      amended (how many, the last). The screen never works the state out; the visit's kind and pack version show on the
      calendar, the list, the drawer, the routes page and the visit page (`InspectionRow.visitKind`, `packVersion`,
      `ChecklistPackRef.version`).

## What the beta does and does not do

Open work is never listed here: it is `cbc6fc6270:docs/history/REMAINING-TASKS.md` section 21 (rows 21.1 to 21.12). This section says how the
beta behaves today, so a reader is not surprised.

- **Data.** The app runs on the fixture by default and can run on the real server. `src/functions/backend.function.ts` reads
  `VITE_OVERSIGHT_DATA=fixture|http` (default `fixture`) and `VITE_OVERSIGHT_API_URL` (default `/api`); the fixture adapter is a
  dynamic import loaded in fixture mode only, so an `http` build holds no fixture code (`check-no-fixtures.mjs --dist` fails one
  that does, and a fixture build that does not). The HTTP adapter is tested against the package's mock server
  (`apps/academorix/docs/src/internal/specs/oversight-api.md` 7.9); `services/oversight` does not exist, so nothing has run against a real server (rows 21.2,
  21.7). A 401 on any call refreshes the session query, so the sign-in shows in place on the same address.
- **Try the app on the HTTP adapter with no backend** (development only, not the production path):
  `VITE_OVERSIGHT_DATA=http VITE_OVERSIGHT_MOCK=1 pnpm --filter @academorix/oversight dev` (beside another dev server:
  `... pnpm --filter @academorix/oversight exec vite --port 3401 --strictPort`). The page answers its own `/api` calls from the
  mock server, so the Demo menu and the academy side's sample owners do not show (`api.demo` is `null`); the session lives in
  memory, so a reload signs out; in the console `__oversightMock.cookies.clear()` ends the session as an expired cookie would
  and `__oversightMock.server.inject("getWall", new ApiError("unavailable", "x"))` makes a call fail. `VITE_OVERSIGHT_MOCK=1`
  builds hold the fixture and `check-no-fixtures --dist` says so: never deploy one.
- **Sign-in and session.** Officials never use passwords: single sign-on where the authority connected it, otherwise a passkey,
  with a second factor and a step-up (a code) before a named record or an approval. Before sign-in the app reads only the
  presentation-safe `useSignInContext(hostname)` (brand, languages, methods, legal; `unknown_host` is a state, drawn by
  `UnknownHostScreen`); the jurisdiction profile is `useSession().data.profile`, behind the session, and the public register and
  portal publish their own public part (`usePublishProfile`). **On a real server** (`VITE_OVERSIGHT_DATA=http`) the sign-in
  (`AuthoritySignInScreen`) has no field: a button per method links to the Worker's `/auth/start`, which does the PKCE round trip
  through the Academorix sign-in host's `/custom-host` page and sets the host session cookie; `getSession` is first asked of
  `GET /identity/authority/me`, whose 401 (and the reason `identity_session_ended`, kept by `noteSessionEnded`) shows the sign-in
  in place with why. `/signed-out?why=state|link` and `/invitation/:token` (states open, expired, used, unknown; Continue goes to
  the sign-in host through `/auth/invitation`, a page spec 11.2 says is not built there yet) are public pages. A step-up
  (`components/step-up.tsx`, the shared `CodeField`) opens on `step_up_required` and `second_factor_required` from any call; a
  notice counts down two minutes before the session ends, "Keep working" is a request (there is no extend call on a real
  server); `principal_not_allowed` reads as "Not available". Settings, "Your devices" (every official) lists this authority's
  sessions, ends one or every other. A passkey-only official cannot satisfy a step-up (it takes an authenticator code: spec
  11.2). **On the fixture** (the demo) the sign-in screens use `startSignIn` (the sample official), not the conversation of 7.8:
  there is no `/auth/callback`, no invitation page, no step-up sheet, no ending notice and every demo sign-in counts as just
  verified, so the demo never shows `reauth_required` by itself; the Devices page lists the fixture's own sessions. The portal's
  screens (`/portal/*`) open as the sample owner on the fixture; on a real server a portal page opens only for a signed-in
  academy (the portal's door, `components/portal-sign-in.tsx`: the portal session, why it ended, its keep-alive; the
  Worker's portal-host hand-off and the adapter's mapping of the portal sign-in are the build lane's). `startSignIn`, `startEmailSignIn` and `redeemBetaCode` sign the sample official
  in. The only digit-code fields in use are the beta's invitation code (`/beta`) and the step-up. (21.3, 21.8)
- **Writes.** The package has cancellation, typed wire errors, intent keys, `revision` tokens and cursor paging. Every form
  sheet and decision of the officials' screens takes an intent key (rule 1a). The sheets and pages of an edit-like write send
  the revision they opened on and say "This changed while you were editing" with the shared notice (rule 1b): issue a step,
  change a standard, publish a pack, plan a visit, the evidence decision, the appeal hearing, the brand editor, the academy's
  badge, an approval's decision and withdrawal (the settings forms of officials, sign-in and directory, boundaries and the
  alert rules use the same notice). Not converted on purpose: instant toggles of independent items (a visit's task ticks, a
  report's star: a revision would refuse a second quick tick), re-runnable checks (check now, retry a connection, check a
  licence registry), one-click reminders and acknowledgements (`remindRequirement`, `acknowledgeAlert`), the inspector's
  visit steps (the outbox replays them by their own keys), the sign-in screens and the Assistant's questions. (21.3)
- **Approvals.** A governed write (`issueCaseStep`, `approveRequest`, `saveStandardChange`, `requestPackPublication`: the calls
  whose answer is a union with `PendingApprovalAnswer`) is held when a chain governs it: its sheet says "Sent for approval"
  with who decides next, the days it waits and a link to the approval (`ApprovalSent`); nothing changed. The inbox is `/approvals`
  (rail item and badge from the session: the section `approvals` and `counts.approvals`; the live feed's `approval.requested`
  and `count.changed` (`approvals`) refresh it): tabs Waiting for me / Asked by me / Everyone's (the last for `viewAccess`)
  with the server's counts, state tabs under the last two, cursor paging, and a row opens the approval as a sheet named in the
  address (`?sheet=approval&ref=apr_0007`, `screens/approvals.tsx`, `components/approval-sheet.tsx`): steps with who is next and
  who decided (their words), the requester's words, expiry, the result, a decision (approve or decline with a reason; the
  step-up sheet opens on `reauth_required` and the person presses again; the revision it opened on; `same_approver`,
  `not_your_step`, `approval_closed`, `approval_expired` in words) and, for the official who asked, Withdraw after a
  confirmation. A case shows its waiting step (`pendingSteps`, a "Waiting for approval" chip) and its Issue a step button is
  locked with the reason; the lists carry the chip and the pages link to their own approval (rule 16, Approvals on lists). The demo menu's switch ("Governed
  actions wait for approval", `useDemo().setApprovals`) exists only on the fixture; a real server has governing on. Settings,
  Approvals, lists which chain governs which action (`listApprovalRules`) and Add a chain has the `governs` choice (one added
  chain per action). Added chains and connections are the demo's: a chain is a list of 2 to 6 steps (N steps need N different
  people), shown beside the built-in six; a connection is asked and the package's clock answers it,
  and the card shows the state the server says (Settings, Connections). The Alert rules button opens the rules editor (rule 16;
  a role that may not edit gets the read-only intro) and Compare versions shows grace, what is measured and the verifiers,
  with the fields that differ named per standard. (21.3)
- **Requests.** An approved request waits for the academy: `approveRequest` moves it to `awaiting_academy` (`answerBy`) and the
  academy side's `shareRequest` / `refuseRequest` move it on; to read the record in the demo, sign the academy side in as that
  academy's owner and share it. `/requests/:id/view` reads `getRequestView`, a GET that writes the opening. The legal channel
  of a refused request records a reference and sends nothing.
- **Operations.** The call desk has no telephony (the vendor is undecided; the contract is vendor-neutral): the demo plays
  the queue on its own clock and a real server's provider answers through the same state machine (rule 16). The map rules
  page still shows no key state. The portal has its cases and appeal form and the typed field errors of its CSV, the
  Assistant streams its blocks with Stop and the refusal state, and the live feed and status are mounted once in the shell
  (rule 16). The `academy-side` screens are demo only: in the real product those pages are the academy's own console, and
  the portal signs in through the academy's own Academorix sign-in (hand-off, the portal's door). (21.3, 21.4)
- **Exports.** Every list and figure screen's Export (`components/export-menu.tsx`: register, overview, national view, compare,
  corrective actions, safeguarding, rulebook, officials and roles, approval chains, the plan's contract summary; Cases' own
  catalogue report) asks the server for the file: an export job (`useExportRun` in `components/export-run.tsx` over
  `useExportJob`, state words in `lib/export-job.ts`). The server builds it from the rows the screen shows, cut to the
  official's reach and suppressed as the screen is ("Fewer than 6"), writes one line in the exports log and one in the audit log,
  and the file is saved through its signed link (a new link on every press, never kept; `lib/save-file.ts`). `ExportMenu` passes
  the screen's own filters (`filters`, the surface's keys of `EXPORT_SURFACES`). The status sheet says where it stands in words
  (asking, queued, making, ready with the file, failed with its reason, refused for a small count, stopped, gone after 24 hours)
  and offers Stop, Download, Try again or Make it again. A sensitive surface (safeguarding, officials and roles) answers
  `reauth_required` while the step-up is stale: `useExportJob.start` bypasses the mutation cache, so `useExportRun` opens the
  step-up sheet itself and the person presses Export again (the same intent is sent). "Print or save as PDF" asks for the PDF job
  first and then opens the print page made from the screen's table (`components/print-sheet.tsx`); the reports, the minister's
  report, the map's export sheet and Participation use `useExportRun` the same way. Each figure of the overview has its own
  menu (`components/figure-menu.tsx`) and its "Download as CSV" makes that figure's own table: Bands (`export_bands`), Scores by
  office (`export_overview_offices`, an office's histogram sends that office as `scope`) and Trend (`export_overview_trend`),
  all with the page's `period` and `scope` (`figureFilters` in `screens/overview.tsx`). The officials list sends its own
  `state`, `source` and word to `export_roles` (the file holds every match, not the page); Cases, Participation and the map's
  export carry `scope` only (`REPORT_EXPORT_FILTERS`; the screen says the other filters are not applied, it never sends a key the
  server refuses). The academy side's "Export the log" is the academy's own export job (`useExportRun(..., "academy")` over
  `requestOpeningsExport`): the whole log, not the four lines shown; no file is made on the device any more
  (`lib/csv.ts` is gone; `downloadText`, `recordReportExport` and `toCsv` are gone from app code and
  `lib/no-local-export.test.ts` fails if they come back). (21.3)
- **Files.** Every file a person sends goes through the one upload control (`components/file-upload.tsx` over
  `useOversightUpload`: type and size first, progress, the scan, a plain reason, Cancel, Try again that resumes, Remove) and the
  write names it by its `fileId`: the brand logos (`settings-brand-logo.tsx`, previews from a blob of the file's own bytes through
  `useFilePreview`, which asks `createPreview`: no download is recorded for drawing the mark), the boundary import job (`settings-boundaries.tsx`: `useStartBoundaryImport`, the job polled only while
  `reading`, findings by shape with the shapes as rows, name column and projection, repair, apply on the job's revision, discard
  asks first; the old sample-file button is gone because a job needs a real file), an academy's requirement document, an
  appeal's documents (up to five), the inspector's visit photos and quick-note photo (`PhotoStep`, camera first, kept on the device
  and sent by the outbox, see below; an item's and a finding's photos are read as `photoList` objects and sent back by id or
  name with `photoWrite` in `lib/visit-photos.ts`, never by the order of two lists), the academy's finding reply (photos of the place and documents) and the portal's
  CSV (`lib/portal-import.ts`: typed field errors with row and column, a column that could hold a person never echoed back).
  An evidence or academy document opens through its opening's `fileId`: `OpenFileButton` / `useSignedLink`
  (`components/signed-link.tsx`, `lib/signed-link.ts`) asks `createDownload` on the press and opens a new tab with `noopener`; the
  demo's object store has no address a browser opens, so there the bytes are fetched into a blob; the link is never cached
  and an ended one gets "Open again". `public/_headers` names the object-store host as the placeholder `OBJECT_STORE_HOST`
  for the deploy to fill (the authority host's `src/worker/headers.ts` needs the same host at deploy). The crest is still a path
  under `/crests`, not a signed URL; the schedule sheet and the reminder and invitation screens show no delivery state or retry. (21.3)
- **Languages.** Only English and Arabic are written; the other thirteen languages of the profile (both sample authorities list
  all fifteen) show English until the translation run adds their catalogues and they reach 90% coverage, then they appear in the
  picker marked Beta. Until then every screen works in all fifteen (direction, type, digits, dates, plurals) with English words,
  as the dev flag shows. A name the authority entered only in English and Arabic is shown in Arabic for Urdu and Persian and in
  English for the rest. Chips in a row keep their one height (28 px) and end in an ellipsis (the full words in the chip's title)
  when a long translation does not fit; a picker's chosen value does the same. Map place names stay in the tile provider's Latin
  script. (21.9)
- **Map.** `/map` is a work surface (rule 15): the rail folds, the top bar carries Register | Map, one toolbar
  sits over the map between a docked list (the sidebar) and a docked aside (Layers and Details). Tiles are
  CARTO's public styles, a placeholder until self-hosted tiles in the authority's data region
  (`apps/academorix/docs/src/internal/policies/dpia-oversight.md`). "Draw an area" on the coverage layer is drawn with a pointer (press and
  drag; touch works, the map does not pan meanwhile, Escape stops): a sample of the board's freehand tool, the
  server names the places inside the line and its size, nothing is kept, and the keyboard's way to choose
  places is the list's ticks. The map rules page (`/standards/maps`) is the server's rules as a reference with
  sample exchange links and a placeholder key. Locate uses the browser's position on this device only to centre
  the map. What the demo did not build: no spec change (the contract is unchanged); the bottom sheet's drag is
  tried with a mouse and keys, not on a real phone; a sheet-and-pins pass on a real phone is owner step 21.12.
- **Brand.** The brand is the sample authorities' colour, heading face and initials, edited in Settings with a live preview. The
  logo is an uploaded SVG or PNG (light, dark, tab icon: `FileUpload`, scanned by the server) kept in the draft by its `fileId`;
  the preview, the email and the report letterhead draw it from the file's own bytes (a blob made through a signed link, never
  the link), so it survives a reload; emails and PDF letterheads are drawn only as previews. (21.10)
- **Settings** is one window over the page (`?settings=<section>`, `components/settings/window.tsx`), opened from the rail foot
  and the account menu, never a rail section. **Officials and roles** (`screens/settings-officials.tsx`) read the roles, matrix and
  attention row from `getAccess` and the members from `listMembers` through `useCursorList` (the server filters by state and
  source, searches the name or address and counts; a row says how the member joined, `source`); an edit reads `getMember` and sends
  its `revision` through the shared conflict guard (`components/settings/official-sheets.tsx`); an invitation that waits can be sent
  again (`resendInvitation`, ten minutes apart, the row says when); whether the caller administers comes from
  `session.can.administrator`. The reach of an invitation, a member and a sign-in group is one picker
  (`components/reach-picker.tsx`: the whole authority, some offices, some areas or some sports, only what `getReachOptions` offers
  the caller; the value is the wire's `AuthorityReach`, rules in `lib/reach-draft.ts`; a reach the picker cannot show stays as saved
  until the person chooses again). Approvals and the audit log read the server's answers;
  sign-in and directory, connections and boundaries run on the fixture: no real directory or other system exists
  (a boundary file is uploaded and read by the fixture: GeoJSON for real, a zipped shapefile gets the board's sample findings). The auditor's start page is
  `/audit`. **Sign-in and directory** (`screens/settings-sign-in.tsx`, blocks in `components/settings/sso-*.tsx`, rules in
  `lib/directory-form.ts` and `lib/sign-in-policy.ts`) reads `getDirectoryConnection` and `getSignInSettings`: one form connects
  SAML (the certificate is PEM text read from a chosen file with the File API on the device, never uploaded; empty keeps the
  saved one) or OpenID Connect (the client secret is write-only, empty keeps it), maps email, name and groups, and maps groups
  to a role and a reach (never administration); domains are added, verified or removed after a confirmation; the test sign-in
  shows its four typed steps; SCIM shows its token once; the policy is single sign-on where one is ready, otherwise a passkey and
  a second factor, with no password option anywhere. **Security log** (`?settings=security`, `screens/settings-security.tsx`)
  is read with `useCursorList` over `listSecurityEvents` and is for administrators (`session.can.administrator`, the identity
  service's answer carried by the session; everyone else sees "Not available"); events carry an id, an action, an actor id and role and a device label, never an address.
  **API keys** (`?settings=api-keys`) make, replace and revoke keys; the secret is shown once in `components/settings/one-time-secret.tsx`
  (pure reducer `lib/one-time-secret.ts`: held only in that state, dropped on close, never in the address, storage, a log or the
  query cache; `useOneTimeSecret` is the way, and the SCIM token uses the same dialog). **Connections** shows each added
  connection in the state the server says (connecting, connected, needs attention, expired with Reconnect, disconnect after a
  confirmation).
- **The wall** is drawn for 1920 x 1080. A screen between 1280 and 1700 px wide (a laptop) shows the same picture 1248 px tall
  and scrolls; under 1280 px wide it becomes a page that scrolls. The offices' band counts are printed under the map
  (`components/map/office-key.tsx`), never over it, and every list shows whole rows only. Marks keep clear of each other
  (`spreadMarks` in `components/map/oversight-map.tsx`: rings and pins slide to the nearest free place, a name that would sit
  under a mark gives way and comes back on hover or focus); no mark is ever hidden. "Connection lost" is a demo-menu state
  (`connectionLost`): the wall answers `stale` from 16:35 and says so; Reset demo data clears it. No real network is cut.
- **The register** rows can be selected (a bulk bar: Compare up to four, Plan visits one academy after another through the plan
  sheet), and "Add an academy" adds a sample applicant for the demo only: it joins the register's list and head, has an overview
  page and a drawer, and its scorecard, people, facilities and shared records do not exist; the overview, map and national view
  do not count it.
- **Cases, participation, referral, calls.** Appeals (`/cases/:caseId/appeal`), the enforcement ladder (`/cases/ladder`),
  Participation with its pathway view (`/participation`), the referral hand-off (`/safeguarding/referral`) and the call centre's
  desk (`/calls`) run on the fixture. The academy files its appeal in the portal (rule 16), a passkey is a
  recorded choice, the federation's registration system is a link to an invented address. A committee member opens an appeal
  without the cases section; no inbox leads them there yet.
- **Reports.** Every card of `/reports` opens as its own page (`/reports/:reportId`, the minister's at `/reports/minister`)
  drawn from `getReport`; printing asks the server for the PDF first (an export job) and then opens the print page, a CSV or a
  workbook is the server's file saved when it is ready. "Schedule a report" (`components/report-schedule-sheet.tsx`) writes a schedule
  (rule 16: change it, Send it now, recipients, Sent reports with a delivery per message); the demo's server sends nothing
  and its reset clears every schedule.
- **Search.** The top bar's search (`components/command-search.tsx`, HeroUI Pro Command over its own scrim, Command K or Ctrl K,
  Escape closes) searches academies by name, place or licence number from the register (read only, inside reach) and lists the
  rail's pages. It finds no person, and what is typed is not kept. A requirement opens as a drawer
  (`?drawer=requirement:<id>`, from the academy's requirements and from the standard page, at most three deep); its reminder is a
  recorded demo write.
- **Sends that are recorded only.** "Contact the academy's lead" (an overdue triage on Safeguarding, the safeguarding role only)
  opens a message drafted from the alert's own times and hours over; counts and times only, no field to write a name; nothing is
  sent: the fixture keeps who sent it and when, and the alert then says "Lead contacted at ..." until Reset demo data. "Ask for a
  location" (an academy with no branch location, in an area's drawer) is recorded (who and when) and the academy's row says so
  until Reset demo data; the academy's portal does not list the ask.
- **The inspector's tablet and app** (`/inspections/:id/checklist`, `/inspector`) work with no connection, on the app's own
  outbox (the contract's "the device is the client's", `contracts/field.ts`): the server never knows what waits on a phone.
  Everything an inspector does in a visit (the arrival, an answer with its note and photos, a finding, the sign-off, a quick
  note) is written first on the device (the encrypted device vault, `lib/outbox-vault.ts`: every item, photo, pack and fact
  sealed under the key the server gives the official; the in-memory store while the page has no key, and the app says so) as an outbox item with its own idempotency key, and sent in order by the engine (`lib/outbox-engine.ts`, one
  item at a time, one lane per visit so "answer, answer, close" never arrives as "close, answer"). A screen never calls a
  write of the visit: it asks `useVisitWrites()` (`lib/inspector-outbox.tsx`) for drafts (`lib/outbox-draft.ts`) and reads the
  visit through `useVisitView` / `useInspectorHomeView` / `useQuickNotesView`: the server's answer when there is one, the pack
  kept on the device when there is not (`lib/visit-pack.ts`: good until the end of the visit's day plus a week, forgotten a
  week after the visit closed, at its expiry, or when the visit left the caller's list; a pack with unsent items is kept), with
  the visit's unsent items laid over it (`lib/visit-overlay.ts`: an answer shows at once and says "On this device, not sent
  yet"; a failed item is not laid over, the visit says someone must look). The day is read again every ten minutes while open
  and online (`lib/inspector-sync.ts`). States: queued, sending, sent, failed, blocked (`lib/outbox.ts`); a try that got no answer
  spends no try and the engine asks `getSession` after a growing wait (the browser's `onLine` is only the first word: a
  phone on a bad network says online); a try that met a resting server retries after 2 s doubling to 5 min with jitter, or the
  server's own wait, and after 8 tries fails as `gave_up`. An item that was refused or ran out of tries is NEVER dropped: the
  Outbox tab lists it with its reason (`lib/outbox-words.ts`, "Not sent: the visit was closed" among them), Retry where
  trying again can help and Discard behind a question; the items behind it are on hold and say so. A photo is chosen through the
  one upload control in its kept form (`FileUpload deferred`: limits checked, camera first, the file stays on the device) and
  goes up after the answer's turn (`runUpload`: hash, ticket, bytes, scan), the answer then naming the clean file; a photo the
  check refuses fails alone and the item goes without it; a later answer to the same item names the photos an earlier one brought.
  A session that ended or a second factor the authority asks for stops the queue without spending a try (`paused`), with a
  notice and "Confirm now". Sign-out is held while anything waits (`useGuardedSignOut`; Lock offered: the app is covered until the
  second factor confirms, the queue keeps sending behind it) and what the device holds is forgotten when nothing waits. Free
  text is refused at the field with `holdsAPerson` before it is queued (the server still refuses a person at send time). Nothing
  here is Face ID: the contract has no call that takes a sign-off assurance (`closeVisit` carries none), so the sign-off is a
  button and the presence proof stays a mobile-app matter (a seam to fill when the call exists: the assertion would travel in
  the `close` item's payload, `lib/outbox-send.ts` `writeFor`). The quick note of board CcInspectorPhone (`/inspector/note`:
  a visit picker drawn from the day, a note of up to 500 characters, one photo of a place) is built; its notes list under
  the Findings tab with the ones still on the phone above them. The tab bar keeps the four tabs of board CcInspectorApp
  (Visits, Findings, Outbox, Account) in the glass capsule of CcInspectorPhone; that board's own set (Today, Visits, Notes,
  More) is a question for the design lane. The app is installable (`public/manifest.webmanifest`, `public/sw.js`: the app shell
  and its hashed files only, never an API or sign-in answer, a write, another host or a signed link; registered by a
  production build only, `lib/pwa.ts`). (21.4)
- **The checklist by answer type** (inspection spine, wave 3; `apps/academorix/docs/src/internal/oversight/inspection-wave-3.md`). A visit's items are the
  pack the visit pinned (`useVisitPackView`: the server's `getVisitPack`, or the one the sync kept on the device beside the
  checklist, `META.visitPack`), not the older four-answer rows; with no pack (not read yet, refused, an official who may not read it)
  the screens fall back to the older rows, so a visit is never hidden. Each of the 17 answer types has ONE control, found by its
  family (`lib/checklist-draft.ts` `FAMILY_OF`, `components/checklist/answer-control.tsx`): outcome, choice (yes or no, one,
  several), measure (number, count, stopwatch), text (text, note), date, files (photo; video and voice wait for the files service),
  sample (the SERVER draws it: `drawSample`, online only), record (on file, scan: the register decides a scan, so the outcome on
  the phone is provisional), signature (the academy's own screen, never sent by the inspector). No screen switches over the
  types. Validation is the pure rules module's `checkItemAnswer` (`@academorix/oversight-api/checklist`, the same the server runs)
  behind a word per problem (`checkDraft`, `oversight.checklist.problem.*`), free text refuses a person before it is queued, a
  count is of adults or equipment. A tap on a choice saves itself; the other families have a Save button; an answered item folds
  into a summary with "Change the answer". An answer is an outbox item of kind `typed` (`submitItemAnswer`, the pack's
  `packVersionId`, the device's `seq` and time); a picture answer holds no files, its photos are the item's children, uploaded
  first, and the sender names them with their SHA-256 (`photoRefs`, `withEvidence`); a picture put on an item later is kind
  `evidence` (`attachEvidence`). A newer answer already on the server (`rejected`, `older_than_stored`) and a picture answer
  with no picture left fail with their own word and are never lost. **Evidence rules** (`lib/checklist-items.ts`
  `evidenceStatus`, `components/checklist/evidence-rule.tsx`) say on the item what must be attached (never, always, when not
  met), the kinds, how many it holds and has, and "Evidence still needed before sign-off". **History**: the contract has no read
  of an item's changes, so the device keeps its own record (`lib/answer-ledger.ts`, kept in the outbox's store under
  `META.answers`, forgotten with the pack and at sign-out) and the item's history (who, when, what changed, amendments) is drawn
  from it (`components/checklist/answer-history.tsx`); changes from another device are on the server's record and the list says
  so. After the close `amendVisit` (`components/checklist/amend-sheet.tsx`: a new answer and a reason of 10 to 500 characters,
  step-up, online only, pictures not amended) adds a change; nothing is edited. **Close**: the sign-off sheet opens with the close
  preview (`components/checklist/close-preview.tsx`: counts, unanswered, evidence missing, reason missing, each a link to its
  item, the findings, the handshake state; the server's `getVisitClosePreview` stands when nothing waits on the phone, otherwise
  `localClosePreview` works it out from what the phone holds and says so) and asks the inspector's integrity line (required,
  `lib/integrity-line.ts`, sent as `closeVisit.integrity`). **Severity** comes from the pack: a finding on a pack item shows the
  pack's severity and reply time and the inspector can only RAISE it, with a reason of 10 to 120 characters
  (`components/checklist/severity-pick.tsx`); only a raise is sent, with `packVersionId`, and the reason is written under the
  finding's own words (`composeWhat`) because the contract has no field for it yet. The ten owner answers are assumed
  (`INSPECTION_ASSUMPTIONS`): nothing on these screens says they are final.
- **The presence lock and the sixteen ways through** (inspection spine, wave 4; `apps/academorix/docs/src/internal/oversight/inspection-wave-4.md`).
  With the authority's lock off (`VisitRules.presenceLock`, off until an administrator turns it on, Settings, Visits) the Start is
  the plain arrival it was. With it on (`components/presence/start-visit.tsx`, in the tablet's and the phone's visit) the visit starts
  at the place: "Check my place" reads the position ONCE (`lib/device-place.ts`: never watched, never kept, a refusal says why
  and flags the stamp) and says in words how far the phone is and whether that is the place (the server's `checkPlace` online, the
  outline in the visit's pack offline: `lib/presence.ts` `localPlaceCheck`); "Start visit" reads again, makes the stamp (a one-time
  challenge signed by the bound device, `useStamper`, `stampVisit`) and starts only with a stamp that says `startAllowed`. The
  device's proof is the ONE seam `lib/passkey.ts` (`signChallenge`, `makeBinding`): SIMULATED in this build with `demoAssertionOf`;
  nothing of a face or a finger exists anywhere, and the assertion is made when a stamp is made or SENT and is never stored.
  With no signal the stamp is an outbox item of kind `stamp` (`lib/outbox.ts` `StampPayload`) written with a challenge from
  the pack's pre-issued ones (`pickPackChallenge`: of the stamp's own purpose, unused, not about to run out), in the visit's lane BEFORE the
  start, which names the stamp's outcome (`stampKey`); the stamp keeps its device time (`capturedAt`) and local `seq`; a stamp sent
  late says `offline`; a failed stamp is kept with its word (`challenge_used`, `challenge_expired`, `device_not_bound`,
  `assertion_invalid`, `place_not_confirmed`) and holds the lane, never dropped. A picture put on an item as evidence and the close
  take the same stamp step (`useProofStep`, kinds `evidence` and `close`): with no signal it is kept on the phone under a pre-issued
  challenge of its own purpose (the pack carries five for a start, five for evidence, two for the close); location never blocks them,
  a stamp that cannot be made (none left, no bound device, a refusal) is said ("Kept without proof of place") and the call goes on. The `silent` flag is the server's to derive and is never sent.
  "I can't start here" (`components/presence/cant-start-sheet.tsx`) lists the sixteen cases in the document's order (`lib/presence.ts`
  `WAYS`: one entry per `PRESENCE_CASES`, so none can be left out) and opens the form of each: the licence code on the academy's
  screen, the supervisor's one-time code (ask, then enter), "It is not here" (place and a photo of the sign), nobody there (what was
  found and a photo of the gate), permanently closed (photo; a licensing officer decides), entry refused (a ROLE, and a name as given that is optional and an adult's only),
  help and "I can't make it" after the safety prompt (the authority's own emergency numbers from its profile), a conflict of interest,
  an interrupted visit moved; the other cases are explained. A way that gives the visit up asks first. The office's side: Visit
  exceptions (`/inspections/exceptions`, `screens/visit-exceptions.tsx`, a tab of Inspections for `can.reviewVisits`): a cursor-paged
  list, open first, the decision a sheet named in the address (`?decide=`): a place proposal accepted or rejected
  (`decideVisitPlace`), a start approved with a required reason (`approveVisitStart`, step-up, the one-time code shown ONCE in the
  shared secret dialog and kept nowhere), a closure confirmed or dismissed by a licensing officer, an immediate measure confirmed by
  a first and a second person or lifted, the rest acknowledged; `canDecide` is the server's, never worked out. Bound devices
  (Settings, Devices: `components/presence/bound-devices.tsx`): yours with "This browser" marked (the id is kept per official in
  the browser's storage, an id and nothing else), binding this browser (two step-up calls), asking to be bound again, and for a
  reviewer the rebinds waiting and the devices of the officials their reach meets. Settings, Visits: the lock and the numbers
  (`lib/visit-rules.ts`, the ranges are the contract's `VISIT_RULES_LIMITS`), saved with the revision read. Reports, "Visit
  exceptions": the exceptions counted by kind (`getVisitExceptionCounts`) and the starts off site. Not built: an evidence or a close
  stamp with no signal (the pack's challenges are of purpose `start` only), the ways through with no signal (they are live calls),
  a way to decline a start approval (the contract has none).
- **The handshake with the academy** (inspection spine, wave 6; `apps/academorix/docs/src/internal/oversight/inspection-wave-6.md`). A confirmation, never a
  key: a refusal or a skip is recorded ("not confirmed by the academy") and the visit goes on; never for a mystery visit
  (`lib/handshake.ts` `offerOf`). The inspector's card (`components/handshake/inspector-handshake.tsx`, `HandshakeCard`, on the
  visit before the start and inside the sign-off for the close) opens a sheet (inline in the sign-off) that makes the seed
  (`beginHandshake`, a withheld call) and keeps it in THAT HOOK'S MEMORY ONLY (`use-handshake.ts`): never the outbox, never storage,
  never the cache. The six digits are worked out on the phone every second from the seed with the contract's own rule
  (`codeFaceOf` = `handshakeCodeOf`), so they keep changing with no signal; the sheet shows the inspector's own approved photo as
  the academy will see it, a countdown, "The academy is confirming" (the visit is asked again every 3 s while the code is shown:
  `stageOf`, an answer already on the visit when the code was made is not this code's answer), the result (confirmed, refused,
  skipped, each neutral), "The academy can't confirm" (the skip with its reason) and the address for an academy off Academorix
  (`/confirm-visit#<token>`, shown on request, copyable). The sign-off's academy part (`components/handshake/receipt-section.tsx`,
  `closePartOf`): Received (never "agreed"), Declined or Refused to sign (recorded, never stops the close), signed on the academy's
  own screen or on THIS PHONE (the weakest form, flagged `hand_phone`, needs who held it: a role and an adult's name that refuses a
  person); it travels in the outbox close item (`receipt`, `representative`, `handPhone`). The academy's side is demo only
  (`screens/academy-side-handshake.tsx`, `academy-side-receipt.tsx`, `/academy-side/handshake`): read the code (`lookupHandshake`,
  one answer for a code that does not work, the lock counted down), see who is at the door (name and approved photo, authority,
  kind: `components/handshake/visitor-card.tsx`), confirm with who stands for the academy or say you are not confirming (neutral
  reasons), and the summary with "Received". The public page (`screens/public-handshake.tsx`, `/confirm-visit`, no sign-in, never
  indexed: `robotsFor` is `noindex` for every page but the register's): the token is in the fragment, a code is asked for (the same
  answer for every link), then entered with who stands for the academy; one message for every wrong code, a lock after five. The
  visit page and the report show the two handshakes as facts (`components/handshake/handshake-facts.tsx`), never as a judgement.
- **Beta pages and the academy's side.** The invitation-code page (`/beta`, demo build only), request access
  (`/request-access`, `/request-access/invitation`, both modes; `/beta/request` and `/beta/invitation` redirect to them), the pilot set-up
  (`/pilot/setup/:step`), the plan (Settings, "Plan and contract"; `/pricing` opens it), the academy's side (`/academy-side/*`,
  demo build only: sample pages of the academy's own console signed in as a sample owner chosen from the demo's list) and the import API guide
  (`/portal/api`) run on the fixture: no code is sent anywhere, the passkey step is
  a button, and the PDF of the pilot report does not exist (`apps/academorix/docs/src/internal/specs/oversight-api.md` section 5). The beta gate is a demo
  flag, off until the demo menu switches it on.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Sample officials and academies | `@academorix/oversight-api/fixture` | invented; no real person, academy or authority |
| Pictures of the sample adults | `public/people/` (eight cropped portraits of the fictional cast, each one person's; twelve drawn characters of the brand set, given to people without a portrait from their stable id) | generated or drawn; no real person, no child. Loaded from the app's own address only |
| Children | nowhere | counts only |
| A shared record of a named record request (sample; a child is a reference such as `ATH-•••• 7731`, adults of the academy by name) | memory of the open `/requests/:id/view` screen only | never cached (`gcTime: 0` on the read, and the write that opens it, `useOpenRequestView`, is withheld from the mutation cache), never copied into other state, not printed; every opening is logged by the server |
| Questions typed to the Assistant | memory of the signed-in shell only (`src/components/assistant/assistant.tsx`), so the docked panel keeps its conversation from page to page | sent to `startAssistantRun`; never stored; gone on reload, sign-out or a change of official. A draft's text as the official edited it lives in the open panel only and goes to `sendAssistantDraft` on their yes; the demo keeps only that the draft was sent, never its text |
| Public register pages (`/register`, `/register/:slug`) | nowhere beyond the open page | level A only: no score, no number about children or staff, no person's name; no session, nothing is submitted |
| The portal's quarterly report (`/portal/report`): counts by age band and gender, staff and incident counts, the owner's typed name as signer | memory of the open form until sent; then the fixture's demo state | counts only, never a child's name; the server refuses anything that looks like a name; the authority's view of it is suppressed on receipt |
| Reports as documents and their schedules (`/reports/:reportId`, the schedule sheet) | the open page's memory; a schedule (report, cadence, recipients as sample officials, format, editions) in the fixture's demo state | counts only: a figure about children is a suppressed `Count` / `Rate`, safety is counts and times, a report about staff counts adults and the named record is asked for through a request; no child is named. A schedule sends nothing; cleared by "Reset demo data" |
| Uploaded files (brand logos, evidence and appeal documents, facility photos, boundary files, the portal's CSV) and export files | the fixture's object store (memory of the open page; metadata in the demo state, bytes lost on reload); signed URLs only (15 minutes up, 5 minutes down), never a public URL | no child, no named person: a facility photo that shows or is tagged as showing a person is refused (`photo_refused`); an export is cut and suppressed as the screen is and holds no reference to a child; files are kept 24 hours (exports) and cleared by "Reset demo data" |
| Demo state, language, light or dark | browser `localStorage` (`academorix.oversight.*`) | fake ids and preferences only |
| Error reports (only in a build with `VITE_OVERSIGHT_SENTRY_DSN`) | the Sentry-compatible server the DSN names (`src/lib/sentry.ts`, ADR 0008) | **no personal data**: no user, IP, cookies, headers, bodies, query strings or replay; addresses keep route words only (ids are `:id`); messages scrubbed and an `ApiError`'s withheld; navigation breadcrumbs only; tags are value-free codes and the server's request id (`src/lib/error-scrub.ts`) |
