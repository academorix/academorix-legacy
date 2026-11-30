# Design Document

## Overview

The Redis Package gives a caller one way to reach a Redis-protocol server, one way to configure more than one such server independently, and one way to change which implementation reaches it without changing a call site. It is the fifth member on the driver archetype spec 014 established and the first whose instances hold an operating-system resource and a credential, so it is the first that has to answer what happens when the thing behind the port is not there.

The design turns on one decision, and every other decision follows from it. **A Driver implements eleven operations, not ninety.** The reference published roughly ninety commands on its port and had each backend implement all of them, which is why its HTTP backend silently dropped the `NX` from `SET key value NX EX 30` (`backends/upstash/upstash.client.ts:58-77`) and turned the canonical lock recipe into an unconditional write. Here the ninety named Commands live **once**, in the Redis Surface, as a table of Command Descriptors over a Driver's single `dispatch` operation. A Driver Author writes transport, not vocabulary. Three consequences fall out for free rather than by care:

- Criterion 5.1 — every Command of the Core Command Set is available in a Command Batch — holds by construction, because a Command Batch is a list of the same Descriptors a single Command is one of. `requirements.md` Assumption 7 records that the reference's batch surface was 17 operations against ninety and that nothing said which; there is nothing to say here, because there are not two surfaces.
- Criterion 4.1 — every key-bearing argument carries the Instance Namespace — holds by construction, because a Command Descriptor declares its key positions. The reference delegated namespacing to its client library's `keyPrefix` option, which does not apply to enumeration results (defect 16).
- Criterion 10.7 — every Driver satisfies every Command of the Core Command Set — becomes one conformance suite run against every Driver, rather than ninety methods reviewed per Driver.

**Approach:** a narrow `RedisDriver` port for transport and connection lifecycle; a wide `Redis` Port Type built once over it; every bound (establishment, command settlement, reconnect backoff, close, enumeration, claim acquisition) owned by the package and driven by three injected dependencies — a Clock, a Scheduler and a Random Source — so that a suite proves each bound by advancing a fake rather than by waiting; and one Keyed Provider Definition selecting the Socket Driver or the Null Driver per Key.

**Key trade-off:** the package pays for a second indirection on every Command — a Descriptor is built, its key positions are rewritten, its reply is decoded — in exchange for there being exactly one place where each of those three things happens. A Driver that could dispatch a named command faster than a descriptor round trip cannot; a defect in `SET`'s conditional encoding can only exist once.

### Research summary

`requirements.md`'s `## Discovery` established what the reference does and what this repository holds; this section records what the design is built out of, what discovery got wrong, and what it did not reach.

**Spec 014's member is built, and it is the template to copy from rather than describe.** `packages/os/cache/src/` holds `core/` (12 files), `drivers/memory/`, `drivers/null/`, `errors/` (9 files), `tags/`, `decorators/` and `index.ts`. Its error base is `CacheError extends Error` with `abstract readonly code: string` (`packages/os/cache/src/errors/cache.error.ts`); its concrete errors carry the offending value as a public readonly field (`invalid-driver-config.error.ts` carries `field` and `value`). This design copies that shape exactly. Its `src/index.ts` publishes types, tokens and errors and **not** the keyed binding, with the reason in a comment — the shape criteria 10.11 and 14.5 require here.

**What discovery did not reach: the two definition verbs disagree about disposal, and this member is the first that cares.** `packages/os/container/src/definition/factory-options.interface.ts:90` declares `dispose?: (value: T) => void` — synchronous. Spec 013's design declares `defineDriver`'s as `dispose?: (instance) => void | Promise<void>` (`.agents/specs/013-keyed-provider-resolution/design.md:431`). A Connection close is asynchronous and criterion 3.11 requires observing whether `Closed` was reached within a Close Deadline, so the Socket Driver must be defined with spec 013's `defineDriver` and not with `defineFactory`. `packages/os/container/src/runtime/` holds interfaces only — `IChildScope.dispose(): Promise<void>` documents "a promise that settles when every Disposer has settled" — and no `createRootResolver` exists, so nothing awaits anything yet. Open Question 6.

**What discovery did not reach: the Driver Configuration cannot hold a credential value.** Spec 013's `defineKeyed` throws `UnserializableDriverConfigError` when a Driver Configuration holds a value with no Serializable Representation, and a Key Table is data that round-trips through JSON. A credential value inside that data is a credential value in a file, which `.agents/rules/secrets.md` forbids outright. Criterion 12.1 read literally asks for the value to come from the Driver Configuration; this design records the credential's **name** in the Driver Configuration and resolves the value through an injected Credential Source at Driver construction. Open Question 3.

**A second member now declares Token Identity `"Clock"`.** `packages/os/cache/src/core/clock.token.ts` declares `defineToken<Clock>("Clock")` and its own TSDoc names spec 014's Open Question 1 — "two packages each writing `defineToken<Clock>('Clock')` resolve to one binding — by accident". `requirements.md` Assumption 17 forbids this member depending on `packages/os/cache`, so it declares its own. That is the second consumer spec 014's question asked to wait for. Open Question 5.

**The reference declared its port in another package, which is the in-reference ground for criterion 10.1.** `backends/ioredis/ioredis.client.ts:11-17` imports `IRedisClient`, `IRedisPipeline`, `IRedisSubscriber`, `IRedisTransaction`, `ISetOptions` and `RedisPipelineResult` from `@stackra/contracts`. Discovery did not state this and it matters: the port lived in the contract package, so no single member owned the capability, and the HTTP backend's four call-time throws had nowhere to be declared. ADR-0035 and criterion 10.1 reverse it.

**The command taxonomy, read from the reference's own section comments** (`backends/ioredis/ioredis.client.ts:39-679`): Identity, String (11), Hash (11), List (10), Set (10), Sorted Set (11), Key (12, including both `scan` and `keys`), Server (6, including `time`), Lua Scripting (2), Pipeline and Transaction, Pub/Sub (3), Lifecycle. That is the shape the Core Command Set is drawn from below, and `keys` at line 425 is the operation criterion 7.6 makes a gate failure. `time` at line 459 is what criterion 9.3's "the instant that Exclusive Claim's Redis Instance reports" is available from.

**The reference's three lock scripts are correct and are carried over unchanged** (`scripts/definitions/atomic-lock.script.ts`): acquire is `SET KEYS[1] ARGV[1] NX PX ARGV[2]`, release is a compare-then-`DEL`, extend is a compare-then-`PEXPIRE`. Defect 18 is not in the scripts; it is in the service around them — a single `manager.connection()`, `autoExtend` defaulting to `true` with an uncleared `setInterval` at a third of the TTL, `expiresAt` updated without reading the script's return, and `Date.now()` read directly (`nestjs/locks/lock.service.ts:57-108`). The scripts are the asset; the service is the liability.

**Discovery's defect 16 is accurate but one of its three parts needs narrowing.** `utils/key-builder.util.ts:37-46` **does** throw `RedisConfigError` on a substitution the context does not record, so criterion 4.11 codifies behaviour the reference already had. What it does not do is escape the substituted value, so `{tenant}` = `"a:b"` and `{tenant}` = `"a"` with a second segment `"b"` produce one key — which is the part criterion 4.9 closes.

**The client library, and why the choice is confined to one entry point.** The Socket Driver needs a client that speaks RESP with connection events, pipelining and a subscriber mode; `ioredis` is what the reference used, so its behaviour under the failure modes Requirements 1 and 2 are about is the behaviour already documented in defects 1-3. This design proposes it and confines it to `src/socket/`, published from the `./socket` subpath as criterion 14.9 requires, declared as an optional peer dependency the way `packages/os/cache/tsdown.config.ts`'s header documents for an ecosystem entry point. **No version appears in this document**: `.agents/rules/versions.md` puts it in a `pnpm-workspace.yaml` catalog, and which catalog and which range is `dependency-steward`'s (Open Question 7). Every bound the reference delegated to that library is taken back: `retryStrategy` returns null, `maxRetriesPerRequest` is zero, `commandTimeout` is unset and `keyPrefix` is never passed — because a bound inside the library is a bound a test cannot advance and a namespace inside the library is defect 16.

**Prior art, and where it stops.** Load-before-run for scripts (`SCRIPT LOAD` at registration, `EVALSHA` thereafter, `EVAL` only on a `NOSCRIPT` classification) is how every mature client does it; the reference's variant — hash locally, never load, recover by `errorMessage.includes('NOSCRIPT')` — is the one thing here with no prior art, and criteria 8.2 and 8.5 close it. Decorrelated-jitter backoff (`min(ceiling, random(base, previous × 3))`) is AWS's published formula and is what criteria 2.5 and 2.6 describe; the reference's `baseDelay × multiplier ** attempt` with no cap and no randomisation is defect 3. A fencing-token lock over one instance is the standard single-node recipe; the quorum variant is a different algorithm with its own clock-drift criteria, which is why criteria 9.14 and 9.15 forbid claiming it rather than attempting it.

## Applicable Standards

| Standard                                                                                    | Governs                                                                                                                     | Enforced by                                                                                                            |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md`                   | Driver resolution is a keyed binding, not a manager base class; Amendment 1 names the Port Type for the capability          | spec 013's `driver-vocabulary.mjs`, scope `port` — not yet written                                                     |
| `.agents/specs/013-keyed-provider-resolution/design.md`                                     | `defineKeyed`, `defineDriver`, `contributeKeys`, `resolveKeyed`, the Key Table, the Child Scope answer of its Requirement 6 | spec 013's own gates — not yet written                                                                                 |
| `.agents/specs/014-cache-capability/design.md`                                              | the driver-package archetype this member is the fifth instance of: `core/` + `drivers/` + `errors/`, root binds nothing     | review; the shapes are read from the built member at `packages/os/cache/src/`                                          |
| `.agents/specs/016-queue-capability/requirements.md` Requirement 10, 12                     | the Driver Capability Report and the credential obligations this member instances                                           | review                                                                                                                 |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                                               | membership of `packages/os/*`; it lists `cache` and does not list `redis`                                                   | review — Open Question 1                                                                                               |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`                                 | the `platform` archetype: `core/` plus ecosystem entry points                                                               | `tools/scaffold/scaffold.mjs` reads `manifest.json`'s `archetype` — but `packages/os/cache` has none (Open Question 8) |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`                                   | Decision 5 — the root export binds nothing                                                                                  | no check exists — Open Question 10                                                                                     |
| `apps/academorix/docs/src/adr/0035-contract-packages.md`                                               | the Redis Port Type belongs to this member, not to `@stackra/contracts` (criterion 10.1)                                    | review                                                                                                                 |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                                          | the `exports` map, ESM-only, `types` + `import` per subpath                                                                 | `validate-repository.mjs` `STRUCT_CJS_ENTRY` — **scoped to four members, not this one**                                |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                                             | `__tests__/` inside the directory holding the code under test (criterion 14.10)                                             | no check exists — Open Question 10 (spec 014's design claimed `validate-repository.mjs`; it does not)                  |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`                               | one exported symbol per file, the kind suffix                                                                               | `STRUCT_MULTIPLE_EXPORTS`, `STRUCT_FILENAME_MISMATCH` — **scoped to four members, not this one**                       |
| `apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md`                       | the module contract block and TSDoc on every top-level export (criterion 14.11)                                             | `tools/scripts/doc-standard.mjs`, which covers `packages/os/**`                                                        |
| `apps/academorix/docs/src/adr/0032-import-specifier-style.md`                                          | import specifier form inside the member                                                                                     | `tools/scripts/import-style.mjs`                                                                                       |
| `apps/academorix/docs/src/adr/0019-testing-strategy.md`                                                | test levels and what a suite may start (Requirement 15)                                                                     | `pnpm test`                                                                                                            |
| `apps/academorix/docs/src/adr/0024-monorepo-package-taxonomy.md` · `.agents/rules/workspace-layout.md` | admission of a `packages/os/*` member and the absence of a product or brand literal (criterion 14.8)                        | `PLATFORM_IMPORTS_PRODUCT` catches an import, not a literal — Open Question 10                                         |
| `.agents/rules/versions.md`                                                                 | catalog references, never a literal version (criteria 14.2, 14.6)                                                           | `validate-repository.mjs` `LITERAL_VERSION`, `CATALOG_ENTRY_MISSING`                                                   |
| `.agents/rules/task-vocabulary.md`                                                          | the seven task names (criterion 14.1)                                                                                       | `validate-repository.mjs` `TASK_VOCABULARY`                                                                            |
| `.agents/rules/secrets.md`                                                                  | a Connection Credential is declared, never valued in a file (Requirement 12)                                                | `tools/scripts/secrets-doctor.mjs` prints key names only; no check reads a module for a value — Open Question 10       |
| `apps/academorix/docs/src/adr/0050-observability.md`                                                   | there is no logger member, so "diagnostic" here means an error and a handler payload, not a log sink                        | review                                                                                                                 |

**Fourteen criteria name a Workspace Quality Gate that does not exist**, and one names a check that exists but excludes this member. They are enumerated with the check each needs in Open Question 10 rather than left as review obligations: this is the fifth member of an archetype thirteen more will copy, and a rule enforced by a reviewer's memory is a rule that holds for five members and then stops.

## Glossary

Every term in `requirements.md`'s Glossary carries over unchanged. This document adds the following, and contradicts none of them.

| Term                                                        | Definition                                                                                                                                                                                                             |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Redis Driver                                                | The narrow port a Driver implements: connection lifecycle, one `dispatch`, one `dispatchBatch`, one subscriber channel, one enumeration page, script load, server instant, and a Capability Report. Eleven operations. |
| Command Descriptor                                          | The data form of one Command — its name, its arguments, which argument positions are keys, and the shape its reply decodes to. What the Redis Surface hands a Redis Driver.                                            |
| Command Table                                               | The frozen map from each published Command of the Redis Surface to the function that builds its Command Descriptor. The single declaration of the Core Command Set.                                                    |
| Reply Shape                                                 | The named decoding a Command Descriptor requests for its reply — `status`, `integer`, `bulk`, `array`, `map`, `nil-or-bulk`. Read by the Redis Surface, never by a Driver.                                             |
| Connection Supervisor                                       | The component that owns one Redis Instance's Connection State, its Establishment Deadline, its Reconnect Sequence and its Close Deadline. One per Redis Instance.                                                      |
| Redaction Policy                                            | The composition-recorded set of Command names whose arguments a diagnostic may report, plus the rule that every other Command's arguments are omitted.                                                                 |
| Credential Source                                           | The injected dependency from which a Driver reads a Connection Credential value by name. Supplied by the composition; never implemented by a module of the Redis Package.                                              |
| Scheduler                                                   | The injected dependency from which the Redis Package takes every scheduled delay — a Backoff Delay, an acquisition retry, an automatic extension.                                                                      |
| Script Record                                               | The set of Script Identities the Redis Surface records one Redis Instance as holding.                                                                                                                                  |
| Subscription Registry                                       | The record, per Redis Instance, of that Instance's Active Subscriptions and the Connections they hold. What bounds them against the Maximum Subscription Count.                                                        |
| Generation Scope                                            | A Child Scope a composition holds so that one Redis Instance's Connection can be replaced by disposing that scope and creating another. The design's answer to per-instance replacement.                               |
| Establishing · Established · Interrupted · Closing · Closed | The five Connection States `requirements.md` names, as the states of the lifecycle diagrammed below. `Closing` is terminal on a missed Close Deadline (criterion 3.11).                                                |
| Active                                                      | A Subscription's state once its Driver has confirmed every Subscription Channel that Subscription names. The state criterion 6.1 requires before a Subscription is reported.                                           |
| Close Deadline                                              | A count of milliseconds, taken from a Driver Configuration, within which a Connection reaches Closed. Used by criterion 3.11 and absent from `requirements.md`'s Glossary — Open Question 4.                           |

## Architecture

Three layers, one direction. The **Redis Surface** is what a Consumer Author holds: the wide `Redis` Port Type, built once, that turns a call into a Command Descriptor, applies the Instance Namespace to that Descriptor's key positions, encodes Values through the Value Encoder, enforces the Command Deadline, and decodes the reply by its Reply Shape. Beneath it the **Connection Supervisor** owns state and bounds. Beneath that a **Redis Driver** moves bytes. Nothing in a Driver knows the name of a Command, an Instance Namespace, a Value Encoder or a deadline.

```mermaid
graph TD
    CA["Consumer Author<br/>resolveRedis(resolver, redisKeyed, 'sessions')"] --> KB["Keyed binding<br/>REDIS"]
    KB -->|"key: socket (default)"| SURF1["Redis Surface"]
    KB -->|"key: null"| SURF2["Redis Surface"]
    SURF1 --> CT["Command Table<br/>Core Command Set + four groups"]
    SURF1 --> NS["applyNamespace<br/>key positions only"]
    SURF1 --> VE["Value Encoder"]
    SURF1 --> SUP1["Connection Supervisor"]
    SURF2 --> SUP2["Connection Supervisor"]
    SUP1 --> CLK["Clock"]
    SUP1 --> SCH["Scheduler"]
    SUP1 --> RND["Random Source"]
    SUP1 --> DRV1["SocketRedis<br/>implements RedisDriver"]
    SUP2 --> DRV2["NullRedis<br/>implements RedisDriver"]
    DRV1 --> CS["Credential Source"]
    subgraph "src/core — the port, the table, the surface, the supervisor"
      CT
      NS
      VE
      SURF1
      SURF2
      SUP1
      SUP2
      CLK
      SCH
      RND
    end
    subgraph "src/drivers/null — no dependency"
      DRV2
    end
    subgraph "src/socket — the ./socket entry point, one external dependency"
      DRV1
    end
```

The Socket Driver sits in `src/socket/` rather than in `src/drivers/socket/`, and that is the one place this member's layout departs from spec 014's. Criterion 14.9 requires the Socket Driver to be published from an entry point other than `"."`, and criterion 15.10 requires the `"."` entry point to pull no external runtime dependency; an entry point is a top-level directory under `src/` in the `platform` archetype, as `packages/os/cache/tsdown.config.ts` documents. Criterion 10.2 requires the Socket Driver and the Null Driver to be **in a directory named `drivers`**, so `src/socket/drivers/socket/` holds it: the entry point is `src/socket/`, and the word `drivers` is present on the path to each Driver. `src/drivers/null/` holds the Null Driver, which has no dependency and therefore belongs to the root entry point's tree.

### Connection State

```mermaid
stateDiagram-v2
    [*] --> Establishing: Driver constructed
    Establishing --> Established: Driver reports ready
    Establishing --> [*]: Establishment Deadline elapses<br/>resolution rejected (1.3)
    Established --> Interrupted: Driver reports a failure (1.8)
    Interrupted --> Established: a Reconnect Attempt succeeds (2.9)
    Interrupted --> Closed: Maximum Reconnect Attempt Count reached (2.7)
    Established --> Closing: resolver disposed (3.10)
    Interrupted --> Closing: resolver disposed (3.10)
    Closing --> Closed: Driver confirms close
    Closing --> Closing: Close Deadline elapses —<br/>handler invoked, state stays Closing (3.11)
    Closed --> [*]
```

`Closing` staying `Closing` on a missed deadline is deliberate and is defect 5 inverted. The reference emitted `DISCONNECTED` with the error message as the "reason" and called `forgetInstance` in a `finally`, so a socket that did not close was dropped from the manager's record while staying open, held by nothing. Here the record keeps saying `Closing`, because that is what is true, and the Connection Failure Handler is told.

### Establishment under a deadline

```mermaid
sequenceDiagram
    participant H as Host construction
    participant S as Connection Supervisor
    participant K as Clock
    participant C as Scheduler
    participant D as RedisDriver
    H->>S: open()
    S->>K: now()
    S->>C: after(establishmentDeadlineMs)
    S->>D: connect()
    D-->>S: failure listener registered, never removed (1.7)
    Note over S,D: whichever settles first wins; the loser is cancelled
    alt Driver reports ready first
        D-->>S: ready
        S->>S: state := Established (1.2)
        S-->>H: the Redis Instance
    else Scheduler fires first
        C-->>S: deadline elapsed
        S->>D: close()
        S-->>H: reject ConnectionEstablishmentTimeoutError<br/>naming the Key and the deadline (1.3)
    end
```

Two things this diagram fixes. The failure listener is registered **once and never removed** — the reference's `onReady` called `client.off('error', onError)` (`backends/ioredis/ioredis.backend.ts:226-239`), leaving a Node event emitter with no `error` handler, so a later socket error was an uncaught exception that can end the process. And the deadline is a Scheduler call rather than a wall-clock timer, which is what makes criterion 15.5 testable: a test advances the Scheduler and the rejection happens without the test suspending.

### Reconnection

```mermaid
sequenceDiagram
    participant S as Connection Supervisor
    participant R as Random Source
    participant C as Scheduler
    participant D as RedisDriver
    participant F as Connection Failure Handler
    D-->>S: failure after Established
    S->>S: state := Interrupted (1.8)
    S->>F: invoke with the failure (1.8)
    loop attempt 1 … Maximum Reconnect Attempt Count
        S->>R: next()
        S->>S: delay := min(ceiling, random(base, previous × 3))   %% 2.5, 2.6
        S->>C: after(delay)
        C-->>S: fired
        S->>D: connect()
        alt connected
            D-->>S: ready
            S->>S: state := Established, sequence ends (2.9)
        else failed
            D-->>S: failure
        end
    end
    S->>S: state := Closed (2.7)
    S->>F: invoke with the last attempt's failure (2.7)
```

A Command issued at any point inside that loop is **rejected**, not queued (criterion 2.8, `requirements.md` Assumption 11). The reference's answer was `maxRetriesPerRequest: null` — retry without limit — which is an offline queue with no name and no bound, and it is why a read issued while the server was down neither resolved nor rejected (defect 2).

### Dependency direction

`src/core` imports from `src/errors` and from `@stackra/container`, `@stackra/contracts` and nothing else. `src/drivers/null` imports from `src/core` and `src/errors`. `src/socket` imports from `src/core`, `src/errors` and its one external client library. **`src/core` imports from no driver directory**, in either direction, which is what makes criterion 10.12 checkable by reading imports. The member depends on no other `packages/os/*` member except `@stackra/container` and `@stackra/contracts`; in particular it acquires no dependency on `packages/os/cache`, per `requirements.md` Assumption 17. Tier direction (`tier:lib` may not depend on `tier:service`) is Turborepo's `boundaries` over the `tags` in this member's `turbo.jsonc`.

## Components

### 1. `Redis` — the Port Type, segmented by capability

**Responsibility:** publish every Command a Consumer Author issues, with the Commands of an Optional Command Group reachable only where the Driver satisfies that group.

**Location:** `src/core/redis.interface.ts`, with the group interfaces beside it. Declared in this member per ADR-0035 and criterion 10.1; named `Redis` per ADR-0038 Amendment 1 and criterion 3.2 — not `IRedisClient`, not `RedisDriver`, which is a different thing here.

```typescript
/** The four Optional Command Groups. `requirements.md` Assumption 6 fixes this list. */
export type OptionalCommandGroup = "transaction" | "subscription" | "enumeration" | "script";

