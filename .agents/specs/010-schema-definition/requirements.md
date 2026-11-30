# Requirements Document

## Intake

**Problem:** This repository has no way to describe the shape of a value that the TypeScript compiler never saw. Every value that enters a process from outside it — a parsed request body, a configuration file, a content payload from an external vendor, a row read back from storage — is typed by assertion today, because nothing in the tree turns a declared shape into a decision about a concrete value. The second consequence is larger than the first: specs 002 through 006 build the machinery that _produces_ definitions, and nothing specified consumes them. A definition that no reader validates, and no compiler reads, is a value that happens to exist. `schema` is the head of the chain (`schema` → `ir` → `registry` → `compiler`) that ends that state, and it is the only member of that chain with no upstream of its own.

**Risk class:** standard — nine interacting capabilities publishing a type surface and a validation surface that specs 011 and 012 build against directly, plus every Wave 2 and Wave 3 member that describes a persisted or transmitted shape. The structural commitment it makes (a schema definition is inert data and holds no function reference) is expensive to retrofit once consumers hold definitions, which is why it is written down before implementation rather than discovered during it.

It is deliberately **not** classified critical. The member is private and unpublished, holds no persistent state, reaches no network, decides no permission, and stores no credential or personal data. One condition would flip that classification and is recorded here so it is a decision rather than an omission: **the first consumer that makes a Schema Definition the sole gate on untrusted input arriving from outside the process is a critical-class change**, and it carries that classification in its own spec — an under-reporting validator at that point is an input-validation hole. Nothing in this spec's scope is that consumer.

**Lifecycle path:** full spec, both review gates. Two downstream specs (011, ir and registry; 012, the compiler) consume this surface, and at least eleven later members describe shapes with it. The design gate is where the shape of a Schema Definition is agreed once rather than thirteen times.

## Discovery

**Current behaviour:**

Nothing in this repository describes or validates a data shape. `packages/os/` contains exactly four entries — `README.md`, `contracts`, `metadata` and `testing` — and no `schema` directory exists. No workspace member publishes a validation function, a field description, a constraint, or any value describing the shape of another value.

No third-party validation library is available to build one from: `pnpm-workspace.yaml` contains no catalog entry for `zod`, `valibot`, `arktype`, `typebox` or `json-schema`, under the default catalog or any of the eight named catalogs (`build`, `docs`, `backend`, `frontend`, `mobile`, `ci`, `quality`, `release`). A schema member therefore begins from nothing in both directions — no prior art in the tree, and no pinned dependency to wrap.

What _does_ exist is the vocabulary the schema member must not duplicate. `@stackra/contracts` is on disk with 44 source files grouped by subject (`container/`, `di/`, `discovery/`, `lifecycle/`, `token/`), publishing `Token`, `defineToken`, `Scope`, the provider interfaces, `InjectionToken`, `Type`, `Abstract`, `IContainerResolver` and the lifecycle hooks. Its `package.json` declares `"private": true`, a single `"."` export, catalog-only devDependencies, and the seven task names this repository fixes. It is the worked example of what a conforming `@stackra/*` member looks like today.

Two decisions constrain the member's content before a line of it is written, and neither is currently satisfied by anything on disk. ADR-0037 sorts `define*` verbs into three families and states that a **definition verb**'s returned value "must be readable without running anything, because a compiler reads it at build time. It therefore holds no function references at all — not even deferred ones." ADR-0009 decision 4 states the weaker form for the DI family — structure separable from implementation — and decision 5 fixes stable string identity as the property that lets a static reader recover a graph. A schema definition sits under the stricter of the two.

**Repository topology:**

A new `@stackra/*` member lands at `packages/os/<name>/`. `tools/scaffold/README.md` names `packages/ts-platform` as the kind for the platform archetype in its structured shape — `core/` plus ecosystem entry points and subpath `exports` — landing under `packages/os` with scope `@stackra`, archetype `platform` and tier `tier:lib`. `packages/ts-lib` is the same archetype flat, for a package that is one `src/index.ts` over one API. Which of the two this member takes is a shape question `design.md` settles; that a schema member is the **platform** archetype and therefore has no `presentation/` directory is settled already, by ADR-0036 and the binding half of `apps/academorix/docs/src/standards/package-archetypes.mdx`.

The tier tag lives in a per-member `turbo.jsonc` — `packages/os/contracts/turbo.jsonc` is `{"extends": ["//"], "tags": ["tier:lib"]}` — not in the member's `package.json`.

**Dependencies:**

