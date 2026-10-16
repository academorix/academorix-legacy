# commerce

The ONE double-entry ledger and everything that moves money for a family: invoices (VAT by the
scope's business entity), orders, payments (wallet credit first, then card via Stripe, or at the
desk), refunds, wallet credit, returns, disputes, resolution cases, discounts / promo codes /
sibling rule, instalment plans, membership billing and dunning, ZATCA invoice data. Rules are
`@academorix/domain` (`commerce/*`); this service maps them onto rows.

## Money invariants

- **Balances are derived, never stored.** Wallet balance, amount due / paid per invoice, what an
  order was paid by, refunded totals and the trial balance are `SUM`s over `ledger_entries`.
- **Every transaction balances** (Σ = 0, one currency, ≥ 2 entries): checked with the domain's
  `assertBalanced` and again by a deferred constraint trigger at COMMIT. The ledger tables are
  append-only by trigger; a mistake is reversed by a new posting (e.g. voiding an invoice).
- **One transaction per financial operation** (`op.ts` `writeOp`): the ledger posting, the record
  change, the durable idempotency row (`financial_idempotency`, keyed on tenant + op +
  Idempotency-Key; a key reused for another request is refused) and the staged audit event
  (transactional outbox) commit or roll back together. The outbox is published after commit and
  relayed by a cron. Ledger postings carry their own unique key too, so a replay never posts twice.
- Refunds never exceed what was paid less non-rejected refunds (checked at request and at approval);
  over the threshold (default AED 500) or requested by a family they wait for a second person
  (four eyes: never the staff requester). Processing issues a credit note reversing revenue + VAT at
  the invoice's effective rate.

## Endpoints

