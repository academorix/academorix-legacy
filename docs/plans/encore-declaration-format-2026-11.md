# Declaration format: Stackra file kinds, defineX surface (spec, 17 Nov 2026)

**Owner decision (17 Nov):** the surface stays `defineAction`, `defineQuery`, `defineService`, with Stackra file kinds and field shapes (one action per
`<name>.action.ts`, same option names as Stackra `Action({ key, ... })`), so a later move to `extends Action(...)` is a mechanical codemod.

**Defaulted by this lane on 17 Nov (my recommendations; the owner may override):** (1) `endpoint: { method, path }` is an inference (the README has no
name for it); (2) refs are relative to the declaring file; (3) `meta` is a nested object field; (4) the service-level file keeps the name
`service.declaration.ts`; its service is the folder that holds it (the one with `encore.service.ts`), and an action file belongs to the nearest
ancestor folder with a `service.declaration.ts`; (5) `order` is an explicit list; (6) `doc` stays a property; (7) the keys of Appendix A are
used with the five suggested corrections applied (`custom_attribute.list`, `form.list`, `pass.list`, `case.list_mine`,
`onboarding_run.finish_later`); (8) M2 runs right after wave 2a is committed; (9) files live in `actions/` and `queries/` at the service root.

Written by a worker of the `encore-gen` lane; the prototype named in Appendix B is in scratch, not in git.

---

# The worker's specification

Lane `encore-gen`, branch `feat/encore-gen-pilot-2026-11-16`. Written by a worker; read-only on the worktree. Status: a proposal for the
lane to adopt; nothing here is built in the repository.

**Owner decision (17 Nov):** "the declaration surface stays `defineX` (`defineAction`, `defineQuery`, `defineService`), using Stackra file
kinds and field shapes (one action per `<name>.action.ts`, same option names as Stackra `Action({ key, ... })`), so a later move to
`extends Action(...)` is a mechanical codemod."

**What was verified, and what was not.** Verified (scratch prototype, `scratch/format/proto/`, 3 files, ~150 lines; it only imports the
generator's own `parseDeclaration`, `canonicalJson`, `declarationHash`, `emitAll` and `oxfmt` from the worktree and writes under
`scratch/format/`): for all seven converted services, `old declaration -> new files (printer) -> new files read back (reader)` gives a model
whose `canonicalJson` is **identical** to today's, so `declarationHash` is **identical** (structure `310f534baaef265a`, wallet
`598f25a18242121b`, forms `ccb5225f7d46806b`, onboarding `abd9340c71b2f2f9`, verification `2721f11c7fdb17e8`, ocr `1a87c550d4694a48`,
person-registry `d35b2dbe92f79811`) and `emitAll` returns the same text for every generated file. Done in three layouts (files at the
service root; in `actions/` and `queries/`; in `src/modules/<module>/actions|queries/`): all equal. Not verified: the real
`gen-service --all --check` on a converted tree (the generator was not run on the real tree, by instruction), `encore gen client`,
the Encore parser on the new files, and everything about Stackra beyond its README (its ADRs are not on the box except 0007, 0022, 0231,
0526). Where a Stackra name is not in the README the text says "not in the README".

## 0. Sources quoted

README = `/work/reference/stackra/core/packages/developer/gen/README.md` (line numbers are that file's). ADR 0231 =
`/work/reference/stackra/core/apps/docs/src/docs/adr/0231-naming-and-casing-standard.mdx`. MS = `.claude/worktrees/MEMBER-STANDARD.md`.

What the README does and does not give (read in full, 810 lines):

- It names **no** list of kind suffixes and **no** Action or Query option table. The option names that occur, with their lines, are in
  section 2. The only file suffixes it states: `reports/<name>.report.ts` (L314), `models/<base>.model-addition.ts` (L331),
  `database/macros/*.macro.ts` (L435), `*.extend.ts` (L105), `*.error.ts` and `.service.ts` (L501-502), `src/config/docs.config.ts`
  (L245), `tsdown.config.ts` (L105). `.action.ts` and `.query.ts` as suffixes are **not in the README**; they come from MS (L59-60:
  `actions/ <verb>-<noun>.action.ts one write endpoint per file`, `queries/ <noun-or-list>.query.ts one read endpoint per file`) and
  ADR 0231 L74 ("Files: kebab-case, with a kind suffix").
- Stackra's refusal codes about kinds, README L100-103: "a kind class's file suffix and name (`kind_suffix_mismatch`,
  `kind_unregistered_base`, `kind_class_name`, `kind_base_name_reserved`)". **`two_declarations_in_file` is not in the README** (nor is any
  "one class per file" code); the one-declaration rule below is ours, named by analogy.
- Stackra's file order: L80 "Gen sorts files by path, reads each class's kind from its `extends` clause (`extends Schema`, `Action({ key })`,
  `Model.with(...)`, ...)".
- Stackra's service declaration: L129-131 "(`/app` when the action or query writes no `area`, or a service's own `defineService({ area })`)".
  The README does not say which file holds it or what its suffix is. The nearest named files are `stackra.config.ts` at the member root
  (L248, L257) and `export default defineApp({...})` (L770). `.service.ts` is a **different** kind (a service class: L447
  `export class StorefrontService extends Service`), so it must not be used for the service-level file.

## 1. File kinds

### 1.1 The kinds

| File | Holds | Count | Export | Stackra counterpart |
|---|---|---|---|---|
| `<kebab-name>.action.ts` | one write endpoint: `defineAction({...})` | one per action | exactly one named export, `export const <camelName> = defineAction({...})` | `extends Action({ key, ... })` (README L80); class `<Pascal(stem)>Action` (ADR 0231 L29; README L491 `PlaceOrderAction`) |
| `<kebab-name>.query.ts` | one read endpoint: `defineQuery({...})` | one per query | `export const <camelName> = defineQuery({...})` | `extends Query({ key, ... })` (README L319); class `GetProductQuery` (L491) |
| `service.declaration.ts` | `defineService({...})`: everything that is not one endpoint | one per service, **at the service root** (the folder with `encore.service.ts`) | `export const declaration = defineService({...})` (unchanged) | none named in the README (see 0); closest: `defineService({ area })` L130, `stackra.config.ts` L248 |
| any other file | hand-written endpoints (`api(...)`), handlers, wire types, entities | unchanged | unchanged | n/a |
| generated files | `encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`, `audit-publish.ts`, `support-recorder.ts`, `erasure.ts`, `api.ts`, `topics.ts`, `subscriptions.ts`, `cron.ts` | unchanged | unchanged | n/a |

