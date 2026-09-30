# Implementation Plan

## Overview

This plan builds `design.md`'s functional core before its imperative shell, because every rule
the sixty-three criteria state is a pure function and only six of the forty-two properties need
a filesystem. Task 1.1 adds the one catalog entry the property suites resolve against, task 1.2
creates `packages/os/estate` so something installs and typechecks immediately, and tasks 2 to 6
fill that member subject by subject — declaration shape, findings and platform types first, then
the Declaration Validator, then identity and the Conflict Detector, then the catalog build,
serialisation and provenance comparison. Task 7 writes the one central record,
`infrastructure/platform.ts`, with `products: []`. Task 8 builds the Infrastructure Gate CLI
under `tools/infrastructure/` — the only component that reads or writes a file — and task 10
wires it into the repository in the order `design.md`'s Migrations section fixes: scripts before
the first generated catalog, the first generated catalog before `&& pnpm infra:check` joins
`verify`, so every prefix of the plan leaves `pnpm verify` green and only the last two tasks can
turn the build red. No task creates a Declaration Module for a real product: `products: []` is
the honest enrolment today, per `design.md`'s "Assumption 1, answered", and every declaration the
plan exercises is a generated value or a fixture. The graph has 13 waves.

**Source documents:** `requirements.md`, `design.md` (both in this spec directory)

**Total leaf tasks:** 29 · **Optional leaf tasks:** 6 · **Waves:** 13

## Tasks

- [ ] 1. Workspace resolution and the Estate member skeleton
  - [ ] 1.1 Add `fast-check` to `catalog:quality` in `pnpm-workspace.yaml`, so the generated-declaration harness that substitutes for a first real consumer references a version rather than declaring one — the same edit spec 007's task 3.1 makes, to be made once by whichever spec lands first _Requirements: 5.2, 5.6_
  - [ ] 1.2 Scaffold `packages/os/estate` (`pnpm scaffold packages/ts-lib estate --root=packages/os`) as `@stackra/estate`, `tier:lib`, platform archetype: `package.json` with `catalog:` references and the seven task names, `tsconfig.json`, `turbo.jsonc`, `vitest.config.ts`, `README.md`, `AGENTS.md`, `CHANGELOG.md`, `LICENSE` and a placeholder `src/index.ts`, with the single `.` export resolving to `./src/index.ts` _Requirements: 1.1_

- [ ] 2. Declaration shape, Finding shape and Platform Configuration types
  - [ ] 2.1 Write `packages/os/estate/src/declaration/` — `canonical-environment.type.ts`, `ownership-class.type.ts`, `edge-exposure.type.ts` as unions and never `enum` (erasable syntax), `domain-entry.interface.ts` with the required `[a-z0-9-]+` `name`, `environment-entry.interface.ts`, `declaration-metadata.interface.ts`, `infrastructure-declaration.interface.ts`, the frozen `canonical-environments.ts` / `ownership-classes.ts` / `edge-exposures.ts` lists, `define-infrastructure.ts` freezing the declaration and defaulting `ownership` to `application` without validating, and `declaration/index.ts` naming each re-export _Requirements: 1.1, 1.2, 1.3, 1.4_
  - [ ] 2.2 Write `packages/os/estate/src/finding/` — `severity.type.ts` (`rejection` · `conflict` · `report`), the closed `finding-code.type.ts` union of every `INFRA_*` code in `design.md`'s error hierarchy, `locus.interface.ts` carrying product, environment and either field path or Resource Identity, `finding.interface.ts`, and `finding/index.ts` _Requirements: 2.2, 9.5_
  - [ ] 2.3 Write `packages/os/estate/src/platform/` — `environment-configuration.interface.ts` (account identifier, region, defaults), `secret-reference.type.ts` as the `` `/${string}` `` template type, `security-profile-set.interface.ts` with an opaque profile body, `platform-configuration.interface.ts` holding `products`, `environments`, `securityProfiles` and `secrets`, `define-platform-configuration.ts` that freezes and returns, and `platform/index.ts` _Requirements: 7.1, 8.1, 8.2_
  - [ ] 2.4* Tests in `packages/os/estate/src/declaration/__tests__/` for Property 1 (every stated field reads back, an unstated optional metadata field stays absent), Property 2 (one environment entry is unchanged by an edit to another) and Property 3 (ownership defaults to `application` when unstated, keeps the stated value otherwise) _Requirements: 1.1, 1.2, 1.3, 1.4_

