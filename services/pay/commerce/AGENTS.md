# commerce — agent notes

- Never add a balance / amount-paid / refunded column: derive it from `ledger_entries`
  (`ledger.test.ts` fails if a column name says `balance`).
- Every write goes through `writeOp` (op.ts). Money moves only via `post()` (ledger.ts) with a
  unique posting key; stage audit + events with `tx.audit` / `tx.emit` (outbox), never publish
  directly from a handler.
- Refund / expense / payroll approvals are four-eyes; the domain's `*Blocker` functions decide.
- A paused academy (read-only, unpaid past the threshold, suspended: `billing-pause.ts`
  `mayIssueNewInvoices`, rule in `lib/billing-pause.ts`) issues no NEW invoice. Billing follows the
  pause state AT THE ACT: attendance and scheduling put `billingPaused` on `attendance-recorded` /
  `-corrected` / `session-booking-changed` (`billingAtAct`); without it the state is read when the
  message is handled. Registers stay open then (child safety), so the attendance consumers
  (`entitlements/consumption.ts`) still consume units exactly as usual, but an extra that would be
  invoiced at once waits in `pending_review` flagged `academy_paused`, and a pay-as-you-go session
  owed then (used, or forfeited by a late cancel / no-show) becomes ONE `payg_held` exception per
  booking (`entitlements/held.ts`, owner decision D6). Staff Invoice it (only while billing is not
  paused) or Waive it with a reason (audited); a waived booking is never charged; a correction that
  releases the session closes it as `withdrawn`. Money going BACK is not paused (owner decision
  2026-11-14): an excused mark or a correction may still void an unpaid pay-as-you-go invoice,
  credit a paid one and grant a make-up. A family may cancel its own booking while read-only (D5,
  tag `family-release`); the locked policy still decides release or forfeit, only new charges wait.
- One LIVE charge per fact (billing day 1, R1): a PAYG charge is keyed `payg:<booking>`, an extra
  `extra:<athlete>:<event>`; a correction that gives it back voids it (unpaid) or credits it to the
  wallet (paid), and a correction back raises a NEW order `<key>:r<n>` (`external-orders.ts`
  `liveChargeOrder` / `nextChargeRef`). Never look an order up by the bare key alone.
  `voidExternalOrder` never cancels an order with a payment on it; a part-paid PAYG release refunds
  what was paid to the wallet, credits the unpaid rest (`creditInvoiceBalance`) and cancels the
  order (`payg.ts`; a ZATCA invoice's balance stays open and raises the finance alert
  `payg_balance_open` for staff to credit with a refund). The academy's walk-in payer is never
  credited to its shared wallet: a walk-in visitor's cancel raises held staff refunds the way they
  paid (cash, card, transfer, terminal) and the alert `walk_in_refund_due` (review M2).
- The payer of a booking (review H1, `checkPayer`): the caller themself, and then only as the
  child's guardian (link active or pending, never suspended) or the athlete's own login
  (`guardians.ts` `mayPayFor`, people `payerAllowed`); or — only with desk pay as you go
  (`paygCollect`) — a named guardian (`isPayingGuardian`). Anything else is `permission_denied`.
  A waitlist offer joined by staff holds without a payer; the family pays when it accepts.
  Tests booking as `world.family` link their athletes first (`linkFamily` / `linkedAthletes` in
  `academorix/people/testing.ts`).
- An online PAYG hold that ends while the register shows the child present or late keeps the seat
  and the invoice; only `payment_pending` is raised and the sweeper leaves it while that exception
  is open, until the payment or a corrected mark (review M5).
- Staff resolve that `payment_pending` (keep): the child attended, so the fee is still owed
  (final review 1). The next sweep ends the hold as an attended session (`consumed`, the mark
  applied); the invoice is NOT voided and stays collectable online or at the desk under the usual
  reminders and grace; no "place released" notice or `session-booking-release` goes out and no
  second `payment_pending` is raised. A later payment settles that same live invoice once
  (`confirmPaidPaygBooking` finds no held row). A mark corrected to absent / excused instead lets
  the hold expire and the invoice be voided as before.
  Until it is paid or voided the booking stays in `bookingsAwaitingPayment` (and so in the awaiting-payment
  list on `GET /events/:id/bookings`) with `attended: true`: "attended, still owed", `payBy` the invoice's
  due date, no countdown and no seat release. `amountMinor` there is what is still outstanding.
