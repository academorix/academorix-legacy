# Design Document

## Overview

`@stackra/connector` is a runtime-neutral pipeline over Web-standard primitives (`URL`,
`AbortSignal`, `crypto`), with every side effect behind a port.

**Ports:**

- `HttpTransport`: one Exchange on the wire. The HTTP Package implements it.
- `SecretSource`: Credential values by name.
- `TokenStore`: OAuth tokens.
- `Clock` and `Random`: waits and jitter.
- `FixtureStore`: recorded Exchanges.
- An optional Diagnostic Callback.

**Declaration surface:**

- `defineConnector`: Base URL, auth, retry and redaction.
- `defineRequest`: one endpoint, typed by its Path Template and Standard Schema v1 schemas.
- `defineResource`: groups Request Definitions.
- `createSdk`: binds a Connector's Resources into typed functions.
- `connector.provider`: puts the result in the container as one singleton.

A Send runs one fixed pipeline:

1. merge values;
2. fill the path and confine it to the origin;
3. attach the Idempotency Key;
4. run request middleware;
5. authenticate;
6. transport;
7. run response middleware;
8. classify;
9. retry or decode.

**Approach:** Build our own Send pipeline on Web-standard APIs and an inlined Standard Schema v1
type. Request and response middleware run on `@stackra/pipeline` (spec 032), and every Exchange
goes through `@stackra/http`'s `HttpTransport` (spec 033). The package has zero external runtime
dependencies. Build order is 032 → 033 → 031 (Amendment 1, 2026-09-25).

**Key trade-off:** We give up the batteries that `ky`, `ofetch` or `@effect/platform` ship (their
own transport, hooks and retry). In return the transport stays with `@stackra/http`, as the
user's placement decision requires. The safety rules (origin confinement, idempotency-gated
retry, redact-before-emit, fixture refusal) are enforced in one place we control. And a provider
SDK written against this member runs unchanged in Node, Workers and the browser.

**Research summary:**

- **Libraries considered for the pipeline** (versions from `npm view`, 2026-09-25):
  - `ky` 2.1.0, `ofetch` 1.5.1, `wretch` 3.0.9: fetch wrappers with retry and hooks. None has
    a Connector/Request/Resource model, origin confinement, idempotency-gated retry, redaction or
    fixtures. Each owns the `fetch` call, which is `@stackra/http`'s job under the placement
    decision. Rejected as the core. Their retry logic is not reused either: `ky` retries
    `POST` only when configured, and does not tie that to an idempotency key.
  - `got` 16.0.0: Node-only, and its pagination API is a good model. Rejected because it is
    runtime-bound and owns the transport.
  - `@effect/platform` 0.97.2: has the right model (HttpClient, schemas, retries as policies),
    but adopting it means adopting Effect as the programming model for every consumer. Rejected.
  - `openapi-fetch` 0.17.0 / `openapi-typescript` 7.13.0 / `@hey-api/openapi-ts` 0.99.0: the
    right tool when a provider publishes OpenAPI, and out of scope here (requirements
    Introduction). OQ 7 records a future bridge in which a generated client's operations become
    Request Definitions.
  - `msw` 2.15.0: network-level mocking. It is not needed for the Mock Sender, which replaces
    the transport port directly. That is simpler, has no global interception and runs in every
    runtime. `msw` remains available to the HTTP Package's own tests.
- **Response schemas: Standard Schema v1** (`@standard-schema/spec` 1.1.0). A types-only
  interface (`~standard.validate`, `~standard.types.output`) that zod, valibot and arktype
  implement. The spec explicitly allows copying the interface instead of depending on the
  package, so it is inlined in `core/schema/standard-schema.ts`. That keeps zero runtime
  dependencies and needs no catalog entry.
  `@stackra/schema` (spec 010) today exports `validate(schema, candidate, options):
ValidationReport` (`packages/os/schema/src/validation/validate.ts`) but has **no
  output-type inference and no Standard Schema implementation**, and `defineSchema` is still
  commented out of its barrel. It therefore cannot satisfy 2.3 yet. An adapter is OQ 3.
- **Where the transport port lives (Amendment 1).** The first draft put `HttpTransport` in
  `@stackra/contracts` and shipped an interim `./fetch` transport here, so the connector could be
  built before the HTTP Package. On 2026-09-25 the user decided to build `@stackra/pipeline`
  (spec 032) and `@stackra/http` (spec 033) **first**. So the port, its request and response
  shapes, the `HTTP_TRANSPORT` token and the fetch driver all belong to `@stackra/http`. The
  Connector Package depends on `@stackra/http` for them and ships no transport of its own. That
  removes both the change to `@stackra/contracts` and the interim transport that would have
  duplicated spec 033. The exact shapes below are this spec's **requirements on spec 033**. Spec
  033's design is authoritative, and this section follows it where the two differ.
