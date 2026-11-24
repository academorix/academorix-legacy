# Spec 058 — Gap analysis against the SOW (code on `main`, 2026-10-11)

Input: the SOW "Billing & Subscription Management", v1.0, 11 October 2026. Every requirement in
§2–§13 and every acceptance criterion AC-01 … AC-15 (§14) is mapped to one state:

- **exists**: built, with file refs;
- **partial**: something to build on exists, and the row says what is missing;
- **missing**: nothing usable yet.

The task that closes each gap is in the last column (E.n ids, now in `REMAINING-TASKS.md` rows 15.16–15.18, 15.53, 15.54).

Paths are relative to the repo root. `c/` = `services/money/commerce/`, `d/` =
`packages/academorix/domain/src/commerce/`.

## Summary

| | exists | partial | missing | total |
| --- | --- | --- | --- | --- |
| Requirements (R-01 … R-69) | 10 | 39 | 20 | 69 |
| Acceptance criteria (AC-01 … AC-15) | 0 | 6 | 9 | 15 |

**The 10 biggest gaps** (they block the most ACs):

1. **No entitlement (unit) ledger.** No allowance, no credit lot in units, no reservation,
   consumption, release, forfeit, expiry or reversal (R-01, R-03, R-12, R-19; AC-01, AC-04,
   AC-05, AC-13). → E.4, E.6, E.10, E.14
2. **No per-session booking with a seat limit.** Scheduling has roster RSVPs and private
   bookings only; `events` has no capacity (R-18, R-49; AC-06). → E.11, E.12
3. **Attendance publishes register-level events only, and a confirmed register can never be
   corrected.** There is no per-mark event id to consume on, and no correction path (R-16, R-40;
   AC-09, AC-14). → E.13, E.14
4. **No funding engine or funding order.** Nothing decides allowance → lot → PAYG, and nothing
   shows it before confirmation (R-04, R-08; AC-10). → E.4, E.10, E.24
5. **No extra-session record and no parent authorization** (R-02, R-13, R-14; AC-02, AC-03).
   → E.16, E.25, E.28
6. **No price versioning.** Plans and products are edited in place (`Object.assign` in
   `upsertPlan`), with no effective dates and no quoted terms locked on a booking (R-06, R-11).
   → E.3, E.7
7. **No cancellation / no-show / academy-cancel policy versions** (R-05, R-42; AC-07). → E.5, E.8,
   E.15
8. **Session packs are sold but grant nothing.** Product kind `session_pack` has a `sessions`
   count, and a paid invoice does nothing with it (R-17; AC-08, AC-12). → E.9
9. **No deferred revenue.** Invoices post straight to `revenue`, so there is no unused-credit
   liability (R-50, R-64). → E.17, E.30
10. **No PAYG rate table** by session type, programme, venue or coach. Only the private coach's
    hourly rate exists (R-23). → E.3, E.7, E.22

## Requirements

### §2 Agreed design decisions

| Id | Requirement | State | Evidence / what is missing | Task |
| --- | --- | --- | --- | --- |
| R-01 | Monthly allowance consumed on confirmed attendance; booking may reserve | **missing** | `c/entities.ts` `MembershipRow` holds price / period only; no units anywhere | E.9, E.14 |
| R-02 | Extra attendance needs advance parent authorization, else flag or block | **missing** | — | E.16 |
| R-03 | Credits reserved on booking, consumed on attendance / chargeable no-show, released on timely cancel | **missing** | — | E.10, E.14, E.15 |
| R-04 | Subscription + credits + PAYG at once; configurable, visible funding priority | **missing** | The money precedent only: `payWithSplit` spends wallet credit first, then the card (`c/api-family.ts`, `c/ledger.ts` `allocate`) | E.4, E.10 |

### §3 Academy configuration and common rules

