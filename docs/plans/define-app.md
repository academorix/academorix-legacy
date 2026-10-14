# `defineApp` / `defineService` + `figentra encore` CLI — design brief (2026-10-14, post-launch)

Status: proposed. Backlog 14.17. Not for launch week.

## Problem

Encore's compiler reads source without running it, so every primitive must be a top-level `new X("literal", {
literal })`: `new Service`, `new SQLDatabase`, `new Topic`, `new Subscription`, `new CronJob`, cache keyspaces,
`encore.app`. That buys build-time provisioning, generated clients and stable resource identities (the name *is*
the database). It costs us: no factories, presets or shared defaults; ~60–120 lines of copied boilerplate per
service × 36 services; and hand-kept files (`services/inventory.json`, `TOPICS.md`, the secrets list).
Copy-paste drift there is a regular review finding (a missing tenant wrapper on a subscription, an idempotency
store with the wrong key pattern, an inconsistent middleware list).

## Decision

Keep the NestJS **shape** (a `main.ts`-style app definition, modules, providers, global middleware) but evaluate
it **at build time with a CLI**, not at server start. The CLI writes the literal files Encore reads; Encore itself
is untouched. No NestJS dependency (not-built list); no wrapper around `api()`.

| Option | Verdict |
| --- | --- |
| Factory at startup, NestJS-style | Impossible: Encore never sees infrastructure created at runtime |
| Wrapper framework replacing `api()` | Breaks Encore's type parsing, clients and tracing — a fork |
| Per-service generation only | Works, but app-wide defaults and the gateway stay hand-kept |
| **`app.ts` + `service.def.ts` + CLI** | **Chosen**: NestJS ergonomics, Encore unchanged, one CLI replaces several scripts |
| Encore evaluates `defineApp` natively | The ideal end state — ask under the partnership (14.9); the generator then disappears |

## Mapping

| NestJS | Here | When it runs |
| --- | --- | --- |
| `main.ts` / `NestFactory.create(AppModule)` | `services/<product>/app.ts` → `defineApp()` | build time (CLI) |
| `@Module` | `service.def.ts` → `defineService()` | build time (CLI) |
| Controllers | `api-*.ts` (`api()`), unchanged | runtime |
| Providers | `providers` map: typed lazy factories | runtime, on first use |
| Guards / interceptors / `app.use()` | `middlewares` (app defaults + per service) | runtime |
| `enableCors()` | `gateway` in `defineApp` → generated `encore.app` | build time |
| `ScheduleModule` / events | `cron`, `topics`, `subscriptions`, `workflows` | build time → literals |
| `nest generate` | `figentra encore new service` | CLI |

Rule: **build time decides infrastructure; runtime only wires dependencies.**

## `app.ts`

```ts
import { defineApp, discover } from "@academorix/backend-kit/define";
import { standardService } from "./lib/presets";

export default defineApp({
  id: "academorix",                                  // one Encore app per product (ADR-0033)
  gateway: {
    cors: { allowOrigins: ["https://*.academorix.com"], allowCredentials: true },
    auth: "platform/identity#authHandler",           // the one authHandler
  },
  defaults: {
    preset: standardService,                         // middlewares, idempotency store, rate limits
    idempotency: "required",
    events: { deliveryGuarantee: "at-least-once", versioned: true },
  },
  services: discover("**/service.def.ts"),
  secrets: { source: "infisical:/services/backend" }, // names only — feeds sync-to-encore.sh
});
```

## `service.def.ts`

```ts
export default defineService({
  name: "equipment",
  db: true,                                          // → SQLDatabase("equipment", { migrations: "./migrations" })
  providers: {
    clock: () => systemClock,
    loans: ({ orm, clock }) => new LoanService(orm, clock),   // typed from the other providers
  },
  topics: { loanReturned: topic<LoanReturnedV1>("equipment.loan-returned") },
  subscriptions: { archived: subscribe(athleteArchived, { handler: "onAthleteArchived" }) },
  cron: { overdue: cron({ title: "Loans: mark overdue", schedule: "0 7 * * *", endpoint: "markOverdue" }) },
  cache: { lendRate: keyspace.int({ pattern: "lend-rate/:tenant/:user/:window", expiry: { minutes: 1 } }) },
  workflows: [lendKitWorkflow],                      // 14.15 adds its tick topic + cron
});
```

Providers are plain typed factory functions, memoised per instance — no DI library. `@stackra/container` (Basalt,
not in this repo) is an option later if providers need scopes or overrides beyond tests; not a prerequisite.

## Generated files (literals, `@generated` header, never edited)

Per service: `encore.service.ts`, `db.ts`, `events.ts` (types re-exported from hand-written `contracts.ts`),
`cache.ts` (idempotency store from the preset), `jobs.ts`, `subscriptions.ts` (each handler wrapped in
`withTenant` from `msg.tenantId`), `container.ts` (`inject("loans")`). App-wide: `services/encore.app` (gateway,
CORS), `services/inventory.json`, `TOPICS.md`, the secrets manifest (names). A worked example of every generated
file: `docs/plans/define-app-example.md`.

Hand-written, unchanged: `api-*.ts`, `handlers.ts`, `contracts.ts`, `entities.ts`, `migrations/`, tests,
`README.md`, `AGENTS.md`.

## CLI

```
figentra encore new service equipment --group academy   # def + README + AGENTS.md + isolation test skeleton
figentra encore gen                                      # evaluate app.ts, write every generated file
figentra encore gen --check                              # CI: fail on drift (absorbs gen:client:check)
figentra encore doctor                                   # unused secrets, orphan topics, missing isolation tests
```

`gen` also drives the API client → hooks → Refine provider chain (14.1–14.5) and is the same tool as the
encore-compose plan (`figentra encore compose`, owned by Figentra CI): `figentra.yaml` says which app a service
belongs to; `service.def.ts` says what the service is.

## Validation the CLI enforces

- Names: unique, kebab-case, stable (a rename is reported as "new resource + old one orphaned", needs `--allow-rename`).
- Handlers and endpoints named in a definition exist and have the right types.
- Topics carry a versioned event type; subscriptions are idempotent-by-contract (dedupe key present).
- No product literals in presets that live in shared packages (shared-package rule).
- Every service with `db: true` has `isolation.test.ts` once a scoped table exists.

## Delivery (post-launch)

1. `defineService` + `gen` + `--check` for one service (equipment-sized); generated output byte-identical to the
   hand-written files it replaces.
2. `defineApp` + generated `encore.app`, `inventory.json`, `TOPICS.md`.
3. Providers + `container.ts`.
4. Move the remaining services one at a time — GLM, one brief per service group, checked by `--check`.
5. `new` + `doctor`.
6. Fold `gen:client` and the hooks generator in.

## Risks

- One more build step; generated files appear in diffs (mitigated: one header, `--check`).
- A bug in the generator hits every service at once — step 1's byte-identical comparison is the guard.
- Encore may change its static rules; the generator is the single place to adapt.
