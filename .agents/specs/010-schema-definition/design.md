# Design Document

## Overview

This spec creates one workspace member, `@stackra/schema` at `packages/os/schema`, and gives it
two jobs that share one value. The first is a declaration verb, `defineSchema`, whose return
value is a **Schema Definition**: a frozen plain object holding an identity string, an ordered
array of Fields, and at most one Base Schema Reference — and nothing else. The second is
`validate`, ordinary code holding the closed Published Constraint Kind Set, which takes a Schema
Definition, a Candidate Value and a caller-supplied Resolution Source, and returns a Validation
Report. Nothing here emits an artefact, registers anything, or reads a byte from outside the
process.

The structural commitment is sharper than spec 002's and the difference is the whole point.
Spec 002's `ProviderDefinition<T>` is `{ structure, implementation }` — a serializable half and
a runtime-only half — because a DI verb's value is eventually _resolved_, and resolution needs a
factory. ADR-0037 Decision 1 puts a **definition verb** under the stricter rule: its value
"holds no function references at all — not even deferred ones", because a compiler reads it at
build time. So `@stackra/schema` has **no Implementation Half**. A Schema Definition is all
structure; it _is_ a Serializable Representation the moment it is built, validated at
construction by an `assertSerializable` guard of the same name and the same role as 002's. This
design deliberately invents no second word for "the serializable half", because there is no
other half for the word to distinguish it from.

Two consequences follow, and they are the two design decisions worth arguing about.

The first is that **extension is declared by value and recorded by identity**. Criteria 6.4, 6.5
and 6.6 require `defineSchema` to reject a Derived Schema Definition that widens an Inherited
Field's type, that relaxes a required Inherited Field, or that closes an Extension Chain into a
cycle — all at declaration time, naming the offending element. Criterion 6.1 forbids recording a
copy of the base's Fields, and criterion 6.7 makes the base resolvable through the Resolution
Source at _validation_ time. The only way to satisfy all four is for the author to hand the verb
the base Schema Definition **as a value** and for the verb to record only `base.identity`. The
base's _effective_ Field set — its own Fields plus everything it inherited — is held in a
module-private `WeakMap` keyed by the base's object identity, written when the base itself was
declared. That memo is derived data, never authoritative, never serialized, never consulted by
`validate`, and discarded with the definitions it is keyed on.

The second is that **being wrong is a report, never a throw**. A defect in a _declaration_
throws, before the value exists, naming the Field. A defect in a _value_ is recorded as a
Violation and the report is returned — including the cases most validators throw on: an
unresolved reference, a cycle, a Candidate Value that is not an object at all, and a Field Path
deeper than the Nesting Depth Limit. That single rule is what makes Requirement 10 satisfiable:
a validator that can be made to throw on hostile input is a validator whose caller writes a
`try`/`catch` and loses the report.

**Approach:** one new `tier:lib` platform member, `@stackra/schema`, publishing `defineSchema`
over a closed four-member Field Type set and five-member Constraint Kind set, plus a total
`validate` that reports every Violation with its Field Path and Violation Kind and never throws.

**Key trade-off:** the closed vocabulary buys the property Requirement 8 is really asking for —
a Schema Definition arriving as data can say nothing the compiler has not already been taught —
and pays for it by making every new expressive need a change to this member, to the validator,
and to spec 012's emitter, released together. A `pattern` constraint and a date Field Type are
the first two things that cost, and both are deferred here with a named revival trigger rather
than added speculatively.

**Research summary:**

- **Discovery's material claims verified, file by file.** `packages/os/` holds `README.md`,
  `contracts`, `metadata` and `testing`; no `schema` directory exists. `pnpm-workspace.yaml`
  carries no `zod`/`valibot`/`arktype`/`typebox`/`json-schema` entry in the default catalog or
  in any of the eight named ones. `packages/os/contracts/package.json` is `private: true`,
  version `0.0.0`, one `"."` export, the seven task names, catalog-only devDependencies.
- **Discovery is stale on one point, and it is the point 002's design also got wrong.**
  `packages/os/contracts/src/index.ts` is today a curated barrel of explicit named re-exports —
  `Token`, `defineToken` and `EmptyTokenDescriptionError` are all reachable from
  `@stackra/contracts`'s root. Spec 002's design records it as "five `export *` lines" with
  `errors/` unreachable; that was true when 002 was written and is no longer. This design
  imports from the package root and needs no subpath.
- **`defineToken`'s stable-string rule, read rather than assumed.**
  `packages/os/contracts/src/token/define-token.ts` rejects `!description ||
description.trim().length === 0` and throws `EmptyTokenDescriptionError`, which extends
  `ContractsError` with `code = "STACKRA_CONTRACTS_EMPTY_TOKEN_DESCRIPTION"` and carries
  `received: string`. Criterion 7.7's "same stable-string rule" is therefore
  _non-empty-after-trim, recorded verbatim_ — and this design applies exactly that predicate.
  One deliberate divergence: criterion 2.4 requires the schema-side error to name the rejected
  string's **length**, not the string, so `EmptySchemaDescriptionError` carries `length: number`
  where the token-side error carries the value. That is consistent with criterion 4.5's refusal
  to copy rejected content, and it is a divergence in the error payload, not in the rule.
- **ADR-0010 is now enforced, and the enforcement does not reach this member.**
  `tools/scripts/validate-repository.mjs` emits `STRUCT_WILDCARD_REEXPORT`,
  `STRUCT_BARREL_DECLARATION`, `STRUCT_MULTIPLE_EXPORTS`, `STRUCT_FILENAME_MISMATCH`,
  `STRUCT_SURFACE_DRIFT` and the manifest-level `STRUCT_*` codes — but
  `const STRUCT_SCOPE = ["packages/os/contracts", "packages/os/metadata", "packages/os/testing"]`
  gates every one of them, and `checkSurfaceManifest` is narrower still
  (`if (memberPath !== "packages/os/contracts") return`). A new `packages/os/schema` is outside
  all of it. Every file named in the folder tree below satisfies ADR-0010 anyway; making the
  gate see it is Open Question 2.
- **`acceptedFilenamesFor` was read, not guessed.** A file exporting one symbol may be named
  `<kebab-symbol>.ts` or `<kebab-symbol>.<kind>.ts` for kind in `interface · type · enum · class
· token · error`, and a symbol already ending in a kind drops the repetition — so
  `EmptySchemaDescriptionError` lives in `empty-schema-description.error.ts`. Every filename
  below was checked against that function's accepted set.
- **The documentation gate already covers this member.** `tools/scripts/doc-standard.mjs` has
  `ENFORCED_SCOPES = ["packages/os"]`, so ADR-0011's five-field contract block and the
  TSDoc-on-every-export rule apply to `packages/os/schema` the day the directory exists, with no
  tooling change. This is the one repository check that widens to a new `packages/os` member for
  free; `STRUCT_*` does not.
- **The scaffold template emits a test in the wrong place.**
  `tools/scaffold/templates/packages/ts-platform/` contains `src/core/create-registry.test.ts`
  beside `src/core/create-registry.ts` — co-located, which ADR-0034 replaced. Whoever runs
  `pnpm scaffold packages/ts-platform schema --root=packages/os` gets that file and must move it
  to `src/core/__tests__/`. Open Question 11 asks whether the template itself is fixed.
- **The template publishes one export subpath.** `"." → ./src/index.ts` and nothing else;
  `@stackra/testing` is the worked example of a member with several
  (`./preset`, `./react`, `./native`, `./orm`), each its own directory under `src/`. Adding
  `./validation` and `./serialization` is a manual `exports` edit on a scaffolded member.
- **The template's `manifest.json` is the template's, not the member's.**
  `tools/scaffold/scaffold.mjs` skips it when copying (`entry.name === "manifest.json"`
  `continue`), and `packages/os/contracts` has none. No member file named `manifest.json` is
  planned here.
- **No validation library is pinned, and none is proposed.** The Schema Validator is written in
  this member. The reason is not preference: every candidate library's expressive core is a
  chained builder whose refinements are closures, which is precisely what criterion 1.2 forbids a
  Schema Definition from holding. Wrapping one would mean using a strict subset of its surface
  and then re-deriving the closed vocabulary anyway, plus a catalog entry and a supply-chain
  surface, to inherit an implementation of five constraint kinds. The prior art that does fit the
  shape is JSON Schema — inert data, a closed keyword vocabulary, `$ref` by identity — and this
  design is deliberately JSON-Schema-shaped in those three respects while declining its
  open-world default, its `$ref` URI resolution and its keyword surface, none of which
  Requirement 8 wants.
- **`fast-check` is in no catalog** (`quality` holds `oxlint`, `oxfmt`, `knip`, `vitest`,
  `@vitest/coverage-v8`, `@faker-js/faker`). The property-based level below assumes it is added;
  Open Question 6 carries the decision, exactly as spec 002's Open Question 4 does.
- **`pnpm verify` is the gate criterion 9.6 names**, and it is
  `turbo run format:check lint typecheck test build && pnpm validate && pnpm test:tools &&
pnpm ci:lint && pnpm ci:check && pnpm scaffold:check && pnpm agents:check && pnpm spec:lint &&
pnpm spec:status --check && pnpm imports:check` — read from the root `package.json`, not from
  memory.
- **What Discovery did not reach, and this design needs.** It established that `schema` is on
  ADR-0007's Wave 1 list and that ADR-0037 authorises no schema verb, but not that ADR-0037's
  Definition-verb family also fixes _where the bindings for a platform member's entry points
  live_ (Decision 5) — which is why the three subpaths proposed here are split by **reader**,
  not by runtime, and register nothing. It also did not reach the `STRUCT_SCOPE` constant, which
  is the difference between "ADR-0010 is enforced" and "ADR-0010 is enforced for this member".

## Applicable Standards

Referenced, not restated. Each row names what the standard governs _here_ and what fails when it
is broken.

| Standard                                                              | Governs here                                                                                                            | Enforced by                                                                 |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`             | `defineSchema` is a **Definition verb**: inert data, no function references, not even deferred ones                     | Property 2 · Property 3 · the ADR amendment criterion 9.5 requires          |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`                  | stable string identity as the property a static reader can recover a graph from (Decision 5)                            | Properties 6, 7, 32                                                         |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                         | that `schema` is the Wave 1 member owning schema definition and validation, and `ir`/`registry`/`compiler` are not it   | review                                                                      |
| `apps/academorix/docs/src/adr/0035-contract-packages.md`                         | the deferral of a registry, an IR and a generator pipeline — spec 011 and 012, not this one                             | review · the Out-of-scope seams named in Architecture                       |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`           | platform archetype: `core/` plus entry points, never the four layers, no `presentation/`                                | `pnpm validate` `checkSourceLayout` · Property 36                           |
| `apps/academorix/docs/src/standards/package-archetypes.mdx`                      | the binding half: three conformant `src/` shapes; an ecosystem entry point is not presentation                          | review · Property 36                                                        |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`         | kebab-case, one export per file, kind suffix, explicit barrels                                                          | `pnpm validate` `STRUCT_*` — **`STRUCT_SCOPE` excludes this member** (OQ 2) |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                       | every test in `__tests__/` inside the folder it tests                                                                   | no repository check exists (OQ 11) — the in-member placement test           |
| `apps/academorix/docs/src/adr/0032-import-specifier-style.md`                    | relative specifiers carry no extension and no trailing `/index`                                                         | `pnpm imports:check`                                                        |
| `apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md` | the five-field file contract block; TSDoc on every top-level export                                                     | `pnpm validate` → `doc-standard.mjs`, `ENFORCED_SCOPES = ["packages/os"]`   |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                    | a curated barrel per entry point, never a blanket re-export                                                             | review · Property 34                                                        |
| `apps/academorix/docs/src/adr/0021-tier-dependency-direction.md`                 | `tier:lib` may depend on `tier:lib` and `tier:config`, never on `tier:service`                                          | `turbo.jsonc` `boundaries`                                                  |
| `apps/academorix/docs/src/adr/0023-generated-artifacts.md`                       | the declared Schema Definition is authoritative; its Serializable Representation and the Extension Memo are projections | Property 4 · review                                                         |
| `apps/academorix/docs/src/adr/0008-per-member-changelog-and-licence.md`          | the member carries its own `CHANGELOG.md` and `LICENSE`                                                                 | `pnpm validate` `MISSING_CHANGELOG` / `MISSING_LICENSE`                     |
| `.agents/rules/versions.md`                                           | catalog references, never a literal range                                                                               | `pnpm validate` `LITERAL_VERSION` / `CATALOG_*` · Property 35               |
| `.agents/rules/task-vocabulary.md`                                    | the seven script names                                                                                                  | `pnpm validate` `TASK_VOCABULARY` — **extras only, absences unchecked**     |
| `.agents/rules/workspace-layout.md`                                   | `packages/os/<name>` ⇒ `@stackra/*`, `tier:lib`, no product literal                                                     | `pnpm validate` tier-tag check · `pnpm scaffold` · Property 29              |

