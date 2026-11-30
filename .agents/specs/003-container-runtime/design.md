# Design Document

## Amendment — 2026-09-24: Open Question 1 is answered, against its own proposal

**What this design proposed.** Open Question 1 asked spec 002 to widen its Structural Half so
that `optional(ref)` and `forwardRef(() => ref)` could be recorded at all, and proposed a
specific encoding: `inject` widened to `readonly (string | null)[]`, plus a **seventh**
structural field `optional: readonly number[]` holding the indices declared optional, plus
`DefinitionImplementation.deferred`.

**What was decided.** ADR-0009 Decision 4 was corrected and amended on 2026-09-24 and now names
this design's proposal as the rejected alternative:

> The structural half is exactly: `token`, `kind`, `inject`, `scope`, `durable`, `aliasOf`.
> `inject` holds one entry per dependency, `{ token: string | null; optional: boolean }`, where
> a `null` token is a deferred reference whose identity is unknowable at definition time. That
> element shape was decided in preference to a positional `string[]` paired with a separate
> `optional: number[]`: two arrays that must stay in sync are an invariant nothing structural
> enforces, and a sentinel inside `inject` ages badly the first time a position has a second
> reason to carry no identity. **Adding to this set is a spec-level change; this clause is
> amended in the same edit.**

**Why the entry form beat this design's form.** An `optional: number[]` beside `inject` can hold
an index `inject` does not have, or omit one it does — two representable states with no meaning,
and neither the type system nor `assertSerializable` can see either. The entry form puts the
flag beside the position it qualifies, so the invariant is structural rather than maintained.
The ADR's second ground is the one this design should have felt first: `null` inside `inject`
was already being asked to mean "deferred", and the next position-level qualifier would have had
nowhere to go.

**What this costs this design: nothing but notation.** Every behaviour Requirements 1.4, 2.3 and
7 describe is expressible unchanged. A deferred position is `{ token: null, optional: false }`;
an optional position is `{ token: "<identity>", optional: true }`; a position that is both is
`{ token: null, optional: true }`, which the parallel-array form could also express but only by
agreement between two fields. The reads change from `entry === null` to `entry.token === null`
and from `i in definition.optional` to `entry.optional`. **The Structural Half stays at six
fields**; this design no longer asks for a seventh and does not introduce one.

**What survives from the proposal.** `DefinitionImplementation.deferred` — `readonly { position:
number; read: () => InjectionRef }[]` — is unchanged and still required. It is the **runtime**
half: the entry records _that_ a position is deferred, and the thunk that later yields its
identity is a function, so by ADR-0009 Decision 4's own structure/implementation split it cannot
live in the Structural Half. Adding it is not "adding to this set"; the set the ADR closes is
the structural one.

**What this does not unblock.** Spec 005's Open Question 1 — field injection, where a property
name is not a position — remains open. An entry carries an optional flag, not a property name,
so nothing here gives a field Injection Site a channel.

**Property numbering is preserved.** Properties 5, 6 and 20 carry restated bodies under their
original numbers; `tasks.md` and spec 004's design cite them. No property was added, removed or
renumbered, and the coverage table still accounts for all 67 criteria.

**Sections revised by this amendment:** Glossary; the folder structure's `definition/`
annotations; `resolveNode`'s and `detectCycles`'s pseudocode and the prose around them;
Properties 5, 6 and 20 and their Testing Strategy rows; Open Question 1.

## Overview

Spec 002 filled `@stackra/container` with description and nothing else. This spec adds the
first and only reader of that description: a runtime that takes Provider Definitions,
partitions them into Resolution Boundaries, validates the whole graph before anything is
constructed, and then resolves instances under three lifetimes with child scopes and ordered
disposal. It creates no new workspace member — ADR-0007 puts the resolver in `container`, and
spec 002's design already confirmed that 003 lands in the same member rather than a second
one.

The design's load-bearing decision is where the line between "the engine" and "our layer"
falls, because everything this spec exists to protect sits above that line. Awilix supplies
four things — a registration record, per-lifetime instance caching, a scope chain, and
disposal hooks. The requirements demand eleven more: boundary-scoped visibility (Requirement
8), a cycle reported as an ordered chain of tokens naming each token's boundary (Requirement
6), a deferred reference read late and exactly once (Requirement 7), rejection at creation
rather than at first use (1.3, 6.3, 8.7), a lifetime guard that refuses a Request-Lifetime
token at the root (3.5), reverse-construction-order sequential disposal (5.3, 5.4), disposal
that continues past a failing disposer and then reports every failure (5.5), and use-after-
disposal that fails loudly (5.6). Not one of those is available underneath. So the design
puts **all** of them above the adapter and reduces the engine to a narrow internal port with
five operations, which has three consequences worth stating plainly: the engine is
substitutable by writing one function; Requirement 9.6 becomes mechanically testable by
running the entire behavioural suite against a forty-line stub engine; and `InjectionMode`
stops mattering, because no registration this design creates is ever introspected by Awilix
for its parameter names.

The second decision is how visibility is expressed over a flat registry. Awilix's registry is
a string-keyed map, and ADR-0009 rejected the cradle precisely because "a flat cradle cannot
express module visibility". The resolution is that the key is not the token — it is the pair.
Every registration is stored under `Registration Key = "<boundary>#<token identity>"`, and our
layer answers the only interesting question before the engine is ever called: given a
requesting boundary and a token identity, which boundary's definition is visible? A flat
registry is then sufficient, because it is never asked a question whose answer depends on the
requester.

The third decision is that a request from the Root Resolver is a request from a boundary too
— a synthetic **Root Boundary** that imports every registered boundary and therefore sees
every Export Set and no boundary's privates. The alternative, a root that resolves anything
declared anywhere, would make criteria 1.1's and 4.1's "subject to the visibility rules in
Requirement 8" clause vacuous and would hand every consumer the second way into the container
that ADR-0037 Decision 3 exists to close.

**Approach:** a boundary-partitioned registry and a validated Resolution Plan above a
five-operation Engine Port, with Awilix reachable from one file through one factory function
whose return type is our port.

**Key trade-off:** the engine does less than ADR-0009's sketch implied — it keeps the
registration record, the lifetime cache and the scope chain, and nothing else — so the code
this spec writes is larger than "map kind to `asValue`/`asClass`/`asFunction`". What is bought
is that every behaviour a reviewer would notice disappearing is ours, testable without Awilix,
and provably not delegated: the same suite runs green against a stub engine. The cost is
accepted because the capability matrix in the plan (Part 11) already named the three
behaviours an engine swap loses quietly, and a design that delegated any of them would satisfy
this spec's tests today and lose them on the day of the swap.

**Research summary:**

- **Discovery is correct on every material fact, re-verified.** `packages/os/` holds
  `contracts`, `metadata` and `testing`; `packages/os/container` does not exist on disk;
  `grep -rln awilix` over `*.json`/`*.yaml`/`*.jsonc` outside `node_modules` returns nothing —
  the only mentions are in spec documents and `apps/academorix/docs/src/plans/`. `pnpm-workspace.yaml`
  still has no dependency-injection entry in any catalog. Four things Discovery did not reach
  are recorded below because this design depends on them.
- **`Token` has no `id`.** `packages/os/contracts/src/token/token.class.ts` declares
  `constructor(private readonly description: string)` and exposes identity only through
  `toString()`. The consolidation plan's Part 6 sketch (`{ id: description, description }`) and
  spec 001's design text both say otherwise and both are stale: `token.id` does not compile.
  Every identity read in this design is `String(ref)`, routed through spec 002's
  `resolveTokenIdentity`, which is the single site for it.
- **`IContainerResolver` is three methods, not two.** `get(token, { optional? })`,
  `resolve(token)`, `find(token, { optional? })`
  (`packages/os/contracts/src/container/container-resolver.interface.ts`). `GetOptions` is
  declared separately but the three signatures inline `{ optional?: boolean }` rather than
  referencing it. This design implements the signatures verbatim and uses `GetOptions` only in
  its own doc comments, because changing contracts is spec 001's business, not this spec's.
- **`IRequestContext.id` is `string | symbol`**, not `string`
  (`container/request-context.interface.ts`). Requirements Assumption 10 makes that field the
  Child Scope identifier criterion 4.6 requires; a `string` id satisfies it by subtyping.
- **ADR-0010 is enforced, but not here yet.** `tools/scripts/validate-repository.mjs` emits
  `STRUCT_BARREL_DECLARATION`, `STRUCT_WILDCARD_REEXPORT`, `STRUCT_MULTIPLE_EXPORTS`,
  `STRUCT_FILENAME_MISMATCH`, `STRUCT_SURFACE_DRIFT` and six more — spec 002's design records
  these as "not yet landed" and that sentence is now out of date. The catch is the scope:
  `const STRUCT_SCOPE = ["packages/os/contracts", "packages/os/metadata", "packages/os/testing"]`
  (line 521), and both `checkSourceStructure` and `checkManifestStructure` return early for any
  member outside it. So criteria 10.4 and 10.6 are **unenforced for `packages/os/container`
  until that array gains a fourth entry**. Open Question 5 names the one-line change.
  `checkSurfaceManifest` is narrower still — `if (memberPath !== "packages/os/contracts") return` —
  so a `surface.json` in this member would be an unchecked file, and this design does not add one.
- **The filename rule is exact and machine-checked.** `acceptedFilenamesFor()` permits
  `<kebab-symbol>.ts` for a plain function and `<kebab-symbol>.<kind>.ts` where kind is one of
  `interface · type · enum · class · token · error`, dropping a trailing kind word from the
  stem (`UnresolvedDependencyError` → `unresolved-dependency.error.ts`) and dropping a leading
  `i-` (`IRootResolver` → `root-resolver.interface.ts`). **`adapter` is not a kind suffix**,
  which is why the Awilix adapter is a factory function in `create-awilix-engine.ts` rather
  than a class in `awilix-engine.adapter.ts`. Every path in the folder trees below was checked
  against that function.
- **ADR-0037 landed after these requirements were written and constrains them.** Decision 3 —
  "a consumer never imports a container instance, a resolver, or `@stackra/container`'s
  adapter… a package that can reach the container directly can resolve something its module
  never imported, which makes the export set advisory" — is the argument that settles the Root
  Boundary question above, and it is why the Engine Port is not exported from the package root.
  ADR-0039 has since removed `defineHost`; this design names the seam as "the Application
  Package" rather than by verb, so it does not go stale with the next amendment.
- **Awilix's role, and the three behaviours this design assumes of it.** The adapter depends on
  exactly three engine behaviours: (a) an object implementing `{ lifetime, resolve(container) }`
  can be registered and the container applies its own caching by that lifetime; (b) a
  `SINGLETON` registration resolved through a scope caches on the root container while a
  `SCOPED` one caches on the resolving scope, and `createScope()` inherits registrations
  through the parent chain; (c) a cached entry can be observed and evicted. Those three are
  the whole of the dependency, they are written as the **Engine Conformance Suite** rather than
  as prose, and the suite is run against the Awilix adapter and against the stub. If (a), (b)
  or (c) proves false at the pinned version, the fallback is a two-level cache inside the
  adapter and the conformance suite is unchanged — which is exactly the containment this shape
  buys. ADR-0009's own revival trigger ("reconsider if Awilix cannot express a scope or
  disposal semantic the contract requires") is the escalation path. Open Question 2.
- **Awilix's own cycle detection cannot satisfy Requirement 6 and is not used.** It is lazy
  (nothing is checked until the token is first resolved, so 6.3's rejection at creation is
  unreachable), it reports a resolution path in a message string rather than a structured
  chain, and it has no concept of a boundary, so 6.4 is unrepresentable. Likewise Awilix's
  `dispose()` invokes disposers concurrently and only for cached registrations, which cannot
  satisfy 5.3's reverse construction order or 5.4's sequencing. Both are therefore ours, and
  the stub-engine run is what proves it.
- **`InjectionMode.CLASSIC` becomes inert.** ADR-0009 §2 fixes CLASSIC over PROXY to avoid the
  cradle. Under this design neither mode is exercised: every registration is a custom resolver
  whose dependencies are supplied by our layer from `structure.inject`, so Awilix never parses
  a parameter name. This matters beyond tidiness — CLASSIC mode resolves by
  `Function.prototype.toString` parameter-name parsing, which does not survive minification or
  Hermes, and Requirement 11.1 forbids depending on it. The adapter still sets CLASSIC, as the
  ADR says, as a default for registrations this design never creates. Open Question 8.
- **Prior art for boundary-keyed registration.** NestJS keys instance wrappers by
  `(module, token)` for exactly this reason and resolves visibility by walking the importing
  module's `imports`/`exports` before falling back to global modules; Angular's injector tree
  solves the same problem by nesting injectors instead. The nesting approach was rejected here
  because Awilix's scope chain is already spent on lifetimes — a scope per boundary and a scope
  per request would need two orthogonal chains and Awilix has one. The `(boundary, token)` key
  keeps the engine one-dimensional and puts the second dimension in our lookup, where it is
  testable without the engine.
- **`fast-check` is still absent** from every catalog and every member; spec 002's Open
  Question 4 owns that decision and this design inherits it rather than re-deciding. The
  property tables below name generators on the assumption it lands; without it every property
  degrades to a table-driven case over a fixed domain, which is weaker and still runs.

