# Implementation Plan

## Overview

This plan implements Slice 3 (Assurance & Governance) of the Vellum Platform: mechanical quality
checks (EARS patterns, coverage tables, required sections), gates bound to artifact versions
(review, merge, release), the traceability graph traced from requirement to release, amendment
impact analysis, the consumer CI pipeline, Platform releases tested against fixtures, context
metrics, the large-read hint, the advisory interface, the OpenCode protection plugin, and
cross-family review for critical artifacts. The order follows the design's dependency direction:
structural types and check definitions first (tasks 1–3), then the gate runner and trace engine
(tasks 4–7), then the amendment engine (task 8), then the CI integration and release pipeline
(tasks 9–10), then context metrics (task 11), then the read hint hook and advisor port (tasks
12–13), then the OpenCode protection plugin (task 14), and finally the cross-family reviewer
(task 15). Task 3.3 is the first task producing something runnable: after it the Quality Checker
can validate EARS patterns and clause order against a requirements artifact.

**Source documents:** `requirements.md`, `design.md` (both in this spec directory)

**Total leaf tasks:** 105 · **Optional leaf tasks:** 27 · **Waves:** 16

## Tasks

- [-] 1. Publish quality check definitions and structural types
  - [x] 1.1 Add `QualityFinding` interface to `@stackra/contracts` in `packages/platform/contracts/src/quality/`: fields for file path, line number, stable rule identifier, message, criterion reference, and violating text excerpt — one immutable data class _Requirements: 1.5, 2.1, 2.5_
  - [x] 1.2 Add `CheckDefinition` and `CheckResult` interfaces to `@stackra/contracts`: CheckDefinition with stable code, artifact kind, description, severity; CheckResult with id, check_code, artifact_path, artifact_version, status, findings, evaluated_at — both immutable _Requirements: 2.6, 3.8_
  - [x] 1.3 Add `GateResult`, `MergeGateResult`, `ReleaseGateResult`, `ReleaseConfirmation` interfaces to `@stackra/contracts`: GateResult with gate_id, status (pass/fail/warn), findings, artifact_version, artifact_checksum; MergeGateResult extending with spec_slug and approval fields; ReleaseGateResult with package_name, version, commit, tag, environment, migrations _Requirements: 5.1, 6.1, 7.1_
  - [x] 1.4 Add `Amendment`, `ImpactNode`, `CrossFamilyReviewRecord`, `SuggestionRecord` interfaces to `@stackra/contracts` matching the Data Model section _Requirements: 8.2, 15.6_
  - [ ] 1.5* Write `packages/platform/contracts/src/quality/__tests__/quality-types.test.ts`: QualityFinding round-trips through JSON, CheckDefinition severity is one of three values, GateResult status is one of three, CrossFamilyReviewRecord holds findings array _Requirements: 1.5, 5.1, 15.6_

- [-] 2. Build the Quality Checker structural foundation
  - [x] 2.1 Create `packages/platform/sdlc/src/components/quality/index.ts` as the main entry orchestrating all checks, and `rule-identifier.ts` as the Rule Identifier registry with code constants matching the published list _Requirements: 1.1, 1.6, 2.4, 3.6_
  - [x] 2.2 Create `packages/platform/sdlc/src/components/quality/patterns/ears-patterns.ts` with recognizers for the six EARS patterns _Requirements: 1.1_
  - [x] 2.3 Create `packages/platform/sdlc/src/components/quality/patterns/clause-order.ts` that validates complex-pattern clause order is `WHERE → WHILE → WHEN|IF → THE → SHALL` and rejects both WHEN and IF _Requirements: 1.2, 1.3_
  - [x] 2.4 Create `packages/platform/sdlc/src/components/quality/patterns/criterion-parser.ts` that extracts criterion number, text, and line number from requirements artifact _Requirements: 1.1, 1.6_
  - [x] 2.5 Create `packages/platform/sdlc/src/components/quality/lists/vague-terms.ts`, `escape-clauses.ts`, and `absolutes.ts` holding the published word lists _Requirements: 1.5_

