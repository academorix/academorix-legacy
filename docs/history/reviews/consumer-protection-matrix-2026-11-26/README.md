# Consumer protection per market (UAE, Saudi Arabia): matrix for counsel (DRAFT)

Status: **DRAFT. Not reviewed by counsel. Nothing here is sent anywhere, switched on or changed in
the product.** Prepared on 26 Nov 2026 for ACA-798 (backlog row P39, Audit A Pay) on the CTO's
instruction ("apply all recommendations"). It replaces the open question in spec 058 decision 4
("consumer protection reviewed per market before launch there",
`docs/specs/058-session-entitlements-billing/decisions.md`) with a list counsel can answer line by
line.

**Who the consumer is.** Academorix sells to academies (business customers; Terms v1.0 section 2).
The families who pay an academy for memberships, session packs and one-off items are the
academy's consumers, and the academy is the seller (Terms v1.0: "Nothing in these Terms limits the
rights families have against the Academy under consumer protection law"). The product decides what
an academy *can* set and what it does by default. This matrix asks counsel whether those defaults
and limits are lawful in each market, and which ones must be floors the academy cannot go below.

**Laws we think apply (counsel to confirm or correct; we make no claim on their content).**

- UAE: Federal Decree-Law No. 15 of 2020 on Consumer Protection and its Executive Regulation
  (Cabinet Resolution No. 66 of 2023); Federal Decree-Law No. 14 of 2023 on Modern Technology
  Trading (e-commerce); any emirate-level rules for sports and education providers.
- Saudi Arabia: the E-Commerce Law (Royal Decree No. M/126, 1440H) and its Implementing
  Regulation; Ministry of Commerce rules on refunds and returns; the ZATCA e-invoicing rules for
  what an invoice must show (already built separately, `services/money/commerce/api-zatca.ts`).

## What we ask counsel

For each line below: **confirm** the proposed protective default and floor for that market, or
**change** it (give the number or wording). Where a line says "not built", say whether it must
exist before launch in that market.

## Setting keys: the names in the decision and the names in the code

The decision names three keys. The code already has settings that do the same job under other
names; this pack uses the code's names so every line can be checked. No key is renamed by this
pack.

| Name in the decision | Setting(s) in the code today | Defined in |
| --- | --- | --- |
| `commerce.refunds.windowDays` | `refunds.requestWindowDays` | `services/money/commerce/settings-definitions.ts:321` |
| `commerce.credits.expiryMonths` | `credits.expiryDays` (session packs), `credits.makeUp.expiryDays` (make-up credits); wallet credit has no setting (see C3) | `settings-definitions.ts:421`, `:721` |
| `commerce.cancellation.proRata` | `memberships.cancel.effective`, `memberships.cancel.noticeDays`, `memberships.upgrade.effective`, `billing.prorateFirstPeriod` | `settings-definitions.ts:329`, `:337`, `:348`, `:705` |

All settings are per academy (and may be set per branch through the settings scope); a value
outside the bounds below is refused when saved.

## R. Refunds