- **Middleware runs on `@stackra/pipeline` (Amendment 1).** Criteria 3.2 and 3.4 need two ordered
  onion chains: request middleware as Connector then Request Definition, and response middleware
  as Request Definition then Connector. The reference `@stackra/ts-pipeline` has that shape, but
  it wraps every error in `PipelineError` and runs `finally` before async completion. Spec 032
  fixes both. The Connector Package relies on two of spec 032's guarantees: **a stage's thrown
  error reaches the caller unchanged** (so Property 6's typed errors survive), and **stage order
  is declaration order** (Property 4). Connector middleware is therefore typed as a spec-032
  stage over a `TransportRequest` or `TransportResponse` passable. The Authenticator and the
  transport call are the destination of the request chain, not stages in it. That keeps 3.3's
  "auth after the last request middleware" structural rather than conventional.
- **Archetype of what gets built with this.** ADR-0036 defines **SDK** as "a client for one of
  this repository's services", and **provider** as "one interchangeable implementation of a port
  owned elsewhere". A third-party client built with the Connector Package is therefore a
  _provider_-archetype package (for example `packages/figentra/payments-benefitpay`), not an
  _SDK_-archetype package. The requirements' Glossary uses "SDK" for the typed surface an SDK
  Author exports. That usage stays, and OQ 6 flags the collision.
- **Saloon behaviours deliberately changed** (read in requirements Discovery): throw on error
  status; retry gated by method or key; full-jitter backoff with `Retry-After`; redaction on by
  default and value-checked before a fixture is written; stray requests refused by default.
- **Discovery gap:** requirements Discovery did not establish how `crypto.randomUUID` and
  `crypto.getRandomValues` are available. Both are globals on Node 24, Workers and browsers, so
  `core` needs no `node:crypto` import. This is confirmed against Node v24.21.0.

## Applicable Standards

| Standard                                                                                                      | Governs                                                                                                                                                                        | Enforced by                                                         |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                                                                 | adding `connector`; `http` keeps the transport                                                                                                                                 | review, `architecture-guardian` (16.1)                              |
| `.agents/specs/032-pipeline/`, `.agents/specs/033-http-transport/`                                            | middleware ordering and error identity (032); the `HttpTransport` port, token and driver (033)                                                                                 | those specs' own tests; Properties 4 and 6 here                     | review |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`, `apps/academorix/docs/src/standards/package-archetypes.mdx` | this member is platform/structured; consumers are provider archetype                                                                                                           | scaffold template `packages/ts-platform`; member conformance test   |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`                                                     | families of `defineConnector`/`defineRequest`/`defineResource`; Decision 2 (a transport, secret source, clock and random are providers because they reach outside the process) | review                                                              |
| `apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md`                                     | "driver" is not used for Connectors; "connector" is not used for transports                                                                                                    | review; a naming grep is OQ 8                                       |
| `apps/academorix/docs/src/adr/0039-one-application-verb-and-its-options.md` Decision 6                                   | Diagnostic Callback, zero-cost when absent                                                                                                                                     | Property 19 test                                                    |
| `apps/academorix/docs/src/adr/0021-tier-dependency-direction.md`                                                         | `tier:lib` depends only on libs/config                                                                                                                                         | Turborepo `boundaries`                                              |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                                                            | `.`, `./testing`, `./node` subpaths                                                                                                                                            | `entry-point.test.ts`                                               |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                                                               | `__tests__` beside code                                                                                                                                                        | `test-placement.test.ts`                                            |
| `apps/academorix/docs/src/adr/0010-…`, `0011-…`                                                                          | one export per file, TSDoc                                                                                                                                                     | `doc-contract.test.ts`                                              |
| `.agents/rules/secrets.md`                                                                                    | no Credential value in source, test, fixture or log; tests need none                                                                                                           | `no-secret-literal` conformance test (16.6); fixture refusal (14.4) |
| `.agents/rules/versions.md`                                                                                   | catalog references only                                                                                                                                                        | `pnpm validate`                                                     |

## Glossary

Inherits every term in `requirements.md`. Adds:

| Term                                   | Definition                                                                                                                                                 |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Credential Reference                   | The branded value `credential(name)` returns. It is the only thing an Authenticator accepts where a secret is needed.                                      |
| Standard Schema                        | The Standard Schema v1 interface (`~standard.validate`, `~standard.types.output`), inlined.                                                                |
| Send Context                           | The per-Send record: Request Definition, filled URL, merged headers and query, Idempotency Key, attempt counter, Known Secret Values, cancellation signal. |
| Known Secret Values                    | The set of Credential values the Secret Source returned during one Send. It is used to verify redaction.                                                   |
| Redactor                               | The per-Connector function that replaces Sensitive Field values with the Redaction Marker in headers, query, URL and JSON bodies.                          |
| Wait Planner                           | The pure function that turns (attempt, outcome, policy, random) into "retry after d ms" or "stop".                                                         |
| Refresh Gate                           | The per-Connector-instance single-flight holder of an in-progress Refresh.                                                                                 |
| Transport Request / Transport Response | The plain, serializable exchange shapes that `@stackra/http` (spec 033) defines and the HTTP Transport accepts and returns.                                |

## Architecture

```mermaid
graph TD
    subgraph "@stackra/http (spec 033)"
      HT["HttpTransport port<br/>HTTP_TRANSPORT token<br/>TransportRequest / TransportResponse"]
      FD["fetch driver"]
    end
    subgraph "@stackra/pipeline (spec 032)"
      PP["typed async onion pipeline"]
    end
    subgraph "@stackra/connector"
      subgraph "core (.)"
        DC[defineConnector] --> CP[connector.provider]
        DR[defineRequest] --> SDK[createSdk / defineResource]
        SDK --> PL[Send pipeline]
        PL --> RP[Wait Planner]
        PL --> AU[Authenticators + Refresh Gate]
        PL --> RD[Redactor]
        PL --> CL[classify / decode]
        PL --> PG[paginate]
        PL --> PO[pool]
      end
      T["./testing<br/>MockSender, fixtures, TestSecretSource, TestClock"]
      N["./node<br/>FsFixtureStore"]
    end
    FD -. implements .-> HT
    PL -->|request / response middleware| PP
    T -. implements .-> HT
    PL -->|send| HT
    CP --> C["@stackra/container defineFactory"]
    PSDK["provider package<br/>e.g. payments-benefitpay"] --> DC
    PSDK --> DR
```

One Send, with its failure timing:

```mermaid
sequenceDiagram
    participant IA as Integration Author
    participant P as Pipeline
    participant A as Authenticator
    participant S as Secret Source / Token Store
    participant T as HttpTransport
    IA->>P: sdk.charges.create(input, {signal, idempotencyKey?})
    P->>P: merge → fill path → confine origin (fail 2.5, no exchange)
    P->>P: attach Idempotency Key (once per Send)
    loop Attempt n (while Wait Planner says retry)
        P->>P: request middleware (connector, then request)
        P->>A: apply(sendContext)
        A->>S: get(credential) / load token (refresh via Refresh Gate if in window)
        alt credential missing / refresh failed
            A-->>IA: CredentialUnavailableError / AuthenticationError (no exchange)
        end
        P->>T: send(transportRequest, attemptSignal = caller ∧ timeout)
        T-->>P: response | transport failure
        P->>P: response middleware (request, then connector)
        P->>P: classify → Wait Planner(n, outcome, method, key, policy)
        alt retry
            P->>P: emit retry diagnostic; await clock.sleep(d, signal)
        end
    end
    P->>P: 2xx → decode via Standard Schema | expected status → decode error shape | else → StatusError
    P-->>IA: DecodedResponse | ConnectorError (redacted)
```

### Dependency direction

- `@stackra/connector` depends on `@stackra/http`, `@stackra/pipeline`, `@stackra/contracts` and
  `@stackra/container`, and on nothing on npm at runtime.
- `@stackra/http` depends on `@stackra/pipeline`, never on `@stackra/connector`.
- `@stackra/pipeline` depends on neither.
- Provider packages depend on `@stackra/connector`.
- Inside the member:
  - `core` imports no `node:*` module and none of `testing/` or `node/`;
  - `node/` is the only place that may import `node:fs`;
  - enforced by an `.oxlintrc.jsonc` `no-restricted-imports` override scoped to
    `packages/os/connector/src/core/**`.

## Components

### Package layout

**Location:** `packages/os/connector/`. Scaffold it with
`pnpm scaffold packages/ts-platform connector --root=packages/os`, then reshape it as below.
The `Runtime:` header is `isomorphic` for `core` and `testing`, and `node` for `node/`.

```
packages/os/connector/
├── package.json            ← exports ".", "./testing", "./node"; no runtime npm deps
├── tsconfig.json  tsdown.config.ts (3 entries)  vitest.config.ts  turbo.jsonc (tier:lib)
├── manifest.json (archetype: platform)  README.md  AGENTS.md (PII: see Data Model)  CHANGELOG.md  LICENSE
└── src/
    ├── index.ts                        ← "." barrel (core)
    ├── __tests__/                      ← member-conformance, entry-point, doc-contract, test-placement,
    │                                      no-secret-literal, rejection-coverage-index
    ├── core/
    │   ├── index.ts
    │   ├── schema/
    │   │   ├── standard-schema.ts             ← inlined Standard Schema v1 types
    │   │   ├── infer-output.type.ts
    │   │   ├── decode.ts
    │   │   └── __tests__/
    │   ├── connector/
    │   │   ├── define-connector.ts
    │   │   ├── connector-options.interface.ts
    │   │   ├── connector-definition.interface.ts
    │   │   ├── validate-base-url.ts
    │   │   ├── retry-policy.interface.ts
    │   │   ├── defaults.ts                    ← 30 s, 1 attempt, 60 s cap, 1000 pages, pool 5, 60 s window
    │   │   ├── connector-provider.ts          ← defineFactory wiring (15.x)
    │   │   └── __tests__/
    │   ├── request/
    │   │   ├── define-request.ts
    │   │   ├── request-definition.interface.ts
    │   │   ├── path-params.type.ts            ← template literal parser for ":id"
    │   │   ├── body-kind.type.ts
    │   │   ├── encode-body.ts
    │   │   ├── fill-path.ts                   ← segment encoding + origin confinement
    │   │   ├── define-resource.ts
    │   │   ├── create-sdk.ts
    │   │   └── __tests__/
    │   ├── pipeline/
    │   │   ├── send.ts                        ← the Send loop
    │   │   ├── send-context.interface.ts
    │   │   ├── send-options.interface.ts
    │   │   ├── merge-values.ts
    │   │   ├── middleware.type.ts             ← RequestMiddleware / ResponseMiddleware as spec-032 stages
    │   │   ├── build-middleware-chains.ts     ← connector→request (request), request→connector (response)
    │   │   ├── classify.ts
    │   │   ├── wait-planner.ts
    │   │   ├── idempotency.ts
    │   │   ├── attempt-signal.ts              ← caller signal ∧ own attempt timer (records `fired`)
    │   │   ├── decoded-response.interface.ts
    │   │   └── __tests__/
    │   ├── auth/
    │   │   ├── credential.ts                  ← credential(name) → Credential Reference
    │   │   ├── secret-source.interface.ts     ← + SECRET_SOURCE token
    │   │   ├── authenticator.interface.ts
    │   │   ├── bearer.authenticator.ts
    │   │   ├── basic.authenticator.ts
    │   │   ├── header.authenticator.ts
    │   │   ├── query.authenticator.ts
    │   │   └── __tests__/
    │   ├── oauth/
    │   │   ├── token-set.interface.ts
    │   │   ├── token-store.interface.ts       ← + TOKEN_STORE token
    │   │   ├── refresh-gate.ts
    │   │   ├── client-credentials.authenticator.ts
    │   │   ├── authorization-code.authenticator.ts
    │   │   ├── authorization-url.ts           ← state generation
    │   │   ├── exchange-code.ts               ← state check
    │   │   └── __tests__/
    │   ├── pagination/
    │   │   ├── paginator.interface.ts
    │   │   ├── page-number.paginator.ts
    │   │   ├── cursor.paginator.ts
    │   │   ├── link-header.paginator.ts
    │   │   ├── paginate.ts
    │   │   └── __tests__/
    │   ├── pool/
    │   │   ├── pool.ts
    │   │   ├── pool-outcome.type.ts
    │   │   └── __tests__/
    │   ├── redaction/
    │   │   ├── redaction-marker.ts
    │   │   ├── default-sensitive-fields.ts
    │   │   ├── create-redactor.ts
    │   │   ├── find-known-values.ts
    │   │   └── __tests__/
    │   ├── diagnostics/
    │   │   ├── diagnostic-event.type.ts
    │   │   ├── emit.ts                        ← no allocation when callback absent
    │   │   └── __tests__/
    │   ├── ports/
    │   │   ├── clock.interface.ts             ← now(), sleep(ms, signal) + CLOCK token + systemClock
    │   │   ├── random.interface.ts            ← next(): [0,1) + RANDOM token + systemRandom
    │   │   └── fixture-store.interface.ts     ← + FIXTURE_STORE token
    │   └── errors/                            ← one file per class in the hierarchy below
    │       ├── index.ts
    │       └── __tests__/
    ├── testing/
    │   ├── index.ts                           ← "./testing"
    │   ├── mock-sender.ts
    │   ├── mock-response.ts
    │   ├── match-rule.type.ts
    │   ├── mock-assertions.ts
    │   ├── fixture.interface.ts
    │   ├── record-fixture.ts
    │   ├── replay-fixture.ts
    │   ├── memory-fixture-store.ts
    │   ├── test-secret-source.ts
    │   ├── test-clock.ts
    │   ├── seeded-random.ts
    │   └── __tests__/
    └── node/
        ├── index.ts                           ← "./node"
        ├── fs-fixture-store.ts
        └── __tests__/
```

### Transport port (consumed from `@stackra/http`, spec 033)

The shapes below are taken from spec 033's design (`.agents/specs/033-http-transport/design.md`), which is authoritative. They were aligned on 2026-09-25 (Amendment 3 of this design).

```typescript
/** One header list; order preserved. Request header names may be any case;
 *  response header names are lower-cased by the HTTP Package. */
export type HeaderList = readonly (readonly [name: string, value: string])[];

export interface TransportRequest {
  readonly method: string;
  readonly url: string; // absolute, already confined
  readonly headers: HeaderList;
  readonly body?: Uint8Array | string;
  /** Per-Exchange override of the HTTP Package's response body limit. */
  readonly maxResponseBytes?: number;
}
export interface TransportResponse {
  readonly status: number;
  readonly headers: HeaderList;
  readonly body: Uint8Array;
  /** URL of the wire request that produced this response (after same-origin redirects). */
  readonly url: string;
}
/** Performs exactly one Exchange. Never retries, never follows a cross-origin redirect.
 *  @throws {TransportFailureError} no HTTP response. */
export interface HttpTransport {
  send(request: TransportRequest, signal: AbortSignal): Promise<TransportResponse>;
}
export const HTTP_TRANSPORT: Token<HttpTransport>;

export type FailureKind =
  | "invalid-request"
  | "insecure-scheme"
  | "dns"
  | "connect"
  | "tls"
  | "network"
  | "timeout"
  | "aborted"
  | "body-too-large"
  | "redirect-limit"
  | "redirect-unobservable";
export type DeliveryStatus = "not-delivered" | "possibly-delivered";
export declare class TransportFailureError extends Error {
  readonly code: "STACKRA_HTTP_TRANSPORT_FAILURE";
  readonly kind: FailureKind;
  readonly delivery: DeliveryStatus; // derived from kind
  readonly method: string;
  readonly origin: string;
  readonly path: string;
}
/** Cross-realm guard; the Connector Package branches with this, never with `instanceof`. */
export declare function isTransportFailure(value: unknown): value is TransportFailureError;
```

Redirects are the transport's job, but a cross-origin redirect would escape 2.5. The port
contract therefore requires that a cross-origin 3xx is returned, not followed. Spec 033 owns
that rule (OQ 4).

### Connector — `defineConnector`

```typescript
export interface ConnectorOptions<TName extends string> {
  /** Unique within an application; used in diagnostics and as the Token Store key. */
  readonly name: TName;
  readonly baseUrl: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly query?: Readonly<Record<string, string>>;
  readonly auth?: Authenticator;
  readonly timeoutMs?: number; // default 30_000 (1.4)
  readonly retry?: RetryPolicy; // default { maxAttempts: 1 } (1.5)
  readonly idempotencyHeader?: string; // enables Requirement 7
  readonly sensitive?: {
    headers?: readonly string[];
    query?: readonly string[];
    jsonPaths?: readonly string[];
  };
  readonly middleware?: {
    request?: readonly RequestMiddleware[];
    response?: readonly ResponseMiddleware[];
  };
}
export interface RetryPolicy {
  readonly maxAttempts: number; // ≥ 1
  readonly baseDelayMs?: number; // default 200
  readonly maxDelayMs?: number; // default 10_000
  readonly retryAfterCapMs?: number; // default 60_000 (6.8)
}

/**
 * Declare a Connector. The returned definition is frozen; `.provider` is its container binding.
 * @throws {InvalidBaseUrlError} not absolute (1.2)
 * @throws {InsecureBaseUrlError} not https and not loopback: 127.0.0.0/8, ::1, localhost (1.3)
 */
export function defineConnector<const TName extends string>(
  options: ConnectorOptions<TName>,
): ConnectorDefinition<TName>;

export interface ConnectorDefinition<TName extends string = string> {
  readonly name: TName;
  readonly origin: string;
  readonly options: Readonly<Required<Pick<ConnectorOptions<TName>, "timeoutMs" | "retry">>> &
    ConnectorOptions<TName>;
  /** Singleton ProviderDefinition<ConnectorInstance> under token `connector:<name>`,
   *  injecting HTTP_TRANSPORT, SECRET_SOURCE, TOKEN_STORE (optional), CLOCK, RANDOM, and an optional diagnostic callback token. */
  readonly provider: ProviderDefinition<ConnectorInstance>;
}
```

`ConnectorInstance` holds the runtime state that 15.2 requires to be shared: the Refresh Gate
and the ports. `createSdk(connectorInstance, resources)` returns the typed surface.

### Requests and Resources — `defineRequest`, `defineResource`, `createSdk`

```typescript
export type BodyKind = "none" | "json" | "form" | "multipart" | "text";

export interface RequestOptions<
  TPath extends string,
  TQuery extends StandardSchema | undefined,
  TBody extends StandardSchema | undefined,
  TResponse extends StandardSchema,
  TExpected extends Readonly<Record<number, StandardSchema>> = {},
> {
  readonly name: string;
  readonly method: "GET" | "HEAD" | "OPTIONS" | "PUT" | "DELETE" | "POST" | "PATCH";
  readonly path: TPath; // "/customers/:id"
  readonly query?: TQuery;
  readonly bodyKind?: BodyKind; // default "none" or "json" when body given
  readonly body?: TBody;
  readonly response: TResponse;
  readonly expected?: TExpected; // 4.6: status → error-shape schema
  readonly headers?: Readonly<Record<string, string>>;
  readonly middleware?: {
    request?: readonly RequestMiddleware[];
    response?: readonly ResponseMiddleware[];
  };
  readonly paginate?: Paginator<InferOutput<TResponse>, unknown>;
  readonly maxPages?: number; // default 1000 (10.6)
  readonly retry?: Partial<RetryPolicy>;
}

/** The call input the Type Checker requires (2.2). */
export type CallInput<TPath extends string, TQuery, TBody> = (PathParams<TPath> extends Record<
  string,
  never
>
  ? {}
  : { readonly params: PathParams<TPath> }) &
  (TQuery extends StandardSchema ? { readonly query: InferInput<TQuery> } : {}) &
  (TBody extends StandardSchema ? { readonly body: InferInput<TBody> } : {});

export interface SendOptions {
  readonly signal?: AbortSignal;
  readonly idempotencyKey?: string;
  readonly headers?: Readonly<Record<string, string>>; // latest precedence (3.1)
  readonly query?: Readonly<Record<string, string>>;
}

/** @throws {DuplicateRequestNameError} two definitions share a name (2.7) */
export function defineResource<const R extends Record<string, RequestDefinition>>(
  name: string,
  requests: R,
): ResourceDefinition<R>;
export function createSdk<const Rs extends readonly ResourceDefinition[]>(
  connector: ConnectorInstance,
  resources: Rs,
): SdkOf<Rs>;
```

`PathParams<"/a/:id/b/:sub">` is `{ id: string; sub: string }`, computed by a template-literal
type. `SdkOf` maps each resource name to an object of methods
`(input: CallInput, options?: SendOptions) => Promise<DecodedResponse<InferOutput<…>>>`. It adds
`.iterate(...)` to paginated definitions.

**Worked example** (the non-obvious surface, written in a provider package):

```typescript
export const acme = defineConnector({
  name: "acme",
  baseUrl: "https://api.acme.example/v2",
  auth: bearer(credential("acme.api-key")), // a literal string here is a type error (8.4)
  retry: { maxAttempts: 3 },
  idempotencyHeader: "Idempotency-Key",
  sensitive: { jsonPaths: ["card.number", "customer.email"] },
});

const createCharge = defineRequest({
  name: "create",
  method: "POST",
  path: "/charges",
  body: ChargeInput,
  response: Charge, // zod/valibot/arktype schemas
  expected: { 402: CardDeclined }, // returned, not thrown (4.6)
});
export const charges = defineResource("charges", { create: createCharge });

// In the service package:
const sdk = createSdk(connectorInstance, [charges]);
const res = await sdk.charges.create({ body: { amount: 500, currency: "BHD" } });
//    res.value: Charge | CardDeclined (discriminated by res.status)
```

**`fill-path.ts` algorithm:**

```
function fillPath(connector, template, params, query):
    segments = template.split("/").map(s =>
        s starts with ":" ? encodeURIComponent(String(params[s.slice(1)])) : s)
    // encodeURIComponent turns "/" "?" "#" "%" into escapes; ".." as a whole segment stays ".."
    for each filled segment: if segment in {".", ".."}: throw OriginEscapeError(requestName)
    base = new URL(connector.baseUrl); basePath = base.pathname without trailing "/"
    url = new URL(base.origin + basePath + segments.join("/"))
    for (k, v) in query: url.searchParams.append(k, v)
    if url.origin != base.origin or not url.pathname.startsWith(basePath + "/") and url.pathname != basePath:
        throw OriginEscapeError(requestName)
    return url
```

### Send pipeline — `send.ts`

```
function send(instance, def, input, options):
    ctx = newSendContext(def, input, options)             // merged values per 3.1, knownSecrets = ∅
    ctx.url = fillPath(...)                                // 2.4, 2.5 — before any exchange
    if instance.idempotencyHeader and def.method not in IDEMPOTENT:
        ctx.key = options.idempotencyKey ?? crypto.randomUUID()        // 7.1–7.3
    else if options.idempotencyKey: ctx.key = options.idempotencyKey
    emit(start)
    refreshedThisSend = false
    for attempt = 1..:
        if options.signal?.aborted: throw CancelledError                // 5.3, 5.4
        req = buildTransportRequest(ctx)                                // key header set each attempt (7.4)
        req = runRequestMiddleware(connector.mw.request ++ def.mw.request, req)   // 3.2
        req = await auth.apply(req, ctx)   // may throw CredentialUnavailableError / AuthenticationError (8.3, 9.6)
        timer = attemptTimer(timeoutMs, clock)                           // 5.1 — our own timer, not AbortSignal.timeout
        attemptSignal = any(options.signal, timer.signal)                   // 5.2
        outcome = try transport.send(req, attemptSignal) → response
                  catch e where isTransportFailure(e):
                      if options.signal?.aborted: throw CancelledError         // 5.3 — caller wins
                      if e.kind == "aborted" and timer.fired: transportFailure(kind = "timeout")   // Amendment 3
                      else transportFailure(e.kind)
                  catch e (anything else, e.g. MiddlewareOriginChangeError, STACKRA_PIPELINE_*):
                      throw e unchanged                                     // never retried (Amendment 3)
                  finally timer.clear()
        if response: response = runResponseMiddleware(def.mw.response ++ connector.mw.response, response)  // 3.4
        if response.status == 401 and auth.refreshable and not refreshedThisSend:
            await auth.forceRefresh(ctx); refreshedThisSend = true; continue   // 9.7: at most one
        decision = planWait(attempt, outcome, def.method, ctx.key != null, policy, random)   // 6.x
        emit(attempt, decision)
        match decision:
            retry(ms):  emit(retry); await clock.sleep(ms, options.signal); continue
            stop:       break
            rateLimited(ms): throw RateLimitedError(ms)                // 6.7
    return classifyAndDecode(def, outcome)                             // 3.6, 3.7, 4.x
```

**Why the Connector keeps its own timer (Amendment 3).** Spec 033 criterion 4.6 reports any abort of
the caller-supplied signal as a Transport Failure of kind `aborted`, which this spec never retries.
Folding our per-Attempt Timeout into that signal would turn every Connector timeout into an
unretryable `aborted`, and so contradict Property 11 and criterion 6.1. The Send therefore arms its
own timer and records whether it fired. An `aborted` failure with the timer fired is reclassified
as `timeout`, which is a Retryable Condition (requirements Amendment 2). The caller's own signal is
checked first, so a real cancellation still wins (5.3).

A 401 after a refresh within the same Send falls through to classification and becomes an
`UnauthorizedError`, surfaced as an authentication error (9.7). The forced refresh does not
count as an Attempt against `maxAttempts`.

**Wait Planner:**

```
function planWait(n, outcome, method, hasKey, p, random):
    if outcome is 2xx..3xx or (status error and status not in {408,429,502,503,504}): return stop   // 6.4
    if outcome is transport failure and kind not in {dns, connect, network, timeout}: return stop     // Amendment 2
    if not (method in IDEMPOTENT or hasKey): return stop                                            // 6.2, 6.3
    if n >= p.maxAttempts: return stop
    ra = parseRetryAfter(outcome.headers, clock.now())       // seconds or HTTP-date; negative → 0
    if ra != null: return ra <= p.retryAfterCapMs ? retry(ra) : rateLimited(ra)                    // 6.6, 6.7
    return retry(floor(random.next() * min(p.maxDelayMs, p.baseDelayMs * 2^n)))                    // 6.5
```

The `maxAttempts` check comes before the `Retry-After` branch. A final Attempt that returns
429 with a large `Retry-After` therefore ends as a status error (429 → `TooManyRequestsError`
carrying `retryAfterMs`), not `RateLimitedError`. `RateLimitedError` is reserved for "we could
have retried but will not wait that long".

### Authentication

```typescript
declare const CREDENTIAL: unique symbol;
export interface CredentialReference {
  readonly [CREDENTIAL]: true;
  readonly name: string;
}
export function credential(name: string): CredentialReference;

export interface SecretSource {
  get(name: string): Promise<string | undefined>;
}
export const SECRET_SOURCE: Token<SecretSource>;

export interface Authenticator {
  /** Names of headers/query params this authenticator writes; added to Sensitive Fields (1.6). */
  readonly writes: { readonly headers: readonly string[]; readonly query: readonly string[] };
  readonly refreshable: boolean;
  apply(req: TransportRequest, ctx: AuthContext): Promise<TransportRequest>;
  forceRefresh?(ctx: AuthContext): Promise<void>;
}
export function bearer(token: CredentialReference): Authenticator;
export function basic(user: CredentialReference, password: CredentialReference): Authenticator;
export function header(name: string, value: CredentialReference): Authenticator;
export function queryParam(name: string, value: CredentialReference): Authenticator;
```

`AuthContext.resolve(ref)` calls `SecretSource.get` on every Attempt (8.2). It adds the value to
Known Secret Values. When the value is `undefined` or empty, it throws
`CredentialUnavailableError(ref.name)` (8.3).

### OAuth 2.0

```typescript
export interface TokenSet {
  readonly accessToken: string;
  readonly refreshToken?: string;
  readonly expiresAt?: number; /* epoch ms */
}
export interface TokenStore {
  load(connectorName: string): Promise<TokenSet | undefined>;
  save(connectorName: string, tokens: TokenSet): Promise<void>;
}
export function clientCredentials(o: {
  tokenUrl: string;
  clientId: CredentialReference;
  clientSecret: CredentialReference;
  scopes?: readonly string[];
}): Authenticator;
export function authorizationCode(o: {
  authorizeUrl: string;
  tokenUrl: string;
  clientId: CredentialReference;
  clientSecret: CredentialReference;
  redirectUri: string;
}): Authenticator & {
  authorizationUrl(scopes: readonly string[]): { url: string; state: string }; // 9.8
  exchange(code: string, returnedState: string, issuedState: string): Promise<TokenSet>; // 9.9
};
```

**Refresh Gate (single flight, 9.3–9.6):**

```
refreshGate.ensureFresh(ctx):
    tokens = cache ?? await tokenStore.load(name)
    if tokens and (tokens.expiresAt is null or tokens.expiresAt - clock.now() > 60_000): return tokens
    if inFlight: return await inFlight                     // every concurrent Send awaits the same promise
    inFlight = doRefresh(tokens).then(t => tokenStore.save(name, t); cache = t; t)
                                .finally(() => inFlight = null)
    return await inFlight                                  // rejection propagates to all waiters (9.6)
```

`doRefresh` sends through the same `HttpTransport` with the Connector's redaction applied. It
does **not** recurse into the authenticator. A token-endpoint failure becomes
`AuthenticationError`. `exchange()` compares states with a constant-time comparison before any
Exchange. On a mismatch it throws `StateMismatchError`. The state is 16 bytes from
`crypto.getRandomValues`, base64url-encoded (128 bits).

### Pagination

```typescript
export interface Paginator<TPage, TItem, TCursor = unknown> {
  first(): TCursor | undefined;
  items(page: TPage): readonly TItem[];
  next(
    page: TPage,
    response: DecodedResponse<TPage>,
    current: TCursor | undefined,
  ): TCursor | typeof LAST;
  apply(cursor: TCursor, call: CallInput<any, any, any>): CallInput<any, any, any>;
}
export function pageNumber<TPage, TItem>(o: {
  param: string;
  items: (p: TPage) => readonly TItem[];
  isLast: (p: TPage) => boolean;
}): Paginator<TPage, TItem, number>;
export function cursor<TPage, TItem>(o: {
  param: string;
  items: (p: TPage) => readonly TItem[];
  next: (p: TPage) => string | null;
}): Paginator<TPage, TItem, string>;
export function linkHeader<TPage, TItem>(o: {
  items: (p: TPage) => readonly TItem[];
}): Paginator<TPage, TItem, string>; // rel="next"
```

`paginate` is an `async function*`. It fetches a Page, yields its items one at a time, and only
then computes the next cursor and fetches again (10.2). If `LAST` comes back, it returns (10.3).
A cursor already in the `seen` set throws `PaginationLoopError` (10.4). Reaching `maxPages`
throws `PageLimitError(max)` (10.5). A consumer `break` triggers the generator's `return`, and no
further fetch happens (10.7).

### Pool

`pool<I, O>(inputs, run: (i) => Promise<O>, { concurrency = 5 }): Promise<PoolOutcome<O>[]>`,
where `PoolOutcome<O> = { ok: true; value: O } | { ok: false; error: ConnectorError }`. It is a
fixed-size worker loop over an index counter. Results are written by index, so input order is
kept (11.3). Errors are captured, never rethrown (11.4).

### Redaction and diagnostics

```typescript
export const REDACTION_MARKER = "[REDACTED]";
export const DEFAULT_SENSITIVE_HEADERS = [
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
] as const;
export interface Redactor {
  headers(h: HeaderList): HeaderList;
  url(u: string): string; // query params by name
  jsonBody(bytes: Uint8Array): Uint8Array; // jsonPaths; non-JSON bodies pass through for fixtures only
}
export type DiagnosticEvent =
  | { kind: "send.start"; connector: string; request: string; method: string; url: string }
  | {
      kind: "attempt";
      connector: string;
      request: string;
      method: string;
      url: string;
      attempt: number;
      status: number | null;
      elapsedMs: number;
    }
  | { kind: "retry.wait"; connector: string; request: string; attempt: number; waitMs: number }
  | {
      kind: "send.end";
      connector: string;
      request: string;
      attempt: number;
      status: number | null;
      elapsedMs: number;
      ok: boolean;
    };
```

`url` in every event and in every error is `redactor.url(...)`. No event variant has a body
field (12.4). As a second line of defence, every string in an event or error message also passes
through `replaceKnownValues(ctx.knownSecrets)`. `emit` is
`if (callback) callback(build())`: the builder is a closure invoked only when a callback exists,
so nothing is allocated without one (12.5).

### Testing entry — Mock Sender and fixtures

```typescript
export type MatchRule =
  | { request: RequestDefinition } // by definition identity
  | { method: string; url: string | RegExp } // by method + URL pattern
  | { when: (req: TransportRequest) => boolean }; // predicate  (13.2)
export type MockReply =
  | { status: number; headers?: Record<string, string>; json?: unknown; body?: string }
  | { transportFailure: FailureKind } // any spec-033 kind (Amendment 3)
  | { delayMs: number; then: MockReply } // 13.5
  | { fixture: string }; // replay (14.2, 14.5)

export class MockSender implements HttpTransport {
  constructor(
    rules: readonly (readonly [MatchRule, MockReply | readonly MockReply[]])[],
    o?: { fixtures?: FixtureStore; record?: HttpTransport },
  );
  send(req: TransportRequest, signal: AbortSignal): Promise<TransportResponse>; // StrayRequestError (13.3)
  assertSent(match: MatchRule, times?: number): void;
  assertNotSent(match: MatchRule): void;
  assertSentInOrder(matches: readonly MatchRule[]): void;
  assertNothingSent(): void; // 13.4
}
export function testSecretSource(values: Record<string, string>): SecretSource; // 13.6
export function testClock(): Clock & { advance(ms: number): void };
export function seededRandom(seed: number): Random; // 17.6
```

A `readonly MockReply[]` replies in sequence, so retry tests can script 503, then 503, then 200.
With `record` set (14.1), the Mock Sender forwards to a real transport, then calls
`recordFixture`:

```
recordFixture(exchange, redactor, knownSecrets, store, name):
    fx = { request: { method, url: redactor.url(url), headers: redactor.headers(h), body: redactor.jsonBody(b) },
           response: { status, headers: redactor.headers(rh), body: redactor.jsonBody(rb) } }
    serialized = JSON.stringify(fx)
    for v in knownSecrets: if serialized.includes(v) or includes(base64(v)) or includes(encodeURIComponent(v)):
        throw UnredactedSecretError(credentialNameOf(v))          // 14.4 — nothing written
    store.write(name, fx)
```

The fixture check deliberately does **not** use `replaceKnownValues`. Its job is to force the SDK
Author to declare the Sensitive Field, rather than silently hiding a leak in a place nobody
declared. `FixtureStore` is `{ read(name): Promise<Fixture | undefined>; write(name, fx): Promise<void> }`,
with `memoryFixtureStore()` in `./testing` and `fsFixtureStore(dir)` in `./node`.

## Data Model

Nothing is persisted by this member. `TokenSet` is persisted by the consumer's `TokenStore`, and
`Fixture` files by a `FixtureStore`.

```mermaid
erDiagram
    CONNECTOR_DEFINITION ||--o{ RESOURCE_DEFINITION : "createSdk binds"
    RESOURCE_DEFINITION ||--|{ REQUEST_DEFINITION : "groups"
    CONNECTOR_DEFINITION ||--o| AUTHENTICATOR : "auth"
    AUTHENTICATOR ||--o{ CREDENTIAL_REFERENCE : "names"
    CONNECTOR_INSTANCE ||--|| CONNECTOR_DEFINITION : "instantiates"
    CONNECTOR_INSTANCE ||--o| REFRESH_GATE : "owns"
    REFRESH_GATE ||--o| TOKEN_SET : "caches"
    SEND_CONTEXT }o--|| REQUEST_DEFINITION : "for"
    SEND_CONTEXT ||--o{ ATTEMPT : "runs"
    FIXTURE }o--|| REQUEST_DEFINITION : "records"
```

| Field                                   | Type          | Nullable     | Meaning                                                      | Mutable after write                          |
| --------------------------------------- | ------------- | ------------ | ------------------------------------------------------------ | -------------------------------------------- |
| `ConnectorDefinition.origin`            | string        | no           | Scheme + host + port every URL is confined to                | no — frozen                                  |
| `SendContext.key`                       | string        | yes          | Idempotency Key for this Send                                | no — set once before Attempt 1 (7.4)         |
| `SendContext.knownSecrets`              | Set\<string\> | no           | Credential values seen this Send                             | append-only within the Send; discarded after |
| `TokenSet.accessToken` / `refreshToken` | string        | refresh: yes | Credentials; **personal data** for authorization-code grants | replaced by each Refresh; never logged       |
| `TokenSet.expiresAt`                    | epoch ms      | yes          | Absent means "treat as non-expiring"                         | replaced by each Refresh                     |
| `Fixture.request.headers`               | HeaderList    | no           | Redacted request headers                                     | written once                                 |
| `Fixture.response.body`                 | base64 bytes  | no           | Redacted by JSON path; non-JSON bodies are checked by 14.4   | written once                                 |

**PII (for `AGENTS.md`):** the member stores none. It transits OAuth tokens and any personal data
in provider bodies. The Redactor and 12.4 keep that data out of diagnostics. The consumer's
`TokenStore` owns storage.

### Migrations

None.

## Correctness Properties

Property 1: Base URL acceptance
For every candidate Base URL string, `defineConnector` succeeds exactly when the string parses
as an absolute URL whose scheme is `https`, or whose host is `localhost`, in 127.0.0.0/8, or
`::1`. A relative string raises `InvalidBaseUrlError` naming it. Any other scheme raises
`InsecureBaseUrlError` naming the scheme.
**Validates: Requirements 1.1, 1.2, 1.3**

Property 2: Filled URLs stay on the Connector Origin
For every Connector Base URL, every Path Template and every assignment of arbitrary Unicode
strings to its parameters (including `..`, `.`, `/`, `//host`, `%2F`, `?`, `#`, `@`, and
absolute URLs), `fillPath` either returns a URL whose origin equals the Connector Origin, whose
path starts with the Base URL's path, and whose decoded parameter segments equal the supplied
values, or it raises `OriginEscapeError` naming the Request Definition. In both cases the
transport is called 0 times.
**Validates: Requirements 2.4, 2.5**

Property 3: Latest layer wins
For every header or query name set at any subset of {Connector, Request Definition, Send} with
distinct values, the Transport Request carries the value from the latest layer present.
**Validates: Requirements 3.1**

Property 4: Pipeline order is fixed
For every choice of Connector and Request Definition request and response middleware lists
(lengths 0–4), the recorded call order within one Attempt is: Connector request middleware in
declaration order, Request Definition request middleware in declaration order, the
Authenticator, the transport, Request Definition response middleware in declaration order, then
Connector response middleware in declaration order.
**Validates: Requirements 3.2, 3.3, 3.4, 3.5**

Property 5: Decode or fail with paths
For every 2xx response body and every Standard Schema, the Send yields `value` equal to the
schema's validated output when validation succeeds. Otherwise it fails with
`ResponseValidationError` naming the Request Definition and the issue paths, and the error's
message contains no byte sequence of the body longer than 0 characters beyond the listed paths.
**Validates: Requirements 3.6, 3.7**

Property 6: Failures classify by status
For every final outcome in {Transport Failure} ∪ {status 100–599}, and every `expected` map, the
Send's result is one of the following. A Transport Failure yields `TransportError`. A status in
`expected` yields a Decoded Response of that schema. A status in 400–599 outside `expected`
yields exactly the status-error subclass for {400, 401, 403, 404, 409, 422, 429}, else
`ClientStatusError` for 4xx or `ServerStatusError` for 5xx, carrying status, method and redacted
URL. A status in 200–299 yields a Decoded Response.
**Validates: Requirements 4.1, 4.2, 4.3, 4.6**

Property 7: Nothing sensitive escapes
For every Connector with arbitrary Sensitive Fields and Authenticator, and every Send whose
Credential values, sensitive header, query and JSON-path values are random strings of length
≥ 8, no Diagnostic Event and no Connector Error message contains any of those values. Every
event and message shows the Redaction Marker in their place, and no Diagnostic Event carries a
request or response body. The default sensitive headers and the Authenticator's written names
are redacted without being declared.
**Validates: Requirements 1.6, 4.5, 12.2, 12.3, 12.4**

Property 8: Attempts follow the retry model
For every Retry Policy (maxAttempts 1–6), every method, key presence, and every sequence of
Attempt outcomes drawn from {Transport Failure of each spec-033 Failure Kind except `aborted`, 200, 400, 401, 404, 408, 409, 429, 500, 502,
503, 504}, the number of Attempts equals the reference model. The model continues while the
outcome is a Retryable Condition, the method is idempotent or a key is present, and attempts
are below maxAttempts. It stops at the first other outcome.
**Validates: Requirements 1.5, 6.1, 6.2, 6.3, 6.4**

Property 9: Waits are bounded and reproducible
For every Retry Policy and attempt index n, a planned wait without Retry-After lies in
[0, min(maxDelayMs, baseDelayMs·2ⁿ)]. A Retry-After at or below the cap yields exactly that
duration. A Retry-After above the cap on a non-final Attempt yields `RateLimitedError` carrying
it, with zero time waited. Two runs with the same `seededRandom` seed and the same outcome
sequence produce identical wait sequences.
**Validates: Requirements 6.5, 6.6, 6.7, 17.6**

Property 10: One Send, one key
For every Send against a Connector with an Idempotency Key header, whether its method is
non-idempotent or a key was supplied, and every number of Attempts, each Attempt carries the
same key value. A supplied key is sent byte-for-byte. Keys generated for distinct Sends are
distinct across 10,000 Sends.
**Validates: Requirements 7.1, 7.2, 7.4**

Property 11: Cancellation and timeout stop work
For every point at which a caller's signal fires (before Attempt 1, during an Attempt, during a
retry wait) the Send fails with `CancelledError`, and the transport receives 0 calls after that
point. For every Attempt whose transport exceeds `timeoutMs` under the test clock, that Attempt
is aborted and classified as a Transport Failure.
**Validates: Requirements 5.1, 5.2, 5.3, 5.4**