- [ ] 3. The Declaration Validator and the central-record checks
  - [ ] 3.1 Write the field-level checks in `packages/os/estate/src/validate/` — `validate-hostname.ts` (at least two dot-separated labels, charset `[a-z0-9.-]`), `validate-resource-name.ts` (`[a-z0-9-]+`), `detect-provider-value.ts` (account identifier, zone identifier, provider resource type name in a reference position) and `detect-credential-value.ts`, which names the field path and never echoes the value it matched _Requirements: 1.7, 2.3, 2.4, 5.5, 7.4, 8.4_
  - [ ] 3.2 Write `packages/os/estate/src/validate/validate-declaration.ts` as a total accumulating walk that never throws and never short-circuits: empty environment map, non-canonical environment name, profile reference resolution against the supplied names, inline rule body or threshold or address list, per-domain name, hostname, purpose and exposure checks, the advisory `INFRA_PUBLIC_UNGUARDED` report for a public entry whose environment entry states no profile, the ownership-class membership check, and a field name, rejected value and correction on every rejection _Requirements: 1.5, 1.6, 2.1, 2.2, 2.5, 2.6, 2.7, 7.2, 7.3, 7.5_
  - [ ] 3.3 Write `packages/os/estate/src/validate/validate-platform-configuration.ts` (every canonical environment holds an account identifier, a region and defaults; every credential is a Secret Reference; a credential value, a hostname, an exposure or a profile reference for one product is a rejection naming the product and the field) and `check-enrolment-keys.ts` over parsed top-level key names only, plus `validate/index.ts` naming every re-export _Requirements: 8.1, 8.2, 8.3, 8.5, 8.6_
  - [ ] 3.4* Property tests in `packages/os/estate/src/validate/__tests__/` for Properties 4 through 11 and Properties 31 through 35 — closed-set membership reported with every member, hostname and resource-name grammars, missing purpose, provider and credential seeding with the seeded value absent from the printed output, unresolved profile names listing the alternatives, and the unguarded-public report _Requirements: 1.5, 1.7, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 5.5, 7.3, 7.4, 7.5, 8.3, 8.4, 8.5_

- [ ] 4. Resource identity and the Conflict Detector
  - [ ] 4.1 Write `packages/os/estate/src/identity/` — `resource-kind.type.ts` (`domain` its only inhabitant today), `resource-identity.type.ts`, `declared-resource.interface.ts` carrying the effective ownership class, `compose-resource-identity.ts` composing product, environment, kind and name in that order, `collect-declared-resources.ts` flattening a declaration into declared resources, and `identity/index.ts` _Requirements: 5.1_
  - [ ] 4.2 Write `packages/os/estate/src/conflict/` — `is-subdomain-of.ts` comparing label arrays from the right and requiring a strictly longer child, and `detect-conflicts.ts` building the product, hostname and identity indexes and reading them in a fixed order: duplicate product with its count, ownership disagreement per hostname, the `external` exclusion reported rather than failed, duplicate hostname within and across canonical environments, duplicate Resource Identity, and an `application` hostname inside another product's `platform` subtree — plus `conflict/index.ts` _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8_
  - [ ] 4.3* Property tests in `packages/os/estate/src/conflict/__tests__/` and `packages/os/estate/src/identity/__tests__/` for Properties 17 through 23 over a small hostname alphabet with a label pool that makes suffix relationships frequent, including the case that `notfigentra.com` is never flagged as a subdomain of `figentra.com` _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 5.1_

- [ ] 5. Checkpoint: ensure all tests pass

- [ ] 6. Catalog construction, deterministic bytes and provenance
  - [ ] 6.1 Write `packages/os/estate/src/catalog/` — `catalog-resource.interface.ts` carrying identity and ownership class, `provenance-marker.interface.ts`, `infrastructure-catalog.interface.ts` with the marker as a reserved top-level field, and `build-catalog.ts` deriving every value from a collected declaration or from the platform configuration and originating none _Requirements: 5.4, 6.1, 6.2, 6.7_
  - [ ] 6.2 Write `packages/os/estate/src/catalog/serialise-catalog.ts` producing the exact bytes written to disk — every collection ascending by Resource Identity, two-space indentation, one trailing newline, no timestamp, no absolute path and no dependence on key insertion order, working directory, environment or clock _Requirements: 5.2, 5.3, 5.6_
  - [ ] 6.3 Write `packages/os/estate/src/catalog/read-provenance-marker.ts` (present, absent, or present-and-unparseable) and `first-difference.ts` returning the first Resource Identity at which two catalogs differ, plus `catalog/index.ts` naming every re-export _Requirements: 6.3, 6.4, 6.5_
  - [ ] 6.4 Write the public barrel `packages/os/estate/src/index.ts`, naming every re-export of the declaration, platform, finding, validate, conflict, identity and catalog barrels, with no file extension and no trailing `/index` in any specifier _Requirements: 1.1_
  - [ ] 6.5* Property tests in `packages/os/estate/src/catalog/__tests__/` for Properties 24 through 28 — byte-identical output under permuted `cwd`, `TZ`, `process.env` and insertion order, ascending identity order, every output scalar traced to an input field, one entry per declared resource carrying identity and ownership class, and the marker present for any set including the empty set _Requirements: 5.2, 5.3, 5.4, 5.6, 6.1, 6.2, 6.7_

