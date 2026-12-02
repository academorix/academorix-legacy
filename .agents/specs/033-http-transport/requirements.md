# Requirements Document

## Intake

**Problem:** This workspace has no audited component that performs one outbound HTTP exchange.
Spec 031's `@stackra/connector` needs one, and so will any later outbound caller. Without it, each
caller calls the platform `fetch` directly and inherits its defaults. Those defaults are unsafe for a
request that carries a credential:

- redirects are followed automatically (`redirect: "follow"`, verified on Node v24.21.0), including
  to another origin;
- there is no response-size bound;
- there is no timeout;
- an abort or a network error arrives as an untyped `TypeError` or `DOMException`.

The reference `@stackra/ts-http` shows what happens when this is hand-rolled. It never sets a
redirect policy or a size limit. Its timeout timer is never cleared. It collapses repeated response
headers into one. Retry, auth, caching and deduplication are built into the transport layer, where
they cannot tell one caller's credentials from another's.

**Risk class:** critical. Credentials cross this component in request headers on every
authenticated exchange. Four of its properties are security properties:

- the redirect policy decides whether a credential reaches a second origin;
- the cleartext rule decides whether a credential travels unencrypted;
- TLS verification decides whether the peer is who it claims to be;
- the body-size bound decides whether one hostile response can exhaust a process's memory.

It is also a published port that spec 031 and every later driver implement, so its shape is an
externally visible contract.

**Lifecycle path:** full spec, both review gates. The design gate decides the port's exact
shapes, the driver's redirect mechanics in each runtime, and the Driver Conformance Suite. The
review of this document decides the division of responsibility with `@stackra/connector`. That
division is the hardest part to change once two members build on it.

**Placement (decided by the user, 2026-09-25):** `@stackra/http` and `@stackra/connector` are
separate members. This member owns the wire, and the connector owns what an exchange means for one
provider. Build order is 032 (`@stackra/pipeline`) → 033 (this spec) → 031 (`@stackra/connector`).

