# Design Document

## Overview

The Content Platform is one product package, `@figentra/content`, built in ADR-0004's
four-layer shape, whose `core` owns what content _means_ (definitions, documents, publication
states, rich text, locales, errors, the change event), whose `application` layer owns the
**Content Provider Port** and the guards that stand between a caller and any provider, and
whose `infrastructure` layer holds provider adapters — one per external content management
vendor, plus an in-repository **Memory Content Provider** that exists so the contract suite
can run in CI with no credential and no network.

The design's centre of gravity is not the port's method list; it is the set of **guards** the
application layer applies on every operation, in a fixed order, before and after the adapter is
touched: context present → subject permitted → environment and locale in their declared sets →
capability declared → argument shape legal → adapter call under a timeout → **workspace match on
every returned document** → locale resolution → closed-world field-name check. Every isolation,
disclosure and vendor-leak criterion in `requirements.md` is a statement about one of those
guards, which is why they are named components here rather than lines inside a service method.

Two placement questions the requirements left open are resolved here and argued in
**Components**. The first adapter ships **inside** `@figentra/content` at
`src/infrastructure/providers/<vendor>/`, behind an optional peer dependency and its own export
subpath, rather than as a separate `@figentra/content-<vendor>` package: ADR-0036 makes a
_second_ interchangeable implementation needing its own package the trigger for the provider
archetype, and that trigger has not fired. The **Content Boundary Check** is one check in
`tools/scripts/validate-repository.mjs`, not an oxlint rule, because its predicate is an
allow-listed _path_ rather than a file glob, and because it derives its deny list from the
content package's own manifest instead of a hand-maintained vendor list.

**Approach:** one layered product package that owns content meaning and the provider port, with
every provider — including an in-memory reference implementation — as an adapter inside its
`infrastructure/providers/`, held to the port by a declarative, harness-neutral contract suite
exported from `@figentra/content/conformance` and invoked from `tests/contract/`.

**Key trade-off:** keeping the first adapter in the owning package buys a single version, a
single test task and no premature archetype, and gives up the hard guarantee that a consumer of
`@figentra/content` cannot resolve the vendor client — a guarantee downgraded to an optional
peer dependency, a subpath export and a build-failing path check. The alternative (a separate
package from day one) buys that guarantee and pays with an archetype the repository has decided
not to make binding yet, plus a second manifest, changelog and release cadence for code with
one consumer.

**Research summary:**

- **`requirements.md`'s Discovery is accurate where this design depends on it**, re-verified
  rather than assumed: `packages/figentra/` holds a `README.md` and no members; `packages/os/`
  holds only `contracts`, `metadata`, `testing`; `services/figentra/` is empty;
  `pnpm-workspace.yaml` pins no content vendor client, no rich-text library and no
  schema-validation library. `packages/*/*` already matches a new `packages/figentra/content`,
  so no glob changes.
- **What Discovery did not reach, and this design needs.** Three mechanical facts decide
  structure here and are not in that section. (1) `validate-repository.mjs`'s `checkSourceLayout`
  raises `UNKNOWN_SRC_LAYER` for any `src/` directory outside the four layers **only when all
  four are present** — so a fifth top-level directory for the contract suite is not available to
  a package that is otherwise layered, which is why the suite lives at
  `src/application/conformance/` and is reached by an export subpath. (2) `.oxlintrc.jsonc`'s
  layer rules are keyed on the path globs `packages/*/*/src/<layer>/**` **independently of each
  other**, so a package that omits `presentation/` still gets core/application/infrastructure
  enforcement. (3) `pnpm verify` runs `validate`, `imports:check`, `ci:lint`, `scaffold:check`,
  `agents:check`, `spec:lint` and `spec:status --check`; `pnpm secrets:scan` (gitleaks,
  `.gitleaks.toml`) runs in CI as its own job and at pre-commit.
- **Prior art inside this repository, read rather than recalled.** `@stackra/testing` declares
  `@mikro-orm/*` as **optional peers on its `./orm` subpath** so a member with no persistence
  never installs them (`pnpm-workspace.yaml`'s own comment says so) — that is the precedent this
  design copies for the vendor client. `@academorix/academy` keeps
  `src/infrastructure/persistence/in-memory-record-repository.ts` beside the port it implements,
  and `src/infrastructure/providers/README.md` states that directory is for "third-party provider
  adapters" — so an in-repository reference adapter and a vendor adapter are both at home there.
  Spec 007's design gives `@stackra/webhooks` a `memory/` subpath holding a `MemoryReplayStore`
  for exactly the reason this design gives the Memory Content Provider one.
- **Spec 007 is the upstream this design must not duplicate.** Its `@stackra/webhooks` owns
  signature verification and the replay window; its `@stackra/events` defines `defineEvent`, an
  `EventEnvelope` and a one-method `EventPublisher` port. **Neither package exists yet** — spec
  007 is at stage `design`. This design therefore owns a `ContentEventPublisher` port in its own
  `application/ports/` (ADR-0016 and ADR-0025 P5: the layer that needs a port owns it), shaped so
  that adopting `@stackra/events`'s envelope later is a type substitution rather than a redesign.
  A Content Change Notification arrives here **already verified**; nothing in this package
  re-checks a signature.
- **No new runtime dependency is required, and that is a decision, not an omission.** Content
  Definition validation is hand-written against a closed Declared Field Type Set rather than
  delegated to a schema library, because a third-party validator's vocabulary would land in
  `core` — the one layer `.oxlintrc.jsonc` forbids runtime and persistence libraries in — and
  because ADR-0035's deferral of the IR/registry/compiler machinery means nothing downstream
  consumes a JSON Schema projection yet. The only new third-party dependency in the whole design
  is the vendor's client library, declared by the adapter as an optional peer.
- **The versions rule bites once.** `.agents/rules/versions.md` requires the vendor client's
  version to live in `pnpm-workspace.yaml` (default catalog), referenced as `catalog:`. Its
  single-consumer escape hatch exists, and naming which of the two was used is
  `dependency-steward`'s call, recorded in the implementing change.
- **A gap found while checking criterion 7.2.** `.gitleaks.toml`'s allowlist exempts
  `'''.*/tests?/.*fixtures?/.*'''`. A vendor credential pasted into a test fixture is therefore
  _not_ caught by `pnpm secrets:scan`. This design removes the need (the contract suite uses no
  credential at all) and records the hole in Open Questions rather than silently relying on a
  scanner that is configured not to look.

## Applicable Standards

| Standard                                                       | Governs here                                                                                          | Enforced by                                                                     |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0004-package-internal-structure.md`         | The four layers of `@figentra/content`; a port lives in `application/ports/`, never `infrastructure/` | `.oxlintrc.jsonc` `no-restricted-imports`; `pnpm validate` (`UNKNOWN_SRC_LAYER`) |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`    | `@figentra/content` is a **domain** package; the provider archetype's trigger has not fired           | Review (`apps/academorix/docs/src/standards/package-archetypes.mdx` is the reference)      |
| `apps/academorix/docs/src/adr/0035-contract-packages.md`                  | Why no `@figentra/content-contracts` is created, and why no registry/IR/compiler appears here         | Review                                                                          |
| `apps/academorix/docs/src/adr/0031-service-package-pairing.md`            | Capability in the package; no `services/figentra/content` in this spec                                | Review                                                                          |
| `apps/academorix/docs/src/adr/0016-ports-and-adapters.md`, `0025` P5      | The Content Provider Port and all five supporting ports are owned by `application/ports/`             | `.oxlintrc.jsonc` layer rules                                                    |
| `apps/academorix/docs/src/adr/0027-commands-queries-events.md`            | `core/events/` holds the Content Change Event; commands and queries sit in `application/`             | Review                                                                          |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`           | `define*` factories; the vendor named in exactly one file; structural half serializable               | Review + `pnpm validate` (Content Boundary Check, new)                          |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`  | One export per file, Kind Suffix filenames, explicit barrels, no `export *`                           | Review — **the ADR states its check does not exist yet**                        |
| `apps/academorix/docs/src/adr/0032-import-specifier-style.md`             | No file extension, no trailing `/index` in any import specifier                                       | `pnpm imports:check`                                                            |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                | `__tests__/` beside the code; `tests/contract/` for the contract-suite invocation                     | Review                                                                          |
| `apps/academorix/docs/src/adr/0023-generated-artifacts.md`, `0025` P8     | Why a provider schema is _compared_ to a Content Definition, never generated from one                 | Review                                                                          |
| `apps/academorix/docs/src/adr/0026-ai-is-not-a-fifth-layer.md`            | No `src/ai/`; nothing in this design opens a retrieval path                                           | `pnpm validate` (`UNKNOWN_SRC_LAYER`, once four layers exist)                   |
| `apps/academorix/docs/src/adr/0033-one-encore-application-per-product.md` | Why the inbound notification surface is not built here                                                | Review                                                                          |
| `.agents/rules/secrets.md`                                     | A credential is read at runtime through a port; no value in any file                                  | `pnpm secrets:scan` (gitleaks) + review                                         |
| `.agents/rules/versions.md`                                    | The vendor client's version lives in `pnpm-workspace.yaml`, referenced as `catalog:`                  | `pnpm validate` (`CATALOG_NOT_FOUND`, `CATALOG_ENTRY_MISSING`)                  |
| `.agents/rules/workspace-layout.md`                            | `packages/figentra/content`, scope `@figentra`, tag `tier:lib`                                        | `pnpm validate` (`MISSING_TURBO_TAG`) + `pnpm scaffold:check`                   |
| `.agents/rules/task-vocabulary.md`                             | The member's seven script names                                                                       | `pnpm validate` (task vocabulary check)                                         |

**Unenforced standards are a finding, not a footnote.** Three rows above say "review" for
something mechanically checkable, and each is raised in Open Questions with the check that
should exist: ADR-0010's one-export-per-file and Kind Suffix naming (the ADR itself records
that its check is unwritten), ADR-0034's test placement, and ADR-0036's prohibition on a
package holding both `src/presentation/` and `src/integrations/`. This design adds exactly one
new check — the Content Boundary Check — because criteria 1.3 and 9.4 require a build failure
by name.

## Glossary

Every term from `requirements.md`'s Glossary carries over unchanged. This document adds:

| Term                               | Definition                                                                                                                                                                                                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Content Platform Façade            | The single object returned by `createContentPlatform`, implementing every operation business code may call. The realisation of the Content Platform's public surface.                                                                                              |
| Guard Chain                        | The fixed, ordered sequence of checks the Content Platform Façade applies to every operation: context, permission, environment, locale, capability, argument shape, timeout, workspace match, locale resolution, field-name closure.                               |
| Isolation Guard                    | The component of the Guard Chain that compares the Content Workspace of every value returned by a Content Provider Adapter against the Content Context, withholds a mismatch and records a Content Isolation Violation.                                            |
| Capability Guard                   | The component of the Guard Chain that rejects an operation requiring an optional capability the selected Content Provider Adapter's Provider Capability Descriptor does not name.                                                                                  |
| Content Provider Registry          | The set of Content Provider Definitions a composition root supplies to `createContentPlatform`, keyed by Provider Key.                                                                                                                                             |
| Content Provider Definition        | The value `defineContentProvider` returns: a Provider Key, a Provider Capability Descriptor, the settings and credential keys the adapter requires, and a factory that builds it.                                                                                  |
| Provider Key                       | The stable string a deployment names in configuration to select one Content Provider Adapter.                                                                                                                                                                      |
| Memory Content Provider            | The in-repository Content Provider Adapter that stores documents in process memory, requires no credential and no network, and is the Content Provider Contract Suite's default target.                                                                            |
| Content Provider Contract Case     | One declarative, harness-neutral case in the Content Provider Contract Suite: a name, the capability it exercises, whether that capability is optional, and a `run` function that throws on failure.                                                               |
| Contract Harness                   | The fixtures a Content Provider Contract Case is given: the adapter under test, a Content Context factory, the Content Definitions in play and a deterministic clock.                                                                                              |
| Canonical Definition Serialization | The single serialization of a Content Definition's structural part — keys sorted, no clock value, no generated identifier — that makes two evaluations byte-comparable.                                                                                            |
| Declared Node Set                  | The closed set of Rich Text Value node names the Content Platform defines, including the unrecognised-node kind.                                                                                                                                                   |
| Reserved Field Name Set            | The closed set of field names the Content Platform itself attaches to a Content Document (identity, type name, workspace, publication state, revision, locale marks). A returned field name outside this set and outside the Content Definition is vendor leakage. |
| Secret Reader                      | The one-method port through which a Content Provider Adapter obtains a credential value from the Secret Store. The package declares it and never implements it.                                                                                                    |
| Content Notification Ledger        | The port that claims a notification identity exactly once, so that one Content Change Notification yields one Content Change Event.                                                                                                                                |
| Content Startup Error              | The error raised when the Content Platform cannot start: unknown Provider Key, missing required setting, or missing credential key. Extends the Content Error vocabulary by one member — see Open Question 6.                                                      |

## Architecture

One new workspace member, `packages/figentra/content` (`@figentra/content`, tag `tier:lib`,
archetype **domain**), and one change to an existing repository script,
`tools/scripts/validate-repository.mjs`. Nothing else in the repository is edited.

