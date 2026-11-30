# Implementation Plan

## Overview

This plan builds `packages/os/http` (`@stackra/http`), the outbound HTTP transport that
`design.md` describes. It has four parts: the `HttpTransport` port and its token, the
runtime-neutral Exchange Engine (`createHttpTransport`), the Fetch Wire Driver (`./fetch`) and the
published Driver Conformance Suite (`./conformance`). Container registration (`./container`)
ships in two phases. Phase 1 is ungated. Phase 2 (keyed) waits for spec 013.

**Ordering rationale.**

- **Scaffold first, and only after spec 032 lands.** Task 1.1 declares `@stackra/pipeline` as a
  `workspace:*` dependency. That dependency cannot resolve until `packages/os/pipeline` exists,
  and until it does, `pnpm install` fails for the whole workspace. This is the resolution rule
  applied across specs, so 1.1 is alone in wave 0.
- **Leaves before composers.** Types, URL helpers and the port come first. Errors come next. The
  pure wire rules follow: validation, redirect planning, the bounded body reader and the
  diagnostic constructor. Then come the Exchange Scope and the Wire Loop, and after them
  `createHttpTransport`. The Fetch Wire Driver depends only on the types and errors, so it is
  built alongside the engine.
- **Publish, then verify.** The root barrel (7.1) is written once `createHttpTransport` exists.
  ADR-0053 is already Accepted, so criterion 13.1's precondition is met. The engine's property
  suites run against the finished `send`.
- **Container before conformance.** Phase 1 of the container provider comes before the
  conformance suite, which is assembled from independent pieces. The loopback server and the
  in-memory DER certificate depend on nothing in the chain, so they start in wave 1.
- **Keyed registration last, behind a gate.** Group 14 needs spec 013's `defineDriver`,
  `defineKeyed`, `contributeKeys` and `resolveKeyed`. It sits in waves 11–14, after the ungated
  plan is complete and verified.

The first runnable result is 3.5 in wave 4, the validation property test against real code.
The first end-to-end `send` is possible after 5.4 in wave 5.

**Source documents:** `requirements.md`, `design.md` (both in this spec directory)

**Total leaf tasks:** 53 · **Optional leaf tasks:** 24 · **Waves:** 15 (0–14; waves 11–14 are the gated keyed group) · **Checkpoints:** 5 · **Criteria covered:** 93 of 93 active (8.2 withdrawn)

## Tasks

- [ ] 1. Member scaffold (after spec 032 has landed)
  - [x] 1.1 Scaffold `packages/os/http` with `pnpm scaffold packages/ts-platform http --root=packages/os`, then remove the template's example `core` file and test. In `package.json`, set `exports` to `.`, `./fetch`, `./container` and `./conformance`. Set `dependencies` to `@stackra/pipeline` and `@stackra/contracts` (`workspace:*`), with no npm runtime dependency. Make `@stackra/container` an optional peer (`workspace:*`). Set `devDependencies` to `@stackra/container` (`workspace:*`), plus `fast-check` and `vitest` (`catalog:quality`) and `@types/node` (`catalog:`). Keep the seven scripts. Point `tsdown.config.ts` at `index`, `fetch/index`, `container/index` and `conformance/index`. Set the `turbo.jsonc` tags to `tier:lib` and the `manifest.json` archetype to `platform`. Point `vitest.config.ts` at `src/**/__tests__/**/*.test.ts`, with `setupFiles` set to `src/__tests__/setup/network-guard.ts`. Write `README.md` (usage and a runtimes table with Workers marked "expected, not verified"), `AGENTS.md` (no retry, no auth; PII: none; Secrets: none), `CHANGELOG.md` and `LICENSE`. Create header-only `src/index.ts`, `src/core/index.ts`, `src/fetch/index.ts`, `src/container/index.ts` and `src/conformance/index.ts` _Requirements: 13.2, 13.3, 13.4, 13.5, 13.6_
  - [x] 1.2 Create `src/__tests__/setup/network-guard.ts`. It wraps `net.Socket.prototype.connect` to refuse any address outside 127.0.0.0/8 and `::1`. It wraps `dns.lookup` and `dns.promises.lookup` to refuse any name except `localhost` and `*.invalid`, and counts every refusal _Requirements: 15.1_

