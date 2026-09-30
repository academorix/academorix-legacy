# Implementation Plan

## Overview

This plan builds `@stackra/redis` — the Redis Port Type, two Drivers, connection lifecycle under bounded deadlines, command batching and transactions, subscriptions, enumeration, script loading and execution, exclusive claims, credential management with redaction, and the keyed binding that selects which implementation reaches a server.

**The ordering is dictated by three blocked seams.** `defineKeyed`, `resolveKeyed` and `contributeKeys` (spec 013) do not exist — there is no `packages/os/container/src/keyed/` directory. Design Section 13 names these three files as blocked: `redis-core.module.ts`, `resolve-redis.ts` and `redis-module.ts`. So top-level tasks 1–21 build against what `@stackra/container` publishes **today** — `defineFactory`, `defineClass`, `Scope` — and the member reaches a passing `typecheck`, `test` and `build` at Checkpoint 21 with 13 of 15 requirements complete. Tasks 22–24 (the keyed binding, generation scope, and final checkpoint) depend on spec 013's definitions.

Inside that constraint the order is: errors first, because every guard throws one; then types and tokens; then the port type and the command table; then the two drivers; then the connection supervisor and its bounds; then transactional surfaces, subscriptions, enumeration and scripts; then claims; then secrets and redaction; then conformance and the published surface; then the keyed binding and module definitions. The Socket Driver depends on the client library catalog entry, which is `dependency-steward`'s to add.

**Counts.** 72 leaf tasks (53 non-optional, 19 optional test tasks). 24 top-level tasks including 5 checkpoints. 6 waves, contiguous from 0. All 167 criteria of requirements.md covered.

## Tasks

- [ ] 1. Errors and the foundational types
  - [ ] 1.1 Write `src/errors/redis.error.ts` as an abstract base carrying `code: string` as the one public field (like `packages/os/cache/src/errors/cache.error.ts`), then `connection-establishment-timeout.error.ts`, `command-timeout.error.ts`, `connection-state.error.ts`, `unsupported-command-group.error.ts`, `invalid-key.error.ts`, `key-template.error.ts`, `invalid-page-size.error.ts`, `enumeration-timeout.error.ts`, `unknown-script.error.ts`, `script-failed.error.ts`, `invalid-claim-duration.error.ts`, `claim-not-acquired.error.ts`, `capability-gap.error.ts`, `missing-credential.error.ts`, `invalid-driver-config.error.ts` — each declaring `code` and carrying the offending values as public readonly fields, plus `index.ts` as an explicit barrel _Requirements: 1.6, 2.2, 2.12, 4.10, 4.11, 5.8, 7.5, 7.8, 8.7, 8.9, 9.12, 9.13, 10.8, 10.9, 12.2, 12.3_
  - [ ] 1.2 Write `src/core/optional-command-group.type.ts` declaring `OptionalCommandGroup = "transaction" | "subscription" | "enumeration" | "script"`, `src/core/connection-state.type.ts` declaring the five states, `src/core/redis-argument.type.ts` as `string | number | EncodedValue`, and `src/core/encoded-value.type.ts` as `string | Uint8Array` _Requirements: 6.3_
  - [ ] 1.3 Write `src/core/clock.interface.ts` declaring `now(): Date` only, `src/core/system-clock.ts` as the production value, and token `src/core/clock.token.ts` (CLOCK); write `src/core/scheduler.interface.ts` declaring `after(delayMs: number, fn: () => void): CancelToken` and `CancelToken.cancel(): void`, `src/core/system-scheduler.ts`, and token `src/core/scheduler.token.ts` (SCHEDULER); write `src/core/random-source.interface.ts` declaring `next(): number` returning `[0, 1)`, `src/core/system-random-source.ts`, and token `src/core/random-source.token.ts` (RANDOM_SOURCE) _Requirements: 1.10, 2.11, 9.2, 9.16, 15.2, 15.3, 15.4_
  - [ ] 1.4 Write `src/core/redis.token.ts` (REDIS) — the single Keyed Token this member declares _Requirements: 3.1, 3.4_
  - [ ] 1.5* Write `src/errors/__tests__/redis-errors.test.ts`: each error carries its distinct `code`, the message names the offending value and what was expected, and redaction replaces a credential ref with a marker _Requirements: 1.6, 2.2, 2.12, 12.3_