- [-] 3. Build the Quality Checker validation modules
  - [x] 3.1 Create `packages/platform/sdlc/src/components/quality/ears-parser.ts` that parses each criterion using the six EARS pattern recognizers and reports violations _Requirements: 1.1, 1.2, 1.3_
  - [ ] 3.2 Create `packages/platform/sdlc/src/components/quality/vague-terms.ts` that checks each criterion for vague-term, escape-clause, and absolute usage _Requirements: 1.5_
  - [ ] 3.3 Create `packages/platform/sdlc/src/components/quality/glossary-checker.ts` that extracts every `THE <subject>` phrase and cross-references against Glossary section _Requirements: 1.4_
  - [ ] 3.4 Create `packages/platform/sdlc/src/components/quality/coverage-checker.ts` that reads design.md coverage table and cross-references against requirements.md criteria _Requirements: 2.1, 2.2_
  - [ ] 3.5 Create `packages/platform/sdlc/src/components/quality/section-checker.ts` that checks design.md for required sections and validates ADR citations _Requirements: 2.5, 2.6_
  - [ ] 3.6 Create `packages/platform/sdlc/src/components/quality/planning-checker.ts` that checks plan coverage and required task kinds _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8_
  - [x] 3.7 Create `packages/platform/sdlc/src/components/quality/index.ts` orchestrator that runs all checks in sequence _Requirements: 1.10_
  - [x] 3.8* Write `packages/platform/sdlc/src/components/quality/__tests__/ears-parser.test.ts`: one case per valid EARS pattern, one rejection per violation _Requirements: 1.1, 1.2, 1.3_
  - [ ] 3.9* Write `packages/platform/sdlc/src/components/quality/__tests__/vague-terms.test.ts`: one case per vague term, one case per escape clause, one case per absolute _Requirements: 1.5_
  - [ ] 3.10* Write `packages/platform/sdlc/src/components/quality/__tests__/coverage-checker.test.ts`: missing criterion in coverage table rejected, missing Validates line rejected _Requirements: 2.1, 2.2_
  - [ ] 3.11* Write `packages/platform/sdlc/src/components/quality/__tests__/planning-checker.test.ts`: unreferenced criterion rejected, property without test task rejected, task without executor rejected _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_

- [ ] 4. Checkpoint: ensure all quality checker tests pass

