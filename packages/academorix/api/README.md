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

| `@academorix/api/fixtures` | `createFixtureClient`: the generated fixture-adapter skeleton for tests and stories (fake data only; never imported by a screen) |

`src/generated/` holds code produced at build time. Do not edit it by hand.

## The contract is generated

`AcademorixClient` lives in `src/generated/academorix-client.ts`. `scripts/gen-contract.mjs` composes
it from the contract parts (`CoreApi` in `src/client.ts` and every exported `*Api` interface in
`src/*.ts`) and joins each method with the method map (`src/http/routes*.ts`) and the Encore client
metadata (`src/generated/encore-client.ts`) into `CONTRACT_METHODS`: the service, the endpoint, the
generated client functions behind it and whether it is an idempotent write. The same run writes
`src/generated/fixture-client.ts`, one typed entry per method.

The parts keep the signatures because they narrow the wire types (branded ids, closed unions, read
models shaped for a screen); the generated Encore client only has the widened ones. To add a method:
declare it in its domain's `*Api` interface, add its route, then run `gen:contract`. A new domain
file needs nothing else: an exported interface whose name ends in `Api` is picked up.

`gen:contract:check` fails when a committed file is stale; it runs as part of `lint`. The generator
also refuses a routed method that no part declares, a method declared by two parts, an optional or
generic member, and a route table that is not spread into `HTTP_ROUTES`.

## Scripts

```bash
pnpm --filter @academorix/api gen:contract        # write the generated contract and fixture skeleton
pnpm --filter @academorix/api gen:contract:check  # fail if they are stale (no Encore CLI needed)
pnpm --filter @academorix/api test          # unit tests (vitest)
pnpm --filter @academorix/api coverage      # API coverage report (scripts/api-coverage.ts)
pnpm --filter @academorix/api smoke:http    # HTTP smoke run (scripts/smoke-http.ts)
```

## Test

```bash
pnpm --filter @academorix/api test
```

The `src/http/__recorded__/` files are recorded responses with fake data. They are replayed by the
tests and must not be replaced with real responses.
