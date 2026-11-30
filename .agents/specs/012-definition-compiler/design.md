# Design Document

## Overview

The compiler is a pipeline with five stages and exactly one filesystem write phase, and
almost every decision below follows from putting the write phase last. Stages one through
four — **intake**, **lower**, **plan**, **render** — are pure functions ending in a complete
set of `(path, bytes)` pairs held in memory. Stage five, **reconcile**, is the only code that
touches a disk: it reads what is already at each path, classifies it, and either commits
every artefact or commits none. A run that cannot complete has produced a diagnostic before
a byte was staged, which is how Requirement 9's no-partial-emit guarantee is obtained without
a transaction manager: the overwhelming majority of failures happen where there is nothing
to roll back.

What the compiler emits is **wiring, never logic**. ADR-0031 fixes `services/<product>/<name>`
as wiring only and `packages/<product>/<name>` as the four authored layers. A generated
endpoint module resolves one use case from the composed application, calls it, and returns
the result — two statements. That is not a style preference; it is the observable test for
whether the boundary held. This design makes it a bound a test can fail: every emitted
artefact is an instantiation of one of six fixed template skeletons, an IR Entry contributes
identifiers, string literals and repetitions of a fixed fragment and never a statement, and
no emitted file contains a conditional, a loop or a `try`. If a generated file is ever big
enough to step through in a debugger, logic has leaked out of the authored package and the
Template Closure property has already failed.

Generated output lands **in the committed service tree**, not in an ignored build root. The
decisive reason is `~encore/clients`: Encore's typed cross-service clients resolve only from
inside the Encore application, so a generated adapter in an ignored tree could not be imported
by anything and the port it satisfies could never be bound. Committing the output has a second
consequence this design leans on heavily — the emitted API surface of a product is visible in
a merge request diff, which is the only reason reviewing generated code is worth anyone's
time. That in turn makes determinism load-bearing rather than decorative: a diff that changes
because the compiler ran is a diff nobody reads twice.

The generated layer is the **only** code that knows Encore exists. An authored package declares
a cross-service dependency as a port in `application/ports/` and binds nothing; the compiler
emits a client adapter that imports `~encore/clients` to satisfy that port, plus a transport
module that binds it. This is what keeps `.oxlintrc.jsonc`'s existing ban on `encore.dev` inside
`packages/*/*/src/{core,application}/**` from being a rule people route around: there is nowhere
in an authored package that would ever need the import.

Finally, the compiler **has no opinions about validity**. The registry decides whether a
definition set is well formed; the IR package decides what a lowered representation looks like
and refuses to write one for a set the registry rejected. The compiler's contribution to the
verdict is zero new rules — it accepts a verdict, re-reports the registry's own diagnostics
verbatim when the verdict names a defect, and adds nothing. Every diagnostic the compiler
raises on its own authority concerns _emission_: a path, a topology, a product boundary, an
authority boundary. None concerns wiring correctness.

**Approach:** A five-stage pure pipeline (`intake → lower → plan → render → reconcile`) inside
`packages/os/compiler`, driven by a thin repository script that discovers one product's service
members, emitting six fixed templates into the committed service tree under an ADR-0023
provenance regime, with the whole thing gated by a `--check` run inside `pnpm verify`.

**Key trade-off:** Committed generated output buys reviewability and makes `~encore/clients`
reachable; it costs a permanent obligation that every emitted byte be deterministic down to
formatter output, because any nondeterminism becomes a phantom diff in someone's merge request
and then a failing gate nobody can reproduce. The design pays that cost up front — a banned-API
lint over the renderer, an explicit total order, canonical JSON, and a formatter fixed-point
assertion — rather than discovering it in CI.

**Research summary:**

This section records what was verified against the working tree and the installed dependency
set on 2026-09-24, including several places where `requirements.md`'s Discovery is now stale.

**`requirements.md` Discovery is stale in six places; two change a decision.**

- **There is no `services/academorix/academy`, and there are no Encore services at all.**
  Commit `9bb9a6f` ("remove the academy package and the example members") deleted it together
  with `hello-go`, `hello-py` and `test-service`. `services/academorix/` is an empty directory;
  `services/figentra/` holds only a `.DS_Store`. `find . -name encore.app` returns nothing and
  the only `encore.service.ts` anywhere in the tree is
  `tools/scaffold/templates/services/encore/encore.service.ts`, which is a template, not a
  member. **Both product applications are greenfield.** Discovery's "One Encore service member
  exists and belongs to no application" and its description of "a live inconsistency" are both
  false now. This changes Requirements Open Question 4 — see Open Question 9 below.
- **`.agents/specs/010-schema-definition/` and `.agents/specs/011-ir-and-registry/` are no
  longer empty.** 010 carries `requirements.md` and `design.md`; 011 carries `requirements.md`
  (66 KB). Discovery's statement that spec 011's requirements "could not be read here" no longer
  holds, and this design was written against them. Several of `requirements.md`'s Assumptions
  are discharged by that reading rather than carried — see **Assumptions discharged** below.
- **`tools/scripts/validate-repository.mjs` does know about Encore topology.** Discovery lists
  what the Validator checks and omits `MISSING_ENCORE_APP` (`validate-repository.mjs`, the
  `checkEncoreApplications` function and its exported pure half `encoreManifestFindings`), which
  implements ADR-0033: a product directory containing at least one `encore.service.ts` and no
  `encore.app` is a reported finding. Discovery's narrower claim — that the Validator has no
  concept of an emission path, a provenance marker or a compiler — remains true.
- **ADR-0039 postdates `requirements.md`.** `defineHost` is removed; `defineApplication(rootModule, options)`
  constructs through `ApplicationFactory`; construction validates and performs no side effect;
  `start()` runs hooks; `options` holds exactly `onDiagnostic` and `enableShutdownHooks`; an
  application declares no transports and binds no port. Its Consequences name the generated
  `services/<product>/<name>/encore.service.ts` as the thing that calls `defineApplication` and
  `start()`. `requirements.md` never names either verb, so nothing in it breaks — but the shape
  of the emitted entry point is now fixed rather than open.
- **The scaffold template carries a claim ADR-0033 already falsified.** The header comment in
  `tools/scaffold/templates/services/encore/encore.service.ts` reads "The app-level gateway
  (CORS, authHandler) is declared once in `services/encore.app`". That path was deliberately
  deleted; ADR-0033 puts the manifest at `services/<product>/encore.app`. This is independent
  evidence bearing on Requirements Open Question 6 — see Open Question 1.
- **The compiler's input shape is moving under it in two ways, one decided and one landing.**
  `requirements.md`'s Amendment (2026-09-24) records that ADR-0038 adds `defineKeyed` as a fourth
  binding kind and that spec 013 owns it; spec 013's Introduction states that the **Key Table is
  structure**, so it serializes and a compiler reads it. Separately, spec 002's `inject` field is
  being reshaped from `readonly string[]` to `readonly { token: string | null; optional: boolean }[]`
  — a reshape, not a widening: `DefinitionStructure` keeps six fields, and a proposed seventh
  (`optional: readonly number[]`) and a `null`-sentinel-plus-parallel-array encoding were both
  rejected. Spec 002 is at stage `tasks` and its owner is amending `design.md` and `tasks.md`
  now, so `.agents/specs/002-definition-primitives/design.md:341` will read `readonly string[]`
  for a while yet. **This design is written against the reshaped form**; see "Injection entries,
  and the field-set policy" under Components.

**What Discovery did not reach, and this design needed.**

- **Spec 011 puts the IR _write operation_ in the IR Package, not the lowering in the
  compiler.** Its Glossary gives `@stackra/ir` "the content of an IR Artifact, its version
  contract, and the operations that write one and read one back", and criterion 9.3 reads "WHEN
  a Definition Set is offered for IR Artifact production and the Registry Package reports an
  empty set of Diagnostics …, THE IR Package SHALL write the IR Artifact." Criterion 9.5 makes
  the Registry Package depend on the IR Package and 9.6 forbids the reverse. So the direction is
  `compiler → registry → ir`, and the compiler _drives_ a write it does not implement. This
  satisfies `requirements.md` criterion 3.1 as written — the Compiler Package produces one IR
  Document, using the IR Package's writer — and it discharges Assumption 1 in a way Assumption 1
  did not anticipate (it guessed the alternative was the registry).
- **Vocabulary collision, bound rather than reconciled.** `requirements.md` says **IR Document**;
  spec 011 says **IR Artifact**. They are one value. This document uses `IR Document` because it
  is the term `requirements.md`'s criteria are written in, and records the binding in the
  Glossary. Reconciling the two is `docs-governance` work, not this design's.
- **The Diagnostic Catalogue has no decided home.** Spec 011's Assumption 3 rules out the
  Registry Package (spec 004 criterion 13.2 limits the Application Package's runtime
  dependencies to Container and Contracts, and a Host must report against the same catalogue).
  `@stackra/contracts` is the only member every party may depend on, and it is already an
  allowed dependency under `requirements.md` criterion 1.2. This design assumes that home and
  names the assumption — Open Question 5.
- **Encore 1.58.6's actual surface**, read from
  `node_modules/.pnpm/encore.dev@1.58.6/node_modules/encore.dev/`:
  - `service/mod.ts` — `class Service { constructor(name: string, cfg?: ServiceConfig) }`,
    `ServiceConfig { middlewares?: Middleware[] }`. Its own doc comment: "It must be called from
    files named `encore.service.ts`, to enable Encore to efficiently identify possible service
    definitions." This is what forces the `new Service("name")` literal into the generated file
    and forbids putting it behind a helper.
  - `api/mod.ts` — `api(options: APIOptions, fn)` with `APIOptions { method, path, expose, auth,
bodyLimit, tags, sensitive }`, plus `api.raw`. `path` defaults to
    `/<service-name>.<endpoint-name>` when unspecified; `expose` and `auth` default to `false`.
    Every one of those seven option fields is a serializable scalar or array of scalars, which is
    why an endpoint lowers cleanly into an IR Entry and back out into a literal options object.
  - `api/gateway.ts` — `class Gateway { constructor(cfg: GatewayConfig) }` with
    `GatewayConfig { authHandler?: AuthHandlerBrand }` and **nothing else**. `auth/mod.ts`
    exposes `authHandler(fn)` returning a branded function.
  - **Consequence, and it contradicts a criterion.** `requirements.md` criterion 5.2 requires the
    emitted **authentication-handler** configuration to be confined to the Application Manifest.
    Under Encore 1.58.6 an auth handler is a _branded function passed to a `Gateway` constructor
    in TypeScript_. It cannot live in a JSON manifest at all. Criterion 5.2 is not satisfiable as
    written. See Open Question 6 for the reading this design adopts and Property 14 for what is
    enforced instead.
- **`encore.app`'s key set could not be verified from the installed package.** `encore.dev@1.58.6`
  ships no schema, no parser and no documentation for the manifest — it is read by the `encore`
  CLI, which is not a workspace dependency. The manifest's key set and its tolerance for a
  comment are therefore the one part of this design resting on unverified external behaviour, and
  both are raised as blocking Open Questions (2 and 7) with a named spike rather than assumed.
- **`pnpm verify` is the fixed chain `turbo run format:check lint typecheck test build && pnpm validate && pnpm test:tools && pnpm ci:lint && pnpm ci:check && pnpm scaffold:check && pnpm agents:check && pnpm spec:lint && pnpm spec:status --check && pnpm imports:check`** (root `package.json`). Nothing discovers a check; a new one is added to that string.
- **`pnpm validate`'s structural half is narrowly scoped.** `validate-repository.mjs` defines
  `const STRUCT_SCOPE = ["packages/os/contracts", "packages/os/metadata", "packages/os/testing"]`
  and its own comment records the scoping as deliberate. **Adding `packages/os/compiler` to the
  workspace does not bring ADR-0010's file-naming and export discipline under a check.** This
  design does not claim otherwise; the Applicable Standards table says "review" for that row and
  Open Question 8 names the decision.
- **There is no check for a product literal in a shared package.** `grep` for `figentra` /
  `academorix` in `validate-repository.mjs` finds only a doc string and a comment. `.oxlintrc.jsonc`'s
  `no-restricted-imports` blocks `packages/*` importing `services/*` and enforces layer direction,
  but says nothing about literals. Criterion 1.6 therefore requires a check that does not exist —
  this design specifies it (Component 8) rather than assuming it.
- **`agents-sync.mjs` is the working reference**, read in full for its marker mechanism. Its
  marker is a single exact string, `<!-- generated from <source> by tools/scripts/agents-sync.mjs — edit the source, not this file -->`;
  `isOurGeneratedContent` is `content.includes(provenanceLine(sourceRel))`; classification is
  `current` (`current === rendered`) → `conflict` (marker absent) → `drift` (`--check`) → repair.
  Note the order: **equality is tested before the marker is looked for**, so a hand-authored file
  that happens to be byte-identical to fresh output is reported as up-to-date rather than as a
  conflict. This design copies that order deliberately (Component 6) — the alternative reports a
  conflict for a file nothing would have changed.
- **Prior art considered and rejected.** _Ignored build directory_ (what most codegen does) —
  rejected on `~encore/clients` reachability and on losing reviewability, which is `requirements.md`
  Assumption 2. _A separate checksum manifest_ instead of in-file markers — rejected by ADR-0023
  explicitly ("a separate checksum manifest is itself a second source of truth"). _Emitting through
  the TypeScript compiler API or `ts-morph`_ — rejected: a printer's output is a function of its
  own version and its formatting defaults, so determinism would be pinned to a transitive
  dependency's minor release, and criterion 12.3 caps runtime dependencies at three members
  anyway. Templates are string concatenation over a fixed skeleton. _Writing through a `git`
  index or a worktree transaction_ — rejected: it would make the compiler require a git
  repository, and the concurrency hazard named in `.agents/rules/concurrent-sessions.md` is
  about the index specifically.

## Applicable Standards

