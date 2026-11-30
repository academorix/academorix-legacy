# facilities — agent notes

- Resources and sessions are scheduling's. Never write them here: call `updateResource` /
  `subdivideResource`, read `occupancy`.
- Every booking goes through `checkBooking` (the same conflict engine as sessions) inside the
  tenant advisory lock; publish `facility-occupancy-changed` after every booking / block change.
- A quote is frozen on the booking when it's made; never rewrite it.
- Money is commerce's: a member hire is `pending_payment` until commerce confirms; a paid hire
  can't be cancelled here until it's refunded from its order.
- Blocks are never deleted (`removed_at`).
- A venue's shape (`venue_models`, `venue_versions`) is validated by `parseVenueModel` from `@academorix/venue` on
  every write; a published version is never changed (restoring publishes a new one). The model holds places only.
- The live wire (`venueLive`) carries counts and fixed words or a team's name only, never a session's or a hold's free-text
  title, a hirer or any person (L2). A new field there needs the same proof in `venues-live.test.ts`.
- Venue writes update `WHERE draft_version = <expected>`; never go back to read-compare-write. Autosave audit is coalesced (see README).
- Venue income (`hire-*.ts`, flag `facilities.hireIncome`, off everywhere): every endpoint calls `requireHireOn` first and answers `not_found` while the flag is off for the caller's academy, before any read or write (a caller with no academy, such as an operator, is refused by the session check first). The pure rules (`validateTerms`, `validateExtra`) are the domain package's: never re-implement them. A price is integer minor units. `hire_terms` and `hire_extras` hold no person; a hirer's contact is on `hire_quotes` (PII table below). Hire writes carry the optimistic version in the UPDATE; the audit holds ids, words and numbers, never an extra's name.
- The virtual tour (LV9, ACA-1496, `venue-tour.ts`, flag `facilities.venueTour`, off everywhere): `venue_tours` holds a
  manager's choice per venue (model space ids, published, show location), never a person. `venueTour` / `setVenueTour`
  call `requireTourOn` first (`not_found` while off), then `facilities.manage` at the venue's scope; writes carry the
  optimistic version in the UPDATE, are idempotent and audited as `venue.tour_updated` with switches and counts only.
  The website reads `siteVenueTours` (internal, no caller, tenant resolved by marketing from the host): an empty list
  while the flag is off, the tour unpublished, the venue has no published plan or is archived. The tour is ALWAYS
  built by `publicTourModel` (@academorix/venue) from the latest published version: the chosen spaces only, no
  `resourceId`, no gate note, no fixture name, no pin unless chosen. A new field on that wire needs the same proof in
  `venue-tour.test.ts`.
- Camera planning (LV13, ACA-1499, `venue-camera-plan.ts`, flag `facilities.cameraPlan`, off everywhere):
  `venue_planned_cameras` holds cameras an academy plans on a venue's PUBLISHED plan (name, model space id, plan
  metres, height, tilt, heading, lens, feed word, optional mounted-on note), never a person and never a real camera:
  nothing records or connects. Every endpoint calls `requireCameraPlanOn` first (`not_found` while off); reads need
  `facilities.view` at the venue (`venueOr404`), writes `facilities.manage` at the venue's scope. The rules and the
  figures (`cameraProblem`, `roundPlacement`, `planCoverage`, `cameraReach`, `cameraBearing`) are @academorix/venue's
  `camera-plan.ts`: never re-implement them. Names are unique per venue (case-insensitive, also a unique index).
  Writes are idempotent, carry the optimistic version in the UPDATE / DELETE and are audited as
  `planned_camera.added|changed|removed` with ids, the space id and figures only (the note as a `mounted` switch,
  never its text). The real cameras of the recorder lane (ACA-2832) are a different table; planning never makes one.
- Quotes (slice 3, `hire-quotes.ts`): `facilities.manage` only (read too), at the space's scope (no space: academy level). Number `QT-<year>-NNNN` comes from `hire_quote_counters` in the insert's own transaction (never read-then-write). Money and lines come only from the domain's `hireQuoteLines` / `quoteTotals`; a hire is VAT included and paid in full, other kinds VAT added; the VAT rate is the academy's own, read by the server from its invoicing entity (`hire-tax.ts` `academyVat`; no entity = `facilities_hire_quote_needs_invoicing_entity`, never a guessed rate, never a request field) and the number's year is the academy's calendar year in its zone. A status moves only along `canMoveQuote`; `viewed` / `accepted` are the hirer's side (slice 4), never set here. Replace is one transaction. A hirer's name, organisation, email and phone and a line's free-text name never reach the audit, a log or an error message.

