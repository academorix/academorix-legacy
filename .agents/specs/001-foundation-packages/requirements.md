# Requirements Document

## Intake

**Problem:** `packages/os/` is empty, so the dependency-injection work ADR-0009 decides
cannot begin — there is no vocabulary to compile against, no metadata operations, and no
shared test support. The problem is the absent foundation, not "create three packages".

**Risk class:** standard — three interacting members publishing a type contract that every
later package compiles against. No money, credentials or personal data, so not critical;
far more than one reversible behaviour, so not low.

**Lifecycle path:** full spec, both review gates. A `--quick` path was rejected because the
contracts surface is irreversible once a second package imports it: a renamed symbol or a
changed `Scope` value becomes a breaking change for every consumer, and that is exactly the
class of decision the design gate exists to catch before it ships.

## Introduction

`packages/os/` is empty. Nothing in the platform-primitives tier exists yet, and the
dependency-injection work described by ADR-0009 cannot begin until three packages do:
a package that declares the dependency-injection vocabulary every other tier compiles
against, a package that reads and writes class metadata, and a package that supplies
shared test support.

These three are the closure that everything else waits on. The container cannot be
written without the vocabulary; the vocabulary cannot be tested without test support;
neither can be built without metadata operations. They are also the part of the
architecture that does not change no matter how the still-open questions resolve — a
container built on any engine, authored in any syntax, compiled by any future pipeline,
needs the same three.

Two of the three have prior art outside this repository that can be adopted rather than
written from nothing. The third has prior art that is predominantly unrelated to
dependency injection and must therefore be rebuilt to a much smaller surface.

The vocabulary is a published contract: once a second package compiles against it,
changing a name or a numeric value is a breaking change for every consumer. This spec
therefore treats the surface list, the scope values and the token identity rule as
invariants to be pinned by tests, not as implementation details.

**In scope:** the dependency-injection vocabulary surface and its export discipline;
token identity; class-metadata operations; the shared test-support surface and its
runtime partitioning; workspace integration for all three members (task names, version
declaration, module format, tier placement); adoption hygiene for members brought in from
outside the repository.

**Out of scope:**

- The container itself and application composition — those depend on this closure and are
  separate specs.
- Provider interception — new capability, deferred to its own spec.
- Any authoring syntax that relies on decorator metadata emission — optional per ADR-0009
  and gated by a separate toolchain proof.
- Persistence, deployment or compiler concerns — unrelated tiers.
- Migrating the previously-removed container package — it was deleted deliberately; this
  is a fresh build.

## Glossary

| Term                    | Definition                                                                                                                                                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Foundation Closure      | The set of three platform-primitive members delivered by this spec, addressed together when a requirement applies to each of them.                                                                                                                     |
| Contracts Package       | The platform-primitive member that declares the dependency-injection vocabulary: descriptor types, module metadata types, lifecycle hook types, resolver interfaces, discovery interfaces, scope values and tokens.                                    |
| Metadata Package        | The platform-primitive member that defines, reads, updates, tests for and removes metadata attached to a class or a class member.                                                                                                                      |
| Testing Package         | The platform-primitive member that supplies shared test support: a test-runner preset, runtime-neutral helpers, and rendering helpers for browser and native targets.                                                                                  |
| Workspace Quality Gate  | The repository's combined lint, format-check, type-check and validation step, run as the task names the repository task vocabulary defines. A requirement that names the Workspace Quality Gate is satisfied when the gate reports the stated failure. |
| Approved Surface List   | The enumerated set of symbol names the Contracts Package exports from its root entry point, fixed by review before implementation begins.                                                                                                              |
| Excluded-Framework List | The set of third-party frameworks the platform-primitives tier is forbidden to depend on, recorded in the repository's architecture decision records.                                                                                                  |
| Barrel                  | A source file whose only content is re-exports of symbols declared in sibling files.                                                                                                                                                                   |
| Token                   | A typed identifier used to request a dependency, carrying both a runtime identity and the type of the value the identity resolves to.                                                                                                                  |
| Token Identity          | The value by which two tokens are compared for equality, and the value that appears when a token is written into a serialized representation.                                                                                                          |
| Scope Value             | The numeric constant distinguishing the default, transient and request lifetimes of a resolved dependency.                                                                                                                                             |
| Provider Descriptor     | A declaration of how one dependency is produced, distinguishing production from an existing value, a class, a factory, or another token.                                                                                                               |
| Lifecycle Hook          | A declared interface a dependency may implement to be called at a defined point in an application's startup or shutdown.                                                                                                                               |
| Catalog Reference       | A dependency version expressed as a pointer to the workspace's central version catalog rather than as a literal version range.                                                                                                                         |
| Tier Tag                | The workspace marker that declares which other tiers a member may depend on and which may depend on the member.                                                                                                                                        |
| Entry Point             | A path at which a consumer may import from a member, as declared by the member's package manifest.                                                                                                                                                     |

## Requirements