| Standard                                                              | Governs                                                                                             | Enforced by                                                                       |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0023-generated-artifacts.md`                       | provenance marker, drift-versus-conflict, never-overwrite, `--check` inside `verify`                | `pnpm compile:check` inside `pnpm verify` (this design adds it)                   |
| `apps/academorix/docs/src/adr/0033-one-encore-application-per-product.md`        | one application per product; manifest at `services/<product>/encore.app`; Encore's gateway only     | `pnpm validate` (`MISSING_ENCORE_APP`) plus Properties 13 and 14                  |
| `apps/academorix/docs/src/adr/0039-one-application-verb-and-its-options.md`      | the emitted entry point: `defineApplication` + `start()`, no transports, opt-in shutdown hooks      | review; the golden corpus test pins the emitted call shape                        |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`                  | Decision 4 — only the structural half crosses into a compiled representation; clarification 2       | Property 9; `@stackra/ir` criterion 1.7–1.10 reject a function or class reference |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`             | definition verbs return inert data holding no function reference                                    | Property 9                                                                        |
| `apps/academorix/docs/src/adr/0031-service-package-pairing.md`                   | `services/<product>/<name>` is wiring only; the capability lives in the paired package              | Property 11 (Template Closure) and the Wiring Budget                              |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                         | `compiler`, `ir`, `registry`, `schema` as four separate `packages/os/*` members                     | `pnpm validate` (member placement, tier tag)                                      |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`           | archetype selection; the **runtime** archetype's trigger fires on this member                       | review — see Open Question 10                                                     |
| `apps/academorix/docs/src/adr/0021-tier-dependency-direction.md`                 | `tier:lib` may not depend on `tier:service`                                                         | `pnpm turbo boundaries` (CI only today — see Open Question 11)                    |
| `apps/academorix/docs/src/adr/0006-orm-direction.md`                             | no global registry; compiling one product must not resolve every member                             | Property 18                                                                       |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`         | file naming and export discipline inside `packages/os/compiler`                                     | **review** — `STRUCT_SCOPE` excludes this member (Open Question 8)                |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                    | one public barrel; no deep imports into the compiler                                                | review                                                                            |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                       | `src/__tests__/` placement, matching `@stackra/contracts`                                           | review                                                                            |
| `apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md` | the module header on every authored **and every emitted** file                                      | `pnpm validate` (`doc-standard.mjs`) for authored source; Property 6 for emitted  |
| `.agents/rules/versions.md`                                           | every dependency version is a catalog reference                                                     | `pnpm validate`                                                                   |
| `.agents/rules/task-vocabulary.md`                                    | `build · typecheck · lint · test · format · format:check · clean`; `compile` is a **new** name      | `pnpm validate` — see Open Question 12                                            |
| `.agents/rules/workspace-layout.md`                                   | `packages/os/*` placement, `@stackra` scope, `tier:lib` tag, no product literal in a shared package | `pnpm validate` for placement; **nothing** for the literal (Component 8 adds it)  |
| `.agents/rules/concurrent-sessions.md`                                | the compiler writes into a working tree other sessions share                                        | review; Property 4 is the mechanical half                                         |

**Unenforced standards are a finding, not a footnote.** Four rows above say "review" for
something mechanically checkable, and each is carried into Open Questions: ADR-0010's scope
(OQ 8), ADR-0036's archetype trigger (OQ 10), ADR-0021's boundary check not being in `verify`
(OQ 11), and the new `compile` task name against the closed task vocabulary (OQ 12).

## Glossary

Inherits every term from `requirements.md`. These are the terms this document adds, plus the
two bindings it makes between vocabularies.

| Term                          | Definition                                                                                                                                                                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| IR Document                   | `requirements.md`'s term. Bound here to spec 011's **IR Artifact**: one value, two spellings. This document uses `IR Document`.                                                                                                |
| Provider Definition           | Spec 002's spelling. Bound here to spec 011's and spec 004's **Provider Descriptor**: one value, two spellings. This document uses `Definition` where the kind does not matter.                                                |
| Compilation Driver            | `tools/scripts/compile.mjs`. Discovers a Product's service members, loads each paired package's definition entry point, and invokes the Compiler Package once per Product. The Compiler Package itself discovers nothing.      |
| Emission Plan                 | The complete, ordered set of Planned Artefacts for one Compilation Run, produced before any filesystem write and holding every byte that would be written.                                                                     |
| Planned Artefact              | One entry of an Emission Plan: an Emission Path, the full rendered bytes for that path, and the ordered list of Definition Identities that contributed content to it.                                                          |
| Artefact State                | The classification of the file currently at one Emission Path: **Absent**, **Current**, **Drift** or **Conflict**.                                                                                                             |
| Reserved Name Set             | The fixed set of paths inside one Encore Service's directory that the Compiler Package may write: `encore.service.ts`, `transport.ts`, `api/*.ts`, `clients/*.ts`. A path outside this set is never an Emission Path.          |
| Template Skeleton             | One of six constant strings with named substitution slots. Every Target Artefact is one Template Skeleton with its slots filled by identifiers, string literals, or repetitions of a fixed fragment.                           |
| Wiring Budget                 | The per-template line and statement bounds, and the banned-syntax list, that make "this file contains logic" a test failure rather than a reviewer's judgement.                                                                |
| Gateway Artefact              | The single emitted TypeScript file per Product holding `new Gateway({ authHandler })`. Named separately from the Application Manifest because Encore 1.58.6 puts the auth handler in code and the CORS policy in the manifest. |
| Gateway Host Service          | The one Encore Service of a Product inside whose directory the Gateway Artefact is emitted, named by the Product's application definition.                                                                                     |
| Transport Module              | The emitted `transport.ts` of one Encore Service: a module definition binding each generated Client Adapter to the port token the authored package declared and left unbound.                                                  |
| Client Adapter                | An emitted `clients/<name>.ts` satisfying a port declared in an authored package's `application/ports/`, implemented by calling `~encore/clients`. The only generated kind that names Encore's client surface.                 |
| Commit Phase                  | The final stage of a Compilation Run: staged writes to sibling temporary paths, then an ordered sequence of atomic renames, with a Rollback Set held for the prefix already renamed.                                           |
| Rollback Set                  | The pre-run bytes of every Emission Path the Commit Phase has already renamed into, retained in memory so an error mid-commit restores the tree to its pre-run content.                                                        |
| Known Structural Field Set    | The set of Structural Half field names the Compiler Package recognises. A field outside the set is a Compilation Diagnostic; a field inside it that no Template Skeleton has a slot for contributes no emitted byte.           |
| Injection Entry               | One element of a Definition's reshaped `inject` list: `{ token: string \| null; optional: boolean }`. A `token` of `null` is a deferred reference — a declared dependency with no identity at definition time.                 |
| Known Injection Entry Key Set | The set of key names an Injection Entry may carry — `token` and `optional`. A key outside the set is a Compilation Diagnostic, on the same rule as an unrecognised Structural Half field.                                      |
| Supported IR Version Range    | The inclusive range of IR Versions this build of the Compiler Package accepts, declared by the Compiler Package and checked against the IR Document's recorded IR Version before lowering proceeds.                            |
| Determinism Harness           | The test fixture that runs one Compilation Run twice in-process with the Definition Set's member order shuffled, and once in a child process with `TZ`, `LANG`, `LC_ALL`, `HOME`, `PWD` and the workspace root path perturbed. |

## Architecture

`@stackra/compiler` is a `packages/os/*` member, scope `@stackra`, tag `tier:lib`, published
from one barrel. Under ADR-0036's nine-question procedure it is the **runtime** archetype —
question 7, "does it execute a definition produced elsewhere", selects it — so its `src/` is
organised **by execution stage**, which is the reference shape ADR-0036 records for that
archetype and the trigger this member fires (Open Question 10).

The member is a library. It discovers nothing, walks no directory to find work, and reads no
file it was not handed a path for. Discovery belongs to the **Compilation Driver**, a
dependency-free script in `tools/scripts/`, for two reasons: ADR-0006 forbids a mechanism whose
operation requires resolving every model in the repository, and a library that walks a workspace
is one that cannot be unit-tested without one. The driver enumerates `services/<product>/*/package.json`,
reads each service member's paired package from its own `dependencies` (the ADR-0031 pairing),
imports that package's definition entry point, and hands the Compiler Package one Definition Set
per Product. A Product whose service directory holds no service member yields no Compilation Run
at all, which is criterion 11.6 and is the state both products are in today.

```mermaid
graph LR
    subgraph authored["authored — packages/&lt;product&gt;/&lt;name&gt;"]
        CORE["core/"]
        APP["application/<br/>use cases + ports"]
        MOD["module definition"]
    end

    subgraph platform["platform — packages/os/*"]
        CONTRACTS["@stackra/contracts<br/>vocabulary + Diagnostic Catalogue"]
        IR["@stackra/ir<br/>IR Document shape + writer"]
        REG["@stackra/registry<br/>validity"]
        COMP["@stackra/compiler<br/>lowering + emission"]
    end

    subgraph driver["repository"]
        DRV["tools/scripts/compile.mjs<br/>product discovery"]
    end

    subgraph emitted["emitted — services/&lt;product&gt;/"]
        MANIFEST["encore.app"]
        SVC["&lt;service&gt;/encore.service.ts"]
        API["&lt;service&gt;/api/*.ts"]
        CLI["&lt;service&gt;/clients/*.ts"]
        TRANS["&lt;service&gt;/transport.ts"]
    end

    MOD --> DRV
    DRV --> COMP
    COMP --> REG
    REG --> IR
    COMP --> IR
    COMP --> CONTRACTS
    REG --> CONTRACTS
    IR --> CONTRACTS
    COMP --> MANIFEST
    COMP --> SVC
    COMP --> API
    COMP --> CLI
    COMP --> TRANS
    API --> APP
    CLI -.->|"~encore/clients"| API
    TRANS --> CLI
```

The one edge that carries the whole boundary argument is `CLI -.-> API`: the generated Client
Adapter is the only place in the entire dependency graph where one service reaches another, and
it does so through Encore's generated client. Nothing in `authored` has an edge to Encore.

### The five stages

```mermaid
sequenceDiagram
    participant D as Compilation Driver
    participant I as intake
    participant L as lower
    participant P as plan
    participant R as render
    participant C as reconcile
    participant FS as working tree

    D->>I: definitionSet, verdict, product, workspaceRoot
    I-->>D: reject if verdict absent / names a defect / implementation half reaches output
    I->>L: ValidatedDefinitionSet
    L->>L: pass A — IR over the authored set
    L->>L: derive transport bindings from cross-service contracts
    L->>L: pass B — registry validates composed set, IR writes the IR Document
    L-->>D: reject if IR Version outside Supported IR Version Range
    L->>P: IR Document
    P->>P: derive every Emission Path; refuse foreign product, absent directory,<br/>second manifest, second application, gateway ahead, Encore-provisioned,<br/>non-Encore deployable, unattributable content
    P-->>D: reject with EVERY diagnostic detected, not the first
    P->>R: ordered Emission Plan (paths only)
    R->>R: fill six Template Skeletons; canonical JSON; marker
    R->>P: Emission Plan, now carrying bytes
    Note over D,FS: nothing has touched the filesystem yet
    P->>C: complete Emission Plan
    C->>FS: read current bytes at every Emission Path
    C->>C: classify Absent / Current / Drift / Conflict
    C-->>D: any Conflict → fail, zero writes
    C-->>D: Check Mode → report Drift and Conflict, zero writes
    C->>FS: stage every changed artefact to <path>.tmp
    C->>FS: rename each staged file into place, in Emission Order
    C-->>C: on error mid-rename, restore the Rollback Set
    C-->>D: CompilationReport
```

### Dependency direction

- `@stackra/compiler` → `@stackra/registry` → `@stackra/ir` → `@stackra/contracts`. One way.
  Spec 011 criteria 9.5, 9.6 and 9.7 fix the registry/IR half; criterion 1.2 of this spec fixes
  the compiler's half at exactly those three members.
- `@stackra/compiler` imports from **no** `@figentra/*` or `@academorix/*` member and contains
  **no** product name as a literal value. Enforced by `pnpm turbo boundaries` for the import half
  (`tier:lib` may not depend on `tier:service`, and no product package is a dependency) and by a
  new Validator rule for the literal half (Component 8), because nothing checks the literal today.
- `@stackra/compiler` is **never** a dependency of any service member. It is a root
  `devDependency` consumed by the Compilation Driver. This is what makes criterion 10.5 —
  no Compilation Run while a Product's application serves requests — a structural fact rather
  than a runtime guard: the compiler is not in the deployed graph at all.
- Emitted code depends on `encore.dev`, `@stackra/application`, `@stackra/container` and the
  authored `@<product>/<name>` package. The **authored package depends on none of Encore**, which
  `.oxlintrc.jsonc` already enforces for `src/core/**` and `src/application/**`.

## Components

### 1. `@stackra/compiler` — the member

**Responsibility:** lower a validated Definition Set into an IR Document and emit Target
Artefacts from it, atomically and deterministically.

**Location:** `packages/os/compiler`, published as `@stackra/compiler`, tag `tier:lib`. Covered
by the existing `packages/os/*` glob in `pnpm-workspace.yaml`; no new glob entry.

**Folder structure** — by execution stage, per ADR-0036's runtime archetype:

```
packages/os/compiler/
├── AGENTS.md                              ← purpose, tier, invariants, PII table ("none")
├── CHANGELOG.md                           ← ADR-0008
├── LICENSE                                ← ADR-0008
├── README.md
├── package.json                           ← exports: { "." } only; deps: ir, registry, contracts
├── tsconfig.json                          ← extends @stackra/typescript-config
├── turbo.jsonc                            ← { "extends": ["//"], "tags": ["tier:lib"] }
├── vitest.config.ts
├── surface.json                           ← export-surface snapshot, as @stackra/contracts carries
└── src/
    ├── index.ts                           ← the only entry point; ADR-0022
    ├── compile.ts                         ← compile(request): Promise<CompilationResult>
    ├── intake/
    │   ├── compilation-request.interface.ts
    │   ├── validated-definition-set.interface.ts
    │   ├── accept.ts                      ← 2.1, 2.4, 2.5
    │   └── structural-half.ts             ← the Known Structural Field Set and the
    │                                          Known Injection Entry Key Set; 2.2, 2.6
    ├── lower/
    │   ├── ir-document.type.ts            ← alias binding IR Document ≡ @stackra/ir's IR Artifact
    │   ├── supported-versions.ts          ← the Supported IR Version Range
    │   ├── derive-transport.ts            ← cross-service contract → Client Adapter + binding
    │   └── lower.ts                       ← pass A, derive, pass B; 3.1, 3.2, 3.3, 3.5
    ├── plan/
    │   ├── emission-plan.interface.ts
    │   ├── planned-artefact.interface.ts
    │   ├── emission-order.ts              ← the total order; 6.3
    │   ├── reserved-names.ts              ← the Reserved Name Set
    │   ├── plan.ts                        ← path derivation; 1.4, 4.2, 4.4, 4.5, 5.1, 5.3, 5.4
    │   └── authority.ts                   ← 5.5, 5.6, 10.2, 10.3, 10.6
    ├── render/
    │   ├── provenance-marker.ts           ← the one marker constant, its writer and its reader
    │   ├── canonical-json.ts              ← sorted keys, 2-space indent, "\n", trailing newline
    │   ├── service-declaration.template.ts
    │   ├── endpoint-module.template.ts
    │   ├── transport-module.template.ts
    │   ├── client-adapter.template.ts
    │   ├── gateway.template.ts
    │   └── application-manifest.template.ts
    ├── reconcile/
    │   ├── artefact-state.enum.ts         ← Absent · Current · Drift · Conflict
    │   ├── classify.ts                    ← 7.3, 7.5, 7.6
    │   ├── commit.ts                      ← stage, rename, roll back; 9.1, 9.6
    │   └── check.ts                       ← Check Mode; 7.8, 7.9
    ├── report/
    │   ├── diagnostic-code.type.ts
    │   ├── compilation-diagnostic.interface.ts
    │   ├── compilation-report.interface.ts
    │   └── compiler.error.ts
    └── __tests__/
        ├── determinism.test.ts
        ├── ownership.test.ts
        ├── atomicity.test.ts
        ├── template-closure.test.ts
        ├── golden/                        ← the committed golden corpus (expected bytes)
        └── fixtures/                      ← synthetic Definition Sets; no product names
```

**Interface** — the whole published surface:

```typescript
/** What one Compilation Run is asked to do. */
export interface CompilationRequest {
  /** The Product this run compiles. Supplied by the caller; never inferred. */
  readonly product: string;
  /** Absolute path to the workspace root. Used to resolve Emission Paths; never rendered. */
  readonly workspaceRoot: string;
  /** The Definitions, and the Registry Package's verdict over them. */
  readonly input: ValidatedDefinitionSet;
  /** Report Drift and Conflict, write nothing. */
  readonly checkOnly?: boolean;
  /** Stop after lowering; report the IR Document and write nothing. Criterion 3.4. */
  readonly stopAfterLowering?: boolean;
  /** Abort and report after this many milliseconds. Criterion 12.2; default 120_000. */
  readonly timeoutMs?: number;
}

