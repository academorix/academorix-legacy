# 0019 — `defineEndpoint()` + one endpoint registry, emitted by encore-compose

- Status: Proposed (accept with rows 14.17 and 14.22)
- Superseded by: ADR 0050, 2026-11-16
- Date: 2026-10-17
- Deciders: owner (to accept), CI agent (encore-compose owner); drafted by Claude
- Design brief: [`docs/plans/define-app.md`](../plans/define-app.md), worked example
  [`docs/plans/define-app-example.md`](../plans/define-app-example.md). Infrastructure generation is recorded by
  the encore-compose plan itself; this ADR covers only endpoints and the registry.

## Context

Encore reads source without running it, so every primitive is a top-level literal. encore-compose
(`figentra.yaml` per service → `figentra encore compose [--check]`) generates the infrastructure files, but two
things have no home: where each endpoint's method, path, auth and exposure are declared, and the metadata Encore
doesn't carry — resource and invalidations (hooks, Refine), permission key, sensitivity, audit action,
idempotency, AI/MCP tool exposure. Each consumer keeps its own list, or none. The first draft (`defineApp()` in
`app.ts`, `service.def.ts`, `figentra encore gen`, a generated `container.ts`) duplicated compose.

## Decision

1. **`defineEndpoint(options, handler)`** in a package's `src/api/` (from `@academorix/backend-kit/endpoint`).
   Options: `method`, `path`, `auth`, `expose`, `resource`, `invalidates`, `idempotent`, `permission`,
   `sensitive`, `audit`, `tool`. Request/response types come from the handler signature.
2. **Build time only.** Compose evaluates the options (they must be literal-serialisable; anything else is
   rejected) and emits a literal `api({ … }, (req) => h.run(req))` per endpoint. No runtime route/controller
   layer — `api()` stays the route, so static parsing, the typed client and tracing are untouched.
3. **One registry per app**: `services/endpoints.json`, committed and `--check`ed, read by the hooks generator
   (ADR-0018), the Refine provider, the permission catalog, AI/MCP tools, ⌘K and the API docs / `inventory.json`.
4. **Validation in compose**: every write is `idempotent` and has a `permission` and an `audit` action; every
   `sensitive` endpoint is excluded from tools.
5. **App-level defaults** (middlewares, idempotency store, rate limits, delivery guarantee) live in the
   `kind-encore-app` manifest; the gateway / CORS stays there too (one gateway per product).
6. **No DI container** — plain lazily created objects; tests swap providers through the registries (ADR-0017).
7. **Superseded**: `app.ts` / `defineApp()`, `service.def.ts`, `figentra encore gen`, generated `container.ts`,
   hand-written `resources.ts`.

## Consequences

- Endpoint metadata is declared once, beside the handler; every consumer reads the same file.
- Depends on encore-compose shipping the manifest additions (row 14.22: endpoint options + `endpoints.json`,
  presets in `kind-encore-app`, `workflows: true`, event `version` validation).
- Delivery: one service first with a byte-identical generated `api.ts`, then the registry consumers, then
  services by group (structure Wave C, 14.23).

## Rejected

- A runtime route/controller wrapper around `api()` (breaks Encore's static parser and the typed client).
- A second generator beside compose (`figentra encore gen`) — two engines, two checks.
- Keeping metadata in each consumer (the status quo: drift).

## Revival trigger

Revisit if Encore adds first-class endpoint metadata/tags to its own `api()` options and app metadata — then the
registry is read from Encore and `defineEndpoint()` shrinks to a type helper.