- [ ] 2. Port, types and errors
  - [ ] 2.1 Create `src/core/types/`: `header-list.type.ts`, `transport-request.interface.ts` (with `body?: Uint8Array | string`), `transport-response.interface.ts`, `failure-kind.type.ts`, `delivery-status.type.ts`, `invalid-request-reason.type.ts`, `transport-limits.interface.ts` (with no TLS field), `transport-middleware.type.ts` (a spec 032 `StageFunction`), `wire-request.interface.ts`, `wire-response.interface.ts`, `wire-driver.interface.ts`, `http-diagnostic-event.interface.ts`, `http-diagnostic-callback.type.ts` and `index.ts` _Requirements: 1.1, 1.5, 8.4, 13.9_
  - [ ] 2.2 Create `src/core/url/`: `parse-request-url.ts` (returns `URL` or `null`), `is-loopback-host.ts` (`localhost`, 127.0.0.0/8 on the normalised hostname, `[::1]`), `origin-and-path.ts` (origin and pathname only) and `index.ts` _Requirements: 3.4, 8.1_
  - [ ] 2.3 Create `src/core/port/`: `http-transport.interface.ts`, and the tokens `http-transport.token.ts` (`HTTP_TRANSPORT`, identity `"HttpTransport"`), `transport-middleware.token.ts` (`TRANSPORT_MIDDLEWARE`) and `http-diagnostics.token.ts` (`HTTP_DIAGNOSTICS`), all built with `defineToken` from `@stackra/contracts`, plus `index.ts` _Requirements: 1.1_
  - [ ] 2.4 Create `src/core/errors/`: `http-error-code.type.ts`, `http.error.ts`, `transport-failure.error.ts`, `serialized-transport-failure.interface.ts`, `delivery-status-of.ts`, `is-transport-failure.ts` (checks by `code`), `middleware-origin-change.error.ts`, `fetch-unavailable.error.ts`, `invalid-transport-option.error.ts` and `index.ts`. `transport-failure.error.ts` renders the message from the kind, method, Origin and path only. It keeps `cause` in a module-private `WeakMap` behind a prototype getter, and implements a `toJSON` without the cause _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_
  - [ ]* 2.5 Add `src/core/port/__tests__/port.types.test-d.ts`, which the `typecheck` task compiles. It checks the `send(request, signal)` signature, and uses `@ts-expect-error` on a `Blob`, `{}`, `ReadableStream`, `FormData` and `42` body. It accepts a `Uint8Array` and a `string` _Requirements: 1.1, 13.9_
  - [ ]* 2.6 Add `src/core/errors/__tests__/transport-failure.property.test.ts` (Properties 8 and 9) and `errors.test.ts` (codes, `name`, the `instanceof` chain, `isTransportFailure` across copies) _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_
  - [ ]* 2.7 Add `src/core/url/__tests__/is-loopback-host.property.test.ts`, with dotted, short and hex 127.x forms, `[::1]` and its long form, `localhost.`, `127.example.test` and random public hosts _Requirements: 8.1_

