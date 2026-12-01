# Spec 058 — Session entitlements and session billing (academy → family)

Status: **draft for owner, finance and QA review**. Target: SOW Phase 1 = **v1.1**, Phase 2 =
**v1.2**, Phase 3 = later. Tasks: `cbc6fc6270:docs/history/REMAINING-TASKS.md` rows 15.16–15.18, 15.53, 15.54 (E.n ids). Gap analysis: `gap-analysis.md`.

Input: the owner's SOW **"Billing & Subscription Management", version 1.0, 11 October 2026**
(proposed implementation baseline). Acceptance criteria AC-01 … AC-15 below are the SOW's §14,
quoted by number. Example prices in the SOW are illustrative and stay configurable per academy.

The brief is based on the code on `main` as of 2026-10-11 (`services/academorix/money/commerce`,
`services/academorix/operations/scheduling`, `services/academorix/operations/attendance`, `services/academorix/academy/reception`, `packages/academorix/domain/src/core/commerce`,
the mobile family payments screens and the console Finance / Settings › Memberships pages). It
builds on ADR 0006 (Academorix Pay), spec 056 decisions D6 (payment methods, Academorix Pay) and
D7 (promotions engine), and keeps every money rule in `AGENTS.md` and `services/academorix/money/commerce/AGENTS.md`:
integer minor units with an explicit currency, balances derived from the ledger, never a mutable
balance column, every write through `writeOp`, every money movement through `post()`.