**Unenforced standards are a finding, not a footnote.** Four rows above name a gap rather than a
check, and each has an Open Question with the check that should exist: `STRUCT_*` does not see
`packages/os/schema` (OQ 2); ADR-0034's placement rule has no enforcement anywhere in `tools/`
(OQ 11); `TASK_VOCABULARY` rejects an extra script name but never checks the seven are present
(OQ 2's second half); and ADR-0007's member list is prose a reviewer must hold in their head
(OQ 1 is the concrete instance — ADR-0037 lists no schema verb).

## Glossary

Inherits every term from `requirements.md` and contradicts none. The **Schema Package** named
there is, in this document, `@stackra/schema`. The terms this design adds:

| Term                  | Definition                                                                                                                                                                                                                                                                                                              |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Definition Surface    | `@stackra/schema`'s `"."` export: `defineSchema`, the Schema Definition types, the two published sets, and the errors. What a Schema Author and a Definition Compiler import.                                                                                                                                           |
| Validation Surface    | The `"./validation"` export: `validate`, the report and Violation types, `ResolutionSource`, `NESTING_DEPTH_LIMIT`. What a Schema Consumer imports and a build-time reader never loads.                                                                                                                                 |
| Serialization Surface | The `"./serialization"` export: `toSerializable` and `fromSerializable`. What specs 011 and 012 import to read a Schema Definition without holding the module that declared it.                                                                                                                                         |
| Violation Kind        | What a Violation records as the thing that failed: a member of the Published Constraint Kind Set, **or** a member of the Structural Kind Set. Criterion 4.1 names only the first; the second exists because 3.3, 3.5, 3.6, 5.3, 6.7, 10.3 and 10.5 all require a Violation no Constraint produced. See Open Question 3. |
| Structural Kind       | The closed set of Violation Kinds the Schema Validator itself produces: `required` · `type` · `unknownField` · `cardinality` · `unresolvedReference` · `unresolvedBase` · `depthExceeded`.                                                                                                                              |
| Value Domain          | For one member of the Published Field Type Set, the set of JavaScript values that member admits — the predicate `validate` applies to decide a leaf.                                                                                                                                                                    |
| Effective Field Set   | For one Schema Definition, its own declared Fields together with every Inherited Field reached along its Extension Chain, keyed by Field name, later declarations shadowing earlier ones.                                                                                                                               |
| Extension Memo        | A module-private `WeakMap` from a Schema Definition object to its Effective Field Set and its Extension Chain, written by `defineSchema` when that definition is declared. Derived, in-process, never serialized, never read by `validate`.                                                                             |
| Defect Catalogue      | The closed, named list of single defects a malformed **declaration** can carry, one per rejection criterion, each mapped to one error class and one stable `code`. Given in Error Handling.                                                                                                                             |
| Declaration Rejection | A defect in what an author wrote: `defineSchema` throws before returning a value.                                                                                                                                                                                                                                       |
| Value Report          | A defect in what a Candidate Value holds: `validate` records a Violation and returns a Validation Report. `validate` has no Declaration Rejection and throws nothing.                                                                                                                                                   |
| Path Memo             | The set of `(Candidate Value node, Schema Identity)` pairs already visited within one `validate` call — the mechanism that makes criterion 10.4 true and a cyclic Schema Reference terminate.                                                                                                                           |

## Architecture

One new member, one runtime dependency edge, three published entry points, and two seams that
belong to somebody else. `@stackra/schema` depends on `@stackra/contracts` — on `defineToken`
and `EmptyTokenDescriptionError`, which are values rather than types, so the edge is a real
`dependencies` entry (criterion 7.3). Nothing depends on `@stackra/schema` yet; spec 011 adds the
first two edges and spec 012 the third. Both members are `tier:lib`, so ADR-0021's direction
permits the edge and forbids any edge to a service.

Inside the member, `src/core/` is runtime-neutral and holds the declaration half — the verb, the
vocabulary, the identity rule, the serializable guard, the errors. `src/validation/` and
`src/serialization/` are the two entry points beside it, each its own `exports` subpath, each
importing `core` and never the other. The split is by **reader**, not by runtime: all three are
`Runtime: isomorphic`. The reason it is a subpath rather than a directory is spec 011 and spec
012 — a build-time reader imports the Definition Surface and the Serialization Surface and must
not pull the validator's traversal code into a build tool, and a tree-shake is not a boundary a
reviewer can see.

```mermaid
graph TD
    subgraph tierlib["packages/os — tier:lib"]
        CT["@stackra/contracts<br/>Token · defineToken · EmptyTokenDescriptionError"]
        SC["@stackra/schema<br/>. defineSchema · FIELD_TYPES · CONSTRAINT_KINDS<br/>./validation validate<br/>./serialization toSerializable · fromSerializable"]
    end
    subgraph downstream["not this spec"]
        S11["spec 011 · @stackra/ir + @stackra/registry"]
        S12["spec 012 · @stackra/compiler + Encore target"]
    end
    AUTH["Schema Author<br/>an @stackra or product package"]
    CONS["Schema Consumer<br/>code holding an untrusted value"]
    SC -->|"runtime dependency"| CT
    AUTH -->|"defineSchema"| SC
    CONS -->|"validate + Resolution Source"| SC
    S11 -.->|"seam A: lowers a Serializable Representation into an IR Entry;<br/>its registry satisfies ResolutionSource"| SC
    S12 -.->|"seam B: emits from the IR, never from a Schema Definition"| S11
```

**The two seams, named and stopped at.** Seam A is spec 011's: a Definition Registry that holds a
_collection_ of Schema Definitions, detects duplicate identities across it, resolves references
across it, and lowers each into an IR Entry. This spec publishes the `ResolutionSource` interface
that a registry satisfies structurally, and nothing more — no registry, no duplicate detection,
no IR. Seam B is spec 012's: the Encore target. Nothing here emits. Spec 011's own
`requirements.md` was read to confirm the seam holds from the other side: it records that "no
criterion says how a field's type is described, only that a field is recorded", so nothing in
this design forecloses its answer.

Inside one `defineSchema` call the ordering of validation is the whole of the runtime behaviour,
because two defects can coexist and exactly one error must be raised — the one naming the defect
a reader would fix first.

```mermaid
sequenceDiagram
    participant A as Schema Author
    participant D as defineSchema
    participant M as Extension Memo
    participant S as assertSerializable
    A->>D: defineSchema("user.profile", { extends: BaseDef, fields })
    D->>D: assert the description has a non-whitespace character
    loop each declared Field, in declaration order
        D->>D: assert the Field Type is published or a non-empty Schema Reference
        D->>D: assert each Constraint Kind is published
        D->>D: assert no function anywhere in the Field
        D->>D: assert the Default Value has a Serializable Representation
    end
    D->>M: read the base's Effective Field Set and Extension Chain
    M-->>D: fields keyed by name, chain as identities
    D->>D: assert no Inherited Field is retyped or relaxed
    D->>D: assert this identity does not already appear in the chain
    D->>S: assertSerializable(assembled definition)
    S-->>D: ok, or throw naming the Field
    D->>M: write this definition's Effective Field Set and Extension Chain
    D-->>A: a frozen SchemaDefinition — nothing called, nothing read, nothing registered
```

And one `validate` call, which throws nothing and therefore has only one exit:

```mermaid
sequenceDiagram
    participant C as Schema Consumer
    participant V as validate
    participant R as Resolution Source
    C->>V: validate(schema, candidate, { resolve })
    V->>V: flatten the Extension Chain
    alt a Base Schema Reference is absent from the Resolution Source
        V->>R: get(baseIdentity)
        R-->>V: undefined
        V->>V: record unresolvedBase at the current Field Path and stop flattening
    end
    loop each Field of the Effective Field Set, in order
        V->>V: decide the Candidate Value's member against the Field
        alt the Field Type is a Schema Reference
            V->>R: get(referencedIdentity)
            R-->>V: a Schema Definition, or undefined
            V->>V: recurse under the Path Memo, or record unresolvedReference
        end
    end
    V->>V: record unknownField for each key the Effective Field Set does not declare
    V-->>C: a Validation Report — accepted with no Violation, or rejected with one per failing Field
```

### Dependency direction

- `@stackra/schema` → `@stackra/contracts`, one way. Contracts imports nothing from schema and
  changes not at all for this spec. Because the forward edge exists, any reverse edge is a cycle
  in the package graph, and `turbo run build` — which `pnpm verify` runs first — fails on a
  cyclic dependency graph before a single task executes. That is what makes criterion 7.4
  enforced rather than reviewed, and Open Question 12 records the case it does not cover.
- Within the member: `validation/` and `serialization/` import `core/`; `core/` imports neither;
  `validation/` and `serialization/` do not import each other. Inside `core/`, `definition/`
  imports `vocabulary/`, `identity/`, `serializable/` and `errors/`; each of those imports at
  most `errors/`; `errors/` imports nothing local. No cycle, and the direction is checkable by
  reading six barrels.
- Nothing in this member imports a product package, an app, or a service, and nothing in it
  names a product or a brand. `packages/os/*` is `@stackra/*` and product-neutral by
  `.agents/rules/workspace-layout.md`; the Published Field Type Set and the Published Constraint
  Kind Set are vocabulary, not enumerations of anybody's business values.

## Components

### Schema Package — the member itself

**Responsibility:** publish the declaration verb, the closed vocabulary, the validator and the
serializer, and own nothing that resolves a collection or emits an artefact.

**Location:** `packages/os/schema`, created with
`pnpm scaffold packages/ts-platform schema --root=packages/os`, which yields `@stackra/schema`
tagged `tier:lib` with the seven task scripts, the four required files, a `turbo.jsonc` already
carrying the tag, and a `src/core/` to replace. Two manual steps the scaffold does not perform:
move the template's co-located `src/core/create-registry.test.ts` into `__tests__/` (ADR-0034,
Open Question 11), and add the two extra `exports` subpaths.

**Folder structure:**

