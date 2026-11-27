# Spec 058: which of E.1 to E.41 are still open (audit of 19 Nov 2026, Linear ACA-670)

Read on the base `dabebbafd` (`git grep`, file names and the few files named below). Nothing was run. The four task rows in REMAINING-TASKS.md
(15.16, 15.17, 15.18, 15.53) still say "slice landed" or "the rest is open": that text is from October. The code says nearly all of the engine,
the screens and Phase 2 exist. **State words:** DONE = the artifact the task names exists and I found its test or caller; BUILT, NOT RE-READ = the
file exists, its behaviour against the task text was not read; PARTLY = something the task names was not found.

## Summary

- E.1 to E.41: **32 DONE, 6 BUILT NOT RE-READ (E.8 and E.35 to E.39), 3 PARTLY (E.12, E.30, E.41)**; E.33 counts as DONE except one named file (below). None is NOT STARTED.
- What is genuinely still missing (each is small):
  1. **E.41** the Stripe payout reconciliation export and a CSV of the session report: `sessionReport` (`services/money/commerce/entitlements/reports.ts:123`) and
     `session-reports.tsx` (utilisation, revenue by programme, deferred roll-forward) exist; no payout or entitlement CSV export was found
     (`git grep -i payout` in the reports and analytics folders: none; the generic `reportCsv` is in `services/insights/reports/engine.ts` only).
  2. **E.12** the last-credit race: `services/academy/scheduling/bookings.test.ts:154` proves "50 runs: two families race for one seat, exactly one wins each time";
     no 50-run test for the last credit (units) was found.
  3. **E.33** `services/inventory.json` has no entitlement mention (the READMEs, AGENTS and `docs/standards/backend-events.md` do).
  4. **E.8 and E.35 to E.39** exist as code (migrations 29, `freeze.ts`, `upgrade.ts`, `waitlist.ts`, `entitlement-lifecycle.ts`) but their behaviour against the task text was
     not re-read: a builder reads each against the E.n sentence and writes the missing test, if any (E.40 has one: `consumption.test.ts:437`).
- Next three a builder can start now (no owner decision needed): (a) E.41 payout and CSV exports, (b) E.12 last-credit race test, (c) the E.35 to E.39 read-through with tests.
- Waiting on an owner decision: none for E.1 to E.41. E.1's five confirmations were answered on 2026-10-18 (`decisions.md`: all five recommended defaults accepted).
  The open owner choice is outside this range: Phase 3 (E.42 to E.44, row 15.54) has no owner date.

## The table

