# ai

The platform AI engine (os tier, `apps/academorix/docs/src/internal/adr/0007-ai-engine.md`). Product-agnostic: providers,
per-academy enablement, rate limits, metering, PII redaction and the audit of each model call.
Product capabilities live in `services/academorix/assistant`, which calls this service.

| Endpoint              | Who                                                     | What                                                     |
| --------------------- | ------------------------------------------------------- | -------------------------------------------------------- |
| `ai.generate`         | internal (`~encore/clients`), runs as the caller        | one model call → `{ id, text, aiGenerated, model, … }`   |
| `ai.stream`           | internal `streamInOut`                                  | the same, as `delta` frames then `done` / `error`        |
| `ai.step`             | internal `streamInOut`                                  | one model step of a product tool loop (`step` frame in; `part` frames, then `done` / `error`) |
| `ai.stepOnce`         | internal, **tests only** (refused elsewhere)            | the same step (`runStep`), its frames returned together: `encore test` can't open the authenticated `ai.step` stream |
| `GET /ai/settings`    | any member (`enabled`); `settings.tenant.view` for more | switch, provider, which secrets are set, cap, month usage |
| `PUT /ai/settings`    | `settings.tenant.edit` (owner / admin)                  | turn on/off, provider, monthly cap; idempotent; audited  |
| `GET /ai/credits/me`  | any member                                              | this month: used, remaining, cap, allowance, `nearCap`, reset date |
| `GET /ai/credits/academy` | `settings.tenant.edit` or `settings.billing.manage` | by capability, by member (names from identity per request), allowance, top-ups left, limits |
| `PUT /ai/credits/member-caps/:userId` | `settings.tenant.edit`; token pricing on | one member's cap (0 = none, null = the academy's); Idempotency-Key; audited ids + numbers |
| `GET /ai/usage/channels/me` | any member                                     | this month by channel (in_app, whatsapp, telegram, email, apple, brief: questions + credits) and their outside-assistant calls per app (ACA-2751) |
| `GET /ai/usage/channels/academy` | `settings.tenant.edit` or `settings.billing.manage` | the same for the academy with member counts, and what sending on chat apps and email cost (US cents) |
| `ai.countOutsideCall` | internal, as the member whose grant called              | one outside-assistant MCP call counted (ran / refused), never charged |
| `ai.recordChannelCost` | internal, as the member or the academy's system caller | one send's cost, priced from `CHANNEL_PRICES`, once per provider message id or run id |
| `ai.turnCredits`      | internal, as the caller                                 | a question's credits (turn id or call ids) + remaining, for the `done` frame / run result |
| `ai.callPriceVersions` | internal; operators, or a support session for its academy | the price table each call was charged with (feedback review) |
| `ai.aiOperatorSpend`  | internal; platform operators (second factor; never in a session), served by support as `GET /support/operator/ai/spend` | credits + provider cost per academy per month; month totals with the cost of one credit and the platform's own calls; usage by provider / model / capability across academies (no tenant); the platform block (ACA-1400): the monthly ceiling read now against this month's spend, the 80% / 100% alerts sent, the public help chat's daily cap and today's spend |
| `ai.aiVideoFootageOperator` | internal; platform operators (second factor; never in a session), read by video-analysis into `GET /support/operator/video/runs` | footage hours per academy this month in videos (V21): used, held, plan videos after any contract figure, pack videos left, close from 80% / used up; academies that used none are left out |

Every call: academy switch on (no row = off) → provider secret set → 20 calls/min per user, 600/h
per academy → this month's credits (`creditSource`: the plan's AI credits from `aiCreditAllowance`,
then purchased top-up packs from `tenancy.aiTopUpBalance` — an answered call past the allowance
spends one via `tenancy.consumeAiTopUp`; the admin's monthly cap stops earlier and top-ups never
lift it; Enterprise / no plan record = the cap only) → redact (`redact.ts`) → provider via the Vercel AI SDK (`engine.ts`) →
one `ai_usage` row + one `ai.generated` audit record with counts only.

`ai.step` runs the same checks per step, plus the question's budget (steps 1..6 in order, tokens
under `ai.agent.turnTokenCap`, default 60 000: `resource_exhausted` "This question used its AI
budget"). A question costs one credit and one per-user rate-limit hit (its first step); every step
counts toward the academy's hourly limit and gets its own `ai_usage` row (`turn_id`, `step`, cache
tokens). Closing the stream early (Stop) meters the step `aborted`, never a credit.

