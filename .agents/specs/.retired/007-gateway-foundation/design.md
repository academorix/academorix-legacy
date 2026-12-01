# Design Document

## Overview

Four things called "gateway" appear in `requirements.md`, and only two of them are code this
repository writes. Each product's **API Gateway** is Encore's own gateway, configured once in
`services/<product>/encore.app` (ADR-0033). The **AI Gateway** and the **Webhook Gateway** are
Figentra service members. This design splits each of those two into a _paired package_ holding
the decisions and a _service_ holding the wiring, adds the six platform packages those decisions
need, and closes the three enforcement gaps that would otherwise let the whole arrangement decay
silently: no product-axis boundary rule, no `encore.app` presence check, and a
`scaffold --check` that proves a template generates rather than that the result passes
`pnpm validate`.

The shape is deliberately boring. Signature verification, replay detection, rate-limit
arithmetic, provider fallback and budget accounting are all pure functions over injected state
and an injected clock. Nothing in `src/core/` or `src/application/` of either paired package
imports `encore.dev`, `node:http`, or a provider SDK — and that is not a convention, it is
`.oxlintrc.jsonc`'s `no-restricted-imports` rule for `packages/*/*/src/{core,application}/**`,
which already lists `encore.dev` and `encore.dev/*` by name. Requirement 3 is therefore enforced
by `pnpm lint` rather than by a reviewer's memory, for everything that lives in a layered
package. That property is the entire reason for the package/service split.

The Webhook Gateway is inbound only. Outbound delivery to customers is out of scope, and this
design does not introduce a delivery-retry system (Convoy or otherwise) on the inbound path: the
sending Provider already retries us, so what inbound needs is verification and idempotency, not
retry infrastructure. Placing a relay in front of the verifier would move signature checking into
a second system and leave the relay-to-us hop unauthenticated — a new trust boundary that looks
like it has already been handled.

**Approach:** Two paired packages hold every Gateway decision as injectable, transport-free
logic; two thin Encore services wire them; six `packages/os/*` primitives hold what both need;
and four repository checks are extended so the arrangement fails a gate rather than a review.

**Key trade-off:** Ten new members and four tooling changes, for a repository that today has
none of this. What is bought is that the parts that fail in production — a signature comparison,
a replay window boundary, a fallback chain, a budget edge — are unit-testable without a process,
a socket or a provider. What is given up is the single-file gateway: a reader who wants to know
what happens to a webhook must open two members, not one. That cost is paid once at reading time;
the alternative is paid every time the logic needs a test.

**Research summary:**

- **Discovery is stale in three places, and two of them are load-bearing.** Verified against
  the working tree today:
  - `find tools/scaffold/templates -name .DS_Store` returns **nothing**. `scaffold.mjs` line 306
    defines `TEMPLATE_JUNK` and `copyTemplate` skips it; `checkAllTemplates` step 5 fails if a
    template still carries one. Criterion 8.2 is **already satisfied**.
  - `checkAllTemplates` step 6 already runs `tools/scripts/doc-standard.mjs` against each
    generated member rooted at `packages/os`, and the summary at line 517 already prints
    "`N template(s) across M template-and-root combination(s)`". Criteria 8.3 and 8.5 are
    **partially satisfied**: the check runs `doc-standard.mjs`, not the Validator
    (`validate-repository.mjs`), and only for `packages/os` roots.
  - `services/figentra/test-service` exists and is a fourth service member; Discovery names three.
  - `.agents/rules/module-boundary.md`, cited in Discovery's Constraints, **does not exist** in
    this repository. `.agents/rules/` holds `README.md`, `concurrent-sessions.md`, `secrets.md`,
    `task-vocabulary.md`, `versions.md`, `workspace-layout.md`. The boundary content lives in
    `workspace-layout.md` and ADR-0021/ADR-0024.
- **Discovery did not reach the enforcement question for Requirement 2.** `turbo.jsonc`'s
  `boundaries.tags` block (lines 86–113) carries a **tier axis only**. There is no product axis,
  so a `@figentra/*` package importing `@academorix/*` is denied by nothing today — both are
  `tier:lib`. Criteria 2.1 and 2.2 name the Boundary Check as the enforcer, so this design adds a
  `product:*` tag axis rather than a new script.
- **`pnpm turbo boundaries` is not in `pnpm verify`.** It runs only in `.gitlab-ci.yml` line 253.
  A developer running `pnpm verify` locally gets no boundary evaluation at all.
- **Encore 1.58.6 surface, read from `node_modules/.pnpm/encore.dev@1.58.6/`:**
  `api/gateway.ts` exposes `class Gateway` with `GatewayConfig { authHandler?: ... }` and
  _nothing else_ — there is no application-wide middleware hook. `service/mod.ts` exposes
  `ServiceConfig { middlewares?: Middleware[] }`, and `api/mod.ts` exposes
  `middleware(options, fn)` with `MiddlewareOptions.target { expose, isAuth, isRaw, tags }`,
  `MiddlewareRequest`, `Next`, `HandlerResponse`. `api.raw` exists (line 178) and is what a
  webhook endpoint needs, because signature verification requires the **unparsed** body.
  `config/secrets.ts` exposes `secret<Name>(name): Secret<Name>` whose call returns the value and
  whose `toString()` prints `Secret<name>(*********)`.
  **Consequence:** criterion 5.1's "THE API Gateway SHALL apply a request rate limit" cannot be
  satisfied by the `Gateway` object, because that object accepts only an auth handler. It is
  satisfied by one middleware, defined once in `@stackra/http/encore`, registered in every
  exposed service's `new Service(name, { middlewares: [...] })` with
  `target: { expose: true }`. See Open Question 2.
- **No dependency needs to be added for constant-time comparison.** `node:crypto` ships
  `timingSafeEqual` and `createHmac`. `packages/os/crypto` is therefore **not** created by this
  spec: it would have no consumer, and criterion 7.4 makes `@stackra/webhooks` the single
  implementation regardless.
- **Catalogs** (`pnpm-workspace.yaml`): `encore.dev ^1.58.6` under `catalog:backend`;
  `vitest ^5.0.1`, `oxlint ^1.85.0`, `oxfmt ^0.70.0` under `catalog:quality`;
  `typescript ^7.0.2` under `catalog:build`. There is **no** HTTP framework, rate-limiting
  library, crypto library, property-testing library or AWS SDK pinned anywhere. This design adds
  exactly two catalog entries — see Open Question 5.
- **Service npm names carry a `service-` prefix**, derived in `scaffold.mjs` line 268:
  `services/figentra/ai-gateway` publishes as `@figentra/service-ai-gateway`, so it does not
  collide with the paired `packages/figentra/ai-gateway` → `@figentra/ai-gateway`.
- **Prior art, and why it is not used.** The normal answer to inbound webhooks is a managed
  relay; the normal answer to multi-provider model calls is an AI gateway product. Both were
  considered and rejected in `requirements.md`'s Out of scope, and this design does not reopen
  either. The AI Gateway's callers are this repository's own services, so an edge proxy buys no
  latency and would become a second home for AWS credentials the runtime otherwise never holds.

## Applicable Standards