| Id | Requirement | State | Evidence / what is missing | Task |
| --- | --- | --- | --- | --- |
| R-05 | Academy configures currency, tax, payment methods, billing period, time zone, calendar, programmes, capacities, cancel / no-show policies | **partial** | **Exists:** currency + VAT by business entity (`tenancy.invoicingEntity`, `d/tax.ts`); payment methods (`c/payment-config.ts`, D6); branch time zone + season calendar (`services/academy/scheduling` `calendar_settings`); team capacity (`teams.capacity`). **Missing:** session capacity, cancellation / no-show policies | E.8, E.11 |
| R-06 | Plans / packs have effective dates and versioned prices; history keeps the quoted terms | **partial** | Memberships snapshot `planName` / `priceMinor`, and invoices snapshot `lines` (`c/entities.ts`). **Missing:** versions, effective dates; `upsertPlan` / `upsertProduct` edit in place (`c/api-admin.ts`) | E.3, E.7 |
| R-07 | A session can cost 1+ credits; eligibility by age, team, programme, location, coach | **missing** | Session facts exist (`events.kind`, `teamId`, `resourceIds`, `coachStaffIds` in `services/academy/scheduling/entities.ts`); there are no rules over them | E.3 |
| R-08 | Deterministic funding order, shown before confirmation | **missing** | — | E.4, E.10, E.24 |
| R-09 | Overrides only by permissioned staff, with reason + audit | **partial** | Money: `adjustWallet` needs `wallet.adjust` + reason, audited (`c/api-admin.ts`). **Missing** for units | E.19, E.20 |

### §4 Model A — monthly subscriptions

| Id | Requirement | State | Evidence / what is missing | Task |
| --- | --- | --- | --- | --- |
| R-10 | Fixed monthly allowance and weekly-frequency modes (13 is fixed, not inferred) | **missing** | `membership_plans` has `cadence`, `priceMinor`, `teamId` only (`c/migrations/1_commerce.up.sql`) | E.3, E.9 |
| R-11 | Create / publish / archive / version plans with price, sessions, allowed days, start / renewal, grace | **partial** | `upsertPlan` + `active` flag; Settings › Memberships (`apps/console/src/components/dashboard/commerce/settings-memberships.tsx`); renewals by `billMemberships` (`c/internal.ts`); grace is the global dunning policy (`d/pricing.ts` `DEFAULT_DUNNING_POLICY`). **Missing:** sessions, allowed days, versions, a per-plan grace | E.7, E.26 |
| R-12 | Track booked, reserved, attended, consumed, remaining, extra separately | **missing** | Attendance marks exist (`services/academy/attendance/entities.ts` `MarkRow`); nothing counts against an allowance | E.4, E.6 |
| R-13 | At check-in, reconcile attendance to the allowance; excess = extra event, not an automatic charge | **missing** | — | E.14, E.16 |
| R-14 | Extra-session policies: preauthorized auto-bill, review / waive, strict limit | **missing** | — | E.5, E.16 |
| R-15 | Proration mid-cycle, renewals, upgrades, downgrades, freezes, cancellations, carryover (when enabled) | **partial** | Money: `prorate` + `prorateFirstPeriod` (`d/pricing.ts`, `c/settings.ts`); renewals (`billMemberships`); plan change from next period (`pendingPlanId`, `c/api-billing.ts`); freeze (`FreezePolicy`, `freezeMembership`); pause / cancel at period end (`d/memberships.ts`). **Missing:** immediate upgrade, carryover, all of it applied to allowances | E.9, E.37, E.38 |
| R-16 | Attendance corrections reverse and reapply consumption safely | **missing** | `services/academy/attendance/api.ts`: "a confirmed register is never edited" | E.13, E.14 |

### §5 Model B — prepaid credits

