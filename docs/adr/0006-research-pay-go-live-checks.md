# Academorix Pay: the go-live checks, researched (companion to ADR 0006)

| | |
| --- | --- |
| Who reviews it | 1. The owner's Stripe contact (or Stripe support, from the Figentra platform account): the "Confirm with Stripe" lines. 2. The owner: the answers, the fee decision record, and the "TO CONFIRM (owner)" lines. |
| What we need back | For each "Confirm with Stripe" line: Stripe's answer in writing (an email or a support ticket reply), pasted under the line with its date. From the owner: "OK" on each answer and on the fee text in ADR 0006. |
| By when | TO SET |
| Linear | ACA-796 (row P38, 8.19; duplicate ACA-308) |
| Decision record | [ADR 0006](0006-academorix-pay-and-subscription-billing.md), section "Open owner checks" |

This is a research note, not legal or tax advice. Every answer below comes from a public Stripe page, read on
**26 Nov 2026**, with its link. Where a public page says nothing, the line says "Confirm with Stripe". Nothing in the
code changes because of this note.

## What our code does today (the facts the questions are asked against)

- **Platform.** One Stripe platform account, owned by Figentra Technologies FZ-LLC, a UAE company
  (`docs/legal/company-facts.md`; ADR 0046 "Stripe is one platform account").
- **Funds flow.** Direct charges on the academy's connected account, `application_fee_amount` = the plan's fee
  (ADR 0006 decision 1; `chargeAccount` in `services/money/commerce/api-connect.ts`).
- **Account settings.** `controller.fees.payer = account`, `controller.losses.payments = stripe`,
  `controller.requirement_collection = stripe`, `controller.stripe_dashboard.type = full` (ADR 0006 decision 2).
- **Payment methods.** The intent asks for `automatic_payment_methods[enabled]=true`
  (`services/money/commerce/stripe.ts`), so the methods shown come from Stripe's settings, not from our code.
- **Countries.** Card payments are offered only where `CONNECT_COUNTRIES` allows: today `["AE"]`
  (`packages/academorix/domain/src/commerce/connect-countries.ts`, last checked 12 Nov 2026). An academy may sign up in
  AE, SA, BH, KW, OM or QA (`isSignupCountry`); outside AE it records cash and bank transfers only, and the console says so
  (`error.commerce.connectCountryUnavailable`).
- **Our fee.** Per plan, from `ACADEMY_PLANS[plan].payFeeBps` (`packages/academorix/domain/src/academy-plans.ts`):
  Starter 150 bps (1.5 %), Pro 100 (1 %), Business 75 (0.75 %), Enterprise 50 (0.5 %). A trial pays Pro's rate
  (`TRIAL_PLAN = "pro"`). Read-only, an unknown plan or no plan record pays Starter's (`payFeeBpsFor`). The contract floor
  for Enterprise is 40 bps (`PAY_FEE_CONTRACT_FLOOR_BPS`), but no per-academy contract rate is stored or charged yet.
- **What the academy is told.** The console says Stripe takes "its card processing fee" and Academorix Pay keeps
  `{fee}` (`console.pay.fees.helper`, `console.settings.connect.sellerBody`). It prints no Stripe number. The Terms say
  card processing fees "are shown before you switch payments on" (`docs/legal/v1.0`, the generated
  `legal-v1.generated.ts`). The website says families pay "by card, Apple Pay or Google Pay".

## The four questions

### 1. Stripe's UAE card rates (for the academy-facing copy)

