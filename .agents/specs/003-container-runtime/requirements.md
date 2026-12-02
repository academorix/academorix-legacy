# Requirements Document

## Intake

**Problem:** Nothing in this repository turns a provider definition into an instance. The
vocabulary exists as types and the definition primitives are being specified alongside this
document, but no runtime registers a definition, resolves it, gives it a lifetime, isolates
it per request or releases it. A second, sharper problem sits behind the first: the engine
this repository decided to adopt supplies only registration, resolution, scoping and
disposal, while the deleted reference implementation also reported circular-dependency
chains, honoured deferred references and enforced module visibility. Those three behaviours
have no home in the adopted engine and disappear silently unless something requires them.

**Risk class:** standard — several interacting behaviours (registration, resolution,
lifetimes, scopes, disposal, visibility) published as a surface every later platform member
and product package compiles against, implemented by more than one person across more than
one spec. No money, credential or personal data flows through this member today, so it is
not critical. Far more than one reversible behaviour, so it is not low.

**Escalation trigger:** the risk class becomes critical the moment a consumer seeds a tenant
identity, a credential or personal data into a child scope. At that point a request-scoped
instance escaping its scope is a cross-request data leak rather than a correctness bug, and
this spec's scope-isolation criteria (4.3, 4.4, 3.4, 3.5) become security criteria. They are
written to that standard now so the escalation costs nothing later.

**Lifecycle path:** full spec, both review gates. The design gate is the point of this spec:
the capabilities named above live above the adapter and are the ones an engine swap loses
quietly, so a reviewer has to see where each one is placed before any of it is written.

## Discovery

**Current behaviour:** Nothing in this repository resolves a dependency at runtime.
`packages/os/` holds exactly three members — `contracts`, `metadata` and `testing` — and no
container member exists in any form (`ls packages/os/`). A copied-in `@stackra/container`
v3.0.1 was added to the tree in commit `8646ab6` and removed in its entirety in commit
`c654b95`; the working tree contains no trace of it, and `git log -- packages/os/container`
returns exactly those two commits. This matters for one specific reason: ADR-0009 §3 names
that package's 26 test files as "the behavioural specification" for the replacement, and
those files exist only inside commit `8646ab6`. A requirement that points at them points at
something no reviewer has in front of them, so the behaviours they encoded are enumerated
in this document instead of cited.

The resolution vocabulary this runtime must satisfy is already on disk and already frozen.
`packages/os/contracts/src/container/container-resolver.interface.ts` declares
`IContainerResolver` with three operations — a synchronous resolution taking an optional
`{ optional?: boolean }`, a synchronous resolution that requires presence, and an
asynchronous resolution taking the same options object.
`packages/os/contracts/src/di/scope.enum.ts` declares three lifetimes with load-bearing
numeric values (`DEFAULT = 0`, `TRANSIENT = 1`, `REQUEST = 2`) and states in its own remarks
that a container's instance cache branches on them.
`packages/os/contracts/src/container/request-context.interface.ts` declares `IRequestContext`
as `IContainerResolver` plus a readonly `id`.
`packages/os/contracts/src/di/forward-reference.interface.ts` declares `ForwardReference<T>`
as `{ forwardRef: () => T }` and states explicitly that resolving the deferred reference is
"a container implementation's job, not this package's" — that sentence is this spec's
inheritance.

The engine ADR-0009 selected is not present anywhere in the workspace. A repository-wide
grep of `*.yaml`, `*.json` and `*.jsonc` outside `node_modules` returns no match for
`awilix`, and `pnpm-lock.yaml` contains zero occurrences. `pnpm-workspace.yaml` declares the
catalogs `build`, `docs`, `frontend`, `mobile`, `quality`, `release` and no entry for a
dependency-injection engine.

The negative workspace globs that once excluded the copied-in packages are gone:
`pnpm-workspace.yaml`'s `packages:` list contains no `!packages/os/container` entry, so a new
member created at that path is picked up by the existing `packages/os/*` glob with no
workspace edit.

**Repository topology:** a new workspace member at `packages/os/container`, scope
`@stackra/*`, Turborepo tag `tier:lib`, picked up by the existing `packages/os/*` glob in
`pnpm-workspace.yaml`. It sits beside `packages/os/contracts` (which it compiles against),
`packages/os/metadata` and `packages/os/testing`. Its tests live in `__tests__/` directories
inside the directory under test, per ADR-0034. The member does not exist yet; this spec
creates it.

