# Implementation Plan

## Overview

This plan builds `@stackra/logger` — the Logger Port Type, two Drivers, the Redaction Step, one Renderer, error hierarchy, the keyed binding and the member's own conformance.

The ordering follows the Emission Path the design records: masking (Redaction Step) comes before rendering (Renderer), both before `createLogger` (which contains the only `LogWriter.write` call), and `createLogger` before any Driver task. One file (`logger-core.module.ts`) is blocked on `defineKeyed` and `contributeKeys` (spec 013), holding criteria 7.1, 7.2, 7.5 and 7.9. Both Driver factories (`define-console-logger.ts`, `define-null-logger.ts`) ship today in the cache shape and are not blocked. Tasks 1–11 build a green `typecheck`, `test` and `build` with 10 of 11 requirements complete; task 12 holds Requirement 7.

**Counts.** 45 leaf tasks, of which 10 are optional. 4 checkpoints. 12 waves (0–11), contiguous. 87 of 87 criteria covered.

**Source documents:** `requirements.md`, `design.md` (both in this spec directory)

**Total leaf tasks:** 45 · **Optional leaf tasks:** 10 · **Waves:** 12

## Tasks

- [ ] 1. Errors and base types
  - [ ] 1.1 Write `src/errors/logger.error.ts` as the abstract base with `abstract readonly code: string`, and `src/errors/` index barrel. Then write the five error subclasses: `unknown-severity.error.ts`, `blank-source-context.error.ts`, `invalid-driver-config.error.ts`, `unknown-renderer.error.ts`, matching the shape `packages/os/cache/src/errors/cache.error.ts` with each error carrying the offending value as a public readonly field and declaring `readonly code = "STACKRA_LOGGER_<REASON>"` _Requirements: 1.8, 2.7, 3.7, 5.9, 6.6_
  - [ ] 1.2 Write `src/core/severity.type.ts` as the union type `"debug" | "info" | "warn" | "error" | "fatal"`, and `src/core/structured-context.type.ts` and `src/core/error-snapshot.interface.ts` carrying the Error name, message, and stack (requirements 1.5) _Requirements: 2.1, 1.5_
  - [ ] 1.3 Write `src/core/log-record.interface.ts` as the frozen record carrying severity, message, source, instant, context and error snapshot (requirements 1.1–1.5), and `src/core/clock.interface.ts` and `src/core/clock.token.ts` declaring the `Clock` port and `CLOCK` token _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_
  - [ ] 1.4* Write `src/errors/__tests__/logger-errors.test.ts`: each error carries its distinct code, exposes the offending value, and builds a message naming both _Requirements: 1.8, 2.7, 3.7_

- [ ] 2. Severity ordering and assertions
  - [ ] 2.1 Write `src/core/severity-order.ts` as the frozen tuple `["debug", "info", "warn", "error", "fatal"]` and the function `rankOf(severity): number` that returns the index, throwing `UnknownSeverityError` if the severity is absent _Requirements: 2.2, 2.7_
  - [ ] 2.2 Write `src/core/assert-severity.ts` and `src/core/assert-source-context.ts`: the first rejects unknown Severities; the second rejects blank Source Context (empty or whitespace-only), both throwing to the Consumer Author _Requirements: 1.8, 2.7_
  - [ ] 2.3* Write `src/core/__tests__/severity-order.test.ts`: the set is closed, the order is total, and `rankOf` covers both cases _Requirements: 2.1, 2.2, 2.7_

- [ ] 3. The Port Type and LogWriter
  - [ ] 3.1 Write `src/core/logger.interface.ts` declaring the Logger Port Type with `source: string`, `log(severity, message, context?, error?): void`, `child(context, source?): Logger`, `drain(): Promise<void>`, and `dispose(): Promise<void>` — no `info()` / `warn()` aliases, and no mutable fields (requirements 1.1–1.8) _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 9.1, 9.2, 9.3, 9.4, 9.5_
  - [ ] 3.2 Write `src/core/log-writer.interface.ts` as the narrow contract with `identity: string`, `write(record): void`, and `drain(): Promise<void>`, and `src/core/logger.token.ts` declaring `LOGGER` as the Keyed Token (spec 013) _Requirements: 3.1_

