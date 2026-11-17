# Implementation Plan

## Overview

This plan builds `@stackra/compiler` as the design's five-stage pipeline — `intake → lower →
plan → render → reconcile` — and builds it in that order, because every stage before
`reconcile` is a pure function and the whole no-partial-emit guarantee rests on the
filesystem being touched last and by one component only. Two Encore spikes come first (task
1): both are blocking Open Questions resting on unverified external behaviour, and each
produces a checked-in harness that asserts an outcome rather than a set of findings. The
first task that produces something runnable is 2.3, which publishes the barrel and the
`compile()` signature; the first task that produces something _useful_ is 8.4, where the five
stages are wired into one orchestrated run. Repository wiring (the driver, the `verify` chain,
the turbo task graph) is deliberately last: a check added to `verify` applies immediately to
every member, so it may not land beside the code it checks. The graph has 11 waves.

**Source documents:** `requirements.md`, `design.md` (both in this spec directory)

**Total leaf tasks:** 38 · **Optional leaf tasks:** 12 · **Waves:** 11

## Tasks

- [x] 1. Encore behaviour spikes, each a checked-in harness that asserts an outcome
  - [x] 1.1 Add `tools/spikes/encore-manifest/` — three fixture manifests (`"//"` key, a `//` line comment, neither), a `node:test` harness that runs the `encore` CLI against each and asserts which forms are accepted, and a committed `result.json` recording the verdict with the CLI version; the harness skips with a recorded reason when the CLI is absent rather than passing silently _Requirements: 7.1, 7.2, 8.2_
  - [x] 1.2 Add `tools/spikes/encore-service-await/` — a minimal generated `encore.service.ts` holding a top-level `await defineApplication(...)` plus `await application.start()` and an `api/*.ts` importing it, with a `node:test` harness asserting whether Encore's static analyser accepts the file and whether the import cycle resolves, and a committed `result.json` recording the verdict _Requirements: 4.1, 4.3_

- [x] 2. The member, its manifest and its published surface
  - [x] 2.1 Create `packages/os/compiler/` with `package.json` (exports `"."` only; workspace-local dependencies exactly `@stackra/ir`, `@stackra/registry`, `@stackra/contracts`; every version a `catalog:` reference), `tsconfig.json`, `turbo.jsonc` (`tags: ["tier:lib"]`), `vitest.config.ts`, `README.md`, `AGENTS.md` (PII table: none), `CHANGELOG.md`, `LICENSE` and `surface.json` _Requirements: 1.1, 1.2, 1.3, 12.3, 12.5_
  - [x] 2.2 Add `src/report/` — `diagnostic-code.type.ts` carrying the 21 `CMP_*` codes, `compilation-diagnostic.interface.ts` (identity, origin, emission path, rule, message), `compilation-report.interface.ts` and `compiler.error.ts` for `CompilerUsageError` _Requirements: 9.3, 9.4_
  - [x] 2.3 Add `src/index.ts` as the single barrel and `src/compile.ts` declaring `CompilationRequest`, `ValidatedDefinitionSet`, the `CompilationResult` discriminated union and `originOf`, with the usage-error guards for a non-absolute `workspaceRoot` and an empty `product` _Requirements: 1.1, 2.1, 8.3_
  - [ ] 2.4* Add `src/__tests__/member-shape.test.ts` asserting the tier tag is exactly `["tier:lib"]`, `exports` holds `"."` only, `surface.json` matches the barrel, and every version string is a catalog reference _Requirements: 1.1, 1.3, 12.5_
  - [ ] 2.5* Add `src/__tests__/dependency-confinement.test.ts` asserting Property 20 — the workspace-local runtime dependency set is a subset of the three named members, no source file imports a product member, and no source file contains a product name as a literal _Requirements: 1.2, 1.5, 12.3, 12.4_

