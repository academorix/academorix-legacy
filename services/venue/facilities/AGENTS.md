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

- The venue recorder (ACA-2832, `recorder-*.ts`, DPIA addendum `apps/academorix/docs/src/internal/policies/dpia-venue-recorder-addendum-2026-11-29.md`;
  behind `venue.cameras.available` + `venue.cameras`, off everywhere). Staff endpoints answer `not_found` while either switch is
  off, before any read; `cameras.view` reads, `cameras.manage` writes, each at the row's own scope. The box's endpoints
  (`recorder-device.ts`, `auth: false`) answer to a one-time code (pair) or the credential in `X-Recorder-Credential` only;
  the academy always comes from the recorder's own row, never the request. A pairing code works 10 minutes, once, for one
  venue: single use is the delete of its key in `recorder_keys` in the same transaction that stores the credential — never
  replace that with a read-then-write. `recorder_keys` is global by design (hashes + ids): every statement names one hash
  or one row (`recorder-keys.ts`), and tenant erasure deletes its rows (`erasure.ts`, hand-written).
- Recording: a recorder gets an arm lease only when `gateNow` arms (every checked-in athlete has a filming consent); every
  upload is decided again by `recordingUploadDecision` (lease before start, gate arms now, inside the session). A read
  that fails holds (`later`), never arms. Nothing here stores a check-in, a name or a consent answer: counts only.
  Raw recordings are purged after 30 days (`recorder-retention.ts`, cron `facilities-recorder-retention`).
- The coach live view (ACA-2833, `live-view*.ts`, `live-provider*.ts`, ADR 0081, DPIA addendum section 7; behind
  `venue.cameras.available` + `venue.cameras` + `venue.cameras.liveView`, off everywhere). Every endpoint answers `not_found`
  while a switch is off, before any read. `cameras.live.view` is restricted (never through `"*"`): coaches on their own
  teams. Anyone who doesn't hold it, a support session (`actingFor`), another team's coach and a camera with no session
  running are all `not_found` (no existence leak). A view opens and renews only while `liveViewDecision` says the session
  is armed (recording on + `gateNow` arming now); a hold on renewal ends the view, and the recorder's poll
  (`liveForRecorder`) ends and leaves out any view whose session the gate no longer arms. A venue ticket is stored as
  SHA-256 only, opens one connection in one minute, and is checked by the box with its credential
  (`recorderLiveCheck`). Ingest to the provider is SRT or RTMPS only: every provider answer goes through `safeFeed`,
  never around it, and WHIP is never handed to a box. The remote provider is ADR 0081's option (a), our own SRT to WHEP
  server, built in its own follow-up; until then the registry gives the fake only under `encore test` and on a
  developer's machine, and none in any cloud environment (staging and production names refuse it whatever their type). No picture, name, check-in or consent answer
  is stored; the audit holds ids, the way and a reason word.