Provider fallback (AI-D9, `fallback.ts`, apps/academorix/docs/src/internal/standards/ai.md §11.1a): `ai.generate`, and `ai.stream` before
its first delta, run once more on the other provider when the first fails with a timeout, an
overload (529) or a 5xx, only while both providers are allowed and never onto a provider the
academy turned down (nor onto the Claude API for a call with athlete data, ACA-2892), through the
same checks as the first pick (`pickFor`). The failed attempt is
metered `error` (its hold kept), the fallback metered and audited on its own provider with
`fallbackFrom` / `fallbackTrigger`; both count toward the academy's cap. `ai.step` falls back the
same way while no part of the step's answer has reached the product (its opening parts are held
until the first part of the answer).

Model routing and caching (plan item 8, every flag off by default): `tier: "small"` on
`ai.generate` or a step runs on `ai.anthropic.smallModel` / `ai.bedrock.smallModel` only while
`ai.routing.smallModel` is on (`routing.ts`), else on the main model; a Haiku-class model gets no
`fallbacks`. With `ai.promptCaching` on, a step's last tool, system blocks and last message carry
`cache_control` (≤ 4 breakpoints, `step-call.ts` `assembleStep`); cache reads count at a tenth of
the question's budget. A provider with no prompt cache (`NO_PROMPT_CACHE_PROVIDERS`, from the
capability matrix: today Bedrock) is sent the whole conversation again each step, so a loop step
there that re-sent the previous step's input counts that part at a tenth too (`turnBudgetOf`,
ACA-2435). A provider that has a cache and reads none (caching off, a short prompt, an expired
cache) counts every token. Hard ceiling: a question's real input + output tokens stay under 3 ×
the cap (`TURN_REAL_TOKEN_FACTOR`), refused with the same budget message. `cachedContext` on a step (≤ 120 000 characters, redacted) is reference
text the engine adds as a labelled system block after the product's instructions (the
assistant's public help corpus, item 7).

Web mode (plan item 11, off by default): a step with `mode: "web"` gets the Claude API's web
search (`web_search_20260209`, ≤ 3 uses) and web fetch (`web_fetch_20260318`, ≤ 2 uses) limited to
`ai.webSearch.allowedDomains` (comma list, `services/platform/service-kit/ai/web-domains.ts`), only while
`ai.webSearch` is on for the academy and the list is not empty; otherwise `failed_precondition`
"Web search is not available" before anything is spent. The call may hold system text and one
question only; with Bedrock in effect it answers "Web search is not available with this AI provider"
before the credit. `source` parts come back
(http(s) only); provider-run tool calls are counted into `server_tool_uses`, never forwarded.

## Channels and outside assistants (ACA-2751)

`channel-metering-rule.ts` (pure) and `channel-metering.ts`; migration 14.

- **Our model on a channel is metered as in the app.** `ai.generate` and `ai.step` take `channel`
  (`in_app` default, `whatsapp`, `telegram`, `email`, `apple`, `brief`), named by the calling
  service (these endpoints are internal; never a client field). It is stored on the `ai_usage` row
  (and audited on `ai.generated`); everything else is the in-app call's: the academy switch, the
  credit gate (member cap → academy cap → plan allowance → top-ups), the rate limits and the
  platform monthly budget check (`assertMonthlyBudget`). Any other word is refused
  (`ai_channel_invalid`) before anything is spent. The retention fold keeps the channel
  (`ai_usage_monthly.channel`, part of its key). `remoteModel({ channel })` sends it with every
  step; the assistant's wiring test (`insights/assistant/channels/metering-wiring.test.ts`) fails on
  any model call under `brief/` or `channels/` that names none.
- **Outside assistants are counted, never charged.** Each MCP `tools/call` that reaches a tool
  (the OAuth server and the billing endpoint) calls `ai.countOutsideCall` as the member: one atomic
  upsert of `ai_outside_calls` per (member, app, month), `calls` or `refused`. No usage row, no
  credit, hold, cap or platform spend: the model runs on the person's own plan with that app.
  Best effort: a failure is logged and never stops the call.