## Applicable Standards

Referenced, not restated. Each row names what the standard governs _in this change_ and what
fails when it is broken.

| Standard                                                              | Governs here                                                                                                                   | Enforced by                                                                                    |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`                  | Awilix behind an adapter in exactly one file; the lifetime mapping; a second adapter needs an ADR                              | Properties 23, 24 · case `lifetime-mapping` · the `STRUCT_ENGINE_CONFINEMENT` check (OQ 5)     |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`             | the container is reached through a module, never directly — the Root Boundary reading, and why the Engine Port is not exported | review · Property 2                                                                            |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                         | `container` owns resolution, scopes and disposal; composition and lifecycle are `application`'s                                | review                                                                                         |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`           | platform archetype — subject folders under `src/`, never the four layers, no `presentation/`                                   | `pnpm validate` `PRESENTATION_WITHOUT_LAYERS` · `UNKNOWN_SRC_LAYER`                            |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`         | one export per file, `<kebab-symbol>.<kind>.ts`, explicit barrels                                                              | `pnpm validate` `STRUCT_*` — **only once `packages/os/container` joins `STRUCT_SCOPE`** (OQ 5) |
| `apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md` | the five-field file contract block; TSDoc on every top-level export                                                            | `pnpm validate` → `doc-standard.mjs`, whose `ENFORCED_SCOPES` is `["packages/os"]`             |
| `apps/academorix/docs/src/adr/0032-import-specifier-style.md`                    | relative specifiers carry no extension and no trailing `/index`                                                                | `pnpm imports:check`                                                                           |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                       | every test in `__tests__/` inside the folder it tests                                                                          | no repository check exists — Property 27's in-member test                                      |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                    | one root entry point; a curated barrel; the Engine Port stays off it                                                           | review · Property 26                                                                           |
| `apps/academorix/docs/src/adr/0021-tier-dependency-direction.md`                 | `tier:lib` may depend on `tier:lib` and `tier:config`, never on a service or an app                                            | `turbo.jsonc` `boundaries`                                                                     |
| `apps/academorix/docs/src/adr/0008-per-member-changelog-and-licence.md`          | the member carries its own `CHANGELOG.md` and `LICENSE`                                                                        | `pnpm validate` `MISSING_CHANGELOG` / `MISSING_LICENSE`                                        |
| `.agents/rules/versions.md`                                           | `awilix` enters by catalog reference, never a literal range                                                                    | `pnpm validate` `LITERAL_VERSION` / `CATALOG_ENTRY_MISSING` · Property 25                      |
| `.agents/rules/task-vocabulary.md`                                    | the seven script names                                                                                                         | `pnpm validate` `TASK_VOCABULARY` — **extras rejected, absences unchecked**                    |
| `.agents/rules/workspace-layout.md`                                   | `packages/os/<name>` ⇒ `@stackra/*`, `tier:lib`, no product literal                                                            | `pnpm validate` tier-tag check · review                                                        |

**Unenforced standards are a finding, not a footnote.** Four rows above name a gap rather than
a check, and all four are mechanically checkable:

1. ADR-0010's checks skip this member entirely (`STRUCT_SCOPE`). One-line fix, Open Question 5.
2. Criterion 9.4 requires the gate to name a file that imports the engine outside the adapter.
   **No such check exists.** It is not a variant of an existing one either — Open Question 5
   names `STRUCT_ENGINE_CONFINEMENT` and its predicate.
3. ADR-0034 has no enforcement anywhere in `tools/`; nothing greps for `__tests__`.
4. `TASK_VOCABULARY` rejects a script name outside the seven but never checks all seven are
   present, so criterion 10.2 is enforced in one direction only.

## Glossary

Inherits every term from `requirements.md` and contradicts none, and inherits spec 002's
design vocabulary verbatim: a **Provider Definition** is `{ structure, implementation }`, its
Structural Half carries exactly `token`, `kind`, `inject`, `scope`, `durable`, `aliasOf`, an
**Injection Ref** is `Token<T> | Type<T> | Abstract<T>`, and **Token Identity** is `String(ref)`
for a Token or `ref.name` for a class, derived only by `resolveTokenIdentity`. Since the
amendment above, `inject` holds one **Injection Entry** per position —
`{ token: string | null; optional: boolean }`, ADR-0009 Decision 4's element shape — where
`token: null` marks a position whose identity is unknowable at definition time and `optional:
true` marks one that resolution may satisfy by absence. Terms this design adds:

| Term                          | Definition                                                                                                                                                                                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Container Runtime             | As `requirements.md` defines it; in this document, the set of subjects this spec adds to `packages/os/container` — `boundary/`, `plan/`, `runtime/`, `engine/`, `deferred/` and the resolution half of `errors/`.                                       |
| Engine Port                   | `IResolutionEngine`, the five-operation internal interface the Container Runtime calls. Declared by this member, named by no exported type, and not on the Public Entry Point.                                                                          |
| Engine Adapter                | `createAwilixEngine()`, the one function — and the one file — that imports the Third-Party Resolution Engine. Its return type is the Engine Port.                                                                                                       |
| Bare Engine                   | A test-only implementation of the Engine Port over two `Map`s, supplying registration, resolution, lifetime caching and a scope chain and nothing else. The instrument by which criterion 9.6 is checked.                                               |
| Engine Conformance Suite      | The shared test factory both the Engine Adapter and the Bare Engine are run through. It is the written form of everything this design assumes about an engine.                                                                                          |
| Boundary Record               | One Resolution Boundary, normalised: its name, its ordered registrations, its resolved import list, its Export Set as identity strings, and its Globally Visible Boundary flag.                                                                         |
| Root Boundary                 | The synthetic Boundary Record a request carries when it originates from the Root Resolver or a Child Scope directly. It declares nothing and imports every Boundary Record, so it sees every Export Set and no boundary's private tokens.               |
| Registration Key              | `"<boundary name>#<Token Identity>"`. The only string the Engine Port ever sees, and the reason a flat engine registry can express boundary visibility.                                                                                                 |
| Resolution Plan               | The validated, frozen output of `createRootResolver`'s creation phase: every Boundary Record, every registration keyed, and the assertion that the graph has no missing dependency, no unsatisfiable export and no undeferred cycle.                    |
| Visible Source                | The function `(requesting boundary, Token Identity) → Boundary Record \| none`, and the single site where Requirement 8 is decided.                                                                                                                     |
| Resolution Path               | The ordered list of `(boundary, Token Identity)` frames traversed by one in-flight resolution. Passed as an argument, never held as state, so two concurrent resolutions cannot contaminate one another's chain.                                        |
| Construction Ledger           | A resolver's append-only record of the cached instances it constructed, in construction-completion order, each with the Disposer its definition supplied.                                                                                               |
| Construction-completion Order | The order in which constructions finish, as opposed to the order in which they start. Total under concurrency, and the order disposal reverses.                                                                                                         |
| Injection Marker              | A value an author may place in an Injection List in place of an Injection Ref: `optional(ref)` or `forwardRef(() => ref)`. Not a Binding Kind; it modifies one position of one Injection List, by setting one field of that position's Injection Entry. |
| Creation Defect               | A defect detectable from the Provider Definitions alone, rejected by `createRootResolver` before any instance exists. Enumerated in Error Handling.                                                                                                     |
| Resolution Defect             | A defect detectable only when a Token is requested, rejected by the resolution that hit it.                                                                                                                                                             |
| Open · Disposing · Disposed   | The three states of a resolver. Requests are answered only in Open; `dispose()` moves through Disposing to Disposed; Disposed is terminal.                                                                                                              |

## Architecture

Everything this spec builds lands in `packages/os/container` beside spec 002's `definition/`,
`identity/`, `structure/` and `errors/`. That placement is ADR-0007's (`container` owns
"provider graph, resolution, scopes, disposal") and spec 002's design already argued the
alternative down: a definition and the one thing that reads it share a vocabulary and a release
cadence, and the seam the plan predicts is between two _readers_, at Rung 3, not between
writing and first reading.

Five new subject folders, and the direction between them is one-way. `engine/` declares the
Engine Port and holds the one file that imports Awilix. `boundary/` builds the partitioned
registry and answers visibility; it knows about Provider Definitions and nothing about
resolution. `plan/` validates a boundary set and produces the frozen Resolution Plan; it reads
`boundary/` and reports through `errors/`. `runtime/` is the only subject that touches the
Engine Port: it owns the resolvers, the Resolution Path, the Construction Ledger and disposal.
`deferred/` holds the two Injection Markers and the predicate that recognises them, and is read
by `plan/`, `runtime/` and — so that a marker becomes an Injection Entry at definition time —
by spec 002's `definition/`.

```mermaid
graph TD
    subgraph app["@stackra/application — spec 004, not this spec"]
        HOST["Host · Module Graph · lifecycle orchestration"]
    end
    subgraph cn["@stackra/container — packages/os/container"]
        DEF["definition/ · identity/ · structure/<br/>spec 002 — ProviderDefinition"]
        DEFER["deferred/<br/>forwardRef · optional · isForwardReference"]
        BND["boundary/<br/>BoundaryRecord · visibleSource · registrationKey"]
        PLAN["plan/<br/>validatePlan · detectCycles · ResolutionPlan"]
        RT["runtime/<br/>createRootResolver · ContainerRuntime<br/>ConstructionLedger · resolveNode"]
        ENG["engine/<br/>IResolutionEngine (port)"]
        AWX["engine/create-awilix-engine.ts<br/>THE ONE FILE THAT IMPORTS awilix"]
        ERR["errors/<br/>ResolutionError tree"]
    end
    CT["@stackra/contracts<br/>IContainerResolver · IRequestContext · Scope · Token · ForwardReference"]
    AW(["awilix — registration · cache · scope chain"])
    HOST -->|"builds boundaries, calls createRootResolver"| RT
    RT --> PLAN
    RT --> ENG
    RT --> ERR
    PLAN --> BND
    PLAN --> DEFER
    PLAN --> ERR
    BND --> DEF
    BND --> ERR
    RT --> DEFER
    ENG -.->|"implemented by"| AWX
    AWX --> AW
    RT --> CT
    DEF --> CT
```

One resolution, end to end, is the mechanism worth showing: the boundary lookup happens
before the engine is touched, the cache check happens before dependencies are resolved so a
Transient dependency is not constructed for a cached parent, and the ledger entry is appended
after construction completes rather than before it starts.

```mermaid
sequenceDiagram
    participant C as Caller
    participant S as Child Scope
    participant V as visibleSource
    participant E as Engine Port
    participant F as Definition implementation
    participant L as Construction Ledger
    C->>S: resolve(HANDLER)
    S->>S: state is Open? else ResolverDisposedError
    S->>S: seeded in this scope or an ancestor? else continue
    S->>V: visibleSource(Root Boundary, Handler)
    V-->>S: Boundary Record http · key http#Handler
    S->>E: isCached(http#Handler)
    E-->>S: false
    S->>S: key on the Resolution Path? else CircularDependencyError(chain)
    loop each Injection List position, ascending
        S->>S: resolve position i, path extended by http#Handler
    end
    S->>E: resolve(http#Handler) with arguments staged
    E->>F: construct(...arguments)
    F-->>E: instance
    E-->>S: instance, cached by lifetime
    S->>L: append { key, instance, dispose }
    S-->>C: instance
```

A resolver's own life is three states, and the two transitions that matter are both one-way.

```mermaid
stateDiagram-v2
    [*] --> Open: createRootResolver / createScope returns
    Open --> Open: get · resolve · find · createScope · view
    Open --> Disposing: dispose()
    Disposing --> Disposing: disposers run, reverse order, one at a time
    Disposing --> Disposed: ledger exhausted
    Disposed --> Disposed: dispose() again — no disposer invoked
    Disposed --> [*]
    note right of Disposing
        A request arriving here is refused
        with ResolverDisposedError, as in Disposed.
    end note
```

### Dependency direction

- `@stackra/container` → `@stackra/contracts`, and → `awilix`. Nothing is added to contracts
  by this spec. The tier rule (`tier:lib` may not depend on a service or an app) is enforced by
  `turbo.jsonc` `boundaries`; there is no reverse import to write.
- Inside the member: `runtime/` → `plan/` → `boundary/` → `definition/` (spec 002) →
  `contracts`. `deferred/` is read by `plan/`, `runtime/` and `definition/` and reads only
  `contracts` and `errors/`. `errors/` imports nothing local. `engine/` is read only by
  `runtime/`, and reads nothing local except `contracts`' `Scope`. No cycle, and the direction
  is checkable by reading six barrels.
- **`awilix` appears in `src/engine/create-awilix-engine.ts` and nowhere else** (criterion 9.3).
  The confinement is structural, not merely conventional: that file exports one symbol, a
  factory whose declared return type is `IResolutionEngine`, so no Awilix type can reach a
  caller even by inference (criterion 9.2).
- The Engine Port is **not** on the Public Entry Point. ADR-0009 §2 requires an ADR before a
  second adapter exists, so exporting the port before that ADR would publish an extension point
  the ADR says is closed. Tests reach it by relative import inside the member.
- Nothing here imports a product package, an app, or a service, and no file holds a product or
  brand literal (`.agents/rules/workspace-layout.md`).

## Components

