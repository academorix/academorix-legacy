# @academorix/oversight-api

The typed client surface of Academorix Oversight, the command centre a sports authority uses to
oversee the academies in its jurisdiction. It mirrors `@academorix/api`: a contract, an error model,
idempotency keys on writes, React hooks for screens, a demo adapter and an HTTP adapter. Screens
never call `fetch` and never import an adapter: they use the hooks, and the hooks use the client.

The backend (`services/oversight`) does not exist yet. The contract here is its brief
(`docs/specs/oversight-api.md`); the demo adapter stands in for it, one domain at a time.

## Public surface

| Entry | What it gives |
| --- | --- |
| `@academorix/oversight-api` | `OversightApi` and its types (session, jurisdiction profile, `Count` / `Rate` / `BandedCount`, cursor pages, the academies, inspections and cases domains), `OVERSIGHT_TEXT_KEYS` (every catalogue key a server may send), `ApiError`, `newIdempotencyKey`, `composeOversightApi`, `readOversightSwitches` |
| `@academorix/oversight-api/react` | `OversightApiProvider` and the query and mutation hooks screens call (`useSession`, `useWall`, `useOverview`, `useAcademies`, `useScorecard`, `useInspections`, `usePlanInspection`, `useCases`, `useIssueCaseStep`, `useStartSignIn`, `useDemo`, ...) |
| `@academorix/oversight-api/fixture` | `createFixtureOversightApi`: the invented sample world behind the contract. It behaves like the server: session, reach, `not_found` outside reach, suppression, latency, forced errors, idempotent replay, writes kept in storage. Imported only by an app's backend file |
| `@academorix/oversight-api/http` | `createHttpOversightApi`: the future Encore binding. Today every call answers `unavailable` |

## One switch per domain

`composeOversightApi({ fixture, http }, switches)` sends each call to the adapter its domain is
switched to. An app reads the switches from its environment:
`VITE_OVERSIGHT_DATA_<DOMAIN>=fixture|http` (default `fixture`). Domains: see `OVERSIGHT_DOMAINS`.
The demo extension (`api.demo`) exists only while the session domain is on the fixture adapter.

## Adding a call

1. Declare it in its domain's `*Api` interface in `src/contracts/`, with request and response types.
   Figures about children use `Count`, `Rate` or `BandedCount`; rows carry their own permission flags.
2. Add it to `OVERSIGHT_METHOD_DOMAINS` (and `OVERSIGHT_WRITES` for a write).
3. Implement it in `src/fixture/<domain>.ts` through `rt.read` / `rt.write`, cut to the caller's
   reach before suppression.
4. Add its hook in `src/react/<domain>.ts` with `useOversightRead` / `useOversightWrite`.
5. Add its row to `docs/specs/oversight-api.md` and its cases to `src/contract.test.ts`.

A new domain also adds its name to `OVERSIGHT_DOMAINS` and its fixture to `src/fixture/index.ts`.

A sentence the server chooses (a reason, a note, what would raise a standard) is sent as a
`TextRef { key, params? }`, never as wording. Add its key to `OVERSIGHT_TEXT_KEYS`
(`src/contracts/text-keys.ts`) under the field that carries it; the contract suite refuses a key
that is not listed, and an app checks its catalogue against the list.

## The sample world

`src/fixture/base.ts` holds what belongs to no jurisdiction (who the sample officials and academies
are and how they stand; `inspections-data.ts`, `cases-data.ts` and `academies-data.ts` hold the
visits, the cases and the standards pack, staff rosters and licence dates the same way).
`src/fixture/authorities.ts` holds the two invented authorities and
everything that belongs to a jurisdiction: places, names (staff included), the words of its law
and its article labels, its reference prefixes, its floor for small numbers, its sign-in scheme.
No real authority, official, academy or child appears anywhere.

## Test

```bash
pnpm --filter @academorix/oversight-api test
```

The suite is written against `OversightApi`; every adapter listed in `ADAPTERS` must pass it.
