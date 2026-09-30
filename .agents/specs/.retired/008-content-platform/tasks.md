# Implementation Plan

## Overview

This plan builds one new workspace member, `packages/figentra/content` (`@figentra/content`,
domain archetype, `tier:lib`), in ADR-0004's four layers, and adds one function to
`tools/scripts/validate-repository.mjs`. The order is bottom-up and deliberate: the member and
its manifest first, because nothing else in the repository resolves until the catalog references
and the export subpaths exist; then `core` — context, errors, definitions, documents,
publication, rich text and the Content Change Event — because every layer above names those types;
then `application/ports`, because the Guard Chain and the façade are written against the port and
never against an adapter; then the Guard Chain itself, where every isolation and disclosure
criterion is realised; then the façade, its commands and queries, and startup; then the Memory
Content Provider, which is the first task after which something is runnable end to end
(task 11.1, exercised by the contract suite in task 14.1); then the conformance suite, the public
barrel, the vendor adapter shape, and last the Content Boundary Check — last because a rule added
to `pnpm validate` applies immediately to every member, including the adapter directory whose
`peerDependenciesMeta` entries the check derives its deny list from.

`src/presentation/` is not created by any task: no delivery surface is in scope, and ADR-0004
makes an unused directory a finding.

**Source documents:** `requirements.md`, `design.md` (both in this spec directory)

**Total leaf tasks:** 55 · **Optional leaf tasks:** 13 · **Waves:** 25

## Tasks

- [ ] 1. Workspace member and core vocabulary foundation
  - [ ] 1.1 Create `packages/figentra/content` as a `tier:lib` member — `package.json` (scope `@figentra`, the seven task-vocabulary script names, catalog-only versions, and the `.`, `./core`, `./application`, `./conformance`, `./providers/memory`, `./providers/<vendor>` export subpaths), `tsconfig.json`, `turbo.jsonc`, `vitest.config.ts`, `README.md`, `AGENTS.md`, `LICENSE`, `CHANGELOG.md` _Requirements: 1.1, 1.6_
  - [ ] 1.2 Write `src/core/context/` — `content-context.interface.ts`, `content-environment.enum.ts`, `tenant-id.type.ts`, `workspace-id.type.ts`, `locale.type.ts`, `acting-subject.interface.ts`, `content-revision-token.type.ts` and the directory barrel, one export per file, no locale enumerated _Requirements: 3.1, 4.1, 11.4_
  - [ ] 1.3 Write `src/core/errors/` — `content-error.class.ts`, `content-error-code.enum.ts`, the six vocabulary members, `content-startup.error.ts` and the barrel _Requirements: 1.2_
  - [ ] 1.4* Unit-test the closed Content Environment set and the opacity of the Content Revision Token in `src/core/context/__tests__/content-environment.test.ts` _Requirements: 4.1, 11.4_

- [ ] 2. Content Definition API
  - [ ] 2.1 Write the definition vocabulary in `src/core/definition/` — `field-type.enum.ts` (the Declared Field Type Set), `localization-strategy.enum.ts`, `validation-rule.type.ts`, `content-field-definition.interface.ts`, `reference-field-definition.interface.ts`, `asset-field-definition.interface.ts`, `content-type-definition.interface.ts` _Requirements: 2.1, 12.1_
  - [ ] 2.2 Write `src/core/definition/define-content-type.ts` and `define-content-workspace.ts` — the structural/runtime split, the declared locale set and the Fallback Locale, pure with no clock read and no generated identifier _Requirements: 2.1, 2.2, 12.1_
  - [ ] 2.3 Write `src/core/definition/validate-definitions.ts` — set-level validation rejecting an unknown field type, a dangling reference target and a duplicated type name, registering nothing when any member fails _Requirements: 2.4, 2.5, 2.6_
  - [ ] 2.4 Write `src/core/definition/serialize-definition.ts` (Canonical Definition Serialization, keys sorted, runtime half excluded) and the `src/core/definition/index.ts` barrel _Requirements: 2.2, 2.3_
  - [ ] 2.5* Test the definition layer in `src/core/definition/__tests__/` — `define-content-type.test.ts`, `validate-definitions.properties.test.ts` (Properties 5 and 35), `serialize-definition.properties.test.ts` (Property 4) _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 12.1_

