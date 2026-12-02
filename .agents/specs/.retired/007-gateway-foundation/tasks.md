# Implementation Plan

## Overview

This plan builds the four gateways of `design.md` in the order its "Dependency direction"
section dictates: the repository's own gates and templates first, then each product's Encore
application manifest, then the six `packages/os/*` primitives bottom-up (`config`, `logger`,
`events`, then `rate-limit` and `webhooks`, then `http` which depends on `rate-limit`), then each
Gateway as a Paired Package followed by its Runtime Member. Task 1.1 produces something runnable
immediately — `services/figentra/encore.app` is the first file that makes an Encore application
exist at all, since `services/` now holds no member of any kind. The tooling tasks come early
because the later tasks are held to what they check: task 3.2 must precede task 3.4, because
`scaffold --check` cannot run the Validator per member until the Validator accepts one; task 1.3
must precede task 3.4, because a template `turbo.jsonc` carrying an unsubstituted product-tag
token fails `scaffold --check`'s own token detector. Twelve new workspace members are created;
six existing files and six existing members change. The graph has 13 waves.

**Source documents:** `requirements.md`, `design.md` (both in this spec directory)

**Total leaf tasks:** 50 · **Optional leaf tasks:** 16 · **Waves:** 13

## Tasks

- [ ] 1. Product applications and the product boundary axis
  - [ ] 1.1 Create `services/figentra/encore.app` — the Figentra application id, `lang`, and the `global_cors` policy, as the single site where that product's gateway is configured _Requirements: 1.1, 1.2, 1.3, 2.3_
  - [ ] 1.2 Create `services/academorix/encore.app`, and correct `services/README.md`, which still names a deleted root `services/encore.app` as "the one gateway configuration for the whole app" and still tables `figentra/hello-go` and `figentra/hello-py` as existing members _Requirements: 1.1, 1.2, 2.3_
  - [ ] 1.3 Add the `product:figentra` / `product:academorix` deny axis to `turbo.jsonc` `boundaries.tags`, write the matching product tag into the `turbo.jsonc` of all six existing product app members under `apps/academorix/` and `apps/figentra/` (not `apps/academorix/docs`, which is product-neutral), and derive a `PRODUCT_TAG` value in `buildContext` in `tools/scaffold/scaffold.mjs` that every template `turbo.jsonc` whose manifest allows a product artifact root substitutes — empty for `packages/os`, `packages/tooling` and bare `apps` _Requirements: 2.1, 2.2, 2.4_
  - [ ] 1.4 Add `turbo boundaries` to the root `verify` script in `package.json`, so Requirement 2's enforcement runs for a developer and not only in `.gitlab-ci.yml` _Requirements: 2.1_

- [ ] 2. Scaffolding templates that generate a valid member
  - [ ] 2.1 Move `tools/scaffold/templates/services/encore/tests/config.test.ts` to `__tests__/config.test.ts` and change that template `package.json`'s `lint`, `format` and `format:check` globs from `api tests *.ts` to match (ADR-0034) _Requirements: 8.1_
  - [ ] 2.2 Replace the stale `services/encore.app` references in the Encore template's `encore.service.ts` header comment and `AGENTS.md` with `services/<product>/encore.app`, the path ADR-0033 decided _Requirements: 1.2, 8.1_
  - [ ] 2.3 Migrate `tools/scaffold/templates/packages/ts-domain/tests/` to per-layer `__tests__/` directories beside the code each test covers — `src/core/__tests__/record.test.ts`, `src/application/commands/__tests__/register-record.test.ts` and the `infrastructure`/`presentation` placeholders — and narrow that template `package.json`'s `lint`/`format` globs from `src tests` to `src`, so a generated `ts-domain` member does not arrive in violation of ADR-0034 _Requirements: 8.1_

