# Design Document

## Amendment — 2026-09-24: the structural shape this design assumed is decided, differently

**What this design assumed.** The Overview below recorded, and Open Question 10 held open, an
assumption borrowed from spec 003's Open Question 1: that spec 002's `inject` would widen to
`readonly (string | null)[]`, that a **seventh** structural field `optional: readonly number[]`
would hold the optional positions, and that `DefinitionImplementation` would gain `deferred`.

**What was decided.** ADR-0009 Decision 4 was corrected and amended on 2026-09-24 and fixes the
Structural Half at **exactly six fields** — `token`, `kind`, `inject`, `scope`, `durable`,
`aliasOf` — with `inject` holding one entry per dependency,
`{ token: string | null; optional: boolean }`. The positional array plus `optional: number[]` is
the alternative that clause names and rejects: two arrays that must stay in sync are an
invariant nothing structural enforces, and a bare sentinel inside `inject` ages badly the first
time a position has a second reason to carry no identity. Adding to the six is a spec-level
change and amends the clause in the same edit; this design adds none.

**What it changes here: one criterion, and a loss this design predicted does not occur.** As
this design already established, exactly one criterion depends on the shape — **6.4**, the
intra-module dependency cycle "in which no dependency is a Deferred Reference". The design
recorded that under a narrower encoding 6.4 would degenerate to "every intra-module dependency
cycle is rejected" and lose its exemption. **That loss does not happen.** Under the entry shape
a deferred position is fully expressible as `{ token: null, optional: false }`, so 6.4 keeps its
exemption clause and Property 15 keeps both of its arms: a cycle every position of which has a
non-`null` `token` is rejected, and a cycle one position of which carries `token: null` is not.
The degeneration is struck from this document rather than left standing, because a design that
records a capability loss that did not occur will be read as evidence for a constraint that does
not exist.

**What does not change.** Nothing about module identity, the Module Graph, imports, exports,
lifecycle ordering, Lazy Module Load or the boundary-name identity moves. A **module import**
Deferred Reference still travels through `ModuleDefinition.imports` as
`ForwardReference<ModuleDefinition>` — a different channel from `inject` entirely — so criteria
2.4, 6.1 and 6.2 are untouched by the encoding either way. `DefinitionImplementation.deferred`
survives from spec 003's proposal, because a thunk is runtime-only by the same ADR clause's
structure/implementation split.

**What is still open.** Spec 005's Open Question 1 — field injection, where a property name is
not a position — is **not** resolved by this ADR. An Injection Entry carries an optional flag,
not a property name, so the `properties` channel spec 005 proposes still has no home in the
Structural Half and still needs its own decision. This design's forward-compatibility note about
that proposal stands unchanged: if it lands, the graph walk gains property Injection Sites as
additional edges and no property below changes its statement.

**Property numbering is preserved.** Property 15 carries a restated body under its original
number. No property was added, removed or renumbered, and the coverage table still accounts for
all 65 criteria.

**Sections revised by this amendment:** Overview ("The structural shape this design assumes");
Glossary's inherited-vocabulary paragraph; Property 15; Open Question 10.

## Overview

Spec 003 left `@stackra/container` with a Root Resolver that answers a request from a named
**Resolution Boundary**, and it named the seam deliberately: `ResolutionBoundary` is
"the seam with the Application Package. Spec 004's `defineModule` produces values of this
shape; this member never asks where one came from." This design fills that seam and nothing
more. `packages/os/application` owns two authored verbs, one graph, one lifecycle and one
lazy path; every question about _which_ definition answers _which_ request stays where spec
003 put it, in `visibleSource`.

The decision that makes the rest cheap is a single identity: **a Module Definition's `name`
is the Resolution Boundary's `name`**. Because spec 003 keys every registration as
`"<boundary>#<identity>"` and reports every rejection with the boundary name in it, criteria
5.4, 5.5 and 6.4 — "report the requesting module name, the Token Identity and the owning
module name" — are already satisfied by the container's own `TokenNotVisibleError`,
`UnresolvedDependencyError` and `CircularDependencyError`. This member does not wrap them,
does not re-derive visibility, and declares no second lookup. What it adds is the three
things a boundary set cannot express: module _identity and import cycles_ (a boundary import
cycle is harmless to `visibleSource`, because visibility is non-transitive, so spec 003 never
looks for one), _ordered lifecycle_ over the import partial order, and _arrival after start_.

ADR-0039 collapsed three verbs into one, and this design is written against it rather than
against the superseded prose above the amendment. `defineApplication(rootModule, options)`
builds and validates, returning an application in a **Validated** state that has constructed
nothing; `start()` instantiates and runs hooks; `close()` runs the four shutdown phases. The
root module _is_ the application — there is no Application Definition value — and `options`
holds exactly `onDiagnostic` and `enableShutdownHooks`. There is no transports block, no
`listen`, and no fluent builder: `ApplicationBuilder` exists as the component that builds the
graph and is not exported (ADR-0039 Decision 8).

**Approach:** `defineModule` returns inert data; `defineApplication` projects the reachable
module set onto spec 003's `ResolutionBoundary[]`, calls `createRootResolver` once — which is
where every visibility and dependency rejection happens, with nothing constructed — and wraps
the resulting resolver in an `ApplicationContext` that owns a deterministic initialisation
order, the four-phase shutdown, enumeration, and opt-in signal handling confined to one file.

**Key trade-off:** delegating visibility and dependency-cycle detection to the container makes
this member small and makes its error messages the container's, which means a consumer who
never names `@stackra/container` will nonetheless read `STACKRA_CONTAINER_*` codes out of a
`defineApplication` failure. That is accepted: the alternative is a translation layer whose
only product is a second vocabulary for the same defect, and re-deriving visibility here is
precisely the duplication ADR-0009 Decision 7 split the two members to avoid. The cost is
named in Error Handling rather than hidden.

**Research summary:**

- **Discovery is correct on every material fact and one of them has since changed.** Its
  "current behaviour" survey holds: `packages/os/` is still `contracts`, `metadata`, `testing`;
  `packages/os/application` and `packages/os/container` do not exist; `turbo.jsonc`'s
  `tier:lib` rule is still `{"dependencies": {"deny": ["tier:service", "tier:app"]}}`, so
  lib-to-lib is unrestricted in both directions and **no Boundary Check exists today**;
  `.oxlintrc.jsonc`'s `packages/*/*/src/core/**` override still restricts one pattern group
  containing `"**/application/**"` with a single message about layers. What has changed is that
  Discovery's list of the three `define*` verbs includes `defineHost`, which ADR-0039 removed
  on the same day — the amendment appended to `requirements.md` is the authority this design
  follows.
- **What Discovery did not reach, and this design depends on.** (a)
  `tools/scripts/validate-repository.mjs` line 521 sets
  `STRUCT_SCOPE = ["packages/os/contracts", "packages/os/metadata", "packages/os/testing"]`
  and both structure checks return early outside it, so **ADR-0010's `STRUCT_*` codes do not
  apply to this member** unless the array gains an entry; Open Question 6. (b)
  `tools/scripts/doc-standard.mjs` line 120 sets `ENFORCED_SCOPES = ["packages/os"]`, so
  ADR-0011's file contract block _is_ enforced here from the first commit. (c)
  `@stackra/typescript-config/library` sets `"types": ["node", "vitest/globals"]`, so the
  member's ordinary `typecheck` would compile a `process` reference without complaint —
  criterion 9.4 is therefore unreachable from the default preset and needs the three extra
  project files this design adds. (d) `pnpm verify` ends in `pnpm validate … && pnpm
imports:check`, so a new diagnostic in `validate-repository.mjs` satisfies criterion 10.4's
  non-zero result without any change to the gate's composition.
- **Spec 003 has no operation for adding a boundary to a built plan.** `createRootResolver`
  validates and _freezes_ the Resolution Plan, and `IRootResolver` exposes `id`, `view`,
  `createScope` and `dispose` — nothing that registers. Requirement 7 (Lazy Module Load) is
  therefore unimplementable against 003 as designed. This is the one blocking finding of this
  document; Open Question 1 names the single additive operation that closes it and why the
  alternatives are worse.
- **Spec 003 has no diagnostics channel either.** ADR-0039 Decision 6 fixes
  `onDiagnostic?: (event: ContainerEvent) => void` and requires emission to be zero-cost when
  absent, but `ContainerEvent` appears nowhere in spec 003's design, and `RootResolverOptions`
  carries only `boundaries` and `id`. This design declares `ApplicationEvent` for the phases it
  owns and passes nothing to the container; Open Question 3.
- **The container's own contracts already carry the lifecycle vocabulary, verbatim.**
  `packages/os/contracts/src/lifecycle/` declares `OnModuleInit`, `OnApplicationBootstrap`,
  `BeforeApplicationShutdown`, `OnModuleDestroy` and `OnApplicationShutdown`, each a single
  `(): void | Promise<void>` method, and each doc comment already states the ordering criterion
  4.2 and 4.4 require — "after all `OnModuleInit` hooks complete, before traffic", "before
  graceful shutdown starts, while connections are still active". `IApplicationContext` is
  `IContainerResolver` plus `close(): Promise<void>`, which is exactly the surface criteria 4.5
  and 4.8 describe, so `IApplication` extends it rather than restating it.
- **`IModuleRef` is the container's, not this member's.** ADR-0009 Decision 7 keeps `ModuleRef`
  in `@stackra/container`, and spec 003 realises it as `IRootResolver.view(boundary)` returning
  an `IContainerResolver`. Criterion 7.1's "Resolution Surface scoped to the registered module"
  and criterion 8.4's `select` therefore return _that_ value. This member declares no second
  module-scoped resolver, and does not implement contracts' `IModuleRef`, whose `create()` is
  dynamic-module construction that no criterion in this document reaches.
- **Prior art, and where it stops applying.** NestJS's `NestFactory.create(AppModule)` is the
  shape ADR-0039 Decision 1 names, and its `DependenciesScanner` walks `imports` from a root
  module exactly as `buildModuleGraph` does here. Two divergences are deliberate: Nest
  instantiates and validates in one pass, where ADR-0039 Decision 2 splits validation
  (constructs nothing) from `start()` (constructs everything), which is what gives Requirement 8
  a readable application that was never booted; and Nest's `LazyModuleLoader` re-runs the whole
  scanner over a sub-graph, where this design adds one boundary to an existing plan because
  spec 003's plan is the authority on visibility and a second plan would have a second answer.
- **`fast-check` is absent** from every catalog and every member — verified against
  `pnpm-workspace.yaml`. Spec 002's Open Question 4 owns that decision and this design inherits
  it: the property table below names generators on the assumption it lands, and every property
  degrades to a table-driven case over a fixed domain without it.

**The structural shape this design builds on.** Spec 003's Open Question 1 and spec 005's Open
Question 1 independently found spec 002's original `inject: readonly string[]` too narrow. That
question is now **decided by ADR-0009 Decision 4** (amended 2026-09-24; see this document's
`## Amendment`), and decided against the encoding this design had assumed: the Structural Half
is exactly six fields, and `inject` holds one entry per dependency,
`{ token: string | null; optional: boolean }`, where `token: null` marks a position whose
identity is unknowable at definition time. There is no seventh structural field.
`DefinitionImplementation` still gains `deferred?: readonly { position: number; read: () =>
InjectionRef }[]` — a thunk is runtime-only, so it is not part of the set the ADR closes.

Exactly one criterion here depends on the shape — **6.4**, the intra-module dependency cycle
"in which no dependency is a Deferred Reference", which has no expressible negative case unless
a position can be marked deferred. Under the decided shape it **is** expressible: a deferred
position is `{ token: null, optional: false }`, so 6.4 keeps its exemption clause and Property
15 keeps both of its arms. Nothing else in this design moves either way, because a **module
import** Deferred Reference (criteria 2.4, 6.1, 6.2) travels through `ModuleDefinition.imports`
as a `ForwardReference<ModuleDefinition>` and is a different channel from `inject` entirely.

Spec 005's proposed `properties` field is a separate question and is **still open**: the entry
shape carries an optional flag, not a property name, so it gives a field Injection Site no
channel. It remains additive in the same way — if it lands, the graph walk gains property
Injection Sites as additional edges and no property below changes its statement.

## Applicable Standards

Referenced, not restated. Each row names what the standard governs _in this change_ and the
check that fails when it is broken.

| Standard                                                              | Governs here                                                                                                                 | Enforced by                                                                                      |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `apps/academorix/docs/src/adr/0039-one-application-verb-and-its-options.md`      | one verb; construction validates and `start` acts; no transports; opt-in signals; two options; `ApplicationBuilder` internal | review · Properties 3, 20, 23                                                                    |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`                  | Decision 7 — what this member owns, what the container keeps, and the one-way direction                                      | Properties 22, 25 · the new `PLATFORM_DEPENDENCY_DIRECTION` diagnostic (OQ 5)                    |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                         | `packages/os/application` is a Wave 1 member; it is not a package's `src/application/`                                       | review · Property 27                                                                             |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`             | Decision 3 — the container is reached through a module; Decision 1's stated exception for `defineApplication`                | review · Property 11                                                                             |
| `apps/academorix/docs/src/adr/0033-one-encore-application-per-product.md`        | no port, no gateway, no `listen` anywhere on this member's surface                                                           | review · Property 23's Approved Surface List                                                     |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`           | platform archetype — subject folders under `src/`, never the four layers, never `presentation/`                              | `pnpm validate` `PRESENTATION_WITHOUT_LAYERS` · Property 26                                      |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`         | one export per file, `<kebab-symbol>.<kind>.ts`, explicit barrels, no wildcard re-export                                     | `pnpm validate` `STRUCT_*` — **only once `packages/os/application` joins `STRUCT_SCOPE`** (OQ 6) |
| `apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md` | the file contract block and TSDoc on every top-level export, including criterion 11.4's header sentence                      | `pnpm validate` → `doc-standard.mjs`, `ENFORCED_SCOPES = ["packages/os"]`                        |
| `apps/academorix/docs/src/adr/0032-import-specifier-style.md`                    | relative specifiers carry no extension and no trailing `/index`                                                              | `pnpm imports:check`                                                                             |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                       | every test in `__tests__/` inside the folder it tests                                                                        | no repository check exists — Property 29's in-member test (OQ 6)                                 |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                    | one root entry point; a curated barrel; `ApplicationBuilder` and `ApplicationFactory` stay off it                            | Property 23                                                                                      |
| `apps/academorix/docs/src/adr/0021-tier-dependency-direction.md`                 | `tier:lib` may depend on `tier:lib` and `tier:config`, never a service or an app                                             | `turbo.jsonc` `boundaries`                                                                       |
| `apps/academorix/docs/src/adr/0008-per-member-changelog-and-licence.md`          | the member carries its own `CHANGELOG.md` and `LICENSE`                                                                      | `pnpm validate` `MISSING_CHANGELOG` / `MISSING_LICENSE`                                          |
| `.agents/rules/versions.md`                                           | every dependency version is a catalog reference                                                                              | `pnpm validate` `LITERAL_VERSION` / `CATALOG_ENTRY_MISSING` · Property 24                        |
| `.agents/rules/task-vocabulary.md`                                    | the seven script names, including the three-target `typecheck` this design extends                                           | `pnpm validate` `TASK_VOCABULARY` — **extras rejected, absences unchecked**                      |
| `.agents/rules/workspace-layout.md`                                   | `packages/os/<name>` ⇒ `@stackra/*`, `tier:lib`, no product or brand literal                                                 | `pnpm validate` `MISSING_TURBO_TAG` · `PLATFORM_IMPORTS_PRODUCT`                                 |

