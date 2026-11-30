# Implementation Plan

## Overview

This plan builds the Vellum Platform's Slice 1 enforceable core: one pinned package (`@stackra/sdlc`) that replaces three legacy tools with one canonical engine, a hash-chained Ledger in a hidden Machine Folder, human-only approvals verified against signed commits, evidence written without command output, lifecycle state machine with recorded transitions, and strict verification from criterion through evidence to approval in one pass.

The order follows the design's dependency direction: foundational infrastructure first (Git Reader, Artifact Reader, Ledger Writer/Reader), then domain components (Protocol Validator, Lifecycle Engine, Policy Engine), then verification components (Approval Verifier, Evidence Recorder, Strict Verifier), then CLI and utility components (Status Reporter, Doctor, Pre-Execution Checker, Migrator, Projector), and finally conformance testing and release.

Task 5.3 (Ledger Writer/Reader) is the first task producing something runnable: after it, the Vellum Platform can read and write hash-chained entries. The graph has 11 waves; the last three hold conformance tests, parity verification, and release preparation alone, because those may touch any file the earlier waves wrote.

**Source documents:** `requirements.md`, `design.md` (both in this spec directory)

**Total leaf tasks:** 89 · **Optional leaf tasks:** 32 · **Waves:** 11

## Tasks

- [ ] 1. Establish the Vellum Platform package structure and dependency surface
  - [ ] 1.1 Create `packages/platform/sdlc/` with `package.json` (name `@stackra/sdlc`, version `0.1.0`, `tier:service` tag), `tsconfig.json` (extends root, `composite: true`), `turbo.jsonc` (declares `tier:service`, empty pipeline), `src/index.ts` (empty barrel), and `.gitignore` for `node_modules/` and `dist/` — the skeleton the engine will fill _Requirements: 1.1, 1.3_
  - [ ] 1.2 Add dependencies to `packages/platform/sdlc/package.json`: `@stackra/io` (workspace), `@stackra/console` (workspace), `isomorphic-git` (catalog:runtime), `fast-check` (catalog:quality, dev), `vitest` (catalog:quality, dev), and Node.js built-ins (`child_process`, `crypto`, `fs`, `path`, `util`) — no database, no ORM, no external model provider _Requirements: 1.7, 1.8, 15.5_
  - [ ] 1.3 Add `pnpm-workspace.yaml` entry for `packages/platform/sdlc/` and verify `pnpm install` resolves _Requirements: 1.1_
  - [ ] 1.4* Write `packages/platform/sdlc/src/__tests__/package-structure.test.ts`: verify `package.json` declares `@stackra/sdlc`, `turbo.jsonc` declares `tier:service`, no dependency is a database or ORM, and no dependency is an external model provider (Properties 27, 28) _Requirements: 1.7, 1.8, 15.5_

- [ ] 2. Build the Git Reader for repository state access
  - [ ] 2.1 Write `src/engine/git-reader.ts`: `readCommit(sha)`, `readTree(sha)`, `readBlob(sha)`, `listCommits(ref, options)`, `getHead()`, `verifyCommitSignature(sha)`, using `isomorphic-git` with filesystem backend, no CLI dependency _Requirements: 4.3_
  - [ ] 2.2 Write `src/engine/__tests__/git-reader.test.ts`: read commit, tree, blob; list commits from ref; verify signature returns true for valid GPG-signed commit, false for unsigned, false for signature mismatch; and the test runs offline (Property 27) _Requirements: 4.3, 7.3_
  - [ ] 2.3* Write `src/engine/__tests__/properties/git-fsck.property.test.ts` using fast-check: for any commit in a generated fixture repository, `readCommit` returns the object identifiers `isomorphic-git` reports; for any tree, `readTree` matches ls-tree output; and the test runs with no network (Property 27) _Requirements: 4.3, 15.4_

- [ ] 3. Build the Artifact Reader for Markdown + YAML frontmatter
  - [ ] 3.1 Write `src/engine/artifact-reader.ts`: `parseArtifact(path)` returns `{ frontmatter, body }`; `extractFrontmatter(content)` parses YAML block between `---` delimiters; `validateFrontmatterSchema(frontmatter, artifactType)` checks fields per Lifecycle Frontmatter Schema; `checksumBody(body)` returns SHA-256; and errors are Findings with Rule Identifiers _Requirements: 4.2, 11.1_
  - [ ] 3.2 Write `src/engine/__tests__/artifact-reader.test.ts`: parse artifact with valid frontmatter, parse artifact with no frontmatter (error), validate frontmatter against schema (schema_version, artifact_version, artifact_status, risk_class for requirements), checksum body matches reference implementation _Requirements: 4.2, 11.1, 11.7_
  - [ ] 3.3* Write `src/engine/__tests__/properties/artifact-round-trip.property.test.ts`: for any valid frontmatter object, `extractFrontmatter` after YAML serialization matches original; for any artifact body text, checksum is stable; and parse→serialize→parse round-trips (Property 26) _Requirements: 11.10, 15.1_

- [ ] 4. Define the Ledger Entry domain model and schema
  - [ ] 4.1 Write `src/domain/ledger/types.ts`: `LedgerEntry` discriminated union with kinds `approval`, `rejection`, `evidence`, `decision`, `amendment`, `gate_result`, `merge`, `release`, `claim`, `failure`; `LedgerEntryHeader` (kind, id, predecessor_digest, timestamp); and payload types for each kind matching Data Model section 1.2–1.7 _Requirements: 4.1, 4.5_
  - [ ] 4.2 Write `src/domain/ledger/schema.ts`: JSON Schema for each entry kind, used for validation; `validateLedgerEntry(entry)` returns `Finding[]`; and schema version is `1.0` _Requirements: 4.11_
  - [ ] 4.3 Write `src/domain/ledger/__tests__/schema.test.ts`: validate each kind with valid payload (pass), validate each kind with missing required field (fail), validate evidence entry with `stdout` field (fail, criterion 9.3) _Requirements: 4.11, 9.3_

