# API hooks generator — design brief (2026-10-14, post-launch)

Status: proposed. Backlog section 14. Not for launch week. **Revised 2026-10-14:** the resource map is the
endpoint registry emitted by encore-compose from `defineEndpoint()` (`docs/plans/define-app.md`), not a
hand-written `resources.ts`; generation is a stage of `figentra encore compose` with its single `--check`.

**Generation is one pipeline (ACA-181, 27 Nov 2026):** ACA-201 rules out compose and ADR 0050 keeps
hand-written Encore, so the stages run from one root command: `pnpm gen` runs the Encore client, then the
contract, then hooks + the console's Refine map (`tools/scripts/gen.mjs`); `pnpm gen:check` runs every
stage's check, keeps going, and names each stage that drifted (CI: `tools/scripts/full-checks.sh`;
`pnpm regen:after-merge`). It is not a pre-commit check (`encore gen client` is too slow).
`settings:gen` stays a generator of its own.

**Step 1 landed (row 14.1):** `tools/scripts/hooks-generator.mjs` (the hooks stage of `pnpm gen`) writes `generated/hooks/athletes.ts`, `generated/fixtures/athletes.ts` and
`generated/query-keys.ts`; `react/athletes.tsx` re-exports them under the old names. Until compose emits the
registry (14.22), `services/endpoints.json` is a committed athletes-only file that compose will overwrite.
Two things are transitional and live in `packages/academorix/api/hooks.config.json`: a read keeps its old
query-key root (`key`, e.g. `["admin", "athletePage"]`) because hand-written hooks of other domains still
invalidate that root, and a write lists the hand-written roots it still refreshes (`legacyInvalidates`).
Both go as domains move (14.4). The Refine provider (14.5) landed with ACA-184: the `refine` section of
`hooks.config.json` generates `apps/console/src/components/dashboard/refine/generated/data-map.ts`, and the
data provider dispatches over it, keeping its special cases in `resource-handlers.ts` with a reason each.

**Step 2 in progress (row 14.4):** domains move one per commit, smallest first (wallet passes, memberships,
search, trials, registers, invites, regions, rosters, custom attributes, OCR, forms, gate credentials,
webhooks, private sessions, family invites, security, shares, assistant, coach notes, identity, person
links, medical, verification, competition, goals, player card, tenancy, ops console, scheduling). The
generator grew the per-read options those domains needed (`gate`, `pollWhile`, `refetchInterval`,
`refetchOnFocus`,
`staleTime: "Infinity"`, `refreshAll`, nullable `null | undefined`), a distributive `WithoutKey` for
union inputs, and a check that two reads never share a key prefix. Access, audit and settings are held:
their reads and writes carry a target scope (`scopeId`, `scopePath`, `scope`) that the
tenant-and-scope rule refuses as a parameter, and access's revoke has no idempotency key; both need an
owner decision on the rule before they can move. Scheduling's move and cancel (a session `scope`: this
one or the series) stay hand-written for the same reason.

**Step 2, ACA-183 (29 Nov 2026):** commerce (52 reads), then support, safety, reports, marketing,
academy admin, finance, development, documents, wearables, organizations and held invites moved,
one commit each, with `gate: "opts"` (a trailing `opts: { enabled?: boolean } = {}`, the form 25
hand hooks took) and a type-alias reader that counts brackets. The second round moved audit, access,
settings, session lock, skills, trial-day and match video, video, notifications, messaging, theming,
activity, facilities, front desk and staff invites, and the third the website (words, policies,
templates, asks, the editor, the revamp, Ops content), sign-up, onboarding, community, Coach Studio,
the assistant and the core reads and writes of `react/index.tsx`. A moved file keeps every exported
name and argument (a one-line wrapper where the old argument differs, a `...For` generated name
under it) and lists what stays hand-written with a reason. The `*Keys` objects of a moved domain are
built from `endpointKeys`, so a hand-written write that refreshes one still reaches the generated read.

