# AI data lineage per route (draft for privacy and the owner)

Status: draft, 2 December 2026, ACA-2554 (legal v2.2 item T08). Written from the code on development
`be0676ecb1`, updated the same day for the owner's decision that the Claude API is the default route
and for the CTO's routing ruling (below). It answers the gap the T08 assessment named: for each place an Academorix AI call can go,
which fields are sent, what is logged, what is cached, how long each copy is kept, when a call fails over,
and which onward processors see it. It describes the build; it does not change it. Where this file and the
code disagree, the code is right and this file is out of date.

Companion documents: the retention schedule (`ai-retention.md`, its section 6 lists the provider settings
to file), the anonymisation risk assessment draft (`ai-anonymisation-risk-assessment.md`), the US inference
DPIA addendum (`dpia-ai-us-inference-addendum-2026-11-25.md`), the third-party models register
(`third-party-models.md`) and the sub-processor list (`sub-processors.md`).

**The default route (owner decision, 2 December 2026, FIG-88).** Claude models are not available to us on
Amazon Bedrock, so production AI runs on the **Anthropic Claude API in the United States** (R1, paid
account), under the processing the AI notice and the family consent already name ("Anthropic's Claude API
in the United States"). The model map made for both providers applies to both (section 1, step 5).
**Amazon Bedrock (R2), in Sweden (eu-north-1), is the mapped fallback route, not the default.** The
routing as the CTO ruled it (2 December 2026): non-athlete requests go to the Claude API (the default),
with Bedrock as the mapped fallback. Athlete data goes to the Bedrock non-Claude models in the model map
while the gate `ai.provider.anthropicAthleteData` is off (off in production, on in staging and
development, HIGH), whatever the academy picked in Settings, AI: the gate is the master over the academy's
provider choice (CTO ruling, 2 December 2026). The gate stays off in production unless counsel approves Anthropic's standard retention
and no-training terms for athlete data in writing; there is no zero-retention condition, because
Anthropic declined it. A non-athlete request that fails on Bedrock may retry once on the Claude API; an
athlete request never retries to Anthropic.

**Defaults and operator overrides (CTO rulings, 2 December 2026).** The gate's production default is off
in code: the flag catalogue (`@academorix/api`, `ai.provider.anthropicAthleteData`) says false for
production and true for development and staging, which hold test data only. The engine reads the gate
from the flag store only (`athleteDataGateOn`), so an unreachable flag store, a read that fails and a key
the store does not answer all mean off, and athlete data then goes to Bedrock or is refused. An
operator's per-capability provider override (`ai.provider.byCapability`) never carries athlete data to
the Claude API: an override to the Claude API on a capability that carries athlete data resolves to
Bedrock or to the typed refusal `ai_athlete_data_needs_bedrock`, gate on or off. Only the gate plus the
academy's own explicit Claude API choice sends athlete data there. Ops shows the line "Athlete data never
follows this override." under the override in Ops, Flags (`ops.flags.athleteDataNeverFollows`, all 15
languages). Every AI test that routes athlete data sets the gate explicitly, and the cases the gate must
not change run in both states; no test relies on an environment's default.

## 1. How a call picks its route

Every model call goes through the AI engine (`services/platform/ai`). No product calls a provider itself.
The engine decides in this order, per call, with no deploy needed to change any input:

1. **Legal route gate** (`bedrock-route-gate.function.ts`, `LEGAL_AI_ROUTES`). The legal version in force
   (`LEGAL_VERSION` in `@academorix/domain`, today 1.0.2) names the only places AI may process. Versions
   1.0.0, 1.0.1 and 1.0.2 name two: the Claude API with `inference_geo` "us", and Amazon Bedrock in
   eu-north-1 (Stockholm). A version with no entry runs nothing. The Bedrock route is Sweden (eu-north-1)
   and no other Bedrock Region is planned (CTO ruling, 2 December 2026).
2. **Residency rule** (`residency-rule.ts`, `residency-gate.ts`). The academy's data region must be known
   and live, the serving cell must be that region, and the region's processor policy must allow the
   provider at that place. An unreadable region refuses the call.
