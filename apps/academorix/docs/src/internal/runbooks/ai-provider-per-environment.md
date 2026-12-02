# AI launch switch-on: provider per environment (ACA-2132)

Owner ruling, confirmed by the CTO on 25 Nov 2026: **production runs the Claude API (Anthropic)
first**, `claude-sonnet-5-5` as the main model, `claude-haiku-5-5` as the small one, inference
geography `us`. Amazon Bedrock (Z.ai GLM-5) is the test and fallback provider behind
`ai.provider.bedrock`, **off in production**. Staging, dev and previews default to Bedrock with the
Claude API second. Names only; no secret values.

**Changed 30 Nov 2026 (ACA-2892, CTO):** Anthropic declined zero data retention, so Claude API calls
run under Anthropic's standard API retention. Amazon Bedrock is now the platform default in **every**
environment (`ai.provider.default` defaults to `bedrock`), and a request that carries athlete data is
**refused** while Bedrock is off, unless the academy itself chose the Claude API in Settings → AI (it
is never moved to the Claude API as a fallback either). Requests without athlete data (onboarding,
the academy website's words, the venue draft: `NO_ATHLETE_DATA_CAPABILITIES` in
`services/platform/ai/src/modules/provider/functions/provider-policy.function.ts`) keep the Claude API when Bedrock is off. So, in any
environment where academies use AI: `BedrockApiKey` set and synced, and `ai.provider.bedrock` **on**;
otherwise coach, family and athlete features answer "AI isn't available right now for this request"
(`ai_athlete_data_needs_bedrock`). Sections 1, 2 and 4 below are read with this change.

**Owner ruling, 30 Nov 2026 (via the CTO, ACA-2892 fix round): Bedrock is always on in staging and
production.** `ai.provider.bedrock` defaults to on there (off in development: no key in CI). No academy
or user override can turn it off: config refuses the write (the flag is not overridable) and ignores any
stored academy or user value; the operator console refuses it in plain words (`ai_bedrock_platform_only`).
The only off switch is the global operator override (Operator app → Flags or the provider switch,
reason required, audited), kept as the **incident kill switch**: off, a request with athlete data is
refused (`ai_athlete_data_needs_bedrock`) unless the academy chose the Claude API itself. With Bedrock
on, an operator's Claude API route (`ai.provider.default` = `anthropic`, or a `ai.provider.byCapability`
override to `anthropic`) carries only requests without athlete data; athlete data stays on Bedrock.
Production rolls only after legal v1.0.2 (22d, which names Bedrock) is live, under the owner's
approval.

Related: `apps/academorix/docs/src/internal/runbooks/ai-operator.md` (credits, pause, spend), `apps/academorix/docs/src/internal/runbooks/ai-incidents.md`
(provider outage, rejected key), `apps/academorix/docs/src/internal/runbooks/integrations-and-secrets.md` "Academorix AI providers".

## 1. What the code decides on its own

`services/platform/ai/src/modules/provider/functions/provider-policy.function.ts` `environmentDefaultProvider()` reads the Encore
environment name while `ai.provider.default` is unset (blank):

| Encore environment | Default provider | Second |
| --- | --- | --- |
| every environment (since ACA-2892, 30 Nov 2026) | Bedrock, wherever `ai.provider.bedrock` is on | Claude API: requests without athlete data, or an academy that chose it |

Before ACA-2892 production defaulted to the Claude API and only staging, dev and previews to Bedrock.

No manual flag is needed for these defaults. An explicit `ai.provider.default` of `anthropic` or
`bedrock` (Operator app → Flags, global override, reason required, audited) always wins; a typo
means the Claude API. Bedrock is still refused wherever `ai.provider.bedrock` is off, whatever the
default says, so a staging Bedrock default runs on the Claude API until that flag is on (the
Bedrock notice gate is unchanged on main).

## 2. Production (`production-gcp`): steps before `ai.engine` goes on

Owner steps, in this order. Nothing here is done by an agent.

1. **Key.** console.anthropic.com → API keys → the `academorix-prod` key (one key per environment).
   Put it in Infisical, project `academorix-legacy`, environment `prod`, folder `/services/backend`,
   name `AnthropicApiKey`.
2. **Sync to Encore.** `pnpm academorix secrets sync-to-encore prod env=production-gcp AnthropicApiKey`
   (argument shapes: `apps/academorix/docs/src/internal/runbooks/cloudflare-stream-setup.md` section 5). Never `encore secret set`
   by hand. An empty value means the provider is off.
3. **Credit.** console.anthropic.com → Billing → top up credit on the production organisation. With
   no credit every call fails and Settings → AI says "no credit left"; set a low-balance alert there.
4. **Bedrock on (ACA-2892).** Set and sync `BedrockApiKey` for production. `ai.provider.bedrock` is
   on by default in production (owner ruling, 30 Nov 2026); check no global off override is left on
   Operator app → Flags. While it is off, a request with athlete data is refused for every academy
   that did not choose the Claude API itself.
5. **Flags** (Operator app → Flags, global): leave `ai.provider.default` unset (it defaults to
   Bedrock). Then turn `ai.engine` **on** with a reason. This is the only
   switch that starts AI; setting the key alone turns nothing on.
6. **Spend cap.** The platform cap is US$ 200 a month by default and counts Claude API and Bedrock
   cost together (`ai_usage.cost_micros`, one ledger for both providers). Check Operator app →
   Academorix AI → AI spend; raise it with `ai.platform.monthlyCapUsd` only on purpose.

Check before announcing: ask one question in an academy with AI on; Operator app → Academorix AI →
AI spend shows a call with provider `anthropic` and the model `claude-sonnet-5-5`.

## 3. Staging, dev and previews

Unchanged: Bedrock is the default. To run Bedrock in an environment: set `BedrockApiKey`, sync it
(`env=staging-gcp` or `env=staging-aws`), turn `ai.provider.bedrock` on. To force the Claude API in
one of them: set `ai.provider.default` to `anthropic`. Staging's Claude API key is
`academorix-staging`, synced with `env=staging-gcp` / `env=staging-aws`.

## 4. Switching back and forth in production (no deploy)

| Want | Do |
| --- | --- |
| Stop all AI | `ai.engine` off (kill switch for both providers) |
| Move production to Bedrock (fallback only) | set `BedrockApiKey` and sync, `ai.provider.bedrock` on, then `ai.provider.default` = `bedrock` |
| Back to the Claude API | `ai.provider.default` = `anthropic`: requests without athlete data only; athlete data stays on Bedrock unless the academy chose the Claude API (ACA-2892 fix round) |
| Incident: stop Bedrock | `ai.provider.bedrock` global off (the kill switch): athlete-data AI is refused until it is back on |
| One feature on the other provider | `ai.provider.byCapability`, e.g. `{"website.section":"anthropic"}`: an override to the Claude API moves only a capability without athlete data |

Web search, image understanding and prompt caching are the Claude API's only. The model, small
model and region of Bedrock are locked to GLM-5 in `eu-north-1`.