- [ ] 4. Clock, streams and tokens
  - [ ] 4.1 Write `src/core/system-clock.ts` as the production Clock returning `new Date()`, `src/core/output-stream.interface.ts` declaring `OutputStream`, `src/core/output-stream.token.ts` and `src/core/diagnostic-stream.token.ts`, and `src/core/standard-streams.ts` binding both to `process.stdout` and `process.stderr` _Requirements: 1.3, 11.2_

- [ ] 5. Logger configuration and validation
  - [ ] 5.1 Write `src/core/logger-driver-config.interface.ts` with `level?: Severity`, `mask?: string`, `sensitivePaths?: SensitiveFieldPath[]`, and `renderer?: string` (all JSON-serializable) _Requirements: 2.8, 2.9, 3.7, 5.1, 5.8, 6.6, 8.7_
  - [ ] 5.2 Write `src/core/resolved-logger-config.interface.ts` with all four fields required (no `?`), and `src/core/logger-defaults.ts` recording the four defaults: severity threshold, mask, emission failure handler and maximum buffer count _Requirements: 2.9, 3.3, 5.8, 6.2_
  - [ ] 5.3 Write `src/core/resolve-logger-config.ts`: validate the Severity Threshold and Maximum Buffer Count, look up the Renderer by name in the Renderer Catalog (raising `UnknownRendererError` if absent), and apply the four defaults where unspecified _Requirements: 2.8, 2.9, 3.3, 3.7, 5.8, 6.6, 8.7_

- [ ] 6. The Redaction Step — mask-record, sweep-masked-values, redact
  - [ ] 6.1 Write `src/redaction/sensitive-field-path.type.ts` documenting the path grammar (`*`, `**`, `\.`), `src/redaction/compile-path-matcher.ts` (the matcher factory), and the pseudocode outline for `mask-record` and `sweep-masked-values` in a shared test helper because the Structural Pass and Value Sweep are the flagships _Requirements: 5.1, 5.2, 5.3, 5.6, 5.7_
  - [ ] 6.2 Write `src/redaction/mask-record.ts` implementing the Structural Pass: walk the record's context and error, descending into objects and lists, collecting Collected Sensitive Values, and replacing matched positions with the Mask (criteria 5.1–5.3), with a maximum traversal depth and cycle detection (fail closed by replacing the subtree, not by raising) _Requirements: 5.1, 5.2, 5.3_
  - [ ] 6.3 Write `src/redaction/sweep-masked-values.ts` implementing the Value Sweep: for each Collected Sensitive Value (longest first), replace every occurrence of its string form in every string the record holds (criteria 5.6, 5.7) _Requirements: 5.6, 5.7_
  - [ ] 6.4 Write `src/redaction/redact.ts` calling the Structural Pass then the Value Sweep, both guarded by try-catch that **returns** (not throws), freezing the result _Requirements: 5.1, 5.2, 5.3, 5.4, 5.6, 5.7_
  - [ ] 6.5* Write `src/redaction/__tests__/mask-record.test.ts`, `sweep-masked-values.test.ts`, and `redact-failure.test.ts`: the Structural Pass reaches list elements and nested objects, the Value Sweep reaches message and stack, and the step fails closed by returning no record to any Driver _Requirements: 5.1, 5.2, 5.3, 5.4, 5.6, 5.7_

- [ ] 7. Rendering system — Renderer, RendererCatalog, the one shipped Renderer
  - [ ] 7.1 Write `src/core/renderer.interface.ts` declaring `Renderer` with `render(record: LogRecord): RenderedRecord`, `src/core/renderer-catalog.type.ts` as `{ readonly [name: string]: Renderer }`, and `src/core/renderers.token.ts` declaring the `RENDERERS` token _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_
  - [ ] 7.2 Write `src/core/json-renderer.ts` as `JSON.stringify` over a flattened record (the one shipped Renderer, exercising criteria 4.6–4.7 against a real renderer that throws on BigInt and cycles) _Requirements: 4.4, 4.5, 4.6, 4.7_
  - [ ] 7.3* Write `src/core/__tests__/renderer-catalog.test.ts`: a configured Renderer is looked up by name and reached, and a raising Renderer is reported rather than swallowing the error _Requirements: 4.1, 4.6, 4.7_

