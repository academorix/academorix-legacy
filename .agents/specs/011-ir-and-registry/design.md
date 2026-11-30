# Design Document

## Overview

This spec creates two workspace members and adds one subject to a third. `@stackra/ir` at
`packages/os/ir` owns the **form** a set of definitions takes once it leaves the process that
produced it: a versioned, frozen, plain-data `IrArtifact` whose writer refuses any field holding a
function, a class, a symbol, a host object or the ready value of a value binding. `@stackra/registry`
at `packages/os/registry` owns the **judgement** passed on such a set: duplicate detection scoped to
a registration scope, reference validation under visibility, provider validation, and cycle
reporting as an ordered chain. The third member is `@stackra/contracts`, which gains a
`src/diagnostics/` subject holding the **Diagnostic Catalogue** — the one table both the Registry
Package and the Host report against.

Three decisions carry this design, and each one replaces a thing that would otherwise have to be
kept in step by discipline with a thing that cannot get out of step.

**The registry has one validator, and it takes an IR Artifact.** Criterion 9.1 asks the Registry
Package to reach the same verdict reading an artifact as reading the Definition Set the artifact was
written from. A design with two entry points would satisfy that by testing for it, which is exactly
the arrangement that drifts. Instead `validateDefinitionSet(set)` is _defined as_ `validate(lower(set))`
— the Definition-Set path goes through the artifact path. There are not two validators to reconcile;
there is one validator and one lowering, and criterion 9.1 becomes true by construction rather than
by assertion. The cost is that the registry can judge nothing the IR cannot represent, which is not a
cost but the second decision restated.

**The Diagnostic Catalogue lives in `@stackra/contracts`, and it is a type source, not a document.**
Spec 004 criterion 13.2 caps the Application Package's published runtime dependencies at the Container
Package and the Contracts Package, so the Host cannot reach `@stackra/registry`; spec 011 criterion
12.5 caps the IR Package at the definition and schema vocabularies. The intersection of what both
sides may depend on is `{contracts, container}`, and of those two, contracts is the member whose
charter — ADR-0007's "the vocabulary every tier imports" — is this exact job. The Catalogue is a
single `as const` table from which `DiagnosticCode` is derived as `keyof`, and from which each code's
ordered field tuple is derived as a mapped type. Neither side can construct a Diagnostic except
through a factory typed by that table, so a code one side invents is a `typecheck` failure rather
than a divergence discovered by a reader six months later.

**The static/dynamic boundary is drawn in exactly one place, and it is ADR-0009 decision 4's place.**
A condition is a Statically Detectable Condition precisely when determining it reads only Structural
Halves and Registration Scope declarations — which is precisely when it is a function of an IR
Artifact alone. Anything whose determination needs a value from an Implementation Half called is a
Construction-Time Condition, and only the Host determines it. Drawing the validation line where the
serialization line already is means there is one line, and it means spec 012's compiler, whose only
input is an IR Artifact, can rely on every static condition having already been decided and can
never be asked to decide a construction-time one.

**Approach:** two new `tier:lib` platform members plus a `diagnostics` subject in `@stackra/contracts`;
one lowering (`lower`), one version-gated reader (`read`), one gated producer (`produce`) taking the
validator as an injected port, and one validator over an `IrArtifact` composed of four ordered passes.

**Key trade-off:** placing the Catalogue in `@stackra/contracts` changes an existing member, which
`requirements.md`'s Discovery section said would not happen, and puts a table that both the registry
and the application host consume into the tier every package depends on. What is bought is that the
two vocabularies cannot fork — not that forking is caught, that it is unrepresentable. What is given
up is that adding a diagnostic is now a change to `@stackra/contracts`'s reviewed public surface
(`surface.json`), which is slower than adding one locally. That slowness is the feature: Requirement 7
exists because a diagnostic added on one side only is the failure mode.

**Research summary:**

- **`requirements.md`'s Discovery is accurate on every claim this design rests on, with one
  qualification.** `ls packages/os/` confirms `contracts`, `metadata` and `testing` and nothing else;
  `packages/os/contracts/src/` confirms `container`, `di`, `discovery`, `lifecycle` and `token`. The
  qualification: `apps/academorix/docs/src/standards/package-archetypes.mdx` line 23 and its platform-shape table
  list `errors` among `@stackra/contracts`'s subjects, and no `src/errors/` exists — `ContractsError`
  lives at `src/token/contracts-error.ts`. The standards page is stale on that row. Open Question 12.
- **Discovery did not reach the enforcement scopes, and the design turns on them.**
  `tools/scripts/validate-repository.mjs` line 521 fixes `STRUCT_SCOPE = ["packages/os/contracts",
"packages/os/metadata", "packages/os/testing"]`, and `checkSurfaceManifest` is narrower still —
  it returns early for any member other than `packages/os/contracts`. So ADR-0010's export discipline
  and the Approved Surface List check **do not cover either new member** unless that list is widened;
  criteria 10.7 and 10.8 therefore have no gate today. By contrast `tools/scripts/doc-standard.mjs`
  line 120 fixes `ENFORCED_SCOPES = ["packages/os"]`, so criterion 10.11 covers both new members the
  day they exist, and `LITERAL_VERSION`, `TASK_VOCABULARY`, `MISSING_*` and `MISSING_TURBO_TAG` are
  repo-wide, so criteria 10.1–10.6 and 10.12 are covered with no change at all.
- **`@stackra/schema` is no longer an unwritten dependency.** `.agents/specs/010-schema-definition/design.md`
  exists and fixes `defineSchema`, a Schema Definition with _no_ implementation half, and a
  `serialization/` subpath whose `fromSerializable` re-validates rather than trusts. Its own text
  defers two checks to this spec — narrowing against a base, and extension-chain acyclicity, "decidable
  only over a collection and belong to spec 011's registry" — and records that a serializable schema
  representation carries no version because "spec 011's IR Version governs the lowered form". This
  design does not take a runtime dependency on it (see the Dependency direction section), and does not
  claim those two schema checks: Requirement 6 as written enumerates provider validation, and adding
  schema-extension validation would be a requirement this document does not have. Open Question 14.
- **ADR-0038 landed after `requirements.md` and adds a fourth binding kind whose key table is
  structural.** Spec 013's Glossary fixes the shape: a Keyed Provider Definition records a Keyed
  Token, a Key Table mapping each Key to a Key Entry of `{driver token identity, driver configuration}`,
  and a Default Key; Driver Configuration is "composed only of values with a Serializable
  Representation". The IR must therefore represent it, and does — `IrKeyedEntry` below. Spec 013 also
  fixes the one word: **drivers**.
- **ADR-0039 landed after `requirements.md` and changes what the Host is.** `defineHost` is removed;
  `defineApplication(rootModule, options)` constructs, and **construction performs no side effect**.
  That matters here in one specific way: every "reject the Host construction" in spec 004 Requirements 5
  and 6 is now a `defineApplication` rejection over a module graph with nothing instantiated — which is
  a static walk over inert data. Requirement 7's demand that the registry and the Host report one
  condition one way is therefore not a demand that two different kinds of analysis agree; it is a
  demand that two implementations of the _same_ analysis agree, which is why binding them to one typed
  table is sufficient rather than optimistic.
- **Spec 002's `DefinitionStructure` is being reshaped while this design is written, and this design
  targets the reshaped form.** The six structural fields are `token`, `kind`, `inject`, `scope`,
  `durable` and `aliasOf` — six before and six after; no seventh field is added. What changes is
  `inject`'s element type, from `readonly string[]` to
  `readonly { token: string | null; optional: boolean }[]`. Two encodings were considered and
  rejected by the owner: a seventh parallel field `optional: readonly number[]` holding positions, and
  a `null` sentinel in the string array paired with that field. The entry-object form won because one
  entry holds everything about one dependency, there is no cross-array invariant for anything to keep
  in sync, and the serializability walk visits one field rather than two. **`token: null` means a
  deferred reference whose identity is not knowable at definition time** — the implementation half
  holds the thunk that reads it later. Spec 002 is at stage `tasks` and its owner is amending both its
  design and its tasks, so `.agents/specs/002-definition-primitives/design.md` line 341 still reads
  `readonly string[]` on disk at the time of writing; this design is written against what that
  document will say, and Open Question 13 records the exposure if the reshape is reverted.
- **The serializable closure is growing from two directions at once, and the IR is built for that.**
  ADR-0038 grows it downward — a keyed binding's Key Table and its per-Key Driver Configuration are
  structural, so arbitrary serializable data now sits inside a binding's structural half. The `inject`
  reshape grows it sideways — a reference stops being a string and becomes a record. Neither is a
  one-off, so the IR's entry types are a discriminated union over Binding Kind rather than one wide
  record with optional fields, and the representability walk is written over `unknown` rather than over
  an enumerated field list. A design that enumerated six fields by name would break on the first of
  these and has already been broken by both.
- **Prior art considered and rejected.** A JSON Schema or Protobuf description of the artifact, with
  generated readers: rejected because the artifact's hard constraint is a _negative_ one — no function,
  no class reference, no symbol — and a schema language describes what may be present, not what must be
  absent. The check that matters (`assertRepresentable`) is a runtime walk either way, and adding a
  schema language adds a catalog entry, a generator and a drift gate for a document TypeScript already
  describes. A `Map`-based or graph-library-based registry (`graphlib`, `@dagrejs/graphlib`): rejected
  because the graph here has at most a few thousand nodes, the traversal must be deterministic in a way
  a library's iteration order does not promise, and criterion 12.5's dependency cap makes any new
  runtime dependency a change to the requirement. **No new catalog entry is needed for either member.**
  `typescript`, `vitest`, `oxlint`, `oxfmt` and `@types/node` are already catalogued and are the whole
  devDependency set, matching `packages/os/contracts/package.json` exactly.
- **Determinism has one known enemy in this codebase's idiom and it is `String.prototype.localeCompare`.**
  Its result depends on the runtime's ICU data and the ambient locale, so two CI runners can order two
  identifiers differently. Every ordering in both members is a code-unit comparison (`a < b`), never a
  collator. This is not hypothetical carefulness: criterion 3.5 and criterion 12.1 are both equality-
  between-two-runs claims, and a collator is the thing that breaks them across machines rather than
  within one.

## Applicable Standards

| Standard                                                                  | Governs                                                                             | Enforced by                                                             |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                             | the `ir` and `registry` rows, and contracts' charter as the shared vocabulary       | review                                                                  |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`                      | decision 4 (structure never carries implementation), decision 5 (string identity)   | `pnpm typecheck` — the IR types admit no function-typed field           |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`                 | a definition verb's value holds no function reference at all                        | review; `assertRepresentable` at write                                  |
| `apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md` | the key table is structural, therefore representable in the IR                      | review                                                                  |
| `apps/academorix/docs/src/adr/0039-one-application-verb-and-its-options.md`          | what the Host reports at construction, and that construction has no side effect     | review                                                                  |
| `apps/academorix/docs/src/adr/0035-contract-packages.md`                             | the deferral whose revival trigger these two members are half of                    | review — `docs-governance`                                              |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`               | the platform archetype: no `presentation/` in either member                         | `pnpm validate` — `PRESENTATION_WITHOUT_LAYERS`                         |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`             | one exported symbol per file, kind suffixes, named re-exports                       | **review for these two members** — see Open Question 2                  |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                           | `__tests__/` for a test with one subject, `tests/contract/` for a contract test     | review — see Open Question 3                                            |
| `apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md`     | contract block per file, TSDoc on every export                                      | `pnpm validate` — `tools/scripts/doc-standard.mjs`, scope `packages/os` |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                        | the export subpaths each member publishes                                           | review                                                                  |
| `apps/academorix/docs/src/adr/0021-tier-dependency-direction.md`                     | `tier:lib` for both members; no edge to a service or an app                         | `turbo run build` — root `boundaries` over per-member `tags`            |
| `apps/academorix/docs/src/adr/0008-per-member-changelog-and-licence.md`              | `CHANGELOG.md` and `LICENSE` in each member                                         | `pnpm validate` — `MISSING_CHANGELOG`, `MISSING_LICENSE`                |
| `apps/academorix/docs/src/adr/0023-generated-artifacts.md`                           | the provenance-marker-plus-drift-gate _pattern_ borrowed for the reference artifact | in-member test — see the note below                                     |
| `.agents/rules/versions.md`                                               | catalog references, never a literal version                                         | `pnpm validate` — `LITERAL_VERSION`, `CATALOG_ENTRY_MISSING`            |
| `.agents/rules/task-vocabulary.md`                                        | the seven script names in both members                                              | `pnpm validate` — `TASK_VOCABULARY`                                     |
| `.agents/rules/workspace-layout.md`                                       | `packages/os/<name>`, scope `@stackra`, `tier:lib` tag                              | `pnpm validate` — `MISSING_TURBO_TAG`; `pnpm-workspace.yaml` glob       |

Two rows need their scope stated rather than implied, because a reader who assumes otherwise will
build on a gate that is not there.

**ADR-0010's export discipline is not enforced for these two members.** `pnpm validate`'s `STRUCT_*`
checks run only over `STRUCT_SCOPE`, which names `packages/os/contracts`, `packages/os/metadata` and
`packages/os/testing`; `checkSurfaceManifest` is narrower again and runs only for `packages/os/contracts`.
ADR-0011's own Consequences say so outright: "ADR-0010's export discipline still has no check. That
remains review-only." For `packages/os/ir` and `packages/os/registry` it is review-only today, and
criteria 10.7 and 10.8 have no mechanical gate. Open Question 2 names the one-line change that would
give them one.

**ADR-0023 governs `.agents/` projections, not artifacts generally.** Its decision is about assistant
directories and the `agents-sync.mjs` marker. Criterion 2.8 borrows its _shape_ — a committed artifact,
a marker of provenance, a `--check` that fails on drift — and this design implements that borrowing as
an ordinary in-member test rather than a new repository script. The row above says "in-member test" for
that reason, and the design does not claim ADR-0023 covers it.

**Unenforced standards are a finding, not a footnote.** Criteria 10.7, 10.8, 10.9 and 10.10 are
mechanically checkable and have no check for these members. Open Questions 2 and 3 record them and name
the checks that should exist.

## Glossary

Inherits every term from `requirements.md`. These are the terms this document introduces.

| Term                     | Definition                                                                                                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lowering                 | The operation `lower(set)` that turns a Definition Set into an IR Artifact. Performs representability rejection, version stamping and canonical ordering. Judges no coherence.        |
| Gated Production         | The operation `produce(set, validator)` that lowers, submits the result to an injected validator, and returns either the IR Artifact or the Diagnostics. Criteria 9.3 and 9.4.        |
| Definition Set Validator | The port the IR Package declares and the Registry Package satisfies, so that Gated Production can consult the registry without the IR Package depending on it.                        |
| Definition Record        | The IR Package's structural input type for one Definition — the shape any Provider Definition or definition-family value satisfies. Declared by the IR Package, not imported.         |
| Write Ledger             | The per-Definition-Set map from a Definition's object identity to the Definition Identity assigned on the first write, consulted on a second write. Criterion 3.7.                    |
| Canonical Order          | The total order every collection in an IR Artifact and every Diagnostic list is written in, computed by code-unit string comparison and never by a locale collator.                   |
| Representability Walk    | `assertRepresentable(value, identity, field)` — the recursive check that rejects a function, a class, a symbol or a host object anywhere in a field's transitive closure.             |
| Validation Pass          | One of the registry's four ordered passes: Duplicate, Reference, Provider, Cycle. Each reads the IR Artifact and appends Diagnostics; none short-circuits another.                    |
| Visibility Index         | The derived map, built once per validation run, from a Registration Scope name to the set of Definition Identities that scope may reference. The single source for every 5.x check.   |
| Scope Closure            | The set of Registration Scopes reachable from one Registration Scope through declared imports, transitively, plus every Global Registration Scope.                                    |
| Catalogue Row            | One entry of the Diagnostic Catalogue: a Diagnostic Code, its ordered field names, its message, and its Detectability.                                                                |
| Detectability            | A Catalogue Row's marking, `"static"` or `"construction"`, corresponding to Statically Detectable Condition and Construction-Time Condition. Criterion 7.3.                           |
| Diagnostic Factory       | `reportDiagnostic(code, fields)` in `@stackra/contracts` — the only construction site for a Diagnostic, typed so that an uncatalogued code or a wrong field set is a type error.      |
| Parity Corpus            | The table-driven set of Definition Sets in the Registry Package's `tests/fixtures/`, one per statically detectable Catalogue Row, indexed by Diagnostic Code.                         |
| Parity Suite             | The contract test that iterates the Catalogue — not the corpus — and asserts the Registry Package and the Host report equal codes and equal ordered fields for each row.              |
| Reference Artifact       | `packages/os/ir/reference.artifact.json`, one committed IR Artifact whose recorded IR Version is compared against the published `IR_VERSION`. Criterion 2.8.                          |
| Jurisdiction             | The set of conditions a component is the one that determines. The registry's jurisdiction is the IR Artifact; the Host's is everything requiring an Implementation Half to be called. |

