# Academorix pricing — one page

Prices from 2026-11-15 (owner decisions D1–D29; Gulf currencies confirmed 2026-11-14). Source: price book version 4 (`price-books.ts`)
and `ACADEMY_PLANS` in `@academorix/domain`, and the pricing page. Prices exclude VAT; VAT is added where the law
requires it (the VAT ruling, owner 29 Nov 2026, ACA-2812). SAR uses the AED digits.

**Rule for quoting:** quote only what an academy can get today (the first table). Everything under
"Coming" is decided but not on sale yet: say "coming soon" and never quote its price.

## Plans (per academy, per month) — on sale today

| | Starter | Pro (most popular) | Business | Enterprise |
| --- | --- | --- | --- | --- |
| Monthly billing | AED 249 · SAR 249 · USD 70 | AED 449 · SAR 449 · USD 126 | AED 1,099 · SAR 1,099 · USD 309 | from AED 3,299 · SAR 3,299 · USD 926 |
| Yearly billing, per month | AED 207 · USD 59 | AED 374 · USD 105 | AED 915 · USD 257 | agreed with you |
| Athletes included | 50 | 200 | 750 | 2,000 |
| Branches | 1 | 2 | 5 | unlimited |
| Staff logins (the owner counts) | 5 | 15 | unlimited | unlimited |
| Storage | 20 GB | 100 GB | 200 GB | 500 GB |
| Own domain for sign-up (after the trial) | — | yes | yes | yes |
| AI (Sidekick) credits a month, beta | 500 | 1,000 | 2,000 | 6,000 |
| Video analysis, footage hours a month, beta | 2 | 4 | 8 | 24 |
| Online payment fee (Academorix Pay) | 1.5 % | 1 % | 0.75 % | 0.5 % |
| Support | Email | Email & chat | Priority | Dedicated |
| Minimum term | monthly | monthly | monthly | 12 months |

- Qatar, Kuwait, Bahrain and Oman (confirmed by the owner, 2026-11-14): Business QAR 1,099,
  KWD 92, BHD 113, OMR 115; Enterprise from QAR 3,299, KWD 280, BHD 340, OMR 350; Starter and Pro
  unchanged (QAR 249 / 449, KWD 21 / 38, BHD 25 / 46, OMR 26 / 47). Countries outside the Gulf and
  the lower-price markets are billed in USD.
- A Business academy that subscribed before 15 November 2026 keeps AED 799 a month **while it stays
  on Business**; choosing another plan, or subscribing again after cancelling, is today's price.
- On a paid plan nothing stops when an academy passes its plan's athletes; extra athletes are not
  billed yet. The free trial stops at 200 athletes.
- Card processing fees charged by the payment provider apply on top of the Academorix payment fee.
  The academy is the merchant for its own family payments. When an academy refunds a family, the
  matching part of the Academorix fee is refunded.

## In every plan

Schedule & attendance · family, coach & athlete apps · guardian safety & safe pickup · guardians see
who opened their child's record · online payments & invoices · player cards · notifications ·
memberships & payment plans · Coach Studio (tactics) · the academy's crest & colours in the apps ·
e-signatures for consents and pickup · AI assistants (beta) · Planner (included at no extra charge, no
separate price; CTO ruling 2 Dec 2026, ACA-1334). Families never pay to use the apps.

## What each step up adds

- **Pro:** trials, leads & waitlist · private sessions · full reports · own domain for sign-up.
- **Business:** multi-branch & regions · finance, expenses & payroll · safeguarding case management
  & full access log · API & integrations · reports with export · priority support.
- **Enterprise:** single sign-on · choice of data location · SLA & dedicated manager · guided
  onboarding · Footbar & wearables · custom reports · 12-month agreement.

## Coming — decided, not on sale yet (do not quote a price)

Extra athletes · extra branches and academies · white label · own email sender · own WhatsApp
number · live streaming (needs its DPIA first) · branded store app · premium support · guided
onboarding outside Enterprise · payroll on Starter and Pro · wearables outside Enterprise ·
identity and background checks · usage allowances for SMS, WhatsApp and bulk email, with usage
packs. The decided prices are held in `pricing-catalogue.ts` and shown in Ops → Prices; they are
published before each goes on sale.

## Getting started

- **15-day free trial** of every Pro feature, no card. Own domains connect once a plan is chosen.
  After the trial the academy is read-only until a plan is chosen — nothing is deleted.
- No setup fee on any plan. Monthly plans cancel any time.
- **Founding Academy programme** (pilot agreement v1.7, `apps/academorix/docs/src/internal/policies/legal/pilot-agreement.md`): at most
  10 academies, by invitation only. Each gets **12 months of Pro free** from its Start Date, with AI
  in a monthly allowance at no charge; the first 90 days are the feedback period (a call every two
  weeks), inside the 12 months. Then Pro continues at the list price on this page, with at least
  30 days' written notice before the first charge, or the academy leaves and nothing is charged. No
  read-only period: on leaving, the academy can ask for an export of its data within 30 days.
- **Referral:** when an academy refers another that becomes a paying customer, both get one month
  of their plan free after the referred academy's first paid month (pilot agreement clause 4.7).

Questions or a quote: hello@academorix.com