3. **Provider policy** (`provider-policy.function.ts`). The platform default is the Claude API
   (`ai.provider.default` = "anthropic" in every environment, ACA-2554; Bedrock from ACA-2892 until
   2 December). Bedrock runs only while `ai.provider.bedrock` is on (on in staging and production) and
   the academy accepted an AI notice that names Bedrock. A call that carries athlete data, or whose data
   class is unknown, runs on the Claude API only when both hold: the operator gate
   `ai.provider.anthropicAthleteData` is on (read from the flag store only through `athleteDataGateOn`:
   an unreadable store, a failed read or a key the store does not answer reads as off; the catalogue
   default is off in production, so it stays off until the CTO switches it on) AND the academy itself
   chose the Claude API in Settings, AI (`athleteDataMayUseAnthropic`). The gate is the master (CTO ruling, 2 December 2026):
   while it is off, such a call runs on the Bedrock non-Claude models of the model map whatever the
   academy picked, or is refused (`ai_athlete_data_needs_bedrock`) while Bedrock is off or can't serve
   the call, with no retry and no fallback to the Claude API (`fallback.function.ts`). The academy's
   setting is kept: it still steers calls without athlete data, and once the gate is on it steers
   athlete data too. An academy on the platform default or on Bedrock never has athlete data sent to
   the Claude API, gate or no gate; an operator setting never does either: neither the platform default
   nor a per-capability override (`ai.provider.byCapability`) to the Claude API moves a call with
   athlete data there, gate on or off. Such a call runs on Bedrock (`athlete_data_bedrock`), or is
   refused (`ai_athlete_data_needs_bedrock`) while Bedrock is off or lacks what the call needs (web
   search); an override on a capability without athlete data still moves it to the Claude API. Ops,
   Flags shows "Athlete data never follows this override." under `ai.provider.byCapability`. Console Settings, AI shows
   a line under the Claude API choice while the gate is off: athlete data stays on the in-region
   models.
4. **Consent and minors.** The academy's AI switch must be on with the current notice accepted. Each child
   in a call needs a current guardian AI consent; a child without one is counted, never sent. Images of a
   person also need a photo consent (`image-input.function.ts`).
5. **Model and tier** (`routing.function.ts`, `bedrock-offers.ts`). The capability picks the tier
   (`TIER_MAP`: deep, main or fast) on both providers (owner decision, 2 December 2026), else the
   product's own tier. On the Claude API, fast runs on the small model (`ai.anthropic.smallModel`) and
   main and deep on the main model (`ai.anthropic.model`); there is no deep Claude API model. On Bedrock
   a call with an image runs on the vision tier, and the tier's flag picks the model, checked against the
   allow-list of offers (a model in a Region with a confirmed price).

## 2. What every route shares

These hold on every route below, in every environment.

| Topic | What happens |
| --- | --- |
| Fields sent | Only what the product's context builder allow-lists for that capability (names, counts, dates, the record fields the task needs), plus the person's own question. Never contact details or document numbers by design. Never sent at all: medical and safeguarding records, message bodies, a child without a current guardian AI consent, an under-18 athlete's own questions. |
| Redaction | `redactPii` (`redact.function.ts`) replaces e-mail addresses, IBANs and any run of 9 or more digits (phone, card, identity numbers) with placeholders before the text leaves. Images are never redacted (they can't be); they go only with the consents above. Redaction is pseudonymisation, not anonymisation: names and context stay (see the anonymisation draft). |
| Our logs | Structured warnings name the provider, model id, capability, tier, failure kind, HTTP status, provider error type and our own fixed reason code. Never the prompt, the answer, a name, a tenant's data or the provider's own error text. |
| Our usage record | `ai_usage`, one row per call: who, capability, model, provider, token counts, cache and web-search counts, outcome, credit source. No text. Kept 13 months (academy floor), then folded into monthly totals without the user id (`ai-retention.md` §2). |
| Our audit | `ai.generated` with the actor, capability, model, the record ids read and counts. No text, no image. |
| Our caches | Rate-limit counters (`ai/rl/…`, about 70 minutes), the last known status of a provider and model (`ai/model-status/…`, 30 days, no tenant, no prompt), a question's budget (30 minutes), and in the assistant a paused question's conversation and record handles (15 minutes). The academy's data region is held in memory one minute per academy. No prompt or answer is kept by the engine. |
| What we keep of the text | Only what the person asked to keep: saved conversations, saved prompts and drafts in `services/insights/assistant` (90 days, `retention.ai.workingCopyDays`), and approved output in the record it was saved to. |
| Where our copies live | In the academy's own data region (the residency rule's step 3). Today that is Doha, Qatar (GCP me-central1) while the AWS move (owner, 1 December) is under way. |

