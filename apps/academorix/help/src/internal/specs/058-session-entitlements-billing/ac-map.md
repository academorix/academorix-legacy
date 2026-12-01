# Spec 058 — acceptance criteria → tests (task E.32)

Each acceptance criterion of the SOW's §14 (AC-01 … AC-15; `brief.md` quotes the ids in §5 and §11) and the tests that prove it.
This table is the one home of the criterion wording and its state; `gap-analysis.md` (a snapshot of 2026-10-11) no longer lists them.
"Domain" tests are pure (`pnpm --filter @academorix/domain test`); "service" tests run under
`encore test` with a real Postgres; the journey runs end to end against the local backend or
STAGING (`E2E_ONLY=journeys`, see the file's header). A criterion is covered when every layer it
touches has a test listed here.

| AC | Criterion | Domain | Service (`encore test`) | End to end |
| --- | --- | --- | --- | --- |
| AC-01 | 8 included, 8 attended: no extra charge, remaining 0 | `domain/src/commerce/entitlements.test.ts` — "moves balance to zero and derives balances by summing (AC-01: 8 of 8 → 0 left)" | `services/academorix/money/commerce/src/modules/entitlements/__tests__/consumption.test.ts` — "present consumes the reservation once; a redelivered event changes nothing"; `funding.test.ts` — "a fixed-cycle plan grants the cycle allowance at start, and funding uses it first" | `apps/academorix/journeys/src/__tests__/journeys/09-session-entitlements.test.ts` — step "attend" |
| AC-02 | The ninth attendance is an extra; no charge without a recorded parent authorization | `domain/src/commerce/session-extras.test.ts` — "charges nothing without an authorization on record" | `services/academorix/money/commerce/src/__tests__/extras-schema.test.ts` — "one extra per athlete and session: the key is unique" | Finance › Exceptions lists it waiting (console); the mobile sheet `apps/academorix/mobile/src/app/extras/[id].tsx` records the agreement |
| AC-03 | Authorized 9th and 10th: at most one extra charge each | `session-extras.test.ts` — "invoices at once when a standing authorization covers it", "respects the monthly count and the money cap…" | `extras-schema.test.ts` — "one extra per athlete and session: the key is unique" (`extra:<athlete>:<event>`) | — |
| AC-04 | A 1-credit booking from a 10-credit wallet reserves 1, leaves 9 available | `entitlements.test.ts` — the funding order and `unitMoves.reserve` cases | `funding.test.ts` — "quotes credits with the cancellation deadline, holds, replays and confirms"; `family.test.ts` — "returns each child's allowance, lots, reservations and history" | journey step "book" |
| AC-05 | A timely cancel releases; retries never restore twice | `entitlements.test.ts` — "releases before the deadline and forfeits after; never a second charge (AC-05, AC-07)" | `consumption.test.ts` — "a cancel before the locked deadline releases, after it forfeits; replays are no-ops", "an academy cancel releases every reservation and grants one make-up lot each" | journey step "refund" (released once) |
| AC-06 | Two simultaneous bookings can't spend the last credit or the last seat twice | — | `funding.test.ts` — "two bookings racing for the last unit: exactly one wins (AC-06)"; `services/academorix/operations/scheduling/src/modules/scheduling/__tests__/bookings.test.ts` — "50 runs: two families race for one seat, exactly one wins each time" | — |
| AC-07 | A late cancel applies only the published penalty policy | `entitlements.test.ts` — "releases before the deadline and forfeits after…"; `booking-policy` cases in the same file | `consumption.test.ts` — "the policy version locked on the booking decides a no-show", "a late cancel under a release policy still gives the unit back"; `funding.test.ts` — "a late cancel forfeits under the locked policy…"; `pricing/policies.test.ts` | journey step "correct" (the locked no-show rule) |
| AC-08 | One webhook delivered many times grants the package once | — | `funding.test.ts` — "a paid pack grants one lot per line, once, valid for the default 90 days" (`pack:<invoice>:<line>`); `services/academorix/money/commerce/src/modules/commerce/__tests__/commerce.test.ts` — the Stripe event replay (`stripe_events`) | — |
| AC-09 | An offline attendance event synced twice consumes once | `services/academorix/operations/attendance/src/modules/attendance/functions/__tests__/outcomes.function.test.ts` — "the outcome id is stable per (event, athlete, revision)…", "first submit records every mark once; settling again publishes nothing" | `consumption.test.ts` — "present consumes the reservation once; a redelivered event changes nothing"; `attendance/outcomes-publish.test.ts`; two devices disagreeing keep one mark and raise ONE exception (`markAthlete` with `recordedAt` → `attendance-conflict-detected` → `entitlement_exceptions`, key `conflict:<event>:<athlete>:<idempotency key of the late write>`) | journey step "attend" (a second save, one consumption) |
| AC-10 | Subscription + credits: the funding source is shown before confirmation | `entitlements.test.ts` — `chooseFunding` order and `fundingOptions` (the override picker) | `funding.test.ts` — "quotes credits with the cancellation deadline…"; `scheduling/booking-funding.test.ts` | journey step "book" (quote before booking); mobile booking panel ("Paid from …", "Pay from" picker) |
| AC-11 | Admin adjustments and waivers are in the immutable audit and financial history | `session-extras.test.ts` — "needs a reason and never takes available below zero", "an exception is positive, reasoned and bounded" | `adjustEntitlement` / `grantException` write an `adjust` / `exception` unit txn + `entitlement.adjusted` / `entitlement.exception_granted` audit (adjust.ts); exceptions resolve → `entitlement_exception.resolved` | console Finance › Entitlements (Adjust drawer) and Finance › Exceptions (reason dialog) |
| AC-12 | A failed payment creates no paid invoice and no unrestricted entitlement | — | `funding.test.ts` — "an unpaid pack grants nothing"; `live-publish.test.ts` — `payment_intent.payment_failed` leaves the invoice unpaid | — |
| AC-13 | Expired credits can't fund new bookings without a policy exception | `entitlements.test.ts` — `usable` excludes lots past `expiresOn` | `expiry.test.ts` — "expires the available units of a lot past its last day once; reserved units stay"; `funding.test.ts` — "refuses when nothing can fund it…" | — |
| AC-14 | Corrected attendance reverses consumption and charge through traceable entries | `entitlements.test.ts` — "a correction reverses with a compensating txn, never an edit (AC-14)"; `session-extras.test.ts` — "a reversal puts a slice back so it is recognised again" | `consumption.test.ts` — "a correction reverses and re-applies; a repeated or older revision is ignored", "a correction delivered before the original wins…"; `attendance/outcomes-publish.test.ts` — "correctMark supersedes the recorded outcome; reason and permission are required" | journey step "correct" |
| AC-15 | The guardian sees accurate per-child balances, invoices and refunds | — | `family.test.ts` — "returns each child's allowance, lots, reservations and history", "never shows another payer's or another academy's units" | mobile wallet (`apps/academorix/mobile/src/app/wallet.tsx`: session units, extras waiting, packs); journey step "refund" reads the family wallet |

## Isolation (every new table)

`services/academorix/money/commerce/src/__tests__/migrations.test.ts` checks RLS ENABLE + FORCE + a tenant policy on every
tenant-owned table, including `entitlement_exceptions` (migration 32); `extras-schema.test.ts`
covers `extra_sessions`, `extra_authorizations` and the deferred-revenue tables;
`entitlements-schema.test.ts` the unit ledger; `scheduling/bookings.test.ts` `session_bookings`.

## Gaps to close with test runs (owner)

Row 15.18 was built without running tests. Tests added since then cover most of what it listed:
`services/academorix/money/commerce/src/modules/entitlements/__tests__/acceptance.test.ts` (an end-to-end test per AC-01 to AC-03,
AC-08, AC-11, AC-12 and AC-15), `charge-safety.test.ts` (AC-14 corrections, the unresolved
reservation "review L6", a parent answering an extra with an authorization "D7 / S7"),
`services/academorix/operations/attendance/src/__tests__/stale-mark.test.ts` (an older mark from a second phone is kept out and
reported as a conflict) and `services/platform/notifications/src/modules/notifications/__tests__/booking-notices.test.ts` (one booking
notice). Still to confirm with a test run (`encore test`), because a search of the test files finds no test
for them: the `attendance-conflict-detected` event raising exactly ONE `entitlement_exceptions`
row for two devices, and the periodic sweep (`sweepUnresolved`) raising an `unresolved_reservation` for a
booking nobody resolved (`charge-safety.test.ts` calls the sweep only on a booking paid in time and asserts
nothing is raised). A pack purchase priced
through the price book is covered only where `funding.test.ts` seeds `price_versions`.
