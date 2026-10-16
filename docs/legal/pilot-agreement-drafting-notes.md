# Pilot agreement — drafting notes (internal, never sent to an academy)

For `docs/legal/pilot-agreement.md` v1.1. Row 1.10 of `REMAINING-TASKS.md`. Claude drafted; the owner decides the
open points below and a UAE lawyer (row 1.9) reviews the text before the first academy signs. This is a draft, not
legal advice.

## What changed from v1.0

| Clause | Change | Why |
|---|---|---|
| Header | v1.1, "pending lawyer review", supersedes v1.0 | v1.0 is not rewritten silently |
| 2.4 | New: the 90-day pilot starts on the Start Date even if the offer ends sooner | Pilot length and offer window are separate |
| 4.1 | Cap of 10 explained: counted by countersignature order, place confirmed in writing, no countersigning after the tenth | Owner decision 10 (`docs/runbooks/owner-decisions-2026-10-11.md`) |
| 4.2 | New: **offer end date**, "or the tenth place, whichever comes first"; a countersigned Academy keeps its terms past that date | Owner decision 10: offer ends 2026-12-31 or at 10 academies |
| 4.4 | Founding price now **named in the Founding Terms** (plan, price, lock period), 30-day Subscription Window kept, what happens after the lock and after the window | v1.0 said "as published on the Start Date, less a discount confirmed in writing": vague and unenforceable |
| 4.5 | New: Founding Terms prevail over website / sales material; prices exclude VAT where the law requires it | Removes the pitch / pricing-page conflict (below) |
| 7 | Logo and quote consent split into two separate tick boxes, default no consent, not a condition of the pilot; credit form for quotes; children's data never covered; withdrawal in 14 days | The row asks for logo / quote consent |
| New table | "Founding Terms" (Offer End Date, plan, price, lock period, window, place) before the signature block | One place to fill in per academy |
| Signature block | "Founding place" moved into the Founding Terms; quote consent tick box added | |

## Open points for the owner (the template cannot fill these)

1. **Founding price and lock period.** The repo holds two answers and they disagree:
   - `docs/legal/pilot-agreement.md` v1.0 (4 Oct 2026): Pro plan, price locked **24 months**, no number.
   - `apps/pitch/public/index.html` and the console sign-in panel (`auth.offer.founding.*`): Pro at **AED 249 a month,
     locked 12 months**, "approved by the owner on 2026-10-04", for "the first 10 academies live by day 90".
   - `packages/academorix/domain/src/academy-plans.ts` lists Pro at AED 449 a month and Starter at AED 249 a month.
   Write the real plan, price and lock period into the Founding Terms of each copy, and make the pitch, the console
   panel and the pricing page say the same. Claude has not chosen a number.
2. **Offer End Date.** Owner decision 10 says 2026-12-31. Confirm that date goes into the Founding Terms. The template
   reads "offer ends" as the last day Academorix countersigns, not the last day of a pilot. Confirm that reading. The
   pitch's "live by day 90" wording is a different test and should be dropped or added to clause 4.
3. **Referral.** Owner decision 10 also grants a referral reward (one month free for both academies after the referee's
   first paid month). The row does not ask for it, so v1.1 has no referral clause. Say if it belongs here.
4. **Subscription Window.** The 30-day post-pilot window is kept from v1.0 as the "expiry" of the founding price.
   Confirm that is the expiry you meant besides the offer end date.

## Open points for the lawyer (row 1.9)

- Clause 6.3 says Academorix does not use the Academy's data to train AI models. The AI engine runs on Bedrock in
  eu-west-1 (owner decision 13, `docs/AI.md`). Confirm the sentence is true of the provider terms.
- Clause 9.1 deletes data within 30 days after the pilot ends, which is the same 30 days as the Subscription Window.
  An academy that subscribes late in the window could find its data gone. Consider deleting 30 days after the window
  closes instead.
- Governing law (Ras Al Khaimah, clause 11.3), liability cap (AED 10,000, clause 10.2), two-year confidentiality
  (clause 8), the 14-day consent withdrawal period (clause 7.4) and the placing of "Pilot" under the DPA at
  academorix.com/legal/dpa.
- Whether an Arabic copy is needed for signature (clause 11.4 says English prevails).
- The agreement cites academorix.com/pricing, academorix.com/legal and academorix.com/legal/dpa. Make sure those pages
  are live before the first signature (row 1.9).

## How to issue it (per academy)

1. Copy `pilot-agreement.md` outside the repo (a per-academy copy holds a real name and signatory, so it never goes in git).
2. Fill the Founding Terms and the Start Date.
3. The Academy fills its side and ticks the consent boxes itself. An unticked box means no consent.
4. The Manager countersigns, then confirms the place number (1–10) in writing. Keep the signed copy with the corporate records.