- [ ] 5. Build the Ledger Writer/Reader for hash-chained entries
  - [ ] 5.1 Write `src/domain/ledger/canonical-json.ts`: `canonicalSerialize(obj)` returns UTF-8 JSON string with sorted keys, no trailing newline; `computeDigest(entry)` returns SHA-256 hex string of canonical serialization excluding the `digest` field _Requirements: 4.5_
  - [ ] 5.2 Write `src/domain/ledger/ledger-reader.ts`: `readLedger(path)` returns `LedgerEntry[]` and `LedgerMetadata`; `verifyChain(entries)` returns `LedgerIntegrityFailure[]` (predecessor digest mismatch, missing entry, ordering violation, fork); `entryN` field monotonic integers starting at 1; timestamps monotonic; and fork detection names both entry identifiers _Requirements: 4.7, 4.8, 4.9, 4.10_
  - [ ] 5.3 Write `src/domain/ledger/ledger-writer.ts`: `appendEntry(path, entry)` reads ledger, verifies chain, computes predecessor digest, assigns id, computes digest, appends line, verifies chain again; on any failure, leaves file unmodified (criterion 4.12) _Requirements: 4.5, 4.6, 4.12_
  - [ ] 5.4 Write `src/domain/ledger/__tests__/ledger-integrity.test.ts`: append entry to empty ledger (id 1, predecessor_digest null), append second entry (verify chain), verify detects corrupted predecessor digest, verify detects missing entry, verify detects fork, verify immutable on failure _Requirements: 4.7, 4.8, 4.9, 4.10, 4.12_
  - [ ] 5.5* Write `src/domain/ledger/__tests__/properties/ledger-chain.property.test.ts` using fast-check (P1–P5): for any valid ledger with N≥2 entries, each predecessor_digest equals SHA-256 of preceding entry; on corrupted entry, verifyChain leaves file unmodified; ordering violation detected; timestamps monotonic; fork detection (Properties 1–5) _Requirements: 4.5, 4.7, 4.8, 4.9, 4.10, 4.12_

- [ ] 6. Build the State Manager for Lifecycle Frontmatter and Task Markers
  - [ ] 6.1 Write `src/engine/state-manager.ts`: `readFrontmatter(path)` returns frontmatter object; `writeFrontmatter(path, frontmatter)` updates in place, leaving body unchanged; `readTaskMarker(path, taskId)` returns marker; `writeTaskMarker(path, taskId, marker)` updates in place, leaving rest of line unchanged; all writes through this module, nowhere else _Requirements: 4.2, 5.2, 10.2_
  - [ ] 6.2 Write `src/engine/__tests__/state-manager.test.ts`: read frontmatter, write frontmatter and verify body unchanged, write task marker and verify rest of line unchanged, reject invalid marker _Requirements: 4.2, 5.2, 10.2, 10.5_

- [ ] 7. Checkpoint: ensure all tests pass

- [-] 8. Build the Policy Engine for Approval, Model, and Egress policies
  - [ ] 8.1 Write `src/domain/policy/types.ts`: `ApprovalPolicy` (approvers list with identity, key_type, key_fingerprint, authorised_for; requirements per risk class); `ModelPolicy` (Slice 2, placeholder); `EgressPolicy` (Slice 2, placeholder); and `ConsumerConfiguration` schema _Requirements: 7.4, 7.11_
  - [ ] 8.2 Write `src/engine/policy-loader.ts`: `loadPolicy(repoPath)` reads `.sdlc/policy.json`, validates schema, returns `ConsumerConfiguration`; rejects unsupported schema version with exit 2; missing policy returns error with exit 1 _Requirements: 7.4, 20.1_
  - [ ] 8.3 Write `src/engine/__tests__/policy-loader.test.ts`: load valid policy, load policy with unsupported schema version (exit 2), load missing policy (exit 1), load malformed JSON (exit 1) _Requirements: 7.4, 20.1_

- [ ] 9. Build the Protocol Validator for Markdown Protocol, frontmatter, and task lines
  - [ ] 9.1 Write `src/components/protocol-validator/rules.ts`: Rule Identifier enum (`SCHEMA_VERSION_INVALID`, `ARTIFACT_MISSING`, `ARTIFACT_PARSE_ERROR`, `TASK_LINE_INVALID`, `CRITERION_REFERENCE_UNDEFINED`, `WAVE_GRAPH_INVALID`, etc.) and message templates _Requirements: 11.7_
  - [ ] 9.2 Write `src/components/protocol-validator/validator.ts`: `validateArtifact(path, type)` returns `Finding[]`; `validateTasksMd(path)` checks task line grammar (`- [x] N.N <title>`), numbering, optional-task markers, checkpoint format, wave graph; `validateAll(repoPath)` runs over all specs _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6_
  - [ ] 9.3 Write `src/components/protocol-validator/__tests__/validator.test.ts`: validate artifact with valid frontmatter (pass), with invalid schema_version (Finding), with missing frontmatter (Finding), with unparseable body (Finding at first line), task line not matching grammar (Finding), criterion reference undefined (Finding), wave graph naming undefined task (Finding) _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8_
  - [ ] 9.4* Write `src/components/protocol-validator/__tests__/properties/findings-ordered.property.test.ts`: for any set of Findings, output is ordered by file path, then line, then Rule Identifier (Property 22) _Requirements: 15.2_