- [ ] 3. Core document, publication, rich text and event vocabulary
  - [ ] 3.1 Write `src/core/document/` — `content-document.interface.ts`, `content-version.interface.ts`, `localized-field.interface.ts` (carrying the fallback mark), `asset-reference.interface.ts`, `content-reference.interface.ts`, `content-page.interface.ts` (items plus continuation), `reserved-field-name.ts` and the barrel _Requirements: 1.4, 11.3, 12.4, 14.5_
  - [ ] 3.2 Write `src/core/publication/` — `publication-state.enum.ts`, `publication-workflow.interface.ts`, `define-publication-workflow.ts`, `default-publication-workflow.ts`, `can-transition.ts` and the barrel, with the transition map declared rather than hard-coded _Requirements: 5.1, 5.2_
  - [ ] 3.3 Write `src/core/rich-text/` — `rich-text-value.type.ts`, `rich-text-node.type.ts`, `rich-text-node-kind.enum.ts` (the Declared Node Set), `unrecognised-node.interface.ts` and the barrel, with no vendor node name _Requirements: 13.1, 13.5_
  - [ ] 3.4 Write `src/core/events/` — `content-change-event.ts`, `content-change-payload.interface.ts`, `content-change-kind.enum.ts`, `content-contract-version.ts` and the barrel — then write `src/core/index.ts` naming every core export _Requirements: 8.2, 8.3, 8.9_
  - [ ] 3.5* Test publication, rich text and the event shape — `src/core/publication/__tests__/publication-workflow.properties.test.ts` (Properties 16 and 17), `src/core/rich-text/__tests__/rich-text-value.properties.test.ts` (Property 38), `src/core/events/__tests__/content-change-event.test.ts` (Property 26) _Requirements: 5.1, 5.2, 8.2, 8.3, 8.9, 13.1, 13.5_

- [ ] 4. Checkpoint: ensure all tests pass

- [ ] 5. Application ports
  - [ ] 5.1 Write the Content Provider Port in `src/application/ports/` — `content-provider.interface.ts`, `provider-document.interface.ts`, `content-capability.enum.ts` with the disjoint `REQUIRED_CAPABILITIES` and `OPTIONAL_CAPABILITIES` sets, `provider-capability-descriptor.interface.ts` and the per-operation request types _Requirements: 6.1, 6.2_
  - [ ] 5.2 Write the six supporting ports in `src/application/ports/` — `content-event-publisher.interface.ts`, `content-notification-ledger.interface.ts`, `isolation-violation-recorder.interface.ts`, `discarded-notification-recorder.interface.ts`, `secret-reader.interface.ts` (declared, never implemented here), `clock.interface.ts` — and the `ports/index.ts` barrel naming every port _Requirements: 3.5, 7.1, 8.1, 8.6_

- [ ] 6. Pre-adapter Guard Chain
  - [ ] 6.1 Write `src/application/services/context-guard.ts` — context present, subject permitted, Content Environment one of the three declared values, Locale within the workspace's declared set, and the dynamic deny-list inspection that rejects a workspace identifier supplied as an operation argument, all before any adapter call _Requirements: 3.1, 3.2, 3.3, 3.7, 3.8, 3.9, 4.1, 4.4, 4.5, 12.6_
  - [ ] 6.2 Write `src/application/services/capability-guard.ts` — reject an operation needing an optional capability the selected descriptor does not name, issuing zero adapter requests _Requirements: 6.5, 12.7_
  - [ ] 6.3 Write `src/application/services/page-size-policy.ts` — the declared default and maximum page size, and the rejection naming the maximum _Requirements: 14.1, 14.2, 14.3_
  - [ ] 6.4 Write `src/application/services/with-provider-timeout.ts` — race every adapter call against the configured deadline and discard a late answer _Requirements: 14.4_
  - [ ] 6.5* Property-test the pre-adapter guards in `src/application/services/__tests__/` — `context-guard.properties.test.ts` (Properties 8, 9, 12, 13, 37), `capability-guard.properties.test.ts` (Property 20), `page-size-policy.properties.test.ts` (Properties 40, 41), `with-provider-timeout.properties.test.ts` (Property 42), each asserting zero adapter calls on rejection _Requirements: 3.2, 3.3, 3.8, 3.9, 4.4, 4.5, 6.5, 12.6, 12.7, 14.1, 14.2, 14.3, 14.4_

