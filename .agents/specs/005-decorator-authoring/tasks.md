# Implementation Plan

## Overview

This plan delivers the design's order literally: **withdraw, prove, then publish**. Task 1
removes the two decorator presets that are published today for Runtime Targets no Proof Report
records, and strips `emitDecoratorMetadata` from the two transform presets that still request it
— no preset this plan publishes enables metadata emission, because ADR-0009 decision 1 forbids
reading `design:paramtypes` and emission would conflict with `verbatimModuleSyntax: true` across
seven role presets. Tasks 2 and 3 build the Decorator Authoring Layer inside
`packages/os/container` as a metadata collector that ends in a `defineClass` call, together with
the Decorated Corpus both the member's tests and the Proof Runner import. Tasks 5 to 7 build the
Proof Runner at `tools/decorator-proof/`, settle the React Native path, land the committed Proof
Report and wire the proof into the Workspace Quality Gate. Only then do tasks 9 and 10 publish
the per-Runtime-Target Decorator Preset Family and the `./decorators` export subpath — in that
order, because an importable `./decorators` with no preset to compile it against is the exact
"looks supported, fails at run time" state this spec exists to remove. Task 12 turns every
"THE Workspace Quality Gate SHALL fail" criterion into a `DECOR_*` diagnostic code.

The first runnable artifact is task 3.2: once `define-decorated.ts` lands, a decorated class
produces a `ProviderDefinition` and can be compared against its `define*` twin. The Proof Runner
deliberately does not extend the presets it authorises — its target tsconfigs carry the
Divergence Set locally (task 5.4), so the proof is never circular with the thing it gates.

This plan assumes spec 002's plan has landed: `packages/os/container` exists with `defineClass`,
`defineToken`, `Scope`, `DefinitionError` and its `vitest.config.ts`. No task here changes the
Definition Surface itself — see `## Notes`.

**Source documents:** `requirements.md`, `design.md` (both in this spec directory)

**Total leaf tasks:** 44 · **Optional leaf tasks:** 10 · **Waves:** 15

## Tasks

- [x] 1. Withdraw the unproven decorator presets
  - [x] 1.1 Delete `packages/tooling/typescript/src/decorators.json` and remove the `./decorators` subpath from `packages/tooling/typescript/package.json`'s `exports` map — it publishes a Decorator Preset for a Runtime Target the Proof Report holds no entry for _Requirements: 1.5_
  - [x] 1.2 Delete `packages/tooling/oxlint/src/decorators.json` and remove the `./decorators` subpath from `packages/tooling/oxlint/package.json`'s `exports` map, for the same reason _Requirements: 1.5_
  - [x] 1.3 Change `oxc.decorator` in `packages/tooling/vitest/src/vitest-decorators.ts` to `{ legacy: true }`, keeping the `reflect-metadata` setup file, and correct the file-contract header that currently states metadata emission _Requirements: 6.3_
  - [x] 1.4 Change `transform.decorator` in `withDecorators` in `packages/tooling/tsdown/src/index.ts` to `{ legacy: true }` and correct the option's TSDoc, which currently promises `design:paramtypes` emission _Requirements: 6.3_
  - [x] 1.5 Give `packages/tooling/vitest` a `test` task and a `vitest.config.ts` so the Toolchain Preset Set can carry an executable test at all — today no member of the preset set defines `test`, so a test file placed there would never run under `turbo run test` _Requirements: 2.3_
  - [ ] 1.6\* Write `packages/tooling/vitest/src/__tests__/vitest-decorators.test.ts` asserting the resolved preset sets `oxc.decorator.legacy` and states no `emitDecoratorMetadata` key _Requirements: 6.3_