| Endpoint                                                                            | Method             | Path                                                     | Gate                                                                                                      |
| ----------------------------------------------------------------------------------- | ------------------ | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `wallet`                                                                            | GET                | `/commerce/wallet`                                       | payer (self)                                                                                              |
| `savedPaymentMethods` / `addPaymentMethod`                                          | GET / POST         | `/commerce/payment-methods`                              | self; brand, last4, expiry, `pm_…` ref only                                                               |
| `setDefaultPaymentMethod` / `setAutopay` / `removePaymentMethod`                    | PUT                | `/commerce/payment-methods/:id/{default,autopay,remove}` | self                                                                                                      |
| `myInvoices` / `invoice`                                                            | GET                | `/commerce/invoices[/:id]`                               | payer                                                                                                     |
| `myOrders` / `order`                                                                | GET                | `/commerce/orders[/:id]`                                 | payer                                                                                                     |
| `paymentQuote`                                                                      | GET                | `/commerce/payment-quote`                                | payer                                                                                                     |
| `payWithSplit`                                                                      | POST               | `/commerce/pay`                                          | payer; wallet FIFO by expiry, rest → Stripe PaymentIntent                                                 |
| `requestRefund`                                                                     | POST               | `/commerce/refunds/request`                              | payer; always pending approval                                                                            |
| `requestReturn`                                                                     | POST               | `/commerce/returns`                                      | payer; kit, inside its window                                                                             |
| `myCases` / `openCase` / `replyToCase`                                              | GET / POST         | `/commerce/cases[/:id/reply]`                            | payer                                                                                                     |
| `resolutionCase`                                                                      | GET                  | `/commerce/cases/:id`                                      | payer (internal notes stripped) or `cases.manage`; anyone else `not_found`                                  |
| `myMemberships` / `freezeMembership`                                                | GET / PUT          | `/commerce/memberships[/:id/freeze]`                     | payer; freeze policy                                                                                      |
| `membershipPlans`                                                                   | GET                | `/commerce/plans`                                        | any member                                                                                                |
| `adminProducts` / `upsertProduct`                                                   | GET / POST         | `/commerce/admin/products`                               | orders.manage / discounts.manage                                                                          |
| `sessionCredits` / `grantSessionCredits` / `voidSessionCredits`                     | GET / POST / PUT   | `/commerce/admin/session-credits[/:lotId/void]`          | orders.manage (read) / finance.manage (write)                                                             |
| `upsertPlan`                                                                        | POST               | `/commerce/admin/plans`                                  | discounts.manage                                                                                          |
| `quoteOrder` / `createOrderEndpoint`                                                | POST               | `/commerce/admin/orders[/quote]`                         | orders.manage at the scope                                                                                |
| `adminOrders` / `adminOrder`                                                        | GET                | `/commerce/admin/orders[/:id]`                           | orders.manage; withScope                                                                                  |
| `searchCommerce`                                                                    | GET                | `/commerce/search?q=`                                    | finance.manage (invoices) / orders.manage (orders), by number; empty without either; withScope           |
| `transitionOrders`                                                                  | POST               | `/commerce/admin/orders/transition`                      | orders.manage (bulk)                                                                                      |
| `recordDeskPayment` (internal: via frontdesk `takeTillPayment`, open till required)   | POST               | `/commerce/admin/orders/:id/desk-payment`                | payments.record_desk                                                                                      |
| `adminInvoices`                                                                     | GET                | `/commerce/admin/invoices`                               | finance.manage; withScope                                                                                 |
| `adminRefunds` / `issueRefund` / `decideRefunds`                                    | GET / POST         | `/commerce/admin/refunds[/decide]`                       | refunds.request / invoices.refund                                                                         |
| `adminReturns` / `advanceReturns`                                                   | GET / POST         | `/commerce/admin/returns[/advance]`                      | returns.manage                                                                                            |
| `adminDisputes` / `addDisputeEvidence` / `removeDisputeEvidence` / `submitDisputeEvidence` / `acceptDisputes` | GET / POST         | `/commerce/admin/disputes…` (`api-disputes.ts`)          | disputes.manage                                                                                           |
| `adminCases` / `createCase` / `updateCase`                                          | GET / POST / PATCH | `/commerce/admin/cases[/:id]`                            | cases.manage (credit outcome needs wallet.adjust)                                                         |
| `adminWallet` / `adjustWallet`                                                      | GET / POST         | `/commerce/admin/wallets/…`                              | finance.manage / wallet.adjust                                                                            |
| `adminLedgerSummary`                                                                | GET                | `/commerce/admin/ledger/summary`                         | finance.manage                                                                                            |
| `adminDiscounts` / `upsertDiscount` / `setDiscountsActive`                          | GET / POST / PUT   | `/commerce/admin/discounts…`                             | discounts.manage                                                                                          |
| `adminPaymentPlans` / `createPaymentPlan` / `cancelPaymentPlans`                    | GET / POST         | `/commerce/admin/payment-plans…`                         | payment_plans.manage                                                                                      |
| `adminDunning`                                                                      | GET                | `/commerce/admin/dunning`                                | finance.manage                                                                                            |
| `commerceSettings` / `updateCommerceSettings`                                       | GET / PATCH        | `/commerce/admin/settings`                               | finance.manage / tax.manage                                                                               |
| `zatcaPreview` / `updateZatcaProfile`                                               | GET / PUT          | `/commerce/admin/zatca/…`                                | finance.manage / tax.manage                                                                               |
| `onboardZatca` / `zatcaSubmissions` / `zatcaSandboxCheck`                           | POST / GET / POST  | `/commerce/admin/zatca/onboarding/:entityId`, `…/submissions`, `…/sandbox/:entityId` | tax.manage / finance.manage / tax.manage (sandbox: not in production)                    |
| `stripeWebhook`                                                                     | POST (raw)         | `/webhooks/stripe`                                       | **public**: untrusted until the Stripe-Signature verifies (`StripeWebhookSecret`); idempotent on event id |
| `postLedger` / `ledgerTransactions`                                                 | POST               | `/internal/commerce/ledger/…`                            | internal (finance)                                                                                        |
| `startMembership`                                                                   | POST               | `/internal/commerce/memberships/start`                   | internal                                                                                                  |
| `athleteBalances`                                                                   | POST               | `/internal/commerce/athlete-balances`                    | internal (people households): total − ledger payments over payable invoices, per athlete                  |
| `runDunning` / `runCreditExpiry` / `relayOutbox`                                    | POST               | `/internal/commerce/…`                                   | internal (crons; tests pass a day)                                                                        |

### Pilot billing (BE-1, 2026-09-30)

