# Requirements Document

## Intake

**Problem:** A product's infrastructure requirements — the hostnames it answers on, whether
each is reachable from the public internet, which security profile guards it, and who owns
the resource — are not written down anywhere in this repository, in any form. The first
product that needs a hostname will therefore state it wherever it is provisioned, and the
second will state it somewhere else. Once two places describe one hostname, neither can be
trusted: a change made in one is silently absent from the other, a resource nobody claims is
nobody's to delete, and a hostname two products both believe they own is discovered when one
of them takes it.

**Risk class:** critical — and the classification is worth stating precisely, because nothing
in this spec's scope provisions anything. It is critical on three independent grounds:

- **Externally visible contract.** A hostname and its public/internal reachability are what
  the internet sees. A declaration that says `public` is a statement about a surface strangers
  can reach.
- **Permissions and ownership.** The ownership class decides which party may claim a resource.
  A tenant-owned hostname claimed as platform-owned, or a platform subtree claimed by one
  product, is an authorisation error expressed as configuration.
- **Credentials.** Reaching any infrastructure provider requires a credential, and the
  declaration layer is where a well-meaning author would put an account identifier next to a
  token. The requirements below therefore make credential values a rejection behaviour rather
  than a convention.

**Lifecycle path:** Full spec, both review gates. No shortcut for size. The declaration layer
is the input every later provisioning step trusts; a defect here is not discovered where it
was made, it is discovered where a resource was created wrongly.

## Discovery

**Current behaviour:**

Nothing in this repository declares, collects or validates infrastructure intent. There is no
`infrastructure/` directory, no Terraform of any kind, no security policy files and no
infrastructure schema. The source document this spec is drawn from describes several of these
as _existing_ — its §19 keeps "the existing structure" of `infrastructure/terraform/`, §38
keeps `infrastructure/policies/*.yaml`, §27 evolves `infrastructure/schemas/cloud.schema.json`,
and §39 builds on `infrastructure/terraform/systems/edge/`. **None of those exist here.** The
document was written against a different repository; everything it treats as migration is
greenfield in this one.

A file named `cloud.yaml` does exist at the repository root, and it does something the source
document never mentions: it is the explicit enrolment list of deployable members, read by a
generator that emits per-deployable continuous-integration jobs, with a drift check wired into
the repository's `verify` script and the file itself named in the required-root-file inventory.
Its list is empty today, and its own header records the reasoning that an enrolment is explicit
because "filesystem discovery means adding a directory silently adds a deploy target, and
renaming one silently removes it".

Two properties of that existing file bear directly on this work. First, its header states
"Secrets: None — names and targets only, never a credential". Second, its reader parses only
the `deployables:` block: a top-level key appearing before that block is skipped, and one
appearing after it terminates parsing at the dedent. **An unrecognised top-level key is
silently ignored rather than rejected** — so content added to that file under a new top-level
key would parse as valid and have no effect, which is the failure mode hardest to notice.

The platform primitives tier holds three of the thirty-seven members its authoritative list
defines: `contracts`, `metadata` and `testing`. The members named `ir`, `registry` and
`compiler` are on that list and are **not built**. A separate accepted decision defers "a
contract registry, contract IR, generator pipeline" with the explicit revival trigger that
those three members exist and have a consumer. That trigger is unmet.

No product exposes an API surface today. The apps tree holds console, landing, coach, family
and docs members; there is no `api` member under any product. The services tree holds one
member, `services/academorix/academy`, and **neither product has an application manifest** at
its service-directory root, which the accepted one-application-per-product decision requires.

On secrets: `.env.example` is deleted in the working tree, and the repository is bound to a
vault whose folder layout is recorded as `/agents` for developer and MCP tokens, `/ci` for
continuous-integration credentials read over OIDC, and `/services/<name>` for per-service
runtime secrets. No member declares an application secret today.

**Repository topology:** This work has **no obvious home, and that is a discovery finding
rather than a design preference.** The source document proposes two placements that this
repository's enrolled roots do not admit:

- `apps/<product>/api/infrastructure/` for the declarations. The workspace globs are `apps/*`,
  `apps/*/*`, `packages/os/*`, `packages/tooling/*`, `packages/*/*` and `services/*/*`, so
  `apps/figentra/api` would be a new app member — a deployable UI surface with a build, a host
  and a URL, which an infrastructure declaration is not. The accepted one-application-per-
  product decision places a product's API and its gateway under `services/<product>/`, not
  under `apps/<product>/api/`.
- `packages/infrastructure/` for the framework. A flat directory at that path is matched by
  none of the workspace globs — `packages/*/*` requires a second level — and the package
  taxonomy's root table admits `apps/*`, `packages/os/*`, `packages/tooling/*` and
  `packages/figentra/*` only.