### Container Runtime

**Responsibility:** turn a set of Resolution Boundaries into a Root Resolver, and answer every
resolution, scope creation and disposal against it.

**Location:** `packages/os/container/src/runtime/`. It is the only subject that holds the
Engine Port, because it is the only one that constructs anything.

**Folder structure:** the member as it stands after this spec. Files spec 002 creates are shown
without annotation; **bold-marked** lines are this spec's.

```
packages/os/container/
├── src/
│   ├── definition/                                  spec 002 — structurally unchanged
│   │   ├── injection-entry.interface.ts             spec 002 — `{ token, optional }`, unchanged here
│   │   ├── definition-structure.interface.ts        unchanged — six fields; the markers write entry fields
│   │   ├── definition-implementation.interface.ts   ← `deferred` added (runtime half; see the Amendment)
│   │   └── … (as spec 002's design lists)
│   ├── identity/                                    spec 002 — unchanged
│   ├── structure/                                   spec 002 — unchanged
│   ├── deferred/                                                                    ← NEW
│   │   ├── forward-ref.ts                           forwardRef<T>(read) → ForwardReference<T>
│   │   ├── optional.ts                              optional<T>(ref) → OptionalFactoryDependency<T>
│   │   ├── is-forward-reference.ts                  predicate over an unknown value
│   │   ├── is-optional-dependency.ts                predicate over an unknown value
│   │   ├── __tests__/
│   │   │   ├── forward-ref.test.ts
│   │   │   ├── optional.test.ts
│   │   │   └── markers.test-d.ts                    type-level: a marker keeps its Ref's type
│   │   └── index.ts
│   ├── boundary/                                                                    ← NEW
│   │   ├── resolution-boundary.interface.ts         ResolutionBoundary — the seam spec 004 fills
│   │   ├── boundary-import.type.ts                  BoundaryImport
│   │   ├── boundary-record.interface.ts             BoundaryRecord — normalised, internal
│   │   ├── registration.interface.ts                Registration — one keyed definition
│   │   ├── build-boundary-records.ts                normalise + dereference import forwardRefs
│   │   ├── registration-key.ts                      registrationKey(boundary, identity)
│   │   ├── visible-source.ts                        visibleSource(from, identity) → BoundaryRecord | undefined
│   │   ├── export-source.ts                         exportSource(boundary, identity) — follows re-exports
│   │   ├── root-boundary.ts                         the synthetic Root Boundary Record
│   │   ├── __tests__/
│   │   │   ├── visible-source.test.ts               Requirement 8's lookup, without a runtime
│   │   │   ├── export-source.test.ts                re-export chains, and their cycles
│   │   │   ├── build-boundary-records.test.ts       precedence (1.2) and import deref (7.4)
│   │   │   └── registration-key.test.ts
│   │   └── index.ts
│   ├── plan/                                                                        ← NEW
│   │   ├── resolution-plan.interface.ts             ResolutionPlan — frozen, validated
│   │   ├── build-plan.ts                            records → validate → frozen plan
│   │   ├── assert-tokens-present.ts                 criterion 1.5
│   │   ├── assert-exports-satisfiable.ts            criterion 8.7
│   │   ├── assert-dependencies-visible.ts           criteria 1.3, 1.4
│   │   ├── detect-cycles.ts                         criterion 6.3 — DFS, skips deferred edges
│   │   ├── dependency-chain.interface.ts            DependencyChain — the reported cycle
│   │   ├── __tests__/
│   │   │   ├── build-plan.test.ts
│   │   │   ├── detect-cycles.test.ts                chain shape and determinism
│   │   │   └── assert-dependencies-visible.test.ts
│   │   └── index.ts
│   ├── runtime/                                                                     ← NEW
│   │   ├── create-root-resolver.ts                  createRootResolver — the public entry
│   │   ├── root-resolver.interface.ts               IRootResolver
│   │   ├── child-scope.interface.ts                 IChildScope
│   │   ├── root-resolver-options.interface.ts       RootResolverOptions
│   │   ├── seeded-value.type.ts                     SeededValue
│   │   ├── container-runtime.class.ts               ContainerRuntime — one class, root and scope
│   │   ├── resolution-frame.interface.ts            ResolutionFrame
│   │   ├── resolve-node.ts                          the recursion; takes the path as a parameter
│   │   ├── construction-ledger.class.ts             ConstructionLedger
│   │   ├── run-disposal.ts                          reverse order, sequential, continue-on-error
│   │   ├── scope-id.ts                              nextScopeId(rootId, counter)
│   │   ├── __tests__/
│   │   │   ├── registration.test.ts                 Requirement 1
│   │   │   ├── resolution.test.ts                   Requirement 2
│   │   │   ├── lifetimes.test.ts                    Requirement 3
│   │   │   ├── scopes.test.ts                       Requirement 4
│   │   │   ├── disposal.test.ts                     Requirement 5
│   │   │   ├── circular.test.ts                     Requirement 6
│   │   │   ├── deferred.test.ts                     Requirement 7
│   │   │   ├── visibility.test.ts                   Requirement 8
│   │   │   ├── behaviour-suite.ts                   the R6+R7+R8 cases, as a factory over an engine
│   │   │   ├── not-delegated.test.ts                criterion 9.6 — runs behaviour-suite on the Bare Engine
│   │   │   └── concurrency.test.ts                  Properties 8, 9, 16 under interleaving
│   │   └── index.ts
│   ├── engine/                                                                      ← NEW
│   │   ├── resolution-engine.interface.ts           IResolutionEngine — the port, unexported
│   │   ├── engine-registration.interface.ts         EngineRegistration
│   │   ├── create-awilix-engine.ts                  ← THE ONLY FILE IMPORTING awilix
│   │   ├── __tests__/
│   │   │   ├── engine-conformance.ts                the shared suite, as a factory
│   │   │   ├── map-engine.fixture.ts                the Bare Engine — test-only, never exported
│   │   │   ├── awilix-engine.test.ts                conformance, against the adapter
│   │   │   └── map-engine.test.ts                   conformance, against the Bare Engine
│   │   └── index.ts                                 re-exports the port for in-member use only
│   ├── errors/                                      spec 002's folder, extended
│   │   ├── definition.error.ts                      spec 002
│   │   ├── … spec 002's seven …
│   │   ├── resolution.error.ts                      abstract ResolutionError                ← NEW
│   │   ├── untokened-definition.error.ts            1.5                                     ← NEW
│   │   ├── unresolved-dependency.error.ts           1.3                                     ← NEW
│   │   ├── unsatisfiable-export.error.ts            8.7                                     ← NEW
│   │   ├── unregistered-token.error.ts              2.2, 4.3, 4.4                           ← NEW
│   │   ├── token-not-visible.error.ts               8.2, 8.6                                ← NEW
│   │   ├── circular-dependency.error.ts             6.1–6.5                                 ← NEW
│   │   ├── asynchronous-provider.error.ts           2.5                                     ← NEW
│   │   ├── request-scope-required.error.ts          3.5                                     ← NEW
│   │   ├── resolver-disposed.error.ts               5.6, 5.8                                ← NEW
│   │   ├── duplicate-seed.error.ts                  4.7                                     ← NEW
│   │   ├── deferred-reference.error.ts              7.3, 7.5                                ← NEW
│   │   ├── disposal-failed.error.ts                 5.5                                     ← NEW
│   │   ├── __tests__/
│   │   │   └── resolution.error.test.ts             code uniqueness across both trees
│   │   └── index.ts
│   ├── __tests__/
│   │   ├── entry-point.test.ts                      the Public Entry Point's symbol set
│   │   ├── engine-confinement.test.ts               criteria 9.2, 9.3 — walks src/
│   │   ├── member-conformance.test.ts               criteria 10.1, 10.2, 10.3, 10.4, 11.4
│   │   └── test-placement.test.ts                   criterion 10.5 — walks src/
│   └── index.ts                                     ← the Public Entry Point
├── package.json                                     + "awilix": "catalog:" (OQ 3)
├── tsconfig.json · turbo.jsonc · vitest.config.ts · manifest.json
└── AGENTS.md · README.md · CHANGELOG.md · LICENSE
```

**Interface:**

```typescript
/**
 * One partition of the registry: a named set of Provider Definitions, the boundaries it may
 * see, the subset of its own Tokens it lets others see, and whether it is globally visible.
 *
 * This is the seam with the Application Package. Spec 004's `defineModule` produces values of
 * this shape; this member never asks where one came from, and declares no authoring surface
 * for it beyond the shape itself.
 */
export interface ResolutionBoundary {
  /** Identifies the boundary in a Registration Key and in every error message. */
  readonly name: string;
  /** In supplied order. Where two declare one Token, the later one answers (criterion 1.2). */
  readonly providers: readonly ProviderDefinition[];
  /** Boundaries whose Export Sets this one may resolve. A Deferred Reference is permitted. */
  readonly imports?: readonly BoundaryImport[];
  /** The Tokens an importing boundary may resolve. Absent means nothing is exported. */
  readonly exports?: readonly InjectionRef[];
  /** When true, this boundary's Export Set is visible without an import (criterion 8.4). */
  readonly global?: boolean;
}

/** An import, either directly or deferred so two boundaries may name one another. */
export type BoundaryImport = ResolutionBoundary | ForwardReference<ResolutionBoundary>;

/** A Token paired with the value it resolves to inside one Child Scope. */
export type SeededValue<T = unknown> = readonly [token: InjectionRef<T>, value: T];

/** What `createRootResolver` accepts when the caller has more than one boundary. */
export interface RootResolverOptions {
  readonly boundaries: readonly ResolutionBoundary[];
  /** Prefix for every Child Scope identifier this resolver issues. Defaults to `"root"`. */
  readonly id?: string;
}

/**
 * Build a Root Resolver from Provider Definitions, validating the whole graph before
 * returning. Nothing is constructed here: a Provider Definition's implementation is called on
 * first resolution, never at creation.
 *
 * A bare array is one implicit boundary named `"default"` exporting every Token it declares,
 * which is what makes a single-boundary program resolve from the root without ceremony.
 *
 * @param input - the Provider Definitions, or the boundaries and options
 * @returns an open Root Resolver
 * @throws {UntokenedDefinitionError} When a Provider Definition carries no Token Identity.
 * @throws {UnresolvedDependencyError} When a required dependency has no Visible Source.
 * @throws {UnsatisfiableExportError} When a boundary exports a Token it neither declares nor imports.
 * @throws {CircularDependencyError} When the graph holds a cycle no Deferred Reference interrupts.
 */
export function createRootResolver(
  input: readonly ProviderDefinition[] | RootResolverOptions,
): IRootResolver;

/**
 * A resolver built directly from Provider Definitions.
 *
 * Its own requests originate from the Root Boundary, so it resolves every boundary's Export
 * Set and no boundary's private Tokens — `view` is how a caller asks from somewhere else.
 */
export interface IRootResolver extends IContainerResolver {
  /** This resolver's identifier; the prefix of every Child Scope identifier it issues. */
  readonly id: string;
  /**
   * The resolution surface as seen from one Resolution Boundary.
   *
   * @param boundary - the boundary name a request is to originate from
   * @throws {UnknownBoundaryError} When no boundary of that name is registered.
   */
  view(boundary: string): IContainerResolver;
  /**
   * Derive a Child Scope carrying its own Request Lifetime cache and its own Seeded Values.
   *
   * @param seeds - Tokens paired with the values they resolve to inside the scope
   * @throws {DuplicateSeedError} When one Token Identity is seeded twice.
   * @throws {ResolverDisposedError} When this resolver has been disposed.
   */
  createScope(seeds?: readonly SeededValue[]): IChildScope;
  /**
   * Invoke the Disposer of every cached instance this resolver constructed, in the reverse of
   * Construction-completion Order, one at a time, and move to Disposed.
   *
   * @returns a promise that settles when every Disposer has settled
   * @throws {DisposalFailedError} When one or more Disposers threw or rejected; every other
   * Disposer has still been invoked by the time it rejects.
   */
  dispose(): Promise<void>;
}

/**
 * A resolver derived from a Root Resolver or from another Child Scope.
 *
 * Extends the request-scoped surface the Contracts Package declares, so its `id` is the
 * identifier Requirement 4.6 requires and a consumer may hold it as an `IRequestContext`.
 */
export interface IChildScope extends IRequestContext {
  readonly id: string;
  view(boundary: string): IContainerResolver;
  createScope(seeds?: readonly SeededValue[]): IChildScope;
  dispose(): Promise<void>;
}
```

The two Injection Markers, which are the authoring surface for Requirements 1.4 and 7:

```typescript
/**
 * Defer reading a dependency until it is first resolved.
 *
 * The function is not called by `createRootResolver` (criterion 7.1): it is called once, on
 * the first resolution of the dependency that declares it, and the Token Identity it yields is
 * recorded for that resolver's lifetime.
 *
 * A Deferred Reference defers **identity, not construction**. It repairs the case where a
 * Token is `undefined` at module-evaluation time because two modules import one another; it
 * does not make a genuine construction cycle constructible, and one still fails with a
 * Circular Dependency Chain.
 *
 * In the Structural Half the position it occupies is the Injection Entry
 * `{ token: null, optional: false }`; the thunk itself is recorded in the Implementation Half,
 * in `deferred`, because a function has no Serializable Representation.
 *
 * @param read - called once, later, to yield the Injection Ref
 */
export function forwardRef<T>(read: () => T): ForwardReference<T>;

/**
 * Mark one Injection List position as satisfiable by absence.
 *
 * When no Provider Definition visible to the declaring definition declares the Token, the
 * Root Resolver is still created and the implementation receives `undefined` at that position
 * (criterion 1.4).
 *
 * In the Structural Half the position it occupies is the Injection Entry
 * `{ token: "<identity>", optional: true }` — the flag sits on the entry it qualifies, per
 * ADR-0009 Decision 4, not in a parallel list of indices.
 *
 * @param ref - the dependency that may be absent
 */
export function optional<T>(ref: InjectionRef<T>): OptionalFactoryDependency<T>;
```

Worked example — the two markers and a scope, which is the only part of the surface whose
intended use is not obvious from a signature:

```typescript
import {
  createRootResolver,
  defineFactory,
  defineClass,
  defineValue,
  forwardRef,
  optional,
  defineToken,
  Scope,
} from "@stackra/container";

const REQUEST = defineToken<Request>("Request");
const TRACER = defineToken<Tracer>("Tracer");

const core = {
  name: "core",
  global: true,
  providers: [
    defineFactory(DB, { inject: [CONFIG], useFactory: connect, dispose: (d) => d.end() }),
  ],
  exports: [DB],
};

const http = {
  name: "http",
  imports: [core],
  providers: [
    // `optional` — no Tracer provider anywhere is not an error; the handler gets undefined.
    // `forwardRef` — ROUTER lives in a module that imports this one back.
    defineClass(Handler, { inject: [DB, optional(TRACER), forwardRef(() => ROUTER)] }),
    defineClass(Session, { inject: [REQUEST], scope: Scope.REQUEST }),
  ],
  exports: [Handler],
};

const root = createRootResolver({ boundaries: [core, http] });

// One unit of work: a scope, a seed, and disposal that cannot be skipped.
const scope = root.createScope([[REQUEST, incoming]]);
try {
  return await scope.view("http").find(Handler);
} finally {
  await scope.dispose(); // Session's Disposer runs; DB's does not — DB is the root's
}
```

**Behaviour:**

Creation is a pipeline with no side effect until its last step, so any failure leaves nothing
behind:

```
function createRootResolver(input):
    boundaries = input is an array ? [implicit "default" boundary exporting every token]
                                   : input.boundaries
    records    = buildBoundaryRecords(boundaries)      # dereferences import forwardRefs — 7.4
    assertTokensPresent(records)                       # 1.5 — names boundary and position
    assertExportsSatisfiable(records)                  # 8.7 — exportSource must find a source
    assertDependenciesVisible(records)                 # 1.3 — skips optional and deferred positions
    detectCycles(records)                              # 6.3 — skips deferred edges
    plan   = freeze({ records, byKey, rootBoundary })
    engine = createAwilixEngine()
    for each record, for each registration in it:
        engine.register(key(record.name, registration.identity),
                        { lifetime: registration.scope, construct: constructorFor(registration) })
    return new ContainerRuntime(plan, engine, /* parent */ undefined, /* seeds */ empty)
```

`buildBoundaryRecords` is where criterion 1.2 is decided: registrations are collected in
supplied order into a map keyed by Token Identity, so a later definition replaces an earlier
one and the map holds one entry per identity per boundary. The replaced definition is not
retained; a duplicate is a silent override, per Requirements Assumption 3.

Resolution is one recursive function, and the parameter list is the design:

```
function resolveNode(runtime, fromBoundary, identity, path, mode):
    if runtime.state is not Open:                       throw ResolverDisposedError(identity)
    if identity is seeded in runtime or an ancestor:    return that seeded value        # 4.2, 4.5
    source = visibleSource(fromBoundary, identity)
    if source is none:
        if mode.optional:                               return undefined                # 2.3
        if some boundary declares identity:             throw TokenNotVisibleError(...)  # 8.2
        else:                                           throw UnregisteredTokenError(...)# 2.2
    key = registrationKey(source.name, identity)
    if engine.isCached(key):                            return engine.resolve(key)       # no dep work
    if key is on path:                                  throw CircularDependencyError(chainFrom(path, key))
    definition = plan.byKey[key]
    if definition.scope is REQUEST and runtime is the root:
                                                        throw RequestScopeRequiredError(identity)
    arguments = []
    for i, entry in definition.inject:                  # entry is { token, optional }
        depIdentity = entry.token is null ? identityOfDeferred(definition, i)            # 7.2, 7.3, 7.5
                                          : entry.token
        arguments[i] = resolveNode(runtime, source, depIdentity,
                                   path + [(source.name, identity)],
                                   { optional: entry.optional })
    if mode is synchronous and any argument is a thenable:
                                                        throw AsynchronousProviderError(that dependency)
    if mode is asynchronous:                            arguments = await all arguments
    stage arguments for key                             # read by the registration's construct()
    instance = engine.resolve(key)                      # engine caches per lifetime — 3.1, 3.3, 3.4, 3.7
    if instance is a thenable:
        if mode is synchronous:                         throw AsynchronousProviderError(identity)  # 2.5
        instance = await instance                       # 2.4 — the engine caches the promise, so
                                                        # concurrent resolutions share one construction
    if definition.scope is not TRANSIENT:
        ledger.append({ key, instance, dispose: definition.dispose })                     # 5.1, 5.2
    return instance
```

Four details in that body carry weight and are easy to lose:

- **The cache check precedes dependency resolution.** Resolving dependencies first and letting
  the engine discard them would construct a fresh Transient instance for every request for a
  cached parent — observable through a construction counter, and a violation of 3.2's
  arithmetic.
- **The path is a parameter.** Two concurrent resolutions must not share a stack; a
  module-scoped "current path" would be correct only until the first `await`, and
  `AsyncLocalStorage` is a Node API that Requirement 11's portability forbids. Passing the path
  is what makes Property 19's determinism hold under interleaving.
- **Arguments are staged synchronously.** Every dependency is resolved and, in the asynchronous
  mode, awaited _before_ the staging slot is written, and `engine.resolve(key)` is called with
  no `await` between the write and the read. There is therefore no interleaving point at which
  a second resolution could observe another's arguments.
- **A failed construction leaves nothing.** On any throw after `engine.resolve(key)` has begun,
  the key is evicted from the engine cache and no ledger entry is appended. Without it,
  criterion 6.5's "the same chain, in the same order" would be unreachable — the second attempt
  would meet a half-built cache and take a different path.

Disposal, which is entirely ours:

```
function dispose(runtime):
    if runtime.state is Disposed:            return resolved                      # 5.7
    if runtime.state is Disposing:           return the in-flight disposal promise # 5.7 under concurrency
    runtime.state = Disposing
    failures = []
    for entry in reverse(ledger):                                                  # 5.3
        if entry.dispose is absent:          continue
        try:   await entry.dispose(entry.instance)                                 # 5.4
        catch: failures.append({ identity: identityOf(entry.key), cause })         # 5.5
    ledger.clear(); engine.release(); runtime.state = Disposed
    if failures is not empty:                 throw DisposalFailedError(failures)   # 5.5
```

**Failure modes:** the component has no I/O and no network, so every failure is either a
Creation Defect, a Resolution Defect, or a Disposer the caller wrote that throws. The one
external thing it relies on is the Engine Port behaving as the Engine Conformance Suite states;
an engine that fails that suite is a build-time failure, never a runtime symptom.

### Resolution Boundary Registry

**Responsibility:** hold the partitioned registrations and answer, for one requesting boundary
and one Token Identity, which boundary's definition is visible.

**Location:** `packages/os/container/src/boundary/`. Its own subject rather than a helper
inside `runtime/` for one reason that matters: Requirement 8 is decided entirely by two pure
functions over plain records, so it is testable without an engine, without a resolver and
without constructing anything — which is what keeps criterion 9.6 honest.

**Interface:**

```typescript
/** One Provider Definition, keyed, with its dependencies already reduced to identities. */
export interface Registration {
  readonly identity: string;
  readonly key: string;
  readonly scope: Scope;
  readonly definition: ProviderDefinition;
}

/** One Resolution Boundary, normalised: imports dereferenced, exports reduced to identities. */
export interface BoundaryRecord {
  readonly name: string;
  /** One entry per Token Identity — the last Provider Definition supplied for it. */
  readonly registrations: ReadonlyMap<string, Registration>;
  /** Direct imports only. Visibility is never transitive through this list (criterion 8.6). */
  readonly imports: readonly BoundaryRecord[];
  readonly exports: ReadonlySet<string>;
  readonly global: boolean;
}

/**
 * The boundary whose definition answers a request, or `undefined` when none does.
 *
 * Own declarations, then the Export Sets of direct imports, then the Export Sets of Globally
 * Visible Boundaries — in that order, and no further. A Token reachable only through an
 * import's import is not visible (criterion 8.6).
 *
 * @param from - the boundary the request originates from; the Root Boundary for a bare request
 * @param identity - the Token Identity requested
 */
export function visibleSource(from: BoundaryRecord, identity: string): BoundaryRecord | undefined;

/**
 * The boundary that actually declares a Token a given boundary exports, following re-exports.
 *
 * A boundary may export a Token it does not declare, provided it imports a boundary that
 * exports it (criterion 8.7's second clause). This walks that chain, with a visited set, so
 * two boundaries re-exporting each other terminate rather than recurse.
 */
export function exportSource(
  boundary: BoundaryRecord,
  identity: string,
): BoundaryRecord | undefined;

/** The one place a Registration Key is spelled. */
export function registrationKey(boundary: string, identity: string): string;
```

**Behaviour:** `visibleSource` is four lines and every clause of Requirement 8 is one of them.

```
function visibleSource(from, identity):
    if from.registrations has identity:                      return from            # 8.1
    for each imported in from.imports, in declared order:
        if imported.exports has identity:                    return exportSource(imported, identity)  # 8.3
    for each global in plan.globals, in registration order:
        if global.exports has identity:                      return exportSource(global, identity)    # 8.4
    return undefined                                                                # 8.2, 8.6
```

The Root Boundary is the same record shape with an empty `registrations`, `imports` holding
every record in registration order, and an empty `exports`. Every rule above then applies to a
root request unchanged, which is what makes criteria 1.1's and 4.1's "subject to the visibility
rules in Requirement 8" clause mean something rather than nothing. Where two boundaries export
one Token Identity, the Root Boundary resolves through the one registered later — the same
last-wins rule criterion 1.2 fixes within a boundary, applied to the synthetic one. A
boundary-scoped request is unaffected by that tie-break, because a boundary sees only what it
imports.

**Failure modes:** none. Both functions are pure over frozen records; neither allocates, throws
or observes time.

### Resolution Plan Validator

**Responsibility:** reject every defect detectable from the definitions alone, before an
instance exists.

**Location:** `packages/os/container/src/plan/`. Separate from `boundary/` because these are
assertions, not lookups, and separate from `runtime/` because Requirements Assumption 2 makes
eager validation a requirement placed _above_ the engine rather than a property inherited from
it — the engine resolves lazily and would surface all four of these on first use.

**Interface:**

```typescript
/** The ordered sequence of Tokens forming a cycle, with the boundary declaring each. */
export interface DependencyChain {
  /** Begins at the re-entered Token and ends at the same Token (criterion 6.2). */
  readonly frames: readonly ResolutionFrame[];
}

/** One step of a traversal: a Token Identity and the boundary that declares it. */
export interface ResolutionFrame {
  readonly boundary: string;
  readonly identity: string;
}

/**
 * Validate a boundary set and freeze it into a Resolution Plan.
 *
 * @throws {UntokenedDefinitionError} A Provider Definition whose Structural Half holds no
 * non-empty `token`; names the boundary and the position in the supplied set (criterion 1.5).
 * @throws {UnresolvedDependencyError} A required, non-deferred dependency with no Visible
 * Source; names the dependency's identity and the dependent's identity (criterion 1.3).
 * @throws {UnsatisfiableExportError} A boundary exporting a Token no `exportSource` finds;
 * names the identity and the boundary (criterion 8.7).
 * @throws {CircularDependencyError} A cycle in the static graph that no Deferred Reference
 * interrupts; carries the Dependency Chain (criterion 6.3).
 */
export function buildPlan(records: readonly BoundaryRecord[]): ResolutionPlan;
```

**Behaviour:** `detectCycles` is an iterative depth-first search over `(boundary, identity)`
nodes, edges taken from each registration's `inject` list in declared order, **skipping any
position whose Injection Entry has `token: null`** — a deferred position is an edge the static
graph does not have, which is precisely what "a cycle that no Deferred Reference interrupts"
means. A position with `optional: true` is traversed when it has a Visible Source and skipped
when it does not; the two entry fields are read independently, so a position that is both
deferred and optional is skipped for the first reason before the second is consulted.
The traversal order is the declared order at every node and the boundary order as supplied, so
the first cycle found is a function of the input alone; that determinism is what Property 19's
second clause asserts and what criterion 6.5 requires.

```
function detectCycles(records):
    for each node in nodes(records), in registration order:
        walk(node, path = [])
        where walk(n, path):
            if n in path:      throw CircularDependencyError(chain = path.from(n) + [n])
            if n in finished:  return
            for each edge of n, in declared order:      walk(edge, path + [n])
            finished.add(n)
```