| Endpoint                                                      | Method           | Path                                                                                                 | Gate                                                                                                      |
| ------------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `adminInvoices`                                               | GET              | `/commerce/admin/invoices`                                                                           | finance.manage; withScope; + athlete / payer / team names                                                 |
| `issueOneOffInvoice`                                          | POST             | `/commerce/admin/invoices`                                                                           | finance.manage at the scope; posts `invoice_issued`                                                       |
| `voidInvoices`                                                | POST             | `/commerce/admin/invoices/void`                                                                      | finance.manage; unpaid only; reversing posting                                                            |
| `remindInvoices`                                              | POST             | `/commerce/admin/invoices/remind`                                                                    | finance.manage; `invoice-changed` kind `reminder`, once a day                                             |
| `recordInvoicePayment`                                        | POST             | `/commerce/admin/invoices/:id/payments`                                                              | finance.manage or payments.record_desk; transfer (Dr bank) / cash (Dr cash_desk)                          |
| `adminMemberships` / `adminUpdateMembership`                  | GET / PUT        | `/commerce/admin/memberships[/:id]`                                                                  | orders.manage; pause / resume / cancel (now, period end) / plan from next period                          |
| `payerUpdateMembership`                                       | PUT              | `/commerce/memberships/:id/action`                                                                   | the payer only                                                                                            |
| `familyBilling`                                               | GET              | `/commerce/family`                                                                                   | self: children's memberships (+ plan), open invoices, cards                                               |
| `familyInvoices` / `familyInvoice`                            | GET              | `/commerce/family/invoices[/:id]`                                                                    | payer, or guardian of the child                                                                           |
| `createCardSetup`                                             | POST             | `/commerce/card-setup`                                                                               | self; Stripe Customer + SetupIntent; `setup_intent.succeeded` saves the card                              |
| `adminWallets` / `adminWalletActivity` / `adminWallet`        | GET              | `/commerce/admin/wallets`, `/commerce/admin/wallet-activity`, `/commerce/admin/wallets/:payerUserId` | finance.manage                                                                                            |
| `adminPayers`                                                 | GET              | `/commerce/admin/payers`                                                                             | orders.manage                                                                                             |
| `connectStatus` / `startConnectOnboarding` / `connectPayouts` | GET / POST / GET | `/commerce/admin/connect[/onboarding, /payouts]`                                                     | finance.manage; Academorix Pay (Connect Express)                                                          |
| `connectBalance`                                              | GET              | `/commerce/admin/connect/balance`                                                                    | finance.manage; merchant wallet per currency, derived from the ledger (`cash`, `platform_fees`)           |
| `stripeConnectWebhook`                                        | POST (raw)       | `/webhooks/stripe/connect`                                                                           | **public**: `StripeConnectWebhookSecret`; `account.updated`, `payout.paid`, `payout.failed`               |
| `seedCommerce`                                                | POST             | `/dev/seed-commerce`                                                                                 | **local only** (not_found elsewhere): products, promo, credit, a kit order + return + refund, a test card |

Names come from people (`/internal/people/billing-names`) and identity (`/internal/identity/contacts`)
after the transaction (`names.ts`, `present.ts`); a lookup failure degrades to "Unknown".

### OPS round 2 (2026-10-03)

| Method                    | Verb | Path                                         | Notes                                                                 |
| ------------------------- | ---- | -------------------------------------------- | --------------------------------------------------------------------- |
| `invoicingSettings`       | GET  | `/commerce/admin/invoicing`                  | entities (tenancy `invoicingMap`, numbers masked there) + ZATCA profiles + numbering; finance.manage |
| `adminAssignees`          | GET  | `/commerce/admin/assignees`                  | `cases.manage` holders (iam `permissionHolders`) with names             |
| `assignCases`             | POST | `/commerce/admin/cases/assign`               | bulk; assignee must hold `cases.manage`; closed cases refused           |
| `adminDunning` (reshaped) | GET  | `/commerce/admin/dunning`                    | rows now carry `payer`, `athleteName` and the full `state` (contract `DunningRow`) |
| `placeExternalOrder`      | POST | `/internal/commerce/external-orders`         | internal: an order + invoice on another service's behalf, idempotent by `externalRef` |
| `externalOrders`          | POST | `/internal/commerce/external-orders/lookup`  | internal: order / invoice status + payer name per ref                 |
| `cancelExternalOrder`     | POST | `/internal/commerce/external-orders/cancel`  | internal: cancel; an unpaid invoice is voided (reversing posting); paid stays for a refund |

