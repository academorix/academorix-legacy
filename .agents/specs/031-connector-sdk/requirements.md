# Requirements Document

## Intake

**Problem:** A service in this workspace has no shared way to talk to a third-party HTTP
API. Some examples: a regional payment gateway, an SMS provider, a government registry, or any
provider that ships neither a TypeScript SDK nor an OpenAPI document. Each integration would
hand-roll base URLs, credential injection, OAuth token refresh, retry, pagination, error mapping
and test doubles. Each would get the security-relevant parts subtly wrong in its own way:
credentials in logs, a payment `POST` retried without an idempotency key, recorded fixtures
committed with a live token. The reference `@stackra/nestjs-connector` promised this but
implements none of it. Saloon (PHP) is the proven model, but its defaults are unsafe for this
repository: it does not throw on error statuses, redaction is opt-in, it retries any method, and
it ignores `Retry-After`.

**Risk class:** critical. The member handles credentials (API keys, OAuth client secrets,
access and refresh tokens) on every exchange. It sits on the path of money-moving calls to
payment providers, where a duplicated `POST` is a duplicated charge. Its recorded fixtures and
diagnostics are the likeliest place for a secret to reach a file or a log. This spec has no
lighter path.

**Lifecycle path:** full spec, both review gates. The design gate decides the transport
boundary with `@stackra/http` and the verb families. The review of this document decides the
safety defaults, which every future integration inherits and which are the hardest to change
later.

**Placement (decided by the user, 2026-09-25):** a separate `@stackra/connector` member that
sends through `@stackra/http`'s transport, not a layer inside `@stackra/http`. The alternative
was presented and declined; the reason is recorded under Assumption 1.

**Numbering:** 031 is the next number after 030 and outside the 014–029 range that
`apps/academorix/docs/src/plans/os-package-roadmap.mdx` reserves.

## Discovery

**Current behaviour:** Nothing in this workspace sends an HTTP request to a third party through
a shared abstraction. `packages/os/` holds `application`, `cache`, `console`, `container`,
`contracts`, `ir`, `metadata`, `schema` and `testing`. There is no `http` member and no
`connector` member. The reference connector (`/Users/akouta/Projects/old/!New Folder With Items/New Folder With Items/connector`)
has 428 lines of TypeScript. Its `ConnectorModule.forRoot()` returns an empty Nest dynamic
module, `MockClient` is an empty class, and the only working code is three health indicators
(HTTP ping, DNS, certificate expiry). Its README's claims of "OAuth2, pagination, retry, and
testing" have no code behind them. The reference `http` package (6,294 lines) is a Nest-bound
HTTP client with `axios` and `fetch` "connectors" (meaning transports), plus interceptors,
middleware, parsers and a React subpath. Saloon v4 (9,341 lines of PHP) provides:

- a `Connector` with `resolveBaseUrl()`, and a `Request` holding its method and endpoint;
- a `PendingRequest` that boots and merges connector and request properties through ordered
  middleware pipes, and senders behind a `Sender` contract;
- authenticators (token, basic, header, query, digest, certificate, multi) and OAuth2 grants
  (authorization code with `state`, client credentials, refresh);
- per-status exception classes;
- a `MockClient` with `assertSent`/`assertNotSent`/`assertSentInOrder`/`assertSentCount`/
  `assertNothingSent`, and fixtures with record-and-replay;
- concurrent `Pool`s.

Saloon's defaults, each read in source:

- retry is off (`$maxTries = … ?? 1`) and, once on, retries any failure regardless of method,
  with no jitter and no `Retry-After` handling;
- a response with an error status does not throw unless the `AlwaysThrowOnErrors` plugin is
  added;
- fixture redaction hooks (`defineSensitiveHeaders`, `defineSensitiveJsonParameters`,
  `defineSensitiveRegexPatterns`) return `[]` by default, so a recorded fixture keeps
  `Authorization` verbatim;
- stray-request prevention is a global opt-in in `Config`;
- pagination is not in core.

**Repository topology:** The new member would sit at `packages/os/connector` (`@stackra/connector`,
`tier:lib`) beside the `http` member that ADR-0007 lists but nobody has built
(`packages/os/http`, `@stackra/http`). Response decoding sits beside `packages/os/schema`
(spec 010). Consumers are future product integrations under `packages/<product>/*` (the
package half of a service, ADR-0031). A provider SDK built on this member is itself a
`packages/*` member.

**Dependencies:**

- `@stackra/http`: absent. Roadmap spec 019 ("`events`, `http`, `config` — completion") is the
  one that builds it, and it depends on spec 013 (keyed resolution).
- `@stackra/schema`: present, spec 010.
- `@stackra/container` / `@stackra/application`: present in part. `defineApplication` is not
  yet implemented (spec 004).
