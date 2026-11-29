# AI credits — proposal (draft for the owner)

Status: **accepted by the owner 2026-11-12** (AI-OWNER-DECISIONS items 3 and 7), with one change: the
flat 1,000-credit allowance is replaced by per-plan **Sidekick** allowances, and a second allowance,
**Video Analytics**, is metered in videos. Built on branch `backlog/ai-w2-allowances` (wave 2, lane
"allowances"); every switch is still off. Scope item 5 in `docs/plans/ai-full-scope-2026-11-11.md`
§10. The sections below are the proposal as drafted; §0 records what was accepted and built.

## 0. Accepted and built (2026-11-12)

| Setting | Accepted | Where in code | Switch (off everywhere) |
| --- | --- | --- | --- |
| Sidekick credits a month | Trial 300, Starter 500, Pro 1,000, Business 3,000, Enterprise 10,000 (an operator can raise one academy's figure) | `academy-plans.ts` `AI_TOKEN_CREDITS_PER_MONTH`, `AI_TRIAL_TOKEN_CREDITS`, `aiTokenCreditAllowance(plan, status)`; `ai.credits.contractAllowance` (number, 0 = the plan's) | `ai.credits.tokenPriced` |
| Video Analytics a month | Trial 1, Starter 1, Pro 2, Business 6, Enterprise 20 (operator can raise); one video = up to 120 minutes, longer counts `ceil(minutes / 120)` | `VIDEO_ANALYSES_PER_MONTH`, `VIDEO_TRIAL_ANALYSES`, `videoUnitsFor`; `ai.video.contractAllowance` | `ai.video.allowance` |
| Video pool | Reserved when a job is accepted, settled when it finishes, given back when it fails or is cancelled; academy cap (`billing.credits.video.academyCap`) → plan videos → packs, oldest first; idempotent per job | `services/platform/ai/video-allowance.ts`, `video-pool.ts`, ai migration 7 `ai_video_usage`; tenancy `video-top-ups.ts`, tenancy migration 42 | `ai.video.allowance` |
| Member cap | 150 a month, owners can change it (as built in s2) | `ai.credits.memberCap` | `ai.credits.tokenPriced` |
| Alerts | 80% and 100%, per allowance, in-app + email to owners / admins, numbers only, never push | `ledger.ts` `alertPool`; `ai_credit_alerts.pool`; `account.ai_video_low` / `account.ai_video_used_up` | each pool's switch |
| Sidekick packs | 500 / 2,000 / 10,000 credits at AED 49 / 169 / 699, SAR 49 / 169 / 699, USD 13 / 46 / 189, valid 12 months | `ai-top-ups.ts` `SIDEKICK_PACKS` | `billing.packs.sidekick` (and `ai.credits.tokenPriced`) |
| Video packs | 1 / 5 / 20 videos at AED 29 / 119 / 399, SAR the same, USD 8 / 32 / 109, valid 12 months | `VIDEO_PACKS`; `POST /tenancy/billing/video-top-up` | `billing.packs.video` |
| Old answer packs | Convert once at 2.5 credits per answer left, the first time token pricing reads them | tenancy `convertAnswerPacks` (tenancy migration 42 keeps the old numbers) | `ai.credits.tokenPriced` |
| Roll-over | None; both reset at 00:00 UTC on the 1st | — | — |
| Where it shows | Settings → AI (console and mobile): two meters, "Sidekick" and "Video Analytics", with used / allowance / packs and both pack lists (mobile shows pack sizes only; packs are bought in the console); the pricing page comparison | `ai-allowances-card.tsx`, `apps/mobile/app/ai/usage.tsx`, `GET /ai/allowances`; `apps/web/.../docs/pricing.ts` | the pool switches |

No live payment provider setting changes: packs are priced inline on the Checkout line, as the
existing AI packs are.

Sources: `services/platform/ai` (`api.ts`, `usage-fold.ts`, `step.ts`, `retention.ts`, `entities.ts`),
`packages/academorix/domain/src/academy-plans.ts`, `ai-top-ups.ts`, `organization-billing.ts`,
`docs/standards/AI.md` §2.12, §3 and §4, and the Claude API price list (cached 2026-11-03).

## 1. Summary

- **One credit is about US$0.01 of provider cost**, at list price, including the 1.1x price for
  inference in the United States. People only ever see credits, never dollars.
