# Requirements Document

## Intake

**Problem:** Specs 002–011 produce definitions — provider descriptors, module declarations,
application declarations, config, events, contracts, schemas, and the intermediate
representation they lower into. Nothing consumes them. Every definition the repository can
currently express is inert: it describes a service, an endpoint surface and a wiring graph
that no process reads and no deployable is built from. A definition that nothing consumes is
indistinguishable from a comment, and the eleven specs that produce definitions cannot be
told apart from eleven elaborate no-ops until something turns one into something that runs.

**Risk class:** critical — on three independent grounds, none of which is the size of the
change:

- **Externally visible contract.** The compiler emits a product's Encore application
  manifest, which is the single place that product's gateway, authentication handler and
  cross-origin policy are configured (ADR-0033). A defect in that emission is a change to
  what strangers on the internet can reach, expressed as generated code nobody wrote.
- **Data loss.** A generator that writes into a working tree can overwrite hand-authored
  work. ADR-0023 already records this failure class for `.agents/` projection and separates a
  repairable drift from an unrepairable conflict. A compiler that does not make the same
  distinction destroys somebody's file the first time an emission path collides with one.
- **Blast radius.** Output of this member is the code that runs in production for every
  service of a product. A wrong emission is not discovered where it was made; it is
  discovered where a request was routed wrongly or an endpoint was exposed that should not
  have been.

**Lifecycle path:** Full spec, both review gates. No shortcut for size or for the fact that
the member does not exist yet. `design.md` must bind each criterion below to a falsifiable
correctness property — determinism and no-partial-emit are properties, not implementations —
and `tasks.md` must order work against two upstream members (`ir`, `registry`) that are being
specified concurrently and do not exist on disk.

## Discovery

**Current behaviour:**

- **Nothing in this repository compiles a definition into anything.** There is no
  `packages/os/compiler`, no `packages/os/ir`, no `packages/os/registry` and no
  `packages/os/schema`. `packages/os/` contains exactly three members — `contracts`,
  `metadata`, `testing` — plus `README.md`.
- **Nothing in this repository produces a definition to compile.** `@stackra/container` and
  `@stackra/application` are absent; the container source that was carried in was parked
  pending its dependency closure. The definition verbs ADR-0037 names (`defineConfig`,
  `defineEvent`, `defineContract`) have no implementation.
- **No Encore application manifest exists anywhere in the tree.** A search for `encore.app`
  across `services/` returns nothing. ADR-0033 requires one per product at
  `services/<product>/encore.app`, and records that the previous root-level manifest was
  deliberately deleted.
- **One Encore service member exists and belongs to no application.**
  `services/academorix/academy` declares `encore.service.ts` and carries `api/`, `config.ts`,
  `AGENTS.md`, `README.md` and a `turbo.jsonc` tag file. `services/figentra/` holds no member
  at all. The state ADR-0033 describes as "a live inconsistency" is still live.
- **The repository already has one working implementation of the generated-artifact law**,
  and it is not a compiler. `tools/scripts/agents-sync.mjs` projects `.agents/` into each
  assistant directory, writes a provenance marker into each generated file, repairs drift on
  a normal run and refuses to overwrite a file whose marker is absent. `pnpm agents:check`
  runs inside `verify`. That mechanism is the precedent this spec is held to, not a new idea
  it introduces.
- **`pnpm verify` is a fixed chain** — `turbo run format:check lint typecheck test build`
  followed by `validate`, `ci:lint`, `ci:check`, `scaffold:check`, `agents:check`,
  `spec:lint`, `spec:status --check`, `imports:check`. A new check earns its place by being
  added to that chain; nothing discovers a check automatically.
- **`tools/scripts/validate-repository.mjs` knows nothing about generated output.** It checks
  required root files, tier tags, task vocabulary, catalog references, source layout and the
  ADR index. It has no concept of an emission path, a provenance marker or a compiler.
- **The rule file this spec was pointed at is not in this repository.** `.agents/rules/`
  holds `concurrent-sessions.md`, `secrets.md`, `task-vocabulary.md`, `versions.md`,
  `workspace-layout.md` and `README.md`. There is no `.agents/rules/not-built-yet.md`; that
  rule exists as an operator-level global rule outside the repository. Its prohibitions are
  treated here as binding constraints and are cited as such, but a reader will not find the
  file at the path.

**Repository topology:**

- This spec: `.agents/specs/012-definition-compiler/`. `.claude/specs/` is a projection of
  that tree, one symlink per spec (ADR-0002 Amendment, ADR-0023).
- The member this spec defines: `packages/os/compiler`, published as `@stackra/compiler`,
  covered by the existing `packages/os/*` glob in `pnpm-workspace.yaml`. No new glob entry.
- Its upstream members, both absent: `packages/os/ir` and `packages/os/registry`
  (`@stackra/ir`, `@stackra/registry`), delivered by spec 011; `packages/os/schema`
  (`@stackra/schema`), delivered by spec 010.
- Its existing dependency: `packages/os/contracts` (`@stackra/contracts`), tagged `tier:lib`.
- The trees this member's output lands in, and which it may not import from:
  `services/figentra/` and `services/academorix/`, each of which is to hold one
  `encore.app` at its root plus one directory per service member.
