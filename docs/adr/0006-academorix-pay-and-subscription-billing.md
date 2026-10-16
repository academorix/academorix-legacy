# 0006 — Academorix Pay (Connect direct charges) and Academorix subscription billing on Stripe

- Status: Accepted; amended 2026-10-15 (direct charges, 1.5 % fee — owner decision "go A")
- Date: 2026-10-11 (amended 2026-10-15)
- Deciders: the owner (D6, spec 056 decisions), Claude (implementation)
- Tracker: TASKLIST L.39, X.55, S.10, S.14, S.79; REMAINING-TASKS 2.2, 2.28 (2.3 done)

## Context

Academies take card payments from families, and Academorix bills academies for their plan. Both run on
Stripe, which the platform already uses (`services/money/commerce/stripe.ts`, REST, no SDK). Decision D6 fixed
the shape of the first: Stripe Connect Express accounts, destination charges with
`application_fee_amount`, merchant wallet = a ledger-derived balance (never a mutable column), payouts
via Stripe (amended 2026-10-15: direct charges on full-Dashboard accounts, below). The second was either Stripe Billing or a documented manual process (BL 2.3). No new vendor
and no new dependency is introduced.

## Decision

1. **Academorix Pay — direct charges** (amended 2026-10-15; was destination charges). Once an
   academy's connected account has `charges_enabled`, every card payment (family checkout, dunning
   retries) is a [direct charge](https://docs.stripe.com/connect/direct-charges) created ON that
   account with the `Stripe-Account` header, carrying Academorix's fee
   `application_fee_amount` = the academy's **plan rate** of the amount, rounded half up
   (**tiered by plan**, `payFeeBps` on each plan in `ACADEMY_PLANS`, `@academorix/domain`: Starter
   150 bps = 1.5 %, Pro 100 = 1 %, Business 75 = 0.75 %, Enterprise 75 until a contract says
   otherwise; a trial pays Pro's rate; a read-only academy, an unknown plan or no plan record pays
   Starter's). Commerce reads the plan from tenancy (`tenancy.planLimits`, the call settings /
   people / iam already make) when it creates the charge; the published pricing and legal pages
   read the same numbers. No `transfer_data`. The academy is the seller (merchant of record): its
   name is on the family's statement, it handles VAT / ZATCA, refunds and disputes, and Stripe takes
   its processing fee from the academy's balance. Before the account is active, card payments use the
   platform account **outside production only**; production refuses them (and the Member Config
   does not offer `card`).
   - *Why.* With destination charges Stripe debits its processing fee (~2.9 % + AED 1) from the
     **platform**, so a 1 % application fee lost about 2 % on every payment, and Academorix was the
     merchant of record. Stripe was not live (Connect not approved, no production connected
     accounts), so there was no data to migrate.
   - *Customers and saved cards* live on the account they are charged on: `stripe_customers` is keyed
     payer × account (`''` = platform), `payment_methods.account_ref` records where a `pm_…` lives, and
     a card is only charged on that account (migration `9_pay_direct_charges`). The device's
     PaymentSheet is initialised with the intent's `stripeAccountId` (`initStripe`) — the account comes
     from the academy's stored `connect_accounts` row, never from request input. No ephemeral key or
     CustomerSession is used: the sheet confirms a client secret; saving a card is a SetupIntent.
2. **Connected-account settings** (owner-confirmed platform settings, 2026-10-15). Accounts are
   created with [`controller`](https://docs.stripe.com/api/accounts/create#create_account-controller)
   properties instead of the deprecated `type`:

   | Setting | Value | Effect |
   | --- | --- | --- |
   | Funds flow | direct charges | the charge, refund and dispute live on the academy's account |
   | `controller.fees.payer` | `account` | Stripe bills the academy for processing (and dispute) fees; no Connect per-account or payout fees for Academorix ([fee behaviour](https://docs.stripe.com/connect/direct-charges-fee-payer-behavior)) |
   | `controller.losses.payments` | `stripe` | Stripe, not Academorix, is liable for negative balances the academy can't repay |
   | `controller.requirement_collection` | `stripe` | Stripe's hosted onboarding (Account Links) collects and updates KYC |
   | `controller.stripe_dashboard.type` | `full` | the academy uses the full Stripe Dashboard (payouts, disputes, statements); the console links to `https://dashboard.stripe.com` — [login links](https://docs.stripe.com/api/accounts/login_link/create) exist only for Express-Dashboard accounts |

   Stripe recommends direct charges for full-Dashboard accounts. Because the academy can create
   objects on its own account, a Connect event (`event.account`) is attributed to the academy that
   owns the account (never to its metadata), and settles only a PaymentIntent we created on that same
   account.
3. **Fees in the ledger.** When the payment succeeds (`payment_intent.succeeded` on the connected
   account): `platform_fee` (Dr `platform_fees`, Cr `cash`) for the application fee we set on the
   intent — the same amount Stripe's `ApplicationFee` records — and `processing_fee`
   (Dr `processing_fees`, Cr `cash`) for Stripe's fee read from the charge's balance transaction
   (`fee_details` other than `application_fee`, i.e. Stripe fee + tax on it); a fee settled in another
   currency is left to Stripe's reports. `application_fee.created` is not needed: the fee is ours to
   set and is recorded idempotently on the intent's key.
4. **Refunds.** Made on the connected account with
   [`refund_application_fee=true`](https://docs.stripe.com/connect/direct-charges#issue-refunds): a full
   refund gives back all of Academorix's fee, a partial one a proportional part; the ledger books a
   negative `platform_fee` (`refundedApplicationFee`, rounded down per partial), re-booked if Stripe
   reports the refund failed. Stripe keeps its own processing fee. A refund the academy makes in its
   own Stripe Dashboard is recorded from the Connect webhook as before, and Academorix keeps its fee
   (no reversal is booked).
5. **Disputes** belong to the academy: Stripe debits the disputed amount and dispute fee from the
   academy's balance (`fees.payer = account`). `charge.dispute.*` arrive on the Connect endpoint and
   open / update / close the dispute on the academy's invoice. *Amended by
   [0012](0012-disputes-answered-through-stripe-and-wallet-pay.md):* evidence (files and written
   statements) is collected in the console and submitted to Stripe on the dispute's account; the
   withdrawn / reinstated funds are mirrored in the ledger.
6. **Merchant wallet.** The ledger's `cash` account is the academy's Stripe balance:
   `GET /commerce/admin/connect/balance` sums per currency gross (`collectedMinor`), Stripe's fee
   (`stripeFeesMinor`), Academorix's fee (`feesMinor`), refunds, payouts (`payout` Dr `bank`, Cr `cash`
   on the signed `payout.paid`; `payout_reversed` on `payout.failed`) and the net balance.
8. **Subscription billing.** Stripe Billing on the platform account (`services/platform/tenancy/billing*.ts`):
   one Customer per academy; prices found by `lookup_key` and created from `ACADEMY_PLANS` on first use
   (a price-list change creates new prices, never edits live ones); monthly or yearly (ten months for
   twelve). The first subscription goes through hosted Checkout and carries the rest of the 15-day trial
   over as Stripe's `trial_end` (when ≥ 48 h remain); later changes update the item in place — upgrades
   `always_invoice`, downgrades `create_prorations`. Card changes, receipts and cancellation are
   Stripe's hosted customer portal. `POST /tenancy/plan/choose` is refused where Stripe is configured
   (a plan is paid for); it stays the record-only path where an environment has no key.
9. **Dunning → tenant status** (`planStatusForSubscription`): active / trialing → `active`; past_due
   keeps the academy working while Stripe retries (console banner, `billingStatus`); unpaid, canceled,
   incomplete_expired, paused → `read_only` until paid again. The signed `POST /webhooks/stripe/billing`
   applies `customer.subscription.*` (ignoring events older than the last applied one) and
   `invoice.paid` / `invoice.payment_failed`; the tenant comes from our own metadata and must own the
   event's customer.
7. **Secrets** (names only, set by a human): `StripeSecretKey` (shared), `StripeWebhookSecret`,
   `StripeConnectWebhookSecret` (its endpoint now listens to the academy's payment, setup, refund and
   dispute events too — `REMAINING-TASKS.md` 18.3), `StripeBillingWebhookSecret`. A live key is refused outside
   production; tests use the fake providers and per-run generated signing secrets.

## Consequences

- No balance column anywhere; the wallet is reproducible from the ledger and reconciles with Stripe's
  balance minus pending payouts.
- Stripe's retry schedule, dunning e-mails and portal features are configured in the Stripe Dashboard
  (owner steps), not in code.
- Changing the fee rate is a one-line domain change; per-plan rates would add a lookup there. The
  marketing and legal pages still quote per-plan fees (1.5 / 1 / 0.75 %); the code charges 1.5 % for
  every plan until the owner aligns them.
- Academorix no longer pays Stripe's processing, dispute or payout fees on family payments and no
  longer carries their losses; it earns the application fee only.

## Open owner checks

- Stripe's UAE card processing rates (for the academy-facing copy).
- Saudi Arabia and Bahrain: connected-account support with these `controller` settings.
- mada (KSA) and Benefit (Bahrain) as payment methods through Stripe on the academy's account.

## Revival trigger

Revisit when Stripe Connect (with these `controller` settings) is not available in a launch country
(Bahrain / Saudi check before Wave 1),
when per-plan or negotiated fee rates are needed, or when Enterprise contracts need invoiced (non-card)
billing inside Stripe.
