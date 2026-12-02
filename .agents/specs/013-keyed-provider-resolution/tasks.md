# Implementation Plan

## Overview

This plan adds one Binding Kind — the keyed binding — to the existing member `@stackra/container`
at `packages/os/container`, as three new subject folders (`keyed/`, `keyed-runtime/`,
`keyed-validation/`), an extension of that member's error collection and one new repository check.
The order is bottom-up and mirrors the design's own dependency direction: the structural types and
the reserved configuration Token first (task 1), then the seventeen error classes every rejection
names (task 2), then the Keyed Definition Surface that assembles and refuses a Key Table (task 3),
then the two consumers of that surface in parallel — the resolution path (task 5) and the pure
validator over a Composition View (task 6) — then the Public Entry Point and the vocabulary gate
(task 8), and last the pass that clears `pnpm verify` (task 9). Task 3.3 is the first task
producing something runnable: after it `defineKeyed(token, { keys })` returns a frozen, wholly
structural definition that round-trips through JSON. The graph has 12 waves; the last holds task 9
alone, because clearing `pnpm verify` may touch any file the eleven before it wrote.

**Source documents:** `requirements.md`, `design.md` (both in this spec directory)

**Total leaf tasks:** 37 · **Optional leaf tasks:** 13 · **Waves:** 12

## Tasks

- [ ] 1. Publish the keyed Binding Kind and declare the structure it adds
  - [ ] 1.1 Add `"keyed"` to the `BindingKind` union in `src/definition/binding-kind.type.ts`, so the Published Binding-Kind Set reads `"value" | "class" | "factory" | "alias" | "keyed"` — one union member, no other change to that file, and the fourth verb-backed kind is the fifth union member (design Open Question 1) _Requirements: 1.2_
  - [ ] 1.2 Create the `src/keyed/` subject folder with the configuration closure and the one reserved Token: `json-value.type.ts` (`JsonValue`), `driver-config.type.ts` (`DriverConfig`, `NoDriverConfig`), `driver-config.token.ts` (`DRIVER_CONFIG`, identity `"DriverConfig"`), `driver-config-declaration.type.ts` and `driver-config.ts` (`driverConfig<TConfig>()`, frozen and empty at run time) — one export per file, kebab filenames with the Kind Suffix, no `presentation/` and no layer directory _Requirements: 3.2, 9.5_
  - [ ] 1.3 Write the keyed structural interfaces in `src/keyed/`: `key-entry-structure.interface.ts` (`driver` as a Token Identity string, `config`), `key-table-structure.interface.ts` (`KeyTableStructure`, `KeyedRole`, `defaultKey` nullable), `keyed-structure.interface.ts` (`KeyedStructure` — `DefinitionStructure` plus the single added `keyed` field) and `keyed-provider-definition.interface.ts` / `key-contribution.interface.ts`, whose `implementation` is the Empty Implementation `Record<string, never>` _Requirements: 1.3, 3.1_
  - [ ] 1.4 Write the type-level carriers in `src/keyed/`: `driver.type.ts` (`Driver<T, TConfig>`, `AnyDriver`), `driver-options.interface.ts`, `keyed-options.interface.ts` (`KeyedOptions`, `KeyEntryOptions`, `KeyTableOptions`), `config-of.type.ts` (`ConfigOf<D>`) and `key-of.type.ts` (`KeyOf<D>`) — the types that make a mistyped `config` and an unknown Key literal compile errors _Requirements: 3.7, 4.6_