The files this work would land beside are real and named: the root `cloud.yaml`, its generator
under `tools/scripts/ci/`, the required-root-file inventory in `tools/scripts/validate-
repository.mjs`, and the root `verify` script in `package.json`. Choosing the placement is
`spec-design`'s decision; recording that both proposed placements conflict with an accepted
decision is this document's.

**Dependencies:** No new external dependency is implied by the scope below. The relevant
catalog state is that no schema-validation library, no YAML parser and no infrastructure SDK is
pinned in any catalog — the existing enrolment generator is deliberately dependency-free so
continuous integration can run it before `pnpm install`. The work depends on existing
repository machinery rather than new packages: the root `verify` script, the required-root-file
inventory, and the generated-artifact provenance convention the repository already implements
for its assistant-configuration projection.

**Ownership:** `architecture-guardian` owns the placement question and is the blocking owner
for Assumptions 1, 2 and 3 — each is a conflict with an accepted decision, and none is this
spec's to settle. `release-operations` owns the root `cloud.yaml`, its generator and anything
that reaches continuous integration, and is the blocking owner for Assumption 4.
`package-steward` owns the shape and export surface of whatever member holds the declaration
API. `docs-governance` owns the decision record if any accepted decision is to be amended
rather than respected. `dependency-steward` owns any catalog entry the design introduces. A
named human owns the vault folder layout and every credential value in it; no agent does.

**Constraints:** Already decided and not reopened by this spec —
`apps/academorix/docs/src/adr/0005-services-nest-by-product.md`,
`apps/academorix/docs/src/adr/0007-os-package-family.md`,
`apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md`,
`apps/academorix/docs/src/adr/0023-generated-artifacts.md`,
`apps/academorix/docs/src/adr/0024-monorepo-package-taxonomy.md`,
`apps/academorix/docs/src/adr/0031-service-package-pairing.md`,
`apps/academorix/docs/src/adr/0032-import-specifier-style.md`,
`apps/academorix/docs/src/adr/0033-one-encore-application-per-product.md`,
`apps/academorix/docs/src/adr/0034-test-file-placement.md`,
`apps/academorix/docs/src/adr/0035-contract-packages.md`,
`apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`,
`.agents/rules/workspace-layout.md`, `.agents/rules/secrets.md`,
`.agents/rules/versions.md`, `.agents/rules/task-vocabulary.md`.

**Sources:**