/** A Definition Set together with the Registry Package's verdict over it. */
export interface ValidatedDefinitionSet {
  readonly definitions: readonly Definition[];
  readonly scopes: readonly RegistrationScope[];
  /** Absent means unvalidated: criterion 2.4 rejects the run. */
  readonly verdict?: ValidationVerdict;
}

/**
 * Lower a validated Definition Set and emit its Target Artefacts.
 *
 * Performs no filesystem write until every artefact's bytes exist in memory and every
 * Emission Path has been classified. A run that reports any Compilation Diagnostic
 * writes nothing.
 *
 * @throws {CompilerUsageError} When `workspaceRoot` is not an absolute path, or `product`
 * is empty. Programmer error only — every condition `requirements.md` names is reported as
 * a Compilation Diagnostic in the result, never thrown.
 */
export declare function compile(request: CompilationRequest): Promise<CompilationResult>;

/** The outcome of one Compilation Run. A discriminated union; callers branch on `ok`. */
export type CompilationResult =
  | {
      readonly ok: true;
      readonly product: string;
      /** Paths written because they were Absent. */
      readonly created: readonly string[];
      /** Paths rewritten because they were in Drift. Criterion 7.4. */
      readonly repaired: readonly string[];
      /** Paths already Current. */
      readonly unchanged: readonly string[];
      /** Present when `stopAfterLowering` was requested. Criterion 3.4. */
      readonly irDocument?: IrDocument;
    }
  | {
      readonly ok: false;
      readonly product: string;
      /** Every diagnostic detected in this run, ordered. Criterion 9.2. */
      readonly diagnostics: readonly CompilationDiagnostic[];
      /** Emission Paths found in Conflict. Criteria 7.6, 11.4. */
      readonly conflicts: readonly string[];
      /** Emission Paths found in Drift under Check Mode. Criteria 7.8, 11.3. */
      readonly drift: readonly string[];
    };

/**
 * Report which Definitions produced the artefact at one Emission Path. Criterion 8.3.
 * Answered from the Emission Plan, without reading the file.
 */
export declare function originOf(
  plan: EmissionPlan,
  emissionPath: string,
): readonly string[] | undefined;
```

**Failure modes:** every dependency of this member is a pure library; there is no network, no
database and no clock. The only external failure is filesystem I/O, handled in Component 6.

### 2. `intake` — one input, already validated, structural half only

**Responsibility:** accept or reject the Compilation Run's input, adding no validation rule of
its own.

**Location:** `packages/os/compiler/src/intake/`.

**Behaviour.** Three gates, in this order:

```
function accept(request):
    if request.input.verdict is absent:
        return diagnostic CMP_UNVALIDATED naming the Product          # criterion 2.4
    if request.input.verdict names one or more defects:
        for each defect:
            emit the registry's own Diagnostic Code and its ordered
            fields, verbatim, adding no second diagnostic              # criteria 2.3, 2.5
        return those diagnostics
    for each definition in request.input.definitions:
        for each field name in definition.structure:
            if field name not in KNOWN_STRUCTURAL_FIELD_SET:
                emit CMP_UNKNOWN_STRUCTURAL_FIELD with the
                Definition Identity and the field name
        for each entry, index in definition.structure.inject:
            for each key in entry:
                if key not in KNOWN_INJECTION_ENTRY_KEY_SET:
                    emit CMP_UNKNOWN_INJECTION_ENTRY_KEY with the
                    Definition Identity, the index and the key
    return the validated set
```

**The Known Structural Field Set, and why an unknown field is an error.** Spec 002's
`DefinitionStructure` is six fields and stays six: `token`, `kind`, `inject`, `scope`, `durable`,
`aliasOf`. Spec 013 adds the keyed binding, whose **Key Table is structural**, and spec 002 is
reshaping `inject` (below) — so the shape is moving even though the field count is not, and the
compiler's policy about a field it does not recognise is a decision rather than an implementation
detail. The policy is:

- A field **in** the set that no Template Skeleton has a slot for is recorded in the IR Document
  and contributes **no emitted byte**. `durable`, `scope` and `aliasOf` are already in this
  category: they are container-runtime facts, and the container reads them from the authored
  definition at construction, not from generated wiring.
- A field **outside** the set is a Compilation Diagnostic. Not a silent drop, and not a silent
  pass-through. A silent drop means an authored change produced no generated change and no
  message, which is precisely the failure Requirement 8's traceability exists to prevent. A
  silent pass-through means a reviewer reads generated content that no template author ever
  designed, in a file the marker tells them is derived.
- The **versioned** form of the same rule is spec 011's, and it is the one that actually carries
  the growth: criterion 2.7 makes every IR Entry shape change bump the IR Version, and criteria
  2.4/2.5 make a reader outside its Supported Version Range reject with both versions named. The
  compiler declares a Supported IR Version Range (`lower/supported-versions.ts`) and checks it
  before lowering. **A shape change arrives as an IR Version bump, and the compiler fails loudly
  with both numbers until the range is widened deliberately.** The Known Structural Field Set is
  the same guard one level below, for a field that reached the compiler without an IR Version
  change.

#### Injection entries, and the field-set policy one level down

Spec 002's `inject` is being reshaped — not widened — from a flat array of identity strings to an
array of entry objects:

```typescript
/** One declared dependency of a class or factory binding. Spec 002's reshaped `inject` element. */
export interface InjectionEntry {
  /** The Token Identity of the dependency, or `null` for a deferred reference. */
  readonly token: string | null;
  /** Whether resolution may yield nothing without failing. Per entry, not a parallel array. */
  readonly optional: boolean;
}
```

`DefinitionStructure` still has six fields; the proposed seventh (`optional: readonly number[]`)
and the `null`-sentinel-plus-parallel-array encoding were both rejected. Four consequences, each
a stated behaviour rather than an implicit one.

**1. An unrecognised key inside an entry is an error, on the same rule as an unrecognised
structural field.** `KNOWN_INJECTION_ENTRY_KEY_SET` is `{ token, optional }`; a third key raises
`CMP_UNKNOWN_INJECTION_ENTRY_KEY` naming the Definition Identity, the entry's index and the key.
The rule is applied one level down rather than stopping at the top level for exactly the reason
the reshape happened: the meaning now lives _inside_ the entry, so a policy that only guards the
outer object guards nothing. The versioned form is the same as above — a new entry key is an IR
Entry shape change, so spec 011 criterion 2.7 bumps the IR Version and the compiler rejects an
artifact outside its Supported IR Version Range with both numbers named, before it ever reaches
the key scan.

**2. The determinism argument improves and then narrows.** An entry object has two keys in a
fixed declared order, so serialisation order inside an entry is settled rather than being a
property of object-iteration order — which is a real improvement over any encoding whose order
came from `Object.keys`. What remains is the same hazard one level down, and `canonical-json.ts`
handles it the same way: an entry is rendered from an **explicit ordered key list**, never from
iteration. A key outside that list cannot be rendered at all, which is the mechanical reason
policy 1 is an error rather than a pass-through — a pass-through would have to invent an order
for a key nobody declared one for, and that order is precisely what differs between two machines.

**3. `token: null` — what the compiler emits for a dependency it cannot name.** Nothing, and the
absence is deliberate:

- **It is skipped in the Client Adapter derivation, not rejected.** A deferred reference is a
  legitimate authored construct — spec 011 criterion 8.3 makes a cycle containing one satisfiable
  — so rejecting it would make the compiler refuse a set the Registry Package passed, which
  Property 8 forbids. A `null` token names no contract, therefore names no owning service,
  therefore derives no Client Adapter.
- **It contributes no emitted byte anywhere else either.** No Template Skeleton has a slot for an
  injection entry: the container resolves a binding's dependencies at construction from the
  authored definition, and generated wiring never restates an injection list. `optional` is in the
  same position — visible at the point of lowering, useful to the registry and the container, and
  absent from every Target Artefact.
- **It is recorded in the IR Document as `null`.** `null` has a stable Serializable
  Representation (spec 011's Glossary lists it explicitly), so the IR round-trips and the
  deferred-ness survives for any reader that needs it.

**4. Requirement 8 is unaffected, and this is worth stating because it looks like it should be.**
The apparent problem is that an artefact must name the definition it came from while one of that
definition's dependencies has no name. It does not arise, because **a Provenance Marker names
Definitions, not references.** The contributor list of a Target Artefact is a list of Definition
Identities — the module, the use case, the contract — every one of which has an identity by
construction (spec 011's Definition Identity is the string a Definition is registered under). An
injection entry is not a Definition and is never a contributor. The one place a reference's
identity would have been needed is the Client Adapter's contributor list, which names the _port
token's_ Definition and the _contract's_ Definition, both of which are named — and a `null` entry
produces no Client Adapter at all, so the case is empty rather than degraded.

The residual, stated so it is not discovered later: a deferred reference is invisible in the
emitted output, so a reviewer reading generated wiring cannot tell that a deferred edge exists.
That information lives in the IR Document and in the authored definition, which is where
Requirement 3 puts it — "what the compiler understood can be inspected separately from what the
compiler wrote."

**Criterion 2.6 as written is unsatisfiable, and this design reads it narrowly.** It says: "IF a
Definition in the Definition Set carries an Implementation Half member, THEN THE Compiler
Package SHALL reject the Compilation Run." Every real `defineClass`, `defineFactory` and
`defineValue` carries one — that is what `DefinitionImplementation` is for. Under the literal
reading, no Compilation Run ever succeeds. The defensible reading, and the one ADR-0009 Decision
4 actually states, is that **no Implementation Half member crosses into the compiled
representation**. `intake` therefore reads only `definition.structure` and never touches
`definition.implementation`, and `@stackra/ir` criteria 1.7–1.10 already reject an IR Entry field
holding a function, class, symbol, host object or a value binding's ready value. The diagnostic
`CMP_IMPLEMENTATION_HALF` fires when a field _offered to an IR Entry_ holds one. Recorded as a
requirements defect (Open Question 13), designed against the narrow reading, traced in Property 9.

### 3. `lower` — the IR Document, in two passes

**Responsibility:** produce the one IR Document every Target Artefact is derived from.

**Location:** `packages/os/compiler/src/lower/`.

**Behaviour.** The compiler does not implement the IR writer — spec 011 places it in
`@stackra/ir`, whose criterion 9.3 makes a write conditional on the Registry Package reporting
no diagnostics. The compiler drives it, twice:

```
function lower(validatedSet, product):
    documentA = ir.write(validatedSet)                  # structural view of the authored set
    if documentA.irVersion outside SUPPORTED_IR_VERSION_RANGE:
        return diagnostic naming both versions
    transport = deriveTransport(documentA, product)     # Client Adapters + their bindings
    composed = validatedSet.definitions ++ transport.definitions
    verdictB = registry.validate(composed, scopes ++ transport.scopes)
    if verdictB names defects:
        return each defect's registry diagnostic, verbatim
    documentB = ir.write(composed, verdictB)
    return documentB
