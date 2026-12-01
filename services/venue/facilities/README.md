# facilities (`services/venue/facilities`)

Facilities & bookings (M11). A facility IS a scheduling resource (`res_…`): scheduling owns
resources and sessions (read through its internal `occupancy`; name / capacity edits and
sub-divisions go through `updateResource` / `subdivideResource`). This service owns what sits
on top: opening hours, pricing, public-booking rules, blackouts / maintenance, and bookings
(academy holds and member / external hires). Every booking is checked by the same conflict
engine sessions use (`checkBooking` in `@academorix/domain` `facilities/`), and every booking
or block change is published so scheduling sees it in return.

| Endpoint                  | Method | Path                                        | Permission               | Notes                                                              |
| ------------------------- | ------ | ------------------------------------------- | ------------------------ | ------------------------------------------------------------------ |
| `facilities`              | GET    | `/facilities`                               | `facilities.view`        | inherited hours / pricing, blocks, upcoming bookings               |
| `updateFacility`          | PATCH  | `/facilities/:resourceId`                   | `facilities.manage`      | optimistic lock (`version`); prices in the academy's currency      |
| `subdivideFacility`       | POST   | `/facilities/:resourceId/subdivide`         | `facilities.manage`      | half pitches, lanes, courts (scheduling creates them)              |
| `addFacilityBlock`        | POST   | `/facilities/blocks`                        | `facilities.manage`      | `dryRun`; clashing bookings refuse unless `cancelClashingBookings` |
| `removeFacilityBlock`     | PUT    | `/facilities/blocks/:blockId/remove`        | `facilities.manage`      | kept for history (`removed_at`)                                    |
| `setFacilitySettings`     | PUT    | `/facilities/settings`                      | `facilities.manage`      | app-booking switch + billing currency                              |
| `facilityBookings`        | GET    | `/facilities/bookings`                      | `facilities.view`        | window, under the caller's grants                                  |
| `previewFacilityBooking`  | POST   | `/facilities/bookings/preview`              | `facilities.book`        | issues + quote, no writes                                          |
| `createFacilityBooking`   | POST   | `/facilities/bookings`                      | `facilities.book`        | hold (academy use) or hire; advisory lock per tenant               |
| `cancelFacilityBooking`   | PUT    | `/facilities/bookings/:bookingId/cancel`    | `facilities.book`        | a paid hire is refunded from its order first                       |
| `facilityDay`             | GET    | `/facilities/day`                           | `facilities.view`        | day board: open hours + sessions / bookings / blocks               |
| `facilityUtilisation`     | GET    | `/facilities/utilisation`                   | `facilities.view`        | ≤ 3 months, hire revenue                                           |
| `bookableFacilities`      | GET    | `/facilities/bookable`                      | `facilities.book_public` | the app: spaces opted in, with prices + rules                      |
| `facilityAvailability`    | GET    | `/facilities/availability`                  | `facilities.book_public` | free starts with quotes                                            |
| `bookFacility`            | POST   | `/facilities/book`                          | `facilities.book_public` | member hire → `pending_payment`, billed by commerce                |
| `myFacilityBookings`      | GET    | `/facilities/my-bookings`                   | the caller's own         |                                                                    |
| `cancelMyFacilityBooking` | PUT    | `/facilities/my-bookings/:bookingId/cancel` | the caller's own         | before the space's cut-off                                         |
| `attachBookingOrder`      | POST   | `/internal/facilities/bookings/order`       | internal (commerce)      | the member hire's order id + number                                |
| `confirmBookingPayment`   | POST   | `/internal/facilities/bookings/paid`        | internal (commerce)      | `pending_payment` → `confirmed`, idempotent                        |
| `siteSpaceAvailability`   | POST   | `/internal/facilities/hire/site-availability` | internal, no caller    | V18: free / not available quarter-hour runs of one space for hire over 1–14 days, for a website; tenant resolved from the host by the caller; flag `facilities.hireIncome` + hire terms, else `not_found`; never why or by whom |

