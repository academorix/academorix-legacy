# Requirements Document

## Intake

**Problem:** Every `define*` verb this repository has specified produces a value that exists
only in the memory of the process that called it, and nothing checks that a set of those
values is coherent before something tries to run them. Two consequences follow and both are
already visible. First, a definition cannot be read by anything other than the runtime, so
each consumer that wants to read one — a compiler, a dependency-graph page, a documentation
projection — must invent its own shape for it, and the shapes drift. Second, every coherence
failure a set of definitions can hold (a name registered twice, a dependency nothing
registers, a cycle) is discovered by constructing a host, at run time, in the one consumer
that happens to construct one. A failure that is determinable from the descriptions alone is
being deferred to the moment the program runs, and being reported by whichever component
noticed it, in whatever words that component chose.

**Risk class:** standard — two new published workspace members; a serialized artifact format
carrying a version contract that a later member and a later toolchain read; and a diagnostic
vocabulary shared across two independently built validators, which is the kind of thing that
forks silently and is expensive to reconcile once both have consumers. It is not critical:
neither member touches money, credentials, personal data, permissions or persistent state,
both are private to this workspace, and the structural/implementation split this spec inherits
from ADR-0009 decision 4 is what keeps a literal value — including a value that happens to be
a credential — out of the artifact in the first place.

**Lifecycle path:** full spec, both review gates. Spec 012 consumes both members and specs
002 through 009 all produce input for them, so the design gate is where the artifact's shape
and the registry's agreement with host-construction validation get settled once instead of
being re-derived by each consumer.

## Discovery

**Current behaviour:** Nothing in this repository represents a definition in a form readable
without running the program that produced it, and nothing validates a set of definitions.
`packages/os/` holds three of ADR-0007's thirty-seven members — `contracts`, `metadata` and
`testing`. There is no `ir`, no `registry`, no `compiler` and no `schema` directory. The
definition machinery those members would consume is itself unbuilt: spec 002
(definition primitives) is at stage `design`, specs 003 through 006 are at stage
`requirements`, and spec 010 (`schema`), on which this spec's roadmap row depends, is an
empty directory. `@stackra/contracts` on disk carries `container`, `di`, `discovery`,
`lifecycle` and `token` source groups and exports a single `.` entry point.

Two recorded decisions already describe this absence rather than leaving it to be found.
ADR-0018 states that the `resource → definition → registry → IR → compiler` pipeline **does
not exist in this repository** and instructs a package not to invent an ad hoc discovery
mechanism in the meantime. ADR-0035 defers a contract registry, a contract IR and a generator
pipeline outright, with the revival trigger recorded as _"ADR-0007's `ir`, `registry` and
`compiler` members exist and have a consumer"_. Spec 009 excluded a registry, an intermediate
representation and a compiler from its own scope on exactly that ground. This spec builds two
of the three members that trigger is written against; it does not on its own satisfy the
trigger, because the trigger also requires a consumer, and the consumer is spec 012.

Host-construction validation — the behaviour this spec has to agree with — is also unbuilt.
Spec 004 specifies it in Requirements 5 and 6 and nothing implements it yet. Both validators
are therefore future, which is the one circumstance in which requiring them to report
identically is cheap rather than a reconciliation project.

**Repository topology:** Two new members, `packages/os/ir` published as `@stackra/ir` and
`packages/os/registry` published as `@stackra/registry`. `pnpm-workspace.yaml` already
matches both through its existing `packages/os/*` glob, so no glob changes. Both sit beside
`packages/os/contracts`, whose realised shape (`package.json`, `turbo.jsonc` carrying
`tier:lib`, `README.md`, `AGENTS.md`, `CHANGELOG.md`, `LICENSE`, `src/`, `tsconfig.json`,
`vitest.config.ts`) is the pattern on disk. No existing member's source changes; where the
shared diagnostic vocabulary of Requirement 7 lands is a placement question this document
records and `design.md` decides.

**Dependencies:** `@stackra/contracts` exists and is consumable. `@stackra/schema` does not
exist and has no written spec — spec 010's directory is empty — so the IR's field-typing
story rests on a member that is one spec upstream and unwritten. The definition surfaces of
specs 002 through 006 are specified and unbuilt. Catalog entries pinned today and relevant
here: `typescript ^7.0.2` (`catalog:build`), `vitest ^5.0.1`, `@vitest/coverage-v8 ^5.0.1`,
`oxlint ^1.85.0`, `oxfmt ^0.70.0` (`catalog:quality`), `@types/node ^24.13.6` (default
catalog). No serialization, parsing or graph library is pinned in any catalog; whether either
member needs one is `design.md`'s question.

**Ownership:** `architecture-guardian` owns placement, tier direction and the archetype
question recorded under Constraints, and is the blocking owner for the ADR-0036 trigger
finding. `package-steward` owns the shape and export subpaths of the two new members.
`test-engineer` owns what a green suite proves for Requirement 7, which is the requirement
where a passing test is easiest to write and least meaningful — two validators can each pass
their own tests while disagreeing. `docs-governance` owns the ADR-0035 deferral resolution,
the ADR-0036 trigger row and the `Provider Definition` / `Provider Descriptor` naming
collision recorded in the Assumptions. `dependency-steward` owns any new catalog entry the
design requires. `release-operations` owns the drift gate criteria 2.8, 7.7 and 7.8 add to
`verify`.

**Constraints:** Already decided and not open here — ADR-0007 (the member list and the `ir` /
`registry` rows), ADR-0009 (decision 4, the structural/implementation split; decision 5,
stable string token identities), ADR-0037 (Decision 1, the three `define*` families and the
rule that a definition-verb value holds no function references at all), ADR-0036 (archetype
shape; a platform package has no `presentation/`), ADR-0035 (the deferral this spec's members
are the revival trigger for), ADR-0022 (export subpaths as the architectural boundary),
ADR-0021 (tier dependency direction), ADR-0018 (the pipeline named as not existing), ADR-0023
(generated artifacts carry a provenance marker and a drift gate), ADR-0010 (file naming and
export discipline), ADR-0011 (documentation standard, enforced on `packages/os/**`), ADR-0008
(per-member changelog and licence), and the rules `.agents/rules/versions.md`,
`.agents/rules/task-vocabulary.md`, `.agents/rules/workspace-layout.md`,
`.agents/rules/secrets.md`.

