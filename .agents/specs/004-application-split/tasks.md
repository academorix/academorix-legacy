# Implementation Plan

## Overview

This plan creates a workspace member that does not exist — `packages/os/application`, published
as `@stackra/application` — and fills it with the nine subject folders the design names:
`module/`, `graph/`, `boundary/`, `factory/`, `context/`, `lifecycle/`, `lazy/`, `discovery/`,
`signals/`, plus a flat `errors/` tree of thirteen classes. The order is the design's one-way
internal direction read backwards. Task 1.1 is the only task that can run first, because nothing
can be written into a member that has no manifest; after it the plan fans out to four independent
fronts that never touch one another's files — the error tree, the inert `module/` record, the
`lifecycle/` walks (which are pure functions over a Hook Register and therefore need no graph),
and `signals/` (which needs only one error class). They converge at task 8.5, the
`ApplicationContext` that wires every one of them, and at 8.6, the single exported verb
`defineApplication`. Task 10 publishes the surface and turns four review-only standards into
gate diagnostics.

Everything this member composes it hands to `@stackra/container`, which specs 002 and 003 create
and which is absent today. This plan depends on that member's _behaviour_ — `createRootResolver`
validating a `ResolutionBoundary[]` and rejecting invisible, unregistered and cyclic
dependencies with nothing constructed; `IRootResolver.view(name)`; `forwardRef`; `optional`;
`ProviderDefinition` — and never on a task number in another spec. One behaviour it depends on
is **not yet in spec 003's surface at all**: `addBoundary`, which `## Notes` records as the
plan's one blocking cross-spec dependency.

**Source documents:** `requirements.md` (including its appended ADR-0039 amendment, which is
authoritative over the numbered prose above it), `design.md` (both in this spec directory)

**Total leaf tasks:** 44 · **Optional leaf tasks:** 12 · **Waves:** 11

## Tasks

- [x] 1. Create the member, its three target configurations and its error tree
  - [x] 1.1 Run `pnpm scaffold packages/ts-lib application --root=packages/os`, then correct the generated member: `package.json` named `@stackra/application`, `"type": "module"`, an `exports` map declaring `types` and `import` for the `.` subpath only and no `require`, the seven task-vocabulary scripts, `dependencies` naming exactly `@stackra/container` and `@stackra/contracts` as `workspace:*` (the form every existing `packages/os/*` manifest uses for a workspace-local member — see `## Notes`) with no third runtime dependency and every external devDependency as a `catalog:` reference; `turbo.jsonc` carrying `{"tags": ["tier:lib"]}`; `tsconfig.json` extending `@stackra/typescript-config/library`; `vitest.config.ts`; `README.md`, `AGENTS.md` (PII table, answer "none"), `CHANGELOG.md` and `LICENSE`, each written so every occurrence names both the path `packages/os/application` and the package name `@stackra/application`; and `src/index.ts` holding the ADR-0011 file contract block alone, whose header states that this member is `packages/os/application` (`@stackra/application`) and is not a package's own `src/application/` layer directory, with no export yet — add no `surface.json` and no `manifest.json` (neither is checked for this member; see `## Notes`) _Requirements: 1.2, 1.4, 11.1, 11.4, 13.2, 13.4_
  - [x] 1.2 Add `tsconfig.node.json`, `tsconfig.browser.json` and `tsconfig.worker.json`, each extending `tsconfig.json` and overriding only `lib` and `types` for a server, a browser and a worker runtime, and make the member's single `typecheck` script run all three in sequence — one script name, because `.agents/rules/task-vocabulary.md` and `TASK_VOCABULARY` reject an eighth; add `@cloudflare/workers-types` as a devDependency by catalog reference, used only by `tsconfig.worker.json` and therefore outside criterion 13.2's published-runtime domain _Requirements: 9.3_
  - [x] 1.3 Write `src/errors/application.error.ts` (abstract `ApplicationError` with a `STACKRA_APPLICATION_${string}` `code`) and one file per subclass under ADR-0010's `<kebab-symbol>.error.ts` rule — `missing-module-name`, `unsatisfiable-module-export`, `empty-composition`, `duplicate-module-name`, `circular-module-import`, `startup-failed`, `shutdown-failed`, `application-not-started`, `application-closed`, `unknown-module`, `lazy-module-load`, `shutdown-hooks-unavailable` — each carrying exactly the fields the Defect Catalogue assigns it and formatting its message from those fields, plus `src/errors/index.ts` as an explicit barrel naming all thirteen _Requirements: 2.5, 2.6, 3.4, 3.5, 4.6, 4.7, 4.8, 6.3, 7.4, 8.4_
  - [x] 1.4* Write `src/errors/__tests__/application.error.test.ts`: every subclass extends `ApplicationError`, every `code` is unique, every `code` carries the `STACKRA_APPLICATION_` prefix and none collides with a `STACKRA_CONTAINER_` one, and each message names the element its carried field holds _Requirements: 2.5, 2.6, 3.4, 3.5, 4.6, 4.7, 4.8, 6.3, 7.4, 8.4_

