# scheduling — agent notes

- Resources, sessions and recurring series (RFC 5545 RRULE). Attendance is a separate service.
- Conflict engine runs before every write inside the tenant advisory lock; failures are
  `failed_precondition`.
- Calendar feeds carry revocable tokens (hash + last 4 stored; token shown once at creation).
- Publish `session-changed` after every write; attendance and notifications subscribe.
- Season calendar, breaks and the branch's time zone live here.
- `sessionsBetween` (internal) returns every match, earliest first, paging by start + id in batches
  of 300 (including ties at a page boundary; ordered and paged on `(starts_at to the
  millisecond, id)`, the cursor carried from the row as read, so sub-millisecond times and a row
  deleted between pages are safe). Never a short list read as
  complete: over `SESSIONS_BETWEEN_CEILING` (5,000) matches it answers `resource_exhausted`
  (`scheduling_too_many_sessions`). A caller that needs one day narrows
  it: `startingToday` (the academy's local day), `teamIds`, `mine` (the caller's own grants, from
  AuthData), `scheduledOnly`. Attendance's registers today and safety's family views do. A preview
  asks for `first` (1 to 300, earliest first; safety's settings ratio preview asks for 8).
  `sessionsInfo` (internal) reads up to 300 sessions by id, in the order asked, unknown ids left
  out; more than 300 is `invalid_argument` (callers batch).
  Payroll refuses a month over the ceiling (`finance_too_many_sessions_in_month`) or a schedule it
  can't read (`finance_schedule_unavailable`) rather than paying it as no sessions.
- Session coaches (`createSessions`, `moveSession` with `coachStaffIds`): a coach who isn't one of
  the team's coaches (and wasn't already on the session) passes safety's vetting gate
  (`lib/staff-clearance.ts`, row 2.56) — refused `failed_precondition`, audited as
  `staff.assignment_blocked` with assignment `session`. Team coaches passed it in tenancy.
- Session coaches and medical duty (ACA-2202): the medical card's "on-duty coach" is a coach in the
  session's `coachStaffIds`. So no session is created, or moved, with no coach
  (`scheduling_session_needs_a_coach`): `addEvent` refuses it for every insert (a one-off, a
  series and its occurrences, a series edit's new occurrences, a fixture's match event when the
  team has no coach, the demo writer), a move checks the session's coaches after the move (also a
  session saved before the rule), and a series edit checks every scheduled occurrence of the
  series it changes; a cancel never needs one; `assignSessionCoach` lets `events.manage` (branch manager,
  admin) add a cover coach also after kick-off, until 30 minutes after the end (the medical
  window), never on a cancelled / completed session, audited `session.coach_assigned` with the
  session and staff id only; and a team's coach change (`team-changed`, `syncTeam`) reaches its
  FUTURE sessions and series (`followTeamCoaches`: a coach who left comes off, a new one goes on);
  started sessions keep theirs. History-imported sessions keep `[]` (they are past).
- Private sessions (`private-sessions.ts`): bookings inside the coach's weekly availability,
  clear of his bookings / sessions / busy blocks. Priced bookings place commerce orders through
  `commerce.placeExternalOrder` (one per paying family; payer = people's registration payer,
  else the primary guardian); cancelling calls `commerce.cancelExternalOrder`. Never charge here.
  A booking passes safety's vetting gate first (`safety.staffClearance` via
  `lib/staff-clearance.ts`, row 2.56): an uncleared coach is `failed_precondition` with the
  credential kind + status, audited as `staff.assignment_blocked`; the board shows `cleared`,
  and `coachNotCleared` on an upcoming booking whose coach lapsed since (staff + the coach only).
  Policy (§13.4, row 2.51): settings `privateSessions.cancelHoursBefore` + `privateSessions.noShowFee`
  (`settings-definitions.ts`, spec 049). The paying guardian may cancel before the start; after
  the cutoff (`privateCancelWindow` in `@academorix/domain`) it is a late cancel and the orders
  stand. `no_show` is set by the coach (his own) or staff after the start; `noShowFee: none`
  cancels the orders. Every book / cancel / no-show publishes `private-booking-changed` v1.
- Private-session own price (ACA-745 / M6): a proposal's view carries `ownPrice` (the caller's share of
  `price`: `ownShare` in `@academorix/domain`, built on `privateSessionShare`, the same split `placeOrders`
  uses, summed over the athletes the caller pays for; `null` when free, not the caller's to pay, or not a
  proposal). It is before VAT, like `price`; commerce's invoice total adds the issuer's VAT. Accept takes an
  optional `priceSeen` (the `ownPrice` shown) and compares it with the caller's price at accept time
  (`priceSeenMatches`): a different amount or currency is `failed_precondition`
  `scheduling_private_session_price_changed`, before any state change or order. Absent `priceSeen`: as
  before. The client's number is only compared, never used.
- Session bookings (`bookings.ts`, spec 058 E.11): a `bookable` session takes seats up to
  `capacity`. `bookSession` locks the session row (FOR UPDATE), checks with `seatRefusal`
  (`@academorix/domain`) and inserts in one transaction; one live booking per athlete per session
  (partial unique index). Funding through commerce (E.10) is not wired yet — nothing charges.
  Book / cancel publish `session-booking-changed` v1 after commit (`at` = the cancel time);
  commerce applies the booking's locked cancel policy to its units.