`updateZatcaProfile` now validates the prefix (2–6 A–Z/0–9), a Saudi address and that the entity is
a ZATCA (SA) entity. The facility-hire cancel path shares `voidExternalOrder` (external-orders.ts).

## Events

Publishes (outbox, at-least-once): `invoice-changed` v1, `refund-changed` v1, `wallet-credited` v1,
`audit-recorded` v1, and `invoice-issued-for-registration` v1 through the workflow outbox.
Subscribes: `athlete-registered` (people → the durable `registration-billing` workflow,
`workflows.ts` / ADR 0026: membership + first invoice → `invoice-issued-for-registration` →
wait for payment; its own `invoice-changed` paid / voided settles the wait),
`booking-created` / `booking-cancelled` (facilities → hire order + `attachBookingOrder`, void when
cancelled unpaid), its own `invoice-changed` (paid → `facilities.confirmBookingPayment`).

## Crons

`commerce-outbox-relay` (1 min), `commerce-workflows` (1 min: due workflow steps, lost workers, the
workflow outbox, retention; runs in Settings → Background processes, `GET /commerce/workflows/runs` …), `commerce-dunning` (05:00 UTC: membership billing, overdue,
reminders, autopay retries, final notice, suspension; each step once via `dunning_steps`),
`commerce-credit-expiry` (00:15 UTC: breakage for expired wallet credit).

## Stripe

REST without the SDK (`stripe.ts`). `StripeSecretKey`: outside production only a test key is
accepted (a live key is refused); with no key in local / test a fake provider answers
(`pi_fake_…`). Card parts settle only from the verified webhook (`payment_intent.succeeded`);
`payment_intent.payment_failed` notifies; `charge.dispute.created|updated|closed` open, update
(an answer from the academy's Stripe Dashboard, a new deadline) and close disputes.
`refund.created|updated|failed` and `charge.refunded` (its listed refunds) reach the ledger once per
`re_…`: a refund made in the Stripe dashboard is recorded as a processed `provider` refund (credit
note + posting, `requested_by_user_id` null); a failed / cancelled one is reversed and marked
`failed`; our own refunds (metadata `refund_id`) are never posted twice.
The tenant comes from the intent's own metadata or the `provider_refs` map — except for an event on
a connected account (`event.account`), which only ever belongs to the academy owning that account.
Academorix Pay (ADR 0006, D6, direct charges since 2026-10-15): one connected account per academy
(`connect_accounts`; `controller`: fees.payer `account`, losses.payments `stripe`,
requirement_collection `stripe`, stripe_dashboard `full`), hosted onboarding links, status
refreshed from Stripe or the Connect webhook (`StripeConnectWebhookSecret`, a separate endpoint).
Once the account has `charges_enabled`, every card payment is a DIRECT charge on it (`Stripe-Account`
header) with Academorix's `application_fee_amount` (the academy's plan rate `payFeeBps` — Starter 150, Pro 100, Business 75, Enterprise 75, trial = Pro, read-only / unknown = Starter; read from `tenancy.planLimits` — stored on
`payment_intents.account_ref` / `application_fee_minor`); before that the platform account is used
outside production only. Customers and saved cards are per payer × account (`stripe_customers`,
`payment_methods.account_ref`): `createCardSetup` makes the Customer and a SetupIntent on the
academy's account, the device's sheet confirms it (SDK pointed at `stripeAccountId`) and
`setup_intent.succeeded` stores brand / last 4 / expiry + `pm_…`. When the payment succeeds the fee
posts as `platform_fee` and Stripe's processing fee (from the balance transaction) as
`processing_fee`; refunds are made on the connected account with `refund_application_fee` (a
`platform_fee` reversal, proportional on partials; re-booked if the refund fails), and
`payout.paid` / `payout.failed` post `payout` / `payout_reversed`. The merchant wallet is the
ledger's `cash` account (`GET /commerce/admin/connect/balance`: gross, Stripe fee, Academorix fee,
refunds, payouts, chargebacks, net); payouts are listed from Stripe.