The archetype is chosen by `apps/academorix/docs/src/standards/package-archetypes.mdx`'s ordered test, and
the first question wins: the package owns rules a content domain expert would recognise — what a
content type is, when a document may move to `Published`, what a reader sees when a translation
is missing. It is not a **contracts** package: ADR-0035's membership test asks whether another
independently deployed component needs these types _in order to communicate with this one_, and
today nothing is deployed on either side. It is not a **platform** package: it has a domain, and
a platform package may not have one. It is not a **provider** package: ADR-0036's provider
trigger is a second interchangeable implementation needing its own package.

Placement follows `.agents/rules/workspace-layout.md`: a capability meaningful only to Figentra's
products is product code, so `packages/figentra/`, scope `@figentra`, matched by the existing
`packages/*/*` glob. Per ADR-0031 the paired service is a later spec's work; a package with no
service is permitted, and the reverse is the finding.

```mermaid
graph TD
    APP["Business code<br/>(apps, services — none yet)"] -->|imports| BARREL["@figentra/content<br/>public barrel"]
    BARREL --> FACADE["Content Platform Façade<br/>src/application/services"]
    FACADE --> GUARDS["Guard Chain<br/>isolation · capability · locale · page-size · timeout"]
    GUARDS --> PORT["Content Provider Port<br/>src/application/ports"]
    GUARDS --> CORE["core/<br/>definitions · publication · rich text · errors · events"]
    PORT -.implemented by.-> MEM["Memory Content Provider<br/>src/infrastructure/providers/memory"]
    PORT -.implemented by.-> VEND["Vendor Adapter<br/>src/infrastructure/providers/&lt;vendor&gt;"]
    VEND -->|only place the vendor exists| SDK["vendor client<br/>(optional peer dependency)"]
    FACADE -->|Content Change Event| PUB["ContentEventPublisher port"]
    GUARDS -->|Content Isolation Violation| REC["IsolationViolationRecorder port"]
    COMP["Composition root<br/>(a service, later)"] -->|createContentPlatform| FACADE
    COMP -->|registers| DEFS["Content Provider Definitions"]
    SUITE["Content Provider Contract Suite<br/>@figentra/content/conformance"] -.runs against.-> MEM
    SUITE -.runs against.-> VEND
    CHECK["Content Boundary Check<br/>tools/scripts/validate-repository.mjs"] -.fails the build on.-> SDK
```

The ordinary read, with the Guard Chain shown in the order that matters — nothing reaches the
adapter until every pre-check has passed, and nothing reaches the caller until the workspace of
every returned document has been compared:

```mermaid
sequenceDiagram
    participant Caller as Business code
    participant Facade as Content Platform Façade
    participant Guard as Guard Chain
    participant Adapter as Content Provider Adapter
    participant Rec as IsolationViolationRecorder

    Caller->>Facade: getDocument(context, input)
    Facade->>Guard: context present? subject permitted?
    alt context absent or subject not permitted
        Guard-->>Caller: ContentPermissionError (no adapter call)
    end
    Guard->>Guard: environment is one of draft, preview, published — locale in workspace locales
    Guard->>Guard: input carries no workspace argument
    Guard->>Guard: required optional capability declared?
    Guard->>Adapter: read(workspace from context, environment, documentId) [deadline = timeoutMs]
    alt deadline exceeded
        Guard-->>Caller: ContentProviderError("timeout")
    end
    Adapter-->>Guard: ProviderDocument (vendor vocabulary already translated)
    Guard->>Guard: document.workspaceId == context.workspaceId ?
    alt workspace mismatch
        Guard->>Rec: record(requested, returned, operation) — no field values
        Guard-->>Caller: ContentNotFoundError
    end
    Guard->>Guard: field names ⊆ definition ∪ reserved set
    Guard->>Guard: resolve locale, mark fallback
    Guard-->>Caller: ContentDocument + ContentRevisionToken
```

The notification path, where the ordering is the design decision rather than the steps:

```mermaid
sequenceDiagram
    participant GW as Verified notification (spec 007)
    participant Norm as AcceptContentChangeNotification
    participant Ledger as ContentNotificationLedger
    participant Pub as ContentEventPublisher
    participant Rec as Discard recorder

    GW->>Norm: notification (already signature-verified)
    Norm->>Norm: normalize to Content Change Event payload
    alt unmappable field, or document absent from the named workspace
        Norm->>Rec: record(notificationId, unmappedField?)
        Norm-->>GW: accepted, no event
    end
    Norm->>Norm: eventId = deterministic(notificationId)
    Norm->>Ledger: recordIfAbsent(notificationId)
    alt duplicate
        Ledger-->>Norm: "duplicate"
        Norm-->>GW: accepted, no second event
    end
    Norm->>Pub: publish(envelope with eventId)
    Pub-->>Norm: ack
    Norm->>Ledger: markPublished(notificationId)
    Norm-->>GW: accepted, one event
```

### Dependency direction

- `core` imports nothing from `application`, `infrastructure` or any transport, persistence or
  React package. It is the only layer a Content Definition, a Publication State, a Rich Text
  Value, a Content Error or a Content Change Event may be declared in.
- `application` imports `core` and its own ports. It never imports `infrastructure`, so it never
  names an adapter, a vendor client or a vendor query language.
- `infrastructure` imports `core`, `application/ports` and — in exactly one adapter directory —
  one vendor client. It never imports another adapter.
- `@figentra/content` imports no `services/*` (already enforced) and depends on no other
  workspace package at runtime. Its only dev dependencies are the four `packages/tooling/*`
  presets and the toolchain, matching every existing member.
- The composition root — a future service — is the only place a Provider Key literal and a
  provider subpath import may appear together. Until that service exists, the only such place is
  the contract-test file under `tests/contract/`.

The first three bullets are enforced by `.oxlintrc.jsonc`'s `no-restricted-imports` overrides,
which key on `packages/*/*/src/<layer>/**` independently, so they apply to this package the day
its directories exist. The fourth is enforced by the existing `packages/**` override. The fifth
is the Content Boundary Check, which this design adds.

## Components

### 1. `@figentra/content` — the package

**Responsibility:** own content meaning, the Content Provider Port, the Guard Chain and the
Content Provider Contract Suite; contain every vendor's vocabulary inside one adapter directory.

**Location:** `packages/figentra/content/`.

**Folder structure:**

```
packages/figentra/content/
├── AGENTS.md                       ← PII table + the credential KEY NAMES each adapter needs
├── CHANGELOG.md · LICENSE · README.md
├── package.json                    ← exports ".", "./core", "./application", "./conformance",
│                                     "./providers/memory", "./providers/<vendor>"
├── tsconfig.json · turbo.jsonc     ← tags: ["tier:lib"]
├── vitest.config.ts
├── src/
│   ├── core/
│   │   ├── context/
│   │   │   ├── content-context.interface.ts
│   │   │   ├── content-environment.enum.ts
│   │   │   ├── tenant-id.type.ts          ← branded string; replaced when a tenancy primitive exists
│   │   │   ├── workspace-id.type.ts       ← branded string
│   │   │   ├── locale.type.ts             ← branded string; the package enumerates no locale
│   │   │   ├── acting-subject.interface.ts
│   │   │   ├── content-revision-token.type.ts  ← opaque branded string
│   │   │   ├── __tests__/content-environment.test.ts
│   │   │   └── index.ts
│   │   ├── definition/
│   │   │   ├── content-type-definition.interface.ts
│   │   │   ├── content-field-definition.interface.ts
│   │   │   ├── reference-field-definition.interface.ts
│   │   │   ├── asset-field-definition.interface.ts
│   │   │   ├── field-type.enum.ts         ← the Declared Field Type Set
│   │   │   ├── localization-strategy.enum.ts
│   │   │   ├── validation-rule.type.ts
│   │   │   ├── define-content-type.ts     ← factory; returns structural + runtime halves
│   │   │   ├── define-content-workspace.ts ← locales, fallback locale, declared types
│   │   │   ├── validate-definitions.ts
│   │   │   ├── serialize-definition.ts    ← Canonical Definition Serialization
│   │   │   ├── __tests__/
│   │   │   │   ├── define-content-type.test.ts
│   │   │   │   ├── validate-definitions.properties.test.ts   ← Properties 5, 35
│   │   │   │   └── serialize-definition.properties.test.ts   ← Property 4
│   │   │   └── index.ts
│   │   ├── document/
│   │   │   ├── content-document.interface.ts
│   │   │   ├── content-version.interface.ts
│   │   │   ├── localized-field.interface.ts    ← carries the fallback mark
│   │   │   ├── asset-reference.interface.ts
│   │   │   ├── content-reference.interface.ts
│   │   │   ├── content-page.interface.ts       ← items + continuation
│   │   │   ├── reserved-field-name.ts          ← the Reserved Field Name Set
│   │   │   └── index.ts
│   │   ├── publication/
│   │   │   ├── publication-state.enum.ts
│   │   │   ├── publication-workflow.interface.ts
│   │   │   ├── define-publication-workflow.ts  ← factory over a declared transition map
│   │   │   ├── default-publication-workflow.ts ← the shipped default; see Open Question 8
│   │   │   ├── can-transition.ts
│   │   │   ├── __tests__/publication-workflow.properties.test.ts  ← Properties 16, 17
│   │   │   └── index.ts
│   │   ├── rich-text/
│   │   │   ├── rich-text-value.type.ts
│   │   │   ├── rich-text-node.type.ts
│   │   │   ├── rich-text-node-kind.enum.ts     ← the Declared Node Set
│   │   │   ├── unrecognised-node.interface.ts
│   │   │   ├── __tests__/rich-text-value.properties.test.ts       ← Property 38
│   │   │   └── index.ts
│   │   ├── errors/
│   │   │   ├── content-error.class.ts           ← abstract base, `code: CONTENT_${string}`
│   │   │   ├── content-error-code.enum.ts
│   │   │   ├── content-not-found.error.ts
│   │   │   ├── content-validation.error.ts
│   │   │   ├── content-conflict.error.ts
│   │   │   ├── content-publish.error.ts
│   │   │   ├── content-provider.error.ts
│   │   │   ├── content-permission.error.ts
│   │   │   ├── content-startup.error.ts         ← seventh member; Open Question 6
│   │   │   └── index.ts
│   │   ├── events/
│   │   │   ├── content-change-event.ts          ← name + contract version + envelope builder
│   │   │   ├── content-change-payload.interface.ts
│   │   │   ├── content-change-kind.enum.ts
│   │   │   ├── content-contract-version.ts
│   │   │   ├── __tests__/content-change-event.test.ts
│   │   │   └── index.ts
│   │   └── index.ts
│   ├── application/
│   │   ├── ports/
│   │   │   ├── content-provider.interface.ts          ← the Content Provider Port
│   │   │   ├── provider-capability-descriptor.interface.ts
│   │   │   ├── content-capability.enum.ts             ← required set ∪ optional set
│   │   │   ├── provider-document.interface.ts         ← the port's neutral document shape
│   │   │   ├── content-event-publisher.interface.ts
│   │   │   ├── content-notification-ledger.interface.ts
│   │   │   ├── isolation-violation-recorder.interface.ts
│   │   │   ├── discarded-notification-recorder.interface.ts
│   │   │   ├── secret-reader.interface.ts
│   │   │   ├── clock.interface.ts
│   │   │   └── index.ts
│   │   ├── commands/
│   │   │   ├── create-content-document.ts
│   │   │   ├── update-content-document.ts
│   │   │   ├── delete-content-document.ts
│   │   │   ├── transition-publication-state.ts
│   │   │   ├── accept-content-change-notification.ts
│   │   │   └── index.ts
│   │   ├── queries/
│   │   │   ├── get-content-document.ts
│   │   │   ├── list-content-documents.ts
│   │   │   ├── resolve-content-reference.ts
│   │   │   ├── resolve-asset-reference.ts
│   │   │   └── index.ts
│   │   ├── services/
│   │   │   ├── content-platform.interface.ts          ← the public façade type
│   │   │   ├── isolation-guard.ts
│   │   │   ├── capability-guard.ts
│   │   │   ├── context-guard.ts                       ← context, subject, environment, locale, arguments
│   │   │   ├── locale-resolver.ts
│   │   │   ├── field-name-closure.ts
│   │   │   ├── page-size-policy.ts
│   │   │   ├── with-provider-timeout.ts
│   │   │   ├── schema-drift-reporter.ts
│   │   │   ├── __tests__/
│   │   │   │   ├── isolation-guard.properties.test.ts   ← Properties 10, 11
│   │   │   │   ├── locale-resolver.properties.test.ts   ← Property 36
│   │   │   │   └── page-size-policy.properties.test.ts  ← Properties 40, 41
│   │   │   └── index.ts
│   │   ├── registry/
│   │   │   ├── define-content-provider.ts
│   │   │   ├── content-provider-definition.interface.ts
│   │   │   ├── create-content-platform.ts             ← startup: select, validate, probe credentials
│   │   │   ├── content-platform-config.interface.ts
│   │   │   ├── __tests__/create-content-platform.test.ts
│   │   │   └── index.ts
│   │   ├── conformance/                               ← reached as "@figentra/content/conformance"
│   │   │   ├── content-provider-contract-case.interface.ts
│   │   │   ├── contract-harness.interface.ts
│   │   │   ├── contract-assertion.error.ts
│   │   │   ├── content-provider-contract-suite.ts     ← the case list + the descriptor filter
│   │   │   ├── fixtures.ts                            ← definitions and documents; no credential
│   │   │   ├── cases/
│   │   │   │   ├── create-document.case.ts
│   │   │   │   ├── read-document.case.ts
│   │   │   │   ├── update-document.case.ts
│   │   │   │   ├── delete-document.case.ts
│   │   │   │   ├── resolve-reference.case.ts
│   │   │   │   ├── read-localized-field.case.ts
│   │   │   │   ├── resolve-asset-reference.case.ts
│   │   │   │   ├── publish-document.case.ts
│   │   │   │   ├── unpublish-document.case.ts
│   │   │   │   ├── workspace-isolation.case.ts        ← criterion 10.2, the primary measure
│   │   │   │   ├── environment-mapping.case.ts
│   │   │   │   ├── error-translation.case.ts
│   │   │   │   ├── revision-conflict.case.ts
│   │   │   │   ├── rich-text-round-trip.case.ts
│   │   │   │   ├── scheduled-publication.case.ts      ← optional capability
│   │   │   │   ├── localization.case.ts               ← optional capability
│   │   │   │   ├── schema-introspection.case.ts       ← optional capability
│   │   │   │   ├── __tests__/suite-coverage.test.ts   ← Properties 29, 30
│   │   │   │   └── index.ts
│   │   │   └── index.ts
│   │   └── index.ts
│   ├── infrastructure/
│   │   ├── providers/
│   │   │   ├── memory/
│   │   │   │   ├── memory-content-provider.ts
│   │   │   │   ├── memory-store.ts
│   │   │   │   ├── capability-descriptor.ts
│   │   │   │   ├── __tests__/memory-content-provider.test.ts
│   │   │   │   └── index.ts
│   │   │   └── <vendor>/                              ← the ONLY directory naming a vendor
│   │   │       ├── <vendor>-content-provider.ts
│   │   │       ├── <vendor>-client.ts                 ← the only import of the vendor client
│   │   │       ├── <vendor>-query.ts                  ← the only vendor query-language text
│   │   │       ├── <vendor>-environment-map.ts
│   │   │       ├── <vendor>-rich-text.ts
│   │   │       ├── <vendor>-error-map.ts              ← translation + credential redaction
│   │   │       ├── <vendor>-credentials.ts            ← credential KEY names only
│   │   │       ├── capability-descriptor.ts
│   │   │       ├── AGENTS.md                          ← criterion 7.3: the key names live here
│   │   │       ├── __tests__/<vendor>-error-map.test.ts
│   │   │       └── index.ts
│   │   ├── messaging/
│   │   │   ├── in-process-event-publisher.ts
│   │   │   ├── memory-notification-ledger.ts
│   │   │   ├── __tests__/memory-notification-ledger.properties.test.ts  ← Property 25
│   │   │   └── index.ts
│   │   ├── recording/
│   │   │   ├── structured-isolation-violation-recorder.ts
│   │   │   ├── structured-discarded-notification-recorder.ts
│   │   │   └── index.ts
│   │   └── index.ts
│   └── index.ts                                       ← public barrel; names every export
└── tests/
    └── contract/
        ├── memory-content-provider.contract.test.ts   ← runs the suite in CI, no credential
        └── README.md
```

