# Implementation Plan

## Overview

This plan builds `@stackra/indexer` — the Indexer Package that maintains a derived, queryable copy of Source Records. It is the second member of the driver-resolution family (after `cache`, spec 014). The design follows 014's shape wherever the two capabilities agree: an Indexer Port Type, three Drivers (Memory, Null, Postgres), declaration and injection machinery, and (blocked) the keyed binding.

**Ordering is dictated by two blocked seams and one precondition.** ADR-0007 does not list `indexer`, so scaffolding the member (task 1) requires an amendment that `architecture-guardian` owns. Next, `defineKeyed`, `contributeKeys` and `resolveKeyTables` (spec 013) do not exist; `packages/os/container/src/` has no `keyed/` directory. So tasks 1–16 build against what `@stackra/container` publishes **today** — `defineToken`, `defineClass`, `defineFactory`, `Scope`, `defineMetadata` — using `defineFactory` for Driver definitions. The member reaches a passing `typecheck`, `test` and `build` at task 16 with 10 of 11 requirements complete. Task 17 (blocked) writes the two files that require 013's vocabulary and criterion 8.5.

Inside that constraint the order is: errors and value types first (used by everything); then the Port Type and its interfaces; then the declaration system (decorators, metadata, validators, projection); then the guards and utilities; then the Memory Driver; then the Null Driver; then the Synchronisation Surface and Service; then the Postgres Driver (a process-backed, complex Driver with an optional peer); then testing utilities and the conformance suite; then the published surface and member's own conformance; then the keyed binding (blocked on 013).

**Counts.** 50 leaf tasks, of which 14 are optional. 4 checkpoints. 7 waves, contiguous from 0. 93 of 93 criteria covered by at least one trailer.

**Source documents:**

- `requirements.md` — 11 requirements, 93 criteria, discovery findings, assumptions, amendments
- `design.md` — folder structure, Port Type operations, 33 Properties (universal correctness assertions), component locations, open questions

## Tasks

- [ ] 1. Scaffold the member (ADR-0007 amendment required)
  - [ ] 1.1 Confirm ADR-0007 amendment to add `indexer` to `packages/os/*` membership is approved by `architecture-guardian`. Once approved, scaffold `packages/os/indexer/` with `pnpm scaffold packages/ts-platform os/indexer`, verify it declares scope `@stackra`, tag `tier:lib`, archetype `platform`, and record the precondition in this task's title. Write `AGENTS.md` recording the word `drivers` (spec 013 criterion 7.5), the search boundary, and that this package holds no credential of its own. _Requirements: 10.1, 10.2, 10.3, 10.4, 10.6, 10.7_

- [ ] 2. Errors and value types
  - [ ] 2.1 Write `src/errors/indexer.error.ts` as an abstract base carrying `readonly code: string` and `readonly message: string` (from `Error`), and `src/errors/indexer-error-code.type.ts` as the union of all error codes. Write `src/errors/index.ts` as an explicit barrel naming each export and its module _Requirements: 1.8, 2.6, 3.9, 4.7, 5.4, 5.6, 8.1, 8.5, 9.6_
  - [ ] 2.2 Write `src/errors/invalid-index-name.error.ts`, `src/errors/invalid-document-identity.error.ts`, `src/errors/index-not-found.error.ts`, `src/errors/shape-conflict.error.ts`, `src/errors/invalid-rebuild-batch-size.error.ts`, `src/errors/driver-refusal.error.ts`, `src/errors/undeclared-class.error.ts`, and `src/errors/invalid-driver-config.error.ts` — each with a distinct code starting with `STACKRA_INDEXER_` and carrying the offending value or diagnostic detail as public readonly fields, matching the shape from `packages/os/container/src/errors/invalid-scope.error.ts` _Requirements: 1.8, 2.6, 3.9, 4.7, 5.4, 5.6, 8.1, 8.5, 9.6_
  - [ ] 2.3 Write `src/errors/capacity-exceeded.error.ts`, `src/errors/missing-field-declarations.error.ts`, `src/errors/duplicate-index-field-name.error.ts`, and `src/errors/duplicate-index-name.error.ts` _Requirements: 1.8, 2.6, 3.9, 4.7, 5.4, 5.6, 8.1, 8.5, 9.6_
  - [ ] 2.4 Write `src/core/document.type.ts` defining `DocumentValue` (string | number | boolean | null | readonly DocumentValue[]) and `Document` (a readonly keyed object over `DocumentValue`), `src/core/field-type.type.ts` as the union of closed field types (text, keyword, integer, number, boolean, date), `src/core/index-shape.type.ts` defining `FieldMapping` (name, type) and `IndexShape` (readonly FieldMapping[]), and `src/core/document-pair.type.ts` defining `DocumentPair` and `WriteBatch` — all serializable _Requirements: 1.2, 3.5, 3.8_
  - [ ] 2.5 Write `src/core/write-outcome.type.ts` as the discriminated union with position, identity and either written/replaced or refused/reason, `src/core/prepare-result.interface.ts` (created: boolean, added: string[]), `src/core/rebuild-report.interface.ts` (recorded, removed: number), and `src/core/readiness.type.ts` (ready: boolean, with condition/reason/timeoutMs) _Requirements: 1.2, 3.5, 3.8_
  - [ ] 2.6* Write `src/errors/__tests__/indexer-errors.test.ts`: each error carries its distinct code starting with `STACKRA_INDEXER_`, exposes the offending value or diagnostic as a field, and builds a message, and the code-uniqueness check runs — matching the test structure from the reference `cache` member _Requirements: 1.8, 2.6, 3.9, 4.7, 5.4, 5.6, 8.1, 8.5, 9.6_