/**
 * The capability: reach a Redis-protocol server.
 *
 * @typeParam TGroups - the Optional Command Groups the selected Driver satisfies.
 *   The parameter defaults to `never`, so the bare name `Redis` is the Core Command
 *   Set alone and criterion 15.13's assertion is a compile error rather than a
 *   run-time throw. A Consumer Author obtains a wider type by naming the groups the
 *   Redis Instance requires at the resolution site — see `resolveRedis`.
 */
export type Redis<TGroups extends OptionalCommandGroup = never> = RedisCore &
  ("transaction" extends TGroups ? TransactionCommands : unknown) &
  ("subscription" extends TGroups ? SubscriptionCommands : unknown) &
  ("enumeration" extends TGroups ? EnumerationCommands : unknown) &
  ("script" extends TGroups ? ScriptCommands : unknown);

/** The Token the Keyed Provider Definition is registered under. Resolves to the Core surface. */
export const REDIS: Token<Redis>;
```

`RedisCore` is the Core Command Set plus the four operations that are not Commands — state, health, batching and claiming:

```typescript
/** The Commands and operations every Driver the Key Table records satisfies. */
export interface RedisCore {
  /** This Redis Instance's Key, for a diagnostic a Consumer Author raises. */
  readonly key: string;

  /** The recorded Connection State. Never derived from whether this Instance is cached — criterion 1.9. */
  state(): ConnectionState;

  /**
   * The Connection State and, where it is not Established, the failure the
   * Connection Failure Handler was last invoked with — criterion 2.10.
   */
  health(): HealthReport;

  /** What the selected Driver satisfies — criteria 10.5, 10.6. */
  readonly capabilities: DriverCapabilityReport;

  // ── String Commands ────────────────────────────────────────────────────────
  /** @throws {InvalidKeyError} @throws {CommandTimeoutError} @throws {ConnectionStateError} */
  get<T>(key: string): Promise<ReadResult<T>>;
  set<T>(key: string, value: T, options?: WriteOptions): Promise<WriteOutcome>;
  mget<T>(keys: readonly string[]): Promise<readonly ReadResult<T>[]>;
  mset<T>(entries: Iterable<readonly [string, T]>): Promise<void>;
  incrementBy(key: string, by: number): Promise<number>;
  decrementBy(key: string, by: number): Promise<number>;
  append(key: string, suffix: string): Promise<number>;
  stringLength(key: string): Promise<number>;
  getRange(key: string, start: number, end: number): Promise<string>;

  // ── Hash · List · Set · Sorted Set Commands ────────────────────────────────
  // Declared in full in `src/core/commands/`, one Command Descriptor factory per
  // Command, and surfaced here by the same name. Listed in the Command Table below
  // rather than repeated: the shape of every one is the shape of the nine above.

  // ── Key Commands ──────────────────────────────────────────────────────────
  delete(...keys: readonly string[]): Promise<number>;
  unlink(...keys: readonly string[]): Promise<number>;
  exists(...keys: readonly string[]): Promise<number>;
  expire(key: string, durationMs: number): Promise<boolean>;
  timeToLive(key: string): Promise<number | null>;
  persist(key: string): Promise<boolean>;
  rename(from: string, to: string): Promise<void>;
  typeOf(key: string): Promise<RedisType>;

  // ── Server Commands ───────────────────────────────────────────────────────
  ping(): Promise<void>;
  /** The instant the server reports. Criterion 9.3 derives a Claim Expiry Instant from it. */
  serverInstant(): Promise<Date>;
  keyCount(): Promise<number>;

  // ── Pub/Sub, publish half ─────────────────────────────────────────────────
  /** Publishing needs no subscriber Connection, so it is Core; `subscribe` is not. */
  publish<T>(channel: string, payload: T): Promise<number>;

  // ── Command Batch ─────────────────────────────────────────────────────────
  /** Open a Command Batch over the Core Command Set — criterion 5.1. */
  batch(): CommandBatch;

  // ── Exclusive Claim ───────────────────────────────────────────────────────
  /** @throws {InvalidClaimDurationError} @throws {ClaimNotAcquiredError} */
  claim(resource: string, options: ClaimOptions): Promise<ClaimHandle>;
}
```

**`flushdb` and `flushall` are absent, and their absence is a decision.** Neither can respect an Instance Namespace: two Redis Instances against one server with different Namespaces are criterion 4.7's case, and a flush from one erases the other. The operation a caller wanted is `clearNamespace()`, which is in the enumeration group because it is a bounded scan-and-remove and reports a count of keys (criterion 7.7).

**`keys` is absent** — criterion 7.6 makes publishing it a gate failure, and `scan` in the enumeration group is what replaces it.

**`decrementBy` is present although it is `incrementBy(key, -by)`.** Spec 014 cut `decrement` for exactly that reason. Here the Redis protocol publishes `DECRBY` as a distinct command and criterion 5.1 requires every Core Command to be batchable by its own name, so the Command Table records both; the Surface method is one line over the Descriptor and the two are not aliases at the protocol level.

The four group interfaces:

```typescript
/** The Transaction Optional Command Group — criteria 5.5-5.7, 5.10. */
export interface TransactionCommands {
  /** Open a Transaction. Its Commands are applied without another client interleaving. */
  transaction(): Transaction;
  /**
   * Declare an Optimistic Watch over one or more keys.
   * @throws {EmptyWatchError} When `keys` records no key — criterion 5.8.
   */
  watch(keys: readonly string[]): Promise<WatchHandle>;
}

/** The Subscription Optional Command Group — Requirement 6. */
export interface SubscriptionCommands {
  /**
   * Open a Subscription and return it only once every Subscription Channel is confirmed.
   * @throws {SubscriptionFailedError} When a channel is not confirmed — criterion 6.2.
   * @throws {SubscriptionLimitError} When the Maximum Subscription Count is reached — criterion 6.6.
   */
  subscribe(channels: readonly string[], kind?: ChannelKind): Promise<Subscription>;
}

/** The Enumeration Optional Command Group — Requirement 7. */
export interface EnumerationCommands {
  /**
   * Report one Enumeration Page and its Enumeration Cursor.
   * @throws {InvalidPageSizeError} When the page size is not an integer greater than zero — criterion 7.5.
   * @throws {EnumerationTimeoutError} When the Enumeration Deadline elapses — criterion 7.8.
   */
  scan(options: EnumerationOptions): Promise<EnumerationPage>;
  /** Remove the keys one Enumeration Page reports; reports how many held a Value — criterion 7.7. */
  removePage(page: EnumerationPage): Promise<number>;
  /** Scan-and-remove over this Redis Instance's Instance Namespace. Bounded, page by page. */
  clearNamespace(): Promise<number>;
}

/** The Script Optional Command Group — Requirement 8. */
export interface ScriptCommands {
  /**
   * Run a registered Script, loading it into this Redis Instance where its Script
   * Identity is not recorded as held — criterion 8.2.
   * @throws {UnknownScriptError} When no Script is registered under `name` — criterion 8.7.
   * @throws {ScriptFailedError} When the run fails for any other reason — criterion 8.9.
   */
  runScript<T>(name: string, keys: readonly string[], args: readonly RedisArgument[]): Promise<T>;
  /** Record this Redis Instance as holding no Script Identity — criterion 8.6. */
  resetScriptRecord(): void;
}
```

### 2. `RedisDriver` — the eleven operations a Driver Author writes

**Responsibility:** move one Command Descriptor to a server and back, and report the Connection's own events. Nothing else.

**Location:** `src/core/redis-driver.interface.ts`. In `core/` and not in `drivers/`, because it is the contract both Drivers satisfy and neither owns.

```typescript
/**
 * What a Driver implements. Eleven operations against the reference's ninety.
 *
 * @remarks
 * A Driver receives Command Descriptors whose key arguments already carry the
 * Instance Namespace and whose Values are already Encoded Values. It applies no
 * namespace (criterion 4.5), decodes no Value, enforces no deadline and knows no
 * Command by name. Every bound in Requirements 1, 2, 7 and 9 is the Connection
 * Supervisor's, so that one test double controls all of them.
 */
export interface RedisDriver {
  /** What this Driver satisfies. Read at Host construction — criteria 10.5, 10.6, 10.8. */
  readonly capabilities: DriverCapabilityReport;

  /**
   * Establish the Connection. Settles when the Connection is usable.
   * The Connection Supervisor, not this operation, owns the Establishment Deadline.
   */
  connect(): Promise<void>;

  /**
   * Register the Connection failure listener. Called once, before `connect`, and
   * never unregistered while the Connection State is not Closed — criterion 1.7.
   */
  onFailure(listener: (failure: Error) => void): void;

  /** Close the Connection. Settles when the Connection is closed, or rejects. */
  close(): Promise<void>;

  /** Issue one Command Descriptor. Rejects with the server's error, unclassified. */
  dispatch(command: CommandDescriptor): Promise<RedisReply>;

  /**
   * Issue every Command Descriptor before awaiting the first reply, and report one
   * settled outcome per Descriptor, positionally — criteria 5.2, 5.3, 5.4.
   * @param atomic - `true` submits them as a Transaction; requires the transaction group.
   */
  dispatchBatch(
    commands: readonly CommandDescriptor[],
    atomic: boolean,
    watched?: WatchToken,
  ): Promise<BatchReply>;

  /** Open a subscriber Connection and confirm every channel before settling — criterion 6.1. */
  openSubscriber(channels: readonly string[], kind: ChannelKind): Promise<DriverSubscriber>;

  /** One Enumeration Page from the Driver's own cursor value, reported unaltered — criterion 7.3. */
  scanPage(cursor: string, match: string, count: number): Promise<DriverScanPage>;

  /** Load a Script and return the Script Identity the server recorded it under. */
  loadScript(source: string): Promise<string>;

  /** The instant the server reports — criterion 9.3. */
  serverInstant(): Promise<Date>;

  /**
   * Classify a rejection this Driver produced, so the Surface never reads a message.
   * Criterion 8.5's mechanism: `"script-missing"` is what makes an `EVALSHA`
   * recovery a classification rather than `errorMessage.includes('NOSCRIPT')`.
   */
  classify(failure: unknown): DriverFailureKind;
}

/** The named failure kinds a Driver reports. Closed set; a Driver never invents one. */
export type DriverFailureKind =
  | "script-missing"
  | "connection-lost"
  | "wrong-type"
  | "not-a-number"
  | "unsupported"
  | "server-error";
```

### 3. The Command Table and `CommandDescriptor`

**Location:** `src/core/commands/`, one file per command family, with `command-table.ts` as the frozen assembly.

```typescript
/** The data form of one Command. What the Surface builds and a Driver dispatches. */
export interface CommandDescriptor {
  /** The Redis command name and its subcommand words, e.g. `["SET"]`, `["SCRIPT","LOAD"]`. */
  readonly name: readonly string[];
  /** Every argument after the name, in wire order. */
  readonly args: readonly RedisArgument[];
  /** The zero-based positions within `args` that are keys — criterion 4.1's mechanism. */
  readonly keyPositions: readonly number[];
  /** How the reply is decoded. Read by the Surface; never by a Driver. */
  readonly reply: ReplyShape;
  /** The Optional Command Group this Command belongs to, or `null` for the Core Command Set. */
  readonly group: OptionalCommandGroup | null;
}

export type ReplyShape = "status" | "integer" | "bulk" | "nil-or-bulk" | "array" | "map" | "scan";
```

The console package uses the same shape: a CommandDescriptor carries its key positions and Reply Shape, and the Redis Package registers its command families via defineConsoleCommand. One descriptor type serves both the Redis protocol and the console CLI.

### 3. The Command Table and `CommandDescriptor`

**Responsibility:** declare, once, every Command the Redis Surface publishes, its key positions and its Reply Shape. The Core Command Set is this table's membership.

**Location:** `src/core/commands/`, one file per command family, with `command-table.ts` as the frozen assembly. The console package uses the same structure: a Command Family file collects related CLI commands, and the Command Table is the frozen assembly each capability publishes.

```typescript
/** The data form of one Command. What the Surface builds and a Driver dispatches. */
export interface CommandDescriptor {
  /** The Redis command name and its subcommand words, e.g. `["SET"]`, `["SCRIPT","LOAD"]`. */
  readonly name: readonly string[];
  /** Every argument after the name, in wire order. */
  readonly args: readonly RedisArgument[];
  /** The zero-based positions within `args` that are keys — criterion 4.1's mechanism. */
  readonly keyPositions: readonly number[];
  /** How the reply is decoded. Read by the Surface; never by a Driver. */
  readonly reply: ReplyShape;
  /** The Optional Command Group this Command belongs to, or `null` for the Core Command Set. */
  readonly group: OptionalCommandGroup | null;
}

export type RedisArgument = string | number | EncodedValue;
export type ReplyShape = "status" | "integer" | "bulk" | "nil-or-bulk" | "array" | "map" | "scan";
```

**The Core Command Set, fixing `requirements.md` Assumption 6.** Membership is stated as a table because criterion 10.7 requires every Driver to satisfy all of it and criterion 5.1 requires all of it to be batchable; a set nobody wrote down is a set no conformance suite can iterate.

| Family     | Commands                                                                                                                | Count |
| ---------- | ----------------------------------------------------------------------------------------------------------------------- | ----- |
| String     | `GET` `SET` `MGET` `MSET` `INCRBY` `DECRBY` `APPEND` `STRLEN` `GETRANGE`                                                | 9     |
| Hash       | `HGET` `HSET` `HDEL` `HGETALL` `HMGET` `HINCRBY` `HEXISTS` `HKEYS` `HVALS` `HLEN`                                       | 10    |
| List       | `LPUSH` `RPUSH` `LPOP` `RPOP` `LRANGE` `LLEN` `LREM` `LINDEX` `LSET` `LTRIM`                                            | 10    |
| Set        | `SADD` `SREM` `SMEMBERS` `SISMEMBER` `SCARD` `SPOP` `SRANDMEMBER` `SDIFF` `SINTER` `SUNION`                             | 10    |
| Sorted set | `ZADD` `ZREM` `ZRANGE` `ZRANGEBYSCORE` `ZRANK` `ZSCORE` `ZCARD` `ZCOUNT` `ZINCRBY` `ZREMRANGEBYSCORE` `ZREMRANGEBYRANK` | 11    |
| Key        | `DEL` `UNLINK` `EXISTS` `PEXPIRE` `PTTL` `PERSIST` `RENAME` `TYPE`                                                      | 8     |
| Server     | `PING` `TIME` `DBSIZE`                                                                                                  | 3     |
| Pub/Sub    | `PUBLISH`                                                                                                               | 1     |

**62 Commands, and the four groups outside them:** transaction (`MULTI` `EXEC` `DISCARD` `WATCH` `UNWATCH`), subscription (`SUBSCRIBE` `PSUBSCRIBE` `UNSUBSCRIBE` `PUNSUBSCRIBE`), enumeration (`SCAN` `HSCAN` `SSCAN` `ZSCAN`), script (`SCRIPT LOAD` `EVAL` `EVALSHA`). `EXPIRE`/`TTL` in seconds are absent in favour of `PEXPIRE`/`PTTL` in milliseconds, per `requirements.md` Assumption 3 — one unit, and the unit conversion the reference did in two directions in adjacent files does not exist. `INFO`, `MONITOR`, `FLUSHDB` and `FLUSHALL` are absent: the first two are diagnostics whose reply is a free-text blob with no Reply Shape, and the last two cannot respect an Instance Namespace.

**Behaviour — the one path every Command takes.** This is the whole Surface, and it is worth stating as an algorithm because eleven criteria land inside it:

```
function issue(surface, commandName, args):
    descriptor ← commandTable[commandName](args)                      # the only place a name is known
    if descriptor.group is not null and descriptor.group not in capabilities.groups:
        throw UnsupportedCommandGroupError(descriptor.group, key)     # 10.9
    for position in descriptor.keyPositions:                          # 4.1, 4.10
        assertKey(descriptor.args[position], position)
        descriptor.args[position] ← namespace + escape(descriptor.args[position])
    for position in descriptor.valuePositions:
        descriptor.args[position] ← encoder.encode(descriptor.args[position])   # 13.3, 13.4
    state ← supervisor.state()
    if state is not Established:
        throw ConnectionStateError(key, state, descriptor.name)       # 2.3, 2.8
    reply ← supervisor.withDeadline(commandDeadlineMs, descriptor)    # 2.1, 2.2
    value ← decode(reply, descriptor.reply, encoder)                  # 13.1, 13.5, 13.6
    return stripNamespace(value, descriptor.reply)                    # 4.2, 4.3
```

`supervisor.withDeadline` is the single point at which a Command can fail to settle, and it settles by racing the Driver's promise against one Scheduler call. There is no second timeout anywhere, which is what makes criterion 2.1 a property over the whole surface rather than a claim about each method.

### 4. `applyNamespace`, `assertKey` and `deriveKey`

**Responsibility:** make every key the Driver sees carry the Instance Namespace, make every key the Consumer Author sees carry none, and make both derivations injective.

**Location:** `src/core/keys/`.

```typescript
/**
 * Prepend an Instance Namespace to one supplied key.
 *
 * @remarks
 * Injective in the pair (namespace, key) — criterion 4.6. The mechanism is escaping
 * the separator inside the namespace, not concatenation: with a bare `namespace + ":" + key`,
 * namespace `"a"` with key `"b:c"` and namespace `"a:b"` with key `"c"` produce one string,
 * which is defect 16's third part seen from the other side.
 */
export function applyNamespace(namespace: string, key: string): string;

/**
 * Remove an Instance Namespace from a key a Driver reported — criteria 4.2, 4.3.
 * The exact inverse of `applyNamespace`, so `strip(apply(n, k)) === k` for every pair.
 */
export function stripNamespace(namespace: string, namespacedKey: string): string;

/**
 * Reject a key that is empty or consists only of whitespace.
 * @throws {InvalidKeyError} Naming the key's zero-based position in the Command — criterion 4.10.
 */
export function assertKey(key: unknown, position: number): asserts key is string;

/**
 * Derive a key from a key template and a substitution set.
 *
 * @throws {KeyTemplateError} When the template names a substitution the set does not
 *   record — criterion 4.11 — naming that substitution and that template.
 * @remarks Injective in the substitution set — criterion 4.9 — by the same escaping as
 *   `applyNamespace`. The reference's own documented example is `'{tenant}:{domain}:{id}'`
 *   with no escaping (`utils/key-builder.util.ts:25-30`), which is why that example is a
 *   defect rather than a feature (`requirements.md` Assumption 14).
 */
export function deriveKey(
  template: string,
  substitutions: Readonly<Record<string, string>>,
): string;
```

**The escape, stated once.** A separator inside a namespace or a substituted value is doubled; the separator between segments is single. `escape("a:b") = "a::b"`, so namespace `"a"` + key `"b:c"` is `"a:b::c"` and namespace `"a:b"` + key `"c"` is `"a::b:c"` — two strings, which is what criteria 4.6 and 4.9 require and what a bare concatenation cannot give. Doubling is chosen over percent-encoding because a Redis key is a binary-safe string with no reserved characters, so the only requirement on the encoding is injectivity, and doubling keeps a key readable in `redis-cli`.

### 5. `ValueEncoder`, `ReadResult` and absence

**Responsibility:** make a Value that was stored the Value that comes back, and make absence a different answer from every Value.

**Location:** `src/core/values/`.

```typescript
/** The pair of operations the composition records — criterion 13.4. */
export interface ValueEncoder {
  /**
   * @throws {ValueEncodingError} When this encoder produces no Encoded Value for
   *   `value` — criterion 13.3 — naming that Value's type.
   */
  encode(value: unknown): EncodedValue;
  /**
   * @throws {ValueDecodingError} When this encoder produces no Value from `encoded`
   *   — criterion 13.5.
   */
  decode(encoded: EncodedValue): unknown;
}