| Standard                                                              | Governs                                                                                       | Enforced by                                                         |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0033-one-encore-application-per-product.md`        | One `encore.app` per product; Encore's gateway _is_ the API Gateway; no `api-gateway` member  | `pnpm validate` — new `MISSING_ENCORE_APP` check (this design)      |
| `apps/academorix/docs/src/adr/0031-service-package-pairing.md`                   | Gateway logic lives in `packages/figentra/<name>`; the service holds wiring only              | `pnpm validate` — new `SERVICE_WITHOUT_PACKAGE` check (this design) |
| `apps/academorix/docs/src/adr/0004-package-internal-structure.md`                | The four layers inside each paired package; ports in `application/ports/`                     | `.oxlintrc.jsonc` `no-restricted-imports`, via `pnpm lint`           |
| `apps/academorix/docs/src/adr/0021-tier-dependency-direction.md`                 | `tier:lib` never depends on `tier:service` or `tier:app`                                      | `pnpm turbo boundaries`                                             |
| `apps/academorix/docs/src/adr/0024-monorepo-package-taxonomy.md`                 | Whether a capability is `packages/os/*` or `packages/figentra/*`                              | review — see Open Question 4                                        |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                         | The six platform member names and the "scaffold a wave when something needs it" rule          | review                                                              |
| `apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md` | Contract block on every file; TSDoc on every export, in `packages/os/**`                      | `tools/scripts/doc-standard.mjs`, via `pnpm validate`               |
| `apps/academorix/docs/src/adr/0027-commands-queries-events.md`                   | Events in `src/core/events/`, transport behind a port; an event is never rejected             | review                                                              |
| `apps/academorix/docs/src/adr/0032-import-specifier-style.md`                    | Relative imports carry no extension and no `/index`                                           | `pnpm imports:check`                                                |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                       | Tests in `__tests__/` beside the code; **no root `tests/` in any TypeScript member**          | review — see Open Question 6                                        |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                    | What each new package's `exports` map may expose                                              | review                                                              |
| `.agents/rules/versions.md`                                           | Every version is a catalog reference; two new catalog entries                                 | `pnpm validate`                                                     |
| `.agents/rules/secrets.md`                                            | No credential value in any file; key names only                                               | `pnpm secrets:scan` (gitleaks), `.gitleaks.toml`                    |
| `.agents/rules/task-vocabulary.md`                                    | Each new member exposes the standard task names                                               | `pnpm scaffold:check`, `pnpm validate`                              |
| `.agents/rules/workspace-layout.md`                                   | `packages/os/*` is `@stackra`, `packages/figentra/*` is `@figentra`, services nest by product | `pnpm validate`                                                     |

**Unenforced standards are a finding, not a footnote.** Four rows above say "review" for
something a machine could decide, and each is raised in Open Questions: ADR-0024's placement
test (Q4), ADR-0027's transport-free event rule (Q7), ADR-0034's no-root-`tests/` rule (Q6), and
ADR-0007's named-consumer rule (Q8). ADR-0031's own Consequences section already names the first
of these as "the obvious next one to write" — this design writes it.

## Glossary

Inherits every term from `requirements.md`. Terms this document adds:

| Term                 | Definition                                                                                                                                                                                     |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Paired Package       | The `packages/figentra/<name>` member that holds a Gateway's Gateway Logic, per ADR-0031. `@figentra/ai-gateway` and `@figentra/webhook-gateway`.                                              |
| Runtime Member       | The `services/figentra/<name>` member that declares the Encore service, reads configuration, declares infrastructure handles, and delegates to its Paired Package. Holds no Gateway Logic.     |
| Application Manifest | `services/<product>/encore.app` — the JSON file declaring a product's Encore application, its id, and its `global_cors` policy. The API Gateway's only configuration site.                     |
| Rate Limit Decision  | The value returned by `@stackra/rate-limit`: `allowed` plus, when not allowed, the `retryAfterMs` the caller must wait. Pure; computed from state and an injected instant.                     |
| Replay Record        | The `(providerId, deliveryId, receivedAt)` triple a Webhook Gateway writes once per accepted delivery. Its presence within the Replay Window is what makes a redelivery a replay.              |
| Usage Record         | The `(requestId, providerId, outcome, costMicros, recordedAt)` row the AI Gateway appends for every attempt it forwards. Append-only; the Budget spend is derived by summing it, never stored. |
| Attempt Chain        | The ordered list of `(providerId, outcome)` pairs produced by one `ForwardModelRequest`, one entry per Provider tried. What criterion 6.2 reports back to the caller.                          |
| Product Tag          | The `product:<name>` tag this design adds to every product member's `turbo.jsonc`, beside its existing `tier:*` tag. The axis the Boundary Check evaluates for Requirement 2.                  |
| Wiring               | Entry point declaration, configuration reading, infrastructure handle declaration, adapter construction, and delegation. The complete permitted contents of a Runtime Member (ADR-0031).       |

## Architecture

Ten new members and four existing files change. The two Runtime Members live under
`services/figentra/` because they are deployables; their Paired Packages live under
`packages/figentra/` because ADR-0031 §1 makes a service without a package a finding and because
ADR-0033's own reference list states that "a gateway's logic still belongs in a package". The six
platform members live under `packages/os/` because each answers ADR-0024's test — a second,
unrelated product would need rate limiting, signature verification and structured logging
verbatim. Nothing product-shaped enters `packages/os/`; nothing Encore-shaped enters a Paired
Package's `core` or `application` layer.

```mermaid
graph TD
    EXT["External Caller"] -->|HTTPS| FGW["Figentra API Gateway<br/>services/figentra/encore.app"]
    PROV["Provider — webhook sender"] -->|signed POST| FGW
    EXT2["External Caller"] -->|HTTPS| AGW["Academorix API Gateway<br/>services/academorix/encore.app"]

    FGW --> WHS["services/figentra/webhook-gateway<br/>Runtime Member"]
    FGW --> AIS["services/figentra/ai-gateway<br/>Runtime Member"]
    AGW --> ACD["services/academorix/academy"]

    WHS --> WHP["packages/figentra/webhook-gateway<br/>Paired Package"]
    AIS --> AIP["packages/figentra/ai-gateway<br/>Paired Package"]

    WHP --> WEBH["@stackra/webhooks"]
    WHP --> EVT["@stackra/events"]
    AIP --> RL["@stackra/rate-limit"]
    WHS --> HTTP["@stackra/http"]
    AIS --> HTTP
    WHS --> LOG["@stackra/logger"]
    AIS --> LOG
    WHS --> CFG["@stackra/config"]
    AIS --> CFG
    HTTP --> RL

    WHS -->|Topic.publish| TOPIC[("Encore Pub/Sub topic")]
    WHS -->|SQLDatabase| WDB[("webhook_delivery")]
    AIS -->|SQLDatabase| ADB[("ai_usage")]
    AIS -->|HTTPS, IAM role| BED["AWS Bedrock"]
```

The inbound webhook path is where ordering decides correctness, so it is stated as a sequence
rather than a box:

```mermaid
sequenceDiagram
    participant P as Provider
    participant S as Runtime Member
    participant V as Webhooks primitive
    participant R as ReplayStore
    participant A as AcceptWebhook
    participant T as Topic

    P->>S: POST to the provider path, raw body plus signature header
    S->>S: read raw bytes, read the signing secret
    S->>A: acceptWebhook with rawBody, headers, receivedAt
    A->>V: verifySignature with rawBody, header, secret, nowMs
    alt signature absent or does not verify
        V-->>A: SignatureInvalid
        A-->>S: Rejected 401
        S-->>P: 401, nothing parsed, nothing published
    else verifies
        V-->>A: Verified with deliveryId
        A->>R: recordIfAbsent for providerId and deliveryId
        alt already present within the Replay Window
            R-->>A: duplicate
            A-->>S: Acknowledged 200, no event
            S-->>P: 200
        else newly recorded
            R-->>A: recorded
            A-->>S: Accepted with one event
            S->>T: publish the envelope
            S-->>P: 200
        end
    end
```

The AI Gateway's fallback and budget path:

```mermaid
stateDiagram-v2
    [*] --> BudgetCheck
    BudgetCheck --> Rejected429: period spend at or above the limit
    BudgetCheck --> RateCheck: within budget
    RateCheck --> Rejected429: caller over limit
    RateCheck --> Attempt: allowed
    Attempt --> Succeeded: provider returns a response
    Attempt --> NextProvider: retryable error or timeout
    NextProvider --> Attempt: another provider is configured
    NextProvider --> Rejected502: no provider remains
    Succeeded --> [*]
    Rejected429 --> [*]
    Rejected502 --> [*]
```

### Dependency direction

Stated explicitly, because `spec-tasks` builds its wave graph from it and a consumer ordered
before its dependency is an unbuildable plan. Every arrow below is one-way; **there is no mutual
dependency anywhere in this design, and introducing one is a design finding, not a scheduling
problem.**

```
tier:config        @stackra/typescript-config, @stackra/vitest-config   (exist)
        ↑
level 0            @stackra/contracts  (exists)
        ↑
level 1            @stackra/config   →  contracts
                   @stackra/logger   →  contracts
                   @stackra/rate-limit → contracts            (node: builtins only)
                   @stackra/webhooks   → contracts            (node:crypto only)
                   @stackra/events     → contracts            (no transport import)
        ↑
level 2            @stackra/http       →  contracts, rate-limit
                   ·  "."        isomorphic, no encore import
                   ·  "./encore" the ONLY place in packages/os that imports encore.dev
        ↑
level 3            @figentra/ai-gateway      → config, logger, rate-limit, contracts
                   @figentra/webhook-gateway → config, logger, webhooks, events, contracts
        ↑
level 4            @figentra/service-ai-gateway      → @figentra/ai-gateway,
                                                       @stackra/http/encore, encore.dev
                   @figentra/service-webhook-gateway → @figentra/webhook-gateway,
                                                       @stackra/http/encore, encore.dev
```

Three directions that are easy to get backwards, so they are named:

- **`@stackra/http` depends on `@stackra/rate-limit`. `@stackra/rate-limit` does not depend on
  `@stackra/http`.** The rate-limit package computes a decision from state and an instant; the
  http package turns that decision into a status and a `Retry-After` header. Reversing this makes
  the arithmetic untestable without an HTTP type.
- **A Paired Package never depends on its Runtime Member.** `.oxlintrc.jsonc` already denies
  `packages/*` importing `services/*`, and `tier:lib` denies `tier:service` in `boundaries`.
- **Neither Paired Package depends on the other**, and neither depends on `@stackra/http`. The AI
  Gateway's rate limiting uses `@stackra/rate-limit` directly, because it limits calling services
  rather than HTTP callers; only the Runtime Members touch HTTP.

The tooling changes have an order too: `scaffold.mjs --check` invoking the Validator per member
requires `validate-repository.mjs` to accept a single member directory first. The Validator
change precedes the Scaffolder change.

## Components

### 1. Application Manifests

**Responsibility:** Declare one Encore application per product and configure that product's
gateway and cross-origin policy in exactly one place.

**Location:** `services/figentra/encore.app`, `services/academorix/encore.app`

**Folder structure:**

```
services/
├── figentra/
│   └── encore.app             ← new; Figentra application id + global_cors
└── academorix/
    └── encore.app             ← new; Academorix application id + global_cors
                                 fixes the live defect ADR-0033 names: academy
                                 is an Encore service with no application
```

**Interface:** `encore.app` is JSON consumed by the Encore CLI, not TypeScript.

```jsonc
{
  "id": "figentra",
  "lang": "typescript",
  "global_cors": {
    "allow_origins_without_credentials": ["*"],
    "allow_origins_with_credentials": [],
  },
}
```

**Behaviour:** No `Gateway({ authHandler })` object is declared by this spec. Authentication is
explicitly out of scope (`packages/os/auth` and `packages/os/identity` are deferred), and
declaring an empty auth handler now would be the stub everything is then built against. Every
endpoint this spec adds is either `expose: true` with its own verification (the webhook endpoint,
which authenticates by Signature, not by `authHandler`) or internal (`expose: false`, reachable
only from inside the application — how the AI Gateway is called by sibling services).

**Failure modes:** A product directory holding a service member but no manifest is exactly the
state `services/academorix/academy` is in today. The Validator change below turns that from a
runtime surprise into a `pnpm validate` failure.

### 2. `@stackra/config`

**Responsibility:** Compose a typed configuration object from defaults and overrides, with no
I/O and no environment access of its own.

**Location:** `packages/os/config/` — platform tier: a second product needs configuration
composition verbatim (ADR-0024). Flat `ts-lib`, not `ts-domain`: it is one primitive, not a
capability with four layers.

**Named consumers in this change:** `services/figentra/ai-gateway/config.ts`,
`services/figentra/webhook-gateway/config.ts`, and each Paired Package's
`config/<name>.config.ts`.

**Folder structure:**

```
packages/os/config/
├── AGENTS.md
├── CHANGELOG.md
├── LICENSE
├── README.md
├── package.json              ← "@stackra/config", exports "." → ./src/index.ts
├── tsconfig.json
├── turbo.jsonc               ← tags: ["tier:lib"]   (no product tag — platform)
├── vitest.config.ts
└── src/
    ├── define-config.ts
    ├── merge-config.ts
    ├── __tests__/
    │   ├── define-config.test.ts
    │   └── merge-config.test.ts
    └── index.ts              ← public barrel
```

**Interface:**

```typescript
/**
 * A configuration definition: a fully-populated default plus the type of the
 * partial overrides callers may supply.
 *
 * Invariant: `resolve` is total — every field of `TConfig` is present in its
 * result, because the defaults supplied at definition time are complete.
 */
export interface ConfigDefinition<TConfig extends object> {
  /** The complete default. Frozen; callers never mutate it. */
  readonly defaults: Readonly<TConfig>;
  /**
   * Produce a complete configuration from zero or more partial overrides,
   * applied left to right. Later overrides win field by field.
   *
   * Side effects: none. This function reads no environment variable, no file
   * and no clock — supplying values from those is the caller's job.
   */
  resolve(...overrides: readonly PartialDeep<TConfig>[]): Readonly<TConfig>;
}

/** Define a configuration shape from its complete defaults. */
export declare function defineConfig<TConfig extends object>(
  defaults: TConfig,
): ConfigDefinition<TConfig>;
```

**Behaviour:** `resolve` deep-merges plain objects and replaces arrays wholesale — an array
override that appended would make "unset the list" unexpressible. Merging is recomputed on each
call rather than cached, so the function stays referentially transparent.

**Failure modes:** None at runtime; it has no dependency to be unavailable. A missing field is a
type error at the call site, not a runtime throw.

### 3. `@stackra/logger`

**Responsibility:** Emit structured log records and guarantee that fields named as sensitive
never reach a sink.

**Location:** `packages/os/logger/` — flat `ts-lib`.

**Named consumers in this change:** both Runtime Members; both Paired Packages' infrastructure
adapters. It is the mechanism criterion 9.4 is satisfied by.

**Folder structure:**

```
packages/os/logger/
├── AGENTS.md · CHANGELOG.md · LICENSE · README.md
├── package.json              ← exports "." and "./redact"
├── tsconfig.json · turbo.jsonc · vitest.config.ts
└── src/
    ├── logger.ts             ← createLogger, the Logger interface
    ├── redact.ts             ← the redact function and the field-name deny list
    ├── sink.ts               ← LogSink port; console sink; memory sink for tests
    ├── __tests__/
    │   ├── logger.test.ts
    │   └── redact.test.ts    ← the property test for Property 32
    └── index.ts
```

**Interface:**

```typescript
/** A single structured log record. `fields` is redacted before it reaches a sink. */
export interface LogRecord {
  readonly level: "debug" | "info" | "warn" | "error";
  readonly message: string;
  readonly fields: Readonly<Record<string, unknown>>;
}

/** Where redacted records go. Injected, so a test asserts on captured records. */
export interface LogSink {
  write(record: LogRecord): void;
}

export interface LoggerOptions {
  readonly sink: LogSink;
  /**
   * Field names whose values are replaced by the redaction marker, matched
   * case-insensitively at any depth.
   *
   * Invariant: a value reachable under a denied key never appears in a record
   * handed to the sink, at any nesting depth, including inside arrays.
   */
  readonly deny: readonly string[];
}

export interface Logger {
  /** Side effects: writes one record to the configured sink. */
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
  /** A child logger whose fields are merged into every record it emits. */
  child(fields: Record<string, unknown>): Logger;
}

export declare function createLogger(options: LoggerOptions): Logger;
```

**Behaviour:** Redaction is applied by `createLogger` before the record reaches the sink, not by
the caller. The default deny list covers `signature`, `authorization`, `secret`, `token`,
`apiKey`, `password` and `credential`. Redaction replaces the value with the fixed string
`[redacted]`; it does not hash it, because a hash of a short secret is a secret.

**Failure modes:** A sink that throws is caught and swallowed after one attempt — a logging
failure must not convert a 200 into a 500. The swallow is counted, not logged, to avoid recursion.

### 4. `@stackra/rate-limit`

**Responsibility:** Decide, for one caller key at one instant, whether a request is allowed and —
when it is not — how long the caller must wait. No timers, no I/O, no HTTP.

**Location:** `packages/os/rate-limit/` — flat `ts-lib`.

**Named consumers in this change:** `@stackra/http/encore`'s middleware (for criteria 5.1/5.3)
and `@figentra/ai-gateway`'s `ForwardModelRequest` (for criterion 5.2). Criterion 5.4 is why
there is one package rather than an implementation in each.

**Folder structure:**

```
packages/os/rate-limit/
├── AGENTS.md · CHANGELOG.md · LICENSE · README.md
├── package.json              ← exports "." and "./memory"
├── tsconfig.json · turbo.jsonc · vitest.config.ts
└── src/
    ├── limiter.ts            ← createLimiter, the pure decision function
    ├── policy.ts             ← RateLimitPolicy, and the "absent" policy
    ├── store.ts              ← RateLimitStore port
    ├── memory/
    │   ├── memory-store.ts   ← in-process adapter; ./memory subpath
    │   ├── __tests__/memory-store.test.ts
    │   └── index.ts
    ├── __tests__/
    │   ├── limiter.test.ts
    │   └── limiter.properties.test.ts
    └── index.ts
```

**Interface:**

```typescript
/**
 * A limit expressed as a token bucket: `capacity` tokens, refilled at
 * `refillPerSecond`. `null` means no limit is configured — see criterion 5.5.
 */
export type RateLimitPolicy =
  | { readonly kind: "none" }
  | { readonly kind: "bucket"; readonly capacity: number; readonly refillPerSecond: number };

/** Mutable per-key state. Held by a store; never by the limiter itself. */
export interface BucketState {
  readonly tokens: number;
  readonly lastRefillMs: number;
}

/** Where bucket state lives between calls. Injected, so the limiter stays pure. */
export interface RateLimitStore {
  /**
   * Atomically read the state for `key`, apply `update`, and write the result.
   *
   * Invariant: for one key, `update` is never applied concurrently — an adapter
   * that cannot guarantee that is not a valid RateLimitStore.
   */
  transact<T>(
    key: string,
    update: (state: BucketState | undefined) => [BucketState, T],
  ): Promise<T>;
}

/** What a limiter returns. `retryAfterMs` is present exactly when `allowed` is false. */
export type RateLimitDecision =
  { readonly allowed: true } | { readonly allowed: false; readonly retryAfterMs: number };