- [ ] 7. Post-adapter Guard Chain
  - [ ] 7.1 Write `src/application/services/isolation-guard.ts` — the single-document and page forms, the violation record carrying requested workspace, returned workspace and operation name and no field value, and the try/catch that keeps a document withheld when the recorder throws _Requirements: 3.4, 3.5, 3.6, 3.10, 3.11_
  - [ ] 7.2 Write `src/application/services/field-name-closure.ts` — reject a returned value carrying a field name outside the union of the addressed definition's names and the Reserved Field Name Set, returning no part of the value _Requirements: 1.4_
  - [ ] 7.3 Write `src/application/services/locale-resolver.ts` — requested Locale, then Fallback Locale with the resolved-from-fallback mark, then absent naming the requested Locale _Requirements: 12.2, 12.3, 12.4, 12.5_
  - [ ] 7.4 Write `src/application/services/schema-drift-reporter.ts` — compare a provider schema descriptor with a Content Definition and report exactly the disagreeing fields as stale _Requirements: 2.8_
  - [ ] 7.5* Property-test the post-adapter guards in `src/application/services/__tests__/` — `isolation-guard.properties.test.ts` (Properties 10 and 11), `field-name-closure.properties.test.ts` (Property 3), `locale-resolver.properties.test.ts` (Property 36), `schema-drift-reporter.properties.test.ts` (Property 7) _Requirements: 1.4, 2.8, 3.4, 3.5, 3.6, 3.10, 3.11, 12.2, 12.3, 12.4, 12.5_

- [ ] 8. Content Platform Façade type, commands and queries
  - [ ] 8.1 Write `src/application/services/content-platform.interface.ts` — the whole public surface, every method taking the Content Context first and none taking a workspace, exposing the selected descriptor verbatim — and the `src/application/services/index.ts` barrel naming the façade type and every guard _Requirements: 1.1, 1.2, 1.6, 6.4, 11.3_
  - [ ] 8.2 Write the write commands in `src/application/commands/` — `create-content-document.ts` (creation yields `Draft`, a requested `Published` is refused), `update-content-document.ts` (revision token required, stale token refused, field values validated before any adapter write), `delete-content-document.ts` _Requirements: 2.7, 5.3, 5.4, 11.5, 11.6, 11.7_
  - [ ] 8.3 Write `src/application/commands/transition-publication-state.ts` — reject a transition absent from the declared reachable set naming both states, publish one Content Change Event per move into `Published`, and refuse `Scheduled` when the descriptor omits scheduled publishing _Requirements: 5.5, 5.6, 5.7_
  - [ ] 8.4 Write `src/application/queries/` — `get-content-document.ts`, `list-content-documents.ts` (page size policy plus continuation), `resolve-content-reference.ts`, `resolve-asset-reference.ts` and the `queries/index.ts` barrel, with `published` returning only `Published` documents and excluding `Archived` ones and `draft` returning the most recent version _Requirements: 4.2, 4.3, 5.8, 14.5_
  - [ ] 8.5* Test the commands and queries in `src/application/commands/__tests__/` and `src/application/queries/__tests__/` — Properties 6, 14, 16, 17, 18 and 34 against a counting stub adapter _Requirements: 2.7, 4.2, 4.3, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 11.5, 11.6, 11.7_

