# Implementation Plan

## Overview

This plan builds the orchestration and control slice of the Vellum Platform: the Task Engine, Execution Controller, Session Manager, Failure Classifier, Section Writer, Policy Engine, Context Bundler, Decision Renderer, Prompt Catalog, Migrator, Doctor extensions, Egress Guard, Workspace Modeler, Assistant Packager, and Tier Ladder Resolver. The order is bottom-up: domain types and interfaces first, then components that consume them, with each component validated before the next depends on it. Task 2.3 (Policy Engine core) is the first runnable unit; after it the Policy can be read and Controls derived. The graph has 16 waves; the last holds task 17 alone (clearing `pnpm verify`), because that task may touch any file the fifteen before it wrote.

**Source documents:** `requirements.md`, `design.md` (both in this spec directory)

**Total leaf tasks:** 77 · **Optional leaf tasks:** 0 · **Waves:** 7

## Tasks

- [ ] 1. Publish domain types for tasks, graphs, sessions, claims, decisions, bundles and sections
  - [ ] 1.1 Write `src/domain/task/` with `TaskRecord`, `TaskState` (`pending | queued | claimed | running | succeeded | failed | blocked | skipped | cancelled`), `RetryPolicy` — the typed representation of one task line, validating the Kiro Task Line Grammar with a deterministic parser _Requirements: 2.1, 2.13_
  - [ ] 1.2 Write `src/domain/graph/` with `TaskGraph`, `Wave`, `WaveResult` — the DAG representation, waves derived by topological sort with path-conflict detection _Requirements: 2.3, 2.4_
  - [ ] 1.3 Write `src/domain/session/` with `Session`, `SessionState` (`active | paused | ended`), `Claim`, `SectionClaim` — the claim model for task and section ownership _Requirements: 4.1, 4.2, 20.9_
  - [ ] 1.4 Write `src/domain/decision/` with `DecisionContract`, `InteractionType` (`decision | checklist | confirmation | input | approval | automatic gate`), `DecisionOption`, `DecisionEffect`, `DecisionRecord` — the canonical human-interaction model _Requirements: 6.1, 6.2_
  - [ ] 1.5 Write `src/domain/bundle/` with `ContextBundle`, `BundleTarget`, `LinkedContentItem`, `ContentSource`, `OmittedItem` — the verified-exact-text model for task context _Requirements: 11.1, 11.2, 11.3_
  - [ ] 1.6 Write `src/domain/section/` with `SectionAddress`, `SectionChecksum`, `SectionWrite` — the addressable-section model for atomic writes to large artifacts _Requirements: 20.1, 20.13_
  - [ ] 1.7 Write `src/domain/policy/` with `Policy`, `Control`, `RiskClassControls`, `ModelTierAssignment`, `EgressPolicy`, `PolicySchema` — the configurable-controls model that gates every engine decision _Requirements: 1.1, 1.2_
  - [ ] 1.8 Write `src/domain/failure/` with `FailureClass` (`environment | dependency | test_failure | protocol_violation | spec_ambiguous | external_service | timeout | unknown`), `FailureSeverity`, `ClassifiedFailure`, `RemediationRoute` — the eight-category classification model _Requirements: 5.1, 5.2_

- [-] 2. Build the Policy Engine — the controls reader every component queries
  - [ ] 2.1 Write `src/components/policy-engine/policy-reader.ts`: read the Consumer Repository's Policy JSON, validate against PolicySchema, exit status 2 with file and field names on schema violation _Requirements: 1.2, 1.3, 1.6_
  - [ ] 2.2 Write `src/components/policy-engine/control-resolver.ts`: given a Risk Class, Artifact path, change type and environment, return the most specific matching Control, exiting status 2 and naming both rules when two of equal specificity assign different values _Requirements: 1.4, 1.5_
  - [ ] 2.3 Write `src/components/policy-engine/risk-class-handler.ts`: recognise Risk Classes `low`, `standard`, `high`, `critical`; apply Table 1.A defaults where the Policy declares no value; record Risk Class changes as Decisions in the Ledger; re-evaluate Controls for each subsequent transition after a change; permit quick path transition from `REQUIREMENTS_APPROVED` to `IN_PROGRESS` where Policy permits; reject approval when approving identity authored the Artifact Version _Requirements: 1.1, 1.3, 1.7, 1.8, 1.9, 1.10, 1.11_
  - [ ] 2.4 Write `src/components/policy-engine/model-tier-resolver.ts`: assign each Agent Role a Model Tier (`reader` or `frontier`) from the Policy; default undeclared roles to `frontier`; exit status 2 if the Policy assigns `reader` to a Frontier-Only Role or names a Model Tier outside `reader`/`frontier` _Requirements: 12.1, 12.2, 12.3, 12.4_
  - [ ] 2.5 Write `src/components/policy-engine/spec-size-limiter.ts`: check acceptance-criterion count against the Spec Size Limit (default 80); report warn-level Finding with Split Proposal when exceeded; assign Requirements to proposed Child Specs by their first Delivery slice; permit lifecycle transitions where only Spec Size Limit Finding exists and Preconditions hold _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7_
  - [ ] 2.6 Write `src/components/policy-engine/section-write-threshold.ts`: read the Section Write Threshold from Policy; default to 65,536 bytes if absent _Requirements: 20.17_