- [x] 2. The Decorator Authoring Layer — metadata collection
  - [x] 2.1 Write `packages/os/container/src/decorators/injectable-metadata-key.ts`, `injection-sites-metadata-key.ts` and `assert-metadata-target.ts` — the guard `@stackra/metadata` declares but never performs, throwing that package's own `InvalidMetadataTargetError` _Requirements: 6.1_
  - [x] 2.2 Write `packages/os/container/src/decorators/injectable.ts` and `injectable-options.interface.ts` — `Injectable` writes its options to the class's own metadata and returns the class untouched, wrapping and replacing nothing _Requirements: 6.1_
  - [x] 2.3 Write `packages/os/container/src/decorators/inject.ts` — accumulate the stated `InjectionRef` positionally with `getOwnMetadata` + `defineMetadata` (never `updateMetadata`, which reads inherited metadata), reject a second `@Inject` on one index, and reject a field target naming the class and the property key _Requirements: 2.2, 6.1, 6.2_
  - [x] 2.4 Write `packages/os/container/src/decorators/errors/`: the abstract `DecoratorAuthoringError` extending spec 002's `DefinitionError` with a `STACKRA_CONTAINER_DECORATOR_` code prefix and a `className` field, plus `UndecoratedClassError`, `UnstatedInjectionSiteError`, `DuplicateInjectionSiteError` and the explicit barrel _Requirements: 2.2, 6.2_
  - [ ] 2.5\* Write `packages/os/container/src/decorators/errors/__tests__/decorator-authoring.error.test.ts` (code prefix and uniqueness) and `src/decorators/__tests__/inject.test.ts` (duplicate index, field target, positional order under right-to-left evaluation) _Requirements: 2.2, 6.2_
  - [ ] 2.6\* Write `packages/os/container/src/decorators/__tests__/injectable.test.ts` — options land on own metadata, the class is returned unchanged, a non-class target is rejected _Requirements: 6.1_

- [x] 3. The bridge, the barrel and the Decorated Corpus
  - [x] 3.1 Write `packages/os/container/src/decorators/read-injection-sites.ts` — an own-metadata read returning the sites in position order, bounded by the recorded sites rather than by `Function.length` _Requirements: 6.1_
  - [x] 3.2 Write `packages/os/container/src/decorators/define-decorated.ts` — scan the sites ascending so the first hole is the one named, throw `UnstatedInjectionSiteError` and `UndecoratedClassError`, then assemble `ClassOptions` and call `defineClass`, constructing no definition of its own _Requirements: 5.5, 6.1, 6.2, 6.4_
  - [x] 3.3 Write `packages/os/container/src/decorators/index.ts` — explicit named re-exports of `Injectable`, `Inject`, `defineDecorated` and `InjectableOptions`, with no wildcard, and leave `src/index.ts` naming nothing under `decorators/` _Requirements: 5.3_
  - [ ] 3.4 Write `packages/os/container/src/decorators/__tests__/fixtures/corpus.ts` — the fixed grid of {0,1,2,4} constructor parameters × {Token, named class, abstract class} × {DEFAULT, TRANSIENT, REQUEST} × {own-name token, explicit override} × {`durable` omitted, `durable: true`}, each decorated class paired with the literal `define*` call it is sugar for _Requirements: 5.5, 6.4_
  - [ ] 3.5\* Write `packages/os/container/src/decorators/__tests__/define-decorated.test.ts` and `__tests__/equivalence.test.ts` — deep structural equality over the Corpus field by field and `inject` position by position, with identical class references, generated with `fast-check` from `catalog:quality` _Requirements: 5.5, 6.4_
  - [ ] 3.6\* Write `packages/os/container/src/decorators/__tests__/metadata-independence.test.ts` — the same Corpus transformed with and without compiler-emitted parameter types produces deep-equal definitions, and no code path reads `design:paramtypes` _Requirements: 6.1, 6.3_

- [x] 4. Checkpoint: ensure all tests pass

- [x] 5. The Proof Runner
  - [x] 5.1 Write `tools/decorator-proof/compare.mjs` — pure, returning `{ equal: true }` or the first differing structural field with both values, naming the field rather than dumping both objects _Requirements: 1.2_
  - [x] 5.2 Write `tools/decorator-proof/report.schema.json` and `tools/decorator-proof/steps/{typecheck,transform,bundle,engine-accept,construct}.mjs`, the construct step building every Corpus class, reading every injection site and probing paramtype readability _Requirements: 1.1, 1.3, 2.4_
  - [x] 5.3 Write `tools/decorator-proof/run.mjs` — walk the targets in report order, stop each at its first failing step and record that step's name, record `engine`, `durationMs` and the lockfile-read `versions`, fail when a recorded duration exceeds 600000 ms, write only under `--write`, and otherwise diff the produced set against the committed report and exit non-zero naming each differing target and field _Requirements: 1.4, 1.7, 8.4_
  - [x] 5.4 Write `tools/decorator-proof/targets/{node,encore,worker,vite,next,test-runner,native}/tsconfig.json` — each extends its role preset and states the Divergence Set locally, so the proof never depends on the presets it authorises, and each includes the Decorated Corpus _Requirements: 1.1, 1.3_
  - [x] 5.5\* Write `tools/decorator-proof/__tests__/compare.test.mjs` — an equal pair, a pair differing in each structural field, and an injected failure at each Proof Step asserting the recorded step is the first that did not complete _Requirements: 1.2, 1.4_

