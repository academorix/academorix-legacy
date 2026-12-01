# Spec 058: E.1 to E.41, each with its commit (Linear ACA-670)

First audit 19 Nov 2026 on the base `dabebbafd`; closed 27 Nov 2026 on `feat/tri1-money-entitlements-2026-11-26`. The commit named is the one
that added the artifact (for the tasks done before the audit) or the one that closed the gap (for the tasks the audit left open). Tests written
on 27 Nov run on the box-green gate; nothing here was run by hand.

## Summary

- E.1 to E.41: **41 DONE.** None is open, none waits on an owner decision.
- Closed since the audit:
  1. **E.41** payout and report exports: the session report as a CSV (`a6fab99a44`, contract + hook `3f7682944b`) and the recent Stripe payouts
     as a CSV, audited (`9748f6e898`, contract + hook `3a9ad68464`); the money route calls the renamed endpoint (`32a5c216a2`).
  2. **E.12** the last credit: 50 runs, exactly one of two racing bookings wins each time (`c6dca71ab0`); each run also proves the unit is never
     spent twice (`a516390699`).
  3. **E.30** the CSV: the session report parts (utilisation, roll-forward, sessions) export as CSV (`a6fab99a44`).
  4. **E.33** `services/inventory.json` no longer exists; its successor is `apps/academorix/journeys/src/__tests__/api/inventory.json` (`pnpm academorix api inventory`), regenerated with
     the entitlement, report and payout endpoints (`32a5c216a2`).
  5. **E.8 and E.35 to E.39** read against the task text; the missing tests were added in `a516390699` (E.8 defaults, E.37 bookings inside a
     pause, E.38 upgrade now / downgrade next cycle, E.39 the waitlist offer's funding hold). E.35 promotion codes on packs: `79718dc176`.
- Outside this range: Phase 3 (E.42 to E.44, row 15.54) has no owner date.

## The table

| Task | What it is | State | Commit | Evidence |
|---|---|---|---|---|
| E.1 | owner / finance answer the five SOW section 16 confirmations + revenue-recognition default | DONE | `5db9ec58b0` | `decisions.md` (answered 2026-10-18, recognition on consumption) |
| E.2 | ADR: session entitlements and pricing inside commerce | DONE | `edd6613868` | `apps/academorix/help/src/internal/adr/0020-session-entitlements-and-pricing-in-commerce.md` |
| E.3 | price-book rules (`versionInEffect`, `resolveRate`, `eligible`) | DONE | `94e6f4c6f5` | `domain/src/commerce/price-book.ts`, `price-book-terms.test.ts` |
| E.4 | entitlement unit buckets, derived balances, `chooseFunding` | DONE | `94e6f4c6f5` | `domain/src/commerce/entitlements.ts`, `entitlements.test.ts` |
| E.5 | booking policy (deadline, outcome, no-show, excused, academy cancel) | DONE | `94e6f4c6f5` | `domain/src/commerce/booking-policy.ts`, `booking-policy.test.ts` |
| E.6 | commerce migration: price / policy / entitlement / funding tables, RLS | DONE | `32c8b73b2c` | `migrations/16_session_entitlements.up.sql` (+ 20, 27, 34, 42) |
| E.7 | pricing admin endpoints (`pricing.manage`) | DONE | `ccb964df4b` | `routes-session-units.ts`, `commerce/pricing/price-book.test.ts` |
| E.8 | policy versions + settings defaults (cancel window 24, hold 10, expiry 90, ...) | DONE | `a516390699` | `policy_versions` (migration 16); `DEFAULT_BOOKING_POLICY` = the 2026-10-18 answers, tested in `booking-policy.test.ts`; settings keys `BOOKING_POLICY_SETTINGS` |
| E.9 | grants: packs on invoice paid, allowance per cycle in `billMemberships` | DONE | `e2606083fd` | `entitlements/units.ts`, `billing.ts` |
| E.10 | funding engine quote / reserve / confirm / release | DONE | `e2606083fd` | `entitlements/funding.ts`, `funding.test.ts` |
| E.11 | scheduling `events.capacity` + `bookable`, `session_bookings`, `bookSession` / `cancelBooking` | DONE | `98419ff7db` | `scheduling/migrations/7_session_bookings.up.sql`, `bookings.ts` |
| E.12 | concurrency proof (last seat and last credit, 50 runs each) | DONE | `c6dca71ab0`, `a516390699` | seat: `scheduling/bookings.test.ts`; credit: `funding.test.ts` "the last unit under concurrency (spec 058 E.12)" |
| E.13 | `attendance-recorded` v1 per athlete + `correctMark` -> `attendance-corrected` v1 | DONE | `32c8b73b2c` | `attendance/events.ts`, `api.ts`, migration `4_mark_revisions.up.sql` |
| E.14 | consumption consumer (consume / extra; reverse and re-apply on correction) | DONE | `c810c7482d` | `entitlements/consumption.ts`, `consumption.test.ts` |
| E.15 | cancellation / late cancel / no-show / academy cancel by the locked policy | DONE | `98419ff7db` | `booking-policy.ts`, scheduling `bookings.ts`, `events.ts` |
| E.16 | extras (`extra_sessions`, `extra_authorizations`, one invoice line per `extra:<athlete>:<event>`) | DONE | `295382a1c3` | `entitlements/extras.ts`, `domain/.../session-extras.ts`, migration 34 |
| E.17 | ledger `deferred_revenue` + `revenue_recognised`, `revenue_reversed`, `deferred_breakage` | DONE | `295382a1c3` | `domain/.../ledger.ts`, `entitlements/deferred.ts` |
| E.18 | unit-lot expiry + expiring-soon at 7 and 1 days | DONE | `13faa198e2` | `entitlements/expiry.ts` (`UNIT_EXPIRY_NOTICE_DAYS = [7, 1]`), `expiry.test.ts` |
| E.19 | `adjustEntitlement` / `grantException` (reason mandatory, audit) | DONE | `295382a1c3` | `entitlements/adjust.ts`, `admin.ts` |
| E.20 | permissions `pricing.manage`, `entitlements.view/adjust/exception`, `extras.decide`, `attendance.correct` | DONE | `0c3d3d3195` | `commerce/kit.tsx`, `routes-session-units.ts`, iam `catalog-coverage.test.ts` |
| E.21 | guest / tourist athletes | DONE | `441877518b` | `people/guests.ts`, migration `14_guest_visits.up.sql` |
| E.22 | PAYG modes (online, on arrival, post-attendance; `payg.unpaid`) | DONE | `295382a1c3` | `booking-policy.ts`, `entitlements/payg.ts`, `scheduling/booking-billing.test.ts` |
| E.23 | mobile wallet per child (sessions this cycle, lots, reservations with deadlines, unit history) | DONE | `5387f6302d` | `apps/academorix/mobile/src/components/commerce/session-units.tsx` (`ReservationRow` with the cancel deadline) |
| E.24 | booking `formSheet` ("Paid from ...", override, deadline, release or forfeit) | DONE | `c4e661123a` | `apps/academorix/mobile/src/components/event/session-booking-panel.tsx` |
| E.25 | mobile catalogue, pack purchase through `pay-split.tsx`, extra-authorisation sheet | DONE | `385f2c58fb` | `apps/academorix/mobile/src/app/packs.tsx`, `pay-split.tsx`, `extras/[id].tsx` |
| E.26 | console Settings > Pricing + Booking policies | DONE | `ccb964df4b` | `apps/academorix/console/src/components/dashboard/commerce/pricing-settings.tsx` |
| E.27 | Finance > Entitlements per player + Adjust drawer | DONE | `ccb964df4b` | `.../commerce/entitlements-view.tsx` |
| E.28 | Finance > Exceptions queue (bulk approve -> invoice / waive / adjust) | DONE | `ccb964df4b` | `.../commerce/exceptions-view.tsx`, `consumption.ts` |
| E.29 | notification intents (booking, low balance, expiring credits, renewal, extras) | DONE | `4cb1fa0d3a` | `domain/.../entitlement-notices.ts`, `gap-intents.ts` |
| E.30 | reports + finance tiles + CSV | DONE | `c4e661123a`, `a6fab99a44`, `3f7682944b` | tiles + report: `session-reports.tsx`, `sessionReport`; CSV: `report-csv.ts`, `sessionReportCsvExport`, `report-csv.test.ts`, `reports.test.ts` |
| E.31 | offline reconciliation (two devices -> one exception, no double consumption) | DONE | `170d1b6abc` | `attendance/api.ts` `offlineConflict`, `stale-mark.test.ts`, migration 42 |
| E.32 | `ac-map.md` AC-01..AC-15 to tests + a staging e2e (book, attend, correct, refund) | DONE | `939d42d979` | `ac-map.md`, `apps/academorix/journeys/src/__tests__/journeys/09-session-entitlements.spec.ts` |
| E.33 | READMEs / AGENTS / backend-events standard / API inventory | DONE | `7748ded5b8`, `32a5c216a2` | `backend-events.md`, commerce README + AGENTS, scheduling README; `apps/academorix/journeys/src/__tests__/api/inventory.json` (successor of `services/inventory.json`) lists the entitlement endpoints |
| E.34 | optional consolidated family invoice + sibling rule | DONE | `c4e661123a` | migration `28_family_invoices.up.sql`, `domain/.../family-pricing.ts`, `family.test.ts` |
| E.35 | promotions on packs / PAYG / sessions, locked on the booking's funding | DONE | `c4e661123a`, `79718dc176` | migration 29; `promotions.test.ts` (PAYG price locked on the funding, redeemed once, per-family limit; packs); `family-pricing.test.ts` |
| E.36 | make-up credit lots by policy | DONE | `2ede8dbd51` | `entitlement-lifecycle.ts`; `consumption.test.ts` (excused absence, academy cancel make-up vs release) |
| E.37 | freeze / injury pause extends allowance and lot expiries, releases reservations | DONE | `c4e661123a`, `a516390699` | `entitlements/freeze.ts`; `freeze.test.ts` (lots moved once, injury suggestion from the status word, bookings inside the pause released and cancelled) |
| E.38 | upgrades now (prorated), downgrades next cycle, capped carryover | DONE | `646799dc14`, `a516390699` | `upgrade.ts`; `slice2.test.ts` (upgrade now with the prorated extra lot, downgrade pending), `expiry.test.ts` (carryover capped, off) |
| E.39 | session waitlists with a funding hold and expiring offers | DONE | `c4e661123a`, `a516390699` | `scheduling/waitlist.ts`; `waitlist.test.ts` (order, offer, decline, lapse); `booking-billing.test.ts` (the offer's hold given back on decline and lapse); `charge-safety.test.ts` (no charge from a hold) |
| E.40 | dunning <-> units (grace, suspension blocks reservations, reinstatement) | DONE | `d2f97220c0` | `entitlements/suspension.ts`, `consumption.test.ts` |
| E.41 | detailed reporting (utilisation, revenue by programme, deferred roll-forward, reconciliation, payout exports) | DONE | `a6fab99a44`, `3f7682944b`, `9748f6e898`, `3a9ad68464`, `32a5c216a2` | `session-reports.tsx`, `report-csv.ts`, `api-connect.ts` `connectPayoutsCsv` (audited, `finance.manage` + `reports.export`) |

Not in this range: E.42 to E.44 are Phase 3 (row 15.54: AI billing assistant, the forecast tile `E.43` built, the plan-recommendation UI), "later",
no owner date.