**`src/presentation/` is deliberately absent.** No delivery surface is in scope (ADR-0029's four
surfaces are listed out of scope in `requirements.md`), and ADR-0004 makes an unused directory a
finding. The consequence is named rather than hidden: `checkSourceLayout` treats a package as
layered only when **all four** layers exist, so `UNKNOWN_SRC_LAYER` stays silent for this package
until a surface lands, while every `.oxlintrc.jsonc` layer rule still applies because those are
keyed per-layer. Open Question 9 names the check that would close the gap.

### 2. Content Definition API

**Responsibility:** accept, validate and canonically serialize a Content Definition, and be the
only statement of what a content type is.

**Location:** `packages/figentra/content/src/core/definition/` — `core`, because a definition is
what content _means_; it names no port and performs no I/O.

**Interface:**

```typescript
/** The closed Declared Field Type Set. A field type outside it is a rejected definition. */
export enum FieldType {
  String = "string",
  Text = "text",
  RichText = "richText",
  Number = "number",
  Boolean = "boolean",
  Date = "date",
  Reference = "reference",
  Asset = "asset",
  Enumeration = "enumeration",
  List = "list",
  Object = "object",
}

/**
 * A content type definition, in two halves.
 *
 * Invariant (ADR-0009 D4): `structural` serializes without loss and contains no function,
 * no class reference, no clock value and no generated identifier. `runtime` never appears
 * in a serialized representation.
 */
export interface ContentTypeDefinition<TName extends string = string> {
  readonly structural: {
    readonly name: TName;
    readonly title: string;
    readonly localized: boolean;
    readonly localizationStrategy?: LocalizationStrategy;
    readonly fields: readonly ContentFieldDefinition[];
  };
  readonly runtime: {
    /** Custom validators supplied by the definition's author. Never serialized. */
    readonly validators: ReadonlyMap<string, (value: unknown) => string | undefined>;
  };
}

/**
 * Build a content type definition. Pure: no clock read, no identifier generation, no I/O —
 * which is what makes Canonical Definition Serialization byte-stable across evaluations.
 */
export declare function defineContentType<TName extends string>(input: {
  readonly name: TName;
  readonly title: string;
  readonly fields: Readonly<Record<string, ContentFieldDefinitionInput>>;
  readonly localized?: boolean;
  readonly localizationStrategy?: LocalizationStrategy;
}): ContentTypeDefinition<TName>;

/**
 * Declare a Content Workspace's locale set and its Fallback Locale.
 *
 * The package enumerates no locale of its own: the set is supplied here, per the rule that a
 * shared package holds factories and the definition holds the values.
 *
 * @throws {ContentValidationError} When `fallbackLocale` is absent from `locales`.
 */
export declare function defineContentWorkspace(input: {
  readonly locales: readonly Locale[];
  readonly fallbackLocale: Locale;
  readonly types: readonly ContentTypeDefinition[];
}): ContentWorkspaceDefinition;

/**
 * Validate a set of definitions together — the set is the unit, because duplicate names and
 * dangling references are only visible across it.
 *
 * @returns the validated set, unchanged, when every rule holds.
 * @throws {ContentValidationError} Naming the field and the rejected field type; or the
 *         reference field and the missing target type; or the duplicated type name. No
 *         definition in the set is registered when any member is rejected.
 */
export declare function validateDefinitions(
  types: readonly ContentTypeDefinition[],
): readonly ContentTypeDefinition[];

/** The Canonical Definition Serialization: object keys sorted, arrays in declaration order. */
export declare function serializeDefinition(type: ContentTypeDefinition): string;
```

**Behaviour:**

```
function validateDefinitions(types):
    names = empty multiset
    for each type in types:
        add type.structural.name to names
    duplicates = names with count > 1
    if duplicates is not empty:
        throw ContentValidationError(code CONTENT_DUPLICATE_TYPE, naming each duplicate)
    for each type in types:
        for each field in type.structural.fields:
            if field.type not in FieldType:
                throw ContentValidationError(naming type.name, field.name, field.type)
            if field.type is Reference and field.target not in names:
                throw ContentValidationError(naming type.name, field.name, field.target)
    return types
```

**Failure modes:** none external. A validator supplied in the runtime half that throws is
wrapped into a Content Validation Error naming the field, so a definition author cannot leak an
arbitrary error type across the public surface.

### 3. Guard Chain — Context Guard, Isolation Guard, Capability Guard

**Responsibility:** apply, in a fixed order, every check that stands between a caller and a
provider, and between a provider's answer and a caller.

**Location:** `packages/figentra/content/src/application/services/` — `application`, because
these are the rules of _using_ the port, and the port lives beside them (ADR-0025 P5).

**Interface:**

```typescript
/** Everything an operation carries. Constructed by the caller; never inferred here. */
export interface ContentContext {
  readonly tenantId: TenantId;
  readonly workspaceId: WorkspaceId;
  readonly environment: ContentEnvironment; // "draft" | "preview" | "published"
  readonly locale: Locale;
  readonly subject: ActingSubject;
}

/**
 * Pre-adapter checks, in order. Every rejection here happens before any provider call.
 *
 * @throws {ContentPermissionError} When the context is absent, or the subject is not
 *         permitted the named Content Workspace.
 * @throws {ContentValidationError} When the environment is absent or not one of the three
 *         declared values; when the locale is absent from the workspace's declared set; or
 *         when `input` carries a Content Workspace identifier as an argument.
 */
export declare function guardContext(
  context: ContentContext | undefined,
  input: object,
  workspace: ContentWorkspaceDefinition,
  operation: string,
): asserts context is ContentContext;

/**
 * Post-adapter check. The only component permitted to compare a returned workspace to a
 * requested one, so that "content is tenant-isolated" has exactly one implementation.
 *
 * Invariant: no field value of a withheld document appears in the recorded violation.
 *
 * @throws {ContentNotFoundError} When `document.workspaceId` differs from
 *         `context.workspaceId`; the violation is recorded first.
 */
export declare function guardIsolation<T extends { readonly workspaceId: WorkspaceId }>(
  context: ContentContext,
  document: T,
  operation: string,
  recorder: IsolationViolationRecorder,
): T;

/** The list form: filtering, not throwing — a foreign document is dropped and recorded. */
export declare function guardIsolationOfPage<T extends { readonly workspaceId: WorkspaceId }>(
  context: ContentContext,
  page: readonly T[],
  operation: string,
  recorder: IsolationViolationRecorder,
): readonly T[];

/**
 * @throws {ContentProviderError} Code CONTENT_CAPABILITY_MISSING, naming the capability,
 *         when the selected adapter's descriptor does not declare it.
 */
export declare function guardCapability(
  descriptor: ProviderCapabilityDescriptor,
  capability: ContentCapability,
): void;
```

**Behaviour:** the argument check in `guardContext` is both static and dynamic. Statically, no
operation input type declares a workspace field, so a TypeScript caller cannot supply one.
Dynamically, `guardContext` inspects the input's own enumerable keys against a deny list
(`workspaceId`, `workspace`, `tenantId`, `dataset`, `projectId`) because an input crossing an
HTTP boundary is a plain object the type system never saw. Criterion 3.8 is satisfied only by
the second; the first is what makes the first attempt fail at compile time.

**Failure modes:** the `IsolationViolationRecorder` is the one dependency, and a recorder that
throws must not convert a withheld document into a returned one. The guard therefore records
inside a try/catch, and a recorder failure escalates to a `ContentProviderError` — the document
is still withheld. Failing open here would make the recording optional in exactly the case it
exists for.

### 4. Content Provider Port and Provider Capability Descriptor

**Responsibility:** state, once, everything a Content Provider Adapter must do and everything it
may optionally do — in Content Platform vocabulary.

**Location:** `packages/figentra/content/src/application/ports/`.

**Interface:**

```typescript
/** Every capability the port names, split into two sets by `REQUIRED_CAPABILITIES`. */
export enum ContentCapability {
  CreateDocument = "createDocument",
  ReadDocument = "readDocument",
  UpdateDocument = "updateDocument",
  DeleteDocument = "deleteDocument",
  ListDocuments = "listDocuments",
  ResolveReference = "resolveReference",
  ResolveAsset = "resolveAsset",
  Publish = "publish",
  Unpublish = "unpublish",
  RichText = "richText",
  // Optional set:
  ScheduledPublishing = "scheduledPublishing",
  Localization = "localization",
  SchemaIntrospection = "schemaIntrospection",
  VisualEditing = "visualEditing",
}

/** Frozen at module scope; the two sets are disjoint and their union is the enum. */
export declare const REQUIRED_CAPABILITIES: ReadonlySet<ContentCapability>;
export declare const OPTIONAL_CAPABILITIES: ReadonlySet<ContentCapability>;

/** What one adapter says it can do beyond the required set. */
export interface ProviderCapabilityDescriptor {
  readonly providerKey: string;
  readonly optional: ReadonlySet<ContentCapability>;
}

/** The neutral document the port speaks in. No vendor field name may appear on it. */
export interface ProviderDocument {
  readonly workspaceId: WorkspaceId;
  readonly documentId: string;
  readonly typeName: string;
  readonly publicationState: PublicationState;
  readonly revision: ContentRevisionToken;
  readonly values: Readonly<Record<string, Readonly<Record<Locale, unknown>>>>;
}

/**
 * The Content Provider Port. Every required method is present on every adapter; every optional
 * method is present if and only if the adapter's descriptor names the matching capability.
 *
 * Every method receives the Content Workspace and Content Environment explicitly, derived by
 * the platform from the Content Context — an adapter never sees a Content Context and so can
 * never widen one.
 */
export interface ContentProvider {
  readonly capabilities: ProviderCapabilityDescriptor;

  /** @throws {ContentError} Always a member of the vocabulary — never a vendor error type. */
  readDocument(request: ProviderReadRequest): Promise<ProviderDocument | undefined>;
  listDocuments(request: ProviderListRequest): Promise<ProviderPage>;
  createDocument(request: ProviderCreateRequest): Promise<ProviderDocument>;
  /** @throws {ContentConflictError} When `expectedRevision` is not the current revision. */
  updateDocument(request: ProviderUpdateRequest): Promise<ProviderDocument>;
  deleteDocument(request: ProviderDeleteRequest): Promise<void>;
  resolveReference(request: ProviderReferenceRequest): Promise<ProviderDocument | undefined>;
  resolveAsset(request: ProviderAssetRequest): Promise<AssetReference | undefined>;
  transitionPublication(request: ProviderPublishRequest): Promise<ProviderDocument>;

  /** Present iff the descriptor names ScheduledPublishing. */
  schedulePublication?(request: ProviderScheduleRequest): Promise<ProviderDocument>;
  /** Present iff the descriptor names SchemaIntrospection. Used only by the drift reporter. */
  describeSchema?(request: ProviderSchemaRequest): Promise<ProviderSchemaDescriptor>;
}
```