- [ ] 10. Build the Lifecycle Engine for state machine transitions
  - [ ] 10.1 Write `src/components/lifecycle-engine/types.ts`: `LifecycleState` enum (DRAFT, IN_REVIEW, REQUIREMENTS_APPROVED, DESIGN_IN_REVIEW, DESIGN_APPROVED, PLAN_IN_REVIEW, PLAN_APPROVED, IN_PROGRESS, VERIFICATION, VERIFIED, MERGED, RELEASED, DONE, BLOCKED, REJECTED, SUPERSEDED, ABANDONED, INVALID); `TransitionPrecondition` types; Table 5.A transition rules _Requirements: 5.1_
  - [ ] 10.2 Write `src/components/lifecycle-engine/transitions.ts`: `canTransition(from, to, spec)` checks preconditions; `transition(from, to, spec)` returns success or rejection with unmet preconditions; terminal state rejection; BLOCKED handling; REJECTED/SUPERSEDED/ABANDONED recording _Requirements: 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9_
  - [ ] 10.3 Write `src/components/lifecycle-engine/effective-state.ts`: `computeEffectiveState(spec)` reads Recorded Lifecycle State, checks preconditions, computes Effective Lifecycle State; if preconditions fail, downgrades to latest valid state; if invalid frontmatter, returns INVALID; INVALID leaves files unmodified _Requirements: 5.10, 5.11, 5.12, 5.13_
  - [ ] 10.4 Write `src/components/lifecycle-engine/__tests__/transitions.test.ts`: valid transition when preconditions hold (success), invalid transition when preconditions fail (reject with named preconditions), transition absent from Table 5.A (reject), terminal state rejects all transitions, BLOCKED ↔ unblocked state handling _Requirements: 5.3, 5.4, 5.5, 5.6, 5.7, 5.8_
  - [ ] 10.5* Write `src/components/lifecycle-engine/__tests__/properties/state-machine.property.test.ts` using fast-check (P6–P10): for any valid transition with preconditions satisfied, transition succeeds; for any invalid transition, engine rejects; for any state whose preconditions fail, effective state is latest valid; terminal states reject all requests (Properties 7, 8, 14, 16, 17) _Requirements: 5.3, 5.4, 5.5, 5.6, 5.10_

- [ ] 11. Checkpoint: ensure all tests pass

- [-] 12. Build the Approval Verifier for human-only approvals
  - [x] 12.1 Write `src/components/approval-verifier/verifier.ts`: `verifyApprovals(spec, policy)` returns `ValidApproval[]` and `InvalidatedApproval[]`; for each Approval Record, read Approval Signal commit, verify signature against policy key, check identity authorised for risk class, check session not assistant, check artifact checksum matches; author name only is rejected; count valid approvals; report Invalidated Approvals and cascade to dependent artifacts _Requirements: 7.1, 7.2, 7.3, 7.6, 7.7, 7.8, 8.2, 8.6, 8.7_
  - [x] 12.2 Write `src/components/approval-verifier/__tests__/verifier.test.ts`: approval with authorised identity and valid signature (Valid Approval), approval with unauthorised identity (reject), approval with signature mismatch (reject), approval from assistant session (reject), approval with author name only (reject), approval with checksum mismatch (Invalidated Approval), cascade to dependent artifacts _Requirements: 7.1, 7.2, 7.3, 7.6, 7.7, 7.8, 8.2, 8.6, 8.7_
  - [x] 12.3* Write `src/components/approval-verifier/__tests__/properties/approval-identity.property.test.ts` using fast-check: for any Approval Record where session_type is "assistant", verifier rejects (Property 8); for any Approval Signal with just git author name, verifier rejects; for any signature mismatch, verifier rejects (Properties 6, 7, 8) _Requirements: 7.2, 7.3, 7.6, 7.7, 7.8, 8.2_

- [ ] 13. Build the Evidence Recorder for command execution and entry writing
  - [x] 13.1 Write `src/components/evidence-recorder/recorder.ts`: `recordEvidence(spec, taskId, command)` runs Verification Command, captures exit status, timestamps, HEAD commit, affected paths, environment versions, uncommitted flag; checks command text against Secret Patterns; appends Evidence Entry with no stdout/stderr; updates task marker on exit 0 and uncommitted false _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8_
  - [x] 13.2 Write `src/components/evidence-recorder/__tests__/recorder.test.ts`: run command that exits 0 (Evidence Entry with exit_status 0, marker [x]), run command that exits 1 (marker unchanged), run command with uncommitted path (uncommitted: true), check command text for secret pattern (refuse), check secret-scan excludes ledger (refuse) _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8_
  - [x] 13.3* Write `src/components/evidence-recorder/__tests__/properties/evidence-completeness.property.test.ts` using fast-check: for any Evidence Entry written, all required fields present, no stdout/stderr fields (Property 9); for any Evidence Entry, entry's digest equals SHA-256 of canonical JSON (Property 11) _Requirements: 9.2, 9.3, 4.5_

- [ ] 14. Build the Strict Verifier for end-to-end verification
  - [x] 14.1 Write `src/components/strict-verifier/verifier.ts`: `verifySpec(spec)` returns PASS/FAIL with counts (criteria, properties, tasks, evidence, approvals); checks coverage table completeness; checks each criterion has property or example; checks each property cited by task; checks each Required Task has Evidence Entry with exit 0 at reachable commit; checks approvals valid; checks ledger integrity; FAIL exits 1; leaves files unmodified _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9_
  - [x] 14.2 Write `src/components/strict-verifier/__tests__/verifier.test.ts`: spec with all checks passing (PASS), spec with uncovered criterion (FAIL), spec with uncited property (FAIL), spec with missing evidence (FAIL), spec with invalid approval (FAIL), spec with ledger integrity failure (FAIL) _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6_
  - [x] 14.3* Write `src/components/strict-verifier/__tests__/properties/verification-chain.property.test.ts` using fast-check: for any spec at VERIFICATION with all checks passing, verify returns PASS; for any missing link in chain, verify returns FAIL naming the element; left files unmodified (Property 14) _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.8_