**Venue shape (Venue in 3D, ADR 0058).** A venue's shape is one `VenueModel` document (`@academorix/venue`):
`venue_models` holds the draft per venue resource, `venue_versions` every published version (migration 3, RLS ENABLE
+ FORCE). Places only. `venues.ts`:

| Endpoint              | Method | Path                                                  | Permission          | Notes                                                    |
| --------------------- | ------ | ----------------------------------------------------- | ------------------- | -------------------------------------------------------- |
| `venues`              | GET    | `/facilities/venues`                                  | `facilities.view`   | status (not set up, draft, published), placed / spaces   |
| `venueModel`          | GET    | `/facilities/venues/:venueId/model`                   | `facilities.view`   | the published model; `?draft=true` for `facilities.manage` |
| `venueVersions`       | GET    | `/facilities/venues/:venueId/versions`                | `facilities.manage` | newest first                                             |
| `saveVenueDraft`      | PUT    | `/facilities/venues/:venueId/draft`                   | `facilities.manage` | `draftVersion` optimistic lock; links only to spaces under the venue |
| `publishVenue`        | POST   | `/facilities/venues/:venueId/publish`                 | `facilities.manage` | refused while the model's own checks fail                |
| `restoreVenueVersion` | POST   | `/facilities/venues/:venueId/versions/:version/restore` | `facilities.manage` | publishes the old version again as a new one             |

