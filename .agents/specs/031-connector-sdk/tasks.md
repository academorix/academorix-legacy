# Implementation Plan

## Overview

This plan builds `packages/os/connector` (`@stackra/connector`) as `design.md` describes, on top of
`@stackra/pipeline` (spec 032) and `@stackra/http` (spec 033).

**Amendment 1 (2026-09-25, user decision).** Build order is **032 → 033 → 031**. The earlier draft's
change to `@stackra/contracts` (the transport port) and its interim `./fetch` transport are
removed: the port, its token and the fetch driver belong to `@stackra/http`. Nothing had started,
so the plan was renumbered rather than struck through.

**Ordering rationale.**

- **Scaffold first, and only after 032 and 033 land.** The scaffold declares `@stackra/http` and
  `@stackra/pipeline` as `workspace:*` dependencies, so it cannot resolve before those members
  exist (resolution rule, across specs).
- **Leaves before composers.** Leaf primitives (errors, schema, ports, redaction, diagnostics)
  come before declarations. Declarations and authenticators come before the Send pipeline.
  The pipeline comes before the SDK surface, pagination, pool and container provider.
- **Mock Sender before pipeline tests.** The Mock Sender (an `HttpTransport` implementation) and
  the test ports are built before the pipeline's tests need them.
- **Verbs exported last.** The root barrel exports the `define*` verbs only in task 8.6, which
  is gated on the ADR that criterion 16.1 requires (design OQ 1).

**Counts.** 45 leaf tasks, of which 15 are optional (tests). 3 checkpoints. 10 waves (0–9). All
98 acceptance criteria appear in at least one trailer.

## Tasks

- [ ] 1. Member scaffold (after specs 032 and 033 have landed)
  - [ ] 1.1 Scaffold `packages/os/connector` with `pnpm scaffold packages/ts-platform connector --root=packages/os`, then remove the template's example `core` file and test. Set `package.json` exports to `.`, `./testing` and `./node`. Dependencies are `@stackra/http`, `@stackra/pipeline`, `@stackra/contracts` and `@stackra/container` (`workspace:*`) and no npm runtime dependencies; dev dependencies come from the catalog, including `fast-check` (`catalog:quality`), `zod` or `valibot` for schema fixtures if either is catalogued, and otherwise a hand-written Standard Schema fixture. Point `tsdown.config.ts` at the three entries. Set `turbo.jsonc` tags to `tier:lib` and the `manifest.json` archetype to `platform`. Write `README.md`, `AGENTS.md` (the PII table from the design Data Model), `CHANGELOG.md` and `LICENSE`. `src/index.ts` gets a header only. Add a Vitest setup file that replaces the global `fetch` with a throwing stub _Requirements: 16.2, 16.3, 16.4, 17.1_
  - [ ] 1.2 Add an `.oxlintrc.jsonc` override for `packages/os/connector/src/core/**` that forbids `node:*`, `../testing/**` and `../node/**` _Requirements: 16.4_
- [ ] 2. Core primitives
  - [ ] 2.1 Create `src/core/errors/`: one file per class in the design's error hierarchy (`ConnectorError`, `DeclarationError`, `SendError`, `StatusError` with `json()` and a body-free `toJSON()`, the 4xx/5xx subclasses, `RateLimitedError`, `AuthenticationError`, `CredentialUnavailableError`, `StateMismatchError`, `OriginEscapeError`, `TransportError`, `CancelledError`, `ResponseValidationError`, the pagination errors and the testing errors), plus `index.ts` _Requirements: 1.2, 1.3, 2.5, 2.7, 3.7, 4.1, 4.2, 4.3, 4.4, 4.5, 5.3, 6.7, 8.3, 9.6, 9.7, 9.9, 10.4, 10.5, 13.3, 14.2, 14.4_
  - [ ] 2.2 Create `src/core/schema/standard-schema.ts` (inlined Standard Schema v1 types), `infer-output.type.ts` and `decode.ts` (validate, then return the output or issue paths) _Requirements: 2.3, 3.6, 3.7_
  - [ ] 2.3 Create `src/core/ports/clock.interface.ts` (`CLOCK`, `systemClock` with an abortable `sleep`), `random.interface.ts` (`RANDOM`, `systemRandom`) and `fixture-store.interface.ts` (`FIXTURE_STORE`) _Requirements: 5.1, 6.5, 17.6_
  - [ ] 2.4 Create `src/core/redaction/redaction-marker.ts`, `default-sensitive-fields.ts`, `create-redactor.ts` (headers, URL query, JSON paths) and `find-known-values.ts` (raw, base64 and percent-encoded forms) _Requirements: 1.6, 12.3, 14.3, 14.4_
  - [ ] 2.5 Create `src/core/diagnostics/diagnostic-event.type.ts` (four variants, no body field) and `emit.ts` (the builder runs only when a callback exists) _Requirements: 12.1, 12.2, 12.4, 12.5_
  - [ ]* 2.6 Add unit tests in `src/core/errors/__tests__/`: codes, `instanceof` chains, `StatusError.json()` returns the body, and `JSON.stringify(err)` omits it _Requirements: 4.4, 4.5_
  - [ ]* 2.7 Add unit and property tests in `src/core/redaction/__tests__/` (redactor over random names and values) and `src/core/schema/__tests__/` (the decode half of Property 5) _Requirements: 1.6, 3.6, 3.7, 12.3_