- Cameras that stream themselves (ACA-2830, `stream-*.ts`, `phone-device.ts`, `cameras-overview.ts`; DPIA addendum
  section 8; behind `venue.cameras.available` + `venue.cameras`, off everywhere). An own-stream camera or a phone has one
  live input at the streaming provider (`stream-provider*.ts`: Cloudflare Stream live inputs when the `CloudflareStream`
  secret is set, the fake only under `encore test` or on a developer's machine, else none and the way is not offered).
  The provider holds the only copy of a key: never store, log, audit or return one outside `showStreamKey` (one person
  with `cameras.manage`, once; a repeat of the request is refused, never answered from a replay store) and a phone's
  answer while it records. Every address goes through `safeIngest` (RTMPS on 443, SRT with a passphrase), never around it.
  "Make a new key" switches the old input off at once and retires it (`camera_stream_retired`) until its recordings age
  out; it never deletes recordings. A draft (`draft_until`) never records and is removed with its input after a day.
- The gate for these cameras is `stream-gate.ts` only: the cron every minute plus `stream-events.ts` (a withdrawn video
  consent, a check-in, a register mark run it at once). It arms only through `streamArmAction` on `gateNow`'s decision, and
  stops by switching the input off; a refused stop leaves the row armed so the next tick tries again. Every arm is written
  ahead (`camera_stream_arm_intents`): commit the marker in its own transaction before `provider.arm`, delete it only in
  the transaction that writes the arm into the input row; only a step holding the input's row lock writes or deletes one,
  and a step that finds one under the lock sends a stop first (no foreign key on that table, so the insert never waits on
  the step's own lock). The marker is written through its own small pool (`arm-intent-orm.ts`, with an acquire timeout),
  never through `getOrm()`: never take a second connection from the gate's pool while a step holds an input's lock, or a
  burst of urgent runs queued on that lock fills the pool and the lock holder waits forever. A phone records only
  the session a coach pressed Record for (`phone-device.ts`, `X-Camera-Credential`, its key in `recorder_keys` as
  `phone_credential`); removing it drops the credential at once. Nothing here stores a name, a check-in or a consent
  answer: counts and hold words only. Tenant erasure deletes every input at the provider before the rows (`erasure.ts`).

- A session's recording becomes its match video (ACA-2831, `session-videos.ts`, `camera-pitch.ts`; DPIA addendum
  section 9; behind the same two switches). The cron (`facilities-session-videos`, every five minutes) decides each
  recorded session of the last 30 days once it has settled (`sessionVideoReadiness`): picks one camera
  (`pickSessionSource`: most of the session recorded, then most of the pitch seen) and asks video-analysis'
  `fileSessionVideo` as the person who switched recording on (a server-built caller, no grants, tenant from our rows).
  Never file anything else than what the consent gate let a camera record, never hand a provider download address to
  anything but that call (`downloadLink`, 15 minutes, kept nowhere), and keep the decision in `camera_session_videos`
  (one row per session; a final state is never taken again; retries back off and stop at the 30-day line). While the
  switches are off nothing is filed. A camera's pitch marks come only from `recordCameraPitch` (video-analysis, as the
  coach who calibrated a match video of this camera); the share is the domain's `cameraPitchShare`, null when the marks
  can't say, and the list shows it as "sees N% of the pitch".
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
| Coach live views | `camera_live_views`, `camera_live_inputs`, `venue_recorders.live_venue_url` | internal | the coach's user id, camera, session, ways, times, a reason word and the venue ticket as SHA-256 only; a provider reference per camera (the ingest address is read from the provider for the box and never stored, logged or audited); the coach who opened a view is the only one who renews or ends it; rows go 30 days after a view opened |
| Cameras that stream themselves | `camera_stream_inputs`, `camera_stream_windows`, `camera_stream_retired`, `camera_stream_arm_intents`, `camera_phone_codes`, `venue_cameras.draft_until`, `recorder_keys` (`phone_code`, `phone_credential`) | internal | the provider's reference per camera and a key's last four characters only (the provider holds the only copy of a key; it is shown once to `cameras.manage` and never stored, logged or audited); who last saw a key and when; recording windows (camera, session, times, a count of who was checked in, a hold word); a phone's code and credential as SHA-256 only; the recordings themselves stay at the streaming provider, signed URLs only, purged after 30 days |
| Session videos and pitch marks (ACA-2831) | `camera_session_videos`, `venue_cameras.pitch_*` | internal | per recorded session: the camera and source chosen, how many files, the match id it became, a state and reason word, attempts and times; per camera: landmark keys with shares of the frame, the sport, the pitch size, the share of the pitch it sees, who marked it (a coach's user id) and when; never a picture, a name, a check-in or a consent answer; `cameras.view` sees the share; deleted with the academy |
| Venue recorder facts | `venue_recorders`, `venue_recorder_codes`, `recorder_found_cameras`, `venue_cameras`, `camera_session_recording`, `camera_arm_leases`, `camera_recordings`, `recorder_keys` (global) | internal | ids, times, counts and the academy's own words (camera, recorder names); camera make / model and a hash of its ONVIF address; the code and the credential as SHA-256 only; never a person, a check-in or a consent answer; `cameras.view` reads; the recordings themselves are `venue_recording` file slots (special care: children on video, sealed, purged after 30 days) |
| Off-peak price suggestion: proposer and decider user ids, prices, counts (ACA-1495) | `space_price_suggestions` | internal | no personal data: user ids only, `basis` holds counts; `facilities.manage` staff at the space; erased with the academy; audit holds ids and numbers |
| Events and parties packages and their sales (ACA-1498) | `hire_packages`, `hire_package_sales` | internal | no personal data: the academy's offer (name, prices, counts) and, per package quote, ids, counts and minor units (approver user id, held booking, guest invoice id); the hirer's contact stays on `hire_quotes` and, while a pay link is out, on the held `facility_bookings` row (external hirer, as any external hire); `facilities.manage` staff; erased with the academy; audit holds ids, words and numbers; the public offer read (`siteHirePackages`) returns package names, prices and space and extra names only |
- Satellite imagery key (E2, `map-imagery.ts`): `GET /facilities/map/imagery` hands a signed-in person with `facilities.view` the Esri basemap style address (key included) only when the request's Origin / Referer is an Academorix host (https `*.academorix.com` / `.online`) or http localhost; any other host gets `available: false`. The key is the Encore secret `EsriApiKey` read through `readAppSecret`; it is a public, referrer-restricted Basemaps-only ArcGIS key, never logged, audited or kept by the client (`gcTime: 0`).
- Custom-domain imagery proxy (ACA-1914, `map-imagery-proxy.ts`, pure rules in `map-imagery-core.ts`): on an academy's own console domain the key never reaches the browser. The custom-host Worker sets `X-Academorix-Custom-Host` (dropping any visitor-sent value); the host counts only when tenancy `customHostTenant` maps it to the caller's ACTIVE academy, else `venueImagery` says `available: false` and the proxies answer `not_found` (unverified host and another academy's domain alike). Then `venueImagery` answers the same-origin `…/api/facilities/map/imagery/style`, and `GET /facilities/map/imagery/style`, `/tiles/:source/:z/:x/:y`, `/sprite/:id/:file`, `/glyphs/:fontstack/:range` (raw, `auth: true`, `facilities.view`) fetch from Esri server-side with the key as `token` and a Referer on an Academorix host. Upstreams come only from Esri's own style and must be https `*.arcgis.com` (anything else refused); the style's sources, sprites and glyphs are rewritten to the proxy routes and checked for any key or `token=` before it goes out; no upstream header is passed on but the content type. In-process cache keyed by coordinates, kept no longer than Esri's Cache-Control / Expires (24 h cap), no prefetch. Per-academy limit `IMAGERY_PROXY_MAX_PER_MINUTE` (shared-cache counter `map-imagery-limit.ts`, academy id hashed), 429 + Retry-After over it. "Powered by Esri" stays on the map. Academorix hosts keep the direct key, unchanged.
- A `null` scope in `can` / `requirePermission` means "no scope filter": true when ANY grant anywhere carries the permission. It is only ever a gate ("may this caller do this anywhere") followed by the exact check at the record's scope. "At the academy level" is the academy's ROOT scope path (`academyRootPath()` in `hire-shared.ts`, from `tenancy.rootScope()`), never `null`: a quote with no space is managed there.