- Use and money by space (ACA-1495, `space-money.ts`, flag `facilities.spaceMoney`, off everywhere): every endpoint runs
  `requireSpaceMoneyOn` → `moneyGate.requireModule("payments", …)` → `requireSpaceManager` first (pinned by
  `space-money-gates.test.ts`). A suggestion never applies itself: only `approvePriceChange` writes a price, for a SECOND
  manager (`deciderProblem`; never the proposer, never inside a support session), with exactly the proposed price, on
  the profile version the suggestion was made on, under the facilities lock. Every move on a suggestion needs a
  person (`callerProblem`: no academy API key, no system job). Money and ratios are integers
  (`space-money-core.ts`); the Assistant writes words only and `cleanNote` drops any sentence with a number. Never add a
  path that changes a price from a run, never let a request carry a tenant, a scope or the current price.

- Events and parties packages (ACA-1498, `hire-packages.ts`, flag `facilities.eventPackages` on top of
  `facilities.hireIncome`, off everywhere): every endpoint runs `requirePackageGates` (hire flag → packages flag →
  `moneyGate.requireModule("payments", …)`) before any read, write or replay; a package quote in `hire-quotes.ts` runs
  the same gates (`requirePackageQuoteGates`). A package quote's lines and totals come only from the stored package and
  catalogue (`packageQuoteLines`, `quoteTotals`); never let a request carry an amount. A quote anyone under 18 takes part
  in is approved by a SECOND manager (`approvalProblem`; the DB repeats it) before `sendPackagePayLink`. The pay link's
  token never enters the idempotency store, a log, an audit value or a stored row. One quote is behind one guest
  invoice (`hire-quote:<quoteId>`): a withdrawn link is final for the quote; never mint a second invoice for it. A
  quote with a link out can't be declined, expired by a read or replaced, and its held booking is cancelled only by
  `withdrawPackagePayLink`. Every quote move (`setHireQuoteStatus`, `replaceHireQuote`) takes the facilities `lock`
  before it reads the sale, as the hold does. The link is capped at the quote's `validUntil` (commerce `linkExpiresBy`)
  and recorded only after the quote is read again under the lock. `onPackagePaid` confirms only an exact match (amount,
  currency, invoice, state) for a quote that still takes payment at `paidAt`; a later one is recorded, accepts nothing
  and lets the hold go (`PAID_TOO_LATE`).

## PII