```
packages/os/schema/
├── src/
│   ├── core/
│   │   ├── definition/
│   │   │   ├── schema-definition.interface.ts        SchemaDefinition          — the returned value
│   │   │   ├── field.interface.ts                    Field                     — one recorded Field
│   │   │   ├── field-type.type.ts                    FieldType                 — published type | SchemaReference
│   │   │   ├── schema-reference.interface.ts         SchemaReference
│   │   │   ├── collection-cardinality.interface.ts   CollectionCardinality
│   │   │   ├── constraint.type.ts                    Constraint                — the discriminated union
│   │   │   ├── field-declaration.interface.ts        FieldDeclaration          — what an author writes
│   │   │   ├── schema-options.interface.ts           SchemaOptions             — what an author writes
│   │   │   ├── define-schema.ts                      defineSchema
│   │   │   ├── freeze-definition.ts                  internal deep freeze
│   │   │   ├── assert-narrowing.ts                   internal: criteria 6.4, 6.5
│   │   │   ├── assert-acyclic-chain.ts               internal: criterion 6.6
│   │   │   ├── extension-memo.ts                     the Extension Memo WeakMap and its two accessors
│   │   │   ├── effective-field-set.interface.ts      EffectiveFieldSet
│   │   │   ├── __tests__/
│   │   │   │   ├── define-schema.test.ts
│   │   │   │   ├── declaration-purity.test.ts        Properties 3, 5, 14
│   │   │   │   ├── narrowing.test.ts                 Properties 26, 27
│   │   │   │   ├── rejection.test.ts                 Property 28 — the Defect Catalogue
│   │   │   │   └── definition.test-d.ts              ← type-level; tsc + vitest typecheck mode
│   │   │   └── index.ts
│   │   ├── vocabulary/
│   │   │   ├── published-field-type.type.ts          PublishedFieldType
│   │   │   ├── field-types.ts                        FIELD_TYPES — the frozen set
│   │   │   ├── constraint-kind.type.ts               ConstraintKind
│   │   │   ├── constraint-kinds.ts                   CONSTRAINT_KINDS — the frozen set
│   │   │   ├── constraint-parameter-map.interface.ts ConstraintParameterMap
│   │   │   ├── value-domain.ts                       internal: PublishedFieldType → predicate
│   │   │   ├── apply-constraint.ts                   internal: one Constraint against one leaf
│   │   │   ├── __tests__/
│   │   │   │   ├── field-types.test.ts               Property 33
│   │   │   │   ├── constraint-kinds.test.ts          Property 33
│   │   │   │   └── apply-constraint.test.ts
│   │   │   └── index.ts
│   │   ├── identity/
│   │   │   ├── schema-identity.type.ts               SchemaIdentity
│   │   │   ├── assert-schema-identity.ts             the stable-string rule, shared with defineToken
│   │   │   ├── __tests__/assert-schema-identity.test.ts
│   │   │   └── index.ts
│   │   ├── serializable/
│   │   │   ├── serializable-value.type.ts            SerializableValue
│   │   │   ├── assert-serializable.ts                creation-time guard — criteria 1.2, 1.4, 1.5
│   │   │   ├── __tests__/assert-serializable.test.ts Property 2
│   │   │   └── index.ts
│   │   ├── errors/
│   │   │   ├── schema.error.ts                       abstract SchemaError
│   │   │   ├── empty-schema-description.error.ts
│   │   │   ├── function-valued-declaration.error.ts
│   │   │   ├── unserializable-default.error.ts
│   │   │   ├── unknown-field-type.error.ts
│   │   │   ├── unknown-constraint-kind.error.ts
│   │   │   ├── empty-schema-reference.error.ts
│   │   │   ├── duplicate-field-name.error.ts
│   │   │   ├── narrowing-type-conflict.error.ts
│   │   │   ├── narrowing-optionality-conflict.error.ts
│   │   │   ├── extension-cycle.error.ts
│   │   │   ├── invalid-representation.error.ts
│   │   │   ├── __tests__/schema.error.test.ts        code uniqueness and prefix
│   │   │   └── index.ts
│   │   └── index.ts                                  ← core barrel, re-exported by src/index.ts
│   ├── validation/
│   │   ├── validate.ts                               validate
│   │   ├── validation-report.type.ts                 ValidationReport
│   │   ├── violation.interface.ts                    Violation
│   │   ├── violation-kind.type.ts                    ViolationKind
│   │   ├── structural-kind.type.ts                   StructuralKind
│   │   ├── field-path.type.ts                        FieldPath
│   │   ├── path-segment.type.ts                      PathSegment
│   │   ├── resolution-source.interface.ts            ResolutionSource
│   │   ├── validate-options.interface.ts             ValidateOptions
│   │   ├── nesting-depth-limit.ts                    NESTING_DEPTH_LIMIT = 64
│   │   ├── flatten-schema.ts                         internal: Extension Chain → Effective Field Set
│   │   ├── visit-value.ts                            internal: the traversal, under the Path Memo
│   │   ├── __tests__/
│   │   │   ├── validate.test.ts                      Properties 9–13, 25
│   │   │   ├── violation-shape.test.ts               Properties 15–19
│   │   │   ├── references.test.ts                    Properties 20–22
│   │   │   ├── termination.test.ts                   Properties 23, 24
│   │   │   └── purity.test.ts                        Property 14
│   │   └── index.ts                                  ← the "./validation" subpath
│   ├── serialization/
│   │   ├── serializable-schema.interface.ts          SerializableSchema
│   │   ├── to-serializable.ts                        toSerializable
│   │   ├── from-serializable.ts                      fromSerializable
│   │   ├── __tests__/round-trip.test.ts              Properties 4, 8
│   │   └── index.ts                                  ← the "./serialization" subpath
│   ├── __tests__/
│   │   ├── entry-point.test.ts                       Property 34 — criterion 8.7
│   │   ├── surface-boundary.test.ts                  Properties 29, 30 — criteria 7.1–7.4
│   │   ├── surface-boundary.test-d.ts                Properties 31, 32 — criteria 7.5–7.7
│   │   ├── member-conformance.test.ts                Properties 35, 36 — criteria 9.1–9.4, 9.7
│   │   └── test-placement.test.ts                    ADR-0034, walks src/
│   └── index.ts                                      ← the "." subpath, the Definition Surface
├── package.json                                      three exports subpaths, ESM only
├── tsconfig.json                                     extends @stackra/typescript-config/library
├── turbo.jsonc                                       { "extends": ["//"], "tags": ["tier:lib"] }
├── vitest.config.ts                                  src/**/*.test.ts + typecheck on *.test-d.ts
└── AGENTS.md · README.md · CHANGELOG.md · LICENSE
```

**Interface — the Definition Surface.**

````typescript
/** The four types a Field may hold directly. Fixed when this member is built. */
export type PublishedFieldType = "string" | "number" | "integer" | "boolean";

/**
 * The Published Field Type Set, as a value.
 *
 * **Invariant:** frozen at module evaluation and never reassigned, so the set read at any two
 * points in one process is the same set. Adding a member is a change to this file, to
 * `value-domain.ts`, and to spec 012's emitter, released together — which is the whole of
 * Requirement 8.
 */
export const FIELD_TYPES: ReadonlySet<PublishedFieldType>;

/** A Field Type that names another Schema Definition instead of holding one. */
export interface SchemaReference {
  /** The referenced Schema Identity. Never empty or whitespace-only. */
  readonly schema: string;
}

/** Which member of the Published Field Type Set a Field holds, or a Schema Reference. */
export type FieldType = PublishedFieldType | SchemaReference;

/** The five restrictions a Schema Author may place on a Field. Fixed when this member is built. */
export type ConstraintKind = "minLength" | "maxLength" | "min" | "max" | "oneOf";

/** The Published Constraint Kind Set, as a value. Same invariant as `FIELD_TYPES`. */
export const CONSTRAINT_KINDS: ReadonlySet<ConstraintKind>;

/** The parameter object each Constraint Kind carries. Every parameter is serializable. */
export interface ConstraintParameterMap {
  readonly minLength: { readonly value: number };
  readonly maxLength: { readonly value: number };
  readonly min: { readonly value: number };
  readonly max: { readonly value: number };
  readonly oneOf: { readonly values: readonly (string | number | boolean | null)[] };
}

/** One named restriction on a Field: a Constraint Kind and that kind's parameters. */
export type Constraint = {
  [K in ConstraintKind]: { readonly kind: K; readonly params: ConstraintParameterMap[K] };
}[ConstraintKind];

/**
 * Whether a Field holds one value or an ordered sequence, and the inclusive bounds on that
 * sequence's length.
 *
 * **Invariant:** `maxItems` is a number, never absent. Criterion 3.6 requires a cardinality
 * Violation to name both bounds, and Requirement 10 wants validation bounded — an unbounded
 * sequence satisfies neither. An author who genuinely does not want an upper bound states the
 * largest one the consumer will accept, where a reviewer can see it.
 */
export interface CollectionCardinality {
  readonly minItems: number;
  readonly maxItems: number;
}

/** Any value with a Serializable Representation: the whole of what a Schema Definition holds. */
export type SerializableValue =
  | string
  | number
  | boolean
  | null
  | readonly SerializableValue[]
  | { readonly [key: string]: SerializableValue };

/**
 * One named member of a Schema Definition, as recorded.
 *
 * **Invariant:** the `default` key is present if and only if the Schema Author declared a
 * Default Value. Absence and `null` are therefore distinguishable, and both survive JSON.
 */
export interface Field {
  readonly name: string;
  readonly type: FieldType;
  readonly required: boolean;
  readonly collection: CollectionCardinality | null;
  readonly default?: SerializableValue;
  readonly constraints: readonly Constraint[];
}

/**
 * One described shape: the entire result of a `defineSchema` call and the sole record of it.
 *
 * **Invariant:** frozen on return, transitively. There is no implementation half — unlike spec
 * 002's `ProviderDefinition<T>`, every byte of this value is a Serializable Representation,
 * because ADR-0037 puts a definition verb under the rule that its value holds no function
 * reference at all.
 *
 * **Invariant:** `fields` is ordered as the Schema Author wrote it, and that order is the
 * traversal order a Validation Report's Violations appear in.
 */
export interface SchemaDefinition {
  /** The description string this definition was declared with, character for character. */
  readonly identity: string;
  /** The Fields this definition declares. Inherited Fields are not among them. */
  readonly fields: readonly Field[];
  /** The Schema Identity this definition extends, or `null`. At most one, ever. */
  readonly base: string | null;
}

/** What a Schema Author writes for one Field. Everything optional has a stated default. */
export interface FieldDeclaration {
  readonly name: string;
  readonly type: FieldType;
  /**
   * Whether a Candidate Value must carry this Field. Defaults to `true`: a member whose
   * purpose is deciding untrusted input fails closed, so a forgotten flag checks the Field
   * rather than skipping it.
   */
  readonly required?: boolean;
  readonly collection?: CollectionCardinality;
  readonly default?: SerializableValue;
  readonly constraints?: readonly Constraint[];
}

/** What a Schema Author writes for one Schema Definition. */
export interface SchemaOptions {
  /**
   * The base Schema Definition, **by value**. Only `extends.identity` is recorded; none of its
   * Fields are copied (criterion 6.1). The value is required rather than an identity string
   * because criteria 6.4, 6.5 and 6.6 make `defineSchema` reject a widening, a relaxation or a
   * cycle at declaration time, and none of the three is decidable from a string.
   */
  readonly extends?: SchemaDefinition;
  readonly fields: readonly FieldDeclaration[];
}

/**
 * Declare one shape.
 *
 * Reads nothing, calls nothing the caller supplied, and returns a transitively frozen value.
 *
 * @param description - the Schema Identity; must contain at least one non-whitespace character
 * @param options - the Fields and, where the shape extends another, the base definition by value
 * @returns a frozen `SchemaDefinition` that is already a Serializable Representation
 * @throws {EmptySchemaDescriptionError} When `description` has no non-whitespace character.
 * @throws {DuplicateFieldNameError} When two declared Fields share a name.
 * @throws {UnknownFieldTypeError} When a Field Type is neither published nor a Schema Reference.
 * @throws {EmptySchemaReferenceError} When a Schema Reference names the empty string.
 * @throws {UnknownConstraintKindError} When a Constraint Kind is outside the published set.
 * @throws {FunctionValuedDeclarationError} When a function appears where data is expected.
 * @throws {UnserializableDefaultError} When a Default Value has no Serializable Representation.
 * @throws {NarrowingTypeConflictError} When a declared Field retypes an Inherited Field.
 * @throws {NarrowingOptionalityConflictError} When a declared Field relaxes a required one.
 * @throws {ExtensionCycleError} When this identity already appears in the Extension Chain.
 *
 * @example
 * ```ts
 * const Address = defineSchema("core.address", {
 *   fields: [
 *     { name: "line1", type: "string", constraints: [{ kind: "maxLength", params: { value: 120 } }] },
 *     { name: "country", type: "string", constraints: [{ kind: "oneOf", params: { values: ["BH", "SA"] } }] },
 *   ],
 * });
 *
 * const Person = defineSchema("core.person", {
 *   fields: [
 *     { name: "name", type: "string" },
 *     { name: "age", type: "integer", required: false, constraints: [{ kind: "min", params: { value: 0 } }] },
 *     { name: "addresses", type: { schema: "core.address" }, collection: { minItems: 1, maxItems: 4 } },
 *   ],
 * });
 *
 * const Employee = defineSchema("hr.employee", { extends: Person, fields: [{ name: "staffId", type: "string" }] });
 * // Employee.base === "core.person"; Employee.fields holds staffId only.
 * ```
 */