- [ ] 3. The Port Type and its interfaces
  - [ ] 3.1 Write `src/core/indexer.interface.ts` declaring the `Indexer` capability with operations `prepare`, `describe`, `drop`, `write`, `remove`, `read`, `count`, `identities`, `beginRebuild`, `readiness` — each with a TSDoc block naming its throws and criteria — the Port Type named for the capability per ADR-0038 Amendment 1, not `IIndexerDriver` (defect 3). Operations returning `Promise` so a process-backed Driver satisfies the same contract _Requirements: 6.2, 6.3, 6.4, 2.1, 2.7, 2.8, 3.1, 3.3, 3.10, 4.1, 9.1_
  - [ ] 3.2 Write `src/core/rebuild-session.interface.ts` declaring `RebuildSession` with `write`, `commit`, `abort` — the Driver-owned transaction the Shadow Index is managed through _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5_
  - [ ] 3.3 Write `src/core/indexer.token.ts` defining `INDEXER` as `defineToken<Indexer>("Indexer")` — the keyed token identity — and `src/core/index.ts` importing and re-exporting all core types (Indexer, Document, FieldMapping, WriteOutcome, Readiness, all errors, all tokens) with no binding _Requirements: 6.2, 6.3, 6.7_

- [ ] 4. Declaration system: decorators, metadata, field declarations
  - [ ] 4.1 Write `src/declaration/metadata-keys.ts` defining the metadata keys for Index Metadata and Field Declarations (separate keys). Write `src/declaration/index-metadata.interface.ts` (indexName: string) and `src/declaration/field-declaration.interface.ts` (property, indexFieldName, type: FieldType) — serializable structures _Requirements: 1.1, 1.2, 1.3_
  - [ ] 4.2 Write `src/declaration/read-index-metadata.ts` and `src/declaration/read-field-declarations.ts` using `getMetadata` and `getOwnMetadata` from `@stackra/metadata`, returning the inherited-then-owned Field Declarations in declaration order, frozen. Reading field declarations never mutates the array (defect 10) _Requirements: 1.1, 1.3, 1.4, 1.5_
  - [ ] 4.3 Write `src/declaration/indexed.decorator.ts` applying `@Indexed({ name })` to mark a class as indexed, validating the name is non-blank (trimmed), throwing `InvalidIndexNameError` if not (criterion 1.10), calling `defineMetadata` on the class's own metadata only (never mutating parent), and returning the class unchanged (criterion 1.1). Throw errors before metadata is recorded _Requirements: 1.1, 1.10_
  - [ ] 4.4 Write `src/declaration/indexed-field.decorator.ts` applying `@IndexedField({ type, as? })` to mark a property, reading the **inherited** field declarations, appending the new one, freezing the array, and defining it as this class's **own** metadata — the exact pattern defect 10 fixes _Requirements: 1.3, 1.4, 1.5_
  - [ ] 4.5 Write `src/declaration/project-document.ts` deriving a Document from a Source Record and Field Declarations: iterate declarations only (not Object.keys); omit fields where `record[property] === undefined`; write false, 0, "" as-is (presence test, not truthiness — defect 12); convert Date to ISO-8601 string _Requirements: 1.6, 1.7, 1.8, 1.9, 5.10_
  - [ ] 4.6 Write `src/declaration/shape-of.ts` converting Field Declarations to an IndexShape (Field Mappings in ascending name order). Write `src/declaration/projected-document.type.ts` as the type-level projection asserting a Document admits only declared fields _Requirements: 1.6, 1.7, 2.1, 11.5_
  - [ ] 4.7 Write `src/declaration/validate-indexed-classes.ts` checking: every class carries at least one Field Declaration (criterion 1.11), no Index Field Name appears twice on one class (criterion 1.12), no Index Name appears on two classes (criterion 2.9). Throw immediately with diagnostics naming each offender, before any use. Bind this as a provider factory for an `INDEXED_CLASSES_VALIDATED` token so a failure surfaces at Host construction _Requirements: 1.11, 1.12, 2.5, 2.9_
  - [ ] 4.8 Write `src/declaration/indexed-classes.token.ts` defining `INDEXED_CLASSES` and `INDEXED_CLASSES_VALIDATED` tokens, and `src/declaration/index.ts` as an explicit barrel _Requirements: 1.11, 1.12_
  - [ ] 4.9* Write `src/declaration/__tests__/indexed.test.ts`, `src/declaration/__tests__/indexed-field-inheritance.test.ts`, `src/declaration/__tests__/project-document.test.ts`, and `src/declaration/__tests__/validate-indexed-classes.test.ts`: classes marked as indexed show the metadata; inheritance never leaks between siblings; projections carry only declared fields in declared order; falsy values are preserved; validation rejects every offender _Requirements: 1.1, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11, 1.12_
  - [ ] 4.10* Write `src/declaration/__tests__/projected-document.test-d.ts` in vitest typecheck mode: reading an undeclared field is a `@ts-expect-error` _Requirements: 11.5_

