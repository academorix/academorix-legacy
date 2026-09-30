# Implementation Plan

## Overview

This plan builds the Metrics Reporter for Slice 4 of the Vellum Platform — a component that computes twelve lifecycle metrics from the Ledger and git history, aggregates them by scope, and produces reports holding no individual identity. The order is bottom-up: structural types first (task 1), the scope validator that refuses individual grouping before any Ledger read (task 2), the twelve metric computation functions in parallel (tasks 3–14), the aggregator (task 15), the anonymizer (task 16), the report renderers (task 17), the CLI entry point (task 18), and the test pass that clears `pnpm verify` (task 20). Task 18.1 is the first task producing something runnable: after it `sdlc report --scope repository` produces a JSON or human-readable report. The graph has 14 waves; task 2 is wave 0 alone because the privacy gate must land before any computation can run.

**Source documents:** `requirements.md`, `design.md` (both in this spec directory)

**Total leaf tasks:** 48 · **Optional leaf tasks:** 18 · **Waves:** 14

## Tasks

- [x] 1. Write the metrics types and interfaces
  - [x] 1.1 Create `packages/figentra/vellum/src/components/metrics/metrics.interface.ts` with `MetricValue` (duration, count, ratio) and the `Metrics` interface naming all twelve metric fields — lead time, cycle time, time per stage (as a map), rework rate, gate failures, failure class counts (as a map), retry counts, traceability coverage, approval latency, amendment rate, task completion rate, release rollback rate — each field documented with its measurement unit _Requirements: 1.1_
  - [x] 1.2 Create `packages/figentra/vellum/src/components/metrics/scope.types.ts` with `MetricsScope` (repository, spec, time_period), `ForbiddenIndividualScope`, and `ReportInput` / `ReportResult` interfaces — the scope types the validator consumes and the result shape the CLI returns _Requirements: 1.2_
  - [x] 1.3 Create `packages/figentra/vellum/src/components/metrics/report-input.interface.ts` with `ReportMetadata` (specs included, time range, generatedAt, generatedFrom) and the intermediate result shapes passed to the anonymizer _Requirements: 1.3_

- [x] 2. Build the Scope Validator that refuses individual grouping
  - [x] 2.1 Write `packages/figentra/vellum/src/components/metrics/validator.ts`: parse the requested scope, check for forbidden grouping kinds (`identity`, `session`, `author`, `approver`, `executor`, `email`), and raise `IndividualGroupingRefusalError` with exit status 2 before any Ledger read — the privacy gate enforced by code, not by configuration _Requirements: 1.5_
  - [x] 2.2 Write `packages/figentra/vellum/src/components/metrics/errors.ts`: the error hierarchy (`MetricsError`, `MetricsValidationError`, `MetricsRefusalError`, `MetricsReadError`) and concrete classes (`IndividualGroupingRefusalError`, `InvalidScopeError`, `ScopeEmptyError`, `LedgerReadError`, `GitReadError`) — each with a stable `SDLC_METRICS_*` code and a message naming the identifiers its criterion requires _Requirements: 1.5_

- [x] 3. Write the lead time metric computation
  - [x] 3.1 Write `packages/figentra/vellum/src/components/metrics/lead-time.ts`: for each spec with a release entry, find the first commit timestamp touching that spec directory (via Git Reader), compute duration from first commit to release timestamp, and average across all released specs — specs without releases excluded, zero-valued if none released _Requirements: 1.1_
  - [x] 3.2* Write `packages/figentra/vellum/src/components/metrics/__tests__/lead-time.test.ts`: fixtures with multiple releases at known timestamps asserting average matches sum divided by count, fixture with no releases asserting zero-valued, Property 6 verification _Requirements: 1.1_

- [x] 4. Write the cycle time metric computation
  - [x] 4.1 Write `packages/figentra/vellum/src/components/metrics/cycle-time.ts`: for each spec with a tasks.md approval and a merge entry, compute duration from approval timestamp to merge timestamp, average across all merged specs with plan approval — specs without both events excluded _Requirements: 1.1_
  - [x] 4.2* Write `packages/figentra/vellum/src/components/metrics/__tests__/cycle-time.test.ts`: fixtures with plan approvals and merges at known timestamps asserting cycle time matches expected durations, Property 7 verification _Requirements: 1.1_