**Numbering:** 033 is the next number after 032. The roadmap
(`apps/academorix/docs/src/plans/os-package-roadmap.mdx`) reserves `http` for spec 019 ("`events`, `http`,
`config` — completion"). This spec takes `http` out of 019. See Assumption 3.

## Discovery

**Current behaviour:** Nothing in this workspace performs an outbound HTTP exchange through a
shared component:

- `packages/os/` holds `application`, `cache`, `console`, `container`, `contracts`, `ir`,
  `metadata`, `registry`, `schema` and `testing`. There is no `http` member and no `pipeline`
  member.
- Spec 031 (requirements and design written, no code) defines the connector against an
  `HttpTransport` port that does not exist yet.
- Spec 032 (`@stackra/pipeline`, requirements only) defines the onion pipeline this member's
  Transport Middleware would run on. It includes the rule that a Stage calling Next a second time
  is rejected.
- Retired spec 007 (moved to `.agents/specs/.retired/` in the working tree, uncommitted, by another
  session) designed a different `@stackra/http`: inbound, with a `./encore` subpath holding an
  Encore rate-limit middleware for gateways.
- The platform provides the Fetch standard globally on the pinned runtime. Checked on Node v24.21.0:
  - `fetch`, `AbortSignal.timeout`, `AbortSignal.any` and `ReadableStream` are functions;
  - a `Request`'s default redirect mode is `follow`.

The reference `@stackra/ts-http` (6,294 lines excluding tests) is a Nest-bound client. It
depends on `@nestjs/*`, `rxjs` and `react` peers and exports `.` and `./react`. Each component and
where its responsibility belongs under the split:

| Reference component                                                                  | What it does (read in source)                                                                                                                                                                                                                                                                                                                                                                                                          | Belongs to                                                                                                           |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `connectors/fetch.connector.ts`                                                      | Transport over global `fetch`. Builds the URL from `baseURL` and params. JSON-encodes bodies. Decodes by `responseType`, falling back silently to text when JSON parsing fails. Returns error statuses as responses. Never sets `redirect` or a size limit. The timeout `setTimeout` is never cleared. `headersToObject` keeps one value per header name, so repeated `set-cookie` values are lost. `stream()` throws on status ≥ 400. | **http**: the Fetch Driver, without the URL building or body encoding                                                |
| `connectors/axios.connector.ts`                                                      | The same over lazily imported `axios`. Passes `timeout` and `signal`. No redirect or size configuration.                                                                                                                                                                                                                                                                                                                               | **nowhere**: global `fetch` makes the dependency unnecessary                                                         |
| `interceptors/retry.interceptor.ts`                                                  | Retries any method on status 0 or 5xx, 3 times, with fixed 1 s, 2 s and 4 s waits. No idempotency check and no `Retry-After`.                                                                                                                                                                                                                                                                                                          | **connector** (031 Req 6)                                                                                            |
| `middleware/auth.middleware.ts`                                                      | Sets `Authorization: Bearer` from a token provider. On 401, refreshes under a tab lock and repeats the request.                                                                                                                                                                                                                                                                                                                        | **connector** (031 Req 8–9)                                                                                          |
| `interceptors/error-normalizer.interceptor.ts`                                       | Converts axios, fetch, abort and generic errors into one `IHttpError` shape with `statusCode` 0 for no-response failures.                                                                                                                                                                                                                                                                                                              | **split**: failure _kinds_ belong to **http**; status errors belong to **connector** (031 Req 4)                     |
| `interceptors/transform.interceptor.ts`                                              | camelCase↔snake_case and Date conversion on the wire.                                                                                                                                                                                                                                                                                                                                                                                  | **connector** response decoding (031 Req 3) or **nowhere**                                                           |
| `interceptors/cache.interceptor.ts`                                                  | GET-only response cache on `@stackra/ts-cache`. ETag revalidation, `max-age` TTL, tag invalidation. The key is `method:url:params`, with no headers in it.                                                                                                                                                                                                                                                                             | **`cache`** member. The key would serve one caller's authenticated response to another.                              |
| `middleware/deduplication.middleware.ts`                                             | Shares one in-flight promise per `method:url:params` key, for any method, ignoring headers.                                                                                                                                                                                                                                                                                                                                            | **nowhere** for now: the same cross-caller hazard. A POST would be deduplicated too.                                 |
| `middleware/circuit-breaker.middleware.ts`, `services/circuit-breaker.service.ts`    | Per-`method:url` three-state breaker. Off by default; threshold 5 failures, 30 s open. Any thrown error counts as a failure.                                                                                                                                                                                                                                                                                                           | **connector** (a resilience policy beside retry) or a later Transport Middleware                                     |
| `middleware/rate-limit.middleware.ts`, `services/token-bucket.service.ts`            | Client-side token bucket per endpoint (60 per 60 s by default). Waiters are served in FIFO order.                                                                                                                                                                                                                                                                                                                                      | **`rate-limit`** member (ADR-0007)                                                                                   |
| `interceptors/logging.interceptor.ts`                                                | Logs method, full URL (including query) and status, with the level set by status.                                                                                                                                                                                                                                                                                                                                                      | **`logger`** via the Diagnostic Callback                                                                             |
| `interceptors/metrics.interceptor.ts`, `services/metrics-collector.service.ts`       | In-memory latency percentiles; probes a global Sentry.                                                                                                                                                                                                                                                                                                                                                                                 | **`metrics`** via the Diagnostic Callback                                                                            |
| `middleware/tenant-header.middleware.ts`, `locale-header.middleware.ts`              | Add `X-Tenant-Id` from a scope store and `X-Language` from an i18n service.                                                                                                                                                                                                                                                                                                                                                            | **nowhere** in `os`: product context; a consumer's middleware                                                        |
| `middleware/progress.middleware.ts`, `services/upload.service.ts`                    | Upload and download progress fan-out; multipart and presigned-URL upload helpers.                                                                                                                                                                                                                                                                                                                                                      | **`storage`** member, or **nowhere** until a consumer exists                                                         |
| `parsers/{sse,ndjson,json-stream,text,binary}`                                       | Incremental stream parsers. Buffers are unbounded. SSE frames end only at `\n\n` or `\r\n\r\n`.                                                                                                                                                                                                                                                                                                                                        | **http**, later (see Out of scope)                                                                                   |
| `services/http-client.service.ts`                                                    | Runs middleware, then interceptors, then the connector. Emits events carrying the unredacted URL. For streams, it runs middleware against a placeholder status-0 response.                                                                                                                                                                                                                                                             | **http** keeps only the one-chain idea (Requirement 9)                                                               |
| `services/http-manager.service.ts`, `http.module.ts`, `registries/*`, `decorators/*` | `HttpManager extends MultipleInstanceManager` over named connections. `HttpModule.forRoot` registers built-ins; priority-sorted registries; `@HttpMiddleware`, `@InjectHttp`.                                                                                                                                                                                                                                                          | Keyed resolution (ADR-0038, spec 013) replaces the manager. Named connections become the **connector**'s Connectors. |
| `utils/compose-base-url.util.ts`                                                     | Joins `baseURL`, prefix and version.                                                                                                                                                                                                                                                                                                                                                                                                   | **connector** (Base URL, 031 Req 1)                                                                                  |
| `react/*`, `rxjs.ts`                                                                 | `useHttp`, `useStream`, `useSse` hooks; an Observable adapter.                                                                                                                                                                                                                                                                                                                                                                         | **nowhere** for now (see Out of scope)                                                                               |
| `testing/index.ts`                                                                   | `MockHttpManager` that records operations.                                                                                                                                                                                                                                                                                                                                                                                             | **connector**'s Mock Sender (031 Req 13)                                                                             |

**Repository topology:** The new member would sit at `packages/os/http` (`@stackra/http`,
`tier:lib`). It sits beside `packages/os/pipeline` (spec 032, not on disk) and
`packages/os/connector` (spec 031, not on disk). The connector depends on it, and it depends on
neither. ADR-0036's platform archetype is binding for it. Spec 031's design already names spec 033
as the owner of the port, the token and the fetch driver (its Amendment 1). The same design's
Components section still lists `packages/os/contracts/src/http/` and a connector `./fetch`
subpath. See Assumption 1.

**Dependencies:**

- `@stackra/pipeline`: absent; spec 032 requirements exist.
- `@stackra/container`: present. Its `BindingKind` already includes `"keyed"`. Spec 013 (keyed
  resolution, `defineKeyed`) is at the tasks stage with 0 of 48 tasks checked.
- `@stackra/contracts`: present (the `Token` vocabulary).
- Node 24 (`mise.toml`, v24.21.0 installed) provides the Fetch standard globally.
- No HTTP-client, mocking or TLS-certificate library is in any `pnpm-workspace.yaml` catalog.
  `fast-check` `^4.10.2` and `vitest` `^5.0.1` are in `catalog:quality`.
- No secret is consumed. Credentials pass through in headers supplied by the caller.

**Ownership:**

- `architecture-guardian`: the connector/http split, the reading of ADR-0007's `http` row, and the
  retired spec 007's claim on the name.
- `package-steward`: the member's shape and its `.` and `./testing` entry points.
- `test-engineer`: the Driver Conformance Suite, the Loopback Test Server, and TLS test
  certificates.
- `dependency-steward`: confirming that zero runtime dependencies holds.
- `docs-governance`: the roadmap renumbering (spec 019).
- Spec 031's author: the requirements this spec places on the connector (Assumptions 1 and 5).

**Constraints:**

- `apps/academorix/docs/src/adr/0007-os-package-family.md`: `http` owns "HTTP primitives".
- `apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md`, including Amendment 1
  (Port Types are named for the capability), and `.agents/specs/013-keyed-provider-resolution/`
  criteria 7.1, 7.6 and 7.7.
- `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md` Decision 2: an HTTP call reaches
  outside the process, so it is a provider.
- `apps/academorix/docs/src/adr/0039-one-application-verb-and-its-options.md` Decision 6: a diagnostic
  callback, zero cost when absent, and no logger dependency.
- `apps/academorix/docs/src/adr/0035-contract-packages.md`: `@stackra/contracts` is in-process vocabulary.
- `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`, `0021-tier-dependency-direction.md`,
  `0022-package-public-exports.md`, `0034-test-file-placement.md`.
- `.agents/rules/secrets.md`, `versions.md`, `task-vocabulary.md`, `workspace-layout.md`.

**Sources:**

| Source                                                                                                                                                                                                                                                                                           | What it established                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node tools/spec/spec-status.mjs --json`; `ls .agents/specs`                                                                                                                                                                                                                                     | Specs up to 031 on record, and 032 appeared during this session; no `http` spec exists                                                                                                                                                                                          |
| `ls packages/os`                                                                                                                                                                                                                                                                                 | No `http` or `pipeline` member                                                                                                                                                                                                                                                  |
| `.agents/specs/031-connector-sdk/requirements.md` Glossary, Req 3.5, 13, 15.3, Assumptions 1–2                                                                                                                                                                                                   | Connector sends every Exchange through the HTTP Transport; a Transport Failure is DNS, connection, TLS or timeout; a test overrides the transport provider with the Mock Sender; the split must say which middleware runs first                                                 |
| `.agents/specs/031-connector-sdk/design.md` Overview "Where the transport port lives (Amendment 1)"; Components "Transport port"; OQ 1, 2, 4                                                                                                                                                     | Port, shapes, `HTTP_TRANSPORT` token and fetch driver assigned to spec 033; proposed shapes `send(TransportRequest, AbortSignal)`, `HeaderList`, bytes body; cross-origin 3xx returned not followed; the Components section still shows the pre-amendment `contracts` placement |
| `.agents/specs/032-pipeline/requirements.md` Glossary, Req 4, the multiple-next requirement                                                                                                                                                                                                      | Stage, Next, Destination vocabulary; thrown values propagate identically; a second Next call is rejected and invokes the Destination 0 more times                                                                                                                               |
| reference `http/package.json`; `find src … \| xargs wc -l`                                                                                                                                                                                                                                       | Nest, rxjs and react peers; `.` and `./react` exports; 6,294 lines                                                                                                                                                                                                              |
| reference `src/core/connectors/fetch.connector.ts`                                                                                                                                                                                                                                               | No `redirect` option; `setTimeout` never cleared; `headersToObject` keeps one value per name; silent JSON-to-text fallback; `stream()` throws on ≥ 400                                                                                                                          |
| `grep -n "redirect\|maxRedirects\|maxContentLength\|maxBodyLength\|validateStatus"` over `connectors/` and `services/`                                                                                                                                                                           | No match: no redirect policy and no size limit anywhere in the reference                                                                                                                                                                                                        |
| reference `interceptors/retry.interceptor.ts`, `constants/defaults.constant.ts`                                                                                                                                                                                                                  | Retry of any method on 0 or 5xx; 3 retries; fixed waits of 1, 2 and 4 s; 30 s default timeout                                                                                                                                                                                   |
| reference `middleware/deduplication.middleware.ts`, `interceptors/cache.interceptor.ts`                                                                                                                                                                                                          | Keys are built from method, URL and params, with no headers; deduplication applies to any method                                                                                                                                                                                |
| reference `middleware/circuit-breaker.middleware.ts`, `services/circuit-breaker.service.ts`, `middleware/auth.middleware.ts`, `rate-limit.middleware.ts`, `tenant-header…`, `locale-header…`, `progress…`, `services/upload.service.ts`, `logging…`, `metrics…`, `transform…` headers and bodies | Behaviour recorded in the table above                                                                                                                                                                                                                                           |
| reference `parsers/sse-parser.ts`, `ndjson-parser.ts`, `json-stream-parser.ts`, `parser-factory.ts`                                                                                                                                                                                              | Unbounded string buffers; SSE boundary detection limited to `\n\n` and `\r\n\r\n`                                                                                                                                                                                               |
| reference `services/http-client.service.ts`, `http-manager.service.ts`                                                                                                                                                                                                                           | Order: middleware, then interceptors, then connector; events carry the raw URL; manager extends `MultipleInstanceManager`                                                                                                                                                       |
| `node -e` on `new Request(...)`, `AbortSignal`, `ReadableStream`, `fetch`                                                                                                                                                                                                                        | Node v24.21.0; default redirect mode `follow`; the listed globals exist                                                                                                                                                                                                         |
| `apps/academorix/docs/src/adr/0007-os-package-family.md` Wave 2                                                                                                                                                                                                                                             | `http` = "HTTP primitives"; no `pipeline` or `connector`                                                                                                                                                                                                                        |
| `apps/academorix/docs/src/adr/0038-…` Context and Amendment 1; spec 013 requirements criteria 7.1, 7.6, 7.7                                                                                                                                                                                                 | `IHttpClient` is among the reference's inconsistent port names; the implementation set is called "drivers"; a Port Type is named for its capability, and "drivers", "connectors" and similar words are refused as Port Type names                                               |
| `apps/academorix/docs/src/adr/0037-…` Decision 2; `0039-…` Decision 6                                                                                                                                                                                                                                       | An HTTP call is a provider; diagnostics go through a zero-cost callback                                                                                                                                                                                                         |
| `apps/academorix/docs/src/plans/os-package-roadmap.mdx` lines 187–193, 212, 229                                                                                                                                                                                                                             | `http` adds "parsers → interceptors → middleware"; `http` inherits spec 013; spec 019 reserves `http` completion                                                                                                                                                                |
| `git show HEAD:.agents/specs/007-gateway-foundation/design.md` (lines 70–80, 248–275); `git status`                                                                                                                                                                                              | Retired 007 placed an inbound Encore middleware at `@stackra/http/encore`, with `http` depending on `rate-limit`; 007 is deleted in the working tree and present under `.retired/`                                                                                              |
| `packages/os/container/src/definition/binding-kind.type.ts`; spec 013 `tasks.md` checkbox count                                                                                                                                                                                                  | `"keyed"` binding kind declared; 0 of 48 keyed-resolution tasks complete                                                                                                                                                                                                        |
| `pnpm-workspace.yaml`                                                                                                                                                                                                                                                                            | `fast-check ^4.10.2`, `vitest ^5.0.1`; no HTTP client, `msw` or `undici` entry                                                                                                                                                                                                  |
| `mise.toml`                                                                                                                                                                                                                                                                                      | Node 24                                                                                                                                                                                                                                                                         |

## Introduction

This spec defines `@stackra/http`: the member that performs one outbound HTTP Exchange on the
wire and nothing more. It publishes the HTTP Transport port, which is one call that takes a
Transport Request and returns one Transport Response or one typed Transport Failure. It also
publishes a container token for the port, and the Fetch Driver that implements it over the
platform's global `fetch`. Around the driver it enforces the wire's safety rules:

- a bounded time;
- cancellation that stops the wire;
- same-origin redirects only;
- no cleartext to a remote host;
- no disabled certificate verification;
- a bounded response body.

A short Transport Middleware chain on `@stackra/pipeline` lets a consumer add headers such as
trace propagation. The chain cannot repeat an Exchange or move it to another origin.

What an Exchange _means_ is not this member's concern. Retry and backoff, authentication and
OAuth, status-code errors, pagination, response decoding, redaction of provider-specific fields,
and fixtures belong to `@stackra/connector` (spec 031). The line is drawn so that each mechanism
exists in exactly one member. A retry loop or a credential in both members is the failure this
spec's boundary exists to prevent: the two would disagree, and the one that repeats a payment
would win. This member therefore reports facts, such as the Failure Kind and whether a request may
have been delivered. The connector makes decisions from them.

The port is runtime-neutral: plain serializable shapes, a Web-standard cancellation signal and no
Node-only type. The Fetch Driver uses only Web-standard globals. It runs on Node 24 and, with the
redirect restriction in Requirement 6, in browsers and workers.

**Users:**

- Connector Package: `@stackra/connector`, the first consumer, calling the HTTP Transport once
  per Attempt.
- Consumer Author: a developer whose package calls the HTTP Transport directly.
- Driver Author: a developer writing a further implementation of the HTTP Transport.
- Test Author: a developer who replaces the HTTP Transport in a test.
- Security Reviewer: the reviewer checking that credentials stay on their origin and off the logs.

**Business outcome:** Every outbound HTTP exchange in this workspace passes through one component
whose redirect, cleartext, TLS, timeout and size rules have been reviewed once. A credential in a
request header therefore cannot follow a redirect to another origin or travel in cleartext,
whichever integration sent it.

**In scope:**

- the HTTP Transport port, its Transport Request and Transport Response shapes, and the Transport
  Failure kinds;
- request validation before the wire;
- the Exchange Timeout and cancellation;
- the redirect policy;
- the Response Body Limit;
- the cleartext and TLS rules;
- the Fetch Driver;
- Transport Middleware;
- container registration as a keyed port with the Fetch Driver as the default;
- the Diagnostic Callback;
- the Driver Conformance Suite;
- joining the workspace.

**Out of scope:**

- **Retry, backoff, `Retry-After`, Idempotency Keys:** the connector owns these (031 Req 6–7), and
  one retry loop is the rule.
- **Authentication, credentials and OAuth:** the connector owns these (031 Req 8–9); this member
  never reads a Secret Source.
- **Status-code errors (4xx/5xx as failures):** the connector classifies them (031 Req 4); this
  member returns every final status as a response.
- **Pagination, response schema decoding, provider-field redaction, fixtures and the Mock
  Sender:** the connector (031 Req 3, 10, 12–14).
- **Base URL joining and named connections:** the connector's Connector (031 Req 1).
- **Following a cross-origin redirect, even when asked:** no consumer needs it. The connector
  refuses to leave its origin (031 Req 2.5), and an opt-in is where a stripped-header list would
  be wrong. The trigger to revisit is a named consumer, for example a presigned-URL download.
- **Streaming response bodies and the SSE, NDJSON, JSON-stream, text and binary parsers:** no
  consumer is named, and spec 031 excludes streamed bodies. When one is named, streaming arrives as
  a separate port, so that implementers of the HTTP Transport (the Mock Sender) are not broken.
- **Circuit breaker:** a resilience policy that interacts with retry, so it sits with retry in the
  connector. It can also be written later as a Transport Middleware without changing this member.
- **In-flight request deduplication and response caching:** safe keying needs the caller's
  credential identity, which only the connector knows. Caching belongs to the `cache` member.
- **Client-side rate limiting:** the `rate-limit` member (ADR-0007).
- **Logging and metrics:** emitted as Diagnostic Events; the `logger` and `metrics` members may
  subscribe (ADR-0039 Decision 6).
- **Tenant and locale headers:** product context; a consumer's Transport Middleware or connector
  middleware.
- **Upload progress and upload helpers:** no consumer; `storage` is the nearest member.
- **React hooks and RxJS adapters:** apps reach this workspace's services through generated
  clients, and no app calls a third party from a component. ADR-0036 would place such code under
  `integrations/` when a consumer exists.
- **An `axios` driver:** global `fetch` makes the dependency unnecessary.
- **A Node-specific driver (connection-pool tuning, proxies, client certificates):** no consumer.
  Spec 031 excludes client certificates.
- **Inbound HTTP (server middleware, the retired spec 007 `./encore` slice):** Encore is the
  gateway, and this member is outbound. See Assumption 2.

**Measurable success:**

- The Driver Conformance Suite passes against the Fetch Driver with outbound network access
  disabled (criteria 11.2, 15.1).
- No Wire Request of an Exchange reaches an origin other than the Transport Request's (criterion
  6.1), shown by the redirect cases in the Driver Conformance Suite.
- Spec 031's Mock Sender replaces the HTTP Transport through the published token with no other
  change (criterion 10.4).

## Glossary

| Term                                                           | Definition                                                                                                                                                                                               |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP Package                                                   | The workspace member `packages/os/http`, published as `@stackra/http`.                                                                                                                                   |
| Connector Package                                              | The workspace member `packages/os/connector` (`@stackra/connector`, spec 031).                                                                                                                           |
| Pipeline Package                                               | The workspace member `packages/os/pipeline` (`@stackra/pipeline`, spec 032).                                                                                                                             |
| HTTP Transport                                                 | The HTTP Package's port: one operation that takes a Transport Request and a Cancellation Signal and produces one Transport Response or one Transport Failure. This is the Port Type in spec 013's sense. |
| HTTP Transport Token                                           | The container token the HTTP Package publishes for the HTTP Transport.                                                                                                                                   |
| Driver                                                         | As in spec 013: one interchangeable implementation of the HTTP Transport, selected by key.                                                                                                               |
| Fetch Driver                                                   | The HTTP Package's Driver that sends Wire Requests through the runtime's global `fetch` function.                                                                                                        |
| Default Key                                                    | As in spec 013: the key selected when a resolution names none. Here it is `fetch`.                                                                                                                       |
| Exchange                                                       | One call of the HTTP Transport, from invocation to its Transport Response or Transport Failure. It comprises one or more Wire Requests. This is the same unit spec 031 calls an Attempt.                 |
| Wire Request                                                   | One HTTP request message sent to a server. An Exchange that follows a redirect sends more than one.                                                                                                      |
| Transport Request                                              | The plain value describing an Exchange: method, Request URL, Header List, an optional body of bytes or text, and an optional per-Exchange Response Body Limit.                                           |
| Transport Response                                             | The plain value an Exchange produces: status, Header List, body bytes, and the URL of the Wire Request that produced the response.                                                                       |
| Header List                                                    | An ordered list of name/value pairs in which a name may repeat.                                                                                                                                          |
| Request URL                                                    | The absolute URL of a Transport Request.                                                                                                                                                                 |
| Origin                                                         | The scheme, host and port of a URL.                                                                                                                                                                      |
| Serializable Representation                                    | A value made only of strings, numbers, booleans, `null`, byte arrays, arrays and plain objects. It holds no functions, streams or class instances.                                                       |
| Cancellation Signal                                            | The caller-supplied, Web-standard abort signal passed with each Exchange.                                                                                                                                |
| Exchange Timeout                                               | The longest time one Exchange may take, measured from invocation to the last response body byte read.                                                                                                    |
| Transport Failure                                              | An Exchange that produced no Transport Response. It carries one Failure Kind and one Delivery Status.                                                                                                    |
| Failure Kind                                                   | One of `invalid-request`, `insecure-scheme`, `dns`, `connect`, `tls`, `network`, `timeout`, `aborted`, `body-too-large`, `redirect-limit`, `redirect-unobservable`.                                      |
| Delivery Status                                                | `not-delivered`: no request byte can have reached a server. `possibly-delivered`: otherwise.                                                                                                             |
| Redirect Response                                              | A response with status 301, 302, 303, 307 or 308.                                                                                                                                                        |
| Same-Origin Redirect                                           | A Redirect Response whose `location` field resolves, against the Wire Request's URL, to a URL with the same Origin as the Request URL.                                                                   |
| Cross-Origin Redirect                                          | A Redirect Response whose `location` field resolves to a URL with a different Origin from the Request URL. A change of scheme counts.                                                                    |
| Redirect Hop                                                   | One Wire Request sent to the target of a Same-Origin Redirect.                                                                                                                                           |
| Redirect Hop Limit                                             | The largest number of Redirect Hops one Exchange may follow.                                                                                                                                             |
| Response Body Limit                                            | The largest number of decoded response body bytes one Exchange may read.                                                                                                                                 |
| Loopback Host                                                  | `localhost`, an IPv4 address in 127.0.0.0/8, or `::1`.                                                                                                                                                   |
| Plaintext-Permitted Host                                       | Withdrawn by Amendment 1. No host other than a Loopback Host receives `http` Wire Requests.                                                                                                              |
| Ambient Credential                                             | A credential the runtime would attach on its own: a cookie, or cached HTTP authentication.                                                                                                               |
| Transport Middleware                                           | A Pipeline Package Stage configured for the HTTP Transport. It receives the Transport Request and Next, and yields a Transport Response.                                                                 |
| Next                                                           | As in spec 032: the function a Stage calls to continue the chain.                                                                                                                                        |
| Diagnostic Event                                               | A structured record of an Exchange's start, each Redirect Hop, and its end.                                                                                                                              |
| Diagnostic Callback                                            | The caller-supplied function that receives Diagnostic Events (ADR-0039 Decision 6).                                                                                                                      |
| Driver Conformance Suite                                       | The HTTP Package's published, reusable test suite that checks a supplied Driver against this document's wire criteria.                                                                                   |
| Loopback Test Server                                           | An HTTP or HTTPS server that a test starts on a Loopback Host, so that no traffic leaves the machine.                                                                                                    |
| Mock Sender                                                    | Spec 031's test implementation of the HTTP Transport.                                                                                                                                                    |
| Credential                                                     | As in spec 031: an API key, password, client secret, access token or refresh token.                                                                                                                      |
| Workspace Quality Gate                                         | As in spec 004: the repository's `verify` command and the checks it runs.                                                                                                                                |
| Type Checker                                                   | The TypeScript compiler run by the `typecheck` task.                                                                                                                                                     |
| Consumer Author, Driver Author, Test Author, Security Reviewer | As in the Introduction.                                                                                                                                                                                  |

## Requirements

### Requirement 1: One Exchange through one port

**User Story:** As the Connector Package, I want one operation that performs exactly one Exchange and reports what happened on the wire, so that retry, authentication and error meaning stay mine alone.

#### Acceptance Criteria

1. THE HTTP Package SHALL define the HTTP Transport as one operation that accepts a Transport Request and a Cancellation Signal and produces one Transport Response or one Transport Failure.
2. THE HTTP Package SHALL send at most 1 plus the Redirect Hop Limit Wire Requests per Exchange.
3. IF a Wire Request ends without a response, THEN THE HTTP Package SHALL fail the Exchange with a Transport Failure without sending a further Wire Request.
4. WHEN the final Wire Request of an Exchange receives a response with a status from 200 to 599, THE HTTP Package SHALL produce a Transport Response carrying that status.
5. THE HTTP Package SHALL compose each Transport Request and each Transport Response only of values with a Serializable Representation.
6. WHEN a response carries more than one `set-cookie` field, THE HTTP Package SHALL place each `set-cookie` value in a separate Header List entry of the Transport Response.
7. THE HTTP Package SHALL write each header name in a Transport Response's Header List in lower case.
8. THE HTTP Package SHALL set each Transport Response's URL to the URL of the Wire Request that produced the response.
9. THE HTTP Package SHALL set each Transport Response's body to the response's bytes after content decoding.
10. THE HTTP Package SHALL send on each Wire Request only the Header List of the Transport Request passed to the Driver, plus the header fields the runtime's `fetch` function adds itself.

### Requirement 2: Invalid requests are refused before the wire

**User Story:** As a Security Reviewer, I want a malformed request stopped before any byte leaves the process, so that header injection and ambiguous URLs cannot reach a server.

#### Acceptance Criteria

1. IF a Request URL is not an absolute URL with the scheme `http` or `https`, THEN THE HTTP Package SHALL fail the Exchange with an `invalid-request` Transport Failure before any Wire Request.
2. IF a Transport Request header name or value contains a carriage return, a line feed or a NUL character, THEN THE HTTP Package SHALL fail the Exchange with an `invalid-request` Transport Failure naming the header name, before any Wire Request.
3. IF a Transport Request with method `GET` or `HEAD` carries a body, THEN THE HTTP Package SHALL fail the Exchange with an `invalid-request` Transport Failure before any Wire Request.
4. IF a Request URL contains a username or a password component, THEN THE HTTP Package SHALL fail the Exchange with an `invalid-request` Transport Failure before any Wire Request.

### Requirement 3: Transport Failures are typed facts

**User Story:** As the Connector Package, I want every failure to name what went wrong on the wire and whether the server can have seen the request, so that my retry decision rests on facts instead of message text.

#### Acceptance Criteria

1. THE HTTP Package SHALL give each Transport Failure exactly one Failure Kind.
2. THE HTTP Package SHALL give each Transport Failure of kind `invalid-request`, `insecure-scheme`, `dns`, `connect` or `tls` the Delivery Status `not-delivered`.
3. THE HTTP Package SHALL give each Transport Failure of kind `network`, `timeout`, `aborted`, `body-too-large`, `redirect-limit` or `redirect-unobservable` the Delivery Status `possibly-delivered`.
4. THE HTTP Package SHALL compose each Transport Failure's message only of the Failure Kind, the method, and the Origin and path of the Request URL.
5. THE HTTP Package SHALL attach the runtime's original error to the Transport Failure as a cause that the Transport Failure's serialized form excludes.
6. THE HTTP Package SHALL make the Failure Kind and the Delivery Status of a Transport Failure readable as separate fields.

### Requirement 4: Time is bounded and cancellation stops the wire

**User Story:** As a Consumer Author, I want a hung server bounded and a cancelled caller to stop the network work, so that one slow host cannot hold sockets, timers or memory.

#### Acceptance Criteria

1. WHEN a Driver declares no Exchange Timeout, THE HTTP Package SHALL apply an Exchange Timeout of 30 seconds.
2. IF an Exchange exceeds the Exchange Timeout, THEN THE HTTP Package SHALL abort the in-flight Wire Request.
3. IF an Exchange exceeds the Exchange Timeout, THEN THE HTTP Package SHALL fail the Exchange with a `timeout` Transport Failure.
4. IF the Cancellation Signal has fired before an Exchange starts, THEN THE HTTP Package SHALL fail the Exchange with an `aborted` Transport Failure and send 0 Wire Requests.
5. WHEN the Cancellation Signal fires during an Exchange, THE HTTP Package SHALL abort the in-flight Wire Request.
6. WHEN the Cancellation Signal fires during an Exchange, THE HTTP Package SHALL fail the Exchange with an `aborted` Transport Failure.
7. WHEN an Exchange ends, THE HTTP Package SHALL leave 0 timers and 0 Cancellation Signal listeners registered by that Exchange.
8. IF an Exchange fails after response headers have arrived, THEN THE HTTP Package SHALL cancel the unread remainder of the response body.

### Requirement 5: The Fetch Driver

**User Story:** As a Consumer Author, I want a Driver that works wherever the Fetch standard exists and classifies the runtime's errors, so that the same code runs on Node 24 and in a browser or worker.

#### Acceptance Criteria

1. THE Fetch Driver SHALL send each Wire Request through the runtime's global `fetch` function.
2. THE Fetch Driver SHALL use only interfaces defined by the Fetch, URL, Streams, Encoding and DOM abort-signal standards.
3. IF the runtime exposes no global `fetch` function when the Fetch Driver is created, THEN THE Fetch Driver SHALL fail creation with an error naming the missing function.
4. THE Fetch Driver SHALL instruct the runtime to attach 0 Ambient Credentials to each Wire Request.
5. WHEN the runtime reports a host-name resolution error, THE Fetch Driver SHALL fail the Exchange with a `dns` Transport Failure.
6. WHEN the runtime reports a refused or unreachable connection, THE Fetch Driver SHALL fail the Exchange with a `connect` Transport Failure.
7. IF the runtime reports a network error that the Fetch Driver cannot attribute to resolution, connection or TLS, THEN THE Fetch Driver SHALL fail the Exchange with a `network` Transport Failure.

### Requirement 6: Redirects stay on the origin

**User Story:** As a Security Reviewer, I want a credential-bearing request never to reach a second origin by redirect, so that a compromised or misconfigured provider cannot collect our credentials elsewhere.

#### Acceptance Criteria

1. THE HTTP Package SHALL send each Wire Request of an Exchange to the Origin of the Request URL.
2. WHEN a Driver declares no Redirect Hop Limit, THE HTTP Package SHALL apply a Redirect Hop Limit of 5.
3. WHILE an Exchange has followed fewer Redirect Hops than the Redirect Hop Limit, WHEN a Wire Request receives a Same-Origin Redirect, THE HTTP Package SHALL send a Wire Request to the redirect target.
4. IF a Wire Request receives a Same-Origin Redirect after the Exchange has followed the Redirect Hop Limit of Redirect Hops, THEN THE HTTP Package SHALL fail the Exchange with a `redirect-limit` Transport Failure.
5. WHEN a Wire Request receives a Cross-Origin Redirect, THE HTTP Package SHALL produce the Redirect Response as the Transport Response.
6. WHEN a Wire Request receives a Redirect Response without a `location` field, THE HTTP Package SHALL produce the Redirect Response as the Transport Response.
7. WHEN the HTTP Package follows a 303 Same-Origin Redirect of a Wire Request whose method is not `HEAD`, THE HTTP Package SHALL send the Redirect Hop with method `GET` and no body.
8. WHEN the HTTP Package follows a 301 or 302 Same-Origin Redirect of a `POST` Wire Request, THE HTTP Package SHALL send the Redirect Hop with method `GET` and no body.
9. WHEN the HTTP Package follows a 307 or 308 Same-Origin Redirect, THE HTTP Package SHALL send the Redirect Hop with the previous Wire Request's method and body.
10. WHEN the HTTP Package sends a Redirect Hop without a body, THE HTTP Package SHALL omit the `content-type`, `content-length`, `content-encoding`, `content-language` and `content-location` fields from the Redirect Hop.
11. WHEN the HTTP Package sends a Redirect Hop, THE HTTP Package SHALL carry the previous Wire Request's other header fields unchanged.
12. IF the runtime withholds the target of a Redirect Response from the Driver, THEN THE HTTP Package SHALL fail the Exchange with a `redirect-unobservable` Transport Failure.

### Requirement 7: The response body is bounded

**User Story:** As a Consumer Author, I want a response larger than I can hold refused before it exhausts memory, so that one hostile or broken server cannot take down the process.

#### Acceptance Criteria

1. WHEN a Driver declares no Response Body Limit, THE HTTP Package SHALL apply a Response Body Limit of 10,485,760 bytes.
2. WHERE a Transport Request declares a Response Body Limit, THE HTTP Package SHALL apply the Transport Request's Response Body Limit to that Exchange.
3. IF a response's `content-length` field exceeds the Response Body Limit, THEN THE HTTP Package SHALL fail the Exchange with a `body-too-large` Transport Failure before reading the body.
4. IF the decoded response body bytes read during an Exchange exceed the Response Body Limit, THEN THE HTTP Package SHALL fail the Exchange with a `body-too-large` Transport Failure.
5. IF the decoded response body bytes read during an Exchange exceed the Response Body Limit, THEN THE HTTP Package SHALL cancel the unread remainder of the response body.

### Requirement 8: No cleartext to a remote host, no disabled verification

**User Story:** As a Security Reviewer, I want credentials sent only over verified TLS unless the destination is this machine, so that a header carrying a token is not readable on the network.

#### Acceptance Criteria

1. IF a Request URL uses the scheme `http` and its host is not a Loopback Host, THEN THE HTTP Package SHALL fail the Exchange with an `insecure-scheme` Transport Failure before any Wire Request.
2. ~~WHERE a Driver's configuration names a Plaintext-Permitted Host, THE HTTP Package SHALL send `http` Wire Requests to that host.~~ **Withdrawn by Amendment 1.** The number is kept so later references stay valid; design covers no criterion 8.2.
3. IF a server's TLS certificate fails the runtime's verification, THEN THE HTTP Package SHALL fail the Exchange with a `tls` Transport Failure.
4. THE HTTP Package SHALL publish 0 configuration options that disable or weaken TLS certificate verification.

### Requirement 9: Transport Middleware wraps the wire without repeating it

**User Story:** As a Consumer Author, I want to add cross-cutting headers, such as trace propagation, around every Exchange, so that I do not wrap the transport by hand. As the Connector Package, I want that chain unable to retry or redirect, so that it cannot duplicate my decisions.

#### Acceptance Criteria

1. THE HTTP Package SHALL run the Transport Middleware configured for the HTTP Transport in declaration order before the Driver.
2. THE HTTP Package SHALL run each Transport Middleware once per Exchange, regardless of the number of Redirect Hops followed.
3. IF a Transport Middleware calls Next a second time within one Exchange, THEN THE HTTP Package SHALL send 0 additional Wire Requests.
4. IF a Transport Middleware passes Next a Transport Request whose Request URL has a different Origin from the Request URL the Exchange received, THEN THE HTTP Package SHALL fail the Exchange with a middleware-contract error before any Wire Request.
5. WHEN a Transport Middleware throws a value, THE HTTP Package SHALL reject the Exchange with the identical value.
6. WHEN a Transport Middleware produces a Transport Response without calling Next, THE HTTP Package SHALL produce that Transport Response and send 0 Wire Requests.
7. THE HTTP Package SHALL apply Requirements 2, 6, 7 and 8 to the Transport Request that the last Transport Middleware passes to Next.

### Requirement 10: The port is a keyed provider a test can replace

**User Story:** As a Test Author, I want the HTTP Transport resolved from the container by one token, so that I replace it with the Mock Sender and production code never learns the difference.

#### Acceptance Criteria

1. THE HTTP Package SHALL publish the HTTP Transport Token as a keyed provider definition in spec 013's sense.
2. THE HTTP Package SHALL register the Fetch Driver as the Driver for the key `fetch`.
3. THE HTTP Package SHALL declare `fetch` as the HTTP Transport Token's Default Key.
4. WHEN a test overrides the HTTP Transport Token with another implementation of the HTTP Transport, THE HTTP Package SHALL route each Exchange requested through the HTTP Transport Token to the overriding implementation.
5. WHEN a Driver Author contributes a Driver under a new key, THE HTTP Package SHALL make that Driver resolvable through the HTTP Transport Token by that key.
6. WHEN a Driver resolved through the HTTP Transport Token performs an Exchange, THE HTTP Package SHALL apply the Transport Middleware of Requirement 9 to that Exchange.

### Requirement 11: The port's contract is checked, not described

**User Story:** As a Driver Author, I want a suite I can run against my Driver, so that a second Driver provably keeps the redirect, cleartext, timeout and size rules the first one keeps.

#### Acceptance Criteria

1. THE HTTP Package SHALL publish a Driver Conformance Suite that checks a supplied Driver against criteria 1.2 through 1.10, 2.1 through 2.4, 3.1 through 3.6, 4.1 through 4.8, 6.1 through 6.12, 7.1 through 7.5 and 8.1 through 8.3.
2. WHEN the Driver Conformance Suite runs against the Fetch Driver on Node 24, THE Driver Conformance Suite SHALL report each check as passing.
3. THE Driver Conformance Suite SHALL direct each Wire Request of each check to a Loopback Test Server.
4. IF a supplied Driver fails a check, THEN THE Driver Conformance Suite SHALL report a failure naming the criterion number the check verifies.
5. WHEN the Driver Conformance Suite runs criterion 6.12 against a runtime that exposes redirect targets, THE Driver Conformance Suite SHALL report the check as not applicable instead of passing or failing.

### Requirement 12: Diagnostics without leakage

**User Story:** As a Security Reviewer, I want diagnostics that cannot carry a credential or a body, so that turning tracing on is never a data-leak decision.

#### Acceptance Criteria

1. WHERE a Diagnostic Callback is supplied, THE HTTP Package SHALL emit a Diagnostic Event at each Exchange start, each Redirect Hop and each Exchange end.
2. THE HTTP Package SHALL compose each Diagnostic Event only of the event kind, the method, the Origin and path of the Wire Request's URL, the status, the Failure Kind, the Redirect Hop count and the elapsed milliseconds.
3. WHILE no Diagnostic Callback is supplied, THE HTTP Package SHALL construct 0 Diagnostic Events.
4. IF the Diagnostic Callback throws, THEN THE HTTP Package SHALL complete the Exchange with the Transport Response or Transport Failure the Exchange would have produced without a Diagnostic Callback.

### Requirement 13: The member joins the workspace on this repository's terms

**User Story:** As a Reviewer, I want the http member authorised, shaped and checked like every other `os` member, so that no exception is written for it.

#### Acceptance Criteria

1. THE HTTP Package SHALL publish its entry points only after an accepted ADR in `apps/academorix/docs/src/adr/` has done three things: recorded that ADR-0007's `http` member is the outbound HTTP transport, recorded the division of responsibility between the HTTP Package and the Connector Package, and stated the position of Transport Middleware relative to the Connector Package's middleware.
2. THE HTTP Package SHALL define scripts named `build`, `typecheck`, `lint`, `test`, `format`, `format:check` and `clean`.
3. THE HTTP Package SHALL reference each external development dependency through a catalog entry declared in `pnpm-workspace.yaml`.
4. THE HTTP Package SHALL declare 0 runtime dependencies outside this workspace.
5. THE HTTP Package SHALL declare the library tier tag in its Turborepo member configuration.
6. THE HTTP Package SHALL place each test file in a `__tests__` directory inside the folder holding the code that test exercises.
7. IF a source file of the HTTP Package's root entry point imports a runtime-specific built-in module, THEN THE Workspace Quality Gate SHALL report a failure naming the file.
8. IF a source file of the HTTP Package contains a product name, a third-party hostname or a Credential value, THEN THE Workspace Quality Gate SHALL report a failure naming the file.
9. WHEN a Consumer Author passes a Transport Request whose body is neither a byte array nor a string, THE Type Checker SHALL report an error.

## Non-Functional Requirements

### Requirement 14: Bounded cost

**User Story:** As a Consumer Author, I want the safety rules to cost close to nothing per Exchange and to hold memory to the declared bound, so that routing every call through this member is never the slow or fragile choice.

#### Acceptance Criteria

1. WHEN an Exchange with 0 Transport Middleware runs against a runtime `fetch` stub that answers immediately with a 1,024-byte body, THE HTTP Package SHALL add at most 1 ms at the 95th percentile on the CI runner.
2. WHEN a response body exceeds the Response Body Limit by 104,857,600 bytes, THE HTTP Package SHALL retain at most the Response Body Limit plus 1,048,576 bytes of that body during the Exchange.

### Requirement 15: Verification and determinism

**User Story:** As a Reviewer, I want the wire rules proven with no network and no secrets, and the timing tests stable, so that "safe by default" is checked rather than asserted.

#### Acceptance Criteria

1. WHEN the HTTP Package's test suite runs, THE HTTP Package SHALL complete the suite with outbound network access disabled, using only Loopback Test Servers and stubbed runtime functions.
2. WHEN the HTTP Package's test suite runs, THE HTTP Package SHALL complete the suite with no Credential value present in the environment or the repository.
3. WHEN the repository's `verify` command runs, THE Workspace Quality Gate SHALL report the HTTP Package's `format:check`, `lint`, `typecheck`, `test` and `build` tasks as passing.
4. THE HTTP Package SHALL carry, for each rejection criterion in Requirements 2 through 9, at least one test asserting the stated rejection.
5. WHEN the timeout and cancellation tests run 20 consecutive times under a controllable clock, THE HTTP Package SHALL produce the same outcome on each run.

## Assumptions

Recorded in place of questions, for correction in one pass:

1. **The port lives in `@stackra/http`, not `@stackra/contracts`.** Spec 031's design Amendment 1
   already says so. However, its Components section still lists `packages/os/contracts/src/http/`
   and a connector `./fetch` subpath with `createFetchTransport`. Spec 031's design should drop
   both when it is next revised. This spec's shapes are authoritative, and they add one field to
   031's draft: the Transport Response's URL (1.8).
2. **ADR-0007's "HTTP primitives" is read as the outbound transport.** Retired spec 007 designed a
   different `@stackra/http`: an inbound `./encore` subpath holding a gateway rate-limit middleware,
   with `http` depending on `rate-limit`. If that inbound slice returns, the ADR in 13.1 must say
   whether it becomes a subpath of this member or a member of its own. This spec assumes neither
   and builds only the outbound side.
3. **Numbering conflict, for `docs-governance`.** The roadmap's spec 019 reserves "`events`,
   `http`, `config` — completion". This spec removes `http` from 019, which leaves 019 as `events`
   and `config`. The roadmap needs the amendment; this spec does not edit it.
4. **The boundary, stated once.** This spec assigns each of the following to exactly one member:

   | Belongs to        | Responsibilities                                                                                                                                                                                                          |
   | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | HTTP Package      | the port and its token; Drivers; request validation; Exchange Timeout and cancellation; the redirect policy; the Response Body Limit; the cleartext and TLS rules; Transport Middleware; Diagnostic Events about the wire |
   | Connector Package | retry, backoff and `Retry-After`; Idempotency Keys; Authenticators, OAuth and the Secret Source; status errors; response decoding; pagination; Sensitive-Field redaction; fixtures; the Mock Sender                       |

   Criterion 1.3 and criterion 9.3 guarantee structurally that the HTTP Package never repeats an
   Exchange. Criterion 1.10 guarantees that the HTTP Package adds no credential. Delivery Status
   (3.2, 3.3) is a fact the HTTP Package reports so that the connector can decide.

5. **A requirement this places on spec 031.** 031's Retryable Condition treats every Transport
   Failure as retryable. Five Failure Kinds here are refusals that the same request will hit again:
   `invalid-request`, `insecure-scheme`, `body-too-large`, `redirect-limit` and
   `redirect-unobservable`. Spec 031 should retry only `dns`, `connect`, `network` and `timeout`
   (and `aborted` never, since the caller asked for it). Whether a `tls` failure is transient
   enough to retry is 031's call; the working assumption is no.
6. **Transport Middleware is in scope, and no consumer is named.** The intended first uses are
   `traceparent` propagation and a `user-agent` header. It runs inside the HTTP Transport, so every
   Connector Package middleware and its Authenticator run before it, and it sees the authenticated
   request. That order is what 13.1's ADR records. If the reviewer prefers to hold it until a
   consumer exists, Requirement 9 and 10.6 can be removed without touching anything else.
7. **Streaming is out, and will arrive as a separate port** (Out of scope). Adding a streaming
   operation to the HTTP Transport later would break every implementer, the Mock Sender included.
   The reference's parsers are a starting point; their unbounded buffers are not.
8. **Browser redirects fail closed. Resolved in Amendment 1.** The Fetch Standard answers this. In
   a browser, `redirect: "manual"` yields an _opaque-redirect filtered response_: its `type` is
   `"opaqueredirect"`, its status is 0, and it has an empty header list, so the `location` target
   is not observable from script. On Node (undici), manual mode returns the real 3xx with its
   `location` header. So the Fetch Driver follows same-origin redirects on Node and Workers, and in
   a browser meets criterion 6.12 by failing any redirect with `redirect-unobservable`. The design
   still states which runtimes the Driver Conformance Suite runs in.
9. **Cleartext is refused except to a Loopback Host** (8.1). The per-host allowance (8.2) was
   withdrawn by Amendment 1, because no in-VPC plaintext destination is planned. Services reach
   each other through Encore, not through this member. Loopback hosts stay allowed so tests and
   local development work. **Revival trigger:** a named destination that cannot terminate TLS.
10. **The mock stays in the connector.** The HTTP Package ships the Driver Conformance Suite, not a
    fake transport, so that there is one Mock Sender (031 Req 13). A second direct consumer of the
    HTTP Transport would be the trigger to move a minimal fake here.
11. **TLS test certificates are generated at test time and never committed** (8.3, 15.2). How they
    are generated without a new dependency is the design's and `test-engineer`'s decision. A
    committed private key, even a self-signed one, trips the secret scan and contradicts
    `.agents/rules/secrets.md`'s spirit.
12. **The numbers are:**
    - a 30 s Exchange Timeout (matching 031's per-Attempt default);
    - 5 Redirect Hops;
    - a 10 MiB Response Body Limit;
    - 1 ms of overhead at p95;
    - 1 MiB of memory slack beyond the limit;
    - 20 determinism runs.

    Correct any that a known consumer contradicts.

13. **Keyed registration depends on spec 013**, which has 0 of 48 tasks done. Until `defineKeyed`
    exists, 10.1–10.3 and 10.5 cannot be met. The design may register the Fetch Driver under a
    plain token first and move to keyed once 013 lands. Criterion 10.4 is what spec 031 needs, and
    it holds either way.
14. **The Port Type name is `HttpTransport`**, following ADR-0038 Amendment 1. It names the
    capability, and "transport" is not one of spec 013's refused words. The reference's
    `IHttpClient` and `IHttpConnector` are not reused. "Connector" now means spec 031's concept
    only.

## Amendments

### Amendment 1 — decisions applied after review (2026-09-25)

**Decided by:** the user ("fix all and apply all recommendations"), on the review of this
document.

- **Criterion 8.2 is withdrawn,** and so is the Glossary term _Plaintext-Permitted Host_.
  Criterion 8.1 now permits `http` to Loopback Hosts only. The numbering is kept, so 8.3 and 8.4
  keep their numbers.
- **Requirement 9 (Transport Middleware) is kept.** The user has asked for `@stackra/http` to
  build on `@stackra/pipeline` (spec 032). The Transport Middleware chain is that dependency's
  reason to exist, and trace propagation is its first expected use. Criterion 10.6 is kept with
  it.
- **Assumption 8 (browser redirects) is resolved** from the Fetch Standard; see the assumption.
- **Assumption 5 is applied in spec 031** as that spec's Amendment 2: only `dns`, `connect`,
  `network` and `timeout` are retryable there.
- **Spec 032's directory is renamed** to `.agents/specs/032-pipeline/`. References here are
  updated.
- **Assumption 3 (roadmap numbering) is still open.** `apps/academorix/docs/src/plans/os-package-roadmap.mdx`
  has uncommitted edits by another session, so it was deliberately not edited here (see
  `.agents/rules/concurrent-sessions.md`). `docs-governance` owns the roadmap change.

## Quality Rules Applied To This Document

Every criterion above was checked against the INCOSE rules:

| Rule                        | Meaning                                                                                                                                                                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Active voice                | The system is the subject and it acts. Not "the record is updated".                                                                                                                                                                  |
| No vague terms              | No "quickly", "adequate", "reasonable", "user-friendly", "robust", "efficient".                                                                                                                                                      |
| No pronouns                 | Repeat the noun. "it", "they", "this" are ambiguous under review.                                                                                                                                                                    |
| Consistent terminology      | One name per concept, matching the Glossary, every time.                                                                                                                                                                             |
| Explicit conditions         | Triggers and states are stated, never implied.                                                                                                                                                                                       |
| Measurable criteria         | A tester can determine pass or fail without asking a question.                                                                                                                                                                       |
| One thought per requirement | No compound behaviour behind a single number.                                                                                                                                                                                        |
| No escape clauses           | No "where possible", "if feasible", "as appropriate", "if practical".                                                                                                                                                                |
| No absolutes                | No "never", "always", "all", "100%", "every conceivable".                                                                                                                                                                            |
| Solution-free               | What the system does, not the class, table, queue or library that does it. HTTP status codes, header field names, URL schemes, the Fetch standard's `fetch` function and the Loopback address ranges are externally fixed contracts. |
| Prefer positive statements  | Say what the system does rather than `SHALL NOT`.                                                                                                                                                                                    |

### Worked examples

| Defect           | Rejected                                                                                            | Accepted                                                                                                                                |
| ---------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Vague            | The system shall quickly process requests                                                           | WHEN a request is received, THE System SHALL process it within 200ms                                                                    |
| Vague            | The interface shall be user-friendly                                                                | WHEN a validation error occurs, THE Console SHALL display the failing field name and the correction required                            |
| Passive          | Records shall be archived nightly                                                                   | WHILE the archive window is open, THE Archiver SHALL move records older than 90 days to cold storage                                    |
| Pronoun          | WHEN the job finishes, THE Runner SHALL notify it                                                   | WHEN a job finishes, THE Runner SHALL publish a `job.completed` event to the Notification Service                                       |
| Escape clause    | THE System SHALL retry the payment where possible                                                   | IF a payment attempt returns a retryable error, THEN THE Payment Service SHALL retry the attempt up to 3 times with exponential backoff |
| Absolute         | THE System SHALL never lose a message                                                               | IF the broker acknowledgement is not received within 5s, THEN THE Publisher SHALL re-enqueue the message with the same idempotency key  |
| Compound         | WHEN a user signs up, THE System SHALL create an account and send a welcome email and start a trial | Three criteria, one per behaviour                                                                                                       |
| Solution-bearing | THE System SHALL store sessions in Redis with a 30-minute TTL                                       | WHILE a session has been idle for less than 30 minutes, THE Session Service SHALL treat the session as active                           |
| Negative         | THE System SHALL NOT accept an expired token                                                        | IF a presented token has passed its expiry timestamp, THEN THE Gateway SHALL reject the request with status 401                         |