- [ ] 2. The Port Type and the Command Table
  - [ ] 2.1 Write `src/core/driver-capability-report.interface.ts` carrying `driver: string`, `groups: readonly OptionalCommandGroup[]`, `requiresCredential: boolean`, and write `src/core/redis-core.interface.ts` declaring `Redis­Core` with `key: string`, `state(): ConnectionState`, `health(): HealthReport`, `capabilities: DriverCapabilityReport`, the 62 Core Commands (String, Hash, List, Set, Sorted Set, Key, Server, Pub/Sub families), `ping()`, `serverInstant(): Promise<Date>`, `keyCount(): Promise<number>`, `publish<T>(channel: string, payload: T): Promise<number>`, `batch(): CommandBatch`, `claim(resource: string, options: ClaimOptions): Promise<ClaimHandle>` _Requirements: 1.9, 2.10, 3.2, 6.3, 6.4, 7.1, 9.1_
  - [ ] 2.2 Write the four group interfaces: `TransactionCommands` (transaction, watch), `SubscriptionCommands` (subscribe), `EnumerationCommands` (scan, removePage, clearNamespace), `ScriptCommands` (runScript, resetScriptRecord) _Requirements: 5.5, 5.7, 5.10, 6.10, 7.1, 8.1, 8.6_
  - [ ] 2.3 Write `src/core/redis.interface.ts` as a conditional type `Redis<TGroups> = RedisCore & ("transaction" extends TGroups ? TransactionCommands : unknown) & …` with default `TGroups = never` so the bare name `Redis` carries only Core Commands _Requirements: 15.13_
  - [ ] 2.4 Write `src/core/commands/command-descriptor.interface.ts` with `name: readonly string[]`, `args: readonly RedisArgument[]`, `keyPositions: readonly number[]`, `valuePositions: readonly number[]`, `reply: ReplyShape`, `group: OptionalCommandGroup | null`, and `src/core/commands/reply-shape.type.ts` as `"status" | "integer" | "bulk" | "nil-or-bulk" | "array" | "map" | "scan"` _Requirements: 4.1, 5.1_
  - [ ] 2.5 Write the Command Descriptor factories in `src/core/commands/`: `string-commands.ts` (9), `hash-commands.ts` (10), `list-commands.ts` (10), `set-commands.ts` (10), `sorted-set-commands.ts` (11), `key-commands.ts` (8), `server-commands.ts` (3 PING/TIME/DBSIZE), `pubsub-commands.ts` (PUBLISH), `transaction-commands.ts` (MULTI EXEC DISCARD WATCH UNWATCH), `enumeration-commands.ts` (SCAN HSCAN SSCAN ZSCAN), `script-commands.ts` (SCRIPT LOAD EVAL EVALSHA) — each factory taking arguments matching the Redis Surface's method signature and returning the CommandDescriptor with key/value positions populated _Requirements: 5.1, 6.3, 7.1, 7.6, 8.1_
  - [ ] 2.6 Write `src/core/commands/command-table.ts` as a frozen `Map<string, CommandDescriptor>` indexed by command name, containing exactly 62 core entries, then write `src/core/commands/decode-reply.ts` handling each ReplyShape. The Command Table is also registered with the console package via defineConsoleCommand (spec 030). _Requirements: 10.7_
  - [ ] 2.7* Write `src/core/commands/__tests__/command-table.test.ts`: 62 core commands recorded, key positions correct for each family, no `keys` command, EXPIRE/TTL in milliseconds not seconds, command descriptors usable with runCommandForTest (spec 030) _Requirements: 10.7, 7.6_
  - [ ] 2.8* Write `src/core/commands/__tests__/decode-reply.test.ts`: each reply shape decodes its type correctly _Requirements: 5.1_

- [ ] 3. Value encoding and results
  - [ ] 3.1 Write `src/core/values/value-encoder.interface.ts` with `encode(value: unknown): EncodedValue` and `decode(encoded: EncodedValue): unknown`, `src/core/values/tagged-json-encoder.ts` prefixing strings with `"s:"` and other values with `"j:"`, `src/core/values/raw-string-encoder.ts` for shared keyspaces, and `src/core/values/index.ts` as the barrel _Requirements: 13.1, 13.3, 13.4, 13.5, 13.6, 13.7_
  - [ ] 3.2 Write `src/core/values/read-result.type.ts` as `{ present: true; value: T } | { present: false }` — a discriminated union, not `T | undefined` _Requirements: 13.2_
  - [ ] 3.3* Write `src/core/values/__tests__/read-result.test-d.ts` in vitest typecheck mode: reading `.value` without narrowing on `.present` is `@ts-expect-error`, and narrowing on `present` admits it, for `T = unknown` as well as concrete `T` _Requirements: 15.12_

