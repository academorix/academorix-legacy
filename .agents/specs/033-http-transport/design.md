# Design Document

## Overview

`@stackra/http` is built as three pieces. A consumer normally sees only the first.

1. **The port.** `HttpTransport.send(request, signal)` takes a plain `TransportRequest` and returns
   a plain `TransportResponse`, or rejects with one `TransportFailureError` carrying a Failure Kind
   and a Delivery Status. It is exported from the root entry point, together with the
   `HTTP_TRANSPORT` token.
2. **The Exchange Engine.** `createHttpTransport({ wire, limits, middleware, onDiagnostic })`
   builds an `HttpTransport` around a Wire Driver and owns every rule the requirements attach to
   "THE HTTP Package":
   - request validation;
   - the Exchange Timeout and cancellation;
   - the Transport Middleware run on `@stackra/pipeline`;
   - the same-origin redirect loop;
   - the Response Body Limit;
   - the cleartext rule;
   - redacted diagnostics.
3. **The Wire Driver.** A deliberately dumb Service Provider Interface (SPI) that sends exactly one
   Wire Request and hands back the status, the headers and an unread body stream. The Fetch Driver
   (`./fetch`) is the Wire Driver over the global `fetch`, with `redirect: "manual"` and
   `credentials: "omit"`. Its only intelligence is classifying runtime errors into Failure Kinds.

The split matters because it puts each security rule in exactly one place. A second Driver is a
second Wire Driver of about 100 lines, and it inherits the redirect, cleartext, size and timeout
rules without restating them. The published Driver Conformance Suite (`./conformance`) exists to
prove that no Wire Driver subverts them, for example by following redirects itself, attaching
cookies, or ignoring the signal.

Transport Middleware is a spec 032 Stage over `TransportRequest → TransportResponse`. The
Pipeline's **Destination is the redirect-following wire loop**, so middleware runs once per
Exchange, whatever the number of Redirect Hops (9.2). The Destination's first statement is the
origin check (9.4). Its second is the re-validation against Requirements 2, 6, 7 and 8 (9.7). Both
run before any Wire Request. This answers spec 032's Open Question 10.

**Approach:** One runtime-neutral Exchange Engine owns every wire rule and runs the Transport
Middleware with the redirect loop as the pipeline's Destination. The runtime-specific part is a
single-request Wire Driver SPI whose only implementation today is the Fetch Driver.

**Key trade-off:** Following redirects in the engine rather than in the runtime means a manual
redirect loop. A browser cannot run one, because it hides the redirect target (an opaque-redirect
filtered response). So in browsers every redirect fails closed with `redirect-unobservable`. In
exchange, the redirect policy is the same code on every runtime and is checked by one suite, and
a credential never reaches a second origin through a runtime's own redirect handling.

**Research summary:**

- **What discovery established.** See `requirements.md` `## Discovery`: the reference client's
  defects, the platform `fetch` defaults, the dependencies and the ownership. It is not restated
  here. It has five corrections and gaps:
  1. **Spec 032 now has a design** (`.agents/specs/032-pipeline/design.md`), so this design uses
     its real API: `createPipeline`, `Pipeline<P, R>.run(passable, destination, { signal })`,
     `StageFunction<P, R> = (passable, context: RunContext, next) => R | PromiseLike<R>`, and
     `MultipleNextError` (`STACKRA_PIPELINE_MULTIPLE_NEXT`) returned as a rejected promise, with
     the Destination invoked 0 more times. `packages/os/pipeline` is still not on disk.
  2. **Discovery names the entry points `.` and `./testing`.** This design publishes `.`,
     `./fetch`, `./container` and `./conformance`, and no `./testing`. Assumption 10 puts the fake
     in the connector, and a `./testing` subpath would advertise a fake that does not exist (Open
     Question 9).
  3. **`optional()` is not publicly exported by the container.** It exists in
     `packages/os/container/src/deferred/optional.ts` and `deferred/index.ts`, but
     `packages/os/container/src/index.ts` does not re-export it, and `package.json` exports only
     `.` and `./decorators`. The provider below injects the middleware and the diagnostic callback
     optionally, so it needs that export (Open Question 4).
  4. **Discovery did not reach how undici reports errors.** The table below was measured on this
     machine and corrects two plausible guesses. First, `ECONNRESET` and `UND_ERR_SOCKET` are
     **not** connection failures: a reset can happen after request bytes left, so they are
     `network` (`possibly-delivered`). Second, port `1` is a Fetch Standard "bad port" that never
     opens a socket. So a test for a refused connection must bind and release an ephemeral port.
  5. **Discovery did not reach TLS test certificates** (Assumption 11). They are decided below.
- **Runtime, measured with `node` v24.21.0 (`mise.toml`) and loopback-only probes run from a
  scratch directory:**
  - `process.versions.undici` is **7.29.1**, the undici bundled inside Node's global `fetch`. The
    registry's latest standalone `undici` is 8.11.2 (`npm view undici version`). It is not used;
    see "Why not" below.
  - `fetch(url, { redirect: "manual" })` against a loopback `302 Location: /final` returns
    `status 302`, `type "basic"`, `headers.get("location") === "/final"`, `redirected false`, and
    `url` equal to the requested URL. So Node exposes the redirect target.
  - `Headers#getSetCookie()` returns each `set-cookie` value separately (`["a=1","b=2"]`).
    Iterating a `Headers` object yields lower-cased names, with `set-cookie` entries split and
    other repeated names comma-joined (`x-dup: "1, 2"`). This is the Fetch Standard's
    "sort and combine" rule.
  - A gzip response is decoded transparently. `content-length` stays the encoded length (230 bytes
    for a 200,000-byte body) and `content-encoding: gzip` stays in the headers. The decoded stream
    arrived in chunks of at most 16,384 bytes (13 chunks).
  - Aborting with a reason rejects both the pending `fetch` and a later `arrayBuffer()` with the
    **identical** reason object. The engine relies on this: it aborts with a pre-built
    `TransportFailureError`.
  - `fetch` refuses a URL with userinfo (`TypeError: Request cannot be constructed from a URL that
includes credentials`). It also refuses a CR/LF header value (`TypeError: Headers.append`).
    Both would surface as an untyped `TypeError` if they were not pre-validated (2.2, 2.4).
  - `new URL()` normalises `127.1` and `0x7f.0.0.1` to `127.0.0.1`, and
    `[0:0:0:0:0:0:0:1]` to `[::1]`. It keeps `localhost.` with its trailing dot, which is not a
    Loopback Host under the Glossary's literal `localhost`. So the loopback test runs on the
    parsed `hostname`.
  - `AbortSignal.timeout()` creates an internal, unref'd timer that cannot be cleared and is not
    counted by `process.getActiveResourcesInfo()`. That rules it out, because criterion 4.7 needs
    0 timers after an Exchange. `AbortSignal.any()` exists (Node ≥ 20.3), but it releases its
    dependent-signal links through garbage collection, so "0 listeners registered by this
    Exchange" could not be asserted when the Exchange settles. The engine therefore uses one
    `AbortController`, one `setTimeout`/`clearTimeout` pair, and one explicitly removed `abort`
    listener per Exchange.
  - A non-enumerable `Error` `cause` is excluded by `JSON.stringify`, but it **is copied by
    `structuredClone`**. So `TransportFailureError` keeps its cause in a module-private `WeakMap`
    behind a prototype getter (3.5), not in an own property.
- **undici error causes (`fetch` rejects with `TypeError("fetch failed")` and the fact in
  `error.cause`).** Measured:
  - a refused IPv4 connection: `cause.code "ECONNREFUSED"`;
  - a refused `localhost`: `AggregateError` with `code "ECONNREFUSED"` and `errors[*].code
"ECONNREFUSED"`, from happy-eyeballs;
  - an `.invalid` host: `cause.code "ENOTFOUND"` (`syscall "getaddrinfo"`);
  - a self-signed loopback certificate: `cause.code "DEPTH_ZERO_SELF_SIGNED_CERT"`;
  - a peer that closes the socket, or plain HTTP to a TLS port: `SocketError`,
    `code "UND_ERR_SOCKET"`;
  - a bad port: `cause.message "bad port"` with no code.

  The full mapping is the table in the Fetch Driver component.

- **Browsers.** The Fetch Standard (main fetch → HTTP fetch, "manual" redirect mode) returns an
  **opaque-redirect filtered response**: `type "opaqueredirect"`, `status 0`, an empty header
  list and a null body. The target is therefore unobservable from script, which resolves
  Assumption 8. The Fetch Driver reports `redirectTarget: "withheld"` for it, and the engine fails
  the Exchange `redirect-unobservable` (6.12). In a browser, `credentials: "omit"` prevents cookies
  and cached HTTP authentication (5.4).
- **Cloudflare Workers.** Workers' documented `fetch` treats `redirect: "manual"` as a server
  runtime does: the 3xx is returned with its `Location` visible. This design therefore expects
  same-origin redirects to be followed on Workers. It was **not verified here**, because `workerd`
  is not installed. Older `workerd` releases also threw "not implemented" for some
  `RequestInit` fields, and `credentials` has been among them (Open Question 6). No consumer runs
  on Workers today.
- **Why not undici's own `Agent`, interceptors or `maxResponseSize`:**
  - it would be a runtime dependency, which violates 13.4;
  - it is Node-only, which violates 5.2 and the isomorphic root;
  - its redirect interceptor follows cross-origin redirects and strips headers heuristically. That
    is the policy the requirements reject (Out of scope: cross-origin redirects).

  The global `fetch` already _is_ undici on Node, so there is no capability gap for the one
  runtime that matters.

- **Why not `axios`, `ky`, `ofetch` or `got`:**
  - each is a runtime dependency (13.4);
  - `axios` follows redirects through `follow-redirects`, across origins by default;
  - `got` is Node-only;
  - `ky` and `ofetch` wrap `fetch` with their own retry and hooks, which would put a second retry
    loop beside the connector's.

  ADR-0053 Alternative 3 already records the last point.

- **TLS test certificates (Assumption 11; the decision `test-engineer` asked for):**
  - `node:crypto` can generate keys (`generateKeyPairSync("ec", { namedCurve: "prime256v1" })`)
    and sign bytes (`crypto.sign("sha256", tbs, key)`), but it cannot build a certificate.
    `X509Certificate` only parses one.
  - The `openssl` CLI exists on this machine (`/opt/homebrew/bin/openssl`) and almost certainly in
    CI's `node:24-bookworm` image (`.gitlab-ci.yml` `NODE_IMAGE`). But the Driver Conformance Suite
    is **published**, and spawning a binary would make it fail on slim images and Windows.
  - **Decision:** a minimal DER writer in `src/conformance/tls/` of about 150 lines, covering
    SEQUENCE, SET, INTEGER, OID, UTF8String, UTCTime, BIT STRING, OCTET STRING and context tags.
    It builds one self-signed P-256 certificate in memory at test time. It is never written to
    disk and never committed.
  - Only a **failing** TLS verification is needed: 8.3 is the only TLS criterion, and every other
    wire case runs over loopback `http`. No test has to make the runtime trust a certificate, so
    there is no `NODE_EXTRA_CA_CERTS` and no process-wide trust mutation.
  - **Residual risk:** a DER bug makes `https.createServer` or `new X509Certificate()` throw
    loudly, which is a failing test, not a false pass. `der.test.ts` round-trips the output
    through `X509Certificate` (Open Question 7).
- **Tooling versions, confirmed with `npm view`:** `fast-check` 4.10.2 and `vitest` 5.0.1, equal
  to the `catalog:quality` entries. No new catalog entry is needed.

## Applicable Standards

| Standard                                                                                                                  | Governs                                                                                                                                                                     | Enforced by                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0053-connector-joins-the-os-family.md` Decisions 3–6, 8                                                | The http/connector split, port and token in `@stackra/http`, no retry and no auth here, middleware order across the two members, build order 032 → 033 → 031, outbound only | review; member `adr-precondition.test.ts` (13.1); member `no-retry-no-auth.test.ts` (a grep for retry/auth vocabulary in `src/`) |
| `apps/academorix/docs/src/adr/0052-pipeline-joins-the-os-family.md`, `.agents/specs/032-pipeline/design.md`                          | Transport Middleware is a 032 Stage; no second middleware mechanism                                                                                                         | review; Properties 22–25                                                                                                         |
| `apps/academorix/docs/src/adr/0007-os-package-family.md` (as amended by ADR-0053)                                                    | `http` = outbound HTTP transport, Wave 2                                                                                                                                    | review; `pnpm validate` `checkAdrIndex` (index only)                                                                             |
| `apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md`, `.agents/specs/013-keyed-provider-resolution/` | Port Type named for the capability (`HttpTransport`); Drivers selected by key; no manager base class                                                                        | review; spec 013's `checkDriverVocabulary` once 013 lands                                                                        |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md` Decisions 2–3                                                   | A transport reaches outside the process, so it is a provider; `createHttpTransport` is an imported pure factory; `defineTransportDriver` wraps an existing DI verb          | review                                                                                                                           |
| `apps/academorix/docs/src/adr/0039-one-application-verb-and-its-options.md` Decision 6                                               | The Diagnostic Callback is zero-cost when absent and has no logger dependency                                                                                               | Property 27's test                                                                                                               |
| `apps/academorix/docs/src/adr/0035-contract-packages.md`                                                                             | The port is not added to `@stackra/contracts`                                                                                                                               | review                                                                                                                           |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`                                                               | Platform archetype: `src/core/` plus one top-level directory per subpath; no `presentation/`                                                                                | `pnpm validate` (`checkSourceLayout`, `PRESENTATION_WITHOUT_LAYERS`), `pnpm scaffold:check`                                      |
| `apps/academorix/docs/src/adr/0021-tier-dependency-direction.md`                                                                     | `tier:lib` → `tier:lib` only (`pipeline`, `contracts`, optional peer `container`)                                                                                           | Turborepo `boundaries` via `turbo.jsonc` tags; `pnpm validate` `checkTurboTag` (13.5)                                            |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                                                                        | Deliberate subpaths `.`, `./fetch`, `./container`, `./conformance`                                                                                                          | member `entry-point.test.ts`                                                                                                     |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`                                                             | One exported symbol per file, `<kebab>.<kind>.ts`, named barrels                                                                                                            | `pnpm validate` (`STRUCT_*`, `checkSourceStructure`)                                                                             |
| `apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md`                                                     | File headers (`@module`, Purpose, Boundary, Runtime, Governing contract) and TSDoc                                                                                          | `tools/scripts/doc-standard.mjs`; review for TSDoc completeness                                                                  |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                                                                           | Tests in `__tests__/` beside the code (13.6)                                                                                                                                | member `test-placement.test.ts`                                                                                                  |
| `apps/academorix/docs/src/adr/0032-import-specifier-style.md`                                                                        | Import specifiers inside the member                                                                                                                                         | `pnpm imports:check`                                                                                                             |
| `.agents/rules/versions.md`                                                                                               | Dev dependencies by `catalog:`; members by `workspace:*` (13.3)                                                                                                             | `pnpm validate` (`checkPackageJson`)                                                                                             |
| `.agents/rules/task-vocabulary.md`                                                                                        | Seven script names (13.2)                                                                                                                                                   | member `member-conformance.test.ts`; `turbo run` in `pnpm verify`                                                                |
| `.agents/rules/workspace-layout.md`                                                                                       | `packages/os/http`, `@stackra`, `tier:lib`, created with `pnpm scaffold packages/ts-platform http --root=packages/os`                                                       | `pnpm validate`, `pnpm scaffold:check`                                                                                           |
| `.agents/rules/secrets.md`                                                                                                | No secret consumed; certificates generated in memory; no credential in fixtures (15.2)                                                                                      | gitleaks CI job; member `suite-self-contained.test.ts`                                                                           |

**Unenforced and checkable:**

- 13.7 (no runtime built-in in the root entry) and 13.8 (no product name, third-party hostname or
  credential) name the Workspace Quality Gate. No workspace-level check exists for either: spec
  032's Open Question 8 records the same gap for literals. Both are enforced here by member tests
  that `pnpm verify` runs through the `test` task. Open Question 8 names the workspace checks that
  should replace them.