- [ ] 3. Repository gates: catalogs, the Validator and `scaffold --check`
  - [ ] 3.1 Add `fast-check` to `catalog:quality` and `@aws-sdk/client-bedrock-runtime` to `catalog:backend` in `pnpm-workspace.yaml`, so every later member references a version rather than declaring one _Requirements: 8.1_
  - [ ] 3.2 Add a `--member <dir> [--as <workspace-rel-path>]` mode to `tools/scripts/validate-repository.mjs` that runs the per-member checks against a directory outside the repository and skips the root-inventory and ADR-index checks _Requirements: 8.1, 8.3_
  - [x] 3.3 Add the `MISSING_ENCORE_APP`, `SERVICE_WITHOUT_PACKAGE`, `ENCORE_SERVICE_UNDER_APPS` and `PLATFORM_IMPORTS_PRODUCT` checks to `tools/scripts/validate-repository.mjs`, each with a diagnostic naming the missing path or the required tier _Requirements: 1.4, 1.7, 2.2, 3.4_
  - [ ] 3.4 Change `checkAllTemplates` in `tools/scaffold/scaffold.mjs` to run the Validator in `--member` mode for every template-and-root combination rather than `doc-standard.mjs` for `packages/os` only, to exit non-zero naming the kind and the violation text, to keep the `TEMPLATE_JUNK` exclusion, and to report the template and combination counts it actually performed _Requirements: 8.2, 8.3, 8.4, 8.5_
  - [ ] 3.5* Extend `tools/scripts/validate-repository.test.mjs` — run by `pnpm test:tools` — with a violating and a conforming case for each of the four new checks and for `--member`'s skip set, following that suite's existing exported-helper style _Requirements: 1.4, 1.7, 2.2, 3.4, 8.1, 8.3_
  - [ ] 3.6* Add `tools/scaffold/scaffold.test.mjs` asserting Properties 26, 27 and 28 — the generated dot-file set, a non-zero exit naming the kind and the violation text for an injected failure, and reported counts recomputed from the `manifest.json` files — and widen the root `package.json`'s `test:tools` glob so `node --test` finds it _Requirements: 8.2, 8.4, 8.5_

- [ ] 4. Checkpoint: ensure all tests pass

- [ ] 5. Configuration, logging and event definition primitives
  - [ ] 5.1 Scaffold `packages/os/config` from `packages/ts-platform` into `packages/os` and implement `defineConfig` and the deep-merge `resolve` under `src/core/`, one exported symbol per file under ADR-0010's naming with `src/index.ts` naming each re-export, and with no environment, file or clock access _Requirements: 7.1_
  - [ ] 5.2 Scaffold `packages/os/logger` and implement `createLogger`, the `LogSink` port and the `redact` deny-list under `src/core/`, redacting before a record reaches a sink _Requirements: 7.1, 9.4_
  - [ ] 5.3 Scaffold `packages/os/events` and implement `defineEvent`, `EventEnvelope` and the `EventPublisher` port under `src/core/`, importing no transport and exposing no transport subpath _Requirements: 7.1, 7.5_
  - [ ] 5.4* Unit tests in `packages/os/config/src/core/__tests__/` covering complete defaults, left-to-right override precedence, and wholesale array replacement _Requirements: 7.1_
  - [ ] 5.5* Property test for Property 32 in `packages/os/logger/src/core/__tests__/` — no value under a denied key reaches the sink at any nesting depth, including inside arrays and the rendered message _Requirements: 9.4_
  - [ ] 5.6* Tests in `packages/os/events/src/core/__tests__/` covering envelope construction and Property 24 — the transitive import graph of `packages/os/events/src/` contains no transport package _Requirements: 7.5_

- [ ] 6. Rate limiting and signature verification primitives
  - [ ] 6.1 Scaffold `packages/os/rate-limit` with `.` and `./memory` export subpaths and implement `RateLimitPolicy`, the `RateLimitStore` port and the token-bucket `createLimiter` under `src/core/`, short-circuiting the `"none"` policy before the store is touched _Requirements: 5.4, 5.5, 7.1_
  - [ ] 6.2 Implement the in-process `RateLimitStore` adapter in `packages/os/rate-limit/src/memory/`, with `transact` serialised per key, exported through that subpath's own `index.ts` _Requirements: 5.4_
  - [ ] 6.3 Scaffold `packages/os/webhooks` with `.` and `./memory` subpaths and implement `verifySignature`, `SignatureScheme`, the `ReplayStore` port and the error hierarchy under `src/core/` — `node:crypto` imported in the verification module only, length checked before `timingSafeEqual`, and no digest carried on the result _Requirements: 4.2, 4.3, 4.6, 7.1, 7.4_
  - [ ] 6.4 Implement the in-memory `ReplayStore` adapter in `packages/os/webhooks/src/memory/`, where exactly one call per `(providerId, deliveryId)` in the window returns `recorded` _Requirements: 4.4_
  - [ ] 6.5* Property tests in `packages/os/rate-limit/src/core/__tests__/` for Property 14 — a denied decision states a sufficient wait and a request that long later is allowed — and Property 16, an unbounded burst under `{ kind: "none" }` against a store stub that throws if called _Requirements: 5.3, 5.5_
  - [ ] 6.6* Tests in `packages/os/webhooks/src/core/__tests__/` for Properties 10 and 11, the structural assertion CI runs for Property 12 — the comparison is `timingSafeEqual` over equal-length buffers with no `===`, `==` or `localeCompare` applied to a digest — and the p95 verification-latency bound _Requirements: 4.2, 4.3, 4.4, 4.6, 10.3_

