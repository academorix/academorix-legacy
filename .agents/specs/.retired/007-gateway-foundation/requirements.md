# Requirements Document

## Intake

**Problem:** Nothing in this repository terminates external traffic. Every product surface
that needs to accept a request from outside — a browser, a mobile app, a payment provider's
webhook, a model provider's response — has nowhere to arrive. The first member built to fill
that gap will either implement request handling, rate limiting and signature verification
inline, or reach across a product boundary to borrow them, and both become permanent.

**Risk class:** critical — webhook signature verification decides whether a forged request is
accepted as genuine; the AI Gateway holds provider credentials; rate limiting is an abuse
control; and all four gateways are externally visible contracts. Any one of those places this
above `standard` on its own.

**Lifecycle path:** Full spec, both review gates. No shortcut for size: three of the four
gateways are small in code and none is small in consequence, and a signature check that is
wrong is wrong silently until someone exploits it.

## Discovery

**Current behaviour:** No gateway of any kind exists. `services/` contains three members —
`figentra/hello-go`, `figentra/hello-py` and `academorix/academy` — none of which accepts
external traffic; `academy` is a freshly scaffolded Encore service whose only endpoint is
`api/status.ts`. `packages/os/` contains three of the thirty-seven members ADR-0007 defines:
`contracts`, `metadata` and `testing`. None of `config`, `http`, `logger`, `rate-limit`,
`webhooks` or `events` exists, so there is no shared implementation of request handling,
structured logging, rate limiting, signature verification or event publication for a gateway
to use.

Two facts about the current tooling bear directly on this work:

- A member scaffolded into `packages/os/` **fails `pnpm validate` on arrival** — 16 violations
  for `packages/ts-lib`, 56 for `packages/ts-domain`. The templates carry no ADR-0011 contract
  blocks and no TSDoc on exports, and `doc-standard.mjs` enforces both, scoped to
  `packages/os/**`. `pnpm scaffold:check` does not catch this because it generates into a
  temporary directory that `validate` never inspects. Six new platform packages each hit this.
- Every template directory contains a `.DS_Store` file, which the scaffolder copies into every
  generated member. It is gitignored, which is why it has never been noticed: the file is
  created in each new member, never committed, and never reported.

**Repository topology:** Four new service members under `services/academorix/` and
`services/figentra/`, six new platform members under `packages/os/`, and — depending on the
open question in Assumption 1 — up to four new package members under
`packages/<product>/`. No existing member's source changes; `pnpm-workspace.yaml` needs no new
glob, because `packages/*/*` and `services/*/*` already match.

**Dependencies:** `@stackra/contracts` and `@stackra/testing` exist and are consumable.
`@stackra/metadata` exists. The Encore service template (`templates/services/encore`) produces
`encore.service.ts`, `config.ts`, `api/status.ts` and a config test. Catalog entries pinned
today and relevant here: `typescript 7.0.2`, `vitest 5.0.1`, `oxlint 1.85.0`, `turbo 2.11.3`.
No HTTP framework, no rate-limiting library, no cryptographic library and no message transport
is pinned in any catalog — every one of those is a choice this spec defers to `design.md`.

**Ownership:** `architecture-guardian` owns the tier and pairing questions, and is the blocking
owner for Assumption 1. `package-steward` owns the shape and export surface of the six platform
packages. `release-operations` owns anything that reaches CI. `dependency-steward` owns the new
catalog entries the design will require. `test-engineer` owns what a green suite proves for the
signature-verification requirement, which is the one where a passing test is easiest to write
and least meaningful.

**Constraints:** Already decided, not open here — ADR-0004 (package internal structure),
ADR-0007 (the platform family and its per-consumer scaffolding rule), ADR-0011 (documentation
and source comment standard, enforced on `packages/os/**`), ADR-0021 (tier dependency
direction), ADR-0024 (package taxonomy), ADR-0025 (architecture principles), ADR-0031 (service
and package pairing), `.agents/rules/module-boundary.md`, `.agents/rules/versions.md`,
`.agents/rules/secrets.md`, `.agents/rules/task-vocabulary.md`.

**Sources:**

