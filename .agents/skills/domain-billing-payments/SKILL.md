---
name: domain-billing-payments
description: Money rules for platform/payments, platform/billing and academorix/revenue — the three are distinct; double-entry ledger in integer minor units; idempotent refunds; provider webhooks untrusted until verified; historical financial records never mutated. Use for any invoice, charge, wallet, refund, payout, subscription or reconciliation work.
---
# Billing ≠ payments ≠ revenue

| Owner | Owns |
|---|---|
| `platform/billing` | Figentra ↔ tenant: plans, subscriptions, entitlements, tenant invoices, dunning ladder |
| `platform/payments` | the rail + the book: Stripe Connect accounts (multi-platform-account), charges, refunds, disputes, payouts, the **double-entry ledger**, the PaymentProvider port |
| `academorix/revenue` | academy ↔ parent: invoices, memberships, pricing, fee sources; calls `payments` to move money |

Do not collapse them into a FinanceService. Canon: `apps/docs/src/platform/design/payments-and-wallets.md` (postings, trial balance, withdrawable formula).

## Rules
- **Integer minor units** everywhere; currency per region; never a float, never a `decimal` column for money.
- **Ledger is append-only:** a transaction = balanced group (Σ debits = Σ credits, enforced at post time and nightly) with one idempotency key and one provider object; a mistake is a reversal transaction. No `updated_at`, no updates, no deletes. Balance = Σ entries (materialised, rebuildable) — never `UPDATE wallets SET balance`.
- Wallet kinds: `person` (liability to the payer), `academy` (earned), `platform_fee`, `clearing` (held by the provider), `cash` (desk), `settled` (paid out). Trial balance per tenant per currency: `clearing + platform_fee + cash + settled = Σ person + academy`.
- **Idempotent** payment/refund/payout operations keyed by `Idempotency-Key` + provider event id; a replay returns the first result.
- **Webhooks are untrusted** until signature + timestamp verified (`api.raw`, `verifyWebhook` on the port); recorded in `integrations` inbound events; handled by an idempotent subscriber; replayable.
- Financial operations above a threshold require an approval record before execution; `Security`/`Financial` risk actions are audited with actor + tenant + amounts.
- Own-PSP tenants: no application fee at the rail — the cut is invoiced by `billing`; withdrawals not offered (`failed_precondition: not_applicable`).
