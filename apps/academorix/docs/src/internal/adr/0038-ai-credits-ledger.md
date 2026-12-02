# 0038 — AI credits ledger: integer credits per step from tokens × model price, allowances, caps, alerts and pause

- Status: Proposed; accepted as built (ADR 0054)
- See: accepted as built by ADR 0054, 2026-11-16
- Date: 2026-11-12
- Deciders: the owner (pending); drafted by Claude
- Builds on: ADR 0007 (AI engine, `ai.step`), `apps/academorix/docs/src/internal/standards/AI.md` §3–4, `cbc6fc6270:docs/plans/ai-full-scope-2026-11-11.md`
  §8 and §10, `cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md` (C2, C17); numbers and worked examples in
  `cbc6fc6270:docs/plans/ai-credits-proposal.md` (draft for the owner)

## Context

How AI is counted today, from the code:

- `services/platform/ai` writes one `ai_usage` row per model call or agent step: tenant, user,
  capability, provider, model, input / output / cache-read / cache-write tokens, server tool uses,
  `turn_id`, `step`, outcome (`ok` / `error` / `aborted`). Rows are append-only. After the academy's
  `retention.ai.usageMonths` (default 13) they fold into `ai_usage_monthly` (no user id).
- **A credit is one question.** The cap, the plan allowance and the top-up spend count rows with
  `step IS NULL OR step = 1` (C2). A six-step agent turn and a two-word thread title cost the same.
- Plan allowances in `packages/academorix/domain/src/academy-plans.ts` (`aiCreditsPerMonth`): Starter
  100, Pro 500, Business 2,000, Enterprise none (contract). The trial uses Pro's.
- Top-up packs in `packages/academorix/domain/src/ai-top-ups.ts`: 100, 500 and 2,000 credits (AED 59,
  249, 899), valid 12 months, sold on the platform Stripe account and spent oldest-expiring first
  (`services/platform/tenancy/ai-top-ups.ts`). They were priced at a planning figure of US$0.05 per
  action (`docs/AI.md` §4.2).
- `ai_settings.monthly_cap` is an optional academy cap in calls per month. There is no per-member cap
  and no 80% / 100% alert in code yet.

The owner's direction (scope §8 and §10): credits computed on the server from tokens × model price,
so a smaller model costs fewer credits; proposed 1 credit ≈ US$0.01 of provider cost at list price,
including the US inference premium; default allowance 1,000 credits per academy per month and 150
per member (the owner may change both); alerts at 80% and 100%; at 100% AI pauses until the reset or
until credits are added; credits shown under every reply.

## Decision

1. **The unit.** One credit = US$0.01 of provider cost at list price, after the inference-location
   multiplier (today 1.1 for `inference_geo: "us"`, from ADR 0007's amendment). People only ever see
   credits, never dollars.
2. **A price table in code.** `services/platform/ai/prices.ts` lists, per model id, micro-US$ per
   million tokens for input, output, cache read and cache write, plus a price per server tool use
   (web search) and, later, per GPU second (ADR 0041). Each table has a `priceVersion` and the date
   of the provider price list it was copied from. A model id that is not in the table cannot run: the
   step answers "not configured", so an operator flag can never route to an unpriced model.
3. **Credits per step, rounded once per question.** Each `ai_usage` row gains `cost_micros` (micro-US$,
   integer), `credits` (integer), `price_version` and `conversation_id` (the assistant thread, when
   there is one). A question's credits are its cost ÷ 10,000, rounded to the nearest whole credit, at
   least 1. Each step's row holds the whole-number difference that step makes to that rounded figure
   (`round(cost so far) − round(cost before this step)`; the minimum of 1 lands on the last row), so
   every row is an integer and the rows of one question add up to the question's credits. A one-shot
   call is a question of one step.
   - Example (Sonnet 5.5 at US$2 / US$10 per million tokens, × 1.1): 10,000 input and 800 output
     tokens cost about US$0.031, so the question costs 3 credits.
   - Side tasks the person did not ask for (a thread title, a help-or-records check) are added to the
     question they serve, not charged as their own question.
   - Only answers the person receives are charged (`outcome = 'ok'`). Errors, refusals, held drafts and
     questions stopped before they answered cost the member nothing; their provider cost still shows in
     the operator view.
4. **Remaining credits are derived, never a stored balance.** Academy remaining = this period's
   allowance + unexpired top-up credits − credits used this period. Member remaining = member cap −
   that member's credits this period. Both are sums over `ai_usage` (and over the top-up grants in
   tenancy). The fold to `ai_usage_monthly` keeps `credits` and `cost_micro_usd` totals.