export function defineSchema(description: string, options: SchemaOptions): SchemaDefinition;
````

**Behaviour.** `defineSchema` validates in a fixed order so that a declaration carrying two
defects raises deterministically the same one, and it assembles nothing until every check has
passed:

```
function defineSchema(description, options):
    assertSchemaIdentity(description)                     // criteria 2.1, 2.4, 2.5, 7.7
    seenNames = empty set
    fields = empty ordered list
    for each declaration in options.fields, in order:
        if declaration.name in seenNames: throw DuplicateFieldName(declaration.name)
        add declaration.name to seenNames
        assertFieldType(declaration.type)                 // criteria 8.3, 5.6
        for each constraint in declaration.constraints:
            assertConstraintKind(constraint.kind, declaration.name)      // criterion 8.4
        assertNoFunction(declaration, declaration.name)   // criterion 1.4, before 1.5
        if declaration has a default:
            assertSerializableValue(declaration.default, declaration.name)   // criterion 1.5
        append the normalised Field to fields            // required defaults true, collection to null
    base = options.extends
    if base is present:
        inherited = extensionMemo.effectiveFieldsOf(base)  // base's own Fields when it has no memo entry
        chain = [base.identity, ...extensionMemo.chainOf(base)]
        if description appears in chain: throw ExtensionCycle(chain)       // criterion 6.6
        for each field in fields whose name is in inherited:
            if field.type differs from inherited[name].type:
                throw NarrowingTypeConflict(name, inherited[name].type, field.type)   // 6.4
            if inherited[name].required and not field.required:
                throw NarrowingOptionalityConflict(name)                              // 6.5
    definition = { identity: description, fields, base: base ? base.identity : null }
    assertSerializable(definition)                        // criterion 1.2, the whole value
    freeze(definition) deeply                             // criterion 1.7
    extensionMemo.write(definition, merge(inherited, fields), chain)
    return definition
```

Two things this pseudocode says that are easy to miss. `inherited` is read from the **Extension
Memo**, which holds the base's _Effective_ Field Set — so a Field inherited from a grandparent is
checked exactly as one inherited from the parent, and criteria 6.4 and 6.5 are total over the
chain rather than over its last link. And the memo is written _after_ the definition is frozen,
so a rejected declaration leaves no trace in it.

**Failure modes:** none beyond rejection. The member opens no file, no socket and no database
(criteria 1.8, 3.8), so it has no dependency that can be unavailable. The Extension Memo is a
`WeakMap`: if a base Schema Definition is collected, its entry goes with it, and a definition
that is still reachable — the only kind anyone can pass to `defineSchema` — always has its entry.

### Schema Validator

**Responsibility:** decide one Candidate Value against one Schema Definition and report every
place it departs, without throwing, mutating or reading anything.

**Location:** `packages/os/schema/src/validation/`, published at the `"./validation"` subpath.

**Interface:**

```typescript
/** One step of a Field Path: a Field name, or a position within a sequence. */
export type PathSegment = string | number;

/** The ordered steps from the root of a Candidate Value to one Field within it. */
export type FieldPath = readonly PathSegment[];

/** The Violation Kinds the Schema Validator itself produces, as opposed to a Constraint's. */
export type StructuralKind =
  | "required" // a required Field the Candidate Value omits
  | "type" // a leaf outside its Field Type's Value Domain
  | "unknownField" // a key the Effective Field Set does not declare
  | "cardinality" // a sequence length outside the declared bounds
  | "unresolvedReference" // a Schema Reference the Resolution Source does not hold
  | "unresolvedBase" // a Base Schema Reference the Resolution Source does not hold
  | "depthExceeded"; // a Field Path longer than NESTING_DEPTH_LIMIT

/** What a Violation records as the thing that failed. See Open Question 3. */
export type ViolationKind = ConstraintKind | StructuralKind;

/**
 * One recorded failure.
 *
 * **Invariant:** `params` never holds a value taken from the Candidate Value (criterion 4.5). A
 * `type` Violation carries `expected` and `receivedKind` — the *kind* of what was found, never
 * the thing itself — so a report may be logged without leaking the payload that failed.
 */
export interface Violation {
  readonly path: FieldPath;
  readonly kind: ViolationKind;
  readonly params: { readonly [key: string]: SerializableValue };
}

/** The outcome of one validation. `accepted` and a non-empty `violations` cannot coexist. */
export type ValidationReport =
  | { readonly outcome: "accepted"; readonly violations: readonly [] }
  | { readonly outcome: "rejected"; readonly violations: readonly [Violation, ...Violation[]] };

/**
 * A caller-supplied mapping from Schema Identity to Schema Definition.
 *
 * A `Map<string, SchemaDefinition>` satisfies this structurally, and so does spec 011's
 * registry — which is the seam: this member declares the interface and implements no registry.
 */
export interface ResolutionSource {
  get(identity: string): SchemaDefinition | undefined;
}

export interface ValidateOptions {
  /** Required only when the Schema Definition, or anything it reaches, names another. */
  readonly resolve?: ResolutionSource;
}

/** The maximum Field Path length traversed within one Candidate Value. */
export const NESTING_DEPTH_LIMIT: 64;

/**
 * Decide `candidate` against `schema`.
 *
 * Never throws: a defect in the Candidate Value, in the Resolution Source, or in the depth of
 * either is a Violation in the returned report. Never mutates `candidate`. Reads no file, no
 * network endpoint and no database.
 *
 * @param schema - the Schema Definition to decide against
 * @param candidate - the value to decide; `unknown` because its type is exactly what is in doubt
 * @param options - the caller's Resolution Source, when the shape names another shape
 * @returns a Validation Report holding one Violation per failing Field, in traversal order
 */
export function validate(
  schema: SchemaDefinition,
  candidate: unknown,
  options?: ValidateOptions,
): ValidationReport;
```

**Behaviour.** The traversal is depth-first in declared Field order, and its two guards are the
Path Memo and the depth counter:

```
function validate(schema, candidate, resolve):
    violations = empty ordered list
    visit(schema, candidate, path = [], depth = 0, memo = empty set)
    return violations is empty ? accepted : rejected(violations)

function visit(schema, value, path, depth, memo):
    if depth > NESTING_DEPTH_LIMIT:
        record { path, kind: "depthExceeded", params: { limit: NESTING_DEPTH_LIMIT } }
        return                                                          // criterion 10.3
    if (value, schema.identity) in memo: return                         // criteria 5.4, 10.2, 10.4
    add (value, schema.identity) to memo
    effective = flatten(schema, resolve, path)                          // records unresolvedBase
    if value is not a plain object:
        record { path, kind: "type", params: { expected: "object", receivedKind: kindOf(value) } }
        return                                                          // criterion 10.5
    for each field of effective, in order:
        present = field.name is an own key of value
        if not present:
            if field has a default: continue                            // criterion 3.4
            if field.required: record { path + field.name, kind: "required", params: {} }
            continue                                                    // criterion 3.3
        member = value[field.name]
        if field.collection is not null:
            if member is not an array:
                record type Violation at path + field.name; continue
            if member.length outside [minItems, maxItems]:
                record { path + field.name, kind: "cardinality",
                         params: { length: member.length, minItems, maxItems } }
                continue                                                // criterion 3.6
            for index, element of member: decide(element, field, path + field.name + index)
        else:
            decide(member, field, path + field.name)
    for each own key of value not declared by effective:
        record { path + key, kind: "unknownField", params: { name: key } }   // criterion 3.5

function decide(leaf, field, path):
    if field.type is a Schema Reference:
        referenced = resolve?.get(field.type.schema)
        if referenced is undefined:
            record { path, kind: "unresolvedReference", params: { schema: field.type.schema } }
            return                                                      // criterion 5.3
        visit(referenced, leaf, path, depth + 1, memo)
        return
    if leaf is outside field.type's Value Domain:
        record { path, kind: "type", params: { expected: field.type, receivedKind: kindOf(leaf) } }
        return
    for each constraint of field.constraints, in declaration order:
        if applyConstraint(constraint, leaf) fails:
            record { path, kind: constraint.kind, params: constraint.params }   // criteria 4.1, 4.3
```

`flatten` walks the Base Schema Reference chain through the Resolution Source, merging each
ancestor's Fields under the descendant's — a derived Field of the same name shadows the inherited
one, and its Constraints are applied **in addition to** the base's rather than instead of them
(criterion 6.3), because a Derived Schema Definition that retypes or relaxes an Inherited Field
was already rejected at declaration. When an ancestor identity is absent from the Resolution
Source, `flatten` records an `unresolvedBase` Violation at the current Field Path and returns what
it has (criterion 6.7) — it does not throw, and it does not silently treat the shape as base-less.

One consequence worth stating plainly: a Derived Schema Definition is validated against its
Effective Field Set resolved _through the caller's Resolution Source_, not through the Extension
Memo. The memo exists only so `defineSchema` can check narrowing; `validate` never reads it. That
is what keeps criterion 8.6 true — the Schema Definition and the Resolution Source both come from
the caller, and the validator holds no state that could disagree with them.

**Failure modes:** a Resolution Source that throws is the one thing that can propagate out of
`validate`, because the source is the caller's code. The contract is stated in the TSDoc: a
`ResolutionSource.get` must be total and must not throw; a `Map` satisfies this trivially.

### Structure Serializer

**Responsibility:** prove that a Schema Definition is a Serializable Representation, and read one
back without trusting it.

**Location:** `packages/os/schema/src/serialization/`, published at `"./serialization"`.

**Interface:**

```typescript
/** A Schema Definition as plain data: the shape `JSON.stringify` and spec 011's reader see. */
export interface SerializableSchema {
  readonly identity: string;
  readonly fields: readonly Field[];
  readonly base: string | null;
}

/**
 * Project a Schema Definition to its Serializable Representation.
 *
 * Close to the identity function, and saying so plainly is the point: the guarantee comes from
 * `assertSerializable` at declaration, not from a conversion that strips. A conversion that
 * stripped would satisfy criterion 1.6 while losing criterion 1.4 — a Field holding a function
 * would be dropped at read time rather than rejected at write time, and a Definition Compiler
 * would see a shape no declaration ever had.
 *
 * @param schema - a Schema Definition from `defineSchema` or from `fromSerializable`
 * @returns a frozen plain object whose transitive closure holds only strings, numbers, booleans,
 * null, arrays and plain objects
 */
export function toSerializable(schema: SchemaDefinition): SerializableSchema;

/**
 * Read a Serializable Representation back as a Schema Definition.
 *
 * Validates in the same order and against the same rules `defineSchema` does, because its input
 * is by definition text that left the process. What it cannot check is anything that needs a
 * second definition: narrowing against a base, and the acyclicity of an Extension Chain, are
 * decidable only over a collection and belong to spec 011's registry.
 *
 * @param value - a parsed Serializable Representation, from `JSON.parse` or any other reader
 * @returns a frozen Schema Definition deep-equal to the one `toSerializable` was given
 * @throws {InvalidRepresentationError} When a required key is missing or of the wrong type.
 * @throws {UnknownFieldTypeError} When a Field Type is outside the published set.
 * @throws {UnknownConstraintKindError} When a Constraint Kind is outside the published set.
 * @throws {EmptySchemaDescriptionError} When `identity` has no non-whitespace character.
 */
export function fromSerializable(value: SerializableSchema): SchemaDefinition;
```