- [ ] 5. Guards, validators, and the Indexer Clock
  - [ ] 5.1 Write `src/core/assert-index-name.ts` rejecting an Index Name that is empty or whitespace-only with `InvalidIndexNameError` (criterion 1.10) or whitespace-only Document Identity with `InvalidDocumentIdentityError` naming the operation and position (criterion 3.9). Trim before testing. Write `src/core/assert-positive-integer.ts` rejecting non-positive-integers with `InvalidRebuildBatchSizeError` (criterion 4.7), `CapacityExceededError` for the Memory Driver (criterion 7.5, 7.7), or another appropriate error for timeout (criterion 9.6) _Requirements: 1.10, 3.9, 4.7, 7.7, 9.6_
  - [ ] 5.2 Write `src/core/diff-shape.ts` comparing a held IndexShape against a declared one: detect conflicts (same Index Field Name, different Field Type), record additions, and return { conflicts, additions }. Used by `prepare` to refuse conflicts before any DDL _Requirements: 2.2, 2.3, 2.4_
  - [ ] 5.3 Write `src/core/indexer-clock.interface.ts` declaring `IndexerClock` with `now(): Date` and `delay(ms): { promise, cancel() }` — the clock that the guard's readiness timeout uses. Write `src/core/system-clock.ts` using `setTimeout` for production. Write `src/core/indexer-clock.token.ts` defining `INDEXER_CLOCK` _Requirements: 9.5, 11.3, 11.4_
  - [ ] 5.4 Write `src/core/guard-indexer.ts` wrapping any Indexer: validate every Index Name and Document Identity before calling the Driver; convert a Driver throw into `DriverRefusalError`; implement the readiness timeout using the injected clock, mapping Driver outcomes (settles-with-condition, refuses, times-out) to the Readiness type. Readiness never throws. Empty Write Batches return `[]` without calling the Driver (criterion 3.7) _Requirements: 3.7, 3.9, 6.10, 6.11, 9.2, 9.3, 9.4, 9.5_
  - [ ] 5.5* Write `src/core/__tests__/assertions.test.ts`, `src/core/__tests__/diff-shape.test.ts`, and `src/core/__tests__/guard-readiness.test.ts`: assertions fire at boundaries; diff-shape detects conflicts and records additions; readiness resolves, refuses, and times out as the Driver and clock dictate, using the Manual Clock (task 14.2) so no real time elapses _Requirements: 1.10, 3.9, 2.2, 2.3, 2.4, 9.2, 9.3, 9.4, 9.5, 11.4_