- Files whose content this spec bears on: root `package.json` (the `verify` chain),
  `tools/scripts/validate-repository.mjs` (no generated-output concept today), `turbo.jsonc`
  (task graph ordering between a compilation task and `build`).
- Shared presets available to the new member: `packages/tooling/{typescript,oxlint,tsdown,vitest}`.

**Dependencies:**

- `@stackra/contracts` — exists at `packages/os/contracts`, tagged `tier:lib`.
- `@stackra/ir` and `@stackra/registry` — do not exist. Spec 011 produces both. This spec
  depends on the behaviour those members deliver, not on criterion numbers inside spec 011,
  because spec 011 is being authored concurrently and its `requirements.md` could not be read
  here — `.agents/specs/011-ir-and-registry/` is an empty directory at the time of writing.
- `@stackra/schema` — does not exist. Spec 010 produces it, upstream of spec 011.
- Encore — the target runtime. Its application manifest format, service declaration form and
  gateway configuration are an external contract this member emits into and does not define.
- Versions: every JS/TS version is a catalog reference in `pnpm-workspace.yaml`; a literal
  range in a member's `package.json` violates `.agents/rules/versions.md`.
- Task names: `build · typecheck · lint · test · format · format:check · clean`, per
  `.agents/rules/task-vocabulary.md` and `turbo.jsonc`.

**Ownership:**

- Placement of the member, the tier boundary, and the decision that a compiler emits into the
  service tree at all — `architecture-guardian` (blocking).
- The new package's layout, barrels and export subpaths — `package-steward` (blocking for a
  new package or subpath).
- Addition of a compilation check to the `verify` chain and its position in the task graph —
  `release-operations` (blocking).
- What the emission suite must prove, and whether a golden-output test is the right level —
  `test-engineer` (blocking on a red suite or an untested failure path).
- Catalog entries for anything the member needs — `dependency-steward`.
- The IR's shape and the registry's validation rules — spec 011's author. This spec consumes
  both and defines neither.
- ADR and rule text touched by the discovery finding about the missing rule file —
  `docs-governance`.

**Constraints:**

- `apps/academorix/docs/src/adr/0033-one-encore-application-per-product.md` (**Accepted**) — one Encore
  application per product; the manifest at `services/<product>/encore.app` is the only place
  that product's gateway and cross-origin policy are configured; Encore's own gateway is the
  API gateway and adding a member in front of it is a finding.
- `apps/academorix/docs/src/adr/0009-container-definition-api.md` (**Accepted**) — decision 4 separates
  the structural half of a definition from the implementation half and states that the
  implementation half never crosses into a compiled representation; decision 5 gives tokens
  stable string identities precisely so a static reader can recover a dependency list. Its
  second clarification scopes deployment modelling to what Encore does not own.
- `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md` (**Accepted**) — definition verbs
  are the family whose values a compiler reads at build time, and such a value holds no
  function references at all, not even deferred ones.
- `apps/academorix/docs/src/adr/0023-generated-artifacts.md` (**Accepted**) — generated artifacts are
  never the source of truth; the provenance marker is the whole mechanism separating
  repairable drift from a conflict that is never overwritten; the check runs inside `verify`.
- `apps/academorix/docs/src/adr/0007-os-package-family.md` (**Accepted**) — the `compiler` row reads
  "Definitions → IR → Encore target", and `ir`, `registry` and `schema` are separate members.
- `apps/academorix/docs/src/adr/0006-orm-direction.md` (**Accepted**) — no global entity registry
  spanning packages; generating one package's artefacts must not require resolving every
  model in the repository.
- The operator-level standing rule set (`not-built-yet`) forbids a runtime schema or resource
  engine in favour of coded resources plus build-time codegen, forbids an API gateway in
  front of Encore, forbids a second Encore application, and forbids a Nest.js layer. A
  compiler is the component most able to reintroduce any of them by accident.
- `.agents/rules/workspace-layout.md` — a shared package holds no product enumeration or
  literal; placement and scope follow the root.
- `.agents/rules/concurrent-sessions.md` — specs 010 and 011 are being authored by concurrent
  sessions in this same working tree.

**Sources:**