- The ADR-0053 "no retry in http" rule is enforced only by a member grep test. Criteria 1.3 and
  9.3 make the rule structural rather than a naming convention.

## Glossary

Inherits every term from `requirements.md` unchanged. **Plaintext-Permitted Host** is withdrawn
(Amendment 1) and is not used here. Adds:

| Term                  | Definition                                                                                                                                                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exchange Engine       | `createHttpTransport`'s implementation in `src/core/exchange/`. It owns validation, the Exchange Timeout, cancellation, Transport Middleware, the redirect loop, the Response Body Limit and diagnostics for every Driver. |
| Wire Driver           | The SPI a Driver's runtime part implements: `send(wireRequest, signal)` sends exactly one Wire Request, never follows a redirect, and returns the status, a Header List and an unread body stream.                         |
| Wire Request (value)  | The plain value the engine hands a Wire Driver for one Wire Request: method, URL, Header List and body. It has no limit field.                                                                                             |
| Wire Response         | The value a Wire Driver returns: status, Header List (lower-cased, `set-cookie` split), whether the redirect target is observable, the unread body stream, and the URL requested.                                          |
| Transport Limits      | The triple `{ timeoutMs, maxRedirects, maxResponseBytes }` a Driver declares. Each member is defaulted independently (4.1, 6.2, 7.1).                                                                                      |
| Exchange Scope        | The per-Exchange resources: one `AbortController` (the Exchange Signal), one timer, and one `abort` listener on the Cancellation Signal. All are created at Exchange start and released at Exchange end.                   |
| Exchange Signal       | The Exchange Scope's `AbortSignal`, given to the pipeline as `RunContext.signal` and to every Wire Request. It is aborted with the pre-built `timeout` or `aborted` `TransportFailureError` as its reason.                 |
| Wire Loop             | The Pipeline Destination: the origin check, re-validation, and then the loop of at most `1 + maxRedirects` Wire Requests with body handling.                                                                               |
| Redirect Plan         | The pure result of `planRedirectHop`: follow (with the next Wire Request value), return the Redirect Response, or fail `redirect-limit`.                                                                                   |
| Driver Provider       | A Provider Definition, built with `defineTransportDriver`, whose factory composes a Wire Driver with the Exchange Engine and the injected Transport Middleware. This is what a Key Entry names under spec 013.             |
| Conformance Subject   | What the Driver Conformance Suite checks: a name and a `createTransport(limits)` factory that returns an `HttpTransport`.                                                                                                  |
| One-Outcome Invariant | Each `send` call settles exactly once, with a `TransportResponse`, a `TransportFailureError`, a `MiddlewareOriginChangeError`, or the identical value a Transport Middleware threw.                                        |
| Origin Confinement    | Each Wire Request of an Exchange targets the Origin of the Request URL that the Exchange received.                                                                                                                         |

## Architecture

The member is `packages/os/http` (`@stackra/http`, `tier:lib`, platform archetype). It was placed
there by the user's decision recorded in the requirements Intake and by ADR-0053 Decision 3. Under
ADR-0036 it has `src/core/` and one top-level directory per ecosystem subpath:

- **`src/core/`** (the root entry `.`) is runtime-neutral. It holds the port, the token, the
  types, the errors, and the Exchange Engine with its pure helpers. It imports
  `@stackra/pipeline` (to run middleware) and `@stackra/contracts` (`defineToken`) only. It does
  not reference `globalThis.fetch`, a `node:` module or `@stackra/container`.
- **`src/fetch/`** (`./fetch`) is the Fetch Driver. It is the only directory that reads
  `globalThis.fetch`, and it uses only Fetch, URL, Streams, Encoding and DOM abort interfaces
  (5.2).
- **`src/container/`** (`./container`) is the only directory that imports `@stackra/container`. It
  holds the provider definitions: a factory today, a keyed definition once spec 013 lands.
- **`src/conformance/`** (`./conformance`) is the published Driver Conformance Suite, which is
  Node-only. It is the only directory that imports `node:http`, `node:https`, `node:net` and
  `node:crypto`. It does not depend on a test runner.

```mermaid
graph TD
    subgraph HTTP["@stackra/http (packages/os/http)"]
        ROOT["'.' src/index.ts"] --> CORE["src/core: port, token, types, errors, validation, redirect, body, diagnostics, Exchange Engine"]
        FETCH["'./fetch' src/fetch: createFetchWireDriver, classifyFetchError"] --> CORE
        CONT["'./container' src/container: httpTransportProvider, defineTransportDriver"] --> CORE
        CONT --> FETCH
        CONF["'./conformance' src/conformance: runDriverConformance, Loopback Test Server, in-memory TLS certificate"] --> CORE
    end
    CORE -->|"createPipeline, Pipeline.run"| PIPE["@stackra/pipeline (spec 032)"]
    CORE -->|defineToken| CONTRACTS["@stackra/contracts"]
    CONT -->|"defineFactory, optional; later defineDriver, defineKeyed"| CONTAINER["@stackra/container (+ spec 013)"]
    FETCH -->|"globalThis.fetch, redirect manual, credentials omit"| RT["runtime Fetch (undici 7.29.1 on Node 24)"]
    CONF -->|"node:http, node:https, node:net, node:crypto"| NODE["Node 24 built-ins"]
    CONNECTOR["@stackra/connector (spec 031)"] -->|"HTTP_TRANSPORT, TransportRequest, TransportFailureError"| ROOT
    CONNECTOR -->|"module lists httpTransportProviders"| CONT
```

One Exchange with one Transport Middleware, one same-origin redirect and a bounded body:

```mermaid
sequenceDiagram
    autonumber
    participant C as Caller (connector Attempt)
    participant T as send (Exchange Engine)
    participant P as Pipeline.run
    participant M as Transport Middleware
    participant D as Destination (Wire Loop)
    participant W as Wire Driver (fetch)
    participant S as Loopback or remote server
    C->>T: send(request, signal)
    T->>T: signal.aborted? then reject aborted, 0 Wire Requests
    T->>T: parse Request URL (else invalid-request), remember its Origin
    T->>T: open Exchange Scope (controller, timer, one abort listener), emit start
    T->>P: run(request, wireLoop, signal = Exchange Signal)
    P->>M: stage(request, ctx, next)
    M->>P: next(request with traceparent)
    P->>D: wireLoop(request2, ctx)
    D->>D: Origin(request2) equals received Origin? else MiddlewareOriginChangeError
    D->>D: validate request2 (Req 2, 8.1, maxResponseBytes)
    D->>W: send(wire request 1, Exchange Signal)
    W->>S: GET /a (redirect manual, credentials omit)
    S-->>W: 302 location /b
    W-->>D: WireResponse (body unread)
    D->>D: same Origin, hops 0 below limit 5, so cancel body and plan hop
    D->>T: emit redirect-hop (hops 1)
    D->>W: send(wire request 2, Exchange Signal)
    W->>S: GET /b
    S-->>W: 200 content-length 812
    W-->>D: WireResponse (body stream)
    D->>D: content-length within limit, read chunks counting bytes
    D-->>P: TransportResponse (status 200, url /b)
    P-->>M: TransportResponse
    M-->>P: TransportResponse
    P-->>T: TransportResponse
    T->>T: close Exchange Scope (clearTimeout, removeEventListener), emit end
    T-->>C: TransportResponse
```

When the timer fires or the Cancellation Signal fires, the Exchange Scope aborts the Exchange
Signal with a pre-built `TransportFailureError` (`timeout` or `aborted`). The in-flight `fetch` and
any body read reject with that identical object. `send` settles with it at once, even if a
middleware has not settled yet (4.3, 4.6).

### Dependency direction

- `src/core/**` imports `@stackra/pipeline` and `@stackra/contracts` only. It never imports
  `@stackra/container`, `src/fetch/**`, `src/container/**`, `src/conformance/**` or any `node:`
  module. The member test `import-boundary.test.ts` enforces this (13.7).
- `src/fetch/**` imports `src/core/**` by relative path and nothing else.
- `src/container/**` imports `src/core/**`, `src/fetch/**` and `@stackra/container` (an optional
  peer).
- `src/conformance/**` imports `src/core/**` and `node:` built-ins, and never `vitest` or
  `@stackra/container`.
- Workspace direction, per ADR-0053 Decision 6: `connector → http → pipeline → contracts`.
  `container` is an optional peer of `http` and of `pipeline`. Turborepo `boundaries` enforces
  the tier half. `@stackra/pipeline`, `@stackra/contracts` and `@stackra/container` never
  depend on `@stackra/http`.

## Components

### Package layout

**Responsibility:** hold the member's files in the platform-archetype shape.

**Location:** `packages/os/http/`, created by
`pnpm scaffold packages/ts-platform http --root=packages/os` and then edited. It adds the three
extra subpaths using the template's exports and peer-dependency diff, as spec 032 does for
`./container`.

**Folder structure:**

```
packages/os/http/
├── AGENTS.md                      ← purpose, tier, invariants (no retry, no auth), tasks; PII: none; Secrets: none
├── CHANGELOG.md
├── LICENSE
├── README.md                      ← usage: HTTP_TRANSPORT, createHttpTransport, middleware, runDriverConformance; runtimes table
├── manifest.json                  ← archetype: "platform"
├── package.json                   ← exports ".", "./fetch", "./container", "./conformance"; seven scripts (13.2)
├── tsconfig.json
├── tsdown.config.ts               ← library({ index, "fetch/index", "container/index", "conformance/index" })
├── turbo.jsonc                    ← tags: ["tier:lib"] (13.5)
├── vitest.config.ts               ← include src/**/__tests__/**/*.test.ts; setupFiles: network guard
└── src/
    ├── index.ts                   ← "." barrel: re-exports src/core/index.ts named symbols
    ├── __tests__/
    │   ├── setup/
    │   │   └── network-guard.ts           ← refuses any non-loopback socket and DNS (15.1)
    │   ├── member-conformance.test.ts     ← 13.2, 13.3, 13.4, 13.5
    │   ├── test-placement.test.ts         ← 13.6
    │   ├── import-boundary.test.ts        ← 13.7; core/fetch import no node:, core imports no container
    │   ├── no-product-literal.test.ts     ← 13.8
    │   ├── no-retry-no-auth.test.ts       ← ADR-0053 D3/D4 vocabulary scan
    │   ├── entry-point.test.ts            ← ADR-0022 subpaths; root loads no container module
    │   ├── suite-self-contained.test.ts   ← 15.1, 15.2
    │   ├── coverage-index.test.ts         ← 15.4, 11.1: every rejection criterion has a tagged test
    │   └── adr-precondition.test.ts       ← 13.1
    ├── core/
    │   ├── index.ts               ← core barrel (the public root surface)
    │   ├── port/
    │   │   ├── http-transport.interface.ts
    │   │   ├── http-transport.token.ts          ← HTTP_TRANSPORT
    │   │   ├── transport-middleware.token.ts    ← TRANSPORT_MIDDLEWARE
    │   │   ├── http-diagnostics.token.ts        ← HTTP_DIAGNOSTICS
    │   │   ├── index.ts
    │   │   └── __tests__/
    │   │       └── port.types.test-d.ts         ← 1.1, 13.9 (compiled by typecheck)
    │   ├── types/
    │   │   ├── header-list.type.ts
    │   │   ├── transport-request.interface.ts
    │   │   ├── transport-response.interface.ts
    │   │   ├── failure-kind.type.ts
    │   │   ├── delivery-status.type.ts
    │   │   ├── invalid-request-reason.type.ts
    │   │   ├── transport-limits.interface.ts
    │   │   ├── transport-middleware.type.ts
    │   │   ├── wire-request.interface.ts
    │   │   ├── wire-response.interface.ts
    │   │   ├── wire-driver.interface.ts
    │   │   ├── http-diagnostic-event.interface.ts
    │   │   ├── http-diagnostic-callback.type.ts
    │   │   └── index.ts
    │   ├── errors/
    │   │   ├── http-error-code.type.ts
    │   │   ├── http.error.ts
    │   │   ├── transport-failure.error.ts
    │   │   ├── serialized-transport-failure.interface.ts
    │   │   ├── delivery-status-of.ts               ← total FailureKind → DeliveryStatus map
    │   │   ├── is-transport-failure.ts             ← guard by code (cross-realm safe)
    │   │   ├── middleware-origin-change.error.ts
    │   │   ├── fetch-unavailable.error.ts
    │   │   ├── invalid-transport-option.error.ts
    │   │   ├── index.ts
    │   │   └── __tests__/
    │   │       ├── transport-failure.property.test.ts   ← Properties 8, 9
    │   │       └── errors.test.ts
    │   ├── url/
    │   │   ├── parse-request-url.ts        ← internal: URL | null
    │   │   ├── is-loopback-host.ts         ← internal
    │   │   ├── origin-and-path.ts          ← internal: redacted { origin, path }
    │   │   ├── index.ts                    ← internal barrel
    │   │   └── __tests__/
    │   │       └── is-loopback-host.property.test.ts
    │   ├── validation/
    │   │   ├── is-http-token.ts            ← internal: RFC 9110 tchar check
    │   │   ├── validate-transport-request.ts  ← internal: Req 2, 8.1, maxResponseBytes
    │   │   ├── index.ts
    │   │   └── __tests__/
    │   │       └── validate-transport-request.property.test.ts  ← Properties 6, 7
    │   ├── redirect/
    │   │   ├── is-redirect-status.ts
    │   │   ├── redirect-plan.type.ts
    │   │   ├── plan-redirect-hop.ts        ← internal, pure: Properties 17–19
    │   │   ├── index.ts
    │   │   └── __tests__/
    │   │       └── plan-redirect-hop.property.test.ts   ← Properties 17, 18, 19
    │   ├── body/
    │   │   ├── read-bounded-body.ts        ← internal: 7.3–7.5, 14.2
    │   │   ├── index.ts
    │   │   └── __tests__/
    │   │       ├── read-bounded-body.property.test.ts   ← Properties 13, 21
    │   │       └── memory-bound.test.ts                 ← 14.2
    │   ├── diagnostics/
    │   │   ├── diagnostic-event.ts         ← internal: the one constructor of events (12.2, 12.3)
    │   │   ├── safe-emit.ts                ← internal: try/catch around the callback (12.4)
    │   │   ├── index.ts
    │   │   └── __tests__/
    │   │       └── diagnostics.property.test.ts         ← Properties 26, 27, 28
    │   └── exchange/
    │       ├── default-limits.ts           ← DEFAULT_TRANSPORT_LIMITS (30_000, 5, 10_485_760)
    │       ├── resolve-limits.ts           ← internal: validate + default each member
    │       ├── exchange-scope.class.ts     ← internal: controller, timer, listener
    │       ├── wire-loop.ts                ← internal: the Destination
    │       ├── configured-http-transport.interface.ts
    │       ├── http-transport-options.interface.ts
    │       ├── create-http-transport.ts
    │       ├── index.ts
    │       └── __tests__/
    │           ├── fixtures/
    │           │   ├── scripted-wire-driver.ts      ← a Wire Driver replaying a script of WireResponses
    │           │   ├── counting-signal.ts           ← AbortSignal with add/remove listener counts
    │           │   ├── arbitraries.ts               ← fast-check generators (Testing Strategy)
    │           │   └── property-runs.ts             ← export const PROPERTY_RUNS = 200
    │           ├── exchange.property.test.ts        ← Properties 1, 2, 3, 4, 5, 16, 20
    │           ├── timeout-cancel.property.test.ts  ← Properties 10, 11, 12
    │           ├── middleware.property.test.ts      ← Properties 22, 23, 24, 25
    │           ├── exchange.examples.test.ts        ← example cases
    │           ├── determinism.test.ts              ← 15.5
    │           └── overhead.test.ts                 ← 14.1
    ├── fetch/
    │   ├── index.ts                        ← "./fetch" barrel
    │   ├── fetch-error-codes.ts            ← internal: the code sets in the mapping table
    │   ├── classify-fetch-error.ts         ← internal: unknown → FailureKind
    │   ├── to-wire-response.ts             ← internal: Response → WireResponse
    │   ├── create-fetch-wire-driver.ts
    │   └── __tests__/
    │       ├── classify-fetch-error.property.test.ts    ← Property 15
    │       ├── fetch-wire-driver.property.test.ts       ← Property 14; 1.6, 1.7 via to-wire-response
    │       ├── fetch-driver.examples.test.ts            ← 5.2, 5.3, loopback examples
    │       └── fetch-conformance.test.ts                ← 11.2: the suite against the Fetch Driver
    ├── container/
    │   ├── index.ts                        ← "./container" barrel
    │   ├── transport-driver-config.interface.ts
    │   ├── define-transport-driver.ts      ← arrives with spec 013 (defineDriver)
    │   ├── fetch-transport.token.ts        ← FETCH_TRANSPORT, arrives with spec 013
    │   ├── fetch-transport-driver.ts       ← arrives with spec 013
    │   ├── http-transport-provider.ts      ← phase 1: defineFactory; phase 2: defineKeyed
    │   ├── http-transport-providers.ts     ← the list a module registers, stable across phases
    │   └── __tests__/
    │       └── container.examples.test.ts  ← 10.1–10.6
    └── conformance/
        ├── index.ts                        ← "./conformance" barrel
        ├── conformance-subject.interface.ts
        ├── conformance-check-result.interface.ts
        ├── conformance-report.interface.ts
        ├── conformance-test-api.interface.ts
        ├── run-driver-conformance.ts
        ├── register-driver-conformance.ts
        ├── server/
        │   ├── loopback-server.interface.ts
        │   ├── start-loopback-server.ts    ← node:http / node:https on 127.0.0.1, port 0
        │   ├── loopback-routes.ts          ← internal: scripted routes (redirect chains, hang, big body, gzip, cookies)
        │   └── free-loopback-port.ts       ← bind port 0, read it, close: a refused port that is not a bad port
        ├── tls/
        │   ├── der.ts                      ← internal: minimal DER writer
        │   ├── self-signed-certificate.interface.ts
        │   └── create-self-signed-certificate.ts   ← in-memory PEM; never written to disk
        ├── checks/
        │   ├── conformance-check.interface.ts
        │   ├── exchange.checks.ts          ← 1.2–1.10
        │   ├── validation.checks.ts        ← 2.1–2.4, 8.1
        │   ├── failure.checks.ts           ← 3.1–3.6
        │   ├── timing.checks.ts            ← 4.1–4.8
        │   ├── redirect.checks.ts          ← 6.1–6.12
        │   ├── body.checks.ts              ← 7.1–7.5
        │   ├── tls.checks.ts               ← 8.3
        │   └── all-checks.ts               ← ordered list; the 11.1 coverage source
        └── __tests__/
            ├── der.test.ts
            ├── mutant-drivers.test.ts      ← 11.4
            └── conformance-meta.test.ts    ← 11.1, 11.3, 11.5
```