- [ ] 6. The Memory Driver
  - [ ] 6.1 Write `src/drivers/memory/memory-indexer-config.interface.ts` (maximumDocumentCount?: number, readinessTimeoutMs?: number), `src/drivers/memory/memory-indexer.ts` holding a `Map<string, { shape, documents: Map<identity, Document> }>` indexed by Index Name, with a running total of Documents across Indexes. Every operation validates input, reads the instant only from the injected `IndexerClock`, and uses no `await` in the critical section of a write (single macrotask, criterion 2.8) _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7_
  - [ ] 6.2 Write Memory Driver's `write`, `remove`, `read`, `count`, `identities` operations with per-pair outcomes: refuse a write of an absent identity when at capacity (criterion 7.5), replace without evicting others when held (criterion 7.6), return `false` for a removal not held. Dual-write into the shadow during a rebuild. All operations preserve identity order where `identities()` returns them in ascending code-unit order (criterion 7.2) _Requirements: 3.1, 3.2, 3.3, 3.4, 7.1, 7.2, 7.5, 7.6_
  - [ ] 6.3 Write Memory Driver's `prepare`, `describe`, `drop` operations: create an Index when none is held, report no change when the shape is unchanged (criterion 2.2), add Field Mappings when new ones are declared (criterion 2.4). `drop` is idempotent _Requirements: 2.1, 2.2, 2.4, 2.7, 2.8_
  - [ ] 6.4 Write Memory Driver's `beginRebuild`, the `RebuildSession` returned, and `commit`/`abort`: the session writes into a shadow, dual-written-to from live writes, committed atomically by swapping shadow as live and computing the removed count. Open Question 6 records the live-write race _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6_
  - [ ] 6.5 Write `src/drivers/memory/define-memory-indexer.ts` as a Provider Definition using `defineFactory`, injecting `INDEXER_CLOCK` and the config token, defaulting `maximumDocumentCount` to 10 000 and `readinessTimeoutMs` to 5 000, applying `guardIndexer`. Write `src/drivers/memory/index.ts` as an explicit barrel. The directory is named `drivers`, per spec 013 criterion 7.5 _Requirements: 6.6, 7.1, 7.3, 7.4, 7.7, 9.5_
  - [ ] 6.6* Write `src/drivers/memory/__tests__/memory-indexer.test.ts`: the round-trip over generated Keys and Values including falsy ones; removal return values against prior holding; positional write outcomes; the default capacity is 10 000 and custom capacity is respected; at-capacity refusal and replacement without eviction _Requirements: 1.1, 1.4, 1.5, 1.6, 1.7, 3.1, 3.2, 3.3, 3.4, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7_
  - [ ] 6.7* Write `src/drivers/memory/__tests__/memory-conformance.test.ts` running `indexerConformanceCases(makeDriver)` against the Memory Driver — each case resolved per the Driver Conformance Suite (spec 023 or design Open Question 9) _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.8, 3.10, 4.1, 4.2, 4.5, 4.8_

- [ ] 7. The Null Driver
  - [ ] 7.1 Write `src/drivers/null/null-indexer.ts` with every operation accepting the write but holding nothing: `prepare` returns `{ created: false, added: [] }` (criterion 7.9), `write` returns outcomes of `written` (criterion 7.8), `remove` returns `false` (criterion 7.11), `count` returns `0` (criterion 7.10), `identities` returns `[]`, `describe` returns `null`, `drop` returns `false`, `beginRebuild` returns a session where `commit` reports `{ recorded: 0, removed: 0 }` (criterion 7.12), and `readiness` returns ready _Requirements: 7.8, 7.9, 7.10, 7.11, 7.12_
  - [ ] 7.2 Write `src/drivers/null/define-null-indexer.ts` using `defineClass` with `Scope.DEFAULT`, and `src/drivers/null/index.ts` as an explicit barrel _Requirements: 6.6_
  - [ ] 7.3* Write `src/drivers/null/__tests__/null-indexer.test.ts` running the generated operation-sequence harness (similar to task 6.6) and asserting the six invariants for every sequence _Requirements: 7.8, 7.9, 7.10, 7.11, 7.12_

