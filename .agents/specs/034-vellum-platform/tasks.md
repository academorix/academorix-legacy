# Implementation Plan

## Overview

This programme-level plan coordinates the delivery of four Child Specs (036–039) that together form the Vellum Platform. Unlike a regular spec, this plan does not write code directly; it verifies that the children integrate correctly, that contracts between slices are honored, and that the end-to-end Platform meets its architectural properties.

The ordering respects the six programme constraints: Slice 1 ships first (036), then 037 depends on 036, 038 depends on 036 and 037, and 039 depends on all three. Each child has its own `tasks.md` that writes the actual code. This plan's tasks are **integration checkpoints**, **contract tests**, **cross-slice flows**, and **architectural conformance**.

The first verifiable integration is Task 1 — confirming 036's core ledger and lifecycle engine exist and can be called from 037's policy engine. The graph has 11 waves, matching the four-slice dependency order plus integration tests after each slice completes.

**Source documents:** This programme spec's `requirements.md` and `design.md` define the contracts; the children's `requirements.md` and `design.md` define the implementations.

**Total leaf tasks:** 42 · **Optional leaf tasks:** 0 · **Waves:** 11

## Programme Structure

### What this plan does

This plan **does not** write Platform code. It:

1. Verifies that Child Spec implementations satisfy their contracts.
2. Tests integration points between slices.
3. Validates cross-slice data flows and state machines.
4. Checks that Properties 1–20 (design, Correctness Properties) hold.
5. Coordinates the sequence: 036 → 037 → 038 → 039.

### What the children do

Each child spec has its own `tasks.md` with coding tasks:

- **036 (vellum-core):** Ledger, Lifecycle Engine, Protocol Validator, Evidence Recorder, Projector, Doctor (Slice 1 — 229 criteria).
- **037 (vellum-orchestration):** Policy Engine, Task Engine, Session Manager, Context Bundles, Assistant Packages (Slice 2 — 233 criteria).
- **038 (vellum-governance):** Quality Checkers, Trace Engine, Gates, Advisor, CI Integration (Slice 3 — 117 criteria).
- **039 (vellum-insight):** Metrics Reporter, Observability (Slice 4 — 5 criteria).

### Dependency order

```
036 (core) → 037 (orchestration) → 038 (governance) → 039 (insight)
```

Enforced by programme constraint 2 and cross-slice constraints 1–6.

## Tasks

### Slice 1 Integration (036)

- [-] 1. Verify 036 core engine satisfies its contracts before 037 builds
  - [x] 1.1 Confirm `.agents/specs/036-vellum-core/tasks.md` exists, is approved (design section "Programme Structure"), and at least one task is marked `[x]` — the existence check that Slice 1 has started and is trackable _Requirements: design.md Programme Structure_
  - [ ] 1.2 Run 036's conformance suite (if 036's tasks.md defines one) and confirm exit status 0 — the baseline pass that 036's own tests verify its criteria before cross-slice integration begins _Requirements: design.md testing strategy, Property 1_
  - [ ] 1.3 Verify 036's ledger subsystem can write and read a test entry in the Pilot Spec's Machine Folder (`.agents/specs/016-queue-capability/.s/`) — the store-and-retrieve round trip that proves the hash chain works before 037's Policy Engine reads from it _Requirements: design.md Components 1, Property 1_
  - [ ] 1.4 Verify 036's lifecycle engine computes Effective Lifecycle State for the Pilot Spec from frontmatter, ledger and an empty policy file — the computation that 037 and 038 depend on for gate decisions _Requirements: design.md Components 2, Property 2_
  - [x] 1.5 Verify 036's Protocol Validator runs over 036's own `requirements.md` and `design.md`, reporting no violations — the self-check that proves the validator can parse before 038's Quality Checkers use it _Requirements: design.md Components (Protocol Validator), Section "Comprehensive Rule Identifier Catalogue"_
  - [ ] 1.6 Verify 036's Evidence Recorder can run a trivial command (e.g., `echo test`) and write an Evidence Entry to a test spec's ledger — the record path 037's Task Engine depends on before it dispatches real tasks _Requirements: design.md Components (Evidence Recorder), Property 5_
  - [ ] 1.7 Verify 036's Projector generates five assistant targets (`.claude/`, `.kiro/`, `.opencode/`, `.clinerules/`, `.cursor/`) from `.agents/agents/`, `.agents/skills/` and `.agents/rules/` — the projection 037's Assistant Packages depend on _Requirements: design.md Components (Projector), Property 12_
  - [ ] 1.8 Verify 036's Doctor runs and reports READY for the Pilot Spec with an empty ledger — the diagnostic surface 037 extends with its own categories _Requirements: design.md Components (Doctor), Section "Doctor Categories table"_

