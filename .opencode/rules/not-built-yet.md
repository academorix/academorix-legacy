# Not built — do not add these "helpfully"

Source: owner rule `~/.claude/rules/not-built-yet.md` (Basalt ADR-0090) and `docs/adr/`. If a task
seems to need one, stop and ask the owner / coordinator; do not introduce it.

| Do not introduce | Use instead |
| --- | --- |
| A second Encore app per product, Nest.js, a Worker or gateway in the API path | One Encore app, its gateway + `authHandler` |
| A runtime schema engine, SDUI, JSONB-for-everything | Coded resources + build-time codegen; custom fields via `attributes` |
| Fixed `organization_id` / `branch_id` / `team_id` | `scope_id` + `scope_path` |
| OpenFGA / SpiceDB / Cedar service | in-house `iam.check()` |
| Prisma, Drizzle, raw query builders | the repo's ORM pattern over Encore's `SQLDatabase` |
| A mutable wallet balance column | double-entry ledger, derived balance |
| Paddle / any Merchant of Record | Stripe Connect **direct charges** (ADR [0006](../../docs/adr/0006-academorix-pay-and-subscription-billing.md)) |
| A sync engine (RxDB, ElectricSQL, PowerSync…) | mutation queue with idempotency keys |
| Typesense / Meilisearch / OpenSearch | Postgres `pg_trgm` + FTS |
| R2, GCS, a storage SDK | Encore object storage → S3 |
| Python/LangGraph assistant, Mastra, an AI gateway | `services/platform/ai` on the AI SDK core (ADR [0007](../../docs/adr/0007-ai-engine.md)) |
| A shared React component library across web and native | share types, client, validation, tokens — not components |
| A bigint PK layer | UUIDv7 + prefixed public ids |
| Doppler, a second vault, secret values in files | `secret()` + Infisical `/agents` and `/ci` |
| Expo Observe | Expo Insights only (ADR [0028](../../docs/adr/0028-expo-insights-no-observe.md)) |
| New dependencies in a builder task | ask; builders never edit `package.json` / `pnpm-lock.yaml` |