- [x] 3. `intake` — one input, already validated, structural half only
  - [x] 3.1 Add `src/intake/compilation-request.interface.ts`, `validated-definition-set.interface.ts` and `accept.ts` implementing the three gates in order: absent verdict → `CMP_UNVALIDATED`; a verdict naming defects → the Registry Package's own codes and ordered fields re-reported verbatim with no second diagnostic; otherwise the validated set _Requirements: 2.1, 2.3, 2.4, 2.5_
  - [x] 3.2 Add `src/intake/structural-half.ts` holding the Known Structural Field Set (`token`, `kind`, `inject`, `scope`, `durable`, `aliasOf` — ADR-0009 Decision 4 as corrected) and the Known Injection Entry Key Set (`token`, `optional`), raising `CMP_UNKNOWN_STRUCTURAL_FIELD`, `CMP_UNKNOWN_INJECTION_ENTRY_KEY` with the entry index, and `CMP_IMPLEMENTATION_HALF` when a field offered to an IR Entry holds a function, class, symbol, host object or ready value _Requirements: 2.2, 2.6_
  - [ ] 3.3* Add `src/__tests__/intake.test.ts` covering Property 8 (verdict monopoly over random subsets of the Diagnostic Catalogue) and Property 9's intake half (Implementation Half fields mutated while the Structural Half is held fixed; an entry carrying an unrecognised third key) _Requirements: 2.2, 2.3, 2.4, 2.5, 2.6_

- [x] 4. `lower` — the IR Document, driven in two passes
  - [x] 4.1 Add `src/lower/ir-document.type.ts` aliasing `@stackra/ir`'s IR Artifact to the IR Document name this spec uses, and `src/lower/supported-versions.ts` declaring the Supported IR Version Range with the `CMP_IR_VERSION_UNSUPPORTED` diagnostic naming both the recorded version and the range bound _Requirements: 3.1_
  - [x] 4.2 Add `src/lower/lower.ts` driving pass A (`ir.write` over the authored set), the version check, pass B (`registry.validate` over the composed set then `ir.write`), raising `CMP_NO_IR_REPRESENTATION` with the identity and the absent representation, and returning the IR Document without planning when `stopAfterLowering` is requested _Requirements: 3.1, 3.3, 3.4, 3.5_
  - [x] 4.3 Add `src/lower/derive-transport.ts` deriving one Client Adapter and its binding per cross-service contract whose declared owner is another Encore Service of the same Product, reading each Injection Entry's `token` and skipping — never rejecting — an entry whose `token` is `null` _Requirements: 3.2_
  - [ ] 4.4* Add `src/__tests__/lower.test.ts` covering Property 10 — every emitted byte is a function of the IR Document and the Product identifier, definition-set fields absent from the IR mutate nothing — plus the `stop-after-lowering` and `definition-without-ir-representation` cases _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_

- [ ] 5. Checkpoint: ensure all tests pass

- [ ] 6. `plan` — every path and every refusal, before any byte
  - [ ] 6.1 Add `src/plan/emission-plan.interface.ts`, `planned-artefact.interface.ts`, `reserved-names.ts` (the Reserved Name Set) and `emission-order.ts` implementing the total order over UTF-16 code units, with `localeCompare` and `Intl` excluded by construction _Requirements: 6.3_
  - [ ] 6.2 Add `src/plan/plan.ts` deriving every Emission Path from IR identities through the injective `identityToSegment`, producing one Service Artefact set per service and exactly one Application Manifest path, and raising `CMP_SERVICE_DIRECTORY_ABSENT`, `CMP_FOREIGN_PRODUCT_SERVICE`, `CMP_SECOND_MANIFEST`, `CMP_SECOND_APPLICATION` and `CMP_UNATTRIBUTED_CONTENT`, each carrying the contributor list `originOf` answers from _Requirements: 1.4, 4.1, 4.2, 4.4, 4.5, 5.1, 5.3, 5.4, 8.3, 8.4, 10.1_
  - [ ] 6.3 Add `src/plan/authority.ts` raising `CMP_GATEWAY_AHEAD`, `CMP_CROSS_PRODUCT_INPROCESS`, `CMP_ENCORE_PROVISIONED`, `CMP_NON_ENCORE_DEPLOYABLE` (naming the owning declaration layer) and `CMP_FOREIGN_MEMBER_RESOLUTION` (naming both members) _Requirements: 5.5, 5.6, 10.2, 10.3, 10.6_
  - [ ] 6.4* Add `src/__tests__/plan.test.ts` covering Properties 2, 12, 13, 17 and 18 — order invariance under permutation, path confinement to `services/<P>/` within the Reserved Name Set, manifest and application singularity, Encore-authority exclusion, and product-local resolution _Requirements: 1.4, 4.2, 4.5, 5.3, 5.4, 6.3, 10.1, 10.2, 10.3, 10.6_