**ADR-0023, applied.** The declared Schema Definition is the source of truth; its Serializable
Representation is a projection of it, and the Extension Memo is a projection of the declarations
that produced it. Neither projection is ever edited and read back as authority: `fromSerializable`
re-validates rather than trusts, and the memo is rebuilt from declarations on every program run.
The one direction that is _not_ decided here is whether a representation carries a version — it
does not, because criterion 8.5 enumerates what must be present and a version is not among them,
and spec 011's IR Version governs the lowered form. Open Question 10 records it.

**Failure modes:** none beyond validation.

### Schema Errors

**Responsibility:** give every Declaration Rejection a stable code, a named offending element,
and one class a caller can branch on.

**Location:** `packages/os/schema/src/core/errors/`, a flat collection — ADR-0036 Decision 3:
one-line error classes get a file, not a folder.

**Interface:**

```typescript
/**
 * Base for every rejection this member raises. Raised only by `defineSchema` and
 * `fromSerializable`; `validate` raises none of them.
 *
 * A caller branches on `code`, never on `message`: the message names the offending element and
 * is written for a human reading a stack trace, so it is free to change.
 */
export abstract class SchemaError extends Error {
  abstract readonly code: `STACKRA_SCHEMA_${string}`;
}

/** A Schema Identity with no non-whitespace character. Criterion 2.4 names the length, not the string. */
export class EmptySchemaDescriptionError extends SchemaError {
  readonly code = "STACKRA_SCHEMA_EMPTY_DESCRIPTION";
  /** The rejected description string's length. The string itself is not carried. */
  readonly length: number;
}
```

The other ten follow the same shape, each carrying the one field its criterion requires it to
name. The full mapping is the Defect Catalogue in Error Handling.

**Behaviour:** every error is constructed from the offending element and formats its message from
it, so the message and the carried field cannot disagree.

**Failure modes:** none.

## Data Model

Nothing here is persisted. The "model" is the shape of the value `defineSchema` returns and the
shape it projects to — and because the value is transitively frozen at creation, "mutable after
write" has one answer for every row.

```mermaid
erDiagram
    SCHEMA_DEFINITION ||--o{ FIELD : "declares, in order"
    SCHEMA_DEFINITION |o--o| SCHEMA_DEFINITION : "extends, by identity"
    FIELD ||--o{ CONSTRAINT : "carries"
    FIELD |o--o| COLLECTION_CARDINALITY : "has at most one"
    FIELD |o--o| SCHEMA_DEFINITION : "may reference, by identity"
    SCHEMA_DEFINITION {
        string identity PK
        string base FK "null when not derived"
    }
    FIELD {
        string name PK
        string type "published type or schema reference"
        boolean required
        json default "key absent when undeclared"
    }
    CONSTRAINT {
        string kind "a Published Constraint Kind"
        json params "serializable, per kind"
    }
    COLLECTION_CARDINALITY {
        int minItems
        int maxItems
    }
```

| Field               | Type                                             | Nullable | Meaning                                                                                    | Mutable after write                                 |
| ------------------- | ------------------------------------------------ | -------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| `identity`          | `string`                                         | no       | The Schema Identity: the description string, character for character                       | no — frozen; it is what every reference resolves on |
| `fields`            | `readonly Field[]`                               | no       | The Fields this definition declares, in the order written; inherited ones are absent       | no — frozen array; order is traversal order         |
| `base`              | `string \| null`                                 | yes      | The Base Schema Reference: at most one Schema Identity this definition extends             | no — frozen                                         |
| `field.name`        | `string`                                         | no       | The key a Candidate Value carries this member under; unique within one definition          | no — frozen                                         |
| `field.type`        | `PublishedFieldType \| SchemaReference`          | no       | Which published type the leaf holds, or which other shape it is                            | no — frozen                                         |
| `field.required`    | `boolean`                                        | no       | Whether a Candidate Value must carry it; defaults to `true` when the author omits the flag | no — frozen                                         |
| `field.collection`  | `CollectionCardinality \| null`                  | yes      | `null` for one value; otherwise the inclusive length bounds of the sequence                | no — frozen                                         |
| `field.default`     | `SerializableValue` (key absent when undeclared) | n/a      | The literal a Candidate Value's omission stands in for                                     | no — frozen; the key's presence is the declaration  |
| `field.constraints` | `readonly Constraint[]`                          | no       | The restrictions applied to the leaf, in declaration order; empty array, never absent      | no — frozen                                         |
| `constraint.kind`   | `ConstraintKind`                                 | no       | Which published restriction this is; also what a Violation records                         | no — frozen                                         |
| `constraint.params` | per-kind object                                  | no       | The restriction's parameters; copied onto a Violation when it fails                        | no — frozen                                         |

### Migrations

There is no schema to migrate and no store to migrate it in. The equivalent obligation — what
happens when the _shape of the representation itself_ changes — is spec 011's `IR Version`, and
this design deliberately declines to invent a second version number beside it. The compatibility
rule that does bind here is the closure rule: adding a Field Type or a Constraint Kind changes
the member, the validator and spec 012's emitter together, so a representation authored under an
older vocabulary is readable by a newer `fromSerializable` and one authored under a newer
vocabulary is rejected by an older `fromSerializable` with `UnknownFieldTypeError` or
`UnknownConstraintKindError` — loudly, naming the kind, rather than being silently ignored.

## Correctness Properties

Property 1: Declaration fidelity

For every call `defineSchema(d, o)` that returns, the returned value's `identity` equals `d`, its
`fields` are the normalised images of `o.fields` at the same positions and in the same order, and
its `base` equals `o.extends.identity` when `o.extends` was supplied and `null` otherwise — never
an array, never two identities, never a value the author did not write.

**Validates: Requirements 1.1, 6.8**

Property 2: Serializable closure

For every Schema Definition returned by `defineSchema` or by `fromSerializable`, a recursive walk
of the whole value reaches only strings, finite numbers, booleans, `null`, arrays and plain
objects — no function, class, symbol, `Date`, `RegExp`, `Map`, `Set`, host object or non-finite
number at any depth, including inside a Default Value and inside every Constraint's parameters.

**Validates: Requirements 1.2**

Property 3: Declaration is pure

For every call to `defineSchema` whose arguments carry instrumented values — a getter, a
`toString`, a `valueOf`, a `Proxy` trap, a `Symbol.toPrimitive` — no instrumented value is
invoked, and for every such call no filesystem, network or database operation is performed, as
observed by stubbing `node:fs`, `node:http`, `node:https`, `node:net` and `globalThis.fetch` for
the duration of the call.

**Validates: Requirements 1.3, 1.8**

Property 4: Structural round trip

For every Schema Definition `s` exercising every member of the Published Field Type Set, every
member of the Published Constraint Kind Set, a Schema Reference, a collection, a Default Value
and a Base Schema Reference, `fromSerializable(JSON.parse(JSON.stringify(toSerializable(s))))`
is deep-equal to `s`, with the same Field order and the same `default`-key presence.

**Validates: Requirements 1.6**

Property 5: Definition immutability

For every Schema Definition and every reachable position within it — a top-level key, a `fields`
element, a `constraints` element, a `params` key, an array index — an assignment, a deletion, a
`push`, a `splice` or an `Object.defineProperty` leaves the value the declaration produced in
place, and the operation either throws in strict mode or is a no-op.

**Validates: Requirements 1.7**

Property 6: Identity is the description string, verbatim

For every description string containing at least one non-whitespace character, the returned
Schema Definition's `identity` is equal, character for character and code point for code point,
to the string supplied — no trimming, no case folding, no Unicode normalisation, no truncation.

**Validates: Requirements 2.1, 2.5**

Property 7: Identity equality is string equality

For every pair of description strings `a` and `b` with `a === b`, the two Schema Definitions
declared from them have equal `identity`, whatever their Fields, their base or their declaration
order; and for every pair with `a !== b`, their `identity` values differ.

**Validates: Requirements 2.2**

Property 8: Representation completeness

For every Schema Definition, `JSON.parse(JSON.stringify(toSerializable(s)))` carries the Schema
Identity, and for every Field of `s` carries that Field's name, its Field Type, its required
flag, its Collection Cardinality when declared, its Default Value when declared, each Constraint's
Constraint Kind and every one of that Constraint's parameters, its Schema Reference when its Field
Type is one, and the Base Schema Reference when `s` has one — each recoverable without holding the
module that declared `s`.

**Validates: Requirements 2.3, 8.5**

Property 9: Acceptance is exactly conformance

For every pair of a Schema Definition and a Candidate Value, the Validation Report's outcome is
`accepted` with zero Violations if and only if the Candidate Value satisfies every Field's
presence rule, every Field Type's Value Domain, every Collection Cardinality bound and every
Constraint of that Schema Definition's Effective Field Set and declares no key the Effective Field
Set does not; and is `rejected` with at least one Violation otherwise.

**Validates: Requirements 3.1, 3.2**

Property 10: A required Field's omission is reported at its own path

For every Schema Definition, every Field of its Effective Field Set marked required and carrying
no Default Value, and every Candidate Value omitting that Field, the Validation Report holds a
Violation whose Field Path is the path of the containing object extended by that Field's name and
whose Violation Kind is `required`.

**Validates: Requirements 3.3**

Property 11: A Default Value stands in for an omitted Field

For every Field carrying a Default Value and every Candidate Value omitting that Field, the
Validation Report holds no Violation at that Field's Field Path, and the report is identical to
the report for the same Candidate Value with that Field present and holding the Default Value.

**Validates: Requirements 3.4**

Property 12: The Effective Field Set is the whole of the admissible set

For every Candidate Value and every own enumerable key of it that the Effective Field Set does not
declare, the Validation Report holds exactly one Violation whose Field Path ends at that key, whose
Violation Kind is `unknownField`, and whose parameters name the key.

**Validates: Requirements 3.5**

Property 13: A sequence length is decided against both bounds

For every Field declaring a Collection Cardinality `{ minItems, maxItems }` and every Candidate
Value holding at that Field an array whose length falls outside the inclusive interval, the
Validation Report holds a Violation at that Field's Field Path with Violation Kind `cardinality`
whose parameters name the observed length, `minItems` and `maxItems`.

**Validates: Requirements 3.6**

Property 14: Validation is pure and deterministic

For every triple of a Schema Definition, a Candidate Value and a Resolution Source, the Candidate
Value is deep-equal to a structural snapshot of itself taken before the call; no filesystem,
network or database operation is performed during the call, as observed by the same stubs as
Property 3; and two applications of the same triple within one process produce deep-equal
Validation Reports, with Violations in the same order.

**Validates: Requirements 3.7, 3.8, 10.1**

Property 15: A Violation names where and what

For every Violation in every Validation Report, `path` is an array of Path Segments, `kind` is a
member of the Published Constraint Kind Set or of the Structural Kind Set, and when `kind` is a
Constraint Kind that takes parameters, `params` is deep-equal to the parameters of the Constraint
that produced it.

**Validates: Requirements 4.1, 4.3**

Property 16: One Violation per failing Field

For every Candidate Value departing from a Schema Definition at a set F of Fields, the single
returned Validation Report holds at least one Violation whose Field Path ends at each member of F,
and the count of distinct Field Paths in the report equals the cardinality of F — validation stops
at no failing Field.

**Validates: Requirements 4.2**

Property 17: A Field Path locates the offending position

For every Violation in every Validation Report, following `path` segment by segment from the root
of the Candidate Value reaches the offending node — and for a `required` Violation, reaches the
container that omits it, with the final segment naming the omitted Field; a numeric segment
appears at, and only at, a position within a sequence, and equals that element's index.

**Validates: Requirements 4.4**

Property 18: No rejected content is copied into a report

For every Candidate Value whose leaves are uniquely tagged sentinel values, no sentinel is
reachable by a recursive walk of the returned Validation Report — not in `params`, not in `path`,
not in any message — for any Schema Definition and any Resolution Source.

**Validates: Requirements 4.5**

Property 19: Violation order is traversal order

For every Validation Report, the Violations form one array whose order equals the order a
depth-first traversal visits their Field Paths: Fields in Effective Field Set order, sequence
elements in ascending index order, a referenced Schema Definition's Violations between the
Violations of the Fields declared before and after it, and `unknownField` Violations after the
declared Fields of the same container.