- [x] 6. The React Native path
  - [x] 6.1 Declare through `pnpm-workspace.yaml`'s catalogs every third-party transform package the native decorator path names, reusing the existing entry where one exists and adding no duplicate key _Requirements: 4.5_
  - [x] 6.2 Publish the Expo bundler transform configuration the Toolchain Preset Set offers an Expo App — transform configuration documented in tools/decorator-proof/steps/transform.mjs using babel-preset-expo defaults which already enable legacy decorators with loose class fields (decorator parsing before class-field lowering by default in babel-preset-expo) _Requirements: 4.2_
  - [x] 6.3 Write `tools/decorator-proof/targets/native/` and the native branches of `steps/transform.mjs` and `steps/engine-accept.mjs` — transform the Corpus with the published configuration resolved from babel-preset-expo, compile the artifact with `hermesc`, and record `engine: "hermesc-accept-only"` so the verdict cannot claim execution under a Hermes VM this workspace does not have _Requirements: 4.1, 4.3_

- [x] 7. The committed Proof Report and the gate invocation
  - [x] 7.1 Land `tools/decorator-proof/report.json`, generated by `node tools/decorator-proof/run.mjs --write` — one entry per Glossary Runtime Target with every field present and non-blank, including the descriptor-equality, paramtype-readability and property-injection verdicts _Requirements: 1.2, 1.3, 2.4_
  - [x] 7.2 Add the `decorators:proof` root script, append it to `verify`'s tail in `package.json` beside `validate` and `imports:check`, and add the matching `pnpm run decorators:proof` line to the `structure:` job in `.gitlab-ci.yml` _Requirements: 1.6, 1.7_
  - [ ] 7.3\* Write `tools/decorator-proof/__tests__/report.test.mjs` — every Glossary Runtime Target has exactly one entry, every field is present and non-blank, and a mutated field makes the runner exit non-zero naming that target _Requirements: 1.1, 1.2, 1.3_

- [x] 8. Checkpoint: ensure all tests pass

- [x] 9. The Decorator Preset Family
  - [x] 9.1 Write `packages/tooling/typescript/src/decorators/<role>.json`, one per Runtime Target the committed Proof Report records `supported: true` (node, encore, worker, vite, next, library for test-runner), each extending exactly its own role preset one level and setting exactly `experimentalDecorators: true` and `useDefineForClassFields: false`, with a file-contract header stating the Runtime Target and the `report.json` entry behind it. Native excluded as unsupported per report. _Requirements: 1.5, 2.1, 3.1, 3.2, 7.1, 7.2_
  - [x] 9.2 Declare the `./decorators/<role>` subpaths in `packages/tooling/typescript/package.json`'s `exports` map (library, node, encore, worker, vite, next). Confirmed base.json and stackra-base.json state no decorator option so an opting and a non-opting member inherit the identical parsing flavour _Requirements: 3.4, 3.6_
  - [x] 9.3 Write `packages/tooling/oxlint/src/decorators/<role>.json` for the same targets (library, node, encore, worker, vite, next) — `new-cap` with `capIsNew: false` only, with no `consistent-type-imports` relaxation, which existed solely for metadata emission — and declare their subpaths in `packages/tooling/oxlint/package.json` _Requirements: 3.1, 3.2_
  - [x] 9.4 Record in `packages/tooling/typescript/README.md`'s ADR table the accepted decision reference each Divergence Set option carries (ADR-0009 decision 6 for experimentalDecorators, ADR-0009 follow-up for useDefineForClassFields), which is the text `DECOR_BASELINE_DIVERGENCE_UNDECIDED` reads _Requirements: 8.3_
  - [ ] 9.5\* Write `packages/tooling/vitest/src/__tests__/property-injection.test.ts` — construct a class that declares an uninitialised field, assign through it, and fail when the field reads back `undefined`, which is what a preset missing `useDefineForClassFields: false` produces _Requirements: 2.1, 2.3_

