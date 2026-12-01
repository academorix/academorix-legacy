# commerce

The ONE double-entry ledger and everything that moves money for a family: invoices (VAT by the
scope's business entity), orders, payments (wallet credit first, then card via Stripe, or at the
desk), refunds, wallet credit, returns, disputes, resolution cases, discounts / promo codes /
sibling rule, instalment plans, membership billing and dunning, ZATCA invoice data. Rules are
`@academorix/domain` (`commerce/*`); this service maps them onto rows.

## Money invariants

- **Deferred revenue** (spec 058 E.17, migration 31, `entitlements/deferred.ts`): a paid pack's net
  price moves `revenue → deferred_revenue` when its lot is granted (`revenue_deferred`); sessions
  consumed or forfeited recognise it (`revenue_recognised`), a corrected mark reverses it
  (`revenue_reversed`), expired or removed paid units release it as `deferred_breakage`. What a lot
  has settled is a `SUM` over `deferred_revenue_postings` (append-only, one key per posting); the
  last units take the rounding remainder, so a lot's postings add up to exactly what was deferred.
- **Extras and PAYG money** (E.16 / E.22, `entitlements/extras.ts`, `payg.ts`): an extra invoice or a
  PAYG session invoice is an ordinary order whose `externalRef` is `extra:<athlete>:<event>` /
  `payg:<booking>`, so a replay raises one. `payg.mode` (online · on_arrival · invoice_after) says
  when; a release or an academy cancel gives the money back (unpaid invoice voided, paid one
  becomes refund wallet credit), a forfeit keeps it.

- **Balances are derived, never stored.** Wallet balance, amount due / paid per invoice, what an
  order was paid by, refunded totals and the trial balance are `SUM`s over `ledger_entries`.
- **Every transaction balances** (Σ = 0, one currency, ≥ 2 entries): checked with the domain's
  `assertBalanced` and again by a deferred constraint trigger at COMMIT. The ledger tables are
  append-only by trigger; a mistake is reversed by a new posting (e.g. voiding an invoice).
