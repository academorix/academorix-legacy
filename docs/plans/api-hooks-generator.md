# API hooks generator — design brief (2026-10-14, post-launch)

Status: proposed. Backlog section 14. Not for launch week.

## Problem

One API is described four times, by hand, and the copies drift:

| Layer | Where | Written by |
| --- | --- | --- |
| Typed Encore client | `packages/academorix/api/src/generated/encore-client.ts` | `encore gen client` (`services/scripts/gen-client.mjs`) |
| `AcademorixClient` interface (~1,060 lines) + HTTP adapter (`src/http/`) + fixture adapter | `packages/academorix/api/src` | hand |
| React hooks (~610 `use*`, 57 files) | `packages/academorix/api/src/react` | hand: query keys, `staleTime`, idempotency keys, invalidation |
| Refine data provider | `apps/console/src/components/dashboard/refine/data-provider.ts` | hand, with special cases (schedule routes, scope filter) |

Every new endpoint touches all four. Most lane-review findings on GLM work sit in this glue: a missing
invalidation, a hand-built query key, a forgotten idempotency key, a stale fixture.

## Decision

Do **not** build our own Refine, and do **not** move everything onto Refine (web-first routing/UI, CRUD-shaped;
mobile and command endpoints such as `/archive`, `switchTenant`, approvals fit poorly). **Generate** the glue from
one source and keep Refine as a console-only adapter.

```
Encore app metadata ──► encore-client.ts (exists)
        +                      │
resources.ts (hand, small) ────┼──► generated/hooks/<domain>.ts     (TanStack Query, web + mobile)
                               ├──► generated/refine-provider.ts    (console)
                               ├──► generated/fixtures/<domain>.ts  (typed fake responses for tests)
                               └──► generated/query-keys.ts
```

## Inputs

1. **Encore metadata** — endpoint name, service, method, path, request/response types, `auth`, streaming. Read
   from the generated client (already deterministic, already checked in CI by `gen:client:check`), not by
   re-parsing services.
2. **`resources.ts`** (hand-written, the only new source of truth), via a `defineResources()` factory in a shared
   package (literal-free; definitions live in the app/product tree):

```ts
export const resources = defineResources({
  athletes: {
    list: "athletes.list",            // cursor-paginated → useAthletes + useInfiniteAthletes
    get: "athletes.get",              // → useAthlete(id)
    commands: {
      create: { endpoint: "athletes.create", invalidates: ["athletes"] },
      archive: { endpoint: "athletes.archive", invalidates: ["athletes", "rosters"] },
    },
    staleTime: 30_000,
    refine: { name: "athletes" },     // opt in to the Refine provider
  },
});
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
  not CRUD-shaped is a `custom` call by name. Special cases move from the provider into `resources.ts`.
- **Fixtures:** a typed fake per endpoint for component tests, so fixtures can't drift from the types.
- Generated files carry a header, are committed, and `gen:hooks:check` fails CI on drift (same as the client).

## What stays hand-written

- `resources.ts`; hooks that combine several endpoints or hold client state (e.g. `batched-refresh`,
  `useAssistantChat`) live in `react/custom/` and may import generated hooks.
- The `AcademorixClient` interface shrinks to what the fixture adapter needs during the transition; the end
  state is generated (step 4).

## Migration (no screen changes)

1. Generator + `resources.ts` for **one domain** (athletes). Generated hooks keep the **same exported names**;
   the domain's hand-written file re-exports them. Existing screens and tests are the acceptance test.
2. Move domains one at a time (GLM can do the mechanical moves once step 1 lands; one brief per domain).
3. Generate the Refine provider; delete the hand-written one when every console resource is mapped.
4. Generate the `AcademorixClient` interface + fixture adapter skeleton from the client; delete the duplicates.
5. Lint: forbid hand-written query keys and `newIdempotencyKey()` outside generated code.

## Open-source angle (Encore partnership)

As far as we know Encore ships a typed client only — no TanStack Query hooks and no Refine adapter. The generator
is product-neutral by design (`defineResources()` factory, no literals), so it can be published as
`@figentra/encore-query` with Academorix as the reference app. Confirm with Encore that it isn't on their
roadmap first.

## Risks

- A wrong `invalidates` list is now wrong everywhere at once — mitigated by a test that every write endpoint is
  in exactly one resource and declares at least one invalidation.
- Generated names must match today's to avoid touching ~370 consumer files — the step-1 re-export proves it.
- Do not start before launch; this touches every screen's data layer.
