# Requirements Document

## Intake

**Problem:** Composition and runtime lifecycle — the application factory, the application
context, the application builder, the module registry, the dependency scanner and the lazy
module loader — sit inside the dependency-injection container in the reference
implementation this repository carried and then deleted. A consumer that needs only
dependency resolution therefore also takes on bootstrap, scanning, shutdown orchestration
and process-signal handling. Nothing in the repository's checks holds the two apart once
both members exist: the tier boundaries allow any platform-primitive member to depend on
any other, in either direction.

**Risk class:** standard — this spec defines the published surface of a new workspace
member that other members will compile against, and it covers several interacting
behaviours (module visibility, lifecycle ordering, circular-chain reporting, lazy loading,
shutdown). It is not critical: no money, credential, personal data or permission decision
is involved, and the change is confined to the platform-primitives tier.

**Lifecycle path:** full spec, both review gates — `design.md` must bind each criterion
below to a correctness property, and `tasks.md` must order the work against a member that
does not exist yet and whose dependency (the container) is delivered by another spec.
Skipping either gate would leave the boundary between the two members recorded only in
prose.

## Discovery

**Current behaviour:**

- Neither member exists. `packages/os/` contains exactly three members — `contracts`,
  `metadata`, `testing` — plus `README.md`, `.gitkeep` and a `.DS_Store`. There is no
  `packages/os/container` and no `packages/os/application`.
- Nothing in the repository's source provides module composition, application composition
  or host construction. A grep for `defineModule`, `defineApplication` and `defineHost`
  across `packages/`, `services/` and `apps/academorix/docs/src/adr/` returns only the two accepted
  ADRs that name them and one unrelated string inside a pnpm content-addressed cache file.
- The vocabulary those functions must satisfy already exists and is published.
  `@stackra/contracts` declares `IApplicationContext` (a resolver plus `close(): Promise<void>`),
  `IModuleRef` (a resolver plus `create()`), `IContainerResolver` (`get` / `resolve` /
  `find`), `ModuleMetadata` (`imports` / `providers` / `exports`, with `Promise` and
  `ForwardReference` entries permitted in `imports`), `DynamicModule` (`module`, `global`),
  `IDiscoveryService` (`discoverProviders`, `discoverModules`), five lifecycle-hook
  interfaces and a `Scope` enum with `DEFAULT = 0`, `TRANSIENT = 1`, `REQUEST = 2`.
- A reference implementation that put all of this inside the container was committed and
  then deliberately deleted. At commit `8646ab6` the tree held
  `packages/os/container/src/core/application/{application.factory,application-context.service,application-builder.service}.ts`,
  `src/core/container/{container.registry,module,instance-loader.service,injector.service,module-ref,instance-wrapper}.ts`,
  `src/core/container/scanner.service.ts`, `src/core/module/lazy-module-loader.service.ts`
  and `src/core/utils/global-application.util.ts`, alongside 27 files matching `*.test.ts`.
  Commit `c654b95` removed the package.
- That reference implementation registers runtime globals from inside composition:
  `application-context.service.ts` calls `window.addEventListener("beforeunload", …)` when
  `window` is defined and otherwise `process.on("SIGTERM", …)`, at lines 439–449.
- No mechanism prevents the reversed dependency. `turbo.jsonc`'s `boundaries` block gives
  `tier:lib` a single rule — `{"dependencies": {"deny": ["tier:service", "tier:app"]}}` —
  so one `tier:lib` member may depend on another in either direction.
  `tools/scripts/validate-repository.mjs` contains no reference to either package name or
  to a dependency-direction rule.
- A naming hazard is already live in the lint configuration. `.oxlintrc.jsonc` restricts
  imports from `packages/*/*/src/core/**` with the pattern group `"**/application/**"`,
  whose message speaks about the four-layer rule. A subpath import of the future
  `@stackra/application` member from a package's `src/core/` would match that group and be
  rejected with a message about layers, not about packages.
- The four-layer check is narrower than "there is no fifth `src/` directory" implies.
  `validate-repository.mjs` sets `LAYER_DIRS = new Set(["core", "application", "infrastructure", "presentation"])`
  and computes `isLayered` as _all four present_; `UNKNOWN_SRC_LAYER` is reported only for a
  member that has all four. ADR-0036 records this as deliberate: a platform-archetype
  package does not have all four, so the check is silent on it by design.

**Repository topology:**

- This spec: `.agents/specs/004-application-split/` (the specs root the stage detector
  reports is `.agents/specs`; `.claude/specs` is its projection).
- The member this spec defines: `packages/os/application`, published as
  `@stackra/application`. Picked up by the existing `packages/os/*` glob in
  `pnpm-workspace.yaml` — no new glob entry.
- Its sibling and dependency: `packages/os/container`, published as `@stackra/container`,
  delivered by specs 002 and 003 and absent today.
- Its existing dependency: `packages/os/contracts` (`@stackra/contracts`), tagged
  `tier:lib` in its own `turbo.jsonc`.
