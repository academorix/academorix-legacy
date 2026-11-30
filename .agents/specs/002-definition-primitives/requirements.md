# Requirements Document

## Intake

**Problem:** This repository has no way to state what a dependency _is_ separately from how it is constructed. The one artefact that expressed wiring — the moved-in `@stackra/container` v3.0.1 — encoded it as decorator metadata that can only be recovered by executing the program, and that artefact has been deleted from the tree. Until wiring exists as data a tool can read without running it, every consumer of that wiring (a resolver, a dependency-graph page, a documentation projection, a test harness) must re-derive it, and the derived copies drift.

**Risk class:** standard — five interacting definition functions publishing a type surface that specs 003, 004, 005 and 006 all build against, plus a structural boundary (serializable versus runtime-only) that is expensive to retrofit once consumers hold definitions. It is not critical: the member is private and unpublished, touches no money, credentials, personal data or permissions, and holds no persistent state.

**Lifecycle path:** full spec, both review gates. Four downstream specs consume this surface, so the design gate is where the shape of a `Provider Definition` gets agreed once rather than four times.

## Discovery

**Current behaviour:** Nothing in this repository defines a provider. `packages/os/` contains exactly three members — `contracts`, `metadata` and `testing`. `packages/os/container` and `packages/os/support` were added in commit `8646ab6` and removed again in commit `c654b95` (confirmed as an ancestor pair by `git merge-base --is-ancestor 8646ab6 c654b95`); neither directory exists on disk today and `pnpm-workspace.yaml` carries no negative glob for either, so "parked by exclusion" is no longer the state — "absent" is. One piece of the target surface _does_ exist: `defineToken` and `Token` are implemented in `packages/os/contracts/src/token/`, with a passing test file asserting that identity equals the description and that an empty or whitespace-only description throws `EmptyTokenDescriptionError`. No function that describes a value, class, factory or generic provider binding exists anywhere in the tree.

**Repository topology:** A new `@stackra/*` member lands at `packages/os/<name>/`, created with `pnpm scaffold packages/ts-lib <name> --root=packages/os` (`tools/scaffold/README.md` line 25 and its worked example on line 50: scope follows the root, so `packages/os/*` yields `@stackra/*`, tagged `tier:lib`). ADR-0007's member table names `container` as the member that holds "DI abstraction. `defineProvider`; Awilix behind an adapter, never as the API", and names `application` as a separate member. ADR-0036 classifies `@stackra/{contracts,metadata,testing}` as the **platform** archetype — `core/` plus ecosystem entry points, never four layers — and records `@stackra/contracts` as grouped by subject rather than layered. Which member publishes the definition primitives, and in what internal shape, is a placement question this spec records rather than settles; `design.md` decides it.

**Dependencies:** `@stackra/contracts` (`packages/os/contracts/package.json`, name `@stackra/contracts`, version `0.0.0`, `private: true`, ESM-only `exports`) already declares `Token`, `defineToken`, `Scope`, the four provider interfaces, `InjectionToken`, `Type`, `Abstract` and the lifecycle hooks — verified by listing `packages/os/contracts/src/`. Its devDependencies reference catalogs only (`catalog:`, `catalog:build`, `catalog:quality`) plus `@stackra/typescript-config` as `workspace:*`. `pnpm-workspace.yaml` declares catalogs `build`, `docs`, `backend`, `frontend`, `mobile`, `ci`, `quality`, `release` plus the default catalog, and **contains no `awilix` entry** (`grep -n "awilix" pnpm-workspace.yaml` returns nothing) — which matters only for spec 003, since a definition-only surface needs no resolution engine.

**Ownership:** `architecture-guardian` owns placement of the new member and the tier direction it sits in (`ROSTER.md` line 21, blocking). `package-steward` owns its layout, barrels and export subpaths and is a blocking reviewer for a new package (line 23). `dependency-steward` owns any catalog entry this member would need (line 27). `test-engineer` owns what the test level proves (line 24). `docs-governance` owns the ADR and rule references cited below (line 28).