**Export rule (the "default or one named export" question).** The README does not state an export rule for kind files. Every Stackra class
it shows is a named export (`export class StorefrontService extends Service` L447, `export class ListOnAppApprovedListener extends
Listener(...)` L539) and a class name is `PascalCase(stem)` plus `PascalCase(kind)` (ADR 0231 L29). Ours: **exactly one named export, no
default export**, and the identifier is the Encore endpoint name: `createCustomAttribute` in `create-custom-attribute.action.ts`. So the
old `name` field disappears (the identifier is the name), and `camelCase(stem) === identifier` is checked (G15, the analogue of
`kind_class_name`). Round trip kebab/camel was checked on all 33 endpoint names of the seven services: all pass; a name that does not
round-trip (an acronym such as `getIBANs`) is refused by the codemod, which stops and reports it (the name is a wire name and cannot change).

**Discrimination of files with `api(`.** MS gives a hand-written endpoint file the same suffix (`api.ts` and files holding `api({...})`
become `actions/*.action.ts`, MS L73). So the reader decides by content, not by suffix alone:

| Content of a `*.action.ts` / `*.query.ts` | Meaning |
|---|---|
| exactly one `defineAction(` (or `defineQuery(`) call, no `api(` | a declaration file |
| `api(` and no `define*(` call | a hand-written endpoint file: skipped by discovery, must be listed in `handWritten` (existing G7/G9) |
| both | refused G14 |
| neither | refused G14 |
| `defineAction(` in a `*.query.ts`, or the reverse, or a `define*(` call in a file with neither suffix | refused G13 `kind_suffix_mismatch` (README L101) |

### 1.2 Discovery

1. The service folder is the directory of `service.declaration.ts` (found by `findDeclarations`, unchanged).
2. Walk it with the existing `walk` (same `SKIP_DIRS`: `node_modules`, `encore.gen`, `.encore`; code-unit sort of every directory listing),
   **unlimited depth**, and keep paths matching `/\.(action|query)\.ts$/`, dropping `*.test.ts` and `*.d.ts`. A file `x.action.test.ts`
   does not end in `.action.ts`, so tests never match. Depth is unlimited so that `actions/`, `queries/` and `src/modules/<m>/actions/`
   all work and a later move needs no generator change.
3. Each file is parsed with the TypeScript parser and never run (as today). The `define*({...})` argument is evaluated by the same
   literal evaluator as today (strings, template literals without `${}`, numbers, booleans, null, arrays, objects; anything else is G8).
4. The endpoint list of the model is the discovered files in **`order`** (below).

### 1.3 Order (so `api.ts` is byte-identical)

`api.ts` is written in the order of `endpoints[]`, and the order is part of the hash (arrays are not sorted by `canonicalJson`). Today's
order is hand-chosen and is **not** the path order: sorted by `<kebab>.<kind>.ts` it differs from today's for 6 of the 7 services (only wallet
is the same). Stackra's own rule ("Gen sorts files by path", README L80) would therefore change `api.ts`. So:

- `service.declaration.ts` takes one optional field, **`order: readonly string[]`**: the endpoint names (export identifiers), exactly the
  discovered set, each once. Names, not paths, so moving a file does not touch it.
