# commerce — agent notes

- Never add a balance / amount-paid / refunded column: derive it from `ledger_entries`
  (`ledger.test.ts` fails if a column name says `balance`).
- Every write goes through `writeOp` (op.ts). Money moves only via `post()` (ledger.ts) with a
  unique posting key; stage audit + events with `tx.audit` / `tx.emit` (outbox), never publish
  directly from a handler.
- Refund / expense / payroll approvals are four-eyes; the domain's `*Blocker` functions decide.
- Stripe payloads are untrusted until `verifyStripeSignature` passes. Never log a webhook body,
  a client secret or a card reference beyond `pm_…` / last4.
- The ZATCA certificate / CSID and every provider key are application secrets (`secret()`), set
  by a human. Tests need none. Declared: `StripeSecretKey`, `StripeWebhookSecret`,
  `StripeConnectWebhookSecret` (the Connect endpoint's signing secret), `ZatcaCredentialKey`
  (keyring `<kid>:<base64 32 bytes>[,…]` sealing each entity's ZATCA EGS private key + CSID
  secret; local / test use the development keyring).
- ZATCA Phase 2 lives in `zatca/`: never log or return the OTP, the private key, the CSID
  secret or a signed XML body; views carry stage / environment / expiry only. Local / test talk
  to the offline fake (`zatca/fake-fatoora.ts`); other non-prod environments to ZATCA's sandbox.
- The invoice PDF (`pdf/`, `GET /commerce/invoices/:id/pdf`) is built in memory per request and
  never stored. Fonts and wordmarks are generated from the brand kit into `pdf/font-data.ts` /
  `pdf/logo-data.ts` (OFL in `pdf/OFL.md`); do not hand-edit them. Remaining: e-mail attachment
  (needs attachment support in notifications) and the ZATCA QR block.
- Names are never stored here: `names.ts` asks people / identity per request, outside writeOp.

## PII

| Data                                             | Table                                         | Class                      | Notes                                                        |
| ------------------------------------------------ | --------------------------------------------- | -------------------------- | ------------------------------------------------------------ |
| Saved cards: brand, last 4, expiry, `pm_…` ref   | `payment_methods`                             | pii (card metadata)        | never a PAN / CVC; the device's SetupIntent talks to Stripe  |
| Stripe client secret of an intent                | `payment_intents.client_secret`               | secret-ish                 | handed to the payer's device once; not logged                |
| Payer / athlete ids on invoices, orders, refunds | most tables                                   | internal                   | public ids at the API                                        |
| Case notes, return / refund notes                | `cases.notes`, `returns.note`, `refunds.note` | internal / may contain PII | internal case notes never reach the family                   |
| Business entity VAT / CR numbers (via tenancy)   | `invoices.zatca`                              | public on the invoice      | masked in settings views                                     |
| Stripe event ids                                 | `stripe_events`                               | none                       | ids + type only; no payload stored                           |
| Stripe Customer ref per payer (`cus_…`)          | `stripe_customers`                            | internal                   | ids only; created by `createCardSetup`                       |
| Connect account ref + flags (`acct_…`)           | `connect_accounts`                            | internal                   | ids, capability flags, requirement keys — no bank / KYC data |
| Destination account + application fee of a charge | `payment_intents.destination_ref`, `application_fee_minor` | internal          | `acct_…` id and an amount; payouts are ledger rows (`po_…` in the memo) |
| Invoice PDF (payer + athlete names, issuer VAT / CR) | none (rendered per request) | pii | built in memory for the payer, a guardian of the athlete or finance staff; never stored or logged |
| Invoice payer note, void reason                  | `invoices.notes`, `invoices.void_reason`      | internal / may contain PII | staff-entered free text                                      |
| ZATCA EGS private key + CSID secret              | `zatca_credentials`                           | secret (sealed AES-256-GCM) | `ZatcaCredentialKey`; never leaves the service unsealed      |
| Signed / cleared invoice XML (seller + payer-free lines) | `zatca_submissions`                    | internal                   | the tax document ZATCA receives; no payer name on B2C        |