**Not in scope.** Academorix billing academies for their plan (Stripe Billing in
`services/platform/identity/tenancy/billing*.ts`, PR #48, ADR 0006 §3). Per the module-boundary rule the three
billing things stay apart: academy → family billing (this spec; `academorix/revenue`, which is
`services/academorix/money/commerce` in this repo), Academorix → academy billing (`platform/billing`, tenancy), and
the rail + ledger both use (`platform/payments`; today the Stripe and ledger parts of commerce).

---

## 1. What exists and what is new (one paragraph)

Commerce already bills families **money**: membership plans and memberships with renewals,
proration of the first period, freeze, pause and plan change from the next period; one-off and
membership invoices with VAT by business entity and ZATCA data; orders for products (one product
kind is already `session_pack`, with a `sessions` count, but buying one grants nothing); card
payments via Stripe and Academorix Pay with a verified, idempotent webhook; desk and offline
payments; money wallet credit (`credit_grants`, FIFO by expiry, expiry → breakage); discounts,
promo codes, the sibling rule; instalment plans; dunning with suspension; refunds with four-eyes
approval and credit notes; an append-only, balanced, idempotent double-entry ledger and a
transactional outbox. Nothing counts **sessions**: there is no allowance per cycle, no credit lot
in units, no reservation, no consumption on attendance, no extra-session record, no price
versioning, no per-session booking with a seat limit, and no attendance correction after a
register is locked. This spec adds those, inside commerce, with scheduling and attendance as the
owners of bookings and attendance.

## 2. Placement decision

**Decision.** No new "pricing service". Two sub-domains inside `services/academorix/money/commerce`:

| Sub-domain | Folder | Owns |
| --- | --- | --- |
| **pricing** | `services/academorix/money/commerce/src/modules/pricing/actions/` | the versioned price book: plan, pack and pay-as-you-go (PAYG) offers; price versions with effective dates; credit-cost rules; booking-policy versions (cancellation, no-show, funding order, extras, reservation expiry) |
| **entitlements** | `services/academorix/money/commerce/src/modules/entitlements/` | the entitlement ledger (sessions, not money): grants (allowance per cycle, credit lots), reservations, consumption, release, forfeit, expiry, reversal, adjustments; booking fundings (the quoted terms locked on each booking); extra sessions and parent authorizations |

Pure rules live in `@academorix/domain` (`packages/academorix/domain/src/core/commerce/price-book.ts`,
`entitlements.ts`, `booking-policy.ts`), as every other commerce rule does.

**Why inside commerce.** The booking charge, the payment and the ledger must commit in **one
transaction**: a PAYG booking reserves the session, issues the invoice line, spends wallet money
or opens the card intent and posts to the ledger; a pack purchase grants credits only when the
same verified payment posts; a consumption moves units and recognises deferred revenue together.
`writeOp` already gives one transaction with the durable idempotency row, the ledger posting and
the outbox. A separate service would need a distributed transaction (forbidden) or an
eventually-consistent chain where a family could be charged without the credit, or hold credit
without the charge. The placement test also points here: a second product with no athletes would
not need "sessions included per cycle" verbatim, so it is product code (`academorix/revenue`),
not `platform/billing` or `platform/payments`.

**What stays where.**

- **Scheduling** owns sessions, capacity and bookings (new `session_bookings`), and holds the seat.
- **Attendance** owns marks and corrections; it publishes per-mark events.
- **People** owns athletes, guardians, consents and guest athletes.
- **Commerce** owns money, units and the decision "can this booking be funded, and from what".
- **Front desk** stays a read model plus relays (approvals inbox, desk payments).

### 2.1 The new synchronous call (allowed-synchronous-calls list)

Scheduling calls commerce **synchronously at booking time** for the authoritative funding
decision. Proposed row for the allowed-synchronous-calls list (Basalt checklist §7; the
repo's record is the wiring table in `apps/academorix/help/src/internal/standards/backend-events.md`):

| Caller → owner | Endpoints | Rationale |
| --- | --- | --- |
| scheduling → commerce | `POST /internal/commerce/funding/{quote,reserve,confirm,release}` | The parent is waiting on the booking sheet, and the answer must be authoritative *now*. It says whether the booking can be funded, from which source, for how many credits or how much money, and by when it can be cancelled. An event would let a booking confirm unfunded, or spend the last credit twice. Precedent on the list: scheduling → `commerce.placeExternalOrder` (private sessions), front desk → commerce (day passes, desk payments). |

Rules for the call: it runs under the caller's `AuthData` (the tenant is never in the body); it has
a 2 s deadline; it is idempotent on the booking id (`fund:<bookingId>`); and it **fails closed**.
If commerce does not answer, the booking is refused with a retryable error, and a session is
never booked unfunded. Scheduling passes only the facts of the session: id, kind, the team's
scope path (the programme), resource ids (the venue), coach staff ids, start and end times, and
the athlete. Commerce never reads the scheduling database.

### 2.2 Events (event-first everywhere else)

| Topic (v1) | Publisher | Consumers | Purpose |
| --- | --- | --- | --- |
| `attendance-recorded` | attendance | commerce | one per athlete mark that becomes chargeable / non-chargeable on submit; carries a stable `attendanceEventId` |
| `attendance-corrected` | attendance | commerce | a correction on a submitted or confirmed register; carries `supersedesEventId` |
| `session-booking-changed` | scheduling | commerce, notifications | booked / cancelled / cancelled-late / academy-cancelled; reconciles the two-phase hold (§5.3) |
| `entitlement-changed` | commerce (outbox) | notifications, reports, front desk | counts only per athlete (remaining, reserved, expiring) — no names |
| `extra-session-changed` | commerce (outbox) | notifications, front desk (approvals inbox) | pending authorization / pending review / charged / waived |

The existing `session-changed` (cancelled) and `invoice-changed` (paid) topics are consumed for
academy cancellations and pack grants. Commerce's consumption is idempotent on the attendance event
id (AC-09, AC-14): the event id becomes the unit-ledger posting key.

## 3. Pricing — the versioned price book

**Offers** (heads, editable name / description / active): plans (existing `membership_plans`),
packs (existing `products` with kind `session_pack`) and PAYG rates (new `payg_rates`).

**Price versions** (`price_versions`, append-only): `offer_kind`, `offer_id`, `version`,
`effective_from`, `effective_until?`, `price_minor`, `currency`, tax mode (as the entity's VAT
regime, inclusive/exclusive as exists), and terms:

- **plan:** `allowance_mode` (`fixed_cycle` | `weekly_frequency`), `sessions_per_cycle` (fixed, e.g.
  13; never inferred from weeks), `sessions_per_week`, `allowed_days`, `cycle_anchor`
  (`calendar_month` | `subscription_start`), `grace_days`, `reserve_on_booking`,
  `carryover_max` (0 = off), `extra_policy`.
- **pack:** `credits`, `validity_days` (default 90), the eligibility.
- **PAYG:** a selector over session kind, programme scope path, venue resource id and coach staff id.
  The most specific match wins (coach > venue > programme > kind > default), with a stable
  tie-break by id. Discounts and promotions apply as they do today (D7).

**Eligibility** (on a plan, pack or rate): session kinds, programme / team scope paths (subtree), age
band (from the athlete's DOB on the session date), venues, coaches, weekdays.

**Credit cost** (`credit_rules`, versioned the same way): units per session, keyed by the same
selector; the default is 1.

**Rules.**

- A published version is never edited. A price change is a new version with a future (or today's)
  `effective_from`. Archiving an offer stops new sales; existing memberships, lots and bookings keep
  their version.
- `upsertPlan` / `upsertProduct` keep working: a change to price or terms writes a new version.
  Migration backfills v1 from today's rows.
- **Quoted terms are locked on the booking.** `booking_fundings` stores the price version, the
  policy version, the unit cost, the amount, the source and the computed cancellation deadline.
  Historical bookings never re-price.
- The family catalogue (`GET /commerce/catalogue?athleteId=`) lists eligible plans and packs and the
  rates in effect, with validity, the cancellation policy text and any extra-session charge,
  before checkout (SOW §7).

**Booking-policy versions** (`policy_versions`, append-only, academy- or scope-level, effective
dated): the cancellation window (hours), the late-cancel outcome, the no-show outcome, the
academy-cancel outcome (release / make-up lot; PAYG money always comes back, it is not a policy
choice), the reservation hold TTL, the funding
order and `parent_override`, the extra policy, and the unpaid-PAYG rule (block / permit). Defaults
come from settings keys (`settings.ts` → `pnpm academorix gen settings`); the versioned row is what a booking
references. Policies live in commerce because a booking must reference an immutable version.

## 4. Entitlements — the unit ledger

The same shape as the money ledger, counting **units** (one unit = one credit; an allowance
session is one unit of an allowance grant).

- **`entitlement_grants`** (append-only): `athlete_id`, `payer_user_id`, `source` (`allowance` |
  `pack` | `make_up` | `carryover` | `trial` | `adjustment` | `exception`), the `membership_id` /
  `invoice_id` / order line, the `price_version_id`, `units`, `valid_from`, `expires_on`, the cycle
  bounds, and an eligibility snapshot.
- **`entitlement_txns` + `entitlement_entries`** (append-only by trigger; each txn balanced to zero
  in units by a deferred constraint trigger, like `ledger_entries`): entries move units between
  per-grant buckets: `issued` → `available` → `reserved` → `consumed` / `forfeited`, and
  `available` → `expired`. A txn's `kind` is one of `grant`, `reserve`, `release`, `consume`,
  `consume_direct` (attended without a reservation), `forfeit`, `expire`, `reverse`, `adjust` or
  `exception`. Every txn has a unique `(tenant_id, key)`: `reserve:<bookingId>`,
  `consume:<attendanceEventId>`, `release:<bookingId>`, `reverse:<attendanceEventId>`, and so on.
  A replay posts once (AC-05, AC-09). A mistake is a new compensating txn, never an edit (AC-11,
  AC-14).
- **Balances are derived**: `SUM(units)` per grant and bucket, never a column. Per athlete:
  *included*, *booked*, *reserved*, *attended*, *consumed*, *remaining*, *extra* (SOW §4), and per
  lot *available*, *reserved*, *consumed*, *expired* (SOW §5). `ledger.test.ts`'s "no column named
  balance" guard is extended to the new tables.
- **Never negative.** Available can never go below zero. The only way past that is an `exception`
  grant by a holder of `entitlements.exception`, with a mandatory reason, audited (SOW §5).
- **Extras** (`extra_sessions`): one row per athlete per session attended beyond the
  allowance with no other source, keyed `extra:<athleteId>:<eventId>`. Its status is one of
  `pending_authorization`, `pending_review`, `charged`, `waived`, `invoiced` or `blocked`
  (blocked happens at booking time).
- **Parent authorizations** (`extra_authorizations`): payer, athlete, the scope (this session, or
  standing up to *n* extras per cycle, up to a money cap), the price version, the consent text
  version, the channel, the time, and a revoke time. The authorization must exist **before** the
  attendance (SOW §2).

## 5. Flows

### 5.1 Funding order (deterministic; shown before confirmation)

`chooseFunding(athlete, session, policy)` in the domain, pure and tested:

1. The **allowance** of the cycle containing the session, if the plan is eligible and units remain.
2. **Credit lots**: eligible, unexpired on the session date, with enough units. The
   earliest `expires_on` goes first (no-expiry last), then the oldest `granted_at`, then the id.
   Sessions costing more than one credit draw from one lot where possible, else across lots in
   that order.
3. **Authorized PAYG**: the rate in effect, paid as policy allows: online at booking (wallet money
   first, then the saved card; the existing `payWithSplit` order), pay-on-arrival (desk), or a
   post-attendance invoice.
4. Otherwise, the **extra policy** decides (§5.5) or the booking is refused with the reason.

The quote returns the chosen source, the units or amount, the remaining after, and the
cancellation deadline (AC-10). A parent may choose another **eligible** source only when the
academy's policy has `parent_override` on (default off); the override is recorded on the funding.

### 5.2 Grants

- **Packs.** Commerce's own `invoice-changed` subscription grants the lot when the invoice
  is paid (status `paid`), with key `pack:<invoiceId>:<lineId>`. The paid state comes from the verified
  Stripe webhook (already idempotent on the event id, `stripe_events`) or from an approved
  offline payment (`recordInvoicePayment`, finance permission). A redelivered webhook grants once
  (AC-08). A failed payment leaves the invoice unpaid, so there is no lot (AC-12).
- **Allowance.** `billMemberships` (the existing renewal cron) also grants the cycle's allowance
  (`allowance:<membershipId>:<cycleStart>`). In fixed mode that is one grant for the cycle; in weekly
  mode it is one grant per week (branch time zone and week start), expiring at the week's end. A
  first, partial cycle is prorated by the domain's `prorate` applied to units, rounded down (or the
  full allowance if the academy chose full charge). The money side already follows
  `prorateFirstPeriod`.
- **Payment state.** A membership in `past_due` keeps its allowance through `grace_days`. When
  dunning suspends it, new reservations are refused and the remaining units are frozen, not
  expired. Reinstatement on payment unfreezes them. A failed payment never gives unrestricted
  entitlement (AC-12).

### 5.3 Booking (seat + funding)

Scheduling's `bookSession` (family or desk, `Idempotency-Key`):

1. In scheduling's transaction, lock the session row (`SELECT … FOR UPDATE`) and count active
   bookings against `events.capacity`. A full session is refused (it joins the waitlist in Phase 2).
2. Call `commerce.funding.reserve` (idempotent on `fund:<bookingId>`). Commerce, in one
   `writeOp`, takes `pg_advisory_xact_lock` on `(tenant, athlete)` and locks the athlete's grants
   (`FOR UPDATE`). It re-runs `chooseFunding`, writes the `booking_fundings` row as `held` with
   `hold_expires_at` (default 10 min), and posts `reserve`. For PAYG it issues the invoice
   line and spends the wallet, or opens the card intent, in the same transaction.
3. Scheduling commits the booking, then calls `confirm` (`held` → `reserved`).

Two parallel bookings of the last seat serialise on the session row lock. Two parallel bookings
spending the last credit (even for different sessions) serialise on the athlete lock (AC-06).

**Partial failure is safe and reconcilable.** If scheduling's commit fails after a reserve, the
hold expires: a commerce sweeper cron (every minute) releases holds past `hold_expires_at` whose
booking `session-booking-changed` never confirmed. If `confirm` fails after commit, the
`session-booking-changed` (booked) event confirms it. Seat first, units second, confirm last; a
crash at any point leaves at worst a short-lived hold, never a charge without a booking.

Team roster sessions keep RSVP. For them a plan with `reserve_on_booking = false` consumes
directly on attendance (`consume_direct`); SOW §9 says "optionally reserve".

### 5.4 Cancellation, no-show and academy cancellation

- **Cancel in policy** (before the locked deadline) releases the reservation (`release:<bookingId>`,
  so a retry restores once, AC-05). PAYG money follows the units: an unpaid invoice is voided, a
  paid one comes back as wallet credit, a part-paid one is both (what was paid to the wallet, the
  unpaid rest credited so nobody chases it). A walk-in visitor's payment comes back the way it was
  paid, as a held staff refund. A card refund of a PAYG session stays a staff action through the
  refund screens; a cancel never sends one by itself.
- **Late cancel or no-show** applies the **published policy version locked on the booking**, and
  only that (AC-07): forfeit the units (`forfeit`), or for PAYG keep the charge. It is never a
  second charge; the forfeit key equals the booking key.
- **Academy cancels the session** (`session-changed` cancelled): release every reservation and
  give every PAYG charge back the same way as a timely cancel, whatever the policy and however
  late: the family did not cancel, so the forfeit rule never applies. The policy only decides
  whether a `make_up` lot (with its own expiry) is also granted. A PAYG booking draws no units,
  so it earns no make-up lot. There is no "refund" option: money is not a policy choice, and a
  stored policy version that still holds the old `refund` value is read as `release` (what it
  already did).
- **Reservation expiry.** At session end a reservation waits for its attendance outcome. When the
  register is submitted, an absent mark applies the no-show policy and an excused mark applies the
  excused rule (release by default). If no register exists 24 h after the end, the reservation goes
  to the exceptions queue. It is never forfeited silently.

### 5.5 Attendance → consumption, extras and corrections

Attendance publishes `attendance-recorded` on submit, one per athlete, with
`attendanceEventId = hash(eventId, athleteId, revision)`. An offline replay of the same mark (the
mobile queue may replay for days; attendance's durable `idempotency_keys` already dedupe the write)
maps to the same id. Commerce, idempotent on that id:

- **present / late** + reservation → `consume` (AC-04 → consumed; AC-01: 8 of 8 → remaining 0).
- **present / late** without a reservation → `consume_direct` from the funding order. If there is
  no source → an **extra** (AC-02):
  - `preauthorized` with a valid authorization → issue one extra-session invoice line (key
    `extra:<athleteId>:<eventId>`, so at most one charge each; AC-03) and charge the saved card or
    wallet.
  - `review` → `pending_review` in the exceptions queue (approve → invoice, waive, or adjust).
  - `strict` → never reached by attendance: booking refused it. A walk-in attendance with no source
    becomes `pending_review` with the flag `policy_breach`.
  - No authorization → `pending_authorization`, which notifies the parent. **Nothing is charged
    without a recorded authorization** (AC-02).
- **Corrections.** Attendance gains `correctMark` on a submitted or confirmed register. It needs the
  `attendance.correct` permission and a mandatory reason, is audited, and publishes
  `attendance-corrected` with `supersedesEventId`. Commerce posts `reverse:<supersededId>` (units
  back, revenue recognition reversed, an extra charge voided or credit-noted through the existing
  void / refund paths), then applies the new outcome. Both are traceable entries (AC-14).
- **Offline conflicts** (two devices disagree, or a mark arrives for a session already reconciled)
  sync once and go to the exceptions queue for admin review (SOW §11).

### 5.6 Subscriptions over time

- **Renewal.** The existing cron opens the next cycle and grants its allowance.
- **Upgrade (Phase 2).** Immediate. The money side is prorated (`prorate`); the allowance side
  grants the prorated difference for the rest of the cycle.
- **Downgrade.** From the next cycle (exists as `pendingPlanId`).
- **Freeze / injury pause (Phase 2).** Uses the existing `FreezePolicy`, extended to units: the
  allowance and lot expiries move by the freeze days, and reservations inside the window are
  released. An injury pause can be suggested from the medical clearance status word, never a
  diagnosis.
- **Cancellation.** At period end (exists). Unused units expire with the cycle.
- **Carryover.** Only when `carryover_max > 0`: up to that many unused allowance units become a
  `carryover` lot expiring at the next cycle's end.
- **Free trial.** A `trial` grant of one unit; consuming it never touches paid entitlement.

### 5.7 Guest / tourist enrollment (SOW §6)

There is a short flow on mobile (invite link / QR) and at the desk. People creates a **guest
athlete** (status `guest`, no roster place) with the guardian's contact and the required player and
guardian consents (the existing `setConsents`). The guest then books PAYG or a single pack. Guest
records follow people's retention rule. Commerce sees only the athlete and payer ids.

## 6. Money ledger: cash, receivable, deferred, earned

New system account **`deferred_revenue`** (liability). New `LedgerTxnKind`s:
`revenue_recognised`, `revenue_reversed`, `deferred_breakage`.

| Event | Posting |
| --- | --- |
| Pack / PAYG-at-booking / subscription invoice issued | Dr `receivable:<payer>` · Cr `deferred_revenue` (net) · Cr `vat` (VAT at the tax point, unchanged) |
| Payment (card / desk / transfer / wallet) | unchanged (Dr `cash` / `cash_desk` / `bank` / `wallet:` · Cr `receivable:`) |
| Credit consumed or forfeited | Dr `deferred_revenue` · Cr `revenue`, by the unit value (net ÷ credits, with the remainder on the last unit via `allocate`) |
| Lot expired | Dr `deferred_revenue` · Cr `breakage` |
| Subscription session consumed | Dr `deferred_revenue` · Cr `revenue` (cycle net ÷ included sessions); the unused rest at cycle close |
| Extra session / post-attendance PAYG invoice | Dr `receivable:` · Cr `revenue` · Cr `vat` (earned at once) |
| Attendance corrected | `revenue_reversed` (Dr `revenue` · Cr `deferred_revenue`), then re-recognised |

**Cash received** is `cash` + `cash_desk` + `bank`. **Receivables** are `receivable:*`. **Deferred /
prepaid** is `deferred_revenue`, which is also the unused-credit liability; it reconciles with the
units × unit value. **Earned** is `revenue` + `breakage` − `refunds`. Every figure is a `SUM`. Final
accounting treatment depends on jurisdiction and policy (SOW §10); the recognition rule is a
settings choice (`revenue.recognition`: on consumption, default; or at invoice, for academies that
want cash-like books).

## 7. Parent mobile UX

Rules: hooks from `@academorix/api/react` only; mutation hooks add the idempotency key; HeroUI
Native + Uniwind tokens; light / dark / RTL; accessible labels; colour never the only signal.

- **Wallet** (`apps/academorix/mobile/src/app/wallet.tsx`, extended): a child switcher (separate entitlements per
  child) with four parts:
  - **Sessions this cycle**: included, booked, attended, remaining, extras, the renewal date.
  - **Credit lots**: units left, expiry, eligibility in plain words, expiring-soon badges.
  - **Upcoming reservations**, each with its cancellation deadline.
  - **History**: the unit ledger in plain words.

  The money wallet section stays as it is. Invoices and refunds link to the existing screens
  (AC-15).
- **Booking sheet** (`formSheet`), opened from the family schedule for a bookable session:
  - the session, seats left, and the credit cost or price;
  - **"Paid from: Standard plan · 5 of 8 left"**, or **"Starter pack · 1 credit, expires 3 Dec"**,
    or **"Pay as you go · AED 180"** (AC-10);
  - a source picker only when the academy allows override;
  - the cancellation deadline and the late / no-show rule in one line;
  - confirm with haptics, then a confirmation showing the payment status.

  The cancel sheet shows whether the credit comes back or is forfeited before the parent confirms.
- **Plans & packs** (catalogue): eligible plans and packs with price, validity and policy. Buying
  a pack reuses `pay-split.tsx`.
- **Extra-session authorization sheet**: from the notification or the wallet. It shows the price
  version and the cap; the choices are this session or standing.
- **Notifications** (§9) deep-link to these screens.

## 8. Academy console UX

Rules: the 051 checklist and the 056 standard (KPI groups, drawers, bulk actions, no placeholder
controls).

- **Settings › Pricing**: plans, packs and PAYG rates, each with a **version timeline** (current,
  scheduled, past) and "Schedule a new price" (effective date). Credit-cost rules. It replaces
  the price fields in Settings › Memberships.
- **Settings › Booking policies**: cancellation, no-show, academy-cancel, funding order and parent
  override, extras mode, unpaid PAYG and hold TTL, as versioned policies with effective dates.
- **Finance › Entitlements** (per player): attendance against entitlement for the cycle; lots;
  reservations; extras; pending authorizations; the unit history beside the money history. The
  **Adjust** drawer covers grant, remove and exception, each needing a reason (AC-11).
- **Finance › Exceptions**: the queue of extras pending review or authorization, offline
  conflicts and unresolved reservations. Bulk **approve → invoice**, **waive** and **adjust**,
  each with a reason and the staff identity recorded. Extras pending review also appear in the
  front-desk approvals inbox as a kind, through the `extra-session-changed` read model.
- **Finance overview tiles**: active subscriptions, packs sold, credits reserved / consumed / expired,
  extras, PAYG revenue, deferred revenue (unused-credit liability), collections, unpaid invoices.
  Revenue by programme comes in Phase 2.

## 9. Notifications and reports

**Notifications** (new intents in `packages/academorix/domain/src/core/commerce/notifications.ts`; no child name
in a lock-screen preview where the house rules forbid it; preferences respected):

- booking confirmed (with source and deadline), booking cancelled (released or forfeited) and
  booking changed;
- low credit balance (≤ 2 units, a setting), credit expiring (7 days and 1 day before), credits
  expired;
- subscription renewed (the allowance granted);
- extra-session approval request and extra-session charge receipt;
- pack purchase receipt: the existing invoice receipt with a line naming the credits.

Failed payment, dunning and refund confirmation exist.

**Reports** (commerce admin endpoints, derived; exports in CSV):

- **Phase 1:** subscriptions sold / active / expired; packs sold, credits reserved / consumed /
  expired; extras by status; PAYG revenue; deferred revenue / unused-credit liability; collections
  and refunds; unpaid invoices.
- **Phase 2:** attendance utilisation by programme / coach / venue; revenue by programme;
  reconciliation exports by provider, period, academy and session; the deferred-revenue
  roll-forward.

## 10. Permissions and audit

New entries in `COMMERCE_PERMISSIONS` (`packages/academorix/domain/src/core/commerce/pricing.ts`) and the iam
catalog:

| Permission | Roles (default) | Gates |
| --- | --- | --- |
| `pricing.manage` | owner, admin, finance | offers, price versions, credit rules, policy versions |
| `entitlements.view` | owner, admin, branch_manager, front_desk, finance | Finance › Entitlements, exceptions (read) |
| `entitlements.adjust` | owner, admin, finance | grant / remove units (reason required) |
| `entitlements.exception` | owner, admin | an exception past zero available (reason required) |
| `extras.decide` | owner, admin, branch_manager, finance | approve / waive / invoice extras |
| `attendance.correct` | owner, admin, head coach of the team | correct a submitted or confirmed register (reason required) |

Refunds keep `refunds.request` / `invoices.refund` with four-eyes. Exports keep `finance.manage`.
Every write stages an `audit-recorded` event through the outbox: price version published, policy
version published, entitlement adjusted / exception, extra decided, authorization given /
revoked, attendance corrected. Unit and money entries carry the actor and reason, so history is
immutable and traceable (AC-11).

**PII.** There are no new personal fields in commerce, only athlete / payer ids. The consent text
version on an authorization is recorded. Guest athletes are people's data under its retention
rule. Card data stays tokenised (`pm_…`).

## 11. Testing (what proves each AC)

Domain unit tests cover `chooseFunding`, `cancellationOutcome`, unit balancing, proration of units
and price-book resolution. Commerce `encore test` covers grant / reserve / consume / release /
reverse, the webhook replay, expiry and deferred revenue. Scheduling and commerce together run a
concurrency test: two parallel bookings for the last seat and the last credit, each run 50 times.
Attendance tests cover replay and correction. Isolation tests cover every new table (tenant B sees
zero rows; a handler without `withTenant` returns zero rows). Mobile and console e2e tests cover
the booking sheet, the wallet and the exceptions queue. The AC → test map is task E.32.

## 12. Open implementation confirmations (SOW §16) — recommended defaults

Each is **recommended — owner to confirm**. The answers are recorded in `decisions.md` beside this
file (task E.1).

| # | Question | Recommended default |
| --- | --- | --- |
| 1 | Monthly entitlement fixed per calendar month or rolling from start? | **Support both** per plan (`cycle_anchor`); **default calendar month**. A mid-month start is prorated: money by the existing `prorateFirstPeriod`, allowance units rounded down. Weekly-frequency plans use weeks in the branch time zone and its week start. — *recommended — owner to confirm* |
| 2 | Reservation and expiry timing (monthly entitlement and credits)? | **Reserve on booking** (credits always; allowance when the plan's `reserve_on_booking` is on, the default for bookable sessions; roster team sessions consume on attendance). There is a 10 min hold until the booking commits. **Unconfirmed reservations expire at session end**: once the register is in, absent → no-show policy, excused → release; no register within 24 h → exceptions queue, never a silent forfeit. — *recommended — owner to confirm* |
| 3 | Funding priority, and can parents override at checkout? | **Allowance → earliest-expiring eligible lot → authorized PAYG**, shown before confirmation. **Parents may override only when the academy enables it** (default off), and only between eligible sources. — *recommended — owner to confirm* |
| 4 | Cancellation / no-show windows, credit expiry, taxes, consumer protection per market? | **24 h cancellation window**. Late cancel and no-show **forfeit the reserved unit** (PAYG: no refund), with no extra money charge. An academy cancellation releases and grants a make-up credit. **Credit expiry 90 days** from purchase (a pack may override; matches today's `makeUpCreditExpiryDays`). Taxes follow the business entity's VAT regime as exists (AE 5 %, SA 15 % + ZATCA, BH 10 %, OM 5 %). Consumer protection (cooling-off for online purchases, refund of unused credit, expiry disclosure) is reviewed per market by the owner / legal before launch there. An unused-credit refund goes through the existing four-eyes refund flow. — *recommended — owner to confirm* |
| 5 | Payment gateway, invoice numbering, currencies, reconciliation / exports? | **Stripe via Academorix Pay** (Connect destination charges, ADR 0006), with desk / transfer as exists. **Invoice numbering as exists**: the tenant's sequence with the settings prefix; SA business entities also carry the ZATCA ICV + previous-hash chain per entity. Separate per-entity sequences only if the owner asks. **Currencies**: the business entity's currency (AED, SAR, BHD, OMR); BHD and OMR have three minor digits, and task E.6 checks `formatMoney` and the minor-unit maths for them. **Exports**: CSV by provider, period, academy and session; Stripe payout reconciliation against the ledger's `cash` (Phase 1 basic, Phase 2 detailed). — *recommended — owner to confirm* |

## 13. Phases

| SOW phase | Release | Scope (E.n ids, in `cbc6fc6270:docs/history/REMAINING-TASKS.md` rows 15.16–15.18, 15.53, 15.54) |
| --- | --- | --- |
| 1 — Core | **v1.1** | all three models, funding order, booking / attendance reconciliation, payments, invoices, parent wallet, extras authorization, basic reports, guest enrollment, corrections, offline reconciliation, deferred revenue |
| 2 — Advanced | **v1.2** | family billing, promotions on packs / PAYG, make-up credits, freezes / injury pause on units, upgrades / downgrades / carryover, session waitlists, dunning tied to units, detailed reporting and exports |
| 3 — Intelligence | later | AI billing assistant (MCP tools, same authorization as humans), demand forecasting, plan recommendations |