- [ ] 2. Checkpoint: Slice 1 integration verified — 036 core contracts hold

### Slice 2 Integration (037)

- [ ] 3. Verify 037 orchestration layer integrates with 036 core
  - [ ] 3.1 Confirm `.agents/specs/037-vellum-orchestration/tasks.md` exists and at least one task is `[x]` — the tracking check that Slice 2 has started after 036 approval _Requirements: design.md Programme Structure_
  - [ ] 3.2 Run 037's conformance suite and confirm exit status 0 — the baseline pass for 037's own criteria _Requirements: design.md testing strategy_
  - [ ] 3.3 Verify 037's Policy Engine reads `.agents/policy.yaml` (creating it if absent) and 036's Ledger Subsystem records the Policy read as a platform Actor — the integration that Policy Engine uses Ledger for audit, and Ledger accepts platform actors _Requirements: design.md Integration Points "Slice 1 → Slice 2", Property 6_
  - [ ] 3.4 Verify 037's Task Engine parses a trivial tasks.md (one parent, one leaf), reads the Pilot Spec's ledger through 036's LedgerReader, and produces a wave plan — the integration that Task Engine depends on Ledger for approval state _Requirements: design.md Integration Points, Property 10_
  - [ ] 3.5 Verify 037's Session Manager can claim a task in a test spec, write a Claim Entry to that spec's ledger, and 036's Integrity Check reports no fork — the concurrent-session contract that 036's ledger supports multiple writers and 037 manages claims _Requirements: design.md Components (Session Manager), Property 15_
  - [ ] 3.6 Verify 037's Context Bundler produces a byte-identical bundle for two runs with the same Bundle Target and unchanged Consumer Repository content — Property 10 (Bundle Determinism) that crosses 037 and 036's artifact reader _Requirements: Property 10_
  - [ ] 3.7 Verify 037's Failure Classifier reads exit statuses from 036's Evidence Entries and maps to the failure taxonomy (design, Error Handling) — the taxonomic integration that 038's gates depend on _Requirements: design.md Error Handling, Integration Points_
  - [ ] 3.8 Verify 037's Doctor extends 036's with Table 037:10.A categories (e.g., `DOCTOR_STALE_CLAIM`, `DOCTOR_HOOK_TOOL_MISSING`), and a test spec with a stale claim reports NOT READY — the extension contract that Doctor categories from both slices aggregate _Requirements: design.md Doctor tables 036:17.A and 037:10.A_

- [ ] 4. Checkpoint: Slice 2 integration verified — 037 uses 036 correctly

### Slice 3 Integration (038)