| Source                                                                      | What it established                                                                                                       |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `ls packages/os/`                                                           | `contracts`, `metadata`, `testing`, `README.md` only — no `compiler`, `ir`, `registry` or `schema`                        |
| `ls services/figentra/` and `ls services/academorix/academy/`               | `services/figentra/` holds no member; `academy` is an Encore service with `encore.service.ts`, `api/`, `config.ts`        |
| `find services -name encore.app`                                            | no Encore application manifest exists anywhere in the tree                                                                |
| `apps/academorix/docs/src/adr/0033-one-encore-application-per-product.md`              | one application per product; manifest path; Encore's gateway is the API gateway; a second gateway is a finding            |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`, decision 4            | the implementation half of a definition never crosses into a compiled representation                                      |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`, clarification 2       | Encore provisions and deploys Encore services, databases, Pub/Sub, cron, buckets and secrets; those are never modelled    |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`, Decision 1       | definition verbs return inert data read by `@stackra/registry` and `@stackra/compiler`, holding no function references    |
| `apps/academorix/docs/src/adr/0023-generated-artifacts.md`                             | the provenance marker, the drift/conflict table, and `--check` inside `verify`                                            |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`, rows 53–56                   | `schema`, `ir`, `registry`, `compiler` as four separate members; the compiler's row is "Definitions → IR → Encore target" |
| `apps/academorix/docs/src/plans/os-package-roadmap.mdx`, Part 2 and Part 3             | spec 012 depends on spec 011 and ADR-0033, and terminates the chain that unblocks specs 002–006                           |
| `package.json`, `verify` script                                             | the exact `verify` chain a new check must be added to                                                                     |
| `tools/scripts/validate-repository.mjs`                                     | the validator has no emission-path, provenance or compiler concept                                                        |
| `tools/scripts/agents-sync.mjs` (via ADR-0023)                              | a working precedent for marker, drift repair, conflict refusal and check mode                                             |
| `ls .agents/specs/010-schema-definition/ 011-ir-and-registry/`              | both directories are empty — upstream requirements could not be read                                                      |
| `ls .agents/rules/`                                                         | there is no `.agents/rules/not-built-yet.md` in this repository                                                           |
| `pnpm-workspace.yaml`                                                       | `packages/os/*` is an existing glob; `catalogMode: prefer`                                                                |
| `.agents/specs/004-application-split/requirements.md`, Requirements 2 and 5 | a module declaration is inert data carrying imports, descriptors and an export set, and the export set is enforced        |

## Introduction

Eleven specs in this family describe how to say something. This one is the first that
describes how to make something said turn into something that runs.

The chain is fixed by ADR-0007 and the package roadmap: definition verbs return inert data;
the registry validates a collection of that data against the intermediate representation's
shape; the compiler lowers validated definitions into that representation and emits, from it,
the code that constitutes a product's Encore application. Until this member exists, the
container's provider descriptors, the application package's module graph, the config, event
and contract definitions and the schemas beneath them all describe a system that no process
assembles. Each of those specs is individually testable and collectively unrealised.

The output target is not open. ADR-0033 decided that each product owns exactly one Encore
application, that the manifest at `services/<product>/encore.app` is the only place that
product's gateway and cross-origin policy are configured, and that Encore's own gateway _is_
the API gateway — a member placed in front of it is a finding, not an option. This compiler
emits into that topology. The most valuable thing the requirements below do is not describe
what the compiler produces; it is fix, as rejection behaviour, the four things it must refuse
to produce: a second application for a product, a second gateway ahead of Encore's, an
artefact for something Encore already provisions, and any output at all from a definition set
the registry has not passed.

Two properties carry the rest of the document. **Determinism**: the same input produces
byte-identical output, so a generated diff is a signal and a re-run is not a change.
**Generated output is never the source of truth**: each artefact says what produced it and
which definition it came from, drift is repaired without argument, and a file that does not
claim to be generated is never overwritten — the exact distinction ADR-0023 already draws for
the one generator this repository operates today.

**Users:**

- **Consumer Author** — the contributor who writes definitions in a product or platform
  member and needs them to become a running service.
- **Package Author** — the contributor implementing `@stackra/compiler`.
- **Reviewer** — the contributor reading a merge request whose diff contains generated files
  and who must decide whether the generated change follows from the definition change.
- **Release Operator** — the contributor or job that runs `verify` and needs a compilation
  mismatch to fail there rather than in a deployed environment.

**Business outcome:** A definition written in this repository becomes a deployed Encore
service without anyone hand-writing the wiring between the two, and the wiring that was
written for them is reviewable as a diff rather than trusted as a black box.

**In scope:** lowering a validated definition set into the intermediate representation;
emitting Encore service artefacts into a product's service tree; emitting exactly one Encore
application manifest per product; byte-identical output for identical input; provenance
marking, drift repair and conflict refusal; a check mode that reports without writing;
diagnostics that name the offending definition; all-or-nothing emission; and the compilation
check's place in the repository's verification chain.

**Out of scope:**

- **Definition validation rules** — duplicate identities, unresolved references and provider
  declarations are the registry's, by ADR-0007's own member rows. Re-deriving them here would
  produce two rule sets that disagree, and the disagreement would surface as a compiler that
  accepts what the registry rejected.
- **The intermediate representation's shape** — owned by `@stackra/ir` (spec 011). The
  compiler conforms to the shape; it does not define it.
- **The schema vocabulary** — owned by `@stackra/schema` (spec 010), two members upstream.
- **Provisioning or deploying an Encore-provisioned resource** — Encore provisions and
  deploys Encore services, databases, Pub/Sub, cron, buckets and secrets, and ADR-0009's
  second clarification states those are never modelled. A compiler emitting a description of
  something Encore already owns creates a second authority over one resource.
- **Non-Encore deployables** — Next.js apps, Vite SPAs, Expo builds, the docs app and edge
  workers sit outside Encore's authority and belong to the infrastructure declaration layer
  (spec 009). Admitting them here would make one member responsible for two deployment models
  that share nothing but the word "build".
- **A second compilation target** — a client SDK, an OpenAPI document, a GraphQL schema or a
  React binding. Each is a plausible second target and none has a consumer yet; a target with
  no consumer is a guess about a shape.
- **Generated persistence entities** — ADR-0009 permits them under three conditions, and
  deciding whether to take that option belongs to the ORM spec, which owns the migrator and
  the entity layout.
- **Creating a service member that does not exist** — `pnpm scaffold` owns member creation,
  including the tier tag, the task set and the manifest. A compiler that also scaffolds is a
  second member generator.
- **Decorator-authored definitions** — spec 005 makes decorators one authoring syntax that
  produces the same descriptors. The compiler reads descriptors and is indifferent to how a
  Consumer Author wrote them.

**Measurable success:** Three facts, each an acceptance criterion below rather than a
separate measure. (a) Two compilation runs over an identical definition set, on two different
machines, produce byte-identical target artefacts — criterion 6.1 and criterion 6.5. (b) A
compilation run that reports any diagnostic leaves every target artefact at its pre-run
content — criterion 9.1. (c) `pnpm verify` fails, naming the emission path, when a target
artefact in the working tree differs from what the definitions currently compile to —
criterion 11.3.

## Glossary

| Term                        | Definition                                                                                                                                                                                                                                |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Compiler Package            | The workspace member at `packages/os/compiler`, published as `@stackra/compiler`, owning the lowering of definitions into an IR Document and the emission of Target Artefacts. The subject of most criteria below. Absent today.          |
| IR Package                  | The workspace member at `packages/os/ir`, published as `@stackra/ir`, owning the shape of the IR Document. Delivered by spec 011; absent today.                                                                                           |
| Registry Package            | The workspace member at `packages/os/registry`, published as `@stackra/registry`, owning duplicate, reference and provider validation over a Definition Set. Delivered by spec 011; absent today.                                         |
| Contracts Package           | The workspace member at `packages/os/contracts`, published as `@stackra/contracts`, declaring the shared vocabulary these members compile against.                                                                                        |
| Definition Verb             | A `define*` function of ADR-0037's second family, whose returned value is inert data read at build time and holds no function reference.                                                                                                  |
| Definition                  | One value returned by a Definition Verb, carrying an identity by which the value is named in a report.                                                                                                                                    |
| Structural Half             | The serializable part of a declaration — its kind, identity, declared dependencies and scope — which a reader can inspect without executing it.                                                                                           |
| Implementation Half         | The runtime-only part of a declaration — factory functions, disposal functions and class references — which ADR-0009 decision 4 keeps out of any compiled representation.                                                                 |
| Definition Set              | The collection of Definitions presented to one Compilation Run for one Product.                                                                                                                                                           |
| Validation Verdict          | The Registry Package's report over one Definition Set, stating either that the Definition Set is valid or naming each defect the Registry Package found.                                                                                  |
| Validated Definition Set    | A Definition Set carrying a Validation Verdict that names no defect.                                                                                                                                                                      |
| IR Document                 | The single lowered representation of one Validated Definition Set, conforming to the shape the IR Package declares, from which Target Artefacts are derived.                                                                              |
| Compilation Run             | One invocation of the Compiler Package over one Definition Set for one named Product, ending in either a written set of Target Artefacts or a failure result.                                                                             |
| Product                     | A named product owning its own package, service and app trees — Figentra and Academorix today.                                                                                                                                            |
| Product Service Tree        | The directory `services/<product>/`, holding that Product's Application Manifest at its root and one directory per Encore Service.                                                                                                        |
| Encore Application          | The deployable unit declared by one Product's Application Manifest, containing that Product's Encore Services and exposing that Product's gateway.                                                                                        |
| Encore Service              | A service member belonging to one Encore Application, declaring itself as an Encore service within its own directory in the Product Service Tree.                                                                                         |
| Application Manifest        | The file `services/<product>/encore.app`, the single place one Product's gateway, authentication handler and cross-origin policy are configured, per ADR-0033.                                                                            |
| Target Artefact             | Any file a Compilation Run writes — a Service Artefact or an Application Manifest.                                                                                                                                                        |
| Service Artefact            | A Target Artefact belonging to exactly one Encore Service and written within that Encore Service's own directory.                                                                                                                         |
| Emission Path               | The repository-relative path at which one Target Artefact is written.                                                                                                                                                                     |
| Emission Order              | The total order over the members of any emitted collection, derived from the identities the IR Document carries rather than from the order in which the Definition Set was read.                                                          |
| Provenance Marker           | The statement written into a Target Artefact identifying the Compiler Package as its producer and naming the Definitions it was derived from, per ADR-0023.                                                                               |
| Drift                       | The state of a file at an Emission Path that carries a Provenance Marker and whose content differs from the content the current Compilation Run produced.                                                                                 |
| Conflict                    | The state of a file at an Emission Path that carries no Provenance Marker, and which the Compiler Package therefore cannot prove was ever its own output.                                                                                 |
| Check Mode                  | A Compilation Run requested to report Drift and Conflict and to write no Target Artefact.                                                                                                                                                 |
| Compilation Diagnostic      | One report of a condition that stops a Compilation Run, naming what was found, which Definition it was found in, and which rule the Definition failed.                                                                                    |
| Encore-Provisioned Resource | An Encore service, database, Pub/Sub topic, cron job, object storage bucket or secret, which Encore provisions and deploys and which ADR-0009's second clarification keeps out of any modelling this repository performs.                 |
| Non-Encore Deployable       | A deployable outside Encore's authority — a Next.js app, a Vite SPA, an Expo build, the docs app, an edge worker — whose declaration belongs to the infrastructure declaration layer.                                                     |
| Workspace Quality Gate      | The repository's combined format-check, lint, type-check, test, build and validation step, run under the task names the repository's task vocabulary defines. A criterion naming it is satisfied when the gate reports the stated result. |
| Tier Tag                    | The workspace marker declaring which other tiers a member may depend on and which may depend on the member.                                                                                                                               |
| Entry Point                 | A path at which a consumer may import from a member, as declared by that member's package manifest.                                                                                                                                       |
| Package Author              | The contributor implementing the Compiler Package.                                                                                                                                                                                        |
| Consumer Author             | The contributor writing Definitions in another workspace member.                                                                                                                                                                          |
| Reviewer                    | The contributor approving a change whose diff contains Target Artefacts.                                                                                                                                                                  |
| Release Operator            | The contributor or continuous-integration job running the Workspace Quality Gate.                                                                                                                                                         |

## Requirements

### Requirement 1: A platform member that consumes definitions and imports no product

**User Story:** As a Package Author, I want the compiler to be one platform member that
depends only on the definition side of the family, so that emitting a product's code does not
make a shared member depend on that product.

#### Acceptance Criteria

1. THE Compiler Package SHALL publish lowering of a Definition Set into an IR Document and
   emission of Target Artefacts as its root Entry Point surface.
2. THE Compiler Package SHALL limit its workspace-local dependencies to the IR Package, the
   Registry Package and the Contracts Package.
3. THE Compiler Package SHALL carry the platform-primitives Tier Tag.
4. THE Compiler Package SHALL derive each Emission Path from data the IR Document carries.
5. IF the Compiler Package declares a workspace-local dependency on a member belonging to a
   Product, THEN THE Workspace Quality Gate SHALL report a failure naming the dependency.
6. IF the Compiler Package's published source contains a Product name as a literal value,
   THEN THE Workspace Quality Gate SHALL report a failure naming the file.

### Requirement 2: One input, already validated, and only its structural half

**User Story:** As a Consumer Author, I want the compiler to consume what the registry has
already passed and to read only the serializable half of it, so that one rule set decides
validity and no compiled output can depend on a function that exists at runtime.

#### Acceptance Criteria

1. WHEN a Compilation Run begins, THE Compiler Package SHALL accept one Definition Set and
   one Product identifier as the input to that Compilation Run.
2. THE Compiler Package SHALL read the Structural Half of each Definition in the Definition
   Set.
3. THE Compiler Package SHALL determine duplicate-identity, unresolved-reference and
   provider-declaration defects from the Validation Verdict alone.
4. IF a Definition Set presented to a Compilation Run carries no Validation Verdict, THEN THE
   Compiler Package SHALL reject the Compilation Run and report that the Definition Set is
   unvalidated.
5. IF a Definition Set presented to a Compilation Run carries a Validation Verdict naming a
   defect, THEN THE Compiler Package SHALL reject the Compilation Run and report the
   Registry Package's own Compilation Diagnostic for that defect, adding no second
   Compilation Diagnostic for the same defect.
6. IF a Definition in the Definition Set carries an Implementation Half member, THEN THE
   Compiler Package SHALL reject the Compilation Run and report the Definition identity and
   the member name.

### Requirement 3: One intermediate representation between definitions and output

**User Story:** As a Reviewer, I want every emitted file to come from one lowered
representation rather than from the definitions directly, so that what the compiler
understood can be inspected separately from what the compiler wrote.

#### Acceptance Criteria

1. WHEN a Compilation Run receives a Validated Definition Set, THE Compiler Package SHALL
   produce one IR Document conforming to the shape the IR Package declares.
2. THE Compiler Package SHALL derive the content of each Target Artefact from the IR Document
   rather than from the Definition Set.
3. WHEN a Compilation Run produces an IR Document, THE Compiler Package SHALL record in that
   IR Document the identity of each Definition the IR Document was derived from.
4. WHERE a Compilation Run is requested to stop after lowering, THE Compiler Package SHALL
   report the IR Document and write no Target Artefact.
5. IF a Definition in a Validated Definition Set has no representation in the shape the IR
   Package declares, THEN THE Compiler Package SHALL reject the Compilation Run and report
   the Definition identity and the absent representation.

### Requirement 4: Emission into the Encore service target

**User Story:** As a Consumer Author, I want each service I have defined to be emitted into
that service's own directory in its product's service tree, so that a generated file sits
beside the member it belongs to and a service's output is reviewable on its own.

#### Acceptance Criteria

1. WHEN a Compilation Run emits, THE Compiler Package SHALL write one set of Service
   Artefacts for each Encore Service the IR Document names.
2. THE Compiler Package SHALL place each Service Artefact within that Encore Service's own
   directory inside the Product Service Tree of the Product named in the Compilation Run.
3. THE Compiler Package SHALL name each Encore Service in the emitted output by the identity
   the IR Document carries for that Encore Service.
4. IF the IR Document names an Encore Service whose directory is absent from the Product
   Service Tree, THEN THE Compiler Package SHALL reject the Compilation Run and report the
   Encore Service identity and the expected directory.
5. IF the IR Document names an Encore Service belonging to a Product other than the Product
   named in the Compilation Run, THEN THE Compiler Package SHALL reject the Compilation Run
   and report both Product names.

### Requirement 5: One application manifest per product, and one gateway

**User Story:** As a Release Operator, I want the compiler to emit exactly one application
manifest for a product and to refuse anything that would put a second routing surface in
front of it, so that a product's gateway stays the one place its routing, authentication and
cross-origin policy are decided.

#### Acceptance Criteria

1. WHEN a Compilation Run emits for a Product, THE Compiler Package SHALL write one
   Application Manifest at the root of that Product's Product Service Tree.
2. THE Compiler Package SHALL confine the emitted routing, authentication-handler and
   cross-origin configuration of one Product to that Product's Application Manifest.
3. IF a Compilation Run would write a second Application Manifest for one Product, THEN THE
   Compiler Package SHALL reject the Compilation Run and report both Emission Paths.
4. IF the IR Document declares more than one Encore Application for one Product, THEN THE
   Compiler Package SHALL reject the Compilation Run and report each declared Encore
   Application identity.
5. IF the IR Document declares a request-routing surface or an authentication surface
   positioned ahead of the Encore Application's own gateway, THEN THE Compiler Package SHALL
   reject the Compilation Run and report the Definition identity that declared the surface.
6. IF the IR Document declares an in-process call from an Encore Service of one Product to an
   Encore Service of another Product, THEN THE Compiler Package SHALL reject the Compilation
   Run and report both Encore Service identities.

### Requirement 6: Identical input produces byte-identical output

**User Story:** As a Reviewer, I want a generated diff to mean a definition changed, so that
re-running the compiler is not itself a change and a review of generated output is worth
doing.

#### Acceptance Criteria

1. WHEN a Compilation Run is repeated over an identical Definition Set for the same Product,
   THE Compiler Package SHALL write Target Artefact content byte-identical to the content the
   preceding Compilation Run wrote.
2. THE Compiler Package SHALL derive the content of each Target Artefact from the Definition
   Set and the Product identifier alone.
3. THE Compiler Package SHALL order the members of each emitted collection by the Emission
   Order.
4. THE Compiler Package SHALL exclude wall-clock timestamps, host names, absolute filesystem
   paths, user names and process identifiers from Target Artefact content.
5. WHEN a Compilation Run over an identical Definition Set for the same Product runs on a
   second machine, THE Compiler Package SHALL write Target Artefact content byte-identical to
   the content written on the first machine.
6. IF two Compilation Runs over an identical Definition Set produce differing Target Artefact
   content, THEN THE Workspace Quality Gate SHALL report a failure naming the Emission Path
   and both content digests.

### Requirement 7: Emitted output is marked, repaired, and left alone when it is hand-authored

**User Story:** As a Consumer Author, I want a generated file to say that it is generated and
a hand-written file at the same path to survive untouched, so that a mistaken emission path
costs a failed run rather than somebody's work.

#### Acceptance Criteria

1. THE Compiler Package SHALL write a Provenance Marker into each Target Artefact.
2. THE Compiler Package SHALL name, in each Provenance Marker, the Compiler Package as the
   producer of that Target Artefact.
3. WHEN a Compilation Run finds Drift at an Emission Path, THE Compiler Package SHALL replace
   that file's content with the content the Compilation Run produced.
4. WHEN a Compilation Run replaces a file's content because of Drift, THE Compiler Package
   SHALL report the repaired Emission Path.
5. IF a Compilation Run finds a Conflict at an Emission Path, THEN THE Compiler Package SHALL
   leave that file's content unchanged.
6. IF a Compilation Run finds a Conflict at an Emission Path, THEN THE Compiler Package SHALL
   report the Emission Path and the absence of the Provenance Marker as the reason.
7. IF a Compilation Run reports a Conflict, THEN THE Compiler Package SHALL end that
   Compilation Run with a failure result.
8. WHERE Check Mode is requested, THE Compiler Package SHALL report each Drift and each
   Conflict found and write no Target Artefact.
9. WHERE Check Mode is requested, WHEN a Compilation Run finds Drift, THE Compiler Package
   SHALL end that Compilation Run with a failure result.

### Requirement 8: Every emitted artefact names the definition it came from

**User Story:** As a Reviewer, I want each generated file to name the definitions that
produced it, so that a generated change can be traced to the authored change without running
the compiler.

#### Acceptance Criteria

1. THE Compiler Package SHALL record in each Target Artefact the identity of each Definition
   that contributed content to that Target Artefact.
2. THE Compiler Package SHALL record in each Target Artefact the statement that the Target
   Artefact is generated and that the named Definitions are the files to edit instead.
3. WHEN a Compilation Run is asked for the origin of one Emission Path, THE Compiler Package
   SHALL report the identity of each Definition that contributed content to the Target
   Artefact at that Emission Path.
4. IF the IR Document would produce Target Artefact content attributable to no Definition,
   THEN THE Compiler Package SHALL reject the Compilation Run and report the Emission Path.

### Requirement 9: A run that cannot complete writes nothing and names what stopped it

**User Story:** As a Release Operator, I want a failed compilation to leave the working tree
exactly as it found it, so that a half-emitted product is not a state anyone has to diagnose.

#### Acceptance Criteria

1. IF a Compilation Run reports a Compilation Diagnostic, THEN THE Compiler Package SHALL
   leave each Target Artefact at the content that Target Artefact held before the Compilation
   Run began.
2. WHEN a Compilation Run detects more than one Compilation Diagnostic, THE Compiler Package
   SHALL report each detected Compilation Diagnostic within that Compilation Run.
3. THE Compiler Package SHALL name, in each Compilation Diagnostic, the identity of the
   Definition the diagnostic was raised against.
4. THE Compiler Package SHALL name, in each Compilation Diagnostic, the Emission Path that
   would have been written and the rule the Definition failed.
5. WHEN a Compilation Run reports at least one Compilation Diagnostic, THE Compiler Package
   SHALL end that Compilation Run with a failure result.
6. IF a Compilation Run ends before each Target Artefact the IR Document names has been
   written, THEN THE Compiler Package SHALL leave each Target Artefact at the content that
   Target Artefact held before the Compilation Run began.

### Requirement 10: The compiler's authority stops where Encore's begins

**User Story:** As an architecture reviewer, I want the compiler to refuse to describe what
Encore already provisions and what a different declaration layer already owns, so that one
resource has one authority.

#### Acceptance Criteria

1. THE Compiler Package SHALL confine the output of a Compilation Run to Service Artefacts
   and one Application Manifest.
2. IF the IR Document declares provisioning or deployment of an Encore-Provisioned Resource,
   THEN THE Compiler Package SHALL reject the Compilation Run and report the Definition
   identity that declared it.
3. IF the IR Document names a Non-Encore Deployable, THEN THE Compiler Package SHALL reject
   the Compilation Run and report the Non-Encore Deployable identity and the declaration
   layer that owns it.
4. THE Compiler Package SHALL complete each Compilation Run for a Product before the build
   task that compiles that Product's service members begins.
5. WHILE a Product's Encore Application is serving requests, THE Compiler Package SHALL
   perform no Compilation Run for that Product.
6. IF a Compilation Run would require resolving Definitions belonging to a member other than
   the members of the Product named in the Compilation Run, THEN THE Compiler Package SHALL
   reject the Compilation Run and report the member names.

### Requirement 11: Compilation is checked by the repository's verification chain

**User Story:** As a Release Operator, I want a definition that no longer matches its
generated output to fail verification, so that the mismatch is found at the gate rather than
in a deployed environment.

#### Acceptance Criteria

1. THE Compiler Package SHALL accept a Compilation Run request from a task named in the
   repository's task vocabulary.
2. WHEN the Workspace Quality Gate runs, THE Workspace Quality Gate SHALL request a Check
   Mode Compilation Run for each Product holding at least one Encore Service.
3. IF a Check Mode Compilation Run reports Drift, THEN THE Workspace Quality Gate SHALL
   report a failure naming the Emission Path.
4. IF a Check Mode Compilation Run reports a Conflict, THEN THE Workspace Quality Gate SHALL
   report a failure naming the Emission Path.
5. IF a Check Mode Compilation Run reports a Compilation Diagnostic, THEN THE Workspace
   Quality Gate SHALL report a failure naming the Definition identity in that Compilation
   Diagnostic.
6. WHERE a Product holds no Encore Service, THE Workspace Quality Gate SHALL report success
   for that Product without requesting a Compilation Run.

## Non-Functional Requirements

### Requirement 12: Bounded compilation, bounded failure, bounded dependency cost

**User Story:** As a Consumer Author, I want compilation to finish inside the edit-check loop
and to cost no dependency beyond the three members it is built on, so that generating output
is a step people run rather than one they avoid.

#### Acceptance Criteria

1. WHEN a Compilation Run receives a Validated Definition Set of at most 500 Definitions, THE
   Compiler Package SHALL complete that Compilation Run within 10 seconds at the 95th
   percentile on the repository's continuous-integration runner.
2. IF a Compilation Run has not completed within 120 seconds, THEN THE Compiler Package SHALL
   end that Compilation Run and report the Product identifier and the elapsed time.
3. THE Compiler Package SHALL limit its published runtime dependencies to the IR Package, the
   Registry Package and the Contracts Package.
4. IF the Compiler Package declares a published runtime dependency outside the three members
   named in criterion 12.3, THEN THE Workspace Quality Gate SHALL report a failure naming the
   dependency.
5. THE Compiler Package SHALL express each dependency version as a reference to the
   workspace's central version catalog.

## Assumptions

Each of these was decided in place of asking, and each can be corrected in one pass.

1. **The compiler owns the lowering, not the representation.** ADR-0007's row reads
   "Definitions → IR → Encore target", which reads as one pipeline the compiler performs
   end to end; spec 011 owns `ir` and `registry`. This document resolves the overlap as:
   `@stackra/ir` declares the IR Document's _shape_, `@stackra/registry` decides _validity_,
   and the Compiler Package performs the _lowering_ from a validated definition set into a
   document of that shape. If spec 011 places the lowering in the registry instead,
   Requirement 3 moves there and this spec keeps only emission.
2. **The compiler emits into the service tree, not into a build output directory.** Generated
   artefacts are checked in and reviewable as a diff — the property ADR-0023 and Requirement 7
   depend on. The alternative, emitting into an ignored build directory, makes determinism
   unobservable in review.
3. **A missing service directory is a rejection, not something the compiler creates.**
   `pnpm scaffold` owns member creation. Criterion 4.4 encodes this.
4. **One compilation run compiles one product.** ADR-0033 gives each product its own
   application; a run spanning two products would need to decide which manifest it was
   writing. The Workspace Quality Gate requests one run per product (criterion 11.2).
5. **The Application Manifest is a target artefact, not a hand-written file.** ADR-0033
   requires one per product and none exists today. If the manifest is intended to stay
   hand-written, criteria 5.1 and 5.3 change and the compiler only validates it.
6. **The provenance marker's exact text is not fixed here.** ADR-0023 fixes the mechanism and
   the drift/conflict semantics; the wording, and whether it can live in a file format that
   has no comment syntax, is a design question.
7. **`@stackra/schema` (spec 010) is not a direct dependency.** The compiler reads the IR
   Document, which the IR Package shapes. If the IR Document embeds schema values that only
   `@stackra/schema` can interpret, criterion 1.2 gains a fourth member.
8. **500 definitions and 10 seconds in criterion 12.1 are a stated starting bound, not a
   measurement.** No definition set exists to measure. The numbers are there so the bound is
   falsifiable; replace them with measured values once a real product compiles.
9. **Check Mode is the compiler's own mode, invoked by a repository task.** This mirrors
   `agents-sync.mjs --check` inside `verify` rather than inventing a second mechanism.
10. **"Failure result" means a non-zero process exit when the Compilation Run is invoked as a
    task, and a rejected result when invoked as a library call.** The criteria are written in
    terms of the run's outcome so that both invocation forms are covered by one statement.

## Open Questions

These are decisions this spec cannot make alone. Each names who resolves it.

1. **Where the definitions a compilation run compiles are found.** This spec takes a
   Definition Set as input and does not say who collects it. Collection could be the
   registry's (spec 011) or a discovery step of its own. ADR-0006's prohibition on resolving
   every model in the repository bears on the answer — resolve with spec 011's author and
   `architecture-guardian`.
2. **Whether a service artefact may declare an Encore-provisioned resource in code.**
   Requirement 10 forbids emitting a _provisioning or deployment description_. Whether a
   generated service file may contain the in-code declaration by which Encore itself
   provisions a database or a topic is a narrower question this spec deliberately leaves
   open — `architecture-guardian`.
3. **Whether the compilation check is a new `verify` step or an extension of `pnpm validate`.**
   `verify` is an explicit chain and `validate-repository.mjs` has no generated-output concept
   — `release-operations`.
4. **Whether `services/academorix/academy` is compiled or left as it stands.** It is an Encore
   service with no application manifest today; it is the natural first subject and also the
   riskiest, being the only real service in the tree — `architecture-guardian`.
5. **Whether `.agents/rules/not-built-yet.md` should exist in this repository.** Its
   prohibitions are cited throughout this spec and the file is not here — `docs-governance`.
6. **Whether `tools/scaffold/templates/services/encore` survives, and on what terms.** That
   template scaffolds a **hand-authored** Encore service — it emits `encore.service.ts`, the
   same file Requirement 4 makes the compiler emit. Both cannot own it. Requirement 7 already
   supplies the mechanism (a hand-authored file is left alone, not repaired), so the question
   is not technical but editorial: is a hand-authored Encore service a supported escape hatch,
   or a migration state with an end date? Left unanswered, the collision is discovered by
   whoever next runs `pnpm scaffold services/encore` into a product the compiler also emits
   into — `architecture-guardian` with `release-operations`.

7. **Confirmed since this document was written: Encore is in scope.**
   `apps/academorix/docs/src/architecture/plan-conformance.mdx` listed "Encore runtime boundary" as out of
   scope with the claim "No member runs on Encore; the template is runtime-neutral" — false
   against the tree, since `services/academorix/academy` declares `encore.service.ts`. That
   page was amended on 2026-09-24 and the row moved to an explicit came-back-into-scope
   section, together with "Schema and IR", "Compiler architecture", "OS registry" and "Module
   definition and composition". **This spec's Encore target is no longer contradicted by a
   landed document.** Recorded here because a reader of an earlier revision would have found
   the contradiction and had no way to know it was resolved.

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

Two deliberate exceptions to the solution-free rule are recorded rather than hidden. The
Encore application manifest, the Encore service and the Product Service Tree path are named
directly because ADR-0033 fixes them as the externally decided contract this member emits
into — a criterion that described them abstractly would be untestable against the one thing
that decides whether the output runs. The Provenance Marker is named directly for the same
reason: ADR-0023 makes the marker itself the mechanism, not an implementation of one.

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
