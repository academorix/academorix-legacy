# 0020 — Session entitlements and pricing inside commerce

- Status: Proposed
- Date: 2026-10-17
- Deciders: pending owner and finance review (spec 058 E.1 records the SOW §16 answers in `apps/academorix/docs/src/internal/specs/058-session-entitlements-billing/decisions.md`)
- Refines: spec 058 `brief.md` §2–§5, ADR 0006 (Academorix Pay), `services/money/commerce/AGENTS.md`

## Context

The owner's SOW "Billing & Subscription Management" (v1.0, 2026-10-11) asks academies to bill
families by **session**: plans with an allowance per cycle, credit packs, pay-as-you-go (PAYG),
reservations on booking, consumption on attendance, extras and corrections. Commerce bills money
today but counts no sessions. Three questions need a decision before code: where pricing and the
unit ledger live, how scheduling gets an authoritative funding answer at booking time, and how a
booking stays consistent across two services without a distributed transaction.

## Decision

1. **No new service.** Two sub-domains inside `services/money/commerce`: `pricing/` (the versioned
   price book — plan / pack / PAYG offers, append-only `price_versions`, `credit_rules`,
   `policy_versions`) and `entitlements/` (the unit ledger — `entitlement_grants`, append-only
   balanced `entitlement_txns` / `entitlement_entries`, `booking_fundings`, extras and parent
   authorizations). A booking charge, the payment, the ledger posting and the unit movement must
   commit in one `writeOp`; a separate service would need a distributed transaction. The placement
   test also says product code: a second product without athletes would not need "sessions per
   cycle" verbatim.
2. **Pure rules in `@academorix/domain`** (`commerce/price-book.ts`, `entitlements.ts`,
   `booking-policy.ts`): `versionInEffect`, `resolveRate` (coach > venue > programme > kind >
   default, stable tie-break), `eligible`, `chooseFunding` (allowance → earliest-expiring eligible
   lot → authorized PAYG), the unit moves, `cancellationOutcome`, `attendanceOutcome`.
3. **One new synchronous call**, added to the allowed list in `apps/academorix/docs/src/internal/standards/backend-events.md`:
   scheduling → commerce `POST /internal/commerce/funding/{quote,reserve,confirm,release}`. The parent
   is waiting and the answer must be authoritative now (an event could confirm a booking unfunded
   or spend the last credit twice). It runs under the caller's `AuthData`, has a 2 s deadline, is
   idempotent on `fund:<bookingId>`, and **fails closed**: no answer means no booking.
4. **Two-phase hold.** Seat first (scheduling locks the session row), units second (commerce takes a
   per-athlete advisory lock and locks the athlete's grants `FOR UPDATE`, posts `reserve`, writes the
   funding `held` with `hold_expires_at`, default 10 min), confirm last. A sweeper releases expired
   holds; the `session-booking-changed` event confirms a booking whose `confirm` call was lost. A
   crash at any point leaves at most a short hold, never a charge without a booking.
5. **Events everywhere else**: `attendance-recorded` / `attendance-corrected` (attendance →
   commerce, keyed by a stable `attendanceEventId`), `session-booking-changed` (scheduling →
   commerce, notifications), `entitlement-changed` and `extra-session-changed` (commerce outbox →
   notifications, reports, front desk; counts and ids only, no names).
6. **Units are a ledger, never a balance column**; balances are `SUM`s; a mistake is a compensating
   txn. Quoted terms (price version, policy version, unit cost, deadline) are locked on the booking.
7. **Permissions**: `pricing.manage`, `entitlements.view`, `entitlements.adjust`,
   `entitlements.exception`, `extras.decide` (commerce) and `attendance.correct` (attendance; owner,
   admin, head coach — not a coach).

## Consequences

- Commerce grows two folders and one migration; its `AGENTS.md` PII table gains no personal fields
  (athlete and payer ids only).
- Scheduling gains `session_bookings` with capacity and depends on commerce at booking time; a
  commerce outage refuses bookings (retryable) rather than booking unfunded.
- Revenue recognition moves to consumption by default (`deferred_revenue`), a settings choice per
  academy (spec 058 §6).

## Revival trigger

Split pricing / entitlements into their own service only if a second product needs the same
session-entitlement model verbatim, or commerce's write load from bookings needs independent
scaling — and then with an event-driven reservation design that keeps "no charge without a credit".