- [ ] 9. Provider registry and startup
  - [ ] 9.1 Write `src/application/registry/define-content-provider.ts`, `content-provider-definition.interface.ts` and `content-platform-config.interface.ts` — the Provider Key, the descriptor, the required settings, the required credential key names and the factory _Requirements: 6.2, 7.1_
  - [ ] 9.2 Write `src/application/registry/create-content-platform.ts` and the `registry/index.ts` barrel — select one definition by Provider Key, fail closed naming the requested key and every registered key, the missing setting, a descriptor/method disagreement, or a credential key absent from the Secret Store without ever naming a value, then bind the façade to that single adapter instance for the process lifetime _Requirements: 6.3, 7.4, 9.1, 9.2, 9.3, 9.5_
  - [ ] 9.3* Test startup in `src/application/registry/__tests__/create-content-platform.test.ts` — Properties 19, 24 and 28, including a two-adapter registry in which the unselected adapter records zero calls _Requirements: 6.3, 7.4, 9.1, 9.2, 9.3, 9.5_

- [ ] 10. Checkpoint: ensure all tests pass

- [ ] 11. Memory Content Provider and in-repository port implementations
  - [ ] 11.1 Write `src/infrastructure/providers/memory/` — `memory-content-provider.ts`, `memory-store.ts` keyed workspace → document → versions, `capability-descriptor.ts` declaring `Localization` and `SchemaIntrospection` and omitting `ScheduledPublishing`, and the barrel _Requirements: 4.2, 4.3, 4.6, 6.2, 11.5, 11.6, 14.5_
  - [ ] 11.2 Write `src/infrastructure/messaging/` — `in-process-event-publisher.ts`, `memory-notification-ledger.ts` claiming a notification identity exactly once, and the barrel _Requirements: 8.1, 8.4_
  - [ ] 11.3 Write `src/infrastructure/recording/` — `structured-isolation-violation-recorder.ts`, `structured-discarded-notification-recorder.ts` and the barrel — then write `src/infrastructure/index.ts` _Requirements: 3.5, 3.10, 3.11, 8.6, 8.8_
  - [ ] 11.4* Test the in-repository implementations — `src/infrastructure/providers/memory/__tests__/memory-content-provider.test.ts` and `src/infrastructure/messaging/__tests__/memory-notification-ledger.properties.test.ts` (Property 25, including concurrent claims) _Requirements: 4.6, 8.4, 11.5, 11.6, 14.5_

- [ ] 12. Notification normalization
  - [ ] 12.1 Write `src/application/commands/accept-content-change-notification.ts` — normalize, record and publish nothing on an unmapped field or a document absent from the named workspace, derive the event identity from the notification identity, claim through the ledger, publish once and mark published — and write the `src/application/commands/index.ts` barrel naming all five commands _Requirements: 8.1, 8.4, 8.5, 8.6, 8.7, 8.8_
  - [ ] 12.2* Property-test normalization in `src/application/commands/__tests__/accept-content-change-notification.properties.test.ts` — Properties 25, 26 and 27 over shuffled and concurrent multisets with injected unmapped fields and absent documents _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9_

- [ ] 13. Content Provider Contract Suite
  - [ ] 13.1 Write `src/application/conformance/` foundations — `content-provider-contract-case.interface.ts`, `contract-harness.interface.ts`, `contract-assertion.error.ts` and `fixtures.ts`, importing no test framework and using no credential, no network and no environment variable _Requirements: 7.6, 10.1_
  - [ ] 13.2 Write the required-capability cases in `src/application/conformance/cases/` — `create-document`, `read-document`, `update-document`, `delete-document`, `resolve-reference`, `read-localized-field`, `resolve-asset-reference`, `publish-document`, `unpublish-document`, `environment-mapping`, `error-translation`, `revision-conflict` and `rich-text-round-trip` _Requirements: 10.1, 10.3_
  - [ ] 13.3 Write `src/application/conformance/cases/workspace-isolation.case.ts` — the case that fails when an adapter returns a document from a workspace other than the Content Context's _Requirements: 10.2_
  - [ ] 13.4 Write the optional-capability cases (`scheduled-publication`, `localization`, `schema-introspection`), `content-provider-contract-suite.ts` with `contentProviderContractCases()` and `contractCasesFor(descriptor)`, and the `cases/index.ts` and `conformance/index.ts` barrels, so an undeclared optional case is never executed and a failure names the capability and the case _Requirements: 6.6, 10.5, 10.6_
  - [ ] 13.5* Write `src/application/conformance/cases/__tests__/suite-coverage.test.ts` — Property 29 (set difference empty in both directions) and Property 30 (a mutant memory adapter returning a foreign-workspace document fails the isolation case), plus the `contract-case-inventory` example case _Requirements: 10.1, 10.2, 10.3_