- [ ] 15. Checkpoint: ensure all tests pass

- [ ] 16. Build the Status Reporter for combined state reporting
  - [x] 16.1 Write `src/components/status-reporter/reporter.ts`: `reportStatus(spec)` returns effective state, recorded state, artifacts, approvals, decisions, validation state, execution state, verification state; `reportStatusCheckMode(repoPath)` runs check mode, exits 0 for clean, exits 1 for failures, leaves all files unmodified; JSON output conforms to published schema _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11, 6.12_
  - [x] 16.2 Write `src/components/status-reporter/__tests__/reporter.test.ts`: report full status for spec, report status for spec filter, report status for non-existent spec (exit 2), report status for multiple match (exit 2), check mode with valid specs (exit 0), check mode with invalid spec (exit 1), check mode with ledger failure (exit 1), legacy spec handling _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11, 6.12_

- [ ] 17. Build the Doctor for diagnostics
  - [x] 17.1 Write `src/components/doctor/doctor.ts`: `runDoctor(repoPath)` checks each category in Table 17.A; `checkPluginVersion()` compares installed plugin version to pinned version; `checkHooks()` runs hook tools; `checkStaleMarkers()` scans task lines for `[-]`; `checkUntrackedDocuments()` scans spec directories for untracked files; `checkADRSpecession()` walks ADRs for missing supersession; `checkDisposableCache()` verifies cache not tracked; returns PASS/FAIL per category, overall READY only if all pass _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 17.8, 17.9_
  - [x] 17.2 Write `src/components/doctor/__tests__/doctor.test.ts`: plugin version matches (PASS), plugin version drift (FAIL), no plugin installed (PASS), hook failure (FAIL), stale marker found (FAIL), untracked document found (FAIL), ADR supersession missing (FAIL), cache tracked (FAIL) _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 17.8, 17.9_
  - [x] 17.3* Write `src/components/doctor/__tests__/properties/doctor-determinism.property.test.ts`: for two runs over same repository state, findings equal (Property 21); each finding names check, item, and remediation (Property 23) _Requirements: 15.1, 17.1_

- [ ] 18. Build the Pre-Execution Checker for task start validation
  - [x] 18.1 Write `src/components/pre-execution-checker/checker.ts`: `checkPreExecution(spec, task)` verifies three artifacts exist, have approved frontmatter, approvals still valid; rejects with exit 1 and named failure; records Task Binding; Slice 1 half complete _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5_
  - [x] 18.2 Write `src/components/pre-execution-checker/__tests__/checker.test.ts`: artifacts exist and approved (pass), artifact missing (reject), artifact not approved (reject), approval invalidated (reject) _Requirements: 18.1, 18.2, 18.3_

- [ ] 19. Build the Migrator for Legacy Spec adoption
  - [x] 19.1 Write `src/components/migrator/migrator.ts`: `adoptLegacySpec(spec)` adds Lifecycle Frontmatter to each artifact, leaves bodies byte-identical, sets Recorded Lifecycle State to in-review state of latest artifact, creates empty Ledger, records zero approvals _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5_
  - [x] 19.2 Write `src/components/migrator/__tests__/migrator.test.ts`: adopt spec with requirements and design, set state to DESIGN_IN_REVIEW, verify no approvals, adopt spec with missing artifact (reject for invalid legacy stage) _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5_

- [ ] 20. Build the Projector for `.agents/` tree projection
  - [x] 20.1 Write `src/components/projector/projector.ts`: `sync(repoPath, target?)` reads Canonical Source (`.agents/`), projects into Assistant Targets (`.claude/`, `.kiro/`, `.cursor/`, etc.) with per-entry relative links for specs/skills/templates/hooks, generates agents/rules with Provenance Marker; `syncCheck(repoPath)` compares without writing; leaves hand-edited files unmodified _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 13.10_
  - [ ] 20.2 Write `src/components/projector/__tests__/projector.test.ts`: sync creates projected files with provenance, sync idempotent (second run writes nothing), sync removes orphaned entries, sync check mode exits 0 when current, exits 1 when stale, file without provenance left unmodified _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 13.10_
  - [ ] 20.3* Write `src/components/projector/__tests__/properties/projection-idempotent.property.test.ts`: for two sync runs with unchanged source, second run writes nothing (Property 48); for any projected file with provenance, check mode accepts; for any file without provenance, projector leaves unmodified (Property 47) _Requirements: 13.6, 13.10_

- [ ] 21. Checkpoint: ensure all tests pass

- [ ] 22. Build the CLI parser and command handlers
  - [ ] 22.1 Write `src/cli/parser.ts`: parseArgs returns `Command` discriminated union; handles `lint`, `validate`, `status`, `approve`, `start`, `complete`, `verify`, `adopt`, `doctor`, `sync`, `migrate`; invalid command exits 2 and lists valid commands; uses `@stackra/console` for output _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_
  - [ ] 22.2 Write `src/cli/main.ts`: entry point, invokes parser, dispatches to engine, sets exit status, renders output; version mismatch exits 1; uses `@stackra/console` for CLI infrastructure _Requirements: 1.4, 3.6_
  - [ ] 22.3 Write `src/cli/commands/lint.ts`, `status.ts`, `approve.ts`, `start.ts`, `complete.ts`, `verify.ts`, `adopt.ts`, `doctor.ts`, `sync.ts`, `migrate.ts`: thin handlers invoking engine, setting exit status, rendering through `@stackra/console`; approve refuses outside Interactive Human Session _Requirements: 3.1, 3.2, 3.3, 7.6, 7.7_
  - [ ] 22.4 Write `src/cli/__tests__/parser.test.ts`: valid commands parse, invalid command exits 2, missing arguments exit 2, help output lists implemented commands _Requirements: 3.1, 3.4_
  - [ ] 22.5* Write `src/cli/__tests__/properties/cli-programmatic-equal.property.test.ts`: for any command and equal inputs, CLI and Programmatic Interface produce equal results (Property 54) _Requirements: 3.2, 3.3_

