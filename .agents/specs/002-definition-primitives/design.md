# Design Document

## Amendment — 2026-09-24: the Injection List entry shape

**What changed.** `DefinitionStructure.inject` was `readonly string[]` — one bare Token
Identity string per position. It is now `readonly InjectionEntry[]` — one entry per position,
each `{ token: string | null; optional: boolean }`, where a `null` token marks a position whose
identity is unknowable at definition time.

**On whose authority.** ADR-0009 Decision 4 was corrected and amended on 2026-09-24 and now
fixes the Structural Half exactly:

> The structural half is exactly: `token`, `kind`, `inject`, `scope`, `durable`, `aliasOf`.
> `inject` holds one entry per dependency, `{ token: string | null; optional: boolean }`, where
> a `null` token is a deferred reference whose identity is unknowable at definition time. …
> **Adding to this set is a spec-level change; this clause is amended in the same edit.**

**Why the entry form beat the positional form.** The rejected alternative is exactly what spec
003's Open Question 1 had proposed and what this document's own Open Question 6 had deferred to
it: keep `inject` positional as `readonly (string | null)[]` and add a _seventh_ structural
field, `optional: readonly number[]`, holding the indices declared optional. The ADR rejects it
on two grounds. Two arrays that must stay in sync are an invariant nothing structural enforces —
an `optional` array holding an index `inject` does not have is a representable state with no
meaning, and neither the type system nor `assertSerializable` can see it. And a bare sentinel
inside `inject` ages badly the first time a position has a second reason to carry no identity,
because a second sentinel has nowhere to live. The entry form puts the flag beside the thing it
qualifies, so there is no cross-field invariant to break and a future qualifier is a field of an
entry rather than a field of the structure.

**What did not change.** The Structural Half is still **exactly six fields**. `optional` is a
field of an entry, not a seventh structural field, and this design introduces none. Token
identity derivation, Scope, `durable`, `aliasOf`, the creation-time freeze, the serialization
round trip and the Defect Catalogue are all untouched.

**What this member writes into an entry.** Nothing in this spec's published surface sets
`optional: true` or `token: null`. Criterion 3.6 still rejects an Injection List entry that is
neither a Token nor a class reference, so every entry this member produces is
`{ token: <identity>, optional: false }`. The two writers arrive in spec 003, which publishes
`optional(ref)` and `forwardRef(() => ref)` — and they arrive **additively**, changing no
serialized shape and no property below. That is the whole benefit of fixing the entry shape
here rather than widening `inject` when the first marker needs it.

**What this does not unblock.** Spec 005's Open Question 1 — field injection, where a property
name is not a position — is untouched by this amendment. An entry carries an optional flag, not
a property name, so a field Injection Site still has no channel in the Structural Half and still
needs its own decision.

**Property numbering is preserved.** Properties 4, 5, 8, 9 and 12 carry restated bodies under
their original numbers, because `tasks.md` and the designs of specs 003, 004, 005, 006 and 010
cite those numbers. No property was added, removed or renumbered.

**Sections revised by this amendment:** Overview; Applicable Standards (the ADR-0009 row);
Glossary (Injection Entry); the Definition Package's folder structure, `DefinitionStructure`,
`ProviderDefinition` invariant, `resolveInjectionList` signature, behaviour pseudocode and
usage example; `assertSerializable`'s walk; the Structure Serializer's `SerializableStructure`;
the Data Model diagram and field table; Properties 4, 5, 8, 9 and 12 and their Testing Strategy
rows; Open Questions 6 and 11.

## Overview

This spec creates one workspace member, `@stackra/container` at `packages/os/container`, and
fills it with description and nothing else. Five functions — `defineToken`, `defineValue`,
`defineClass`, `defineFactory`, `defineProvider` — each return a **Provider Definition**: a
frozen value with two fields, `structure` and `implementation`. `structure` holds exactly six
fields (`token`, `kind`, `inject`, `scope`, `durable`, `aliasOf`) — strings, a number, a
boolean, `null`, and one array of two-field plain objects — and is already
a Serializable Representation the moment it is built; `implementation` holds the factory, the
disposer and the class reference and is never serialized. Nothing resolves, nothing registers,
nothing is called.

The one structural decision that makes this worth a spec is that the Structural Half is not
_convertible to_ a serializable form — it **is** one, validated at creation. A design where
`toSerializable()` strips the unserializable parts out would satisfy criterion 2.3 and quietly
lose criterion 2.5: a field holding a function would be dropped at read time rather than
rejected at write time, and the Definition Reader would see a structure that no definition
ever had. So the serializable check runs inside the definition call, against the assembled
structure, before the value is frozen and returned. `toSerializable` and `fromSerializable`
then become a narrow, near-identity pair whose job is to prove the claim rather than to
establish it — which is exactly the shape that makes the round-trip property (2.4) cheap to
keep true and loud when broken.

The second decision is that this member narrows the Contracts Package's `InjectionToken<T>`.
Contracts admits `string | symbol | Type<T> | Abstract<T> | Token<T>` because that union
describes what a NestJS-shaped container historically accepted. A `symbol` has no stable
serializable identity, and criterion 3.6 rejects an Injection List entry that is "neither a
Token nor a class reference". This design therefore publishes `InjectionRef<T> =
Token<T> | Type<T> | Abstract<T>` and uses it everywhere an author writes a dependency. The
narrowing is a deliberate, named divergence from a symbol already shipped, not an oversight.

Placement follows ADR-0007 without reinterpretation: `container` is the member that owns
`defineProvider`, and spec 003 adds the resolver to the same member rather than a new one.
Requirements Assumption 3 asked the design to confirm this; it is confirmed, and the reason it
is not a new `definitions` member is that a definition and the resolver that reads it share
one vocabulary and one release cadence, and splitting them at Rung 0 would put a package
boundary exactly where the plan's Rung 3 says the seam will actually appear — between two
_readers_, not between the writing and the first reading.

**Approach:** one new `tier:lib` platform member, `@stackra/container`, publishing five
definition functions whose returned value is a frozen pair of a validated-serializable
Structural Half and a runtime-only Implementation Half.

**Key trade-off:** validating serializability at creation makes every definition call do work
proportional to its Injection List and makes a malformed definition fail at module load —
loudly, at import time, possibly in production — rather than at the first read. What is bought
is that a Provider Definition that exists is a Provider Definition a Definition Reader can
read, with no second class of "definitions that happen not to serialize". The alternative —
lazy validation on first read — was rejected because it makes criterion 2.5's "reject at
creation" unsatisfiable and moves the error to a stack frame that does not contain the mistake.

**Research summary:**

- **Discovery is correct on the material facts, verified file by file.** `packages/os/`
  holds `contracts`, `metadata`, `testing` and nothing else; `packages/os/container` does not
  exist; `defineToken` and `Token` are implemented at
  `packages/os/contracts/src/token/{define-token.ts,token.class.ts}` with
  `EmptyTokenDescriptionError` at `packages/os/contracts/src/errors/`. Three things Discovery
  did not reach are recorded below because the design depends on them.
- **`Token` is a class, not the object literal the plan sketched.**
  `apps/academorix/docs/src/plans/container-architecture-consolidation.mdx` Part 6 shows
  `defineToken` returning `{ id: description, description }`. The shipped implementation
  returns `new Token<T>(description)`, whose identity is recoverable only through
  `toString()`; there is no `id` field and no `description` field on the instance (it is a
  `private readonly` constructor parameter property). Every identity read in this design is
  therefore `String(token)`, and any design text assuming `token.id` would not compile. The
  shipped code wins; the plan's sketch is stale.
- **`Scope` is a numeric TypeScript enum** — `DEFAULT = 0`, `TRANSIENT = 1`, `REQUEST = 2`
  (`packages/os/contracts/src/di/scope.enum.ts`, whose own remark calls the numbers
  load-bearing, pinned by `scope.test.ts`). A `Scope`-typed field is already a `number` at
  runtime, so criterion 4.3 costs nothing to satisfy and 2.3's closure is not threatened by it.
- **Criterion 2.3 anticipates a boolean.** It lists "strings, numbers, booleans, null, arrays
  and plain objects" while Requirement 2.1 names only four structural fields, none of them
  boolean. Contracts' `ScopeOptions` declares `durable?: boolean` beside `scope?: Scope`. This
  design carries `durable` in the Structural Half, defaulting to `false` — dropping an
  author's `durable: true` silently is data loss, and rejecting it would invent a rejection
  criterion the requirements do not have.
- **The documentation gate already covers this member.**
  `tools/scripts/doc-standard.mjs` has `ENFORCED_SCOPES = ["packages/os"]`, so
  `DOC_CONTRACT_MISSING_FIELD` (criterion 9.7) and `DOC_EXPORT_UNDOCUMENTED` (criterion 8.4)
  apply to `packages/os/container` the day it exists, with no tooling change. Its scanner is
  textual and only sees column-0 declarations, which is sufficient here because ADR-0010
  forbids namespaces.
- **Three gate behaviours the requirements name do not exist yet.** `validate-repository.mjs`
  emits exactly four diagnostic codes today — `CATALOG_ENTRY_MISSING`, `CATALOG_NOT_FOUND`,
  `LITERAL_VERSION`, `WORKSPACE_PACKAGE_MISSING` — plus the required-file and turbo-tag checks
  and the imported doc-standard codes. There is no `STRUCT_*` code: the Structure Linter that
  spec 001's design specifies (`STRUCT_BARREL_DECLARATION`, `STRUCT_WILDCARD_REEXPORT`) has
  not landed, so criterion 8.5 depends on a spec-001 deliverable. `TASK_VOCABULARY` rejects a
  script name outside the vocabulary but never checks that all seven are _present_, so
  criterion 9.1 is only half-enforced. Nothing anywhere greps for `__tests__` (criterion 9.5).
  All three are in Open Questions with the check that should exist.
- **The root contracts barrel violates ADR-0010 today.**
  `packages/os/contracts/src/index.ts` is five `export * from "./…"` lines, and `errors/` is
  not re-exported from it at all — so `EmptyTokenDescriptionError` is unreachable from
  `@stackra/contracts`'s public entry point even though `token/index.ts` re-exports it. Spec
  001 is mid-implementation and its own design forbids both. This design imports the `Token`
  class and the `Scope` enum from the package root and expects 001 to close the barrel; if it
  does not, the import specifiers here change, not the shape.
- **Type-level testing has a runner already.** `packages/tooling/typescript/src/library.json`
  sets `types: ["node", "vitest/globals"]`, and the `ts-lib` template's tsconfig includes all
  of `src`, so a `.test-d.ts` file under `src/` is checked by the member's own `typecheck`
  task: a `// @ts-expect-error` whose error fails to occur is itself a `tsc` error. Vitest's
  `typecheck` mode is enabled additionally so `pnpm test` reports the same assertions per
  case rather than as one compile failure.