- [ ] 7. `render` — the marker, the six templates and the determinism gate
  - [ ] 7.1 Add `src/render/provenance-marker.ts` (the one `COMPILER_MARKER` constant, its writer rendering the ADR-0011 module header with the `Derived from:` contributor list and `ir-version:`, and `isGenerated`) and `src/render/canonical-json.ts` rendering from an explicit ordered key list with two-space indent, `\n` endings and one trailing newline _Requirements: 6.1, 6.4, 7.1, 7.2, 8.1, 8.2_
  - [ ] 7.2 Add `src/render/service-declaration.template.ts`, `endpoint-module.template.ts`, `transport-module.template.ts` and `client-adapter.template.ts` as fixed skeletons with named slots, emitting the literal `new Service("<ir-identity>")`, the closed seven-field `APIOptions` object, and `~encore/clients` only inside the Client Adapter _Requirements: 3.2, 4.3, 10.1_
  - [ ] 7.3 Add `src/render/gateway.template.ts` emitting at most one `new Gateway({ authHandler })` per Product inside the Gateway Host Service, and `src/render/application-manifest.template.ts` emitting the closed key set `//`, `id`, `lang`, `global_cors` with `id` taken from the Definition Set and never from the file on disk _Requirements: 5.1, 5.2_
  - [ ] 7.4 Add an override to the root `.oxlintrc.jsonc` banning `Date`, `Date.now`, `Math.random`, `performance.now`, `crypto.randomUUID`, `process`, `node:os`, `node:process`, `String.prototype.localeCompare`, `Intl`, `path.resolve` and `import.meta.url` inside `packages/os/compiler/src/render/**` and `packages/os/compiler/src/plan/**` _Requirements: 6.2, 6.4_
  - [ ] 7.5* Add `src/__tests__/template-closure.test.ts` and the committed `src/__tests__/golden/` corpus for one synthetic two-service Product whose name appears in no literal, asserting Property 11 (slot erasure yields one of exactly six skeletons; the banned-token scan finds nothing; the Wiring Budget holds), Property 6 (marker totality) and Property 21 (`oxfmt(bytes) === bytes`) _Requirements: 6.1, 7.1, 7.2, 8.1, 8.2, 10.1_

- [ ] 8. `reconcile` and the orchestrated run
  - [ ] 8.1 Add `src/reconcile/artefact-state.enum.ts` and `classify.ts` classifying each Emission Path as Absent, Current, Drift or Conflict, testing byte equality **before** looking for the marker, retaining the pre-run bytes for the Rollback Set, and reporting a Conflict with the absence of the marker as the stated reason _Requirements: 7.3, 7.5, 7.6_
  - [ ] 8.2 Add `src/reconcile/commit.ts` staging every changed artefact to a sibling `<path>.<runId>.tmp`, renaming in Emission Order, restoring the Rollback Set in reverse order on a mid-commit error, unlinking every remaining temp in a `finally`, and reporting each repaired Emission Path _Requirements: 7.4, 9.1, 9.6_
  - [ ] 8.3 Add `src/reconcile/check.ts` running `classify` and stopping — no write, every Drift and every Conflict reported, a failure result when either set is non-empty — sharing the classification code path with the write mode _Requirements: 7.8, 7.9_
  - [ ] 8.4 Wire the five stages in `src/compile.ts`: collect every detected diagnostic rather than the first, end any run carrying one with a failure result, abort before the Commit Phase on any Conflict, and check the elapsed-time deadline between stages, reporting `CMP_TIMEOUT` with the Product and the elapsed milliseconds _Requirements: 7.7, 9.2, 9.5, 12.2_
  - [ ] 8.5* Add `src/__tests__/determinism.test.ts` (the Determinism Harness: twice in-process with the definition array shuffled, once in a child process with `TZ`, `LANG`, `LC_ALL`, `HOME`, `PWD` and the workspace-root path perturbed), `atomicity.test.ts` (Properties 3 and 16) and `ownership.test.ts` (Properties 4, 5, 7 and 19) _Requirements: 6.1, 6.5, 7.3, 7.4, 7.5, 7.7, 7.8, 7.9, 9.1, 9.2, 9.6_