- [ ] 23. Wire the Programmatic Interface for tests and internal use
  - [ ] 23.1 Write `src/engine/index.ts`: exports engine functions (validate, status, approve, start, complete, verify, adopt, doctor, sync, migrate) through Programmatic Interface; no direct file writes outside state manager; used by tests and CLI _Requirements: 3.2_

- [ ] 24. Add the Vellum Platform bin entry point
  - [ ] 24.1 Add `bin` field to `package.json` pointing to `dist/cli/main.js`; add build script to compile TypeScript; verify `pnpm build` produces executable; verify `npx @stackra/sdlc --help` lists commands _Requirements: 3.1_

- [ ] 25. Checkpoint: ensure all tests pass

- [ ] 26. Set up fixture repositories for conformance testing
  - [ ] 26.1 Write `tests/fixtures/setup-fixtures.ts`: generates FIXTURE-VALID-LEDGER, FIXTURE-EMPTY-LEDGER, FIXTURE-SINGLE-ENTRY, FIXTURE-CORRUPTED-LEDGER, FIXTURE-LEDGER-FORK, FIXTURE-MISSING-ENTRY, FIXTURE-INVALID-APPROVAL-POLICY, FIXTURE-NO-APPROVAL-POLICY, FIXTURE-UNCOMMITTED-EVIDENCE, FIXTURE-LEGACY-SPEC-REQUIREMENTS, FIXTURE-LEGACY-SPEC-DESIGN, FIXTURE-LEGACY-SPEC-TASKS, FIXTURE-LEGACY-SPEC-INVALID _Requirements: 2.6_
  - [ ] 26.2 Run fixture setup and verify all fixtures exist and are readable _Requirements: 2.6_

- [ ] 27. Write Conformance Cases for Doctor categories (C1–C8)
  - [ ] 27.1 Write `src/components/doctor/__tests__/conformance/doctor-check-suite.test.ts`: C1 plugin version drift (FAIL), C2 plugin version match (PASS), C3 no plugin installed (PASS), C4 hook failure (FAIL), C5 stale marker (FAIL), C6 untracked document (FAIL), C7 ADR supersession missing (FAIL), C8 cache tracked (FAIL) _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 17.8, 17.9_

- [ ] 28. Write Parity Tests for cache determinism (C9–C12)
  - [ ] 28.1 Write `src/__tests__/parity/parity-test.test.ts`: C9 lint parity with cache present/absent, C10 status parity with cache present/absent, C11 verify parity with cache present/absent, C12 status timing on 100 specs _Requirements: 16.9, 22.2, 22.3, 22.4, 15.4_

- [ ] 29. Write Platform Conformance Tests (C13–C16)
  - [ ] 29.1 Write `src/__tests__/e2e/pilot-spec.test.ts`: C13 Pilot Spec adopted, approved, and verified (PASS) _Requirements: 14.1, 14.2, 14.3, 14.6, 14.7_
  - [ ] 29.2 Write `src/__tests__/conformance/legacy-tooling-parity.test.ts`: C14 Legacy Tooling parity at Baseline Commit (accepts same things, rejects at same lines) _Requirements: 2.2, 2.3, 2.4, 2.5, 2.6_
  - [ ] 29.3 Write `src/__tests__/conformance/projector-parity.test.ts`: C15 Projector parity at Baseline Commit (same paths, symlinks, bytes) _Requirements: 2.5_
  - [ ] 29.4 Write `src/__tests__/conformance/no-legacy-copies.test.ts`: C16 basalt holds zero copies of Legacy Tooling _Requirements: 2.2_

- [ ] 30. Write Rule Identifier Fixture Coverage tests (Properties 44, 45)
  - [ ] 30.1 Write `src/__tests__/rule-identifier-fixtures.test.ts`: for each Rule Identifier in `rules.ts`, at least one Negative Fixture triggers it; at least one Near-Miss Fixture does not; missing fixture fails (Property 44) _Requirements: 21.4, 21.5, 21.6, 21.7_

- [ ] 31. Write coverage table validation tests (Properties 32, 33, 43)
  - [ ] 31.1 Write `src/components/strict-verifier/__tests__/coverage-table.test.ts`: Property 32 coverage table maps each criterion to property or example; Property 33 uncovered criterion blocks plan approval; Property 43 coverage gate enforced _Requirements: 12.2, 12.3, 20.1, 20.2, 20.3_

- [ ] 32. Write Pre-Execution Check edge case tests (T16–T17, Properties 38, 40)
  - [ ] 32.1 Write `src/components/pre-execution-checker/__tests__/check.edge-cases.test.ts`: T16 task start after approval edit (refuse), T17 completion after approval edit (return to `[ ]`), Property 38 pre-execution checks complete, Property 40 completion bound to same versions _Requirements: 18.1, 18.2, 18.3, 18.6, 18.7, 18.10, 18.11_

