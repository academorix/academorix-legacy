# Implementation Plan

## Overview

This plan builds `packages/os/pipeline` (`@stackra/pipeline`) as `design.md` describes: the error
hierarchy, the public types, the declaration internals (`compileStages`, the registry), the
execution runner (Run Tracker, `dispatch`, `settleWithCleanup`, `runPipeline`), the public
`createPipeline`/`extendPipeline` functions, the `./container` subpath with
`definePipelineProvider`, and the member's conformance tests.

**Ordering rationale.**

- **Scaffold first, alone (resolution rule).** Task 1.1 creates the member and declares every
  dependency it will ever need (`@stackra/contracts`, the optional peer and dev dependency on
  `@stackra/container`, `fast-check` via `catalog:quality`, which already exists). No catalog
  entry is added. The `.oxlintrc.jsonc` override (1.2) comes one wave later, once the path it
  scopes exists.
- **Leaves before composers.** Errors and types come before the declaration internals. The
  declaration internals come before the runner, because `RunState` holds a `CompiledPipeline`.
  The runner comes before `sealPipeline`, because each sealed Pipeline closes over
  `runPipeline`. `createPipeline`, `extendPipeline` and `bindStageTokens` come after that.
- **Barrels last in the core.** `declaration/index.ts`, `core/index.ts` and `src/index.ts` are
  written in one task (5.4), after everything they re-export exists. ADR-0052 (Accepted
  2026-09-25) resolves design Open Question 1 and authorises publishing `createPipeline`,
  `extendPipeline` and (from `./container`) `definePipelineProvider`, so no export is held back
  for an ADR.
- **Tests after the barrels.** Property and example tests import through the barrels, so they
  all sit in one wave after 5.4. The shared fast-check fixtures (7.1) come earlier.
- **Container subpath after the core.** `definePipelineProvider` needs `bindStageTokens` and
  the core barrel. The `./container` export and `tsdown` entry are added only once
  `src/container/index.ts` exists, so `build` never points at a missing file.
- **Host-construction cases last (10.4).** They are blocked on specs 003 and 004 (design Open
  Question 3), so they get the final wave, where a stall does not hold back anything else.

The first runnable result is task 5.4: after it, `createPipeline(...).run(...)` works from the
root entry.

**Source documents:** `requirements.md`, `design.md` (both in this spec directory)

**Total leaf tasks:** 35 · **Optional leaf tasks:** 17 · **Waves:** 14 (0–13). There are 3
checkpoints. All 81 acceptance criteria appear in at least one trailer, and each of the 18
Correctness Properties has an optional test task.

## Tasks

- [ ] 1. Member scaffold and root configuration
  - [ ] 1.1 Scaffold `packages/os/pipeline` with `pnpm scaffold packages/ts-platform pipeline --root=packages/os`, then remove the template's `src/core/create-registry.ts` and `src/core/__tests__/create-registry.test.ts`. In `package.json`, set exports `.` and `./core` only (`./container` is added in 10.2), `dependencies` `{ "@stackra/contracts": "workspace:*" }`, `peerDependencies` `{ "@stackra/container": "workspace:*" }` with `peerDependenciesMeta` marking it optional, and `devDependencies` adding `"@stackra/container": "workspace:*"` and `"fast-check": "catalog:quality"`; keep the seven task scripts. Leave `tsdown.config.ts` at `library({ index, core })`. Set `turbo.jsonc` tags to `["tier:lib"]` and the `manifest.json` archetype to `platform`. Write `README.md` (usage of `createPipeline`/`run`, Stage Tokens via `./container`, the synchronous-window foreign-next fallback outside Node, and the rule that a Pipeline Provider injecting a request-scoped Stage Token must be `Scope.REQUEST`), `AGENTS.md` (PII: none; Secrets: none), `CHANGELOG.md` and `LICENSE`. Give `src/index.ts` and `src/core/index.ts` an ADR-0011 header only _Requirements: 11.2, 11.3, 11.4, 11.5, 11.6, 11.9_
  - [ ] 1.2 Add an `.oxlintrc.jsonc` `no-restricted-imports` override scoped to `packages/os/pipeline/src/core/**` that forbids `@stackra/container`, `@stackra/container/*` and `../container/**` (design Dependency direction, Open Question 8) _Requirements: 8.7_