**Dependencies:** `@stackra/contracts` as a `workspace:*` dependency, for the resolver
interface, the lifetime values, the token type and the deferred-reference type. The
definition primitives specified concurrently by spec 002 — this spec consumes a provider
definition's observable shape, not its implementation. A third-party dependency-injection
engine that has no catalog entry today. Build and quality toolchain by catalog reference:
`typescript` at `catalog:build`, `oxlint`/`oxfmt`/`vitest` at `catalog:quality`, plus
`@stackra/typescript-config` and `@stackra/vitest-config` as workspace members — the pattern
`packages/os/contracts/package.json` already uses.

**Ownership:** `architecture-guardian` owns the member's placement, its tier and the
confinement boundary between the adapter and everything above it. `package-steward` owns the
new member's layout, its barrels and its export subpaths. `dependency-steward` owns whether
the third-party engine gets a catalog entry and which one — **this spec names that decision
and does not make it**; no catalog entry is proposed here. `test-engineer` owns whether the
behavioural corpus reconstructed in this document is sufficient evidence. `docs-governance`
owns the ADR references above.

**Constraints:** ADR-0009 (Accepted) fixes the engine choice, the confinement of that engine
to one file, the lifetime mapping, the classic injection mode over the cradle, and the rule
that a second adapter requires its own ADR and a consumer. ADR-0007 fixes the member list and
assigns application composition elsewhere. ADR-0004 fixes intra-package layering; ADR-0021
fixes tier dependency direction; ADR-0024 fixes the root and scope; ADR-0031 pairs services
with packages; ADR-0010 fixes one exported symbol per file and barrel discipline; ADR-0011
fixes the file contract block and TSDoc; ADR-0032 fixes import specifier style; ADR-0034
fixes test placement. `.agents/rules/versions.md` requires catalog references over version
literals; `.agents/rules/task-vocabulary.md` fixes the seven task names;
`.agents/rules/workspace-layout.md` fixes placement and tier tags.

**Sources:**