- **Catalog state.** `pnpm-workspace.yaml` pins `typescript: ^7.0.2` in both the default and
  `build` catalogs, `oxlint`/`oxfmt`/`vitest` in `quality`. `NoInfer<T>` (TypeScript ≥ 5.4) is
  therefore available and is used to stop a token's type parameter widening at a second
  inference site. No new catalog entry is needed; `awilix` is still absent and stays absent
  until spec 003.
- **Prior art considered.** InversifyJS and tsyringe both keep bindings in a mutable container
  registry, so a definition has no independent existence and cannot be read without the
  container — the exact fusion ADR-0009 rejects. Awilix's `asValue`/`asClass`/`asFunction`
  return resolver objects whose dependencies are discovered from a proxy cradle or from
  `Function.prototype.toString` parsing, neither of which survives minification or Hermes.
  Effect's `Layer` and Angular's `StaticProvider` are the closest fits: both are inert
  descriptions with an explicit `deps`/`inject` array. `StaticProvider` is the direct
  ancestor of the shape here, minus the `multi` flag, which Rung 0 does not need.

## Applicable Standards

Referenced, not restated. Each row names what the standard governs _here_ and what fails when
it is broken.

| Standard                                                              | Governs here                                                                                                                                                                       | Enforced by                                                             |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`                  | the five `define*` names, the structure/implementation split, string token identity, decorator-free core, and Decision 4's exact six structural fields with `inject`'s entry shape | Properties 1, 3, 4, 7, 9 · the `decorator-free-toolchain` case          |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                         | that `container` is the member owning `defineProvider`, and `application` is not it                                                                                                | review                                                                  |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`           | platform archetype: subject folders under `src/`, never the four layers, no `presentation/`                                                                                        | `validate-repository.mjs` `checkSourceLayout` · review                  |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`         | kebab-case, one export per file, Kind Suffix, explicit barrels                                                                                                                     | Structure Linter (spec 001, **not yet landed**) · Property 16           |
| `apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md` | the five-field file contract block; TSDoc on every top-level export                                                                                                                | `pnpm validate` → `doc-standard.mjs` · Property 17                      |
| `apps/academorix/docs/src/adr/0032-import-specifier-style.md`                    | relative specifiers carry no extension and no trailing `/index`                                                                                                                    | `pnpm imports:check`                                                    |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                       | every test in `__tests__/` inside the folder it tests                                                                                                                              | no repository check exists — Property 19's in-member test               |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                    | one root entry point; a curated barrel, never a blanket re-export                                                                                                                  | review · Property 16                                                    |
| `apps/academorix/docs/src/adr/0021-tier-dependency-direction.md`                 | `tier:lib` may depend on `tier:lib` and `tier:config`, never on `tier:service`                                                                                                     | `turbo.jsonc` `boundaries`                                              |
| `apps/academorix/docs/src/adr/0008-per-member-changelog-and-licence.md`          | the member carries its own `CHANGELOG.md` and `LICENSE`                                                                                                                            | `pnpm validate` `MISSING_CHANGELOG` / `MISSING_LICENSE`                 |
| `.agents/rules/versions.md`                                           | catalog references, never a literal range                                                                                                                                          | `pnpm validate` `LITERAL_VERSION` / `CATALOG_*` · Property 18           |
| `.agents/rules/task-vocabulary.md`                                    | the seven script names                                                                                                                                                             | `pnpm validate` `TASK_VOCABULARY` — **extras only, absences unchecked** |
| `.agents/rules/workspace-layout.md`                                   | `packages/os/<name>` ⇒ `@stackra/*`, `tier:lib`                                                                                                                                    | `pnpm validate` tier-tag check · `pnpm scaffold`                        |

**Unenforced standards are a finding, not a footnote.** Three rows above name a gap rather
than a check: ADR-0034's placement rule has no enforcement anywhere in `tools/`; the task
vocabulary check is one-sided; ADR-0010's barrel rule waits on spec 001's Structure Linter.
Open Questions 1, 2 and 3 name the check each needs.

## Glossary

Inherits every term from `requirements.md` and contradicts none. The Definition Package named
there is, in this document, `@stackra/container`. Terms this design adds:

| Term                   | Definition                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Injection Ref          | The narrowed union this member accepts wherever a dependency is identified: `Token<T> \| Type<T> \| Abstract<T>`. A `string` or `symbol` — both admitted by Contracts' `InjectionToken<T>` — is not an Injection Ref.                                                                                                                                                                           |
| Injection Entry        | One element of the Structural Half's `inject` array: `{ token: string \| null; optional: boolean }`, fixed by ADR-0009 Decision 4. `token` holds the dependency's Token Identity, or `null` when the position's identity is unknowable at definition time. `optional` records whether resolution may satisfy the position by absence. One entry per Injection List position, in authored order. |
| Definable Provider Set | The provider descriptions `defineProvider` accepts: a bare class, and the `useClass`, `useValue`, `useFactory` and `useExisting` descriptor forms Contracts declares, each with any `inject` list composed only of Injection Refs.                                                                                                                                                              |
| Defect Catalogue       | The closed, named list of single defects a malformed definition call can carry, one per rejection criterion, each mapped to one error class and one stable `code`. Given in Error Handling.                                                                                                                                                                                                     |
| Identity Resolver      | The internal function mapping one Injection Ref to its Token Identity string, and the only place that mapping is written.                                                                                                                                                                                                                                                                       |
| Structure Serializer   | The `toSerializable` / `fromSerializable` pair, and the `assertSerializable` guard the definition functions run before freezing.                                                                                                                                                                                                                                                                |
| Alias Binding          | A Binding Kind recorded for a `useExisting` description: the definition names a second Token Identity it forwards to, and carries no implementation.                                                                                                                                                                                                                                            |
| Public Entry Point     | `@stackra/container`'s `"."` export, mapping to `src/index.ts`. The member publishes no subpath at Rung 0.                                                                                                                                                                                                                                                                                      |

## Architecture

One new member, one dependency edge. `@stackra/container` depends on `@stackra/contracts` at
runtime — `Token` and `Scope` are values, not types, so the edge is a real `dependencies`
entry rather than a type-only one. Nothing depends on the container yet; specs 003 through 006
add those edges. The member is `tier:lib`, so Turborepo's `boundaries` permit the edge to
`contracts` (also `tier:lib`) and forbid any edge to a service.

Inside the member, three subjects sit under `src/`, in the platform archetype's shape
(ADR-0036: subject folders, not the four layers). `definition/` holds the five functions and
the types they return. `structure/` holds the Structure Serializer. `errors/` is a flat
collection, one error class per file. `identity/` holds the Identity Resolver, which both
`definition/` and, later, spec 003's resolver read.

```mermaid
graph TD
    subgraph tierlib["packages/os — tier:lib"]
        CT["@stackra/contracts<br/>Token · Scope · Provider · Type · Abstract"]
        CN["@stackra/container<br/>defineValue · defineClass · defineFactory · defineProvider<br/>re-exports defineToken"]
    end
    subgraph future["later specs — no code here"]
        S3["spec 003 · resolver + Awilix adapter"]
        S4["spec 004 · @stackra/application"]
        S5["spec 005 · decorators subpath"]
        S6["spec 006 · defineInterceptor"]
    end
    READER["Definition Reader<br/>graph · docs · CLI"]
    CN -->|"runtime dependency"| CT
    S3 -.->|"reads Provider Definitions"| CN
    S4 -.-> S3
    S5 -.->|"produces the same definitions"| CN
    S6 -.-> S3
    READER -.->|"reads the Structural Half only"| CN
```

Inside one definition call, the ordering of validation is the whole of the runtime behaviour.
It matters because two defects can coexist in one call and exactly one error must be raised —
the error naming the defect a reader would fix first.

```mermaid
sequenceDiagram
    participant A as Definition Author
    participant D as defineFactory
    participant I as Identity Resolver
    participant S as Structure Serializer
    A->>D: defineFactory(DB, { inject, scope, useFactory, dispose })
    D->>I: resolve the binding's Token Identity
    I-->>D: "Database"
    D->>D: assert the Binding Kind is published, and its implementation present
    loop each Injection List position, ascending
        D->>I: resolve entry i
        I-->>D: identity string, or throw naming position i
    end
    D->>D: assert the Scope is a declared value; default it when omitted
    D->>S: assertSerializable(assembled structure)
    S-->>D: ok, or throw naming the field
    D->>D: freeze each Injection Entry, the inject array, structure, implementation, definition
    D-->>A: ProviderDefinition&lt;Database&gt; — nothing called, nothing registered
```

### Dependency direction

- `@stackra/container` → `@stackra/contracts`, one way. Contracts never imports the container;
  nothing in contracts changes for this spec. Enforced by `turbo.jsonc` `boundaries` for the
  tier rule, and by there being no reverse import to write.
- Within the member: `definition/` imports `identity/`, `structure/` and `errors/`;
  `structure/` imports `errors/`; `identity/` imports `errors/`; `errors/` imports nothing
  local. No cycle, and the direction is checkable by reading four barrels.
- The Public Entry Point is the only import path. No subpath export exists at Rung 0; spec 005
  adds `./decorators`, and adding it then is an `exports` map edit, not a restructure.
- Nothing in this member imports a product package, an app, or a service. `packages/os/*` is
  `@stackra/*` and product-neutral by `.agents/rules/workspace-layout.md`.

## Components

### Definition Package

**Responsibility:** publish the five definition functions and the Provider Definition type,
and own nothing that resolves.

**Location:** `packages/os/container`, created with
`pnpm scaffold packages/ts-lib container --root=packages/os`, which yields `@stackra/container`
tagged `tier:lib` with the seven task scripts, the four required files and a `turbo.jsonc`
already carrying the tag.

**Folder structure:**

```
packages/os/container/
├── src/
│   ├── definition/
│   │   ├── binding-kind.type.ts                     BindingKind
│   │   ├── definition-structure.interface.ts        DefinitionStructure
│   │   ├── definition-implementation.interface.ts   DefinitionImplementation<T>
│   │   ├── provider-definition.interface.ts         ProviderDefinition<T>
│   │   ├── injection-ref.type.ts                    InjectionRef<T>
│   │   ├── injection-entry.interface.ts             InjectionEntry — ADR-0009 D4's element shape
│   │   ├── resolved.type.ts                         Resolved<TInject>  — positional param types
│   │   ├── arity-checked.type.ts                    ArityChecked<TInject, TFactory>
│   │   ├── class-options.interface.ts               ClassOptions<T, TInject>
│   │   ├── factory-options.interface.ts             FactoryOptions<T, TInject>
│   │   ├── definable-provider.type.ts               DefinableProvider<T>
│   │   ├── define-value.ts                          defineValue
│   │   ├── define-class.ts                          defineClass
│   │   ├── define-factory.ts                        defineFactory
│   │   ├── define-provider.ts                       defineProvider
│   │   ├── freeze-definition.ts                     internal: deep-freeze of the returned value
│   │   ├── __tests__/
│   │   │   ├── define-value.test.ts
│   │   │   ├── define-class.test.ts
│   │   │   ├── define-factory.test.ts
│   │   │   ├── define-provider.test.ts
│   │   │   ├── definition-purity.test.ts            Properties 10, 11, 12
│   │   │   └── definition.test-d.ts                 ← type-level; tsc + vitest typecheck mode
│   │   └── index.ts
│   ├── identity/
│   │   ├── resolve-token-identity.ts                Injection Ref → Token Identity
│   │   ├── resolve-injection-list.ts                ordered list → readonly InjectionEntry[]
│   │   ├── __tests__/
│   │   │   ├── resolve-token-identity.test.ts
│   │   │   └── resolve-injection-list.test.ts
│   │   └── index.ts
│   ├── structure/
│   │   ├── serializable-structure.interface.ts      SerializableStructure
│   │   ├── assert-serializable.ts                   creation-time guard (criterion 2.5)
│   │   ├── to-serializable.ts                       toSerializable
│   │   ├── from-serializable.ts                     fromSerializable
│   │   ├── __tests__/
│   │   │   ├── to-serializable.test.ts
│   │   │   ├── from-serializable.test.ts
│   │   │   └── round-trip.test.ts                   Properties 7, 8
│   │   └── index.ts
│   ├── errors/
│   │   ├── definition.error.ts                      abstract DefinitionError
│   │   ├── unknown-binding-kind.error.ts
│   │   ├── missing-factory.error.ts
│   │   ├── unnamed-class-token.error.ts
│   │   ├── invalid-injection-entry.error.ts
│   │   ├── undefined-injection-entry.error.ts
│   │   ├── invalid-scope.error.ts
│   │   ├── unserializable-structure-field.error.ts
│   │   ├── __tests__/
│   │   │   └── definition.error.test.ts             code uniqueness and prefix
│   │   └── index.ts
│   ├── __tests__/
│   │   ├── entry-point.test.ts                      criteria 8.1, 8.2
│   │   ├── member-conformance.test.ts               criteria 9.1, 9.3, 9.4, 6.3
│   │   └── test-placement.test.ts                   Property 19 — walks src/
│   └── index.ts                                     ← the Public Entry Point
├── package.json                                     "." → ./src/index.ts, ESM only
├── tsconfig.json                                    extends @stackra/typescript-config/library
├── turbo.jsonc                                      { "tags": ["tier:lib"] }
├── vitest.config.ts                                 include src/**/*.test.ts + typecheck on *.test-d.ts
├── manifest.json
└── AGENTS.md · README.md · CHANGELOG.md · LICENSE
```

**Interface:**

```typescript
/** Which of the published kinds a Provider Definition is. Serializable by construction. */
export type BindingKind = "value" | "class" | "factory" | "alias";