| Id | Requirement | State | Evidence / what is missing | Task |
| --- | --- | --- | --- | --- |
| R-17 | Credits only after verified payment, or an approved offline payment | **partial** | `session_pack` products (`c/api-admin.ts` `upsertProduct`, `d/orders.ts`); verified webhook (`c/webhook.ts`, `stripe_events`); offline `recordInvoicePayment`. **Missing:** a grant on paid | E.9 |
| R-18 | On booking, validate balance + capacity atomically, reserve, confirm | **missing** | Lock patterns exist for other things (`pg_advisory_xact_lock` in `services/academy/front-desk/passes.ts`, `services/academy/scheduling/private-sessions.ts`, `c/op.ts`); no session booking | E.10, E.11 |
| R-19 | Consume at attendance; release on eligible cancel; forfeit by late-cancel / no-show policy | **missing** | — | E.14, E.15 |
| R-20 | Wallet shows available, reserved, consumed, expired credits + full history | **partial** | Money wallet: lots with expiry + history (`apps/mobile/app/wallet.tsx`, `c/wallet.ts` `walletView`). **Missing:** units, per child | E.23 |
| R-21 | Multiple lots, expiry, earliest-expiring first, approved adjustments / refunds | **partial** | Money: `credit_grants` + `credit_allocations` FIFO by expiry, `expireCredit` cron (`c/wallet.ts`, `c/ledger.ts` `grantsRemaining`); pack refunds through the refund flow (`c/refunds.ts`). **Missing:** the same for units | E.6, E.10, E.18, E.19 |
| R-22 | Never negative available without an approved admin exception | **partial** | Money wallet cannot overdraw (`allocate`). **Missing** for units | E.4, E.19 |

### §6 Model C — pay as you go

| Id | Requirement | State | Evidence / what is missing | Task |
| --- | --- | --- | --- | --- |
| R-23 | Price by session type, programme, venue or coach; tax; discounts | **partial** | Private coach hourly rate (`private_coach_profiles`), facility hire orders; discounts / promo / VAT (`c/orders.ts` `priceDraft`, `d/pricing.ts`). **Missing:** a rate table by selector | E.3, E.7 |
| R-24 | Online at booking, approved pay-on-arrival, or post-attendance invoice | **partial** | Online pay (`payWithSplit`, Stripe), desk payment (`recordDeskPayment`), one-off invoices (`issueOneOffInvoice`); tied to sessions only for private sessions (`placeExternalOrder`, `c/external-orders.ts`) | E.22 |
| R-25 | Guest / tourist enrollment with player + guardian consent | **partial** | Trial pipeline (leads, trials) and consents in people (`services/academy/people/placements.ts`, `services/academy/people/guardians.ts` `setConsents`); day passes for visitors (`services/academy/front-desk/passes.ts`). **Missing:** a guest athlete that can book and pay | E.21 |
| R-26 | Confirmations / receipts show payment status; unpaid blocked or permitted by policy | **partial** | Invoice status + receipts; private bookings show payment status to staff. **Missing:** the policy and booking confirmations | E.8, E.24, E.29 |

### §7 Parent mobile experience

| Id | Requirement | State | Evidence / what is missing | Task |
| --- | --- | --- | --- | --- |
| R-27 | Eligible plans and packs, pricing, validity, cancellation policy, extra charge before checkout | **partial** | `membershipPlans` (GET `/commerce/plans`). **Missing:** packs, validity, policy text, eligibility | E.7, E.25 |
| R-28 | Several children with separate entitlements; optional consolidated payment | **partial** | `familyBilling` lists children's memberships + invoices; payment is per payer (`c/api-billing.ts`, `apps/mobile/app/family/(payments)/payments.tsx`). **Missing:** per-child entitlements | E.23 |
| R-29 | Calendar shows sessions, capacity, eligibility, credit cost, price | **partial** | Family schedule with RSVP (`apps/mobile/app/family/(schedule)/schedule.tsx`). **Missing:** capacity, cost, eligibility | E.24 |
| R-30 | Booking flow shows funding source, credits / amount reserved, cancellation deadline, confirmation | **missing** | — | E.24 |
| R-31 | Wallet: remaining allowance, lots, upcoming bookings, history, invoices, refunds | **partial** | Invoices (`apps/mobile/app/invoices`), money wallet, refund requests. **Missing:** allowance, lots, bookings | E.23 |
| R-32 | Reminders: renewal, low balance, expiry, failed payment, extra approval, booking changes | **partial** | Dunning reminders + final notice (`c/internal.ts`), payment failed (`c/webhook.ts`), session changed / cancelled (`services/platform/notifications/subscriptions.ts`). **Missing:** low units, expiry of lots, renewal allowance, extra approval, booking confirmed | E.29 |