**Unenforced standards are a finding, not a footnote.** Five rows above name a gap rather than
a check, and every one of them is mechanically checkable:

1. **The Boundary Check of Requirement 10 does not exist in any form.** `turbo.jsonc` restricts
   `tier:lib` only against services and apps; `validate-repository.mjs` contains no
   dependency-direction rule between two `packages/os/*` members. Open Question 5 names the two
   diagnostics and their predicates.
2. **`STRUCT_SCOPE` skips this member**, so ADR-0010 is review-only for every file below. One-line
   fix, Open Question 6.
3. **ADR-0034 has no enforcement anywhere in `tools/`** — nothing greps for `__tests__`.
   Property 29's in-member test stands in.
4. **Criterion 11.2 and 11.3 currently produce the same message.** `.oxlintrc.jsonc`'s
   `packages/*/*/src/core/**` override puts `"**/application/**"` in the same pattern group as
   `"**/infrastructure/**"` with one message about layers, so a `@stackra/application` subpath
   import from a core layer is rejected with text that names the wrong thing. Splitting the group
   is the fix and it is this spec's work, not a question.
5. **`TASK_VOCABULARY` rejects a script outside the seven but never checks all seven are present**,
   so the member's task set is enforced in one direction only.

## Glossary

Inherits every term from `requirements.md` and contradicts none, and inherits spec 003's design
vocabulary verbatim: a **Resolution Boundary** is `{ name, providers, imports, exports, global }`,
a **Registration Key** is `"<boundary>#<Token Identity>"`, **Visible Source** is the function
`(requesting boundary, Token Identity) → Boundary Record | none`, a **Resolution Plan** is the
frozen validated output of `createRootResolver`, and a **Token Identity** is `String(ref)` derived
only by `resolveTokenIdentity`. Spec 002's **Provider Definition** is `{ structure, implementation }`,
whose Structural Half is exactly six fields and whose `inject` holds one **Injection Entry** per
position — `{ token: string | null; optional: boolean }`, ADR-0009 Decision 4's element shape,
where `token: null` marks a deferred position.

Two inherited terms need their re-expression stated once, because ADR-0039 moved them:

| Inherited term         | How it reads under ADR-0039                                                                                                                                                                                          |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Application Definition | Removed. A root Module Definition composes through its own `imports`, so it _is_ the application; every criterion naming an Application Definition reads as naming the root Module Definition and its reachable set. |
| Host                   | The value `defineApplication` returns — the **Application Instance** below. It is reachable in a state the requirements could not name: constructed and validated, but not started.                                  |

Terms this design adds:

| Term                     | Definition                                                                                                                                                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Application Instance     | The value `defineApplication` returns, typed `IApplication`. Extends the Contracts Package's `IApplicationContext`, owns the Lifecycle Sequence, and holds the Root Resolver it delegates every resolution to.                       |
| Application State        | One of `Validated · Starting · Started · Closing · Closed`. Transitions are one-way; `Closed` is terminal.                                                                                                                           |
| Module Node              | One Module Definition inside a built Module Graph, with its imports dereferenced to other Module Nodes and its position in the Initialisation Order fixed.                                                                           |
| Initialisation Order     | The deterministic topological order of Module Nodes by import edge, tie-broken by declared order. The order `start()` walks forwards and `close()` walks backwards.                                                                  |
| Construction Phase       | `defineApplication`'s work: dereference imports, build the Module Graph, reject module-level defects, project to Resolution Boundaries, call `createRootResolver`. Constructs no instance and invokes no Lifecycle Hook.             |
| Startup Sequence         | `start()`'s work: instantiate each module's eagerly-instantiated registrations in Initialisation Order, then every `onModuleInit`, then every `onApplicationBootstrap`.                                                              |
| Eager Registration       | A registration whose Provider Definition declares `Scope.DEFAULT`. Only these are instantiated by the Startup Sequence, and only these carry Lifecycle Hooks — a Transient or Request registration has no instance to hook at start. |
| Shutdown Sequence        | `close()`'s work: every `beforeApplicationShutdown`, then every `onModuleDestroy`, then every `onApplicationShutdown`, then the Root Resolver's `dispose()`.                                                                         |
| Hook Register            | The Application Instance's record of which instances implement which Lifecycle Hook, built during the Startup Sequence in construction order and read in reverse by the Shutdown Sequence.                                           |
| Module View              | The pair of a Module Node's declaration and the `IContainerResolver` the Root Resolver's `view(name)` returns for it. What `select()` and a completed Lazy Module Load hand back.                                                    |
| Signal Confinement Point | `src/signals/install-shutdown-hooks.ts` — the one file in the member permitted to name a runtime global. Every other file type-checks identically under all three target configurations.                                             |
| Parity Register          | The declared list binding each of the four behaviours in Requirement 12 to the test file that demonstrates it. Read by the gate so an absent test is a named failure rather than a silently smaller suite.                           |
| Approved Surface List    | As `requirements.md` defines it; enumerated concretely in the Application Entry Point component below.                                                                                                                               |

## Architecture

Everything lands in one new member, `packages/os/application`, published as
`@stackra/application`, tagged `tier:lib`, enrolled by the existing `packages/os/*` glob in
`pnpm-workspace.yaml`. That placement is ADR-0007's (`application` is a Wave 1 member owning
"composition and runtime") and ADR-0009 Decision 7's, and the only alternative — keeping
composition inside `packages/os/container` — is the finding this spec exists to correct.

**No directory in this member is named `application`.** The hazard is live rather than
hypothetical: `.oxlintrc.jsonc` restricts the pattern group `"**/application/**"` from every
package's `src/core/**`, so a folder at `packages/os/application/src/application/` would both
read as a layer directory and collide with a rule about one. The subject folders are named for
what they hold, and the member's own header documentation says which "application" it is
(criterion 11.4).

Nine subject folders, one-way between them. `module/` holds `defineModule` and the inert
record. `graph/` holds the `ApplicationBuilder` — internal per ADR-0039 Decision 8 — which
dereferences imports, rejects module-level defects and produces the Module Graph and the
Initialisation Order. `boundary/` is the projection onto spec 003's `ResolutionBoundary`, and
is the only folder that names a container type other than `ProviderDefinition`. `factory/`
holds `ApplicationFactory` and the exported `defineApplication`. `context/` holds
`ApplicationContext`, the class implementing `IApplication`. `lifecycle/` holds the Hook
Register and the two ordered walks. `lazy/` holds the Lazy Module Load. `discovery/` holds
enumeration. `signals/` holds the one file that may name a runtime global. `errors/` imports
nothing local.

```mermaid
graph TD
    subgraph consumer["A consuming member"]
        AUTH["author: defineModule(...) · defineApplication(root, options)"]
    end
    subgraph app["@stackra/application — packages/os/application"]
        MOD["module/<br/>defineModule · ModuleDefinition"]
        GRAPH["graph/<br/>ApplicationBuilder (internal)<br/>buildModuleGraph · detectModuleImportCycles<br/>initialisationOrder"]
        BND["boundary/<br/>toResolutionBoundaries"]
        FACT["factory/<br/>ApplicationFactory · defineApplication"]
        CTX["context/<br/>ApplicationContext · IApplication"]
        LIFE["lifecycle/<br/>HookRegister · runStartup · runShutdown"]
        LAZY["lazy/<br/>loadModule"]
        DISC["discovery/<br/>modules() · providers(predicate)"]
        SIG["signals/<br/>installShutdownHooks<br/>THE ONE FILE NAMING A RUNTIME GLOBAL"]
        ERR["errors/<br/>ApplicationError tree"]
    end
    subgraph cn["@stackra/container — spec 002 + spec 003"]
        RR["createRootResolver · IRootResolver<br/>visibleSource · Resolution Plan"]
        PD["ProviderDefinition · forwardRef · optional"]
    end
    CT["@stackra/contracts<br/>IApplicationContext · IContainerResolver<br/>five Lifecycle Hooks · ForwardReference · Scope"]
    AUTH --> MOD
    AUTH --> FACT
    FACT --> GRAPH
    FACT --> BND
    FACT --> CTX
    GRAPH --> MOD
    GRAPH --> ERR
    BND --> RR
    CTX --> LIFE
    CTX --> LAZY
    CTX --> DISC
    CTX --> SIG
    CTX --> RR
    LAZY --> RR
    MOD --> PD
    MOD --> ERR
    CTX --> CT
    RR --> CT
```

The mechanism worth showing is the split ADR-0039 Decision 2 makes: everything that can be
rejected is rejected before anything is constructed, and the container is the component that
does most of the rejecting.

```mermaid
sequenceDiagram
    participant A as Author
    participant F as ApplicationFactory
    participant B as ApplicationBuilder
    participant R as createRootResolver
    participant C as ApplicationContext
    participant H as Hook Register
    A->>F: defineApplication(rootModule, options)
    F->>B: buildModuleGraph(rootModule)
    B->>B: dereference imports — direct, ForwardReference, Promise
    B->>B: reject empty composition · duplicate module name
    B->>B: detectModuleImportCycles — chain of module names
    B-->>F: Module Graph + Initialisation Order
    F->>F: toResolutionBoundaries(graph)
    F->>R: createRootResolver({ boundaries })
    Note over R: visibility, missing dependency, unsatisfiable export,<br/>intra-module cycle — all rejected here, nothing constructed
    R-->>F: IRootResolver
    F-->>A: ApplicationContext, state Validated
    A->>C: start()
    loop each Module Node in Initialisation Order
        C->>R: view(module).resolve(token) for each Eager Registration
        C->>H: record instances implementing a Lifecycle Hook
    end
    C->>H: onModuleInit, in Initialisation Order
    C->>H: onApplicationBootstrap, once
    C-->>A: state Started
    A->>C: close()
    C->>H: beforeApplicationShutdown, reverse order
    C->>H: onModuleDestroy, reverse order
    C->>H: onApplicationShutdown, reverse order
    C->>R: dispose() — reverse construction-completion order
    C-->>A: state Closed
```

The Application State machine is five states and every transition is one-way.

```mermaid
stateDiagram-v2
    [*] --> Validated: defineApplication returns
    Validated --> Starting: start()
    Starting --> Started: every hook completed
    Starting --> Closing: a startup hook raised — dispose what was initialised
    Started --> Closing: close() or an enabled signal
    Closing --> Closed: Shutdown Sequence settled
    Closed --> Closed: close() again returns the first promise
    Closed --> [*]
    note right of Validated
        modules() and providers() answer here.
        get / resolve / find refuse with
        ApplicationNotStartedError.
    end note
    note right of Closing
        A resolution arriving here is refused
        with ApplicationClosedError, as in Closed.
    end note
```

### Dependency direction

- `@stackra/application` → `@stackra/container` → `@stackra/contracts`, never reversed
  (ADR-0009 Decision 7). This member's manifest names exactly those two runtime dependencies,
  both as catalog references (criteria 1.2, 13.2, 13.4).
- The direction is **not enforced today by anything**. `turbo.jsonc`'s `tier:lib` rule permits
  lib-to-lib in both directions, and `validate-repository.mjs` has no rule between two
  `packages/os/*` members. Requirement 10 is therefore a request for a check that must be
  written; Open Question 5 gives both diagnostics and their predicates.
- Inside the member: `factory/` → `graph/` → `module/` → `errors/`; `factory/` → `boundary/` →
  the container; `context/` → `lifecycle/` · `lazy/` · `discovery/` · `signals/` · the
  container. `errors/` imports nothing local. No cycle, and the direction is checkable by
  reading ten barrels.
- **`signals/install-shutdown-hooks.ts` is the only file permitted to name `process`,
  `globalThis` or a document event**, and it reaches them through a feature test rather than a
  type. That confinement is what makes criterion 9.3's three-target type-check pass and what
  gives criterion 9.4 a predicate with one legitimate exception rather than none.
- Nothing here imports a product package, an app or a service, and no file holds a product or
  brand literal (`.agents/rules/workspace-layout.md`, `PLATFORM_IMPORTS_PRODUCT`).

## Components

### Module Definition Layer

**Responsibility:** turn authored module metadata into one inert, frozen record, and reject the
two defects decidable without a graph.

**Location:** `packages/os/application/src/module/`.

**Folder structure:** the member in full. Every path was checked against spec 003's reading of
`acceptedFilenamesFor()` — `<kebab-symbol>.ts` for a plain function, `<kebab-symbol>.<kind>.ts`
for the six kinds, a trailing kind word dropped from the stem, a leading `i-` dropped.