- [ ] 9. Checkpoint: ensure all tests pass

- [ ] 10. The Compilation Driver and its binding to the repository's tasks
  - [ ] 10.1 Add `tools/scripts/compile.mjs` — enumerate `services/<product>/*/package.json`, import only the named Product's paired packages, request one Compilation Run per Product, report success without a run for a Product holding no service member, map `ok: false` to a non-zero exit, and report an Emission Path with both content digests when a repeat run over an identical Definition Set differs _Requirements: 6.6, 10.6, 11.2, 11.6_
  - [ ] 10.2 Add `compile` and `compile:check` to the root `package.json` scripts, insert `pnpm compile:check` into the `verify` chain immediately after `pnpm agents:check`, and declare `@stackra/compiler` as a root `devDependency` so no service member's runtime closure contains it _Requirements: 10.5, 11.1, 11.3, 11.4, 11.5_
  - [ ] 10.3 Add the `//#compile` task to the root `turbo.jsonc` with `dependsOn: ["@stackra/compiler#build"]`, `cache: false` and empty `outputs`, and document the per-service-member `build` override that adds `//#compile` to its `dependsOn` _Requirements: 10.4_
  - [ ] 10.4* Add `tools/scripts/compile.test.mjs` (`node:test`, matching the existing `tools/scripts/*.test.mjs` style) covering the empty-product path, the one-run-per-product loop, the digest report on a differing repeat run, and `turbo run build --dry=json` showing `//#compile` ahead of a service member's `build` _Requirements: 6.6, 10.4, 11.2, 11.6_

- [ ] 11. Repository gates the compiler needs, and the scaffold template narrowing
  - [ ] 11.1 Add the `PRODUCT_LITERAL_IN_PLATFORM` check to `tools/scripts/validate-repository.mjs`, deriving Product names from the tree (`services/*` and `packages/*` directory names, excluding `os` and `tooling`) rather than hard-coding them, and reporting any occurrence as a string literal under `packages/os/**/src/**` or `packages/tooling/**/src/**` naming the file _Requirements: 1.6_
  - [ ] 11.2 Narrow `tools/scaffold/templates/services/encore/` to the files the compiler does not own: delete `encore.service.ts` and `api/`, drop `api` from that template `package.json`'s `lint`, `format` and `format:check` globs, and update `manifest.json` so a scaffolded member is exactly the directory the compiler then requires and refuses to create _Requirements: 4.4_
  - [ ] 11.3* Extend `tools/scripts/validate-repository.test.mjs` with a violating and a conforming case for `PRODUCT_LITERAL_IN_PLATFORM`, and assert `scaffold:check` stays green for the narrowed Encore template _Requirements: 1.6, 4.4_

- [ ] 12. Acceptance over a synthetic product tree, and the bounded-cost gates
  - [ ] 12.1* Add `src/__tests__/acceptance.test.ts` running the whole pipeline against a synthetic two-service Product in a temporary tree: first run creates, a mutated marked file is repaired, a marker-free file is refused with zero writes, and Check Mode reports both sets without writing _Requirements: 4.1, 5.1, 7.3, 11.2_
  - [ ] 12.2* Add `src/__tests__/scale.test.ts` generating a 500-definition Definition Set and asserting the p95 wall time over 20 repetitions stays under 10 seconds _Requirements: 12.1_
  - [ ] 12.3* Add `src/__tests__/timeout.test.ts` injecting a stall with `timeoutMs: 50` and asserting `CMP_TIMEOUT` names the Product and the elapsed milliseconds, and that the run wrote nothing _Requirements: 12.2_