export interface Limiter {
  /**
   * @param key   the caller identity being limited — an External Caller for the
   *              API Gateway, a calling service name for the AI Gateway.
   * @param nowMs the instant to evaluate at, injected so tests need no clock.
   */
  check(key: string, nowMs: number): Promise<RateLimitDecision>;
}

export declare function createLimiter(policy: RateLimitPolicy, store: RateLimitStore): Limiter;
```

**Behaviour:**

```
function check(key, nowMs):
    if policy.kind is "none":
        return { allowed: true }                      // criterion 5.5, no store touched
    return store.transact(key, (state):
        elapsedMs = nowMs - (state?.lastRefillMs ?? nowMs)
        tokens    = min(policy.capacity,
                        (state?.tokens ?? policy.capacity)
                        + elapsedMs / 1000 * policy.refillPerSecond)
        if tokens >= 1:
            return [{ tokens: tokens - 1, lastRefillMs: nowMs }, { allowed: true }]
        deficit      = 1 - tokens
        retryAfterMs = ceil(deficit / policy.refillPerSecond * 1000)
        return [{ tokens, lastRefillMs: nowMs }, { allowed: false, retryAfterMs }]
    )
```

Two details that are decisions rather than arithmetic. The `"none"` policy short-circuits
_before_ touching the store, so an unconfigured limit costs nothing and cannot fail on a store
outage. And `retryAfterMs` is computed from the deficit rather than from a fixed window, so it is
the true wait rather than an upper bound — criterion 5.3 requires stating the period, and a
rounded-up window would state a wrong one.

**Failure modes:** A store that rejects propagates. The middleware in `@stackra/http/encore`
decides the policy on that rejection — see Error Handling; it **fails closed** for the API
Gateway, because a rate limiter that opens under load is not an abuse control.

### 5. `@stackra/webhooks`

**Responsibility:** Verify a Provider Signature against a raw request body in constant time, and
decide whether a delivery is a replay. **The only implementation of Signature verification in the
repository** (criterion 7.4).

**Location:** `packages/os/webhooks/` — flat `ts-lib`. Platform tier because the mechanism is
HMAC over bytes; nothing in it knows what a Figentra webhook means.

**Named consumer in this change:** `@figentra/webhook-gateway`'s `AcceptWebhook` command.

**Folder structure:**

```
packages/os/webhooks/
├── AGENTS.md · CHANGELOG.md · LICENSE · README.md
├── package.json              ← exports "." and "./memory"
├── tsconfig.json · turbo.jsonc · vitest.config.ts
└── src/
    ├── verify.ts             ← verifySignature; node:crypto is imported ONLY here
    ├── scheme.ts             ← SignatureScheme: how a header is parsed and canonicalised
    ├── replay.ts             ← isReplay + the ReplayStore port
    ├── errors.ts             ← WebhooksError hierarchy
    ├── memory/
    │   ├── memory-replay-store.ts
    │   ├── __tests__/memory-replay-store.test.ts
    │   └── index.ts
    ├── __tests__/
    │   ├── verify.test.ts
    │   ├── verify.properties.test.ts   ← Properties 10 and 12
    │   └── replay.properties.test.ts   ← Property 11
    └── index.ts
```

**Interface:**

```typescript
/**
 * How one Provider presents its Signature: which header carries it, how the
 * signed payload is assembled, and which digest is used.
 *
 * Keeping this a value rather than a branch is what makes a second Provider a
 * configuration change rather than an edit to the verifier.
 */
export interface SignatureScheme {
  readonly headerName: string;
  readonly digest: "sha256" | "sha512";
  /** Assemble the exact bytes the Provider signed, from the raw body and headers. */
  canonicalPayload(rawBody: Uint8Array, headers: Readonly<Record<string, string>>): Uint8Array;
  /** Extract the presented digest, and the signed timestamp where the scheme carries one. */
  parseHeader(headerValue: string): { readonly digestHex: string; readonly signedAtMs?: number };
}

/** The outcome of verifying one delivery. Never carries the presented digest. */
export type VerificationResult =
  | { readonly verified: true; readonly signedAtMs?: number }
  | { readonly verified: false; readonly reason: "absent" | "malformed" | "mismatch" | "stale" };

/**
 * Verify a delivery's Signature.
 *
 * Invariant: the comparison of the computed and presented digests takes time
 * independent of the position of the first differing byte — it is
 * `crypto.timingSafeEqual` over equal-length buffers, and unequal lengths are
 * rejected before comparison rather than by short-circuiting inside it.
 *
 * Side effects: none. No I/O, no clock read — `nowMs` is supplied.
 *
 * @param secret the Provider's signing secret, supplied by the caller. This
 *               function never reads it from the environment and never logs it.
 */
export declare function verifySignature(input: {
  readonly rawBody: Uint8Array;
  readonly headers: Readonly<Record<string, string>>;
  readonly scheme: SignatureScheme;
  readonly secret: string;
  readonly nowMs: number;
  readonly toleranceMs: number;
}): VerificationResult;

/** Where accepted delivery ids are remembered for the Replay Window. */
export interface ReplayStore {
  /**
   * Record `deliveryId` for `providerId` if it is not already present within
   * the window ending at `nowMs`.
   *
   * Invariant: for one (providerId, deliveryId), exactly one call in the
   * window returns "recorded"; every other call returns "duplicate", in any
   * arrival order and under concurrency.
   *
   * @returns "recorded" when this call is the one that claimed the id.
   */
  recordIfAbsent(input: {
    readonly providerId: string;
    readonly deliveryId: string;
    readonly nowMs: number;
    readonly windowMs: number;
  }): Promise<"recorded" | "duplicate">;
}
```

**Behaviour:**

```
function verifySignature(input):
    header = input.headers[lowercase(scheme.headerName)]
    if header is absent or empty:
        return { verified: false, reason: "absent" }        // criterion 4.3
    parsed = scheme.parseHeader(header)
    if parsed is not well formed:
        return { verified: false, reason: "malformed" }
    if parsed.signedAtMs is present and |nowMs - parsed.signedAtMs| > toleranceMs:
        return { verified: false, reason: "stale" }
    computed  = hmac(scheme.digest, secret, scheme.canonicalPayload(rawBody, headers))
    presented = hexDecode(parsed.digestHex)
    if length(presented) != length(computed):
        return { verified: false, reason: "mismatch" }
    if not timingSafeEqual(computed, presented):
        return { verified: false, reason: "mismatch" }      // criterion 4.2
    return { verified: true, signedAtMs: parsed.signedAtMs }
```

The length check before `timingSafeEqual` is forced: Node's `timingSafeEqual` throws on unequal
lengths rather than returning false, and a thrown error crossing this boundary would turn a
forged request into a 500 instead of a 401. Rejecting on length reveals only the length, which
the attacker already chose.

`VerificationResult` deliberately carries a coarse `reason` and never the presented digest or the
computed one, so that a caller cannot log either by accident — the discipline criterion 9.4 needs
is enforced by the return type rather than by a rule.

**Failure modes:** `verifySignature` has no dependency to fail. A `ReplayStore` that rejects
propagates to `AcceptWebhook`, which **fails closed**: the request is rejected with 503 and no
event is published, because publishing without having claimed the delivery id would break
Property 11.

### 6. `@stackra/events`

**Responsibility:** Define an event's shape and its envelope, independently of anything that
delivers it (criterion 7.5, ADR-0027 "transport is not semantics").

**Location:** `packages/os/events/` — flat `ts-lib`.

**Named consumer in this change:** `@figentra/webhook-gateway`'s `src/core/events/`, and the
Runtime Member's Encore `Topic` adapter.

**Folder structure:**

```
packages/os/events/
├── AGENTS.md · CHANGELOG.md · LICENSE · README.md
├── package.json              ← exports "." only; no transport subpath exists
├── tsconfig.json · turbo.jsonc · vitest.config.ts
└── src/
    ├── define-event.ts       ← defineEvent, EventDefinition
    ├── envelope.ts           ← EventEnvelope: id, name, version, occurredAt, payload
    ├── publisher.ts          ← EventPublisher port — a one-method interface
    ├── __tests__/
    │   ├── define-event.test.ts
    │   └── envelope.properties.test.ts
    └── index.ts
```

**Interface:**

```typescript
/**
 * An event definition: a stable name, a version, and the payload type.
 *
 * Invariant: this module imports no transport. The same definition is delivered
 * by an in-process call, a Pub/Sub topic or an outbox row without being
 * redefined — ADR-0027.
 */
export interface EventDefinition<TName extends string, TPayload extends object> {
  readonly name: TName;
  readonly version: number;
  /** Build an envelope. `occurredAt` and `id` are supplied, never read from a clock here. */
  envelope(input: {
    readonly id: string;
    readonly occurredAtMs: number;
    readonly payload: TPayload;
  }): EventEnvelope<TName, TPayload>;
}

/** The wire-neutral carrier. A subscriber branches on `name` and `version`. */
export interface EventEnvelope<TName extends string, TPayload extends object> {
  readonly id: string;
  readonly name: TName;
  readonly version: number;
  readonly occurredAtMs: number;
  readonly payload: TPayload;
}

/** The port a transport adapter implements. Lives here; adapters do not. */
export interface EventPublisher {
  /** Side effects: hands the envelope to a transport. @throws on transport failure. */
  publish(envelope: EventEnvelope<string, object>): Promise<void>;
}

export declare function defineEvent<TName extends string, TPayload extends object>(
  name: TName,
  version: number,
): EventDefinition<TName, TPayload>;
```

**Worked example** — the whole point of the package is that this file has no transport in it:

```typescript
// packages/figentra/webhook-gateway/src/core/events/webhook-received.ts
import { defineEvent } from "@stackra/events";

export interface WebhookReceivedPayload {
  readonly providerId: string;
  readonly deliveryId: string;
  readonly eventType: string;
  readonly rawBodyBase64: string;
  readonly receivedAtMs: number;
}

export const WebhookReceived = defineEvent<"webhook.received", WebhookReceivedPayload>(
  "webhook.received",
  1,
);
```

**Failure modes:** None — it performs no I/O. A failing transport is the adapter's problem and
surfaces as a rejected `publish`.

### 7. `@stackra/http`

**Responsibility:** Turn transport-neutral decisions into HTTP facts, and provide the one Encore
middleware that applies a Rate Limit Decision to every exposed endpoint.

**Location:** `packages/os/http/` — flat `ts-lib` with two subpath entry points. `"."` is
isomorphic and imports no runtime; `"./encore"` is the single place in `packages/os` that imports
`encore.dev`. Splitting it this way keeps the status/header arithmetic testable without Encore
and confines the runtime binding to one file.

**Named consumers in this change:** both Runtime Members (`"./encore"` for the middleware and the
raw-body reader; `"."` for status shaping).

**Folder structure:**

```
packages/os/http/
├── AGENTS.md · CHANGELOG.md · LICENSE · README.md
├── package.json              ← exports "." → ./src/index.ts
│                                       "./encore" → ./src/encore/index.ts
├── tsconfig.json · turbo.jsonc · vitest.config.ts
└── src/
    ├── status.ts             ← the status codes this repo returns, named
    ├── problem.ts            ← the error body shape every gateway returns
    ├── retry-after.ts        ← RateLimitDecision → Retry-After header value
    ├── raw-body.ts           ← read a request stream into Uint8Array, with a byte cap
    ├── encore/
    │   ├── rate-limit-middleware.ts   ← the ONLY encore.dev import in packages/os
    │   ├── __tests__/rate-limit-middleware.test.ts
    │   └── index.ts          ← ./encore subpath
    ├── __tests__/
    │   ├── retry-after.test.ts
    │   ├── problem.test.ts
    │   └── raw-body.test.ts
    └── index.ts              ← public barrel for "."
```

**Interface:**

```typescript
/** The error body every gateway in this repository returns. One shape, one parser. */
export interface ProblemBody {
  /** Stable, machine-branchable. Never a message. */
  readonly code: string;
  /** Human-readable, safe to log. Never contains a credential or a signature. */
  readonly detail: string;
  /** Present on 429 only: the period after which the caller may retry. */
  readonly retryAfterSeconds?: number;
  /** Present on 502 only: the Providers attempted, in order. */
  readonly attempted?: readonly string[];
}

/**
 * Convert a denied Rate Limit Decision into the seconds a caller must wait.
 * Rounds up: reporting a shorter wait than the truth invites an immediate retry
 * that is denied again.
 */
export declare function retryAfterSeconds(decision: { readonly retryAfterMs: number }): number;

/**
 * Read a request body into bytes without parsing it.
 *
 * @throws {BodyTooLargeError} When the stream exceeds `maxBytes`. The cap is
 *         required: signature verification must see the whole body, so an
 *         uncapped read is a memory-exhaustion vector on an unauthenticated path.
 */
export declare function readRawBody(
  stream: AsyncIterable<Uint8Array>,
  maxBytes: number,
): Promise<Uint8Array>;
```

```typescript
// packages/os/http/src/encore/rate-limit-middleware.ts — the only encore.dev import here
import { middleware, APIError, ErrCode } from "encore.dev/api";
import type { Limiter } from "@stackra/rate-limit";

