# Console client split — per-service API clients (2026-11-12, after launch)

Status: implemented 27 Nov 2026 (branch fix/console-client-split-2026-11-27), in a smaller shape than
planned below: the routes are unchanged. `gen:client` splits the client (tools/scripts/lib/
encore-client-split.mjs: `generated/encore/<service>.ts`, `base.ts`, `client.ts`, the loader table
`index.ts`, and `encore-client.ts` as a re-export barrel), and `RouteContext.enc` is a lazy stand-in
(src/http/service-client.ts) whose `enc.<service>.<method>(…)` loads that service's module on its first
call. identity and config stay in the first load. gen-contract and the hooks generator read the split
back through `readClientText`. Original plan kept below.

## The problem

`packages/academorix/api/src/generated/encore-client.ts` is one 1.48 MB module (about 41,700 lines):
50 `export namespace <service>` blocks (request / response types plus a `ServiceClient` class each),
`BaseClient`, the stream classes and `APIError`, and a default `Client` whose constructor builds
**every** service client (`this.attendance = new attendance.ServiceClient(base)` …).
`src/http/client.ts` does `new Client(...)` and hands it to the route tables as `ctx.enc`.

Two things stop tree-shaking:

1. `new Client()` references every `ServiceClient` class, so a bundler keeps them all.
2. Every route table (`src/http/routes*.ts`, ~395 KB of source, 61 KB in `routes.ts` alone) is imported
   by `routes.ts` and reaches the service classes through `c.enc.<service>.<fn>(…)`, a property read on
   the one object.

The runtime half of every service (its `ServiceClient` methods, path building, query / body encoding)
therefore ships in the console's first load even when the first screen touches two services. The
types are free (erased); only the `ServiceClient` classes cost. `academorix-client.ts`
(`AcademorixClient`, `CONTRACT_METHODS`) is types plus one table of method names, and `fixture-client.ts`
is tests and stories only, so neither is the issue.

Before starting, measure: build once and read how much of the first-load gzip is the Encore client
(`vite-bundle-visualizer`-style report, or `rollup-plugin-visualizer` run ad hoc, not a dependency).
If it is under about 40 KiB gzip the split is not worth its risk.

## Target shape

Screens keep calling hooks from `@academorix/api/react`; nothing in a screen changes. Only the layer
under the hooks becomes lazy:

```
src/generated/encore/            (new, generated)
  base.ts                        BaseClient, streams, APIError, ClientOptions, Fetcher, AuthParams
  attendance.ts                  export namespace-free: types + `class ServiceClient`
  people.ts
  ...                            one file per Encore service (50)
  index.ts                       `export const SERVICES = { attendance: () => import("./attendance"), … }`
src/http/service-client.ts       `createServiceLoader(base)`: serviceClient(name): Promise<ServiceClient>
```

- `RouteContext.enc` (a sync object) becomes `RouteContext.svc(name)`, which returns a promise of that
  service's client, created once per `createHttpClient` and cached (`Map<name, Promise>`).
- A route `impl` changes from
  `(c) => (surface) => wire(c.enc.activity.appPing({ surface }))` to
  `(c) => async (surface) => wire((await c.svc("activity")).appPing({ surface }))`.
  Every contract method is already async (returns a promise), so the signature does not change.
- Route tables themselves can then stay eager (they only hold closures) or be split per area with
  `import()` behind `routes.ts`. The first is the small step; the second is a later one and only
  worth it if `routes*.ts` shows up in the measurement (394 KB source is about 25–30 KiB gzip before
  type erasure shrinks it, so check).
- `identity` (session, `me`, auth params) and `config` (bootstrap, maintenance gate) stay in the
  first load: the shell needs them before any screen. Everything else loads on first call.
- A failed dynamic import (offline, deploy replaced the chunk) must surface as the existing
  stale-chunk path (`stale-chunk.test.mjs`, `RouteError`), not as a swallowed rejection. Retry once,
  then throw `ApiError("network")`.

## What the generators would emit

There are two generators and a third check:

1. `services/scripts/gen-client.mjs` (`pnpm gen:client`, `gen:client:check`) runs
   `encore gen client --lang=typescript` and normalises the app slug. It is the only place that
   needs the Encore CLI. Add a post-step, in the same script, that splits the output file:
   - cut at each top-level `export namespace <name> {` and its matching close (the generated file is
     regular: namespaces are at column 0 and each ends with a column-0 `}`), so a line scanner is
     enough, no TypeScript parser;
   - write each block to `src/generated/encore/<service>.ts` with its imports of `base.ts` and the
     other namespaces it references (`import type` for cross-service types such as `identity.AuthParams`,
     `core.*`, `lib.*`, `src.*`), found by scanning for `\b(<other namespace>)\.` tokens;
   - write the shared remainder (`BaseClient`, streams, `APIError`, `ClientOptions`) to `base.ts`;
   - keep emitting the original `encore-client.ts` as a re-export barrel
     (`export * as attendance from "./encore/attendance"` …, default `Client`), so the fixture
     adapter, mobile and every type import keep compiling during the migration. Type imports from the
     barrel are erased, so they cost nothing at runtime.
   - `--check` compares every emitted file, as today.
2. `packages/academorix/api/scripts/gen-contract.mjs` (`pnpm gen:client` for the contract, i.e.
   `gen:contract` / `gen:contract:check`) reads `src/generated/encore-client.ts` as text for
   service / function / verb / path / idempotency metadata (input 3 in its header). Point
   `CONFIG.encoreClient` at the directory (read every `encore/*.ts`) or keep the barrel's text
   generated. It also reads `src/http/routes*.ts` for the method map: once `impl` bodies move to
   `c.svc("x")`, the scanner that finds `service` / `endpoint` / `impl` must still match
   (those two string fields do not change, so it should).
3. `tools/scripts/hooks-generator.mjs` (`gen:hooks`) builds hooks against `AcademorixClient`, not the
   Encore client, so it is unaffected.

The mobile app (`apps/mobile`) and the operator app share `@academorix/api`. They can keep the eager
barrel (Metro has no chunking benefit) by importing `createHttpClient` with an option
`serviceLoading: "eager"` that resolves `svc(name)` from a static map. Do not fork the route tables.

## Steps (when it is picked up)

1. Measure (above). Write the number in the PR.
2. Extend `gen-client.mjs` to split, behind a flag; commit the generated tree and the barrel.
3. Add `service-client.ts` and `RouteContext.svc`; keep `enc` as a deprecated lazy proxy for one
   release so unconverted routes still work: a `Proxy` whose service property throws a clear error
   "use svc()" is better than a silent sync stub, because the real client is not loaded yet.
4. Convert the route tables area by area (`routes-activity.ts` first: small, pure), by codemod:
   `c.enc.<svc>.` becomes `(await c.svc("<svc>")).`, and the arrow becomes `async`. A regex plus
   `oxfmt` does it; review the diff for arrows that already return a non-promise.
5. Update `gen-contract.mjs` input 3, run `gen:contract:check`, the contract test
   (`src/http/contract.test.ts`, recorded scenarios) and `client.test.ts`.
6. Build, read the three numbers, lower `ci/scripts/console-bundle-budget.json` to the new floor.

## Risks

- **Waterfalls.** The first call to a service waits for its chunk, then the request. Mitigate: the
  route prefetcher (`route-prefetch`) already knows the next route; have it call `svc(name)` for the
  services that route's hooks use (a static `ROUTE_SERVICES` table, generated from the route tables),
  so the chunk loads with the route's own chunk.
- **Stale chunks after a deploy.** A tab kept open across a deploy asks for `attendance-<hash>.js`
  that no longer exists. Same failure mode as any lazy route: reuse the existing stale-chunk reload.
- **Idempotency and retries.** `retryingFetch` and the `Idempotency-Key` mapping live in the fetcher
  passed to `BaseClient`, not in service classes; they must stay in `base.ts` and be created once.
  Do not create a `BaseClient` per service.
- **Cross-service types.** Encore namespaces reference each other (`core.*`, `lib.*`, `src.*`
  are shared type namespaces). Emit them as `import type`; if the scanner misses one the file still
  type-checks only when the barrel is in scope, so run `tsc` on the api package in CI for this change.
- **Generator drift.** The split depends on the layout of Encore's TypeScript output. A new Encore CLI
  version that changes it breaks the splitter; `gen:client:check` fails loudly, which is the intended
  failure. Pin the CLI version used for the check.
- **Cost / benefit.** The saving is the `ServiceClient` code of services the first screen does not
  use. Types are free. If the measurement says the Encore client is small compared with the UI kit,
  skip this and spend the effort on route-level splitting instead.
- **Two adapters.** The fixture client (`fixture-client.ts`) must keep matching `AcademorixClient`;
  it does not use `RouteContext`, so it is untouched, but its contract test compares against the
  recording, so run it.