```
packages/os/application/
├── src/
│   ├── module/
│   │   ├── module-definition.interface.ts       ModuleDefinition — the inert record
│   │   ├── module-options.interface.ts          ModuleOptions — what an author writes
│   │   ├── module-import.type.ts                ModuleImport — direct | ForwardReference | Promise
│   │   ├── define-module.ts                     defineModule
│   │   ├── assert-module-name.ts                criterion 2.5
│   │   ├── assert-local-exports.ts              criterion 2.6, the locally decidable half
│   │   ├── freeze-module.ts                     internal: deep-freeze of the returned record
│   │   ├── __tests__/
│   │   │   ├── define-module.test.ts
│   │   │   ├── module-inertness.test.ts         Property 1 — nothing is invoked or evaluated
│   │   │   └── module-definition.test-d.ts      type-level: exports narrow to declared tokens
│   │   └── index.ts
│   ├── graph/
│   │   ├── module-graph.interface.ts            ModuleGraph — frozen, validated
│   │   ├── module-node.interface.ts             ModuleNode
│   │   ├── application-builder.class.ts         ApplicationBuilder — NOT exported (ADR-0039 D8)
│   │   ├── build-module-graph.ts                dereference · reject · order
│   │   ├── dereference-import.ts                direct | ForwardReference | Promise → ModuleDefinition
│   │   ├── detect-module-import-cycles.ts       criterion 6.3 — chain of module names
│   │   ├── initialisation-order.ts              deterministic topological order
│   │   ├── module-chain.interface.ts            ModuleChain — the reported cycle
│   │   ├── __tests__/
│   │   │   ├── build-module-graph.test.ts
│   │   │   ├── detect-module-import-cycles.test.ts
│   │   │   ├── initialisation-order.test.ts     determinism across two builds
│   │   │   └── deferred-import.test.ts          criteria 6.1, 6.2
│   │   └── index.ts
│   ├── boundary/
│   │   ├── to-resolution-boundaries.ts          ModuleGraph → readonly ResolutionBoundary[]
│   │   ├── __tests__/
│   │   │   └── to-resolution-boundaries.test.ts name identity, export identity, global flag
│   │   └── index.ts
│   ├── factory/
│   │   ├── application-factory.class.ts         ApplicationFactory — NOT exported
│   │   ├── define-application.ts                defineApplication — exported
│   │   ├── application-options.interface.ts     ApplicationOptions — exactly two entries
│   │   ├── application-event.type.ts            ApplicationEvent — the onDiagnostic payload
│   │   ├── emit-diagnostic.ts                   zero-allocation when onDiagnostic is absent
│   │   ├── __tests__/
│   │   │   ├── define-application.test.ts
│   │   │   ├── construction-purity.test.ts      Property 3 — nothing constructed, nothing hooked
│   │   │   └── diagnostics.test.ts              Property 3's zero-cost clause
│   │   └── index.ts
│   ├── context/
│   │   ├── application.interface.ts             IApplication
│   │   ├── application-state.type.ts            ApplicationState
│   │   ├── application-context.class.ts         ApplicationContext — implements IApplication
│   │   ├── module-view.interface.ts             ModuleView
│   │   ├── __tests__/
│   │   │   ├── start.test.ts
│   │   │   ├── close.test.ts
│   │   │   ├── state.test.ts                    Properties 8, 10 — refusals per state
│   │   │   └── resolution.test.ts               criterion 4.5 delegation
│   │   └── index.ts
│   ├── lifecycle/
│   │   ├── lifecycle-phase.enum.ts              LifecyclePhase
│   │   ├── hook-register.class.ts               HookRegister
│   │   ├── collect-hooks.ts                     which instance implements which hook
│   │   ├── run-startup.ts                       criteria 4.2, 4.3, 4.6
│   │   ├── run-shutdown.ts                      criteria 4.4, 4.7
│   │   ├── hook-failure.interface.ts            HookFailure — one entry of a ShutdownFailedError
│   │   ├── __tests__/
│   │   │   ├── run-startup.test.ts
│   │   │   ├── run-shutdown.test.ts
│   │   │   └── ordering.test.ts                 the Requirement 12.2 parity case
│   │   └── index.ts
│   ├── lazy/
│   │   ├── load-module.ts                       criteria 7.1, 7.2, 7.4, 7.5
│   │   ├── __tests__/
│   │   │   ├── load-module.test.ts              the Requirement 12.4 parity case
│   │   │   └── load-rollback.test.ts            Property 18
│   │   └── index.ts
│   ├── discovery/
│   │   ├── discovered-provider.interface.ts     DiscoveredProvider
│   │   ├── discover-modules.ts                  criterion 8.1
│   │   ├── discover-providers.ts                criterion 8.2
│   │   ├── select-module.ts                     criterion 8.4
│   │   ├── __tests__/
│   │   │   └── discovery.test.ts                including the pre-start case
│   │   └── index.ts
│   ├── signals/
│   │   ├── install-shutdown-hooks.ts            ← THE ONLY FILE NAMING A RUNTIME GLOBAL
│   │   ├── shutdown-signal.type.ts              ShutdownSignal
│   │   ├── __tests__/
│   │   │   └── install-shutdown-hooks.test.ts   criteria 9.1, 9.2 with a stubbed emitter
│   │   └── index.ts
│   ├── errors/
│   │   ├── application.error.ts                 abstract ApplicationError
│   │   ├── missing-module-name.error.ts         2.5
│   │   ├── unsatisfiable-module-export.error.ts 2.6
│   │   ├── empty-composition.error.ts           3.5
│   │   ├── duplicate-module-name.error.ts       3.4
│   │   ├── circular-module-import.error.ts      6.3
│   │   ├── startup-failed.error.ts              4.6
│   │   ├── shutdown-failed.error.ts             4.7
│   │   ├── application-not-started.error.ts     the Validated-state refusal
│   │   ├── application-closed.error.ts          4.8
│   │   ├── unknown-module.error.ts              8.4
│   │   ├── lazy-module-load.error.ts            7.4
│   │   ├── shutdown-hooks-unavailable.error.ts  enableShutdownHooks in a runtime with no emitter
│   │   ├── __tests__/
│   │   │   └── application.error.test.ts        code uniqueness and prefix
│   │   └── index.ts
│   ├── __tests__/
│   │   ├── entry-point.test.ts                  Property 23 — the Approved Surface List
│   │   ├── member-conformance.test.ts           Properties 24, 26 — manifest, tags, src shape
│   │   ├── portability.test.ts                  Property 21 — no runtime global outside signals/
│   │   ├── parity-register.ts                   the Parity Register — four behaviours, four files
│   │   ├── parity.test.ts                       Property 29 — criterion 12.5
│   │   └── test-placement.test.ts               ADR-0034 — walks src/
│   └── index.ts                                 ← the Public Entry Point
├── package.json                                 deps: @stackra/container, @stackra/contracts — both "catalog:"
├── tsconfig.json                                extends @stackra/typescript-config/library
├── tsconfig.node.json                           ← criterion 9.3, server target
├── tsconfig.browser.json                        ← criterion 9.3, browser target
├── tsconfig.worker.json                         ← criterion 9.3, worker target
├── turbo.jsonc                                  { "tags": ["tier:lib"] }
├── vitest.config.ts
├── manifest.json
└── AGENTS.md · README.md · CHANGELOG.md · LICENSE
```

**Interface:**

```typescript
/**
 * An entry in a module's import list.
 *
 * A `ForwardReference` defers reading the referenced module so two modules may name one
 * another; a `Promise` defers an asynchronously produced module. Neither is evaluated by
 * `defineModule` — both are recorded and read by `defineApplication` (criterion 2.4).
 */
export type ModuleImport =
  ModuleDefinition | ForwardReference<ModuleDefinition> | Promise<ModuleDefinition>;

/** What an author writes. Every field but `name` is optional and defaults to empty or false. */
export interface ModuleOptions {
  /** Unique within one application, and the Resolution Boundary name every error will use. */
  readonly name: string;
  readonly imports?: readonly ModuleImport[];
  readonly providers?: readonly ProviderDefinition[];
  /** The Tokens an importing module may resolve. Absent means nothing is exported. */
  readonly exports?: readonly InjectionRef[];
  /** When true, the Export Set is resolvable without an import (criteria 2.3, 5.2). */
  readonly global?: boolean;
}

/**
 * One module, described. Inert: a reader may inspect every field without running anything,
 * and nothing in it has been evaluated, constructed or invoked.
 *
 * **Invariant:** frozen on return — the record, every array on it, and nothing below them,
 * because `providers` holds Provider Definitions spec 002 already froze.
 *
 * `exports` is kept as authored so it can be handed to `createRootResolver` unchanged;
 * `exportIdentities` is the same set reduced by `resolveTokenIdentity`, which is the half a
 * compiler or a report reads and the half criterion 2.6 is decided over. The two are derived
 * from one another at definition time and cannot diverge.
 */
export interface ModuleDefinition {
  readonly name: string;
  readonly imports: readonly ModuleImport[];
  readonly providers: readonly ProviderDefinition[];
  readonly exports: readonly InjectionRef[];
  readonly exportIdentities: readonly string[];
  readonly global: boolean;
}

/**
 * Declare one module as plain data.
 *
 * Calls no Provider Definition's implementation, constructs no class, and does not read a
 * `ForwardReference` or await a `Promise` in `imports` — a deferred import is recorded
 * unevaluated and dereferenced by `defineApplication`.
 *
 * @param options - the module's name, imports, Provider Definitions, Export Set and global flag
 * @returns a frozen Module Definition
 * @throws {MissingModuleNameError} When `name` is absent or empty; names the field.
 * @throws {UnsatisfiableModuleExportError} When an Export Set entry names a Token that no
 * Provider Definition in `options.providers` registers and no *already-evaluated* import
 * exports; names the Token Identity. Where an import is deferred, this rejection moves to
 * `defineApplication`, which is the first point at which the question is decidable.
 */
export function defineModule(options: ModuleOptions): ModuleDefinition;
```

**Behaviour:**

```
function defineModule(options):
    if options.name is absent or empty:            throw MissingModuleNameError("name")
    imports  = options.imports  ?? []               # recorded as written — 2.4
    providers = options.providers ?? []
    identities = { resolveTokenIdentity(p.structure.token) for p in providers }
    for each ref in options.exports ?? []:
        identity = resolveTokenIdentity(ref)
        if identity not in identities
           and no directly-supplied import in imports has identity in its exportIdentities:
            if every entry of imports is a directly-supplied Module Definition:
                                                   throw UnsatisfiableModuleExportError(identity)
            # else: undecidable here, deferred to defineApplication
    return freeze({ name, imports, providers, exports, exportIdentities, global: options.global ?? false })
```

The split in that last branch is the design's one concession to criterion 2.4. A Module
Definition that declares every import directly can have its Export Set checked at declaration;
one that defers an import cannot, because deciding it would mean evaluating the reference
criterion 2.4 forbids evaluating. Both paths raise the same error class with the same `code`,
so a caller branching on the code cannot tell which call site produced it — only the stack can,
which is the correct place for that distinction to live.

**Failure modes:** none beyond the two rejections. The function performs no I/O, reads no
global and observes no time.

### Application Builder

**Responsibility:** walk `imports` from the root module, produce the Module Graph and the
Initialisation Order, and reject every defect that is about _modules_ rather than about
dependencies.

**Location:** `packages/os/application/src/graph/`. `ApplicationBuilder` is named by ADR-0009
Decision 7 and made internal by ADR-0039 Decision 8 — it is the component that builds the graph,
not a fluent API, and nothing outside this member names it.

**Interface:**

```typescript
/** One module inside a built graph, with its imports resolved to other nodes. */
export interface ModuleNode {
  readonly name: string;
  readonly definition: ModuleDefinition;
  /** Direct imports only, in declared order. Visibility is never transitive (spec 003). */
  readonly imports: readonly ModuleNode[];
  /** Index in the Initialisation Order; 0 is initialised first. */
  readonly order: number;
}

/** The frozen, validated module graph an application is built from. */
export interface ModuleGraph {
  readonly root: ModuleNode;
  /** Every reachable node, keyed by module name. */
  readonly nodes: ReadonlyMap<string, ModuleNode>;
  /** Module names, in the order `start()` walks forwards and `close()` walks backwards. */
  readonly initialisationOrder: readonly string[];
}

/** The ordered module names forming an import cycle; first and last elements are equal. */
export interface ModuleChain {
  readonly names: readonly string[];
}

/**
 * Build and validate the Module Graph reachable from a root Module Definition.
 *
 * @param root - the root Module Definition; it is the application (ADR-0039 Decision 1)
 * @returns a frozen Module Graph
 * @throws {EmptyCompositionError} When `root` is absent, or is not a value `defineModule`
 * produced, so that no Module Definition is composed (criterion 3.5).
 * @throws {DuplicateModuleNameError} When two reachable Module Definitions carry the same
 * name; names both and the import path to each (criterion 3.4).
 * @throws {CircularModuleImportError} When the graph holds an import cycle no entry of which
 * is a Deferred Reference; carries the Module Chain (criterion 6.3).
 */
export async function buildModuleGraph(root: ModuleDefinition): Promise<ModuleGraph>;
```

**Behaviour:** the walk is breadth-first over declared import order, and the two-pass shape is
what satisfies criterion 6.1 — every directly declared import is dereferenced before any
`ForwardReference` read function is invoked.

```
function buildModuleGraph(root):
    if root is not a Module Definition:              throw EmptyCompositionError()
    seen = {}; queue = [root]; deferredEdges = []
    while queue is not empty:
        module = queue.shift()
        if seen has module.name and seen[module.name] is not module:
                                                     throw DuplicateModuleNameError(both)
        seen[module.name] = module
        for each entry in module.imports, in declared order:
            if entry is a ForwardReference:          deferredEdges.append((module, entry)); continue
            imported = entry is a Promise ? await entry : entry     # 2.4's Promise arm
            queue.push(imported)
    for each (module, entry) in deferredEdges:       # 6.1 — after every direct import
        imported = entry.forwardRef()                # invoked exactly once per build
        if imported is not a Module Definition:      throw EmptyCompositionError()
        if seen lacks imported.name:                 seen[imported.name] = imported; walk it
    nodes = link(seen)                               # each node's imports → nodes
    detectModuleImportCycles(nodes)                  # 6.3 — skips edges that were deferred
    order = initialisationOrder(nodes)
    return freeze({ root: nodes[root.name], nodes, initialisationOrder: order })
```