/**
 * Anything this member accepts as a dependency identifier.
 *
 * Narrower than Contracts' `InjectionToken<T>`, deliberately: a `symbol` has no stable
 * Serializable Representation, and a bare `string` is indistinguishable from an already
 * resolved identity, so neither can appear in an Injection List a Definition Reader trusts.
 */
export type InjectionRef<T = unknown> = Token<T> | Type<T> | Abstract<T>;

/**
 * One dependency of a binding, as the Structural Half records it.
 *
 * The element shape is fixed by ADR-0009 Decision 4 and is not this design's to widen: a
 * positional `string[]` paired with a separate `optional: number[]` was considered and
 * rejected there, because two arrays that must stay in sync are an invariant nothing
 * structural enforces. Both fields are always present; neither is optional.
 */
export interface InjectionEntry {
  /**
   * The dependency's Token Identity, or `null` when the position's identity is unknowable at
   * definition time. Every entry this member produces holds a string — `null` is written only
   * by the deferred-reference marker spec 003 adds.
   */
  readonly token: string | null;
  /**
   * Whether resolution may satisfy this position by absence. Every entry this member produces
   * holds `false` — `true` is written only by the optional marker spec 003 adds.
   */
  readonly optional: boolean;
}

/**
 * The describing half of a Provider Definition. Every field is a string, a number, a
 * boolean, `null`, or an array of plain objects of those.
 *
 * **Invariant:** this object is already a Serializable Representation when it is built.
 * `assertSerializable` runs against it at creation, so a `DefinitionStructure` that exists
 * is one a Definition Reader can write out and read back unchanged.
 */
export interface DefinitionStructure {
  /** The Token Identity the binding is registered under. */
  readonly token: string;
  /** Which kind of binding this is. */
  readonly kind: BindingKind;
  /** One Injection Entry per dependency, in the order the author wrote them. */
  readonly inject: readonly InjectionEntry[];
  /** The lifetime, as the Contracts Package's numeric enum value. */
  readonly scope: Scope;
  /** Contracts' `ScopeOptions.durable`, materialised. `false` unless the author set it. */
  readonly durable: boolean;
  /** For an Alias Binding, the Token Identity forwarded to. `null` for every other kind. */
  readonly aliasOf: string | null;
}

/**
 * The building half. Held in memory, never serialized, never called by this member.
 *
 * Exactly one of `useValue`, `useClass`, `useFactory` is present, matching `structure.kind`;
 * an Alias Binding has none of the three. `dispose` accompanies a factory binding only.
 */
export interface DefinitionImplementation<T = unknown> {
  readonly useValue?: T;
  readonly useClass?: Type<T>;
  readonly useFactory?: (...args: never[]) => T | Promise<T>;
  readonly dispose?: (instance: T) => void | Promise<void>;
}

/**
 * One binding, described. The entire result of a definition call and the sole record of it.
 *
 * **Invariant:** frozen on return — the object, `structure`, `structure.inject`, every
 * Injection Entry in it, and `implementation`. Assigning to any of them, or to either field of
 * an entry, leaves the recorded value in place.
 *
 * @typeParam T - the type the binding resolves to, taken from the Token or, for a class
 * bound under its own name, from the class's instance type.
 */
export interface ProviderDefinition<T = unknown> {
  readonly structure: DefinitionStructure;
  readonly implementation: DefinitionImplementation<T>;
}

/**
 * Describe a binding to a value already in hand.
 *
 * @param token - the Token the value is registered under; its identity becomes `structure.token`
 * @param value - the value, typed by the Token so a mismatch is a compile error
 * @returns a Provider Definition with `kind: "value"`, an empty Injection List and `Scope.DEFAULT`
 * @throws {UnserializableStructureFieldError} When the token's identity is not a string.
 */
export function defineValue<T>(token: Token<T>, value: NoInfer<T>): ProviderDefinition<T>;

/**
 * Describe a binding constructed from a class.
 *
 * With no `token`, the class is its own identity and `structure.token` is `target.name`
 * — which is why an anonymous class is rejected rather than given a generated name.
 *
 * @param target - the class reference; never constructed here
 * @param options - Injection List, Scope, and an optional Token to bind under
 * @returns a Provider Definition with `kind: "class"`, typed as producing `InstanceType<typeof target>`
 * @throws {UnnamedClassTokenError} When no Token is supplied and `target.name` is empty.
 * @throws {InvalidInjectionEntryError} When an Injection List entry is not an Injection Ref.
 * @throws {UndefinedInjectionEntryError} When an Injection List entry is `undefined`.
 * @throws {InvalidScopeError} When `options.scope` is outside the declared Scope set.
 */
export function defineClass<T, const TInject extends readonly InjectionRef[] = readonly []>(
  target: Type<T>,
  options?: ClassOptions<T, TInject>,
): ProviderDefinition<T>;

/**
 * Describe a binding produced by calling a factory.
 *
 * The factory is **not called** here. Its parameters are typed positionally from `inject`,
 * so a factory reading the wrong dependency at a position is a compile error rather than a
 * resolution-time surprise.
 *
 * @param token - the Token the produced value is registered under
 * @param options - the factory, its Injection List, its Scope and its disposer
 * @returns a Provider Definition with `kind: "factory"`
 * @throws {MissingFactoryError} When `useFactory` is absent at runtime.
 * @throws {InvalidInjectionEntryError} When an Injection List entry is not an Injection Ref.
 * @throws {UndefinedInjectionEntryError} When an Injection List entry is `undefined`.
 * @throws {InvalidScopeError} When `options.scope` is outside the declared Scope set.
 */
export function defineFactory<T, const TInject extends readonly InjectionRef[] = readonly []>(
  token: Token<T>,
  options: FactoryOptions<T, TInject>,
): ProviderDefinition<T>;

/**
 * Describe a binding from a provider description that states its own kind.
 *
 * Accepts the Definable Provider Set: a bare class, or a `useClass` / `useValue` /
 * `useFactory` / `useExisting` descriptor. Normalises to the same Provider Definition shape
 * the named functions return — `defineProvider({ provide: T, useValue: v })` and
 * `defineValue(T, v)` produce deep-equal Structural Halves.
 *
 * @param description - the self-describing provider description
 * @returns a Provider Definition carrying the kind the description states
 * @throws {UnknownBindingKindError} When the description states a kind outside the published set.
 * @throws {MissingFactoryError} When the description declares factory intent with no `useFactory`.
 */