`package.json` deltas from the template:

- `"dependencies": { "@stackra/pipeline": "workspace:*", "@stackra/contracts": "workspace:*" }`.
  No dependency outside the workspace (13.4).
- `"peerDependencies": { "@stackra/container": "workspace:*" }`,
  `"peerDependenciesMeta": { "@stackra/container": { "optional": true } }`.
- `devDependencies` adds `"@stackra/container": "workspace:*"`, `"fast-check": "catalog:quality"`,
  `"vitest": "catalog:quality"` and `"@types/node": "catalog:"`. The template already carries
  the tsdown, oxlint and oxfmt entries (13.3).

### Port, token and data types: `src/core/port/`, `src/core/types/`

**Responsibility:** the contract that every consumer and every Driver compiles against.

**Location:** `packages/os/http/src/core/port/` and `src/core/types/`. They are type-only, except
for the three `defineToken` calls.

**Interface:**

```typescript
import type { Token } from "@stackra/contracts";
import { defineToken } from "@stackra/contracts";
import type { Pipeline, StageFunction } from "@stackra/pipeline";

/**
 * An ordered list of header fields in which a name may repeat.
 *
 * @remarks
 * On a Transport Request, names may be in any case; the runtime treats them case-insensitively.
 * On a Transport Response, every name is lower-case (1.7) and each `set-cookie` value is its
 * own entry (1.6). Other repeated response fields arrive comma-joined, as the Fetch Standard
 * delivers them.
 */
export type HeaderList = readonly (readonly [name: string, value: string])[];

/**
 * The plain, serializable description of one Exchange (1.5).
 *
 * @remarks Every field is a string, a number, a `Uint8Array` or an array of string pairs.
 */
export interface TransportRequest {
  /** The request method. A token per RFC 9110; `CONNECT`, `TRACE` and `TRACK` are refused. */
  readonly method: string;
  /** The absolute Request URL: `http` or `https`, no username or password (2.1, 2.4). */
  readonly url: string;
  /** Sent as given, plus the fields the runtime's `fetch` adds itself (1.10). */
  readonly headers: HeaderList;
  /** Bytes or text. Refused for `GET` and `HEAD` (2.3). Any other type is a compile error (13.9). */
  readonly body?: Uint8Array | string;
  /**
   * This Exchange's Response Body Limit in bytes (7.2). It overrides the Driver's limit in
   * either direction. It must be a non-negative safe integer, or the Exchange fails
   * `invalid-request`.
   */
  readonly maxResponseBytes?: number;
}

/** The plain, serializable result of one Exchange (1.5). */
export interface TransportResponse {
  /** The final Wire Request's status, 200–599 (1.4). Includes an unfollowed 3xx. */
  readonly status: number;
  /** Lower-cased names; one entry per `set-cookie` value. */
  readonly headers: HeaderList;
  /** The body after content decoding (1.9), at most the Response Body Limit bytes long. */
  readonly body: Uint8Array;
  /** The URL of the Wire Request that produced this response (1.8). */
  readonly url: string;
}

/** What went wrong on the wire. Closed set (Glossary). */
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

/** Whether any request byte can have reached a server (3.2, 3.3). */
export type DeliveryStatus = "not-delivered" | "possibly-delivered";

/** Why an `invalid-request` Transport Failure was raised. Never carries a header value. */
export type InvalidRequestReason =
  "url" | "userinfo" | "method" | "header" | "body-on-get-or-head" | "response-limit";

/**
 * Performs exactly one Exchange (1.1).
 *
 * @remarks
 * - It never retries. A Wire Request that ends without a response ends the Exchange (1.3).
 * - It never sends a Wire Request to another Origin. A Cross-Origin Redirect is returned as the
 *   response (6.1, 6.5).
 * - It never adds a credential. Only the given headers and the runtime's own fields are sent
 *   (1.10).
 * - Every final status is a response. Classifying 4xx and 5xx is the caller's job.
 *
 * @param request - the Exchange to perform.
 * @param signal - the Cancellation Signal. Firing it aborts the Wire Request (4.5).
 * @returns the Transport Response.
 * @throws never synchronously. The promise rejects with:
 *   - {@link TransportFailureError} when no Transport Response was produced (Requirement 3);
 *   - {@link MiddlewareOriginChangeError} when a Transport Middleware moved the Exchange to
 *     another Origin (9.4);
 *   - the identical value a Transport Middleware threw (9.5), including spec 032's Next-misuse
 *     errors if a middleware rethrows them.
 */
export interface HttpTransport {
  send(request: TransportRequest, signal: AbortSignal): Promise<TransportResponse>;
}

/** The container token for the HTTP Transport. Identity `"HttpTransport"`. */
export const HTTP_TRANSPORT: Token<HttpTransport> = defineToken<HttpTransport>("HttpTransport");

/** One Transport Middleware: a spec 032 Stage over the Exchange (Glossary). */
export type TransportMiddleware = StageFunction<TransportRequest, TransportResponse>;

/**
 * The container token for the Transport Middleware chain every Driver Provider applies (10.6).
 * Optional. When no provider declares it, no middleware runs. Identity `"TransportMiddleware"`.
 */
export const TRANSPORT_MIDDLEWARE: Token<Pipeline<TransportRequest, TransportResponse>> =
  defineToken<Pipeline<TransportRequest, TransportResponse>>("TransportMiddleware");

/** One wire-level Diagnostic Event. Only these fields exist (12.2). */
export interface HttpDiagnosticEvent {
  readonly kind: "exchange-start" | "redirect-hop" | "exchange-end";
  readonly method: string;
  /** The Origin of the Wire Request's URL, or `null` when the URL did not parse. */
  readonly origin: string | null;
  /** The path of the Wire Request's URL, without query or fragment, or `null`. */
  readonly path: string | null;
  /** The response status: on `redirect-hop`, and on `exchange-end` with a response. */
  readonly status: number | undefined;
  /** On `exchange-end` with a Transport Failure. */
  readonly failureKind: FailureKind | undefined;
  /** The Redirect Hops followed so far. */
  readonly hops: number;
  /** Whole milliseconds since the Exchange started. */
  readonly elapsedMs: number;
}

/** The Diagnostic Callback (ADR-0039 Decision 6). A throw is swallowed (12.4). */
export type HttpDiagnosticCallback = (event: HttpDiagnosticEvent) => void;

/** The container token for the Diagnostic Callback. Optional. Identity `"HttpDiagnostics"`. */
export const HTTP_DIAGNOSTICS: Token<HttpDiagnosticCallback> =
  defineToken<HttpDiagnosticCallback>("HttpDiagnostics");

/** The limits a Driver declares. Each member is defaulted independently. */
export interface TransportLimits {
  /** The Exchange Timeout in ms. A safe integer from 1 to 2,147,483,647 (the `setTimeout` bound). */
  readonly timeoutMs: number;
  /** The Redirect Hop Limit. A safe integer ≥ 0. `0` means no redirect is followed. */
  readonly maxRedirects: number;
  /** The Response Body Limit in decoded bytes. A safe integer ≥ 0. */
  readonly maxResponseBytes: number;
}
```

The Wire Driver SPI, which is also root-exported because a Driver Author implements it:

```typescript
/** One Wire Request, as the engine hands it to a Wire Driver. */
export interface WireRequest {
  readonly method: string;
  /** Absolute, validated, same Origin as the Exchange's Request URL. */
  readonly url: string;
  readonly headers: HeaderList;
  readonly body: Uint8Array | string | undefined;
}

/** One Wire Response, with the body not yet read. */
export interface WireResponse {
  /** 200–599, or 0 only when `redirectTarget` is `"withheld"`. */
  readonly status: number;
  /** Lower-cased names; one entry per `set-cookie` value. */
  readonly headers: HeaderList;
  /** `"withheld"` when the runtime hid a redirect's target (a browser's opaque redirect). */
  readonly redirectTarget: "observable" | "withheld";
  /** The decoded body stream, or `null` for a body-less response. */
  readonly body: ReadableStream<Uint8Array> | null;
  /** The URL this Wire Request was sent to. */
  readonly url: string;
}

/**
 * The runtime-specific half of a Driver: sends exactly one Wire Request.
 *
 * @remarks Contract, checked by the Driver Conformance Suite:
 * - it sends one request message and never follows a redirect;
 * - it attaches no Ambient Credential (5.4);
 * - it aborts the request and the body stream when `signal` fires;
 * - it decodes content encodings;
 * - it lower-cases response header names and splits `set-cookie`.
 */
export interface WireDriver {
  /** A stable Driver name for diagnostics and conformance reports, for example `"fetch"`. */
  readonly name: string;
  /**
   * @throws {TransportFailureError} of kind `dns`, `connect`, `tls`, `network` or `timeout`,
   *   classified from the runtime's error. When `signal` has fired, the engine replaces any
   *   rejection with `signal.reason`, so a Wire Driver need not classify aborts.
   */
  send(request: WireRequest, signal: AbortSignal): Promise<WireResponse>;
}
```

**Behaviour:** these are declarations only. `TransportRequest.body` is typed `Uint8Array | string`,
so a `Blob`, `ReadableStream`, `FormData` or object is a compile error (13.9). The three tokens
are the only run-time values. They come from `@stackra/contracts`, which is already every tier's
vocabulary, so the root entry loads no container module.

**Failure modes:** none at run time.

### Errors: `src/core/errors/`

Specified under **Error Handling → Error hierarchy** below.

### Exchange Engine: `createHttpTransport` (`src/core/exchange/`)

**Responsibility:** perform one Exchange for any Wire Driver, applying every wire rule exactly
once.

**Location:** `packages/os/http/src/core/exchange/`. Only `createHttpTransport`,
`DEFAULT_TRANSPORT_LIMITS`, `HttpTransportOptions` and `ConfiguredHttpTransport` are exported.

**Interface:**

````typescript
/** The limits applied when a Driver declares none: 30 s, 5 hops, 10 MiB (4.1, 6.2, 7.1). */
export const DEFAULT_TRANSPORT_LIMITS: TransportLimits = Object.freeze({
  timeoutMs: 30_000,
  maxRedirects: 5,
  maxResponseBytes: 10_485_760,
});

/** Options for {@link createHttpTransport}. */
export interface HttpTransportOptions {
  /** The Wire Driver that sends each Wire Request. */
  readonly wire: WireDriver;
  /** The Driver's declared limits. Each absent member takes its {@link DEFAULT_TRANSPORT_LIMITS} value. */
  readonly limits?: Partial<TransportLimits>;
  /** The Transport Middleware chain. Absent or zero Stages means no pipeline run at all. */
  readonly middleware?: Pipeline<TransportRequest, TransportResponse>;
  /** The Diagnostic Callback. Absent means 0 events are constructed (12.3). */
  readonly onDiagnostic?: HttpDiagnosticCallback;
}

/** An HttpTransport that also states what it enforces, for readers and the conformance suite. */
export interface ConfiguredHttpTransport extends HttpTransport {
  /** The Wire Driver's name. */
  readonly driver: string;
  /** The resolved limits, frozen. */
  readonly limits: TransportLimits;
}

/**
 * Builds an {@link HttpTransport} around a Wire Driver.
 *
 * @remarks
 * An imported pure factory (ADR-0037 Decision 2). A Driver Provider calls it inside its
 * container factory. It exposes no option that disables or weakens TLS verification, and none
 * that permits cleartext to a non-loopback host (8.4, 8.1).
 *
 * @param options - the Wire Driver, limits, middleware and Diagnostic Callback.
 * @returns a frozen {@link ConfiguredHttpTransport}.
 * @throws {InvalidTransportOptionError} When a limit is not a safe integer in its range, or
 *   `wire` has no `send` function.
 *
 * @example
 * ```typescript
 * import { createPipeline } from "@stackra/pipeline";
 * import { createHttpTransport, type TransportMiddleware } from "@stackra/http";
 * import { createFetchWireDriver } from "@stackra/http/fetch";
 *
 * const traceparent: TransportMiddleware = (req, _ctx, next) =>
 *   next({ ...req, headers: [...req.headers, ["traceparent", currentTraceparent()]] });
 *
 * const transport = createHttpTransport({
 *   wire: createFetchWireDriver(),
 *   limits: { timeoutMs: 10_000 },
 *   middleware: createPipeline<TransportRequest, TransportResponse>([traceparent]),
 * });
 * const res = await transport.send(
 *   { method: "GET", url: "https://api.example.com/v1/items", headers: [["accept", "application/json"]] },
 *   AbortSignal.timeout(15_000),   // the caller's own signal; the engine's timer is separate
 * );
 * ```
 */
export function createHttpTransport(options: HttpTransportOptions): ConfiguredHttpTransport;
````

**Behaviour:** `send`, in pseudocode. The internal helpers are named after their files.

