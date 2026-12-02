# Service declaration and generated files

Status: in force on the `encore-gen` branch (ADR 0050, amended 17 Nov 2026). Source of truth for the generator
`packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs`; the full specification is `cbc6fc6270:docs/plans/encore-declaration-format-2026-11.md`.

## What a service declares

A service folder (the one with `encore.service.ts`) holds one `src/service.declaration.ts` and, for every endpoint the generator
writes, one file per action or query (under `src/modules/<module>/actions` and `queries`). Nothing in these files is run: the generator reads them as text, so every value is a literal.

| File                           | Holds                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/service.declaration.ts`   | `defineService({...})`: name, `preset`, middlewares, database, entities, idempotency, audit, erasure, topics/subscriptions/cron, `workflows`, `handWritten`, `order` |
| `src/modules/<m>/actions/<name>.action.ts` | one write: `export const <camelName> = defineAction({...})`                                                                                 |
| `src/modules/<m>/queries/<name>.query.ts` | one read: `export const <camelName> = defineQuery({...})`                                                                                   |
| the handlers, wire types, ...  | plain TypeScript, hand-written; handlers are plain functions `(ctx, req, prepared) => { out, audit }` and import nothing from `encore.dev` |

An older single-file form (`endpoints: [...]` inside `service.declaration.ts`) is still read until every service has moved; mixing
the two in one service is refused (G18). A reference in a declaration (`file`, `from`) is written from where the declaration sits, like an
import: `./things` in `src/service.declaration.ts` is `src/things.ts`; the reader re-roots it to the service folder.

## App presets, workflow triggers and event versions (row 14.22, ACA-201)

- **Presets.** `services/app.declaration.ts` holds `export const declaration = defineApp({ presets: { <name>: {...} } })`. A service
  that writes `preset: "<name>"` takes the preset's `middlewares`, `idempotency`, `audit`, `topics.delivery` and `subscriptions`
  (`ackDeadline`, `maxConcurrency`, `retryPolicy`) wherever it declares none itself; `idempotency` and `audit` only when it has a
  keyed or an audited write. The preset's values are part of the hashed model, so changing a preset makes its services stale until
  they are generated again. The gateway and CORS are not presets: they stay in `services/encore.app` (one gateway per product) and
  the app declaration refuses them (G24).
- **`workflows: true`** (or `{ title, every, maxConcurrency }`) writes `workflow-triggers.ts`: the `<name>-workflow-tick` topic
  (an internal job) and its subscription, the `POST /internal/<name>/workflows/tick` sweeper and the `<name>-workflows` cron, the
  shape tenancy and notifications write by hand. The engine stays the service's own `workflows()` in `./workflows` (G23).
- **Event versions.** A generated topic declares `version: N` (its payload's literal `version: N`, checked in the file the payload
  is imported from), a version 2 or later lives on `<name>-vN` and names its predecessor with `supersedes`, and `internalJob: true`
  is exempt: the rules of `apps/academorix/docs/src/internal/standards/event-versioning.md`, applied from the declaration (G22).

## One worked example (`academy/structure`, `createCustomAttribute`)

```ts
// src/modules/structure/actions/create-custom-attribute.action.ts
import { defineAction } from "../../../../../../lib/kit/declaration";