- [ ] 4. Keys and namespacing
  - [ ] 4.1 Write `src/core/keys/apply-namespace.ts`: escape colons in the namespace by doubling, then concatenate namespace, single colon, escaped key — injective in `(namespace, key)` so `"a"` + `"b:c"` produces `"a:b::c"` and `"a:b"` + `"c"` produces `"a::b:c"` _Requirements: 4.1, 4.6_
  - [ ] 4.2 Write `src/core/keys/strip-namespace.ts` as the exact inverse of `apply-namespace` _Requirements: 4.2, 4.3_
  - [ ] 4.3 Write `src/core/keys/assert-key.ts`: reject a key that is empty or whitespace-only with `InvalidKeyError` naming the operation and position _Requirements: 4.10_
  - [ ] 4.4 Write `src/core/keys/derive-key.ts`: substitute template `{name}` placeholders from the substitution object, escaping values the same way as namespaces, rejecting with a diagnostic if a substitution is absent — the derivation is injective in the substitution set _Requirements: 4.9, 4.11_
  - [ ] 4.5* Write `src/core/keys/__tests__/` with three test files exercising round-trips, injectivity, and absence rejection _Requirements: 4.1, 4.6, 4.9, 4.11_

- [ ] 5. The Redis Driver port
  - [ ] 5.1 Write `src/core/redis-driver.interface.ts` with the eleven operations: `readonly capabilities: DriverCapabilityReport`, `connect(): Promise<void>`, `onFailure(listener): void`, `close(): Promise<void>`, `dispatch(command: CommandDescriptor): Promise<RedisReply>`, `dispatchBatch(commands, atomic, watched): Promise<BatchReply>`, `openSubscriber(channels, kind): Promise<DriverSubscriber>`, `scanPage(cursor, match, count): Promise<DriverScanPage>`, `loadScript(source): Promise<string>`, `serverInstant(): Promise<Date>`, `classify(failure): DriverFailureKind` — nothing a Driver does involves Instance Namespace, Value Encoding or any deadline _Requirements: 1.7, 2.1, 4.4, 4.5, 5.3, 6.1, 7.3, 8.2, 8.5, 9.1, 10.5_
  - [ ] 5.2 Write `src/core/driver-failure-kind.type.ts` as `"script-missing" | "connection-lost" | "wrong-type" | "not-a-number" | "unsupported" | "server-error"` _Requirements: 8.5_
  - [ ] 5.3 Write `src/core/capability/driver-capability-report.interface.ts` (already started in 2.1) and `src/core/capability/assert-capabilities.ts`: throw `CapabilityGapError` if a required group is not in the report — called at resolution, before first command _Requirements: 10.8_

- [ ] 6. Checkpoint: the port, command table, and capabilities typecheck and their tests pass

- [ ] 7. Null Driver — the test double
  - [ ] 7.1 Write `src/drivers/null/null-redis.ts` implementing `RedisDriver`: state is always `established`, writes accepted/held-nothing, reads report absence, claims report acquired with a token, subscriptions report active with no delivery, enumerations report empty page, closing transitions state to closed _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.10_
  - [ ] 7.2 Write `src/drivers/null/null-redis-config.interface.ts` (empty), `src/drivers/null/define-null-redis.ts` using `defineFactory`, and `src/drivers/null/index.ts` as barrel _Requirements: 11.8, 11.9_
  - [ ] 7.3* Write `src/drivers/null/__tests__/null-redis.test.ts`: the six invariants hold over generated operation sequences _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7_