## 3. The routes

### R1. Claude API, United States (Anthropic), the default route

| Topic | What happens |
| --- | --- |
| When | The platform default for non-athlete requests (`ai.provider.default` = "anthropic", owner decision 2 December 2026): every such call of an academy that follows the platform default, an academy that chose the Claude API, and Bedrock off. A call with athlete data runs here only while `ai.provider.anthropicAthleteData` is on and the academy chose the Claude API itself; the gate stays off in production unless counsel approves Anthropic's standard retention and no-training terms for athlete data in writing (CTO ruling, 2 December 2026), and until then such a call runs on R2. Also web mode (R3) and attachments of PDFs and other files Bedrock can't read. |
| Transport | `@ai-sdk/anthropic` straight to the Claude API, no gateway. The platform's API key (`secret`, read only through the engine's config), or the academy's own key (R4). |
| Location | `inference_geo` "us" (`ai.anthropic.inferenceGeo`). "global" needs `ai.anthropic.globalAssessed`, an attestation that the DPIA was revised first; off everywhere, and the route gate would refuse it under legal 1.0.x anyway. |
| Fields | As section 2. Image and file attachments go as short-lived signed HTTPS URLs (two minutes) that Anthropic fetches, or as base64 images; the URLs are never stored, logged or audited by us. |
| Provider-side caching | Prompt caching is on in staging and production (`ai.promptCaching`). The engine marks up to four cache breakpoints (tools, system, the public help corpus, the last message), so a question's later steps reread the earlier ones. Anthropic keeps that cache only for its short documented lifetime. Bedrock never gets cache markers. |
| Provider-side retention | No training on API data under Anthropic's commercial terms. Zero data retention: declined by Anthropic on 30 November 2026, so the standard API retention applies; it is not a condition of any route (CTO ruling, 2 December 2026; `ai-retention.md` §6). The period is to be stated in the DPA. |
| Provider safety fallback | `fallbacks: "default"` on models that support it: when Anthropic's safety classifiers decline a turn, Anthropic retries it on its recommended fallback model, inside the same request and location. |
| Failover | Bedrock is the mapped fallback route: our provider fallback can move a failed call (timeout, overload, 5xx) to Bedrock eu-north-1 once, on the capability's Bedrock tier, if `ai.fallback.crossProvider` is on and the route gate, residency and consent pass again. An academy that chose the Claude API itself never has a call moved to Bedrock. A call on the academy's own key never fails over. While the gate is off, no athlete-data call is ever moved to R1 (no retry, no fallback). |
| Onward processors | Anthropic's own sub-processors (its hosting providers) under its DPA. Web mode adds R3's search and fetch. |

### R2. Amazon Bedrock, eu-north-1 (Stockholm), the mapped fallback route

| Topic | What happens |
| --- | --- |
| When | Not the default (owner decision, 2 December 2026). An academy that chose Bedrock; an operator override to Bedrock; the provider fallback from R1; and, while `ai.provider.anthropicAthleteData` is off (always in production unless counsel approves in writing, section 1 note), every call with athlete data, on the non-Claude models in the model map (CTO ruling, 2 December 2026). |
| Transport | The Mantle Chat Completions endpoint (`bedrock-mantle.eu-north-1.api.aws`, `@ai-sdk/amazon-bedrock/mantle`) with the platform's Bedrock API key. The Converse adapter exists for models that need it; no model on an offer uses it today. |
| Models | Allow-listed offers in eu-north-1 only (`BEDROCK_OFFERS`): Z.ai GLM-5, Moonshot AI Kimi K2.5 (the only one that reads images), Z.ai GLM-4.7 Flash and MiniMax M2.5. Each tier's model is an operator flag checked against the list. |
| Location | `ai.bedrock.region`, eu-north-1 in every environment. US Regions have GLM-5 offers but the route gate refuses them under legal 1.0.x. |
| Fields | As section 2. Images only to the vision tier, base64, at most the model card's size. Bedrock is refused files and PDFs ("not available with this AI provider"). No web search. |
| Provider-side caching | None from us: no cache markers are sent. |
| Provider-side retention | AWS's stated rule for Bedrock: inputs and outputs are not passed to the model maker and not used to train the models. AWS's own service logging and abuse-detection retention follow the AWS terms; the setting record is to be filed (`ai-retention.md` §6). Bedrock model invocation logging is an AWS account setting, not code: it must stay off, and its state is one of the settings to file. |
| Failover | First a model fallback inside Bedrock, same Region and tier (`MODEL_TIER_FALLBACK`), on a timeout, overload, 5xx or a 429 throttle. If the vision model can't answer, GLM-5 answers without the image and says so. Only then, and never on a 429, a non-athlete request may retry once on R1, under the same checks as a first pick. An athlete request never retries to Anthropic (CTO ruling, 2 December 2026). |
| Onward processors | AWS (Amazon Web Services EMEA). The model makers (Z.ai, Moonshot AI, MiniMax) do not receive the data, by AWS's stated rule. |

