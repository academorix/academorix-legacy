# ai

The platform AI engine (os tier, `docs/adr/0007-ai-engine.md`). Product-agnostic: providers,
per-academy enablement, rate limits, metering, PII redaction and the audit of each model call.
Product capabilities live in `services/insights/assistant`, which calls this service.

| Endpoint              | Who                                                     | What                                                     |
| --------------------- | ------------------------------------------------------- | -------------------------------------------------------- |
| `ai.generate`         | internal (`~encore/clients`), runs as the caller        | one model call → `{ id, text, aiGenerated, model, … }`   |
| `ai.stream`           | internal `streamInOut`                                  | the same, as `delta` frames then `done` / `error`        |
| `ai.step`             | internal `streamInOut`                                  | one model step of a product tool loop (`step` frame in; `part` frames, then `done` / `error`) |
| `ai.stepOnce`         | internal, **tests only** (refused elsewhere)            | the same step (`runStep`), its frames returned together: `encore test` can't open the authenticated `ai.step` stream |
| `GET /ai/settings`    | any member (`enabled`); `settings.tenant.view` for more | switch, provider, which secrets are set, cap, month usage |
| `PUT /ai/settings`    | `settings.tenant.edit` (owner / admin)                  | turn on/off, provider, monthly cap; idempotent; audited  |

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

Model routing and caching (plan item 8, every flag off by default): `tier: "small"` on
`ai.generate` or a step runs on `ai.anthropic.smallModel` / `ai.bedrock.smallModel` only while
`ai.routing.smallModel` is on (`routing.ts`), else on the main model; a Haiku-class model gets no
`fallbacks`. With `ai.promptCaching` on, a step's last tool, system blocks and last message carry
`cache_control` (≤ 4 breakpoints, `step-call.ts` `assembleStep`); cache reads count at a tenth of
the question's budget. `cachedContext` on a step (≤ 120 000 characters, redacted) is reference
text the engine adds as a labelled system block after the product's instructions (the
assistant's public help corpus, item 7).

Web mode (plan item 11, off by default): a step with `mode: "web"` gets the Claude API's web
search (`web_search_20260209`, ≤ 3 uses) and web fetch (`web_fetch_20260318`, ≤ 2 uses) limited to
`ai.webSearch.allowedDomains` (comma list, `services/lib/ai/web-domains.ts`), only while
`ai.webSearch` is on for the academy and the list is not empty; otherwise `failed_precondition`
"Web search is not available" before anything is spent. The call may hold system text and one
question only; Bedrock answers "Web search runs on the Claude API only". `source` parts come back
(http(s) only); provider-run tool calls are counted into `server_tool_uses`, never forwarded.

Stable refusals: `failed_precondition` "Academorix AI is turned off for this academy",
`failed_precondition` "AI provider <p> is not configured: set the <Secret> secret",
`resource_exhausted` "This academy has used this month's AI allowance" / the shared rate-limit
message, `unavailable` when the provider fails.

## Secrets and config

- `BedrockApiKey` (default provider), `AnthropicApiKey` — `encore secret set --type <env> <Name>`.
- `config.ts`: `BEDROCK_REGION` (`eu-west-1`, where the backend runs), `BEDROCK_BASE_URL` (Claude in
  Amazon Bedrock: the Anthropic Messages API at `bedrock-runtime.eu-west-1.amazonaws.com/anthropic`)
  and the model ids (`eu.anthropic.claude-sonnet-5-5` / `claude-sonnet-5-5`). Not secret. Sonnet 5.5
  is not on `bedrock-mantle` in any EU Region and has no in-Region option in eu-west-1, so it runs
  on the EU geo profile (requests stay in EU Regions) — see the
  [model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-sonnet-5-5.html).
  The Bedrock API key is sent as `x-api-key`; it needs `bedrock:InvokeModel` on the `eu.` inference
  profile and its EU destination models, plus `bedrock:CallWithBearerToken`.
- A provider failure is logged with its HTTP status and error message (never the prompt) and the
  caller gets `unavailable`.
- Owners / admins manage the switch, provider and monthly limit in the console at Settings → AI.
- Tests run a deterministic fake engine (test environment only) and need no secret.

```bash
encore test ./ai/...
```
