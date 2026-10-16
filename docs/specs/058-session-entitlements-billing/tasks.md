# Spec 058 — tasks (SOW Phase 1 = v1.1, Phase 2 = v1.2, Phase 3 = later)

Brief: `brief.md`. Gaps: `gap-analysis.md`. Input: the SOW "Billing & Subscription Management"
v1.0, 11 October 2026. Each task names the SOW acceptance criteria (AC-nn) it proves; "—" means it
is enabling work.

**Sizes.** S ≤ ½ day · M ≈ 1–2 days · L ≈ 3–5 days (one PR each; split an L if it grows).

**Owners** (TASKLIST convention). **C** = Claude, with the agent named (`service-builder`,
`mobile-builder`, `console-builder`, `test-engineer`). **G** = GLM, mechanical work reviewed by
Claude. **Y** = the owner, finance or a human.

**Rules for every task.**

- Do not implement past the task.
- Money is integer minor units with a currency. Balances (money and units) are `SUM`s, never a
  column.
- Every commerce write goes through `writeOp`, and money moves only through `post()` with a unique
  key.
- Hooks come from `@academorix/api/react` only.
- Strings go in `packages/figentra/i18n/locales/{en,ar,ru}.json`.
- Settings keys: `settings.ts` → `pnpm settings:gen` → EN / AR labels.
- Every new table gets RLS ENABLE + FORCE plus an `isolation.test.ts` case.
- `pnpm verify` and `encore test` stay green.
- Console PRs include the 051 checklist. Mobile PRs keep light / dark, RTL and the a11y labels.
- Stage explicit paths.

Order: waves run top to bottom. Tasks inside a wave can run in parallel unless **Deps** says
otherwise.

---

## Phase 1 — Core (v1.1)

### Wave 0 — decisions

| Id | Task | Size | Owner | Deps | Done means | Proves |
| --- | --- | --- | --- | --- | --- | --- |
| E.1 | Owner / finance answer the five SOW §16 confirmations (brief §12) and the revenue-recognition default (brief §6); legal notes consumer protection per launch market | S | Y | — | `decisions.md` beside this file records each answer; brief §12 points to it; nothing below starts on a default that was changed without updating the brief | — |
| E.2 | ADR 0009 "Session entitlements and pricing inside commerce": the placement, the scheduling → commerce funding call with its rationale, the two-phase hold, the events | S | C `architecture-guardian` | E.1 | the ADR is Accepted; the call's row is in the allowed-synchronous-calls list (the wiring table in `docs/TASKS.md`; a note for Basalt checklist §7); `docs/adr/README.md` index updated | — |

### Wave 1 — domain rules (`packages/academorix/domain/src/commerce/`)

| Id | Task | Size | Owner | Deps | Done means | Proves |
| --- | --- | --- | --- | --- | --- | --- |
| E.3 | `price-book.ts`: offer / version / credit-rule types; `versionInEffect(offer, date)`; `resolveRate(selectors, session)` (coach > venue > programme > kind > default, stable tie-break); `eligible(offer, athlete, session)` (kind, scope subtree, age band on the session date, venue, coach, weekday) | M | C `service-builder` | E.1 | unit tests cover each selector, overlapping versions, a future version, an age boundary on the session date and a tie | — |
| E.4 | `entitlements.ts`: unit buckets + `assertUnitsBalanced`; derived balances (included, booked, reserved, attended, consumed, remaining, extra; per lot available / reserved / consumed / expired); `chooseFunding` (allowance → earliest-expiring eligible lot → authorized PAYG → extra policy; multi-credit across lots; override only when allowed); `prorateUnits` | M | C `service-builder` | E.3 | tests: 8 attended of 8 → remaining 0, ninth → extra; 1 of 10 reserved → 9 available; expired lot never chosen; two lots ordered by expiry, then by grant time; a 2-credit session split across lots; override refused when off | AC-01, AC-02, AC-04, AC-10, AC-13 (pure) |
| E.5 | `booking-policy.ts`: policy types; `cancellationDeadline(session, policy)`; `cancellationOutcome(booking, at, policy)` (release / forfeit / keep charge); no-show, excused and academy-cancel outcomes; extras mode | S | C `service-builder` | — | tests at the deadline −1 s / +1 s in the branch time zone across a DST-free and a DST zone; academy cancel always releases | AC-07 (pure) |

### Wave 2 — data

