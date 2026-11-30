# Design Document

## Overview

A product states its infrastructure intent in one typed module beside its application
manifest — `services/<product>/infrastructure.ts` — and a repository-level gate loads every
enrolled product's module, validates each one alone, detects the contradictions that are only
visible across the set, composes a deterministic identity per declared resource, and writes a
generated catalog carrying a provenance marker. Nothing here provisions anything, reaches a
network, or names a vendor.

The shape that makes all of that checkable is a **functional core with an imperative shell**.
Every rule the requirements state — the closed sets, the hostname grammar, the uniqueness
checks, the subtree containment, the identity composition, the catalog serialisation — is a
pure function over in-memory values, living in a new platform package. Everything that touches
the repository — resolving which products are enrolled, importing their modules, reading the
deployable enrolment record, writing the catalog, choosing an exit status — lives in a
dependency-free script under `tools/`. The split is not stylistic. It is what lets the
forty-two properties below be exercised against synthetic declarations on the day this lands,
while the real enrolment is still empty, and it is what keeps the platform package free of the
product names and repository paths that `packages/*` members are forbidden to contain.

The placement question the requirements left open (its Open Question 3, its Assumption 3) has
an answer already on disk, and it is not the one either proposed path suggested. ADR-0031's
division-of-labour table states that `services/<product>/<name>` holds "the runtime's entry
point, its configuration, **its infrastructure declarations**, its deployment". The declaration
tree is therefore already decided; this design only has to pick the scope within it, and
ADR-0033 fixes that too — a product's application manifest, and with it the product's gateway
and the hostnames the gateway answers on, is product-scoped at `services/<product>/`, not
service-scoped. So the declaration is `services/<product>/infrastructure.ts`, one per Enrolled
Product, exactly as the Glossary requires.

**Approach:** a pure `@stackra/estate` package holding the declaration types, the `define*()`
factories and every check as a total function; per-product declaration modules under
`services/<product>/`; a central `infrastructure/platform.ts`; and an impure gate under
`tools/infrastructure/` wired into `pnpm verify`.

**Key trade-off:** this design builds the full nine-requirement machinery while the set it
operates over is empty, and pays for that with a deliberate testing decision — the properties
are asserted against generated in-memory declarations rather than against enrolled products, so
the machinery is exercised on arrival instead of on first use. What is given up is the comfort
of a first real consumer proving the shape right. The Assumption-1 discussion below says
plainly what that costs and under which reading it sinks most of the spec.

**Research summary:**

- **The placement was already decided, and `requirements.md` did not find it.**
  `apps/academorix/docs/src/adr/0031-service-package-pairing.md` line 46 puts "its infrastructure
  declarations" in the `services/<product>/<name>` column of its division-of-labour table.
  Discovery correctly ruled out `apps/<product>/api/infrastructure/` and a flat
  `packages/infrastructure/`, and correctly said "choosing the placement is `spec-design`'s
  decision" — but the service tree was not a free choice, it was a standing one. This is the
  single most consequential finding of this pass.
- **The word `infrastructure` has a record in this repository, and the record is narrower than
  it looks.** ADR-0031 §3 rejects `infrastructure` as the name of a `packages/os` grouping
  directory, for one stated reason: it produces `packages/os/infrastructure/cache/src/infrastructure/`,
  one word carrying two meanings in a single path. ADR-0036's Context counts that as one of four
  paid-for collisions and says a fifth is the thing to watch. A repository-root `infrastructure/`
  directory and a `services/<product>/infrastructure.ts` module produce no such path, because
  neither sits above a package that has an `infrastructure/` layer. A `packages/os/infrastructure`
  member would be closer to the line, which is why this design does not create one.
- **`packages/os` membership is closed by ADR-0007 and this design needs a thirty-eighth
  member.** ADR-0007's thirty-seven are authoritative and none of them is this. The name chosen
  here is `estate` — the industry's word for the set of resources an organisation owns and is
  accountable for, which is what ownership class plus hostname plus exposure actually describes.
  It collides with no layer name, no intra-package directory, and no existing member. The
  amendment is Open Question 2 and it blocks.
- **Node 24 strips types natively, which is what makes a typed declaration loadable by a
  dependency-free gate.** `.node-version` says `24` and `mise.toml` pins `node = "24"`. Node
  enables type stripping by default for files outside `node_modules` from 22.18 onward, limited
  to erasable syntax — no `enum`, no parameter properties, no `namespace`. Two design
  consequences follow and both are load-bearing: the declaration modules and every type the
  package exposes to them use **union types in `.type.ts` files, never `enum`**, and the gate
  needs no bundler, no `tsx`, no build step and no new catalog entry to read a `.ts`
  declaration. The residual risk — whether stripping applies to `@stackra/estate`'s own source
  when resolved through pnpm's `node_modules` symlink — is Open Question 5, with a stated
  fallback.
- **Provenance is a solved problem here and this design copies the solution rather than
  inventing one.** `tools/scripts/agents-sync.mjs` (line 301) embeds
  `<!-- generated from … by … — edit the source, not this file -->` and recognises its own
  output by that exact string; ADR-0023 turns the present/absent distinction into the
  drift-versus-conflict trichotomy. The catalog is JSON rather than Markdown, so the marker is a
  reserved top-level field rather than a comment, and the trichotomy is identical.
- **The gate's report shape already exists in two implementations.**
  `tools/scripts/validate-repository.mjs` accumulates `{ path, code, message }` into one array,
  prints every entry, then sets `process.exitCode` once at the end — which is criterion 9.6
  already realised. `tools/scripts/ci/generate.mjs` is the `--check` drift idiom. The gate is
  written in that house style, not a new one.
- **Discovery's evidence needs one correction, which does not change its conclusion.**
  Discovery says ADR-0024's root table "admits `apps/*`, `packages/os/*`, `packages/tooling/*`
  and `packages/figentra/*` only". The table does say that, but `packages/academorix/academy`
  exists on disk under the `packages/*/*` glob, so the table is behind the repository. The
  conclusion Discovery drew from it — that a flat `packages/infrastructure/` matches no glob —
  is unaffected and correct.
- **Nothing pre-existing is being extended or migrated.** There is no Terraform, no
  `infrastructure/` directory, no security policy file, no infrastructure schema, and
  `deployables: []` is empty. Every path this design names under `infrastructure/`,
  `tools/infrastructure/` and `packages/os/estate/` is new.
- **Spec 007 is the nearest neighbour and does not overlap.** Its design creates
  `services/figentra/encore.app` and `services/academorix/encore.app` (its Component 1) and nine
  `packages/os` members for runtime request handling. This spec declares which named profile
  guards a hostname; spec 007 owns what happens to a request that arrives. The one real coupling
  is ordering: the application manifests are spec 007's to create, and neither exists today.

## Applicable Standards

| Standard                                                              | Governs                                                                             | Enforced by                                               |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0031-service-package-pairing.md`                   | Infrastructure declarations belong in the service tree; a service without a package | review                                                    |
| `apps/academorix/docs/src/adr/0033-one-encore-application-per-product.md`        | `services/<product>/` is the product-application scope the declaration is scoped to | review                                                    |
| `apps/academorix/docs/src/adr/0024-monorepo-package-taxonomy.md`                 | Which root `estate` lands in, and the scope that follows from it                    | `pnpm validate`                                           |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                         | The authoritative `packages/os` member list a thirty-eighth member must join        | review — Open Question 2                                  |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`           | `estate` is a platform package: no `presentation/`, grouped by subject              | `pnpm validate` (`checkSourceLayout`), else review        |
| `apps/academorix/docs/src/adr/0035-contract-packages.md`                         | The deferral reasoning weighed in "Assumption 1, answered" below                    | review — Open Question 1                                  |
| `apps/academorix/docs/src/adr/0023-generated-artifacts.md`                       | The catalog's provenance marker and the drift/conflict trichotomy                   | `pnpm infra:check` · Property 29                          |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`         | Kebab-case, one export per file, Kind Suffix, barrels that name what they re-export | review today; spec 001's Structure Linter when it lands   |
| `apps/academorix/docs/src/adr/0032-import-specifier-style.md`                    | No file extension and no trailing `/index` in a relative specifier                  | `pnpm imports:check`                                      |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                       | `__tests__/` inside the folder tested; no root `tests/` in this member              | review — Open Question 8                                  |
| `apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md` | The five-field contract block on every file of a `packages/os` member               | `pnpm validate` (`doc-standard.mjs`, scope `packages/os`) |
| `.agents/rules/workspace-layout.md`                                   | Root, scope and tier tag of the new member; where specs and docs live               | `pnpm validate`                                           |
| `.agents/rules/versions.md`                                           | `catalog:` references, never a literal version, in the new member's manifest        | `pnpm validate`                                           |
| `.agents/rules/task-vocabulary.md`                                    | The seven task names the new member must expose                                     | `pnpm validate`                                           |
| `.agents/rules/secrets.md`                                            | No credential value in any file; Infisical folder layout for a Secret Reference     | `pnpm secrets:scan` · Property 34                         |

**Unenforced standards are a finding, not a footnote.** Three rows above say "review" for
something a machine could decide, and each is raised in Open Questions: ADR-0007 membership
(Open Question 2), ADR-0034 test placement (Open Question 8), and ADR-0031's placement of
infrastructure declarations (Open Question 8 names the same missing check — a declaration module
outside `services/<product>/` is a path predicate `validate-repository.mjs` could evaluate in
five lines).

## Glossary

Every term in `requirements.md`'s Glossary is inherited unchanged. This document adds the
following, and contradicts none of them.

| Term                          | Definition                                                                                                                                                                                            |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Estate Package                | `packages/os/estate`, npm name `@stackra/estate`. Holds the declaration types, the `define*()` factories and every check as a pure function. Touches no filesystem and no network.                    |
| Declaration Module            | `services/<product>/infrastructure.ts` — one per Enrolled Product, the concrete Infrastructure Declaration for that Product.                                                                          |
| Platform Configuration Module | `infrastructure/platform.ts` — the single Platform Configuration, which also carries the Security Profile Set and the Enrolled Product list.                                                          |
| Infrastructure Gate CLI       | `tools/infrastructure/gate.mjs`, invoked as `pnpm infra:check` and `pnpm infra:generate`. The imperative shell: the only component that reads or writes a file.                                       |
| Finding                       | One machine-readable result emitted by the Declaration Validator, the Conflict Detector or the Catalog Writer, carrying a Severity, a stable code, a Locus and a message.                             |
| Severity                      | One of three values on a Finding: `rejection` (Requirement 2, 5, 7, 8), `conflict` (Requirement 4) or `report` (advisory; criteria 4.7 and 7.5). Only the first two change exit status.               |
| Locus                         | The addressing part of a Finding: Product name, Canonical Environment name, and either a field path or a Resource Identity. Criterion 9.5 is the requirement that every Finding carries one.          |
| Resource Kind                 | The third segment of a Resource Identity. Its only inhabitant in this spec is `domain`; a second kind arrives with the provisioning spec that is out of scope here.                                   |
| Domain Entry Name             | A slug of lowercase letters, digits and hyphen identifying a Domain Entry within its Canonical Environment entry. Distinct from the hostname, because criterion 5.5 forbids a dot in a resource name. |
| Erasable Syntax               | The TypeScript subset Node's native type stripping accepts — type annotations, `interface`, `type`, `satisfies`, `import type` — and not `enum`, parameter properties or `namespace`.                 |
| Functional Core               | The Estate Package. Every rule as a total function of its inputs, with no ambient state, so a property test can drive it directly.                                                                    |
| Imperative Shell              | The Infrastructure Gate CLI. Resolution, I/O, ordering and exit status, and no rule of its own.                                                                                                       |