5. **Allowance.** The plan's `aiCreditsPerMonth` becomes the token-credit allowance. Working default:
   1,000 for every self-serve plan until the owner sets per-plan values; Enterprise by contract. An
   operator can set a different allowance for one academy (audited). The period is the calendar month
   in UTC, as `ai_usage_monthly` already uses; it resets on the 1st.
6. **Per-member cap.** An academy setting (proposed key `ai.credits.memberCap`, integer, tenant scope;
   default 150, 0 = no cap) with an optional per-member override, set by the academy's owners. It is
   counted from `ai_usage.user_id` for the current month. Top-ups never lift it. `monthly_cap` stays as
   the academy's own lower limit, now in credits. The order of checks: member cap → academy cap → plan
   allowance → top-ups.
7. **Check before, settle after.** At the start of each turn the engine checks, under a lock on
   (tenant, period), that the academy and the member each have at least 1 credit left. The turn then
   runs inside its existing budget (≤ 6 steps, ≤ `ai.agent.turnTokenCap` tokens; budget tokens count
   cache reads, and on a provider with no prompt cache the re-sent previous input, at a tenth; and real
   input + output tokens stay under 3 × the cap), which bounds how far one turn can overshoot. The real cost is written per step. An overshoot stays in the ledger,
   remaining shows 0, and nothing is carried into the next month.
8. **Plan first, then top-ups.** A step is paid from the plan allowance while any is left, then from
   top-up credits (`consumeAiTopUp` takes a count instead of one). The row records `source` (`plan` /
   `top_up`).