- [ ] 2. Extend the member's error collection with the keyed defect catalogue
  - [ ] 2.1 Write the definition-gate errors in `src/errors/`: the abstract `keyed-definition.error.ts` extending spec 002's `DefinitionError`, then `empty-key.error.ts`, `empty-key-table.error.ts`, `invalid-driver.error.ts`, `nested-keyed-driver.error.ts` and `unserializable-driver-config.error.ts`, each carrying the identifiers its criterion requires — the Keyed Token's Token Identity, the offending Key, and for the last the dotted field path _Requirements: 1.8, 1.9, 1.10, 1.11, 3.6_
  - [ ] 2.2 Write the composition-gate and resolution-gate errors in `src/errors/` — abstract `keyed-composition.error.ts` and `keyed-resolution.error.ts` (each declaring `keyedToken` and `keyList`), then `driver-not-declared`, `default-key-not-in-table`, `duplicate-key-contribution`, `unrelated-key-contribution`, `cyclic-key-contribution`, `keyed-token-not-visible`, `unknown-key`, `no-default-key`, `driver-config-outside-key` and `disposed-resolver-keyed-request` — every message calling a Key Entry's implementation a driver; extend `src/errors/index.ts` with an explicit named re-export of each _Requirements: 4.1, 4.2, 4.4, 4.5, 5.5, 5.6, 5.7, 6.4, 7.2_
  - [ ] 2.3* Write `src/errors/__tests__/keyed-errors.test.ts`: every keyed class extends its gate's abstract base and `DefinitionError`, every `code` is unique and carries the `STACKRA_CONTAINER_` prefix, every message names the identifiers its criterion requires, no construction site sorts a Key List, and two productions of one error from one definition render equal Key List sequences in ascending order _Requirements: 4.7, 4.8, 10.4_

- [ ] 3. Build the Keyed Definition Surface
  - [ ] 3.1 Write `src/keyed/canonicalise.ts` (rebuild each object with its own property names in ascending order, recursively, leaving array order alone) and `src/keyed/key-list.ts` (`keyList(table)` returning `Object.keys(entries)`, which is already the Key List because storage is in Canonical Key Order) — the one place an order is established, so no diagnostic site sorts _Requirements: 4.7, 4.8, 10.4_
  - [ ] 3.2 Write `src/keyed/assert-key-table.ts`: the creation-time validation in the design's fixed order — table emptiness, then Keys ascending, and within one Key empty-string, driver shape, nested-keyed, then `assertJsonValue`, a recursive walk with a visited set that reports the dotted path (`keyed.entries.hot.config.client.connect`) and turns a configuration cycle into a named rejection rather than a stack overflow _Requirements: 1.8, 1.9, 1.10, 1.11, 3.6_
  - [ ] 3.3 Write `src/keyed/define-keyed.ts`: resolve the Keyed Token's identity, validate through `assertKeyTable`, canonicalise each `config` (an absent one recorded as `{}`), record each Key Entry as `{ driver: entry.driver.structure.token, config }` reading neither `entry.driver.implementation` nor retaining the driver object, assemble the Structural Half with `inject: []`, `Scope.DEFAULT`, `durable: false`, `aliasOf: null` and `keyed: { role: "table", defaultKey, entries }`, then deep-freeze with `implementation` frozen and empty — one form covering both a Key Table whose entries carry configuration and one whose entries carry none _Requirements: 1.1, 1.3, 1.5, 1.6, 1.7, 3.1, 3.4, 3.5, 5.4_
  - [ ] 3.4 Write `src/keyed/define-driver.ts`: a typed wrapper that prepends `DRIVER_CONFIG` to the Injection List and delegates to spec 002's `defineFactory`, so `structure.inject[0]` is `{ token: "DriverConfig", optional: false }` and the configuration dependency is declared rather than ambient, returning `Driver<T, TConfig>` branded with the declared configuration type _Requirements: 3.2, 3.7_
  - [ ] 3.5 Write `src/keyed/contribute-keys.ts` (taking the target Keyed Provider Definition rather than a Token Identity string, validating through the same `assertKeyTable`, and recording `keyed.role: "contribution"` with `defaultKey: null`), `src/keyed/drivers-of.ts` (the distinct driver Token Identities in ascending order — the published operation that names the set), and `src/keyed/index.ts` as an explicit barrel naming each export and its module, with no declaration and no wildcard _Requirements: 5.1, 7.1_
  - [ ] 3.6* Write `src/keyed/__tests__/define-keyed.test.ts`, `define-driver.test.ts`, `contribute-keys.test.ts` and `key-table-rejections.test.ts` — one well-formed call per function, one Key Entry per Binding Kind in the published set other than keyed accepted (Property 2), one `defineKeyed` call where every Key records a config and one where none does, both accepted by the one verb, and one case per catalogued rejection asserting the error class, its code and its named identifiers including the dotted path and the cycle case (Property 4) _Requirements: 1.1, 1.6, 1.8, 1.9, 1.10, 1.11, 3.5, 3.6, 10.2_
  - [ ] 3.7* Write `src/keyed/__tests__/key-table-round-trip.test.ts` and `keyed-inertness.test.ts`: a `fast-check` generator of Key Tables of 1–20 Keys over a recursive `JsonValue` grammar to depth 5 asserting deep-equal round-tripping, byte-identical `JSON.stringify` across two runs and no function, class or symbol at any depth (Property 1); and drivers whose Implementation Half fields are recording `Proxy` objects asserting that no read occurred during creation and that every write against the returned definition leaves the creation values in place (Property 3) _Requirements: 1.3, 1.4, 1.5, 1.7, 3.1, 5.4_
  - [ ] 3.8* Write `src/keyed/__tests__/keyed.test-d.ts` in vitest typecheck mode: a `config` not assignable to the driver's declared configuration type errors at that Key Entry under `@ts-expect-error` (Property 10), `KeyOf<typeof definition>` is the recorded Key union, and a Key literal outside that union errors at the call site (Property 14) _Requirements: 3.7, 4.6, 10.3_

