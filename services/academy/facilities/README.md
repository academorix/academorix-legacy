# facilities (`services/academy/facilities`)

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

Audit: `venue.draft_saved`, `venue.published`, `venue.restored` (versions and counts only).

Every write takes an `Idempotency-Key` (24 h, per tenant) and publishes `audit-recorded`
(`facility.*`, `facility_booking.*`).

**Events.** Publishes `facility-occupancy-changed` v1 (scheduling's conflict engine sees
bookings and blocks), `booking-created` v1 and `booking-cancelled` v1. **Commerce must
subscribe** to the last two (docs/standards/backend-events.md): open the member hire's order and call
`attachBookingOrder`, call `confirmBookingPayment` when it's paid, void the unpaid order on
cancel.

**Settings.** The app-booking switch and the hire currency are Settings Service keys
(`facilities.publicBooking.enabled`, `facilities.currency` — `settings-definitions.ts`), read and
written through `settings.ts`; an academy's former `facility_settings` row moves on first read and
is then deleted (the table is dropped once every academy has moved).

Tests: `facilities.test.ts` (console, public booking, isolation), `settings.test.ts` (the move),
`venues.test.ts` (the venue shape), `isolation.test.ts`, `migrations.test.ts`.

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

## Generated files

`service.declaration.ts` declares the service (name, middlewares, database, idempotency, audit, erasure, topics and
eleven of the endpoints). `node tools/scripts/gen-service.mjs academy/facilities` turns it into `encore.service.ts`,
`db.ts`, `orm.ts`, `cache.ts`, `audit-publish.ts`, `support-recorder.ts`, `erasure.ts` and `api.ts`; add `--check`
to verify them (exit 1 if one is stale, missing or edited by hand). These eight files are generated: edit the
declaration, never them. The other endpoints stay by hand (the reason of each is in `handWritten`): the bookings in
`bookings.ts`, blocks in `blocks.ts`, the two live-announcing console writes in `facility-writes.ts`, recurring hires
and deposits in `series.ts`, venue writes in `venues.ts`, "describe it" in `venue-draft-ai.ts`. The wire types are in
`wire.ts`; what handlers share is in `context.ts`.