- Spec 058 E.24: the quote (`GET /events/:id/bookings/quote`) passes commerce's answer through,
  including `parentOverride` and `options` (the eligible sources in the funding order) — the
  booking sheet's "Pay from" picker shows only when `parentOverride` is on, and `prefer` is
  honoured by commerce only then. The funding facts carry the session's `endsAt`, so commerce's
  unresolved-reservation sweep can wait 24 h after the end (E.28).
- Suspended academy (ACA-3482, owner decision 2026-11-14: child safety keeps working): `event` and
  `events` carry `safety-read`, so a suspended academy's coach can still open and take a register.
  They answer a suspended academy only while the platform flag `safety.suspendedRegisterReads` is
  on (off in production until the staging run; off or unreadable refuses `academy_suspended`),
  and `events` then answers only the register window (7 days back to 1 day ahead,
  `#lib/suspended-register-reads-rule`). ACA-3967: while suspended both answer only the register's
  reader (staff reach, the coach view; a family or athlete view is refused `academy_suspended`),
  and `event` only for a session inside the register window. Auth, reach and RLS are unchanged.
- Billing day 1 (owner decisions 2026-11-14): `cancelSessionBooking` carries the read-only tag
  `family-release` (D5): a family's own cancel works while the academy is read-only, a manager's
  is refused in the handler. A cancel's `session-booking-changed` carries `billingPaused` at the
  cancel. `bookSession` answers `paymentDue` (invoice, amount, `payBy`) when commerce holds an
  online pay-as-you-go booking until it is paid (D4), and the same payment again on a retried request
  whose booking was already made (S9). Requests carry `clientCaps` (`pay_sheet` = the app opens the
  payment sheet); without it online PAYG is refused (`commerce_update_app_to_pay`). An unpaid booking
  is cancelled when commerce's `session-booking-release` arrives (`onSessionBookingRelease`,
  idempotent per booking, `cancelBookingsFor`). The quote passes `paygAvailable` / `paygMode` /
  `familyPrice`. Staff may book pay as you go for a family or a visitor (`paygCollect` desk /
  arrival, `payerUserId`; the answer's `invoiceToCollect`). Booking lists mark
  `waitingForPayment` (commerce's `bookingsAwaitingPayment`).

## PII

| Data                              | Table                 | Class    | Notes                                                 |
| --------------------------------- | --------------------- | -------- | ----------------------------------------------------- |
| Coach staff ids                   | `scheduling_sessions` | internal | sessions reference staff                              |
| Guardian user id in calendar feed | `scheduling_feeds`    | internal | who created the feed                                  |
| Feed token hashes (not tokens)    | `scheduling_feeds`    | internal | tokens shown once at creation, never stored in full |
| Private-session athletes + coach  | `private_bookings`    | internal | athlete / staff ids only; names come from people / the team read model |
| Private-session price + order refs | `private_bookings`   | internal | refs into commerce (`private:<booking>:<athlete>`); payment status is read from commerce, shown to `facilities.book` staff only — never to the coach |
| Private-session late cancel + no-show marker | `private_bookings` | internal | `late_cancel` flag and `no_show_by` (user id of the coach / desk who marked it) |
| Coach availability + hourly rate  | `private_coach_profiles` | internal | weekly windows (branch-local) and the rate in minor units |
| Session bookings (athlete, booker, cancel reason) | `session_bookings` | internal | athlete / user ids only; families see their own children's bookings, `events.manage` sees all |
| Session waitlist places (athlete, joiner, offer expiry) | `session_waitlist` | internal | athlete / user ids only (spec 058 E.39); families see their own children's places, `events.manage` the whole line; offer notifications carry the session title, never a child's name |
| Session picture (ACA-706) | `events.picture_file_id` | internal | the fil_ id of a manager's own `event_picture` image upload (never SVG, bytes or a URL), attached to the session; `PUT /events/:id/picture` (`events.manage`) replaces it and removes the old file; `GET /events/:id` signs only the derived EXIF / GPS-free 1024 px copy (`ownedFileUrls`), never the original, for whoever may see the session; audit `session.picture_saved` carries ids only; files must list the `event_picture` purpose (upload + derive) before one can be attached |
| Venue picture (ACA-706) | `resources.picture_file_id` | internal | the fil_ id of a manager's own `venue_picture` image upload (never SVG, bytes or a URL) on a resource of kind `venue` (a place, never a person), attached to the venue; `PUT /schedule/resources/:id/picture` (`facilities.manage` or `events.manage` at the venue) replaces it and removes the old file; `GET /events/:id` answers `venuePicture` for the session's venue, signing only the derived EXIF / GPS-free 1024 px copy (`ownedFileUrls`), never the original, for whoever may see the session; audit `resource.picture_saved` carries ids only; files must list the `venue_picture` purpose (upload + derive) before one can be attached |

## Tests

```bash
pnpm --filter @academorix/scheduling test
```

Target: 30+ test cases (conflict engine, recurrence expansion, series edits).