| Data                              | Table                                  | Class    | Notes                                                   |
| --------------------------------- | -------------------------------------- | -------- | ------------------------------------------------------- |
| External hirer name, email, phone | `facility_bookings`                    | pii      | external hires only; shown to `facilities.view` holders; CLEARED 24 months after the hire ends by the daily job `hire-contact-retention.ts` (cron `facilities-hire-contact-retention`, 03:20; ACA-749, CTO decision 26 Nov 2026): name -> `[removed]`, email and phone emptied; the booking, its frozen price and deposit stay; the wire says `customer.removed: true` and the console shows a translated "Hirer removed", never the placeholder |
| Member hirer name + user id       | `facility_bookings`                    | pii      | the member sees their own; staff with `facilities.view` |
| Booking / block creator ids       | `facility_bookings`, `facility_blocks` | internal | user ids only                                           |
| Recurring hirer name, email, phone | `facility_hire_series` | pii | same as a single hire: external hirers only; `facilities.view` holders and the member hirer; CLEARED 24 months after the hire ends by the daily job `hire-contact-retention.ts` (cron `facilities-hire-contact-retention`, 03:20; ACA-749, CTO decision 26 Nov 2026) once the series has been on file 24 months and none of its occurrences ended in the last 24; shown as "Hirer removed" (`customer.removed`) |
| Deposit kept reason | `facility_bookings.deposit_note` | internal | shown to the hirer and `facilities.view` holders; no card or bank data (refunds go to the wallet) |
| Quote hirer name, organisation, email, phone | `hire_quotes` | pii | an adult's contact details on a quote; `facilities.manage` staff only (every quote endpoint is manager-only); CLEARED 24 months after the hire ends by the daily job `hire-contact-retention.ts` (cron `facilities-hire-contact-retention`, 03:20; ACA-749, CTO decision 26 Nov 2026): the clock is the end of the hire the quote names, or its created date when it names none (a sponsorship, a group deal, another one-off); a quote still inside its validity is never touched; name -> `[removed]`, email -> `removed@removed.invalid`, organisation and phone emptied; lines, VAT, totals, number, dates, status and version stay; the wire says `hirerRemoved: true` and the console shows a translated "Hirer removed" (email "—"), never the placeholder; erased with the academy; never in audit values, notifications or analytics; the hirer's rules acceptance is slice 4 |
| Academies holding a hirer's contact | `hire_known_tenants` | internal | global by design (ids only: a tenant id and a first-seen time), written beside a quote, external booking or external series insert, so the retention job can visit each academy inside its own tenant transaction; removed by tenant erasure (hand-written `erasure.ts`) |
| Retention runs | `hire_contact_retention_runs` | internal | one row per run (time, dry or not, counts); no tenant id, no person. The job's FIRST run is a dry run that only counts (the backlog included) and logs the counts; nothing is ever cleared before a dry run is recorded (the backfill follows the dry run). Each clearing run writes one `hire.contacts_cleared` audit line per academy where it cleared something (actor: the system), carrying the counts of quotes, bookings and series cleared, never a value; a dry run writes none |
| Venue version note | `venue_versions.note` | personal | a manager's short remark about a published version (free text, kept to 160 characters); `cleanVersionNote` refuses an email address or a phone number, but that guard is best effort, so the field is classed `personal` (`field-classes.ts`); read only in the `facilities.manage` version list, never on the live wire or in an audit value |
| Off-peak price suggestion: proposer and decider user ids, prices, counts (ACA-1495) | `space_price_suggestions` | internal | no personal data: user ids only, `basis` holds counts; `facilities.manage` staff at the space; erased with the academy; audit holds ids and numbers |
| Events and parties packages and their sales (ACA-1498) | `hire_packages`, `hire_package_sales` | internal | no personal data: the academy's offer (name, prices, counts) and, per package quote, ids, counts and minor units (approver user id, held booking, guest invoice id); the hirer's contact stays on `hire_quotes` and, while a pay link is out, on the held `facility_bookings` row (external hirer, as any external hire); `facilities.manage` staff; erased with the academy; audit holds ids, words and numbers; the public offer read (`siteHirePackages`) returns package names, prices and space and extra names only |
- Satellite imagery key (E2, `map-imagery.ts`): `GET /facilities/map/imagery` hands a signed-in person with `facilities.view` the Esri basemap style address (key included) only when the request's Origin / Referer is an Academorix host (https `*.academorix.com` / `.online`) or http localhost; any other host gets `available: false`. The key is the Encore secret `EsriApiKey` read through `readAppSecret`; it is a public, referrer-restricted Basemaps-only ArcGIS key, never logged, audited or kept by the client (`gcTime: 0`).
- Custom-domain imagery proxy (ACA-1914, `map-imagery-proxy.ts`, pure rules in `map-imagery-core.ts`): on an academy's own console domain the key never reaches the browser. The custom-host Worker sets `X-Academorix-Custom-Host` (dropping any visitor-sent value); the host counts only when tenancy `customHostTenant` maps it to the caller's ACTIVE academy, else `venueImagery` says `available: false` and the proxies answer `not_found` (unverified host and another academy's domain alike). Then `venueImagery` answers the same-origin `…/api/facilities/map/imagery/style`, and `GET /facilities/map/imagery/style`, `/tiles/:source/:z/:x/:y`, `/sprite/:id/:file`, `/glyphs/:fontstack/:range` (raw, `auth: true`, `facilities.view`) fetch from Esri server-side with the key as `token` and a Referer on an Academorix host. Upstreams come only from Esri's own style and must be https `*.arcgis.com` (anything else refused); the style's sources, sprites and glyphs are rewritten to the proxy routes and checked for any key or `token=` before it goes out; no upstream header is passed on but the content type. In-process cache keyed by coordinates, kept no longer than Esri's Cache-Control / Expires (24 h cap), no prefetch. Per-academy limit `IMAGERY_PROXY_MAX_PER_MINUTE` (shared-cache counter `map-imagery-limit.ts`, academy id hashed), 429 + Retry-After over it. "Powered by Esri" stays on the map. Academorix hosts keep the direct key, unchanged.
- A `null` scope in `can` / `requirePermission` means "no scope filter": true when ANY grant anywhere carries the permission. It is only ever a gate ("may this caller do this anywhere") followed by the exact check at the record's scope. "At the academy level" is the academy's ROOT scope path (`academyRootPath()` in `hire-shared.ts`, from `tenancy.rootScope()`), never `null`: a quote with no space is managed there.
