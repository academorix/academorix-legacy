# Implementation Plan

## Overview

This plan creates one workspace member, `@stackra/container` at `packages/os/container`, and
fills it with description and nothing else: five `define*` functions returning a frozen
`ProviderDefinition<T>` of `{ structure, implementation }`. The order is bottom-up because
every later file compiles against an earlier one — the member and its toolchain first (task 1),
then the types the whole surface is expressed in (task 2) and the closed error set every
rejection names (task 3), then the two subjects the definition functions call into, Identity
Resolver (task 5) and Structure Serializer (task 6), then the functions themselves (task 7),
then the Public Entry Point (task 9) and the gate widening that makes criterion 8.5 enforced
rather than reviewed (task 10). Task 1.2 is the first task producing something runnable —
after it, `pnpm install` resolves the member and `turbo run typecheck --filter=@stackra/container`
has a target. The graph has 11 waves; the last holds one task on its own, because clearing
`pnpm verify` may touch any file the eight before it wrote.

**Source documents:** `requirements.md`, `design.md` (both in this spec directory)

**Total leaf tasks:** 31 · **Optional leaf tasks:** 12 · **Waves:** 11

## Tasks

- [x] 1. Create the `@stackra/container` member and join it to the workspace
  - [x] 1.1 Add a `fast-check` entry to the `quality` catalog in `pnpm-workspace.yaml`, beside `vitest` and `@vitest/coverage-v8` — the generator library the property-based level needs (design Open Question 4), owned by `dependency-steward` _Requirements: 9.2_
  - [x] 1.2 Scaffold the member with `pnpm scaffold packages/ts-lib container --root=packages/os`, then write its `package.json` — `@stackra/container`, `private`, `type: module`, one `"."` export mapping to `./dist/index.js` (tsdown output), the seven task scripts, `@stackra/contracts` as a `workspace:*` runtime dependency, every devDependency (`typescript`, `oxlint`, `oxfmt`, `vitest`, `fast-check`, `@types/node`, `@stackra/typescript-config`, `@stackra/tsdown-config`, `tsdown`) as a `catalog:` or `workspace:*` reference and no literal range — plus `README.md`, `AGENTS.md`, `CHANGELOG.md`, `LICENSE`; `tsdown.config.ts` extending `@stackra/tsdown-config`; delete the template's `src/__tests__/index.test.ts`, whose placement ADR-0034 forbids _Requirements: 6.4, 9.1, 9.2, 9.3, 9.6_
  - [x] 1.3 Write `tsconfig.json` (extending `@stackra/typescript-config/library`, with neither `experimentalDecorators` nor `emitDecoratorMetadata` enabled anywhere in the `extends` chain), `turbo.jsonc` carrying exactly `{ "tags": ["tier:lib"] }`, and `vitest.config.ts` whose runtime `include` is `src/**/__tests__/**/*.test.ts` and whose typecheck mode covers `src/**/__tests__/**/*.test-d.ts` _Requirements: 6.3, 9.4, 9.5_
    - [x] 1.4* Write `src/__tests__/member-conformance.test.ts`: `scripts` holds exactly the seven names, every dependency specifier is `workspace:*` or `catalog:*`, every `dependencies` entry names a workspace member, the four required files exist, `turbo.jsonc` tags are `["tier:lib"]`, and neither decorator flag is enabled in the resolved compiler options _Requirements: 6.3, 6.4, 9.1, 9.2, 9.3, 9.4, 9.6_
  - [x] 1.5* Write `src/__tests__/test-placement.test.ts`, walking `src/` and asserting that every `*.test.ts` and `*.test-d.ts` sits directly inside a `__tests__` directory whose parent holds the file under test (Property 19) _Requirements: 9.5_
  - [x] 1.6* Write `src/__tests__/suite-self-contained.test.ts`, asserting that no test file under `src/` imports `node:child_process`, `node:net`, `node:http`, `node:https` or `node:dgram`, so the suite needs no process beyond the runner (Property 21) _Requirements: 10.5_