- [ ] 4. Checkpoint: ensure all tests pass

- [ ] 5. Build the Keyed Runtime
  - [ ] 5.1 Write `src/keyed-runtime/keyed-instance-key.ts` (`keyedInstanceKey(keyedTokenIdentity, key)` → `"CacheStore#cold"`) and `src/keyed-runtime/keyed-instance-cache.ts` (the per-resolver map from Keyed Instance Key to instance) — the composite identity, not the driver's Token, is what keeps two Keys naming one driver apart _Requirements: 2.4, 3.3_
  - [ ] 5.2 Write `src/keyed-runtime/driver-config-frame.ts`: push, read and pop a one-entry binding of `DRIVER_CONFIG`, visible only while the driver's own Injection List is resolved and never to a dependency of that driver, so the frame is not ambient state leaking down a construction graph _Requirements: 3.2, 3.4_
  - [ ] 5.3 Write `src/keyed-runtime/resolve-keyed.ts` with `resolveKeyed` and `resolveKeyedAsync`: the disposed-resolver test first, then Key selection with the Default Key fallback, then the cache site chosen by the driver's declared lifetime (root cache at default, none at transient, the Child Scope's cache at request), then the frame push, spec 003's ordinary construction, the frame pop in a `finally`, spec 006's interception pipeline matching on the driver's Structural Half, then the cache write and the disposal registration of the Underlying Instance as one adjacent pair _Requirements: 2.1, 2.2, 2.3, 2.5, 2.6, 2.7, 2.9, 4.4, 4.5, 6.1, 6.2, 6.3, 6.5, 8.1, 8.3, 8.4_
  - [ ] 5.4 Write `src/keyed-runtime/resolve-keyed-default.ts` — the path spec 003's `get` takes for a keyed registration, looking the Key Entry's driver up in the boundary of the module that contributed that Key Entry so a driver its declaring module never exported is still reachable through the Key, and raising `DriverConfigOutsideKeyError` when a driver naming the configuration Token is resolved with no frame standing; hand each driver's Structural Half to the Interception Surface in the same form as any other kind's; add `src/keyed-runtime/index.ts` as an explicit barrel _Requirements: 2.8, 8.2_
  - [ ] 5.5* Write `src/keyed-runtime/__tests__/resolve-keyed.test.ts`, `keyed-lifetimes.test.ts` and `keyed-laziness.test.ts`: the returned instance's recorded Key equals the requested Key or the Default Key (Property 5); the set of invoked driver factories equals exactly the set the requests named, and is empty for the empty request sequence (Property 6); and distinct Keys yield distinct instances while one Key yields shared, distinct or per-Child-Scope instances by lifetime (Property 7) _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.9, 3.3_
  - [ ] 5.6* Write `src/keyed-runtime/__tests__/keyed-disposal.test.ts` and `driver-privacy.test.ts`: each disposer runs once with the Underlying Instance rather than an Intercepted Instance, a Child Scope's Disposal leaves its parent's Keyed Instances undisposed, a request against a disposed resolver is refused with the Keyed Token, the Key and the resolver state named (Property 18), a Child Scope created after a release yields an instance distinct from the released one (Property 19), and a driver stays resolvable through its Key while remaining unexported (Property 8) _Requirements: 2.8, 6.1, 6.2, 6.3, 6.4, 6.5, 10.2_
  - [ ] 5.7* Write `src/keyed-runtime/__tests__/keyed-interception.test.ts` and `resolve-keyed.test-d.ts`: a matched interceptor's value is returned per Key and applied once per Key where two Keys select one driver, an unmatched request returns the same object reference the driver produced, the Structural Half every Match Predicate receives has the shape it receives for any other kind (Property 22), and in typecheck mode the `key` argument is required where no Default Key was recorded (Property 14) _Requirements: 4.5, 4.6, 8.1, 8.2, 8.3, 8.4, 10.3_