```

**Why two passes.** The authored package declares a cross-service dependency as a port token and
binds nothing — that is what makes the package testable with a fake and what keeps Encore out of
`application/`. The binding is the compiler's to emit. But the compiler cannot know which ports
are cross-service until it has a structural view, and it cannot hand a set to `ir.write` that the
registry would reject. Pass A gives the structural view; the derivation produces the transport
definitions; pass B validates and writes the set that actually runs. Re-validating a set the
compiler itself composed is not re-deriving the registry's rules — it is using them, which is
exactly what criterion 2.3 requires.

**How a cross-service reference is recognised.** A Client Adapter is derived for each
`defineContract` value in the Definition Set whose declared owner is a _different_ Encore Service
of the _same_ Product, and whose consuming Registration Scope names the port token the contract
names. If the contract shape spec 002/011 land does not carry an owning-service field, the
derivation has no input and emission reduces to the three other Service Artefact kinds — carried
as Open Question 4, not assumed silently.

`derive-transport.ts` reads each Injection Entry's `token` and **skips an entry whose `token` is
`null`** — a deferred reference names no contract and therefore no owning service. It is skipped,
never rejected: spec 011 criterion 8.3 makes a cycle containing a deferred reference satisfiable,
so a rejection here would refuse a set the Registry Package passed, which Property 8 forbids. The
entry's `optional` field is read by nothing in this member.

**Criterion 3.3 is satisfied by spec 011's own IR Entry, not by a compiler-specific field.** An
IR Entry already records Definition Identity, Definition Kind, Registration Scope name and, where
supplied, Definition Origin (member name plus member-relative path). The compiler records nothing
additional; it requires the Compilation Driver to supply a Definition Origin for every Definition
so that Requirement 8's attribution has content. A Definition without an Origin yields a marker
naming the Definition Identity alone — degraded, not absent.

**Criterion 3.4** — `stopAfterLowering` returns the IR Document in the result and skips `plan`,
`render` and `reconcile` entirely.

### 4. `plan` — every path, every refusal, before any byte

**Responsibility:** derive every Emission Path from the IR Document, and raise every emission
diagnostic. This is the stage that makes Requirement 9 easy: everything it refuses, it refuses
while the working tree is untouched.

**Location:** `packages/os/compiler/src/plan/`.

**Emission Paths, all of them:**

| Artefact kind        | Emission Path                                    | Count                    |
| -------------------- | ------------------------------------------------ | ------------------------ |
| Application Manifest | `services/<product>/encore.app`                  | exactly 1 per run        |
| Gateway Artefact     | `services/<product>/<gateway-host>/gateway.ts`   | 0 or 1 per run           |
| Service Declaration  | `services/<product>/<service>/encore.service.ts` | 1 per Encore Service     |
| Endpoint Module      | `services/<product>/<service>/api/<endpoint>.ts` | 1 per endpoint           |
| Client Adapter       | `services/<product>/<service>/clients/<port>.ts` | 1 per cross-service port |
| Transport Module     | `services/<product>/<service>/transport.ts`      | 0 or 1 per service       |

Every path segment after `services/<product>/` comes from an identity the IR Document carries
(criterion 1.4): the Encore Service's identity, the endpoint's identity, the port token's
identity. Identities are lowered to path segments by one total, injective function
(`identityToSegment`) — lowercase, `.` and `_` to `-`, reject anything outside `[a-z0-9-]`. The
function is injective by construction: a rejected character is a diagnostic, never a silent
substitution, so two distinct identities can never collide on one path. The **Reserved Name Set**
is the closure of the table above within a service directory; a Planned Artefact whose path falls
outside it is a programmer error in the compiler, asserted rather than diagnosed.

**Refusals raised here, all of them collected rather than thrown on the first:**

| Condition                                                                  | Code                            | Criterion |
| -------------------------------------------------------------------------- | ------------------------------- | --------- |
| IR names a service whose directory is absent from the Product Service Tree | `CMP_SERVICE_DIRECTORY_ABSENT`  | 4.4       |
| IR names a service belonging to another Product                            | `CMP_FOREIGN_PRODUCT_SERVICE`   | 4.5       |
| Plan would hold two Application Manifest paths for one Product             | `CMP_SECOND_MANIFEST`           | 5.3       |
| IR declares more than one Encore Application for one Product               | `CMP_SECOND_APPLICATION`        | 5.4       |
| IR declares a routing or authentication surface ahead of Encore's gateway  | `CMP_GATEWAY_AHEAD`             | 5.5       |
| IR declares an in-process call between services of two Products            | `CMP_CROSS_PRODUCT_INPROCESS`   | 5.6       |
| A Planned Artefact has an empty contributing-Definition list               | `CMP_UNATTRIBUTED_CONTENT`      | 8.4       |
| IR declares provisioning or deployment of an Encore-Provisioned Resource   | `CMP_ENCORE_PROVISIONED`        | 10.2      |
| IR names a Non-Encore Deployable                                           | `CMP_NON_ENCORE_DEPLOYABLE`     | 10.3      |
| A reference would require resolving a member outside the Product           | `CMP_FOREIGN_MEMBER_RESOLUTION` | 10.6      |

**The gateway refusal, concretely.** `CMP_GATEWAY_AHEAD` fires when the IR Document declares an
IR Entry of a routing or authentication kind whose declared position is ahead of the Encore
Application — the shape ADR-0033 calls "a member placed in front of it". It also fires when a
second `Gateway` declaration is planned for one Product, because Encore's `Gateway` constructor
hard-codes `this.name = "api-gateway"` and two of them in one application are two things claiming
one name.

**Emission Order** (`emission-order.ts`) is a total order over Planned Artefacts:

```
compare(a, b):
    if a.emissionPath != b.emissionPath:
        return codeUnitCompare(a.emissionPath, b.emissionPath)
    unreachable — Emission Paths are unique within a plan
```

`codeUnitCompare` is `a < b ? -1 : a > b ? 1 : 0` on UTF-16 code units. **Never `localeCompare`
and never `Intl.Collator`** — both are locale-sensitive, which is exactly how "byte-identical on
a second machine" (criterion 6.5) fails in a way nobody reproduces locally. Collections _inside_
an artefact (a Transport Module's bindings, an endpoint list, a Key Table's keys) use the same
comparator over the member's Definition Identity.

### 5. `render` — the six templates, and what they actually contain

**Responsibility:** turn each Planned Artefact into bytes. Pure: a function of the IR Document
and the Product identifier alone (criterion 6.2).

**Location:** `packages/os/compiler/src/render/`.

#### The provenance marker

One constant, one exact recognition string, in the spirit of `agents-sync.mjs`'s
`provenanceLine`:

```typescript
/** The exact string a Target Artefact must contain to be recognised as this compiler's own. */
export const COMPILER_MARKER =
  "generated by @stackra/compiler — edit the definitions, not this file";

/** True when `content` was produced by this compiler. Criterion 7.5's whole mechanism. */
export declare function isGenerated(content: string): boolean; // content.includes(COMPILER_MARKER)
```

Rendered into a TypeScript artefact as the module header ADR-0011 requires anyway:

```ts
/**
 * @module @figentra/service-identity
 *
 * generated by @stackra/compiler — edit the definitions, not this file
 *
 * Purpose: declares the `identity` Encore service and composes its application.
 * Boundary: wiring only — the capability lives in `@figentra/identity`.
 * Runtime: node
 * Governing contract: ADR-0023, ADR-0031, ADR-0033, ADR-0039
 *
 * Derived from:
 *   identity                 @figentra/identity · src/identity.module.ts
 *   identity.CreateUser      @figentra/identity · src/application/create-user.usecase.ts
 *
 * ir-version: 1
 */
```

Three things it deliberately does **not** contain: a timestamp, a host or user name, and an
absolute path (criterion 6.4). Definition Origins are `<member> · <member-relative path>`, taken
from spec 011's Definition Origin, so the same definition set renders identically on every
machine. It also contains no content digest: drift is detected by comparing the whole file to
freshly rendered bytes, exactly as `agents-sync.mjs` does, so the marker cannot disagree with the
file it sits in — which is ADR-0023's stated reason for rejecting a checksum manifest.

#### Template 1 — Service Declaration, `services/figentra/identity/encore.service.ts`

```ts
/**
 * @module @figentra/service-identity
 *
 * generated by @stackra/compiler — edit the definitions, not this file
 *
 * Purpose: declares the `identity` Encore service and composes its application.
 * Boundary: wiring only — the capability lives in `@figentra/identity`.
 * Runtime: node
 * Governing contract: ADR-0023, ADR-0031, ADR-0033, ADR-0039
 *
 * Derived from:
 *   identity   @figentra/identity · src/identity.module.ts
 *
 * ir-version: 1
 */

import { defineModule } from "@stackra/application";
import { defineApplication } from "@stackra/application";
import { Service } from "encore.dev/service";

import { identityModule } from "@figentra/identity";

import { transportModule } from "./transport";

/**
 * The composed application for this Encore service.
 *
 * Construction validates the module graph and performs no side effect (ADR-0039 Decision 2).
 * `start()` runs the lifecycle hooks the modules declared. `enableShutdownHooks` is false
 * because Encore owns the process (ADR-0039 Decision 4), and `onDiagnostic` is omitted so
 * the container's zero-cost path holds (ADR-0039 Decision 6).
 */
export const application = await defineApplication(
  defineModule({ name: "identity.root", imports: [identityModule, transportModule] }),
  { enableShutdownHooks: false },
);

await application.start();

export default new Service("identity");
```

Four things are load-bearing here and each is a decision rather than a formatting choice.

- **`new Service("identity")` is a literal in a file named `encore.service.ts`.** Encore's own
  doc comment on the class requires it, and the existing scaffold template's comment says the
  same. It is never behind a helper, a spread or a re-export.
- **A generated root module wraps the authored one.** `defineApplication` takes exactly one root
  module (ADR-0039 Decision 1), and the transport module must be composed into it. The authored
  module cannot import the generated one — `packages/*` importing `services/*` is denied by
  `.oxlintrc.jsonc` — so the composition happens here, in the generated file, where the edge is
  legal.
- **No override, therefore no precedence question.** The authored package declares its
  cross-service port tokens and binds none of them; the Transport Module supplies the only
  binding. This avoids depending on whether spec 004's import-and-override rule is first-wins or
  last-wins, and it is the ports-and-adapters shape ADR-0016 already asks for.
- **`options` is exactly `{ enableShutdownHooks: false }`.** ADR-0039 Decision 6 holds the options
  surface at two entries and the second is omitted; nothing generated will grow it.

**Wiring Budget:** ≤ 45 lines total, ≤ 4 statements after the import block.

#### Template 2 — Endpoint Module, `services/figentra/identity/api/create-user.ts`

```ts
/**
 * @module @figentra/service-identity
 *
 * generated by @stackra/compiler — edit the definitions, not this file
 *
 * Purpose: exposes the `identity.CreateUser` use case as an Encore endpoint.
 * Boundary: parses, resolves, calls one use case, returns. No decision is taken here.
 * Runtime: node
 * Governing contract: ADR-0023, ADR-0031
 *
 * Derived from:
 *   identity.CreateUser          @figentra/identity · src/application/create-user.usecase.ts
 *   identity.CreateUser.contract @figentra/identity · src/presentation/create-user.contract.ts
 *
 * ir-version: 1
 */

import { api } from "encore.dev/api";

import type { CreateUserRequest, CreateUserResponse } from "@figentra/identity";
import { CreateUserUseCase } from "@figentra/identity";

import { application } from "../encore.service";

export const createUser = api(
  { method: "POST", path: "/identity/users", expose: true, auth: true },
  async (request: CreateUserRequest): Promise<CreateUserResponse> => {
    const useCase = application.get(CreateUserUseCase);
    return useCase.execute(request);
  },
);
```

The handler body is **two statements**. Request and response types are the authored package's,
imported as types — Encore's static analysis reads them to generate the client and the API
documentation, which is why the endpoint cannot declare its own shapes. The options object holds
only the seven fields `APIOptions` declares, each a serializable scalar taken from an IR Entry:
`method`, `path`, `expose`, `auth`, and, where declared, `bodyLimit`, `tags`, `sensitive`.
Nothing else is emitted into it, ever — that closed set is what makes criterion 5.2's "routing …
confined" enforceable in the one place Encore leaves the compiler a choice.

`application.get(...)` is written against the resolution surface spec 004 publishes; if that
member names it differently the template changes by one identifier (Open Question 5).

**Wiring Budget:** ≤ 40 lines total, handler body ≤ 4 statements.

#### Template 3 — Client Adapter, `services/figentra/identity/clients/ledger.ts`

```ts
/**
 * @module @figentra/service-identity
 *
 * generated by @stackra/compiler — edit the definitions, not this file
 *
 * Purpose: satisfies `LedgerPort` by calling the `billing` service over Encore.
 * Boundary: the only layer in this product that knows Encore exists.
 * Runtime: node
 * Governing contract: ADR-0016, ADR-0023, ADR-0031, ADR-0033
 *
 * Derived from:
 *   identity.LedgerPort   @figentra/identity · src/application/ports/ledger.port.ts
 *   billing.PostEntry     @figentra/billing · src/presentation/post-entry.contract.ts
 *
 * ir-version: 1
 */

import { billing } from "~encore/clients";

import type { LedgerEntry, LedgerPort, PostEntry } from "@figentra/identity";

export const ledger: LedgerPort = {
  post(entry: PostEntry): Promise<LedgerEntry> {
    return billing.postEntry(entry);
  },
};
```

`~encore/clients` is Encore's generated, typed cross-service client, and it resolves **only from
inside the Encore application**. That single fact is why generated output is committed into
`services/` rather than emitted into an ignored build root: an adapter in an ignored tree could
not import this specifier, and the port it satisfies could never be bound in production.

**Wiring Budget:** ≤ 30 lines, plus 3 lines per port operation.

#### Template 4 — Transport Module, `services/figentra/identity/transport.ts`

```ts
/**
 * @module @figentra/service-identity
 *
 * generated by @stackra/compiler — edit the definitions, not this file
 *
 * Purpose: binds each generated client adapter to the port token it satisfies.
 * Boundary: wiring only. Every binding here is a value binding over an adapter above it.
 * Runtime: node
 * Governing contract: ADR-0023, ADR-0031
 *
 * Derived from:
 *   identity.LedgerPort   @figentra/identity · src/application/ports/ledger.port.ts
 *
 * ir-version: 1
 */

import { defineModule } from "@stackra/application";
import { defineValue } from "@stackra/container";

import { LedgerPortToken } from "@figentra/identity";

import { ledger } from "./clients/ledger";

export const transportModule = defineModule({
  name: "identity.transport",
  providers: [defineValue(LedgerPortToken, ledger)],
  exports: [LedgerPortToken],
});
```

**Wiring Budget:** ≤ 22 lines, plus 2 lines per binding.

#### Template 5 — Gateway Artefact, `services/figentra/identity/gateway.ts`

Emitted for exactly one Encore Service per Product — the **Gateway Host Service**, named by the
Product's application definition — and only when the Product declares an authentication handler.

```ts
/**
 * @module @figentra/service-identity
 *
 * generated by @stackra/compiler — edit the definitions, not this file
 *
 * Purpose: declares the Figentra application's one gateway and its authentication handler.
 * Boundary: the auth decision lives in `@figentra/identity`; this file only registers it.
 * Runtime: node
 * Governing contract: ADR-0023, ADR-0033
 *
 * Derived from:
 *   figentra.gateway   @figentra/identity · src/figentra.application.ts
 *
 * ir-version: 1
 */

import { Gateway } from "encore.dev/api";
import { authHandler } from "encore.dev/auth";

import { AuthenticateSessionUseCase } from "@figentra/identity";

import { application } from "./encore.service";