**One note on a word this document inherits twice over.** `requirements.md`'s Glossary defines
`Provider Descriptor` and records that spec 002 calls the same value `Provider Definition`. This
document uses **spec 002's spelling, `Provider Definition`**, wherever it speaks in its own voice, and
keeps `Provider Descriptor` only where it quotes a criterion verbatim. The collision is not resolved
here — resolving it is a one-word change to whichever upstream glossary is judged wrong, and Open
Question 16 carries it to `docs-governance`. The same note applies to `IR Artifact`, which spec 012
calls an `IR Document`.

## Architecture

Three pieces, and the direction between them is what makes Requirement 7 hold. `@stackra/contracts`
gains one subject, `src/diagnostics/`, holding the Diagnostic Catalogue and the only factory that can
construct a Diagnostic. `@stackra/ir` at `packages/os/ir` depends on `@stackra/contracts` and on
nothing else; it declares the artifact types, the structural input types, the lowering, the
version-gated reader, and the `DefinitionSetValidator` port. `@stackra/registry` at
`packages/os/registry` depends on `@stackra/ir` and `@stackra/contracts`; it implements the port and
owns every judgement. `@stackra/application` — spec 004's member, not built here — depends on
`@stackra/container` and `@stackra/contracts` as criterion 13.2 of that spec caps it, and reaches the
Catalogue through contracts. It never sees the registry.

The placement of each piece follows `.agents/rules/workspace-layout.md` literally: a capability with no
product meaning, needed verbatim by a second unrelated product, goes to `packages/os/*` under the
`@stackra` scope with `tier:lib`. An intermediate representation and a definition registry are that by
construction — neither names a product, a brand, an athlete or a tenant, and neither could. The
Catalogue's placement is the one that needed an argument, and it is given in full in its component
section below.

```mermaid
graph TD
    CONTRACTS["@stackra/contracts<br/>src/diagnostics — the Diagnostic Catalogue"]
    IR["@stackra/ir<br/>lower · read · produce"]
    REG["@stackra/registry<br/>validate"]
    CONTAINER["@stackra/container<br/>define* — spec 002/003"]
    APP["@stackra/application<br/>defineApplication — spec 004"]
    COMPILER["@stackra/compiler<br/>spec 012"]

    IR --> CONTRACTS
    REG --> IR
    REG --> CONTRACTS
    CONTAINER --> CONTRACTS
    APP --> CONTAINER
    APP --> CONTRACTS
    COMPILER --> IR
    COMPILER --> REG
    REG -. "devDependency, for the Parity Suite only" .-> APP
```

The dotted edge is the whole answer to "how is parity proved without either side depending on the
other at run time". Criteria 11.5 through 11.8 already place the parity tests in the Registry Package.
A test-only dependency is outside every cap in play — spec 004 criterion 13.2 and spec 011 criteria
12.5 and 12.7 all say _published runtime dependencies_ — so the Registry Package may take
`@stackra/application` as a `devDependency`, construct a Host from the same Definition Set it
validated, and compare. The reverse edge is never needed and never added, so the package graph stays
acyclic and `turbo run build` keeps scheduling.

The ordinary path, from a set of definitions to a verdict and an artifact:

```mermaid
sequenceDiagram
    participant Caller as "Compiler (spec 012)"
    participant IR as "@stackra/ir"
    participant REG as "@stackra/registry"
    participant CAT as "Diagnostic Catalogue"

    Caller->>IR: produce(definitionSet, registry.validate)
    IR->>IR: lower — representability walk, version stamp, canonical order
    alt a field holds a function, class, symbol, host object or a ready value
        IR-->>Caller: throw UnrepresentableFieldError(identity, field)
    else lowering succeeds
        IR->>REG: validate(artifact)
        REG->>REG: duplicate · reference · provider · cycle passes
        REG->>CAT: reportDiagnostic(code, fields) for each failing condition
        CAT-->>REG: Diagnostic with ordered fields taken from the Catalogue Row
        REG-->>IR: readonly Diagnostic[]
        alt the list is empty
            IR-->>Caller: the IR Artifact
        else the list is not empty
            IR-->>Caller: rejection carrying every Diagnostic Code reported
        end
    end
```

And the path Requirement 7 exists for — the same condition reached twice, from two components, in one
vocabulary:

```mermaid
sequenceDiagram
    participant Author as "Consumer Author"
    participant REG as "@stackra/registry"
    participant APP as "@stackra/application"
    participant CAT as "Diagnostic Catalogue in @stackra/contracts"

    Author->>REG: validate(artifact) at build time
    REG->>CAT: reportDiagnostic("STACKRA_DI_PRIVATE_REFERENCE", fields)
    CAT-->>Author: code + ordered fields
    Author->>APP: defineApplication(rootModule) at run time
    APP->>CAT: reportDiagnostic("STACKRA_DI_PRIVATE_REFERENCE", fields)
    CAT-->>Author: the identical code + the identical ordered fields
```

### Dependency direction

- **`@stackra/ir` depends on `@stackra/contracts` and on nothing else.** Criterion 12.5 permits it to
  depend on the members declaring the definition vocabulary and the schema vocabulary; this design
  takes less than it is allowed, and the reason is criterion 3.1. An artifact must be readable without
  loading the members that declared the definitions, and a reader that must install `@stackra/container`
  — which from spec 003 onward carries a resolver and an Awilix adapter — to read a file of plain data
  contradicts the point of having the file. The IR therefore declares its own structural input type,
  `DefinitionRecord`, which any Provider Definition satisfies structurally.

  **The cost is stated rather than hidden:** nothing but a type-level test proves that the container's
  `DefinitionStructure` remains assignable to `DefinitionRecord`. `packages/os/ir/tests/contract/definition-record.test-d.ts`
  is that test, taking `@stackra/container` as a `devDependency` once it exists. It is the same
  mechanism the parity suite uses, for the same reason, and it is what turns the `inject` reshape from
  a silent break into a failing `typecheck`.

- **`@stackra/registry` depends on `@stackra/ir` and `@stackra/contracts`.** Criterion 9.5 requires the
  first; the validator's input type is `IrArtifact`, so the dependency is structural rather than
  conventional.

- **`@stackra/ir` never depends on `@stackra/registry`.** Criterion 9.6 makes a forward edge a gate
  failure and 9.7 makes a mutual pair one. The mutual case is caught by `turbo run build`, which refuses
  to schedule a cyclic package graph before a single task runs — the same mechanism spec 010's design
  relies on. The one-way case is _not_ a cycle and nothing in the repository catches it, so each member
  carries `tests/contract/manifest.test.ts`, reading its own `package.json` and asserting its declared
  runtime dependency set against a literal allow-list. That test runs under `turbo run test`, which
  `pnpm verify` runs first, so criteria 9.6, 12.6 and 12.7 are gated without touching a repository-level
  script.

- **Nothing here imports a product package, an app or a service**, and nothing in either member names a
  product or a brand. `packages/os/*` is `@stackra/*` and product-neutral by
  `.agents/rules/workspace-layout.md`; a Diagnostic Code names a wiring condition, not anyone's business
  value.

- **Within `@stackra/ir`:** `artifact/` and `definition-set/` hold types and import only `errors/`;
  `version/` imports nothing local; `lowering/` imports all three. No module in `lowering/` imports
  another member's runtime.

- **Within `@stackra/registry`:** `resolution/` imports `artifact` types only; `passes/` imports
  `resolution/` and the Catalogue; `ordering/` imports the Catalogue; `validation/` imports `passes/`
  and `ordering/`. `passes/` modules never import one another — each takes the Visibility Index as an
  argument, which is what makes criterion 8.4's "report one Diagnostic for each failing condition"
  structural rather than a matter of remembering not to return early.

## Components

### 1. The Diagnostic Catalogue — `@stackra/contracts/src/diagnostics/`

**Responsibility:** be the single table that assigns a Diagnostic Code to each condition, fixes that
code's ordered fields and message, marks it static or construction-time, and is the only place a
Diagnostic can be constructed.

**Location:** `packages/os/contracts/src/diagnostics/`, reached from the existing `.` entry point.

#### Why here, and what the alternatives lose

Assumption 3 of `requirements.md` records the constraint and hands the placement to this document. The
constraint is a dependency cap on each side:

| Component                     | May depend on, at run time                                      | Fixed by                       |
| ----------------------------- | --------------------------------------------------------------- | ------------------------------ |
| Host (`@stackra/application`) | `@stackra/container`, `@stackra/contracts`                      | spec 004, criterion 13.2       |
| Registry Package              | the definition vocabulary, the schema vocabulary, `@stackra/ir` | spec 011, criteria 12.5 + 12.7 |

The Catalogue must be reachable from both, so it must sit in the intersection: `@stackra/contracts` or
`@stackra/container`. Four alternatives were considered.

- **In the Registry Package.** The obvious home, and unavailable — this is exactly what Assumption 3
  forecloses. Reaching it would require widening spec 004 criterion 13.2 to admit `@stackra/registry`
  into the Application Package's runtime dependencies, which would make every consumer of a running
  application install a build-time validator. That is a change to spec 004, not to this document.
- **In `@stackra/container`.** Legal under both caps. Rejected because the container would then own a
  vocabulary half of whose rows describe conditions it never reports: `STACKRA_DI_SCOPE_IMPORT_CYCLE`
  is about a module graph, and modules are `@stackra/application`'s, not the container's. A member
  owning a table it does not use is a member nobody thinks to update.
- **A new member, `@stackra/diagnostics`.** ADR-0007's thirty-seven-member list has no such row, so it
  would need an ADR-0007 amendment; and both spec 004 criterion 13.2 and spec 011 criterion 12.5 would
  have to widen to admit it — two spec changes to avoid one. It would also spend a `packages/os/*`
  member on one table.
- **Two tables and a contract test comparing them.** The arrangement this design exists to avoid. It
  has two sources of truth, and the test can only compare what both sides choose to expose: change a
  field's position on one side and update the other side's table to match, and the test goes green
  while both reports changed. Worse, it fails _after_ the fact — at test time rather than at the point
  of writing the divergent code.
- **One neutral source generated into both members** with ADR-0023's marker and drift gate. This is the
  correct fallback and is strictly worse than the chosen answer only because it is more machinery: a
  generator, a `--check` mode, and a gate, to achieve what a shared import achieves for free once the
  table sits somewhere both may import. It is the design to fall back to **if and only if** a reviewer
  refuses a change to `@stackra/contracts`.

**`@stackra/contracts` wins on its own charter.** ADR-0007's row reads "Shared types, prefixed public
ids, the vocabulary every tier imports". A vocabulary two independently built components exchange is
the definition of what that member holds, and the Catalogue adds no runtime dependency to it — it is a
frozen object and a factory function over `Error`-free data.

#### Folder structure

```
packages/os/contracts/src/diagnostics/
├── __tests__/
│   ├── diagnostic-catalogue.test.ts       ← the Catalogue is total and internally consistent
│   └── report-diagnostic.test.ts          ← ordered fields, runtime membership guard
├── catalogue-row.interface.ts             ← the shape of one row
├── detectability.type.ts                  ← "static" | "construction"
├── diagnostic-catalogue.ts                ← DIAGNOSTIC_CATALOGUE — the one table
├── diagnostic-code.type.ts                ← DiagnosticCode = keyof typeof DIAGNOSTIC_CATALOGUE
├── diagnostic-field-value.type.ts         ← what a field may hold
├── diagnostic-fields.type.ts              ← DiagnosticFields<C>, a mapped type over the row's tuple
├── diagnostic.interface.ts                ← one report
├── report-diagnostic.ts                   ← the only construction site
├── unknown-diagnostic-code.error.ts       ← the runtime guard's rejection
└── index.ts                               ← named re-exports, per ADR-0010 rule 4
```

`packages/os/contracts/surface.json` gains one entry per symbol above that is published. That file is
the Approved Surface List `checkSurfaceManifest` holds the root barrel to, and it is the only member in
the repository that check covers — so adding a Diagnostic Code's _type_ to the public surface is a
reviewed act with a gate behind it, which is the review property Requirement 7 wants.

**Interface:**

```typescript
/** Whether a condition is determinable from structure alone, or only by constructing a Host. */
export type Detectability = "static" | "construction";

/** What one field of a Diagnostic may hold. Deliberately narrow: a Diagnostic is data, not an object graph. */
export type DiagnosticFieldValue = string | number | boolean | null | readonly string[];

/** One row of the Diagnostic Catalogue. */
export interface CatalogueRow {
  /** The field names a report of this code carries, in the order a report carries them. Criterion 7.2. */
  readonly fields: readonly string[];
  /** Criterion 7.3. `"static"` means the condition is a function of an IR Artifact alone. */
  readonly detectability: Detectability;
  /** The human-facing sentence a report carries in place of a call stack. Criterion 8.8. */
  readonly message: string;
}

/**
 * The single vocabulary the Registry Package and the Host both report against.
 *
 * @remarks
 * Invariant: this object is the type source, not a document about one. `DiagnosticCode` is its
 * `keyof` and `DiagnosticFields<C>` is a mapped type over `fields`, so a code absent from here
 * cannot be passed to `reportDiagnostic` and a field absent from a row cannot be supplied for it.
 * Adding a row is the only way to add a Diagnostic Code, and it is a change to this member's
 * reviewed public surface.
 */
export const DIAGNOSTIC_CATALOGUE = {/* … rows … */} as const satisfies Record<
  `STACKRA_DI_${string}`,
  CatalogueRow
>;

/** Every condition either validator may report. Criterion 7.1. */
export type DiagnosticCode = keyof typeof DIAGNOSTIC_CATALOGUE;

/** The fields a report of code `C` carries, keyed by the names that code's row lists. */
export type DiagnosticFields<C extends DiagnosticCode> = {
  readonly [K in (typeof DIAGNOSTIC_CATALOGUE)[C]["fields"][number]]: DiagnosticFieldValue;
};

/** One report of one failing condition. */
export interface Diagnostic<C extends DiagnosticCode = DiagnosticCode> {
  readonly code: C;
  /** The Catalogue's message for `code`. Never a call stack. Criterion 8.8. */
  readonly message: string;
  /** The field values in the Catalogue Row's order, derived here so no call site restates it. Criteria 7.2, 7.4, 7.5. */
  readonly orderedFields: readonly DiagnosticFieldValue[];
  /** The same values by name, for a caller that would otherwise index by position. */
  readonly fields: DiagnosticFields<C>;
}

/**
 * Construct a Diagnostic. The only construction site, in either validator.
 *
 * @param code - a Diagnostic Code; a string absent from the Catalogue is a compile error
 * @param fields - exactly the fields the Catalogue Row for `code` lists; a missing or extra key is a compile error
 * @returns a frozen Diagnostic whose `orderedFields` follow the Catalogue Row's order
 * @throws {UnknownDiagnosticCodeError} When `code` reaches this function at run time despite the
 * type, which happens only where a caller has widened to `string`. Criteria 7.7 and 7.8's last resort.
 */
export function reportDiagnostic<C extends DiagnosticCode>(
  code: C,
  fields: DiagnosticFields<C>,
): Diagnostic<C>;
```

**Behaviour.** `reportDiagnostic` reads the row, projects `fields` into `orderedFields` by walking
`row.fields` in order, freezes and returns. It never formats a message from the fields — the row's
message is the message, so a report's wording cannot depend on which component produced it.

