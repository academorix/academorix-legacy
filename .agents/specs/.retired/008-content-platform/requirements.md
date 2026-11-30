# Requirements Document

## Intake

**Problem:** Figentra will need content — marketing pages, navigation, announcements,
localized copy, notification templates, educational material — across a browser, a mobile
app and a console, for more than one tenant and more than one deployment model (managed,
self-hosted, air-gapped). Nothing in this repository reads or writes content today. The
first surface that needs a page of copy will reach for a content management vendor's client
library directly, and that import becomes the architecture: vendor vocabulary spreads into
business modules, the vendor's dataset naming becomes the environment model, and a customer
who cannot use a managed vendor at all has no path that does not involve rewriting business
logic. The problem is not which vendor to buy; it is that the boundary a vendor sits behind
does not exist yet.

**Risk class:** critical. Four independent reasons, each sufficient on its own: content is
tenant-scoped, so a read that returns another tenant's document is a data-isolation failure;
a provider adapter holds an API credential, which places this under the repository's secret
rules; the draft/published distinction decides whether unpublished material is visible to
the public, which is a disclosure boundary rather than a feature; and the published event
shape, the inbound change-notification surface and the provider port are contracts other
components and other implementations are written against. Size does not lower the class —
the isolation criteria in Requirement 3 are a few lines of code and are wrong silently.

**Lifecycle path:** Full spec, both review gates. This spec defines a boundary that several
later specs (a content service, delivery surfaces, search projection, AI retrieval) are
written against, so the design gate is the point at which the port's shape is agreed before
anything is built on top of a wrong one.

## Discovery

**Current behaviour:** Nothing in this repository reads, writes, defines, publishes or
renders content, and no member depends on any content management vendor.

- `packages/figentra/` contains a `README.md` and no members at all — its own README says
  "_None yet._ This directory is a product root waiting for its first capability". There is
  no `content` package, no `cms` package and no `catalog` package.
- No `package.json` and no catalog in `pnpm-workspace.yaml` references a content management
  vendor's client library, an editing studio, or a query language client.
- `packages/os/` contains three of the thirty-seven members ADR-0007 defines: `contracts`,
  `metadata`, `testing`. The members this area would otherwise build on — `config`, `http`,
  `cache`, `storage`, `events`, `webhooks`, `capabilities`, `tools`, `policy`, `iam`,
  `registry`, `ir`, `compiler`, `schema` — are named in ADR-0007 and none of them exists.
- `services/figentra/` is an empty directory. The only service member in the repository is
  `services/academorix/academy`, whose single endpoint is a status endpoint.
- There is no tenancy mechanism, no authorization mechanism and no actor context anywhere in
  the repository. A tenant identifier has no existing representation to reuse.
- There is no application secret in use. `tools/scripts/mcp.sh` reads developer tokens from
  an Infisical vault path and its header states, in the working tree as it stands today,
  that the `.env` fallback "existed, and was removed when the repository moved to Infisical
  for every developer token". `.env.example` is deleted in the working tree.
  `.infisical.json` declares a `/services/<name>` folder for per-service runtime secrets and
  no service consumes it yet.
- Spec 007 (`.agents/specs/007-gateway-foundation`, stage `design`, not implemented) already
  owns inbound webhook signature verification, replay rejection and rate limiting, and owns
  the rule that a gateway reads credentials from its runtime environment rather than from a
  file. Content provider change notifications arrive through that surface; this spec does
  not re-decide it.

**Repository topology:** A new product package under `packages/figentra/` is the only member
this spec's behaviour needs — it owns the definition vocabulary, the provider port, the
publication lifecycle and the normalized event shape. Whether the first provider adapter
ships inside that package's `src/infrastructure/` or as a second package beside it is a live
question with an ADR on each side (see **Constraints**) and belongs to `design.md`. The
paired service (`services/figentra/content`, ADR-0031) is not created by this spec: there is
no `services/figentra/encore.app` for a service to belong to, and ADR-0033 assigns that
manifest to spec 007. No existing member's source changes. `pnpm-workspace.yaml` needs no new
glob — `packages/*/*` already matches.

**Dependencies:** `@stackra/contracts`, `@stackra/metadata` and `@stackra/testing` exist and
are consumable. Catalog entries pinned today that this work would use: `typescript 7.0.2`,
`vitest 5.0.1`, `oxlint 1.85.0`, `turbo 2.11.3`. No content vendor client, no rich-text
library, no schema-validation library and no event transport is pinned in any catalog; each
is a `design.md` choice and a new catalog entry under `.agents/rules/versions.md`. The
secret mechanism this work depends on is the Infisical binding in `.infisical.json` plus
whatever runtime injection the eventual service uses — the per-service half of that
mechanism has no consumer yet and this would be the first.

**Ownership:** `architecture-guardian` owns the package-versus-adapter placement question and
the ADR-0035 deferral conflict below, and is the blocking owner for Assumptions 1 and 2.
`package-steward` owns the shape and export surface of the new package. `dependency-steward`
owns the catalog entries the design will require. `test-engineer` owns what a green contract
suite proves — Requirement 10 is the requirement where a passing test is easiest to write and
least meaningful. `release-operations` owns anything that reaches CI. The choice of first
managed provider is a commercial decision owned by a human, not by any agent.