export const gateway = new Gateway({
  authHandler: authHandler(async (params: SessionParams): Promise<SessionData | null> => {
    return application.get(AuthenticateSessionUseCase).execute(params);
  }),
});
```

This file exists because Encore 1.58.6 puts the auth handler in TypeScript and nothing else —
`GatewayConfig` has exactly one field. Criterion 5.2 asks for the auth handler to be confined to
the Application Manifest, which Encore makes impossible; what this design enforces instead is
**singularity**: one `Gateway` construction per Product, at one derived path, alongside one
Application Manifest. Property 14 states it; Open Question 6 records the criterion's defect.

**Wiring Budget:** ≤ 32 lines, handler body ≤ 2 statements.

#### Template 6 — Application Manifest, `services/figentra/encore.app`

```json
{
  "//": "generated by @stackra/compiler — edit the definitions, not this file · derived from figentra.application @figentra/identity · src/figentra.application.ts",
  "id": "figentra-x3k2",
  "lang": "typescript",
  "global_cors": {
    "allow_origins_with_credentials": ["https://app.figentra.com"],
    "allow_origins_without_credentials": ["*"]
  }
}
```

Four decisions:

- **The marker lives in a `"//"` key**, because JSON has no comment syntax and ADR-0023 forbids
  the obvious alternative — a sidecar file — as a second source of truth. Whether the `encore`
  CLI tolerates an unknown top-level key, or tolerates a `//` line comment (which would be
  cleaner), is the one thing in this design resting on unverified external behaviour.
  **Open Question 2 is blocking** and names the spike.
- **`id` comes from the Definition Set, never from the file already on disk.** Encore Cloud
  assigns the id, so the temptation is to preserve whatever is already there — and that would
  break criterion 6.2 outright, because the emitted content would then be a function of prior
  file content rather than of the Definition Set. The id is authored once into the Product's
  application definition by a human, and the compiler renders it.
- **The key set is closed** at `//`, `id`, `lang`, `global_cors`. A key the compiler does not
  render is a key no definition can introduce.
- **Canonical JSON**: keys in a fixed declared order (not object-iteration order), two-space
  indent, `\n` line endings, one trailing newline, no `undefined` and no `NaN`. `canonical-json.ts`
  renders from an explicit ordered key list, never from `Object.keys`.

#### Determinism, made a gate rather than a hope

`src/render/**` and `src/plan/**` carry an `.oxlintrc.jsonc` override banning, by name:
`Date`, `Date.now`, `Math.random`, `performance.now`, `crypto.randomUUID`, `process`,
`node:os`, `node:process`, `String.prototype.localeCompare`, `Intl`, `path.resolve`, and
`import.meta.url`. Every one of them is a way machine identity leaks into bytes, and a lint rule
catches the eighth one nobody thought of. Line endings are `\n` unconditionally, independent of
platform.

**The formatter fixed point.** Generated files are committed, so `turbo run format:check` runs
over them. If the emitter's bytes differ from `oxfmt`'s output by one space, `format:check`
fails; `pnpm format` rewrites the file; the next compile reports drift; the repair reintroduces
the difference. That is an infinite ping-pong between two gates, and it is the failure this kind
of system reaches on about day three. The golden-corpus test asserts `oxfmt(bytes) === bytes` for
every emitted artefact, making the emitter's output a fixed point of the formatter. Property 21.

### 6. `reconcile` — ownership, drift, conflict, and the commit

**Responsibility:** the only component that touches the filesystem.

**Location:** `packages/os/compiler/src/reconcile/`.

**Classification**, in `agents-sync.mjs`'s order, deliberately:

```mermaid
stateDiagram-v2
    [*] --> Read
    Read --> Absent: no file at the Emission Path
    Read --> Current: bytes equal the rendered bytes
    Read --> Conflict: bytes differ AND marker absent
    Read --> Drift: bytes differ AND marker present
    Absent --> Written: write (normal run)
    Absent --> Reported: report as drift (Check Mode)
    Current --> [*]: nothing to do
    Drift --> Written: replace content, report the repaired path
    Drift --> Reported: report, fail the run (Check Mode)
    Conflict --> Refused: leave content unchanged, report, fail the run
```

Equality is tested **before** the marker is looked for. A hand-authored file that happens to be
byte-identical to fresh output is `Current`, not `Conflict` — reporting a conflict for a file
nothing would have changed is noise, and `agents-sync.mjs` already made this call.

A `Conflict` anywhere aborts the run before the Commit Phase begins. Not "skip that one and
write the rest": criterion 7.7 makes a conflict a failure result, and criterion 9.1 makes a
failure result write nothing.

**The Commit Phase, and its honest failure mode.** Requirement 9 forbids a partial emit. The
mechanism is **staged write then atomic rename, with an in-memory Rollback Set**:

```
function commit(plan, currentBytes):
    staged = []
    try:
        for each artefact in plan where state is Absent or Drift, in Emission Order:
            write artefact.bytes to "<artefact.path>.<runId>.tmp"    # same directory, same filesystem
            staged.append(artefact)
        for each artefact in staged, in Emission Order:
            rename "<artefact.path>.<runId>.tmp" -> artefact.path     # atomic per path
            renamed.append(artefact)
    catch error:
        for each artefact in renamed, in reverse Emission Order:
            restore currentBytes[artefact.path] to artefact.path      # Rollback Set
            or unlink artefact.path if it was Absent
        return failure naming the path that failed and the error
    finally:
        unlink every remaining "<...>.tmp"
```

Why this shape and not another:

- **Staging first means the expensive, failure-prone half happens where rollback is free.** Disk
  full, a read-only filesystem, a permission error, a missing parent directory — all surface
  during staging, before a single target path has changed.
- **Renames are the only operation in the second loop.** No computation, no validation, no
  allocation of new bytes; every byte is already on the same filesystem. `rename(2)` within one
  directory is atomic, so no path is ever observed half-written.
- **The Rollback Set closes every error the process survives.** `classify` already read the
  pre-run bytes of every Emission Path, so restoring them costs nothing extra.

**What it does not close, stated plainly:** `SIGKILL`, a power loss, or a filesystem fault
between rename _k_ and rename _k+1_ leaves a tree holding some new artefacts and some old. No
single-filesystem scheme without a write-ahead journal closes that window, and a journal is a
second source of truth about generated files — the thing ADR-0023 rejected. Three facts make the
residual acceptable rather than merely tolerated:

1. The window is N renames wide with zero I/O between them, where N is the number of _changed_
   artefacts, typically zero or one.
2. Every artefact carries a marker, so a half-committed tree is **Drift**, not **Conflict**: the
   next ordinary run repairs it without argument and loses nothing.
3. `pnpm compile:check` inside `pnpm verify` reports the half-committed state as drift naming the
   Emission Path (criterion 11.3), so the condition is discovered at the gate and not in a
   deployed environment.

Property 3 is therefore scoped to runs that return control to their caller, and says so.

**Check Mode** (`check.ts`) runs `classify` and stops. It writes nothing, reports every Drift and
every Conflict (criterion 7.8), and fails on either (criteria 7.9, 11.3, 11.4). It shares the
classification code path with the write mode, which is the whole content of Property 19: the
check cannot disagree with what a write run would have done, because it is the same function.

### 7. The Compilation Driver and the task binding

**Responsibility:** discover Products and their service members, invoke the Compiler Package once
per Product, and expose the result as a repository task.

**Location:** `tools/scripts/compile.mjs`, beside `agents-sync.mjs`. Dependency-free except for
`@stackra/compiler`'s built output.

**Folder structure:**

```
tools/scripts/
├── compile.mjs                 ← the driver; --check, --product=<name>, --list
└── compile.test.mjs            ← node:test, as tools/scripts/*.test.mjs already are
```

**Behaviour:**

```
function main(argv):
    products = directory names under services/ that are directories
    for each product in products, sorted:
        members = directories under services/<product>/ holding a package.json
        if members is empty:
            report success for this product; request no Compilation Run   # criterion 11.6
            continue
        definitions = []
        for each member in members, sorted:
            paired = the @<product>/<name> dependency named in member's package.json
            definitions ++= await import(paired).definitions               # criterion 10.6 scope
        verdict = registry.validate(definitions)
        result = await compile({ product, workspaceRoot, input: { definitions, verdict },
                                 checkOnly: argv.check })
        accumulate result
    exit non-zero if any run failed                                        # Assumption 10
```

Only the named Product's members are imported (criterion 10.6). Nothing walks `packages/` looking
for definitions, which is the concrete form ADR-0006's prohibition takes here.

**Task names.** `compile` and `compile:check`, added to root `package.json`:

```
"compile":       "node tools/scripts/compile.mjs",
"compile:check": "node tools/scripts/compile.mjs --check",
```

and `compile:check` inserted into `verify` immediately after `agents:check`, which is where the
other generated-artefact gate already sits:

```
… && pnpm scaffold:check && pnpm agents:check && pnpm compile:check && pnpm spec:lint && …
```

**Task-graph ordering (criterion 10.4).** In root `turbo.jsonc`:

```jsonc
"//#compile": {
  "description": "Emit each product's Encore artefacts from its definitions. Runs before any service member builds.",
  "dependsOn": ["@stackra/compiler#build"],
  "cache": false,
  "outputs": []
}
```

and in **each service member's own** `turbo.jsonc` — which already exists as the tier-tag file —
an override rather than a global one:

```jsonc
{
  "$schema": "https://turborepo.dev/schema.json",
  "extends": ["//"],
  "tags": ["tier:service"],
  "tasks": { "build": { "dependsOn": ["^build", "//#compile"] } },
}
```

Scoped to service members deliberately: making every member's `build` wait on compilation would
serialise the whole graph behind a step that concerns four directories. `cache: false` because
the task's product is files in another member's directory, which is exactly the shape that
silently stops working on a cache hit — the same reasoning `turbo.jsonc` already records for
`format`.

**Position in the verify chain is `release-operations`'s call** (Requirements Open Question 3);
this design takes the position that it is a new step rather than an extension of
`pnpm validate`, because `validate-repository.mjs` is dependency-free and runs before `pnpm install`,
while the compiler needs its own built output. Open Question 12.

### 8. Repository check changes

Three, each small, each specified here and sequenced by `tasks.md`.

1. **`PRODUCT_LITERAL_IN_PLATFORM` in `tools/scripts/validate-repository.mjs`** — criterion 1.6.
   Nothing checks this today. The rule reads the Product names from the tree (`services/*` and
   `packages/*` directory names, excluding `os` and `tooling`) rather than hard-coding them, and
   reports any occurrence as a string literal in `packages/os/**/src/**` or
   `packages/tooling/**/src/**`, naming the file. Deriving the names rather than listing them is
   what keeps the check itself from violating the rule it enforces.
   `.agents/specs/012-.../__tests__/fixtures/` must therefore contain no product name either.
2. **`compile:check` in the `verify` chain**, and `//#compile` in `turbo.jsonc`, per Component 7.
3. **The Validator's existing `MISSING_ENCORE_APP` becomes reachable.** It is already implemented
   and currently fires for nothing, because there are no Encore services. The first compiled
   product is the first time it has a subject — and the compiler _writes_ the manifest it checks
   for, so the two agree by construction rather than by coincidence.

Note the non-change: `validate-repository.mjs` is held by a concurrent session
(`.agents/rules/concurrent-sessions.md`). This design specifies the rule; it does not edit the
file, and `tasks.md` must sequence that edit against the other session's work.

## Data Model

There is no persistence. No database, no table, no migration — the compiler's entire state lives
for the duration of one Compilation Run. The model below is the in-memory one, and the table
states each field's source of truth and whether it is ever mutated.

```typescript
/** One entry of an Emission Plan. Frozen on construction. */
export interface PlannedArtefact {
  /** Repository-relative POSIX path. Derived from IR identities only. Criterion 1.4. */
  readonly emissionPath: string;
  /** Which Template Skeleton produced the bytes. */
  readonly kind: ArtefactKind;
  /** The complete rendered bytes. Present from `render` onward; never partial. */
  readonly bytes: string;
  /** Definition Identities that contributed content, in Emission Order. Criteria 8.1, 8.3. */
  readonly contributors: readonly string[];
  /** Classification of what is currently at `emissionPath`. Set by `classify`. */
  readonly state: ArtefactState;
  /** Bytes currently at `emissionPath`, retained for the Rollback Set. Undefined when Absent. */
  readonly currentBytes?: string;
}

/** The complete, ordered set of Planned Artefacts for one Compilation Run. */
export interface EmissionPlan {
  readonly product: string;
  readonly irVersion: number;
  /** Ordered by `emission-order.ts`. Criterion 6.3. */
  readonly artefacts: readonly PlannedArtefact[];
}

/** One reported condition that stops a Compilation Run. */
export interface CompilationDiagnostic {
  readonly code: DiagnosticCode;
  /** The Definition the diagnostic was raised against. Criterion 9.3. */
  readonly definitionIdentity: string;
  /** Where that Definition was written, when the Driver supplied one. */
  readonly origin?: { readonly member: string; readonly path: string };
  /** The path that would have been written. Criterion 9.4. */
  readonly emissionPath?: string;
  /** The rule the Definition failed, named. Criterion 9.4. */
  readonly rule: string;
  readonly message: string;
}
```

| Field                          | Type                | Nullable | Meaning                                                              | Mutable after write                                   |
| ------------------------------ | ------------------- | -------- | -------------------------------------------------------------------- | ----------------------------------------------------- |
| `PlannedArtefact.emissionPath` | `string`            | no       | where this artefact goes, relative to the workspace root             | no — a path change is a different artefact            |
| `PlannedArtefact.bytes`        | `string`            | no       | every byte that would be written; never a fragment                   | no — `render` is the only producer                    |
| `PlannedArtefact.contributors` | `readonly string[]` | no       | the Definitions a reviewer traces the file back to                   | no                                                    |
| `PlannedArtefact.state`        | `ArtefactState`     | no       | what is on disk now                                                  | once, by `classify`; the plan is rebuilt, not patched |
| `PlannedArtefact.currentBytes` | `string`            | yes      | the Rollback Set's content for this path                             | no — held only until the run ends                     |
| `EmissionPlan.irVersion`       | `number`            | no       | the IR Version the plan was lowered under; rendered into each marker | no                                                    |
| `CompilationDiagnostic.code`   | `DiagnosticCode`    | no       | the stable string a caller branches on                               | no                                                    |
| `CompilationDiagnostic.rule`   | `string`            | no       | which rule the Definition failed, named rather than implied          | no                                                    |

### Migrations

None in the schema sense. The one versioned contract is the **IR Version**, and it is spec 011's:
criterion 2.7 makes every IR Entry shape change bump it, and the compiler's Supported IR Version
Range is the compiler's half. A widening of spec 002's `DefinitionStructure` — the seventh field
under discussion — arrives as an IR Version bump, and the migration is a deliberate widening of
`lower/supported-versions.ts` plus a golden-corpus regeneration, not a silent tolerance.

The other migration-shaped event is the first compilation of a product that already has
hand-authored Encore files. That is a **Conflict**, by construction, and the compiler refuses.
The migration path is a human deleting the hand-authored file after confirming the generated one
supersedes it — which is a decision this design deliberately does not automate.