Property 12: Credentials are fetched per Attempt, and absence stops the Send early
For every Send of k Attempts, the Secret Source is asked once per Credential Reference per
Attempt. For every Credential Name the Secret Source lacks, the Send fails with
`CredentialUnavailableError` naming it, and the transport receives 0 calls for that Attempt.
**Validates: Requirements 8.2, 8.3**

Property 13: Refresh is single-flight and bounded
For every number N (1–50) of concurrent Sends on one Connector instance whose token is inside
the Refresh Window, the following hold. The token endpoint is called exactly once. Every Send's
first Attempt carries the refreshed Access Token. The Token Store's `save` is called once with
it. When the refresh fails, all N Sends fail with `AuthenticationError`. For every Send receiving
401 after a Refresh within that Send, no second Refresh occurs and the Send fails with an
authentication error.
**Validates: Requirements 9.3, 9.4, 9.5, 9.6, 9.7**

Property 14: State protects the code exchange
For every issued State Value and every returned string that differs from it, `exchange` raises
`StateMismatchError`, and the transport receives 0 calls. Every issued State Value decodes to
16 random bytes.
**Validates: Requirements 9.8, 9.9**

Property 15: Pagination is lazy, complete and bounded
For every sequence of Pages ending in a last Page, iterating yields the concatenation of every
Page's items in order, with Page k+1 fetched only after Page k's items are consumed. For every
sequence that repeats a cursor, the iteration fails with `PaginationLoopError`. For every
sequence longer than maxPages, it fails with `PageLimitError` after maxPages fetches. For every
early break after j items, the fetch count equals the number of Pages containing those j items.
**Validates: Requirements 10.2, 10.3, 10.4, 10.5, 10.7**