- `@stackra/contracts` (`packages/os/contracts/package.json`, name `@stackra/contracts`, version `0.0.0`, `private: true`, ESM-only, single `"."` export). It already publishes `Token`, `defineToken` and the `EmptyTokenDescriptionError` this document's identity rules mirror.
- `@stackra/typescript-config` as `workspace:*`, plus `@types/node` (`catalog:`), `oxfmt` and `oxlint` (`catalog:quality`), `typescript` (`catalog:build`) and `vitest` (`catalog:quality`) — the devDependency set every existing `@stackra/*` member declares, all by catalog reference.
- **No runtime dependency is pinned today.** If `design.md` proposes wrapping an existing validation library, a catalog entry must be added first, and `dependency-steward` owns that entry. This spec neither requires nor forbids such a library; it requires only behaviours that either route can satisfy.

**Ownership:**

`architecture-guardian` owns the placement of the new member, its tier direction, and the boundary against `@stackra/contracts` (blocking). `package-steward` owns its layout, barrels and export subpaths and blocks on a new package or subpath. `dependency-steward` owns any catalog entry a validation library would need. `test-engineer` owns what the test level proves and blocks on an untested failure path — the failure paths in Requirements 4, 5 and 6 are the ones that matter here. `docs-governance` owns the ADR amendment Requirement 9 names.

**Constraints:**

ADR-0037 (Accepted) sorts the `define*` verbs into three families, fixes the no-function-reference rule for the definition family, and requires that adding a verb names its family and its owning member in the same change. It names no schema verb in any family, and its "What this does not do" section states that it creates none — so the verb this spec's Requirement 1 describes is **not yet authorised by an accepted decision**. Requirement 9.5 makes obtaining that authorisation a condition of the member publishing the verb, rather than leaving the gap to be discovered at review. ADR-0009 (Accepted) fixes stable string identity and the structure/implementation split. ADR-0007 names `schema` as a Wave 1 member owning "Schema definitions and validation". ADR-0035 records the two kinds of contract boundary and resolves the `@stackra/contracts` naming collision. ADR-0036 and `apps/academorix/docs/src/standards/package-archetypes.mdx` fix the platform archetype's shape. ADR-0004, ADR-0010, ADR-0011, ADR-0021, ADR-0022, ADR-0024, ADR-0031, ADR-0032 and ADR-0034 govern the member itself as they govern every other. `.agents/rules/versions.md` forbids a literal version in a member's `package.json`; `.agents/rules/task-vocabulary.md` fixes the seven script names; `.agents/rules/workspace-layout.md` fixes where the member goes.

One constraint sits outside this repository and is recorded because it governs the shape of the answer: the standing rule against **a runtime schema/resource engine, SDUI, and JSONB-for-everything**, in favour of **coded resources plus build-time codegen**. That rule lives in the operator's global rules directory, not in `.agents/rules/`, and it is written against a different repository's architecture plan. Its substance still decides Requirement 8 here: the set of field types and constraint kinds is closed and coded, and only the schemas are data.

**Sources:**