- [ ] 3. Connector, Request and Resource declarations
  - [ ] 3.1 Create `src/core/connector/connector-options.interface.ts`, `retry-policy.interface.ts`, `defaults.ts`, `validate-base-url.ts` (absolute; `https` or a loopback host), `define-connector.ts` and `connector-definition.interface.ts` _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_
  - [ ] 3.2 Create `src/core/request/body-kind.type.ts`, `path-params.type.ts` (a template-literal parser), `encode-body.ts`, `request-definition.interface.ts` (including the `CallInput` type) and `define-request.ts` _Requirements: 2.1, 2.2_
  - [ ] 3.3 Create `src/core/request/fill-path.ts`: per-segment encoding, rejecting `.` and `..`, and confining the result to the Connector Origin and base path _Requirements: 2.4, 2.5_
  - [ ] 3.4 Create `src/core/request/define-resource.ts`, which rejects duplicate request names _Requirements: 2.6, 2.7_
  - [ ]* 3.5 Add tests in `src/core/connector/__tests__/`: the Property 1 property test, plus the cases `default-timeout-30s` and `default-single-attempt` (declaration half) _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_
  - [ ]* 3.6 Add tests in `src/core/request/__tests__/`: the Property 2 property test with attack strings, plus the cases `request-definition-shape`, `duplicate-request-name` and the type-level `call-input-types` _Requirements: 2.1, 2.2, 2.4, 2.5, 2.7_
- [ ] 4. Checkpoint: ensure all tests pass
- [ ] 5. Authentication
  - [ ] 5.1 Create `src/core/auth/credential.ts` (the branded `credential(name)`), `secret-source.interface.ts` (`SECRET_SOURCE`) and `authenticator.interface.ts` (`writes`, `refreshable`, `apply`, `forceRefresh`, and an `AuthContext` that records Known Secret Values) _Requirements: 8.2, 8.4_
  - [ ] 5.2 Create `src/core/auth/bearer.authenticator.ts`, `basic.authenticator.ts`, `header.authenticator.ts` and `query.authenticator.ts`. Each resolves its value per Attempt and raises `CredentialUnavailableError` on a missing value _Requirements: 1.6, 8.1, 8.2, 8.3_
  - [ ] 5.3 Create `src/core/oauth/token-set.interface.ts`, `token-store.interface.ts` (`TOKEN_STORE`) and `refresh-gate.ts` (single-flight, 60 s window, save before release, rejection fans out to every waiter) _Requirements: 9.3, 9.4, 9.5, 9.6_
  - [ ] 5.4 Create `src/core/oauth/client-credentials.authenticator.ts`, `authorization-code.authenticator.ts`, `authorization-url.ts` (a 16-byte base64url state) and `exchange-code.ts` (constant-time state check before any Exchange) _Requirements: 9.1, 9.2, 9.8, 9.9_
  - [ ]* 5.5 Add tests in `src/core/auth/__tests__/`: the Property 12 property test, the case `static-authenticators-apply` and the type-level `literal-credential-is-type-error` _Requirements: 8.1, 8.2, 8.3, 8.4_
  - [ ]* 5.6 Add tests in `src/core/oauth/__tests__/`: the Property 13 property test at the Refresh Gate level, the Property 14 property test, and the cases `client-credentials-grant` and `authorization-code-grant-with-refresh` _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.8, 9.9_