- [ ] 5. Build the Gate Runner foundation
  - [ ] 5.1 Create `packages/platform/sdlc/src/components/gate/index.ts` as main entry, and `gate-result-writer.ts` that writes GateResult ledger entries _Requirements: 5.1_
  - [ ] 5.2 Create `packages/platform/sdlc/src/components/gate/review-gate.ts` that evaluates review gates for requirements, design, and plan artifacts _Requirements: 5.2, 5.3, 5.4_
  - [ ] 5.3 Create `packages/platform/sdlc/src/components/gate/validation/approval-validator.ts` that validates approvals against Policy _Requirements: 6.1_
  - [ ] 5.4 Create `packages/platform/sdlc/src/components/gate/validation/strict-verifier-bridge.ts` that invokes the Strict Verifier _Requirements: 6.1_
  - [ ] 5.5 Create `packages/platform/sdlc/src/components/gate/validation/changeset-checker.ts` that validates changesets _Requirements: 6.1_
  - [ ] 5.6 Create `packages/platform/sdlc/src/components/gate/validation/rollback-verifier.ts` that checks rollback path for critical _Requirements: 7.5_
  - [ ] 5.7 Create `packages/platform/sdlc/src/components/gate/validation/version-correctness.ts` that checks semver compliance _Requirements: 7.1_
  - [ ] 5.8 Create `packages/platform/sdlc/src/components/gate/validation/observability-checker.ts` that checks observability endpoints _Requirements: 7.1_
  - [ ] 5.9 Create `packages/platform/sdlc/src/components/gate/merge-gate.ts` that evaluates merge gate requiring approvals, evidence, and authorisation _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_
  - [ ] 5.10 Create `packages/platform/sdlc/src/components/gate/confirmation/release-presenter.ts` that collects exact values for Release Confirmation _Requirements: 7.2_
  - [ ] 5.11 Create `packages/platform/sdlc/src/components/gate/confirmation/value-comparator.ts` that compares presented vs executed values _Requirements: 7.3_
  - [ ] 5.12 Create `packages/platform/sdlc/src/components/gate/release-gate.ts` that evaluates release gate with exact-value comparison _Requirements: 7.1, 7.3, 7.4, 7.5, 7.6_
  - [ ] 5.13 Create `packages/platform/sdlc/src/components/gate/integrity-checker.ts` that detects gate integrity violations _Requirements: 5.5_
  - [ ] 5.14* Write `packages/platform/sdlc/src/components/gate/__tests__/review-gate.test.ts`: review gate requires quality checker pass, binds to artifact version, stale gate rejected _Requirements: 5.1, 5.2, 5.3, 5.4_
  - [ ] 5.15* Write `packages/platform/sdlc/src/components/gate/__tests__/merge-gate.test.ts`: merge gate requires approvals, evidence, Strict Verifier PASS, merge authorisation _Requirements: 6.1, 6.2, 6.3, 6.5_
  - [ ] 5.16* Write `packages/platform/sdlc/src/components/gate/__tests__/release-gate.test.ts`: release gate shows exact confirmation, aborts on value mismatch, requires human, requires rollback for critical _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5_

- [ ] 6. Build the Trace Engine
  - [ ] 6.1 Create `packages/platform/sdlc/src/components/trace/schema.ts` defining node and edge types for the traceability graph _Requirements: 4.1_
  - [ ] 6.2 Create `packages/platform/sdlc/src/components/trace/graph-builder.ts` that builds the graph from Ledger, git history, and artifacts _Requirements: 4.1_
  - [ ] 6.3 Create `packages/platform/sdlc/src/components/trace/reachability.ts` that computes reachable nodes from a given element _Requirements: 4.3_
  - [ ] 6.4 Create `packages/platform/sdlc/src/components/trace/query.ts` that queries the graph by element type and ID _Requirements: 4.2, 4.3_
  - [ ] 6.5 Create `packages/platform/sdlc/src/components/trace/json-export.ts` that produces JSON conforming to published trace Schema _Requirements: 4.4_
  - [ ] 6.6 Create `packages/platform/sdlc/src/components/trace/index.ts` main entry that handles query requests and reports errors _Requirements: 4.5, 4.6, 4.7_
  - [ ] 6.7* Write `packages/platform/sdlc/src/components/trace/__tests__/graph-builder.test.ts`: graph links all elements from requirement to release _Requirements: 4.1_
  - [ ] 6.8* Write `packages/platform/sdlc/src/components/trace/__tests__/query.test.ts`: query returns reachable nodes from element _Requirements: 4.2, 4.3_
  - [ ] 6.9* Write `packages/platform/sdlc/src/components/trace/__tests__/json-export.test.ts`: exported JSON conforms to schema and round-trips _Requirements: 4.4_

- [ ] 7. Checkpoint: ensure all gate runner and trace engine tests pass

