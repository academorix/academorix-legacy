# 0007 — The AI engine: `services/platform/ai` (os tier) on the Vercel AI SDK core, Bedrock by default; capabilities in `services/insights/assistant`

> **Amended 2026-11-11 (owner decision).** Academorix AI launches on the **Claude API** (Anthropic,
> `AnthropicApiKey`), not Amazon Bedrock: Claude on Bedrock is not available to either of the owner's
> AWS accounts. Bedrock stays in code behind the operator-only flag `ai.provider.bedrock` (off); an
> academy stored as "bedrock" runs on the Claude API. Inference is pinned to the US
> (`inference_geo: "us"`, operator flag `ai.anthropic.inferenceGeo`, 1.1x price): the Claude API offers
> only "us" and "global", and the US is the accepted location outside the UAE. The model id is the
> operator flag `ai.anthropic.model` (default `claude-sonnet-5-5`). The Bedrock text below (Mantle
> endpoint, "inference stays in Ireland") is historical and was never what `config.ts` did: that path
> uses `bedrock-runtime` with the EU geo profile.
>
> **Amended again 2026-11-12 (owner decision): exactly two providers** — the Claude API through
> `@ai-sdk/anthropic`, and Amazon Bedrock with **Z.ai GLM-5 only, in eu-north-1 only**, through the
> Converse API. Claude on Bedrock is removed. See "Amendment 2026-11-12: exactly two providers".

- Status: Accepted; decision 4 superseded by ADR 0054
- Superseded by: ADR 0054 (decision 4 only: writes behind approval cards), 2026-11-16
- Date: 2026-10-11
- Deciders: the owner ("implement all" AI entry points, TASKLIST §8 row 14 / S.39, S.36, S.91)
- Refines: `apps/academorix/docs/src/internal/standards/AI.md` §2 (the plan). Follows Basalt ADR-0083 / ADR-0090: the engine is `os/ai` on Encore + AI SDK core + Bedrock / Anthropic as providers — no AI gateway, no Python/LangGraph, no Mastra.

## Context

Every AI surface shipped "coming soon": the console Assistant recorded interest only
(`services/insights/assistant`), and eleven mobile ✨ entry points described what they would do. The owner
decided on 2026-10-11 to build the engine before launch rather than ship without the surfaces.
`docs/AI.md` placed the whole engine in one product service; the module-boundary rule puts the
reusable part (providers, keys, metering, limits, redaction, audit) below the product, where a
second Figentra product could use it verbatim, and keeps coaches, athletes and families above it.

## Decision

1. **Two services, one Encore app.**
   - `services/platform/ai` — **os tier, product-agnostic.** `ai.generate` (internal unary) and `ai.stream`
     (internal `streamInOut`) take a capability name, a system prompt and a prompt. They check the
     academy's switch (`ai_settings`, off until an admin turns it on), the provider's secret, per-user
     (20/min) and per-academy (600/h) rate limits and the optional monthly cap; redact e-mails,
     phone / document / card numbers and IBANs; call the provider; write one `ai_usage` row and one
     `audit.recorded` (ids + counts, never text). `GET/PUT /ai/settings` is the kill switch, provider
     choice and cap (`settings.tenant.view` / `settings.tenant.edit`).
   - `services/insights/assistant` — **product tier.** The capabilities behind the entry points (coach brief,
     player at-a-glance, session-notes draft, assessment suggestion, athlete progress, drill
     suggestions, family weekly summary, thread summarise, thread translate) and the console chat
     (`/assistant/chat`, `streamInOut`). Each builds its context by calling the owning services
     through `~encore/clients` **as the caller**, copying an explicit field allow-list
     (`services/insights/assistant/context.ts`). `ai` never calls `assistant` back.
2. **Vercel AI SDK core** (`ai`, `@ai-sdk/anthropic`, exact versions in `services/package.json`).
   Amazon Bedrock is the default provider, reached as Claude in Amazon Bedrock — the Anthropic
   Messages API at `bedrock-mantle.<region>.api.aws` (`BEDROCK_BASE_URL`, model id in
   `services/platform/ai/config.ts`; amended 2026-10-17, row 20.23: the Converse API that
   `@ai-sdk/amazon-bedrock` calls does not serve current Claude models, so every call failed); Anthropic is the alternative per academy. Keys are Encore secrets —
   `BedrockApiKey`, `AnthropicApiKey` — set by a human; an unset key is a clear "not configured"
   state naming the secret.
3. **No special-category data reaches a model.** Context is allow-listed field by field (no medical
   notes, injuries, safeguarding, consents, documents, contact details, exact dates of birth, register /
   RSVP notes, attachments); safeguarding / medical record kinds are refused (`isDeniedAssistantKind`);
   thread summaries require thread membership (oversight reads are refused). The system prompt also
   forbids the topics.
