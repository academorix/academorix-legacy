# gen-service and its codemod

`packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs` writes the literal Encore files of one service from one declaration. The codemod
`packages/academorix/cli/src/core/scripts/codemod/codemods/declaration-to-actions.script.mjs` turns the older inline declaration into one file per action and query.
Both are plain Node scripts with no dependency of their own (they use the repository's TypeScript parser and its `oxfmt`).

Background and decisions: `cbc6fc6270:docs/plans/encore-generator-study-2026-11.md` (the study and the proof, section 13),
`cbc6fc6270:docs/plans/encore-generator-decision-2026-11.md`, `cbc6fc6270:docs/plans/encore-declaration-format-2026-11.md` (the file format),
`apps/academorix/help/src/internal/standards/service-declaration.md` (the short standard and one worked example), ADR 0050 (amended 17 Nov 2026).
The scripts' own tests are `packages/academorix/cli/__tests__/gen/gen-service.test.mjs`.

Status on development (27 Nov 2026): 16 services are declared in `service.declaration.ts` and generated. Twelve came
with the conversion bundle (`packages/academorix/cli/src/config/codemod/codemods/conversions/`, replayed with `codemods/replay-conversion.mjs`,
ACA-1573 and ACA-1729): `academorix/attendance`, `desk/front-desk`, `academorix/structure` (the pilot), `care/documents`,
`academorix/wearables` and the seven platform services `forms`, `ocr`, `onboarding`, `person-registry`, `verification`,
`wallet` and `webhooks`; `competitions/competition`, `venue/facilities`, `academorix/development` and `academorix/reports` were
declared in their own lanes. The 17 Nov rule that no existing service is converted before launch no longer describes the
tree: another service is converted by its own issue (a replayed patch or by hand, then `gen-service <svc> --check`), and
new services start declared. Moving a declared service into `src/modules` is the member-standard wave
(`packages/academorix/cli/src/core/scripts/structure/move-wave.script.mjs`), one service per commit.

## 1. How to declare a service

A service folder (the one with `encore.service.ts`) holds `service.declaration.ts`:

```ts
export const declaration = defineService({ name, summary, middlewares, database, idempotency, audit, erasure, ... });
```

Nothing in it is run. The generator reads it with the TypeScript parser, so every value is a literal: strings, template literals
without `${}`, numbers, booleans, `null`, arrays and objects. A function, a variable or a call is refused (G8).

Top-level keys (anything else is G12): `name`, `summary`, `preset`, `middlewares`, `database`, `idempotency`, `audit`, `erasure`,
`resources`, `generated` (topics, subscriptions, crons), `workflows`, `endpoints` (the older inline form), `handWritten`, `gate`,
`edgeProof`; the split form adds `order`. `preset`, `workflows` and the topic versions are section 9.

An endpoint is one `defineAction({...})` (a write: permission, idempotency, audit, one tenant transaction) or one
`defineQuery({...})` (a read: no idempotency, no audit, GET unless a `postReason` says why it is a POST). The handler stays a
plain function `(ctx, req, prepared) => { out, audit }` in a hand-written file and imports nothing from `encore.dev`; the
declaration points at it with `handler: { file, export }`. A worked example is in `apps/academorix/help/src/internal/standards/service-declaration.md`.

An endpoint that cannot keep today's order (authorise inside the replay, a `dryRun` bypass, several transactions, secrets read
before the transaction) is not generated. It stays hand-written and is listed in `handWritten.endpoints`; the generator checks
that the list is complete (G7) and that each export exists (G9), so a new undeclared `api(` export fails `--check`.

### Per-action layout and key rules (the split format)

One file per endpoint, named after its export: `<kebab(name)>.action.ts` or `<kebab(name)>.query.ts`; the export is the
camelCase of the stem (`getIDs` does not round-trip and stops the codemod). The reader finds them recursively, so three layouts
read back identically:

| Layout (codemod `--layout`) | Where the files go |
| --------------------------- | ------------------ |
| `folders` (default)         | `actions/` and `queries/` at the service root |
| `root`                      | the service root |
| `modules`                   | `src/modules/<module>/actions` and `.../queries` (`--module <name>`, default the folder name in snake_case) |