Property 16: Pools are bounded and ordered
For every input list (length 0–100), concurrency limit (1–10) and per-input outcome (success,
failure, random latency), the maximum observed in-flight count is ≤ the limit. The result list
has the input's length and order. Every input receives its own outcome regardless of failures
elsewhere.
**Validates: Requirements 11.1, 11.3, 11.4**

Property 17: The Mock Sender is an exact oracle
For every set of match rules and every sequence of Sends, each Exchange is answered by the first
matching rule's next reply. A Transport Failure or delay reply is observed as that failure or
delay. An Exchange matching no rule fails with `StrayRequestError` naming the method and redacted
URL. `assertSent`, `assertNotSent`, `assertSentInOrder` and `assertNothingSent` pass exactly when
the recorded Exchange log satisfies them.
**Validates: Requirements 13.1, 13.2, 13.3, 13.4, 13.5**

Property 18: Fixtures are redacted and faithful
For every recorded Exchange with random Credential values and Sensitive Field values, the written
Fixture contains none of those values, raw or base64- or percent-encoded. A Credential value
remaining in an undeclared position causes `UnredactedSecretError` with nothing written. Replaying
a written Fixture yields a Decoded Response deep-equal to the recorded one for every non-redacted
field.
**Validates: Requirements 14.1, 14.3, 14.4, 14.5**

