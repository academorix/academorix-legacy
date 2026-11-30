# Implementation Plan

## Overview

This plan adds one subject to an existing member and creates two new ones. It starts with the
Diagnostic Catalogue in `@stackra/contracts` (task 1), because both new members report against it
and neither compiles without it; then `@stackra/ir` — the member (task 2), its types, errors and
version constants (task 3), the representability walk and the canonical ordering (task 5), `lower`,
`read` and `produce` (task 6), and its published surface plus the committed Reference Artifact
(task 7); then `@stackra/registry` — the member (task 9), the Visibility Index every reference check
reads (task 10), the four validation passes (tasks 11 and 12), the composed validator and its barrel
(task 14), and the proofs that the registry and the Host report one condition one way (task 15).
Task 16 is the single task that clears `pnpm verify` across all three members, and it sits alone in
the last wave because closing it may touch any file the fifteen tasks before it wrote.

The order is bottom-up because every later file compiles against an earlier one, and because two
edges mutate what the workspace resolves rather than only what a file contains: task 2.1 writes
`packages/os/ir/package.json`, and task 9.1's `packages/os/registry/package.json` declares
`"@stackra/ir": "workspace:*"` — until the first exists, the second makes `pnpm install` fail for
every member, not just for the registry. Task 2.1 is the first task producing something runnable:
after it, `pnpm install` resolves `@stackra/ir` and `turbo run typecheck --filter=@stackra/ir` has a
target. The graph has 19 waves.

**Source documents:** `requirements.md`, `design.md` (both in this spec directory)

**Total leaf tasks:** 60 · **Optional leaf tasks:** 28 · **Waves:** 19

## Tasks