**Sources:**

| Source                                                                            | What it established                                                                                                                                                                                                              |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ls packages/os/`                                                                 | Only `contracts`, `metadata` and `testing` exist; there is no `ir`, `registry`, `compiler` or `schema` directory                                                                                                                 |
| `packages/os/contracts/package.json`, `turbo.jsonc`                               | The realised platform-member shape: one `.` export, the seven task names, `catalog:` references throughout, `tier:lib`                                                                                                           |
| `ls packages/os/contracts/src/`                                                   | `container`, `di`, `discovery`, `lifecycle`, `token` are the existing vocabulary groups the two new members would compile against                                                                                                |
| `node scripts/spec-status.mjs --json`                                             | Root is `.agents/specs`; 010, 011 and 012 are stage `empty`; 002 is `design`; 003–006 are `requirements`                                                                                                                         |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`, Wave 1 table                       | `ir` owns "Intermediate representation"; `registry` owns "Definition registry; duplicate/reference/provider validation"                                                                                                          |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`, decisions 4–5               | The structural half is serializable and the implementation half never crosses into a compiled representation; tokens carry stable string identities                                                                              |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`, Decision 1             | Definition verbs return inert data a compiler or registry reads, holding no function references at all — not even deferred ones                                                                                                  |
| `apps/academorix/docs/src/adr/0018-resources-and-assets.md`, §"Resource discovery"           | The `resource → definition → registry → IR → compiler` pipeline is recorded as not existing in this repository                                                                                                                   |
| `apps/academorix/docs/src/adr/0035-contract-packages.md`, deferral table                     | A registry, an IR and a generator pipeline are deferred with the revival trigger "`ir`, `registry` and `compiler` exist and have a consumer"                                                                                     |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`, trigger table        | The **runtime** archetype becomes binding when `ir`, `registry` or `compiler` exist and have a consumer — recorded as a finding in the Assumptions                                                                               |
| `apps/academorix/docs/src/standards/package-archetypes.mdx`, §"Choosing an archetype"        | The nine-question procedure: "does it execute a definition produced elsewhere?" selects runtime; otherwise a technical capability is platform                                                                                    |
| `.agents/specs/002-definition-primitives/requirements.md`, Glossary + Req 2, 3, 5 | Structural Half, Implementation Half, Token Identity, Injection List, Scope; two definitions with equal Token Identity both succeed (5.4)                                                                                        |
| `.agents/specs/004-application-split/requirements.md`, Req 2, 5, 6, 13            | A module declaration is inert data; export sets are enforced with three named fields (5.4); a cycle is an ordered chain (6.3, 6.4); the Application Package's runtime dependencies are limited to Container and Contracts (13.2) |
| `.agents/specs/009-infrastructure-declaration/requirements.md`, Assumption 1      | A prior spec excluded a registry and an IR because ADR-0035 defers them                                                                                                                                                          |
| `apps/academorix/docs/src/plans/os-package-roadmap.mdx`, Part 2 and Part 3                   | Spec 011 groups `ir` and `registry`, depends on 010, and is depended on by 012                                                                                                                                                   |
| `pnpm-workspace.yaml` catalogs                                                    | The versions pinned today; no serialization, parsing or graph library is catalogued                                                                                                                                              |
| `apps/academorix/docs/src/standards/required-files.mdx`                                      | The six files every member carries and the tier tag declaration in `turbo.jsonc`                                                                                                                                                 |

## Introduction

Specs 002 through 009 build machinery that **produces** descriptions: provider descriptors,
module declarations, application declarations, event declarations, configuration
declarations, infrastructure declarations. Every one of those descriptions is, by decision, a
value rather than an executed effect — ADR-0009 decision 4 separates the structural half from
the implementation half, and ADR-0037 Decision 1 goes further for the definition family and
forbids function references entirely. That decision is only worth its cost if something
actually reads the structural half without running the program. Today nothing does.

This spec builds the two members that close the gap between a description and a consumer of
descriptions. `@stackra/ir` fixes the **form** a description takes once it leaves the process
that produced it: a versioned, serializable artifact holding one entry per definition, in
which a function reference cannot appear because the writer rejects it. `@stackra/registry`
fixes the **judgement** passed on a set of descriptions before anything consumes them: is a
name registered twice in one place, does a reference name something nothing registers, is a
provider's declared shape satisfiable, does the graph contain a cycle.

The two are one spec because neither is coherent alone, and the coherence is testable rather
than rhetorical. A registry with no IR has no stable vocabulary for what it stores and no way
to state its judgement about an artifact rather than about a live object graph. An IR with no
registry is a format nothing validates, so the first consumer to read one has to decide for
itself what a well-formed artifact is. Two criteria in this document can only be written
because both members are in scope: **9.4**, which requires the registry to reach the same
verdict reading an artifact as it reaches reading the definitions the artifact was written
from, and **7.1 through 7.8**, which bind the registry's diagnostics and the host's
diagnostics to one published vocabulary. Each of those would become a forward reference into
an unwritten spec if the members were split.

The second thing this spec exists to prevent is a duplicated validator. Spec 004 already
requires a host to reject construction when a module requests a token another module keeps
private (5.4), when nothing registers a requested token (5.5), and when the module graph
holds an undeferred cycle (6.3, 6.4). The registry determines the same conditions earlier,
from the descriptions alone. Two components determining one condition and reporting it in two
vocabularies is strictly worse than one component determining it, because a reader who hits
it at build time and again at run time has no way to know it is one problem. Requirement 7 is
the requirement that forecloses that, and it is the reason to read this document before
implementing either member.

**Users:**

- **Definition Author** — an engineer or agent calling a `define*` verb to describe a
  binding, a module, an event or a configuration.
- **Consumer Author** — an engineer or agent composing definitions into an application, the
  role spec 004 names.
- **Compiler Author** — the engineer or agent implementing spec 012, whose input is an IR
  Artifact and whose correctness depends on the artifact being valid before it is read.
- **Package Author** — the contributor implementing the IR Package or the Registry Package.
- **Reviewer** — the contributor or roster agent approving either member's published surface
  or a change to the Diagnostic Catalogue.

**Business outcome:** A definition stops being meaningful only to the process that created
it, and a coherence failure in a set of definitions stops being a run-time surprise reported
in whatever words the component that noticed it chose.

**In scope:** the IR Artifact's content, its version contract and its read-back behaviour;
what the IR deliberately cannot express; duplicate detection scoped to a registration scope;
reference validation including visibility; provider validation as defined in Requirement 6;
cycle reporting as an ordered chain; one diagnostic vocabulary shared with host-construction
validation; the two members' workspace conformance; and the verification that proves each of
those.

**Out of scope:**

- **The schema definition language and its validators** — spec 010 owns them, and this
  document neither defines a schema nor assumes a particular one; where a criterion needs to
  say a field is well typed, it says the field is recorded, not how it is described.
- **The Encore target and any code generation** — spec 012 owns them; an IR Artifact is this
  spec's output boundary and the compiler's input boundary, and nothing here names an output
  language.
- **Host construction, resolution, scope creation and disposal** — specs 003 and 004 own
  them; this document constrains only how the host _reports_ a condition the registry also
  determines, never when the host resolves anything.
- **Decorator authoring (spec 005) and provider interception (spec 006)** — both produce or
  wrap descriptors this spec's members read, and neither changes what the IR records.
- **Infrastructure declarations (spec 009)** — that spec explicitly excluded a registry and
  an IR; reopening its scope is its own change, not this one's.
- **Where an IR Artifact is stored, cached or transported** — a file, a build cache, a
  package artifact and an in-memory value are all a Serializable Representation, and choosing
  among them is `design.md`'s work and spec 012's need.
- **A migration path that rewrites an old IR Artifact into a newer IR Version** — Requirement
  2 rejects an unsupported version with both numbers named, which is the behaviour a
  migration would later be built behind; building the migration before a second version
  exists would be building for a case nobody has.

**Measurable success:** Criterion **9.4** is the one that decides whether this worked: the
Registry Package reports the same Diagnostic Codes and the same field values when it
validates the IR Entries of an IR Artifact as when it validates the Definition Set that
artifact was written from. Criterion **11.5** is the second: an executable test demonstrates
that the Registry Package and the Host report equal Diagnostic Codes and equal field values
for each of the four conditions both determine. A third, cheaper signal: criteria **7.7** and
**7.8** make a Diagnostic Code absent from the Diagnostic Catalogue a failing gate, so the
two vocabularies cannot diverge without `verify` going red.

## Glossary

| Term                            | Definition                                                                                                                                                                                                                                                                                              |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| IR Package                      | The workspace member at `packages/os/ir`, published as `@stackra/ir`, owning the content of an IR Artifact, its version contract, and the operations that write one and read one back. This is the exact string used after `THE` in the criteria below.                                                 |
| Registry Package                | The workspace member at `packages/os/registry`, published as `@stackra/registry`, owning duplicate detection, reference validation, provider validation and cycle reporting over a Definition Set. This is the exact string used after `THE` in the criteria below.                                     |
| Diagnostic Catalogue            | The published enumeration of Diagnostic Codes and, for each Diagnostic Code, the ordered fields a report of that code carries and its marking as a Statically Detectable Condition or a Construction-Time Condition. The single vocabulary both the Registry Package and the Host report against.       |
| Host                            | The running runtime constructed from an application declaration, as spec 004 defines it. Named here only where a criterion constrains how the Host reports a condition the Registry Package also determines.                                                                                            |
| Workspace Quality Gate          | The repository's combined format-check, lint, type-check, test, build and validation step, run under the task names the repository's task vocabulary defines. A criterion naming it is satisfied when the gate reports the stated result.                                                               |
| Definition                      | A value produced by a `define*` verb of the dependency-injection family or the definition family that ADR-0037 Decision 1 enumerates, describing one named thing without constructing it.                                                                                                               |
| Definition Kind                 | Which `define*` verb produced a Definition, recorded as the verb's name.                                                                                                                                                                                                                                |
| Definition Identity             | The string under which a Definition is registered. For a Provider Descriptor it is the Token Identity spec 002 records. Two Definitions are compared for sameness of name by comparing Definition Identity strings.                                                                                     |
| Provider Descriptor             | The value a dependency-injection `define*` verb returns: one binding, described, composed of a Structural Half and an Implementation Half. The same value spec 002 names `Provider Definition`; the naming collision between the two upstream specs is recorded in the Assumptions.                     |
| Structural Half                 | The fields of a Provider Descriptor that describe the binding — Definition Identity, Binding Kind, Injection List and Scope — each of which has a Serializable Representation. Spec 002's term, reused unchanged.                                                                                       |
| Implementation Half             | The fields of a Provider Descriptor that build or tear down the bound thing: a factory function, a disposer, a class reference, a ready value. Spec 002's term, reused unchanged.                                                                                                                       |
| Binding Kind                    | Which of the published kinds a Provider Descriptor is — a ready value, a class to construct, a factory to call, or a kind stated by a self-describing provider description. Spec 002's term, reused unchanged.                                                                                          |
| Injection List                  | The ordered list of dependencies declared for a class or factory binding, each entry recorded in the Structural Half as a Definition Identity string. Spec 002's term, reused unchanged.                                                                                                                |
| Scope                           | The lifetime a binding is resolved under, taken from the set the contracts vocabulary declares. The longest of those lifetimes is the Process Lifetime; the shortest is the Request Lifetime.                                                                                                           |
| Token Identity                  | The description string a token was created with, per ADR-0009 decision 5. Two tokens created from equal description strings have equal Token Identity. Spec 002's term, reused unchanged.                                                                                                               |
| Definition Set                  | The collection of Definitions and Registration Scopes submitted to the Registry Package for one validation run.                                                                                                                                                                                         |
| Registration Scope              | The named container a Definition is registered into. For a Provider Descriptor it is the module declaration that registers it; for a Definition produced by a definition-family verb it is the Definition Set itself. A Registration Scope carries a name, a set of declared imports and an Export Set. |
| Export Set                      | The subset of a Registration Scope's registered Definitions that another Registration Scope importing it may reference. A registered Definition absent from the Export Set is private to its Registration Scope. Spec 004's term, reused unchanged.                                                     |
| Global Registration Scope       | A Registration Scope marked so that its Export Set is referenceable from a Registration Scope that declares no import of it. Spec 004's Global Module, named here in this document's terms.                                                                                                             |
| Reference                       | An entry in a Definition's Structural Half naming another Definition by Definition Identity — an Injection List entry, a declared import, or a provider reference.                                                                                                                                      |
| Deferred Reference              | The marker a Definition Author places on a Reference to name a Definition or Registration Scope whose value is not yet available, so a cycle can be constructed. Spec 004's term, reused unchanged.                                                                                                     |
| Duplicate Registration          | Two Definitions in one Definition Set carrying equal Definition Identity and registered into the same Registration Scope.                                                                                                                                                                               |
| Dangling Reference              | A Reference whose Definition Identity no Definition in the Definition Set carries.                                                                                                                                                                                                                      |
| Satisfiable Provider            | A Provider Descriptor whose Binding Kind is in the published set, whose Scope is in the published set, and each of whose Injection List entries the Registry Package resolves to a Definition visible to that Provider Descriptor's Registration Scope.                                                 |
| Lifetime Escape                 | A Provider Descriptor at the Process Lifetime holding an Injection List entry that resolves to a Provider Descriptor at the Request Lifetime.                                                                                                                                                           |
| IR Artifact                     | One value produced by the IR Package from one Definition Set: an IR Version together with the ordered IR Entries derived from that Definition Set, composed only of values having a Serializable Representation.                                                                                        |
| IR Entry                        | The representation of one Definition inside an IR Artifact: its Definition Identity, its Definition Kind, its Registration Scope name, the fields of its Structural Half, and its Definition Origin where one is recorded.                                                                              |
| IR Version                      | An integer recorded on an IR Artifact identifying the shape of IR Entry the artifact was written under.                                                                                                                                                                                                 |
| Supported Version Range         | The inclusive range of IR Versions a given build of the IR Package accepts when reading an IR Artifact.                                                                                                                                                                                                 |
| IR Reader                       | A program that reads an IR Artifact through the IR Package without executing the Definitions the artifact describes.                                                                                                                                                                                    |
| Serializable Representation     | A form composed only of strings, numbers, booleans, null, arrays and plain objects — one that survives being written out and read back without a function, class, symbol or host object in it. Spec 002's term, reused unchanged.                                                                       |
| Definition Origin               | The recorded source location of a Definition: the workspace member name and the file path within it, as supplied by the producer of the Definition Set.                                                                                                                                                 |
| Diagnostic                      | One record the Registry Package produces for one failing condition: a Diagnostic Code, a message, and the fields the Diagnostic Catalogue records for that Diagnostic Code.                                                                                                                             |
| Diagnostic Code                 | The stable string naming one condition in the Diagnostic Catalogue.                                                                                                                                                                                                                                     |
| Ordered Chain                   | A list of names reporting a cycle, beginning and ending with the same name, in the order the References traverse them. Spec 004's reporting form for a cycle, named here as a term.                                                                                                                     |
| Statically Detectable Condition | A condition determinable from the Structural Halves and Registration Scopes of a Definition Set alone, without calling a function reference recorded in an Implementation Half.                                                                                                                         |
| Construction-Time Condition     | A condition whose determination requires calling a function reference recorded in an Implementation Half — for example a factory's declared parameter count, an error raised by a startup lifecycle hook, or a module declaration produced by a function called during composition.                     |

## Requirements

### Requirement 1: An IR Entry holds structure and nothing that runs

**User Story:** As a Compiler Author, I want an IR Entry to carry only the structural half of
a definition, so that reading an artifact cannot execute code the artifact was written from
and the artifact stays readable by a tool that never links the producing member.

#### Acceptance Criteria

1. THE IR Package SHALL compose each IR Entry of values having a Serializable
   Representation.
2. WHEN the IR Package writes an IR Entry for a Provider Descriptor, THE IR Package SHALL
   record the Definition Identity, the Binding Kind, the Injection List and the Scope taken
   from that Provider Descriptor's Structural Half.
3. WHEN the IR Package writes an IR Entry for a value binding, THE IR Package SHALL record
   the Definition Identity, the Binding Kind and the Scope of that value binding.
4. WHEN the IR Package writes an IR Entry, THE IR Package SHALL record the Definition Kind
   that produced the Definition.
5. WHEN the IR Package writes an IR Entry, THE IR Package SHALL record the name of the
   Registration Scope the Definition is registered into.
6. WHERE a Definition carries a Definition Origin, WHEN the IR Package writes the IR Entry
   for that Definition, THE IR Package SHALL record the Definition Origin on that IR Entry.
7. IF a field offered for an IR Entry holds a function reference, THEN THE IR Package SHALL
   reject the IR Artifact and report the Definition Identity and the field name.
8. IF a field offered for an IR Entry holds a class reference, THEN THE IR Package SHALL
   reject the IR Artifact and report the Definition Identity and the field name.
9. IF a field offered for an IR Entry holds the ready value of a value binding, THEN THE IR
   Package SHALL reject the IR Artifact and report the Definition Identity and the field
   name.
10. IF a field offered for an IR Entry holds a symbol or a host object, THEN THE IR Package
    SHALL reject the IR Artifact and report the Definition Identity and the field name.

### Requirement 2: An IR Artifact declares the version it was written under

**User Story:** As a Compiler Author, I want an artifact to state which IR shape it was
written under and a reader to refuse a shape it does not understand, so that a stale artifact
fails with both version numbers named instead of being misread as a current one.

#### Acceptance Criteria

1. THE IR Package SHALL record one IR Version on each IR Artifact.
2. WHEN the IR Package writes an IR Artifact, THE IR Package SHALL record as that artifact's
   IR Version the IR Version published by the build of the IR Package performing the write.
3. WHEN an IR Reader reads an IR Artifact whose recorded IR Version lies within the Supported
   Version Range, THE IR Package SHALL return the IR Entries of that IR Artifact.
4. IF an IR Reader reads an IR Artifact whose recorded IR Version is below the lowest IR
   Version of the Supported Version Range, THEN THE IR Package SHALL reject the read and
   report the recorded IR Version together with the lowest IR Version of the Supported
   Version Range.
5. IF an IR Reader reads an IR Artifact whose recorded IR Version is above the highest IR
   Version of the Supported Version Range, THEN THE IR Package SHALL reject the read and
   report the recorded IR Version together with the highest IR Version of the Supported
   Version Range.
6. IF an IR Reader reads an IR Artifact carrying no IR Version, THEN THE IR Package SHALL
   reject the read and report that the IR Version is absent.
7. WHEN the shape of an IR Entry changes by the removal of a field, the renaming of a field
   or a change to the meaning of a field, THE IR Package SHALL publish an IR Version greater
   than the IR Version published before that change.
8. IF the IR Version the IR Package publishes differs from the IR Version recorded on the IR
   Package's own committed reference artifact, THEN THE Workspace Quality Gate SHALL report a
   failure naming both IR Versions.

### Requirement 3: An IR Artifact is readable without the program that produced it

**User Story:** As a Compiler Author, I want to read an artifact without loading the members
that declared the definitions, so that the build step that consumes definitions does not have
to reproduce the runtime that produced them.

#### Acceptance Criteria

1. WHEN an IR Reader reads an IR Artifact, THE IR Package SHALL return the IR Entries without
   loading a workspace member named by a Definition Origin recorded on those IR Entries.
2. WHEN an IR Reader reads an IR Artifact, THE IR Package SHALL return the IR Entries without
   calling a function declared by the Definitions the IR Entries describe.
3. THE IR Package SHALL record each Reference of an IR Entry as a Definition Identity string.
4. WHEN the IR Package writes an IR Artifact, THE IR Package SHALL order the IR Entries by
   Definition Identity.
5. WHEN the IR Package writes an IR Artifact twice from one Definition Set within one
   process, THE IR Package SHALL produce an equal Serializable Representation on both writes.
6. WHEN an IR Reader reads back an IR Artifact the IR Package has written, THE IR Package
   SHALL report each read-back IR Entry as equal to the IR Entry written.
7. IF the IR Package writes an IR Artifact twice from one Definition Set and an IR Entry
   carries a different Definition Identity on the two writes, THEN THE IR Package SHALL
   reject the second write and report both Definition Identity strings.

### Requirement 4: A duplicate is two registrations of one name in one place

**User Story:** As a Definition Author, I want a name registered twice in the same place
reported by name, and the same name registered in two different places accepted, so that the
registry's verdict matches the visibility rules a host resolves under.

#### Acceptance Criteria

1. THE Registry Package SHALL record for each Definition in a Definition Set the name of the
   Registration Scope that Definition is registered into.
2. WHEN a Definition Set holds a Duplicate Registration, THE Registry Package SHALL report a
   Diagnostic naming the Definition Identity and the Registration Scope name.
3. WHEN a Definition Set holds a Duplicate Registration whose two Definitions carry different
   Definition Kinds, THE Registry Package SHALL report a Diagnostic naming both Definition
   Kinds.
4. WHEN a Definition Set registers two Definitions carrying equal Definition Identity into
   two Registration Scopes with different names, THE Registry Package SHALL report both
   Definitions as registered.
5. WHERE a Registration Scope is a Global Registration Scope, WHEN a second Registration
   Scope registers a Definition carrying a Definition Identity equal to that of a Definition
   in the Global Registration Scope's Export Set, THE Registry Package SHALL report a
   Diagnostic naming both Registration Scope names and the Definition Identity.
6. WHERE a Definition carries a Definition Origin, WHEN the Registry Package reports a
   Diagnostic for a Duplicate Registration, THE Registry Package SHALL report the Definition
   Origin of each of the two Definitions.
7. IF a Definition carries a Definition Identity that is the empty string, THEN THE Registry
   Package SHALL report a Diagnostic naming the Registration Scope name and the Definition
   Kind.

### Requirement 5: A reference names something the referring scope can reach

**User Story:** As a Consumer Author, I want a reference to something nothing registers, and a
reference to something kept private, reported before anything runs, so that I fix wiring at
the time I write it rather than at the time a host is constructed.

#### Acceptance Criteria

1. WHEN a Reference names a Definition that the referring Registration Scope can reach, THE
   Registry Package SHALL resolve that Reference to that Definition and report no Diagnostic
   for that Reference.
2. IF a Reference names a Definition Identity that no Definition in the Definition Set
   carries, THEN THE Registry Package SHALL report a Diagnostic naming the referring
   Definition Identity, the referenced Definition Identity and the referring Registration
   Scope name.
3. IF a Reference names a Definition that another Registration Scope registers and omits from
   that Registration Scope's Export Set, THEN THE Registry Package SHALL report a Diagnostic
   naming the referring Registration Scope name, the referenced Definition Identity and the
   owning Registration Scope name.
4. IF a Reference names a Definition registered only by a Registration Scope that the
   referring Registration Scope neither imports nor reaches through a declared import, THEN
   THE Registry Package SHALL report a Diagnostic naming the referring Registration Scope
   name and the referenced Definition Identity.
5. WHERE a Registration Scope is a Global Registration Scope, WHEN a Reference in a second
   Registration Scope names a Definition in that Global Registration Scope's Export Set, THE
   Registry Package SHALL resolve that Reference and report no Diagnostic for that Reference.
6. WHERE a Reference carries a Deferred Reference marking, THE Registry Package SHALL resolve
   that Reference after resolving the References carrying no Deferred Reference marking.
7. IF a Reference names the Definition Identity of the Definition carrying that Reference,
   THEN THE Registry Package SHALL report a Diagnostic naming that Definition Identity and
   the position of that Reference.
8. IF a Registration Scope lists in its Export Set a Definition Identity that no Definition in
   that Registration Scope carries and no declared import exports, THEN THE Registry Package
   SHALL report a Diagnostic naming the Registration Scope name and the Definition Identity.

### Requirement 6: A provider's declared shape is satisfiable

**User Story:** As a Definition Author, I want the registry to judge whether a provider's
declared shape can be produced at all, so that a binding kind outside the published set, a
lifetime outside it, or a singleton capturing a per-request dependency is named before a host
is built.

#### Acceptance Criteria

1. WHEN a Provider Descriptor in a Definition Set is a Satisfiable Provider, THE Registry
   Package SHALL report no Diagnostic for that Provider Descriptor.
2. IF a Provider Descriptor records a Binding Kind outside the published set of Binding
   Kinds, THEN THE Registry Package SHALL report a Diagnostic naming the Definition Identity
   and the recorded Binding Kind.
3. IF a Provider Descriptor records a Scope outside the published set of Scopes, THEN THE
   Registry Package SHALL report a Diagnostic naming the Definition Identity and the recorded
   Scope value.
4. IF a Definition Set holds a Lifetime Escape, THEN THE Registry Package SHALL report a
   Diagnostic naming the Definition Identity at the Process Lifetime, the Definition Identity
   at the Request Lifetime and the position of the Injection List entry joining them.
5. WHERE a Provider Descriptor records a class binding and carries an empty Injection List,
   THE Registry Package SHALL report that Provider Descriptor as a Satisfiable Provider.
6. IF a Provider Descriptor records a factory binding and carries no Injection List entry
   while the Provider Descriptor's Registration Scope declares that factory binding as
   requiring an Injection List, THEN THE Registry Package SHALL report a Diagnostic naming
   the Definition Identity.
7. THE Registry Package SHALL determine each condition named in criteria 6.2, 6.3 and 6.4
   from the Structural Halves of the Definition Set alone.

### Requirement 7: The registry and the host report one condition one way

**User Story:** As a Consumer Author who hits a wiring failure at build time and again at run
time, I want both reports to carry the same code and the same fields, so that I know I am
looking at one problem rather than two.

#### Acceptance Criteria

1. THE Diagnostic Catalogue SHALL assign one Diagnostic Code to each condition the Registry
   Package reports and to each condition the Host reports at construction.
2. THE Diagnostic Catalogue SHALL record for each Diagnostic Code the ordered fields a report
   of that Diagnostic Code carries.
3. THE Diagnostic Catalogue SHALL record for each Diagnostic Code a marking stating whether
   the condition is a Statically Detectable Condition or a Construction-Time Condition.
4. WHEN the Registry Package reports a Diagnostic, THE Registry Package SHALL report the
   Diagnostic Code the Diagnostic Catalogue assigns to the condition and the ordered fields
   the Diagnostic Catalogue records for that Diagnostic Code.
5. WHEN the Host rejects construction for a condition the Diagnostic Catalogue names, THE
   Host SHALL report the Diagnostic Code the Diagnostic Catalogue assigns to that condition
   and the ordered fields the Diagnostic Catalogue records for that Diagnostic Code.
6. WHILE a Definition Set holds a Construction-Time Condition and holds no Statically
   Detectable Condition, THE Registry Package SHALL report an empty set of Diagnostics for
   that Definition Set.
7. IF the Registry Package reports a Diagnostic Code absent from the Diagnostic Catalogue,
   THEN THE Workspace Quality Gate SHALL report a failure naming that Diagnostic Code.
8. IF the Host reports at construction a Diagnostic Code absent from the Diagnostic
   Catalogue, THEN THE Workspace Quality Gate SHALL report a failure naming that Diagnostic
   Code.
9. IF a Diagnostic Code the Diagnostic Catalogue marks as a Statically Detectable Condition
   is reported by the Host and is not reported by the Registry Package for one Definition
   Set, THEN THE Workspace Quality Gate SHALL report a failure naming that Diagnostic Code.

### Requirement 8: A failure is a named chain, not a stack trace

**User Story:** As a Consumer Author, I want a cycle reported as an ordered list of names and
every failing condition reported rather than the first one, so that I can see which link to
defer and how much is wrong in one pass.

#### Acceptance Criteria

1. WHEN the Registry Package reports a cycle among the References of a Definition Set, THE
   Registry Package SHALL report the cycle as an Ordered Chain of Definition Identities
   beginning and ending with the same Definition Identity.
2. WHEN the Registry Package reports a cycle among the declared imports of the Registration
   Scopes in a Definition Set, THE Registry Package SHALL report the cycle as an Ordered
   Chain of Registration Scope names beginning and ending with the same Registration Scope
   name.
3. WHERE a cycle among the References of a Definition Set contains a Reference carrying a
   Deferred Reference marking, THE Registry Package SHALL report the Definitions
   participating in that cycle as Satisfiable Providers.
4. WHEN a Definition Set holds more than one failing condition, THE Registry Package SHALL
   report one Diagnostic for each failing condition.
5. WHEN the Registry Package reports more than one Diagnostic for a Definition Set, THE
   Registry Package SHALL order the Diagnostics by Definition Identity.
6. WHEN the Registry Package validates a Definition Set in which each Provider Descriptor is
   a Satisfiable Provider and each Reference resolves, THE Registry Package SHALL report an
   empty set of Diagnostics.
7. WHERE a Definition carries a Definition Origin, WHEN the Registry Package reports a
   Diagnostic concerning that Definition, THE Registry Package SHALL report that Definition
   Origin.
8. IF the Registry Package reports a Diagnostic, THEN THE Registry Package SHALL report the
   message the Diagnostic Catalogue records for that Diagnostic Code in place of a call stack
   of the Registry Package's own functions.

### Requirement 9: One vocabulary, one verdict, across both members

**User Story:** As a Compiler Author, I want the registry's verdict on an artifact to equal
its verdict on the definitions the artifact was written from, so that validating early and
validating late cannot disagree about the same set.

#### Acceptance Criteria

1. WHEN the Registry Package validates the IR Entries of an IR Artifact, THE Registry Package
   SHALL report the Diagnostic Codes and field values it reports for the Definition Set that
   IR Artifact was written from.
2. THE IR Package SHALL record as an IR Entry's Definition Identity the string the Registry
   Package records as that Definition's Definition Identity.
3. WHEN a Definition Set is offered for IR Artifact production and the Registry Package
   reports an empty set of Diagnostics for that Definition Set, THE IR Package SHALL write
   the IR Artifact.
4. IF a Definition Set is offered for IR Artifact production and the Registry Package reports
   one or more Diagnostics for that Definition Set, THEN THE IR Package SHALL reject the
   write and report each reported Diagnostic Code.
5. THE Registry Package SHALL declare the IR Package among its workspace-local dependencies.
6. IF the IR Package declares a dependency on the Registry Package, THEN THE Workspace
   Quality Gate SHALL report a failure naming both members.
7. IF the IR Package and the Registry Package each declare a dependency on the other, THEN
   THE Workspace Quality Gate SHALL report a failure naming both members.

### Requirement 10: Both members join the workspace on this repository's terms

**User Story:** As a Package Author, I want each new member to arrive conforming to the
repository's recorded shape, so that a reviewer spends the review on the IR and the registry
rather than on manifest and layout defects.

#### Acceptance Criteria

1. THE IR Package SHALL define scripts named `build`, `typecheck`, `lint`, `test`, `format`,
   `format:check` and `clean`.
2. THE Registry Package SHALL define scripts named `build`, `typecheck`, `lint`, `test`,
   `format`, `format:check` and `clean`.
3. THE IR Package SHALL reference each external dependency through a catalog entry declared
   in the workspace's central version catalog.
4. THE Registry Package SHALL reference each external dependency through a catalog entry
   declared in the workspace's central version catalog.
5. THE IR Package SHALL carry a `README.md`, an `AGENTS.md`, a `CHANGELOG.md`, a `LICENSE`
   and a `turbo.jsonc` declaring the library tier tag.
6. THE Registry Package SHALL carry a `README.md`, an `AGENTS.md`, a `CHANGELOG.md`, a
   `LICENSE` and a `turbo.jsonc` declaring the library tier tag.
7. THE IR Package SHALL present the source shape this repository's accepted archetype for a
   platform-primitive member prescribes.
8. THE Registry Package SHALL present the source shape this repository's accepted archetype
   for a platform-primitive member prescribes.
9. THE IR Package SHALL place each test file in a `__tests__` directory inside the folder
   holding the code that test exercises.
10. THE Registry Package SHALL place each test file in a `__tests__` directory inside the
    folder holding the code that test exercises.
11. IF a top-level export of the IR Package or of the Registry Package carries no
    documentation block, THEN THE Workspace Quality Gate SHALL report a failure naming that
    export.
12. IF the IR Package or the Registry Package pins a literal version for an external
    dependency, THEN THE Workspace Quality Gate SHALL report a failure naming that
    dependency.

### Requirement 11: Every stated behaviour is demonstrated

**User Story:** As a Reviewer, I want each behaviour this document names to be demonstrated by
an executable test, so that agreement between the two validators is proved rather than
asserted.

#### Acceptance Criteria

1. THE IR Package SHALL carry an executable test demonstrating the write-and-read-back
   equality stated in criterion 3.6.
2. THE IR Package SHALL carry an executable test demonstrating each rejection stated in
   criteria 1.7 through 1.10.
3. THE IR Package SHALL carry an executable test demonstrating each rejection stated in
   criteria 2.4, 2.5 and 2.6.
4. THE Registry Package SHALL carry, for each Diagnostic Code the Diagnostic Catalogue marks
   as a Statically Detectable Condition, an executable test demonstrating the Registry
   Package reporting that Diagnostic Code.
5. THE Registry Package SHALL carry an executable test demonstrating that the Registry
   Package and the Host report equal Diagnostic Codes and equal field values for a Definition
   Set holding the condition stated in criterion 5.3.
6. THE Registry Package SHALL carry an executable test demonstrating that the Registry
   Package and the Host report equal Diagnostic Codes and equal field values for a Definition
   Set holding the condition stated in criterion 5.4.
7. THE Registry Package SHALL carry an executable test demonstrating that the Registry
   Package and the Host report equal Diagnostic Codes and equal field values for a Definition
   Set holding the condition stated in criterion 8.1.
8. THE Registry Package SHALL carry an executable test demonstrating that the Registry
   Package and the Host report equal Diagnostic Codes and equal field values for a Definition
   Set holding the condition stated in criterion 8.2.
9. THE Registry Package SHALL carry an executable test demonstrating the equality of verdicts
   stated in criterion 9.1.
10. WHEN the repository's `verify` command runs, THE Workspace Quality Gate SHALL report the
    `format:check`, `lint`, `typecheck`, `test` and `build` tasks of the IR Package and of the
    Registry Package as passing.
11. IF one of the tests named in criteria 11.5 through 11.8 is absent, THEN THE Workspace
    Quality Gate SHALL report a failure naming the missing condition.

## Non-Functional Requirements

### Requirement 12: Determinism, isolation and dependency cost

**User Story:** As a Package Author, I want validation and artifact production to depend only
on their input and to cost no dependency beyond the definition vocabulary, so that a
difference between two runs is a real difference and neither member is expensive to depend
on.

#### Acceptance Criteria

1. WHEN the Registry Package validates one Definition Set twice within one process, THE
   Registry Package SHALL report the same Diagnostics in the same order on both validations.
2. WHEN the Registry Package validates a Definition Set, THE Registry Package SHALL reach no
   network endpoint.
3. WHEN the Registry Package validates a Definition Set, THE Registry Package SHALL read no
   file outside the Definition Set supplied to it.
4. WHEN the Registry Package validates a Definition Set holding 1,000 Definitions, THE
   Registry Package SHALL report the Diagnostics within 1 second at the 95th percentile on
   the repository's continuous-integration runner.
5. THE IR Package SHALL limit its published runtime dependencies to the members declaring the
   definition vocabulary and the schema vocabulary.
6. IF the IR Package declares a published runtime dependency outside the set named in
   criterion 12.5, THEN THE Workspace Quality Gate SHALL report a failure naming that
   dependency.
7. IF the Registry Package declares a published runtime dependency outside the set named in
   criterion 12.5 taken together with the IR Package, THEN THE Workspace Quality Gate SHALL
   report a failure naming that dependency.

## Assumptions

1. **Duplicate detection is scoped to a Registration Scope, not to the whole Definition
   Set.** Criterion 4.4 accepts two Definitions with equal Definition Identity in two
   different Registration Scopes. Assumed because spec 002 criterion 5.4 makes creating two
   Provider Definitions with equal Token Identity succeed, and spec 004 criterion 5.3 makes a
   host resolve a token registered by two modules to the one the requesting module imports. A
   registry that flagged that as a duplicate would contradict both. If the intent is that a
   Definition Identity is globally unique, criteria 4.2, 4.4 and 4.5 all change and spec 004
   criterion 5.3 becomes unreachable.
2. **Provider validation means four checks**: the Binding Kind is in the published set, the
   Scope is in the published set, each Injection List entry resolves under visibility, and a
   Process-Lifetime provider does not capture a Request-Lifetime provider (the Lifetime
   Escape of criterion 6.4). ADR-0007 names "provider validation" as the registry's third job
   and defines it nowhere. The fourth check is the one a reviewer may want to drop — it is
   the only one of the four whose failure mode is a correctness bug rather than an
   impossibility — and dropping it removes criterion 6.4 and the Lifetime Escape glossary
   entry cleanly.
3. **The Diagnostic Catalogue cannot live in the Registry Package.** Spec 004 criterion 13.2
   limits the Application Package's published runtime dependencies to the Container Package
   and the Contracts Package, so a Host cannot depend on `@stackra/registry` to reach the
   vocabulary it reports against. The member the Catalogue lands in is `design.md`'s
   decision; the constraint it must satisfy is recorded here. If the resolution is instead to
   widen spec 004 criterion 13.2, that is a change to spec 004, not to this document.
4. **Two upstream specs already name one value two ways.** Spec 002's Glossary defines
   `Provider Definition`; spec 004's Glossary defines `Provider Descriptor` and says its
   shape is fixed by spec 002. They are the same value. This document uses `Provider