`detectModuleImportCycles` is a depth-first search over module names, taking each node's edges
in declared order and **skipping any edge declared as a `ForwardReference`** — a deferred import
is an edge the acyclicity question does not have, which is exactly what criterion 6.3's "in
which no import is a Deferred Reference" means and what makes criterion 6.2 constructible. The
reported chain starts at the re-entered name and ends at the same name.

`initialisationOrder` is Kahn's algorithm over the same edge set, with the ready set kept as a
queue in declared order, so the output is a function of the input alone — which is criterion
13.1 and the second clause of Property 6. A deferred edge is omitted from the ordering
constraint as well as from the cycle check, so a mutually importing pair is ordered by
declaration.

**Why module cycles are this member's job.** Spec 003's `detectCycles` walks
`(boundary, Token Identity)` nodes over `inject` edges; it never looks for a cycle in the
_boundary import_ graph, and it is right not to — `visibleSource` consults direct imports only,
so a boundary import cycle cannot produce infinite recursion there. A module import cycle is
nonetheless a defect this spec's criterion 6.3 requires reported, as a chain of module names.
Nothing below this member will ever find it.

**Failure modes:** a `Promise` import that rejects propagates unchanged, since the author's
rejection is more informative than any wrapping; the application is not constructed and
nothing was.

### Boundary Projection

**Responsibility:** express a Module Graph as the `ResolutionBoundary[]` spec 003 accepts, and
own nothing else.

**Location:** `packages/os/application/src/boundary/`. Its own folder, with one function in it,
because it is the entire surface area between the two members and a reviewer should be able to
read the coupling in one file.

**Interface:**

```typescript
/**
 * Project a Module Graph onto the Resolution Boundaries the Container Package validates.
 *
 * The mapping is total and name-preserving: `ModuleNode.name` becomes
 * `ResolutionBoundary.name`, which is what makes every container rejection name the module
 * a reader recognises (criteria 5.4, 5.5, 6.4).
 *
 * @param graph - the validated Module Graph
 * @returns one boundary per node, in Initialisation Order
 */
export function toResolutionBoundaries(graph: ModuleGraph): readonly ResolutionBoundary[];
```

| Module Node field      | Resolution Boundary field | Note                                                                                        |
| ---------------------- | ------------------------- | ------------------------------------------------------------------------------------------- |
| `name`                 | `name`                    | Identical string. The load-bearing identity of this design.                                 |
| `definition.providers` | `providers`               | Passed through unchanged; spec 002 already froze each one.                                  |
| `imports`              | `imports`                 | Already dereferenced to nodes, so no `ForwardReference` reaches the container.              |
| `definition.exports`   | `exports`                 | The authored `InjectionRef[]`, which is the type spec 003 declares.                         |
| `definition.global`    | `global`                  | Criterion 5.2's Global Module is spec 003's Globally Visible Boundary, with no translation. |

**Behaviour:** boundaries are emitted in Initialisation Order rather than in discovery order.
That matters for exactly one case spec 003 left open — its Open Question 10, where two
boundaries export the same Token Identity and the Root Boundary's tie-break is "the boundary
registered later wins". Emitting in Initialisation Order makes that tie-break _the module
latest in dependency order_, which is deterministic and stated, rather than incidental to a
traversal. Criterion 5.3 is unaffected either way, because it quantifies over a requesting
module, and a real module sees only what it imports.

**Failure modes:** none. The function is pure over a frozen graph.

### Application Factory and the Entry Point

**Responsibility:** be the one exported verb that turns a root module into an Application
Instance, and perform no side effect while doing it.

**Location:** `packages/os/application/src/factory/`, re-exported from `src/index.ts`.

**Interface:**

```typescript
/** A diagnostic the application emits when, and only when, `onDiagnostic` is supplied. */
export type ApplicationEvent =
  | {
      readonly kind: "graph.built";
      readonly moduleCount: number;
      readonly order: readonly string[];
    }
  | { readonly kind: "module.initialised"; readonly module: string }
  | { readonly kind: "application.started" }
  | { readonly kind: "module.destroyed"; readonly module: string }
  | { readonly kind: "application.closed" }
  | { readonly kind: "module.loaded"; readonly module: string }
  | { readonly kind: "hook.failed"; readonly module: string; readonly phase: LifecyclePhase };

/**
 * Everything an application is configured with. Exactly two entries, per ADR-0039 Decision 6;
 * adding a third requires a decided requirement, not a convenience.
 *
 * There is no transports block, no port and no `listen` — ADR-0033 makes
 * `services/<product>/encore.app` the only place a port or a gateway is configured.
 */
export interface ApplicationOptions {
  /**
   * Observe the application's phases. Emission is zero-allocation when this is absent: no
   * event object is constructed, because every emit site is guarded on the callback itself.
   */
  readonly onDiagnostic?: (event: ApplicationEvent) => void;
  /**
   * Process signals whose arrival runs the Shutdown Sequence. Absent or empty installs no
   * handler at all (criterion 9.1); `["SIGTERM", "SIGINT"]` is a caller's choice, never a
   * default this member applies.
   */
  readonly enableShutdownHooks?: readonly ShutdownSignal[];
}

/**
 * Construct an application from a root Module Definition.
 *
 * The root module composes through its own `imports`, so it *is* the application — there is no
 * separate application definition value (ADR-0039 Decision 1).
 *
 * **Constructs nothing.** No Provider Definition implementation is invoked, no class is
 * constructed, no Lifecycle Hook runs, no configuration is read and no connection is opened,
 * so a rejection here leaves nothing to clean up (ADR-0039 Decision 2). `start()` is what acts.
 *
 * Asynchronous because a module's import list may hold a `Promise<ModuleDefinition>`, which the
 * Contracts Package's `ModuleMetadata` already permits and criterion 2.4 requires recorded
 * rather than evaluated at declaration.
 *
 * @param rootModule - the root Module Definition, produced by `defineModule`
 * @param options - the two configuration entries
 * @returns an Application Instance in the `Validated` state
 * @throws {EmptyCompositionError} When no Module Definition is composed (criterion 3.5).
 * @throws {DuplicateModuleNameError} When two reachable modules share a name (criterion 3.4).
 * @throws {CircularModuleImportError} When an import cycle has no Deferred Reference (6.3).
 * @throws {UnsatisfiableModuleExportError} When a deferred import leaves an Export Set entry
 * unsatisfiable (criterion 2.6's deferred half).
 * @throws {TokenNotVisibleError} Raised by the Container Package when a dependency requests a
 * Token a reachable module registers but does not export; names the requesting module, the
 * Token Identity and the owning module (criterion 5.4).
 * @throws {UnresolvedDependencyError} Raised by the Container Package when no reachable module
 * registers a requested Token; names the requesting module and the Token Identity (5.5).
 * @throws {CircularDependencyError} Raised by the Container Package for an intra-module
 * dependency cycle no position of which is deferred; carries the chain (criterion 6.4).
 */
export function defineApplication(
  rootModule: ModuleDefinition,
  options?: ApplicationOptions,
): Promise<IApplication>;
```

Worked example — the whole surface, which is the only part whose intended use is not obvious
from a signature:

```typescript
import { defineClass, defineFactory, defineToken, forwardRef } from "@stackra/container";
import { defineApplication, defineModule } from "@stackra/application";

const CLOCK = defineToken<Clock>("Clock");
const REPO = defineToken<OrderRepository>("OrderRepository");

const platform = defineModule({
  name: "platform",
  global: true,
  providers: [defineFactory(CLOCK, { useFactory: () => systemClock })],
  exports: [CLOCK],
});

const persistence = defineModule({
  name: "persistence",
  providers: [
    defineFactory(REPO, { inject: [CLOCK], useFactory: makeRepo, dispose: (r) => r.end() }),
  ],
  exports: [REPO],
});

const orders = defineModule({
  name: "orders",
  imports: [persistence, forwardRef(() => billing)],
  providers: [defineClass(OrderService, { inject: [REPO] })],
  exports: [OrderService],
});

const app = await defineApplication(orders, {
  onDiagnostic: (event) => log.debug(event.kind, event),
  enableShutdownHooks: ["SIGTERM"],
});

// Validated: the composition is readable, and nothing has been constructed.
report(app.modules().map((m) => m.name));

await app.start(); // instantiate, onModuleInit in order, then onApplicationBootstrap
const service = app.resolve(OrderService);
await app.close(); // the four phases, then the resolver's disposers
```

**Behaviour:**

```
function defineApplication(rootModule, options):
    graph      = await buildModuleGraph(rootModule)          # 3.4, 3.5, 6.1, 6.3
    assertDeferredExportsSatisfiable(graph)                  # 2.6's deferred half
    boundaries = toResolutionBoundaries(graph)
    resolver   = createRootResolver({ boundaries, id: graph.root.name })
                                                             # 5.4, 5.5, 6.4 — nothing constructed
    emit(options, { kind: "graph.built", moduleCount: graph.nodes.size, order: graph.initialisationOrder })
    return new ApplicationContext(graph, resolver, options)   # state Validated
```

Every rejection above happens before `new ApplicationContext`, so a failed construction produces
no Application Instance at all — there is no half-built object for a caller to hold, and nothing
for a `close()` to undo. That is the clean failure mode ADR-0039 Decision 2 keeps separate from
`start()`'s dirty one, and Property 3 is its falsifiable statement.

**Failure modes:** a container rejection propagates **unwrapped**. The consequence is explicit:
a consumer who never named `@stackra/container` will read a `STACKRA_CONTAINER_*` code out of a
`defineApplication` failure. Wrapping would give the same defect two codes and force a caller to
unwrap `cause` to reach the fields that name the module and the Token, which is a worse surface
than one honest code.

### Application Instance and the Lifecycle Sequence

**Responsibility:** own the Application State, run the two ordered walks, and delegate every
resolution to the Root Resolver without adding a second way in.

**Location:** `packages/os/application/src/context/` for the class and its surface,
`packages/os/application/src/lifecycle/` for the two walks and the Hook Register. They are
separate folders because the walks are pure functions over a Hook Register and an order, so
criteria 4.2, 4.3, 4.4, 4.6 and 4.7 are testable without constructing an application at all.

**Interface:**

```typescript
/** The five states. Every transition is one-way; `Closed` is terminal. */
export type ApplicationState = "Validated" | "Starting" | "Started" | "Closing" | "Closed";

/** A module's declaration paired with the module-scoped resolution surface for it. */
export interface ModuleView {
  readonly name: string;
  readonly definition: ModuleDefinition;
  /** The Container Package's `IRootResolver.view(name)` — ADR-0009 keeps `ModuleRef` there. */
  readonly resolver: IContainerResolver;
}

/** One registration, as enumeration sees it. `instance` exists only once `start()` has run. */
export interface DiscoveredProvider {
  /** The name of the module whose `providers` list supplied this registration. */
  readonly module: string;
  readonly definition: ProviderDefinition;
  readonly identity: string;
  readonly instance?: unknown;
}

/** The five ordered phases, in the order `close()` performs the last three. */
export enum LifecyclePhase {
  ModuleInit = 0,
  ApplicationBootstrap = 1,
  BeforeApplicationShutdown = 2,
  ModuleDestroy = 3,
  ApplicationShutdown = 4,
}

/**
 * A constructed application.
 *
 * Extends the Contracts Package's `IApplicationContext`, so `get` / `resolve` / `find` /
 * `close` are the surface criteria 4.5 and 4.8 describe and no second contract is declared.
 */
export interface IApplication extends IApplicationContext {
  /** The root module's name. */
  readonly name: string;
  readonly state: ApplicationState;

  /**
   * Instantiate every Eager Registration in Initialisation Order, then run every
   * `onModuleInit`, then `onApplicationBootstrap`. Starts nothing that binds a socket
   * (ADR-0033); what `start()` starts is what the modules declared.
   *
   * @throws {StartupFailedError} When a startup Lifecycle Hook or an eager construction
   * raised. Every dependency already initialised has been disposed by the time this rejects,
   * and the application is left `Closed` (criterion 4.6).
   */
  start(): Promise<void>;

  /**
   * Run `beforeApplicationShutdown`, then `onModuleDestroy`, then `onApplicationShutdown`,
   * each in reverse Initialisation Order, then the Root Resolver's disposers in reverse
   * construction-completion order.
   *
   * Continues through a raising step and reports every failure once the sequence has
   * completed (criterion 4.7). A second call returns the promise the first produced.
   *
   * @throws {ShutdownFailedError} When one or more steps raised; carries one entry per failure.
   */
  close(): Promise<void>;

  /** Every reachable module plus every lazily loaded one (criterion 8.1). */
  modules(): readonly ModuleView[];

  /** Every registration matching the predicate, with its module (criterion 8.2). */
  providers(predicate: (candidate: DiscoveredProvider) => boolean): readonly DiscoveredProvider[];

  /**
   * The Module View for one module.
   *
   * @throws {UnknownModuleError} When no module of that name is in the Module Graph (8.4).
   */
  select(moduleName: string): ModuleView;

  /**
   * Register a Module Definition into this running application.
   *
   * @param loader - called now, and only now, to produce the Module Definition
   * @returns the Module View for the registered module
   * @throws {LazyModuleLoadError} When `loader` raised; carries the raised error as `cause`
   * and leaves the Module Graph as it stood (criterion 7.4).
   * @throws {UnresolvedDependencyError} Raised by the Container Package when the module's
   * dependency has no Visible Source; the registration is rolled back (criterion 7.5).
   */
  load(loader: () => ModuleDefinition | Promise<ModuleDefinition>): Promise<ModuleView>;

  /** A Child Scope of the Root Resolver, for one unit of request-scoped work. */
  createScope(seeds?: readonly SeededValue[]): IChildScope;
}
```

**Behaviour:** the Startup Sequence is two nested orders — modules in Initialisation Order, and
within a module the dependency order the Root Resolver already enforces when it constructs.