**Failure modes:** none beyond the four rejections. The validator reads frozen records and
writes nothing.

### Engine Port and Engine Adapter

**Responsibility:** give the Container Runtime a registration record, per-lifetime caching and
a scope chain — and keep every Awilix symbol inside one function body.

**Location:** `packages/os/container/src/engine/`. `create-awilix-engine.ts` is the file
criterion 9.3 counts.

**Interface:**

```typescript
/**
 * What the Container Runtime needs from a resolution engine, and the whole of it.
 *
 * Five operations. Everything Requirements 6, 7 and 8 describe is absent by design: an engine
 * that offered cycle reporting, deferred references or visibility would still not be asked,
 * because delegating any of the three is what criterion 9.6 makes a test failure.
 *
 * Declared by this member and named by no exported type, so no engine type can reach a
 * consumer (criterion 9.2).
 */
export interface IResolutionEngine {
  /** Record how a Registration Key is built, and under which Lifetime its instance is cached. */
  register(key: string, registration: EngineRegistration): void;
  /** Record a ready value under a key in this engine only — how a Seeded Value is held. */
  registerValue(key: string, value: unknown): void;
  /** Is an instance for this key already cached where its Lifetime says it lives? */
  isCached(key: string): boolean;
  /** The cached instance, or one built by the registration's `construct` and then cached. */
  resolve<T = unknown>(key: string): T;
  /** Drop any cached instance for this key — used when a construction throws. */
  evict(key: string): void;
  /** A child engine inheriting every registration, with its own Request-Lifetime cache. */
  createScope(): IResolutionEngine;
  /** Release this engine's cache. Invokes no Disposer; disposal is the Runtime's. */
  release(): void;
}

/** One registration, as the engine sees it. It carries no dependency information at all. */
export interface EngineRegistration {
  /** The Contracts Package's Lifetime; the adapter maps it, per ADR-0009 §2. */
  readonly lifetime: Scope;
  /** Called by the engine on a cache miss. Takes no arguments: the Runtime staged them. */
  readonly construct: () => unknown;
}

/**
 * The Awilix-backed Engine Port.
 *
 * The only exported symbol in the only file that imports the Third-Party Resolution Engine.
 * Its return type is this member's own interface, so no Awilix type escapes even by
 * inference — which is how criterion 9.2 is made structurally true rather than merely checked.
 */
export function createAwilixEngine(): IResolutionEngine;
```

**Behaviour:** the adapter creates one container with `InjectionMode.CLASSIC` (ADR-0009 §2) and
registers every `EngineRegistration` as a resolver object carrying the mapped lifetime and a
`resolve` that calls `construct()`. `Scope.DEFAULT → SINGLETON`, `Scope.TRANSIENT → TRANSIENT`,
`Scope.REQUEST → SCOPED`, and that mapping table is the whole of criterion 9.5. `createScope()`
wraps the engine's child container in the same closure shape; `isCached` walks the container
chain; `evict` removes the entry the failed construction would otherwise have left; `release`
drops the cache without invoking a disposer, because no disposer is ever registered with the
engine.

No `.disposer()` is registered, no injection mode is exercised, and no engine error is
propagated verbatim: the adapter's job ends at "a cached instance or a freshly constructed
one", and every message a caller reads is one of this member's own.

**Failure modes:** if the engine cannot honour one of the three assumptions the Engine
Conformance Suite states, `awilix-engine.test.ts` fails at build time. The fallback is a
two-level cache held by the adapter, which changes the adapter and nothing above it.

### Resolution Errors

**Responsibility:** give every rejection a stable code, a named offending element, and one
class a caller can branch on.

**Location:** `packages/os/container/src/errors/`, the flat collection spec 002 created —
ADR-0036 Decision 3: a one-line error class gets a file, not a folder.

**Interface:**

```typescript
/**
 * Base for every rejection raised while building a Resolution Plan, resolving a Token, or
 * disposing a resolver.
 *
 * A caller branches on `code`, never on `message`. The prefix is shared with spec 002's
 * `DefinitionError` deliberately: the two trees are disjoint by cause — a definition was
 * malformed, or a resolution failed — and identical by branch surface.
 */
export abstract class ResolutionError extends Error {
  abstract readonly code: `STACKRA_CONTAINER_${string}`;
}

/** A dependency path returned to a Token already on it. */
export class CircularDependencyError extends ResolutionError {
  readonly code = "STACKRA_CONTAINER_CIRCULAR_DEPENDENCY";
  /** Begins and ends with the re-entered Token, one frame per traversal step. */
  readonly chain: DependencyChain;
}
```

The other eleven follow the same shape, each carrying the fields its criterion requires it to
name. The full mapping is the Defect Catalogue in Error Handling.

**Failure modes:** none. Each error formats its message from the fields it carries, so the
message and the fields cannot disagree.

## Data Model

Nothing is persisted; the "model" is the in-memory structure a Root Resolver holds for its
lifetime. Everything in the Resolution Plan is frozen at creation, and the only mutable state
in the system is a resolver's `state`, its Construction Ledger and its engine's caches.

```mermaid
erDiagram
    RESOLUTION_PLAN ||--|{ BOUNDARY_RECORD : "partitions into"
    RESOLUTION_PLAN ||--|| BOUNDARY_RECORD_ROOT : "adds the synthetic"
    BOUNDARY_RECORD ||--o{ REGISTRATION : "declares"
    BOUNDARY_RECORD ||--o{ BOUNDARY_RECORD : "imports"
    REGISTRATION ||--|| PROVIDER_DEFINITION : "carries"
    CONTAINER_RUNTIME ||--|| RESOLUTION_PLAN : "reads"
    CONTAINER_RUNTIME ||--o{ CONTAINER_RUNTIME : "derives child scopes"
    CONTAINER_RUNTIME ||--|| CONSTRUCTION_LEDGER : "owns"
    CONTAINER_RUNTIME ||--o{ SEEDED_VALUE : "holds"
    CONSTRUCTION_LEDGER ||--o{ LEDGER_ENTRY : "appends"
    RESOLUTION_PLAN {
        string rootBoundaryName "always the synthetic Root Boundary"
    }
    BOUNDARY_RECORD {
        string name PK "unique within one plan"
        boolean global "Export Set visible without an import"
    }
    REGISTRATION {
        string key PK "boundary#identity"
        string identity "Token Identity"
        number scope "0 DEFAULT · 1 TRANSIENT · 2 REQUEST"
    }
    CONTAINER_RUNTIME {
        string id PK "root id, or rootId:n for a scope"
        string state "Open · Disposing · Disposed"
    }
    LEDGER_ENTRY {
        number sequence "append index — Construction-completion Order"
        string key "the Registration Key constructed"
    }
    SEEDED_VALUE {
        string identity PK "unique within one scope's seed list"
    }
```

| Field                          | Type                                    | Nullable | Meaning                                                                       | Mutable after write                                                           |
| ------------------------------ | --------------------------------------- | -------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `BoundaryRecord.name`          | `string`                                | no       | Identifies the boundary in a key and in every error message                   | No — frozen; it is half of every Registration Key                             |
| `BoundaryRecord.registrations` | `ReadonlyMap<string,Registration>`      | no       | One entry per Token Identity — the last definition supplied for it            | No — built once during creation, then frozen                                  |
| `BoundaryRecord.imports`       | `readonly BoundaryRecord[]`             | no       | Direct imports only, in declared order                                        | No — Deferred Reference imports are dereferenced once, at creation            |
| `BoundaryRecord.exports`       | `ReadonlySet<string>`                   | no       | The Token Identities an importing boundary may resolve                        | No                                                                            |
| `BoundaryRecord.global`        | `boolean`                               | no       | Whether the Export Set is visible without an import                           | No                                                                            |
| `Registration.key`             | `string`                                | no       | `boundary#identity` — the only string the engine sees                         | No                                                                            |
| `Registration.scope`           | `Scope`                                 | no       | The Lifetime, as the Contracts Package's numeric value                        | No — it selects the engine cache the instance lands in                        |
| `ContainerRuntime.id`          | `string`                                | no       | The resolver's identifier; a scope's satisfies criterion 4.6                  | No — issued once at creation from the root's counter                          |
| `ContainerRuntime.state`       | `"Open" \| "Disposing" \| "Disposed"`   | no       | Whether requests are answered                                                 | **Yes** — the only one-way state machine in the design; never returns to Open |
| `ContainerRuntime.seeds`       | `ReadonlyMap<string, unknown>`          | no       | The Seeded Values of this scope; an ancestor's are reached by walking parents | No — fixed at scope creation, which is why 4.7 rejects a duplicate there      |
| `LedgerEntry.sequence`         | `number`                                | no       | Append index; reversing it is the disposal order                              | No                                                                            |
| `LedgerEntry.instance`         | `unknown`                               | no       | The constructed instance the Disposer receives                                | No — the reference; the object itself is the definition's                     |
| `LedgerEntry.dispose`          | `(i: unknown) => void \| Promise<void>` | yes      | The Disposer the Provider Definition supplied                                 | No — absent means the entry is skipped at disposal                            |

**On what is _not_ in the ledger.** A Transient Lifetime instance is never appended, because
criteria 5.1 and 5.2 name Request-Lifetime instances in a scope and Default-Lifetime instances
in the root and nothing else. The engine does not cache a Transient instance either, so nothing
holds a reference to it once the caller drops it — disposing one would mean disposing an object
the caller still owns, at a moment the caller did not choose. This narrows Property 16's
domain to _cached_ instances, and it is stated here rather than discovered there.

**On a scope derived from a scope.** A Child Scope of a Child Scope gets its own Request
Lifetime cache — instances do not inherit — while Seeded Values _do_ inherit, because criterion
4.5 says a Token seeded in the parent resolves from the child to the parent's value. Seeds
travel down; instances do not.

### Migrations

None. No schema exists and no value produced by this member is written anywhere. The first
migration concern arrives if a Resolution Plan is ever serialized for a second projection,
which the increment ladder places at Rung 2 and this spec deliberately does not anticipate.

## Correctness Properties

Property 1: Registration completeness and last-definition precedence

For every boundary set accepted by `createRootResolver` and every Token Identity declared by at
least one Provider Definition in a boundary B, a request for that Token from B's view returns
the instance produced by the **last** Provider Definition in B's supplied provider list that
declares that identity, and no earlier definition for that identity is ever consulted.

**Validates: Requirements 1.1, 1.2, 2.1, 8.1**

Property 2: Visibility is exactly declaration, direct-import export, and global export

For every pair of a requesting Resolution Boundary R and a Token Identity t in an accepted
boundary set, a non-optional request for t from R returns an instance if and only if `visibleSource(R, t)`
is defined — that is, if and only if R declares t, or a boundary R directly imports lists t in
its Export Set, or a Globally Visible Boundary lists t in its Export Set — and the instance
returned is the one produced by that source boundary's definition. For every pair for which it
is undefined, the request throws: `TokenNotVisibleError` naming t, R and the boundary that
declares t when some boundary declares it, and `UnregisteredTokenError` naming t and R when
none does. In particular, for every chain in which R imports B, B imports C, C exports t and B
does not export t, the request from R throws.

**Validates: Requirements 2.2, 8.2, 8.3, 8.4, 8.6**

Property 3: One instance per declaring boundary

For every Token Identity declared by Provider Definitions in two or more boundaries of one
Root Resolver, and for every pair of those declaring boundaries, a request from each boundary's
own view returns an instance distinct from the other's, and repeated requests from one of them
return that one boundary's instance.

**Validates: Requirements 8.5**

Property 4: Creation rejects every statically detectable defect, and constructs nothing

For every boundary set containing at least one Creation Defect — a Provider Definition with no
Token Identity, a required non-deferred dependency with no Visible Source, an exported Token
with no `exportSource`, or a dependency cycle no Deferred Reference interrupts —
`createRootResolver` throws the catalogued error carrying the elements the Defect Catalogue
assigns it, returns no resolver, and invokes no Provider Definition implementation; and for
every boundary set containing none of those defects, it returns a resolver and still invokes no
implementation.

**Validates: Requirements 1.3, 1.5, 6.3, 8.7**

Property 5: Absence is an answer wherever it was declared to be one

For every Provider Definition whose Structural Half holds `optional: true` in the Injection
Entry at position i, and every boundary set in which that entry's `token` has no Visible Source
from the declaring boundary, `createRootResolver` returns a resolver and the definition's
implementation receives `undefined` at position i; and for every request carrying the optional
flag for a Token Identity with no Visible Source from the requesting boundary, `get` returns
`undefined` and `find` resolves to `undefined`, neither throwing.

**Validates: Requirements 1.4, 2.3**

Property 6: Arguments are the Injection List, positionally and from nowhere else

For every Provider Definition with an Injection List of length n, its implementation is invoked
with exactly n arguments, the argument at each position being the instance resolved for the
Token Identity that position's Injection Entry carries — its `token`, or, where `token` is
`null`, the identity the corresponding Deferred Reference yields — or `undefined` where the
entry's `optional` is `true` and the dependency is absent; derived from the Structural Half's
`inject` list and from no other source — not from constructor arity, not from parameter names,
not from decorator metadata. For n = 0 the implementation is invoked with no arguments.