**Constraints:** Already decided and not open here —
[ADR-0004](../../../apps/academorix/docs/src/adr/0004-package-internal-structure.md) (layered package
shape; `presentation/` holds the delivery surfaces),
[ADR-0007](../../../apps/academorix/docs/src/adr/0007-os-package-family.md) (the platform family, and
which primitives are `@stackra/*` rather than `@figentra/*`),
[ADR-0009](../../../apps/academorix/docs/src/adr/0009-container-definition-api.md) (the `define*`
precedent: one adapter behind a port, the vendor named in exactly one file, structural half
of a definition serializable),
[ADR-0011](../../../apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md)
(contract blocks and TSDoc),
[ADR-0016](../../../apps/academorix/docs/src/adr/0016-ports-and-adapters.md) and
[ADR-0025](../../../apps/academorix/docs/src/adr/0025-architecture-principles.md) P5 (the layer that
needs a port owns the port),
[ADR-0023](../../../apps/academorix/docs/src/adr/0023-generated-artifacts.md) and ADR-0025 P8 (a
generated artefact is never the source of truth),
[ADR-0024](../../../apps/academorix/docs/src/adr/0024-monorepo-package-taxonomy.md) (root and scope),
[ADR-0026](../../../apps/academorix/docs/src/adr/0026-ai-is-not-a-fifth-layer.md) (an agent reaches the
system through capabilities and tools, not through a store),
[ADR-0027](../../../apps/academorix/docs/src/adr/0027-commands-queries-events.md) (a command may be
rejected, an event may not),
[ADR-0029](../../../apps/academorix/docs/src/adr/0029-presentation-delivery-surfaces.md) (api · react ·
web · native are surfaces of one presentation layer),
[ADR-0031](../../../apps/academorix/docs/src/adr/0031-service-package-pairing.md) (the package holds the
capability, the service holds wiring),
[ADR-0032](../../../apps/academorix/docs/src/adr/0032-import-specifier-style.md),
[ADR-0033](../../../apps/academorix/docs/src/adr/0033-one-encore-application-per-product.md) (one
Encore application per product; its gateway is the API gateway),
[ADR-0034](../../../apps/academorix/docs/src/adr/0034-test-file-placement.md) (`__tests__/` for a test
with one subject; `tests/contract/` for a contract test),
[ADR-0035](../../../apps/academorix/docs/src/adr/0035-contract-packages.md) (the contracts archetype,
**and its explicit deferral of a registry, an intermediate representation and a generator
pipeline**, with a named revival trigger),
[ADR-0036](../../../apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md) (a package's
shape follows its archetype; the **provider** archetype is a reference shape whose trigger is
a _second_ interchangeable implementation needing its own package),
[`.agents/rules/secrets.md`](../../rules/secrets.md),
[`.agents/rules/versions.md`](../../rules/versions.md),
[`.agents/rules/workspace-layout.md`](../../rules/workspace-layout.md),
[`.agents/rules/task-vocabulary.md`](../../rules/task-vocabulary.md), and spec 007's
Requirements 4 and 9.

**Sources:**

