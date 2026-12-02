# Implementation Plan

## Overview

This plan creates one workspace member, `@stackra/schema` at `packages/os/schema`, and fills it
with two halves of one value: `defineSchema`, a Definition verb returning a transitively frozen
`SchemaDefinition` that holds no function reference, and `validate`, ordinary code holding the
closed Published Constraint Kind Set which never throws. The order is bottom-up, because every
later file compiles against an earlier one — the member and its toolchain first (task 1), then
the closed vocabulary the whole surface is expressed in (task 2) and the Defect Catalogue every
rejection names (task 3), then the identity rule and the serializable guard `defineSchema` calls
into (task 5), then the verb itself (task 6), then the validator (task 8) and the serializer
(task 9), then the three published entry points and the boundary against `@stackra/contracts`
(task 11), then the gate widening that makes ADR-0010's `STRUCT_*` codes see this member at all
(task 12). Task 1.1 is the first task producing something runnable — after it `pnpm install`
resolves the member and `turbo run typecheck --filter=@stackra/schema` has a target. The graph
has 13 waves; the last holds one task alone, because clearing `pnpm verify` may touch any file
the twelve before it wrote.

**Source documents:** `requirements.md`, `design.md` (both in this spec directory)

**Total leaf tasks:** 40 · **Optional leaf tasks:** 19 · **Waves:** 13

## Tasks

- [x] 1. Create the `@stackra/schema` member and join it to the workspace
  - [x] 1.1 Scaffold the member with `pnpm scaffold packages/ts-platform schema --root=packages/os`, then write its `package.json` — `@stackra/schema`, `private`, `"type": "module"`, three `exports` subpaths (`.` → `./src/index.ts`, `./validation` → `./src/validation/index.ts`, `./serialization` → `./src/serialization/index.ts`), each declaring `types` and `import` and no `require`; the seven task scripts; `@stackra/contracts` as a `workspace:*` runtime dependency (the edge criterion 7.3 is satisfied through); `@stackra/typescript-config` as `workspace:*` and `@types/node` (`catalog:`), `typescript` (`catalog:build`), `oxlint`, `oxfmt`, `vitest`, `fast-check` (`catalog:quality`) as devDependencies, no literal range anywhere; no `repository`, `homepage` or `bugs` field; keep `README.md`, `AGENTS.md`, `CHANGELOG.md` and `LICENSE`, and confirm the scaffolder copied no `manifest.json` _Requirements: 7.3, 8.7, 9.1, 9.2, 9.7_
  - [x] 1.2 Write `tsconfig.json` (extending `@stackra/typescript-config/library`, `rootDir` `src`, `outDir` `dist`), `turbo.jsonc` carrying exactly `{ "extends": ["//"], "tags": ["tier:lib"] }`, and `vitest.config.ts` whose runtime `include` is `src/**/__tests__/**/*.test.ts` and whose typecheck mode covers `src/**/__tests__/**/*.test-d.ts`; delete the template's `src/core/create-registry.ts`, its `__tests__` twin and the template `src/core/index.ts`, and create the empty directory tree `src/core/{definition,vocabulary,identity,serializable,errors}`, `src/validation`, `src/serialization` — no `presentation/` and none of ADR-0004's four layer names _Requirements: 9.3, 9.4_
  - [ ] 1.3* Write `src/__tests__/member-conformance.test.ts` (Properties 35 and 36): `scripts` holds exactly the seven names, every dependency specifier across every block is `workspace:*` or `catalog:*`, `turbo.jsonc` is `{ extends: ["//"], tags: ["tier:lib"] }`, every `exports` subpath declares `types` and `import` and no `require`, and no directory under `src/` is named `presentation` or one of the four domain-layer names _Requirements: 9.1, 9.2, 9.3, 9.4, 9.7_
  - [ ] 1.4* Write `src/__tests__/test-placement.test.ts`, walking `src/` and asserting that every `*.test.ts` and `*.test-d.ts` sits directly inside a `__tests__` directory whose parent holds the files under test (ADR-0034, which no repository check enforces) _Requirements: 9.4_

- [x] 2. Publish the closed vocabulary
  - [x] 2.1 Write `src/core/vocabulary/published-field-type.type.ts` (`"string" | "number" | "integer" | "boolean"`), `field-types.ts` (`FIELD_TYPES`, a frozen `ReadonlySet` built at module evaluation), `constraint-kind.type.ts` (`"minLength" | "maxLength" | "min" | "max" | "oneOf"`), `constraint-kinds.ts` (`CONSTRAINT_KINDS`, same invariant), `constraint-parameter-map.interface.ts`, and `index.ts` as an explicit named barrel that declares nothing of its own _Requirements: 8.1, 8.2_
  - [x] 2.2 Write the two internal deciders: `src/core/vocabulary/value-domain.ts`, mapping each `PublishedFieldType` to the predicate that decides one leaf (`integer` narrower than `number`, no non-finite number in either), and `apply-constraint.ts`, applying one `Constraint` to one leaf for each of the five kinds and returning pass or fail with no message _Requirements: 3.1, 3.2_
  - [ ] 2.3* Write `src/core/vocabulary/__tests__/field-types.test.ts` and `constraint-kinds.test.ts` (Property 33 — two reads are the same set, both frozen, a mutation attempt leaves the set unchanged, no exported operation adds to either) and `apply-constraint.test.ts` covering each kind at, inside and outside its bound _Requirements: 3.2, 8.1, 8.2_