| Task | What it is | State | Evidence | Owner? | Blocks |
|---|---|---|---|---|---|
| E.1 | owner / finance answer the five SOW section 16 confirmations + revenue-recognition default | DONE | `docs/specs/058-session-entitlements-billing/decisions.md` (answered 2026-10-18, recognition on consumption) | no | E.8 |
| E.2 | ADR: session entitlements and pricing inside commerce | DONE | `docs/adr/0020-session-entitlements-and-pricing-in-commerce.md` | no | E.10 |
| E.3 | price-book rules (`versionInEffect`, `resolveRate`, `eligible`) | DONE | `packages/academorix/domain/src/commerce/price-book.ts`, `price-book-terms.test.ts` | no | E.7 |
| E.4 | entitlement unit buckets, derived balances, `chooseFunding` | DONE | `packages/academorix/domain/src/commerce/entitlements.ts`, `entitlements.test.ts` | no | E.10 |
| E.5 | booking policy (deadline, outcome, no-show, excused, academy cancel) | DONE | `packages/academorix/domain/src/commerce/booking-policy.ts`, `booking-policy.test.ts` | no | E.15 |
| E.6 | commerce migration: price / policy / entitlement / funding tables, RLS | DONE | `services/money/commerce/migrations/16_session_entitlements.up.sql` (+ 20, 27, 34, 42) | no | all money tasks |
| E.7 | pricing admin endpoints (`pricing.manage`) | DONE | `pricing.manage` used by `routes-session-units.ts`, `apps/console/.../commerce/pricing-settings.tsx`; the service folder was not opened | no | E.26 |
| E.8 | policy versions + settings defaults (cancel window 24, hold 10, expiry 90, ...) | BUILT, NOT RE-READ | `price-book.ts` and migration 16 name `policy_versions`; the default values (24, 10, 90 ...) were not read | no | E.15 |
| E.9 | grants: packs on invoice paid, allowance per cycle in `billMemberships` | DONE | `services/money/commerce/entitlements/` (grants), `billing.ts` | no | E.14 |
| E.10 | funding engine quote / reserve / confirm / release | DONE | `services/money/commerce/entitlements/funding.ts` (`funding/quote`) | no | E.11 |
| E.11 | scheduling `events.capacity` + `bookable`, `session_bookings`, `bookSession` / `cancelBooking` | DONE | `services/academy/scheduling/migrations/7_session_bookings.up.sql`, `bookings.ts` | no | E.12, E.24 |
| E.12 | concurrency proof (last seat and last credit, 50 runs each) | PARTLY | seat: `bookings.test.ts:154`; credit: no 50-run test found | no | none |
| E.13 | `attendance-recorded` v1 per athlete + `correctMark` -> `attendance-corrected` v1 | DONE | `services/academy/attendance/events.ts`, `api.ts`, migration `4_mark_revisions.up.sql` | no | E.14 |
| E.14 | consumption consumer (consume / extra; reverse and re-apply on correction) | DONE | `services/money/commerce/entitlements/consumption.ts`, `consumption.test.ts`, migration 20 | no | E.16 |
| E.15 | cancellation / late cancel / no-show / academy cancel by the locked policy | DONE | `booking-policy.ts`, scheduling `bookings.ts`, `events.ts` | no | none |
| E.16 | extras (`extra_sessions`, `extra_authorizations`, one invoice line per `extra:<athlete>:<event>`) | DONE | `entitlements/extras.ts`, `domain/.../session-extras.ts`, migration 34 | no | E.28 |
| E.17 | ledger `deferred_revenue` + `revenue_recognised`, `revenue_reversed`, `deferred_breakage` | DONE | `domain/.../ledger.ts`, `entitlements/deferred.ts`, migration 34 | no | E.41 |
| E.18 | unit-lot expiry + expiring-soon at 7 and 1 days | DONE | `entitlements/expiry.ts`, `entitlement-notices.ts` (the 7 and 1 day values were not read) | no | E.29 |
| E.19 | `adjustEntitlement` / `grantException` (reason mandatory, audit) | DONE | `entitlements/adjust.ts`, `admin.ts`, `routes-session-units.ts` | no | E.27 |
| E.20 | permissions `pricing.manage`, `entitlements.view/adjust/exception`, `extras.decide`, `attendance.correct` | DONE | used in `commerce/kit.tsx`, `routes-session-units.ts`; the iam catalogue test (`catalog-coverage.test.ts`) holds them | no | none |
| E.21 | guest / tourist athletes | DONE | `services/academy/people/guests.ts`, migration `14_guest_visits.up.sql` | no | none |
| E.22 | PAYG modes (online, on arrival, post-attendance; `payg.unpaid`) | DONE | `booking-policy.ts`, scheduling `bookings.ts`, `entitlements/payg.ts` | no | none |
| E.23 | mobile wallet per child (sessions this cycle, lots, reservations with deadlines, unit history) | DONE for units, lots, history; reservations with deadlines not read | `apps/mobile/app/wallet.tsx` (`SessionUnits`, lots, history) | no | none |
| E.24 | booking `formSheet` ("Paid from ...", override, deadline, release or forfeit) | DONE | `apps/mobile/components/event/session-booking-panel.tsx` | no | none |
| E.25 | mobile catalogue, pack purchase through `pay-split.tsx`, extra-authorisation sheet | DONE | `apps/mobile/app/packs.tsx`, `pay-split.tsx`, `extras/[id].tsx` | no | none |
| E.26 | console Settings > Pricing + Booking policies | DONE | `apps/console/.../commerce/pricing-settings.tsx`, `router.tsx`, `nav.ts` | no | none |
| E.27 | Finance > Entitlements per player + Adjust drawer | DONE | `apps/console/.../commerce/entitlements-view.tsx` | no | none |
| E.28 | Finance > Exceptions queue (bulk approve -> invoice / waive / adjust) | DONE | `apps/console/.../commerce/exceptions-view.tsx`, `consumption.ts:660` | no | none |
| E.29 | notification intents (booking, low balance, expiring credits, renewal, extras) | DONE | `domain/.../entitlement-notices.ts`, `gap-intents.ts`, `notification-policy.ts` | no | none |
| E.30 | reports + finance tiles + CSV | PARTLY | tiles and report: `analytics/session-reports.tsx`, `sessionReport`; no entitlement CSV found | no | none |
| E.31 | offline reconciliation (two devices -> one exception, no double consumption) | DONE | `services/academy/attendance/api.ts:824` `offlineConflict`, `stale-mark.test.ts`, migration `42_entitlement_exceptions.up.sql` | no | none |
| E.32 | `ac-map.md` AC-01..AC-15 to tests + a staging e2e (book, attend, correct, refund) | DONE | `ac-map.md`; `tests/e2e/journeys/09-session-entitlements.spec.ts` ("book -> attend -> correct -> refund") | no | none |
| E.33 | READMEs / AGENTS / backend-events standard / `services/inventory.json` | DONE except inventory.json | entitlements named in `docs/standards/backend-events.md`, commerce README + AGENTS, scheduling README; `services/inventory.json` has no entitlement entry | no | none |
| E.34 | optional consolidated family invoice + sibling rule | DONE | migration `28_family_invoices.up.sql`, `domain/.../family-pricing.ts` | no | none |
| E.35 | promotions on packs / PAYG / sessions, locked on the booking's funding | BUILT, NOT RE-READ | migration `29_promotions_on_funding.up.sql`, `entitlements/payg.ts`, `family-pricing.ts` | no | none |
| E.36 | make-up credit lots by policy | BUILT, NOT RE-READ | `booking-policy.ts`, `entitlement-lifecycle.ts` (make-up named) | no | none |
| E.37 | freeze / injury pause extends allowance and lot expiries, releases reservations | BUILT, NOT RE-READ | `entitlements/freeze.ts`, `entitlement-lifecycle.ts`, `api-billing.ts` | no | none |
| E.38 | upgrades now (prorated), downgrades next cycle, capped carryover | BUILT, NOT RE-READ | `services/money/commerce/upgrade.ts`, `entitlement-lifecycle.ts` | no | none |
| E.39 | session waitlists with a funding hold and expiring offers | BUILT, NOT RE-READ | `services/academy/scheduling/waitlist.ts`, migration `13_session_waitlist.up.sql`, `bookings.ts:449` | no | none |
| E.40 | dunning <-> units (grace, suspension blocks reservations, reinstatement) | DONE | `consumption.ts` (`suspendedReservations`), `consumption.test.ts:437`, `billing.ts` | no | none |
| E.41 | detailed reporting (utilisation, revenue by programme, deferred roll-forward, reconciliation, payout exports) | PARTLY | utilisation + roll-forward: `session-reports.tsx` (`rollForward`); payout export: none found | no | none |

Not asked, listed so nobody counts it twice: E.42 to E.44 are Phase 3 (row 15.54: AI billing assistant, the forecast tile `E.43` built, the plan-recommendation UI), "later", no owner date.
