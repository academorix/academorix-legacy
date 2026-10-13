# 0006 — Academorix Pay (Connect destination charges) and Academorix subscription billing on Stripe

- Status: Accepted (fee rate pending the owner's confirmation)
- Date: 2026-10-11
- Deciders: the owner (D6, spec 056 decisions), Claude (implementation)
- Tracker: TASKLIST L.39, X.55, S.10, S.14, S.79; BACKLOG 2.2, 2.3

## Context

Academies take card payments from families, and Academorix bills academies for their plan. Both run on
Stripe, which the platform already uses (`services/money/commerce/stripe.ts`, REST, no SDK). Decision D6 fixed
the shape of the first: Stripe Connect Express accounts, destination charges with
`application_fee_amount`, merchant wallet = a ledger-derived balance (never a mutable column), payouts
via Stripe. The second was either Stripe Billing or a documented manual process (BL 2.3). No new vendor
and no new dependency is introduced.

## Decision

1. **Academorix Pay.** Once an academy's connected account has `charges_enabled`, every card payment
   (family checkout, dunning retries) is a destination charge on it (`transfer_data[destination]`) with
   Academorix's fee `application_fee_amount = ACADEMORIX_PAY_FEE_BPS` of the amount (100 bps = 1 %,
   rounded half up; `@academorix/domain`). Before that, card payments stay on the platform account.
   Refunds of a destination charge use `reverse_transfer` so the academy's balance bears them.
2. **Merchant wallet.** The ledger's `cash` account is the academy's Stripe balance. New entries:
   `platform_fee` (Dr `platform_fees`, Cr `cash`) when a destination payment succeeds, `payout`
   (Dr `bank`, Cr `cash`) on the signed Connect `payout.paid`, `payout_reversed` on `payout.failed`.
   `GET /commerce/admin/connect/balance` sums them per currency.
3. **Subscription billing.** Stripe Billing on the platform account (`services/platform/tenancy/billing*.ts`):
   one Customer per academy; prices found by `lookup_key` and created from `ACADEMY_PLANS` on first use
   (a price-list change creates new prices, never edits live ones); monthly or yearly (ten months for
   twelve). The first subscription goes through hosted Checkout and carries the rest of the 15-day trial
   over as Stripe's `trial_end` (when ≥ 48 h remain); later changes update the item in place — upgrades
   `always_invoice`, downgrades `create_prorations`. Card changes, receipts and cancellation are
   Stripe's hosted customer portal. `POST /tenancy/plan/choose` is refused where Stripe is configured
   (a plan is paid for); it stays the record-only path where an environment has no key.
4. **Dunning → tenant status** (`planStatusForSubscription`): active / trialing → `active`; past_due
   keeps the academy working while Stripe retries (console banner, `billingStatus`); unpaid, canceled,
   incomplete_expired, paused → `read_only` until paid again. The signed `POST /webhooks/stripe/billing`
   applies `customer.subscription.*` (ignoring events older than the last applied one) and
   `invoice.paid` / `invoice.payment_failed`; the tenant comes from our own metadata and must own the
   event's customer.
5. **Secrets** (names only, set by a human): `StripeSecretKey` (shared), `StripeWebhookSecret`,
   `StripeConnectWebhookSecret`, new `StripeBillingWebhookSecret`. A live key is refused outside
   production; tests use the fake providers and per-run generated signing secrets.

## Consequences

- No balance column anywhere; the wallet is reproducible from the ledger and reconciles with Stripe's
  balance minus pending payouts.
- Stripe's retry schedule, dunning e-mails and portal features are configured in the Stripe Dashboard
  (owner steps), not in code.
- Changing the fee rate is a one-line domain change; per-plan rates would add a lookup there.

## Revival trigger

Revisit when Stripe Connect is not available in a launch country (Bahrain / Saudi check before Wave 1),
when per-plan or negotiated fee rates are needed, or when Enterprise contracts need invoiced (non-card)
billing inside Stripe.
