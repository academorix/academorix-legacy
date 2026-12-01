# @academorix/oversight-api

The typed client surface of Academorix Oversight, the command centre a sports authority uses to
oversee the academies in its jurisdiction. It mirrors `@academorix/api`: a contract, an error model,
idempotency keys on writes, React hooks for screens, a demo adapter and an HTTP adapter. Screens
never call `fetch` and never import an adapter: they use the hooks, and the hooks use the client.

The backend (`services/oversight`) does not exist yet. The contract here is its brief
(`apps/academorix/docs/src/internal/specs/oversight-api.md`); the demo adapter stands in for it, one domain at a time.

## Public surface

| Entry | What it gives |
| --- | --- |
| `@academorix/oversight-api` | `OversightApi` and its types (session, jurisdiction profile, `Count` / `Rate` / `BandedCount`, cursor pages and the calls of every domain in `OVERSIGHT_DOMAINS`: academies, inspections and the field app, cases and appeals, safeguarding, participation, calls, reports, requests, register, portal, assistant, set-up, standards, evidence, access, audit, settings, alerts, onboarding, the academy record and the academy's side), `OVERSIGHT_TEXT_KEYS` (every catalogue key a server may send), `ApiError`, `newIdempotencyKey`, `composeOversightApi`, `readOversightSwitches` |
| `@academorix/oversight-api/react` | `OversightApiProvider` and the query and mutation hooks screens call (`useSession`, `useWall`, `useOverview`, `useAcademies`, `useScorecard`, `useInspections`, `usePlanInspection`, `useCases`, `useIssueCaseStep`, `useSafeguarding`, `useReports`, `useMinisterReport`, `useRequests`, `useRequestView`, `useRegisterSearch`, `usePortalHome`, `useAssistant`, `useStartSignIn`, `useDemo`, ...) |
| `@academorix/oversight-api/fixture` | `createFixtureOversightApi`: the invented sample world behind the contract. It behaves like the server: session, reach, `not_found` outside reach, suppression, latency, forced errors, idempotent replay, writes kept in storage. Imported only by an app's backend file |
| `@academorix/oversight-api/privacy` | The pure rules both sides run, with no dependency: suppression (`privacyFor`, `PRODUCT_MIN_COUNT`), reach (`resolveReach`, `areasInReach`, `inReach`, `sportInReach`, `officesInReach`) and the refusal of a person in free text (`holdsAPerson`, `refuseAPerson`, `personInTextRefusal`). The fixture and `services/oversight` import this one module |
| `@academorix/oversight-api/http` | `createHttpOversightApi`: the real-server adapter, built from the route table (`OVERSIGHT_ROUTES`) with no body per call; `createTransport`, `buildRequest`, `encodeQuery`; the route helpers (`routeFor`, `matchRoute`, `pathFor`). `api.demo` is `null`. `./http/mock-server` is the fixture behind the same wire protocol (`createMockFetch`, `createMockServer`), for tests and for trying the adapter in a browser |

## One switch per domain

`composeOversightApi({ fixture, http }, switches)` sends each call to the adapter its domain is
switched to. An app reads the switches from its environment:
`VITE_OVERSIGHT_DATA_<DOMAIN>=fixture|http` (default `fixture`). Domains: see `OVERSIGHT_DOMAINS`.
The demo extension (`api.demo`) exists only while the session domain is on the fixture adapter.

An app can also go all the way: `createHttpOversightApi({ baseUrl: "/api", language, onUnauthenticated })` answers every
call from the server, with no fixture in the bundle (`apps/oversight/oversight`: `VITE_OVERSIGHT_DATA=http`, and
`VITE_OVERSIGHT_MOCK=1` in development to serve the mock server in the page). How a call travels, who retries it and
what a 401 does: `apps/academorix/docs/src/internal/specs/oversight-api.md` 7.7 and 7.9.

## Calls that need no official's session

`searchRegister`, `getRegisterEntry` and `getRegisterContext` are the public register: anyone may
call them. The academy portal's calls (`getPortalHome`, `getPortalReportForm`, `submitPortalReport`, the portal's
cases and appeals) read the portal's own session (`getPortalSession`; its sign-in is the identity provider's
hand-off, `beginPortalSignIn` / `completePortalSignIn`, `providerSide`); the demo adapter answers them as the owner
of the sample academy that reports through the portal. Neither group reads the official's session.

## A named record is never kept

`useRequestView` is the one hook that reads level D. It sets `gcTime: 0`, so the record leaves the
cache the moment its screen closes, and it never asks again by itself, because every ask is an
opening that is logged. Its query sits under its own root (`request-view`), so no write refreshes
it; a screen that wants the openings list to follow calls `refreshOversight(qc, ["requests"])`
once the view has arrived.