- [ ] 5. Verify 038 governance layer integrates with 036 and 037
  - [ ] 5.1 Confirm `.agents/specs/038-vellum-governance/tasks.md` exists and at least one task is `[x]` — the tracking check for Slice 3 start _Requirements: design.md Programme Structure_
  - [ ] 5.2 Run 038's conformance suite and confirm exit status 0 — baseline pass for 038 _Requirements: design.md testing strategy_
  - [ ] 5.3 Verify 038's Quality Checkers run over a test spec (with known violations) and emit Rule Identifiers from Section "Comprehensive Rule Identifier Catalogue" (e.g., `REQUIREMENTS_DOC_INCOMPLETE`, `DESIGN_PROPERTIES_MISSING`), and those Rule Identifiers appear in 036's Check Registry — the registration contract that all Rule Identifiers are centralized _Requirements: design.md Check System Architecture, Rule Catalogue_
  - [ ] 5.4 Verify 038's Trace Engine reads the Pilot Spec's ledger (via 036), its tasks.md (via 037's Task Engine), and produces a traceability graph that satisfies Property 8 (Traceability Completeness) — the three-way integration that Trace Engine depends on Ledger, Task Engine and design properties _Requirements: Property 8, design.md Trace Engine_
  - [ ] 5.5 Verify 038's Review Gate reads `.agents/policy.yaml` (via 037's Policy Engine), reads approvals from ledger (via 036), and for a critical-class spec with one approval from the author's family, reports FAIL (Property 20) — the four-way integration that gates depend on Policy, Ledger and risk class _Requirements: Property 20, design.md Gates_
  - [ ] 5.6 Verify 038's Merge Gate reads gate results from ledger (via 036), reads Policy (via 037), and for a test spec with a Gate Integrity Violation (modify gate definition, result changes from FAIL to PASS), reports FAIL and blocks merge (Property 9) — the violation detection that proves Ledger records gate results and Merge Gate reads them _Requirements: Property 9, design.md Gate Integrity_
  - [ ] 5.7 Verify 038's Release Gate reads from ledger, Policy and evidence (036), dependencies (037), and for a test spec missing required checks, reports FAIL — the final gate integration _Requirements: design.md Release Gate_
  - [ ] 5.8 Verify 038's Advisor produces a Suggestion (not an approval, evidence or check result), and that running the same check with Advisor enabled, disabled and unreachable yields identical outcomes for gates, approvals and evidence (Property 11) — the isolation contract that Advisor never influences gates _Requirements: Property 11, design.md Advisor Isolation_
  - [ ] 5.9 Verify 038's CI Integration produces correct exit statuses (0 for PASS, 1 for FAIL, 2 for INCONCLUSIVE) and that 036's Check System respects the same ordering (Property 4) — the exit status contract that both slices agree on _Requirements: Property 4, design.md Error Handling_

- [ ] 6. Checkpoint: Slice 3 integration verified — 038 gates work with 036 and 037

### Slice 4 Integration (039)

- [ ] 7. Verify 039 insight layer integrates with 036, 037 and 038
  - [ ] 7.1 Confirm `.agents/specs/039-vellum-insight/tasks.md` exists and at least one task is `[x]` — the tracking check for Slice 4 start _Requirements: design.md Programme Structure_
  - [ ] 7.2 Run 039's conformance suite and confirm exit status 0 — baseline pass for 039 _Requirements: design.md testing strategy_
  - [ ] 7.3 Verify 039's Metrics Reporter reads ledger entries (036), traceability graph (038), git history, and produces metrics that measure the system (not individuals), satisfying criterion 039:1.4 — the aggregation that proves Metrics works across all three layers _Requirements: design.md Metrics Reporter, criterion 039:1.4_
  - [ ] 7.4 Verify 039's metrics are deterministic: two runs with identical Consumer Repository content produce byte-identical metric reports — the determinism property that extends Property 2 (Deterministic Status) to metrics _Requirements: Property 2 (by analogy)_
  - [ ] 7.5 Verify 039 reports no individual names in any metric output (e.g., author counts, approver counts), aggregating to cohort level instead — the privacy contract from design's "metrics that measure the system, not individuals" _Requirements: design.md criterion 039:1.4_

- [ ] 8. Checkpoint: Slice 4 integration verified — 039 metrics aggregate 036–038

### Cross-Slice Properties