| Id | Task | Size | Owner | Deps | Done means | Proves |
| --- | --- | --- | --- | --- | --- | --- |
| E.6 | Commerce migration `7_entitlements.up.sql` (the next free number; `6_provider_refunds` is taken): tables `price_versions`, `payg_rates`, `credit_rules`, `policy_versions` (append-only); `entitlement_grants`, `entitlement_txns`, `entitlement_entries` (append-only, deferred unit-balance trigger, unique `(tenant_id, key)`); `booking_fundings`, `extra_sessions`, `extra_authorizations`. Backfill v1 price versions from `membership_plans` / `products`. Entities in `entities.ts` | L | C `service-builder` | E.3, E.4, E.5 | `migrations.test.ts` proves the append-only triggers, the unit-balance trigger, the unique keys and RLS ENABLE + FORCE on each table; `isolation.test.ts` cases (tenant B zero rows; no `withTenant` zero rows); the `ledger.test.ts` "no balance column" guard covers the new tables; a test formats and sums BHD / OMR (3 minor digits) correctly | — |

### Wave 3 — pricing, grants, funding, bookings

| Id | Task | Size | Owner | Deps | Done means | Proves |
| --- | --- | --- | --- | --- | --- | --- |
| E.7 | `services/money/commerce/pricing/`: admin endpoints for offers, versions (publish, schedule, archive), PAYG rates and credit rules (`pricing.manage`); `upsertPlan` / `upsertProduct` write a new version on a price / terms change; family `GET /commerce/catalogue?athleteId=` (eligible plans, packs, rates in effect, validity, policy text, extra charge) | M | C `service-builder` | E.6, E.20 | tests: a scheduled version takes effect on its date; a published version can't be edited; archive stops sales and keeps old memberships; the catalogue hides ineligible offers; README endpoint table updated | — |
| E.8 | Policy versions: admin endpoints (`pricing.manage`); settings-key defaults (`booking.cancelWindowHours` 24, `booking.holdMinutes` 10, `credits.expiryDays` 90, `funding.parentOverride` false, `extras.mode` review, `payg.unpaid` block, `credits.lowBalanceUnits` 2, `revenue.recognition` consumption) | S | C `service-builder` | E.6 | `pnpm settings:gen` output and EN / AR labels; a test that a booking keeps its policy version after a new one is published | AC-07 (data) |
| E.9 | Grants. **Packs:** own `invoice-changed` subscription grants the lot on `paid` (key `pack:<invoice>:<line>`). **Allowance:** `billMemberships` grants per cycle (fixed or weekly mode, `calendar_month` or `subscription_start` anchor), the first cycle prorated in units. **Trial:** grant. **Suspension:** freezes units; reinstatement unfreezes | M | C `service-builder` | E.6, E.7 | tests: the signed webhook replayed 3× → one lot; `payment_failed` → no lot and the invoice unpaid; offline `recordInvoicePayment` → one lot; mid-month start → prorated units; suspended membership → reserve refused | AC-08, AC-12 |
| E.10 | `services/money/commerce/entitlements/` funding engine: `POST /internal/commerce/funding/{quote,reserve,confirm,release}` under the caller's AuthData. Per-athlete advisory lock + grant rows `FOR UPDATE`; `chooseFunding`; `booking_fundings` with the locked price / policy version, units / amount and deadline; a `held` → `reserved` hold with a 1-min sweeper cron. PAYG online in the same `writeOp` (invoice line + wallet / card intent) | L | C `service-builder` | E.6, E.7, E.8, E.9 | tests: the quote names the source, remaining after and deadline; reserve twice with one key → one reserve; expired lot refused unless an `exception` grant; an unconfirmed hold released after its TTL; PAYG reserve posts invoice + payment in one transaction | AC-04, AC-10, AC-13 |
| E.11 | Scheduling session bookings: `events.capacity` + `bookable`; `session_bookings` table; `bookSession` / `cancelBooking` (family + desk, `Idempotency-Key`). The session row is locked `FOR UPDATE`, then commerce `reserve`, commit, `confirm`. `session-booking-changed` v1. Roster RSVP sessions are unchanged | L | C `service-builder` | E.10 | tests: a full session refused; commerce down → booking refused (fail closed); a commit failure leaves only a hold that the sweeper releases; cancel calls `release`; scheduling README / AGENTS PII table updated | AC-05 (wiring) |
| E.12 | Concurrency proof: two parallel bookings for the last seat, and two for the last credit (different sessions), each run 50× | S | C `test-engineer` | E.11 | `encore test` shows exactly one success per pair in all runs; no negative available; the trial balance and the unit balance hold | **AC-06** |