### Requirement 1: Publish the dependency-injection vocabulary

**User Story:** As an engineer building the container, I want one package that declares every dependency-injection type, so that the container and its future consumers compile against a single agreed vocabulary instead of redeclaring types that then drift.

#### Acceptance Criteria

1. THE Contracts Package SHALL export every symbol named in the Approved Surface List from the package root Entry Point.
2. WHEN a consumer imports a symbol named in the Approved Surface List, THE Contracts Package SHALL resolve the import from the package root Entry Point without a path segment below the package root.
3. IF a consumer imports a symbol absent from the Approved Surface List from the package root Entry Point, THEN THE Contracts Package SHALL cause the consumer's type check to report an error.
4. THE Contracts Package SHALL assign the Scope Value 0 to the default lifetime, 1 to the transient lifetime and 2 to the request lifetime.
5. IF a Scope Value differs from the assignment stated in criterion 1.4, THEN THE Contracts Package SHALL report a failing test.
6. THE Contracts Package SHALL declare four Provider Descriptor forms, distinguishing production from an existing value, from a class, from a factory, and from another Token.
7. THE Contracts Package SHALL declare five Lifecycle Hook interfaces covering module initialisation, module destruction, application bootstrap, pre-shutdown notification and shutdown.
8. THE Contracts Package SHALL declare no entry in the `dependencies` field or the `peerDependencies` field of the Contracts Package manifest naming a package outside the repository, other than the type declarations of the language runtime.

### Requirement 2: Give tokens a stable, serializable identity

**User Story:** As an engineer writing a tool that reads definitions without executing them, I want a token's identity to be the description supplied at creation, so that a dependency list can be recovered from source text rather than from a running program.

#### Acceptance Criteria

1. WHEN a Token is created with a description string, THE Contracts Package SHALL set the Token Identity to that description string.
2. THE Contracts Package SHALL carry the type of the value a Token resolves to as a parameter of the Token's own type.
3. WHEN two Tokens are created with equal description strings, THE Contracts Package SHALL report the two Tokens as having equal Token Identity.
4. WHEN a Token Identity is written into a serialized representation, THE Contracts Package SHALL write the description string supplied at creation.
5. IF a Token is created with an empty description string, THEN THE Contracts Package SHALL reject the creation with an error naming the empty description.

### Requirement 3: Keep the vocabulary readable one symbol at a time

**User Story:** As a reviewer, I want each declaration to sit in its own named file, so that a change to one type is visible as a change to one file in a diff rather than as a line inside a shared module.

#### Acceptance Criteria

1. THE Contracts Package SHALL declare exactly one exported symbol in each source file that is not a Barrel.
2. THE Contracts Package SHALL name each source file that is not a Barrel as the kebab-case form of the exported symbol followed by a suffix naming the kind of declaration.
3. THE Contracts Package SHALL name each re-exported symbol explicitly in every Barrel.
4. IF a source file that is not a Barrel exports two or more symbols, THEN THE Workspace Quality Gate SHALL report a failure naming that source file.
5. IF a Barrel declares a symbol rather than re-exporting a symbol, THEN THE Workspace Quality Gate SHALL report a failure naming that Barrel.
6. IF a Barrel re-exports without naming each re-exported symbol, THEN THE Workspace Quality Gate SHALL report a failure naming that Barrel.

### Requirement 4: Read and write class metadata

**User Story:** As an engineer implementing an authoring syntax that annotates classes, I want typed operations over class metadata, so that annotation and reflection do not each reimplement access to the same store.

#### Acceptance Criteria

1. THE Metadata Package SHALL expose operations to define metadata, read metadata, read every metadata key for a target, update metadata, test for metadata, test for own metadata, and remove metadata.
2. WHEN metadata is defined for a target and a key, THE Metadata Package SHALL return the defined metadata for a subsequent read using the same target and the same key.
3. WHEN metadata is read for a target whose prototype chain carries the key, THE Metadata Package SHALL return the metadata found on the prototype chain.
4. WHEN own metadata is tested for a target that inherits the key without declaring the key, THE Metadata Package SHALL report the key as absent.
5. IF metadata is read for a target and key carrying no metadata, THEN THE Metadata Package SHALL return an undefined value rather than raising an error.
6. THE Metadata Package SHALL declare no entry in the `dependencies` field or the `peerDependencies` field of the Metadata Package manifest naming another member of the repository.

### Requirement 5: Supply test support without forcing rendering dependencies

**User Story:** As an engineer testing a package with no user interface, I want test support that does not drag in browser or native rendering libraries, so that a package unrelated to rendering does not install or compile them.

#### Acceptance Criteria