- People unreachable during a payer check answers `unavailable`
  (`commerce_payer_check_unavailable`), never a guessed yes and never "not the guardian"; only a
  definite answer from people is a refusal (final review 4, `guardians.ts`).
- Lock order for a PAYG charge (review B1): the invoice lock (`lockPaygInvoice` / `lockInvoice`),
  then the athlete's unit lock, then the funding row — the order a payment takes them in
  (`applyPayment` → `settleDependents` → `confirmPaidPaygBooking`). `voidExternalOrder` re-reads
  the invoice under its lock and voids only an `issued` / `overdue` invoice with nothing paid.
- Online-at-booking PAYG (D4) is paid before it is confirmed: the funding stays `held` while the
  family pays the invoice (`confirmFunding` answers `paymentDue`), `settleDependents` confirms it in
  the payment's transaction (`payg-confirm.ts`). A declined card keeps the hold until `payBy`
  (the family may retry); `payment_intent.canceled` or the hold's end releases units, voids or
  credits the invoice and stages `session-booking-release` in the outbox, which scheduling's
  subscriber turns into a cancelled booking (retried until done). The hold never outlasts the
  session start, and a session starting sooner than the hold minutes refuses online PAYG
  (`commerce_payg_too_close_to_start`). Only an app that declares `clientCaps: ["pay_sheet"]` may
  book online PAYG; any other gets `commerce_update_app_to_pay` (B2). A fully discounted booking
  (amount 0) confirms at once. A funding still waiting for payment when the register marks the
  athlete consumes and charges nothing and raises `payment_pending` (migration 44). A waitlist
  offer's hold raises no invoice; the family's acceptance does (refused while paused). The quote's
  `paygAvailable` is true only when the policy, a rate, a family payer, the app's capability and
  (online) billing allow it.
- A pack whose money goes back (any processed refund, a lost or accepted dispute) takes back the
  unused credits of the lot whose own invoice line the money came from (`pack-reversal.ts`: a
  refund of a return belongs to that line only, an invoice-wide refund or dispute is shared by line
  gross; `pack-return:<grant>:<owed>` reverse txn + deferred revenue released) and flags the used or
  booked ones as `pack_reversed` (never below zero).