| Source                                                             | What it established                                                                                                                  |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `turbo.jsonc` `boundaries.tags`                                    | `tier:app` denies `tier:service`; `tier:lib` denies `tier:service` and `tier:app`                                                    |
| `find services -maxdepth 3 -name package.json`                     | The only service members are `figentra/hello-go`, `figentra/hello-py`, `academorix/academy`                                          |
| `packages/os/*/package.json`                                       | `contracts`, `metadata`, `testing` exist; `testing` exports `.`, `./preset`, `./react`, `./native`, `./orm`                          |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                      | The 37-member list, the wave grouping, and the rule that a wave is scaffolded when it has a consumer                                 |
| `apps/academorix/docs/src/adr/0031-service-package-pairing.md`                | Every service pairs with a package; a service with no package is a finding; the service holds wiring                                 |
| `tools/scripts/doc-standard.mjs` header                            | ADR-0011 enforcement is scoped to `packages/os/**` and widening it is one constant                                                   |
| `node tools/scripts/validate-repository.mjs` on a generated member | 16 violations for a fresh `ts-lib` in `packages/os`, 56 for `ts-domain`, 0 at a product root                                         |
| `find tools/scaffold/templates -name .DS_Store`                    | 21 template directories carry `.DS_Store`; it is copied into every generated member                                                  |
| `git check-ignore -v tools/scaffold/templates/.DS_Store`           | `.DS_Store` is gitignored, which is why the leak has never surfaced                                                                  |
| `find tools/scaffold/templates/services/encore -type f`            | What the Encore service template produces today                                                                                      |
| `pnpm-workspace.yaml`                                              | `packages/*/*` and `services/*/*` globs already match the new members; no catalog entry for HTTP, rate limiting, crypto or transport |

## Introduction

This repository has tiers, a pairing rule, a platform family and enforcement for all three —
and no member that anything outside the repository can talk to. Adding the first one is
therefore not only a feature: it is the moment several recorded decisions meet a member type
none of them was written against.

Three service members are in scope, and one thing that is deliberately not a member. Each
product gets its own Encore application, and **Encore's own gateway is the API gateway** — it
is configuration, not a service anyone writes. Putting a gateway member in front of it would be
a second gateway in the request path, which buys nothing and doubles the places routing and
authentication are decided. The two service members that do exist are Figentra-only: an AI
Gateway mediating calls to the model provider, and a Webhook Gateway receiving provider
requests and turning the verified ones into events.

One Encore application per product, rather than one shared application, is a **reversal of a
standing decision** and is recorded as such: it must be captured in an ADR before
implementation, not discovered in a diff. The reason for the reversal is runtime isolation —
two products sharing one gateway share one authentication handler, one cross-origin policy and
one deployment, so a change made for one product is a change made to both.

Six platform packages are in scope because these members need them, and for no other reason: a
package with no named consumer is the empty architectural scaffolding ADR-0004 forbids.

Once this ships, a product has a defined external entry point, a forged webhook is rejected
rather than processed, an abusive caller is throttled by an implementation that exists once
rather than three times, and a model-provider outage degrades rather than fails.

**Users:** an **External Caller** (a browser, mobile app, or third-party system); a **Provider**
(an external service that sends webhooks or serves model requests); a **Service Author**
building a member behind a gateway; a **Reviewer** checking that a gateway's logic is testable;
the **agent running `spec-implement`**, which scaffolds and implements each member.

**Business outcome:** Each product gains a single, reviewable place where external traffic
arrives, is authenticated, throttled and verified — instead of those four concerns being
re-implemented, differently, in each service that happens to be exposed first.

**In scope:** gateway placement and tier; per-product isolation; the location of gateway logic
relative to its runtime; webhook signature verification and replay rejection; rate limiting;
AI provider fallback and budget enforcement; the six platform packages named above; and the
scaffolding correctness gap that all six would otherwise hit.

**Out of scope:**

- `packages/os/auth` and `packages/os/identity` — authentication and identity are a larger
  decision than a gateway forces, and a stub built to unblock this spec would be the thing
  everything else is then built against.
- The choice of HTTP framework, rate-limiting algorithm implementation, cryptographic library
  and event transport — these are `design.md`'s to make; naming one in a criterion would be a
  solution in a requirement.