1. THE Testing Package SHALL expose a runtime-neutral Entry Point, a browser-rendering Entry Point and a native-rendering Entry Point as separate paths.
2. THE Testing Package SHALL expose a test-runner preset that another member extends to inherit the repository's shared test configuration.
3. WHILE only the runtime-neutral Entry Point is imported, THE Testing Package SHALL resolve without a rendering peer dependency installed.
4. WHERE the browser-rendering Entry Point is imported, THE Testing Package SHALL declare the browser rendering libraries as peer dependencies of that Entry Point.
5. IF the Testing Package declares a dependency on a framework named in the Excluded-Framework List, THEN THE Workspace Quality Gate SHALL report a failure naming that framework.
6. IF an Entry Point of the Testing Package is imported without its declared peer dependencies installed, THEN THE Testing Package SHALL report an error naming the missing peer dependency.

### Requirement 6: Integrate each member into the workspace on the repository's terms

**User Story:** As an engineer running the repository's build, I want these three members to behave like every other member, so that one command builds, checks and tests the whole workspace without special cases.

#### Acceptance Criteria

1. THE Foundation Closure SHALL expose the task names the repository task vocabulary defines, in each member that has work for that task to do.
2. WHEN the workspace install command runs, THE Foundation Closure SHALL resolve every declared dependency without an unmet dependency.
3. THE Foundation Closure SHALL express each third-party dependency version as a Catalog Reference.
4. IF a member of the Foundation Closure expresses a third-party dependency version as a literal version range, THEN THE Workspace Quality Gate SHALL report a failure naming that member and that dependency.
5. THE Foundation Closure SHALL declare each Entry Point as an ECMAScript module path and a type declaration path.
6. IF a member of the Foundation Closure declares a CommonJS Entry Point, THEN THE Workspace Quality Gate SHALL report a failure naming that member.
7. THE Foundation Closure SHALL carry the Tier Tag that permits libraries and applications to depend on the member and forbids the member from depending on a service.

### Requirement 7: Adopt outside packages without importing their repository machinery

**User Story:** As an engineer maintaining the workspace, I want an adopted package to arrive carrying only its source and tests, so that a second lockfile or a competing formatter configuration does not silently override the repository's own.

#### Acceptance Criteria

1. THE Foundation Closure SHALL exclude a dependency lockfile from every member.
2. THE Foundation Closure SHALL exclude compiled build output from version control in every member.
3. IF a member of the Foundation Closure carries a git-hook, formatter, linter, commit-message or test-runner configuration of its own, THEN THE Workspace Quality Gate SHALL report a failure naming that configuration file.
4. THE Foundation Closure SHALL identify each member by a package name within the repository's platform-primitive scope.
5. IF a member of the Foundation Closure declares a source-repository, homepage or issue-tracker location belonging to a different repository, THEN THE Workspace Quality Gate SHALL report a failure naming that member.
6. WHEN a member is adopted from outside the repository, THE Foundation Closure SHALL convert that member's tests to the repository's test runner.

## Non-Functional Requirements

### Requirement 8: Verification

**User Story:** As a reviewer, I want the closure to be provably complete before the container depends on it, so that a failure in the container is never traced back to an unfinished foundation.

#### Acceptance Criteria

1. WHEN the repository verification command runs, THE Foundation Closure SHALL complete type checking with zero reported errors.
2. WHEN the repository verification command runs, THE Foundation Closure SHALL complete every test suite with zero reported failures.
3. THE Contracts Package SHALL provide a type-level test asserting the shape of every symbol in the Approved Surface List.
4. THE Contracts Package SHALL provide a runtime test asserting each Scope Value stated in criterion 1.4.
5. IF a member of the Foundation Closure reports a type error or a test failure, THEN THE Workspace Quality Gate SHALL report a failure naming that member.

## Amendments

### Amendment 1 — criteria 1.8 and 4.6 scoped to the runtime dependency surface

**Decided:** 2026-09-24, by the repository owner, during the spec-001 implementation audit.

Both criteria were unsatisfiable against the member scaffold this same document mandates in
criterion 6.1, and an audit correctly refused to mark tasks 4.3 and 6.4 complete because of it.

- **1.8** forbade any outside-repository dependency other than language-runtime type
  declarations. Every member in this repository carries `typescript`, `vitest`, `oxlint` and
  `oxfmt` — outside packages, none of them type declarations.
- **4.6** forbade any dependency on another repository member. Every member takes
  `@stackra/typescript-config` as `workspace:*`, which is exactly that.

Both now bind the `dependencies` and `peerDependencies` fields only. That is the surface a
consumer inherits when it installs the package, which is what both criteria were written to
protect; `devDependencies` is the toolchain the member is built with and reaches no consumer.

**What this deliberately does not weaken.** Criterion 5.5 — the Excluded-Framework List —
stays unscoped, and covers `devDependencies` as well. Narrowing 1.8 and 4.6 must not become a
route for a framework named in that list to reappear in a member's development dependencies;
5.5 is the check that keeps it shut.

**Numbering is unchanged.** Both criteria keep their numbers and their subjects, so every
`**Validates:**` line in `design.md` and every `_Requirements:_` trailer in `tasks.md` still
resolves to the same obligation, now stated satisfiably.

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