The writes that answer with a named record, a secret, a signed link or a single-use sign-in handle
(`WITHHELD_CALLS`: `openRequestView`, `openEvidenceDocument`, `createApiKey`, `rotateApiKey`, the
upload and download links, the passkey, step-up and sign-in steps, and the inspection spine's one-time challenges, the handshake seed and a supervisor's start code) never put the answer in
react-query's mutation cache: the cache is given nothing and keeps the mutation for no time
(`gcTime: 0`). The screen gets the answer in `mutate`'s callbacks, from the promise of
`mutateAsync` and in `data`, which is the hook's own state and goes with `reset()` and with the
screen. The set is one list in `src/core/withheld.ts`, tested against the contract.

## Adding a call

1. Declare it in its domain's `*Api` interface in `src/contracts/`, with request and response types.
   Figures about children use `Count`, `Rate` or `BandedCount`; rows carry their own permission flags.
2. Add it to `OVERSIGHT_METHOD_DOMAINS` (and `OVERSIGHT_WRITES` for a write).
3. Implement it in `src/core/fixture/<domain>.ts` through `rt.read` / `rt.write`, cut to the caller's
   reach before suppression.
4. Add its hook in `src/core/react/<domain>.ts` with `useOversightRead` / `useOversightWrite`.
5. Add its row to `apps/academorix/docs/src/internal/specs/oversight-api.md` (and anything the fixture invents to its section 5) and
   its cases to `src/contract.<domain>.test.ts`, in the style of `contract.test.ts`, run for both
   sample authorities. `src/contract.registry.test.ts` fails when a call is missing from
   `OVERSIGHT_METHOD_DOMAINS`, a write from `OVERSIGHT_WRITES`, or a domain has no call.

A new domain also adds its name to `OVERSIGHT_DOMAINS` and its fixture to `src/core/fixture/index.ts`. What a
domain keeps in the demo is a field of `FixtureState` (`src/core/fixture/runtime.ts`) with a default in
`freshState`, so "Reset demo data" clears it; the registry test checks that the reset returns the
whole state to a fresh one.

A sentence the server chooses (a reason, a note, what would raise a standard) is sent as a
`TextRef { key, params? }`, never as wording. Add its key to `OVERSIGHT_TEXT_KEYS`
(`src/contracts/text-keys.ts`) under the field that carries it; the contract suite refuses a key
that is not listed, and an app checks its catalogue against the list.

## The sample world

`src/core/fixture/base.ts` holds what belongs to no jurisdiction (who the sample officials and academies
are and how they stand; `inspections-data.ts`, `cases-data.ts`, `academies-data.ts` and
`requests-data.ts` hold the visits, the cases, the standards pack, staff rosters and licence dates,
and the named record requests the same way).
`src/core/fixture/authorities.ts` holds the two invented authorities and
everything that belongs to a jurisdiction: places, names (staff included), the words of its law
and its article labels, its reference prefixes, its floor for small numbers, its sign-in scheme,
the legal bases a record request can cite, how the public reaches it, who owns each sample
academy, and whether it has agreed to the Assistant.
No real authority, official, academy or child appears anywhere.

## Test

```bash
pnpm --filter @academorix/oversight-api test
```

The suite is written against `OversightApi`; every adapter listed in `ADAPTERS` must pass it.

## The inspection spine

Checklist packs, typed answers, the proof of presence, visit mode, the handshake and mystery visits (`apps/academorix/docs/src/internal/specs/oversight-api.md`
section 12) are in `src/contracts/{visit-kinds,checklist-packs,presence,visit-mode,handshake,mystery}.ts`, the hooks in
`src/core/react/inspection-spine.ts`, the fixture in `src/core/fixture/{checklist-packs,packs,presence,visit-mode,handshake,mystery}.ts` and
their rules in `@academorix/oversight-api/checklist` (pure, shared with `services/oversight`). The three demo-grade proofs (the simulated
passkey's signature `demoAssertionOf`, and the keyless handshake and place code `handshakeCodeOf` / `handshakeCodeMatches`) are NOT in
that entry: they are in `src/core/fixture/demo-proofs.ts`, reached only through `@academorix/oversight-api/demo-proofs` by the fixture, the demo
app's one file `src/demo/device-proofs.ts` (loaded by `main.tsx` behind `isDemo`, so a production build holds none) and tests; `demo-proofs.guard.test.ts` fails if a shared entry exports them or a service
imports them. The ten owner questions they depend on
are `INSPECTION_ASSUMPTIONS`: assumed, owner to confirm.