- Files whose content this spec bears on: `turbo.jsonc` (root `boundaries`),
  `.oxlintrc.jsonc` (the `**/application/**` restricted-import group),
  `tools/scripts/validate-repository.mjs` (`LAYER_DIRS`, `UNKNOWN_SRC_LAYER`).
- Shared presets available to the new member: `packages/tooling/{typescript,oxlint,tsdown,vitest}`.

**Dependencies:**

- `@stackra/contracts` — exists at `packages/os/contracts`, tagged `tier:lib`; supplies
  every interface named above.
- `@stackra/container` — does not exist. Specs 002 (definition primitives) and 003
  (container runtime) produce it. This spec depends on behaviour those specs deliver, not
  on criterion numbers in them, because they are being authored concurrently and cannot be
  read here.
- Versions: every JS/TS version is a catalog reference in `pnpm-workspace.yaml`; a literal
  range in a member's `package.json` is a violation of `.claude/rules/versions.md`.
- Task names: `build · typecheck · lint · test · format · format:check · clean`, per
  `.claude/rules/task-vocabulary.md` and `turbo.jsonc`.
- Recoverable input, not a dependency: the reference implementation and its 27 test files
  at commit `8646ab6`.

**Ownership:**

- Member placement, the tier boundary and the container/application split —
  `architecture-guardian` (blocking), per the `sdlc` plugin's `ROSTER.md`.
- The new package's layout, barrels and export subpaths — `package-steward` (blocking for a
  new package or subpath).
- What the parity suite must prove and at what level — `test-engineer` (blocking on a red
  suite or an untested failure path).
- Catalog entries for anything the member needs — `dependency-steward`.
- ADR and rule text touched by the naming-hazard requirement — `docs-governance`.

**Constraints:**

- `apps/academorix/docs/src/adr/0009-container-definition-api.md` (**Accepted**) — decision 1 fixes
  which `define*` functions live in which member; decision 3 makes the deleted v3.0.1 a
  behavioural specification rather than shipped code; decision 7 assigns
  `ApplicationFactory`, `ApplicationContext`, `ApplicationBuilder`, the module graph, the
  dependency scanner, lazy module loading and lifecycle orchestration to
  `@stackra/application`, keeps the provider graph, resolution, scopes, disposal,
  `Injector`, `InstanceWrapper`, `ModuleRef` and the adapter in `@stackra/container`, and
  fixes the direction as `application → container → contracts`, never reversed. Its
  Consequences record that Awilix supplies neither circular-chain reporting nor module
  visibility, so both stay in this repository's own layer.
- `apps/academorix/docs/src/adr/0007-os-package-family.md` (**Accepted**) — `application` is a Wave 1
  member owning composition and runtime, and its Consequences record that
  `packages/os/application` and a package's own `src/application/` are different things
  with the same name, so every reference needs its path.
- `apps/academorix/docs/src/adr/0025-architecture-principles.md`, principle P4 — a package's
  application layer owns commands, queries, handlers, workflows, intents, capabilities,
  tools and application services. That is what `packages/os/application` composes; it is
  not what `packages/os/application` is.
- `apps/academorix/docs/src/adr/0026-ai-is-not-a-fifth-layer.md` (**Accepted**) and the
  `UNKNOWN_SRC_LAYER` report in `tools/scripts/validate-repository.mjs` — no fifth
  top-level directory in a layered package's `src/`.
- `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md` (**Accepted**) — the platform
  archetype is **binding** for `@stackra/{contracts,metadata,testing}`; its shape is `core/`
  plus ecosystem entry points and never `presentation/`.
- `apps/academorix/docs/src/adr/0004-package-internal-structure.md`, `0010-file-naming-and-export-discipline.md`,
  `0011-documentation-and-source-comment-standard.md`, `0021-tier-dependency-direction.md`,
  `0024-monorepo-package-taxonomy.md`, `0031-service-package-pairing.md`,
  `0032-import-specifier-style.md`, `0034-test-file-placement.md` — all Accepted, all
  governing the new member's shape, naming, imports and test placement.
- `.claude/rules/workspace-layout.md`, `.claude/rules/task-vocabulary.md`,
  `.claude/rules/versions.md`.
- `apps/academorix/docs/src/plans/container-architecture-consolidation.mdx` — Part 0 (define /
  collect / check / project, and the increment ladder placing this work at Rung 1), Part 2
  (findings A-2, A-4, A-5, A-6 on the reference implementation), Part 6 (the target API and
  layering), Part 11 (the capability matrix, and the two capabilities Awilix does not
  supply).

**Sources:**