export function defineProvider<T>(description: DefinableProvider<T>): ProviderDefinition<T>;

/** Re-exported from `@stackra/contracts`, one implementation, named explicitly. */
export { defineToken, Token, Scope } from "@stackra/contracts";
```

The option shapes, and the two type-level devices Requirement 7 needs:

```typescript
/** Maps an Injection List to the tuple of types its entries resolve to, position for position. */
export type Resolved<TInject extends readonly InjectionRef[]> = {
  -readonly [K in keyof TInject]: TInject[K] extends Token<infer U>
    ? U
    : TInject[K] extends Abstract<infer U>
      ? U
      : TInject[K] extends Type<infer U>
        ? U
        : never;
};

/**
 * Yields the factory type unchanged when its declared parameter count matches the Injection
 * List, and a message type otherwise — so the compiler's diagnostic states the mismatch
 * rather than reporting an opaque assignability failure.
 */
export type ArityChecked<
  TInject extends readonly InjectionRef[],
  TFactory extends (...args: never[]) => unknown,
> = Parameters<TFactory>["length"] extends TInject["length"]
  ? TFactory
  : `inject supplies ${TInject["length"] & number} dependencies; useFactory declares ${Parameters<TFactory>["length"] & number} parameters`;

export interface ClassOptions<T, TInject extends readonly InjectionRef[]> {
  /** Bind under this Token instead of the class's own name. */
  readonly token?: Token<NoInfer<T>>;
  /** Constructor dependencies, in constructor-parameter order. */
  readonly inject?: TInject;
  /** Defaults to `Scope.DEFAULT`. */
  readonly scope?: Scope;
  /** Defaults to `false`. Meaningful only with `Scope.REQUEST`; semantics belong to spec 003. */
  readonly durable?: boolean;
}

export interface FactoryOptions<T, TInject extends readonly InjectionRef[]> {
  readonly inject?: TInject;
  readonly scope?: Scope;
  readonly durable?: boolean;
  /** Called by a resolver, never by this member, with the resolved `inject` list in order. */
  readonly useFactory: (...args: Resolved<TInject>) => NoInfer<T> | Promise<NoInfer<T>>;
  /** Called by a resolver at teardown. Implementation Half; never serialized. */
  readonly dispose?: (instance: NoInfer<T>) => void | Promise<void>;
}

/** The provider descriptions `defineProvider` accepts — Contracts' forms, with `inject` narrowed. */
export type DefinableProvider<T = unknown> =
  | Type<T>
  | (ClassProvider<T> & { readonly inject?: readonly InjectionRef[] })
  | ValueProvider<T>
  | (Omit<FactoryProvider<T>, "inject"> & { readonly inject?: readonly InjectionRef[] })
  | ExistingProvider<T>;
```

**Behaviour:**

Every definition function is the same five steps in the same order, differing only in which
kind they assert and which implementation fields they carry. The order is load-bearing: when a
call carries two defects, the earlier step's error is the one raised, and that ordering is what
makes the rejection tests deterministic.

```
function define(kind, tokenOrClass, options):
    identity   = resolveTokenIdentity(tokenOrClass)        # step 1 — 3.3, 3.5
    assert kind is in the published set                    # step 2 — 1.6
    assert the implementation field for kind is present    # step 2 — 1.7
    inject     = []                                        # step 3 — 3.1, 3.2, 3.6, 6.5
    for i, entry in enumerate(options.inject or []):
        if entry is undefined:
            throw UndefinedInjectionEntryError(position = i)
        if entry is not an Injection Ref:
            throw InvalidInjectionEntryError(position = i)
        inject.append({ token: resolveTokenIdentity(entry), optional: false })
    scope      = options.scope if supplied else Scope.DEFAULT     # step 4 — 4.1
    if scope is not a declared Scope value:
        throw InvalidScopeError(supplied = scope)                 # 4.4
    structure  = { token: identity, kind, inject, scope,
                   durable: options.durable or false, aliasOf }
    assertSerializable(structure)                          # step 5 — 2.3, 2.5
    freeze each entry of structure.inject; freeze structure.inject
    return freeze({ structure: freeze(structure), implementation: freeze(impl) })
```

`resolveTokenIdentity` is the only place identity is derived, which is what makes Property 3
a single-site guarantee:

```
function resolveTokenIdentity(ref):
    if ref is an instance of Token:        return String(ref)
    if ref is a function:
        if ref.name is empty:              throw UnnamedClassTokenError()
        return ref.name
    throw InvalidInjectionEntryError                       # caller supplies the position
```

`assertSerializable` walks the assembled structure **recursively**, not by enumerating the six
field names: each own enumerable property, then each element of an array it holds, then each
own property of a plain object inside that array, to any depth, checking every value it reaches
against the permitted set — string, finite number, boolean, `null`, array of those, plain object
of those. Today that walk reaches nine values: the five scalar fields, the `inject` array, and
each Injection Entry's `token` and `optional`.

Recursion rather than enumeration is load-bearing twice over. The claim in the first version of
this design — "a shallow walk by construction: the structure has no nested object today" — was
made true only by `inject` holding bare strings, and ADR-0009 Decision 4's entry shape falsifies
it: an Injection Entry is a nested plain object, and a walk that stopped at the array would let
an entry whose `token` held a function through the check that exists to stop exactly that. The
second reason is forward-looking and the same one the original prose gave for writing the walk
over the closure rather than the current shape: a field or a nested shape added later is covered
without the check being revisited.

Because the walk is recursive, the field it names is a **path** — `inject[2].token`, not
`inject` — since the author can act on the position and the offending key but not on the array
as a whole. `field: string` in the Defect Catalogue is that path.

`defineProvider` normalises before delegating, which is why Property 2 is an equality rather
than a similarity:

```
function defineProvider(description):
    if description is a function:                 return defineClass(description)
    if "useValue"    in description:              return defineValue(description.provide, description.useValue)
    if "useClass"    in description:              return defineClass(description.useClass, { token: description.provide, ... })
    if "useFactory"  in description:              return defineFactory(description.provide, { ...description })
    if "useExisting" in description:              return an alias definition
    if description declares factory intent        # has inject or dispose, no useFactory
        throw MissingFactoryError(token = description.provide)
    throw UnknownBindingKindError(stated = the offending key, or "(none)")
```

**Failure modes:** the member has no dependency that can be unavailable — no I/O, no network,
no process. The one external thing it relies on is `@stackra/contracts` resolving to a single
copy, because `resolveTokenIdentity` uses `instanceof Token`. Two copies in one
`node_modules` tree would make a token created against one copy unrecognised by the other and
fall through to the class-reference branch, producing the identity `"Token"` for every token —
a silent, total identity collapse. The member is `workspace:*` and private, so pnpm resolves
one copy; `entry-point.test.ts` asserts `defineToken` from the container and from contracts are
the same function reference, which is the cheapest available detector of a second copy.

**Usage:**

```typescript
import { defineToken, defineFactory, defineClass, defineValue, Scope } from "@stackra/container";

const CONFIG = defineToken<PaymentsConfig>("PaymentsConfig");
const DB = defineToken<Database>("Database");

export const dbProvider = defineFactory(DB, {
  // structure — a Definition Reader sees [{ token: "PaymentsConfig", optional: false }]
  inject: [CONFIG],
  scope: Scope.DEFAULT,
  useFactory: (config) => connect(config.url), // implementation — config is PaymentsConfig, positionally
  dispose: (db) => db.end(), // implementation — never serialized
});

export const repoProvider = defineClass(UserRepo, { inject: [DB] });
export const clockProvider = defineValue(CLOCK, systemClock);

// A Definition Reader, with the program it describes never executed:
JSON.stringify(toSerializable(dbProvider.structure));
// {"token":"Database","kind":"factory","inject":[{"token":"PaymentsConfig","optional":false}],
//  "scope":0,"durable":false,"aliasOf":null}
```

Binding an implementation under a supertype's Token is the one case where `defineClass`'s
inference is not enough — `Token<Repo>` is not assignable to `Token<PostgresRepo>` — and the
generic entry point expresses it without a type argument, because `ClassProvider<T>` infers `T`
from `provide` and accepts `Type<PostgresRepo>` for `useClass` by return-type covariance:

```typescript
export const repo = defineProvider({ provide: REPO, useClass: PostgresRepo });
// or, with defineClass and an explicit type argument:
export const repo2 = defineClass<Repo>(PostgresRepo, { token: REPO });
```

### Identity Resolver

**Responsibility:** map one Injection Ref to its Token Identity string, and refuse anything
that has no readable identity.

**Location:** `packages/os/container/src/identity/`. It is its own subject rather than a
private helper inside `definition/` because spec 003's resolver needs the same mapping, and a
second copy of it is the two-identities bug this architecture exists to prevent.

**Interface:**

```typescript
/**
 * The Token Identity of one Injection Ref.
 *
 * @param ref - a Token, a class, or an abstract class
 * @returns the Token's description verbatim, or the class's declared name
 * @throws {UnnamedClassTokenError} When `ref` is a class whose `name` is the empty string.
 * @throws {InvalidInjectionEntryError} When `ref` is neither a Token nor a class reference.
 */
export function resolveTokenIdentity(ref: InjectionRef): string;

/**
 * The Injection Entry for every entry of an Injection List, in the order supplied.
 *
 * Every entry this function produces holds `{ token: <identity>, optional: false }`: an
 * Injection Ref always has a readable identity, and this member publishes no marker that makes
 * a position optional or defers it. The two writers of `optional: true` and `token: null`
 * arrive in spec 003, which extends this function rather than changing its return type.
 *
 * @param refs - the Injection List as the author wrote it
 * @returns a frozen array of frozen Injection Entries, the same length and order as `refs`
 * @throws {UndefinedInjectionEntryError} When an entry is `undefined`, naming its position.
 * @throws {InvalidInjectionEntryError} When an entry has no readable identity, naming its position.
 */