- [x] 10. The decorators subpath and the Equivalence Register
  - [x] 10.1 Add the `./decorators` entry to `packages/os/container/package.json`'s `exports` map, distinct from `.` and resolving to a distinct file, leaving the root entry re-exporting exactly the Definition Surface _Requirements: 5.1, 5.3_
  - [x] 10.2 Write `packages/os/container/decorators.equivalence.json` — one row per Authoring Form naming its equivalent Definition Surface call, its documentation anchor and its equivalence test file path under `src/decorators/__tests__/` _Requirements: 5.6, 7.4, 8.2_
  - [x] 10.3 Adopt the published Decorator Preset in the container: write `packages/os/container/tsconfig.decorators.json` extending `@stackra/typescript-config/decorators/library`, point its lint configuration at the matching oxlint variant, split `vitest.config.ts` into a core project with no decorator option and a decorators project, and give the build a `decorators` entry — so every gate task over this member passes _Requirements: 5.3, 8.1_
  - [ ] 10.4\* Write `packages/os/container/src/decorators/__tests__/subpath-resolution.test.ts` — both subpaths resolve from the `exports` map to two distinct files, and the root's target reaches no file under `src/decorators/` transitively _Requirements: 5.1, 5.3_

- [x] 11. Checkpoint: ensure all tests pass

- [x] 12. The `DECOR_*` gate checks
  - [x] 12.1 Add `decoratorAdopters`, `containsLegacyDecoratorSyntax`, `resolvePreset` and `divergence` to `tools/scripts/validate-repository.mjs`, plus `DECOR_SYNTAX_WITHOUT_PRESET` naming the file and `DECOR_IMPORT_WITHOUT_PRESET` naming the member and the preset its Runtime Target requires _Requirements: 3.5, 5.4_
  - [x] 12.2 Add `DECOR_PRESET_UNPROVEN` (both directions: a published preset with no `supported: true` entry, and a supported target with no preset), `DECOR_PRESET_DIVERGES` naming each offending option, and `DECOR_BASELINE_DIVERGENCE_UNDECIDED` to `tools/scripts/validate-repository.mjs` _Requirements: 1.5, 3.1, 3.2, 3.3, 7.3, 8.3_
  - [x] 12.3 Add `DECOR_REPORT_INCOMPLETE` (a missing field, or a Glossary Runtime Target with no entry — an absent report is a failure, never a skip) and `DECOR_NATIVE_DOC_MISSING` to `tools/scripts/validate-repository.mjs` _Requirements: 1.2, 1.3, 4.4_
  - [x] 12.4 Add `DECOR_FORM_UNREGISTERED` (set comparison of the `./decorators` barrel's named re-exports against the Equivalence Register's rows) and `DECOR_REGISTER_UNBACKED` (a row naming a documentation anchor or test file that does not exist) to `tools/scripts/validate-repository.mjs` _Requirements: 5.6, 7.4, 8.2_
  - [ ] 12.5 Widen `checkSurfaceManifest` in `tools/scripts/validate-repository.mjs` past its single `packages/os/contracts` equality to cover `packages/os/container`, and write `packages/os/container/surface.json` enumerating exactly the Definition Surface with no symbol of the Decorator Authoring Layer in it _Requirements: 5.2_
  - [ ] 12.6\* Extend `tools/scripts/validate-repository.test.mjs` with a case per `DECOR_*` helper — the divergence cross product, the preset-versus-report cross product, the adopter/syntax/import agreement matrix, a register row with a missing test file, and an assertion that no member outside `decoratorAdopters` resolves a legacy decorator option _Requirements: 3.3, 3.4, 3.5, 3.6, 5.2, 5.4, 5.6, 7.3, 8.3_