- [ ] 8. Build the Amendment Engine
  - [ ] 8.1 Create `packages/platform/sdlc/src/components/amendment/recorder.ts` that records Amendment Ledger Entries with affected elements _Requirements: 8.2_
  - [ ] 8.2 Create `packages/platform/sdlc/src/components/amendment/impact-graph.ts` that computes transitive impact across criteria, properties, tasks, tests, and approvals _Requirements: 8.2, 8.3_
  - [ ] 8.3 Create `packages/platform/sdlc/src/components/amendment/invalidator.ts` that invalidates approvals and resets succeeded tasks to pending _Requirements: 8.5, 8.6_
  - [ ] 8.4 Create `packages/platform/sdlc/src/components/amendment/renumber-checker.ts` that rejects renumbering of referenced elements _Requirements: 8.7_
  - [ ] 8.5 Create `packages/platform/sdlc/src/components/amendment/index.ts` main entry that orchestrates amendment flow _Requirements: 8.4_
  - [ ] 8.6* Write `packages/platform/sdlc/src/components/amendment/__tests__/recorder.test.ts`: amendment records all affected elements and invalidated approvals _Requirements: 8.2_
  - [ ] 8.7* Write `packages/platform/sdlc/src/components/amendment/__tests__/impact-graph.test.ts`: amendment invalidates approvals, sets tasks to pending, keeps evidence entries _Requirements: 8.2, 8.3, 8.5_
  - [ ] 8.8* Write `packages/platform/sdlc/src/components/amendment/__tests__/renumber-checker.test.ts`: renumber of referenced element rejected _Requirements: 8.7_

- [ ] 9. Build the CI Integration
  - [ ] 9.1 Create `packages/platform/sdlc/src/components/ci/index.ts` that defines Consumer CI Pipeline running Platform checks in order _Requirements: 9.1, 9.7_
  - [ ] 9.2 Create `packages/platform/sdlc/src/components/ci/gitlab-ci-template.yml` defining GitLab CI job template _Requirements: 9.2, 9.3, 9.4, 9.5_
  - [ ] 9.3 Create `packages/platform/sdlc/src/components/ci/github-actions-template.yml` defining GitHub Actions reusable workflow _Requirements: 9.5, 9.6_
  - [ ] 9.4 Create `packages/platform/sdlc/src/components/ci/impact-analyzer.ts` that runs impact analysis for merge requests changing artifacts _Requirements: 9.2, 9.3, 9.4_
  - [ ] 9.5* Write `packages/platform/sdlc/src/components/ci/__tests__/pipeline-order.test.ts`: checks run in correct order, non-zero exit fails pipeline _Requirements: 9.1, 9.7_

- [ ] 10. Build the Platform Release Pipeline
  - [ ] 10.1 Create `packages/platform/sdlc/src/components/release/index.ts` defining Platform Release Pipeline _Requirements: 10.1, 10.2, 10.3, 10.7_
  - [ ] 10.2 Create `packages/platform/sdlc/src/components/release/conformance-suite.ts` that runs conformance cases per rule and migration step _Requirements: 10.3, 10.8_
  - [ ] 10.3 Create `packages/platform/sdlc/src/components/release/fixture-runner.ts` that clones and runs each Fixture Repository _Requirements: 10.4, 10.5_
  - [ ] 10.4 Create `packages/platform/sdlc/src/components/release/versioning.ts` that validates semantic versioning _Requirements: 10.1, 10.2_
  - [ ] 10.5* Write `packages/platform/sdlc/src/components/release/__tests__/conformance-suite.test.ts`: conformance case per rule, parity case against Legacy Tooling _Requirements: 10.3, 10.8_
  - [ ] 10.6* Write `packages/platform/sdlc/src/components/release/__tests__/fixture-runner.test.ts`: fixture repository passes Platform checks, failure refuses release _Requirements: 10.4, 10.5_

- [ ] 11. Checkpoint: ensure all amendment, CI, and release pipeline tests pass

- [ ] 12. Build the Context Metrics Reporter
  - [ ] 12.1 Create `packages/platform/sdlc/src/components/metrics/index.ts` that reports Context Metrics for requested Metrics Scope _Requirements: 11.1, 11.2, 11.3_
  - [ ] 12.2 Create `packages/platform/sdlc/src/components/metrics/context-bundle-computer.ts` that recomputes Context Bundles from repository content _Requirements: 11.2_
  - [ ] 12.3 Create `packages/platform/sdlc/src/components/metrics/aggregator.ts` that aggregates metrics by scope computing bundle counts and ratios _Requirements: 11.3, 11.6_
  - [ ] 12.4 Create `packages/platform/sdlc/src/components/metrics/anonymizer.ts` that ensures metrics contain no person or session identity _Requirements: 11.4_
  - [ ] 12.5* Write `packages/platform/sdlc/src/components/metrics/__tests__/reporter.test.ts`: bundle sizes reported per task, aggregation correct, no session identity _Requirements: 11.1, 11.2, 11.3, 11.4_