- The remaining 28 members of ADR-0007 — none has a consumer in this spec.
- Any product domain logic, and anything tenancy-related — this repository carries neither.
- Outbound webhook delivery to customers — a different problem with different requirements
  (delivery guarantees, endpoint lifecycle, replay), served by a dedicated product rather than
  by this spec's members. Folding it in would make one spec answer two unrelated questions.
- A request-path edge worker in front of either gateway — the callers of the AI Gateway are
  this repository's own services, for which edge proximity does nothing, and an edge worker
  would become a second home for provider credentials that the runtime otherwise never needs.
- Deployment topology, DNS and TLS termination — infrastructure, not a member's behaviour.

**Measurable success:** Criterion 8.1 is the measure: every member created by this spec passes
`pnpm validate` and `pnpm verify` with no manual edit after scaffolding. Secondarily, criterion
4.2 — a request bearing an invalid signature is rejected, demonstrated by a test that fails when
the verification step is removed.

## Glossary

| Term               | Definition                                                                                                                                                                       |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API Gateway        | The request-routing and authentication surface an Encore application exposes. It is configuration within an Encore application, not a separate member. One exists per product.   |
| Encore Application | The deployable unit declared by a product's Encore application manifest, containing that product's service members and exposing its API Gateway.                                 |
| AI Gateway         | A Figentra-only service member that accepts model requests from Figentra services and forwards each to an external model provider.                                               |
| Webhook Gateway    | A Figentra-only service member that accepts unsolicited requests from external providers, verifies their authenticity, and publishes an event for each verified request.         |
| Gateway            | Any of the API Gateway, the AI Gateway, or the Webhook Gateway, where a statement applies to all of them.                                                                        |
| Gateway Logic      | The decision-making a Gateway performs that does not require a running server: route selection, signature verification, replay detection, budget accounting, provider selection. |
| Platform Package   | A member under `packages/os/`, scoped `@stackra`, carrying a capability with no product meaning.                                                                                 |
| Product Tree       | The set of directories belonging to one product: `packages/<product>/`, `services/<product>/`, `apps/<product>/`.                                                                |
| Boundary Check     | The Turborepo `boundaries` evaluation that rejects a dependency crossing a tier in a forbidden direction.                                                                        |
| Validator          | `tools/scripts/validate-repository.mjs`, the repository structure check run by `pnpm validate`.                                                                                  |
| Scaffolder         | `tools/scaffold/scaffold.mjs`, the member generator run by `pnpm scaffold`.                                                                                                      |
| External Caller    | A browser, mobile application, or third-party system originating a request from outside this repository.                                                                         |
| Provider           | An external service this repository calls or receives requests from — a model provider for the AI Gateway, a webhook sender for the Webhook Gateway.                             |
| Signature          | A value accompanying a Provider request that authenticates the request as originating from that Provider.                                                                        |
| Replay Window      | The bounded period within which a Provider request bearing a previously seen unique identifier is treated as a duplicate rather than a new request.                              |
| Budget             | A bound on the cost or volume of requests the AI Gateway forwards to a Provider within a stated period.                                                                          |

## Requirements

### Requirement 1: Each product has its own Encore application and gateway

**User Story:** As a Service Author, I want my product to own its runtime entry point, so that
another product's gateway configuration cannot change how my product's requests are
authenticated or routed.

#### Acceptance Criteria

1. THE repository SHALL contain one Encore application manifest per product, located at the
   root of that product's service directory.
2. THE Encore application manifest SHALL be the only place its product's gateway and
   cross-origin policy are configured.
3. WHEN a service member declares an endpoint, THE Encore application of that member's product
   SHALL expose the endpoint through that product's own gateway.
4. IF a service member exists in a product whose Encore application manifest is absent, THEN THE
   Validator SHALL reject the member with a diagnostic naming the missing manifest.
5. THE AI Gateway SHALL declare exactly one tier tag, and that tag SHALL be `tier:service`.
6. THE Webhook Gateway SHALL declare exactly one tier tag, and that tag SHALL be `tier:service`.
7. IF a Gateway is placed under `apps/`, THEN THE Validator SHALL reject the member with a
   diagnostic naming the required tier.

### Requirement 2: Products do not reach across product boundaries

**User Story:** As a Reviewer, I want each product's runtime confined to its own tree, so that
one product cannot acquire a dependency on another through the layer that fronts it.