Descriptor` and records the collision; reconciling the two upstream glossaries is
   `docs-governance` work and would be a one-word change to whichever spec is judged wrong.
   It is worth doing, because a spec whose central requirement is that one condition has one
   name is a poor place to inherit two names for one value.
5. **Both members are the platform archetype, and ADR-0036's trigger table disagrees.** That
   table records the **runtime** archetype as becoming binding when "ADR-0007's `ir`,
   `registry` or `compiler` members exist and have a consumer". Applying the standards page's
   own nine-question procedure, neither member executes a definition produced elsewhere — the
   IR Package describes and the Registry Package judges — so question 9 selects **platform**
   for both. Assumed: the trigger row is about `compiler` and names its two upstream members
   loosely. Landing this spec therefore fires a trigger for an archetype that neither member
   it creates belongs to, which is an ADR-0036 amendment rather than a spec decision.
6. **`@stackra/schema` does not exist and its spec is unwritten.** The roadmap makes 011
   depend on 010, whose directory is empty. This document is written so that it does not
   depend on a particular schema language: no criterion says how a field's type is described,
   only that a field is recorded. If spec 010 decides the IR Entry's field types must be
   expressed in the schema vocabulary, criteria 1.1 and 1.2 gain a constraint rather than
   changing.
7. **An IR Version is a single integer, not a semantic version pair.** Assumed because the
   only questions Requirement 2 asks of it are "is it inside the supported range" and "is it
   greater than before", and a pair would invite a compatibility policy nobody has written.
   Criterion 2.7 makes every shape change increment it, which is deliberately coarse: an
   additive change bumps the version even though a reader could have tolerated it.
8. **The registry collects diagnostics rather than throwing on the first one** (criterion
   8.4). This differs from spec 002's Assumption 7, which records definition-time rejections
   as thrown by the definition call itself. The difference is intended: a definition function
   validates one definition and a registry validates a set, and a set with four problems
   reported one run at a time is four runs.
9. **A Definition Origin is supplied by the producer of the Definition Set, not derived by
   the Registry Package or the IR Package.** Every criterion that mentions it is `WHERE`-
   guarded for that reason. Deriving an origin would require either a stack capture at
   definition time or a build-tool transform, and both are `design.md`'s to propose if a
   reviewer wants origins to be mandatory.
10. **The 1,000-Definition, 1-second bound in criterion 12.4 is a placeholder for review.** It
    is stated as a number because an unmeasurable performance requirement is worse than a
    wrong one, and no measurement exists yet — there is no registry to measure. A reviewer
    who knows the expected size of a real Definition Set should replace both numbers.
11. **This document decides nothing about how an IR Artifact is stored or transported.** A
    committed file, a build-cache entry and an in-memory value all satisfy "a Serializable
    Representation". If a reviewer wants the artifact committed, ADR-0023's provenance marker
    and drift-gate pattern is the shape to follow, and criterion 2.8 already assumes a
    committed reference artifact exists for the version drift check.
12. **The four parity conditions of criteria 11.5 through 11.8 are the ones spec 004 states
    explicitly** — export-set violation (004 criterion 5.4), unregistered reference (004
    criterion 5.5), a provider cycle (004 criterion 6.4) and a module-import cycle (004
    criterion 6.3). If spec 004 gains a fifth construction-time rejection that is statically
    detectable, criterion 7.9's gate catches the omission, but a fifth test in Requirement 11
    would be the better fix.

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