/**
 * Build the middleware that applies a Rate Limit Decision to every exposed
 * endpoint of the service that registers it.
 *
 * Encore 1.58's `Gateway` accepts only an `authHandler`, so there is no
 * application-wide hook; registering this middleware in each service's
 * `new Service(name, { middlewares: [...] })` with `target: { expose: true }`
 * is how a single implementation covers a product's whole external surface.
 *
 * Side effects: reads the caller key from the request, calls the limiter's store.
 * @throws {APIError} ResourceExhausted, carrying Retry-After, when denied.
 */
export declare function createRateLimitMiddleware(options: {
  readonly limiter: Limiter;
  /** Derive the External Caller identity from the request. */
  readonly callerKey: (req: MiddlewareRequest) => string;
  readonly now: () => number;
}): Middleware;
```

**Behaviour:** The middleware is registered with `{ target: { expose: true } }` so it applies to
external traffic and not to internal service-to-service calls, which the AI Gateway limits
separately by calling-service identity (criterion 5.2). When denied it sets `Retry-After` on the
response headers and raises `APIError.resourceExhausted`, which Encore renders as 429.

**Failure modes:** A limiter rejection is treated as denial, not as allowance — see Error
Handling. The raw-body reader caps at the configured byte limit and rejects beyond it before any
verification work is done.

### 8. `@figentra/webhook-gateway` — the Paired Package

**Responsibility:** Decide what happens to an inbound Provider delivery: verify, detect replay,
and produce at most one event. Contains all of the Webhook Gateway's Gateway Logic.

**Location:** `packages/figentra/webhook-gateway/` — product tier, `ts-domain` (four layers).
Placement per ADR-0031 §1; see "The placement decision" below.

**Folder structure:**

```
packages/figentra/webhook-gateway/
├── AGENTS.md                 ← names the signing-secret KEYS, never a value (criterion 9.2)
├── CHANGELOG.md · LICENSE · README.md
├── package.json              ← "@figentra/webhook-gateway"; exports ".", "./core",
│                                "./application", "./infrastructure"
├── tsconfig.json · vitest.config.ts
├── turbo.jsonc               ← tags: ["tier:lib", "product:figentra"]
├── config/
│   └── webhook-gateway.config.ts   ← defineConfig: replayWindowMs, toleranceMs,
│                                      maxBodyBytes, the configured schemes
└── src/
    ├── core/
    │   ├── events/
    │   │   ├── webhook-received.ts       ← the event definition (ADR-0027)
    │   │   └── index.ts
    │   ├── errors/
    │   │   └── webhook-gateway-error.ts  ← the error hierarchy
    │   ├── delivery.ts                   ← Delivery, DeliveryOutcome value objects
    │   ├── __tests__/delivery.test.ts
    │   └── index.ts
    ├── application/
    │   ├── commands/
    │   │   ├── accept-webhook.ts         ← the command; all of 4.1–4.6 lands here
    │   │   ├── __tests__/accept-webhook.test.ts
    │   │   └── __tests__/accept-webhook.properties.test.ts
    │   ├── ports/
    │   │   ├── secret-resolver.ts        ← reads a signing secret by KEY NAME
    │   │   ├── provider-registry.ts      ← providerId → SignatureScheme + secret key
    │   │   └── index.ts
    │   └── index.ts
    ├── infrastructure/
    │   ├── persistence/
    │   │   ├── sql-replay-store.ts       ← ReplayStore over a narrow SqlRunner shape
    │   │   ├── __tests__/sql-replay-store.test.ts
    │   │   └── index.ts
    │   └── index.ts
    └── index.ts
```

There is no `presentation/` layer: the HTTP endpoint is an Encore `api.raw` declaration, which
Encore's static analysis requires to live inside a service directory. That declaration is the
Runtime Member's, and it is wiring.

**Interface:**

```typescript
/** Everything AcceptWebhook needs, supplied by the caller. No globals, no clock read. */
export interface AcceptWebhookDeps {
  readonly providers: ProviderRegistry;
  readonly secrets: SecretResolver;
  readonly replayStore: ReplayStore;
  readonly replayWindowMs: number;
  readonly toleranceMs: number;
}

/** What AcceptWebhook decides. The caller performs the publish; this does not. */
export type AcceptWebhookResult =
  | {
      readonly kind: "accepted";
      readonly event: EventEnvelope<"webhook.received", WebhookReceivedPayload>;
    }
  | { readonly kind: "duplicate" }
  | { readonly kind: "rejected"; readonly status: 401 | 404 | 413; readonly code: string };

/**
 * Decide the fate of one inbound delivery.
 *
 * Invariant: no field of `rawBody` is parsed, inspected or copied into a result
 * before `verifySignature` has returned `verified: true` — criterion 4.1.
 *
 * Invariant: a result of kind "accepted" is produced at most once for any
 * (providerId, deliveryId) within `replayWindowMs`, under any arrival order.
 *
 * Side effects: exactly one `replayStore.recordIfAbsent` call, and only after
 * verification succeeds.
 *
 * @throws {ReplayStoreUnavailableError} When the store cannot be reached. The
 *         caller must reject; it must not publish.
 */
export declare function acceptWebhook(
  deps: AcceptWebhookDeps,
  input: {
    readonly providerId: string;
    readonly rawBody: Uint8Array;
    readonly headers: Readonly<Record<string, string>>;
    readonly receivedAtMs: number;
    readonly eventId: string;
  },
): Promise<AcceptWebhookResult>;
```

**Behaviour:**

```
function acceptWebhook(deps, input):
    registration = deps.providers.lookup(input.providerId)
    if registration is absent:
        return rejected 404 WHGW_UNKNOWN_PROVIDER      // before any body work

    result = verifySignature({
        rawBody:  input.rawBody,
        headers:  input.headers,
        scheme:   registration.scheme,
        secret:   deps.secrets.resolve(registration.secretKeyName),
        nowMs:    input.receivedAtMs,
        toleranceMs: deps.toleranceMs })

    if not result.verified:
        return rejected 401 WHGW_SIGNATURE_INVALID     // criteria 4.2, 4.3
                                                       // body still unparsed

    // Only now is the body allowed to become data.
    parsed     = decodeJson(input.rawBody)
    deliveryId = registration.scheme.deliveryIdOf(parsed, input.headers)

    claim = deps.replayStore.recordIfAbsent({
        providerId: input.providerId, deliveryId,
        nowMs: input.receivedAtMs, windowMs: deps.replayWindowMs })

    if claim is "duplicate":
        return duplicate                                // criterion 4.4 — 200, no event

    return accepted with WebhookReceived.envelope({
        id: input.eventId, occurredAtMs: input.receivedAtMs,
        payload: { providerId, deliveryId, eventType: parsed.type,
                   rawBodyBase64: base64(input.rawBody), receivedAtMs: input.receivedAtMs } })
```

The claim precedes the event and the publish follows the claim. That order is what makes
Property 11 hold: the only way to publish is to have won the claim, so a redelivery racing the
original loses the claim and returns `duplicate` rather than publishing a second event.

**Failure modes:** Unknown provider → 404 before any cryptographic work. Body over the cap →
413, raised by the Runtime Member's reader before this command is entered. Replay store
unavailable → throw, and the Runtime Member returns 503 without publishing.

### 9. `@figentra/service-webhook-gateway` — the Runtime Member

**Responsibility:** Declare the Encore service and its raw endpoint, read configuration and
secrets, construct adapters, delegate to `@figentra/webhook-gateway`, publish the returned event.
Nothing else.

**Location:** `services/figentra/webhook-gateway/`

**Folder structure:**

```
services/figentra/webhook-gateway/
├── AGENTS.md                 ← the credential table: KEY NAMES only (criterion 9.2)
├── CHANGELOG.md · LICENSE · README.md
├── package.json              ← "@figentra/service-webhook-gateway"
├── tsconfig.json · vitest.config.ts
├── turbo.jsonc               ← tags: ["tier:service", "product:figentra"]
├── encore.service.ts         ← new Service("webhook-gateway", { middlewares: [...] })
├── config.ts                 ← defineConfig over @stackra/config; no secret VALUE
├── db.ts                     ← new SQLDatabase("webhook_gateway", { migrations: "./migrations" })
├── events.ts                 ← new Topic<WebhookReceivedEnvelope>("webhook-received", …)
├── secrets.ts                ← secret("StripeWebhookSigningSecret") — the NAME, not a value
├── migrations/
│   └── 1_create_webhook_delivery.up.sql
├── api/
│   ├── receive.ts            ← api.raw POST /webhooks/:provider — the wiring
│   └── __tests__/receive.test.ts
└── composition.ts            ← builds AcceptWebhookDeps from config, db and secrets
```

`db.ts`, `events.ts` and `secrets.ts` each declare exactly one literal Encore primitive, because
Encore discovers them by static analysis and a primitive behind a helper or a spread stops being
discovered.

**Interface:**

```typescript
// services/figentra/webhook-gateway/api/receive.ts
export const receive = api.raw(
  { expose: true, method: "POST", path: "/webhooks/:provider" },
  async (req, resp) => {
    /* read raw bytes, call acceptWebhook, publish on "accepted", write status */
  },
);
```

**Behaviour:** The handler is deliberately linear and contains no decision that satisfies the
definition of Gateway Logic: read bytes → call `acceptWebhook` → switch on the result kind →
publish on `accepted` → write the status. The switch is a translation from a result kind to a
status code, not a decision about whether the request is genuine.

**Failure modes:** A `Topic.publish` rejection after a successful claim is the one genuinely
awkward case; see "Partial-failure ordering" under Error Handling.

### 10. `@figentra/ai-gateway` — the Paired Package

**Responsibility:** Decide which Provider a model request goes to, when to fall over to the next
one, whether the Budget permits it at all, and what usage to record. Contains all of the AI
Gateway's Gateway Logic.

**Location:** `packages/figentra/ai-gateway/` — product tier, `ts-domain`.

**Folder structure:**

```
packages/figentra/ai-gateway/
├── AGENTS.md                 ← credential table: "none — AWS IAM role, ambient" (criterion 9.2)
├── CHANGELOG.md · LICENSE · README.md
├── package.json              ← "@figentra/ai-gateway"
├── tsconfig.json · vitest.config.ts
├── turbo.jsonc               ← tags: ["tier:lib", "product:figentra"]
├── config/
│   └── ai-gateway.config.ts  ← providers in order, timeouts, budget, rate-limit policy
└── src/
    ├── core/
    │   ├── errors/
    │   │   └── ai-gateway-error.ts
    │   ├── provider.ts       ← ProviderId, ProviderOutcome, AttemptChain
    │   ├── budget.ts         ← Budget, Period, spend arithmetic — pure
    │   ├── usage.ts          ← UsageRecord, CostMicros
    │   ├── __tests__/budget.test.ts
    │   └── index.ts
    ├── application/
    │   ├── commands/
    │   │   ├── forward-model-request.ts
    │   │   ├── __tests__/forward-model-request.test.ts
    │   │   └── __tests__/forward-model-request.properties.test.ts
    │   ├── ports/
    │   │   ├── model-provider.ts    ← the provider-neutral port
    │   │   ├── usage-ledger.ts      ← append + sum over a period
    │   │   ├── clock.ts
    │   │   └── index.ts
    │   └── index.ts
    ├── infrastructure/
    │   ├── providers/
    │   │   ├── bedrock-model-provider.ts  ← the ONLY AWS import in this package
    │   │   ├── __tests__/bedrock-model-provider.test.ts
    │   │   └── index.ts
    │   ├── persistence/
    │   │   ├── sql-usage-ledger.ts
    │   │   ├── __tests__/sql-usage-ledger.test.ts
    │   │   └── index.ts
    │   └── index.ts
    └── index.ts
```

**Interface:**

```typescript
/** A Provider, named but not identified with any vendor. */
export interface ModelProvider {
  readonly id: string;
  /**
   * Forward one request.
   *
   * @param signal aborted by the caller when the configured timeout elapses;
   *               an implementation that ignores it makes criterion 6.5
   *               unsatisfiable.
   * @throws {ProviderError} carrying `retryable: boolean`. A non-retryable
   *         error stops the chain; a retryable one advances it.
   */
  invoke(request: ModelRequest, signal: AbortSignal): Promise<ModelResponse>;
}

/** Append-only usage. The Budget spend is derived from it, never stored beside it. */
export interface UsageLedger {
  append(record: UsageRecord): Promise<void>;
  /** Sum of `costMicros` over every record in the period. Recomputed, not cached. */
  spentInPeriod(periodKey: string): Promise<number>;
}

export type ForwardResult =
  | { readonly kind: "ok"; readonly response: ModelResponse; readonly chain: AttemptChain }
  | { readonly kind: "budget-exhausted"; readonly status: 429 }
  | { readonly kind: "rate-limited"; readonly status: 429; readonly retryAfterMs: number }
  | { readonly kind: "all-providers-failed"; readonly status: 502; readonly chain: AttemptChain };

/**
 * Forward one model request, falling over across the configured Providers.
 *
 * Invariant: exactly one UsageRecord is appended per Provider attempt that was
 * actually forwarded — criterion 6.4 — including attempts that failed or timed out.
 *
 * Invariant: no Provider is invoked once `spentInPeriod` has reached the Budget.
 *
 * Side effects: zero or more `provider.invoke` calls, one `ledger.append` per
 * attempt, one `limiter.check`.
 */