- [ ] 14. Contract-suite invocation and the public barrel
  - [ ] 14.1 Write `tests/contract/memory-content-provider.contract.test.ts` driving `contractCasesFor(memoryContentProvider.capabilities)` in the repository test task with no credential present, plus `tests/contract/README.md` _Requirements: 7.6, 10.4, 10.5_
  - [ ] 14.2 Write `src/index.ts`, the public barrel naming every public export, and `src/application/index.ts` — no wildcard re-export, and no module under `src/infrastructure/providers/` reachable from either _Requirements: 1.1, 1.2, 1.6_
  - [ ] 14.3* Write `src/__tests__/public-surface.properties.test.ts` — Property 1: identical method names, parameter types and thrown error codes under the memory adapter and a stub adapter, and a barrel module graph excluding `providers/` _Requirements: 1.1, 1.2, 1.6_

- [ ] 15. Checkpoint: ensure all tests pass

- [ ] 16. Vendor Content Provider Adapter
  - [ ] 16.1 Create `src/infrastructure/providers/<vendor>/` — `<vendor>-content-provider.ts`, `<vendor>-client.ts` as the only import of the vendor client, `<vendor>-query.ts` as the only vendor query-language text, `<vendor>-environment-map.ts` mapping all three Content Environment values, `capability-descriptor.ts` and the barrel — and declare the client as an optional peer dependency in the member manifest with its version as a `pnpm-workspace.yaml` catalog entry _Requirements: 1.5, 4.6, 6.2_
  - [ ] 16.2 Write `src/infrastructure/providers/<vendor>/<vendor>-credentials.ts` holding credential key names only, and the adapter's own `AGENTS.md` naming each required credential key, with no value in either file _Requirements: 7.1, 7.2, 7.3_
  - [ ] 16.3 Write `src/infrastructure/providers/<vendor>/<vendor>-rich-text.ts` — convert both ways, return an unrecognised node naming an undefined construct on read, and reject a write naming an unrepresentable construct before any vendor request _Requirements: 13.2, 13.3, 13.4_
  - [ ] 16.4 Write `src/infrastructure/providers/<vendor>/<vendor>-error-map.ts` — translate every vendor failure into a Content Error vocabulary member, and carry an unclassifiable vendor diagnostic as a Content Provider Error with every held credential value replaced by a redaction marker _Requirements: 7.5, 11.1, 11.2_
  - [ ] 16.5* Write `src/infrastructure/providers/<vendor>/__tests__/<vendor>-error-map.test.ts` and `<vendor>-rich-text.properties.test.ts` — Properties 22, 32, 38 and 39, including a vendor diagnostic embedding the credential and a tracked-file scan finding no credential value _Requirements: 7.2, 7.5, 11.1, 11.2_

- [ ] 17. Content Boundary Check
  - [ ] 17.1 Add `checkContentBoundary()` to `tools/scripts/validate-repository.mjs` and call it from the existing run — derive the deny list from `@figentra/content`'s optional `peerDependenciesMeta` entries and the provider directory names, report `CONTENT_VENDOR_IMPORT` and `CONTENT_ADAPTER_SELECTION` naming the file and the specifier or Provider Key, allow the adapter directories plus `tests/contract/**` and `services/**`, and return quietly when the package is absent _Requirements: 1.3, 1.5, 9.4_
  - [ ] 17.2* Extend `tools/scripts/validate-repository.test.mjs` with Property 2 — injected vendor imports and injected Provider Key selections in random members are reported exactly, each naming its file and specifier, and a clean tree reports nothing _Requirements: 1.3, 1.5, 9.4_