| Source                                                                     | What it established                                                                                                                                                                                               |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `find . -name '*.tf' -not -path './node_modules/*'` — no output            | No Terraform exists in this repository; the source document's §18 and §19 are greenfield                                                                                                                          |
| `ls infrastructure` — "No such file or directory"                          | No `infrastructure/` directory exists; §38's policy files and §27's schema do not exist here                                                                                                                      |
| `find` for `cloud.schema.json`, `waf.yaml`, `rate-limits.yaml` — no output | No security policy file and no infrastructure schema exist                                                                                                                                                        |
| `cloud.yaml` (repository root), full file                                  | A root `cloud.yaml` exists; it enrols deployables; `deployables: []` today; header states "Secrets: None — names and targets only, never a credential"; header records the reasoning against filesystem discovery |
| `tools/scripts/ci/generate.mjs`, header and `parseCloud`                   | The generator reads the root `cloud.yaml` and emits `.gitlab/ci/<name>.yml`; `--check` fails on drift; the parser reads only the `deployables:` block and silently ignores an unrecognised top-level key          |
| `tools/scripts/validate-repository.mjs`, `REQUIRED_ROOT_FILES`             | `cloud.yaml` is a required root file, described as "the explicit deployable enrolment `tools/scripts/ci/generate.mjs` reads"                                                                                      |
| `package.json` `scripts.verify`                                            | `pnpm verify` runs `pnpm ci:check` (the enrolment drift gate) and `pnpm validate` today; this is the gate a new check would join                                                                                  |
| `ls .gitlab/ci` — empty                                                    | No generated per-deployable job exists, consistent with an empty enrolment list                                                                                                                                   |
| `find packages -maxdepth 2 -type d`                                        | `packages/os` holds `contracts`, `metadata`, `testing` only; there is no `packages/infrastructure`                                                                                                                |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`, Wave 1 table                | `ir`, `registry` and `compiler` are named members of the platform tier and are unbuilt                                                                                                                            |
| `apps/academorix/docs/src/adr/0035-contract-packages.md`, deferral table              | A registry, an IR and a generator pipeline are explicitly deferred; the revival trigger is those three members existing and having a consumer                                                                     |
| `apps/academorix/docs/src/adr/0033-one-encore-application-per-product.md`             | Each product owns one application, manifested at `services/<product>/encore.app`; the product's gateway is configuration there, not an `apps/<product>/api` member                                                |
| `apps/academorix/docs/src/adr/0024-monorepo-package-taxonomy.md`, root table          | The admitted package roots are `apps/*`, `packages/os/*`, `packages/tooling/*`, `packages/figentra/*`                                                                                                             |
| `apps/academorix/docs/src/adr/0023-generated-artifacts.md`                            | The provenance-marker mechanism: marker present and matching is current, marker present and differing is repairable drift, marker absent is a conflict never overwritten                                          |
| `pnpm-workspace.yaml`, `packages:` block                                   | The enrolled globs; a flat `packages/infrastructure/` matches none of them                                                                                                                                        |
| `find apps -maxdepth 2 -type d`, `find services -maxdepth 2`               | No `api` member under any product; `services/academorix/academy` is the only service; neither product root holds an application manifest                                                                          |
| `git status --porcelain -- .env.example`                                   | `.env.example` is deleted in the working tree                                                                                                                                                                     |
| `.infisical.json`                                                          | The vault folder layout: `/agents`, `/ci`, `/services/<name>`; identifiers only, never a value                                                                                                                    |
| `.agents/specs/007-gateway-foundation/requirements.md`                     | Spec 007 owns runtime request handling, webhook signature verification and rate limiting inside the application; it does not own hostnames, reachability or ownership class                                       |
| `node tools/spec/spec-status.mjs --json`                                   | The specs root is `.agents/specs`; slugs 001–007 were present and `infrastructure-declaration` collides with none                                                                                                 |
| Source document, §1–§41                                                    | The proposed declaration API, ownership model, discovery, collection, conflict detection, registry, IR, compiler, provider ownership and dynamic tenant model                                                     |

## Introduction

This spec establishes one place where a product states the infrastructure it requires, and one
gate that refuses the statement when it is wrong. A product declares intent — the hostnames it
answers on, whether each is reachable from the public internet, the named security profile each
sits behind, and who owns the resource — in a typed, provider-neutral form. A collection pass
loads every such declaration, validates each one, detects the conflicts that only become
visible when several declarations are seen together, assigns each declared resource a stable
identity, and writes a generated catalog describing the whole set. A verification gate runs the
same pass and fails the build when a declaration is invalid, when two declarations conflict, or
when the catalog on disk has drifted from what the declarations produce.

What this spec deliberately does not do is provision anything. Nothing here creates a DNS
record, configures an edge, or talks to a cloud provider. That separation is the point: the
declaration layer earns its keep by being checkable long before anything is created, and a
provisioning step that trusts an unvalidated declaration is a step that creates the wrong
resource confidently. The source document's later stages — an intermediate representation, a
compiler, provider adapters — are excluded on stronger grounds than sequencing, set out below.

The scope line is drawn where the repository's accepted decisions draw it. Three of the source
document's major sections describe machinery an accepted decision defers, with a named revival
trigger that is not met; writing acceptance criteria for them would reverse that decision in
the wrong instrument. Two more describe a repository that does not exist here. What remains is
the part that is both buildable today and valuable on its own: a statement of intent that
cannot be written wrongly without something saying so.

**Users:**

- **Declaration Author** — the engineer who writes or changes an Infrastructure Declaration for
  one product.
- **Platform Owner** — the person accountable for resources whose Ownership Class is
  `platform`, and the reviewer who must approve a declaration that touches a platform-owned
  hostname subtree.
- **Reviewer** — the person reading a merge request that changes an Infrastructure Declaration,
  who needs the conflict to have been found before the review rather than during it.

**Business outcome:** A hostname, its reachability and its owner are stated once, in a form a
machine rejects when it is wrong, so that the first real deployment starts from a checked
description of what should exist rather than from whatever was typed into a provisioning tool.

**In scope:**

- Declaring one product's infrastructure intent per canonical environment: product identity,
  ownership class, domain entries, edge exposure, security profile references and metadata.
- Validating a single declaration's shape and values.
- Discovering and loading every enrolled declaration in a deterministic order.
- Detecting cross-declaration conflicts: duplicate product, duplicate hostname, duplicate
  resource identity, conflicting ownership class, and an application claim inside a
  platform-owned hostname subtree.
- Composing a deterministic identity for every declared resource, and producing byte-identical
  output from an unchanged source tree.
- Writing a generated catalog with a provenance marker, and failing on drift or conflict.
- Resolving security profile references against a central set of named profiles.
- The boundary between per-product declaration and central platform configuration, including
  the rule that neither holds a credential value.
- A verification gate that fails on any of the above.

**Out of scope:**

- **An infrastructure registry, an intermediate representation, and a compiler** (source
  document §14, §16, §18) — ADR-0035 defers exactly this shape, and its revival trigger
  (ADR-0007's `ir`, `registry` and `compiler` members existing and having a consumer) is unmet;
  reversing an accepted decision is an ADR's job, not a spec's.
- **Generating or running any provisioning configuration** (§18, §19, §25, §37 phases 5–6) —
  no Terraform exists in this repository, so there is nothing to generate into and nothing to
  migrate from; provisioning is where the irreversible action lives and it deserves its own
  spec after the declaration layer is proven.
- **Provider adapters for any named cloud or edge vendor** (§20, §33) — no provider account is
  bound to this repository, and a criterion naming a vendor would fix a contract that is not
  yet fixed.
- **Dynamic tenant infrastructure and custom hostname lifecycle** (§22) — this is runtime
  control-plane behaviour over a tenant data model that does not exist; the `tenant` Ownership
  Class is declarable here so the boundary is stated, but nothing acts on it.
- **The content of security profiles** — rule bodies, thresholds and allow-lists (§10, §38) —
  declarations reference a profile by name; what a profile contains is a security decision with
  its own owner and its own review.
- **Application runtime resources — compute, databases, queues, caches, object storage** (§21)
  — these belong to the product's application manifest under ADR-0033, and redeclaring them
  here would create the second source of truth this spec exists to prevent.
- **Deployable enrolment and continuous-integration job generation** — the root `cloud.yaml`
  and its generator already own this; a second enrolment language is the same defect in a new
  file.
- **Runtime request handling, webhook signature verification and rate-limit enforcement** —
  spec 007 owns these. This spec declares which named profile guards a hostname; spec 007 owns
  what happens to a request once it arrives.
- **Renaming, relocating or changing the schema of the existing root `cloud.yaml`** — it is a
  required root file with a generator and a drift gate; changing it is a `release-operations`
  decision, and Assumption 4 records the question rather than answering it.

**Measurable success:** Three acceptance criteria constitute "this worked", and they are the
same statements as the criteria numbered here — not a second description of them.

- Two declarations stating one hostname in one environment fail the gate, naming the hostname
  and both products: criterion **4.3**.
- A catalog on disk that no longer matches what the declarations produce fails the gate, naming
  the differing resource identity: criterion **6.4**.
- A declaration holding a credential value is rejected, naming the field: criterion **8.4**.

A fourth observation makes the set honest: with every declaration valid and no conflict, the
gate exits zero and adds no manual step to `pnpm verify` — criterion **9.4**.

## Glossary

| Term                        | Definition                                                                                                                                                                                            |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product                     | A top-level product this repository builds, under whose name apps, services and packages nest.                                                                                                        |
| Infrastructure Declaration  | One Product's provider-neutral statement of the infrastructure it requires, stated per Canonical Environment. Exactly one per Enrolled Product.                                                       |
| Declaration Author          | The engineer who writes or changes an Infrastructure Declaration.                                                                                                                                     |
| Platform Owner              | The person accountable for resources whose Ownership Class is `platform`.                                                                                                                             |
| Reviewer                    | The person reviewing a merge request that changes an Infrastructure Declaration.                                                                                                                      |
| Declaration API             | The authoring surface through which a Declaration Author states an Infrastructure Declaration and which records its fields.                                                                           |
| Declaration Validator       | The component that checks one Infrastructure Declaration against the Infrastructure Declaration shape and against the Security Profile Set, in isolation from every other Infrastructure Declaration. |
| Declaration Collector       | The component that loads the Infrastructure Declaration of each Enrolled Product and orders the loaded set.                                                                                           |
| Conflict Detector           | The component that checks the loaded set of Infrastructure Declarations for contradictions that are visible only across two or more of them.                                                          |
| Catalog Writer              | The component that produces the Infrastructure Catalog from a successful collection and compares a freshly produced Infrastructure Catalog against the one held on disk.                              |
| Infrastructure Gate         | The repository verification step that runs the collection and decides the exit status of the verification run.                                                                                        |
| Canonical Environment       | One of exactly three environment names: `development`, `staging`, `production`.                                                                                                                       |
| Ownership Class             | One of exactly four values stating who owns a declared resource: `platform`, `application`, `tenant`, `external`.                                                                                     |
| Domain Entry                | A declared hostname together with the purpose it serves, stated within one Canonical Environment of one Infrastructure Declaration.                                                                   |
| Edge Exposure               | The declared reachability of a Domain Entry: `public` (reachable from the public internet) or `internal` (reachable only from within the platform's own network boundary).                            |
| Security Profile Reference  | The name of a security profile that an Infrastructure Declaration states in place of the profile's contents.                                                                                          |
| Security Profile Set        | The central set of named security profiles that a Security Profile Reference resolves against, defined once and shared across Products.                                                               |
| Provider-Specific Value     | A value meaningful only to one named infrastructure provider — an account identifier, a zone identifier, a rule expression, a provider resource type name.                                            |
| Resource Identity           | The deterministic identifier of one declared resource, composed of the Product name, the Canonical Environment name, the resource kind and the resource name.                                         |
| Infrastructure Catalog      | The generated artifact describing every resource of every collected Infrastructure Declaration.                                                                                                       |
| Provenance Marker           | The machine-readable statement inside a generated artifact naming the command that produced the artifact, and thereby distinguishing a generated file from a hand-authored one.                       |
| Enrolled Product            | A Product the repository has explicitly recorded as subject to infrastructure collection.                                                                                                             |
| Platform Configuration      | The single central record of provider account identifiers, deployment regions and platform defaults per Canonical Environment.                                                                        |
| Deployable Enrolment Record | The existing central record of which workspace members are deployed and where, from which per-deployable continuous-integration jobs are generated.                                                   |
| Credential Value            | The secret material itself — a token, key, password or certificate private key.                                                                                                                       |
| Secret Reference            | The name under which a Credential Value is held in the repository's secret store, carrying no part of the Credential Value.                                                                           |

## Requirements

### Requirement 1: Declare a product's infrastructure intent

**User Story:** As a Declaration Author, I want to state the infrastructure my Product requires
in one typed declaration per Canonical Environment, so that the requirement is recorded once
instead of being restated wherever it is provisioned.

#### Acceptance Criteria

1. THE Declaration API SHALL record, for one Infrastructure Declaration, a Product name, an
   Ownership Class, and one entry per Canonical Environment the Infrastructure Declaration
   states.
2. WHERE an Infrastructure Declaration states an entry for a Canonical Environment, THE
   Declaration API SHALL record the Domain Entry set, the Edge Exposure of each Domain Entry
   and the Security Profile Reference set of that entry separately from the entry of every
   other Canonical Environment.
3. WHEN an Infrastructure Declaration omits an Ownership Class, THE Declaration Validator SHALL
   record the Ownership Class of that Infrastructure Declaration as `application`.
4. THE Declaration API SHALL record the optional metadata fields of an Infrastructure
   Declaration: a description, an owning team name and a repository reference.
5. IF an Infrastructure Declaration states an environment name that is not a Canonical
   Environment, THEN THE Declaration Validator SHALL reject the Infrastructure Declaration and
   report the rejected environment name together with the three Canonical Environment names.
6. IF an Infrastructure Declaration states no entry for any Canonical Environment, THEN THE
   Declaration Validator SHALL reject the Infrastructure Declaration and report the Product
   name.
7. IF an Infrastructure Declaration states a Provider-Specific Value in a Domain Entry, an Edge
   Exposure or a Security Profile Reference, THEN THE Declaration Validator SHALL reject the
   Infrastructure Declaration and report the field holding the Provider-Specific Value.

### Requirement 2: Validate one declaration in isolation

**User Story:** As a Declaration Author, I want a wrong field named back to me with the
correction required, so that I fix the declaration in the same sitting rather than at review.

#### Acceptance Criteria

1. WHEN the Declaration Validator validates an Infrastructure Declaration whose fields satisfy
   the Infrastructure Declaration shape, THE Declaration Validator SHALL report zero validation
   findings for that Infrastructure Declaration.
2. WHEN the Declaration Validator rejects a field of an Infrastructure Declaration, THE
   Declaration Validator SHALL report the field name, the rejected value and the correction
   required.
3. IF a Domain Entry states a hostname of fewer than two dot-separated labels, THEN THE
   Declaration Validator SHALL reject the Domain Entry and report the rejected hostname.
4. IF a Domain Entry states a hostname containing a character outside lowercase letters,
   digits, hyphen and dot, THEN THE Declaration Validator SHALL reject the Domain Entry and
   report the rejected hostname.
5. IF a Domain Entry omits a purpose, THEN THE Declaration Validator SHALL reject the Domain
   Entry and report the hostname of the Domain Entry.
6. IF a Domain Entry states an Edge Exposure other than `public` or `internal`, THEN THE
   Declaration Validator SHALL reject the Domain Entry and report the rejected value together
   with the two accepted values.
7. IF an Infrastructure Declaration states an Ownership Class outside the four Ownership Class
   values, THEN THE Declaration Validator SHALL reject the Infrastructure Declaration and
   report the rejected value together with the four Ownership Class values.

### Requirement 3: Discover and load every enrolled declaration

**User Story:** As a Reviewer, I want the collection to load exactly the declarations the
repository has enrolled, so that adding or renaming a directory does not change what is
collected without anyone deciding so.

#### Acceptance Criteria

1. WHEN the Declaration Collector runs, THE Declaration Collector SHALL load the Infrastructure
   Declaration of each Enrolled Product.
2. THE Declaration Collector SHALL order the loaded Infrastructure Declarations by Product name
   in ascending lexicographic order.
3. WHEN the Declaration Collector has loaded the Infrastructure Declaration of each Enrolled
   Product, THE Declaration Collector SHALL submit each loaded Infrastructure Declaration to
   the Declaration Validator before the Conflict Detector receives the loaded set.
4. WHEN the Declaration Collector completes a load, THE Declaration Collector SHALL report the
   count of Infrastructure Declarations loaded and the Product name of each.
5. IF an Enrolled Product holds no Infrastructure Declaration, THEN THE Declaration Collector
   SHALL fail the collection and report the Product name.
6. IF loading an Infrastructure Declaration raises an error, THEN THE Declaration Collector
   SHALL fail the collection and report the Product name together with the error text.
7. IF an Infrastructure Declaration states a Product name that belongs to no Enrolled Product,
   THEN THE Declaration Collector SHALL fail the collection and report the stated Product name.

### Requirement 4: Detect conflicts across declarations

**User Story:** As a Platform Owner, I want two declarations that contradict each other to fail
the build naming both, so that a contested hostname is found before one product takes it.

#### Acceptance Criteria

1. WHEN the Conflict Detector completes its checks over the loaded set and finds no
   contradiction, THE Conflict Detector SHALL report zero conflicts.
2. IF two Infrastructure Declarations state the same Product name, THEN THE Conflict Detector
   SHALL fail the collection and report the Product name together with the count of
   Infrastructure Declarations stating the Product name.
3. IF two Domain Entries within the same Canonical Environment state the same hostname, THEN
   THE Conflict Detector SHALL fail the collection and report the hostname together with the
   Product name of each Infrastructure Declaration stating the hostname.
4. IF two Domain Entries state the same hostname under different Ownership Class values, THEN
   THE Conflict Detector SHALL fail the collection and report the hostname together with each
   stated Ownership Class.
5. IF two declared resources resolve to the same Resource Identity, THEN THE Conflict Detector
   SHALL fail the collection and report the Resource Identity together with the Product name of
   each Infrastructure Declaration producing the Resource Identity.
6. IF a Domain Entry whose Ownership Class is `application` states a hostname that is a
   subdomain of a hostname declared under the Ownership Class `platform` by a different
   Product, THEN THE Conflict Detector SHALL fail the collection and report both hostnames
   together with the Product name of each.
7. WHERE a Domain Entry states the Ownership Class `external`, THE Conflict Detector SHALL
   exclude that Domain Entry from the hostname uniqueness check of criterion 4.3 and report the
   excluded hostname.
8. IF two Domain Entries in different Canonical Environments state the same hostname, THEN THE
   Conflict Detector SHALL fail the collection and report the hostname together with each
   Canonical Environment name.

### Requirement 5: Produce a deterministic identity and a deterministic result

**User Story:** As a Reviewer, I want the collection to produce the same bytes from the same
source tree, so that a difference in the output is a difference in the declarations and
nothing else.

#### Acceptance Criteria

1. THE Declaration Collector SHALL compose each Resource Identity from the Product name, the
   Canonical Environment name, the resource kind and the resource name, in that order.
2. WHEN the Declaration Collector runs a second time against an unchanged source tree, THE
   Declaration Collector SHALL produce output byte-identical to the output of the first run.
3. THE Catalog Writer SHALL order every collection within the Infrastructure Catalog by
   Resource Identity in ascending lexicographic order.
4. THE Catalog Writer SHALL derive each value written into the Infrastructure Catalog from a
   collected Infrastructure Declaration or from the Platform Configuration.
5. IF a resource name contains a character outside lowercase letters, digits and hyphen, THEN
   THE Declaration Validator SHALL reject the resource and report the rejected resource name.
6. IF the Declaration Collector runs on a machine whose working directory differs from the
   working directory of a previous run against the same source tree, THEN THE Declaration
   Collector SHALL produce output byte-identical to the output of that previous run.

### Requirement 6: Publish a generated catalog that is never the source of truth

**User Story:** As a Reviewer, I want the generated catalog to be provably derived from the
declarations, so that a hand edit to it is reported rather than silently accepted.

#### Acceptance Criteria

1. WHEN a collection succeeds, THE Catalog Writer SHALL write one Infrastructure Catalog
   describing each resource of each collected Infrastructure Declaration.
2. THE Catalog Writer SHALL write a Provenance Marker into the Infrastructure Catalog naming
   the command that produced the Infrastructure Catalog.
3. WHILE the Infrastructure Catalog held on disk carries a Provenance Marker and matches a
   freshly produced Infrastructure Catalog, THE Infrastructure Gate SHALL report no finding
   for the Infrastructure Catalog.
4. IF the Infrastructure Catalog held on disk carries a Provenance Marker and differs from a
   freshly produced Infrastructure Catalog, THEN THE Infrastructure Gate SHALL fail and report
   the first Resource Identity at which the two differ.
5. IF a file at the location of the Infrastructure Catalog carries no Provenance Marker, THEN
   THE Catalog Writer SHALL leave the content of that file unchanged.
6. IF a file at the location of the Infrastructure Catalog carries no Provenance Marker, THEN
   THE Catalog Writer SHALL fail the collection and report the path of that file.
7. WHEN the Catalog Writer writes the Infrastructure Catalog, THE Catalog Writer SHALL record
   the Ownership Class of each resource alongside that resource's Resource Identity.

### Requirement 7: Reference security profiles centrally

**User Story:** As a Platform Owner, I want a declaration to name a security profile rather
than restate its contents, so that a change to a profile takes effect for every Product that
references the profile.

#### Acceptance Criteria

1. THE Security Profile Set SHALL hold one definition per named security profile, shared across
   Products.
2. WHEN an Infrastructure Declaration states a Security Profile Reference, THE Declaration
   Validator SHALL resolve the Security Profile Reference against the Security Profile Set.
3. IF a Security Profile Reference names a profile absent from the Security Profile Set, THEN
   THE Declaration Validator SHALL reject the Infrastructure Declaration and report the
   unresolved name together with the names held in the Security Profile Set.
4. IF an Infrastructure Declaration states a rule expression, a threshold or an address list in
   place of a Security Profile Reference, THEN THE Declaration Validator SHALL reject the
   Infrastructure Declaration and report the field holding that value.
5. WHERE a Domain Entry states an Edge Exposure of `public`, WHEN the Declaration Validator
   validates the Canonical Environment entry holding that Domain Entry, THE Declaration
   Validator SHALL report each Domain Entry for which the Canonical Environment entry states no
   Security Profile Reference.

### Requirement 8: Separate platform configuration from product declaration, and hold no credential value

**User Story:** As a Platform Owner, I want provider account identifiers and regions held
centrally and credential values held only in the secret store, so that a declaration can be
read by anyone without exposing anything.

#### Acceptance Criteria

1. THE Platform Configuration SHALL hold the provider account identifier, the deployment region
   and the platform defaults of each Canonical Environment.
2. THE Platform Configuration SHALL name each credential the infrastructure work requires by
   Secret Reference.
3. IF the Platform Configuration holds a Credential Value, THEN THE Infrastructure Gate SHALL
   fail and report the field holding the Credential Value.
4. IF an Infrastructure Declaration holds a Credential Value, THEN THE Declaration Validator
   SHALL reject the Infrastructure Declaration and report the field holding the Credential
   Value.
5. IF the Platform Configuration states a Domain Entry, an Edge Exposure or a Security Profile
   Reference for one Product, THEN THE Infrastructure Gate SHALL fail and report the Product
   name together with the field stating the value.
6. IF the Deployable Enrolment Record holds a key its reader does not recognise, THEN THE
   Infrastructure Gate SHALL fail and report the unrecognised key.
7. THE Declaration Collector SHALL read the Deployable Enrolment Record without altering the
   content of the Deployable Enrolment Record.

### Requirement 9: Fail the verification run on any infrastructure finding

**User Story:** As a Reviewer, I want the repository's verification run to refuse a merge
request whose declarations are invalid or conflicting, so that the check is the gate rather
than my attention.

#### Acceptance Criteria

1. WHEN the repository verification runs, THE Infrastructure Gate SHALL report the outcome of
   the Declaration Validator and the outcome of the Conflict Detector.
2. IF the Declaration Validator reports one or more rejections, THEN THE Infrastructure Gate
   SHALL exit with a non-zero status.
3. IF the Conflict Detector reports one or more conflicts, THEN THE Infrastructure Gate SHALL
   exit with a non-zero status.
4. WHEN the Declaration Validator reports zero rejections, the Conflict Detector reports zero
   conflicts, and the Infrastructure Catalog held on disk matches a freshly produced
   Infrastructure Catalog, THE Infrastructure Gate SHALL exit with status 0.
5. THE Infrastructure Gate SHALL report each finding with the Product name, the Canonical
   Environment name and the field name or Resource Identity the finding concerns.
6. IF the Infrastructure Gate produces more than one finding in a run, THEN THE Infrastructure
   Gate SHALL report each finding of that run before exiting.

## Non-Functional Requirements

### Requirement 10: Collection performance and bounded failure

**User Story:** As a Declaration Author, I want the collection to finish in the time a local
check is worth running, so that the gate is run before the push rather than discovered in
continuous integration.

#### Acceptance Criteria

1. WHEN the Declaration Collector runs against 10 or fewer Infrastructure Declarations on the
   repository's continuous-integration image, THE Declaration Collector SHALL complete within 5
   seconds at the 95th percentile.
2. IF the Declaration Collector has not completed within 60 seconds, THEN THE Declaration
   Collector SHALL fail the collection and report the Product name whose Infrastructure
   Declaration was being loaded when the 60-second limit was reached.
3. WHEN the Infrastructure Gate runs, THE Infrastructure Gate SHALL read the repository source
   tree, the Platform Configuration and the Deployable Enrolment Record, and reach no network
   endpoint.

## Assumptions

1. **The registry, the intermediate representation and the compiler are out of scope because
   ADR-0035 defers them.** Assumed: the deferral applies to infrastructure as written, not only
   to contracts. If the intent is that infrastructure is a different case, that is an ADR
   amendment, not a spec decision.
2. **Declarations are collected from an explicit enrolment, not from a filesystem glob.**
   Assumed from the root `cloud.yaml`'s own recorded reasoning against filesystem discovery.
   The source document's §12 proposes a glob (`apps/*/api/infrastructure/`); the two positions
   are incompatible and the repository's recorded one was taken.
3. **The declaration does not live under `apps/<product>/api/`.** Assumed because ADR-0033
   places a product's API surface and gateway under `services/<product>/`, and no `api` app
   member exists. The actual placement is `spec-design`'s decision; this document only records
   that the source document's proposal conflicts with an accepted decision.
4. **The Platform Configuration is a distinct record from the Deployable Enrolment Record.**
   Assumed because the two answer different questions and the existing file is a required root
   file with a generator and a drift gate. Whether the Platform Configuration reuses the name
   `cloud.yaml`, extends the existing file, or takes a new name is unanswered and is
   `release-operations`' decision.
5. **The four Ownership Class values and the three Canonical Environment names are closed
   sets.** Taken from the source document's §3 and §7. A fourth environment would change
   criteria 1.5 and 5.1.
6. **A hostname is unique across Canonical Environments, not only within one** (criterion 4.8).
   Assumed because one hostname cannot point at two environments; the source document does not
   state it.
7. **An `external` Domain Entry is referenced but not owned**, and is therefore excluded from
   the uniqueness check (criterion 4.7). Taken from §3.4, which says Figentra "may reference
   these resources without claiming ownership".
8. **A public Domain Entry with no Security Profile Reference is reported but does not fail the
   gate** (criterion 7.5). Assumed because failing it would block the first declaration written
   before the Security Profile Set exists. Say so if it should fail instead.
9. **The performance bounds in Requirement 10 are invented.** 5 seconds at 10 declarations and
   a 60-second ceiling are stated so they are checkable, not because a measurement produced
   them.
10. **No existing member's source changes.** Assumed because nothing in the repository declares
    infrastructure today, so there is nothing to migrate.

## Open Questions

1. **Does the source document's §11 `cloud.yaml` extend or replace the existing root
   `cloud.yaml`?** The finding is that it does **neither**: they are two different files with
   the same name at different paths, carrying unrelated schemas. The existing root file enrols
   deployables and is read by a generator with a drift gate; the proposed
   `infrastructure/cloud.yaml` carries provider accounts, regions and platform defaults, in a
   directory that does not exist here. Adopting §11 verbatim yields two files named
   `cloud.yaml` in one repository, one of which is a required root file. Worse, the existing
   reader silently ignores an unrecognised top-level key, so merging §11's content into the
   root file would parse cleanly and do nothing. Requirement 8 states the behaviour the
   Platform Configuration must have; the name and location are for `release-operations`.
2. **Should the source document's §14/§16/§18 be revived by amending ADR-0035, or left
   deferred?** This spec leaves them deferred. If the answer is to revive them, ADR-0035 and
   ADR-0007 need amending first and this spec grows a successor rather than a larger scope.
3. **Which member holds the Declaration API?** Neither `packages/infrastructure/` (matched by
   no workspace glob) nor `apps/<product>/api/` (conflicts with ADR-0033) is admissible as
   written. `architecture-guardian` decides; `spec-design` records.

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

Rule 10 was the binding one for this document. The source material names an infrastructure-as-
code tool, an edge vendor and an application runtime throughout. None of the three appears in
any criterion above: the tool is not an externally fixed contract here because no instance of
it exists in this repository, and the edge vendor is not fixed because no account is bound to
it. The application runtime _is_ fixed by ADR-0033 — and the criteria still do not name it,
because nothing in this spec's scope addresses it. All three names are recorded in Discovery,
which is where a technology that is context rather than requirement belongs.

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