| Source                                                                                                   | What it established                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ls packages/os`                                                                                         | Four entries: `README.md`, `contracts`, `metadata`, `testing`. No `schema` directory exists.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `find packages/os/contracts/src -type f`                                                                 | 44 files grouped by subject: `container/`, `di/`, `discovery/`, `lifecycle/`, `token/`. `token/define-token.ts`, `token/token.class.ts` and `token/empty-token-description.error.ts` exist.                                                                                                                                                                                                                                                                                                                      |
| `packages/os/contracts/package.json`                                                                     | `private: true`, version `0.0.0`, one `"."` export, the seven task names, catalog-only devDependencies                                                                                                                                                                                                                                                                                                                                                                                                           |
| `grep -n "zod\|valibot\|arktype\|typebox\|json-schema" pnpm-workspace.yaml` — no output                  | No validation library is pinned in any catalog                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `grep -n "^catalogs:" -A… pnpm-workspace.yaml`                                                           | Catalogs present: default plus `build`, `docs`, `backend`, `frontend`, `mobile`, `ci`, `quality`, `release`                                                                                                                                                                                                                                                                                                                                                                                                      |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`, Decision 1 (read at its 20-spelling revision) | Three `define*` families; a definition verb's value "holds no function references at all — not even deferred ones"; the Definition-verb members listed are `defineConfig`, `defineEvent`, `defineContract`, `defineProject`. **No schema verb appears in any of the three families.** The same revision's Context table records `defineProject` as Vitest's, not this repository's, while Decision 1 still lists it as a Definition verb — an inconsistency inside that ADR, reported and not worked around here |
| Same ADR, "What this does not do" and Decision 1's closing sentence                                      | The ADR creates no verb; adding one names its family and its owning member in the same change                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`, decisions 4 and 5                                  | Structure separable from implementation; stable string token identities, because "a static reader cannot recover a dependency list without full import resolution"                                                                                                                                                                                                                                                                                                                                               |
| `apps/academorix/docs/src/adr/0007-os-package-family.md` lines 53–56                                                | Wave 1 names `schema` ("Schema definitions and validation"), `ir`, `registry`, `compiler` — one line each, no further decision                                                                                                                                                                                                                                                                                                                                                                                   |
| `apps/academorix/docs/src/adr/0035-contract-packages.md`, "The two kinds of boundary"                               | `@stackra/contracts` is the **in-process** boundary between a library and its callers, breaking when a caller upgrades; it is a type vocabulary, not a wire contract                                                                                                                                                                                                                                                                                                                                             |
| `apps/academorix/docs/src/standards/package-archetypes.mdx`, "Platform packages — Binding"                          | Platform is binding for `@stackra/{contracts,metadata,testing}`; no `presentation/`; three conformant `src/` shapes; ecosystem entry points are not presentation                                                                                                                                                                                                                                                                                                                                                 |
| `tools/scaffold/README.md`, kinds table                                                                  | `packages/ts-platform` → `packages/os`, scope follows the root, archetype `platform`, tier `tier:lib`; `packages/ts-lib` is the flat variant                                                                                                                                                                                                                                                                                                                                                                     |
| `packages/os/contracts/turbo.jsonc`                                                                      | The tier tag is a per-member `turbo.jsonc` carrying `"tags": ["tier:lib"]`                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Root `package.json` `scripts.verify`                                                                     | `verify` = `turbo run format:check lint typecheck test build`, then `validate`, `ci:lint`, `ci:check`, `scaffold:check`, `agents:check`, `spec:lint`, `spec:status --check`, `imports:check`                                                                                                                                                                                                                                                                                                                     |
| `node tools/spec/spec-status.mjs --json`                                                                 | Specs root is `.agents/specs`; `010-schema-definition` exists at stage `empty`; no slug collision; `011` and `012` also exist at stage `empty`                                                                                                                                                                                                                                                                                                                                                                   |
| `apps/academorix/docs/src/plans/os-package-roadmap.mdx`, "The blocking hole"                                        | 010 is `schema`, depends on 002, and heads the chain 010 → 011 → 012; "until 012 exists, every definition specs 002–006 produce is inert"                                                                                                                                                                                                                                                                                                                                                                        |
| `.agents/specs/002-definition-primitives/requirements.md`, Glossary                                      | The established vocabulary: **Token**, **Token Identity**, **Provider Definition**, **Structural Half**, **Serializable Representation**. The string "Provider Descriptor" appears zero times in that document.                                                                                                                                                                                                                                                                                                  |
| `grep -n "schema" .agents/specs/008-content-platform/requirements.md`                                    | Spec 008 defers "generating a provider's schema from a Content Definition" to the compiler and requires only that a stale vendor schema is reported — no overlap with this spec                                                                                                                                                                                                                                                                                                                                  |
| `ls .agents/rules/`                                                                                      | Six files: `README.md`, `concurrent-sessions.md`, `secrets.md`, `task-vocabulary.md`, `versions.md`, `workspace-layout.md`. **There is no `.agents/rules/not-built-yet.md`.**                                                                                                                                                                                                                                                                                                                                    |
| `/Users/akouta/.claude/plugins/cache/figentra-sdlc/sdlc/0.2.0/ROSTER.md`                                 | The owning agents named under **Ownership** above, and which of them block                                                                                                                                                                                                                                                                                                                                                                                                                                       |

## Introduction

A program has two kinds of shape. One is the shape the compiler checks — a TypeScript interface, a class, a generic parameter — and it is gone by the time the program runs. The other is the shape of a value the program did not construct: a body it parsed, a file it read, a payload a vendor sent. The compiler never saw that value, so its type is whatever the nearest assertion claims, and the claim is checked by nobody.

`@stackra/schema` writes the second kind down. A **Schema Definition** is a plain value naming a set of **Fields**; each Field names a **Field Type**, whether it is required, and zero or more **Constraints**, each Constraint being a named **Constraint Kind** with serializable parameters. The whole value is composed only of strings, numbers, booleans, null, arrays and plain objects. It holds no function — not a custom validator, not a refinement callback, not a lazy default, not a transform — because a build-time reader must be able to take it, write it out, and read it back without executing the program that declared it. That prohibition is this spec's sharpest requirement and its most consequential, because every convenience a schema library normally offers is a function reference in disguise.

Separating the data from the code that reads it is what keeps this a description rather than an engine. The **Schema Validator** is ordinary code: it holds the closed, published set of Constraint Kinds, and it applies them. A Schema Definition cannot introduce a new Constraint Kind, because a new Constraint Kind is a change to the validator and, downstream, to the compiler that must emit for it. So a schema arriving from a database at run time buys nothing — the validator would not know what to do with any kind it did not already ship. This is the coded-resources-plus-build-time-codegen shape, stated as a property rather than as a prohibition.

The other half of the work is being wrong usefully. A validator that returns `false` tells a caller that something is wrong and leaves them to find it. A **Violation** here names the **Field Path** it occurred at and the **Constraint Kind** that failed, and a **Validation Report** carries one per failing Field rather than stopping at the first, so a caller correcting an input corrects it once.