- [ ] 8. EmissionFailure and the Emission Failure Handler
  - [ ] 8.1 Write `src/core/emission-failure.interface.ts` carrying `stage`, `driver`, `renderer`, `error`, `severity`, `source`, `instant` (but NOT message, context or error snapshot — criterion 5.9), `src/core/emission-failure-handler.type.ts` as the handler function, and `src/core/emission-failure-handler.token.ts` declaring the `EMISSION_FAILURE_HANDLER` token _Requirements: 3.2, 3.4, 5.5, 5.9_
  - [ ] 8.2 Write `src/core/default-emission-failure-handler.ts`: take the `DiagnosticStream` port, write one line with stage, driver, renderer, severity, source and instant (not the raised error), and handle a raising handler or default handler through one Terminal Report that swallows a final error _Requirements: 3.3, 3.5, 5.9_

- [ ] 9. Buffered writer
  - [ ] 9.1 Write `src/core/buffered-writer.ts`: wrap a `LogWriter`, accept records into a buffer up to the Maximum Buffer Count, drain at capacity (emptying the buffer first then writing each entry and reporting each failure separately), and report raise at drain through the Emission Failure Handler — applied only where Maximum Buffer Count exceeds one _Requirements: 6.2, 6.3, 6.4, 6.5, 6.7_
  - [ ] 9.2* Write `src/core/__tests__/buffered-writer.test.ts`: a record enters the buffer on write, drain empties then writes, and a raising write fires the handler with the Driver identity _Requirements: 6.2, 6.3, 6.4, 6.5_

- [ ] 10. Checkpoint: Redaction, Rendering, EmissionFailure, Buffering all pass

- [ ] 11. The Emission Path — createLogger
  - [ ] 11.1 Write `src/core/create-logger.ts` implementing the straight-line Emission Path: validate Severity and Source Context, check Severity Threshold (return silently below it), assemble the Log Record, redact (returning silently on failure), render if configured (returning silently on failure), call `writer.write(…)` (the **only** write call site, reporting on failure), and return void — all in one synchronous function — plus implement `child()` returning a new Logger over the **same** writer with merged context _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 2.3, 2.4, 2.5, 2.6, 3.1, 3.2, 3.4, 3.5, 4.1, 4.2, 4.3, 4.6, 4.7, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.9, 6.1, 6.7, 8.1, 8.2, 8.4, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 11.2_
  - [ ] 11.2* Write `src/core/__tests__/create-logger.test.ts`: build a Logger Instance through `createLogger`, emit records at all severities and thresholds, verify context merging and inheritance, verify that threshold suppression is silent and masking failure aborts, and use `createTestClock()` to verify the Emission Instant is recorded from the supplied Clock _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 2.3, 2.4, 2.5, 2.6, 3.1, 3.2, 3.4, 3.5, 11.3_

- [ ] 12. The Console Driver
  - [ ] 12.1 Write `src/drivers/console/console-log-writer.ts` with `identity: string`, write to the injected OutputStream, handle the record's context and error (criteria 8.2, 8.3), and `src/drivers/console/present-record.ts` implementing the unrendered presentation (pretty-print the record without serialization) _Requirements: 8.1, 8.2, 8.3, 8.4_
  - [ ] 12.2 Write `src/drivers/console/console-logger-config.interface.ts` with optional configuration (if any), `src/drivers/console/create-console-logger.ts` callable today without a container, and `src/drivers/console/define-console-logger.ts` using `defineFactory(LOGGER, { inject, useFactory })` in the cache shape — the Driver Configuration as a closure parameter, not a spec-013 dependency _Requirements: 6.6, 8.1, 8.7_
  - [ ] 12.3* Write `src/drivers/console/__tests__/console-log-writer.test.ts`: records are written to the OutputStream, context and error are presented _Requirements: 8.1, 8.2, 8.3, 8.4_