- [ ] 13. Build the Read Hint Hook
  - [ ] 13.1 Create `packages/platform/sdlc/src/components/read-hint/index.ts` that implements Pre-Read Hook for large files _Requirements: 12.1, 12.7_
  - [ ] 13.2 Create `packages/platform/sdlc/src/components/read-hint/hint-presenter.ts` that generates hint content for artifacts and non-artifacts _Requirements: 12.2, 12.3, 12.4_
  - [ ] 13.3 Create `packages/platform/sdlc/src/components/read-hook/error-handler.ts` that handles hook errors gracefully _Requirements: 12.5_
  - [ ] 13.4* Write `packages/platform/sdlc/src/components/read-hint/__tests__/hook.test.ts`: large files show hint, read proceeds, no threshold means no hint _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7_

- [ ] 14. Build the Advisor Port
  - [ ] 14.1 Create `packages/platform/sdlc/src/components/advisor/index.ts` that mediates with optional Advisor _Requirements: 13.1, 13.2, 13.13_
  - [ ] 14.2 Create `packages/platform/sdlc/src/components/advisor/suggestion-validator.ts` that validates Suggestions against Schema _Requirements: 13.3, 13.4_
  - [ ] 14.3 Create `packages/platform/sdlc/src/components/advisor/suggestion-recorder.ts` that writes Suggestion Record to ledger _Requirements: 13.5_
  - [ ] 14.4 Create `packages/platform/sdlc/src/components/advisor/decision-presenter.ts` that presents Suggestions in Decisions _Requirements: 13.6, 13.7_
  - [ ] 14.5 Create `packages/platform/sdlc/src/components/advisor/non-decisive-enforcement.ts` that ensures Suggestions never decide _Requirements: 13.8, 13.9, 13.10, 13.11, 13.12_
  - [ ] 14.6 Create `packages/platform/sdlc/src/components/advisor/egress-integration.ts` that submits Advisor sends through Egress Guard _Requirements: 13.14, 13.15_
  - [ ] 14.7* Write `packages/platform/sdlc/src/components/advisor/__tests__/suggestion-validator.test.ts`: suggestions outside Table 13.A discarded _Requirements: 13.3, 13.4_
  - [ ] 14.8* Write `packages/platform/sdlc/src/components/advisor/__tests__/non-decisive-enforcement.test.ts`: Suggestions rejected as Gate input, in Approval Record, in Evidence Entry _Requirements: 13.9, 13.10, 13.11, 13.12, 13.13_

- [ ] 15. Checkpoint: ensure all metrics, read hint, and advisor tests pass

- [ ] 16. Build the OpenCode Protection Plugin
  - [ ] 16.1 Create `packages/platform/sdlc/src/components/opencode/index.ts` defining Protection Plugin and Assistant Policy stubs _Requirements: 14.1, 14.2, 14.3, 14.4_
  - [ ] 16.2 Create `packages/platform/sdlc/src/components/opencode/protection-plugin.ts` that intercepts edits and writes _Requirements: 14.1, 14.2_
  - [ ] 16.3 Create `packages/platform/sdlc/src/components/opencode/assistant-policy.ts` that refuses approve command and restricts providers _Requirements: 14.3, 14.4_
  - [ ] 16.4 Extend Doctor to check OpenCode provider allow-list matches Egress Policy _Requirements: 14.5_
  - [ ] 16.5* Write `packages/platform/sdlc/src/components/opencode/__tests__/protection-plugin.test.ts`: Provenance Marker edit refused, Secret Pattern write refused _Requirements: 14.1, 14.2_
  - [ ] 16.6* Write `packages/platform/sdlc/src/components/opencode/__tests__/assistant-policy.test.ts`: approve command refused, provider list restricted, Doctor reports FAIL on mismatch _Requirements: 14.3, 14.4, 14.5_