**Validates: Requirements 2.6, 11.1, 11.3**

Property 7: A promise-returning implementation resolves through exactly one operation

For every Provider Definition whose implementation returns a thenable, `find` resolves to the
value that thenable settles to, and both `get` and `resolve` throw `AsynchronousProviderError`
naming that Token Identity and the asynchronous operation; and for every Provider Definition
whose implementation returns a non-thenable, all three operations return that value. The same
holds when the thenable is returned by a transitive dependency rather than by the requested
Token's own implementation.

**Validates: Requirements 2.4, 2.5**

Property 8: One Default-Lifetime instance per Root Resolver, under any interleaving

For every Token Identity whose visible Provider Definition declares Default Lifetime, and for
every sequence of requests for it — issued from the Root Resolver, from any Child Scope derived
from it at any depth, synchronously or asynchronously, in any interleaving — the definition's
implementation is invoked exactly once and every request in the sequence returns the identical
instance.

**Validates: Requirements 3.1, 3.7**

Property 9: A Transient Lifetime instance is never shared

For every Token Identity whose visible Provider Definition declares Transient Lifetime and
every sequence of n requests for it from any resolvers derived from one Root Resolver, the
implementation is invoked exactly n times and the n returned instances are pairwise distinct.

**Validates: Requirements 3.2**

Property 10: A Request-Lifetime instance belongs to exactly one Child Scope

For every Token Identity whose visible Provider Definition declares Request Lifetime: every
sequence of requests for it from one Child Scope returns one instance and invokes the
implementation once; for every two distinct Child Scopes derived from one Root Resolver, the
instances they return are distinct; and every request for it issued directly from the Root
Resolver throws `RequestScopeRequiredError` naming that Token Identity, constructing nothing.

**Validates: Requirements 3.3, 3.4, 3.5**

Property 11: An omitted Lifetime is the Default Lifetime

For every pair of Provider Definitions identical except that one declares Default Lifetime and
the other declares none, the two produce indistinguishable resolution behaviour under every
sequence of requests from every resolver derived from one Root Resolver.

**Validates: Requirements 3.6**

Property 12: A Child Scope inherits its parent's whole registry

For every Child Scope S derived from a resolver P and every pair of a boundary R and a Token
Identity t such that a request for t from R's view on P returns an instance, a request for t
from R's view on S returns an instance produced by the same Provider Definition.

**Validates: Requirements 4.1**

Property 13: A Seeded Value is reachable exactly within its own scope subtree

For every Child Scope S created with a seed list L and every Token Identity t seeded in L: a
request for t from S returns L's value for t; a request for t from any Child Scope derived
transitively from S returns L's value for t unless that descendant reseeded t, in which case it
returns the descendant's value; and for every resolver that is neither S nor a descendant of S
— including the Root Resolver and every sibling scope — a request for t returns an instance
only if some visible Provider Definition declares t, and otherwise throws
`UnregisteredTokenError` naming t.

**Validates: Requirements 4.2, 4.3, 4.4, 4.5**

Property 14: Child Scope identifiers are unique within one Root Resolver

For every set of Child Scopes derived directly or transitively from one Root Resolver, in any
order and at any depth, their `id` values are pairwise distinct, and each is distinct from the
Root Resolver's own `id`.

**Validates: Requirements 4.6**

Property 15: A seed list names each Token at most once

For every seed list in which two entries carry equal Token Identities, `createScope` throws
`DuplicateSeedError` naming that identity and returns no scope; and for every seed list with
pairwise distinct identities, `createScope` returns a scope.

**Validates: Requirements 4.7**

Property 16: Disposal is a conservative, reverse-ordered, sequential walk of what this resolver built

For every sequence of resolutions against one resolver followed by one `dispose()`: every
instance that resolver cached — its Request-Lifetime instances if it is a Child Scope, its
Default-Lifetime instances if it is the Root Resolver — has its Disposer invoked exactly once;
no instance cached by any other resolver has its Disposer invoked; the invocations occur in the
exact reverse of Construction-completion Order; and for every Disposer returning a promise,
that promise has settled before the next Disposer is invoked.

**Validates: Requirements 5.1, 5.2, 5.3, 5.4**

Property 17: A failing Disposer stops nothing and is named

For every resolver whose cached instances include any non-empty subset whose Disposers throw or
reject, `dispose()` invokes every Disposer exactly once, in the order Property 16 fixes, and
then rejects with `DisposalFailedError` whose named identities are exactly the Token Identities
of that subset.

**Validates: Requirements 5.5**

Property 18: A disposed resolver is inert

For every resolver on which `dispose()` has settled and every subsequent operation on it: `get`,
`resolve` and `find` throw `ResolverDisposedError` naming the requested Token Identity and the
disposed state; `createScope` throws `ResolverDisposedError` naming the disposed state; and
`dispose()` settles without invoking any Disposer. No sequence of subsequent operations returns
the resolver to a state in which a request is answered.

**Validates: Requirements 5.6, 5.7, 5.8**

Property 19: A cycle is reported as the same named chain every time

For every dependency path that returns to a `(boundary, Token Identity)` node already on it —
whether the traversal is `createRootResolver`'s static walk or a resolution's — the operation
throws `CircularDependencyError` whose chain begins with the re-entered Token Identity, lists
each intermediate identity once in traversal order, ends with the re-entered identity again,
and names for each frame the boundary that declares that Token; no instance from the failed
path is cached and no ledger entry is appended; and repeating the same request against the same
resolver throws a chain equal frame for frame and in the same order.

**Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5**

Property 20: A Deferred Reference is read late and read once

For every Provider Definition declaring a dependency through a Deferred Reference — a position
whose Injection Entry holds `token: null`, paired with a thunk in the Implementation Half's
`deferred` list at the same position — the reference's function is uninvoked at every point up
to and including `createRootResolver`'s return; it is invoked on the first resolution that needs
that dependency; the Token Identity it yields is resolved as though it had been written
directly; and across every subsequent resolution of that dependency from that Root Resolver the
function is not invoked again.

**Validates: Requirements 7.1, 7.2**

Property 21: A Deferred Reference's failure names the definition that declared it

For every Deferred Reference whose function throws, the resolution rejects with
`DeferredReferenceError` naming the dependent Provider Definition's Token Identity and carrying
the thrown value as its `cause`; and for every Deferred Reference whose function returns a value
no visible Provider Definition declares, the resolution rejects with `DeferredReferenceError`
naming the dependent Provider Definition's Token Identity and the returned value's description.

**Validates: Requirements 7.3, 7.5**

Property 22: A deferred boundary import closes a boundary cycle

For every pair of Resolution Boundaries each listing the other in its imports where at least
one of the two imports is declared through a Deferred Reference, `createRootResolver` returns a
resolver, and every Token Identity in either boundary's Export Set resolves from the other
boundary's view to the instance its declaring boundary produces.

**Validates: Requirements 7.4**

Property 23: The engine is reachable from one file and named by no exported type

For every source file under the Container Runtime's `src/` other than
`src/engine/create-awilix-engine.ts`, no import specifier in that file names the Third-Party
Resolution Engine; for every declaration exported from the Public Entry Point, no type in its
signature is declared by that engine; and for every source file that violates the first clause,
the Workspace Quality Gate exits non-zero with a diagnostic naming that file's path.

**Validates: Requirements 9.2, 9.3, 9.4**

Property 24: Every behaviour above the adapter survives replacing the adapter

For every implementation of the Engine Port that passes the Engine Conformance Suite, every
test case derived from Requirements 6, 7 and 8 passes with that implementation substituted for
the Engine Adapter — including the Bare Engine, which supplies registration, resolution,
lifetime caching and a scope chain and supplies no cycle reporting, no deferred reference and
no visibility. The resolvers the Container Runtime returns implement the Resolution Contract
the Contracts Package declares, unchanged by the substitution.

**Validates: Requirements 9.1, 9.6**

Property 25: Versions are catalog references

For every entry in the Container Runtime member's `dependencies`, `devDependencies` and
`peerDependencies`, the version specifier is `workspace:*` or a `catalog:` reference naming a
catalog declared in `pnpm-workspace.yaml`; and for every entry that is a literal range, `pnpm
validate` exits non-zero with a diagnostic naming that dependency.

**Validates: Requirements 10.3, 10.7**

Property 26: Every published subpath declares both conditions

For every key of the member manifest's `exports` map, the value declares a `types` condition
and an `import` condition, each resolving to a file that exists, and declares no `require`
condition.

**Validates: Requirements 10.4**

Property 27: Test placement

For every file under the member's `src/` whose name ends `.test.ts`, `.test-d.ts` or
`.fixture.ts`, the file's immediate parent directory is named `__tests__`, and that directory's
parent is the directory holding the source the test exercises.

**Validates: Requirements 10.5**

Property 28: One export per file, and re-export only from a barrel

For every non-barrel source file under the member's `src/` that declares an export, the file
declares exactly one exported symbol and is named by ADR-0010's rule for that symbol; for every
`index.ts`, the file declares no symbol of its own and names every symbol it re-exports; and for
every file violating either, the Workspace Quality Gate exits non-zero with a diagnostic naming
that file.

**Validates: Requirements 10.6**

Property 29: The dependency closure carries no decorator metadata

For every entry in every dependency block of the member's manifest, the entry names neither
`reflect-metadata` nor any other decorator-metadata polyfill; and no source file under `src/`
contains decorator syntax.

**Validates: Requirements 11.4**

### Requirement coverage

| Requirement | Criterion | Classification | Covered by                                        |
| ----------- | --------- | -------------- | ------------------------------------------------- |
| 1           | 1.1       | Universal      | Property 1                                        |
| 1           | 1.2       | Universal      | Property 1                                        |
| 1           | 1.3       | Universal      | Property 4                                        |
| 1           | 1.4       | Universal      | Property 5                                        |
| 1           | 1.5       | Universal      | Property 4                                        |
| 2           | 2.1       | Universal      | Property 1                                        |
| 2           | 2.2       | Universal      | Property 2                                        |
| 2           | 2.3       | Universal      | Property 5                                        |
| 2           | 2.4       | Universal      | Property 7                                        |
| 2           | 2.5       | Universal      | Property 7                                        |
| 2           | 2.6       | Universal      | Property 6                                        |
| 3           | 3.1       | Universal      | Property 8                                        |
| 3           | 3.2       | Universal      | Property 9                                        |
| 3           | 3.3       | Universal      | Property 10                                       |
| 3           | 3.4       | Universal      | Property 10                                       |
| 3           | 3.5       | Universal      | Property 10                                       |
| 3           | 3.6       | Universal      | Property 11                                       |
| 3           | 3.7       | Universal      | Property 8                                        |
| 4           | 4.1       | Universal      | Property 12                                       |
| 4           | 4.2       | Universal      | Property 13                                       |
| 4           | 4.3       | Universal      | Property 13                                       |
| 4           | 4.4       | Universal      | Property 13                                       |
| 4           | 4.5       | Universal      | Property 13                                       |
| 4           | 4.6       | Universal      | Property 14                                       |
| 4           | 4.7       | Universal      | Property 15                                       |
| 5           | 5.1       | Universal      | Property 16                                       |
| 5           | 5.2       | Universal      | Property 16                                       |
| 5           | 5.3       | Universal      | Property 16                                       |
| 5           | 5.4       | Universal      | Property 16                                       |
| 5           | 5.5       | Universal      | Property 17                                       |
| 5           | 5.6       | Universal      | Property 18                                       |
| 5           | 5.7       | Universal      | Property 18                                       |
| 5           | 5.8       | Universal      | Property 18                                       |
| 6           | 6.1       | Universal      | Property 19                                       |
| 6           | 6.2       | Universal      | Property 19                                       |
| 6           | 6.3       | Universal      | Properties 4, 19                                  |
| 6           | 6.4       | Universal      | Property 19                                       |
| 6           | 6.5       | Universal      | Property 19                                       |
| 7           | 7.1       | Universal      | Property 20                                       |
| 7           | 7.2       | Universal      | Property 20                                       |
| 7           | 7.3       | Universal      | Property 21                                       |
| 7           | 7.4       | Universal      | Property 22                                       |
| 7           | 7.5       | Universal      | Property 21                                       |
| 8           | 8.1       | Universal      | Property 1                                        |
| 8           | 8.2       | Universal      | Property 2                                        |
| 8           | 8.3       | Universal      | Property 2                                        |
| 8           | 8.4       | Universal      | Property 2                                        |
| 8           | 8.5       | Universal      | Property 3                                        |
| 8           | 8.6       | Universal      | Property 2                                        |
| 8           | 8.7       | Universal      | Property 4                                        |
| 9           | 9.1       | Universal      | Property 24                                       |
| 9           | 9.2       | Universal      | Property 23                                       |
| 9           | 9.3       | Universal      | Property 23                                       |
| 9           | 9.4       | Universal      | Property 23                                       |
| 9           | 9.5       | Example        | Testing Strategy, case `lifetime-mapping`         |
| 9           | 9.6       | Universal      | Property 24                                       |
| 10          | 10.1      | Example        | Testing Strategy, case `member-placement`         |
| 10          | 10.2      | Example        | Testing Strategy, case `task-vocabulary`          |
| 10          | 10.3      | Universal      | Property 25                                       |
| 10          | 10.4      | Universal      | Property 26                                       |
| 10          | 10.5      | Universal      | Property 27                                       |
| 10          | 10.6      | Universal      | Property 28                                       |
| 10          | 10.7      | Universal      | Property 25                                       |
| 11          | 11.1      | Universal      | Property 6                                        |
| 11          | 11.2      | Example        | Testing Strategy, case `decorator-free-toolchain` |
| 11          | 11.3      | Universal      | Property 6                                        |
| 11          | 11.4      | Universal      | Property 29                                       |