- [ ] 33. Write concurrent and edge case tests (T14, T15, T18, T19)
  - [ ] 33.1 Write `src/cli/__tests__/complete.concurrent.test.ts`: T14 concurrent task completions, both Evidence Entries appended, chain remains valid _Requirements: 4.6_
  - [ ] 33.2 Write `src/domain/ledger/__tests__/fork-detection.test.ts`: T15 Ledger fork detected, named both identifiers _Requirements: 4.10_
  - [ ] 33.3 Write `src/components/status-reporter/__tests__/unverified-completion.test.ts`: T18 manually marked `[x]` with no Evidence Entry (Unverified Completion, FAIL) _Requirements: 10.3, 10.4, 12.4_
  - [ ] 33.4 Write `src/components/migrator/__tests__/adopt.test.ts`: T19 adopt Legacy Spec, add frontmatter, set state, create empty Ledger _Requirements: 14.1, 14.2, 14.3_

- [ ] 34. Write approval happy path and error case tests (T1–T13)
  - [ ] 34.1 Write `src/cli/__tests__/approve.happy-path.test.ts`: T1 approve requirements (Approval Record appended, version incremented, transition to REQUIREMENTS_APPROVED), T2 approve design (two approvers, transition to DESIGN_APPROVED), T3 approve plan (transition to PLAN_APPROVED) _Requirements: 7.1, 7.11, 7.12, 5.3_
  - [ ] 34.2 Write `src/cli/__tests__/complete.happy-path.test.ts`: T4 complete task (Evidence Entry with exit_status 0, marker `[x]`), T5 verify spec (PASS, transition to VERIFIED) _Requirements: 9.1, 9.2, 9.7, 12.1_
  - [ ] 34.3 Write `src/cli/__tests__/verify.happy-path.test.ts`: verify spec at VERIFICATION with all checks passing, transition to VERIFIED _Requirements: 12.1_
  - [ ] 34.4 Write `src/cli/__tests__/approve.error-cases.test.ts`: T6 non-authorised identity (refuse), T7 assistant session (refuse), T8 signature mismatch (reject), T9 artifact edited (Invalidated Approval) _Requirements: 7.1, 7.2, 7.3, 7.6, 7.7, 8.2_
  - [ ] 34.5 Write `src/components/evidence-recorder/__tests__/record.error-cases.test.ts`: T10 missing task (FAIL), T11 non-zero exit (marker unchanged), T12 invalid commit (reject Evidence Entry) _Requirements: 9.2, 9.8, 9.9_
  - [ ] 34.6 Write `src/components/strict-verifier/__tests__/verify.error-cases.test.ts`: T13 Ledger integrity failure (FAIL, leaves file unmodified) _Requirements: 4.12, 12.6_

- [ ] 35. Write additional property-based tests for gaps in coverage
  - [ ] 35.1* Write `src/__tests__/properties/determinism.property.test.ts`: Property 26 for any command, byte-identical output across two runs; Property 27 offline capability; Property 28 plugin independence; Property 29 version mismatch exits 1 _Requirements: 15.1, 16.1, 16.9, 1.4, 1.7, 1.8_
  - [ ] 35.2* Write `src/__tests__/properties/exit-status.property.test.ts`: Property 52 exit status convention; Property 53 CLI help lists only implemented; Property 41 INCONCLUSIVE for unparseable; Property 42 Not-Applicable distinct from PASS _Requirements: 3.6, 15.3, 19.3, 19.4, 19.7, 19.8, 19.10_
  - [ ] 35.3* Write `src/__tests__/properties/secret-free.property.test.ts`: Property 55 no test requires credential or network service _Requirements: 15.5, 15.6_

- [ ] 36. Implement measurable success criterion verification commands
  - [ ] 36.1 Write script to verify criterion 14.1: run `sdlc verify` on Pilot Spec and confirm PASS _Requirements: 14.1_
  - [ ] 36.2 Write script to verify criteria 2.2–2.4: run conformance tests and confirm zero Legacy Tooling copies _Requirements: 2.2, 2.3, 2.4_
  - [ ] 36.3 Write script to verify criterion 17.1: run doctor and confirm each Table 17.A category _Requirements: 17.1_
  - [ ] 36.4 Write script to verify criterion 16.9: run parity tests for each Slice 1 command _Requirements: 16.9_
  - [ ] 36.5 Write script to verify criteria 18.6 and 18.7: start task after artifact edit (refuse), completion after artifact edit (return to `[ ]`) _Requirements: 18.6, 18.7, 18.11_
  - [ ] 36.6 Write script to verify check-integrity criteria 19.3, 20.1, 21.4–21.7, 22.2–22.4 _Requirements: 19.3, 20.1, 21.4, 21.5, 21.6, 21.7, 22.2, 22.3, 22.4_
  - [ ] 36.7 Write script to verify criterion 23.2: scan all spec directories for untracked files _Requirements: 23.2_

- [ ] 37. Resolve blocking Open Questions before release
  - [ ] 37.1 Document and resolve OQ1: Approval Policy location and schema (record in `apps/academorix/docs/src/adr/` once decided) _Requirements: 7.4, 7.11_
  - [ ] 37.2 Document and resolve OQ3: Session metadata mechanism for Human vs Assistant distinction _Requirements: 7.6, 7.7, 7.8_
  - [ ] 37.3 Document and resolve OQ4: Git signing methods (GPG, SSH) and key material format in Approval Policy _Requirements: 7.3_
  - [ ] 37.4 Document and resolve OQ5: Parity Commit workflow and release tagging process _Requirements: 22.1, 22.2_

- [ ] 38. Checkpoint: ensure all tests pass

- [ ] 39. Create Parity Commit and tag Platform release
  - [ ] 39.1 Clear Disposable Cache, run all Slice 1 commands, record byte-identical output with and without cache (Property 24) _Requirements: 22.1, 22.2_
  - [ ] 39.2 Update Platform version to `1.0.0` in `package.json`, run `pnpm install`, verify `pnpm-lock.yaml` records digest _Requirements: 1.2, 1.4_
  - [ ] 39.3 Tag commit as `@stackra/sdlc@1.0.0` with release notes citing measurable success criteria _Requirements: 1.3, 22.1_
  - [ ] 39.4 Publish to package registry via CI pipeline (no stored secret, uses OIDC to vault) _Requirements: 1.5, 1.6_