Property 19: No callback, no diagnostics
For every Send outcome, when no Diagnostic Callback is supplied the event builder runs 0 times.
When one is supplied, the callback receives exactly one `send.start`, one `attempt` per Attempt,
one `retry.wait` per wait and one `send.end`.
**Validates: Requirements 12.1, 12.5**

### Requirement coverage

| Requirement | Criterion | Classification | Covered by                                                                          |
| ----------- | --------- | -------------- | ----------------------------------------------------------------------------------- |
| 1           | 1.1       | Universal      | Property 1                                                                          |
| 1           | 1.2       | Universal      | Property 1                                                                          |
| 1           | 1.3       | Universal      | Property 1                                                                          |
| 1           | 1.4       | Example        | case `default-timeout-30s`                                                          |
| 1           | 1.5       | Universal      | Property 8; case `default-single-attempt`                                           |
| 1           | 1.6       | Universal      | Property 7                                                                          |
| 2           | 2.1       | Example        | case `request-definition-shape`                                                     |
| 2           | 2.2       | Example        | case `call-input-types` (type-level)                                                |
| 2           | 2.3       | Example        | case `decoded-output-type` (type-level)                                             |
| 2           | 2.4       | Universal      | Property 2                                                                          |
| 2           | 2.5       | Universal      | Property 2                                                                          |
| 2           | 2.6       | Example        | case `sdk-exposes-resources`                                                        |
| 2           | 2.7       | Example        | case `duplicate-request-name`                                                       |
| 3           | 3.1       | Universal      | Property 3                                                                          |
| 3           | 3.2       | Universal      | Property 4                                                                          |
| 3           | 3.3       | Universal      | Property 4                                                                          |
| 3           | 3.4       | Universal      | Property 4                                                                          |
| 3           | 3.5       | Universal      | Property 4                                                                          |
| 3           | 3.6       | Universal      | Property 5                                                                          |
| 3           | 3.7       | Universal      | Property 5                                                                          |
| 4           | 4.1       | Universal      | Property 6                                                                          |
| 4           | 4.2       | Universal      | Property 6                                                                          |
| 4           | 4.3       | Universal      | Property 6                                                                          |
| 4           | 4.4       | Example        | case `status-error-exposes-body`                                                    |
| 4           | 4.5       | Universal      | Property 7                                                                          |
| 4           | 4.6       | Universal      | Property 6                                                                          |
| 5           | 5.1       | Universal      | Property 11                                                                         |
| 5           | 5.2       | Universal      | Property 11                                                                         |
| 5           | 5.3       | Universal      | Property 11                                                                         |
| 5           | 5.4       | Universal      | Property 11                                                                         |
| 6           | 6.1       | Universal      | Property 8                                                                          |
| 6           | 6.2       | Universal      | Property 8                                                                          |
| 6           | 6.3       | Universal      | Property 8                                                                          |
| 6           | 6.4       | Universal      | Property 8                                                                          |
| 6           | 6.5       | Universal      | Property 9                                                                          |
| 6           | 6.6       | Universal      | Property 9                                                                          |
| 6           | 6.7       | Universal      | Property 9                                                                          |
| 6           | 6.8       | Example        | case `default-retry-after-cap`                                                      |
| 7           | 7.1       | Universal      | Property 10                                                                         |
| 7           | 7.2       | Universal      | Property 10                                                                         |
| 7           | 7.3       | Example        | case `generated-key-is-uuid-v4`                                                     |
| 7           | 7.4       | Universal      | Property 10                                                                         |
| 8           | 8.1       | Example        | case `static-authenticators-apply`                                                  |
| 8           | 8.2       | Universal      | Property 12                                                                         |
| 8           | 8.3       | Universal      | Property 12                                                                         |
| 8           | 8.4       | Example        | case `literal-credential-is-type-error` (type-level)                                |
| 9           | 9.1       | Example        | case `client-credentials-grant`                                                     |
| 9           | 9.2       | Example        | case `authorization-code-grant-with-refresh`                                        |
| 9           | 9.3       | Universal      | Property 13                                                                         |
| 9           | 9.4       | Universal      | Property 13                                                                         |
| 9           | 9.5       | Universal      | Property 13                                                                         |
| 9           | 9.6       | Universal      | Property 13                                                                         |
| 9           | 9.7       | Universal      | Property 13                                                                         |
| 9           | 9.8       | Universal      | Property 14                                                                         |
| 9           | 9.9       | Universal      | Property 14                                                                         |
| 10          | 10.1      | Example        | case `three-paginators`                                                             |
| 10          | 10.2      | Universal      | Property 15                                                                         |
| 10          | 10.3      | Universal      | Property 15                                                                         |
| 10          | 10.4      | Universal      | Property 15                                                                         |
| 10          | 10.5      | Universal      | Property 15                                                                         |
| 10          | 10.6      | Example        | case `default-max-pages-1000`                                                       |
| 10          | 10.7      | Universal      | Property 15                                                                         |
| 11          | 11.1      | Universal      | Property 16                                                                         |
| 11          | 11.2      | Example        | case `default-pool-5`                                                               |
| 11          | 11.3      | Universal      | Property 16                                                                         |
| 11          | 11.4      | Universal      | Property 16                                                                         |
| 12          | 12.1      | Universal      | Property 19                                                                         |
| 12          | 12.2      | Universal      | Property 7                                                                          |
| 12          | 12.3      | Universal      | Property 7                                                                          |
| 12          | 12.4      | Universal      | Property 7                                                                          |
| 12          | 12.5      | Universal      | Property 19                                                                         |
| 13          | 13.1      | Universal      | Property 17                                                                         |
| 13          | 13.2      | Universal      | Property 17                                                                         |
| 13          | 13.3      | Universal      | Property 17                                                                         |
| 13          | 13.4      | Universal      | Property 17                                                                         |
| 13          | 13.5      | Universal      | Property 17                                                                         |
| 13          | 13.6      | Example        | case `test-secret-source`                                                           |
| 14          | 14.1      | Universal      | Property 18                                                                         |
| 14          | 14.2      | Example        | case `missing-fixture-error`                                                        |
| 14          | 14.3      | Universal      | Property 18                                                                         |
| 14          | 14.4      | Universal      | Property 18                                                                         |
| 14          | 14.5      | Universal      | Property 18                                                                         |
| 15          | 15.1      | Example        | case `connector-is-provider`                                                        |
| 15          | 15.2      | Example        | case `singleton-shares-token-state`                                                 |
| 15          | 15.3      | Example        | case `override-transport-with-mock`                                                 |
| 15          | 15.4      | Example        | case `ports-from-container`                                                         |
| 16          | 16.1      | Example        | case `adr-precondition` (review gate; OQ 1)                                         |
| 16          | 16.2      | Example        | case `member-conformance: scripts`                                                  |
| 16          | 16.3      | Example        | case `member-conformance: catalog-only`                                             |
| 16          | 16.4      | Example        | case `member-conformance: tier-tag`                                                 |
| 16          | 16.5      | Example        | case `test-placement`                                                               |
| 16          | 16.6      | Example        | case `no-secret-literal`                                                            |
| 17          | 17.1      | Example        | case `suite-offline-no-secrets`                                                     |
| 17          | 17.2      | Example        | case `pnpm-verify-green`                                                            |
| 17          | 17.3      | Example        | case `rejection-coverage-index`                                                     |
| 17          | 17.4      | Example        | cases `call-input-types`, `decoded-output-type`, `literal-credential-is-type-error` |
| 17          | 17.5      | Example        | case `pipeline-overhead-2ms`                                                        |
| 17          | 17.6      | Universal      | Property 9                                                                          |