67 criteria, 67 rows, each appearing once.

## Error Handling

Every failure is a rejected operation; there is no I/O, no timeout and no retry anywhere in
this member. The taxonomy is two trees under one code prefix: spec 002's `DefinitionError`
(something was wrong with a definition call) and this spec's `ResolutionError` (something was
wrong with a plan, a resolution, or a disposal).

### Error hierarchy

```mermaid
graph TD
    E["Error"] --> DE["DefinitionError<br/>spec 002 — code: STACKRA_CONTAINER_*"]
    E --> RE["ResolutionError<br/>code: STACKRA_CONTAINER_*"]
    RE --> C1["UntokenedDefinitionError"]
    RE --> C2["UnresolvedDependencyError"]
    RE --> C3["UnsatisfiableExportError"]
    RE --> C4["CircularDependencyError"]
    RE --> R1["UnregisteredTokenError"]
    RE --> R2["TokenNotVisibleError"]
    RE --> R3["AsynchronousProviderError"]
    RE --> R4["RequestScopeRequiredError"]
    RE --> R5["DeferredReferenceError"]
    RE --> S1["ResolverDisposedError"]
    RE --> S2["DuplicateSeedError"]
    RE --> S3["UnknownBoundaryError"]
    RE --> D1["DisposalFailedError"]
```

```typescript
export abstract class ResolutionError extends Error {
  abstract readonly code: `STACKRA_CONTAINER_${string}`;
}
```

The two trees share the `STACKRA_CONTAINER_` prefix and no common ancestor. That is a
deliberate, narrow cost: a caller wanting "any failure from this member" must catch `Error` and
test `code`, which is the documented branch surface anyway. Open Question 7 records the
alternative — a shared `ContainerError` base — and why it is not taken here.

### The Defect Catalogue

Creation Defects — raised by `createRootResolver`, before any instance exists:

| Defect                                                     | Detection                                                  | Error                       | `code` suffix           | Names                                  | Criterion       |
| ---------------------------------------------------------- | ---------------------------------------------------------- | --------------------------- | ----------------------- | -------------------------------------- | --------------- |
| A Provider Definition carries no Token Identity            | `structure.token` absent or empty, during normalisation    | `UntokenedDefinitionError`  | `UNTOKENED_DEFINITION`  | `boundary: string`, `position: number` | 1.5             |
| A required dependency has no Visible Source                | `assertDependenciesVisible`, per registration per position | `UnresolvedDependencyError` | `UNRESOLVED_DEPENDENCY` | `identity`, `dependent`, `boundary`    | 1.3             |
| A boundary exports a Token it neither declares nor imports | `exportSource` returns undefined                           | `UnsatisfiableExportError`  | `UNSATISFIABLE_EXPORT`  | `identity`, `boundary`                 | 8.7             |
| A cycle no Deferred Reference interrupts                   | `detectCycles` re-enters a node on the path                | `CircularDependencyError`   | `CIRCULAR_DEPENDENCY`   | `chain: DependencyChain`               | 6.3             |
| A named boundary does not exist                            | `view(name)` finds no record                               | `UnknownBoundaryError`      | `UNKNOWN_BOUNDARY`      | `boundary: string`                     | — (API hygiene) |

Resolution Defects — raised by the request that hit them:

| Defect                                                    | Detection                                               | Error                       | `code` suffix            | Names                                               | Criterion          |
| --------------------------------------------------------- | ------------------------------------------------------- | --------------------------- | ------------------------ | --------------------------------------------------- | ------------------ |
| No Provider Definition anywhere declares the Token        | `visibleSource` undefined and no boundary declares it   | `UnregisteredTokenError`    | `UNREGISTERED_TOKEN`     | `identity`, `from: string`                          | 2.2, 4.3, 4.4      |
| The Token is declared, but not visible from the requester | `visibleSource` undefined and some boundary declares it | `TokenNotVisibleError`      | `TOKEN_NOT_VISIBLE`      | `identity`, `from`, `declaredBy`                    | 8.2, 8.6           |
| A synchronous request for a promise-producing definition  | the staged construction returned a thenable             | `AsynchronousProviderError` | `ASYNCHRONOUS_PROVIDER`  | `identity`, and the operation that resolves it      | 2.5                |
| A Request-Lifetime Token requested from the Root Resolver | `definition.scope === Scope.REQUEST` and no parent      | `RequestScopeRequiredError` | `REQUEST_SCOPE_REQUIRED` | `identity`                                          | 3.5                |
| A dependency path re-enters a Token already on it         | the Registration Key is on the Resolution Path          | `CircularDependencyError`   | `CIRCULAR_DEPENDENCY`    | `chain: DependencyChain`                            | 6.1, 6.2, 6.4, 6.5 |
| A Deferred Reference threw, or yielded no visible Token   | around and after the deferred invocation                | `DeferredReferenceError`    | `DEFERRED_REFERENCE`     | `dependent`, `returned?: string`, `cause?: unknown` | 7.3, 7.5           |
| A request or a `createScope` on a disposed resolver       | `state !== "Open"` at the entry point                   | `ResolverDisposedError`     | `RESOLVER_DISPOSED`      | `identity?`, `resolverId`                           | 5.6, 5.8           |
| A seed list names one Token twice                         | identity set built during `createScope`                 | `DuplicateSeedError`        | `DUPLICATE_SEED`         | `identity`                                          | 4.7                |
| One or more Disposers threw or rejected                   | collected across the whole reverse walk                 | `DisposalFailedError`       | `DISPOSAL_FAILED`        | `identities: readonly string[]`, `causes`           | 5.5                |

### Decisions

| Failure                                       | Detection                                     | Response                                               | Caller sees                             | Retryable                                      |
| --------------------------------------------- | --------------------------------------------- | ------------------------------------------------------ | --------------------------------------- | ---------------------------------------------- |
| Any Creation Defect                           | the validation pipeline, in its fixed order   | throw before the engine is created; register nothing   | the catalogued `ResolutionError`        | No — the definitions are wrong, not the moment |
| Two Creation Defects in one boundary set      | the fixed pipeline order                      | throw for the earlier stage only                       | one error, deterministically the same   | No                                             |
| Any Resolution Defect                         | inside `resolveNode`, before or after staging | evict the key, append no ledger entry, propagate       | the catalogued `ResolutionError`        | Yes — a later request re-traverses identically |
| A dependency's construction throws            | the recursion propagates                      | evict every key the failed path staged                 | the underlying error, unwrapped         | Yes                                            |
| A Disposer throws or rejects                  | `try` around each ledger entry                | record and continue; reject once, at the end           | `DisposalFailedError` listing every one | No — the resolver is Disposed either way       |
| `dispose()` called twice, the first in flight | `state === "Disposing"`                       | return the in-flight promise; invoke no Disposer again | the same settlement as the first call   | No                                             |
| The engine misbehaves                         | Engine Conformance Suite                      | the member's build fails                               | a failing suite, not a runtime symptom  | No                                             |
| A file outside the adapter imports the engine | `STRUCT_ENGINE_CONFINEMENT` (Open Question 5) | `pnpm validate` exits non-zero                         | the diagnostic and the file path        | No                                             |

**Partial-failure ordering.** There is no distributed transaction and no external side effect
to order; the ordering that matters is internal and there are three.

_Creation_ runs normalise → tokens present → exports satisfiable → dependencies visible →
cycles → freeze → create engine → register. Every step before "create engine" is a pure read,
so any prefix leaves the caller holding exactly what it held before the call. The engine is
created after the last assertion precisely so that a rejected boundary set never produces a
live engine to leak.

_Resolution_ resolves dependencies, then stages arguments, then constructs, then appends to the
ledger. A failure at any point before the append leaves no cached instance (the key is evicted)
and no ledger entry, so the next attempt behaves identically — which is what criterion 6.5
requires and what makes a failed resolution safe to retry. A failure _after_ the append cannot
occur: the append is the last statement before `return`.

_Disposal_ walks the ledger in reverse and never stops early. Any prefix of that walk leaves
the remaining entries still in the ledger and the resolver in `Disposing`, and the walk always
runs to the end before rejecting — so there is no state in which some Disposers have been
skipped and the resolver reports success. What reconciles a Disposer that failed is the Host
Author reading `DisposalFailedError.identities`; nothing retries automatically, because a
Disposer that already ran once must not run twice.

## Testing Strategy