**What fails loudly, and where.** This is the whole point of the component, so it is stated as a table
rather than left to be inferred.

| Someone does this                                                    | What fails                                                                                        | When                   |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------- |
| Reports a code from the registry without adding a Catalogue Row      | `reportDiagnostic`'s `C` does not match                                                           | `pnpm typecheck`       |
| Reports a code from the Host without adding a Catalogue Row          | the same                                                                                          | `pnpm typecheck`       |
| Supplies the wrong fields, or the right fields in the wrong shape    | `DiagnosticFields<C>` does not match                                                              | `pnpm typecheck`       |
| Changes a row's field order and updates only one caller              | nothing — and nothing needs to, because no call site states an order                              | not applicable         |
| Adds a row marked `"static"` with no registry implementation         | the Parity Suite's Catalogue-driven loop                                                          | `turbo run test`       |
| Adds a row marked `"static"` implemented only in the Host            | the Parity Suite's "registry reported nothing" leg. Criterion 7.9                                 | `turbo run test`       |
| Adds a row marked `"construction"` and reports it from the registry  | Property 16's assertion that a clean-but-for-construction set yields no Diagnostic. Criterion 7.6 | `turbo run test`       |
| Widens a `code` to `string` at a call site and passes an unknown one | `UnknownDiagnosticCodeError`                                                                      | run time, and its test |

**Failure modes:** none — the component reads a frozen literal and allocates one object.

#### The Catalogue's rows

Fourteen statically detectable conditions, and the construction-time conditions spec 004 owns. Every
row's `fields` tuple is exactly what its criterion requires the report to name; where a criterion is
`WHERE`-guarded on a Definition Origin, the origin field is **present and `null`** rather than absent,
so a row's field order is invariant across reports and criterion 7.2 stays a statement about the code
rather than about one report of it.

| Diagnostic Code                            | Fields, in order                                                                          | Detect.      | Criterion (011) | Host's, from spec 004 |
| ------------------------------------------ | ----------------------------------------------------------------------------------------- | ------------ | --------------- | --------------------- |
| `STACKRA_DI_DUPLICATE_REGISTRATION`        | `identity`, `registrationScope`, `firstKind`, `secondKind`, `firstOrigin`, `secondOrigin` | static       | 4.2, 4.3, 4.6   | 3.4 (re-expressed)    |
| `STACKRA_DI_GLOBAL_SHADOWED`               | `identity`, `globalScope`, `shadowingScope`                                               | static       | 4.5             | —                     |
| `STACKRA_DI_EMPTY_IDENTITY`                | `registrationScope`, `kind`                                                               | static       | 4.7             | —                     |
| `STACKRA_DI_UNREGISTERED_REFERENCE`        | `referrer`, `identity`, `referrerScope`, `origin`                                         | static       | 5.2             | 5.5                   |
| `STACKRA_DI_PRIVATE_REFERENCE`             | `referrerScope`, `identity`, `owningScope`, `origin`                                      | static       | 5.3             | 5.4                   |
| `STACKRA_DI_UNIMPORTED_SCOPE`              | `referrerScope`, `identity`, `origin`                                                     | static       | 5.4             | —                     |
| `STACKRA_DI_SELF_REFERENCE`                | `identity`, `position`, `origin`                                                          | static       | 5.7             | —                     |
| `STACKRA_DI_UNEXPORTED_EXPORT`             | `registrationScope`, `identity`                                                           | static       | 5.8             | —                     |
| `STACKRA_DI_UNKNOWN_BINDING_KIND`          | `identity`, `binding`, `published`                                                        | static       | 6.2             | —                     |
| `STACKRA_DI_UNKNOWN_SCOPE`                 | `identity`, `lifetime`, `published`                                                       | static       | 6.3             | —                     |
| `STACKRA_DI_LIFETIME_ESCAPE`               | `processIdentity`, `requestIdentity`, `position`, `origin`                                | static       | 6.4             | —                     |
| `STACKRA_DI_MISSING_INJECTION_LIST`        | `identity`, `origin`                                                                      | static       | 6.6             | —                     |
| `STACKRA_DI_PROVIDER_CYCLE`                | `chain`                                                                                   | static       | 8.1             | 6.4                   |
| `STACKRA_DI_SCOPE_IMPORT_CYCLE`            | `chain`                                                                                   | static       | 8.2             | 6.3                   |
| `STACKRA_DI_DEFERRED_REFERENCE_UNRESOLVED` | `identity`, `position`                                                                    | construction | —               | derived — see below   |
| `STACKRA_DI_MODULE_FACTORY_FAILED`         | `registrationScope`, `cause`                                                              | construction | —               | 7.4                   |
| `STACKRA_DI_LAZY_REFERENCE_UNREGISTERED`   | `registrationScope`, `identity`                                                           | construction | —               | 7.5                   |
| `STACKRA_DI_MODULE_NOT_FOUND`              | `registrationScope`                                                                       | construction | —               | 8.4                   |
| `STACKRA_DI_LIFECYCLE_HOOK_FAILED`         | `identity`, `hook`, `cause`                                                               | construction | —               | 4.2, 4.6              |

Three things about this table need saying rather than leaving to be read off.

**The construction-time half is spec 004's to complete, not this design's to fix.** Criterion 7.1 makes
the Catalogue assign a code to each condition the Host reports at construction, and this design
discharges that by making the Catalogue the only construction site — a Host condition without a row
cannot be reported at all. The five rows above are seeded from spec 004 Requirements 4, 7 and 8 as
amended by ADR-0039, and spec 004's implementation adds any it finds missing. This is Open Question 6.

**`STACKRA_DI_DEFERRED_REFERENCE_UNRESOLVED` is the row the `inject` reshape creates.** An entry whose
`token` is `null` names no Definition Identity, so no static check can decide whether it will resolve;
only the Host, reading the implementation half's thunk at construction, can. It is the cleanest
instance of the jurisdiction rule in the whole Catalogue and it is why the rule is worth having: the
registry is silent about it not because it was overlooked but because the information is not in the
artifact.

**No keyed-binding rows appear, deliberately.** ADR-0038's Consequences say "a configured-but-
unregistered key becomes … a statically detectable one. The registry gets a job it could not otherwise
do", and spec 013 Requirements 4.1 and 4.2 assign those rejections to the Host. Requirement 6 of _this_
document enumerates provider validation and does not include them, and adding them here would be
adding a requirement rather than designing for one. The IR represents the Key Table so that spec 013
can add `STACKRA_DI_UNREGISTERED_DRIVER` and `STACKRA_DI_ABSENT_DEFAULT_KEY` as rows without touching
either member's shape. Open Question 7.

### 2. `@stackra/ir` — the representation

**Responsibility:** fix what an IR Artifact contains, stamp and gate its version, refuse anything that
runs, and lower a Definition Set into one deterministically.

**Location:** `packages/os/ir`, published as `@stackra/ir`, tier `lib`, platform archetype — it
describes, it does not execute a definition produced elsewhere, so question 9 of
`apps/academorix/docs/src/standards/package-archetypes.mdx`'s procedure selects **platform** and there is no
`presentation/`.

**Folder structure:**

```
packages/os/ir/
├── AGENTS.md
├── CHANGELOG.md
├── LICENSE
├── README.md
├── package.json
├── tsconfig.json
├── turbo.jsonc                                  ← tags: ["tier:lib"]
├── vitest.config.ts
├── reference.artifact.json                      ← the committed Reference Artifact, criterion 2.8
├── src/
│   ├── artifact/                                ← types only; the shape of the thing
│   │   ├── __tests__/ir-entry.test-d.ts         ← the union is exhaustive over Binding Kind
│   │   ├── ir-artifact.interface.ts
│   │   ├── ir-entry.type.ts                     ← the discriminated union
│   │   ├── ir-value-entry.interface.ts
│   │   ├── ir-class-entry.interface.ts
│   │   ├── ir-factory-entry.interface.ts
│   │   ├── ir-alias-entry.interface.ts
│   │   ├── ir-keyed-entry.interface.ts
│   │   ├── ir-key-entry.interface.ts
│   │   ├── ir-definition-entry.interface.ts
│   │   ├── ir-reference.interface.ts
│   │   ├── ir-scope.interface.ts
│   │   ├── ir-import.interface.ts
│   │   ├── ir-origin.interface.ts
│   │   ├── ir-data.type.ts
│   │   └── index.ts
│   ├── definition-set/                          ← the input side; declared here, not imported
│   │   ├── definition-set.interface.ts
│   │   ├── definition-record.interface.ts
│   │   ├── registration-scope-record.interface.ts
│   │   ├── definition-set-validator.interface.ts  ← the port criteria 9.3/9.4 need
│   │   └── index.ts
│   ├── version/
│   │   ├── __tests__/
│   │   │   ├── ir-version.test.ts
│   │   │   └── reference-artifact.test.ts       ← criterion 2.8's drift gate
│   │   ├── ir-version.ts                        ← IR_VERSION
│   │   ├── supported-versions.ts                ← SUPPORTED_VERSIONS
│   │   └── index.ts
│   ├── lowering/
│   │   ├── __tests__/
│   │   │   ├── lower.test.ts
│   │   │   ├── read.test.ts
│   │   │   ├── produce.test.ts
│   │   │   ├── assert-representable.test.ts
│   │   │   └── canonical-order.test.ts
│   │   ├── lower.ts
│   │   ├── read.ts
│   │   ├── produce.ts
│   │   ├── assert-representable.ts
│   │   ├── canonical-order.ts
│   │   ├── write-ledger.ts                      ← criterion 3.7
│   │   └── index.ts
│   ├── errors/
│   │   ├── ir-error.class.ts
│   │   ├── unrepresentable-field.error.ts
│   │   ├── missing-ir-version.error.ts
│   │   ├── ir-version-too-old.error.ts
│   │   ├── ir-version-too-new.error.ts
│   │   ├── unstable-identity.error.ts
│   │   ├── invalid-artifact.error.ts
│   │   └── index.ts
│   └── index.ts                                 ← public barrel, named re-exports only
└── tests/
    ├── contract/
    │   ├── manifest.test.ts                     ← criteria 9.6, 12.5, 12.6
    │   └── definition-record.test-d.ts          ← DefinitionStructure stays assignable
    ├── fixtures/
    └── helpers/
```

One export subpath, `"."` — matching `@stackra/contracts`'s realised manifest. There is no runtime
matrix here: every symbol is `Runtime: isomorphic`, so a second subpath would divide nothing.

#### The concrete shape of an IR Artifact

```typescript
/** The whole artifact. Frozen, plain data, and already a Serializable Representation. */
export interface IrArtifact {
  /** The IR Version the writing build published. Criteria 2.1, 2.2. */
  readonly irVersion: number;
  /** Every Registration Scope, in Canonical Order by `name`. */
  readonly scopes: readonly IrScope[];
  /** Every IR Entry, in Canonical Order by `identity` then `registrationScope`. Criterion 3.4. */
  readonly entries: readonly IrEntry[];
}

/** A Registration Scope as the artifact records it. */
export interface IrScope {
  readonly name: string;
  /** Declared imports, in Canonical Order by `scope`. */
  readonly imports: readonly IrImport[];
  /** The Export Set, as Definition Identity strings, in Canonical Order. */
  readonly exports: readonly string[];
  /** A Global Registration Scope's Export Set is referenceable without an import. */
  readonly global: boolean;
  /** Identities this scope declares as requiring an Injection List. Criterion 6.6; see Open Question 5. */
  readonly requiresInjection: readonly string[];
  readonly origin: IrOrigin | null;
}

/** One declared import edge. `deferred` is spec 004 criterion 6.1's marking. */
export interface IrImport {
  readonly scope: string;
  readonly deferred: boolean;
}

/** Where a Definition was declared. Supplied by the producer, never derived. Assumption 9. */
export interface IrOrigin {
  readonly member: string;
  readonly path: string;
}

/**
 * One entry of an Injection List.
 *
 * @remarks
 * This mirrors spec 002's reshaped `DefinitionStructure["inject"]` element exactly, and the mirroring
 * is deliberate: the IR records the structural half rather than re-encoding it. `token: null` is a
 * deferred reference whose identity is not knowable at definition time — it names no Definition, so
 * no static check can resolve it, and the registry is silent about it by jurisdiction rather than by
 * oversight. `optional: true` makes an unresolvable reference legal.
 */
export interface IrReference {
  readonly token: string | null;
  readonly optional: boolean;
}

/** Any value a structural field may hold: the closure criterion 1.1 constrains. */
export type IrData =
  string | number | boolean | null | readonly IrData[] | { readonly [key: string]: IrData };
```

The entries are a discriminated union over Binding Kind, not one wide record with optional fields.
That is what lets criterion 1.3 be _exactly_ true — a value binding's entry has no `inject` key at all,
rather than an empty array it never declared — and it is what keeps the union open to a sixth binding
kind without every existing entry gaining a field.

```typescript
interface IrEntryBase {
  /** Criterion 1.2's Definition Identity; for a Provider Definition, the Token Identity. */
  readonly identity: string;
  /** Criterion 1.4's Definition Kind: the `define*` verb's own name, e.g. `"defineFactory"`. */
  readonly kind: string;
  /** Criterion 1.5's Registration Scope name. */
  readonly registrationScope: string;
  /** Criterion 1.6's Definition Origin, or `null` where the producer supplied none. */
  readonly origin: IrOrigin | null;
}

/** A binding with a lifetime. Every Provider Definition entry carries these two. */
interface IrProviderEntryBase extends IrEntryBase {
  /** The numeric `Scope` value the contracts vocabulary assigns. Spec 002 criterion 4.3. */
  readonly lifetime: number;
  /** Whether a request-lifetime binding survives its request. Spec 002's `durable`. */
  readonly durable: boolean;
}

/** `defineValue`. Criterion 1.3: identity, kind and scope — and deliberately not the value. */
export interface IrValueEntry extends IrProviderEntryBase {
  readonly binding: "value";
}

/** `defineClass`. The class reference itself is criterion 1.8's rejection, not a field. */
export interface IrClassEntry extends IrProviderEntryBase {
  readonly binding: "class";
  readonly inject: readonly IrReference[];
}

/** `defineFactory`. The factory function is criterion 1.7's rejection, not a field. */
export interface IrFactoryEntry extends IrProviderEntryBase {
  readonly binding: "factory";
  readonly inject: readonly IrReference[];
}

/** An alias binding: spec 002's `aliasOf`, recorded as a Reference. */
export interface IrAliasEntry extends IrProviderEntryBase {
  readonly binding: "alias";
  readonly aliasOf: string;
}

/** `defineKeyed`, ADR-0038. The Key Table is structure, so it is here in full. */
export interface IrKeyedEntry extends IrProviderEntryBase {
  readonly binding: "keyed";
  /** The Key a request supplying no Key selects. */
  readonly defaultKey: string;
  /** The Key Table, in Canonical Order by `key`. Spec 013's Key List is `keys.map(k => k.key)`. */
  readonly keys: readonly IrKeyEntry[];
}

/** One Key Entry: which driver answers this key, and that key's configuration. */
export interface IrKeyEntry {
  readonly key: string;
  /** The driver's Definition Identity. A Reference for every check in Requirement 5. */
  readonly driver: string;
  /** Spec 013's Driver Configuration — serializable structure, or `null` where a Key records none. */
  readonly configuration: IrData | null;
}

/**
 * A value from ADR-0037's definition family rather than its DI family — `defineSchema`,
 * `defineEvent`, a configuration declaration. It has no implementation half at all, so its whole
 * content is payload, and the IR does not interpret it.
 */
export interface IrDefinitionEntry extends IrEntryBase {
  readonly binding: "definition";
  readonly payload: IrData;
}

/** Criterion 1.1's closure, one entry per Binding Kind. */
export type IrEntry =
  IrValueEntry | IrClassEntry | IrFactoryEntry | IrAliasEntry | IrKeyedEntry | IrDefinitionEntry;
```

#### Worked example — one artifact, five bindings, two scopes

A logging module registering a keyed driver set, a database module keeping its connection private, and
one schema declaration. The producer supplied origins for two definitions and not for the others.