## Error Handling

### Error hierarchy

```mermaid
graph TD
    CE[ConnectorError<br/>code: CONNECTOR_*] --> DE[DeclarationError]
    CE --> SE[SendError]
    DE --> D1[InvalidBaseUrlError]
    DE --> D2[InsecureBaseUrlError]
    DE --> D3[DuplicateRequestNameError]
    SE --> O1[OriginEscapeError]
    SE --> TE[TransportError]
    SE --> CX[CancelledError]
    SE --> RV[ResponseValidationError]
    SE --> RL[RateLimitedError<br/>retryAfterMs]
    SE --> AE[AuthenticationError]
    AE --> A1[CredentialUnavailableError<br/>credentialName]
    AE --> A2[StateMismatchError]
    SE --> ST[StatusError<br/>status, method, url, body]
    ST --> S4[ClientStatusError]
    ST --> S5[ServerStatusError]
    S4 --> BR[BadRequestError 400]
    S4 --> UA[UnauthorizedError 401]
    S4 --> FB[ForbiddenError 403]
    S4 --> NF[NotFoundError 404]
    S4 --> CF[ConflictError 409]
    S4 --> UE[UnprocessableEntityError 422]
    S4 --> TM[TooManyRequestsError 429<br/>retryAfterMs?]
    SE --> PE[PaginationError]
    PE --> P1[PaginationLoopError]
    PE --> P2[PageLimitError]
    CE --> TT[TestingError]
    TT --> T1[StrayRequestError]
    TT --> T2[MissingFixtureError]
    TT --> T3[UnredactedSecretError<br/>credentialName]
```