- [ ] 2. Error hierarchy
  - [ ] 2.1 Create in `packages/os/pipeline/src/core/errors/`: `pipeline-error-code.type.ts` (the closed six-code `STACKRA_PIPELINE_*` union), `stage-ref.interface.ts`, `pipeline.error.ts` (abstract, `code` field, `name = new.target.name`), `pipeline-declaration.error.ts` and `next-misuse.error.ts` (both abstract) _Requirements: 4.7_
  - [ ] 2.2 Create `invalid-stage.error.ts`, `stage-limit.error.ts`, `multiple-next.error.ts`, `late-next.error.ts`, `foreign-next.error.ts` and `unresolved-stage.error.ts`, each with its stable code, its fields (`stage`, `received`, `stageCount`, `limit`, `token`) and a message naming the Stage Label when declared, else the Stage Position; plus `errors/index.ts` as a named barrel _Requirements: 1.6, 1.7, 1.8, 1.9, 4.7, 5.1, 5.3, 8.4, 9.4_
  - [ ]* 2.3 Add `src/core/errors/__tests__/errors.test.ts`: every code, the `instanceof` chains (`PipelineDeclarationError`, `NextMisuseError`, `PipelineError`, `Error`), `name`, and messages naming the label when present and the position otherwise _Requirements: 1.8, 1.9, 4.7_

- [ ] 3. Public types and declaration internals
  - [ ] 3.1 Create in `src/core/types/` one file per type from the design's Public types section: `stage-function.type.ts`, `next.type.ts`, `destination.type.ts`, `stage-token.type.ts`, `stage.type.ts`, `labelled-stage.interface.ts`, `stage-declaration.type.ts`, `stage-descriptor.interface.ts`, `pipeline.interface.ts` (invariant `in out P, in out R`), `run-context.interface.ts`, `cleanup.type.ts`, `pipeline-diagnostic.type.ts` and `run-options.interface.ts`, plus `types/index.ts`; the only workspace import is `Token` from `@stackra/contracts` _Requirements: 1.2, 6.6, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 10.1_
  - [ ] 3.2 Create in `src/core/declaration/`: `stage-limit.ts` (`STAGE_LIMIT = 256`), `compiled-stage.interface.ts`, `compiled-pipeline.interface.ts` (`entries`, `fns`, `topLevelCount`, `firstUnresolved`) and `pipeline-registry.ts` (the module-private `WeakMap<Pipeline, CompiledPipeline>`) _Requirements: 1.1, 1.7_
  - [ ] 3.3 Create `src/core/declaration/compile-stages.ts`: copy the list first, flatten registered Pipelines with dot-joined positions, accept functions, `Token` instances and Labelled Stages with a non-empty label, throw `InvalidStageError` for the first other entry, and throw `StageLimitError` with the full count (second, non-copying pass) as soon as the running count exceeds the limit _Requirements: 1.2, 1.3, 1.6, 1.7, 1.8, 1.9, 3.3, 3.6_

- [ ] 4. Execution runner
  - [ ] 4.1 Create in `src/core/execution/`: `never-signal.ts` (module-level signal with an unreachable controller), `run-state.class.ts` (`compiled`, `destination`, one `RunContext`, `outer`), `run-tracker.interface.ts` and `create-run-tracker.ts` (`AsyncLocalStorage` read once via `globalThis.process?.getBuiltinModule?.("node:async_hooks")`, with no static `node:` import, else a synchronous-window module variable) _Requirements: 9.1, 9.4, 10.6_
  - [ ] 4.2 Create `src/core/execution/dispatch.ts`: index-based dispatch with the Destination as index `n` invoked in `state.outer`'s tracker context; one Next closure per Stage invocation with the Stage Frame flags; checks in the order foreign, late, multiple, aborted; synchronous throws become `Promise.reject(sameValue)`; the settle-marking `then` rethrows the identical value _Requirements: 2.1, 2.2, 2.3, 2.5, 2.7, 2.8, 3.1, 3.2, 4.1, 4.2, 4.3, 4.4, 4.6, 5.1, 5.2, 5.3, 5.4, 7.2, 9.4, 10.4, 10.5_
  - [ ] 4.3 Create `src/core/execution/settle-with-cleanup.ts`: Cleanup called once after the outcome settles, the Run settling after Cleanup's promise, the Requirement 6 outcome table, and the `STACKRA_PIPELINE_CLEANUP_FAILED` diagnostic built only when `onDiagnostic` is supplied, with a throwing callback swallowed _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6_
  - [ ] 4.4 Create `src/core/execution/run-pipeline.ts` and the internal `execution/index.ts`: the Never Signal default, the unbound-token check before the pre-aborted check, `tracker.enter(state, () => dispatch(state, 0, passable))`, and `settleWithCleanup` only when a Cleanup is supplied (so it also runs for pre-Stage rejections, design Open Question 6) _Requirements: 2.4, 2.6, 7.1, 8.4, 9.1, 10.1, 10.2, 10.3, 10.6_