- [ ] 8. The Synchronisation Surface
  - [ ] 8.1 Write `src/synchronisation/source-change-event.interface.ts` declaring the inert value (kind, type, identity, record) that an ORM member constructs. Write `src/synchronisation/synchronisation-failure.interface.ts` carrying indexName, identity (or null), className, reason, and code. Write `src/synchronisation/synchronisation-options.interface.ts` (exclude: Function[], onDiagnostic?) _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10_
  - [ ] 8.2 Write `src/synchronisation/synchronisation-failure-log.ts` holding failures in an array and `drainFailures()` atomically swapping it, so concurrent records partition into exactly one drain. Write `src/synchronisation/indexer-synchronisation.ts` with `handle(event): Promise<void>` (never throws, never logs) and `drainFailures()`: if the class carries no Index Metadata or is excluded, do nothing; if identity is absent/blank/null, record a Failure (criterion 5.6); else on `created`/`modified` call `IndexerService.write()`, on `deleted` call `remove()`, and on any Driver throw call `onDiagnostic?.(failure)` then record the Failure. Read Index Metadata without caching (so later-added classes are indexed) _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.9, 5.10_
  - [ ] 8.3 Write `src/synchronisation/define-indexer-synchronisation.ts` as a Provider Definition using `defineFactory`, injecting `INDEXED_CLASSES_VALIDATED` (non-optional, so missing Indexer fails immediately) and `IndexerService` (non-optional, and `IndexerService` injects `INDEXER`, creating a chain that names both if either is unresolved — criterion 5.8, defect 8). Accept optional `SYNCHRONISATION_OPTIONS`. Write `src/synchronisation/index.ts` as an explicit barrel _Requirements: 5.4, 5.5, 5.8_
  - [ ] 8.4* Write `src/synchronisation/__tests__/indexer-synchronisation.test.ts`: the five event kinds and exclusion produce the right operations; missing identities record a Failure; a raising `write`/`remove` records the Failure; `drainFailures` empties the log; excluded classes and unindexed classes are passed through silently _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.9_

- [ ] 9. The Service layer
  - [ ] 9.1 Write `src/service/record-source.interface.ts` (page, identify), `src/service/rebuild-options.interface.ts` (batchSize?), and `src/service/indexer.service.ts` with `prepare`, `exists`, `drop`, `write`, `writeMany`, `remove`, `count`, `rebuild`, `readiness` — each requiring Index Metadata, throwing `UndeclaredClassError` if none (criterion 2.5). All operations delegate to `Indexer`, projecting Documents from declarations and calling the appropriate operation. `write` converts a refused outcome to a thrown `DriverRefusalError` (criterion 6.11, because a single write has no list). `rebuild` implements the session sequence from the design, including the edge case of an empty source set which should remove all documents and report the count (criterion 4.8) _Requirements: 2.1, 2.5, 2.7, 2.8, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.8, 3.10, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8_
  - [ ] 9.2 Write `src/service/define-indexer-service.ts` using `defineFactory`, injecting `INDEXER` and `INDEXED_CLASSES_VALIDATED`. Write `src/service/index.ts` as an explicit barrel _Requirements: 2.1, 2.5, 2.7, 2.8, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.8, 3.10, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8_
  - [ ] 9.3* Write `src/service/__tests__/indexer-service.test.ts` and `src/service/__tests__/rebuild.test.ts`: operations on undeclared classes throw; write outcomes flow through; rebuild leaves the index holding exactly the source; empty source rebuild removes all documents; reads interleaved during rebuild see the live state; refused batches abort the rebuild and leave the live index untouched _Requirements: 2.1, 2.5, 2.7, 2.8, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.8, 3.10, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8_