9. **Alerts.** When the academy crosses 80% and 100% of its credits in a month, owners and admins who
   can edit academy settings or billing get one in-app notification and one email each time, through
   `services/platform/notifications`. The key is (tenant, month, threshold), so each alert is sent
   once. Alerts carry numbers only (never a member's name, a question or a child) and never go to push.
   A member at 80% of their own cap sees a line under the reply; at 100% they get the pause message.
10. **Pause.** With no plan credit and no top-up left (or at the member cap), every metered call
    answers `resource_exhausted` with one clear line: who can add credits (owners: "Buy credits"),
    and when it resets. Features with a non-AI default keep it (a thread title stays the question's
    first words). Nothing is billed automatically.
11. **Where credits show.** The chat `done` frame carries the turn's credits and the person's
    remaining figure, both from the server: "4 credits · 409 of 1,000 left this month". "My usage"
    for each person; "Academy" for owners and admins (by feature, by member, limits); the operator view
    shows credits and provider cost per academy. Numbers come from the ledger, never from model text.
12. **Moving from per-question credits.** Top-up packs are re-sized in the new unit (proposed 500 /
    2,000 / 10,000 credits) and stay off sale until the owner sets their prices. Unexpired purchased
    credits are converted once at the comparison figure in `cbc6fc6270:docs/plans/ai-credits-proposal.md` §4.2
    (about 2.5 new credits per old answer), subject to the owner's yes. The switch is one flag,
    `ai.credits.tokenPriced` (global, off until then). The numbers and worked examples live in that
    proposal; this ADR records the mechanism.

## Consequences

- A small model, a cache hit or a short answer costs fewer credits. Long agent turns cost more. Credits
  follow provider cost, so the margin per plan is predictable.
- Credits per question vary. People see the cost under each reply, so the variation is visible,
  not hidden.
- The 1,000-credit default is about US$10 of provider cost per academy per month. It gives Starter
  more than today and Business much less (2,000 answers ≈ 5,000 new credits). The owner decides
  per-plan values; the proposal's alternative is Starter 500 · Pro 1,000 · Business 2,500.
- Top-up packs, the pricing page and the in-app wording ("questions" → "credits") change together.
  Arabic and Russian wording for credits is a draft for the owner's native read.
- Every price change at the provider means a new `priceVersion` in code. Old rows keep the version
  they were charged at.
- Per-member detail lasts as long as `ai_usage` rows (13 months by default); after the fold only
  academy totals remain.

## Alternatives considered

- **Keep one credit per question.** Simplest and already built, but routing and caching save nothing
  for the academy, and a long agent turn costs the same as a title. Rejected as the long-term unit;
  kept until the switch.
- **Show money (AED) instead of credits.** Exact, but it brings currency, tax and FX into every reply,
  and provider prices change. Rejected.
- **A stored balance column that each call decrements.** Fast to read, but it races under parallel
  calls and cannot be audited row by row. Rejected; sums over append-only rows, as today.
- **Round every step on its own.** Simple, but a six-step question pays up to six roundings. Rejected
  for rounding once per question.
- **Always round up.** Never undercounts, but a 1.1-credit answer shows 2. Rejected for rounding to
  the nearest, with a minimum of 1.
- **Reserve an estimated cost before each turn.** Accurate, but the cost of a tool loop is not known
  in advance. The turn budget already bounds the overshoot. Rejected.
- **Stripe metered billing directly.** There is no platform billing service for usage yet, and
  allowances are included in plans. Deferred until AI pricing moves beyond included allowances.

## Amendment 2026-11-12: two allowances

The owner accepted the credit prices and split AI into two allowances (AI-OWNER-DECISIONS items 3
and 7). Decision 5's flat 1,000 becomes per plan — trial 300, Starter 500, Pro 1,000, Business
2,000, Enterprise 6,000 — and an operator can raise one academy's figure
(`ai.credits.contractAllowance`, never lowers it). Corrected 2 Dec 2026 (ACA-804, CTO ruling): this
amendment first said Business 3,000 and Enterprise 10,000, as the credits proposal did. The owner's
decision D3 (15 Nov 2026) replaced them with 2,000 and 6,000, which the code (`AI_TOKEN_CREDITS_PER_MONTH`)
and the pricing sheet use; the proposal was outdated, not the code. A subscription pinned before
price-book version 4 keeps 3,000 and 10,000 (`AI_TOKEN_CREDITS_BEFORE_V4`). A second pool, **Video Analytics**, is metered in
videos, not credits: one video = up to 120 minutes of footage; a job's videos are reserved when it
is accepted, settled when it finishes and given back when it fails or is cancelled (`ai_video_usage`,
ai migration 7), with the same order of checks (academy cap → plan allowance → purchased packs, oldest
first) and its own 80% / 100% alerts (`ai_credit_alerts.pool`). Decision 12's packs are priced
(Sidekick 500 / 2,000 / 10,000 credits at AED 49 / 169 / 699; video 1 / 5 / 20 at AED 29 / 119 /
399) and stay off sale behind `billing.packs.sidekick` / `billing.packs.video`; old answer packs
convert at 2.5 credits per answer. The video pool replaces "GPU seconds into credits" for what the
academy is charged; GPU cost stays an operator figure.

## Revival trigger

- The owner sets per-plan allowances or top-up prices: update the plan table and this ADR.
- Video minutes (ADR 0041) go live: add the GPU-second price and the "per match minute" display.
- Measured margins at typical use go above the guardrail in `docs/AI.md` §4.1.