- **What sending costs the platform, per academy.** After a send on a chat app or email the
  assistant calls `ai.recordChannelCost` (`channels/metering.ts` `recordChannelSend`): channel,
  kind (`session` | `utility_template` for WhatsApp, `message` for the rest), the provider's
  message id or our run id (unique per academy and channel: a redelivery adds nothing) and the
  message count, priced from `CHANNEL_PRICES` (version `CHANNEL_PRICE_VERSION`) in integer
  micro-US$, shown as integer US cents (`microsToMinor`, half up). WhatsApp session messages are
  free and a UTILITY template outside the 24-hour window is Meta's per-message price; email is
  the SES price; Telegram and Apple are 0. A new price is a new version; old rows never change.
  The morning brief records its email once per run (`brief:<runId>`). A chat-channel reply is
  recorded through the send port (`insights/assistant/channels/send-rule.ts`): the brain's reply
  carries the linked person's recorder, bound to the AuthData the server-side link record gave
  (never to anything in the inbound message), and the Telegram (`tg:<update_id>`), Apple
  (`apple:<message id>`) and email (`assistant-email:<SES message id>`, the reply's own
  idempotency key) webhooks call it after their send with the messages that went out. A reply to
  a sender with no live link (the linking reply, STOP) has no academy and records nothing.
- **Views.** The person: their channels and outside apps (no money). Owners / admins (the same
  check as `GET /ai/credits/academy`): the academy's channels with member counts, the outside apps
  with member counts and the sending costs. Ids, channel words, app names and counts only.
- **Erasure.** An erased member's counters move to `ERASED_USER` (outside the table's unique key);
  academy erasure deletes both tables with every other tenant table.

## Credits ledger (ADR 0038)

Each `ai_usage` row stores `cost_micros` (tokens × the model's list price in `prices.ts`, cache
reads / writes and server tool uses included, each cached token once at its cache price
(`input_tokens` holds the whole prompt; `meteredTokens` prices its uncached part), Haiku 5.5's
long-prompt price over 100,000 prompt tokens, × 1.1 for the Claude API with `inference_geo`
"us"), `price_version`, `credits` (the row's share of its question's charge: `charge(cost so far) −
charge(cost before)`, `charge(c) = max(1, round(c / 10,000))` once answered; error / aborted rows
are 0), `conversation_id` and `source` (plan | top_up). The title step and other side tasks run
as more steps of the same turn, so they fold into the question they serve. The fold
(`usage-fold.ts`) keeps credits and cost per month without the user id.

`ai.credits.tokenPriced` (operator flag, off everywhere; an operator may turn it on for one academy
first) switches the gate to credits: at a question's first step (or a one-shot call), under a
transaction-scoped advisory lock per (tenant, month), the member and the academy each need ≥ 1
credit left, counting open holds: member cap (`ai_member_caps` override, else the academy setting
`ai.credits.memberCap`, default 150, 0 = none) → the academy's own `monthly_cap` → the plan's
`aiTokenCreditAllowance` → purchased top-ups. A pause answers `resource_exhausted` with who can add
credits and the reset date ("They reset on 1 December 2026"). Each charged row is paid from the
plan while any is left, then from top-ups (`tenancy.consumeAiTopUp({ count })`, oldest-expiring
pack first). Off, the legacy one-credit-per-answer count stays the gate and only the new columns
are written.

Alerts: after a charged row, crossing 80% or 100% of the month's credits (the smaller of the
academy cap and the plan allowance) publishes `ai-credit-alert` once per (tenant, month,
threshold); notifications tells owners / admins who can edit academy settings or billing in-app
and by email (`account.ai_credits_low` / `account.ai_credits_used_up`), never by push. A member at
80% of their own cap gets `nearCap` in the chat `done` frame instead (no notification).

Two allowances (owner decision 2026-11-12, AI-OWNER-DECISIONS items 3 and 7): **Sidekick**
credits a month (trial 300, Starter 500, Pro 1,000, Business 2,000, Enterprise 6,000, owner decision D3;
a subscription pinned before price-book version 4 keeps 3,000 / 10,000; an operator
raises one academy's figure with `ai.credits.contractAllowance`) and **Video Analytics** videos a
month (trial 1, Starter 1, Pro 2, Business 6, Enterprise 20; `ai.video.contractAllowance`). One
video is up to 120 minutes of footage; longer counts `ceil(minutes / 120)`. The video service calls
`POST /internal/ai/video/reserve` when a job is accepted (academy cap
`billing.credits.video.academyCap` → plan videos → video packs from tenancy, oldest first; refused
with `resource_exhausted` and who can add videos), `/settle` when it finishes and `/release`
(`failed` | `cancelled`) when it doesn't: the videos stop counting and pack videos go back to the
packs they came from. Every call is idempotent per job id and the tenant comes from AuthData.
`ai.video.allowance` off (the default) = a reserve writes nothing and answers `metered: false`.
80% / 100% alerts are per pool (`ai_credit_alerts.pool`; `account.ai_video_low` /
`account.ai_video_used_up`). `GET /ai/allowances` is Settings → AI's two meters (owners / admins;
a pool switched off is null). Nothing rolls over. The video ledger is being carved to
`services/vision/video-allowance` (ACA-2797, `carve.ai_video_usage.enabled`, off everywhere): with
it on the three internal names above forward there for one release and `ai_video_usage` is only
the source of each academy's one-time copy (`POST /internal/ai/video/export`).