## Assumption 1, answered

`requirements.md`'s Assumption 1 asks whether ADR-0035's deferral applies to infrastructure as
written. It is answered here rather than in Open Questions first, because the answer determines
how much of this design is worth building, and a reader deserves it before the component
sections rather than after them.

**The deferral binds by name, and its reasoning binds by consumer — but neither binds by
subject.** Three separate findings, in the order they matter:

1. **By name, the deferral reaches exactly three things, and this spec contains none of them.**
   ADR-0035's row reads "A contract registry, contract IR, generator pipeline", and its revival
   trigger is stated in terms of ADR-0007 members — `ir`, `registry`, `compiler` — not in terms
   of contracts. The trigger is subject-neutral, so the deferral is too: it reaches any spec
   that would build those three, contracts or otherwise. `requirements.md` excluded the source
   document's §14/§16/§18 on precisely that ground, and that exclusion is correct and is not
   reopened here. ADR-0036's trigger table reuses the same condition for the `runtime`
   archetype, which confirms the reading: the condition is about those members existing, not
   about what they would describe.

2. **By reasoning, the deferral is about consumers, and that reasoning does reach here.**
   ADR-0035's stated ground is that deciding these things "would mean writing rules for
   machinery this repository does not have", producing "the thing ADR-0019 became: a rule the
   repository does not follow, which nothing checks, and which the next person reasonably
   ignores". Applied honestly to this spec, the test is not "is this an IR" but "does anything
   consume this today". Component by component the answer is a present-day consumer — the
   Declaration Author for the API and the Validator, the Reviewer for the Conflict Detector and
   the catalog diff, the verification run for the Gate — **provided at least one product is
   enrolled**. That proviso is the whole question.

3. **The binding condition is therefore the enrolment, and the repository's own recorded
   reasoning says the enrolment cannot honestly be non-empty today.** If this spec lands with
   `products: []`, all sixty-three criteria are vacuously satisfied, every property below holds
   over an empty domain, the gate exits zero having examined nothing, and the repository has
   acquired sixty-three criteria of machinery whose first real exercise is a future spec. That
   is ADR-0035's failure mode arriving by a different road. And the obvious remedy — enrol
   `figentra` and `academorix` and declare their hostnames — runs straight into `cloud.yaml`'s
   own header: "Nothing in this repository is deployed yet: it is a template, and a template has
   no environments. The list stays empty rather than being pre-filled with plausible entries — a
   target written before it exists is a guess presented as configuration." A hostname invented
   for a product with no deployment is exactly a plausible entry.

**The position this design takes, and what it costs if the position is wrong.** ADR-0035's
failure mode is an _unenforced prose standard_; this spec's output is an _executable gate_, and
the two fail differently. A prose rule nobody follows decays silently and teaches contributors
that standards are aspirational. A check wired into `pnpm verify` that exits zero over an empty
set cannot decay silently, costs milliseconds, and is the exact precedent this repository
already set with `cloud.yaml` — an enrolment file, a generator, a drift gate and a
required-root-file entry, all built before the first deployable existed and all uncontroversial.
This design therefore proceeds on the narrow reading: **the deferral does not bind this spec's
declaration-plus-gate half, and the machinery is admissible ahead of its first declaration
provided it is exercised on arrival.** The mitigation that makes that true is structural, not a
promise: the functional core is pure, so every property below is asserted against generated
declarations in `packages/os/estate/src/**/__tests__/`, with zero dependence on the enrolment
being non-empty.

**And if the wide reading is right, the collapse is nameable.** Under the reading that no
machinery is admissible before a consumer, what survives is: the declaration _shape_ (an ADR or
a standards page fixing the fields, not nine requirements), the Platform Configuration with an
empty `products: []`, and the strict-key check on `cloud.yaml` that criterion 8.6 asks for —
which is worth doing on its own merits, because the existing reader silently ignoring an
unrecognised top-level key is a real hazard recorded in Discovery. Everything else — Requirements
2 through 7 and 9, roughly fifty of the sixty-three criteria — would be premature. That is not a
small difference, and it is not this design's to settle. It is Open Question 1, it blocks, and
its owner is `architecture-guardian` with `docs-governance`.

## Architecture

Three tiers, one direction of dependency. The Estate Package is a `tier:lib` platform member
under `packages/os/` — it passes ADR-0024's placement test literally, since a second unrelated
product would need `defineInfrastructure()` verbatim, and it holds no product name, no hostname
and no repository path. The Declaration Modules and the Platform Configuration Module are
definitions, so they live in the tree the repository already reserves for definitions: the
service tree for per-product material (ADR-0031), and a new root `infrastructure/` directory for
the one central record. The Infrastructure Gate CLI lives under `tools/`, outside every
workspace glob, beside `tools/scripts/ci/generate.mjs` and `tools/spec/spec-lint.mjs` which it
is modelled on — because it is the only component that may legitimately know that products are
called `figentra` and `academorix` and that the catalog is at `infrastructure/catalog.json`, and
a `packages/*` member may not know either.

```mermaid
graph TD
    subgraph Definitions["Definitions — hold literals"]
        PLAT["infrastructure/platform.ts<br/>Platform Configuration<br/>+ Security Profile Set<br/>+ Enrolled Product list"]
        DECL["services/&lt;product&gt;/infrastructure.ts<br/>Declaration Module, one per product"]
        CLOUD["cloud.yaml<br/>Deployable Enrolment Record<br/>read-only, never written"]
    end

    subgraph Shell["Imperative Shell — tools/infrastructure/"]
        GATE["gate.mjs<br/>Infrastructure Gate CLI"]
        LOAD["load.mjs<br/>Declaration Collector"]
        WRITE["write-catalog.mjs<br/>Catalog Writer"]
    end

    subgraph Core["Functional Core — packages/os/estate"]
        FACT["defineInfrastructure<br/>definePlatformConfiguration"]
        VAL["validateDeclaration<br/>Declaration Validator"]
        CONF["detectConflicts<br/>Conflict Detector"]
        ID["composeResourceIdentity"]
        CAT["buildCatalog / serialiseCatalog"]
    end

    OUT[("infrastructure/catalog.json<br/>Infrastructure Catalog")]

    DECL -->|imports| FACT
    PLAT -->|imports| FACT
    GATE --> LOAD
    LOAD -->|dynamic import| DECL
    LOAD -->|dynamic import| PLAT
    LOAD -->|read-only| CLOUD
    LOAD --> VAL
    LOAD --> CONF
    CONF --> ID
    GATE --> WRITE
    WRITE --> CAT
    WRITE -->|compare, then write| OUT
    GATE -->|exit status| VERIFY["pnpm verify"]
```

The ordering, and where each failure stops the run:

```mermaid
sequenceDiagram
    participant V as pnpm verify
    participant G as Gate CLI
    participant P as platform.ts
    participant C as cloud.yaml
    participant D as Declaration Modules
    participant Core as @stackra/estate
    participant F as infrastructure/catalog.json

    V->>G: infra:check
    G->>P: import (Platform Configuration + profiles + enrolment)
    G->>Core: validatePlatformConfiguration
    Core-->>G: findings (8.1 8.2 8.3 8.5)
    G->>C: read text, parse top-level keys only
    G->>Core: checkEnrolmentKeys
    Core-->>G: findings (8.6)
    loop each Enrolled Product, ascending by name
        G->>D: dynamic import, under a 60s deadline
        D-->>G: declaration or load error (3.6) or absent (3.5)
        G->>Core: validateDeclaration(declaration, profileSet)
        Core-->>G: findings (Requirements 1 2 5 7 8)
    end
    G->>Core: detectConflicts(ordered set)
    Core-->>G: findings (Requirement 4)
    G->>Core: buildCatalog + serialiseCatalog
    Core-->>G: bytes
    G->>F: read existing bytes, inspect Provenance Marker
    alt marker absent
        G-->>V: fail, path reported, file untouched (6.5 6.6)
    else marker present and bytes differ
        G-->>V: infra:check fails naming first differing identity (6.4);<br/>infra:generate rewrites (6.3)
    else marker present and bytes equal
        G-->>V: exit 0 (9.4)
    end
```

### Dependency direction

- `services/<product>/infrastructure.ts` and `infrastructure/platform.ts` import
  `@stackra/estate` and nothing else. They are data with types on it.
- `tools/infrastructure/*.mjs` imports `@stackra/estate` and `node:*` builtins, and nothing
  else. It is the only place a repository path or a product name appears.
- `packages/os/estate` imports **nothing** — not `node:fs`, not `node:path`, not `node:process`,
  and no workspace member. This is stronger than the tier rule requires and it is deliberate:
  a core that cannot read a file cannot accidentally become the shell, and Property 42
  (hermeticity) is then a structural fact about the import graph rather than a runtime
  assertion.
- Nothing imports a Declaration Module except the Gate CLI, and it does so by dynamic import
  under a deadline.
- The tier direction (`tier:lib` never depends on `tier:service` or `tier:app`) is enforced by
  Turborepo `boundaries` and the per-member `turbo.jsonc` tag, as for every other member.
  `packages/os/estate` is `tier:lib`; the `tools/` tree carries no tag because it is outside the
  workspace.

## Components

### 1. Estate Package — `@stackra/estate`

**Responsibility:** hold the Infrastructure Declaration shape and every rule stated over it, as
pure total functions.

**Location:** `packages/os/estate/`. Platform tier, scope `@stackra` (ADR-0024: the root decides
the scope), tag `tier:lib`. The platform archetype under ADR-0036 — grouped by subject like
`@stackra/contracts`, with no `presentation/` and no four layers. The name is `estate` and not
`infrastructure` for the reason in the research summary; Open Question 2 records the ADR-0007
amendment it needs.

**Folder structure:**