- [ ] 7. The HTTP primitive and the single rate-limit middleware
  - [ ] 7.1 Scaffold `packages/os/http` with `.` and `./encore` export subpaths and implement the named status constants, the `ProblemBody` shape, `retryAfterSeconds` and the byte-capped raw-body reader under `src/core/`, none of which imports a runtime _Requirements: 4.1, 5.3, 7.1, 10.2_
  - [ ] 7.2 Implement `createRateLimitMiddleware` in `packages/os/http/src/encore/` — the only `encore.dev` import in `packages/os` — raising `APIError.resourceExhausted` with `Retry-After` when denied and denying on a store rejection _Requirements: 5.1, 5.3, 5.4, 7.2_
  - [ ] 7.3* Unit tests in `packages/os/http/src/core/__tests__/` for the rounded-up retry period, the problem body shape, the 504 and 429 status constants, and the raw-body cap _Requirements: 4.1, 5.3, 10.2_
  - [ ] 7.4* Tests in `packages/os/http/src/encore/__tests__/` for Property 13 — exactly one decision per exposed request, before the handler body — and for the `"none"` policy forwarding without consulting a store _Requirements: 5.1, 5.5_

- [ ] 8. Checkpoint: ensure all tests pass

- [ ] 9. `@figentra/webhook-gateway` — the Paired Package
  - [ ] 9.1 Scaffold `packages/figentra/webhook-gateway` from `packages/ts-domain` into `packages/figentra`, tagged `tier:lib` and `product:figentra`, add `config/webhook-gateway.config.ts` over `@stackra/config`, and define the `webhook.received` event in `src/core/events/` over `@stackra/events` _Requirements: 7.2, 7.3, 7.5_
  - [ ] 9.2 Implement the `Delivery` and `DeliveryOutcome` value objects in `src/core/` and the `WebhookGatewayError` hierarchy with its `logFields` member in `src/core/errors/` _Requirements: 3.1, 9.4_
  - [ ] 9.3 Implement the `ProviderRegistry` and `SecretResolver` ports in `src/application/ports/` and the `acceptWebhook` command in `src/application/commands/` — unknown provider before any HMAC work, verification before any body decode, claim before event construction, no publish of its own _Requirements: 3.1, 3.2, 4.1, 4.2, 4.3, 4.4, 4.5_
  - [ ] 9.4 Implement the SQL `ReplayStore` adapter in `src/infrastructure/persistence/` as `INSERT … ON CONFLICT DO NOTHING` over a narrow runner shape, returning `recorded` on one affected row and `duplicate` on zero _Requirements: 4.4_
  - [ ] 9.5* Property tests in `src/application/commands/__tests__/` for Property 9 with a body proxy that records access, Property 10 over random `(body, secret, presented digest)` triples including correct-prefix digests, and Property 11 over shuffled duplicate multisets _Requirements: 3.1, 3.2, 4.1, 4.2, 4.3, 4.4, 4.5_
  - [ ] 9.6* Tests in `src/core/__tests__/` for the value objects and in `src/infrastructure/persistence/__tests__/` for the SQL replay store's claim semantics under concurrent submission _Requirements: 3.1, 4.4_