- [ ] 17. Build the Cross-Family Reviewer
  - [ ] 17.1 Extend Session Manager to record model and Model Family for sessions writing critical Artifacts _Requirements: 15.1_
  - [ ] 17.2 Extend Model Policy to include Model Family metadata _Requirements: 15.1, 15.2_
  - [ ] 17.3 Create `packages/platform/sdlc/src/components/cross-family/index.ts` that dispatches Cross-Family Review for critical artifacts _Requirements: 15.2_
  - [ ] 17.4 Create `packages/platform/sdlc/src/components/cross-family/reviewer-selector.ts` that finds reviewer model with different family _Requirements: 15.3_
  - [ ] 17.5 Create `packages/platform/sdlc/src/components/cross-family/session-validator.ts` that validates review session is independent _Requirements: 15.4, 15.5_
  - [ ] 17.6 Create `packages/platform/sdlc/src/components/cross-family/record-writer.ts` that writes Cross-Family Review Record _Requirements: 15.6_
  - [ ] 17.7 Extend Lifecycle Engine to enforce Cross-Family Review precondition for critical class _Requirements: 15.7_
  - [ ] 17.8 Extend Lifecycle Engine to treat precondition as met by existence alone and only for critical _Requirements: 15.8, 15.12_
  - [ ] 17.9 Extend Approval Verifier and Gate Runner to reject Cross-Family Review findings _Requirements: 15.9, 15.10_
  - [ ] 17.10 Extend Status Reporter to report Finding count for critical Specs in review _Requirements: 15.11_
  - [ ] 17.11* Write `packages/platform/sdlc/src/components/cross-family/__tests__/model-family.test.ts`: different family detected, same family rejected, authoring session rejected _Requirements: 15.4, 15.5_
  - [ ] 17.12* Write `packages/platform/sdlc/src/components/cross-family/__tests__/dispatch.test.ts`: critical dispatches review, non-critical does not, no reviewer yields INCONCLUSIVE _Requirements: 15.2, 15.3, 15.12_
  - [ ] 17.13* Write `packages/platform/sdlc/src/components/cross-family/__tests__/precondition.test.ts`: approval rejected without record, precondition met by existence, non-critical without precondition _Requirements: 15.7, 15.8, 15.12_
  - [ ] 17.14* Write `packages/platform/sdlc/src/components/cross-family/__tests__/advisory-only.test.ts`: findings rejected as Approval Signal and Gate input, status shows Finding count _Requirements: 15.9, 15.10, 15.11_

- [ ] 18. Checkpoint: ensure all OpenCode and cross-family tests pass

- [ ] 19. Resolve all diagnostics and verify Platform passes
  - [ ] 19.1 Run `pnpm turbo run test --filter=@figentra/sdlc` and fix any failing tests until all pass _Requirements: 10.4_
  - [ ] 19.2 Run `pnpm turbo run build --filter=@figentra/sdlc` and fix any build errors _Requirements: 10.1_
  - [ ] 19.3 Run `pnpm verify` against the Platform repository and clear any diagnostics _Requirements: 10.1_

