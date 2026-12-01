# AI launch switch-on: provider per environment (ACA-2132)

Owner ruling, confirmed by the CTO on 25 Nov 2026: **production runs the Claude API (Anthropic)
first**, `claude-sonnet-5-5` as the main model, `claude-haiku-5-5` as the small one, inference
geography `us`. Amazon Bedrock (Z.ai GLM-5) is the test and fallback provider behind
`ai.provider.bedrock`, **off in production**. Staging, dev and previews default to Bedrock with the
Claude API second. Names only; no secret values.

Related: `apps/academorix/help/src/internal/runbooks/ai-operator.md` (credits, pause, spend), `apps/academorix/help/src/internal/runbooks/ai-incidents.md`
(provider outage, rejected key), `apps/academorix/help/src/internal/runbooks/integrations-and-secrets.md` "Academorix AI providers".

## 1. What the code decides on its own

`services/platform/ai/src/modules/provider/functions/provider-policy.function.ts` `environmentDefaultProvider()` reads the Encore
environment name while `ai.provider.default` is unset (blank):

| Encore environment | Default provider | Second |
| --- | --- | --- |
| `production-gcp`, `prod-aws`, `production` (any name containing `prod`) | Claude API (`anthropic`) | Bedrock, only if allowed |
| `staging-gcp`, `staging-aws`, `staging`, `dev`, `pr<N>` previews | Bedrock (`zai.glm-5`) | Claude API |
| `local`, `encore test`, anything else | Claude API | Bedrock |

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
   (argument shapes: `apps/academorix/help/src/internal/runbooks/cloudflare-stream-setup.md` section 5). Never `encore secret set`
   by hand. An empty value means the provider is off.
3. **Credit.** console.anthropic.com → Billing → top up credit on the production organisation. With
   no credit every call fails and Settings → AI says "no credit left"; set a low-balance alert there.
4. **Leave Bedrock off.** `ai.provider.bedrock` stays **off** in production (the default). Do not set
   `BedrockApiKey` for production unless the owner decides a fallback is wanted.
5. **Flags** (Operator app → Flags, global): leave `ai.provider.default` unset (production follows
   its environment: Claude API). Then turn `ai.engine` **on** with a reason. This is the only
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
| Back to the Claude API | `ai.provider.default` = `anthropic` (or `ai.provider.bedrock` off) |
| One feature on the other provider | `ai.provider.byCapability`, e.g. `{"assistant.web":"anthropic"}` |

Web search, image understanding and prompt caching are the Claude API's only. The model, small
model and region of Bedrock are locked to GLM-5 in `eu-north-1`.