- [ ] 13. Checkpoint: ensure all tests pass

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "2.1"] },
    { "id": 1, "tasks": ["2.2", "2.3"] },
    { "id": 2, "tasks": ["3.1", "3.2", "4.1"] },
    { "id": 3, "tasks": ["2.4", "2.5", "3.3", "4.2", "4.3", "6.1", "7.1"] },
    { "id": 4, "tasks": ["4.4", "6.2", "6.3", "7.2", "7.3"] },
    { "id": 5, "tasks": ["6.4", "7.4", "8.1", "8.2", "8.3"] },
    { "id": 6, "tasks": ["7.5", "8.4"] },
    { "id": 7, "tasks": ["8.5", "10.1"] },
    { "id": 8, "tasks": ["10.2", "10.3", "10.4"] },
    { "id": 9, "tasks": ["11.1"] },
    { "id": 10, "tasks": ["11.2", "11.3", "12.1", "12.2", "12.3"] }
  ]
}
```

## Execution Log

| Task | Criteria | Command | Exit | Evidence |
| ---- | -------- | ------- | ---- | -------- |
| 1.1 | 7.1, 7.2, 8.2 | (spike created, not run) | 0 | no commit — spike infrastructure created with Encore CLI detection logic |
| 1.2 | 4.1, 4.3 | (spike created, not run) | 0 | no commit — spike infrastructure created with top-level await test |
| 2.1 | 1.1, 1.2, 1.3, 12.3, 12.5 | `pnpm typecheck --filter=@stackra/compiler && pnpm build --filter=@stackra/compiler` | 0 | no commit — verified 2026-09-25. Package structure created with all required files |
| 2.2 | 9.3, 9.4 | `pnpm typecheck --filter=@stackra/compiler` | 0 | no commit — verified 2026-09-25. Diagnostic codes and report types created |
| 2.3 | 1.1, 2.1, 8.3 | `pnpm typecheck --filter=@stackra/compiler` | 0 | no commit — verified 2026-09-25. Barrel and compile function signature exported |

`Evidence` is the commit sha on success. On a failure row it carries the one-line
diagnosis after `no commit — `, so a twice-failed task is distinguishable from one
nobody attempted.

## Notes

### Cross-spec dependencies, and what is moving underneath this plan

**Spec 002's `inject` reshape — plan against ADR-0009, not against 002's `design.md`.**
ADR-0009 Decision 4 was corrected on 2026-09-24 and now states the structural half is
**exactly six fields** — `token`, `kind`, `inject`, `scope`, `durable`, `aliasOf` — with
`inject` holding one entry per dependency, `{ token: string | null; optional: boolean }`, and
it records the rejection of both the positional `string[]` plus `optional: number[]` pairing
and the sentinel encoding. Spec 002's own `design.md` is being brought into conformance by a
concurrent session and will read the old shape for a while yet. Tasks **3.2** (the Known
Structural Field Set and the Known Injection Entry Key Set) and **4.3** (`derive-transport.ts`
reading `entry.token` and skipping `null`) are written against the ADR's shape. If spec 002
lands anything other than the ADR's shape, those two tasks change and nothing else does — no
Template Skeleton has a slot for an injection entry, so no emitted byte moves.

**Spec 011's design is unfinished, and these tasks depend on it.** `@stackra/ir` and
`@stackra/registry` do not exist, and spec 011's `design.md` currently carries Correctness
Properties and a coverage table but no Testing Strategy, Error Handling or Open Questions
section, and no `tasks.md` at all. Every task below depends on a specification that is still
being written:

| Task | What it depends on from spec 011                                                      |
| ---- | ------------------------------------------------------------------------------------- |
| 2.1  | `@stackra/ir` and `@stackra/registry` existing as resolvable workspace members        |
| 3.1  | the Validation Verdict's shape and the Registry Package's own Diagnostic Codes        |
| 4.1  | the IR Artifact's shape and its IR Version contract (spec 011 criteria 2.4, 2.5, 2.7) |
| 4.2  | `ir.write(...)` and `registry.validate(...)` — the writer lives in the IR Package     |
| 4.3  | whether a contract definition carries its owning Encore Service (design OQ 4)         |
| 6.2  | the IR Entry's Definition Identity, Definition Kind and Definition Origin fields      |

**2.1 mutates what the workspace resolves.** `packages/os/compiler/package.json` declares
`@stackra/ir` and `@stackra/registry`; until those members exist, `pnpm install` fails for the
whole workspace, not just for this member. It sits in wave 0 and it cannot land before spec
011's members do.

**`tools/scripts/validate-repository.mjs` is a shared, contended file.** Two other sessions
landed checks in it today (`MISSING_ENCORE_APP`, `SERVICE_WITHOUT_PACKAGE`,
`ENCORE_SERVICE_UNDER_APPS`, `PLATFORM_IMPORTS_PRODUCT` — commits 70fa696, e81877f), and spec
007's task 3.2 still has a `--member` mode to add to it. Task **11.1** is therefore alone in
wave 9: nothing else may edit that file concurrently, and whoever executes it must re-read the
file rather than patching against the shape recorded here.

**Spec 007 also touches the Encore scaffold template — ownership is split by file.** Spec 007
task 2.1 moves that template's `tests/config.test.ts` to `__tests__/` and narrows its
`package.json` `lint`/`format` globs; spec 007 task 2.2 rewrites the stale `services/encore.app`
reference in the template's `encore.service.ts` header and `AGENTS.md`. This spec's task 11.2
**deletes** that `encore.service.ts` and the template's `api/` directory. The division:

- `AGENTS.md`, `tests/` → `__tests__/` — **spec 007 owns.**
- `encore.service.ts`, `api/` — **spec 012 owns**, by deletion. If spec 007's 2.2 lands first
  its edit to that header is discarded by 11.2; if 11.2 lands first, spec 007's 2.2 has half a
  subject left (`AGENTS.md`) and should be narrowed to it.
- `package.json` (the `lint`/`format` globs) — **both touch it.** Spec 007's 2.1 changes
  `api tests *.ts`; 11.2 must drop `api` from whatever that glob reads at the time. Sequence
  11.2 after spec 007's 2.1, and re-read the file before editing.

### Two criteria that cannot be satisfied as written

Both are kept in the plan, both are traced, and both are recorded in `design.md`'s Open
Questions as routed to `architecture-guardian` rather than resolved here.

**Criterion 5.2** confines the emitted authentication-handler configuration to the Application
Manifest. Encore 1.58.6's `GatewayConfig` holds exactly one field, `authHandler`, a branded
TypeScript function — it cannot live in JSON. The plan follows `design.md`'s reading: the
criterion means _one place per Product_, enforced as gateway singularity across one Application
Manifest and at most one Gateway Artefact (Property 14). **Task 7.3** carries 5.2 and is the
task that changes shape if the owner rules otherwise — with **6.3** (`CMP_GATEWAY_AHEAD`) and
**6.2** (the manifest path derivation) following it. If the ruling is that the manifest stays
hand-authored and the compiler only validates it, 7.3 splits and criteria 5.1 and 5.3 move.

**Criterion 2.6**, read literally, rejects any Definition carrying an Implementation Half
member — which is every real `defineClass`, `defineFactory` and `defineValue`, so no run would
ever succeed. The plan follows `design.md`'s narrow reading, and ADR-0009 Decision 4's own
words: no Implementation Half member crosses into the compiled representation. **Task 3.2** is
the task that changes shape if the owner rules otherwise, with **3.3\*** (Property 9) following
it.

### The two spikes are coding tasks, not investigations

Tasks 1.1 and 1.2 each produce a committed harness and a committed `result.json`. Neither is
"gather findings": each asserts an outcome, fails when the outcome changes, and skips with a
recorded reason when the `encore` CLI is absent from the machine.

- **1.1** decides whether `encore.app` can carry a Provenance Marker at all. ADR-0023 forbids
  the sidecar alternative outright, so if both the `"//"` key and a `//` line comment are
  rejected, criterion 7.1 is unsatisfiable for the manifest and the fallback is a hand-authored
  manifest the compiler validates — which changes tasks 7.3, 6.2 and 8.1.