export function resolveInjectionList(refs: readonly InjectionRef[]): readonly InjectionEntry[];
```

**Behaviour:** `resolveInjectionList` walks positions in ascending order and stops at the first
defect, so the position a rejection names is the lowest defective one. An `undefined` entry is
distinguished from a merely-invalid one because `undefined` is the definition-time symptom of a
circular import — the token was declared in a module not yet evaluated — and the error message
says so and points at spec 003's `forwardRef`, which is where the fix will live.

**Failure modes:** none beyond the two rejections. No state, no I/O.

### Structure Serializer

**Responsibility:** prove that a Structural Half is serializable, and convert it both ways
without loss.

**Location:** `packages/os/container/src/structure/`.

**Interface:**

```typescript
/** A Structural Half as plain data: the shape `JSON.stringify` and a Definition Reader see. */
export interface SerializableStructure {
  readonly token: string;
  readonly kind: BindingKind;
  /** One plain object per dependency — the Injection Entry, as data. */
  readonly inject: readonly { readonly token: string | null; readonly optional: boolean }[];
  /** The number the Contracts Package assigns the Scope — 0, 1 or 2. */
  readonly scope: number;
  readonly durable: boolean;
  readonly aliasOf: string | null;
}

/**
 * Reject a structure holding anything with no Serializable Representation.
 *
 * Run by every definition function before the value is frozen, so a Provider Definition that
 * exists is one whose Structural Half serializes.
 *
 * @param structure - the assembled Structural Half
 * @throws {UnserializableStructureFieldError} When a field holds a function, symbol, class,
 * host object, non-finite number, or an array or plain object containing one — naming the field.
 */
export function assertSerializable(structure: DefinitionStructure): void;

/**
 * Project a Structural Half to its Serializable Representation.
 *
 * @param structure - a Structural Half from a Provider Definition
 * @returns a frozen plain object whose transitive closure holds only strings, numbers,
 * booleans, null and arrays
 */
export function toSerializable(structure: DefinitionStructure): SerializableStructure;

/**
 * Read a Serializable Representation back as a Structural Half.
 *
 * @param value - a parsed Serializable Representation, from `JSON.parse` or any other reader
 * @returns a frozen Structural Half deep-equal to the one `toSerializable` was given
 * @throws {InvalidScopeError} When `value.scope` is not a declared Scope value.
 * @throws {UnknownBindingKindError} When `value.kind` is outside the published set.
 * @throws {UnserializableStructureFieldError} When a field is missing or of the wrong type.
 */
export function fromSerializable(value: SerializableStructure): DefinitionStructure;
```

**Behaviour:** `toSerializable` is close to the identity function, and saying so plainly is
the point — the guarantee comes from `assertSerializable` at creation, not from a conversion
that strips. It copies the six fields, widens `scope` from the enum to `number`, and copies
`inject` into a fresh frozen array of fresh frozen entries — each entry copied field by field,
not by reference — so a reader cannot hand the caller's frozen array or one of its entries
onward as its own. `fromSerializable` validates in the same order the definition functions do,
rejects an entry that is not a plain object carrying exactly `token` and `optional` of their
declared types, and narrows
`scope: number` back to `Scope`, so a representation authored by hand or by a future compiler
is checked against the same rules as one this member produced.

**Failure modes:** none beyond validation. `fromSerializable` never trusts its input, because
its input is by definition text that left the process.

### Definition Errors

**Responsibility:** give every rejection a stable code, a named offending element, and one
class a caller can branch on.

**Location:** `packages/os/container/src/errors/`, a flat collection — ADR-0036 Decision 3:
one-line error classes get a file, not a folder.

**Interface:**

```typescript
/**
 * Base for every rejection this member raises.
 *
 * A caller branches on `code`, never on `message`: the message names the offending element
 * and is written for a human reading a stack trace, so it is free to change.
 */
export abstract class DefinitionError extends Error {
  abstract readonly code: `STACKRA_CONTAINER_${string}`;
}