Operator switch: `ai.capabilities.off` (comma list; `coach` covers `coach.brief`) refuses a
capability in `gate()` with the AI-off message. Runbook: `apps/academorix/docs/src/internal/runbooks/ai-operator.md`.

Stable refusals: `failed_precondition` "Academorix AI is turned off for this academy",
`failed_precondition` "AI provider <p> is not configured: set the <Secret> secret",
`resource_exhausted` "This academy has used this month's AI allowance" / the shared rate-limit
message, `unavailable` when the provider fails.

## Secrets and config

- Two providers (owner decision 2026-11-12, `apps/academorix/docs/src/internal/standards/ai.md` §11): the Claude API (`AnthropicApiKey`,
  `@ai-sdk/anthropic`, no AI Gateway) and Amazon Bedrock with Z.ai GLM-5 only in eu-north-1 only
  (`BedrockApiKey` as the bearer token, `@ai-sdk/amazon-bedrock/mantle`: the OpenAI-compatible Chat
  Completions API on the `bedrock-mantle.eu-north-1.api.aws` endpoint). Values live in
  Infisical (`/services/backend`) and reach Encore through the owner's sync script; an empty value
  means that provider is off (`apps/academorix/docs/src/internal/runbooks/integrations-and-secrets.md`).
- Which provider: `provider-policy.ts` `resolveProvider` (`ai.provider.bedrock` off, or an
  `AI_NOTICE_VERSION` older than `BEDROCK_NOTICE_FROM` — the first notice that names Bedrock in the
  EU — → the Claude API for a call without athlete data, and saving "bedrock" is refused; else
  `ai.provider.byCapability`, the academy's choice, `ai.provider.default`, which defaults to Bedrock
  in every environment). Athlete data (ACA-2892, CTO 30 Nov 2026: Anthropic declined zero data
  retention): a call's class comes from `dataClassOf` (every capability not on
  `NO_ATHLETE_DATA_CAPABILITIES`, an unknown one, and any call with an image or a file is
  "athlete"); with Bedrock off such a call is refused with `ai_athlete_data_needs_bedrock` before
  anything is spent or sent, unless the academy chose the Claude API itself, and the provider
  fallback never moves it to the Claude API. With Bedrock allowed (fix round, CTO 30 Nov), an
  operator's route to the Claude API (`ai.provider.default` = `anthropic`, or an
  `ai.provider.byCapability` override to `anthropic`) never takes athlete data either: the call runs
  on Bedrock (`athlete_data_bedrock`), and one that Bedrock can't serve (web search) is refused
  with `ai_athlete_data_needs_bedrock`; only the academy's own Settings → AI choice of the Claude
  API sends athlete data there, and only while the operator gate `ai.provider.anthropicAthleteData`
  is on (ACA-2554, CTO 2 Dec 2026: the gate is the master; off, athlete data runs on the model map's
  Bedrock models or is refused, with no fallback to the Claude API; off in production). Settings → AI, `providerFeatures` and the provider check show
  `providerShown` (where a call of that capability runs, as its data class reads; the decision for
  a call without athlete data while Bedrock is off), and `capabilityExceptions` lists the
  capabilities without athlete data that follow an operator's Claude API route. Platform calls
  (`platform-generate.ts`: operator assist, the public help chat) run on the Claude API outside
  this decision, so they never carry athlete data: a capability not declared in
  `platform-rule.ts` `PLATFORM_NO_ATHLETE_DATA`, or a text holding an athlete or person record id,
  is refused with `ai_platform_athlete_data`. Support text (ACA-2896, `PLATFORM_PEOPLE_TEXT`: ticket
  triage and the Ops assistant) runs on Bedrock while Bedrock is allowed; with Bedrock off it runs on
  the Claude API only when support removed people's details first (`redacted`, flag
  `support.ai.redaction`, checked by `platformRedacted`), else it is refused with
  `ai_platform_people_text_needs_bedrock`. Bedrock's
  models and Region are locked to allow-lists (`bedrock-policy.ts`, data in
  `@academorix/api` `bedrock-offers.ts`; anything else is refused before any call). What each
  provider can do: `provider-features.ts` (web search and prompt caching are the Claude API's;
  vision is on both, on Bedrock through the vision tier only). Each `ai_usage` row records the
  model, the Bedrock Region (`region`) and the tier.