| Source                                                                                                 | What it established                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ls packages/os/`                                                                                      | `packages/os/` holds `contracts`, `metadata`, `testing` only; no `container`, no `application`.                                                         |
| `grep -rn "defineModule\|defineApplication\|defineHost" packages/ services/ apps/academorix/docs/src/adr/`        | The three functions are named only in ADR-0007 and ADR-0009; no source implements them.                                                                 |
| `packages/os/contracts/src/container/{application-context,container-resolver,module-ref}.interface.ts` | `IApplicationContext` = resolver + `close()`; `IContainerResolver` = `get` / `resolve` / `find`; `IModuleRef` = resolver + `create()`.                  |
| `packages/os/contracts/src/di/{module-metadata,dynamic-module}.interface.ts`                           | `ModuleMetadata` carries `imports` / `providers` / `exports`, with `Promise` and `ForwardReference` import entries; `DynamicModule` adds `global`.      |
| `packages/os/contracts/src/di/scope.enum.ts`                                                           | `Scope.DEFAULT = 0`, `TRANSIENT = 1`, `REQUEST = 2`.                                                                                                    |
| `packages/os/contracts/src/discovery/discovery-service.interface.ts`                                   | `IDiscoveryService` declares `discoverProviders` and `discoverModules`, both predicate-driven and async.                                                |
| `git show --stat 8646ab6` and `git show --stat c654b95`                                                | The reference container was committed as parked, then deliberately deleted as "a reference implementation … not the target".                            |
| `git ls-tree -r --name-only 8646ab6 -- packages/os/container`                                          | The application factory, context, builder, module registry, instance loader, scanner and lazy module loader all lived inside the container package.     |
| `git ls-tree -r … \| grep -c '\.test\.ts$'` at `8646ab6`                                               | 27 files matching `*.test.ts` — the recoverable behavioural corpus (the plan's prose says 26).                                                          |
| `git show 8646ab6:…/application-context.service.ts` lines 417–449                                      | Composition registered `window.addEventListener("beforeunload")` / `process.on("SIGTERM")` directly.                                                    |
| `turbo.jsonc` lines 86–111                                                                             | `tier:lib` denies only `tier:service` and `tier:app`; lib-to-lib dependencies are unrestricted in both directions.                                      |
| `grep -n "stackra/application\|stackra/container" tools/scripts/validate-repository.mjs`               | No result — no dependency-direction check exists today.                                                                                                 |
| `tools/scripts/validate-repository.mjs` lines 447–473                                                  | `LAYER_DIRS` is the four names; `isLayered` requires all four; `UNKNOWN_SRC_LAYER` fires only for a member that has all four.                           |
| `.oxlintrc.jsonc` lines 62–81                                                                           | `packages/*/*/src/core/**` restricts the pattern group `**/application/**` with a message about layers — a subpath of `@stackra/application` matches.   |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`                                                   | Status Accepted; decisions 1, 3 and 7; the `application → container → contracts` direction; Awilix supplies neither visibility nor circular chains.     |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                                                          | Status Accepted; `application` is a Wave 1 member; the `packages/os/application` versus `src/application/` collision is recorded in Consequences.       |
| `apps/academorix/docs/src/adr/0025-architecture-principles.md`, row P4                                            | The application layer owns commands, queries, handlers, workflows, intents, capabilities, tools and application services.                               |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`                                            | The platform archetype is binding for the three existing `@stackra/*` members; its shape is `core/` plus ecosystem entry points, never `presentation/`. |
| `apps/academorix/docs/src/plans/container-architecture-consolidation.mdx` Parts 0, 2, 6, 11                       | The target layering, finding A-2 (container owns application), finding A-5 (runtime leaks), and the capability matrix.                                  |
| `node …/scripts/spec-status.mjs --json`                                                                | Specs root is `.agents/specs`; `004-application-split` exists and is stage `empty`.                                                                     |
| `packages/os/contracts/turbo.jsonc`, root `pnpm-workspace.yaml`                                        | Platform-primitive members carry `tier:lib` and are enrolled by the existing `packages/os/*` glob.                                                      |

## Introduction

This repository is about to gain a dependency-injection container. The question this spec
answers is what that container is _not_ responsible for.

In the implementation this repository inherited and deleted, one package held both halves:
the narrow resolution core — register a dependency, resolve it, scope it, dispose it — and
everything above it, which is composition. Composition is a different job with different
inputs: it reads module declarations, walks an import graph, decides which of a module's
dependencies are visible to which other module, orders the startup and shutdown hooks,
loads a module after the process is already running, and ends the whole thing cleanly. The
two were fused, so a consumer that wanted a resolved dependency also linked a dependency
scanner and a shutdown orchestrator, and a composition concern could reach into resolution
internals without anyone noticing.

Two accepted decisions already say this should be two members and which half owns what.
What is missing is a statement of the boundary precise enough to build against and to check
— what crosses it, in which direction, and what a reader sees when something crosses it the
wrong way. That is this spec. It defines the composition member's behaviour: how a module
is declared, how modules compose into an application, how an application becomes a running
host, what the host does on the way up and on the way down, what a module keeps private,
what a cycle looks like when it is reported, and what happens when a module arrives late.

It also handles one hazard head-on. Two different things in this repository are called
"application": the member `packages/os/application`, and the `src/application/` directory
inside a layered package. The first composes modules. The second, under principle P4, holds
a package's commands, queries, handlers, workflows, intents, capabilities, tools and
application services. They are not related, they will appear in the same sentence often, and
one of the repository's own lint rules already matches both. Every reference in this spec
carries its path, and one requirement below exists purely so a reader who trips over the
collision gets told which of the two they hit.

**Users:**

- **Package Author** — the contributor implementing `packages/os/application`.
- **Consumer Author** — the contributor writing a module or application definition in
  another workspace member, who composes what they wrote into a running host.
- **Reviewer** — the contributor or roster agent approving a change that touches either
  member's published surface or the boundary between them.

**Business outcome:** a workspace member can take a dependency on resolution without
inheriting bootstrap, scanning, lazy loading and shutdown orchestration, and the direction
between the two members is reported by a check rather than remembered by a reviewer.

**In scope:** declaring a module as inert data; composing modules into an application that
starts nothing; constructing a running host from that application; ordered startup and
shutdown; module visibility, including modules visible without an explicit import; circular
import chains and the deferred reference that breaks them; loading a module after the host
has started; enumerating the composed modules and dependencies; runtime neutrality and
opt-in process-signal handling; the one-way dependency direction and the check that reports
it; the `application` naming collision; behavioural parity with the recoverable reference
corpus.

**Out of scope:**

- Provider declaration (`defineToken`, `defineValue`, `defineClass`, `defineFactory`,
  `defineProvider`) and the serializable/implementation boundary — spec 002 owns them, and
  duplicating their criteria here would create two authorities for one surface.
- The resolver engine, the adapter behind it, scope creation and per-registration disposal —
  spec 003 owns them; this spec consumes the resolution surface the contracts package
  already declares.
- Provider interception — ADR-0009 records it as new capability, not a port, and spec 006
  owns it.
- The optional decorator authoring subpath — spec 005 owns it, and this member's surface is
  reachable without it.
- An intermediate representation, a compiler or any generated artefact — the plan places
  this work at Rung 1, where one projection exists; extraction is triggered by a second
  projection duplicating parse logic, which has not happened.
- React, worker and service-framework entry points for the host — each is an ecosystem
  integration with its own consumer and its own review; the host contract below is what they
  would be built on.
- Request-scope isolation semantics — the scope the host hands out is the container's, and
  spec 003 defines what it guarantees.

**Measurable success:** criterion 1.3 — the container member's published surface carries no
module composition, host construction or lifecycle orchestration — and criterion 10.4 — a
dependency declared from the container member to the application member makes the workspace
quality gate report a non-zero result naming the file and the specifier. Behavioural parity
is criterion set 12: each of module visibility, lifecycle ordering, circular-chain reporting
and lazy module loading is re-proved by an executable test in the new member.

## Glossary

| Term                        | Definition                                                                                                                                                                                                                                                                                   |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Application Package         | The workspace member at `packages/os/application`, published as `@stackra/application`, owning module composition, application composition, host construction and lifecycle orchestration. Always written with its path when a reader could confuse it with the Application Layer Directory. |
| Container Package           | The workspace member at `packages/os/container`, published as `@stackra/container`, owning provider declaration, resolution, scope creation and disposal. Delivered by specs 002 and 003; absent today.                                                                                      |
| Contracts Package           | The workspace member at `packages/os/contracts`, published as `@stackra/contracts`, declaring the dependency-injection vocabulary both other members compile against.                                                                                                                        |
| Application Layer Directory | A layered package's own `src/application/` directory, holding that package's commands, queries, handlers, workflows, intents, capabilities, tools and application services. A different thing from the Application Package, with the same word in its name.                                  |
| Module Definition           | The value a Consumer Author produces to declare one module: its name, the modules it imports, the Provider Descriptors it registers, and its Export Set. Plain data, readable without being executed.                                                                                        |
| Application Definition      | The value a Consumer Author produces to compose Module Definitions into one named application. Describes composition; constructs nothing and starts nothing.                                                                                                                                 |
| Host                        | The running runtime constructed from an Application Definition. Exposes the resolution surface, owns the Lifecycle Sequence, creates scopes and closes.                                                                                                                                      |
| Module Graph                | The directed graph whose nodes are the Module Definitions reachable from an Application Definition and whose edges are their import declarations.                                                                                                                                            |
| Export Set                  | The subset of a module's registered dependencies that a module importing it may resolve. A registered dependency absent from the Export Set is private to its module.                                                                                                                        |
| Global Module               | A Module Definition marked so that its Export Set is resolvable from a module that declares no import of it.                                                                                                                                                                                 |
| Provider Descriptor         | A declaration of how one dependency is produced, distinguishing production from an existing value, a class, a factory or another identifier. Its shape is fixed by spec 002 and consumed here.                                                                                               |
| Token                       | A typed identifier used to request a dependency, carrying a runtime identity and the type the identity resolves to.                                                                                                                                                                          |
| Token Identity              | The value by which two Tokens are compared for equality and by which a Token is written into a report.                                                                                                                                                                                       |
| Deferred Reference          | The marker a Consumer Author places on an import or a dependency to name a module or Token whose value is not yet available, so a cycle can be constructed.                                                                                                                                  |
| Lifecycle Hook              | A declared interface a dependency may implement to be called at a defined point in startup or shutdown: module initialisation, application bootstrap, pre-shutdown, module destruction, application shutdown.                                                                                |
| Lifecycle Sequence          | The ordered set of Lifecycle Hook invocations and disposal calls a Host performs on startup and on close.                                                                                                                                                                                    |
| Lazy Module Load            | The registration of a Module Definition into a Host that has already started, from a function supplied by the caller at the point of the request.                                                                                                                                            |
| Resolution Surface          | The `get` / `resolve` / `find` contract the Contracts Package declares, by which a caller requests a dependency by Token.                                                                                                                                                                    |
| Approved Surface List       | The enumerated set of symbol names the Application Package exports from its root entry point, fixed by review before implementation begins.                                                                                                                                                  |
| Boundary Check              | The automated check that reports whether a dependency or an import crosses between the Container Package and the Application Package in the forbidden direction.                                                                                                                             |
| Workspace Quality Gate      | The repository's combined lint, format-check, type-check, test and validation step, run under the task names the repository's task vocabulary defines. A requirement naming it is satisfied when the gate reports the stated result.                                                         |
| Tier Tag                    | The workspace marker declaring which other tiers a member may depend on and which may depend on the member.                                                                                                                                                                                  |
| Entry Point                 | A path at which a consumer may import from a member, as declared by that member's package manifest.                                                                                                                                                                                          |
| Package Author              | The contributor implementing the Application Package.                                                                                                                                                                                                                                        |
| Consumer Author             | The contributor declaring Module Definitions and Application Definitions in another workspace member.                                                                                                                                                                                        |
| Reviewer                    | The contributor or roster agent approving a change to either member's published surface or to the boundary between them.                                                                                                                                                                     |

## Requirements

### Requirement 1: A composition member separate from the resolver

**User Story:** As a Package Author, I want composition and lifecycle to live in a member
distinct from the resolver, so that a consumer needing only dependency resolution does not
also link bootstrap, scanning and shutdown orchestration.

#### Acceptance Criteria

1. THE Application Package SHALL publish module declaration, application composition and
   host construction as its root Entry Point surface.
2. THE Application Package SHALL limit its workspace-local dependencies to the Container
   Package and the Contracts Package.
3. THE Container Package SHALL publish provider declaration, resolution, scope creation and
   disposal without publishing module composition, host construction or Lifecycle Sequence
   orchestration.
4. THE Application Package SHALL carry the platform-primitives Tier Tag.
5. THE Application Package SHALL present the source shape the repository's accepted
   archetype for a platform-primitive member prescribes.
6. IF the Application Package's root Entry Point exports a symbol absent from the Approved
   Surface List, THEN THE Workspace Quality Gate SHALL report a failure naming the symbol.

### Requirement 2: A module declaration is inert data

**User Story:** As a Consumer Author, I want a module declaration to be a plain value that a
reader can inspect without running it, so that a tool other than the runtime can report what
an application is composed of.

#### Acceptance Criteria

1. WHEN a Consumer Author declares a Module Definition, THE Application Package SHALL return
   a value carrying the module's name, its declared imports, its registered Provider
   Descriptors and its Export Set.
2. WHEN a Consumer Author declares a Module Definition, THE Application Package SHALL defer
   production of the dependencies the Module Definition registers until a Host is
   constructed.
3. WHERE a Module Definition is marked as a Global Module, THE Application Package SHALL
   record that marking in the returned value.
4. WHERE a Module Definition declares an import as a Deferred Reference, THE Application
   Package SHALL record the Deferred Reference in the returned value without evaluating the
   referenced module.
5. IF a Module Definition omits the module name, THEN THE Application Package SHALL reject
   the declaration and report the omitted field name.
6. IF a Module Definition lists a Token in its Export Set that no Provider Descriptor in
   that Module Definition registers and no declared import exports, THEN THE Application
   Package SHALL reject the declaration and report the Token Identity.

### Requirement 3: An application composes without starting

**User Story:** As a Consumer Author, I want an application declaration to describe
composition and start nothing, so that one declaration serves a test, an edge runtime and a
service unchanged.

#### Acceptance Criteria

1. WHEN a Consumer Author declares an Application Definition, THE Application Package SHALL
   return a value naming the application and listing the composed Module Definitions.
2. WHEN a Consumer Author declares an Application Definition, THE Application Package SHALL
   defer production of the dependencies the composed Module Definitions register until a
   Host is constructed.
3. WHEN a Consumer Author declares an Application Definition, THE Application Package SHALL
   leave process-level and document-level event registration to the Consumer Author.
4. IF an Application Definition composes two Module Definitions carrying the same module
   name, THEN THE Application Package SHALL reject the declaration and report both module
   names.
5. IF an Application Definition composes no Module Definition, THEN THE Application Package
   SHALL reject the declaration and report the empty composition.

### Requirement 4: Host construction and an ordered lifecycle

**User Story:** As a Consumer Author, I want one call that turns an Application Definition
into a running Host and one call that shuts it down in a defined order, so that startup and
shutdown are reproducible rather than incidental.

#### Acceptance Criteria

1. WHEN a Consumer Author constructs a Host from an Application Definition, THE Application
   Package SHALL build the Module Graph before invoking a startup Lifecycle Hook.
2. WHEN a Host starts, THE Host SHALL invoke the module-initialisation hook on each
   initialised dependency before invoking the application-bootstrap hook.
3. WHEN a Host starts, THE Host SHALL invoke the module-initialisation hook on an imported
   module's dependencies before invoking it on the importing module's dependencies.
4. WHEN a Consumer Author closes a Host, THE Host SHALL invoke the pre-shutdown hook, then
   the module-destruction hook, then the application-shutdown hook, then each registered
   disposal function, in that order.
5. THE Host SHALL expose the Resolution Surface the Contracts Package declares.
6. IF a startup Lifecycle Hook raises an error, THEN THE Host SHALL stop the startup
   sequence, dispose the dependencies already initialised, and report the raised error
   together with the module name that raised it.
7. IF a shutdown step raises an error, THEN THE Host SHALL continue the remaining shutdown
   steps and report each raised error once the sequence has completed.
8. IF a caller requests a dependency from a Host that has closed, THEN THE Host SHALL reject
   the request and report that the Host has closed.

### Requirement 5: A module boundary is a real boundary

**User Story:** As a Consumer Author, I want a module's private dependencies to stay private
and its Export Set to be reachable from importing modules, so that a module boundary
constrains resolution rather than describing intent.

#### Acceptance Criteria

1. WHEN a dependency in an importing module requests a Token in an imported module's Export
   Set, THE Host SHALL resolve the Token to the imported module's instance.
2. WHERE a Module Definition is a Global Module, THE Host SHALL resolve that module's Export
   Set for a requesting module that declares no import of it.
3. WHEN two modules reachable from one Application Definition register the same Token, THE
   Host SHALL resolve that Token for a requesting module to the instance registered by the
   module that requesting module imports.
4. IF a dependency requests a Token that another reachable module registers but omits from
   its Export Set, THEN THE Host SHALL reject the Host construction and report the
   requesting module name, the Token Identity and the owning module name.
5. IF a dependency requests a Token that no reachable module registers, THEN THE Host SHALL
   reject the Host construction and report the requesting module name and the Token
   Identity.

### Requirement 6: A cycle is reported as a named chain

**User Story:** As a Consumer Author, I want a circular dependency reported as an ordered
chain of names, so that I can see which link to defer instead of reading a stack trace.

#### Acceptance Criteria

1. WHERE a Module Definition declares an import as a Deferred Reference, THE Application
   Package SHALL evaluate that import after the imports declared without a Deferred
   Reference have been evaluated.
2. WHERE a cycle in the Module Graph contains a Deferred Reference, THE Host SHALL construct
   the Host and resolve the dependencies of both modules participating in the cycle.
3. IF the Module Graph contains a cycle in which no import is a Deferred Reference, THEN THE
   Host SHALL reject the Host construction and report the cycle as an ordered list of module
   names that begins and ends with the same module name.
4. IF the dependency graph within one module contains a cycle in which no dependency is a
   Deferred Reference, THEN THE Host SHALL reject the Host construction and report the cycle
   as an ordered list of Token Identities that begins and ends with the same Token Identity.

### Requirement 7: A module can arrive after the host has started

**User Story:** As a Consumer Author, I want to register a module after the Host is running,
from a function I supply at that moment, so that a rarely exercised module's construction
cost is paid when it is first used.

#### Acceptance Criteria

1. WHEN a caller requests a Lazy Module Load with a function returning a Module Definition,
   THE Host SHALL register that Module Definition's Provider Descriptors and return a
   Resolution Surface scoped to the registered module.
2. WHEN a caller requests a Lazy Module Load for a Module Definition the Host has already
   registered, THE Host SHALL return the Resolution Surface for the existing registration
   and leave the registration unchanged.
3. WHEN a Host closes after a Lazy Module Load, THE Host SHALL include the lazily registered
   module's dependencies in the Lifecycle Sequence.
4. IF the function supplied to a Lazy Module Load raises an error, THEN THE Host SHALL reject
   the request, report the raised error, and leave the Module Graph as it stood before the
   request.
5. IF a lazily registered module's dependency requests a Token that no reachable module
   registers, THEN THE Host SHALL reject the Lazy Module Load and report the requesting
   module name and the Token Identity.

### Requirement 8: The composition is readable from the host

**User Story:** As a Consumer Author, I want to enumerate the composed modules and the
registered dependencies from a running Host, so that a report about the composition comes
from the same declarations the Host resolves from.

#### Acceptance Criteria

1. WHEN a caller enumerates a Host's modules, THE Host SHALL return each module reachable
   from the Application Definition together with each module registered by a Lazy Module
   Load.
2. WHEN a caller enumerates the dependencies matching a supplied predicate, THE Host SHALL
   return each matching dependency together with the name of the module that registered it.
3. THE Host SHALL derive an enumeration result from the same Module Definitions it resolves
   dependencies from.
4. IF a caller requests a module by a name absent from the Module Graph, THEN THE Host SHALL
   reject the request and report the requested module name.

### Requirement 9: The host leaves the process to its owner

**User Story:** As a Consumer Author deploying to a server process, a browser and an edge
runtime, I want the Host to register a process-level or document-level handler only when I
ask for one, so that composing an application does not attach a handler in a runtime that
does not own the process.

#### Acceptance Criteria

1. WHEN a Host starts, THE Host SHALL leave process-signal handling and document-unload
   handling to the caller.
2. WHERE a caller enables automatic shutdown for a named process signal, THE Host SHALL run
   the shutdown sequence defined in criterion 4.4 when that signal arrives.
3. THE Application Package SHALL type-check under each target configuration the repository's
   shared TypeScript presets declare for a server runtime, a browser runtime and a worker
   runtime.
4. IF the Application Package's source reads a runtime global that one of those three target
   configurations leaves undeclared, THEN THE Workspace Quality Gate SHALL report a failure
   naming the file and the global.

### Requirement 10: The dependency direction is checked, not remembered

**User Story:** As a Reviewer, I want a dependency from the Container Package to the
Application Package to fail a check, so that the split holds without depending on a reviewer
noticing it.

#### Acceptance Criteria

1. WHEN the Container Package's manifest declares a dependency on the Application Package,
   THE Boundary Check SHALL report a failure.
2. WHEN a source file in the Container Package imports an Entry Point the Application
   Package publishes, THE Boundary Check SHALL report a failure.
3. WHEN the Application Package's manifest declares a dependency on the Container Package,
   THE Boundary Check SHALL report success.
4. WHEN the Workspace Quality Gate runs and the Boundary Check reports a failure, THE
   Workspace Quality Gate SHALL report a non-zero result naming the file and the imported
   specifier.
5. IF the Container Package and the Application Package both declare a dependency on the
   other, THEN THE Boundary Check SHALL report a failure naming both members.

### Requirement 11: The two things called "application" are told apart

**User Story:** As a Reviewer reading a diff or a failure message, I want to know whether
"application" means the composition member or a package's own layer directory, so that I do
not diagnose one as the other.

#### Acceptance Criteria

1. THE Application Package SHALL be referred to in this repository's documentation by its
   workspace path together with its published package name.
2. WHEN a source file in a package's core layer directory imports an Entry Point the
   Application Package publishes, THE Workspace Quality Gate SHALL report a failure whose
   message names the Application Package's published specifier.
3. WHEN a source file in a package's core layer directory imports that package's own
   Application Layer Directory, THE Workspace Quality Gate SHALL report a failure whose
   message names the Application Layer Directory.
4. THE Application Package SHALL state in its own module header documentation that it is
   distinct from a package's Application Layer Directory.

### Requirement 12: The behaviours already proved are proved again

**User Story:** As a Reviewer, I want each composition behaviour the deleted reference
implementation demonstrated to be demonstrated again against the new surface, so that the
split cannot quietly drop one.

#### Acceptance Criteria

1. THE Application Package SHALL carry an executable test demonstrating that a dependency
   omitted from a module's Export Set is unresolvable from an importing module.
2. THE Application Package SHALL carry an executable test demonstrating the startup and
   shutdown order stated in criteria 4.2 and 4.4.
3. THE Application Package SHALL carry an executable test demonstrating the ordered chain
   reported for a cycle with no Deferred Reference.
4. THE Application Package SHALL carry an executable test demonstrating a Lazy Module Load
   into a started Host.
5. IF one of the tests named in criteria 12.1 to 12.4 is absent, THEN THE Workspace Quality
   Gate SHALL report a failure naming the missing behaviour.

## Non-Functional Requirements

### Requirement 13: Determinism and dependency cost

**User Story:** As a Consumer Author, I want the same Application Definition to produce the
same initialisation order and to cost no dependency beyond the two members it is built on,
so that a startup difference between two runs is a real difference and the member stays
cheap to depend on.

#### Acceptance Criteria

1. WHEN a Host is constructed twice from the same Application Definition within one process,
   THE Host SHALL initialise the modules in the same order on both constructions.
2. THE Application Package SHALL limit its published runtime dependencies to the Container
   Package and the Contracts Package.
3. IF the Application Package declares a published runtime dependency outside the pair named
   in criterion 13.2, THEN THE Workspace Quality Gate SHALL report a failure naming the
   dependency.
4. THE Application Package SHALL express every dependency version as a reference to the
   workspace's central version catalog.

## Quality Rules Applied To This Document

Every criterion above was checked against the INCOSE rules:

| Rule                        | Meaning                                                                         |
| --------------------------- | ------------------------------------------------------------------------------- |
| Active voice                | The system is the subject and it acts. Not "the record is updated".             |
| No vague terms              | No "quickly", "adequate", "reasonable", "user-friendly", "robust", "efficient". |
| No pronouns                 | Repeat the noun. "it", "they", "this" are ambiguous under review.               |
| Consistent terminology      | One name per concept, matching the Glossary, every time.                        |
| Explicit conditions         | Triggers and states are stated, never implied.                                  |
| Measurable criteria         | A tester can determine pass or fail without asking a question.                  |
| One thought per requirement | No compound behaviour behind a single number.                                   |
| No escape clauses           | No "where possible", "if feasible", "as appropriate", "if practical".           |
| No absolutes                | No "never", "always", "all", "100%", "every conceivable".                       |
| Solution-free               | What the system does, not the class, table, queue or library that does it.      |
| Prefer positive statements  | Say what the system does rather than `SHALL NOT`.                               |

### Worked examples

| Defect           | Rejected                                                                                            | Accepted                                                                                                                                |
| ---------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Vague            | The system shall quickly process requests                                                           | WHEN a request is received, THE System SHALL process it within 200ms                                                                    |
| Vague            | The interface shall be user-friendly                                                                | WHEN a validation error occurs, THE Console SHALL display the failing field name and the correction required                            |
| Passive          | Records shall be archived nightly                                                                   | WHILE the archive window is open, THE Archiver SHALL move records older than 90 days to cold storage                                    |
| Pronoun          | WHEN the job finishes, THE Runner SHALL notify it                                                   | WHEN a job finishes, THE Runner SHALL publish a `job.completed` event to the Notification Service                                       |
| Escape clause    | THE System SHALL retry the payment where possible                                                   | IF a payment attempt returns a retryable error, THEN THE Payment Service SHALL retry the attempt up to 3 times with exponential backoff |
| Absolute         | THE System SHALL never lose a message                                                               | IF the broker acknowledgement is not received within 5s, THEN THE Publisher SHALL re-enqueue the message with the same idempotency key  |
| Compound         | WHEN a user signs up, THE System SHALL create an account and send a welcome email and start a trial | Three criteria, one per behaviour                                                                                                       |
| Solution-bearing | THE System SHALL store sessions in Redis with a 30-minute TTL                                       | WHILE a session has been idle for less than 30 minutes, THE Session Service SHALL treat the session as active                           |
| Negative         | THE System SHALL NOT accept an expired token                                                        | IF a presented token has passed its expiry timestamp, THEN THE Gateway SHALL reject the request with status 401                         |

---

## Amendment — 2026-09-24, by ADR-0039

**`defineHost` is removed.** `defineApplication(rootModule, options)` constructs an application
through the `ApplicationFactory` that ADR-0009 Decision 7 already assigns to this member — a
decision this document quotes in its own Discovery section and then departed from. Appended
rather than renumbered: specs 003, 006 and 011 cite these criterion numbers.

### The surface

```ts
const application = await defineApplication(rootModule, options);
await application.start();
await application.close();
```

A root module composes through its own `imports`, so it is the application. There is no
separate Application Definition value.

### How the requirements above re-express

| Requirement                                             | Status                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **3** — an application composes without starting        | **Re-expressed.** 3.1's naming and 3.2's deferral become properties of construction. 3.4 (two modules, one name) and 3.5 (empty composition) become checks inside `defineApplication`. 3.3 is subsumed by Requirement 9, which is unchanged.                                                                                                            |
| **4** — Host construction and an ordered lifecycle      | **Re-expressed, split across two calls.** 4.1 and every "reject the Host construction" in Requirements 5 and 6 belong to `defineApplication`, which performs no side effect and therefore fails with nothing to dispose. 4.2, 4.3 and 4.6 belong to `start()`. 4.4 and 4.7 belong to `close()`. 4.5 and 4.8 are properties of the returned application. |
| **1, 2, 5, 6, 7, 8, 10, 11, 12, 13**                    | **Unchanged.** Each describes the thing, not the verb that makes it.                                                                                                                                                                                                                                                                                    |
| **9** — the application leaves the process to its owner | **Unchanged and reinforced.** Under Encore, Encore owns the process, so an installed signal handler is two things racing to shut down. `enableShutdownHooks` in `options` is the opt, defaulting off.                                                                                                                                                   |

### Three additions this document did not cover

1. **Construction performs no side effect.** Reading configuration, opening a connection or
   acquiring an infrastructure handle during construction would make a construction failure a
   dirty one, merging the clean failure mode into the dirty one that Requirements 5, 6 and 4.6
   were written around. It also yields a validated-but-not-started state, which Requirement 8
   currently cannot reach without booting the application.
2. **`options` holds exactly two entries** — `onDiagnostic` and `enableShutdownHooks`. The
   container emits diagnostics through a caller-supplied callback because it cannot import a
   logger: ADR-0009 Decision 7 fixes the direction `application → container → contracts`, and
   ADR-0007 places `logger` in Wave 2 against `container` in Wave 1. Emitting is zero-cost when
   no callback is supplied — no event object is allocated.
3. **An application is extended by modules, not by a builder.** No `withMiddleware`,
   `withExceptionHandler` or `withGuard`. An exception handler is a provider bound to a
   well-known token; middleware is providers whose order the array preserves; interception is
   `defineInterceptor`. `options` is data a compiler can read, and a fluent chain is code it
   cannot — the argument ADR-0038 already used against convention-based dispatch.

**Not decided here:** where configuration values come from (the `config` member's spec), and
transports — ADR-0039 Decision 3 refuses them outright, because ADR-0033 makes
`services/<product>/encore.app` the only place a port or a gateway is configured.