- An extra made at or after its session's start goes straight to staff review (the parent is never
  asked); a parent's answer to an extra (`extraId`) after its start is refused
  (`commerce_extra_session_already_started`) and the extra goes to staff review (D7,
  `parentApprovalBlocker` in the academy's time zone; `extra_sessions.session_starts_at`). A staff
  Void stays void through later corrections.
- Invoicing a `payg_held` row fails CLOSED when the pause state can't be read
  (`commerce_billing_state_unknown`, "try again"); everything else fails open.
- A register mark taken while an online PAYG hold still runs waits on the funding
  (`pending_mark`, migration 45): the payment applies it (`payg-confirm.ts`), a hold that ends
  unpaid raises `payment_pending`; a late payment closes that (system, `keep`). The hold sweeper
  re-checks the hold end under the row lock and keys its write on the end it saw.
- Billing cycles (D1, slice 2): a membership honours its plan version's `cycleAnchor`. Calendar
  month: cycles start on the 1st and a later start pays a prorated first cycle (price half-up,
  sessions rounded UP, `billing-cycles.ts` in the domain), with the working on the invoice line,
  the allowance lot's reason and the start answer's `firstCycle`. Weekly-frequency plans grant per
  cycle, week by week, partial weeks at the edges by allowed days. `billing.prorateFirstPeriod`
  off turns proration off.
- Free trial (`trial.ts`): `trial.sessions` gives the programme's free sessions; the desk grants
  them once per athlete (`trial:<athlete>`), never charged, usable only in that programme.
- Desk pay as you go (`paygCollect`, migration 46): staff book PAYG for a family's guardian (checked
  against people's links) or a visitor (the walk-in payer, created on first use), collected at the
  desk (`invoiceToCollect`) or on arrival (invoiced by the register). Never gated by the app's
  payment sheet.
- Family prices (`family-price.ts`): `commerce.prices.vatIncluded` per business entity (UAE and
  Saudi include VAT unless set); quotes (`familyPrice`), offers and invoices (`pricesVatIncluded`,
  each line's `tax`) show it. Display only: invoice maths and ZATCA documents are unchanged.
- Renewal grace: ONE setting `commerce.dunning.graceDays` (default 7) is the suspension day
  and the reminders' "Pay by" (`invoice-changed` `payBy`). The child attends during it (D2);
  registers are never blocked. `payments.dunning.policy` no longer carries `suspendAfterDays`
  (review M4): an academy's old value is copied into the grace once (`moveSuspendAfterDays`, run
  with the settings move); the settings patch drops it; the wire's `dunning.suspendAfterDays` is
  read-only and equals `graceDays`.
- Weekly-frequency allowances: a week cut by a renewal belongs to the cycle holding its Monday;
  with allowed days the two cycles split it by the allowed days in each, adding up to at most the
  weekly number; only the opening cycle counts a week cut at its start (review M3).
- Academorix Pay is DIRECT charges (ADR 0006): every Stripe object of a family payment is created
  ON the academy's connected account (`Stripe-Account`), taken from its `connect_accounts` row —
  never from request input. A Connect event (`event.account`) only touches the academy owning that
  account, and only intents we created on it; never trust its metadata `tenant_id`.
- The card terminal (`terminal.ts`, ACA-2792 h5) reads the tenant, the Stripe account and the reader location from
  the session and its own rows only, checks the academy's Ops switch `peripherals.cardTerminal` before anything else
  and refuses while Stripe does not offer Terminal in the account's country (`stripeTerminalAvailability`; not the
  UAE or Qatar today). Never return a token through `writeOp` (its response is stored), never read card details from
  the provider, never add a card field to a terminal wire type (`terminal.test.ts` fails).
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
- UAE e-invoicing lives in `uae-einvoice/` (ACA-28, flag `commerce.einvoicing.uae`, off
  everywhere, production included): `pint-ae.function.ts` writes PINT AE (UBL 2.1, Peppol) from
  integer minor units and integer basis points, never a float; `asp.service.ts` is the Accredited
  Service Provider port; the only adapter is the offline fake (`fake-asp.function.ts`), and
  production gets none until the owner picks an ASP. `sendUaeEInvoice` reads the flag first and
  fails closed. Never log a document body; a real adapter's credentials are `secret()`s read
  through `readAppSecret()`. No endpoint, table or cron yet (they follow the provider ADR).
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
| Saved cards: brand, last 4, expiry, `pm_…` ref   | `payment_methods`                             | pii (card metadata)        | never a PAN / CVC; the device's SetupIntent talks to Stripe (member erasure: the card is first detached and the `cus_…` deleted at Stripe on its account, "already gone" is done, any other failure retries; then brand, last 4, expiry and the `pm_…` ref are cleared, row kept so intents keep a valid id; `stripe_customers` row deleted — `member-erasure.ts`; invoices, payments, refunds, ledger stay) |
| Stripe client secret of an intent                | `payment_intents.client_secret`               | secret-ish                 | handed to the payer's device once; not logged                |
| Payer / athlete ids on invoices, orders, refunds | most tables                                   | internal                   | public ids at the API                                        |
| Case notes, return / refund notes                | `cases.notes`, `returns.note`, `refunds.note` | internal / may contain PII | internal case notes never reach the family                   |
| A guest hirer's email (V21: an outside hirer with no account pays a hire through a pay link; the invoice's snapshot keeps the NAME only) | `guest_invoice_contacts` (RLS ENABLE + FORCE; invoice id, tenant id, address, written time) | pii | kept only to send the receipt (kind-only text, never the hire or the space); never returned by any endpoint; deleted after the setting `commerce.guestContactRetentionDays` (default 90 days, daily job `commerce-guest-contacts-purge`) and with the tenant (erasure); the pay-link token is never stored or logged (only its SHA-256), and a guest invoice refunds to the original card only, never a wallet |
| Business entity VAT / CR numbers (via tenancy)   | `invoices.zatca`                              | public on the invoice      | masked in settings views                                     |
| Stripe event ids                                 | `stripe_events`                               | none                       | ids + type only; no payload stored                           |
| Card terminal location (ACA-2792 wave h5): Stripe `tml_…` id, the account it is on, the desk's name and country | `terminal_locations` (RLS ENABLE + FORCE, one row per academy) | internal | the address itself is kept by Stripe only; no person; deleted with the tenant |
| Stripe Terminal connection token and a card-present intent's client secret | never stored by `terminal.ts` (the client secret sits on `payment_intents.client_secret` like any intent's) | secret-ish | handed to the staff app's SDK once; never logged, audited or put in the idempotency store; card data never reaches us (it stays inside Stripe Terminal) |
| Invoice payment-link tokens (row 2.59)           | `invoice_pay_links` (global, ids only)        | secret-ish                 | SHA-256 + last 4 only; the URL is returned once at creation and never stored, logged or audited here (a `payment_due` reminder's link, minted by the internal `reminderPayLink`, goes whole into the e-mail and as the target of a notifications short link for SMS / WhatsApp); dead once revoked / expired / the invoice is paid or void; the public view shows amount + academy only |
| Stripe Customer ref per payer × Stripe account (`cus_…`) | `stripe_customers`                     | internal                   | ids only; created by `createCardSetup` on the academy's account |
| Connect OAuth state (one-time nonce, expires 15 min, deleted on use) | `connect_oauth_states` | internal | random nonce + tenant id; the academy's return URL sits in the global `connect_oauth_returns` (nonce → URL only; Stripe redirects to one fixed `<console>/stripe/connect/return`, the Worker forwards to public `GET /commerce/connect/oauth-return`, which 302s there); "I already have a Stripe account" (`StripeConnectClientId`); only the returned `acct_…` is kept, never OAuth tokens |
| Connect account ref + flags (`acct_…`)           | `connect_accounts`                            | internal                   | ids, capability flags, requirement keys — no bank / KYC data |
| Payout bank account: last 4 + bank name, and the payout schedule (R1-17 M2) | none: read from Stripe per request (`retrieveAccount`), returned on `GET …/connect` and `GET …/connect/payouts` | pii (masked bank account) | shown to `finance.manage` only; never stored, never logged, never in the audit or a cache; the endpoints are tagged `financial` (refused in a support session); Stripe gives the last 4 only, no IBAN |
| Connected account + application fee of a direct charge | `payment_intents.account_ref`, `application_fee_minor`, `payment_methods.account_ref` | internal | `acct_…` id and an amount; returned to the payer's device as `stripeAccountId` (the SDK needs it); payouts are ledger rows (`po_…` in the memo) |
| Invoice PDF (payer + athlete names, issuer VAT / CR) | none (rendered per request) | pii | built in memory for the payer, a guardian of the athlete or finance staff; never stored or logged |
| Dispute evidence text (staff-written answer to the bank) | `disputes.evidence[].text`             | internal / may contain PII | sent to Stripe on submit (on the charge's account); never returned to a client or audited |
| Dispute evidence files (receipts, emails, registers) | platform/files `dispute_evidence`; Stripe Files on submit | internal / may contain PII | PDF / JPEG / PNG, ≤ 4.5 MB together, one per Stripe field; bytes read via `fileContent` and uploaded to the charge's account only on submit; `disputes.manage` staff may download |
| Invoice payer note, void reason                  | `invoices.notes`, `invoices.void_reason`      | internal / may contain PII | staff-entered free text                                      |
| **School billing accounts** (ACA-783): legal name, tax number, postal address, the billing contact's name and email (a person at the school, NOT a user), terms; athlete ids with a split; purchase order numbers and limits; the invoices issued to the school and, per split charge, athlete ids with the rule, the charge and the share | `billing_accounts`, `billing_account_athletes`, `purchase_orders`, `school_invoices`, `school_invoice_shares` (RLS ENABLE + FORCE, tenant-wide); a school invoice's snapshot (`invoices.snapshot.payer`: name, address, tax number) and its lines name the pupils it pays for | pii (contact; pupil names on split lines), internal | `finance.manage` staff only (read and write; no family, no operator); audit records ids, counts, amounts and field names only (`billing_account.saved` lists the changed field NAMES, `school_invoice.issued` ids, kind, total and counts), never the name, email or tax number; no logging of them; the contact is kept while the account exists, archiving does not clear it (the school may still be billed for old terms), and everything is hard-deleted with the academy (`erasure.ts`, tenant erasure; the invoice snapshot is cleared as for every invoice); an athlete is only an id, checked against people per write; a split invoice line names the pupil because the school pays for that pupil and must reconcile it, the family's own invoice never names the school |
| Booking funding session facts (kind, programme path, coach / venue ids, start), locked PAYG price + promotion | `booking_fundings` | internal | ids and amounts only (spec 058 E.35 / E.41); reports aggregate them for `entitlements.view`; the per-session CSV carries no names |
| Session-units exceptions (spec 058 E.28 / E.31; billing day 1 `payg_held`, `pack_reversed`) | `entitlement_exceptions` | internal | ids, attendance status codes, occurrence counts, a held session's locked price, a reversed lot's id / invoice id / credit count; the staff resolution reason is audit-mirrored and never reaches the family; the notices (`entitlement-notice`) carry ids, counts and amounts only — never a child's name |
| Extra sessions + parent authorizations (spec 058 E.16) | `extra_sessions`, `extra_authorizations` | internal | ids, amounts, status / flag codes and the consent text version; the staff decision reason is audit-mirrored and never reaches the family; an authorization is only ever recorded before the attendance |
| Deferred revenue lots + postings (spec 058 E.17) | `deferred_revenue_lots`, `deferred_revenue_postings` | internal | ids and integer minor units; append-only |
| Family invoice links (invoice ↔ membership ↔ athlete) | `invoice_memberships` | internal | ids only (spec 058 E.34) |
| Session-lot expiry extensions (freeze / injury pause) | `entitlement_extensions` | internal | reason is a code (`freeze` / `injury`), never a diagnosis; the staff reason text lives in the audit record (spec 058 E.37) |
| Membership freezes (freeze / injury pause per membership and dates) | `membership_freezes` | internal | ids, dates, day count and a kind code (`freeze` / `injury`), never a diagnosis or reason text; append-only; counted for the yearly freeze allowance (ACA-671) |
| ZATCA EGS private key + CSID secret              | `zatca_credentials`                           | secret (sealed AES-256-GCM) | `ZatcaCredentialKey`; never leaves the service unsealed      |
| Signed / cleared invoice XML (seller + payer-free lines) | `zatca_submissions`                    | internal                   | the tax document ZATCA receives; no payer name on B2C        |
| Attendance read model (athlete id × session × month, attended yes/no) | `attendance_marks` | internal | from `attendance.attendance-submitted`; statuses only, no names or notes; feeds plan recommendations (spec 058 E.44, off by default) whose reasons are numbers only |
| Reconciliation runs (`acct_…`, amounts, unmatched `pi_` / `re_` / `po_` refs) | `reconciliation_runs` | internal | ids and amounts only; finance staff see the latest drift on the merchant wallet |
| Account data export part (spec 057 V.30) | `account-export.ts` (`POST /internal/commerce/account-export`) | pii | identity job only; invoices, payments, payment attempts and refunds where the member is the payer; integer minor units; no card brand / last 4, no provider or client secret; nothing stored |
| Offers and fees as public website terms (a label, a share or an amount in minor units, what it applies to, the days it runs; VAT facts as words) | none stored: composed per request from the academy's discounts, plans and camps (`site-offers.ts`, `site-data.ts`, `site-vat.ts`) | public | never a code, a redemption count or a family's price; internal and staff-named discounts reach only callers who may change fees; amounts are integer minor units |
| Queued background-job input (ACA-2467): an opening-balance import's CSV rows (payer names, amounts) and options, the starter's AuthData | `job_inputs` (migration 48, RLS ENABLE + FORCE, tenant from `app.tenant_id`) | pii | the owning job's academy only (its worker runs as the starter); never returned, logged or audited (ids and counts only); deleted when the job completes; after a failure kept (resumable) up to 24 h for \"Try again\", then deleted on a successful retry, the member's Discard or the 24 h purge (hourly `commerce-job-inputs-sweep`, which also takes orphans; `lib/job-inputs.ts`) |

- The processor behind the `PaymentProvider` seam is the platform setting `payments.processor`
  (ACA-1411, `payment-processor.ts`, read by `paymentProviderFor` through `processor-switch.ts`).
  Stripe in every environment. Figentra Pay is refused (validator on write, Stripe on read) until all
  four 17 Nov conditions in `FIGENTRA_PAY_READINESS` are true; only the owner flips them, in a
  reviewed change. `figentra-pay.ts` is the seam and makes no call until Figentra Pay's client exists.