- Credits are worked out on the server from the tokens each model call really used. A question that
  routes to a smaller model costs fewer credits.
- **Allowance [default]:** 1,000 credits per academy per month, set by the operator per plan; an
  optional cap of 150 credits per member per month, set by the academy's owners. Both reset at
  00:00 UTC on the 1st, like the counters today.
- Owners get an alert at **80%** and at **100%**. At 100% AI pauses with a clear message until the
  reset or until credits are added. Everything else in the product keeps working.
- Top-ups exist in the code today. Their prices are the owner's decision (section 7).

## 2. What the code does today

| Part | Today | Where |
| --- | --- | --- |
| Unit | **One credit = one answer.** A one-shot call (`step` null) or the first step of a tool loop (`step` 1) is one credit; later steps of the same question cost nothing more | `usage-fold.ts` `countsAsCredit`, `CREDIT_ROWS` |
| What is counted | `ai_usage` rows with `outcome = 'ok'` since the 1st of the month (UTC) | `api.ts` `admit` |
| Order of checks | the academy's own `monthlyCap` (top-ups never lift it) → the plan allowance → purchased top-ups | `api.ts` `creditSource` |
| Plan allowance | `aiCreditsPerMonth`: Starter 100, Pro 500, Business 2,000, Enterprise unlimited; a trial runs on Pro | `academy-plans.ts` |
| Organization pool | an organization's plan allowance is shared by its academies; each academy may have a cap (`billing.credits.ai.academyCap`) | `organization-billing.ts` `creditRoom` |
| Top-ups | packs of 100 / 500 / 2,000 credits, valid 12 months, spent oldest-first after the allowance | `ai-top-ups.ts`, `tenancy/ai-top-ups.ts` |
| Per question | at most 6 steps and 60,000 tokens (`ai.agent.turnTokenCap`) | `step.ts`, `step-call.ts` |
| Rate limits | 20 questions a minute per member; 600 model calls an hour per academy | `api.ts` `USER_RULE`, `TENANT_RULE` |
| Stored per call | tokens in and out, cache read and write tokens, server tool uses (web searches), model, capability, outcome | `entities.ts` `AiUsageRow` |
| Not stored | the cost of a call | — |
| Settings → AI | "calls" this month (credits), tokens, calls by capability | `api.ts` `settingsWire` |
| Refusal at the limit | `resource_exhausted`, "This academy has used this month's AI allowance" | `api.ts` `AI_CAP_REACHED` |

So today a short question and a six-step question both cost one credit, although the second can cost
the provider twenty times more. This proposal keeps every rule above and changes only the unit.

## 3. The credit unit

### 3.1 Definition

- **1 credit = 10,000 micro-dollars (US$0.01) of provider cost** at the provider's list price,
  including the US inference price (1.1x, flag `ai.anthropic.inferenceGeo` = `us`).
- Cost is in integer micro-dollars. No floats anywhere. Claude prices are in dollars per million
  tokens, so the same number is micro-dollars per token: Sonnet 5.5 input at $2.00 per million tokens is
  2 micro-dollars per token.

### 3.2 Prices used (Claude API list, cached 2026-11-03)

| Model | Input | Output | Cache read | Cache write (5 min) | Where it is used |
| --- | --- | --- | --- | --- | --- |
| `claude-sonnet-5-5` | 2.00 | 10.00 | 0.10 | 2.50 | main model (`ai.anthropic.model`) |
| `claude-haiku-5-5` | 0.10 | 0.50 | 0.01 ¹ | 0.125 ¹ | small model (`ai.anthropic.smallModel`, routing off today) |
| `claude-opus-5-5` | 4.00 | 20.00 | 0.20 | 5.00 | not used; escalation only if an eval asks for it |
| Web search | US$10 per 1,000 searches | | | | web mode (phase 3) |

US dollars per million tokens, before the 1.1x US price. ¹ Haiku 5.5 caching assumed at the standard
multipliers (0.1x read, 1.25x write); confirm against the price list before building. Haiku 5.5 prices
apply to prompts up to 100,000 tokens. The 1.1x applies to every token price; whether it applies to web
searches is to confirm (this draft assumes it does not). `docs/standards/AI.md` §3.1 still lists the older Sonnet
cache-read price (0.20); update it when this proposal is accepted.