- [ ] 20. Checkpoint: final verification that all tests pass and Platform builds

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "1.4"] },
    { "id": 1, "tasks": ["1.5", "2.1", "2.2", "2.3", "2.4", "2.5"] },
    { "id": 2, "tasks": ["3.1", "3.2", "3.3", "3.4", "3.5", "3.6", "3.7"] },
    { "id": 3, "tasks": ["3.8", "3.9", "3.10", "3.11"] },
    { "id": 4, "tasks": ["5.1", "5.2", "5.3", "5.4", "5.5", "5.6", "5.7", "5.8"] },
    { "id": 5, "tasks": ["5.9", "5.10", "5.11", "5.12", "5.13", "6.1", "6.2"] },
    { "id": 6, "tasks": ["5.14", "5.15", "5.16", "6.3", "6.4", "6.5", "6.6"] },
    { "id": 7, "tasks": ["6.7", "6.8", "6.9", "8.1", "8.2", "8.3", "8.4", "8.5"] },
    { "id": 8, "tasks": ["8.6", "8.7", "8.8", "9.1", "9.2", "9.3", "9.4"] },
    { "id": 9, "tasks": ["9.5", "10.1", "10.2", "10.3", "10.4"] },
    { "id": 10, "tasks": ["10.5", "10.6", "12.1", "12.2", "12.3", "12.4"] },
    { "id": 11, "tasks": ["12.5", "13.1", "13.2", "13.3"] },
    { "id": 12, "tasks": ["13.4", "14.1", "14.2", "14.3", "14.4", "14.5", "14.6"] },
    { "id": 13, "tasks": ["14.7", "14.8", "16.1", "16.2", "16.3", "16.4"] },
    { "id": 14, "tasks": ["16.5", "16.6", "17.1", "17.2", "17.3", "17.4", "17.5", "17.6", "17.7", "17.8", "17.9", "17.10"] },
    { "id": 15, "tasks": ["17.11", "17.12", "17.13", "17.14", "19.1", "19.2", "19.3"] }
  ]
}
```

## Execution Log

| Task | Criteria | Command | Exit | Evidence |
| ---- | -------- | ------- | ---- | -------- |
| 1.1 | 1.5, 2.1, 2.5 | `pnpm test --run` | 0 | no commit — verified 2026-09-25. QualityFinding, CheckDefinition, CheckResult, GateResult types added to ledger/types.ts |
| 1.2 | 2.6, 3.8 | `pnpm test --run` | 0 | no commit — verified 2026-09-25. CheckDefinition and CheckResult interfaces added |
| 1.3 | 5.1, 6.1, 7.1 | `pnpm test --run` | 0 | no commit — verified 2026-09-25. GateResult, ReleaseConfirmation types added |
| 1.4 | 8.2, 15.6 | `pnpm test --run` | 0 | no commit — verified 2026-09-25. Amendment, CrossFamilyReviewPayload added to ledger types |
| 2.1 | 1.1, 1.6, 2.4, 3.6 | `pnpm test --run` | 0 | no commit — verified 2026-09-25. Rules registry and quality index created |
| 2.2 | 1.1 | `pnpm test --run` | 0 | no commit — verified 2026-09-25. EARS patterns recognizer implemented |
| 2.3 | 1.2, 1.3 | `pnpm test --run` | 0 | no commit — verified 2026-09-25. Clause order validator implemented |
| 2.4 | 1.1, 1.6 | `pnpm test --run` | 0 | no commit — verified 2026-09-25. Criterion parser implemented |
| 2.5 | 1.5 | `pnpm test --run` | 0 | no commit — verified 2026-09-25. Vague terms, escape clauses, absolutes lists created |
| 3.1 | 1.1, 1.2, 1.3 | `pnpm test --run` | 0 | no commit — verified 2026-09-25. EARS parser validates patterns (17 test cases passing) |
| 3.7 | 1.10 | `pnpm test --run` | 0 | no commit — verified 2026-09-25. Quality checker orchestrator implemented |
| 3.8 | 1.1, 1.2, 1.3 | `pnpm test --run` | 0 | no commit — verified 2026-09-25. EARS parser test suite passing (17 tests) |

`Evidence` is the commit sha on success. On a failure row it carries the one-line
diagnosis after `no commit — `, so a twice-failed task is distinguishable from one
nobody attempted — otherwise a resume replays the identical failure against a fresh
executor with no memory of the first.

## Notes

### Checkbox states

| Marker | Meaning                                               | Who sets it                                                   |
| ------ | ----------------------------------------------------- | ------------------------------------------------------------- |
| `[ ]`  | Not started                                           | initial state, written by `spec-tasks`                        |
| `[~]`  | Queued — selected for the current wave, not yet begun | the orchestrator (`spec-run`), before dispatching the wave    |
| `[-]`  | In progress                                           | the executing agent, on starting the task                     |
| `[x]`  | Completed                                             | the executing agent, after the task's own verification passes |

The file is the single source of truth for progress. Do not track progress
anywhere else, and do not reformat the task lines — the parser regex is exact.

### Optional tasks

A `*` marks a task the plan can ship without: unit tests, property-based tests,
extra fixtures. It may sit immediately after the closing bracket (`- [ ]* 1.3 …`)
or after the task id (`- [ ] 1.3* …`); the parser accepts both and treats them
identically. Prefer the second — it is what every example in this template uses.

Optional tasks are still real work and still carry a `_Requirements:_` trailer.

**A top-level task is never optional.** Twenty-eight of this plan's eighty-nine
leaves are optional and all twenty-eight are tests — which means Requirements
10's conformance criteria and criteria for Quality Checker, Gate Runner, Trace
Engine, Amendment Engine, CI Integration, Release Pipeline, Metrics Reporter,
Read Hint Hook, Advisor Port, OpenCode Protection Plugin, and Cross-Family
Reviewer are proved by optional tasks even though the behaviour is built by
required ones. Skipping the optional level ships the components unproven.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, referring to numbered
acceptance criteria in `requirements.md`. Numeric references only. The union of
the eighty-nine trailers covers all 105 criteria in `requirements.md`, with no
deferral: every criterion has at least one task.

### Checkpoints

A `Checkpoint` task appears every few top-level tasks, and always before a task
that builds on a large batch of prior work. Checkpoints have no sub-tasks, no
`_Requirements:_` trailer, and no entry in the dependency graph.

### Wave placement rules applied

1. **Resolution order:** No task changes `pnpm-workspace.yaml`, `turbo.jsonc`,
   `go.work`, or uv member lists in this spec — all tasks are internal to the
   Platform package.
2. **Same-file rule:** No two tasks in the same wave write to the same file.
   Each wave contains independent files.
3. **Dependency order:** Each task sits strictly above what depends on it.
   Wave 0 establishes contracts. Wave 1 establishes patterns. Wave 2 implements
   checkers. Waves build upward through gates, trace engine, amendments, CI,
   release pipeline, metrics, hooks, advisor, OpenCode, and cross-family.

### Cross-spec prerequisites — none of these is a task in this plan

| Prerequisite                                              | Owner                         | Tasks blocked until it lands                 |
| --------------------------------------------------------- | ----------------------------- | --------------------------------------------- |
| **Slice 1 Core (spec 036)** must land: Ledger, Lifecycle Engine, Protocol Validator, Strict Verifier, Doctor, Evidence Recorder, Projector | spec 036 implementer           | 5.2, 5.4, 5.9, 6.2, 8.3                      |
| **Slice 2 Control (spec 037)** must land: Policy Engine, Session Manager, Model Policy, Egress Guard, Context Bundler, Failure Classifier, Execution Controller, Decision Renderer | spec 037 implementer           | 12.2, 13.1, 14.6, 17.1, 17.2                 |

### What is NOT in this plan

This plan contains coding tasks only — writing, modifying, and testing code in
this repository. The following are out of scope by rule and must never appear as
tasks:

- user acceptance testing, sign-off sessions, stakeholder demos
- deployment, release, environment provisioning, rollout, feature-flag flips
- gathering performance metrics, load testing in a live environment, benchmarking runs
- manual end-to-end runs, manual QA passes, exploratory testing
- training, onboarding, writing user documentation or runbooks
- business process changes, policy updates, vendor negotiation
- marketing, launch communication, pricing