- [ ] 13. The Null Driver
  - [ ] 13.1 Write `src/drivers/null/null-log-writer.ts` accepting records and writing them nowhere, draining synchronously (or resolving immediately) _Requirements: 8.5, 8.6_
  - [ ] 13.2 Write `src/drivers/null/create-null-logger.ts` callable today, and `src/drivers/null/define-null-logger.ts` using `defineFactory` in the cache shape _Requirements: 6.6_
  - [ ] 13.3* Write `src/drivers/null/__tests__/null-log-writer.test.ts`: records are accepted and drain resolves _Requirements: 8.5, 8.6_

- [ ] 14. Checkpoint: both Drivers pass

- [ ] 15. Core module (BLOCKED) and root barrel
  - [ ] 15.1 Write `src/core/logger-core.module.ts` declaring the Keyed Provider Definition over `defineKeyed` (spec 013) — the Keyed Token `LOGGER`, one Key Entry for the Console Driver (default) and one for the Null Driver, and the module published for Key Contributions. Reject at construction any Key Entry naming a missing Driver or a missing Renderer _Requirements: 3.6, 3.7, 7.1, 7.2, 7.5, 7.9_
  - [ ] 15.2 Write `src/core/index.ts` as an explicit barrel re-exporting the keyed definition and module _Requirements: 7.1_
  - [ ] 15.3 Write `src/index.ts` re-exporting Logger, LogWriter, LogRecord, ErrorSnapshot, StructuredContext, ContextValue, Severity, SEVERITY_ORDER, Renderer, RenderedRecord, RendererCatalog, EmissionFailure, EmissionFailureHandler, LoggerDriverConfig, SensitiveFieldPath, Clock, OutputStream, the five tokens and the five error classes — no Provider Definition, no module, no Driver factory (criterion 7.8) _Requirements: 7.3, 7.4, 7.6, 7.8_

- [ ] 16. The member's own conformance
  - [ ] 16.1 Write `package.json` with the description, the `"."` and `"./core"` exports, every dependency version as a `catalog:` reference, `manifest.json` with `"archetype": "platform"`, `turbo.jsonc` with `"tags": ["tier:lib"]`, `tsdown.config.ts`, and `AGENTS.md` recording the word `drivers`, its reason, and any design notes _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 11.1, 11.4, 11.5_
  - [ ] 16.2* Write `src/__tests__/conformance.test.ts`: the seven task names are present, every dependency version is a catalog reference, archetype and tier tag are declared, `dependencies` is absent or empty, no module records a product or brand literal, and the suite needs no process but the runner. Also: the root export list is complete and contains no Provider Definition or module, no published symbol names "reporters"/"channels"/"sinks"/"transports"/"destinations" (criterion 7.7), no published operation accepts a Driver instance (criterion 7.10), no module reads Driver discovery from outside the resolver (criterion 7.11), no Renderer is resolved and not supplied to a Driver (criterion 4.8), no test asserts on masked values by comparing to unmasked (criterion 11.7), and no credential-shaped literal appears in tests or fixtures (criterion 5.10) _Requirements: 4.8, 5.10, 7.7, 7.10, 7.11, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 11.1, 11.4, 11.5, 11.7_
  - [ ] 16.3* Write `src/__tests__/surface.test.ts`: criterion 11.6 — the Logger Port Type names no Driver of this package through a type-level assertion _Requirements: 11.6_

- [ ] 17. Checkpoint: all gates pass; 10 of 11 requirements complete

- [ ] 18. The blocked requirement — spec 013
  - [ ] 18.1 Revisit `src/core/logger-core.module.ts` once `defineKeyed` and `contributeKeys` ship: register both Drivers as Key Entries, set Console as the Default Key, and admit Key Contributions from importing modules _Requirements: 7.1, 7.2, 7.5, 7.9_