```
function send(request, signal):
    if signal.aborted:                                                     // 4.4: 0 Wire Requests, checked first
        return reject(failure("aborted", request.method, parseRequestUrl(request.url)))
    received = parseRequestUrl(request.url)                                // URL or null
    if received is null:                                                   // 2.1, before middleware, so 9.4 always has an Origin
        return reject(failure("invalid-request", request.method, null, reason "url"))
    scope = new ExchangeScope(limits.timeoutMs, signal, request.method, received)
        // creates controller, setTimeout(onTimeout), signal.addEventListener("abort", onAbort, { once })
        // onTimeout: controller.abort(failure("timeout", ...))            // 4.2, 4.3
        // onAbort:   controller.abort(failure("aborted", ...))            // 4.5, 4.6
    diag = onDiagnostic ? new DiagnosticTrail(onDiagnostic, Date.now()) : null   // 12.3: nothing otherwise
    diag?.emit("exchange-start", request.method, received, hops 0)
    destination = (req, ctx) => wireLoop(req, ctx.signal, received.origin, limits, wire, diag)
    work = middleware has 0 stages
        ? destination(request, { signal: scope.signal })                  // fast path, same semantics (14.1)
        : middleware.run(request, destination, { signal: scope.signal })  // 9.1, 9.2
    outcome = race(work, scope.aborted)       // scope.aborted rejects with controller.signal.reason
    return outcome.finally(() =>
        scope.close()                                                      // clearTimeout, removeEventListener (4.7)
        diag?.emitEnd(outcome, hopsFollowed))                               // 12.1, never throws (12.4)
```

- **Why `race`.** Spec 032 deliberately does not race a Run against its signal. The transport
  must, because 4.3 and 4.6 bound the Exchange even when a middleware ignores `ctx.signal`. The
  wire itself is already aborted by the Exchange Signal, so racing strands no engine-owned
  resource. A middleware that settles later is ignored.
- **Identity (9.5).** `send` never catches the pipeline's rejection. A value a middleware throws
  reaches the caller by reference, because spec 032 preserves identity and `finally` rethrows
  the original.
- **The fast path.** With zero Stages, the engine calls the Destination directly. The effects
  are identical: 032 with zero Stages calls the Destination once with the Passable. The only
  difference is fewer promise hops, which serves 14.1.

The Destination (`wire-loop.ts`):

```
function wireLoop(req, exchangeSignal, receivedOrigin, limits, wire, diag):
    url = parseRequestUrl(req.url)
    if url is not null and url.origin != receivedOrigin:                    // 9.4: first statement, before validation
        throw MiddlewareOriginChangeError(receivedOrigin, url.origin)
    validateTransportRequest(req)                                          // 2.1–2.4, 8.1, maxResponseBytes (9.7); throws TransportFailureError
    bodyLimit = req.maxResponseBytes ?? limits.maxResponseBytes            // 7.2
    current = { method: req.method, url: url.href, headers: req.headers, body: req.body }
    hops = 0
    loop:                                                                  // at most 1 + maxRedirects iterations (1.2)
        try:
            res = await wire.send(current, exchangeSignal)
        catch e:
            if exchangeSignal.aborted: throw exchangeSignal.reason        // timeout or aborted, identical object
            throw isTransportFailure(e) ? e : failure("network", ..., cause e)   // 1.3: no further Wire Request
        if res.redirectTarget == "withheld":                               // 6.12
            cancel(res.body); throw failure("redirect-unobservable", ...)
        plan = planRedirectHop(current, res, receivedOrigin, hops, limits.maxRedirects)
        match plan:
            follow(next):                                                  // 6.3, 6.7–6.11
                cancel(res.body)
                hops += 1; diag?.emit("redirect-hop", res.status, hops, current)
                current = next; continue loop
            fail-limit:                                                    // 6.4
                cancel(res.body); throw failure("redirect-limit", ...)
            return-response:                                               // final, cross-origin (6.5), no/unparseable location (6.6)
                body = await readBoundedBody(res, bodyLimit, exchangeSignal)   // 7.3–7.5, 4.8
                return { status: res.status, headers: res.headers, body, url: res.url }   // 1.4, 1.8
```

`planRedirectHop` (`redirect/plan-redirect-hop.ts`) is pure. It is the whole redirect policy:

```
function planRedirectHop(prev, res, receivedOrigin, hops, maxRedirects):
    if res.status not in {301, 302, 303, 307, 308}: return return-response
    location = last value of header "location" in res.headers
    if location is absent: return return-response                           // 6.6
    target = try new URL(location, prev.url) else return return-response   // unparseable: treat as absent
    if target.origin != receivedOrigin: return return-response              // 6.5 (a scheme change counts)
    if target.username != "" or target.password != "": return return-response  // Open Question 3
    if hops >= maxRedirects: return fail-limit                              // 6.4
    method, body = prev.method, prev.body
    if res.status == 303 and upper(prev.method) != "HEAD": method, body = "GET", undefined   // 6.7
    if res.status in {301, 302} and upper(prev.method) == "POST": method, body = "GET", undefined   // 6.8
    // 307/308 keep the method and body (6.9). 301/302 on a method other than POST keep both, per the Fetch Standard.
    headers = prev.headers
    if body is undefined:
        headers = headers without names (case-insensitive) content-type, content-length,
                  content-encoding, content-language, content-location  // 6.10
    return follow({ method, url: target.href, headers, body })            // 6.11: every other field carried unchanged
```

`readBoundedBody` (`body/read-bounded-body.ts`):

```
function readBoundedBody(res, limit, exchangeSignal):
    if res.body is null: return new Uint8Array(0)
    declared = res.headers "content-length" parsed as a non-negative integer, or null
    if declared is not null and declared > limit:                           // 7.3: before reading
        cancel(res.body); throw failure("body-too-large", ...)
    reader = res.body.getReader(); chunks = []; total = 0
    try:
        loop:
            { done, value } = await reader.read()    // rejects with exchangeSignal.reason on abort
            if done: break
            if total + value.byteLength > limit:                            // 7.4: overflowing chunk never appended
                reader.cancel(); throw failure("body-too-large", ...)        // 7.5
            chunks.push(value); total += value.byteLength
    catch e:
        reader.cancel() (ignoring its outcome)                              // 4.8: unread remainder cancelled
        throw exchangeSignal.aborted ? exchangeSignal.reason : e
    return chunks.length == 1 ? chunks[0] : concat(chunks, total)
```

- **What the engine retains.** The engine never holds more than `limit` body bytes: a chunk that
  would cross the limit is refused before it is appended. That is stronger than 14.2's
  `limit + 1 MiB`. The 1 MiB slack covers the one chunk the runtime has already materialised,
  which on Node 24 is at most 16 KiB decoded or 64 KiB raw.
- **The success path** briefly holds `chunks` and the concatenated copy together, at most
  2 × body size, for bodies within the limit. 14.2 constrains only the over-limit case.
- **`content-length` measures encoded bytes.** An encoded length above the limit fails before
  any read, even if the decoded body would have fitted. The criterion names the field, so the
  engine follows its literal reading (Open Question 5).

`validateTransportRequest` (`validation/validate-transport-request.ts`) fails with
`invalid-request` or `insecure-scheme`, 0 Wire Requests, in this order:

1. The URL does not parse, or its scheme is not `http:` or `https:` → `reason "url"` (2.1).
2. The username or password is non-empty → `reason "userinfo"` (2.4).
3. The scheme is `http:` and `isLoopbackHost(url.hostname)` is false → `insecure-scheme` (8.1).
   `isLoopbackHost` is `hostname === "localhost"`, `/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/` on the
   parsed (normalised) hostname, or `hostname === "[::1]"`.
4. The method is not an RFC 9110 token, or is `CONNECT`, `TRACE` or `TRACK` → `reason "method"`.
   The runtime would otherwise throw an untyped `TypeError`.
5. A header name contains CR, LF or NUL, or is not a token, or a value contains CR, LF or NUL →
   `reason "header"`, with `headerName` set. The value is never recorded (2.2).
6. The method is `GET` or `HEAD` (case-insensitive) and `body !== undefined`, including `""` →
   `reason "body-on-get-or-head"` (2.3).
7. `maxResponseBytes` is present and is not a non-negative safe integer → `reason
"response-limit"`.

**Failure modes:**

- **The Wire Driver throws a non-Transport-Failure value.** It is wrapped as `network`, with the
  value as `cause`. This is the safe direction: `possibly-delivered` never understates delivery.
- **The Diagnostic Callback throws.** The throw is swallowed per event (12.4).
- **A middleware never settles.** The Exchange still settles at the timeout (race).

### Fetch Driver: `createFetchWireDriver` (`src/fetch/`)

**Responsibility:** send one Wire Request through the runtime's global `fetch` and classify its
failures.

**Location:** `packages/os/http/src/fetch/`, the `./fetch` subpath. It is the only file set that
references `globalThis.fetch`.

**Interface:**

```typescript
/**
 * Creates the Fetch Driver's Wire Driver.
 *
 * @remarks
 * Captures `globalThis.fetch` once, at creation. A test that stubs `fetch` (14.1) does so
 * before creating the driver. It uses only Fetch, URL, Streams, Encoding and DOM
 * abort-signal interfaces (5.2). It is named `"fetch"`.
 *
 * @returns a frozen {@link WireDriver}.
 * @throws {FetchUnavailableError} When `typeof globalThis.fetch !== "function"`. The message
 *   names `fetch` (5.3).
 */
export function createFetchWireDriver(): WireDriver;
```

**Behaviour:**

```
function send(wireRequest, signal):
    try:
        response = await fetchFn(wireRequest.url, {
            method: wireRequest.method,
            headers: wireRequest.headers,          // an array of pairs, in order (1.10)
            body: wireRequest.body,                 // Uint8Array or string, replayable on a hop
            redirect: "manual",                     // 6.x: the engine decides
            credentials: "omit",                    // 5.4: 0 Ambient Credentials
            signal,                                 // 4.5
        })                                          // 5.1
    catch e:
        throw failure(classifyFetchError(e), wireRequest, cause e)   // 5.5–5.7, 8.3
    return toWireResponse(response, wireRequest.url)

function toWireResponse(response, url):
    if response.type == "opaqueredirect":           // browser, manual mode: status 0, no headers
        return { status: 0, headers: [], redirectTarget: "withheld", body: null, url }
    headers = [[name, value] for [name, value] of response.headers if name != "set-cookie"]
              ++ [["set-cookie", v] for v of response.headers.getSetCookie()]   // 1.6, 1.7 (iteration is lower-case)
    return { status: response.status, headers, redirectTarget: "observable", body: response.body, url }
```

`response.url` is not used for the Transport Response URL. In manual mode it equals the request,
and the engine knows the URL it sent. When `redirectTarget` is `"withheld"`, it is `withheld`
whatever the status.

**Runtime error mapping.** `classifyFetchError(e)` inspects `e`, then `e.cause`, to a depth of 3.
For an `AggregateError`, it reads `code`, then `errors[0].code`. The first code found is looked up
in the table below:

| Runtime evidence (`code` on the error, its `cause`, or an `AggregateError` member)                                                                                                                                                                                                                                                                                                                                             | Failure Kind | Delivery Status      | Observed here                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ | -------------------- | --------------------------------------------- |
| `ENOTFOUND`, `EAI_AGAIN`, `EAI_NONAME`, `EAI_FAIL`, `EAI_NODATA`, `ENODATA`                                                                                                                                                                                                                                                                                                                                                    | `dns`        | `not-delivered`      | `ENOTFOUND` (`syscall "getaddrinfo"`)         |
| `ECONNREFUSED`, `EHOSTUNREACH`, `ENETUNREACH`, `EHOSTDOWN`, `ENETDOWN`, `EADDRNOTAVAIL`, `UND_ERR_CONNECT_TIMEOUT`; `ETIMEDOUT` only with `syscall "connect"`                                                                                                                                                                                                                                                                  | `connect`    | `not-delivered`      | `ECONNREFUSED`, plain and as `AggregateError` |
| Certificate verification: `DEPTH_ZERO_SELF_SIGNED_CERT`, `SELF_SIGNED_CERT_IN_CHAIN`, `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `UNABLE_TO_GET_ISSUER_CERT`, `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`, `CERT_HAS_EXPIRED`, `CERT_NOT_YET_VALID`, `CERT_REVOKED`, `CERT_UNTRUSTED`, `CERT_REJECTED`, `CERT_SIGNATURE_FAILURE`, `INVALID_CA`, `INVALID_PURPOSE`, `PATH_LENGTH_EXCEEDED`, `HOSTNAME_MISMATCH`, `ERR_TLS_CERT_ALTNAME_INVALID` | `tls`        | `not-delivered`      | `DEPTH_ZERO_SELF_SIGNED_CERT`                 |
| `UND_ERR_HEADERS_TIMEOUT`, `UND_ERR_BODY_TIMEOUT` (undici's own 300 s timers, reachable only when `timeoutMs` exceeds them)                                                                                                                                                                                                                                                                                                    | `timeout`    | `possibly-delivered` | not probed                                    |
| Anything else: `UND_ERR_SOCKET`, `ECONNRESET`, `EPIPE`, other `ERR_SSL_*`, a browser's cause-less `TypeError("Failed to fetch")`, `"bad port"`                                                                                                                                                                                                                                                                                 | `network`    | `possibly-delivered` | `UND_ERR_SOCKET`; `bad port` (no code)        |

The table errs in one direction only. A code is listed under a `not-delivered` kind only when the
runtime raises it before any request byte can be written: resolution, the TCP connect, or
certificate verification, which completes before application data. Every ambiguous case becomes
`network`, whose `possibly-delivered` never tells the connector a `POST` is safe to repeat when it
is not.

**Failure modes:**

- **No global `fetch` at creation:** `FetchUnavailableError`.
- **The runtime rejects the init object:** a Workers build that refuses `credentials`, for
  example. This surfaces as `network` with the `TypeError` as its cause (Open Question 6).

### Container integration: `./container`

**Responsibility:** register the HTTP Transport so that a module lists it once and a test
replaces it by token. There are two phases, with a stable consumer surface.

**Location:** `packages/os/http/src/container/`, the only directory that imports
`@stackra/container`.

**Interface, phase 1: ships with this member, before spec 013 lands.**

```typescript
import { defineFactory, optional, type ProviderDefinition } from "@stackra/container";

/**
 * The HTTP Transport's provider: the Fetch Driver, composed with the Exchange Engine and the
 * optionally-injected Transport Middleware and Diagnostic Callback.
 *
 * @remarks
 * Phase 1 is a `defineFactory` under {@link HTTP_TRANSPORT}. Phase 2 makes it the keyed
 * definition below, under the same export name.
 */
export const httpTransportProvider: ProviderDefinition<HttpTransport> = defineFactory(
  HTTP_TRANSPORT,
  {
    inject: [optional(TRANSPORT_MIDDLEWARE), optional(HTTP_DIAGNOSTICS)],
    useFactory: (middleware, onDiagnostic) =>
      createHttpTransport({ wire: createFetchWireDriver(), middleware, onDiagnostic }),
  },
);

/** Everything a module registers to provide the HTTP Transport. Stable across both phases. */
export const httpTransportProviders: readonly ProviderDefinition<unknown>[];
```

**Interface, phase 2: lands in the same change that completes spec 013's `defineDriver`,
`defineKeyed` and `contributeKeys`.**

```typescript
import type { DriverConfig } from "@stackra/container";

/** Driver Configuration of every Driver Provider: the Transport Limits a Key Entry declares. */
export interface TransportDriverConfig extends DriverConfig {
  readonly timeoutMs?: number;
  readonly maxRedirects?: number;
  readonly maxResponseBytes?: number;
}

/**
 * Declares a Driver Provider: a Wire Driver composed with the Exchange Engine.
 *
 * @remarks
 * Wraps spec 013's `defineDriver(token, { config: driverConfig<TransportDriverConfig>(),
 * inject: [optional(TRANSPORT_MIDDLEWARE), optional(HTTP_DIAGNOSTICS)], useFactory })`. Each
 * Driver resolved through {@link HTTP_TRANSPORT} therefore runs the same Transport Middleware
 * (10.6). No new DI verb: this builds a descriptor with an existing one (ADR-0053 Decision 2's
 * reading).
 *
 * @param token - this Driver's own token, for example `FETCH_TRANSPORT`.
 * @param createWire - called once per constructed instance.
 * @returns a spec 013 `Driver<HttpTransport, TransportDriverConfig>`.
 * @throws {InvalidTransportOptionError} From the factory, at Host construction, when the Key
 *   Entry's configuration holds an out-of-range limit.
 */
export function defineTransportDriver(
  token: Token<HttpTransport>,
  createWire: () => WireDriver,
): Driver<HttpTransport, TransportDriverConfig>;

/** The Fetch Driver's own token. Identity `"FetchHttpTransport"`. */
export const FETCH_TRANSPORT: Token<HttpTransport>;