What this spec does not decide is as load-bearing as what it does. The **intermediate representation** a Schema Definition is lowered into is spec 011's, together with the registry that resolves identities and reports duplicates across a collection. The **Encore target** a compiler emits is spec 012's. This spec's job is to be the thing those two read, and to be finished before either starts.

**Users:**

- **Schema Author** — the engineer or agent declaring a Schema Definition in an `@stackra/*` or product package.
- **Schema Consumer** — code that applies a Schema Definition to a value at run time to decide whether the value conforms.
- **Definition Compiler** — the build-time reader specs 011 and 012 build: it takes a Schema Definition's Serializable Representation and emits an artefact from it, without executing the Schema Consumer's program.
- **Downstream Spec Implementer** — the agent executing spec 011 (`ir` and `registry`) or spec 012 (`compiler`), each of which consumes this surface directly.
- **Reviewer** — `architecture-guardian` and `package-steward`, who must be able to see from a Schema Definition alone whether it respects the definition-verb family's constraints and the boundary against `@stackra/contracts`.

**Business outcome:** a value arriving from outside a process can be checked against a written shape, and that same written shape can be read by a build-time tool — so the chain that makes specs 002 through 006 worth building has its first link.

**In scope:** a schema definition verb whose output is inert, serializable data; field description with types, optionality, collection cardinality and literal defaults; a closed, published set of Field Types and Constraint Kinds; stable string identity for a Schema Definition; composition by reference, by extension and by narrowing, with the refusals each implies; a validation operation producing an accepted result or a Validation Report of Violations carrying Field Path and Constraint Kind; a caller-supplied Resolution Source for references; the boundary against `@stackra/contracts`; and integration of the publishing member into the workspace on this repository's terms.

**Out of scope:**

- **The intermediate representation** — spec 011. A Schema Definition is the input to that lowering; designing the lowered form here would fix spec 011's answer before its own question is asked.
- **A definition registry** — spec 011. Duplicate detection, cross-definition reference resolution and provider validation are a registry's job over a _collection_; this spec's Resolution Source is the caller-supplied interface a registry later implements, and nothing more.
- **The compiler and its Encore target** — spec 012 and ADR-0033. Nothing here emits an artefact.
- **A runtime schema engine** — deliberately, and stated as a non-goal rather than left implicit. Loading a schema from a database, a remote endpoint or a path discovered at run time, and constructing new Field Types or Constraint Kinds from data received at run time, are all excluded. Requirement 8 makes the exclusion a checkable property instead of a convention.
- **Transforms, coercion and parsing** — converting a candidate value into a different value is not validation, and a transform is a function, which a Schema Definition may not hold. A later spec may add a coercion layer _above_ this one; putting it inside would break Requirement 1.
- **Code generation of TypeScript types from a Schema Definition** — a projection, and therefore the compiler's. What this spec owes is a representation a generator can read.
- **Persistence mapping** — column types, indexes, migrations and RLS are ADR-0006's and the owning package's; a Schema Definition describes a shape, not a table.
- **Localised or user-facing violation messages** — a Violation names a Field Path and a Constraint Kind, which is what a caller needs to correct an input and what a message layer needs to render one. Rendering is a presentation concern and the platform archetype has no `presentation/`.
- **A validation library dependency decision** — whether the Schema Validator is written here or wraps a pinned library is `design.md`'s, and either route must satisfy the same criteria.

**Measurable success:** criterion **1.6** holds — a Schema Definition survives being written to a Serializable Representation and read back as an equal Schema Definition, for a definition exercising every published Field Type; criterion **4.2** holds — a Validation Report carries one Violation per failing Field rather than one per candidate value; criterion **7.5** holds — the Type Checker reports an error when a Schema Definition is supplied where a Provider Definition is expected; and criterion **9.6** holds — `pnpm verify` reports the Schema Package's `format:check`, `lint`, `typecheck`, `test` and `build` tasks as passing. These four are the same statements as the criteria they name and are not a second measure.

## Glossary