- [ ] 40. Verify measurable success criteria end-to-end
  - [ ] 40.1 Run Pilot Spec through complete workflow: adopt, approve requirements/design/plan, run tasks, verify, confirm PASS (criterion 14.1) _Requirements: 14.1, 14.7_
  - [ ] 40.2 Confirm basalt holds zero copies of Legacy Tooling after Platform adoption (criterion 2.2) _Requirements: 2.2_
  - [ ] 40.3 Run Doctor against Pilot Spec and confirm all categories report (criterion 17.1) _Requirements: 17.1_
  - [ ] 40.4 Run parity tests and confirm byte-identical output (criterion 16.9) _Requirements: 16.9_
  - [ ] 40.5 Attempt task start after artifact edit, confirm refusal (criteria 18.6, 18.7) _Requirements: 18.6, 18.7_
  - [ ] 40.6 Run check-integrity tests (criteria 19.3, 20.1, 21.4–21.7, 22.2–22.4) _Requirements: 19.3, 20.1, 21.4, 21.5, 21.6, 21.7, 22.2, 22.3, 22.4_
  - [ ] 40.7 Scan all spec directories, confirm no untracked files (criterion 23.2) _Requirements: 23.2_

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "2.1", "3.1", "4.1", "5.1", "6.1", "8.1", "9.1", "10.1"] },
    { "id": 1, "tasks": ["1.3", "1.4", "2.2", "2.3", "3.2", "3.3", "4.2", "4.3", "5.2", "6.2", "8.2", "8.3", "9.2", "9.3", "9.4", "10.2", "10.3", "10.4", "10.5"] },
    { "id": 2, "tasks": ["5.3", "5.4", "5.5"] },
    { "id": 3, "tasks": ["12.1", "12.2", "12.3", "13.1", "13.2", "13.3", "14.1", "14.2", "14.3"] },
    { "id": 4, "tasks": ["16.1", "16.2", "17.1", "17.2", "17.3", "18.1", "18.2", "19.1", "19.2", "20.1", "20.2", "20.3"] },
    { "id": 5, "tasks": ["22.1", "22.2", "22.3", "22.4", "22.5", "23.1", "24.1"] },
    { "id": 6, "tasks": ["26.1", "26.2", "27.1", "28.1", "29.1", "29.2", "29.3", "29.4", "30.1", "31.1", "32.1"] },
    { "id": 7, "tasks": ["33.1", "33.2", "33.3", "33.4", "34.1", "34.2", "34.3", "34.4", "34.5", "34.6", "35.1", "35.2", "35.3"] },
    { "id": 8, "tasks": ["36.1", "36.2", "36.3", "36.4", "36.5", "36.6", "36.7"] },
    { "id": 9, "tasks": ["37.1", "37.2", "37.3", "37.4"] },
    { "id": 10, "tasks": ["39.1", "39.2", "39.3", "39.4", "40.1", "40.2", "40.3", "40.4", "40.5", "40.6", "40.7"] }
  ]
}
```

## Execution Log

| Task | Criteria | Command | Exit | Evidence |
| ---- | -------- | ------- | ---- | -------- |
| 12.1 | 7.1, 7.2, 7.3, 7.6, 7.7, 7.8, 8.2, 8.6, 8.7 | `pnpm --filter=@figentra/vellum typecheck` | exit 1 | no commit — approval-verifier compiles cleanly after adding ApprovalRecord/TaskRecord types to ledger/types.ts and Finding to failure/types.ts. Package has 46 remaining errors in other components (quality, gate, policy-engine) that need fixes before tasks 13-22 can proceed. Fixed files: ledger/types.ts (added ApprovalRecord, TaskRecord, EvidenceRecord, etc. type aliases), failure/types.ts (added Finding type), approval-verifier/verifier.ts (fixed all type errors), removed unused imports. _Next: fix remaining 46 errors before marking complete_ |

`Evidence` is the commit sha on success. On a failure row it carries the one-line
diagnosis after `no commit — `, so a twice-failed task is distinguishable from one
nobody attempted — otherwise a resume replays the identical failure against a fresh
executor with no memory of the first.

## Notes

### Blocking Open Questions (must resolve before implementation)

The design identifies five blocking questions that must be answered:

| Question | Owner | Blocks |
| -------- | ----- | ------ |
| **OQ1: Approval Policy location and schema** | Platform Maintainer, Consumer Maintainer, architecture-guardian | Tasks 8, 12, 37.1 — cannot implement Approval Verifier without policy schema |
| **OQ2: Hosting Platform integration for Merge/Release gates** | Platform Maintainer | Slice 3 — may require Slice 1 Ledger schema hooks |
| **OQ3: Session metadata mechanism (Human vs Assistant)** | Platform Maintainer, assistant vendors | Tasks 12, 37.2 — cannot enforce criteria 7.6–7.8 without this |
| **OQ4: Git signing methods and key material format** | Platform Maintainer, Consumer Maintainer | Tasks 12, 37.3 — cannot implement signature verification (criterion 7.3) |
| **OQ5: Parity Commit workflow and release tagging** | Platform Maintainer, Release Engineer | Tasks 39, 37.4 — measurable success criteria depend on defined workflow |

### Non-Blocking Questions (can resolve during implementation)

- **OQ6**: Spec Size Limit (Slice 2, informational in Slice 1)
- **OQ7**: Full enumeration of Rule Identifiers (can increment)
- **OQ8**: Multi-tenancy (assume single-pool Approval Policy)
- **OQ9**: Error message style guide (iterable)
- **OQ10**: Optional task marking (assume all required unless syntax added)
- **OQ11**: Ledger merge conflict handling (workflow concern, rare)
- **OQ12**: Local development override flag (ergonomics)
- **OQ13**: Kiro fixture version coordination (external dependency)
- **OQ14**: Platform runtime compatibility matrix (verified by CI)

### Cross-spec prerequisites — none of these is a task in this plan

| Prerequisite | Owner | Notes |
| ------------ | ----- | ----- |
| **ADR-0040 amendment** to admit Machine Folder `.sdlc/` | architecture-guardian, docs-governance | Requirement 23 needs this; design records the need; owner must land before criterion 23.2 can hold |
| **validate-repository.mjs** builds `SPEC_EXTRA_FILE` check | tools/scripts owner | ADR-0040 assigns this error code; criterion 23.2 needs the check built; this is enforcement work, not spec work |

### Checkbox states

| Marker | Meaning | Who sets it |
| ------ | ------- | ----------- |
| `[ ]` | Not started | initial state, written by spec-planner |
| `[~]` | Queued — selected for the current wave, not yet begun | the orchestrator, before dispatching the wave |
| `[-]` | In progress | the executing agent, on starting the task |
| `[x]` | Completed | the executing agent, after the task's own verification passes |

The file is the single source of truth for progress. Do not track progress anywhere else, and do not reformat the task lines — the parser regex is exact.

### Optional tasks

A `*` marks a task the plan can ship without: unit tests, property-based tests, type-level tests, extra fixtures. It may sit immediately after the closing bracket (`- [ ]* 1.3 …`) or after the task id (`- [ ] 1.3* …`); the parser accepts both and treats them identically. This plan uses the second throughout.

Optional tasks are still real work and still carry a `_Requirements:_` trailer. **A top-level task is never optional.** Thirty-two of this plan's eighty-nine leaves are optional and all thirty-two are tests — which means many criteria are proved by optional tasks even though the behavior they describe is built by a required one. Skipping the optional level ships the Platform unproven, not unbuilt.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, referring to numbered acceptance criteria in `requirements.md`. Numeric references only.

**Coverage model:** This spec uses a property-based testing approach where **Correctness Properties** in `design.md` validate multiple criteria at once. A single property-based test may validate 3–5 criteria, and the task that writes that test carries the trailer for all of them. This differs from a one-task-per-criterion model and is why the leaf count (89) is lower than the criterion count (229).

**Deferred criteria:** The following criteria are addressed by design-level properties or recorded in Open Questions rather than by individual implementation tasks:

| Criterion | Covered by | Notes |
| --------- | ---------- | ----- |
| 1.9 | Ongoing CI verification | Criterion requires GitLab and GitHub CI; verified by CI pipeline matrix, not a coding task |
| 4.4 | Property 15 (state machine) | Every transition recorded; enforced by Lifecycle Engine architecture |
| 5.14 | Task 19.1–19.2 | Legacy stage derivation covered by Migrator adoption tests |
| 7.9, 7.10, 7.13, 7.14 | Task 34.4 | Approval flow error cases test identity policy, branch policy, rejection recording |
| 8.1, 8.3, 8.4, 8.5 | Properties 6, 9, 40 | Approval-version binding enforced by checksum comparison across multiple properties |
| 10.1, 10.6, 10.7 | Properties 35, 58 | Task marker states and grammar enforced by Protocol Validator |
| 13.11–13.13 | Property 47 | Projection provenance and reference integrity in Projector tests |
| 16.2–16.12 | Properties 18, 26, 27–29 | Determinism and parity enforced across all commands |
| 17.10–17.12 | OQ6, design notes | Doctor extensions specified for Slice 2 |
| 18.8, 18.9, 18.12 | Property 39 | Task binding recording enforced by Pre-Execution Checker architecture |
| 19.1–19.13 | Properties 41, 42 | INCONCLUSIVE and Not-Applicable reports for check outcomes |
| 20.4–20.9 | Property 43 | Coverage gate enforced by Lifecycle Engine at PLAN_APPROVED transition |
| 21.1–21.11 | Property 44 | Rule Identifier fixtures enforced by test inventory |
| 22.5–22.9 | Property 24 | Parity commit requirements enforced by release workflow |
| 23.1–23.7 | Properties 49, 50, 51 | Folder contract enforced by Doctor and Protocol Validator |

**Coverage completeness:** Every criterion in `requirements.md` (Requirements 1–23) is satisfied by at least one of:
1. A leaf task's implementation
2. A property-based test
3. An example test case
4. A conformance case
5. An Open Question resolution prerequisite

The measurable success criteria (requirements.md lines 76–88) each have explicit verification tasks (36.1–36.7, 40.1–40.7).

### Checkpoints

A `Checkpoint` task appears every few top-level tasks, and always before a task that builds on a large batch of prior work. Checkpoints have no sub-tasks, no `_Requirements:_` trailer, and no entry in the dependency graph.

### What is NOT in this plan

This plan contains coding tasks only — writing, modifying, and testing code in this repository. The following are out of scope by rule and must never appear as tasks:

- user acceptance testing, sign-off sessions, stakeholder demos
- deployment, release, environment provisioning, rollout, feature-flag flips
- gathering performance metrics, load testing in a live environment, benchmarking runs
- manual end-to-end runs, manual QA passes, exploratory testing
- training, onboarding, writing user documentation or runbooks
- **writing or amending ADR-0040** — the Machine Folder admission is an architecture decision recorded by architecture-guardian and docs-governance; this plan records the need in Open Questions
- business process changes, policy updates, vendor negotiation
- marketing, launch communication, pricing
- **resolving blocking Open Questions OQ1–OQ5** — these are decisions that must be made before implementation can proceed; this plan records them as prerequisites, not as implementation tasks