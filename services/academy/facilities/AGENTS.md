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

## PII

| Data                              | Table                                  | Class    | Notes                                                   |
| --------------------------------- | -------------------------------------- | -------- | ------------------------------------------------------- |
| External hirer name, email, phone | `facility_bookings`                    | pii      | external hires only; shown to `facilities.view` holders |
| Member hirer name + user id       | `facility_bookings`                    | pii      | the member sees their own; staff with `facilities.view` |
| Booking / block creator ids       | `facility_bookings`, `facility_blocks` | internal | user ids only                                           |
| Recurring hirer name, email, phone | `facility_hire_series` | pii | same as a single hire: external hirers only; `facilities.view` holders and the member hirer |
| Deposit kept reason | `facility_bookings.deposit_note` | internal | shown to the hirer and `facilities.view` holders; no card or bank data (refunds go to the wallet) |

## Generated files

- The service is declared in `service.declaration.ts` (literals only; the generator reads it, never runs it).
  `node tools/scripts/gen-service.mjs academy/facilities` writes `encore.service.ts`, `db.ts`, `orm.ts`,
  `cache.ts`, `audit-publish.ts`, `support-recorder.ts`, `erasure.ts` and `api.ts`; `--check` exits 1 when one is
  stale, missing or edited by hand. **Never edit those eight files**: change the declaration and run the command.
- Eleven endpoints are generated (the handlers are plain functions in `facility-console.ts`, `facility-app.ts`,
  `venue-reads.ts` and `venue-live.ts`). The rest are written by hand in `bookings.ts`, `blocks.ts`,
  `facility-writes.ts`, `series.ts`, `venues.ts`, `venue-draft-ai.ts` and the `demo-*.ts` files, each listed
  under `handWritten` in the declaration with the reason. A new endpoint goes in the declaration when it has
  one transaction and one audit line; a write that records its audit with a `dedupeKey` after several
  publishes stays by hand.
- `wire.ts` holds the wire types and `context.ts` what the handlers share (the context a check needs, the views,
  the preview, the occupancy publish). `api.ts` is only the generated endpoints, so a type or a helper never
  goes there.