- [ ] 3. Pure wire rules: validation, redirect planning, bounded body and diagnostics
  - [ ] 3.1 Create `src/core/validation/is-http-token.ts`, `validate-transport-request.ts` and `index.ts`. Validation runs the design's seven checks in order: URL scheme, then userinfo, then `insecure-scheme` for `http` to a non-loopback host, then the method token (`CONNECT`/`TRACE`/`TRACK` refused), then CR/LF/NUL in a header (setting `headerName` and never the value), then a body on `GET`/`HEAD` (including `""`), then `maxResponseBytes` _Requirements: 2.1, 2.2, 2.3, 2.4, 8.1_
  - [ ] 3.2 Create `src/core/redirect/is-redirect-status.ts`, `redirect-plan.type.ts`, `plan-redirect-hop.ts` and `index.ts`. `planRedirectHop` is pure. It returns `return-response` for a non-3xx status, and for a `location` that is absent, unparseable, cross-origin (a scheme change counts) or carries userinfo (design Open Question 3). It returns `fail-limit` at the hop limit. Otherwise it returns `follow`, with the 303 and 301/302-after-`POST` rewrites to `GET`, and 307/308 keeping the method and body. When the hop has no body, it removes the five `content-*` fields and carries every other header unchanged _Requirements: 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11_
  - [ ] 3.3 Create `src/core/body/read-bounded-body.ts` and `index.ts`. The reader rejects a `content-length` above the limit before reading. It refuses the chunk that would cross the limit without appending it, cancels the reader on every failure path, and rethrows `signal.reason` when the Exchange Signal has fired _Requirements: 4.8, 7.3, 7.4, 7.5, 14.2_
  - [ ] 3.4 Create `src/core/diagnostics/diagnostic-event.ts` (the only constructor, with exactly the eight allow-listed fields and origin and path from `originAndPath`), `safe-emit.ts` (swallows a throwing callback) and `index.ts` _Requirements: 12.2, 12.3, 12.4_
  - [ ]* 3.5 Add `src/core/validation/__tests__/validate-transport-request.property.test.ts` for Properties 6 and 7 at the validator level. Each rejection test is tagged `[x.y]` _Requirements: 2.1, 2.2, 2.3, 2.4, 8.1_
  - [ ]* 3.6 Add `src/core/redirect/__tests__/plan-redirect-hop.property.test.ts` for Properties 17, 18 and 19, against the Fetch-Standard reference table and an order-preserving filter reference _Requirements: 6.3, 6.4, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11_
  - [ ]* 3.7 Add `src/core/body/__tests__/read-bounded-body.property.test.ts` for Properties 13 and 21 (pull counter, cancel spy, accumulator peak ≤ L). Add `memory-bound.test.ts` for the case `memory-bound-100mib-over` _Requirements: 4.8, 7.2, 7.3, 7.4, 7.5, 14.2_

- [ ] 4. Checkpoint: ensure all tests pass

- [ ] 5. Exchange Engine
  - [ ] 5.1 Create `src/core/exchange/default-limits.ts` (`DEFAULT_TRANSPORT_LIMITS`, frozen: 30,000 ms, 5 hops, 10,485,760 bytes) and `resolve-limits.ts`. `resolveLimits` defaults each member independently and raises `InvalidTransportOptionError` for a value out of range _Requirements: 4.1, 6.2, 7.1_
  - [ ] 5.2 Create `src/core/exchange/exchange-scope.class.ts`. Each scope holds one `AbortController`, one `setTimeout`/`clearTimeout` pair and one explicitly removed `abort` listener. The timer and the listener abort the Exchange Signal with a pre-built `timeout` or `aborted` `TransportFailureError`. `close()` releases all three. Neither `AbortSignal.timeout` nor `AbortSignal.any` is used _Requirements: 4.2, 4.3, 4.5, 4.6, 4.7_
  - [ ] 5.3 Create `src/core/exchange/wire-loop.ts`, the Pipeline Destination. Its first statement is the origin check (`MiddlewareOriginChangeError`). Next comes re-validation, then the per-request body limit, then at most `1 + maxRedirects` Wire Requests. A rejection ends the loop, and a non-Transport-Failure rejection becomes `network` with the value as its cause. A `withheld` redirect target fails `redirect-unobservable`. The body is cancelled before each hop, and the final response carries the URL of the Wire Request that produced it _Requirements: 1.2, 1.3, 1.4, 1.8, 1.9, 6.1, 6.12, 7.2, 9.4, 9.7_
  - [ ] 5.4 Create `src/core/exchange/http-transport-options.interface.ts`, `configured-http-transport.interface.ts`, `create-http-transport.ts` and `index.ts`. `send` checks for an already-fired signal first, with 0 Wire Requests. It then parses the Request URL, opens the scope and creates the `DiagnosticTrail` only when a callback exists. With zero Stages it calls the Destination directly; otherwise it runs `Pipeline.run`. It races the work against the scope's abort, closes the scope and emits the end event in `finally`, and never catches a middleware's rejection. The returned transport is frozen, exposes `driver` and `limits`, and offers no option that disables or weakens TLS verification _Requirements: 1.1, 4.4, 8.4, 9.1, 9.2, 9.3, 9.5, 9.6, 12.1_
  - [ ]* 5.5 Create the test fixtures in `src/core/exchange/__tests__/fixtures/`: `scripted-wire-driver.ts` (replays a script of Wire Responses and rejections, records calls, serves body streams with pull counters and cancel spies), `counting-signal.ts`, `arbitraries.ts` (the Testing Strategy generators) and `property-runs.ts` (`PROPERTY_RUNS = 200`) _Requirements: 15.1, 15.5_