- [ ] 10. `@figentra/service-webhook-gateway` — the Runtime Member
  - [ ] 10.1 Scaffold `services/figentra/webhook-gateway` from `services/encore`, tagged `tier:service` and `product:figentra`, with `config.ts` over `@stackra/config` and an `AGENTS.md` credential table listing the signing-secret key names and no value _Requirements: 1.6, 3.3, 9.1, 9.2, 9.3_
  - [ ] 10.2 Declare one literal Encore primitive per file — `db.ts`, `events.ts`, `secrets.ts` — and write `migrations/1_create_webhook_delivery.up.sql` with the composite primary key and the `received_at` index _Requirements: 4.4, 4.5, 9.1_
  - [ ] 10.3 Implement `composition.ts` and the `api.raw` receive endpoint in `api/receive.ts`, registering `createRateLimitMiddleware` in `encore.service.ts` and translating each `acceptWebhook` result kind to a status, publishing exactly once on `accepted` and logging a rejection through the redacting logger _Requirements: 1.3, 3.3, 4.1, 4.5, 5.1, 7.2, 9.4_
  - [ ] 10.4* Endpoint tests in `api/__tests__/receive.test.ts` — 401 and zero events on an absent or mismatched signature, 200 and zero events on a replay, one event on acceptance, and that no top-level statement of the member branches on a signature, a replay or a budget _Requirements: 3.3, 4.2, 4.3, 4.4, 4.5_
  - [ ] 10.5* Gateway-path tests in `api/__tests__/gateway-overhead.test.ts` — the p95 overhead bound over a fixed-latency stub service measured excluding the stub's own time, and Property 33's 504 when the service behind the gateway never answers _Requirements: 10.1, 10.2_

- [ ] 11. Checkpoint: ensure all tests pass

- [ ] 12. `@figentra/ai-gateway` — the Paired Package
  - [ ] 12.1 Scaffold `packages/figentra/ai-gateway` from `packages/ts-domain` into `packages/figentra`, tagged `tier:lib` and `product:figentra`, add `config/ai-gateway.config.ts` over `@stackra/config`, and define `ProviderId`, `ProviderOutcome`, `AttemptChain` and `UsageRecord` in `src/core/` _Requirements: 6.4, 7.2, 7.3_
  - [ ] 12.2 Implement the `Budget`, `Period` and integer spend arithmetic in `src/core/` and the `AiGatewayError` hierarchy in `src/core/errors/`, with no stored balance anywhere _Requirements: 6.3_
  - [ ] 12.3 Implement the `ModelProvider`, `UsageLedger` and `Clock` ports in `src/application/ports/` and `forwardModelRequest` in `src/application/commands/` — budget before rate limit, one abort signal per attempt, one usage append per forwarded attempt, chain advancing on retryable and timeout outcomes and stopping on fatal _Requirements: 3.1, 3.2, 5.2, 6.1, 6.2, 6.3, 6.4, 6.5_
  - [ ] 12.4 Implement the Bedrock `ModelProvider` adapter in `src/infrastructure/providers/` — the only AWS import in the package, honouring the abort signal and reading credentials from the ambient role — and the SQL `UsageLedger` in `src/infrastructure/persistence/`, whose `spentInPeriod` sums rather than reads a column _Requirements: 6.4, 6.5, 9.1_
  - [ ] 12.5* Property tests in `src/application/commands/__tests__/` for Properties 17, 18, 19, 20 and 21 — prefix invocation, a chain that omits and invents nothing, zero invocations past the budget crossing, one record per invocation, and a timed-out attempt classified retryable _Requirements: 5.2, 6.1, 6.2, 6.3, 6.4, 6.5_
  - [ ] 12.6* Tests in `src/core/__tests__/` for the budget period arithmetic and in `src/infrastructure/**/__tests__/` for the Bedrock adapter's abort handling and the ledger's recomputed sum _Requirements: 3.1, 6.3, 6.4_