```typescript
export abstract class ConnectorError extends Error {
  abstract readonly code: `CONNECTOR_${string}`;
  /** Connector and Request Definition names; never a credential or body. */
  readonly connector?: string;
  readonly request?: string;
}
export abstract class StatusError extends SendError {
  readonly status: number;
  readonly method: string;
  readonly url: string; // redacted
  /** Raw bytes, readable on purpose (4.4) but excluded from message/toJSON/diagnostics (4.5). */
  readonly body: Uint8Array;
  json<T = unknown>(): T | undefined;
}
```

`StatusError.toJSON()` omits `body`, so a logger that serializes errors cannot leak it.

| Failure                   | Detection                                                                                                   | Response                           | Caller sees                                    | Retryable                     |
| ------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------- | ---------------------------------------------- | ----------------------------- |
| Bad Base URL              | `defineConnector`                                                                                           | throw at import time               | `InvalidBaseUrlError` / `InsecureBaseUrlError` | No                            |
| Path escapes origin       | `fillPath`                                                                                                  | refuse before any Exchange         | `OriginEscapeError`                            | No                            |
| Credential missing        | `SecretSource.get` returns nothing                                                                          | refuse the Attempt                 | `CredentialUnavailableError` (name only)       | No                            |
| Token refresh fails       | token endpoint status error or Transport Failure                                                            | reject every waiter; do not save   | `AuthenticationError`                          | No; the next Send tries again |
| 401 after refresh         | status 401 with `refreshedThisSend` set                                                                     | stop                               | `UnauthorizedError`                            | No                            |
| Transport Failure         | `TransportFailureError`: kind `dns`/`connect`/`network`/`timeout` retryable; other kinds stop (Amendment 2) | per Wait Planner                   | `TransportError` after the last Attempt        | Yes, if idempotent or keyed   |
| 408/429/502/503/504       | status                                                                                                      | per Wait Planner and `Retry-After` | status error or `RateLimitedError`             | Yes, if idempotent or keyed   |
| Other ≥ 400               | status                                                                                                      | stop, unless listed in `expected`  | status error subclass or Decoded Response      | No                            |
| Schema mismatch on 2xx    | `~standard.validate` issues                                                                                 | stop                               | `ResponseValidationError` (issue paths only)   | No                            |
| Caller cancels            | `signal.aborted`                                                                                            | abort the Attempt; skip waits      | `CancelledError`                               | No                            |
| Pagination loop / limit   | seen set / counter                                                                                          | stop the generator                 | `PaginationLoopError` / `PageLimitError`       | No                            |
| Unplanned request in test | no match rule                                                                                               | fail                               | `StrayRequestError`                            | No                            |
| Secret left in fixture    | known-value scan                                                                                            | write nothing                      | `UnredactedSecretError`                        | No                            |

**Partial-failure ordering:** within a Send, the only side effects are Exchanges with the
provider and, for OAuth, `TokenStore.save`.

- **Retries.** A non-idempotent Exchange is repeated only under the same Idempotency Key, so any
  prefix of Attempts is reconcilable by the provider's deduplication. Without a key it is never
  repeated.
- **Token refresh.** `TokenStore.save` runs after a successful token response and before any
  waiter proceeds. A crash between the response and `save` loses only the new token, and the
  next Send refreshes again. Providers that rotate refresh tokens on use make this a lost
  refresh token. That risk belongs to the consumer's `TokenStore` (OQ 5).
- **Fixtures.** A fixture is written only after the scan passes, so there is no partial fixture.

## Testing Strategy

Vitest with `fast-check` (`catalog:quality`, `^4.10.2`), inside each folder's `__tests__/`.
Every pipeline test injects `MockSender`, `testSecretSource`, `testClock` and `seededRandom`, so
the suite needs no network and no Credential (17.1). The suite's Vitest setup replaces the
global `fetch` with a function that throws, so an accidental real call fails loudly. Type-level
tests use `expectTypeOf` and `@ts-expect-error`, and are run by `typecheck`.

### Property-based tests

| Property | Generator / domain                                                                              | Assertion                                                                                          |
| -------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 1        | `fc.webUrl()` ∪ relative paths ∪ `http://` public/loopback hosts ∪ other schemes                | outcome matches the acceptance predicate; error class and message                                  |
| 2        | random base paths + templates with 0–3 params + `fc.fullUnicodeString()` ∪ attack strings       | origin equal and path-prefix holds, or `OriginEscapeError`; transport spy = 0 on error             |
| 3        | random name sets across 3 layers with distinct values                                           | the transport request header or query value equals the latest layer's                              |
| 4        | random middleware list lengths, each pushing its id to a log                                    | log equals the specified concatenation                                                             |
| 5        | arbitrary JSON bodies × a fixed family of zod/valibot schemas                                   | success deep-equals output; failure paths are listed and the body is absent from the message       |
| 6        | status 100–599 × random `expected` subsets × Transport Failure                                  | error class/status or Decoded Response per mapping                                                 |
| 7        | random secret strings (≥ 8 chars) in credentials, headers, query, JSON paths; random outcome    | no secret substring in any event or message; marker present; no body field                         |
| 8        | policy × method × key? × outcome sequences                                                      | Attempt count equals the reference model                                                           |
| 9        | policy × n × Retry-After (absent / ≤ cap / > cap, seconds and HTTP-date) × seed                 | bounds hold; exact RA; `RateLimitedError` with no clock advance; same seed gives the same sequence |
| 10       | non-idempotent Sends with 1–6 Attempts; supplied vs generated keys; 10,000 generated            | key constant per Send; supplied verbatim; generated unique                                         |
| 11       | cancel at a random phase; transport latency > timeout under the test clock                      | `CancelledError`; no later transport call; a timeout classified as Transport Failure               |
| 12       | 1–4 credential refs × k Attempts × missing subset                                               | `get` count = refs × attempts; a missing ref fails with its name and 0 transport calls             |
| 13       | N concurrent Sends with an expired token; refresh success/failure; a scripted 401 after refresh | 1 token call; same token on each; 1 save; all fail on failure; no second refresh                   |
| 14       | random issued states × random different returned strings                                        | `StateMismatchError`, 0 transport calls; decoded length 16                                         |
| 15       | random Page sequences; loop-injected; over-limit; random break index                            | yielded items, fetch counts and errors per model                                                   |
| 16       | inputs × concurrency × outcomes with random delays under the test clock                         | max in-flight ≤ limit; order; one outcome per input                                                |
| 17       | random rule sets and Send sequences                                                             | replies per rule; stray error; assertion truth equals log evaluation                               |
| 18       | random exchanges with secrets in declared and undeclared positions                              | declared: fixture clean and replay equal; undeclared: `UnredactedSecretError` and store unchanged  |
| 19       | random outcomes with/without a callback; builder spy                                            | builder calls 0 without a callback; exact event counts with one                                    |

### Example-level test cases