Audit: `venue.draft_saved`, `venue.published`, `venue.restored` (versions and counts only). Autosave runs about every
1.5 s, so a `venue.draft_saved` record is written at most once per person and venue per 10 minutes (and at once for a
new row, another person's save, or any save inside a support session); publish and restore always record. Inside an
Impersonation Session the actor is the operator and the record's reason names the support session and grant ids; the
rows' `updated_by` / `published_by` name the operator too, so the history and the audit agree.

Write rules (`venues.ts`):

- **Draft version in the UPDATE.** Save, publish and restore update the row `WHERE draft_version = <the version the
  person edited on>`; zero rows is the same `aborted` "this venue changed while you were editing". Two saves on one
  version cannot both win.
- **Restore never drops unpublished work silently.** With `draftVersion` in the request it must be the current one;
  without it, restore is refused unless the draft equals the live published model.
- **Publish re-checks links.** `checkVenue` runs with the venue's current schedule spaces; a shape linked to a space
  that is archived or moved out blocks the publish ("not placed yet" never does).
- **Audit after commit (known, accepted).** A write's audit record is published after the database commit. If that
  publish fails, the person's retry (same key) runs the write again: a publish then makes a second version with the same
  content. History is append-only and nothing is lost; the duplicate is harmless and visible in the version list.
- **The version list** reads up to 100 full models to count each one's spaces (manage-only, history of one venue): a
  column with the count would need a migration; left until a venue has a long history.
- **Version note** (publish): trimmed, 160 characters, refused when it holds an email address or a phone number. The
  guard is best effort, so the field is classed `personal` (`field-classes.ts`, the AGENTS.md PII table) and is read only
  in the `facilities.manage` version list.

Live state (`venue-live.ts`, `venue-live-state.ts`, pure): `venueLive` (`GET /facilities/venues/:venueId/live`,
`facilities.view`) answers what is on each drawn space at a moment. **L2: a free-text title never reaches the wire.** A
session's `line` is its team's name (or "Session"), a staff hold's is "Held", a hire's is "Hired"; the wire has no
person, no title and no hirer. Check-in counts come from attendance (`attendance.checkedInCountsFor`, internal, counts
only: athletes marked present or late) for the sessions running now; when attendance cannot answer, `checkInsCounted`
is false and the page says "expected", never a wrong zero. `draftVenueFromText` (`venue-draft-ai.ts`, E5) drafts a model from a
description through the AI engine; nothing is saved by it.

Draft from a picture (E6), the half that does not call the AI service (`venue-draft-picture.ts`, pure): the manager's OWN
picture (never a provider's map or satellite picture) plus one marked known length give a scale; a plan in picture
pixels (what a vision model would answer, read by `readPicturePlan`) becomes the compact plan in metres
(`proposalFromPicture`) with the plot's size and every space's position and size marked "check this"; a shape outside
the plot is sent back, never moved. The prompts and limits (PNG / JPEG / WebP, 10 MB) are there too. The endpoint that
sends the picture to the model is not built: `services/platform/ai` `generate` takes text only today.

Crossings out of Venue (PRODUCT-BOUNDARIES: Venue should need nothing from the Academy; today it reads it):
`scheduling.occupancy` (sessions, teams, resources under the venue: `venues.ts`, `venue-live.ts`), `scheduling.teamsInfo`
(team names for lines, kept a minute per academy; returns whole rosters, to be replaced by a `teamName` on the occupancy slot),
`attendance.checkedInCountsFor` (counts of athletes in per running session), `ai.generate`
(`venue-draft-ai.ts`, the kernel). The `@academorix/venue` package imports no other workspace package.

Every write takes an `Idempotency-Key` (24 h, per tenant) and publishes `audit-recorded`
(`facility.*`, `facility_booking.*`).

**Events.** Publishes `facility-occupancy-changed` v1 (scheduling's conflict engine sees
bookings and blocks), `booking-created` v1 and `booking-cancelled` v1. **Commerce must
subscribe** to the last two (apps/academorix/docs/src/internal/standards/backend-events.md): open the member hire's order and call
`attachBookingOrder`, call `confirmBookingPayment` when it's paid, void the unpaid order on
cancel.

**Settings.** The app-booking switch and the hire currency are Settings Service keys
(`facilities.publicBooking.enabled`, `facilities.currency` — `settings-definitions.ts`), read and
written through `settings.ts`; an academy's former `facility_settings` row moves on first read and
is then deleted (the table is dropped once every academy has moved).

Tests: `facilities.test.ts` (console, public booking, isolation), `settings.test.ts` (the move),
`venues.test.ts` (the venue shape), `hire-income.test.ts` (terms and extras, flag on and off), `hire-quotes.test.ts` (quotes), `isolation.test.ts`, `migrations.test.ts`.

## Use and money by space, off-peak price suggestions (ACA-1495, LV8; flag `facilities.spaceMoney`)

Threat model: `apps/academorix/docs/src/internal/security/threat-model-space-money-aca-1495.md`. Every endpoint checks, in this order and before any
read, write or replay: the session's academy, the flag `facilities.spaceMoney` (off everywhere: `not_found`,
`facilities_space_money_not_available`), the money gate (`payments`, ACA-2235: `money_module_off`, `gate.ts`
`moneyGate`), then `facilities.manage` somewhere and at each space's own scope (anything else is `not_found`). Pure rules
in `space-money-core.ts` (integer minor units and basis points only, `floorDiv` / `ceilDiv`, never a float); endpoints in
`space-money.ts`; table `space_price_suggestions` (migration 15, RLS ENABLE + FORCE, number above every facilities
migration in flight, ACA-2851).

| Endpoint                 | Method | Path                                                       | Permission                                 | Notes |
| ------------------------ | ------ | ---------------------------------------------------------- | ------------------------------------------ | ----- |
| `spaceUse`               | GET    | `/facilities/space-money/use`                              | `facilities.manage` at each space          | `from`, `to` (≤ 366 days), `bucket` day (≤ 62 days) / week / month; open, used, peak / off-peak minutes, utilisation bps, confirmed hire income (frozen price before tax), awaiting-payment apart, other currencies counted only |
| `priceSuggestions`       | GET    | `/facilities/space-money/suggestions`                      | `facilities.manage` at each space          | `show` live (default) / all; `canPropose` / `canDecide` / `canWithdraw` / `canDismiss` are the server's answers |
| `runPriceSuggestions`    | POST   | `/facilities/space-money/suggestions/run`                  | `facilities.manage` at each space          | the last 56 days (ending yesterday); a space with its OWN price, ≥ 20 h open off-peak time; off-peak use < 20% → −20%, < 40% → −10%, > 85% → +10% (never above peak), rounded to a price step; supersedes open ones; skips a space with a proposal waiting; one AI call for the sentences |
| `proposePriceChange`     | PUT    | `/facilities/space-money/suggestions/:suggestionId/propose`  | `facilities.manage` at the space           | open only; whole minor units, ≠ today, ½–1½ × today, ≤ peak; a person only (no API key, no system job), not in a support session |
| `approvePriceChange`     | PUT    | `/facilities/space-money/suggestions/:suggestionId/approve`  | `facilities.manage` at the space           | a SECOND manager (never the proposer, never in a support session), exactly the proposed price, on the profile version it was made on; the space's off-peak price changes in the same transaction under the facilities lock |
| `rejectPriceChange`      | PUT    | `/facilities/space-money/suggestions/:suggestionId/reject`   | `facilities.manage` at the space           | a second manager; nothing changes |
| `withdrawPriceChange`    | PUT    | `/facilities/space-money/suggestions/:suggestionId/withdraw` | the proposer (with `facilities.manage`)    | nothing changes |
| `dismissPriceSuggestion` | PUT    | `/facilities/space-money/suggestions/:suggestionId/dismiss`  | `facilities.manage` at the space           | open only; nothing changes |

Statuses: `open` → `proposed` → `applied` | `rejected` | `withdrawn`; `open` → `dismissed` | `superseded`; a live one
past `expires_at` (14 days) reads and becomes `expired`. The database holds the second-person rule too (CHECK). The
Assistant (`ai.generate`, capability `facilities.price-suggestion`, operator switch `ai.capabilities.off`) sees words
only and writes one sentence per suggestion through a tool; a sentence with a digit, a currency, a percentage, a link or
markup is replaced by the fixed one, as is every sentence while the academy's AI is off or refuses. Audit:
`price_suggestion.made`, `price_suggestion.dismissed`, `price_change.proposed`, `price_change.applied`,
`price_change.rejected`, `price_change.withdrawn` (ids, prices and counts only). The client contract and hooks and the
screens (`apps/venue` VenueUse, HirePricesSheet) wait for ACA-2653. Tests: `space-money-core.test.ts` and
`space-money-gates.test.ts` (pure), `space-money.test.ts` (Encore).

## Events and parties packages (ACA-1498, LV12; flag `facilities.eventPackages`)

Threat model: `apps/academorix/docs/src/internal/security/threat-model-event-packages-aca-1498.md`. A package is a packaged event or party: spaces of
one branch, a set length (quarter hours, up to a day), a VAT-included price in integer minor units, the extras included,
the most guests and an optional own deposit (null = the space's). It is sold through the one quote flow: a hire quote
made from it (`createHireQuote` / `replaceHireQuote` with `packageId` and `guests`; the end follows from the length; the
lines are the package at its price, its included extras at 0 and `extras` as add-ons at the catalogue's price; the
deposit follows the hire's rule), a second manager's approval when anyone under 18 takes part, and a guest pay link.
Every endpoint checks, in this order and before any read, write or replay: the session's academy, `facilities.hireIncome`
and `facilities.eventPackages` (both off everywhere: `not_found`), the money gate (`payments`, ACA-2235:
`money_module_off`), then `facilities.view` / `facilities.manage` and the exact check at the package's or quote's scope
(anything else is `not_found`). Pure rules in the domain package (`facilities/hire-packages.ts`); endpoints in
`hire-packages.ts`; tables `hire_packages` and `hire_package_sales` (migration 16, RLS ENABLE + FORCE, numbered above
every facilities migration in flight, ACA-2851).

| Endpoint                 | Method | Path                                                  | Permission                         | Notes |
| ------------------------ | ------ | ----------------------------------------------------- | ---------------------------------- | ----- |
| `hirePackages`           | GET    | `/facilities/hire/packages`                           | `facilities.view` at each package  | managers also see switched-off ones; `canManage` is the server's answer |
| `createHirePackage`      | POST   | `/facilities/hire/packages`                           | `facilities.manage` at every space | the academy's currency; included extras switched on and offered on every space of the package |
| `updateHirePackage`      | PUT    | `/facilities/hire/packages/:packageId`                | `facilities.manage`                | optimistic version; quotes already made keep their price (they record the version) |
| `setHirePackageActive`   | PUT    | `/facilities/hire/packages/:packageId/active`         | `facilities.manage`                | off: no new quote from it |
| `approvePackageQuote`    | POST   | `/facilities/hire/quotes/:quoteId/approve`            | `facilities.manage` at the quote   | anyone under 18 takes part: a SECOND manager, never the maker, never in a support session (DB CHECK too), once, before a pay link |
| `sendPackagePayLink`     | POST   | `/facilities/hire/quotes/:quoteId/pay-link`           | `facilities.manage` at the quote   | a sent, open, unpaid quote: holds the space once (a pending booking, the booking clash check), commerce issues the quote's one guest invoice (`hire-quote:<quoteId>`, total = `dueNowMinor` or nothing is created) and mints a fresh link each call that stops at the quote's `validUntil`; the token is answered once, never stored; a quote closed or lapsed meanwhile gets no link |
| `withdrawPackagePayLink` | POST   | `/facilities/hire/quotes/:quoteId/pay-link/withdraw`  | `facilities.manage` at the quote   | commerce voids the unpaid invoice (a paid one is refused), the held space is let go, the sale is `withdrawn` for good (replace the quote to sell again) |
| `siteHirePackages`       | POST   | `/internal/facilities/hire/site-packages` (internal)  | none (tenant from the website host) | the public offer for apps/sites: switched-on packages, names, prices, space and extra names only; `not_found` while hire, packages or payments are off |

Sale states: `quoted` → `awaiting_payment` → `paid`; `quoted` / `awaiting_payment` → `withdrawn`. Commerce's
`guest-invoice-paid` (the signed provider path) reaches the subscription `facilities-package-paid` (`onPackagePaid`):
only an exact match of amount, currency, invoice and state confirms the held booking (deposit `held`), accepts the
quote and marks the sale paid, once; anything else changes nothing and is logged with ids only. A matching payment that
settles after the quote's validity (the provider's `paidAt`) or for a quote no longer sent or viewed is recorded on the
sale but accepts nothing: the quote settles expired, the held space is let go and the refund goes through Payments. A
quote with a link out can't be declined or replaced (both take the facilities lock the hold takes) and is never expired
by a read; its held booking can't be cancelled by hand. After the
event `settleFacilityDeposit` releases the deposit from the quote's guest invoice, the way it was paid (commerce
`releaseBookingDeposit` with the invoice's `externalRef`; never a wallet), keyed per booking. Audit:
`hire.package_created`, `hire.package_updated`, `hire.package_switched`, `hire.package_quote_approved`,
`hire.package_pay_link_sent`, `hire.package_pay_link_withdrawn`, `hire.package_paid` (ids, words and minor units only,
never a hirer's detail, a package's name or a token). The contract and generated hooks are in `@academorix/api`
(`hire.ts`, `useHirePackages` …); the screens (apps/venue, apps/sites public offer) wait for their board and ACA-2653.
Tests: the domain's `facilities/hire-packages.test.ts` (pure), `hire-packages.test.ts` (Encore).

## Recurring hires and deposits (row 2.34)

`series.ts`: a hire series is a weekly rule (weekdays × a local time window, every N weeks, up to
60 dates within a year — `@academorix/domain` `facilities/series`). Every occurrence is an ordinary
`facility_bookings` row carrying `series_id`, checked by the same conflict engine inside the
tenant's booking lock; clashing dates are left out and listed (`skipped_dates`).
`facilityHireSeries`, `previewFacilityHireSeries`, `createFacilityHireSeries` (`facilities.book`),
`skipFacilityHireOccurrence` (cancel one date), `cancelFacilityHireSeries` (every future date).

A priced space may set a refundable deposit (`pricing.depositMinor`). It rides on the hire's
order (first occurrence of a series) as its own line (`booking-created.depositMinor`); a member's
is `pending` until paid, then `held`; an external hirer's is recorded as `held` at the desk.
`settleFacilityDeposit` (`PUT /facilities/bookings/:bookingId/deposit`, `facilities.manage`, after
the hire ended or was cancelled): `release` refunds that line to the hirer's wallet through
commerce (`releaseBookingDeposit`, internal) or `keep` with a reason the hirer sees. Table
`facility_hire_series` (migration 2, RLS ENABLE + FORCE).

## Venue income: terms and extras (wave 6, slice 2; flag `facilities.hireIncome`)

Plan: `cbc6fc6270:docs/plans/venue-income-backend-2026-11-17.md`. The flag is **off everywhere**: every endpoint below answers
`not_found` (`facilities_hire_not_available`) for a caller with an academy, before any read, write or permission-dependent
answer (a caller with no active academy, such as an operator, or an authority principal is refused by the session check
first, with its own answer), and nothing is
stored. The pure rules are `@academorix/domain` `facilities/hire-quotes` (`validateTerms`, `validateExtra`, endings,
kinds, units): never re-implemented here. Tables (migration 4, new tables only, RLS ENABLE + FORCE): `hire_terms` (one
row per space for hire; no row = not for hire) and `hire_extras` (the catalogue; `space_ids` = resource ids it is offered
on, empty = every space for hire). No hirer data in either. `hire-terms.ts`, `hire-extras.ts`, `hire-shared.ts` (the flag
check). The generated client and the api package do not carry these endpoints yet: the console cannot call them until a
later slice adds them (the flag keeps them dark).

| Endpoint             | Method | Path                                    | Permission                                  | Notes                                                                                   |
| -------------------- | ------ | --------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------- |
| `hireTerms`          | GET    | `/facilities/hire/terms`                | `facilities.view`                           | terms of every space the caller may see, `canManage` per space                          |
| `setHireTerms`       | PUT    | `/facilities/hire/terms/:spaceId`       | `facilities.manage` at the space            | `version` optimistic (0 = new); a hall, court, pitch, pool or lane only (not a venue)   |
| `setHireTermsOff`    | PUT    | `/facilities/hire/terms/:spaceId/off`   | `facilities.manage` at the space            | removes the row, same `version` rule; nothing there = `not_found`                       |
| `hireExtras`         | GET    | `/facilities/hire/extras`               | `facilities.view`                           | active extras; managers also see the switched-off ones                                  |
| `createHireExtra`    | POST   | `/facilities/hire/extras`               | `facilities.manage`                         | `priceMinor` whole minor units >= 0; `spaceIds` of this academy's hireable spaces       |
| `updateHireExtra`    | PUT    | `/facilities/hire/extras/:extraId`      | `facilities.manage` at the extra's branch   | whole record, `version` optimistic                                                      |
| `setHireExtraActive` | PUT    | `/facilities/hire/extras/:extraId/active` | `facilities.manage` at the extra's branch | on / off, `version` optimistic                                                          |

An extra belongs to the branch of the first space it is offered on (offered everywhere: the shallowest branch the caller
manages) and is changed only by someone who manages that branch. Writes carry the version in the UPDATE itself, so two
writes on one version cannot both win. A space or extra of another academy, or one that never was, is `not_found` /
`invalid_argument` with the same words. Audit (ids, words and numbers only, never an extra's name): `hire.terms_set`,
`hire.terms_off`, `hire.extra_created`, `hire.extra_updated`, `hire.extra_switched`.

## Venue income: quotes (wave 6, slice 3; flag `facilities.hireIncome`)

The manager's side only: no public endpoint, no payment, no booking (the hirer's side is slice 4). Same flag rule as above:
every endpoint calls `requireHireOn` first, and all five are `sensitive: true` (no payloads in traces: they carry a hirer's name,
email and phone). A quote is one document (a hire with its extras, a sponsorship, a group deal or
another one-off), numbered `QT-<year>-NNNN` per academy and year: `hire_quote_counters` (written with SQL, no entity, like
commerce's counters) is bumped by `INSERT ... ON CONFLICT DO UPDATE ... RETURNING` in the same transaction as the quote
insert, so two quotes never share a number and a failed insert burns none. Tables (migration 5, new tables only, RLS ENABLE
+ FORCE): `hire_quotes` (lines and totals as jsonb of integer minor units, `UNIQUE (tenant_id, number)`, CHECKs on kind,
status, VAT mode, VAT 0 to 2500 bps, pay-to-confirm 0 to 10000 bps, deposit 0 to 1,000,000,000, 1 to 50 lines, text lengths)
and `hire_quote_counters`. `hire-quotes.ts` (endpoints), `hire-shared.ts` (the wire, validators and limits). The pure rules are
the domain's (`hireQuoteLines`, `quoteTotals`, `canMoveQuote`, `formatQuoteNumber`, `quoteExpired`, `windowProblem`,
`hireRoute`): never re-implemented here.

| Endpoint             | Method | Path                                      | Permission                                         | Notes                                                                                                   |
| -------------------- | ------ | ----------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `createHireQuote`    | POST   | `/facilities/hire/quotes`                 | `facilities.manage` at the space (none: academy)   | a DRAFT; `route` in the answer (`approval` when `minorsTakePart`); idempotent                           |
| `hireQuotes`         | GET    | `/facilities/hire/quotes`                 | `facilities.manage` (managers only)                | `?status=&kind=`, newest first, 100; an overdue sent / viewed quote is settled to `expired` on the read |
| `hireQuote`          | GET    | `/facilities/hire/quotes/:quoteId`        | `facilities.manage` at the quote's scope           | the hirer's contact is in the answer (managers only); anything else `not_found`                         |
| `setHireQuoteStatus` | PUT    | `/facilities/hire/quotes/:quoteId/status` | `facilities.manage` at the quote's scope           | `{version, to}`: `sent`, `declined`, `expired` along `canMoveQuote`; `viewed` / `accepted` / `replaced` refused |
| `replaceHireQuote`   | POST   | `/facilities/hire/quotes/:quoteId/replace` | `facilities.manage` at the quote's scope          | new DRAFT (new number), old = `replaced` + `replacedBy`, one transaction; sent / viewed only, same kind  |

How a quote is built. A hire needs `spaceId`, `start`, `end` and `extras` (`{extraId, count}`: active and offered on that
space); the window is checked with `windowProblem` against the space's `hire_terms` (a space with no terms is refused:
`facilities_hire_quote_space_not_for_hire`), at most 14 days; lines come from `hireQuoteLines` with the space's inherited price
(`effectivePricing`); VAT is included; it is paid in full to confirm (10000 bps). The deposit is the price's `depositMinor`,
only while `facilities.hireDeposits` is on for the academy and only when nobody under 18 takes part. Other kinds take free
`lines` (`name` 1 to 80 characters, `quantity` above 0 with at most two decimals, `unitMinor`; the server computes
`round(quantity x unitMinor)`), VAT added, no deposit, `payToConfirmBps` 0 to 10000 (default 5000); they may name the space they
concern, else they sit at the academy level (`facilities.manage` with no scope, stored on the shallowest space the caller
manages). The hirer's name and email are required on every kind. **VAT rate:** the academy's own, never a request field: the
server reads it from the academy's invoicing entity at the quote's scope (`tenancy.invoicingEntity` + `entityTaxRegime`, as
commerce does for an invoice; `hire-tax.ts`), 0 while the entity is not yet registered for VAT. An academy with no invoicing
entity (or a tax number that does not fit its country) is refused: `facilities_hire_quote_needs_invoicing_entity`, "set the
academy's invoicing entity before making a quote". A replacement re-reads the rate. The number's year is the academy's
calendar year in its own zone, not the UTC year. **Under 18:** `minorsTakePart: true` keeps the status `draft`, answers `route: "approval"` (`hireRoute`), takes
no deposit and charges nothing. **Validity:** `validUntil` in the future, at most 90 days ahead; a draft goes out only while it
is still ahead; a sent or viewed quote read after it becomes `expired` on that read (no scheduled job). Amounts are capped (a line
and a total AED 10,000,000.00 and 20,000,000.00). Nothing here checks the space is free: availability is checked when an accepted
quote becomes a booking (slice 4). Audit (ids, kind, status words, number and total only; never a hirer's detail or a line's
name): `hire.quote_created`, `hire.quote_status`, `hire.quote_replaced`. Erasure: the academy's `hire_quotes` and
`hire_quote_counters` rows go with every other tenant table (`erasure.ts` deletes every RLS table; tested).