### 3.3 How a question's credits are worked out

The mechanism is recorded in `docs/adr/0038-ai-credits-ledger.md`; this section says what it means.

1. Each `ai_usage` row gets integer columns **`cost_micros`**, **`credits`** and a `price_version`,
   written at call time. Cost is
   `(input × in + output × out + cacheRead × read + cacheWrite × write) × 1.1 + searches × 10,000`.
   Prices come from a versioned price table in code (`services/platform/ai/prices.ts`), so a later price
   change never rewrites history. A model that is not in the table cannot run.
2. A question's cost is the sum of its rows (one row for a one-shot call, 1–6 rows for a tool loop,
   grouped by `turn_id`). Small helper calls made for the question (for example its thread title on the
   small model) are added to it.
3. **Credits for the question = cost ÷ 10,000, rounded to the nearest whole credit, at least 1 [default].**
   Rounding to the nearest keeps the monthly total close to the real cost; the minimum of 1 keeps every
   answer visible on the meter. Each step's row holds its whole-number share of that figure, so the rows
   of one question always add up to its credits. (Option: always round up. That never undercounts, but a
   1.1-credit answer would show 2.)
4. Only answers the person receives are charged: `outcome = 'ok'`. A refusal, an error, a held draft
   or a question stopped before it answered costs the member nothing; its cost still counts in the
   operator view.
5. The monthly figure is the sum of the credits since the 1st (UTC). Always an integer, always derived
   from the rows, never a stored balance.
6. `ai_usage_monthly` gains cost and credit totals, so the fold after 13 months keeps them.
7. The switch from one credit per answer is one flag (`ai.credits.tokenPriced`, off until the owner says yes).

### 3.4 Before a question starts

The real cost is known only at the end. The check stays where it is (step 1, `admit`): a question may start
while at least 1 credit is left at every level that applies. One question can therefore pass 100% by its
own cost, at most about 24 credits (section 6, example 6); after that AI pauses. This is simpler than
reserving an estimate, and the turn budget already bounds the overrun.

## 4. Allowances

### 4.1 Levels and order of checks

A question must have room at every level. The first level without room stops it.