- [ ] 18. Checkpoint: ensure all tests pass

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3"] },
    { "id": 2, "tasks": ["1.4", "2.1", "3.2", "3.3"] },
    { "id": 3, "tasks": ["2.2", "3.1"] },
    { "id": 4, "tasks": ["2.3"] },
    { "id": 5, "tasks": ["2.4"] },
    { "id": 6, "tasks": ["2.5", "3.4"] },
    { "id": 7, "tasks": ["3.5", "5.1"] },
    { "id": 8, "tasks": ["5.2"] },
    { "id": 9, "tasks": ["6.1", "6.2", "6.3", "6.4", "7.1", "7.2", "7.3", "7.4"] },
    { "id": 10, "tasks": ["6.5", "7.5", "8.1"] },
    { "id": 11, "tasks": ["8.2", "8.3", "8.4", "9.1"] },
    { "id": 12, "tasks": ["8.5", "9.2"] },
    { "id": 13, "tasks": ["9.3", "11.1", "11.2"] },
    { "id": 14, "tasks": ["11.3", "11.4", "12.1"] },
    { "id": 15, "tasks": ["12.2", "13.1"] },
    { "id": 16, "tasks": ["13.2", "13.3"] },
    { "id": 17, "tasks": ["13.4"] },
    { "id": 18, "tasks": ["13.5", "14.1", "14.2"] },
    { "id": 19, "tasks": ["14.3"] },
    { "id": 20, "tasks": ["16.1"] },
    { "id": 21, "tasks": ["16.2", "16.3", "16.4"] },
    { "id": 22, "tasks": ["16.5"] },
    { "id": 23, "tasks": ["17.1"] },
    { "id": 24, "tasks": ["17.2"] }
  ]
}
```

## Execution Log

| Task | Criteria | Command | Exit | Evidence |
| ---- | -------- | ------- | ---- | -------- |

`Evidence` is the commit sha on success. On a failure row it carries the one-line diagnosis
after `no commit — `, so a twice-failed task is distinguishable from one nobody attempted.

## Notes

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

A `*` marks a task the plan can ship without: unit tests, property-based tests, extra fixtures.
It may sit immediately after the closing bracket or after the task id; this plan uses the second
form throughout. Optional tasks are still real work and still carry a `_Requirements:_` trailer.
**A top-level task is never optional.**

No criterion in this plan is carried by an optional task alone — every one of the 95 appears in at
least one non-optional leaf, so the plan remains traceable if the test tasks are deferred.

### Traceability

Every leaf ends with `_Requirements: <n>.<m>, …_`, numeric references only. The union of the 55
trailers covers all 95 criteria in `requirements.md` — 6 + 8 + 11 + 6 + 8 + 6 + 6 + 9 + 5 + 6 + 7 +
7 + 5 + 5 — with no deferral and no criterion left unowned.

### Checkpoints

Tasks 4, 10, 15 and 18 are Checkpoints. They have no sub-tasks, no `_Requirements:_` trailer and
no entry in the dependency graph.

### The dependency graph records wave membership only

No `files` and no `dependsOn` keys: the skill contract and the template both specify membership
only, `spec-lint` validates nothing else, and `spec-run` reads nothing else. The file paths each
task owns are named in the task title instead, which is what the same-file rule was applied
against. Three constructions worth stating, because nothing re-checks them:

- **Resolution.** Task 1.1 creates the member and its catalog references, so it is alone in wave 0
  — until it lands, `pnpm install` has no manifest to resolve for anything else here. Task 16.1
  adds the vendor client's optional peer dependency and its `pnpm-workspace.yaml` catalog entry in
  one task, so the manifest reference and the catalog entry can never land apart; it is alone in
  wave 20. Task 17.1 adds a rule to `pnpm validate` that applies to every member at once, so it
  sits after every directory it inspects exists — wave 23, alone.
- **Same file.** Every barrel has exactly one writing task: `core/definition/index.ts` → 2.4,
  `core/index.ts` → 3.4, `ports/index.ts` → 5.2, `services/index.ts` → 8.1, `queries/index.ts` →
  8.4, `registry/index.ts` → 9.2, `infrastructure/index.ts` → 11.3, `commands/index.ts` → 12.1,
  `cases/index.ts` and `conformance/index.ts` → 13.4, `src/index.ts` and `application/index.ts` →
  14.2. `package.json` is written by 1.1 and amended by 16.1, twenty waves apart.
- **Dependency direction.** Every task sits strictly above the tasks producing the types it names:
  ports above `core`, guards above ports, façade and commands above guards, adapters above the
  port, the conformance suite above the façade, the contract invocation above both the suite and
  the memory adapter.

### Open questions this plan is exposed to

- **Open Question 2 — which external content management vendor is first — is unanswered and
  commercial.** Task 16 is the only task group blocked by it. Every criterion it carries that can
  be realised without a vendor is also realised elsewhere: the environment mapping (4.6) and the
  capability descriptor (6.2) by the Memory Content Provider in 11.1, and the whole contract suite
  by 13 and 14. `<vendor>` in the task titles is a placeholder the implementing change replaces
  with the chosen name; no task here picks one.
- **Open Question 6 is a requirements defect, recorded rather than planned around.** Criteria 7.4,
  9.2 and 9.3 require a named startup failure, and the Content Error vocabulary in
  `requirements.md`'s Glossary has six members, none of which describes one. Task 1.3 creates
  `content-startup.error.ts` as the design's seventh member, and tasks 9.2 and 9.3 depend on it.
  If the requirements revision rejects that member, those three tasks change shape. This is not a
  deferral of a criterion — all three are covered — it is a vocabulary gap in the upstream
  document that a reviewer should close.
- **Open Question 4 — the Secret Reader is declared and never implemented.** Task 5.2 writes the
  port; no task implements it, and no task sets, reads, prints or writes a credential value.
  Criterion 7.1 is satisfied by the port plus the adapter's use of it (16.2); supplying a value is
  a human's job in the Secret Store, and the first composition root supplies the implementation.
- **ADR-0035's deferral holds.** No task creates a contract registry, an intermediate
  representation, a generator or compiler pipeline, a Kafka-shaped envelope, or a
  `defineContract({ stability })` surface. Definition validation in 2.3 is hand-written against the
  closed Declared Field Type Set for that reason, and the Content Change Event in 3.4 carries a
  plain contract version integer rather than a registry reference.
- **ADR-0010 is enforced.** Every file named above holds one export and is named
  `<kebab-symbol>.<kind>.ts` where a kind applies; every barrel is explicit, with no `export *`. A
  task that produces a two-export file fails `pnpm validate` with a `STRUCT_*` diagnostic.

### What is NOT in this plan

This plan contains coding tasks only. The following are out of scope by rule and appear nowhere
above:

- user acceptance testing, sign-off sessions, stakeholder demos
- deployment, release, environment provisioning, rollout, feature-flag flips
- gathering performance metrics, load testing in a live environment, benchmarking runs
- manual end-to-end runs, manual QA passes, exploratory testing
- training, onboarding, user documentation, runbooks
- business process changes, policy updates, vendor negotiation — including the choice of first
  vendor in Open Question 2, which is a commercial decision and not a task
- marketing, launch communication, pricing

Two `AGENTS.md` files do appear inside coding tasks (1.1 and 16.2). Neither is a documentation
task: the member's `AGENTS.md` is a required repository file for every workspace member, and the
adapter's is what criterion 7.3 requires by name — the credential key names, never a value.