#### Acceptance Criteria

1. IF a service member declares a dependency on a member of a different Product Tree, THEN THE
   Boundary Check SHALL reject the dependency.
2. IF a Platform Package declares a dependency on any member of a Product Tree, THEN THE
   Boundary Check SHALL reject the dependency.
3. WHERE two products each require an external entry point, THE repository SHALL contain one
   Encore application per product rather than one shared application.
4. WHEN a service of one product requires data owned by a service of another product, THE
   service SHALL obtain the data through a network call to the owning product's gateway.

### Requirement 3: Gateway Logic is testable without a running server

**User Story:** As a Reviewer, I want the decisions a Gateway makes to be exercisable in a unit
test, so that the parts that fail in production are the parts covered by tests.

#### Acceptance Criteria

1. WHEN Gateway Logic is executed in a test, THE Gateway Logic SHALL produce its result without
   binding a network port.
2. WHEN Gateway Logic is executed in a test, THE Gateway Logic SHALL produce its result without
   requiring a Provider to be reachable.
3. THE Gateway SHALL restrict its own runtime member to wiring: entry point declaration,
   configuration reading, and delegation to Gateway Logic.
4. IF a Gateway's runtime member contains a decision that satisfies the definition of Gateway
   Logic, THEN THE Reviewer SHALL record the finding against ADR-0031.

### Requirement 4: The Webhook Gateway rejects requests it cannot authenticate

**User Story:** As a Provider, I want my webhooks to be accepted only when they carry a valid
Signature, so that a third party cannot impersonate me by sending a crafted request.

#### Acceptance Criteria

1. WHEN a Provider request is received, THE Webhook Gateway SHALL verify the request Signature
   before performing any other processing of the request body.
2. IF a Provider request bears a Signature that does not match the request body, THEN THE
   Webhook Gateway SHALL reject the request with status 401 and SHALL publish no event.
3. IF a Provider request bears no Signature, THEN THE Webhook Gateway SHALL reject the request
   with status 401 and SHALL publish no event.
4. IF a Provider request bears a unique identifier already recorded within the Replay Window,
   THEN THE Webhook Gateway SHALL acknowledge the request with status 200 and SHALL publish no
   further event.
5. WHEN a Provider request passes Signature verification and is not a replay, THE Webhook
   Gateway SHALL publish exactly one event describing the request.
6. WHEN Signature verification is performed, THE Webhook Gateway SHALL compare the computed and
   presented values in time independent of the position of the first differing byte.

### Requirement 5: Rate limiting is enforced once and shared

**User Story:** As a Service Author, I want abusive callers throttled by one implementation, so
that two gateways cannot disagree about what a limit means.

#### Acceptance Criteria

1. THE API Gateway SHALL apply a request rate limit to each External Caller.
2. THE AI Gateway SHALL apply a request rate limit to each calling service.
3. IF an External Caller exceeds the configured rate limit, THEN THE API Gateway SHALL reject
   the request with status 429 and SHALL state the period after which the caller may retry.
4. THE API Gateway and THE AI Gateway SHALL obtain rate-limiting behaviour from a single
   Platform Package rather than from separate implementations.
5. WHILE a rate limit is configured as absent, THE API Gateway SHALL forward every request
   without applying a limit.

### Requirement 6: The AI Gateway degrades rather than fails

**User Story:** As a Service Author, I want a Provider outage to produce a slower answer rather
than no answer, so that one provider's availability is not my feature's availability.

#### Acceptance Criteria

1. WHERE more than one Provider is configured, IF the first Provider returns a retryable error,
   THEN THE AI Gateway SHALL forward the request to the next configured Provider.
2. IF every configured Provider returns an error for one request, THEN THE AI Gateway SHALL
   reject the request with status 502 and SHALL state which Providers were attempted.
3. WHILE the configured Budget for the current period is exhausted, THE AI Gateway SHALL reject
   further requests with status 429.
4. WHEN a request is forwarded to a Provider, THE AI Gateway SHALL record the Provider
   identity, the outcome and the cost attributed to the request.
5. IF a Provider response exceeds the configured timeout, THEN THE AI Gateway SHALL abandon that
   attempt and treat the attempt as a retryable error.