- [ ] 8. The Socket Driver — connection and configuration
  - [ ] 8.1 Write `src/socket/drivers/socket/socket-redis-config.interface.ts` with `host`, `port`, `database`, `username`, `credential?: CredentialRef`, `namespace?: string`, `establishmentDeadlineMs`, `commandDeadlineMs`, `closeDeadlineMs`, `backoffBaseMs`, `backoffCeilingMs`, `maximumReconnectAttemptCount`, `maximumSubscriptionCount`, `enumerationPageSize`, `enumerationDeadlineMs`, `encryption?: { enabled: true; certificateAuthorities }`, `requires?: OptionalCommandGroup[]` — defaults for each per design section 15 _Requirements: 1.3, 1.4, 1.5, 1.6, 2.5, 2.6, 2.12, 4.8, 7.2, 7.5, 9.13, 10.8, 12.1, 12.7, 14.9_
  - [ ] 8.2 Write `src/socket/drivers/socket/socket-client-factory.interface.ts` as an injected dependency that creates a client (for testability), `src/socket/drivers/socket/classify-failure.ts` mapping errors into the six DriverFailureKind values _Requirements: 8.5, 15.9_
  - [ ] 8.3 Write `src/core/secrets/credential-ref.interface.ts` (name: string), `src/core/secrets/credential-source.interface.ts` (read(ref): string, throws MissingCredentialError), `src/core/secrets/redaction-policy.interface.ts` (reportArgumentsFor: string[]), `src/core/secrets/describe-command.ts` (reports command name and arguments only where the policy names the command), `src/core/secrets/redact-config.ts` (replaces CredentialRef instances with `"[REDACTED]"`), and `src/core/secrets/index.ts` _Requirements: 12.1, 12.3, 12.4, 12.5, 12.9_

- [ ] 9. Connection supervision and establishment
  - [ ] 9.1 Write `src/core/connection/connection-state.type.ts` (defining the five states), `src/core/connection/health-report.interface.ts` (key, state, lastFailure, reconnectAttempts) _Requirements: 1.9, 2.10_
  - [ ] 9.2 Write `src/core/connection/assert-connection-config.ts`: reject Establishment Deadline that is not integer > 0, Backoff Ceiling < first attempt's delay, Instance Namespace that is not a string — all before any Connection exists _Requirements: 1.6, 2.12, 4.8_
  - [ ] 9.3 Write `src/core/connection/with-deadline.ts` using the Scheduler to race a Driver operation against a deadline, rejecting with `CommandTimeoutError` naming the operation, Key and deadline _Requirements: 2.1, 2.2_
  - [ ] 9.4 Write `src/core/connection/backoff-delay.ts`: decorrelated jitter formula `base + floor(random() × (min(ceiling, max(base, previous × 3)) − base))` — criterion 2.6 in one function _Requirements: 2.5, 2.6_
  - [ ] 9.5 Write `src/core/connection/create-connection-supervisor.ts` implementing the state machine diagram (design section Architecture): `open()` establishes with deadline race, reports state, invokes Connection Failure Handler on later failures, runs Reconnect Sequence with capped backoff and attempt bounds, `withDeadline()` races a command against its deadline _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.7, 1.8, 1.10, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 3.10, 3.11_
  - [ ] 9.6* Write `src/core/connection/__tests__/`: establishment, deadline races, reconnection with backoff, and state transitions under test-injected Clock and Scheduler _Requirements: 1.3, 1.4, 2.1, 2.2, 2.5, 2.6, 2.7, 2.9, 15.5, 15.6_

- [ ] 10. Command Batches and Transactions
  - [ ] 10.1 Write `src/core/batch/command-outcome.type.ts` as `{ ok: true; value: T } | { ok: false; error: RedisError }`, `src/core/batch/command-batch.interface.ts` with methods matching RedisCore for Core Commands + `execute(): Promise<readonly CommandOutcome[]>`, `src/core/batch/transaction.interface.ts` with the same methods + `watch(keys)`, `execute(): Promise<{ applied: true; outcomes } | { applied: false; reason: "watch-abandoned" }>` _Requirements: 5.2, 5.4, 5.5, 5.6, 5.7, 5.9, 5.10_
  - [ ] 10.2 Write `src/core/batch/create-command-batch.ts` generating the two surfaces from the Command Table so both carry all Core Commands by construction _Requirements: 5.1_
  - [ ] 10.3* Write `src/core/batch/__tests__/command-batch.test.ts` and `transaction.test.ts`: one outcome per command positionally, failures do not skip later outcomes, watch-abandoned is distinguishable from empty, empty batch reports empty list _Requirements: 5.2, 5.4, 5.5, 5.6, 5.7, 5.9_