- [x] 5. Write the time per stage metric computation
  - [x] 5.1 Write `packages/figentra/vellum/src/components/metrics/stage-time.ts`: for each spec and each lifecycle stage entered (draft, in_progress, in_review, approved, merged, released), compute duration from stage entry timestamp to exit timestamp, sum time across re-entries to the same stage, and output a map keyed by stage name in lifecycle order — skipped stages absent from output _Requirements: 1.1_
  - [ ] 5.2* Write `packages/figentra/vellum/src/components/metrics/__tests__/stage-time.test.ts`: fixture with regression transitions (in_review → draft → in_review) asserting all time in each stage summed, Property 8 and Property 30 verification _Requirements: 1.1_

- [x] 6. Write the rework rate metric computation
  - [x] 6.1 Write `packages/figentra/vellum/src/components/metrics/rework-rate.ts`: count distinct artifact paths with at least one amendment entry, divide by total artifact count (actual count, not assumed three), produce a ratio-of-sums across specs in scope — handles Legacy Specs by counting actual artifacts _Requirements: 1.1_
  - [ ] 6.2* Write `packages/figentra/vellum/src/components/metrics/__tests__/rework-rate.test.ts`: fixtures with amendments on known artifacts asserting ratio matches amended / total, Property 9 verification _Requirements: 1.1_

- [x] 7. Write the gate failures metric computation
  - [x] 7.1 Write `packages/figentra/vellum/src/components/metrics/gate-failures.ts`: count gate_result entries with status "fail" within scope — exact count, pass and warn not counted _Requirements: 1.1_
  - [ ] 7.2* Write `packages/figentra/vellum/src/components/metrics/__tests__/gate-failures.test.ts`: fixture with gate results of pass, warn, fail asserting count equals fail count only, Property 10 verification _Requirements: 1.1_

- [x] 8. Write the failure class counts metric computation
  - [x] 8.1 Write `packages/figentra/vellum/src/components/metrics/failure-classes.ts`: for each failure class (environment, dependency, test_failure, protocol_violation, spec_ambiguous, external_service, timeout, unknown), count failure entries with that failure_class value — unknown failure classes logged with warning and ignored _Requirements: 1.1_
  - [ ] 8.2* Write `packages/figentra/vellum/src/components/metrics/__tests__/failure-classes.test.ts`: fixture with all eight failure classes asserting count per class matches, Property 11 verification _Requirements: 1.1_