### R3. Claude API web mode (search and fetch)

| Topic | What happens |
| --- | --- |
| When | The assistant's no-record mode (`mode: "web"`), only while `ai.webSearch` is on for the academy (off in production by default) and the operator's `ai.webSearch.allowedDomains` is not empty. Claude API only. |
| Fields | Instructions and one question. No function tools, no history, no tool results, no records, no attachments. Athlete data can't reach this route: a call with athlete data that needs web search is refused (`ai_athlete_data_needs_bedrock`). |
| Onward processors | Anthropic's server tools (`web_search`, `web_fetch`) limited to the allowed domains and a fixed number of uses. The search queries Claude writes go to Anthropic's search provider, and the fetched sites see a request from Anthropic. The search provider is Anthropic's sub-processor; name it in the DPA annex once Anthropic confirms it. |
| Retention and logs | As R1. The usage row counts searches, never the query. |

### R4. The academy's own Claude API key

| Topic | What happens |
| --- | --- |
| When | An academy stored its own Anthropic key (Settings, AI; sealed under the academy data key, `ai.academyKey.anthropic`). |
| Difference from R1 | Only who the provider bills, and whose Anthropic account holds the provider copy: the academy's. Every guard, redaction, consent and route gate rule is the same. |
| Failover | None. A failure on the academy's key is never retried on our keys or on Bedrock. |
| Retention | The academy's own agreement with Anthropic. Our usage row says `source = 'academy_key'`. |

### R5. No second Bedrock Region (CTO ruling, 2 December 2026)

The Bedrock route is Sweden, eu-north-1 (Stockholm), in every environment and under every legal version;
no other Bedrock Region is planned and no model needs picking for one. The legal v2.2 texts (approved in
`legal/v2.2`, not in force, no effective date) name a different Bedrock Region; those customer-facing
texts are corrected under ACA-3058, not by moving the route. When v2.2 takes effect, `LEGAL_AI_ROUTES`
gets a "2.2.0" entry naming exactly what the corrected text names.

### R6. Not our inference: MCP and channels

| Route | Where the model runs | What we send | Onward processors |
| --- | --- | --- | --- |
| MCP (the person's outside assistant) | The person's own AI provider, under their own agreement | Tool results the person's grants allow, under the residency and consent rules | Whoever runs the person's assistant; we are not the controller of that model call |
| Channels (WhatsApp, Telegram, Apple messaging, inbound mail) | R1 (the default) or R2 as above | The channel message carries the answer | The channel provider (for example Meta for WhatsApp). The academy must record that provider at that place first (`assistant_channel_providers`), and the provider must be on the processor register with a confirmed place |

### R7. Not text models: video and avatars

Video analysis GPU work (ADR 0041) and stylised avatars run outside the text engine and have their own
assessments: `dpia-video-analysis.md` and `dpia-stylised-avatars.md`. The engine only admits and meters them
(`ai.admitExternal`). Stylised avatars use a local fake provider only until their DPIA is signed off.

## 4. Open items

| Item | Who |
| --- | --- |
| File the signed no-training vendor settings (`ai-retention.md` §6; zero data retention was declined by Anthropic and is not a condition) | needs owner, with Anthropic and AWS |
| Keep `ai.provider.anthropicAthleteData` off in production unless counsel approves Anthropic's standard retention and no-training terms for athlete data in writing (section 1) | the CTO, on counsel's written approval |
| Bring the customer-facing consent, legal and privacy texts that still call Bedrock the default, or name another Bedrock Region, into line with this routing (ACA-3058) | privacy and legal, owner approval |
| State the Claude API standard retention period in the DPA and the privacy notice | needs owner |
| Name Anthropic's web search provider in the DPA annex (R3) | Anthropic to confirm, then privacy |
| Review this file against the code before v2.2 takes effect | privacy |