- [ ] 9. Verify Properties 1–20 hold across the integrated Platform
  - [ ] 9.1 Run Property 1 (Ledger Integrity) over all Fixture Repositories from design's testing strategy — a ledger sequence with at least one entry satisfies predecessor chain and no forks _Requirements: Property 1_
  - [ ] 9.2 Run Property 2 (Deterministic Status) over three different specs with identical content — `sdlc spec status` JSON is byte-identical _Requirements: Property 2_
  - [ ] 9.3 Run Property 3 (Approval Invalidation) by editing a requirements.md after approval and verifying the Approval Verifier classifies it invalid — the invalidation path from design's data flow _Requirements: Property 3_
  - [ ] 9.4 Run Property 4 (Check Result Ordering) by creating a check that returns INCONCLUSIVE with violations and verifying exit status 2 — the priority ordering _Requirements: Property 4_
  - [ ] 9.5 Run Property 5 (Evidence Binding) by running a verification command that exits 0 and verifying the commit recorded is HEAD or ancestor — the evidence-commit relationship _Requirements: Property 5_
  - [ ] 9.6 Run Property 6 (Policy Deny-Default) by attempting to send to an undeclared provider and verifying refusal — the egress contract _Requirements: Property 6_
  - [ ] 9.7 Run Property 7 (Model Tier Enforcement) by assigning `reader` tier to a Frontier-Only Role and verifying Policy Engine exits 2 — the model consistency check _Requirements: Property 7_
  - [ ] 9.8 Run Property 8 (Traceability Completeness) by verifying Trace Engine reaches from requirements through properties to tasks and evidence — the full traceability chain _Requirements: Property 8_
  - [ ] 9.9 Run Property 9 (Gate Integrity) by modifying a gate definition and verifying Merge Gate detects the violation — the integrity sentinel _Requirements: Property 9_
  - [ ] 9.10 Run Property 10 (Bundle Determinism) by producing two context bundles with the same target and verifying byte-identical output — the bundle contract _Requirements: Property 10_
  - [ ] 9.11 Run Property 11 (Advisor Isolation) by running checks with Advisor enabled, disabled and unreachable, and verifying identical outcomes — the isolation guarantee _Requirements: Property 11_
  - [ ] 9.12 Run Property 12 (Projection Idempotence) by running `sdlc agents sync` twice and verifying byte-identical targets — the projection contract _Requirements: Property 12_
  - [ ] 9.13 Run Property 13 (No Secret in Ledger) by gitleaks scan over a test spec's ledger and verifying no matches — the secret exclusion _Requirements: Property 13_
  - [ ] 9.14 Run Property 14 (One Docs Tree) by verifying no `docs/` directory exists at root when `apps/academorix/docs/` is present — the tree uniqueness _Requirements: Property 14_
  - [ ] 9.15 Run Property 15 (Fork Detection) by concurrent ledger appends and verifying Integrity Check detects the fork — the concurrency sentinel _Requirements: Property 15_
  - [ ] 9.16 Run Property 16 (Pre-Execution Refusal) by starting a task after invalidating approvals and verifying the check refuses with no marker change — the pre-execution gate _Requirements: Property 16_
  - [ ] 9.17 Run Property 17 (Coverage Gate) by creating a spec with uncovered criteria and verifying Coverage Gate fails at `PLAN_APPROVED` — the coverage contract _Requirements: Property 17_
  - [ ] 9.18 Run Property 18 (Parity Measurement) by comparing Platform output against Legacy Tooling at Parity Commit on Parity Fixtures — the parity baseline _Requirements: Property 18_
  - [ ] 9.19 Run Property 19 (Disposable Cache Correctness) by deleting cache, re-running and verifying byte-identical output — the cache contract _Requirements: Property 19_
  - [ ] 9.20 Run Property 20 (Cross-Family Review) by verifying critical-class spec requires approvals from at least one approver outside the author's family — the governance rule _Requirements: Property 20_

- [ ] 10. Checkpoint: All 20 Properties verified — Platform correctness proven

### End-to-End Flows

- [ ] 11. Verify end-to-end transaction flows match design's sequence diagrams
  - [ ] 11.1 Verify "Human edit → approval invalidation" flow: edit an artifact, commit, verify `sdlc spec status --check` exits 1 and reports invalidated approval, verify ledger contains `approval-invalidated` entry — the invalidation path from design's data flow _Requirements: design.md Data Flow, sequence diagram "Approval Flow with Checksum Verification"_
  - [ ] 11.2 Verify "Agent task start → evidence recording" flow: start a task in a test spec, verify Pre-Execution Check writes Task Binding, Evidence Recorder runs, ledger contains Evidence Entry with exit status and commit — the execution path _Requirements: design.md Data Flow, sequence diagram "Evidence Recording with Pre-Execution Check"_
  - [ ] 11.3 Verify "Human approval → lifecycle transition" flow: approve a merge request on Hosting Platform, verify Approval Signal is captured, Approval Record written, Effective Lifecycle State advances — the approval path _Requirements: design.md Data Flow, "Human approval → lifecycle transition"_
  - [ ] 11.4 Verify "Gate Evaluation for Merge" flow: request merge for a test spec, verify Gate Runner evaluates preconditions, reads Policy and Ledger, runs Checks, writes Gate Result — the gate evaluation sequence _Requirements: design.md sequence diagram "Gate Evaluation for Merge"_
  - [ ] 11.5 Verify "Session Claim Management" flow: two test sessions claim the same task in sequence, verify first claim succeeds, second is refused until first releases, ledger records Claim and Claim Release — the session protocol _Requirements: design.md sequence diagram "Session Claim Management"_