- [ ] 7. Write `infrastructure/platform.ts` over `definePlatformConfiguration` — `products: []`, one `EnvironmentConfiguration` per canonical environment, an empty Security Profile Set, and every credential named by Secret Reference and by no other means — together with a one-paragraph `infrastructure/README.md` stating what the directory holds and that `catalog.json` is generated _Requirements: 7.1, 8.1, 8.2_

- [ ] 8. The Infrastructure Gate CLI
  - [ ] 8.1 Write `tools/infrastructure/read-enrolment.mjs` — read `cloud.yaml` as text, extract its top-level key names only, return them for `checkEnrolmentKeys`, and open no write handle on that file at any point _Requirements: 8.6, 8.7_
  - [ ] 8.2 Write `tools/infrastructure/load.mjs` — iterate the enrolled products in ascending lexicographic order, resolve each to `services/<product>/infrastructure.ts`, emit `INFRA_DECLARATION_MISSING` for an absent module, convert an import throw into `INFRA_LOAD_FAILED` carrying the product name and the error text, emit `INFRA_PRODUCT_NOT_ENROLLED` for a declaration naming an unenrolled product, validate each loaded declaration before any conflict check reads the set, check the 60-second deadline between products naming the product in flight, and report the loaded count and each product name _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 10.2_
  - [ ] 8.3 Write `tools/infrastructure/write-catalog.mjs` — serialise fresh, read the bytes at `infrastructure/catalog.json`, and branch on the Provenance Marker: absent means fail naming the path and leave the file byte-identical, present and equal means no finding, present and different means name the first differing Resource Identity under `--check` and rewrite under `--write` _Requirements: 6.3, 6.4, 6.5, 6.6_
  - [ ] 8.4 Write `tools/infrastructure/gate.mjs` — `--check` and `--write` modes, the phase order of `design.md`'s gate pseudocode, the platform configuration read before any declaration so a broken central record is one finding rather than many, both validator and conflict-detector outcomes stated in the report, every finding printed with its locus before the process exits, `process.exitCode` set once at the end, the write skipped whenever a rejection or a conflict was emitted, and no network module imported anywhere in the tree — plus `tools/infrastructure/README.md` recording in one line why the gate runs post-install _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 10.3_
  - [ ] 8.5* Tests in `tools/infrastructure/__tests__/gate.test.ts` over fixture roots under `tools/infrastructure/__tests__/fixtures/` — `clean`, `drifted`, `conflicted`, `hand-authored`, `credential-in-declaration`, `contested-hostname`, `empty-enrolment-is-honest`, a module that never settles, and a `cloud.yaml` carrying an unknown top-level key — asserting Properties 29, 36, 37, 38, 40, 41 and 42, including that the hand-authored file's bytes and `cloud.yaml`'s bytes are unchanged after the run _Requirements: 3.5, 3.6, 6.3, 6.4, 6.5, 6.6, 8.4, 8.6, 8.7, 9.1, 9.4, 9.6, 10.2, 10.3_
  - [ ] 8.6* Performance test in `tools/infrastructure/__tests__/performance.test.ts` over a ten-declaration fixture root, asserting the 95th percentile of 20 gate runs stays under 5 seconds and failing when it does not _Requirements: 10.1_

- [ ] 9. Checkpoint: ensure all tests pass