## Correctness Properties

Property 1: Byte determinism of every Target Artefact

For any Definition Set D, any Product P, and any two Compilation Runs of D for P executed under
any two combinations of wall-clock time, host name, process identifier, operating-system user,
current working directory, absolute filesystem path of the workspace root, locale (`LANG`,
`LC_ALL`), timezone (`TZ`), and iteration order of D's members, the byte sequence written at each
Emission Path by the first run equals the byte sequence written at that same Emission Path by the
second run. One differing byte at one Emission Path falsifies it.

**Validates: Requirements 6.1, 6.2, 6.4, 6.5**

Property 2: Total, input-derived emission order

For every emitted collection — the Planned Artefacts of a plan, the bindings of a Transport
Module, the endpoints of a service, the contributor list of a marker — the order of the
collection's members is the ascending UTF-16 code-unit order of the identities the IR Document
carries for those members, and is independent of the order in which the Definition Set presented
them. A collection whose rendered order changes when the input array is shuffled falsifies it.

**Validates: Requirements 6.3**

Property 3: No partial emit

For every Compilation Run R that reports at least one Compilation Diagnostic and that returns
control to its caller, and for every path in R's Emission Plan, the bytes at that path after R
returns equal the bytes at that path before R began — including paths that did not exist before R
and do not exist after it. One path whose bytes differ falsifies it. The property is scoped to
runs that return; a run terminated by `SIGKILL` or a power loss between two renames of the Commit
Phase is outside it, is repaired as Drift by the next ordinary run, and is reported by Check Mode
in the meantime.

**Validates: Requirements 9.1, 9.6**

Property 4: Conflict refusal

For every Emission Path at which a file exists whose bytes do not contain the Provenance Marker
and are not equal to the bytes the Compilation Run rendered for that path, the bytes at that path
after the run equal the bytes before it, the run's result names that Emission Path together with
the absence of the marker as the reason, and the run's result is a failure. A single byte of such
a file changed by the run falsifies it, as does a run that reports such a path and succeeds.

**Validates: Requirements 7.5, 7.6, 7.7**

Property 5: Drift repair and its report

For every Emission Path at which a file exists whose bytes contain the Provenance Marker and
differ from the bytes the Compilation Run rendered for that path, a normal-mode run leaves that
path holding exactly the rendered bytes and names that Emission Path among the repaired paths in
its result. A repaired path absent from the report, or a reported path whose bytes did not become
the rendered bytes, falsifies it.

**Validates: Requirements 7.3, 7.4**

Property 6: Provenance totality

For every Target Artefact a Compilation Run writes, the written bytes contain the Provenance
Marker string, name `@stackra/compiler` as the producer, carry the statement that the file is
generated and that the named Definitions are what to edit instead, and list the Definition
Identity of every Definition that contributed content to that artefact. One written artefact
missing any of the four falsifies it.

**Validates: Requirements 7.1, 7.2, 8.1, 8.2**

Property 7: Check Mode writes nothing

For any Definition Set, any Product and any prior state of the working tree, a Compilation Run
requested in Check Mode leaves the bytes at every Emission Path exactly as it found them, reports
every Emission Path in Drift and every Emission Path in Conflict, and returns a failure result if
either set is non-empty. One byte changed at any path, one Drift or Conflict absent from the
report, or a success result alongside a non-empty Drift set, falsifies it.

**Validates: Requirements 7.8, 7.9**

Property 8: Verdict monopoly

For every Definition Set presented to a Compilation Run, the set of duplicate-identity,
unresolved-reference and provider-declaration defects the run reports is exactly the set the
Validation Verdict names, with the Registry Package's own Diagnostic Codes and ordered fields,
and with no second diagnostic raised for a defect the Verdict already names. A run that reports
such a defect the Verdict did not name, omits one the Verdict did name, or reports one twice,
falsifies it.

**Validates: Requirements 2.3, 2.5**

Property 9: Structural-half closure

For every Definition in every Definition Set and every Target Artefact derived from it, no byte
of that artefact is derived from a field of that Definition's Implementation Half, and no value
offered for an IR Entry is a function reference, a class reference, a symbol, a host object, or a
value binding's ready value. An artefact whose content changes when only an Implementation Half
field changes falsifies it, as does an IR Entry accepting any of the five.

**Validates: Requirements 2.2, 2.6**

Property 10: The IR Document is the sole origin of emitted content

For every Target Artefact a Compilation Run writes, every byte of that artefact is a function of
the IR Document and the Product identifier alone, and the IR Document records the Definition
Identity of every Definition it was derived from. An artefact whose bytes change when a
Definition Set field that did not reach the IR Document changes falsifies it, as does an IR
Document omitting the identity of a Definition it was derived from.

**Validates: Requirements 3.2, 3.3**

Property 11: Template closure, and the Wiring Budget

For every Target Artefact a Compilation Run writes, replacing every substituted span — every
identifier, every string literal, and every repetition of a fixed fragment — with its slot
placeholder yields exactly one of the six Template Skeletons, byte for byte; and no emitted file
contains the tokens `if`, `for`, `while`, `switch`, `try`, `catch`, `&&`, `||`, `??` or a
conditional expression, and no emitted file or handler body exceeds the line and statement bounds
its template declares. An IR Entry that causes a statement to appear where the skeleton has none
falsifies it, and is the observable signal that logic has leaked out of the authored package.

**Validates: Requirements 3.2, 10.1**

Property 12: Path confinement

For every Emission Path of every Compilation Run for Product P, the path lies under
`services/<P>/`, every segment below `services/<P>/` is derived from an identity the IR Document
carries, and every path inside a service directory is a member of that service's Reserved Name
Set. A path outside `services/<P>/`, a segment not derived from an IR identity, or a path inside
a service directory outside the Reserved Name Set, falsifies it — as does an emitted artefact for
a service the IR Document assigns to a Product other than P.

**Validates: Requirements 1.4, 4.2, 4.5, 10.1**

Property 13: One application, one manifest, per product

For every Compilation Run for Product P that emits, the run writes exactly one Application
Manifest, at `services/<P>/encore.app`, and the IR Document declares exactly one Encore
Application for P. A run producing two manifest paths, or accepting an IR Document declaring two
Encore Applications for one Product, falsifies it — and in each case the run must report both
paths, or each declared application identity, respectively.

**Validates: Requirements 5.1, 5.3, 5.4**

Property 14: Gateway singularity

For every Compilation Run for Product P, the run emits at most one construction of Encore's
`Gateway`, inside exactly one Encore Service of P, and rejects any IR Document declaring a
request-routing surface or an authentication surface positioned ahead of that gateway, naming the
Definition Identity that declared it. Two emitted `Gateway` constructions for one Product, or an
accepted forward-positioned routing or authentication surface, falsifies it.

**Validates: Requirements 5.2, 5.5**

Property 15: Attribution totality

For every Target Artefact in every Emission Plan, the artefact's contributor list is non-empty,
and for every Emission Path in the plan the compiler reports that same list when asked for the
origin of that path. A Planned Artefact with an empty contributor list that the run does not
reject, or an origin query returning a list differing from the artefact's own, falsifies it.

**Validates: Requirements 8.3, 8.4**

Property 16: Diagnostic completeness

For every Compilation Run that detects one or more failing conditions, the run's result contains
one Compilation Diagnostic per detected condition — not the first one only — each naming the
Definition Identity it was raised against, the Emission Path that would have been written, and
the rule the Definition failed, and the run's result is a failure. A run reporting fewer
diagnostics than conditions it detected, a diagnostic missing any of the three fields, or a
success result alongside a non-empty diagnostic set, falsifies it.

**Validates: Requirements 9.2, 9.3, 9.4, 9.5**

Property 17: Encore-authority exclusion

For every IR Document presented to a Compilation Run, if the document declares the provisioning
or deployment of an Encore Service, database, Pub/Sub topic, cron job, object-storage bucket or
secret, or names a Next.js app, Vite SPA, Expo build, docs app or edge worker, the run is
rejected and reports the declaring Definition Identity — and, for the second class, the
declaration layer that owns it. A run emitting any artefact from such a declaration falsifies it.

**Validates: Requirements 10.2, 10.3**

Property 18: Product-local resolution

For every Compilation Run for Product P, the set of workspace members whose definitions the run
resolves is a subset of P's own members, and a reference requiring resolution of a member outside
that set causes the run to be rejected with both member names reported. A run that imports,
reads or resolves a member belonging to another Product, or to no Product, falsifies it.

**Validates: Requirements 10.6**

Property 19: Check Mode and write mode cannot disagree

For any Definition Set, any Product and any prior state of the working tree, the set of Emission
Paths a Check Mode run reports as Drift is exactly the set a normal-mode run over the same input
and the same prior tree would rewrite, and the set it reports as Conflict is exactly the set a
normal-mode run would refuse; the Workspace Quality Gate fails naming each such Emission Path,
and fails naming the Definition Identity of each Compilation Diagnostic. One path in one set and
not the other, or a gate that passes with either set non-empty, falsifies it.

**Validates: Requirements 11.2, 11.3, 11.4, 11.5**

Property 20: Dependency confinement

For every published manifest and every source file of the Compiler Package, the set of
workspace-local runtime dependencies is exactly a subset of `@stackra/ir`, `@stackra/registry`
and `@stackra/contracts`, and no source file imports from a member belonging to a Product. A
fourth workspace-local runtime dependency, or an import of a Product member, falsifies it — and
the Workspace Quality Gate must report it naming the dependency.

**Validates: Requirements 1.2, 1.5, 12.3, 12.4**

Property 21: The emitter is a fixed point of the formatter

For every Target Artefact the compiler renders, running the repository's formatter over the
rendered bytes yields those same bytes. One artefact the formatter would change falsifies it, and
the observable consequence of falsification is an unbreakable alternation between
`turbo run format` and `pnpm compile` in which each gate undoes the other.

**Validates: Requirements 6.1**

Property 22: The compiler is absent from every runtime graph

For every service member of every Product, the transitive runtime dependency closure of that
member excludes `@stackra/compiler`, and no Target Artefact imports from it. A service member
whose closure contains the compiler, or an emitted file importing it, falsifies it — and that is
the only way a Compilation Run could occur while a Product's Encore Application is serving
requests.

**Validates: Requirements 10.5**

### Requirement coverage

| Requirement | Criterion | Classification | Covered by                                                          |
| ----------- | --------- | -------------- | ------------------------------------------------------------------- |
| 1           | 1.1       | Example        | Testing Strategy, case `root-entry-point-surface`                   |
| 1           | 1.2       | Universal      | Property 20                                                         |
| 1           | 1.3       | Example        | Testing Strategy, case `tier-tag-is-lib`                            |
| 1           | 1.4       | Universal      | Property 12                                                         |
| 1           | 1.5       | Universal      | Property 20                                                         |
| 1           | 1.6       | Example        | Testing Strategy, case `product-literal-in-platform`                |
| 2           | 2.1       | Example        | Testing Strategy, case `request-shape`                              |
| 2           | 2.2       | Universal      | Property 9                                                          |
| 2           | 2.3       | Universal      | Property 8                                                          |
| 2           | 2.4       | Example        | Testing Strategy, case `unvalidated-set-rejected`                   |
| 2           | 2.5       | Universal      | Property 8                                                          |
| 2           | 2.6       | Universal      | Property 9 — under the narrow reading; see Open Question 13         |
| 3           | 3.1       | Example        | Testing Strategy, case `one-ir-document-per-run`                    |
| 3           | 3.2       | Universal      | Property 10, Property 11                                            |
| 3           | 3.3       | Universal      | Property 10                                                         |
| 3           | 3.4       | Example        | Testing Strategy, case `stop-after-lowering`                        |
| 3           | 3.5       | Example        | Testing Strategy, case `definition-without-ir-representation`       |
| 4           | 4.1       | Example        | Testing Strategy, case `one-artefact-set-per-service`               |
| 4           | 4.2       | Universal      | Property 12                                                         |
| 4           | 4.3       | Example        | Testing Strategy, case `service-named-by-ir-identity`               |
| 4           | 4.4       | Example        | Testing Strategy, case `absent-service-directory`                   |
| 4           | 4.5       | Universal      | Property 12                                                         |
| 5           | 5.1       | Universal      | Property 13                                                         |
| 5           | 5.2       | Universal      | Property 14 — partially; see Open Question 6                        |
| 5           | 5.3       | Universal      | Property 13                                                         |
| 5           | 5.4       | Universal      | Property 13                                                         |
| 5           | 5.5       | Universal      | Property 14                                                         |
| 5           | 5.6       | Example        | Testing Strategy, case `cross-product-in-process-call`              |
| 6           | 6.1       | Universal      | Property 1, Property 21                                             |
| 6           | 6.2       | Universal      | Property 1                                                          |
| 6           | 6.3       | Universal      | Property 2                                                          |
| 6           | 6.4       | Universal      | Property 1                                                          |
| 6           | 6.5       | Universal      | Property 1                                                          |
| 6           | 6.6       | Example        | Testing Strategy, case `nondeterminism-reported-with-digests`       |
| 7           | 7.1       | Universal      | Property 6                                                          |
| 7           | 7.2       | Universal      | Property 6                                                          |
| 7           | 7.3       | Universal      | Property 5                                                          |
| 7           | 7.4       | Universal      | Property 5                                                          |
| 7           | 7.5       | Universal      | Property 4                                                          |
| 7           | 7.6       | Universal      | Property 4                                                          |
| 7           | 7.7       | Universal      | Property 4                                                          |
| 7           | 7.8       | Universal      | Property 7                                                          |
| 7           | 7.9       | Universal      | Property 7                                                          |
| 8           | 8.1       | Universal      | Property 6                                                          |
| 8           | 8.2       | Universal      | Property 6                                                          |
| 8           | 8.3       | Universal      | Property 15                                                         |
| 8           | 8.4       | Universal      | Property 15                                                         |
| 9           | 9.1       | Universal      | Property 3                                                          |
| 9           | 9.2       | Universal      | Property 16                                                         |
| 9           | 9.3       | Universal      | Property 16                                                         |
| 9           | 9.4       | Universal      | Property 16                                                         |
| 9           | 9.5       | Universal      | Property 16                                                         |
| 9           | 9.6       | Universal      | Property 3                                                          |
| 10          | 10.1      | Universal      | Property 12, Property 11                                            |
| 10          | 10.2      | Universal      | Property 17                                                         |
| 10          | 10.3      | Universal      | Property 17                                                         |
| 10          | 10.4      | Example        | Testing Strategy, case `compile-precedes-service-build`             |
| 10          | 10.5      | Universal      | Property 22                                                         |
| 10          | 10.6      | Universal      | Property 18                                                         |
| 11          | 11.1      | Example        | Testing Strategy, case `task-named-compile`                         |
| 11          | 11.2      | Universal      | Property 19                                                         |
| 11          | 11.3      | Universal      | Property 19                                                         |
| 11          | 11.4      | Universal      | Property 19                                                         |
| 11          | 11.5      | Universal      | Property 19                                                         |
| 11          | 11.6      | Example        | Testing Strategy, case `product-with-no-encore-service`             |
| 12          | 12.1      | Example        | Testing Strategy, case `five-hundred-definitions-under-ten-seconds` |
| 12          | 12.2      | Example        | Testing Strategy, case `timeout-reports-product-and-elapsed`        |
| 12          | 12.3      | Universal      | Property 20                                                         |
| 12          | 12.4      | Universal      | Property 20                                                         |
| 12          | 12.5      | Example        | Testing Strategy, case `catalog-references-only`                    |

