# Stripe test-mode transaction set (Legal v2.2 T13)

ACA-2560 (Legal v2.2 T13: Stripe merchant of record, payout, refund and chargeback, fee behaviour, recurring
consent, plan changes). This runbook records, in Stripe **test mode**, the transactions the v2.2 Terms and
ADR 0006 describe, so the legal pack can show how money actually moves. It is run by a person who holds the
Stripe test key (finance or the owner), files the record with the Dashboard screenshots, and is repeated
after any change to the payment code or to the Stripe account settings.

Nothing here touches live mode: the script refuses a live key before it sends anything, and stops at the
first answer that says `livemode: true`. No real or fake personal data is used: Stripe's test card tokens
only, and the metadata carries the run id only.

## What each scenario shows

| Scenario | What it shows | Terms v2.2 | Code |
| --- | --- | --- | --- |
| S1 Direct charge | The charge lives on the academy's connected account, carries Academorix's fee at the plan rate (`application_fee_amount`), no `transfer_data`; Stripe's processing fee is the academy's. The account has the ADR 0006 settings. | s.5 (academy is the merchant; gateway fees follow provider terms) | ADR 0006 decisions 1 to 3; `createPaymentIntent` in `services/pay/commerce/src/modules/commerce/services/stripe.service.ts` |
| S2 Full refund | Refunded on the connected account with `refund_application_fee=true`: Academorix's fee comes back in full, Stripe's processing fee does not. | s.5 (refunds; transaction fee; gateway fees) | ADR 0006 decision 4; `refund` in `stripe.ts` |
| S3 Partial refund | A proportional part of Academorix's fee comes back; the ledger books it rounded down. | s.5 | `refundedApplicationFee` in `@academorix/domain` |
| S4 Chargeback | A dispute on the academy's account: the disputed amount and the dispute fee are debited from the academy's balance. | s.5 (chargebacks allocated under the payment arrangement) | ADR 0006 decision 5 |
| S5 Payout | A payout from the academy's Stripe balance to its bank. | s.5 (payouts through the payment partner) | ADR 0006 decision 6 |
| S6 Recurring authorisation | A card saved for off-session use (`usage=off_session`) is charged with nobody present, the autopay and dunning shape; a card that needs the payer's authentication is refused off-session, not charged. | s.4 (recurring billing only where expressly disclosed and accepted) | `createSetupIntent`, `offSession` in `stripe.ts`; autopay consent `PUT /commerce/payment-methods/:id/autopay` |
| S7 Plan change | Academorix's own subscription on the platform account: an upgrade is invoiced at once with prorated lines (`always_invoice`); a downgrade is not invoiced now and its credit waits for the next invoice (`create_prorations`). | s.4 (upgrades now with a disclosed prorated adjustment; downgrades at the next cycle) | ADR 0006 decision 8; `services/platform/tenancy/src/modules/billing/services/billing-provider.service.ts` |

## Before the run (once)

1. A **test-mode connected account** made the way the product makes one: a sandbox academy (row 20.28, which
   always runs on Stripe test mode) connects Stripe from the console's payment settings and completes Stripe's
   hosted onboarding with Stripe's test data. Note its `acct_` id. It must show charges enabled.
2. For S5 in the same run, set that test account's payout schedule to **manual** in the Dashboard (test mode).
   With an automatic schedule the script records the newest payout instead, and reports S5 as skipped until
   one exists.
3. The test key comes from Infisical into your own shell for this one command (never into a file, a ticket or
   a chat). The set needs a key that can act on connected accounts and on Billing objects (the platform
   test secret key, `StripeTestSecretKey`).

## Run

```bash
cd <your clone of the repo>
# Put the test key into STRIPE_TEST_SECRET_KEY in this shell only (from Infisical), then:
pnpm academorix deploy stripe-test-set --account acct_XXXXXXXX --out apps/academorix/docs/src/internal/policies/legal/evidence/t13
# One or more scenarios again:
pnpm academorix deploy stripe-test-set --account acct_XXXXXXXX --out apps/academorix/docs/src/internal/policies/legal/evidence/t13 --only S5
# Another plan's fee (default pro, 100 bps), currency (default aed) or amount (default 10000 minor units):
pnpm academorix deploy stripe-test-set --account acct_XXXXXXXX --out apps/academorix/docs/src/internal/policies/legal/evidence/t13 --plan starter
```

The command prints one line per scenario and writes `t13-stripe-test-set-<run id>.md` and `.json` into
`--out`. Exit code 0 means every scenario run passed (a skipped one is not a pass: run it again), 1 means a
check failed, 2 means the command refused to start (no test key, a live key, a bad flag).

S7 creates two test prices (lookup keys `t13_test_starter_monthly_<currency>` and
`t13_test_pro_monthly_<currency>`) once and reuses them; its test subscription is cancelled at the end of the
run. Test objects left on the account (customers, payments, refunds, the dispute) are test data only.

## Pass criteria

- Every check in S1 to S7 ticked in the record, S5 included (not skipped).
- One screenshot per line of the record's "Screenshots to file" lists, taken in the Dashboard **in test
  mode** (the orange "Test mode" or sandbox banner visible), named `<run id>-<scenario>-<n>.png`.
- For S6, also the in-app half: the sandbox academy's payment-method screen with autopay switched on (the
  consent text the payer saw) and the audit entry `setAutopay` for it.

## Filing

- The record (`.md` and `.json`) and the screenshots go in `apps/academorix/docs/src/internal/policies/legal/evidence/t13/`, committed with
  `Refs: ACA-2560`.
- Add a line to the issue with the run id, the overall result and the commit.
- A failed check is a finding: open an issue that names the scenario and the check, and do not file the run
  as evidence.

## Known gap the set will show (owner and counsel, L09)

The Terms v2.2 s.5 say "Figentra's disclosed transaction fee is generally not refundable after a processed
payment". The code (ADR 0006 decision 4) gives Academorix's fee back on a refund made in the app
(`refund_application_fee=true`, in full on a full refund, a proportional part on a partial one); a refund the
academy makes in its own Stripe Dashboard keeps the fee. S2 and S3 record what the code does today. Which one
is right (keep the fee on in-app refunds, or say in the Terms that it comes back) is a decision for the owner
with counsel under L09 (ACA-2571); the code and this runbook change only after that decision.

## What the set does not cover

- Live mode. The first live payments are checked by hand after go-live (ADR 0006 open owner checks, ACA-796).
- Stripe's written confirmation that a UAE platform may take direct charges on full-Dashboard accounts
  (`apps/academorix/docs/src/internal/adr/0006-research-pay-go-live-checks.md`). The set shows the behaviour in test mode only.
- VAT and ZATCA on the academy's invoices (commerce tests), and store billing (T17).
- Stripe's own retry schedule and dunning e-mails, which are Dashboard settings (ADR 0006 consequences).
