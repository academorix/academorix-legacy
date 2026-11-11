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

`src/generated/` holds code produced at build time. Do not edit it by hand.

### Generated hooks (row 14.1, ADR 0018)

`tools/scripts/hooks-generator.mjs` reads the endpoint registry (`services/endpoints.json`) and the
generated Encore client and writes:

| File | Holds |
| --- | --- |
| `src/generated/hooks/<domain>.ts` | `useX`, `useInfiniteX` (cursor lists), `useXMutation` (idempotency key added inside, declared invalidations), `useXStream` |
| `src/generated/query-keys.ts` | every hook's spec and its query key |
| `src/generated/fixtures/<domain>.ts` | one typed fake response per endpoint |

All of them call the runtime helpers in `src/react/endpoint-hooks.ts`. `hooks.config.json` says what the
registry cannot yet: which client method a hook calls, a name kept from the hand-written hook, and,
during the move only, the query-key root a read keeps (`key`) and the hand-written roots a write still
refreshes (`legacyInvalidates`). It also holds the per-read options a registry entry does not carry:
`nullable` (null or undefined until ready), `gate` (a trailing `enabled = true`), `keepPrevious`,
`staleTime` (ms or `"Infinity"`), `retry`, `refetchOnFocus`, `refetchInterval` / `pollWhile` (poll while
a predicate holds), and on writes `refreshAll` (every read, for a change of what the caller may see).
Two reads never share a `[root, name]` key prefix: a second read of a resource gets its own `key`.

Athletes was the first domain (row 14.1); row 14.4 moves the others one per commit. A domain's
`src/react/<domain>.tsx` re-exports the generated hooks under the names screens already import (writes
are aliased from `useXMutation`) and keeps only what a generated hook cannot be: a hook that resets the
cache (`useSwitchTenant`), one that composes another hook or client state (`useEntitySearch`,
`useCardPortrait`, `useAssistantChat`), or a call the client makes with two arguments
(`useMedicalProfile`). Each such endpoint is listed in `hooks.config.json` with `"hooks": []` and a
`why`. `services/endpoints.json` holds the moved domains' entries until encore-compose emits the whole
registry (row 14.22).

To move a domain: add its registry entries, add the domain to `hooks.config.json`, run `pnpm gen:hooks`,
replace the hand-written hooks with a re-export, and lower the query-key baseline
(`node ci/scripts/check-query-keys.mjs packages/academorix/api/src --write`).

## Scripts

```bash
pnpm --filter @academorix/api test          # unit tests (vitest)
pnpm --filter @academorix/api coverage      # API coverage report (scripts/api-coverage.ts)
pnpm --filter @academorix/api smoke:http    # HTTP smoke run (scripts/smoke-http.ts)
pnpm gen:hooks                              # regenerate hooks, query keys and fixtures (commit them)
pnpm gen:hooks:check                        # fails when the committed files are stale (part of `lint`)
```

## Test

```bash
pnpm --filter @academorix/api test
```

The `src/http/__recorded__/` files are recorded responses with fake data. They are replayed by the
tests and must not be replaced with real responses.