| Term                          | Definition                                                                                                                                                                                                                                                                                                       |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schema Package                | The workspace member that publishes the schema definition verb, the Published Field Type Set, the Published Constraint Kind Set and the Schema Validator. It describes shapes and decides conformance; it emits no artefact. This is the exact string used after `THE` in the criteria below.                    |
| Schema Validator              | The published operation of the Schema Package that applies a Schema Definition to a Candidate Value and produces a Validation Report. Named separately because criteria address it directly.                                                                                                                     |
| Contracts Package             | `@stackra/contracts` — the existing member publishing `Token`, `defineToken`, `Scope`, the provider interfaces and the lifecycle hooks, delivered by spec 001. Per ADR-0035 it is the in-process type vocabulary shared between a dependency-injection container and its callers.                                |
| Type Checker                  | The TypeScript compiler as configured for this workspace, running in the `typecheck` task or in a type-level test.                                                                                                                                                                                               |
| Workspace Quality Gate        | This repository's automated verification path: the Turborepo tasks plus `validate-repository.mjs` and the other checks the root `verify` script runs.                                                                                                                                                            |
| Schema Author                 | An engineer or agent declaring a Schema Definition.                                                                                                                                                                                                                                                              |
| Schema Consumer               | Code that applies a Schema Definition to a Candidate Value at run time.                                                                                                                                                                                                                                          |
| Definition Compiler           | A build-time reader that consumes a Schema Definition's Serializable Representation and emits an artefact from it. Built by spec 012; referenced here only as the reader whose needs constrain the definition's shape.                                                                                           |
| Schema Definition             | The value the schema definition verb returns: one described shape. It carries a Schema Identity, an ordered set of Fields, and at most one Base Schema Reference.                                                                                                                                                |
| Schema Identity               | The description string a Schema Definition was declared with. Two Schema Definitions declared from equal description strings have equal Schema Identity.                                                                                                                                                         |
| Field                         | One named member of a Schema Definition: a name, a Field Type, a required flag, an optional Collection Cardinality, an optional Default Value, and zero or more Constraints.                                                                                                                                     |
| Field Type                    | Which member of the Published Field Type Set a Field holds, or a Schema Reference.                                                                                                                                                                                                                               |
| Published Field Type Set      | The set of Field Types the Schema Package publishes. It is fixed when the Schema Package is built.                                                                                                                                                                                                               |
| Collection Cardinality        | Whether a Field holds one value of its Field Type or an ordered sequence of them, and the inclusive bounds on the length of that sequence.                                                                                                                                                                       |
| Constraint                    | One named restriction on a Field, composed of a Constraint Kind and that kind's parameters. Every parameter has a Serializable Representation.                                                                                                                                                                   |
| Constraint Kind               | Which member of the Published Constraint Kind Set a Constraint is — for example a bound on length, a bound on a numeric range, or membership of an enumerated set.                                                                                                                                               |
| Published Constraint Kind Set | The set of Constraint Kinds the Schema Package publishes. It is fixed when the Schema Package is built.                                                                                                                                                                                                          |
| Default Value                 | A literal value a Field carries when a Candidate Value omits that Field. It has a Serializable Representation.                                                                                                                                                                                                   |
| Schema Reference              | A Field Type that names another Schema Definition by its Schema Identity rather than holding that Schema Definition.                                                                                                                                                                                             |
| Base Schema Reference         | A Schema Identity a Schema Definition names as the definition it extends.                                                                                                                                                                                                                                        |
| Derived Schema Definition     | A Schema Definition that carries a Base Schema Reference.                                                                                                                                                                                                                                                        |
| Inherited Field               | A Field a Derived Schema Definition holds by virtue of its Base Schema Reference rather than by declaring it.                                                                                                                                                                                                    |
| Extension Chain               | The ordered sequence of Schema Identities reached by following Base Schema References from a Derived Schema Definition.                                                                                                                                                                                          |
| Candidate Value               | A value supplied to the Schema Validator to be decided against a Schema Definition.                                                                                                                                                                                                                              |
| Resolution Source             | A caller-supplied mapping from Schema Identity to Schema Definition, used by the Schema Validator to resolve a Schema Reference or a Base Schema Reference.                                                                                                                                                      |
| Validation Report             | The value the Schema Validator returns: an outcome that is either accepted or rejected, and, when rejected, the Violations that made it so.                                                                                                                                                                      |
| Violation                     | One recorded failure within a Validation Report: a Field Path, the Constraint Kind that failed, and that Constraint Kind's parameters.                                                                                                                                                                           |
| Field Path                    | The ordered sequence of Field names and sequence positions leading from the root of a Candidate Value to one Field within it.                                                                                                                                                                                    |
| Nesting Depth Limit           | The maximum Field Path length the Schema Validator traverses within one Candidate Value: 64 segments.                                                                                                                                                                                                            |
| Serializable Representation   | A form composed only of strings, numbers, booleans, null, arrays and plain objects — one that survives being written out and read back with no function, class, symbol or host object in it. Spec 002 defines the same term.                                                                                     |
| Token                         | The identity a dependency-injection binding is registered under, as declared by the Contracts Package. Spec 002's term, unchanged.                                                                                                                                                                               |
| Token Identity                | The description string a Token was created with. Spec 002's term, unchanged.                                                                                                                                                                                                                                     |
| Provider Definition           | The value one of spec 002's definition functions returns: one dependency-injection binding, described. Spec 002's term, unchanged. ADR-0037 and the OS package roadmap spell the same concept "provider descriptor"; this document uses spec 002's spelling, which is the one its criteria are numbered against. |