- [ ] 19. Checkpoint: every wave green, all 11 requirements complete

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3"] },
    { "id": 1, "tasks": ["1.4", "2.1", "2.2", "4.1"] },
    { "id": 2, "tasks": ["2.3", "3.1", "3.2"] },
    { "id": 3, "tasks": ["5.1", "5.2", "5.3", "6.1"] },
    { "id": 4, "tasks": ["6.2", "6.3"] },
    { "id": 5, "tasks": ["6.4", "6.5", "7.1", "7.2", "8.1", "8.2"] },
    { "id": 6, "tasks": ["7.3", "9.1", "9.2"] },
    { "id": 7, "tasks": ["11.1", "11.2"] },
    { "id": 8, "tasks": ["12.1", "12.2", "12.3"] },
    { "id": 9, "tasks": ["13.1", "13.2", "13.3"] },
    { "id": 10, "tasks": ["15.1", "15.2", "15.3", "16.1", "16.2", "16.3"] },
    { "id": 11, "tasks": ["18.1"] }
  ]
}
```

## Notes

### Checkbox states

| Marker | Meaning                                               | Who sets it                                                   |
| ------ | ----------------------------------------------------- | ------------------------------------------------------------- |
| `[ ]`  | Not started                                           | initial state, written by `spec-tasks`                        |
| `[~]`  | Queued — selected for the current wave, not yet begun | the executing agent                                           |
| `[-]`  | In progress                                           | the executing agent, on starting the task                     |
| `[x]`  | Completed                                             | the executing agent, after the task's own verification passes |

The file is the single source of truth for progress. Do not track progress anywhere else, and do not reformat the task lines — the parser regex is exact.

### Optional tasks

A `*` immediately after the closing bracket (`- [ ]* 1.4 …`) marks a task the plan can ship without: unit tests, property-based tests, extra fixtures, nice-to-haves. Optional tasks are still real work and still carry a `_Requirements:_` trailer.

**A top-level task is never optional.** If a whole top-level task could be skipped, it does not belong in the plan.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, referring to numbered acceptance criteria in `requirements.md`. Numeric references only — no titles, no quoted criterion text, no links. Union of every leaf trailer covers all 87 criteria of `requirements.md`.

### Checkpoints

A `Checkpoint` task appears every few top-level tasks, and always before a task that builds on a large batch of prior work (like task 11, the Emission Path that depends on all the prior steps) or before a task that is blocked. Checkpoints have no sub-tasks, no `_Requirements:_` trailer, and no entry in the dependency graph (they are excluded from wave membership).

### The ordering enforced by the Emission Path

**The Redaction Step (task 6) comes before the Renderer (task 7) comes before createLogger (task 11).** This ordering is structural, not arbitrary. The Emission Path in `createLogger` is: `assert → threshold → assemble → redact → render → write`. A Renderer failure and a Redaction failure both suppress the record (returning silently to the Consumer Author); a masking failure is worse than a rendering failure because it's a disclosure path, so it must not be recoverable by a later Renderer. Reversing Renderer and Redaction would hand every sensitive value to arbitrary third-party rendering code.

### Spec 013 blocks one file, one requirement

`logger-core.module.ts` (task 15.1) needs `defineKeyed` and `contributeKeys`, which spec 013 will provide. This holds criteria 7.1, 7.2, 7.5 and 7.9 (Requirement 7), preventing Requirement 11 from completing. Tasks 1–16 reach a green `typecheck`, `test` and `build` with **10 of 11 requirements complete**. Task 18 is deferred until spec 013 ships; task 19 is the honest completion marker.

### Why Redaction is one task over four files

Tasks 6.1–6.4 all write to `src/redaction/`, so they must sit in different waves (same-file rule). The Redaction Step is the member's critical security boundary — defect 4 in `requirements.md` shows how a failing enricher passing its input on unmasked is a disclosure path. Splitting by concept (path grammar, structural pass, value sweep, integration) rather than by size allows each piece to be reviewed at its specialization level.

### Excluded by rule

No task in this plan is user acceptance, deployment, manual QA, training, documentation-as-a-task, business-process change, or marketing. Task 16.1 writes `AGENTS.md`, which is part of the coding task that produces the member rather than a documentation activity.

### Deferred — Requirement 7

Criteria 7.1, 7.2, 7.5 and 7.9 are deferred to task 18 (revisit after spec 013). This is not a coverage gap — the design records it as **Assumption 1** — and the checkpoint at task 17 makes the incompleteness visible and not silent.