/** What a Redis Instance holds. A string or bytes; never a JavaScript object. */
export type EncodedValue = string | Uint8Array;

/**
 * What a read reports — criterion 13.2.
 *
 * @remarks
 * A discriminated union rather than `T | undefined`, the same decision and for the
 * same reason as `packages/os/cache/src/core/read-result.type.ts`: the reference's
 * `deserializeValue` returned `undefined` both for a stored JSON `null` and for a
 * missing key (`utils/serialize.util.ts:27-34`). Criterion 15.12's type-level
 * assertion is `@ts-expect-error` on `result.value` where `result.present` has not
 * been narrowed.
 */
export type ReadResult<T> =
  { readonly present: true; readonly value: T } | { readonly present: false };
```

**The default Value Encoder is self-describing, and that is a trade-off worth naming.** `taggedJsonEncoder` writes a string Value as `s:` followed by the string and every other Value as `j:` followed by its JSON text. Decoding reads the tag, so the payload `"123"` returns the string `"123"` and the number `123` returns the number — criterion 13.6, and defect 15 closed by construction rather than by a `try`/`catch` whose fallback guesses. The cost is that the stored bytes are not what another writer would store: a value written by `redis-cli SET k 123` has no tag and decodes as an error rather than as a number. So `rawStringEncoder` ships beside it for a Redis Instance that shares a keyspace with another writer, and criterion 13.7's default is the tagged one because a member's own keyspace is the common case and silent type corruption is the worse failure. Open Question 11 records where a reviewer would disagree.

### 6. `ConnectionSupervisor`

**Responsibility:** own one Redis Instance's Connection State, its Establishment Deadline, its Reconnect Sequence, its Command Deadline race and its Close Deadline.

**Location:** `src/core/connection/`.

```typescript
export type ConnectionState = "establishing" | "established" | "interrupted" | "closing" | "closed";

/** What `health()` reports — criteria 1.9, 2.10. */
export interface HealthReport {
  readonly key: string;
  readonly state: ConnectionState;
  /** The failure the Connection Failure Handler was last invoked with, or `null`. */
  readonly lastFailure: { readonly message: string; readonly at: Date } | null;
  /** How many Reconnect Attempts the current Reconnect Sequence has performed. */
  readonly reconnectAttempts: number;
}

export interface ConnectionSupervisor {
  /**
   * Establish the Connection, or reject.
   * @throws {ConnectionEstablishmentTimeoutError} When the Establishment Deadline
   *   elapses — criterion 1.3 — naming the Key and that deadline.
   */
  open(): Promise<void>;

  state(): ConnectionState;
  health(): HealthReport;

  /**
   * Issue one Command Descriptor under the Command Deadline.
   * @throws {ConnectionStateError} When the Connection State is not Established — criteria 2.3, 2.8.
   * @throws {CommandTimeoutError} When the Command Deadline elapses — criterion 2.2.
   */
  withDeadline(deadlineMs: number, command: CommandDescriptor): Promise<RedisReply>;

  /**
   * Close the Connection. Never rejects: a Connection that misses its Close Deadline
   * invokes the Connection Failure Handler and stays `closing` — criterion 3.11.
   */
  close(): Promise<void>;
}
```

**The Backoff Delay, in full.** Decorrelated jitter, one Random Source draw per attempt, capped by the Backoff Ceiling:

```
function backoffDelay(attemptIndex, previousDelay, config, random):
    base     ← config.backoffBaseMs
    upper    ← min(config.backoffCeilingMs, max(base, previousDelay × 3))    # 2.5
    return   base + floor(random.next() × (upper − base))                    # 2.6
```

Criterion 2.12's composition-time check is what makes this total: a Backoff Ceiling smaller than the first attempt's delay would make `upper < base` and the formula degenerate, so the Driver Configuration is rejected naming the Key and both values before any Instance exists. The reference had neither the cap nor the draw, which is defect 3: every client in a fleet retried in lockstep after a shared outage.

**Failure modes.** The Driver is the only dependency that can be unavailable, and every one of its failures is one of the six `DriverFailureKind` values. A Driver that rejects with something `classify` does not recognise is reported as `"server-error"`, which is the conservative reading: a Command fails and the Connection is left alone.

### 7. `CommandBatch` and `Transaction`

**Responsibility:** submit many Commands before awaiting the first, and report one outcome per Command.

**Location:** `src/core/batch/`.

```typescript
/** One Command's outcome inside a Command Batch or a Transaction — criteria 5.2, 5.4, 5.6. */
export type CommandOutcome<T = unknown> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: RedisError };

/**
 * An ordered collection of Commands submitted together.
 *
 * @remarks
 * Every method of `RedisCore` that issues a Core Command exists here with the same
 * name and the same arguments, returning `this`. That is not a second surface: both
 * are generated from the Command Table, so criterion 5.1 holds by construction and
 * `requirements.md` Assumption 7's obligation is discharged by there being one list.
 */
export interface CommandBatch extends BatchCommands<CommandBatch> {
  /**
   * Submit every recorded Command before awaiting the first outcome — criterion 5.3.
   * @returns one outcome per recorded Command, in the recorded order. An empty
   *   Command Batch returns an empty list — criterion 5.9.
   */
  execute(): Promise<readonly CommandOutcome[]>;
}

/** The same accumulation, applied without another client interleaving. */
export interface Transaction extends BatchCommands<Transaction> {
  /**
   * @returns `{ applied: true, outcomes }` where the Transaction was applied — with
   *   `outcomes` empty for a Transaction recording no Command — and
   *   `{ applied: false, reason: "watch-abandoned" }` where an Optimistic Watch
   *   observed a change. Criterion 5.7's distinguishability is the discriminant,
   *   not a `null` return.
   */
  execute(): Promise<TransactionResult>;
}

export type TransactionResult =
  | { readonly applied: true; readonly outcomes: readonly CommandOutcome[] }
  | { readonly applied: false; readonly reason: "watch-abandoned" };
```

Defect 12 is closed by the type: the reference's `exec` mapped `([_err, value]) => value` over the reply pairs, so a Transaction in which one Command failed returned a value list indistinguishable from complete success, and `null` meant both "watch abandoned" and "no Command recorded". Here the error is at its position and the two nulls are two different shapes.

### 8. `Subscription` and the Subscription Registry

**Responsibility:** hand back a Subscription that is already subscribed, bound how many exist, and close every one when the resolver closes.

**Location:** `src/core/subscriptions/`.

```typescript
export interface Subscription {
  /** `"active"` only once every Subscription Channel is confirmed — criterion 6.1. */
  readonly state: "active" | "closed";
  /** The Subscription Channels this Subscription currently names — criteria 6.10, 6.11. */
  readonly channels: readonly string[];

  /**
   * Register a Message Handler.
   * @throws {SubscriptionStateError} When this Subscription is not Active, naming its
   *   reported state — criterion 6.9.
   */
  onMessage(handler: MessageHandler): void;

  /** Add a Subscription Channel, confirmed before this settles. */
  add(channels: readonly string[]): Promise<void>;
  /** Remove one Subscription Channel; the Subscription stays Active — criterion 6.11. */
  remove(channels: readonly string[]): Promise<void>;
  /** Release every Connection this Subscription holds — criterion 6.5. */
  close(): Promise<void>;
}

/**
 * Invoked with each delivered Message.
 *
 * @remarks
 * `payload` is what the Driver delivered — a string or bytes, never parsed
 * (criterion 6.3, `requirements.md` Assumption 12). A Consumer Author who wants a
 * decoded payload applies the Value Encoder, which is Requirement 13's surface.
 */
export type MessageHandler = (message: {
  readonly channel: string;
  readonly pattern: string | null;
  readonly payload: EncodedValue;
}) => void | Promise<void>;
```

Four defects close here. **The Subscription is returned after the subscribe, not before** — the reference's constructor fired `void this.subscribeAll(list)` and its `catch` emitted a `subscribe` event with `count: 0`, so a failed subscribe was reported as a subscribe and messages published in between were lost with no signal (`backends/ioredis/ioredis.subscriber.ts:62`, `:119-134`). **Subscriber Connections are registered and bounded** — the Subscription Registry holds them per Redis Instance against the Maximum Subscription Count, where the reference constructed a fresh client per `subscribe()` call with no registry and no ceiling. **Closing releases the Connection** rather than calling `removeAllListeners()` and leaving the socket open. **A raising Message Handler reaches the Subscription Failure Handler** and the next Message is still delivered (criterion 6.4), where the reference swallowed listener errors by design.

### 9. Enumeration

**Responsibility:** walk a keyspace a bounded page at a time, carry the Driver's cursor unaltered, and terminate distinguishably.

**Location:** `src/core/enumeration/`.

```typescript
export interface EnumerationOptions {
  /** Matched within this Redis Instance's Instance Namespace; `"*"` when omitted. */
  readonly match?: string;
  /** @throws {InvalidPageSizeError} When not an integer greater than zero — criterion 7.5. */
  readonly pageSize?: number;
  /** An Enumeration Cursor a previous page reported — criterion 7.4. */
  readonly cursor?: EnumerationCursor;
  /** @throws {EnumerationTimeoutError} When it elapses — criterion 7.8. */
  readonly deadlineMs?: number;
}

/**
 * The cursor one Enumeration Page reports.
 *
 * @remarks
 * `value` is the Driver's own cursor, unaltered — criterion 7.3. `done` is what makes
 * the terminal cursor distinguishable from every earlier one (criterion 7.9), which a
 * raw value cannot be: Redis's `SCAN` reports `"0"` at the end and `"0"` is also where
 * an Enumeration starts, so a design that reported only the value would report the
 * first cursor and the last as equal.
 */
export interface EnumerationCursor {
  readonly value: string;
  readonly done: boolean;
}

export interface EnumerationPage {
  /** Keys with the Instance Namespace removed — criterion 4.3. At most `pageSize` — criterion 7.2. */
  readonly keys: readonly string[];
  readonly cursor: EnumerationCursor;
}
```

`removePage` reports **how many of the page's keys the Redis Instance held a Value under** (criterion 7.7), which it gets from the reply of one `UNLINK` over the page rather than from the number of Commands it queued. Defect 16's second part is exactly this: the reference loaded a tag set with `SMEMBERS`, queued one delete per member, ignored every per-command outcome, and both returned and logged the number of commands queued as the number of keys deleted.

### 10. The Script Record

**Responsibility:** load a Script once per Redis Instance, recover from a server restart by classification, and reset what it says it resets.

**Location:** `src/core/scripts/`.

```mermaid
sequenceDiagram
    participant C as Consumer Author
    participant S as Redis Surface
    participant R as Script Record (per Redis Instance)
    participant D as RedisDriver
    C->>S: runScript("claim-release", keys, args)
    S->>R: holds identity of "claim-release"?
    alt not recorded
        S->>D: loadScript(source)            %% criterion 8.2 — one round trip, then run
        D-->>S: identity
        S->>R: record identity
    end
    S->>D: dispatch(EVALSHA identity …)
    alt classify(failure) = "script-missing"
        S->>D: loadScript(source)            %% criterion 8.4 — reload, run once
        S->>D: dispatch(EVALSHA identity …)
        D-->>S: reply
    else any other failure
        S-->>C: ScriptFailedError naming the name, the Key and the failure   %% 8.9
    end
```

Defect 17 closes in three places. The Script is **loaded**, not hashed locally and hoped for, so the first run is one round trip rather than `EVALSHA` → `NOSCRIPT` → `EVAL`. The recovery branch reads `classify(failure) === "script-missing"` rather than `errorMessage.includes('NOSCRIPT')`. And `resetScriptRecord()` empties the record, where the reference's `flush()` body was a log line under a docstring claiming it cleared the cached hashes (`scripts/script-registry.service.ts:120-124`).

The record is **per Redis Instance** (criterion 8.3) because two Redis Instances reach two servers and one server's restart says nothing about the other's. The Script sources themselves are registered once on the package's `ScriptRegistry`, which bounds them by the Maximum Script Count (criterion 8.8) and rejects a second registration under one name (criterion 8.10).

### 11. The Exclusive Claim

**Responsibility:** take a named claim against one Redis Instance in one Command, tell its holder when it is lost, and never extend itself forever.

**Location:** `src/core/claims/`.

```typescript
export interface ClaimOptions {
  /** @throws {InvalidClaimDurationError} When not an integer greater than zero — criterion 9.13. */
  readonly durationMs: number;
  /** Within which an acquisition succeeds or is rejected. */
  readonly acquisitionDeadlineMs?: number;
  /** How many attempts one acquisition makes. */
  readonly attemptCount?: number;
  /**
   * Automatic extension is **requested**, never assumed — `requirements.md`
   * Assumption 9, reversing the reference's `autoExtend: true` default.
   */
  readonly automaticExtension?: { readonly maximumCount: number };
  /** Invoked when this Exclusive Claim is no longer recorded under this Claim Token. */
  readonly onLoss?: () => void;
}

export interface ClaimHandle {
  readonly resource: string;
  /** Drawn from the Random Source — criterion 9.2. */
  readonly token: string;
  /** Derived from the Claim Duration and the instant the Redis Instance reports — criterion 9.3. */
  readonly expiresAt: Date;

  /**
   * Extend this Exclusive Claim.
   * @returns `true` where the extension occurred; `false` where this Redis Instance no
   *   longer records the Exclusive Claim under this Claim Token — criterion 9.6 — in
   *   which case `expiresAt` is unchanged and the Claim Loss Handler has been invoked.
   */
  extend(): Promise<boolean>;

  /**
   * Release this Exclusive Claim.
   * @returns `true` where this Exclusive Claim was removed; `false` where the Claim
   *   Token does not match, leaving it recorded — criteria 9.4, 9.5.
   */
  release(): Promise<boolean>;
}
```

**Three Lua scripts, carried over from the reference unchanged** because they are correct: acquire is `SET key token NX PX duration`, release is `GET`-compare-then-`DEL`, extend is `GET`-compare-then-`PEXPIRE`. Criterion 9.1's "in one Command" is the `SET … NX PX`, and it is the line the reference's HTTP backend broke by testing `options.ex` first and emitting `SETEX` with the `NX` dropped (defect 11) — which cannot happen here, because the conditional write is one Command Descriptor built in one place and no Driver re-derives it.

**What changes from the reference is everything around them:**

| Reference                                                                      | Here                                                                                                   |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `autoExtend` defaults to `true`                                                | `automaticExtension` is absent unless requested — criterion 9.10                                       |
| `setInterval` at a third of the TTL, never cleared on an abandoned result      | the Scheduler, bounded by `maximumCount`, cleared on release — criteria 9.8, 9.9, 9.16                 |
| `extend()` writes `expiresAt` without reading the script's return              | `extend()` returns the script's answer and leaves `expiresAt` alone when it is `false` — criterion 9.6 |
| the extend timer's `catch` clears itself silently                              | a failed extension invokes the Claim Loss Handler — criterion 9.7                                      |
| `Date.now()` for `expiresAt`                                                   | the instant the Redis Instance reports — criterion 9.3                                                 |
| an exhausted attempt count and an elapsed timeout raise one `LockTimeoutError` | `ClaimNotAcquiredError` carries `reason: "deadline" \| "attempts"` — criterion 9.12                    |
| the file header and class docstring say "Redlock"                              | no name or document in this member names a quorum algorithm — criteria 9.14, 9.15                      |

Criterion 9.11 — an abandoned Exclusive Claim becomes available — is the `PX` on the acquiring Command, and it is why automatic extension must be bounded: an unbounded extension is the expiry deleted, which is the safety property the Claim Expiry Instant exists to provide.

### 12. The Driver Capability Report and the two checks over it

**Responsibility:** say what a Driver satisfies, refuse a composition that asks for more, and refuse a Command that asks for more.

**Location:** `src/core/capability/`.

```typescript
/** What the Redis Package publishes for one Driver — criteria 10.5, 10.6. */
export interface DriverCapabilityReport {
  /** Token Identity of the Driver this report describes. */
  readonly driver: string;
  /** The Optional Command Groups this Driver satisfies, in full. */
  readonly groups: readonly OptionalCommandGroup[];
  /** Whether this Driver requires a Connection Credential — criteria 11.9, 12.2. */
  readonly requiresCredential: boolean;
}

/**
 * Refuse a Host whose Key Entry requires a group its Driver does not satisfy.
 *
 * @throws {CapabilityGapError} Naming that Key and that Optional Command Group —
 *   criterion 10.8. Raised at Host construction, so defect 10's call-time throw
 *   naming a Driver the composer did not choose is unreachable.
 */
export function assertCapabilities(
  key: string,
  required: readonly OptionalCommandGroup[],
  report: DriverCapabilityReport,
): void;
```

The composition-time half is criterion 10.8 and the call-time half is criterion 10.9; the type-level half is criterion 15.13 and it lives in `resolveRedis` below. All three exist because each catches a different mistake: a configuration that asks for a group, a call that reaches for one, and a call site whose author never looked.

### 13. The Keyed Provider Definition, `resolveRedis` and the module — **the three blocked files**

**Responsibility:** bind `REDIS` to a Key Table of the two Drivers, resolve one Key's Redis Instance with its capability evidence, and let a second module contribute a Key Entry.

**Location:** `src/core/redis-core.module.ts`, `src/core/resolve-redis.ts`, `src/core/redis-module.ts`.

These three are the only files in this design that cannot be written today. `packages/os/container/src/` has no `keyed/` directory, so `defineKeyed`, `defineDriver`, `contributeKeys` and `resolveKeyed` do not exist. Every other file compiles against what `@stackra/container` publishes now.

```typescript
// BLOCKED: defineKeyed, defineDriver and driverConfig do not exist yet (spec 013).
export const redisKeyed = defineKeyed(REDIS, {
  keys: {
    socket: { driver: socketRedis, config: defaultSocketConfig },
    null: { driver: nullRedis },
  },
  defaultKey: "socket", // criterion 10.4
});

export type RedisKey = KeyOf<typeof redisKeyed>; // "null" | "socket"
```

```typescript
// BLOCKED: resolveKeyed does not exist yet (spec 013).
/**
 * Resolve one Redis Instance, narrowed to the Optional Command Groups the caller requires.
 *
 * @param requires - the groups this call site needs. Supplied as a literal tuple, so the
 *   returned type carries them — which is criterion 15.13's mechanism: `Redis<never>` has
 *   no `transaction` member, so reaching for one is a Type Checker error rather than
 *   defect 10's run-time throw.
 * @throws {CapabilityGapError} When the selected Driver's report does not record a
 *   required group — criterion 10.8, at the resolution site rather than at first call.
 * @throws {UnknownKeyError} Spec 013's, when the Key Table records no such Key.
 */
export function resolveRedis<const TRequired extends readonly OptionalCommandGroup[] = []>(
  resolver: IContainerResolver,
  definition: typeof redisKeyed,
  key?: RedisKey,
  requires?: TRequired,
): Redis<TRequired[number]>;
```

```typescript
// BLOCKED: contributeKeys and defineModule do not exist yet (specs 013, 004).
/** Declare Redis Instances for the importing module — criterion 10.13. */
export interface RedisModule extends ModuleDefinition {
  forFeature(name: string, instances: KeyTableOptions): ModuleDefinition;
}
```

**Worked example of what a composition looks like.** Three independently configured Redis Instances behind one token — the case `requirements.md` Requirement 3's user story describes, and the case the reference needed one `Symbol.for` token per name and one provider per name to express:

```typescript
export const identityModule = defineModule({
  name: "identity",
  imports: [redisModule],
  providers: [
    contributeKeys(redisKeyed, {
      cache: {
        driver: socketRedis,
        config: {
          host: "cache.internal",
          port: 6379,
          namespace: "identity:cache",
          // The credential's NAME, never its value — Open Question 3.
          credential: { name: "redis-cache-password" },
          requires: ["enumeration"],
        },
      },
      sessions: {
        driver: socketRedis,
        config: {
          host: "sessions.internal",
          port: 6379,
          namespace: "identity:session",
          credential: { name: "redis-sessions-password" },
          establishmentDeadlineMs: 2_000,
          requires: ["script", "enumeration"],
        },
      },
      locks: { driver: nullRedis }, // under test; the guarded path still runs
    }),
    IdentityService,
  ],
});
```

Two Key Entries name one Driver with different Driver Configurations, which is spec 013's Requirement 3 verbatim, and the third names a different Driver with no configuration at all. Nothing in the eight lines of `getRedisClientToken` or the configuration-shaped provider list of defect 8 has an equivalent here.

**The trap worth stating, as spec 014 states its own.** A module that contributes `cache`, `sessions` and `locks` and then resolves `REDIS` with no Key gets the **Default Key** — `socket`, this package's own, with the package's default configuration — not one of its three. The Keyed Token is one token with N Keys, so the Key is named at the resolution site.

### 14. The Credential Source and the Redaction Policy

**Responsibility:** get a Connection Credential value from the composition into a Driver without it passing through a file, and keep it and every Command argument out of every diagnostic.

**Location:** `src/core/secrets/`.

```typescript
/** What a Driver Configuration records: a credential's name, never its value. */
export interface CredentialRef {
  /** The name the composition's Credential Source answers to. */
  readonly name: string;
}

