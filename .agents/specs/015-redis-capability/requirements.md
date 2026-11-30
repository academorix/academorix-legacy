# Requirements Document

## Intake

**Normalized problem statement.** Several members this repository has planned — a cache with a shared backend, a session store, a queue, a rate limiter, a lock — each need the same thing: a connection to a Redis-protocol server, held for the life of a process, with more than one such connection configured independently. Nothing in this repository provides that, and the reference implementation's answer resolves those connections through a `MultipleInstanceManager` that ADR-0038 removed, with one process-global `Symbol.for` token per connection name, no bound on connection establishment, no bound on a command issued against a connection that has dropped, and a lock documented as Redlock that is a single-instance lock.

**Risk class:** critical. A Redis connection carries a credential, and the reference's observability path emits every command's arguments verbatim into an event payload (`command-interceptor.service.ts:81-86`) — so a session token, a password hash and a personal identifier reach a log through the capability's own instrumentation. The second reason is data loss rather than disclosure: an Exclusive Claim is what other members will use for mutual exclusion, and the reference's default `autoExtend: true` with an uncleared `setInterval` (`lock.service.ts:78-91`) turns a crashed holder's lock into a permanent one, which is a liveness failure that cannot be recovered without operator action. Every claim under Current behaviour below therefore carries a Sources row.

**Lifecycle path:** full spec, both review gates. `spec-design` and `spec-tasks` both run. No shortcut is taken for size: this is the fifth instance of the driver archetype and the first one whose port reaches a credentialled network service.

## Discovery

### Current behaviour

Nothing in this repository connects to a Redis-protocol server. `packages/os/` holds `cache`, `container`, `contracts`, `metadata` and `testing`; no member opens a socket to anything, and `pnpm-workspace.yaml` declares no catalog entry for a Redis client library, for `@nestjs/*`, or for an HTTP Redis SDK.

Spec 014 put a Redis Driver for the Cache Package explicitly **out of scope** — "it needs an external dependency, a catalog entry and a running process, and Requirement 11 requires the suite to need no process but the runner. Revive as its own spec" (`.agents/specs/014-cache-capability/requirements.md:106`). This is that spec, and it is the first member in the family that must answer the question spec 014 deferred: what a package that reaches a real server owes, when every sibling's suite must still start nothing.

The reference implementation at `/Users/akouta/Projects/old/!New Folder With Items/redis` is a complete package from the previous-generation codebase, read in full for this document. Its shape:

- `RedisManager extends MultipleInstanceManager<IRedisClient>` resolves **N independently-configured named connections**, each connection's config carrying a `driver` discriminator, with `getDefaultInstance()` reading `config.default`.
- Two implementations under a directory named **`backends/`** — a socket client over a TCP library (standalone, sentinel and cluster modes) and an HTTP client over a REST SDK.
- `IRedisClient` publishes roughly **ninety** commands, of which the HTTP implementation throws on four.
- `getRedisClientToken(name)` mints **one `Symbol.for` token per connection name**; `RedisModule.forRoot` then synthesises one provider per configured name and exports each.
- Distributed primitives — locks, two limiters, streams, serializers, a health indicator — live under `src/nestjs/`, not under `src/core/`.

### Eighteen defects found in the reference, each of which a criterion below closes

Each was read in the source, not inferred. Paths are relative to the reference directory named above.

| #   | Defect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Where                                                                                                             | Closed by                         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| 1   | **Connection establishment has no deadline, and losing the error listener can end the process.** `waitReady` resolves on `ready` and rejects on `error` with no timer, so a server that accepts the socket and never completes the handshake hangs composition forever. `onReady` then calls `client.off('error', onError)`, leaving the client with no `error` listener — a later socket error on a Node event emitter with no `error` handler is an uncaught exception.                                                                                                                                      | `backends/ioredis/ioredis.backend.ts:226-239`                                                                     | Requirement 1                     |
| 2   | **A command against a dropped connection never settles.** `maxRetriesPerRequest` is set to `null` whenever `retry.retries` is undefined, which means retry without limit; no `commandTimeout` default is supplied. A caller's read issued while the server is down neither resolves nor rejects.                                                                                                                                                                                                                                                                                                               | `backends/ioredis/ioredis.backend.ts:161-164`                                                                     | Requirement 2                     |
| 3   | **Reconnect backoff has no ceiling and no jitter.** `reconnect()` computes `baseDelay * multiplier ** attempt` with no cap, and the library-level `defaultRetryStrategy` caps at 2s with no randomisation — so every client in a fleet retries in lockstep after a shared outage.                                                                                                                                                                                                                                                                                                                              | `manager/redis-manager.service.ts:261`, `backends/ioredis/ioredis.backend.ts:31`                                  | Requirement 2                     |
| 4   | **"Is the connection active" reports whether the instance is cached.** `isConnectionActive` returns `hasInstance(name)`; `healthCheck` returns `false` for a missing connection, an auth failure and a dropped socket alike, swallowing the error. A caller cannot tell a misconfiguration from an outage.                                                                                                                                                                                                                                                                                                     | `manager/redis-manager.service.ts:202-220`                                                                        | Criteria 1.9, 2.10                |
| 5   | **A failed disconnect is reported as a disconnect, and the client is forgotten anyway.** `disconnect()` emits `DISCONNECTED` with the error message as the "reason" and calls `forgetInstance` in `finally`, so a socket that did not close is dropped from the manager's record. The socket stays open and nothing holds it.                                                                                                                                                                                                                                                                                  | `manager/redis-manager.service.ts:151-167`                                                                        | Criteria 3.10, 3.11               |
| 6   | **The base class's driver dispatch is dead code that throws.** `createDriver` throws "connections are async"; `createDriverAsync` throws "not registered" unconditionally. Every implementation must arrive through `extend()`, and only the framework-adapter module calls it — so the core module composed with the socket driver's name resolves nothing and fails at first command.                                                                                                                                                                                                                        | `manager/redis-manager.service.ts:118-130`, `nestjs/nest-redis.module.ts:65-72`                                   | Requirement 10                    |
| 7   | **Registration is a side effect of resolving a global symbol.** The adapter module registers the socket implementation inside a provider keyed by `Symbol.for('NEST_REDIS_ALL_BACKENDS_REG')` whose only value is the string `'registered'`. If nothing resolves that provider, no implementation is registered.                                                                                                                                                                                                                                                                                               | `nestjs/nest-redis.module.ts:59-72`                                                                               | Criteria 10.15, 3.4               |
| 8   | **One process-global token per connection name.** `getRedisClientToken` returns `Symbol.for('REDIS_CLIENT:' + name)`, so two independently composed hosts in one process share a token; `forRoot` then makes the exported token set a function of configuration, and a connection literally named `default` collides with the default token.                                                                                                                                                                                                                                                                   | `utils/get-redis-client-token.util.ts:28-31`, `redis.module.ts:50-79`                                             | Criteria 3.4, 3.5                 |
| 9   | **The default connection is mutable at runtime, through a cast.** `setDefaultInstance` writes `(this.config as { default: string }).default = name`, so one caller changes which connection every other consumer resolves, after composition.                                                                                                                                                                                                                                                                                                                                                                  | `manager/redis-manager.service.ts:106-108`                                                                        | Criteria 3.6, 3.7                 |
| 10  | **The port promises operations a driver cannot perform, and the gap is a call-time throw naming a different driver.** The HTTP implementation throws on `watch`, `subscribe`, `psubscribe` and a transaction's `discard`, each message advising the reader to "use ioredis". Nothing declares the gap before the call.                                                                                                                                                                                                                                                                                         | `backends/upstash/upstash.client.ts:672-709`                                                                      | Requirement 10                    |
| 11  | **The canonical lock recipe is silently unsafe on the HTTP driver.** `set()` tests `options.ex` first and returns, so `SET key value NX EX 30` becomes `SETEX` with the `NX` dropped — the acquisition always succeeds. `XX` is separately emulated as `exists` then `set`, a check-then-set presented as Redis's own atomic conditional write.                                                                                                                                                                                                                                                                | `backends/upstash/upstash.client.ts:58-77`                                                                        | Criteria 10.9, 9.1                |
| 12  | **A transaction discards its per-command errors.** Both implementations' `exec` map `([_err, value]) => value`, so a transaction in which one command failed returns a value list indistinguishable from complete success; `null` is returned both for an abandoned watch and for an empty transaction. `watch()` with an empty key list returns `'OK'` without issuing anything.                                                                                                                                                                                                                              | `backends/ioredis/ioredis.client.ts:636-653`                                                                      | Requirement 5                     |
| 13  | **A subscription is returned before it is subscribed, and a failed subscribe is reported as a subscribe.** The constructor fires `void this.subscribeAll(list)`; its `catch` emits a `subscribe` event with `count: 0`. Messages published between construction and the completed subscribe are lost with no signal.                                                                                                                                                                                                                                                                                           | `backends/ioredis/ioredis.subscriber.ts:62`, `:119-134`                                                           | Criteria 6.1, 6.2                 |
| 14  | **Subscriber connections are unbounded and never released by the manager.** Each `subscribe()` call constructs a fresh client through `subscriberFactory()` with no registry and no ceiling; `disconnectAll()` closes only the publishers. `removeAllListeners()` clears handlers and leaves the socket open. On a cluster, the factory builds a standalone client against node 0 only.                                                                                                                                                                                                                        | `backends/ioredis/ioredis.client.ts:665-672`, `ioredis.backend.ts:120-133`                                        | Criteria 6.6, 6.7, 6.5            |
| 15  | **Message payloads are coerced and the type parameter is a lie.** `parseMessage` JSON-parses every message and falls back to the raw string, so the payload `"123"` arrives as the number 123; listener errors are swallowed by design. The same fallback in `deserializeValue` makes a stored JSON `null` and a missing key both `undefined`.                                                                                                                                                                                                                                                                 | `backends/ioredis/ioredis.subscriber.ts:180-197`, `utils/serialize.util.ts:27-34`                                 | Requirement 13, criteria 6.3, 6.4 |
| 16  | **Key namespacing is delegated to the client library, and the reported count is a queue length.** `keyPrefix` is passed into the library's own options, which does not apply it to enumeration results — so a scan-then-delete loop operates on differently-prefixed keys. `flushTag` loads a whole tag set with `SMEMBERS`, queues one delete per member, ignores every per-command outcome, and returns and logs the number of commands queued as the number of keys deleted. `buildKey` substitutes without escaping, so `{tenant}` = `a:b` and `{tenant}` = `a` with a second segment `b` produce one key. | `backends/ioredis/ioredis.backend.ts:159`, `tags/tag-manager.service.ts:74-98`, `utils/key-builder.util.ts:37-52` | Requirements 4, 7                 |
| 17  | **Scripting always pays two round trips, detects its recovery case by string matching, and its reset resets nothing.** `register` hashes the source locally and never loads the script, so the first run is always `EVALSHA` → `NOSCRIPT` → `EVAL`; the recovery branch is `errorMessage.includes('NOSCRIPT')`; `flush()`'s body is a log line under a docstring that says it clears the cached hashes.                                                                                                                                                                                                        | `scripts/script-registry.service.ts:53-57`, `:94`, `:120-124`                                                     | Requirement 8                     |
| 18  | **The lock is documented as Redlock, acquires against one connection, extends itself forever by default, and never tells the holder it lost the lock.** `acquire` takes a single `manager.connection()`; `autoExtend` defaults to `true` and installs an uncleared `setInterval` at a third of the TTL, so an abandoned lock result is a permanent lock plus a live process handle; `extend()` updates `expiresAt` without checking the script's return; the extend timer's `catch` clears itself silently; and an exhausted attempt count and an elapsed timeout raise the same `LockTimeoutError`.           | `nestjs/locks/lock.service.ts:4`, `:63-91`, `:97-101`, `:112-118`                                                 | Requirement 9                     |