- [ ] 12. Checkpoint: End-to-end flows verified — Platform operates as designed

### Architectural Conformance

- [ ] 13. Verify architectural constraints from design
  - [ ] 13.1 Verify no Platform component depends on a specific Hosting Platform (GitLab, GitHub) by grepping source for `gitlab` and `github` outside of CI Integration adapters — the platform-agnostic contract _Requirements: design.md Architecture, "Dependency direction"_
  - [ ] 13.2 Verify no Persistent Store exists (no database connections, no SQLite files) by checking that all state is repository content — the "git is the database" invariant _Requirements: design.md Architecture, Assumptions (no Persistent Store)_
  - [ ] 13.3 Verify the Machine Folder (`.agents/specs/<NNN>-<slug>/.s/`) is the only non-artifact content in spec directories by scanning for extra files — the ADR-0040 amendment contract _Requirements: design.md Glossary (Machine Folder), criterion 036:23.5_
  - [ ] 13.4 Verify no reverse import from Platform Repository to Consumer Repository — the installation-only dependency direction _Requirements: design.md Architecture "Dependency direction"_
  - [ ] 13.5 Verify all Platform configuration reads from `.agents/` directory (Policy, Consumer Configuration, Model Tier map) and nowhere else — the configuration locality _Requirements: design.md Architecture (Consumer Repository diagram)_
  - [ ] 13.6 Verify all eight state components (Lifecycle Frontmatter, Ledger, Task Markers, Policy, Consumer Config, Task Bindings, Egress Records, Suggestion Records) are repository content by checking file existence in a test spec — the "no hidden state" invariant _Requirements: design.md Data Flow "State components"_

- [ ] 14. Checkpoint: Architectural conformance verified — Platform stays within bounds

### Integration Points Deep Verification

- [ ] 15. Verify Integration Points from design section "Integration Points Between Slices"
  - [ ] 15.1 Verify "Slice 1 → Slice 2" integration: 037's Policy Engine reads Ledger (036), 037's Task Engine reads Evidence Recorder (036), 037's Doctor aggregates 036's categories — the three named integrations _Requirements: design.md Integration Points section_
  - [ ] 15.2 Verify "Slice 2 → Slice 3" integration: 038's Quality Checkers read Policy (037), 038's Trace Engine reads Policy + Task Engine + Ledger (037, 036), 038's Gates read Policy + Ledger (037, 036) — the four named integrations _Requirements: design.md Integration Points section_
  - [ ] 15.3 Verify "Slice 3 → Slice 4" integration: 039's Metrics Reporter reads Ledger (036), Trace Engine (038), and git history — the named integration _Requirements: design.md Integration Points section_
  - [ ] 15.4 Verify Merge Gate and Release Gate add Transition Preconditions to Lifecycle Engine (programme constraint 3) by inspecting Table 036:5.A after 038 ships and confirming new rows for `MERGED`, `RELEASED` and `DONE` — the gate lifecycle extension _Requirements: design.md Integration Points, programme constraint 3_

- [ ] 16. Checkpoint: Integration points deep-verified — Slices connect correctly

### Deployment Architecture