- Model tiers on Bedrock (ACA-2616, owner's final call 28 Nov 2026), all In-Region in eu-north-1 on
  `bedrock-mantle`:

  | Tier (flag)                 | Class | Allowed (default first)                                                        | Fallback of the default |
  | --------------------------- | ----- | ------------------------------------------------------------------------------ | ----------------------- |
  | `ai.model.deep`             | Opus  | `moonshotai.kimi-k2.5`, `zai.glm-5`                                            | `zai.glm-5`             |
  | `ai.model.main`             | Sonnet | `zai.glm-5`, `minimax.minimax-m2.5`, `moonshotai.kimi-k2.5`                   | `minimax.minimax-m2.5`  |
  | `ai.model.fast`             | Haiku | `zai.glm-4.7-flash`, `minimax.minimax-m2.5`, `openai.gpt-oss-20b` (no offer until priced, greyed) | `minimax.minimax-m2.5` |
  | `ai.model.vision`           | (any call with an image) | `moonshotai.kimi-k2.5` only                                 | `zai.glm-5` WITHOUT the image, notice `ai_image_not_read` |

  Which capability runs on which text tier is code (`routing.ts` `TIER_MAP`: planning → deep, the
  chat, help and answers from records → main, summaries / wording / labels / classification / short
  translations → fast). GLM-4.7 Flash is Legacy on its AWS model card (end of life 2027-03-30,
  `BEDROCK_MODEL_INFO.eol`): Ops → Flags → AI model tiers warns beside any tier running it from 60
  days before (2027-01-29, `bedrockModelEolWarning`). EVERY capability the engine is called with has its own entry:
  `routing.test.ts` reads them from the source (the AI permission map, the assistant's
  `CAPABILITIES`, every `capability: "…"` literal and `…CAPABILITY` constant or map; the GPU meters in
  `external.ts` excluded) and fails on one with no tier. Deep and fast run only while
  `ai.routing.smallModel` is on.
- Images (Idris r2 + addendum, `image-input.ts`): `ai.generate` / `ai.stream` take `images` (at most
  4; PNG, JPEG, WebP or GIF as base64, at most 3 MB each; kind `document`, `receipt` or `photo`). On
  Bedrock a call with an image (or `needs: ["vision"]`) runs on the vision tier whatever its tier and
  whatever the routing flag. Input modalities come from each model's AWS model card
  (`BEDROCK_MODEL_INFO.input`): Kimi K2.5 text + image; GLM-5, GLM-4.7 Flash, MiniMax M2.5 and
  gpt-oss-20b text only. A text-only model is NEVER sent an image: routing sends images to the vision
  tier, and `engine.ts` `promptFor` refuses (`ai_image_text_only_model`) before the SDK is reached.
  When Kimi is throttled or down, GLM-5 answers without the image, its system prompt says the image
  was not read, and the result carries `notices: ["ai_image_not_read"]` (apps: `mobile.ai.notice.imageNotRead`,
  `console.assistant.notice.imageNotRead`). An image call never takes the provider fallback.
  Privacy: a `photo` must name every athlete it may show (`athleteIds`), and each needs BOTH a photo
  consent in force (`safety.photoConsents`) AND a current AI consent (`safety.aiConsents`), read on
  every call where the image enters the engine (`api.ts` `prepare`); otherwise the call is refused
  with `ai_image_consent_missing` before anything is spent or sent. The kind is the calling
  service's word, so `document` and `receipt` (no athlete consent) are honoured only from a
  capability on `NO_PERSON_IMAGE_CAPABILITIES` (empty today); from any other capability they are
  treated as a `photo` and the rule above applies. Images are never redacted, stored, logged or
  audited. No Bedrock video or audio.
  The Claude API keeps today's rule (the product's `small` hint → `ai.anthropic.smallModel`).
  Operators pick each tier's model on Ops → Flags → AI model tiers (only the tier's models are
  listed; a model with no offer in the Region is greyed); the write needs `platform_config`, a fresh
  second factor and a reason, and support refuses a model not offered in the Region in effect.
  `ai.bedrock.model` / `ai.bedrock.smallModel` were renamed to `ai.model.main` / `ai.model.fast`:
  config reads a value stored under an old key as the new key's (if the tier allows it) until the
  new key is written (`LEGACY_FLAG_MOVES`).