Three further observations that are not numbered defects because they are placement rather than behaviour, and each drives a scope decision below:

- **The root entry point re-exports everything.** `src/index.ts` re-exports from `./core`, `./nestjs` **and** `./react`, so importing the package pulls the framework adapter, the socket library and React into any consumer's module graph. ADR-0037 Decision 5's subject exactly.
- **The capability lives in the framework adapter.** Locks, both limiters, streams, serializers and the health indicator are under `src/nestjs/` and import `@nestjs/common` directly; a consumer not using that framework gets no lock at all.
- **The package implements two other packages' ports inside itself.** `core/cache/redis-cache.store.ts` and `core/transport/redis-event-transport.ts` make this package a producer of the cache and events capabilities rather than a capability of its own.

**Commands MUST be defined using defineConsoleCommand from @stackra/console.** Each capability publishes a Command Table, and every CLI command the Redis Package contributes to the console uses the registration mechanism spec 030 defines. A command outside that table cannot be invoked, which is the same constraint the keyed binding applies to drivers: there is one registration, and it is total.

### Whether `MultipleInstanceManager` survives the collapse to `defineKeyed`

This member is the family's clearest N-named-instances case, so it is the strongest available test of ADR-0038 Decision 2's claim that one verb covers both shapes. Read against the reference, **the claim holds for resolution and fails for three lifecycle operations.**