- [ ] 10. Repository wiring, in the one order that keeps `verify` green
  - [ ] 10.1 Add `infra:check` (`node tools/infrastructure/gate.mjs --check`) and `infra:generate` (`node tools/infrastructure/gate.mjs --write`) to the root `package.json` scripts, and `"@stackra/estate": "workspace:*"` to its `devDependencies` so the `tools/` script resolves the package — without touching `verify` yet _Requirements: 9.1_
  - [ ] 10.2 Produce the first `infrastructure/catalog.json` by running `pnpm infra:generate` against the empty enrolment, committing an artifact with zero resources and a Provenance Marker naming the command _Requirements: 6.1, 6.2_
  - [ ] 10.3 Append `&& pnpm infra:check` to the root `verify` script after `pnpm ci:check`, and add `infrastructure/platform.ts` to `REQUIRED_ROOT_FILES` in `tools/scripts/validate-repository.mjs` with its stated reason — the only task in this plan that can turn the build red _Requirements: 9.1, 9.2, 9.3, 9.4_
  - [ ] 10.4 Add the declaration-placement path predicate to `tools/scripts/validate-repository.mjs` — a file named `infrastructure.ts` anywhere under `services/` other than at `services/<product>/infrastructure.ts` is a diagnostic naming both paths, so a misplaced declaration is reported as misplaced rather than as missing _Requirements: 3.5_