### Wave 4 — attendance, consumption, policies, money

| Id | Task | Size | Owner | Deps | Done means | Proves |
| --- | --- | --- | --- | --- | --- | --- |
| E.13 | Attendance: `attendance-recorded` v1 per athlete on submit with `attendanceEventId = hash(event, athlete, revision)`; `correctMark` on a submitted / confirmed register (`attendance.correct`, reason required, audited) → `attendance-corrected` v1 with `supersedesEventId`; the offline replay maps to the same id | M | C `service-builder` | E.20 | tests: the same offline write replayed after 3 days → same event id, one publish; a correction on a locked register publishes with `supersedesEventId`; a correction without a reason refused; attendance README updated | AC-09, AC-14 (source) |
| E.14 | Commerce consumption consumer: `attendance-recorded` → `consume` / `consume_direct` / extra; `attendance-corrected` → `reverse:<id>`, then re-apply; idempotent on the event id | M | C `service-builder` | E.10, E.13, E.17 | tests: 8 attended of 8 → remaining 0 and no invoice; a ninth → extra, no charge; the same event twice → consumed once; correction present → absent → units back, revenue reversed; absent → present → consumed once | **AC-01**, **AC-09**, **AC-14** |
| E.15 | Cancellation and no-show: release in policy (`release:<booking>`); late cancel / no-show → the locked policy version only; academy cancel (`session-changed`) → release all (+ a make-up lot when the policy says so); reservation outcome at session end + register; no register in 24 h → exception | M | C `service-builder` | E.10, E.14 | tests: cancel retried 3× → one release; a late cancel under policy v1 after v2 is published applies v1; a no-show forfeits once with no money charge; an academy cancel releases every booking | **AC-05**, **AC-07** |
| E.16 | Extras: `extra_sessions` + `extra_authorizations` (family `authorizeExtras` / `revokeExtras`: per session or standing up to *n* / a cap; consent text version). Preauthorized → one invoice line per `extra:<athlete>:<event>`, charged to the saved card or wallet; review → queue; strict → booking refused; none → `pending_authorization` + notify | M | C `service-builder` | E.14 | tests: ninth without authorization → no invoice; authorized 9th + 10th, each replayed → exactly two charges; strict blocks the booking; revoke stops the next charge | **AC-02**, **AC-03** |
| E.17 | Money ledger: `deferred_revenue` account; kinds `revenue_recognised`, `revenue_reversed`, `deferred_breakage`; pack / PAYG-at-booking / subscription invoices credit deferred; recognition on consume / forfeit / cycle close; `allocate` for unit value remainders | M | C `service-builder` | E.6 | `ledger.test.ts`: trial balance zero after a pack's full life (buy → consume → expire); the deferred balance equals units left × unit value; reversal re-recognises once; the `d/ledger.ts` header lists the account | AC-14 (money) |
| E.18 | Lot expiry: extend `commerce-credit-expiry` to unit lots (`expire` + `deferred_breakage`); `entitlement-changed` for expiring-soon at 7 and 1 days | S | C `service-builder` | E.14, E.17 | tests: an expired lot can't fund a booking; expiry posts once per lot per run replay; expiring-soon is emitted once per threshold | **AC-13** |
| E.19 | Admin adjustments: `adjustEntitlement` (grant / remove, `entitlements.adjust`) and `grantException` (past zero, `entitlements.exception`); a reason is mandatory; unit entries + audit (+ money when a waiver credits an invoice) | S | C `service-builder` | E.6, E.20 | tests: no reason → refused; the audit event and the unit txn carry the actor and reason; history shows the original and the compensating entry | **AC-11** |
| E.20 | Permissions: `pricing.manage`, `entitlements.view`, `entitlements.adjust`, `entitlements.exception`, `extras.decide`, `attendance.correct` in `COMMERCE_PERMISSIONS` + the iam catalog + role defaults (brief §10) | S | C `service-builder` | — | a domain test pins the role map; the iam catalog test lists them; the console hides what `/me` says is not allowed | — |

### Wave 5 — PAYG payment modes and guests