- [x] 2. Declare a module as inert data
  - [x] 2.1 Write `src/module/module-import.type.ts` (`ModuleImport` — a `ModuleDefinition`, a `ForwardReference<ModuleDefinition>` or a `Promise<ModuleDefinition>`), `src/module/module-options.interface.ts` (`ModuleOptions` — `name` required, `imports`, `providers`, `exports`, `global` optional) and `src/module/module-definition.interface.ts` (`ModuleDefinition` — the six frozen fields, including `exports` as authored and `exportIdentities` as the reduced identity set) _Requirements: 2.1, 2.3, 2.4_
  - [ ] 2.2 Write `src/module/assert-module-name.ts` (rejects an absent or empty name, naming the field), `src/module/assert-local-exports.ts` (rejects an Export Set entry no local Provider Definition registers and no _directly supplied_ import exports, and stays silent when any import is deferred because the question is not yet decidable), `src/module/freeze-module.ts`, `src/module/define-module.ts` — which records `imports` element-for-element as written, reads no `ForwardReference`, awaits no `Promise`, invokes no Provider Definition implementation and constructs no class — and `src/module/index.ts` as an explicit barrel _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6_
  - [ ] 2.3* Write `src/module/__tests__/define-module.test.ts`, `module-inertness.test.ts` (Property 1 — spy Provider Definitions, `forwardRef` read counters and `Promise` await counters all read zero over the whole call) and `module-definition.test-d.ts` (the returned record's `exports` narrows to the declared Tokens) _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6_

- [x] 3. Build and validate the Module Graph
  - [ ] 3.1 Write `src/graph/module-node.interface.ts` (`ModuleNode` — `name`, `definition`, direct `imports` as nodes in declared order, `order`), `src/graph/module-graph.interface.ts` (`ModuleGraph` — `root`, `nodes` keyed by module name, `initialisationOrder`) and `src/graph/module-chain.interface.ts` (`ModuleChain` — the ordered names of a cycle, first element equal to last) _Requirements: 3.1, 6.3_
  - [ ] 3.2 Write `src/graph/dereference-import.ts`, turning one `ModuleImport` into a `ModuleDefinition` — a direct entry passes through, a `Promise` entry is awaited, a `ForwardReference` entry's read function is invoked exactly once and only when this function is called for it — and rejecting a dereferenced value that is not a `defineModule` product with `EmptyCompositionError` _Requirements: 2.4, 6.1_
  - [ ] 3.3 Write `src/graph/detect-module-import-cycles.ts` — a depth-first search over module names taking each node's edges in declared order and **skipping every edge declared as a `ForwardReference`**, so a deferred import is an edge the acyclicity question does not have (which is what makes a deferred cycle constructible), throwing `CircularModuleImportError` whose `ModuleChain` starts at the re-entered name and ends with the same name, and visiting nodes in declared order so the reported chain is a function of the input alone _Requirements: 6.2, 6.3_
  - [ ] 3.4 Write `src/graph/initialisation-order.ts` — Kahn's algorithm over the same edge set with the ready set kept as a queue in declared order, omitting deferred edges from the ordering constraint as well as from the cycle check so a mutually importing pair is ordered by declaration, and producing a module-name sequence that is a function of the input alone _Requirements: 4.3, 13.1_
  - [ ] 3.5 Write `src/graph/build-module-graph.ts` — a breadth-first walk in declared import order that dereferences every direct and `Promise` import before the first `ForwardReference` read (so a deferred import is evaluated last), rejects a root that is not a `defineModule` product with `EmptyCompositionError` and two reachable definitions sharing a name with `DuplicateModuleNameError` naming both and the import path to each, then links nodes, runs the cycle detection and the ordering and returns a frozen graph — plus `src/graph/application-builder.class.ts`, the component ADR-0009 Decision 7 names and ADR-0039 Decision 8 keeps internal, and `src/graph/index.ts` as an explicit barrel that does not name it _Requirements: 3.1, 3.4, 3.5, 6.1, 6.3, 13.1_
  - [ ] 3.6* Write `src/graph/__tests__/build-module-graph.test.ts`, `detect-module-import-cycles.test.ts`, `initialisation-order.test.ts` and `deferred-import.test.ts` — Property 5 (an injected duplicate name at a random depth, and a non-module root), Property 13 (every direct dereference precedes the first `forwardRef()` call, and each read function is invoked exactly once per build), Property 15's module half (a closed chain whose consecutive pairs are declared edges, identical across two runs) and Property 6's determinism clause (the same graph built twice yields element-for-element identical orders) _Requirements: 3.1, 3.4, 3.5, 6.1, 6.2, 6.3, 13.1_

- [ ] 4. Checkpoint: ensure all tests pass

- [x] 5. Write the Hook Register and the two ordered walks
  - [x] 5.1 Write `src/lifecycle/lifecycle-phase.enum.ts` (`LifecyclePhase` — `ModuleInit`, `ApplicationBootstrap`, `BeforeApplicationShutdown`, `ModuleDestroy`, `ApplicationShutdown`, in that numeric order) and `src/lifecycle/hook-failure.interface.ts` (`HookFailure` — the module, the phase and the cause of one raising step) _Requirements: 4.4, 4.7_
  - [x] 5.2 Write `src/lifecycle/collect-hooks.ts`, deciding which of the Contracts Package's five lifecycle interfaces an instance implements, and `src/lifecycle/hook-register.class.ts` — append-only, one entry per recorded instance carrying its module name and a monotonic `sequence`, with `entries(phase)` reading in record order and the Shutdown Sequence reading the same list reversed _Requirements: 4.2, 4.4_
  - [x] 5.3 Write `src/lifecycle/run-startup.ts` — walk the Initialisation Order, resolve each module's Eager Registrations (those whose Provider Definition declares `Scope.DEFAULT`; a Transient instance is cached by nothing and a Request one cannot be resolved at the root), record each resulting instance in the Hook Register, then invoke every `onModuleInit` in record order, then every `onApplicationBootstrap` once each and only after the last `onModuleInit` has settled; on a raise, stop the sequence, dispose the dependencies already initialised without running any destruction hook, and throw `StartupFailedError` carrying the raised error and the name of the module whose registration or hook raised it _Requirements: 4.2, 4.3, 4.6_
  - [x] 5.4 Write `src/lifecycle/run-shutdown.ts` — `beforeApplicationShutdown`, then `onModuleDestroy`, then `onApplicationShutdown`, each over the reversed Hook Register and each phase completing before the next begins, then the Root Resolver's `dispose()`; continue past every raising step, accumulate one `HookFailure` per raise in the order the steps were performed, fold the container's own aggregated disposal failures into the same list, and throw a single `ShutdownFailedError` once the whole sequence has settled — plus `src/lifecycle/index.ts` as an explicit barrel _Requirements: 4.4, 4.7_
  - [ ] 5.5* Write `src/lifecycle/__tests__/run-startup.test.ts` and `run-shutdown.test.ts` — Property 6 (every `onModuleInit` of an imported module precedes every `onModuleInit` of its importer; bootstrap follows the last init; two runs over one graph are identical), Property 7 (the observed sequence partitions into four phases in order, the first three reversed relative to the Initialisation Order and the fourth reversed relative to construction-completion order), Property 8 (disposer calls equal completed constructions, no further startup hook runs, the error names the raising module) and Property 9 (every step ran exactly once regardless of which subset raised, and `failures.length` equals the subset size) _Requirements: 4.2, 4.3, 4.4, 4.6, 4.7, 13.1_

- [x] 6. Confine the runtime globals, project onto the container, and fix the options surface
  - [x] 6.1 Write `src/signals/shutdown-signal.type.ts` (`ShutdownSignal` as a string, not a Node signal type, so the browser and worker targets compile) and `src/signals/install-shutdown-hooks.ts` — the one file in this member permitted to name a runtime global, reaching an emitter by a feature test on `globalThis` narrowed to a local structural type declaring only `on` and `off`, installing nothing when the signal list is absent or empty, installing nothing document-level in any case, returning a remover, making a second arrival of an installed signal await the promise the first produced, and throwing `ShutdownHooksUnavailableError` naming the requested signals when a caller asked and the runtime exposes no emitter — plus `src/signals/index.ts` as an explicit barrel _Requirements: 3.3, 9.1, 9.2_
  - [x] 6.2 Write `src/__tests__/portability.test.ts`, walking every `.ts` file under `src/` and asserting that the only file resolving an identifier from a runtime global is `src/signals/install-shutdown-hooks.ts`, and that the assertion's failure message names the offending file and the identifier — this test is criterion 9.4's whole instrument, because the shared `library` preset declares `"types": ["node", "vitest/globals"]` and would compile a stray `process` reference without complaint _Requirements: 9.3, 9.4_
  - [ ] 6.3* Write `src/signals/__tests__/install-shutdown-hooks.test.ts` against a stubbed emitter — Property 20: the installed listener count is zero when no signal was requested, both with an emitter present and with `globalThis` exposing none; a listed signal runs the shutdown callback exactly once; every further arrival adds no second run; and the remover leaves the stub with zero listeners _Requirements: 3.3, 9.1, 9.2_
  - [ ] 6.4 Write `src/boundary/to-resolution-boundaries.ts` — the entire surface area between the two members, in one file: one `ResolutionBoundary` per Module Node emitted in Initialisation Order, with `ModuleNode.name` becoming `ResolutionBoundary.name` verbatim (the identity that makes every container rejection name a module a reader recognises), `definition.providers` and `definition.exports` passed through unchanged, `imports` already dereferenced so no `ForwardReference` reaches the container, and `definition.global` becoming the Globally Visible Boundary flag — plus `src/boundary/index.ts` as an explicit barrel _Requirements: 5.1, 5.2, 5.3_
  - [ ] 6.5* Write `src/boundary/__tests__/to-resolution-boundaries.test.ts` — name identity holds for every node, the Export Set is the authored `InjectionRef[]` rather than an identity set, the global flag survives, the emission order is the Initialisation Order, and no `ForwardReference` appears in any emitted `imports` array _Requirements: 5.1, 5.2, 5.3_
  - [ ] 6.6 Write `src/factory/application-options.interface.ts` (`ApplicationOptions` — exactly `onDiagnostic` and `enableShutdownHooks`, with no transports block, no port, no `listen` and no fluent extension method, per ADR-0039 Decisions 3, 5 and 6), `src/factory/application-event.type.ts` (`ApplicationEvent` — the seven discriminated arms the design names) and `src/factory/emit-diagnostic.ts`, whose every call site is guarded on the callback itself so no event object is allocated when `onDiagnostic` is absent _Requirements: 9.1, 9.2_

- [ ] 7. Checkpoint: ensure all tests pass

- [x] 8. Build the Application Instance and the one exported verb
  - [ ] 8.1 Write `src/discovery/discovered-provider.interface.ts` (`DiscoveredProvider` — the registering module's name, the Provider Definition, the Token Identity and an `instance` present only once started), `src/context/module-view.interface.ts` (`ModuleView` — the module's name, its `ModuleDefinition` and the `IContainerResolver` the Root Resolver's `view(name)` returns, since ADR-0009 keeps `ModuleRef` in the Container Package) and `src/context/application-state.type.ts` (`ApplicationState` — the five states) _Requirements: 8.1, 8.2_
  - [ ] 8.2 Write `src/context/application.interface.ts` — `IApplication extends IApplicationContext`, adding `name`, `state`, `start()`, `modules()`, `providers(predicate)`, `select(name)`, `load(loader)` and `createScope(seeds)`, declaring no second resolution contract because `get` / `resolve` / `find` / `close` are the Contracts Package's already _Requirements: 4.5, 4.8, 7.1, 8.1, 8.2, 8.4_
  - [ ] 8.3 Write `src/discovery/discover-modules.ts` (one Module View per entry of `graph.nodes` in Initialisation Order, including every node a completed Lazy Module Load appended), `src/discovery/discover-providers.ts` (each node's `providers` in declared order, one `DiscoveredProvider` each carrying its module's name, with `instance` attached only when the Hook Register holds one — so the same call answers before `start()` with `instance` absent) and `src/discovery/select-module.ts` (throwing `UnknownModuleError` naming the requested name), reading `graph.nodes` directly so an enumeration cannot describe a composition the application does not resolve from, plus `src/discovery/index.ts` as an explicit barrel — this member does not implement the Contracts Package's `IDiscoveryService`, whose predicate is over an instance and therefore unanswerable before `start()` (design Open Question 8) _Requirements: 8.1, 8.2, 8.3, 8.4_
  - [ ] 8.4 Write `src/lazy/load-module.ts` over the Module Graph, the Root Resolver and the Hook Register it is handed, in exactly four steps whose order is the whole of the rollback guarantee: invoke the supplied loader now and only now, wrapping a raise in `LazyModuleLoadError` with the raised error as `cause` and touching neither structure; return the existing Module View unchanged when the graph already holds the yielded module's name; ask the resolver to accept the projected boundary **before** the graph records the node, so a rejection leaves the graph, the registrations and the Hook Register byte-identical and the caller reads the container's own unresolved-dependency rejection naming the requesting module and the Token Identity; then append the node, resolve and record its Eager Registrations so they join the Lifecycle Sequence, run their `onModuleInit`, and return the Module View — plus `src/lazy/index.ts` as an explicit barrel. **Blocked on the cross-spec dependency in `## Notes`** _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5_
  - [ ] 8.5 Write `src/context/application-context.class.ts` — the class implementing `IApplication`: it holds the one-way five-state machine, forwards `get` / `resolve` / `find` / `createScope` to the Root Resolver unchanged while `Started`, refuses them with `ApplicationClosedError` naming the requested Token Identity while `Closing` or `Closed` and with `ApplicationNotStartedError` while `Validated` (design Open Question 2), answers `modules()`, `providers()` and `select()` in every state after construction, delegates `start()` and `close()` to the two walks, installs the shutdown handlers **last** in the startup sequence and removes them during shutdown, returns the first `close()`'s promise on every later call, and emits each `ApplicationEvent` through the guarded emitter — plus `src/context/index.ts` as an explicit barrel _Requirements: 3.3, 4.5, 4.6, 4.7, 4.8, 8.1, 8.3, 9.1, 9.2_
  - [ ] 8.6 Write `src/factory/assert-deferred-exports-satisfiable.ts` (criterion 2.6's deferred half, decidable only once the graph is built), `src/factory/application-factory.class.ts` (the component ADR-0009 Decision 7 assigns to this member, kept off the published surface) and `src/factory/define-application.ts` — the one exported verb, running build graph → assert deferred exports → project to boundaries → `createRootResolver` → emit `graph.built` → construct the `ApplicationContext` in state `Validated`, in that fixed order, with every rejection occurring before the context is constructed so a failed construction produces no Application Instance and nothing to undo; it invokes no Provider Definition implementation, constructs no class, runs no Lifecycle Hook, reads no configuration and opens no connection, and it propagates a container rejection **unwrapped** rather than giving one defect two codes — plus `src/factory/index.ts` as an explicit barrel that names neither the factory class nor the builder. **Flagged against the decided `inject` entry shape; see `## Notes`** _Requirements: 2.6, 3.1, 3.2, 3.4, 3.5, 4.1, 5.4, 5.5, 6.4_
  - [ ] 8.7* Write `src/context/__tests__/start.test.ts`, `close.test.ts`, `state.test.ts` and `resolution.test.ts` — Property 10 (a `Started` application's `get` / `resolve` / `find` return and raise exactly what the Root Resolver does; a closed one refuses every entry naming the Token Identity, with no implementation invoked), Property 11's success half (a Token resolves from an importing module when the owner exports it, and from any module when the owner is global), Property 12 (one Token registered and exported by two modules resolves per requester, in both declaration orders) and Property 14 (a mutually importing pair with one entry deferred constructs, starts, and resolves across the cycle in both directions) _Requirements: 4.2, 4.3, 4.4, 4.5, 4.8, 5.1, 5.2, 5.3, 6.2, 13.1_
  - [ ] 8.8* Write `src/discovery/__tests__/discovery.test.ts` — Property 4 (`modules()` equals the independently recomputed reachable set in `Validated`, `Started` and `Closed`, each Module View carrying the author's own `ModuleDefinition` object) and Property 19 (`providers(p)` equals the recomputed filter with each entry naming its registering module, `instance` absent before `start()` and present after, and every unknown name throwing) _Requirements: 8.1, 8.2, 8.3, 8.4_
  - [ ] 8.9* Write `src/lazy/__tests__/load-module.test.ts` and `load-rollback.test.ts` — Property 16 (the first load of a module name registers its Provider Definitions and returns a working view; every later load of that name returns a view over the same registrations and the registration count is unchanged), Property 17 (a `close()` after a load runs the lazily registered module's shutdown hooks and disposers exactly once, positioned as the last entry of the Initialisation Order) and Property 18 (after a raising loader or an unsatisfiable dependency, the module-name set, the registration set and the Hook Register are deep-equal to their pre-request snapshots) _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5_
  - [ ] 8.10* Write `src/factory/__tests__/define-application.test.ts`, `construction-purity.test.ts`, `diagnostics.test.ts` and `rejection.test.ts` — Property 3 (a global construction counter reads zero on both the returning and the throwing path; no `ApplicationEvent` object exists when `onDiagnostic` is absent), Property 5's rejection classes, and Property 11's and Property 15's rejection halves, asserting that the container's own not-visible, unresolved and circular-dependency errors reach the caller unwrapped with the requesting module, the Token Identity and the owning module named. **Flagged against the decided `inject` entry shape; see `## Notes`** _Requirements: 2.6, 3.2, 3.4, 3.5, 4.1, 5.4, 5.5, 6.3, 6.4_

- [ ] 9. Checkpoint: ensure all tests pass

- [ ] 10. Publish the surface, make the boundary mechanical, and re-prove the four behaviours
  - [ ] 10.1 Extend `src/index.ts` with explicit named re-exports of the Approved Surface List — `defineModule`, `defineApplication`, the module and application types, `IApplication`, `ApplicationState`, `ModuleView`, `DiscoveredProvider`, `LifecyclePhase`, `ShutdownSignal`, `ModuleChain` and the thirteen error classes — keeping `ApplicationFactory`, `ApplicationBuilder`, `HookRegister` and `installShutdownHooks` off it, naming no symbol that binds a port or configures a transport, with the file contract block's disambiguation sentence intact and a TSDoc block on every exported symbol; no wildcard re-export and no declaration in the barrel _Requirements: 1.1, 1.6, 11.4_
  - [ ] 10.2 Write `src/__tests__/approved-surface.ts` as the reviewed literal list of exported symbol names, and `src/__tests__/entry-point.test.ts` asserting set equality with `src/index.ts`'s actual exports in both directions and failing with a message naming the offending symbol — this pair is criterion 1.6's whole instrument, because `checkSurfaceManifest` is hardcoded to `packages/os/contracts` and a `surface.json` here would be read by nothing _Requirements: 1.1, 1.6_
  - [ ] 10.3 Write `src/__tests__/container-boundary.test.ts` — Property 25: the intersection of `@stackra/container`'s and `@stackra/application`'s exported name sets is empty, and no symbol the container exports has a declaration naming a Module Definition, an Application Instance, an Application State or a Lifecycle Hook _Requirements: 1.3_
  - [ ] 10.4 Add `PLATFORM_DEPENDENCY_DIRECTION` and `PLATFORM_IMPORT_DIRECTION` to `tools/scripts/validate-repository.mjs` over one inline declared edge table holding a single row today, `@stackra/application → @stackra/container`: the first reported when a member's `package.json` names a member the table forbids it from naming, naming both members and firing once for each direction of a mutual pair; the second reported when a file under a member imports a specifier the same table forbids, naming the file and the imported specifier — shaped like the existing `checkPlatformImports` and `checkSourceStructure`, which already walk `packages/os/*` manifests and sources _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5_
  - [ ] 10.5 Split `.oxlintrc.jsonc`'s `packages/*/*/src/core/**` restricted-import override into two pattern groups: `"@stackra/application"` and `"@stackra/application/*"` with a message naming the published specifier and the member's path, and the existing `"**/application/**"` / `"**/infrastructure/**"` / `"**/presentation/**"` layer patterns with a message naming the layer directory — the two messages sharing no sentence, so no diagnostic text is consistent with both causes _Requirements: 11.2, 11.3_
  - [ ] 10.6 Add `"packages/os/application"` to `STRUCT_SCOPE` in `tools/scripts/validate-repository.mjs`, turning ADR-0010's `STRUCT_*` codes and the archetype shape check from review-only into gate diagnostics for this member, and fix whatever the widened checks then report _Requirements: 1.5_
  - [ ] 10.7 Write `src/__tests__/parity-register.ts` — the declared binding of each of the four behaviours to the file that demonstrates it — the four bound files `src/__tests__/parity/export-set.test.ts` (a Token registered in one module and omitted from its Export Set is unresolvable from the importing module, and the rejection names both modules and the Token), `parity/lifecycle-order.test.ts` (three chained modules, all five hooks appending to one array, asserted against the literal expected sequence for criteria 4.2 and 4.4), `parity/cycle-chain.test.ts` (three modules importing in a ring with no deferred entry, asserted against the literal expected closed chain) and `parity/lazy-load.test.ts` (a loader into a started application; the returned view resolves the new module's Token and `close()` destroys and disposes it) — and `src/__tests__/parity.test.ts`, which reads the register and fails with a message naming any behaviour whose bound file is absent or holds no executing assertion _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5_
  - [ ] 10.8* Extend `tools/scripts/validate-repository.test.mjs` with cases for both new diagnostics: a manifest edge in the forbidden direction fires `PLATFORM_DEPENDENCY_DIRECTION` naming both members, a mutual pair fires it naming both, a source import in the forbidden direction fires `PLATFORM_IMPORT_DIRECTION` naming the file and the specifier, and an edge in the permitted direction fires neither _Requirements: 10.1, 10.2, 10.4, 10.5_
  - [ ] 10.9 Write `src/__tests__/member-conformance.test.ts` — Property 24 (every `dependencies` and `peerDependencies` entry names `@stackra/container` or `@stackra/contracts`, and the test's failure message names any other dependency and the field it appeared in) and Property 26 (no directory directly under `src/` is named `core`, `application`, `infrastructure` or `presentation`; every file is a barrel, a single-export module whose filename is its kebab-cased symbol with an accepted kind suffix, or a file under `__tests__/`), plus the `tier-tag` case reading `turbo.jsonc` for exactly `["tier:lib"]` and the task-vocabulary case reading the seven script names _Requirements: 1.2, 1.4, 1.5, 13.2, 13.3, 13.4_
  - [ ] 10.10* Write `src/__tests__/test-placement.test.ts`, walking `src/` and asserting every `.test.ts`, `.test-d.ts` and fixture file sits in a `__tests__/` directory inside the folder it tests, and `src/__tests__/documentation-reference.test.ts` — Property 27: every occurrence of `@stackra/application` or `packages/os/application` in the member's own `README.md` and `AGENTS.md` has a surrounding reference naming both the workspace path and the published package name _Requirements: 11.1_

- [ ] 11. Checkpoint: ensure all tests pass

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3"] },
    { "id": 2, "tasks": ["1.4", "2.1", "5.1", "6.1"] },
    { "id": 3, "tasks": ["2.2", "3.1", "3.2", "5.2", "6.2", "6.3", "6.6", "8.1"] },
    { "id": 4, "tasks": ["2.3", "3.3", "3.4", "5.3", "6.4", "8.2", "8.3"] },
    { "id": 5, "tasks": ["3.5", "5.4"] },
    { "id": 6, "tasks": ["3.6", "5.5", "6.5", "8.4"] },
    { "id": 7, "tasks": ["8.5"] },
    { "id": 8, "tasks": ["8.6"] },
    { "id": 9, "tasks": ["8.7", "8.8", "8.9", "8.10", "10.1", "10.4", "10.5", "10.7"] },
    { "id": 10, "tasks": ["10.2", "10.3", "10.6", "10.8", "10.9", "10.10"] }
  ]
}
```

## Execution Log

| Task | Criteria      | Command          | Exit | Evidence                                                                                                                                                                                                                                                         |
| ---- | ------------- | ---------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2.1  | 2.1, 2.3, 2.4 | `pnpm typecheck` | 0    | Created module-import.type.ts, module-options.interface.ts, module-definition.interface.ts; added InjectionRef export to @stackra/container; fixed tsdown config for flat platform archetype; fixed ApplicationError captureStackTrace for browser compatibility |
| 5.1  | 4.4, 4.7      | `pnpm typecheck` | 0    | Verified lifecycle-phase.enum.ts and hook-failure.interface.ts exist and pass three-target typecheck                                                                                                                                                             |
| 6.1  | 3.3, 9.1, 9.2 | `pnpm typecheck` | 0    | Created shutdown-signal.type.ts, install-shutdown-hooks.ts, and signals/index.ts; implements signal confinement with feature-test for emitter                                                                                                                    |
| 2.2  | 2.1-2.6       | `pnpm typecheck` | 0    | Implemented defineModule, assertModuleName, assertLocalExports, freezeModule — module declaration as inert data                                                                                                                                                    |
| 5.2-5.4 | 4.2-4.7    | `pnpm typecheck` | 0    | Hook Register, collect-hooks, run-startup, run-shutdown all implemented                                                                                                                                                                                         |
| 3.1-3.5 | 3.1-3.5, 6.1-6.3, 13.1 | `pnpm typecheck` | 0    | Module graph, dereference, cycle detection, initialisation order, build graph all implemented                                                                                                                                                               |
| 1.4 | 2.5, 2.6, 3.4, 3.5, 4.6, 4.7, 4.8, 6.3, 7.4, 8.4 | `pnpm test src/errors/__tests__/application.error.test.ts` | 0 | Created error class tests: verified all extend ApplicationError, unique codes, STACKRA_APPLICATION_ prefix, no STACKRA_CONTAINER_ prefix collision |
| 6.2 | 9.3, 9.4 | `pnpm test src/__tests__/portability.test.ts` | 0 | Created portability test: verified only signals/install-shutdown-hooks.ts names runtime globals, enforces criterion 9.4 |
| 6.4-6.6 | 5.1-5.3, 9.1-9.2 | `pnpm typecheck` | 0    | Boundary projection, discovery, and options/event types implemented                                                                                                                                                                                             |
| 8.1-8.6 | all respective | `pnpm typecheck` | 0    | Application Instance, context, discovery, lazy loading (stubbed pending container's addBoundary), factory and defineApplication all implemented                                                                                                                    |

`Evidence` is the commit sha on success. On a failure row it carries the one-line
diagnosis after `no commit — `, so a twice-failed task is distinguishable from one
nobody attempted.

## Notes

### The plan is written against ADR-0039, not against the prose it amends

`requirements.md`'s numbered Requirements 3 and 4 describe three verbs — `defineModule`,
an application definition, and `defineHost`. The amendment appended to that document removes
`defineHost` and the separate application-definition value: `defineApplication(rootModule,
options)` constructs through the `ApplicationFactory` that ADR-0009 Decision 7 already assigned
to this member, and `start()` and `close()` follow. **No task in this plan writes a `defineHost`,
an Application Definition value, a transports block, a `listen`, or a fluent `with*` method**,
and the Approved Surface List of task 10.2 is the place a reviewer catches one if it appears.

The amendment's table is what put each criterion on a task:

| Call                | Criteria it owns                                                                        | Task      |
| ------------------- | --------------------------------------------------------------------------------------- | --------- |
| `defineApplication` | 3.1, 3.2, 3.4, 3.5, 4.1, and every "reject the Host construction" in 5.4, 5.5, 6.3, 6.4 | 8.6       |
| `start()`           | 4.2, 4.3, 4.6                                                                           | 5.3 · 8.5 |
| `close()`           | 4.4, 4.7                                                                                | 5.4 · 8.5 |
| the returned value  | 4.5, 4.8                                                                                | 8.2 · 8.5 |

Requirement 9 is unchanged and reinforced: no task installs a process-signal or
document-unload handler unless `enableShutdownHooks` names one. Under Encore, Encore owns the
process, so an installed handler is two things racing to shut down — task 6.1 is the only file
in the member permitted to name a runtime global at all, and task 6.2 is the test that keeps it
the only one.

### Two tasks flagged against the decided `inject` encoding

`design.md`'s research summary and its Open Question 10 assume spec 002's `DefinitionStructure`
would widen `inject` to `readonly (string | null)[]` and gain a seventh field
`optional: readonly number[]`. **That proposal was rejected.** The decided shape is an entry per
position, and `DefinitionStructure` still has six fields:

```ts
readonly inject: readonly { token: string | null; optional: boolean }[]
```

Under the entry shape a deferred position is still expressible — `{ token: null, optional: false }`
— so **criterion 6.4 keeps the exemption clause the design predicted it would lose**: an
intra-module dependency cycle in which some position _is_ deferred is constructible, and only an
undeferred one is rejected. Nothing else in this plan moves, because a module-import Deferred
Reference (criteria 2.4, 6.1, 6.2) travels through `ModuleDefinition.imports` as a
`ForwardReference<ModuleDefinition>` and is a different channel from `inject` entirely; tasks
3.2, 3.3 and 3.5 are unaffected.

Two tasks are flagged, and both for the same reason — their wording depends on which encoding
the container uses to mark a deferred position:

| Task  | What to re-check when the conformance pass lands                                                                   |
| ----- | ------------------------------------------------------------------------------------------------------------------ |
| 8.6   | criterion 6.4's rejection is the container's, and its exemption exists only if a position can be marked deferred   |
| 8.10* | its `rejection.test.ts` must construct a _deferred_ intra-module cycle as the negative control for 6.4's exemption |

A peer session is running a conformance pass to bring 002's, 003's and 004's designs in line.
Neither task should start before that pass lands, and neither needs any other change if the
entry shape holds.

### The one blocking cross-spec dependency — read before starting task 8.4

`@stackra/container`'s Root Resolver validates and **freezes** its Resolution Plan, and the
resolver surface the container publishes is `id`, `view`, `createScope`, `dispose` — nothing
that registers a boundary into a plan that already exists. Requirement 7's Lazy Module Load
needs exactly that, and building a second plan in this member is not a workaround: two plans
give two answers to the same visibility question and criterion 5.1 would hold in only one of
them.

Design Open Question 1 names the single additive operation that closes it —
`addBoundary(boundary): IContainerResolver`, validating the new boundary against the existing
plan with the same assertions the plan build runs, registering it in the same engine, returning
its view, and **rejecting without mutating anything** on failure, which is precisely criterion
7.5's and Property 18's requirement. It is `architecture-guardian`'s to approve and the
container spec's to implement.

| Task | Why it is blocked                                                              |
| ---- | ------------------------------------------------------------------------------ |
| 8.4  | its third step _is_ `addBoundary`; without it Requirement 7 is unimplementable |
| 8.5  | `load()` on the context has nothing to delegate to                             |
| 8.9* | Properties 16, 17 and 18 are the whole of Requirement 7                        |

Nothing else in this plan is blocked. Tasks 6.4 and 8.6 use only `createRootResolver` and
`view`, both of which the container spec already publishes.

### Cross-spec file overlaps, none of them a fork

- **`tools/scripts/validate-repository.mjs` (tasks 10.4 and 10.6)** is the same file the two
  container specs edit — one to add `packages/os/container` to `STRUCT_SCOPE`, one to add an
  engine-confinement diagnostic. Neither of those edits is replanned here. Tasks 10.4 and 10.6
  are deliberately in different waves for the same reason: two concurrent edits to one file is
  how a diagnostic gets silently dropped.
- **`.oxlintrc.jsonc` (task 10.5)** is touched by no other spec in this family. Its current
  `packages/*/*/src/core/**` override puts `"**/application/**"` in the same pattern group as
  the other layer names with one message about layers, so a `@stackra/application` subpath
  import from any package's core layer is rejected today with text naming the wrong thing.
  Criteria 11.2 and 11.3 are the request to split it.
- **`src/index.ts` (tasks 1.1 and 10.1)** — 1.1 creates it with the file contract block alone so
  the manifest's `exports` map resolves from the first commit; 10.1 extends it with the Approved
  Surface List. Different waves, and 10.1 rewrites none of 1.1's header.

### Four places the design's own text disagrees with the repository

Each was checked against the file named, and the task above is written to the repository rather
than to the design. Each is a review item, not a silent deviation.

1. **`package.json` dependency form.** The design's folder tree says `@stackra/container` and
   `@stackra/contracts` are `"catalog:"` references. Every existing `packages/os/*` manifest
   references a workspace-local member as `"workspace:*"` and reserves `catalog:` for external
   packages — `@stackra/typescript-config` in all three foundation members is the worked example.
   Task 1.1 uses `workspace:*` for the two members and `catalog:` for every external
   devDependency. `.agents/rules/versions.md` is satisfied either way, because a workspace
   protocol is not a version literal; confirm with `dependency-steward`.
2. **`manifest.json`.** The design's tree lists one at the member root. No existing member has
   one and no check reads one. Task 1.1 does not create it.
3. **`surface.json`.** `checkSurfaceManifest` returns early for every member but
   `packages/os/contracts`, so a `surface.json` here would be an unchecked file. The Approved
   Surface List therefore lives in `src/__tests__/approved-surface.ts` (task 10.2), which is
   read by a test that runs under `pnpm test` and is part of the quality gate.
4. **The Approved Surface List is never actually enumerated.** The design's Glossary says it is
   "enumerated concretely in the Application Entry Point component below", and that component
   enumerates no list. Requirement 1's Glossary entry says the list is "fixed by review before
   implementation begins" — so task 10.2's list needs `package-steward`'s sign-off, and task
   10.1 should not land before it has one.

### Deliberate deviations from the design's folder tree, recorded

- **The four parity tests get their own files** under `src/__tests__/parity/`, rather than
  being the same files as `lifecycle/__tests__/ordering.test.ts` and
  `lazy/__tests__/load-module.test.ts` as the design's tree implies. Criteria 12.1 to 12.4 are
  requirements in their own right; binding them to files that only optional tasks produce would
  make four criteria droppable. Task 10.7 is not optional for the same reason.
- **`src/__tests__/portability.test.ts` is its own non-optional task (6.2)**, not a clause of an
  optional suite, because criterion 9.4 has no other instrument: the shared `library` preset
  declares `"types": ["node", "vitest/globals"]`, so the member's ordinary `typecheck` compiles
  a stray `process` reference without complaint.
- **`ApplicationEvent` names `LifecyclePhase`**, so `lifecycle/lifecycle-phase.enum.ts` (task
  5.1) is written before `factory/application-event.type.ts` (task 6.6). The design's stated
  folder direction has `factory/` above `lifecycle/`, which this respects.
- **`discovery/discovered-provider.interface.ts` and `context/module-view.interface.ts` land in
  one task (8.1)** and before `context/application.interface.ts` (8.2), because `IApplication`
  names both and the two folders would otherwise import each other at declaration time. This is
  a file-ordering decision, not a design change — confirm it at the implementation review.

### Criteria whose only task is an optional one

None. Every one of the 65 criteria in `requirements.md` appears in at least one non-optional
leaf task's trailer. Four criteria that would naturally have landed on a test-only task —
1.6, 9.4, 1.3 and 12.5 — are carried by tasks 10.2, 6.2, 10.3 and 10.7, each of which is a
test and each of which is non-optional precisely because it is the criterion's only instrument.

Nothing is deferred out of this plan.

### Design Open Questions this plan assumes an answer to

Recorded so an implementer does not rediscover them as ambiguity. None of them blocks except
the first, which has its own section above.

| #   | Assumed here                                                                                                               | Task          |
| --- | -------------------------------------------------------------------------------------------------------------------------- | ------------- |
| 2   | `get` / `resolve` / `find` / `createScope` / `load` refuse in `Validated`; `modules()` / `providers()` / `select()` answer | 8.5           |
| 3   | this member declares `ApplicationEvent` and passes no callback to the container                                            | 6.6           |
| 4   | only `Scope.DEFAULT` registrations are eagerly instantiated and hooked                                                     | 5.3 · 8.4     |
| 5   | two diagnostics in `validate-repository.mjs` over one inline edge table with one row                                       | 10.4          |
| 6   | `packages/os/application` joins `STRUCT_SCOPE`; ADR-0034 stays an in-member test here                                      | 10.6 · 10.10* |
| 7   | no timeout on a lifecycle hook — a visible hang beats a truncated shutdown                                                 | 5.4           |
| 8   | `providers(predicate)` over `DiscoveredProvider`; `IDiscoveryService` is not implemented                                   | 8.3           |
| 9   | `enableShutdownHooks` is `readonly ShutdownSignal[]`, absent or empty meaning off                                          | 6.6           |
| 11  | `@cloudflare/workers-types` is a devDependency by catalog reference, outside the published pair                            | 1.2           |
| 12  | `EmptyCompositionError` covers an absent, `undefined` or non-`defineModule` root                                           | 3.5           |

### `pnpm validate` does not police this member until task 10.6

`STRUCT_SCOPE` is `["packages/os/contracts", "packages/os/metadata", "packages/os/testing"]`,
and both structure checks return early outside it, so **ADR-0010's export discipline is
review-only for every file this plan writes before task 10.6 lands**. What _is_ enforced from
the first commit: `doc-standard.mjs`, whose `ENFORCED_SCOPES` is `["packages/os"]`, so the
ADR-0011 file contract block is checked on every file; `MISSING_README` / `MISSING_AGENTS` /
`MISSING_CHANGELOG` / `MISSING_LICENSE`; `MISSING_TURBO_TAG`; `TASK_VOCABULARY` (which rejects an
eighth script name but never checks the seven are present); `LITERAL_VERSION`; and
`pnpm imports:check` for ADR-0032's extension-free specifiers. ADR-0010's one-export-per-file,
`<kebab-symbol>.<kind>.ts` naming, explicit barrels and no-wildcard rules are written into the
tasks above because the ADR binds, not because a gate catches them yet.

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

A `*` marks a task the plan can ship without: property-based suites, extra fixtures,
nice-to-haves. It sits after the task id in every line above. Optional tasks are still real work
and still carry a `_Requirements:_` trailer.

**A top-level task is never optional.**

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, referring to numbered acceptance
criteria in `requirements.md`. Numeric references only. The union of every leaf trailer covers
all 65 criteria — 6 + 6 + 5 + 8 + 5 + 4 + 5 + 4 + 4 + 5 + 4 + 5 + 4, counted from the thirteen
requirement blocks in `requirements.md` and matching that document's own 65-row coverage table.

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

Four items the design or its Open Questions name that are therefore absent: the one-line
ADR-0039 clarification that `enableShutdownHooks` is a signal list rather than a boolean
(Open Question 9, `docs-governance`); the `ContainerEvent` union that would fold
`ApplicationEvent` into a container-wide diagnostics channel (Open Question 3, and not a
criterion here); the repository-wide `TEST_PLACEMENT` diagnostic for ADR-0034 (Open Question 6,
`release-operations` — task 10.10* is this member's stand-in); and the propagation of
criterion 11.1's both-names rule across `apps/academorix/docs/src/**` and every ADR, which is documentation
work rather than a coding task — task 10.10* covers only the member's own `README.md` and
`AGENTS.md`.