## Requirements

### Requirement 1: A Schema Definition is inert data

**User Story:** As a Definition Compiler, I want a Schema Definition to be readable without executing the program that declared it, so that a build-time artefact can be emitted from the same value a running program validates against.

#### Acceptance Criteria

1. WHEN a Schema Author declares a Schema Definition, THE Schema Package SHALL return a value carrying the Schema Identity, the declared Fields and, where one was declared, the Base Schema Reference.
2. THE Schema Package SHALL compose a Schema Definition only of strings, numbers, booleans, null, arrays and plain objects.
3. WHEN a Schema Author declares a Schema Definition, THE Schema Package SHALL return from the declaration without invoking a value the Schema Author supplied.
4. IF a Schema Author supplies a function where a Field Type, a Constraint parameter or a Default Value is expected, THEN THE Schema Package SHALL reject the declaration with an error naming the Field that carried the function.
5. IF a Schema Author supplies a Default Value that has no Serializable Representation, THEN THE Schema Package SHALL reject the declaration with an error naming the Field and the Default Value's kind.
6. WHEN a Schema Definition is written to a Serializable Representation and read back, THE Schema Package SHALL produce a Schema Definition equal to the original Schema Definition.
7. WHEN a Schema Author declares a Schema Definition, THE Schema Package SHALL return a value whose Fields, Constraints and Base Schema Reference reject modification after the declaration returns.
8. WHEN a Schema Author declares a Schema Definition, THE Schema Package SHALL complete the declaration without reading a file, a network endpoint or a database.

### Requirement 2: A Schema Definition carries a stable identity

**User Story:** As a Downstream Spec Implementer, I want a Schema Definition to be named by a string I can read without resolving an import graph, so that a reference between two definitions can be recorded and followed by a tool that holds neither module.

#### Acceptance Criteria

1. WHEN a Schema Author declares a Schema Definition with a description string, THE Schema Package SHALL record that description string as the Schema Definition's Schema Identity.
2. WHEN two Schema Definitions are declared with equal description strings, THE Schema Package SHALL record equal Schema Identity on both Schema Definitions.
3. THE Schema Package SHALL include the Schema Identity in a Schema Definition's Serializable Representation.
4. IF a Schema Author declares a Schema Definition with a description string that is empty or contains only whitespace, THEN THE Schema Package SHALL reject the declaration with an error naming the rejected description string's length.
5. WHEN a Schema Author declares a Schema Definition, THE Schema Package SHALL record the Schema Identity in the same character sequence the Schema Author supplied.

### Requirement 3: Validation decides a Candidate Value against a Schema Definition

**User Story:** As a Schema Consumer, I want a Candidate Value decided against a Schema Definition, so that a value the Type Checker never saw is checked before the program relies on it.

#### Acceptance Criteria

1. WHEN a Schema Consumer supplies a Schema Definition and a Candidate Value conforming to each Field, Collection Cardinality and Constraint of that Schema Definition, THE Schema Validator SHALL return a Validation Report whose outcome is accepted and whose Violation count is zero.
2. WHEN a Schema Consumer supplies a Candidate Value that departs from a Constraint of the Schema Definition, THE Schema Validator SHALL return a Validation Report whose outcome is rejected and whose Violation count is at least one.
3. WHEN a Candidate Value omits a Field the Schema Definition marks as required, THE Schema Validator SHALL record a Violation at that Field's Field Path.
4. WHERE a Field declares a Default Value, WHEN a Candidate Value omits that Field, THE Schema Validator SHALL treat the Field as holding the Default Value and record no Violation for that Field.
5. WHEN a Candidate Value holds a Field name the Schema Definition does not declare, THE Schema Validator SHALL record a Violation at that Field name's Field Path naming the undeclared Field name.
6. WHEN a Candidate Value holds a sequence whose length falls outside a Field's Collection Cardinality bounds, THE Schema Validator SHALL record a Violation at that Field's Field Path naming the observed length and both bounds.
7. WHEN a Schema Consumer supplies a Schema Definition and a Candidate Value, THE Schema Validator SHALL return the Validation Report without modifying the Candidate Value.
8. WHEN a Schema Consumer supplies a Schema Definition and a Candidate Value, THE Schema Validator SHALL complete the validation without reading a file, a network endpoint or a database.

### Requirement 4: A Violation names where and what, not whether

**User Story:** As a Schema Consumer, I want each Violation to name the Field Path and the Constraint Kind that failed, so that an input can be corrected from the report rather than by re-deriving the failure.

#### Acceptance Criteria