- [ ] 6. Build Keyed Validation over a Composition View
  - [ ] 6.1 Write `src/keyed-validation/composition-view.interface.ts` (`CompositionView`, `ModuleView` — names, import edges, export sets and Structural Halves and nothing else), `keyed-diagnostic.interface.ts` (`KeyedDiagnostic` with its stable code, Keyed Token, Key or `null`, module names and Key List) and `resolved-key-table.interface.ts` (`ResolvedKeyTable`, `ResolvedKeyEntry`, `OverrideRecord`) — a plain-data input so the container never imports a module type from `@stackra/application` _Requirements: 4.9_
  - [ ] 6.2 Write `src/keyed-validation/import-reachability.ts`: `reaches(a, b)` over the declared import edges, computed once per composition by depth-first search from each module and memoised into a per-module bitset, treating an import naming a module the view does not contain as reaching nothing _Requirements: 5.6_
  - [ ] 6.3 Write `src/keyed-validation/contribution-chain.ts`: collect every `(module, Key Entry)` contributor for each `(Keyed Token, Key)` plus the declaring module's own entry, raise the duplicate during collection rather than in the pairwise loop, reject a contribution whose Keyed Token no reached module declares with `role: "table"`, then run the pairwise comparability loop rejecting an unrelated pair and a mutually-reachable pair, and order the survivors into the chain whose first element is the Unique Maximum _Requirements: 5.5, 5.6, 5.7_
  - [ ] 6.4 Write `src/keyed-validation/resolve-key-tables.ts`: for every module and every Keyed Token it declares or reaches, bind each Key to the Key Entry of the first contributor in that Key's chain the module reaches, carry the Key List in Canonical Key Order, and emit one Override Record per overridden contributor naming the overridden driver's Token Identity, the overridden module and the overriding module — throwing nothing, because the pairwise loop already proved the order total _Requirements: 5.1, 5.2, 5.3_
  - [ ] 6.5 Write `src/keyed-validation/validate-keyed-composition.ts`: the one entry point, running contribution collection, per-module duplicates, target visibility, pairwise conflicts, the chains, then the driver-reference check under spec 003's visibility rules and the Default Key check, returning diagnostics sorted by Keyed Token, then Key with `null` first, then code — reading no Implementation Half, no resolver and no running program, so the defect set is computable with no Host and before any lifecycle hook could be invoked; add `src/keyed-validation/index.ts` as an explicit barrel _Requirements: 4.1, 4.2, 4.3, 4.8_
  - [ ] 6.6* Write `src/keyed-validation/__tests__/import-reachability.test.ts`, `contribution-chain.test.ts`, `contribution-conflicts.test.ts` and `override-records.test.ts`: random module DAGs of 3–12 nodes with random contributions for one Key, filtered to the conflict-free ones, asserting the winner is the unique maximum and each module's view is the first reached element (Property 15); the unfiltered generator plus generated duplicate and dangling contributions asserting rejection exactly when one of the three conditions holds, with the named identifiers (Property 16); and one Override Record per overridden contributor (Property 17) _Requirements: 5.1, 5.2, 5.3, 5.5, 5.6, 5.7, 10.2_
  - [ ] 6.7* Write `src/keyed-validation/__tests__/driver-reference.test.ts` and `determinability.test.ts`: a Key Entry naming a driver nothing visible declares and a Default Key absent from the table each produce a diagnostic naming the Key or Default Key, the driver's Token Identity, the Keyed Token and the ascending Key List, produced twice with equal Key List sequences (Property 11); and over random Composition Views with injected defects, the reported set is computed from module names, import edges, export sets and Structural Halves alone, with no Implementation Half read and no lifecycle hook or driver factory invoked (Properties 12 and 13) _Requirements: 4.1, 4.2, 4.3, 4.7, 4.8, 4.9, 10.4_