export declare function forwardModelRequest(
  deps: ForwardDeps,
  input: { readonly callerService: string; readonly request: ModelRequest },
): Promise<ForwardResult>;
```

**Behaviour:**

```
function forwardModelRequest(deps, input):
    nowMs = deps.clock.now()

    spent = deps.ledger.spentInPeriod(periodKeyFor(nowMs, deps.budget.period))
    if spent >= deps.budget.limitMicros:
        return budget-exhausted 429                       // criterion 6.3

    decision = deps.limiter.check(input.callerService, nowMs)   // criterion 5.2
    if not decision.allowed:
        return rate-limited 429 with decision.retryAfterMs

    chain = empty
    for provider in deps.providersInConfiguredOrder:
        signal  = abortAfter(deps.timeoutMs)
        started = deps.clock.now()
        try:
            response = provider.invoke(input.request, signal)
            deps.ledger.append(usage(provider.id, "ok", costOf(response), started))
            chain.append((provider.id, "ok"))
            return ok with response and chain              // criterion 6.1 ends here
        catch error:
            outcome = classify(error)                      // "timeout" | "retryable" | "fatal"
            deps.ledger.append(usage(provider.id, outcome, costOf(error), started))
            chain.append((provider.id, outcome))
            if outcome is "fatal":
                break                                      // do not try the next one
            continue                                       // timeout is retryable — 6.5

    return all-providers-failed 502 with chain             // criterion 6.2
```

Two decisions worth naming. The budget is checked _before_ the rate limit because an exhausted
budget is a state the caller cannot fix by waiting the `Retry-After` period, and reporting the
cheaper-to-fix condition first would be misleading. And a usage record is appended for _failed_
attempts as well as successful ones, because a provider that fails after consuming tokens has
still cost money — a ledger that records only successes under-reports exactly when the system is
misbehaving.

**Failure modes:** A ledger that cannot be read fails closed — the request is rejected 503 rather
than forwarded without a budget check, because forwarding with an unknown spend is how a budget
stops being a budget. A ledger that cannot be _appended to_ after a successful provider call does
not discard the response; it logs the loss and returns the response. That asymmetry is
deliberate and is stated in the partial-failure ordering below.

### 11. `@figentra/service-ai-gateway` — the Runtime Member

**Responsibility:** Declare the Encore service and its internal endpoint, construct the Bedrock
adapter and the ledger, delegate to `@figentra/ai-gateway`.

**Location:** `services/figentra/ai-gateway/`

**Folder structure:**

```
services/figentra/ai-gateway/
├── AGENTS.md · CHANGELOG.md · LICENSE · README.md
├── package.json              ← "@figentra/service-ai-gateway"
├── tsconfig.json · vitest.config.ts
├── turbo.jsonc               ← tags: ["tier:service", "product:figentra"]
├── encore.service.ts
├── config.ts
├── db.ts                     ← new SQLDatabase("ai_gateway", …)
├── migrations/
│   └── 1_create_ai_usage.up.sql
├── api/
│   ├── complete.ts           ← api({ expose: false }) — callable only in-application
│   └── __tests__/complete.test.ts
└── composition.ts
```

**Behaviour:** `expose: false` is the decision that makes Requirement 9 cheap. The AI Gateway is
reachable only from inside the Figentra application, so it needs no External Caller
authentication, and Bedrock is reached through the task's ambient IAM role — the AWS SDK's
default credential chain reads it from the runtime environment, so **there is no provider
credential for this service to hold, name or leak** (criterion 9.1, satisfied by having nothing
to satisfy it with). Its `AGENTS.md` credential table says so explicitly rather than being empty.

### 12. Repository check changes

**Responsibility:** Make the arrangement above fail a gate rather than a review.

**Location:** four existing files; no new member.

**Folder structure:**

```
turbo.jsonc                              ← boundaries.tags gains the product axis
tools/scripts/validate-repository.mjs    ← three new checks + a --member mode
tools/scaffold/scaffold.mjs              ← --check runs the Validator per member
tools/scaffold/templates/services/encore/
├── encore.service.ts                    ← stale comment: names services/encore.app
├── package.json                         ← lint/format globs: tests → __tests__
├── turbo.jsonc                          ← gains "product:figentra"
├── tests/config.test.ts                 ← MOVED to __tests__/config.test.ts (ADR-0034)
└── manifest.json                        ← tasks unchanged
package.json                             ← verify gains `turbo boundaries`
.agents/rules/secrets.md                 ← records Encore secret() as the mechanism
```

**Interface — the product axis in `turbo.jsonc`:**

```jsonc
"boundaries": {
  "tags": {
    "product:figentra":   { "dependencies": { "deny": ["product:academorix"] } },
    "product:academorix": { "dependencies": { "deny": ["product:figentra"] } },
    "tier:lib":           { "dependencies": { "deny": ["tier:service", "tier:app"] } }
    // …existing tier rules unchanged
  }
}
```

A `packages/os/*` member carries **no** product tag, and a product member carries exactly one
beside its tier tag. `checkTurboTag` in the Validator counts only tags beginning `tier:`, so a
second tag is already legal. Criterion 2.2 — a Platform Package depending on a Product Tree
member — is covered because a `packages/os/*` member with no product tag that depends on a
`product:figentra` member is caught by a `packages/os` rule the Validator owns (below), since a
deny list cannot express "deny every product tag" without naming them all. See Open Question 3.

**Interface — the Validator's new checks:**

```
MISSING_ENCORE_APP        services/<product>/ holds a member but no encore.app.
                          Diagnostic names the exact missing path.         (criterion 1.4)

SERVICE_WITHOUT_PACKAGE   services/<product>/<name>/ exists and
                          packages/<product>/<name>/ does not.             (criterion 3.4, ADR-0031)

ENCORE_SERVICE_UNDER_APPS apps/**/encore.service.ts exists. Diagnostic names
                          tier:service and services/<product>/.            (criterion 1.7)