- [ ] 11. Subscriptions and pub/sub
  - [ ] 11.1 Write `src/core/subscriptions/subscription.interface.ts` with `state: "active" | "closed"`, `channels: readonly string[]`, `onMessage(handler)`, `add(channels)`, `remove(channels)`, `close()` _Requirements: 6.1, 6.9, 6.10, 6.11, 6.4_
  - [ ] 11.2 Write `src/core/subscriptions/message-handler.type.ts` — function taking `{ channel, pattern, payload }` where payload is unmodified EncodedValue _Requirements: 6.3_
  - [ ] 11.3 Write `src/core/subscriptions/subscription-registry.ts`: one per Redis Instance, bounded by Maximum Subscription Count, rejecting opens beyond the ceiling, releasing on closes, clearing on resolver disposal _Requirements: 6.6, 6.7, 6.8_
  - [ ] 11.4* Write `src/core/subscriptions/__tests__/subscription.test.ts`: subscribe confirms all channels before returning, adding/removing work, messages are delivered unmodified, handlers raise without breaking delivery, registry bounds correctly _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.10, 6.11_

- [ ] 12. Enumeration (scanning)
  - [ ] 12.1 Write `src/core/enumeration/enumeration-options.interface.ts` (match, pageSize, cursor, deadlineMs), `src/core/enumeration/enumeration-cursor.interface.ts` (value, done), `src/core/enumeration/enumeration-page.interface.ts` (keys with namespace stripped, cursor) _Requirements: 7.1, 7.2, 7.3, 7.5, 7.8, 7.9_
  - [ ] 12.2 Write `src/core/enumeration/remove-page.ts`: dispatch UNLINK for each key in page, report how many held a Value (not how many commands were queued) _Requirements: 7.7_
  - [ ] 12.3 Write `src/core/enumeration/clear-namespace.ts`: bounded replacement for FLUSHDB — scan with namespace, accumulate keys, remove in pages, report total removed _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8_
  - [ ] 12.4* Write `src/core/enumeration/__tests__/enumeration.test.ts`: bounded pages, cursor opaque/unaltered/terminal, removals count keys not commands, clearNamespace walks namespace and reports total _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.7, 7.9_

- [ ] 13. Scripts and Script Registry
  - [ ] 13.1 Write `src/core/scripts/script-registry.ts`: hold Script source by name, bounded by Maximum Script Count, reject second registration under one name _Requirements: 8.1, 8.8, 8.10_
  - [ ] 13.2 Write `src/core/scripts/script-record.ts`: per-Redis-Instance map of loaded Script Identities, recordable and resettable _Requirements: 8.3, 8.6_
  - [ ] 13.3 Write `src/core/scripts/run-script.ts`: look up name (error if absent), load if not recorded (one round trip), EVALSHA, recover from `classify(error) === "script-missing"` with one reload+run, report other failures _Requirements: 8.2, 8.4, 8.5, 8.7, 8.9_
  - [ ] 13.4* Write `src/core/scripts/__tests__/run-script.test.ts`: first run loads once, recovery on classification not string matching, reset clears the record _Requirements: 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.9_

- [ ] 14. Exclusive Claims (locks)
  - [ ] 14.1 Write `src/core/claims/claim-options.interface.ts` (durationMs, acquisitionDeadlineMs, attemptCount, automaticExtension?: { maximumCount }, onLoss?), `src/core/claims/claim-handle.interface.ts` (resource, token from Random Source, expiresAt from serverInstant() + duration, extend(), release()) — automatic extension is **requested**, not assumed _Requirements: 9.1, 9.2, 9.3, 9.8, 9.10, 9.13_
  - [ ] 14.2 Write `src/core/claims/claim-scripts.ts` holding the three Lua sources: acquire `SET key token NX PX duration`, release `GET-compare-DEL`, extend `GET-compare-PEXPIRE` — carried over unchanged from reference _Requirements: 9.1_
  - [ ] 14.3 Write `src/core/claims/acquire-claim.ts`: issue acquire command, derive token from Random Source, derive expiry from serverInstant, handle acquisition retries with deadline and attempt bound, reject with `ClaimNotAcquiredError` distinguishing deadline from attempts, unextended claims expire and become available _Requirements: 9.1, 9.2, 9.3, 9.11, 9.12_
  - [ ] 14.4 Write `src/core/claims/automatic-extension.ts`: schedule extensions from injected Scheduler, bounded by Maximum Automatic Extension Count, invoke Claim Loss Handler on loss, cancel on release _Requirements: 9.7, 9.8, 9.9, 9.16_
  - [ ] 14.5* Write `src/core/claims/__tests__/claims.test.ts`: acquire/release/extend with token matching, loss handling on failed extend, automatic extension bounded and cancellable _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.12, 9.13_