| # | Level | Who sets it | [default] | New? |
| --- | --- | --- | --- | --- |
| 1 | Per member, per month | the academy's owners (Settings → AI) | 150 credits; 0 = no member cap | new |
| 2 | Academy cap (`monthlyCap`) | owners and admins | none | exists (unit changes) |
| 3 | Plan allowance (or the organization pool and the academy's share) | the operator, per plan | 1,000 credits | exists (value and unit change) |
| 4 | Purchased top-ups | bought by owners (`settings.billing.manage`) | 0 | exists (unit changes) |

Top-ups extend level 3 only. They never lift a member cap or an academy cap, as today.

### 4.2 Per plan

The operator sets the allowance per plan in `academy-plans.ts` (`aiCreditsPerMonth`). An average answer is
2–3 credits in the examples below, so today's "answers" are converted at about 2.5 credits each for
comparison.

| Plan | Price / month | Today (answers) | Today in new credits (≈) | **Proposed [default]** | Max provider cost | Share of plan price |
| --- | --- | --- | --- | --- | --- | --- |
| Starter | AED 249 (≈ US$67.80) | 100 | 250 | **1,000** | US$10.00 | 14.7% |
| Pro (and the trial) | AED 449 (≈ US$122.26) | 500 | 1,250 | **1,000** | US$10.00 | 8.2% |
| Business | AED 799 (≈ US$217.56) | 2,000 | 5,000 | **1,000** | US$10.00 | 4.6% |
| Enterprise | from AED 2,500 | unlimited (`null`) | — | **contracted**; 1,000 until a contract says otherwise | per contract | — |

FX 1 USD = 3.6725 AED, as in `docs/standards/AI.md` §4.1. Every plan stays inside the `docs/standards/AI.md` guardrail
(AI cost at most 30% of the plan price at full use).

The flat 1,000 follows the owner's default. It gives Starter more than today and Business much less. An
alternative for the owner: **Starter 500 · Pro 1,000 · Business 2,500**, which keeps the order of the plans.
Recommendation: launch with the flat 1,000 (the agent is still off in production, so nobody loses
anything), then set per-plan numbers after one month of measured use.

### 4.3 Per member

- Default 150 credits a month for every member who can use AI (staff, guardians, athletes aged 18 or over).
  About 50–75 answers.
- Owners can change the number for the academy, and set a different number for one member (for example a
  head coach). Owners and admins are not exempt by default.
- A member who belongs to two academies has a separate cap in each.
- Stored as an academy setting (proposed key `ai.credits.memberCap`, integer, tenant scope) and a per-member
  override; counted from `ai_usage.user_id`. The cap is monthly, so the 13-month fold, which drops the user
  id, never affects it.

## 5. Alerts and pause

### 5.1 Alerts

| When | Who | How | Text (English; Arabic and Russian are drafts for the owner's native read) |
| --- | --- | --- | --- |
| Academy reaches 80% | owners and admins who can edit academy settings (`settings.tenant.edit`) or billing (`settings.billing.manage`) | in-app notification and email | "Your academy has used 80% of this month's AI credits (800 of 1,000). They reset on 1 December." |
| Academy reaches 100% | same | in-app notification and email | "Your academy has used all of this month's AI credits. AI is paused until 1 December or until you add credits." |
| Member reaches 80% of their cap | the member | a line under the reply, no notification | "You've used 120 of your 150 credits this month." |
| Member reaches 100% of their cap | the member | the pause message (5.2) | — |

- Each alert is sent once per academy, threshold and month (idempotency key: tenant + month + threshold).
- Alerts carry numbers only: never a member's name, a question or a child.
- Not in push notifications (in-app and email only), so nothing shows on a locked screen.

### 5.2 Pause

- At 100% a new question is refused **before any model call**, with the existing `resource_exhausted`
  error. Clients show:
  - owners: "This month's AI credits are used up. They reset on 1 December." with **Add credits**;
  - everyone else: "This month's AI credits are used up. Ask your academy's owner to add more.";
  - a member at their own cap: "You've used your 150 AI credits for this month. They reset on 1 December."
- A question already running finishes.
- Scheduled AI work (draft batches, weekly summaries) does not start new items while paused. It resumes
  after the reset or a top-up.
- Every other feature is unchanged, and so is AI that makes no model call (labels, saved conversations,
  reading old drafts).

## 6. Worked examples

Token sizes come from the code: output caps from `services/insights/assistant/capabilities.ts`
(`maxOutputTokens`, 500–1,500 per capability; at most 2,000 per call in `api.ts`), the question budget from
`ai.agent.turnTokenCap` (60,000), and context sizes from `docs/standards/AI.md` §3.2 (estimates until we measure).
Output includes any thinking, because `max_tokens` bounds both. Costs below already include the 1.1x.
Prompt caching (`ai.promptCaching`) is off in production today; examples say which they assume.

| # | Example | Tokens | Cost | Credits |
| --- | --- | --- | --- | --- |
| 1 | Coach brief, one team, one session (`coach.brief`, Sonnet 5.5, no caching) | 10,000 in (4,000 rules + 6,000 roster and 6 weeks of attendance), 600 out (the cap) | (20,000 + 6,000) × 1.1 = 28,600 µ$ | **3** |
| 2 | Same with caching on | 4,000 cache read, 6,000 in, 600 out | (400 + 12,000 + 6,000) × 1.1 = 20,240 µ$ | **2** |
| 3 | Family week, one child (`family.week`, Sonnet 5.5, no caching) | 6,500 in, 500 out | (13,000 + 5,000) × 1.1 = 19,800 µ$ | **2** |
| 4 | Assistant question with tools, 3 steps (`assistant.ask`, Sonnet 5.5, caching on) | step 1: 5,000 cached + 300 in, 250 out · step 2: 5,000 cached + 2,550 in, 200 out · step 3: 5,000 cached + 4,250 in, 700 out | (3,600 + 7,600 + 16,000) × 1.1 = 29,920 µ$ | **3** |
| 5 | Same question routed to Haiku 5.5 (`ai.routing.smallModel` on) | same tokens | 1,435 × 1.1 = 1,579 µ$ | **1** (the minimum) |
| 6 | Largest possible question: 6 steps at the 60,000-token budget, 12,000 out (6 × 2,000) | 48,000 in, 12,000 out | (96,000 + 120,000) × 1.1 = 237,600 µ$ | **24** |
| 7 | Web question, 2 searches (Sonnet 5.5, caching on) | 3,000 cached, 8,300 in (question and search results), 600 out, 2 searches | (300 + 16,600 + 6,000) × 1.1 + 20,000 = 45,190 µ$ | **5** |
| 8 | Thread title on the small model (Haiku 5.5) | 400 in, 20 out | 50 × 1.1 = 55 µ$ | 0 on its own; added to the question it names |

What 1,000 credits buy: about 330–500 typical answers (examples 1–4), or about 40 answers at the worst
case (example 6). What 150 credits buy: about 50–75 typical answers.

Under the per-reply line these read, for example: "3 credits · 409 of 1,000 left this month".

## 7. Top-ups

- The mechanism is built: owners buy a pack through Stripe Checkout (`POST /tenancy/billing/ai-top-up`),
  credits last 12 months and are spent oldest-first after the plan allowance.
- Today's packs are 100 / 500 / 2,000 **answers** at AED 59 / 249 / 899 (SAR the same, USD 17 / 69 / 249).
  In the new unit a 100-credit pack is about US$1 of provider cost, so those prices no longer fit.
- **Pricing is the owner's decision.** Proposed pack sizes in the new unit: 500 / 2,000 / 10,000 credits.
  Prices stay authored per currency in minor units (never converted from another currency), as the code
  requires.
- Until the owner sets prices, keep the packs off sale (no price for a currency = no pack offered).
- Credits already bought and not expired are converted once at about 2.5 new credits per old answer
  (the comparison figure in §4.2), if the owner agrees.

## 8. Where usage shows

| Place | Who | What |
| --- | --- | --- |
| Under every reply | the person who asked | "3 credits · 409 of 1,000 left this month". With a member cap, the smaller of the two, labelled ("120 of your 150 left") |
| My usage (console and mobile settings) | the person | credits used this month, their cap, by feature, the reset date. No question text |
| Academy (console Settings → AI, today's usage card) | owners; admins who can edit academy settings (`settings.tenant.edit`) | credits this month against the allowance, by feature, by member (names shown to owners only), caps, top-up balance and next expiry, a month-end estimate, alert history |
| Operator (Figentra) | operators on the roster | credits and provider cost (US$) per academy and per feature, model mix, cache hit rate, refusals and errors (cost with no credit), the margin against the plan price |

Settings → AI already returns `usage.calls`, tokens and `byCapability`. In the new unit `calls` becomes
`credits`; the token totals stay for the operator.

## 9. Changes to build (phase 4)

1. Price table in code (`prices.ts`, model × token kind × price version) and `cost_micros`, `credits`,
   `price_version` on `ai_usage`, totals on `ai_usage_monthly` (migration); `meter()` writes them.
2. Credits per question (rounding rule 3.3) replacing the row count in `admit`, `creditSource`,
   `settingsWire` and the top-up spend (`consumeAiTopUp` takes a number), behind `ai.credits.tokenPriced`.
3. Member cap setting and per-member override; the check in `admit`.
4. New `aiCreditsPerMonth` values; top-up packs re-sized and off sale until priced.
5. Alerts (80% / 100%) through `services/platform/notifications`, once per month and threshold.
6. Per-reply line, My usage, Academy and operator views (`docs/standards/ui.md` first).
7. Analytics: `ai_credits_warning` (see `docs/plans/ai-analytics-events.md`).
8. Accept `docs/adr/0038-ai-credits-ledger.md` (the mechanism; scope §10 item 14).

## 10. Decisions for the owner

| Decision | [default] |
| --- | --- |
| Unit | 1 credit ≈ US$0.01 of provider cost at list price, US price included |
| Rounding per question | nearest whole credit, at least 1 |
| Allowance per plan | 1,000 on every plan at launch; per-plan numbers after one month of data |
| Member cap | 150 a month, owners can change it |
| Reset | 00:00 UTC on the 1st (as built); option: the academy's own time zone |
| Failed, refused or stopped answers | free for the member |
| Top-up prices and pack sizes | packs off sale until the owner sets prices; proposed sizes 500 / 2,000 / 10,000 |
| Enterprise | contracted number; 1,000 until a contract says otherwise |