- [ ] 10. The Postgres Driver
  - [ ] 10.1 Write `src/drivers/postgres/sql-client.interface.ts` and `sql-client.token.ts` declaring the two-method port (`query`, `transaction`) that the Postgres Driver issues SQL through, with only `./postgres` able to import `@mikro-orm/*`. Write `src/drivers/postgres/postgres-indexer-config.interface.ts` (connection?: CredentialReference, schema?: string, readinessTimeoutMs?: number) — the Driver Configuration that names a credential reference without carrying its value (criterion 8.1, 8.3) _Requirements: 8.1, 8.2, 8.3_
  - [ ] 10.2 Write `src/drivers/postgres/quote-identifier.ts` escaping SQL identifiers (double-quotes, doubling inner quotes) and `src/drivers/postgres/postgres-statements.ts` holding every DDL and DML statement as a string constant: `CREATE SCHEMA IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS` for the catalog, `CREATE INDEX IF NOT EXISTS` expressions for each field type, `INSERT ... ON CONFLICT ... DO UPDATE`, `SAVEPOINT`/`ROLLBACK TO`, the `ALTER TABLE RENAME` swap, schema `INFORMATION_SCHEMA` queries for readiness. Every binding is positional (`?`) _Requirements: 2.1, 2.3, 3.1, 3.2, 3.6, 4.1, 4.2, 4.5, 9.4_
  - [ ] 10.3 Write `src/drivers/postgres/postgres-indexer.ts` implementing the Indexer interface over the SqlClient port: `prepare` creates or updates the catalog and tables atomically; `describe` and `drop` query the catalog; `write` applies each pair in a SAVEPOINT so one refusal does not abort the others (criterion 3.6); `remove` is idempotent; `count` and `identities` query the live table; `beginRebuild` creates a shadow table (LIKE ... INCLUDING ALL); `commit` atomically swaps and computes removed count; `abort` drops the shadow. No identifier or value is derived from the Index Name — all are generated (`ix_<n>`) or positional bindings _Requirements: 2.1, 2.3, 2.4, 2.7, 2.8, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.8, 3.10, 4.1, 4.2, 4.3, 4.4, 4.5_
  - [ ] 10.4 Write `src/drivers/postgres/redact-credentials.ts` filtering out known credential values from error messages, so a Driver error carrying a connection string cannot expose it (criterion 8.4). Write `src/drivers/postgres/mikro-orm-sql-client.ts` as the only file importing `@mikro-orm/postgresql`, adapting its connection and transaction APIs to the SqlClient port _Requirements: 8.2, 8.4_
  - [ ] 10.5 Write `src/drivers/postgres/define-postgres-indexer.ts` using `defineFactory` with no `@mikro-orm/*` import (so this file is reachable from `./core` via the definition, and the peer is optional). Inject `SQL_CLIENT` and `INDEXER_CLOCK`, apply `guardIndexer`. Write `src/drivers/postgres/index.ts` as an explicit barrel published at `./postgres` so the peer never reaches a root consumer. Write `SQL_CLIENT` and `SQL_CLIENT_FACTORY` tokens _Requirements: 6.6, 10.3_
  - [ ] 10.6 Write `src/drivers/postgres/__tests__/postgres-indexer.test.ts` against a recording fake SqlClient: prepare creates and updates the catalog; operations against the recorded table responses produce the right outcomes; rebuild reads the source in batches, writes the shadow, and swaps it; `commit` reports the right removal count. Write `src/drivers/postgres/__tests__/quote-identifier.test.ts` _Requirements: 2.1, 2.3, 2.4, 2.7, 2.8, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.8, 3.10, 4.1, 4.2, 4.3, 4.4, 4.5_

- [ ] 11. Checkpoint: all three Drivers and the Synchronisation Surface pass, and the member typechecks

- [ ] 12. Testing utilities and conformance
  - [ ] 12.1 Write `src/testing/create-manual-clock.ts` implementing `IndexerClock` with an internal time and a list of pending `{ dueAt, resolve }` delays, returned by `delay()`. `advance(ms)` increments time, fires all due delays synchronously in deadline order (criterion 11.4), and returns. Write `src/testing/test-credential-source.ts` as a simple record-based `CredentialSource` for tests (never real credentials) _Requirements: 11.3, 11.4_
  - [ ] 12.2 Write `src/testing/indexer-conformance-cases.ts` implementing the Driver Conformance Suite: a factory that takes a `makeDriver` function and returns a named array of `ConformanceCase` objects, each running a behavioural check (15–20 cases covering the Properties 9, 10, 12–19, 27). Framework-neutral (test files map each case to `it`). The suite applies to Drivers that hold Documents (excluding the Null Driver) _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.8, 3.10, 4.1, 4.2, 4.5_
  - [ ] 12.3 Write `src/testing/index.ts` as an explicit barrel exporting `createManualClock`, `testCredentialSource`, `indexerConformanceCases` _Requirements: 11.3, 11.4_

- [ ] 13. Credentials: `CredentialReference`, `CredentialSource`, redaction
  - [ ] 13.1 Write `src/core/credential-reference.ts` defining `CredentialReference` as `{ readonly credential: string }` (a JSON value that fits a Driver Configuration) and `credential(name: string): CredentialReference` throwing `InvalidDriverConfigError` if the name is blank (criterion 8.1, 8.3). Write `src/core/credential-source.interface.ts` and its token `CREDENTIAL_SOURCE`, structurally matching the connector's `SecretSource` port (get: (name) => Promise<string | undefined>) _Requirements: 8.1, 8.2, 8.3_
  - [ ] 13.2 Write `src/core/verify-credentials.ts` as the Host-time check that walks the Resolved Key Table and verifies every Credential Reference records a value in the source, throwing `CredentialUnavailableError` naming the reference and the Key if absent or empty (criterion 8.5). ← **BLOCKED on spec 013's `resolveKeyTables`** _Requirements: 8.5_