- [ ] 7. Checkpoint: ensure all tests pass

- [ ] 8. Publish the surface from the one entry point and police the vocabulary
  - [ ] 8.1 Extend `src/index.ts` with explicit named re-exports of `defineKeyed`, `defineDriver`, `contributeKeys`, `driversOf`, `driverConfig`, `DRIVER_CONFIG`, `resolveKeyed`, `resolveKeyedAsync`, `validateKeyedComposition`, `resolveKeyTables`, the keyed error classes and the published keyed types — from the same `"."` entry point as `defineFactory`, with no subpath added, a TSDoc block on every added export, every added name using "driver" for the set, and no operation that releases one Keyed Instance from an undisposed resolver or wraps the instance a Key selects _Requirements: 6.6, 7.4, 8.5, 9.1, 9.8_
  - [ ] 8.2 Write `packages/academorix/cli/src/core/check/driver-vocabulary.mjs`: walk workspace members for a source file calling `defineKeyed`, then check two scopes separately — `set`, applying `/\b(stores?|connectors?|reporters?|backends?|destinations?)\b/i` to the directory holding that member's drivers, and `port`, resolving each `defineKeyed(TOKEN, …)` call site back to that token's `defineToken<PortType>` declaration and applying the same pattern plus `/\bdrivers?\b/i` to the Port Type's name only, never to a `class` declaration — returning one `{ member, scope, symbol, word }` finding per offending name; and record in `packages/os/container/AGENTS.md` a Vocabulary section naming `drivers` and the reason — plurality across the reference tree, the replaced base class's own identifiers, ADR-0012's existing use, and the three collisions that rejected `adapter`, `provider` and `implementation` _Requirements: 7.3, 7.5, 7.7_
  - [ ] 8.3* Write `packages/academorix/cli/__tests__/check/driver-vocabulary.test.mjs`, exercising the check against fixture directories: a member with no `defineKeyed` call yields nothing; a conforming member — `drivers/` holding `RedisCacheStore`, its Keyed Token declared `defineToken<Cache>` — yields nothing, which is the case that proves the port scope does not flag a concrete implementation's name; a member naming its set `stores` or `connectors` yields one `scope: "set"` finding; and a member whose Port Type is `ICacheStore` or `CacheDriver` yields one `scope: "port"` finding naming that Port Type _Requirements: 7.5, 7.6, 7.7_
  - [ ] 8.4 Register `checkDriverVocabulary` in `tools/scripts/validate-repository.mjs` so its findings are reported by the repository's own gate rather than by a script nothing invokes — one call site and one diagnostic code, changing no existing check _Requirements: 7.5_
  - [ ] 8.5* Write `src/keyed/__tests__/driver-vocabulary.test.ts`: read `src/index.ts`'s export list and every keyed error class's message template, assert no name matches the five rejected words on a word boundary, and assert that every keyed diagnostic naming a Key Entry's implementation calls it a driver (Property 21's in-member half) _Requirements: 7.1, 7.2, 7.4_
  - [ ] 8.6* Write `src/__tests__/keyed-surface.test.ts`: walk the Public Entry Point's exports and assert that no published symbol releases a single Keyed Instance from a resolver that remains undisposed and none wraps the instance a Key selects — no `forget`, no `purge`, no per-Key wrapper (Property 20) — and that `defineKeyed` resolves from `"."`, the same path as `defineFactory` _Requirements: 6.6, 8.5, 9.1_
  - [ ] 8.7* Write `src/__tests__/keyed-member-conformance.test.ts`: the manifest defines the seven task names, every dependency specifier is a `catalog:` or `workspace:*` reference with no literal range, the external dependency set is unchanged by this spec and no catalog entry was added, `turbo.jsonc` declares `tier:lib`, every directory this spec adds under `src/` is a subject folder and none is a layer directory, every test file this spec adds sits in a `__tests__` directory inside the folder holding the code it exercises, and no test file imports `node:child_process`, `node:net`, `node:http`, `node:https` or `node:dgram` (Properties 23 and 25) _Requirements: 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 10.5, 10.6_