```
packages/os/estate/
├── package.json
├── tsconfig.json
├── turbo.jsonc                                    ← tier:lib tag
├── vitest.config.ts
├── README.md
├── AGENTS.md
├── CHANGELOG.md
├── LICENSE
└── src/
    ├── declaration/
    │   ├── canonical-environment.type.ts          ← union, not enum: erasable syntax
    │   ├── ownership-class.type.ts
    │   ├── edge-exposure.type.ts
    │   ├── domain-entry.interface.ts
    │   ├── environment-entry.interface.ts
    │   ├── declaration-metadata.interface.ts
    │   ├── infrastructure-declaration.interface.ts
    │   ├── define-infrastructure.ts               ← the define*() factory
    │   ├── canonical-environments.ts              ← the three names, frozen, for messages
    │   ├── ownership-classes.ts
    │   ├── edge-exposures.ts
    │   ├── __tests__/
    │   │   ├── define-infrastructure.test.ts
    │   │   └── declaration-round-trip.property.test.ts
    │   └── index.ts
    ├── platform/
    │   ├── platform-configuration.interface.ts
    │   ├── environment-configuration.interface.ts
    │   ├── security-profile-set.interface.ts
    │   ├── secret-reference.type.ts
    │   ├── define-platform-configuration.ts       ← the define*() factory
    │   ├── __tests__/
    │   └── index.ts
    ├── finding/
    │   ├── finding.interface.ts
    │   ├── finding-code.type.ts                   ← the closed code union
    │   ├── severity.type.ts
    │   ├── locus.interface.ts
    │   ├── __tests__/
    │   └── index.ts
    ├── validate/
    │   ├── validate-declaration.ts
    │   ├── validate-platform-configuration.ts
    │   ├── validate-hostname.ts
    │   ├── validate-resource-name.ts
    │   ├── detect-credential-value.ts
    │   ├── detect-provider-value.ts
    │   ├── check-enrolment-keys.ts                ← criterion 8.6, over parsed key names only
    │   ├── __tests__/
    │   └── index.ts
    ├── conflict/
    │   ├── detect-conflicts.ts
    │   ├── is-subdomain-of.ts
    │   ├── __tests__/
    │   └── index.ts
    ├── identity/
    │   ├── resource-identity.type.ts
    │   ├── resource-kind.type.ts
    │   ├── declared-resource.interface.ts
    │   ├── compose-resource-identity.ts
    │   ├── collect-declared-resources.ts
    │   ├── __tests__/
    │   └── index.ts
    ├── catalog/
    │   ├── infrastructure-catalog.interface.ts
    │   ├── catalog-resource.interface.ts
    │   ├── provenance-marker.interface.ts
    │   ├── build-catalog.ts
    │   ├── serialise-catalog.ts
    │   ├── read-provenance-marker.ts
    │   ├── first-difference.ts                    ← criterion 6.4's "first differing identity"
    │   ├── __tests__/
    │   └── index.ts
    └── index.ts                                   ← public barrel, names every re-export
```

**Interface:**

```typescript
/** One of exactly three environment names. A union, not an enum: Node's native type
 *  stripping accepts only erasable syntax, and a Declaration Module is loaded by it. */
export type CanonicalEnvironment = "development" | "staging" | "production";

/** Who owns a declared resource. Absent on a declaration means `application` (1.3). */
export type OwnershipClass = "platform" | "application" | "tenant" | "external";

/** Declared reachability of a Domain Entry. */
export type EdgeExposure = "public" | "internal";

/** A declared hostname and the purpose it serves, within one Canonical Environment. */
export interface DomainEntry {
  /** Slug identifying this entry within its environment entry; `[a-z0-9-]+` (5.5).
   *  Distinct from `hostname` because a resource name may not contain a dot. */
  readonly name: string;
  /** Lowercase hostname, at least two dot-separated labels, `[a-z0-9.-]+` (2.3, 2.4). */
  readonly hostname: string;
  /** Why this hostname exists. Required (2.5). */
  readonly purpose: string;
  readonly exposure: EdgeExposure;
  /** Overrides the declaration's Ownership Class for this entry only. */
  readonly ownership?: OwnershipClass;
}

/** One Canonical Environment's entry. Independent of every other environment's entry (1.2). */
export interface EnvironmentEntry {
  readonly domains: readonly DomainEntry[];
  /** Names resolved against the Security Profile Set; never a rule body (7.2, 7.4). */
  readonly securityProfiles: readonly string[];
}

export interface DeclarationMetadata {
  readonly description?: string;
  readonly owningTeam?: string;
  readonly repository?: string;
}

/** One Product's provider-neutral statement of the infrastructure it requires. */
export interface InfrastructureDeclaration {
  readonly product: string;
  readonly ownership?: OwnershipClass;
  readonly environments: Partial<Record<CanonicalEnvironment, EnvironmentEntry>>;
  readonly metadata?: DeclarationMetadata;
}

/**
 * Records one Infrastructure Declaration. Performs no validation — validation is a separate
 * total function so that a malformed declaration is a Finding rather than a thrown error, and
 * so that criterion 9.6 (report every finding before exiting) is achievable.
 *
 * @param declaration the declaration as authored
 * @returns the same declaration, frozen, with `ownership` defaulted to `"application"` (1.3)
 */
export declare function defineInfrastructure(
  declaration: InfrastructureDeclaration,
): Readonly<InfrastructureDeclaration> & { readonly ownership: OwnershipClass };

/**
 * Validates one Infrastructure Declaration in isolation from every other one.
 *
 * @param declaration the declaration to check
 * @param profileNames every name held in the Security Profile Set, for 7.2 and 7.3
 * @returns every Finding, in source order; empty when the declaration satisfies the shape (2.1)
 */
export declare function validateDeclaration(
  declaration: InfrastructureDeclaration,
  profileNames: readonly string[],
): readonly Finding[];

/**
 * Detects the contradictions visible only across two or more declarations.
 *
 * @param declarations the loaded set, already ordered ascending by product name (3.2)
 * @returns every Finding of severity `conflict`, plus the `report` Findings of criterion 4.7
 */
export declare function detectConflicts(
  declarations: readonly InfrastructureDeclaration[],
): readonly Finding[];

/**
 * Composes the deterministic identity of one declared resource (5.1).
 *
 * @returns `<product>/<environment>/<kind>/<name>` — the four fields in that order
 */
export declare function composeResourceIdentity(
  product: string,
  environment: CanonicalEnvironment,
  kind: ResourceKind,
  name: string,
): ResourceIdentity;

/**
 * Builds the Infrastructure Catalog from a successful collection. Every value in the result
 * is derived from `declarations` or from `platform` and none originates here (5.4).
 */
export declare function buildCatalog(
  declarations: readonly InfrastructureDeclaration[],
  platform: PlatformConfiguration,
  marker: ProvenanceMarker,
): InfrastructureCatalog;

/**
 * Serialises a catalog to the exact bytes written to disk: resources ordered ascending by
 * Resource Identity (5.3), two-space indentation, one trailing newline, no timestamp and no
 * absolute path — which is what makes Property 24 hold.
 */
export declare function serialiseCatalog(catalog: InfrastructureCatalog): string;

/** Returns the first Resource Identity at which two serialised catalogs differ (6.4). */
export declare function firstDifference(
  onDisk: InfrastructureCatalog,
  fresh: InfrastructureCatalog,
): ResourceIdentity | undefined;
```

**Behaviour:**

Validation walks the declaration once and accumulates; it never throws and never short-circuits,
because criterion 9.6 requires every finding of a run to be reported.

```
function validateDeclaration(declaration, profileNames):
    findings = []
    if declaration.environments has no key:
        emit rejection INFRA_ENV_EMPTY at product, naming the product          # 1.6
    for each stated key E in declaration.environments:
        if E not in CANONICAL_ENVIRONMENTS:
            emit rejection INFRA_ENV_UNKNOWN naming E and all three names      # 1.5
            continue
        entry = declaration.environments[E]
        for each profile reference R in entry.securityProfiles:
            if R is a rule expression, a threshold or an address list:
                emit rejection INFRA_PROFILE_BODY_INLINE naming the field      # 7.4
            else if R not in profileNames:
                emit rejection INFRA_PROFILE_UNRESOLVED naming R and profileNames  # 7.3
        for each domain entry D in entry.domains:
            if D.name does not match ^[a-z0-9-]+$:
                emit rejection INFRA_RESOURCE_NAME_GRAMMAR naming D.name       # 5.5
            if D.hostname has fewer than two dot-separated labels
               or contains a character outside [a-z0-9.-]:
                emit rejection INFRA_HOSTNAME_GRAMMAR naming D.hostname        # 2.3 2.4
            if D.purpose is absent or empty:
                emit rejection INFRA_PURPOSE_MISSING naming D.hostname         # 2.5
            if D.exposure not in EDGE_EXPOSURES:
                emit rejection INFRA_EXPOSURE_UNKNOWN naming the value
                              and both accepted values                         # 2.6
            if D.exposure is "public" and entry.securityProfiles is empty:
                emit report INFRA_PUBLIC_UNGUARDED naming D                    # 7.5
            if D holds a provider-specific value:
                emit rejection INFRA_PROVIDER_VALUE naming the field           # 1.7
    if declaration.ownership is stated and not in OWNERSHIP_CLASSES:
        emit rejection INFRA_OWNERSHIP_UNKNOWN naming the value
                      and all four classes                                     # 2.7
    for each leaf field F of declaration:
        if F's value looks like a Credential Value:
            emit rejection INFRA_CREDENTIAL_VALUE naming F's path              # 8.4
    every emitted finding carries field name, rejected value and correction    # 2.2
    return findings
```

Conflict detection builds three indexes over the ordered set and reads them; the order of the
checks is fixed so that two runs over the same set emit findings in the same order, which
Property 24 needs.

```
function detectConflicts(declarations):
    findings = []
    byProduct  = group declarations by product name
    byHostname = group every domain entry of every declaration by hostname
    byIdentity = group every declared resource by composeResourceIdentity(...)

    for each product name P with count >= 2 in byProduct:
        emit conflict INFRA_DUPLICATE_PRODUCT naming P and the count           # 4.2

    for each hostname H in byHostname with two or more entries:
        classes = distinct effective ownership classes of those entries
        if classes has more than one member:
            emit conflict INFRA_OWNERSHIP_DISAGREEMENT naming H and each class # 4.4
        nonExternal = entries of H whose effective ownership is not "external"
        for each entry of H whose ownership is "external":
            emit report INFRA_EXTERNAL_EXCLUDED naming H                       # 4.7
        if nonExternal has two or more entries:
            if two of them share a Canonical Environment:
                emit conflict INFRA_DUPLICATE_HOSTNAME naming H
                              and the product of each                          # 4.3
            else:
                emit conflict INFRA_DUPLICATE_HOSTNAME naming H
                              and each Canonical Environment name              # 4.8

    for each identity I in byIdentity with two or more resources:
        emit conflict INFRA_DUPLICATE_IDENTITY naming I and each product       # 4.5

    for each entry A with effective ownership "application":
        for each entry B with effective ownership "platform"
              where B.product != A.product:
            if A.hostname is a proper subdomain of B.hostname:
                emit conflict INFRA_PLATFORM_SUBTREE naming both hostnames
                              and both products                                # 4.6
    return findings                                                            # empty set => 4.1
```

`isSubdomainOf(child, parent)` compares label arrays from the right and requires a strictly
longer child, so `api.figentra.com` is a subdomain of `figentra.com` and `notfigentra.com` is
not — a string `endsWith` would get the second case wrong, which is why this is its own file
with its own tests.

**Failure modes:** none. The package performs no I/O, so it has no dependency that can be
unavailable. Every function is total: a malformed input produces Findings, never a throw. The
one exception is `composeResourceIdentity`, which is called only on values the validator has
already accepted.

### 2. Declaration Module — `services/<product>/infrastructure.ts`

**Responsibility:** state one Product's infrastructure intent.