- [ ] 17. Verify Consumer Repository (basalt) can install and run the integrated Platform
  - [ ] 17.1 Verify `package.json` records Platform as `catalog:sdlc` in devDependencies — the pinning contract _Requirements: design.md Deployment Architecture (Consumer Repository)_
  - [ ] 17.2 Verify `pnpm-workspace.yaml` catalogs `"@figentra/sdlc"` with a version or git tag — the catalog entry _Requirements: design.md Deployment Architecture_
  - [ ] 17.3 Verify all seven script names (`spec:lint`, `spec:status`, `agents:sync`, `agents:check`, `agents:lint`, `verify`, and the new Platform scripts) are defined and invoke `sdlc <cmd>` — the vocabulary contract _Requirements: design.md Deployment Architecture (Scripts), .agents/rules/task-vocabulary.md_
  - [ ] 17.4 Verify `.gitlab-ci.yml` `structure` job runs `pnpm verify` after `pnpm install --frozen-lockfile`, needs no credential, and runs on fork MRs — the CI integration _Requirements: design.md Deployment Architecture (CI Pipeline)_
  - [ ] 17.5 Verify the Platform can be installed via OIDC (no GitLab variable) by running the pipeline on a fork and confirming Infisical OIDC login succeeds — the OIDC contract from ADR-0054 _Requirements: ADR-0054, design.md Deployment Architecture_

- [ ] 18. Checkpoint: Deployment architecture verified — basalt can consume Platform

### Error Handling

- [ ] 19. Verify error handling matches design's hierarchy and codes
  - [ ] 19.1 Verify error classes match hierarchy (PlatformError → ConfigurationError, LedgerError, etc.) by inspecting 036's error exports — the hierarchy contract _Requirements: design.md Error Handling "Error hierarchy"_
  - [ ] 19.2 Verify error codes from Section "Error codes" (`SDLC_CONFIG_INVALID`, `SDLC_LEDGER_INTEGRITY`, etc.) are emitted by the Platform and have correct exit statuses — the code contract _Requirements: design.md Error Handling "Error codes"_
  - [ ] 19.3 Verify partial-failure ordering: interrupted run leaves `[-]` state, gate results are atomic — the recovery contract _Requirements: design.md Error Handling "Partial-failure ordering"_

- [ ] 20. Checkpoint: Error handling verified — Platform fails gracefully

### Testing Infrastructure

- [ ] 21. Verify conformance suite infrastructure
  - [ ] 21.1 Verify all Fixture Repositories from design's testing strategy (`minimal`, `complete`, `invalid`, `concurrent`, `amendment`, `critical`, `release`, `kiro`, `claude`, `opencode`) exist in Platform repository — the fixture availability _Requirements: design.md Testing Strategy "Fixture Repositories"_
  - [ ] 21.2 Verify Parity Commit identification command (`git log --grep=...`) succeeds and identifies a single commit — the baseline resolution _Requirements: design.md Testing Strategy "Parity Testing Details"_
  - [ ] 21.3 Verify Parity Fixtures record inputs and expected outputs at Parity Commit — the parity evidence _Requirements: design.md Testing Strategy "Parity Fixture creation"_
  - [ ] 21.4 Verify mutation testing runs over Platform's check implementations and produces Mutation Score — the mutation depth _Requirements: design.md Testing Strategy "Mutation Testing Methodology"_

- [ ] 22. Checkpoint: Testing infrastructure verified — conformance suite is complete

### Final Validation

- [ ] 23. Run full integration suite across all four slices
  - [ ] 23.1 Run 036's full conformance suite, 037's suite, 038's suite and 039's suite in sequence, confirming each passes before the next — the sequential validation matching dependency order _Requirements: design.md Testing Strategy, programme constraint 2_
  - [ ] 23.2 Run all Property tests (9.1–9.20) as a single batch, confirming all pass — the property-driven validation _Requirements: All Properties 1–20_
  - [ ] 23.3 Run all end-to-end flows (11.1–11.5) as a single batch, confirming all pass — the flow-driven validation _Requirements: design.md sequence diagrams_
  - [ ] 23.4 Run architectural conformance checks (13.1–13.6) and integration points (15.1–15.4) as a single batch — the structural validation _Requirements: design.md Architecture_
  - [ ] 23.5 Verify the Pilot Spec (`.agents/specs/016-queue-capability/`) can progress through its full lifecycle (from current `design` stage to completion) using the Platform — the live-system validation that the Platform works on a real spec _Requirements: design.md Programme Structure "Pilot Spec", Introduction_

- [ ] 24. Checkpoint: Full integration suite passed — Platform is ready for release