| # | Rule | What the code does today | Setting, today's default, bounds | Proposed protective default (both markets unless split) | Counsel: UAE | Counsel: KSA |
| --- | --- | --- | --- | --- | --- | --- |
| R1 | Window for a family to ask for a refund | A family's refund request is refused once more than N days have passed since the invoice was paid (`refundWindowBlocker`, `services/money/commerce/refund-cancel-rules.ts:59`, checked in `refunds.ts:286`). Staff refunds are not limited by the window. A request is not a refund: staff still approve it | `refunds.requestWindowDays`, default **0 = no window** (a request may be made at any time), bounds 0 to 365 | Keep **0** as the default. Floor: an academy may not set a window shorter than the market's statutory minimum (counsel to give it; we suggest 14 days pending advice). Not built: the floor | | |
| R2 | Cooling-off for an online purchase (cancel within N days, money back) | Not built as a right. A family can ask for a refund under R1, and staff decide | none | Proposal: for a purchase paid online by the family (card, Apple Pay, pay link), a cooling-off of the statutory length (we understand 7 days in KSA for e-commerce, with exceptions for services already started; counsel to confirm both markets) during which an unused purchase is refunded in full without staff discretion. Not built | | |
| R3 | Refund of unused prepaid sessions (a pack bought, sessions not used) | No automatic refund. Staff may refund a pack's invoice; the unused units are then taken back in proportion (`entitlements/pack-reversal.ts:17`). Spec 058 sends an unused-credit refund through the existing four-eyes refund flow | `refunds.approvalThresholdMinor` decides when a second approver is needed | Proposal: a family may ask for a refund of unused units at the price paid per unit, through the same request flow; counsel to say whether this is a right (and from when) or a choice for the academy | | |
| R4 | Where refunded money goes | Card payments go back to the card; other money to the family's wallet by default, or cash / bank transfer chosen by staff (`refunds.ts` destination routing). Wallet credit from a refund never expires (`refunds.ts:867`, `:1188`, `expiresOn: null`) | none | Keep: refunded money never expires. Counsel to say whether a family can insist on money back (not wallet credit) in each market | | |
| R5 | A session the academy cancels | Every reservation is released; pay-as-you-go money is given back whatever the policy says; a make-up credit may be added (`academyCancelOutcome`, `packages/academorix/domain/src/commerce/booking-policy.ts`) | policy `academyCancel`, default **make_up** | Keep. Counsel to confirm a make-up credit is enough when the family wants money back instead | | |

## C. Cancellation and pro rata

| # | Rule | What the code does today | Setting, today's default, bounds | Proposed protective default | Counsel: UAE | Counsel: KSA |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | When a family's membership cancel takes effect | Default: at the end of the paid period, with no further bill (`api-billing.ts:509`). With "immediate", the membership ends at once and billing stops, **but no refund of the unused part of the period is made** (`api-billing.ts:529`) | `memberships.cancel.effective`, default **periodEnd**; option `immediate` | Keep **periodEnd** (the family keeps what they paid for). Proposal: if an academy chooses `immediate`, the unused part of the period is refunded pro rata by day. Not built: the pro-rata refund on immediate cancel. Counsel: must it be built before `immediate` may be offered in a market? | | |
| C2 | Notice a family must give to cancel at period end | A cancel less than N days before the period ends is refused for this period (`cancelNoticeBlocker`, `refund-cancel-rules.ts:66`) | `memberships.cancel.noticeDays`, default **0**, bounds 0 to 365 | Keep **0**. Proposal: a ceiling (we suggest 30 days) above which an academy may not set notice. Not built: the ceiling | | |
| C3 | Late cancellation of a booked session | Cancelling within 24 hours of the start, or not coming, forfeits the reserved unit (pay as you go: no refund; never an extra charge). Locked on the booking when it is made (`cancellationOutcome`, `booking-policy.ts`) | `booking.cancelWindowHours`, default **24**, bounds 0 to 168 | Keep 24. Counsel to confirm a forfeit is lawful when disclosed before booking (see N2) | | |
| C4 | Starting part-way through a period | The first, partial period is charged pro rata in price and sessions (`internal.ts:239`, `orders.ts:259`); the invoice line says how it was worked out | `billing.prorateFirstPeriod`, default **true** | Keep **true**. Counsel: may an academy turn it off (charge a full first period)? | | |
| C5 | Changing plan | An upgrade from the desk applies at the next period by default; with "immediate", the rest of the cycle is invoiced pro rata. A downgrade always waits for the next period | `memberships.upgrade.effective`, default **nextPeriod** | Keep | | |
| C6 | Pausing (freeze) | A family may pause for 7 to 60 days, at most 90 days in 12 months, with 2 days' notice; the period end and next bill move out by the paused days (`DEFAULT_FREEZE_POLICY`, `packages/academorix/domain/src/commerce/pricing.ts:179`) | `memberships.freeze.policy` | Keep. Counsel: is a pause right required (for example for illness), or a choice? | | |

## E. Prepaid credit and expiry