### §8 Academy administration

| Id | Requirement | State | Evidence / what is missing | Task |
| --- | --- | --- | --- | --- |
| R-33 | Manage plans, bundles, PAYG rates, promotions, taxes, policy versions | **partial** | Plans, products, discounts (`apps/console/src/components/dashboard/commerce/discounts-view.tsx`), tax / ZATCA settings. **Missing:** rates, versions, policies | E.26 |
| R-34 | Per-player attendance vs entitlement, exceptions, extras, pending authorizations | **missing** | — | E.27 |
| R-35 | Approve / waive / adjust / invoice extras with reason + staff identity | **missing** | The approvals inbox pattern exists (`services/academy/front-desk/approvals.ts`) | E.28 |
| R-36 | Issue invoices, record offline payments, refund, reconcile | **exists** | `issueOneOffInvoice`, `voidInvoices`, `recordInvoicePayment`, refunds with four-eyes (`c/refunds.ts`), Connect balance + payouts (`c/api-connect.ts`) | — |
| R-37 | Staff permissions for pricing, adjustments, waivers, refunds, exports | **partial** | `COMMERCE_PERMISSIONS` (`d/pricing.ts`). **Missing:** `pricing.manage`, `entitlements.*`, `extras.decide`, `attendance.correct` | E.20 |
| R-38 | Dashboard: active subs, sales, collections, unpaid, credit liability, redeemed credits, revenue by programme | **partial** | Finance overview / dashboard (`apps/console/src/components/dashboard/finance-ops/overview-view.tsx`, `analytics/finance-dashboard.tsx`). **Missing:** liability, redeemed credits, revenue by programme | E.30, E.41 |

### §9 Workflow and state management

| Id | Requirement | State | Evidence / what is missing | Task |
| --- | --- | --- | --- | --- |
| R-39 | Subscription booking: check eligibility, optionally reserve, never mark consumed | **missing** | — | E.10, E.11 |
| R-40 | Confirmed attendance: consume, else the authorized PAYG / extra charge | **missing** | `attendance-submitted` is register-level with additive marks and no per-mark event id (`services/academy/attendance/events.ts`) | E.13, E.14, E.16 |
| R-41 | Cancellation in policy: release; refund if the payment rules permit | **partial** | Refund flow exists (`c/refunds.ts`). **Missing:** the release | E.15 |
| R-42 | Late cancel / no-show: the disclosed policy, never a silent double charge | **missing** | — | E.5, E.15 |
| R-43 | Payment webhook: verify signature, idempotency, update payment **and entitlement** exactly once | **partial** | Payment part exists: `verifyStripeSignature`, `stripe_events` + `writeOp` key `stripe:<evt>` (`c/webhook.ts`). **Missing:** the entitlement update | E.9 |
| R-44 | Offline attendance sync: dedupe, reconcile exceptions after reconnect | **partial** | Durable idempotency per write (`services/academy/attendance/entities.ts` `IdempotencyRow`). **Missing:** conflict detection and the queue | E.13, E.31 |

### §10 Finance, ledger and data