- [ ] 15. The Socket Driver implementation
  - [ ] 15.1 Write `src/socket/drivers/socket/socket-redis.ts` implementing the eleven `RedisDriver` operations over the injected client factory, applying namespace to key positions in command descriptors, decoding replies by shape, never passing namespace to the client library _Requirements: 1.7, 4.4, 4.5, 5.2, 8.2, 8.5, 9.1, 15.10_
  - [ ] 15.2 Write `src/socket/drivers/socket/define-socket-redis.ts` using `defineFactory` with injected Clock, Scheduler, Random Source, Credential Source and client factory — each read at Driver construction, never re-read _Requirements: 1.10, 2.11, 9.16, 15.2, 15.3, 15.4_
  - [ ] 15.3* Write `src/socket/drivers/socket/__tests__/socket-redis.test.ts` with scripted client double: connection, command dispatch, batch dispatch, subscriber, scan pages, script load, claim acquisition _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 6.1, 6.2, 6.3, 6.4, 6.5, 7.1, 7.2, 7.3, 7.4, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9_

- [ ] 16. The Redis Surface
  - [ ] 16.1 Write `src/core/create-redis-surface.ts` — the one path every Command takes (design section 3): look up descriptor, guard for group support, apply namespace to keys, encode values, guard connection state, race deadline, decode reply by shape, strip namespace, return. Every bound, redaction and deadline is here _Requirements: 1.9, 2.1, 2.3, 2.8, 4.1, 4.2, 4.3, 4.4, 4.10, 5.1, 10.9, 12.4, 13.1, 13.4, 13.5, 13.6_
  - [ ] 16.2* Write `src/core/__tests__/redis-surface.test.ts`: the algorithm under different driver behaviours, state constraints, namespace application, deadline races, two instances with different namespaces over one driver partition keyspace _Requirements: 1.9, 2.1, 2.3, 2.8, 4.1, 4.2, 4.7, 4.10, 5.1_

- [ ] 17. Checkpoint: the Socket Driver, Null Driver, and Surface pass; 13 of 15 requirements complete

- [ ] 18. Published surface and conformance
  - [ ] 18.1 Write `src/core/index.ts` as explicit barrel naming each export and its module, no wildcard, including the three blocked symbols (`redisKeyed`, `redisModule`, `resolveRedis`) to be added when spec 013 lands _Requirements: 6.7_
  - [ ] 18.2 Write `src/index.ts` re-exporting a subset of core — the Redis Port Type, REDIS token, Clock, Scheduler, RandomSource tokens, ReadResult, DriverCapabilityReport, CredentialRef, CredentialSource, RedactionPolicy, every error class — and **not** the Drivers, the keyed definition or module (criterion 10.11, 10.12) _Requirements: 6.8, 10.11, 10.12_
  - [ ] 18.3 Write `src/conformance/driver-conformance-suite.ts`: a test harness running every Core Command Descriptor against any Driver implementation, verifying key/value handling and reply shapes — taken by Driver Authors to verify their implementations _Requirements: 10.7_
  - [ ] 18.4* Write `src/__tests__/vocabulary.test.ts`: no `keys` command, `flushdb` and `flushall` absent, no Redlock naming, `drivers` directory present, no process-global symbols, default key immutable at runtime, diagnostics name only selected drivers not all _Requirements: 3.5, 3.6, 3.7, 3.9, 7.6, 9.14, 9.15, 10.2, 10.4, 10.10, 10.14, 10.15, 14.8_

- [ ] 19. Checkpoint: root and core exports, conformance suite, and vocabulary gates pass

