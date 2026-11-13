# commerce — agent notes

- Never add a balance / amount-paid / refunded column: derive it from `ledger_entries`
  (`ledger.test.ts` fails if a column name says `balance`).
- Every write goes through `writeOp` (op.ts). Money moves only via `post()` (ledger.ts) with a
  unique posting key; stage audit + events with `tx.audit` / `tx.emit` (outbox), never publish
  directly from a handler.
- Refund / expense / payroll approvals are four-eyes; the domain's `*Blocker` functions decide.
- A paused academy (read-only, unpaid past the threshold, suspended: `billing-pause.ts`
  `mayIssueNewInvoices`) issues no NEW invoice. Registers stay open then (child safety), so the
  attendance consumers (`entitlements/consumption.ts`) still consume units exactly as usual, but an
  extra that would be invoiced at once waits in `pending_review` (Finance > Exceptions) and a
  pay-as-you-go session stays `consumed` / `forfeited` with no `payg:<booking>` order. Nothing
  catches those PAYG sessions up yet (follow-up: a sweep over such fundings once billing resumes).
  Money going BACK is not paused (owner decision 2026-11-14): an excused mark or a correction may
  still void an unpaid pay-as-you-go invoice, credit a paid one and grant a make-up — they favour
  the family and record what happened. Only new charges wait.
- Academorix Pay is DIRECT charges (ADR 0006): every Stripe object of a family payment is created
  ON the academy's connected account (`Stripe-Account`), taken from its `connect_accounts` row —
  never from request input. A Connect event (`event.account`) only touches the academy owning that
  account, and only intents we created on it; never trust its metadata `tenant_id`.
- Stripe payloads are untrusted until `verifyStripeSignature` passes. Never log a webhook body,
  a client secret or a card reference beyond `pm_…` / last4.