1. WHEN the Schema Validator records a Violation, THE Schema Validator SHALL record the Field Path at which the Violation occurred and the Constraint Kind that produced it.
2. WHEN a Candidate Value departs from the Schema Definition at more than one Field, THE Schema Validator SHALL record one Violation for each such Field in a single Validation Report.
3. WHEN the Schema Validator records a Violation produced by a Constraint Kind that takes parameters, THE Schema Validator SHALL record those parameter values on the Violation.
4. WHEN the Schema Validator records a Violation at a position within a sequence, THE Schema Validator SHALL record that position as a segment of the Field Path.
5. WHEN the Schema Validator records a Violation, THE Schema Validator SHALL identify the rejected content by its Field Path and SHALL record no copy of the rejected content on the Violation.
6. THE Schema Validator SHALL record the Violations of one Validation Report in a single ordered sequence whose order is the order the Field Paths were traversed in.

### Requirement 5: A Schema Definition composes by reference

**User Story:** As a Schema Author, I want one Schema Definition to name another by identity, so that a shared shape is described once and a recursive shape is describable at all.

#### Acceptance Criteria

1. WHEN a Schema Author declares a Field whose Field Type is a Schema Reference, THE Schema Package SHALL record the referenced Schema Identity on the Field and SHALL record no copy of the referenced Schema Definition.
2. WHEN the Schema Validator reaches a Field whose Field Type is a Schema Reference, THE Schema Validator SHALL resolve the referenced Schema Identity through the Resolution Source supplied by the Schema Consumer.
3. IF the Resolution Source holds no Schema Definition for a Schema Identity the Schema Validator reached, THEN THE Schema Validator SHALL record a Violation naming the unresolved Schema Identity and the Field Path at which it was reached.
4. WHILE a Schema Definition's Schema References form a cycle, WHEN the Schema Validator validates a Candidate Value, THE Schema Validator SHALL return a Validation Report.
5. WHEN a Schema Consumer supplies no Resolution Source and the Schema Definition declares no Schema Reference, THE Schema Validator SHALL return a Validation Report.
6. IF a Schema Author declares a Field whose Field Type is a Schema Reference naming the empty string, THEN THE Schema Package SHALL reject the declaration with an error naming the Field.

### Requirement 6: A Derived Schema Definition narrows, and narrowing is enforced

**User Story:** As a Reviewer, I want extension to add restriction rather than remove it, so that a Candidate Value accepted by a Derived Schema Definition is a Candidate Value the base Schema Definition also accepts.

#### Acceptance Criteria

1. WHEN a Schema Author declares a Derived Schema Definition, THE Schema Package SHALL record the Base Schema Reference on the Derived Schema Definition and SHALL record no copy of the base Schema Definition's Fields.
2. WHEN the Schema Validator validates a Candidate Value against a Derived Schema Definition, THE Schema Validator SHALL apply the Inherited Fields resolved through the Resolution Source together with the Fields the Derived Schema Definition declares.
3. WHEN a Derived Schema Definition declares a Constraint on an Inherited Field, THE Schema Validator SHALL apply that Constraint in addition to the Constraints the base Schema Definition declares on that Inherited Field.
4. IF a Derived Schema Definition declares a Field whose name matches an Inherited Field and whose Field Type differs from that Inherited Field's Field Type, THEN THE Schema Package SHALL reject the declaration with an error naming the Field, the Inherited Field Type and the declared Field Type.
5. IF a Derived Schema Definition declares an Inherited Field as optional where the base Schema Definition declares that Field as required, THEN THE Schema Package SHALL reject the declaration with an error naming the Field.
6. IF an Extension Chain reaches a Schema Identity that already appears earlier in that Extension Chain, THEN THE Schema Package SHALL reject the declaration with an error listing the Schema Identities of the Extension Chain in the order they were reached.
7. IF a Derived Schema Definition names a Base Schema Reference the Resolution Source does not hold, THEN THE Schema Validator SHALL record a Violation naming the unresolved Base Schema Reference.
8. WHEN a Schema Author declares a Derived Schema Definition, THE Schema Package SHALL record at most one Base Schema Reference on the Derived Schema Definition.

### Requirement 7: The Schema Package and the Contracts Package own different boundaries

**User Story:** As an architecture-guardian reviewer, I want the two members' responsibilities separated by a stated test, so that a type has one home and neither member becomes the other's dumping ground.

#### Acceptance Criteria

1. WHEN a type describes the vocabulary a dependency-injection container and its callers exchange inside one process, THE Contracts Package SHALL publish that type.
2. WHEN a type describes a data shape decided against a Candidate Value at run time, THE Schema Package SHALL publish that type.
3. WHERE the Contracts Package already publishes a symbol the Schema Package requires, THE Schema Package SHALL import that symbol from the Contracts Package.
4. IF a dependency from the Contracts Package on the Schema Package is declared, THEN THE Workspace Quality Gate SHALL report the declared dependency and fail.
5. IF a Schema Definition is supplied where a Provider Definition is expected, THEN THE Type Checker SHALL report a type error naming both types.
6. IF a Provider Definition is supplied where a Schema Definition is expected, THEN THE Type Checker SHALL report a type error naming both types.
7. THE Schema Package SHALL record a Schema Identity under the same stable-string rule the Contracts Package records a Token Identity under, and SHALL record Schema Identity and Token Identity as two separately declared types.