```
function start(context):
    if context.state is not "Validated":              throw ApplicationNotStartedError(context.state)
    context.state = "Starting"
    register = new HookRegister()
    try:
        for each name in graph.initialisationOrder:                      # 4.3
            view = resolver.view(name)
            for each registration of graph.nodes[name] with scope DEFAULT:
                instance = view.resolve(registration.identity)           # dependency order is the resolver's
                register.record(name, instance)                          # which hooks it implements
            emit({ kind: "module.initialised", module: name })
        for each (name, instance) in register.entries(ModuleInit):       # 4.2, 4.3
            await instance.onModuleInit()
        for each (name, instance) in register.entries(ApplicationBootstrap):
            await instance.onApplicationBootstrap()                      # 4.2 — after every onModuleInit
        installShutdownHooks(options.enableShutdownHooks, () => context.close())   # 9.1, 9.2
        context.state = "Started"
        emit({ kind: "application.started" })
    catch error:
        context.state = "Closing"
        await resolver.dispose()                                          # 4.6 — dispose, do not destroy
        context.state = "Closed"
        throw StartupFailedError(moduleOf(error), error)
```

Three details in that body carry weight.

- **Only `Scope.DEFAULT` registrations are instantiated eagerly.** A Request-Lifetime
  registration cannot be resolved from the root at all — spec 003 rejects it with
  `RequestScopeRequiredError` — and a Transient one would be constructed, hooked and then
  dropped, since the container caches no Transient instance and no disposer can reach it.
  Criterion 4.2 says "each initialised dependency", and these are the dependencies a start
  initialises. Open Question 4 records that no criterion decides this.
- **The failure path disposes; it does not run the shutdown hooks.** Criterion 4.6 says
  "dispose the dependencies already initialised", and criterion 4.4's four phases describe
  `close()`. Running `onModuleDestroy` on an object whose `onModuleInit` never completed would
  hand a half-initialised instance to a method written on the assumption that it did.
- **The signal handler is installed last.** Installing it before the Startup Sequence completes
  would let a signal arriving mid-start run a Shutdown Sequence over a Hook Register that is
  still being written.

The Shutdown Sequence is three reverse walks and one delegation, and the accumulation is what
criterion 4.7 requires:

```
function close(context):
    if context.state is "Closed":                     return context.closePromise
    if context.state is "Closing":                    return context.closePromise
    context.state = "Closing"
    failures = []
    for phase in [BeforeApplicationShutdown, ModuleDestroy, ApplicationShutdown]:   # 4.4
        for each (name, instance) in reverse(register.entries(phase)):
            try:   await instance[hookOf(phase)]()
            catch: failures.append({ module: name, phase, cause });  emit({ kind: "hook.failed", ... })
    try:   await resolver.dispose()                   # 4.4's fourth step, reverse construction order
    catch DisposalFailedError as e:
           failures.append(...e.failures)             # spec 003 already aggregated these
    removeShutdownHooks()
    context.state = "Closed"
    emit({ kind: "application.closed" })
    if failures is not empty:                          throw ShutdownFailedError(failures)
```

**Resolution delegation, and the state that refuses it.** `get`, `resolve` and `find` forward
to the Root Resolver unchanged when the state is `Started`; criterion 4.5 is satisfied by
delegation rather than by reimplementation, which is what keeps ADR-0037 Decision 3 true — there
is exactly one resolution surface and it is the container's. In `Closed` and `Closing` they
refuse with `ApplicationClosedError` naming the requested Token Identity (criterion 4.8). In
`Validated` they refuse with `ApplicationNotStartedError`, because resolving a provider before
`start()` would construct an instance whose `onModuleInit` has not run and then run it
afterwards on an object already in use. No criterion decides this; Open Question 2 records it,
and `modules()`, `providers()` and `select()` deliberately answer in `Validated`, since ADR-0039
Decision 2's whole point is a composition readable without booting.

**Failure modes:** a hook that never settles hangs the phase it is in; this design adds no
timeout, because a bounded wait would need a duration nothing in the requirements fixes and a
truncated shutdown is a worse failure than a visible hang. Open Question 7.

### Lazy Module Loader

**Responsibility:** register one Module Definition into a started application, exactly once per
module name, and leave nothing behind when it fails.

**Location:** `packages/os/application/src/lazy/`.

**Behaviour:**

```
function load(context, loader):
    if context.state is not "Started":                throw ApplicationNotStartedError(context.state)
    try:    definition = await loader()
    catch:  throw LazyModuleLoadError(cause)                                   # 7.4 — graph untouched
    if graph.nodes has definition.name:               return viewOf(definition.name)   # 7.2
    boundary = toResolutionBoundary(node(definition, graph))
    view     = resolver.addBoundary(boundary)          # rejects without mutating — 7.5, see OQ 1
    graph    = graph.with(node)                        # appended only after the resolver accepted
    for each registration of node with scope DEFAULT:
        instance = view.resolve(registration.identity)
        register.record(definition.name, instance)     # joins the Lifecycle Sequence — 7.3
    for each recorded instance: await instance.onModuleInit()
    emit({ kind: "module.loaded", module: definition.name })
    return { name, definition, resolver: view }
```

The ordering is the whole of Property 18: the resolver is asked to accept the boundary **before**
the graph records the node, so a rejection from `addBoundary` leaves both structures as they were
and the caller sees the container's own `UnresolvedDependencyError` naming the requesting module
and the Token. A loader that throws never reaches either structure.

A lazily registered module's imports are resolved against the existing plan, which is why this
operation belongs to the container rather than to a second plan built here: two plans would give
two answers to `visibleSource` and criterion 5.1 would hold in one of them.

**Failure modes:** `addBoundary` does not exist in spec 003's design. Open Question 1 is blocking
and names the operation; until it lands, Requirement 7 is unimplementable and nothing in this
member can work around it without duplicating the Resolution Plan.

### Composition Enumeration

**Responsibility:** answer what the application is composed of, from the same records resolution
uses, in every state after construction.

**Location:** `packages/os/application/src/discovery/`.

**Behaviour:** `modules()` returns one Module View per entry of `graph.nodes`, in Initialisation
Order, including every node a completed Lazy Module Load appended (criterion 8.1).
`providers(predicate)` iterates `graph.nodes` in the same order and each node's
`definition.providers` in declared order, building one `DiscoveredProvider` per registration with
its module name (criterion 8.2) and attaching `instance` only when the Hook Register holds one —
so the same call answers before `start()` with `instance` absent and after `start()` with it
present. Criterion 8.3 is structural: both functions read `graph.nodes`, which is the same object
`toResolutionBoundaries` projected and the resolver validated, so an enumeration cannot describe
a composition the application does not resolve from.

**On `IDiscoveryService`.** The Contracts Package declares
`discoverProviders<T>(predicate: (provider: T) => boolean): Promise<T[]>` — a predicate over an
_instance_, which is unanswerable before `start()` and therefore cannot serve criterion 8.2's
pre-start case. This member's `providers(predicate)` takes the `DiscoveredProvider` instead, and
the member does not implement `IDiscoveryService`. Open Question 8 records the divergence and who
owns closing it.

**Failure modes:** `select()` on an absent name throws `UnknownModuleError` naming the requested
name (criterion 8.4). Nothing else can fail; both readers are pure over frozen records.

### Shutdown Signal Installer

**Responsibility:** be the one file in the member that names a runtime global, and install a
handler only when the caller asked for one.

**Location:** `packages/os/application/src/signals/install-shutdown-hooks.ts`.

**Interface:**

```typescript
/** A process signal name. A string rather than a Node type, so the browser target compiles. */
export type ShutdownSignal = string;

/**
 * Install one handler per requested signal, each running `onSignal` once.
 *
 * Installs nothing when `signals` is absent or empty (criterion 9.1), and installs nothing
 * document-level in any case — a browser caller wires its own unload handling, because a
 * browser does not own the process (Requirement 9's user story, ADR-0039 Decision 4).
 *
 * @param signals - the signals the caller enabled
 * @param onSignal - the Shutdown Sequence, invoked at most once per installed handler
 * @returns a function removing every handler this call installed
 * @throws {ShutdownHooksUnavailableError} When signals were requested and the runtime exposes
 * no signal emitter; names the requested signals rather than silently doing nothing.
 */
export function installShutdownHooks(
  signals: readonly ShutdownSignal[] | undefined,
  onSignal: () => Promise<void>,
): () => void;
```

**Behaviour:** the emitter is reached by a feature test on `globalThis` and narrowed to a local
structural type declaring only `on` and `off`, so no ambient Node declaration is needed and the
file compiles under the browser and worker target configurations as well as the server one. The
handler is idempotent per installation: the second arrival of the same signal awaits the promise
the first produced, because `close()` is itself idempotent by state.

**Failure modes:** requesting signals in a runtime with no emitter is a rejection, not a silent
no-op — a caller who asked for automatic shutdown and received nothing would learn about it
during an incident.

### Application Errors

**Responsibility:** give every rejection this member raises a stable code and the fields its
criterion requires it to name.

**Location:** `packages/os/application/src/errors/`, a flat collection — ADR-0036 Decision 3: a
one-line error class gets a file, not a folder.

**Interface:**

```typescript
/**
 * Base for every rejection this member raises.
 *
 * A caller branches on `code`, never on `message`. The prefix differs from the Container
 * Package's deliberately: a `STACKRA_CONTAINER_*` code reaching a caller through
 * `defineApplication` is the honest signal that the container decided the rejection.
 */
export abstract class ApplicationError extends Error {
  abstract readonly code: `STACKRA_APPLICATION_${string}`;
}

/** An import cycle no Deferred Reference interrupts. */
export class CircularModuleImportError extends ApplicationError {
  readonly code = "STACKRA_APPLICATION_CIRCULAR_MODULE_IMPORT";
  /** Begins and ends with the re-entered module name (criterion 6.3). */
  readonly chain: ModuleChain;
}

/** One or more shutdown steps raised; every other step still ran. */
export class ShutdownFailedError extends ApplicationError {
  readonly code = "STACKRA_APPLICATION_SHUTDOWN_FAILED";
  /** One entry per raising step, in the order the steps were performed (criterion 4.7). */
  readonly failures: readonly HookFailure[];
}
```

The other ten follow the same shape. The full mapping is the Defect Catalogue in Error Handling.

### Repository Checks This Spec Adds

**Responsibility:** make Requirement 10 and criteria 11.2 and 11.3 mechanical rather than
remembered.

**Location:** `tools/scripts/validate-repository.mjs` and `.oxlintrc.jsonc` — both root files, both
outside this member, and both named here because the design is incomplete without them.

Three changes, each small and each with a named diagnostic:

| Change                                                                                                                                                                                                                                                                                                                     | Satisfies        |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| A declared edge table — today one row, `@stackra/application → @stackra/container` — and `PLATFORM_DEPENDENCY_DIRECTION`, reported when a member's `package.json` names a member the table forbids it from naming. Shaped exactly like the existing `checkPlatformImports`, which already walks `packages/os/*` manifests. | 10.1, 10.3, 10.5 |
| `PLATFORM_IMPORT_DIRECTION`, reported when a source file under a member imports a specifier the same table forbids; names the file and the specifier. Walks `src/**` as `checkSourceStructure` does.                                                                                                                       | 10.2, 10.4       |
| `.oxlintrc.jsonc`'s `packages/*/*/src/core/**` override splits its one pattern group into two: `"@stackra/application"` and `"@stackra/application/*"` with a message naming the published specifier, and the existing layer patterns with the existing message naming the layer directory.                                 | 11.2, 11.3       |

`pnpm verify` already ends in `… && pnpm validate && … && pnpm imports:check`, so both new
diagnostics reach criterion 10.4's non-zero result with no change to the gate's composition.

## Data Model

Nothing is persisted. The model is the in-memory structure an Application Instance holds for its
lifetime: a frozen Module Graph, a Hook Register written once during startup, and the Root
Resolver's own Resolution Plan, which this member never mutates except through the one operation
Open Question 1 names.

```mermaid
erDiagram
    MODULE_DEFINITION ||--o{ PROVIDER_DEFINITION : "registers"
    MODULE_DEFINITION ||--o{ MODULE_IMPORT : "declares"
    MODULE_GRAPH ||--|{ MODULE_NODE : "holds"
    MODULE_NODE ||--|| MODULE_DEFINITION : "carries"
    MODULE_NODE ||--o{ MODULE_NODE : "imports"
    APPLICATION_CONTEXT ||--|| MODULE_GRAPH : "reads"
    APPLICATION_CONTEXT ||--|| ROOT_RESOLVER : "delegates to"
    APPLICATION_CONTEXT ||--|| HOOK_REGISTER : "owns"
    HOOK_REGISTER ||--o{ HOOK_ENTRY : "records"
    ROOT_RESOLVER ||--|{ RESOLUTION_BOUNDARY : "validated"
    RESOLUTION_BOUNDARY ||--|| MODULE_NODE : "projected from"
    MODULE_DEFINITION {
        string name PK "unique within one application"
        boolean global "Export Set visible without an import"
    }
    MODULE_NODE {
        string name PK
        int order "index in the Initialisation Order"
    }
    MODULE_GRAPH {
        string rootName "the root module's name"
    }
    APPLICATION_CONTEXT {
        string name PK "the root module's name"
        string state "Validated Starting Started Closing Closed"
    }
    HOOK_ENTRY {
        int sequence "record index — construction order within startup"
        string module "the module whose registration produced the instance"
        int phase "LifecyclePhase"
    }
```