/**
 * The injected dependency a Driver reads a Connection Credential value from.
 *
 * @remarks
 * Criterion 12.9's mechanism, and the reason it is a dependency rather than a field of
 * the Driver Configuration: spec 013 requires a Driver Configuration to have a
 * Serializable Representation, and a serializable Key Table holding a credential value
 * is a credential value in data that round-trips through JSON. The Redis Package
 * implements no Credential Source — criterion 12.9 — it declares the port and the
 * composition binds it to whatever the deployment uses.
 */
export interface CredentialSource {
  /**
   * @throws {MissingCredentialError} When no value is recorded under `ref.name` —
   *   criterion 12.2 — naming the Key and the credential name, never a value.
   */
  read(ref: CredentialRef): string;
}

/** The composition-recorded allow-list of Command names whose arguments a diagnostic reports. */
export interface RedactionPolicy {
  /** Every Command not named here has its arguments omitted — criteria 12.4, 12.5. */
  readonly reportArgumentsFor: readonly string[];
}

/**
 * The one function every error constructor in this member uses to name a Command.
 *
 * @returns the Command's name, and its arguments only where the Redaction Policy names
 *   that Command. Criterion 12.4 is total because there is one such function and every
 *   diagnostic goes through it — the reference emitted every Command's arguments
 *   verbatim into an event payload (`observability/command-interceptor.service.ts:81-86`),
 *   which put a session token, a password hash and a personal identifier into a log
 *   through the capability's own instrumentation.
 */
export function describeCommand(command: CommandDescriptor, policy: RedactionPolicy): string;

/** Replace every `CredentialRef` in a Driver Configuration with a redaction marker — criterion 12.3. */
export function redactConfig(config: Readonly<Record<string, unknown>>): Record<string, unknown>;
```

`redactConfig` is total over the shape rather than over a field-name list: it replaces any value that is a `CredentialRef`, so a Driver Author who adds a second credential field gets redaction without editing a list. A field-name denylist is the design that fails on the field somebody adds later.

### 15. `SocketRedis` — the Driver that holds a Connection open

**Responsibility:** implement the eleven `RedisDriver` operations over one client library, for a standalone server.

**Location:** `src/socket/drivers/socket/`. The `./socket` entry point per criterion 14.9; the directory named `drivers` per criterion 10.2.

**Standalone only.** Cluster and sentinel are in `requirements.md`'s Out of scope, with the reason: defect 14 shows the reference got the cluster subscriber wrong by building a standalone Connection to node 0, and multi-key Commands across slots are a different correctness story. Each arrives later as its own Key Entry over this unchanged port.

```typescript
/** The Socket Driver's Driver Configuration. Every field is read once, at construction. */
export interface SocketRedisConfig {
  readonly host: string;
  readonly port: number;
  readonly database?: number;
  readonly username?: string;
  /** The credential's name — criterion 12.1 as this design reads it. Open Question 3. */
  readonly credential?: CredentialRef;
  /** Applied by the Redis Package, never passed to the client library — criteria 4.4, 4.5. */
  readonly namespace?: string;
  readonly establishmentDeadlineMs?: number;
  readonly commandDeadlineMs?: number;
  readonly closeDeadlineMs?: number;
  readonly backoffBaseMs?: number;
  readonly backoffCeilingMs?: number;
  readonly maximumReconnectAttemptCount?: number;
  readonly maximumSubscriptionCount?: number;
  readonly enumerationPageSize?: number;
  readonly enumerationDeadlineMs?: number;
  /**
   * Transport encryption. `certificateAuthorities` is required where `enabled` is
   * true — criterion 12.7. There is no field for declining verification: criterion
   * 12.8 makes recording one a gate failure, and a field that cannot be set legally
   * is a field that should not exist.
   */
  readonly encryption?: {
    readonly enabled: true;
    readonly certificateAuthorities: readonly string[];
  };
  /** The Optional Command Groups this Redis Instance requires — criterion 10.8. */
  readonly requires?: readonly OptionalCommandGroup[];
}
```

**The defaults, fixing `requirements.md` Assumption 8.** Each criterion requires a default to exist and names no number; these are the numbers, with the reason each is what it is. Open Question 9 is where a composer disputes one.

| Default                           | Value     | Why this number                                                                                                                                                                                    |
| --------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Establishment Deadline            | 5 000 ms  | A startup failure a human is watching for. Long enough for a TLS handshake across a region, short enough that a misconfigured host is an error rather than a hang. No reference precedent exists.  |
| Command Deadline                  | 3 000 ms  | Shorter than any sensible HTTP request budget, so a Redis outage fails a request rather than exhausting its pool. No reference precedent exists.                                                   |
| Close Deadline                    | 2 000 ms  | A close that has not happened in two seconds is not going to; the handler is told and the state stays `closing`.                                                                                   |
| Backoff base                      | 200 ms    | Below human perception, above the cost of a failed connect.                                                                                                                                        |
| Backoff Ceiling                   | 30 000 ms | The reference's library capped at 2 000 ms, which for a multi-minute outage is 30 reconnect attempts a minute per client.                                                                          |
| Maximum Reconnect Attempt Count   | 10        | With decorrelated jitter to a 30-second ceiling, roughly two minutes of trying — after which `Closed` is the honest answer. The reference's `DEFAULT_MAX_RETRIES` is 3, for a different operation. |
| Maximum Subscription Count        | 32        | A subscriber Connection per Subscription makes this a socket count; 32 is generous for one process and catches the unbounded loop defect 14 describes.                                             |
| Maximum Script Count              | 64        | Scripts are registered at composition time by a human writing Lua; 64 is far past any real composition and bounds a loop that registers them.                                                      |
| Enumeration Page Size             | 100       | One page is one round trip and one array; 100 keys is a page a caller can process without the server holding a long reply.                                                                         |
| Enumeration Deadline              | 3 000 ms  | The Command Deadline: an Enumeration Page is one Command.                                                                                                                                          |
| Claim Duration                    | 10 000 ms | The reference's `DEFAULT_LOCK_TTL`, carried over.                                                                                                                                                  |
| Acquisition Deadline              | 5 000 ms  | The reference's `DEFAULT_LOCK_TIMEOUT`, carried over.                                                                                                                                              |
| Acquisition Attempt Count         | 3         | The reference's `retries` default, carried over.                                                                                                                                                   |
| Maximum Automatic Extension Count | 10        | Ten extensions of a 10-second Claim Duration is 100 seconds of held claim, then a reported loss. `requirements.md` Assumption 9's "a caller who wants more sets it and owns the decision".         |

**What the client library is configured _not_ to do**, because a bound inside it is a bound a test cannot advance and a namespace inside it is defect 16:

| Library option         | Setting        | Why                                                                                  |
| ---------------------- | -------------- | ------------------------------------------------------------------------------------ |
| `retryStrategy`        | returns `null` | The Reconnect Sequence is the Connection Supervisor's — criteria 2.4-2.9             |
| `maxRetriesPerRequest` | `0`            | Defect 2 is this option set to `null`; a Command fails rather than retrying silently |
| `commandTimeout`       | unset          | The Command Deadline is the Supervisor's Scheduler race — criterion 2.1              |
| `connectTimeout`       | unset          | The Establishment Deadline is the Supervisor's — criterion 1.3                       |
| `keyPrefix`            | unset          | The Instance Namespace is the package's — criteria 4.4, 4.5                          |
| `lazyConnect`          | `true`         | `connect()` is an explicit operation the Supervisor times                            |

**How this is tested with no process but the test runner** (criterion 15.9). `SocketRedis` takes the client as an injected factory, so a test supplies a scripted stub that emits `ready`, emits a failure, or never settles. The library itself is exercised only by the conformance suite's contract assertions over the stub, and Open Question 12 records what that does not cover.

### 16. `NullRedis` — the Driver that reaches no server

**Responsibility:** answer every operation, hold nothing, open nothing.

**Location:** `src/drivers/null/`. Inside the root entry point's tree, because it has no dependency — which is what makes criterion 15.10 true while criterion 11.1 still has a Driver to be about.

Every criterion of Requirement 11 is one line, and two are decisions rather than lines:

**Criterion 11.5 — a claim through the Null Driver reports acquired.** The same call spec 014 made for its Conditional Write, for the same reason: a null driver means "no coordination is available here", and a guard written as `const claim = await redis.claim("invoices", …)` must run its guarded work rather than skip it. Reporting a failed acquisition would make disabling Redis silently disable the work the claim protects. The consequence is stated plainly in the member's `AGENTS.md`: the Null Driver provides no mutual exclusion, and a test that asserts mutual exclusion asserts it against the Socket Driver.

**Criterion 11.8 — the Null Driver's Capability Report.** It records all four Optional Command Groups, because a test wants the code path under test to run rather than to raise `UnsupportedCommandGroupError`. `requiresCredential` is `false` — criterion 11.9.

### 17. The Generation Scope — replacing one Redis Instance's Connection

**Responsibility:** give a Composition Author the operation `requirements.md`'s Discovery found does not survive the collapse to `defineKeyed`, in the only form spec 013 admits.

**Location:** `src/core/generation/`, published from `"."` as a plain helper over a resolver. It registers nothing, so criterion 10.11 is unaffected.

This is the design's answer to the finding `requirements.md` carries forward. ADR-0038 Decision 2's collapse holds for **resolution**: a named connection is a Key, its implementation is that Key's Driver, its host and credential are that Key's Driver Configuration, and two Keys naming one Driver is spec 013's Requirement 3. It collides with **lifecycle**: the reference's most-used lifecycle operation is `reconnect(name)`, which disconnects and forgets one instance while the manager lives, and spec 013 criterion 6.6 makes publishing exactly that a gate failure — as does criterion 3.9 here. Spec 013 criterion 6.5's answer is a Child Scope, and this is its concrete shape.

```typescript
/**
 * One generation of one Redis Instance's Connection.
 *
 * @remarks
 * The Key Entry whose Connection is to be replaceable declares its Driver at
 * `Scope.REQUEST`, so spec 013's `resolveKeyed` caches the Keyed Instance on the
 * Child Scope rather than on the Root Resolver. Replacement is then the disposal of
 * one Child Scope, which is the one record of liveness spec 013's Requirement 6 exists
 * to keep. A Key Entry whose Connection never needs replacing declares `Scope.DEFAULT`
 * and is closed when the Root Resolver is.
 */
export interface RedisGeneration<TRequired extends readonly OptionalCommandGroup[] = []> {
  /** The Redis Instance of the current generation. */
  current(): Redis<TRequired[number]>;
  /**
   * Replace this generation. Creates the new Child Scope **before** disposing the old,
   * so no window exists in which the composition holds no Connection; then awaits the
   * old scope's disposal, which closes the old Connection through its Driver's disposer.
   */
  replace(): Promise<void>;
  /** Dispose the current generation. */
  dispose(): Promise<void>;
}

/** @throws {InvalidScopeError} Spec 013's, where the Key Entry's Driver is not `Scope.REQUEST`. */
export function redisGeneration<const TRequired extends readonly OptionalCommandGroup[]>(
  root: IRootResolver,
  key: RedisKey,
  requires?: TRequired,
): RedisGeneration<TRequired>;
```

```mermaid
sequenceDiagram
    participant CA as Composition Author
    participant G as RedisGeneration
    participant R as Root Resolver
    participant S1 as Child Scope (gen 1)
    participant S2 as Child Scope (gen 2)
    CA->>G: replace()
    G->>R: createScope()
    R-->>G: S2
    G->>S2: resolveRedis(… key)
    Note over S2: new Connection reaches Established (1.2)
    G->>S1: dispose()
    S1-->>G: the old Driver's disposer settled — Connection Closed (3.10)
    Note over R: every Redis Instance the Root Resolver produced<br/>is untouched (3.12)
```

**What this costs, stated exactly.** A Child Scope is the unit of disposal, so disposing a generation disposes **every** Keyed Instance that scope produced — not one Connection. A composition that needs per-Connection replacement therefore holds **one Generation Scope per Key**, not one per composition. That is the cost `requirements.md` Assumption 4 says is worth naming: the reference's `reconnect("sessions")` was one call against a shared manager; here it is one scope per replaceable Connection, created up front. The gain is that there is exactly one record of whether a Connection is live — the resolver's — where the reference had two that could disagree, and defect 5 is precisely them disagreeing: `forgetInstance` in a `finally` dropped a socket that had not closed from the manager's record while it stayed open.

**Nothing here asks ADR-0038 to change.** The finding is narrower: a keyed capability whose instances hold an operating-system resource needs a documented answer to "replace one instance without disposing the resolver", and spec 013 answers it with a Child Scope rather than with silence. This section is that answer written down for the first member that needs it.

## Folder structure

```text
packages/os/redis/
├── src/
│   ├── core/
│   │   ├── redis.interface.ts                    Redis<TGroups> — the Port Type (3.2)
│   │   ├── redis-core.interface.ts               RedisCore — the Core Command Set surface
│   │   ├── transaction-commands.interface.ts     the transaction group (5.5–5.7, 5.10)
│   │   ├── subscription-commands.interface.ts    the subscription group (R6)
│   │   ├── enumeration-commands.interface.ts     the enumeration group (R7)
│   │   ├── script-commands.interface.ts          the script group (R8)
│   │   ├── optional-command-group.type.ts        the four group names
│   │   ├── redis-driver.interface.ts             RedisDriver — the eleven operations
│   │   ├── driver-failure-kind.type.ts           the six classifications (8.5)
│   │   ├── redis.token.ts                        REDIS
│   │   ├── clock.interface.ts                    Clock  — Open Question 5
│   │   ├── clock.token.ts                        CLOCK  — identity "Clock"
│   │   ├── system-clock.ts                       the production Clock
│   │   ├── scheduler.interface.ts                Scheduler (2.11, 9.16, 15.3)
│   │   ├── scheduler.token.ts                    SCHEDULER
│   │   ├── system-scheduler.ts                   the production Scheduler
│   │   ├── random-source.interface.ts            Random Source (9.2, 15.4)
│   │   ├── random-source.token.ts                RANDOM_SOURCE
│   │   ├── system-random-source.ts               the production Random Source
│   │   ├── create-redis-surface.ts               the one issue() path — the whole Surface
│   │   ├── commands/
│   │   │   ├── command-descriptor.interface.ts   CommandDescriptor
│   │   │   ├── reply-shape.type.ts               ReplyShape
│   │   │   ├── string-commands.ts                9 Descriptor factories
│   │   │   ├── hash-commands.ts                  10
│   │   │   ├── list-commands.ts                  10
│   │   │   ├── set-commands.ts                   10
│   │   │   ├── sorted-set-commands.ts            11
│   │   │   ├── key-commands.ts                   8
│   │   │   ├── server-commands.ts                3
│   │   │   ├── pubsub-commands.ts                PUBLISH (core) + the subscription group
│   │   │   ├── transaction-commands.ts           MULTI EXEC DISCARD WATCH UNWATCH
│   │   │   ├── enumeration-commands.ts           SCAN HSCAN SSCAN ZSCAN
│   │   │   ├── script-commands.ts                SCRIPT LOAD, EVAL, EVALSHA
│   │   │   ├── command-table.ts                  the frozen assembly — the Core Command Set (10.7)
│   │   │   ├── decode-reply.ts                   ReplyShape → value
│   │   │   ├── index.ts
│   │   │   └── __tests__/
│   │   │       ├── command-table.test.ts         62 core Descriptors, key positions asserted
│   │   │       └── decode-reply.test.ts
│   │   ├── keys/
│   │   │   ├── apply-namespace.ts                4.1, 4.6
│   │   │   ├── strip-namespace.ts                4.2, 4.3
│   │   │   ├── assert-key.ts                     4.10
│   │   │   ├── derive-key.ts                     4.9, 4.11
│   │   │   ├── index.ts
│   │   │   └── __tests__/
│   │   ├── values/
│   │   │   ├── value-encoder.interface.ts        ValueEncoder
│   │   │   ├── encoded-value.type.ts             EncodedValue
│   │   │   ├── read-result.type.ts               ReadResult<T> (13.2)
│   │   │   ├── tagged-json-encoder.ts            the default (13.7)
│   │   │   ├── raw-string-encoder.ts             for a shared keyspace — Open Question 11
│   │   │   ├── index.ts
│   │   │   └── __tests__/
│   │   │       ├── tagged-json-encoder.test.ts
│   │   │       └── read-result.test-d.ts         15.12, vitest typecheck mode
│   │   ├── connection/
│   │   │   ├── connection-state.type.ts          the five states
│   │   │   ├── health-report.interface.ts        1.9, 2.10
│   │   │   ├── connection-supervisor.interface.ts
│   │   │   ├── create-connection-supervisor.ts   R1, R2, 3.10, 3.11
│   │   │   ├── backoff-delay.ts                  2.5, 2.6
│   │   │   ├── with-deadline.ts                  2.1, 2.2, 7.8 — the one race
│   │   │   ├── assert-connection-config.ts       1.6, 2.12, 4.8
│   │   │   ├── index.ts
│   │   │   └── __tests__/
│   │   ├── batch/
│   │   │   ├── command-outcome.type.ts           5.2, 5.4, 5.6
│   │   │   ├── command-batch.interface.ts        5.1, 5.3, 5.9
│   │   │   ├── transaction.interface.ts          5.5, 5.7, 5.10
│   │   │   ├── create-command-batch.ts           generated from the Command Table
│   │   │   ├── index.ts
│   │   │   └── __tests__/
│   │   ├── subscriptions/
│   │   │   ├── subscription.interface.ts         6.1, 6.9, 6.10, 6.11
│   │   │   ├── message-handler.type.ts           6.3, 6.4
│   │   │   ├── subscription-registry.ts          6.5, 6.6, 6.7, 6.8
│   │   │   ├── index.ts
│   │   │   └── __tests__/
│   │   ├── enumeration/
│   │   │   ├── enumeration-cursor.interface.ts   7.3, 7.9
│   │   │   ├── enumeration-page.interface.ts     7.1, 7.2
│   │   │   ├── enumeration-options.interface.ts  7.5, 7.8
│   │   │   ├── remove-page.ts                    7.7
│   │   │   ├── clear-namespace.ts                the bounded replacement for FLUSHDB
│   │   │   ├── index.ts
│   │   │   └── __tests__/
│   │   ├── scripts/
│   │   │   ├── script-registry.ts                8.1, 8.8, 8.10
│   │   │   ├── script-record.ts                  8.3, 8.6
│   │   │   ├── run-script.ts                     8.2, 8.4, 8.5, 8.7, 8.9
│   │   │   ├── index.ts
│   │   │   └── __tests__/
│   │   ├── claims/
│   │   │   ├── claim-options.interface.ts        9.8, 9.10, 9.13
│   │   │   ├── claim-handle.interface.ts         9.1, 9.4, 9.6
│   │   │   ├── claim-scripts.ts                  the three Lua sources, carried over
│   │   │   ├── acquire-claim.ts                  9.1–9.3, 9.12
│   │   │   ├── automatic-extension.ts            9.7, 9.9, 9.16
│   │   │   ├── index.ts
│   │   │   └── __tests__/
│   │   ├── capability/
│   │   │   ├── driver-capability-report.interface.ts  10.5, 10.6
│   │   │   ├── assert-capabilities.ts            10.8
│   │   │   ├── index.ts
│   │   │   └── __tests__/
│   │   ├── secrets/
│   │   │   ├── credential-ref.interface.ts       12.1
│   │   │   ├── credential-source.interface.ts    12.9
│   │   │   ├── redaction-policy.interface.ts     12.5
│   │   │   ├── describe-command.ts               12.4 — the one diagnostic path
│   │   │   ├── redact-config.ts                  12.3
│   │   │   ├── index.ts
│   │   │   └── __tests__/
│   │   ├── generation/
│   │   │   ├── redis-generation.interface.ts     3.8
│   │   │   ├── redis-generation.ts               3.8, 3.12
│   │   │   ├── index.ts
│   │   │   └── __tests__/
│   │   ├── redis-core.module.ts                  ← BLOCKED on defineKeyed (3.1, 10.3, 10.4)
│   │   ├── resolve-redis.ts                      ← BLOCKED on resolveKeyed (3.4, 15.13)
│   │   ├── redis-module.ts                       ← BLOCKED on contributeKeys (10.13)
│   │   └── index.ts                              ./core subpath — exports the bindings
│   ├── drivers/
│   │   └── null/
│   │       ├── null-redis.ts                     R11
│   │       ├── null-redis-config.interface.ts
│   │       ├── define-null-redis.ts              defineFactory today; defineDriver later
│   │       ├── index.ts
│   │       └── __tests__/null-redis.test.ts
│   ├── socket/
│   │   ├── drivers/
│   │   │   └── socket/
│   │   │       ├── socket-redis.ts               the eleven operations
│   │   │       ├── socket-redis-config.interface.ts
│   │   │       ├── socket-client-factory.interface.ts   injected, so 15.9 holds
│   │   │       ├── classify-failure.ts           8.5's six kinds
│   │   │       ├── define-socket-redis.ts        defineFactory today; defineDriver later
│   │   │       ├── index.ts
│   │   │       └── __tests__/
│   │   │           ├── socket-redis.test.ts
│   │   │           └── socket-redis-establishment.test.ts
│   │   └── index.ts                              ./socket subpath (14.9) — one external dep
│   ├── conformance/
│   │   ├── driver-conformance-suite.ts           10.7 over the Command Table, per Driver
│   │   ├── scripted-driver.ts                    the in-process double every suite uses
│   │   ├── index.ts                              ./conformance subpath, for a Driver Author
│   │   └── __tests__/
│   ├── errors/
│   │   ├── redis.error.ts                        abstract base
│   │   ├── … one file per error class (see Error handling)
│   │   ├── index.ts
│   │   └── __tests__/redis-errors.test.ts
│   ├── index.ts                                  "." — types, tokens, errors. Binds nothing (10.11)
│   └── __tests__/
│       ├── surface.test.ts                       14.5, 10.11, 10.12
│       └── vocabulary.test.ts                    9.15, 10.14, 7.6, 3.5, 3.7, 3.9, 10.15
├── AGENTS.md                                     9.14 · the Null Driver's claim caveat · the word `drivers`
├── README.md · CHANGELOG.md · LICENSE
├── manifest.json                                 { "archetype": "platform" } — 14.3
├── package.json · turbo.jsonc · tsconfig.json
├── tsdown.config.ts                              four entry points: index, core, socket, conformance
└── vitest.config.ts
```

**Three files are marked `← BLOCKED`** and they are the three that need spec 013. Every other file compiles against `@stackra/container` as it stands: `define-null-redis.ts` and `define-socket-redis.ts` use `defineFactory` with the configuration captured at the call site, exactly as `packages/os/cache/src/drivers/memory/define-memory-cache.ts` does today, and become `defineDriver` with `driverConfig<SocketRedisConfig>()` when spec 013 lands — at which point the configuration arrives from the Key Entry instead of from the call site, and no other file changes.

**`src/index.ts` re-exports a subset of `core`.** Criterion 10.11 forbids the root registering an implementation and criterion 10.12 forbids it importing a module of another entry point, so the root publishes the Port Type, the group interfaces, `REDIS`, `Clock`, `Scheduler`, `RandomSource` and their tokens, `ReadResult`, `DriverCapabilityReport`, `CredentialRef`, `CredentialSource`, `RedactionPolicy`, the `RedisGeneration` helper and every error class — and **not** `redisKeyed`, `redisModule` or either Driver. A composer reaches those at `@stackra/redis/core` and `@stackra/redis/socket`, where the choice is visible in their own manifest. This is the same departure from the `ts-platform` template that `packages/os/cache/src/index.ts` already records.

## Data Model

Nothing here is persisted by this member; every structure below is in-process, and the "source of truth" column is what holds it.

```typescript
/** One Redis Instance, as the Redis Surface holds it. One per Key, per resolver. */
export interface RedisInstanceRecord {
  readonly key: string;
  readonly namespace: string;
  readonly driver: RedisDriver;
  readonly encoder: ValueEncoder;
  readonly config: ResolvedInstanceConfig;
  state: ConnectionState;
  lastFailure: { readonly message: string; readonly at: Date } | null;
  reconnectAttempts: number;
  readonly scriptRecord: Set<string>;
  readonly subscriptions: Set<Subscription>;
}