- [ ] 6. Fetch Driver
  - [ ] 6.1 Create `src/fetch/fetch-error-codes.ts` (the code sets from the design's mapping table) and `classify-fetch-error.ts`. The classifier inspects the error and its `cause` to a depth of 3, then `AggregateError` `code` and `errors[0].code`. It takes the first listed code, and falls back to `network` _Requirements: 5.5, 5.6, 5.7, 8.3_
  - [ ] 6.2 Create `src/fetch/to-wire-response.ts`. An `opaqueredirect` response becomes status 0 with `redirectTarget: "withheld"` and no headers or body. Otherwise it produces lower-cased names from `Headers` iteration, with `set-cookie` excluded there and re-added as one entry per `getSetCookie()` value, and passes the body stream through unread _Requirements: 1.6, 1.7, 6.12_
  - [ ] 6.3 Create `src/fetch/create-fetch-wire-driver.ts` and fill `src/fetch/index.ts`. The driver captures `globalThis.fetch` once and raises `FetchUnavailableError` naming `fetch` when it is absent. Each Wire Request calls `fetch` once, with the header pairs in order, the body, `redirect: "manual"`, `credentials: "omit"` and the Exchange Signal. The driver uses only Web-standard globals and never reads `process` _Requirements: 1.10, 5.1, 5.2, 5.3, 5.4_
  - [ ]* 6.4 Add `src/fetch/__tests__/classify-fetch-error.property.test.ts` for Property 15, against a reference implementation of the mapping table _Requirements: 5.5, 5.6, 5.7, 8.3_
  - [ ]* 6.5 Add `src/fetch/__tests__/fetch-wire-driver.property.test.ts` for Property 14, and the `to-wire-response` half of Property 3 (`set-cookie` count, lower-case names) through a stub `fetch` _Requirements: 1.6, 1.7, 5.1, 5.4_
  - [ ]* 6.6 Add `src/fetch/__tests__/fetch-driver.examples.test.ts` with the cases `fetch-driver-web-standards-only`, `fetch-unavailable-at-creation` and `opaque-redirect-stub` (through `createHttpTransport`) _Requirements: 5.2, 5.3, 6.12_

- [ ] 7. Root entry point and Exchange Engine verification
  - [ ] 7.1 Fill `src/core/index.ts` with the public core surface: types, port, tokens, errors, `createHttpTransport`, `DEFAULT_TRANSPORT_LIMITS`, `HttpTransportOptions` and `ConfiguredHttpTransport`. Re-export it from `src/index.ts` as named exports only. Before writing the exports, confirm that `apps/academorix/docs/src/adr/0053-connector-joins-the-os-family.md` still reads `Status: Accepted` _Requirements: 1.1, 13.1_
  - [ ]* 7.2 Add `src/core/exchange/__tests__/exchange.property.test.ts` for Properties 1, 2, 3, 4, 5 (through the Fetch Driver with a stub `fetch`), 16 and 20 _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 6.1, 6.5, 6.12_
  - [ ]* 7.3 Add `src/core/exchange/__tests__/timeout-cancel.property.test.ts` for Properties 10, 11 and 12, under `vi.useFakeTimers` _Requirements: 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_
  - [ ]* 7.4 Add `src/core/exchange/__tests__/middleware.property.test.ts` for Properties 22, 23, 24 and 25 _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7_
  - [ ]* 7.5 Add `src/core/diagnostics/__tests__/diagnostics.property.test.ts` for Properties 26, 27 and 28, through `send` _Requirements: 12.1, 12.2, 12.3, 12.4_
  - [ ]* 7.6 Add `src/core/exchange/__tests__/exchange.examples.test.ts` with these cases: `default-exchange-timeout-30s`, `default-response-body-limit-10mib`, `content-length-over-limit-no-read`, `redirect-303-head-keeps-head`, `redirect-301-put-keeps-method`, `scheme-change-is-cross-origin`, `unparseable-location-returned`, `redirect-userinfo-target-returned`, `aborted-precedes-invalid` and `middleware-second-next`. Add `src/core/exchange/__tests__/options.types.test-d.ts` for the `HttpTransportOptions` and `TransportLimits` half of `no-tls-weakening-option` _Requirements: 4.1, 4.4, 6.3, 6.5, 6.6, 6.7, 6.8, 7.1, 7.3, 8.4, 9.3_
  - [ ]* 7.7 Add `src/core/exchange/__tests__/determinism.test.ts`, which runs the timeout and cancellation examples 20 times under fake timers. Add `overhead.test.ts`: paired samples of the engine against a bare stub `fetch`, 1,000 warm-up runs, p95 ≤ 1 ms _Requirements: 14.1, 15.5_

- [ ] 8. Checkpoint: ensure all tests pass

- [ ] 9. Container provider, phase 1 (ungated)
  - [ ] 9.1 Create `src/container/http-transport-provider.ts`: `defineFactory(HTTP_TRANSPORT, …)`, composing `createFetchWireDriver()` with `createHttpTransport`. It injects `TRANSPORT_MIDDLEWARE` and `HTTP_DIAGNOSTICS` optionally when `@stackra/container` exports `optional`. Otherwise it uses design Open Question 4's fallback: a required `TRANSPORT_MIDDLEWARE` backed by a `defineValue` of the empty pipeline, and no Diagnostic Callback. Also create `http-transport-providers.ts` and fill `src/container/index.ts` _Requirements: 10.4, 10.6_
  - [ ]* 9.2 Add `src/container/__tests__/container.examples.test.ts` with the phase 1 cases `override-token-with-fake` (the stub `fetch` is called 0 times) and `middleware-applies-to-every-driver` (the default provider carries `x-trace` exactly once) _Requirements: 10.4, 10.6_

- [ ] 10. Driver Conformance Suite
  - [ ] 10.1 Create `src/conformance/conformance-subject.interface.ts`, `conformance-check-result.interface.ts`, `conformance-report.interface.ts`, `conformance-test-api.interface.ts` and `checks/conformance-check.interface.ts` (a check carries its criterion string and throws `ConformanceFailure(criterion, detail)`) _Requirements: 11.1, 11.4_
  - [ ] 10.2 Create `src/conformance/server/loopback-server.interface.ts`, `start-loopback-server.ts` (`node:http`/`node:https` on 127.0.0.1, port 0, recording each request's method, path and headers in memory), `loopback-routes.ts` (redirect chains, hang, big body, gzip, cookies, socket reset after a `POST` body) and `free-loopback-port.ts` (bind port 0, read it, close) _Requirements: 11.3, 15.1_
  - [ ] 10.3 Create `src/conformance/tls/der.ts` (a minimal DER writer), `self-signed-certificate.interface.ts` and `create-self-signed-certificate.ts`. The certificate is a P-256 self-signed PEM built in memory with `node:crypto`. It is never written to disk and never committed _Requirements: 8.3, 15.2_
  - [ ] 10.4 Create `src/conformance/checks/exchange.checks.ts` (1.2–1.10), `validation.checks.ts` (2.1–2.4 and 8.1) and `failure.checks.ts` (3.1–3.6) _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 2.1, 2.2, 2.3, 2.4, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 8.1_
  - [ ] 10.5 Create `src/conformance/checks/timing.checks.ts`, `redirect.checks.ts`, `body.checks.ts` and `tls.checks.ts`. Timing covers 4.1–4.8: 200 ms limits, 4.1 read from `ConfiguredHttpTransport.limits`, and 4.7 counted from `process.getActiveResourcesInfo()` and a counting signal. Redirect covers 6.1–6.12, with two loopback servers on different ports and 6.12 `not-applicable` when the target is observable. Body covers 7.1–7.5. TLS covers 8.3 and fails loudly when `NODE_TLS_REJECT_UNAUTHORIZED=0` _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11, 6.12, 7.1, 7.2, 7.3, 7.4, 7.5, 8.3, 11.5_
  - [ ] 10.6 Create `src/conformance/checks/all-checks.ts`, an ordered list of 46 checks: 1.2–1.10, 2.1–2.4, 3.1–3.6, 4.1–4.8, 6.1–6.12, 7.1–7.5, 8.1 and 8.3. Also create `run-driver-conformance.ts` (catches `ConformanceFailure` into a `fail` result, 10 s per-check settle bound, `only` filter) and `register-driver-conformance.ts` (one test per check, named `"[<criterion>] <title>"`), and fill `src/conformance/index.ts` _Requirements: 11.1, 11.3, 11.4, 11.5_
  - [ ]* 10.7 Add `src/conformance/__tests__/der.test.ts`: the generated certificate round-trips through `X509Certificate`, and `https.createServer` accepts it _Requirements: 8.3, 15.2_
  - [ ]* 10.8 Add `src/conformance/__tests__/conformance-meta.test.ts` for the cases `conformance-covers-criteria`, `conformance-loopback-only` and `conformance-6-12-not-applicable` (the stub-withheld half). Add `mutant-drivers.test.ts` for `conformance-names-failing-criterion`, with four mutants on 6.1, 4.5, 1.6 and 7.5 _Requirements: 11.1, 11.3, 11.4, 11.5_
  - [ ]* 10.9 Add `src/fetch/__tests__/fetch-conformance.test.ts`, which calls `registerDriverConformance` for the Fetch Driver composed by `createHttpTransport` (45 pass, 6.12 not-applicable). Add these loopback cases to `src/fetch/__tests__/fetch-driver.examples.test.ts`: `tls-self-signed-loopback`, `refused-connection-loopback`, `refused-localhost-aggregate`, `dns-invalid-tld`, `reset-after-send-is-network`, `bad-port-is-network`, `gzip-decoded-bytes`, `set-cookie-split-loopback` and `default-redirect-limit-5` _Requirements: 1.6, 1.9, 5.5, 5.6, 5.7, 6.2, 8.3, 11.2, 11.3_

- [ ] 11. Checkpoint: ensure all tests pass

- [ ] 12. Member conformance and the quality gate
  - [ ]* 12.1 Adapt `member-conformance.test.ts`, `test-placement.test.ts`, `entry-point.test.ts` and `suite-self-contained.test.ts` from `packages/os/container/src/__tests__/` into `packages/os/http/src/__tests__/`. They cover the cases `seven-scripts`, `catalog-dev-dependencies`, `zero-external-runtime-dependencies`, `tier-lib-tag`, `test-placement`, the four ADR-0022 subpaths (the root loads no container module), `suite-network-disabled` and `suite-no-credentials` _Requirements: 13.2, 13.3, 13.4, 13.5, 13.6, 15.1, 15.2_
  - [ ]* 12.2 Add `src/__tests__/import-boundary.test.ts`: from `src/index.ts`, no `node:*`, `bun:*` or `cloudflare:*` import, with offenders named; `src/core/**` never imports `@stackra/container`. Add `no-product-literal.test.ts` (product names, non-RFC-2606/6761 hostnames, credential shapes) and `no-retry-no-auth.test.ts` (an ADR-0053 D3/D4 vocabulary scan of `src/`) _Requirements: 1.3, 9.3, 13.7, 13.8_
  - [ ]* 12.3 Add `src/__tests__/adr-precondition.test.ts` (ADR-0053 is `Accepted` and holds the http row, the split table and Decision 5). Add `coverage-index.test.ts`: every rejection criterion in Requirements 2–9 has at least one `[x.y]`-tagged test, and `all-checks.ts` equals 11.1's list without 8.2 _Requirements: 11.1, 13.1, 15.4_
  - [ ] 12.4 Fix every finding `pnpm verify` reports for `@stackra/http` (`format:check`, `lint`, `typecheck`, `test`, `build`) _Requirements: 15.3_

- [ ] 13. Checkpoint: ensure all tests pass

- [ ] 14. Keyed registration, phase 2 (GATED: start only after spec 013 has shipped `defineDriver`, `defineKeyed`, `contributeKeys` and `resolveKeyed`)
  - [ ] 14.1 Create `src/container/transport-driver-config.interface.ts` (extends spec 013's `DriverConfig` with the three optional limits) and `define-transport-driver.ts`. The latter wraps `defineDriver(token, { config, inject: [TRANSPORT_MIDDLEWARE, HTTP_DIAGNOSTICS] (optional), useFactory })`, raising `InvalidTransportOptionError` for an out-of-range Key Entry limit _Requirements: 10.5, 10.6_
  - [ ] 14.2 Create `src/container/fetch-transport.token.ts` (`FETCH_TRANSPORT`, identity `"FetchHttpTransport"`) and `fetch-transport-driver.ts` (`defineTransportDriver(FETCH_TRANSPORT, createFetchWireDriver)`) _Requirements: 10.2_
  - [ ] 14.3 Change `src/container/http-transport-provider.ts` to `defineKeyed(HTTP_TRANSPORT, { keys: { fetch: { driver: fetchTransportDriver } }, defaultKey: "fetch" })`, keeping the export name. Set `http-transport-providers.ts` to `[httpTransportProvider, fetchTransportDriver]`, and export the new symbols from `src/container/index.ts` _Requirements: 10.1, 10.2, 10.3, 10.6_
  - [ ]* 14.4 Extend `src/container/__tests__/container.examples.test.ts` with the phase 2 cases: `keyed-definition-published`, `fetch-key-registered`, `default-key-is-fetch`, `contributed-driver-resolvable`, `override-token-with-fake` (phase 2) and `middleware-applies-to-every-driver` (keys `fetch` and `mine`). Add a `TransportDriverConfig` type test for the remaining half of `no-tls-weakening-option` _Requirements: 8.4, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6_

- [ ] 15. Checkpoint: ensure all tests pass

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1", "2.2", "10.2", "10.3"] },
    { "id": 2, "tasks": ["2.3", "2.4", "3.2", "3.4", "5.5", "6.2", "10.7"] },
    { "id": 3, "tasks": ["2.5", "2.6", "2.7", "3.1", "3.3", "3.6", "5.1", "5.2", "6.1", "10.1"] },
    { "id": 4, "tasks": ["3.5", "3.7", "5.3", "6.3", "6.4", "10.4"] },
    { "id": 5, "tasks": ["5.4", "6.5"] },
    { "id": 6, "tasks": ["6.6", "7.1", "7.2", "7.3", "7.4", "7.5", "7.6", "7.7", "9.1", "10.5"] },
    { "id": 7, "tasks": ["9.2", "10.6"] },
    { "id": 8, "tasks": ["10.8", "10.9", "12.1", "12.2"] },
    { "id": 9, "tasks": ["12.3"] },
    { "id": 10, "tasks": ["12.4"] },
    { "id": 11, "tasks": ["14.1"] },
    { "id": 12, "tasks": ["14.2"] },
    { "id": 13, "tasks": ["14.3"] },
    { "id": 14, "tasks": ["14.4"] }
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

- **Criterion 8.2 is withdrawn** (requirements Amendment 1; design coverage table "Withdrawn —
  Amendment 1"). No trailer references it, and none may. Following design Open Question 10, the
  conformance suite checks 8.1 and 8.3 only, so its list has 46 checks.
- Every other criterion in `requirements.md` (93 of them) appears in at least one trailer.
  Every Correctness Property (1–28) has an optional test task that exercises it.

### Checkpoints

A `Checkpoint` task appears every few top-level tasks, and always before a task
that builds on a large batch of prior work. Its body is `Ensure all tests pass`
or a similarly concrete verification. Checkpoints have no sub-tasks, no
`_Requirements:_` trailer, and no entry in the dependency graph.

### Gated and sequenced tasks

- **Wave 0 needs spec 032 implemented.** Task 1.1 declares `@stackra/pipeline` as `workspace:*`.
  Until `packages/os/pipeline` exists, with the `createPipeline`, `Pipeline`, `StageFunction` and
  `MultipleNextError` exports its design names, `pnpm install` fails for the whole workspace.
  That breaks every session and every hook, not only this member (the resolution rule, across
  specs). Do not queue 1.1 before spec 032's tasks are complete.
- **Group 14 is gated on spec 013** (keyed resolution, 0 of 48 tasks done when this plan was
  written). It needs `defineDriver`, `driverConfig`, `defineKeyed`, `contributeKeys` and
  `resolveKeyed` exported from `@stackra/container`. Criteria 10.1, 10.2, 10.3 and 10.5, and the
  keyed half of 10.6, are met only by group 14 (requirements Assumption 13, design Open Question 1).
  Waves 11–14 contain nothing but group 14. `spec-run` stops after wave 10 until spec 013 lands.
- **Criterion 10.4, and 10.6 for the Fetch Driver, are ungated.** Task 9.1 registers the
  transport with a plain `defineFactory` in `./container`. That is everything spec 031 needs,
  and it holds in both phases.
- **13.1's precondition is already met.** `apps/academorix/docs/src/adr/0053-connector-joins-the-os-family.md`
  is `Accepted` and authorises the member and the http/connector split. `http` is already a
  member in ADR-0007. Task 7.1 re-checks the status before writing the root exports. Writing or
  amending an ADR is not a coding task and is not in this plan.
- **`optional()` is not exported by `@stackra/container` today** (design Open Question 4).
  Task 9.1 uses it if the container owner has exported it by then, and otherwise uses the
  design's stated fallback. Editing `packages/os/container` is not part of this plan.
- **Not in this plan:** spec 031's required revisions (design Open Question 2), the roadmap's
  spec 019 renumbering (requirements Assumption 3, owned by `docs-governance`), and a
  workspace-level `pnpm validate` or `.oxlintrc.jsonc` check for 13.7 and 13.8 (design Open
  Question 8). Until that check exists, member tests in 12.2 enforce those two criteria. A Workers
  or browser conformance run (design Open Question 6) waits for a named consumer.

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