export const createCustomAttribute = defineAction({
  key: "custom_attribute.create",
  doc: "`POST /structure/custom-attributes` — add a field.",
  endpoint: { method: "POST", path: "/structure/custom-attributes" },
  permission: { key: "structure.edit", scope: null },
  idempotency: { op: "createCustomAttribute" },
  audit: { action: "custom_attribute.created" },
  prepare: { file: "../functions/custom-attributes", export: "prepareCreateCustomAttribute" },
  input: "Idem & CustomAttributeDraftWire",
  output: "CustomAttributeWire",
  typeImports: [
    { from: "../functions/custom-attributes", names: ["CustomAttributeDraftWire", "CustomAttributeWire"] },
  ],
  handler: { file: "../functions/custom-attributes", export: "createCustomAttributeHandler" },
});
```

Run `pnpm academorix gen service academy/structure` and `src/modules/structure/actions/api.ts` gets the wrapper: caller and tenant, permission **before** the
replay, input check, idempotency (key required, replay), one tenant transaction around the handler, the audit entry only when the
handler returned one. `--check` exits 1 when a generated file is stale, hand-edited or missing. `--surface [--ref <rev>]` prints every
literal Encore reads, to prove nothing changed. An endpoint that cannot keep today's order (authorise inside the replay, a `dryRun`
bypass, several transactions, secrets before the transaction) stays hand-written and is listed in `handWritten`.

Refusals have codes: G1 to G12 (write needs permission, idempotency and audit; query on a write method; unknown middleware or
entity; unknown option; duplicate route; a tenant or scope field in a request; an undeclared `api(` export; a non-literal; a missing
handler; an unknown type name; erasure mode; a changed keyspace pattern or migrations path), G13 to G19 (file kinds, names, keys,
order, mixed formats), G20 (a hand-written `src/infra/cache.ts` that holds more than the idempotency keyspace), G21 to G24 (topic files, versions, workflows, presets)
and G25 (`edgeProof: true` without `export const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret")` in `src/infra/secrets.ts`). One line for each, the flags
(`--adopt`, `--out`, `--root`, `--unsplit`), the codemod and the proof gate: `packages/academorix/cli/src/core/scripts/gen/readme-gen-service.md`.

## Files the generator writes: the services layout

`gen service` writes the services layout (`packages/academorix/cli/src/core/gen/functions/layout.function.mjs` is the table of places, and
`academorix structure services` places the same files from the same table, so a moved service and a generated one agree). The root
holds the entry file only. Every generated file carries the header
`// GENERATED by pnpm academorix gen service from src/service.declaration.ts. Do not edit` and a declaration hash:

| File                                                                | When                                                           |
| ------------------------------------------------------------------- | -------------------------------------------------------------- |
| `encore.service.ts`                                                 | always (the service root)                                      |
| `src/database/database.ts`, `src/infra/database.ts`, `src/database/orm.ts` | a database (the form of `repo-layout.md` section 3)       |
| `src/infra/cache.ts`                                                | `idempotency`                                                  |
| `src/infra/topics.ts` (or the file a topic's `file` names)          | `generated.topics`                                             |
| `src/infra/cron.ts`                                                 | `generated.crons`                                              |
| `src/modules/<m>/functions/audit-publish.ts`                        | `audit`                                                        |
| `src/modules/<m>/functions/support-recorder.ts`                     | `impersonationGuard(supportRecorder)`                          |
| `src/modules/<m>/listeners/erasure.ts`                              | `erasure: { mode: "standard" }`                                |
| `src/modules/<m>/actions/api.ts`                                    | endpoints                                                      |
| `src/modules/<m>/listeners/subscriptions.ts`                        | `generated.subscriptions`                                      |
| `src/modules/<m>/listeners/workflow-triggers.ts`                    | `workflows: true`                                              |

`<m>` is the service's folder name in snake_case. A topic's `file` is `./infra/<name>` in the declaration (written from `src/`, a file of
`src/infra`, never named like another file of it: G21).

The hand-written files a generated file imports by a fixed name sit at fixed places too: the module gate (`src/modules/<m>/functions/gate.ts`),
the no-store middleware (`.../functions/no-store.ts`), the workflow engine (`.../functions/workflows.function.ts`) and the service's
secrets (`src/infra/secrets.ts`, where `edgeProof` finds `edgeWorkerSharedSecret`: G25). Generated files import `services/platform/service-kit` as `#lib/…`.

Also fixed, by Encore's rules (the typed client names a type by the directory that declares it, so moving a file that declares an
endpoint-signature type changes the client): `src/service.declaration.ts`, `src/database/entities/entities.ts` (the generator reads it),
`src/database/migrations/`, and every file that declares a wire type used in an endpoint signature. `actions/` and `queries/` files hold
literals only and may sit anywhere below `src/`, usually `src/modules/<m>/`, provided every `file:` and `from:` reference in them is
relative to the declaring file (the reader re-roots them) and the check below stays green.

## The endpoint registry (`services/endpoints.json`) is emitted from the declarations

`pnpm academorix gen service --all --registry` writes the registry rows of every declared service into
`services/endpoints.json`, and `--all --registry --check` fails when a declared service's rows are stale or hand-edited. It is a
separate flag on purpose: the file is shared, so a conversion does not touch it; the train (or the owner of the set) runs it once.
A row is written only for an endpoint that names `meta.resource` (the registry is the endpoints whose hooks refresh a resource);
`meta.invalidates` becomes `invalidates`, an action with `idempotency` becomes `idempotent: true`, `permission.key` and
`audit.action` become `permission` and `audit`, `http.sensitive` or `meta.sensitive` becomes `specialCategory`. Rows of services with no
declaration stay hand-written and keep their place; a declared service's rows replace its old ones where they were. The
generator REFUSES to write while a declared service would lose a committed row (its endpoint names no `meta.resource`): it names
the rows, and nothing is written. So before the first `--registry` run after a conversion, declare `meta.resource` (and, for a
write, `meta.invalidates`: `packages/academorix/cli/src/core/scripts/api/endpoint-registry.script.mjs` rejects a registered write with no invalidation) on every endpoint
that has a row today.

## The gate for any change to a converted service

`pnpm academorix gen service --all --check` exits 0; `--surface` equals the surface before the change; `encore gen client`
output is byte-identical (except the app slug); migrations are untouched. The service's `order.test.ts` and tests run through
`lane-test`, one service at a time, and in the check lane. The first conversion of a service passes `--adopt` (a write refuses to
replace a file that has no GENERATED header).

## Golden test

`packages/academorix/cli/__tests__/gen/gen-service.test.mjs` ends with a test that runs `pnpm academorix gen service --all --check` on the repository
itself: it fails when a generated file no longer matches its declaration or the generator (a changed generator, a hand edit, a
declaration changed without a regeneration). The fix is always `pnpm academorix gen service --all` and a commit of the
regenerated files. Run it with `node --test --test-name-pattern golden packages/academorix/cli/__tests__/gen/gen-service.test.mjs`.

## Known limits

- A subscription whose handler is hand-written and driven by tests stays hand-written: a subscription in a generated file is not
  registered in an `encore test` process, so a test that waits for a delivery never gets one (found on `care/documents`, fixed on
  `platform/onboarding`).
- The surface cannot see where a resource is declared; audit placement is never moved (an endpoint that audits inside the transaction
  stays hand-written).
- No existing service is converted before launch (lead's order, 17 Nov 2026); the pilot (`academy/structure`) and new services only.