**Validates: Requirements 4.6**

Property 20: A reference is an identity, never a copy

For every Schema Definition declaring a Field whose Field Type is a Schema Reference, and for
every Derived Schema Definition, a recursive walk of the declaring definition reaches the
referenced or base Schema Identity as a string and reaches no Field, Constraint or identity
belonging to the referenced or base Schema Definition — object-identity comparison against the
referenced definition and each of its Fields finds no match at any depth.

**Validates: Requirements 5.1, 6.1**

Property 21: Resolution is caller-supplied and demand-driven

For every validation, every lookup of a Schema Identity is a call to the `ResolutionSource` the
caller passed — an instrumented source records one call per distinct identity reached and no
identity is resolved by any other means; and for every Schema Definition whose Fields declare no
Schema Reference and which carries no Base Schema Reference, validation with no Resolution Source
supplied returns a Validation Report rather than throwing.

**Validates: Requirements 5.2, 5.5, 8.6**

Property 22: An unresolved identity is a Violation, not a throw

For every Schema Identity reached during validation that the Resolution Source does not hold, the
call returns a Validation Report holding a Violation that names that Schema Identity in its
parameters and the Field Path at which it was reached, with Violation Kind `unresolvedReference`
for a Field's Schema Reference and `unresolvedBase` for a Base Schema Reference.

**Validates: Requirements 5.3, 6.7**

Property 23: Cyclic references terminate in bounded work

For every set of Schema Definitions whose Schema References form a cycle of any length, and every
finite Candidate Value — including one whose own object graph is cyclic — validation returns a
Validation Report, and the pair `(Candidate Value node, Schema Identity)` is visited at most once,
so the count of `visit` invocations is at most the product of the Candidate Value's node count and
the number of distinct Schema Identities reached.

**Validates: Requirements 5.4, 10.2, 10.4**

Property 24: Depth beyond the limit is reported, not thrown

For every Candidate Value presenting a Field Path longer than `NESTING_DEPTH_LIMIT`, validation
returns a Validation Report holding a Violation whose Violation Kind is `depthExceeded` and whose
Field Path is the path of length `NESTING_DEPTH_LIMIT` at which the limit was reached, and the
call raises no `RangeError` and no other exception.

**Validates: Requirements 10.3**

Property 25: A Candidate Value outside the value domain is rejected at the root

For every Candidate Value that is neither a plain object, nor an array, nor a member of any
Published Field Type's Value Domain — `undefined`, a function, a symbol, a `Date`, a class
instance, `NaN` — validation returns a Validation Report whose outcome is `rejected` and which
holds a Violation whose Field Path is the empty root path.

**Validates: Requirements 10.5**

Property 26: Derived validation equals flattened validation

For every Derived Schema Definition `d`, every Resolution Source holding its whole Extension
Chain, and every Candidate Value, the Validation Report for `d` is deep-equal to the Validation
Report for the base-less Schema Definition whose Fields are `d`'s Effective Field Set in Effective
Field Set order — a Field inherited from any ancestor is applied exactly as a declared one.

**Validates: Requirements 6.2**

Property 27: Constraints accumulate along the Extension Chain

For every Inherited Field carrying Constraint set B on its base and Constraint set D on the
Derived Schema Definition, and every Candidate Value, the Validation Report holds a Violation for
each member of B ∪ D the value departs from — a Constraint declared on the base is applied to a
Candidate Value validated against the derivative, and one declared on the derivative is applied in
addition to it, never instead of it.

**Validates: Requirements 6.3**

Property 28: Declaration-time rejection is total, immediate and identifying

For every declaration carrying exactly one defect from the Defect Catalogue, `defineSchema`
throws before returning any value, the thrown value is the catalogued `SchemaError` subclass
carrying the catalogued `code`, the error's named field holds the offending element the criterion
requires it to name, the Extension Memo holds no entry for the rejected declaration, and every
Schema Definition declared before the call is unchanged.

**Validates: Requirements 1.4, 1.5, 2.4, 5.6, 6.4, 6.5, 6.6, 8.3, 8.4**

Property 29: The two published surfaces are disjoint

For every symbol name exported from any of `@stackra/schema`'s three entry points and every
symbol name the Contracts Package publishes from its root, the two sets share no name; every
Contracts symbol this member uses is imported from `@stackra/contracts` rather than re-declared;
and no exported symbol of this member describes the dependency-injection vocabulary a container
and its callers exchange, nor does any Contracts symbol describe a data shape decided against a
Candidate Value.

**Validates: Requirements 7.1, 7.2, 7.3**

Property 30: No path from the Contracts Package to the Schema Package

For every dependency block of `packages/os/contracts/package.json` — `dependencies`,
`devDependencies`, `peerDependencies`, `optionalDependencies` — `@stackra/schema` is absent; and
for any edge set in which it is present, `turbo run build` reports a cyclic package dependency
graph and exits non-zero before running a task.

**Validates: Requirements 7.4**

Property 31: The two definition types are mutually unassignable

For every expression of type `SchemaDefinition` and every position expecting spec 002's
`ProviderDefinition<T>`, and for every expression of that type in a position expecting
`SchemaDefinition`, the Type Checker reports an error whose text names both type names — verified
by `// @ts-expect-error` assertions whose absence of an error is itself a `tsc` error.

**Validates: Requirements 7.5, 7.6**

Property 32: Schema Identity and Token Identity share a rule and not a type

For every description string, `defineSchema(s, …)` succeeds if and only if `defineToken(s)`
succeeds — both accept exactly the strings holding at least one non-whitespace character and both
record the string verbatim; and `SchemaIdentity` and the Contracts Package's Token identity are
two separately declared types, neither reachable from the other's declaration.

**Validates: Requirements 7.7**

Property 33: The published vocabulary is fixed when the member is built

For every program using this member, the members of `FIELD_TYPES` and `CONSTRAINT_KINDS` read at
any two points in the process are the same, no exported operation adds to or removes from either
set, both are frozen, and a mutation attempt on either leaves it unchanged.

**Validates: Requirements 8.1, 8.2**

Property 34: Every published capability resolves from a declared subpath

For every one of the declaration verb, the Published Field Type Set, the Published Constraint Kind
Set and the Schema Validator, the symbol resolves by importing one of the subpaths declared in the
member's `exports` map, and every subpath in that map resolves to a barrel that declares nothing
of its own and re-exports each symbol by name.

**Validates: Requirements 8.7**

Property 35: Versions are catalog references

For every entry of every dependency block in the member's `package.json`, the specifier is
`workspace:*` or `catalog:` or `catalog:<name>`, never a literal range; and for any literal
introduced, `pnpm validate` reports `LITERAL_VERSION` naming the dependency and exits non-zero.

**Validates: Requirements 9.1, 9.7**

Property 36: Archetype conformance

For every directory under the member's `src/`, none is named `presentation`, none is one of
ADR-0004's four domain layers, `src/core/` imports no sibling entry point, and every subpath in
the `exports` map other than `"."` maps to a directory directly under `src/` holding its own
barrel.

**Validates: Requirements 9.4**

### Requirement coverage

Sixty-seven criteria, sixty-seven rows.

| Requirement | Criterion | Classification | Covered by                                  |
| ----------- | --------- | -------------- | ------------------------------------------- |
| 1           | 1.1       | Universal      | Property 1                                  |
| 1           | 1.2       | Universal      | Property 2                                  |
| 1           | 1.3       | Universal      | Property 3                                  |
| 1           | 1.4       | Universal      | Property 28                                 |
| 1           | 1.5       | Universal      | Property 28                                 |
| 1           | 1.6       | Universal      | Property 4                                  |
| 1           | 1.7       | Universal      | Property 5                                  |
| 1           | 1.8       | Universal      | Property 3                                  |
| 2           | 2.1       | Universal      | Property 6                                  |
| 2           | 2.2       | Universal      | Property 7                                  |
| 2           | 2.3       | Universal      | Property 8                                  |
| 2           | 2.4       | Universal      | Property 28                                 |
| 2           | 2.5       | Universal      | Property 6                                  |
| 3           | 3.1       | Universal      | Property 9                                  |
| 3           | 3.2       | Universal      | Property 9                                  |
| 3           | 3.3       | Universal      | Property 10                                 |
| 3           | 3.4       | Universal      | Property 11                                 |
| 3           | 3.5       | Universal      | Property 12                                 |
| 3           | 3.6       | Universal      | Property 13                                 |
| 3           | 3.7       | Universal      | Property 14                                 |
| 3           | 3.8       | Universal      | Property 14                                 |
| 4           | 4.1       | Universal      | Property 15                                 |
| 4           | 4.2       | Universal      | Property 16                                 |
| 4           | 4.3       | Universal      | Property 15                                 |
| 4           | 4.4       | Universal      | Property 17                                 |
| 4           | 4.5       | Universal      | Property 18                                 |
| 4           | 4.6       | Universal      | Property 19                                 |
| 5           | 5.1       | Universal      | Property 20                                 |
| 5           | 5.2       | Universal      | Property 21                                 |
| 5           | 5.3       | Universal      | Property 22                                 |
| 5           | 5.4       | Universal      | Property 23                                 |
| 5           | 5.5       | Universal      | Property 21                                 |
| 5           | 5.6       | Universal      | Property 28                                 |
| 6           | 6.1       | Universal      | Property 20                                 |
| 6           | 6.2       | Universal      | Property 26                                 |
| 6           | 6.3       | Universal      | Property 27                                 |
| 6           | 6.4       | Universal      | Property 28                                 |
| 6           | 6.5       | Universal      | Property 28                                 |
| 6           | 6.6       | Universal      | Property 28                                 |
| 6           | 6.7       | Universal      | Property 22                                 |
| 6           | 6.8       | Universal      | Property 1                                  |
| 7           | 7.1       | Universal      | Property 29                                 |
| 7           | 7.2       | Universal      | Property 29                                 |
| 7           | 7.3       | Universal      | Property 29                                 |
| 7           | 7.4       | Universal      | Property 30                                 |
| 7           | 7.5       | Universal      | Property 31                                 |
| 7           | 7.6       | Universal      | Property 31                                 |
| 7           | 7.7       | Universal      | Property 32                                 |
| 8           | 8.1       | Universal      | Property 33                                 |
| 8           | 8.2       | Universal      | Property 33                                 |
| 8           | 8.3       | Universal      | Property 28                                 |
| 8           | 8.4       | Universal      | Property 28                                 |
| 8           | 8.5       | Universal      | Property 8                                  |
| 8           | 8.6       | Universal      | Property 21                                 |
| 8           | 8.7       | Universal      | Property 34                                 |
| 9           | 9.1       | Universal      | Property 35                                 |
| 9           | 9.2       | Example        | Testing Strategy, case `task-vocabulary`    |
| 9           | 9.3       | Example        | Testing Strategy, case `tier-tag`           |
| 9           | 9.4       | Universal      | Property 36                                 |
| 9           | 9.5       | Example        | Testing Strategy, case `adr-names-the-verb` |
| 9           | 9.6       | Example        | Testing Strategy, case `verify-green`       |
| 9           | 9.7       | Universal      | Property 35                                 |
| 10          | 10.1      | Universal      | Property 14                                 |
| 10          | 10.2      | Universal      | Property 23                                 |
| 10          | 10.3      | Universal      | Property 24                                 |
| 10          | 10.4      | Universal      | Property 23                                 |
| 10          | 10.5      | Universal      | Property 25                                 |

## Error Handling

This member's whole error policy is one sentence: **a defect in a declaration throws; a defect in
a value is reported.** `defineSchema` and `fromSerializable` raise; `validate` raises nothing, for
any Candidate Value, any Resolution Source and any depth. There is no I/O, no timeout, no
concurrency and no partial write, so the taxonomy is one level deep and the whole of the throwing
half is the Defect Catalogue.

### Error hierarchy