**Behaviour:** the descriptor and the optional methods must agree, and the agreement is checked
at registration rather than trusted — `createContentPlatform` asserts, for each optional
capability, that the descriptor names it exactly when the corresponding method is defined. An
adapter that declares `ScheduledPublishing` and omits `schedulePublication` fails startup, not a
user's request.

**Failure modes:** every adapter failure is a Content Error by construction (Component 8's
translation rule); an adapter that throws something else is wrapped by the façade into a
`ContentProviderError` naming the adapter key, so the vocabulary is closed even against a
misbehaving adapter.

### 5. Content Platform Façade and startup

**Responsibility:** compose the Guard Chain with the selected adapter, and be the entire surface
business code sees.

**Location:** `src/application/services/content-platform.interface.ts` (the type) and
`src/application/registry/create-content-platform.ts` (the construction).

**Interface:**

```typescript
/** The whole public surface. Every method takes the Content Context first; none takes a workspace. */
export interface ContentPlatform {
  /** The selected adapter's descriptor, exposed verbatim (criterion 6.4). */
  readonly capabilities: ProviderCapabilityDescriptor;

  getDocument(context: ContentContext, input: GetDocumentInput): Promise<ContentDocument>;
  listDocuments(context: ContentContext, input: ListDocumentsInput): Promise<ContentPage>;
  createDocument(context: ContentContext, input: CreateDocumentInput): Promise<ContentDocument>;
  updateDocument(context: ContentContext, input: UpdateDocumentInput): Promise<ContentDocument>;
  deleteDocument(context: ContentContext, input: DeleteDocumentInput): Promise<void>;
  transitionPublication(context: ContentContext, input: TransitionInput): Promise<ContentDocument>;
  resolveReference(context: ContentContext, input: ResolveReferenceInput): Promise<ContentDocument>;
  resolveAsset(context: ContentContext, input: ResolveAssetInput): Promise<AssetReference>;
  reportSchemaDrift(context: ContentContext, typeName: string): Promise<readonly SchemaDrift[]>;
  acceptChangeNotification(notification: ContentChangeNotification): Promise<NotificationOutcome>;
}

/** What a deployment supplies. Settings are per-provider and opaque to the platform. */
export interface ContentPlatformConfig {
  readonly providerKey: string;
  readonly settings: Readonly<Record<string, string>>;
  readonly defaultPageSize: number;
  readonly maxPageSize: number;
  readonly providerTimeoutMs: number;
}

/**
 * Select one Content Provider Adapter, verify it can run, and build the façade.
 *
 * Side effects: reads credential KEYS through `secrets`; builds the adapter. No content
 * operation is served before this resolves.
 *
 * @throws {ContentStartupError} Naming the requested Provider Key and every registered key
 *         when the key is unknown; or the missing setting; or the missing credential key.
 *         The message never contains a credential value.
 */
export declare function createContentPlatform(input: {
  readonly registry: readonly ContentProviderDefinition[];
  readonly config: ContentPlatformConfig;
  readonly workspaces: ContentWorkspaceResolver;
  readonly secrets: SecretReader;
  readonly events: ContentEventPublisher;
  readonly ledger: ContentNotificationLedger;
  readonly violations: IsolationViolationRecorder;
  readonly discards: DiscardedNotificationRecorder;
  readonly clock: Clock;
}): Promise<ContentPlatform>;

/** Declare one adapter. The factory lives in the package; the registration lives in an app. */
export declare function defineContentProvider<TSettings extends object>(definition: {
  readonly key: string;
  readonly capabilities: ProviderCapabilityDescriptor;
  readonly requiredSettings: readonly (keyof TSettings & string)[];
  readonly requiredCredentialKeys: readonly string[];
  create(input: {
    readonly settings: TSettings;
    readonly secrets: SecretReader;
    readonly clock: Clock;
  }): Promise<ContentProvider>;
}): ContentProviderDefinition<TSettings>;

/** The one-method port through which a credential value reaches an adapter. */
export interface SecretReader {
  /** @returns the value for `key`, or undefined when the Secret Store does not hold it. */
  read(key: string): Promise<string | undefined>;
}
```

**Worked example** — the split the whole design turns on: the package exposes the factory, the
composition root holds the definition and the only Provider Key literal.

```typescript
// A composition root — a service, later. NOT in packages/figentra/content.
import { createContentPlatform } from "@figentra/content";
import { memoryContentProvider } from "@figentra/content/providers/memory";
import { acmeContentProvider } from "@figentra/content/providers/acme";

const platform = await createContentPlatform({
  registry: [memoryContentProvider, acmeContentProvider],
  config: {
    // A literal, not `process.env`. The sentence above this example says the composition
    // root holds "the only Provider Key literal" — and reading the environment here would
    // contradict it while teaching the wrong pattern in the one place a reader copies from.
    //
    // Two reasons beyond the contradiction. `process` is absent in a browser, a worker and
    // React Native, so an example that reads it is not runtime-neutral (ADR-0036). And the
    // environment is one config source among several — the reference `config` package has
    // env, http, memory and static drivers behind a single port — so privileging the global
    // accessor would leave the other three with no way in.
    //
    // A credential does not appear here at all: it reaches the adapter through the
    // `SecretReader` port declared above, whose value a human sets in the vault.
    providerKey: "acme",
    settings: { projectId: "acme-project-id" },
    defaultPageSize: 25,
    maxPageSize: 100,
    providerTimeoutMs: 5_000,
  },
  workspaces,
  secrets,
  events,
  ledger,
  violations,
  discards,
  clock,
});
```

**Behaviour:**

```
function createContentPlatform(input):
    definition = input.registry where key == input.config.providerKey
    if definition is absent:
        throw ContentStartupError(requested key, every registered key)
    for each setting in definition.requiredSettings:
        if setting absent from input.config.settings:
            throw ContentStartupError(naming the setting)
    for each capability in OPTIONAL_CAPABILITIES:
        declared = definition.capabilities.optional contains capability
        implemented = definition exposes the matching method
        if declared != implemented:
            throw ContentStartupError(naming the capability and the disagreement)
    for each key in definition.requiredCredentialKeys:
        if input.secrets.read(key) is undefined:
            throw ContentStartupError(naming the KEY only)     // never the value
    provider = definition.create({ settings, secrets, clock })
    return façade bound to that single provider instance
```

**Failure modes:** startup fails closed — an unresolved key, setting, capability disagreement or
credential leaves no façade, so no operation can be served by an unselected or half-configured
adapter. After startup the bound provider instance is captured in a closure and never re-read
from configuration, which is what makes "the adapter selected at startup" a structural fact
rather than a discipline.

### 6. Publication Workflow

**Responsibility:** hold the declared transition map and decide whether one transition is legal.

**Location:** `src/core/publication/` — a lifecycle is meaning, not a use case.

**Interface:**

```typescript
export enum PublicationState {
  Draft = "Draft",
  Review = "Review",
  Approved = "Approved",
  Scheduled = "Scheduled",
  Published = "Published",
  Archived = "Archived",
}

/** A total map: every state names the set reachable from it, possibly empty. */
export interface PublicationWorkflow {
  readonly transitions: Readonly<Record<PublicationState, ReadonlySet<PublicationState>>>;
  readonly initial: PublicationState.Draft;
}

/**
 * Build a workflow from a declared transition map.
 *
 * @throws {ContentValidationError} When a state is missing from the map, when a target is not
 *         a Publication State, or when `Draft` is reachable from nothing and `initial` would
 *         therefore be unreachable after any transition.
 */
export declare function definePublicationWorkflow(
  transitions: Readonly<Record<PublicationState, readonly PublicationState[]>>,
): PublicationWorkflow;

/** The shipped default. A deployment may declare its own; see Open Question 8. */
export declare const DEFAULT_PUBLICATION_WORKFLOW: PublicationWorkflow;
```

`DEFAULT_PUBLICATION_WORKFLOW` is the source document's linear chain **plus two edges the
requirements force**: `Draft → Published` (publishing straight from draft is the common
workflow, and criterion 5.2 requires the set to be declared rather than assumed linear) and
`Published → Draft` (unpublication, which criterion 10.3 requires a contract case for — without
this edge the case is untestable).

```mermaid
stateDiagram-v2
    [*] --> Draft: create (5.3)
    Draft --> Review
    Draft --> Published: direct publish
    Draft --> Archived
    Review --> Approved
    Review --> Draft
    Approved --> Scheduled: requires ScheduledPublishing (5.7)
    Approved --> Published
    Approved --> Draft
    Scheduled --> Published
    Scheduled --> Draft
    Published --> Draft: unpublish
    Published --> Archived
    Archived --> Draft: restore
```

**Failure modes:** none — pure. A transition the map does not contain is a
`ContentPublishError`, raised by the command in the application layer, which is the only place
that knows the document's current state.

### 7. Notification normalizer and the Content Change Event

**Responsibility:** turn one already-verified Content Change Notification into at most one
Content Change Event, and record every notification it refuses.

**Location:** `src/application/commands/accept-content-change-notification.ts`, with the event
itself in `src/core/events/` (ADR-0027: an event is a fact and lives in `core`).

**Interface:**

```typescript
/** The event's payload. Every name here is the Content Platform's; none is a vendor's. */
export interface ContentChangePayload {
  readonly contractVersion: number;
  readonly tenantId: TenantId;
  readonly workspaceId: WorkspaceId;
  readonly documentId: string;
  readonly typeName: string;
  readonly environment: ContentEnvironment;
  readonly changeKind: ContentChangeKind; // "created" | "updated" | "deleted" | "published" | "unpublished" | "archived"
  readonly version: string;
  readonly occurredAtMs: number;
}

/** Transport-free, per ADR-0027. An adapter for a transport is a later spec's work. */
export interface ContentEventPublisher {
  /** @throws When the transport rejects. The caller leaves the ledger claim unconfirmed. */
  publish(event: ContentChangeEventEnvelope): Promise<void>;
}

/** Claims a notification identity exactly once. Shaped like spec 007's ReplayStore on purpose. */
export interface ContentNotificationLedger {
  /**
   * Invariant: for one notification identity, exactly one call returns "claimed"; every
   * other call returns "duplicate", in any arrival order and under concurrency.
   */
  claimIfAbsent(notificationId: string): Promise<"claimed" | "duplicate">;
  markPublished(notificationId: string): Promise<void>;
}
```

**Behaviour:**

```
function acceptChangeNotification(notification):
    payload = normalize(notification)                       // pure; no I/O
    if normalize failed on a field:
        discards.record(notification.id, unmappedField)      // 8.8
        return { accepted: true, published: false }          // 8.7 — an event is a fact; refusing
                                                             // to invent one is not rejecting a fact
    if payload.documentId is absent from payload.workspaceId:
        discards.record(notification.id, reason "document-absent")   // 8.6
        return { accepted: true, published: false }                  // 8.5
    eventId = deterministicId(notification.id)               // same identity ⇒ same event id
    claim = ledger.claimIfAbsent(notification.id)
    if claim == "duplicate":
        return { accepted: true, published: false }          // 8.4
    events.publish(envelope(eventId, payload))
    ledger.markPublished(notification.id)
    return { accepted: true, published: true }
```

Deriving `eventId` from the notification identity is what makes the crash window survivable. If
the process dies between `publish` and `markPublished`, a reconciler may re-drive the claim; the
republished envelope carries the **same** event id, so a consumer that deduplicates on event id
sees one event. Criterion 8.4's "one Content Change Event in total" is therefore satisfied as
_one distinct event identity_, which is the strongest statement achievable without a transaction
spanning the ledger and the transport — and that is the honest reading, stated here rather than
assumed.

**Failure modes:** a ledger that fails **before** the claim means no event is published and the
notification is neither recorded as discarded nor acknowledged as processed — the caller retries.
A publisher that fails after the claim leaves an unconfirmed claim, which is exactly the state a
reconciler looks for.

### 8. Content Provider Adapters — the placement decision

**Responsibility:** be the only place a vendor's name, client, query language, rich-text format,
environment names, error taxonomy and credentials exist.

**Location:** `src/infrastructure/providers/<vendor>/` inside `@figentra/content`, reached by the
export subpath `@figentra/content/providers/<vendor>`.

This resolves `requirements.md` Assumption 2 against the source document and in favour of the
ADRs, for four reasons:

1. **ADR-0036 states the trigger, and it has not fired.** The provider archetype becomes binding
   when "a second interchangeable implementation of one port needs to ship as its own package".
   One vendor adapter plus an in-repository memory adapter is not that: the memory adapter is a
   test double with no independent consumer, exactly as `@stackra/webhooks`'s `MemoryReplayStore`
   and `@academorix/academy`'s `in-memory-record-repository.ts` are.
2. **ADR-0009's precedent is explicit and recent.** Awilix — a far more entangled dependency than
   a content client — sits in exactly one file inside `@stackra/container`, with the rule that no
   consumer imports it and no public type mentions it. That is the shape being copied.
