# @academorix/api

The typed client surface the console and the mobile app use to talk to the Academorix backend. It
defines the contract for every operation (athletes, attendance, commerce, safety, medical, messaging,
documents, finance and more), the error model, the idempotency key helper and the React hooks that
screens call. Screens never call `fetch`: they use the hooks, and the hooks use the client. The root
export is platform-neutral. The `./http` subpath binds the same contract to the Encore generated client,
so fixture-only test builds never bundle it.

## Public surface

| Entry                  | What it gives                                                                                               |
| ---------------------- | ----------------------------------------------------------------------------------------------------------- |
| `@academorix/api`      | The client contract and its types, `ApiError`, `newIdempotencyKey`, and the per-domain operation modules (tenancy, settings, commerce, safety, medical, messaging, documents, finance, …) |
| `@academorix/api/http` | `createHttpClient` and `HttpAcademorixClient`: the Encore HTTP adapter, with `HttpAuth`                       |
| `@academorix/api/react`| The provider and the query and mutation hooks used by screens (for example `useSwitchTenant`)               |

| `@academorix/api/fixtures` | Generated typed fake responses, one per registry endpoint (tests only)                                   |
| `@academorix/api/fixture-client` | `createFixtureClient`: the generated fixture-adapter skeleton for tests and stories (fake data only; never imported by a screen) |

`src/core/generated/` holds code produced at build time. Do not edit it by hand.

### Generated hooks (row 14.1, ADR 0018)

`packages/academorix/cli/src/core/scripts/gen/hooks-generator.script.mjs` reads the endpoint registry (`services/endpoints.json`) and the
generated Encore client and writes:

| File | Holds |
| --- | --- |
| `src/core/generated/hooks/<domain>.ts` | `useX`, `useInfiniteX` (cursor lists), `useXMutation` (idempotency key added inside, declared invalidations), `useXStream` |
| `src/core/generated/query-keys.ts` | every hook's spec and its query key |
| `src/core/generated/fixtures/<domain>.ts` | one typed fake response per endpoint |

All of them call the runtime helpers in `src/core/react/endpoint-hooks.ts`. `hooks.config.json` says what the
registry cannot yet: which client method a hook calls, a name kept from the hand-written hook, and,
during the move only, the query-key root a read keeps (`key`) and the hand-written roots a write still
refreshes (`legacyInvalidates`). It also holds the per-read options a registry entry does not carry:
`nullable` (null or undefined until ready), `gate` (a trailing `enabled = true`), `keepPrevious`,
`staleTime` (ms or `"Infinity"`), `retry`, `refetchOnFocus`, `refetchInterval` / `pollWhile` (poll while
a predicate holds), and on writes `refreshAll` (every read, for a change of what the caller may see).
Two reads never share a `[root, name]` key prefix: a second read of a resource gets its own `key`.

Athletes was the first domain (row 14.1); row 14.4 moves the others one per commit. A domain's
`src/core/react/<domain>.tsx` re-exports the generated hooks under the names screens already import (writes
are aliased from `useXMutation`) and keeps only what a generated hook cannot be: a hook that resets the
cache (`useSwitchTenant`), one that composes another hook or client state (`useEntitySearch`,
`useCardPortrait`, `useAssistantChat`), or a call the client makes with two arguments
(`useMedicalProfile`). Each such endpoint is listed in `hooks.config.json` with `"hooks": []` and a
`why`. `services/endpoints.json` holds the moved domains' entries until encore-compose emits the whole
registry (row 14.22).

To move a domain: add its registry entries, add the domain to `hooks.config.json`, run `pnpm academorix gen api`,
replace the hand-written hooks with a re-export, and lower the query-key baseline
(`pnpm academorix check query-keys packages/academorix/api/src --write`).

What stays hand-written is listed in `src/react/hand-written-hooks.registry.ts` (ACA-183): one entry
per site, with its file, hook, group and a one-line reason. G1 (target-scope parameters for a staff
screen), G3 (writes the server takes no idempotency key for), G5 (composite client methods) and the
runtime helpers are permanent exceptions. G2 (POST reads, STA-2942), G4 (reads of two client
arguments, STA-2943), G6 (runtime options a generated hook lacks, STA-2944) and G7 (endpoints with no
`services/endpoints.json` entry yet, ACA-4007) stay hand-written until their generator option (for G7:
the endpoint's registry entry) lands in Window C. `hand-written-hooks.registry.test.ts` fails when a
`src/react` declaration calls `useQuery` / `useMutation` itself without an entry, and when an entry
names no such site: a hook that moves to the generator leaves the list in the same commit.

The same stage writes the console's Refine map (`refine` in `hooks.config.json` →
`apps/academorix/console/src/components/dashboard/refine/generated/data-map.ts`): per data resource, the registry
endpoint and client method behind getList, getOne, create, update and deleteOne. The console's data
provider dispatches over it; what one endpoint call cannot serve stays in `refine/resource-handlers.ts`.

## The contract is generated

`AcademorixClient` lives in `src/core/generated/academorix-client.ts`. `scripts/gen-contract.mjs` composes
it from the contract parts (`CoreApi` in `src/core/client.ts` and every exported `*Api` interface in
`src/*.ts`) and joins each method with the method map (`src/core/http/routes*.ts`) and the Encore client
metadata (`src/core/generated/encore-client.ts`) into `CONTRACT_METHODS`: the service, the endpoint, the
generated client functions behind it and whether it is an idempotent write. The same run writes
`src/core/generated/fixture-client.ts`, one typed entry per method.

The parts keep the signatures because they narrow the wire types (branded ids, closed unions, read
models shaped for a screen); the generated Encore client only has the widened ones. To add a method:
declare it in its domain's `*Api` interface, add its route, then run `pnpm academorix gen api`. A new domain
file needs nothing else: an exported interface whose name ends in `Api` is picked up.

`pnpm academorix gen api --check` fails when a committed file is stale and names the stage. The generator
also refuses a routed method that no part declares, a method declared by two parts, an optional or
generic member, and a route table that is not spread into `HTTP_ROUTES`.

## Scripts

```bash
pnpm gen                                    # from the repo root: Encore client, contract, hooks + Refine map (commit them)
pnpm academorix gen api --check                              # names each stage whose committed output is stale (CI: full-checks)
pnpm --filter @academorix/api test          # unit tests (vitest)
pnpm --filter @academorix/api coverage      # API coverage report (scripts/api-coverage.ts)
pnpm --filter @academorix/api smoke:http    # HTTP smoke run (scripts/smoke-http.ts)
pnpm academorix gen hooks                              # regenerate hooks, query keys and fixtures (commit them)
pnpm academorix gen hooks --check                        # fails when the committed files are stale (part of `lint`)
```

## Test

```bash
pnpm --filter @academorix/api test
```

The `src/core/http/__recorded__/` files are recorded responses with fake data. They are replayed by the
tests and must not be replaced with real responses.