- [ ] 11. Checkpoint: ensure all tests pass

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["2.1", "2.2", "2.3"] },
    { "id": 3, "tasks": ["2.4", "3.1", "4.1"] },
    { "id": 4, "tasks": ["3.2", "4.2", "6.1"] },
    { "id": 5, "tasks": ["3.3", "4.3", "6.2"] },
    { "id": 6, "tasks": ["3.4", "6.3", "7"] },
    { "id": 7, "tasks": ["6.4", "6.5", "10.1"] },
    { "id": 8, "tasks": ["8.1", "8.2", "8.3"] },
    { "id": 9, "tasks": ["8.4"] },
    { "id": 10, "tasks": ["8.5", "10.2"] },
    { "id": 11, "tasks": ["8.6", "10.3"] },
    { "id": 12, "tasks": ["10.4"] }
  ]
}
```

## Execution Log

| Task | Criteria | Command | Exit | Evidence |
| ---- | -------- | ------- | ---- | -------- |

`Evidence` is the commit sha on success. On a failure row it carries the one-line
diagnosis after `no commit — `, so a twice-failed task is distinguishable from one
nobody attempted — otherwise a resume replays the identical failure against a fresh
executor with no memory of the first.

## Notes

### This plan rests on an unanswered blocking question, and the blast radius is most of it

`design.md`'s **Open Question 1 blocks and is unresolved.** It asks whether ADR-0035's deferral
binds this spec. The design answers it on the **narrow reading** — the declaration-plus-gate half
is admissible ahead of its first declaration, provided every property is asserted against
generated declarations — and this plan is written on that reading, in full.

If the **wide reading** wins instead (no machinery before a consumer, and `cloud.yaml`'s own
recorded reasoning says the enrolment cannot honestly be non-empty today), then by the design's
own statement **roughly fifty of the sixty-three criteria are premature** and most of this plan
is invalid. What survives, exactly:

| Survives under the wide reading           | In what form                                                                                               |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Task 1.2                                  | reduced — the member exists only to hold the declaration and platform types                                |
| Task 2.3                                  | whole — the Platform Configuration types                                                                   |
| Task 2.1                                  | reduced to the type and interface files; `define-infrastructure.ts` and the defaulting rule do not survive |
| Task 7                                    | whole — `infrastructure/platform.ts` with `products: []`                                                   |
| Task 3.3                                  | the `check-enrolment-keys.ts` half only; `validate-platform-configuration.ts` does not survive             |
| Task 8.1                                  | whole — reading `cloud.yaml`'s top-level keys                                                              |
| Tasks 8.4, 10.1, 10.3                     | reduced to a gate that performs the criterion 8.6 strict-key check and nothing else                        |
| Everything else (18 of the 29 leaf tasks) | does not survive: 1.1, 2.2, 2.4, 3.1, 3.2, 3.4, 4.1, 4.2, 4.3, 6.1–6.5, 8.2, 8.3, 8.5, 8.6, 10.2, 10.4     |

The declaration _shape_ would then be fixed by an ADR or a standards page rather than by nine
requirements — and writing that ADR is not a task in this plan, because documentation is
excluded by rule. `architecture-guardian` with `docs-governance` owns the resolution. **Do not
start task 1.1 before it is answered.**

### An ADR amendment precedes task 1.2, and it is not a task here

`design.md`'s **Open Question 2 also blocks.** `packages/os/estate` would be the thirty-eighth
member of a family ADR-0007 declares to be "one authoritative list" of thirty-seven, and `estate`
is not on it. The name was chosen over `infrastructure` (ADR-0031 §3 rejects that word in a
`packages/os` path), over `cloud` (collides with `cloud.yaml`'s subject) and over `domains`
(collides with DDD's `domain`). **ADR-0007 must be amended before task 1.2 creates the member**;
writing that amendment is excluded from this plan by the forbidden list and belongs to
`architecture-guardian` with `docs-governance`.

One more thing to settle before task 1.2, from Open Question 5: verify by running it that Node
24's native type stripping applies to `@stackra/estate`'s source when a module imports it through
pnpm's `node_modules` symlink. The design names two fallbacks if it does not (a types-only import
with `satisfies`, or the gate importing the built `dist/`). This is a verification, not a task.

### Cross-spec dependencies

- **`fast-check` (task 1.1) is the same edit as spec 007's task 3.1.** Both specs need it in
  `catalog:quality`; whichever lands first makes the change and the other's task becomes a
  no-op. Do not add a second catalog entry.
- **`services/figentra/encore.app` and `services/academorix/encore.app` do not exist**, and no
  task here creates them — spec 007's tasks 1.1 and 1.2 own them. Nothing in this plan depends on
  either file: a Declaration Module is a sibling of the application manifest, not a dependent of
  it (`design.md` Open Question 11). Task 10.4's path predicate is written against
  `services/<product>/infrastructure.ts` alone.

### What this plan deliberately does not build

- **No Declaration Module for a real product.** `infrastructure/platform.ts` lands with
  `products: []`, which is what `cloud.yaml`'s header calls honest: "a target written before it
  exists is a guess presented as configuration". Every declaration this plan exercises is a
  generated value or a fixture. Enrolling a product — a `platform.ts` edit, a new
  `services/<product>/infrastructure.ts` and a regenerated catalog in one commit — is a later
  change, one product at a time.
- **No registry, no intermediate representation, no compiler** (`requirements.md` Out of scope;
  ADR-0035's deferral, whose revival trigger is unmet).
- **No provisioning, no provider adapter, no Terraform, no security profile contents** — all
  excluded by `requirements.md`, none reachable from any criterion here.
- **No ADR, no standards page, no runbook.** Excluded by the forbidden list below, including the
  two ADR amendments this plan depends on.

### Coverage, and the one criterion an optional task carries alone

All sixty-three criteria appear in at least one trailer. **Criterion 10.1 is carried only by
optional task 8.6\*** — the 95th-percentile bound. That matches `design.md`'s own coverage table,
which classifies 10.1 as the single Example criterion bound to a named test case rather than to a
Property. Skipping 8.6 ships a plan in which 10.1 is unverified; nothing else in the plan depends
on it.

### Files each task writes, for the same-file rule

A wave is only safely parallel if no two of its tasks write one file. The graph records
membership only, so the file map that was applied to build it is recorded here:

| Task            | Files                                                                                                                                                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1.1             | `pnpm-workspace.yaml`                                                                                                                                                                                                                      |
| 1.2             | `packages/os/estate/{package.json,tsconfig.json,turbo.jsonc,vitest.config.ts,README.md,AGENTS.md,CHANGELOG.md,LICENSE,src/index.ts}`                                                                                                       |
| 2.1 · 2.4       | `…/src/declaration/*` · `…/src/declaration/__tests__/*`                                                                                                                                                                                    |
| 2.2             | `…/src/finding/*`                                                                                                                                                                                                                          |
| 2.3             | `…/src/platform/*`                                                                                                                                                                                                                         |
| 3.1 · 3.2 · 3.3 | `…/src/validate/{validate-hostname,validate-resource-name,detect-provider-value,detect-credential-value}.ts` · `…/src/validate/validate-declaration.ts` · `…/src/validate/{validate-platform-configuration,check-enrolment-keys,index}.ts` |
| 3.4             | `…/src/validate/__tests__/*`                                                                                                                                                                                                               |
| 4.1 · 4.2 · 4.3 | `…/src/identity/*` · `…/src/conflict/{is-subdomain-of,detect-conflicts,index}.ts` · `…/src/{conflict,identity}/__tests__/*`                                                                                                                |
| 6.1 · 6.2 · 6.3 | `…/src/catalog/{catalog-resource,provenance-marker,infrastructure-catalog}.interface.ts` + `build-catalog.ts` · `…/src/catalog/serialise-catalog.ts` · `…/src/catalog/{read-provenance-marker,first-difference,index}.ts`                  |
| 6.4 · 6.5       | `…/src/index.ts` (rewritten; created by 1.2, which is seven waves earlier) · `…/src/catalog/__tests__/*`                                                                                                                                   |
| 7               | `infrastructure/platform.ts`, `infrastructure/README.md`                                                                                                                                                                                   |
| 8.1 · 8.2 · 8.3 | `tools/infrastructure/read-enrolment.mjs` · `load.mjs` · `write-catalog.mjs`                                                                                                                                                               |
| 8.4             | `tools/infrastructure/gate.mjs`, `tools/infrastructure/README.md`                                                                                                                                                                          |
| 8.5 · 8.6       | `tools/infrastructure/__tests__/gate.test.ts` + `fixtures/{clean,drifted,conflicted,hand-authored,…}/` · `__tests__/performance.test.ts` + `fixtures/ten-declarations/`                                                                    |
| 10.1 · 10.3     | `package.json` (scripts + devDependencies) · `package.json` (`verify`) and `tools/scripts/validate-repository.mjs` — different waves for both files                                                                                        |
| 10.2            | `infrastructure/catalog.json`                                                                                                                                                                                                              |
| 10.4            | `tools/scripts/validate-repository.mjs`                                                                                                                                                                                                    |

Two orderings are not file overlaps and are enforced by wave order anyway: task 1.1 mutates what
the workspace resolves, so it precedes every member that references `catalog:quality`; and task
10.1's `@stackra/estate` devDependency precedes every `tools/infrastructure/*.mjs` task that
imports it.

### Standards every task in this plan is written against

ADR-0010 (kebab-case, one export per file, Kind Suffix, a barrel that names what it re-exports —
now enforced by the `STRUCT_*` diagnostics in `tools/scripts/validate-repository.mjs`), ADR-0032
(no file extension and no trailing `/index` in a relative specifier), ADR-0034 (tests in
`__tests__/` inside the folder tested), ADR-0023 (the catalog is generated and never the source of
truth), ADR-0011 (the five-field contract block on every file of a `packages/os` member), and
`.agents/rules/versions.md` (`catalog:` references only, never a literal version).

### Checkbox states

| Marker | Meaning                                               | Who sets it                                                   |
| ------ | ----------------------------------------------------- | ------------------------------------------------------------- |
| `[ ]`  | Not started                                           | initial state, written by `spec-tasks`                        |
| `[~]`  | Queued — selected for the current wave, not yet begun | the orchestrator (`spec-run`), before dispatching the wave    |
| `[-]`  | In progress                                           | the executing agent, on starting the task                     |
| `[x]`  | Completed                                             | the executing agent, after the task's own verification passes |

The file is the single source of truth for progress. Do not track progress anywhere else, and do
not reformat the task lines — the parser regex is exact.

### Optional tasks

A `*` marks a task the plan can ship without: unit tests, property-based tests, extra fixtures,
nice-to-haves. It may sit immediately after the closing bracket (`- [ ]* 1.3 …`) or after the task
id (`- [ ] 1.3* …`); the parser accepts both and treats them identically. This plan uses the
second form throughout.

Optional tasks are still real work and still carry a `_Requirements:_` trailer.

**A top-level task is never optional.** If a whole top-level task could be skipped, it does not
belong in the plan.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, referring to numbered acceptance criteria
in `requirements.md`. Numeric references only — no titles, no quoted criterion text, no links.
The union of every leaf trailer covers all sixty-three criteria of `requirements.md`.

### Checkpoints

A `Checkpoint` task appears every few top-level tasks, and always before a task that builds on a
large batch of prior work. Its body is `Ensure all tests pass` or a similarly concrete
verification. Checkpoints have no sub-tasks, no `_Requirements:_` trailer, and no entry in the
dependency graph.

### What is NOT in this plan

This plan contains coding tasks only — writing, modifying, and testing code in this repository.
The following are out of scope by rule and must never appear as tasks:

- user acceptance testing, sign-off sessions, stakeholder demos
- deployment, release, environment provisioning, rollout, feature-flag flips
- gathering performance metrics, load testing in a live environment, benchmarking runs
- manual end-to-end runs, manual QA passes, exploratory testing
- training, onboarding, writing user documentation, ADRs or runbooks
- business process changes, policy updates, vendor negotiation
- marketing, launch communication, pricing