**Location:** `services/<product>/infrastructure.ts`, beside `services/<product>/encore.app`.
ADR-0031 places infrastructure declarations in the service tree; ADR-0033 makes
`services/<product>/` the product-application scope, which is the scope `requirements.md`'s
Glossary fixes ("Exactly one per Enrolled Product"). The product root is a container directory,
not a workspace member — the same status `services/<product>/encore.app` already has — so this
file adds no package, no manifest and no tier tag.

**Folder structure:**

```
services/figentra/
├── encore.app                  ← spec 007's Application Manifest; does not exist yet
└── infrastructure.ts           ← this spec's Declaration Module
services/academorix/
├── encore.app
└── infrastructure.ts
```

**Interface:** the module's default export is an `InfrastructureDeclaration`. Worked example,
which is the shape a Declaration Author copies:

```typescript
/**
 * @module services/figentra/infrastructure
 *
 * Purpose: the infrastructure the Figentra product requires, per canonical environment.
 * Boundary: declares intent only; provisions nothing and names no provider.
 * Runtime: node
 * Governing contract: .agents/specs/009-infrastructure-declaration/design.md, ADR-0031
 */
import { defineInfrastructure } from "@stackra/estate";

export default defineInfrastructure({
  product: "figentra",
  ownership: "platform",
  metadata: {
    description: "Figentra's public surfaces and internal control plane.",
    owningTeam: "platform",
  },
  environments: {
    production: {
      securityProfiles: ["public-edge-baseline"],
      domains: [
        {
          name: "landing",
          hostname: "figentra.com",
          purpose: "Marketing site",
          exposure: "public",
        },
        {
          name: "console",
          hostname: "console.figentra.com",
          purpose: "Operator console",
          exposure: "public",
        },
      ],
    },
  },
});
```

**Behaviour:** none. It is data. The `defineInfrastructure` call exists to give the author
inference and to apply the ownership default; it performs no validation, so an author's editor
shows a type error for a wrong field and the gate shows a Finding for a wrong value.

**Failure modes:** a module that throws on import, or that has no default export, or whose
default export is not an object, is a load failure — criterion 3.6, code `INFRA_LOAD_FAILED`,
carrying the product name and the raised error text.

### 3. Platform Configuration Module — `infrastructure/platform.ts`

**Responsibility:** hold the one central record — provider account identifiers, regions and
platform defaults per environment, the Security Profile Set, and the Enrolled Product list.

**Location:** `infrastructure/platform.ts`, a new root directory. It is **not** named
`cloud.yaml` and does not extend the root `cloud.yaml`, which answers `requirements.md`'s Open
Question 1 in the only way that removes the hazard it names: two files with one name in one
repository is avoided by not reusing the name, and the "unrecognised top-level key parses
cleanly and does nothing" trap is avoided by not putting this content in a file whose reader has
that behaviour. Criterion 8.6 then closes the trap from the other side, by making the Gate fail
on any top-level key of `cloud.yaml` its reader does not recognise.

The Enrolled Product list lives here rather than in `cloud.yaml` because the two records answer
different questions (`requirements.md` Assumption 4) and because criterion 8.7 requires the
Collector to read the Deployable Enrolment Record without altering it — a record it only reads
for the strict-key check is a record it cannot grow a second schema in.

**Folder structure:**

```
infrastructure/
├── README.md                   ← what this directory is; one paragraph
├── platform.ts                 ← the Platform Configuration Module
└── catalog.json                ← GENERATED by pnpm infra:generate; never hand-edited
```

**Interface:**

```typescript
/** Per-environment central configuration. Holds no hostname and no security profile
 *  reference for any product — criterion 8.5 makes that a gate failure. */
export interface EnvironmentConfiguration {
  /** The infrastructure provider's account identifier. An identifier, never a credential. */
  readonly accountId: string;
  readonly region: string;
  readonly defaults: Readonly<Record<string, string | number | boolean>>;
}

/** The name under which a Credential Value is held in the vault, carrying no part of it. */
export type SecretReference = `/${string}`;

export interface PlatformConfiguration {
  /** Every Product subject to infrastructure collection. Explicit, never a filesystem glob. */
  readonly products: readonly string[];
  readonly environments: Readonly<Record<CanonicalEnvironment, EnvironmentConfiguration>>;
  /** One definition per named security profile, shared across Products (7.1). The body is
   *  opaque here: its content is a security decision with its own owner and review. */
  readonly securityProfiles: Readonly<Record<string, SecurityProfileDefinition>>;
  /** Each credential the infrastructure work requires, named by Secret Reference only (8.2). */
  readonly secrets: Readonly<Record<string, SecretReference>>;
}
```

**Behaviour:** data, like a Declaration Module. `definePlatformConfiguration()` freezes and
returns.

**Failure modes:** absent, unimportable, or missing a Canonical Environment — each a
`rejection` Finding from `validatePlatformConfiguration`, reported and non-zero.

### 4. Infrastructure Gate CLI — `tools/infrastructure/`

**Responsibility:** resolve, load, order, sequence, write and exit. No rule of its own.

**Location:** `tools/infrastructure/`, outside every workspace glob, modelled on
`tools/scripts/ci/generate.mjs` (the `--check` drift idiom) and
`tools/scripts/validate-repository.mjs` (accumulate findings, print all, set `process.exitCode`
once). It is `.mjs` and imports only `node:*` and `@stackra/estate`.

One difference from its two models must be stated rather than discovered: those scripts are
dependency-free so CI can run them **before** `pnpm install`. This one imports a workspace
package, so it runs in the post-install band. `pnpm verify` is already post-install — its first
clause is `turbo run … build` — so joining `verify` costs nothing; what it cannot do is join
CI's pre-install stage. Open Question 6 records that a reviewer may want it there instead.

**Folder structure:**

```
tools/infrastructure/
├── README.md                   ← what the gate is, and the one-line reason it is post-install
├── gate.mjs                    ← entry point; --check | --write; owns exit status
├── load.mjs                    ← Declaration Collector: enrolment -> ordered declarations
├── read-enrolment.mjs          ← reads cloud.yaml's top-level keys only, never writes it
├── write-catalog.mjs           ← Catalog Writer: marker inspection, compare, write
└── __tests__/
    ├── gate.test.ts            ← over a fixture repository root
    └── fixtures/
        ├── clean/              ← one valid product, catalog current
        ├── drifted/            ← catalog carries a marker and differs
        ├── conflicted/         ← two products, one hostname
        └── hand-authored/      ← a file at the catalog path with no marker
```

**Interface:**

```
pnpm infra:check      node tools/infrastructure/gate.mjs --check
pnpm infra:generate   node tools/infrastructure/gate.mjs --write
```

`--check` never writes. `--write` writes only when every prior phase produced no `rejection` and
no `conflict`. Both print every Finding.

**Behaviour:**

```
function gate(mode):
    findings = []
    platform = import infrastructure/platform.ts            # absent => fail, report path
    findings += validatePlatformConfiguration(platform)     # 8.1 8.2 8.3 8.5
    findings += checkEnrolmentKeys(topLevelKeysOf(cloud.yaml))   # 8.6; cloud.yaml never written

    declarations = []
    deadline = now + 60 seconds
    for product in sort(platform.products):                 # 3.2, ascending lexicographic
        if now > deadline:
            emit rejection INFRA_COLLECTION_TIMEOUT naming product; break      # 10.2
        path = services/<product>/infrastructure.ts
        if path does not exist:
            emit rejection INFRA_DECLARATION_MISSING naming product; continue  # 3.5
        try d = default export of dynamic import(path)
        catch e: emit rejection INFRA_LOAD_FAILED naming product and e.message; continue  # 3.6
        if d.product not in platform.products:
            emit rejection INFRA_PRODUCT_NOT_ENROLLED naming d.product         # 3.7
        findings += validateDeclaration(d, keysOf(platform.securityProfiles))  # 3.3
        declarations.append(d)
    report count(declarations) and each product name                           # 3.4

    findings += detectConflicts(declarations)               # 3.3 guarantees this is last
    fresh = serialiseCatalog(buildCatalog(declarations, platform, marker))

    onDisk = read infrastructure/catalog.json, or absent
    if onDisk exists and has no Provenance Marker:
        emit rejection INFRA_CATALOG_CONFLICT naming the path                  # 6.6
        leave the file untouched                                              # 6.5
    else if onDisk exists and bytes differ from fresh:
        if mode is --check: emit conflict INFRA_CATALOG_DRIFT naming
                            firstDifference(onDisk, fresh)                     # 6.4
        if mode is --write and no rejection and no conflict so far: write fresh
    else if onDisk is absent:
        if mode is --write: write fresh
        else: emit conflict INFRA_CATALOG_DRIFT naming the path

    print every finding                                                        # 9.5 9.6
    exit 0 if no rejection and no conflict, else 1                             # 9.2 9.3 9.4
```

**Failure modes:** an unreadable `platform.ts` fails the run before any declaration is loaded,
so a broken central record cannot be reported as sixty product-level findings. An import that
hangs is bounded by the 60-second deadline, which is checked between products rather than inside
one — Open Question 7 records that a single module hanging forever defeats a between-products
check, and names the fix.

### 5. Repository wiring — existing files, changed

**Responsibility:** make the gate part of the repository's one verification run.

**Location:** four existing files; no new member.

| File                                    | Change                                                                                                  |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `package.json`                          | add `infra:check` and `infra:generate`; append `&& pnpm infra:check` to `verify`, after `pnpm ci:check` |
| `package.json` `devDependencies`        | add `"@stackra/estate": "workspace:*"` so the `tools/` script resolves it                               |
| `tools/scripts/validate-repository.mjs` | add `infrastructure/platform.ts` to `REQUIRED_ROOT_FILES`, with its reason                              |
| `.gitlab-ci.yml`                        | the gate runs inside the existing `verify` job; no new stage                                            |

## Data Model

There is no database. The durable artefacts are three files: two hand-authored definitions and
one generated catalog. The source of truth is the Declaration Modules plus the Platform
Configuration Module; the catalog is derived and, per ADR-0023, is never the source of truth.

```mermaid
erDiagram
    PLATFORM_CONFIGURATION ||--o{ ENVIRONMENT_CONFIGURATION : "one per canonical environment"
    PLATFORM_CONFIGURATION ||--o{ SECURITY_PROFILE : "the Security Profile Set"
    PLATFORM_CONFIGURATION ||--o{ ENROLLED_PRODUCT : "enrols"
    ENROLLED_PRODUCT ||--|| INFRASTRUCTURE_DECLARATION : "has exactly one"
    INFRASTRUCTURE_DECLARATION ||--o{ ENVIRONMENT_ENTRY : "states"
    ENVIRONMENT_ENTRY ||--o{ DOMAIN_ENTRY : "holds"
    ENVIRONMENT_ENTRY }o--o{ SECURITY_PROFILE : "references by name"
    DOMAIN_ENTRY ||--|| CATALOG_RESOURCE : "produces"
    INFRASTRUCTURE_CATALOG ||--o{ CATALOG_RESOURCE : "orders by identity"

    INFRASTRUCTURE_DECLARATION {
        string product PK
        string ownership
        string description
        string owningTeam
        string repository
    }
    ENVIRONMENT_ENTRY {
        string product FK
        string environment PK
    }
    DOMAIN_ENTRY {
        string name PK
        string hostname
        string purpose
        string exposure
        string ownership
    }
    CATALOG_RESOURCE {
        string identity PK
        string product
        string environment
        string kind
        string name
        string ownership
    }
```