**Constraints:** ADR-0009 (Accepted) decides the surface, the explicit `inject: [...]` contract, the structure/implementation split, stable string token identity, and that decorators are an optional authoring syntax rather than the architecture. ADR-0007 assigns `defineProvider` to the `container` member and `application` to its own. ADR-0004 (package internal structure), ADR-0010 (file naming and export discipline), ADR-0011 (documentation and source comment standard — machine-enforced by `tools/scripts/doc-standard.mjs`, imported and run by `tools/scripts/validate-repository.mjs`), ADR-0021 (tier dependency direction), ADR-0022 (package public exports), ADR-0024 (monorepo package taxonomy), ADR-0031 (service/package pairing), ADR-0032 (import specifier style, enforced by `pnpm imports:check`), ADR-0034 (a test lives in a `__tests__/` directory inside the folder holding the code it tests) and ADR-0036 (package shape follows archetype) all govern the member itself. `.agents/rules/versions.md` forbids a literal version in a member's `package.json`; `validate-repository.mjs` enforces it with the `LITERAL_VERSION` check. `.agents/rules/task-vocabulary.md` fixes the seven script names. `.agents/rules/workspace-layout.md` fixes where the member goes.

**Sources:**

| Source                                                                                       | What it established                                                                                                                                                           |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ls packages/os/`                                                                            | `packages/os` holds only `contracts`, `metadata`, `testing` — no `container`, no `support`                                                                                    |
| `git show --stat --oneline 8646ab6` and `c654b95`; `git merge-base` on both                  | `container` and `support` were added, then deleted; both commits are ancestors of `HEAD`, deletion last                                                                       |
| `grep -n "container\|support" pnpm-workspace.yaml`                                           | No negative glob remains — the packages are absent, not excluded                                                                                                              |
| `find packages/os/contracts/src -type f`                                                     | `token/token.class.ts`, `token/define-token.ts`, `di/scope.enum.ts`, the four provider interfaces and the five lifecycle hooks already exist                                  |
| `packages/os/contracts/src/token/define-token.ts` and its test                               | `defineToken<T>(description)` exists, validates a non-whitespace description, throws `EmptyTokenDescriptionError`                                                             |
| `.agents/specs/001-foundation-packages/requirements.md` Requirement 2                        | Token identity, type parameter, equality, serialization and empty-description rejection are **spec 001's** criteria, already implemented                                      |
| `node tools/spec/spec-status.mjs --json`                                                     | Specs root is `.agents/specs`; `002-definition-primitives` exists at stage `empty`; no slug collision; `001-foundation-packages` is at stage `tasks`                          |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`                                         | Accepted. Decisions 1–7: the five `define*` names, one Awilix adapter, v3.0.1 as test corpus, structure/implementation split, string token identity, decorators optional      |
| `apps/academorix/docs/src/plans/container-architecture-consolidation.mdx` Part 0                        | The rung ladder; Rung 0 costs two decisions — serializable structure separate from implementation, and stable string token ids                                                |
| Same plan, Part 6                                                                            | The target authoring shape: `defineFactory(DB, { inject, scope, useFactory, dispose })`, `inject: [...]` explicit, nothing reads `design:paramtypes`                          |
| Same plan, Part 9                                                                            | D-0 blocks everything; I-3 and I-4 "apply today"; I-7 recommended; D-1, I-1, R-2, R-6 open                                                                                    |
| Same plan, Part 11                                                                           | Provider interception exists in neither the current engine nor Awilix — new capability, spec 006                                                                              |
| `apps/academorix/docs/src/adr/0007-os-package-family.md` lines 49–60                                    | `container` holds `defineProvider`; `application` is a separate member for `defineApplication`, the module graph and bootstrap                                                |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md` lines 28–34, 67–77               | `@stackra/contracts` is grouped by subject, not layered; the **platform** archetype is binding for the existing `@stackra/*` members                                          |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md` Decision                                     | A test lives in `__tests__/` inside the folder holding the code under test                                                                                                    |
| `tools/scaffold/README.md` lines 3, 25, 36, 50                                               | `pnpm scaffold packages/ts-lib <name> --root=packages/os` produces `@stackra/<name>` tagged `tier:lib`                                                                        |
| `grep -n "awilix" pnpm-workspace.yaml`                                                       | No `awilix` catalog entry exists today                                                                                                                                        |
| `tools/scripts/validate-repository.mjs` (lines 200–520) and its import of `doc-standard.mjs` | The gate checks README/AGENTS, CHANGELOG/LICENSE, the Turborepo tag, catalog references, literal versions, source layout, and the ADR-0011 doc contract                       |
| `tools/scripts/doc-standard.mjs` lines 84–91                                                 | Diagnostic codes `DOC_CONTRACT_MISSING_FIELD`, `DOC_CONTRACT_BAD_RUNTIME`, `DOC_CONTRACT_UNRESOLVED`, `DOC_EXPORT_UNDOCUMENTED` are machine-emitted                           |
| Root `package.json` `scripts.verify`                                                         | `verify` runs `format:check lint typecheck test build`, then `validate`, `ci:lint`, `ci:check`, `scaffold:check`, `agents:check`, `spec:lint`, `spec:status`, `imports:check` |
| `.agents/rules/versions.md`, `task-vocabulary.md`, `workspace-layout.md`                     | Catalog-only versions; the seven script names; `packages/os/<name>` placement for `@stackra/*`                                                                                |
| `/Users/akouta/.claude/plugins/cache/figentra-sdlc/sdlc/0.2.0/ROSTER.md` lines 21–29         | The owning agents named under **Ownership** above                                                                                                                             |

## Introduction

A dependency-injection container answers two separable questions: _what is bound to what_, and _how is the bound thing built_. The deleted v3.0.1 engine fused them — the answer to the first lived inside decorator metadata that only the second could read, and only at runtime. That fusion is why a dependency graph, a documentation page and a `--why-is-this-registered` explanation were each impossible without booting the application, and why this repository currently has no wiring description at all.

This spec writes the first half down. A **Provider Definition** is a plain value returned by a plain function: it names a **Token**, a **Binding Kind**, an ordered **Injection List** of token identities and a **Scope** — its **Structural Half**, which converts to and from a serializable representation without loss — and it carries the factory function, disposer and class reference that actually build the thing — its **Implementation Half**, which stays in memory and never enters a serialized form. Creating one constructs nothing, calls nothing and registers nothing anywhere; the returned value is the entire result.

That is Rung 0 of the plan's increment ladder, and it is deliberately the whole scope. There is no resolver here, no scope tree, no disposal orchestration, no module graph, no interception and no intermediate representation. Those are rungs 1 and above, and each has its own spec. What this spec buys is that every one of them reads the same written description rather than inventing a private one — and that when a second reader of definitions arrives, the duplicated parse logic between two readers is what reveals the intermediate representation, instead of an intermediate representation being designed for a reader nobody has yet.

One piece of the surface is already built elsewhere: spec 001 delivered `Token` and `defineToken` in `@stackra/contracts`, and ADR-0009 decision 1 nonetheless lists `defineToken` among the five names the definition surface publishes. This spec resolves that by publishing token creation on one surface with one implementation — the same token, reachable from the place a definition author is already importing from.

**Users:**

- **Definition Author** — the engineer or agent writing a provider definition in an `@stackra/*` or product package.
- **Definition Reader** — a tool that reads definitions without executing the program they describe: the dependency-graph projection, a documentation page, a future compiler.
- **Downstream Spec Implementer** — the agent executing spec 003 (container runtime), 004 (application split), 005 (decorator authoring) or 006 (provider interception), each of which consumes this surface.
- **Reviewer** — `architecture-guardian` and `package-steward`, who must be able to see from the definition alone whether a binding respects tier direction and module visibility.

**Business outcome:** wiring becomes data this repository can read without running it, so the four specs that follow build against one written surface instead of each re-deriving a private one.

**In scope:** a named definition function per binding kind; the generic definition function that accepts a self-describing provider description; the structural/implementation boundary and the serialization round-trip that proves it; ordered injection lists whose entries are readable token identity strings; scope recorded explicitly with an explicit default; definition-time immutability and absence of side effects; the type relationship that carries a token's type into the value, the factory's return and the factory's parameters; and integration of the publishing member into the workspace on this repository's terms.

**Out of scope:**

- **Resolution, scope trees, disposal and the Awilix adapter** — spec 003. Rung 0 ends at the description; the first projection is Rung 1.
- **`defineModule`, `defineApplication`, the module graph and bootstrap** — spec 004 and `@stackra/application`, per ADR-0009 decision 7 and ADR-0007. (`defineHost` was listed here until ADR-0039 removed it; `defineApplication(rootModule, options)` now constructs through `ApplicationFactory`. The boundary this line draws is unchanged.)
- **The optional decorators subpath, `useDefineForClassFields` and the Metro/Babel spike** — spec 005. ADR-0009 decision 6 makes decorators a syntax _over_ this surface, so they can only follow it.
- **`defineInterceptor`** — spec 006. Plan Part 11 records interception as new capability living in the resolution layer, which does not exist until spec 003.
- **An intermediate representation, a compiler, a registry or an AST scanner** — plan Part 0 places these at rungs 3 and 4, triggered by two projections duplicating parse logic. One projection exists.
- **Re-implementing `Token` or `defineToken`** — spec 001 shipped both in `@stackra/contracts`; forking them would create the two-identities bug this architecture exists to prevent.
- **Porting the v3.0.1 engine's 8,199 source lines** — ADR-0009 decision 3 makes that code a reference implementation and behavioural test corpus, not shipped code.
- **`forwardRef` and circular-chain reporting** — plan Part 11 requires both to be preserved, but both are resolution-time behaviours; spec 003 owns them. This spec's rejection of an `undefined` injection entry (criterion 6.5) is the definition-time symptom, not the fix.

**Measurable success:** criterion **2.4** holds — a Structural Half survives a serialize-and-read-back round trip as an equal value — for a provider definition of each published binding kind; criterion **5.1** holds — creating a factory definition leaves its factory function uncalled; and criterion **10.1** holds — `pnpm verify` reports the publishing member's `format:check`, `lint`, `typecheck`, `test` and `build` tasks as passing. These three are the same statements as the criteria they name, not a second measure.

## Glossary

| Term                        | Definition                                                                                                                                                                                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Definition Package          | The workspace member that publishes the definition functions named in this document. It describes bindings; it resolves none. This is the exact string used after `THE` in the criteria below.                                                                      |
| Contracts Package           | `@stackra/contracts` — the existing member that declares `Token`, `defineToken`, `Scope`, the provider interfaces and the lifecycle hooks, delivered by spec 001.                                                                                                   |
| Workspace Quality Gate      | The repository's automated verification path: the Turborepo tasks plus `validate-repository.mjs` and the other checks the root `verify` script runs.                                                                                                                |
| Type Checker                | The TypeScript compiler as configured for this workspace, running in the `typecheck` task or in a type-level test.                                                                                                                                                  |
| Definition Author           | An engineer or agent calling a definition function to describe a binding.                                                                                                                                                                                           |
| Definition Reader           | A program that reads a Provider Definition's Structural Half without executing the application the definition describes.                                                                                                                                            |
| Provider Definition         | The value a definition function returns: one binding, described. Composed of a Structural Half and an Implementation Half.                                                                                                                                          |
| Structural Half             | The fields of a Provider Definition that describe the binding: Token Identity, Binding Kind, Injection List and Scope. Every value in it has a Serializable Representation.                                                                                         |
| Implementation Half         | The fields of a Provider Definition that build or tear down the bound thing: a factory function, a disposer, a class reference, a ready value. These stay in memory.                                                                                                |
| Binding Kind                | Which of the published kinds a Provider Definition is — a ready value, a class to construct, a factory to call, or a kind stated by a self-describing provider description.                                                                                         |
| Token                       | The identity a binding is registered under, as declared by the Contracts Package: a value carrying a description string and, at the type level, the type of the thing it resolves to.                                                                               |
| Token Identity              | The description string a Token was created with. Two Tokens created from equal description strings have equal Token Identity.                                                                                                                                       |
| Injection List              | The ordered list of dependencies a Definition Author states for a class or factory binding. Each entry is recorded in the Structural Half as an Injection Entry.                                                                                                    |
| Injection Entry             | One element of an Injection List as recorded in the Structural Half: the dependency's Token Identity, and whether the dependency is optional. A Token Identity of no value marks a dependency whose identity is unknowable when the Provider Definition is created. |
| Scope                       | The lifetime a binding is resolved under, taken from the set the Contracts Package declares (`DEFAULT`, `TRANSIENT`, `REQUEST`, with numeric values 0, 1, 2).                                                                                                       |
| Serializable Representation | A form composed only of strings, numbers, booleans, null, arrays and plain objects — one that survives being written out and read back without a function, class, symbol or host object in it.                                                                      |
| Public Entry Point          | The single import path a consumer of the Definition Package uses to reach its published symbols.                                                                                                                                                                    |
| Barrel                      | A source file whose only job is to re-export symbols declared in other files, per ADR-0010.                                                                                                                                                                         |

## Requirements

### Requirement 1: Name a binding by its kind

**User Story:** As a Definition Author, I want one named function per binding kind, so that what is being bound is stated in the call rather than inferred from the shape of an object literal.

#### Acceptance Criteria

1. WHEN a Definition Author supplies a Token and a ready value, THE Definition Package SHALL return a Provider Definition whose Binding Kind records a value binding.
2. WHEN a Definition Author supplies a class reference, THE Definition Package SHALL return a Provider Definition whose Binding Kind records a class binding.
3. WHEN a Definition Author supplies a Token and a factory function, THE Definition Package SHALL return a Provider Definition whose Binding Kind records a factory binding.
4. WHEN a Definition Author supplies a provider description that states its own Binding Kind, THE Definition Package SHALL return a Provider Definition carrying the stated Binding Kind.
5. THE Definition Package SHALL record on each Provider Definition the Token Identity that the Provider Definition is registered under.
6. IF a provider description states a Binding Kind outside the published set, THEN THE Definition Package SHALL reject the provider description with an error naming the stated Binding Kind.
7. IF a Definition Author requests a factory binding without supplying a factory function, THEN THE Definition Package SHALL reject the definition with an error naming the absent factory function.

### Requirement 2: Keep structure separable from implementation

**User Story:** As a Definition Reader, I want the describing half of a definition to survive being written out and read back, so that a tool can report on bindings without executing the program that contains them.

#### Acceptance Criteria

1. THE Definition Package SHALL record the Token Identity, the Binding Kind, the Injection List and the Scope of each Provider Definition in that Provider Definition's Structural Half.
2. THE Definition Package SHALL record each function reference and each class reference belonging to a Provider Definition in that Provider Definition's Implementation Half.
3. WHEN a Definition Reader converts the Structural Half of a Provider Definition to a Serializable Representation, THE Definition Package SHALL yield a representation composed of strings, numbers, booleans, null, arrays and plain objects.
4. WHEN a Definition Reader converts a Structural Half to a Serializable Representation and reads that representation back, THE Definition Package SHALL report the read-back Structural Half as equal to the Structural Half it was produced from.
5. IF a field of a Provider Definition's Structural Half holds a value that has no Serializable Representation, THEN THE Definition Package SHALL reject the Provider Definition at creation with an error naming that field.
6. WHEN a Definition Reader reads the Structural Half of a Provider Definition, THE Definition Package SHALL supply the Structural Half with each value in the Implementation Half uncalled.

### Requirement 3: Give each injection entry a readable identity

**User Story:** As a Definition Reader, I want a dependency list to be recoverable as strings, so that a static reader can report what a binding depends on without resolving imports or running a module.

#### Acceptance Criteria

1. THE Definition Package SHALL record each entry of an Injection List in the Structural Half as an Injection Entry that carries the dependency's Token Identity and whether the Definition Author declared the dependency optional.
2. THE Definition Package SHALL record the Injection List entries in the order the Definition Author supplied them.
3. WHERE a Definition Author binds a class reference without supplying a Token, THE Definition Package SHALL record the Token Identity as the declared name of that class reference.
4. WHEN two Provider Definitions are created under Tokens with equal Token Identity, THE Definition Package SHALL record equal Token Identity strings in both Structural Halves.
5. IF a class reference is supplied without a Token and its declared name is an empty string, THEN THE Definition Package SHALL reject the definition with an error stating that an unnamed class reference requires an explicit Token.
6. IF an Injection List entry is neither a Token nor a class reference, THEN THE Definition Package SHALL reject the definition with an error naming the position of that entry in the Injection List.

### Requirement 4: State the lifetime once, with an explicit default

**User Story:** As a Definition Author, I want the lifetime of a binding recorded on the definition itself, so that a reader learns it from the definition rather than from the container that later resolves it.

#### Acceptance Criteria

1. WHEN a Definition Author omits the Scope, THE Definition Package SHALL record the Scope as the Contracts Package's default lifetime value.
2. WHEN a Definition Author supplies a Scope, THE Definition Package SHALL record that Scope value unchanged in the Structural Half.
3. WHEN the Scope of a Provider Definition is converted to a Serializable Representation, THE Definition Package SHALL write the numeric value that the Contracts Package assigns to that Scope.
4. IF a supplied Scope value lies outside the set the Contracts Package declares, THEN THE Definition Package SHALL reject the definition with an error naming the supplied value.

### Requirement 5: Describe without doing

**User Story:** As a Downstream Spec Implementer, I want creating a definition to have no effect beyond returning a value, so that definitions can be created at module load, in a test, or twice over, without ordering becoming a correctness concern.

#### Acceptance Criteria

1. WHEN a Definition Author creates a Provider Definition carrying a factory function, THE Definition Package SHALL return the Provider Definition with that factory function uncalled.
2. WHEN a Definition Author creates a Provider Definition carrying a class reference, THE Definition Package SHALL return the Provider Definition with that class reference unconstructed.
3. WHEN a Definition Author creates a Provider Definition, THE Definition Package SHALL leave the field values of each previously created Provider Definition unchanged.
4. WHEN a Definition Author creates two Provider Definitions carrying equal Token Identity, THE Definition Package SHALL return both Provider Definitions and report success for both.
5. THE Definition Package SHALL publish each created Provider Definition through the value returned to its caller, as the sole record of that creation.
6. IF a caller assigns a new value to a field of a created Provider Definition's Structural Half, THEN THE Definition Package SHALL leave that field holding the value recorded at creation.

### Requirement 6: Take dependencies as declared, not as discovered

**User Story:** As a Definition Author shipping to a React Native runtime, I want dependencies read from what I wrote, so that the same definition behaves identically under every compiler and bundler this repository targets.

#### Acceptance Criteria

1. THE Definition Package SHALL derive each entry of a Provider Definition's Injection List from the Injection List the Definition Author supplied.
2. WHEN a Definition Author creates a class binding without supplying an Injection List, THE Definition Package SHALL record an empty Injection List.
3. WHILE the Definition Package's own TypeScript configuration enables neither `experimentalDecorators` nor `emitDecoratorMetadata`, THE Workspace Quality Gate SHALL report the Definition Package's `typecheck`, `test` and `build` tasks as passing.
4. THE Definition Package SHALL declare each of its runtime dependencies as a member of this workspace.
5. IF an Injection List entry is `undefined`, THEN THE Definition Package SHALL reject the definition with an error naming the position of that entry in the Injection List.

### Requirement 7: Carry the token's type through the definition

**User Story:** As a Definition Author, I want a mismatch between a token's type and the thing bound to it to fail at compile time, so that a wiring error is caught before anything resolves it.

#### Acceptance Criteria

1. WHEN a Definition Author binds a ready value whose type differs from the type the Token carries, THE Definition Package SHALL cause the Type Checker to report an error at that binding.
2. WHEN a Definition Author binds a factory whose return type differs from the type the Token carries, THE Definition Package SHALL cause the Type Checker to report an error at that binding.
3. WHERE an Injection List is supplied for a factory binding, THE Definition Package SHALL type the factory's parameter at each position as the type carried by the Token at the same position in the Injection List.
4. WHEN a Definition Author binds a class reference, THE Definition Package SHALL type the returned Provider Definition as producing an instance of that class reference.
5. IF a factory binding's Injection List holds more entries than the factory function declares parameters, THEN THE Definition Package SHALL cause the Type Checker to report an error at that binding.

### Requirement 8: Publish one surface, with one token implementation

**User Story:** As a Definition Author, I want every definition function to arrive from one import path, so that describing a binding does not require knowing which member each function happens to live in.

#### Acceptance Criteria

1. THE Definition Package SHALL publish, from its Public Entry Point, a definition function under each of the five names ADR-0009 decision 1 records: `defineToken`, `defineValue`, `defineClass`, `defineFactory` and `defineProvider`.
2. WHEN a Token is created through the Definition Package's Public Entry Point and a Token is created through the Contracts Package from an equal description string, THE Definition Package SHALL report the two Token Identity strings as equal.
3. THE Definition Package SHALL name each symbol it re-exports from another member explicitly at its Public Entry Point.
4. IF a top-level export of the Definition Package carries no documentation block, THEN THE Workspace Quality Gate SHALL report a failure naming that export.
5. IF a Barrel of the Definition Package declares a symbol rather than re-exporting one, THEN THE Workspace Quality Gate SHALL report a failure naming that Barrel.

### Requirement 9: Join the workspace on this repository's terms

**User Story:** As a Reviewer, I want the publishing member to be indistinguishable in shape from the members already here, so that the checks the repository already runs apply to it without exception.

#### Acceptance Criteria

1. THE Definition Package SHALL define scripts named `build`, `typecheck`, `lint`, `test`, `format`, `format:check` and `clean`.
2. THE Definition Package SHALL reference each external dependency through a catalog entry declared in `pnpm-workspace.yaml`.
3. THE Definition Package SHALL carry a `README.md`, an `AGENTS.md`, a `CHANGELOG.md` and a `LICENSE`.
4. THE Definition Package SHALL declare the library tier tag in its Turborepo member configuration.
5. THE Definition Package SHALL place each test file in a `__tests__` directory inside the folder holding the code that test exercises.
6. IF the Definition Package pins a literal version for an external dependency, THEN THE Workspace Quality Gate SHALL report a failure naming that dependency.
7. IF a source file of the Definition Package omits one of the five fields of its file contract block, THEN THE Workspace Quality Gate SHALL report a failure naming that source file.

## Non-Functional Requirements

### Requirement 10: Verification

**User Story:** As a Reviewer, I want the evidence that this surface behaves as written to be produced by the same command everything else is checked with, so that "it works" means the same thing here as elsewhere in the repository.

#### Acceptance Criteria

1. WHEN the repository's `verify` command runs, THE Workspace Quality Gate SHALL report the Definition Package's `format:check`, `lint`, `typecheck`, `test` and `build` tasks as passing.
2. THE Definition Package SHALL carry, for each of the five published definition functions, at least one test asserting a Provider Definition is returned for a well-formed call.
3. THE Definition Package SHALL carry, for each rejection criterion in Requirements 1 through 6, at least one test asserting the stated rejection.
4. THE Definition Package SHALL carry, for each criterion in Requirement 7, at least one type-level test asserting the stated Type Checker outcome.
5. IF a test of the Definition Package requires a running process other than the test runner, THEN THE Definition Package SHALL report that test as a design finding rather than as a passing test.

## Assumptions

Recorded in place of questions, for correction in one pass:

1. **`defineToken` is re-published, not re-implemented.** ADR-0009 decision 1 lists `defineToken` among the container's five names, while plan Part 5 and the shipped code place `Token`/`defineToken` in `@stackra/contracts` (spec 001, Requirement 2). Criterion 8.2 resolves this as one implementation reachable from two paths. If the intent was instead that the Definition Package owns the token and Contracts drops it, this spec and spec 001 both change.
2. **`defineProvider` is the generic entry point** — it accepts a provider description that states its own kind (including the `Provider` union the Contracts Package already declares) and normalizes it to the same Provider Definition shape as the three named functions. No source in the repository or the plan shows a `defineProvider` call site, so this is the reading of ADR-0009 decision 1 under which each of the five names carries distinct work.
3. **The Definition Package is the `container` member.** ADR-0007 assigns `defineProvider` to `container`, so this spec's output most likely lands at `packages/os/container` as `@stackra/container`, with spec 003 adding the resolver to the same member. `design.md` confirms the placement; if the definitions should instead be their own member, that is an `architecture-guardian` call to make before design.
4. **A class reference used as its own token takes its identity from its declared class name** (criterion 3.3), with unnamed classes rejected (3.5). The residual exposure is a minifier renaming a class in a build that also reads definitions statically — a build-configuration concern, not a definition-time one, and out of scope here.
5. **`dispose` sits in the Implementation Half.** Plan Part 6 shows `dispose` beside `useFactory` under the implementation line. Requirement 2 therefore does not require a disposer to be serializable, and disposal _behaviour_ belongs to spec 003.
6. **The seven blocking decision labels in plan §A.2 — D-0, D-1, I-3, I-4, I-7, R-2, R-5 — are not traceable by label.** ADR-0009 covers their substance (decisions 1, 2, 4, 5, 6 and the two clarifications) but names none of the labels, so confirming coverage requires reading both documents side by side. This spec relies on ADR-0009's numbered decisions and cites the labels only through the plan. Recorded as a gap, deliberately not fixed here — amending the ADR to carry the labels is `docs-governance` work.
7. **Rejections are thrown at creation, not accumulated.** Every `IF … THEN … reject` criterion above assumes an error raised by the definition call itself, matching `EmptyTokenDescriptionError` in the Contracts Package. A collected-diagnostics model would change the shape of every rejection criterion.
8. **No new catalog entry is needed.** A definition-only surface has no external runtime dependency (criterion 6.4), and `awilix` — absent from the catalogs today — first becomes necessary in spec 003.
9. **The v3.0.1 test corpus is recoverable but not required here.** ADR-0009 decision 3 designates it the behavioural specification; its 26 test files are reachable at commit `8646ab6` though absent from the working tree. The parts that bear on definitions are small, and the parts that matter — provider precedence, module visibility, lifecycle order, circular-chain reporting, request isolation — are resolution behaviours belonging to specs 003 and 004.

### Amendment 3 — criterion 3.1 and the Injection List glossary entry, against ADR-0009 Decision 4

**Decided:** 2026-09-24, by the repository owner, when ADR-0009 Decision 4 was corrected.

Criterion 3.1 read "record each entry of an Injection List **as a Token Identity string** in the
Structural Half", and the Glossary's Injection List row said the same. ADR-0009 Decision 4 —
Accepted, and amended the same day — fixes the entry as `{ token: string | null; optional: boolean }`.
A string cannot carry the second field, so the criterion and the ADR could not both be satisfied.

The criterion now says the entry **carries** the Token Identity rather than **is** one, and a new
Glossary term names the element. Nothing else moves: the Structural Half is still exactly six
fields, `inject` is still ordered, and the identity is still a string where one exists.

**Why the entry shape rather than a parallel `optional: number[]`.** Two arrays that must stay in
step are an invariant nothing structural enforces — `inject.length` and the largest index in
`optional` can disagree with no type error — and a sentinel inside `inject` ages badly the first
time a position has a second reason to carry no identity. ADR-0009 Decision 4 records the same
reasoning and the same rejection.

**How this was found.** Two designs hit the limit from opposite directions without seeing each
other: spec 003 needed `optional(REF)` and `forwardRef(() => REF)`, where a deferred entry's
identity is unknowable at definition time; spec 005 needed `@Inject` on a field. Neither is
expressible against a bare string. Independent convergence is why this was treated as a real gap
rather than one agent's preference.

**What this does not settle.** Spec 005's field injection remains open: an Injection Entry carries
an optional flag, not a property name, so a property is still not a position. That needs its own
decision, and ADR-0009 Decision 4's closing clause makes adding a structural field a spec-level
change amended into the ADR in the same edit.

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

Two criteria name a technology deliberately, under the "externally fixed contract" exception to the solution-free rule: criterion 6.3 names the two TypeScript compiler flags, because ADR-0009 decision 6's whole content is that neither is enabled and a flag has no vendor-neutral restatement; and criterion 8.1 names the five `define*` function names, because those names are themselves the contract ADR-0009 decision 1 fixed, and a criterion that avoided them could not be checked.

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

> **Amended by spec 013 (keyed-provider-resolution), 2026-09-24.** ADR-0038 adds a fourth
> Binding Kind, `defineKeyed`, to the published set this spec closes. Spec 013 owns that kind
> end to end — its definition, resolution and configuration shape — and extends this document
> rather than renumbering it, because specs 003, 004 and 006 cite these criterion numbers.