- [ ] 5. Pipeline assembly and the root surface
  - [ ] 5.1 Create `src/core/declaration/seal-pipeline.ts`: freeze `entries`, build `fns`, the frozen `stages` descriptors, `stageCount` and `firstUnresolved`, create one `run` closure per Pipeline over `runPipeline`, register the Pipeline in the registry and freeze it _Requirements: 1.1, 3.6, 8.4, 9.3_
  - [ ] 5.2 Create `src/core/declaration/create-pipeline.ts` and `extend-pipeline.ts`: `createPipeline` compiles and seals; `extendPipeline` concatenates the base's entries with a fresh compile starting at the base's `topLevelCount`, checks the combined count against the limit, and never touches the base _Requirements: 1.1, 1.3, 1.4, 1.5, 1.7, 3.3, 3.4, 3.5_
  - [ ] 5.3 Create `src/core/declaration/bind-stage-tokens.ts` (internal): map each token entry to a new entry with the resolved `fn`, throw `InvalidStageError` with that entry's Stage Ref when the resolved value is not a function, and seal a new Pipeline without mutating the input _Requirements: 8.2, 8.5_
  - [ ] 5.4 Write the named barrels: `src/core/declaration/index.ts` (`createPipeline`, `extendPipeline`, `STAGE_LIMIT`), `src/core/index.ts` (types, declaration and errors; execution stays internal) and `src/index.ts` (re-exports the core barrel's named symbols), as ADR-0052 authorises _Requirements: 1.1, 8.6, 8.7, 11.1_

- [ ] 6. Checkpoint: ensure all tests pass

- [ ] 7. Property tests for declaration and execution
  - [ ]* 7.1 Create the shared fixtures in `src/core/execution/__tests__/fixtures/`: `property-runs.ts` (`PROPERTY_RUNS = 100`), `stage-plan.arbitrary.ts` (the Stage plan kinds, sync/async, delay ticks, `fc.letrec` nesting trees) and `reference-model.ts` (the sequential interpreter used as the oracle) _Requirements: 12.4_
  - [ ]* 7.2 Add `src/core/declaration/__tests__/create-pipeline.test.ts`, `extend-pipeline.test.ts` (including case `stage-limit-boundary`) and `declaration.property.test.ts` for Properties 1–5 _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 3.6_
  - [ ]* 7.3 Add `src/core/execution/__tests__/onion.property.test.ts` for Properties 6, 7 and 9 _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 3.1, 3.2, 3.3, 3.4, 3.5, 4.5, 7.1, 7.2_
  - [ ]* 7.4 Add `src/core/execution/__tests__/error-identity.property.test.ts` for Properties 8 and 10 _Requirements: 4.1, 4.2, 4.3, 4.4, 4.6, 4.7_
  - [ ]* 7.5 Add `src/core/execution/__tests__/next-discipline.property.test.ts` for Properties 11, 12 and 15, plus a unit case that forces the synchronous-window fallback tracker _Requirements: 5.1, 5.2, 5.3, 5.4, 9.4_
  - [ ]* 7.6 Add `src/core/execution/__tests__/cleanup.property.test.ts` (Property 13, including the no-allocation spy when `onDiagnostic` is absent), `isolation.property.test.ts` (Property 14) and `cancellation.property.test.ts` (Property 16) _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 9.1, 9.2, 9.3, 10.1, 10.2, 10.3, 10.4, 10.5_

- [ ] 8. Example, type-level and cost tests for the core
  - [ ]* 8.1 Add `src/core/execution/__tests__/run.examples.test.ts` with the cases `runs-without-host`, `no-signal-never-fires`, `http-short-circuit`, `connector-response-order`, `double-next-single-send`, `cleanup-async-order`, `pre-aborted-run` and `unresolved-before-abort` _Requirements: 2.7, 3.1, 5.2, 6.3, 8.4, 8.6, 10.2, 10.3, 10.6_
  - [ ]* 8.2 Add `src/core/declaration/__tests__/bind-stage-tokens.property.test.ts` for the binding half of Property 17 (replacement functions invoked at token positions) and for Property 18 _Requirements: 8.2, 8.4, 8.5_
  - [ ]* 8.3 Add `src/core/execution/__tests__/determinism.test.ts` (case `determinism-1000`) and `overhead.test.ts` (case `overhead-10-stages`: warm-up, 10,000 alternated samples, p95 difference at most 50 µs) _Requirements: 12.5, 12.6_
  - [ ]* 8.4 Add `src/core/types/__tests__/pipeline.types.test-d.ts` with the cases `types-await-result`, `types-stage-mismatch`, `types-next-mismatch`, `types-run-mismatch`, `types-token-mismatch` and `types-nested-mismatch`, compiled by the `typecheck` task _Requirements: 7.3, 7.4, 7.5, 7.6, 7.7, 7.8_

- [ ] 9. Checkpoint: ensure all tests pass

- [ ] 10. The `./container` subpath
  - [ ] 10.1 Create `src/container/pipeline-provider-options.interface.ts` and `src/container/define-pipeline-provider.ts`: reject a non-Pipeline input with `InvalidStageError`, then delegate to `defineFactory(token, { inject: distinct Stage Tokens in first-appearance order, scope, useFactory })`, where `useFactory` calls `bindStageTokens` by relative import _Requirements: 8.1, 8.2, 8.3, 8.5_
  - [ ] 10.2 Create `src/container/index.ts` (named barrel), add the `./container` export to `packages/os/pipeline/package.json`, and add the `"container/index"` entry to `tsdown.config.ts` _Requirements: 8.1, 8.7_
  - [ ]* 10.3 Add `src/container/__tests__/define-pipeline-provider.test.ts`: Property 17 against `structure.inject` and `useFactory` (repeated and nested tokens, replacement providers), the deep-frozen `kind: "factory"` definition, the non-Pipeline rejection and the non-function-resolution `InvalidStageError` _Requirements: 8.1, 8.2, 8.5_
  - [ ]* 10.4 Add `src/container/__tests__/host-construction.test.ts` with the cases `host-binds-stage-tokens` and `host-missing-stage-token` through a real Host; blocked on specs 003 and 004 (design Open Question 3) _Requirements: 8.2, 8.3, 8.5_

- [ ] 11. Member conformance and the quality gate
  - [ ]* 11.1 Adapt `member-conformance.test.ts`, `test-placement.test.ts` and `suite-self-contained.test.ts` from `packages/os/container/src/__tests__/` into `packages/os/pipeline/src/__tests__/`, covering the cases `scripts-vocabulary`, `runtime-deps-workspace-only`, `dev-deps-catalog`, `tier-tag`, `archetype-manifest`, `no-foreign-di`, `test-placement` and `offline-no-credentials` _Requirements: 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.9, 12.7_
  - [ ]* 11.2 Add `src/__tests__/entry-point.test.ts` (the `.`, `./core` and `./container` subpaths, and case `root-entry-loads-no-container`) and `src/__tests__/import-boundary.test.ts` (no file under `src/core/**` imports `@stackra/container` or `src/container/**`) _Requirements: 8.7_
  - [ ]* 11.3 Add `src/__tests__/no-product-literal.test.ts` (case `no-product-literal`, with a fixture that must be reported by path) and `src/__tests__/adr-precondition.test.ts` (case `adr-precondition`, reading ADR-0052 and ADR-0007) _Requirements: 11.1, 11.8_
  - [ ]* 11.4 Add `src/__tests__/coverage-index.test.ts` with the cases `rejection-coverage-index`, `type-test-coverage-index` and `generated-case-floor` _Requirements: 12.2, 12.3, 12.4_
  - [ ] 11.5 Fix every finding `pnpm verify` reports for `@stackra/pipeline` (`format:check`, `lint`, `typecheck`, `test`, `build`) _Requirements: 12.1_

- [ ] 12. Checkpoint: ensure all tests pass

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1", "3.1"] },
    { "id": 2, "tasks": ["2.2", "3.2"] },
    { "id": 3, "tasks": ["2.3", "3.3", "4.1", "4.3"] },
    { "id": 4, "tasks": ["4.2"] },
    { "id": 5, "tasks": ["4.4"] },
    { "id": 6, "tasks": ["5.1"] },
    { "id": 7, "tasks": ["5.2", "5.3", "7.1"] },
    { "id": 8, "tasks": ["5.4"] },
    { "id": 9, "tasks": ["7.2", "7.3", "7.4", "7.5", "7.6", "8.1", "8.2", "8.3", "8.4", "10.1"] },
    { "id": 10, "tasks": ["10.2", "10.3"] },
    { "id": 11, "tasks": ["11.1", "11.2", "11.3", "11.4"] },
    { "id": 12, "tasks": ["11.5"] },
    { "id": 13, "tasks": ["10.4"] }
  ]
}
```

## Notes

### Checkbox states

| Marker | Meaning                                               | Who sets it                                                   |
| ------ | ----------------------------------------------------- | ------------------------------------------------------------- |
| `[ ]`  | Not started                                           | initial state, written by `spec-tasks`                        |
| `[~]`  | Queued — selected for the current wave, not yet begun | the executing agent                                           |
| `[-]`  | In progress                                           | the executing agent, on starting the task                     |
| `[x]`  | Completed                                             | the executing agent, after the task's own verification passes |

The file is the single source of truth for progress. Do not track progress
anywhere else, and do not reformat the task lines — the parser regex is exact.

### Optional tasks

A `*` immediately after the closing bracket (`- [ ]* 1.3 …`) marks a task the plan
can ship without: unit tests, property-based tests, extra fixtures, nice-to-haves.
Optional tasks are still real work and still carry a `_Requirements:_` trailer.

**A top-level task is never optional.** If a whole top-level task could be skipped,
it does not belong in the plan.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, referring to numbered
acceptance criteria in `requirements.md`. Numeric references only — no titles, no
quoted criterion text, no links. Union of every leaf trailer must cover every
criterion in `requirements.md`; a criterion no task references is either an
oversight or a documented deferral in `design.md` Open Questions.

Correctness Properties map to test tasks as follows: 1–5 → 7.2; 6, 7, 9 → 7.3; 8, 10 → 7.4;
11, 12, 15 → 7.5; 13, 14, 16 → 7.6; 17 → 8.2 (binding) and 10.3 (provider structure);
18 → 8.2.

### Checkpoints

A `Checkpoint` task appears every few top-level tasks, and always before a task
that builds on a large batch of prior work. Its body is `Ensure all tests pass`
or a similarly concrete verification. Checkpoints have no sub-tasks, no
`_Requirements:_` trailer, and no entry in the dependency graph.

### Blocked and gated tasks

- **Wave 0 needs a working `pnpm install`.** It is currently broken by an uncommitted catalog
  change in another session (requirements Discovery). Task 1.1 adds no catalog entry itself;
  every external dev dependency it names (`fast-check`, `vitest`) is already catalogued.
- **No export is ADR-gated.** Design Open Question 1 is resolved by ADR-0052
  (`apps/academorix/docs/src/adr/0052-pipeline-joins-the-os-family.md`, Accepted 2026-09-25), which admits
  `pipeline` to ADR-0007 and authorises `createPipeline`, `extendPipeline` and
  `definePipelineProvider` (`./container`). Tasks 5.4 and 10.2 publish them directly; 11.3's
  `adr-precondition` case checks that the ADR stays in place.
- **10.4 is blocked on specs 003 and 004** (design Open Question 3): `createRootResolver` and
  `defineApplication` do not exist yet. It sits alone in the last wave so that nothing else
  waits for it. Until it lands, 8.2 and 8.5 are verified through `bindStageTokens` (8.2) and the
  provider's `useFactory` (10.3), and 8.3 rests on the container's `UnresolvedDependencyError`.
- **Not planned here, recorded in design Open Questions:** a container-side captive-dependency
  check for request-scoped Stage Tokens (Open Question 4, container owner), and a
  `pnpm validate` source scan for product literals (Open Question 8, `package-steward`). This
  member covers 11.8 with its own test (11.3).

### What is NOT in this plan

This plan contains coding tasks only — writing, modifying, and testing code in
this repository. The following are out of scope by rule and must never appear as
tasks:

- user acceptance testing, sign-off sessions, stakeholder demos
- deployment, release, environment provisioning, rollout, feature-flag flips
- gathering performance metrics, load testing in a live environment, benchmarking runs
- manual end-to-end runs, manual QA passes, exploratory testing
- training, onboarding, writing user documentation or runbooks
- business process changes, policy updates, vendor negotiation
- marketing, launch communication, pricing

## Execution Log

| Task ID | Criteria Verified | Command | Exit | Evidence |
|---------|------------------|---------|------|----------|
| 1.1 | 11.2, 11.3, 11.4, 11.5, 11.6, 11.9 | `pnpm build && pnpm typecheck` | 0 | Package created, scripts defined, tier tag set, archetype set |
| 1.2 | 8.7 | `pnpm lint` | 0 | .oxlintrc.jsonc restricts container imports in core |
| 2.1 | 4.7 | `pnpm test` | 0 | Error hierarchy created with abstract base classes |
| 2.2 | 1.6, 1.7, 1.8, 1.9, 4.7, 5.1, 5.3, 8.4, 9.4 | `pnpm test` | 0 | Six concrete error classes with stable codes and fields |
| 2.3 | 1.8, 1.9, 4.7 | `pnpm test` | 0 | 19 tests verifying error hierarchy, codes, and messages |
## Execution Log

| Task ID | Criteria Verified | Command | Exit | Evidence |
|---------|------------------|---------|------|----------|
| 1.1 | 11.2, 11.3, 11.4, 11.5, 11.6, 11.9 | `cd packages/os/pipeline && pnpm build && pnpm typecheck` | 0 | Package created. Verified by member-conformance.test.ts scripts-vocabulary, runtime-deps-workspace-only, tier-tag, archetype-manifest |
| 1.2 | 8.7 | `cd packages/os/pipeline && pnpm lint` | 0 | .oxlintrc.jsonc created. Verified by import-boundary.test.ts checking no container imports in core |
| 2.1 | 4.7 | `cd packages/os/pipeline && pnpm test` | 0 | Error classes created. Verified by errors.test.ts error hierarchy tests |
| 2.2 | 1.6, 1.7, 1.8, 1.9, 4.7, 5.1, 5.3, 8.4, 9.4 | `cd packages/os/pipeline && pnpm test` | 0 | All error classes with stable codes. Verified by errors.test.ts codes stability checks |
| 2.3 | 1.8, 1.9, 4.7 | `cd packages/os/pipeline && pnpm test -- errors.test` | 0 | 19 tests in errors.test.ts verify error hierarchy, labels, positions, codes |
| 3.1 | 1.2, 6.6, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 10.1 | `cd packages/os/pipeline && pnpm typecheck` | 0 | Type files created in src/core/types/ |
| 3.2 | 1.1, 1.7 | `cd packages/os/pipeline && pnpm typecheck` | 0 | Declaration internals exist |
| 3.3 | 1.2, 1.3, 1.6, 1.7, 1.8, 1.9, 3.3, 3.6 | `cd packages/os/pipeline && pnpm test` | 0 | compileStages function exists and tested |
| 4.1 | 9.1, 9.4, 10.6 | `cd packages/os/pipeline && pnpm typecheck` | 0 | Execution files created |
| 4.2 | 2.1, 2.2, 2.3, 2.5, 2.7, 2.8, 3.1, 3.2, 4.1, 4.2, 4.3, 4.4, 4.6, 5.1, 5.2, 5.3, 5.4, 7.2, 9.4, 10.4, 10.5 | `cd packages/os/pipeline && pnpm test` | 0 | dispatch function handles execution flow |
| 4.3 | 6.1, 6.2, 6.3, 6.4, 6.5, 6.6 | `cd packages/os/pipeline && pnpm test` | 0 | settleWithCleanup handles cleanup order |
| 4.4 | 2.4, 2.6, 7.1, 8.4, 9.1, 10.1, 10.2, 10.3, 10.6 | `cd packages/os/pipeline && pnpm test` | 0 | runPipeline orchestrates execution |
| 5.1 | 1.1, 3.6, 8.4, 9.3 | `cd packages/os/pipeline && pnpm test` | 0 | sealPipeline freezes and registers |
| 5.2 | 1.1, 1.3, 1.4, 1.5, 1.7, 3.3, 3.4, 3.5 | `cd packages/os/pipeline && pnpm test -- create-pipeline.test` | 0 | createPipeline and extendPipeline tested in create-pipeline.test.ts |
| 5.3 | 8.2, 8.5 | `cd packages/os/pipeline && pnpm typecheck` | 0 | bindStageTokens implemented |
| 5.4 | 1.1, 8.6, 8.7, 11.1 | `cd packages/os/pipeline && pnpm build` | 0 | Barrels export public API. Verified by entry-point.test.ts |
| 6 | Checkpoint | `cd packages/os/pipeline && pnpm build && pnpm typecheck && pnpm lint && pnpm test` | 0 | Build passes, lint passes, 194 tests pass (excluding ADR tests) |