```json
{
  "irVersion": 1,
  "scopes": [
    {
      "name": "DatabaseModule",
      "imports": [],
      "exports": ["DatabaseGateway"],
      "global": false,
      "requiresInjection": [],
      "origin": { "member": "@figentra/identity", "path": "src/infrastructure/database.module.ts" }
    },
    {
      "name": "LoggingModule",
      "imports": [{ "scope": "DatabaseModule", "deferred": false }],
      "exports": ["Logger"],
      "global": true,
      "requiresInjection": [],
      "origin": null
    }
  ],
  "entries": [
    {
      "binding": "class",
      "identity": "DatabaseGateway",
      "kind": "defineClass",
      "registrationScope": "DatabaseModule",
      "lifetime": 0,
      "durable": false,
      "inject": [
        { "token": "DatabasePool", "optional": false },
        { "token": "RetryPolicy", "optional": true },
        { "token": null, "optional": false }
      ],
      "origin": { "member": "@figentra/identity", "path": "src/infrastructure/database.gateway.ts" }
    },
    {
      "binding": "factory",
      "identity": "DatabasePool",
      "kind": "defineFactory",
      "registrationScope": "DatabaseModule",
      "lifetime": 0,
      "durable": false,
      "inject": [{ "token": "DatabaseUrl", "optional": false }],
      "origin": null
    },
    {
      "binding": "definition",
      "identity": "AuditEvent",
      "kind": "defineSchema",
      "registrationScope": "LoggingModule",
      "payload": {
        "identity": "AuditEvent",
        "base": null,
        "fields": [{ "name": "actor", "type": "string", "optional": false }]
      },
      "origin": null
    },
    {
      "binding": "keyed",
      "identity": "Logger",
      "kind": "defineKeyed",
      "registrationScope": "LoggingModule",
      "lifetime": 0,
      "durable": false,
      "defaultKey": "console",
      "keys": [
        { "key": "console", "driver": "ConsoleLogDriver", "configuration": null },
        {
          "key": "file",
          "driver": "FileLogDriver",
          "configuration": { "path": "/var/log/app.log" }
        }
      ],
      "origin": null
    },
    {
      "binding": "value",
      "identity": "DatabaseUrl",
      "kind": "defineValue",
      "registrationScope": "DatabaseModule",
      "lifetime": 0,
      "durable": false,
      "origin": null
    }
  ]
}
```

Five things in that document are the design, not the example.

**`DatabaseUrl`'s entry carries no value.** It is a connection string, and criterion 1.9 is why it is
absent rather than redacted: the IR has no concept of a secret and needs none, because the ready value
of a value binding is never written at all. That is also the whole of this spec's answer to
`.agents/rules/secrets.md` — an artifact cannot leak a credential it has no field for.

**`DatabaseGateway`'s third inject entry has `token: null`.** It is a deferred reference. The registry
resolves the first two and is silent about the third; the Host resolves it at construction, and
reports `STACKRA_DI_DEFERRED_REFERENCE_UNRESOLVED` if it cannot.

**Its second entry has `optional: true`.** `RetryPolicy` is registered nowhere in this artifact, and
that is legal — see the note under the Reference Pass.

**`entries` is ordered `AuditEvent`, `DatabaseGateway`, `DatabasePool`, `DatabaseUrl`, `Logger`** — by
code-unit comparison on `identity`, not by declaration order and not by locale. Two writes of the same
Definition Set produce that order on both, on any machine. Criteria 3.4 and 3.5.

**The `keys` array is sorted by `key`, so `console` precedes `file`.** Spec 013's Key List — the
ascending list a refused-key diagnostic names — is that array's `key` projection, computed rather than
stored, so a Key List and a Key Table cannot disagree.

#### The input side, and the port

```typescript
/** What the IR Package needs to know about one Definition. Any Provider Definition satisfies it. */
export interface DefinitionRecord {
  readonly identity: string;
  readonly kind: string;
  readonly registrationScope: string;
  readonly origin?: IrOrigin;
  /** The Structural Half, field by field. The IR reads this and nothing else. */
  readonly structure: Readonly<Record<string, unknown>>;
}

/** One validation run's worth of input. Criterion 4.1's "records for each Definition". */
export interface DefinitionSet {
  readonly definitions: readonly DefinitionRecord[];
  readonly scopes: readonly RegistrationScopeRecord[];
}

/**
 * The obligation the Registry Package satisfies, declared here so Gated Production can consult a
 * validator the IR Package does not depend on. Criteria 9.3, 9.4 and 9.6 together permit no other
 * shape: the first two put the gate in the IR Package, and the third forbids it importing the gate.
 */
export interface DefinitionSetValidator {
  (artifact: IrArtifact): readonly Diagnostic[];
}
```

#### Operations

```typescript
/** The IR Version this build publishes. A single integer. Assumption 7. */
export const IR_VERSION = 1;

/** The inclusive range this build accepts on read. `maximum` always equals `IR_VERSION`. */
export const SUPPORTED_VERSIONS: { readonly minimum: number; readonly maximum: number };

/**
 * Lower a Definition Set into an IR Artifact. Judges no coherence — that is the registry's job.
 *
 * @param set - the definitions and registration scopes for one run
 * @returns a frozen IR Artifact in Canonical Order, stamped with `IR_VERSION`
 * @throws {UnrepresentableFieldError} When any structural field's closure holds a function, a class,
 * a symbol, a host object, or the ready value of a value binding. Criteria 1.7–1.10.
 * @throws {UnstableIdentityError} When a second lowering of the same Definition Set assigns a
 * Definition a different Definition Identity than the first did. Criterion 3.7.
 */
export function lower(set: DefinitionSet): IrArtifact;

/**
 * Read an artifact back, gating on its recorded IR Version.
 *
 * @param value - a parsed Serializable Representation, from `JSON.parse` or any other reader
 * @returns the IR Artifact's entries and scopes, re-validated rather than trusted
 * @throws {MissingIrVersionError} When no IR Version is recorded. Criterion 2.6.
 * @throws {IrVersionTooOldError} Naming the recorded version and `SUPPORTED_VERSIONS.minimum`. Criterion 2.4.
 * @throws {IrVersionTooNewError} Naming the recorded version and `SUPPORTED_VERSIONS.maximum`. Criterion 2.5.
 * @throws {InvalidArtifactError} When a key is absent or of the wrong type at a named path.
 */
export function read(value: unknown): IrArtifact;

/**
 * Lower, submit to a validator, and write only on a clean verdict. Criteria 9.3 and 9.4.
 *
 * @param set - the definitions and registration scopes for one run
 * @param validate - the Registry Package's `validate`, supplied by the caller
 * @returns `{ ok: true, artifact }` on an empty verdict, `{ ok: false, diagnostics }` otherwise
 * @throws {UnrepresentableFieldError} From the lowering, before any validation is attempted
 */
export function produce(
  set: DefinitionSet,
  validate: DefinitionSetValidator,
): { ok: true; artifact: IrArtifact } | { ok: false; diagnostics: readonly Diagnostic[] };
```

**Behaviour of `lower`:**

```
function lower(set):
    for each definition in set.definitions:
        for each field name and value in definition.structure:
            assertRepresentable(value, definition.identity, field name)
        entry = project(definition)          # per Binding Kind; the union above
        ledger.recordOrCompare(definition, entry.identity)   # criterion 3.7
    scopes = set.scopes mapped, each with imports, exports and requiresInjection in Canonical Order
    entries = entries sorted by (identity, registrationScope), code-unit comparison
    return frozen { irVersion: IR_VERSION, scopes, entries }
```