/** An Injection List entry at a known position had no readable identity. */
export class InvalidInjectionEntryError extends DefinitionError {
  readonly code = "STACKRA_CONTAINER_INVALID_INJECTION_ENTRY";
  /** Zero-based position in the Injection List, as the author wrote it. */
  readonly position: number;
}
```

The other six follow the same shape, each carrying the one field its criterion requires it to
name. The full mapping is the Defect Catalogue below.

**Behaviour:** every error is constructed with the offending element and formats its message
from it, so the message and the carried field cannot disagree.

**Failure modes:** none.

## Data Model

Nothing here is persisted. The "model" is the shape of the value a definition call returns and
the shape it projects to — and both are frozen at creation, so "mutable after write" has one
answer for every row.

```mermaid
erDiagram
    PROVIDER_DEFINITION ||--|| DEFINITION_STRUCTURE : "describes with"
    PROVIDER_DEFINITION ||--|| DEFINITION_IMPLEMENTATION : "builds with"
    DEFINITION_STRUCTURE ||--o{ INJECTION_ENTRY : "depends on, in order"
    DEFINITION_STRUCTURE ||--|| SERIALIZABLE_STRUCTURE : "projects to"
    DEFINITION_STRUCTURE {
        string token "Token Identity"
        string kind "value | class | factory | alias"
        number scope "0 | 1 | 2"
        boolean durable "false unless authored"
        string aliasOf "null unless kind is alias"
    }
    INJECTION_ENTRY {
        number position "index in the Injection List"
        string token "Token Identity of the dependency, or null"
        boolean optional "false for every entry this spec produces"
    }
    DEFINITION_IMPLEMENTATION {
        function useFactory "absent unless kind is factory"
        function dispose "optional, factory only"
        class useClass "absent unless kind is class"
        unknown useValue "absent unless kind is value"
    }
```

| Field                       | Type                        | Nullable | Meaning                                                                                                                                               | Mutable after write                                                                 |
| --------------------------- | --------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `structure.token`           | `string`                    | no       | The identity the binding is registered under                                                                                                          | No — frozen; a change would repartition a resolver's registry                       |
| `structure.kind`            | `BindingKind`               | no       | Which of the four published kinds this binding is                                                                                                     | No — frozen; it selects which implementation field is present                       |
| `structure.inject`          | `readonly InjectionEntry[]` | no       | One Injection Entry per dependency, in authored order                                                                                                 | No — array, elements and each element's fields frozen; order is the parameter order |
| `inject[i].token`           | `string \| null`            | no       | The dependency's Token Identity; `null` only for a position whose identity is unknowable at definition time, which this spec's surface never produces | No — frozen; `null` is a value here, not an absence                                 |
| `inject[i].optional`        | `boolean`                   | no       | Whether resolution may satisfy the position by absence; `false` for every entry this spec produces                                                    | No — frozen; the meaning of `true` is spec 003's                                    |
| `structure.scope`           | `Scope`                     | no       | The lifetime, as the Contracts Package's numeric value                                                                                                | No — frozen                                                                         |
| `structure.durable`         | `boolean`                   | no       | Contracts' `ScopeOptions.durable`, materialised to `false` when omitted                                                                               | No — frozen                                                                         |
| `structure.aliasOf`         | `string \| null`            | no       | For an Alias Binding, the identity forwarded to; `null` otherwise                                                                                     | No — frozen; `null` is a value here, not an absence                                 |
| `implementation.useValue`   | `T`                         | yes      | The ready value, for `kind: "value"`                                                                                                                  | No — the reference is frozen; the value it points at is the author's                |
| `implementation.useClass`   | `Type<T>`                   | yes      | The class a resolver will construct, for `kind: "class"`                                                                                              | No — reference frozen; never constructed here                                       |
| `implementation.useFactory` | `(...args) => T`            | yes      | The factory a resolver will call, for `kind: "factory"`                                                                                               | No — reference frozen; never called here                                            |
| `implementation.dispose`    | `(instance: T) => void`     | yes      | The disposer a resolver will call at teardown                                                                                                         | No — reference frozen; disposal behaviour is spec 003's                             |

**On `null` versus absence.** `aliasOf` is `null` rather than optional so that the Structural
Half has a fixed field set: a Definition Reader enumerating fields gets the same six every
time, `JSON.stringify` emits the same six keys, and the round trip has nothing to reconstruct.
An optional field would make `toSerializable` and `fromSerializable` asymmetric — the absent
key and the `undefined` value are the same thing on the way out and different on the way back.

The same argument governs an Injection Entry, which is why ADR-0009 Decision 4 gives it two
**required** fields rather than an optional flag: every entry emits both keys, a reader
enumerating an entry gets the same two every time, and `optional: false` is written rather than
implied by absence. This is also the difference that made the entry form beat the rejected
parallel-array form — an `optional: number[]` field lets a position be described twice, or
described nowhere, and neither state has a way to be wrong-by-construction.

### Migrations

None. The member does not exist, so it is created rather than altered, and no Serializable
Representation of a Provider Definition has ever been written down. The first migration
concern arrives when a Definition Reader persists a representation across a version boundary —
at which point `SerializableStructure` needs a version field. It does not have one now, and
adding it speculatively would version a format with no reader, which plan Part 0's Rung 3
argument rejects for the same reason it rejects a premature IR.

## Correctness Properties

Property 1: Binding Kind fidelity

For every well-formed call to `defineValue`, `defineClass` or `defineFactory`, the `kind`
field of the returned Provider Definition's Structural Half equals the Binding Kind that
function names — `"value"`, `"class"`, `"factory"` respectively — whatever the Token, bound
implementation, Injection List, Scope or `durable` value supplied.

**Validates: Requirements 1.1, 1.2, 1.3**

Property 2: Generic normalisation agrees with the named functions

For every provider description in the Definable Provider Set, `defineProvider` returns a
Provider Definition whose Structural Half is deep-equal to the Structural Half the
corresponding named function returns for the same binding — `defineValue` for a `useValue`
description, `defineClass` for a bare class or a `useClass` description, `defineFactory` for a
`useFactory` description — and records `kind: "alias"` with `aliasOf` set to the forwarded
Token Identity for a `useExisting` description, for which no named function exists.

**Validates: Requirements 1.4**

Property 3: Token identity derivation

For every Provider Definition, the `token` field of its Structural Half equals `String(t)`
when a Token `t` identifies the binding, and `c.name` when a class reference `c` stands as its
own token. Consequently, for any two Tokens created from equal description strings — through
the Definition Package's Public Entry Point, through the Contracts Package's, or one of each —
the two Structural Halves record equal `token` strings.

**Validates: Requirements 1.5, 3.3, 3.4, 8.2**

Property 4: The Injection List is an order-preserving projection of what the author wrote

For every Injection List of Injection Refs supplied to `defineClass`, `defineFactory` or
`defineProvider`, the `inject` field of the Structural Half has the same length and holds at
each position an Injection Entry whose `token` is the Token Identity of the reference the author
wrote at that position and whose `optional` is `false`; and the array is derived from no source
other than those references — not from constructor arity, not from parameter names, not from
decorator metadata.

**Validates: Requirements 3.1, 3.2, 6.1**

Property 5: Every Structural Half field is present

For every Provider Definition, each of the six fields of its Structural Half holds a value of
its declared type and none is `undefined` or absent: an omitted Scope holds `Scope.DEFAULT`, an
omitted Injection List holds the empty array, an omitted `durable` holds `false`, and a binding
that is not an Alias Binding holds `null` in `aliasOf`. For every Injection Entry in that
`inject` array, both of its two fields hold a value of their declared type and neither is
`undefined` or absent.

**Validates: Requirements 4.1, 6.2**

Property 6: Scope fidelity through serialization

For every Scope value the Contracts Package declares and every definition call supplying it,
the Structural Half records that value unchanged, and the Serializable Representation of that
Structural Half holds in its `scope` field the number the Contracts Package assigns to it —
0 for `DEFAULT`, 1 for `TRANSIENT`, 2 for `REQUEST`.

**Validates: Requirements 4.2, 4.3**

Property 7: Serializable closure

For every Provider Definition, every value reachable by transitive enumeration from the
Serializable Representation of its Structural Half is a string, a finite number, a boolean,
`null`, an array of those, or a plain object of those — no function, class, symbol, or host
object appears anywhere in the closure.

**Validates: Requirements 2.3**

Property 8: Structural round trip

For every Provider Definition, passing `JSON.parse(JSON.stringify(toSerializable(structure)))`
to `fromSerializable` yields a Structural Half deep-equal to the Structural Half it was produced
from — field for field, element for element of `inject`, and within each Injection Entry field
for field.

**Validates: Requirements 2.4**

Property 9: Structure and implementation are partitioned

For every Provider Definition, every function reference and every class reference the
Definition Author supplied is reachable from the Implementation Half and from no field of the
Structural Half; the Structural Half's own field set is exactly `token`, `kind`, `inject`,
`scope`, `durable`, `aliasOf` — six, with no seventh; and every element of `inject` has exactly
the field set `token`, `optional`.

**Validates: Requirements 2.1, 2.2**

Property 10: Describing executes nothing

For any Provider Definition created from a factory function, a disposer and a class reference
each instrumented with an invocation counter, every counter reads zero after the definition is
created, after its Structural Half is read field by field, and after that Structural Half is
converted to a Serializable Representation and read back.

**Validates: Requirements 2.6, 5.1, 5.2**

Property 11: Creation is a function of its arguments alone

For every sequence of definition calls, each call returns a Provider Definition, no call
changes any field of a Provider Definition an earlier call returned, two calls carrying equal
Token Identity both return normally, and no Provider Definition is reachable from any symbol
the Definition Package exports other than through the value its own call returned.

**Validates: Requirements 5.3, 5.4, 5.5**

Property 12: Structural immutability

For every field of every Provider Definition's Structural Half, every element of its `inject`
array, and every field of every such element, an assignment to that field or element leaves it
holding the value recorded at creation.

**Validates: Requirements 5.6**

Property 13: Rejection is total, immediate and identifying

For every malformed definition call — one formed from a well-formed call by injecting exactly
one defect drawn from the Defect Catalogue — the call throws the `DefinitionError` subclass the
Catalogue assigns that defect, carrying the field that names the offending element; no Provider
Definition is returned; and no Provider Definition created before the call is changed.

**Validates: Requirements 1.6, 1.7, 2.5, 3.5, 3.6, 4.4, 6.5**

Property 14: The bound implementation agrees with the Token's type

For every Token `Token<T>` and every attempt to bind to it, the Type Checker accepts
`defineValue` only when the supplied value's type is assignable to `T`, and accepts
`defineFactory` only when the factory's return type is assignable to `T | Promise<T>`; and for
every class reference `C` bound with `defineClass` and no Token, the returned value has type
`ProviderDefinition<InstanceType<C>>`.

**Validates: Requirements 7.1, 7.2, 7.4**

Property 15: The Injection List types the factory positionally

For every Injection List of Tokens supplied to `defineFactory`, the Type Checker types the
factory's parameter at each position as the type carried by the Token at that position, and
reports an error at the call when the factory declares fewer parameters than the Injection List
has entries.

**Validates: Requirements 7.3, 7.5**

Property 16: Barrel discipline

For every `index.ts` in the Definition Package, the file declares no symbol and re-exports no
wildcard — every statement in it names the symbols it re-exports and the module it takes them
from — and for every file violating that, the Workspace Quality Gate exits non-zero with a
diagnostic naming the file.

**Validates: Requirements 8.3, 8.5**

Property 17: Documentation contract coverage

For every source file in the Definition Package, the file opens with a contract block carrying
all five ADR-0011 D1 fields, and every top-level export in it is preceded by its own TSDoc
block; for every file or export that is not, `pnpm validate` exits non-zero with a diagnostic
naming it.

**Validates: Requirements 8.4, 9.7**

Property 18: Versions are catalog references

For every entry in the Definition Package's `dependencies`, `devDependencies` and
`peerDependencies`, the version specifier is `workspace:*` or a `catalog:` reference naming a
catalog declared in `pnpm-workspace.yaml`; for every entry that is a literal range, `pnpm
validate` exits non-zero with a diagnostic naming that dependency.

**Validates: Requirements 9.2, 9.6**

Property 19: Test placement

For every file under the Definition Package's `src/` whose name ends `.test.ts` or
`.test-d.ts`, the file's immediate parent directory is named `__tests__`, and that directory's
parent holds the source file the test's name is formed from.

**Validates: Requirements 9.5**

Property 20: The runtime dependency closure is workspace-local

For every entry in the Definition Package's `dependencies` and `peerDependencies`, the entry
names a member of this workspace.

**Validates: Requirements 6.4**

Property 21: The test suite is self-contained

For every test in the Definition Package's suite, executing it requires no process other than
the test runner: the suite completes with the network unavailable, with no database, no
server, and no child process spawned by a test.

**Validates: Requirements 10.5**

Property 22: The suite covers every stated obligation

For every one of the five published definition functions there is at least one test asserting
that a well-formed call returns a Provider Definition; for every entry in the Defect Catalogue
there is at least one test asserting the rejection it names; and for every criterion of
Requirement 7 there is at least one assertion in a `.test-d.ts` file.

**Validates: Requirements 10.2, 10.3, 10.4**

### Requirement coverage

| Requirement | Criterion | Classification | Covered by                                        |
| ----------- | --------- | -------------- | ------------------------------------------------- |
| 1           | 1.1       | Universal      | Property 1                                        |
| 1           | 1.2       | Universal      | Property 1                                        |
| 1           | 1.3       | Universal      | Property 1                                        |
| 1           | 1.4       | Universal      | Property 2                                        |
| 1           | 1.5       | Universal      | Property 3                                        |
| 1           | 1.6       | Universal      | Property 13                                       |
| 1           | 1.7       | Universal      | Property 13                                       |
| 2           | 2.1       | Universal      | Property 9                                        |
| 2           | 2.2       | Universal      | Property 9                                        |
| 2           | 2.3       | Universal      | Property 7                                        |
| 2           | 2.4       | Universal      | Property 8                                        |
| 2           | 2.5       | Universal      | Property 13                                       |
| 2           | 2.6       | Universal      | Property 10                                       |
| 3           | 3.1       | Universal      | Property 4                                        |
| 3           | 3.2       | Universal      | Property 4                                        |
| 3           | 3.3       | Universal      | Property 3                                        |
| 3           | 3.4       | Universal      | Property 3                                        |
| 3           | 3.5       | Universal      | Property 13                                       |
| 3           | 3.6       | Universal      | Property 13                                       |
| 4           | 4.1       | Universal      | Property 5                                        |
| 4           | 4.2       | Universal      | Property 6                                        |
| 4           | 4.3       | Universal      | Property 6                                        |
| 4           | 4.4       | Universal      | Property 13                                       |
| 5           | 5.1       | Universal      | Property 10                                       |
| 5           | 5.2       | Universal      | Property 10                                       |
| 5           | 5.3       | Universal      | Property 11                                       |
| 5           | 5.4       | Universal      | Property 11                                       |
| 5           | 5.5       | Universal      | Property 11                                       |
| 5           | 5.6       | Universal      | Property 12                                       |
| 6           | 6.1       | Universal      | Property 4                                        |
| 6           | 6.2       | Universal      | Property 5                                        |
| 6           | 6.3       | Example        | Testing Strategy, case `decorator-free-toolchain` |
| 6           | 6.4       | Universal      | Property 20                                       |
| 6           | 6.5       | Universal      | Property 13                                       |
| 7           | 7.1       | Universal      | Property 14                                       |
| 7           | 7.2       | Universal      | Property 14                                       |
| 7           | 7.3       | Universal      | Property 15                                       |
| 7           | 7.4       | Universal      | Property 14                                       |
| 7           | 7.5       | Universal      | Property 15                                       |
| 8           | 8.1       | Example        | Testing Strategy, case `entry-point-five-names`   |
| 8           | 8.2       | Universal      | Property 3                                        |
| 8           | 8.3       | Universal      | Property 16                                       |
| 8           | 8.4       | Universal      | Property 17                                       |
| 8           | 8.5       | Universal      | Property 16                                       |
| 9           | 9.1       | Example        | Testing Strategy, case `task-vocabulary`          |
| 9           | 9.2       | Universal      | Property 18                                       |
| 9           | 9.3       | Example        | Testing Strategy, case `required-files`           |
| 9           | 9.4       | Example        | Testing Strategy, case `tier-tag`                 |
| 9           | 9.5       | Universal      | Property 19                                       |
| 9           | 9.6       | Universal      | Property 18                                       |
| 9           | 9.7       | Universal      | Property 17                                       |
| 10          | 10.1      | Example        | Testing Strategy, case `verify-green`             |
| 10          | 10.2      | Universal      | Property 22                                       |
| 10          | 10.3      | Universal      | Property 22                                       |
| 10          | 10.4      | Universal      | Property 22                                       |
| 10          | 10.5      | Universal      | Property 21                                       |

56 criteria, 56 rows, each appearing once.

## Error Handling

Every failure this member has is a rejected definition call. There is no I/O, no timeout, no
concurrency and no partial write, so the taxonomy is one level deep and the whole of it is the
Defect Catalogue.

### Error hierarchy

```mermaid
graph TD
    E["Error"] --> DE["DefinitionError<br/>code: STACKRA_CONTAINER_*"]
    DE --> UBK["UnknownBindingKindError"]
    DE --> MF["MissingFactoryError"]
    DE --> UCT["UnnamedClassTokenError"]
    DE --> IIE["InvalidInjectionEntryError"]
    DE --> UIE["UndefinedInjectionEntryError"]
    DE --> ISC["InvalidScopeError"]
    DE --> USF["UnserializableStructureFieldError"]
    E --> CE["ContractsError<br/>code: STACKRA_CONTRACTS_*"]
    CE --> ETD["EmptyTokenDescriptionError<br/>owned by spec 001"]
```

```typescript
export abstract class DefinitionError extends Error {
  abstract readonly code: `STACKRA_CONTAINER_${string}`;
}
```

`EmptyTokenDescriptionError` is drawn to show the whole surface a Definition Author can catch:
it is raised by `defineToken`, it belongs to `@stackra/contracts`, and this member neither
re-homes it nor wraps it. It is reachable from this member's Public Entry Point only if spec
001 closes the contracts barrel, which today it does not — see the Research summary.

### The Defect Catalogue

| Defect                                                             | Detection                                         | Error                               | `code` suffix                    | Names                                            | Criterion |
| ------------------------------------------------------------------ | ------------------------------------------------- | ----------------------------------- | -------------------------------- | ------------------------------------------------ | --------- |
| Description states a kind outside the published set                | no known `use*` key, or an unrecognised one       | `UnknownBindingKindError`           | `UNKNOWN_BINDING_KIND`           | `stated: string`                                 | 1.6       |
| Factory intent with no factory function                            | `inject`/`dispose` present, `useFactory` absent   | `MissingFactoryError`               | `MISSING_FACTORY`                | `token: string`                                  | 1.7       |
| Structural field holds a value with no Serializable Representation | recursive `assertSerializable` walk before freeze | `UnserializableStructureFieldError` | `UNSERIALIZABLE_STRUCTURE_FIELD` | `field: string` — a path, e.g. `inject[2].token` | 2.5       |
| Class used as its own token has an empty declared name             | `ref.name === ""` in the Identity Resolver        | `UnnamedClassTokenError`            | `UNNAMED_CLASS_TOKEN`            | the remedy: supply a Token                       | 3.5       |
| Injection List entry is neither a Token nor a class reference      | type check on the entry, ascending position order | `InvalidInjectionEntryError`        | `INVALID_INJECTION_ENTRY`        | `position: number`                               | 3.6       |
| Injection List entry is `undefined`                                | identity check before the type check, same walk   | `UndefinedInjectionEntryError`      | `UNDEFINED_INJECTION_ENTRY`      | `position: number`                               | 6.5       |
| Scope value outside the declared set                               | membership test against `Scope`                   | `InvalidScopeError`                 | `INVALID_SCOPE`                  | `supplied: unknown`                              | 4.4       |

### Decisions

| Failure                                       | Detection                                | Response                            | Caller sees                            | Retryable                               |
| --------------------------------------------- | ---------------------------------------- | ----------------------------------- | -------------------------------------- | --------------------------------------- |
| Any Defect Catalogue entry                    | validation inside the definition call    | throw before the value is assembled | the catalogued `DefinitionError`       | No — the input is wrong, not the moment |
| Two defects in one call                       | the fixed step order in `define`         | throw for the earlier step only     | one error, deterministically the same  | No                                      |
| A second copy of `@stackra/contracts`         | `entry-point.test.ts` identity assertion | test failure at build time          | a failing suite, not a runtime symptom | No                                      |
| Undocumented export or missing contract field | `doc-standard.mjs` textual scan          | `pnpm validate` exits non-zero      | `DOC_EXPORT_UNDOCUMENTED` + path       | No                                      |
| Literal version range in `package.json`       | `validate-repository.mjs` manifest scan  | `pnpm validate` exits non-zero      | `LITERAL_VERSION` + dependency         | No                                      |
| Barrel declares or wildcards                  | Structure Linter (spec 001, not landed)  | `pnpm validate` exits non-zero      | `STRUCT_*` + path                      | No                                      |

**Partial-failure ordering:** there is no multi-step side effect to order — a definition call
either returns a frozen value or throws, and it writes nothing anywhere else, which is what
criterion 5.5 makes the sole record. The ordering that does matter is validation order inside
the call, given in the Behaviour pseudocode: identity, then kind and implementation presence,
then Injection List entries in ascending position, then Scope, then serializability. Any prefix
of that sequence leaves nothing behind, because nothing is published until the final freeze.
A Definition Author whose module raises at import time has a module that did not finish
evaluating — the same reconcilable state as a syntax error, and for the same reason.

## Testing Strategy

The suite is four levels, all inside the member and all runnable by `vitest run` with no
process beyond it. Unit tests cover one function each. Property-based tests use `fast-check`
generators over the domains named below — a new devDependency, which needs a catalog entry
(Open Question 4). Type-level assertions live in `.test-d.ts` files, checked by the member's
own `typecheck` task and reported per assertion by vitest's typecheck mode. Member-conformance
assertions read the member's own `package.json`, `turbo.jsonc`, `tsconfig.json` and file tree
with `node:fs`.

### Property-based tests

| Property    | Generator / domain                                                                                                    | Assertion                                                                                                                                     |
| ----------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Property 1  | the cross product of {`defineValue`, `defineClass`, `defineFactory`} with random tokens, values, inject lists, scopes | `structure.kind` equals the kind the function names                                                                                           |
| Property 2  | random members of the Definable Provider Set, each paired with the named-function call for the same binding           | the two Structural Halves are deep-equal; `useExisting` yields `kind: "alias"`                                                                |
| Property 3  | random non-whitespace description strings, each made into a Token via both entry points, plus random named classes    | `structure.token` equals `String(token)` or `class.name`; both entry points agree                                                             |
| Property 4  | random arrays of 0–8 Injection Refs drawn from a pool of distinct-identity tokens and classes                         | `structure.inject` has the same length, and each entry is `{ token: <the pool identity at that position>, optional: false }`                  |
| Property 5  | random well-formed calls with each optional field independently present or omitted                                    | all six fields present and of declared type; omitted ones hold their stated defaults; every Injection Entry carries both its fields           |
| Property 6  | the three `Scope` values × the three functions that accept one                                                        | recorded unchanged; `toSerializable(...).scope` is 0, 1, 2 respectively                                                                       |
| Property 7  | random well-formed calls                                                                                              | recursive walk of `toSerializable(structure)` finds only permitted value kinds                                                                |
| Property 8  | random well-formed calls                                                                                              | `fromSerializable(JSON.parse(JSON.stringify(toSerializable(s))))` deep-equals `s`                                                             |
| Property 9  | random well-formed calls with tagged function and class references                                                    | no tagged reference reachable from `structure`; `Object.keys(structure)` is the six; `Object.keys` of every entry is `["token","optional"]`   |
| Property 10 | random well-formed calls whose factory, disposer and class are counter-instrumented                                   | every counter is 0 after create, after read, after serialize and read back                                                                    |
| Property 11 | random sequences of 1–20 calls, snapshotting each returned structure                                                  | every earlier snapshot still deep-equals its definition; duplicate identities both succeed; the module's exported surface holds no definition |
| Property 12 | random well-formed calls × each structural field, each `inject` index, and each field of each entry                   | after an attempted assignment, the field holds its creation value (the `TypeError` ES modules raise in strict mode is expected, and asserted) |
| Property 13 | a well-formed call × the Defect Catalogue, one defect injected per case                                               | the catalogued error class and `code`; the named field identifies the defect; earlier definitions unchanged                                   |
| Property 14 | type-level: token/value and token/factory-return pairs, matched and mismatched                                        | matched pairs compile; mismatched pairs sit under `// @ts-expect-error`                                                                       |
| Property 15 | type-level: inject lists of 0–4 tokens × factories of equal and smaller arity                                         | parameter types equal the token types by `expectTypeOf`; shorter factories error                                                              |
| Property 16 | every `index.ts` under `src/`                                                                                         | the file parses to re-export statements only; no `export *`; `pnpm validate` reports any that does not                                        |
| Property 17 | every `.ts` file under `src/` and every top-level export in it                                                        | `node tools/scripts/doc-standard.mjs packages/os/container` exits 0                                                                           |
| Property 18 | every entry of every dependency block in the member's `package.json`                                                  | the specifier is `workspace:*` or `catalog:*`; `pnpm validate` names any literal                                                              |
| Property 19 | every `*.test.ts` and `*.test-d.ts` path under `src/`                                                                 | the parent directory is `__tests__` and its parent holds the subject file                                                                     |
| Property 20 | every `dependencies` and `peerDependencies` entry                                                                     | the name resolves to a workspace member                                                                                                       |
| Property 21 | the whole suite                                                                                                       | no test opens a socket, spawns a process, or reads outside the repository                                                                     |
| Property 22 | the obligation sets: five functions, seven Catalogue entries, five Requirement-7 criteria                             | at least one case exists per obligation; the mapping table below is the record                                                                |

### Example-level test cases

| Case                       | Derived from     | Setup                                                                              | Expected                                                                                                                                                                                         |
| -------------------------- | ---------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `decorator-free-toolchain` | Requirement 6.3  | read the member's `tsconfig.json` and every preset in its `extends` chain          | neither `experimentalDecorators` nor `emitDecoratorMetadata` is enabled anywhere, no source file uses decorator syntax, and `turbo run typecheck test build --filter=@stackra/container` exits 0 |
| `entry-point-five-names`   | Requirement 8.1  | `import * as api from "@stackra/container"` in `src/__tests__/entry-point.test.ts` | `defineToken`, `defineValue`, `defineClass`, `defineFactory`, `defineProvider` are each a function; `api.defineToken` is reference-identical to the contracts export                             |
| `task-vocabulary`          | Requirement 9.1  | read the member's own `package.json`                                               | `scripts` defines exactly `build`, `typecheck`, `lint`, `test`, `format`, `format:check`, `clean`                                                                                                |
| `required-files`           | Requirement 9.3  | `existsSync` on the member root                                                    | `README.md`, `AGENTS.md`, `CHANGELOG.md` and `LICENSE` all present; `pnpm validate` reports no `MISSING_*` for this member                                                                       |
| `tier-tag`                 | Requirement 9.4  | read the member's `turbo.jsonc`                                                    | `tags` is exactly `["tier:lib"]`                                                                                                                                                                 |
| `verify-green`             | Requirement 10.1 | run `pnpm verify` from the repository root                                         | the member's `format:check`, `lint`, `typecheck`, `test` and `build` tasks all report passing                                                                                                    |

### Rejection cases — Requirement 10.3's obligation set

One case per Defect Catalogue entry, named for the defect, each asserting the error class, the
`code`, and the field that names the offending element.

| Case                                | Criterion | Trigger                                                                |
| ----------------------------------- | --------- | ---------------------------------------------------------------------- |
| `rejects-unknown-binding-kind`      | 1.6       | `defineProvider({ provide: TOKEN, useSingleton: X } as never)`         |
| `rejects-missing-factory`           | 1.7       | `defineFactory(TOKEN, { inject: [DB] } as never)`                      |
| `rejects-unserializable-field`      | 2.5       | a Token subclass whose `toString()` returns a non-string               |
| `rejects-unnamed-class-token`       | 3.5       | `defineClass((() => class {})())` — an anonymous class expression      |
| `rejects-invalid-injection-entry`   | 3.6       | `defineFactory(TOKEN, { inject: [Symbol("x")] as never, useFactory })` |
| `rejects-undefined-injection-entry` | 6.5       | `defineFactory(TOKEN, { inject: [undefined] as never, useFactory })`   |
| `rejects-invalid-scope`             | 4.4       | `defineClass(Repo, { scope: 99 as Scope })`                            |

### Out of scope for automated testing

- **`pnpm verify` running inside the member's own suite.** The `verify-green` case is run by
  CI and by a reviewer, not by a test — a test that invoked the repository's full verification
  would recurse into itself and would violate Property 21.
- **That a docblock says something the type does not** (ADR-0011 D2) and that a comment
  explains why rather than what (D4). `doc-standard.mjs`'s own header states this limit: the
  check proves a docblock exists, not that it earns its place. It stays with the reviewer.
- **That `structure.token` survives a minifier.** Criterion 3.3 derives identity from
  `class.name`, and a build that both minifies and reads definitions statically can rename it.
  This is a build-configuration property of a consumer that does not exist yet, as
  `requirements.md` Assumption 4 records.

## Open Questions

| #   | Question                                                                                                                                                                                                                                                                                                                                                                                                                   | Blocking?                                                                         | Assumed for now                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Resolved by                                                          |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 1   | Criterion 8.5 requires the Workspace Quality Gate to report a barrel that declares a symbol. No `STRUCT_*` check exists in `validate-repository.mjs`; spec 001's design specifies one and it has not landed. Does 002 wait, or add the check itself?                                                                                                                                                                       | **Yes — for criterion 8.5 only**                                                  | 001 delivers the Structure Linter. If 001 closes without it, this spec adds the two barrel checks to `validate-repository.mjs` rather than leaving the criterion to review.                                                                                                                                                                                                                                                                                                                                 | `architecture-guardian`, against spec 001's tasks                    |
| 2   | ADR-0034's placement rule has no enforcement anywhere in `tools/` — nothing greps for `__tests__`. Property 19 is checked by a test inside this member, which proves it for one member and nothing else. Should a repository-wide check exist?                                                                                                                                                                             | No                                                                                | The in-member test. The check that should exist is a `TEST_PLACEMENT` diagnostic in `validate-repository.mjs` walking every member's `src/`.                                                                                                                                                                                                                                                                                                                                                                | `docs-governance` + `release-operations`                             |
| 3   | `TASK_VOCABULARY` in `validate-repository.mjs` rejects a script outside the seven names but never checks all seven are present, so criterion 9.1 is enforced in one direction only.                                                                                                                                                                                                                                        | No                                                                                | The `task-vocabulary` case inside this member. The check that should exist is a missing-task diagnostic beside the existing one, reading `manifest.json`'s `tasks`.                                                                                                                                                                                                                                                                                                                                         | `release-operations`                                                 |
| 4   | Property-based testing needs a generator library. `fast-check` is in no catalog and no member depends on it. Adding it is a new devDependency for the whole repository's property tests, not just this member.                                                                                                                                                                                                             | **Yes — for the property-based level**                                            | `fast-check` added to the `quality` catalog and referenced as `catalog:quality`. Without it the properties degrade to table-driven cases over a fixed domain, which is weaker.                                                                                                                                                                                                                                                                                                                              | `dependency-steward`                                                 |
| 5   | The exact generic formulation of `ArityChecked` (criterion 7.5) must both contextually type the factory's parameters from `Resolved<TInject>` and observe the factory's own declared arity. Those two want opposite inference behaviour in TypeScript.                                                                                                                                                                     | No — 7.3 holds either way                                                         | The formulation in Components, proven against the pinned TypeScript at implementation time. Fallback if it cannot be made to do both: a runtime check, `useFactory.length < inject.length` rejecting with a new Catalogue entry — which would change criterion 7.5 from type-level to runtime.                                                                                                                                                                                                              | Whoever implements `define-factory.ts`                               |
| 6   | **Answered 2026-09-24 by ADR-0009 Decision 4** (see `## Amendment`). The question was where optionality lives, given that Contracts' `OptionalFactoryDependency` (`{ token, optional: true }`) is a legal `FactoryProvider.inject` entry with no representation in a Structural Half whose entries are bare identity strings.                                                                                              | No longer open                                                                    | The Structural Half carries the flag **on the entry** — `inject` holds `{ token: string \| null; optional: boolean }` per position — not in a seventh `optional: number[]` field, which the ADR names and rejects. This spec's own surface still rejects `OptionalFactoryDependency` as an invalid entry (criterion 3.6 is unchanged) and writes `optional: false` at every position; spec 003 publishes the `optional(ref)` marker that writes `true`, additively, with no change to the serialized shape. | ADR-0009 Decision 4, amended 2026-09-24                              |
| 7   | Is `"alias"` a published Binding Kind? `requirements.md`'s Glossary names three kinds plus "a kind stated by a self-describing provider description", and Contracts' `Provider<T>` union includes `ExistingProvider`. Rejecting it would make a type-valid input a runtime failure.                                                                                                                                        | No                                                                                | `alias` is published, reachable only through `defineProvider`, recorded with `aliasOf` holding the forwarded identity.                                                                                                                                                                                                                                                                                                                                                                                      | `architecture-guardian`                                              |
| 8   | `durable` is carried in the Structural Half though Requirement 4 never mentions it. The alternative — dropping it — silently discards an author's statement; rejecting it would invent a rejection criterion.                                                                                                                                                                                                              | No                                                                                | Carried, defaulting to `false`. Criterion 2.3's mention of booleans is read as anticipating exactly this.                                                                                                                                                                                                                                                                                                                                                                                                   | `architecture-guardian`                                              |
| 9   | `.test-d.ts` is vitest's convention for a type-level test, not ADR-0010's naming (subject plus `.test`). This design uses it so the runtime `include` glob and the typecheck glob can differ.                                                                                                                                                                                                                              | No                                                                                | `.test-d.ts` inside `__tests__/`, which satisfies ADR-0034's placement rule and extends ADR-0010's naming by one suffix.                                                                                                                                                                                                                                                                                                                                                                                    | `docs-governance`                                                    |
| 10  | `packages/os/contracts/src/index.ts` is five `export *` lines and omits `errors/`, so `EmptyTokenDescriptionError` is unreachable from the contracts root — both contrary to ADR-0010 and to spec 001's own design. Is 001 closing this before 002 starts?                                                                                                                                                                 | No — this design imports only `Token` and `Scope`, both reachable today           | 001 closes the barrel. If it does not, this member imports from `@stackra/contracts` regardless and the unreachable error class is 001's defect, not this spec's.                                                                                                                                                                                                                                                                                                                                           | Spec 001's implementer                                               |
| 11  | **`requirements.md` says an Injection List entry is recorded "as a Token Identity string"** — criterion 3.1 and the Glossary's Injection List row — which ADR-0009 Decision 4's entry shape contradicts on its face. This design does not edit `requirements.md`; it designs against the reading that survives the ADR: the entry **carries** the Token Identity, in its `token` field, and adds a second field beside it. | No — every rejection, default and round-trip criterion holds under either reading | The carrying reading. If a reviewer judges 3.1 to mean literally "the element is a string", then 3.1 is a requirements defect the ADR has overtaken, for `spec-new` to restate — not something this design may fix by contradicting an Accepted ADR.                                                                                                                                                                                                                                                        | `docs-governance` with `architecture-guardian`, as a `spec-new` pass |

## Self-check

- [x] `requirements.md` read in full; all 10 requirements accounted for
- [x] every criterion appears exactly once in the coverage table — 56 rows, 56 criteria
- [x] every UNIVERSAL criterion is bound to a Property; every EXAMPLE to a named test case
- [x] every Property is universally quantified over a named concrete domain and is falsifiable
- [x] every Property carries a `**Validates: Requirements …**` line with numeric references only
- [x] Property numbering is contiguous from 1 to 22
- [x] no Glossary term is used before it is defined; no term contradicts `requirements.md`
- [x] every diagram is Mermaid — one `graph TD`, one `sequenceDiagram`, one `erDiagram`, one error `graph TD`
- [x] interfaces are TypeScript, the language the workspace fixes; pseudocode is reserved for the
      two algorithm bodies where the ordering matters and the syntax does not
- [x] every module this design creates carries a complete folder structure
- [x] research findings are inline in Overview and Components; no separate research file created
- [x] `requirements.md` was not modified