### Requirement 8: Schemas are data; the set of things a schema can say is code

**User Story:** As an architecture-guardian reviewer, I want the vocabulary of field types and constraints to be fixed when the Schema Package is built, so that this member stays a description read at build time rather than an engine interpreting shapes discovered at run time.

#### Acceptance Criteria

1. THE Schema Package SHALL publish the Published Field Type Set as a set fixed when the Schema Package is built.
2. THE Schema Package SHALL publish the Published Constraint Kind Set as a set fixed when the Schema Package is built.
3. IF a Schema Definition declares a Field Type that is neither a member of the Published Field Type Set nor a Schema Reference, THEN THE Schema Package SHALL reject the declaration with an error naming the declared Field Type and listing the Published Field Type Set.
4. IF a Schema Definition declares a Constraint whose Constraint Kind is not a member of the Published Constraint Kind Set, THEN THE Schema Package SHALL reject the declaration with an error naming the declared Constraint Kind and the Field that carried it.
5. WHEN a Definition Compiler reads a Schema Definition's Serializable Representation, THE Schema Package SHALL make each Field, Field Type, Collection Cardinality, Default Value, Constraint Kind, Constraint parameter, Schema Reference and Base Schema Reference present in that Serializable Representation.
6. WHEN a Schema Consumer applies a Schema Definition, THE Schema Validator SHALL take the Schema Definition and the Resolution Source from its caller.
7. THE Schema Package SHALL publish the declaration verb, the Published Field Type Set, the Published Constraint Kind Set and the Schema Validator through the Schema Package's declared export subpaths.

### Requirement 9: The Schema Package joins the workspace on this repository's terms

**User Story:** As a package-steward reviewer, I want the new member to be conformant on arrival, so that the first pull request is reviewed for its behaviour rather than for its packaging.

#### Acceptance Criteria

1. THE Schema Package SHALL reference each JavaScript and TypeScript dependency version through a catalog entry declared in the workspace catalog file.
2. THE Schema Package SHALL define the task names `build`, `typecheck`, `lint`, `test`, `format`, `format:check` and `clean`.
3. THE Schema Package SHALL declare the tier tag `tier:lib` in the member's own Turborepo configuration file.
4. THE Schema Package SHALL organise its source as the platform archetype does: a runtime-neutral core together with ecosystem entry points, and no presentation directory.
5. WHEN the Schema Package publishes a definition verb, THE Schema Package SHALL be named as that verb's owning member and family in the accepted decision record that governs the `define*` families.
6. WHEN the Workspace Quality Gate runs, THE Workspace Quality Gate SHALL report the Schema Package's `format:check`, `lint`, `typecheck`, `test` and `build` tasks as passing.
7. IF a literal dependency version string appears in the Schema Package's manifest, THEN THE Workspace Quality Gate SHALL report the literal version string and fail.

## Non-Functional Requirements

### Requirement 10: Validation terminates in bounded work

**User Story:** As a Schema Consumer, I want validation of a hostile or self-referential Candidate Value to end in bounded work, so that a validator applied to untrusted input cannot be turned into a denial of the process that runs it.

#### Acceptance Criteria

1. WHEN the Schema Validator applies one Schema Definition to one Candidate Value twice within one process, THE Schema Validator SHALL produce two equal Validation Reports.
2. WHILE a Schema Definition's Schema References form a cycle, WHEN the Schema Validator applies that Schema Definition to a Candidate Value whose Field Path length is at most the Nesting Depth Limit, THE Schema Validator SHALL return a Validation Report.
3. IF a Candidate Value presents a Field Path longer than the Nesting Depth Limit, THEN THE Schema Validator SHALL record a Violation naming the Field Path at which the Nesting Depth Limit was reached and SHALL return a Validation Report.
4. WHEN the Schema Validator applies a Schema Definition to a Candidate Value, THE Schema Validator SHALL visit each Field of that Candidate Value at most once for each Schema Definition applied to that Field.
5. IF the Schema Validator is supplied a Candidate Value that is not a plain object, an array or a member of the Published Field Type Set's value domain, THEN THE Schema Validator SHALL return a Validation Report whose outcome is rejected and whose Violation names the root Field Path.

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

Four criteria state a restriction directly rather than as a rejection behaviour — 1.2, 4.5, 5.1 and 6.1 — and each does so because the restriction _is_ the observable property a tester checks: a deep scan of a Schema Definition for a non-serializable member, a scan of a Violation for a copy of the rejected content, and a scan of a referencing Schema Definition for an embedded copy of the referenced one. Each other restriction in this document appears as an `IF … THEN … reject` criterion.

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