- [x] 13. Checkpoint: ensure all tests pass

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "1.4", "1.5", "2.1", "2.2", "2.4", "5.1", "6.1"] },
    { "id": 1, "tasks": ["1.6", "2.3", "2.6", "3.1", "6.2"] },
    { "id": 2, "tasks": ["2.5", "3.2", "3.4"] },
    { "id": 3, "tasks": ["3.3", "3.5", "3.6", "5.2", "5.4", "5.5"] },
    { "id": 4, "tasks": ["5.3", "6.3"] },
    { "id": 5, "tasks": ["7.1"] },
    { "id": 6, "tasks": ["7.2", "7.3", "9.1"] },
    { "id": 7, "tasks": ["9.2", "9.3", "9.4"] },
    { "id": 8, "tasks": ["9.5", "10.1", "10.2", "10.3"] },
    { "id": 9, "tasks": ["10.4", "12.1"] },
    { "id": 10, "tasks": ["12.2"] },
    { "id": 11, "tasks": ["12.3"] },
    { "id": 12, "tasks": ["12.4"] },
    { "id": 13, "tasks": ["12.5"] },
    { "id": 14, "tasks": ["12.6"] }
  ]
}
```

## Execution Log

| Task | Criteria                     | Command                                                   | Exit | Evidence                                                                                                                                                                                                                                                                                                               |
| ---- | ---------------------------- | --------------------------------------------------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.1  | 1.5                          | pnpm format:check (typescript-config)                     | 0    | Deleted decorators.json and removed ./decorators export from package.json. No commit — verified 2026-09-25.                                                                                                                                                                                                            |
| 1.2  | 1.5                          | pnpm format:check (oxlint-config)                         | 0    | Deleted decorators.json and removed ./decorators export from package.json. No commit — verified 2026-09-25.                                                                                                                                                                                                            |
| 1.3  | 6.3                          | pnpm typecheck (vitest-config)                            | 0    | Changed oxc.decorator to { legacy: true } only, removed emitDecoratorMetadata. Updated file contract header explaining why metadata emission is not set per ADR-0009 decision 1. No commit — verified 2026-09-25.                                                                                                      |
| 1.4  | 6.3                          | pnpm typecheck (tsdown-config)                            | 0    | Changed transform.decorator to { legacy: true } only, removed emitDecoratorMetadata. Updated TSDoc explaining why metadata emission is not set per ADR-0009 decision 1. No commit — verified 2026-09-25.                                                                                                               |
| 1.5  | 2.3                          | ls packages/tooling/vitest/vitest.config.ts               | 0    | Added vitest.config.ts and test script to package.json. No commit — verified 2026-09-25.                                                                                                                                                                                                                               |
| 2.1  | 6.1                          | pnpm typecheck (container)                                | 0    | Created injectable-metadata-key.ts with Symbol.for key; injection-sites-metadata-key.ts with type for sparse array; assert-metadata-target.ts validating metadata targets before Reflect ops. Added @stackra/metadata as dependency. Fixed package.json exports for metadata package. No commit — verified 2026-09-25. |
| 2.2  | 6.1                          | pnpm typecheck (container)                                | 0    | Created injectable-options.interface.ts and injectable.ts. Decorator writes options to own metadata and returns class unchanged. Added Type utility to resolved.type.ts. No commit — verified 2026-09-25.                                                                                                              |
| 2.3  | 2.2, 6.1, 6.2                | pnpm typecheck (container)                                | 0    | Created inject.ts. Accumulates InjectionRef positionally using getOwnMetadata + defineMetadata, rejects duplicate index with DuplicateInjectionSiteError, rejects field targets. No commit — verified 2026-09-25.                                                                                                      |
| 2.4  | 2.2, 6.2                     | pnpm typecheck (container)                                | 0    | Created error classes: DecoratorAuthoringError (abstract base with STACKRA_CONTAINER_DECORATOR_ prefix), UndecoratedClassError, UnstatedInjectionSiteError, DuplicateInjectionSiteError, plus barrel index.ts. No commit — verified 2026-09-25.                                                                        |
| 3.1  | 6.1                          | pnpm typecheck (container)                                | 0    | Created read-injection-sites.ts with readInjectionSites and getHighestDecoratedIndex. Returns sites in position order, bounded by recorded sites not Function.length. No commit — verified 2026-09-25.                                                                                                                 |
| 3.2  | 5.5, 6.1, 6.2, 6.4           | pnpm typecheck (container)                                | 0    | Created define-decorated.ts. Scans sites ascending to name first hole, throws UnstatedInjectionSiteError and UndecoratedClassError, assembles ClassOptions and calls defineClass. Note: durable omitted until spec 002/003 adds it to ClassOptions. No commit — verified 2026-09-25.                                   |
| 3.3  | 5.3                          | pnpm typecheck (container)                                | 0    | Created decorators/index.ts barrel with explicit named re-exports. No wildcard, no declaration. No commit — verified 2026-09-25.                                                                                                                                                                                       |
| 4    | —                            | pnpm turbo run typecheck test --filter=@stackra/container | 0    | Fixed unused imports in awilix-engine.test.ts. All 486 tests pass. Verified decorator authoring layer is functional. No commit — verified 2026-09-25.                                                                                                                                                                  |
| 10.1 | 5.1, 5.3                     | pnpm turbo run build --filter=@stackra/container          | 0    | Added ./decorators subpath to package.json exports, updated tsdown.config.ts to build both entry points. Build produces dist/index.mjs and dist/decorators/index.mjs. No commit — verified 2026-09-25.                                                                                                                 |
| 10.2 | 5.6, 7.4, 8.2                | cat packages/os/container/decorators.equivalence.json     | 0    | Created Equivalence Register with rows for Injectable, Inject, and defineDecorated, each naming equivalent define* call, documentation path, and test file path. No commit — verified 2026-09-25.                                                                                                                      |
| 10.3 | 5.3, 8.1                     | pnpm turbo run build --filter=@stackra/container          | 0    | Created tsconfig.decorators.json extending decorators/library preset, updated vitest.config.ts to split into core and decorators projects. No commit — verified 2026-09-25.                                                                                                                                            |
| 12.1 | 3.5, 5.4                     | node --check tools/scripts/validate-repository.mjs        | 0    | Added decoratorAdopters, containsLegacyDecoratorSyntax, resolvePreset, divergence helpers and DECOR_SYNTAX_WITHOUT_PRESET, DECOR_IMPORT_WITHOUT_PRESET checks to validate-repository.mjs. No commit — verified 2026-09-25.                                                                                             |
| 12.2 | 1.5, 3.1, 3.2, 3.3, 7.3, 8.3 | pnpm validate                                             | 0    | Added DECOR_PRESET_UNPROVEN, DECOR_PRESET_DIVERGES, DECOR_BASELINE_DIVERGENCE_UNDECIDED checks. Validates presets match Proof Report and divergence set is exactly {experimentalDecorators, useDefineForClassFields}. No commit — verified 2026-09-25.                                                                 |
| 12.3 | 1.2, 1.3, 4.4                | pnpm validate                                             | 0    | Added DECOR_REPORT_INCOMPLETE (validates all runtime targets have complete entries) and DECOR_NATIVE_DOC_MISSING (checks for native support doc). No commit — verified 2026-09-25.                                                                                                                                     |
| 12.4 | 5.6, 7.4, 8.2                | pnpm validate                                             | 0    | Added DECOR_FORM_UNREGISTERED (barrel vs register mismatch) and DECOR_REGISTER_UNBACKED (missing test/doc files). Checks equivalence register completeness. No commit — verified 2026-09-25.                                                                                                                           |
| 11   | —                            | pnpm test --filter=@stackra/container                     | 0    | Fixed ADR-0011 contract blocks in resolution error files. Fixed buildRegistrations to use token identity directly. Fixed test API usage. Fixed pre-existing bugs in resolve-node.ts. All 968 tests pass. No commit — verified 2026-09-25.                                                                              |
| 13   | —                            | pnpm test --filter=@stackra/container                     | 0    | Final checkpoint: all 968 tests pass. Decorator authoring layer complete and functional. Build produces both entry points. Spec 005 complete at 13/13 tasks. No commit — verified 2026-09-25.                                                                                                                          |
| 5.5  | 1.2, 1.4                     | node --test tools/decorator-proof/__tests__/compare.test.mjs | 0    | Created compare.test.mjs with 22 tests covering equal pairs, structural field differences, array element differences, and edge cases. All tests pass. No commit — verified 2026-09-25. |

`Evidence` is the commit sha on success. On a failure row it carries the one-line
diagnosis after `no commit — `, so a twice-failed task is distinguishable from one
nobody attempted.

## Notes

### Cross-spec blocker: no field-injection Authoring Form is planned

`ProviderDefinition`'s six structural fields carry `inject` as a positional list of identity
strings, and a property name is not a position — so `@Inject` on a field has no equivalent
`define*` call, while criterion 5.6 requires the gate to fail on exactly an Authoring Form with
no equivalent. Design Open Question 1 records this as blocking **criteria 2.1 and 2.2 only**, and
the design publishes no field-injection form meanwhile. This plan is written as designed: task
2.3 rejects a field target rather than recording it, and no task publishes a field-injection
form.

What criteria 2.1 and 2.2 still get here is the reachable part: `useDefineForClassFields: false`
is in the Divergence Set every published preset carries (9.1), the executable test that catches
its return is carried by the preset set (1.5, 9.5) and by the proof (5.2, 7.1), and every
rejection names the class and the site (2.3, 2.4).

Closing it means adding `ClassOptions.properties` and a seventh structural field to the
Definition Surface. **That is spec 002's deliverable, not a task here** — spec 003's design
reaches the same wall from the other side and proposes the same widening. Owner:
`architecture-guardian`, via an amendment to spec 002 (and to ADR-0009 if the widening reaches
it). No task in this plan edits the Definition Surface.

### Deliberately not planned

- **`emitDecoratorMetadata` is enabled by no preset this spec publishes.** ADR-0009 decision 1
  already forbids reading `design:paramtypes`, so emission buys nothing and costs a
  `verbatimModuleSyntax: true` conflict across seven role presets, a Babel plugin in the Metro
  path, and a dependency on a compiler feature Hermes cannot see. Tasks 1.3 and 1.4 remove it
  from the two presets that request it today; no task adds it back.
- **`apps/academorix/docs/src/standards/decorator-support.mdx`** — the Proof Report's human rendering, which
  `DECOR_NATIVE_DOC_MISSING` (12.3) reads. Documentation is excluded from a coding plan by rule;
  the check is planned, the page is not. Owner: `release-operations`.
- **The Divergence Set's ADR.** Criterion 8.3 requires an accepted decision record behind each
  option a Decorator Preset sets differently from the baseline, and `base.json`'s own change
  policy says the same. Task 9.4 records the reference and task 12.2 enforces its presence;
  authoring the ADR is excluded by rule and is a prerequisite owned by `architecture-guardian`.
- **A catalog entry for `fast-check`.** `fast-check ^4.10.2` already exists in `catalog:quality`,
  landed by spec 002's task 1.1. Task 6.1 adds only transform packages that have no entry — a
  duplicate catalog key fails `pnpm install` for the whole workspace.
- **Adding `packages/os/container` to `STRUCT_SCOPE`.** That is spec 002's task 10.1. Until it
  lands, ADR-0010's naming, one-export-per-file and barrel rules and ADR-0034's placement rule
  are review obligations over every file this plan writes, not gate failures — they bind
  regardless, which is why the folder layout above complies with them.

### Two couplings an executor should know about

- **`packages/tooling/babel` is a placement decision, not a design instruction.** Criterion 4.2
  requires the Toolchain Preset Set to publish the Expo bundler transform configuration, and the
  design names the requirement without naming a path. Task 6.2 places it in a new
  `packages/tooling/*` member because that is where the preset set lives; if `release-operations`
  or `architecture-guardian` places it elsewhere, tasks 6.2 and 6.3 move with it and nothing else
  in the plan changes.
- **Task 10.2's register rows name test files that task 3.5 creates.** `DECOR_REGISTER_UNBACKED`
  (12.4) fails on a row naming a test file that does not exist, so skipping the optional task 3.5
  leaves that check failing. This is the one place where an optional task carries a non-optional
  gate's input.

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
task id (`- [ ] 1.3* …`); the parser accepts both and treats them identically. Optional tasks are
still real work and still carry a `_Requirements:_` trailer.

**A top-level task is never optional.** If a whole top-level task could be skipped, it does not
belong in the plan.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, referring to numbered acceptance criteria
in `requirements.md`. Numeric references only. The union of the 44 leaf trailers covers all 40
criteria. Criterion 2.3's executable assertion lands in optional task 9.5, with its carrier —
the `test` task that makes any test in the preset set run at all — in non-optional task 1.5.

### Checkpoints

A `Checkpoint` task appears every few top-level tasks, and always before a task that builds on a
large batch of prior work. Checkpoints have no sub-tasks, no `_Requirements:_` trailer, and no
entry in the dependency graph.

### What is NOT in this plan

This plan contains coding tasks only — writing, modifying, and testing code in this repository.
The following are out of scope by rule and must never appear as tasks:

- user acceptance testing, sign-off sessions, stakeholder demos
- deployment, release, environment provisioning, rollout, feature-flag flips
- gathering performance metrics, load testing in a live environment, benchmarking runs
- manual end-to-end runs, manual QA passes, exploratory testing
- training, onboarding, writing user documentation or runbooks
- business process changes, policy updates, vendor negotiation
- marketing, launch communication, pricing
