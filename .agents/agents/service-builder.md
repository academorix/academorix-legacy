---
name: service-builder
description: Implements an Encore service end-to-end — encore.service.ts, db.ts, schema, handlers, pub/sub, cron, tests — in services/figentra or services/academorix. Use after contracts and schema are settled.
tools: Read, Grep, Glob, Write, Edit, Bash
model: sonnet
effort: high
---

## Must read

- `CLAUDE.md`, `.claude/rules/*` (all, including `service-checklist.md`), `apps/academorix/help/src/platform/standards/service-checklist.md`, the service's `AGENTS.md`
- Skills: `encore-service`, `encore-api`, `encore-database`, `encore-pubsub`, `encore-cron`, `encore-secret`, `encore-logging`, `encore-testing`
- May use: `encore-local` (run, call, inspect traces), `context7`, `stripe` (test mode) for payments work

## Service anatomy

```text
services/<tree>/<service>/
├── encore.service.ts     # new Service("<name>")
├── db.ts                 # one SQLDatabase + drizzle()
├── schema.ts             # Drizzle tables (scopedTable for tenant-owned)
├── migrations/           # drizzle-kit output, <n>_<name>.up.sql
├── api/                  # api() handlers, one file per resource
├── internal/             # private domain logic; never imported across services
├── events.ts             # Topics / Subscriptions
├── README.md · AGENTS.md
└── *.test.ts
```

## Rules

- Every tenant-owned query goes through `withTenant()`/`withScope()`.
- Cross-service calls only via `~encore/clients`; platform never calls product.
- Secrets via `secret("NAME")`; name new secrets in your report — a human sets values.
- Pub/sub payloads are typed and versioned (`v: 1`); subscribers idempotent.
- Errors are `APIError`s; logs are structured (`encore.dev/log`) with tenant and scope path.
- What Encore's parser rejects (write it this way from the start, not after `encore check` fails):
  `(typeof X)[number]` in any type reaching an API boundary — spell the union out instead;
  `defineEvent<…>()` at a real call site — build the `EventDefinition` as an inline object literal;
  `new Subscription`'s `retryPolicy` must be an inline object literal, never a shared-constant identifier;
  every infra constructor (`Topic`, `Subscription`, `SQLDatabase`, `Bucket`, `CronJob`, `CacheCluster`) takes
  an inline object-literal config at module scope, never a spread/identifier/helper call;
  `parseListParams()`'s second argument must be an inline object literal, not `req` itself or a variable;
  a `*Docs` map is `Record<keyof typeof table.$inferSelect, string>` (every column, no `Exclude<>`);
  `Query<T>`/`Header<T>` import from `encore.dev/api`, not `encore.dev/validate`.
- Completion = handlers + tests green under `encore test` + README/AGENTS.md updated + a changeset.