Seventy criteria, each appearing exactly once. No criterion is unaddressed; two are addressed
under a reading that departs from their literal text (2.6 and 5.2), and both departures are
recorded in Open Questions 13 and 6 rather than absorbed silently.

## Error Handling

Two kinds of failure, kept apart deliberately.

A **Compilation Diagnostic** is data. Every condition `requirements.md` names is one. Diagnostics
are collected, never thrown, because criterion 9.2 requires every detected condition to be
reported in one run and an exception reports one. A **`CompilerUsageError`** is thrown, and only
for programmer error in the calling code — an `workspaceRoot` that is not absolute, an empty
`product`. A caller never branches on a thrown error to learn about a definition.

### Error hierarchy

```mermaid
graph TD
    E[Error] --> BASE["CompilerUsageError<br/>code: CMP_USAGE_*"]
    BASE --> A["CompilerUsageError.notAbsoluteRoot"]
    BASE --> B["CompilerUsageError.emptyProduct"]
    D["CompilationDiagnostic (data, not thrown)"] --> D1["code: CMP_*"]
    D1 --> D2["definitionIdentity, origin?, emissionPath?, rule, message"]
```

```typescript
/** Thrown only for programmer error in the calling code. Never for a Definition's content. */
export abstract class CompilerUsageError extends Error {
  abstract readonly code: `CMP_USAGE_${string}`;
}

/** The stable codes a caller and the Workspace Quality Gate branch on. */
export type DiagnosticCode =
  | "CMP_UNVALIDATED"
  | "CMP_UNKNOWN_STRUCTURAL_FIELD"
  | "CMP_UNKNOWN_INJECTION_ENTRY_KEY"
  | "CMP_UNKNOWN_BINDING_KIND"
  | "CMP_IMPLEMENTATION_HALF"
  | "CMP_IR_VERSION_UNSUPPORTED"
  | "CMP_NO_IR_REPRESENTATION"
  | "CMP_SERVICE_DIRECTORY_ABSENT"
  | "CMP_FOREIGN_PRODUCT_SERVICE"
  | "CMP_SECOND_MANIFEST"
  | "CMP_SECOND_APPLICATION"
  | "CMP_GATEWAY_AHEAD"
  | "CMP_CROSS_PRODUCT_INPROCESS"
  | "CMP_UNATTRIBUTED_CONTENT"
  | "CMP_ENCORE_PROVISIONED"
  | "CMP_NON_ENCORE_DEPLOYABLE"
  | "CMP_FOREIGN_MEMBER_RESOLUTION"
  | "CMP_CONFLICT"
  | "CMP_DRIFT"
  | "CMP_TIMEOUT"
  | "CMP_COMMIT_FAILED";
```

A registry defect is **not** in this list. Criterion 2.5 requires the Registry Package's own
Diagnostic Code and ordered fields, verbatim; wrapping it in a `CMP_*` code would create the
second vocabulary spec 011 Requirement 9 exists to prevent.

| Failure                                     | Detection                                     | Response                                                          | Caller sees                                      | Retryable                     |
| ------------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------ | ----------------------------- |
| Verdict absent                              | `intake`, before lowering                     | reject; nothing lowered, nothing planned, nothing written         | `CMP_UNVALIDATED` with the Product               | No                            |
| Verdict names a defect                      | `intake`                                      | re-report the registry's diagnostics verbatim                     | the registry's own codes and fields              | No                            |
| Unknown structural field or binding kind    | `intake`                                      | reject; name the Definition Identity and the field or kind        | `CMP_UNKNOWN_STRUCTURAL_FIELD` / `_BINDING_KIND` | No                            |
| Unknown key inside an injection entry       | `intake`                                      | reject; name the Definition Identity, the entry index and the key | `CMP_UNKNOWN_INJECTION_ENTRY_KEY`                | No                            |
| IR Version outside the supported range      | `lower`, after pass A                         | reject; name the recorded version and the range bound             | `CMP_IR_VERSION_UNSUPPORTED`                     | No                            |
| Definition with no IR representation        | `lower`, from `@stackra/ir`                   | reject; name the identity and the absent representation           | `CMP_NO_IR_REPRESENTATION`                       | No                            |
| Any topology or authority refusal           | `plan`, before any byte is rendered           | collect **all** of them; reject                                   | one diagnostic per condition                     | No                            |
| Conflict at an Emission Path                | `reconcile.classify`, before the Commit Phase | abort the whole run; leave every path untouched                   | `CMP_CONFLICT` naming each path                  | No                            |
| Drift, normal mode                          | `reconcile.classify`                          | rewrite the file; report the repaired path                        | success, with `repaired`                         | n/a                           |
| Drift, Check Mode                           | `reconcile.classify`                          | write nothing; fail                                               | `CMP_DRIFT` naming each path                     | No                            |
| Staging write fails (ENOSPC, EACCES, EROFS) | Commit Phase, staging loop                    | unlink every staged temp; nothing was renamed                     | `CMP_COMMIT_FAILED` naming the path              | Yes, after the cause is fixed |
| Rename fails mid-commit                     | Commit Phase, rename loop                     | restore the Rollback Set in reverse Emission Order; unlink temps  | `CMP_COMMIT_FAILED` naming the path              | Yes                           |
| Elapsed time exceeds the bound              | a deadline checked between stages             | abort before the Commit Phase; write nothing                      | `CMP_TIMEOUT` with Product and elapsed ms        | Yes                           |

**Partial-failure ordering.** The side effects of a Compilation Run are, in order: (1) N staged
writes to sibling temporary paths, (2) N renames. Any prefix of (1) leaves every Emission Path at
its pre-run content and leaves only temporary files, which the `finally` clause removes and which
`.gitignore` covers regardless. Any prefix of (2) is rolled back from the Rollback Set when the
process survives; when it does not, the tree holds a mix of new and old artefacts, **every one of
which carries a marker**, so the state is Drift and the next ordinary run repairs it without loss.
There is no distributed transaction and nothing to reconcile across a boundary — the reconciler
is the compiler itself, run again.

## Testing Strategy

Four suites plus a committed golden corpus, at `packages/os/compiler/src/__tests__/`, per
ADR-0034.

### Property-based tests

| Property    | Generator / domain                                                                                                                                                                                                   | Assertion                                                                                              |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Property 1  | The Determinism Harness: one fixture set, rendered twice in-process with the definition array shuffled, and once in a child process with `TZ`, `LANG`, `LC_ALL`, `HOME`, `PWD` and the workspace-root path perturbed | all three byte sequences identical at every Emission Path                                              |
| Property 2  | random permutations of a 200-definition fixture set                                                                                                                                                                  | the rendered order of every emitted collection is invariant under permutation                          |
| Property 3  | random injection of each diagnostic condition into an otherwise-valid fixture, over a tree seeded with random prior content                                                                                          | every path's bytes after the run equal its bytes before                                                |
| Property 4  | random trees in which a random subset of Emission Paths holds marker-free content                                                                                                                                    | those paths are byte-unchanged, each is reported, the run fails                                        |
| Property 5  | random trees in which a random subset holds marked content mutated at a random offset                                                                                                                                | those paths hold the rendered bytes and appear in `repaired`                                           |
| Property 6  | every artefact of every fixture set                                                                                                                                                                                  | the marker string is present, `@stackra/compiler` is named, every contributor identity appears         |
| Property 7  | the Property 4 and Property 5 trees, run in Check Mode                                                                                                                                                               | zero byte changes anywhere; both sets reported; failure result                                         |
| Property 8  | verdicts carrying random subsets of the Diagnostic Catalogue's codes                                                                                                                                                 | the reported code multiset equals the verdict's exactly                                                |
| Property 9  | definitions whose Implementation Half fields are mutated at random while the Structural Half (every Injection Entry included) is held fixed, plus entries carrying an unrecognised third key                         | every emitted byte is unchanged; the unrecognised key is reported as `CMP_UNKNOWN_INJECTION_ENTRY_KEY` |
| Property 10 | definition-set fields not represented in the IR, mutated at random                                                                                                                                                   | every emitted byte is unchanged                                                                        |
| Property 11 | every artefact of every fixture set                                                                                                                                                                                  | slot-erasure yields one of exactly six skeletons; the banned-token scan finds nothing; bounds hold     |
| Property 12 | random service, endpoint and port identities, including adversarial ones                                                                                                                                             | every path is under `services/<P>/` and inside the Reserved Name Set, or the identity was rejected     |
| Property 13 | IR Documents declaring 0, 1 and N Encore Applications for one Product                                                                                                                                                | exactly one manifest for N=1; rejection naming each identity for N>1                                   |
| Property 14 | IR Documents declaring 0, 1 and N gateways, and forward-positioned routing surfaces                                                                                                                                  | at most one `Gateway` emitted; each forward surface rejected with the declaring identity               |
| Property 15 | random plans including artefacts with emptied contributor lists                                                                                                                                                      | empty lists rejected; `originOf` agrees with every artefact's own list                                 |
| Property 16 | fixtures seeded with K simultaneous failing conditions, K from 1 to 12                                                                                                                                               | exactly K diagnostics, each carrying identity, emission path and rule                                  |
| Property 17 | IR Documents declaring each Encore-Provisioned Resource kind and each Non-Encore Deployable kind                                                                                                                     | every one rejected with the declaring identity, and the owning layer for the second class              |
| Property 18 | fixture sets referencing members of a second Product                                                                                                                                                                 | rejection naming both members; no import of the foreign member occurs                                  |
| Property 19 | random trees, each run once in Check Mode and once in write mode                                                                                                                                                     | the Check Mode Drift set equals the write-mode rewritten set; the Conflict sets are equal              |
| Property 20 | the member's own `package.json` and every source file                                                                                                                                                                | the workspace-local runtime dependency set is a subset of the three; no Product-member import          |
| Property 21 | every artefact of every fixture set                                                                                                                                                                                  | `oxfmt(bytes) === bytes`                                                                               |
| Property 22 | every service member's resolved dependency closure, and every emitted file                                                                                                                                           | `@stackra/compiler` appears in neither                                                                 |

**The golden corpus** is a committed directory of expected bytes for one synthetic two-service
Product — a product whose name appears nowhere as a literal in the compiler's own source, per
criterion 1.6. It is the artefact a reviewer reads to answer "what does this thing actually
produce", and it is regenerated deliberately, never automatically: a golden update in a diff is
the signal that emitted output changed.

### Example-level test cases

| Case                                         | Derived from     | Setup                                                             | Expected                                                              |
| -------------------------------------------- | ---------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------- |
| `root-entry-point-surface`                   | Requirement 1.1  | the member's `package.json` and `surface.json`                    | `exports` holds `"."` only; the surface lists lowering and emission   |
| `tier-tag-is-lib`                            | Requirement 1.3  | `packages/os/compiler/turbo.jsonc`                                | `tags` is exactly `["tier:lib"]`                                      |
| `product-literal-in-platform`                | Requirement 1.6  | a fixture file under a scanned path containing a product name     | the new Validator rule reports a failure naming that file             |
| `request-shape`                              | Requirement 2.1  | `compile({ product, workspaceRoot, input })`                      | one Definition Set and one Product identifier are the whole input     |
| `unvalidated-set-rejected`                   | Requirement 2.4  | an input with `verdict` absent                                    | `CMP_UNVALIDATED`; no lowering, no plan, no write                     |
| `one-ir-document-per-run`                    | Requirement 3.1  | a valid two-service fixture                                       | exactly one IR Document, conforming to `@stackra/ir`'s declared shape |
| `stop-after-lowering`                        | Requirement 3.4  | `stopAfterLowering: true`                                         | the result carries `irDocument`; zero filesystem writes               |
| `definition-without-ir-representation`       | Requirement 3.5  | a definition of a kind `@stackra/ir` declares no entry shape for  | `CMP_NO_IR_REPRESENTATION` naming identity and absent representation  |
| `one-artefact-set-per-service`               | Requirement 4.1  | an IR Document naming three Encore Services                       | three Service Declarations, three service directories touched         |
| `service-named-by-ir-identity`               | Requirement 4.3  | a service whose IR identity differs from its directory name       | the emitted `new Service("…")` argument is the IR identity            |
| `absent-service-directory`                   | Requirement 4.4  | an IR Document naming a service with no directory                 | `CMP_SERVICE_DIRECTORY_ABSENT` naming identity and expected directory |
| `cross-product-in-process-call`              | Requirement 5.6  | an IR Document declaring an in-process call across two Products   | rejection naming both Encore Service identities                       |
| `nondeterminism-reported-with-digests`       | Requirement 6.6  | a deliberately nondeterministic renderer, injected                | the gate fails naming the Emission Path and both content digests      |
| `compile-precedes-service-build`             | Requirement 10.4 | `turbo run build --dry=json` over a product with a service member | `//#compile` precedes that member's `build` in the task graph         |
| `task-named-compile`                         | Requirement 11.1 | root `package.json`                                               | `compile` and `compile:check` exist and are in the `verify` chain     |
| `product-with-no-encore-service`             | Requirement 11.6 | `services/<product>/` holding no service member                   | success reported for that Product; zero Compilation Runs requested    |
| `five-hundred-definitions-under-ten-seconds` | Requirement 12.1 | a generated 500-definition fixture, 20 repetitions                | p95 wall time under 10 s on the CI runner                             |
| `timeout-reports-product-and-elapsed`        | Requirement 12.2 | a fixture with an injected stall, `timeoutMs: 50`                 | `CMP_TIMEOUT` naming the Product and elapsed ms; zero writes          |
| `catalog-references-only`                    | Requirement 12.5 | the member's `package.json`                                       | every version string is `catalog:` or `catalog:<name>`                |

