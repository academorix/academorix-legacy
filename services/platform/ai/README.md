# ai

The platform AI engine (os tier, `docs/adr/0007-ai-engine.md`). Product-agnostic: providers,
per-academy enablement, rate limits, metering, PII redaction and the audit of each model call.
Product capabilities live in `services/insights/assistant`, which calls this service.

| Endpoint              | Who                                                     | What                                                     |
| --------------------- | ------------------------------------------------------- | -------------------------------------------------------- |
| `ai.generate`         | internal (`~encore/clients`), runs as the caller        | one model call → `{ id, text, aiGenerated, model, … }`   |
| `ai.stream`           | internal `streamInOut`                                  | the same, as `delta` frames then `done` / `error`        |
| `GET /ai/settings`    | any member (`enabled`); `settings.tenant.view` for more | switch, provider, which secrets are set, cap, month usage |
| `PUT /ai/settings`    | `settings.tenant.edit` (owner / admin)                  | turn on/off, provider, monthly cap; idempotent; audited  |

Every call: academy switch on (no row = off) → provider secret set → 20 calls/min per user, 600/h
per academy → monthly cap → redact (`redact.ts`) → provider via the Vercel AI SDK (`engine.ts`) →
one `ai_usage` row + one `ai.generated` audit record with counts only.

Stable refusals: `failed_precondition` "Academorix AI is turned off for this academy",
`failed_precondition` "AI provider <p> is not configured: set the <Secret> secret",
`resource_exhausted` "This academy has used this month's AI allowance" / the shared rate-limit
message, `unavailable` when the provider fails.

## Secrets and config

- `BedrockApiKey` (default provider), `AnthropicApiKey` — `encore secret set --type <env> <Name>`.
- `config.ts`: `BEDROCK_REGION` (`eu-west-1`, where the backend runs) and the model ids; Bedrock
  uses the EU cross-region inference profile (`eu.anthropic.claude-sonnet-5-5`). Not secret.
- Tests run a deterministic fake engine (test environment only) and need no secret.

```bash
encore test ./ai/...
```