PLATFORM_IMPORTS_PRODUCT  a packages/os/* package.json declares a
                          workspace dependency on @<product>/*.            (criterion 2.2)
```

```
node tools/scripts/validate-repository.mjs --member <absolute-dir> [--as <workspace-rel-path>]
```

`--member` runs the per-member checks (`checkReadmeAndAgents`, `checkChangelogAndLicense`,
`checkTurboTag`, `checkPackageJson`, `checkDocStandard`) against a directory outside the
repository, treating it as if it sat at `--as`. Root-inventory and ADR-index checks are skipped —
they are properties of the repository, not of a member. This is the mode `scaffold --check`
needs, and its absence is why `scaffold --check` reported clean while a real member failed on
arrival.

**Behaviour:** `checkAllTemplates` step 6 replaces its `doc-standard.mjs` call with the Validator
in `--member` mode, for **every** artifact root rather than only `packages/os`, and reports the
Validator's own violation lines rather than a count.

**Failure modes:** The Validator is dependency-free by design (`node:` builtins only) and runs
before `pnpm install` in CI. `--member` must not break that: it reads files and spawns nothing.

### The placement decision: Paired Package, not a directory inside the service

This is the one thing the requirements deliberately left open — criterion 3.1 through 3.4 are
written as behaviour so they hold either way — and it is decided here as **the Paired Package**.

**ADR-0031 §1 is not ambiguous on the point that matters.** "A service without a package is a
finding, because it means the logic went into the runtime." Its division-of-labour table gives
the service "wiring: the runtime's entry point, its configuration, its infrastructure
declarations, its deployment" and denies it "business rules, domain types, use cases". The
reading that a gateway is "mostly wiring" is a claim about _proportion_, not about _kind_: it
observes that a gateway has more wiring than a typical service, which is true and does not make
its non-wiring part into wiring. Signature verification is not an entry point. Budget accounting
is not a configuration read. Provider fallback is not a deployment declaration.

**ADR-0033 already resolved the tension, in writing.** Its References section reads: "ADR-0031 —
service and package pairing; **a gateway's logic still belongs in a package**." That sentence was
written by the ADR that created the member type in question, one day before this design. Treating
the conflict as open after that would be re-deciding something already decided.

**The mechanical argument is the one that settles it anyway.** `.oxlintrc.jsonc` denies
`encore.dev` and `encore.dev/*` to `packages/*/*/src/core/**` and `packages/*/*/src/application/**`.
Logic in a Paired Package therefore _cannot_ acquire a runtime dependency without failing
`pnpm lint`. The same logic in `services/figentra/webhook-gateway/internal/` is governed by no
such rule — `.oxlintrc.jsonc` has no `services/**` layer block — so Requirement 3 would be held
up by review alone, on exactly the four behaviours (`verify`, replay, fallback, budget) that this
spec classifies as critical risk. A requirement whose only enforcement is a reviewer's attention
is the requirement most likely to be quietly false.

**ADR-0031 does not need amending.** What it needs is the check its own Consequences section
already names — "Enforcing 'a service directory has a sibling package directory' is a tractable
structural check and is the obvious next one to write" — which this design writes as
`SERVICE_WITHOUT_PACKAGE`. That converts criterion 3.4's "THE Reviewer SHALL record the finding
against ADR-0031" from a request for vigilance into a gate, for the structural half of it. The
semantic half — a decision that satisfies the definition of Gateway Logic sitting in a Runtime
Member — remains a review judgement, and is raised as Open Question 1.

**Cost, stated honestly.** Four members instead of two. A reader tracing a webhook opens
`services/figentra/webhook-gateway/api/receive.ts` and then
`packages/figentra/webhook-gateway/src/application/commands/accept-webhook.ts`. That is one extra
hop, paid at reading time. The alternative is paid every time any of the four critical behaviours
needs a test that does not start a server.

## Data Model

Two tables, one per Runtime Member, in two separate Encore `SQLDatabase` instances. Neither
gateway reads the other's database.

```mermaid
erDiagram
    WEBHOOK_DELIVERY {
        text provider_id PK
        text delivery_id PK
        timestamptz received_at
    }
    AI_USAGE {
        uuid id PK
        text request_id
        text period_key
        text provider_id
        text outcome
        bigint cost_micros
        timestamptz recorded_at
    }
```

**`webhook_delivery`** — owned by `services/figentra/webhook-gateway`.

| Field         | Type          | Nullable | Meaning                                                                                                             | Mutable after write                                                    |
| ------------- | ------------- | -------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `provider_id` | `text`        | no       | Which Provider sent the delivery. Part of the key because two Providers may independently use the same delivery id. | no — it is half the identity                                           |
| `delivery_id` | `text`        | no       | The Provider's own unique identifier for this delivery. What makes a redelivery recognisable.                       | no — it is half the identity                                           |
| `received_at` | `timestamptz` | no       | When this repository first accepted the delivery. The Replay Window is measured from it, and pruning uses it.       | no — mutating it would move the window under a delivery already judged |

Primary key `(provider_id, delivery_id)`. The claim is `INSERT … ON CONFLICT DO NOTHING`
returning the affected row count: one means "recorded", zero means "duplicate". That is what
makes Property 11 hold under concurrency without an application-level lock — the uniqueness
constraint is the arbiter, not a read-then-write.

**`ai_usage`** — owned by `services/figentra/ai-gateway`. Append-only.

| Field         | Type          | Nullable | Meaning                                                                                                                                                                                  | Mutable after write                      |
| ------------- | ------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `id`          | `uuid`        | no       | Row identity. Supplied by the caller so the append is idempotent under retry.                                                                                                            | no                                       |
| `request_id`  | `text`        | no       | The inbound request this attempt belongs to. Several rows share one value when the chain fell over.                                                                                      | no                                       |
| `period_key`  | `text`        | no       | The Budget period this attempt is charged to, derived from `recorded_at` at write time so the charge does not move when the period definition changes.                                   | no — a moved charge is a changed history |
| `provider_id` | `text`        | no       | Which Provider was attempted. Criterion 6.4's "Provider identity".                                                                                                                       | no                                       |
| `outcome`     | `text`        | no       | `ok` · `retryable` · `timeout` · `fatal`. Criterion 6.4's "outcome".                                                                                                                     | no                                       |
| `cost_micros` | `bigint`      | no       | Cost attributed to this attempt, in millionths of the accounting unit. Integer, because floating-point money that is summed is money that drifts. Zero for an attempt that cost nothing. | no                                       |
| `recorded_at` | `timestamptz` | no       | When the attempt completed.                                                                                                                                                              | no                                       |

There is no `budget_spend` column anywhere. The spend is `SUM(cost_micros) WHERE period_key = ?`,
recomputed on each check. A stored balance beside an append-only ledger is a second source of
truth for the same fact, and the two disagree the first time a write is lost.

### Migrations

Two migrations, each the first for its database, so neither is applied while a previous version
of the code runs.

1. `services/figentra/webhook-gateway/migrations/1_create_webhook_delivery.up.sql` — creates the
   table with its composite primary key and an index on `received_at` for pruning.
2. `services/figentra/ai-gateway/migrations/1_create_ai_usage.up.sql` — creates the table with an
   index on `(period_key)` for the spend sum and on `(request_id)` for chain reconstruction.

Pruning `webhook_delivery` beyond the Replay Window is a scheduled delete, not a migration. It is
safe at any time: deleting a row older than the window can only turn a delivery that would have
been judged a duplicate into one that is judged new, and by definition that delivery is outside
the window where duplicate-detection was promised.

## Correctness Properties

Property 1: One application manifest per product with a service member

For every directory `services/<product>/` that contains at least one workspace member, a file
`services/<product>/encore.app` exists; and for every such directory where it does not exist, the
Validator produces at least one diagnostic whose text contains the absolute path of the missing
manifest.

**Validates: Requirements 1.1, 1.4, 2.3**

Property 2: The manifest is the sole gateway configuration site

For every file tracked in this repository other than `services/<product>/encore.app`, that file
declares neither a cross-origin policy nor a `Gateway` construction for `<product>`; equivalently,
for each product, the number of files declaring its CORS policy or its gateway is exactly one.

**Validates: Requirements 1.2**

Property 3: Every exposed endpoint is reached through its own product's gateway

For every endpoint declared with `expose: true` by a member under `services/<product>/`, the
endpoint is reachable through the application declared by `services/<product>/encore.app` and
through no other product's application.

**Validates: Requirements 1.3**

Property 4: No Encore service under `apps/`

For every member directory matched by the `apps/*` or `apps/*/*` workspace globs, that directory
and its descendants contain no `encore.service.ts`; and for any tree where one is present, the
Validator produces a diagnostic whose text contains both `tier:service` and the required
`services/<product>/` location.

**Validates: Requirements 1.7**

Property 5: No dependency edge between Product Trees

For any two workspace members `A` and `B` whose paths begin `packages/<p>/`, `services/<p>/` or
`apps/<p>/` with different `<p>`, there is no path in the workspace dependency graph from `A` to
`B`; and the Boundary Check reports a violation for any declared dependency that would create
one. Consequently the only route by which `A` obtains data owned by `B` is a call across a network
boundary to `B`'s product gateway.

**Validates: Requirements 2.1, 2.4**

Property 6: No platform member depends on a product member

For every member under `packages/os/` or `packages/tooling/`, the transitive closure of its
workspace dependencies contains no member under `packages/<product>/`, `services/<product>/` or
`apps/<product>/`; and a declared dependency that would create one is reported as a violation.

**Validates: Requirements 2.2**

Property 7: Gateway Logic executes with no socket and no Provider

For every exported function of `packages/figentra/ai-gateway/src/{core,application}/**` and
`packages/figentra/webhook-gateway/src/{core,application}/**`, invoking that function with
in-memory adapters for all of its declared ports produces its result without opening, binding or
connecting any network socket and without any Provider process being reachable. Equivalently: no
module under those two directory sets has `encore.dev`, `node:http`, `node:net`, `node:https` or
an AWS SDK package in its transitive import graph.

**Validates: Requirements 3.1, 3.2**

Property 8: A Runtime Member contains only wiring

For every file under `services/figentra/ai-gateway/` and `services/figentra/webhook-gateway/`,
every top-level statement is one of: an Encore primitive declaration, a configuration read, an
adapter construction, a delegation to the member's Paired Package, or a total translation from a
Paired Package result kind to a transport-level status — and none is a branch on a signature, a
replay decision, a budget comparison or a Provider selection. Every such member additionally has
a sibling `packages/<product>/<name>/`, and the absence of one is reported by the Validator.

**Validates: Requirements 3.3, 3.4**

Property 9: Verification strictly precedes body interpretation

For any inbound delivery, on every execution path through `acceptWebhook`, no byte of the request
body is decoded, parsed, indexed into, or copied into any value observable outside the function
before `verifySignature` has returned `verified: true`. Falsification: any trace in which a JSON
parse, a field read, or an event construction is observed before the verification call returns
truthfully.

**Validates: Requirements 4.1**

Property 10: An unverifiable delivery is rejected and publishes nothing

For any delivery whose Signature header is absent, malformed, outside the configured tolerance,
or does not equal the digest computed over the canonical payload under the Provider's current
signing secret, `acceptWebhook` returns a rejection carrying status 401 and the number of events
published as a result of that delivery is zero — for every body, every header set, and every
Provider registration.

**Validates: Requirements 4.2, 4.3**

Property 11: Exactly one event per delivery id within the Replay Window

For any multiset of deliveries sharing one `(providerId, deliveryId)` pair, all verifying
successfully and all arriving within the Replay Window, in any arrival order and at any degree of
concurrency, the total number of events published is exactly one; every delivery other than the
one that published receives status 200. For any two deliveries differing in either `providerId` or
`deliveryId` and both verifying, two events are published.

**Validates: Requirements 4.4, 4.5**

Property 12: Signature comparison time is independent of the differing byte

For any pair of digests of equal length, the wall-clock time taken by the comparison inside
`verifySignature` has no statistically detectable dependence on the index of their first differing
byte. Falsification: a measurable monotone relationship between that index and the measured
duration over a sufficient sample.

**Validates: Requirements 4.6**

Property 13: Every limited caller is evaluated against the policy

For every request arriving at an endpoint declared `expose: true` in a product application, and
for every model request arriving at the AI Gateway from a calling service, exactly one Rate Limit
Decision is computed for the caller's key before any handler body or any Provider invocation runs.
No caller key is exempt.

**Validates: Requirements 5.1, 5.2**

Property 14: A denied request reports a wait that is sufficient

For any caller key and any sequence of request instants, whenever a Rate Limit Decision is
`allowed: false` with `retryAfterMs = r`, the response carries status 429 and states a retry
period of at least `r` milliseconds; and a request from the same key at any instant at least `r`
milliseconds later, with no intervening requests, is allowed.

**Validates: Requirements 5.3**

Property 15: One rate-limiting implementation

For every member in this repository, any rate-limiting decision it makes is produced by a call
into `@stackra/rate-limit`; the number of modules outside that package computing a token count, a
window boundary or a retry period is zero.

**Validates: Requirements 5.4**

Property 16: An absent policy forwards everything

For any sequence of requests from any set of caller keys at any instants, while the configured
policy is `{ kind: "none" }`, every request is forwarded, no request receives 429, and the
rate-limit store is not consulted — including sequences whose arrival rate exceeds any finite
bound.

**Validates: Requirements 5.5**

Property 17: The chain advances on every retryable outcome

For any configured Provider list and any assignment of outcomes to those Providers, the Providers
invoked by one `forwardModelRequest` are a prefix of the configured order; that prefix ends at the
first Provider whose outcome is `ok` or `fatal`, or at the end of the list; and every Provider in
the prefix other than the last had a retryable outcome.

**Validates: Requirements 6.1**

Property 18: Exhausting the chain reports every Provider attempted

For any configured Provider list in which every Provider returns an error for one request, the
result carries status 502 and an Attempt Chain whose entries are exactly the Providers invoked, in
invocation order, each paired with its outcome — no Provider omitted, none listed that was not
invoked.

**Validates: Requirements 6.2**

Property 19: No Provider is invoked once the Budget is reached

For any sequence of forwarded requests within one Budget period, once the sum of `cost_micros`
over that period's usage records has reached the configured limit, the number of subsequent
Provider invocations in that period is zero and every subsequent request receives status 429 —
for every ordering of the requests and every cost distribution.

**Validates: Requirements 6.3**

Property 20: One usage record per forwarded attempt, and the spend is its sum

For any sequence of `forwardModelRequest` calls, the number of usage records bearing a given
`request_id` equals the number of Providers invoked for that request; each record carries the
invoked Provider's identity and that attempt's outcome; and the spend reported for any period
equals the sum of `cost_micros` over exactly the records whose `period_key` is that period.

**Validates: Requirements 6.4**

Property 21: A timed-out attempt is abandoned and classified retryable

For any Provider attempt whose elapsed time reaches the configured timeout, the attempt's
`AbortSignal` is aborted, no response from that attempt is used, its outcome is recorded as
`timeout`, and the chain advances exactly as it would for any other retryable outcome — for every
timeout value and every Provider position in the list.

**Validates: Requirements 6.5**

Property 22: Every platform package created here has an importing consumer

For every member this spec adds under `packages/os/`, at least one member under
`packages/figentra/` or `services/figentra/` added or changed by this same spec declares it as a
dependency and imports at least one of its exported symbols. Falsification: a
`packages/os/*` member added by this spec with zero importers in the same change.

**Validates: Requirements 7.2, 7.3**

Property 23: One signature-verification implementation

For every module in this repository, the number of modules outside `packages/os/webhooks/src/`
that compute an HMAC or compare a presented digest to a computed one is zero; every verification
call site reaches `verifySignature`.

**Validates: Requirements 7.4**

Property 24: Event definitions are transport-free

For every module under `packages/os/events/src/` and under any `src/core/events/` directory, the
transitive import graph contains no transport package — no `encore.dev`, no HTTP client, no broker
SDK. Consequently, for any event definition, an envelope built from a given payload is identical
whichever transport later carries it.

**Validates: Requirements 7.5**

Property 25: A generated member passes the Validator unedited

For every template kind and every artifact root that kind declares, generating a member into a
fresh directory and running the Validator against that directory, with no edit of any generated
file, yields zero violations; and `pnpm scaffold:check` performs exactly this evaluation for every
such (kind, root) pair rather than for a subset of them.

**Validates: Requirements 8.1, 8.3**

Property 26: No meaningless dot-file reaches a generated member

For every template kind and every file present in that template whose name begins with a period
and which carries no meaning to a generated member, the generated member does not contain it; and
for every generated member, the set of dot-files present is a subset of the dot-files the template
intends.

**Validates: Requirements 8.2**

Property 27: A failing template fails the check, by name

For every template kind and artifact root whose generated member yields at least one Validator
violation, `pnpm scaffold:check` exits with a non-zero status and its output contains both the
kind's identifier and the text of at least one violation — not merely a count of violations.

**Validates: Requirements 8.4**

Property 28: The reported counts equal the counts performed

For every successful `pnpm scaffold:check` run, the number of templates it reports equals the
number of template directories under `tools/scaffold/templates/` that carry a `manifest.json`, and
the number of template-and-root combinations it reports equals the sum, over those templates, of
the length of each template's `artifactRoots` (or one, where only `artifactRoot` is declared).
Falsification: any run whose reported number differs from the number recomputed from the template
directory.

**Validates: Requirements 8.5**

Property 29: A required credential is read from the environment, never from the tree

For every credential either Gateway requires, the value is obtained at runtime from the process
environment — via Encore's `secret()` for a named secret, or via the ambient IAM role for AWS —
and for no such credential does any tracked file in this repository contain its value or any
encoding of it.

**Validates: Requirements 9.1**

Property 30: Every required credential is named in the member's own `AGENTS.md`

For every Gateway member, the set of credential key names its code reads equals the set of
credential key names listed in that member's `AGENTS.md`; a member requiring none states that
explicitly rather than omitting the section.

**Validates: Requirements 9.2**

Property 31: No credential value exists anywhere in the tree

For every file tracked in this repository — source, test, fixture, snapshot, documentation or
configuration — the file contains no credential value; and a change introducing one is rejected
before merge.

**Validates: Requirements 9.3**

Property 32: A rejection log discloses neither the presented Signature nor any credential

For any rejected request and any log record emitted as a consequence of that rejection, no field
of the record at any nesting depth contains the presented Signature, the computed digest, a
signing secret or any other credential value — for every field name, including nested objects and
arrays, and including the record's rendered message string.

**Validates: Requirements 9.4**

Property 33: A backend that does not answer in time yields 504

For any request routed to a service behind the API Gateway where the service produces no response
within the configured timeout, the caller receives status 504, and the caller never receives a
partial or a later response for that request.

**Validates: Requirements 10.2**

### Requirement coverage

| Requirement | Criterion | Classification | Covered by                                             |
| ----------- | --------- | -------------- | ------------------------------------------------------ |
| 1           | 1.1       | Universal      | Property 1                                             |
| 1           | 1.2       | Universal      | Property 2                                             |
| 1           | 1.3       | Universal      | Property 3                                             |
| 1           | 1.4       | Universal      | Property 1                                             |
| 1           | 1.5       | Example        | Testing Strategy, case `ai-gateway-tier-tag`           |
| 1           | 1.6       | Example        | Testing Strategy, case `webhook-gateway-tier-tag`      |
| 1           | 1.7       | Universal      | Property 4                                             |
| 2           | 2.1       | Universal      | Property 5                                             |
| 2           | 2.2       | Universal      | Property 6                                             |
| 2           | 2.3       | Universal      | Property 1                                             |
| 2           | 2.4       | Universal      | Property 5                                             |
| 3           | 3.1       | Universal      | Property 7                                             |
| 3           | 3.2       | Universal      | Property 7                                             |
| 3           | 3.3       | Universal      | Property 8                                             |
| 3           | 3.4       | Universal      | Property 8                                             |
| 4           | 4.1       | Universal      | Property 9                                             |
| 4           | 4.2       | Universal      | Property 10                                            |
| 4           | 4.3       | Universal      | Property 10                                            |
| 4           | 4.4       | Universal      | Property 11                                            |
| 4           | 4.5       | Universal      | Property 11                                            |
| 4           | 4.6       | Universal      | Property 12                                            |
| 5           | 5.1       | Universal      | Property 13                                            |
| 5           | 5.2       | Universal      | Property 13                                            |
| 5           | 5.3       | Universal      | Property 14                                            |
| 5           | 5.4       | Universal      | Property 15                                            |
| 5           | 5.5       | Universal      | Property 16                                            |
| 6           | 6.1       | Universal      | Property 17                                            |
| 6           | 6.2       | Universal      | Property 18                                            |
| 6           | 6.3       | Universal      | Property 19                                            |
| 6           | 6.4       | Universal      | Property 20                                            |
| 6           | 6.5       | Universal      | Property 21                                            |
| 7           | 7.1       | Example        | Testing Strategy, case `six-platform-packages-present` |
| 7           | 7.2       | Universal      | Property 22                                            |
| 7           | 7.3       | Universal      | Property 22                                            |
| 7           | 7.4       | Universal      | Property 23                                            |
| 7           | 7.5       | Universal      | Property 24                                            |
| 8           | 8.1       | Universal      | Property 25                                            |
| 8           | 8.2       | Universal      | Property 26                                            |
| 8           | 8.3       | Universal      | Property 25                                            |
| 8           | 8.4       | Universal      | Property 27                                            |
| 8           | 8.5       | Universal      | Property 28                                            |
| 9           | 9.1       | Universal      | Property 29                                            |
| 9           | 9.2       | Universal      | Property 30                                            |
| 9           | 9.3       | Universal      | Property 31                                            |
| 9           | 9.4       | Universal      | Property 32                                            |
| 10          | 10.1      | Example        | Testing Strategy, case `api-gateway-overhead-budget`   |
| 10          | 10.2      | Universal      | Property 33                                            |
| 10          | 10.3      | Example        | Testing Strategy, case `verification-latency-budget`   |

**Counted, not asserted:** 48 rows above; 48 criteria in `requirements.md`
(7 + 4 + 4 + 6 + 5 + 5 + 5 + 5 + 4 + 3). 33 Properties, numbered 1 to 33 with no gap; 5
example-level cases.

### Which platform packages this spec creates, and which it defers

Criterion 7.1 names six capabilities; ADR-0007 names 37 members. Created here, each with its
named consumer (criterion 7.2):

| Created               | ADR-0007 wave | Named consumer in this change                                                                  |
| --------------------- | ------------- | ---------------------------------------------------------------------------------------------- |
| `@stackra/config`     | 1             | `services/figentra/{ai,webhook}-gateway/config.ts`; both Paired Packages' `config/*.config.ts` |
| `@stackra/logger`     | 2             | both Runtime Members; the redaction criterion 9.4 depends on                                   |
| `@stackra/http`       | 2             | both Runtime Members — `./encore` for the middleware and raw body, `.` for status shaping      |
| `@stackra/events`     | 2             | `packages/figentra/webhook-gateway/src/core/events/`; the Runtime Member's `Topic` adapter     |
| `@stackra/rate-limit` | 3             | `@stackra/http/encore` middleware; `@figentra/ai-gateway`'s `forwardModelRequest`              |
| `@stackra/webhooks`   | 3             | `@figentra/webhook-gateway`'s `acceptWebhook`                                                  |

Deferred, with the reason:

| Deferred                           | Why no consumer here                                                                                                                                                                                                                               |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `crypto`                           | `node:crypto`'s `createHmac` and `timingSafeEqual` are sufficient, and criterion 7.4 makes `@stackra/webhooks` the sole verification implementation regardless. Creating it would add a member whose only importer is one other member's one file. |
| `auth`, `identity`                 | Declared out of scope by `requirements.md`. A stub is the thing everything is then built against.                                                                                                                                                  |
| `metrics`, `health`                | The AI Gateway's usage record is a domain fact in `@figentra/ai-gateway/src/core/usage.ts`, not a metrics primitive; Encore supplies liveness. No consumer.                                                                                        |
| `cache`                            | The rate-limit and replay stores are ports with SQL and in-memory adapters. A distributed cache adapter is the first thing `cache` would be for — see Open Question 9.                                                                             |
| `contracts`, `metadata`, `testing` | Already exist; consumed, not created.                                                                                                                                                                                                              |
| the remaining 26                   | No consumer in this spec. ADR-0007's own rule: scaffold a wave when something needs it.                                                                                                                                                            |

## Error Handling

### Error hierarchy

```mermaid
graph TD
    E[Error] --> WE["WebhooksError<br/>code: WH_*"]
    E --> RE["RateLimitError<br/>code: RL_*"]
    E --> WG["WebhookGatewayError<br/>code: WHGW_*"]
    E --> AG["AiGatewayError<br/>code: AIGW_*"]
    WE --> WE1["SignatureInvalidError<br/>WH_SIGNATURE_INVALID"]
    WE --> WE2["SchemeUnknownError<br/>WH_SCHEME_UNKNOWN"]
    RE --> RE1["StoreUnavailableError<br/>RL_STORE_UNAVAILABLE"]
    WG --> WG1["UnknownProviderError<br/>WHGW_UNKNOWN_PROVIDER"]
    WG --> WG2["ReplayStoreUnavailableError<br/>WHGW_REPLAY_UNAVAILABLE"]
    WG --> WG3["BodyTooLargeError<br/>WHGW_BODY_TOO_LARGE"]
    AG --> AG1["BudgetExhaustedError<br/>AIGW_BUDGET_EXHAUSTED"]
    AG --> AG2["AllProvidersFailedError<br/>AIGW_ALL_PROVIDERS_FAILED"]
    AG --> AG3["ProviderError<br/>AIGW_PROVIDER — carries retryable"]
    AG --> AG4["LedgerUnavailableError<br/>AIGW_LEDGER_UNAVAILABLE"]
```

```typescript
/** Base for every error a Paired Package raises. A caller branches on `code`, never on message. */
export abstract class WebhookGatewayError extends Error {
  abstract readonly code: `WHGW_${string}`;
  /** Fields safe to log. Never contains a signature, a digest or a secret. */
  abstract readonly logFields: Readonly<Record<string, string | number>>;
}
```

The `logFields` member is not decoration: it is how Property 32 is held structurally. A logger
handed an error logs `error.logFields`, and an error type that has no place to put a digest
cannot leak one.

| Failure                                            | Detection                                   | Response                                                           | Caller sees                                               | Retryable                    |
| -------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------- | ---------------------------- |
| Signature absent / malformed / stale / mismatched  | `verifySignature` returns `verified: false` | Reject before parsing; publish nothing                             | 401 `WHGW_SIGNATURE_INVALID`                              | No                           |
| Unknown `:provider` path segment                   | registry lookup misses                      | Reject before any HMAC work                                        | 404 `WHGW_UNKNOWN_PROVIDER`                               | No                           |
| Body exceeds the configured cap                    | `readRawBody` hits `maxBytes`               | Reject before verification                                         | 413 `WHGW_BODY_TOO_LARGE`                                 | No                           |
| Delivery already recorded in the window            | `recordIfAbsent` returns `duplicate`        | Acknowledge; publish nothing                                       | 200                                                       | n/a — the Provider must stop |
| Replay store unreachable                           | store rejects                               | **Fail closed**: reject, publish nothing                           | 503 `WHGW_REPLAY_UNAVAILABLE`                             | Yes — the Provider retries   |
| `Topic.publish` rejects after a successful claim   | publish rejects                             | Reject so the Provider retries; the claim is _not_ rolled back     | 500                                                       | Yes — see ordering below     |
| Rate-limit store unreachable                       | store rejects                               | **Fail closed**: deny                                              | 429 `RL_STORE_UNAVAILABLE`, `Retry-After` from the policy | Yes                          |
| Caller over the limit                              | decision `allowed: false`                   | Deny before the handler body                                       | 429 with `Retry-After`                                    | Yes, after the stated period |
| Usage ledger unreadable (budget check)             | `spentInPeriod` rejects                     | **Fail closed**: reject, invoke no Provider                        | 503 `AIGW_LEDGER_UNAVAILABLE`                             | Yes                          |
| Usage ledger unwritable after a successful attempt | `append` rejects                            | **Fail open**: log the lost record at `error`, return the response | 200 with the response                                     | No                           |
| Provider returns a retryable error                 | `ProviderError.retryable === true`          | Record usage, advance the chain                                    | eventually 200 or 502                                     | internally, yes              |
| Provider exceeds the timeout                       | `AbortSignal` fires                         | Abandon, record outcome `timeout`, advance the chain               | eventually 200 or 502                                     | internally, yes              |
| Every Provider errors                              | chain exhausted                             | Reject, reporting the chain                                        | 502 `AIGW_ALL_PROVIDERS_FAILED` with `attempted`          | Caller's choice              |
| Budget for the period exhausted                    | derived spend ≥ limit                       | Reject before any Provider call                                    | 429 `AIGW_BUDGET_EXHAUSTED`                               | Not within the period        |
| Service behind the API Gateway does not answer     | Encore's configured timeout                 | Reject                                                             | 504                                                       | Caller's choice              |

Two fail-closed/fail-open choices are asymmetric on purpose. A **rate limiter that cannot read
its store denies**, because a limiter that opens under load stops being an abuse control exactly
when abuse is happening. A **usage ledger that cannot record an already-successful call returns
the response anyway**, because the money was already spent and discarding a paid-for answer
converts a bookkeeping failure into a user-visible one; the loss is logged at `error` and is
visible as a gap between provider billing and the ledger.

**Partial-failure ordering.** There is no distributed transaction anywhere in this design. The
inbound webhook path performs its side effects in this order, and every prefix leaves a
reconcilable state:

1. Read raw bytes — no side effect.
2. Verify the Signature — no side effect. _Prefix state: nothing happened._
3. Claim `(providerId, deliveryId)` in `webhook_delivery`. _Prefix state: the delivery is claimed
   but no event exists. Reconciled by the Provider's own retry, which will be seen as a duplicate
   and acknowledged — so a claim without a publish loses the event._ This is the one real risk,
   and it is accepted rather than hidden: the alternative ordering, publishing before claiming,
   trades a rare lost event for a routine duplicated one, and Property 11 says exactly-once.
   The mitigation is that the claim and the publish are adjacent with nothing between them, and
   that a publish failure is logged with the `deliveryId` so the delivery is recoverable by hand.
   See Open Question 10 — an outbox row written in the same transaction as the claim is the
   standard fix, and it needs a decision this spec has not been given.
4. Publish exactly one event.
5. Write the response status.

The AI Gateway's ordering is: derive spend → check limit → for each Provider, invoke then append
usage. A crash between an invocation and its append loses one usage record, which under-reports
spend; the ledger is append-only and the sum is recomputed, so a later reconciliation against
provider billing detects the gap. A crash after the append and before the response loses the
answer, which the caller retries — costing one duplicate invocation, correctly recorded twice.

## Testing Strategy

Every test lives in a `__tests__/` directory inside the folder holding the code it tests
(ADR-0034). **No member created or changed by this spec has a root `tests/` directory**, and the
Encore service template's existing `tests/config.test.ts` moves to `__tests__/config.test.ts` as
part of the template fix, with its `lint`/`format` globs updated in the same change.

### Property-based tests

| Property    | Generator / domain                                                                                                                                             | Assertion                                                                                           |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Property 1  | synthesised `services/<product>/` trees with and without `encore.app`                                                                                          | Validator verdict matches manifest presence; the diagnostic contains the missing path               |
| Property 2  | the tracked file set                                                                                                                                           | exactly one file per product declares CORS or a gateway                                             |
| Property 3  | the endpoint inventory parsed from each service's `api(...)` declarations                                                                                      | every `expose: true` endpoint maps to its own product's application                                 |
| Property 4  | synthesised `apps/` trees, some containing `encore.service.ts`                                                                                                 | Validator rejects precisely those, naming `tier:service`                                            |
| Property 5  | every ordered pair of members in different product trees                                                                                                       | no dependency edge; `turbo boundaries` exits non-zero on an injected edge                           |
| Property 6  | every `packages/os/*` member × every product member                                                                                                            | no edge in the transitive closure                                                                   |
| Property 7  | the import graph of both Paired Packages' `core` and `application`                                                                                             | no runtime or SDK module reachable; every exported function runs to completion with in-memory ports |
| Property 8  | every top-level statement in both Runtime Members                                                                                                              | each classifies as wiring; every service dir has a sibling package dir                              |
| Property 9  | random bodies × random header sets, with a parse-detecting body proxy                                                                                          | the proxy records no access before verification returns                                             |
| Property 10 | random `(body, secret, presented digest)` triples where the digest is not the correct one — including correct-prefix digests and correct-length random digests | status 401 and zero published events, always                                                        |
| Property 11 | random delivery multisets with duplicated ids, shuffled order, and concurrent submission against a real Postgres store                                         | exactly one publish per `(providerId, deliveryId)` in the window                                    |
| Property 12 | pairs of digests whose first differing byte index is drawn uniformly over the digest length, ≥ 10⁴ samples                                                     | no monotone relationship between index and measured duration above the noise floor                  |
| Property 13 | random request streams across random caller keys                                                                                                               | one decision computed per request, before the handler body                                          |
| Property 14 | random `(policy, instant sequence)` pairs                                                                                                                      | on denial, the stated period ≥ `retryAfterMs`; a request that period later is allowed               |
| Property 15 | the module graph                                                                                                                                               | zero token/window/retry arithmetic outside `@stackra/rate-limit`                                    |
| Property 16 | request bursts of unbounded rate under `{ kind: "none" }` with an exploding store stub                                                                         | every request forwarded; the store stub is never called                                             |
| Property 17 | random provider lists × random outcome assignments                                                                                                             | invoked set is a prefix; it ends at the first `ok` or `fatal`                                       |
| Property 18 | provider lists where every outcome is an error                                                                                                                 | chain equals the invoked list, in order, with no omission or addition                               |
| Property 19 | random cost sequences crossing the limit at a random point                                                                                                     | zero invocations after the crossing; every later request 429                                        |
| Property 20 | random call sequences                                                                                                                                          | record count per `request_id` equals invocations; period spend equals the recomputed sum            |
| Property 21 | random timeout values × providers that sleep past them                                                                                                         | signal aborted, outcome `timeout`, chain advances                                                   |
| Property 22 | every `packages/os/*` member added by this spec                                                                                                                | ≥ 1 importing member in the same change                                                             |
| Property 23 | the module graph                                                                                                                                               | zero HMAC or digest comparison outside `packages/os/webhooks/src/`                                  |
| Property 24 | the import graph of `packages/os/events/src/` and every `src/core/events/`                                                                                     | no transport package reachable                                                                      |
| Property 25 | every (template kind, artifact root) pair                                                                                                                      | Validator reports zero violations against the generated directory                                   |
| Property 26 | every template kind                                                                                                                                            | generated dot-file set ⊆ intended dot-file set                                                      |
| Property 27 | templates with an injected violation                                                                                                                           | non-zero exit; output contains the kind and the violation text                                      |
| Property 28 | the template directory                                                                                                                                         | reported counts equal counts recomputed from `manifest.json` files                                  |
| Property 29 | the credential inventory of both Gateways                                                                                                                      | every value comes from `secret()` or the ambient role; none from a tracked file                     |
| Property 30 | each Gateway member                                                                                                                                            | code-read key-name set equals the `AGENTS.md` key-name set                                          |
| Property 31 | the tracked file set                                                                                                                                           | gitleaks reports zero findings under `.gitleaks.toml`                                               |
| Property 32 | random log records containing values under randomly-nested denied keys, including arrays                                                                       | no denied value appears in the sink's captured record or its rendered message                       |
| Property 33 | services that never respond, at random configured timeouts                                                                                                     | 504 returned; no later response delivered for that request                                          |

Properties 5, 6, 8, 15, 22, 23, 24 and 31 are **structural** — they are assertions over the
repository's own file and import graph, not over a running system, and their natural home is
`tools/scripts/validate-repository.mjs` and `pnpm turbo boundaries` rather than a vitest suite.
Where a property has no enforcing check today, that gap is an Open Question, not a silent
downgrade to review.

### Example-level test cases

| Case                            | Derived from     | Setup                                                                                                                        | Expected                                                                                                             |
| ------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `ai-gateway-tier-tag`           | Requirement 1.5  | read `services/figentra/ai-gateway/turbo.jsonc`                                                                              | `tags` contains exactly one `tier:*` entry, and it is `tier:service`                                                 |
| `webhook-gateway-tier-tag`      | Requirement 1.6  | read `services/figentra/webhook-gateway/turbo.jsonc`                                                                         | `tags` contains exactly one `tier:*` entry, and it is `tier:service`                                                 |
| `six-platform-packages-present` | Requirement 7.1  | read the `packages/os/` directory listing                                                                                    | `config`, `http`, `logger`, `rate-limit`, `webhooks` and `events` each exist with a `package.json` scoped `@stackra` |
| `api-gateway-overhead-budget`   | Requirement 10.1 | benchmark: 10 000 requests through the gateway to a fixed-latency stub service, measuring end-to-end minus stub service time | p95 of the difference ≤ 15 ms                                                                                        |
| `verification-latency-budget`   | Requirement 10.3 | benchmark: 10 000 `verifySignature` calls over a representative body size distribution                                       | p95 ≤ 5 ms                                                                                                           |

### Out of scope for automated testing

- **Property 2's "only place" clause beyond this repository's own files.** A CORS policy set by
  an ingress controller or a CDN is outside the tree and outside this spec.
- **Property 12's timing assertion in CI.** A shared runner's scheduler noise can hide a real
  timing dependence. The property test runs locally and nightly on a dedicated runner; CI runs a
  structural assertion instead — that the comparison is `crypto.timingSafeEqual` over
  equal-length buffers and that no `===`, `==` or `localeCompare` is applied to a digest.
- **Requirement 10.1's benchmark in CI.** A p95 latency budget measured on a shared runner is
  noise. It runs on a dedicated environment; CI asserts only that the benchmark exists and
  executes.
- **Property 31's completeness against history.** gitleaks scans the working tree and the commit
  range; a value committed before this repository's history began is not detectable here.

## Open Questions

| #   | Question                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Blocking? | Assumed for now                                                                                                                                                                                                                                                                                             | Resolved by                                                                                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 1   | Criterion 3.4 says "THE Reviewer SHALL record the finding against ADR-0031" — but Property 8's structural half (a service directory has a sibling package directory) is mechanically checkable and this design writes that check. Should 3.4's semantic half (a Gateway Logic decision sitting in a Runtime Member) also get a check, and if so what predicate?                                                                                                                                              | No        | The structural half becomes `SERVICE_WITHOUT_PACKAGE`; the semantic half stays a review judgement, with the `.oxlintrc.jsonc` layer rules doing most of the work by making a runtime import impossible inside a Paired Package.                                                                              | `architecture-guardian`                                                                                              |
| 2   | Criterion 5.1 makes the API Gateway apply a rate limit, but Encore 1.58's `Gateway` accepts only an `authHandler` — verified in `api/gateway.ts`. This design reads 5.1 as "one implementation, applied to every exposed endpoint of the product's application", realised as a middleware registered in each service's `ServiceConfig.middlewares`. That is a different subject from the one the criterion names.                                                                                            | **Yes**   | The middleware reading above. Every service added or changed by this spec registers `createRateLimitMiddleware` with `target: { expose: true }`; an exposed service that does not register it is unlimited, and nothing detects that today.                                                                 | `architecture-guardian`, with `requirements.md`'s owner — this may be a criterion defect rather than a design choice |
| 3   | The product axis deny list must name every product (`product:figentra` denies `product:academorix` and vice versa). Turborepo `boundaries` cannot express "deny every other product tag", so adding a third product means editing root `turbo.jsonc` — which ADR-0031's Consequences explicitly wanted to avoid ("adding a product means creating its directory, not editing the scaffolder"). Is the root edit acceptable, or should Requirement 2 be enforced by a Validator predicate over paths instead? | No        | Both. The `boundaries` tags satisfy criteria 2.1/2.2 literally, since the Glossary defines the Boundary Check as the Turborepo evaluation; `PLATFORM_IMPORTS_PRODUCT` in the Validator covers the case a deny list cannot express.                                                                          | `architecture-guardian`                                                                                              |
| 4   | `pnpm turbo boundaries` runs in `.gitlab-ci.yml` line 253 but **is not in `pnpm verify`**. Requirement 2's entire enforcement is therefore invisible to a developer running the repository's own gate.                                                                                                                                                                                                                                                                                                       | No        | This design adds `pnpm turbo boundaries` to the `verify` script. If there is a reason it was left out — runtime cost, flakiness — that reason is not recorded anywhere and should be.                                                                                                                       | `release-operations`                                                                                                 |
| 5   | Two catalog entries are needed and neither exists: an AWS SDK client for Bedrock (`@aws-sdk/client-bedrock-runtime`) and a property-testing library (`fast-check`) for the seventeen property tests above. Which catalog does each belong in — `backend` and `quality` respectively, or new ones?                                                                                                                                                                                                            | No        | `@aws-sdk/client-bedrock-runtime` → `catalog:backend`, beside `encore.dev`, since its version is coupled to a runtime rather than to the build. `fast-check` → `catalog:quality`, beside `vitest`.                                                                                                          | `dependency-steward`                                                                                                 |
| 6   | ADR-0034 forbids root `tests/` in TypeScript members, and the Encore service template ships `tests/config.test.ts` while the `ts-domain` template ships a four-directory `tests/` tree. Fixing the Encore template is in this spec's path; fixing `ts-domain` is not, but leaving it means `packages/figentra/{ai,webhook}-gateway` are generated in violation of ADR-0034 and must be repaired by hand — which is exactly what criterion 8.1 exists to prevent.                                             | **Yes**   | The `ts-domain` template's `tests/` tree is migrated to `__tests__/` as part of this spec, on the grounds that criterion 8.1 makes "a generated member is valid on arrival" this spec's problem and ADR-0034 is part of valid. Nothing checks for a root `tests/` directory today; that check should exist. | `test-engineer` with `architecture-guardian`                                                                         |
| 7   | ADR-0027 says an event definition imports no transport, and Property 24 asserts it, but nothing checks it. The `.oxlintrc.jsonc` layer rules are keyed on `packages/*/*/src/core/**`, which covers a `ts-domain` package's `core/events/` — but **not** a flat `ts-lib` such as `packages/os/events`, which has no layer directories at all and is therefore unconstrained.                                                                                                                                   | No        | `packages/os/events` keeps its transport-free discipline by review, plus the import-graph assertion in Property 24's structural test. A lint rule scoped to `packages/os/*/src/**` denying `encore.dev` would close it.                                                                                     | `architecture-guardian`                                                                                              |
| 8   | Criterion 7.2 requires each new Platform Package to be "imported by at least one Gateway in the same change", and the Glossary defines a Gateway as a _service member_. But criterion 3.3 restricts a service member to wiring, so `@stackra/webhooks` and `@stackra/rate-limit` are imported by the **Paired Package**, not by the service. Read literally, 7.2 and 3.3 cannot both be satisfied for those two packages.                                                                                    | **Yes**   | 7.2 is read as "imported by at least one Gateway's member pair" — the service or its Paired Package. This is the most defensible reading; it is not what the criterion says.                                                                                                                                | `requirements.md`'s owner                                                                                            |
| 9   | The `RateLimitStore` and `ReplayStore` adapters shipped here are in-memory and SQL respectively. An in-memory rate-limit store means the API Gateway's limit is per-instance, so N instances permit N times the configured rate. Is that acceptable for Wave 0, or does this spec need a shared store — which would mean `packages/os/cache` and a consumer for it?                                                                                                                                          | No        | Per-instance limiting for the API Gateway, documented in `@stackra/rate-limit`'s `AGENTS.md` as a known bound, with the `RateLimitStore` port as the seam. Property 14 is asserted against a single store instance.                                                                                         | `architecture-guardian`                                                                                              |
| 10  | The inbound path claims the delivery id before publishing (step 3 → 4 above), so a publish failure after a successful claim loses the event. The standard fix is an outbox row written in the same transaction as the claim, drained by a separate reader. That is a mechanism this spec was not asked for and `packages/os/events` deliberately has no transport in it.                                                                                                                                     | No        | Claim-then-publish, with the failure logged at `error` carrying the `deliveryId` so it is recoverable by hand. The frequency is bounded by the Pub/Sub publish failure rate, which Encore retries internally first.                                                                                         | `architecture-guardian`                                                                                              |
| 11  | `.agents/rules/secrets.md` says no in-repo secret-loading convention should be invented speculatively, and to "document the actual mechanism here once it exists". This spec is the first real consumer: the Webhook Gateway needs a Provider signing secret. Encore's `secret()` is the mechanism, and the rule file has to be updated to say so.                                                                                                                                                           | No        | `secret("<Name>")` from `encore.dev/config`, value set by a human with `encore secret set`, key names recorded in the member's `AGENTS.md` and in `.agents/rules/secrets.md`. No value anywhere.                                                                                                            | `docs-governance`, in this spec's change                                                                             |

### Defects found in `requirements.md` — reported, not fixed

This skill does not edit `requirements.md`. These are recorded here for its owner:

1. **Discovery's tooling facts are stale.** Both bullets under "Two facts about the current
   tooling" are false against the working tree: no template carries `.DS_Store`, and
   `scaffold --check` _does_ run `doc-standard.mjs` against each generated `packages/os` member.
   The real remaining gap is narrower — the check runs `doc-standard.mjs` rather than the
   Validator, and only for `packages/os` roots. Criterion 8.2 is already satisfied; 8.3 and 8.5
   are partially satisfied. This changes what Requirement 8 costs, not what it asks for.
2. **Discovery cites a rule file that does not exist.** `.agents/rules/module-boundary.md` is
   named under Constraints; `.agents/rules/` contains no such file. The boundary content lives in
   `.agents/rules/workspace-layout.md` and ADR-0021/ADR-0024.
3. **Discovery undercounts service members.** `services/figentra/test-service` exists and is not
   listed.
4. **Criteria 7.2 and 3.3 conflict under a literal reading** — Open Question 8.
5. **Criterion 5.1 names a subject that cannot act.** The API Gateway is defined in the Glossary
   as configuration within an Encore application, and Encore's `Gateway` accepts only an auth
   handler — so "THE API Gateway SHALL apply a request rate limit" has no mechanism at the named
   subject. Open Question 2.
6. **Criterion 1.2's "only place" is unbounded.** "THE Encore application manifest SHALL be the
   only place its product's gateway and cross-origin policy are configured" is checkable within
   this repository and unknowable outside it; Property 2 is scoped to tracked files, and the
   scoping is an interpretation.
