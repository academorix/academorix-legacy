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

`src/generated/` holds code produced at build time. Do not edit it by hand.

## Scripts

```bash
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