| Id | Requirement | State | Evidence / what is missing | Task |
| --- | --- | --- | --- | --- |
| R-45 | Integer minor units + explicit currency on every money record | **exists** | `minor()` columns + `currency` everywhere (`c/entities.ts`); `assertMinor` (`d/amounts.ts`) | — |
| R-46 | Separate entities: academy, player, guardian, plan, subscription, package, credit lot, entitlement ledger, session, booking, attendance, invoice, invoice line, payment, refund, adjustment | **partial** | Exist: tenant, athlete, guardian (people), `membership_plans`, `memberships`, `products`, `events`, `marks`, `invoices` (+ `lines`), `payment_intents` + ledger, `refunds`, wallet adjustments. **Missing:** credit lot (units), entitlement ledger, session booking | E.6, E.11 |
| R-47 | Immutable ledger events or compensating reversals | **exists** | Append-only triggers on `ledger_transactions` / `ledger_entries` / `credit_allocations`, a deferred balance trigger, voids as reversing postings (`c/migrations/1_commerce.up.sql`, `c/ledger.ts`). The unit ledger copies this (E.6) | — |
| R-48 | Unique / idempotency keys for webhooks, booking charges, attendance events | **partial** | Webhooks (`stripe_events`), every financial op (`financial_idempotency`), posting keys, attendance writes. **Missing:** booking-charge keys, attendance event ids | E.10, E.13 |
| R-49 | Atomic transactions / concurrency control for the final seat and final credit | **partial** | Advisory-lock pattern (day passes, private bookings, facilities, `writeOp`). **Missing:** session seats and units | E.10, E.11, E.12 |
| R-50 | Distinguish cash, receivables, deferred / prepaid, earned revenue | **partial** | `cash`, `cash_desk`, `bank`, `receivable:*`, `revenue`, `breakage` (`d/ledger.ts`). **Missing:** `deferred_revenue` | E.17 |
| R-51 | Exports / reconciliation by provider, period, academy, session | **partial** | Ledger transactions by window (internal), Connect balance + payouts. **Missing:** CSV exports, by session | E.30, E.41 |
| R-52 | Tenant isolation, access control, encryption, retention, audit logs | **exists** | RLS ENABLE + FORCE on every table + `isolation.test.ts`, `writeOp` audit via outbox, retention rules per service | — |

### §11 Exceptions and policy matrix

| Id | Scenario | State | Evidence / what is missing | Task |
| --- | --- | --- | --- | --- |
| R-53 | Mid-month enrollment: full or prorated charge **and entitlement** | **partial** | Money: `prorateFirstPeriod`. **Missing:** units | E.9 |
| R-54 | Academy cancels a session: release; make-up by policy; PAYG money always back (no refund option) | **partial** | `session-changed` cancelled exists; `make_up` money-credit source exists (`c/wallet.ts`). **Missing:** release, make-up units | E.15, E.36 |
| R-55 | Player absence: no automatic refund unless policy gives make-up / credit | **partial** | No automatic refunds today; make-up credit is manual (money). **Missing:** the policy rule | E.15, E.36 |
| R-56 | Extra attendance: require authorization, flag or block | **missing** | — | E.16 |
| R-57 | Family: separate child wallets; optional family invoice / discount | **partial** | Sibling rule (`siblingDiscountBps`), payer-level money wallet. **Missing:** per-child units, a family invoice | E.23, E.34 |
| R-58 | Freeze / injury pause: pause or extend entitlements | **partial** | `FreezePolicy`, `freezeMembership`, `extendForFreeze` (money / period); medical clearances exist (`services/care/medical`). **Missing:** units | E.37 |
| R-59 | Failed payment: retry, notify, grace / suspension | **exists** | Dunning schedule + autopay retries + final notice + suspension, each once (`c/internal.ts`, `dunning_steps`, `d/pricing.ts`) | E.40 ties units in |
| R-60 | Free trial: a complimentary session without consuming paid entitlement | **partial** | Trial sessions pipeline in people (`syncTrialSession`). **Missing:** a `trial` grant | E.9 |
| R-61 | Credits expire, with parent notification | **partial** | Money credit expiry → breakage, audited, no notification (`c/wallet.ts` `expireCredit`). **Missing:** units + notification | E.18, E.29 |
| R-62 | Coach offline check-in: sync once, conflicts to admin review | **partial** | Durable idempotency in attendance. **Missing:** the conflict queue | E.31 |

### §12 Notifications and reporting