- [ ] 9. Resolve every diagnostic `pnpm verify` reports against `@stackra/container` after this spec's files land, so the member's `format:check`, `lint`, `typecheck`, `test` and `build` tasks all pass from the repository root _Requirements: 10.1_

- [ ] 10. Checkpoint: ensure all tests pass

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "2.1", "5.1", "6.2"] },
    { "id": 1, "tasks": ["1.3", "2.2", "5.2"] },
    { "id": 2, "tasks": ["1.4", "2.3", "3.1", "6.1"] },
    { "id": 3, "tasks": ["3.2", "3.4"] },
    { "id": 4, "tasks": ["3.3"] },
    { "id": 5, "tasks": ["3.5"] },
    { "id": 6, "tasks": ["3.6", "3.7", "3.8", "5.3", "6.3"] },
    { "id": 7, "tasks": ["5.4", "6.4"] },
    { "id": 8, "tasks": ["5.5", "5.6", "5.7", "6.5"] },
    { "id": 9, "tasks": ["6.6", "6.7", "8.1", "8.2"] },
    { "id": 10, "tasks": ["8.3", "8.4", "8.5", "8.6", "8.7"] },
    { "id": 11, "tasks": ["9"] }
  ]
}
```

## Execution Log

| Task | Criteria | Command | Exit | Evidence |
| ---- | -------- | ------- | ---- | -------- |

`Evidence` is the commit sha on success. On a failure row it carries the one-line
diagnosis after `no commit — `, so a twice-failed task is distinguishable from one
nobody attempted — otherwise a resume replays the identical failure against a fresh
executor with no memory of the first.

## Notes

### Cross-spec prerequisites — none of these is a task in this plan

Each is work another spec or another owner must land. A task in this plan that depends on one is
named beside it; nothing here edits the artefact.

| Prerequisite                                                                                                                                                                                                                                                                                                              | Owner                                            | Tasks blocked until it lands                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------- |
| **`assertSerializable` must walk the assembled structure recursively and report a dotted path**, not enumerate the six structural field names. A Key Table is a nested plain object carrying `config` objects at arbitrary depth; a six-name enumeration reaches neither a function arriving through an `any` nor a path. | spec 002's implementer (design Open Question 3)  | 3.3, and the round-trip half of 3.7           |
| **`toSerializable` / `fromSerializable` must carry the added `keyed` field.** Spec 002's task 6.2 describes both as copying _the six fields_; a keyed Structural Half round-tripped through them loses `keyed` entirely, and criterion 1.4 fails. The design's Open Question 3 names only `assertSerializable`.           | spec 002's implementer                           | 1.4's round trip — tasks 3.3 and 3.7          |
| **ADR-0009 Decision 4's structural set is amended to admit `keyed`** as a seventh field beside `token`, `kind`, `inject`, `scope`, `durable`, `aliasOf`. The clause is amended in the same change that adds the field; adding to the set without it is a spec-level change with no ADR behind it.                         | `architecture-guardian` · `docs-governance`      | 1.3, and everything reading `structure.keyed` |
| **ADR-0037 Decision 1 must name `defineDriver`'s family and owning member.** `defineKeyed` is already in the DI-verb row; `defineDriver` is a second verb this spec introduces and stays proposed until that row names it.                                                                                                | `architecture-guardian` (design Open Question 2) | 1.4, 3.4, 3.8 — see the fallback below        |
| **Spec 004's `defineApplication` must call `validateKeyedComposition`** and throw the first diagnostic before any lifecycle hook. This plan delivers the validator and proves it reads structure alone; the Host-side call site is spec 004's.                                                                            | spec 004's implementer                           | the Host half of criterion 4.3                |
| **Spec 003's resolver and spec 006's Interception Surface** must exist for task 5.3 to construct and intercept through them.                                                                                                                                                                                              | specs 003 and 006                                | 5.3, 5.4 and their tests                      |

### What changes if `defineDriver` is not approved

The design records the fallback: criterion 3.7 degrades from a Type Checker error to a runtime
check. Under it, task **3.4** disappears as written and its content moves into task 3.2 as a
runtime assertion that a Key Entry's `config` matches the driver's declared configuration shape;
task **1.4** loses `Driver<T, TConfig>`'s brand and `ConfigOf<D>` collapses to the open
`DriverConfig`, so `KeyEntryOptions.config` is typed `DriverConfig`; task **3.8** loses its
Property 10 half and keeps only Property 14; and `driverConfig()` in task 1.2 has no remaining
purpose and is dropped. Criterion 3.7's trailer moves to 3.2. Nothing else in the plan changes:
`defineKeyed`, the Key Table, the runtime and the validator do not depend on the brand.

### One task edits a file spec 002 owns, deliberately

Task **1.1** adds `"keyed"` to `BindingKind` in `src/definition/binding-kind.type.ts`. That file is
spec 002's, and criterion 1.2 — "THE Container Package SHALL include the keyed binding in the
Published Binding-Kind Set" — cannot be met anywhere else: spec 002 Requirement 1.6 closes the set
this spec amends, and `KeyedStructure extends DefinitionStructure` does not typecheck until the
union admits `"keyed"`. The edit is one union member and touches nothing else in that file; it must
land after spec 002's task 2.1 creates it. No task in this plan edits `assertSerializable`,
`toSerializable`, `fromSerializable` or any definition function.

Task **2.2** likewise extends spec 002's `src/errors/index.ts` barrel, and task **8.1** extends its
`src/index.ts`. Both are the design's stated placement — spec 002's flat collection, extended — and
both are additive.

### Two repository facts this plan is written against

- **`STRUCT_SCOPE` is `packages/os/{contracts,metadata,testing}` today**, so nothing mechanically
  checks this spec's file naming, one-export-per-file or barrel discipline. `design.md` says so and
  is right about the current tree — but spec 002's task 10.1 adds `packages/os/container` to that
  list, so the roughly forty-five files this plan adds must satisfy ADR-0010 either way. Every file
  task above names one export per file, a kebab filename with the Kind Suffix, and an explicit
  barrel. Plan for the ADR, not for the gate's current reach.
- **`fast-check ^4.10.2` is already in `catalog:quality`**, added by spec 002's task 1.1. No task
  here touches `pnpm-workspace.yaml`; a duplicate catalog key fails `pnpm install` workspace-wide,
  and criterion 10.5 requires this spec to add no dependency at all.

### Task 8.4 edits a file a concurrent session holds

`tools/scripts/validate-repository.mjs` is under concurrent edit. Task 8.4 is deliberately one call
site and one diagnostic code, sequenced last (wave 10) and separate from task 8.2 so the new check
can land and be unit-tested without waiting on the registration. Stage that file explicitly and
read `git diff --cached --stat` before committing it.

### Criterion 7.5's subject does not exist yet

No workspace member declares a Keyed Provider Definition today, so the check tasks 8.2 and 8.4
produce passes vacuously against the real tree; task 8.3 is what proves it works, against fixtures.
This is `requirements.md` Assumption 7 and it is recorded rather than deferred — the check lands
now so the first consuming package meets it rather than sets the precedent.

### `AGENTS.md` in task 8.2 is not a documentation task

Criterion 7.3 requires the Container Package to record the chosen word and its reason in its own
`AGENTS.md`. That is the criterion's own artefact, written beside the check that enforces the same
word, in the same task — the way a docstring belongs to the code it describes. No task in this plan
writes an ADR, a runbook, a user guide or release notes; the three ADR amendments this spec needs
are prerequisites in the table above, owned elsewhere.

### Checkbox states

| Marker | Meaning                                               | Who sets it                                                   |
| ------ | ----------------------------------------------------- | ------------------------------------------------------------- |
| `[ ]`  | Not started                                           | initial state, written by `spec-tasks`                        |
| `[~]`  | Queued — selected for the current wave, not yet begun | the orchestrator (`spec-run`), before dispatching the wave    |
| `[-]`  | In progress                                           | the executing agent, on starting the task                     |
| `[x]`  | Completed                                             | the executing agent, after the task's own verification passes |

The file is the single source of truth for progress. Do not track progress anywhere else, and do
not reformat the task lines — the parser regex is exact.

### Optional tasks

A `*` marks a task the plan can ship without: unit tests, property-based tests, type-level tests,
extra fixtures. It may sit immediately after the closing bracket (`- [ ]* 1.3 …`) or after the task
id (`- [ ] 1.3* …`); the parser accepts both and treats them identically. This plan uses the second
throughout.

Optional tasks are still real work and still carry a `_Requirements:_` trailer. **A top-level task
is never optional.** Thirteen of this plan's thirty-seven leaves are optional and all thirteen are
tests — which means Requirements 9 and 10's conformance criteria, and criteria 6.3, 6.5, 7.2 and
7.4, are proved by optional tasks even though the behaviour they describe is built by a required
one. Skipping the optional level ships the binding kind unproven, not unbuilt.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, referring to numbered acceptance criteria
in `requirements.md`. Numeric references only. The union of the thirty-seven trailers covers all
seventy-three criteria in `requirements.md`, with no deferral: every criterion has at least one
task, and criteria 4.3 and 7.5 are carried with the scope limits recorded above rather than
dropped.

### Checkpoints

A `Checkpoint` task appears every few top-level tasks, and always before a task that builds on a
large batch of prior work. Checkpoints have no sub-tasks, no `_Requirements:_` trailer, and no
entry in the dependency graph.

### What is NOT in this plan

This plan contains coding tasks only — writing, modifying, and testing code in this repository. The
following are out of scope by rule and must never appear as tasks:

- user acceptance testing, sign-off sessions, stakeholder demos
- deployment, release, environment provisioning, rollout, feature-flag flips
- gathering performance metrics, load testing in a live environment, benchmarking runs
- manual end-to-end runs, manual QA passes, exploratory testing
- training, onboarding, writing user documentation or runbooks
- **writing or amending an ADR** — the three amendments this spec needs (ADR-0009 Decision 4's
  structural set, ADR-0037 Decision 1's verb family for `defineDriver`, ADR-0038's count and its
  Open Question 1 footnote) are prerequisites owned by `architecture-guardian` and
  `docs-governance`, recorded above
- business process changes, policy updates, vendor negotiation
- marketing, launch communication, pricing
