# Implementation Plan

## Overview

This plan adds five subject folders — `engine/`, `deferred/`, `boundary/`, `plan/`, `runtime/` —
and thirteen error classes to the existing `@stackra/container` member that spec 002 creates,
turning Provider Definitions into instances. The order is dictated by the design's one-way
dependency direction read backwards: the Engine Port and the plain interfaces first (task 1,
and the interface leaves of tasks 3, 5, 6, 8), then the error set every rejection names
(task 2), then the pure lookups that decide Requirement 8 without an engine (task 5), then the
creation-time validator (task 6), then the resolvers and the recursion (task 8), and last the
Public Entry Point, the confinement diagnostic and the behavioural corpus that proves nothing
was delegated (task 10). Task 1.3 is the first task producing something runnable — after it a
`createAwilixEngine()` exists and the Engine Conformance Suite has a target, which is also how
design Open Question 2's unverified Awilix assumptions get answered. The graph has 9 waves;
wave 7 is the widest because every behavioural test file and the gate diagnostic become
writable at the same moment, once `createRootResolver` exists.

**Source documents:** `requirements.md`, `design.md` (both in this spec directory)

**Total leaf tasks:** 36 · **Optional leaf tasks:** 14 · **Waves:** 9

## Tasks

- [ ] 1. Bring the resolution engine into the member behind a five-operation port
  - [x] 1.1 Add an `awilix` entry to the default catalog in `pnpm-workspace.yaml` and reference it from `packages/os/container/package.json` as `"awilix": "catalog:"` in `dependencies` — one task over both files, because a member declaring `catalog:` before the catalog entry exists breaks `pnpm install` for the whole workspace; add no `allowBuilds` and no `minimumReleaseAgeExclude` entry (both are security approvals, not a task's to grant), name no decorator-metadata polyfill, and confirm the manifest's `exports` map declares `types` and `import` for the `.` subpath and no `require` _Requirements: 10.3, 10.4, 10.7, 11.4_
  - [x] 1.2 Write `src/engine/resolution-engine.interface.ts` (`IResolutionEngine` — `register`, `registerValue`, `isCached`, `resolve`, `evict`, `createScope`, `release`), `src/engine/engine-registration.interface.ts` (`EngineRegistration` — `lifetime` and an argument-less `construct`), and `src/engine/index.ts` as an explicit barrel naming both for in-member use only _Requirements: 9.1, 10.6_
  - [x] 1.3 Write `src/engine/create-awilix-engine.ts` — the only file in the member that imports the Third-Party Resolution Engine, exporting one factory whose declared return type is `IResolutionEngine`, registering each `EngineRegistration` as a custom resolver object, setting `InjectionMode.CLASSIC` per ADR-0009 §2 (inert under this design), and mapping `Scope.DEFAULT` to singleton, `Scope.TRANSIENT` to transient and `Scope.REQUEST` to scoped _Requirements: 9.2, 9.3, 9.5_
  - [x] 1.4* Write `src/engine/__tests__/engine-conformance.ts` as a factory over an `IResolutionEngine` carrying the five Engine Conformance Suite assertions (registration and caching, scope chain and ownership, cache observation, registration inheritance, release), and `src/engine/__tests__/awilix-engine.test.ts` running it against the adapter plus the `lifetime-mapping` case over all three `Scope` values _Requirements: 9.1, 9.5, 10.5_
  - [x] 1.5* Write `src/engine/__tests__/map-engine.fixture.ts` — the Bare Engine over two `Map`s, supplying registration, resolution, lifetime caching and a scope chain and nothing else — and `src/engine/__tests__/map-engine.test.ts` running the same conformance factory against it _Requirements: 9.1, 9.6, 10.5_

- [ ] 2. Write the Resolution Error tree
  - [x] 2.1 Write `src/errors/resolution.error.ts` (abstract `ResolutionError` with a `STACKRA_CONTAINER_${string}` `code`) and one file per subclass under ADR-0010's `<kebab-symbol>.error.ts` rule — `untokened-definition`, `unresolved-dependency`, `unsatisfiable-export`, `unregistered-token`, `token-not-visible`, `circular-dependency`, `asynchronous-provider`, `request-scope-required`, `resolver-disposed`, `duplicate-seed`, `deferred-reference`, `disposal-failed`, `unknown-boundary` — each carrying exactly the fields the Defect Catalogue assigns it and formatting its message from those fields _Requirements: 1.3, 1.5, 2.2, 2.5, 3.5, 4.3, 4.4, 4.7, 5.5, 5.6, 5.8, 6.1, 7.3, 7.5, 8.2, 8.7_
  - [x] 2.2 Extend `src/errors/index.ts` with explicit named re-exports of `ResolutionError` and the thirteen subclasses beside spec 002's `DefinitionError` tree — no declaration in the barrel, no wildcard re-export _Requirements: 10.6_
  - [x] 2.3* Write `src/errors/__tests__/resolution.error.test.ts`: every subclass extends `ResolutionError`, every `code` is unique across both error trees, every `code` carries the `STACKRA_CONTAINER_` prefix, and each message names the element its carried field holds _Requirements: 2.2, 2.5, 3.5, 4.7, 5.5, 5.6, 6.1, 7.3, 7.5, 8.2, 10.5_

- [ ] 3. Write the two Injection Markers
  - [x] 3.1 Write `src/deferred/forward-ref.ts` (`forwardRef<T>(read)` returning a `ForwardReference<T>` and leaving `read` uninvoked) and `src/deferred/optional.ts` (`optional<T>(ref)` returning the optional-dependency marker), each declaring one exported symbol and the marker type it needs _Requirements: 1.4, 7.1_
  - [x] 3.2 Write `src/deferred/is-forward-reference.ts` and `src/deferred/is-optional-dependency.ts` as predicates over an unknown value, plus `src/deferred/index.ts` as an explicit barrel naming the four symbols _Requirements: 7.2, 10.6_
  - [x] 3.3* Write `src/deferred/__tests__/forward-ref.test.ts`, `optional.test.ts` and `markers.test-d.ts` — a marker keeps its Injection Ref's type, the predicates accept only their own marker, and the deferred thunk's invocation counter reads zero after construction of the marker _Requirements: 1.4, 7.1, 7.2, 10.5_

- [ ] 4. Checkpoint: ensure all tests pass

- [ ] 5. Build the boundary-partitioned registry
  - [x] 5.1 Write `src/boundary/resolution-boundary.interface.ts` (the seam spec 004 fills — `name`, `providers`, `imports`, `exports`, `global`), `boundary-import.type.ts`, `boundary-record.interface.ts`, `registration.interface.ts` and `registration-key.ts` (`"<boundary>#<identity>"`, the one place the key is spelled and the reason two boundaries declaring one Token get one instance each) _Requirements: 8.5, 10.6_
  - [x] 5.2 Write `src/boundary/build-boundary-records.ts` — collect registrations in supplied order into a map keyed by Token Identity so a later Provider Definition silently replaces an earlier one, dereference each `ForwardReference` boundary import exactly once, reduce each Export Set to identity strings — and `src/boundary/root-boundary.ts`, the synthetic record with empty registrations, empty exports and every record as a direct import in registration order _Requirements: 1.2, 7.4_
  - [x] 5.3 Write `src/boundary/visible-source.ts` (own declarations, then direct imports' Export Sets in declared order, then Globally Visible Boundaries' Export Sets, and no further — so a Token reachable only through an import's import is not visible), `src/boundary/export-source.ts` (follows re-export chains with a visited set so mutual re-exports terminate), and `src/boundary/index.ts` as an explicit barrel _Requirements: 8.1, 8.3, 8.4, 8.6, 10.6_
  - [x] 5.4* Write `src/boundary/__tests__/visible-source.test.ts`, `export-source.test.ts`, `build-boundary-records.test.ts` and `registration-key.test.ts` — Property 2 over random boundary graphs of 2–6 nodes with an independently recomputed expectation, Property 3's one-instance-per-declaring-boundary, Property 1's last-definition precedence, and the deferred boundary-import pair of Property 22 _Requirements: 1.2, 7.4, 8.1, 8.3, 8.4, 8.5, 8.6, 10.5_

- [-] 6. Build the Resolution Plan validator
  - [ ] 6.1 Write `src/plan/resolution-frame.interface.ts` (`{ boundary, identity }`), `src/plan/dependency-chain.interface.ts` (the ordered frames of a cycle, beginning and ending at the re-entered Token and naming each frame's declaring boundary) and `src/plan/resolution-plan.interface.ts` (the frozen records, the by-key index and the Root Boundary) _Requirements: 6.2, 6.4, 10.6_
  - [ ] 6.2 Write `src/plan/assert-tokens-present.ts`, rejecting a Provider Definition with no Token Identity and naming its boundary and its position in the supplied set, and `src/plan/assert-exports-satisfiable.ts`, rejecting a boundary that exports a Token no `exportSource` finds and naming the identity and the boundary _Requirements: 1.5, 8.7_
  - [ ] 6.3 Write `src/plan/assert-dependencies-visible.ts`, walking every registration's Injection List per position, rejecting a required position with no Visible Source while skipping positions the Structural Half records as optional and positions it records as deferred — the first task that reads the spec-002 amendment named in `## Notes` _Requirements: 1.3, 1.4_
  - [ ] 6.4 Write `src/plan/detect-cycles.ts` — an iterative depth-first search over `(boundary, identity)` nodes taking edges from each registration's Injection List in declared order, skipping every deferred position so a deferred edge is an edge the static graph does not have, visiting nodes in registration order so the first cycle found is a function of the input alone, and throwing a chain that begins and ends at the re-entered node _Requirements: 6.2, 6.3, 6.4_
  - [ ] 6.5 Write `src/plan/build-plan.ts`, running normalise → tokens present → exports satisfiable → dependencies visible → cycles → freeze in that fixed order so two defects in one boundary set always report the earlier stage, and `src/plan/index.ts` as an explicit barrel _Requirements: 1.3, 1.5, 6.3, 8.7, 10.6_
  - [ ] 6.6* Write `src/plan/__tests__/build-plan.test.ts`, `detect-cycles.test.ts` and `assert-dependencies-visible.test.ts` — Property 4 injecting one Creation Defect at a time into a well-formed boundary set and asserting the class, the `code`, the named fields, that no resolver is returned and that every factory counter reads 0; Property 19's static half over random cyclic graphs of 2–6 nodes across 1–3 boundaries entered from each node in turn; and Property 5's creation-side clause _Requirements: 1.3, 1.4, 1.5, 6.2, 6.3, 6.4, 8.7, 10.5_

- [ ] 7. Checkpoint: ensure all tests pass

- [ ] 8. Build the resolvers, the ledger and the resolution recursion
  - [ ] 8.1 Write `src/runtime/root-resolver.interface.ts` (`IRootResolver extends IContainerResolver`, with `id`, `view`, `createScope`, `dispose`), `child-scope.interface.ts` (`IChildScope extends IRequestContext`, whose `id` is the Child Scope identifier), `root-resolver-options.interface.ts` and `seeded-value.type.ts` _Requirements: 4.6, 9.1, 10.6_
  - [ ] 8.2 Write `src/runtime/construction-ledger.class.ts` — append-only, one entry per cached construction in Construction-completion Order carrying the key, the instance and the definition's Disposer, and never an entry for a Transient instance — and `src/runtime/run-disposal.ts`, walking the ledger in reverse, awaiting each Disposer's settlement before invoking the next, continuing past a thrower and rejecting once at the end with every failing Token Identity named _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_
  - [ ] 8.3 Write `src/runtime/container-runtime.class.ts` — one class serving as root and as Child Scope, holding the Open/Disposing/Disposed state machine, its own seed map rejecting a repeated Token Identity at creation, `view(boundary)`, `createScope(seeds)` refused once disposed, and a `dispose()` that returns the in-flight promise on a second call and invokes no Disposer once Disposed — and `src/runtime/scope-id.ts`, issuing an identifier from the root's counter that is distinct from the root's and from every sibling's _Requirements: 4.2, 4.5, 4.6, 4.7, 5.6, 5.7, 5.8_
  - [ ] 8.4 Write `src/runtime/resolve-node.ts` — the recursion carrying the Resolution Path as a parameter rather than as state: refuse when not Open, answer from this scope's or an ancestor's seeds, take `visibleSource` before the engine is touched, check the engine cache before resolving any dependency, reject a key already on the path with the chain, reject a Request-Lifetime Token requested at the root, resolve each Injection List position in ascending order reading a deferred position's thunk once and rejecting its throw or its unresolvable return, stage arguments with no `await` between the write and `engine.resolve`, reject a thenable in a synchronous mode and await it in the asynchronous one, evict the key on any throw after construction began, and append to the ledger only after construction completes and only for a non-Transient lifetime _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 3.1, 3.2, 3.3, 3.4, 3.5, 3.7, 4.3, 4.4, 6.1, 6.2, 6.4, 6.5, 7.2, 7.3, 7.5, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 11.1, 11.3_
  - [ ] 8.5 Write `src/runtime/create-root-resolver.ts` — a bare array becomes one implicit `"default"` boundary exporting every Token it declares, the validation pipeline runs to completion before the engine is created so a rejected boundary set never leaves a live engine, every registration is registered under its Registration Key with the lifetime its Provider Definition declares and `Scope.DEFAULT` where it declares none, no Provider Definition implementation is invoked and no `ForwardReference` thunk is read — and `src/runtime/index.ts` as an explicit barrel _Requirements: 1.1, 1.2, 1.3, 1.5, 3.6, 4.1, 6.3, 7.1, 8.7, 10.6_
  - [ ] 8.6* Write `src/runtime/__tests__/registration.test.ts` and `resolution.test.ts` — Property 1's last-definition precedence with earlier factories' counters at 0, Property 5's optional positions and optional-flagged requests, Property 6's positional arguments from the Injection List alone at lengths 0–6 with an arity-recording implementation, and Property 7's three operations over value-returning and thenable-returning implementations including a thenable reached transitively _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 10.5, 11.1, 11.3_
  - [ ] 8.7* Write `src/runtime/__tests__/lifetimes.test.ts` and `scopes.test.ts` — Properties 8 and 11 (one Default instance per Root Resolver, an omitted lifetime indistinguishable from a declared Default), Property 9 (n requests, n distinct Transient instances, counter at n), Property 10 (one instance per Child Scope, distinct across scopes, the root request throwing and constructing nothing), Property 12, Property 13's seed subtree with reseed shadowing and sibling absence, Property 14 over 1–50 scopes at random depths, and Property 15's duplicate seed _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_
  - [ ] 8.8* Write `src/runtime/__tests__/disposal.test.ts` — Property 16 over counter-instrumented, randomly-async Disposers asserting each cached instance disposed once, in the exact reverse of recorded completion order, with no overlap between one Disposer's settlement and the next's start and nothing disposed that another resolver cached; Property 17's failing subset named exactly; and Property 18's inert resolver, including a second `dispose()` settling as the first did _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8_
  - [ ] 8.9* Write `src/runtime/__tests__/concurrency.test.ts` — Properties 8, 9 and 16 under random interleavings of 1–20 synchronous and asynchronous requests across the root and 0–3 scopes, asserting one construction for a Default Lifetime token, n for a Transient one, and a disposal order still exactly the reverse of completion order _Requirements: 3.1, 3.2, 5.3, 5.4_

- [ ] 9. Checkpoint: ensure all tests pass

- [ ] 10. Publish the surface, enforce the confinement, and prove nothing was delegated
  - [ ] 10.1 Extend `src/index.ts` with explicit named re-exports of `createRootResolver`, `forwardRef`, `optional`, the boundary and resolver types and the thirteen resolution errors, keeping `IResolutionEngine`, `EngineRegistration` and `createAwilixEngine` off the Public Entry Point per ADR-0009 §2 and ADR-0037 Decision 3, with the ADR-0011 contract block intact and a TSDoc block on every newly exported symbol _Requirements: 9.2, 10.6_
  - [ ] 10.2 Add a `STRUCT_ENGINE_CONFINEMENT` diagnostic to `tools/scripts/validate-repository.mjs` whose predicate is "a file under a member declaring a confined dependency imports that dependency and is not the member's declared confinement point", declare `packages/os/container`'s confinement point as `src/engine/create-awilix-engine.ts`, and emit a message naming the offending file's path _Requirements: 9.4_
  - [ ] 10.3* Extend `tools/scripts/validate-repository.test.mjs` with a case asserting `STRUCT_ENGINE_CONFINEMENT` fires for a file importing the confined dependency outside the confinement point, and a case asserting it stays silent for the confinement point itself _Requirements: 9.4, 10.5_
  - [ ] 10.4* Write `src/__tests__/engine-confinement.test.ts`, walking every `.ts` file under `src/` and asserting exactly one names the Third-Party Resolution Engine in an import specifier, and extend `src/__tests__/entry-point.test.ts` with the Public Entry Point's symbol set and the assertion that no exported signature names an engine type _Requirements: 9.2, 9.3, 10.4, 10.5_
  - [ ] 10.5* Write `src/runtime/__tests__/behaviour-suite.ts` as a factory over an `IResolutionEngine` holding every Requirement 6, 7 and 8 case, the four files that run it against the Engine Adapter — `circular.test.ts` (Property 19's chain shape, boundary naming and equality across two consecutive attempts), `deferred.test.ts` (Property 20's read-late-read-once counters and Property 21's throwing and unresolvable thunks), `visibility.test.ts` (Property 2's non-transitive chain and Property 22's mutually-importing pair) — and `not-delegated.test.ts`, running the identical suite against the Bare Engine _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 7.1, 7.2, 7.3, 7.4, 7.5, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 9.6, 10.5_
  - [ ] 10.6* Extend `src/__tests__/member-conformance.test.ts` with the `member-placement`, `task-vocabulary`, `decorator-free-toolchain` and Properties 25, 26 and 29 cases, and `src/__tests__/test-placement.test.ts` to cover `.fixture.ts` alongside `.test.ts` and `.test-d.ts` _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.7, 11.2, 11.4_

- [ ] 11. Checkpoint: ensure all tests pass

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "3.1", "5.1", "6.1", "8.1"] },
    { "id": 1, "tasks": ["1.3", "2.1", "3.2"] },
    { "id": 2, "tasks": ["1.4", "2.2", "3.3", "5.2", "8.2"] },
    { "id": 3, "tasks": ["1.5", "2.3", "5.3"] },
    { "id": 4, "tasks": ["5.4", "6.2", "6.3", "6.4", "8.3"] },
    { "id": 5, "tasks": ["6.5", "8.4"] },
    { "id": 6, "tasks": ["6.6", "8.5"] },
    { "id": 7, "tasks": ["8.6", "8.7", "8.8", "8.9", "10.1", "10.2", "10.5"] },
    { "id": 8, "tasks": ["10.3", "10.4", "10.6"] }
  ]
}
```

## Execution Log

| Task    | Criteria                                                                                   | Command                                                                           | Exit | Evidence                                                                                                                                          |
| ------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.3     | 9.2, 9.3, 9.5                                                                              | `pnpm typecheck` & `pnpm test` (awilix-engine)                                    | 0    | packages/os/container/src/engine/create-awilix-engine.ts created; awilix dependency added; typecheck passes; lifetime mapping verified            |
| 1.4     | 9.1, 9.5, 10.5                                                                             | `pnpm test` (awilix-engine.test)                                                  | 0    | Engine conformance suite created; all 14 conformance tests + 9 lifetime/eviction/nested tests pass against Awilix adapter                         |
| 1.5     | 9.1, 9.6, 10.5                                                                             | `pnpm test` (map-engine.test)                                                     | 0    | Bare engine over two Maps created; 14 conformance tests pass; proves configured behaviors are not delegated to engine                             |
| 2.1-2.3 | 1.3, 1.5, 2.2, 2.5, 3.5, 4.3, 4.4, 4.7, 5.5, 5.6, 5.8, 6.1, 7.3, 7.5, 8.2, 8.7, 10.5, 10.6 | `pnpm typecheck` & `npx vitest run src/errors/__tests__/resolution.error.test.ts` | 0    | ResolutionError tree created with 13 subclasses; all 30 tests pass verifying hierarchy, code uniqueness, and message formatting                   |
| 3.1-3.3 | 1.4, 7.1, 7.2, 10.5, 10.6                                                                  | `pnpm typecheck` & `npx vitest run src/deferred/__tests__/`                       | 0    | Injection markers created (forwardRef, optional) with predicates; all 8 tests pass; type preservation verified; thunk not invoked at construction |

`Evidence` is the commit sha on success. On a failure row it carries the one-line
diagnosis after `no commit — `, so a twice-failed task is distinguishable from one
nobody attempted.

## Notes

### Blocked on a spec-002 amendment — read before starting task 6.3

Design Open Question 1 **blocks**, and what it blocks is another spec's deliverable. Spec 002's
`DefinitionStructure.inject` is `readonly string[]` and its `assertSerializable` walks exactly
six structural fields, so neither `optional(REF)` (criterion 1.4) nor `forwardRef(() => REF)`
(criteria 7.1–7.3, 7.5) can be recorded by a definition today. A deferred entry's identity is
unknowable at definition time — criterion 7.1 says so in as many words — so no encoding that
keeps `inject` a `string[]` exists.

The design proposes three additive changes to spec 002's `definition/` subject: `inject` widens
to `readonly (string | null)[]` where `null` marks a deferred position, a seventh structural
field `optional: readonly number[]` records the positions declared optional, and
`DefinitionImplementation` gains `deferred?: readonly { position: number; read: () => InjectionRef }[]`.

**Spec 002 is at stage `tasks` with its plan written and task 1.1 already `[x]`, so this is an
amendment to a live plan, not a free edit.** It is owned by `architecture-guardian` to approve
and by **spec 002 to implement, before spec 003's dependent tasks start**. No task in this plan
edits `packages/os/container/src/definition/**`, `src/identity/**` or `src/structure/**` — a
task here that wrote spec 002's definition layer would fork it silently.

Tasks that cannot start until the amendment has landed in spec 002:

| Task  | Why                                                                                            |
| ----- | ---------------------------------------------------------------------------------------------- |
| 6.3   | reads `structure.optional` to skip optional positions and `null` entries to skip deferred ones |
| 6.4   | skips deferred edges, which it can only recognise as `null` entries                            |
| 8.4   | reads `null` entries, `structure.optional` and `implementation.deferred` on every resolution   |
| 8.5   | must leave every `implementation.deferred` thunk uninvoked at creation (criterion 7.1)         |
| 3.3*  | its "marker inside a real Injection List" cases are rejected by today's `resolveInjectionList` |
| 6.6*  | Properties 4 and 5's deferred and optional cases                                               |
| 8.6*  | Property 5's optional positions                                                                |
| 10.5* | Properties 20, 21 and 22 — the whole of Requirement 7                                          |

Tasks 3.1 and 3.2 are **not** blocked: the two marker functions and their predicates are
self-contained and compile against `@stackra/contracts` alone. Task 5.2 is not blocked either —
it dereferences `ForwardReference` **boundary imports**, which never enter an Injection List.

### Two other cross-spec file overlaps, neither a fork

- **`src/errors/index.ts` (task 2.2) and `src/index.ts` (task 10.1)** are files spec 002 creates
  (its tasks 3.2 and 9.1). Both tasks here **extend** them with named re-exports and neither
  rewrites spec 002's entries. Sequence: spec 002's task must land first.
- **`tools/scripts/validate-repository.mjs` (task 10.2)** is the same file spec 002's task 10.1
  edits to add `packages/os/container` to `STRUCT_SCOPE`. That widening is **not replanned
  here** — it is spec 002's, and it is what turns criteria 10.4 and 10.6 from in-member tests
  (Properties 26 and 28, tasks 10.4* and 10.6*) into gate diagnostics. It also pulls
  `checkManifestStructure`'s manifest checks onto this member, so task 1.1's manifest edit must
  satisfy them. Task 10.2 adds a different, new diagnostic to that file; the two must not run
  concurrently.

`checkSurfaceManifest` is hardcoded to `packages/os/contracts` and returns early for every other
member, so **no `surface.json` is planned for this member** — it would be an unchecked file.
ADR-0010's file discipline (one export per file, `<kebab-symbol>.<kind>.ts`, explicit barrels,
no wildcard re-exports), ADR-0032's extension-free specifiers and ADR-0034's `__tests__/`
placement are written into the tasks because the ADRs bind, not because a gate catches them.

### Deliberate deviation from the design's folder tree, recorded

The design's tree places `resolution-frame.interface.ts` under `runtime/` while `plan/`'s
`DependencyChain` is declared over `ResolutionFrame`, and the design's own dependency direction
is `runtime/ → plan/`. Keeping it in `runtime/` would give `plan/` an import back into
`runtime/`. Task 6.1 therefore writes it as `src/plan/resolution-frame.interface.ts`; `runtime/`
reads it from `plan/`'s barrel. This is a one-file placement, not a design change — confirm it
at the implementation review.

### Criteria whose only task is an optional one

Three criteria are carried solely by `*` tasks, and each for the same reason: they assert a
property of work another spec did, or they are themselves a statement about the test suite.

- **9.6** ("the Container Runtime SHALL fail its own test suite if a Requirement 6, 7 or 8
  behaviour is delegated") is a criterion about a test suite; its instrument is the Bare Engine
  run in tasks 1.5* and 10.5*.
- **10.1** (placement, scope, tier tag) and **10.2** (the seven task names) are established by
  spec 002's task 1.2, which creates the member. This spec has nothing to build for them and
  asserts them in task 10.6*.

Nothing is deferred out of this plan. All 67 criteria in `requirements.md` appear in at least
one trailer.

### `awilix` is unverified in this repository

It has never been installed here: no catalog entry, no lockfile occurrence. Design Open
Question 2 records three engine behaviours the adapter assumes and calls them unverified. Task
1.4* is what answers the question — if a conformance assertion fails at the pinned version, the
fallback is a two-level cache inside `create-awilix-engine.ts` and nothing above the port
changes. Task 1.1 adds the catalog entry and the manifest reference in one task because they
cannot land in either order; **which** catalog and which version is `dependency-steward`'s
decision (Open Question 3), and `allowBuilds` / `minimumReleaseAgeExclude` are security
approvals no task grants.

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
nice-to-haves. It sits after the task id in every line above. Optional tasks are still real work
and still carry a `_Requirements:_` trailer.

**A top-level task is never optional.**

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, referring to numbered acceptance
criteria in `requirements.md`. Numeric references only. The union of every leaf trailer covers
all 67 criteria.

### Checkpoints

Tasks 4, 7, 9 and 11 are checkpoints. They have no sub-tasks, no `_Requirements:_` trailer, and
no entry in the dependency graph.

### What is NOT in this plan

This plan contains coding tasks only. The following are out of scope by rule and never appear:

- user acceptance testing, sign-off sessions, stakeholder demos
- deployment, release, environment provisioning, rollout, feature-flag flips
- gathering performance metrics, load testing in a live environment, benchmarking runs
- manual end-to-end runs, manual QA passes, exploratory testing
- training, onboarding, writing user documentation, runbooks or ADRs
- business process changes, policy updates, vendor negotiation
- marketing, launch communication, pricing

Three items the design names that are therefore absent: the ADR-0009 §2 amendment recording
that `InjectionMode.CLASSIC` is inert (Open Question 8, `docs-governance`), the ADR-0037
confirmation of the Root Boundary reading (Open Question 4), and the `CaptiveDependencyError`
of Open Question 6 — the last is an unresolved design question, not a criterion, and no
criterion in `requirements.md` covers it.