**Answer from the public page** ([stripe.com/ae/pricing](https://stripe.com/ae/pricing), read 26 Nov 2026, standard pricing):

| Item | Stripe's UAE standard rate |
| --- | --- |
| Domestic cards | 2.9 % + AED 1.00 per successful card payment |
| Cards issued outside the UAE | + 1 % |
| Currency conversion needed | + 1 % |
| Dispute received | AED 60.00 per dispute |
| Dispute countered (responded to by hand) | AED 60.00, returned if the dispute is won |
| Dispute appealed | AED 60.00, not returned |
| Refunds | No fee for card refunds; the original processing fee is not returned |
| Connect | "Stripe handles pricing for your users": included at no extra charge. 0.25 % is the starting fee only for platforms that set their own pricing |

**Payment methods for a UAE Stripe account**
([Stripe support: payment methods in the UAE](https://support.stripe.com/questions/which-payments-methods-and-products-are-available-in-the-uae),
read 26 Nov 2026): Visa, Mastercard, Apple Pay, Google Pay, Link.
**American Express is not accepted** by Stripe accounts in the UAE
([supported card brands](https://docs.stripe.com/payments/cards/supported-card-brands): "All countries except Brazil,
Malaysia, Thailand, and the United Arab Emirates"). Our website names card, Apple Pay and Google Pay only, which matches.
No surface we checked names American Express.

**How it applies to us.** With `fees.payer = account`, the academy pays Stripe's processing and dispute fees from its
own balance (ADR 0006 decision 2; [fee payer behaviour](https://docs.stripe.com/connect/direct-charges-fee-payer-behavior)).
So the rates above are the academy's costs, on top of our plan fee.

**Proposed academy-facing sentence** (for the owner; no copy is changed by this note):

> Stripe charges your academy its standard UAE rate for each card payment: 2.9 % + AED 1 for UAE cards, plus 1 % for
> cards issued outside the UAE and 1 % when a currency is converted. A dispute costs AED 60. See
> stripe.com/ae/pricing. Academorix Pay's fee for your plan is on top: {fee}.

- **Confirm with Stripe:** that with `controller.fees.payer = account` on direct charges, the academy is billed
  Stripe's standard UAE rates above and the platform pays no Connect fee (no 0.25 %, no per-account or payout fee).
- **Confirm with Stripe:** whether an academy with its own negotiated Stripe pricing keeps it when it connects
  through our platform.
- **TO CONFIRM (owner):** print the numbers in the console (they would need updating when Stripe changes them) or
  link to stripe.com/ae/pricing only. The Terms promise the fees "are shown before you switch payments on"; today the
  console names the fee but not the number.

### 2. Saudi Arabia: connected-account support with our `controller` settings

**Answer from the public pages: not available today.**

- [stripe.com/global](https://stripe.com/global) (read 26 Nov 2026) lists the United Arab Emirates. It does not list
  Saudi Arabia, Bahrain, Kuwait, Oman or Qatar, as available or in preview.
- Stripe's Connect requirements data for a **UAE platform**
  ([required verification information](https://docs.stripe.com/connect/required-verification-information), the
  platform-country selector for AE, read 26 Nov 2026) lists 41 connected-account countries. AE is one of them. SA and BH
  are not.
- [Cross-border payouts](https://docs.stripe.com/connect/cross-border-payouts) are self-serve only for platforms in the
  US, UK, EEA, Canada or Switzerland, paying accounts in those regions. It would not help a UAE platform reach a Saudi
  academy, and it does not support direct charges.

**What our code does:** already right. `CONNECT_COUNTRIES = ["AE"]`, so a Saudi academy records cash and bank
transfers only.

- **Confirm with Stripe:** is there a beta, an invite-only programme or a date for Saudi connected accounts (or for
  Saudi businesses on Stripe at all)?

### 3. Bahrain: connected-account support with our `controller` settings

**Answer from the public pages: not available today.** Same sources as question 2: Bahrain is not on stripe.com/global
and not in the UAE platform's connected-account list. (Stripe's Global Payouts product sends money *to* recipients
in other countries. It is not a connected account that takes card payments, so it does not answer this question.)

**What our code does:** already right (`CONNECT_COUNTRIES = ["AE"]`).

- **Confirm with Stripe:** a beta, invite-only programme or date for Bahrain.

### 4. mada (Saudi Arabia) and Benefit (Bahrain) as payment methods on the academy's account

**Answer from the public pages: neither is offered.**

- mada is not in Stripe's [supported card brands](https://docs.stripe.com/payments/cards/supported-card-brands) table
  and not in the [payment method support](https://docs.stripe.com/payments/payment-methods/payment-method-support)
  tables (read 26 Nov 2026).
- Benefit / BenefitPay is not in the payment method support tables either.
- A family in Saudi Arabia or Bahrain can still pay a UAE academy with a Visa or Mastercard card. It counts as a card
  issued outside the UAE (+ 1 %).
- **Confirm with Stripe:** a mada card that is co-badged with Visa or Mastercard: does it go through on the Visa or
  Mastercard network on a UAE account, and does 3D Secure work for it?
- **Confirm with Stripe:** any plan to add mada or Benefit.
- **TO CONFIRM (owner):** if a Saudi or Bahraini launch needs mada or Benefit before Stripe offers them, that means a
  second payment provider. That is a new vendor and a new ADR, not part of this note.

## A finding the questions did not ask: the UAE platform shape

Stripe's support article
[Connect availability in the UAE](https://support.stripe.com/questions/connect-availability-in-the-uae) (read
26 Nov 2026, no "last updated" date shown) describes two setups:

| Setup | What the article says |
| --- | --- |
| A platform outside the UAE with UAE connected accounts | Direct charges, or destination charges with `on_behalf_of`. Stripe collects the fees and is liable for losses an account can't repay. Connected accounts use the Stripe Dashboard. |
| **A UAE platform with UAE connected accounts (our case)** | "Custom connected accounts based in the UAE", with destination charges and separate charges and transfers. Destination charges with `on_behalf_of` are "not yet supported for UAE platforms". The platform cannot be the party liable for losses. |

Our reading is that the article may not allow **direct charges on full-Dashboard accounts** for a UAE platform. That
is exactly what ADR 0006 chose. The Connect requirements data for an AE platform and an AE account
([required verification information](https://docs.stripe.com/connect/required-verification-information)) lists the
`full`, `express` and `none` Dashboard types, so the two Stripe sources do not agree.

The same article says connected accounts must be businesses with a valid UAE trade licence: sole establishments,
free zone establishments, LLCs, free zone LLCs, or branches of these. Individuals without a licence are not supported.

- **Confirm with Stripe (most important):** can a UAE platform (Figentra Technologies FZ-LLC) create UAE connected accounts
  with `controller.stripe_dashboard.type = full`, `fees.payer = account`, `losses.payments = stripe` and
  `requirement_collection = stripe`, and take **direct charges** on them with an `application_fee_amount`? If not, which
  setup does Stripe offer a UAE platform for an academy that must be the merchant of record?
- **TO CONFIRM (owner):** does every pilot academy hold a UAE trade licence in one of the forms above? A coach trading
  as an individual cannot connect Stripe.
- If Stripe says no: ADR 0006's revival trigger applies ("Connect with these controller settings is not available").
  Nothing is built before that answer.

## The fee decision record

The code is the truth: **a per-plan fee**, not 1.5 % flat. ADR 0006 is updated in the same change as this note:

- the status line records the 26 Nov 2026 amendment (per-plan fee);
- decision 1 states Enterprise at 50 bps (0.5 %, owner decision D23, 15 Nov 2026), not 75;
- the "Consequences" line that said "the code charges 1.5 % for every plan" is replaced;
- "Open owner checks" points here.

Two gaps stay open for the owner:

- **TO CONFIRM (owner):** the Terms (`docs/legal/v1.0`) say Enterprise pays "the rate agreed in the Order Form", and
  the pricing page says 0.5 %. The code charges every Enterprise academy 0.5 %. It has no per-academy contract rate, only
  the 0.4 % floor constant. Is 0.5 % for every Enterprise academy right until a contract rate is built?
- **TO CONFIRM (owner):** a trial pays Pro's 1 %, not Starter's 1.5 %. This is what the code does, and pricing should
  say the same.

## Sign-off

| Line | Answer | Who | Date |
| --- | --- | --- | --- |
| Q1 fee payer and Connect fee | | Stripe | |
| Q1 negotiated pricing kept | | Stripe | |
| Q1 numbers in the console or a link | | Owner | |
| Q2 Saudi Arabia | | Stripe | |
| Q3 Bahrain | | Stripe | |
| Q4 co-badged mada | | Stripe | |
| Q4 mada / Benefit plans | | Stripe | |
| UAE platform shape (direct charges, full Dashboard) | | Stripe | |
| Trade licence for every pilot academy | | Owner | |
| Enterprise rate until a contract rate exists | | Owner | |
| Fee text in ADR 0006 | | Owner | |