- [ ] 14. The published surface and member conformance
  - [ ] 14.1 Write the `src/index.ts` root barrel re-exporting a **subset** of `core` — the Indexer Port Type, tokens, Document types, WriteOutcome, Readiness, all errors and classes, and no Provider Definition or binding (criterion 6.7, 6.8, adhering to ADR-0037 Decision 5). Write `src/core/index.ts` explicitly naming each export and its module _Requirements: 6.7, 6.8_
  - [ ] 14.2 Complete `package.json` (description, exports `.` and `./core`, every dependency as `catalog:`, no literal versions), `manifest.json` (`archetype: "platform"`), `tsconfig.json` extending the workspace base, `turbo.jsonc` (`tags: ["tier:lib"]`), `tsdown.config.ts` (flat entry keys: `index`, `core`, `postgres`, `testing`), `README.md`, and `CHANGELOG.md` — following the member's placement test (ADR-0007 amendment pending) and the task-vocabulary terms _Requirements: 10.1, 10.2, 10.3, 10.4, 10.6, 10.7, 11.1_
  - [ ] 14.3* Write `src/__tests__/surface.test.ts`: the root export list contains the Port Type, tokens, types and errors, and contains no Provider Definition and no binding. Write `src/__tests__/no-cast-past-port.test.ts`: no published operation reads a Driver property the Port Type does not declare (criterion 6.10), enforced by linting and review _Requirements: 6.7, 6.8, 6.10_
  - [ ] 14.4* Write `src/__tests__/conformance.test.ts`: the seven task-vocabulary names are present, every dependency is `catalog:`, the archetype and tier tag are declared, `dependencies` holds only `@stackra/*` peers, no module records a product or brand literal, the suite needs no process but the runner. Verify zero secrets (criterion 11.2) _Requirements: 10.1, 10.2, 10.3, 10.4, 10.6, 10.7, 11.1, 11.2_
  - [ ] 14.5* Write `src/__tests__/credential-reference.test-d.ts` in vitest typecheck mode: a Driver Configuration admitting a string-valued credential field is a `@ts-expect-error`, and narrowing on `CredentialReference` admits it (criterion 11.6) _Requirements: 11.6_

- [ ] 15. Checkpoint: the member's `format:check`, `lint`, `typecheck`, `test` and `build` all pass with 10 of 11 requirements complete