Five levels, all inside the member, all runnable by `vitest run` with no process beyond it.
**Unit** tests cover one function each — `visibleSource` and `exportSource` in particular are
pure over records and carry most of Requirement 8 without a resolver existing.
**Property-based** tests use `fast-check` generators over the domains below (the catalog entry
is spec 002's Open Question 4, inherited here). **Engine-conformance** tests are one factory run
twice, once per Engine Port implementation. **Behavioural** tests are a factory over an engine,
run against the adapter and against the Bare Engine — the second run is criterion 9.6's
instrument. **Member-conformance** tests read the member's own `package.json`, `turbo.jsonc`,
`tsconfig.json` and file tree with `node:fs`.

### Property-based tests

| Property    | Generator / domain                                                                                                            | Assertion                                                                                                                                                            |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Property 1  | random boundaries of 1–8 definitions over a pool of 4 identities, with deliberate duplicates                                  | the resolved instance is the last definition's; earlier factories' counters read 0                                                                                   |
| Property 2  | random boundary graphs of 2–6 nodes with random import edges, export subsets and global flags × every (requester, token) pair | resolution succeeds exactly when `visibleSource` is defined, recomputed independently in the test                                                                    |
| Property 3  | random identity declared in k ≥ 2 boundaries                                                                                  | k pairwise-distinct instances; each boundary's view stable across repeats                                                                                            |
| Property 4  | a well-formed boundary set × the Creation Defect Catalogue, one defect injected per case                                      | the catalogued class and `code`, the named fields, no resolver returned, every factory counter 0                                                                     |
| Property 5  | random definitions with a random subset of entries carrying `optional: true`, × presence/absence of each dependency           | present ⇒ the instance; absent ⇒ `undefined` at that position; `get`/`find` with the flag never throw                                                                |
| Property 6  | random Injection Lists of length 0–6 over distinct-identity tokens, with an arity-recording implementation                    | `arguments.length` equals the list length; each position is the right instance                                                                                       |
| Property 7  | random definitions whose implementations return a value or a thenable, × the three operations                                 | `find` settles; `get`/`resolve` throw for a thenable and return for a value                                                                                          |
| Property 8  | random interleavings of 1–20 sync and async requests for one Default token across root and 0–3 scopes                         | the factory counter reads 1; every returned reference is identical                                                                                                   |
| Property 9  | n ∈ [1,20] requests for one Transient token from randomly chosen resolvers                                                    | the counter reads n; the n references are pairwise distinct                                                                                                          |
| Property 10 | random Request-Lifetime token × 2–5 scopes × repeated requests, plus one request from the root                                | one instance per scope; pairwise distinct across scopes; the root request throws and constructs nothing                                                              |
| Property 11 | random definitions paired with a copy omitting `scope`                                                                        | identical resolution behaviour under an identical request sequence                                                                                                   |
| Property 12 | random accepted boundary sets × every (boundary, token) resolvable from the root                                              | the same token resolves from a fresh scope, produced by the same definition                                                                                          |
| Property 13 | random seed lists over 1–4 tokens × a random scope tree of depth ≤ 3                                                          | a seed is visible in its subtree, shadowed by a reseed, and absent everywhere else                                                                                   |
| Property 14 | random creation orders producing 1–50 scopes at random depths                                                                 | the id multiset has no duplicate and excludes the root's                                                                                                             |
| Property 15 | random seed lists, half with an injected duplicate identity                                                                   | duplicates throw `DuplicateSeedError` naming it; the rest return a scope                                                                                             |
| Property 16 | random resolution sequences over definitions with counter-instrumented, randomly-async Disposers                              | each cached instance disposed once; order is the exact reverse of recorded completion order; no overlap between one Disposer's settlement and the next's start       |
| Property 17 | the same, with a random non-empty subset of Disposers throwing or rejecting                                                   | every Disposer still invoked once; `DisposalFailedError.identities` equals the failing subset                                                                        |
| Property 18 | random operation sequences issued after `dispose()` settles                                                                   | every request and `createScope` throws `ResolverDisposedError`; repeated `dispose()` invokes nothing                                                                 |
| Property 19 | random cyclic graphs of 2–6 nodes across 1–3 boundaries, entered from each node in turn                                       | the chain begins and ends at the entry node, matches the independently-computed traversal, names each frame's boundary, and is equal across two consecutive attempts |
| Property 20 | random definitions with a random subset of entries carrying `token: null`, each paired with an invocation-counting thunk      | every counter is 0 after creation; 1 after the first resolution; 1 after the tenth                                                                                   |
| Property 21 | deferred thunks that throw, and thunks returning unregistered tokens, plain objects and `undefined`                           | `DeferredReferenceError` names the dependent identity; `cause` is the thrown value; `returned` is the description                                                    |
| Property 22 | random mutually-importing boundary pairs, with either or both imports deferred                                                | creation succeeds; each boundary resolves the other's whole Export Set                                                                                               |
| Property 23 | every `.ts` file under `src/`, and the Public Entry Point's exported declarations                                             | exactly one file names the engine; no exported signature names an engine type; `pnpm validate` reports any other file                                                |
| Property 24 | the R6/R7/R8 behavioural suite × { Engine Adapter, Bare Engine }                                                              | identical results under both; the Bare Engine implements the port and nothing else                                                                                   |
| Property 25 | every entry of every dependency block in the member's `package.json`                                                          | the specifier is `workspace:*` or `catalog:*`; `pnpm validate` names any literal                                                                                     |
| Property 26 | every key of the manifest's `exports` map                                                                                     | `types` and `import` present and resolving to an existing file; no `require`                                                                                         |
| Property 27 | every `*.test.ts`, `*.test-d.ts` and `*.fixture.ts` path under `src/`                                                         | the parent directory is `__tests__` and its parent holds the subject                                                                                                 |
| Property 28 | every non-barrel `.ts` and every `index.ts` under `src/`                                                                      | one declared export, ADR-0010-conformant filename; barrels declare nothing and wildcard nothing                                                                      |
| Property 29 | every dependency block entry, and every source file's text                                                                    | no decorator-metadata polyfill named; no `@` decorator syntax present                                                                                                |

### Example-level test cases

| Case                       | Derived from     | Setup                                                                                                          | Expected                                                                                                                                                   |
| -------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lifetime-mapping`         | Requirement 9.5  | register one definition per `Scope` value through the Engine Adapter, and observe the registration it produced | `DEFAULT` maps to the engine's singleton lifetime, `TRANSIENT` to transient, `REQUEST` to scoped — the three cases exhaust the enum                        |
| `member-placement`         | Requirement 10.1 | read the member's path, `package.json` `name` and `turbo.jsonc`                                                | the path is `packages/os/container`, the name is `@stackra/container`, and `tags` is exactly `["tier:lib"]`                                                |
| `task-vocabulary`          | Requirement 10.2 | read the member's own `package.json`                                                                           | `scripts` defines exactly `build`, `typecheck`, `lint`, `test`, `format`, `format:check`, `clean`                                                          |
| `decorator-free-toolchain` | Requirement 11.2 | read the member's `tsconfig.json` and every preset in its `extends` chain, then run the suite                  | neither `experimentalDecorators` nor `emitDecoratorMetadata` is enabled anywhere, and `turbo run typecheck test build --filter=@stackra/container` exits 0 |

### The Engine Conformance Suite

The three assumptions this design makes about an engine, written as assertions rather than as
prose, and run against both implementations:

| Assertion                 | Setup                                                                              | Expected                                                             |
| ------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Registration and caching  | register one key per lifetime; resolve twice from the same engine                  | singleton and scoped return one instance; transient returns two      |
| Scope chain and ownership | resolve a singleton and a scoped key through `createScope()`, twice, in two scopes | the singleton is shared across scopes; the scoped one is per scope   |
| Cache observation         | resolve a key, then `isCached`, then `evict`, then `isCached`                      | `true`, then `false`; a subsequent `resolve` constructs again        |
| Registration inheritance  | register on the parent, resolve from a scope created afterwards                    | the scope resolves it                                                |
| Release                   | `release()` a scope holding cached instances                                       | no Disposer is invoked; a later `isCached` on that engine is `false` |

### Out of scope for automated testing

- **That a second adapter is not written.** ADR-0009 §2 makes it an ADR-gated decision; a test
  cannot assert an absence of intent. What is tested is that writing one is _sufficient_ — the
  Bare Engine is the standing proof.
- **That `pnpm verify` is green.** Run by CI and by a reviewer; a test invoking the repository's
  full verification would recurse into itself.
- **Whether an ADR-0011 docblock earns its place.** `doc-standard.mjs`'s own header records this
  limit: it proves a docblock exists, not that it says anything. It stays with the reviewer.

## Open Questions

| #   | Question                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Blocking?                                                                                          | Assumed for now                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Resolved by                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| 1   | **Answered 2026-09-24 by ADR-0009 Decision 4 — against this design's own proposal.** The question was real: spec 002's `DefinitionStructure.inject` was `readonly string[]` and `resolveInjectionList` threw on anything that was not an Injection Ref, so `optional(REF)` (criterion 1.4) and `forwardRef(() => REF)` (criteria 7.1–7.3, 7.5) were both rejected at definition time, and a deferred entry's identity is _unknowable_ at definition time, which criterion 7.1 makes explicit.                 | No longer open — the encoding is fixed, and Requirements 1.4, 2.3 and 7 are implementable under it | **`inject` holds one Injection Entry per position, `{ token: string \| null; optional: boolean }`, and the Structural Half stays at six fields.** A deferred position is `{ token: null, optional: false }`; an optional one is `{ token: "<identity>", optional: true }`. The proposal recorded here previously — a positional `readonly (string \| null)[]` plus a **seventh** field `optional: readonly number[]` — is the alternative the ADR names and rejects: two arrays that must stay in sync are an invariant nothing structural enforces, and a bare sentinel inside `inject` has nowhere to put a second position-level qualifier. What survives is `DefinitionImplementation.deferred`, unchanged, because a thunk is runtime-only by the same clause's structure/implementation split. Spec 002's Properties 5 and 9 are restated over six fields **plus the entry's two**, not over seven fields; spec 002's own Open Question 6 is answered by the same clause. See this document's `## Amendment`. | ADR-0009 Decision 4, amended 2026-09-24                   |
| 2   | Does Awilix at the version `dependency-steward` pins actually satisfy the Engine Conformance Suite — a custom resolver object honoured with its own lifetime, singleton caching on the root when resolved through a scope, and an observable, evictable cache? Nothing in this repository has ever installed it, so this is unverified.                                                                                                                                                                       | No — the design contains the answer either way                                                     | It does. If it does not, the Engine Adapter grows a two-level cache of its own and nothing above the port changes; that is what confining the engine to five operations buys. ADR-0009's revival trigger ("if Awilix cannot express a scope or disposal semantic the contract requires") is the escalation path if the fallback is unacceptable.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | A spike at the pinned version, as the first task          |
| 3   | Which catalog does `awilix` enter, and at which version? Requirement 10.3 forbids a literal range, and `pnpm-workspace.yaml` has `build`, `docs`, `frontend`, `mobile`, `quality`, `release` and the default — none of which names a runtime dependency of a platform package.                                                                                                                                                                                                                                | No                                                                                                 | The default catalog, referenced as `"awilix": "catalog:"`. This spec names the decision and does not make it, per `requirements.md` Assumption 7.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `dependency-steward`                                      |
| 4   | **Criterion 9.1 read literally puts `get`/`resolve`/`find` on the Engine Adapter.** That would make the adapter a second resolution surface keyed by raw identity, bypassing every visibility rule in Requirement 8 — the "second way in" ADR-0037 Decision 3 exists to close.                                                                                                                                                                                                                                | No — the behaviour is unaffected                                                                   | The Resolution Contract is implemented by `IRootResolver` and `IChildScope`, which extend `IContainerResolver` and `IRequestContext`; the Engine Adapter implements the Engine Port and is the only component they delegate engine work to. Property 24 validates 9.1 under that reading. If the reviewer prefers the literal reading, 9.1 is a requirements defect for `spec-new` to correct — this document does not edit it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `architecture-guardian`                                   |
| 5   | **Three checks criteria name do not exist.** (a) `STRUCT_SCOPE` in `validate-repository.mjs` is `["packages/os/contracts", "packages/os/metadata", "packages/os/testing"]`, so ADR-0010's `STRUCT_*` codes and the manifest `exports` check skip this member entirely — criteria 10.4 and 10.6 are unenforced. (b) Criterion 9.4 requires the gate to name a file importing the engine outside the adapter; no such diagnostic exists. (c) ADR-0034's placement rule has no enforcement anywhere in `tools/`. | No — each has an in-member test standing in                                                        | (a) `"packages/os/container"` is added to `STRUCT_SCOPE` as part of this spec's work — a one-line change that turns Properties 26 and 28 from in-member tests into gate diagnostics. (b) A new `STRUCT_ENGINE_CONFINEMENT` code beside the others, whose predicate is "a file under a member declaring a confined dependency imports it and is not that member's declared confinement point". (c) `TEST_PLACEMENT`, walking every member's `src/`, as spec 002's Open Question 2 already proposed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `release-operations` with `architecture-guardian`         |
| 6   | Should a Default- or Transient-Lifetime definition be allowed to depend on a Request-Lifetime one? No criterion covers it. Allowed, the root's single instance captures the first scope's request dependency and holds it for the process's life — which is exactly the cross-request leak `requirements.md`'s escalation trigger names.                                                                                                                                                                      | No — nothing in the requirements is violated either way                                            | Rejected at creation, as a fifth Creation Defect (`CaptiveDependencyError`), because the escalation trigger argues for loudness over convenience and because a graph rejected here would otherwise violate Property 10's second clause in practice while passing it in test.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `architecture-guardian`                                   |
| 7   | Spec 002's `DefinitionError` and this spec's `ResolutionError` share a code prefix and no common ancestor, so `catch (e) { if (e instanceof ContainerError) }` is unavailable. Introducing a shared base means editing a file spec 002 owns.                                                                                                                                                                                                                                                                  | No                                                                                                 | Two sibling trees, one prefix. A caller branches on `code`, which is the documented surface and the one that survives a bundler duplicating a class. If a shared `ContainerError` is wanted, it is one additive commit and both trees reparent without changing a message or a code.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `architecture-guardian`                                   |
| 8   | ADR-0009 §2 fixes `InjectionMode.CLASSIC`. Under this design no injection mode is ever exercised, because every registration is a custom resolver and dependencies come from `structure.inject`. CLASSIC's actual mechanism — parameter-name parsing via `Function.prototype.toString` — is one Requirement 11.1 forbids relying on.                                                                                                                                                                          | No                                                                                                 | The adapter sets CLASSIC as the ADR says, and the setting is inert. The ADR's clause should be amended to record that the mode is a default for registrations this design never creates, rather than a mechanism it depends on — a one-paragraph amendment, not a supersession.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `docs-governance`                                         |
| 9   | Criterion 5.7 says a second Disposal "SHALL complete … without invoking a Disposer" but does not say whether "complete" excludes rejecting. If the first Disposal rejected with `DisposalFailedError`, does the second resolve or reject?                                                                                                                                                                                                                                                                     | No                                                                                                 | The second call returns the _same_ promise the first produced — so it rejects with the identical error if the first did, and invokes no Disposer either way. Reporting success for a resolver whose teardown failed would hide the failure from the second caller, which is the only caller some hosts have.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `test-engineer`, when the disposal cases are written      |
| 10  | When two boundaries export the same Token Identity, what does the Root Boundary resolve? Criterion 8.5 fixes one instance per declaring boundary but says nothing about the synthetic requester that imports them all.                                                                                                                                                                                                                                                                                        | No                                                                                                 | The boundary registered later wins — criterion 1.2's last-definition rule, applied to the Root Boundary's import list. Deterministic and stated; a boundary-scoped request is unaffected because a real boundary sees only what it imports. Spec 004 Requirement 5.3 may tighten this to a rejection, which would be a narrowing, not a reversal.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Spec 004's design                                         |
| 11  | Spec 002 carries `structure.durable` and records that "semantics belong to spec 003". No criterion in this document mentions it.                                                                                                                                                                                                                                                                                                                                                                              | No                                                                                                 | `durable` has no effect in this spec: it is carried, never read. The multi-tenant durable-tree semantics it names presuppose a per-request _key_ that nothing here produces, so implementing it now would be designing for an imagined consumer. The field stays, unread, and whichever spec introduces a durable key owns its meaning.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `architecture-guardian`, before a consumer seeds a tenant |

## Self-check

- [x] `requirements.md` was read in full; all 11 requirements are accounted for
- [x] every criterion appears exactly once in the coverage table — 67 rows, 67 criteria
- [x] every UNIVERSAL criterion is bound to a Property; every EXAMPLE to a named test case
- [x] every Property is universally quantified over a named concrete domain and is falsifiable
- [x] every Property carries a `**Validates: Requirements …**` line with numeric references only
- [x] Property numbering is contiguous from 1 to 29
- [x] no Glossary term is used before it is defined; no term contradicts `requirements.md`, and spec 002's vocabulary is inherited verbatim
- [x] every diagram is Mermaid — one `graph TD`, one `sequenceDiagram`, one `stateDiagram-v2`, one `erDiagram`, one error `graph TD`
- [x] interfaces are TypeScript; pseudocode is reserved for the five algorithm bodies where the ordering matters and the syntax does not
- [x] every module this design creates carries a complete folder structure, each path checked against `acceptedFilenamesFor()`
- [x] research findings are inline in Overview and Components; no separate research file was created
- [x] `requirements.md` was not modified