References in these files (`handler.file`, `prepare.file`, `typeImports[].from`, `meta.input.file`) are relative to the declaring
file, like an import; the reader re-roots them. A reference that leaves the service folder is G8.

Every action and query has a `key`: `"<resource>.<verb>"`, two snake_case words (G17), unique in the service. The codemod proposes
one (a known verb first and more words after it gives `<rest>.<verb>`, so `createCustomAttribute` becomes
`custom_attribute.create`; otherwise `<all words>.get` for a query and `.run` for an action) and corrects the poor ones from a
table (`KEY_FIXES` in the codemod, for example `listForms` becomes `form.list`). `key` and `order` are not in the hashed model:
renaming a key makes no generated file stale. `order: [names]` in `service.declaration.ts` lists every export once, in the order
`api.ts` should write them (G16). The inline form (`endpoints: [...]` in the declaration) is still read; mixing the two in one
service is G18.

## 2. How to run the generator

```
pnpm academorix gen service academorix/structure                  write the generated files
pnpm academorix gen service academorix/structure --check          exit 1 if a generated file is stale, hand-edited, missing or orphaned
pnpm academorix gen service --all [--check]                    every services/**/service.declaration.ts
pnpm academorix gen service academorix/structure --surface [--ref <rev>] [--dir <path>]
pnpm academorix gen service academorix/structure --out <dir>      write into <dir> (the folder is copied there first)
pnpm academorix gen service academorix/structure --adopt          first conversion of a service
```

| Flag | What it does |
| ---- | ------------ |
| (none) | writes `encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`, `audit-publish.ts`, `support-recorder.ts` (only with `impersonationGuard(supportRecorder)`), `erasure.ts` (standard mode), `api.ts` and, when declared, `topics.ts`, `subscriptions.ts`, `cron.ts`, `workflow-triggers.ts` (`workflows: true`). Each starts with `// GENERATED by pnpm academorix gen service ... Do not edit` and `// gen-service/1 declaration sha256 <16 hex>.`, and is formatted by the repository's oxfmt. Deterministic: no clock, no random value. A second run changes nothing. |
| `--check` | read only. Reports `missing`, `stale` (declaration changed), `hand-edited` (same hash, different text, or no header), `orphan` (generated file the declaration no longer produces). Exit 1 on any. A hand edit is repaired by one write run. |
| `--surface [--ref <rev>] [--dir <path>]` | prints one canonical JSON plus a sha256 of every literal Encore reads in the folder (Service and middlewares, database, keyspace pattern, topics, subscriptions, crons, `api()` options, JSDoc, secrets), from the working tree, a folder, or a git revision. `--ref` must not start with a dash. |
| `--all` | every service that holds a declaration, in sorted order. |
| `--out <dir>` | the service folder is copied to `<dir>` and the files are written there; the source is untouched. Use it to compare before converting. |
| `--root <dir>` | repository root (tests and scratch copies). |
| `--adopt` | a write refuses to replace a target file that has no GENERATED header (it is hand-written). The first conversion of a service passes `--adopt`; a re-run over generated files never needs it. `--out` is exempt. |
| `--unsplit` | the handlers are still in their old files: skips G9 (handler exists) and G7 (endpoint written twice). Only for the step before the handlers are moved. |
| `--format json` | findings as JSON. |

The service id is `<area>/<name>` (`^[a-z0-9-]+/[a-z0-9-]+$`; `services/` in front is accepted). Anything else, and a `--ref` that
starts with a dash, exits 2: the id becomes a path that is written into.

Exit codes: 0 clean, 1 findings, 2 usage or an unreadable argument.

## 3. The codemod

```
pnpm academorix codemod declaration-to-actions academorix/structure platform/forms --dry-run
pnpm academorix codemod declaration-to-actions <service> --write [--layout folders|root|modules] [--module <name>] [--root <dir>]
pnpm academorix codemod declaration-to-actions --all --check
```

Modes (one; none means `--dry-run`): `--dry-run` does everything including the proof and writes nothing, and prints the table
`name  kind  key  file`; `--check` exits 1 while a service still has the inline format or is refused, 0 when all are split;
`--write` writes after the proof. Idempotent: a service with no `endpoints` property is skipped.