| Field                                    | Type                                                      | Nullable | Meaning                                                                     | Mutable after write                                                                          |
| ---------------------------------------- | --------------------------------------------------------- | -------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `InfrastructureDeclaration.product`      | `string`                                                  | no       | Which Product this declaration speaks for; must be an Enrolled Product      | no — changing it is a new declaration, and 3.7 catches a rename                              |
| `InfrastructureDeclaration.ownership`    | `OwnershipClass`                                          | yes      | Default owner of every resource this declaration states                     | yes, by editing the file; the gate re-derives everything                                     |
| `InfrastructureDeclaration.environments` | `Partial<Record<CanonicalEnvironment, EnvironmentEntry>>` | no       | The per-environment entries; at least one key required by 1.6               | yes                                                                                          |
| `InfrastructureDeclaration.metadata`     | `DeclarationMetadata`                                     | yes      | Description, owning team, repository reference — human context only         | yes                                                                                          |
| `EnvironmentEntry.domains`               | `DomainEntry[]`                                           | no       | Every hostname this Product answers on in this environment                  | yes                                                                                          |
| `EnvironmentEntry.securityProfiles`      | `string[]`                                                | no       | Names resolved against the Security Profile Set; may be empty (7.5 reports) | yes                                                                                          |
| `DomainEntry.name`                       | `string` `[a-z0-9-]+`                                     | no       | The resource name segment of the Resource Identity                          | no in effect — changing it changes the identity, which 4.5 and the catalog diff both surface |
| `DomainEntry.hostname`                   | `string`                                                  | no       | The hostname itself, lowercase, at least two labels                         | yes                                                                                          |
| `DomainEntry.purpose`                    | `string`                                                  | no       | Why the hostname exists; the field a reviewer reads first                   | yes                                                                                          |
| `DomainEntry.exposure`                   | `EdgeExposure`                                            | no       | Whether the public internet can reach it                                    | yes — and it is the field a reviewer must look at every time                                 |
| `DomainEntry.ownership`                  | `OwnershipClass`                                          | yes      | Overrides the declaration's class for this entry; absent means inherit      | yes                                                                                          |
| `CatalogResource.identity`               | `ResourceIdentity`                                        | no       | `<product>/<environment>/<kind>/<name>`                                     | no — it is derived, and a change to it is a delete plus an add                               |
| `CatalogResource.ownership`              | `OwnershipClass`                                          | no       | The effective class, recorded alongside the identity by 6.7                 | no — derived                                                                                 |
| `InfrastructureCatalog.generatedBy`      | `string`                                                  | no       | The Provenance Marker: the command that produced this file (6.2)            | no — rewriting it by hand turns drift into conflict                                          |

**The Domain Entry Name is a design addition, and it is one `requirements.md` did not ask for.**
Criterion 5.1 composes a Resource Identity from a resource _name_, and criterion 5.5 forbids any
character outside `[a-z0-9-]` in that name — which excludes the dot, and therefore excludes the
hostname. Deriving the name from the hostname by substituting hyphens for dots would make
`a.b.com` and `a-b.com` collide under criterion 4.5 while being genuinely different hostnames, so
the name has to be stated. It is required, validated by Property 11, and recorded as a
requirements gap in Open Question 9.

### Migrations

No schema changes. The file-level rollout has one ordering constraint and one safety property:

1. `packages/os/estate` is created and passes `pnpm verify` on its own — it imports nothing, so
   it can land alone.
2. `infrastructure/platform.ts` is created with `products: []` and the three environments.
3. `tools/infrastructure/` is created; `infra:check` is added to `package.json` but **not yet**
   to `verify`.
4. `pnpm infra:generate` writes `infrastructure/catalog.json` for the first time, with an empty
   resource list and a Provenance Marker.
5. `&& pnpm infra:check` is appended to `verify`, and `infrastructure/platform.ts` is added to
   `REQUIRED_ROOT_FILES`.

Steps 1–4 are invisible to every existing check, so any prefix of them leaves `pnpm verify`
green. Step 5 is the only one that can turn the build red, and it is last by construction. A
product is enrolled afterwards, one at a time, each enrolment being a change to `platform.ts`
plus a new Declaration Module plus a regenerated catalog in one commit.

## Correctness Properties

Property 1: Declaration round-trip

For every Infrastructure Declaration accepted by the Declaration API, every field read back from
the recorded declaration equals the field as stated — the Product name, the Ownership Class, the
set of Canonical Environment entries, and each of the three optional metadata fields — and an
optional metadata field that was not stated reads back as absent rather than as an invented
default.

**Validates: Requirements 1.1, 1.4**

Property 2: Environment entries are independent

For every Infrastructure Declaration and every pair of distinct Canonical Environments stated in
it, the Domain Entry set, the Edge Exposure of each Domain Entry, and the Security Profile
Reference set recorded for one environment are unchanged by any edit to the other environment's
entry.

**Validates: Requirements 1.2**

Property 3: Ownership Class defaulting is total

For every Infrastructure Declaration, the recorded Ownership Class is `application` when the
declaration states none, and is the stated value when the declaration states one of the four
Ownership Class values.

**Validates: Requirements 1.3**

Property 4: Closed sets are decided exhaustively and reported completely

For every value stated where a closed set is required — a Canonical Environment name, an Edge
Exposure, an Ownership Class — the Declaration Validator accepts the value if and only if it is a
member of that set, and every rejection it emits names both the rejected value and every member
of the set.

**Validates: Requirements 1.5, 2.6, 2.7**

Property 5: Every declaration states at least one environment

For every Infrastructure Declaration whose set of Canonical Environment entries is empty, the
Declaration Validator emits a rejection naming the Product name of that Infrastructure
Declaration.

**Validates: Requirements 1.6**

Property 6: Declarations carry references, never contents

For every field of every Infrastructure Declaration that is a Domain Entry, an Edge Exposure or a
Security Profile Reference, the Declaration Validator rejects the Infrastructure Declaration when
the field holds a Provider-Specific Value, a rule expression, a threshold or an address list, and
the rejection names the field holding that value.

**Validates: Requirements 1.7, 7.4**

Property 7: Validation soundness

For every Infrastructure Declaration whose fields satisfy the Infrastructure Declaration shape,
the Declaration Validator reports zero validation findings for that Infrastructure Declaration,
and does so independently of every other Infrastructure Declaration in the loaded set.

**Validates: Requirements 2.1**

Property 8: Every rejection is actionable

For every rejection the Declaration Validator emits, the emitted finding carries the field name,
the rejected value and the correction required.

**Validates: Requirements 2.2**

Property 9: Hostname grammar

For every Domain Entry, the Declaration Validator accepts the hostname if and only if it has at
least two dot-separated labels and every character is a lowercase letter, a digit, a hyphen or a
dot; every rejection names the rejected hostname.

**Validates: Requirements 2.3, 2.4**

Property 10: A Domain Entry states its purpose

For every Domain Entry that omits a purpose, the Declaration Validator rejects the Domain Entry
and the rejection names the hostname of that Domain Entry.

**Validates: Requirements 2.5**

Property 11: Resource name grammar

For every declared resource, the Declaration Validator accepts the resource name if and only if
every character is a lowercase letter, a digit or a hyphen; every rejection names the rejected
resource name.

**Validates: Requirements 5.5**

Property 12: Validation precedes conflict detection

For every collection run, the Declaration Validator's verdict is computed for every loaded
Infrastructure Declaration before the Conflict Detector reads any member of the loaded set.

**Validates: Requirements 3.3**

Property 13: Enrolment and declaration are in bijection

For every collection run, the set of Product names of the loaded Infrastructure Declarations
equals the set of Enrolled Product names: an Enrolled Product holding no Infrastructure
Declaration fails the collection naming that Product, and an Infrastructure Declaration stating a
Product name belonging to no Enrolled Product fails the collection naming the stated Product
name.

**Validates: Requirements 3.1, 3.5, 3.7**

Property 14: Collection order

For every set of Enrolled Products, the sequence in which the Declaration Collector yields the
loaded Infrastructure Declarations is the Product names in ascending lexicographic order,
independent of directory order, enrolment-list order and filesystem enumeration order.

**Validates: Requirements 3.2**

Property 15: The load report is complete

For every completed load, the reported count equals the number of Infrastructure Declarations
loaded, and the reported Product names are exactly the Product names of those Infrastructure
Declarations.

**Validates: Requirements 3.4**

Property 16: A load error is located, never swallowed

For every Infrastructure Declaration whose loading raises an error, the collection fails and the
emitted finding carries both the Product name and the text of the raised error.

**Validates: Requirements 3.6**

Property 17: Conflict detection soundness

For every loaded set of Infrastructure Declarations containing no contradiction, the Conflict
Detector reports zero conflicts.

**Validates: Requirements 4.1**

Property 18: Product identity is unique across the set

For every loaded set in which two or more Infrastructure Declarations state the same Product
name, the Conflict Detector fails the collection and names that Product name together with the
count of Infrastructure Declarations stating it.

**Validates: Requirements 4.2**

Property 19: Hostname uniqueness across the whole set, excluding external

For every pair of Domain Entries in a loaded set whose effective Ownership Class is not
`external`, the two hostnames differ; a repeated hostname fails the collection, naming the
hostname together with the Product name of each Infrastructure Declaration stating it when the
two entries share a Canonical Environment and together with each Canonical Environment name when
they do not; and every Domain Entry whose effective Ownership Class is `external` is excluded
from this check and its hostname is reported.

**Validates: Requirements 4.3, 4.7, 4.8**

Property 20: Ownership agreement per hostname

For every hostname stated by two or more Domain Entries of a loaded set, including entries whose
Ownership Class is `external`, the effective Ownership Class is the same in all of them;
otherwise the collection fails, naming the hostname together with each stated Ownership Class.

**Validates: Requirements 4.4**

Property 21: Resource Identity uniqueness

For every pair of distinct declared resources in a loaded set, the two Resource Identities
differ; a collision fails the collection, naming the Resource Identity together with the Product
name of each Infrastructure Declaration producing it.

**Validates: Requirements 4.5**

Property 22: A platform-owned hostname subtree is not claimed by another product

For every Domain Entry A whose effective Ownership Class is `application` and every Domain Entry
B whose effective Ownership Class is `platform` and whose Infrastructure Declaration states a
different Product name, A's hostname is not a proper subdomain of B's hostname; a violation fails
the collection, naming both hostnames together with the Product name of each.

**Validates: Requirements 4.6**

Property 23: Resource Identity composition

For every declared resource, its Resource Identity is the ordered composition of the Product
name, the Canonical Environment name, the resource kind and the resource name, in that order;
and two declared resources have equal Resource Identities if and only if those four fields are
pairwise equal.

**Validates: Requirements 5.1**