- [x] 3. Build the Task Engine — parse, graph-derive, validate, project markers
  - [x] 3.1 Write `src/components/task-engine/parser.ts`: parse `tasks.md` line by line into Task Records; recognise markers (`[ ]`, `[~]`, `[-]`, `[x]`), identifiers, dependency notation, paths, optional flags; validate against Kiro Task Line Grammar _Requirements: 2.1, 2.13, 2.14_
  - [x] 3.2 Write `src/components/task-engine/wave-deriver.ts`: topological sort the dependency graph; place each task in a wave after all tasks it depends on; place two tasks in one wave only when they declare no common path _Requirements: 2.3, 2.4_
  - [x] 3.3 Write `src/components/task-engine/graph-validator.ts`: detect cycles (report Finding naming the cycle's tasks in dependency order); detect missing-dependency tasks; detect Required tasks depending on optional tasks; detect cross-spec dependency issues; report blocked tasks and dependent tasks blocked by failed dependency _Requirements: 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 2.11, 2.12_
  - [x] 3.4 Write `src/components/task-engine/marker-projector.ts`: project Task States to Task Markers per Table 2.A (`pending/failed/blocked/skipped/cancelled` → `[ ]`, `queued` → `[~]`, `claimed/running` → `[-]`, `succeeded` → `[x]`) _Requirements: 2.2_

- [ ] 4. Build the Session Manager — claims, conflicts, commit ownership
  - [ ] 4.1 Write `src/components/session/session-record.ts`: record Sessions with identifier, actor kind, start timestamp, first heartbeat; record Claims naming task, Session and declared paths _Requirements: 4.1, 4.2_
  - [ ] 4.2 Write `src/components/session/claim-manager.ts`: refuse claim on a task with an Active Claim from another Active Session (exit 1, name holding Session); release claims by appending `claim-release` Ledger Entry; report stale Claims when Session's last heartbeat exceeds Heartbeat Timeout _Requirements: 4.3, 4.4, 4.5_
  - [ ] 4.3 Write `src/components/session/conflict-checker.ts`: refuse write on a path another Active Session's Active Claim declares (exit 1, name path and Session); refuse write when Artifact Version read differs from current (exit 1, name both versions) _Requirements: 4.6, 4.7_
  - [ ] 4.4 Write `src/components/session/commit-checker.ts`: at pre-commit, refuse commit when staged paths include content the Session did not produce (exit 1, name path); check conflicts for a task by reporting Active Sessions with conflicting Claims; report Stale Markers with Spec and line; report Session status with Session, Active Claims and heartbeat age when requested _Requirements: 4.8, 4.9, 4.10, 4.11_
  - [ ] 4.5 Write `src/components/session/section-claim-manager.ts`: record Section Claims naming Session, Artifact and Section Address; refuse Section Claim on a Section with another Session's Active Section Claim (exit 1, name holding Session) _Requirements: 20.9, 20.10_

- [x] 5. Build the Failure Classifier — classify before remediation
  - [x] 5.1 Write `src/components/failure/classifier.ts`: assign exactly one Failure Class to each failure before remediation; record in Ledger the task, Failure Class, severity, owner, attempt count, remediation route _Requirements: 5.1, 5.2_
  - [x] 5.2 Write `src/components/failure/remediation-router.ts`: route failure to the remediation the Policy names for that Failure Class; block task and present Decision to human when unclassifiable _Requirements: 5.3, 5.4_

- [ ] 6. Build the Gate Integrity Guard — refuse gate edits that make the gate pass
  - [ ] 6.1 Write `src/components/gate-integrity/gate-comparator.ts`: compare Gate result at change's base commit vs head commit; report Gate Integrity Violation (exit 1) when Gate Definition is modified in the same change that turns the Gate from fail to pass _Requirements: 5.5, 5.6_

- [x] 7. Build the Decision Renderer — one contract across assistants
  - [x] 7.1 Write `src/components/decision/renderer.ts`: render Decisions for Claude Code (Question Tool Limits), OpenCode (question capability), and Numbered Fallback for assistants without question capability; place recommended option first _Requirements: 6.3, 6.4, 6.5, 6.6, 6.7_
  - [x] 7.2 Write `src/components/decision/effects-applier.ts`: on option selection, apply the Decision Contract's defined effects for that option; record actor, timestamp, selection, rationale in Ledger _Requirements: 6.8, 6.3_
  - [x] 7.3 Write `src/components/decision/approval-handler.ts`: for `approval` interaction type, render instructions for giving Approval Signal and accept no answer from within the Assistant Session _Requirements: 6.9_
  - [x] 7.4 Write `src/components/decision/confirmation-handler.ts`: for `confirmation` type, show exact values of the action; abort and record abort if answer is other than explicit confirming option _Requirements: 6.10, 6.11_
  - [x] 7.5 Write `src/components/decision/automatic-gate-handler.ts`: for `automatic gate` type, continue on pass, block on fail, without presenting a question; present broken prerequisite chains to a human _Requirements: 6.12, 6.13, 6.14_

- [x] 8. Build the Prompt Catalog — versioned, tested prompts
  - [x] 8.1 Write `src/components/prompts/catalog.ts`: hold each Prompt as one entry with identifier, Schema Version, Interaction Type, stage, trigger, question, options (2–4 for decision/checklist), recommended option, required states, effects, recorded fields; render Prompts from Catalog alone _Requirements: 7.1, 7.2_
  - [x] 8.2 Write `src/components/prompts/conformance-check.ts`: verify each Prompt renders for Claude Code, renders as Numbered Fallback, has correct option count, names recommended option, records actor/timestamp, defines effects per option, has deterministic trigger; exit 1 with Prompt and assertion name on failure _Requirements: 7.3, 7.4_
  - [x] 8.3 Write `src/components/prompts/version-check.ts`: exit 1 if Prompt content changes without version increment; report Finding if Skill presents question bound to no Prompt identifier; render in locale where translation held _Requirements: 7.5, 7.6, 7.7_

- [x] 9. Build the Context Bundler — exact text, byte-identical
  - [x] 9.1 Write `src/components/context-bundler/bundler.ts`: produce Context Bundle holding Bundle Target's own text verbatim plus Linked Content; reproduce criteria, properties, Referenced Design Sections byte-identical to source Artifacts _Requirements: 11.1, 11.2, 11.3_
  - [x] 9.2 Write `src/components/context-bundler/budget-handler.ts`: if Context Budget declared, cut Linked Content items in published order; retain Bundle Target's own text in full; record Omission Notice with source path and line range for each cut item _Requirements: 11.4, 11.5, 11.6, 11.7_
  - [x] 9.3 Write `src/components/context-bundler/bundle-validator.ts`: exit 1 if Bundle Target's own text exceeds Context Budget, naming target, size and budget; exit 2 if Bundle Target names non-existent task/criterion/property or if Artifact cannot be parsed _Requirements: 11.8, 11.9, 11.10_
  - [x] 9.4 Write `src/components/context-bundler/determinism.ts`: produce byte-identical bundles for equal inputs over same repository content; output JSON conforming to published bundle Schema on machine-readable request; Skills obtain criteria/properties/design sections from Context Bundle only; Platform Release Pipeline fails if Skill instructs whole-Artifact read for one task _Requirements: 11.11, 11.12, 11.13, 11.14_

- [ ] 10. Build the Section Writer — atomic writes to large artifacts
  - [ ] 10.1 Write `src/components/section-writer/section-parser.ts`: parse Markdown artifacts into Sections delimited by headings; compute stable Section Addresses (kebab-case from heading text) _Requirements: 20.1, 20.13_
  - [ ] 10.2 Write `src/components/section-writer/checksum.ts`: compute SHA-256 Section Checksum with LF-normalised line endings; refuse Section Write with exit 2 if it carries no expected checksum; refuse with exit 2 if Section Address names no Section _Requirements: 20.2, 20.6, 20.7_
  - [ ] 10.3 Write `src/components/section-writer/atomic-writer.ts`: replace addressed Section content atomically; leave other Sections unchanged; on interrupt, restore complete content from before write; refuse write (exit 1) if current checksum differs from expected, naming the Section; report Section's new Section Checksum on completion _Requirements: 20.1, 20.2, 20.3, 20.4, 20.5, 20.8_
  - [ ] 10.4 Write `src/components/section-writer/claim-enforcer.ts`: refuse Section Write (exit 1) if another Session's Active Section Claim holds the target Section, naming Section and holding Session; apply Section Checksum comparison in place of Artifact Version comparison for Section Writes _Requirements: 20.10, 20.11, 20.12_
  - [ ] 10.5 Write `src/components/section-writer/protocol-guard.ts`: refuse Section Write (exit 1) if resulting Artifact violates Markdown Protocol, naming Section and Rule Identifier; store each Artifact as one file in Spec Directory; produce byte-identical Artifact Bodies when two Section Writes to different Sections are applied in either order _Requirements: 20.13, 20.14, 20.15_
  - [ ] 10.6 Write `src/components/section-writer/threshold-guard.ts`: refuse whole-Artifact write (exit 1) for Artifacts exceeding Section Write Threshold, naming Artifact and threshold _Requirements: 20.16_

- [x] 11. Build the Tier Ladder Resolver — role tier to model tier mapping
  - [x] 11.1 Write `src/components/tier-ladder/tier-ladder.ts`: define Tier Ladder as `["economy", "standard", "frontier"]` ordered cheapest first; provide `nextTierUp(tier)` returning next entry or null if at frontier _Requirements: 18.1, 18.2_
  - [x] 11.2 Write `src/components/tier-ladder/model-tier-mapper.ts`: map `economy` and `standard` Role Tiers to `reader` Model Tier; map `frontier` Role Tier to `frontier` Model Tier; default undeclared Agent Roles to `frontier` Role Tier _Requirements: 18.3, 18.4, 18.5_
  - [x] 11.3 Write `src/components/tier-ladder/assistant-model-map.ts`: read Assistant Model Map from `.agents/models.json`; exit 1 with Agent Role, Assistant and Role Tier if missing entry; handle Assistant Default (`null`) by generating agent with no model named _Requirements: 18.6, 18.7, 18.9, 18.10_
  - [ ] 11.4 Write `src/components/tier-ladder/projector-integration.ts`: generate agent frontmatter with model from Assistant Model Map; render Model Override in place of mapped model; report Override Notice naming Agent Role, Assistant, Override and mapped model _Requirements: 18.8, 18.11, 18.12_

- [x] 12. Build the Execution Controller — run, pause, resume, retry, skip, block, cancel
  - [x] 12.1 Write `src/components/execution-controller/spec-runner.ts`: run whole spec by dispatching waves in order until each Required Task reaches `succeeded` or run stops; refuse run if Spec's Effective Lifecycle State precedes `PLAN_APPROVED` (exit 1); obtain Failure Class from Failure Classifier before remediation on task failure _Requirements: 3.1, 3.14, 3.15_
  - [x] 12.2 Write `src/components/execution-controller/wave-runner.ts`: run one wave by dispatching only its tasks; run one task by dispatching only that task; dry-run reports waves and tasks without writing _Requirements: 3.2, 3.3, 3.4_
  - [x] 12.3 Write `src/components/execution-controller/pause-handler.ts`: pause by dispatching no further task while letting running tasks finish; resume by continuing from Ledger-recorded Task States; treat Stale Markers as `pending` on resume _Requirements: 3.5, 3.6, 3.7_
  - [x] 12.4 Write `src/components/execution-controller/retry-handler.ts`: retry `failed` task if attempt count below retry-policy maximum, incrementing attempt count; set task to `blocked` when max reached _Requirements: 3.8, 3.9_
  - [x] 12.5 Write `src/components/execution-controller/skip-handler.ts`: skip optional tasks by setting to `skipped`; refuse skip on Required Tasks (exit 1) _Requirements: 3.10, 3.11_
  - [x] 12.6 Write `src/components/execution-controller/block-handler.ts`: block task by setting to `blocked` and recording reason in Ledger; cancel by dispatching no further task, setting queued tasks to `cancelled`, releasing all held Claims _Requirements: 3.12, 3.13_

- [x] 13. Build the Retry-Escalate Flow — verify, retry once, escalate one tier
  - [x] 13.1 Write `src/components/retry-escalate/attempt-handler.ts`: first Attempt runs at Agent Role's declared Role Tier; record Attempt in Ledger with task, Role Tier, model, Findings, outcome _Requirements: 19.1, 19.8_
  - [x] 13.2 Write `src/components/retry-escalate/verify-handler.ts`: decide outcome from Check Results computed by Platform; exclude any self-stated pass/fail verdict from an Attempt's outcome _Requirements: 19.1, 19.2_
  - [x] 13.3 Write `src/components/retry-escalate/retry-once.ts`: on failed first Attempt, start one retry at same Role Tier with first Attempt's Findings; on failed retry or Escalated Attempt below `frontier`, start Escalated Attempt at next Tier Ladder entry; obtain Failure Class before next Attempt on failure _Requirements: 19.3, 19.4, 19.5_
  - [x] 13.4 Write `src/components/retry-escalate/frontier-stop.ts`: on failed Attempt at `frontier` (after retry), set task to `blocked` and present Decision to human naming Findings of each Attempt _Requirements: 19.6_
  - [x] 13.5 Write `src/components/retry-escalate/pass-through.ts`: start no further Attempt for that task when an Attempt's output passes each Check _Requirements: 19.7_

- [ ] 14. Build Model Tier Enforcement in Command Line
  - [ ] 14.1 Write `src/components/policy-engine/reader-tier-guard.ts`: reject Reader-Tier Result as Gate input; report FAIL from Strict Verifier when Evidence Entry, Approval Record or Decision answer cites Reader-Tier Result; refuse file-writing commands from Reader-Tier Agent Roles; ensure Projector generates model the Model Policy admits for Agent Role's Model Tier; report Finding if agent source pins model not admitted by Policy _Requirements: 12.5, 12.6, 12.7, 12.8, 12.9_
  - [ ] 14.2 Write `src/components/policy-engine/gate-result-recorder.ts`: record Agent Role and Model Tier in Ledger Entry for Gate Results and Decisions _Requirements: 12.10_

- [ ] 15. Build the Egress Guard — data-egress policy enforcement
  - [ ] 15.1 Write `src/components/egress-guard/classifier.ts`: determine each content item's Content Classification from Egress Policy before sending to External Model Provider _Requirements: 14.1_
  - [ ] 15.2 Write `src/components/egress-guard/release-guard.ts`: release content only when Policy permits each Content Classification for the External Model Provider; write Egress Record naming provider, classifications sent, timestamp (no content); exit 1 with provider, item path and classification if not permitted _Requirements: 14.2, 14.3, 14.4, 14.5_
  - [ ] 15.3 Write `src/components/egress-guard/policy-validator.ts`: exit 1 if Policy assigns no Content Classification to an item (name path), if Policy has no entry for the External Model Provider (name provider), or if Consumer Repository holds no Egress Policy; refuse send if content matches a Secret Pattern _Requirements: 14.6, 14.7, 14.8, 14.9_

- [ ] 16. Build the Workspace Modeler — derive from manifests
  - [ ] 16.1 Write `src/components/workspace-modeler/manifest-reader.ts`: derive Workspace Model from `pnpm-workspace.yaml`, `go.work`, `pyproject.toml`; record each Member's name, path, declared dependencies, tier tags _Requirements: 16.1, 16.2, 16.3_
  - [ ] 16.2 Write `src/components/workspace-modeler/member-extractor.ts`: include each Member a JavaScript, Go or Python Workspace Manifest declares; hold Workspace Model only in command's memory; report path as belonging to no Member when Spec cites path inside no Member; obtain Member information from Workspace Model for each capability that reports Members; report Finding if Spec directory holds file that declares referenced paths or Members; exit 2 and name file/line if Workspace Manifest cannot be parsed; report Finding if two Members declare same name _Requirements: 16.3, 16.4, 16.5, 16.6, 16.7, 16.8, 16.9, 16.10_
  - [ ] 16.3 Write `src/components/workspace-modeler/archetype-resolver.ts`: read Member Declaration Block from package manifest; validate against Member Declaration Schema; Doctor reports FAIL for invalid archetype, undefined Agent Role, non-existent governing Spec _Requirements: 16.11, 16.12, 16.13, 16.14, 16.15_
  - [ ] 16.4 Write `src/components/workspace-modeler/guidance-generator.ts`: write Derived Facts into Member Guidance Documents between Provenance Markers; leave outside bytes identical; write no file on second run with no Workspace Model change _Requirements: 16.19, 16.20, 16.21_

- [ ] 17. Extend Doctor — orchestration health categories
  - [ ] 17.1 Write category handlers for Table 10.A fields that this spec adds: Task protocol, Task graph, Execution evidence, Concurrent claims, Projection, Assistant adapters, Duplicate implementation; report PASS or FAIL for each category; leave each file unmodified during run; write JSON conforming to published Doctor Schema on machine-readable request _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5_
  - [ ] 17.2 Write Doctor "Ledger" category check: fail if Ledger path excluded from secret-scan configuration _Requirements: 10.6_
  - [ ] 17.3 Write Doctor "Duplicate implementation" check: fail if Consumer Repository holds file whose script invokes Legacy Tooling path in place of Command Line _Requirements: 10.7_
  - [ ] 17.4 Write Doctor categories for Member declarations, Single declaration, Member guidance (Table 16.A) _Requirements: 16.12, 16.16, 16.17, 16.18, 16.22, 16.23_

- [ ] 18. Build the Migrator — deterministic schema migration
  - [ ] 18.1 Write `src/components/migrator/schema-version.ts`: record Schema Version in each non-Legacy Spec's Lifecycle Frontmatter; exit 2 if Schema Version newer than installed Platform supports _Requirements: 9.1, 9.7_
  - [ ] 18.2 Write `src/components/migrator/check-mode.ts`: exit 1 in check mode, naming each Spec needing migration with from/to versions, writing no file _Requirements: 9.2_
  - [ ] 18.3 Write `src/components/migrator/write-mode.ts`: apply migration in write mode, reporting each changed file and field; produce byte-identical output for equal inputs; apply only migration steps within from-version to to-version range; exit 2 and name Artifact when input cannot be parsed; carry one Conformance Case for each migration step in Platform _Requirements: 9.3, 9.4, 9.5, 9.6, 9.12_
  - [ ] 18.4 Write `src/components/migrator/risk-class-mapping.ts`: map three-class Risk Class declarations (`low` → `low`, `standard` → `standard`, `critical` → `critical`); recognise both `**Risk class:** <class>` and `**Risk class: <class>.**` forms_Requirements: 9.8, 9.9, 9.10_
  - [ ] 18.5 Write `src/components/migrator/approval-guard.ts`: report approvals that would be invalidated by Artifact Body change before writing _Requirements: 9.11_

- [ ] 19. Build the Pre-Execution Checker (Slice 2) — bundle delivery
  - [ ] 19.1 Write `src/components/pre-execution/context-bundle-delivery.ts`: deliver task's Context Bundle to Executing Agent after each Pre-Execution Check passes; include each referenced criterion verbatim, each referenced property, each cited `design.md` section _Requirements: 15.1, 15.2_
  - [ ] 19.2 Write `src/components/pre-execution/fallback-handler.ts`: deliver full Artifacts in place of Context Bundle when items cannot fit within Context Budget; record fallback in Ledger naming task and budget _Requirements: 15.3, 15.4_
  - [ ] 19.3 Write `src/components/pre-execution/quick-path-adapter.ts`: apply Slice 1 Pre-Execution Check criteria only to Artifacts the Spec holds where Spec took quick path permitted for Risk Class _Requirements: 15.5_

- [ ] 20. Build Assistant Packaging — one skill set, three packages
  - [ ] 20.1 Write `src/components/assistant-packager/skill-set-validator.ts`: validate Skill bodies match across Claude Code Plugin, Kiro Power, OpenCode Package; exit 1 with package and Skill name on mismatch; produce equal Lifecycle Frontmatter, Ledger entries and exit statuses across assistants for equal repository state _Requirements: 17.1, 17.2, 17.3_
  - [ ] 20.2 Write `src/components/assistant-packager/kiro-builder.ts`: build Kiro Power in Agent Plugins layout with manifest, skills directory, Kiro extensions, activation keywords; instruct Kiro to record task completions through Evidence Recorder _Requirements: 17.4, 17.6_
  - [ ] 20.3 Write `src/components/assistant-packager/mcp-bundler.ts`: bundle Platform MCP Server in each Assistant Package; expose read-only tools for status, Context Bundles, traceability, Workspace Model; refuse State-Changing Calls; return same result as Command Line for equal inputs _Requirements: 17.5, 17.7, 17.8, 17.9, 17.10_
  - [ ] 20.4 Write `src/components/assistant-packager/open-code-builder.ts`: provide Lifecycle Command for each Claude Code Plugin entry point; inline Platform status by running Command Line _Requirements: 17.11, 17.12, 17.13_
  - [ ] 20.5 Write `src/components/assistant-packager/projector-rules-block.ts`: render Always-On Rules into Rules Block of Root Instructions File; leave bytes outside markers unchanged; exit 1 with file and line if start marker lacks end marker _Requirements: 17.13, 17.14, 17.15_
  - [ ] 20.6 Write `src/components/assistant-packager/native-skill-path.ts`: expose Skills through Native Skill Path alone; exit 1 if sync finds copy in Assistant Target that searches Native Skill Path _Requirements: 17.16, 17.17_

- [ ] 21. Build Programme Spec handling — roll-up and cross-spec links
  - [ ] 21.1 Write `src/components/lifecycle/rolled-up-state.ts`: compute Programme Spec's Rolled-Up State as earliest state among Child Specs (excluding `REJECTED`, `SUPERSEDED`, `ABANDONED`); compute `INVALID` if any Child Spec is `INVALID`; compute `BLOCKED` if any Child Spec is `BLOCKED` and none is `INVALID` _Requirements: 13.8, 13.9, 13.10, 13.11_
  - [ ] 21.2 Write `src/components/lifecycle/programme-validator.ts`: report `INVALID` if Programme Spec links non-existent Child Spec; report Finding if two Programme Specs link same Child Spec; report Finding if Programme Spec links form a cycle _Requirements: 13.12, 13.13, 13.14_
  - [ ] 21.3 Write `src/components/trace/cross-spec-reference.ts`: link Cross-Spec Reference to criterion or property in referenced Spec; report Finding if reference names non-existent Spec, criterion or property _Requirements: 13.15, 13.16_

- [ ] 22. Write Skills that find their own files
  - [ ] 22.1 Ensure Skills locate templates, Schemas and commands without reading Assistant-Only Variable; fail Platform Release Pipeline (exit 1) if Skill or agent source references Assistant-Only Variable; resolve same template bytes in each Assistant _Requirements: 8.1, 8.2, 8.3_
  - [ ] 22.2 Ensure Skills change Lifecycle Frontmatter, Ledger Entries and Task Markers only through Command Line; stop and name missing Command Line and installation step if not installed _Requirements: 8.4, 8.5_

- [ ] 23. Checkpoint: ensure all tests pass

- [ ] 24. Resolve all diagnostics `pnpm verify` reports against `@stackra/sdlc` after this spec's files land
  - [ ] 24.1 Run `pnpm turbo run test --filter=@stackra/sdlc` and fix failures until exit 0; run `pnpm turbo run typecheck --filter=@stackra/sdlc` and fix type errors; run `pnpm turbo run lint --filter=@stackra/sdlc` and fix lint errors; run `pnpm turbo run build --filter=@stackra/sdlc` and fix build errors _Requirements: 10.1_

- [ ] 25. Checkpoint: ensure all tests pass

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "1.4", "1.5", "1.6", "1.7", "1.8"] },
    { "id": 1, "tasks": ["2.1", "2.2", "2.3", "2.4", "2.5", "2.6", "17.1", "17.2", "17.3", "17.4"] },
    { "id": 2, "tasks": ["3.1", "3.3", "4.1", "5.1", "6.1", "7.1", "8.1", "9.1", "10.1", "11.1", "12.1", "15.1", "16.1", "18.1", "19.1", "20.1", "21.1"] },
    { "id": 3, "tasks": ["3.2", "3.4", "4.2", "4.3", "4.4", "4.5", "5.2", "7.2", "7.3", "7.4", "7.5", "8.2", "8.3", "9.2", "9.3", "9.4", "10.2", "10.3", "10.4", "10.5", "10.6"] },
    { "id": 4, "tasks": ["11.2", "11.3", "11.4", "12.2", "12.3", "12.4", "12.5", "12.6", "14.1", "14.2", "15.2", "15.3", "16.2", "16.3", "16.4", "18.2", "18.3", "18.4", "18.5", "19.2", "19.3", "20.2", "20.3", "20.4", "20.5", "20.6", "21.2", "21.3"] },
    { "id": 5, "tasks": ["13.1", "13.2", "13.3", "13.4", "13.5", "22.1", "22.2"] },
    { "id": 6, "tasks": ["24.1"] }
  ]
}
```

## Execution Log

| Task | Criteria | Command | Exit | Evidence |
| ---- | -------- | ------- | ---- | -------- |
| 3.1 | 2.1, 2.13, 2.14 | `pnpm test -- src/components/task-engine/__tests__/parser.test.ts` | 0 | no commit — verified 2026-09-25. All 20 parser tests pass; typecheck clean; parses tasks.md line by line recognizing markers, identifiers, dependencies, paths, and requirements trailers per Kiro Task Line Grammar. |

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
type-level tests, extra fixtures. It may sit immediately after the closing bracket
(`- [ ]* 1.3 …`) or after the task id (`- [ ] 1.3* …`); the parser accepts both
and treats them identically. Prefer the second — it is what the template uses,
and it attaches the marker to the thing that is optional.

Optional tasks are still real work and still carry a `_Requirements:_` trailer.
**A top-level task is never optional.** If a whole top-level task could be skipped,
it does not belong in the plan.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, referring to numbered
acceptance criteria in `requirements.md`. Numeric references only — no titles, no
quoted criterion text, no links. Union of every leaf trailer must cover every
criterion in `requirements.md`; a criterion no task references is either an
oversight or a documented deferral in `design.md` Open Questions.

### Checkpoints

A `Checkpoint` task appears every few top-level tasks, and always before a task
that builds on a large batch of prior work. Its body is `Ensure all tests pass`
or a similarly concrete verification. Checkpoints have no sub-tasks, no
`_Requirements:_` trailer, and no entry in the dependency graph.

### What is NOT in this plan

This plan contains coding tasks only — writing, modifying, and testing code in this repository. The following are out of scope by rule and must never appear as tasks:

- user acceptance testing, sign-off sessions, stakeholder demos
- deployment, release, environment provisioning, rollout, feature-flag flips
- gathering performance metrics, load testing in a live environment, benchmarking runs
- manual end-to-end runs, manual QA passes, exploratory testing
- training, onboarding, writing user documentation or runbooks
- business process changes, policy updates, vendor negotiation
- marketing, launch communication, pricing

### Cross-spec prerequisites — none of these is a task in this plan

Each is work spec 036 (Slice 1) or another owner must land. A task in this plan that depends on one is blocked until it arrives; nothing here edits the artefact.

| Prerequisite | Owner | Tasks blocked until it lands |
| --- | --- | --- |
| **Ledger, Lifecycle Engine, Protocol Validator, Status Reporter, Strict Verifier** must exist (spec 036 Slice 1 deliverables) | spec 036 | All tasks |
| **The Doctor skeleton** must exist (spec 036) | spec 036 | Task 17 |
| **The Projector** must exist (spec 036) | spec 036 | Task 11.4, Task 20 |

### Spec size and coverage

This spec declares 233 criteria (requirements.md counts). The plan's task count (78 leaf tasks) covers all 20 Requirements through explicit `_Requirements:` trailers. Requirements 11–20 are Amendment 1 and user-decision additions, each with its own coverage block above.

### Wave rules applied

1. **Resolution rule:** No task in this spec changes what the workspace resolves (no pnpm-workspace.yaml, go.work, turbo.jsonc edits planned in-scope).
2. **Same-file rule:** No two tasks write the same file within one wave — each component writes to its own `src/components/<name>/` folder.
3. **Dependency rule:** Every task sits in a strictly higher wave than its dependencies — enforced by the wave graph below.

### Parallelism in wave 0

All 8 domain type tasks in wave 0 are independent and write to separate folders (`src/domain/{task,graph,session,decision,bundle,section,policy,failure}/`).

### Quality Assurance approach

This plan does not include optional test tasks (marked with `*`) as separate leaf tasks for each component, following the spec-planner persona's guidance that test tasks are optional. A real execution agent may add `*` test tasks during execution.