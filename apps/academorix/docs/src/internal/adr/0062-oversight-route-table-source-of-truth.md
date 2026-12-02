# 0062 — The route table is the source of truth for Oversight's HTTP surface

- Status: Proposed
- Date: 2026-11-16
- Deciders: owner (contract first, demo then backend: 14 and 16 Nov); Claude (design)
- Builds on: ADR 0018 (generated hooks), ADR 0019 (`defineEndpoint` and `services/endpoints.json`)
- Related: ADR 0060 (the package), ADR 0063 (wire protocol), ADR 0066 (service plan); the platform-foundations
  plan (`cbc6fc6270:docs/plans/platform-foundations-2026-11-16.md`, rows F1 and F13) proposes ADR 0050, which would change
  how ADR 0018 and 0019 stand; this record follows whatever 0050 decides about the catalogue

## Context

ADR 0019 declares an endpoint beside its handler and emits `services/endpoints.json`, from which the hooks
(ADR 0018) are generated: the service comes first. Oversight has no service. Its contract, adapters and
screens were built first, so something must say, for each of the 353 calls (285 when this was written), how it travels (verb, path, where
each field goes, headers, level, who, step-up, idempotency, success status), and the future service must
match it exactly. `services/endpoints.json` has no `oversight.*` entry today and has no fields for level,
who, step-up or governed writes.

## Decision

1. **`OVERSIGHT_ROUTES` is the source.** `packages/academorix/oversight-api/src/http/routes.ts` has one
   `RouteSpec` per call (`Record<OversightMethod, RouteSpec>`): `verb`, `path` with `:param` names that are
   fields of the input, `pathParams` / `query` / `body`, `headers`, `level` / `levels`, `who`, `session`
   (`none`, `official`, `portal`, `either`), `idempotent`, `stepUp`, `success` (`200`, `201`, `202` with `async`,
   `204`), `governed`, `deprecated`, `demoOnly`, `providerSide`, `service` (`oversight`, `identity` or `tenancy`: who owns the route), `note`. A read is a `GET` unless listed in
   `OVERSIGHT_READ_EXCEPTIONS` with its reason. Today: 353 calls, 186 writes (307 owned by `oversight`, 44 by `identity`, 2 by `tenancy`).
2. **Everything else is generated or checked from it** (`pnpm --filter @academorix/oversight-api gen:spec`,
   `gen:spec:check`):
   - the route tables and the contents table in `apps/academorix/docs/src/internal/specs/oversight-api.md` (between `gen:routes` markers);
   - `apps/academorix/docs/src/internal/specs/oversight-api.openapi.json` (OpenAPI 3.1, one operation per call, `x-oversight` for level,
     who, step-up, idempotent, async, governed);
   - `src/http/schemas.generated.json` (JSON Schema 2020-12 of every input and output, from the TypeScript
     types through the compiler API);
   - `src/contract.spec-drift.test.ts` fails when the table, the contract, the step-up and write registries, a
     generated file or a fixture error reason missing from the spec disagree.
3. **The clients are built from it.** The generic HTTP adapter (`src/http/adapter.ts`) builds every call from
   its `RouteSpec`, with no body per call; the transport (`transport.ts`) owns headers, retries and the status
   map (ADR 0063); the mock server (`mock-server.ts`) answers the HTTP form from the fixture; the parity test
   compares both worlds.
4. **The service is built to it.** `services/oversight` (ADR 0066) declares one Encore `api({ ... })` per
   route as a top-level literal (Encore reads source without running it, ADR 0019), with request and response
   types from the contract. Skeletons are generated from the table into a new directory and committed; a check
   fails when a service endpoint's method, path, exposure or idempotency differs from its route. Handler
   bodies are written by hand. The OpenAPI and JSON Schema files are the review artefacts and the mock
   server's input.
5. **Relation to the endpoint registry.** The route table does not replace `services/endpoints.json`; it feeds
   it. A script (not yet written; row 21.1) diffs the registry's `oversight.*` entries (method, path,
   `idempotent`) with `OVERSIGHT_ROUTES`, so the inventory (`tools/scripts/api-inventory.mjs`,
   `endpoint-registry.mjs`) and the route table cannot disagree. If ADR 0050 replaces the hand registry with
   a catalogue extracted from code, the route table becomes one of its inputs, still checked.
6. **Hooks stay hand-written.** Oversight does not use ADR 0018's generator; its hooks (`src/react/*.ts`) add
   the idempotency key, revision and cancellation themselves, and query keys exist in `hooks.ts` only.

## Consequences

- A new call is one route, then `gen:spec`, then the fixture and a test; the drift test blocks a stale file.
- Two registries describe one API until the diff script exists. The direction is inverted (client first), so
  a service built by hand could disagree with a registry entry; the check in point 4 catches it.
- The route table is about 5,000 lines of data; it is read by humans through the generated spec, not edited in it.
- The generator reads TypeScript types: contract types must stay plain (interfaces, unions, `Page<T>`,
  records).

## Alternatives considered

- **Derive the routes from the service (ADR 0019's direction).** Impossible while there is no service, and it
  would hide the contract the demo is built on.
- **Hand-write 294 entries in `endpoints.json` first.** Rejected: that file has no field for level, who,
  step-up or governing, and a second hand copy would drift.
- **OpenAPI as the source.** Rejected: the TypeScript types are the contract and the compiler checks them;
  OpenAPI generated from them loses nothing.
- **Generate the hooks (ADR 0018).** Rejected here: it reads Encore's generated client, which does not exist
  for Oversight.

## Revival trigger

Move the route table into the endpoint catalogue when that catalogue (ADR 0050 or ADR 0019) carries level, who,
step-up and governed as first-class fields.

## Open questions for the owner

None for the owner. For the build lane: where the skeleton generator and the diff script live (`tools/scripts`
or the package's `scripts/`).