`assertRepresentable` walks a value's transitive closure and rejects on `typeof === "function"` — which
catches both a factory and a class reference, and distinguishes them by the field name it reports — on
`typeof === "symbol"`, on any object whose prototype is neither `Object.prototype` nor `null` and which
is not an array (a `Date`, a `Map`, a `URL`, a Node `Buffer` — criterion 1.10's host objects), and on a
self-referential cycle. It is written over `unknown` rather than over an enumerated field list, so it
keeps working when the structural half grows — which, per the research summary, it is doing from two
directions at once. Criterion 1.9's separate case is handled before the walk: the projection for
`binding: "value"` copies four keys and never reaches the value, and the walk then runs over what was
copied, so a ready value is rejected by _not being projected_ and reported when it is nevertheless
offered under a field name a value entry does not have.

**The Write Ledger** is a `WeakMap<DefinitionRecord, string>` scoped to one `DefinitionSet` object,
consulted only when the same `DefinitionSet` is lowered twice within one process. Criterion 3.7 asks
for exactly that comparison and no more; a ledger keyed on anything longer-lived would be a cache, and
a cache is a second source of truth.

**Failure modes:** `lower` and `read` are pure and total but for their thrown rejections; neither
touches the filesystem, the network or the clock. `produce` is as reliable as the validator it is
handed — it catches nothing, so a validator that throws propagates, which is correct: a validator that
throws is a defect in the validator, not a verdict about the Definition Set.

#### Versioning: what bumps, what breaks, and what a reader does

An IR Version is a single integer (Assumption 7, adopted). `IR_VERSION` is the version the current
build publishes; `SUPPORTED_VERSIONS` is `{ minimum, maximum }`, and `maximum` always equals
`IR_VERSION`. Today both are `1`.

**Every shape change bumps `IR_VERSION`.** Criterion 2.7 requires it for a removal, a rename or a
change of meaning, and Assumption 7 extends it to an addition as well, which is deliberately coarse.
The interesting number is therefore not `maximum` but **`minimum`, which is the compatibility
statement**: a change is compatible exactly when a reader at the new version can read an artifact
written at an older one _without inventing a value_, and that is exactly when `minimum` does not move.

| Change to the IR Entry shape                                  | `maximum` | `minimum` | Older artifacts |
| ------------------------------------------------------------- | --------- | --------- | --------------- |
| A field is added whose absence has a defined meaning          | bumps     | unchanged | still read      |
| A field is added whose absence has no defined meaning         | bumps     | bumps     | refused         |
| A field is removed                                            | bumps     | bumps     | refused         |
| A field is renamed                                            | bumps     | bumps     | refused         |
| A field's meaning changes                                     | bumps     | bumps     | refused         |
| A field's type is reshaped so an old value is not a new value | bumps     | bumps     | refused         |
| A new Binding Kind is added to the union                      | bumps     | unchanged | still read      |

**The worked case, because one is available rather than hypothetical.** Spec 002 has just reshaped
`DefinitionStructure["inject"]` from `readonly string[]` to
`readonly { token: string | null; optional: boolean }[]`. Suppose an artifact had already been written
under a version whose `inject` held strings. Is that reshape compatible?

It is not, and the rule says so without needing a judgement call. Reading `["A", "B"]` as the new shape
requires deciding what `optional` is for each entry — and while `false` is the obvious choice, _obvious_
is not _recorded_. A reader that supplies it is inventing a value the writer never wrote, and an
artifact whose `optional` flags were invented by the reader is one where criterion 5.2's verdict
depends on which build read the file. So the reshape moves `minimum` to the new version and every older
artifact is refused, naming both numbers. Contrast the addition of `IrEntry`'s `durable` field: `false`
is not an invention but the recorded default the contracts vocabulary already assigns, so absence has a
defined meaning and `minimum` stays.

That is also why this design does **not** build a migration. `requirements.md`'s Out-of-scope section
excludes one, and the rule above shows what a migration would have to be: a per-version function
supplying the values the older writer did not write. There is nothing to supply until a second version
exists and a real artifact is stranded by it, and building the mechanism first would be building the
one thing whose correctness cannot be tested.

**`SUPPORTED_VERSIONS.minimum` is the only place compatibility is stated**, so a shape change that
forgets to move it is a shape change that silently accepts an unreadable artifact. The guard is
`packages/os/ir/src/version/__tests__/reference-artifact.test.ts`: it reads the committed
`reference.artifact.json`, asserts `artifact.irVersion === IR_VERSION`, and asserts that `read()`
accepts it. Criterion 2.8 asks for the first assertion and names both numbers on failure; the second is
what catches a shape change that bumped the constant and forgot the file. Because the Reference
Artifact is committed and regenerated by the same `lower` the tests exercise, its diff in review is the
human-readable statement of what the shape change actually did — the ADR-0023 property, borrowed.

#### What an IR Artifact deliberately cannot express, and why that is the feature

Requirement 3 asks for an artifact readable without the program that produced it. The interesting half
of that guarantee is negative, and the negative half is enforced at the moment of writing rather than
at the moment of reading.

| Not representable                                   | Rejected by    | Criterion | What it would cost to allow                                                                              |
| --------------------------------------------------- | -------------- | --------- | -------------------------------------------------------------------------------------------------------- |
| A factory function, a disposer, a lifecycle hook    | the walk       | 1.7       | A reader would have to link the producing member and evaluate it — criterion 3.1 and 3.2 lost together.  |
| A class reference                                   | the walk       | 1.8       | The same, plus the artifact would carry a value whose identity is the minified name of the day.          |
| The ready value of a value binding                  | the projection | 1.9       | Every credential, connection string and API key bound with `defineValue` would land in a committed file. |
| A symbol, a `Date`, a `Map`, a `URL`, a `Buffer`    | the walk       | 1.10      | `JSON.stringify` would round-trip them to something else, so criterion 3.6 would quietly stop holding.   |
| A module declaration produced by calling a function | not projected  | 3.2       | Lowering would execute the program it is describing, which is the thing this member exists not to do.    |

Three consequences are worth stating because each is a property a downstream consumer gets to rely on.

**An IR Artifact is safe to commit and to read in a diff.** `requirements.md`'s Intake makes exactly
this argument for the risk class — "the structural/implementation split this spec inherits from ADR-0009
decision 4 is what keeps a literal value — including a value that happens to be a credential — out of
the artifact in the first place." This design makes it structural rather than conventional: there is no
field for a value binding's value, so there is no path by which one arrives.

**A compiler reading an artifact cannot be asked to execute anything.** Spec 012 criterion 2.6 rejects a
Compilation Run whose Definition Set carries an Implementation Half member. Because an IR Artifact has
no field that could hold one, the compiler's version of that check is a type, not a scan.

**The prohibition is not "no data" — it is "no value the Implementation Half holds".** Spec 013's Driver
Configuration and spec 010's Field defaults are arbitrary serializable data recorded in the _structural_
half, and both are represented in full. The discriminator is never the value's shape but where the
producing verb put it, which is the only discriminator that survives the structural half continuing to
grow. A design that had reasoned "the IR holds no data" would have had to be rewritten twice already.

### 3. `@stackra/registry` — the judgement

**Responsibility:** decide, from an IR Artifact alone, every condition that is decidable from an IR
Artifact alone, and report each one in the Catalogue's vocabulary.

**Location:** `packages/os/registry`, published as `@stackra/registry`, tier `lib`, platform archetype —
it judges a definition, it does not execute one, so question 9 selects platform and there is no
`presentation/`.

**Folder structure:**

```
packages/os/registry/
├── AGENTS.md · CHANGELOG.md · LICENSE · README.md
├── package.json · tsconfig.json · turbo.jsonc · vitest.config.ts
├── src/
│   ├── resolution/
│   │   ├── __tests__/{visibility-index,scope-closure}.test.ts
│   │   ├── visibility-index.ts               ← scope name → identities it may reference
│   │   ├── scope-closure.ts                  ← transitive imports, plus every global scope
│   │   ├── visibility-index.interface.ts
│   │   └── index.ts
│   ├── passes/
│   │   ├── __tests__/{duplicate,reference,provider,cycle}-pass.test.ts
│   │   ├── duplicate-pass.ts                 ← Requirement 4
│   │   ├── reference-pass.ts                 ← Requirement 5
│   │   ├── provider-pass.ts                  ← Requirement 6
│   │   ├── cycle-pass.ts                     ← Requirement 8, criteria 8.1–8.3
│   │   └── index.ts
│   ├── ordering/
│   │   ├── __tests__/compare-diagnostics.test.ts
│   │   ├── compare-diagnostics.ts            ← criterion 8.5, made total
│   │   └── index.ts
│   ├── validation/
│   │   ├── __tests__/{validate,validate-definition-set}.test.ts
│   │   ├── validate.ts                       ← validate(artifact)
│   │   ├── validate-definition-set.ts        ← = validate(lower(set))
│   │   └── index.ts
│   └── index.ts
└── tests/
    ├── contract/
    │   ├── parity.test.ts                    ← criteria 7.9, 11.4–11.8, 11.11
    │   ├── verdict-identity.test.ts          ← criteria 9.1, 11.9
    │   └── manifest.test.ts                  ← criteria 9.5, 12.7
    ├── fixtures/parity-corpus.ts             ← the Parity Corpus, keyed by Diagnostic Code
    └── helpers/
```

**Interface:**

```typescript
/**
 * Validate an IR Artifact. The only validator; every other entry point is defined in terms of it.
 *
 * @param artifact - an IR Artifact, from `lower` or from `read`
 * @returns every Diagnostic the artifact holds, in Canonical Order; an empty array for a clean one
 */
export function validate(artifact: IrArtifact): readonly Diagnostic[];

/**
 * Validate a Definition Set.
 *
 * @remarks
 * Defined as `validate(lower(set))` and implemented as exactly that one line. Criterion 9.1 requires
 * the verdict on a Definition Set to equal the verdict on the artifact written from it; a second
 * implementation over the Definition Set would make that a claim to be tested, and this makes it an
 * identity. The lowering is the only thing standing between the two, and Property 3 pins the lowering.
 *
 * @param set - the definitions and registration scopes for one run
 * @returns the same Diagnostics, in the same order, `validate` returns for `lower(set)`
 * @throws {UnrepresentableFieldError} From the lowering, before any judgement is passed
 */
export function validateDefinitionSet(set: DefinitionSet): readonly Diagnostic[];
```

**Behaviour.** One run builds the Visibility Index once, then runs four passes in a fixed order, each
appending to one list. No pass short-circuits another and no pass reads another's output, which is what
makes criterion 8.4 — one Diagnostic per failing condition, not the first one — a property of the
structure rather than a rule to remember.

```
function validate(artifact):
    index = buildVisibilityIndex(artifact.scopes, artifact.entries)
    diagnostics = []
    diagnostics += duplicatePass(artifact, index)
    diagnostics += referencePass(artifact, index)
    diagnostics += providerPass(artifact, index)
    diagnostics += cyclePass(artifact, index)
    return diagnostics sorted by compareDiagnostics
```

#### The Visibility Index

Built once, in three steps, each deterministic.

```
function buildVisibilityIndex(scopes, entries):
    registered = map from scope name to the identities entries register there
    globalExports = union of s.exports for every s where s.global
    for each scope s, in ascending name order:
        closure = scopeClosure(s, scopes)         # s, its transitive declared imports, and every global scope
        visible = registered[s.name]
        for each imported scope t in closure, t != s:
            visible += t.exports                  # an Export Set, not a registration set — criterion 5.3
        visible += globalExports                  # criterion 5.5
        index[s.name] = { visible, closure, registered: registered[s.name] }
    return index
```

Two details decide several criteria at once. The index records the _Export Set_ of an imported scope
rather than its registrations, so criterion 5.3 — a reference to something registered but not exported —
falls out of a set difference rather than needing its own traversal. And `scopeClosure` walks declared
imports transitively, so criterion 5.4's "neither imports nor reaches through a declared import" is one
membership test.

#### The registry's three named jobs, and the four checks

ADR-0007's row gives the registry "duplicate/reference/provider validation" and defines the third
nowhere. `requirements.md` Assumption 2 proposes four checks for it and invites a reviewer to drop the
fourth. **This design keeps all four.** Cycle reporting is a fourth pass rather than a fourth job,
because a cycle is reported over two different graphs (Requirement 8) and belongs to neither the
reference job nor the provider job cleanly.

| Job       | Pass             | Checks                                                                                                                                                                     | Criteria          |
| --------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| Duplicate | `duplicate-pass` | two registrations of one identity in one scope; a global Export Set shadowed; an empty identity                                                                            | 4.1–4.7           |
| Reference | `reference-pass` | the referent exists; the referent is exported; the owning scope is reachable; a self-reference; an exported identity nothing registers                                     | 5.1–5.5, 5.7, 5.8 |
| Provider  | `provider-pass`  | **(1)** Binding Kind in the published set · **(2)** Scope in the published set · **(3)** every Injection List entry resolves under visibility · **(4)** no Lifetime Escape | 6.1–6.7           |
| —         | `cycle-pass`     | a provider-reference cycle; a scope-import cycle; deferral tolerance                                                                                                       | 8.1–8.3, 5.6      |

**Assumption 2 discharged: the Lifetime Escape stays, and the argument is not the one the assumption
anticipated.** The assumption offers it as "the only one of the four whose failure mode is a correctness
bug rather than an impossibility" and expects a reviewer might therefore drop it. That reading
undersells it. Checks (1), (2) and (3) are all conditions the Host _also_ determines at construction —
under ADR-0039, `defineApplication` walks the module graph and rejects — so if the registry did only
those three, it would be an earlier copy of the Host and nothing more. Check (4) is the one condition in
Requirement 6 that the Host, as ADR-0039 Decision 2 now defines it, **cannot** determine at
construction: construction performs no side effect, so no instance exists, so a process-lifetime
provider capturing a request-lifetime one is discovered when the first request resolves, in production,
if ever. Dropping the fourth check would leave the registry with no condition it is the only component
to catch, which is the strongest argument available for the registry existing at all.

Two refinements the design makes, both flagged rather than smuggled:

- **The check is transitive, not adjacent.** Criterion 6.4 names "a Provider Descriptor at the Process
  Lifetime holding an Injection List entry that resolves to a Provider Descriptor at the Request
  Lifetime". A process-lifetime provider that injects a _transient_ which injects a request-lifetime one
  captures request state just as surely. The pass therefore computes, for each process-lifetime entry,
  the set of entries reachable through resolvable Injection List entries, and reports the _first_ hop at
  which a request-lifetime entry is reached — `position` naming the entry's position in the immediate
  Injection List, so the report points at the line the author can change. A strictly adjacent reading
  would pass a graph that escapes.
- **`Scope.TRANSIENT` is not an escape target.** The glossary calls `REQUEST` the shortest lifetime, and
  a transient's lifetime is whatever its holder's is, so a process-lifetime provider holding a transient
  pins it rather than escaping a scope, and no request-bound state crosses a request boundary. Open
  Question 8 records this, because a reader could reasonably read "the shortest" as naming `TRANSIENT`.

#### The Reference Pass and the reshaped `inject`

The `inject` reshape changes three verdicts, and each change is a consequence of the new shape rather
than a decision this design took freely.

- **`optional: true` suppresses the unregistered-reference Diagnostic.** Criterion 5.2 as written has no
  exception, and a literal implementation would report a Diagnostic for every optional dependency an
  author deliberately left unbound — which is the entire purpose of marking one optional. The pass
  therefore reports `STACKRA_DI_UNREGISTERED_REFERENCE` only for `optional: false`. This is a
  refinement of a criterion written before the flag existed. Open Question 9.
- **`token: null` is resolved to nothing and reported as nothing.** It names no Definition Identity, so
  criteria 5.2, 5.3 and 5.4 — each of which quantifies over a _named_ identity — do not apply to it.
  Criterion 5.6's "resolve a Deferred Reference after the others" is satisfied trivially and
  observably: the pass makes two sweeps, the first over entries with a `token`, the second over those
  without, and the second is where the deferral is recorded as construction-time rather than static.
- **A deferred provider reference cannot close a static cycle**, because an edge with no destination is
  not an edge. Criterion 8.3's provider half is therefore satisfied by construction: the cycle pass
  builds its graph from resolvable references only, so a cycle broken by a deferral never appears, and
  the participating Definitions are reported as Satisfiable Providers because nothing reported them
  otherwise. Criterion 8.3 keeps its force on the _scope-import_ graph, where `IrImport.deferred` is a
  real marking on a real edge and the pass must actively exclude those edges before searching.

#### The Cycle Pass, and why its chains are deterministic

Both cycles are found by depth-first search over a graph whose adjacency lists are already in Canonical
Order, with roots visited in ascending identity order. A found cycle is reported as an Ordered Chain
beginning and ending with the same name — and **rotated so that it begins at its lexicographically
smallest member**. Without the rotation, the same cycle discovered from a different root yields a
different chain, and criterion 12.1's "the same Diagnostics in the same order on both validations"
would hold within a process while failing across two entry points into the same graph. The rotation
costs one scan and makes a chain a property of the cycle rather than of the search.

#### Diagnostic ordering

Criterion 8.5 orders Diagnostics by Definition Identity, which is not a total order — two Diagnostics
can concern one Definition, and a cycle Diagnostic concerns several. `compareDiagnostics` therefore
extends it: **by primary identity, then by Diagnostic Code, then by the `orderedFields` compared
element-wise as strings.** The extension is additive — any two Diagnostics with different identities
still order as criterion 8.5 says — and it is what makes criterion 12.1 checkable at all. A cycle
Diagnostic's primary identity is its chain's first element, which the rotation above has already made
canonical. Open Question 10.

**Failure modes:** `validate` is pure, total and hermetic. It opens no socket, reads no file and
consults no clock — criteria 12.2 and 12.3 — and the reason it can promise that is that its only input
is an object it was handed. There is no resolution step that could reach for a module, because every
reference is a string in the artifact and every lookup is against the Visibility Index built from that
same artifact.

### 4. The static/dynamic boundary

Spec 012 depends on this answer, so it is stated as a rule with a reason before it is stated as a table.

**The rule.** A condition is a Statically Detectable Condition **if and only if** its determination is a
function of an IR Artifact alone. Equivalently, and this is the form that makes it checkable: if and
only if determining it never requires calling a value recorded in an Implementation Half.

**Why the boundary is there and not somewhere else.** ADR-0009 decision 4 already drew one line through
this material — the structural half is serializable, the implementation half "is runtime-only and never
crosses into a compiled representation." A second line drawn anywhere else would mean two boundaries to
keep in agreement, and the space between them would be conditions that are in the artifact but not the
registry's, or the registry's but not in the artifact. Both are pathologies. The first is a condition a
compiler can see and nobody has judged; the second is a registry reaching for information the artifact
does not carry, which is a registry that has started executing the program.

Putting the validation line exactly on the serialization line yields a coincidence worth naming, and
Property 16 makes it falsifiable: **the registry's jurisdiction is the IR Artifact.** Anything the IR
can represent, the registry can judge; anything the IR cannot represent, only the Host can judge. That
is one sentence spec 012 can build on, and it is why `@stackra/compiler` needs no validation logic of
its own — criterion 2.3 of spec 012 says the compiler determines duplicate-identity, unresolved-reference
and provider-declaration defects "from the Validation Verdict alone", and this boundary is what makes
that safe rather than optimistic.

| Condition                                             | Determined by      | Why                                                                                      |
| ----------------------------------------------------- | ------------------ | ---------------------------------------------------------------------------------------- |
| Two registrations of one identity in one scope        | registry, and Host | `identity` and `registrationScope` are both in the artifact                              |
| A global Export Set shadowed by a later registration  | registry           | `global` and `exports` are in the artifact                                               |
| An empty Definition Identity                          | registry, and Host | a string comparison on a recorded field                                                  |
| A reference naming nothing registered                 | registry, and Host | the Visibility Index is built from the artifact                                          |
| A reference to a registered-but-unexported identity   | registry, and Host | `exports` is recorded per scope                                                          |
| A reference into an unreachable scope                 | registry, and Host | `imports` is recorded per scope                                                          |
| A self-reference                                      | registry           | identity equality within one entry                                                       |
| An Export Set naming nothing registered               | registry           | set difference over recorded fields                                                      |
| A Binding Kind or Scope outside the published set     | registry           | membership of a recorded value in a closed set                                           |
| A Lifetime Escape                                     | **registry alone** | the Host instantiates nothing at construction, so it has no instance to inspect          |
| A provider-reference cycle, undeferred                | registry, and Host | the edges are recorded `inject` entries with a `token`                                   |
| A scope-import cycle, undeferred                      | registry, and Host | the edges are recorded `imports` entries                                                 |
| Whether a deferred reference (`token: null`) resolves | **Host alone**     | the identity is in the implementation half's thunk, which the artifact cannot hold       |
| Whether a module-producing function succeeds          | **Host alone**     | the function is an Implementation Half value; calling it is the determination            |
| Whether a lazily loaded module's references resolve   | **Host alone**     | the Definition Set the registry saw did not contain that module                          |
| Whether a lifecycle hook throws                       | **Host alone**     | the hook runs in `start()`, which ADR-0039 Decision 2 puts after construction            |
| Whether a keyed resolution request names a known Key  | **Host alone**     | the Key arrives at request time — though a _configured_ Key is static, spec 013's to add |

**The three rows that read "registry alone" or "Host alone" are the whole content of the boundary.** The
rest is a duplication the design accepts deliberately: for every condition both determine, criterion 7.9
and the Parity Suite require them to report identically, which is what Requirement 7 is for. The
duplication is not waste — it is the same analysis reached by two components at two moments, and the
value is that the Consumer Author who hits it twice sees one problem.

## Data Model

Nothing here is persisted. The model is the shape of the value `lower` returns, given in full in the
IR Package's component section above, plus one committed file.

```mermaid
erDiagram
    IR_ARTIFACT ||--o{ IR_SCOPE : "records"
    IR_ARTIFACT ||--o{ IR_ENTRY : "records"
    IR_SCOPE ||--o{ IR_IMPORT : "declares"
    IR_ENTRY ||--o{ IR_REFERENCE : "injects"
    IR_ENTRY ||--o{ IR_KEY_ENTRY : "keys"
    IR_ENTRY |o--o| IR_ORIGIN : "declared at"
    IR_SCOPE |o--o| IR_ORIGIN : "declared at"

    IR_ARTIFACT {
        int irVersion
    }
    IR_SCOPE {
        string name PK
        boolean global
        string_array exports
        string_array requiresInjection
    }
    IR_ENTRY {
        string identity PK
        string registrationScope FK
        string binding
        string kind
        int lifetime
        boolean durable
    }
    IR_REFERENCE {
        string token
        boolean optional
    }
    IR_KEY_ENTRY {
        string key PK
        string driver FK
    }
    IR_IMPORT {
        string scope FK
        boolean deferred
    }
    IR_ORIGIN {
        string member
        string path
    }
```

| Field                       | Type               | Nullable | Meaning                                                                         | Mutable after write                                          |
| --------------------------- | ------------------ | -------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `IrArtifact.irVersion`      | `number`           | no       | the shape of IR Entry this artifact was written under                           | no — the artifact is frozen; a new write is a new artifact   |
| `IrArtifact.scopes`         | `IrScope[]`        | no       | every Registration Scope, in Canonical Order by name                            | no                                                           |
| `IrArtifact.entries`        | `IrEntry[]`        | no       | every Definition, in Canonical Order by identity then scope                     | no                                                           |
| `IrScope.exports`           | `string[]`         | no       | the Export Set — what an importing scope may reference                          | no                                                           |
| `IrScope.global`            | `boolean`          | no       | whether the Export Set is reachable without a declared import                   | no                                                           |
| `IrScope.requiresInjection` | `string[]`         | no       | identities this scope declares as requiring an Injection List (criterion 6.6)   | no                                                           |
| `IrEntry.identity`          | `string`           | no       | the name the Definition is registered under; a Token Identity for a provider    | no — criterion 3.7 makes a change between writes a rejection |
| `IrEntry.binding`           | literal union      | no       | the Binding Kind, and the union's discriminant                                  | no                                                           |
| `IrEntry.kind`              | `string`           | no       | the `define*` verb that produced the Definition                                 | no                                                           |
| `IrEntry.lifetime`          | `number`           | no       | the numeric `Scope` value the contracts vocabulary assigns                      | no                                                           |
| `IrEntry.durable`           | `boolean`          | no       | whether a request-lifetime binding survives its request                         | no                                                           |
| `IrEntry.origin`            | `IrOrigin \| null` | yes      | where the producer says the Definition was declared; `null` where none supplied | no                                                           |
| `IrReference.token`         | `string \| null`   | yes      | the referenced Definition Identity; `null` for a deferred reference             | no                                                           |
| `IrReference.optional`      | `boolean`          | no       | whether an unresolvable reference is legal                                      | no                                                           |
| `IrKeyEntry.driver`         | `string`           | no       | the Definition Identity of the driver this Key selects                          | no                                                           |
| `IrKeyEntry.configuration`  | `IrData \| null`   | yes      | spec 013's Driver Configuration; `null` where a Key records none                | no                                                           |

Every field is immutable after write because `lower` freezes the artifact and returns it, and because
the only other producer, `read`, constructs a fresh frozen value from parsed input. Nothing in either
member mutates an artifact it was given.

### Migrations

There is no schema to migrate. The one committed file is `packages/os/ir/reference.artifact.json`,
regenerated by running `lower` over the fixture Definition Set its test names; it is reviewed as a diff
and never hand-edited. The versioning table above is the whole migration story, and it currently has one
row of history: `IR_VERSION = 1`, `SUPPORTED_VERSIONS = { minimum: 1, maximum: 1 }`.

## Correctness Properties

Property 1: Serializable closure of an IR Artifact

For every IR Artifact that `lower` returns, every value in that artifact's transitive closure is a
string, a number, a boolean, `null`, an array, or an object whose prototype is `Object.prototype` or
`null` — and consequently `JSON.parse(JSON.stringify(artifact))` is deep-equal to the artifact.

**Validates: Requirements 1.1**

Property 2: Structural completeness of an IR Entry

For every Definition in a Definition Set, the IR Entry `lower` writes for it records that Definition's
Definition Identity, its Definition Kind, its Registration Scope name, and exactly the structural fields
its Binding Kind admits — a value binding recording no Injection List key at all, a class or factory
binding recording one whose entries are in the Definition's own declared order, a keyed binding
recording its Default Key and its whole Key Table, an alias binding recording its referent — together
with the Definition's Definition Origin where the producer supplied one and `null` where it did not.

**Validates: Requirements 1.2, 1.3, 1.4, 1.5, 1.6, 3.3**

Property 3: Round-trip equality of the structural half

For every Definition Set that `lower` accepts, and for every IR Entry `e` in the resulting artifact,
`read(JSON.parse(JSON.stringify(artifact)))` yields an artifact containing an entry deep-equal to `e`,
at the same index, with the same key order and the same array orders — and no field of `e` is absent,
added, reordered or coerced by the round trip.

**Validates: Requirements 3.6**

Property 4: Nothing that runs reaches an artifact

For every Definition Set in which some Definition's structural half holds, anywhere in one field's
transitive closure, a function, a class reference, a symbol, an object whose prototype is neither
`Object.prototype` nor `null` and which is not an array, or the ready value of a value binding, `lower`
raises `UnrepresentableFieldError` naming that Definition's Definition Identity and that field's name,
and returns no artifact.

**Validates: Requirements 1.7, 1.8, 1.9, 1.10**

Property 5: Every artifact is stamped, and stamped with the writing build's version

For every IR Artifact `lower` returns, `artifact.irVersion` is present and equals the `IR_VERSION` the
build performing that call publishes — for every build, including one whose `IR_VERSION` differs from
any other build's.

**Validates: Requirements 2.1, 2.2**

Property 6: The version gate is total and names both numbers

For every value offered to `read`: if it records an IR Version within `SUPPORTED_VERSIONS`, `read`
returns that artifact's IR Entries; if it records one below `minimum`, `read` raises an error naming the
recorded version and `minimum`; if it records one above `maximum`, `read` raises an error naming the
recorded version and `maximum`; and if it records none, `read` raises an error stating the IR Version is
absent. No offered value falls into none of those four cases.

**Validates: Requirements 2.3, 2.4, 2.5, 2.6**

Property 7: Version monotonicity, and agreement with the Reference Artifact

For any two builds of the IR Package whose IR Entry shapes differ by the removal of a field, the
renaming of a field or a change to the meaning of a field, the later build's `IR_VERSION` is strictly
greater than the earlier build's; and for every build, the `irVersion` recorded on the committed
Reference Artifact equals that build's `IR_VERSION`, with any inequality reported naming both numbers.

**Validates: Requirements 2.7, 2.8**

Property 8: A reader loads nothing and calls nothing

For every IR Artifact and every reader of it, `read` returns that artifact's IR Entries without
importing any workspace member named by a Definition Origin recorded on those entries and without
invoking any function declared by the Definitions those entries describe — observably, a read performed
in a process where no such member is resolvable succeeds and yields the same entries.

**Validates: Requirements 3.1, 3.2**

Property 9: Writing is deterministic, ordered, and identity-stable

For every Definition Set and every pair of `lower` calls over it within one process, the two artifacts
are deep-equal, their `entries` are in ascending code-unit order by Definition Identity and then by
Registration Scope name, and every nested collection is in its own Canonical Order; and if the second
call would assign some Definition a Definition Identity differing from the one the first call assigned
it, the second call raises `UnstableIdentityError` naming both strings rather than returning an
artifact.

**Validates: Requirements 3.4, 3.5, 3.7**

Property 10: A duplicate is two registrations of one identity in one scope, and nothing else is

For every Definition Set: two Definitions carrying equal Definition Identity and registered into
Registration Scopes with different names produce no duplicate Diagnostic; two carrying equal Definition
Identity and registered into one Registration Scope produce exactly one
`STACKRA_DI_DUPLICATE_REGISTRATION` naming that identity, that scope name and both Definition Kinds; and
a Definition whose identity equals one in a Global Registration Scope's Export Set and which is
registered by a different scope produces exactly one `STACKRA_DI_GLOBAL_SHADOWED` naming both scope
names and the identity.

**Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.5**

Property 11: An identity is non-empty, and an Export Set names only what exists

For every Definition Set: every Definition whose Definition Identity is the empty string produces
exactly one `STACKRA_DI_EMPTY_IDENTITY` naming its Registration Scope name and its Definition Kind; and
every Definition Identity a Registration Scope lists in its Export Set which neither that scope
registers nor any declared import exports produces exactly one `STACKRA_DI_UNEXPORTED_EXPORT` naming
that scope name and that identity.

**Validates: Requirements 4.7, 5.8**

Property 12: A reference resolves exactly when the referring scope can reach it

For every Reference in every Definition Set whose `token` is a non-empty string: the Registry Package
reports no Diagnostic for it precisely when its identity is in the Visibility Index of the referring
Registration Scope — that is, registered by that scope, exported by a scope in that scope's transitive
declared imports, or exported by a Global Registration Scope — and otherwise reports exactly one
Diagnostic, which is `STACKRA_DI_PRIVATE_REFERENCE` naming the referring scope, the identity and the
owning scope when some scope registers it and omits it from its Export Set,
`STACKRA_DI_UNIMPORTED_SCOPE` naming the referring scope and the identity when the only scope
registering it is unreachable, `STACKRA_DI_SELF_REFERENCE` naming the identity and the reference's
position when the identity is the referring Definition's own, and `STACKRA_DI_UNREGISTERED_REFERENCE`
naming the referrer, the identity and the referring scope when no Definition in the set carries it and
the reference is not marked optional.

**Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 5.7**

Property 13: A deferral is resolved last, and tolerated in a cycle

For every Definition Set: every Reference carrying a Deferred Reference marking is resolved only after
every Reference carrying none has been resolved; and for every cycle among the References of the set in
which at least one Reference carries that marking, the Registry Package reports no cycle Diagnostic for
that cycle and reports every Definition participating in it as a Satisfiable Provider.

**Validates: Requirements 5.6, 8.3**

Property 14: A provider is satisfiable exactly when its declared shape can be produced

For every Provider Definition in every Definition Set: the Registry Package reports no Diagnostic for it
precisely when its Binding Kind is in the published set, its Scope is in the published set, and every
Injection List entry with a non-null token resolves under the visibility of its Registration Scope —
including the case of a class binding with an empty Injection List, which is satisfiable — and otherwise
reports exactly one Diagnostic per violated condition, naming the Definition Identity together with the
recorded Binding Kind, the recorded Scope value, or nothing further, respectively.

**Validates: Requirements 6.1, 6.2, 6.3, 6.5, 6.6**

Property 15: A process-lifetime provider reaches no request-lifetime provider

For every Definition Set and every Provider Definition `p` at the Process Lifetime, no Provider
Definition at the Request Lifetime is reachable from `p` by following resolvable Injection List entries;
and for every such reachable pair, the Registry Package reports exactly one `STACKRA_DI_LIFETIME_ESCAPE`
naming `p`'s Definition Identity, the Definition Identity at the Request Lifetime, and the position in
`p`'s own Injection List of the entry that begins the path.

**Validates: Requirements 6.4**

Property 16: Jurisdiction coincides with representability

For every Diagnostic Code in the Diagnostic Catalogue, the code is marked `"static"` if and only if
whether the condition holds is a function of an IR Artifact alone; and consequently, for every
Definition Set holding at least one Construction-Time Condition and no Statically Detectable Condition,
the Registry Package reports an empty set of Diagnostics.

**Validates: Requirements 6.7, 7.6**

Property 17: A cycle is an ordered chain, canonically rotated

For every cycle the Registry Package reports — among the References of a Definition Set, or among the
declared imports of its Registration Scopes — the reported chain is an ordered list of Definition
Identities or Registration Scope names respectively, whose first and last elements are equal, whose
first element is the lexicographically smallest member of the cycle, and each of whose consecutive pairs
is an edge of the graph searched.

**Validates: Requirements 8.1, 8.2**

Property 18: Every failing condition is reported, once, in a total order

For every Definition Set: the Registry Package reports one Diagnostic for each failing condition the set
holds rather than stopping at the first; the reported Diagnostics are in a total order computed from
primary Definition Identity, then Diagnostic Code, then ordered field values; and a Definition Set in
which every Provider Definition is a Satisfiable Provider and every Reference resolves yields an empty
list.

**Validates: Requirements 8.4, 8.5, 8.6**

Property 19: An origin travels with the Definition it belongs to

For every Diagnostic the Registry Package reports concerning a Definition carrying a Definition Origin,
the reported Diagnostic's origin field holds that Definition's member name and path; and for every
Diagnostic concerning a Definition carrying none, that field is present and `null` — so a Catalogue
Row's field order is the same in every report of that code.

**Validates: Requirements 4.6, 8.7**

Property 20: A report carries the Catalogue's message, never a stack

For every Diagnostic the Registry Package reports, the Diagnostic's message is character-equal to the
message the Diagnostic Catalogue records for that Diagnostic Code, and the Diagnostic carries no call
stack of the Registry Package's own functions in any field.

**Validates: Requirements 8.8**

Property 21: The Catalogue is total over both validators

For every condition the Registry Package reports and every condition the Host rejects construction for,
the Diagnostic Catalogue holds exactly one row assigning it a Diagnostic Code, that row lists the
ordered field names a report of that code carries, and that row is marked either `"static"` or
`"construction"`.

**Validates: Requirements 7.1, 7.2, 7.3**

Property 22: One vocabulary, two reporters

For every Diagnostic either the Registry Package or the Host produces, its Diagnostic Code is a member
of the Diagnostic Catalogue and its ordered fields are exactly the fields that code's Catalogue Row
lists, in that row's order — with a code outside the Catalogue being unconstructible rather than
reportable, and a widened call site that nevertheless supplies one raising
`UnknownDiagnosticCodeError`.

**Validates: Requirements 7.4, 7.5, 7.7, 7.8**

Property 23: The registry and the Host agree, condition by condition

For every Diagnostic Code the Diagnostic Catalogue marks `"static"`, and for every Definition Set in the
Parity Corpus holding exactly that condition, the Diagnostic Code the Registry Package reports equals
the Diagnostic Code the Host reports when constructing an application from the same Definition Set, and
their ordered field values are element-wise equal — and no Definition Set exists in the corpus for which
the Host reports a `"static"` code that the Registry Package does not report.

**Validates: Requirements 7.9, 11.5, 11.6, 11.7, 11.8**

Property 24: One verdict, two representations of one set

For every Definition Set the IR Package accepts, the Diagnostic Codes and ordered field values the
Registry Package reports for the IR Entries of `lower(set)` are element-wise equal, in order, to those
it reports for the Definition Set itself; and for every Definition in the set, the Definition Identity
the IR Entry records is character-equal to the Definition Identity the Registry Package records for it.

**Validates: Requirements 9.1, 9.2, 11.9**

Property 25: An artifact is written only from a clean set

For every Definition Set offered for Gated Production: if the Registry Package reports an empty set of
Diagnostics, `produce` returns the IR Artifact; and if it reports one or more, `produce` returns no
artifact and reports every Diagnostic Code the Registry Package reported, adding none and dropping none.

**Validates: Requirements 9.3, 9.4**

Property 26: The dependency edges are the declared ones, in the declared direction

For each of the two members, the set of names in its `package.json` `dependencies` is a subset of its
allow-list — `{@stackra/contracts}` for the IR Package, `{@stackra/contracts, @stackra/ir}` for the
Registry Package — with `@stackra/ir` in the Registry Package's set; any name outside its allow-list is
reported by name; `@stackra/registry` appears in no dependency set of the IR Package; and the two
members declare no mutual pair.

**Validates: Requirements 9.5, 9.6, 9.7, 12.5, 12.6, 12.7**

Property 27: Every static code has a case, because the Catalogue is what is iterated

For every Diagnostic Code the Diagnostic Catalogue marks `"static"`, the Registry Package's test suite
contains a Definition Set that makes the Registry Package report that code — established by a suite that
enumerates the Catalogue's `"static"` rows and fails naming any row for which no such Definition Set
exists, rather than by a suite that enumerates its own cases.

**Validates: Requirements 11.4, 11.11**

Property 28: Validating twice yields the same answer

For every Definition Set and every pair of validation runs over it within one process, the two reported
Diagnostic lists are equal element-wise — equal codes, equal messages, equal ordered field values — and
in the same order.

**Validates: Requirements 12.1**

Property 29: Validation is hermetic

For every Definition Set, a validation run opens no network connection and reads no file other than the
Definition Set supplied to it — observably, a run performed with the network and the filesystem
unavailable produces the identical Diagnostic list.

**Validates: Requirements 12.2, 12.3**

### Requirement coverage

All 101 criteria appear below, each exactly once. 84 are universal and bind to a Property; 17 are
example-level and bind to a named case or a named repository gate in the Testing Strategy.

| Requirement | Criterion | Classification | Covered by                                                                   |
| ----------- | --------- | -------------- | ---------------------------------------------------------------------------- |
| 1           | 1.1       | Universal      | Property 1                                                                   |
| 1           | 1.2       | Universal      | Property 2                                                                   |
| 1           | 1.3       | Universal      | Property 2                                                                   |
| 1           | 1.4       | Universal      | Property 2                                                                   |
| 1           | 1.5       | Universal      | Property 2                                                                   |
| 1           | 1.6       | Universal      | Property 2                                                                   |
| 1           | 1.7       | Universal      | Property 4                                                                   |
| 1           | 1.8       | Universal      | Property 4                                                                   |
| 1           | 1.9       | Universal      | Property 4                                                                   |
| 1           | 1.10      | Universal      | Property 4                                                                   |
| 2           | 2.1       | Universal      | Property 5                                                                   |
| 2           | 2.2       | Universal      | Property 5                                                                   |
| 2           | 2.3       | Universal      | Property 6                                                                   |
| 2           | 2.4       | Universal      | Property 6                                                                   |
| 2           | 2.5       | Universal      | Property 6                                                                   |
| 2           | 2.6       | Universal      | Property 6                                                                   |
| 2           | 2.7       | Universal      | Property 7                                                                   |
| 2           | 2.8       | Universal      | Property 7                                                                   |
| 3           | 3.1       | Universal      | Property 8                                                                   |
| 3           | 3.2       | Universal      | Property 8                                                                   |
| 3           | 3.3       | Universal      | Property 2                                                                   |
| 3           | 3.4       | Universal      | Property 9                                                                   |
| 3           | 3.5       | Universal      | Property 9                                                                   |
| 3           | 3.6       | Universal      | Property 3                                                                   |
| 3           | 3.7       | Universal      | Property 9                                                                   |
| 4           | 4.1       | Universal      | Property 10                                                                  |
| 4           | 4.2       | Universal      | Property 10                                                                  |
| 4           | 4.3       | Universal      | Property 10                                                                  |
| 4           | 4.4       | Universal      | Property 10                                                                  |
| 4           | 4.5       | Universal      | Property 10                                                                  |
| 4           | 4.6       | Universal      | Property 19                                                                  |
| 4           | 4.7       | Universal      | Property 11                                                                  |
| 5           | 5.1       | Universal      | Property 12                                                                  |
| 5           | 5.2       | Universal      | Property 12                                                                  |
| 5           | 5.3       | Universal      | Property 12                                                                  |
| 5           | 5.4       | Universal      | Property 12                                                                  |
| 5           | 5.5       | Universal      | Property 12                                                                  |
| 5           | 5.6       | Universal      | Property 13                                                                  |
| 5           | 5.7       | Universal      | Property 12                                                                  |
| 5           | 5.8       | Universal      | Property 11                                                                  |
| 6           | 6.1       | Universal      | Property 14                                                                  |
| 6           | 6.2       | Universal      | Property 14                                                                  |
| 6           | 6.3       | Universal      | Property 14                                                                  |
| 6           | 6.4       | Universal      | Property 15                                                                  |
| 6           | 6.5       | Universal      | Property 14                                                                  |
| 6           | 6.6       | Universal      | Property 14                                                                  |
| 6           | 6.7       | Universal      | Property 16                                                                  |
| 7           | 7.1       | Universal      | Property 21                                                                  |
| 7           | 7.2       | Universal      | Property 21                                                                  |
| 7           | 7.3       | Universal      | Property 21                                                                  |
| 7           | 7.4       | Universal      | Property 22                                                                  |
| 7           | 7.5       | Universal      | Property 22                                                                  |
| 7           | 7.6       | Universal      | Property 16                                                                  |
| 7           | 7.7       | Universal      | Property 22                                                                  |
| 7           | 7.8       | Universal      | Property 22                                                                  |
| 7           | 7.9       | Universal      | Property 23                                                                  |
| 8           | 8.1       | Universal      | Property 17                                                                  |
| 8           | 8.2       | Universal      | Property 17                                                                  |
| 8           | 8.3       | Universal      | Property 13                                                                  |
| 8           | 8.4       | Universal      | Property 18                                                                  |
| 8           | 8.5       | Universal      | Property 18                                                                  |
| 8           | 8.6       | Universal      | Property 18                                                                  |
| 8           | 8.7       | Universal      | Property 19                                                                  |
| 8           | 8.8       | Universal      | Property 20                                                                  |
| 9           | 9.1       | Universal      | Property 24                                                                  |
| 9           | 9.2       | Universal      | Property 24                                                                  |
| 9           | 9.3       | Universal      | Property 25                                                                  |
| 9           | 9.4       | Universal      | Property 25                                                                  |
| 9           | 9.5       | Universal      | Property 26                                                                  |
| 9           | 9.6       | Universal      | Property 26                                                                  |
| 9           | 9.7       | Universal      | Property 26                                                                  |
| 10          | 10.1      | Example        | Testing Strategy, gate `TASK_VOCABULARY` (ir)                                |
| 10          | 10.2      | Example        | Testing Strategy, gate `TASK_VOCABULARY` (registry)                          |
| 10          | 10.3      | Example        | Testing Strategy, gate `CATALOG_ENTRY_MISSING` (ir)                          |
| 10          | 10.4      | Example        | Testing Strategy, gate `CATALOG_ENTRY_MISSING` (registry)                    |
| 10          | 10.5      | Example        | Testing Strategy, gate `MISSING_*` + `MISSING_TURBO_TAG` (ir)                |
| 10          | 10.6      | Example        | Testing Strategy, gate `MISSING_*` + `MISSING_TURBO_TAG` (registry)          |
| 10          | 10.7      | Example        | Testing Strategy, case `archetype-shape-ir` — partial; Open Question 2       |
| 10          | 10.8      | Example        | Testing Strategy, case `archetype-shape-registry` — partial; Open Question 2 |
| 10          | 10.9      | Example        | Testing Strategy, case `test-placement-ir` — Open Question 3                 |
| 10          | 10.10     | Example        | Testing Strategy, case `test-placement-registry` — Open Question 3           |
| 10          | 10.11     | Example        | Testing Strategy, gate `doc-standard.mjs`                                    |
| 10          | 10.12     | Example        | Testing Strategy, gate `LITERAL_VERSION`                                     |
| 11          | 11.1      | Example        | Testing Strategy, case `round-trip-equality`                                 |
| 11          | 11.2      | Example        | Testing Strategy, case `unrepresentable-rejections`                          |
| 11          | 11.3      | Example        | Testing Strategy, case `version-gate-rejections`                             |
| 11          | 11.4      | Universal      | Property 27                                                                  |
| 11          | 11.5      | Universal      | Property 23                                                                  |
| 11          | 11.6      | Universal      | Property 23                                                                  |
| 11          | 11.7      | Universal      | Property 23                                                                  |
| 11          | 11.8      | Universal      | Property 23                                                                  |
| 11          | 11.9      | Universal      | Property 24                                                                  |
| 11          | 11.10     | Example        | Testing Strategy, gate `turbo run format:check lint typecheck test build`    |
| 11          | 11.11     | Universal      | Property 27                                                                  |
| 12          | 12.1      | Universal      | Property 28                                                                  |
| 12          | 12.2      | Universal      | Property 29                                                                  |
| 12          | 12.3      | Universal      | Property 29                                                                  |
| 12          | 12.4      | Example        | Testing Strategy, case `thousand-definition-benchmark`                       |
| 12          | 12.5      | Universal      | Property 26                                                                  |
| 12          | 12.6      | Universal      | Property 26                                                                  |
| 12          | 12.7      | Universal      | Property 26                                                                  |

## Error Handling

Two mechanisms, and which one applies is decided by which member is speaking. **The IR Package throws;
the Registry Package returns.** That reconciles two upstream assumptions that `requirements.md` records
as differing: spec 002 Assumption 7 makes a definition-time rejection a thrown error, and spec 011
Assumption 8 makes a registry verdict a collected list. The rule that makes both right is that a
_rejection_ is about one value the caller just offered — there is one, it is wrong, and the caller
cannot proceed — while a _verdict_ is about a set, and a set with four problems reported one at a time
is four runs. So `lower` and `read` throw, and `validate` returns.

### Error hierarchy

```mermaid
graph TD
    E[Error] --> IRE["IrError<br/>code: STACKRA_IR_*"]
    IRE --> A["UnrepresentableFieldError"]
    IRE --> B["MissingIrVersionError"]
    IRE --> C["IrVersionTooOldError"]
    IRE --> D["IrVersionTooNewError"]
    IRE --> F["UnstableIdentityError"]
    IRE --> G["InvalidArtifactError"]
    E --> CE["ContractsError<br/>code: STACKRA_CONTRACTS_*"]
    CE --> H["UnknownDiagnosticCodeError"]
```

```typescript
/**
 * Base for every rejection the IR Package raises.
 *
 * @remarks
 * A caller branches on `code`, never on `message`. The message names the offending element and is
 * written for a human reading a stack trace, so it is free to change; the code is not.
 */
export abstract class IrError extends Error {
  abstract readonly code: `STACKRA_IR_${string}`;
}

/** A structural field whose closure holds something that cannot cross into a representation. */
export class UnrepresentableFieldError extends IrError {
  readonly code = "STACKRA_IR_UNREPRESENTABLE_FIELD";
  /** The Definition Identity of the Definition offering the field. Criteria 1.7–1.10. */
  readonly identity: string;
  /** The field's name, as the structural half records it. */
  readonly field: string;
  /** What was found, so the remedy is named rather than inferred. */
  readonly found: "function" | "class" | "value" | "symbol" | "host-object";
}
```

`UnknownDiagnosticCodeError` extends `ContractsError` rather than `IrError` because it is raised by
`reportDiagnostic`, which lives in `@stackra/contracts` and already has a base class and a code
namespace. The other five IR errors follow `UnrepresentableFieldError`'s shape, each carrying exactly
the fields its criterion requires it to name.

| Failure                                                           | Detection                                           | Response                                    | Caller sees                                           | Retryable                                               |
| ----------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------- |
| A structural field holds a function, class, symbol or host object | `assertRepresentable`'s walk, at write              | throw before the artifact is assembled      | `UnrepresentableFieldError` + identity + field        | No — the definition is wrong                            |
| A value binding's ready value is offered as a field               | the value projection, before the walk               | throw, `found: "value"`                     | the same error, distinguished by `found`              | No                                                      |
| An artifact records no IR Version                                 | key presence, before anything else                  | throw                                       | `MissingIrVersionError`                               | No                                                      |
| An artifact's IR Version is outside the range                     | comparison against `SUPPORTED_VERSIONS`             | throw, naming both numbers                  | `IrVersionTooOldError` / `IrVersionTooNewError`       | Yes — with a build whose range includes it              |
| An artifact is malformed at a named path                          | `read`'s shape check                                | throw naming the path and the expected type | `InvalidArtifactError`                                | No                                                      |
| A second lowering assigns a different identity                    | the Write Ledger                                    | throw naming both strings                   | `UnstableIdentityError`                               | No — the producer is nondeterministic                   |
| Any Statically Detectable Condition in a Definition Set           | the four passes                                     | append a Diagnostic, continue               | a `Diagnostic[]`, one per condition                   | No — the set is wrong                                   |
| Several conditions in one Definition Set                          | the same — no pass short-circuits another           | one Diagnostic each, in Canonical Order     | the full list                                         | No                                                      |
| A Construction-Time Condition in an otherwise clean set           | not detected, by jurisdiction                       | report nothing                              | an empty list, then the Host's report at construction | No                                                      |
| A Definition Set offered for production that fails validation     | `produce`'s call to the injected validator          | return no artifact, report every code       | `{ ok: false, diagnostics }`                          | No                                                      |
| A supplied validator that throws                                  | not caught                                          | propagate                                   | the validator's own error                             | No — a validator that throws is a defect, not a verdict |
| A Diagnostic Code widened to `string` and outside the Catalogue   | `reportDiagnostic`'s runtime membership guard       | throw                                       | `UnknownDiagnosticCodeError`                          | No                                                      |
| A literal version range in either `package.json`                  | `validate-repository.mjs`'s repo-wide manifest scan | `pnpm validate` exits non-zero              | `LITERAL_VERSION` + the dependency                    | No                                                      |
| A runtime dependency outside a member's allow-list                | that member's `tests/contract/manifest.test.ts`     | the test fails naming the dependency        | a failing `turbo run test`                            | No                                                      |
| A mutual dependency between the two members                       | `turbo run build`'s graph construction              | the build refuses to schedule               | a cyclic dependency graph error                       | No                                                      |

**Partial-failure ordering.** There is no multi-step side effect to order, and that is the design rather
than an accident. `lower` either returns one frozen value or throws, and its only write outside its
return value is the Write Ledger entry, made _after_ the artifact is assembled — so a rejected lowering
leaves the ledger untouched and a later lowering of the same set sees exactly what it saw before.
`validate` writes nothing anywhere. `produce` writes nothing; it returns a discriminated result and the
caller decides what to persist. The one file this design commits, `reference.artifact.json`, is written
by a human running the regeneration and reviewed as a diff, never by either member at run time. A
caller whose process dies mid-`produce` has produced nothing, which is the reconcilable state by
construction.

## Testing Strategy

Every Property gets a generator and an assertion; every example-level criterion gets a case or a named
repository gate. Levels: **unit** inside `src/**/__tests__/`, **contract** at `tests/contract/`, and
**property-based** wherever a Property quantifies over a generated domain.

The one generator both members share in spirit is a **Definition Set generator**: it produces a set of
`n` Registration Scopes and `m` Definitions with random identities drawn from a small alphabet so
collisions are frequent, random Binding Kinds across all six, random Injection List entries including
`token: null` and `optional: true` entries, random import edges including cycles, and Definition Origins
on a random subset. Each member keeps its own copy under `tests/helpers/` rather than sharing one
through a package, because sharing it would mean a runtime edge between the two members' test trees for
a fixture, and the members are small enough that the duplication is cheaper than the edge.

### Property-based tests

| Property    | Generator / domain                                                                                                              | Assertion                                                                                                                |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Property 1  | generated Definition Sets, 1–200 definitions                                                                                    | a recursive walk of the artifact finds only the six admitted value shapes                                                |
| Property 2  | generated sets, per Binding Kind                                                                                                | each entry's key set equals its kind's key set exactly; no extra, none missing                                           |
| Property 3  | generated sets                                                                                                                  | `read(JSON.parse(JSON.stringify(a)))` deep-equals `a`, including key order                                               |
| Property 4  | generated sets with one field replaced by a function, class, symbol, `Date`, `Map`, `URL`, `Buffer`, or a value binding's value | the error's `identity`, `field` and `found` match the injection                                                          |
| Property 5  | generated sets, under a stubbed `IR_VERSION`                                                                                    | `artifact.irVersion === IR_VERSION` for each stub                                                                        |
| Property 6  | random integers in and out of range, plus artifacts with the key removed                                                        | exactly one of four outcomes; the thrown error names both numbers                                                        |
| Property 7  | a table of simulated shape changes with their expected `minimum`/`maximum` moves                                                | the table's expectation matches the rule; the Reference Artifact's version matches                                       |
| Property 8  | generated sets with origins naming unresolvable members                                                                         | `read` succeeds in a process where no such member resolves; a module-load spy records none                               |
| Property 9  | generated sets, lowered twice; plus a producer that mutates an identity between calls                                           | deep equality and ascending code-unit order; `UnstableIdentityError` names both strings                                  |
| Property 10 | generated sets seeded with duplicate identities across and within scopes                                                        | a duplicate exactly when identity and scope both match; both kinds named                                                 |
| Property 11 | generated sets with empty identities and with Export Sets naming absent identities                                              | one Diagnostic per occurrence, with the named fields                                                                     |
| Property 12 | generated scope graphs with random exports, imports and global markings                                                         | the reported Diagnostic equals the one the Visibility Index predicts, case by case                                       |
| Property 13 | generated cyclic sets, each with one edge marked deferred                                                                       | no cycle Diagnostic; every participant reported satisfiable; two-sweep order observable                                  |
| Property 14 | generated providers, with kinds and scopes drawn from inside and outside the sets                                               | no Diagnostic exactly for satisfiable providers; one per violated condition                                              |
| Property 15 | generated lifetime graphs of depth 1–6 mixing all three lifetimes                                                               | reachability computed independently agrees; `position` indexes the first hop                                             |
| Property 16 | every Catalogue row, plus sets holding only construction-time conditions                                                        | each row's marking matches an independent "is it a function of the artifact" oracle; a construction-only set yields `[]` |
| Property 17 | generated cyclic graphs, searched from every possible root                                                                      | the chain is identical regardless of root, closed, and starts at its smallest member                                     |
| Property 18 | generated sets seeded with `k` independent failing conditions, `k` in 0–10                                                      | exactly `k` Diagnostics; the order is total and stable under input shuffling                                             |
| Property 19 | generated sets with origins on a random subset                                                                                  | the origin field is present in every report, and `null` exactly where none was supplied                                  |
| Property 20 | every Catalogue row                                                                                                             | the reported message is character-equal to the row's; no field matches a stack-frame pattern                             |
| Property 21 | the Catalogue itself                                                                                                            | every row has a non-empty field tuple, a marking, and a message; codes are unique                                        |
| Property 22 | every Catalogue row, reported from both members                                                                                 | ordered fields equal the row's tuple in order; a widened unknown code throws                                             |
| Property 23 | the Parity Corpus, iterated from the Catalogue's `"static"` rows                                                                | equal codes and element-wise equal ordered fields between registry and Host                                              |
| Property 24 | generated sets, validated both ways                                                                                             | the two Diagnostic lists are element-wise equal; identities are character-equal                                          |
| Property 25 | generated sets, half clean and half seeded with one condition                                                                   | an artifact exactly for the clean ones; every reported code present in the rejection                                     |
| Property 26 | each member's own `package.json`                                                                                                | the declared dependency set is a subset of the allow-list; `@stackra/registry` absent from the IR Package's              |
| Property 27 | the Catalogue's `"static"` rows                                                                                                 | a corpus entry exists for each; a row without one fails naming the row                                                   |
| Property 28 | generated sets, validated twice                                                                                                 | the two lists are element-wise equal and in the same order                                                               |
| Property 29 | generated sets, with `fetch`, `node:fs` and `node:net` stubbed to throw                                                         | the run completes and the list is identical to an unstubbed run                                                          |

### Example-level test cases

| Case                            | Derived from      | Setup                                                                   | Expected                                                               |
| ------------------------------- | ----------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `round-trip-equality`           | Requirement 11.1  | the fixture Definition Set behind the Reference Artifact                | the read-back artifact deep-equals the written one                     |
| `unrepresentable-rejections`    | Requirement 11.2  | four fixtures, one per criterion 1.7–1.10                               | four rejections, each naming its identity and field                    |
| `version-gate-rejections`       | Requirement 11.3  | artifacts at `minimum - 1`, `maximum + 1`, and with `irVersion` deleted | three rejections, each naming the numbers criterion 2.4–2.6 asks for   |
| `thousand-definition-benchmark` | Requirement 12.4  | a generated set of 1,000 Definitions across 50 scopes, 20 runs          | the 95th-percentile wall time is under 1 second — see Open Question 11 |
| `archetype-shape-ir`            | Requirement 10.7  | `packages/os/ir/src/`                                                   | no `presentation/`; subjects are the five named above                  |
| `archetype-shape-registry`      | Requirement 10.8  | `packages/os/registry/src/`                                             | no `presentation/`; subjects are the four named above                  |
| `test-placement-ir`             | Requirement 10.9  | every `*.test.ts` under `packages/os/ir/src/`                           | each sits in a `__tests__/` beside its subject — see Open Question 3   |
| `test-placement-registry`       | Requirement 10.10 | every `*.test.ts` under `packages/os/registry/src/`                     | the same — see Open Question 3                                         |

### Repository gates relied on rather than re-implemented

| Gate                                                                                   | Covers              | Scope, verified                                     |
| -------------------------------------------------------------------------------------- | ------------------- | --------------------------------------------------- |
| `pnpm validate` → `TASK_VOCABULARY`                                                    | 10.1, 10.2          | repo-wide, per member                               |
| `pnpm validate` → `LITERAL_VERSION`, `CATALOG_ENTRY_MISSING`                           | 10.3, 10.4, 10.12   | repo-wide                                           |
| `pnpm validate` → `MISSING_README`/`AGENTS`/`CHANGELOG`/`LICENSE`, `MISSING_TURBO_TAG` | 10.5, 10.6          | repo-wide, per member                               |
| `pnpm validate` → `PRESENTATION_WITHOUT_LAYERS`                                        | 10.7, 10.8 (partly) | `packages/**` — the prohibition only, not the shape |
| `pnpm validate` → `tools/scripts/doc-standard.mjs`                                     | 10.11               | `ENFORCED_SCOPES = ["packages/os"]` — covers both   |
| `turbo run format:check lint typecheck test build`                                     | 11.10               | both members, once they define the seven scripts    |
| `turbo run build`'s cyclic-graph refusal                                               | 9.7                 | the package graph                                   |

### Out of scope for automated testing

- **That the Host's construction-time half of the Catalogue is complete.** The Parity Suite proves
  agreement for every row that exists; it cannot prove a condition spec 004's implementation rejects
  construction for has a row, because a condition with no row and no report is invisible to a test. What
  makes it safe is that the Catalogue is the only construction site, so such a condition cannot be
  _reported_ at all — it would surface as an uncatalogued throw during spec 004's own work. Open
  Question 6.
- **Criterion 12.4's performance bound on the repository's CI runner.** The benchmark runs, but a wall
  time measured on a developer's machine is not the measurement the criterion asks for, and the number
  itself is a placeholder. Open Question 11.

## Open Questions

| #   | Question                                                                                                                                                                                                                                                                                                                                                                                                                    | Blocking?                                          | Assumed for now                                                                                                                                                                                                                                                                                                                                                              | Resolved by                                     |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| 1   | May the Diagnostic Catalogue land in `@stackra/contracts`? `requirements.md`'s Discovery says "No existing member's source changes", and this design changes one — deliberately, since the same paragraph hands the placement here.                                                                                                                                                                                         | **Yes** — every Requirement 7 property rests on it | It lands at `packages/os/contracts/src/diagnostics/`, with `surface.json` updated. The fallback if refused is one generated table with ADR-0023's marker and drift gate.                                                                                                                                                                                                     | `architecture-guardian`                         |
| 2   | `STRUCT_SCOPE` in `tools/scripts/validate-repository.mjs` names three members and excludes both new ones, so ADR-0010's export discipline and the Approved Surface List check do not reach them. Criteria 10.7 and 10.8 have no mechanical gate.                                                                                                                                                                            | No                                                 | Review-only, as ADR-0011's Consequences already state. The change is adding `"packages/os/ir"` and `"packages/os/registry"` to that array — a file a concurrent session holds, so it is named rather than made.                                                                                                                                                              | `package-steward` + `release-operations`        |
| 3   | Criteria 10.9 and 10.10 put _each_ test file in a `__tests__/` beside its subject, but ADR-0034 homes a contract test against a published shape at `tests/contract/` — and the Parity Suite's subjects are two packages, so it has no single owning folder.                                                                                                                                                                 | No                                                 | The criteria govern tests with one subject; the Parity Suite, the manifest tests and the type-level tests live at `tests/contract/` per ADR-0034. Stated rather than silently done.                                                                                                                                                                                          | `test-engineer` + `docs-governance`             |
| 4   | Criterion 6.6 presupposes that a Registration Scope can "declare that factory binding as requiring an Injection List". No upstream spec — 002, 004 or 013 — gives a Registration Scope that capability.                                                                                                                                                                                                                     | No                                                 | `IrScope.requiresInjection` represents it and `provider-pass` implements the check, so the criterion is satisfiable the day something produces the declaration. Until then the check is reachable only from a hand-built artifact.                                                                                                                                           | `architecture-guardian` + spec 004's owner      |
| 5   | Criterion 3.3 says the IR records "each Reference of an IR Entry as a Definition Identity string", which the reshaped `inject` makes literally false — a Reference is now `{ token, optional }` and `token` may be `null`.                                                                                                                                                                                                  | No                                                 | The criterion's force is that a Reference is recorded by identity rather than by object handle, and it is. The wording predates the reshape.                                                                                                                                                                                                                                 | `docs-governance`, against spec 002's amendment |
| 6   | Is the Catalogue's construction-time half complete against what spec 004's Host actually rejects for?                                                                                                                                                                                                                                                                                                                       | No                                                 | Five rows seeded from spec 004 Requirements 4, 7 and 8 as ADR-0039 amends them. Because the Catalogue is the only construction site, a missing row surfaces as an uncatalogued throw during spec 004's implementation rather than as a silent divergence.                                                                                                                    | spec 004's implementer                          |
| 7   | Should the registry validate keyed bindings — a Default Key absent from its Key Table, a Key Entry naming a driver nothing registers? ADR-0038 says the registry "gets a job it could not otherwise do"; spec 013 Requirements 4.1–4.2 assign both to the Host; Requirement 6 of this document enumerates neither.                                                                                                          | No                                                 | Not validated here. The IR represents the Key Table in full, so spec 013 adds `STACKRA_DI_UNREGISTERED_DRIVER` and `STACKRA_DI_ABSENT_DEFAULT_KEY` as Catalogue rows and a fifth check without changing either member's shape.                                                                                                                                               | spec 013's owner                                |
| 8   | Is `Scope.TRANSIENT` an escape target? The Glossary calls the Request Lifetime "the shortest", which a reader could take to mean `TRANSIENT`.                                                                                                                                                                                                                                                                               | No                                                 | It is not. A transient's lifetime is its holder's, so a process-lifetime provider holding one pins it rather than letting request-bound state cross a request boundary. Only `REQUEST` is a target.                                                                                                                                                                          | `architecture-guardian`                         |
| 9   | Does criterion 5.2 fire for a reference marked `optional: true` that names nothing registered? The criterion has no exception and the flag did not exist when it was written.                                                                                                                                                                                                                                               | No                                                 | It does not fire. Reporting one would make every deliberately unbound optional dependency a diagnostic, which is the flag's whole purpose defeated.                                                                                                                                                                                                                          | `docs-governance`, against spec 002's amendment |
| 10  | Criterion 8.5 orders Diagnostics by Definition Identity, which is not a total order — two Diagnostics can concern one Definition and a cycle Diagnostic concerns several.                                                                                                                                                                                                                                                   | No                                                 | Extended additively: identity, then Diagnostic Code, then ordered field values compared as strings. Any two Diagnostics with different identities still order as 8.5 says.                                                                                                                                                                                                   | `docs-governance`                               |
| 11  | Criterion 12.4's 1,000-Definition, 1-second bound is `requirements.md` Assumption 10's acknowledged placeholder, and no measurement exists.                                                                                                                                                                                                                                                                                 | No                                                 | The benchmark is written and runs; its threshold is the placeholder until someone who knows a real Definition Set's size replaces both numbers.                                                                                                                                                                                                                              | a reviewer with a real Definition Set           |
| 12  | `apps/academorix/docs/src/standards/package-archetypes.mdx` lists an `errors` subject for `@stackra/contracts` that does not exist on disk — `ContractsError` lives at `src/token/contracts-error.ts`.                                                                                                                                                                                                                                 | No                                                 | The page is stale on that row. Flagged rather than fixed, per `CLAUDE.md`: this design does not own that page, and the new `diagnostics/` subject will make the row wrong in a second way.                                                                                                                                                                                   | `docs-governance`                               |
| 13  | Spec 002's `inject` reshape to `readonly { token: string \| null; optional: boolean }[]` is decided but not yet written into spec 002's design and tasks, which still read `readonly string[]` on disk.                                                                                                                                                                                                                     | No                                                 | This design targets the reshaped form throughout — `IrReference`, the Reference Pass, Property 12, and the versioning worked example. If the reshape were reverted, `IrReference` collapses to a string, Open Questions 5 and 9 dissolve, `STACKRA_DI_DEFERRED_REFERENCE_UNRESOLVED` loses its cause, and the deferral marking must return as an explicit field.             | spec 002's owner                                |
| 14  | Should the registry take on the two checks spec 010's design defers to it — a Derived Schema Definition narrowing against a base, and Extension Chain acyclicity?                                                                                                                                                                                                                                                           | No                                                 | Not here. Requirement 6 enumerates provider validation and names neither, and adding them would be adding a requirement. The Cycle Pass's shape admits a third graph without restructuring, so a later spec can.                                                                                                                                                             | spec 010's owner + `architecture-guardian`      |
| 15  | Spec 012 Assumption 1 places the lowering in the Compiler Package and gives `@stackra/ir` only "the IR Document's shape"; criteria 1.2, 9.3 and 9.4 of _this_ document place it in the IR Package.                                                                                                                                                                                                                          | No                                                 | The IR Package owns the shape **and** the lowering, because every criterion in Requirements 1, 2 and 3 names "THE IR Package" as the actor that writes an entry. Spec 012's Requirement 3 becomes "call `produce`, then lower _further_ into target artefacts", which is the part that is genuinely the compiler's. Spec 012's own Assumption 1 anticipates this resolution. | spec 012's design author                        |
| 16  | Two vocabulary collisions across specs, neither resolved here. Spec 002 says `Provider Definition`; specs 004 and 011 say `Provider Descriptor`, for one value — this document uses **spec 002's spelling, `Provider Definition`**, wherever it speaks in its own voice and keeps `Provider Descriptor` where it quotes a criterion. And spec 011 says `IR Artifact` where spec 012 says `IR Document`, also for one value. | No                                                 | Both recorded, neither silently resolved. Each is a one-word change to whichever document is judged wrong.                                                                                                                                                                                                                                                                   | `docs-governance`                               |

### What `requirements.md` assumed, and what this document did with it

| Assumption                                                       | Disposition                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 — duplicates are scoped to a Registration Scope                | **Adopted.** The Visibility Index and Property 10 implement it exactly; criterion 4.4's two-scopes case is the acceptance path, not an exception.                                                                                                                                                                                                        |
| 2 — provider validation is four checks including Lifetime Escape | **Discharged: all four kept.** The argument is in "The registry's three named jobs" — without the fourth, the registry catches nothing the Host does not, and under ADR-0039 the Host cannot catch it at construction. Refined to transitive reachability, with `TRANSIENT` excluded (Open Question 8).                                                  |
| 3 — the Catalogue cannot live in the Registry Package            | **Discharged: it lives in `@stackra/contracts`.** Four alternatives weighed in that component's section; the fallback if refused is a generated table. Open Question 1.                                                                                                                                                                                  |
| 4 — `Provider Definition` / `Provider Descriptor`                | **Carried forward**, with this document using spec 002's spelling in its own voice. Open Question 16.                                                                                                                                                                                                                                                    |
| 5 — both members are platform, and ADR-0036's trigger disagrees  | **Carried forward unchanged.** Both are platform by question 9 of the archetype procedure; the trigger row remains an ADR-0036 amendment for `architecture-guardian`.                                                                                                                                                                                    |
| 6 — `@stackra/schema` is unwritten                               | **Discharged, differently than expected.** Spec 010 now has a design. The IR takes **no** runtime dependency on it in IR Version 1: a definition-family entry's `payload` is `IrData`, uninterpreted. Criterion 12.5 permits the dependency; it does not require it. The trigger that would add one is a criterion requiring the IR to _type_ a payload. |
| 7 — an IR Version is a single integer                            | **Adopted, and given the piece it was missing.** `SUPPORTED_VERSIONS.minimum` is where compatibility is stated, which is what lets the coarse rule stay coarse without losing the ability to say what breaks.                                                                                                                                            |
| 8 — the registry collects rather than throws                     | **Adopted, and reconciled with spec 002 Assumption 7** by the rule at the head of Error Handling: a rejection is about one offered value, a verdict is about a set.                                                                                                                                                                                      |
| 9 — a Definition Origin is supplied, not derived                 | **Adopted.** `IrOrigin` is copied from the producer and never computed; every origin field is present-and-`null` rather than absent, so field order is invariant (Property 19).                                                                                                                                                                          |
| 10 — the 1,000/1s bound is a placeholder                         | **Carried forward.** Open Question 11.                                                                                                                                                                                                                                                                                                                   |
| 11 — nothing is decided about storage or transport               | **Discharged narrowly.** One file is committed, `packages/os/ir/reference.artifact.json`, and it exists only so criterion 2.8 has something to compare against. Where a _production_ artifact lives stays spec 012's to decide.                                                                                                                          |
| 12 — the four parity conditions are spec 004's explicit ones     | **Adopted and generalised.** The Parity Suite iterates the Catalogue's `"static"` rows rather than a list of four, so a fifth statically detectable construction rejection fails the suite rather than needing criterion 7.9's gate to notice. Property 27.                                                                                              |

## Self-check

- [x] `requirements.md` read in full; all twelve requirements accounted for
- [x] all 101 criteria appear in the coverage table, each exactly once — counts per requirement verified as 10, 8, 7, 7, 8, 7, 9, 8, 7, 12, 11, 7
- [x] every universal criterion binds to a Property; every example criterion to a named case or repository gate
- [x] every Property is universally quantified over a named domain and states a falsifiable condition
- [x] every Property carries a `**Validates: Requirements …**` line with numeric references only
- [x] Property numbering is contiguous, 1 through 29
- [x] no Glossary term is used before definition; no term contradicts `requirements.md`
- [x] every diagram is Mermaid — two `graph TD`, two `sequenceDiagram`, one `erDiagram`
- [x] algorithms without a fixed language are pseudocode; every interface is real TypeScript
- [x] research findings are inline; no separate research file was created
- [x] `requirements.md` was not modified