Property 24: Determinism across runs, directories and clocks

For any two runs of the Declaration Collector over an identical source tree, differing in process
working directory, in environment variables, in wall-clock time and in filesystem enumeration
order, the produced output is byte-identical.

**Validates: Requirements 5.2, 5.6**

Property 25: Catalog ordering

For every Infrastructure Catalog produced, every collection within it is in ascending
lexicographic order of Resource Identity.

**Validates: Requirements 5.3**

Property 26: Every catalog value is derived

For every value written into an Infrastructure Catalog other than the Provenance Marker, there
exists a field of a collected Infrastructure Declaration or of the Platform Configuration from
which that value is derived; no value originates in the Catalog Writer.

**Validates: Requirements 5.4**

Property 27: Catalog completeness

For every resource of every collected Infrastructure Declaration, the Infrastructure Catalog
holds exactly one entry, and that entry carries both the resource's Resource Identity and the
resource's Ownership Class.

**Validates: Requirements 6.1, 6.7**

Property 28: Provenance marking

For every Infrastructure Catalog the Catalog Writer produces, the written artifact carries a
Provenance Marker naming the command that produced it.

**Validates: Requirements 6.2**

Property 29: The marker decides drift from conflict

For every file present at the location of the Infrastructure Catalog: when it carries a
Provenance Marker and equals a freshly produced Infrastructure Catalog, the Infrastructure Gate
reports no finding for it; when it carries a Provenance Marker and differs, the Infrastructure
Gate fails naming the first Resource Identity at which the two differ; and when it carries no
Provenance Marker, its content is byte-identical before and after the run and the run fails
naming its path.

**Validates: Requirements 6.3, 6.4, 6.5, 6.6**

Property 30: One definition per profile name, shared

For every name held in the Security Profile Set there is exactly one definition, and for every
Security Profile Reference stating that name in any Infrastructure Declaration, the Declaration
Validator resolves the reference to that same definition.

**Validates: Requirements 7.1, 7.2**

Property 31: An unresolved profile reference names the alternatives

For every Security Profile Reference naming a profile absent from the Security Profile Set, the
Declaration Validator rejects the Infrastructure Declaration and names the unresolved name
together with every name held in the Security Profile Set.

**Validates: Requirements 7.3**

Property 32: Unguarded public exposure is reported and does not fail the run

For every Canonical Environment entry, and for every Domain Entry in it whose Edge Exposure is
`public` and for which that entry states no Security Profile Reference, the Declaration Validator
emits a report naming that Domain Entry; and for every run whose findings are all of this kind,
the Infrastructure Gate's exit status is unchanged by them.

**Validates: Requirements 7.5**

Property 33: The Platform Configuration is complete and names credentials only by reference

For every Canonical Environment, the Platform Configuration holds a provider account identifier,
a deployment region and the platform defaults of that environment; and for every credential the
infrastructure work requires, the Platform Configuration holds a Secret Reference and no part of
the Credential Value.

**Validates: Requirements 8.1, 8.2**

Property 34: No credential value in any declaration or central record

For every field of every Infrastructure Declaration and every field of the Platform
Configuration, the field's value is not a Credential Value; a field holding one fails the run and
the finding names that field.

**Validates: Requirements 8.3, 8.4**

Property 35: Central configuration states no product surface

For every field of the Platform Configuration, the field is not a Domain Entry, an Edge Exposure
or a Security Profile Reference for one Product; a field that is fails the run, naming the
Product name together with the field stating the value.

**Validates: Requirements 8.5**

Property 36: The enrolment record is read strictly and never written

For every run, every top-level key of the Deployable Enrolment Record is one the reader
recognises — an unrecognised key fails the run and names the key — and the bytes of the
Deployable Enrolment Record after the run are identical to its bytes before the run.

**Validates: Requirements 8.6, 8.7**

Property 37: Exit status is exactly the finding set

For every run of the Infrastructure Gate, the exit status is 0 if and only if the Declaration
Validator reported zero rejections, the Conflict Detector reported zero conflicts, and the
Infrastructure Catalog held on disk matches a freshly produced Infrastructure Catalog; in every
other case the exit status is non-zero.

**Validates: Requirements 9.2, 9.3, 9.4**

Property 38: Both outcomes are reported

For every run of the Infrastructure Gate, the emitted report states the outcome of the
Declaration Validator and the outcome of the Conflict Detector.

**Validates: Requirements 9.1**

Property 39: Every finding is located

For every finding the Infrastructure Gate emits, the finding carries the Product name, the
Canonical Environment name, and either the field name or the Resource Identity the finding
concerns.

**Validates: Requirements 9.5**

Property 40: No early exit

For every run producing one or more findings, every finding of that run is emitted before the
process exits.

**Validates: Requirements 9.6**

Property 41: Bounded termination, with the location of the overrun

For every collection run, the run terminates; a run that has not completed within 60 seconds
fails the collection and names the Product whose Infrastructure Declaration was being loaded when
the limit was reached.

**Validates: Requirements 10.2**

Property 42: Hermeticity

For every run of the Infrastructure Gate, the set of resources read is a subset of the repository
source tree, the Platform Configuration and the Deployable Enrolment Record, and no network
endpoint is reached.

**Validates: Requirements 10.3**

### Requirement coverage

| Requirement | Criterion | Classification | Covered by                                                   |
| ----------- | --------- | -------------- | ------------------------------------------------------------ |
| 1           | 1.1       | Universal      | Property 1                                                   |
| 1           | 1.2       | Universal      | Property 2                                                   |
| 1           | 1.3       | Universal      | Property 3                                                   |
| 1           | 1.4       | Universal      | Property 1                                                   |
| 1           | 1.5       | Universal      | Property 4                                                   |
| 1           | 1.6       | Universal      | Property 5                                                   |
| 1           | 1.7       | Universal      | Property 6                                                   |
| 2           | 2.1       | Universal      | Property 7                                                   |
| 2           | 2.2       | Universal      | Property 8                                                   |
| 2           | 2.3       | Universal      | Property 9                                                   |
| 2           | 2.4       | Universal      | Property 9                                                   |
| 2           | 2.5       | Universal      | Property 10                                                  |
| 2           | 2.6       | Universal      | Property 4                                                   |
| 2           | 2.7       | Universal      | Property 4                                                   |
| 3           | 3.1       | Universal      | Property 13                                                  |
| 3           | 3.2       | Universal      | Property 14                                                  |
| 3           | 3.3       | Universal      | Property 12                                                  |
| 3           | 3.4       | Universal      | Property 15                                                  |
| 3           | 3.5       | Universal      | Property 13                                                  |
| 3           | 3.6       | Universal      | Property 16                                                  |
| 3           | 3.7       | Universal      | Property 13                                                  |
| 4           | 4.1       | Universal      | Property 17                                                  |
| 4           | 4.2       | Universal      | Property 18                                                  |
| 4           | 4.3       | Universal      | Property 19 · demo case `contested-hostname`                 |
| 4           | 4.4       | Universal      | Property 20                                                  |
| 4           | 4.5       | Universal      | Property 21                                                  |
| 4           | 4.6       | Universal      | Property 22                                                  |
| 4           | 4.7       | Universal      | Property 19                                                  |
| 4           | 4.8       | Universal      | Property 19                                                  |
| 5           | 5.1       | Universal      | Property 23                                                  |
| 5           | 5.2       | Universal      | Property 24                                                  |
| 5           | 5.3       | Universal      | Property 25                                                  |
| 5           | 5.4       | Universal      | Property 26                                                  |
| 5           | 5.5       | Universal      | Property 11                                                  |
| 5           | 5.6       | Universal      | Property 24                                                  |
| 6           | 6.1       | Universal      | Property 27                                                  |
| 6           | 6.2       | Universal      | Property 28                                                  |
| 6           | 6.3       | Universal      | Property 29                                                  |
| 6           | 6.4       | Universal      | Property 29 · demo case `catalog-drift`                      |
| 6           | 6.5       | Universal      | Property 29                                                  |
| 6           | 6.6       | Universal      | Property 29                                                  |
| 6           | 6.7       | Universal      | Property 27                                                  |
| 7           | 7.1       | Universal      | Property 30                                                  |
| 7           | 7.2       | Universal      | Property 30                                                  |
| 7           | 7.3       | Universal      | Property 31                                                  |
| 7           | 7.4       | Universal      | Property 6                                                   |
| 7           | 7.5       | Universal      | Property 32                                                  |
| 8           | 8.1       | Universal      | Property 33                                                  |
| 8           | 8.2       | Universal      | Property 33                                                  |
| 8           | 8.3       | Universal      | Property 34                                                  |
| 8           | 8.4       | Universal      | Property 34 · demo case `credential-in-declaration`          |
| 8           | 8.5       | Universal      | Property 35                                                  |
| 8           | 8.6       | Universal      | Property 36                                                  |
| 8           | 8.7       | Universal      | Property 36                                                  |
| 9           | 9.1       | Universal      | Property 38                                                  |
| 9           | 9.2       | Universal      | Property 37                                                  |
| 9           | 9.3       | Universal      | Property 37                                                  |
| 9           | 9.4       | Universal      | Property 37 · demo case `clean-run-exits-zero`               |
| 9           | 9.5       | Universal      | Property 39                                                  |
| 9           | 9.6       | Universal      | Property 40                                                  |
| 10          | 10.1      | Example        | Testing Strategy, case `ten-declarations-under-five-seconds` |
| 10          | 10.2      | Universal      | Property 41                                                  |
| 10          | 10.3      | Universal      | Property 42                                                  |

Sixty-three criteria, sixty-three rows, each appearing exactly once.

## Error Handling

Nothing in this design throws across a component boundary. The Estate Package's functions are
total and return Findings; the Gate CLI converts an exception raised by a dynamic import into a
Finding and continues. That choice is forced by criterion 9.6: a run must report every finding
before exiting, which a throw-on-first-problem design cannot do.

A caller — the Gate, a test, or a future provisioning step — branches on `Finding.code`, never on
`Finding.message`. The codes are a closed union in `finding-code.type.ts`, so adding one is a
type change that every exhaustive switch sees.

### Error hierarchy

```mermaid
graph TD
    F["Finding<br/>code: INFRA_*<br/>severity · locus · message"] --> R["severity: rejection<br/>one declaration or the central record is wrong"]
    F --> C["severity: conflict<br/>two declarations contradict, or the catalog drifted"]
    F --> A["severity: report<br/>advisory; never changes exit status"]
    R --> R1["INFRA_ENV_UNKNOWN · INFRA_ENV_EMPTY<br/>INFRA_EXPOSURE_UNKNOWN · INFRA_OWNERSHIP_UNKNOWN"]
    R --> R2["INFRA_HOSTNAME_GRAMMAR · INFRA_PURPOSE_MISSING<br/>INFRA_RESOURCE_NAME_GRAMMAR"]
    R --> R3["INFRA_PROVIDER_VALUE · INFRA_PROFILE_BODY_INLINE<br/>INFRA_PROFILE_UNRESOLVED · INFRA_CREDENTIAL_VALUE"]
    R --> R4["INFRA_DECLARATION_MISSING · INFRA_LOAD_FAILED<br/>INFRA_PRODUCT_NOT_ENROLLED · INFRA_COLLECTION_TIMEOUT"]
    R --> R5["INFRA_PLATFORM_CONFIG_INCOMPLETE<br/>INFRA_PLATFORM_CONFIG_PRODUCT_FIELD<br/>INFRA_ENROLMENT_UNKNOWN_KEY · INFRA_CATALOG_CONFLICT"]
    C --> C1["INFRA_DUPLICATE_PRODUCT · INFRA_DUPLICATE_HOSTNAME<br/>INFRA_OWNERSHIP_DISAGREEMENT · INFRA_DUPLICATE_IDENTITY<br/>INFRA_PLATFORM_SUBTREE · INFRA_CATALOG_DRIFT"]
    A --> A1["INFRA_PUBLIC_UNGUARDED · INFRA_EXTERNAL_EXCLUDED"]
```