- `order` present: it must be a permutation of the discovered names, else **G16 `order_mismatch`** (names missing from the list, listed
  names with no file, duplicates). `order` absent: sort by service-relative path, code-unit order (Stackra's rule).
- The codemod writes `order` for every migrated service with today's declared order, so `api.ts` is unchanged. For example structure:
  `order: ["adminStructure", "listCustomAttributes", "createCustomAttribute", "updateCustomAttribute", "archiveCustomAttribute"]`.
- `order` is an Academorix extension; the later `extends Action` codemod drops it (Stackra sorts by path, so the order of `api.ts` stops
  being a contract; the Encore client orders by name or parse order, which a Stackra move changes anyway).

Rejected: a numeric `order: 3` in each file (renumbering on every insert; a gap or a duplicate is a silent change); sorting only (changes
`api.ts`); ordering by the old `endpoints` array kept as a list of references (a second list of imports, the very thing being split).

### 1.4 Where the files live

`*.action.ts` and `*.query.ts` may sit anywhere under the service folder; discovery does not care. **Recommendation: `actions/` and
`queries/` folders at the service root** (the migration's default layout; `--layout root|folders|modules` exists for the other two).
Reasons: the folders are Stackra's kind folders and MS's names (L59-60), so member-standard moves them as two whole-folder renames to
`src/modules/<module>/actions` and `queries`; a flat root of 5 to 15 extra files per service is avoided; the files declare no type, so by
the client rule (Encore names a client type by the declaring directory) they are safe anywhere, while files that declare wire types
(`wire.ts`, `wire.api.ts`, the type files named in `typeImports`) stay at the root as today.

### 1.5 References are relative to the declaring file

Every file reference in a declaration (`handler.file`, `prepare.file`, `finish.file`, `permission.scope.from.file`, `typeImports[].from`,
and in `service.declaration.ts` `database.migrations`, `gate.file`, `resources.topics[].file`, `generated.*.file`, `handWritten.endpoints[].file`)
is a relative module specifier **relative to the file that holds it**, without extension, exactly as an import would be:
`"../custom-attributes"` from `actions/create-custom-attribute.action.ts`, `"./custom-attributes"` from the service root.
The reader normalises each to a service-root-relative `"./custom-attributes"` (`posix.normalize` of the join, always prefixed `./`; a
path that leaves the service folder is G8) before the model is built; the model, the hash and the emitter therefore see what they see
today. Why not "relative to the service root" (today's rule, simpler): member-standard's move engine already resolves such strings
relative to the declaring file and rewrites them (`move-engine.mjs` `DECLARATION_PATHS` + `resolveSpecifier(fromFile, spec)`), and rewrites
the strings of a moved file itself; root-relative strings in a file that is not at the root would make it resolve them wrongly.

## 2. Field map

### 2.1 Stackra names that occur in the README (the vocabulary available)

| Name | README line | Quote |
|---|---|---|
| `Action({ key })`, `Query({ key, permission })` | L80, L319 | "`<Name>ReportQuery extends Query({ key: "report.<key>", permission })`" |
| `key` form | L319, L207, L691-692, ADR 0231 L77 | query key written `report.<key>`, locked key `<module>.report.<key>@1` (L319), `loyalty_kit.account.enroll@1` (L207), "`shop.order.cancel@1` is `shopOrderCancelV1`" (L691-692); ADR 0231: "Action keys `<module>.<resource>.<verb>@<version>`" |
| `permission` | L276 | "A `permission` option wins." (over the derived `<module>.<model>.read`) |
| `idempotency` | L281-283, L124-125 | "an action with an endpoint or a tool, with no written `idempotency` (`idempotency_missing`; `Idempotency.Optional` written out is a declaration, ADR 0136 decision 3)"; "an action that is not `Idempotency.Never`" |
| `actors` | L279, L697-698, L136-137 | "an L3 or L4 action whose `actors` include `user` with no `stepUp`"; `ActorKind.Anonymous` |
| `stepUp` | L279-280 | `step_up_missing` |
| `tool` | L270-274 | "A query, or an action whose `actors` include `user`, gets a `tool` entry ... `tool: false` ... `// reason: <why an agent may not call it>`" |
| `effects` | L287-289 | "`effects: [...]` is copied into the entry and feeds the hints" |
| `area` | L129-131 | "every derived route starts with its area, `/<area>`" |
| `cache` (`per`, `invalidateOn`) | L143-153 | "a query cached `per: CacheScope.Site`" |
| `preconditions` | L280-281 | "a query with `preconditions` (`query_precondition`)" (actions only) |
| `job` (`cron`, `queue`, `input`) | L136-139, L589 | "`job_without_system_actor`", "one `CronJob` per action whose `job` has a `cron`" |
| `meter`, `entitlement` | L303-304 | gating options |
| `approval` | L155-163 | seven refusals |
| `public` | L741 | "An action or query marked `public: true`" |
| `reads: "replica"` | L165 | queries |
| `intent`, `intents` | L141 | |
| `handle` | L404, L517, L539-540 | "An action or query's `handle` answers `Promise<Output>` with a Schema class of the member" |
| Input / Output | L297, L404, L698 | "`SearchQueryInput`/`SearchQueryOutput`", "the input is parsed ... then the path parameters, which win" |
| endpoint (concept, no option name) | L281, L692, L706 | "an action with an endpoint or a tool", "with the entry's derived `method` and `path`", "`endpoint_param_unbound`"; method/path are **derived** from key and area; an override exists ("a transition overridden away from `PUT`", L137) but its option name is **not in the README** |

### 2.2 Endpoint fields (today's `endpoints[]` entry -> a `*.action.ts` / `*.query.ts` file)

"Hash" says whether the field is in today's model and so in the declaration hash. "Codemod later" is what the future `declaration ->
extends Action(...)` codemod does with it; where the README is silent the assumption is stated, and every such assumption is an open
question in section 6.

| Today | v2 option | Stackra name | Status | In hash | Codemod later (to `extends Action` / `extends Query`) |
|---|---|---|---|---|---|
| `kind` | implied by `defineAction` / `defineQuery` and the suffix | `Action(...)` / `Query(...)` (L80) | derived | yes (reader sets it) | the base class |
| `name` | the export identifier; file stem = kebab(name) | class `<Pascal(stem)>Action` / `Query` (ADR 0231 L29) | derived | yes (reader sets it) | class name and file keep the stem; the Encore export name is dropped because Stackra derives `shopOrderCancelV1` from the key (L691-692) |
| (new) | **`key`** `"<resource>.<verb>"`, snake_case, two segments, unique in the service | `Action({ key })` (L80), query key without the module (L319); `<module>.` and `@<version>` added by gen (L207, L691) | **adopted** | **no** | `Action({ key })` verbatim (module = the service name in snake_case, version from the lock) |
| `doc` | `doc` (string or `null`, verbatim) | not in the README | extension | yes | the class's JSDoc (the OpenAPI description; assumption) |
| `http.method`, `http.path` | **`endpoint: { method, path }`** | option name **not in the README** (concept L281, L692) | inferred | yes (`http` is rebuilt: `{ method, path, expose: true, auth: true }`) | dropped if the path equals the one Stackra derives from `key` + `area` (L129-131), else kept under Stackra's override option and listed in the report (our paths are not `/app/...`) |
| `http.expose`, `http.auth` (always `true`) | not written; extra keys under `endpoint` are G4 as today | Stackra adapters are `expose: true`, `auth: false` raw (L692) | dropped | yes (reader injects `true`, `true`) | dropped; **behaviour difference** (Encore auth handler vs Stackra's `CallAuthenticator`, L697-698), outside this spec |
| `permission` `{ key, scope }` | `permission` (same value) | `permission` (L276) | kept (shape ours) | yes | `permission.key` -> the `permission` option (a key of a Permissions class; the codemod needs the key -> class table, report line otherwise); `scope.null` -> nothing; `scope.from` and `"anyGranted"` -> a call at the top of `handle` (scope is read from the caller's context in Stackra, L146 `ctx.scope`, `authorize`) |
| `permission: "member"` | `permission: "member"` | none (every Stackra call has a permission) | extension | yes | `// TODO member` + report line (assumption: needs a decision per endpoint) |
| `idempotency: { op }` (actions) | `idempotency: { op }` | `idempotency` (L281-283), value an `Idempotency.*` enum | name kept, value ours | yes | `idempotency: Idempotency.<Required>`: only `Never` and `Optional` are named in the README (L124-125, L282); the codemod reports the endpoint; `op` is dropped (Stackra derives the replay from the key and the `Idempotency-Key` header, L718) |
| `audit: { action } \| null` (actions) | `audit` (same value) | no `audit` option in the README | extension | yes | dropped (assumption: Stackra's pipeline audits by key); the word goes into the report so no audit action is lost silently |
| `prepare: { file, export, phase? }` | `prepare` (same shape, `file` relative to the declaring file) | none; `preconditions` (L280) is state checks, actions only | extension | yes | the first statement of `handle` (a call to the same function); `phase: "beforePermission"` is dropped with a report line (Stackra's pipeline order is fixed, input validated first, L699-700) |
| `finish: { file, export }` (actions) | `finish` | none | extension | yes | the last statement of `handle` |
| `request` (type text or `null`) | **`input`** (same text) | Input class (L404, L698) | renamed | yes (`request`) | a `<Pascal>Input` Schema class (see risk R3: text to class is mechanical only for plain object types); `Idem &` and `Header<"Idempotency-Key">` are dropped (Stackra lifts the header, L718) |
| `response` (type text) | **`output`** (same text) | Output class (L404) | renamed | yes (`response`) | a `<Pascal>Output` Schema class, same remark |
| `typeImports` | `typeImports` (same shape, `from` relative to the declaring file) | none (Stackra files import for real) | extension | yes | dropped; the Schema classes import their own types |
| `handler: { file, export }` | `handler` (same shape) | `handle` is a method (L404) | extension | yes | the body of `async handle(input, ctx)`: a call to the same function, unwrapping `ActionResult { out, audit }` (the audit part is reported) |
| (future, platform-foundations) `meta` | `meta?: ActionMeta` (their `services/lib/kit/action-meta.ts`) | inside it: `risk`, `actors`, `tool` follow Stackra (L270-289) | extension | **no** (see 4.3) | hoisted: `meta.actors` -> `actors`, `meta.tool` -> `tool`, `meta.risk` -> dropped (Stackra takes it from the permission's Permissions class, L284-286), `meta.app` -> `entitlement` (L303; assumption), `meta.live` / `resource` / `invalidates` / `sensitive` / `input` -> reported |

Field order written by the printer (and expected by review): `key`, `doc`, `endpoint`, `permission`, `idempotency`, `audit`, `prepare`,
`finish`, `input`, `output`, `typeImports`, `handler` (then `meta`). Key order does not matter to the hash.

Refused (as today): any key outside this list (G12 shape), `endpoint` keys other than `method` and `path` (G4), a query with
`idempotency`/`audit`/`finish` (G2), everything that today's validation refuses (G1, G2, G4 to G6, G9, G10) with the file and line of the
action file. New refusals: G13 `kind_suffix_mismatch`, G14 `kind_declaration_count`, G15 `kind_class_name`, G16 `order_mismatch`, G17
`key_invalid` / `key_duplicate`, G18 `format_mixed`, G19 `endpoints_inline` (after the old format is removed).

### 2.3 Service-level fields (`service.declaration.ts`)

Unchanged in name and shape, except `endpoints` goes away and `order` appears. All of them are in the model and the hash as today
(`order` is not).

| Today | v2 | Stackra counterpart | Codemod later |
|---|---|---|---|
| `name` | `name` | the member / module key (snake_case, ADR 0264 via README L130: module key one segment; not on the box) | derived from the folder |
| `summary` | `summary` | none | the module README / class JSDoc |
| `middlewares` | `middlewares` | request guards bound from the packages' manifests (`OriginGuard`, `CsrfGuard`, L671-676) | dropped; report |
| `database` (`name`, `migrations`, `entities`, `access`) | `database` | derived from `@stackra/database` and the models (README L632-636, `database.ts`) | dropped; the entities become model files (by hand) |
| `gate` | `gate` | none | a guard or the first statement of `handle`; by hand |
| `idempotency` (`keyspace`, `hours`) | `idempotency` | `Idempotency` store driver (L124-127) | dropped |
| `audit.recorders` | `audit` | none in the README | dropped |
| `erasure` | `erasure` | a `Listener` (L539) | by hand; report |
| `resources.topics`, `generated.topics` | same | integration events, wire name `<module>.<name>.v<n>` (L239-241) | `events/<name>.event.ts`; by hand |
| `generated.subscriptions` | same | `Listener({ queue })` (L539) | `listeners/<name>.listener.ts`; by hand |
| `generated.crons` | same | an action's `job: { cron }` (L136-139, L589) | by hand: the cron points at an `api()` endpoint, not an action |
| `handWritten.endpoints` | same (`file` relative to `service.declaration.ts`, i.e. the root) | an own `Controller` for raw ones (L695, L703) | by hand |
| `endpoints` | **removed** (G19 once the old format is gone) | the action and query files | n/a |
| (new) `order` | `order?: readonly string[]` | none; Stackra sorts by path (L80) | dropped |

The kit types (`services/lib/kit/declaration.ts`) change as follows: `defineAction` / `defineQuery` take the v2 interfaces
(`ActionFile`, `QueryFile`, same members as section 2.2, `const`-generic identity functions like `defineService`); the old
`ActionDeclaration` / `QueryDeclaration` / `EndpointBase` become `Legacy*` until the old format is removed (section 4); `ExportRef`,
`TypeImport`, `PrepareDeclaration`, `PermissionDeclaration`, `MiddlewareToken` stay; `ServiceDeclaration.endpoints` becomes
`endpoints?: readonly Legacy[]` and then disappears; `order?: readonly string[]` is added.

## 3. Examples (real, produced by the prototype printer from the real declarations, then `oxfmt`)

The refs are relative to the declaring file, so in `actions/` they read `../custom-attributes`. Keys come from the proposal rule in
Appendix A; the reviewer corrects them.

### 3.1 `services/academy/structure/actions/create-custom-attribute.action.ts`

```ts
import { defineAction } from "../../../lib/kit/declaration";

export const createCustomAttribute = defineAction({
  key: "custom_attribute.create",
  doc: "`POST /structure/custom-attributes` — add a field.",
  endpoint: { method: "POST", path: "/structure/custom-attributes" },
  permission: { key: "structure.edit", scope: null },
  idempotency: { op: "createCustomAttribute" },
  audit: { action: "custom_attribute.created" },
  prepare: { file: "../custom-attributes", export: "prepareCreateCustomAttribute" },
  input: "Idem & CustomAttributeDraftWire",
  output: "CustomAttributeWire",
  typeImports: [
    { from: "../custom-attributes", names: ["CustomAttributeDraftWire", "CustomAttributeWire"] },
  ],
  handler: { file: "../custom-attributes", export: "createCustomAttributeHandler" },
});
```

The handler file `custom-attributes.ts` is unchanged (it still exports `createCustomAttributeHandler`, `prepareCreateCustomAttribute`,
`CustomAttributeWire`, ...).

### 3.2 `services/academy/structure/queries/list-custom-attributes.query.ts`

```ts
import { defineQuery } from "../../../lib/kit/declaration";

export const listCustomAttributes = defineQuery({
  key: "custom_attributes.list",
  doc: "`GET /structure/custom-attributes` — the academy's fields (bounded by MAX_CUSTOM_ATTRIBUTES).",
  endpoint: { method: "GET", path: "/structure/custom-attributes" },
  permission: "member",
  input: `{
    entityType?: Query<string>;
    includeArchived?: Query<boolean>;
  }`,
  output: "{ items: CustomAttributeWire[]; canManage: boolean }",
  typeImports: [{ from: "../custom-attributes", names: ["CustomAttributeWire"] }],
  handler: { file: "../custom-attributes", export: "listCustomAttributesHandler" },
});
```

### 3.3 `services/academy/structure/queries/admin-structure.query.ts`

```ts
import { defineQuery } from "../../../lib/kit/declaration";

export const adminStructure = defineQuery({
  key: "admin_structure.get",
  doc: "List the tenant's structure tree (organizations → branches → teams).",
  endpoint: { method: "GET", path: "/admin/structure" },
  permission: { key: "structure.view", scope: null },
  input: null,
  output: "{ organizations: OrganizationWire[]; regions: RegionWire[] }",
  typeImports: [{ from: "../wire", names: ["OrganizationWire", "RegionWire"] }],
  handler: { file: "../tree", export: "adminStructureHandler" },
});
```

### 3.4 `services/academy/structure/service.declaration.ts` (the service-level file; the header comment of today's file is kept by the codemod)

```ts
import { defineService } from "../../lib/kit/declaration";

export const declaration = defineService({
  name: "structure",
  summary: `structure — organizations, branches, teams hierarchy. Publishes structure-changed
events for denormalised copies.

A team IS a scope node (tenancy owns the tree). Structure keeps the profile and the
organization/branch/region registry; seasons, windows and age rules are tenancy's (row 2.40).`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "readOnlyGuard",
    "impersonationGuard(supportRecorder)",
  ],
  database: {
    name: "structure",
    migrations: "./migrations",
    entities: ["OrganizationRow", "BranchRow", "RegionRow", "TeamProfileRow", "CustomAttributeRow"],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit", "recordSystemAudit"] },
  erasure: {
    mode: "standard",
    summary: `structure's part of tenant erasure (docs/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — the academy's structure and custom attributes are operational
data. \`requested\` / \`cancelled\` change nothing. Idempotent: a redelivery deletes zero rows.`,
  },
  resources: {
    topics: [{ name: "structure-changed", export: "structureChanged", file: "./events" }],
  },
  order: [
    "adminStructure",
    "listCustomAttributes",
    "createCustomAttribute",
    "updateCustomAttribute",
    "archiveCustomAttribute",
  ],
  handWritten: {
    endpoints: [
      { export: "demoCoverage", file: "./demo-data" },
      { export: "seedDemoStructure", file: "./demo-data" },
      { export: "purgeAll", file: "./demo-purge" },
      { export: "purgeReviewTenant", file: "./demo-purge" },
      { export: "purgeSample", file: "./demo-purge" },
    ],
  },
});
```

### 3.5 A full listing of hand-written endpoints, with a gate, a global database and a cron (`platform/person-registry`)

`handWritten.endpoints` lists every other `api(` export of the folder (the generator checks the list is complete, G7, and that each
export exists in its file, G9). Nothing else changes from today; a new hand-written endpoint that is not listed fails `--check`.
The cron's `endpoint` and the gate point at hand-written code, and refs are relative to this file (the root).

```ts
import { defineService } from "../../lib/kit/declaration";

export const declaration = defineService({
  name: "person-registry",
  summary: `person-registry — ... (text unchanged)`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "readOnlyGuard",
    "impersonationGuard(supportRecorder)",
  ],
  database: { name: "person_registry", migrations: "./migrations", entities: [], access: "global" },
  gate: { file: "./registry", export: "gate" },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit", "recordSystemAudit"] },
  erasure: { mode: "hand" },
  generated: {
    crons: [
      {
        name: "person-registry-link-expiry",
        export: "_expiry",
        title: "Expire Academorix ID link requests unanswered for 14 days",
        schedule: "15 3 * * *",
        endpoint: { file: "./registry", export: "runLinkExpiry" },
      },
    ],
  },
  order: ["registerPerson", "sentLinks", "decideLinkRequest", "endLinkRequest"],
  handWritten: {
    endpoints: [
      { export: "lookupPerson", file: "./registry" },
      { export: "requestLink", file: "./registry" },
      { export: "receivedLinks", file: "./registry" },
      { export: "runLinkExpiry", file: "./registry" },
      { export: "linksOverview", file: "./views" },
      { export: "sharedRecord", file: "./views" },
      { export: "myAcademorixIds", file: "./views" },
      { export: "purgeAll", file: "./demo-purge" },
      { export: "purgeReviewTenant", file: "./demo-purge" },
    ],
  },
});
```

Two more real action files show the optional fields: `platform/ocr/actions/edit-field.action.ts` (`audit: null`, `prepare`, `finish`) and
`platform/person-registry/actions/register-person.action.ts` (`scope: "anyGranted"`, `prepare.phase: "beforePermission"`); both are in
`scratch/format/proto-out-folders/`.

## 4. Migration

### 4.1 One internal model, two readers, one hash

The generator keeps exactly one internal model: **the object `parseDeclaration` returns today** (`name`, `summary`, `middlewares`,
`database`, `gate`, `idempotency`, `audit`, `erasure`, `resources`, `generated`, `endpoints[]`, `handWritten`; an endpoint is `{ kind,
name, doc, http, permission, [idempotency, audit], [prepare], [finish], request, response, typeImports, handler }`). `validateDeclaration`,
`validateFolder`, `emitAll` and `declarationHash` are not changed; they only receive the model from a new reader:

```
readService(root, id)                    (new: tools/scripts/lib/gen-service/read-service.mjs)
  1. parseDeclaration(service.declaration.ts)           -> value (without endpoints), locs
  2. discover *.action.ts / *.query.ts (1.2), parse each -> endpoint model (below)
  3. order them by value.order (1.3), drop `order`
  4. value.endpoints = [...]
  -> { value, locs, extras: { keys, files, order } }   value feeds validate*, emitAll, declarationHash
```

Mapping an action file to the model (`E` = the file's `define*` literal, `dir` = the directory of the file inside the service):

```
kind        = "action" | "query"           (from define*; checked against the suffix)
name        = the export identifier
doc         = E.doc
http        = { method: E.endpoint.method, path: E.endpoint.path, expose: true, auth: true }
permission  = E.permission                  (scope.from.file re-rooted)
idempotency = E.idempotency, audit = E.audit        (actions only; keys present only for actions)
prepare, finish = E.prepare, E.finish (re-rooted)   (keys present only when written)
request     = E.input,  response = E.output
typeImports = E.typeImports (from re-rooted),  handler = E.handler (re-rooted)
```

**Exactly what feeds the hash.** `declarationHash(v) = sha256(canonicalJson(v) + GENERATOR_VERSION)[0..16]`, with `GENERATOR_VERSION =
"gen-service/1"` (`registry.mjs`); `canonicalJson` sorts object keys and keeps array order, and prints a missing value as `null`. So the
hash covers every field of the model above, the order of `endpoints`, of `typeImports`, of `names` inside a `typeImports` entry, of
`middlewares`, `entities`, `handWritten.endpoints`. It is **not** affected by: key order, quote style, template vs plain string, comments,
file names, formatting. To keep it equal the reader must:

1. build keys only when written: an absent `prepare` stays absent (a key holding `undefined` prints as `null`: the prototype hit this
   bug on its first run and it showed up as a changed hash for all seven services, so the rule is tested explicitly);
2. always set `doc` (`null` when the file says so);
3. inject `expose: true, auth: true`;
4. re-root every ref to `"./<path>"` (never `"x"`, `"./a/../b"`, or with an extension);
5. use `order` for the endpoint array and keep the `typeImports` and `names` arrays as written;
6. keep `key`, `order` and (later) `meta` **out** of the hashed model. They are in `extras`. Consequence: renaming a `key` does not make
   any generated file stale, which is right while no generated file contains it. When a generated file starts to contain a key, or `meta`
   (platform-foundations' `assertApp` / `validateInput` / `live` calls change the wrapper), the emitter change bumps `GENERATOR_VERSION`
   (`gen-service/2`), which restamps every header: its own commit.

No old-JSON normaliser is needed: the new reader produces the old model object directly, so the old canonical JSON is simply what
`canonicalJson(model)` gives. If a later field must be hashed, add it to the model in that commit.

### 4.2 The codemod: `tools/scripts/codemods/declaration-to-actions.mjs`

```
node tools/scripts/codemods/declaration-to-actions.mjs <service>... | --all   [--layout folders|root|modules] [--dry] [--root <dir>]
```

Per service (idempotent: a service with no `endpoints` property is skipped):

1. `parseDeclaration` the old file into model `M`; refuse if a comment sits inside an `endpoints` element (none in the seven; the
   codemod stops, a person moves the comment).
2. For each endpoint print `<layout>/<kebab(name)>.<kind>.ts` with the shared printer (`lib/gen-service/write-format.mjs`, exported
   `printEndpointFile`, `printServiceFile`): kit import with the right number of `../`, `key` from the proposal rule (Appendix A),
   refs re-expressed relative to the new file, fields in the order of 2.2.
3. Edit `service.declaration.ts` surgically with the TypeScript AST: delete the `endpoints` property (text range) and insert
   `order: [...]` (today's names, in today's order) before `handWritten`; leave every comment and the header block untouched.
4. Run the repository's `oxfmt` over every new and changed file (the same function the generator uses).
5. **Prove before writing**: feed the printed texts through `readService` on a virtual filesystem and require
   `canonicalJson(model') === canonicalJson(M)`, `declarationHash(model') === declarationHash(M)` and `emitAll(model') === emitAll(M)`
   for every file; any difference aborts the run for that service and writes nothing.
6. Write the files; print a table `name -> key` for review and the list of names that failed the kebab/camel round trip (none today).

`--all` also converts the generator's own fixtures (`tools/scripts/lib/gen-service/fixtures/good/services/**/service.declaration.ts`,
which use the `defineQuery({...})` wrapper form inside `endpoints`; the reader's wrapper support is the same literal evaluator): their
**expected output files stay byte-identical**, which is the unit-level proof; the about 76 tests of `gen-service.test.mjs` that build a
declaration inline switch to a helper that prints the v2 files from a model with the same printer.

### 4.3 Commits and proof

| Commit | Content | Reversible by |
|---|---|---|
| **M1** `feat(tools): gen-service reads one file per action and query` | `read-service.mjs`, G13 to G19, `write-format.mjs`, the codemod, kit types (v2 beside `Legacy*`), tests (v2 fixture whose generated files equal the legacy fixture's, `--all --check` still on the old format). **No service touched.** | `git revert` (nothing depends on it) |
| **M2** `refactor(services): declarations split into one file per action and query` | the codemod run with `--all` (the seven services, plus any converted in the old format since), fixtures and tests switched, **old-format reader and `Legacy*` types deleted**, `README`/`AGENTS.md`/ADR 0050 amendment words updated | `git revert` restores the old declarations **and** the old reader in one step |
| M3 (later) `meta` | `meta` in the action files, wrapper calls, `GENERATOR_VERSION` bump | its own revert |

M2 is taken **after wave 2a is committed** (owner's plan, hand-over line 46), so no service converted in the old format is missed; a service
converted between M1 and M2 is picked up by `--all`. After M2 the converting workers write v2 directly (printer in `write-format.mjs`;
a `gen-service <svc> --init` is not proposed).

**Proof that nothing changes (all runnable on the box except the Encore line, which goes to the check lane):**

| Check | Expected |
|---|---|
| codemod step 5 (in-process, per service) | model, hash, emitted text equal |
| `node tools/scripts/gen-service.mjs --all --check` before and after M2 | clean both times; the printed `declaration sha256` of every service **equal** to the pre-M2 value (the seven above) |
| `git diff --stat` of generated files between M1 and M2 | none (`encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`, `audit-publish.ts`, `support-recorder.ts`, `erasure.ts`, `api.ts`, `topics.ts`, `subscriptions.ts`, `cron.ts`) |
| `gen-service <svc> --surface` before and after | equal sha256 (the new files hold no Encore resource) |
| `node --test tools/scripts/gen-service.test.mjs` | all pass (about 76 tests + the new ones) |
| `encore gen client` before and after (check lane, as in the pilot proof) | byte-identical; the new files declare no type and no `api()` |
| `docs/api/events.json`, inventory, actions catalogue regenerated | no difference without `source` (source of the five rows stays `api.ts`) |
| second run of the codemod | changes nothing |

### 4.4 The old single-file format afterwards

Keep the old reader only between M1 and M2 (it is needed to read the pre-M2 declarations and to prove equality). **Remove it in M2, in
the same commit that converts the services**: two formats double the validation surface (every G rule, about 76 tests, the fixtures) and tempt
a worker to hand-write the old shape; the commit is one reversible unit, so removal costs nothing. After M2 a `service.declaration.ts` with
`endpoints` is refused as G19 `endpoints_inline` with the fix "run declaration-to-actions". During M1..M2 a folder with both an `endpoints`
property and any define-file is G18 `format_mixed`.

## 5. Impact on the other lanes

### 5.1 platform-foundations (catalogue reader, `to-declaration` codemod, `meta`)

Nothing in their worktree reads `service.declaration.ts` yet (grep of `tools/` and `services/lib` finds only the generator itself and its
fixtures); their hand-over line 142 plans "the catalogue reads `service.declaration.ts`". Changes for them:

1. **Reader**: do not parse `endpoints` out of `service.declaration.ts`. Import `readService(root, id)` from
   `tools/scripts/lib/gen-service/read-service.mjs` (M1); it returns today's model, so a reader written against `value.endpoints[]` works
   before and after M2 unchanged. `ExportRef` and the kit types stay exported from `services/lib/kit/declaration.ts` (their
   `action-meta.ts` imports `ExportRef`).
2. **`to-declaration` codemod** (hand-written service -> declaration): produce the v2 files with `printEndpointFile` / `printServiceFile`
   from `write-format.mjs` (one printer for both codemods and for the tests), not their own templates; it must choose `order`, `key`, and
   write refs relative to the new file. `declaration-to-actions` is the model for the proof (step 5).
3. **`meta`**: it goes into the action file as `meta: { ... }` (their `ActionMeta`, whose `risk`, `actors`, `tool` already use Stackra's
   names); it is not part of the hashed model until the wrapper uses it (M3). The catalogue reads `meta` from `extras`.
4. File-kind measures (their `measures` counts kinds "by basename anywhere"): `.action.ts` / `.query.ts` now also count declaration
   files, not only endpoint files; tell the measure to look for `defineAction(` vs `api(` if it must separate them.
5. The committed catalogue's `source` for generated rows is `api.ts`, unchanged by M2.

### 5.2 member-standard (moves files under `src/modules/<name>`)

Recommendation that keeps both compatible: **declaration files in `actions/` and `queries/` at the service root now** (
1.4), and member-standard moves those two folders whole to `src/modules/<module>/actions` and `queries`; `service.declaration.ts` and
the generated files stay at the root (their rule, as in `propose-map.mjs` line 19 and the hand-over). What they must change:

1. `move-engine.mjs` `DECLARATION_PATHS` is applied only when the file `includes("defineService(")` (line 101). Extend the condition to
   `defineAction(` and `defineQuery(`. The resolution already works because refs are relative to the declaring file
   (`resolveSpecifier(fromFile, spec)`), and a moved action file has its own refs rewritten like any moved file's specifiers.
2. `propose-map.mjs`: a `*.action.ts` / `*.query.ts` holding `defineAction(` / `defineQuery(` is a declaration file: movable, **not**
   generated, destination `src/modules/<m>/actions/<same name>` or `queries/`; a `*.action.ts` holding `api(` and no `define*(` is a
   hand-written endpoint (MS L73): it keeps being listed in `handWritten`, and its listing `file:` string is rewritten by the same
   engine rule. Both can carry the same suffix; the reader tells them apart by content (1.1).
3. Client rule: these files declare **no type** (the types in `input`/`output` are strings, `typeImports` are strings), so they are safe to
   move; the files that declare a type used in an endpoint signature (`wire.ts`, `wire.api.ts`, `custom-attributes.ts` for
   `CustomAttributeWire`, ...) stay at the root, found by `move-wave.mjs`'s client comparison as today. The strings in `input` are
   type names; nothing there is a path.
4. `move-wave.mjs` regenerates and runs `--check` after each move: a moved handler or wire file changes a `file`/`from` string, so the
   declaration hash changes and the generated files are rewritten (headers and imports) exactly as for a handler move today; unchanged
   behaviour for them, but the hash equality of section 4 holds only across M2, not across a later move.
5. `units:maps` must be re-run for the converted services after M2 (their hand-over item (c)); the map lists the new files.
6. The generated `api.ts`, `db.ts`, `orm.ts`, `cache.ts`, ... stay at the root: MS L81 says they are "gone, replaced by the service kit
   (`src/config/<service>.config.ts`)", which does not hold under option B (Encore needs these as literal top-level files); this is
   already their rule for generated services, repeated here.

## 6. Open questions and risks

Open questions (each has a recommendation; the first four change files that are hard to rename later):

1. **`endpoint: { method, path }`** is inferred. The README names no option for the HTTP method and path (they are derived from key and
   area, L129-131, L692; an override exists, L137). Needs Stackra ADR 0305 / 0472 (not on the box). Recommendation: keep `endpoint` as
   written; if Stackra's option has another name the rename is one line in the printer and reader (the model is untouched).
2. **Keys are identities.** `key` is locked in Stackra's manifest (`@Renamed`) and the proposal rule gives poor keys for some names
   (`custom_attributes.list`, `draft.get`, `my_cases.get`, `onboarding_later.finish`). They are in Appendix A; recommendation: the
   migration reviewer (a second agent) corrects them in M2, before they exist anywhere else, and the reader enforces shape and uniqueness only.
3. **Refs relative to the declaring file** (recommended, 1.5) versus relative to the service root (today's rule). Only the first works with
   member-standard's engine without a special case.
4. **`meta`**: one nested `meta: ActionMeta` (recommended: their type exists, the Stackra-named members `risk`/`actors`/`tool` are inside)
   versus flat top-level `actors`, `tool`, `effects` beside the Academorix-only `app`, `live`, `invalidates`, `resource`, `sensitive`
   (mixes the two vocabularies). Decide before M3.
5. **File name of the service-level file.** Recommendation: keep `service.declaration.ts` (the README names no kind for it; `.service.ts` is
   taken; both other lanes' tools key on the name). 
6. **`order`**: acceptable as the one explicit list (recommended). Alternative: no `order`, sort by path, accept a one-time reordering of
   `api.ts` (the hash changes, generated files change, `--check` is no longer "nothing changed"; not recommended).
7. **`doc` as a property** (kept: exact text is needed) versus JSDoc above the export (would need a comment-stripping reader that
   reproduces the text character for character).
8. **Stackra values the README does not give**: the `Idempotency.*` members besides `Never` and `Optional` (L124-125, L282), what a
   `permission` value is (key string or Permissions member), how a call without a permission is written (our `"member"`), whether Stackra
   has an `audit` option, how `prepare`/`finish` map (`preconditions`, L280, is for actions only). The later codemod's assumptions in
   2.2 are therefore reported, not applied silently.
9. **Timing of M2** relative to wave 2a and to member-standard's maps (they said: keep moving converted services with the old file until
   the commit exists, then re-map).

Risks:

- **R1 undefined keys** (found by the prototype): a model key holding `undefined` hashes as `null` and changes the hash. Tested explicitly
  in M1 (a unit test per optional field).
- **R2 locations in findings**: `locs` is one `Map<path, line>` for one file today; with many files each entry must carry its file
  (`{ file, line }`) and `refusal(...)` must use it, else a refusal points at the wrong file. About 40 `no(...)` call sites share the helper
  `at(path)`, so the change is local, but it is a change to the validator.
- **R3 type text to Schema class** (the later move to Stackra): `input` / `output` are TypeScript type text with Encore constructs
  (`Header<...>`, `Query<...>`, `Idem &`); a mechanical codemod can only produce a skeleton for plain object types. This is the one
  non-mechanical part of "`extends Action` later"; said here so it is not a surprise. Unchanged by this spec (the texts are kept verbatim).
- **R4 Encore parser on the new files** is not tested: each file imports `../../../lib/kit/declaration` (as `service.declaration.ts` does
  today) and holds a call to an identity function; Encore reads resources from literal declarations only (study section 3.1) and finds none.
  The check lane's `encore gen client` run is the proof; if Encore objects to a folder name, `--layout root` is the fallback (same model).
- **R5 formatting**: the repository's pre-commit runs `oxfmt`; every file the codemod writes is formatted by it (step 4), otherwise the
  first commit hook rewrites it and the proof is void.
- **R6 comments**: the header blocks of the seven declarations carry the rationale of each service (why an endpoint is hand-written);
  the codemod's surgical edit keeps them. A comment inside an `endpoints` element would be lost, so the codemod refuses (none today).
- **R7 two meanings of `*.action.ts`** after member-standard moves hand-written `api()` files (5.2, item 2): handled by content, but a file
  with `define*(` and `api(` together is G14; the move engine must not merge files.
- **R8 Stackra runtime differences** (auth mode, paths without `/app`, endpoint names derived from keys) are untouched here and would make
  the later move a wire change; this spec only guarantees the *declaration* is convertible, not that the runtime swap is invisible.

## Appendix A. Proposed keys (the codemod's rule; for review)

Rule: split `name` into camelCase words; if the first word is a known verb (`create update archive list get save publish discard assign
revoke record appeal edit register decide end complete skip finish issue resolve submit confirm retry`) and more words follow, key =
`<snake(rest)>.<verb>`; otherwise key = `<snake(all words)>.get` for a query and `.run` for an action. No pluralisation or
singularisation. The module (service name in snake_case) and `@1` are added by Stackra, not written.

| Service | Endpoint (kind) | Proposed key |
|---|---|---|
| structure | adminStructure (q) | `admin_structure.get` |
| | listCustomAttributes (q) | `custom_attributes.list` |
| | createCustomAttribute / updateCustomAttribute / archiveCustomAttribute (a) | `custom_attribute.create` / `.update` / `.archive` |
| wallet | listPasses (q), revokePass (a) | `passes.list`, `pass.revoke` |
| forms | listForms (q), getDraft (q), getPublishedForm (q) | `forms.list`, `draft.get`, `published_form.get` |
| | saveDraft, publishForm, discardDraft, assignForm (a) | `draft.save`, `form.publish`, `draft.discard`, `form.assign` |
| onboarding | onboardingRun, onboardingAnalytics, onboardingSample (q) | `onboarding_run.get`, `onboarding_analytics.get`, `onboarding_sample.get` |
| | saveOnboardingDraft, completeOnboardingStep, skipOnboardingStep, finishOnboardingLater, saveOnboardingPosition (a) | `onboarding_draft.save`, `onboarding_step.complete`, `onboarding_step.skip`, `onboarding_later.finish`, `onboarding_position.save` |
| verification | myCases, getCase (q) | `my_cases.get`, `case.get` |
| | recordConsent, appealCase (a) | `consent.record`, `case.appeal` |
| ocr | getJob (q), editField (a), discardJob (a) | `job.get`, `field.edit`, `job.discard` |
| person-registry | registerPerson (a), sentLinks (q), decideLinkRequest (a), endLinkRequest (a) | `person.register`, `sent_links.get`, `link_request.decide`, `link_request.end` |

All 33 keys are unique inside their service (checked). Suggested corrections before M2 (not applied): `custom_attributes.list` ->
`custom_attribute.list`, `forms.list` -> `form.list`, `passes.list` -> `pass.list`, `my_cases.get` -> `case.list_mine`,
`onboarding_later.finish` -> `onboarding_run.finish_later`.

## Appendix B. The prototype (scratch only)

`scratch/format/proto/format.mjs` (printer, reader, ref re-rooting), `scratch/format/proto/run.mjs` (the equality run:
`node run.mjs <outDir> folders|root|modules`), outputs in `scratch/format/proto-out-folders/`, `proto-out-root/`, `proto-out-modules/`
(each service as the three kinds of file), `scratch/format/dump.mjs` (hashes and the order comparison). Run with
`mise x node@24.22.3 -- node ...` from the worktree (the box's default node shim is unset).