- [ ] 20. Workspace conformance and configuration
  - [ ] 20.1 Complete `package.json` (description, `"."` export, `"./core"` export to the keyed binding, `"./socket"` export for Socket Driver, `"./conformance"` export for Driver Authors — every version as `catalog:` reference, no literal versions, no `@nestjs/*` dependencies) _Requirements: 14.1, 14.2, 14.6, 14.7_
  - [ ] 20.2 Write `manifest.json` (`archetype: "platform"`, `Secrets: none`), complete `turbo.jsonc` (`tags: ["tier:lib"]`), write `tsconfig.json`, `tsdown.config.ts` (four entry points), `README.md` (naming the protocol as externally fixed, the Null Driver's claim caveat), `AGENTS.md` (recording the word `drivers`, Assumption 6's eight missing operations, Assumption 9's opt-in extension, Assumption 14's isolation scope) _Requirements: 10.1, 10.2, 10.3, 10.4, 10.6, 10.7, 11.4, 11.5, 14.1, 14.3, 14.4, 14.5_
  - [ ] 20.3* Write `src/__tests__/conformance.test.ts`: task names present, versions are catalog references, archetype and tier tag declared, no literal versions, no product/brand literals, no process but runner, no credential values in code, encryption verification required, test files in `__tests__` directories, all exports documented _Requirements: 10.1, 10.2, 10.3, 10.4, 10.6, 10.7, 11.1, 11.4, 11.5, 12.6, 12.8, 14.10, 14.11, 15.9, 15.10, 15.11_

- [ ] 21. Checkpoint: every wave green, 13 of 15 requirements complete, `pnpm build typecheck test format:check lint` all pass

- [ ] 22. The keyed binding — **BLOCKED on spec 013's `defineKeyed`, `resolveKeyed`**
  - [ ] 22.1 Write `src/core/redis-core.module.ts` declaring the Keyed Provider Definition over `defineKeyed` — one Key Entry for the Socket Driver (default) with default config, one for the Null Driver with no config, admitting Key Contributions from other modules _Requirements: 3.1, 3.3, 3.4, 6.1, 6.2, 6.5, 6.9, 10.3, 10.4, 10.13_
  - [ ] 22.2 Write `src/core/resolve-redis.ts` — `resolveKeyed(resolver, redisKeyed, key?, requires?)` returning a Redis Instance narrowed by `TRequired: readonly OptionalCommandGroup[]` for type-level capability checking, asserting the Driver satisfies required groups at resolution time, rejecting unknown driver identities with diagnostic naming the identity and known keys _Requirements: 3.4, 10.8, 10.16, 15.13_
  - [ ] 22.3 Write `src/core/redis-module.ts` — `redisModule` and `forFeature(name, instances)` defined as `defineModule({ imports: [redisModule], providers: [contributeKeys(...)] })` — _Requirements: 10.13, 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8, 15.9_

- [ ] 23. The generation scope — per-Key instance replacement
  - [ ] 23.1 Write `src/core/generation/redis-generation.interface.ts` and `src/core/generation/redis-generation.ts` — a helper to dispose and replace one Child Scope per Key, creating the new scope before disposing the old, answering the finding in requirements.md Discovery — published from root entry point as a plain helper, not a binding _Requirements: 3.8, 3.12_

- [ ] 24. Checkpoint: the keyed binding and generation scope pass; all 15 requirements complete

## Task Dependency Graph

```json
{
  "waves": [
    {
      "id": 0,
      "tasks": [
        "1.1",
        "1.2",
        "1.3",
        "1.4",
        "2.1",
        "2.4",
        "3.1",
        "3.2",
        "4.1",
        "5.1",
        "5.2",
        "8.1",
        "8.2",
        "8.3",
        "9.1",
        "9.2"
      ]
    },
    {
      "id": 1,
      "tasks": [
        "1.5",
        "2.2",
        "2.5",
        "2.7",
        "3.3",
        "4.2",
        "4.3",
        "4.4",
        "4.5",
        "5.3",
        "9.3",
        "9.4",
        "9.5",
        "9.6"
      ]
    },
    {
      "id": 2,
      "tasks": [
        "2.3",
        "2.6",
        "2.8",
        "7.1",
        "7.2",
        "7.3",
        "10.1",
        "10.2",
        "11.1",
        "11.2",
        "11.3",
        "11.4",
        "12.1",
        "12.2",
        "13.1",
        "13.2",
        "13.3",
        "13.4",
        "14.1",
        "14.2",
        "14.3",
        "14.4",
        "14.5",
        "15.1",
        "15.2",
        "15.3"
      ]
    },
    {
      "id": 3,
      "tasks": ["10.3", "12.3", "12.4", "16.1", "16.2", "18.1", "18.2", "18.3", "18.4"]
    },
    {
      "id": 4,
      "tasks": ["20.1", "20.2", "20.3"]
    },
    {
      "id": 5,
      "tasks": ["22.1", "22.2", "22.3", "23.1"]
    }
  ]
}
```