| Source                                                                                            | What it established                                                                                                                                |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ls packages/os/`                                                                                 | Only `contracts`, `metadata`, `testing` exist; no container member.                                                                                |
| `git log --oneline --all -- packages/os/container`                                                | Exactly two commits: added in `8646ab6`, removed in `c654b95`. Nothing on disk today.                                                              |
| `git show --stat 8646ab6` / `git show --stat c654b95`                                             | The removed tree included `__tests__/` suites for discovery, bootstrap scenarios and meta-host collection.                                         |
| `packages/os/contracts/src/container/container-resolver.interface.ts`                             | The three resolution operations and the `{ optional?: boolean }` options bag this runtime must satisfy.                                            |
| `packages/os/contracts/src/di/scope.enum.ts`                                                      | Three lifetimes with load-bearing numeric values; the remark that a container's instance cache branches on them.                                   |
| `packages/os/contracts/src/container/request-context.interface.ts`                                | A request-scoped resolver is the resolver interface plus a readonly `id`.                                                                          |
| `packages/os/contracts/src/di/forward-reference.interface.ts`                                     | `ForwardReference` is `{ forwardRef: () => T }`, and resolving it is explicitly the container's job.                                               |
| `packages/os/contracts/src/index.ts`, `packages/os/contracts/package.json`                        | The contracts member is ESM-only, exports through barrels, and declares versions by catalog reference.                                             |
| `grep -rn awilix` over `*.yaml`/`*.json`/`*.jsonc`; `grep -c awilix pnpm-lock.yaml`               | The engine is absent from every manifest and from the lockfile — zero occurrences.                                                                 |
| `pnpm-workspace.yaml`                                                                             | The `packages/os/*` glob with no negative exclusion; the six catalog groups, none naming a dependency-injection engine.                            |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`                                              | Accepted: engine behind `IContainerResolver` in exactly one file; lifetime mapping; classic injection mode; second adapter needs an ADR.           |
| `apps/academorix/docs/src/plans/container-architecture-consolidation.mdx` Part 11                            | The capability matrix: the engine supplies four things; deferred references, circular-chain reporting and module visibility must be kept above it. |
| `apps/academorix/docs/src/plans/container-architecture-consolidation.mdx` Parts 2, 6, 10                     | What the deleted implementation had; the target layering; the increment ladder placing this work at Rung 1.                                        |
| `node tools/spec/spec-status.mjs --json`                                                          | Specs root is `.agents/specs`; `003-container-runtime` exists and is empty; no slug collision.                                                     |
| `apps/academorix/docs/src/adr/` (listing and status lines of 0004, 0010, 0011, 0021, 0024, 0031, 0032, 0034) | Each is Accepted and governs an aspect of the new member.                                                                                          |
| `.agents/rules/versions.md`, `task-vocabulary.md`, `workspace-layout.md`                          | Catalog-only versions; the seven task names; placement, scope and tier tag.                                                                        |

## Introduction

This spec delivers the runtime half of the dependency-injection system: the component that
takes provider definitions and produces instances. It is the first projection of those
definitions, and under the increment ladder the plan records, it is deliberately the only
one — there is no intermediate representation and no compiler in this spec, because a single
projection does not need either.

The interesting risk is not whether a dependency-injection engine can resolve a graph. It is
that the adopted engine supplies exactly four things — registration, resolution, scoping and
disposal — and the implementation being replaced supplied considerably more. Three of those
extras are load-bearing and have no equivalent underneath: an error that names the tokens of
a dependency cycle in traversal order rather than merely announcing that one exists; a
deferred reference that lets two mutually-referencing units evaluate without one binding
being undefined; and visibility rules under which a token declared inside one unit is not
reachable from another unless it was exported or declared globally visible. A runtime that
resolves correctly but reports a cycle as "could not resolve" has lost something a reader of
this document would not notice was gone until the first cycle appears in real code.

The spec therefore states what each of those behaviours does observably — what the error
names, which resolver returns which instance, what a sibling scope cannot see — rather than
asserting that dependency injection is supported. It also states the confinement rule that
makes the engine replaceable: one source file may reference it, and no exported type may
mention it.

Two boundaries are drawn deliberately. This spec owns the mechanism of visibility — a
partitioned registry with exports and a globally-visible flag — while the authoring surface
that populates those partitions belongs to the application-composition spec that follows it.
And this spec owns child scopes and their disposal, while the lifecycle orchestration that
decides when a host opens and closes belongs to the same later spec.

**Users:** the **Definition Author**, who writes provider definitions and reads the errors
this runtime produces when a definition is wrong; the **Host Author**, who creates a root
resolver at a process entry point and opens and disposes a child scope per unit of work; the
`architecture-guardian` reviewer, who checks the engine stayed behind its boundary.

**Business outcome:** provider definitions become executable, so every later platform member
and product package has a working composition mechanism — and the engine underneath it can be
replaced by writing one class, because nothing above the adapter can see it.

**In scope:** registering provider definitions; synchronous and asynchronous resolution;
optional dependencies; the three lifetimes; child scopes with seeded values and isolation
between them; disposal ordering, idempotence and use-after-disposal; circular-dependency
detection with chain reporting; deferred references; resolution-boundary visibility rules
including exports, global visibility and non-transitivity; confinement of the third-party
engine; workspace integration of the new member.

**Out of scope:**

- The `define*` primitives that produce a provider definition — specified concurrently by the
  definition-primitives spec; this spec consumes their output and does not shape it.
- Module and application authoring (`defineModule`, `defineApplication` — `defineHost` was here until ADR-0039 removed it, and the boundary is unchanged), the
  module graph, the dependency scanner, lazy module loading and lifecycle-hook orchestration
  — ADR-0007 and ADR-0009 §7 assign those to a separate member.
- Provider interception — the capability matrix records it as absent from both the previous
  implementation and the adopted engine, so it is new capability with its own spec.
- Decorator authoring syntax — optional per ADR-0009 §6 and gated by a toolchain proof that
  has never been run.
- A second adapter — ADR-0009 §2 requires its own ADR and a consumer that needs it.
- Tracking child scopes from their parent for automatic cleanup — a parent holding references
  to live child scopes is a retention hazard, and requirement 5 makes a disposed resolver
  fail loudly instead.
- Container logging and dependency-graph introspection — the second projection on the
  increment ladder, gated on this one shipping.

**Measurable success:** criteria 3.4, 4.4, 6.1, 8.2 and 9.2 pass as automated tests, because
those five are the ones an engine swap loses quietly — a request-scoped instance shared
across two scopes (3.4), a seeded value visible from a sibling scope (4.4), a cycle reported
without its chain (6.1), a private token resolvable from outside its boundary (8.2), and the
engine's types leaking into the public surface (9.2). The acceptance criteria below are
authoritative; this paragraph names five of them and states no measure of its own.

## Glossary

| Term                          | Definition                                                                                                                                                                                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Container Runtime             | The platform-primitive member delivered by this spec. It registers provider definitions, resolves instances from them, applies lifetimes, creates and disposes child scopes, and enforces resolution boundaries.                            |
| Third-Party Resolution Engine | The external dependency-injection library ADR-0009 selected. It supplies registration, resolution, scoping and disposal, and supplies nothing else this spec requires.                                                                      |
| Engine Adapter                | The single component inside the Container Runtime that implements the Resolution Contract by delegating to the Third-Party Resolution Engine.                                                                                               |
| Resolution Contract           | The resolver interface the contracts package already declares: a synchronous resolution accepting an optional flag, a synchronous resolution requiring presence, and an asynchronous resolution accepting an optional flag.                 |
| Provider Definition           | A plain object produced by the definition primitives, pairing a Token with a Lifetime, an explicit dependency list, and an implementation that is a value, a class reference or a factory function. A definition may also carry a Disposer. |
| Token                         | An injection identifier carrying a stable string identity, as declared by the contracts package. Two Tokens are the same Token when their string identities are equal.                                                                      |
| Lifetime                      | One of the three values the contracts package declares: Default Lifetime, Transient Lifetime, Request Lifetime.                                                                                                                             |
| Default Lifetime              | The Lifetime under which one instance exists per resolver.                                                                                                                                                                                  |
| Transient Lifetime            | The Lifetime under which a fresh instance is produced for each resolution.                                                                                                                                                                  |
| Request Lifetime              | The Lifetime under which one instance exists per Child Scope.                                                                                                                                                                               |
| Root Resolver                 | A resolver created directly from a set of Provider Definitions, not derived from another resolver.                                                                                                                                          |
| Child Scope                   | A resolver derived from the Root Resolver or from another Child Scope, carrying its own instance cache for Request Lifetime definitions and its own Seeded Values.                                                                          |
| Seeded Value                  | A Token paired with a value supplied at Child Scope creation, resolvable within that Child Scope and within Child Scopes derived from it.                                                                                                   |
| Resolution Boundary           | A named partition of registered Provider Definitions. A Resolution Boundary declares definitions, lists some of their Tokens as Exported Tokens, may import other Resolution Boundaries, and may be marked a Globally Visible Boundary.     |
| Exported Token                | A Token a Resolution Boundary lists as reachable from a Resolution Boundary that imports it.                                                                                                                                                |
| Globally Visible Boundary     | A Resolution Boundary whose Exported Tokens are reachable from every Resolution Boundary of the same Root Resolver without an import.                                                                                                       |
| Deferred Reference            | A dependency declared as a function returning the target rather than as the target itself, so a cycle in evaluation order does not leave a binding undefined. The contracts package declares the shape; resolving it is this runtime's job. |
| Circular Dependency Chain     | The ordered sequence of Tokens a resolution traversed, beginning at the Token that was re-entered, listing each intermediate Token in traversal order, and ending at the re-entered Token again.                                            |
| Disposer                      | A function a Provider Definition supplies to release the resource its instance holds. A Disposer may return a promise.                                                                                                                      |
| Disposal                      | The operation that invokes the Disposers of the instances a resolver constructed and marks that resolver disposed.                                                                                                                          |
| Definition Author             | The person or agent who writes Provider Definitions and reads the errors this runtime produces.                                                                                                                                             |
| Host Author                   | The person or agent who creates a Root Resolver at a process entry point and opens and disposes a Child Scope per unit of work.                                                                                                             |
| Workspace Quality Gate        | The repository's combined lint, format-check, type-check, test and validation step, run under the task names the repository task vocabulary fixes.                                                                                          |

## Requirements

### Requirement 1: Register provider definitions into a resolver

**User Story:** As a Host Author, I want a set of provider definitions to become a resolver whose registration errors surface at creation, so that a wiring mistake fails at start-up rather than on the first request that needs it.

#### Acceptance Criteria

1. WHEN a set of Provider Definitions is supplied to create a Root Resolver, THE Container Runtime SHALL make each Token declared by those Provider Definitions resolvable from the Root Resolver, subject to the visibility rules in Requirement 8.
2. IF two Provider Definitions within one Resolution Boundary declare the same Token, THEN THE Container Runtime SHALL resolve that Token through the Provider Definition supplied later in the set.
3. IF a Provider Definition declares a required dependency on a Token that no Provider Definition visible to that Provider Definition declares, THEN THE Container Runtime SHALL reject the creation of the Root Resolver with an error naming the unresolved Token's string identity and the string identity of the dependent Provider Definition's Token.
4. WHERE a Provider Definition declares a dependency as optional, WHEN no Provider Definition visible to that Provider Definition declares the dependency's Token, THE Container Runtime SHALL create the Root Resolver and supply that dependency as undefined.
5. IF a supplied Provider Definition carries no Token, THEN THE Container Runtime SHALL reject the creation of the Root Resolver with an error naming the position of that Provider Definition within the supplied set.

### Requirement 2: Resolve an instance from a token

**User Story:** As a Definition Author, I want resolution to return the instance a definition produces and to fail with an error naming the token when it cannot, so that a missing registration is diagnosable from the message alone.

#### Acceptance Criteria

1. WHEN a Token is requested through the synchronous resolution that requires presence and a Provider Definition visible to the request declares that Token, THE Container Runtime SHALL return the instance that Provider Definition produces.
2. IF a Token is requested through the synchronous resolution that requires presence and no Provider Definition visible to the request declares that Token, THEN THE Container Runtime SHALL reject the request with an error naming the requested Token's string identity and the Resolution Boundary the request originated from.
3. WHERE the optional flag is set on a resolution, WHEN no Provider Definition visible to the request declares the requested Token, THE Container Runtime SHALL return undefined.
4. WHEN a Token whose Provider Definition supplies a factory returning a promise is requested through the asynchronous resolution, THE Container Runtime SHALL return the value that promise settles to.
5. IF a Token whose Provider Definition supplies a factory returning a promise is requested through a synchronous resolution, THEN THE Container Runtime SHALL reject the request with an error naming that Token's string identity and stating that the asynchronous resolution is the operation that resolves the Token.
6. WHEN a Provider Definition declares a dependency list, THE Container Runtime SHALL supply the resolved dependencies to that Provider Definition's implementation in the order the dependency list declares.

### Requirement 3: Apply the declared lifetime

**User Story:** As a Definition Author, I want each declared lifetime to produce the instance-sharing behaviour it names, so that a stateful dependency is shared or isolated exactly as the definition says.

#### Acceptance Criteria

1. WHEN a Token whose Provider Definition declares Default Lifetime is requested twice from one Root Resolver, THE Container Runtime SHALL return one instance to both requests.
2. WHEN a Token whose Provider Definition declares Transient Lifetime is requested twice from one Root Resolver, THE Container Runtime SHALL return a distinct instance to each request.
3. WHEN a Token whose Provider Definition declares Request Lifetime is requested twice from one Child Scope, THE Container Runtime SHALL return one instance to both requests.
4. WHEN a Token whose Provider Definition declares Request Lifetime is requested from two Child Scopes derived from one Root Resolver, THE Container Runtime SHALL return a distinct instance to each of those two Child Scopes.
5. IF a Token whose Provider Definition declares Request Lifetime is requested directly from the Root Resolver, THEN THE Container Runtime SHALL reject the request with an error naming that Token's string identity and stating that a Child Scope is required to resolve the Token.
6. WHERE a Provider Definition declares no Lifetime, THE Container Runtime SHALL resolve that Provider Definition's Token under Default Lifetime.
7. WHEN a Token whose Provider Definition declares Default Lifetime is requested from a Child Scope, THE Container Runtime SHALL return the instance the Root Resolver holds for that Token.

### Requirement 4: Create child scopes with seeded values

**User Story:** As a Host Author, I want a child scope carrying values supplied at its creation, so that one unit of work resolves against its own inputs and cannot reach another unit of work's inputs.

#### Acceptance Criteria

1. WHEN a Child Scope is created from the Root Resolver, THE Container Runtime SHALL resolve from that Child Scope each Token the Root Resolver's Provider Definitions declare, subject to the visibility rules in Requirement 8.
2. WHEN a Child Scope is created with a list of Seeded Values, THE Container Runtime SHALL resolve each seeded Token to the value supplied for that Token when the request originates from that Child Scope.
3. IF a Token supplied only as a Seeded Value is requested from the Root Resolver, THEN THE Container Runtime SHALL reject the request with an error naming that Token's string identity.
4. IF a Token supplied as a Seeded Value to one Child Scope is requested from a second Child Scope that received no Seeded Value for that Token, THEN THE Container Runtime SHALL reject the request with an error naming that Token's string identity.
5. WHEN a Child Scope is created from a second Child Scope, THE Container Runtime SHALL resolve a Token seeded in the second Child Scope to that second Child Scope's seeded value.
6. WHEN a Child Scope is created, THE Container Runtime SHALL give that Child Scope an identifier distinct from the identifier of each other Child Scope derived from the same Root Resolver.
7. IF a Seeded Value list supplied at Child Scope creation names one Token twice, THEN THE Container Runtime SHALL reject the creation of the Child Scope with an error naming that Token's string identity.

### Requirement 5: Dispose a resolver and the instances it constructed

**User Story:** As a Host Author, I want disposal to release resources in a defined order and to make later use of the disposed resolver fail loudly, so that a connection is closed once and a use-after-disposal is a visible error rather than a silent resolution.

#### Acceptance Criteria

1. WHEN a Child Scope is disposed, THE Container Runtime SHALL invoke the Disposer of each Request Lifetime instance that Child Scope constructed.
2. WHEN the Root Resolver is disposed, THE Container Runtime SHALL invoke the Disposer of each Default Lifetime instance the Root Resolver constructed.
3. WHEN a resolver is disposed, THE Container Runtime SHALL invoke Disposers in the reverse of the order in which the corresponding instances were constructed.
4. WHEN a Disposer returns a promise, THE Container Runtime SHALL wait for that promise to settle before invoking the next Disposer.
5. IF a Disposer throws or rejects, THEN THE Container Runtime SHALL invoke the remaining Disposers and then reject the Disposal with an error naming the string identity of each Token whose Disposer threw or rejected.
6. IF a Token is requested from a disposed resolver, THEN THE Container Runtime SHALL reject the request with an error naming the requested Token's string identity and stating that the resolver is disposed.
7. WHEN a disposed resolver is disposed a second time, THE Container Runtime SHALL complete the second Disposal without invoking a Disposer.
8. IF a Child Scope is created from a disposed resolver, THEN THE Container Runtime SHALL reject the creation with an error stating that the resolver is disposed.

### Requirement 6: Report a circular dependency as a named chain

**User Story:** As a Definition Author, I want a dependency cycle reported as the ordered list of tokens that form it, so that I can see which edge to break without reconstructing the graph by hand.

#### Acceptance Criteria

1. IF a resolution traverses a dependency path that returns to a Token already on that path, THEN THE Container Runtime SHALL reject the resolution with an error stating the Circular Dependency Chain.
2. WHEN the Container Runtime states a Circular Dependency Chain, THE Container Runtime SHALL list the string identity of each Token in the chain in traversal order, beginning at the re-entered Token and ending at the re-entered Token.
3. IF a set of Provider Definitions supplied to create a Root Resolver contains a dependency cycle that no Deferred Reference interrupts, THEN THE Container Runtime SHALL reject the creation of the Root Resolver with an error stating the Circular Dependency Chain.
4. WHEN the Container Runtime states a Circular Dependency Chain, THE Container Runtime SHALL name the Resolution Boundary that declares each Token listed in that chain.
5. IF a dependency path returns to a Token already on that path and the Container Runtime has already reported that Circular Dependency Chain for the resolver, THEN THE Container Runtime SHALL reject the resolution with an error stating the same Circular Dependency Chain in the same order.

### Requirement 7: Honour a deferred reference

**User Story:** As a Definition Author, I want a dependency declared as a deferred reference to be read only when it is first needed, so that two units referring to one another both evaluate instead of one binding arriving undefined.

#### Acceptance Criteria

1. WHERE a Provider Definition declares a dependency through a Deferred Reference, WHEN the Root Resolver is created, THE Container Runtime SHALL leave that Deferred Reference's function uninvoked.
2. WHEN a dependency declared through a Deferred Reference is first resolved, THE Container Runtime SHALL invoke that Deferred Reference's function and resolve the Token the function returns.
3. IF a Deferred Reference's function returns a value that is not a Token any visible Provider Definition declares, THEN THE Container Runtime SHALL reject the resolution with an error naming the dependent Provider Definition's Token and the returned value's description.
4. WHERE two Resolution Boundaries import one another and one of those two imports is declared through a Deferred Reference, THE Container Runtime SHALL make the Exported Tokens of both Resolution Boundaries resolvable from the other Resolution Boundary.
5. IF a Deferred Reference's function throws, THEN THE Container Runtime SHALL reject the resolution with an error naming the dependent Provider Definition's Token and carrying the thrown error as its cause.

### Requirement 8: Enforce resolution boundary visibility

**User Story:** As a Definition Author, I want a token declared inside one boundary to stay unreachable from another boundary unless it was exported or declared globally visible, so that a boundary's internals remain its own and the error says which boundary refused.

#### Acceptance Criteria

1. WHEN a Token is requested from the Resolution Boundary that declares that Token's Provider Definition, THE Container Runtime SHALL return the instance that Provider Definition produces.
2. IF a Token is requested from a Resolution Boundary that neither declares that Token's Provider Definition nor imports a Resolution Boundary listing that Token as an Exported Token, THEN THE Container Runtime SHALL reject the request with an error naming the requested Token's string identity, the requesting Resolution Boundary and the Resolution Boundary that declares the Token.
3. WHEN a Token is requested from a Resolution Boundary that imports a Resolution Boundary listing that Token as an Exported Token, THE Container Runtime SHALL return the instance the exporting Resolution Boundary produces.
4. WHEN a Token listed as an Exported Token by a Globally Visible Boundary is requested from a Resolution Boundary of the same Root Resolver, THE Container Runtime SHALL return the instance that Globally Visible Boundary produces.
5. WHEN two Resolution Boundaries each declare a Provider Definition for one Token, THE Container Runtime SHALL produce one instance per declaring Resolution Boundary.
6. IF a Resolution Boundary imports a second Resolution Boundary, the second imports a third, the third lists a Token as an Exported Token, and the second does not list that Token as an Exported Token, THEN THE Container Runtime SHALL reject a request for that Token originating from the first Resolution Boundary with an error naming the Token's string identity and the first Resolution Boundary.
7. IF a Resolution Boundary lists a Token as an Exported Token while neither declaring a Provider Definition for that Token nor importing a Resolution Boundary that exports it, THEN THE Container Runtime SHALL reject the creation of the Root Resolver with an error naming that Token's string identity and that Resolution Boundary.

### Requirement 9: Confine the third-party engine behind the adapter

**User Story:** As the architecture-guardian reviewer, I want the third-party engine reachable from exactly one place and absent from every exported type, so that replacing it is one class rewritten rather than a repository-wide change.

#### Acceptance Criteria

1. THE Engine Adapter SHALL implement the Resolution Contract the contracts package declares.
2. THE Container Runtime SHALL expose a public surface in which no exported type refers to a type the Third-Party Resolution Engine declares.
3. THE Container Runtime SHALL import the Third-Party Resolution Engine in exactly one source file.
4. IF a source file other than the Engine Adapter's source file imports the Third-Party Resolution Engine, THEN THE Workspace Quality Gate SHALL fail with a message naming that source file.
5. THE Container Runtime SHALL map Default Lifetime, Transient Lifetime and Request Lifetime onto the Third-Party Resolution Engine's corresponding lifetimes as ADR-0009 fixes them.
6. IF a behaviour required by Requirement 6, Requirement 7 or Requirement 8 is delegated to the Third-Party Resolution Engine, THEN THE Container Runtime SHALL fail its own test suite, because the Third-Party Resolution Engine supplies no equivalent of those three behaviours.

### Requirement 10: Integrate the member into the workspace

**User Story:** As a reviewer, I want the new member to satisfy the repository's placement, versioning, task and file conventions, so that it is visible to the task runner and passes the quality gate without a manual exception.

_Requirement 10's criteria name repository conventions rather than avoiding them: each named convention is an externally fixed contract recorded in an ADR or a rule, which INCOSE rule 10 admits._

#### Acceptance Criteria

1. THE Container Runtime SHALL be a workspace member under the platform-primitives package root carrying the framework-tier scope and the library tier tag.
2. THE Container Runtime SHALL define the seven repository task names `build`, `typecheck`, `lint`, `test`, `format`, `format:check` and `clean` in its member manifest.
3. THE Container Runtime SHALL declare the version of each third-party dependency through a workspace catalog reference rather than a version literal in its member manifest.
4. THE Container Runtime SHALL expose its public surface through entry points that declare an ECMAScript module and a type declaration for each exported subpath.
5. THE Container Runtime SHALL place each test file in a `__tests__` directory inside the directory holding the source file that test exercises.
6. THE Container Runtime SHALL export one symbol from each source file that declares a symbol, and re-export only from a barrel file.
7. IF the Container Runtime's member manifest declares a version literal for a third-party dependency, THEN THE Workspace Quality Gate SHALL fail with a message naming that dependency.

## Non-Functional Requirements

### Requirement 11: Portability — resolution without compiler-emitted metadata

**User Story:** As a Definition Author targeting a bundler or a mobile runtime, I want resolution to read only the explicit dependency list, so that the same definitions work under every compiler this repository uses without a metadata plugin.

#### Acceptance Criteria

1. THE Container Runtime SHALL determine a Provider Definition's dependencies from that Provider Definition's declared dependency list.
2. WHEN the Container Runtime's test suite runs under a TypeScript configuration with decorator support disabled, THE Container Runtime SHALL complete that test suite with zero failing tests.
3. WHERE a Provider Definition declares an empty dependency list, THE Container Runtime SHALL construct that Provider Definition's implementation with no arguments.
4. THE Container Runtime SHALL declare no dependency on a decorator metadata polyfill in its member manifest.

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

## Assumptions

Recorded so a reviewer can correct a concrete draft rather than answer a questionnaire. Each
is answerable in one word or one correction.

1. **Provider definition shape.** The concurrently-written definition-primitives spec was
   unavailable, so this document describes a Provider Definition behaviourally — a Token, a
   Lifetime, an explicit dependency list, an implementation, and an optional Disposer — and
   cites no criterion number from it. If that spec's shape differs, requirements 1, 2, 3 and
   11 need the vocabulary corrected, not the behaviour.
2. **Eager validation.** Criteria 1.3, 6.3 and 8.7 assume missing dependencies, unbroken
   cycles and unsatisfiable exports are rejected when the Root Resolver is created rather
   than when the affected Token is first requested. The adopted engine resolves lazily, so
   this is a requirement placed above it, not a property inherited from it.
3. **Last definition wins.** Criterion 1.2 assumes a duplicate Token within one Resolution
   Boundary is a silent override by the later definition. The removed implementation's
   precedence rule could not be read, because the package exists only inside commit
   `8646ab6`. If a duplicate should instead be rejected, 1.2 inverts.
4. **Request-lifetime resolution from the root is an error.** Criterion 3.5 rejects it rather
   than silently promoting the instance to the root. The alternative leaks one instance across
   every unit of work, which is the failure this spec's escalation trigger names.
5. **Visibility mechanism here, authoring surface later.** Requirement 8 assumes the
   partitioned registry, exports and global visibility belong to this member, while
   `defineModule` populating them belongs to the application-composition spec. If the split is
   drawn elsewhere, requirement 8 moves whole.
6. **Child scopes are not tracked by their parent.** Disposal of the Root Resolver releases
   only what the Root Resolver constructed (5.2); an undisposed Child Scope is the Host
   Author's responsibility, caught by 5.6 rather than cleaned up automatically.
7. **The engine has no catalog entry and this spec does not add one.** Adding it is a
   `dependency-steward` decision. Requirement 10.3 requires a catalog reference; which catalog
   group, and which version, are not decided here.
8. **The behavioural corpus is reconstructed, not cited.** ADR-0009 §3 names the removed
   package's 26 test files as the behavioural specification, but commit `c654b95` deleted them.
   Requirements 3, 5, 6, 7 and 8 enumerate those behaviours from the capability matrix in the
   plan rather than referring to files a reviewer cannot open. If the corpus should be restored
   from git history first, that is a task for the design document, not a missing requirement.
9. **The asynchronous resolution is the only path for a promise-returning factory.** Criterion
   2.5 rejects a synchronous request for such a Token rather than returning a promise typed as
   the instance. This makes one class of type lie impossible and costs one extra call site.
10. **`IRequestContext`'s readonly `id` is the Child Scope identifier** required by criterion
    4.6. If Child Scopes are intended to be a broader concept than request contexts, 4.6 needs
    a separate identifier.

---

> **Amended by spec 013 (keyed-provider-resolution), 2026-09-24.** ADR-0038 adds a fourth
> Binding Kind, `defineKeyed`, to the published set this spec closes. Spec 013 owns that kind
> end to end — its definition, resolution and configuration shape — and extends this document
> rather than renumbering it, because specs 003, 004 and 006 cite these criterion numbers.