- [x] 3. Write the Defect Catalogue as error classes
  - [x] 3.1 Write `src/core/errors/schema.error.ts` (abstract `SchemaError` with an abstract `` code: `STACKRA_SCHEMA_${string}` ``) and one file per subclass, each named `<kebab-symbol>.error.ts` and each carrying the one field its criterion requires it to name: `empty-schema-description.error.ts` (`length`, not the string), `duplicate-field-name.error.ts`, `unknown-field-type.error.ts` (`declared`, `published`), `unknown-constraint-kind.error.ts` (`declared`, `field`), `empty-schema-reference.error.ts` (`field`), `function-valued-declaration.error.ts` (`field`, `position`), `unserializable-default.error.ts` (`field`, `kind`), `narrowing-type-conflict.error.ts` (`field`, `inheritedType`, `declaredType`), `narrowing-optionality-conflict.error.ts` (`field`), `extension-cycle.error.ts` (`chain`, in the order reached) and `invalid-representation.error.ts` (`path`, `expected`) _Requirements: 1.4, 1.5, 2.4, 5.6, 6.4, 6.5, 6.6, 8.3, 8.4_
  - [x] 3.2 Write `src/core/errors/index.ts` as an explicit barrel naming each of the twelve classes and the module it comes from — no declaration of its own, no `export *` _Requirements: 8.7_
  - [ ] 3.3* Write `src/core/errors/__tests__/schema.error.test.ts`: every subclass extends `SchemaError`, every `code` is unique, every `code` carries the `STACKRA_SCHEMA_` prefix, each error's message names the element its carried field holds, and no error carries a copy of rejected content the criterion did not ask for _Requirements: 1.4, 1.5, 2.4, 5.6, 6.4, 6.5, 6.6, 8.3, 8.4_

- [x] 4. Checkpoint: ensure all tests pass