```typescript
/** One machine-readable result. A caller branches on `code`, never on `message`. */
export interface Finding {
  readonly code: FindingCode;
  readonly severity: "rejection" | "conflict" | "report";
  /** Criterion 9.5: every finding says where it is. */
  readonly locus: Locus;
  /** Criterion 2.2: the rejected value and the correction required, in prose. */
  readonly message: string;
}

export interface Locus {
  readonly product: string;
  readonly environment?: CanonicalEnvironment;
  /** Dotted path into the declaration, e.g. `environments.production.domains[1].hostname`. */
  readonly field?: string;
  readonly identity?: ResourceIdentity;
}
```

| Failure                                              | Detection                                        | Response                                                   | Caller sees                                        | Retryable                      |
| ---------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------- | -------------------------------------------------- | ------------------------------ |
| A declared value is outside a closed set             | membership test in `validateDeclaration`         | reject the declaration; continue validating the rest of it | `rejection`, the value and every member of the set | No                             |
| A hostname or resource name breaks its grammar       | regular expression at the field                  | reject the entry; continue                                 | `rejection`, the rejected string                   | No                             |
| A Security Profile Reference does not resolve        | lookup against `platform.securityProfiles` keys  | reject; continue                                           | `rejection`, the name and every available name     | No                             |
| A field holds something that looks like a credential | shape heuristics in `detect-credential-value.ts` | reject; **never echo the value**, only the field path      | `rejection`, the field path and no value           | No                             |
| An Enrolled Product has no Declaration Module        | `existsSync` on the expected path                | fail the collection; continue to the next product          | `rejection`, the product name                      | No                             |
| A Declaration Module throws on import                | `try`/`catch` around the dynamic import          | fail the collection; continue to the next product          | `rejection`, the product name and the error text   | No                             |
| A Declaration Module never settles                   | deadline checked between products                | stop collecting; name the product in flight                | `rejection`, the product name and the 60s limit    | No                             |
| Two declarations contradict                          | index lookup in `detectConflicts`                | fail the collection; emit every conflict found             | `conflict`, both products and the contested value  | No                             |
| The catalog on disk drifted                          | byte comparison against a fresh serialisation    | `--check` fails; `--write` rewrites                        | `conflict`, the first differing Resource Identity  | Yes, via `pnpm infra:generate` |
| A hand-authored file sits at the catalog path        | Provenance Marker absent                         | **never overwrite**; fail                                  | `rejection`, the path                              | No — a human moves the file    |
| The Platform Configuration is absent or unimportable | import failure                                   | fail before any declaration is loaded                      | `rejection`, the path and the error text           | No                             |
| `cloud.yaml` holds an unrecognised top-level key     | key-name comparison against the recognised set   | fail; never modify `cloud.yaml`                            | `rejection`, the unrecognised key                  | No                             |

**A credential is the one value never echoed.** Every other rejection quotes the rejected value,
because criterion 2.2 requires it. `INFRA_CREDENTIAL_VALUE` quotes the field path only — a gate
that prints the secret it just found has published it to CI logs, which is the failure
`.agents/rules/secrets.md` exists to prevent. This is a deliberate, stated exception to the
Finding contract and it is asserted by a test, not left to an implementer's judgement.

**Partial-failure ordering:** the run has exactly one side effect — writing
`infrastructure/catalog.json` — and it is the last thing that happens. Every read, every
validation, every conflict check and the whole serialisation complete in memory before any byte
is written, and the write is skipped entirely when any `rejection` or `conflict` was emitted. So
every prefix of the run leaves the working tree byte-identical to how it started, and there is
nothing to reconcile: the only recovery action is to fix a source file and run again. The write
itself is a single `writeFileSync` of a fully-built string; a crash mid-write leaves a file
without a valid Provenance Marker, which the next run classifies as a conflict and refuses to
overwrite — noisy, safe, and resolved by deleting the partial file.

## Testing Strategy

Two levels, and the split follows the functional-core/imperative-shell boundary exactly.
Properties 1–42 minus the six that are about I/O ordering are asserted against the Estate
Package with generated inputs and no filesystem. Properties 24, 29, 36, 37, 40 and 42 need the
shell, and are asserted against the Gate CLI run over fixture repository roots under
`tools/infrastructure/__tests__/fixtures/`.

**The generator is the part that matters, because the real enrolment is empty.** A
`declarationArbitrary` produces well-formed and deliberately malformed declarations over a small
alphabet — three or four product names, the three canonical environments, hostnames assembled
from a label pool that makes subdomain relationships frequent rather than rare, and an ownership
class drawn including `external`. A small alphabet is the point: collisions, subtree
containments and cross-environment repeats have to occur often enough to falsify Properties
19–22, and a generator over realistic hostnames would almost never produce one. This is what
substitutes for a first real consumer, per the Assumption 1 discussion.

`fast-check` is the property-testing library assumed; it has no catalog entry today and spec
007's design raises the same need. Open Question 4.

### Property-based tests

| Property    | Generator / domain                                                                          | Assertion                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Property 1  | well-formed declarations, every optional field present or absent                            | every field read back equals the field stated; absent stays absent                         |
| Property 2  | declaration pairs differing in exactly one environment's entry                              | every field of the untouched environment is unchanged                                      |
| Property 3  | declarations with and without a stated ownership class                                      | recorded class is `application` when absent, the stated value otherwise                    |
| Property 4  | values drawn half from the closed set, half from arbitrary strings                          | accepted iff a member; every rejection names the value and all members                     |
| Property 5  | declarations with an empty environment map                                                  | exactly one `INFRA_ENV_EMPTY`, naming the product                                          |
| Property 6  | declarations seeded with provider ids, CIDR lists, rate expressions in reference positions  | rejected, and the finding's `locus.field` is the seeded path                               |
| Property 7  | well-formed declarations only, validated singly and inside sets of size 1–8                 | zero findings, and the finding list for one declaration is identical in both settings      |
| Property 8  | every declaration that produces at least one rejection                                      | each rejection carries a non-empty field, the rejected value, and a correction clause      |
| Property 9  | hostnames from a grammar-aware generator plus arbitrary strings                             | accepted iff ≥2 labels and charset holds; rejection names the hostname                     |
| Property 10 | domain entries with purpose present, empty and absent                                       | rejected iff absent or empty; rejection names the hostname                                 |
| Property 11 | resource names including dots, uppercase and underscores                                    | accepted iff `[a-z0-9-]+`; rejection names the name                                        |
| Property 12 | instrumented call log over sets of size 0–8                                                 | last validator call precedes first conflict-detector read                                  |
| Property 13 | enrolment sets and declaration sets with injected omissions and extras                      | loaded names equal enrolled names, or the precise finding is emitted                       |
| Property 14 | enrolment lists in shuffled order, with shuffled fixture directory order                    | yielded sequence equals the sorted product names                                           |
| Property 15 | sets of size 0–8                                                                            | reported count equals set size; reported names equal the set's names                       |
| Property 16 | modules that throw a generated error message                                                | one finding per throwing module, carrying product and message text                         |
| Property 17 | sets constructed to be conflict-free by construction                                        | zero `conflict` findings                                                                   |
| Property 18 | sets with a duplicated product name injected at a random index                              | one `INFRA_DUPLICATE_PRODUCT` naming the name and the correct count                        |
| Property 19 | small hostname alphabet, ownership including `external`, environments drawn freely          | non-external hostnames pairwise distinct or the right finding; external ones only reported |
| Property 20 | one hostname deliberately repeated under differing ownership classes                        | `INFRA_OWNERSHIP_DISAGREEMENT` naming the hostname and every class                         |
| Property 21 | resource tuples where two agree on all four identity fields                                 | `INFRA_DUPLICATE_IDENTITY` naming the identity and both products                           |
| Property 22 | label-pool hostnames guaranteeing frequent suffix relationships, across ≥2 products         | flagged iff a proper subdomain and the products differ; `notfigentra.com` is never flagged |
| Property 23 | arbitrary four-tuples of the identity fields                                                | identity equality iff pairwise field equality; segment order is product/env/kind/name      |
| Property 24 | one set, serialised twice, with `cwd`, `TZ`, `process.env` and key insertion order permuted | byte-identical output                                                                      |
| Property 25 | sets whose resources are inserted in shuffled order                                         | serialised resources ascend by identity                                                    |
| Property 26 | any set plus a platform configuration; every scalar in the output traced                    | each output scalar occurs in an input field, marker excepted                               |
| Property 27 | any set                                                                                     | one catalog entry per declared resource, carrying identity and ownership class             |
| Property 28 | any set, including the empty set                                                            | the serialised output carries the marker naming the command                                |
| Property 29 | fixture roots: current, drifted, and hand-authored                                          | the three outcomes, and the hand-authored file's bytes are unchanged after the run         |
| Property 30 | profile sets with repeated and unique names; declarations referencing them                  | one definition per name; every reference resolves to the same object                       |
| Property 31 | references drawn half from the set, half outside it                                         | rejected iff outside; rejection lists every available name                                 |
| Property 32 | public entries with and without profile references                                          | a `report` per unguarded entry; exit status unchanged when findings are all reports        |
| Property 33 | platform configurations with fields omitted at random                                       | one finding per omission; every credential field matches the Secret Reference shape        |
| Property 34 | declarations and configurations seeded with credential-shaped strings                       | rejected, field named, and the seeded value absent from the entire printed output          |
| Property 35 | platform configurations seeded with a hostname/exposure/profile field for a product         | `INFRA_PLATFORM_CONFIG_PRODUCT_FIELD` naming the product and the field                     |
| Property 36 | fixture `cloud.yaml` files with injected unknown top-level keys                             | the key is named; the file's bytes and mtime are unchanged after the run                   |
| Property 37 | fixture roots crossing {rejections 0/≥1} × {conflicts 0/≥1} × {catalog current/drifted}     | exit 0 on exactly one of the eight cells                                                   |
| Property 38 | any run                                                                                     | stdout contains both outcome lines                                                         |
| Property 39 | every finding of every generated run                                                        | `locus.product` non-empty and at least one of `field` or `identity` present                |
| Property 40 | fixture roots producing 2–20 findings                                                       | the count of printed findings equals the count produced                                    |
| Property 41 | a fixture module that never settles                                                         | the run terminates and names that product                                                  |
| Property 42 | the Estate Package's import graph; the Gate run with the network stubbed to throw           | no `node:` import in the package; zero network calls in the run                            |