| Field                               | Type                             | Nullable | Meaning                                                                         | Mutable after write                                                                   |
| ----------------------------------- | -------------------------------- | -------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `ModuleDefinition.name`             | `string`                         | no       | The module's identity, and the Resolution Boundary name every error uses        | No — frozen at `defineModule`; it is half of every Registration Key                   |
| `ModuleDefinition.imports`          | `readonly ModuleImport[]`        | no       | Imports exactly as authored, deferred entries unevaluated                       | No — dereferencing produces a Module Node, it does not rewrite the record             |
| `ModuleDefinition.providers`        | `readonly ProviderDefinition[]`  | no       | The registrations this module contributes, in declared order                    | No — each was already frozen by spec 002                                              |
| `ModuleDefinition.exports`          | `readonly InjectionRef[]`        | no       | The Export Set as authored, in the type the Container Package accepts           | No                                                                                    |
| `ModuleDefinition.exportIdentities` | `readonly string[]`              | no       | The same set as identity strings — the serializable half a reader consumes      | No — derived at definition time from `exports` and cannot diverge from it             |
| `ModuleDefinition.global`           | `boolean`                        | no       | Whether the Export Set is visible without an import                             | No                                                                                    |
| `ModuleNode.imports`                | `readonly ModuleNode[]`          | no       | Direct imports only, dereferenced, in declared order                            | No — a Deferred Reference is read once, during the build                              |
| `ModuleNode.order`                  | `number`                         | no       | Position in the Initialisation Order                                            | No — recomputed only when a Lazy Module Load appends a node, which appends at the end |
| `ModuleGraph.nodes`                 | `ReadonlyMap<string,ModuleNode>` | no       | Every reachable module, plus every lazily loaded one                            | **Yes, additively** — a completed Lazy Module Load appends; nothing is ever removed   |
| `ApplicationContext.state`          | `ApplicationState`               | no       | Whether resolutions are answered and which refusal applies                      | **Yes** — the only one-way state machine here; it never returns to an earlier state   |
| `HookEntry.sequence`                | `number`                         | no       | Record index during startup; reversing it is the shutdown order                 | No                                                                                    |
| `HookEntry.module`                  | `string`                         | no       | The module a failing hook is reported against (criteria 4.6, 4.7)               | No                                                                                    |
| `DiscoveredProvider.instance`       | `unknown`                        | yes      | The constructed instance; absent in the `Validated` state, present once started | No — the reference; the object is the definition's                                    |

### Migrations

None. No schema exists and no value this member produces is written anywhere. The first
migration concern arrives if a Module Graph is ever serialized for spec 012's compiler, which
reads Module Definitions directly and therefore does not need one.

## Correctness Properties

Property 1: A Module Definition is a complete, inert record

For every `ModuleOptions` value accepted by `defineModule`, the returned record carries the
supplied `name`, the supplied `imports` array element-for-element in declared order with every
`ForwardReference` and `Promise` entry present and unevaluated, the supplied Provider
Definitions in declared order, the Export Set both as authored and as identity strings, and the
global marking; and over the whole call, the number of Provider Definition implementations
invoked, classes constructed, `ForwardReference.forwardRef` functions called and `Promise`
entries awaited is zero.

**Validates: Requirements 2.1, 2.2, 2.3, 2.4**

Property 2: A rejected declaration names the element that caused it

For every `ModuleOptions` value whose `name` is absent or empty, `defineModule` throws
`MissingModuleNameError` whose message contains the string `name` and returns no value; and for
every `ModuleOptions` value in which some Export Set entry's Token Identity is registered by no
Provider Definition in `providers` and exported by no import, the entry is rejected with
`UnsatisfiableModuleExportError` carrying that Token Identity — by `defineModule` when every
import is directly supplied, and by `defineApplication` when any import is deferred, with the
same class and the same `code` in both cases.

**Validates: Requirements 2.5, 2.6**

Property 3: Construction validates and constructs nothing

For every root Module Definition, and whether `defineApplication` returns or throws, the number
of Provider Definition implementations invoked, classes constructed and Lifecycle Hook methods
called during the call is zero; and for every call made with `onDiagnostic` absent, the number
of `ApplicationEvent` objects allocated is also zero.

**Validates: Requirements 3.2, 4.1**

Property 4: The composition is readable from the returned value, in every state after construction

For every application returned by `defineApplication`, and in each of the states `Validated`,
`Started` and `Closed`, `modules()` returns exactly one Module View per Module Definition in the
transitive closure of `imports` from the root module, plus exactly one per module a completed
Lazy Module Load registered, each carrying the module's own declared name and the same
`ModuleDefinition` object the author produced; and the set of Module Nodes it reads is the same
set `toResolutionBoundaries` projected and the Root Resolver validated.

**Validates: Requirements 3.1, 8.1, 8.3**

Property 5: Duplicate module names and an empty composition are rejected before anything exists

For every root Module Definition whose reachable module set contains two distinct Module
Definitions carrying the same `name`, `defineApplication` rejects with
`DuplicateModuleNameError` naming that name and the import path to each occurrence; and for
every argument that is not a value `defineModule` produced — including `undefined` — it rejects
with `EmptyCompositionError`. In both cases no Application Instance is returned and Property 3's
zero counts hold.

**Validates: Requirements 3.4, 3.5**

Property 6: Startup runs imports first, module hooks before bootstrap, and identically on every run

For every application whose `start()` resolves: for every ordered pair of modules (A, B) where
B imports A directly or transitively and no import on that path is a Deferred Reference, every
`onModuleInit` belonging to an instance of A is invoked before every `onModuleInit` belonging to
an instance of B; every `onModuleInit` has settled before the first `onApplicationBootstrap` is
invoked; and for any two applications constructed from the same root Module Definition within
one process, the sequence of module names in `initialisationOrder` and the sequence of hook
invocations are element-for-element identical.

**Validates: Requirements 4.2, 4.3, 13.1**

Property 7: Shutdown performs four phases in order, each reversed

For every application whose `start()` resolved and every subsequent `close()`, the observed
sequence of invocations contains every `beforeApplicationShutdown`, then every
`onModuleDestroy`, then every `onApplicationShutdown`, then every disposer the Root Resolver
holds, such that no invocation belonging to a later phase precedes any invocation belonging to
an earlier phase; within each of the first three phases the module order is the exact reverse of
`initialisationOrder`, and within the fourth it is the reverse of construction-completion order.

**Validates: Requirements 4.4**

Property 8: A failed start leaves nothing initialised

For every application and every point in its Startup Sequence at which an eager construction or
a startup Lifecycle Hook raises: no further startup hook is invoked, every instance the Root
Resolver had cached is passed to its disposer exactly once, `start()` rejects with
`StartupFailedError` whose `cause` is the raised error and whose `module` is the name of the
module whose registration or hook raised it, the application's state is `Closed`, and a
subsequent `close()` invokes no disposer and no hook a second time.

**Validates: Requirements 4.6**

Property 9: Shutdown is exhaustive under failure and reports every failure once

For every started application and every non-empty subset S of its shutdown hooks and disposers
chosen to raise, `close()` invokes every shutdown step exactly once regardless of S, settles
only after the last of them has settled, and rejects with a `ShutdownFailedError` whose
`failures` array has exactly one entry per member of S, each naming the module and the phase or
Token Identity of the raising step, in the order the steps were performed.

**Validates: Requirements 4.7**

Property 10: Resolution is delegated when started and refused when closed

For every application in state `Started` and every Token Identity, `get`, `resolve` and `find`
return exactly what the Root Resolver returns for the same request from the Root Boundary, and
raise exactly what it raises; and for every application on which `close()` has settled, every
subsequent `get`, `resolve`, `find`, `createScope` and `load` rejects with
`ApplicationClosedError` naming the requested Token Identity or operation, with no Provider
Definition implementation invoked.

**Validates: Requirements 4.5, 4.8**

Property 11: A module sees exactly its own registrations, its direct imports' Export Sets and every Global Module's Export Set

For every pair of a requesting module R and a Token Identity t in an accepted Module Graph, a
non-optional request for t originating from R returns an instance if and only if R registers t,
or a module R directly imports lists t in its Export Set, or a module marked global lists t in
its Export Set — and the instance returned is the one the source module's Provider Definition
produces. For every pair for which no such source exists, `defineApplication` rejects: with
`TokenNotVisibleError` naming R, t and the owning module when some reachable module registers t
but does not export it, and with `UnresolvedDependencyError` naming R and t when no reachable
module registers t. In particular, for every chain where R imports B, B imports C, C exports t
and B does not, the construction is rejected.

**Validates: Requirements 5.1, 5.2, 5.4, 5.5**

Property 12: One Token registered by two modules resolves per requester

For every Token Identity t registered by two distinct modules A and B reachable from one root
module, both exporting t, and every module R importing exactly one of A and B, a request for t
originating from R resolves to the instance produced by the module R imports — for both
assignments of which module appears earlier in `initialisationOrder`, and independently of which
instance was constructed first.

**Validates: Requirements 5.3**

Property 13: Deferred imports are read after every direct import, and exactly once

For every Module Graph build over a root module whose reachable modules declare both direct
imports and `ForwardReference` imports, every direct and `Promise` import is dereferenced before
the first `forwardRef()` invocation, and each declared `ForwardReference` has its read function
invoked exactly once per `defineApplication` call.

**Validates: Requirements 6.1**

Property 14: A cycle a Deferred Reference interrupts constructs and resolves both ways

For every pair of modules A and B where A's import list names B and B's import list names A, at
least one of the two entries is a `ForwardReference`, and each exports the Tokens the other's
Provider Definitions declare, `defineApplication` returns, `start()` resolves, and a request for
any Token in B's Export Set originating from A and any Token in A's Export Set originating from
B each return an instance.

**Validates: Requirements 6.2**

Property 15: An uninterrupted cycle is reported as a closed, ordered, input-determined chain

For every Module Graph containing an import cycle no entry of which is a `ForwardReference`,
`defineApplication` rejects with `CircularModuleImportError` whose `chain.names` has equal first
and last elements, has every consecutive pair joined by a declared import edge, and is the same
list on every run over the same input; and for every intra-module dependency cycle no position
of which is deferred — that is, every position on the cycle carrying an Injection Entry whose
`token` is a string rather than `null` — it rejects with the Container Package's
`CircularDependencyError` whose chain has the equivalent closed, edge-joined, input-determined
shape over Token Identities. For every otherwise-identical cycle one position of which carries
`token: null`, it does not reject.

**Validates: Requirements 6.3, 6.4**

Property 16: A Lazy Module Load is idempotent per module name

For every started application and every sequence of Lazy Module Load requests, the first request
whose loader yields a module named m registers exactly that module's Provider Definitions and
returns a Module View whose resolver answers requests originating from m; every later request
yielding a module named m returns a Module View over the same registrations, and after any such
sequence the number of registrations held for m equals the number of Provider Definitions in the
first-loaded definition of m.

**Validates: Requirements 7.1, 7.2**

Property 17: A lazily loaded module participates in the Lifecycle Sequence

For every started application into which a Lazy Module Load completed, the subsequent `close()`
invokes each shutdown hook implemented by that module's eagerly instantiated dependencies
exactly once, in the phase order Property 7 fixes, and passes each of its cached instances to
its disposer exactly once — with the lazily registered module positioned as though it were the
last entry of `initialisationOrder`.

**Validates: Requirements 7.3**

Property 18: A failed Lazy Module Load changes nothing

For every started application and every Lazy Module Load whose loader raises, or whose yielded
Module Definition declares a dependency with no Visible Source, the request rejects — with
`LazyModuleLoadError` carrying the raised error for the first case, and with the Container
Package's `UnresolvedDependencyError` naming the requesting module and the Token Identity for
the second — and the set of module names in the Module Graph, the set of registrations in the
Resolution Plan, and the contents of the Hook Register are each identical to their contents
immediately before the request.

**Validates: Requirements 7.4, 7.5**

Property 19: Enumeration reflects the resolved records, and an unknown module name is refused

For every application and every predicate p over `DiscoveredProvider`, `providers(p)` returns
exactly those registrations in the Module Graph for which p holds, each paired with the name of
the module whose `providers` list supplied it, and for every returned pairing, a request for
that Token Identity originating from that module resolves through that same registration; and
for every string absent from the Module Graph's node names, `select()` throws
`UnknownModuleError` whose message contains that string.

**Validates: Requirements 8.2, 8.4**

Property 20: No handler is installed on a runtime the caller did not hand over

For every application constructed with `enableShutdownHooks` absent or empty, the number of
listeners `defineApplication` and `start()` add to any process signal emitter or any document
unload event is zero, both in a runtime that has such an emitter and in one that does not; and
for every application constructed with a non-empty signal list, the arrival of any listed signal
runs exactly the Shutdown Sequence Property 7 fixes, once, and every further arrival of any
listed signal invokes no hook and no disposer a second time.

**Validates: Requirements 3.3, 9.1, 9.2**

Property 21: Every file but one compiles against every target

For every source file under `packages/os/application/src` and each of the three target
configurations the shared TypeScript presets declare for a server runtime, a browser runtime and
a worker runtime, type-checking reports no diagnostic; equivalently, for every identifier a
source file resolves from a runtime global, either the identifier is declared by all three
configurations or the file is the Signal Confinement Point, and for every file that is neither,
the workspace quality gate reports a diagnostic naming the file and the identifier.

**Validates: Requirements 9.3, 9.4**

Property 22: The dependency direction is one-way and mechanically reported

For every manifest dependency edge and every source import edge between the Container Package
and the Application Package, the Boundary Check reports success if and only if every such edge
runs from the Application Package to the Container Package; for a rejected source edge it names
the file and the imported specifier, for a rejected manifest edge it names both members, and for
every repository state in which the Boundary Check reports at least one failure, the workspace
quality gate terminates with a non-zero status.

**Validates: Requirements 10.1, 10.2, 10.3, 10.4, 10.5**

Property 23: The published surface is exactly the Approved Surface List

For every symbol name exported by `packages/os/application/src/index.ts`, the name is a member
of the Approved Surface List, and for every member of the Approved Surface List, a symbol of
that name is exported; where either containment fails, the workspace quality gate reports a
diagnostic naming the symbol. The list contains no symbol that binds a port, configures a
transport or extends the application fluently, and `ApplicationFactory` and `ApplicationBuilder`
are not members of it.

**Validates: Requirements 1.1, 1.6**

Property 24: The member costs exactly two workspace dependencies, expressed by catalog

For every entry in `packages/os/application/package.json`'s `dependencies` and
`peerDependencies`, the entry names `@stackra/container` or `@stackra/contracts` and its version
value is a catalog reference; for every entry naming anything else, or carrying a literal range,
the workspace quality gate reports a diagnostic naming the dependency and the field it appeared
in.

**Validates: Requirements 1.2, 13.2, 13.3, 13.4**

Property 25: The Container Package publishes no composition symbol

For every symbol exported by `@stackra/container`'s root entry point, the symbol is neither a
member of the composition half of the Approved Surface List nor a type whose declaration names a
Module Definition, an Application Instance, an Application State or a Lifecycle Hook; the
intersection of the two members' exported name sets is empty.

**Validates: Requirements 1.3**

Property 26: The source shape is the platform archetype