| Case                                    | Derived from | Setup                                                                                                                                                                                                                              | Expected                                                                                       |
| --------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `default-timeout-30s`                   | 1.4          | connector without `timeoutMs`                                                                                                                                                                                                      | `options.timeoutMs === 30_000`; a 30,001 ms stub times out under the test clock                |
| `default-single-attempt`                | 1.5          | no `retry`; 503 once                                                                                                                                                                                                               | 1 Attempt; `ServiceUnavailable` → `ServerStatusError`                                          |
| `request-definition-shape`              | 2.1          | each body kind                                                                                                                                                                                                                     | encoded body and content-type per kind                                                         |
| `call-input-types`                      | 2.2, 17.4    | `/a/:id` with query and body schemas                                                                                                                                                                                               | `expectTypeOf` requires `params.id`, query and body; extra/missing keys are `@ts-expect-error` |
| `decoded-output-type`                   | 2.3, 17.4    | response schema                                                                                                                                                                                                                    | `res.value` type equals the schema output                                                      |
| `sdk-exposes-resources`                 | 2.6          | two resources                                                                                                                                                                                                                      | `sdk.a.x` and `sdk.b.y` are callable                                                           |
| `duplicate-request-name`                | 2.7          | two definitions named `get` in one resource                                                                                                                                                                                        | `DuplicateRequestNameError("get")`                                                             |
| `status-error-exposes-body`             | 4.4          | 422 with JSON body                                                                                                                                                                                                                 | `err.json()` returns the body; `JSON.stringify(err)` lacks it                                  |
| `default-retry-after-cap`               | 6.8          | policy without a cap; `Retry-After: 61`                                                                                                                                                                                            | `RateLimitedError(61_000)`                                                                     |
| `generated-key-is-uuid-v4`              | 7.3          | generated key                                                                                                                                                                                                                      | matches the UUIDv4 pattern (122 random bits)                                                   |
| `static-authenticators-apply`           | 8.1          | each of bearer/basic/header/query                                                                                                                                                                                                  | the expected header or query is present in the transport request                               |
| `literal-credential-is-type-error`      | 8.4, 17.4    | `bearer("sk_live_x")`                                                                                                                                                                                                              | `@ts-expect-error` holds                                                                       |
| `client-credentials-grant`              | 9.1          | mock token endpoint                                                                                                                                                                                                                | the token request form is correct; the token is applied                                        |
| `authorization-code-grant-with-refresh` | 9.2          | code exchange, then expiry, then refresh                                                                                                                                                                                           | tokens saved; refresh used                                                                     |
| `three-paginators`                      | 10.1         | page, cursor and Link fixtures                                                                                                                                                                                                     | each yields all items                                                                          |
| `default-max-pages-1000`                | 10.6         | infinite unique cursors                                                                                                                                                                                                            | `PageLimitError(1000)` after 1000 fetches                                                      |
| `default-pool-5`                        | 11.2         | 20 slow inputs                                                                                                                                                                                                                     | max in-flight = 5                                                                              |
| `test-secret-source`                    | 13.6         | `testSecretSource({ "acme.api-key": "t" })`                                                                                                                                                                                        | header carries `t`; `process.env` is unread                                                    |
| `missing-fixture-error`                 | 14.2         | replay of a name the store lacks                                                                                                                                                                                                   | `MissingFixtureError(name)`                                                                    |
| `connector-is-provider`                 | 15.1         | module with `acme.provider` + mock transport                                                                                                                                                                                       | resolves `connector:acme`                                                                      |
| `singleton-shares-token-state`          | 15.2         | two SDK calls in one app                                                                                                                                                                                                           | one refresh across both                                                                        |
| `override-transport-with-mock`          | 15.3         | override `HTTP_TRANSPORT` with `MockSender`                                                                                                                                                                                        | Exchanges hit the mock                                                                         |
| `ports-from-container`                  | 15.4         | secret source and token store bound as providers                                                                                                                                                                                   | the connector uses the bound instances                                                         |
| `adr-precondition`                      | 16.1         | —                                                                                                                                                                                                                                  | review: the root barrel exports the verbs only after the ADR is Accepted                       |
| `member-conformance: *`                 | 16.2–16.4    | adapted from `packages/os/container/src/__tests__/`                                                                                                                                                                                | scripts, `catalog:`/`workspace:` only, `tier:lib`, zero runtime npm deps                       |
| `test-placement`                        | 16.5         | adapted                                                                                                                                                                                                                            | every test is under `__tests__/`                                                               |
| `no-secret-literal`                     | 16.6         | scan `src/**` (excluding tests) for product names read from `apps/*`/`services/*` directory names, hostnames outside `*.example`/`localhost`, and credential-shaped literals (`sk_live_`, `sk_test_`, `AKIA`, JWT-shaped, 32+ hex) | fails naming the file                                                                          |
| `suite-offline-no-secrets`              | 17.1         | `fetch` replaced with a throwing stub; `env` cleared of credential-looking names                                                                                                                                                   | suite passes                                                                                   |
| `pnpm-verify-green`                     | 17.2         | CI                                                                                                                                                                                                                                 | green                                                                                          |
| `rejection-coverage-index`              | 17.3         | a table from each rejection criterion to its test                                                                                                                                                                                  | complete                                                                                       |
| `pipeline-overhead-2ms`                 | 17.5         | 1,000 Sends against a zero-latency `MockSender`                                                                                                                                                                                    | p95 of (end − start) − transport time < 2 ms                                                   |

### Out of scope for automated testing

A live Exchange against a real provider. That belongs to the provider package's own recorded
fixtures, made once by a human with credentials. This member's suite runs with none.

## Open Questions

| #   | Question                                                                                                                                                                            | Blocking?                                               | Assumed for now                                                                                                                                                                                                                                                                                                                                                               | Resolved by                                           |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| 1   | The ADR required by 16.1: add `connector` (and `pipeline`, spec 032) to ADR-0007; family and owner of `defineConnector`/`defineRequest`/`defineResource`; the connector/http split. | **Yes**, for publishing the verbs                       | The verbs are **Factory verbs** owned by `@stackra/connector`; `connector.provider` uses the existing DI verb `defineFactory`. `@stackra/http` owns the wire (port, token, drivers, redirects, timeouts at the socket); `@stackra/connector` owns meaning (auth, retry, errors, pagination, decoding, redaction, fixtures). Neither retry nor auth exists in `@stackra/http`. | `architecture-guardian`                               |
| 2   | Build order: this spec cannot start until spec 032 (`@stackra/pipeline`) and spec 033's transport port and fetch driver exist.                                                      | **Yes**, for waves that import them                     | Tasks sequence after 032 and 033. The Mock Sender still implements `HttpTransport`, so tests need only the port, not a real driver.                                                                                                                                                                                                                                           | `spec-run` ordering                                   |
| 3   | `@stackra/schema` has no output-type inference or Standard Schema implementation, so it cannot back 2.3 today.                                                                      | No                                                      | Response schemas are Standard Schema v1 (zod/valibot/arktype). When spec 010 adds inference, an adapter `fromStackraSchema()` lands in this member.                                                                                                                                                                                                                           | spec 010 owner                                        |
| 4   | Spec 033 must return, not follow, a cross-origin 3xx, and must never carry `Authorization` or cookies across origins.                                                               | No for this spec's design; a requirement on spec 033    | Stated in the port's TSDoc. The spec 033 author was briefed.                                                                                                                                                                                                                                                                                                                  | spec 033                                              |
| 5   | Refresh-token rotation: a crash between the token response and `TokenStore.save` loses a rotated refresh token.                                                                     | No                                                      | Documented consumer risk. The `TokenStore` port may later gain a compare-and-set.                                                                                                                                                                                                                                                                                             | first OAuth consumer's spec                           |
| 6   | Vocabulary: the requirements call the provider-facing surface an "SDK", but ADR-0036's **SDK** archetype means a client for _our_ services.                                         | No                                                      | Packages built with this member are **provider** archetype. The code names the function `createSdk` because it describes what the value is.                                                                                                                                                                                                                                   | `docs-governance`                                     |
| 7   | Bridging OpenAPI-generated clients (`openapi-typescript`) into Request Definitions, so generated providers get this pipeline's safety.                                              | No                                                      | Out of scope; a later spec.                                                                                                                                                                                                                                                                                                                                                   | future spec                                           |
| 8   | Unenforced: "connector" must not be used for transports, and "driver" not for Connectors (ADR-0038).                                                                                | No                                                      | A naming check in `no-secret-literal`'s sibling test, scoped to this member. Repo-wide enforcement is `docs-governance`'s call.                                                                                                                                                                                                                                               | `package-steward`                                     |
| 9   | How a Credential value reaches `SecretSource` in production (Infisical `/services/<name>` vs Encore `secret()`).                                                                    | No for this member; **yes** for the first real consumer | Port only; `testSecretSource` for tests.                                                                                                                                                                                                                                                                                                                                      | first consumer's spec, per `.agents/rules/secrets.md` |
| 10  | No real provider is named yet (requirements Assumption 11).                                                                                                                         | Advisory for tasks                                      | The design was checked against a hypothetical payment gateway with idempotency keys and OAuth.                                                                                                                                                                                                                                                                                | product owner                                         |

## Amendments

### Amendment 3 — aligned with spec 033's design (2026-09-25)

**Decided by:** the user ("apply 031 edits"), on the required edits reported by spec 033's design
(its OQ 2).

- `TransportRequest` gains the optional `maxResponseBytes`. The `HeaderList` comment now states the
  case rule.
- The failure shape is spec 033's `TransportFailureError`: `code`, `kind`, `delivery` (derived from
  `kind`), `method`, `origin` and `path`. The Connector branches with `isTransportFailure()`.
- **The timeout conflict is fixed.** The Send arms its own attempt timer and reclassifies an
  `aborted` failure as `timeout` when that timer fired. See the Send pipeline section.
- `MockReply.transportFailure` accepts every Failure Kind.
- Errors escaping `HttpTransport.send` that are not Transport Failures are rethrown unchanged
  and never retried. Examples are spec 033's middleware origin-change error and spec 032's
  `STACKRA_PIPELINE_*` errors.
- No acceptance criterion changes. Properties 8 and 11 now hold under spec 033's `aborted`
  semantics.
