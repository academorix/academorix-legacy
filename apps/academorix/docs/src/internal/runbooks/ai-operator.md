# AI operator runbook: credits, switches, feedback review, pause

**DRAFT for the owner's review (2026-11-12).** Scope document 12 in
`cbc6fc6270:docs/plans/ai-full-scope-2026-11-11.md` section 10 (operator half; the support playbook is a separate
draft). Use it with `apps/academorix/docs/src/internal/runbooks/ai-incidents.md` (harmful output, data exposure, provider outage).
Names only; no secret values.

Related: `apps/academorix/docs/src/internal/adr/0038-ai-credits-ledger.md`, `services/platform/ai/README.md` "Credits ledger",
`apps/academorix/docs/src/internal/standards/ai.md` §4.5.

## 1. Who does what

| Role | Does |
| --- | --- |
| Platform Operator (operator app, second factor) | Reads AI spend and feedback, switches AI features off or on, turns token-priced credits on for one academy or globally |
| Support (inside a spec-046 support session) | Reads one academy's rated-down AI answers with their text, when the academy granted access |
| Owner | Sets plan allowances and top-up prices, approves the global switch to token-priced credits, signs off price table changes |
| Academy owner or admin | Sets the academy's monthly cap and member caps (Settings → AI), buys top-ups (Billing) |

## 2. Credits in one paragraph

One credit is US$0.01 of provider cost at list price (after the 1.1× US multiplier). Each question is
charged `max(1, round(cost / 10,000))` credits, spread over its steps' `ai_usage` rows; errors, held
drafts and Stop are free. Before a question starts, the engine checks, in order: the member's cap, the
academy's own monthly cap, the plan allowance, then purchased top-ups. All figures come from the
append-only ledger; nothing is a stored balance.

## 3. Turning token-priced credits on

`ai.credits.tokenPriced` is off in development, staging and production. Off, the old count (one credit
per answer) is the gate; the cost and credit columns are already written on every row.

1. Pick one pilot academy. Operator app → the academy's page → "Feature flags for this academy" →
   `ai.credits.tokenPriced` on, with a reason.
2. Watch **AI spend** for that academy for a week: credits per month against provider cost (credits ×
   US$0.01 should sit just above provider cost, because of rounding up to 1 credit per question).
3. Check that nobody hit a pause they should not have (support tickets, `resource_exhausted` in the
   logs with "AI credits").
4. With the owner's approval, set it on globally (Feature flags → `ai.credits.tokenPriced` → On).
5. To go back: set the override back to the default. The old count takes over at once; nothing is lost.

## 4. Pause: what people see and what to do

| Message | Cause | Who fixes it |
| --- | --- | --- |
| "You've used your N AI credits for this month. They reset on 1 December 2026." | The member's own cap | An owner or admin raises that member's cap (Settings → AI → Academy AI credits → Change limit) or the academy's member cap setting |
| "This academy reached its own AI credit limit for this month…" | The academy's monthly cap | An owner or admin raises it in Settings → AI |
| "This academy's AI credits for this month are used up… an owner can add credits in Billing." | Plan allowance and top-ups are used up | An owner buys a top-up in Billing; credits also reset on the 1st (00:00 UTC) |
| "AI provider … is not configured" / "AI model … is not configured: it has no price yet" | A provider secret is missing, or the model id is not in the price table | Owner sets the secret; an engineer adds the model to `services/platform/ai/src/modules/ai/functions/prices.function.ts` with a new `priceVersion` |

Top-ups never lift a member cap or the academy's own cap. Support never adds credits by hand: there is
no write path for that, by design.

Alerts: owners and admins who can edit academy settings or billing get one in-app notification and one
email at 80% and at 100% of the month's credits (the smaller of the academy cap and the plan allowance),
once per month each, never by push. If an academy says it never got one, check the notification
delivery log (Settings → Notifications → Delivery log) for `account.ai_credits_low` /
`account.ai_credits_used_up`.

## 5. AI spend (operator app → Academorix AI → AI spend)

Per academy and month: credits charged, provider cost (US$, every call including errors and stops) and
model calls. Use it to:

- spot an academy whose provider cost is far above its credits × US$0.01 (many errors or stops: check
  the provider status and the AI incident runbook);
- size plan allowances before the owner sets them;
- confirm a price table change (the cost per credit moves the day the new `priceVersion` ships).

## 6. Switching one AI feature off

Operator app → Feature flags → **AI features**. Each capability shows "Running" or "Switched off";
"Switch off" needs a reason and takes effect on the next call, for every academy. A switched-off
capability answers "Academorix AI is not available right now" and charges nothing. `coach` covers every
`coach.*` capability. An academy can switch more off for itself through its tenant override
(`ai.capabilities.off`, operator only). To switch everything off, use the kill switch `ai.engine`
(`ai-incidents.md` §2) instead.

When to use it: one feature produces wrong or harmful output (then follow `ai-incidents.md` §3), its
model is failing, or its cost runs away.

## 7. Feedback review (operator app → Academorix AI → AI feedback)

Per capability, model and price table: answers, drafts the checks held, thumbs up ("useful"), thumbs
down, and the reasons given (wrong · not needed · tone), over 7, 30 or 90 days. Counts only, across
academies: no academy, person, draft text or note is shown here.

Weekly, the prompt owner:

1. Sorts by "Rated down" and looks at the top three rows.
2. A high "wrong" share on one model after a model or price table change: compare with the previous
   `priceVersion` row; consider routing back (`ai.routing.smallModel` off) while the eval set is checked.
3. A high "tone" share: review the capability's instructions against the voice guide; add the case to
   the eval set.
4. To read the actual answers, support opens a spec-046 support session for an academy that granted
   access; inside the session the same view lists that academy's rated-down answers with their text and
   the person's note. Each such read is audited (`ai_feedback.reviewed`). Never copy draft text or notes
   out of the session; describe the pattern in the prompt change instead.

## 8. Price table changes

`services/platform/ai/src/modules/ai/functions/prices.function.ts` holds list prices per model id with a `priceVersion` and the source
date. A change ships as a new version (never edit an old one); rows keep the version they were charged
with. Owner sign-off: the prices and the 1.1× US multiplier against the provider's published price page.