### Example-level test cases

| Case                                  | Derived from     | Setup                                                                                          | Expected                                                                                 |
| ------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `ten-declarations-under-five-seconds` | Requirement 10.1 | ten generated Declaration Modules written into a fixture root, run on the CI image             | 95th percentile of 20 runs under 5 seconds; recorded, not merely asserted                |
| `contested-hostname`                  | Requirement 4.3  | two products, both stating `api.figentra.com` in `production`                                  | non-zero exit; output names the hostname and both product names                          |
| `catalog-drift`                       | Requirement 6.4  | a valid set, then one byte of `infrastructure/catalog.json` edited below its Provenance Marker | non-zero exit; output names the first differing Resource Identity                        |
| `credential-in-declaration`           | Requirement 8.4  | one declaration carrying a token-shaped string in a metadata field                             | non-zero exit; output names the field and does **not** contain the token-shaped string   |
| `clean-run-exits-zero`                | Requirement 9.4  | one valid declaration, current catalog                                                         | exit 0; `pnpm verify` gains no manual step                                               |
| `empty-enrolment-is-honest`           | Assumption 1     | `products: []`, no Declaration Module anywhere                                                 | exit 0; catalog written with zero resources and a marker; report states "0 declarations" |

### Out of scope for automated testing

- **That the declared hostname is the hostname actually served.** Nothing in this spec
  provisions, so there is no live surface to compare against. This is the gap the provisioning
  spec closes, and until it exists a correct declaration and a correct deployment are two
  separate beliefs.
- **That an Ownership Class assignment is the right one.** The gate checks that two declarations
  agree; whether `platform` is the truthful answer for a given hostname is a Platform Owner's
  judgement, and criterion 4.6 is the only mechanical part of it.
- **That a Security Profile named is the appropriate profile.** Profile contents are out of
  scope by the requirements, so only resolution is checkable.
- **Whether Node's native type stripping resolves `@stackra/estate` through pnpm's symlink.**
  This is verifiable, not untestable — it is listed here only because it must be verified before
  implementation starts rather than discovered by a failing test. Open Question 5.

## Open Questions

| #   | Question                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Blocking? | Assumed for now                                                                                                                                                                                                                                                                                                      | Resolved by                                     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| 1   | **Does ADR-0035's deferral bind this spec?** "Assumption 1, answered" argues it binds by name (the IR/registry/compiler, already excluded) and by consumer, and that the consumer condition is the enrolment being non-empty — which `cloud.yaml`'s own reasoning against pre-filled plausible entries says it cannot honestly be today.                                                                                                                 | **Yes**   | The narrow reading: the declaration-plus-gate half is admissible ahead of its first declaration, mitigated by asserting every property against generated declarations. If the wide reading wins, roughly fifty of sixty-three criteria are premature and the spec shrinks to a shape ADR plus criterion 8.6.         | `architecture-guardian` with `docs-governance`  |
| 2   | **`packages/os` has thirty-seven authoritative members and this design needs a thirty-eighth.** ADR-0007 is "one authoritative list"; `estate` is not on it. The name is also open: `estate` was chosen over `infrastructure` (ADR-0031 §3 rejects that word in a `packages/os` path), over `cloud` (collides with `cloud.yaml`'s subject) and over `domains` (collides with DDD's `domain`).                                                            | **Yes**   | `packages/os/estate`, `@stackra/estate`, `tier:lib`, platform archetype. The amendment to ADR-0007 lands with this spec or the package does not land.                                                                                                                                                                | `architecture-guardian`                         |
| 3   | **Is a root `infrastructure/` directory acceptable, and is `infrastructure/platform.ts` the right name and location for the Platform Configuration?** `requirements.md` Assumption 4 leaves the name to `release-operations`; this design answers it by not reusing `cloud.yaml`'s name at all, which removes the two-files-one-name hazard that document's Open Question 1 names.                                                                       | No        | `infrastructure/platform.ts` for the central record, `infrastructure/catalog.json` for the generated catalog, and `infrastructure/platform.ts` added to `REQUIRED_ROOT_FILES`.                                                                                                                                       | `release-operations`                            |
| 4   | **Which catalog does `fast-check` belong in?** Forty-two property tests need a property-testing library and no catalog pins one. Spec 007's design raises the identical need, so whichever spec lands first should add it.                                                                                                                                                                                                                               | No        | `catalog:quality`, beside `vitest`.                                                                                                                                                                                                                                                                                  | `dependency-steward`                            |
| 5   | **Does Node 24's native type stripping apply to `@stackra/estate`'s source when a Declaration Module imports it through pnpm's `node_modules` symlink?** The package's `exports` map points at `./src/index.ts`, as `@stackra/contracts`' does. Node strips types for files outside `node_modules`, and resolves symlinks to their real path by default — so it should — but "should" is not a verified fact and the whole loading strategy rests on it. | No        | It works. Two fallbacks if it does not: a Declaration Module imports **types only** (`import type` plus `satisfies`), which erases to a dependency-free data module; or the Gate imports the package's built `dist/`, which `turbo run build` has already produced by the time `verify` reaches the script band.     | verified by running it, before implementation   |
| 6   | **Should the Infrastructure Gate run in CI's pre-install stage like `validate-repository.mjs` and `ci:check` do?** It cannot as designed, because it imports a workspace package. Making it pre-install would mean hand-rolling a YAML or JSON declaration format and giving up the typed authoring surface Requirement 1 asks for.                                                                                                                      | No        | Post-install, inside `pnpm verify` after `pnpm ci:check`. The trade is stated in `tools/infrastructure/README.md` rather than left for someone to rediscover.                                                                                                                                                        | `release-operations`                            |
| 7   | **The 60-second deadline of criterion 10.2 is checked between products, so a single Declaration Module that hangs forever defeats it.** The fix is to load each module in a worker thread with its own timeout, which costs a `node:worker_threads` dependency in the shell and makes the error text of criterion 3.6 harder to surface.                                                                                                                 | No        | Between-products checking, which satisfies the criterion's literal wording for every case except a non-settling module. A module that hangs is a defect in that module; the worker-thread variant is a follow-up if one ever occurs.                                                                                 | `architecture-guardian`                         |
| 8   | **Three standards this design depends on are enforced only by review, and two are mechanically decidable.** Nothing checks ADR-0034's `__tests__/` placement; nothing checks that a Declaration Module sits at `services/<product>/infrastructure.ts` and nowhere else; ADR-0010's export discipline waits on spec 001's Structure Linter. The first two are path predicates worth five lines each in `validate-repository.mjs`.                         | No        | Review, plus this design naming the checks so they are a task rather than a memory. The declaration-placement check is the one that matters most: a declaration in the wrong place is silently not collected, and criterion 3.5 reports it as a _missing_ declaration, which points the reader at the wrong problem. | `architecture-guardian`                         |
| 9   | **A Domain Entry needs a name and no criterion requires one.** Criterion 5.1 composes an identity from a resource name; 5.5 forbids a dot in it; the hostname has dots. Deriving the name from the hostname makes `a.b.com` and `a-b.com` collide under 4.5. This design adds a required `name` field.                                                                                                                                                   | No        | `DomainEntry.name`, required, `[a-z0-9-]+`, validated by Property 11. Recorded as a requirements gap rather than a design preference.                                                                                                                                                                                | `requirements.md`'s owner                       |
| 10  | **Criterion 4.7 excludes `external` Domain Entries from 4.3's within-environment check but says nothing about 4.8's cross-environment check.** Read literally, two products both referencing `api.stripe.com` in `development` and `production` would be a conflict — an obvious false positive for a resource neither product owns.                                                                                                                     | No        | The exclusion applies to both checks, which is Property 19's wording. This is the most defensible reading; it is not what the criterion says.                                                                                                                                                                        | `requirements.md`'s owner                       |
| 11  | **`services/<product>/encore.app` does not exist for either product, and the root `services/encore.app` was deleted deliberately.** This design does not need either file — a Declaration Module is a sibling of the application manifest, not a dependent of it — but "beside the application manifest" currently describes an empty neighbourhood, and spec 007 owns creating them.                                                                    | No        | The Declaration Module lands at `services/<product>/infrastructure.ts` whether or not `encore.app` exists yet. If the manifests never arrive, `services/<product>/` holds exactly one file and the placement argument weakens to ADR-0031's table alone — which is still sufficient.                                 | `architecture-guardian`, ordering with spec 007 |
| 12  | **Criterion 7.5's report does not fail the gate (Assumption 8), so a public hostname can ship with no security profile.** That is the correct call while the Security Profile Set is empty, and the wrong one the day after the first profile is defined. The criterion has no trigger for flipping.                                                                                                                                                     | No        | Advisory, per Assumption 8 and Property 32. The flip condition worth writing down: it should become a `rejection` once the Security Profile Set holds at least one profile.                                                                                                                                          | `Platform Owner` with `requirements.md`'s owner |

### Defects found in `requirements.md` — reported, not fixed

This skill does not edit `requirements.md`. Three findings, for its owner:

1. **Discovery missed the placement decision that already exists.** ADR-0031's division-of-labour
   table (line 46) states that `services/<product>/<name>` holds "its infrastructure
   declarations". Discovery ruled out both of the source document's proposals correctly, but
   presented the placement as an open design choice when the tree was already fixed. Open
   Question 3 of that document is narrower than it appears.
2. **Discovery's citation of ADR-0024's root table is accurate but behind the repository.** The
   table admits `packages/figentra/*` and not `packages/academorix/*`, yet
   `packages/academorix/academy` exists under the `packages/*/*` glob. The conclusion Discovery
   drew is unaffected.
3. **Two criteria have gaps, recorded above as Open Questions 9 and 10** — a Domain Entry has no
   name field although criterion 5.5 presumes one, and criterion 4.7's exclusion is scoped to
   4.3 only although 4.8 needs it too.

## Self-check

- `requirements.md` read in full; ten requirements and sixty-three criteria inventoried.
- Every criterion appears exactly once in the coverage table: 63 rows for 63 criteria.
- Sixty-two universal criteria are bound to Properties; one example criterion (10.1) is bound to
  a named test case. Five further named demo cases back universals that `requirements.md`'s
  "Measurable success" section calls out, without double-binding any criterion.
- Every Property is universally quantified over a named concrete domain, is falsifiable, and
  carries a `**Validates: Requirements …**` line with numeric references only.
- Property numbering is contiguous from 1 through 42, with every number referenced in the
  coverage table.
- No Glossary term is used before definition; no term contradicts `requirements.md`'s Glossary.
- Every diagram is Mermaid: one `graph TD` architecture, one `sequenceDiagram`, one `erDiagram`,
  one `graph TD` error hierarchy.
- Interfaces are real TypeScript with TSDoc, as this is a TypeScript workspace; pseudocode is
  used only for the three algorithm bodies where the logic matters and the syntax does not.
- Research findings are inline in `## Overview` and the component sections. No research, notes or
  findings file was created.
- `requirements.md` was not modified.