- Model fallback (`fallback.ts` `modelFallbackTrigger`, `api.ts` `fallbackFor`): a Bedrock call that
  is throttled (429), times out, is overloaded or gets a 5xx moves once to its tier's fallback model
  (`MODEL_TIER_FALLBACK`), same Region and tier, if that model is offered, priced and not remembered
  as failing; otherwise the provider fallback (never on a 429) may run. Never more than one per call.
  The provider fallback (Bedrock ↔ the Claude API) runs only while `ai.fallback.crossProvider` is on
  (default on; Ops → Flags, the audited flag door), and only where a first call could run: the AI
  route gate for the other provider's place and the academy's AI consent, read again.
  The fallback's `ai_usage` row carries the fallback model in `model`, the first model in
  `fallback_from` and why in `fallback_trigger`.
- Claude on Bedrock is PARKED (not granted by AWS on our account). The slot is data only:
  `MODEL_TIER_PARKED` names `eu.anthropic.claude-{opus,sonnet,haiku}-5-5` for deep / main / fast;
  turning one on = its `BEDROCK_MODEL_INFO` entry with adapter `converse` (the Converse API on
  `bedrock-runtime`; `engine.ts` `bedrockModel` already runs it, tested over
  `lib/ai/bedrock-converse-fake.ts`), an offer with `inference: "eu-profile"`, a price in a new
  table, the id on its tier's allow-list, and the processor in the legal text and the DPIA first.
- Staging smoke check: `POST /ai/operator/tier-smoke` (`tier-smoke.ts`; operators with a second
  factor) calls every allowed model once through the real Bedrock path and reports pass / fail /
  skipped per model. How to run it: `apps/academorix/docs/src/internal/runbooks/ai-incidents.md` §2.
- AI route gate (ACA-2523, reshaped by ACA-2616 r3; `bedrock-route-gate.ts`): where each provider
  may process follows the legal version in force (`LEGAL_VERSION`), as data (`LEGAL_AI_ROUTES`:
  legal version → approved provider and place). Legal v1.0, v1.0.1 and v1.0.2: Amazon Bedrock in
  eu-north-1 only, the Claude API in the United States (`inference_geo` "us") only. Versions are
  compared in full (1.0.2 ≠ 1.0.3); a version with no entry runs nothing (every call answers
  `ai_route_legal_version_unknown`), so a new legal version needs its approved list added here when
  it takes effect. Every engine is built through the gate (`engine.ts` `engineFor`) and every pick
  and provider fallback checks it; the Ops switch refuses to turn Bedrock on in a Region the text
  does not name; the operator console's generic flag write can't set the switch's flags (only
  switch Bedrock off); in production the provider decision reads it too. Default: Bedrock off.
- Tests never call a provider: the Claude path uses the fake engine / scripted steps, the Bedrock
  path the real Bedrock Mantle SDK over `lib/ai/bedrock-mantle-fake.ts` (`fakeAi().scriptBedrock`).
  `request-shape.test.ts` pins the exact request each provider receives.
- Bedrock transport (26 Nov 2026): Mantle, not the Converse API on `bedrock-runtime`. On our AWS
  account Converse answers GLM-5 with 400 "Operation not allowed" (its on-demand Converse quota for
  GLM-5 is 0 and not adjustable), while Mantle serves the same model in the same Region. Same
  model, same Region (eu-north-1), same key: a sub-processor endpoint note, not a residency change.
  Mantle authorises inference with the IAM action `bedrock-mantle:CreateInference`; the identity
  behind `BedrockApiKey` needs it.
- A provider failure is logged with its HTTP status, error type, kind and our fixed `reason` code
  (`providerFailureReason`; never the provider's text, never the prompt) and the caller gets
  `unavailable`, or `ai_model_unavailable` for a lasting account state.
- Owners / admins manage the switch, provider and monthly limit in the console at Settings → AI.
- Tests run a deterministic fake engine (test environment only) and need no secret.

```bash
encore test ./ai/...
```