### Out of scope for automated testing

- **`SIGKILL` between two renames.** Reproducing it reliably requires a scheduler this repository
  does not have, and the guarantee is explicitly not claimed (Property 3's scope clause). What
  _is_ tested is the consequence: a hand-constructed half-committed tree is classified as Drift
  and repaired by a normal run.
- **Whether the emitted application actually boots under `encore run`.** That is an integration
  test requiring the `encore` CLI, which is not a workspace dependency. It is the content of
  Open Questions 2 and 7 and belongs to a spike, not to this member's suite.

## Open Questions

| #   | Question                                                                                                                                                                                                                                                                                                                                                                                  | Blocking? | Assumed for now                                                                                                                                                                                                                   | Resolved by                                                 |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| 1   | **Does `tools/scaffold/templates/services/encore` survive?** (Requirements OQ 6.) See the position below the table.                                                                                                                                                                                                                                                                       | No        | The template survives, narrowed to the files the compiler does not own.                                                                                                                                                           | `architecture-guardian` with `release-operations`           |
| 2   | **Can `encore.app` carry a provenance marker?** JSON has no comment syntax; ADR-0023 forbids a sidecar. This design uses a `"//"` key. Unverified: whether the `encore` CLI rejects an unknown top-level key, and whether it tolerates a `//` line comment (which would be cleaner).                                                                                                      | **Yes**   | A `"//"` key. If both forms are rejected, criterion 7.1 is unsatisfiable for the manifest and the fallback is the manifest staying hand-authored with the compiler only validating it.                                            | A spike: `encore run` and `encore build` against both forms |
| 3   | **Does the `inject` reshape land before this member is built?** Spec 002's `inject` becomes `readonly { token: string \| null; optional: boolean }[]` — decided by the human, not yet written into spec 002's `design.md` or `tasks.md` (that spec is at stage `tasks`, 1 of 31 done). This design is written against the reshaped form, so `tasks.md` must order against that amendment. | No        | The reshaped form: six structural fields, `inject` an array of entry objects, plus spec 013's keyed binding and its structural Key Table. The rejected seventh field and the `null`-sentinel parallel array are not designed for. | Spec 002's owner; sequencing by `tasks.md`                  |
| 4   | **Does a contract definition carry the Encore Service that owns it?** The Client Adapter derivation keys on it.                                                                                                                                                                                                                                                                           | No        | It does. If not, no Client Adapter and no Transport Module is derivable, and emission reduces to Service Declarations, Endpoint Modules and the manifest.                                                                         | Spec 002's and spec 011's authors                           |
| 5   | **What is the resolution call on a constructed application, and where does the Diagnostic Catalogue live?** The endpoint template writes `application.get(...)`; spec 011 Assumption 3 rules the Catalogue out of the Registry Package.                                                                                                                                                   | No        | `application.get(token)`; the Catalogue in `@stackra/contracts`, already an allowed dependency under criterion 1.2.                                                                                                               | Spec 004's and spec 011's designs                           |
| 6   | **Criterion 5.2 cannot be satisfied literally.** Encore 1.58.6's `GatewayConfig` holds only `authHandler`, a branded TypeScript function. An auth handler cannot live in a JSON manifest.                                                                                                                                                                                                 | No        | The criterion is read as "one place per Product", enforced as gateway singularity (Property 14) across the manifest and one Gateway Artefact.                                                                                     | `architecture-guardian`; a `requirements.md` amendment      |
| 7   | **What is `encore.app`'s key set, and can a compiler author `id`?** Encore Cloud assigns the id. The compiler renders it from the Definition Set, because rendering it from the existing file would break criterion 6.2.                                                                                                                                                                  | **Yes**   | Keys `//`, `id`, `lang`, `global_cors`; `id` authored once into the Product's application definition by a human.                                                                                                                  | A spike against the `encore` CLI; `release-operations`      |
| 8   | **Does `pnpm validate`'s `STRUCT_SCOPE` widen to cover `packages/os/compiler`?** It covers only `contracts`, `metadata` and `testing` today, so ADR-0010's file naming and export discipline is review-only for this member.                                                                                                                                                              | No        | Review-only. The design conforms to ADR-0010 regardless.                                                                                                                                                                          | `release-operations` with `package-steward`                 |
| 9   | **What is the first subject?** (Requirements OQ 4.) `services/academorix/academy` no longer exists; both product service trees are empty.                                                                                                                                                                                                                                                 | No        | A deliberately trivial Figentra service, scaffolded for the purpose and doubling as the compiler's acceptance fixture. The risk profile is inverted from the one OQ 4 assessed.                                                   | `architecture-guardian`                                     |
| 10  | **ADR-0036's runtime-archetype trigger fires on this member.** Its table says the runtime shape becomes binding when `ir`, `registry` or `compiler` "exist and have a consumer". Spec 011 argues `ir` and `registry` are platform; this member genuinely is runtime.                                                                                                                      | No        | The runtime archetype, organised by execution stage. Landing this member makes the reference shape binding.                                                                                                                       | `docs-governance` — an ADR-0036 amendment                   |
| 11  | **`pnpm turbo boundaries` is not in `pnpm verify`.** It runs only in CI, so a developer running `verify` locally gets no tier-boundary evaluation — and criteria 1.5 and 12.4 name the Workspace Quality Gate as the enforcer.                                                                                                                                                            | No        | CI enforcement only, as spec 007's design also found.                                                                                                                                                                             | `release-operations`                                        |
| 12  | **Is `compile` a legitimate task name?** `.agents/rules/task-vocabulary.md` closes the set at seven names, and this design adds two root scripts (`compile`, `compile:check`) plus a `//#compile` turbo task. (Requirements OQ 3.)                                                                                                                                                        | No        | Root scripts and a root turbo task, not a per-member task name — the closed set governs _member_ `package.json` scripts, which this does not touch.                                                                               | `release-operations`                                        |
| 13  | **Criterion 2.6 is literally unsatisfiable.** "IF a Definition carries an Implementation Half member, THEN reject" rejects every real provider. The defensible reading, and ADR-0009 Decision 4's own words, is that no Implementation Half member crosses into the compiled representation.                                                                                              | No        | The narrow reading, traced in Property 9.                                                                                                                                                                                         | `architecture-guardian`; a `requirements.md` amendment      |
| 14  | **Can `encore.service.ts` hold a top-level `await`?** ADR-0039 puts `defineApplication` and `start()` there, both async, and Encore discovers services by static analysis of that file. Whether Encore's analyser tolerates top-level await, and whether the `api/*.ts` → `encore.service.ts` import cycle resolves, is unverified.                                                       | **Yes**   | It does. If not, the fallback is a lazily-initialised application accessor exported from the same file, which costs one extra statement per endpoint handler.                                                                     | A spike: `encore run` against the golden corpus             |

### Position on the template collision (Requirements Open Question 6)

**The template survives, narrowed. The collision disappears rather than being adjudicated.**

Requirement 7's mechanism already answers the _safety_ half: a hand-authored `encore.service.ts`
carries no Provenance Marker, so it is a Conflict and the compiler refuses. Nobody loses work
either way. But refusing is a _failure result_ — a "supported escape hatch" whose every
`pnpm verify` run goes red is not supported, it is broken with an explanation. So "Requirement 7
handles it" is not a sufficient editorial answer, and that is precisely why the question was
raised as editorial.

The narrowing is this: the template stops emitting the files the compiler owns —
`encore.service.ts` and `api/` — and keeps everything the compiler does not: `package.json`,
`tsconfig.json`, `turbo.jsonc` (the tier tag), `README.md`, `AGENTS.md`, `CHANGELOG.md`,
`LICENSE`, `vitest.config.ts`, `tests/`, `config.ts`, and the pairing to
`packages/<product>/<name>` that ADR-0031 requires. The two tools then compose rather than
collide, and the composition is already written into `requirements.md`: criterion 4.4 makes the
compiler **require** a service directory it refuses to create, and Assumption 3 says `pnpm scaffold`
owns member creation. The template's job is to create exactly the directory the compiler then
fills. Removing one file from a template is a smaller change than deciding a policy.

Two pieces of independent evidence point the same way. The template's `encore.service.ts` carries
a header comment asserting that "The app-level gateway (CORS, authHandler) is declared once in
`services/encore.app`" — a path ADR-0033 deliberately deleted, which means the file is already
carrying a wrong claim nobody is maintaining. And with `services/academorix/academy` gone, that
template file is now the **only** `encore.service.ts` anywhere in the repository, so nothing is
migrated by removing it.

If a hand-authored Encore service is genuinely wanted as a lasting escape hatch, it needs a
mechanism rather than an accident: an explicit opt-out the Compilation Driver reads — a
`"compiler": false` field on the service member's `package.json` — so that the run **succeeds**
while skipping the member, and the skip is visible in the member's own manifest where a reviewer
finds it. That costs a second authority over the emitted surface, and the predictable use is to
freeze a member mid-migration and leave it frozen. This design recommends against it and names it
so the alternative is on the record rather than rediscovered.

### What the `inject` reshape changes, and what it does not

Spec 002's `inject` moves from `readonly string[]` to
`readonly { token: string | null; optional: boolean }[]`. The decision is the human's and it is
made; `.agents/specs/002-definition-primitives/design.md:341` will read the old shape until that
spec's owner lands the amendment. The design consequences are contained, and they are set out in
full under Components — "Injection entries, and the field-set policy one level down". In summary:

- **One file changes**: `lower/derive-transport.ts` reads `entry.token` and skips a `null`, where
  it previously read a string. `optional` is read by nobody in this member.
- **No template changes and no emitted byte changes.** No Template Skeleton has a slot for an
  injection entry; the container resolves dependencies at construction from the authored
  definition, and generated wiring never restates an injection list.
- **A deferred reference is skipped, never rejected.** Spec 011 criterion 8.3 makes a cycle
  containing one satisfiable, so rejecting it would make the compiler refuse a set the Registry
  Package passed — which Property 8 forbids.
- **Requirement 8 is unaffected.** A Provenance Marker names Definitions, not references; an
  injection entry is not a Definition and is never a contributor.
- **An unrecognised key inside an entry is `CMP_UNKNOWN_INJECTION_ENTRY_KEY`**, on the same rule
  as an unrecognised structural field — neither a silent drop nor a silent pass-through — with
  spec 011's IR Version as the versioned form of the same guard.

Two things that were on the table and are **not** designed for, recorded so a later reader does
not reintroduce them: a seventh structural field `optional: readonly number[]`, and a
`null`-sentinel-plus-parallel-array encoding of deferred references. Both were rejected.
`DefinitionStructure` stays at six fields.

### Assumptions from `requirements.md` — discharged or carried

| #   | Assumption                                                        | Status                                                                                                                                                                                                                                                      |
| --- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | The compiler owns the lowering, not the representation            | **Discharged, differently than anticipated.** Spec 011 puts the IR _write operation_ in `@stackra/ir` (its Glossary and criterion 9.3). The compiler drives the write; Requirement 3 stays here.                                                            |
| 2   | Emits into the service tree, not a build directory                | **Discharged.** Confirmed and strengthened: `~encore/clients` resolves only inside the Encore app, so an ignored tree is not merely unreviewable, it is unusable.                                                                                           |
| 3   | A missing service directory is a rejection                        | **Discharged.** `CMP_SERVICE_DIRECTORY_ABSENT`, raised in `plan`; the scaffold template's narrowed job is to create it (Open Question 1).                                                                                                                   |
| 4   | One Compilation Run compiles one Product                          | **Discharged.** `CompilationRequest.product` is singular; the Compilation Driver loops.                                                                                                                                                                     |
| 5   | The Application Manifest is a Target Artefact                     | **Carried, with a named fallback.** Open Question 2: if `encore.app` cannot carry a marker, the fallback is the manifest staying hand-authored and the compiler only validating it.                                                                         |
| 6   | The marker's exact text is not fixed                              | **Discharged.** `COMPILER_MARKER` is fixed in `render/provenance-marker.ts`; the comment-free-format half is Open Question 2.                                                                                                                               |
| 7   | `@stackra/schema` is not a direct dependency                      | **Carried.** Spec 011 criterion 12.5 makes the IR Package depend on the schema vocabulary, so schema values may reach the IR Document. If a Template Skeleton ever needs to _interpret_ one, criterion 1.2 gains a fourth member. No current template does. |
| 8   | 500 definitions / 10 seconds is a stated bound, not a measurement | **Carried.** The fixture is generated; the number is a gate, not a claim.                                                                                                                                                                                   |
| 9   | Check Mode is the compiler's own mode                             | **Discharged.** `checkOnly`, sharing `classify` with the write path — which is what Property 19 asserts.                                                                                                                                                    |
| 10  | "Failure result" is a non-zero exit or a rejected result          | **Discharged.** `CompilationResult` is a discriminated union for the library form; the Compilation Driver maps `ok: false` to a non-zero exit.                                                                                                              |

### Requirements Open Questions 1, 2, 3, 5 — answered or routed

- **OQ 1, where definitions are found.** Answered: the Compilation Driver discovers, the Compiler
  Package does not. Discovery is scoped to one Product's service members and their paired
  packages (ADR-0031), which is the concrete form ADR-0006's prohibition takes here.
- **OQ 2, whether a Service Artefact may declare an Encore-provisioned resource in code.**
  Answered narrowly and conservatively: **no**, under the Reserved Name Set and Template Closure.
  None of the six skeletons has a slot for a database, topic, cron job, bucket or secret
  declaration, so a generated file cannot contain one. This is deliberately more restrictive than
  Requirement 10 demands — Requirement 10 forbids emitting a _provisioning description_, and this
  design additionally emits no in-code declaration — because a seventh template is a decision
  someone can take later with a consumer in hand, whereas a template that emits a resource
  declaration nobody asked for is a second authority over that resource from day one.
  `architecture-guardian` may widen it.
- **OQ 3, new `verify` step or an extension of `pnpm validate`.** Answered as a new step, with the
  reason recorded in Component 7 (the Validator is dependency-free and pre-`pnpm install`; the
  compiler needs its own build). `release-operations` confirms — Open Question 12.
- **OQ 5, whether `.agents/rules/not-built-yet.md` should exist here.** Unchanged and still
  `docs-governance`'s. Confirmed against the tree: `.agents/rules/` holds `README.md`,
  `concurrent-sessions.md`, `secrets.md`, `task-vocabulary.md`, `versions.md` and
  `workspace-layout.md`, and no `not-built-yet.md`. This design cites its prohibitions — no second
  Encore application, no gateway ahead of Encore's, no runtime schema engine — as binding
  constraints, and a reader will not find the file at the path.