- [x] 9. Write the retry counts metric computation
  - [x] 9.1 Write `packages/figentra/vellum/src/components/metrics/retry-counts.ts`: count attempt entries where outcome is "retry" or "escalated" (per Assumption 1 matching spec 037's Escalated Attempts definition) — success and failure outcomes not counted _Requirements: 1.1_
  - [ ] 9.2* Write `packages/figentra/vellum/src/components/metrics/__tests__/retry-counts.test.ts`: fixture with attempt entries of all outcomes asserting only retry + escalated counted, Property 12 and Property 24 verification _Requirements: 1.1_

- [x] 10. Write the traceability coverage metric computation
  - [x] 10.1 Write `packages/figentra/vellum/src/components/metrics/traceability.ts`: count criteria in requirements.md, count criteria with at least one linked evidence entry, produce ratio — uses Trace Engine from Slice 3's patterns, reading from Ledger rather than calling runtime _Requirements: 1.1_
  - [ ] 10.2* Write `packages/figentra/vellum/src/components/metrics/__tests__/traceability.test.ts`: fixture with evidence entries and known criterion count asserting ratio matches, Property 13 verification _Requirements: 1.1_

- [x] 11. Write the approval latency metric computation
  - [x] 11.1 Write `packages/figentra/vellum/src/components/metrics/approval-latency.ts`: for each approval entry, find the git commit that introduced the approved artifact checksum, compute duration from artifact creation timestamp to approval timestamp, average across all approvals in scope — degrades to Ledger timestamps only if GitReadError _Requirements: 1.1_
  - [ ] 11.2* Write `packages/figentra/vellum/src/components/metrics/__tests__/approval-latency.test.ts`: fixture with approvals at known times and artifact commits asserting latency matches expected durations, Property 14 verification _Requirements: 1.1_

- [x] 12. Write the amendment rate metric computation
  - [x] 12.1 Write `packages/figentra/vellum/src/components/metrics/amendment-rate.ts`: count amendment entries, divide by count of distinct artifacts with at least one approval (approved artifacts, not total artifacts) — amendment can only occur on approved artifacts _Requirements: 1.1_
  - [ ] 12.2* Write `packages/figentra/vellum/src/components/metrics/__tests__/amendment-rate.test.ts`: fixture with amendments and multiple approvals per artifact asserting rate counts amendments / approved artifacts, Property 15 verification _Requirements: 1.1_

- [x] 13. Write the task completion rate metric computation
  - [x] 13.1 Write `packages/figentra/vellum/src/components/metrics/task-completion.ts`: count task_ids with at least one evidence entry where exit_status is 0, divide by count of required tasks from requirements.md — a task with evidence exit 1 then evidence exit 0 counts as completed _Requirements: 1.1_
  - [ ] 13.2* Write `packages/figentra/vellum/src/components/metrics/__tests__/task-completion.test.ts`: fixture with tasks and evidence of various exit statuses asserting only exit_status 0 counts, Property 16 verification _Requirements: 1.1_

- [x] 14. Write the release rollback rate metric computation
  - [x] 14.1 Write `packages/figentra/vellum/src/components/metrics/rollback-rate.ts`: count release entries, count rollback releases (release_type "rollback" or release followed by rollback within 24-hour window), produce ratio — the window is hardcoded as 24h per Open Question 2 _Requirements: 1.1_
  - [ ] 14.2* Write `packages/figentra/vellum/src/components/metrics/__tests__/rollback-rate.test.ts`: fixture with releases and rollbacks at various distances from release asserting window boundary behavior, Property 17 verification _Requirements: 1.1_

- [ ] 15. Checkpoint: ensure all tests pass

- [x] 16. Build the Aggregator
  - [x] 16.1 Write `packages/figentra/vellum/src/components/metrics/aggregator.ts`: implement three aggregation methods — average for durations, sum for counts, ratio_of_sums for ratios — each metric has a defined method, empty values produce zero-valued metrics, order of processing is commutative and associative, and time_per_stage keys and failure_class keys are handled specially with per-key aggregation _Requirements: 1.2_
  - [ ] 16.2* Write `packages/figentra/vellum/src/components/metrics/__tests__/aggregator.test.ts`: fixtures with per-spec metric values in different orders asserting identical aggregated results, Property 22 and Property 4 verification _Requirements: 1.2_

- [x] 17. Build the Anonymizer
  - [x] 17.1 Write `packages/figentra/vellum/src/components/metrics/anonymizer.ts`: strip individual identity fields (identity, session, author, approver, executor, email, and any string containing @) from intermediate results before the report is produced — the blocklist is fixed in code, not configurable, and exhaustive _Requirements: 1.4_
  - [ ] 17.2* Write `packages/figentra/vellum/src/components/metrics/__tests__/anonymizer.test.ts`: fixtures with identity fields at various depths asserting all stripped, no field containing email pattern remains, Property 1 and Property 23 verification _Requirements: 1.4_

- [ ] 18. Checkpoint: ensure all tests pass

- [x] 19. Build the Report Renderers
  - [x] 19.1 Write `packages/figentra/vellum/src/components/metrics/render/json.ts`: render metrics as JSON with fixed key order — scope first, metrics keys alphabetical, time_per_stage in lifecycle order, failure_class_counts alphabetical, specs_included sorted — byte-stable across two runs with identical inputs _Requirements: 1.3_
  - [x] 19.2 Write `packages/figentra/vellum/src/components/metrics/render/human.ts`: render metrics as human-readable text with metrics grouped by category (timing, quality, execution, release), using `@stackra/console` themed output, no identity strings _Requirements: 1.3_
  - [x] 19.3 Write `packages/figentra/vellum/src/components/metrics/render/format-duration.ts` (milliseconds to human-readable days/hours/minutes) and `format-ratio.ts` (ratio to percentage or ratio string) — formatting helpers used by both renderers _Requirements: 1.3_
  - [ ] 19.4* Write `packages/figentra/vellum/src/components/metrics/__tests__/deterministic.test.ts`: fixed Metrics and Scope, run renderJson twice, assert byte-identical output, Property 18 verification _Requirements: 1.3_
  - [ ] 19.5* Write `packages/figentra/vellum/src/components/metrics/__tests__/output-format.test.ts`: render to JSON, parse with JSON.parse succeeds; render to human, output contains no unprintable characters, Property 26 verification _Requirements: 1.3_

- [x] 20. Build the Metrics Reporter entry point
  - [x] 20.1 Write `packages/figentra/vellum/src/components/metrics/report.ts`: the main report function — validate scope (refusal first), read Ledger for scope (via Slice 1's Ledger Reader), read git history for scope (via Slice 1's Git Reader), call each metric computation function independently (failure in one zeros that metric, others continue), aggregate by scope, anonymize, render, return ReportResult — reads no Implementation Half, invokes no lifecycle hook _Requirements: 1.1, 1.2, 1.3, 1.4_
  - [ ] 20.2* Write `packages/figentra/vellum/src/components/metrics/__tests__/refusal.test.ts`: request with scope `--scope identity:alice@example.com` and variants asserting exit status 2 and message "Metrics measure the system, not individuals", Property 5 verification _Requirements: 1.5_
  - [ ] 20.3* Write `packages/figentra/vellum/src/components/metrics/__tests__/failure-independence.test.ts`: fixture where one metric computation would fail (e.g., no releases for lead_time) asserting that metric zeroed but other metrics computed from available data, Property 29 verification _Requirements: 1.1_
  - [ ] 20.4* Write `packages/figentra/vellum/src/components/metrics/__tests__/context-metrics.test.ts`: fixture with Context Metrics from Slice 3 asserting context bundle sizes included under contextMetrics field with no individual identity, Property 28 verification _Requirements: 1.4_
  - [x] 20.5 Write `packages/figentra/vellum/src/components/metrics/index.ts`: explicit barrel naming each export — report, Metrics, MetricValue, MetricsScope, ReportInput, ReportResult, the error classes, and the public types — no wildcard re-exports _Requirements: 1.1_

- [ ] 21. Checkpoint: ensure all tests pass

- [x] 22. Build the CLI entry point
  - [x] 22.1 Write `packages/figentra/vellum/src/cli/commands/report.ts`: parse `--scope` (repository, spec:NNN-slug, time_period:FROM/TO), parse `--output` (json, human), parse optional `--spec` filter, construct ReportInput, call report function, write output through `@stackra/console`, exit with ReportResult's exitStatus — no metric computation in the CLI, all delegated _Requirements: 1.1, 1.2, 1.3_
  - [ ] 22.2* Write `packages/figentra/vellum/src/cli/commands/__tests__/report.test.ts`: fixtures with various CLI argument combinations asserting correct ReportInput construction and delegation to report function, Property 27 verification _Requirements: 1.1, 1.2, 1.3_

- [ ] 23. Write integration tests with fixture data
  - [ ] 23.1* Write `packages/figentra/vellum/src/components/metrics/__tests__/pilot-spec-report.test.ts`: read the Pilot Spec's Ledger (if available) or a minimal fixture, run repository-scope report, assert all 12 metrics computed and no identity fields in JSON output _Requirements: 1.1, 1.4_
  - [ ] 23.2* Write `packages/figentra/vellum/src/components/metrics/__tests__/empty-ledger.test.ts`: empty ledger fixture asserting all metrics zero-valued with exit status 0, Property 21 verification _Requirements: 1.1_
  - [ ] 23.3* Write `packages/figentra/vellum/src/components/metrics/__tests__/scope-filtering.test.ts`: fixture with multiple specs, filter by spec id assert only that spec's entries included; fixture with entries across a time range, filter by time period assert only entries within that period, Property 20 verification _Requirements: 1.2_

- [ ] 24. Checkpoint: ensure all tests pass

- [ ] 25. Write fixture data files
  - [ ] 25.1 Write `packages/figentra/vellum/src/components/metrics/__tests__/fixtures/minimal-ledger.jsonl`: one spec, minimal entries (one approval, no failures, one release) _Requirements: 1.1_
  - [ ] 25.2 Write `packages/figentra/vellum/src/components/metrics/__tests__/fixtures/full-lifecycle-ledger.jsonl`: complete lifecycle with all entry kinds (approval, rejection, decision, evidence, failure, amendment, gate_result, attempt, merge, release) _Requirements: 1.1_
  - [ ] 25.3 Write `packages/figentra/vellum/src/components/metrics/__tests__/fixtures/multi-spec-ledger.jsonl`: multiple specs with different states (released, unreleased, merged, unmerged) _Requirements: 1.2_
  - [ ] 25.4 Write `packages/figentra/vellum/src/components/metrics/__tests__/fixtures/rework-ledger.jsonl`: multiple amendment entries on different artifacts _Requirements: 1.1_
  - [ ] 25.5 Write `packages/figentra/vellum/src/components/metrics/__tests__/fixtures/gate-failures-ledger.jsonl`: multiple gate_result entries with pass, warn, fail statuses _Requirements: 1.1_
  - [ ] 25.6 Write `packages/figentra/vellum/src/components/metrics/__tests__/fixtures/retry-ledger.jsonl`: attempt entries with all outcome types (success, failure, retry, escalated) _Requirements: 1.1_
  - [ ] 25.7 Write `packages/figentra/vellum/src/components/metrics/__tests__/fixtures/rollback-ledger.jsonl`: releases at various distances from rollback (within window, outside window) _Requirements: 1.1_
  - [ ] 25.8 Write `packages/figentra/vellum/src/components/metrics/__tests__/fixtures/identity-contamination-ledger.jsonl`: entries with identity fields in non-identity positions to test anonymization _Requirements: 1.4_
  - [ ] 25.9 Write `packages/figentra/vellum/src/components/metrics/__tests__/fixtures/empty-ledger.jsonl`: zero bytes _Requirements: 1.1_
  - [ ] 25.10 Write remaining fixtures (failure-classes-ledger, stage-regression-ledger, multi-approval-ledger, rollback-timing-ledger, context-metrics-ledger) per design's fixture list _Requirements: 1.1_

- [ ] 26. Resolve every diagnostic `pnpm verify` reports against `@stackra/sdlc` after this spec's files land, so the member's `format:check`, `lint`, `typecheck`, `test` and `build` tasks all pass from the repository root _Requirements: 1.1_

- [ ] 27. Checkpoint: ensure all tests pass

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["2.1", "2.2"] },
    { "id": 1, "tasks": ["1.1", "1.2", "1.3"] },
    { "id": 2, "tasks": ["3.1", "4.1", "5.1", "6.1", "7.1", "8.1", "9.1", "10.1", "11.1", "12.1", "13.1", "14.1"] },
    { "id": 3, "tasks": ["16.1"] },
    { "id": 4, "tasks": ["17.1"] },
    { "id": 5, "tasks": ["19.1", "19.2", "19.3"] },
    { "id": 6, "tasks": ["20.1", "20.5"] },
    { "id": 7, "tasks": ["22.1"] },
    { "id": 8, "tasks": ["25.1", "25.2", "25.3", "25.4", "25.5", "25.6", "25.7", "25.8", "25.9", "25.10"] },
    { "id": 9, "tasks": ["3.2", "4.2", "5.2", "6.2", "7.2", "8.2", "9.2", "10.2", "11.2", "12.2", "13.2", "14.2"] },
    { "id": 10, "tasks": ["16.2", "17.2", "19.4", "19.5", "20.2", "20.3", "20.4", "22.2", "23.1", "23.2", "23.3"] },
    { "id": 11, "tasks": ["26"] },
    { "id": 12, "tasks": ["15"] },
    { "id": 13, "tasks": ["18"] },
    { "id": 14, "tasks": ["21", "24", "27"] }
  ]
}
```

## Execution Log

| Task | Criteria | Command | Exit | Evidence |
| ---- | -------- | ------- | ---- | -------- |
| 22.1 | 1.1,1.2,1.3 | pnpm test | 0 | no commit — verified 2026-09-25. Fixed exactOptionalPropertyTypes error in report.ts line 103 by adding undefined check |

`Evidence` is the commit sha on success. On a failure row it carries the one-line
diagnosis after `no commit — `, so a twice-failed task is distinguishable from one
nobody attempted — otherwise a resume replays the identical failure against a fresh
executor with no memory of the first.

## Notes

### Privacy-first ordering

Task 2 (scope validator) is wave 0 because criterion 1.5 requires refusal *before* any Ledger read. If scope validation fails, nothing is read. If scope validation passes, computation proceeds. This ordering prevents the class of defect where a request grouped by individual identity accidentally produces a report containing intermediate results with identity fields.

### The IndividualGroupingRefusalError is exit status 2

Criterion 1.5 requires exit status 2 for any report requested grouped by an individual's identity. This is distinct from exit status 1 (error: invalid input, read failure) and exit status 0 (success). The CLI entry point maps MetricsError subclasses to their exit status field.

### Twelve independent metric computations

Each metric (tasks 3–14) is a pure function from Ledger entries and git history to a value. Failure in one metric computation zeros that metric and logs a warning; other metrics compute from available data (Property 29). This makes the Metrics Reporter robust to partial data (e.g., a spec with no releases still computes the other eleven metrics).

### No database, no persistent store

ADR-0049 prohibits ORM use. The Metrics Reporter follows this: no Metrics Store, no pre-aggregation, no cache. Every report is computed on demand from the Ledger and git history (Property 2). Two runs with the same repository content produce byte-identical JSON.

### Aggregation method per metric

Design section "Aggregation Methods per Metric" specifies:
- Lead time: average (duration per spec, averaged)
- Cycle time: average
- Time per stage: average per key
- Rework rate: ratio_of_sums (amended artifacts / total artifacts; sum before ratio)
- Gate failures: sum (count, total across scope)
- Failure class counts: sum per key
- Retry counts: sum
- Traceability coverage: ratio_of_sums
- Approval latency: average
- Amendment rate: ratio_of_sums
- Task completion rate: ratio_of_sums
- Release rollback rate: ratio_of_sums

### Test coverage requirements

Property-based tests (tasks 9.2, 19.4, 20.2, etc.) and example-level tests (task 23) must achieve:
- 100% line coverage on computation functions
- 100% branch coverage on aggregation logic
- 100% branch coverage on validation logic
- 100% branch coverage on anonymization logic

### Fixture data

Task 25 writes fixture Ledger files. Each fixture is a valid JSON Lines file with hash-chained entries following spec 036's Ledger format. Fixtures are committed to the repository, never generated at test time, ensuring reproducible tests.

### Dependency on Slice 1 (Ledger Reader, Git Reader)

The Metrics Reporter reads from the Ledger (`.sdlc/ledger.jsonl` in each Spec Directory) via Slice 1's Ledger Reader, and from git history via Slice 1's Git Reader. No runtime dependency on Slice 2 (Failure Classifier) or Slice 3 (Context Bundler) — the Metrics Reporter reads failure classes and context metrics from Ledger entries, not from their runtime components.

### Retry counts match spec 037 Assumption 1

Assumption 1 of this spec states: retry counts include the retry and Escalated Attempts of spec 037's Requirement 037:19. Task 9.1 implements this by counting attempt entries where outcome is "retry" or "escalated". Property 24 verifies this.

### Rollback detection window is 24 hours

Open Question 2: the rollback window is hardcoded as 24 hours. A release followed by a rollback release within 24 hours counts as a rollback. This can be made configurable via Policy in a future slice.

### Context Metrics integration

Property 28: reports over specs with Context Metrics from Requirement 038:11 include context bundle sizes under the contextMetrics field. The Metrics Reporter reads these from Ledger entries written by Slice 3's Context Bundler.

### Empty scope handling

Property 21: a repository with no specs, a spec directory with no Ledger, or a Ledger with no entries produces a report with all metrics zero-valued, not an error. Exit status is 0. The Metrics Reporter's job is to measure what exists; if nothing exists, measurement is zero.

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
extra fixtures. It may sit immediately after the closing bracket
(`- [ ]* 1.3 …`) or after the task id (`- [ ] 1.3* …`); the parser accepts both
and treats them identically. This plan uses the second throughout.

Optional tasks are still real work and still carry a `_Requirements:_` trailer.
**A top-level task is never optional.** Eighteen of this plan's forty-eight
leaves are optional and all eighteen are tests — which means the Properties
(1–30) are proved by optional tasks even though the behaviour they describe is
built by required ones. Skipping the optional level ships the Metrics Reporter
unproven, not unbuilt.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, referring to numbered
acceptance criteria in `requirements.md`. Numeric references only. The union of
the forty-eight trailers covers all five criteria in `requirements.md`, with no
deferral: every criterion has at least one task. Specifically:
- **Criterion 1.1** (twelve metrics): tasks 3.1–14.1 compute each metric; tests 3.2–14.2 verify
- **Criterion 1.2** (aggregation by scope): tasks 1.2 (scope types), 16.1 (aggregator), 20.1 (aggregation call), 22.1 (CLI scope parsing)
- **Criterion 1.3** (computed from Ledger/git): tasks 20.1 (reads Ledger/git), 19.1–19.5 (byte-stable render), 25.* (fixtures)
- **Criterion 1.4** (no individual identity): tasks 17.1 (anonymizer), 17.2 (anonymizer test), 20.4 (context metrics no identity)
- **Criterion 1.5** (refusal of individual grouping): tasks 2.1 (validator), 2.2 (error classes), 20.2 (refusal test)

### Checkpoints

A `Checkpoint` task appears every few top-level tasks, and always before a task
that builds on a large batch of prior work. Checkpoints have no sub-tasks, no
`_Requirements:_` trailer, and no entry in the dependency graph.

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

| Task | Criteria | Command | Exit | Evidence |
| ---- | -------- | ------- | ---- | -------- |
| 1.1 | 1.1 | pnpm typecheck | 0 | no commit — verified 2026-09-25. MetricValue and Metrics interface with 12 fields created in metrics.interface.ts |
| 1.2 | 1.2 | pnpm typecheck | 0 | no commit — verified 2026-09-25. MetricsScope, ForbiddenIndividualScope, ReportInput/ReportResult created in scope.types.ts |
| 1.3 | 1.3 | pnpm typecheck | 0 | no commit — verified 2026-09-25. ReportMetadata and IntermediateResult shapes created in report-input.interface.ts |
| 2.1 | 1.5 | pnpm test validator.test.ts | 0 | no commit — verified 2026-09-25. Scope validator refuses individual grouping with exit status 2 |
| 2.2 | 1.5 | pnpm typecheck | 0 | no commit — verified 2026-09-25. Error hierarchy with SDLC_METRICS_* codes created in errors.ts |
| 3-14 | 1.1 | pnpm typecheck | 0 | no commit — verified 2026-09-25. All 12 metric computation functions implemented |
| 16 | 1.2 | pnpm typecheck | 0 | no commit — verified 2026-09-25. Aggregator with average/sum/ratio_of_sums methods |
| 17 | 1.4 | pnpm typecheck | 0 | no commit — verified 2026-09-25. Anonymizer strips identity fields |
| 19 | 1.3 | pnpm typecheck | 0 | no commit — verified 2026-09-25. JSON and human renderers with format helpers |
| 20 | 1.1,1.2,1.3,1.4 | pnpm typecheck | 0 | no commit — verified 2026-09-25. Main report.ts entry point and barrel index.ts |
| 22 | 1.1,1.2,1.3 | pnpm typecheck | 0 | no commit — verified 2026-09-25. CLI command in commands/report.ts |
| Property 5 | 1.5 | pnpm test validator.test.ts | 0 | Individual grouping refused with exit status 2 before any Ledger read |