4. **Drafts, not writes.** Outputs are labelled AI-generated and shown as editable drafts; the person
   copies or applies them (assessment suggestions are validated against `sport(key)` and pre-fill the
   sheet, which the coach still saves). Nothing in the engine writes to a product record.
5. **Tests use a deterministic fake engine**, selected only by `appMeta().environment.type === "test"`;
   it echoes what it was sent so tests assert exactly what a provider would see. Tests need no secret.

## Consequences

- New vendors: Amazon Bedrock (AWS, existing account) and Anthropic as sub-processors once enabled —
  the DPA / privacy-policy rows in `docs/AI.md` §7 apply; the DPO review (PENDING #68) stays open.
- Residency: `BEDROCK_REGION` is `eu-west-1`, where the backend runs (REMAINING-TASKS.md 18.9, decision
  13). eu-west-1 is an in-region endpoint for Claude in Amazon Bedrock (`anthropic.claude-sonnet-5-5`),
  so inference stays in Ireland. Moving to
  `me-central-1` follows the backend's move (`docs/AI.md` §2.8).
- Not built yet from `docs/AI.md`: the citation verifier and Haiku check pass (§2.6), per-athlete AI
  consent (§7.3 — needs a consent kind in `people`) and the Sunday family batch. The drafts /
  feedback tables (`ai_drafts`, `ai_feedback`, row 2.22) live in `assistant`, not `ai`: they hold
  output text, and `ai` never stores an output; each draft carries its check results.
  The family summary is generated on demand for the guardian who asks, from their own children's data.

## Amendment 2026-11-12: the step primitive (`ai.step`)

The assistant's tool-calling agent (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md, C1) runs its
loop in the product service, as the caller, because its tools are the product's reads and writes.
`ai` gains `ai.step` (internal streamInOut): ONE model step per request, with every per-step rule
still here — kill switch, academy switch, provider + model, `inference_geo`, the allow-list and
redaction of everything sent (tool results included), the question's budget (≤ 6 steps in order,
tokens ≤ `ai.agent.turnTokenCap`), limits, the credit (one per question) and one `ai_usage` row per
step. The product drives the loop over `services/lib/ai/remote-model.ts`. `ai` still never calls a
product service back and never executes a tool; the model's tool calls go back as stream parts.

## Amendment 2026-11-12: exactly two providers (owner decision)

1. **The Claude API (Anthropic)** through the plain Vercel AI SDK, `@ai-sdk/anthropic` 4.0.65, as
   before (`AnthropicApiKey`, `inference_geo: "us"`). **Not** the Vercel AI Gateway: it would be a
   new processor and a new secret.
2. **Amazon Bedrock with Z.ai GLM-5 ONLY** (`zai.glm-5`) in **eu-north-1 ONLY**, through the
   model-agnostic **Converse API** on `bedrock-runtime` with `@ai-sdk/amazon-bedrock` 5.0.97
   (Apache-2.0, the same AI SDK major), the Bedrock long-term API key (`BedrockApiKey`) as the
   bearer token. The small tier on Bedrock is GLM-5 itself.

Removed: every other Bedrock path — Claude on Bedrock over the Anthropic Messages API, the
`eu.anthropic.claude-sonnet-5-5` default, `BEDROCK_REGION = "eu-west-1"`. The operator flags
`ai.bedrock.model` / `ai.bedrock.smallModel` are locked to ["zai.glm-5"] and `ai.bedrock.region` to
["eu-north-1"] (`services/platform/ai/bedrock-policy.ts`); anything else is refused on the server.

Which provider a call runs on is one pure, tested function (`provider-policy.ts`
`resolveProvider`): `ai.provider.bedrock` off → the Claude API; else `ai.provider.byCapability` (JSON),
else the academy's explicit choice (Settings → AI, only while Bedrock is allowed), else
`ai.provider.default` (`anthropic` | `bedrock`, default `anthropic`). All global, read per call.

The capability matrix (`provider-features.ts`) is enforced in the engine before any spend or call:
web search, Claude vision (keyframes) and prompt caching are the Claude API's; on Bedrock a web
step or a call that needs vision answers "… is not available with this AI provider", and no cache
marker is sent. Text, streaming and client-side tool calling (the `ai.step` agent loop) work on
both; GLM-5's tool calls arrive as Converse `toolUse` blocks and map to the same AI SDK tool calls.
`inference_geo` applies to the Claude API only; each `ai_usage` row records the Bedrock Region
(`region`, ai migration 8). GLM-5 is priced per Region in price version `2026-11-12.1`. Platform
calls with no academy (operator assist, public help) stay on the Claude API. Details and the
privacy facts: `docs/AI.md` §11.

## Revival trigger

Revisit placement if a second product needs capabilities that are not product-specific (move them
into `ai`), or if per-academy provider/region choice (Enterprise) needs more than `ai_settings.provider`.
