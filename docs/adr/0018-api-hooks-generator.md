# 0018 — Generate the client glue (TanStack hooks, query keys, Refine provider, fixtures) from the endpoint registry

- Status: Proposed; superseded in part by ADR 0050
- Superseded by: ADR 0050 in part (the generator reads the catalogue, not a hand registry), 2026-11-16
- Date: 2026-10-17
- Deciders: owner (to accept); drafted by Claude
- Design brief: [`docs/plans/api-hooks-generator.md`](../plans/api-hooks-generator.md) · depends on
  [ADR-0019](0019-define-endpoint-and-registry.md) · publish as `@figentra/encore-query` (14.13)

## Context

One API is described four times and the copies drift: the generated Encore client, the hand-written
`AcademorixClient` interface + HTTP and fixture adapters (~1,060 lines), ~610 hand-written `use*` hooks (query keys,
`staleTime`, idempotency keys, invalidation) and a hand-written Refine data provider with special cases. Most
review findings sit in that glue — a missing invalidation, a hand-built query key, a forgotten idempotency key, a
stale fixture.

## Decision

1. **Generate, don't hand-write.** From Encore metadata (read from the generated client) plus the endpoint
   registry `services/endpoints.json` (ADR-0019), emit committed files: `generated/hooks/<domain>.ts` (TanStack
   Query, shared by web and mobile), `generated/query-keys.ts`, `generated/refine-provider.ts` (console) and
   `generated/fixtures/<domain>.ts` (typed fakes for component tests).
2. **Rules live in the generator**: writes add the idempotency key inside the hook and invalidate the declared
   resources; query keys are `[resource, op, params]`; cursor lists get `useInfiniteX`; `sensitive: true`
   endpoints get `gcTime: 0` and no persistence; tenant and scope are never hook parameters; `ApiError` / `aborted`
   pass through for screens to toast.
3. **Refine stays a console-only adapter.** We neither build our own Refine nor move mobile or command endpoints
   (`/archive`, `switchTenant`, approvals) onto it; non-CRUD calls are `custom` by name.
4. **One check.** Generation is a stage of `figentra encore compose`; its `--check` fails CI on drift for client,
   hooks and provider together.
5. **Hand-written hooks remain only for composition or client state** (`react/custom/`), importing generated ones.
6. **Migration without screen changes**: athletes first with identical exported names (the old file re-exports),
   then one domain per task, then the Refine provider, the client interface + fixture skeleton, then a lint banning
   hand-written query keys and `newIdempotencyKey()` outside generated code.

## Consequences

- A new endpoint touches one place; the glue-class review findings disappear.
- A wrong `invalidates` list is wrong everywhere at once — guarded by a test that every write endpoint belongs to
  exactly one resource and declares at least one invalidation (14.8).
- Generated names must match today's (~370 consumer files) — the athletes re-export proves it before any other
  domain moves.
- The generator reads a generic registry with no literals, so it can be published for other Encore apps.

## Rejected

- A hand-written `resources.ts` as the resource map (superseded by the registry, ADR-0019).
- Moving every surface onto Refine (web-first, CRUD-shaped).
- Re-parsing service source for metadata (the generated client is already deterministic and checked).

## Revival trigger

Revisit if Encore ships TanStack hooks or a resource registry itself (confirm under 14.9 before publishing 14.13).