- **Session units are a second ledger** (spec 058, ADR 0020, migration 12): `entitlement_grants`
  / `entitlement_txns` / `entitlement_entries` move units between per-grant buckets; balances are
  `SUM`s, each txn sums to zero and no bucket but `issued` goes negative (deferred trigger at
  COMMIT); every txn key is unique per tenant. `price_versions`, `credit_rules` and
  `policy_versions` are append-only (archive once, never edit); `booking_fundings` locks the
  quoted terms on a booking. The family reads its children's units with `GET
  /commerce/entitlements` (`entitlements/family.ts`, E.23: this cycle's allowance, lots, live
  reservations with the cancel deadline, unit history), filtered on the caller as payer.
  Finance reads the credit burn forecast with `GET /commerce/admin/credit-forecast`
  (`entitlements/forecast.ts`, E.43, `entitlements.view`): net units consumed per rolling week
  from credit lots (allowance lots left out), weeks of cover and expected breakage — counts
  only (`forecastCreditBurn` in `@academorix/domain`).
- **Grants and funding** (spec 058 E.9 / E.10, `entitlements/`): a paid invoice turns each
  `session_pack` order line into a credit lot inside the payment's transaction
  (`pack:<invoice>:<line>`); a fixed-cycle plan grants its allowance when a cycle starts
  (`allowance:<membership>:<cycleStart>`). Scheduling calls the internal
  `POST /internal/commerce/funding/{quote,reserve,confirm,release}`: reserve takes an advisory
  lock on (tenant, athlete) and the athlete's grant rows `FOR UPDATE`, so the last unit is spent
  once; a hold nobody confirms is expired by the `commerce-funding-holds` cron (every minute).
- **One transaction per financial operation** (`op.ts` `writeOp`): the ledger posting, the record
  change, the durable idempotency row (`financial_idempotency`, keyed on tenant + op +
  Idempotency-Key; a key reused for another request is refused) and the staged audit event
  (transactional outbox) commit or roll back together. The outbox is published after commit and
  relayed by a cron. Ledger postings carry their own unique key too, so a replay never posts twice.
- Refunds never exceed what was paid less non-rejected refunds (checked at request and at approval);
  over the threshold (default AED 500) or requested by a family they wait for a second person
  (four eyes: never the staff requester). Processing issues a credit note reversing revenue + VAT at
  the invoice's effective rate.
- **Regional plan prices** (row 20.18, `region-price.ts`, migration 10): a membership plan may carry
  `regionPrices` (one per commercial region `reg_…`, in that region's currency). A registration
  takes the price of the branch's region (tenancy's `invoicingEntity` returns `regionId`) only when
  its currency is the invoice's; otherwise, and for an unlisted region, the base price applies.
- **FX for reporting** (decision D-2, rows 2.48 / 2.73, `fx.ts`, migrations 17–18): every invoice,
  payment and processed refund freezes one `fx_conversions` row (append-only) into the academy's
  reporting currency (`reportingCurrency` setting; null = `currency`). A card payment takes Stripe's
  balance-transaction rate when Stripe settled into that currency; cash, transfer, manual, refunds
  and open invoices take the ECB daily reference rate, fetched at most once a day into the global
  `fx_rates` (GCC currencies through their USD peg). A pair the ECB has no rate for (KWD) takes the
  rate the academy's finance staff entered (`fx_manual_rates`, migration 24, `GET` / `POST
  /commerce/admin/fx/rates`, `finance.manage`; source `manual`). The `invoice-changed` /
  `refund-changed` v1 events carry the frozen amounts (`reporting`), so reports sum them without
  ever recomputing a historic row; money with no frozen rate is listed apart, in its own currency.
- **FX backfill** (`fx-backfill.ts`, cron `commerce-fx-backfill`, 04:40 UTC daily, and right after
  a rate is entered): a movement with no conversion (written before migration 17, or with no rate
  then) is converted once at the rate in effect on the day its money moved — the ECB publication
  of that day (the 90-day or full history fetched on demand), else the entered rate. Up to 500 of
  each kind per academy per run; the new conversions are pushed to reports (`syncFxBackfill`),
  which fills only rows still unconverted.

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
| `upsertPlan`                                                                        | POST               | `/commerce/admin/plans`                                  | discounts.manage                                                                                          |
| `listPricingOffers` / `listPriceVersions` / `publishPriceVersion` / `archivePriceVersion` | GET / POST / PUT | `/commerce/admin/pricing/{offers,versions[/:id/archive]}` | pricing.manage; versions append-only, a future `effectiveFrom` schedules (spec 058 E.7) |
| `createPaygRate` / `archivePaygRate` · `listCreditRules` / `publishCreditRule` / `archiveCreditRule` | POST / PUT / GET | `/commerce/admin/pricing/{rates,credit-rules}[/:id/archive]` | pricing.manage; selector paths must sit inside the caller's grant |
| `quoteOrder` / `createOrderEndpoint`                                                | POST               | `/commerce/admin/orders[/quote]`                         | orders.manage at the scope                                                                                |
| `adminOrders` / `adminOrder`                                                        | GET                | `/commerce/admin/orders[/:id]`                           | orders.manage; withScope                                                                                  |
| `searchCommerce`                                                                    | GET                | `/commerce/search?q=`                                    | finance.manage (invoices) / orders.manage (orders), by number; empty without either; withScope           |
| `transitionOrders`                                                                  | POST               | `/commerce/admin/orders/transition`                      | orders.manage (bulk)                                                                                      |
| `recordDeskPayment` (internal: via frontdesk `takeTillPayment`, open till required)   | POST               | `/commerce/admin/orders/:id/desk-payment`                | payments.record_desk                                                                                      |
| `deskSavedCards` (the payer's saved cards: brand, last 4, expiry)                     | GET                | `/commerce/admin/orders/:id/saved-cards`                 | payments.record_desk                                                                                      |
| `chargeDeskCardOnFile` (card on file, payer consent recorded; ACA-2442)               | POST               | `/commerce/admin/orders/:id/card-on-file`                | payments.record_desk                                                                                      |
| `terminalStatus` (card terminal: switch, Stripe availability, account, location; ACA-2792 h5) | GET        | `/commerce/admin/terminal`                               | payments.record_desk or finance.manage                                                                    |
| `setTerminalLocation` (the reader's Stripe location on the academy's account)        | PUT                | `/commerce/admin/terminal/location`                      | finance.manage                                                                                            |
| `terminalConnectionToken` (Stripe Terminal SDK token, never stored)                  | POST               | `/commerce/terminal/connection-token`                    | payments.record_desk                                                                                      |
| `startTerminalPayment` (card-present intent for the amount due)                      | POST               | `/commerce/admin/orders/:id/terminal-payment`            | payments.record_desk                                                                                      |
| `adminInvoices`                                                                     | GET                | `/commerce/admin/invoices`                               | finance.manage; withScope                                                                                 |
| `adminInvoice`                                                                      | GET                | `/commerce/admin/invoices/:id`                           | finance.manage, or the desk under a scope where it may take a payment; withScope; one list row           |
| `adminRefunds` / `issueRefund` / `decideRefunds`                                    | GET / POST         | `/commerce/admin/refunds[/decide]`                       | refunds.request / invoices.refund                                                                         |
| `adminReturns` / `advanceReturns`                                                   | GET / POST         | `/commerce/admin/returns[/advance]`                      | returns.manage                                                                                            |
| `adminDisputes` / `addDisputeEvidence` / `submitDisputeEvidence` / `acceptDisputes` | GET / POST         | `/commerce/admin/disputes…`                              | disputes.manage                                                                                           |
| `adminCases` / `createCase` / `updateCase`                                          | GET / POST / PATCH | `/commerce/admin/cases[/:id]`                            | cases.manage (credit outcome needs wallet.adjust)                                                         |
| `adminWallet` / `adjustWallet`                                                      | GET / POST         | `/commerce/admin/wallets/…`                              | finance.manage / wallet.adjust                                                                            |
| `adminLedgerSummary`                                                                | GET                | `/commerce/admin/ledger/summary`                         | finance.manage                                                                                            |
| `listExtras` / `decideExtraSession` / `decideExtraSessions` | GET / POST | `/commerce/admin/extras[/:id/decide]`, `/commerce/admin/extras/decide` | entitlements.view / extras.decide; an attended session nothing paid for (spec 058 E.16): `extras.mode` + the payer's authorizations decide invoiced / pending_authorization / pending_review; approve → one invoice keyed `extra:<athlete>:<event>`, waive / void need a reason; batch ≤ 50 all-or-none |
| `listExtraAuthorizations` / `giveExtraAuthorization` / `revokeExtraAuthorization` | GET / POST / PUT | `/commerce/extras/authorizations[/:id/revoke]` | the payer (their own child) or desk staff with extras.decide; consent text version recorded; a revoke never rewrites charges already made |
| `adjustEntitlement` / `grantException` | POST | `/commerce/admin/entitlements/{adjust,exception}` | entitlements.adjust / entitlements.exception (+ wallet.adjust to credit an invoice); reason mandatory, audited, athlete lock, idempotent (E.19) |
| `deferredRevenueSummary` | GET | `/commerce/admin/entitlements/deferred` | entitlements.view; the pack money still deferred, per currency |
| `listEntitlementPlayers` / `playerEntitlements` | GET | `/commerce/admin/entitlements/players[/:athleteId]` | entitlements.view; Finance › Entitlements (E.27): per player available / reserved / this cycle / expiring / open queue, and one player's lots, reservations and unit history across payers |
| `listEntitlementExceptions` / `resolveEntitlementException` / `resolveEntitlementExceptions` | GET / POST | `/commerce/admin/exceptions[/:id/resolve]`, `/commerce/admin/exceptions/resolve` | entitlements.view / entitlements.adjust; the exceptions queue (E.28, E.31, migration 32): offline attendance conflicts (keep / corrected) and reservations unresolved 24 h after the session (release / forfeit); reason mandatory, audited; batch ≤ 50 all-or-none |
| `myExtras` | GET | `/commerce/extras/mine` | the payer: their extra sessions (open + 90 days); `giveExtraAuthorization` takes `extraId` to answer a pending one (invoiced in the same write, E.25) |
| `packCatalogue` / `buyPack` | GET / POST | `/commerce/packs`, `/commerce/packs/:id/buy` | any member reads; a guardian of the child buys (E.25): price, credits and validity from the pack's price version in effect, the order's invoice paid in the app's split sheet; the lot is granted when it is paid (AC-08 / AC-12) |
| `fxRates` / `setFxRate`                                                             | GET / POST         | `/commerce/admin/fx/rates`                               | finance.manage; entered rates (source `manual`, append-only) for a currency the ECB lacks, plus what is still unconverted; a POST runs the backfill for it. Console: Settings › Invoicing & tax › Exchange rates |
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
| `invoicePayStates`                                                                  | POST               | `/internal/commerce/invoice-pay-states`                  | internal (people offers): number, status, amount still due and pay path of up to 100 invoices by id        |
| `runDunning` / `runCreditExpiry` / `relayOutbox`                                    | POST               | `/internal/commerce/…`                                   | internal (crons; tests pass a day; `runDunning` takes `tenantIds` for a one-academy run)                                                                        |

### Schools that pay (ACA-783, backlog P33 / R1-67) — `api-schools.ts`, `api-school-invoices.ts`

A **school** that pays for several children: a billing account (`billing_accounts`, kind `school`, with an optional postal address for its tax documents), the athletes attached to it with a split rule (`billing_account_athletes`) and purchase orders under it (`purchase_orders`), migration 51; the invoices issued to it (`school_invoices`) and how each split charge divided (`school_invoice_shares`), migration 52. Tenant-wide like `products`, RLS enabled + forced, hard-deleted with the academy (the invoices themselves are anonymised, their snapshot with the school's name cleared). Every endpoint needs `finance.manage` at the academy root (checked before the write) and, for an invoice, at the issuing branch; writes carry an `Idempotency-Key`, updates carry `version`. Console: Finance › Schools (`/finance/schools`).

| Endpoint | Method | Path | Gate |
| --- | --- | --- | --- |
| `adminBillingAccounts` / `saveBillingAccount` | GET / POST | `/commerce/admin/billing-accounts` | finance.manage; list carries athlete and purchase order counts; create without `id`, update with `id` + `version`; `address` all parts or null |
| `billingAccountAthletes` / `attachBillingAccountAthlete` | GET / POST | `/commerce/admin/billing-accounts/:id/athletes` | finance.manage; attach, or change the share starting the same day; the athlete must be in the academy (checked with people); percent shares of one athlete valid on one day total at most 100 across accounts |
| `detachBillingAccountAthlete` | POST | `/commerce/admin/billing-accounts/:id/athletes/:athleteId/detach` | finance.manage; one share by `validFrom`, or all of the athlete's shares on the account |
| `adminPurchaseOrders` / `savePurchaseOrder` | GET / POST | `/commerce/admin/billing-accounts/:id/purchase-orders` | finance.manage; the number is unique per account; each order carries `drawnMinor` / `remainingMinor` (derived); the limit cannot fall below what is drawn |
| `schoolInvoices` / `issueSchoolInvoice` | GET / POST | `/commerce/admin/billing-accounts/:id/invoices` | finance.manage at the root and the issuing branch; lines before VAT, due after the account's terms, optional purchase order; the list carries what is due on each and the account's outstanding total |
| `quoteSchoolSplit` | POST | `/commerce/admin/school-split/quote` | finance.manage; reads only: per athlete each school's share and the family's part, per account the total (before VAT) |
| `issueSchoolSplitCharge` | POST | `/commerce/admin/school-split` | finance.manage; one invoice per account with a line per athlete, a family invoice per athlete for the rest; all or nothing |

**How a school invoice works.** It is an ordinary invoice (numbering, VAT by the issuing branch's regime, ledger posting, ZATCA document, pay link, recorded payments, void, PDF) billed to the academy's walk-in payer, exactly like a guest invoice (V21): a school is not an identity user, and dunning, reminders and late fees already skip that payer. The snapshot names the SCHOOL as the buyer (legal name, address line, tax number), so the PDF and the console's invoice list show the school. A school with a Saudi VAT number (15 digits, first and last 3) and a full address gets a ZATCA **standard** (B2B, cleared) tax invoice with the school as the buyer party, and a refund's credit note repeats that buyer; any other school invoice keeps the entity's default kind. The account's currency must be the issuing branch's.

**Split charges.** One charge per athlete (before VAT) divided on the chosen day: per account the share valid that day with the latest first day; percent shares first, each the floor of its percent of the charge (a fraction of a minor unit stays with the family), then fixed amounts, each at most what is left; the family pays the rest (`school-split.ts` `splitCharge`: school shares + family always equal the charge). Only active accounts take a share. Each school gets one invoice with a line per athlete (the pupil's name and the rule applied: the school pays for that pupil); each family part is an invoice to the athlete's membership payer (or the payer named at registration, or one chosen per athlete) at the athlete's branch. A missing payer, a purchase order past its limit or a currency that does not match issues nothing; a share that changes while the charge is issued answers `aborted`.

**Owner questions, answered by the recommendation** (owner rule "proceed on recommendations"; change them here if the owner rules otherwise):

- Split per child: both a percent and a fixed amount, on as many accounts as needed (percents at most 100 on a day); they combine as above.
- A purchase order is a **hard cap**: an invoice (VAT included) that would take what the order drew past its limit is refused; a closed order or one outside its dates is refused; what an order drew is derived from its invoices that are not void, so a void gives it back.
- The school's contact is a bare person (name, email), not a user with a login: the console shows the pay link and the PDF for staff to send; nothing is emailed to the contact by the platform.
- One account kind, `school`, for now (a company or sponsor is one migration away: the kind is a closed list).

**Kept from slice 1:** the billing contact is personal data, audited by field name only, kept while the account exists, deleted with the academy; an archived account takes no new athletes, purchase orders or invoices and gives no split shares, its data stays readable; the currency of an account cannot change while it holds a fixed share or a capped purchase order. **Scope and privacy:** the tables carry no scope path, so every endpoint requires `finance.manage` at the ACADEMY root (a finance manager limited to one branch is refused). A write's answer is kept in `financial_idempotency.response` (the repo-wide replay record), which therefore holds a copy of the contact name, email and tax number until the academy is erased; an update that leaves a contact field out keeps it (an empty string clears it). Audit: `school_invoice.issued` carries the invoice id, kind, total, line count and purchase order id; the invoice itself is `invoice.issued`.

### Pilot billing (BE-1, 2026-09-30)

| Endpoint                                                      | Method           | Path                                                                                                 | Gate                                                                                                      |
| ------------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `adminInvoices`                                               | GET              | `/commerce/admin/invoices`                                                                           | finance.manage; withScope; + athlete / payer / team names                                                 |
| `adminInvoice`                                                | GET              | `/commerce/admin/invoices/:id`                                                                       | finance.manage, or the desk under a scope where it may take a payment; withScope; one list row           |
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

Publishes (outbox, at-least-once): `invoice-changed` v1, `refund-changed` v1, `payment-attempt-recorded` v1 (row 2.20: one per
`payment_intent.succeeded` / `.payment_failed`, stored in `payment_attempts`), `wallet-credited` v1,
`session-units-expiring` v1, `membership-suspended` v1 (once per suspension, from the daily
suspension release: the payer's mandatory notice), `entitlement-notice` v1 (spec 058 E.29: booking confirmed / cancelled /
changed, low units at `credits.lowBalanceAt`, allowance renewed, extra approval and charge receipt —
staged in the fact's own write, keyed on the fact), `extra-session-changed` v1 (E.28: front desk's
approvals inbox), `plan-changed` v1 (every plan create / update: ids, `active` and a time only;
marketing drops the academy website's cached prices), `audit-recorded` v1. Subscribes: `athlete-registered` (people → membership + first invoice),
`booking-created` / `booking-cancelled` (facilities → hire order + `attachBookingOrder`, void when
cancelled unpaid), its own `invoice-changed` (paid → `facilities.confirmBookingPayment`).
Session units (`entitlements/consumption.ts`, spec 058 E.14 / E.15): `attendance-recorded` /
`attendance-corrected` (consume, or the locked no-show / excused rule; a correction reverses the
applied txn and re-applies; a replay or older revision is a no-op), `session-booking-changed`
cancelled (release before the locked deadline, else the late-cancel rule) and `session-changed`
cancelled (academy cancel: release and any PAYG money back whatever the policy, plus a make-up
lot under a `make_up` policy; there is no refund option).
`attendance-conflict-detected` (spec 058 E.31, `entitlements/exceptions.ts`): an offline mark that
lost to the register raises ONE `attendance_conflict` per athlete and session (a second device or a
replay only counts an occurrence); the register kept one mark, so units move once (AC-09).

## Crons

`commerce-outbox-relay` (1 min), `commerce-unresolved-reservations` (hourly, spec 058 E.28,
`entitlements/exceptions.ts`: reservations still reserved 24 h after their session ended with no
attendance outcome go to the exceptions queue, `unresolved:<booking>`; never forfeited silently),
`commerce-dunning` (05:00 UTC: membership billing, overdue,
reminders, autopay retries, final notice, suspension; each step once via `dunning_steps`),
`commerce-credit-expiry` (00:15 UTC: breakage for expired wallet credit),
`commerce-unit-expiry` (00:20 UTC, spec 058 E.18, `entitlements/expiry.ts`: available units of lots past
their last day move to `expired`, audited `session_units.expired`; an ending allowance lot of a
renewing membership first carries up to its plan version's `carryoverMax` into a `carryover` lot
for the next cycle (E.38, audited `session_units.carried_over`); non-allowance lots 7 and 1 days
out emit `session-units-expiring` for the payer; paying the last overdue invoice of a membership
suspended by dunning (paused, no `pausedAt`) reinstates it, `membership.reinstated`, E.40 — its
allowance units were frozen, never removed),
`commerce-reconcile` (04:30 UTC, `POST /internal/commerce/reconcile`, row 2.46: each connected
account's Stripe balance (available + pending) against the ledger's `cash` minus payouts in
transit, plus unbooked payouts and intents / card refunds with no posting; one
`reconciliation_runs` row per day × currency; drift ≠ 0 is audited (`connect.drift_detected`) and
logged as `commerce.reconcile_drift`; `GET …/connect/balance` shows `lastReconciledAt` /
`driftMinor`).

## Stripe

REST without the SDK (`stripe.ts`). `StripeSecretKey`: outside production only a test key is
accepted (a live key is refused); with no key in local / test a fake provider answers
(`pi_fake_…`). Card parts settle only from the verified webhook (`payment_intent.succeeded`);
`payment_intent.payment_failed` notifies; `charge.dispute.created|closed` opens / closes disputes.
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
header) with Academorix's `application_fee_amount` (the academy's plan rate `payFeeBps` — Starter 150, Pro 100, Business 75, Enterprise 50 (D23, 2026-11-15; a contract may agree down to 40), trial = Pro, read-only / unknown = Starter; read from `tenancy.planLimits` — stored on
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
refunds, payouts, net); payouts are listed from Stripe.

Card terminal (ACA-2792 wave h5, `terminal.ts`, our StripeTerminalServer): the staff app's Stripe Terminal SDK (a
Bluetooth reader, Stripe Reader M2 / BBPOS WisePad 3, or Tap to Pay on the phone) gets its connection tokens and its
reader location from here, both ON the academy's connected account (the tenant from the session, the account from
`connect_accounts`, the location from `terminal_locations`; never from the request). A desk card-present payment is a
direct charge like any other (`payment_method_types[]=card_present`, captured at once); the SDK collects and confirms
it on the reader and the signed `payment_intent.succeeded` settles the invoice. **Off**: the academy's Ops switch
`peripherals.cardTerminal` is off in every environment, and even when on, every call refuses while Stripe does not
offer Terminal in the account's country (`stripeTerminalAvailability`, domain `commerce/stripe-terminal.ts`, checked
29 Nov 2026): the UAE and Qatar are not offered, so it stays off for every academy we serve. Not certified on a device.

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

## Start a membership without the first invoice (backlog J4) — `membership-start.ts`

`POST /commerce/admin/memberships` (`orders.manage` on the athlete's node) starts a plan for an
athlete already in the academy from `startsOn`. `skipFirstInvoice: true` is the explicit option for
a member paid up elsewhere: no first invoice or promo, the cycle that contains today becomes the
current period (a past start never bills a backlog), the first bill is the next renewal; the audit
entry (`membership.created`) records `firstInvoice: skipped`, the dates and the `note`. One live
membership per athlete and plan. The default start (athlete-registered flow) is unchanged.