What the generator and its runtime gained, each from a pattern the hand-written hooks had and each
with a generator test: `callbacks` (a write whose hook takes the screen's own `onSuccess`, `onMutate`
and `onError`, typed with the answer and the input: an answer put into a cached list, an optimistic
patch with its rollback), an empty `mutate()` for a write whose fields are all optional, `arg` on a
write of one field (`mutate(id)`, a bare id), `defaults` (wire fields the hook fills in: `at`,
`sites`, `reason`), `gcTime`, `retryWhen` (retry while a rule holds on the error), `extra` (a read
whose caller passes its `refetchInterval`, as the hooks that follow a socket do) and the runtime's
`select`. A write that changes no cached read belongs to a resource with no read, which refreshes
nothing (the editor's autosave); a hook that must keep the exact roots it refreshed before names
them in `legacyInvalidates` of such a resource.

Hooks that stay hand-written, each with its reason in its file: a `scope` / `scopePath` /
`scopeId` / `tenantId` parameter (the rule above, awaiting the owner's decision on a target scope:
access, audit, settings, the community audience calls, a staff invite's node), a call the server
takes no idempotency key for, a POST that reads (a preview, a report definition), a read that takes
two client arguments, a client method that composes several endpoints, and an audited export or a
download taken on a press. `ci/scripts/query-keys-baseline.json` is lowered to the sites that remain.

**Fix round (30 Nov 2026, the verify's "incomplete" defect):** every site that needed no new rule moved
(142 hand-written `useQuery` / `useMutation` sites in 48 files at the start, 129 in 44 after, five of them the
runtime helpers themselves). The
generator already had the options the earlier notes said were missing, so these were registry entries
and hook entries only: the four theming writes (the answer and the optimistic appearance ride the typed
`onSuccess` / `onMutate`), the tenant switch (its cache reset is the typed `onSuccess`, extracted as
`resetAcademyReads` and tested), the Teams page writes, the notification jobs read (the caller's poll
through `extra`) and the optimistic mark-read, the sample email, the venue draft from text (a
resource with no read: it refreshes nothing; it also pays the baseline's `_owed` note), the pay run and
report exports (the job follow rides `onSuccess`), an open message thread (a `sensitive` read with the
socket-driven poll), the wallet pass issue (`gcTime: 0` as an option) and the avatar season's tenant
context (it now shares the generated read's cache entry, which the hand-written key no longer did).
What is left needs a ruling: see "Held for a ruling" in the build report of the fix round, in five
groups: target-scope parameters, POST reads, writes the server takes no key for, reads of two client
arguments, composite client methods, and the few runtime options a hook still lacks (an `onSettled`
callback, a refresh decided by the answer, a GET asked on a press, `networkMode` and `initialData`
on a read, `retry` on a cursor list).

## Problem

One API is described four times, by hand, and the copies drift:

| Layer | Where | Written by |
| --- | --- | --- |
| Typed Encore client | `packages/academorix/api/src/generated/encore-client.ts` | `encore gen client` (`services/scripts/gen-client.mjs`) |
| `AcademorixClient` interface (~1,060 lines) + HTTP adapter (`src/http/`) + fixture adapter | `packages/academorix/api/src` | hand |
| React hooks (~610 `use*`, 57 files) | `packages/academorix/api/src/react` | hand: query keys, `staleTime`, idempotency keys, invalidation |
| Refine data provider | `apps/console/src/components/dashboard/refine/data-provider.ts` | hand, with special cases (schedule routes, scope filter) |

Every new endpoint touches all four. Most review findings sit in this glue: a missing
invalidation, a hand-built query key, a forgotten idempotency key, a stale fixture.

## Decision

Do **not** build our own Refine, and do **not** move everything onto Refine (web-first routing/UI, CRUD-shaped;
mobile and command endpoints such as `/archive`, `switchTenant`, approvals fit poorly). **Generate** the glue from
one source and keep Refine as a console-only adapter.

```
Encore app metadata ──► encore-client.ts (exists)
        +                      │
endpoints.json (registry) ─────┼──► generated/hooks/<domain>.ts     (TanStack Query, web + mobile)
                               ├──► refine/generated/data-map.ts     (console)
                               ├──► generated/fixtures/<domain>.ts  (typed fake responses for tests)
                               └──► generated/query-keys.ts
```

## Inputs

1. **Encore metadata** — endpoint name, service, method, path, request/response types, `auth`, streaming. Read
   from the generated client (already deterministic, already checked in CI by `pnpm gen:check`), not by
   re-parsing services.
2. **The endpoint registry** `services/endpoints.json`, emitted by encore-compose from each endpoint's
   `defineEndpoint()` options (`docs/plans/define-app.md`): `resource`, `invalidates`, `idempotent`, `sensitive`,
   plus a per-resource `staleTime` and Refine opt-in. No separate hand-written map.

```json
{ "athletes.list": { "resource": "athletes", "op": "list", "paginated": "cursor" },
  "athletes.archive": { "resource": "athletes", "invalidates": ["athletes", "rosters"], "idempotent": true } }
```

## Outputs (rules the generator enforces)

- **Reads:** `useX(params)`; cursor lists also get `useInfiniteX` (`cursor`/`nextCursor`, `limit` ≤ 100).
- **Writes:** `useXMutation()`; the idempotency key is added inside the hook (callers never pass one); `onSuccess`
  invalidates the declared resources; `aborted` / `ApiError` pass through unchanged (screens toast them).
- **Query keys:** `[resource, op, params]`, generated; hand-written keys are a lint finding once a domain moves.
- **Never cached:** endpoints tagged special-category (medical, safeguarding, pickup) get `gcTime: 0` and no
  persistence — generated from a `sensitive: true` flag, not remembered by each author.
- **Tenant and scope** are never hook parameters (they come from the session; AGENTS.md rule 10).
- **Streaming** endpoints get a `useXStream` wrapper over the realtime connection (null without one).
- **Refine provider:** `getList/getOne/create/update/deleteOne/custom` mapped from the resource map; anything
  not CRUD-shaped is a `custom` call by name. Special cases move from the provider into the endpoints' `defineEndpoint()` options.
- **Fixtures:** a typed fake per endpoint for component tests, so fixtures can't drift from the types.
- Generated files carry a header, are committed, and `figentra encore compose --check` fails CI on drift (one check for client, hooks and provider).

## What stays hand-written

- Hooks that combine several endpoints or hold client state (e.g. `batched-refresh`,
  `useAssistantChat`) live in `react/custom/` and may import generated hooks.
- The contract parts: `CoreApi` and each domain's `*Api` interface in `packages/academorix/api/src`. They hold
  the narrowed signatures (branded ids, closed unions, read models shaped for a screen). The generated Encore
  client only has the widened wire types, so a signature derived from it would not type-check in the screens.
- Since row 14.6 the `AcademorixClient` interface itself is generated
  (`packages/academorix/api/scripts/gen-contract.mjs` → `src/generated/academorix-client.ts`): it composes the
  parts and emits `CONTRACT_METHODS` (service, endpoint, the Encore client functions, idempotent write, and the
  registry's `resource` / `sensitive` once `services/endpoints.json` exists) plus the fixture-adapter skeleton
  (`src/generated/fixture-client.ts`, `@academorix/api/fixture-client`). `pnpm gen:check` reports its drift as the
  contract stage (ACA-181: one pipeline, no compose).

## Migration (no screen changes)

One domain first (athletes, same exported names, the hand-written file re-exports them, existing screens and tests
are the acceptance test), then one domain per task, then the Refine provider, the client interface + fixture
skeleton, and the lint. Open work: `REMAINING-TASKS.md` rows 14.1–14.8.

## Open-source angle (Encore partnership)

As far as we know Encore ships a typed client only — no TanStack Query hooks and no Refine adapter. The generator
is product-neutral by design (it reads a generic endpoint registry, no literals), so it can be published as
`@figentra/encore-query` with Academorix as the reference app. Confirm with Encore that it isn't on their
roadmap first.

## Risks

- A wrong `invalidates` list is now wrong everywhere at once — mitigated by a test that every write endpoint is
  in exactly one resource and declares at least one invalidation.
- Generated names must match today's to avoid touching ~370 consumer files — the step-1 re-export proves it.
- Do not start before launch; this touches every screen's data layer.