/** The Fetch Driver Provider. */
export const fetchTransportDriver: Driver<HttpTransport, TransportDriverConfig>;

/** Phase 2: the keyed definition, with the key `fetch` as the Default Key (10.1–10.3). */
export const httpTransportProvider: KeyedProviderDefinition<HttpTransport, "fetch", "fetch">;
// = defineKeyed(HTTP_TRANSPORT, { keys: { fetch: { driver: fetchTransportDriver } }, defaultKey: "fetch" })
// httpTransportProviders = [httpTransportProvider, fetchTransportDriver]
```

A Driver Author contributes a key (10.5):

```typescript
const MY_TRANSPORT = defineToken<HttpTransport>("MyHttpTransport");
const myDriver = defineTransportDriver(MY_TRANSPORT, () => createMyWireDriver());
export const myTransportProviders = [
  myDriver,
  contributeKeys(httpTransportProvider, {
    mine: { driver: myDriver, config: { timeoutMs: 5_000 } },
  }),
];
// resolveKeyed(resolver, httpTransportProvider, "mine") → an HttpTransport running the shared middleware
```

**Behaviour:**

- **How the member ships before 013 lands.** Phase 1 meets 10.4 and 10.6 for the Fetch Driver,
  and it meets everything spec 031 needs. Criteria 10.1, 10.2, 10.3 and 10.5 are unmet in phase 1
  by construction (Assumption 13). Their example cases are written against the phase 2 API, and
  they are scheduled in the same task wave that completes spec 013 (Open Question 1).
- **Consumers are not affected by the phase change.** They list `httpTransportProviders` and
  inject `HTTP_TRANSPORT` in both phases.
- **10.4 in both phases.** A test registers its own provider under `HTTP_TRANSPORT`, for example
  `defineValue(HTTP_TRANSPORT, mockSender)`, using the container's import-and-override rule
  (ADR-0037 Decision 5, spec 004 Requirement 5). The container then resolves the override. It
  does not depend on the binding kind of the definition it replaces. A Mock Sender replaces the
  whole transport, so it runs no Transport Middleware. That is correct for a test double, and
  10.6 is stated for Drivers, not for overrides.

**Failure modes:**

- **A Key Entry with an out-of-range limit:** Host construction fails with
  `InvalidTransportOptionError`.
- **`optional` not yet exported:** the phase 1 factory cannot be written as shown (Open
  Question 4). The fallback is a required injection with a default `defineValue` of the empty
  Pipeline.

### Driver Conformance Suite: `./conformance`

**Responsibility:** check any Conformance Subject against the wire criteria that 11.1 lists,
using only Loopback Test Servers, and report each result by criterion number.

**Location:** `packages/os/http/src/conformance/`. It is Node-only (`Runtime: node` in its file
headers). It has no test-runner dependency, so a Driver Author runs it under any runner.

**Interface:**

````typescript
/** What the suite checks. */
export interface ConformanceSubject {
  /** Shown in every result. */
  readonly name: string;
  /**
   * Builds the transport under test with the given limits. The suite calls it once per check,
   * with `{}` for the default-limit checks (4.1, 6.2, 7.1).
   */
  createTransport(limits: Partial<TransportLimits>): HttpTransport | Promise<HttpTransport>;
}

/** One check's outcome. */
export interface ConformanceCheckResult {
  /** The criterion the check verifies, for example `"6.5"` (11.4). */
  readonly criterion: string;
  readonly title: string;
  readonly status: "pass" | "fail" | "not-applicable";
  /** On `fail`: what was expected and what was observed, with no header values and no bodies. */
  readonly detail: string | undefined;
}

/** The whole run. */
export interface ConformanceReport {
  readonly subject: string;
  readonly results: readonly ConformanceCheckResult[];
  /** True when no result is `fail`. */
  readonly passed: boolean;
}

/** The two functions a test runner provides. Vitest's, Jest's and node:test's all fit. */
export interface ConformanceTestApi {
  describe(name: string, body: () => void): void;
  it(name: string, body: () => Promise<void>): void;
}

/**
 * Runs every check against `subject`.
 *
 * @remarks
 * Each check starts its own Loopback Test Server on 127.0.0.1, port 0, and closes it. Each
 * Wire Request goes to that server, or to a released loopback port for the refused-connection
 * case (11.3). The TLS check uses a self-signed P-256 certificate built in memory. Timing
 * checks use explicit short limits (200 ms), except 4.1, which reads
 * {@link ConfiguredHttpTransport.limits} when the subject exposes it and fails with "limits
 * not declared" otherwise. The 6.12 check reports `not-applicable` when the runtime follows a
 * same-origin redirect, because the target was observable (11.5).
 *
 * @param subject - the Driver under test.
 * @param options - `only`: a subset of criterion numbers to run.
 * @returns the report. Never rejects for a failing subject. Rejects only when a server cannot bind.
 */
export function runDriverConformance(
  subject: ConformanceSubject,
  options?: { readonly only?: readonly string[] },
): Promise<ConformanceReport>;

/**
 * Registers one test per check with the given runner, named `"[<criterion>] <title>"`.
 *
 * @example
 * ```typescript
 * import { describe, it } from "vitest";
 * import { registerDriverConformance } from "@stackra/http/conformance";
 * import { createHttpTransport } from "@stackra/http";
 *
 * registerDriverConformance(
 *   { name: "mine", createTransport: (limits) => createHttpTransport({ wire: createMyWireDriver(), limits }) },
 *   { describe, it },
 * );
 * ```
 */
export function registerDriverConformance(
  subject: ConformanceSubject,
  api: ConformanceTestApi,
): void;
````

**Behaviour:**

- `all-checks.ts` holds one entry per criterion in 11.1's list. Criterion 8.2 is withdrawn, so
  the list is 1.2–1.10, 2.1–2.4, 3.1–3.6, 4.1–4.8, 6.1–6.12, 7.1–7.5, 8.1 and 8.3: 46 checks.
  `conformance-meta.test.ts` asserts that list exactly (11.1).
- A check throws `ConformanceFailure(criterion, detail)`. `runDriverConformance` catches it and
  records `fail` with that criterion (11.4).
- The Loopback Test Server records every request it receives: method, path, and header names and
  values, held in memory for the check only. Header-based checks (1.10, 6.10, 6.11) compare
  against these records.
- A check asserts cross-origin confinement (6.1, 6.5) with **two** loopback servers on different
  ports. Different ports are different Origins, so no non-loopback host is needed.
- 4.7 counts `abort` listeners on an instrumented Cancellation Signal. It counts timers as the
  `"Timeout"` entries of `process.getActiveResourcesInfo()` before and after the Exchange.

**Failure modes:** a check that cannot start its server rejects the whole run, which is an
environment fault and not a Driver fault. A check that times out after 10 s is recorded as `fail`
with detail `"check did not settle"`.

### Diagnostics: `src/core/diagnostics/`

**Responsibility:** construct Diagnostic Events only when a callback exists, from an allow-listed
field set, and never let a throwing callback change an outcome.

**Location:** `packages/os/http/src/core/diagnostics/`, internal.

**Behaviour:** `diagnosticEvent(kind, method, url, status, failureKind, hops, startedAt)` is the
**only** constructor of an `HttpDiagnosticEvent`. It builds the object literal with exactly the
eight fields in 12.2. `origin` and `path` come from `originAndPath(url)`, which returns
`url.origin` and `url.pathname`: never the query, the fragment, the userinfo or a header.
`safeEmit(cb, event)` wraps the call in `try { cb(event) } catch { /* 12.4 */ }`. The engine
creates its `DiagnosticTrail` only when `onDiagnostic` is supplied. When it is absent,
`Date.now()` is never read and `diagnosticEvent` is never called (12.3).

**Failure modes:** a throwing callback is ignored per event. Later events are still emitted.

## Data Model

There is no persisted data. The model is the in-memory values that cross the port.

```mermaid
erDiagram
    TRANSPORT_REQUEST ||--|{ HEADER_ENTRY : "headers, ordered"
    TRANSPORT_RESPONSE ||--|{ HEADER_ENTRY : "headers, ordered"
    TRANSPORT_REQUEST ||--o| TRANSPORT_RESPONSE : "one Exchange yields"
    TRANSPORT_REQUEST ||--o| TRANSPORT_FAILURE : "or fails with"
    TRANSPORT_FAILURE }o--|| FAILURE_KIND : "kind"
    FAILURE_KIND ||--|| DELIVERY_STATUS : "determines"
    TRANSPORT_REQUEST {
        string method
        string url
        bytes_or_text body
        int maxResponseBytes
    }
    TRANSPORT_RESPONSE {
        int status
        bytes body
        string url
    }
    HEADER_ENTRY {
        string name
        string value
    }
    TRANSPORT_FAILURE {
        string code
        string kind
        string delivery
        string method
        string origin
        string path
    }
```

| Field                                 | Type                   | Nullable | Meaning                                                              | Mutable after write                          |
| ------------------------------------- | ---------------------- | -------- | -------------------------------------------------------------------- | -------------------------------------------- |
| `TransportRequest.method`             | `string`               | no       | The request method, as the caller wrote it                           | no; a middleware passes a new object to Next |
| `TransportRequest.url`                | `string`               | no       | The absolute Request URL; its Origin confines every Wire Request     | no                                           |
| `TransportRequest.headers`            | `HeaderList`           | no       | Fields sent verbatim (1.10)                                          | no                                           |
| `TransportRequest.body`               | `Uint8Array \| string` | yes      | The request body; replayed on a 307/308 hop                          | no; the engine never writes to it            |
| `TransportRequest.maxResponseBytes`   | `number`               | yes      | The per-Exchange Response Body Limit (7.2)                           | no                                           |
| `TransportResponse.status`            | `number`               | no       | The final Wire Request's status                                      | no; the object is frozen                     |
| `TransportResponse.headers`           | `HeaderList`           | no       | Lower-cased; `set-cookie` split                                      | no                                           |
| `TransportResponse.body`              | `Uint8Array`           | no       | Decoded bytes, at most the limit                                     | not by the package; a consumer owns its copy |
| `TransportResponse.url`               | `string`               | no       | The URL that produced the response                                   | no                                           |
| `TransportFailureError.kind`          | `FailureKind`          | no       | What failed                                                          | no                                           |
| `TransportFailureError.delivery`      | `DeliveryStatus`       | no       | `deliveryStatusOf(kind)`, never set independently                    | no                                           |
| `TransportFailureError.method`        | `string`               | no       | The request method, or `"(invalid)"` when the method is not a token  | no                                           |
| `TransportFailureError.origin`/`path` | `string \| null`       | yes      | The Request URL's Origin and path; `null` when the URL did not parse | no                                           |
| `TransportFailureError.reason`        | `InvalidRequestReason` | yes      | Set only for `invalid-request`                                       | no                                           |
| `TransportFailureError.headerName`    | `string`               | yes      | Set only for `reason "header"` (2.2); the value is never recorded    | no                                           |

`TransportResponse` objects are frozen, but their `body` `Uint8Array` is not: a typed array cannot
be frozen. The package never keeps a reference after returning it.

### Migrations

None. There is no persisted state. The only transition is the phase 1 → phase 2 change of
`httpTransportProvider` from a factory to a keyed definition. It is internal to `./container`,
and `httpTransportProviders` keeps the registration surface stable.

## Correctness Properties

Property 1: Exactly one outcome per Exchange

For every Transport Request, Cancellation Signal schedule and scripted sequence of Wire Driver outcomes, `send` settles exactly once, either fulfilled with an object having exactly the four Transport Response fields or rejected with a `TransportFailureError`, a `MiddlewareOriginChangeError` or a value a Transport Middleware threw, and never both nor neither.

**Validates: Requirements 1.1**

Property 2: Bounded, non-repeating wire sequence

For every Exchange under any Redirect Hop Limit `h` and any scripted sequence of Wire Driver outcomes, the Wire Driver receives at most `1 + h` Wire Requests, each Wire Request after the first is sent only after the previous one returned a Same-Origin Redirect, and a Wire Request that rejects is the last Wire Request of that Exchange.

**Validates: Requirements 1.2, 1.3**

Property 3: Response fidelity

For every final Wire Response with status `s` in 200–599, any header multiset including repeated `set-cookie` fields, and any decoded body within the limit, the Transport Response carries status `s`, one Header List entry per `set-cookie` value, every header name equal to its lower-case form, the URL the final Wire Request was sent to, and a body byte-equal to the decoded stream's concatenated chunks.

**Validates: Requirements 1.4, 1.6, 1.7, 1.8, 1.9**

Property 4: Serializable shapes

For every Transport Request accepted by the type and every Transport Response the engine produces, a structural walk finds only strings, numbers, `Uint8Array`s, arrays and plain objects, and `structuredClone` of the value is deeply equal to the value.

**Validates: Requirements 1.5**

Property 5: Header passthrough

For every valid Transport Request with an arbitrary Header List, the header fields the stub runtime `fetch` receives for the first Wire Request equal that Header List in order, and the Fetch Driver adds no field of its own to the init object.

**Validates: Requirements 1.10**

Property 6: Malformed requests never reach the wire

For every Transport Request whose URL is not an absolute `http`/`https` URL, or whose URL carries a username or password, or any of whose header names or values contains CR, LF or NUL, or whose method is `GET` or `HEAD` with a body, the Exchange rejects with a `TransportFailureError` of kind `invalid-request` whose `reason` identifies the defect, whose `headerName` equals the offending name in the header case, and the Wire Driver receives 0 Wire Requests.

**Validates: Requirements 2.1, 2.2, 2.3, 2.4**

Property 7: Cleartext only to a Loopback Host

For every `http` Request URL, the Exchange sends a Wire Request if and only if its parsed host is `localhost`, an IPv4 address in 127.0.0.0/8 or `[::1]`, and otherwise rejects with kind `insecure-scheme` and 0 Wire Requests.

**Validates: Requirements 8.1**

Property 8: Failure Kind determines Delivery Status

For every `TransportFailureError` any code path of the package constructs, `kind` is exactly one member of the eleven Failure Kinds, `delivery` is `not-delivered` if and only if `kind` is one of `invalid-request`, `insecure-scheme`, `dns`, `connect` or `tls`, and both are own readable fields whose values equal those in `toJSON()`.

**Validates: Requirements 3.1, 3.2, 3.3, 3.6**

Property 9: Failures carry no request content

For every failing Exchange whose Request URL carries random query parameters, fragments and header values drawn from a secret-marker alphabet, the failure's `message` equals the text rendered from its kind, method, Origin and path alone, neither `message`, `JSON.stringify(failure)` nor `structuredClone(failure)` contains any marker, and `failure.cause` is the identical runtime error object.

**Validates: Requirements 3.4, 3.5**

Property 10: The timeout aborts the wire and names itself

For every Exchange Timeout `t` and every scripted Wire Driver or Transport Middleware latency `d > t` under a controllable clock, the Exchange Signal handed to the Wire Driver is aborted at `t`, and the Exchange rejects with kind `timeout`, whichever phase (middleware, headers or body) is in progress at `t`.

**Validates: Requirements 4.2, 4.3**

Property 11: Cancellation stops the wire

For every Cancellation Signal that fires at a random point before or during an Exchange, the Exchange rejects with kind `aborted`, the Wire Driver receives 0 Wire Requests when the signal fired before `send` was called, and the Exchange Signal is aborted within the same task when it fired during the Exchange.

**Validates: Requirements 4.4, 4.5, 4.6**

Property 12: No residue

For every Exchange outcome (response, each Failure Kind, a middleware throw, and a middleware that never settles), after `send` settles the Cancellation Signal has 0 listeners added by that Exchange and the fake clock has 0 pending timers created by it.

**Validates: Requirements 4.7**

Property 13: Unread remainder is cancelled

For every Exchange that fails after a Wire Response with a body arrived (by timeout, abort, `body-too-large`, `redirect-limit` or `redirect-unobservable`), and for every Redirect Hop, the body stream of that Wire Response is cancelled and pulled no further.

**Validates: Requirements 4.8, 7.5**

Property 14: Fetch Driver call shape

For every Wire Request, the Fetch Driver invokes the captured global `fetch` exactly once, with `redirect: "manual"`, `credentials: "omit"` and the Exchange Signal, and with no other ambient option.

**Validates: Requirements 5.1, 5.4**

Property 15: Runtime errors are classified by the table

For every runtime rejection built from the mapping table's evidence (a code placed on the error, on its cause at depth 1–3, or on an `AggregateError` or its members, including unknown codes and cause-less `TypeError`s), `classifyFetchError` returns the table's Failure Kind for the first code found, `network` when none is listed, and `tls` for every certificate-verification code.

**Validates: Requirements 5.5, 5.6, 5.7, 8.3**

Property 16: Origin Confinement

For every scripted Exchange whose Wire Responses contain redirects with random `location` values (relative, absolute, other scheme, other port, other host, userinfo-bearing), every Wire Request the Wire Driver receives has the Origin of the received Request URL, and a Cross-Origin Redirect is produced as the Transport Response with its own status.

**Validates: Requirements 6.1, 6.5**

Property 17: Same-origin redirects are followed up to the limit

For every chain of `k` Same-Origin Redirects and every Redirect Hop Limit `h`, the Exchange follows exactly `min(k, h)` Redirect Hops, produces the chain's final response when `k ≤ h`, rejects with `redirect-limit` when `k > h`, and produces a Redirect Response lacking a `location` field, or carrying an unparseable one, as the Transport Response at any position in the chain.

**Validates: Requirements 6.3, 6.4, 6.6**

Property 18: Redirect method and body rewriting

For every followed Same-Origin Redirect status in {301, 302, 303, 307, 308} and every previous method and body, the Redirect Hop's method and body are `GET` and none for 303 unless the method is `HEAD`, `GET` and none for 301 or 302 after `POST`, and the previous method and body unchanged in every other combination.

**Validates: Requirements 6.7, 6.8, 6.9**

Property 19: Redirect Hop headers

For every followed Redirect Hop and every previous Header List, the hop's Header List equals the previous one in order, minus the five `content-*` fields named in 6.10 (in any case) exactly when the hop has no body.

**Validates: Requirements 6.10, 6.11**

Property 20: An unobservable redirect fails closed

For every Wire Response whose redirect target is withheld, at any hop position and with any status, the Exchange rejects with kind `redirect-unobservable` and sends no further Wire Request.

**Validates: Requirements 6.12**

Property 21: The body is bounded

For every effective Response Body Limit `L` (Driver-declared, or overridden by the Transport Request in either direction), every body length `n`, chunking, and presence or absence of a `content-length` value `c`, the Exchange produces a response if and only if `n ≤ L` and `c` is absent or `c ≤ L`, fails `body-too-large` otherwise, reads 0 chunks when `c > L`, and never holds more than `L` body bytes.

**Validates: Requirements 7.2, 7.3, 7.4**

Property 22: Middleware runs in order, once per Exchange

For every list of 0–8 recording Transport Middleware and every redirect chain within the limit, each middleware's before-Next step runs exactly once per Exchange, in declaration order, and before the first Wire Request.

**Validates: Requirements 9.1, 9.2**

Property 23: A second Next sends nothing

For every Transport Middleware that calls Next a second time (immediately, after the first settles, or after a delay) within one Exchange, the Wire Driver's Wire Request count equals the count from the first call alone.

**Validates: Requirements 9.3**

Property 24: Middleware cannot escape the wire rules

For every Transport Middleware that rewrites the Transport Request before Next, if the rewritten Request URL's Origin differs from the received one the Exchange rejects with `MiddlewareOriginChangeError` and 0 Wire Requests, and otherwise the Exchange's outcome equals the outcome of sending the rewritten request with no middleware.

**Validates: Requirements 9.4, 9.7**

Property 25: Middleware outcomes pass through untouched

For every value a Transport Middleware throws (primitives, `Error`s, frozen objects, `TransportFailureError`s) and every Transport Response it returns without calling Next, the Exchange rejects with the identical value, or fulfils with the identical response object and 0 Wire Requests.

**Validates: Requirements 9.5, 9.6**

Property 26: Diagnostic sequence

For every Exchange with a Diagnostic Callback and `k` followed Redirect Hops, the callback receives exactly `k + 2` events: one `exchange-start` first, `k` `redirect-hop` events with `hops` 1..k in order, and one `exchange-end` last.

**Validates: Requirements 12.1**

Property 27: Diagnostic content is allow-listed and absent without a callback

For every Exchange whose request carries secret-marker query values, header values and bodies, each event's own keys are exactly the eight fields in 12.2 and no event value contains a marker, and for every Exchange without a callback the event constructor is called 0 times.

**Validates: Requirements 12.2, 12.3**

Property 28: A throwing callback changes nothing

For every Exchange script, the outcome with a Diagnostic Callback that throws on any subset of events is equal (same status, headers, body and URL, or same kind and delivery) to the outcome with no callback.

**Validates: Requirements 12.4**

### Requirement coverage

| Requirement | Criterion | Classification          | Covered by                                                   |
| ----------- | --------- | ----------------------- | ------------------------------------------------------------ |
| 1           | 1.1       | Universal               | Property 1                                                   |
| 1           | 1.2       | Universal               | Property 2                                                   |
| 1           | 1.3       | Universal               | Property 2                                                   |
| 1           | 1.4       | Universal               | Property 3                                                   |
| 1           | 1.5       | Universal               | Property 4                                                   |
| 1           | 1.6       | Universal               | Property 3                                                   |
| 1           | 1.7       | Universal               | Property 3                                                   |
| 1           | 1.8       | Universal               | Property 3                                                   |
| 1           | 1.9       | Universal               | Property 3                                                   |
| 1           | 1.10      | Universal               | Property 5                                                   |
| 2           | 2.1       | Universal               | Property 6                                                   |
| 2           | 2.2       | Universal               | Property 6                                                   |
| 2           | 2.3       | Universal               | Property 6                                                   |
| 2           | 2.4       | Universal               | Property 6                                                   |
| 3           | 3.1       | Universal               | Property 8                                                   |
| 3           | 3.2       | Universal               | Property 8                                                   |
| 3           | 3.3       | Universal               | Property 8                                                   |
| 3           | 3.4       | Universal               | Property 9                                                   |
| 3           | 3.5       | Universal               | Property 9                                                   |
| 3           | 3.6       | Universal               | Property 8                                                   |
| 4           | 4.1       | Example                 | Testing Strategy, case `default-exchange-timeout-30s`        |
| 4           | 4.2       | Universal               | Property 10                                                  |
| 4           | 4.3       | Universal               | Property 10                                                  |
| 4           | 4.4       | Universal               | Property 11                                                  |
| 4           | 4.5       | Universal               | Property 11                                                  |
| 4           | 4.6       | Universal               | Property 11                                                  |
| 4           | 4.7       | Universal               | Property 12                                                  |
| 4           | 4.8       | Universal               | Property 13                                                  |
| 5           | 5.1       | Universal               | Property 14                                                  |
| 5           | 5.2       | Example                 | Testing Strategy, case `fetch-driver-web-standards-only`     |
| 5           | 5.3       | Example                 | Testing Strategy, case `fetch-unavailable-at-creation`       |
| 5           | 5.4       | Universal               | Property 14                                                  |
| 5           | 5.5       | Universal               | Property 15                                                  |
| 5           | 5.6       | Universal               | Property 15                                                  |
| 5           | 5.7       | Universal               | Property 15                                                  |
| 6           | 6.1       | Universal               | Property 16                                                  |
| 6           | 6.2       | Example                 | Testing Strategy, case `default-redirect-limit-5`            |
| 6           | 6.3       | Universal               | Property 17                                                  |
| 6           | 6.4       | Universal               | Property 17                                                  |
| 6           | 6.5       | Universal               | Property 16                                                  |
| 6           | 6.6       | Universal               | Property 17                                                  |
| 6           | 6.7       | Universal               | Property 18                                                  |
| 6           | 6.8       | Universal               | Property 18                                                  |
| 6           | 6.9       | Universal               | Property 18                                                  |
| 6           | 6.10      | Universal               | Property 19                                                  |
| 6           | 6.11      | Universal               | Property 19                                                  |
| 6           | 6.12      | Universal               | Property 20                                                  |
| 7           | 7.1       | Example                 | Testing Strategy, case `default-response-body-limit-10mib`   |
| 7           | 7.2       | Universal               | Property 21                                                  |
| 7           | 7.3       | Universal               | Property 21                                                  |
| 7           | 7.4       | Universal               | Property 21                                                  |
| 7           | 7.5       | Universal               | Property 13                                                  |
| 8           | 8.1       | Universal               | Property 7                                                   |
| 8           | 8.2       | Withdrawn — Amendment 1 | none (no Property, no test)                                  |
| 8           | 8.3       | Universal               | Property 15                                                  |
| 8           | 8.4       | Example                 | Testing Strategy, case `no-tls-weakening-option`             |
| 9           | 9.1       | Universal               | Property 22                                                  |
| 9           | 9.2       | Universal               | Property 22                                                  |
| 9           | 9.3       | Universal               | Property 23                                                  |
| 9           | 9.4       | Universal               | Property 24                                                  |
| 9           | 9.5       | Universal               | Property 25                                                  |
| 9           | 9.6       | Universal               | Property 25                                                  |
| 9           | 9.7       | Universal               | Property 24                                                  |
| 10          | 10.1      | Example                 | Testing Strategy, case `keyed-definition-published`          |
| 10          | 10.2      | Example                 | Testing Strategy, case `fetch-key-registered`                |
| 10          | 10.3      | Example                 | Testing Strategy, case `default-key-is-fetch`                |
| 10          | 10.4      | Example                 | Testing Strategy, case `override-token-with-fake`            |
| 10          | 10.5      | Example                 | Testing Strategy, case `contributed-driver-resolvable`       |
| 10          | 10.6      | Example                 | Testing Strategy, case `middleware-applies-to-every-driver`  |
| 11          | 11.1      | Example                 | Testing Strategy, case `conformance-covers-criteria`         |
| 11          | 11.2      | Example                 | Testing Strategy, case `conformance-passes-fetch-node24`     |
| 11          | 11.3      | Example                 | Testing Strategy, case `conformance-loopback-only`           |
| 11          | 11.4      | Example                 | Testing Strategy, case `conformance-names-failing-criterion` |
| 11          | 11.5      | Example                 | Testing Strategy, case `conformance-6-12-not-applicable`     |
| 12          | 12.1      | Universal               | Property 26                                                  |
| 12          | 12.2      | Universal               | Property 27                                                  |
| 12          | 12.3      | Universal               | Property 27                                                  |
| 12          | 12.4      | Universal               | Property 28                                                  |
| 13          | 13.1      | Example                 | Testing Strategy, case `adr-precondition`                    |
| 13          | 13.2      | Example                 | Testing Strategy, case `seven-scripts`                       |
| 13          | 13.3      | Example                 | Testing Strategy, case `catalog-dev-dependencies`            |
| 13          | 13.4      | Example                 | Testing Strategy, case `zero-external-runtime-dependencies`  |
| 13          | 13.5      | Example                 | Testing Strategy, case `tier-lib-tag`                        |
| 13          | 13.6      | Example                 | Testing Strategy, case `test-placement`                      |
| 13          | 13.7      | Example                 | Testing Strategy, case `root-imports-no-runtime-builtin`     |
| 13          | 13.8      | Example                 | Testing Strategy, case `no-product-literal`                  |
| 13          | 13.9      | Example                 | Testing Strategy, case `body-type-is-bytes-or-text`          |
| 14          | 14.1      | Example                 | Testing Strategy, case `overhead-1ms-p95`                    |
| 14          | 14.2      | Example                 | Testing Strategy, case `memory-bound-100mib-over`            |
| 15          | 15.1      | Example                 | Testing Strategy, case `suite-network-disabled`              |
| 15          | 15.2      | Example                 | Testing Strategy, case `suite-no-credentials`                |
| 15          | 15.3      | Example                 | Testing Strategy, case `verify-green`                        |
| 15          | 15.4      | Example                 | Testing Strategy, case `rejection-criteria-tested`           |
| 15          | 15.5      | Example                 | Testing Strategy, case `timing-determinism-20-runs`          |

## Error Handling

The package raises its own errors for three things: wire facts (`TransportFailureError`), a
middleware contract violation, and misconfiguration. Everything a Transport Middleware throws
passes through by reference. Nothing is retried, and nothing is logged except through the
Diagnostic Callback.

### Error hierarchy

```mermaid
graph TD
    E[Error] --> BASE["HttpError (abstract)<br/>code: STACKRA_HTTP_*"]
    BASE --> TF["TransportFailureError<br/>STACKRA_HTTP_TRANSPORT_FAILURE<br/>kind, delivery"]
    BASE --> MOC["MiddlewareOriginChangeError<br/>STACKRA_HTTP_MIDDLEWARE_ORIGIN_CHANGE"]
    BASE --> FU["FetchUnavailableError<br/>STACKRA_HTTP_FETCH_UNAVAILABLE"]
    BASE --> ITO["InvalidTransportOptionError<br/>STACKRA_HTTP_INVALID_OPTION"]
    TF -.->|"kind discriminates"| K["invalid-request, insecure-scheme, dns, connect, tls, network, timeout, aborted, body-too-large, redirect-limit, redirect-unobservable"]
```

```typescript
/** The closed set of codes this package raises. */
export type HttpErrorCode =
  | "STACKRA_HTTP_TRANSPORT_FAILURE"
  | "STACKRA_HTTP_MIDDLEWARE_ORIGIN_CHANGE"
  | "STACKRA_HTTP_FETCH_UNAVAILABLE"
  | "STACKRA_HTTP_INVALID_OPTION";

/** Base of every error this package raises. Branch on `code`, and for failures on `kind`. */
export abstract class HttpError extends Error {
  abstract readonly code: HttpErrorCode;
  protected constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** The JSON form of a Transport Failure. It holds no cause, no query, no header value and no body (3.5). */
export interface SerializedTransportFailure {
  readonly name: "TransportFailureError";
  readonly code: "STACKRA_HTTP_TRANSPORT_FAILURE";
  readonly kind: FailureKind;
  readonly delivery: DeliveryStatus;
  readonly method: string;
  readonly origin: string | null;
  readonly path: string | null;
  readonly reason: InvalidRequestReason | undefined;
  readonly headerName: string | undefined;
  readonly message: string;
}

/**
 * An Exchange produced no Transport Response.
 *
 * @remarks
 * - `message` is exactly `` `${kind}: ${method} ${origin}${path}` ``. When the URL did not
 *   parse, it is `` `${kind}: ${method} (unparseable URL)` `` (3.4).
 * - `cause` is the runtime's original error. It is held in a module-private `WeakMap` behind a
 *   prototype getter, so it is not an own property and neither `JSON.stringify`, `toJSON` nor
 *   `structuredClone` carries it (3.5).
 * - `delivery` is always `deliveryStatusOf(kind)` (3.2, 3.3).
 */
export class TransportFailureError extends HttpError {
  readonly code = "STACKRA_HTTP_TRANSPORT_FAILURE" as const;
  readonly kind: FailureKind;
  readonly delivery: DeliveryStatus;
  readonly method: string;
  readonly origin: string | null;
  readonly path: string | null;
  readonly reason: InvalidRequestReason | undefined;
  readonly headerName: string | undefined;
  /** The runtime's original error, or `undefined`. A prototype accessor, not an own property. */
  declare readonly cause: unknown;
  constructor(init: {
    kind: FailureKind;
    method: string;
    url: URL | null;
    reason?: InvalidRequestReason;
    headerName?: string;
    cause?: unknown;
  });
  toJSON(): SerializedTransportFailure;
}

/** `invalid-request`, `insecure-scheme`, `dns`, `connect` and `tls` → `not-delivered`; the rest → `possibly-delivered`. */
export function deliveryStatusOf(kind: FailureKind): DeliveryStatus;

/** True for a Transport Failure from any copy of this package (checks `code`, not `instanceof`). */
export function isTransportFailure(value: unknown): value is TransportFailureError;

/** A Transport Middleware passed Next a request for another Origin (9.4). Carries no path, query or header. */
export class MiddlewareOriginChangeError extends HttpError {
  readonly code = "STACKRA_HTTP_MIDDLEWARE_ORIGIN_CHANGE" as const;
  constructor(readonly expectedOrigin: string, readonly receivedOrigin: string);
}

/** The runtime has no global `fetch` (5.3). The message names `fetch`. */
export class FetchUnavailableError extends HttpError {
  readonly code = "STACKRA_HTTP_FETCH_UNAVAILABLE" as const;
}

/** A Transport Limit or option is out of range. It names the option, never its value's context. */
export class InvalidTransportOptionError extends HttpError {
  readonly code = "STACKRA_HTTP_INVALID_OPTION" as const;
  constructor(readonly option: keyof TransportLimits | "wire", readonly received: string);
}
```

Each class lives in its own `*.error.ts` file (ADR-0010).

| Failure                                            | Detection                             | Response                                 | Caller sees                               | Retryable (the connector's decision, 031 Amendment 2)      |
| -------------------------------------------------- | ------------------------------------- | ---------------------------------------- | ----------------------------------------- | ---------------------------------------------------------- |
| Cancellation Signal already fired                  | `signal.aborted` at entry             | reject; 0 Wire Requests; no scope opened | `TransportFailureError` `aborted`         | No (the caller cancelled)                                  |
| Malformed request                                  | `validateTransportRequest`            | reject before any Wire Request           | `invalid-request`, `reason`, `headerName` | No                                                         |
| `http` to a non-loopback host                      | `validateTransportRequest`            | reject before any Wire Request           | `insecure-scheme`                         | No                                                         |
| Middleware changed the Origin                      | the Wire Loop's first statement       | reject before any Wire Request           | `MiddlewareOriginChangeError`             | No (programming error)                                     |
| Middleware throws, or short-circuits               | spec 032 propagation                  | pass through by reference                | the identical value or response           | Caller's policy                                            |
| Resolution, connection or certificate failure      | `classifyFetchError`                  | reject; no further Wire Request          | `dns`, `connect`, `tls`                   | `dns` and `connect` yes (if idempotent or keyed); `tls` no |
| Other network error                                | `classifyFetchError` fallback         | reject; no further Wire Request          | `network`                                 | Yes, only if idempotent or keyed                           |
| Exchange Timeout                                   | the scope's timer                     | abort the Exchange Signal; settle now    | `timeout`                                 | Yes, only if idempotent or keyed                           |
| Cancellation during the Exchange                   | the scope's `abort` listener          | abort the Exchange Signal; settle now    | `aborted`                                 | No                                                         |
| `content-length` or body over the limit            | `readBoundedBody`                     | cancel the body; reject                  | `body-too-large`                          | No                                                         |
| Too many same-origin redirects                     | `planRedirectHop` → `fail-limit`      | cancel the body; reject                  | `redirect-limit`                          | No                                                         |
| Browser hid the redirect target                    | `redirectTarget === "withheld"`       | reject                                   | `redirect-unobservable`                   | No                                                         |
| Cross-origin, `location`-less or userinfo redirect | `planRedirectHop` → `return-response` | read the body under the limit; resolve   | a 3xx `TransportResponse`                 | Caller's status policy                                     |
| No global `fetch`                                  | `createFetchWireDriver`               | throw at creation (Host construction)    | `FetchUnavailableError`                   | No                                                         |
| Bad limit                                          | `resolveLimits`                       | throw at creation (Host construction)    | `InvalidTransportOptionError`             | No                                                         |
| Diagnostic Callback throws                         | `safeEmit`                            | swallow                                  | the unchanged outcome                     | n/a                                                        |

**Partial-failure ordering:** an Exchange has two side effects, the Wire Requests and the body
reads. The engine orders its steps so that any prefix is safe:

1. The pre-fired check and URL parse come before any resource is created.
2. The scope is opened before the pipeline starts, and it is closed in the `finally` of every
   outcome. So a timer or a listener cannot outlive the Exchange (4.7).
3. The origin check and validation come before the first Wire Request.
4. Each Redirect Hop is decided on a Wire Response whose body is cancelled before the hop is
   sent. A failed hop decision sends nothing.
5. A Wire Request's rejection ends the loop. There is no path back into `wire.send` (1.3).
6. The Delivery Status reports the only fact the caller needs to reconcile: whether the server
   may have acted.

There is no distributed state and nothing to reconcile inside the package.

## Testing Strategy

The tests use Vitest (`catalog:quality`) and fast-check (`catalog:quality`), with
`PROPERTY_RUNS = 200` per property. Test names carry a `[x.y]` criterion tag, and
`coverage-index.test.ts` reads those tags to prove 15.4. The levels are:

- **Unit and property tests** of the pure helpers: `planRedirectHop`, `validateTransportRequest`,
  `isLoopbackHost`, `readBoundedBody`, `classifyFetchError` and `deliveryStatusOf`.
- **Engine property tests** against `scripted-wire-driver.ts`. It is a Wire Driver that replays a
  generated script of Wire Responses and rejections, records every Wire Request, and serves body
  streams built from generated chunks with a pull counter. They run under
  `vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })`. There are no sockets,
  so they are deterministic (15.5).
- **Fetch Driver tests.** Unit tests stub `globalThis.fetch` with `vi.stubGlobal` before
  `createFetchWireDriver()`. Loopback integration tests run through the Driver Conformance Suite.
- **Conformance tests.** `fetch-conformance.test.ts` calls `registerDriverConformance` for the
  Fetch Driver composed by `createHttpTransport` (11.2). `mutant-drivers.test.ts` runs
  `runDriverConformance` against deliberately broken Wire Drivers (11.4).
- **Network guard (15.1).** `src/__tests__/setup/network-guard.ts` is a Vitest `setupFiles`
  entry. It wraps `net.Socket.prototype.connect` to throw for any address outside 127.0.0.0/8
  and `::1`, and `dns.lookup` and `dns.promises.lookup` to refuse any name other than `localhost`
  and `*.invalid`. A test that reaches the internet fails with "network guard", not a timeout.

### Property-based tests

| Property    | Generator / domain                                                                                                                                                                                                                    | Assertion                                                                                                                                                           |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Property 1  | `arbExchangeScript`: requests (valid and invalid) × Wire Driver scripts (response, redirect chain, each wire failure kind) × abort time (none, before, random) × middleware (0–3, incl. throwing)                                     | settle count via `then`/`catch` spies is exactly 1; the fulfilled value has exactly the keys `status, headers, body, url`                                           |
| Property 2  | redirect chains of length 0–10 × `maxRedirects` 0–7 × a rejection injected at a random position                                                                                                                                       | `wire.calls.length ≤ 1 + h`; every call after the first follows a same-origin 3xx; no call after a rejection                                                        |
| Property 3  | status 200–599 × header multisets (mixed-case names, 0–4 `set-cookie`) through `to-wire-response` and the engine × chunked bodies                                                                                                     | status equal; the `set-cookie` entry count equals the input count; names lower-case; `url` equals the last call's URL; bytes equal the concatenation                |
| Property 4  | all generated requests and produced responses                                                                                                                                                                                         | the structural walk allows only the listed types; `structuredClone` round-trip is deep-equal                                                                        |
| Property 5  | random valid Header Lists (0–20 entries, repeated names, mixed case) through the Fetch Driver with a stub `fetch`                                                                                                                     | `init.headers` deep-equals the input pairs in order; `init` keys ⊆ {method, headers, body, redirect, credentials, signal}                                           |
| Property 6  | mutations of valid requests: `fc.webUrl` minus the scheme, relative URLs, `ftp:`/`file:`/`data:`, injected userinfo, CR/LF/NUL at random positions in names and values, `GET`/`HEAD` in random case with a random body including `""` | kind `invalid-request`, `reason` matches the mutation, `headerName` equals the mutated name, `wire.calls.length === 0`                                              |
| Property 7  | `http` URLs over hosts: `localhost`, random 127.x.y.z (in dotted, short and hex forms), `[::1]` and its long form, `localhost.`, `127.example.test`, random public IPv4 and IPv6, `fc.domain()`                                       | a Wire Request is sent iff the normalised host is loopback; otherwise `insecure-scheme` with 0 calls                                                                |
| Property 8  | every Failure Kind × every constructor path (engine, Fetch Driver, `new TransportFailureError`)                                                                                                                                       | `kind ∈` the set; `delivery === deliveryStatusOf(kind)` by the table; `toJSON()` echoes both                                                                        |
| Property 9  | URLs with query, fragment and userinfo, and header values containing a random 24-character marker; causes whose messages contain the marker                                                                                           | `message === render(kind, method, origin, path)`; the marker is absent from `message`, `JSON.stringify`, and a JSON dump of `structuredClone`; `cause` is identical |
| Property 10 | `timeoutMs` 1–60,000 × a stall point (middleware, wire headers, body chunk k) × stall > timeout, under fake timers                                                                                                                    | after `advanceTimersByTime(t)` the Wire Driver's signal is aborted and the rejection is kind `timeout`                                                              |
| Property 11 | abort time ∈ {before `send`, random fake-clock offsets during each phase} × abort reason (none, primitive, `Error`)                                                                                                                   | kind `aborted`; 0 calls when fired before `send`; `wire` signal aborted in the same microtask checkpoint                                                            |
| Property 12 | every outcome class from Property 1's generator, incl. a never-settling middleware                                                                                                                                                    | `countingSignal.added === countingSignal.removed`; `vi.getTimerCount()` equals its value before `send`                                                              |
| Property 13 | failures injected after headers (abort, timeout, over-limit chunk, redirect-limit, withheld) × every followed hop                                                                                                                     | the scripted stream's `cancel` spy is called and its pull count stops                                                                                               |
| Property 14 | random Wire Requests through the Fetch Driver with a stub `fetch`                                                                                                                                                                     | exactly 1 stub call per Wire Request; `init.redirect === "manual"`, `init.credentials === "omit"`, `init.signal` is the Exchange Signal                             |
| Property 15 | `arbRuntimeError`: `TypeError` with `cause` chains 0–3 deep, `AggregateError` with 1–3 members, codes from every table row plus `fc.string()` unknown codes, cause-less `TypeError`                                                   | `classifyFetchError` equals a reference implementation of the table, and every certificate code yields `tls`                                                        |
| Property 16 | redirect scripts whose `location` is drawn from: relative path, same Origin absolute, other port, other scheme, other host, userinfo-bearing same host                                                                                | every recorded call's URL Origin equals the received Origin; a cross-origin 3xx is returned with its status                                                         |
| Property 17 | `k` 0–10 same-origin hops × `h` 0–7 × a `location`-less or unparseable 3xx inserted at a random position                                                                                                                              | hops followed equal `min(k, h)`; the outcome is the final response, `redirect-limit`, or the `location`-less 3xx, per the reference model                           |
| Property 18 | status × previous method (random case, including `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE`) × body (none, text, bytes)                                                                                                                 | the hop method and body equal the Fetch-Standard reference table                                                                                                    |
| Property 19 | previous Header Lists with random `content-*` fields in random case interleaved with other fields                                                                                                                                     | an order-preserving filter reference equals the hop's list                                                                                                          |
| Property 20 | scripts with a withheld response at a random hop and a random status                                                                                                                                                                  | kind `redirect-unobservable`; no call after it                                                                                                                      |
| Property 21 | `L` 0–256 KiB (Driver or request, request above and below the Driver's) × `n` 0–512 KiB × chunk sizes 1–64 KiB × `content-length` absent, equal, understated or overstated                                                            | outcome iff rule; the pull count is 0 when `c > L`; the internal accumulator's peak is ≤ `L`                                                                        |
| Property 22 | 0–8 recording middleware × chains within the limit                                                                                                                                                                                    | the before-log equals `[0..m-1]` exactly once each, and precedes the first Wire Request                                                                             |
| Property 23 | a second Next called synchronously, after `await` of the first, or from a timer                                                                                                                                                       | the Wire Request count equals that of the single-call run with the same script                                                                                      |
| Property 24 | a middleware rewriting URL (same Origin with a new path, or another Origin), headers (incl. CR/LF injection), method, body and `maxResponseBytes`                                                                                     | another Origin gives `MiddlewareOriginChangeError` and 0 calls; otherwise the outcome equals a no-middleware run of the rewritten request                           |
| Property 25 | thrown values from `fc.anything()` plus `Error`s and `TransportFailureError`s; short-circuit responses                                                                                                                                | rejection `toBe` the thrown value; the fulfilled value `toBe` the returned response; 0 calls                                                                        |
| Property 26 | scripts with `k` 0–7 hops and any outcome                                                                                                                                                                                             | the event kinds equal `start, hop×k, end`; `hops` fields are `1..k`                                                                                                 |
| Property 27 | requests with markers in query, headers and body; runs with and without a callback                                                                                                                                                    | `Object.keys(event)` equals the eight names; no marker in `JSON.stringify(events)`; the mocked `diagnosticEvent` call count is 0 without a callback                 |
| Property 28 | the same script run twice, once with a callback throwing on a random subset of events and once with none                                                                                                                              | the outcomes are deep-equal (response fields, or kind and delivery)                                                                                                 |

### Example-level test cases

| Case                                  | Derived from     | Setup                                                                                                                                                       | Expected                                                                                                                                                   |
| ------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `default-exchange-timeout-30s`        | Requirement 4.1  | `createHttpTransport({ wire })` with no limits; a scripted wire that stalls; fake timers                                                                    | `limits.timeoutMs === 30000`; no failure at 29,999 ms; `timeout` at 30,000 ms                                                                              |
| `fetch-driver-web-standards-only`     | Requirement 5.2  | parse `src/fetch/*.ts` (excluding tests) for imports and global identifiers                                                                                 | no import other than `../core/**`; globals ⊆ {fetch, Headers, Response, URL, ReadableStream, TextEncoder, AbortSignal, AggregateError}                     |
| `fetch-unavailable-at-creation`       | Requirement 5.3  | `vi.stubGlobal("fetch", undefined)`                                                                                                                         | `createFetchWireDriver()` throws `FetchUnavailableError`, message contains `fetch`                                                                         |
| `default-redirect-limit-5`            | Requirement 6.2  | no limits; loopback chain of 5 then 6 same-origin 302s                                                                                                      | 5 hops: final 200; 6 hops: `redirect-limit` after 6 Wire Requests                                                                                          |
| `default-response-body-limit-10mib`   | Requirement 7.1  | no limits; bodies of 10,485,760 and 10,485,761 bytes, no `content-length`                                                                                   | a response of 10,485,760 bytes; `body-too-large` for the other                                                                                             |
| `no-tls-weakening-option`             | Requirement 8.4  | type test over `HttpTransportOptions`, `TransportLimits`, `TransportDriverConfig`; key scan of `DEFAULT_TRANSPORT_LIMITS`                                   | no option key names TLS verification, a CA, a certificate, `rejectUnauthorized` or an insecure mode; `@ts-expect-error` on `{ rejectUnauthorized: false }` |
| `keyed-definition-published`          | Requirement 10.1 | phase 2 `httpTransportProvider.structure`                                                                                                                   | `kind === "keyed"`, `keyed.role === "table"`, token `"HttpTransport"`                                                                                      |
| `fetch-key-registered`                | Requirement 10.2 | the same                                                                                                                                                    | `keyed.entries.fetch.driver === "FetchHttpTransport"`                                                                                                      |
| `default-key-is-fetch`                | Requirement 10.3 | the same, plus `resolveKeyed(resolver, httpTransportProvider)`                                                                                              | `keyed.defaultKey === "fetch"`; the resolved instance's `driver === "fetch"`                                                                               |
| `override-token-with-fake`            | Requirement 10.4 | a module lists `httpTransportProviders`; a test module overrides `HTTP_TRANSPORT` with a recording fake; run in phase 1 and phase 2                         | `resolve(HTTP_TRANSPORT)` is the fake; a `send` through the injected token reaches the fake; the stub `fetch` is called 0 times                            |
| `contributed-driver-resolvable`       | Requirement 10.5 | `contributeKeys(httpTransportProvider, { mine: { driver: defineTransportDriver(MY, () => scriptedWire) } })`                                                | `resolveKeyed(…, "mine")` returns a transport whose Wire Requests reach `scriptedWire`                                                                     |
| `middleware-applies-to-every-driver`  | Requirement 10.6 | a `TRANSPORT_MIDDLEWARE` provider adding `x-trace`; resolve the default provider (phase 1) and keys `fetch` and `mine` (phase 2)                            | each driver's recorded Wire Request carries `x-trace` exactly once                                                                                         |
| `conformance-covers-criteria`         | Requirement 11.1 | read `all-checks.ts`                                                                                                                                        | the criterion set equals 1.2–1.10, 2.1–2.4, 3.1–3.6, 4.1–4.8, 6.1–6.12, 7.1–7.5, 8.1, 8.3                                                                  |
| `conformance-passes-fetch-node24`     | Requirement 11.2 | `registerDriverConformance` with the Fetch Driver under Node 24.21                                                                                          | 45 checks `pass`, and 6.12 `not-applicable`                                                                                                                |
| `conformance-loopback-only`           | Requirement 11.3 | run the suite with the network guard counting every socket's remote address                                                                                 | every address is in 127.0.0.0/8; the guard throws 0 times                                                                                                  |
| `conformance-names-failing-criterion` | Requirement 11.4 | mutants: one follows redirects itself, one ignores the signal, one drops `set-cookie` duplicates, one skips body cancellation                               | each report has `fail` on the mutated criterion (6.1, 4.5, 1.6, 7.5) with that criterion string                                                            |
| `conformance-6-12-not-applicable`     | Requirement 11.5 | the Fetch Driver on Node                                                                                                                                    | the 6.12 result is `not-applicable`; with a stub wire returning `withheld`, it is `pass`                                                                   |
| `adr-precondition`                    | Requirement 13.1 | read `apps/academorix/docs/src/adr/0053-connector-joins-the-os-family.md`                                                                                              | `Status: Accepted`; it contains the http row, the split table and Decision 5                                                                               |
| `seven-scripts`                       | Requirement 13.2 | read `package.json`                                                                                                                                         | the seven script names are present                                                                                                                         |
| `catalog-dev-dependencies`            | Requirement 13.3 | read `package.json`                                                                                                                                         | every external `devDependencies` value starts with `catalog:`                                                                                              |
| `zero-external-runtime-dependencies`  | Requirement 13.4 | read `package.json`                                                                                                                                         | every `dependencies` value is `workspace:*`                                                                                                                |
| `tier-lib-tag`                        | Requirement 13.5 | read `turbo.jsonc`                                                                                                                                          | `tags` includes `tier:lib`                                                                                                                                 |
| `test-placement`                      | Requirement 13.6 | glob `**/*.test.ts` and `**/*.test-d.ts`                                                                                                                    | every match has a `__tests__` parent directory                                                                                                             |
| `root-imports-no-runtime-builtin`     | Requirement 13.7 | walk the import graph from `src/index.ts`                                                                                                                   | no `node:*`, `bun:*` or `cloudflare:*` specifier; the report names any offending file                                                                      |
| `no-product-literal`                  | Requirement 13.8 | scan `src/**` except `__tests__` for product names, hostnames and credential shapes (the gitleaks rules)                                                    | only loopback and RFC 2606/6761 names (`example.com`, `*.test`, `*.invalid`) appear; offenders named                                                       |
| `body-type-is-bytes-or-text`          | Requirement 13.9 | `port.types.test-d.ts`                                                                                                                                      | `@ts-expect-error` on `body: new Blob()`, `{}`, `ReadableStream`, `FormData`, `42`; accepts `Uint8Array` and `string`                                      |
| `overhead-1ms-p95`                    | Requirement 14.1 | stub `fetch` resolving `new Response(new Uint8Array(1024))`; 1,000 warm-up + 10,000 paired samples of the engine against the bare stub plus `arrayBuffer()` | p95 of (engine − bare) ≤ 1 ms                                                                                                                              |
| `memory-bound-100mib-over`            | Requirement 14.2 | a pull-based stream of 64 KiB chunks totalling `L + 104,857,600` for `L` = 10 MiB                                                                           | `body-too-large`; bytes pulled ≤ `L` + 64 KiB; the accumulator's peak ≤ `L`                                                                                |
| `suite-network-disabled`              | Requirement 15.1 | the whole suite with `network-guard.ts` active                                                                                                              | green; the guard's refusal counter is 0 outside the tests that expect it                                                                                   |
| `suite-no-credentials`                | Requirement 15.2 | inspect `process.env` for credential-shaped names; gitleaks over the member                                                                                 | no credential variable is read; gitleaks is clean; no file under `src/conformance/tls` holds a PEM                                                         |
| `verify-green`                        | Requirement 15.3 | CI `pnpm verify`                                                                                                                                            | `format:check`, `lint`, `typecheck`, `test`, `build` for `@stackra/http` all pass                                                                          |
| `rejection-criteria-tested`           | Requirement 15.4 | collect the `[x.y]` tags from test names                                                                                                                    | every rejection criterion in Req 2–9 (2.1–2.4, 4.2–4.4, 4.8, 5.3, 5.7, 6.4, 6.12, 7.3–7.5, 8.1, 8.3, 9.3, 9.4) has ≥ 1 tagged test                         |
| `timing-determinism-20-runs`          | Requirement 15.5 | the timeout and cancellation example set, run 20 times in a loop under fake timers                                                                          | 20 identical outcome records                                                                                                                               |
| `tls-self-signed-loopback`            | Requirement 8.3  | an HTTPS Loopback Test Server with the in-memory self-signed certificate                                                                                    | `tls`, `not-delivered`; the server receives 0 requests                                                                                                     |
| `refused-connection-loopback`         | Requirement 5.6  | `free-loopback-port` (bound, then closed)                                                                                                                   | `connect`, `not-delivered`                                                                                                                                 |
| `refused-localhost-aggregate`         | Requirement 5.6  | the same port via `localhost` (happy-eyeballs `AggregateError`)                                                                                             | `connect`                                                                                                                                                  |
| `dns-invalid-tld`                     | Requirement 5.5  | `https://no-such-host.invalid/`                                                                                                                             | `dns`, `not-delivered`                                                                                                                                     |
| `reset-after-send-is-network`         | Requirement 5.7  | a loopback server that destroys the socket after reading a `POST` body                                                                                      | `network`, `possibly-delivered`                                                                                                                            |
| `bad-port-is-network`                 | Requirement 5.7  | `http://127.0.0.1:1/`                                                                                                                                       | `network` (the Fetch Standard's bad port)                                                                                                                  |
| `gzip-decoded-bytes`                  | Requirement 1.9  | a loopback gzip response of 200,000 bytes                                                                                                                   | the body length is 200,000 and equals the source bytes                                                                                                     |
| `set-cookie-split-loopback`           | Requirement 1.6  | a loopback response with two `set-cookie`s and a repeated `x-dup`                                                                                           | two `set-cookie` entries; one `x-dup: "1, 2"`                                                                                                              |
| `redirect-303-head-keeps-head`        | Requirement 6.7  | `HEAD` → 303 same-origin                                                                                                                                    | the hop method is `HEAD`                                                                                                                                   |
| `redirect-301-put-keeps-method`       | Requirement 6.8  | `PUT` with a body → 301 same-origin                                                                                                                         | the hop is `PUT` with the same body (the Fetch-Standard boundary of 6.8)                                                                                   |
| `scheme-change-is-cross-origin`       | Requirement 6.5  | `http://127.0.0.1:p` → `location: https://127.0.0.1:p/`                                                                                                     | the 3xx is returned; 1 Wire Request                                                                                                                        |
| `unparseable-location-returned`       | Requirement 6.6  | 302 with `location: http://[::1`                                                                                                                            | the 302 is returned                                                                                                                                        |
| `redirect-userinfo-target-returned`   | Requirement 6.3  | 302 to `https://user:pw@same-origin/`                                                                                                                       | the 302 is returned; the userinfo is never sent (Open Question 3)                                                                                          |
| `content-length-over-limit-no-read`   | Requirement 7.3  | `content-length: 2048` with a limit of 1024; a stream with a pull counter                                                                                   | `body-too-large`; 0 pulls                                                                                                                                  |
| `aborted-precedes-invalid`            | Requirement 4.4  | an aborted signal with a malformed URL                                                                                                                      | `aborted`, not `invalid-request`                                                                                                                           |
| `middleware-second-next`              | Requirement 9.3  | a middleware that awaits Next twice                                                                                                                         | 1 Wire Request; the second Next rejects with `MultipleNextError`                                                                                           |
| `opaque-redirect-stub`                | Requirement 6.12 | stub `fetch` returning `{ type: "opaqueredirect", status: 0 }`                                                                                              | `redirect-unobservable`                                                                                                                                    |

That is 50 example-level cases: 33 bind an Example criterion and 17 anchor a Universal
criterion's real-runtime behaviour.

### Out of scope for automated testing

- **Browser and Cloudflare Workers runs of the Fetch Driver.** No browser runner or `workerd` is
  in the catalog. Browser behaviour (opaque redirect, 6.12) is covered by the stub case. The
  runtime table in the README records Workers as "expected, not verified" (Open Question 6).
- **Real public DNS and TLS peers.** These are excluded by 15.1. The mapping table is covered by
  Property 15 and the loopback examples.

## Open Questions

| #   | Question                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Blocking?                                                       | Assumed for now                                                                                                                                                                                                                                                                           | Resolved by                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| 1   | Criteria 10.1, 10.2, 10.3 and 10.5 need spec 013's `defineDriver`, `defineKeyed`, `contributeKeys` and `resolveKeyed` (0 of 48 tasks done). When will those land, relative to this member?                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | **Yes**, for 10.1, 10.2, 10.3, 10.5 and phase 2 of 10.6 only    | Phase 1 (`defineFactory`) ships with this member and meets 10.4, and 10.6 for the Fetch Driver. The four keyed cases are scheduled in the wave that completes 013. Spec 031 is unblocked by phase 1.                                                                                      | `delivery-orchestrator` (013 ordering)         |
| 2   | **Required edits to spec 031** (this design is authoritative for the shapes): (a) add `maxResponseBytes?: number` to `TransportRequest` (additive); (b) name the failure fields `kind` and `delivery`, `code: "STACKRA_HTTP_TRANSPORT_FAILURE"`, and branch with `isTransportFailure()`; (c) 031's attempt loop builds its per-attempt timeout into the signal it passes, so by 4.6 that timeout arrives as `aborted`, not `timeout`, and 031's Wait Planner would not retry it, contradicting 031 Property 11. 031 must record its own timeout when its timer fired and the failure is `aborted`, or rely on the Driver's `timeoutMs`; (d) widen `MockReply.transportFailure` from `"dns" \| "connect" \| "timeout"` to `FailureKind`, so `network` and the refusals are scriptable; (e) drop `packages/os/contracts/src/http/` and the connector `./fetch` subpath from 031's Components; (f) change 031's `HeaderList` comment "names lower-cased by the caller" to "request names any case; response names lower-cased by http"; (g) `MiddlewareOriginChangeError` and a rethrown spec 032 Next-misuse error can leave `send`; they are not Transport Failures, and 031 must not retry them. | **Yes**, for spec 031's next design revision; not for this spec | The shapes in this design. (c) is the only behavioural conflict.                                                                                                                                                                                                                          | spec 031 author                                |
| 3   | A Same-Origin Redirect whose target carries a username or password satisfies 6.3's trigger. But following it would either send the userinfo (the runtime refuses) or silently strip it, and failing it as `invalid-request` would mislabel an already-delivered request `not-delivered`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | No                                                              | Treated as not followable, and the Redirect Response is returned, like 6.5 and 6.6 (case `redirect-userinfo-target-returned`). A requirements amendment should add it to 6.6's list.                                                                                                      | `spec-new` author (requirements amendment)     |
| 4   | `optional()` exists in `packages/os/container/src/deferred/` but is not exported from `@stackra/container` (`src/index.ts` and `package.json` exports `.` and `./decorators`). The Driver Provider injects `TRANSPORT_MIDDLEWARE` and `HTTP_DIAGNOSTICS` optionally.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | No                                                              | The container re-exports `optional` and `forwardRef` from `.` (a one-line barrel change owned by the container). Otherwise, `./container` registers `defineValue(TRANSPORT_MIDDLEWARE, createPipeline([]))` injects it as required, and leaves the Diagnostic Callback absent.            | container owner / `package-steward`            |
| 5   | 7.3 compares the Response Body Limit with `content-length`, which counts **encoded** bytes, while the limit counts decoded bytes (Glossary). A gzip body whose encoded length exceeds the limit but whose decoded length fits is refused.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | No                                                              | The literal reading: refuse. This errs toward refusal and can only affect bodies within a few bytes of the limit, because decoding rarely shrinks data.                                                                                                                                   | `spec-new` author                              |
| 6   | Cloudflare Workers is documented to expose manual-redirect targets, but it is unverified here. Older `workerd` releases rejected some `RequestInit` fields (`credentials` among them) as "not implemented".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | No                                                              | No consumer runs on Workers. If `credentials` is rejected, the Exchange fails `network` with the `TypeError` as its cause, which is closed, not open. Verify when a Workers consumer is named, and add a `workerd` conformance run then.                                                  | `test-engineer` when a Workers consumer exists |
| 7   | The hand-written DER encoder for the in-memory test certificate is about 150 lines of security-adjacent code in a published subpath.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | No                                                              | Acceptable: it only needs to produce a certificate that the runtime **rejects**. A malformed encoding fails loudly at `https.createServer` or `X509Certificate` (`der.test.ts`). The fallback is the `openssl` CLI in `node:24-bookworm`, which was rejected for portability.             | `test-engineer`                                |
| 8   | 13.7 and 13.8 name the Workspace Quality Gate, but no workspace-level check scans for runtime built-ins in a root entry or for product, hostname or credential literals. Spec 032's Open Question 8 records the same gap.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | No                                                              | Member tests `import-boundary.test.ts` and `no-product-literal.test.ts` run under `pnpm verify`. Proposed: a `pnpm validate` literal scan over `packages/os/**/src` and an `.oxlintrc.jsonc` `no-restricted-imports` override for `packages/os/*/src/core/**` banning `node:*`.            | `package-steward`                              |
| 9   | Discovery assigns `package-steward` the entry points `.` and `./testing`. This design publishes `.`, `./fetch`, `./container` and `./conformance`, and no `./testing`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | No                                                              | `./conformance` names what ships (a suite, not a fake, per Assumption 10). `./fetch` keeps the root free of any `globalThis.fetch` reference.                                                                                                                                             | `package-steward`                              |
| 10  | 11.1's list says "8.1 through 8.3", which includes the withdrawn 8.2. Separately, 2.2 asks the failure to "name the header name" while 3.4 limits the message to the kind, method, Origin and path.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | No                                                              | The suite checks 8.1 and 8.3. The header name is carried in the `headerName` **field**, not the message, which satisfies both criteria. A requirements touch-up should say "8.1 and 8.3" and "a `headerName` field".                                                                      | `spec-new` author                              |
| 11  | `NODE_TLS_REJECT_UNAUTHORIZED=0` weakens verification process-wide, outside any option this package publishes (8.4). With it set, 8.3's trigger never occurs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | No                                                              | Out of this package's control: 8.4 is about published options, and the Fetch Driver may not read `process` (5.2). The conformance suite's 8.3 check fails loudly if the variable is set, and the README states the rule. A repository-level guard (CI env lint) would be the enforcement. | `architecture-guardian`                        |
| 12  | Is a 1 ms p95 timing assertion (14.1) stable inside the cached `test` task on a shared CI runner?                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | No                                                              | Yes, with paired samples (engine minus bare stub) that cancel runner noise, 1,000 warm-up iterations, and the zero-middleware fast path. It follows spec 032's Open Question 9 precedent of keeping the check in `test`.                                                                  | `test-engineer`                                |
| 13  | Assumption 3 (the roadmap still reserves `http` in spec 019) is open, and `apps/academorix/docs/src/plans/os-package-roadmap.mdx` has another session's uncommitted edits.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | No                                                              | This design does not touch the roadmap.                                                                                                                                                                                                                                                   | `docs-governance`                              |
