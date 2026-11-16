# Module standard

Decision: [ADR 0048](../adr/0048-modules-thin-services-logic-in-packages.md). Plan and stages:
`docs/plans/modules-and-addons-plan.md`. Package internals: [package.md](package.md). Add-ons add rules on
top of this: [addons.md](addons.md).

Status: the target shape. No module package exists yet (2026-11-15). Until plan stage 3 starts, rules stay in
`@academorix/domain` and services keep their layout. Do not move code to meet this standard during the
launch freeze.

## What goes where

| Code | Home |
| --- | --- |
| Types, ids, DTOs, event payload types, error codes, permission keys | the module, `src/contracts/` |
| Pure rules (no I/O, time injected) | the module, `src/core/` |
| A use-case: the steps of one operation, written against ports | the module, `src/app/` |
| Fakes for the ports, builders, fixtures | the module, `src/testing/` |
| Endpoints, databases and migrations, topics and subscriptions, cron jobs, secrets, cache keyspaces, buckets | the service, always |
| Transactions, tenant context, AuthData, calls to other services, `APIError` | the service, always |

## Layout

```
packages/academorix/<module>/        (name and folder to be confirmed, ADR 0048 section 5)
  package.json  tsconfig.json  tsdown.config.ts  vitest.config.ts
  README.md     what the module is for, its public surface, how to test it
  AGENTS.md     rules for agents + the PII table
  src/
    index.ts          re-exports contracts/ and core/ only
    contracts/        the public contract
    core/             pure rules, tests beside the code
    app/
      ports.ts        what a use-case needs from outside: repositories, publisher, clock
      <use-case>.ts   one operation each, tests beside the code (with the fakes)
      index.ts        exported as "./node"
    testing/          exported as "./testing"

services/<group>/<service>/
  encore.service.ts
  api*.ts             endpoints: authorise, open the transaction, call one use-case, map the result
  adapters.ts         the ports implemented on this service's ORM and outbox
  db.ts  migrations/  events.ts  jobs.ts  cache.ts
  erasure.ts  isolation.test.ts
  README.md  AGENTS.md
```

## Rules

1. **Declare infrastructure in the service, at module top level.** Encore finds it by parsing the service.
   Never declare an endpoint, database, topic, subscription, cron job or secret in a package.
2. **A module imports no Encore.** Not `encore.dev`, not `~encore/*`. What a use-case needs from Encore
   comes in as a port.
3. **A module never opens a connection, sets the tenant or reads AuthData.** The service opens the tenant
   transaction (`withTenant`) and passes the `EntityManager` bound to it, plus ports for what is outside the
   service (ADR 0051 change 1). Nothing a module receives takes a tenant id.
4. **One use-case, one transaction.** Audit and events are staged through the port in that transaction (the
   outbox), never published from the use-case.
5. **Import another module through its `.` export only.** Never its `./node`, never a deep `src/` path.
   Reach another domain's data through its service (an endpoint or a topic).
6. **Apps import `.` only.** `./node` never reaches the console or the mobile app, and is never re-exported
   from `.` or from `@academorix/domain`.
7. **Money is integer minor units. Sport wording comes from `sport(key)` and `terminology()`.** As
   everywhere (AGENTS.md rules 2 and 3).
8. **A use-case returns a typed failure with a stable code.** The service turns it into `APIError`. Codes
   live in the module's contracts.
9. **Events are versioned.** The topic and its payload interface with a literal `version` stay in the
   service's `events.ts`; the payload type may be re-exported from the module's contracts. Follow
   [event-versioning.md](event-versioning.md) and add the row to [backend-events.md](backend-events.md).
10. **Moves are scripted** (`tools/scripts/codemods/move.mjs`) and proven: typecheck, tests, an identical
    generated client, an unchanged API inventory.
11. **`@academorix/domain` keeps re-exporting** what moved out of it. Do not rewrite importers as part of a
    move.

## The endpoint declaration (ADR 0050, ADR 0051 change 2)

An exposed endpoint is declared once and run by one runner, so the steps happen in one order everywhere:

```ts
export const subdivide = defineEndpoint(
  {
    method: "POST",
    path: "/facilities/:resourceId/subdivide",
    expose: true,
    auth: true,
    permission: "facilities.manage", // checked before an idempotent replay is answered
    risk: "L2",
    actors: ["user"],
    idempotency: "required",
    audit: "facility.subdivided",
    resource: "facilities",
    invalidates: ["facilities"],
    app: null, // an ADR 0053 app key gates the endpoint through `assertApp`
    live: true,
    tool: { name: "facilities_subdivide", default: false },
  },
  handler,
);
```

`run(declaration, req)` in `services/lib/endpoint/` applies: caller and tenant, permission, the app gate,
idempotency, `withTenant`, the handler (a use-case given the tenant-bound `em`), audit, live announce, and a
typed failure turned into `APIError`. The literal `api()` call stays in the service (written by
`tools/scripts/gen-service-api.mjs`, or by hand beside the declaration) so Encore's parser sees it. New endpoints
are born this way (`tools/scripts/new-endpoint.mjs`); existing ones move one service per pull request, each
proven by `pnpm api:compat` showing zero wire differences.

A use-case takes the tenant-bound `EntityManager` for its own service's tables (ADR 0051 change 1); ports stay
for what is outside the service: the publisher, the clock, other services, providers.

## Checklist for a new or converted module

- [ ] Package scaffolded with `tools/scripts/new-package.mjs`; `pnpm structure:check` reports nothing new.
- [ ] `src/index.ts` holds re-exports only; `./node` and `./testing` are separate exports.
- [ ] The service resolves the module and its `./node` through `services/tsconfig.json`, and the backend
      starts (`encore run --browser=never`).
- [ ] Every tenant-owned table has RLS ENABLE + FORCE; `isolation.test.ts` passes through the endpoints.
- [ ] No tenant id or scope id is taken from request input (AGENTS.md rule 10).
- [ ] The PII table in the module's and the service's `AGENTS.md` is current; a new kind of personal data
      also has a row in the root `AGENTS.md`.
- [ ] Topics follow the versioning rules; `pnpm events:check` passes; `backend-events.md` has the row.
- [ ] Writes are audited (ids and counts, never special-category values).
- [ ] `erasure.ts` handles academy erasure and account erasure for every table the service owns.
- [ ] Use-cases have Vitest tests on the fakes; the service keeps its database-backed tests.
- [ ] Console bundle budget still passes; the mobile bundle was compared before and after (first modules).
- [ ] If the module is an add-on: the checklist in [addons.md](addons.md) as well.

## Review points

- Does any file under `packages/` import `encore.dev`, `~encore/*`, `services/` or `apps/`?
- Does the service file do more than declare, authorise, open the transaction, call and map? If a rule or a
  branch on business state is in the endpoint, it belongs in the module.
- Can a use-case be given another tenant's data by its caller? It must not be possible by its signature.
- Is anything exported from `.` that a client must not bundle (a use-case, a server-only dependency)?
- Did an import of another module go deeper than its `.` export?
- Did the move change the generated client or the API inventory? It must not.