| # | Rule | What the code does today | Setting, today's default, bounds | Proposed protective default | Counsel: UAE | Counsel: KSA |
| --- | --- | --- | --- | --- | --- | --- |
| E1 | Session pack expiry | A pack's units are usable for N days from purchase (a pack may set its own); unused units then expire and the money is recognised as breakage (`entitlements/deferred.ts:19`) | `credits.expiryDays`, default **90 days**, bounds 1 to 730 | Proposal: default **365 days**, floor 90 days, and the expiry date shown before purchase and on the invoice (N3). Counsel to confirm the floor, and whether expiry of paid units is allowed at all in each market | | |
| E2 | Make-up credit expiry (given by the academy, not bought) | Expires after N days; 0 = never | `credits.makeUp.expiryDays`, default **90**, bounds 0 to 3650 | Keep 90 (a goodwill credit, not prepaid money). Counsel to confirm | | |
| E3 | Wallet credit (money in the family's wallet) | Credit from a refund, an overpayment or an opening balance never expires. Credit given by staff may carry an expiry date (`wallet.ts:20`); credit from an immediate upgrade expires at the cycle's end (`upgrade.ts:97`) | none | Proposal: money that came from the family never expires (as today); only goodwill credit may. Not built: a rule that refuses an expiry on paid-in credit. Counsel to confirm | | |
| E4 | Warning before expiry | Lots and wallet credit expiring within 7 days are flagged to the family (`EXPIRING_SOON_DAYS`, `entitlements/family.ts:27`; `api-wallets.ts:156`) | none (fixed at 7 days) | Proposal: a notice 30 days and 7 days before expiry, by the family's chosen channel. Not built: the 30-day notice | | |

## N. Mandatory notices

| # | Notice | What the code does today | Setting, today's default | Proposed protective default | Counsel: UAE | Counsel: KSA |
| --- | --- | --- | --- | --- | --- | --- |
| N1 | Refund policy | The academy's own text (en / ar) is printed on its invoice PDF (`pdf-text.ts:27`). It is **not** shown at checkout, and it is empty unless the academy writes one | `documents.policies.refund`, default **empty** | Proposal: a standard refund text that states R1 to R5 as configured, shown at checkout and on the invoice when the academy has written none. Not built. Counsel to supply or approve the wording per market | | |
| N2 | Cancellation and forfeit terms before a booking or purchase | The cancellation deadline is shown on each live reservation (`entitlements/family.ts:18`); there is no consent step at purchase | `booking.cancelWindowHours` | Proposal: the late-cancel and no-show rule, notice days and pack expiry shown on the checkout sheet before paying. Not built | | |
| N3 | Expiry date of what is bought | Shown on the family's lots and wallet once bought; not on the invoice line | none | Proposal: printed on the invoice line and the checkout sheet. Not built | | |
| N4 | Before an automatic card charge | A reminder N days before the first autopay charge (`payments.dunning.policy` `autopayNoticeDays`, default 3, bounds 1 to 14) | `payments.dunning.policy` | Counsel: is 3 days enough, and must every renewal (not only the first) be announced? | | |
| N5 | Reminders and late fees | Reminders 3 days before, on, 3 and 7 days after the due date; a 7-day grace before suspension (`DEFAULT_DUNNING_POLICY`, `pricing.ts:311`). Late fees are off by default | `payments.dunning.policy`; `invoicing.lateFee.mode`, default **off** | Keep late fees off by default. Counsel: are late fees allowed for consumers, and with what cap and notice? | | |
| N6 | Language and price display | Invoices are issued in English or Arabic; amounts in minor units shown with VAT (AE 5 %, SA 15 %); the Saudi invoice follows ZATCA | `currency.default`, issuing entity tax settings | Counsel: must the checkout and every notice above be in Arabic as well, and must prices be shown VAT-inclusive everywhere? | | |

## What the product does not hold today (say so, or change the defaults)

- No floor or ceiling is enforced per market: an academy can set a short refund window (R1), a
  long cancellation notice (C2) or a 1-day pack expiry (E1) today.
- No cooling-off right (R2), no pro-rata refund on immediate cancel (C1), no 30-day expiry warning
  (E4), no checkout disclosure (N1 to N3).
- The settings do not know which market an academy sells in; a per-market floor would read the
  issuing entity's country (as tax does) and is not built.

**After counsel answers** (not done by this pack): each confirmed floor or ceiling becomes a
validation in `settings-definitions.ts` keyed on the issuing entity's country, each "not built"
line counsel marks as required becomes a backlog row before launch in that market, and the
standard texts go into the catalog in en, ar and ru.