- The ZATCA certificate / CSID and every provider key are application secrets (`secret()`), set
  by a human. Tests need none. Declared: `StripeSecretKey`, `StripeWebhookSecret`,
  `StripeConnectWebhookSecret` (the Connect endpoint's signing secret), `StripeTestSecretKey` /
  `StripeTestWebhookSecret` / `StripeTestConnectWebhookSecret` (sandbox academies only, Stripe
  test mode in every environment: use `paymentProviderFor(tenantId)`, never `paymentProvider()`,
  for anything done on behalf of an academy), `ZatcaCredentialKey`
  (keyring `<kid>:<base64 32 bytes>[,…]` sealing each entity's ZATCA EGS private key + CSID
  secret; local / test use the development keyring).
- ZATCA Phase 2 lives in `zatca/`: never log or return the OTP, the private key, the CSID
  secret or a signed XML body; views carry stage / environment / expiry only. Local / test talk
  to the offline fake (`zatca/fake-fatoora.ts`); other non-prod environments to ZATCA's sandbox.
- The invoice PDF (`pdf/`, `GET /commerce/invoices/:id/pdf`) is built in memory per request and
  never stored. Fonts and wordmarks are generated from the brand kit into `pdf/font-data.ts` /
  `pdf/logo-data.ts` (OFL in `pdf/OFL.md`); do not hand-edit them. Notifications attaches it to
  the `invoice_issued` e-mail through the internal `invoicePdfAttachment` (best-effort, in the
  reader's language). A KSA issuer's invoice carries its ZATCA QR (`invoices.zatca.qr`, the
  base64 TLV — the cleared one once ZATCA returns it) as a vector block beside the totals.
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
| Invoice payment-link tokens (row 2.59)           | `invoice_pay_links` (global, ids only)        | secret-ish                 | SHA-256 + last 4 only; the URL is returned once at creation and never stored, logged or audited here (a `payment_due` reminder's link, minted by the internal `reminderPayLink`, goes whole into the e-mail and as the target of a notifications short link for SMS / WhatsApp); dead once revoked / expired / the invoice is paid or void; the public view shows amount + academy only |
| Stripe Customer ref per payer × Stripe account (`cus_…`) | `stripe_customers`                     | internal                   | ids only; created by `createCardSetup` on the academy's account |
| Connect OAuth state (one-time nonce, expires 15 min, deleted on use) | `connect_oauth_states` | internal | random nonce + tenant id; the academy's return URL sits in the global `connect_oauth_returns` (nonce → URL only; Stripe redirects to one fixed `<console>/stripe/connect/return`, the Worker forwards to public `GET /commerce/connect/oauth-return`, which 302s there); "I already have a Stripe account" (`StripeConnectClientId`); only the returned `acct_…` is kept, never OAuth tokens |
| Connect account ref + flags (`acct_…`)           | `connect_accounts`                            | internal                   | ids, capability flags, requirement keys — no bank / KYC data |
| Connected account + application fee of a direct charge | `payment_intents.account_ref`, `application_fee_minor`, `payment_methods.account_ref` | internal | `acct_…` id and an amount; returned to the payer's device as `stripeAccountId` (the SDK needs it); payouts are ledger rows (`po_…` in the memo) |
| Invoice PDF (payer + athlete names, issuer VAT / CR) | none (rendered per request) | pii | built in memory for the payer, a guardian of the athlete or finance staff; never stored or logged |
| Dispute evidence text (staff-written answer to the bank) | `disputes.evidence[].text`             | internal / may contain PII | sent to Stripe on submit (on the charge's account); never returned to a client or audited |
| Dispute evidence files (receipts, emails, registers) | platform/files `dispute_evidence`; Stripe Files on submit | internal / may contain PII | PDF / JPEG / PNG, ≤ 4.5 MB together, one per Stripe field; bytes read via `fileContent` and uploaded to the charge's account only on submit; `disputes.manage` staff may download |
| Invoice payer note, void reason                  | `invoices.notes`, `invoices.void_reason`      | internal / may contain PII | staff-entered free text                                      |
| Booking funding session facts (kind, programme path, coach / venue ids, start), locked PAYG price + promotion | `booking_fundings` | internal | ids and amounts only (spec 058 E.35 / E.41); reports aggregate them for `entitlements.view`; the per-session CSV carries no names |
| Session-units exceptions (spec 058 E.28 / E.31) | `entitlement_exceptions` | internal | ids, attendance status codes, occurrence counts; the staff resolution reason is audit-mirrored and never reaches the family; the notices (`entitlement-notice`) carry ids, counts and amounts only — never a child's name |
| Extra sessions + parent authorizations (spec 058 E.16) | `extra_sessions`, `extra_authorizations` | internal | ids, amounts, status / flag codes and the consent text version; the staff decision reason is audit-mirrored and never reaches the family; an authorization is only ever recorded before the attendance |
| Deferred revenue lots + postings (spec 058 E.17) | `deferred_revenue_lots`, `deferred_revenue_postings` | internal | ids and integer minor units; append-only |
| Family invoice links (invoice ↔ membership ↔ athlete) | `invoice_memberships` | internal | ids only (spec 058 E.34) |
| Session-lot expiry extensions (freeze / injury pause) | `entitlement_extensions` | internal | reason is a code (`freeze` / `injury`), never a diagnosis; the staff reason text lives in the audit record (spec 058 E.37) |
| ZATCA EGS private key + CSID secret              | `zatca_credentials`                           | secret (sealed AES-256-GCM) | `ZatcaCredentialKey`; never leaves the service unsealed      |
| Signed / cleared invoice XML (seller + payer-free lines) | `zatca_submissions`                    | internal                   | the tax document ZATCA receives; no payer name on B2C        |
| Attendance read model (athlete id × session × month, attended yes/no) | `attendance_marks` | internal | from `attendance.attendance-submitted`; statuses only, no names or notes; feeds plan recommendations (spec 058 E.44, off by default) whose reasons are numbers only |
| Reconciliation runs (`acct_…`, amounts, unmatched `pi_` / `re_` / `po_` refs) | `reconciliation_runs` | internal | ids and amounts only; finance staff see the latest drift on the merchant wallet |
| Account data export part (spec 057 V.30) | `account-export.ts` (`POST /internal/commerce/account-export`) | pii | identity job only; invoices, payments, payment attempts and refunds where the member is the payer; integer minor units; no card brand / last 4, no provider or client secret; nothing stored |