Disputes (ADR 0012, `api-disputes.ts`): a dispute keeps the account its charge was made on
(`disputes.account_ref`, from the verified Connect event). Staff add evidence as a FILE (uploaded to
platform/files with purpose `dispute_evidence`, attached to the dispute) or a written STATEMENT,
and can remove it until they submit. `disputeEvidencePlan` (domain) maps each kind onto Stripe's
`evidence` fields (one file per field, a second one to `uncategorized_file`; PDF / JPEG / PNG;
4.5 MB of files in total; 20,000 characters per text field). Submitting asks platform/files for
each clean file's bytes (`/internal/files/provider-handoff`, held in memory only), uploads them to
Stripe Files (`purpose=dispute_evidence`) on the dispute's account and updates the dispute with
`submit=true` (final). Accepting closes the dispute at Stripe (it stays `accepted` here when
Stripe reports `lost`). `charge.dispute.funds_withdrawn|funds_reinstated` post each balance
transaction once as `dispute_withdrawal` / `dispute_reinstated` (Dr / Cr `dispute_losses`, the
dispute fee to `processing_fees`, the net to `cash`), so the merchant wallet keeps matching
Stripe's balance.

## Cross-service

`tenancy.invoicingEntity` (internal, added for this service) resolves the scope's business entity
(own or inherited): its country picks the VAT regime (AE 5 %, SA 15 % + ZATCA, BH 10 %, OM 5 %)
and currency. ZATCA: UBL data model, line VAT, ICV + previous-invoice-hash chain, QR TLV tags 1–5.
Phase 2 signing / clearance needs a CSID certificate — not built (would be an application secret).

## Tests (`encore test`)

`billing.test.ts` (Finance › Invoices / Memberships, family billing, SetupIntent + webhook,
wallets, payers), `connect.test.ts` (onboarding, `account.updated`, isolation), `commerce.test.ts` (VAT by entity, ZATCA QR, split payment + signed webhook replay/tamper/stale,
desk payments, refunds threshold / four eyes / never more than paid, credit expiry, idempotency,
promo limit, instalments, returns, dunning), `ledger.test.ts` (invariants), `isolation.test.ts`,
`migrations.test.ts`, `refund-webhook.test.ts` (Stripe refund events). Webhook tests use recorded payloads and a per-run random signing secret —
no real keys.

## ZATCA Phase 2 (`zatca/`)

Onboarding (`onboardZatca`, tax.manage): the owner generates an OTP in the Fatoora portal and
enters it in Settings › Invoicing & tax. The service makes a secp256k1 key and a CSR (ZATCA
template + EGS identity), gets the compliance CSID, passes the six compliance sample documents
(standard / simplified × 388 / 381 / 383), gets the production CSID and seals key + secret
(`zatca_credentials`, `ZatcaCredentialKey`). From then on, invoices and credit notes of that
entity (profile enabled) are signed at issue — UBL 2.1, invoice hash, XAdES-BES ECDSA
signature, QR tags 1–9 — and queued (`zatca_submissions`); the `commerce-zatca-submit` cron
clears standard (B2B) and reports simplified (B2C) documents with exponential backoff (1 min
→ 6 h, 12 attempts); 400 = rejected, shown in the console. Environments: production → Fatoora
`core`, other cloud environments → ZATCA's developer-portal sandbox, local / test → the offline
fake. `zatca.test.ts` covers it all offline.

## Session credits and renewals (REMAINING-TASKS 2.32)

- **Session credits** (`credits.ts`, migration `12_session_credits`): units, not money. A paid session-pack
  invoice (`invoice-changed` paid) grants one lot per pack line (`products.sessions` × quantity, valid
  `products.validity_days`, default 90). `attendance-submitted` debits one credit per present / late mark from
  the lot that expires first; a mark that later turns absent / excused puts it back; an athlete whose membership
  is active keeps his credits. A daily cron (`commerce-session-credit-expiry`) writes off what is left on lapsed
  lots. Staff (`finance.manage`) grant (with a reason) and void. Nothing stores a balance: remaining = SUM of the
  lot's append-only entries (unique key per movement; a deferred trigger refuses a negative lot).
- **Scheduled plan change at renewal**: `billMemberships` (`internal.ts`) applies a membership's `pending_plan_id`
  (domain `renewalOutcome`) when it bills the next period — the new plan's name / price / cadence bill from that
  period; an archived or other-currency plan is dropped with the reason audited; "cancel at period end" ends the
  membership instead of invoicing it.