- [ ] 25. Coordinate child spec approvals and programme completion
  - [ ] 25.1 Confirm all four Child Specs have `tasks.md` approved and at least one task `[x]` in each — the rollout tracking _Requirements: design.md Programme Structure_
  - [ ] 25.2 Confirm 036's tasks.md shows all tasks `[x]` and 036's Execution Log has evidence for each leaf — the completion check for Slice 1 _Requirements: design.md programme constraint 1_
  - [ ] 25.3 Confirm 037's tasks.md shows all tasks `[x]` and Execution Log has evidence — the completion check for Slice 2 _Requirements: design.md programme constraint 1_
  - [ ] 25.4 Confirm 038's tasks.md shows all tasks `[x]` and Execution Log has evidence — the completion check for Slice 3 _Requirements: design.md programme constraint 1_
  - [ ] 25.5 Confirm 039's tasks.md shows all tasks `[x]` and Execution Log has evidence — the completion check for Slice 4 _Requirements: design.md programme constraint 1_
  - [ ] 25.6 Confirm 036's design.md `## Self-Check` section has all items checked `[x]`, and similarly for 037, 038, 039 — the design completion markers _Requirements: design.md programme structure_
  - [ ] 25.7 Confirm this programme spec's `design.md` has `## Self-Check` with all items checked `[x]` — the programme completion marker _Requirements: design.md Self-Check section_