| Source                                                                                                                        | What it established                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ls packages/figentra/` and `packages/figentra/README.md`                                                                     | The product package root holds a README and no members; no `content`, `cms` or `catalog` package exists                                                                                                     |
| `grep -rn --include=package.json --include=pnpm-workspace.yaml -i "sanity\|contentful\|payload" .` (excluding `node_modules`) | No manifest and no catalog references any content management vendor — zero matches                                                                                                                          |
| `find . -maxdepth 4 -type d \( -name "*cms*" -o -name "content" -o -name "*content-*" \)`                                     | No content directory exists anywhere in the tree — zero matches                                                                                                                                             |
| `ls packages/os/`                                                                                                             | Only `contracts`, `metadata`, `testing` exist                                                                                                                                                               |
| `apps/academorix/docs/src/adr/0007-os-package-family.md` (member table)                                                                  | `config`, `http`, `cache`, `storage`, `events`, `webhooks`, `capabilities`, `tools`, `policy`, `iam`, `schema`, `ir`, `registry`, `compiler` are all `packages/os/*`, scope `@stackra/*`, and none is built |
| `ls services/figentra/` and `ls services/academorix/academy`                                                                  | `services/figentra/` is empty; the only service member is `academorix/academy`                                                                                                                              |
| `tools/scripts/mcp.sh` header (lines 20–26) and `ls .env.example`                                                             | Developer tokens come from the Infisical `/agents` path; there is no `.env` fallback; `.env.example` is deleted in the working tree                                                                         |
| `.infisical.json`                                                                                                             | Identifiers only; declares `/services/<name>` for per-service runtime secrets, with no consumer today                                                                                                       |
| `.agents/specs/007-gateway-foundation/requirements.md` R4, R9, Out of scope                                                   | Inbound webhook signature verification, replay rejection, rate limiting and "credentials read from the runtime environment" are owned there                                                                 |
| `node tools/spec/spec-status.mjs --json`                                                                                      | Specs root is `.agents/specs`; highest existing number is 007; 008 is unused                                                                                                                                |
| `apps/academorix/docs/src/adr/0035-contract-packages.md` (deferral table)                                                                | A contract registry, contract IR and generator pipeline are deferred until ADR-0007's `ir`, `registry` and `compiler` exist and have a consumer                                                             |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md` (trigger table)                                                   | The provider archetype becomes binding on a _second_ interchangeable implementation needing its own package                                                                                                 |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md` D1–D4                                                                    | The `define*` precedent: vendor in exactly one file, no public type mentions it, structural half of a definition serializable                                                                               |
| `apps/academorix/docs/src/adr/0026-ai-is-not-a-fifth-layer.md`                                                                           | An agent reaches the system through capabilities and tools; there is no `src/ai/`                                                                                                                           |
| `apps/academorix/docs/src/adr/0027-commands-queries-events.md`                                                                           | An event is a fact and cannot be rejected; a command can                                                                                                                                                    |
| `/Users/akouta/Downloads/2026/text/FIGENTRA-CONTENT-CMS-MASTER-PLAN.md`                                                       | The source proposal: sections 1–60, including the deferrals it sets for itself in §8, §23, §33, §34 and §56                                                                                                 |

## Introduction

Figentra needs a content abstraction that it owns, with content management vendors sitting
behind it as interchangeable providers. This spec builds the boundary and proves it with one
implementation: a provider-neutral way to **define** content, a **port** every provider
implementation satisfies, a **capability declaration** so that a provider missing an optional
feature fails loudly rather than silently, the **tenant, workspace, environment and locale
context** that every content operation carries, the **publication lifecycle** as a domain
concept rather than a vendor's status field, the **normalized event** a content change
produces, and an executable **contract suite** that decides whether an implementation is a
conforming provider.

What this is not is a content management system. No editing interface, no page builder, no
media pipeline and no search engine is built here. The vendor's own studio remains the place
a Content Author works; what changes is that the application never learns the vendor's name.

The boundary is drawn where it is for one reason that is worth stating plainly: several
pieces of the source proposal are already deferred by accepted ADRs in this repository, and a
requirement that contradicts an accepted ADR is a defect rather than a choice. The compiler
pipeline, the content registry and the content intermediate representation (source §8, §9,
§33) are the same machinery ADR-0035 defers with a named revival trigger, and the source
document independently says of each: do not build it yet. This spec therefore requires plain
serializable definitions and no normalization layer above them.

**Users:**

- **Application Developer** — writes business code that reads and writes content, and is the
  person the boundary exists to protect from a vendor's vocabulary.
- **Adapter Author** — implements a Content Provider Adapter against the Content Provider
  Port, and is the person the contract suite exists to hold to account.
- **Platform Operator** — chooses which Content Provider Adapter a deployment uses and
  supplies the credentials it needs, without editing business code.
- **Content Author** — creates, reviews and publishes content in a provider's own editing
  surface, and whose drafts must not reach a published read.
- **Reviewer** — reviews a change to this area against the rules below.

**Business outcome:** Figentra can ship content-backed surfaces on a managed vendor now and
serve a self-hosted, on-premise or air-gapped customer later by writing one adapter, rather
than by rewriting business logic — and a content read can be shown, by an executable test, not
to cross a tenant boundary.

**In scope:** the content definition vocabulary and the validation that rejects a malformed
definition; the provider-neutral application surface for documents, references, localized
fields and asset references; the Content Provider Port and its required-versus-optional
capability split; the Provider Capability Descriptor and the rejection that follows a missing
capability; the Content Context (tenant, workspace, environment, locale, actor) and the
isolation rules it enforces; the Content Environment model and its separation from
application environments; the Publication State machine and its declared transitions;
provider-neutral rich text; provider-neutral errors and optimistic-concurrency tokens;
localization with declared fallback; provider credential handling; the normalized Content
Change Event and the idempotent conversion of a verified Content Change Notification into
one; deployment-time provider selection; and the Content Provider Contract Suite that a
Content Provider Adapter passes.

**Out of scope:**

- **A content compiler pipeline, a content registry and a content intermediate
  representation** (source §8, §9, §33) — ADR-0035 defers exactly this machinery with a named
  revival trigger, ADR-0007's `ir`, `registry` and `compiler` members do not exist, and the
  source document itself says not to build the IR before two projections need it. Requiring
  it here would reverse an accepted ADR in the wrong instrument.
- **A second and third provider adapter, and a native provider** (source §21, §22, §23) — the
  source gates each on a concrete self-hosted, enterprise or air-gapped requirement that does
  not exist yet, and ADR-0036 makes a _second_ implementation the trigger for the provider
  archetype. The port is held honest by the contract suite, not by a second implementation.
- **Generating a provider's schema from a Content Definition** — a projection is the compiler
  pipeline's output by another name, and the deferral above applies unchanged; Requirement 2
  instead requires that a provider schema disagreeing with a definition is reported as stale.
- **AI drafting, chunking, embedding and retrieval** (source §24–§26) — there is no AI
  architecture in this repository to integrate with, and ADR-0026 already fixes the access
  path, so nothing is lost by deferring. Requirement 5 carries the one invariant that must
  not wait: creating content does not publish content.
- **Search projection and any search index** (source §29) — no search engine exists in this
  repository, so a projection would have no target; the Content Change Event this spec does
  define is the input a later search spec consumes.
- **Visual editing** (source §32) — the source itself calls visual editing a provider
  capability rather than a core assumption; Requirement 6 makes an undeclared capability fail
  loudly, which is the part that must exist before any surface depends on one.
- **React, web and native delivery surfaces, and block rendering** (source §15 rendering half,
  §16) — ADR-0029 already fixes their shape, and no app in this repository consumes content
  yet, so a surface built now would have no consumer to prove it right.
- **The preview gateway, signed preview links and shareable preview URLs** (source §31) — an
  externally reachable entry point belongs to a product's Encore application, which ADR-0033
  assigns to spec 007 and which does not exist yet. Reading the draft Content Environment is
  in scope; serving a preview URL is not.
- **Webhook transport authentication and replay rejection** (source §28 first half) — spec
  007 Requirement 4 owns signature verification and the replay window. This spec begins at a
  notification that has already been verified, and duplicating the check would create two
  places that disagree about what verified means.
- **Asset upload, storage, transformation and delivery** (source §30) — `packages/os/storage`
  does not exist, and the source says the CMS should not permanently own the media
  architecture. A definition may declare an asset field and a read may return an asset
  reference; where the bytes live is a different spec.
- **SEO composition, navigation as a primitive, and slug redirect history** (source §39, §40,
  §41) — the source says each becomes first-class only when a real platform requirement
  justifies one, and none exists.
- **Audit, cache invalidation and observability integration** (source §43, §44, §52) — the
  members named for each (`packages/os/cache`, `packages/os/storage`, `packages/os/http`, and
  an audit member that ADR-0007 does not list at all) are unbuilt. A requirement naming an
  integration point that does not exist is unfollowable on the day it lands.
- **The paired Encore service `services/figentra/content`** (source §45, §46) — there is no
  `services/figentra/encore.app` for a service to belong to. ADR-0031 permits a package with
  no service and forbids the reverse, so package-first is the ordering the ADRs already
  require.

**Measurable success:** three acceptance criteria are the measure, and they are the same
statements rather than a second set. **Criterion 10.2** — the contract suite contains a
workspace-isolation case that fails when an adapter returns a document from a workspace other
than the one in the Content Context — is the primary measure, because it is the one that
converts "content is tenant-isolated" from a claim into a test result. **Criterion 1.3** — the
boundary check fails the build when a module outside an adapter imports a content vendor's
client library — is the measure for provider independence, and it is checkable by a command
rather than by reading. **Criterion 7.2** — no credential value appears in a repository file —
is the measure for the credential rule and is checked at review.

## Glossary

| Term                            | Definition                                                                                                                                                                                                                  |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Content Platform                | The provider-neutral Figentra capability that owns content meaning: definitions, documents, publication, localization, errors and events. The only content surface business code depends on.                                |
| Content Definition API          | The part of the Content Platform that accepts, validates and represents a Content Definition.                                                                                                                               |
| Content Definition              | A plain, serializable description of a content type, a content field, a content reference or a content block. The authoritative statement of what a piece of content is.                                                    |
| Declared Field Type Set         | The set of content field type names the Content Definition API states it accepts.                                                                                                                                           |
| Content Provider Port           | The abstraction the Content Platform defines for an external content store, owned by the Content Platform's application layer. Divided into a required capability set and an optional capability set.                       |
| Content Provider Adapter        | One implementation of the Content Provider Port for one external content management vendor. The only place that vendor's vocabulary appears.                                                                                |
| Provider Capability Descriptor  | A Content Provider Adapter's declaration of which optional Content Provider Port capabilities that Content Provider Adapter implements.                                                                                     |
| Content Provider Contract Suite | The executable test suite that decides whether a Content Provider Adapter conforms to the Content Provider Port.                                                                                                            |
| Content Boundary Check          | The automated repository check that fails a build when content vendor vocabulary appears outside a Content Provider Adapter.                                                                                                |
| Content Context                 | The set of values accompanying each content operation: tenant identity, Content Workspace, Content Environment, Locale and acting subject.                                                                                  |
| Content Workspace               | The tenant-scoped container that owns a set of Content Documents, assets, locales and publications. The unit of content isolation.                                                                                          |
| Content Environment             | The stage of content a read addresses — `draft`, `preview` or `published`. Distinct from an application environment such as staging or production.                                                                          |
| Content Document                | One instance of a content type, identified within a Content Workspace, holding field values.                                                                                                                                |
| Content Version                 | One immutable recorded state of a Content Document at a point in time.                                                                                                                                                      |
| Publication State               | The lifecycle position of a Content Document: `Draft`, `Review`, `Approved`, `Scheduled`, `Published` or `Archived`.                                                                                                        |
| Content Revision Token          | An opaque value identifying the Content Version a caller last observed, presented on a write so that a concurrent write is detected.                                                                                        |
| Rich Text Value                 | The Content Platform's own structured representation of formatted text, defined independently of any vendor's rich text format.                                                                                             |
| Locale                          | A language-and-region identifier a Content Context may name, drawn from the set a Content Workspace declares.                                                                                                               |
| Fallback Locale                 | The Locale a Content Workspace declares as the source of a field value when the requested Locale has none.                                                                                                                  |
| Content Change Notification     | A change report originating from an external content management vendor that has already passed transport verification, as owned by spec 007 Requirement 4.                                                                  |
| Content Change Event            | The Content Platform's own versioned, normalized statement that a Content Document changed. A fact, which ADR-0027 states cannot be rejected.                                                                               |
| Content Isolation Violation     | A recorded finding that a Content Provider Adapter returned a Content Document belonging to a Content Workspace other than the Content Workspace named in the Content Context.                                              |
| Content Error                   | The Content Platform's provider-neutral error vocabulary, comprising Content Not Found Error, Content Validation Error, Content Conflict Error, Content Publish Error, Content Provider Error and Content Permission Error. |
| Content Not Found Error         | The Content Error returned when a named Content Document does not exist in the Content Workspace addressed.                                                                                                                 |
| Content Validation Error        | The Content Error returned when supplied content or a supplied definition does not satisfy a stated rule.                                                                                                                   |
| Content Conflict Error          | The Content Error returned when a write is refused because the Content Document changed after the presented Content Revision Token was issued.                                                                              |
| Content Publish Error           | The Content Error returned when a publication command is refused.                                                                                                                                                           |
| Content Provider Error          | The Content Error returned when an external content management vendor fails for a reason the other Content Error members do not describe.                                                                                   |
| Content Permission Error        | The Content Error returned when the acting subject in the Content Context is not permitted the operation requested.                                                                                                         |
| Secret Store                    | The mechanism this repository uses to supply a credential value to a running process without that value existing in a repository file, as defined by `.agents/rules/secrets.md`.                                            |
| Application Developer           | A person writing business code that reads or writes content through the Content Platform.                                                                                                                                   |
| Adapter Author                  | A person implementing a Content Provider Adapter.                                                                                                                                                                           |
| Platform Operator               | A person who selects a Content Provider Adapter for a deployment and supplies the credentials that Content Provider Adapter requires.                                                                                       |
| Content Author                  | A person who creates, reviews or publishes content in an external content management vendor's editing surface.                                                                                                              |
| Reviewer                        | A person reviewing a change to this area before that change is merged.                                                                                                                                                      |

## Requirements

### Requirement 1: Business code depends on the content abstraction, not on a vendor

**User Story:** As an Application Developer, I want one content surface that names no vendor,
so that replacing the vendor is an adapter change rather than a rewrite of the code I wrote.

#### Acceptance Criteria

1. THE Content Platform SHALL expose each content read, content write, publication, asset
   reference and localization operation available to business code on the Content Platform's
   own public surface.
2. THE Content Platform SHALL define each type, value and error on the Content Platform's
   public surface in Content Platform vocabulary, independent of any external content
   management vendor.
3. IF a module outside a Content Provider Adapter names an external content management
   vendor's client library in an import specifier, THEN THE Content Boundary Check SHALL fail
   the build and name the offending module and the offending import specifier.
4. IF a Content Provider Adapter returns a value carrying a vendor-specific field name to the
   Content Platform, THEN THE Content Platform SHALL reject the value with a Content Provider
   Error naming the field.
5. THE Content Provider Adapter SHALL confine each external content management vendor query
   language expression to the Content Provider Adapter.
6. WHERE a deployment selects a different Content Provider Adapter, THE Content Platform SHALL
   present the same public surface as the surface presented under the previously selected
   Content Provider Adapter.

### Requirement 2: A Content Definition is the source of truth and is deterministic

**User Story:** As an Application Developer, I want content shapes declared once in code and
validated before anything reads them, so that a malformed shape fails at definition time
rather than at a reader.

#### Acceptance Criteria

1. THE Content Definition API SHALL accept a content type definition composed of a name, a
   title and a set of named content field definitions.
2. THE Content Definition API SHALL represent each Content Definition as two parts: a
   structural part that serializes without loss of information, and a runtime part that does
   not cross into a serialized representation.
3. WHEN the Content Definition API evaluates one Content Definition twice within one package
   version, THE Content Definition API SHALL produce two structural parts that serialize to
   identical text.
4. IF a content field definition names a field type outside the Declared Field Type Set, THEN
   THE Content Definition API SHALL reject the content type definition with a Content
   Validation Error naming the field and the rejected field type.
5. IF a reference field definition names a target content type absent from the set of content
   type definitions supplied alongside the reference field definition, THEN THE Content
   Definition API SHALL reject the content type definition with a Content Validation Error
   naming the reference field and the missing target content type.
6. IF two content type definitions supplied together declare the same name, THEN THE Content
   Definition API SHALL reject both content type definitions with a Content Validation Error
   naming the duplicated name.
7. IF a field value supplied on a write fails a validation rule stated in the field's content
   field definition, THEN THE Content Platform SHALL reject the write with a Content
   Validation Error naming the field and the failed rule.
8. IF a schema held by an external content management vendor describes a field differently
   from the corresponding Content Definition, THEN THE Content Platform SHALL report the
   vendor schema as stale and name the field.

### Requirement 3: Each content operation carries a Content Context, and isolation is enforced

**User Story:** As a Platform Operator, I want one tenant's content to be unreachable from
another tenant's context, so that a content read cannot become a disclosure incident.

#### Acceptance Criteria

1. THE Content Platform SHALL require a Content Context naming a tenant identity and a Content
   Workspace on each content operation.
2. IF a content operation is invoked without a Content Context, THEN THE Content Platform
   SHALL reject the operation with a Content Permission Error.
3. IF a content operation is invoked without a Content Context, THEN THE Content Platform
   SHALL issue no request to the Content Provider Adapter.
4. IF a Content Provider Adapter returns a Content Document whose Content Workspace differs
   from the Content Workspace named in the Content Context, THEN THE Content Platform SHALL
   withhold the Content Document from the caller and return a Content Not Found Error.
5. IF a Content Provider Adapter returns a Content Document whose Content Workspace differs
   from the Content Workspace named in the Content Context, THEN THE Content Platform SHALL
   record a Content Isolation Violation.
6. WHILE a Content Context names a Content Workspace, THE Content Platform SHALL confine each
   list result returned to Content Documents belonging to that Content Workspace.
7. THE Content Platform SHALL derive the Content Workspace of an operation from the Content
   Context alone.
8. IF a request supplies a Content Workspace identifier as an operation argument, THEN THE
   Content Platform SHALL reject the operation with a Content Validation Error naming the
   argument.
9. IF the acting subject named in a Content Context is not permitted the Content Workspace
   named in that Content Context, THEN THE Content Platform SHALL reject the operation with a
   Content Permission Error.
10. WHEN the Content Platform records a Content Isolation Violation, THE Content Platform
    SHALL include the Content Workspace requested, the Content Workspace returned and the
    operation name.
11. WHEN the Content Platform records a Content Isolation Violation, THE Content Platform
    SHALL exclude the field values of the withheld Content Document from the recorded entry.

### Requirement 4: Content environments are distinct from application environments

**User Story:** As a Content Author, I want my unpublished draft to stay invisible to a
published read, so that work in progress does not reach a reader by accident.

#### Acceptance Criteria

1. THE Content Platform SHALL accept exactly one Content Environment value, drawn from
   `draft`, `preview` and `published`, in each Content Context.
2. WHILE a Content Context names the `published` Content Environment, THE Content Platform
   SHALL return only Content Documents in the `Published` Publication State.
3. WHILE a Content Context names the `draft` Content Environment, THE Content Platform SHALL
   return the most recent Content Version of a Content Document irrespective of that Content
   Document's Publication State.
4. IF a Content Context omits the Content Environment, THEN THE Content Platform SHALL reject
   the operation with a Content Validation Error naming the missing Content Environment.
5. IF a Content Environment value supplied to the Content Platform names a storage location
   belonging to an external content management vendor, THEN THE Content Platform SHALL reject
   the Content Context with a Content Validation Error naming the supplied value.
6. THE Content Provider Adapter SHALL map each Content Environment value to the selected
   external content management vendor's own stage within the Content Provider Adapter.

### Requirement 5: Publication is a declared lifecycle, and creation does not publish

**User Story:** As a Content Author, I want publication to follow stated transitions, so that
a document cannot reach readers by a route nobody agreed to.

#### Acceptance Criteria

1. THE Content Platform SHALL place each Content Document in exactly one Publication State
   drawn from `Draft`, `Review`, `Approved`, `Scheduled`, `Published` and `Archived`.
2. THE Content Platform SHALL declare, for each Publication State, the set of Publication
   States reachable from that Publication State.
3. WHEN a content creation command is accepted, THE Content Platform SHALL place the created
   Content Document in the `Draft` Publication State.
4. IF a content creation command requests the `Published` Publication State, THEN THE Content
   Platform SHALL reject the command with a Content Publish Error naming the requested
   Publication State.
5. IF a publication command requests a Publication State absent from the set declared as
   reachable from the Content Document's current Publication State, THEN THE Content Platform
   SHALL reject the command with a Content Publish Error naming the current Publication State
   and the requested Publication State.
6. WHEN a publication command moves a Content Document into the `Published` Publication State,
   THE Content Platform SHALL publish one Content Change Event describing the publication.
7. WHERE the Provider Capability Descriptor of the selected Content Provider Adapter omits
   scheduled publishing, WHEN a publication command requests the `Scheduled` Publication
   State, THE Content Platform SHALL reject the command with a Content Provider Error naming
   scheduled publishing.
8. WHEN a Content Document is moved into the `Archived` Publication State, THE Content
   Platform SHALL exclude that Content Document from reads made under the `published` Content
   Environment.

### Requirement 6: Optional provider capabilities are declared and checked, not assumed

**User Story:** As an Application Developer, I want a provider that lacks a feature to say so,
so that my code fails with a named missing capability instead of behaving differently on one
deployment.

#### Acceptance Criteria

1. THE Content Provider Port SHALL divide the Content Provider Port's operations into a
   required capability set that each Content Provider Adapter implements and an optional
   capability set.
2. THE Content Provider Adapter SHALL publish a Provider Capability Descriptor naming each
   optional Content Provider Port capability that Content Provider Adapter implements.
3. WHEN the Content Platform selects a Content Provider Adapter, THE Content Platform SHALL
   read that Content Provider Adapter's Provider Capability Descriptor before accepting a
   content operation.
4. THE Content Platform SHALL expose the Provider Capability Descriptor of the selected
   Content Provider Adapter to calling code.
5. IF a content operation requires an optional capability absent from the Provider Capability
   Descriptor of the selected Content Provider Adapter, THEN THE Content Platform SHALL reject
   the operation with a Content Provider Error naming the missing capability.
6. IF a Content Provider Adapter names a capability in its Provider Capability Descriptor and
   fails that capability's cases in the Content Provider Contract Suite, THEN THE Content
   Provider Contract Suite SHALL fail the repository test task naming that capability.

### Requirement 7: Provider credentials reach the running process and nothing else

**User Story:** As a Reviewer, I want a provider's credentials declared but never written
down, so that reading this repository discloses no secret.

#### Acceptance Criteria

1. WHERE a Content Provider Adapter requires a credential belonging to an external content
   management vendor, THE Content Provider Adapter SHALL read that credential from the Secret
   Store at runtime.
2. IF a credential value appears in a repository file, a test, a fixture or a log line, THEN
   THE Reviewer SHALL reject the change.
3. THE Content Provider Adapter SHALL name each credential key that Content Provider Adapter
   requires in that Content Provider Adapter's own `AGENTS.md`.
4. IF a credential required by the selected Content Provider Adapter is absent from the Secret
   Store at startup, THEN THE Content Platform SHALL fail startup naming the missing credential
   key and excluding any credential value.
5. WHEN the Content Platform records an error arising from an external content management
   vendor, THE Content Platform SHALL exclude every credential value from the recorded entry.
6. THE Content Provider Contract Suite SHALL pass against a Content Provider Adapter without
   any credential belonging to an external content management vendor.

### Requirement 8: A verified change notification becomes one normalized event

**User Story:** As an Application Developer, I want one Figentra-shaped event per content
change, so that a downstream consumer never parses a vendor's payload.

#### Acceptance Criteria

1. WHEN the Content Platform accepts a Content Change Notification, THE Content Platform SHALL
   publish one Content Change Event describing the change.
2. THE Content Change Event SHALL name the tenant identity, the Content Workspace, the Content
   Document identity, the Content Environment, the change kind and the Content Version.
3. THE Content Change Event SHALL carry a contract version identifier.
4. IF two Content Change Notifications carrying the same notification identity are accepted,
   THEN THE Content Platform SHALL publish one Content Change Event in total for that
   notification identity.
5. IF a Content Change Notification names a Content Document absent from the Content Workspace
   that same Content Change Notification names, THEN THE Content Platform SHALL publish no
   Content Change Event for that Content Change Notification.
6. IF a Content Change Notification names a Content Document absent from the Content Workspace
   that same Content Change Notification names, THEN THE Content Platform SHALL record the
   discarded notification identity.
7. IF a Content Change Notification cannot be mapped onto the Content Change Event shape, THEN
   THE Content Platform SHALL publish no Content Change Event for that Content Change
   Notification.
8. IF a Content Change Notification cannot be mapped onto the Content Change Event shape, THEN
   THE Content Platform SHALL record the notification identity and the unmapped field name.
9. THE Content Platform SHALL express a Content Change Event without any field name belonging
   to an external content management vendor.

### Requirement 9: Provider selection is deployment configuration

**User Story:** As a Platform Operator, I want to choose the provider at deployment time, so
that a self-hosted customer and a managed customer run the same build.

#### Acceptance Criteria

1. WHEN the Content Platform starts, THE Content Platform SHALL select one Content Provider
   Adapter from configuration supplied at startup.
2. IF configuration names a Content Provider Adapter that is not registered with the Content
   Platform, THEN THE Content Platform SHALL fail startup naming the requested Content
   Provider Adapter and the registered Content Provider Adapters.
3. IF configuration omits a setting that the selected Content Provider Adapter declares as
   required, THEN THE Content Platform SHALL fail startup naming the missing setting.
4. IF a module outside a Content Provider Adapter selects a named Content Provider Adapter in
   source, THEN THE Content Boundary Check SHALL fail the build naming the offending module.
5. WHILE the Content Platform is running, THE Content Platform SHALL serve each content
   operation through the Content Provider Adapter selected at startup.

### Requirement 10: One contract suite decides whether an adapter conforms

**User Story:** As an Adapter Author, I want one executable definition of a conforming
provider, so that "the port still works" is a test result rather than an opinion.

#### Acceptance Criteria

1. THE Content Provider Contract Suite SHALL exercise each capability in the Content Provider
   Port's required capability set against a Content Provider Adapter under test.
2. THE Content Provider Contract Suite SHALL include a case that fails when a Content Provider
   Adapter returns a Content Document belonging to a Content Workspace other than the Content
   Workspace named in the Content Context.
3. THE Content Provider Contract Suite SHALL include a case for each of document creation,
   document read, document update, document deletion, reference resolution, localized field
   read, asset reference resolution, publication and unpublication.
4. WHEN a Content Provider Adapter is registered with the Content Platform, THE Content
   Provider Contract Suite SHALL run against that Content Provider Adapter in the repository
   test task.
5. IF a Content Provider Adapter fails a case belonging to the required capability set, THEN
   THE Content Provider Contract Suite SHALL fail the repository test task naming the
   capability and the failed case.
6. WHERE a Provider Capability Descriptor names an optional capability, THE Content Provider
   Contract Suite SHALL run that capability's cases against the declaring Content Provider
   Adapter.

### Requirement 11: Provider errors and concurrent writes are handled at the boundary

**User Story:** As an Application Developer, I want one error vocabulary and one way to detect
a concurrent write, so that handling failure does not depend on which provider is deployed.

#### Acceptance Criteria

1. THE Content Provider Adapter SHALL translate each failure received from an external content
   management vendor into a member of the Content Error vocabulary before returning that
   failure to the Content Platform.
2. IF a failure received from an external content management vendor matches no other member of
   the Content Error vocabulary, THEN THE Content Provider Adapter SHALL return a Content
   Provider Error carrying the vendor's diagnostic text.
3. THE Content Platform SHALL return a Content Revision Token with each Content Document the
   Content Platform returns.
4. THE Content Revision Token SHALL be opaque to calling code.
5. WHEN an update command presents a Content Revision Token matching the Content Document's
   current Content Version, THE Content Platform SHALL apply the update.
6. IF an update command presents a Content Revision Token that does not match the Content
   Document's current Content Version, THEN THE Content Platform SHALL reject the update with
   a Content Conflict Error naming the Content Document.
7. IF an update command presents no Content Revision Token, THEN THE Content Platform SHALL
   reject the update with a Content Validation Error naming the missing Content Revision Token.

### Requirement 12: Localization is declared on the definition and resolved by context

**User Story:** As a Content Author, I want a missing translation to fall back to a declared
locale and to say that a fallback happened, so that a reader sees text and an editor sees the
gap.

#### Acceptance Criteria

1. WHERE a content type definition enables localization, THE Content Definition API SHALL
   accept a localization strategy drawn from the set the Content Definition API declares.
2. WHILE a Content Context names a Locale, THE Content Platform SHALL return the field values
   recorded for that Locale.
3. IF a localized field holds no value for the Locale named in the Content Context, THEN THE
   Content Platform SHALL return the value recorded for the Content Workspace's Fallback
   Locale.
4. IF a localized field holds no value for the Locale named in the Content Context, THEN THE
   Content Platform SHALL mark the returned field as resolved from the Fallback Locale.
5. IF a localized field holds no value for the Locale named in the Content Context and no
   value for the Fallback Locale, THEN THE Content Platform SHALL return the field as absent
   and name the Locale requested.
6. IF a Content Context names a Locale absent from the set of Locales the Content Workspace
   declares, THEN THE Content Platform SHALL reject the operation with a Content Validation
   Error naming the requested Locale.
7. WHERE the Provider Capability Descriptor of the selected Content Provider Adapter omits
   localization, WHEN a Content Context names a Locale other than the Fallback Locale, THE
   Content Platform SHALL reject the operation with a Content Provider Error naming
   localization.

### Requirement 13: Rich text is a Figentra representation, translated at the adapter

**User Story:** As an Application Developer, I want formatted text in one shape I control, so
that changing provider does not change the shape of every paragraph I render.

#### Acceptance Criteria

1. THE Content Platform SHALL represent formatted text as a Rich Text Value defined by the
   Content Platform.
2. THE Content Provider Adapter SHALL convert between a Rich Text Value and the selected
   external content management vendor's formatted text representation within the Content
   Provider Adapter.
3. IF formatted text read from an external content management vendor contains a construct the
   Rich Text Value does not define, THEN THE Content Provider Adapter SHALL return that
   construct as an unrecognised Rich Text Value node naming the construct.
4. IF a Rich Text Value presented on a write contains a construct the selected Content
   Provider Adapter cannot represent, THEN THE Content Provider Adapter SHALL reject the write
   with a Content Validation Error naming the construct.
5. THE Content Platform SHALL express a Rich Text Value without any node name belonging to an
   external content management vendor.

## Non-Functional Requirements

### Requirement 14: Reads are bounded, and a slow provider fails as a provider error

**User Story:** As an Application Developer, I want a list read to be bounded and a provider
stall to surface as a named error, so that one content call cannot hold a request open
indefinitely or return an entire workspace.

#### Acceptance Criteria

1. THE Content Platform SHALL declare a maximum page size and a default page size for a
   Content Document list operation.
2. IF a Content Document list operation requests a page size greater than the declared maximum
   page size, THEN THE Content Platform SHALL reject the operation with a Content Validation
   Error naming the maximum page size.
3. WHEN a Content Document list operation omits a page size, THE Content Platform SHALL apply
   the declared default page size.
4. IF a Content Provider Adapter does not return within the configured provider timeout, THEN
   THE Content Platform SHALL abandon the operation and return a Content Provider Error naming
   the timeout.
5. WHEN the Content Platform returns a Content Document list result, THE Content Platform
   SHALL include a continuation value when further Content Documents remain.

## Assumptions and Open Questions

These are the decisions taken in place of asking, and the questions a reviewer should answer
in one pass. Each is phrased so that a one-word answer or a one-line correction resolves it.

1. **Slug.** The spec is named `content-platform`, from the source document's own title
   ("Figentra Content Platform & CMS Architecture") rather than from "CMS", because the
   document's central claim is that a CMS is one implementation of the content platform.
2. **Placement of the first adapter.** This spec requires a Content Provider Adapter but does
   not say whether it ships as `src/infrastructure/` inside the content package or as a
   separate `@figentra/content-<vendor>` package. The source document (§34, §58) mandates a
   separate package from day one; ADR-0036 makes a _second_ interchangeable implementation the
   trigger for the provider archetype, and ADR-0009's precedent is one adapter in one file
   inside the owning package. **This is a conflict between the source document and an accepted
   ADR, and `design.md` resolves it.**
3. **Which vendor is the first provider.** The source recommends a specific managed vendor.
   No criterion above names one, deliberately — a vendor name in a criterion is an INCOSE
   rule 10 defect and would make the capability model untestable against a second provider.
   The choice is commercial and belongs to a human; the design document records it.
4. **Tenancy has no existing representation.** Requirement 3 requires a tenant identity in
   every Content Context, and this repository has no tenancy mechanism, no authorization
   mechanism and no actor context. The assumption taken is that the Content Context defines
   its own minimal shape now and adopts the repository's tenancy primitive when one exists.
5. **Publication transitions are declared rather than fixed.** The source shows a single
   linear chain (Draft → Review → Approved → Scheduled → Published → Archived). Criterion 5.2
   requires the transition set to be declared rather than hard-coding that chain, because
   publishing straight from `Draft` is a common and reasonable workflow. Confirm whether the
   linear chain is intended to be mandatory.
6. **Environment names.** `draft`, `preview` and `published` are taken from source §11
   verbatim. Confirm that three environments is right, rather than two (`draft`, `published`)
   with preview treated as a read mode.
7. **Fallback is per Content Workspace.** Requirement 12 places the Fallback Locale on the
   Content Workspace. The source does not say where fallback is configured; a per-definition
   or per-field fallback is the alternative.
8. **Creation yields a draft.** Criterion 5.3 forbids create-and-publish in one command.
   The source states this only for AI-generated content (§26); generalising it is this spec's
   decision, on the grounds that a single-step publish path is the one an automated caller
   will find.
9. **The Content Boundary Check does not exist.** Criteria 1.3 and 9.4 require a check that
   fails a build. `tools/scripts/validate-repository.mjs` and oxlint `no-restricted-imports`
   are both candidate homes; which one, and whether it is one check or two, is `design.md`'s.
10. **The secret rule file disagrees with the working tree.** `.agents/rules/secrets.md`
    states that `tools/scripts/mcp.sh` "falls back to a local `.env` for development"; the
    working-tree copy of `mcp.sh` states there is no `.env` fallback, and `.env.example` is
    deleted. Requirement 7 is written against the working tree. The rule file needs
    correcting by whoever owns that change.
11. **The Content Change Event has no transport.** Criterion 8.1 requires publication of an
    event and no event transport exists in this repository (`packages/os/events` is unbuilt,
    and ADR-0033 puts Encore at the boundary). The design document chooses the mechanism.
12. **The contract suite's home.** ADR-0034 places a contract test in `tests/contract/`. This
    spec assumes the suite is a reusable export that an Adapter Author runs against their own
    adapter, rather than a fixed set of files. Confirm.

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