### Requirement 7: Platform packages are created only for a named consumer

**User Story:** As a Reviewer, I want each new Platform Package justified by a member that uses
it, so that the platform tier does not fill with directories nothing imports.

#### Acceptance Criteria

1. THE repository SHALL contain a Platform Package for configuration, request handling,
   structured logging, rate limiting, Signature verification, and event publication.
2. WHEN a Platform Package is created by this spec, THE Platform Package SHALL be imported by at
   least one Gateway in the same change.
3. IF a Platform Package created by this spec has no importing member, THEN THE Reviewer SHALL
   reject the change.
4. THE Platform Package for Signature verification SHALL be the only implementation of Signature
   verification in the repository.
5. THE Platform Package for event publication SHALL define the event shape independently of the
   mechanism that delivers an event.

### Requirement 8: A scaffolded member is valid on arrival

**User Story:** As the agent running `spec-implement`, I want a newly scaffolded member to pass
the repository's own gates immediately, so that ten members do not each begin with the same
manual repair.

#### Acceptance Criteria

1. WHEN a member is created by the Scaffolder, THE Validator SHALL report no violation for that
   member without any manual edit to the generated files.
2. WHEN the Scaffolder generates a member, THE Scaffolder SHALL copy no file whose name begins
   with a period and which carries no meaning to the generated member.
3. WHEN `pnpm scaffold:check` runs, THE Scaffolder SHALL evaluate each generated member against
   the Validator.
4. IF a generated member fails the Validator during `pnpm scaffold:check`, THEN THE Scaffolder
   SHALL exit with a non-zero status naming the template and the violation.
5. WHEN `pnpm scaffold:check` reports success, THE Scaffolder SHALL state the number of
   templates and the number of template-and-root combinations it evaluated.

### Requirement 9: No credential value enters the repository

**User Story:** As a Reviewer, I want a Gateway's credentials declared but never written down,
so that reading the repository never discloses a secret.

#### Acceptance Criteria

1. WHERE a Gateway requires a Provider credential, THE Gateway SHALL read the credential from
   its runtime environment.
2. THE Gateway SHALL name each credential it requires in its own `AGENTS.md`.
3. IF a credential value appears in a file, test, fixture or log line, THEN THE Reviewer SHALL
   reject the change.
4. WHEN a Gateway logs a rejected request, THE Gateway SHALL exclude the presented Signature
   and any credential value from the log entry.

## Non-Functional Requirements

### Requirement 10: Gateway overhead is bounded

**User Story:** As an External Caller, I want the gateway layer to add little to my request, so
that routing through a gateway is not itself the reason a request is slow.

#### Acceptance Criteria

1. WHEN the API Gateway routes a request to a service, THE API Gateway SHALL add no more than
   15ms to the round trip at the 95th percentile, measured excluding the time taken by the
   service behind it.
2. IF the service behind the API Gateway does not respond within the configured timeout, THEN
   THE API Gateway SHALL reject the request with status 504.
3. WHEN the Webhook Gateway verifies a Signature, THE Webhook Gateway SHALL complete the
   verification within 5ms at the 95th percentile.

## Quality Rules Applied To This Document

Every criterion above was checked against the INCOSE rules:

| Rule                        | Meaning                                                                         |
| --------------------------- | ------------------------------------------------------------------------------- |
| Active voice                | The system is the subject and it acts. Not "the record is updated".             |
| No vague terms              | No "quickly", "adequate", "reasonable", "user-friendly", "robust", "efficient". |
| No pronouns                 | Repeat the noun. "it", "they", "this" are ambiguous under review.               |
| Consistent terminology      | One name per concept, matching the Glossary, in every criterion.                |
| Explicit conditions         | The trigger or state is stated, never implied by the requirement's title.       |
| Measurable criteria         | A tester decides pass or fail without asking a question.                        |
| One thought per requirement | An `and` joining two testable behaviours means two criteria.                    |
| No escape clauses           | No "where possible", "if feasible", "best effort".                              |
| No absolutes                | No "never", "always", "100%". Bounded, checkable statements instead.            |
| Solution-free               | What the system does, not the library or table that does it.                    |
| Positive statements         | A prohibition is written as a rejection behaviour.                              |