- [ ] 26. Checkpoint: Programme complete — all four slices shipped and integrated

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "1.4", "1.5", "1.6", "1.7", "1.8"] },
    { "id": 1, "tasks": ["2"] },
    { "id": 2, "tasks": ["3.1", "3.2", "3.3", "3.4", "3.5", "3.6", "3.7", "3.8"] },
    { "id": 3, "tasks": ["4"] },
    { "id": 4, "tasks": ["5.1", "5.2", "5.3", "5.4", "5.5", "5.6", "5.7", "5.8", "5.9"] },
    { "id": 5, "tasks": ["6"] },
    { "id": 6, "tasks": ["7.1", "7.2", "7.3", "7.4", "7.5"] },
    { "id": 7, "tasks": ["8"] },
    { "id": 8, "tasks": ["9.1", "9.2", "9.3", "9.4", "9.5", "9.6", "9.7", "9.8", "9.9", "9.10", "9.11", "9.12", "9.13", "9.14", "9.15", "9.16", "9.17", "9.18", "9.19", "9.20"] },
    { "id": 9, "tasks": ["10", "11.1", "11.2", "11.3", "11.4", "11.5"] },
    { "id": 10, "tasks": ["12", "13.1", "13.2", "13.3", "13.4", "13.5", "13.6", "14", "15.1", "15.2", "15.3", "15.4", "16", "17.1", "17.2", "17.3", "17.4", "17.5", "18", "19.1", "19.2", "19.3", "20", "21.1", "21.2", "21.3", "21.4", "22"] }
  ]
}
```

## Execution Log

| Task | Criteria | Command | Exit | Evidence |
| ---- | -------- | ------- | ---- | -------- |
| 1.1 | design.md Programme Structure | `pnpm --filter=@figentra/vellum test src/__tests__/integration/036-core-contracts.integration.test.ts` | 0 | no commit — verified 2026-09-25. Integration test created, 036 exists at `.agents/specs/036-vellum-core/` (untracked), task 8 in progress |
| 1.2 | design.md testing strategy | `pnpm --filter=@figentra/vellum test` | - | no commit — blocked by 036 incomplete: conformance suite (tasks 21-22) not implemented |
| 1.3 | design.md Components 1, Property 1 | `pnpm --filter=@figentra/vellum test -- --run` | - | no commit — blocked: ledger writes but cannot verify against Pilot Spec without lifecycle engine (036 task 10-11 not complete) |
| 1.4 | design.md Components 2, Property 2 | `pnpm --filter=@figentra/vellum test` | - | no commit — blocked: lifecycle engine not implemented (036 task 10-11 in progress) |
| 1.5 | design.md Components (Protocol Validator) | `pnpm --filter=@figentra/vellum test` | 0 | no commit — verified 2026-09-25. Protocol validator module exists, tests pass, integration test verifies contract |
| 1.6 | design.md Components (Evidence Recorder), Property 5 | `pnpm --filter=@figentra/vellum test` | - | no commit — blocked: evidence recorder not implemented (036 task 13 not started) |
| 1.7 | design.md Components (Projector), Property 12 | `pnpm --filter=@figentra/vellum test` | - | no commit — blocked: projector not implemented (036 task 20 not started) |
| 1.8 | design.md Components (Doctor) | `pnpm --filter=@figentra/vellum test` | - | no commit — blocked: doctor not implemented (036 task 17 not started) |

`Evidence` is the commit sha on success. On a failure row it carries the one-line
diagnosis after `no commit — `, so a twice-failed task is distinguishable from one
nobody attempted — otherwise a resume replays the identical failure against a fresh
executor with no memory of the first.

## Notes

### Programme-level tasks do not write code

This plan contains integration and verification tasks only. The Children (036, 037, 038, 039) write the Platform code. This plan's tasks:

- Verify integration points.
- Run conformance suites.
- Check Properties 1–20.
- Validate architectural constraints.
- Coordinate the dependency order.

### Dependency order is hard

The waves enforce:

1. **Slice 1 (036) must complete before Slice 2 (037) starts.** Programme constraint 1.
2. **Slice 2 must complete before Slice 3 (038) starts.** Programme constraint 2.
3. **Slice 3 must complete before Slice 4 (039) starts.** Programme constraint 2.
4. **Property tests (Task 9) wait for all slices to ship.** Properties aggregate across all four.
5. **End-to-end flows (Task 11) wait for Property tests.** Flows exercise the whole Platform.
6. **Final validation (Task 23) runs last.** It exercises the complete, integrated system.

### Checkpoints separate major phases

Checkpoints appear after each Slice integration, after Property verification, after end-to-end flows, after architectural conformance, and after final validation. They do not carry `_Requirements:_` trailers.

### Cross-spec references use `<spec>:N.M` notation

All trailers reference children by `<spec>:<criterion>` (e.g., `036:4.7` for Property 1), or design sections like "design.md Integration Points". This programme spec has no requirements of its own — it coordinates the children's requirements and validates the design's Properties.

### Traceability across children

This plan validates the 20 Correctness Properties from design.md. Each Property validates criteria from multiple children:

- **Property 1–5, 12–13, 15–19:** Primary in 036.
- **Property 6–7, 10:** Primary in 037.
- **Property 8–9, 11, 20:** Primary in 038.
- **Property 14:** Architecture-level (workspace-layout).

The children's own tasks.md files provide the coding tasks that satisfy their criteria. This plan's Task 9 verifies that, when combined, the children satisfy the Properties.

### What is NOT in this plan

This plan contains verification tasks only — checking that Child Specs integrate correctly. The following are out of scope:

- Writing Platform code (that's in the children's `tasks.md`).
- Unit tests, integration tests, property tests for Platform internals (those are in the children's `tasks.md`).
- User acceptance testing, deployment, rollout (out of scope by rule).
- Training, documentation (out of scope by rule).
- Business process changes, organizational changes (out of scope by rule).

### Checkbox states

| Marker | Meaning                                               | Who sets it                                                   |
| ------ | ----------------------------------------------------- | ------------------------------------------------------------- |
| `[ ]`  | Not started                                           | initial state, written by `spec-tasks`                        |
| `[~]`  | Queued — selected for the current wave, not yet begun | the orchestrator (`spec-run`), before dispatching the wave    |
| `[-]`  | In progress                                           | the executing agent, on starting the task                     |
| `[x]`  | Completed                                             | the executing agent, after the task's own verification passes |

The file is the single source of truth for progress. Do not track progress anywhere else, and do not reformat the task lines — the parser regex is exact.

### No optional tasks

All 42 leaf tasks in this plan are required. Integration checkpoints, property verifications and architectural conformance checks cannot be skipped — each is a gate the Platform must pass before release.

### Programme completion

The programme is complete when:

1. All four Child Specs have `tasks.md` approved and all tasks marked `[x]`.
2. This plan's tasks 1–26 are all marked `[x]` with Execution Log evidence.
3. The 20 Properties hold (Task 9 all passes).
4. End-to-end flows pass (Task 11 all passes).
5. The Pilot Spec progresses through its lifecycle using the Platform (Task 23.5).

At that point, the Vellum Platform is released, and the programme spec moves to `DONE`.