For every directory directly under `packages/os/application/src`, the directory name is a
subject folder and is none of `core`, `application`, `infrastructure`, `presentation`; and for
every file under `src`, the file is either a barrel, a single-export module whose filename is the
kebab-cased symbol with its accepted kind suffix, or a file under a `__tests__` directory.

**Validates: Requirements 1.5**

Property 27: Every reference to the member carries both its path and its package name

For every occurrence of `@stackra/application` or `packages/os/application` in this repository's
documentation — `apps/academorix/docs/src/**`, the member's own `README.md` and `AGENTS.md`, and every ADR
— the surrounding reference names both the workspace path and the published package name, so no
occurrence identifies the member by only one of the two.

**Validates: Requirements 11.1**

Property 28: The two things called "application" produce distinguishable diagnostics

For every source file under any package's `src/core/`, an import whose specifier is
`@stackra/application` or a subpath of it produces a diagnostic whose message contains the
published specifier, an import whose specifier resolves to that package's own `src/application/`
directory produces a diagnostic whose message names the layer directory, and the two messages
share no sentence — so no diagnostic text is consistent with both causes.

**Validates: Requirements 11.2, 11.3**

Property 29: The Parity Register is complete, and an absent parity test is a named failure

For every behaviour in the Parity Set — a dependency omitted from an Export Set being
unresolvable from an importing module, the startup and shutdown order of criteria 4.2 and 4.4,
the ordered chain reported for a cycle with no Deferred Reference, and a Lazy Module Load into a
started application — the Parity Register binds it to a test file that exists and contains an
executing assertion for it; for every behaviour whose bound file is absent or contains no
executing assertion, the workspace quality gate reports a diagnostic naming that behaviour.

**Validates: Requirements 12.5**

### Requirement coverage

| Requirement | Criterion | Classification | Covered by                                            |
| ----------- | --------- | -------------- | ----------------------------------------------------- |
| 1           | 1.1       | Universal      | Property 23                                           |
| 1           | 1.2       | Universal      | Property 24                                           |
| 1           | 1.3       | Universal      | Property 25                                           |
| 1           | 1.4       | Example        | Testing Strategy, case `tier-tag`                     |
| 1           | 1.5       | Universal      | Property 26                                           |
| 1           | 1.6       | Universal      | Property 23                                           |
| 2           | 2.1       | Universal      | Property 1                                            |
| 2           | 2.2       | Universal      | Property 1                                            |
| 2           | 2.3       | Universal      | Property 1                                            |
| 2           | 2.4       | Universal      | Property 1                                            |
| 2           | 2.5       | Universal      | Property 2                                            |
| 2           | 2.6       | Universal      | Property 2                                            |
| 3           | 3.1       | Universal      | Property 4                                            |
| 3           | 3.2       | Universal      | Property 3                                            |
| 3           | 3.3       | Universal      | Property 20                                           |
| 3           | 3.4       | Universal      | Property 5                                            |
| 3           | 3.5       | Universal      | Property 5                                            |
| 4           | 4.1       | Universal      | Property 3                                            |
| 4           | 4.2       | Universal      | Property 6                                            |
| 4           | 4.3       | Universal      | Property 6                                            |
| 4           | 4.4       | Universal      | Property 7                                            |
| 4           | 4.5       | Universal      | Property 10                                           |
| 4           | 4.6       | Universal      | Property 8                                            |
| 4           | 4.7       | Universal      | Property 9                                            |
| 4           | 4.8       | Universal      | Property 10                                           |
| 5           | 5.1       | Universal      | Property 11                                           |
| 5           | 5.2       | Universal      | Property 11                                           |
| 5           | 5.3       | Universal      | Property 12                                           |
| 5           | 5.4       | Universal      | Property 11                                           |
| 5           | 5.5       | Universal      | Property 11                                           |
| 6           | 6.1       | Universal      | Property 13                                           |
| 6           | 6.2       | Universal      | Property 14                                           |
| 6           | 6.3       | Universal      | Property 15                                           |
| 6           | 6.4       | Universal      | Property 15                                           |
| 7           | 7.1       | Universal      | Property 16                                           |
| 7           | 7.2       | Universal      | Property 16                                           |
| 7           | 7.3       | Universal      | Property 17                                           |
| 7           | 7.4       | Universal      | Property 18                                           |
| 7           | 7.5       | Universal      | Property 18                                           |
| 8           | 8.1       | Universal      | Property 4                                            |
| 8           | 8.2       | Universal      | Property 19                                           |
| 8           | 8.3       | Universal      | Property 4                                            |
| 8           | 8.4       | Universal      | Property 19                                           |
| 9           | 9.1       | Universal      | Property 20                                           |
| 9           | 9.2       | Universal      | Property 20                                           |
| 9           | 9.3       | Universal      | Property 21                                           |
| 9           | 9.4       | Universal      | Property 21                                           |
| 10          | 10.1      | Universal      | Property 22                                           |
| 10          | 10.2      | Universal      | Property 22                                           |
| 10          | 10.3      | Universal      | Property 22                                           |
| 10          | 10.4      | Universal      | Property 22                                           |
| 10          | 10.5      | Universal      | Property 22                                           |
| 11          | 11.1      | Universal      | Property 27                                           |
| 11          | 11.2      | Universal      | Property 28                                           |
| 11          | 11.3      | Universal      | Property 28                                           |
| 11          | 11.4      | Example        | Testing Strategy, case `module-header-disambiguation` |
| 12          | 12.1      | Example        | Testing Strategy, case `parity-export-set`            |
| 12          | 12.2      | Example        | Testing Strategy, case `parity-lifecycle-order`       |
| 12          | 12.3      | Example        | Testing Strategy, case `parity-cycle-chain`           |
| 12          | 12.4      | Example        | Testing Strategy, case `parity-lazy-load`             |
| 12          | 12.5      | Universal      | Property 29                                           |
| 13          | 13.1      | Universal      | Property 6                                            |
| 13          | 13.2      | Universal      | Property 24                                           |
| 13          | 13.3      | Universal      | Property 24                                           |
| 13          | 13.4      | Universal      | Property 24                                           |

## Error Handling

Every rejection is either a **Composition Defect**, detectable from the declarations alone and
raised by `defineApplication` with nothing constructed, or a **Lifecycle Defect**, raised by
`start()`, `close()` or `load()` with instances in existence. The split is ADR-0039 Decision 2's
and it is the reason the two calls are separate.

### Error hierarchy

```mermaid
graph TD
    E[Error] --> AE["ApplicationError<br/>code: STACKRA_APPLICATION_*"]
    E --> RE["ResolutionError — spec 003<br/>code: STACKRA_CONTAINER_*<br/>propagated unwrapped"]
    AE --> C1["MissingModuleNameError"]
    AE --> C2["UnsatisfiableModuleExportError"]
    AE --> C3["EmptyCompositionError"]
    AE --> C4["DuplicateModuleNameError"]
    AE --> C5["CircularModuleImportError"]
    AE --> L1["StartupFailedError"]
    AE --> L2["ShutdownFailedError"]
    AE --> L3["ApplicationNotStartedError"]
    AE --> L4["ApplicationClosedError"]
    AE --> L5["UnknownModuleError"]
    AE --> L6["LazyModuleLoadError"]
    AE --> L7["ShutdownHooksUnavailableError"]
    RE --> R1["TokenNotVisibleError"]
    RE --> R2["UnresolvedDependencyError"]
    RE --> R3["CircularDependencyError"]
    RE --> R4["DisposalFailedError — folded into ShutdownFailedError"]
```

```typescript
export abstract class ApplicationError extends Error {
  abstract readonly code: `STACKRA_APPLICATION_${string}`;
}
```

### The Defect Catalogue

| Failure                                          | Detection                                                 | Response                                             | Caller sees                                                                                             | Retryable                    |
| ------------------------------------------------ | --------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Module name absent                               | `defineModule` argument check                             | reject the declaration                               | `MissingModuleNameError`, `…MISSING_MODULE_NAME`, field `name`                                          | No                           |
| Export Set entry satisfied by nothing            | `defineModule` locally, `defineApplication` when deferred | reject the declaration or the construction           | `UnsatisfiableModuleExportError`, `…UNSATISFIABLE_MODULE_EXPORT`, identity                              | No                           |
| Root argument is not a Module Definition         | `buildModuleGraph` entry check                            | reject before the walk                               | `EmptyCompositionError`, `…EMPTY_COMPOSITION`                                                           | No                           |
| Two reachable modules share a name               | the graph walk's `seen` map                               | reject, naming both and each import path             | `DuplicateModuleNameError`, `…DUPLICATE_MODULE_NAME`                                                    | No                           |
| Import cycle, no Deferred Reference              | `detectModuleImportCycles`                                | reject with the closed chain                         | `CircularModuleImportError`, `…CIRCULAR_MODULE_IMPORT`, `chain`                                         | No                           |
| Dependency not visible / not registered / cyclic | `createRootResolver` inside `defineApplication`           | propagate the container's rejection unwrapped        | `TokenNotVisibleError` · `UnresolvedDependencyError` · `CircularDependencyError`, `STACKRA_CONTAINER_*` | No                           |
| Eager construction or startup hook raises        | `try` around the Startup Sequence                         | stop, dispose what was constructed, move to `Closed` | `StartupFailedError`, `…STARTUP_FAILED`, `module`, `cause`                                              | No                           |
| A shutdown step raises                           | `try` per step                                            | continue every remaining step, accumulate            | `ShutdownFailedError`, `…SHUTDOWN_FAILED`, `failures[]`                                                 | No                           |
| Resolution before `start()`                      | state check on `get` / `resolve` / `find`                 | refuse; enumeration still answers                    | `ApplicationNotStartedError`, `…NOT_STARTED`, the state                                                 | Yes, after `start()`         |
| Resolution after `close()`                       | state check                                               | refuse                                               | `ApplicationClosedError`, `…CLOSED`, the Token Identity                                                 | No                           |
| `select()` on an unknown module name             | Module Graph lookup                                       | refuse                                               | `UnknownModuleError`, `…UNKNOWN_MODULE`, the requested name                                             | No                           |
| Lazy loader function raises                      | `try` around the loader call                              | refuse; the graph is untouched                       | `LazyModuleLoadError`, `…LAZY_MODULE_LOAD`, `cause`                                                     | Yes — the graph is unchanged |
| Signals requested, runtime has no emitter        | feature test in the Signal Confinement Point              | refuse rather than silently install nothing          | `ShutdownHooksUnavailableError`, `…SHUTDOWN_HOOKS_UNAVAILABLE`, signals                                 | No                           |

### Decisions

- **A container rejection is never wrapped.** Spec 003's errors already carry the boundary name,
  which is the module name, and the Token Identity — the exact fields criteria 5.4, 5.5 and 6.4
  require named. Wrapping would give one defect two codes and put those fields behind `cause`.
- **`code` is the branch surface, never `message`.** The two members' prefixes differ so a caller
  can tell which component decided a rejection without reading prose.
- **`StartupFailedError` carries `cause`, it does not replace it.** Criterion 4.6 requires the
  raised error and the module name reported together, which is one object carrying both.
- **`ShutdownFailedError` aggregates rather than rethrows the first.** Criterion 4.7 requires
  every raised error reported once the sequence has completed, which forbids short-circuiting.

**Partial-failure ordering.** There is no distributed transaction and nothing to reconcile
outside the process; the ordering that matters is the one that makes every prefix of `start()`
and of `load()` cleanly undoable.

For `start()`, the side effects in order are: (1) construct a module's Eager Registrations, each
of which the Root Resolver appends to its own Construction Ledger as it completes; (2) record
those instances in the Hook Register; (3) run `onModuleInit`; (4) run `onApplicationBootstrap`;
(5) install signal handlers. A failure at any point is undone by `resolver.dispose()`, which
walks the Construction Ledger in reverse and is therefore correct for any prefix of (1) — and
steps (2) through (4) create no state the ledger does not already cover. Step (5) is last
precisely so that no handler exists for a sequence that never completed.

For `load()`, the order is: (1) call the loader; (2) ask the Root Resolver to accept the
boundary; (3) append the node to the Module Graph; (4) construct and hook. The resolver's accept
is before the graph append because it is the step that can reject, and a rejection at (2) leaves
(3) unperformed — which is exactly criterion 7.4's "leave the Module Graph as it stood".

## Testing Strategy

Every test lives in a `__tests__/` directory inside the folder it tests (ADR-0034), runs under
the member's `vitest.config.ts`, and needs no running process, no network and no filesystem: the
whole subject is in-memory composition. Four levels are used — unit over pure functions,
property-based over generated graphs, integration over a constructed and started application,
and **conformance**, meaning a test that reads a repository file rather than the member's source.

### Property-based tests

