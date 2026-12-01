# 0043 — Model routing and prompt caching: the small model for short tasks, the main model for chat, operator flags

- Status: Proposed; accepted as built (ADR 0054)
- See: accepted as built by ADR 0054, 2026-11-16
- Date: 2026-11-12
- Deciders: the owner (pending); drafted by Claude
- Builds on: ADR 0007 (AI engine; Claude API amendment; `ai.step`), `apps/academorix/docs/src/internal/standards/AI.md` §2.7 and §3,
  `cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md` item 8 and C8 / C13, ADR 0038 (credits ledger)

## Context

From the code and the plans:

- Every call uses one model: the operator flag `ai.anthropic.model` (code default `claude-sonnet-5-5`),
  read per call in `services/platform/ai/api.ts` (`modelIdFor`). Inference is pinned to the US
  (`ai.anthropic.inferenceGeo`, 1.1× price).
- The step call sets provider options itself (`step-call.ts`, `stepProviderOptions`): `inferenceGeo`,
  and server-side `fallbacks: "default"` only where the model supports it. `supportsFallbacks` is
  false for Haiku-class models (C8), so a refusal there surfaces as `AI_REFUSED`.
- `ai_usage` already records cache-read and cache-write tokens per step. The engine does not send
  cache markers yet.
- Item 8 of the phases plan names the flags: `ai.routing.smallModel` (boolean, off everywhere, global),
  `ai.anthropic.smallModel` (`claude-haiku-5-5`), `ai.bedrock.smallModel` (empty = main model),
  `ai.promptCaching` (on in development and staging, off in production, global).
- Short tasks are common: thread titles, "is this a help question or a records question?", short
  drafts such as the coach brief and the family week summary. Chat turns with tools, approvals and web
  search need the stronger model (web tools need a Sonnet 5.5-class model, C13).
- Provider list prices (Claude API reference, cached 2026-11-03): Sonnet 5.5 US$2 input / US$10
  output per million tokens; Haiku 5.5 US$0.10 / US$0.50 for prompts up to 100,000 tokens. Caches
  belong to one model: a cache written by one model is not read by another.

## Decision

1. **Two tiers, chosen by the server per capability.** A fixed table in code, `CAPABILITY_TIER`, maps
   each capability to `main` or `small`. The client never names a tier, and no model decides the tier
   per request.
   - `small`: thread titles (`assistant.title`), the help-or-records check, and short drafts
     (`coach.brief`, `family.week`) once their eval sets pass on the small model.
   - `main`: every chat agent turn, every turn with tools, approvals or `ask_user`, web mode, Studio
     proposals, and anything not listed as `small`.
2. **One turn stays on one model.** All steps of an agent turn use the main model. A side task (a
   title) runs as its own small call and is charged to the turn it serves (ADR 0038). This keeps each
   conversation's cache on one model.
3. **Operator flags.** `ai.routing.smallModel` off means every capability uses the main model. The small
   model id is `ai.anthropic.smallModel`; on Bedrock, `ai.bedrock.smallModel` empty means the main
   model. Both are read per call, so an operator can switch without a deploy. Like the main model, a
   small model id must be in the price table (ADR 0038) or the call does not run.
4. **Refusals on the small model.** No server-side fallback (C8). Every small task has a non-AI
   default: a title stays the question's first words; an unclear help-or-records check counts as a
   records question and goes to the main model.
5. **Effort is set per capability, never left to the default.** Defaults differ by model, so each
   capability names its effort: `low` for titles and checks, `low` or `medium` for short drafts, as
   the eval shows for chat.
6. **The rule for moving a capability to `small`.** Run its eval set (phases plan item 10) three ways:
   main model at its current effort, main model at `low`, small model. Move it only if the small model
   holds the quality bar, including Arabic and Russian, and costs less per finished task (retries
   counted). Otherwise keep it on main, at the lower effort if that holds.
7. **Prompt caching: a stable prefix, at most 4 markers.** The order is always tools (sorted by name)
   → system prompt (role, rules, output format, tone, sport words; no tenant data, no dates, no ids) →
   `cachedContext` (the help corpus) → per-academy examples → the conversation → the new question.
   Markers go on the last tool, the end of the system prompt, the end of `cachedContext` and the end
   of the per-academy block. The engine places them; product code cannot. Redaction is deterministic,
   so the same input gives the same bytes. Dates and the current time go in the user turn.
8. **Cache lifetime.** The default 5-minute cache. Traffic comes in bursts around session times. The
   1-hour cache is tried only for the help corpus, and kept only if measured hit rates pay for its
   higher write price.
9. **Measure.** `ai_usage.cache_read_tokens` and `cache_write_tokens` per step. The operator view shows
   the hit rate per capability; an alert fires when it stays under 70% (`docs/AI.md` §2.7). A sudden
   drop after a deploy means something unstable entered the prefix.
10. **Rollout.** `ai.promptCaching` turns on in production after the step-call tests (markers ≤ 4, on
    the right blocks) pass and staging shows cache reads. `ai.routing.smallModel` turns on per
    capability as rule 6 allows.

## Consequences

- Titles and checks cost a fraction of a credit and are folded into their turn. Chat keeps the main
  model's quality.
- Two model ids to watch for retirement and price changes instead of one; both live in operator flags
  and the price table.
- The order of the system prompt and the tool list now matters: a reordered tool or a timestamp in the system
  prompt silently costs money. Tests pin the order.
- Two eval baselines per routed capability (main and small). The release gate in scope §10 item 9
  covers both.

## Alternatives considered

- **One model for everything.** One cache, one eval baseline, no routing code. It stays the default
  (`ai.routing.smallModel` off) and the baseline every routed capability must beat (rule 6).
- **A model that picks the model per request.** Adds a call to every request, and the choice is hard
  to predict or test. Rejected.
- **The client picks the tier.** Clients cannot be trusted with cost or quality choices. Rejected.
- **Escalate hard questions to Opus.** `docs/AI.md` §2.7 lists it as optional. Not needed until an eval
  shows a gap the main model cannot close. Deferred.
- **An AI gateway or router service (third-party).** ADR 0007 decided against a gateway: one more
  processor and one more path around the engine's rules. Rejected.
- **No caching.** Simpler, but the help corpus and system prompts are large and repeated. Rejected.

## Revival trigger

- A provider price change makes the small model no cheaper per finished task: move capabilities back.
- The Batch API is wanted for the weekly family summary (`docs/AI.md` §2.7): add a `batch` path in the
  engine with its own ADR amendment.
- A capability's eval shows a quality gap on the main model: consider the escalation tier.