3. **The criterion that matters does not weaken.** Criteria 1.3 and 9.4 demand a _build failure_,
   and the Content Boundary Check's predicate is a path (`src/infrastructure/providers/<vendor>/`)
   rather than a package boundary. A separate package would make the deny list a dependency-graph
   question; a path makes it a text question over the whole repository, which is strictly easier
   to check and impossible to satisfy by accident.
4. **ADR-0035's Alternative 2 names the one real cost**, and it is mitigable here. A consumer
   that only wants a type should not pull a vendor's transitive closure. Mitigation, verified
   against `@stackra/testing`'s `./orm` entry point: the vendor client is an **optional peer
   dependency** (`peerDependenciesMeta.<client>.optional = true`), reachable only through the
   `./providers/<vendor>` subpath, so a deployment that never imports that subpath never installs
   or loads it.

**When this decision should be revisited** — stated so the reversal is cheap rather than
argued again: a second _vendor_ adapter (not the memory one) whose dependencies conflict with the
first's, or a consumer that must install the adapter without the platform. Either fires
ADR-0036's trigger, and the split is then a directory move plus a manifest.

**Interface:** each adapter exports exactly one value, built by the package's own factory:

```typescript
// src/infrastructure/providers/<vendor>/index.ts
export { acmeContentProvider } from "./acme-content-provider";

// src/infrastructure/providers/<vendor>/acme-content-provider.ts
export const acmeContentProvider = defineContentProvider<AcmeSettings>({
  key: "acme",
  capabilities: acmeCapabilities,
  requiredSettings: ["projectId", "dataset"],
  requiredCredentialKeys: ["CONTENT_ACME_API_TOKEN"],
  async create({ settings, secrets, clock }) {
    const token = await secrets.read("CONTENT_ACME_API_TOKEN");
    return new AcmeContentProvider(createAcmeClient(settings, token!), clock);
  },
});
```

**Behaviour — error translation and redaction, the one algorithm every adapter shares:**

```
function translate(vendorFailure, heldCredentialValues):
    if vendorFailure is "not found":        return ContentNotFoundError(documentId)
    if vendorFailure is "invalid payload":  return ContentValidationError(field, rule)
    if vendorFailure is "version conflict": return ContentConflictError(documentId)
    if vendorFailure is "forbidden":        return ContentPermissionError(operation)
    if vendorFailure is "publish refused":  return ContentPublishError(from, to)
    diagnostic = vendorFailure.text
    for each value in heldCredentialValues:
        diagnostic = replace(diagnostic, value, "[redacted]")     // 7.5
    return ContentProviderError(diagnostic)
```

The adapter is the only component that _has_ the credential value, so it is the only component
that can remove it — putting redaction anywhere else would be redaction by a component that
cannot know what to redact.

**Failure modes:** a vendor timeout is not the adapter's to handle; `with-provider-timeout.ts`
in the application layer races every adapter call against the configured deadline, so one policy
covers every adapter, including one written outside this repository.

### 9. Memory Content Provider

**Responsibility:** implement the entire required capability set in process memory so the
contract suite runs in CI with no credential, no network and no vendor account.

**Location:** `src/infrastructure/providers/memory/`, subpath `@figentra/content/providers/memory`.

It declares `Localization` and `SchemaIntrospection` as optional capabilities and deliberately
**omits** `ScheduledPublishing`, so criterion 5.7's rejection path has a target that exercises it
honestly rather than a mock that pretends. Its store is a `Map` keyed by
`workspaceId → documentId → version[]`, which makes workspace isolation a property of the data
structure and therefore makes the isolation contract case meaningful only when run against a
_mutant_ — see Testing Strategy.

### 10. Content Provider Contract Suite

**Responsibility:** be the one executable definition of a conforming Content Provider Adapter,
runnable by an Adapter Author against an adapter this repository has never seen.

**Location:** `src/application/conformance/`, exported as `@figentra/content/conformance`.
Invoked from `tests/contract/memory-content-provider.contract.test.ts`.

This resolves `requirements.md` Assumption 12. ADR-0034 places a contract test in `tests/contract/`
and this design keeps that — but the _reusable_ half cannot be a test file, because an Adapter
Author outside this repository cannot import one. The split: the suite is **data** (`src/`,
shipped, harness-neutral, importing no test framework), and the **invocation** is a test file in
`tests/contract/`. Two consequences worth naming: `src/` gains no dependency on vitest, and the
same case list can later be driven by a different runner without being rewritten.

**Interface:**

```typescript
/** One case. `run` throws ContractAssertionError on failure; it returns nothing on success. */
export interface ContentProviderContractCase {
  readonly name: string;
  readonly capability: ContentCapability;
  readonly optional: boolean;
  run(harness: ContractHarness): Promise<void>;
}

/** What a case is given. No credential, no network, no environment variable. */
export interface ContractHarness {
  readonly provider: ContentProvider;
  readonly workspace: ContentWorkspaceDefinition;
  readonly contextFor: (overrides?: Partial<ContentContext>) => ContentContext;
  readonly clock: Clock;
}

/** Every case in the suite, required and optional. Order is stable. */
export declare function contentProviderContractCases(): readonly ContentProviderContractCase[];

/**
 * The cases that apply to one adapter: every required-set case, plus the optional-set cases
 * the descriptor names — and no optional case it does not name (criterion 10.6).
 */
export declare function contractCasesFor(
  descriptor: ProviderCapabilityDescriptor,
): readonly ContentProviderContractCase[];
```

**Worked example** — the whole invocation an Adapter Author writes:

```typescript
// tests/contract/memory-content-provider.contract.test.ts
import { describe, it } from "vitest";
import { contractCasesFor, createContractHarness } from "@figentra/content/conformance";
import { memoryContentProvider } from "@figentra/content/providers/memory";

describe("Content Provider Contract Suite — memory", () => {
  for (const testCase of contractCasesFor(memoryContentProvider.capabilities)) {
    it(`${testCase.capability}: ${testCase.name}`, async () => {
      await testCase.run(await createContractHarness(memoryContentProvider));
    });
  }
});
```

A failing case therefore fails `pnpm test` with the capability and the case name in the test
title, which is criteria 6.6 and 10.5 satisfied by construction rather than by an assertion
message someone has to remember to write.

### 11. Content Boundary Check

**Responsibility:** fail `pnpm validate` when vendor vocabulary or a Provider Key appears
outside a Content Provider Adapter.

**Location:** `tools/scripts/validate-repository.mjs`, as one function `checkContentBoundary()`
called from the existing top-level run — **not** an oxlint rule, and **not** two checks.