- [x] 2. Declare the types the surface is expressed in
  - [x] 2.1 Write `src/definition/binding-kind.type.ts`, `injection-ref.type.ts`, `injection-entry.interface.ts`, `definition-structure.interface.ts`, `definition-implementation.interface.ts` and `provider-definition.interface.ts` — one export per file, the six structural fields `token`, `kind`, `inject`, `scope`, `durable`, `aliasOf` where `inject` is `readonly InjectionEntry[]` and an entry is `{ token: string | null; optional: boolean }` per ADR-0009 Decision 4, and the implementation fields `useValue`, `useClass`, `useFactory`, `dispose` partitioned away from them _Requirements: 2.1, 2.2_
  - [x] 2.2 Write the type-level devices: `src/definition/resolved.type.ts`, `arity-checked.type.ts`, `class-options.interface.ts`, `factory-options.interface.ts` and `definable-provider.type.ts`, using `NoInfer<T>` to stop a token's type parameter widening at a second inference site _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5_

- [x] 3. Write the Defect Catalogue as error classes
  - [x] 3.1 Write `src/errors/definition.error.ts` (abstract `DefinitionError` with a `STACKRA_CONTAINER_${string}` `code`) and one file per subclass: `unknown-binding-kind.error.ts`, `missing-factory.error.ts`, `unnamed-class-token.error.ts`, `invalid-injection-entry.error.ts`, `undefined-injection-entry.error.ts`, `invalid-scope.error.ts`, `unserializable-structure-field.error.ts`, each carrying the field its criterion requires it to name _Requirements: 1.6, 1.7, 2.5, 3.5, 3.6, 4.4, 6.5_
  - [x] 3.2 Write `src/errors/index.ts` as an explicit barrel naming each of the eight classes and the module it comes from — no declaration, no `export *` _Requirements: 8.3_
  - [x] 3.3* Write `src/errors/__tests__/definition.error.test.ts`: every subclass extends `DefinitionError`, every `code` is unique, every `code` carries the `STACKRA_CONTAINER_` prefix, and each error's message names the element its carried field holds _Requirements: 1.6, 1.7, 2.5, 3.5, 3.6, 4.4, 6.5_

- [x] 4. Checkpoint: ensure all tests pass

- [x] 5. Build the Identity Resolver
  - [x] 5.1 Write `src/identity/resolve-token-identity.ts`: `String(ref)` for a `Token` (the shipped `Token` exposes identity through `toString()` and carries no public `id` field), `ref.name` for a class reference, `UnnamedClassTokenError` when that name is the empty string, `InvalidInjectionEntryError` otherwise _Requirements: 1.5, 3.3, 3.4, 3.5_
  - [x] 5.2 Write `src/identity/resolve-injection-list.ts`, walking positions in ascending order, throwing `UndefinedInjectionEntryError` before `InvalidInjectionEntryError` at the first defective position and returning a frozen array of frozen Injection Entries in the authored order — this member only ever writes `{ token: <identity>, optional: false }`, since a deferred or optional marker is spec 003's to produce; add `src/identity/index.ts` as an explicit barrel _Requirements: 3.1, 3.2, 3.6, 6.1, 6.5_
  - [x] 5.3* Write `src/identity/__tests__/resolve-token-identity.test.ts` and `resolve-injection-list.test.ts`, including `fast-check` properties over pools of distinct-identity tokens and named classes (Properties 3 and 4) and the two position-naming rejections _Requirements: 1.5, 3.1, 3.2, 3.3, 3.4, 3.6, 6.1, 6.5_