| Property    | Generator / domain                                                                                                                                                              | Assertion                                                                                                                               |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Property 1  | random `ModuleOptions` mixing direct, `ForwardReference` and `Promise` imports, with spy Provider Definitions                                                                   | every field round-trips; every spy's call count is 0                                                                                    |
| Property 2  | random Export Sets over a registered-token pool, half of them unsatisfiable                                                                                                     | rejection iff unsatisfiable; the error carries the offending identity                                                                   |
| Property 3  | random valid and invalid module graphs, with a global construction counter and an allocation-counting `onDiagnostic`                                                            | the counter is 0 on both paths; no event object exists when `onDiagnostic` is absent                                                    |
| Property 4  | random DAGs of 1–20 modules, plus 0–3 lazy loads                                                                                                                                | `modules()` equals the recomputed reachable set in all three states                                                                     |
| Property 5  | random graphs with an injected duplicate name at a random depth; plus non-module roots                                                                                          | the right error class, naming both occurrences                                                                                          |
| Property 6  | random DAGs with hooks recording a global sequence; each graph built twice                                                                                                      | the recorded order is a valid topological order, bootstrap follows every init, and the two runs are identical                           |
| Property 7  | random started applications with hooks and disposers recording a global sequence                                                                                                | the sequence partitions into four phases in order, each reversed                                                                        |
| Property 8  | random graphs with one hook or constructor chosen to raise at a random index                                                                                                    | disposer calls equal completed constructions; `close()` afterwards adds none                                                            |
| Property 9  | random started applications with a random non-empty subset of steps raising                                                                                                     | every step ran once; `failures.length` equals the subset size                                                                           |
| Property 10 | random Token requests against `Started` and `Closed` applications                                                                                                               | identical results to the Root Resolver when started; `ApplicationClosedError` when closed                                               |
| Property 11 | random graphs with random Export Sets, global flags and a requester chosen at random                                                                                            | resolution succeeds iff a recomputed `visibleSource` is defined; the error class matches which case                                     |
| Property 12 | two modules registering one Token, a requester importing one, both declaration orders                                                                                           | the resolved instance is the imported module's in every arrangement                                                                     |
| Property 13 | random import lists interleaving direct and `ForwardReference` entries                                                                                                          | every `forwardRef` spy is called once, and after every direct dereference                                                               |
| Property 14 | random mutually importing pairs with one entry deferred                                                                                                                         | construction and both cross-resolutions succeed                                                                                         |
| Property 15 | random graphs with an injected cycle at a random position, with every position on the cycle carrying `token: "<identity>"` and, separately, one position carrying `token: null` | the undeferred case's chain is closed, every consecutive pair is a declared edge, and two runs agree; the deferred case does not reject |
| Property 16 | random sequences of lazy loads with repeats                                                                                                                                     | registration count per module is invariant after the first load                                                                         |
| Property 17 | random lazy loads followed by `close()`                                                                                                                                         | each lazily registered instance's hooks and disposer ran exactly once                                                                   |
| Property 18 | random lazy loads with a raising loader or an unsatisfiable dependency                                                                                                          | graph, registrations and Hook Register are deep-equal to their pre-request snapshots                                                    |
| Property 19 | random predicates over random graphs; random absent module names                                                                                                                | the returned set equals the recomputed filter; every unknown name throws                                                                |
| Property 20 | random option sets against a stubbed signal emitter, including an emitter-less global                                                                                           | listener count is 0 unless requested; a listed signal runs the sequence exactly once                                                    |
| Property 21 | every file under `src`, compiled under each of the three project files                                                                                                          | no diagnostic; `portability.test.ts` additionally greps for a runtime global outside `signals/`                                         |
| Property 22 | synthetic manifests and source trees with edges in both directions                                                                                                              | the Boundary Check's verdict and its named file, specifier and members                                                                  |
| Property 23 | the actual exported names of `src/index.ts` versus the Approved Surface List                                                                                                    | set equality, both directions                                                                                                           |
| Property 24 | the actual `package.json` dependency and peerDependency entries                                                                                                                 | names ⊆ the two members; every value begins `catalog:`                                                                                  |
| Property 25 | the exported name sets of both members' entry points                                                                                                                            | the intersection is empty; no container type names a composition concept                                                                |
| Property 26 | every directory and file under `src`                                                                                                                                            | no layer name; every filename matches its single export's accepted forms                                                                |
| Property 27 | every documentation occurrence of either spelling                                                                                                                               | each occurrence's reference names both the path and the package name                                                                    |
| Property 28 | the two restricted-import groups in `.oxlintrc.jsonc`                                                                                                                            | each group's message names its own subject, and the two share no sentence                                                               |
| Property 29 | the Parity Register's four entries                                                                                                                                              | each named file exists and contains an assertion for its behaviour                                                                      |

Without `fast-check` — spec 002's Open Question 4 — every row above degrades to a table-driven
case over a fixed domain of five to ten hand-written graphs. That is weaker and it still runs;
no property becomes unassertable.

### Example-level test cases

| Case                           | Derived from     | Setup                                                                                         | Expected                                                                                    |
| ------------------------------ | ---------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `tier-tag`                     | Requirement 1.4  | read `packages/os/application/turbo.jsonc`                                                    | `tags` is exactly `["tier:lib"]`                                                            |
| `module-header-disambiguation` | Requirement 11.4 | read the file contract block of `src/index.ts`                                                | it states the member is `packages/os/application` and is not a package's `src/application/` |
| `parity-export-set`            | Requirement 12.1 | two modules, a Token registered in one and omitted from its Export Set, imported by the other | construction rejects with `TokenNotVisibleError` naming both modules and the Token          |
| `parity-lifecycle-order`       | Requirement 12.2 | three modules in a chain, each with all five hooks appending to one array                     | the array equals the literal expected sequence for criteria 4.2 and 4.4                     |
| `parity-cycle-chain`           | Requirement 12.3 | three modules importing in a ring, no `ForwardReference`                                      | `CircularModuleImportError.chain.names` equals the literal expected closed list             |
| `parity-lazy-load`             | Requirement 12.4 | a started application, a loader returning a module importing an existing one                  | the returned view resolves the new module's Token; `close()` destroys and disposes it       |

The last four are the Parity Register's entries, and the register is what makes their absence a
gate failure rather than a smaller suite (Property 29).

### Out of scope for automated testing

- **Real signal delivery.** `installShutdownHooks` is tested against a stubbed emitter, because a
  test that sends itself `SIGTERM` terminates the runner. The gap is the binding between the
  real emitter and the stub's shape — one feature test in one file, reviewed rather than run.
- **Behaviour on a browser or worker runtime.** Criterion 9.3 is a compilation claim and is
  tested as one; nothing in this member executes differently per runtime, because the one file
  that could is the one file tested against a stub.

## Open Questions

| #   | Question                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Blocking?                                                                                   | Assumed for now                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Resolved by                                                 |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| 1   | **Spec 003's Resolution Plan is frozen and `IRootResolver` has no operation that adds a boundary.** Requirement 7's Lazy Module Load registers a module into an application that has already started, against the existing plan. Nothing in spec 003's surface — `id`, `view`, `createScope`, `dispose` — can do it, and building a second plan here would give `visibleSource` two answers, which breaks criterion 5.1.                                                                | **Yes — the whole of Requirement 7 is unimplementable without it**                          | One additive operation on `IRootResolver`: `addBoundary(boundary: ResolutionBoundary): IContainerResolver`, which validates the new boundary against the existing plan using the same four assertions `buildPlan` runs, registers it in the same engine, and returns its `view` — rejecting without mutating anything on failure. That rejection semantics is exactly what criterion 7.5 and Property 18 require.                                                                                                                                                                                                                                                                                                    | `architecture-guardian`, then spec 003 before it implements |
| 2   | **No criterion says what a resolution does before `start()`.** ADR-0039 Decision 2 creates a validated-but-not-started state the requirements could not name, and resolving in it would construct an instance whose `onModuleInit` has not run.                                                                                                                                                                                                                                         | No — nothing in the requirements is violated either way                                     | `get` / `resolve` / `find` / `createScope` / `load` refuse with `ApplicationNotStartedError`; `modules()`, `providers()` and `select()` answer, because a composition readable without booting is the state's reason for existing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `architecture-guardian`                                     |
| 3   | **ADR-0039 Decision 6 fixes `onDiagnostic?: (event: ContainerEvent) => void`, and no `ContainerEvent` exists.** Spec 003's design has no diagnostics channel at all, and `RootResolverOptions` carries only `boundaries` and `id`, so this member has nothing to pass a callback to.                                                                                                                                                                                                    | No                                                                                          | This member declares `ApplicationEvent` for the phases it owns and passes no callback to `createRootResolver`. If the container later declares `ContainerEvent`, `ApplicationEvent` becomes one arm of a union and `ApplicationOptions` does not change shape.                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `architecture-guardian`, with spec 003                      |
| 4   | **Which lifetimes are instantiated and hooked by `start()`?** Criterion 4.2 says "each initialised dependency" without saying which registrations a start initialises. A Request-Lifetime registration cannot be resolved at the root at all, and a Transient one is cached by nothing.                                                                                                                                                                                                 | No                                                                                          | Only `Scope.DEFAULT` registrations are Eager Registrations. A Transient or Request instance is constructed on demand and participates in no Lifecycle Hook, which matches the container's disposal domain (spec 003's "on what is not in the ledger").                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `architecture-guardian`                                     |
| 5   | **The Boundary Check of Requirement 10 does not exist in any form**, and this design proposes it rather than finding it. Where the declared edge table lives — inline in `validate-repository.mjs`, or a data file a second consumer could read — is undecided.                                                                                                                                                                                                                         | No — the predicate is unambiguous either way                                                | Two new diagnostics in `validate-repository.mjs`, `PLATFORM_DEPENDENCY_DIRECTION` and `PLATFORM_IMPORT_DIRECTION`, over an inline table with one row today. Inline because a second consumer does not exist, and the repository's own rule is that a taxonomy with one category is not a taxonomy.                                                                                                                                                                                                                                                                                                                                                                                                                   | `release-operations` with `architecture-guardian`           |
| 6   | **ADR-0010 and ADR-0034 are unenforced for this member.** `STRUCT_SCOPE` is the three foundation members, so every `STRUCT_*` code skips `packages/os/application`; ADR-0034 has no check anywhere in `tools/`.                                                                                                                                                                                                                                                                         | No — Properties 26 and 29 stand in as in-member tests                                       | `"packages/os/application"` joins `STRUCT_SCOPE` as part of this spec's work, which turns Property 26 from an in-member test into a gate diagnostic; ADR-0034 gains `TEST_PLACEMENT` walking every member's `src/`, as specs 002 and 003 both already proposed.                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `release-operations`                                        |
| 7   | **A Lifecycle Hook that never settles hangs the phase it is in.** No criterion bounds a hook's duration, and criterion 4.7 requires every remaining step to run, which a timeout would violate by truncating.                                                                                                                                                                                                                                                                           | No                                                                                          | No timeout. A visible hang with a named phase in the last emitted diagnostic is a better failure than a silently truncated shutdown. If a bound is wanted it belongs in `options`, which ADR-0039 Decision 6 holds at two entries until a decided requirement forces a third.                                                                                                                                                                                                                                                                                                                                                                                                                                        | `architecture-guardian`                                     |
| 8   | **`IDiscoveryService`'s predicate is over an instance**, so it cannot answer criterion 8.2 before `start()`, which is the state ADR-0039 Decision 2 makes reporting possible in.                                                                                                                                                                                                                                                                                                        | No                                                                                          | This member exposes `providers(predicate: (c: DiscoveredProvider) => boolean)` and does not implement `IDiscoveryService`. Whoever needs the contracts interface adapts it over the started application, where an instance exists for every entry.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | The first consumer that needs `IDiscoveryService`           |
| 9   | **ADR-0039 calls `enableShutdownHooks` a flag; criterion 9.2 quantifies over "a named process signal".** A boolean cannot name a signal and an array is not a flag.                                                                                                                                                                                                                                                                                                                     | No                                                                                          | `readonly ShutdownSignal[]`, absent or empty meaning off. One type, satisfying 9.2's naming, and still opt-in with no default set applied by this member. The ADR's "flag" reads as "opt", not as "boolean".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `docs-governance`, as a one-line ADR-0039 clarification     |
| 10  | **Answered 2026-09-24 by ADR-0009 Decision 4 — and not as this design assumed.** The question was which structural shape spec 002 would carry, given that specs 003 and 005 had independently found `inject: readonly string[]` too narrow and proposed different additions.                                                                                                                                                                                                            | No longer open; criterion 6.4's exemption clause is expressible, so nothing here is blocked | The Structural Half is exactly six fields and `inject` holds one entry per dependency, `{ token: string \| null; optional: boolean }`. The seventh field `optional: readonly number[]` this design had assumed from spec 003 is the alternative the ADR names and rejects. A deferred position is `{ token: null, optional: false }`, so 6.4 keeps its exemption and Property 15 keeps both arms — the degeneration to "every intra-module dependency cycle is rejected" that this row previously predicted does **not** occur. `DefinitionImplementation.deferred` survives, as a runtime-half field. Spec 005's `properties` proposal is a separate question and remains open. See this document's `## Amendment`. | ADR-0009 Decision 4, amended 2026-09-24                     |
| 11  | **The worker target configuration types against `@cloudflare/workers-types`**, which nothing in this repository installs, and `.agents/rules/not-built-yet.md` rules a Worker out of the API path. Criterion 9.3 nonetheless names a worker runtime.                                                                                                                                                                                                                                    | No                                                                                          | A devDependency by catalog reference, used only by `tsconfig.worker.json`. It is not a published runtime dependency, so Property 24's domain — `dependencies` and `peerDependencies` — is unaffected, and criterion 13.2 is not weakened.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `dependency-steward`                                        |
| 12  | **Two places where ADR-0039's amendment and the prose above it do not meet.** (a) Criterion 3.5 rejects "an Application Definition that composes no Module Definition", but under the amendment the root module _is_ the application, so an application composing nothing is not constructible — the reachable case is an argument that is not a Module Definition. (b) The Glossary still defines Host as "constructed from an Application Definition", a value the amendment removes. | No — both are re-expressions the amendment covers in spirit                                 | (a) `EmptyCompositionError` is raised when `rootModule` is absent, `undefined`, or not a value `defineModule` produced. (b) Host reads as the Application Instance, in the `Validated`, `Started` or `Closed` state. Both readings are recorded in this document's Glossary rather than by editing `requirements.md`.                                                                                                                                                                                                                                                                                                                                                                                                | `spec-new`, if either is judged a requirements defect       |

## Self-check

- [x] `requirements.md` was read in full, amendment included; all 13 requirements are accounted for
- [x] every criterion appears exactly once in the coverage table — 65 rows, 65 criteria
- [x] every UNIVERSAL criterion is bound to a Property; every EXAMPLE to a named test case
- [x] every Property is universally quantified over a named concrete domain and is falsifiable
- [x] every Property carries a `**Validates: Requirements …**` line with numeric references only
- [x] Property numbering is contiguous from 1 to 29
- [x] no Glossary term is used before it is defined; spec 003's and spec 002's vocabulary is inherited verbatim, and the two terms ADR-0039 re-expressed are stated rather than silently dropped
- [x] every diagram is Mermaid — one `graph TD`, one `sequenceDiagram`, one `stateDiagram-v2`, one `erDiagram`, one error `graph TD`
- [x] interfaces are TypeScript with TSDoc; pseudocode is reserved for the six algorithm bodies where ordering matters and syntax does not
- [x] every module this design creates carries a complete folder structure, each path checked against `acceptedFilenamesFor()`'s accepted forms
- [x] research findings are inline in Overview and Components; no separate research file was created
- [x] `requirements.md` was not modified