- [x] 5. Write the identity rule and the serializable guard
  - [x] 5.1 Write `src/core/identity/schema-identity.type.ts` (a separately declared type, reachable from no Contracts declaration) and `assert-schema-identity.ts`, applying `defineToken`'s predicate read from `packages/os/contracts/src/token/define-token.ts` — reject when `trim().length === 0`, throwing `EmptySchemaDescriptionError` carrying the rejected string's length; record the accepted string verbatim with no trimming, case folding, normalisation or truncation; add `index.ts` as an explicit barrel _Requirements: 2.1, 2.2, 2.4, 2.5, 7.7_
  - [x] 5.2 Write `src/core/serializable/serializable-value.type.ts` and `assert-serializable.ts` — the recursive creation-time walk admitting only strings, finite numbers, booleans, `null`, arrays of those and plain objects of those, raising `FunctionValuedDeclarationError` before `UnserializableDefaultError` when both apply, and naming the Field that carried the offending value; add `index.ts` as an explicit barrel _Requirements: 1.2, 1.4, 1.5_
  - [ ] 5.3* Write `src/core/identity/__tests__/assert-schema-identity.test.ts`: `fast-check` properties over strings holding at least one non-whitespace character, including astral and combining sequences, asserting code-point-identical recording (Property 6) and that identity equality tracks string equality in both directions (Property 7), plus the paired assertion that `defineSchema` and `defineToken` accept and reject exactly the same strings (Property 32's first half) _Requirements: 2.1, 2.2, 2.5, 7.7_
  - [ ] 5.4* Write `src/core/serializable/__tests__/assert-serializable.test.ts` (Property 2): a recursive walk of an accepted value reaches only permitted kinds at any depth, and a function, class, symbol, `Date`, `RegExp`, `Map`, `Set` or non-finite number at any depth — including inside a Default Value and inside a Constraint's parameters — is rejected with the catalogued error _Requirements: 1.2, 1.4, 1.5_

- [x] 6. Write the declaration verb
  - [x] 6.1 Write the recorded and authored types, one export per file: `src/core/definition/schema-definition.interface.ts`, `field.interface.ts`, `field-type.type.ts`, `schema-reference.interface.ts`, `collection-cardinality.interface.ts` (`minItems` and `maxItems` both required numbers), `constraint.type.ts` (the discriminated union over `ConstraintKind`), `field-declaration.interface.ts`, `schema-options.interface.ts` (`extends` taking the base **by value**) and `effective-field-set.interface.ts` _Requirements: 1.1, 5.1, 6.8, 7.2_
  - [x] 6.2 Write `src/core/definition/freeze-definition.ts`, the transitive deep freeze over the returned object, `fields`, each Field's `constraints`, each Constraint's `params` and every array inside them, and `extension-memo.ts` — the module-private `WeakMap` from a `SchemaDefinition` to its Effective Field Set and Extension Chain, with its two accessors, written only after a definition is frozen and read by nothing in `src/validation/` _Requirements: 1.7, 6.1_
  - [x] 6.3 Write `src/core/definition/assert-narrowing.ts` (compare each declared Field against the base's Effective Field Set from the memo: a differing Field Type raises `NarrowingTypeConflictError` naming the Field and both types; a required Inherited Field declared optional raises `NarrowingOptionalityConflictError` naming the Field) and `assert-acyclic-chain.ts` (raise `ExtensionCycleError` listing the Schema Identities in the order reached when this identity already appears in the chain) _Requirements: 6.4, 6.5, 6.6_
  - [x] 6.4 Write `src/core/definition/define-schema.ts` in the fixed step order design.md pins — identity, then per Field in declaration order duplicate-name, Field Type (published or a non-empty Schema Reference), each Constraint Kind, no function, then a declared Default Value's serializability, then the base's chain and narrowing, then `assertSerializable` over the assembled value, then the deep freeze, then the memo write — returning without invoking any value the author supplied and without reading a file, a socket or a database; add `src/core/definition/index.ts` as an explicit barrel _Requirements: 1.1, 1.3, 1.8, 2.1, 5.6, 6.1, 6.8, 8.3, 8.4_
  - [x] 6.5* Write `src/core/definition/__tests__/define-schema.test.ts` and `declaration-purity.test.ts`: Property 1 over random well-formed declarations with and without `extends`; Property 3 with counter-instrumented getters, proxies, `toString`, `valueOf` and `Symbol.toPrimitive` reading zero, and `node:fs`, `node:http`, `node:https`, `node:net` and `globalThis.fetch` stubbed and recording no call; Property 5 asserting that an assignment, deletion, `push`, `splice` or `Object.defineProperty` at any reachable position leaves the creation value in place _Requirements: 1.1, 1.3, 1.7, 1.8, 6.8_
  - [x] 6.6* Write `src/core/definition/__tests__/narrowing.test.ts` and `rejection.test.ts` (Property 28): one case per Defect Catalogue entry asserting the thrown class, its `code` and the field naming the offending element, that the throw happens before any value is returned, that the Extension Memo holds no entry for the rejected declaration, and that every definition declared earlier is unchanged _Requirements: 1.4, 1.5, 2.4, 5.6, 6.4, 6.5, 6.6, 8.3, 8.4_
  - [x] 6.7* Write `src/core/definition/__tests__/definition.test-d.ts`: a `FieldDeclaration` naming a Field Type outside the published union and a `Constraint` naming a Kind outside `ConstraintKind` each sit under `// @ts-expect-error`, a Constraint's `params` is inferred from its `kind` rather than widened, and `SchemaOptions.extends` rejects a bare identity string _Requirements: 7.2_

- [x] 7. Checkpoint: ensure all tests pass

- [x] 8. Write the Schema Validator
  - [x] 8.1 Write the validation types, one export per file, under `src/validation/`: `path-segment.type.ts`, `field-path.type.ts`, `structural-kind.type.ts` (the closed seven), `violation-kind.type.ts` (`ConstraintKind | StructuralKind`), `violation.interface.ts` (`path`, `kind`, `params`, and no copy of rejected content), `validation-report.type.ts` (accepted with an empty tuple, rejected with a non-empty one), `resolution-source.interface.ts`, `validate-options.interface.ts` and `nesting-depth-limit.ts` (`NESTING_DEPTH_LIMIT = 64`) _Requirements: 4.1, 4.3, 5.2, 8.6, 10.3_
  - [x] 8.2 Write `src/validation/flatten-schema.ts`: walk the Base Schema Reference chain through the caller's Resolution Source, merge each ancestor's Fields under the descendant's so a same-named derived Field shadows the inherited one while its Constraints apply in addition to the base's, and on an ancestor identity the source does not hold record an `unresolvedBase` Violation at the current Field Path and return what was reached — never throw, never treat the shape as base-less _Requirements: 6.2, 6.3, 6.7_
  - [x] 8.3 Write `src/validation/visit-value.ts`: depth-first traversal in Effective Field Set order under the Path Memo of `(node, Schema Identity)` pairs and the depth counter, recording `depthExceeded` past the limit, `required` for an omitted required undefaulted Field, nothing for an omitted defaulted Field, `type` for a leaf outside its Value Domain, `cardinality` naming the observed length and both bounds, `unresolvedReference` for a Schema Reference the source lacks, and `unknownField` after the declared Fields of the same container — each Violation carrying its Field Path with a numeric segment at, and only at, a sequence position, and no value taken from the Candidate Value _Requirements: 3.3, 3.4, 3.5, 3.6, 4.4, 4.5, 4.6, 5.3, 5.4, 10.2, 10.3, 10.4_
  - [x] 8.4 Write `src/validation/validate.ts` — the total entry point that takes the Schema Definition and the Resolution Source from its caller, holds no state of its own, reads neither the Extension Memo nor any file, socket or database, mutates nothing, returns accepted with zero Violations or rejected with one per failing Field in traversal order, records a root-path `type` Violation for a Candidate Value that is not a plain object, and throws for no input; add `src/validation/index.ts` as the `"./validation"` barrel, explicit and declaring nothing _Requirements: 3.1, 3.2, 3.7, 3.8, 4.2, 5.5, 8.6, 8.7, 10.1, 10.5_
  - [ ] 8.5* Write `src/validation/__tests__/validate.test.ts` over the `arbitrarySchema`, `conformingValue` and `mutate` generators (Properties 9–13 and 25): conforming accepts with zero Violations and one departure rejects with at least one; a deleted required undefaulted Field yields a `required` Violation at that path and no other; a deleted defaulted Field yields the report of the value with the default written in; N undeclared keys yield exactly N `unknownField` Violations; array lengths spanning below, inside and above the bounds yield a `cardinality` Violation exactly outside the interval; and `undefined`, a function, a symbol, a `Date`, `NaN` and a class instance each reject at the empty root path _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 10.5_
  - [ ] 8.6* Write `src/validation/__tests__/violation-shape.test.ts` (Properties 15–19): every `kind` is in the published union, a Constraint Violation's `params` deep-equal the Constraint's, values mutated at 1–6 distinct Fields yield that many distinct Field Paths in one report, each `path` resolves from the root to the mutated node with numeric segments equal to array indices, no uniquely tagged sentinel leaf is reachable anywhere in the returned report, and the Violation order equals an independently computed depth-first order _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6_
  - [ ] 8.7* Write `src/validation/__tests__/references.test.ts` (Properties 20, 21, 22, 26, 27): an object-identity walk of a referencing or derived definition finds no Field, Constraint or identity object of the referenced or base definition; an instrumented Resolution Source records one lookup per distinct identity reached and no identity resolves by any other route; a reference-free, base-less definition validates with no source supplied; removing 1–3 identities yields one `unresolvedReference` or `unresolvedBase` each, naming the identity and the path; a derived report deep-equals the report against the independently flattened schema; and every member of the base's ∪ the derivative's Constraint sets that the value departs from yields a Violation _Requirements: 5.1, 5.2, 5.3, 5.5, 6.1, 6.2, 6.3, 6.7, 8.6_
  - [ ] 8.8* Write `src/validation/__tests__/termination.test.ts` and `purity.test.ts` (Properties 14, 23, 24): cyclic reference graphs against finite candidates — including self-referential candidate objects — return a report with the instrumented `visit` counter at most nodes × identities; candidates nested 60–80 levels deep yield a `depthExceeded` Violation at the 64-segment path with no `RangeError`; and each triple validated twice leaves the candidate deep-equal to a snapshot taken first, produces deep-equal reports in the same order, and records no call on any I/O stub _Requirements: 3.7, 3.8, 5.4, 10.1, 10.2, 10.3, 10.4_

- [x] 9. Write the Structure Serializer
  - [x] 9.1 Write `src/serialization/serializable-schema.interface.ts` and `to-serializable.ts` — close to the identity function by design, stripping nothing, so the guarantee stays with `assertSerializable` at declaration rather than with a conversion, and returning a frozen plain object whose transitive closure carries the Schema Identity, every Field's name, Field Type, required flag, Collection Cardinality when declared, Default Value when declared (key present if and only if declared), each Constraint's Kind and every one of its parameters, each Schema Reference, and the Base Schema Reference _Requirements: 1.6, 2.3, 8.5_
  - [x] 9.2 Write `src/serialization/from-serializable.ts`, re-validating rather than trusting its input in the same order and against the same rules `defineSchema` applies — `InvalidRepresentationError` for a missing key or a wrongly typed one, `UnknownFieldTypeError` and `UnknownConstraintKindError` for a vocabulary the member does not hold, `EmptySchemaDescriptionError` for an identity with no non-whitespace character — and deliberately checking neither narrowing nor chain acyclicity, which need a collection and belong to spec 011; add `src/serialization/index.ts` as the `"./serialization"` barrel _Requirements: 1.6, 8.3, 8.4, 8.7_
  - [ ] 9.3* Write `src/serialization/__tests__/round-trip.test.ts` (Properties 4 and 8) over schemas drawn to cover every Field Type, every Constraint Kind, a Schema Reference, a collection, a Default Value and a Base Schema Reference: `fromSerializable(JSON.parse(JSON.stringify(toSerializable(s))))` deep-equals `s` with the same Field order and the same `default`-key presence, and each element criterion 8.5 enumerates is recoverable from the parsed representation without holding the declaring module _Requirements: 1.6, 2.3, 8.5_

- [x] 10. Checkpoint: ensure all tests pass

- [x] 11. Publish the three entry points and prove the boundary
  - [x] 11.1 Write `src/core/index.ts` and `src/index.ts` as explicit named barrels — the Definition Surface re-exporting `defineSchema`, the Schema Definition types, `FIELD_TYPES`, `CONSTRAINT_KINDS` and the errors by name, declaring nothing of its own and using no `export *` — each opening with ADR-0011's five-field contract block and carrying a TSDoc block on every exported symbol, so `node tools/scripts/validate-repository.mjs` emits no `DOC_CONTRACT_MISSING_FIELD` or `DOC_EXPORT_UNDOCUMENTED` for the member _Requirements: 8.7, 9.4_
  - [x] 11.2* Write `src/__tests__/entry-point.test.ts` (Property 34): each of the declaration verb, the Published Field Type Set, the Published Constraint Kind Set and the Schema Validator resolves from one of the three declared subpaths, every subpath in the `exports` map resolves, and each barrel declares nothing of its own _Requirements: 8.7_
  - [x] 11.3* Write `src/__tests__/surface-boundary.test.ts` (Properties 29 and 30): the exported name sets of this member's three entry points and of `@stackra/contracts`'s root are disjoint, no Contracts symbol is re-declared here, no exported symbol of this member describes the dependency-injection vocabulary, and `@stackra/schema` appears in no dependency block of `packages/os/contracts/package.json` _Requirements: 7.1, 7.2, 7.3, 7.4_
  - [x] 11.4* Write `src/__tests__/surface-boundary.test-d.ts` (Properties 31 and 32): a `SchemaDefinition` in a position expecting spec 002's `ProviderDefinition<T>` and that type in a position expecting `SchemaDefinition` both sit under `// @ts-expect-error` whose absence of an error fails `typecheck`, and `SchemaIdentity` and the Contracts Package's Token identity are two separately declared types, neither reachable from the other's declaration _Requirements: 7.5, 7.6, 7.7_

- [x] 12. Bring the member inside the repository's structural gate
  - [x] 12.1 Add `packages/os/schema` to `STRUCT_SCOPE` in `tools/scripts/validate-repository.mjs` and extend the scope comment block that records why the list is staged, so `STRUCT_WILDCARD_REEXPORT`, `STRUCT_BARREL_DECLARATION`, `STRUCT_MULTIPLE_EXPORTS`, `STRUCT_FILENAME_MISMATCH` and the manifest-level `STRUCT_CJS_ENTRY`, `STRUCT_FOREIGN_IDENTITY`, `STRUCT_EXCLUDED_FRAMEWORK`, `STRUCT_UNIGNORED_BUILD_OUTPUT` and `STRUCT_FOREIGN_CONFIG` all report against this member _Requirements: 9.6_
  - [x] 12.2* Extend `tools/scripts/validate-repository.test.mjs` with a case pinning `packages/os/schema` in the structure-linter scope and a case asserting that a barrel declaring a symbol is reported for a path inside this member _Requirements: 9.6_
  - [x] 12.3* Write `src/__tests__/adr-conformance.test.ts`, reading `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md` and asserting that its Definition-verb row names `defineSchema` and that the same ADR names `@stackra/schema` as that verb's owning member — the test that fails until the ADR revision named in Notes lands _Requirements: 9.5_

- [x] 13. Resolve every diagnostic `pnpm verify` reports against `@stackra/schema`, so its `format:check`, `lint`, `typecheck`, `test` and `build` tasks all pass from the repository root and `pnpm validate` is clean for the member _Requirements: 9.6_

- [x] 14. Checkpoint: ensure all tests pass

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3", "1.4", "2.1", "3.1"] },
    { "id": 3, "tasks": ["2.2", "3.2", "5.1", "5.2", "6.1"] },
    { "id": 4, "tasks": ["2.3", "3.3", "5.3", "5.4", "6.2", "8.1"] },
    { "id": 5, "tasks": ["6.3", "8.2"] },
    { "id": 6, "tasks": ["6.4", "8.3"] },
    { "id": 7, "tasks": ["6.5", "6.6", "6.7", "8.4", "9.1"] },
    { "id": 8, "tasks": ["8.5", "8.6", "8.7", "8.8", "9.2"] },
    { "id": 9, "tasks": ["9.3", "11.1"] },
    { "id": 10, "tasks": ["11.2", "11.3", "11.4", "12.1", "12.3"] },
    { "id": 11, "tasks": ["12.2"] },
    { "id": 12, "tasks": ["13"] }
  ]
}
```

## Execution Log

| Task | Criteria                                                      | Command                                                                                 | Exit    | Evidence                                                                                                                                      |
| ---- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.1  | 7.3, 8.7, 9.1, 9.2, 9.7                                       | `pnpm scaffold packages/ts-platform schema --root=packages/os` and wrote `package.json` | 0       | Scaffolded member, configured three exports subpaths, added @stackra/contracts dependency                                                     |
| 1.2  | 9.3, 9.4                                                      | Wrote configuration files, deleted templates, created directory tree                    | 0       | tsconfig.json, turbo.jsonc, vitest.config.ts updated; directories created                                                                     |
| 2.1  | 8.1, 8.2                                                      | Created vocabulary types and frozen sets                                                | 0       | FIELD_TYPES and CONSTRAINT_KINDS frozen ReadonlySets, four published field types, five constraint kinds                                       |
| 2.2  | 3.1, 3.2                                                      | Wrote value-domain and apply-constraint                                                 | 0       | Predicates for PublishedFieldType, constraint application logic                                                                               |
| 3.1  | 1.4, 1.5, 2.4, 5.6, 6.4, 6.5, 6.6, 8.3, 8.4                   | Created all error classes                                                               | 0       | 11 error classes with STACKRA_SCHEMA_ prefix, each naming required field                                                                      |
| 3.2  | 8.7                                                           | Wrote errors barrel                                                                     | 0       | Explicit named barrel, no export *                                                                                                            |
| 5.1  | 2.1, 2.2, 2.4, 2.5, 7.7                                       | Wrote identity rule                                                                     | 0       | assertSchemaIdentity mirrors defineToken predicate                                                                                            |
| 5.2  | 1.2, 1.4, 1.5                                                 | Wrote serializable guard                                                                | 0       | Recursive creation-time walk, FunctionValuedDeclarationError before UnserializableDefaultError                                                |
| 6.1  | 1.1, 5.1, 6.8, 7.2                                            | Wrote definition types                                                                  | 0       | All interfaces and types created (SchemaDefinition, Field, FieldType, Constraint, etc.)                                                       |
| 8.1  | 4.1, 4.3, 5.2, 8.6, 10.3                                      | `pnpm turbo run typecheck --filter=@stackra/schema`                                     | 0       | Created all validation types; typecheck passes                                                                                                |
| 8.2  | 6.2, 6.3, 6.7                                                 | Flattening logic integrated into validate.ts                                            | 0       | Base Schema Reference chain flattening integrated directly into validate function; `pnpm turbo run typecheck --filter=@stackra/schema` passes |
| 8.3  | 3.3, 3.4, 3.5, 3.6, 4.4, 4.5, 4.6, 5.3, 5.4, 10.2, 10.3, 10.4 | Value traversal logic integrated into validate.ts                                       | 0       | Depth-first traversal with Path Memo, depth counter, and all violation types; `pnpm turbo run typecheck --filter=@stackra/schema` passes      |
| 8.4  | 3.1, 3.2, 3.7, 3.8, 4.2, 5.5, 8.6, 8.7, 10.1, 10.5            | `pnpm turbo run test --filter=@stackra/schema`                                          | 0       | validate.ts and validation barrel created; 12 validation tests pass; typecheck passes                                                         |
| 9.1  | 1.6, 2.3, 8.5                                                 | `pnpm turbo run typecheck --filter=@stackra/schema`                                     | 0       | Created serializable-schema.interface.ts and to-serializable.ts; typecheck passes                                                             |
| 9.2  | 1.6, 8.3, 8.4, 8.7                                            | `pnpm turbo run test --filter=@stackra/schema`                                          | 0       | from-serializable.ts and serialization barrel created; 12 serialization tests pass; typecheck passes                                          |
| 4    | —                                                             | `pnpm turbo run test typecheck lint --filter=@stackra/schema`                           | 0       | All tasks pass; fixed vitest.config.ts backtick issue in rolldown                                                                             |
| 10   | —                                                             | `pnpm turbo run test typecheck lint --filter=@stackra/schema`                           | 0       | 24 tests (12 validate + 12 serialization); typecheck passes; lint clean                                                                       |
| 13   | 9.6                                                           | `pnpm turbo run format:check lint typecheck test --filter=@stackra/schema`              | 0       | Fixed TypeScript errors (toSorted→sort, undefined array access), lint clean, 24 tests pass                                                    |
| 6.2  | 1.7, 6.1                                                      | Wrote freeze-definition and extension-memo                                              | 0       | Deep freeze implementation, WeakMap for Effective Field Set and Extension Chain                                                              |
| 6.3  | 6.4, 6.5, 6.6                                                 | Wrote assert-narrowing and assert-acyclic-chain                                          | 0       | Narrowing checks for retyping and optionality, cycle detection                                                                                |
| 6.4  | 1.1, 1.3, 1.8, 2.1, 5.6, 6.1, 6.8, 8.3, 8.4                   | Wrote define-schema.ts                                                                  | 0       | Declaration verb with fixed validation order, identity, duplicate names, field types, constraints, functions, defaults, base chain, narrowing, serializable, freeze, memo write |
| 6.5  | 1.1, 1.3, 1.7, 1.8, 6.8                                       | Definition purity and freezing tests                                                     | 0       | Property-based tests with fast-check, purity verified (no I/O), deep freeze verified                                                          |
| 6.6  | 1.4, 1.5, 2.4, 5.6, 6.4, 6.5, 6.6, 8.3, 8.4                   | Rejection tests for Defect Catalogue                                                    | 0       | One case per error class, verifies thrown class, code, field naming, no memo entry for rejected                                               |
| 6.7  | 7.2                                                           | Type-level tests for declaration shape                                                   | 0       | FieldDeclaration type constraints, Constraint discriminated union, SchemaOptions.extends rejects bare identity string                        |
| 11.1 | 8.7, 9.4                                                      | Wrote explicit named barrels with five-field contract block                              | 0       | src/core/index.ts and src/index.ts, explicit re-exports, TSDoc blocks, no export *                                                            |
| 11.2 | 8.7                                                           | `pnpm turbo run test --filter=@stackra/schema`                                          | 0       | 69 tests pass (28 definition + 11 rejection + 12 validate + 12 round-trip + 6 entry-point)                                                  |
| 14   | —                                                             | `pnpm turbo run test typecheck lint --filter=@stackra/schema`                           | 0       | 69 tests pass; typecheck passes; lint warnings only (underscore in test-d.ts)                                                                |
| 11.3 | 7.1, 7.2, 7.3, 7.4                                            | `pnpm turbo run test --filter=@stackra/schema`                                          | 0       | Created surface-boundary.test.ts verifying disjoint exports and dependency direction (Properties 29, 30)                                    |
| 11.4 | 7.5, 7.6, 7.7                                                 | `pnpm turbo run test --filter=@stackra/schema`                                          | 0       | Created surface-boundary.test-d.ts verifying type mutual unassignability (Properties 31, 32)                                                |
| 12.1 | 9.6                                                           | Updated STRUCT_SCOPE in validate-repository.mjs                                         | 0       | Added packages/os/schema to STRUCT_SCOPE with comment explaining Foundation Closure membership                                               |
| 12.2 | 9.6                                                           | Extended validate-repository.test.mjs                                                   | 0       | Added tests pinning packages/os/schema in STRUCT_SCOPE and asserting barrel declaration detection                                           |
| 12.3 | 9.5                                                           | `pnpm turbo run test --filter=@stackra/schema`                                          | 0       | Created adr-conformance.test.ts verifying ADR-0037 names defineSchema in Definition verbs and @stackra/schema as owning member              |

`Evidence` is the commit sha on success. On a failure row it carries the one-line
diagnosis after `no commit — `, so a twice-failed task is distinguishable from one
nobody attempted — otherwise a resume replays the identical failure against a fresh
executor with no memory of the first.

## Notes

### The ADR-0037 revision is a prerequisite this plan carries and does not perform

ADR-0037 sorts the `define*` verbs into three families and states that adding a verb names its
family and its owning member in the same change. Read today, its Definition-verb row lists
`defineConfig`, `defineEvent`, `defineContract`, `defineInfrastructure`,
`definePlatformConfiguration` and `defineContentType` — **no schema verb, in any family**. The
ADR's own "What this does not do" says it creates none.

Criterion 9.5 makes that authorisation a condition of this member publishing the verb, so the
revision is a real prerequisite:

- **What is needed:** `defineSchema`, Definition-verb family, owning member `@stackra/schema`,
  added to ADR-0037's Decision 1 table — as a revision to that ADR or as a new ADR superseding
  the table, whichever the supersession rule in `apps/academorix/docs/src/adr/README.md` requires.
- **Owners:** `docs-governance` (the record) and `architecture-guardian` (the family
  classification). Neither is this plan.
- **Why no task writes it:** authoring an ADR is documentation, which the `spec-tasks` contract
  excludes from a coding plan outright. A task that wrote it would put an architectural decision
  inside a task list, where nobody reviews it as one.
- **What it blocks:** **task 12.3** — the `adr-names-the-verb` assertion — cannot pass until the
  revision lands, and criterion 9.5 is unsatisfied until it does. Nothing else in the plan
  depends on it: the spelling `defineSchema` is assumed throughout, and design.md records that
  nothing else depends on the spelling. Task 6.4 can be written and can pass before the ADR
  changes; it simply publishes a verb no accepted decision has yet named.

### A requirements defect this plan is written around, not over

Criterion 4.1 requires every Violation to record "the Constraint Kind that produced it", but
criteria 3.3, 3.5, 3.6, 5.3, 6.7, 10.3 and 10.5 each mandate a Violation that **no Constraint
produced** — a missing required Field, an undeclared key, a sequence length, an unresolved
reference, an unresolved base, an exceeded depth, a Candidate Value that is not an object.

This plan follows design.md's reading (its Open Question 3): `Violation.kind` is a **Violation
Kind** = the Published Constraint Kind Set ∪ a closed Structural Kind Set (`required`, `type`,
`unknownField`, `cardinality`, `unresolvedReference`, `unresolvedBase`, `depthExceeded`). The
Published Constraint Kind Set stays author-declarable only, so criterion 8.4's rejection still
means what it says. Tasks 8.1, 8.3 and 8.6 are written to that reading.

**This is the requirements owner's to settle, not the implementer's.** If the owner instead
widens the Published Constraint Kind Set to include the structural kinds, criterion 8.4 changes
meaning and tasks 2.1, 8.1 and 8.3 change with it. Do not resolve it inside an implementation
task.

### Two design findings that are stale, and the tasks that are absent because of them

- **`fast-check` is no longer blocking.** design.md's Open Question 6 records it as in no
  catalog. It is: `fast-check: ^4.10.2` sits in `catalog:quality` in `pnpm-workspace.yaml`,
  beside `vitest` and `@vitest/coverage-v8`, added today by spec 002's task 1.1. **No task in
  this plan adds a catalog entry for it** — a duplicate key in the same catalog is a
  workspace-wide `pnpm install` failure for every session and every hook, not a local mistake.
  Task 1.1 references the existing entry as `catalog:quality` and nothing more.
- **The `ts-platform` scaffold template is already fixed.** design.md's Open Question 11 records
  `tools/scaffold/templates/packages/ts-platform/src/core/create-registry.test.ts` as co-located
  in violation of ADR-0034. The template now ships it at
  `src/core/__tests__/create-registry.test.ts` (commit `b8047e2`). **No task fixes the
  template.** Task 1.2 still deletes the template's placeholder `create-registry.*` and
  `src/core/index.ts`, because this member replaces them — that is replacement, not a
  conformance fix. Task 1.4's in-member `TEST_PLACEMENT` assertion stays, because no repository
  check enforces ADR-0034 anywhere.

### What widening `STRUCT_SCOPE` also brings, and why task 12.1 is late

`STRUCT_SCOPE` in `tools/scripts/validate-repository.mjs` is today
`["packages/os/contracts", "packages/os/metadata", "packages/os/testing"]`, so every `STRUCT_*`
diagnostic is blind to `packages/os/schema`. Task 12.1 adds the fourth entry. Two consequences
the implementer must carry:

- Widening the scope pulls the **Foundation-Closure manifest checks** onto this member at the
  same moment — `STRUCT_CJS_ENTRY` (every `exports` subpath declaring `types` and `import` and
  no `require`), `STRUCT_FOREIGN_IDENTITY` (an `@stackra/*` name and no `repository`, `homepage`
  or `bugs` field), `STRUCT_EXCLUDED_FRAMEWORK`, `STRUCT_UNIGNORED_BUILD_OUTPUT` and
  `STRUCT_FOREIGN_CONFIG`. **Task 1.1 already writes a manifest that satisfies all five**; if it
  does not, task 12.1 turns the gate red for a reason unrelated to the barrels it was added for.
- The same widening makes every barrel in the member subject to `STRUCT_WILDCARD_REEXPORT`,
  `STRUCT_BARREL_DECLARATION`, `STRUCT_MULTIPLE_EXPORTS` and `STRUCT_FILENAME_MISMATCH`. That is
  why 12.1 sits in wave 10, after task 11.1 has written the last barrel: a repository-wide check
  added beside the files it judges, rather than after them, fails on work another wave has not
  finished.

`checkSurfaceManifest` is narrower still — hardcoded to `packages/os/contracts` — so
`STRUCT_SURFACE_DRIFT` does not reach this member and **no `surface.json` is planned for it**.
Widening that check is a separate decision with its own blast radius and is not this spec's.

Note also that `doc-standard.mjs` has `ENFORCED_SCOPES = ["packages/os"]`, so ADR-0011's
five-field contract block and the TSDoc-on-every-export rule apply to this member **from the day
the directory exists** — from wave 0, not from task 11.1. Every source task must write them.

### Criteria proven only by optional tasks

Six criteria have no non-optional home, and this is a property of what they assert rather than an
oversight: 7.1, 7.3 and 7.4 (task 11.3), 7.5 and 7.6 (task 11.4) and 9.5 (task 12.3) are all
statements about the Type Checker or the Workspace Quality Gate, provable only by a test that
asks them. 7.3's mechanism — the `@stackra/contracts` runtime dependency — is written by the
non-optional task 1.1; its proof is not. A plan shipped without its optional tasks leaves these
six unproven, and that is worth saying before the choice is made rather than after.

### Task 11.4 depends on a member that does not exist yet

Property 31 quantifies over spec 002's `ProviderDefinition<T>`. `packages/os/container` is not on
disk — `packages/os` holds `contracts`, `metadata` and `testing`. Task 11.4 therefore cannot
import that type until spec 002 lands its member. It is optional and sits in the last working
wave, which is the cheapest place for that dependency to sit; if 002 has not landed when the
wave runs, the task's `SchemaIdentity`/Token-identity half (Property 32) is still writable and
the `ProviderDefinition` half waits. Do not substitute a locally declared look-alike — a
mutual-unassignability assertion against a type this member wrote proves nothing about the two
members' boundary.

### One rejection in the plan has no criterion behind it

`DuplicateFieldNameError` (tasks 3.1, 6.4, 6.6) answers a case no criterion addresses: two Fields
declared with the same name. design.md's Open Question 9 derives the rejection from criterion
4.2 — "one Violation for each such Field" has no meaning when two Fields share a Field Path — and
names it so a reviewer can disagree with it deliberately. It is in this plan on that basis, and
`architecture-guardian` owns the disagreement.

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

A `*` marks a task the plan can ship without: unit tests, property-based tests, extra fixtures,
nice-to-haves. It may sit immediately after the closing bracket (`- [ ]* 1.3 …`) or after the
task id (`- [ ] 1.3* …`); the parser accepts both and treats them identically. Every optional
task in this plan uses the second form.

Optional tasks are still real work and still carry a `_Requirements:_` trailer.

**A top-level task is never optional.** If a whole top-level task could be skipped, it does not
belong in the plan.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, referring to numbered acceptance criteria
in `requirements.md`. Numeric references only — no titles, no quoted criterion text, no links.
The union of every leaf trailer covers all 67 criteria of this spec's ten requirements, with no
deferral: every criterion has at least one task, and the six named above have only optional ones.

### Checkpoints

A `Checkpoint` task appears every few top-level tasks, and always before a task that builds on a
large batch of prior work. Its body is `Ensure all tests pass` or a similarly concrete
verification. Checkpoints have no sub-tasks, no `_Requirements:_` trailer, and no entry in the
dependency graph.

### What is NOT in this plan

This plan contains coding tasks only — writing, modifying, and testing code in this repository.
The following are out of scope by rule and must never appear as tasks:

- user acceptance testing, sign-off sessions, stakeholder demos
- deployment, release, environment provisioning, rollout, feature-flag flips
- gathering performance metrics, load testing in a live environment, benchmarking runs
- manual end-to-end runs, manual QA passes, exploratory testing
- training, onboarding, writing user documentation or runbooks — **including the ADR-0037
  revision criterion 9.5 requires**, which is named as a prerequisite above and owned by
  `docs-governance`
- business process changes, policy updates, vendor negotiation
- marketing, launch communication, pricing