/** Every bound, after defaults are applied. Read once; never re-read. */
export interface ResolvedInstanceConfig {
  readonly establishmentDeadlineMs: number;
  readonly commandDeadlineMs: number;
  readonly closeDeadlineMs: number;
  readonly backoffBaseMs: number;
  readonly backoffCeilingMs: number;
  readonly maximumReconnectAttemptCount: number;
  readonly maximumSubscriptionCount: number;
  readonly maximumScriptCount: number;
  readonly enumerationPageSize: number;
  readonly enumerationDeadlineMs: number;
  readonly required: readonly OptionalCommandGroup[];
}

/** One Exclusive Claim, as its holder holds it. Never shared between holders. */
export interface ClaimRecord {
  readonly resource: string;
  readonly namespacedKey: string;
  readonly token: string;
  expiresAt: Date;
  extensionCount: number;
  readonly maximumExtensionCount: number;
  cancelExtension: (() => void) | null;
  readonly onLoss: (() => void) | null;
}
```

```mermaid
erDiagram
    REDIS_INSTANCE_RECORD ||--o{ SUBSCRIPTION : "registers"
    REDIS_INSTANCE_RECORD ||--o{ CLAIM_RECORD : "records against"
    REDIS_INSTANCE_RECORD ||--|| RESOLVED_INSTANCE_CONFIG : "reads once"
    REDIS_INSTANCE_RECORD ||--o{ SCRIPT_IDENTITY : "holds"
    SCRIPT_REGISTRY ||--o{ SCRIPT_SOURCE : "registers by name"
    SCRIPT_SOURCE ||--o{ SCRIPT_IDENTITY : "derives"
    REDIS_INSTANCE_RECORD {
        string key
        string namespace
        string state
        int reconnectAttempts
    }
    SUBSCRIPTION {
        string state
        int channelCount
    }
    CLAIM_RECORD {
        string resource
        string token
        timestamp expiresAt
        int extensionCount
    }
```

| Field                                   | Type                | Nullable | Meaning                                                                   | Mutable after write                                                                                              |
| --------------------------------------- | ------------------- | -------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `RedisInstanceRecord.key`               | `string`            | no       | Which Key of the Key Table produced this Redis Instance                   | No — a different Key is a different Instance                                                                     |
| `RedisInstanceRecord.namespace`         | `string`            | no       | The Instance Namespace every key of this Instance carries                 | No — read once at Driver construction (criterion 4.8 validates it there)                                         |
| `RedisInstanceRecord.state`             | `ConnectionState`   | no       | The recorded Connection State                                             | **Yes** — the one mutable field the design has, per the lifecycle diagram                                        |
| `RedisInstanceRecord.lastFailure`       | object              | yes      | What `health()` reports when the state is not Established                 | **Yes** — replaced each time the Connection Failure Handler is invoked                                           |
| `RedisInstanceRecord.reconnectAttempts` | `number`            | no       | Position within the current Reconnect Sequence; the Backoff Delay's input | **Yes** — reset to zero when the sequence ends (criterion 2.9)                                                   |
| `RedisInstanceRecord.scriptRecord`      | `Set<string>`       | no       | The Script Identities this Redis Instance holds (criterion 8.3)           | **Yes** — added on load, emptied by `resetScriptRecord` (criterion 8.6)                                          |
| `RedisInstanceRecord.subscriptions`     | `Set<Subscription>` | no       | The Active Subscriptions bounded by the Maximum Subscription Count        | **Yes** — a Subscription is added on open and removed on close                                                   |
| `ResolvedInstanceConfig.*`              | `number` / list     | no       | Every bound, after defaults                                               | No — read once; a changed bound is a new Redis Instance                                                          |
| `ClaimRecord.token`                     | `string`            | no       | The Claim Token the Exclusive Claim is recorded under                     | No — a new token is a new acquisition                                                                            |
| `ClaimRecord.expiresAt`                 | `Date`              | no       | The Claim Expiry Instant                                                  | **Yes** — advanced only by an extension the server confirmed (criterion 9.6)                                     |
| `ClaimRecord.extensionCount`            | `number`            | no       | How many automatic extensions have occurred                               | **Yes** — bounded by `maximumExtensionCount` (criterion 9.9)                                                     |
| `ClaimRecord.cancelExtension`           | function            | yes      | Cancels the scheduled automatic extension                                 | **Yes** — set on acquisition, called on release. The reference's uncleared `setInterval` is this field's absence |

**No credential value appears in any structure above.** `SocketRedisConfig.credential` is a `CredentialRef` — a name — and the value a Driver reads from the Credential Source is passed to the client library and held by nothing this member declares. `ResolvedInstanceConfig` deliberately records no credential field at all, so a structure that reaches a diagnostic has nothing to redact.

### Migrations

None. This member persists nothing and declares no schema. The Script Record and the Subscription Registry are in-process and rebuilt with the Redis Instance; the keys a Redis Instance holds on a server are that server's, and criterion 8.6's reset exists precisely because a server restart is the only "migration" this member can observe.

## Correctness Properties

Property 1: Connection State follows establishment and reported failure

For every Redis Instance and every ordering of the events its Driver produces — `ready`, a failure before `ready`, a failure after `ready` — the Connection State the Redis Surface records is `establishing` from construction until the Driver reports `ready`, `established` from that report until a later failure, and `interrupted` from any failure the Driver reports after `ready`, with the Connection Failure Handler invoked exactly once per such failure and with that failure as its argument.
**Validates: Requirements 1.1, 1.2, 1.8**

Property 2: Establishment is refused at its Establishment Deadline, and the deadline is the configured one

For every Establishment Deadline of N milliseconds taken from a Driver Configuration and every Driver that has not reported `ready` when the injected Scheduler has advanced N milliseconds from the Connection's construction, the resolution of that Redis Instance rejects with a diagnostic whose text contains that Redis Instance's Key and the number N, and the Driver's `close` has been called; and for every Driver that reports `ready` before that advance, the resolution settles successfully.
**Validates: Requirements 1.3, 1.4**

Property 3: A Connection failure is observed for as long as the Connection is not Closed

For every Redis Instance and every sequence of failures its Driver reports at any instant at which the recorded Connection State is not `closed`, each such failure reaches the Redis Surface — the Driver's failure listener registered before `connect` is never unregistered while the state is not `closed` — so no reported failure is unobserved and no failure reaches a Driver that has no listener.
**Validates: Requirements 1.7**

Property 4: A health report distinguishes Connection State from residency

For every Redis Instance and every recorded Connection State, the report the Redis Surface produces names that Connection State and, where that state is not `established`, the failure the Connection Failure Handler was last invoked with; and for every pair of Redis Instances whose resolution status differs while their Connection States are equal, the two reports name equal Connection States — so no report is a function of whether the Redis Instance is cached.
**Validates: Requirements 1.9, 2.10**

Property 5: Every deadline-bearing operation settles within its deadline

For every operation the Redis Surface carries a deadline for — a Command with its Command Deadline, an Enumeration with its Enumeration Deadline — and for every Driver behaviour including one that never settles, the operation's promise settles once the injected Scheduler has advanced past that deadline, rejecting with a diagnostic naming the operation (a Command by its name, an Enumeration by that deadline), that Redis Instance's Key and that deadline.
**Validates: Requirements 2.1, 2.2, 7.8**

Property 6: A Command against a Connection that is not Established is refused by state

For every Command and every recorded Connection State other than `established`, issuing that Command rejects with a diagnostic naming that Redis Instance's Key and that Connection State, before the Command reaches the Driver — so no Command is queued, retried or held for a later reconnection.
**Validates: Requirements 2.3, 2.8**

Property 7: A Reconnect Sequence is begun by interruption, bounded by its attempt count, and ended by success

For every Redis Instance whose Connection State becomes `interrupted`, a Reconnect Sequence begins; for every such sequence in which some Reconnect Attempt returns the Connection to `established`, the recorded state becomes `established`, the attempt counter returns to zero and no further Reconnect Attempt occurs; and for every such sequence in which the Maximum Reconnect Attempt Count of attempts all fail, the recorded state becomes `closed` and the Connection Failure Handler is invoked with the failure the last attempt reported.
**Validates: Requirements 2.4, 2.7, 2.9**

Property 8: Every Backoff Delay is capped and staggered

For every Reconnect Sequence and every Reconnect Attempt within it, the Backoff Delay scheduled before that attempt is at most the Backoff Ceiling that Redis Instance's Driver Configuration records, is at least the configured backoff base, and is a function of that attempt's position in its sequence and exactly one draw from the Random Source — so that two Reconnect Sequences over equal configuration and unequal Random Source draws produce unequal delay sequences.
**Validates: Requirements 2.5, 2.6**

Property 9: A Driver Configuration outside its admitted domain is refused before a Redis Instance exists

For every Establishment Deadline that is not an integer greater than zero, every Backoff Ceiling smaller than the first Reconnect Attempt's Backoff Delay, and every Instance Namespace that is not a string, constructing the Driver with that Driver Configuration rejects with a diagnostic naming that Key and the offending value or values, and produces no Redis Instance and no Connection.
**Validates: Requirements 1.6, 2.12, 4.8**

Property 10: Every instant, every delay and every random value comes from an injected dependency

For every module of the Redis Package, no instant is read other than through the injected Clock, no delay is scheduled other than through the injected Scheduler — including an Establishment Deadline, a Command Deadline, a Backoff Delay, an Enumeration Deadline, an acquisition retry and an automatic extension — and no random value is produced other than through the injected Random Source; so that replacing the three injected dependencies replaces every source of nondeterminism in the member.
**Validates: Requirements 1.10, 2.11, 9.16, 15.2, 15.3, 15.4**

Property 11: Advancing the injected time sources drives every deadline without suspension

For every bound the member enforces — an Establishment Deadline, a Command Deadline, a Claim Expiry Instant, a Backoff Delay — and for every test that advances the injected Clock or the injected Scheduler past that bound, the corresponding behaviour (a rejected resolution, a rejected Command, an Exclusive Claim available for acquisition, a performed Reconnect Attempt) is observable within the same synchronous test body without that test awaiting wall-clock time.
**Validates: Requirements 15.5, 15.6, 15.7, 15.8**

Property 12: One Keyed Token, one Redis Instance per Key

For every Key Table recording N Key Entries, and for every pair of those Key Entries — including a pair naming one Driver with unequal Driver Configurations — a resolution naming each Key through the single Keyed Token returns two Redis Instances with distinct Connections and distinct Instance Namespaces, and every Redis Instance the member produces is reached through that one Keyed Token rather than through any Token derived from a Key's name.
**Validates: Requirements 3.3, 3.4**

Property 13: The Default Key is the one the Keyed Provider Definition recorded

For every Keyed Resolution Request supplying no Key, against every Host, the Redis Instance returned is the one the Key recorded as the Default Key when the Keyed Provider Definition was written selects; and for every sequence of operations performed after Host construction, that answer is unchanged.
**Validates: Requirements 3.6**

Property 14: A replacement Redis Instance comes from a Child Scope created after the release

For every Key whose Redis Instance a Child Scope produced and whose Child Scope was then disposed, a resolution naming that Key from a Child Scope created after that disposal returns a Redis Instance whose Connection is distinct from the disposed one and whose Connection State reaches `established` independently; and no operation on the parent resolver produced that replacement.
**Validates: Requirements 3.8**

Property 15: Disposing a resolver closes every Connection and every Subscription it produced

For every resolver that produced one or more Redis Instances, and for every Active Subscription those Redis Instances hold, disposing that resolver calls each Redis Instance's Driver's close, closes each Active Subscription's own Connection, and leaves each such Redis Instance's recorded Connection State `closed` where the Driver confirmed the close — including for a Redis Instance whose Key Entry names the Null Driver.
**Validates: Requirements 3.10, 6.7, 11.10**

Property 16: A Connection that misses its Close Deadline is reported and stays Closing

For every Redis Instance whose Driver's close has not settled when the injected Scheduler has advanced past that Redis Instance's Close Deadline, the Connection Failure Handler is invoked with a failure naming that Redis Instance's Key, the recorded Connection State remains `closing`, and the disposal that requested the close settles rather than rejecting.
**Validates: Requirements 3.11**

Property 17: Disposing a Child Scope leaves the parent resolver's Connections at their states

For every Child Scope that produced one or more Redis Instances and every Redis Instance the Child Scope's parent resolver produced, disposing that Child Scope leaves each parent-produced Redis Instance's recorded Connection State exactly as it was immediately before the disposal, and calls no close on any parent-produced Driver.
**Validates: Requirements 3.12**

Property 18: An Instance Namespace is applied inside the package and removed from every reported key

For every Instance Namespace, every Command of the Command Table and every key-bearing argument position that Command's Descriptor declares, the argument the Driver receives at that position is the namespaced form of the key the Consumer Author supplied; and every key the Redis Surface reports back — a key in a reply, a key of an Enumeration Page — carries that Instance Namespace removed, so that supplying a key and reading it back yields the key supplied, for every Instance Namespace and every key.
**Validates: Requirements 4.1, 4.2, 4.3, 4.4**

Property 19: Namespaced key derivation is injective

For every pair of (Instance Namespace, key) pairs that are not equal, the two namespaced keys derived are not equal.
**Validates: Requirements 4.6**

Property 20: Two Instance Namespaces partition one Driver

For every pair of Redis Instances naming one Driver and recording unequal Instance Namespaces, and for every key one of the two holds a Value under and the other does not, a read of that key through the Instance that holds no Value reports absence.
**Validates: Requirements 4.7**

Property 21: Key template derivation is injective and total in its substitutions

For every key template and every pair of substitution sets that are not equal, the two derived keys are not equal; and for every key template naming a substitution the supplied substitution set does not record, the derivation rejects with a diagnostic naming that substitution and that key template.
**Validates: Requirements 4.9, 4.11**

Property 22: A blank key is refused by position, across the surface

For every Command of the Command Table, every key-bearing argument position that Command declares, and every key that is empty or consists only of whitespace, issuing that Command rejects with a diagnostic naming that position, and the Command does not reach the Driver.
**Validates: Requirements 4.10**

Property 23: A Command Batch and a Transaction report one outcome per Command, positionally

For every ordered collection of Commands submitted as a Command Batch or as a Transaction, and for every subset of those Commands whose replies are failures, the reported outcome list has the same length as the collection, its element at each position reports the outcome of the Command at that position, a failing Command's outcome carries its failure at its own position, and a failure at one position leaves an outcome reported at every other position.
**Validates: Requirements 5.2, 5.4, 5.5, 5.6**

Property 24: Every Command of the Core Command Set is available on every Driver and in a Command Batch

For every Command the Command Table records with no Optional Command Group, that Command is present on the Redis Surface, present on the Command Batch surface with the same name and arguments, and dispatchable by every Driver the Key Table records — so that the conformance suite run against any Driver exercises the whole Core Command Set and no member of it exists in one surface and not the other.
**Validates: Requirements 5.1, 10.7**

Property 25: A Command Batch is submitted before its first outcome is awaited

For every Command Batch recording two or more Commands, the Driver receives every recorded Command Descriptor before the Redis Surface awaits the reply of the first — observable as the Driver's recorded receive order preceding the first await in every run.
**Validates: Requirements 5.3**

Property 26: An abandoned Transaction is distinguishable from an empty one

For every Optimistic Watch over a non-empty key list followed by a Transaction, where any watched key changed after the declaration the reported result records that the Transaction was not applied together with the abandonment reason, and where no watched key changed the reported result records that the Transaction was applied together with one outcome per recorded Command — so that a Transaction recording no Command reports applied with an empty outcome list, which is a different value from every abandonment.
**Validates: Requirements 5.7**

Property 27: An argument outside an operation's admitted domain is refused by name

For every Optimistic Watch naming no key, every Enumeration Page Size that is not an integer greater than zero, every Script name the Redis Surface holds no Script for, and every Claim Duration that is not an integer greater than zero, the operation rejects with a diagnostic naming the offending argument — and, for a Script name, also the Script names the Redis Surface holds — before any Command reaches the Driver.
**Validates: Requirements 5.8, 7.5, 8.7, 9.13**

Property 28: A Subscription is Active only after every Subscription Channel is confirmed

For every set of Subscription Channels and every Driver confirmation ordering, the Subscription the Redis Surface reports is Active only once the Driver has confirmed every channel in the set; and where the Driver fails to confirm any channel, the operation rejects with a diagnostic naming that Subscription Channel and that Redis Instance's Key, and no Subscription is reported.
**Validates: Requirements 6.1, 6.2**

Property 29: A Message payload is reported as the Driver delivered it

For every Message a Driver delivers and every registered Message Handler, the payload the handler receives is byte-for-byte the payload the Driver delivered — in particular a payload whose text parses as a number is delivered as that text, not as a number.
**Validates: Requirements 6.3**

Property 30: A raising Message Handler costs no later Message

For every Subscription, every sequence of delivered Messages and every subset of deliveries at which a registered Message Handler raises, the Subscription Failure Handler is invoked once per raise with the raised error, and every subsequent Message the Driver delivers still reaches every registered Message Handler.
**Validates: Requirements 6.4**

Property 31: Closing a Subscription releases every Connection it holds

For every Subscription and every set of Subscription Channels it names, closing that Subscription closes each Connection that Subscription holds and removes it from its Redis Instance's Subscription Registry, so the count of Active Subscriptions decreases by exactly one and a subsequent open succeeds where the ceiling had been reached.
**Validates: Requirements 6.5**

Property 32: Active Subscriptions never exceed the configured Maximum Subscription Count

For every Redis Instance whose Driver Configuration records a Maximum Subscription Count of N and every sequence of opens and closes against it, the number of Active Subscriptions after each operation is at most N, and every open attempted while that number equals N rejects with a diagnostic naming N.
**Validates: Requirements 6.6, 6.8**

Property 33: A Message Handler registration against a Subscription that is not Active is refused

For every Subscription whose state is not Active, registering a Message Handler rejects with a diagnostic naming that Subscription's reported state, and no Message subsequently delivered reaches that handler.
**Validates: Requirements 6.9**

Property 34: A Subscription reports the Subscription Channels it currently names

For every Subscription and every sequence of channel additions and removals applied to it, the channel set the Subscription reports equals the set of Subscription Channels currently confirmed for it; and for every removal from a Subscription naming more than one channel, the Subscription remains Active and every Message published to a remaining channel is delivered.
**Validates: Requirements 6.10, 6.11**

Property 35: An Enumeration Page is bounded and carries a cursor

For every Enumeration begun against a Redis Instance holding any number of keys, and for every Enumeration Page Size N, each reported Enumeration Page records at most N keys and is reported together with exactly one Enumeration Cursor.
**Validates: Requirements 7.1, 7.2**

Property 36: An Enumeration Cursor is opaque, ordered and terminating

For every Enumeration over a Redis Instance holding a finite set of keys: each reported Enumeration Cursor carries the value the Driver reported for that page unaltered; supplying a reported Enumeration Cursor reports the page that follows the page that cursor was reported with; the union of the pages reported until the terminal cursor covers every key the Redis Instance held throughout the Enumeration; and the terminal cursor is distinguishable from every cursor that Enumeration reported earlier, including where its Driver-reported value equals the value the Enumeration began from.
**Validates: Requirements 7.3, 7.4, 7.9**

Property 37: A page removal reports a count of keys, not of attempts

For every Enumeration Page and every subset of its keys the Redis Instance holds a Value under at the instant of removal, the number the removal reports equals the size of that subset — so a page in which some keys were already absent reports fewer than the page's key count, and a page whose removal Commands all issued but some failed reports fewer than the number of Commands issued.
**Validates: Requirements 7.7**

Property 38: A Script Identity is a function of its source, recorded per Redis Instance

For every pair of Script sources, the derived Script Identities are equal if and only if the sources are equal; and for every pair of Redis Instances and every Script, the Script Record of one Redis Instance records that Script's Script Identity independently of the other's — so loading a Script into one Redis Instance records nothing for the other.
**Validates: Requirements 8.1, 8.3**

Property 39: A Script's first run against a Redis Instance loads it

For every registered Script and every Redis Instance whose Script Record does not record that Script's Script Identity, running that Script loads it into that Redis Instance and then runs it, in that order, with exactly one load; and for every subsequent run against the same Redis Instance with the record unchanged, no load occurs.
**Validates: Requirements 8.2**

Property 40: A missing Script Identity is recovered once, by classification, and every other failure is reported

For every Script run whose failure the Driver classifies as a missing Script Identity, the Redis Surface loads that Script into that Redis Instance and runs it exactly once more, and the decision to do so is taken from the Driver's classification rather than from any text of the failure; and for every Script run whose failure the Driver classifies as anything else, the run rejects with a diagnostic naming that Script name, that Redis Instance's Key and the reported failure, with no reload and no second run.
**Validates: Requirements 8.4, 8.5, 8.9**

Property 41: Resetting a Redis Instance's Script Record empties it

For every Redis Instance and every set of Script Identities its Script Record holds, resetting that record leaves it recording no Script Identity, so the next run of each of those Scripts against that Redis Instance loads that Script.
**Validates: Requirements 8.6**

Property 42: Script registration is bounded and its names are unique

For every sequence of Script registrations against one Redis Package instance with a Maximum Script Count of N, the number of registered Scripts after each registration is at most N and every registration attempted at N rejects with a diagnostic naming N; and for every pair of registrations supplying one name, the second rejects with a diagnostic naming that name and leaves the first registered.
**Validates: Requirements 8.8, 8.10**

Property 43: An Exclusive Claim is acquired in one Command and excludes every other acquisition

For every resource name and every set of two or more concurrent acquisitions against one Redis Instance backed by a Driver that holds Values, exactly one acquisition succeeds and reports a Claim Token while its Claim Expiry Instant has not passed, each acquisition is attempted as exactly one Command against exactly one Redis Instance, and every other acquisition in the set is rejected. The Null Driver is excluded from the domain by criterion 11.5, which requires it to report every acquisition as acquired.
**Validates: Requirements 9.1**

Property 44: A Claim Token is drawn from the Random Source and never repeats

For every sequence of acquisitions, each reported Claim Token is derived from draws from the Random Source, and no two acquisitions in the sequence report equal Claim Tokens for unequal draws — so a Claim Token is never derived from the resource name, the instant, or a counter.
**Validates: Requirements 9.2**

Property 45: A Claim Expiry Instant is derived from the Redis Instance's reported instant

For every acquisition with a Claim Duration of N milliseconds, the reported Claim Expiry Instant equals the instant that Exclusive Claim's Redis Instance reported for that acquisition advanced by N milliseconds — not the instant the holding process's own clock reports.
**Validates: Requirements 9.3**

Property 46: A release removes exactly the Exclusive Claim the supplied Claim Token holds

For every Exclusive Claim and every Claim Token supplied to a release: where the supplied Claim Token is the one the Exclusive Claim is recorded under, the Exclusive Claim is removed and the release reports the removal; and where it is not, the Exclusive Claim remains recorded under its own Claim Token with its Claim Expiry Instant unchanged and the release reports that no Exclusive Claim was removed.
**Validates: Requirements 9.4, 9.5**

Property 47: An extension is a compare-and-extend whose failure reaches the holder

For every extension of an Exclusive Claim: where the Redis Instance records that Exclusive Claim under the supplied Claim Token, the extension occurs and the recorded Claim Expiry Instant advances; and where it does not, the extension reports that it did not occur, the recorded Claim Expiry Instant is unchanged, and where a Claim Loss Handler was recorded for that Exclusive Claim, that handler is invoked exactly once.
**Validates: Requirements 9.6, 9.7**

Property 48: Automatic extension is requested, bounded, and ends in a reported loss

For every Exclusive Claim: where no automatic extension was requested, the number of extensions performed equals the number the Consumer Author requested explicitly; where automatic extension was requested with a Maximum Automatic Extension Count of N, the number of automatic extensions performed is at most N and extension stops at the earlier of the Consumer Author's release and the Nth extension; and where the Nth extension is reached, no further extension is scheduled and the Claim Loss Handler is invoked exactly once.
**Validates: Requirements 9.8, 9.9, 9.10**

Property 49: An abandoned Exclusive Claim becomes available at its Claim Expiry Instant

For every Exclusive Claim that its holder neither releases nor extends, an acquisition of the same resource attempted at any instant after that Exclusive Claim's Claim Expiry Instant succeeds, and one attempted before it does not.
**Validates: Requirements 9.11**

Property 50: A failed acquisition names which bound it exhausted

For every acquisition that does not succeed, the rejection carries a discriminant recording whether the Acquisition Deadline elapsed or the Acquisition Attempt Count was exhausted, and that discriminant agrees with which of the two the acquisition actually reached.
**Validates: Requirements 9.12**

Property 51: A Driver Capability Report agrees with that Driver's behaviour

For every Driver the Key Table records, the Redis Package publishes exactly one Driver Capability Report; and for every Optional Command Group and every Command of that group, issuing that Command against that Driver succeeds or fails with a server-level failure where the report records that the Driver satisfies that group, and is rejected as unsupported where the report records that it does not — so the report is never a claim the Driver contradicts.
**Validates: Requirements 10.5, 10.6**

Property 52: A required Optional Command Group a Driver does not satisfy fails Host construction

For every Key Entry whose Driver Configuration records that its Redis Instance requires a set of Optional Command Groups, and for every such group the Key Entry's Driver's Capability Report does not record, Host construction rejects with a diagnostic naming that Key and that Optional Command Group, and no Connection is opened.
**Validates: Requirements 10.8**

Property 53: A Key Entry naming an unrecorded Driver identity fails Host construction

For every Key Entry naming a Driver identity for which the Redis Package's Key Table records no Key Entry and no module declares a Key Contribution, Host construction rejects with a diagnostic naming that Driver identity and the Keys the Key Table records.
**Validates: Requirements 10.16**

Property 54: A Command of an unsatisfied Optional Command Group is refused before it is issued

For every Redis Instance and every Command whose Command Descriptor records an Optional Command Group the selected Driver's Capability Report does not record, issuing that Command — alone, in a Command Batch, or inside a Transaction — rejects with a diagnostic naming that Optional Command Group and that Redis Instance's Key without reaching the Driver; and every Command of a group the report does record is accepted for dispatch.
**Validates: Requirements 5.10, 10.9**

Property 55: A contributed Key Entry answers for its Key

For every module declaring a Key Contribution for the Redis Package's Keyed Token, a resolution naming that Contribution's Key returns a Redis Instance produced by that Key Entry's Driver with that Key Entry's Driver Configuration, rather than by any Key Entry the Redis Package's own Key Table records.
**Validates: Requirements 10.13**

Property 56: The Null Driver answers every operation, holds nothing and reaches no server

For every sequence of operations applied to a Redis Instance whose Key Entry names the Null Driver: its Connection State is `established` from resolution; every Command that records a Value is accepted and no Value is held; every read reports absence for every key it names; every Command Batch reports one outcome per recorded Command; every acquisition of an Exclusive Claim reports the Exclusive Claim as acquired together with a Claim Token; every Subscription is reported Active and delivers no Message; every Enumeration reports an Enumeration Page recording no key; and no socket, process or file descriptor is opened by any of them.
**Validates: Requirements 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7**

Property 57: A Connection Credential comes from the composition, and its absence fails Host construction

For every Driver whose Capability Report records that it requires a Connection Credential: the value that Driver presents is the one the composition supplied for the credential name its Driver Configuration records, read at Host construction; no module of the Redis Package supplies or defaults that value; and for every Key Entry naming such a Driver and recording no credential, Host construction rejects with a diagnostic naming that Key and that credential name and no Connection is opened.
**Validates: Requirements 12.1, 12.2, 12.9**

Property 58: No diagnostic carries a Connection Credential or an unlisted Command argument

For every diagnostic the Redis Package produces — an error message, an error's public fields, and the argument passed to the Connection Failure Handler or the Subscription Failure Handler — and for every Connection Credential value the composition supplied, that value does not occur in the diagnostic; and for every Command the diagnostic names, the Command's name occurs and its arguments occur if and only if the Redaction Policy the composition recorded names that Command.
**Validates: Requirements 12.3, 12.4, 12.5**

Property 59: An encrypted Connection is established only against a verified certificate

For every Key Entry recording that its Redis Instance's Connection uses transport encryption, the Connection reaches `established` only where the Driver verified the server's certificate against the certificate authority set that Key Entry records; and for every server certificate that set does not verify, the Connection does not reach `established` and the resolution rejects.
**Validates: Requirements 12.7**

Property 60: A Value round-trips through the recorded Value Encoder

For every Value the recorded Value Encoder produces an Encoded Value for, recording that Value under a key and then reading that key reports a Value equal to the Value recorded; every Encoded Value a Redis Instance holds was produced by that recorded Value Encoder; and for every Value that is a string — including a string whose text parses as a number, as `null`, or as a JSON object — the reported Value is that same string.
**Validates: Requirements 13.1, 13.4, 13.6**

Property 61: Absence is distinguishable from every reported Value

For every Value the recorded Value Encoder can encode and every key, the result of a read of a key holding that Value is distinguishable from the result of a read of a key holding no Value — in particular where the held Value is `undefined`, `null`, the empty string, or zero.
**Validates: Requirements 13.2**

Property 62: A Value the encoder cannot encode and an Encoded Value it cannot decode are refused

For every Value the recorded Value Encoder produces no Encoded Value for, the Command rejects with a diagnostic naming that Value's type and records nothing; and for every Encoded Value a Redis Instance holds that the recorded Value Encoder produces no Value from, the read rejects with a diagnostic naming that key and that Redis Instance's Key rather than reporting a substitute Value or absence.
**Validates: Requirements 13.3, 13.5**

Property 63: The published surface holds no per-instance lifecycle operation

For every symbol the Redis Package publishes from any of its entry points, none is an operation that derives a Token from a Redis Instance's name, changes which Key is the Default Key after the Host is constructed, closes one Redis Instance's Connection while the resolver that produced it remains undisposed, or records a Driver against a Key after the Host is constructed; and where one is, the Workspace Quality Gate reports a failure naming that operation.
**Validates: Requirements 3.5, 3.7, 3.9, 10.15**

Property 64: The root entry point binds nothing and reaches no sibling entry point

For every symbol the Redis Package's `"."` entry point exports, that symbol is a type, a Token, an error class, or a plain function that registers no implementation of the Redis Port Type; and for every module the `"."` entry point's module graph reaches, that module belongs to no other entry point of the Redis Package — so importing `"."` pulls neither Driver and no external runtime dependency. Where either holds otherwise, the Workspace Quality Gate reports a failure naming that entry point or module.
**Validates: Requirements 10.11, 10.12**

Property 65: A published name claims only what the member implements

For every published symbol and every document of the Redis Package, no name identifies an Exclusive Claim operation or its documentation with an algorithm requiring agreement among more than one Redis Instance, and no name identifies the set of implementations the Key Table selects among as "backends"; and where one does, the Workspace Quality Gate reports a failure naming that symbol or document.
**Validates: Requirements 9.15, 10.14**

Property 66: A diagnostic names only the Driver the requested Key selects

For every diagnostic the Redis Package produces in response to a request naming a Key, the only Driver identity the diagnostic names is the Driver that Key selects; and where a diagnostic names another Driver, the Workspace Quality Gate reports a failure naming that diagnostic.
**Validates: Requirements 10.10**

Property 67: No Driver applies an Instance Namespace

For every Driver the Key Table records and every key the Redis Surface supplies to that Driver, the key that Driver sends to the server equals the key the Redis Surface supplied; and where a Driver applies an Instance Namespace of its own — including by passing one to a client library — the Workspace Quality Gate reports a failure naming that Driver.
**Validates: Requirements 4.5**

Property 68: No operation reports a whole keyspace in one result

For every operation the Redis Package publishes, none reports every key one Redis Instance holds in one result; and where one does, the Workspace Quality Gate reports a failure naming that operation.
**Validates: Requirements 7.6**

Property 69: No module, test or fixture records a Connection Credential value, and no Key Entry disables certificate verification

For every module, test and fixture of the Redis Package, none records a Connection Credential value; and for every Key Entry recording transport encryption, none records that the server's certificate is not to be verified. Where either holds otherwise, the Workspace Quality Gate reports a failure naming that module, test, fixture or Key.
**Validates: Requirements 12.6, 12.8**

Property 70: Member non-conformance is reported by the gate

For every dependency the Redis Package's manifest records with a literal version string, every dependency whose name begins with `@nestjs/`, every module of the Redis Package recording a product name, a brand name or a project identifier, and every top-level export carrying no documentation block, the Workspace Quality Gate reports a failure naming that dependency, module or export.
**Validates: Requirements 14.6, 14.7, 14.8, 14.11**

### Requirement coverage

One row per criterion; 167 rows, verified by diff against `requirements.md`.

| Requirement | Criterion | Classification | Covered by                                                 |
| ----------- | --------- | -------------- | ---------------------------------------------------------- |
| 1           | 1.1       | Universal      | Property 1                                                 |
| 1           | 1.2       | Universal      | Property 1                                                 |
| 1           | 1.3       | Universal      | Property 2                                                 |
| 1           | 1.4       | Universal      | Property 2                                                 |
| 1           | 1.5       | Example        | Testing Strategy, case `default-establishment-deadline`    |
| 1           | 1.6       | Universal      | Property 9                                                 |
| 1           | 1.7       | Universal      | Property 3                                                 |
| 1           | 1.8       | Universal      | Property 1                                                 |
| 1           | 1.9       | Universal      | Property 4                                                 |
| 1           | 1.10      | Universal      | Property 10                                                |
| 2           | 2.1       | Universal      | Property 5                                                 |
| 2           | 2.2       | Universal      | Property 5                                                 |
| 2           | 2.3       | Universal      | Property 6                                                 |
| 2           | 2.4       | Universal      | Property 7                                                 |
| 2           | 2.5       | Universal      | Property 8                                                 |
| 2           | 2.6       | Universal      | Property 8                                                 |
| 2           | 2.7       | Universal      | Property 7                                                 |
| 2           | 2.8       | Universal      | Property 6                                                 |
| 2           | 2.9       | Universal      | Property 7                                                 |
| 2           | 2.10      | Universal      | Property 4                                                 |
| 2           | 2.11      | Universal      | Property 10                                                |
| 2           | 2.12      | Universal      | Property 9                                                 |
| 3           | 3.1       | Example        | Testing Strategy, case `one-keyed-definition`              |
| 3           | 3.2       | Example        | Testing Strategy, case `port-named-for-capability`         |
| 3           | 3.3       | Universal      | Property 12                                                |
| 3           | 3.4       | Universal      | Property 12                                                |
| 3           | 3.5       | Universal      | Property 63                                                |
| 3           | 3.6       | Universal      | Property 13                                                |
| 3           | 3.7       | Universal      | Property 63                                                |
| 3           | 3.8       | Universal      | Property 14                                                |
| 3           | 3.9       | Universal      | Property 63                                                |
| 3           | 3.10      | Universal      | Property 15                                                |
| 3           | 3.11      | Universal      | Property 16                                                |
| 3           | 3.12      | Universal      | Property 17                                                |
| 4           | 4.1       | Universal      | Property 18                                                |
| 4           | 4.2       | Universal      | Property 18                                                |
| 4           | 4.3       | Universal      | Property 18                                                |
| 4           | 4.4       | Universal      | Property 18                                                |
| 4           | 4.5       | Universal      | Property 67                                                |
| 4           | 4.6       | Universal      | Property 19                                                |
| 4           | 4.7       | Universal      | Property 20                                                |
| 4           | 4.8       | Universal      | Property 9                                                 |
| 4           | 4.9       | Universal      | Property 21                                                |
| 4           | 4.10      | Universal      | Property 22                                                |
| 4           | 4.11      | Universal      | Property 21                                                |
| 5           | 5.1       | Universal      | Property 24                                                |
| 5           | 5.2       | Universal      | Property 23                                                |
| 5           | 5.3       | Universal      | Property 25                                                |
| 5           | 5.4       | Universal      | Property 23                                                |
| 5           | 5.5       | Universal      | Property 23                                                |
| 5           | 5.6       | Universal      | Property 23                                                |
| 5           | 5.7       | Universal      | Property 26                                                |
| 5           | 5.8       | Universal      | Property 27                                                |
| 5           | 5.9       | Example        | Testing Strategy, case `empty-batch`                       |
| 5           | 5.10      | Universal      | Property 54                                                |
| 6           | 6.1       | Universal      | Property 28                                                |
| 6           | 6.2       | Universal      | Property 28                                                |
| 6           | 6.3       | Universal      | Property 29                                                |
| 6           | 6.4       | Universal      | Property 30                                                |
| 6           | 6.5       | Universal      | Property 31                                                |
| 6           | 6.6       | Universal      | Property 32                                                |
| 6           | 6.7       | Universal      | Property 15                                                |
| 6           | 6.8       | Universal      | Property 32                                                |
| 6           | 6.9       | Universal      | Property 33                                                |
| 6           | 6.10      | Universal      | Property 34                                                |
| 6           | 6.11      | Universal      | Property 34                                                |
| 7           | 7.1       | Universal      | Property 35                                                |
| 7           | 7.2       | Universal      | Property 35                                                |
| 7           | 7.3       | Universal      | Property 36                                                |
| 7           | 7.4       | Universal      | Property 36                                                |
| 7           | 7.5       | Universal      | Property 27                                                |
| 7           | 7.6       | Universal      | Property 68                                                |
| 7           | 7.7       | Universal      | Property 37                                                |
| 7           | 7.8       | Universal      | Property 5                                                 |
| 7           | 7.9       | Universal      | Property 36                                                |
| 8           | 8.1       | Universal      | Property 38                                                |
| 8           | 8.2       | Universal      | Property 39                                                |
| 8           | 8.3       | Universal      | Property 38                                                |
| 8           | 8.4       | Universal      | Property 40                                                |
| 8           | 8.5       | Universal      | Property 40                                                |
| 8           | 8.6       | Universal      | Property 41                                                |
| 8           | 8.7       | Universal      | Property 27                                                |
| 8           | 8.8       | Universal      | Property 42                                                |
| 8           | 8.9       | Universal      | Property 40                                                |
| 8           | 8.10      | Universal      | Property 42                                                |
| 9           | 9.1       | Universal      | Property 43                                                |
| 9           | 9.2       | Universal      | Property 44                                                |
| 9           | 9.3       | Universal      | Property 45                                                |
| 9           | 9.4       | Universal      | Property 46                                                |
| 9           | 9.5       | Universal      | Property 46                                                |
| 9           | 9.6       | Universal      | Property 47                                                |
| 9           | 9.7       | Universal      | Property 47                                                |
| 9           | 9.8       | Universal      | Property 48                                                |
| 9           | 9.9       | Universal      | Property 48                                                |
| 9           | 9.10      | Universal      | Property 48                                                |
| 9           | 9.11      | Universal      | Property 49                                                |
| 9           | 9.12      | Universal      | Property 50                                                |
| 9           | 9.13      | Universal      | Property 27                                                |
| 9           | 9.14      | Example        | Testing Strategy, case `agents-md-records-single-instance` |
| 9           | 9.15      | Universal      | Property 65                                                |
| 9           | 9.16      | Universal      | Property 10                                                |
| 10          | 10.1      | Example        | Testing Strategy, case `port-declared-in-member`           |
| 10          | 10.2      | Example        | Testing Strategy, case `drivers-directory`                 |
| 10          | 10.3      | Example        | Testing Strategy, case `key-table-holds-both-drivers`      |
| 10          | 10.4      | Example        | Testing Strategy, case `socket-is-default-key`             |
| 10          | 10.5      | Universal      | Property 51                                                |
| 10          | 10.6      | Universal      | Property 51                                                |
| 10          | 10.7      | Universal      | Property 24                                                |
| 10          | 10.8      | Universal      | Property 52                                                |
| 10          | 10.9      | Universal      | Property 54                                                |
| 10          | 10.10     | Universal      | Property 66                                                |
| 10          | 10.11     | Universal      | Property 64                                                |
| 10          | 10.12     | Universal      | Property 64                                                |
| 10          | 10.13     | Universal      | Property 55                                                |
| 10          | 10.14     | Universal      | Property 65                                                |
| 10          | 10.15     | Universal      | Property 63                                                |
| 10          | 10.16     | Universal      | Property 53                                                |
| 11          | 11.1      | Universal      | Property 56                                                |
| 11          | 11.2      | Universal      | Property 56                                                |
| 11          | 11.3      | Universal      | Property 56                                                |
| 11          | 11.4      | Universal      | Property 56                                                |
| 11          | 11.5      | Universal      | Property 56                                                |
| 11          | 11.6      | Universal      | Property 56                                                |
| 11          | 11.7      | Universal      | Property 56                                                |
| 11          | 11.8      | Example        | Testing Strategy, case `null-driver-capability-report`     |
| 11          | 11.9      | Example        | Testing Strategy, case `null-driver-needs-no-credential`   |
| 11          | 11.10     | Universal      | Property 15                                                |
| 12          | 12.1      | Universal      | Property 57                                                |
| 12          | 12.2      | Universal      | Property 57                                                |
| 12          | 12.3      | Universal      | Property 58                                                |
| 12          | 12.4      | Universal      | Property 58                                                |
| 12          | 12.5      | Universal      | Property 58                                                |
| 12          | 12.6      | Universal      | Property 69                                                |
| 12          | 12.7      | Universal      | Property 59                                                |
| 12          | 12.8      | Universal      | Property 69                                                |
| 12          | 12.9      | Universal      | Property 57                                                |
| 13          | 13.1      | Universal      | Property 60                                                |
| 13          | 13.2      | Universal      | Property 61                                                |
| 13          | 13.3      | Universal      | Property 62                                                |
| 13          | 13.4      | Universal      | Property 60                                                |
| 13          | 13.5      | Universal      | Property 62                                                |
| 13          | 13.6      | Universal      | Property 60                                                |
| 13          | 13.7      | Example        | Testing Strategy, case `default-value-encoder`             |
| 14          | 14.1      | Example        | Testing Strategy, case `task-names`                        |
| 14          | 14.2      | Example        | Testing Strategy, case `catalog-references`                |
| 14          | 14.3      | Example        | Testing Strategy, case `archetype-declared`                |
| 14          | 14.4      | Example        | Testing Strategy, case `tier-tag`                          |
| 14          | 14.5      | Example        | Testing Strategy, case `root-publishes-surface`            |
| 14          | 14.6      | Universal      | Property 70                                                |
| 14          | 14.7      | Universal      | Property 70                                                |
| 14          | 14.8      | Universal      | Property 70                                                |
| 14          | 14.9      | Example        | Testing Strategy, case `socket-driver-subpath`             |
| 14          | 14.10     | Example        | Testing Strategy, case `test-placement`                    |
| 14          | 14.11     | Universal      | Property 70                                                |
| 15          | 15.1      | Example        | Testing Strategy, case `verify-green`                      |
| 15          | 15.2      | Universal      | Property 10                                                |
| 15          | 15.3      | Universal      | Property 10                                                |
| 15          | 15.4      | Universal      | Property 10                                                |
| 15          | 15.5      | Universal      | Property 11                                                |
| 15          | 15.6      | Universal      | Property 11                                                |
| 15          | 15.7      | Universal      | Property 11                                                |
| 15          | 15.8      | Universal      | Property 11                                                |
| 15          | 15.9      | Example        | Testing Strategy, case `no-process-but-the-runner`         |
| 15          | 15.10     | Example        | Testing Strategy, case `no-external-dependency-at-root`    |
| 15          | 15.11     | Example        | Testing Strategy, case `no-phantom-published-type`         |
| 15          | 15.12     | Example        | Testing Strategy, case `absence-arm-has-no-value`          |
| 15          | 15.13     | Example        | Testing Strategy, case `optional-group-unreachable`        |

## Error Handling

Every rejection this member produces is an instance of one abstract base with a stable `code`, so a caller branches on a code and never on a message. The shape is copied from `packages/os/cache/src/errors/cache.error.ts` rather than invented: an abstract `readonly code`, the offending value as a public readonly field, and a message naming both the value and what was expected.

### Error hierarchy

```mermaid
graph TD
    E[Error] --> BASE["RedisError (abstract)<br/>code: STACKRA_REDIS_*"]
    BASE --> CONN["connection"]
    BASE --> CFG["composition"]
    BASE --> ARG["argument"]
    BASE --> CAP["capability"]
    BASE --> VAL["value"]
    BASE --> SUB["subscription"]
    BASE --> SCR["script"]
    BASE --> CLM["claim"]
    CONN --> C1["ConnectionEstablishmentTimeoutError<br/>_ESTABLISHMENT_TIMEOUT"]
    CONN --> C2["ConnectionStateError<br/>_CONNECTION_STATE"]
    CONN --> C3["CommandTimeoutError<br/>_COMMAND_TIMEOUT"]
    CONN --> C4["CommandFailedError<br/>_COMMAND_FAILED"]
    CFG --> F1["InvalidDriverConfigError<br/>_INVALID_DRIVER_CONFIG"]
    CFG --> F2["CapabilityGapError<br/>_CAPABILITY_GAP"]
    CFG --> F3["MissingCredentialError<br/>_MISSING_CREDENTIAL"]
    ARG --> A1["InvalidKeyError<br/>_INVALID_KEY"]
    ARG --> A2["KeyTemplateError<br/>_KEY_TEMPLATE"]
    ARG --> A3["InvalidPageSizeError<br/>_INVALID_PAGE_SIZE"]
    ARG --> A4["InvalidClaimDurationError<br/>_INVALID_CLAIM_DURATION"]
    ARG --> A5["EmptyWatchError<br/>_EMPTY_WATCH"]
    CAP --> P1["UnsupportedCommandGroupError<br/>_UNSUPPORTED_GROUP"]
    VAL --> V1["ValueEncodingError<br/>_VALUE_ENCODING"]
    VAL --> V2["ValueDecodingError<br/>_VALUE_DECODING"]
    SUB --> S1["SubscriptionFailedError<br/>_SUBSCRIPTION_FAILED"]
    SUB --> S2["SubscriptionLimitError<br/>_SUBSCRIPTION_LIMIT"]
    SUB --> S3["SubscriptionStateError<br/>_SUBSCRIPTION_STATE"]
    SUB --> S4["EnumerationTimeoutError<br/>_ENUMERATION_TIMEOUT"]
    SCR --> R1["UnknownScriptError<br/>_UNKNOWN_SCRIPT"]
    SCR --> R2["DuplicateScriptError<br/>_DUPLICATE_SCRIPT"]
    SCR --> R3["ScriptLimitError<br/>_SCRIPT_LIMIT"]
    SCR --> R4["ScriptFailedError<br/>_SCRIPT_FAILED"]
    CLM --> L1["ClaimNotAcquiredError<br/>_CLAIM_NOT_ACQUIRED"]
```

```typescript
/** The base error for every Redis Package rejection. Never thrown directly. */
export abstract class RedisError extends Error {
  abstract readonly code: `STACKRA_REDIS_${string}`;
  /** The Key of the Redis Instance the rejection concerns, where one applies. */
  readonly instanceKey: string | null;
}
```

The eight groups in the diagram are documentation, not classes: there is one abstract base and twenty-four concrete errors, because a middle layer a caller never catches is a layer that only appears in stack traces.

| Failure                                       | Detection                                                   | Response                                                                               | Caller sees                                                               | Retryable                                             |
| --------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------- |
| Establishment Deadline elapses                | Scheduler fires before the Driver reports ready             | call the Driver's `close`; reject the resolution                                       | `ConnectionEstablishmentTimeoutError` naming the Key and the deadline     | No — Host construction fails                          |
| Driver reports a failure before ready         | the failure listener, during `open`                         | reject the resolution with the reported failure as `cause`                             | `ConnectionEstablishmentTimeoutError`'s sibling path, same code family    | No                                                    |
| Driver reports a failure after ready          | the failure listener, which is never unregistered           | state `interrupted`; invoke the Connection Failure Handler; begin a Reconnect Sequence | nothing synchronously; the handler is told                                | The Reconnect Sequence is the retry                   |
| Reconnect Sequence exhausts its attempt count | attempt counter reaches the Maximum Reconnect Attempt Count | state `closed`; invoke the Connection Failure Handler with the last failure            | every later Command rejects with `ConnectionStateError`                   | No — the composition replaces the generation          |
| Command issued while not Established          | state test, before the Descriptor reaches the Driver        | reject                                                                                 | `ConnectionStateError` naming the Key and the state                       | Caller's choice, after `health()` reports Established |
| Command Deadline elapses                      | Scheduler wins the race in `withDeadline`                   | reject; the Connection is left at its current state                                    | `CommandTimeoutError` naming the Command's name, the Key and the deadline | Caller's choice — the Command may have applied        |
| Server rejects a Command                      | the Driver's rejection, classified                          | reject, carrying the classification                                                    | `CommandFailedError` with `kind`, the Command's name and the Key          | No for `wrong-type` and `not-a-number`                |
| Close Deadline elapses                        | Scheduler fires before the Driver's `close` settles         | invoke the Connection Failure Handler; leave the state `closing`; settle the disposal  | nothing — the disposal does not reject                                    | No                                                    |
| Driver Configuration outside its domain       | `assertConnectionConfig`, at Driver construction            | throw before any socket is opened                                                      | `InvalidDriverConfigError` naming the Key and the value                   | No — Host construction fails                          |
| Required Optional Command Group unsatisfied   | `assertCapabilities`, at Host construction                  | refuse construction                                                                    | `CapabilityGapError` naming the Key and the group                         | No                                                    |
| Key Entry records no Connection Credential    | the Credential Source read, at Host construction            | refuse construction                                                                    | `MissingCredentialError` naming the Key and the credential **name**       | No                                                    |
| Key Entry names an unrecorded Driver identity | spec 013's Key Table resolution, at Host construction       | refuse construction                                                                    | spec 013's `DriverNotDeclaredError` naming the identity and the Key List  | No                                                    |
| Blank key at any Command position             | `assertKey`, before namespacing                             | throw; the Command does not reach the Driver                                           | `InvalidKeyError` naming the zero-based position                          | No — a program defect                                 |
| Key template missing a substitution           | `deriveKey`                                                 | throw                                                                                  | `KeyTemplateError` naming the substitution and the template               | No                                                    |
| Command of an unsatisfied group               | the Descriptor's `group` against the Capability Report      | reject before dispatch                                                                 | `UnsupportedCommandGroupError` naming the group and the Key               | No                                                    |
| Value the encoder cannot encode               | `encoder.encode`, before dispatch                           | reject; nothing is recorded                                                            | `ValueEncodingError` naming the Value's type                              | No                                                    |
| Encoded Value the encoder cannot decode       | `encoder.decode`, after the reply                           | reject the read rather than report absence or a substitute                             | `ValueDecodingError` naming the key and the Key                           | No — the held bytes need a human                      |
| A Subscription Channel is not confirmed       | `openSubscriber` rejects or omits a channel                 | release the reserved registry slot; close the partial subscriber; reject               | `SubscriptionFailedError` naming the channel and the Key                  | Caller's choice                                       |
| Maximum Subscription Count reached            | the registry reservation, before the Driver is called       | reject                                                                                 | `SubscriptionLimitError` naming the count                                 | After a close                                         |
| Message Handler raises                        | the delivery call site                                      | invoke the Subscription Failure Handler; continue delivering                           | nothing — the handler is told                                             | n/a                                                   |
| Enumeration Deadline elapses                  | Scheduler wins the race for one page                        | reject that page's request; the cursor of the previous page stays valid                | `EnumerationTimeoutError` naming the deadline and the Key                 | Yes — from the last good cursor                       |
| Script name is unknown                        | the registry lookup, before any Command                     | reject                                                                                 | `UnknownScriptError` naming the name and the registered names             | No                                                    |
| Script Identity not held                      | `classify(failure) === "script-missing"`                    | reload the Script; run once more                                                       | nothing where the second run succeeds                                     | Exactly once, by construction                         |
| Script run fails for any other reason         | `classify` returns anything else                            | reject with no reload                                                                  | `ScriptFailedError` naming the Script name, the Key and the failure       | No                                                    |
| Acquisition does not succeed                  | the attempt loop ends                                       | reject with the discriminant recording which bound was reached                         | `ClaimNotAcquiredError` with `reason: "deadline" \| "attempts"`           | Caller's choice                                       |
| Automatic extension does not occur            | the extend script returns zero                              | cancel further extension; invoke the Claim Loss Handler                                | the Claim Loss Handler fires; `expiresAt` is unchanged                    | No — the Exclusive Claim is lost                      |

**Partial-failure ordering.** Six orderings matter. Each is chosen so that any prefix of its side effects leaves a state that is either correct or self-correcting, and in every case the reference performed the reverse.

1. **Issuing a Command**: build the Descriptor, validate every key, encode every Value, test the Connection State — **then** dispatch. A rejection therefore dispatches nothing, so a Command that names a blank key at position 3 has not written positions 1 and 2.
2. **Opening a Connection**: register the failure listener, **then** arm the Establishment Deadline, **then** `connect`. A prefix is a listener with no Connection, which is inert; the reverse order admits a failure with no listener, which is defect 1's uncaught exception.
3. **Closing a Connection**: record `closing`, **then** call the Driver's `close`, **then** record `closed` only on the Driver's confirmation. Every prefix leaves a recorded state that is true. The reference recorded the close and forgot the instance in a `finally`, so a socket that did not close was recorded as gone.
4. **Opening a Subscription**: reserve the registry slot against the Maximum Subscription Count, **then** open the subscriber and confirm every channel, **then** commit the reservation; release the reservation on any failure. A prefix is a reserved slot with no Subscription, which the next failure path releases; the reverse admits a confirmed subscriber that no registry holds and no disposal closes — defect 14.
5. **Acquiring an Exclusive Claim**: draw the Claim Token, read the Redis Instance's instant, issue the one conditional Command, **then** schedule any automatic extension. A prefix is a held Exclusive Claim with no automatic extension, which expires at its Claim Expiry Instant — safe. The reverse schedules extension of a claim nobody holds.
6. **Running a Script**: load, **then** record the Script Identity, **then** run. A prefix is a recorded identity for a Script the server holds, which is true; recording after a successful run would lose the record when the run fails for an unrelated reason and pay a second load.

There is no distributed transaction anywhere in this member and nothing to reconcile across processes: the server is the single authority for every key, every Exclusive Claim and every Script it holds, and this member's own records — the Script Record and the Subscription Registry — are rebuilt with the Redis Instance.

## Testing Strategy

Every test is a unit or property-based test run by `vitest` under the test runner and nothing else (criterion 15.9). The Socket Driver is exercised against `scripted-driver.ts` — an in-process double that emits `ready`, emits failures, never settles, or replies with a scripted reply per Command Descriptor — and the three injected dependencies are `createTestClock()` from `@stackra/testing` (`packages/os/testing/src/core/create-test-clock.ts`), a test Scheduler whose `advance` fires due callbacks, and a seeded Random Source. No test starts a server, a container or a process.

### Property-based tests

| Property               | Generator / domain                                                                                                                                                        | Assertion                                                                                                                                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1, 3                   | random orderings of Driver events (`ready`, failure-before-ready, N failures after ready) × random failure counts                                                         | the recorded state matches the state machine at every step; the handler fires once per failure; no failure is unobserved                                                                                                               |
| 2                      | random Establishment Deadlines × Drivers that report ready before, exactly at, and after the deadline                                                                     | rejection names the Key and the number; `close` was called; the pre-deadline case resolves                                                                                                                                             |
| 4                      | random (state, lastFailure) pairs × pairs of Instances with equal states and different residency                                                                          | the report names the state and the failure; residency does not change the answer                                                                                                                                                       |
| 5                      | every deadline-bearing operation × Drivers that never settle × random deadlines                                                                                           | each settles after the Scheduler advance, naming the operation, the Key and the deadline                                                                                                                                               |
| 6                      | the cross product of every Command in the Command Table × the four non-Established states                                                                                 | each rejects naming the Key and the state; the scripted Driver records no dispatch                                                                                                                                                     |
| 7, 8                   | random attempt counts × random Random Source seeds × Drivers that succeed at attempt k or never                                                                           | every delay within [base, ceiling]; unequal seeds give unequal delay sequences; success ends the sequence; exhaustion records `closed`                                                                                                 |
| 9                      | non-integers, zero, negatives, `NaN`, infinities as deadlines; ceilings below base; non-strings as namespaces                                                             | construction throws naming the Key and the value; no Connection opened                                                                                                                                                                 |
| 10                     | a source-reading test over every module under `src/`                                                                                                                      | no `Date.now`, `new Date()`, `setTimeout`, `setInterval` or `Math.random` outside `system-clock.ts`, `system-scheduler.ts`, `system-random-source.ts`                                                                                  |
| 11                     | random bounds × `TestClock`/test-Scheduler advances straddling each                                                                                                       | each behaviour is observable in the same synchronous body; the suite's wall-clock duration is independent of the bounds                                                                                                                |
| 12                     | random Key Tables of 2–5 Key Entries, including pairs sharing one Driver with different configuration                                                                     | distinct Connections and namespaces per Key; every resolution goes through the one Keyed Token                                                                                                                                         |
| 13                     | random Key Tables × random post-construction operation sequences × an unkeyed resolution                                                                                  | the Default Key's Instance every time                                                                                                                                                                                                  |
| 14, 17                 | random generation sequences: create scope, resolve, dispose, create, resolve — with sibling Instances on the parent                                                       | the replacement Connection is distinct and Established; the parent's Instances keep their states and see no `close`                                                                                                                    |
| 15, 16                 | random Instance sets × Drivers whose `close` settles, rejects, or never settles × random Close Deadlines                                                                  | every Connection and Subscription closed; the never-settling case fires the handler and stays `closing` without rejecting                                                                                                              |
| 18, 19, 20             | random Instance Namespaces (including ones containing the separator) × random keys (including ones containing the separator)                                              | the Driver sees the namespaced key; the caller sees the supplied key; unequal pairs give unequal keys; cross-Instance reads miss                                                                                                       |
| 21                     | random templates × random substitution sets, including values containing the separator and sets missing a named substitution                                              | unequal sets give unequal keys; a missing substitution throws naming it and the template                                                                                                                                               |
| 22                     | the cross product of every Command × every key position × a blank-key grammar (empty, spaces, tabs, newlines)                                                             | each throws naming the position; nothing dispatched                                                                                                                                                                                    |
| 23, 25                 | random Command sequences of length 0–20 × random failing subsets, submitted as a Batch and as a Transaction                                                               | outcome list length equals input length; failures at their positions; the Driver's recorded receive order precedes the first await                                                                                                     |
| 24                     | the Command Table itself, iterated                                                                                                                                        | every group-less Command exists on `RedisCore` and on `CommandBatch` with equal arity, and every Driver dispatches it                                                                                                                  |
| 26                     | random watched key sets × a second writer changing a random subset between the watch and the execute × empty Transactions                                                 | abandoned and empty are different values; applied results carry one outcome per Command                                                                                                                                                |
| 27                     | empty watch lists; page sizes of 0, −1, 1.5, `NaN`; unregistered Script names; claim durations of 0, −1, 1.5                                                              | each throws naming the argument; the Script case also names the registered names                                                                                                                                                       |
| 28, 33                 | random channel sets × Drivers confirming a random subset × registrations before and after Active                                                                          | Active only on full confirmation; partial confirmation rejects naming the channel; a pre-Active registration rejects naming the state                                                                                                  |
| 29                     | random payloads from a bytes-and-text grammar seeded with `"123"`, `"null"`, `"{}"`, invalid UTF-8                                                                        | the handler receives the delivered bytes unchanged                                                                                                                                                                                     |
| 30                     | random delivery sequences × handlers that raise on a random subset                                                                                                        | the failure handler fires once per raise; every later Message is delivered                                                                                                                                                             |
| 31, 32                 | random open/close sequences against Maximum Subscription Counts of 1, 2 and random N                                                                                      | count ≤ N after every operation; an open at N rejects naming N; a close frees exactly one slot and the Connection                                                                                                                      |
| 34                     | random add/remove sequences over a channel pool of 8                                                                                                                      | the reported set equals the confirmed set; the Subscription stays Active; remaining channels still deliver                                                                                                                             |
| 35, 36, 37             | random keyspaces of 0–1 000 keys × random page sizes × a full walk to termination, with keys added and removed mid-walk                                                   | pages bounded; cursors carried unaltered; the union covers every key held throughout; the terminal cursor differs from the initial one; the removal count equals the held subset                                                       |
| 38, 41                 | random Script source pairs × random Instance pairs                                                                                                                        | equal sources give equal identities and unequal give unequal; one Instance's record is independent; a reset empties it                                                                                                                 |
| 39, 40                 | random run sequences × Drivers classifying a random subset as `script-missing` and others as `server-error`                                                               | exactly one load per (Script, Instance) until a reset; one reload and one re-run per `script-missing`; every other failure names the Script, the Key and the failure, with no reload                                                   |
| 42                     | random registration sequences against Maximum Script Counts of 1 and random N, including duplicate names                                                                  | count ≤ N; registration at N rejects naming N; a duplicate rejects naming the name and leaves the first                                                                                                                                |
| 43, 49                 | N concurrent acquisitions of one resource against a stateful scripted Driver × `TestClock` advances straddling the Claim Expiry Instant                                   | exactly one holder before expiry; an acquisition after expiry succeeds and one before does not                                                                                                                                         |
| 44, 45                 | random Random Source seeds × random Claim Durations × server instants that differ from the injected Clock's                                                               | tokens unequal for unequal draws; `expiresAt` equals the **server** instant plus the duration                                                                                                                                          |
| 46, 47                 | random (correct, wrong) Claim Token pairs × random extension sequences                                                                                                    | release and extend report the script's answer; a wrong token leaves the record and the expiry; a failed extension fires the loss handler once                                                                                          |
| 48                     | automatic extension requested and not requested × random Maximum Automatic Extension Counts × releases at random points                                                   | extension count ≤ N; stops at the earlier of release and N; the loss handler fires exactly once at N; no Scheduler callback survives a release                                                                                         |
| 50                     | acquisitions failing by deadline and by attempt count, including the case where both are reached in one run                                                               | the discriminant matches which bound the run actually reached                                                                                                                                                                          |
| 51, 54                 | the cross product of both Drivers × all four groups × every Command in each group                                                                                         | the report's claim matches the dispatch outcome; an unsatisfied group rejects naming the group and the Key, from a single Command, a Batch and a Transaction                                                                           |
| 52, 53                 | random `requires` sets × random Capability Reports × Key Entries naming unknown Driver identities                                                                         | Host construction refuses naming the Key and the group, or the identity and the Key List; no Connection opened                                                                                                                         |
| 55                     | random contributed Key Entry sets over `redisKeyed`                                                                                                                       | the contributed Driver answers for its Key; the package's own Key Table does not                                                                                                                                                       |
| 56                     | the whole-surface operation-sequence generator used for Properties 18 and 23, applied to the Null Driver                                                                  | the seven invariants hold for every sequence; a file-descriptor count before and after is unchanged                                                                                                                                    |
| 57                     | Drivers requiring a credential × Key Entries with and without one × Credential Sources that answer and that do not                                                        | the value presented is the composition's; a missing credential refuses construction naming the Key and the name, never a value                                                                                                         |
| 58                     | random diagnostics from every error class × random credential values × random Redaction Policies                                                                          | no credential value occurs in any message or field; arguments occur exactly for the Commands the policy names                                                                                                                          |
| 59                     | Drivers whose verification succeeds and fails × Key Entries with and without a certificate authority set                                                                  | `established` only on successful verification                                                                                                                                                                                          |
| 60, 61, 62             | random Values from a grammar of strings (including `"123"`, `"null"`, `"undefined"`), numbers, booleans, `null`, `undefined`, objects, `BigInt`, `Symbol`, cyclic objects | round-trip equality for every encodable Value; absence distinguishable from `undefined`, `null`, `""` and `0`; the unencodable cases reject naming the type; a held Encoded Value the encoder cannot decode rejects naming the key     |
| 63, 64, 65, 66, 67, 68 | source-reading tests over every entry point's export list and module graph                                                                                                | no prohibited operation; the root binds nothing and reaches no sibling entry point; no name says "backends", "redlock" or "quorum"; no Driver namespaces; no whole-keyspace operation; every diagnostic names only the selected Driver |
| 70                     | a source- and manifest-reading test over `package.json`, `turbo.jsonc` and every module                                                                                   | no literal version; no `@nestjs/*`; no product or brand literal; every top-level export documented                                                                                                                                     |

**Properties 63–68 and 70 are member-local source-reading tests, and that is a gap, not a design.** Each criterion they validate names a _Workspace Quality Gate_, which means a repository-wide check; a test inside the member catches a regression by the member's own authors and catches nothing in the thirteen members that copy this one. Open Question 10 names the check each needs.

**Properties 14, 15, 17, 52, 53 and 55 cannot run until spec 013 lands.** They quantify over Child Scopes, Key Tables and Key Contributions, which do not exist. They are the last wave, with the three blocked files.

**Property 43's stateful double has to be right.** Asserting mutual exclusion against a double that implements `SET NX` by remembering what the implementation asked it to remember would make the test agree with the code by construction. The double implements `SET NX PX` against a plain `Map` with an expiry read from the injected Clock, written by the test and not by the Surface, and the Surface's own view is never consulted.

### Example-level test cases

| Case                                | Derived from | Setup                                                                                    | Expected                                                                                                                                                                     |
| ----------------------------------- | ------------ | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `default-establishment-deadline`    | 1.5          | construct a Socket Driver with a Key Entry recording no Establishment Deadline           | the effective deadline is 5 000 ms                                                                                                                                           |
| `one-keyed-definition`              | 3.1          | read the member's exported keyed definitions                                             | exactly one, whose Keyed Token is `REDIS` and whose type resolves to `Redis`                                                                                                 |
| `port-named-for-capability`         | 3.2          | read the Port Type's exported name                                                       | it is `Redis`                                                                                                                                                                |
| `empty-batch`                       | 5.9          | submit a Command Batch recording no Command, against a scripted Driver                   | an empty outcome list returns; the Driver records no dispatch                                                                                                                |
| `agents-md-records-single-instance` | 9.14         | read `packages/os/redis/AGENTS.md`                                                       | it states that an Exclusive Claim is recorded against one Redis Instance and is not preserved when that Instance's server is replaced                                        |
| `port-declared-in-member`           | 10.1         | resolve the declaration site of `Redis`                                                  | a file under `packages/os/redis/src`, not an import from `@stackra/contracts`                                                                                                |
| `drivers-directory`                 | 10.2         | list `src/drivers/` and `src/socket/drivers/`                                            | a directory named `drivers` holds each of the two Drivers                                                                                                                    |
| `key-table-holds-both-drivers`      | 10.3         | read the Key Table                                                                       | Keys `socket` and `null` are present, one Key Entry each                                                                                                                     |
| `socket-is-default-key`             | 10.4         | read the Default Key                                                                     | `"socket"`                                                                                                                                                                   |
| `null-driver-capability-report`     | 11.8         | read the Null Driver's Driver Capability Report                                          | `groups` records all four Optional Command Groups                                                                                                                            |
| `null-driver-needs-no-credential`   | 11.9         | read the Null Driver's Driver Capability Report and construct it with no credential      | `requiresCredential` is `false`; construction succeeds                                                                                                                       |
| `default-value-encoder`             | 13.7         | resolve a Redis Instance whose Key Entry records no Value Encoder                        | the effective encoder is `taggedJsonEncoder`                                                                                                                                 |
| `task-names`                        | 14.1         | read `package.json` scripts                                                              | the seven names are present                                                                                                                                                  |
| `catalog-references`                | 14.2         | read every dependency version                                                            | each is `catalog:` or `catalog:<name>` or `workspace:*`                                                                                                                      |
| `archetype-declared`                | 14.3         | read `manifest.json`                                                                     | `archetype` is `"platform"`                                                                                                                                                  |
| `tier-tag`                          | 14.4         | read `turbo.jsonc`                                                                       | `tags` contains `tier:lib`                                                                                                                                                   |
| `root-publishes-surface`            | 14.5         | read `src/index.ts`'s export list                                                        | `Redis`, the four group interfaces, `REDIS`, `DriverCapabilityReport`, `ReadResult`, `CredentialRef`, `CredentialSource`, `RedactionPolicy` and each error class are present |
| `socket-driver-subpath`             | 14.9         | read `package.json` exports and `tsdown.config.ts`                                       | `./socket` resolves to the Socket Driver's entry point and `"."` does not reach it                                                                                           |
| `test-placement`                    | 14.10        | walk `src/` for test files                                                               | every one is inside a `__tests__` directory beside the code it exercises                                                                                                     |
| `verify-green`                      | 15.1         | run the repository's verify command                                                      | the member's `format:check`, `lint`, `typecheck`, `test` and `build` pass                                                                                                    |
| `no-process-but-the-runner`         | 15.9         | run the member's test task with no server available                                      | it completes green; no socket is opened                                                                                                                                      |
| `no-external-dependency-at-root`    | 15.10        | read the `"."` entry point's built module graph                                          | it imports no package outside `@stackra/*`                                                                                                                                   |
| `no-phantom-published-type`         | 15.11        | run `tsc --noEmit` over the built declarations                                           | every published type resolves to a declaration in this member or in a declared dependency                                                                                    |
| `absence-arm-has-no-value`          | 15.12        | `.test-d.ts` reading `result.value` without narrowing on `result.present`                | the `@ts-expect-error` is satisfied                                                                                                                                          |
| `optional-group-unreachable`        | 15.13        | `.test-d.ts` calling `transaction()` on a `Redis<never>` and on a `Redis<"transaction">` | the first is a `@ts-expect-error` that is satisfied; the second compiles                                                                                                     |

### Out of scope for automated testing

- **The client library's own conformance to the Redis protocol.** Every Socket Driver test runs against the scripted double, so what is asserted is that the Driver maps eleven operations onto the library's API — not that the library speaks RESP correctly. Criterion 15.9 forbids the only test that would prove otherwise. Open Question 12 records the integration suite this implies and where it would live.
- **Criterion 12.6's gate** would have to read a module for a credential _value_, which is undecidable in general; the member-local test asserts that no test or fixture contains a string assigned to a field named as a credential, which catches the careless case and not the determined one. Open Question 10.
- **Properties 14, 15, 17, 52, 53, 55** — blocked on spec 013, as above.

## Open Questions

| #   | Question                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Blocking?                                                                     | Assumed for now                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Resolved by                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1   | **ADR-0007 does not list a `redis` member.** Its `packages/os/*` table lists `cache` and not `redis` (verified by reading `apps/academorix/docs/src/adr/0007-os-package-family.md`), and `os-package-roadmap.mdx` gives `redis` no spec of its own. So this member is proposed by this spec rather than admitted by an existing ADR. `requirements.md` Assumption 1 records it.                                                                                                                                                                                                                                                                                                                                               | No                                                                            | `packages/os/redis`, scope `@stackra/redis`, tag `tier:lib`, archetype `platform`. Either ADR-0007 is amended to list it or the member takes another name; criterion 3.2's Port Type name is `Redis` either way, because the Port Type is named for the capability and the capability is the Redis protocol.                                                                                                                                                                                                                                                                                                              | `architecture-guardian`                                                                  |
| 2   | **`defineKeyed`, `defineDriver`, `contributeKeys` and `resolveKeyed` do not exist.** There is no `packages/os/container/src/keyed/`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | **Yes — for Requirement 3, Requirement 10 and criteria 6.7, 12.1, 12.2 only** | Three files are marked `← BLOCKED` and are the last wave. Requirements 1, 2, 4–9, 11, 13 and 15 are built and green first, against `defineFactory`. If spec 013's Key Entry shape moves, criteria 3.3, 10.3, 10.8 and 10.16 move with it and nothing else does.                                                                                                                                                                                                                                                                                                                                                           | spec 013's implementation                                                                |
| 3   | **Criterion 12.1 asks for the Connection Credential to come from the Driver Configuration; spec 013 requires a Driver Configuration to be serializable.** A serializable Key Table holding a credential value is a credential value in data that round-trips through JSON, which `.agents/rules/secrets.md` forbids outright. The two cannot both be satisfied literally.                                                                                                                                                                                                                                                                                                                                          | No                                                                            | The Driver Configuration records a `CredentialRef` — a name — and the value is read from an injected `CredentialSource` at Host construction. Criterion 12.9 is satisfied exactly; criterion 12.1 is satisfied in the sense that the Driver Configuration is what _names_ the credential.                                                                                                                                                                                                                                                                                                                                 | `architecture-guardian`, with `spec-author` if criterion 12.1 needs rewording            |
| 4   | **`Close Deadline` is used in criterion 3.11 and in `requirements.md` Assumption 8 but is not a Glossary term**, and neither is `health report` (criterion 2.10) nor `Active` as a Subscription state (criteria 6.1, 6.6, 6.11, 11.6). This design defines all four in its own Glossary rather than editing `requirements.md`, which it does not own.                                                                                                                                                                                                                                                                                                                                                              | No                                                                            | A Close Deadline is a count of milliseconds taken from a Driver Configuration, like every other deadline, per `requirements.md` Assumption 3's one-unit rule. The other three read as written.                                                                                                                                                                                                                                                                                                                                                                                                                            | `spec-author`, via `spec-new`, on the next revision of `requirements.md`                 |
| 5   | **Two members now declare Token Identity `"Clock"`.** `packages/os/cache/src/core/clock.token.ts` declares `defineToken<Clock>("Clock")` and its own TSDoc names spec 014's Open Question 1; `requirements.md` Assumption 17 forbids this member depending on `packages/os/cache`, so it declares a second. Two accidental co-resolutions, with no type relating them.                                                                                                                                                                                                                                                                                                                                             | No                                                                            | This member declares its own `Clock`, `CLOCK`, `Scheduler`, `SCHEDULER`, `RandomSource` and `RANDOM_SOURCE` locally. If `@stackra/contracts` later owns them, this member re-exports and no call site changes. This is the second consumer spec 014's question asked to wait for.                                                                                                                                                                                                                                                                                                                                         | `architecture-guardian`, against ADR-0035 — the evidence it asked for now exists         |
| 6   | **The two definition verbs disagree about disposal, and nothing awaits either yet.** `factory-options.interface.ts:90` types `dispose` as `(value: T) => void`; spec 013's `defineDriver` types it `void \| Promise<void>`; `packages/os/container/src/runtime/` holds interfaces only, with no `createRootResolver`. Criteria 3.10 and 3.11 need an awaited close.                                                                                                                                                                                                                                                                                                                                                | No, but it decides whether criterion 3.11 is implementable at all             | The Socket Driver is defined with spec 013's `defineDriver` so its disposer may return a promise, and spec 003's runtime awaits it as `IChildScope.dispose`'s own TSDoc says it does. If it does not, criterion 3.11 is unimplementable and the finding belongs to spec 003.                                                                                                                                                                                                                                                                                                                                              | spec 003's implementation, with `architecture-guardian` on the `defineFactory` signature |
| 7   | **Which client library, which catalog, which range.** No Redis client entry exists in any catalog of `pnpm-workspace.yaml`. This document names the library and deliberately names no version, per `.agents/rules/versions.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | No                                                                            | `ioredis`, confined to `src/socket/` and declared as an optional peer dependency of the `./socket` entry point, so criterion 15.10 holds for `"."`. The eleven-operation `RedisDriver` port is what makes the choice reversible: a second Driver over a different library is one file plus one Key Entry.                                                                                                                                                                                                                                                                                                                 | `dependency-steward`                                                                     |
| 8   | **`packages/os/cache` has no `manifest.json`**, although spec 014's criterion 10.3 required the archetype in the member's manifest and its design named a test case reading it. So it is unclear what "its manifest" means for criterion 14.3 — `manifest.json` (which `packages/os/pipeline` and `packages/os/console` carry) or `package.json`.                                                                                                                                                                                                                                                                                                                                                                  | No                                                                            | `manifest.json` with `{ "archetype": "platform" }`, matching `packages/os/pipeline/manifest.json` and what `tools/scaffold/scaffold.mjs` reads. The `cache` omission is a defect in that member, not a precedent.                                                                                                                                                                                                                                                                                                                                                                                                         | `package-steward`                                                                        |
| 9   | **Are the fourteen defaults right?** `requirements.md` Assumption 8 defers them here; the reference gives a precedent for four and none at all for an Establishment Deadline, a Command Deadline, a subscription ceiling or a script ceiling.                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | No                                                                            | The table under the Socket Driver, with a reason per number. Each criterion requires a default to exist and names no number, so a changed number changes one constant and no criterion.                                                                                                                                                                                                                                                                                                                                                                                                                                   | The repository owner                                                                     |
| 10  | **Fourteen criteria name a Workspace Quality Gate that does not exist, and one names a check that excludes this member.** Nothing checks 3.5, 3.7, 3.9 (prohibited lifecycle operations), 4.5 (a Driver namespacing), 7.6 (a whole-keyspace operation), 9.15 and 10.14 (vocabulary), 10.10 (a diagnostic naming another Driver), 10.11 and 10.12 (the root binding or reaching a sibling), 10.15, 12.6 and 12.8 (credentials), 14.8 (a product literal), or 14.10 (ADR-0034 test placement — spec 014's design claimed `validate-repository.mjs` enforces it; reading that file shows it does not). Criterion 14.7's `STRUCT_EXCLUDED_FRAMEWORK` exists but `STRUCT_SCOPE` lists four members and this is not one. | No                                                                            | Member-local source-reading tests stand in (Properties 63–68, 70). The checks each needs: a **surface gate** over every `packages/os/*` entry point's export list for a prohibited operation name and a root that binds (covers 3.5, 3.7, 3.9, 7.6, 10.11, 10.15); a **vocabulary gate** extending spec 013's `driver-vocabulary.mjs` to forbid `backends`, `redlock` and `quorum` (9.15, 10.14); a **literal gate** for a product or brand string in a `@stackra/*` module (14.8); a **test-placement gate** for ADR-0034 (14.10); and adding this member to `STRUCT_SCOPE` (14.7, plus ADR-0010 and ADR-0022 for free). | `release-operations` with `architecture-guardian`                                        |
| 11  | **Should the default Value Encoder be self-describing or raw?** The tagged encoder makes criterion 13.6 hold by construction and makes a value written by another client undecodable; the raw encoder does the reverse and reintroduces defect 15's ambiguity between a stored `"123"` and a stored `123`.                                                                                                                                                                                                                                                                                                                                                                                                         | No                                                                            | `taggedJsonEncoder` is the default (criterion 13.7); `rawStringEncoder` ships beside it for a Redis Instance sharing a keyspace with another writer. A member's own keyspace is the common case and silent type corruption is the worse failure.                                                                                                                                                                                                                                                                                                                                                                          | The repository owner, on evidence from the first consumer sharing a keyspace             |
| 12  | **Where does the integration suite that exercises the real library live?** Criterion 15.9 forbids this member's test task starting a process, so nothing here proves the Socket Driver speaks to a real server. That is a real gap, not a testing preference.                                                                                                                                                                                                                                                                                                                                                                                                                                                      | No                                                                            | Out of this member. The design assumes a separate, opt-in suite — a distinct task name, excluded from `pnpm verify` — that a human runs against a real server before a release. Nothing in this spec creates it.                                                                                                                                                                                                                                                                                                                                                                                                          | `test-engineer` with `release-operations`                                                |
| 13  | **Does a per-package resolution helper like `resolveRedis` belong to each driver package or to the container?** Criterion 15.13's type-level gating needs the required Optional Command Groups in the return type, which bare `resolveKeyed` cannot carry. Thirteen further driver packages will each want the same wrapper.                                                                                                                                                                                                                                                                                                                                                                                       | No                                                                            | `resolveRedis` lives in this member. If a second driver package needs the same shape, generalising it is spec 013's or the container's call and this member re-exports.                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `package-steward`, at the second driver package that needs it                            |

## Self-check

- [x] `requirements.md` read in full; all 15 requirements and 167 criteria accounted for
- [x] every criterion appears exactly once in the coverage table (167 rows, generated from the per-requirement criterion counts 10 · 12 · 12 · 11 · 10 · 11 · 9 · 10 · 16 · 16 · 10 · 9 · 7 · 11 · 13 and diffed against `requirements.md`)
- [x] every universal criterion is bound to a Property; every example criterion to a named test case (142 universal, 25 example)
- [x] every Property is universally quantified over a named domain and is falsifiable
- [x] every Property carries a `**Validates: Requirements …**` line with numeric references only
- [x] Property numbering is contiguous from 1 to 70, and every Property is referenced by at least one coverage row
- [x] no Glossary term is used before it is defined; this document's Glossary adds terms and contradicts none of `requirements.md`'s
- [x] every diagram is Mermaid — one `graph TD`, one `stateDiagram-v2`, four `sequenceDiagram`, one `erDiagram`, one error-hierarchy `graph TD`
- [x] every published interface is real TypeScript with TSDoc; pseudocode is reserved for three algorithm bodies (the Command path, the Backoff Delay, and nothing else)
- [x] research findings are inline in `## Overview`; no separate research, notes or findings file was created
- [x] `requirements.md` was not modified — its four Glossary omissions and the criterion 12.1 collision are reported in Open Questions 3 and 4 instead
- [x] no secret value appears anywhere in this document: every credential is a name, and every example host is a hostname with no credential
