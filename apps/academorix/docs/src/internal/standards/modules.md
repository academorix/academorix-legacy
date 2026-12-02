# Module standard

Decision: [ADR 0048](../adr/0048-modules-thin-services-logic-in-packages.md). Plan and stages:
`cbc6fc6270:docs/plans/modules-and-addons-plan.md`. Package internals: [package.md](package.md). Add-ons add rules on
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
10. **Moves are scripted** (`packages/academorix/cli/src/core/scripts/structure/codemods/move.script.mjs`) and proven: typecheck, tests, an identical
    generated client, an unchanged API inventory.
11. **`@academorix/domain` keeps re-exporting** what moved out of it. Do not rewrite importers as part of a
    move.

## The endpoint declaration (ADR 0050 as amended, ADR 0051 change 2)

The owner chose the Academorix generator (option B, 17 Nov 2026): an exposed endpoint is declared once, in its own
file, and `packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs` writes the literal Encore code from it, so the steps run in one order
everywhere. One action per `actions/<name>.action.ts`, one query per `queries/<name>.query.ts`, beside the service's
`service.declaration.ts` (the format: `cbc6fc6270:docs/plans/encore-declaration-format-2026-11.md`, encore-gen lane):

```ts
export const setFacilitySettings = defineAction({
  key: "set_facility_settings.run",
  doc: "The academy switch for app booking and the billing currency. `facilities.manage`.",
  endpoint: { method: "PUT", path: "/facilities/settings" },
  permission: { key: "facilities.manage", scope: null }, // checked before an idempotent replay is answered
  idempotency: { op: "setFacilitySettings" },
  audit: { action: "facility.updated" },
  prepare: { file: "../facility-console", export: "prepareSetFacilitySettings" },
  input: `{ idempotencyKey: Header<"Idempotency-Key">; publicBookingEnabled: boolean; currency?: string }`,
  output: "{ publicBookingEnabled: boolean; currency: string }",
  typeImports: [],
  handler: { file: "../facility-console", export: "setFacilitySettingsHandler" },
  meta: { risk: "L2", app: null, resource: "facilities", invalidates: ["facilities"], live: false, sensitive: false },
});
```

Literals only: the generator and the catalogue read the file as text and never run it. The generated wrapper in
`api.ts` runs, in this order: the permission, the app gate when `meta.app` is set (`assertApp` in
`services/platform/service-kit/app-gate.ts`, answered from the academy's plan), the input schema when `meta.input` names one
(`validateInput` in `services/platform/service-kit/kit/validate-input.ts`, the same zod schema the form uses), `prepare`, the
idempotent replay, one tenant transaction around the handler, the audit line (only when the handler returns one),
and after the commit one live notice per changed record when `meta.live` is true (`meta.liveResource` when the
notice's word differs from the hooks' `resource`). A handler is a plain function `(ctx, req, prepared)` that returns
`{ out, audit, live? }`; it imports nothing from `encore.dev` and cannot record another audit action than the
declared one.

`meta` (`services/platform/service-kit/kit/action-meta.ts`) is also what the catalogue (`apps/academorix/docs/src/internal/api/actions.json`) and the AI tool table
read: `risk` (L0 to L4, from `packages/figentra/iam/src/academorix/permission-risk.ts`), `actors`, `app`, `input`,
`resource`, `invalidates`, `live`, `sensitive`, and `tool` (always `default: false`; tools are switched on by the
owner, never by a declaration).

What cannot be declared yet stays hand-written and is listed in the service declaration's `handWritten` with a
reason (several transactions, a stream, a cross-service call in the middle, a body-field idempotency key).

Tools (the ones marked "(later)" are not on the base yet: they arrive in a later step of the train, with the
platform foundations tools; do not rely on them until then):

- (later) `node tools/scripts/new-service.mjs <group>/<name>`: a new service in this format, generated and checked.
- (later) `node tools/scripts/new-endpoint.mjs <service-dir> <name> --kind action|query ...`: a new declared endpoint
  with a handler stub and a test stub; prints the hooks and i18n entries to add.
- A declared service's `src/service.declaration.ts` is the source of truth that `pnpm academorix gen service`
  reads. The codemod that converted hand-written services is retired (ACA-2841): a hand-written endpoint moves
  to a declaration by hand, one service per commit, with its tests.
- `pnpm academorix codemod declaration-to-actions <service> --write` (encore-gen's): the older single-file
  `service.declaration.ts` to per-action files, hash and output unchanged.
- `pnpm academorix gen service <service>` and `--all --check`; `--surface` prints what Encore reads.
- (later) `node tools/scripts/gen-contract-part.mjs <domain>`: the matching contract part of `@academorix/api` from the
  catalogue and a small table in `tools/scripts/data/contract-parts/`.

Every conversion is one service per commit, proven by `pnpm academorix api compat --base HEAD` (zero wire
differences), the typed client unchanged (`cd services && node scripts/gen-client.mjs --check`) and the service's
tests.

A use-case takes the tenant-bound `EntityManager` for its own service's tables (ADR 0051 change 1); ports stay
for what is outside the service: the publisher, the clock, other services, providers.

## Checklist for a new or converted module

- [ ] Package scaffolded with `packages/academorix/cli/src/core/scripts/new/new-package.script.mjs`; `pnpm academorix check package-shape` reports nothing new.
- [ ] `src/index.ts` holds re-exports only; `./node` and `./testing` are separate exports.
- [ ] The service resolves the module and its `./node` through `services/tsconfig.json`, and the backend
      starts (`encore run --browser=never`).
- [ ] Every tenant-owned table has RLS ENABLE + FORCE; `isolation.test.ts` passes through the endpoints.
- [ ] No tenant id or scope id is taken from request input (AGENTS.md rule 10).
- [ ] The PII table in the module's and the service's `AGENTS.md` is current; a new kind of personal data
      also has a row in the root `AGENTS.md`.
- [ ] Topics follow the versioning rules; `pnpm academorix events versions` passes; `backend-events.md` has the row.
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