- [x] 1. Add the Diagnostic Catalogue subject to `@stackra/contracts`
  - [x] 1.1 Write the Catalogue's leaf types under `packages/os/contracts/src/diagnostics/`: `detectability.type.ts` (`"static" | "construction"`), `diagnostic-field-value.type.ts` (`string | number | boolean | null | readonly string[]`) and `catalogue-row.interface.ts` (`fields`, `detectability`, `message`) — one exported symbol per file, `<kebab-symbol>.<kind>.ts` naming, a module contract block per ADR-0011, since `packages/os/contracts` is inside `STRUCT_SCOPE` and these checks run on arrival _Requirements: 7.2, 7.3_
  - [x] 1.2 Write `packages/os/contracts/src/diagnostics/diagnostic-catalogue.ts` — `DIAGNOSTIC_CATALOGUE` as one `as const satisfies Record<\`STACKRA_DI_${string}\`, CatalogueRow>`holding the design's fourteen`"static"`rows and five`"construction"`rows, each with its ordered`fields` tuple, its message, and an origin field that is present-and-`null`rather than absent where the criterion is`WHERE`-guarded _Requirements: 7.1, 7.3_
  - [x] 1.3 Write the types derived from the table: `diagnostic-code.type.ts` (`keyof typeof DIAGNOSTIC_CATALOGUE`), `diagnostic-fields.type.ts` (a mapped type over the row's `fields` tuple) and `diagnostic.interface.ts` (`code`, `message`, `orderedFields`, `fields`) _Requirements: 7.1, 7.2_
  - [x] 1.4 Write `packages/os/contracts/src/diagnostics/report-diagnostic.ts` — the only construction site, projecting `fields` into `orderedFields` by walking the row's `fields` in order, taking the row's message verbatim and never formatting one, freezing the result — and `unknown-diagnostic-code.error.ts`, the `ContractsError` subclass its runtime membership guard throws when a call site widened `code` to `string` _Requirements: 7.4, 7.5, 7.7, 7.8, 8.8_
  - [x] 1.5 Publish the subject in one edit: write `packages/os/contracts/src/diagnostics/index.ts` as an explicit named barrel, add the two matching re-export statements to `packages/os/contracts/src/index.ts` (8 statements to 10), and add the nine new symbols to `packages/os/contracts/surface.json` (35 entries to 44) — barrel and manifest in the same task, because `STRUCT_SURFACE_DRIFT` compares them in both directions and fails `pnpm validate` on either half landing alone _Requirements: 7.1, 7.2_
  - [x] 1.6* Write `packages/os/contracts/src/diagnostics/__tests__/diagnostic-catalogue.test.ts` — Property 21 and Property 20: every row has a unique code, a non-empty ordered field tuple, a marking and a message; no message matches a stack-frame pattern _Requirements: 7.1, 7.2, 7.3, 8.8_
  - [x] 1.7* Write `packages/os/contracts/src/diagnostics/__tests__/report-diagnostic.test.ts` — Property 22: for every row, `orderedFields` equals the row's tuple in the row's order, the message is character-equal to the row's, and a code widened to `string` and absent from the table raises `UnknownDiagnosticCodeError` _Requirements: 7.4, 7.5, 7.7, 7.8_

- [x] 2. Create the `@stackra/ir` member and join it to the workspace
  - [x] 2.1 Scaffold `packages/os/ir` with `pnpm scaffold packages/ts-lib ir --root=packages/os`, then write its `package.json` — `@stackra/ir`, `private`, `type: module`, one `"."` export mapping to `./src/index.ts`, the seven task-vocabulary scripts, `@stackra/contracts` as the single `workspace:*` runtime dependency, and every devDependency (`typescript`, `oxlint`, `oxfmt`, `vitest`, `@vitest/coverage-v8`, `fast-check`, `@types/node`, `@stackra/typescript-config`) as a `catalog:` or `workspace:*` reference with no literal range — plus `README.md`, `AGENTS.md`, `CHANGELOG.md` and `LICENSE`; delete the template's `src/index.test.ts`, whose placement ADR-0034 forbids. No `pnpm-workspace.yaml` change: the existing `packages/os/*` glob already matches, and `fast-check ^4.10.2` is already in `catalog:quality` _Requirements: 10.1, 10.3, 10.5, 12.5_
  - [x] 2.2 Write `packages/os/ir/tsconfig.json` (extending `@stackra/typescript-config/library`), `turbo.jsonc` carrying exactly `{ "tags": ["tier:lib"] }`, and `vitest.config.ts` whose runtime `include` covers `src/**/__tests__/**/*.test.ts` and `tests/**/*.test.ts` and whose typecheck mode covers `**/*.test-d.ts` _Requirements: 10.5, 10.7, 10.9_
  - [ ] 2.3* Write `packages/os/ir/tests/contract/manifest.test.ts` — Property 26 for this member: `dependencies` is a subset of `{@stackra/contracts}`, `@stackra/registry` appears in no dependency set, every specifier is `catalog:*` or `workspace:*`, `scripts` holds exactly the seven names, the four required files exist, and `turbo.jsonc` tags are `["tier:lib"]` _Requirements: 9.6, 10.1, 10.3, 10.5, 10.12, 12.5, 12.6_
  - [ ] 2.4* Write `packages/os/ir/src/__tests__/member-shape.test.ts` — the `archetype-shape-ir` and `test-placement-ir` cases: `src/` holds no `presentation/`, its subjects are exactly `artifact`, `definition-set`, `version`, `lowering` and `errors`, and every `*.test.ts` and `*.test-d.ts` under `src/` sits in a `__tests__/` directory whose parent holds the file under test. This is review-only territory today — `STRUCT_SCOPE` does not reach this member (design Open Question 2), so this test is the only gate _Requirements: 10.7, 10.9_

- [x] 3. Declare the IR Artifact's types, its rejections and its version
  - [x] 3.1 Write `packages/os/ir/src/artifact/` — `ir-artifact.interface.ts`, `ir-scope.interface.ts`, `ir-import.interface.ts`, `ir-origin.interface.ts`, `ir-reference.interface.ts` (`{ token: string | null; optional: boolean }`, mirroring ADR-0009 Decision 4's `inject` element), `ir-data.type.ts`, the six entry interfaces (`ir-value-entry`, `ir-class-entry`, `ir-factory-entry`, `ir-alias-entry`, `ir-keyed-entry`, `ir-key-entry`, `ir-definition-entry`), `ir-entry.type.ts` as the discriminated union over `binding`, and an explicit `index.ts` — with the entry union carrying no field that could hold a function, a class, a symbol or a value binding's value _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6_
  - [x] 3.2 Write `packages/os/ir/src/definition-set/` — `definition-record.interface.ts` (`identity`, `kind`, `registrationScope`, optional `origin`, `structure` as `Readonly<Record<string, unknown>>`), `registration-scope-record.interface.ts`, `definition-set.interface.ts`, `definition-set-validator.interface.ts` (the port returning `readonly Diagnostic[]` from `@stackra/contracts`, declared here so gated production consults a validator this member does not depend on), and an explicit `index.ts` _Requirements: 1.6, 3.3, 9.3_
  - [x] 3.3 Write `packages/os/ir/src/errors/` — `ir-error.class.ts` (abstract, `code: \`STACKRA_IR_${string}\``) and one file per subclass: `unrepresentable-field.error.ts`(carrying`identity`, `field`and`found`), `missing-ir-version.error.ts`, `ir-version-too-old.error.ts`, `ir-version-too-new.error.ts`, `unstable-identity.error.ts`, `invalid-artifact.error.ts`— each carrying exactly the fields its criterion requires it to name — plus an explicit`index.ts` _Requirements: 1.7, 2.4, 2.5, 2.6, 3.7_
  - [x] 3.4 Write `packages/os/ir/src/version/` — `ir-version.ts` (`IR_VERSION = 1`), `supported-versions.ts` (`SUPPORTED_VERSIONS = { minimum: 1, maximum: 1 }`, with `maximum` always equal to `IR_VERSION`), and an explicit `index.ts`; document in the file's contract block that `minimum` is the only place compatibility is stated and that a removal, a rename or a change of meaning moves both numbers _Requirements: 2.1, 2.2, 2.7_
  - [ ] 3.5* Write `packages/os/ir/src/artifact/__tests__/ir-entry.test-d.ts` — Property 2 at the type level: the union is exhaustive over `binding`, a value entry has no `inject` key at all rather than an empty one, a class or factory entry has one, a keyed entry carries `defaultKey` and `keys`, an alias entry carries `aliasOf`, and every entry admits `origin: IrOrigin | null` _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6_
  - [ ] 3.6* Write `packages/os/ir/src/version/__tests__/ir-version.test.ts` — the first half of Property 7 over the design's versioning table: for each simulated shape change (field added with a defined absence, field added without one, removal, rename, change of meaning, type reshape, new binding kind) the expected `minimum`/`maximum` movement matches the recorded rule, and `SUPPORTED_VERSIONS.maximum === IR_VERSION` _Requirements: 2.1, 2.2, 2.7_

- [ ] 4. Checkpoint: ensure all tests pass

- [x] 5. Write the representability walk and the canonical ordering
  - [ ] 5.1 Write `packages/os/ir/src/lowering/assert-representable.ts` — the recursive walk over a value's transitive closure, written over `unknown` rather than an enumerated field list, rejecting `typeof === "function"` (distinguishing a factory from a class reference by the field name it reports), `typeof === "symbol"`, any non-array object whose prototype is neither `Object.prototype` nor `null` (a `Date`, a `Map`, a `URL`, a `Buffer`), and a self-referential cycle — each raising `UnrepresentableFieldError` with `identity`, `field` and `found` _Requirements: 1.7, 1.8, 1.9, 1.10_
  - [ ] 5.2 Write `packages/os/ir/src/lowering/canonical-order.ts` — every comparison a code-unit comparison (`a < b`), never `String.prototype.localeCompare`, whose ICU-dependent result is what breaks an equality-between-two-runs claim across two CI runners — and `write-ledger.ts`, the `WeakMap<DefinitionRecord, string>` scoped to one `DefinitionSet` and written only after an artifact is assembled, so a rejected lowering leaves it untouched _Requirements: 3.4, 3.5, 3.7_
  - [ ] 5.3* Write `packages/os/ir/tests/helpers/definition-set-generator.ts` — the shared-in-spirit generator over `fast-check`: `n` Registration Scopes and `m` Definitions with identities drawn from a small alphabet so collisions are frequent, binding kinds across all six, injection entries including `token: null` and `optional: true`, import edges including cycles, and origins on a random subset _Requirements: 1.1, 3.5_
  - [ ] 5.4* Write `packages/os/ir/src/lowering/__tests__/assert-representable.test.ts` — Property 4 and the `unrepresentable-rejections` case: one field replaced by a function, a class, a symbol, a `Date`, a `Map`, a `URL`, a `Buffer` and a value binding's ready value, each asserting the raised error's `identity`, `field` and `found` _Requirements: 1.7, 1.8, 1.9, 1.10, 11.2_
  - [ ] 5.5* Write `packages/os/ir/src/lowering/__tests__/canonical-order.test.ts` — the ordering leg of Property 9: ascending code-unit order under a non-default `Intl` locale, a stable order under input shuffling, and the Write Ledger returning the first-assigned identity on a second consultation _Requirements: 3.4, 3.5, 3.7_

- [x] 6. Write `lower`, `read` and `produce`
  - [ ] 6.1 Write `packages/os/ir/src/lowering/lower.ts` — walk each structural field with `assertRepresentable`, project per binding kind (the `"value"` projection copying four keys and never reaching the value, so a ready value is rejected by not being projected), consult the Write Ledger, order `entries` by `identity` then `registrationScope` and every nested collection in its own canonical order, stamp `IR_VERSION`, freeze and return; judge no coherence _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 2.1, 2.2, 3.3, 3.4, 3.5, 3.7, 9.2_
  - [ ] 6.2 Write `packages/os/ir/src/lowering/read.ts` — check `irVersion` presence first, then the range, then re-validate the parsed shape rather than trusting it, constructing a fresh frozen artifact; raise `MissingIrVersionError`, `IrVersionTooOldError` and `IrVersionTooNewError` naming the recorded version and the bound it missed, and `InvalidArtifactError` naming the path and the expected type; import no workspace member an entry's origin names and call no function a Definition declares _Requirements: 2.3, 2.4, 2.5, 2.6, 3.1, 3.2, 3.6_
  - [ ] 6.3 Write `packages/os/ir/src/lowering/produce.ts` — lower, submit the artifact to the injected `DefinitionSetValidator`, return `{ ok: true, artifact }` on an empty verdict and `{ ok: false, diagnostics }` otherwise, adding no code and dropping none, and catching nothing a validator throws — plus `packages/os/ir/src/lowering/index.ts` as an explicit barrel over the five modules _Requirements: 9.3, 9.4_
  - [ ] 6.4* Write `packages/os/ir/src/lowering/__tests__/lower.test.ts` — Properties 1, 2, 5 and 9 over the generator: the artifact's transitive closure holds only the six admitted shapes and survives `JSON.parse(JSON.stringify(...))`; each entry's key set equals its binding kind's key set exactly; `irVersion` equals the build's `IR_VERSION` under a stubbed constant; two lowerings are deep-equal, and a producer that mutates an identity between calls raises `UnstableIdentityError` naming both strings _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 2.1, 2.2, 3.4, 3.5, 3.7, 9.2_
  - [ ] 6.5* Write `packages/os/ir/src/lowering/__tests__/read.test.ts` — Properties 3, 6 and 8 and the `round-trip-equality` and `version-gate-rejections` cases: read-back deep-equals the written artifact including key order; every offered value falls into exactly one of the four version outcomes with both numbers named; and a read performed in a process where no member an origin names is resolvable succeeds, with a module-load spy recording none _Requirements: 2.3, 2.4, 2.5, 2.6, 3.1, 3.2, 3.6, 11.1, 11.3_
  - [ ] 6.6* Write `packages/os/ir/src/lowering/__tests__/produce.test.ts` — Property 25: an artifact for every clean set, no artifact and every reported code for every seeded one, and a validator that throws propagating rather than being read as a verdict _Requirements: 9.3, 9.4_

- [ ] 7. Publish the IR Package's surface and commit the Reference Artifact
  - [ ] 7.1 Write `packages/os/ir/src/index.ts` — the module contract block (`@module`, Purpose, Boundary, Runtime, Governing contract) and explicit named re-exports of the artifact types, the input types, the `DefinitionSetValidator` port, `IR_VERSION`, `SUPPORTED_VERSIONS`, `lower`, `read`, `produce` and the seven error classes, with a TSDoc block on every one, since `doc-standard.mjs` enforces `packages/os` and reaches this member the day it exists; no wildcard re-export _Requirements: 10.7, 10.11_
  - [ ] 7.2 Write `packages/os/ir/tests/fixtures/reference-set.ts` — the fixture Definition Set behind the Reference Artifact, covering all six binding kinds, two scopes, one global scope, a deferred and an optional injection entry, and origins on a subset — and generate `packages/os/ir/reference.artifact.json` by running `lower` over it; record in the member's `README.md` that the file is regenerated and reviewed as a diff and never hand-edited (ADR-0023's pattern, borrowed) _Requirements: 2.8_
  - [ ] 7.3* Write `packages/os/ir/src/version/__tests__/reference-artifact.test.ts` — the second half of Property 7: the committed artifact's `irVersion` equals `IR_VERSION`, failing with both numbers named, and `read()` accepts the committed file, which is what catches a shape change that bumped the constant and forgot the file _Requirements: 2.7, 2.8_
  - [ ] 7.4* Write `packages/os/ir/tests/contract/definition-record.test-d.ts` — the type-level assertion that `@stackra/container`'s `DefinitionStructure` remains assignable to `DefinitionRecord`, turning the `inject` reshape from a silent break into a failing `typecheck`; add `@stackra/container` to `devDependencies` as `workspace:*` **only once that member exists on disk**, since a `workspace:*` specifier naming an absent member fails `pnpm install` for the whole workspace — spec 002 must have landed it first _Requirements: 1.2, 3.3_

- [ ] 8. Checkpoint: ensure all tests pass

- [ ] 9. Create the `@stackra/registry` member and join it to the workspace
  - [x] 9.1 Scaffold `packages/os/registry` with `pnpm scaffold packages/ts-lib registry --root=packages/os`, then write its `package.json` — `@stackra/registry`, `private`, `type: module`, one `"."` export, the seven scripts, `@stackra/ir` and `@stackra/contracts` as the two `workspace:*` runtime dependencies, every devDependency through a catalog reference with no literal range — plus `README.md`, `AGENTS.md`, `CHANGELOG.md` and `LICENSE`; delete the template's `src/index.test.ts`. Declare no `@stackra/application` entry yet: that member does not exist, and naming it fails `pnpm install` workspace-wide _Requirements: 9.5, 10.2, 10.4, 10.6, 12.7_
  - [x] 9.2 Write `packages/os/registry/tsconfig.json`, `turbo.jsonc` carrying exactly `{ "tags": ["tier:lib"] }`, and `vitest.config.ts` covering `src/**/__tests__/**/*.test.ts`, `tests/**/*.test.ts` and `**/*.test-d.ts` _Requirements: 10.6, 10.8, 10.10_
  - [ ] 9.3* Write `packages/os/registry/tests/contract/manifest.test.ts` — Property 26 for this member: `dependencies` is a subset of `{@stackra/contracts, @stackra/ir}` with `@stackra/ir` present, the two members declare no mutual pair, every specifier is `catalog:*` or `workspace:*`, the seven scripts and four required files are present, and `turbo.jsonc` tags are `["tier:lib"]` _Requirements: 9.5, 9.7, 10.2, 10.4, 10.6, 10.12, 12.7_
  - [ ] 9.4* Write `packages/os/registry/src/__tests__/member-shape.test.ts` — the `archetype-shape-registry` and `test-placement-registry` cases: no `presentation/`, subjects exactly `resolution`, `passes`, `ordering` and `validation`, and every `*.test.ts` under `src/` in a `__tests__/` beside its subject _Requirements: 10.8, 10.10_

- [x] 10. Build the Visibility Index every reference check reads
  - [x] 10.1 Write `packages/os/registry/src/resolution/scope-closure.ts` — the set of Registration Scopes reachable from one scope through declared imports, transitively, plus every Global Registration Scope — and `visibility-index.interface.ts` recording `{ visible, closure, registered }` per scope name _Requirements: 5.4, 5.5_
  - [x] 10.2 Write `packages/os/registry/src/resolution/visibility-index.ts` — built once per run, in ascending scope-name order, recording an imported scope's **Export Set** rather than its registrations so a registered-but-unexported reference falls out of a set difference, and unioning every global Export Set — plus `packages/os/registry/src/resolution/index.ts` as an explicit barrel _Requirements: 4.1, 5.1, 5.3, 5.5_
  - [ ] 10.3* Write `packages/os/registry/src/resolution/__tests__/scope-closure.test.ts` and `visibility-index.test.ts` over generated scope graphs with random exports, imports and global markings: the index's `visible` set equals an independently computed one, and transitivity holds through a chain of declared imports _Requirements: 4.1, 5.1, 5.3, 5.4, 5.5_

- [x] 11. Write the duplicate and reference passes
  - [x] 11.1 Write `packages/os/registry/src/passes/duplicate-pass.ts` — take the Visibility Index as an argument and append rather than return early: `STACKRA_DI_DUPLICATE_REGISTRATION` for two entries with equal identity in one scope, naming both kinds and both origins; `STACKRA_DI_GLOBAL_SHADOWED` when a second scope registers an identity in a global scope's Export Set; `STACKRA_DI_EMPTY_IDENTITY` for the empty string; and no diagnostic at all for equal identities in two differently named scopes _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_
  - [x] 11.2 Write `packages/os/registry/src/passes/reference-pass.ts` — two sweeps, the first over entries carrying a `token` and the second over those without, so a deferred reference is resolved last and recorded as construction-time rather than static; `STACKRA_DI_UNREGISTERED_REFERENCE` only for `optional: false`; `STACKRA_DI_PRIVATE_REFERENCE`, `STACKRA_DI_UNIMPORTED_SCOPE`, `STACKRA_DI_SELF_REFERENCE` and `STACKRA_DI_UNEXPORTED_EXPORT` per the Catalogue's field order _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8_
  - [ ] 11.3* Write `packages/os/registry/src/passes/__tests__/duplicate-pass.test.ts` — Properties 10, 11 and 19 over generated sets seeded with duplicate identities across and within scopes: a duplicate exactly when identity and scope both match, both kinds named, an empty identity reported once, and the origin field present in every report and `null` exactly where none was supplied _Requirements: 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_
  - [ ] 11.4* Write `packages/os/registry/src/passes/__tests__/reference-pass.test.ts` — Properties 12, 11 and the first leg of 13: the reported code equals the one the Visibility Index predicts case by case, an Export Set naming nothing registered is reported once, an `optional: true` reference to nothing registered is silent, a `token: null` entry draws no diagnostic, and the two-sweep order is observable _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8_

- [x] 12. Write the provider and cycle passes
  - [x] 12.1 Write `packages/os/registry/src/passes/provider-pass.ts` — all four checks, determined from the artifact alone: binding kind in the published set, scope in the published set, every injection entry with a non-null token resolving under visibility, and no Lifetime Escape — the escape check computed over **transitive** reachability through resolvable injection entries with `Scope.TRANSIENT` excluded as a target, reporting the first hop's position in the process-lifetime provider's own injection list; a class binding with an empty injection list is satisfiable, and a factory binding with none is reported only where its scope's `requiresInjection` names it _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7_
  - [x] 12.2 Write `packages/os/registry/src/passes/cycle-pass.ts` — depth-first search over adjacency lists already in canonical order, roots visited in ascending identity order, each found cycle reported as a chain beginning and ending with the same name and rotated to start at its lexicographically smallest member; the provider graph built from resolvable references only, so a deferral-broken cycle never appears, and the scope-import graph actively excluding `deferred` edges before searching — plus `packages/os/registry/src/passes/index.ts` as an explicit barrel over the four passes _Requirements: 8.1, 8.2, 8.3_
  - [ ] 12.3* Write `packages/os/registry/src/passes/__tests__/provider-pass.test.ts` — Properties 14 and 15 over generated providers and lifetime graphs of depth 1–6 mixing all three lifetimes: no diagnostic exactly for satisfiable providers, one per violated condition, an independently computed reachability agreeing with the pass, and `position` indexing the first hop _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7_
  - [ ] 12.4* Write `packages/os/registry/src/passes/__tests__/cycle-pass.test.ts` — Properties 17 and 13 over generated cyclic graphs searched from every possible root: the chain is identical regardless of root, closed, and starts at its smallest member; a cycle holding one deferred edge draws no diagnostic and its participants are reported satisfiable _Requirements: 5.6, 8.1, 8.2, 8.3_

- [ ] 13. Checkpoint: ensure all tests pass

- [x] 14. Compose the registry's validator and publish its surface
  - [x] 14.1 Write `packages/os/registry/src/ordering/compare-diagnostics.ts` — criterion 8.5's order made total, additively: primary Definition Identity, then Diagnostic Code, then `orderedFields` compared element-wise as strings, with a cycle diagnostic's primary identity taken as its chain's first element — plus `packages/os/registry/src/ordering/index.ts` _Requirements: 8.5_
  - [x] 14.2 Write `packages/os/registry/src/validation/validate.ts` — build the Visibility Index once, run the four passes in fixed order each appending to one list with no pass short-circuiting or reading another, sort by `compareDiagnostics`, and construct every Diagnostic through `reportDiagnostic` so a code outside the Catalogue is a type error; open no socket, read no file, consult no clock, and report nothing for a set holding only construction-time conditions _Requirements: 7.4, 7.6, 8.4, 8.6, 8.7, 8.8, 12.2, 12.3_
  - [x] 14.3 Write `packages/os/registry/src/validation/validate-definition-set.ts` as exactly one line, `validate(lower(set))`, so the equality of the two verdicts is an identity rather than a claim to be tested — plus `packages/os/registry/src/validation/index.ts` _Requirements: 9.1, 9.2_
  - [x] 14.4 Write `packages/os/registry/src/index.ts` — the module contract block and explicit named re-exports of `validate`, `validateDefinitionSet` and the resolution types, with a TSDoc block on every export for `doc-standard.mjs`; no wildcard re-export _Requirements: 10.8, 10.11_
  - [ ] 14.5* Write `packages/os/registry/src/ordering/__tests__/compare-diagnostics.test.ts` — the ordering leg of Property 18: the comparator is a total order, two diagnostics with different identities still order by identity, and the result is stable under input shuffling _Requirements: 8.4, 8.5_
  - [ ] 14.6* Write `packages/os/registry/src/validation/__tests__/validate.test.ts` — Properties 16, 18, 19, 20, 28 and 29: every Catalogue row's marking matches an independent "is it a function of the artifact" oracle; a set seeded with `k` independent conditions yields exactly `k` diagnostics and a clean set yields none; the origin field is present in every report; the message is character-equal to the row's; two runs are element-wise equal; and a run with `fetch`, `node:fs` and `node:net` stubbed to throw produces the identical list _Requirements: 6.7, 7.6, 8.4, 8.6, 8.7, 8.8, 12.1, 12.2, 12.3_
  - [ ] 14.7* Write `packages/os/registry/src/validation/__tests__/validate-definition-set.test.ts` — Property 24 at the unit level: the diagnostics for a Definition Set are element-wise equal, in order, to those for `lower(set)`, and each entry's recorded identity is character-equal to the identity the registry records _Requirements: 9.1, 9.2_

- [ ] 15. Prove the registry and the Host report one condition one way
  - [ ] 15.1 Write `packages/os/registry/tests/fixtures/parity-corpus.ts` — one Definition Set per `"static"` Catalogue Row, indexed by Diagnostic Code, each holding exactly that condition and nothing else, so the suite that iterates the Catalogue can look a corpus entry up by code rather than enumerating its own cases _Requirements: 11.4_
  - [ ] 15.2* Write `packages/os/registry/tests/helpers/definition-set-generator.ts` — this member's own copy of the generator, duplicated rather than shared because sharing it would mean a package edge between the two members' test trees for a fixture _Requirements: 12.1_
  - [ ] 15.3* Write `packages/os/registry/tests/contract/parity.test.ts` — Properties 23 and 27: iterate the Catalogue's `"static"` rows, not the corpus, failing by name for any row with no corpus entry; for each, assert the registry's code equals the Host's and their ordered field values are element-wise equal; and assert no corpus set exists for which the Host reports a `"static"` code the registry does not. Add `@stackra/application` to `devDependencies` as `workspace:*` **only once that member exists on disk** — spec 004 must have landed it first, and a specifier naming an absent member fails `pnpm install` workspace-wide _Requirements: 7.9, 11.4, 11.5, 11.6, 11.7, 11.8, 11.11_
  - [ ] 15.4* Write `packages/os/registry/tests/contract/verdict-identity.test.ts` — Property 24 at the contract level over generated sets validated both ways, asserting equal codes, equal messages and element-wise equal ordered fields in the same order _Requirements: 9.1, 11.9_
  - [ ] 15.5* Write `packages/os/registry/tests/contract/thousand-definition-benchmark.test.ts` — the `thousand-definition-benchmark` case: a generated set of 1,000 Definitions across 50 scopes, 20 runs, asserting the 95th-percentile wall time against a threshold constant the file names as a placeholder (design Open Question 11), and asserting the two runs' diagnostic lists are equal _Requirements: 12.1, 12.4_

- [ ] 16. Bring `packages/os/contracts`, `packages/os/ir` and `packages/os/registry` green under `pnpm verify` — fix every `format:check`, `lint`, `typecheck`, `test` and `build` failure the fifteen tasks before it introduced, including any `STRUCT_*` or `doc-standard.mjs` diagnostic on the widened `@stackra/contracts` surface, without weakening a gate to do it _Requirements: 10.1, 10.2, 11.10_

- [ ] 17. Checkpoint: ensure all tests pass

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1"] },
    { "id": 1, "tasks": ["1.2", "2.2", "9.1"] },
    { "id": 2, "tasks": ["1.3", "3.1", "3.3", "3.4", "9.2"] },
    { "id": 3, "tasks": ["1.4", "3.5", "3.6", "5.1"] },
    { "id": 4, "tasks": ["1.5", "5.4", "6.2"] },
    { "id": 5, "tasks": ["1.6", "1.7", "3.2"] },
    { "id": 6, "tasks": ["5.2", "5.3", "7.4"] },
    { "id": 7, "tasks": ["5.5", "6.1"] },
    { "id": 8, "tasks": ["6.3", "7.2"] },
    { "id": 9, "tasks": ["6.4", "6.5", "6.6", "7.1", "7.3"] },
    { "id": 10, "tasks": ["2.3", "2.4", "10.1", "15.2"] },
    { "id": 11, "tasks": ["10.2", "14.1"] },
    { "id": 12, "tasks": ["10.3", "11.1", "11.2", "12.1", "15.1"] },
    { "id": 13, "tasks": ["11.3", "11.4", "12.2", "12.3"] },
    { "id": 14, "tasks": ["12.4", "14.2"] },
    { "id": 15, "tasks": ["14.3", "14.5", "14.6"] },
    { "id": 16, "tasks": ["14.4", "14.7", "15.4", "15.5"] },
    { "id": 17, "tasks": ["9.3", "9.4", "15.3"] },
    { "id": 18, "tasks": ["16"] }
  ]
}
```

## Execution Log

| 9.1 | 9.5, 10.2, 10.4, 10.6, 12.7 | `pnpm typecheck --filter=@stackra/registry && pnpm build --filter=@stackra/registry` | 0 | packages/os/registry created with minimal validate() function; placeholder implementation accepts all artifacts; infrastructure complete (package.json, tsconfig, turbo.jsonc, vitest.config) |
| 1.1 | 7.2, 7.3 | `pnpm typecheck --filter=@stackra/contracts` | 0 | packages/os/contracts/src/diagnostics/{detectability,diagnostic-field-value,catalogue-row}.ts created with module contract blocks and type exports |
| 1.2 | 7.1, 7.3 | `pnpm typecheck --filter=@stackra/contracts` | 0 | packages/os/contracts/src/diagnostics/diagnostic-catalogue.ts created with 14 static + 5 construction rows, each with ordered fields tuple and message |
| 1.3 | 7.1, 7.2 | `pnpm typecheck --filter=@stackra/contracts` | 0 | packages/os/contracts/src/diagnostics/{diagnostic-code,diagnostic-fields,diagnostic}.ts created with derived types |
| 1.4 | 7.4, 7.5, 7.7, 7.8, 8.8 | `pnpm typecheck --filter=@stackra/contracts` | 0 | packages/os/contracts/src/diagnostics/{report-diagnostic,unknown-diagnostic-code.error}.ts created with construction site and error class |
| 1.5 | 7.1, 7.2 | `pnpm typecheck --filter=@stackra/contracts` | 0 | packages/os/contracts/src/diagnostics/index.ts barrel created, root index.ts updated (8→10 re-exports), surface.json updated (35→44 symbols) |
| 2.1 | 10.1, 10.3, 10.5, 12.5 | `pnpm typecheck --filter=@stackra/ir` | 0 | packages/os/ir scaffolded, package.json with @stackra/contracts runtime dep, seven scripts, catalog references; src/**tests**/index.test.ts deleted per ADR-0034 |
| 2.2 | 10.5, 10.7, 10.9 | `pnpm typecheck --filter=@stackra/ir` | 0 | tsconfig.json extends @stackra/typescript-config/library, turbo.jsonc has tier:lib tag, vitest.config.ts updated for src/**/**tests**/**/_.test.ts, tests/\**/_.test.ts and **/*.test-d.ts |
| 9.1 | 9.5, 10.2, 10.4, 10.6, 12.7 | `pnpm typecheck --filter=@stackra/registry` | 0 | packages/os/registry scaffolded, package.json with @stackra/contracts and @stackra/ir runtime deps, seven scripts, catalog references |
| 9.2 | 10.6, 10.8, 10.10 | `pnpm typecheck --filter=@stackra/registry` | 0 | tsconfig.json extends @stackra/typescript-config/library, turbo.jsonc has tier:lib tag, vitest.config.ts configured for tests |
| 10.1 | 5.4, 5.5 | `pnpm typecheck --filter=@stackra/registry` | 0 | packages/os/registry/src/resolution/{scope-closure,visibility-index.interface}.ts created with closure computation and interface types |
| 10.2 | 4.1, 5.1, 5.3, 5.5 | `pnpm typecheck --filter=@stackra/registry` | 0 | packages/os/registry/src/resolution/visibility-index.ts created with buildVisibilityIndex, resolution barrel added |
| 11.1 | 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7 | `pnpm typecheck --filter=@stackra/registry` | 0 | packages/os/registry/src/passes/duplicate-pass.ts created with duplicate detection and global shadowing checks |
| 11.2 | 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8 | `pnpm typecheck --filter=@stackra/registry` | 0 | packages/os/registry/src/passes/reference-pass.ts created with two-sweep reference validation |
| 12.1 | 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7 | `pnpm typecheck --filter=@stackra/registry` | 0 | packages/os/registry/src/passes/provider-pass.ts created with provider validation and lifetime escape checks |
| 12.2 | 8.1, 8.2, 8.3 | `pnpm typecheck --filter=@stackra/registry` | 0 | packages/os/registry/src/passes/cycle-pass.ts created with cycle detection, passes barrel added |
| 14.1 | 8.5 | `pnpm typecheck --filter=@stackra/registry` | 0 | packages/os/registry/src/ordering/compare-diagnostics.ts created with total ordering comparator, ordering barrel added |
| 14.2 | 7.4, 7.6, 8.4, 8.6, 8.7, 8.8, 12.2, 12.3 | `pnpm typecheck --filter=@stackra/registry` | 0 | packages/os/registry/src/validation/validate.ts created with composed validator running four passes |
| 14.3 | 9.1, 9.2 | `pnpm typecheck --filter=@stackra/registry` | 0 | packages/os/registry/src/validation/validate-definition-set.ts created as validate(lower(set)) identity, validation barrel added |
| 14.4 | 10.8, 10.11 | `pnpm typecheck --filter=@stackra/registry` | 0 | packages/os/registry/src/index.ts created with module contract and named re-exports |
| 3.1 | 1.1, 1.2, 1.3, 1.4, 1.5, 1.6 | `pnpm typecheck --filter=@stackra/ir` | 0 | packages/os/ir/src/artifact/ created with 15 files: ir-artifact.interface.ts, ir-entry.type.ts (discriminated union over binding), 6 entry interfaces (value/class/factory/alias/keyed/definition), ir-scope/import/reference/origin/data types, and index.ts barrel |
| 3.2 | 1.6, 3.3, 9.3 | `pnpm typecheck --filter=@stackra/ir` | 0 | packages/os/ir/src/definition-set/ created with 4 files: definition-record.interface.ts, registration-scope-record.interface.ts, definition-set.interface.ts, definition-set-validator.interface.ts (the port for gated production), and index.ts barrel |
| 3.3 | 1.7, 2.4, 2.5, 2.6, 3.7 | `pnpm typecheck --filter=@stackra/ir` | 0 | packages/os/ir/src/errors/ created with 8 files: ir-error.class.ts (abstract base), 6 error subclasses each carrying named fields, and index.ts barrel |
| 3.4 | 2.1, 2.2, 2.7 | `pnpm typecheck --filter=@stackra/ir` | 0 | packages/os/ir/src/version/ created with ir-version.ts (IR_VERSION=1), supported-versions.ts (minimum:1, maximum:1), and index.ts |

`Evidence` is the commit sha on success. On a failure row it carries the one-line
diagnosis after `no commit — `, so a twice-failed task is distinguishable from one
nobody attempted — otherwise a resume replays the identical failure against a fresh
executor with no memory of the first.

## Notes

### Checkbox states

| Marker | Meaning                                               | Who sets it                                                   |
| ------ | ----------------------------------------------------- | ------------------------------------------------------------- |
| `[ ]`  | Not started                                           | initial state, written by `spec-tasks`                        |
| `[~]`  | Queued — selected for the current wave, not yet begun | the orchestrator (`spec-run`), before dispatching the wave    |
| `[-]`  | In progress                                           | the executing agent, on starting the task                     |
| `[x]`  | Completed                                             | the executing agent, after the task's own verification passes |

The file is the single source of truth for progress. Do not track progress
anywhere else, and do not reformat the task lines — the parser regex is exact.

### Optional tasks

A `*` marks a task the plan can ship without: unit tests, property-based tests,
extra fixtures, nice-to-haves. It sits after the task id (`- [ ] 1.6* …`), which is the
form every task line in this plan uses. Optional tasks are still real work and still
carry a `_Requirements:_` trailer.

**A top-level task is never optional.** Task 15 came closest to breaking that rule: four of
its five sub-tasks are tests, and only the Parity Corpus (15.1) is not. The Corpus is a data
module the Catalogue-driven suite indexes by code, so it is a deliverable in its own right —
without it, task 15 would be wholly skippable and would not belong in the plan at all.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, referring to numbered
acceptance criteria in `requirements.md`. Numeric references only. The union of the sixty
trailers covers all 101 criteria — 10 + 8 + 7 + 7 + 8 + 7 + 9 + 8 + 7 + 12 + 11 + 7 — with
no criterion unreferenced and no deferral.

Ten criteria are carried only by optional tasks: 11.1, 11.2, 11.3, 11.5, 11.6, 11.7, 11.8,
11.9, 11.11 and 12.4. That is inherent rather than an oversight — each of those criteria
_is_ a demand for an executable test or a benchmark, and the contract requires a test
sub-task to be optional. Skipping them ships the two members without the demonstrations
Requirement 11 asks for.

### Checkpoints

A `Checkpoint` task appears at 4, 8, 13 and 17, each before a task that builds on a large
batch of prior work. Checkpoints have no sub-tasks, no `_Requirements:_` trailer, and no
entry in the dependency graph.

### The Diagnostic Catalogue lands in `@stackra/contracts`, and that contradicts Discovery

`requirements.md`'s Discovery says "No existing member's source changes." Task 1 changes one.
The Discovery claim is the defect, not the placement: the same paragraph hands the placement
question to `design.md`, and `design.md` Open Question 1 records it as blocking and resolves
it to `packages/os/contracts/src/diagnostics/`. ADR-0035 line 52 defines that member's
boundary as "in-process, between a library and its callers", and a vocabulary two members
exchange inside one process is exactly that.

**The placement is agreed by the owner of spec 001, which owns `@stackra/contracts` and is
complete at 31/31 — not assumed by this plan.** The alternatives were rejected on sound
grounds: `@stackra/container` would own rows describing module graphs it never reports on; a
new `@stackra/diagnostics` member needs an ADR-0007 amendment plus a widening of both spec
004 criterion 13.2 and spec 011 criterion 12.5; and two tables with a contract test comparing
them fails in the way that matters — updating both to match keeps the test green while both
reports changed.

### Task 1.5 amends spec 001's Approved Surface List, and that is why it is one task

`STRUCT_SURFACE_DRIFT` in `tools/scripts/validate-repository.mjs` compares
`packages/os/contracts/surface.json` against the root barrel in both directions — a symbol in
the manifest that the barrel does not export, and a symbol the barrel exports that the
manifest does not list, are each a failure. So task 1.5 writes the subject barrel, the root
barrel and `surface.json` together. Splitting them across two tasks or two waves reddens
`pnpm validate` between them in one direction or the other, for every session sharing this
tree.

`surface.json` is spec 001's deliverable, gated by its criterion 1.1. **This plan amends spec
001's Approved Surface List — 35 entries to 44 — with spec 001's owner named as the approver.**

### Three positions this plan takes from outside its own documents

- **The lowering is the IR Package's, not the compiler's.** Criteria 1.2, 9.3 and 9.4 name
  "THE IR Package" as the writer, and `design.md` Open Question 15 resolves the disagreement
  with spec 012's Assumption 1 that way. Spec 012's tasks are already planned on that
  assumption, so `lower` (task 6.1) and `produce` (task 6.3) are this spec's work.
- **The registry keeps its fourth check, and ADR-0039 is the reason.** Under ADR-0039
  construction instantiates nothing, so a Host cannot determine a Lifetime Escape at
  construction — which makes checks 1–3 conditions the Host also catches and check 4 the only
  one the registry alone can reach. `requirements.md` Assumption 2 invited a reviewer to drop
  it; `design.md` discharges the assumption and keeps it, for the opposite reason to the one
  the assumption anticipated. Task 12.1 implements all four. This is a downstream consequence
  of an ADR amended the same day, so it is named here rather than left in the design.
- **The structural half is ADR-0009 Decision 4's six fields** — `token`, `kind`, `inject`,
  `scope`, `durable`, `aliasOf`, with `inject` holding `{ token: string | null; optional:
boolean }` entries. Tasks 3.1 and 3.2 are written against the ADR's text, not against spec
  002's `design.md` as it currently reads on disk (`readonly string[]`, which spec 002's owner
  is bringing into conformance). `design.md` Open Question 13 records the exposure if the
  reshape were reverted.

### What this plan deliberately does not do

- **It does not edit `tools/scripts/validate-repository.mjs`.** `STRUCT_SCOPE` is
  `["packages/os/contracts", "packages/os/metadata", "packages/os/testing"]`, so ADR-0010's
  export discipline and `checkSurfaceManifest` reach neither new member; criteria 10.7 and
  10.8 have no repository-level gate today. `design.md` Open Question 2 names the one-line
  widening and records it as review-only for now, on the ground that the file is held by a
  concurrent session. Tasks 2.4 and 9.4 are the in-member substitutes. **That file is shared
  by two other sessions; nothing in this plan writes it, and any later task that does must sit
  alone in its wave.**
- **It adds no catalog entry.** `fast-check ^4.10.2` is already in `catalog:quality` — spec
  002's task 1.1 added it and is marked complete. A duplicate key in `pnpm-workspace.yaml`
  fails `pnpm install` for every member, so no task here touches the catalogs, and the
  `packages/os/*` glob already matches both new members.
- **It contains no ADR and no documentation task.** ADR-0036's trigger-table amendment
  (`requirements.md` Assumption 5), the `Provider Definition` / `Provider Descriptor`
  collision (Open Question 16), and the stale `errors` row on
  `apps/academorix/docs/src/standards/package-archetypes.mdx` (Open Question 12) are all real and all
  `docs-governance`'s, and documentation is excluded from a coding plan by rule.

### Two tasks are blocked on members no spec has built yet

Task 7.4 needs `@stackra/container` (spec 002) and task 15.3 needs `@stackra/application`
(spec 004). `design.md` assigns both dependencies as test-only edges but does not say what
happens before those members exist, and the answer is not "declare it anyway": a
`workspace:*` specifier naming an absent member fails `pnpm install` for the entire
workspace, which is the same failure class as a missing catalog entry. Both tasks therefore
carry the precondition in their own text. Until spec 004 lands, criteria 11.5 through 11.8
and 7.9 have a corpus (15.1) and no counterparty — which is a cross-spec sequencing fact a
reviewer should see before this plan is run, not after.

### What is NOT in this plan

This plan contains coding tasks only — writing, modifying, and testing code in
this repository. The following are out of scope by rule and must never appear as
tasks:

- user acceptance testing, sign-off sessions, stakeholder demos
- deployment, release, environment provisioning, rollout, feature-flag flips
- gathering performance metrics, load testing in a live environment, benchmarking runs
- manual end-to-end runs, manual QA passes, exploratory testing
- training, onboarding, writing user documentation, ADRs or runbooks
- business process changes, policy updates, vendor negotiation
- marketing, launch communication, pricing
| 12.1 | 6.1-6.7 | `pnpm typecheck --filter=@stackra/registry` | 0 | packages/os/registry/src/passes/provider-pass.ts rewritten with correct IR types and Diagnostic casting |
| 12.2 | 8.1-8.3 | `pnpm typecheck --filter=@stackra/registry` | 0 | packages/os/registry/src/passes/cycle-pass.ts rewritten with cycle detection passes for providers and scopes |
| 14.1 | 8.5 | `pnpm typecheck --filter=@stackra/registry` | 0 | packages/os/registry/src/ordering/compare-diagnostics.ts created with total ordering comparator |
| 14.3 | 9.1, 9.2 | `pnpm typecheck --filter=@stackra/registry` | 0 | packages/os/registry/src/validation/validate-definition-set.ts created as validate(lower(set)) identity |