What it does per service: the service must generate clean as it is; each endpoint is printed as `<dir>/<kebab(name)>.<kind>.ts`
with refs relative to the new file and a key; `service.declaration.ts` is edited in place (`endpoints` becomes `order: [...]`,
every comment and the header stay, a comment inside an endpoint element moves into that endpoint's file; a comment in a nested
value or between `defineQuery(` and its object has no counterpart and the service is refused); every file goes through oxfmt.
Then the proof, in memory, before anything is written: the new files overlay the folder on a virtual filesystem and the generator
reads it back with the inline format switched off (G19 on). The model must have the identical canonical JSON, the identical
declaration hash and the identical `emitAll` output, every generated file must be byte-identical, and the order and keys read back
must be the ones written. Any difference refuses the service and writes nothing. It never overwrites an existing file, never runs
Encore and never touches a service outside `--root`.

## 4. What the generator refuses

Every refusal is a finding with a rule, a file and a line. One line each, read from `packages/academorix/cli/src/core/gen/functions/declaration.function.mjs`
and `read-service.mjs`:

| Rule | Refusal |
| ---- | ------- |
| G1 | a write lacks `permission.key` (or `"member"`), `idempotency.op` or `audit.action` (`audit: null` only when it records none today; `idempotency: null` only together with `audit: null`, and then the request carries no key); its request does not carry the key (`Idem`, one imported interface that declares `idempotencyKey`, or a type literal; with `idempotency.key: "body"` a plain `idempotencyKey: string`); an op uses a brace other than `{a.userID}`, `{a.tenantID}`, `{req.<field>}`, or names a field the request does not have; a named request extends another type |
| G2 | method and kind disagree: an action as GET; a query as PUT, PATCH or DELETE, or as POST without a `postReason`; a `postReason` on a query that is not a POST; a query that carries an idempotency key |
| G3 | an unknown or repeated middleware, `impersonationGuard` written other than `impersonationGuard(supportRecorder)`, an entity `./entities.ts` does not export (or has no `entities.ts`), a hand-written `support-recorder.ts` with no `impersonationGuard` in `middlewares` |
| G4 | an `http` option the generator does not write: only `method`, `path`, `tags` (`safety-always`, `safety-read`, `financial`, `writes-as-caller`, `operator-system`) and `sensitive: true`; an exposed endpoint is `expose: true, auth: true` and writes neither, an internal one writes `expose: false` (`auth` true, false or absent) |
| G5 | a path without a leading `/`, the same method and path twice, two endpoints with one name, one export used twice, a topic, subscription or cron name declared twice |
| G6 | a request with a field named `tenantId`, `tenantID` or `scopePath` (tenant and scope come from the session) |
| G7 | an `api(` export in the folder that is neither generated nor in `handWritten.endpoints`, or one that is declared generated and also written by hand |
| G8 | something that is not a literal in the declaration; no `export const declaration = defineService({...})`; a missing declaration file; a `define*()` that is not one object literal; a file reference that leaves the service folder |
| G9 | a handler, `prepare`, topic or `handWritten` export that its file does not export (skipped by `--unsplit`) |
| G10 | a type name in a request or response that `typeImports` does not import and is not a global |
| G11 | `erasure.ts` is neither generated nor the standard shape; declare `erasure: { mode: "hand" }` |
| G12 | an unknown top-level key; a Service option the generator cannot write; a keyspace pattern (`idempotency.pattern`, a changed one would run a retried write twice); a `database.migrations` other than `./migrations` |
| G13 | a `defineAction` in a `*.query.ts`, the reverse, or a `define*` call in a file with neither suffix (`kind_suffix_mismatch`) |
| G14 | an endpoint file with no define call and no `api(`, with both, with more than one define call, or whose define call is not one object literal (`kind_declaration_count`) |
| G15 | the export is not the camelCase of the file stem (`kind_class_name`) |
| G16 | `order` is not a permutation of the actions and queries found (`order_mismatch`) |
| G17 | a `key` that is not `<resource>.<verb>` in snake_case, or used twice (`key_invalid`, `key_duplicate`) |
| G18 | the declaration has `endpoints` and also an `order` or a define file (`format_mixed`) |
| G19 | the declaration lists `endpoints` inline while the inline format is switched off (`endpoints_inline`; only the codemod's proof switches it off today) |
| G20 | `cache.ts` is hand-written and holds more than `idempotencyStore`; the generator would overwrite it, move the other keyspace to its own file |
| G21 | a topic's `file` that is the name of another generated file, or that holds a hand-written topic (`resources.topics`): a generated topics file may not replace either. Committed in `806ed7475`; case-insensitive match and the `./actions` and `./queries` folder names added in `3501a36bd` |
| G22 | a generated topic with no `version` (and no `internalJob: true`); a version that is not a whole number of 1 or more; `<name>-vN` whose version is not N, or a version 2 or later on a name without `-vN`; a v1 with `supersedes`, a v2 or later without it, or whose predecessor is not a generated topic of the declaration with version N-1 (unless `{ name, removed: true }`), or is marked removed while still declared; an internal job with `supersedes`; a payload not in `typeImports`, imported from a package, or whose file does not declare it with that literal `version: N` |
| G23 | `workflows: true` while another generated topic, subscription, cron, endpoint or hand-written endpoint takes a trigger's export or Encore name (`WorkflowTickV1`, `workflowTick`, `_workflowTick`, `runWorkflows`, `_workflows`; `<name>-workflow-tick`, `<name>-workflows`, `POST /internal/<name>/workflows/tick`), another file of the folder still declares one, or `workflow-triggers.ts` is hand-written. A missing engine (`workflows` exported by `./workflows`) is G9 |
| G24 | the app declaration: not `export const declaration = defineApp({...})`, a key other than `presets` (the `encore.app` keys `global_cors`, `gateway`, ... are answered "stays in services/encore.app"), a preset key other than `middlewares`, `idempotency`, `audit`, `topics`, `subscriptions`; a service's `preset` that is not declared, or named while `services/app.declaration.ts` does not exist |
| `shape` | a field of the wrong type or value (a name that is not a word, a `typeImports` name nothing uses, an unknown key inside `permission`, `idempotency`, `audit`, an unknown HTTP method, a missing summary, `database.access` outside its two values, the typed fields of generated topics, subscriptions and crons: `ackDeadline` and `every` as durations, `maxConcurrency` a whole number of 1 or more, `delivery` one of Encore's two guarantees, a cron `schedule` of five fields) |

`--check` adds `missing`, `stale`, `hand-edited` and `orphan` (section 2; an orphan is any top-level `.ts` of the folder that carries the GENERATED header and that the declaration no longer produces, so a topics file named with `file` is found too).

## 5. The proof gate for any change to a converted service

All of these hold before a conversion or a generator change is committed (one reversible commit per service):

1. `pnpm academorix gen service --all --check` exits 0.
2. `--surface` equals the surface before the change (`--surface --ref <parent>` against the working tree): every literal Encore reads.
3. `encore gen client` is byte-identical to the parent's, except the app slug. It parses the whole app and starts no server.
4. `migrations/`, `services/encore.app`, the auth handler and every other service are untouched (`git diff --exit-code`).
5. The inventory (`api-inventory.mjs`), the catalogue (`action-catalogue.mjs`) and the events catalogue (`event-catalogue.mjs`) regenerated at the
   parent and at the change are equal, ignoring `source`; `pnpm academorix api compat --base <parent> --strict` shows no difference. Do not trust the
   committed inventory: regenerate both sides.
6. `lane-test <area>/<service>`, one service per run and one run at a time per worktree (two runs at once, or another lane's `encore test`,
   drop each other's test databases: `database "x" does not exist`). Its own tests and the service's `order.test.ts` must pass; a failing test
   of the service that passed at the parent is a defect of the conversion and blocks that commit (fix it or revert the commit).
7. `node --test packages/academorix/cli/__tests__/gen/gen-service.test.mjs` for a generator change (about 5 minutes: run it in the background).

Never stage `services/encore.app` when `lane-test` has touched it.

## 6. Shapes added for new services

Added for what a new service needs, committed as `806ed7475` (the topics-file collision rule fixed in `3501a36bd`); check `git log`
before relying on them. Read from the code, not yet through a conversion:

- `idempotency: null` with `audit: null`: a write with no key and no audit line. The wrapper is the guard, the session, the permission,
  `prepare`, then one tenant transaction around the handler, with no replay and no `recordAudit`; the request carries no `Idem` and no
  `idempotencyKey` (it may be `null`) and the handler answers the response itself. Not with `db: false`, `before`, `afterCommit` or
  `meta.live`.
- `endpoint: { expose: false }` (and `auth`) for an internal endpoint or a cron target; the literal false is the only value written.
  An internal endpoint with no session (`auth` false or absent) has NO CALLER: it must declare `permission: "none"` (otherwise it is
  refused: the wrapper would start with `tenantCaller()` and fail at run time). Its wrapper has no session, no permission line and no
  tenant: `const orm = await getOrm(); return withGlobal(orm, (em) => handler({ em }, req))`, or `handler({}, req)` with `db: false`
  (a read). `permission: "none"` is refused for an exposed endpoint or one with `auth: true`, and with `prepare`, `before`, `afterCommit`,
  `finish` or `meta` (they take the caller); a write with it has `idempotency: null` and `audit: null`. The handler's first argument has
  the type `NoCallerContext` (`services/platform/service-kit/kit/action.ts`: `{ em?: GlobalEm }`, no `a`).
- `generated.topics[].file: "./events"`: the generated file a topic is written to (without extension; default `topics.ts`), for a service
  whose events other services already import. Topics that name the same file share it.
- Two more `http.tags`: `writes-as-caller` and `operator-system`.
- `meta.module: "<key>"` (ACA-2583): the endpoint belongs to a module of `MODULE_FLAGS`. The wrapper's first line after
  `tenantCaller()` is `await gate.requireModule("<key>", a.tenantID);` (before the permission, `prepare` and the replay), with
  `gate` imported from the service's own `./gate.ts` (`makeModuleGate`, `services/platform/service-kit/module-gate.ts`). It changes the
  declaration hash; `pnpm academorix check module-gates` reads the generated call like a hand-written one. A service whose own `gate`
  is exported as `gate` is refused (the two imports would clash): rename the service gate (person-registry's is `registryGate`).

## 7. Known limits

- **A subscription whose handler is hand-written and driven by tests stays hand-written.** A subscription declared in a generated
  `subscriptions.ts` is not registered in an `encore test` process (the generated `main.ts` imports it in production only), so a test that
  waits for a delivery never gets one. Found on `care/documents` (its existing live-publish test `rejectDocument publishes document update`
  fails) and fixed on `academorix/onboarding` by writing the sample-load subscription back by hand. The generator does not refuse this yet;
  check it by hand for every service whose declaration has `generated.subscriptions`.
- **The surface cannot see where a resource is declared.** Moving a topic or subscription from one file to another leaves the surface and
  the client equal; only the events catalogue's `source` changes. The gate in section 5 is blind to it, so read the diff.
- **Audit placement is never moved.** An endpoint whose audit line is written inside the transaction (or by `tx.audit()`) and not after the
  commit stays hand-written; the generated order records the audit after the replay's commit only when the handler returned an audit draft.
- A kit function cannot declare a resource: Encore refuses a `SQLDatabase`, topic, keyspace or cron name that is not a string literal, even
  inside a helper. That is why the generator writes files.
- The generator writes no raw or stream endpoint (`live`, `presence`, `site-sync`, `studio-sync` stay hand-written) and no endpoint whose
  scope comes from the row it loads.
- A comment in a nested value of an inline endpoint, or between `defineQuery(` and its object, cannot be moved by the codemod.
- The 12 converted services on the branch still use the inline `endpoints: [...]` form. The per-action reader, printer and codemod are built
  and tested on fixtures (`45f63d0d1`); no service has been run through the codemod with `--write`.

## 8. Re-making the 12 conversions on another base: `replay-conversion.mjs`

The 12 service conversions are not landed by hand; they are replayed on the launch base after the other lanes land (commits `314db976c`, `59425bcad`).

```
pnpm academorix codemod replay-conversion --check                     # dry run: which conversions apply, which need a hand merge
pnpm academorix codemod replay-conversion --write --ref <base-ref>    # apply, regenerate with --adopt twice, --all --check, compare surfaces
pnpm academorix codemod replay-conversion --write pay/wallet     # a subset
pnpm academorix codemod replay-conversion --export --from <branch> --since <base-sha>   # re-cut the bundle
```

It needs the generator and the kit (`services/platform/service-kit/kit`) already on the base and a clean `services/`. The bundle is `packages/academorix/cli/src/config/codemod/codemods/conversions/` (one patch per service, `_lib.patch`, `conversions.json`).
Exit 0 means: nothing needs a hand merge, a second regeneration changed no file, `gen-service --all --check` is clean. The sections of this README that describe the generator describe the committed code
at `3501a36bd` (the new-service shapes of section 6 included). Lane-test results of the 12 services: see the lane's hand-over, not repeated here.

## 9. App presets, workflow triggers and event versions (row 14.22, ACA-201)

The manifest additions of `cbc6fc6270:docs/plans/define-app.md`, built into the generator (ADR 0050, amendment of 26 Nov 2026). No service in the
repository uses them yet; they are tested on the widgets fixture (`gen-service.test.mjs`, "row 14.22").

**Presets (G24).** `services/app.declaration.ts`, read like a service declaration (literals only, never run):

```ts
import { defineApp } from "./lib/kit/declaration";

export const declaration = defineApp({
  presets: {
    standard: {
      middlewares: ["principalGuard", "readOnlyAuthExposed", "readOnlyGuard", "retryAfterHeader"],
      idempotency: { keyspace: "idempotencyStore", hours: 24 },
      audit: { recorders: ["recordAudit"] },
      topics: { delivery: "at-least-once" },
      subscriptions: { ackDeadline: "60s", retryPolicy: { maxRetries: 5 } },
    },
  },
});
```

A service writes `preset: "standard"` and leaves out what the preset gives. Its own value always wins (a topic's own `delivery`, a
subscription's own `maxConcurrency`); `idempotency` and `audit` are taken only by a service with a keyed or an audited write, so a
read-only service gets no `cache.ts` or `audit-publish.ts` from a preset. The preset's values are written into the model before it is
checked and hashed: a refusal of a preset value names the app declaration's line, and a changed preset makes every service that takes
it stale (`--check`) until it is generated again. `--all` checks the app declaration once even when no service names a preset. The
gateway and CORS stay in `services/encore.app`: the app declaration refuses those keys.

**`workflows: true` (G23).** Writes `workflow-triggers.ts` with the names tenancy and notifications write by hand:

| Export | Encore resource |
| ------ | --------------- |
| `WorkflowTickV1` (`{ version: 1; at: string }`), `workflowTick` | topic `<name>-workflow-tick`, `@internal-job` |
| `_workflowTick` | its subscription: `await (await workflows()).tickUntilIdle()`, `maxConcurrency` 2 |
| `runWorkflows` | `POST /internal/<name>/workflows/tick`, `expose: false`, answers `{ handled }` |
| `_workflows` | cron `<name>-workflows`, every `1m` |

`workflows: { title, every, maxConcurrency }` changes the cron's title and period and the subscription's concurrency. The engine is the
service's own `workflows()` exported by `./workflows` (packages/figentra/workflows, ADR 0016); its code publishes a poke with
`import { workflowTick } from "./workflow-triggers"`. Converting tenancy or notifications means deleting their hand-written triggers
(`events.ts`, `jobs.ts`) in the same commit: the generator refuses while another file still declares a trigger. Section 7's limit on
generated subscriptions under `encore test` applies to `_workflowTick` too; the cron drives the engine either way.

**Event versions (G22).** Every generated topic declares `version: N` (its payload's literal `version: N`, read in the service file the
payload is imported from) unless it is `internalJob: true`. A breaking change is a new topic `<name>-vN` with `version: N` and
`supersedes: "<name of version N-1>"`, declared in the same declaration, or `supersedes: { name, removed: true }` once the old topic
is gone. The generator writes `/** @supersedes <name> [removed] */` or `/** @internal-job ... */` above the topic, and nothing above a
v1, so a v1 topic is written exactly as before. `packages/academorix/cli/src/core/scripts/event-catalogue/event-versions.script.mjs` (the gate for hand-written topics) follows the
payload's relative type import and passes the generated file too.

**Endpoint registry.** The `defineEndpoint()` options of the plan are the `endpoint` of each action and query; the registry rows are
`--registry` (`apps/academorix/help/src/internal/standards/service-declaration.md`, "The endpoint registry").