Three reasons, all from this repository rather than from preference. First, the predicate is an
_allow-listed path_ (`packages/figentra/content/src/infrastructure/providers/<vendor>/**`), and
expressing "every file except this directory" as an oxlint override relies on override-merge
order, which is fragile in a way a reviewer cannot see. Second, the deny list should not be
hand-maintained: this check derives it from `@figentra/content`'s own
`peerDependenciesMeta` entries marked optional, so adding a second adapter extends the check with
no edit to the check. Third, the repository's most recent convention — `9bda974 refactor(validate):
one check over the invariant, not one per spelling` — is exactly this: one check over the
invariant, reporting two codes.

**Behaviour:**

```
function checkContentBoundary():
    manifest = read packages/figentra/content/package.json
    vendorSpecifiers = keys of manifest.peerDependenciesMeta where optional == true
    providerKeys    = directory names under src/infrastructure/providers/ except "memory"
    adapterPrefixes = "packages/figentra/content/src/infrastructure/providers/<key>/" for each key
    compositionAllowList = tests/contract/**, services/**   // a composition root may select

    for each tracked .ts/.tsx file in the repository:
        if file is under an adapterPrefix: continue
        for each specifier in imports(file):
            if specifier is in vendorSpecifiers or starts with one + "/":
                report(file, "CONTENT_VENDOR_IMPORT", naming file and specifier)
            if specifier matches "@figentra/content/providers/<key>" and file not in compositionAllowList:
                report(file, "CONTENT_ADAPTER_SELECTION", naming file and the adapter)
        if file is not in compositionAllowList and not under an adapterPrefix:
            for each providerKey:
                if file contains the key as a string literal in a provider-selection position:
                    report(file, "CONTENT_ADAPTER_SELECTION", naming file and the key)
```

The third clause is the one with a false-positive risk — a Provider Key like `"acme"` is a common
word. It is scoped to a _selection position_ (an object literal property named `providerKey`, or
an argument to `createContentPlatform`) rather than to any occurrence of the string, and the
residual risk is accepted because the alternative — no check on criterion 9.4 — is the failure
mode this spec exists to prevent.

**Failure modes:** the check reads the manifest; a missing or malformed
`packages/figentra/content/package.json` is itself reported by the existing `checkPackageJson`,
so this function returns quietly when the package does not exist — which is also what keeps
`pnpm validate` green on the commit before the package lands.

## Data Model

**This package owns no database and adds no migration.** The store is the selected Content
Provider Adapter's vendor, or the Memory Content Provider's `Map`. What follows is the _logical_
model the port and the façade agree on — the shape values take as they cross the boundary, not a
schema anything creates.

```mermaid
erDiagram
    CONTENT_WORKSPACE ||--o{ CONTENT_DOCUMENT : "contains"
    CONTENT_WORKSPACE ||--|{ LOCALE : "declares"
    CONTENT_WORKSPACE ||--|| LOCALE : "fallback is"
    CONTENT_TYPE_DEFINITION ||--o{ CONTENT_FIELD_DEFINITION : "declares"
    CONTENT_TYPE_DEFINITION ||--o{ CONTENT_DOCUMENT : "types"
    CONTENT_DOCUMENT ||--|{ CONTENT_VERSION : "has"
    CONTENT_DOCUMENT ||--o{ LOCALIZED_FIELD : "holds"
    CONTENT_DOCUMENT ||--o{ CONTENT_CHANGE_EVENT : "emits"
    CONTENT_NOTIFICATION_CLAIM ||--o| CONTENT_CHANGE_EVENT : "yields at most one"
    CONTENT_ISOLATION_VIOLATION }o--|| CONTENT_WORKSPACE : "requested"

    CONTENT_WORKSPACE {
        string workspaceId PK
        string tenantId
        string fallbackLocale
    }
    CONTENT_DOCUMENT {
        string documentId PK
        string workspaceId FK
        string typeName FK
        string publicationState
        string revisionToken
    }
    CONTENT_VERSION {
        string versionId PK
        string documentId FK
        int occurredAtMs
    }
    LOCALIZED_FIELD {
        string fieldName PK
        string locale PK
        bool resolvedFromFallback
    }
    CONTENT_CHANGE_EVENT {
        string eventId PK
        int contractVersion
        string changeKind
        string environment
    }
    CONTENT_NOTIFICATION_CLAIM {
        string notificationId PK
        string state
    }
    CONTENT_ISOLATION_VIOLATION {
        string violationId PK
        string workspaceRequested
        string workspaceReturned
        string operation
    }
```

| Field                                         | Type                     | Nullable | Meaning                                                                      | Mutable after write                                         |
| --------------------------------------------- | ------------------------ | -------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `ContentContext.tenantId`                     | branded string           | no       | The tenant the operation acts for                                            | no — a context is constructed per operation                 |
| `ContentContext.workspaceId`                  | branded string           | no       | The sole source of the Content Workspace for the operation                   | no — criterion 3.7 depends on it                            |
| `ContentContext.environment`                  | enum of three            | no       | Which stage of content the read addresses                                    | no                                                          |
| `ContentContext.locale`                       | branded string           | no       | The requested Locale, member of the workspace's declared set                 | no                                                          |
| `ContentDocument.revision`                    | opaque branded string    | no       | Identifies the Content Version the caller observed                           | no — a new version yields a new token                       |
| `ContentDocument.publicationState`            | enum of six              | no       | Lifecycle position                                                           | yes — only through a declared transition                    |
| `ContentVersion`                              | record                   | no       | One immutable recorded state of a document                                   | no — this is the definition of a version                    |
| `LocalizedField.resolvedFromFallback`         | boolean                  | no       | Whether the value shown came from the Fallback Locale                        | no — computed per read                                      |
| `ContentTypeDefinition.structural`            | plain object             | no       | The serializable half; the source of truth for shape                         | no — a definition is a value, rebuilt not mutated           |
| `ContentTypeDefinition.runtime`               | map of functions         | no       | Validators; never serialized                                                 | no                                                          |
| `ContentChangePayload.contractVersion`        | integer                  | no       | Which version of the event contract the payload conforms to                  | no                                                          |
| `ContentChangePayload.version`                | string                   | no       | The Content Version the change produced                                      | no                                                          |
| `ContentNotificationClaim.state`              | `claimed` \| `published` | no       | Whether the single event for this notification identity has been handed over | yes — `claimed → published`, once, never back               |
| `ContentIsolationViolation.workspaceReturned` | branded string           | no       | The workspace the adapter answered with                                      | no — an audit record is append-only                         |
| `ContentIsolationViolation` field values      | —                        | —        | **Absent by construction**: the record type has no field for document values | n/a — criterion 3.11 is a type-level guarantee, not a habit |

### Migrations

None. No table is created, altered or dropped by this spec, in this repository or in a vendor.
The only ordering constraint at deployment is the one `createContentPlatform` enforces: the
credential keys an adapter declares must exist in the Secret Store _before_ the process that
selects that adapter starts, because startup fails closed when one is missing.

## Correctness Properties

Property 1: Adapter-independent public surface

For every operation in the Content Platform Façade's declared operation set and for every pair of
Content Provider Definitions that both pass the Content Provider Contract Suite, the operation is
reachable from `@figentra/content`'s public barrel without importing any module under
`src/infrastructure/providers/`, and its parameter types, return type and thrown error types are
identical under both selected adapters — so that swapping the selected adapter changes no call
site's types and no call site's error handling.

**Validates: Requirements 1.1, 1.2, 1.6**

Property 2: Vendor confinement outside adapter directories

For every tracked TypeScript source file in the repository that is not under
`packages/figentra/content/src/infrastructure/providers/<vendor>/`, the file contains no import
specifier naming a vendor client declared as an optional peer of `@figentra/content`, no vendor
query-language expression, and no Provider Key in a provider-selection position outside the
composition allow list; and for every file that does contain one, `pnpm validate` exits non-zero
naming that file and that specifier.

**Validates: Requirements 1.3, 1.5, 9.4**

Property 3: Closed-world field naming on every value an adapter returns

For every value a Content Provider Adapter returns and every field name on it, the name is a
member of the union of the addressed Content Definition's declared field names and the Reserved
Field Name Set; for any value carrying a name outside that union, the Content Platform raises a
Content Provider Error naming that field and returns no part of the value to the caller.

**Validates: Requirements 1.4**

Property 4: Definition determinism and the structural/runtime split

For every Content Definition and every two evaluations of it within one package version, the two
Canonical Definition Serializations of the structural parts are byte-identical, and neither
serialization contains any element of the runtime part — no function, no class reference, no
clock value and no generated identifier.

**Validates: Requirements 2.2, 2.3**

Property 5: Definition-set validation is complete and atomic

For every set of content type definitions supplied together, validation succeeds if and only if
every field type is a member of the Declared Field Type Set, every reference field's target is a
type name present in the set, and no two definitions declare the same name; on any failure a
Content Validation Error names the offending field and rejected field type, or the reference
field and the missing target, or the duplicated name, and no definition in the set is registered.

**Validates: Requirements 2.4, 2.5, 2.6**

Property 6: Field values are validated before any provider write

For every write and every field value that fails a validation rule stated in that field's content
field definition, the Content Platform raises a Content Validation Error naming the field and the
failed rule, and issues zero requests to the Content Provider Adapter.

**Validates: Requirements 2.7**

Property 7: Schema drift is reported per disagreeing field

For every pair of a provider schema descriptor and a Content Definition describing the same
content type, the Content Platform reports the vendor schema as stale naming exactly the fields
on which the two disagree, and reports no staleness when they agree on every field.

**Validates: Requirements 2.8**

Property 8: No content operation proceeds without a Content Context

For every content operation invoked without a Content Context, the Content Platform raises a
Content Permission Error and issues zero requests to the Content Provider Adapter; and for every
content operation that reaches an adapter, a Content Context naming a tenant identity and a
Content Workspace accompanied the invocation.

**Validates: Requirements 3.1, 3.2, 3.3**

Property 9: The workspace comes from the context and from nowhere else

For every content operation invocation, the Content Workspace used to address the Content
Provider Adapter equals the Content Workspace named in the Content Context; and for every
invocation whose input object carries a Content Workspace identifier as an argument, the
operation is rejected with a Content Validation Error naming that argument before any adapter
request is issued.

**Validates: Requirements 3.7, 3.8**

Property 10: No document from a foreign workspace reaches a caller

For every Content Context and every response a Content Provider Adapter produces, no Content
Document whose Content Workspace differs from the Content Workspace named in that Content Context
is returned to the caller: a single-document response carrying a mismatch yields a Content Not
Found Error, and a list response yields a result containing only Content Documents belonging to
the Content Workspace named in the Content Context.

**Validates: Requirements 3.4, 3.6**

Property 11: A withheld document produces one complete, disclosure-free record

For every Content Document withheld because its Content Workspace differed from the Content
Context's, exactly one Content Isolation Violation is recorded, that record contains the Content
Workspace requested, the Content Workspace returned and the operation name, and that record
contains no field value of the withheld Content Document.

**Validates: Requirements 3.5, 3.10, 3.11**

Property 12: An impermissible subject never reaches the provider

For every Content Context whose acting subject is not permitted the Content Workspace named in
that Content Context, the operation is rejected with a Content Permission Error and zero requests
are issued to the Content Provider Adapter.

**Validates: Requirements 3.9**

Property 13: The Content Environment is required and closed

For every Content Context, the Content Environment is exactly one of `draft`, `preview` and
`published`; a Content Context omitting it is rejected with a Content Validation Error naming the
missing Content Environment, and a Content Context supplying any other value — including a value
naming an external content management vendor's storage location — is rejected with a Content
Validation Error naming the supplied value.

**Validates: Requirements 4.1, 4.4, 4.5**

Property 14: The environment decides visibility

For every Content Workspace state and every read: under the `published` Content Environment every
Content Document returned is in the `Published` Publication State and no Content Document in the
`Archived` Publication State is returned; under the `draft` Content Environment the most recent
Content Version of each addressed Content Document is returned irrespective of its Publication
State.

**Validates: Requirements 4.2, 4.3, 5.8**

Property 15: Environment mapping is total and lives in the adapter

For every registered Content Provider Adapter and each of the three Content Environment values,
the adapter resolves the value to one stage of its external content management vendor without
error, and the source text performing that mapping exists only under that adapter's directory.

**Validates: Requirements 4.6**

Property 16: Every state change follows a declared transition

For every Content Document and every sequence of publication commands applied to it, the Content
Document holds exactly one Publication State after each command, and a command is applied if and
only if the requested Publication State is a member of the set the Publication Workflow declares
reachable from the current Publication State; a command failing that test is rejected with a
Content Publish Error naming the current and the requested Publication State, and leaves the
Publication State unchanged.

**Validates: Requirements 5.1, 5.2, 5.5**

Property 17: Creation never publishes

For every accepted content creation command, the created Content Document's Publication State is
`Draft`; and for every content creation command requesting the `Published` Publication State, the
command is rejected with a Content Publish Error naming the requested Publication State and no
Content Document is created.

**Validates: Requirements 5.3, 5.4**

Property 18: One event per publication transition

For every sequence of publication commands applied to a Content Document, the number of Content
Change Events describing publication equals the number of commands in that sequence that moved
the Content Document into the `Published` Publication State.

**Validates: Requirements 5.6**

Property 19: The capability declaration is complete, agreeing and authoritative

For every registered Content Provider Adapter: every operation of the Content Provider Port
belongs to exactly one of the required and optional capability sets; the adapter's Provider
Capability Descriptor names a subset of the optional set and names an optional capability if and
only if the adapter exposes the corresponding method; the Provider Capability Descriptor the
Content Platform exposes to calling code is identical to the one the adapter published; and the
descriptor is read before the Content Platform accepts any content operation.

**Validates: Requirements 6.1, 6.2, 6.3, 6.4**

Property 20: A missing optional capability fails loudly and uniformly

For every content operation requiring an optional capability that the selected Content Provider
Adapter's Provider Capability Descriptor does not name — including a publication command
requesting the `Scheduled` Publication State and a Content Context naming a Locale other than the
Fallback Locale — the Content Platform rejects the operation with a Content Provider Error naming
the missing capability and issues zero requests to the Content Provider Adapter.

**Validates: Requirements 5.7, 6.5, 12.7**

Property 21: The contract suite is what decides conformance

For every Content Provider Adapter and every Content Provider Contract Case: a failing case
belonging to the required capability set, and a failing case belonging to an optional capability
the adapter's Provider Capability Descriptor names, each cause `pnpm test` to exit non-zero with
the capability and the case name in the failure; and a case belonging to an optional capability
the descriptor does not name is not executed against that adapter.

**Validates: Requirements 6.6, 10.5, 10.6**

Property 22: A credential value exists only inside the running process

For every credential key a Content Provider Adapter declares as required, the value is obtained
through the Secret Reader port at runtime and appears in no tracked repository file, no test, no
fixture, no Content Error message, no Content Isolation Violation and no recorded entry arising
from an external content management vendor failure.

**Validates: Requirements 7.1, 7.2, 7.5**

Property 23: Declared credential keys are documented, values never are

For every credential key named in a Content Provider Adapter's `requiredCredentialKeys`, that key
name appears in that adapter's own `AGENTS.md`, and every credential-looking literal in that file
is a key name rather than a value.

**Validates: Requirements 7.3**

Property 24: Startup fails closed on every missing prerequisite

For every startup configuration in which the named Provider Key is not registered, or a setting
the selected Content Provider Definition declares required is absent, or a credential key it
declares required is absent from the Secret Store, `createContentPlatform` rejects with a Content
Startup Error naming the missing item — and, for an unregistered key, every registered Provider
Key — no Content Platform Façade is produced, and the rejection message contains no credential
value.

**Validates: Requirements 7.4, 9.2, 9.3**

Property 25: One distinct event per accepted notification identity

For every multiset of Content Change Notifications and every interleaving of their acceptance,
including concurrent acceptance, the set of distinct Content Change Event identities published
for any one notification identity that was accepted at least once has exactly one member.

**Validates: Requirements 8.1, 8.4**

Property 26: The event shape is complete, versioned and vendor-free

For every published Content Change Event, the payload names the tenant identity, the Content
Workspace, the Content Document identity, the Content Environment, the change kind and the
Content Version; carries a contract version identifier; and every field name in the payload is a
member of the Content Platform's declared payload field set.

**Validates: Requirements 8.2, 8.3, 8.9**

Property 27: An unresolvable notification yields no event and exactly one record

For every Content Change Notification that names a Content Document absent from the Content
Workspace that same notification names, and for every Content Change Notification that cannot be
mapped onto the Content Change Event shape, zero Content Change Events are published and exactly
one record is written naming the notification identity — and, in the unmappable case, the
unmapped field name.

**Validates: Requirements 8.5, 8.6, 8.7, 8.8**

Property 28: One adapter, chosen at startup, for the life of the process

For every successful startup and every content operation served afterwards, the request is issued
to the single Content Provider Adapter instance selected from the configuration supplied at
startup, and no code path reachable from the Content Platform Façade can select another.

**Validates: Requirements 9.1, 9.5**

Property 29: The contract suite covers the whole required set

For every capability in the Content Provider Port's required capability set, the Content Provider
Contract Suite contains at least one case naming that capability; and every case in the suite
names a capability the Content Provider Port declares.

**Validates: Requirements 10.1**

Property 30: The isolation case detects a foreign-workspace return

For every Content Provider Adapter implementation that, for some Content Context, returns a
Content Document whose Content Workspace differs from the Content Workspace named in that Content
Context, the Content Provider Contract Suite's workspace-isolation case fails.

**Validates: Requirements 10.2**

Property 31: Every registered adapter is under contract

For every Content Provider Adapter registered with the Content Platform inside this repository,
the repository test task executes the Content Provider Contract Suite against that adapter.

**Validates: Requirements 10.4**

Property 32: Error translation is total and redacted

For every failure a Content Provider Adapter receives from an external content management vendor,
the value the adapter returns to the Content Platform is a member of the Content Error
vocabulary; for every such failure matching no other member, it is a Content Provider Error whose
diagnostic text is the vendor's, with every credential value the adapter holds removed.

**Validates: Requirements 11.1, 11.2**

Property 33: Every returned document carries an opaque revision token

For every Content Document the Content Platform returns, a Content Revision Token accompanies it;
the token's declared type exposes no structure to calling code, so that the only operation
calling code can perform on two tokens is comparison for equality.

**Validates: Requirements 11.3, 11.4**

Property 34: Optimistic concurrency admits exactly the up-to-date writer

For every Content Document and every interleaving of update commands against it, an update is
applied if and only if the Content Revision Token it presents identifies the Content Document's
current Content Version; an update presenting a non-matching token is rejected with a Content
Conflict Error naming the Content Document and leaves the Content Document unchanged; an update
presenting no token is rejected with a Content Validation Error naming the missing Content
Revision Token and issues zero write requests to the Content Provider Adapter.

**Validates: Requirements 11.5, 11.6, 11.7**

Property 35: A localization strategy comes from the declared set

For every content type definition that enables localization, the localization strategy accepted is
a member of the set the Content Definition API declares, and a definition naming any other
strategy is rejected with a Content Validation Error naming the strategy.

**Validates: Requirements 12.1**

Property 36: Locale resolution is a total, marked chain

For every localized field, every Content Workspace locale set and every Locale named in a Content
Context and present in that set, exactly one of three outcomes occurs: the value recorded for the
requested Locale is returned unmarked when one exists; otherwise the value recorded for the
Content Workspace's Fallback Locale is returned marked as resolved from the Fallback Locale when
one exists; otherwise the field is returned absent, naming the requested Locale.

**Validates: Requirements 12.2, 12.3, 12.4, 12.5**

Property 37: The Content Workspace's declared locale set governs

For every Content Context naming a Locale absent from the set of Locales the Content Workspace
declares, the operation is rejected with a Content Validation Error naming the requested Locale
and zero requests are issued to the Content Provider Adapter; and no module under
`packages/figentra/content/src/` enumerates a Locale of its own.

**Validates: Requirements 12.6**

Property 38: Rich text round-trips through an adapter within the Declared Node Set

For every Rich Text Value composed of nodes the selected Content Provider Adapter declares
representable, converting it to that vendor's formatted text representation and back yields a
value equal to the original; and for every Rich Text Value the Content Platform returns, every
node name is a member of the Declared Node Set.

**Validates: Requirements 13.1, 13.2, 13.5**

Property 39: An unrepresentable construct is named, never silently dropped

For every construct in formatted text read from an external content management vendor that the
Rich Text Value does not define, the value returned contains an unrecognised Rich Text Value node
naming that construct; and for every node in a Rich Text Value presented on a write that the
selected Content Provider Adapter cannot represent, the write is rejected with a Content
Validation Error naming the construct and issues zero write requests to that vendor.

**Validates: Requirements 13.3, 13.4**

Property 40: Page size is declared, defaulted and bounded

For every Content Document list operation: a request omitting a page size is served with the
declared default page size; a request naming a page size greater than the declared maximum is
rejected with a Content Validation Error naming the maximum page size; and no list result
contains more Content Documents than the declared maximum page size.

**Validates: Requirements 14.1, 14.2, 14.3**

Property 41: A continuation value appears exactly when more remains

For every set of Content Documents in a Content Workspace and every legal page size, a list
result carries a continuation value if and only if at least one further Content Document remains
unreturned, and following continuations until none is carried enumerates every Content Document
in the Content Workspace exactly once.

**Validates: Requirements 14.5**

Property 42: A provider stall becomes a named error, and its late answer is discarded

For every Content Provider Adapter call that has not settled when the configured provider timeout
elapses, the Content Platform abandons the call and returns a Content Provider Error naming the
timeout, and the abandoned call's later completion produces no result to the caller and no
Content Change Event.

**Validates: Requirements 14.4**

### Requirement coverage

| Requirement | Criterion | Classification | Covered by                                                       |
| ----------- | --------- | -------------- | ---------------------------------------------------------------- |
| 1           | 1.1       | Universal      | Property 1                                                       |
| 1           | 1.2       | Universal      | Property 1                                                       |
| 1           | 1.3       | Universal      | Property 2                                                       |
| 1           | 1.4       | Universal      | Property 3                                                       |
| 1           | 1.5       | Universal      | Property 2                                                       |
| 1           | 1.6       | Universal      | Property 1                                                       |
| 2           | 2.1       | Example        | Testing Strategy, case `definition-accepts-minimal-type`         |
| 2           | 2.2       | Universal      | Property 4                                                       |
| 2           | 2.3       | Universal      | Property 4                                                       |
| 2           | 2.4       | Universal      | Property 5                                                       |
| 2           | 2.5       | Universal      | Property 5                                                       |
| 2           | 2.6       | Universal      | Property 5                                                       |
| 2           | 2.7       | Universal      | Property 6                                                       |
| 2           | 2.8       | Universal      | Property 7                                                       |
| 3           | 3.1       | Universal      | Property 8                                                       |
| 3           | 3.2       | Universal      | Property 8                                                       |
| 3           | 3.3       | Universal      | Property 8                                                       |
| 3           | 3.4       | Universal      | Property 10                                                      |
| 3           | 3.5       | Universal      | Property 11                                                      |
| 3           | 3.6       | Universal      | Property 10                                                      |
| 3           | 3.7       | Universal      | Property 9                                                       |
| 3           | 3.8       | Universal      | Property 9                                                       |
| 3           | 3.9       | Universal      | Property 12                                                      |
| 3           | 3.10      | Universal      | Property 11                                                      |
| 3           | 3.11      | Universal      | Property 11                                                      |
| 4           | 4.1       | Universal      | Property 13                                                      |
| 4           | 4.2       | Universal      | Property 14                                                      |
| 4           | 4.3       | Universal      | Property 14                                                      |
| 4           | 4.4       | Universal      | Property 13                                                      |
| 4           | 4.5       | Universal      | Property 13                                                      |
| 4           | 4.6       | Universal      | Property 15                                                      |
| 5           | 5.1       | Universal      | Property 16                                                      |
| 5           | 5.2       | Universal      | Property 16                                                      |
| 5           | 5.3       | Universal      | Property 17                                                      |
| 5           | 5.4       | Universal      | Property 17                                                      |
| 5           | 5.5       | Universal      | Property 16                                                      |
| 5           | 5.6       | Universal      | Property 18                                                      |
| 5           | 5.7       | Universal      | Property 20                                                      |
| 5           | 5.8       | Universal      | Property 14                                                      |
| 6           | 6.1       | Universal      | Property 19                                                      |
| 6           | 6.2       | Universal      | Property 19                                                      |
| 6           | 6.3       | Universal      | Property 19                                                      |
| 6           | 6.4       | Universal      | Property 19                                                      |
| 6           | 6.5       | Universal      | Property 20                                                      |
| 6           | 6.6       | Universal      | Property 21                                                      |
| 7           | 7.1       | Universal      | Property 22                                                      |
| 7           | 7.2       | Universal      | Property 22                                                      |
| 7           | 7.3       | Universal      | Property 23                                                      |
| 7           | 7.4       | Universal      | Property 24                                                      |
| 7           | 7.5       | Universal      | Property 22                                                      |
| 7           | 7.6       | Example        | Testing Strategy, case `contract-suite-runs-without-credentials` |
| 8           | 8.1       | Universal      | Property 25                                                      |
| 8           | 8.2       | Universal      | Property 26                                                      |
| 8           | 8.3       | Universal      | Property 26                                                      |
| 8           | 8.4       | Universal      | Property 25                                                      |
| 8           | 8.5       | Universal      | Property 27                                                      |
| 8           | 8.6       | Universal      | Property 27                                                      |
| 8           | 8.7       | Universal      | Property 27                                                      |
| 8           | 8.8       | Universal      | Property 27                                                      |
| 8           | 8.9       | Universal      | Property 26                                                      |
| 9           | 9.1       | Universal      | Property 28                                                      |
| 9           | 9.2       | Universal      | Property 24                                                      |
| 9           | 9.3       | Universal      | Property 24                                                      |
| 9           | 9.4       | Universal      | Property 2                                                       |
| 9           | 9.5       | Universal      | Property 28                                                      |
| 10          | 10.1      | Universal      | Property 29                                                      |
| 10          | 10.2      | Universal      | Property 30                                                      |
| 10          | 10.3      | Example        | Testing Strategy, case `contract-case-inventory`                 |
| 10          | 10.4      | Universal      | Property 31                                                      |
| 10          | 10.5      | Universal      | Property 21                                                      |
| 10          | 10.6      | Universal      | Property 21                                                      |
| 11          | 11.1      | Universal      | Property 32                                                      |
| 11          | 11.2      | Universal      | Property 32                                                      |
| 11          | 11.3      | Universal      | Property 33                                                      |
| 11          | 11.4      | Universal      | Property 33                                                      |
| 11          | 11.5      | Universal      | Property 34                                                      |
| 11          | 11.6      | Universal      | Property 34                                                      |
| 11          | 11.7      | Universal      | Property 34                                                      |
| 12          | 12.1      | Universal      | Property 35                                                      |
| 12          | 12.2      | Universal      | Property 36                                                      |
| 12          | 12.3      | Universal      | Property 36                                                      |
| 12          | 12.4      | Universal      | Property 36                                                      |
| 12          | 12.5      | Universal      | Property 36                                                      |
| 12          | 12.6      | Universal      | Property 37                                                      |
| 12          | 12.7      | Universal      | Property 20                                                      |
| 13          | 13.1      | Universal      | Property 38                                                      |
| 13          | 13.2      | Universal      | Property 38                                                      |
| 13          | 13.3      | Universal      | Property 39                                                      |
| 13          | 13.4      | Universal      | Property 39                                                      |
| 13          | 13.5      | Universal      | Property 38                                                      |
| 14          | 14.1      | Universal      | Property 40                                                      |
| 14          | 14.2      | Universal      | Property 40                                                      |
| 14          | 14.3      | Universal      | Property 40                                                      |
| 14          | 14.4      | Universal      | Property 42                                                      |
| 14          | 14.5      | Universal      | Property 41                                                      |

95 criteria, 95 rows: 92 universal, bound to 42 Properties; 3 example-level, bound to named test
cases below.

## Error Handling

Every failure that crosses the Content Platform's public surface is a member of the Content Error
vocabulary. A caller branches on `code`, never on a message — the messages name fields, locales,
capabilities and states, and are therefore free to change.

### Error hierarchy

```mermaid
graph TD
    E[Error] --> BASE["ContentError<br/>code: CONTENT_*"]
    BASE --> A["ContentNotFoundError<br/>CONTENT_NOT_FOUND"]
    BASE --> B["ContentValidationError<br/>CONTENT_VALIDATION"]
    BASE --> C["ContentConflictError<br/>CONTENT_CONFLICT"]
    BASE --> D["ContentPublishError<br/>CONTENT_PUBLISH"]
    BASE --> F["ContentProviderError<br/>CONTENT_PROVIDER"]
    BASE --> G["ContentPermissionError<br/>CONTENT_PERMISSION"]
    BASE --> H["ContentStartupError<br/>CONTENT_STARTUP"]
```

```typescript
/** The one base every content failure extends. A vendor error type never escapes an adapter. */
export abstract class ContentError extends Error {
  abstract readonly code: `CONTENT_${string}`;
  /** Machine-readable detail: the field, locale, capability or state the message names. */
  abstract readonly detail: Readonly<Record<string, string>>;
}
```

`ContentStartupError` is a seventh member, beyond the six `requirements.md`'s Glossary
enumerates. It exists because criteria 7.4, 9.2 and 9.3 require a named startup failure and none
of the six describes one: a Content Provider Error would be a lie (no vendor has failed), and a
Content Validation Error would mix an operator's configuration mistake with a caller's bad input.
This is a gap in the requirements, raised as Open Question 6 rather than papered over.

| Failure                                                         | Detection                                    | Response                                                            | Caller sees                                          | Retryable                              |
| --------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------- |
| Content Context absent                                          | `guardContext`, before any adapter call      | reject; no side effect                                              | `ContentPermissionError` `CONTENT_PERMISSION`        | No                                     |
| Subject not permitted the Content Workspace                     | `guardContext`                               | reject; no side effect                                              | `ContentPermissionError`                             | No                                     |
| Environment absent, unknown, or a vendor location               | `guardContext`                               | reject; no side effect                                              | `ContentValidationError` naming the value            | No                                     |
| Locale outside the workspace's declared set                     | `guardContext`                               | reject; no side effect                                              | `ContentValidationError` naming the Locale           | No                                     |
| Workspace identifier supplied as an argument                    | `guardContext` key inspection                | reject; no side effect                                              | `ContentValidationError` naming the argument         | No                                     |
| Field value fails a definition rule                             | write-path validation, before the adapter    | reject; no side effect                                              | `ContentValidationError` naming field and rule       | No                                     |
| Missing optional capability                                     | `guardCapability` against the descriptor     | reject; no side effect                                              | `ContentProviderError` naming the capability         | No                                     |
| Illegal publication transition                                  | workflow lookup on the current state         | reject; state unchanged                                             | `ContentPublishError` naming both states             | No                                     |
| Create requesting `Published`                                   | creation command precondition                | reject; no document created                                         | `ContentPublishError` naming the state               | No                                     |
| Revision token absent on update                                 | update command precondition                  | reject; no write issued                                             | `ContentValidationError` naming the token            | No                                     |
| Revision token stale                                            | adapter compare-and-set, or platform compare | reject; document unchanged                                          | `ContentConflictError` naming the document           | No — re-read first                     |
| Adapter returns a foreign Content Workspace                     | `guardIsolation` after the call              | withhold; record a Content Isolation Violation with no field values | `ContentNotFoundError`                               | No                                     |
| Adapter returns an undeclared field name                        | `field-name-closure` after the call          | withhold the whole value                                            | `ContentProviderError` naming the field              | No                                     |
| Provider does not answer within the timeout                     | `with-provider-timeout` deadline race        | abandon; discard any later answer                                   | `ContentProviderError` naming the timeout            | Yes — bounded by the caller            |
| Vendor failure with no other vocabulary match                   | adapter error translation                    | wrap, after removing every held credential value                    | `ContentProviderError` with redacted diagnostic      | Depends on the vendor's classification |
| Notification unmappable, or document absent                     | normalizer, before the ledger                | record the notification identity; publish nothing                   | acknowledged, `published: false`                     | No — replaying yields the same outcome |
| Duplicate notification identity                                 | `ledger.claimIfAbsent` returns `duplicate`   | publish nothing                                                     | acknowledged, `published: false`                     | No                                     |
| Unknown Provider Key / missing setting / missing credential key | `createContentPlatform`                      | fail startup; no façade exists                                      | `ContentStartupError` naming the item, never a value | No                                     |
| Isolation violation recorder throws                             | try/catch inside `guardIsolation`            | still withhold the document; escalate the recorder failure          | `ContentProviderError`                               | Yes                                    |

**Partial-failure ordering.** There is no distributed transaction anywhere in this design, and
two flows have a window worth stating:

1. **Write then event.** A publication command orders its side effects: (a) validate and check
   the transition — pure, no effect; (b) write the state change through the adapter — the vendor
   is the sole store, so this is the commit point; (c) publish the Content Change Event. A crash
   between (b) and (c) leaves a published document with no event. Reconciliation is the inbound
   Content Change Notification the vendor itself sends for the same change, which normalizes to
   an event carrying the same document and version — so the recovery path is the one this spec
   already builds, not a new one.
2. **Notification then event.** Ordered (a) normalize, (b) claim the notification identity, (c)
   publish, (d) mark published. A crash between (b) and (c) leaves an unconfirmed claim; a
   reconciler may re-drive it, and because the event identity is derived from the notification
   identity, a re-drive that duplicates a delivery still produces one distinct event. Reversing
   (b) and (c) would trade this benign duplicate for a genuine double publication under
   concurrency, which criterion 8.4 forbids.

## Testing Strategy

Tests live in `__tests__/` beside the code they test (ADR-0034); the Content Provider Contract
Suite's invocation lives in `tests/contract/` because it has no single subject. Property-based
tests use `vitest` (`catalog:quality`, 5.0.1) with hand-written generators — no property-testing
library is pinned in any catalog, and introducing one is a `dependency-steward` decision rather
than a design assumption. Every generator below is seeded and deterministic.

### Property-based tests

| Property    | Generator / domain                                                                            | Assertion                                                                                                 |
| ----------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Property 1  | the façade's method list × {memory adapter, a stub adapter}                                   | identical method names and thrown error codes under both; the barrel's module graph excludes `providers/` |
| Property 2  | every tracked `.ts`/`.tsx` file, plus injected violations in random members                   | `checkContentBoundary` reports exactly the injected files, naming each specifier                          |
| Property 3  | random documents whose field names mix declared, reserved and invented names                  | any invented name yields `CONTENT_PROVIDER` naming it, and no partial value reaches the caller            |
| Property 4  | random definition sets, each serialized twice within one process and once after re-import     | byte-equal serializations; no function or symbol survives `JSON.parse(serialize(d))`                      |
| Property 5  | random definition sets seeded with duplicate names, bad field types and dangling references   | accept iff no defect; on reject, the named element matches the injected defect; registry empty            |
| Property 6  | random field values against random rules drawn from the rule vocabulary                       | reject iff the rule fails; adapter call count is zero on reject                                           |
| Property 7  | random (definition, schema descriptor) pairs with injected per-field disagreements            | reported stale field set equals the injected disagreement set                                             |
| Property 8  | every façade method, invoked with `undefined` context                                         | `CONTENT_PERMISSION`, and a counting adapter records zero calls                                           |
| Property 9  | random inputs, half carrying `workspaceId`/`dataset`/`projectId` keys                         | reject naming the key; on accept, the adapter saw the context's workspace                                 |
| Property 10 | random adapter responses over ≥2 workspaces, single and list shapes                           | no foreign document returned; single mismatch → `CONTENT_NOT_FOUND`; list filtered                        |
| Property 11 | the same generator, with a recording spy                                                      | one record per withheld document, containing all three fields and no generated field value                |
| Property 12 | random (subject, workspace) pairs against a permission stub                                   | reject iff not permitted; zero adapter calls on reject                                                    |
| Property 13 | random environment values including the three legal ones, absent, and vendor dataset names    | accept iff one of three; error names the supplied or missing value                                        |
| Property 14 | random workspaces of documents across all six publication states, read under each environment | `published` yields only `Published`; `draft` yields the latest version regardless of state                |
| Property 15 | each registered adapter × three environment values                                            | resolves without error; a text scan finds the mapping only under that adapter's directory                 |
| Property 16 | random transition-command sequences against random declared workflows                         | state is always exactly one; applied iff declared; rejection names both states and preserves state        |
| Property 17 | random creation commands, half requesting `Published`                                         | accepted ones are `Draft`; requesting ones reject and create nothing                                      |
| Property 18 | random command sequences with a counting publisher                                            | event count equals the number of transitions into `Published`                                             |
| Property 19 | every adapter, plus mutants that declare a capability without the method and vice versa       | agreement holds; a mutant fails at `createContentPlatform`; exposed descriptor is identical               |
| Property 20 | operations requiring each optional capability × descriptors omitting each                     | `CONTENT_PROVIDER` naming exactly the missing capability; zero adapter calls                              |
| Property 21 | mutant adapters that fail one required case, one declared-optional case, one undeclared case  | first two fail the test task naming the capability; the third is never executed                           |
| Property 22 | a scan over tracked files, plus an adapter whose vendor diagnostic embeds the credential      | no value in any tracked file; the propagated error text contains `[redacted]`, not the value              |
| Property 23 | each adapter's `requiredCredentialKeys` × its `AGENTS.md`                                     | every key name present; no value-shaped literal present                                                   |
| Property 24 | random startup configurations with injected missing key/setting/credential                    | rejects with `CONTENT_STARTUP` naming the item; no façade returned; message excludes values               |
| Property 25 | random notification multisets with duplicates, shuffled and concurrently accepted             | exactly one distinct event identity per notification identity                                             |
| Property 26 | random accepted notifications                                                                 | all six named fields present, contract version present, every field name in the declared set              |
| Property 27 | notifications with injected unmapped fields and absent documents                              | zero events; exactly one discard record naming the identity and the unmapped field                        |
| Property 28 | random operation sequences after one startup, with two registered adapters                    | the unselected adapter records zero calls across the whole sequence                                       |
| Property 29 | the required capability set × the case list                                                   | set difference in both directions is empty                                                                |
| Property 30 | a mutant memory adapter that returns a foreign-workspace document on each probed operation    | the isolation case fails for every mutant — the test of the test                                          |
| Property 31 | the registry of adapters in this repository × the files under `tests/contract/`               | every registered adapter has an invocation; an unwired adapter fails the check                            |
| Property 32 | random vendor failures, including unclassifiable ones carrying the credential                 | every result is a `ContentError`; unclassifiable ones are `CONTENT_PROVIDER` with redaction               |
| Property 33 | every document-returning method                                                               | a token accompanies each; the token's type has no accessible member beyond equality                       |
| Property 34 | random interleavings of updates presenting fresh, stale and absent tokens                     | applied iff fresh; stale → `CONTENT_CONFLICT` and unchanged; absent → `CONTENT_VALIDATION`, no write      |
| Property 35 | random strategy names, half from the declared set                                             | accept iff declared; rejection names the strategy                                                         |
| Property 36 | random locale coverage matrices over random workspace locale sets                             | exactly one of the three outcomes; the fallback mark set iff the fallback path was taken                  |
| Property 37 | random locales outside the declared set                                                       | reject naming the Locale; zero adapter calls; a scan finds no locale literal in `src/`                    |
| Property 38 | random Rich Text Values over the Declared Node Set                                            | round-trip equality through the adapter; every returned node name in the Declared Node Set                |
| Property 39 | vendor payloads with injected unknown constructs; values with unrepresentable nodes           | read yields an unrecognised node naming the construct; write rejects naming it, zero writes               |
| Property 40 | random page sizes including absent, legal, and above the maximum                              | default applied; legal honoured; above rejected naming the maximum; result never exceeds it               |
| Property 41 | random document counts × random legal page sizes                                              | continuation present iff more remains; full traversal returns each document exactly once                  |
| Property 42 | an adapter that delays a random duration around the configured timeout                        | timeout → `CONTENT_PROVIDER` naming the timeout; a late resolution produces no result and no event        |

### Example-level test cases

| Case                                      | Derived from     | Setup                                                                                                                   | Expected                                                                                                                                                                              |
| ----------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `definition-accepts-minimal-type`         | Requirement 2.1  | `defineContentType({ name: "article", title: "Article", fields: { title: string } })`                                   | returns a definition whose structural part carries the name, the title and one named field                                                                                            |
| `contract-suite-runs-without-credentials` | Requirement 7.6  | run `tests/contract/memory-content-provider.contract.test.ts` in a process whose environment holds no vendor credential | every case passes; no case reads an environment variable or opens a socket                                                                                                            |
| `contract-case-inventory`                 | Requirement 10.3 | enumerate `contentProviderContractCases()`                                                                              | the list contains a case for each of document creation, read, update, deletion, reference resolution, localized field read, asset reference resolution, publication and unpublication |

### Out of scope for automated testing

- **Criterion 7.2's review half.** `pnpm secrets:scan` (gitleaks) catches a credential value in
  most tracked files, but `.gitleaks.toml` allowlists `.*/tests?/.*fixtures?/.*`, so a value in a
  test fixture passes the scanner. This design removes the motive — the contract suite uses no
  credential — and Open Question 5 names the allowlist change that would close the hole.
- **That a vendor adapter behaves like its vendor.** Every property above runs against the memory
  adapter and against mutants. Whether the vendor adapter's translation matches the vendor's real
  behaviour can only be established against that vendor's own sandbox, which needs a credential
  and therefore cannot run in the `verify` stage. It belongs to a manually run, human-triggered
  job, and Open Question 2 names it as part of choosing the vendor.
- **Criterion 1.2's full type closure.** Property 1 asserts identical method and error surfaces
  under two adapters; proving that no _transitively referenced_ type anywhere in the public
  surface originates with a vendor would need an API-extractor report, which this repository does
  not have. The Content Boundary Check covers the import-level half, which is where the failure
  actually occurs.

## Open Questions

| #   | Question                                                                                                                                                                             | Blocking?                                  | Assumed for now                                                                                                                                                                 | Resolved by                                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| 1   | Does `architecture-guardian` accept the first adapter shipping inside `@figentra/content` rather than as `@figentra/content-<vendor>` (requirements Assumption 2)?                   | No — the design proceeds and is reversible | In-package at `src/infrastructure/providers/<vendor>/`, optional peer dependency, own export subpath; Component 8 states the four reasons and the trigger that would reverse it | `architecture-guardian` at the design gate                             |
| 2   | Which external content management vendor is the first provider (requirements Assumption 3)?                                                                                          | Partly — blocks only the vendor adapter    | Every other component is written against the port and the memory adapter; the vendor directory is a named shape with no vendor chosen                                           | A human; commercial decision, recorded in the implementing change      |
| 3   | Is `@stackra/events` (spec 007, designed, unbuilt) the intended home of the event envelope, or does this package keep its own port?                                                  | No                                         | `ContentEventPublisher` is owned by this package's `application/ports/`, shaped so adopting `@stackra/events`'s envelope is a type substitution                                 | Whoever implements spec 007; revisit when `packages/os/events` exists  |
| 4   | What mechanism supplies a credential to a service in this repository? `.agents/rules/secrets.md` forbids inventing a `secret()` helper speculatively, and criteria 7.1/7.4 need one. | No                                         | The package declares a one-method `SecretReader` port and implements none; the first composition root supplies the implementation                                               | The first spec that builds a `services/figentra/*` member              |
| 5   | `.gitleaks.toml` allowlists `.*/tests?/.*fixtures?/.*`, so criterion 7.2 is unchecked for fixtures. Should the allowlist be narrowed?                                                | No                                         | The contract suite uses no credential, so no fixture needs one; the hole remains for other members                                                                              | `release-operations`, owner of `.gitleaks.toml`                        |
| 6   | The Content Error vocabulary in `requirements.md`'s Glossary has six members and no member describes a startup failure, which criteria 7.4, 9.2 and 9.3 require.                     | No                                         | A seventh member, `ContentStartupError` (`CONTENT_STARTUP`); this is a requirements defect reported here, not fixed there                                                       | `spec-new`, on a requirements revision                                 |
| 7   | Criterion 1.4 says "a vendor-specific field name" without a decidable test for one.                                                                                                  | No                                         | The closed-world reading: a field name is vendor leakage when it is outside the union of the Content Definition's declared names and the Reserved Field Name Set (Property 3)   | `architecture-guardian` or a requirements revision                     |
| 8   | Is the linear publication chain mandatory (requirements Assumption 5)?                                                                                                               | No                                         | `DEFAULT_PUBLICATION_WORKFLOW` = the linear chain plus `Draft → Published` and `Published → Draft`; the latter is forced, because criterion 10.3 requires an unpublication case | The content owner; a deployment may declare its own workflow           |
| 9   | Omitting `src/presentation/` keeps `UNKNOWN_SRC_LAYER` silent for this package, so a stray fifth `src/` directory would not be caught.                                               | No                                         | No `presentation/` (ADR-0004: an unused directory is a finding); the per-layer oxlint rules still apply                                                                         | `release-operations`; the check ADR-0036 already names as worth adding |
| 10  | ADR-0010's one-export-per-file and Kind Suffix naming have no enforcing check — the ADR says so itself — and this design adds ~90 files under those rules.                           | No                                         | Review is the gate; the folder structure above names every file so a reviewer compares rather than judges                                                                       | `package-steward`, when ADR-0010's check is written                    |
| 11  | Does the vendor client get a default-catalog entry, or the single-consumer exemption in `.agents/rules/versions.md`?                                                                 | No                                         | A default-catalog entry (`catalog:`), because `pnpm validate` checks catalog references and nothing checks the exemption                                                        | `dependency-steward`                                                   |
| 12  | `.agents/rules/secrets.md` still claims `tools/scripts/mcp.sh` falls back to a local `.env`; the working-tree script says the fallback was removed (requirements Assumption 10).     | No                                         | Requirement 7 and this design are written against the working tree, which has no `.env` fallback                                                                                | Whoever owns `.agents/rules/secrets.md`                                |
| 13  | Is three Content Environments right, or two with preview as a read mode (requirements Assumption 6)?                                                                                 | No                                         | Three, per criterion 4.1's closed set; the adapter's environment map absorbs a vendor with only two stages                                                                      | The content owner                                                      |
| 14  | Is the Fallback Locale per Content Workspace, or per definition or per field (requirements Assumption 7)?                                                                            | No                                         | Per Content Workspace, per criterion 12.3; `defineContentWorkspace` is the one place it is declared                                                                             | The content owner                                                      |