- [ ] 13. `@figentra/service-ai-gateway` — the Runtime Member
  - [ ] 13.1 Scaffold `services/figentra/ai-gateway` from `services/encore`, tagged `tier:service` and `product:figentra`, with `config.ts` over `@stackra/config` and an `AGENTS.md` credential table stating explicitly that the member holds no named secret and reaches AWS through the ambient IAM role _Requirements: 1.5, 3.3, 9.1, 9.2, 9.3_
  - [ ] 13.2 Declare `db.ts` and write `migrations/1_create_ai_usage.up.sql` with the `period_key` and `request_id` indexes and `cost_micros` as an integer column _Requirements: 6.4_
  - [ ] 13.3 Implement `composition.ts` and the `api({ expose: false })` complete endpoint in `api/complete.ts`, delegating to `forwardModelRequest` and translating each result kind to 200, 429 or 502 with the attempted providers _Requirements: 3.3, 5.2, 6.2, 6.3, 7.2, 9.4_
  - [ ] 13.4* Endpoint tests in `api/__tests__/complete.test.ts` — 429 on an exhausted budget with no provider invoked, 502 naming every provider attempted, 200 on a successful fallback, and that the endpoint is not externally exposed _Requirements: 3.3, 6.1, 6.2, 6.3_

- [ ] 14. Checkpoint: ensure all tests pass

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "2.1", "2.2", "2.3", "3.1", "3.2"] },
    { "id": 1, "tasks": ["1.4", "3.3", "3.4", "5.1", "5.2", "5.3", "6.1", "6.3"] },
    { "id": 2, "tasks": ["3.5", "3.6", "5.4", "5.5", "5.6", "6.2", "6.4"] },
    { "id": 3, "tasks": ["6.5", "6.6", "7.1"] },
    { "id": 4, "tasks": ["7.2", "7.3"] },
    { "id": 5, "tasks": ["7.4", "9.1", "12.1"] },
    { "id": 6, "tasks": ["9.2", "9.4", "12.2"] },
    { "id": 7, "tasks": ["9.3", "12.3"] },
    { "id": 8, "tasks": ["9.5", "9.6", "10.1", "12.4"] },
    { "id": 9, "tasks": ["10.2", "12.5", "12.6", "13.1"] },
    { "id": 10, "tasks": ["10.3", "13.2"] },
    { "id": 11, "tasks": ["10.4", "10.5", "13.3"] },
    { "id": 12, "tasks": ["13.4"] }
  ]
}
```

## Execution Log

| Task | Criteria           | Command                                                     | Exit | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---- | ------------------ | ----------------------------------------------------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3.3  | 1.4, 1.7, 2.2, 3.4 | node tools/scripts/validate-repository.mjs; pnpm test:tools | 0    | e81877f (on 70fa696) — implemented by a concurrent session; **verified here against the file, not against its report.** All four codes present: `MISSING_ENCORE_APP`, `SERVICE_WITHOUT_PACKAGE`, `ENCORE_SERVICE_UNDER_APPS`, `PLATFORM_IMPORTS_PRODUCT`. Each diagnostic interpolates a real path or name (`${dir}`, `${product}`, `${name}`, `${field}`) rather than a fixed string, which is what the task's "naming the missing path or the required tier" requires. Validator exits 0; `pnpm test:tools` 37/37, up from 33. **Why this stayed `[ ]` through an earlier request to close it:** 70fa696 alone added one of the four, and its `MISSING_ENCORE_APP` was narrower than criterion 1.4's predicate — it keyed on `encore.service.ts` declarers rather than on any service member. `spec-run` skips `[x]` on resume without re-verifying, so closing it then would have meant the other three were never written. `PLATFORM_IMPORTS_PRODUCT` uses a scope-based predicate — a `workspace:` dependency of a `packages/os/*` member whose name is not `@stackra/*` — so no product list needs maintaining and a new product cannot slip past it. |

`Evidence` is the commit sha on success. On a failure row it carries the one-line diagnosis
after `no commit — `, so a twice-failed task is distinguishable from one nobody attempted.

## Notes

### What this spec builds now: two empty applications, not one adoption

`services/academorix/academy`, `packages/academorix/academy`, `packages/figentra/hello-ts`,
`services/figentra/hello-go`, `services/figentra/hello-py` and `services/figentra/test-service`
were deleted by the repository owner in commit `9bb9a6f`. `services/` now contains `README.md`
and two empty product directories, and **no Encore service exists anywhere in this repository**.

That changes what tasks 1.1 and 1.2 deliver. They are still right under ADR-0033 — one
`encore.app` per product, Encore's own gateway _is_ the API Gateway — but they now **declare two
applications with no service members inside them**, where before task 1.2 adopted a live service
that had no application. The first service to live inside one is created by task 10.1.

Three consequences, recorded rather than assumed:

- **`MISSING_ENCORE_APP` no longer reddens `pnpm validate` on arrival.** Property 1 quantifies
  over `services/<product>/` directories holding _at least one workspace member_; there are none,
  so the check is vacuously satisfied the moment it lands. The previous plan's one
  "cannot be relaxed" ordering — manifests before task 3.3 — is no longer forced by a red gate.
  Task 3.3 still sits above task 3.2 in the graph, but now for the same-file reason every other
  pair has, and tasks 1.1/1.2 remain in wave 0 because tasks 10.1 and 13.1 create members inside
  the Figentra application and `SERVICE_WITHOUT_PACKAGE` plus `MISSING_ENCORE_APP` both bite then.
- **`services/academorix/encore.app` is created ahead of its first service.** Criterion 1.1 asks
  for one manifest per product and ADR-0033 names both paths explicitly; Academorix has four app
  members that will need an entry point. If the owner would rather no Academorix manifest exist
  until that product has a service, task 1.2's first half is what to drop — its second half, the
  `services/README.md` correction, stands either way.
- **Nothing in this plan restores the deleted members or the deleted root `services/encore.app`.**
  ADR-0033 lists "keep a single root `services/encore.app`" among the alternatives it rejected. No
  task creates that file, restores its `REQUIRED_ROOT_FILES` entry, or removes any other entry.

### What changed in this plan because the tree changed

| Task | Change                                                                                         | The file that no longer exists                                                                                                                                      |
| ---- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.2  | Rewritten: creates the manifest and corrects `services/README.md` only                         | `services/academorix/academy/encore.service.ts`, `services/academorix/academy/AGENTS.md`                                                                            |
| 1.3  | Names `tools/scaffold/scaffold.mjs`, not `tools/scripts/tag-members.mjs`                       | — `tag-members.mjs` exists but cuts git release tags for Go/Python members (ADR-0003); it has never written a `turbo.jsonc` tag, and `design.md` §12 never named it |
| 2.4  | **Dropped.** Its subject was a generated defect in a member that is gone                       | `services/academorix/academy/tests/config.test.ts`                                                                                                                  |
| 3.5  | **New.** `tools/scripts/validate-repository.test.mjs` now exists and runs as `pnpm test:tools` | —                                                                                                                                                                   |
| 3.6  | **New.** Properties 26–28 had no test because `tools/` had no harness; it now has one          | —                                                                                                                                                                   |

Task id `2.4` is retired, not reused: a later reference to "2.4" must resolve to nothing rather
than to different work. Every other id keeps its meaning and its number.

Every other `files` entry in the previous graph was checked against the tree and still exists:
`turbo.jsonc`, root `package.json`, `pnpm-workspace.yaml`, `services/README.md`,
`tools/scripts/validate-repository.mjs`, `tools/scaffold/scaffold.mjs`,
`tools/scaffold/templates/services/encore/{tests/config.test.ts,package.json,encore.service.ts,AGENTS.md,turbo.jsonc}`
and `tools/scaffold/templates/packages/ts-domain/tests/`.

### Two repository decisions this plan follows that `design.md` predates

`design.md` was written before ADR-0036 and before the `packages/ts-platform` template existed
(commits `0b1bddc` and `9f694c8`, both later the same afternoon). Where the two disagree, the plan
follows the accepted ADR and the template that generates a conformant member, because that is what
a reviewer and `pnpm validate` will hold the code to:

- **Template kind.** `design.md` calls each `packages/os/*` member a flat `ts-lib`. ADR-0036 makes
  **platform** a binding archetype whose shape is `core/` plus ecosystem entry points, and
  `packages/ts-platform` is its template with `packages/os` as its default artifact root. Tasks
  5.1–5.3, 6.1, 6.3 and 7.1 scaffold from `packages/ts-platform` and place implementation under
  `src/core/`, keeping `./memory` and `./encore` as ecosystem subpaths — the shape `@stackra/testing`
  already has and ADR-0036 calls conformant.
- **File naming.** `design.md`'s folder listings put several exported symbols in one file
  (`src/logger.ts`, `src/policy.ts`, `src/store.ts`). ADR-0010 rules 2–4 require one exported symbol
  per file, named `<kebab-symbol>.<kind>.ts`, with barrels naming each re-export. The tasks name
  principal symbols rather than fabricating a filename for each; the executor derives the names from
  ADR-0010. The `STRUCT_*` checks in `tools/scripts/validate-repository.mjs` enforce this for
  `packages/os/{contracts,metadata,testing}` only today, so a new member is not gated on it — which
  is a reason to write it right, not a licence to write it wrong.

### `design.md` is stale in four places — reported, not edited

A design that describes a member which no longer exists is a defect for its author.

1. **Component 1 and the Architecture mermaid graph.** "fixes the live defect ADR-0033 names:
   academy is an Encore service with no application" and the edge
   `AGW --> ACD["services/academorix/academy"]` both name a deleted member.
2. **Research summary, bullet 1.** "`services/figentra/test-service` exists and is a fourth
   service member" — it does not; there are now zero service members.
3. **Research summary and Component 12.** The premise that a member scaffolded into `packages/os`
   fails `pnpm validate` on arrival (16 violations for `ts-lib`, 56 for `ts-domain`) no longer
   holds: `scaffold --check` step 6 runs `doc-standard.mjs` against every `packages/os` generation
   and `pnpm verify` is green. The real remaining gap is the one tasks 3.2 and 3.4 close — the
   check runs `doc-standard.mjs` rather than the full Validator, and only for `packages/os` roots.
4. **The platform-package shape**, per the section above.

### Blocking Open Questions this plan assumes an answer to

`design.md` marks three Open Questions blocking. The plan proceeds on the design's own stated
assumption for each; if an owner resolves one differently, the named tasks change.

- **Q2 — criterion 5.1's subject.** Encore 1.58's `Gateway` accepts only an `authHandler`, so the
  API Gateway cannot itself apply a rate limit. Task 7.2 builds one middleware and tasks 10.3 and
  13.3 register it per service with `target: { expose: true }`. An exposed service that does not
  register it is unlimited, and no task in this plan detects that.
- **Q6 — the `ts-domain` template's root `tests/` tree.** Task 2.3 migrates it, on the design's
  reading that criterion 8.1 makes "valid on arrival" this spec's problem and ADR-0034 is part of
  valid. Nothing checks for a root `tests/` directory today; this plan adds no such check. Note
  that the `ts-lib` and `ts-platform` templates ship **co-located** `*.test.ts` files rather than a
  root `tests/` tree — also outside ADR-0034 — and `design.md` names neither, so no task in this
  plan touches them.
- **Q8 — criteria 7.2 and 3.3 conflict literally.** `@stackra/webhooks` and `@stackra/rate-limit`
  are imported by the Paired Package, not by the service member the Glossary calls a Gateway.
  Tasks 9.1, 9.3, 12.1 and 12.3 are written on the "Gateway's member pair" reading.

### Deliberately not planned as tasks

- **`.agents/rules/secrets.md`'s update (Q11).** A rules-document change owned by
  `docs-governance`, and documentation is excluded from a coding plan by rule. The code side of
  Requirement 9 is tasks 10.1, 10.2, 13.1 and 13.3; the credential _key names_ are recorded in
  each member's own `AGENTS.md` as part of creating that member.
- **Setting the webhook signing secret's value.** A human action on a credential, never an agent
  task and never a file in this repository.
- **Running the p95 benchmarks for numbers.** Task 10.5 writes a benchmark that asserts a bound;
  executing it on a dedicated environment to collect latency figures is metric gathering, which is
  excluded. `design.md` already states CI asserts only that the benchmark exists and executes.
- **Deploying either Encore application.** Out of scope by rule and by `requirements.md`.
- **Restoring any deleted member.** The deletion was the owner's, and re-creating `hello-go`,
  `hello-py` or `academy` to give a check something to fire on would be making a gate pass by
  editing what it checks, backwards.

### Criterion coverage

All 48 criteria in `requirements.md` appear in at least one `_Requirements:_` trailer. Nothing is
deferred and nothing is dropped. Requirement counts: 7 + 4 + 4 + 6 + 5 + 5 + 5 + 5 + 4 + 3 = 48;
the union of the 50 leaf trailers is the same 48 references.

### Correctness Property coverage

Each of the 33 Properties in `design.md` is exercised by at least one task:

P1 → 1.1, 1.2, 3.3, 3.5 · P2 → 1.1, 1.2, 2.2 · P3 → 1.1, 10.3 · P4 → 3.3, 3.5 ·
P5 → 1.3, 1.4 · P6 → 1.3, 3.3, 3.5 · P7 → 9.3, 9.5, 12.3, 12.5 · P8 → 3.3, 3.5, 10.3, 13.3 ·
P9 → 9.3, 9.5 · P10 → 6.3, 6.6, 9.5 · P11 → 6.4, 9.4, 9.5, 10.4 · P12 → 6.3, 6.6 ·
P13 → 7.2, 7.4, 12.3 · P14 → 6.5, 7.3 · P15 → 6.1, 7.2 · P16 → 6.5, 7.4 · P17 → 12.3, 12.5 ·
P18 → 12.3, 12.5 · P19 → 12.2, 12.5 · P20 → 12.3, 12.5, 12.6 · P21 → 12.3, 12.5 ·
P22 → 9.1, 10.3, 12.1, 13.3 · P23 → 6.3 · P24 → 5.3, 5.6 · P25 → 3.2, 3.4, 3.5, 3.6 ·
P26 → 3.4, 3.6 · P27 → 3.4, 3.6 · P28 → 3.4, 3.6 · P29 → 10.2, 13.1 · P30 → 10.1, 13.1 ·
P31 → 10.1, 13.1 · P32 → 5.2, 5.5 · P33 → 7.1, 10.5

Property 12's timing measurement runs locally and nightly per `design.md`; task 6.6 writes the
structural assertion CI runs in its place.

### Criterion 8.2 is already satisfied

`tools/scaffold/scaffold.mjs` defines `TEMPLATE_JUNK`, `copyTemplate` skips it, `checkAllTemplates`
step 5 fails if a template still carries one, and no template carries a `.DS_Store` today —
`requirements.md`'s Discovery is stale on this point, as `design.md` records. Tasks 3.4 and 3.6
preserve and assert that exclusion; no task recreates behaviour that already exists.

### Checkbox states

| Marker | Meaning                                               | Who sets it                                                   |
| ------ | ----------------------------------------------------- | ------------------------------------------------------------- |
| `[ ]`  | Not started                                           | initial state, written by `spec-tasks`                        |
| `[~]`  | Queued — selected for the current wave, not yet begun | the orchestrator (`spec-run`), before dispatching the wave    |
| `[-]`  | In progress                                           | the executing agent, on starting the task                     |
| `[x]`  | Completed                                             | the executing agent, after the task's own verification passes |

No task in this plan has been started: every task carried `[ ]` in the previous revision and every
task carries `[ ]` here, so nothing was reset. The file is the single source of truth for progress.
Do not track progress anywhere else, and do not reformat the task lines — the parser is exact.

### Optional tasks

A `*` marks a task the plan can ship without: unit tests, property-based tests, extra fixtures.
It may sit immediately after the closing bracket (`- [ ]* 1.3 …`) or after the task id
(`- [ ] 1.3* …`); the parser accepts both and treats them identically. Every example in this file
uses the second form.

Optional tasks are still real work and still carry a `_Requirements:_` trailer. No top-level task
is optional.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, referring to numbered acceptance criteria
in `requirements.md`. Numeric references only. The union of every leaf trailer covers every
criterion in `requirements.md`.

### Checkpoints

Tasks 4, 8, 11 and 14 are checkpoints. They have no sub-tasks, no `_Requirements:_` trailer, and
no entry in the dependency graph. Task 8 sits where it does deliberately: every platform primitive
exists by then, and both Paired Packages are built against them.

### What is NOT in this plan

This plan contains coding tasks only — writing, modifying, and testing code in this repository.
The following are out of scope by rule and never appear as tasks:

- user acceptance testing, sign-off sessions, stakeholder demos
- deployment, release, environment provisioning, rollout, feature-flag flips
- gathering performance metrics, load testing in a live environment, benchmarking runs
- manual end-to-end runs, manual QA passes, exploratory testing
- training, onboarding, writing user documentation or runbooks
- business process changes, policy updates, vendor negotiation
- marketing, launch communication, pricing