- [ ] 6. The Send pipeline
  - [ ] 6.1 Create `src/core/pipeline/send-context.interface.ts`, `send-options.interface.ts`, `decoded-response.interface.ts`, `middleware.type.ts` (Request and Response Middleware as `@stackra/pipeline` stages), `build-middleware-chains.ts` (Connector then Request Definition for requests; Request Definition then Connector for responses) and `merge-values.ts` (the latest of Connector → Request Definition → Send wins) _Requirements: 3.1, 3.2, 3.4_
  - [ ] 6.2 Create `src/core/pipeline/classify.ts`: the status-to-error mapping, `expected` statuses decoded to their schema, and 2xx decoded to the Response Schema _Requirements: 4.1, 4.2, 4.3, 4.6_
  - [ ] 6.3 Create `src/core/pipeline/wait-planner.ts` (retryable set, including only the Failure Kinds `dns`, `connect`, `network` and `timeout`, method/key gate, the `maxAttempts` check before `Retry-After`, full jitter, cap), `idempotency.ts` (`crypto.randomUUID`, a supplied key used verbatim) and `attempt-signal.ts` (caller signal combined with the Send's own attempt timer, which records whether it fired, per design Amendment 3) _Requirements: 5.1, 5.2, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 7.1, 7.2, 7.3_
  - [ ] 6.4 Create `src/core/pipeline/send.ts`: the Send loop per the design pseudocode, running both middleware chains through `@stackra/pipeline`, with the Authenticator plus the `@stackra/http` `HttpTransport` call as the request chain's destination. It covers fill and confine before any Exchange, the key set once, request middleware then auth then transport then response middleware, one forced refresh on 401, Transport Failures recognised with `isTransportFailure()` and an `aborted` failure reclassified as `timeout` when the attempt timer fired, other thrown values rethrown unchanged and never retried, the wait or stop decision, cancellation checks, diagnostics emission, and classify/decode _Requirements: 3.3, 3.5, 5.3, 5.4, 7.4, 9.7, 12.1_
  - [ ]* 6.5 Add property tests in `src/core/pipeline/__tests__/send-shape.property.test.ts` for Properties 3, 4 and 5 through `send` with the Mock Sender _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7_
  - [ ]* 6.6 Add property tests in `src/core/pipeline/__tests__/send-retry.property.test.ts` for Properties 6, 8, 9, 10 and 11, plus the cases `default-retry-after-cap`, `generated-key-is-uuid-v4` and `default-single-attempt` (send half) _Requirements: 1.5, 4.1, 4.2, 4.3, 4.6, 5.1, 5.2, 5.3, 5.4, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 7.1, 7.2, 7.3, 7.4, 17.6_
  - [ ]* 6.7 Add property tests in `src/core/pipeline/__tests__/send-redaction.property.test.ts` for Property 7 end to end and Property 19, plus the 401-after-refresh case of Property 13 _Requirements: 1.6, 4.5, 9.7, 12.1, 12.2, 12.3, 12.4, 12.5_
- [ ] 7. Checkpoint: ensure all tests pass
- [ ] 8. SDK surface, pagination, pool and container provider
  - [ ] 8.1 Create `src/core/request/create-sdk.ts`: `SdkOf` types, methods per Request Definition, and `.iterate` on paginated definitions _Requirements: 2.3, 2.6_
  - [ ] 8.2 Create `src/core/pagination/paginator.interface.ts`, `page-number.paginator.ts`, `cursor.paginator.ts`, `link-header.paginator.ts` and `paginate.ts` (a lazy async generator with a seen set, `maxPages` defaulting to 1000, and no fetch after the consumer returns) _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7_
  - [ ] 8.3 Create `src/core/pool/pool.ts` and `pool-outcome.type.ts`: a fixed worker loop, index-ordered results, captured errors and a default concurrency of 5 _Requirements: 11.1, 11.2, 11.3, 11.4_
  - [ ] 8.4 Create `src/core/connector/connector-provider.ts`: a singleton `defineFactory` under `connector:<name>` that injects `HTTP_TRANSPORT`, `SECRET_SOURCE`, the optional `TOKEN_STORE`, `CLOCK`, `RANDOM` and the optional diagnostic callback, and holds the Refresh Gate per instance _Requirements: 15.1, 15.2, 15.4_
  - [ ] 8.5 Write `src/core/index.ts`, and export every core symbol from `src/index.ts` except `defineConnector`, `defineRequest` and `defineResource` _Requirements: 15.1_
  - [ ] 8.6 Export `defineConnector`, `defineRequest` and `defineResource` from `src/index.ts` only once the ADR is Accepted in `apps/academorix/docs/src/adr/`. The ADR adds `connector` to ADR-0007, names the verbs' family and owner and records the connector/http split _Requirements: 16.1_
  - [ ]* 8.7 Add tests in `src/core/pagination/__tests__/` and `src/core/pool/__tests__/`: the Properties 15 and 16 property tests, plus the cases `three-paginators`, `default-max-pages-1000` and `default-pool-5` _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 11.1, 11.2, 11.3, 11.4_
  - [ ]* 8.8 Add tests in `src/core/connector/__tests__/connector-provider.test.ts`: the cases `connector-is-provider`, `singleton-shares-token-state`, `override-transport-with-mock`, `ports-from-container` and `sdk-exposes-resources`, plus the type-level `decoded-output-type` _Requirements: 2.3, 2.6, 15.1, 15.2, 15.3, 15.4_
- [ ] 9. Testing and node entry points
  - [ ] 9.1 Create `src/testing/match-rule.type.ts`, `mock-response.ts`, `mock-sender.ts` (first matching rule, sequenced replies, failure replies of every spec-033 Failure Kind, delay replies, `StrayRequestError` with a redacted URL, and an Exchange log) and `mock-assertions.ts` _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5_
  - [ ] 9.2 Create `src/testing/fixture.interface.ts`, `record-fixture.ts` (name-based redaction, then a known-value scan that refuses to write), `replay-fixture.ts` (`MissingFixtureError`) and `memory-fixture-store.ts` _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5_
  - [ ] 9.3 Create `src/testing/test-secret-source.ts`, `test-clock.ts` (with `advance`) and `seeded-random.ts`, plus `src/testing/index.ts` exporting everything in `src/testing/` _Requirements: 13.6, 17.6_
  - [ ] 9.4 Create `src/node/fs-fixture-store.ts` and `src/node/index.ts` _Requirements: 14.1_
  - [ ]* 9.5 Add tests in `src/testing/__tests__/`: the Properties 17 and 18 property tests (replay through `send`), plus the cases `missing-fixture-error` and `test-secret-source` _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 14.1, 14.2, 14.3, 14.4, 14.5_
- [ ] 10. Member conformance and the quality gate
  - [ ]* 10.1 Adapt `member-conformance.test.ts`, `entry-point.test.ts`, `doc-contract.test.ts` and `test-placement.test.ts` from `packages/os/container/src/__tests__/` into `packages/os/connector/src/__tests__/`, and add `no-secret-literal.test.ts` (product names, non-example hostnames, credential-shaped literals) plus the ADR-0038 naming check _Requirements: 16.2, 16.3, 16.4, 16.5, 16.6_
  - [ ]* 10.2 Add `src/__tests__/rejection-coverage-index.test.ts`, mapping each rejection and Type Checker criterion to its test, and `src/__tests__/suite-offline-no-secrets.test.ts` _Requirements: 17.1, 17.3, 17.4_
  - [ ]* 10.3 Add `src/core/pipeline/__tests__/pipeline-overhead.test.ts`, asserting p95 below 2 ms over 1,000 Sends against a zero-latency Mock Sender _Requirements: 17.5_
  - [ ] 10.4 Fix every finding `pnpm verify` reports for `@stackra/connector` _Requirements: 17.2_
- [ ] 11. Checkpoint: ensure all tests pass

## Task Dependency Graph

```json
{
  "waves": [
    {
      "id": 0,
      "tasks": ["1.1"]
    },
    {
      "id": 1,
      "tasks": ["1.2", "2.1", "2.2", "2.3", "2.4", "2.5"]
    },
    {
      "id": 2,
      "tasks": ["2.6", "2.7", "3.1", "3.2", "5.1", "6.1", "9.1"]
    },
    {
      "id": 3,
      "tasks": ["3.3", "3.4", "3.5", "5.2", "5.3", "6.2", "9.2"]
    },
    {
      "id": 4,
      "tasks": ["3.6", "5.4", "6.3", "9.3", "9.4"]
    },
    {
      "id": 5,
      "tasks": ["5.5", "5.6", "6.4"]
    },
    {
      "id": 6,
      "tasks": ["6.5", "6.6", "6.7", "8.1", "8.2", "8.3", "8.4", "9.5"]
    },
    {
      "id": 7,
      "tasks": ["8.5", "8.7", "8.8"]
    },
    {
      "id": 8,
      "tasks": ["8.6", "10.1", "10.2", "10.3"]
    },
    {
      "id": 9,
      "tasks": ["10.4"]
    }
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

The file is the single source of truth for progress. Do not track progress
anywhere else, and do not reformat the task lines — the parser regex is exact.

### Optional tasks

A `*` immediately after the closing bracket (`- [ ]* 1.3 …`) marks a task the plan
can ship without: unit tests, property-based tests, extra fixtures, nice-to-haves.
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

### Gated and sequenced tasks

- **Wave 0 needs specs 032 and 033 implemented.** `@stackra/pipeline`, plus at least
  `@stackra/http`'s `HttpTransport` port and token, must exist in the workspace before 1.1.
  Everything after 1.1 imports them.
- **8.6 is gated on the ADR.** Writing the ADR is decision work for `architecture-guardian`, not
  a coding task, so it is not in this plan. Until then, provider packages cannot import the
  verbs from the root barrel.
- **The first real consumer** must decide how Credential values reach `SecretSource` in
  production (design OQ 9, `.agents/rules/secrets.md`). That is not part of this plan.
- **Before `spec-run`**, name a real provider (requirements Assumption 11).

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