- Node 24 (`mise.toml`) provides a global `fetch` and `AbortSignal.timeout`.
- No HTTP-client, OAuth or mocking library is in any `pnpm-workspace.yaml` catalog.
- Secrets reach runtime code by a mechanism this repository has not decided yet
  (`.agents/rules/secrets.md`: "Do not invent an in-repo secret-loading convention …
  speculatively").

**Ownership:**

- `architecture-guardian`: a member absent from ADR-0007, verbs absent from ADR-0037's
  families, and the connector/http split.
- `package-steward`: the member's shape.
- `dependency-steward`: any catalog entry.
- `test-engineer`: the mock sender and fixtures.
- The human owner of `.agents/rules/secrets.md`: how a credential value reaches the connector.

**Constraints:**

- `apps/academorix/docs/src/adr/0007-os-package-family.md`: `http` is a member, `connector` is not.
- `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`: a new verb names its family and
  owner in the same change.
- `apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md`: "drivers" is the
  word for interchangeable implementations. That frees "connector" from the reference `http`
  package's meaning of "transport".
- `apps/academorix/docs/src/adr/0039-one-application-verb-and-its-options.md`: the `onDiagnostic`
  callback is the diagnostic channel; no logger dependency.
- `apps/academorix/docs/src/adr/0031-service-package-pairing.md`, `0036-package-shape-follows-archetype.md`,
  `0021-tier-dependency-direction.md`, `0034-test-file-placement.md`.
- `.agents/rules/secrets.md`: no secret value in a file, test, fixture or log; tests need zero
  secrets.
- `.agents/rules/versions.md`, `task-vocabulary.md`, `workspace-layout.md`.

**Sources:**

| Source                                                                                                               | What it established                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `node tools/spec/spec-status.mjs --json`                                                                             | Highest spec is 030; no connector or http spec exists                                                                              |
| `ls packages/os`                                                                                                     | No `http` or `connector` member exists                                                                                             |
| reference `connector/package.json`, `src/index.ts`, `src/connector.module.ts`, `src/testing/mock-client.ts`, `wc -l` | 428 lines; empty module; empty `MockClient`; only health indicators work; Nest peer dependencies                                   |
| reference `http/package.json`, `src/core/connectors/*`, `wc -l`                                                      | 6,294-line Nest HTTP client; "connectors" there are axios/fetch transports                                                         |
| saloon-4 `composer.json`, `find src`, `wc -l`                                                                        | 9,341 lines of PHP on Guzzle/PSR-7; component inventory above                                                                      |
| saloon-4 `Traits/Connector/SendsRequests.php` lines 29–60, 166                                                       | retry defaults to 1 try; retries unless a `handleRetry` callback refuses; optional exponential backoff; no jitter or `Retry-After` |
| saloon-4 `Http/Response.php` lines 401–492, `Traits/Plugins/AlwaysThrowOnErrors.php`                                 | error statuses throw only when the connector, request or plugin opts in                                                            |
| saloon-4 `Http/Faking/Fixture.php` lines 195–282                                                                     | redaction hooks exist and default to empty                                                                                         |
| saloon-4 `Http/Faking/MockClient.php` lines 240–297, `Config.php`, `Exceptions/StrayRequestException.php`            | assertion surface; stray-request prevention is opt-in                                                                              |
| saloon-4 `Contracts/OAuthAuthenticator.php`, `Traits/OAuth2/AuthorizationCodeGrant.php`                              | token has access, refresh and expiry; authorization URL carries `state`; `expectedState` is checked on exchange                    |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                                                                        | `http` = "HTTP primitives"; no `connector`                                                                                         |
| `apps/academorix/docs/src/plans/os-package-roadmap.mdx` lines 187–229                                                           | the word "connectors" for http transports; http is completed by spec 019 after 013                                                 |
| `apps/academorix/docs/src/plans/container-architecture-consolidation.mdx` lines 94–115                                          | an SDK type for our own API "never changes independently → generate"                                                               |
| `.agents/rules/secrets.md`                                                                                           | no committed secret; no speculative secret-loading convention; tests use none                                                      |
| `pnpm-workspace.yaml`                                                                                                | no HTTP-client, OAuth or mock library catalogued                                                                                   |
| `mise.toml`                                                                                                          | Node 24                                                                                                                            |

## Introduction

This spec defines `@stackra/connector`: the primitive an SDK Author uses to describe one
third-party HTTP API once, as a Connector (where it lives, how to authenticate, how to retry)
and a set of Request Definitions (what each endpoint takes and returns). An Integration Author
then calls that API as typed functions. Every exchange goes through one pipeline that applies
credentials, keeps the request on the provider's origin, retries only what is safe to retry,
decodes the response against a schema, and turns failures into typed errors. Tests exercise the
same SDK without a network or a credential.

It is not the transport. `@stackra/http` moves bytes; this member decides what the bytes mean
for one provider. It is also not the tool for every integration:

- a provider whose official SDK is sound (Stripe) is wrapped as a driver behind the product's
  own port;
- an API with an OpenAPI document gets a generated client;
- this workspace's own services get generated clients.

The Connector is for the remainder, which in the Gulf market is most payment gateways, SMS
aggregators and government services.

The safety defaults are the point of this spec and differ deliberately from Saloon:

- error statuses fail by default;
- retry is limited to idempotent exchanges;
- credentials and sensitive fields are redacted before any diagnostic or fixture is written;
- a request that tries to leave the provider's origin is refused.

**Users:**

- SDK Author: a developer writing a provider SDK package with this member.
- Integration Author: a developer calling a provider SDK from a service's package.
- Test Author: a developer testing code that calls a provider SDK.
- Security Reviewer: the reviewer checking an SDK for credential and data leakage.

**Business outcome:** Every third-party integration in this workspace carries the same audited
handling of credentials, retries and personal data. Adding a provider becomes a declaration
exercise rather than a new place for a charge to be duplicated or a token to leak.

**In scope:**

- declaring Connectors, Request Definitions and Resources;
- the send pipeline and its ordering;
- origin confinement;
- response decoding;
- typed failures;
- timeouts and cancellation;
- the retry policy and Retry-After;
- Idempotency Keys;
- static credentials and OAuth 2.0 (client credentials, authorization code with state, refresh
  with single-flight);
- pagination;
- bounded concurrency;
- the Mock Sender, stray-request refusal and assertions;
- fixtures with mandatory redaction;
- redacted diagnostics.

**Out of scope:**

- **The transport itself:** connection pooling, proxies, TLS and HTTP/2. That is
  `@stackra/http`'s job.
- **Generating an SDK from OpenAPI:** a different tool (see design research).
- **Our own services' clients:** these are generated, per the consolidation plan.
- **Wrapping official SDKs such as Stripe's:** that belongs to a driver behind a product port,
  not a Connector.
- **Inbound webhooks and signature verification:** the direction is inbound, and there is an
  ADR-0007-adjacent `webhook` reference.
- **Digest, client-certificate and multi-authenticator auth, XML and streamed bodies:** no
  consumer is named; they can be added when one is.
- **Persisting OAuth tokens:** this member defines the Token Store port; where tokens live is
  the consumer's decision, because it is a personal-data and residency question.
- **Rate-limit budgeting across processes:** `rate-limit` is a separate ADR-0007 member.
- **Health indicators:** from the reference; `health` is a separate member.

**Measurable success:**

- A provider SDK built on this member passes its test suite with no network access and no
  credential present (criteria 13.1, 17.1).
- A recorded fixture for an authenticated exchange contains no credential value (criterion 14.3).
- A `POST` to a provider is retried only when it carries an Idempotency Key (criteria 6.2, 6.3).

## Glossary

| Term                                                           | Definition                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Connector Package                                              | The workspace member `packages/os/connector`, published as `@stackra/connector`.                                                                                                                                                                                           |
| HTTP Package                                                   | The workspace member `packages/os/http` (`@stackra/http`), which owns the transport.                                                                                                                                                                                       |
| HTTP Transport                                                 | The HTTP Package's interface that performs one Exchange on the wire.                                                                                                                                                                                                       |
| Connector                                                      | One configured client for one third-party API: Base URL, default headers and query, Authenticator, Retry Policy, Timeout, and Sensitive Fields.                                                                                                                            |
| Base URL                                                       | The absolute URL every Request Definition of a Connector is resolved against. Its scheme, host and port form the Connector Origin.                                                                                                                                         |
| Connector Origin                                               | The scheme, host and port of a Connector's Base URL.                                                                                                                                                                                                                       |
| Request Definition                                             | A declared endpoint: method, Path Template, query shape, body kind and shape, and Response Schema.                                                                                                                                                                         |
| Path Template                                                  | A path with named parameters, such as `/customers/:id`.                                                                                                                                                                                                                    |
| Resource                                                       | A named group of Request Definitions exposed together, such as `customers`.                                                                                                                                                                                                |
| SDK                                                            | The typed surface an SDK Author exports: a Connector plus its Resources.                                                                                                                                                                                                   |
| Send                                                           | One call by an Integration Author that produces one Decoded Response or one Connector Error, across one or more Attempts.                                                                                                                                                  |
| Attempt                                                        | One Exchange within a Send.                                                                                                                                                                                                                                                |
| Exchange                                                       | One HTTP request and its response, or its Transport Failure.                                                                                                                                                                                                               |
| Request Middleware                                             | A step that may change an outgoing request before an Attempt.                                                                                                                                                                                                              |
| Response Middleware                                            | A step that may inspect or change a response before decoding.                                                                                                                                                                                                              |
| Response Schema                                                | The schema a successful response body is decoded against.                                                                                                                                                                                                                  |
| Decoded Response                                               | The typed value produced by decoding a response body against its Response Schema, together with its status and headers.                                                                                                                                                    |
| Connector Error                                                | The base of every failure the Connector Package reports.                                                                                                                                                                                                                   |
| Transport Failure                                              | An Attempt that produced no HTTP response, reported by the HTTP Transport with one Failure Kind (spec 033): `invalid-request`, `insecure-scheme`, `dns`, `connect`, `tls`, `network`, `timeout`, `aborted`, `body-too-large`, `redirect-limit` or `redirect-unobservable`. |
| Status Failure                                                 | A response whose status is 400 or higher.                                                                                                                                                                                                                                  |
| Retryable Condition                                            | A Transport Failure of kind `dns`, `connect`, `network` or `timeout`, or a Status Failure with status 408, 429, 502, 503 or 504. (Amendment 2)                                                                                                                             |
| Idempotent Method                                              | `GET`, `HEAD`, `OPTIONS`, `PUT` or `DELETE`.                                                                                                                                                                                                                               |
| Idempotency Key                                                | A value sent in a Connector-declared header so the provider can recognise repeated Attempts of one Send.                                                                                                                                                                   |
| Retry Policy                                                   | Maximum Attempts, base delay, maximum delay and the Retry-After cap for a Connector or Request Definition.                                                                                                                                                                 |
| Retry-After                                                    | The response header stating when a request may be repeated, as seconds or an HTTP date.                                                                                                                                                                                    |
| Timeout                                                        | The longest time one Attempt may take before becoming a Transport Failure.                                                                                                                                                                                                 |
| Credential                                                     | A secret value used for authentication: an API key, a password, a client secret, an access token or a refresh token.                                                                                                                                                       |
| Credential Name                                                | The non-secret identifier of a Credential, used in errors and diagnostics.                                                                                                                                                                                                 |
| Secret Source                                                  | The port the Connector Package asks for a Credential's value by Credential Name at send time.                                                                                                                                                                              |
| Authenticator                                                  | The component that applies Credentials to an outgoing request.                                                                                                                                                                                                             |
| Access Token                                                   | An OAuth 2.0 bearer token with an optional expiry.                                                                                                                                                                                                                         |
| Refresh Token                                                  | An OAuth 2.0 token exchanged for a new Access Token.                                                                                                                                                                                                                       |
| Token Store                                                    | The consumer-supplied port that loads and saves an Access Token and Refresh Token for one Connector.                                                                                                                                                                       |
| Refresh                                                        | Exchanging a Refresh Token, or client credentials, for a new Access Token.                                                                                                                                                                                                 |
| Refresh Window                                                 | 60 seconds before an Access Token's expiry.                                                                                                                                                                                                                                |
| Authorization Code Flow                                        | The OAuth 2.0 grant in which a user is redirected to the provider and returns with a code and a State Value.                                                                                                                                                               |
| State Value                                                    | The unguessable value bound to one authorization request and checked on its return.                                                                                                                                                                                        |
| Paginator                                                      | The strategy that turns a paged Request Definition into a sequence of items: page-number, cursor or Link-header.                                                                                                                                                           |
| Page                                                           | One response within a paginated sequence.                                                                                                                                                                                                                                  |
| Pool                                                           | A bounded-concurrency execution of many Sends.                                                                                                                                                                                                                             |
| Mock Sender                                                    | The Connector Package's test replacement for the HTTP Transport, answering Exchanges from declared responses.                                                                                                                                                              |
| Stray Request                                                  | An Exchange the Mock Sender has no declared response for.                                                                                                                                                                                                                  |
| Fixture                                                        | A recorded Exchange stored as a file and replayed by the Mock Sender.                                                                                                                                                                                                      |
| Sensitive Field                                                | A header name, query parameter name or body path whose value is replaced before a Fixture or Diagnostic Event is written.                                                                                                                                                  |
| Redaction Marker                                               | The literal `[REDACTED]`.                                                                                                                                                                                                                                                  |
| Diagnostic Event                                               | A structured record of a Send's progress: start, Attempt, retry, completion or failure.                                                                                                                                                                                    |
| Diagnostic Callback                                            | The caller-supplied function that receives Diagnostic Events (ADR-0039 Decision 6).                                                                                                                                                                                        |
| SDK Author, Integration Author, Test Author, Security Reviewer | As in the Introduction.                                                                                                                                                                                                                                                    |
| Type Checker                                                   | The TypeScript compiler run by the `typecheck` task.                                                                                                                                                                                                                       |
| Workspace Quality Gate                                         | As in spec 004.                                                                                                                                                                                                                                                            |

## Requirements

### Requirement 1: Declaring a Connector

**User Story:** As an SDK Author, I want to declare a provider's Base URL, defaults, authentication and retry once, so that every Request Definition in the SDK inherits them.

#### Acceptance Criteria

1. THE Connector Package SHALL produce a Connector from a Base URL, default headers, default query parameters, an Authenticator, a Retry Policy, a Timeout and a list of Sensitive Fields.
2. IF a Connector's Base URL is not an absolute URL, THEN THE Connector Package SHALL reject the Connector with an error naming the Base URL.
3. IF a Connector's Base URL uses a scheme other than `https` and a host other than a loopback address, THEN THE Connector Package SHALL reject the Connector with an error naming the scheme.
4. WHEN a Connector declares no Timeout, THE Connector Package SHALL apply a Timeout of 30 seconds per Attempt.
5. WHEN a Connector declares no Retry Policy, THE Connector Package SHALL apply a Retry Policy of 1 Attempt.
6. THE Connector Package SHALL treat `authorization`, `proxy-authorization`, `cookie`, `set-cookie` and the header or query parameter each Authenticator writes as Sensitive Fields for every Connector, in addition to the Connector's declared Sensitive Fields.

### Requirement 2: Declaring Request Definitions and Resources

**User Story:** As an SDK Author, I want each endpoint declared as data with its inputs and response shape, so that the Integration Author's call is typed end to end.

#### Acceptance Criteria

1. THE Connector Package SHALL produce a Request Definition from a method, a Path Template, a query shape, a body kind of `none`, `json`, `form`, `multipart` or `text`, a body shape, and a Response Schema.
2. WHEN an Integration Author calls a Request Definition, THE Type Checker SHALL require exactly the Path Template's parameters, the declared query shape and the declared body shape.
3. WHEN a Send completes, THE Type Checker SHALL type the Decoded Response's value as the Response Schema's output type.
4. WHEN the Connector Package fills a Path Template, THE Connector Package SHALL percent-encode each parameter value as one path segment.
5. IF a filled Path Template or a query value resolves to a URL whose origin differs from the Connector Origin, THEN THE Connector Package SHALL reject the Send before any Exchange with an error naming the Request Definition.
6. THE Connector Package SHALL group Request Definitions into named Resources exposed as properties of the SDK.
7. IF two Request Definitions in one Resource share a name, THEN THE Connector Package SHALL reject the Resource with an error naming the duplicated name.

### Requirement 3: The send pipeline

**User Story:** As an SDK Author, I want one fixed order in which defaults, per-request values, middleware and authentication apply, so that I can predict the request that reaches the provider.

#### Acceptance Criteria

1. WHEN a header or query parameter is set at more than one of Connector, Request Definition and Send, THE Connector Package SHALL use the value set at the latest of Connector, Request Definition, Send.
2. THE Connector Package SHALL run Request Middleware in the order Connector middleware, then Request Definition middleware, each in declaration order.
3. THE Connector Package SHALL apply the Authenticator after the last Request Middleware of each Attempt.
4. THE Connector Package SHALL run Response Middleware in the order Request Definition middleware, then Connector middleware, each in declaration order.
5. THE Connector Package SHALL send each Exchange through the HTTP Transport.
6. WHEN a response has a status from 200 to 299, THE Connector Package SHALL decode the response body against the Request Definition's Response Schema.
7. IF a response body fails the Response Schema, THEN THE Connector Package SHALL fail the Send with a response-validation error naming the Request Definition and the failing schema paths.

### Requirement 4: Typed failures

**User Story:** As an Integration Author, I want failures I can branch on by kind, so that a 404 and a provider outage are handled differently without parsing messages.

#### Acceptance Criteria

1. IF an Attempt ends in a Transport Failure and no further Attempt is permitted, THEN THE Connector Package SHALL fail the Send with a transport error.
2. IF the final response of a Send is a Status Failure, THEN THE Connector Package SHALL fail the Send with a status error carrying the status, the method and the redacted URL.
3. THE Connector Package SHALL provide a distinct status error kind for each of 400, 401, 403, 404, 409, 422 and 429, one for the remaining 4xx statuses and one for 5xx statuses.
4. THE Connector Package SHALL make the response body of a status error readable from the error as a separate field.
5. THE Connector Package SHALL exclude the response body and Sensitive Field values from each Connector Error's message.
6. WHERE a Request Definition declares a status from 400 to 599 as expected, WHEN a response carries the declared status, THE Connector Package SHALL return the response as a Decoded Response of the declared error shape instead of failing.

### Requirement 5: Timeouts and cancellation

**User Story:** As an Integration Author, I want a hung provider bounded and a caller able to cancel, so that one slow provider cannot hold a request thread open indefinitely.

#### Acceptance Criteria

1. IF an Attempt exceeds the Timeout, THEN THE Connector Package SHALL abort the Attempt and record the Attempt as a Transport Failure.
2. WHEN an Integration Author's cancellation signal fires during a Send, THE Connector Package SHALL abort the current Attempt.
3. WHEN an Integration Author's cancellation signal fires during a Send, THE Connector Package SHALL fail the Send with a cancellation error.
4. WHILE a Send's cancellation signal has fired, THE Connector Package SHALL start 0 further Attempts for that Send.

### Requirement 6: Retry

**User Story:** As an SDK Author integrating a payment provider, I want retries only where repeating the request cannot duplicate its effect, so that a transient failure never becomes a second charge.

#### Acceptance Criteria

1. WHILE a Send has used fewer Attempts than its Retry Policy's maximum, WHEN an Attempt ends in a Retryable Condition, THE Connector Package SHALL start another Attempt.
2. IF an Attempt of a Send whose method is not an Idempotent Method ends in a Retryable Condition and the Send carries no Idempotency Key, THEN THE Connector Package SHALL fail the Send without a further Attempt.
3. WHERE a Send carries an Idempotency Key, WHEN an Attempt ends in a Retryable Condition, THE Connector Package SHALL treat the Send as retryable regardless of method.
4. IF an Attempt ends in a Status Failure other than 408, 429, 502, 503 or 504, THEN THE Connector Package SHALL fail the Send without a further Attempt.
5. WHEN the Connector Package waits between Attempts without a Retry-After, THE Connector Package SHALL wait a random duration between 0 and the lesser of the maximum delay and the base delay multiplied by 2 to the power of the number of Attempts already made.
6. WHEN a retryable response carries a Retry-After within the Retry-After cap, THE Connector Package SHALL wait the Retry-After duration before the next Attempt.
7. IF a retryable response carries a Retry-After beyond the Retry-After cap, THEN THE Connector Package SHALL fail the Send with a rate-limited error carrying the Retry-After duration, without waiting.
8. WHEN a Connector declares a Retry Policy without a Retry-After cap, THE Connector Package SHALL apply a Retry-After cap of 60 seconds.

### Requirement 7: Idempotency Keys

**User Story:** As an SDK Author for a provider that supports idempotency, I want each logical call to carry one key across its retries, so that the provider can deduplicate it.

#### Acceptance Criteria

1. WHERE a Connector declares an Idempotency Key header, WHEN a Send uses a method other than an Idempotent Method, THE Connector Package SHALL attach an Idempotency Key to the Send.
2. WHEN an Integration Author supplies an Idempotency Key for a Send, THE Connector Package SHALL send the supplied value unchanged.
3. WHEN the Connector Package generates an Idempotency Key, THE Connector Package SHALL generate a value with at least 122 bits of randomness.
4. THE Connector Package SHALL send one Idempotency Key value on each Attempt of one Send.

### Requirement 8: Static credentials

**User Story:** As an SDK Author, I want credentials fetched by name when a request is sent, so that a credential value never lives in the SDK's source or configuration file.

#### Acceptance Criteria

1. THE Connector Package SHALL provide Authenticators for a bearer token, HTTP basic credentials, a named header, and a named query parameter.
2. WHEN an Authenticator applies a Credential, THE Connector Package SHALL obtain the Credential's value from the Secret Source by Credential Name for that Attempt.
3. IF the Secret Source returns no value for a Credential Name, THEN THE Connector Package SHALL fail the Send before any Exchange with an error naming the Credential Name.
4. IF a Connector declaration contains a literal Credential value in place of a Credential Name, THEN THE Type Checker SHALL report an error.

### Requirement 9: OAuth 2.0

**User Story:** As an SDK Author for an OAuth-protected provider, I want token acquisition and refresh handled once, correctly under concurrency, so that parallel calls do not stampede the token endpoint or use an expired token.

#### Acceptance Criteria

1. THE Connector Package SHALL provide an Authenticator for the OAuth 2.0 client-credentials grant.
2. THE Connector Package SHALL provide an Authenticator for the OAuth 2.0 authorization-code grant with Refresh.
3. WHILE an Access Token is inside its Refresh Window, WHEN a Send starts, THE Connector Package SHALL Refresh before the Send's first Attempt.
4. WHEN two or more Sends on one Connector need a Refresh at one time, THE Connector Package SHALL perform one Refresh and apply its Access Token to each waiting Send.
5. WHEN a Refresh succeeds, THE Connector Package SHALL save the new Access Token and Refresh Token to the Token Store.
6. IF a Refresh fails, THEN THE Connector Package SHALL fail each waiting Send with an authentication error.
7. IF an Attempt returns 401 after a Refresh within the same Send, THEN THE Connector Package SHALL fail the Send with an authentication error without a second Refresh.
8. WHEN an SDK Author requests an authorization URL, THE Connector Package SHALL include a State Value with at least 128 bits of randomness.
9. IF the State Value returned with an authorization code differs from the State Value issued, THEN THE Connector Package SHALL reject the code exchange with a state-mismatch error before any Exchange.

### Requirement 10: Pagination

**User Story:** As an Integration Author, I want to iterate a paged endpoint as one sequence, so that I do not write page loops per provider.

#### Acceptance Criteria

1. THE Connector Package SHALL provide Paginators for page-number, cursor, and Link-header pagination.
2. WHEN an Integration Author iterates a paginated Request Definition, THE Connector Package SHALL request each next Page only after the consumer has taken the items of the previous Page.
3. WHEN the Paginator determines that a Page is the last Page, THE Connector Package SHALL end the sequence.
4. IF a cursor or next-link value repeats a value already seen in the same iteration, THEN THE Connector Package SHALL fail the iteration with a pagination-loop error.
5. IF an iteration reaches the maximum Page count, THEN THE Connector Package SHALL fail the iteration with a page-limit error naming the limit.
6. WHEN a paginated Request Definition declares no maximum Page count, THE Connector Package SHALL apply a maximum of 1000 Pages.
7. WHEN an Integration Author stops iterating early, THE Connector Package SHALL start 0 further Exchanges for that iteration.

### Requirement 11: Bounded concurrency

**User Story:** As an Integration Author sending many calls, I want a concurrency limit and results I can match to inputs, so that I do not trip a provider's rate limit or lose track of which call failed.

#### Acceptance Criteria

1. WHILE a Pool runs, THE Connector Package SHALL keep the number of in-flight Sends at or below the Pool's concurrency limit.
2. WHEN a Pool declares no concurrency limit, THE Connector Package SHALL apply a concurrency limit of 5.
3. WHEN a Pool completes, THE Connector Package SHALL return one outcome per input, in input order, each either a Decoded Response or a Connector Error.
4. IF one Send in a Pool fails, THEN THE Connector Package SHALL continue the Pool's remaining Sends.

### Requirement 12: Diagnostics and redaction

**User Story:** As a Security Reviewer, I want every observable trace of an exchange redacted by default, so that turning on diagnostics cannot leak a credential or a person's data.

#### Acceptance Criteria

1. WHERE a Diagnostic Callback is supplied, THE Connector Package SHALL emit a Diagnostic Event at each Send start, Attempt completion, retry wait and Send completion.
2. THE Connector Package SHALL include in each Diagnostic Event the Request Definition name, method, redacted URL, Attempt number, status and elapsed milliseconds.
3. THE Connector Package SHALL replace each Sensitive Field value with the Redaction Marker in each Diagnostic Event and each Connector Error.
4. THE Connector Package SHALL exclude request and response bodies from each Diagnostic Event.
5. WHILE no Diagnostic Callback is supplied, THE Connector Package SHALL construct 0 Diagnostic Events.

### Requirement 13: Testing with the Mock Sender

**User Story:** As a Test Author, I want an SDK exercised against declared responses with no network, and any unplanned call to fail the test, so that tests are deterministic and cannot reach a real provider.

#### Acceptance Criteria

1. WHILE the Mock Sender replaces the HTTP Transport, THE Connector Package SHALL answer each Exchange from the Mock Sender's declared responses.
2. THE Mock Sender SHALL match a declared response by Request Definition, by method and URL pattern, or by a caller-supplied predicate.
3. IF an Exchange is a Stray Request, THEN THE Mock Sender SHALL fail the Send with a stray-request error naming the method and redacted URL.
4. THE Mock Sender SHALL provide assertions for a Request Definition sent, not sent, sent a given number of times, sent in a given order, and nothing sent.
5. WHEN the Mock Sender declares a Transport Failure or a delay for an Exchange, THE Connector Package SHALL treat the Exchange as that Transport Failure or delay.
6. WHILE the Mock Sender replaces the HTTP Transport, THE Connector Package SHALL obtain Credentials from a Secret Source supplied by the test.

### Requirement 14: Fixtures

**User Story:** As a Test Author, I want to record a real exchange once and replay it, so that tests reflect the provider's actual responses, without ever committing a secret.

#### Acceptance Criteria

1. WHERE fixture recording is enabled, WHEN an Exchange completes, THE Connector Package SHALL write the Exchange to a Fixture.
2. WHERE fixture recording is disabled, WHEN a Fixture named by a test is absent, THE Mock Sender SHALL fail the Send with a missing-fixture error naming the Fixture.
3. WHEN the Connector Package writes a Fixture, THE Connector Package SHALL replace each Sensitive Field value in the recorded request and response with the Redaction Marker.
4. IF a Fixture about to be written still contains a value the Secret Source supplied during the recorded Exchange, THEN THE Connector Package SHALL refuse to write the Fixture with an error naming the Credential Name.
5. WHEN the Mock Sender replays a Fixture, THE Connector Package SHALL produce the same Decoded Response as the recorded Exchange produced.

### Requirement 15: Container and transport integration

**User Story:** As an Integration Author, I want a provider SDK available as an injectable provider, so that a service gets it the same way it gets any other dependency and a test can swap it.

#### Acceptance Criteria

1. THE Connector Package SHALL expose each Connector as a provider definition resolvable from the container.
2. WHILE an application runs, THE Connector Package SHALL share one Connector instance, including its Access Token state, among the Sends of that application.
3. WHEN a test replaces the HTTP Transport provider with the Mock Sender, THE Connector Package SHALL route the Connector's Exchanges to the Mock Sender.
4. THE Connector Package SHALL obtain the Secret Source and the Token Store through the container.

### Requirement 16: The member joins the workspace on this repository's terms

**User Story:** As a Reviewer, I want the connector member authorised, shaped and checked like every other `os` member, so that no exception is written for it.

#### Acceptance Criteria

1. THE Connector Package SHALL publish its declaration verbs only after an accepted ADR in `apps/academorix/docs/src/adr/` adds `connector` to ADR-0007's member list, names each verb's ADR-0037 family and owning member, and records the division of responsibility between the Connector Package and the HTTP Package.
2. THE Connector Package SHALL define scripts named `build`, `typecheck`, `lint`, `test`, `format`, `format:check` and `clean`.
3. THE Connector Package SHALL reference each external dependency through a catalog entry declared in `pnpm-workspace.yaml`.
4. THE Connector Package SHALL declare the library tier tag in its Turborepo member configuration.
5. THE Connector Package SHALL place each test file in a `__tests__` directory inside the folder holding the code that test exercises.
6. IF a source file of the Connector Package contains a product name, a provider's hostname or a Credential value, THEN THE Workspace Quality Gate SHALL report a failure naming the file.

## Non-Functional Requirements

### Requirement 17: Verification, determinism and cost

**User Story:** As a Reviewer, I want the member proven without network or secrets, and its overhead bounded, so that "safe by default" is checked rather than asserted.

#### Acceptance Criteria

1. WHEN the Connector Package's test suite runs, THE Connector Package SHALL complete the suite with outbound network access disabled and no Credential value present in the environment.
2. WHEN the repository's `verify` command runs, THE Workspace Quality Gate SHALL report the Connector Package's `format:check`, `lint`, `typecheck`, `test` and `build` tasks as passing.
3. THE Connector Package SHALL carry, for each rejection criterion in Requirements 1 through 14, at least one test asserting the stated rejection.
4. THE Connector Package SHALL carry, for each criterion naming the Type Checker, at least one type-level test.
5. WHEN a Send completes against the Mock Sender with one Attempt, THE Connector Package SHALL add at most 2 ms of pipeline time at the 95th percentile on the CI runner.
6. WHEN the Connector Package's retry waits are run under a test clock, THE Connector Package SHALL produce the same wait sequence for the same random seed.

## Assumptions

Recorded in place of questions, for correction in one pass:

1. **Separate member over `@stackra/http`, as decided.** The recommendation was to fold the connector into `@stackra/http`, because ADR-0007 already lists `http` and one member would own one pipeline. You chose separation. This document therefore requires an ADR (16.1) that fixes the split. The working assumption is: the HTTP Package owns the HTTP Transport and nothing provider-specific; the Connector Package owns everything in Requirements 1–14; the Connector Package has no pipeline of its own below the HTTP Transport. If `@stackra/http` also grows interceptors and middleware (as the reference's does), the ADR must say which member's middleware runs first. Otherwise two pipelines will drift.
2. **`@stackra/http` does not exist yet.** It is built by roadmap spec 019, which depends on spec 013. Until it lands, the design should define the HTTP Transport port in a place both members can depend on (probably `@stackra/contracts`) so this member is buildable and testable first. This is a design question, flagged here because it decides the build order.
3. **Error statuses fail by default** (4.2), unlike Saloon. An expected error status is declared per Request Definition (4.6).
4. **Retry defaults to off** (1.5: 1 Attempt), matching Saloon. Once enabled, it is limited to Idempotent Methods or keyed Sends (6.2, 6.3), unlike Saloon.
5. **How a Credential value reaches the Secret Source is not decided here.** `.agents/rules/secrets.md` forbids inventing that convention speculatively. This spec defines the port; the first real consumer's spec binds it (Infisical `/services/<name>`, Encore `secret()`, or something else).
6. **Token persistence is the consumer's** (Out of scope). An Access Token for a user-authorised provider is personal data; where it is stored depends on data residency, which is undecided for this workspace.
7. **Our own services and Stripe are explicitly not Connector use cases** (Introduction). If you want an identity-service SDK built on the Connector anyway, say so. The consolidation plan says such an SDK should be generated.
8. **The numbers are:**
   - 30 s timeout;
   - 1000-page limit;
   - pool size 5;
   - 60 s Refresh Window and 60 s Retry-After cap;
   - 122 bits for an Idempotency Key (a UUIDv4) and 128 bits for a State Value;
   - 2 ms pipeline budget.

   Correct any that a known provider contradicts.

9. **Dropped from Saloon for now:**
   - digest, certificate and multi-authenticator auth;
   - XML and streamed bodies;
   - macros and conditionables;
   - the debugger.

   Name a provider that needs one and it becomes a requirement.

10. **The reference's health indicators are not carried over.** Endpoint health checks belong to the `health` member (ADR-0007).
11. **A first real provider should be named before tasks are planned**, so the design is checked against one. A Gulf payment gateway or SMS aggregator would exercise Requirements 6–9 hardest.

## Amendments

### Amendment 1 — build on `@stackra/pipeline` and `@stackra/http` (2026-09-25)

**Decided by:** the user, in session, after reviewing the design.

**Change:** `@stackra/pipeline` (spec 032) and `@stackra/http` (spec 033) are built before this
spec. The Connector Package runs Request and Response Middleware on `@stackra/pipeline`, and sends
each Exchange through the HTTP Transport that `@stackra/http` owns. No acceptance criterion
changes: criterion 3.5 already names "the HTTP Transport provided by the HTTP Package", and
criterion 16.1 already requires the ADR to record the division of responsibility.

**Assumptions affected:**

- **Assumption 1 stands.** The split is now concrete: `@stackra/http` owns the port, its token,
  its drivers, redirect policy and wire-level timeouts. It holds no retry and no authentication.
- **Assumption 2 is superseded.** The HTTP Transport is not placed in `@stackra/contracts`, and
  this member ships no interim transport. This spec's implementation starts after spec 033's
  port exists.
- **New dependency.** Criteria 3.2 and 3.4 rely on spec 032 guaranteeing declaration-order stage
  execution. Criterion 4.x's typed errors rely on spec 032 propagating a stage's thrown error
  unchanged.

### Amendment 2 — only transient Transport Failures are retryable (2026-09-25)

**Decided by:** the user ("apply all recommendations"), on the finding recorded in spec 033's
Assumption 5.

**Change:** the Glossary's **Retryable Condition** now names four Failure Kinds, where it
previously said any Transport Failure. The other kinds are refusals or deterministic outcomes
that the same request would hit again: `invalid-request`, `insecure-scheme`, `tls`,
`body-too-large`, `redirect-limit` and `redirect-unobservable`. `aborted` is the caller's
cancellation and is governed by Requirement 5. **Transport Failure** now refers to spec 033's
Failure Kinds. No criterion text changes: criteria 6.1–6.4 are phrased over Retryable Condition,
so they pick up the narrower definition. A `network` or `timeout` failure may have reached the
provider (spec 033's `possibly-delivered`). That is why criteria 6.2 and 6.3 still gate every
retry on an Idempotent Method or an Idempotency Key.

## Quality Rules Applied To This Document

Every criterion above was checked against the INCOSE rules:

| Rule                        | Meaning                                                                                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Active voice                | The system is the subject and it acts.                                                                                                                                         |
| No vague terms              | No "quickly", "adequate", "reasonable", "user-friendly", "robust", "efficient".                                                                                                |
| No pronouns                 | Repeat the noun.                                                                                                                                                               |
| Consistent terminology      | One name per concept, matching the Glossary.                                                                                                                                   |
| Explicit conditions         | Triggers and states are stated, never implied.                                                                                                                                 |
| Measurable criteria         | A tester can determine pass or fail without asking a question.                                                                                                                 |
| One thought per requirement | No compound behaviour behind a single number.                                                                                                                                  |
| No escape clauses           | No "where possible", "if feasible", "as appropriate".                                                                                                                          |
| No absolutes                | No "never", "always", "all", "100%".                                                                                                                                           |
| Solution-free               | What the system does, not the class or library that does it. HTTP status codes, `https`, `Retry-After`, OAuth 2.0 grant names and header names are externally fixed contracts. |
| Prefer positive statements  | Say what the system does rather than `SHALL NOT`.                                                                                                                              |