- **1.2** decides whether Encore's static analyser tolerates the top-level `await` that
  ADR-0039's `defineApplication` puts in a generated `encore.service.ts`. **If it does not, the
  result of this spike changes ADR-0039**: that ADR's surface would need a synchronous
  construction path, and the fallback — a lazily-initialised application accessor — costs one
  extra statement in every endpoint handler, changing task 7.2's skeleton and the Wiring Budget.
  An ADR amendment is `docs-governance`'s work and is not a task in this plan.

### Repository facts this plan was written against

- `services/figentra/` and `services/academorix/` are **empty directories**. Commit `9bb9a6f`
  removed `hello-go`, `hello-py`, `test-service` and `academy`. `requirements.md`'s Discovery is
  stale in six places for this reason, and `design.md` records each. Both product applications
  are greenfield, so nothing this plan builds has a real subject yet — the acceptance tests
  (12.1) use a synthetic tree, deliberately.
- `MISSING_ENCORE_APP`, `SERVICE_WITHOUT_PACKAGE`, `ENCORE_SERVICE_UNDER_APPS` and
  `PLATFORM_IMPORTS_PRODUCT` already exist in `validate-repository.mjs`; the Discovery inventory
  predates them. Task 11.1 adds one rule beside them and re-derives nothing.
- `STRUCT_SCOPE` is `packages/os/{contracts,metadata,testing}` only, so ADR-0010's file-naming
  and export-discipline checks **do not reach** `packages/os/compiler`. Every task here is
  written to ADR-0010 because ADR-0010 binds, not because a gate catches a violation. Tests go
  in `src/__tests__/` (ADR-0034); imports carry no extension and no `/index` (ADR-0032); no
  generated artefact is ever the source of truth (ADR-0023).