```mermaid
graph TD
    E["Error"] --> SE["SchemaError<br/>code: STACKRA_SCHEMA_*"]
    SE --> ESD["EmptySchemaDescriptionError"]
    SE --> DFN["DuplicateFieldNameError"]
    SE --> UFT["UnknownFieldTypeError"]
    SE --> UCK["UnknownConstraintKindError"]
    SE --> ESR["EmptySchemaReferenceError"]
    SE --> FVD["FunctionValuedDeclarationError"]
    SE --> USD["UnserializableDefaultError"]
    SE --> NTC["NarrowingTypeConflictError"]
    SE --> NOC["NarrowingOptionalityConflictError"]
    SE --> EXC["ExtensionCycleError"]
    SE --> IVR["InvalidRepresentationError"]
    E --> CE["ContractsError<br/>code: STACKRA_CONTRACTS_*"]
    CE --> ETD["EmptyTokenDescriptionError<br/>owned by the Contracts Package"]
```

```typescript
export abstract class SchemaError extends Error {
  abstract readonly code: `STACKRA_SCHEMA_${string}`;
}
```

`EmptyTokenDescriptionError` is drawn to show the whole surface a caller of both members can
catch. It belongs to `@stackra/contracts`; this member neither re-homes it nor wraps it, and
`EmptySchemaDescriptionError` is a separate class applying the same predicate — which is exactly
what criterion 7.7 asks for: one rule, two declared types.

### The Defect Catalogue

| Defect                                                                           | Detection                                                                           | Error                               | `code` suffix                    | Names                                                            | Criterion          |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------- | -------------------------------- | ---------------------------------------------------------------- | ------------------ |
| Description has no non-whitespace character                                      | `trim().length === 0`, before anything else                                         | `EmptySchemaDescriptionError`       | `EMPTY_DESCRIPTION`              | `length: number`                                                 | 2.4                |
| Two declared Fields share a name                                                 | name set, in declaration order                                                      | `DuplicateFieldNameError`           | `DUPLICATE_FIELD_NAME`           | `field: string`                                                  | derived — see OQ 9 |
| Field Type is neither published nor a Schema Reference                           | membership test against `FIELD_TYPES`                                               | `UnknownFieldTypeError`             | `UNKNOWN_FIELD_TYPE`             | `declared: unknown`, `published: string[]`                       | 8.3                |
| Schema Reference names the empty string                                          | `reference.schema.trim().length === 0`                                              | `EmptySchemaReferenceError`         | `EMPTY_SCHEMA_REFERENCE`         | `field: string`                                                  | 5.6                |
| Constraint Kind outside the published set                                        | membership test against `CONSTRAINT_KINDS`                                          | `UnknownConstraintKindError`        | `UNKNOWN_CONSTRAINT_KIND`        | `declared: unknown`, `field: string`                             | 8.4                |
| A function where a Field Type, a Constraint parameter or a Default Value belongs | `typeof === "function"` in the per-Field walk, run **before** the serializable walk | `FunctionValuedDeclarationError`    | `FUNCTION_VALUED_DECLARATION`    | `field: string`, `position: "type" \| "constraint" \| "default"` | 1.4                |
| Default Value with no Serializable Representation                                | recursive walk of the default                                                       | `UnserializableDefaultError`        | `UNSERIALIZABLE_DEFAULT`         | `field: string`, `kind: string`                                  | 1.5                |
| Declared Field retypes an Inherited Field                                        | Effective Field Set comparison from the Extension Memo                              | `NarrowingTypeConflictError`        | `NARROWING_TYPE_CONFLICT`        | `field`, `inheritedType`, `declaredType`                         | 6.4                |
| Declared Field relaxes a required Inherited Field                                | same comparison, optionality clause                                                 | `NarrowingOptionalityConflictError` | `NARROWING_OPTIONALITY_CONFLICT` | `field: string`                                                  | 6.5                |
| This identity already appears in the Extension Chain                             | chain membership, from the Extension Memo                                           | `ExtensionCycleError`               | `EXTENSION_CYCLE`                | `chain: string[]`, in the order reached                          | 6.6                |
| A Serializable Representation missing a key or holding the wrong type            | `fromSerializable`'s shape check                                                    | `InvalidRepresentationError`        | `INVALID_REPRESENTATION`         | `path: string`, `expected: string`                               | 1.6 (read side)    |

`FunctionValuedDeclarationError` is raised before `UnserializableDefaultError` for a declaration
whose Default Value is a function, because both apply and exactly one error must be deterministic;
criterion 1.4 is the more specific statement and names the more useful remedy.

### Decisions

| Failure                                              | Detection                               | Response                                      | Caller sees                                            | Retryable                                    |
| ---------------------------------------------------- | --------------------------------------- | --------------------------------------------- | ------------------------------------------------------ | -------------------------------------------- |
| Any Defect Catalogue entry                           | validation inside `defineSchema`        | throw before the value is assembled           | the catalogued `SchemaError`                           | No — the input is wrong, not the moment      |
| Two defects in one declaration                       | the fixed step order above              | throw for the earlier step only               | one error, deterministically the same                  | No                                           |
| A Candidate Value departing at one or many Fields    | the traversal                           | record one Violation per failing Field        | a rejected Validation Report                           | No — the value is wrong                      |
| A Schema Reference the Resolution Source lacks       | `resolve.get` returns `undefined`       | record `unresolvedReference`, keep going      | a rejected report naming the identity                  | Yes — with a Resolution Source that holds it |
| A Base Schema Reference the Resolution Source lacks  | `flatten`'s lookup                      | record `unresolvedBase`, flatten what remains | a rejected report naming the identity                  | Yes — same                                   |
| A Field Path deeper than the limit                   | depth counter in `visit`                | record `depthExceeded`, stop that branch      | a rejected report naming the path                      | No                                           |
| A cyclic Schema Reference or cyclic Candidate Value  | the Path Memo                           | stop re-entering the pair; continue           | a report, not a stack overflow                         | No                                           |
| A Resolution Source that throws                      | not caught                              | propagate                                     | the caller's own error                                 | No — the contract says `get` is total        |
| A hand-authored representation with an unknown kind  | `fromSerializable`                      | throw naming the kind                         | `UnknownFieldTypeError` / `UnknownConstraintKindError` | No                                           |
| Literal version range in `package.json`              | `validate-repository.mjs` manifest scan | `pnpm validate` exits non-zero                | `LITERAL_VERSION` + dependency                         | No                                           |
| A reverse dependency edge from the Contracts Package | `turbo run build` graph construction    | the build refuses to schedule                 | a cyclic dependency graph error                        | No                                           |

**Partial-failure ordering:** there is no multi-step side effect to order. `defineSchema` either
returns a frozen value or throws, and writes to exactly one place besides its return value — the
Extension Memo — _after_ the value is frozen, so a rejected declaration leaves the memo untouched
and a later declaration against the same base sees exactly what it saw before. `validate` writes
nothing anywhere. A Schema Author whose module raises at import time has a module that did not
finish evaluating, which is the same reconcilable state as a syntax error and for the same reason.

## Testing Strategy

Four levels, all inside the member, all runnable by `vitest run` with no process beyond it. Unit
tests cover one function each. Property-based tests use `fast-check` generators over the domains
below — a new devDependency needing a catalog entry (Open Question 6); without it the properties
degrade to table-driven cases over a fixed domain, which is weaker and is said so here rather than
discovered later. Type-level assertions live in `.test-d.ts` files inside `__tests__/`, checked by
the member's own `typecheck` task and reported per assertion by vitest's typecheck mode.
Member-conformance assertions read the member's own `package.json`, `turbo.jsonc` and file tree
with `node:fs`.

The generator that most of this rests on is **`arbitrarySchema`**: it draws a Schema Definition
from the published vocabulary — 0–8 Fields, each a published Field Type or a Schema Reference into
a pool of sibling identities, each optionally a collection and optionally defaulted, each with
0–3 Constraints drawn from the kinds its Field Type admits — together with **`conformingValue`**,
which draws a Candidate Value that satisfies it by construction, and **`mutate`**, which applies
one named departure to a conforming value. The three together give every property below its
domain, and `conformingValue` is what makes Property 9's "if and only if" testable in both
directions rather than only the easy one.

### Property-based tests

| Property    | Generator / domain                                                                                                  | Assertion                                                                                                         |
| ----------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Property 1  | random well-formed declarations, with and without `extends`                                                         | `identity`, `fields` positions and order, and `base` equal what was written                                       |
| Property 2  | random well-formed declarations                                                                                     | recursive walk of the returned value finds only permitted value kinds                                             |
| Property 3  | random declarations whose arguments carry counter-instrumented getters, proxies and `toString`                      | every counter is 0 after the call; every I/O stub records no call                                                 |
| Property 4  | random schemas drawn to cover every Field Type, every Constraint Kind, a reference, a collection, a default, a base | `fromSerializable(JSON.parse(JSON.stringify(toSerializable(s))))` deep-equals `s`                                 |
| Property 5  | random schemas × every reachable position                                                                           | after an attempted write the position holds its creation value; strict-mode `TypeError` asserted                  |
| Property 6  | random strings holding at least one non-whitespace character, including astral and combining sequences              | `identity` is code-point-identical to the input                                                                   |
| Property 7  | random string pairs, equal and unequal                                                                              | `identity` equality tracks string equality exactly                                                                |
| Property 8  | random schemas                                                                                                      | each enumerated element of criterion 8.5 is recoverable from the parsed representation                            |
| Property 9  | random schemas × `conformingValue`, and × `mutate` with one departure                                               | conforming ⇒ accepted with zero Violations; mutated ⇒ rejected with at least one                                  |
| Property 10 | random schemas × conforming values with one required, undefaulted Field deleted                                     | a `required` Violation at that Field's path and at no other path                                                  |
| Property 11 | random schemas with defaulted Fields × conforming values with those Fields deleted                                  | report equals the report for the value with the default written in                                                |
| Property 12 | random schemas × conforming values with N undeclared keys added                                                     | exactly N `unknownField` Violations, each naming its key                                                          |
| Property 13 | random collection Fields × arrays of lengths spanning below, inside and above the bounds                            | a `cardinality` Violation exactly outside the interval, naming length and both bounds                             |
| Property 14 | random triples, each validated twice, with a structural snapshot taken first                                        | candidate deep-equal to its snapshot; both reports deep-equal; every I/O stub records no call                     |
| Property 15 | random schemas × mutated values                                                                                     | every Violation's `kind` is in the published union; a Constraint Violation's `params` deep-equal the Constraint's |
| Property 16 | random schemas × values mutated at 1–6 distinct Fields                                                              | distinct Field Path count equals the mutation count                                                               |
| Property 17 | random nested and collection-bearing schemas × mutated values                                                       | each `path` resolves from the root to the mutated node; numeric segments equal array indices                      |
| Property 18 | random values whose leaves are unique sentinels                                                                     | no sentinel reachable from the report                                                                             |
| Property 19 | random schemas × values mutated at many Fields                                                                      | the Violation order equals an independently computed depth-first order                                            |
| Property 20 | random referencing and derived schemas                                                                              | object-identity walk finds no referenced Field, Constraint or identity object                                     |
| Property 21 | random schemas × an instrumented Resolution Source; plus reference-free schemas with no source                      | one lookup per distinct identity reached, no other resolution path; reference-free returns a report               |
| Property 22 | random schemas × Resolution Sources with 1–3 identities removed                                                     | one `unresolvedReference` or `unresolvedBase` per removed identity, naming it and the path                        |
| Property 23 | random cyclic reference graphs × finite candidates, including self-referential candidate objects                    | a report is returned; the instrumented `visit` counter is at most nodes × identities                              |
| Property 24 | candidates nested 60–80 levels deep                                                                                 | no throw; a `depthExceeded` Violation at the 64-segment path                                                      |
| Property 25 | `undefined`, functions, symbols, `Date`, `NaN`, class instances                                                     | rejected, with a Violation at the empty root path                                                                 |
| Property 26 | random Extension Chains of length 1–4 × conforming and mutated values                                               | the derived report deep-equals the report against the independently flattened schema                              |
| Property 27 | random Inherited Fields with base and derived Constraint sets                                                       | every member of B ∪ D that the value departs from yields a Violation                                              |
| Property 28 | a well-formed declaration × the Defect Catalogue, one defect injected per case                                      | the catalogued class and `code`; the named field identifies the defect; the memo is untouched                     |
| Property 29 | the three entry points' exported names × the Contracts Package's root exports                                       | the name sets are disjoint; no Contracts symbol is re-declared here                                               |
| Property 30 | every dependency block of `packages/os/contracts/package.json`                                                      | `@stackra/schema` absent                                                                                          |
| Property 31 | type-level: `SchemaDefinition` and `ProviderDefinition<T>` in each other's positions                                | both sit under `// @ts-expect-error`; an absent error fails `typecheck`                                           |
| Property 32 | random strings, each passed to both `defineSchema` and `defineToken`                                                | the two accept and reject exactly the same strings; both record verbatim                                          |
| Property 33 | `FIELD_TYPES` and `CONSTRAINT_KINDS`, read twice and mutated once                                                   | equal reads; frozen; mutation leaves the set unchanged                                                            |
| Property 34 | every subpath in the `exports` map                                                                                  | it resolves; its barrel declares nothing; the four named capabilities are reachable                               |
| Property 35 | every entry of every dependency block in the member's `package.json`                                                | the specifier is `workspace:*` or `catalog:*`; `pnpm validate` names any literal                                  |
| Property 36 | every directory under `src/` and every `exports` subpath                                                            | no `presentation`, no four-layer name; `core/` imports no sibling entry point                                     |