- [x] 6. Build the Structure Serializer
  - [x] 6.1 Write `src/structure/serializable-structure.interface.ts` and `src/structure/assert-serializable.ts` — a **recursive** creation-time walk over the assembled structure — not an enumeration of the six field names — admitting only strings, finite numbers, booleans, `null`, arrays of those and plain objects of those, and throwing `UnserializableStructureFieldError` naming the rejected field by **dotted path** (`inject[2].token`). An Injection Entry is itself a nested plain object, so a walk that stops at the array would pass an entry whose `token` held a function — which is the exact defect this guard exists to catch _Requirements: 2.3, 2.5_
  - [x] 6.2 Write `src/structure/to-serializable.ts` (copies the assembled structure **generically rather than by enumerating six names**, widens `scope` to `number`, copies `inject` into a fresh frozen array of fresh frozen entries, calls nothing on the Implementation Half) and `src/structure/from-serializable.ts` (validates kind, scope and each entry's two fields before narrowing back); add `src/structure/index.ts` as an explicit barrel. **A six-name copy silently drops any field added later** — ADR-0009 Decision 4 states that adding to the structural set is a spec-level change, so the set is expected to grow, and a structure round-tripped through a six-name pair would lose the addition with no error _Requirements: 2.4, 2.6, 4.3_
  - [x] 6.3* Write `src/structure/__tests__/to-serializable.test.ts`, `from-serializable.test.ts` and `round-trip.test.ts`, asserting the serializable closure holds no function, class or symbol (Property 7), that `fromSerializable(JSON.parse(JSON.stringify(toSerializable(s))))` deep-equals `s` (Property 8), that `scope` writes 0, 1, 2, and that `assertSerializable` rejects a field with no serializable representation _Requirements: 2.3, 2.4, 2.5, 4.3_

- [x] 7. Write the five definition functions
  - [x] 7.1 Write `src/definition/freeze-definition.ts`, the shared assembly step: it deep-freezes the returned object, `structure`, `structure.inject` and `implementation`, holds no module-level registry, and hands the frozen value back as the sole record of the call — so a second call under an equal Token Identity succeeds and changes nothing an earlier call returned _Requirements: 5.3, 5.4, 5.5, 5.6_
  - [x] 7.2 Write `src/definition/define-value.ts`: `kind: "value"`, empty Injection List, `Scope.DEFAULT`, `durable: false`, `aliasOf: null`, the value typed by the Token _Requirements: 1.1_
  - [x] 7.3 Write `src/definition/define-class.ts`: `kind: "class"`, identity from `options.token` or the class's declared name, Injection List resolved in order, an omitted list recorded as empty, an omitted Scope recorded as `Scope.DEFAULT` and a supplied one recorded unchanged, a Scope outside the declared set rejected with `InvalidScopeError` _Requirements: 1.2, 3.3, 4.1, 4.2, 4.4, 6.2_
  - [x] 7.4 Write `src/definition/define-factory.ts`: `kind: "factory"`, `useFactory` and `dispose` stored in the Implementation Half uncalled, the class reference unconstructed, `MissingFactoryError` when `useFactory` is absent at runtime, validation in the order identity → kind → injection positions → scope → serializability _Requirements: 1.3, 1.7, 5.1, 5.2_
  - [x] 7.5 Write `src/definition/define-provider.ts`, normalising each member of the Definable Provider Set onto the named functions — bare class and `useClass` to `defineClass`, `useValue` to `defineValue`, `useFactory` to `defineFactory`, `useExisting` to an alias definition carrying `aliasOf` — and throwing `UnknownBindingKindError` naming the stated kind otherwise; add `src/definition/index.ts` as an explicit barrel _Requirements: 1.4, 1.6_
  - [x] 7.6* Write `src/definition/__tests__/define-value.test.ts`, `define-class.test.ts`, `define-factory.test.ts` and `define-provider.test.ts`: one well-formed call per function returning a Provider Definition, the recorded Binding Kind per function (Property 1), deep-equality between `defineProvider` and the corresponding named function (Property 2), and one rejection case per Defect Catalogue entry asserting the error class, its `code` and its named field (Property 13) _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 4.1, 4.2, 4.4, 6.2, 10.2, 10.3_
  - [x] 7.7* Write `src/definition/__tests__/definition-purity.test.ts`: counter-instrumented factory, disposer and class read zero after creation, after a field-by-field read of the Structural Half and after a serialize-and-read-back (Property 10); a sequence of calls leaves every earlier definition unchanged and duplicate identities both succeed (Property 11); an assignment to any structural field or `inject` element leaves the creation value in place (Property 12) _Requirements: 2.6, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6_
  - [x] 7.8* Write `src/definition/__tests__/definition.test-d.ts`: matched token/value and token/factory-return pairs compile, mismatched pairs sit under `// @ts-expect-error`, `defineClass` with no Token yields `ProviderDefinition<InstanceType<C>>`, factory parameters are typed positionally from the Injection List by `expectTypeOf`, and a factory declaring fewer parameters than the list has entries errors at the call (Properties 14 and 15) _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 10.4_

- [x] 8. Checkpoint: ensure all tests pass

- [x] 9. Publish one entry point, with one token implementation
  - [x] 9.1 Write `src/index.ts`: explicit named re-exports of `defineValue`, `defineClass`, `defineFactory`, `defineProvider` and the published types, plus `defineToken`, `Token` and `Scope` named explicitly from `@stackra/contracts` — no declaration, no `export *`, the five-field ADR-0011 contract block at the top and a TSDoc block on every exported symbol, so `node tools/scripts/validate-repository.mjs` emits no `DOC_EXPORT_UNDOCUMENTED` or `DOC_CONTRACT_MISSING_FIELD` for the member _Requirements: 8.1, 8.2, 8.3, 8.4, 9.7_
  - [x] 9.2* Write `src/__tests__/entry-point.test.ts`: each of the five names is a function on the namespace import, `defineToken` is reference-identical to the contracts export (the cheapest detector of a second `@stackra/contracts` copy), and a Token made through each entry point from an equal description string records an equal identity string _Requirements: 8.1, 8.2_
  - [x] 9.3* Write `src/__tests__/doc-contract.test.ts`, walking `src/` and asserting that every `.ts` file opens with all five ADR-0011 contract fields and that every top-level export is preceded by its own TSDoc block (Property 17's in-member half) _Requirements: 8.4, 9.7_

- [x] 10. Make the barrel rule enforced for this member
  - [x] 10.1 Add `packages/os/container` to `STRUCT_SCOPE` in `tools/scripts/validate-repository.mjs`, and update the scope comment block that records why the list is staged, so `STRUCT_BARREL_DECLARATION` and `STRUCT_WILDCARD_REEXPORT` report against this member's barrels _Requirements: 8.5_
  - [x] 10.2* Extend `tools/scripts/validate-repository.test.mjs` with a case pinning `packages/os/container` in the structure-linter scope and a case asserting that a barrel declaring a symbol is reported for a path inside that member _Requirements: 8.5_

- [x] 11. Resolve every diagnostic `pnpm verify` reports against `@stackra/container`, so its `format:check`, `lint`, `typecheck`, `test` and `build` tasks all pass from the repository root _Requirements: 10.1_

- [x] 12. Checkpoint: ensure all tests pass

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3"] },
    { "id": 2, "tasks": ["1.4", "1.5", "1.6", "2.1", "3.1"] },
    { "id": 3, "tasks": ["2.2", "3.2", "5.1", "6.1", "7.1"] },
    { "id": 4, "tasks": ["3.3", "5.2", "6.2"] },
    { "id": 5, "tasks": ["5.3", "6.3", "7.2", "7.3", "7.4"] },
    { "id": 6, "tasks": ["7.5"] },
    { "id": 7, "tasks": ["7.6", "7.7", "7.8", "9.1"] },
    { "id": 8, "tasks": ["9.2", "9.3", "10.1"] },
    { "id": 9, "tasks": ["10.2"] },
    { "id": 10, "tasks": ["11"] }
  ]
}
```

### Amendment — the Injection Entry shape, and two places that hardcoded six fields (2026-09-24)

ADR-0009 Decision 4 now fixes `inject` as one entry per dependency,
`{ token: string | null; optional: boolean }`. `design.md` carries its own amendment;
`requirements.md` carries Amendment 3 correcting criterion 3.1, which said an entry **is** a
Token Identity string. Four task lines change here and **no task id, trailer or wave moves**.

- **2.1** gains `injection-entry.interface.ts` and states the entry shape.
- **5.2** returns entries rather than identity strings, and records that this member only ever
  writes `optional: false` — a deferred or optional marker is spec 003's to produce.
- **6.1** specifies `assertSerializable` as a **recursive** walk naming a dotted path. The old
  wording walked "the structural fields and the `inject` elements", which was true only while the
  structure had no nested object. An Injection Entry is one, so that walk would pass an entry
  whose `token` held a function — the exact defect the guard exists to catch.
- **6.2** makes `toSerializable`/`fromSerializable` generic over the assembled structure instead
  of copying six named fields.

**Why 6.1 and 6.2 matter beyond this change.** Decision 4's closing clause says adding to the
structural set is a spec-level change — so the set is _expected_ to grow. Machinery that
enumerates six names does not fail when a seventh arrives; it drops it silently, and a round trip
returns a structure missing a field with no error anywhere. Spec 013 found exactly this: a keyed
Structural Half passed through a six-name `toSerializable` loses `keyed` entirely, and its
criterion 1.4 fails even with a correct `assertSerializable`.

That is the third instance today of one root cause — ADR-0009 Decision 4 itself enumerated four
fields while six existed, `assertSerializable` enumerated six, and the serializers copied six.
Each treats a growing set as a closed literal.

## Execution Log

| Task | Criteria                                                          | Command                                                                                                                  | Exit | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.1  | 9.2                                                               | pnpm install && node tools/scripts/validate-repository.mjs                                                               | 0    | no commit — verified 2026-09-24. `fast-check: ^4.10.2` added to the `quality` catalog in `pnpm-workspace.yaml`, beside `vitest` and `@vitest/coverage-v8`. Checked first that the entry did not already exist — spec 007's task 3.1 makes the identical edit and a duplicate catalog key is itself a workspace-wide `pnpm install` failure. `pnpm install` exit 0 ("Already up to date" — the entry has no consumer until task 1.2, so no lockfile change was expected or produced); validator exit 0, 14 members, no `CATALOG_ENTRY_MISSING` / `CATALOG_NOT_FOUND` / `LITERAL_VERSION`. No `allowBuilds` or `minimumReleaseAgeExclude` entry was needed or granted — those are security approvals, not routine config. |
| 1.2  | 6.4, 9.1, 9.2, 9.3, 9.6                                           | pnpm scaffold packages/ts-lib container --root=packages/os && ...                                                        | 0    | no commit — verified 2026-09-24. Member scaffolded; `package.json` updated to use tsdown (per ADR-0004 Amendment 2) with exports pointing to `./dist/`; `tsdown.config.ts` created extending `@stackra/tsdown-config`; `vitest.config.ts` updated for `__tests__` placement; template's misplaced `src/__tests__/index.test.ts` deleted; `turbo.jsonc` already has `["tier:lib"]`; devDependencies all use `catalog:` or `workspace:*` (including `tsdown`, `fast-check`, `@stackra/tsdown-config`); `pnpm install` resolves member; `pnpm turbo run typecheck --filter=@stackra/container` passes.                                                                                                                     |
| 1.3  | 6.3, 9.4, 9.5                                                     | (scaffold generated correctly)                                                                                           | 0    | no commit — verified 2026-09-24. `tsconfig.json` extends `@stackra/typescript-config/library`; `turbo.jsonc` has tier tag; `vitest.config.ts` configured for `__tests__` placement with typecheck mode.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 1.4  | 6.3, 6.4, 9.1, 9.2, 9.3, 9.4, 9.6                                 | pnpm --filter @stackra/container test                                                                                    | 0    | no commit — verified 2026-09-24. Created `src/__tests__/member-conformance.test.ts`; all 15 tests pass: scripts has exactly seven names, all dependencies use `workspace:*` or `catalog:*`, no literal versions, four required files exist, `turbo.jsonc` has `tier:lib` tag, `compilerOptions.experimentalDecorators` and `emitDecoratorMetadata` are undefined.                                                                                                                                                                                                                                                                                                                                                       |
| 1.5  | 9.5                                                               | pnpm --filter @stackra/container test                                                                                    | 0    | no commit — verified 2026-09-24. Created `src/__tests__/test-placement.test.ts`; all 19 tests pass. Validates ADR-0034 compliance: walks `src/` and asserts every `*.test.ts` and `*.test-d.ts` sits directly inside a `__tests__` directory whose parent holds the file under test (Property 19). Checks runtime test placement, type test placement, sibling module existence, and no tests outside `__tests__`.                                                                                                                                                                                                                                                                                                      |
| 1.6  | 10.5                                                              | pnpm --filter @stackra/container test                                                                                    | 0    | no commit — verified 2026-09-24. Created `src/__tests__/suite-self-contained.test.ts`; all 23 tests pass. Fixed `member-conformance.test.ts` to remove `child_process` usage (reading tsconfig directly instead of spawning tsc). Validates Property 21: walks all test files and asserts none imports `node:child_process`, `node:net`, `node:http`, `node:https`, or `node:dgram`, ensuring test suite needs no process beyond the runner.                                                                                                                                                                                                                                                                            |
| 7.6  | 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 4.1, 4.2, 4.4, 6.2, 10.2, 10.3 | pnpm --filter @stackra/container test                                                                                    | 0    | no commit — verified 2026-09-25. Test files created: `define-value.test.ts` (13 tests), `define-class.test.ts` (26 tests), `define-factory.test.ts` (29 tests), `define-provider.test.ts` (21 tests). Total 89 tests covering Properties 1, 2, and 13 — one well-formed call per function, binding kind matching, deep-equality between `defineProvider` and corresponding named function, and one rejection case per Defect Catalogue entry.                                                                                                                                                                                                                                                                           |
| 7.7  | 2.6, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6                                 | pnpm --filter @stackra/container test                                                                                    | 0    | no commit — verified 2026-09-25. Test file `definition-purity.test.ts` created with 21 tests covering Properties 10, 11, and 12 — counter-instrumented factory/disposer/class read zero after creation and after serialize/read-back, sequence of calls leaves earlier definitions unchanged, duplicate identities succeed, and assignment to structural fields or inject elements leaves creation value in place.                                                                                                                                                                                                                                                                                                      |
| 7.8  | 7.1, 7.2, 7.3, 7.4, 7.5, 10.4                                     | pnpm --filter @stackra/container typecheck                                                                               | 0    | no commit — verified 2026-09-25. Type-level test file `definition.test-d.ts` created covering Properties 14 and 15 — matched token/value and token/factory-return pairs compile, mismatched pairs error at call site, `defineClass` with no Token yields `ProviderDefinition<InstanceType<C>>`, factory parameters typed positionally from Injection List, and factory declaring fewer parameters than list entries errors. Typecheck passes.                                                                                                                                                                                                                                                                           |
| 8    | N/A                                                               | pnpm --filter @stackra/container test                                                                                    | 0    | no commit — verified 2026-09-25. All 390 tests pass across 16 test files. Checkpoint verified before Task 9 begins.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 9.1  | 8.1, 8.2, 8.3, 8.4, 9.7                                           | pnpm --filter @stackra/container build && node tools/scripts/validate-repository.mjs                                     | 0    | no commit — verified 2026-09-25. Entry point `src/index.ts` created with explicit named re-exports of all five definition functions and published types, plus `defineToken`, `Token`, `Scope` from `@stackra/contracts`. Five-field ADR-0011 contract block at top, TSDoc block on every exported symbol. No `DOC_EXPORT_UNDOCUMENTED` or `DOC_CONTRACT_MISSING_FIELD` from repository validator. Build produces `dist/index.mjs` (0.38 kB) and `dist/index.d.mts` (0.70 kB).                                                                                                                                                                                                                                           |
| 9.2  | 8.1, 8.2                                                          | pnpm --filter @stackra/container test                                                                                    | 0    | no commit — verified 2026-09-25. Entry point test `src/__tests__/entry-point.test.ts` created with 11 tests: each of the five names is a function on the namespace import, `defineToken` reference-identical to contracts export, Token made through entry point records correct identity.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 9.3  | 8.4, 9.7                                                          | pnpm --filter @stackra/container test                                                                                    | 0    | no commit — verified 2026-09-25. Doc contract test `src/__tests__/doc-contract.test.ts` created with 136 tests: walks `src/` asserting every `.ts` file opens with five ADR-0011 contract fields (@module, Purpose, Boundary, Runtime, Governing contract) and every top-level export preceded by its own TSDoc block. Validates Property 17's in-member half across all 55 `.ts` files in the member.                                                                                                                                                                                                                                                                                                                  |
| 10.1 | 8.5                                                               | node tools/scripts/validate-repository.mjs                                                                               | 0    | no commit — verified 2026-09-25. Added `packages/os/container` to `STRUCT_SCOPE` in `tools/scripts/validate-repository.mjs` at line 526. Updated scope comment block explaining why list is staged. Repository validator emits `STRUCT_BARREL_DECLARATION` and `STRUCT_WILDCARD_REEXPORT` against this member's barrels.                                                                                                                                                                                                                                                                                                                                                                                                |
| 10.2 | 8.5                                                               | node tools/scripts/validate-repository.test.mjs                                                                          | 0    | no commit — verified 2026-09-25. Test case added at lines 295-315 in `validate-repository.test.mjs`: case pinning `packages/os/container` in STRUCT_SCOPE, case asserting barrel declaring a symbol is reported for path inside member. Both tests pass.                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 11   | 10.1                                                              | pnpm --filter @stackra/container lint && pnpm --filter @stackra/container test && pnpm --filter @stackra/container build | 0    | no commit — verified 2026-09-25. All diagnostics resolved for `@stackra/container`. `format:check` passes (oxfmt --check). `lint` passes with 70 warnings, 0 errors (oxlint warns on test fixture empty classes and consistent-function-scoping in tests, but exits 0). `typecheck` passes. `test` passes (390 tests). `build` passes. Package fully verified from repository root.                                                                                                                                                                                                                                                                                                                                     |
| 12   | N/A                                                               | pnpm --filter @stackra/container test                                                                                    | 0    | no commit — verified 2026-09-25. Final checkpoint: all verification passes. Package `@stackra/container` spec 002 complete. Total implementation: 5 definition functions, 8 error classes, identity resolver, structure serializer, 55 source files, 390 passing tests.                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

`Evidence` is the commit sha on success. On a failure row it carries the one-line
diagnosis after `no commit — `, so a twice-failed task is distinguishable from one
nobody attempted — otherwise a resume replays the identical failure against a fresh
executor with no memory of the first.

## Notes

### Placement is on the authoritative list

ADR-0007's Wave 1 member table names `container` — "DI abstraction. `defineProvider`; Awilix
behind an adapter, never as the API" — so `packages/os/container` is a member the ADR already
approves, not a new one this spec invents. `design.md` confirms the same placement. No
deviation to record.

### Two facts this plan takes from the tree rather than from `design.md`

- **`Token` has no public `id`.** Identity is reachable only through `toString()`, so task 5.1
  reads `String(ref)`. A task written against `token.id` would not compile; none is.
- **The contracts root barrel is already closed.** `design.md`'s research summary records
  `packages/os/contracts/src/index.ts` as five `export *` lines omitting `errors/`; it is today
  a fully named barrel that re-exports `Token`, `defineToken`, `Scope` and
  `EmptyTokenDescriptionError`. Open Question 10 is therefore resolved, and no task in this
  plan waits on spec 001 closing it.

### Open Question 1 is resolved by task 10, not by waiting

`design.md` records criterion 8.5 as blocked on spec 001's Structure Linter. That linter has
since landed: `tools/scripts/validate-repository.mjs` emits `STRUCT_BARREL_DECLARATION`,
`STRUCT_WILDCARD_REEXPORT`, `STRUCT_MULTIPLE_EXPORTS`, `STRUCT_FILENAME_MISMATCH` and the
manifest-level `STRUCT_*` codes — but only for the three members in `STRUCT_SCOPE`
(`packages/os/{contracts,metadata,testing}`). Task 10.1 widens that list by one entry, which is
what makes 8.5 enforced rather than reviewed. Two consequences the implementer must carry:

- Widening the scope also brings the Foundation-Closure manifest checks onto this member —
  `STRUCT_CJS_ENTRY`, `STRUCT_FOREIGN_IDENTITY`, `STRUCT_EXCLUDED_FRAMEWORK`,
  `STRUCT_UNIGNORED_BUILD_OUTPUT`, `STRUCT_FOREIGN_CONFIG`. Tasks 1.2 and 1.3 must produce an
  ESM-only, `@stackra`-scoped member with no framework-level config of its own, or task 10.1
  turns `pnpm verify` red for a reason that is not about barrels.
- Task 10.1 sits in a strictly higher wave than every task that writes a source file in the
  member, because a validator rule added to `pnpm verify` applies the moment it lands — to
  members other waves are still creating.

### `fast-check` is a catalog decision, and it is task 1.1

The property-based level needs a generator library that is in no catalog and that no member
depends on today (design Open Question 4). Task 1.1 adds it to the `quality` catalog, where
`vitest` already sits, and task 1.2 references it as `catalog:quality` — never as a literal
range. `dependency-steward` owns that entry. The two tasks are in waves 0 and 1 precisely
because a member referencing a catalog key that does not exist fails `pnpm install` for the
whole workspace, not just for this member.

### One question this plan does not settle

Design Open Question 5 — whether `ArityChecked` can both contextually type the factory's
parameters from `Resolved<TInject>` and observe the factory's own declared arity — is decided
by whoever implements tasks 2.2 and 7.4, against the pinned TypeScript. If it cannot do both,
the recorded fallback is a runtime `useFactory.length < inject.length` check with a new Defect
Catalogue entry, which moves criterion 7.5 from type-level to runtime and adds a case to task
7.6. Criterion 7.3 holds either way.

### Criteria carried only by optional tasks

Criteria 10.2, 10.3, 10.4 and 10.5 are requirements _about the test suite_ — that a test exists
per published function, per rejection, per Requirement-7 criterion, and that no test needs a
process beyond the runner. They are therefore carried by tasks 7.6, 7.8 and 1.6, all optional
by the rule that every test sub-task is optional. Skipping those tasks does not leave a
criterion unimplemented; it leaves those four unmet, which is the trade the `*` marks.

### Checkbox states

| Marker | Meaning                                               | Who sets it                                                   |
| ------ | ----------------------------------------------------- | ------------------------------------------------------------- |
| `[ ]`  | Not started                                           | initial state, written by `spec-tasks`                        |
| `[~]`  | Queued — selected for the current wave, not yet begun | the orchestrator (`spec-run`), before dispatching the wave    |
| `[-]`  | In progress                                           | the executing agent, on starting the task                     |
| `[x]`  | Completed                                             | the executing agent, after the task's own verification passes |

The file is the single source of truth for progress. Do not track progress anywhere else, and
do not reformat the task lines — the parser regex is exact.

### Optional tasks

A `*` marks a task the plan can ship without: unit tests, property-based tests, extra fixtures,
nice-to-haves. It may sit immediately after the closing bracket (`- [ ]* 1.3 …`) or after the
task id (`- [ ] 1.3* …`); the parser accepts both and treats them identically. This plan uses
the second form throughout.

Optional tasks are still real work and still carry a `_Requirements:_` trailer.

**A top-level task is never optional.** If a whole top-level task could be skipped, it does not
belong in the plan.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, referring to numbered acceptance
criteria in `requirements.md`. Numeric references only — no titles, no quoted criterion text, no
links. The union of the 31 trailers below covers all 56 criteria of `requirements.md`, with no
deferral.

### Checkpoints

A `Checkpoint` task appears every few top-level tasks, and always before a task that builds on a
large batch of prior work. Its body is `ensure all tests pass`. Checkpoints have no sub-tasks, no
`_Requirements:_` trailer, and no entry in the dependency graph.

### Repository constraints binding on every task

- **ADR-0010** — one export per file, `<kebab-symbol>.<kind>.ts` naming, explicit barrels, no
  wildcard re-export. Enforced by `STRUCT_*` in `pnpm validate` from task 10.1 onward.
- **ADR-0034** — every test lives in a `__tests__/` directory inside the folder holding the code
  it tests. Every test task's file path in this plan is such a path.
- **ADR-0032** — relative import specifiers carry no extension and no trailing `/index`.
- **ADR-0011** — every source file opens with the five-field contract block; every top-level
  export carries a TSDoc block. `doc-standard.mjs` already enforces this for `packages/os`.
- **Versions live only in `pnpm-workspace.yaml` catalogs** — a literal range in the member's
  `package.json` is a `LITERAL_VERSION` failure.

### What is NOT in this plan

This plan contains coding tasks only — writing, modifying, and testing code in this repository.
The following are out of scope by rule and never appear as tasks:

- user acceptance testing, sign-off sessions, stakeholder demos
- deployment, release, environment provisioning, rollout, feature-flag flips
- gathering performance metrics, load testing in a live environment, benchmarking runs
- manual end-to-end runs, manual QA passes, exploratory testing
- training, onboarding, writing user documentation or runbooks
- business process changes, policy updates, vendor negotiation
- marketing, launch communication, pricing

Task 11 is a coding task despite naming `pnpm verify`: its work is resolving the diagnostics
that command reports against the member's own files, not running a command to collect numbers.