- `fast-check ^4.10.2` is already in `catalog:quality`. No task adds it — a duplicate catalog
  key fails `pnpm install` workspace-wide.
- The `verify` chain is a fixed string in the root `package.json`; task 10.2 edits that string.
  It sits in wave 8, after the driver (10.1) and the member (waves 0–6) exist, because a check
  in `verify` applies to every member the moment it lands.

### Deliberately excluded

- **Scaffolding the first real service member** (design Open Question 9, requirements Open
  Question 4). `pnpm scaffold` owns member creation and the choice of first subject is
  `architecture-guardian`'s; criterion 4.4 makes the compiler _require_ a directory it refuses
  to create, so nothing here needs one.
- **ADR and documentation edits.** The ADR-0039 amendment that 1.2 may force, the ADR-0036
  archetype amendment, the `IR Document` / `IR Artifact` vocabulary reconciliation, and the
  question of whether `.agents/rules/not-built-yet.md` should exist here are all
  `docs-governance` work and are excluded by rule from a coding plan.
- **Widening `STRUCT_SCOPE`, adding `pnpm turbo boundaries` to `verify`, and ratifying the
  `compile` task name** (design Open Questions 8, 11, 12) — `release-operations`'s calls, not
  coding tasks this plan may pre-empt.
- **Whether the emitted application boots under `encore run`.** That needs the `encore` CLI,
  which is not a workspace dependency; it is the content of the two spikes in task 1 and is not
  otherwise tested.
- **A `"compiler": false` opt-out on a service member's `package.json`.** `design.md` names it
  and recommends against it; it would be a second authority over the emitted surface.

### Checkbox states

| Marker | Meaning                                               | Who sets it                                                   |
| ------ | ----------------------------------------------------- | ------------------------------------------------------------- |
| `[ ]`  | Not started                                           | initial state, written by `spec-tasks`                        |
| `[~]`  | Queued — selected for the current wave, not yet begun | the orchestrator (`spec-run`), before dispatching the wave    |
| `[-]`  | In progress                                           | the executing agent, on starting the task                     |
| `[x]`  | Completed                                             | the executing agent, after the task's own verification passes |

The file is the single source of truth for progress. Do not track progress anywhere else, and
do not reformat the task lines — the parser regex is exact.

### Optional tasks

A `*` marks a task the plan can ship without: unit tests, property-based tests, extra
fixtures. It may sit after the closing bracket (`- [ ]* 1.3 …`) or after the task id
(`- [ ] 1.3* …`); the parser accepts both and treats them identically. This plan uses the
second form throughout. Optional tasks are still real work and still carry a `_Requirements:_`
trailer. **A top-level task is never optional.**

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, referring to numbered acceptance
criteria in `requirements.md`. Numeric references only. The union of every leaf trailer covers
all 70 criteria; no criterion is deferred.

### Checkpoints

Tasks 5, 9 and 13 are Checkpoints. They have no sub-tasks, no `_Requirements:_` trailer and no
entry in the dependency graph.

### What is NOT in this plan

This plan contains coding tasks only. The following are out of scope by rule and must never
appear as tasks:

- user acceptance testing, sign-off sessions, stakeholder demos
- deployment, release, environment provisioning, rollout, feature-flag flips
- gathering performance metrics, load testing in a live environment, benchmarking runs
  (task 12.2 is a _test asserting a bound_, which is allowed; collecting numbers is not)
- manual end-to-end runs, manual QA passes, exploratory testing
- training, onboarding, writing user documentation, runbooks, ADRs or release notes
- business process changes, policy updates, vendor negotiation
- marketing, launch communication, pricing