| Id | Task | Size | Owner | Deps | Done means | Proves |
| --- | --- | --- | --- | --- | --- | --- |
| E.21 | Guest / tourist enrollment: people `guest` athletes (no roster place) + guardian contact + required player / guardian consents (`setConsents`); mobile invite-link flow and the desk flow; PAYG or single-pack booking; retention rule | M | C `service-builder` + `mobile-builder` | E.11, E.22 | tests: a booking refused without both consents for a minor; a guest can't see roster data; guest records purged per retention; the people AGENTS PII table is updated | — |
| E.22 | PAYG payment modes per policy: online at booking (E.10), pay-on-arrival (desk `recordDeskPayment` on the booking's invoice), post-attendance invoice; the `payg.unpaid` block / permit; confirmations and receipts show the payment status | M | C `service-builder` | E.10, E.14 | tests for each mode; an unpaid booking with `block` refused at the next booking; the receipt carries the status | — |

### Wave 6 — mobile and console

| Id | Task | Size | Owner | Deps | Done means | Proves |
| --- | --- | --- | --- | --- | --- | --- |
| E.23 | Mobile wallet per child (`apps/mobile/app/wallet.tsx`): child switcher; sessions this cycle; credit lots; upcoming reservations with deadlines; unit history; the money wallet kept; links to invoices / refunds. Generated client + hooks | M | C `mobile-builder` | E.10, E.14 | a guardian of two children sees separate, correct figures that match the console; a co-guardian sees the same; light / dark / RTL screenshots; VoiceOver reads the counts | **AC-15** |
| E.24 | Mobile booking sheet (`formSheet`) from the family schedule: seats, cost / price, **"Paid from …"**, the override picker only when allowed, deadline + late rule, confirm (haptics); the cancel sheet says release or forfeit | M | C `mobile-builder` | E.11, E.23 | an e2e test books with plan + credits held and shows the allowance as the source before confirming; with override off there is no picker; an `aborted` error reloads | **AC-10** |
| E.25 | Mobile catalogue (plans and packs with validity and policy), buying a pack through `pay-split.tsx`, and the extra-session authorization sheet (from the notification and the wallet) | M | C `mobile-builder` | E.7, E.16 | e2e: a pack bought on the test card shows its lot after the webhook; an authorization given and revoked shows in history | AC-08 (UX), AC-02 (UX) |
| E.26 | Console Settings › Pricing (plans / packs / rates with a version timeline and "Schedule a new price", credit rules) and Settings › Booking policies (versioned); the price fields leave Settings › Memberships | M | C `console-builder` | E.7, E.8 | the 051 checklist passes; e2e schedules a price, and an existing booking keeps its old terms | — |
| E.27 | Console Finance › Entitlements (per player): cycle vs attendance, lots, reservations, extras, pending authorizations, unit + money history; the Adjust drawer (reason required) | M | C `console-builder` | E.19, E.23 | e2e: an adjustment appears in both histories with actor and reason; the figures match the mobile wallet | AC-11 (UX), AC-15 (staff) |
| E.28 | Console Finance › Exceptions queue: extras pending review / authorization, offline conflicts, unresolved reservations; bulk approve → invoice / waive / adjust with a reason; extras pending review also appear as a kind in the front-desk approvals inbox (`extra-session-changed` read model) | M | C `console-builder` + `service-builder` | E.16, E.31 | e2e: waive and invoice each record the staff identity and reason; the inbox shows the kind only to `extras.decide` holders | AC-11 |

### Wave 7 — notifications, reports, offline, gate

| Id | Task | Size | Owner | Deps | Done means | Proves |
| --- | --- | --- | --- | --- | --- | --- |
| E.29 | Notification intents (`d/notifications.ts` + the notifications subscriptions): booking confirmed / cancelled / changed, low balance, expiring / expired credits, renewal allowance, extra approval request, extra charge receipt; a pack line on the purchase receipt | M | C `service-builder` | E.14, E.16, E.18 | tests per intent; no child name in lock-screen previews where the rules forbid it; preferences respected; EN / AR / RU strings | — |
| E.30 | Basic reports + finance overview tiles: subscriptions sold / active / expired, packs sold, credits reserved / consumed / expired, extras by status, PAYG revenue, deferred / unused-credit liability, collections, refunds, unpaid; CSV export (`finance.manage`) | M | C `service-builder` + `console-builder` | E.17 | figures reconcile with the ledger and the unit ledger in a seeded test world; the CSV is downloaded in e2e | — |
| E.31 | Offline reconciliation: conflicting marks from two devices and late marks for a reconciled session become exceptions; a reconnect replays once | S | C `service-builder` | E.13, E.14 | tests: two devices disagree → one exception, no double consumption; a replay after reconnect → no change | AC-09 (conflicts) |
| E.32 | AC suite and release gate: `docs/specs/058-session-entitlements-billing/ac-map.md` lists each AC-01…AC-15 with its test file and name; the e2e flow books, attends, corrects and refunds on staging | S | C `test-engineer` | E.9–E.31 | every AC links a green test in CI; QA signs off on staging | AC-01 … AC-15 |
| E.33 | Docs: commerce / scheduling / attendance / people READMEs and AGENTS (endpoints, events, PII tables), the `docs/standards/backend-events.md` wiring table, `services/inventory.json` regenerated | S | G → C review | E.9–E.31 | the docs-governance check reports no drift | — |

---

## Phase 2 — Advanced (v1.2)

| Id | Task | Size | Owner | Deps | Done means | Proves |
| --- | --- | --- | --- | --- | --- | --- |
| E.34 | Family billing: an optional consolidated family invoice across children; the sibling rule applied to packs and PAYG | M | C `service-builder` + `mobile-builder` | Phase 1 | tests: one family invoice with per-child lines, and per-child units unchanged | AC-15 (family) |
| E.35 | Promotions on packs / PAYG / sessions through the D7 promotions engine (codes + automatic discounts); a discount is locked on the booking's funding | S | C `service-builder` | E.7 | tests: a promo on a pack is redeemed once per payer limit; the booking keeps the discounted quote | — |
| E.36 | Make-up credits: academy cancellation / excused absence → `make_up` lot by policy, with its own expiry; staff grant with a reason | S | C `service-builder` | E.15 | tests per policy branch; a make-up lot is used before paid lots only if the policy says so | — |
| E.37 | Freeze and injury pause on units: extend the allowance and lot expiries by the freeze days, and release reservations in the window; suggest a pause from the medical clearance status word (no diagnosis) | M | C `service-builder` | E.9 | tests: the freeze extends expiry by exactly the days; a reservation in the window is released once | — |
| E.38 | Upgrades immediately (prorated money + prorated allowance difference); downgrades from the next cycle; carryover when `carryover_max > 0` | M | C `service-builder` | E.9, E.17 | tests: upgrade mid-cycle units and money; carryover capped and expiring at the next cycle end | — |
| E.39 | Session waitlists: join when full; when a seat frees, offer it with a funding hold and a time limit; the offer expires → next in line | M | C `service-builder` + `mobile-builder` | E.11 | tests: the freed seat is offered in order; an expired offer releases its hold; no double booking | AC-06 (waitlist) |
| E.40 | Dunning ↔ units: the per-plan grace; suspension blocks reservations; reinstatement restores frozen units; notifications | S | C `service-builder` | E.9 | tests across the dunning schedule | AC-12 (dunning) |
| E.41 | Detailed reporting + exports: utilisation by programme / coach / venue, revenue by programme, the deferred-revenue roll-forward, reconciliation exports by provider / period / academy / session, Stripe payout reconciliation | M | C `service-builder` + `console-builder` | E.30 | the exports reconcile to the ledger in the seeded world; finance signs off on one month | — |

## Phase 3 — Intelligence (later)

| Id | Task | Size | Owner | Deps | Done means | Proves |
| --- | --- | --- | --- | --- | --- | --- |
| E.42 | AI billing assistant: MCP tools over the funding quote, the per-child balances and the explanation of a charge (read-only); writes (authorize extras, buy a pack) with confirmation and the same authorization as a human | M | C `service-builder` | Phase 2 | the tools pass the `ai-mcp-tools` rules (registry-derived, redacted audit, risk-based confirmation) | — |
| E.43 | Demand forecasting: session fill and credit burn by programme / week from history | M | C | E.41 | a backtest on the seeded world is documented | — |
| E.44 | Plan recommendations: suggest a plan or pack from a child's attendance pattern; the academy's price optimisation view | M | C | E.43 | recommendations are explainable (the inputs shown); off by default; no PII in analytics | — |

**Count.** Phase 1: 33 tasks (E.1–E.33). Phase 2: 8 (E.34–E.41). Phase 3: 3 (E.42–E.44).
