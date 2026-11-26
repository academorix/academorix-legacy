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
- Venue income (`hire-*.ts`, flag `facilities.hireIncome`, off everywhere): every endpoint calls `requireHireOn` first and answers `not_found` while the flag is off for the caller's academy, before any read or write (a caller with no academy, such as an operator, is refused by the session check first). The pure rules (`validateTerms`, `validateExtra`) are the domain package's: never re-implement them. A price is integer minor units. `hire_terms` and `hire_extras` hold no person; a hirer's contact (slice 3) goes in the PII table below when it exists. Hire writes carry the optimistic version in the UPDATE; the audit holds ids, words and numbers, never an extra's name.

## PII

| Data                              | Table                                  | Class    | Notes                                                   |
| --------------------------------- | -------------------------------------- | -------- | ------------------------------------------------------- |
| External hirer name, email, phone | `facility_bookings`                    | pii      | external hires only; shown to `facilities.view` holders |
| Member hirer name + user id       | `facility_bookings`                    | pii      | the member sees their own; staff with `facilities.view` |
| Booking / block creator ids       | `facility_bookings`, `facility_blocks` | internal | user ids only                                           |
| Recurring hirer name, email, phone | `facility_hire_series` | pii | same as a single hire: external hirers only; `facilities.view` holders and the member hirer |
| Deposit kept reason | `facility_bookings.deposit_note` | internal | shown to the hirer and `facilities.view` holders; no card or bank data (refunds go to the wallet) |
| Venue version note | `venue_versions.note` | personal | a manager's short remark about a published version (free text, kept to 160 characters); `cleanVersionNote` refuses an email address or a phone number, but that guard is best effort, so the field is classed `personal` (`field-classes.ts`); read only in the `facilities.manage` version list, never on the live wire or in an audit value |
- Satellite imagery key (E2, `map-imagery.ts`): `GET /facilities/map/imagery` hands a signed-in person with `facilities.view` the Esri basemap style address (key included) only when the request's Origin / Referer is an Academorix host (https `*.academorix.com` / `.online`) or http localhost; any other host gets `available: false` (custom domains need a server-side tile route, a separate piece). The key is the Encore secret `EsriApiKey` read through `readAppSecret`; it is a public, referrer-restricted Basemaps-only ArcGIS key, never logged, audited or kept by the client (`gcTime: 0`).