### Example-level test cases

| Case                 | Derived from    | Setup                                                          | Expected                                                                                                               |
| -------------------- | --------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `task-vocabulary`    | Requirement 9.2 | read the member's own `package.json`                           | `scripts` defines exactly `build`, `typecheck`, `lint`, `test`, `format`, `format:check`, `clean`                      |
| `tier-tag`           | Requirement 9.3 | read the member's `turbo.jsonc`                                | `extends` is `["//"]` and `tags` is exactly `["tier:lib"]`                                                             |
| `adr-names-the-verb` | Requirement 9.5 | read `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md` | the Definition-verb row names `defineSchema`, and the same ADR names `@stackra/schema` as its owning member            |
| `verify-green`       | Requirement 9.6 | run `pnpm verify` from the repository root                     | the member's `format:check`, `lint`, `typecheck`, `test` and `build` tasks all report passing, and `validate` is clean |

### Rejection cases — the Defect Catalogue's obligation set

One case per catalogue entry, named for the defect, each asserting the error class, the `code`,
and the field that names the offending element.

| Case                                     | Criterion | Trigger                                                                               |
| ---------------------------------------- | --------- | ------------------------------------------------------------------------------------- |
| `rejects-empty-description`              | 2.4       | `defineSchema("   ", { fields: [] })`                                                 |
| `rejects-duplicate-field-name`           | OQ 9      | two Field declarations named `id`                                                     |
| `rejects-unknown-field-type`             | 8.3       | `{ name: "x", type: "decimal" as never }`                                             |
| `rejects-empty-schema-reference`         | 5.6       | `{ name: "x", type: { schema: "" } }`                                                 |
| `rejects-unknown-constraint-kind`        | 8.4       | `constraints: [{ kind: "matches", params: {} } as never]`                             |
| `rejects-function-valued-declaration`    | 1.4       | `{ name: "x", type: "string", default: (() => "d") as never }`                        |
| `rejects-unserializable-default`         | 1.5       | `{ name: "x", type: "string", default: new Date() as never }`                         |
| `rejects-narrowing-type-conflict`        | 6.4       | base declares `age: integer`; derivative declares `age: string`                       |
| `rejects-narrowing-optionality-conflict` | 6.5       | base declares `name` required; derivative declares `name` with `required: false`      |
| `rejects-extension-cycle`                | 6.6       | `A` extends `B` extends `C`, then a fourth declared with `C`'s identity extending `A` |
| `rejects-invalid-representation`         | 1.6       | `fromSerializable({ identity: "x" } as never)` — `fields` absent                      |

### Out of scope for automated testing

- **`pnpm verify` running inside the member's own suite.** The `verify-green` case is run by CI
  and by a reviewer, not by a test — a test that invoked the repository's full verification would
  recurse into itself.
- **That a docblock says something the type does not** (ADR-0011 D2). `doc-standard.mjs` proves a
  docblock exists, not that it earns its place. That stays with the reviewer.
- **That the Published Field Type Set is sufficient.** Whether four types and five constraint
  kinds can express the shapes Wave 2 needs is a judgement a test cannot make; the first shape
  that cannot be expressed is the evidence, and Open Questions 7 and 8 record the two most likely.
- **Cost of a Constraint as opposed to its result.** Requirement 10's criteria bound traversal,
  not arithmetic, and the five published kinds are each O(1) or O(number of enumerated values) by
  construction. This is the reason a `pattern` constraint is not in the Wave 1 set: a regular
  expression's cost is not bounded by anything in the Schema Definition, and adding one would make
  Requirement 10 a claim this member could not keep.

## Open Questions

| #   | Question                                                                                                                                                                                                                                                                                                                          | Blocking?                                           | Assumed for now                                                                                                                                                                                                        | Resolved by                                    |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| 1   | ADR-0037 names no schema verb in any of its three families, and its "What this does not do" says it creates none. Criterion 9.5 makes the amendment a condition of publishing the verb. What is the verb called, and is the amendment an ADR revision or a new ADR superseding the table?                                         | **Yes — for criterion 9.5 only**                    | `defineSchema`, **Definition verb** family, owning member `@stackra/schema`, added to ADR-0037's Decision 1 table as a revision. Nothing else in this design depends on the spelling.                                  | `docs-governance` + `architecture-guardian`    |
| 2   | `STRUCT_SCOPE` in `validate-repository.mjs` is `["packages/os/contracts", "packages/os/metadata", "packages/os/testing"]`, so every `STRUCT_*` diagnostic is blind to `packages/os/schema`. `TASK_VOCABULARY` likewise rejects an extra script but never checks the seven are present.                                            | No — the design conforms regardless                 | The member conforms and proves it with `test-placement.test.ts` and `member-conformance.test.ts`. The check that should exist: add `packages/os/schema` to `STRUCT_SCOPE` in the same change that adds the member.     | `architecture-guardian` + `release-operations` |
| 3   | Criterion 4.1 says every Violation records "the Constraint Kind that produced it", but 3.3, 3.5, 3.6, 5.3, 6.7, 10.3 and 10.5 each require a Violation no Constraint produced. Is the Published Constraint Kind Set meant to include the structural kinds, or is `kind` meant to range wider?                                     | No                                                  | `Violation.kind` is a **Violation Kind** = Published Constraint Kind ∪ Structural Kind. The Published Constraint Kind Set stays author-declarable only, so criterion 8.4's rejection means what it says.               | the author of `requirements.md`                |
| 4   | Criteria 6.4/6.5/6.6 need the base's Fields at declaration time; 6.1 forbids recording them; 6.7 makes the base resolvable only at validation time. This design takes the base **by value** and memoises Effective Field Sets in a module-private `WeakMap`. Is module-level memo state acceptable in a Definition-family member? | No                                                  | The Extension Memo, as described — derived, never serialized, never read by `validate`. The alternative is a `resolve` option on `defineSchema`, which moves the same information into the call site.                  | `architecture-guardian`                        |
| 5   | Criterion 9.4 requires "a runtime-neutral core together with ecosystem entry points", but a schema member has no second ecosystem — nothing here is runtime-specific. Are three role-split, isomorphic subpaths a conformant reading, or should the member be flat with one `"."`?                                                | No — criterion 8.7 is satisfied either way          | Three subpaths — `.`, `./validation`, `./serialization` — split by reader so a build-time consumer never loads the validator. A single `"."` would satisfy 8.7's literal wording too.                                  | `package-steward`                              |
| 6   | Property-based testing needs a generator library. `fast-check` is in no catalog and no member depends on it — the same question spec 002's design raises as its Open Question 4, and it should be answered once for both.                                                                                                         | **Yes — for the property-based level**              | `fast-check` added to the `quality` catalog, referenced as `catalog:quality`. Without it the 36 properties degrade to table-driven cases over a fixed domain.                                                          | `dependency-steward`                           |
| 7   | The Published Field Type Set has four members and no date, time, decimal or binary type. Is that sufficient for spec 012's Encore target, or does the first emitted artefact need a temporal type this member cannot express?                                                                                                     | No — for this spec; it may block 012                | Four types. A fifth is a change to this member, to the validator and to 012's emitter, released together — which is the property Requirement 8 exists to keep, not a cost to avoid.                                    | spec 012's author + `architecture-guardian`    |
| 8   | A `pattern` Constraint Kind is deliberately absent, because a regular expression's cost is unbounded by anything in the Schema Definition and Requirement 10 claims bounded work. The first shape needing one revives the decision.                                                                                               | No                                                  | Absent from the Wave 1 set. Revival trigger: a Wave 2 member states a shape that `oneOf` plus length bounds cannot express, at which point the bound-work claim is restated or the kind is added with a stated budget. | `architecture-guardian`                        |
| 9   | Two Fields with the same name are not addressed by any criterion. This design rejects the declaration, because criterion 4.2's "one Violation for each such Field" has no meaning when two Fields share a Field Path.                                                                                                             | No                                                  | Rejected with `DuplicateFieldNameError`. The derivation is from 4.2 rather than an invented restriction, and it is named here so a reviewer can disagree with it deliberately.                                         | `architecture-guardian`                        |
| 10  | Should the Serializable Representation carry a version field, or does spec 011's IR Version cover shape change for the whole chain?                                                                                                                                                                                               | No                                                  | No version field here. Criterion 8.5 enumerates what must be present and a version is not among them; a second version number beside 011's is two places to disagree.                                                  | spec 011's implementer                         |
| 11  | `tools/scaffold/templates/packages/ts-platform/src/core/create-registry.test.ts` is co-located, which ADR-0034 replaced. Every member scaffolded from that template starts non-conformant, and nothing in `tools/` greps for `__tests__`.                                                                                         | No — this member moves the file as its first step   | The member moves it. The check that should exist: a `TEST_PLACEMENT` diagnostic in `validate-repository.mjs` walking every member's `src/`, plus a fix to the template.                                                | `release-operations`                           |
| 12  | Criterion 7.4's gate holds only because this member depends on the Contracts Package, which makes any reverse edge a cycle `turbo run build` refuses. A reverse edge with no forward edge would pass every check in the repository.                                                                                               | No — the forward edge exists and is required by 7.3 | The cycle detection. The check that should exist: a foundation-closure direction check naming the permitted edges between `packages/os/*` members, beside the existing tier check.                                     | `architecture-guardian`                        |

## Self-check

- [x] `requirements.md` read in full; all 10 requirements accounted for
- [x] every criterion appears exactly once in the coverage table — 67 rows, 67 criteria
- [x] every UNIVERSAL criterion is bound to a Property; every EXAMPLE to a named test case
- [x] every Property is universally quantified over a named concrete domain and is falsifiable
- [x] every Property carries a `**Validates: Requirements …**` line with numeric references only
- [x] Property numbering is contiguous from 1 to 36
- [x] no Glossary term is used before it is defined; no term contradicts `requirements.md`, and
      spec 002's `Serializable Representation`, `Provider Definition`, `Token` and `Token Identity`
      are used with 002's meanings unchanged
- [x] every diagram is Mermaid — one `graph TD` for the architecture, two `sequenceDiagram`, one
      `erDiagram`, one `graph TD` for the error hierarchy
- [x] interfaces are TypeScript, the language the workspace fixes; pseudocode is reserved for the
      three algorithm bodies where the ordering matters and the syntax does not
- [x] every module this design creates carries a complete folder structure, and every filename in
      it was checked against `acceptedFilenamesFor` in `validate-repository.mjs`
- [x] research findings are inline in Overview and Components; no separate research file created
- [x] `requirements.md` was not modified