## Execution Log

| Task | Criteria | Command | Exit | Evidence |
| ---- | -------- | ------- | ---- | -------- |

## Notes

### Checkbox states

`[ ]` not started · `[~]` queued · `[-]` in progress · `[x]` complete. An execution agent flips these as it works; `tasks.md` is a live state store, so a later regeneration of this plan preserves any marker that is not `[ ]`.

### Optional tasks

A `*` immediately after the closing bracket marks a task optional. Every test sub-task carries one: tests are real work and still carry a traceability trailer, but the plan must remain shippable without them. No top-level task is optional.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, numeric references only. Parent and Checkpoint tasks carry no trailer. The union of all trailers covers all 167 criteria of `requirements.md`.

### Criteria covered by optional tasks only

Criteria 15.9 and 15.10 are covered only by optional task 20.3 (`pnpm test` and `pnpm build` with no external runtime dependency on `"."` entry point). Skipping that task leaves those criteria unverified, which is the shape the criteria own — the test and build are part of the definition of "this works".

### The three blocked seams, and what a green run means before they land

| Blocked on                  | Exists?                                    | Tasks | Requirements affected |
| --------------------------- | ------------------------------------------ | ----- | --------------------- |
| `defineKeyed` (spec 013)    | No — no `packages/os/container/src/keyed/` | 22.1  | 3 (5 criteria)        |
| `resolveKeyed` (spec 013)   | No — same                                  | 22.2  | 10 (1 criterion)      |
| `contributeKeys` (spec 013) | No — same                                  | 22.3  | 15 (9 criteria)       |

Checkpoint 21 is the honest milestone: the member builds, typechecks, lints and tests green with **13 of 15 requirements complete**. That green must not be read as the spec being done. Requirements 3 and 10 are the case worth stating twice: criterion 3.1 declares the keyed binding (tasks 22.1); criterion 10.13 allows Key Contributions (task 22.3); criteria 3.3, 3.4, 3.8, 10.3, 10.4 are builable in task 22.1 by construction; criterion 10.13 is task 22.3. So Requirement 3 does not exist until task 22.1 and task 22.3. Requirement 10's criterion 10.13 does not exist until task 22.3, and Requirements 15's keyed-dependent criteria do not exist until task 22.3.

### Why two drivers and the surface are not split into a smaller task

Tasks 7, 8, 15 write complete Drivers and the Surface. Splitting task 15 further would create tasks smaller than a reviewable unit — the Socket Driver is 11 operations applied to 62 Commands under 13 bounds; that is one commit and one review. Similarly, task 16 walks every Command through namespace and deadline and decoding — it is one algorithm, split by structure into the one function where every bound lands, and that is one commit and one review.

### Excluded by rule

No task in this plan is a user-acceptance session, a deployment, a benchmark run, a manual QA pass, a training or documentation activity, a business-process change, or marketing. No task gathers performance metrics; task 20.3 asserts a bound (no external dependency at `"."` entry point), which is a performance _test_. Task 9.6 (connection establishment under test) and task 15.3 (Socket Driver under scripted double) are tests that use a test double to advance time without wall-clock suspension, per criterion 15.5–15.8.

### Workspace resolution

The Socket Driver (tasks 15.1, 15.2, 15.3) declares a dependency on an external Redis client library. Per `.agents/rules/versions.md`, every version lives in `pnpm-workspace.yaml` catalogs. **The catalog entry for that client library is out of scope for this plan** — it is the responsibility of `dependency-steward` to add the entry before these tasks run. Until that entry exists, `pnpm install` will fail workspace-wide if any member tries to reference it. The Socket Driver tasks assume the catalog entry exists and that it can be referenced via `catalog:` at the top level. Practically, `dependency-steward` creates the entry in wave -1 (logically before everything), so the Socket Driver in wave 2 finds it already present.

### Deferred, and where it is recorded

Requirements.md's Out of scope defers an HTTP Driver, cluster and sentinel topologies, a rate-limiter service, streams, a tag index, an offline command queue, a NestJS entry point, a React entry point, reading any credential value, and setting/rotating one. None appears in this plan. None corresponds to an uncovered criterion — they were never given criteria. Open Question 3 records what lives in the Socket Driver's config but is supplied from composition. Open Question 5 records the Clock's identity. Open Question 12 records what a test double does not cover for the client library itself.