The reference conflates two axes in one class: _which implementation_ (a `driver` discriminator inside each connection's config) and _which named connection_ (`main`, `cache`, `sessions` — N of them, several possibly sharing one implementation). Spec 013's Key Table is a single map from Key to Key Entry, and a Key Entry records a Driver's Token Identity **and** that Key's Driver Configuration — so a named connection is a Key, its implementation is that Key's Driver, and its host and credential are that Key's Driver Configuration. Two Keys naming one Driver with different configurations is spec 013's Requirement 3 verbatim. The reference's two-level dispatch collapses to one level with nothing lost, and the eight-line `getRedisClientToken` plus the configuration-shaped provider list of defect 8 disappear into one Keyed Token.

What does **not** survive, recorded as a finding rather than worked around:

| Reference operation                                           | `defineKeyed` equivalent                                             | Verdict                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setDefaultInstance(name)`                                    | none — the Default Key is fixed at definition                        | **Loss, and worth taking.** Defect 9 is the same operation seen as a bug. Criterion 3.7 makes publishing it a gate failure.                                                                                                                                 |
| `extend(driver, factory)`                                     | `contributeKeys` at composition time (spec 013 Req. 5)               | **Equivalent, and better** — defect 7's resolution-order dependency cannot be expressed. Criterion 10.15 forbids the runtime form.                                                                                                                          |
| `forgetInstance(name)` / `purge()` / `getResolvedInstances()` | none — spec 013 criterion 6.6 makes such an operation a gate failure | **Genuine collision.** Per-connection reconnect is the reference's most-used lifecycle operation and its only expressible form under `defineKeyed` is spec 013 criterion 6.5's Child Scope. Criteria 3.8 and 3.9 adopt that; Assumption 4 records the cost. |

The finding for ADR-0038 is therefore narrow and specific: **Decision 2's collapse is sound, but a keyed capability whose instances hold an operating-system resource needs a documented answer to "replace one instance without disposing the resolver", and spec 013 answers it with a Child Scope rather than with silence.** Nothing here asks ADR-0038 to change.

### Repository topology

- `packages/os/redis/` — this member, proposed scope `@stackra/redis`, tag `tier:lib`, archetype `platform`. It does not exist; see Assumption 1 on whether `redis` is the member's name.
- `packages/os/cache/` — scaffolded, placeholder content only; owns the Cache Port Type this member's Out of scope list would later contribute a Key Entry for.
- `packages/os/container/` — publishes the definition verbs; no `src/keyed/` directory exists.
- `packages/os/contracts/` — subject-grouped, holding `container`, `di`, `diagnostics`, `discovery`, `lifecycle`, `token`. No Redis subject, and criterion 10.1 keeps it that way per ADR-0035.
- `pnpm-workspace.yaml` — the catalogs this member must add an entry to before it can depend on a client library.

### Dependencies

- `@stackra/container` publishes `defineToken`, `defineValue`, `defineClass`, `defineFactory`, `defineProvider`, `Scope`, the decorators and the Awilix engine **today**. `defineKeyed` and `contributeKeys` **do not exist**: there is no `packages/os/container/src/keyed/`. Assumption 2 names which requirements depend on them.
- **This member is the first in the family that needs an external runtime dependency.** A Redis client library requires a catalog entry in `pnpm-workspace.yaml` per `.agents/rules/versions.md`; no such entry exists today, and this document deliberately names no version — adding the entry is a task, and choosing the library is `design.md`'s.
- `pnpm-workspace.yaml` declares no `@nestjs/*` catalog entry in any catalog, which is the in-repo ground for criterion 14.7.
- A Connection Credential is required by the Socket Driver. `.agents/rules/secrets.md` records that no service in this repository declares an application secret today and that the vault layout for one is declared but not yet consumed. Requirement 12 requires a Connection Credential to be **declared**; setting its value is a human's job, and no value appears in this document.

### Ownership

- `package-steward` — the member's layout, barrels and export subpaths, and criterion 14.9's separate driver entry point.
- `architecture-guardian` — criterion 10.1's ADR-0035 placement, criteria 10.11 and 10.12's ADR-0037 Decision 5 boundary, and the tier direction.
- `dependency-steward` — the catalog entry the client library needs.
- `test-engineer` — Requirement 15, and specifically criterion 15.7's "no process but the test runner" against a member whose subject is a network service.
- The repository owner — Assumption 1's member-name question and the scope decisions recorded in Out of scope below.

### Constraints

- `apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md` and its Amendment 1 — `MultipleInstanceManager` is not ported; driver resolution is a keyed binding; the Port Type is named for the capability.
- `apps/academorix/docs/src/plans/os-package-roadmap.mdx:208` — ADR-0038's reference table omits six packages that do extend the base, `redis` among them. The roadmap, not the ADR, is the authority for that membership.
- Spec 013 — owns `defineKeyed`, the Key Table, the Child Scope answer of Requirement 6, and the word `drivers` (criteria 7.1–7.5) and the capability-named Port Type (criteria 7.6–7.7).
- Spec 014 Requirement 6 — the driver-package archetype: one Keyed Provider Definition, a `drivers` directory, a root entry point that binds nothing, Key contribution from a second module. Spec 014 Requirement 10 — the workspace terms. Spec 014 Requirement 11 — the determinism obligations. Inherited, not restated.
- Spec 016 Requirement 10 — the Driver Capability Report, and Requirement 12 — the credential obligations. Requirement 10 below is this member's instance of the first; Requirement 12 below is its instance of the second, plus the argument-redaction criteria the reference's defect requires.
- ADR-0036 — the `platform` archetype. ADR-0037 Decision 5 — the root export binds nothing. ADR-0035 — the Port Type belongs to this package. ADR-0024 and `.agents/rules/workspace-layout.md` — a `packages/os/*` member is admitted by "would a different product need this verbatim", and carries no product or brand literal.
- `.agents/rules/secrets.md`, `.agents/rules/versions.md`, `.agents/rules/task-vocabulary.md`.

### Sources

| Source                                                                                        | Fact it established                                                                                                                          |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `ls .agents/specs/`                                                                           | Specs 013, 014, 016–018, 020–022 exist; no 015 and no 019                                                                                    |
| `.agents/specs/014-cache-capability/requirements.md:106`                                      | A Redis Driver was put out of scope for the Cache Package with "revive as its own spec"                                                      |
| `.agents/specs/013-keyed-provider-resolution/requirements.md:214-253`                         | Requirement 5's Key Contribution and Requirement 7's `drivers` word and capability-named Port Type                                           |
| `.agents/specs/013-keyed-provider-resolution/requirements.md:228-239`                         | Requirement 6: a Keyed Instance is released by its resolver; criterion 6.5's Child Scope; criterion 6.6's prohibition                        |
| `.agents/specs/016-queue-capability/requirements.md:342-387`                                  | The Driver Capability Report shape and the Broker Credential criteria this member's Requirements 10 and 12 instance                          |
| `grep -n "redis" apps/academorix/docs/src/plans/os-package-roadmap.mdx`                                  | `redis` extends the base class and is absent from ADR-0038's table; the roadmap records the correction                                       |
| `apps/academorix/docs/src/plans/os-package-roadmap.mdx:318-325`                                          | `not-built-yet.md` and `module-boundary.md` govern a different repository and are not adopted here                                           |
| `grep -n -i "redis" apps/academorix/docs/src/adr/0007-*.md`                                              | ADR-0007 lists `cache` and does **not** list `redis` — the mismatch Assumption 1 records                                                     |
| `grep -n "nestjs\|ioredis\|upstash\|redis" pnpm-workspace.yaml`                               | No catalog entry for any of them, in any catalog — the ground for criterion 14.7 and for the catalog obligation of criterion 14.2            |
| `find packages/os/container/src -name "*.ts"` (via spec 014's Sources, re-checked)            | No `keyed/` directory; `defineKeyed` and `contributeKeys` do not exist                                                                       |
| Reference `manager/redis-manager.service.ts`                                                  | `extends MultipleInstanceManager<IRedisClient>`; defects 3, 4, 5, 6, 9                                                                       |
| Reference `backends/ioredis/ioredis.backend.ts`                                               | Defects 1, 2, 3, 14, 16; a directory named `backends/`; standalone, sentinel and cluster in one implementation                               |
| Reference `backends/ioredis/ioredis.client.ts`                                                | Roughly ninety commands; a batch surface of 17 and a transaction surface of 13; defect 12                                                    |
| Reference `backends/ioredis/ioredis.subscriber.ts`                                            | Defects 13, 14, 15                                                                                                                           |
| Reference `backends/upstash/upstash.client.ts`                                                | Defects 10, 11 — four call-time throws naming another driver, and the dropped `NX`                                                           |
| Reference `utils/get-redis-client-token.util.ts`, `redis.module.ts`                           | Defect 8; `global: true`; one provider and one export per configured connection name                                                         |
| Reference `nestjs/nest-redis.module.ts:59-72`                                                 | Defects 6 and 7 — the only registration of the socket implementation, keyed by a process-global symbol                                       |
| Reference `nestjs/locks/lock.service.ts`                                                      | Defect 18 — the Redlock claim, the single connection, the default self-extension, the unchecked extend                                       |
| Reference `scripts/script-registry.service.ts`                                                | Defect 17                                                                                                                                    |
| Reference `tags/tag-manager.service.ts`, `utils/key-builder.util.ts`                          | Defect 16 — the `SMEMBERS`-then-delete read, the queue-length count, the unescaped substitution                                              |
| Reference `observability/command-interceptor.service.ts`, `grep -rn "CommandInterceptor" src` | Command arguments emitted verbatim; the interceptor is exported from three entry points and called by nothing — a listener with no publisher |
| Reference `src/index.ts`                                                                      | The root entry point re-exports `./core`, `./nestjs` and `./react`                                                                           |
| Reference `constants/defaults.constant.ts:20,29`                                              | Two adjacent defaults in two units — a lock TTL in milliseconds beside a limiter timeout in seconds                                          |

## Introduction

The Redis Package gives a caller one way to reach a Redis-protocol server, one way to configure more than one such server independently, and one way to change which implementation reaches it without changing a call site. It is the fifth member built on the driver archetype spec 014 established, and the first whose instances hold an operating-system resource and a credential — so it is the member that has to answer what the four before it could defer: what happens when the thing behind the port is not there.

The Redis protocol is an externally fixed contract, and this is the one place where INCOSE's solution-free rule admits a named technology. `Redis` is the capability, not a chosen library: no criterion below names a client library, a transport or a vendor, and which implementations ship is a scope decision recorded in this section rather than a property of the port.

**Users.**

- **Consumer Author** — writes the code that issues Commands, opens Subscriptions and takes Exclusive Claims.
- **Composition Author** — declares which Redis Instances exist, which Driver answers for each, and each Driver's configuration.
- **Driver Author** — writes a Driver for a transport or topology this spec does not ship.
- **Reviewer** — checks this member against the archetype, and checks Requirement 12 against `.agents/rules/secrets.md`.

**Business outcome.** A member that needs a shared, out-of-process data structure gets one, with the failure of the thing it depends on expressed as a bounded, named error rather than as a request that never returns.

**In scope.** Connection establishment under a deadline and the Connection State that follows from it; bounded command settlement and bounded reconnection; N independently-configured Redis Instances behind one Keyed Token; per-Instance key namespacing; Command Batches and Transactions with per-command outcomes; Subscriptions with a bounded lifetime; bounded keyspace enumeration; Script loading and identity per Instance; Exclusive Claims against one Instance; the Socket Driver and the Null Driver; the Driver Capability Report that segments the port; Connection Credential declaration and diagnostic redaction; Value encoding fidelity; console command registration and the Command Table; the member's conformance to this repository's terms.

**Out of scope.** Each entry carries its reason and, where the reason is "later", its revival trigger. Every one of them is one Key Entry or one Key Contribution against an unchanged port — no port change and no call-site change, per spec 013 Requirement 5.

- **A Driver over a request-per-batch transport** (the reference's HTTP implementation) — its capability gap is real and Requirement 10 makes it expressible, but shipping it now means shipping a Driver that fails four Optional Command Groups before any Driver has demonstrated satisfying them. **Revival trigger:** a consumer that must run in a runtime with no outbound socket. It arrives as one Key Entry and one Driver Capability Report.
- **Cluster and sentinel topologies** — defect 14 shows the reference got the cluster subscriber wrong by building a standalone connection to one node, and multi-key Commands across slots are a different correctness story that deserves its own criteria. **Revival trigger:** the first deployment with more than one Redis master. Each arrives as its own Key Entry.
- **A Redis Driver contributed into another package's Keyed Token** — the Cache Package's, the Queue Package's, a session store's. The reference built the cache store and the events transport _inside_ the Redis package, which inverts the direction: this member owns the Redis Port Type, and a Driver over it belongs to the spec of the capability being driven. **Revival trigger:** each of those specs, once this member's port exists.
- **Rate limiters, streams and a tag index** — the reference ships two limiters, a stream producer and consumer, and a tag manager. A limiter is `rate-limit`'s capability, a stream is a queue's, and a tag index is the Cache Package's Requirement 12, already specified. Each is a consumer of this port, not a part of it.
- **An offline Command queue** — holding Commands while a Connection is Interrupted and replaying them on reconnect. Criterion 2.8 rejects instead, because a replayed non-idempotent Command is a correctness question this member cannot answer for its callers. **Revival trigger:** a consumer that can state its Commands are idempotent.
- **A `nestjs` entry point** — `pnpm-workspace.yaml` declares no `@nestjs/*` catalog entry in any catalog, so such an entry point could not reference its dependency through a catalog entry as `.agents/rules/versions.md` requires. This is this spec's own decision on in-repo ground; criterion 14.7 states it as a gate.
- **A React entry point** — ADR-0037 Decision 5 admits the shape, and no consumer in this repository exists.
- **Setting, rotating or reading any Connection Credential value** — a human's job, per `.agents/rules/secrets.md`.

**Measurable success.** Criteria 2.1, 2.2 and 2.3 together — every Command settles within its Command Deadline, an elapsed deadline is a named rejection, and a Command against a Closed Connection is a named rejection — are what "this worked" means, because defects 1 and 2 show that a Redis client whose failure mode is "never returns" makes every consumer's timeout its own problem. Criterion 12.4 is the second measure: a diagnostic naming a Command reports that Command's name and omits its arguments. Criterion 15.7 is the third: the test task completes with no process but the test runner.

## Glossary

| Term                              | Definition                                                                                                                                                                                                                                                                                   |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Redis Package                     | The workspace member this spec specifies, published from this repository's platform tier.                                                                                                                                                                                                    |
| Redis Port Type                   | The type the Redis Package's Keyed Token resolves to — the contract every Driver satisfies and every Consumer Author programs against. Spec 013's Port Type, for this capability.                                                                                                            |
| Redis Surface                     | The part of the Redis Package's published surface through which a Consumer Author issues Commands, submits Command Batches and Transactions, opens Subscriptions, enumerates keys, runs Scripts and takes Exclusive Claims. The exact string used after `THE` for operation behaviour below. |
| Redis Instance                    | What one Key of the Redis Package's Keyed Provider Definition selects, within one resolver — one Connection and the configuration that established it. Spec 013's Keyed Instance, for this capability.                                                                                       |
| Connection                        | The channel one Redis Instance holds to a Redis-protocol server.                                                                                                                                                                                                                             |
| Connection State                  | One of Establishing, Established, Interrupted, Closing or Closed, recorded by the Redis Surface for one Redis Instance.                                                                                                                                                                      |
| Establishment Deadline            | A count of milliseconds, taken from a Driver Configuration, after which a Connection that has not reached Established is treated as having failed to establish.                                                                                                                              |
| Connection Failure Handler        | The function the composition records, invoked with a Connection's reported failure.                                                                                                                                                                                                          |
| Reconnect Sequence                | The ordered series of Reconnect Attempts the Redis Surface performs for one Redis Instance whose Connection State became Interrupted.                                                                                                                                                        |
| Reconnect Attempt                 | One attempt within a Reconnect Sequence to return a Connection to Established.                                                                                                                                                                                                               |
| Backoff Delay                     | The duration the Redis Surface waits before one Reconnect Attempt.                                                                                                                                                                                                                           |
| Backoff Ceiling                   | A count of milliseconds, taken from a Driver Configuration, that no Backoff Delay exceeds.                                                                                                                                                                                                   |
| Maximum Reconnect Attempt Count   | The number of Reconnect Attempts one Reconnect Sequence performs before the Redis Surface records that Redis Instance's Connection State as Closed.                                                                                                                                          |
| Random Source                     | The injected dependency from which the Redis Package draws every random value.                                                                                                                                                                                                               |
| Clock                             | The injected dependency from which the Redis Package reads the current instant.                                                                                                                                                                                                              |
| Command                           | One named operation the Redis Port Type publishes, together with its arguments.                                                                                                                                                                                                              |
| Core Command Set                  | The Commands every Driver the Redis Package's Key Table records satisfies.                                                                                                                                                                                                                   |
| Optional Command Group            | A named group of Commands a Driver either satisfies in full or does not satisfy — for example the group containing the Subscription Commands, or the group containing the Transaction Commands.                                                                                              |
| Driver Capability Report          | What the Redis Package publishes for one Driver: which Optional Command Groups that Driver satisfies.                                                                                                                                                                                        |
| Command Deadline                  | A count of milliseconds, taken from a Driver Configuration or supplied with one Command, within which that Command settles.                                                                                                                                                                  |
| Command Batch                     | An ordered collection of Commands a Consumer Author submits together, whose Commands are submitted before the outcome of the first is awaited and whose outcomes are reported per Command.                                                                                                   |
| Transaction                       | An ordered collection of Commands a Consumer Author submits together and that the server applies without interleaving another client's Command.                                                                                                                                              |
| Optimistic Watch                  | A declaration, naming one or more keys, that a subsequent Transaction is abandoned if any named key changed after the declaration.                                                                                                                                                           |
| Subscription                      | A registration against one Redis Instance that delivers each Message published to any Subscription Channel that Subscription names.                                                                                                                                                          |
| Subscription Channel              | One named channel or channel pattern a Subscription names.                                                                                                                                                                                                                                   |
| Message                           | One payload a Subscription's Driver delivers for one Subscription Channel.                                                                                                                                                                                                                   |
| Message Handler                   | A function a Consumer Author registers on a Subscription, invoked with each delivered Message.                                                                                                                                                                                               |
| Subscription Failure Handler      | The function the composition records, invoked with an error a Message Handler raised or a Subscription reported.                                                                                                                                                                             |
| Maximum Subscription Count        | The number of Active Subscriptions one Redis Instance holds before opening a further Subscription is refused.                                                                                                                                                                                |
| Instance Namespace                | A string one Key Entry records, applied by the Redis Package to every key-bearing argument of every Command that Key's Redis Instance receives.                                                                                                                                              |
| Enumeration                       | The operation that reports part of the set of keys one Redis Instance holds, together with an Enumeration Cursor.                                                                                                                                                                            |
| Enumeration Page                  | The keys one Enumeration reports in one result.                                                                                                                                                                                                                                              |
| Enumeration Page Size             | The number of keys an Enumeration Page records at most, supplied with that Enumeration.                                                                                                                                                                                                      |
| Enumeration Cursor                | The value the Redis Surface reports with one Enumeration Page and that a Consumer Author supplies to continue that Enumeration.                                                                                                                                                              |
| Enumeration Deadline              | A count of milliseconds within which one Enumeration reports an Enumeration Page.                                                                                                                                                                                                            |
| Script                            | A server-side program a Composition Author registers under a name and a Consumer Author runs by that name.                                                                                                                                                                                   |
| Script Identity                   | The value the Redis Surface derives from one Script's source and by which a Redis Instance recognises that Script.                                                                                                                                                                           |
| Maximum Script Count              | The number of Scripts the Redis Surface holds before registering a further Script is refused.                                                                                                                                                                                                |
| Exclusive Claim                   | A record against one Redis Instance that one Consumer Author holds a named resource, held under a Claim Token until that Consumer Author releases it or its Claim Expiry Instant passes.                                                                                                     |
| Claim Token                       | The value one Exclusive Claim is recorded under, and which a release or an extension must supply.                                                                                                                                                                                            |
| Claim Duration                    | A count of milliseconds from which an Exclusive Claim's Claim Expiry Instant is derived.                                                                                                                                                                                                     |
| Claim Expiry Instant              | The instant after which an Exclusive Claim is available for acquisition by another Consumer Author.                                                                                                                                                                                          |
| Acquisition Deadline              | A count of milliseconds within which an acquisition of an Exclusive Claim succeeds or is rejected.                                                                                                                                                                                           |
| Acquisition Attempt Count         | The number of attempts one acquisition of an Exclusive Claim makes.                                                                                                                                                                                                                          |
| Maximum Automatic Extension Count | The number of times the Redis Surface extends one Exclusive Claim on its holder's behalf before it stops.                                                                                                                                                                                    |
| Claim Loss Handler                | The function a Consumer Author records for one Exclusive Claim, invoked when the Redis Surface determines that Exclusive Claim is no longer recorded under that Consumer Author's Claim Token.                                                                                               |
| Value                             | The thing a Consumer Author stores. The Redis Surface places no constraint on a Value's type beyond what the recorded Value Encoder encodes.                                                                                                                                                 |
| Encoded Value                     | What a Value Encoder produces from a Value, and what a Redis Instance holds.                                                                                                                                                                                                                 |
| Value Encoder                     | The pair of operations the composition records that produce an Encoded Value from a Value and a Value from an Encoded Value.                                                                                                                                                                 |
| Connection Credential             | A secret a Driver presents to a Redis-protocol server to establish a Connection.                                                                                                                                                                                                             |
| Socket Driver                     | The Driver the Redis Package ships that holds a Connection open to a Redis-protocol server for that Connection's lifetime.                                                                                                                                                                   |
| Null Driver                       | The Driver the Redis Package ships that reaches no server and holds no Value.                                                                                                                                                                                                                |
| Driver                            | Spec 013's term: the Provider Definition that produces the implementation a Key selects.                                                                                                                                                                                                     |
| Driver Configuration              | Spec 013's term: the values one Key Entry records and supplies to that Key's Driver.                                                                                                                                                                                                         |
| Key Entry                         | Spec 013's term: what one Key of a Key Table records — the Token Identity of that Key's Driver, and that Key's Driver Configuration.                                                                                                                                                         |
| Key Table                         | Spec 013's term: the mapping from each Key of a Keyed Provider Definition to that Key's Key Entry.                                                                                                                                                                                           |
| Key Contribution                  | Spec 013's term: a Key Entry a module declares for a Keyed Token a module it imports declares.                                                                                                                                                                                               |
| Default Key                       | Spec 013's term: the Key a Keyed Provider Definition records as the one a request supplying no Key selects.                                                                                                                                                                                  |
| Keyed Token                       | Spec 013's term: the Token a Keyed Provider Definition is registered under.                                                                                                                                                                                                                  |
| Keyed Provider Definition         | Spec 013's term: a Provider Definition whose Binding Kind is the keyed binding.                                                                                                                                                                                                              |
| Child Scope                       | Spec 013's term: a resolver created from another resolver, disposed independently of it.                                                                                                                                                                                                     |
| Host                              | Spec 013's term: the constructed composition that resolves a Keyed Resolution Request.                                                                                                                                                                                                       |
| Consumer Author                   | The engineer or agent who issues Commands at a call site.                                                                                                                                                                                                                                    |
| Composition Author                | The engineer or agent who declares which Redis Instances exist and how each is configured.                                                                                                                                                                                                   |
| Driver Author                     | The engineer or agent who writes a Driver this spec does not ship.                                                                                                                                                                                                                           |
| Workspace Quality Gate            | The repository's own verification — the tasks `pnpm verify` schedules and the checks under `tools/` that fail a non-conforming member.                                                                                                                                                       |
| Type Checker                      | The TypeScript compiler as this repository configures it for the `typecheck` task.                                                                                                                                                                                                           |

## Requirements

### Requirement 1: A Connection reaches Established within a deadline, or the resolution is refused by name

**User Story:** As a Composition Author, I want a Redis Instance whose server does not answer to fail the resolution with a named diagnostic within a bounded time, so that a misconfigured host is a startup error rather than a composition that never completes.

#### Acceptance Criteria

1. WHILE a Redis Instance's Connection has not reached Established and that Redis Instance's Establishment Deadline has not elapsed, THE Redis Surface SHALL record that Redis Instance's Connection State as Establishing.
2. WHEN a Redis Instance's Connection reaches Established, THE Redis Surface SHALL record that Redis Instance's Connection State as Established.
3. IF a Redis Instance's Establishment Deadline elapses before that Redis Instance's Connection reaches Established, THEN THE Redis Surface SHALL reject the resolution of that Redis Instance with a diagnostic naming that Redis Instance's Key and that Establishment Deadline.
4. THE Redis Surface SHALL take each Establishment Deadline from a Driver Configuration.
5. WHERE a Key Entry records no Establishment Deadline, THE Redis Surface SHALL apply the Establishment Deadline the Redis Package records as its default.
6. IF a Key Entry records an Establishment Deadline that is not an integer greater than zero, THEN THE Redis Package SHALL reject that Driver Configuration with a diagnostic naming that Key and the recorded Establishment Deadline.
7. WHILE a Redis Instance's Connection State is not Closed, THE Redis Surface SHALL observe each failure that Redis Instance's Driver reports for that Connection.
8. IF a Redis Instance's Driver reports a Connection failure after that Connection reached Established, THEN THE Redis Surface SHALL record that Redis Instance's Connection State as Interrupted and invoke the Connection Failure Handler with that failure.
9. THE Redis Surface SHALL report a Redis Instance's Connection State distinguishably from whether that Redis Instance has been resolved.
10. THE Redis Surface SHALL take each Establishment Deadline's elapse from the Clock.

### Requirement 2: Every Command settles, and a Reconnect Sequence is bounded and staggered

**User Story:** As a Consumer Author, I want a Command issued while the server is unreachable to reject with a named error inside a bound I configured, so that my request fails rather than hangs and my own timeout is not the only thing standing between a Redis outage and an exhausted request pool.

#### Acceptance Criteria

1. WHEN a Consumer Author issues a Command, THE Redis Surface SHALL settle that Command within that Command's Command Deadline.
2. IF a Command's Command Deadline elapses before that Command's Driver reports an outcome, THEN THE Redis Surface SHALL reject that Command with a diagnostic naming that Command's name, that Redis Instance's Key and that Command Deadline.
3. WHILE a Redis Instance's Connection State is Closed, IF a Consumer Author issues a Command against that Redis Instance, THEN THE Redis Surface SHALL reject that Command with a diagnostic naming that Redis Instance's Key and that Connection State.
4. WHEN a Redis Instance's Connection State becomes Interrupted, THE Redis Surface SHALL begin a Reconnect Sequence for that Redis Instance.
5. THE Redis Surface SHALL derive each Backoff Delay as a value not exceeding the Backoff Ceiling that Redis Instance's Driver Configuration records.
6. THE Redis Surface SHALL derive each Backoff Delay from that Reconnect Attempt's position in its Reconnect Sequence and one draw from the Random Source.
7. IF a Reconnect Sequence performs its Maximum Reconnect Attempt Count of Reconnect Attempts without that Connection reaching Established, THEN THE Redis Surface SHALL record that Redis Instance's Connection State as Closed and invoke the Connection Failure Handler with the failure the last Reconnect Attempt reported.
8. WHILE a Redis Instance's Connection State is Interrupted, IF a Consumer Author issues a Command against that Redis Instance, THEN THE Redis Surface SHALL reject that Command with a diagnostic naming that Redis Instance's Key and that Connection State.
9. WHEN a Reconnect Attempt returns a Connection to Established, THE Redis Surface SHALL record that Redis Instance's Connection State as Established and end that Reconnect Sequence.
10. WHEN a Consumer Author requests a Redis Instance's health report and that Redis Instance's Connection State is not Established, THE Redis Surface SHALL report that Connection State and the failure the Connection Failure Handler was last invoked with.
11. THE Redis Surface SHALL take each Backoff Delay's scheduling from an injected dependency.
12. IF a Key Entry records a Backoff Ceiling that is smaller than the Backoff Delay of that Redis Instance's first Reconnect Attempt, THEN THE Redis Package SHALL reject that Driver Configuration with a diagnostic naming that Key and both values.

### Requirement 3: N Redis Instances behind one Keyed Token, with one composition-time default

**User Story:** As a Composition Author declaring a connection for caching, one for sessions and one for locks, I want three independently configured Redis Instances resolved through one token, so that adding a fourth is a Key Entry rather than a fourth token and a fourth provider.

#### Acceptance Criteria

1. THE Redis Package SHALL publish one Keyed Provider Definition whose Keyed Token resolves to the Redis Port Type.
2. THE Redis Package SHALL name the Redis Port Type `Redis`.
3. WHERE a Key Table records two Key Entries naming one Driver and recording different Driver Configurations, THE Redis Surface SHALL produce one Redis Instance for each of those two Key Entries.
4. THE Redis Package SHALL resolve every Redis Instance through the one Keyed Token of criterion 3.1.
5. IF the Redis Package publishes an operation that derives a Token from a Redis Instance's name, THEN THE Workspace Quality Gate SHALL report a failure naming that operation.
6. THE Redis Package SHALL take the Default Key from the Keyed Provider Definition as recorded when the Host is constructed.
7. IF the Redis Package publishes an operation that changes which Key is the Default Key after the Host is constructed, THEN THE Workspace Quality Gate SHALL report a failure naming that operation.
8. WHERE a Consumer Author requires a Redis Instance established after an earlier Redis Instance for one Key was released, THE Redis Surface SHALL produce that Redis Instance from a Child Scope created after that release.
9. IF the Redis Package publishes an operation that closes one Redis Instance's Connection while the resolver that produced that Redis Instance remains undisposed, THEN THE Workspace Quality Gate SHALL report a failure naming that operation.
10. WHEN a resolver that produced a Redis Instance is disposed, THE Redis Surface SHALL close that Redis Instance's Connection.
11. IF a Redis Instance's Connection does not reach Closed within that Redis Instance's Close Deadline, THEN THE Redis Surface SHALL invoke the Connection Failure Handler with a failure naming that Redis Instance's Key and leave that Redis Instance's Connection State recorded as Closing.
12. WHEN a Child Scope that produced a Redis Instance is disposed, THE Redis Surface SHALL leave the Connections of the Redis Instances that Child Scope's parent resolver produced at their recorded Connection States.

### Requirement 4: Every key one Redis Instance touches carries that Instance's Namespace, applied here

**User Story:** As a Composition Author running two Redis Instances against one server, I want each Instance's keys kept apart by configuration and kept apart in enumeration results too, so that one Instance's Value is not readable under the other's key and a scan-then-remove loop does not operate on the wrong keys.

#### Acceptance Criteria

1. WHERE a Key Entry records an Instance Namespace, THE Redis Surface SHALL apply that Instance Namespace to each key-bearing argument of each Command before that Key's Driver receives that Command.
2. WHERE a Key Entry records an Instance Namespace, THE Redis Surface SHALL report each key to the Consumer Author with that Instance Namespace removed.
3. WHERE a Key Entry records an Instance Namespace, THE Redis Surface SHALL report each key of an Enumeration Page with that Instance Namespace removed.
4. THE Redis Surface SHALL apply each Instance Namespace within the Redis Package.
5. IF a Driver applies an Instance Namespace to a key the Redis Surface supplied to that Driver, THEN THE Workspace Quality Gate SHALL report a failure naming that Driver.
6. THE Redis Surface SHALL derive two namespaced keys that are not equal for two pairs of Instance Namespace and supplied key that are not equal.
7. WHERE two Key Entries record different Instance Namespaces and name one Driver, THE Redis Surface SHALL report absence for a key one of those two Redis Instances holds a Value under and the other does not.
8. IF a Key Entry records an Instance Namespace that is not a string, THEN THE Redis Package SHALL reject that Driver Configuration with a diagnostic naming that Key.
9. WHEN a Consumer Author derives a key from a key template and a substitution set, THE Redis Surface SHALL derive two keys that are not equal for two substitution sets that are not equal.
10. IF a Command names a key that is empty or consists only of whitespace, THEN THE Redis Surface SHALL reject that Command with a diagnostic naming that key's position in that Command.
11. IF a Consumer Author derives a key from a key template naming a substitution the supplied substitution set does not record, THEN THE Redis Surface SHALL reject that derivation with a diagnostic naming that substitution and that key template.

### Requirement 5: A Command Batch and a Transaction each report an outcome per Command

**User Story:** As a Consumer Author submitting twenty Commands together, I want to be told which of the twenty failed, so that a batch in which one Command failed is not indistinguishable from a batch in which none did.

#### Acceptance Criteria

1. THE Redis Surface SHALL accept each Command of the Core Command Set in a Command Batch.
2. WHEN a Consumer Author submits a Command Batch, THE Redis Surface SHALL report one outcome per Command that Command Batch records, in the order that Command Batch records those Commands.
3. WHEN a Consumer Author submits a Command Batch, THE Redis Surface SHALL submit every Command that Command Batch records before awaiting the outcome of the first of those Commands.
4. IF one Command of a submitted Command Batch fails, THEN THE Redis Surface SHALL report that failure at that Command's position and report an outcome for each remaining Command of that Command Batch.
5. WHEN a Consumer Author submits a Transaction, THE Redis Surface SHALL report one outcome per Command that Transaction records, in the order that Transaction records those Commands.
6. IF one Command of a submitted Transaction fails, THEN THE Redis Surface SHALL report that failure at that Command's position.
7. IF an Optimistic Watch observes a change to a key that Optimistic Watch names before its Transaction is submitted, THEN THE Redis Surface SHALL report that Transaction as abandoned, distinguishably from a Transaction recording no Command.
8. IF a Consumer Author declares an Optimistic Watch naming no key, THEN THE Redis Surface SHALL reject that Optimistic Watch with a diagnostic naming that operation.
9. WHEN a Consumer Author submits a Command Batch recording no Command, THE Redis Surface SHALL report an outcome list recording no outcome.
10. THE Redis Surface SHALL accept in a Transaction each Command that Transaction's Redis Instance's Driver Capability Report records that Driver satisfies within the Transaction Optional Command Group.

### Requirement 6: A Subscription is Active when it is returned, and is released when the resolver is

**User Story:** As a Consumer Author subscribing to a channel, I want the Subscription I am handed to be already subscribed and its connection to be closed with the rest of the composition, so that messages published immediately afterwards arrive and a long-lived process does not accumulate sockets nobody closes.

#### Acceptance Criteria

1. WHEN a Consumer Author opens a Subscription, THE Redis Surface SHALL report that Subscription as Active only after that Subscription's Driver has confirmed each Subscription Channel that Subscription names.
2. IF a Subscription's Driver does not confirm a Subscription Channel that Subscription names, THEN THE Redis Surface SHALL reject that Subscription with a diagnostic naming that Subscription Channel and that Redis Instance's Key.
3. WHEN a Subscription's Driver delivers a Message, THE Redis Surface SHALL report that Message's payload to each registered Message Handler as that Driver delivered that payload.
4. IF a registered Message Handler raises an error, THEN THE Redis Surface SHALL invoke the Subscription Failure Handler with that error and deliver the next Message that Subscription's Driver delivers.
5. WHEN a Consumer Author closes a Subscription, THE Redis Surface SHALL release each Connection that Subscription holds.
6. WHILE a Redis Instance holds a number of Active Subscriptions equal to that Redis Instance's Maximum Subscription Count, IF a Consumer Author opens a further Subscription against that Redis Instance, THEN THE Redis Surface SHALL reject that Subscription with a diagnostic naming that Maximum Subscription Count.
7. WHEN a resolver that produced a Redis Instance is disposed, THE Redis Surface SHALL close each Active Subscription that Redis Instance holds.
8. THE Redis Surface SHALL take each Maximum Subscription Count from a Driver Configuration.
9. IF a Consumer Author registers a Message Handler on a Subscription the Redis Surface does not report as Active, THEN THE Redis Surface SHALL reject that registration with a diagnostic naming that Subscription's reported state.
10. THE Redis Surface SHALL report the Subscription Channels one Subscription names.
11. WHEN a Consumer Author removes one Subscription Channel from a Subscription naming more than one Subscription Channel, THE Redis Surface SHALL report that Subscription as Active and deliver each Message published to the remaining Subscription Channels.

### Requirement 7: Enumeration is bounded, and its cursor survives the round trip

**User Story:** As a Consumer Author removing every key matching a pattern, I want to walk the keyspace a page at a time and be told how many keys were removed, so that a large keyspace does not stall the server and a reported count is a count of keys rather than of attempts.

#### Acceptance Criteria

1. WHEN a Consumer Author begins an Enumeration, THE Redis Surface SHALL report one Enumeration Page and one Enumeration Cursor.
2. THE Redis Surface SHALL report each Enumeration Page recording a number of keys not exceeding that Enumeration's Enumeration Page Size.
3. THE Redis Surface SHALL report each Enumeration Cursor with the value that Enumeration's Driver reported, unaltered.
4. WHEN a Consumer Author supplies an Enumeration Cursor the Redis Surface previously reported for one Enumeration, THE Redis Surface SHALL report the Enumeration Page that follows the Enumeration Page that Enumeration Cursor was reported with.
5. IF a Consumer Author supplies an Enumeration Page Size that is not an integer greater than zero, THEN THE Redis Surface SHALL reject that Enumeration with a diagnostic naming the supplied Enumeration Page Size.
6. IF the Redis Package publishes an operation that reports every key one Redis Instance holds in one result, THEN THE Workspace Quality Gate SHALL report a failure naming that operation.
7. WHEN a Consumer Author removes the keys one Enumeration Page reports, THE Redis Surface SHALL report the number of those keys the Redis Instance held a Value under before that removal.
8. IF an Enumeration's Enumeration Deadline elapses before that Enumeration reports an Enumeration Page, THEN THE Redis Surface SHALL reject that Enumeration with a diagnostic naming that Enumeration Deadline and that Redis Instance's Key.
9. WHEN an Enumeration has reported every key one Redis Instance holds, THE Redis Surface SHALL report an Enumeration Cursor distinguishable from every Enumeration Cursor that Enumeration reported earlier.

### Requirement 8: A Script is loaded before it is run, per Redis Instance, and a reset resets

**User Story:** As a Composition Author registering a server-side program, I want its first run to load it rather than to fail and retry, and I want the record of what a server holds to be per Redis Instance, so that a script's cost is one round trip and a server restart does not leave the record lying.

#### Acceptance Criteria

1. WHEN a Composition Author registers a Script, THE Redis Surface SHALL derive that Script's Script Identity from that Script's source.
2. WHEN a Consumer Author runs a registered Script against a Redis Instance the Redis Surface has not recorded as holding that Script's Script Identity, THE Redis Surface SHALL load that Script into that Redis Instance before running that Script.
3. THE Redis Surface SHALL record, for each Redis Instance, the Script Identities that Redis Instance holds.
4. IF a Redis Instance's Driver reports that a Script's Script Identity is not held, THEN THE Redis Surface SHALL load that Script into that Redis Instance and run that Script once.
5. THE Redis Surface SHALL determine that a Script Identity is not held from the classification a Driver reports for that failure rather than from that failure's message text.
6. WHEN a Consumer Author resets the Script Identity record of a Redis Instance, THE Redis Surface SHALL record that Redis Instance as holding no Script Identity.
7. IF a Consumer Author runs a Script name the Redis Surface holds no Script for, THEN THE Redis Surface SHALL reject that run with a diagnostic naming that Script name and the Script names the Redis Surface holds.
8. WHILE the Redis Surface holds a number of Scripts equal to the Maximum Script Count, IF a Composition Author registers a further Script, THEN THE Redis Surface SHALL reject that registration with a diagnostic naming that Maximum Script Count.
9. IF a Script's run fails for a reason other than that Script's Script Identity not being held, THEN THE Redis Surface SHALL reject that run with a diagnostic naming that Script name, that Redis Instance's Key and the reported failure.
10. IF a Composition Author registers two Scripts under one name, THEN THE Redis Package SHALL reject the second registration with a diagnostic naming that Script name.

### Requirement 9: An Exclusive Claim claims only what it implements, and tells its holder when it is lost

**User Story:** As a Consumer Author guarding a non-repeatable operation, I want to be told when I no longer hold the Exclusive Claim I took, and I want an abandoned Exclusive Claim to expire, so that two holders do not both believe they are the one and a crashed holder does not lock the resource permanently.

#### Acceptance Criteria

1. WHEN a Consumer Author acquires an Exclusive Claim, THE Redis Surface SHALL record that Exclusive Claim against one Redis Instance in one Command and report the Claim Token that Exclusive Claim was recorded under.
2. THE Redis Surface SHALL derive each Claim Token from the Random Source.
3. THE Redis Surface SHALL derive each Exclusive Claim's Claim Expiry Instant from that Exclusive Claim's Claim Duration and the instant that Exclusive Claim's Redis Instance reports.
4. WHEN a Consumer Author releases an Exclusive Claim supplying the Claim Token that Exclusive Claim is recorded under, THE Redis Surface SHALL remove that Exclusive Claim and report that removal.
5. IF a Consumer Author releases an Exclusive Claim supplying a Claim Token that Exclusive Claim is not recorded under, THEN THE Redis Surface SHALL leave that Exclusive Claim recorded and report that no Exclusive Claim was removed.
6. IF a Consumer Author extends an Exclusive Claim that Exclusive Claim's Redis Instance no longer records under the supplied Claim Token, THEN THE Redis Surface SHALL report that the extension did not occur and leave that Claim Expiry Instant unchanged.
7. WHERE a Consumer Author records a Claim Loss Handler for an Exclusive Claim, IF an extension of that Exclusive Claim does not occur, THEN THE Redis Surface SHALL invoke that Claim Loss Handler.
8. WHERE a Consumer Author requests automatic extension of an Exclusive Claim, THE Redis Surface SHALL extend that Exclusive Claim until that Consumer Author releases that Exclusive Claim or that Exclusive Claim reaches its Maximum Automatic Extension Count.
9. IF an Exclusive Claim reaches its Maximum Automatic Extension Count, THEN THE Redis Surface SHALL stop extending that Exclusive Claim and invoke that Exclusive Claim's Claim Loss Handler.
10. WHERE a Consumer Author requests no automatic extension of an Exclusive Claim, THE Redis Surface SHALL extend that Exclusive Claim only when that Consumer Author requests an extension.
11. IF a Consumer Author neither releases nor extends an Exclusive Claim before that Exclusive Claim's Claim Expiry Instant, THEN THE Redis Surface SHALL record that Exclusive Claim as available for acquisition after that Claim Expiry Instant.
12. IF an acquisition of an Exclusive Claim does not succeed, THEN THE Redis Surface SHALL reject that acquisition with a diagnostic distinguishing an elapsed Acquisition Deadline from an exhausted Acquisition Attempt Count.
13. IF a Consumer Author supplies a Claim Duration that is not an integer greater than zero, THEN THE Redis Surface SHALL reject that acquisition with a diagnostic naming the supplied Claim Duration.
14. THE Redis Package SHALL record in its `AGENTS.md` that an Exclusive Claim is recorded against one Redis Instance and is not preserved when that Redis Instance's server is replaced.
15. IF the Redis Package names an Exclusive Claim operation or its documentation for an algorithm that requires agreement among more than one Redis Instance, THEN THE Workspace Quality Gate SHALL report a failure naming that operation or document.
16. THE Redis Surface SHALL take each automatic extension's scheduling from an injected dependency.

### Requirement 10: A Driver is selected by Key and declares which Optional Command Groups it satisfies

**User Story:** As a Composition Author, I want to be told at startup that the Driver I configured cannot do what my Redis Instance needs, so that a capability gap is a Host construction failure rather than an error at the first call that names a Driver I did not choose.

The archetype obligations common to every driver package — publishing one Keyed Provider Definition, the `drivers` directory, the root entry point binding nothing, and Key contribution from a second module — are spec 014's Requirement 6 and spec 013's Requirement 7, inherited unchanged. Spec 016's Requirement 10 established the Driver Capability Report. The criteria below are this member's instance of those, plus the ones this member adds.

#### Acceptance Criteria

1. THE Redis Package SHALL declare the Redis Port Type within the Redis Package.
2. THE Redis Package SHALL place the Socket Driver and the Null Driver in a directory named `drivers`.
3. THE Redis Package SHALL record one Key Entry for the Socket Driver and one Key Entry for the Null Driver in its Keyed Provider Definition's Key Table.
4. THE Redis Package SHALL record the Socket Driver's Key as the Default Key.
5. THE Redis Package SHALL publish one Driver Capability Report for each Driver its Key Table records.
6. THE Redis Package SHALL record in each Driver Capability Report which Optional Command Groups that Driver satisfies.
7. THE Redis Package SHALL require each Driver its Key Table records to satisfy each Command of the Core Command Set.
8. WHERE a Key Entry's Driver Configuration records that its Redis Instance requires an Optional Command Group, IF that Key Entry's Driver's Driver Capability Report records that that Driver does not satisfy that Optional Command Group, THEN THE Host SHALL reject the Host construction with a diagnostic naming that Key and that Optional Command Group.
9. IF a Consumer Author issues a Command of an Optional Command Group the selected Driver's Driver Capability Report records that Driver does not satisfy, THEN THE Redis Surface SHALL reject that Command with a diagnostic naming that Optional Command Group and that Redis Instance's Key.
10. IF a diagnostic the Redis Package produces names a Driver other than the Driver the requested Key selects, THEN THE Workspace Quality Gate SHALL report a failure naming that diagnostic.
11. IF the Redis Package's root entry point registers an implementation of the Redis Port Type, THEN THE Workspace Quality Gate SHALL report a failure naming that entry point.
12. IF the Redis Package's root entry point imports a module of another of the Redis Package's entry points, THEN THE Workspace Quality Gate SHALL report a failure naming that module.
13. WHERE a Composition Author declares a Key Contribution for the Redis Package's Keyed Token from a second module, THE Redis Surface SHALL select that Key Contribution's Driver for that Key.
14. IF a published symbol of the Redis Package names the set of implementations its Key Table selects among "backends", THEN THE Workspace Quality Gate SHALL report a failure naming that symbol.
15. IF the Redis Package publishes an operation that records a Driver against a Key after the Host is constructed, THEN THE Workspace Quality Gate SHALL report a failure naming that operation.
16. IF a Key Entry names a Driver identity the Redis Package's Key Table records no Key Entry for and no module declares a Key Contribution for, THEN THE Host SHALL reject the Host construction with a diagnostic naming that Driver identity and the Keys that Key Table records.

### Requirement 11: The Null Driver answers every operation and reaches no server

**User Story:** As a Consumer Author writing a test, I want a Driver that answers every Command and opens no socket, so that a code path that reaches Redis runs under the test runner without being skipped.

#### Acceptance Criteria

1. WHEN a Consumer Author resolves a Redis Instance whose Key Entry names the Null Driver, THE Null Driver SHALL record that Redis Instance's Connection State as Established.
2. WHEN a Consumer Author issues a Command that records a Value through the Null Driver, THE Null Driver SHALL accept that Command and hold no Value.
3. WHEN a Consumer Author issues a Command that reads a key through the Null Driver, THE Null Driver SHALL report absence for each key that Command names.
4. WHEN a Consumer Author submits a Command Batch through the Null Driver, THE Null Driver SHALL report one outcome per Command that Command Batch records.
5. WHEN a Consumer Author acquires an Exclusive Claim through the Null Driver, THE Null Driver SHALL report that Exclusive Claim as acquired and report a Claim Token.
6. WHEN a Consumer Author opens a Subscription through the Null Driver, THE Null Driver SHALL report that Subscription as Active and deliver no Message.
7. WHEN a Consumer Author begins an Enumeration through the Null Driver, THE Null Driver SHALL report an Enumeration Page recording no key.
8. THE Null Driver's Driver Capability Report SHALL record each Optional Command Group the Null Driver satisfies.
9. THE Null Driver SHALL require no Connection Credential.
10. WHEN a resolver that produced a Redis Instance whose Key Entry names the Null Driver is disposed, THE Null Driver SHALL record that Redis Instance's Connection State as Closed.

### Requirement 12: A Connection Credential is declared, never recorded, never printed — and neither are Command arguments

**User Story:** As a Reviewer, I want the credential a Driver needs declared in the composition and absent from every diagnostic, and I want a diagnostic naming a Command to omit that Command's arguments, so that no secret and no personal identifier reaches a log through this member's own instrumentation.

#### Acceptance Criteria

1. WHERE a Driver requires a Connection Credential, THE Redis Package SHALL take that Connection Credential from that Driver's Driver Configuration when the Host is constructed.
2. IF a Key Entry names a Driver that requires a Connection Credential and records no Connection Credential, THEN THE Host SHALL reject the Host construction with a diagnostic naming that Key and that Connection Credential.
3. WHEN the Redis Surface produces a diagnostic naming a Driver Configuration, THE Redis Surface SHALL report each Connection Credential that Driver Configuration records as redacted.
4. WHEN the Redis Surface reports a Command in a diagnostic, THE Redis Surface SHALL report that Command's name and omit that Command's arguments.
5. WHERE a Composition Author records a set of Command names whose arguments are to be reported, THE Redis Surface SHALL report the arguments of each Command that set names and omit the arguments of every Command that set does not name.
6. IF a module, test or fixture of the Redis Package records a Connection Credential value, THEN THE Workspace Quality Gate SHALL report a failure naming that module, test or fixture.
7. WHERE a Key Entry records that a Redis Instance's Connection uses transport encryption, THE Redis Surface SHALL establish that Connection only where that Redis Instance's Driver verified the server's certificate against the certificate authority set that Key Entry records.
8. IF a Key Entry records that a Redis Instance's Connection uses transport encryption and records that the server's certificate is not to be verified, THEN THE Workspace Quality Gate SHALL report a failure naming that Key.
9. THE Redis Package SHALL take every Connection Credential value from the composition rather than from a module of the Redis Package.

### Requirement 13: A Value returns as the Value that was stored

**User Story:** As a Consumer Author storing a string that happens to look like a number, I want to read back the string I stored, so that a Value's type is not decided by whether its text parses as something else.

#### Acceptance Criteria

1. WHEN a Consumer Author records a Value under a key and then reads that key, THE Redis Surface SHALL report a Value equal to the Value that Consumer Author recorded.
2. THE Redis Surface SHALL report absence for a key a Redis Instance holds no Value under distinguishably from every Value the Redis Surface reports for a key a Redis Instance holds a Value under.
3. IF a Consumer Author records a Value the recorded Value Encoder produces no Encoded Value for, THEN THE Redis Surface SHALL reject that Command with a diagnostic naming that Value's type.
4. THE Redis Surface SHALL produce each Encoded Value through the Value Encoder the composition records.
5. IF the recorded Value Encoder produces no Value from an Encoded Value a Redis Instance holds, THEN THE Redis Surface SHALL reject that read with a diagnostic naming that key and that Redis Instance's Key.
6. WHEN a Consumer Author records a Value that is a string, THE Redis Surface SHALL report that Value as a string.
7. WHERE a Key Entry records no Value Encoder, THE Redis Surface SHALL apply the Value Encoder the Redis Package records as its default.

### Requirement 14: The member joins the workspace on this repository's terms

**User Story:** As a Reviewer, I want this member scheduled, versioned and shaped the way every other member is, and I want its client library confined to the entry point that needs it, so that a consumer using the Null Driver does not pay for a socket library.

Spec 014's Requirement 10 states these obligations for the archetype; the criteria below are this member's instance of them, stated so that a task plan has something to point at.

#### Acceptance Criteria

1. THE Redis Package SHALL define the task names `build`, `typecheck`, `lint`, `test`, `format`, `format:check` and `clean` in its manifest.
2. THE Redis Package SHALL reference each JavaScript dependency version through a catalog entry declared in `pnpm-workspace.yaml`.
3. THE Redis Package SHALL declare the `platform` archetype in its manifest.
4. THE Redis Package SHALL carry the `tier:lib` tag in its Turborepo member configuration.
5. THE Redis Package SHALL publish the Redis Port Type, the Keyed Token, the published types, the Driver Capability Report type and the errors from the `"."` entry point.
6. IF the Redis Package's manifest records a literal version string for a dependency, THEN THE Workspace Quality Gate SHALL report a failure naming that dependency.
7. IF the Redis Package's manifest records a dependency on a package whose name begins with `@nestjs/`, THEN THE Workspace Quality Gate SHALL report a failure naming that dependency.
8. IF a module within the Redis Package records a product name, a brand name or a project identifier, THEN THE Workspace Quality Gate SHALL report a failure naming that module.
9. THE Redis Package SHALL publish the Socket Driver from an entry point other than the `"."` entry point.
10. THE Redis Package SHALL place each test file in a `__tests__` directory inside the directory holding the code that test exercises.
11. IF a top-level export of the Redis Package carries no documentation block, THEN THE Workspace Quality Gate SHALL report a failure naming that export.

## Non-Functional Requirements

### Requirement 15: Verification, determinism and dependency cost

**User Story:** As a Reviewer, I want the suite to prove establishment deadlines, reconnect backoff, claim expiry and command timeouts without waiting and without a Redis server, so that a green run means what it says and finishes in seconds.

#### Acceptance Criteria

1. WHEN a maintainer runs the repository's verify command, THE Workspace Quality Gate SHALL report the Redis Package's `format:check`, `lint`, `typecheck`, `test` and `build` tasks as passing.
2. THE Redis Package SHALL read the current instant from the Clock.
3. THE Redis Package SHALL take each scheduled delay from an injected dependency.
4. THE Redis Package SHALL draw each random value from the Random Source.
5. WHEN a test advances the Clock past a Redis Instance's Establishment Deadline, THE Redis Surface SHALL reject that Redis Instance's resolution without that test suspending.
6. WHEN a test advances the Clock past a Command's Command Deadline, THE Redis Surface SHALL reject that Command without that test suspending.
7. WHEN a test advances the Clock past an Exclusive Claim's Claim Expiry Instant, THE Redis Surface SHALL record that Exclusive Claim as available for acquisition without that test suspending.
8. WHEN a test advances the injected scheduled delay past a Reconnect Attempt's Backoff Delay, THE Redis Surface SHALL perform that Reconnect Attempt without that test suspending.
9. WHEN a maintainer runs the Redis Package's test task, THE Redis Package's tests SHALL complete without a process other than the test runner.
10. WHEN a consumer imports the Redis Package's `"."` entry point, THE Redis Package SHALL require no external runtime dependency.
11. THE Type Checker SHALL report every published type of the Redis Package as declared within the Redis Package or imported from a declared dependency.
12. THE Redis Package SHALL publish a type-level assertion that a read reporting absence carries no Value.
13. THE Redis Package SHALL publish a type-level assertion that a Command of an Optional Command Group is reachable only through a Redis Instance whose Driver Capability Report records that Driver satisfies that Optional Command Group.

## Assumptions

Recorded in place of questions, for correction in one pass:

1. **`redis` is this member's name, and ADR-0007 does not list it.** ADR-0007's `packages/os/*` table lists `cache` and does not list `redis`; `os-package-roadmap.mdx:208` records `redis` among six packages that extend the manager base class and that ADR-0038's table omits, and the roadmap's own wave tables give `redis` no spec of its own — it appears only as a driver name inside `session`'s row. So this member is **proposed by this spec**, not admitted by an existing ADR. ADR-0024's test is what admits it: a second, unrelated product needing a Redis-protocol connection would need this verbatim. Two corrections are possible and neither moves a criterion: ADR-0007 is amended to list this member, or the member takes a different name. If the reviewer prefers a different name, every occurrence of "Redis Package" changes and criterion 3.2's Port Type name does not — the Port Type is named for the capability, and the capability is the Redis protocol.

2. **This spec is written against `defineKeyed` and `contributeKeys` as spec 013 designs them, and neither exists.** There is no `packages/os/container/src/keyed/`. **Requirement 3, Requirement 10 and criteria 12.1, 12.2 and 6.7 are the parts that depend on them**; Requirements 1, 2, 4–9, 11, 13 and 15 constrain the Redis Port Type, the two Drivers and the Redis Surface, which are ordinary TypeScript and buildable today. The practical consequence is that the task plan orders Requirements 3 and 10 last and the member reaches a green `typecheck` before either is implementable. If spec 013's Key Entry shape moves, criteria 3.3, 10.3, 10.8 and 10.16 move with it and nothing else does.

3. **Every duration in this document is a count of milliseconds.** The reference mixes units in adjacent constants — a lock TTL of `10_000` milliseconds beside a limiter timeout of `3` seconds, with a `ISetOptions` carrying both an `ex` in seconds and a `px` in milliseconds. One unit, stated once, because the failure mode of the reference's mixing has no error message. This differs deliberately from spec 014's Assumption 2, which fixes cache Time To Live in seconds: each package keeps one unit and neither is silently rescaled across the boundary.

4. **Replacing one Redis Instance is a Child Scope, not a per-instance release, and this costs something.** Criteria 3.8 and 3.9 adopt spec 013's Requirement 6 answer. The reference's most-used lifecycle operation is `reconnect(name)`, which disconnects and forgets one instance while the manager lives — exactly what spec 013 criterion 6.6 makes a gate failure. Requirement 2 covers the case that matters, an interrupted Connection recovering in place; what is genuinely lost is a Composition Author's ability to swap one Redis Instance's configuration at runtime, and the answer is a Child Scope. If that proves unworkable in `design.md`, the thing to change is spec 013's Requirement 6, not criterion 3.9 — and that would be an amendment to spec 013, raised there.

5. **A Redis client library needs a catalog entry, and this document names no version.** `.agents/rules/versions.md` requires the version in `pnpm-workspace.yaml`; no entry for any Redis client exists today. Which library, which catalog and which range are `design.md`'s and `dependency-steward`'s. Criterion 15.10 is what keeps the cost off the `"."` entry point, and criterion 14.9 is what makes that possible.

6. **The Core Command Set's membership is deferred to `design.md`.** The reference publishes roughly ninety commands on one interface and an HTTP implementation that throws on four of them; Requirement 10 makes the gap declarable and deliberately does not enumerate the Core Command Set or the Optional Command Groups. The four groups this spec's criteria presuppose exist are the Subscription group (Requirement 6), the Transaction group (Requirement 5), the Enumeration group (Requirement 7) and the Script group (Requirement 8). Which string, hash, list, set and sorted-set Commands are Core is a design decision with no correctness content.

7. **The reference's ninety-command port is not carried over wholesale, and the batch surface is not a subset of the command surface.** The reference's Command Batch exposes 17 operations and its Transaction 13, against roughly ninety on the client — so most of the port cannot be batched, and nothing says which. Criterion 5.1 requires the Core Command Set to be batchable in full. That is a real obligation on the design and is stated deliberately.

8. **Defaults are deferred to `design.md`.** The default Establishment Deadline, Command Deadline, Backoff Ceiling, Maximum Reconnect Attempt Count, Close Deadline, Maximum Subscription Count, Maximum Script Count, Enumeration Page Size, Enumeration Deadline, Claim Duration, Acquisition Deadline, Acquisition Attempt Count and Maximum Automatic Extension Count each have a criterion requiring one to exist and no criterion naming a number. The reference offers a partial precedent (`DEFAULT_MAX_RETRIES = 3`, `DEFAULT_LOCK_TTL = 10_000`, `DEFAULT_LOCK_TIMEOUT = 5_000`, a library backoff cap of 2,000) and no precedent at all for an establishment deadline, a command deadline, a subscription ceiling or a script ceiling.

9. **Automatic extension of an Exclusive Claim is opt-in and bounded, reversing the reference's default.** Criteria 9.8, 9.9 and 9.10 make it requested rather than assumed and give it a ceiling. The reference defaults it on with an uncleared interval, which converts a crashed holder into a permanent lock — the safety property the Claim Expiry Instant exists to provide, defeated by default. A caller who genuinely wants indefinite extension sets a large Maximum Automatic Extension Count and owns that decision explicitly.

10. **An Exclusive Claim is single-instance and says so.** Criterion 9.14 requires the documentation to state it and criterion 9.15 makes naming it for a quorum algorithm a gate failure. This is not a decision to build a weaker lock: it is a decision to stop a single-instance lock from being labelled as a quorum one, which is what the reference did in its file header and class docstring. A quorum implementation is a further spec with its own criteria about clock drift and partial acquisition, and it is not this one.

11. **A Command against an Interrupted Connection is rejected, not queued.** Criterion 2.8 is the choice; the alternative — holding Commands and replaying them on reconnect — is what the reference's unlimited per-request retry amounts to, and it makes the caller's non-idempotent Command a Command that may run twice with no signal. The offline queue is in Out of scope with its revival trigger.

12. **The Message payload is reported as the Driver delivered it, and decoding is the Consumer Author's.** Criterion 6.3 removes the reference's automatic JSON parse with a raw-string fallback, which makes the payload `"123"` arrive as a number and makes the type parameter on the subscription a claim nothing checks. A Consumer Author who wants a decoded payload applies a Value Encoder, and Requirement 13 is where that behaviour is specified.

13. **The Instance Namespace is applied by this package, not by a Driver's client library.** Criteria 4.4 and 4.5 state it. The reference delegated it to the library's own key-prefix option, which does not apply the prefix to enumeration results — so a scan-then-remove loop reads unprefixed keys and removes doubly-prefixed ones. Criterion 4.3 is the criterion that specific defect fails.

14. **Requirement 4's isolation is configuration-level, not tenant-level.** Criterion 4.7 gives two Redis Instances separate key spaces; it does not make this member tenant-aware, and criterion 14.8 forbids a product or brand literal inside it per ADR-0024 and `.agents/rules/workspace-layout.md`. A caller needing per-tenant isolation composes the tenant into the key or into the Instance Namespace it configures. Note that the reference's `buildKey` documentation example is `'{tenant}:{domain}:{id}'` with no escaping — criterion 4.9 is why that example is a defect and not a feature.

15. **"Redis" in a criterion is the externally fixed protocol, and this is INCOSE rule 10's stated exception.** Criterion 3.2 names the Port Type `Redis` per ADR-0038 Amendment 1 and spec 013 criterion 7.6. No criterion names a client library, a transport, a vendor or a topology, and the two Drivers are named for their shape — Socket and Null — rather than for what implements them.

16. **The Driver Capability Report is spec 016's invention, reused, and criterion 15.13 is this spec's addition to it.** Spec 016 Requirement 10 established the report and its composition-time check. This member adds a type-level obligation: an Optional Command Group's Commands should be unreachable at the type level from a Redis Instance whose Driver does not satisfy that group, so that defect 10's runtime throw is a compile error. If that proves not expressible in `design.md`, criterion 15.13 is the one to drop and criteria 10.8 and 10.9 keep the behaviour at composition time and at call time.

17. **The reference's cache store, events transport, limiters, streams and tag manager are not carried over.** Each is another capability's port implemented inside this package, which inverts the dependency direction. Out of scope records each with its owner. The consequence for `design.md` is that this member has no dependency on `packages/os/cache` and must not acquire one.

18. **This spec makes no claim about whether ADR-0038 should be amended.** The Discovery section's finding is that Decision 2's collapse holds for resolution and that spec 013's Child Scope is the answer for instance replacement. `os-package-roadmap.mdx:313-317` already records that ADR-0038's reference table needs a correction and that amending it is not that plan's to do; it is not this spec's either. The roadmap is cited for the membership and the ADR for the decision.

## Quality Rules Applied To This Document

Every criterion above was checked against the INCOSE rules:

| Rule                        | Meaning                                                                         |
| --------------------------- | ------------------------------------------------------------------------------- |
| Active voice                | The system is the subject and it acts. Not "the record is updated".             |
| No vague terms              | No "quickly", "adequate", "reasonable", "user-friendly", "robust", "efficient". |
| No pronouns                 | Repeat the noun. "it", "they", "this" are ambiguous under review.               |
| Consistent terminology      | One name per concept, matching the Glossary, every time.                        |
| Explicit conditions         | Triggers and states are stated, never implied.                                  |
| Measurable criteria         | A tester can determine pass or fail without asking a question.                  |
| One thought per requirement | No compound behaviour behind a single number.                                   |
| No escape clauses           | No "where possible", "if feasible", "as appropriate", "if practical".           |
| No absolutes                | No "never", "always", "all", "100%", "every conceivable".                       |
| Solution-free               | What the system does, not the class, table, queue or library that does it.      |
| Prefer positive statements  | Say what the system does rather than `SHALL NOT`.                               |

**The one stated exception to the solution-free rule** is the word `Redis` itself, in the member's name, the Port Type's name and the Glossary's terms. The Redis protocol is the externally fixed contract this capability exists to speak, which is the exception rule 10 names. No criterion names a client library, a transport, a vendor or a topology.