- [ ] 16. The keyed binding and Requirement 6 (blocked on spec 013)
  - [ ] 16.1 Write `src/core/indexer-keyed.ts` defining `indexerKeyed = defineKeyed(INDEXER, { keys: { memory: { driver: memoryIndexer, config: {...} }, null: { driver: nullIndexer }, postgres: { driver: postgresIndexer } }, defaultKey: "memory" })` — ← **BLOCKED on spec 013's `defineKeyed`, `defineDriver`, `contributeKeys`**. When 013 lands, update all Driver definitions from `defineFactory` to `defineDriver`, and both files from wave 6 move into the build. Write the `indexerKeyed` export and the `IndexerKey` type to `src/core/index.ts` _Requirements: 6.1, 6.2, 6.5, 6.6, 6.9_

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1", "2.2", "2.3", "2.4", "2.5", "3.1", "3.2", "3.3"] },
    {
      "id": 1,
      "tasks": ["2.6", "4.1", "4.2", "4.3", "4.4", "4.5", "4.6", "4.7", "4.8", "5.1", "5.2", "5.3"]
    },
    { "id": 2, "tasks": ["4.9", "4.10", "5.4", "5.5", "6.1", "6.2", "6.3", "6.4", "6.5"] },
    { "id": 3, "tasks": ["6.6", "6.7", "7.1", "7.2", "7.3", "8.1", "8.2", "8.3", "9.1", "9.2"] },
    { "id": 4, "tasks": ["8.4", "9.3", "10.1", "10.2", "10.3", "10.4", "10.5"] },
    { "id": 5, "tasks": ["10.6", "12.1", "12.2", "12.3", "13.1", "14.1", "14.2"] },
    { "id": 6, "tasks": ["14.3", "14.4", "14.5", "13.2", "16.1"] }
  ]
}
```

## Notes

### Execution Log

| Task | Criteria | Command | Exit | Evidence |
| ---- | -------- | ------- | ---- | -------- |

### Checkbox states

`[ ]` not started · `[~]` queued · `[-]` in progress · `[x]` complete. An execution agent flips these as it works; `tasks.md` is a live state store, so a later regeneration of this plan preserves any marker that is not `[ ]`.

### Optional tasks

A `*` immediately after the closing bracket marks a task optional. Every test sub-task carries one: tests are real work and still carry a traceability trailer, but the plan must remain shippable without them. No top-level task is optional.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, numeric references only. Parent and Checkpoint tasks carry no trailer. The union of all trailers covers all 93 criteria of `requirements.md`:

**Requirements 1–5, 7, 9–11:** fully covered by required tasks.
**Requirement 6 (keyed binding):** covered only by blocked task 16.1, which depends on spec 013.
**Requirement 8 (credentials):** criteria 8.1, 8.2, 8.3, 8.4 covered by task 13.1; criterion 8.5 covered only by blocked task 13.2, which depends on spec 013's `resolveKeyTables`.

### Precondition and blocking dependencies

**Task 1** requires ADR-0007 amendment (Open Question 1). The amendment adds `indexer` to the `packages/os/*` member list. Without it, the member cannot be scaffolded and placed. This is recorded in task 1.1's title.

**Tasks 13.2 and 16.1** are blocked on spec 013's implementation (Open Question 10 in design.md). When spec 013 lands:

1. All Driver definitions switch from `defineFactory` to `defineDriver` (affecting tasks 6.5, 7.2, 10.5).
2. `indexer-keyed.ts` (task 16.1) becomes unblocked and moves into wave 6 to sit with checkpoint 15.
3. `verify-credentials.ts` (task 13.2) becomes unblocked and moves into wave 5.

The member reaches **`pnpm verify` green with 10 of 11 requirements complete** at checkpoint 15 (after task 14.5 in wave 6, or the subset of tasks before 13.2 and 16.1 complete).

### Two criteria reached only by blocked tasks

- **Criterion 6.5:** "THE Indexer Package SHALL record the Memory Driver's Key as the Default Key." Only task 16.1 writes this.
- **Criterion 8.5:** "IF a Credential Reference names a credential the Host holds no value for, THEN THE Host SHALL report a failure naming that Credential Reference and the Key..." Only task 13.2 implements this check.

Deferring these is no gap: Requirement 6 is expressly the keyed binding (Assumption 1 and design) and requires 013, and Requirement 8's credential checking is defensive only where a Driver Configuration records a reference (which the member's own shipped Key Entries do not — see design §9). The member is complete and correct through Requirement 5, 7, 9–11, and 8.1–8.4.

### Wave rules applied

**Resolution:** Task 1.1 scaffolds the member and resolves `packages/os/indexer` in the workspace. Every other task depends on it indirectly (through imports). Task 1.1 sits in wave 0, below everything else. ✓

**Same-file:** No two tasks in the same wave write the same file. ✓

**Dependency direction:** Every task sits in a strictly higher wave than the tasks it depends on. Tasks write errors (wave 0–1), then types and interfaces (wave 0–1), then implementations (wave 2+), then consumers (wave 3+), then surface and validation (wave 5–6). ✓

### Why Drivers are split across waves

- **Task 6** (Memory Driver) builds in waves 2–5: config and structure (6.1), operations and session (6.2–6.4), wiring and tests (6.5–6.7).
- **Task 7** (Null Driver) builds in waves 3–4: simpler, reuses the scaffold and guards.
- **Task 10** (Postgres Driver) builds in wave 4–5: most complex, requires SqlClient port and all prior infrastructure.

This ordering ensures the simplest Driver (Null) and the core infrastructure (Service, Synchronisation) are in place before the process-backed Driver lands.

### Why tests and blocked tasks are where they are

- **Test tasks** (4.9, 4.10, 5.5, 6.6, 6.7, 7.3, 8.4, 9.3, 10.6, 12.2, 14.3, 14.4, 14.5) are optional and scattered through waves to verify each component as it lands.
- **Blocked tasks** (13.2, 16.1) sit in wave 6, past checkpoint 15, because they cannot be implemented until spec 013 lands. Task 13.2 is the credential verification; task 16.1 is the keyed binding.

### Excluded by rule

No task in this plan is a user-acceptance session, a deployment, a benchmark run, a manual QA pass, a training or documentation activity, a business-process change, or marketing. Task 14.2 writes `README.md` and `CHANGELOG.md`, which are part of the coding task that produces the member rather than a documentation activity.

### Deferred, and where it is recorded

The design's Out of scope section defers: retrieval by relevance (to a `search` member), per-field analyzers and scoring (with it), Typesense/Meilisearch/OpenSearch/Elasticsearch Drivers (with revival triggers), NestJS entry point (with grounds), React entry point (with grounds), console commands (to spec 030), ORM binding (to an `orm` member), and credential setting/rotation/reading (to a human and `.agents/rules/secrets.md`). Each carries its reason and revival trigger there. None appears in this plan, and none corresponds to an uncovered criterion — they were never given criteria.