| Id | Requirement | State | Evidence / what is missing | Task |
| --- | --- | --- | --- | --- |
| R-63 | Notifications: receipt, booking confirmation, cancellation, low balance, expiry, renewal, failed payment, extra approval, charge receipt, refund confirmation | **partial** | Exist: invoice / receipt events, payment failed, `refund_decided`, `wallet_credit_added` (`d/notifications.ts`). **Missing:** booking, low balance, expiry, renewal allowance, extra approval, extra charge | E.29 |
| R-64 | Reports: subscriptions, packs, utilisation, PAYG revenue, extras, collections / refunds, unpaid, deferred liability | **partial** | Invoices, refunds, dunning, ledger summary (`adminLedgerSummary`). **Missing:** units, extras, deferred, utilisation | E.30, E.41 |

### §13 Non-functional

| Id | Requirement | State | Evidence / what is missing | Task |
| --- | --- | --- | --- | --- |
| R-65 | Multi-tenant scale; consistent on iOS, Android, admin web | **exists** | One Encore app, RLS, the shared generated client `@academorix/api` | — |
| R-66 | Role-based permissions + audit for sensitive actions | **exists** | iam permissions, `commerceCan`, outbox audit | E.20 extends |
| R-67 | Booking, payment, attendance retry-safe and observable | **exists** | `writeOp` + `financial_idempotency`, attendance durable keys, outbox relay, Encore tracing | E.10 / E.13 keep it |
| R-68 | Accessible status messages, clear errors | **exists** | House rules (`AGENTS.md` rules 4 and 6; 051 checklist) | — |
| R-69 | Protect parent / child data; tokenised cards | **exists** | SetupIntent + `pm_…` only (`c/stripe-customers.ts`, `payment_methods`); PII tables per service | — |

## Acceptance criteria

| AC | Criterion (SOW §14, abridged) | State | Evidence / what is missing | Proved by |
| --- | --- | --- | --- | --- |
| AC-01 | 8 included, 8 attended: no extra charge, remaining 0 | **missing** | no allowance | E.14, E.32 |
| AC-02 | Ninth attendance is an extra; no charge without recorded parent authorization | **missing** | no extras | E.16 |
| AC-03 | Authorized 9th and 10th: at most one extra charge each | **missing** | — (the posting-key pattern exists) | E.16 |
| AC-04 | 1-credit booking from a 10-credit wallet: reserves 1, available 9 | **missing** | no units | E.10 |
| AC-05 | Timely cancel releases; no duplicate restoration on retries | **missing** | `writeOp` idempotency exists to build on | E.15 |
| AC-06 | Two simultaneous bookings can't spend the final credit or book the last seat twice | **missing** | lock patterns exist; no seats / units | E.12 |
| AC-07 | Late cancel applies only the published penalty policy | **missing** | no policy versions | E.15 |
| AC-08 | One webhook delivered many times grants the package once | **partial** | Webhook dedupe exists (`stripe_events`, `stripe:<evt>`); there is no grant | E.9 |
| AC-09 | An offline attendance event synced twice consumes once | **partial** | Attendance write dedupe exists (`idempotency_keys`); there is no consumption / event id | E.13, E.14 |
| AC-10 | Subscription + credits: sees the funding source before confirmation | **missing** | — | E.10, E.24 |
| AC-11 | Admin adjustments and waivers in immutable audit and financial history | **partial** | Money adjustments are audited + ledgered (`adjustWallet`); there are no unit adjustments / waivers | E.19, E.28 |
| AC-12 | A failed payment creates no paid invoice and no unrestricted entitlement | **partial** | The invoice stays unpaid on `payment_intent.payment_failed` (`c/webhook.ts`); the entitlement side is missing | E.9 |
| AC-13 | Expired credits can't fund new bookings without a policy exception | **partial** | Expired money credit is not spendable (`grantsRemaining`); units are missing | E.10, E.18 |
| AC-14 | Corrected attendance reverses consumption and charge through traceable entries | **missing** | no corrections | E.13, E.14 |
| AC-15 | Guardian sees accurate per-child balances, invoices, refunds | **partial** | `familyInvoices` (payer or guardian), refunds, money wallet per payer; per-child balances are missing | E.23 |
