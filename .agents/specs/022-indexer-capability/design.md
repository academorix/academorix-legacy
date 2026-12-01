# Design Document

## Overview

The Indexer Package keeps a derived copy of a set of Source Records correct, and lets a Composition Author change where that copy lives by naming a Key. It is the second member of the family ADR-0038 decided, after `cache` (spec 014). This design follows 014's shape wherever the two capabilities agree, and says so where they do not. The largest difference is that an Index has to answer for its **contents**, while a cache only has to answer for each Entry.

The design has seven parts:

1. **A Port Type, `Indexer`.** Ten asynchronous operations over Index Names and Document Identities, and no query operation (Assumption 4). Every Driver implements it, and the Keyed Token `INDEXER` resolves to it.
2. **The Indexer Guard, `guardIndexer`.** One wrapper that every shipped Driver's factory applies. It validates identities and batch sizes, turns a Driver's thrown refusal into a `DriverRefusalError`, and enforces the Readiness Timeout. A Driver Author gets all of this by calling one function, so no Driver reimplements it.
3. **The declaration half.** `@Indexed()` and `@IndexedField()` record inert, serializable metadata through `@stackra/metadata`. The field array is copied, never mutated (defect 10). `projectDocument` builds a Document from the declaration only (defects 11 and 12).
4. **The class-aware half, `IndexerService`.** It turns "index this class" into Port calls: prepare an Index, write, write a batch, remove, count, and **rebuild through a Rebuild Session**.
5. **The Synchronisation Surface, `IndexerSynchronisation`.** It consumes an inert Source Change Event and records every refusal in a `SynchronisationFailureLog`. It never raises and never logs to the console (defect 7).
6. **Three Drivers.** `MemoryIndexer` (bounded; it refuses rather than evicts), `NullIndexer` (holds nothing), and `PostgresIndexer` (one JSONB table per Index, with `pg_trgm` and full-text GIN indexes, over an injected `SqlClient`).
7. **A Keyed Provider Definition**, `indexerKeyed`, with three Key Entries and `memory` as the Default Key. This is the one part blocked on spec 013.

**Approach:** keep the Port Type small and backend-neutral, and put every guarantee the requirements make (validation, per-Document outcomes, rebuild atomicity, recorded failures, readiness timeout) either in one shared wrapper or in the Rebuild Session contract. That way a Driver cannot quietly opt out of a guarantee.

**Key trade-off:** a Rebuild writes into a **Shadow Index** and swaps it in atomically, instead of writing into the live Index. This buys criteria 4.2–4.4: readers see the old contents until the swap, a refused rebuild leaves the old contents in place, and removal of tombstones falls out of the swap because nothing the source did not supply survives it. The cost is twice the storage for the length of a rebuild, plus a race. A live write that lands during a rebuild is dual-written into the shadow, but a rebuild page read before that write can still overwrite it with an older version (Open Question 6). The Memory Driver has the same race in miniature. This is the standard alias-swap trade-off, and the design takes it knowingly.

### Research summary

`requirements.md`'s `## Discovery` covers the reference and the repository. This section covers what the design is built from, and what Discovery did not reach.

**Keyed binding, read at `.agents/specs/013-keyed-provider-resolution/design.md:345-570`.** `defineDriver(token, { config: driverConfig<TConfig>(), inject, useFactory: (config, ...rest) => T })` injects `DRIVER_CONFIG` first. `defineKeyed(token, { keys: { k: { driver, config } }, defaultKey })` produces a frozen Keyed Provider Definition with an Empty Implementation. `contributeKeys(target, entries)` is how a second module adds a Key (criterion 6.9). A Driver Configuration is `{ readonly [p: string]: JsonValue }`, and **this constrains Requirement 8**: a Credential Reference has to be a JSON value, so the connector's symbol-branded `CredentialReference` (`031-connector-sdk/design.md:633`) cannot sit inside a Driver Configuration. The Indexer Package therefore declares its own serializable reference: `{ readonly credential: string }`. None of the 013 API exists in `packages/os/container/src/` today. The published exports are `defineToken`, `Scope`, `defineValue`, `defineClass`, `defineFactory`, `defineProvider`, `ProviderDefinition`, `DefinitionStructure`, `BindingKind`, `InjectionRef` and `Resolved`. So two files are blocked: `indexer-keyed.ts` and `verify-credentials.ts`.

**A useful gap in 013's factory signature.** `useFactory(config, ...rest)` does not receive the Key it is building. So a Driver cannot put "the Key whose configuration records this reference" into its own error, which criterion 8.5 requires. The design meets 8.5 **outside** the Driver, with a Host-time check that walks 013's Resolved Key Table (`resolveKeyTables`, 013 design `:1028`). There, Key and configuration arrive together.

**The metadata primitives exist.** `@stackra/metadata` publishes `defineMetadata`, `getMetadata`, `getOwnMetadata`, `hasOwnMetadata` and `updateMetadata` (`packages/os/metadata/src/index.ts`). Criterion 1.4 relies on the own/inherited distinction: `@IndexedField` reads the **inherited** array, copies it, appends, and defines the copy as the class's **own** metadata. It never pushes into what `getMetadata` returned.

**Clock: the cache's `Clock` is too narrow, and reusing its Token Identity would be a trap.** `packages/os/cache/src/core/clock.interface.ts` declares `{ now(): Date }`, and `@stackra/testing`'s `createTestClock` (`packages/os/testing/src/core/create-test-clock.ts:18`) has `now`, `advance` and `set`, **but no timers**. Criterion 11.4 needs a timeout to fire when a test advances time, which requires a scheduling operation. This package's `IndexerClock` adds `delay(ms)`. It is registered under the distinct Token Identity `"IndexerClock"`: because Token Identity is the description string (014 Open Question 1), a second `"Clock"` token would silently bind to the cache's narrower `systemClock`, and the first `delay` call would fail at run time. `./testing` ships `createManualClock()`, whose `advance` settles every due delay synchronously.

**Postgres, at the pinned version.** The catalog pins `"@mikro-orm/postgresql": ^6.5.0` (`pnpm-workspace.yaml:45`), and the lockfile resolves `6.6.16`. MikroORM's SQL connection exposes raw execution with `?` positional bindings (knex-style), and `EntityManager.transactional` for a unit of work. The adapter is written against those two calls only, so the Driver itself is written against a two-method `SqlClient` port and never imports MikroORM. Postgres facts the Driver relies on:

- DDL is transactional, so `ALTER TABLE … RENAME` of the live and shadow tables inside one transaction is an atomic swap. It holds an `ACCESS EXCLUSIVE` lock for as long as the rename takes.
- `INSERT … ON CONFLICT (identity) DO UPDATE` gives an idempotent upsert (criteria 3.1 and 3.2).
- `SAVEPOINT` / `ROLLBACK TO SAVEPOINT` inside one transaction isolates one pair's failure from the rest (criterion 3.6).
- `pg_trgm`'s `gin_trgm_ops` and `to_tsvector('simple', …)` GIN expression indexes are the trigram and full-text indexing that the Glossary's Postgres Driver names. `CREATE EXTENSION IF NOT EXISTS pg_trgm` needs a privilege the application role may lack. The design reports a missing extension as a Readiness **condition short of refusal** (criterion 9.4), not as a failure.

**Bulk semantics, from prior art.** Elasticsearch's `_bulk` API returns `errors: true` plus one item per action, in request order. The reference never read it (defect 5). OpenSearch has the same shape. Meilisearch and Typesense return a task or a per-line result. **All four agree on one outcome per input position, in input order**, and that is the `WriteOutcome[]` contract here (criterion 3.5). For reindexing, all four prefer "build new, swap alias" over "write in place". This design generalises that pattern as the Rebuild Session.

**Remote search engines, and the connector decision.** None ships in this spec (Out of scope). For the Driver spec that later adds one, the options are the official clients: `@elastic/elasticsearch` 9.x, `@opensearch-project/opensearch` 3.x, `meilisearch` 0.x and `typesense` 2.x. **These versions are from memory and not verified against the registry.** Each client carries its own HTTP stack. ADR-0053 Decision 3 puts outbound HTTP in `@stackra/http`, while Decision 7 says a sound vendor SDK is wrapped as a Driver rather than re-described as a Connector. **Decision for this spec: the Indexer Package does not depend on `@stackra/connector` or `@stackra/http`.** Three reasons:

- The only remote Driver in scope, Postgres, speaks the Postgres wire protocol, not HTTP, so ADR-0053 does not reach it.
- The connector is unimplemented (spec 031, Wave 2) and would bring `http` and `pipeline` along with it, which runs against criterion 10.3's spirit.
- Its `CredentialReference` cannot live in a Driver Configuration (see above).

The Indexer Package's `CredentialSource` port is **structurally identical** to the connector's `SecretSource` (`get(name): Promise<string | undefined>`), so one production adapter satisfies both. Where the vendor client accepts an injected transport, a future HTTP search-store Driver should be built as a Connector over `HTTP_TRANSPORT`, because retry, authentication and typed status errors are exactly what spec 031 provides. Whether a given vendor SDK can be wrapped instead is that Driver's spec's decision, recorded as Open Question 3.

**Tenant scoping.** `requirements.md` states no tenant criterion, so this design adds no tenant field. An Index Name is the unit of isolation, and a composer who wants per-tenant Indexes names them per tenant.

**Where Discovery stopped short.**

1. It did not notice that 013's factory cannot see its own Key. That forces the Host-time credential check above.
2. It did not notice that criteria 2.6 and 7.8 conflict under the Null Driver: a Null Driver holds no Index, so 2.6 would reject every write that 7.8 requires it to accept. The design reads 7.8 as the more specific rule, and Open Question 8 records this.
3. It did not reach that Requirement 8, if every Postgres Key Entry recorded a credential, would make criterion 8.5 fail every Host that selects only the Memory Driver. The package's own Postgres Key Entry therefore records **no** credential: it runs over the connection Encore provides, per ADR-0006. A Credential Reference appears only where a Composition Author records one.

### Applicable Standards

| Standard                                                                    | Governs                                                                                       | Enforced by                                             |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                               | Membership of `packages/os/*`; `indexer` is not listed (finding 20, Assumption 12)            | Review by `architecture-guardian`; Open Question 1      |
| `apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md`   | Driver selection is a keyed binding; Port Type named for the capability (Amendment 1)         | Spec 013's driver-vocabulary check                      |
| `.agents/specs/013-keyed-provider-resolution/`                              | `defineDriver`, `defineKeyed`, `contributeKeys`, `DriverConfig`, the word `drivers`           | Spec 013's gates, once implemented                      |
| `.agents/specs/014-cache-capability/requirements.md` Requirement 10         | The member's workspace terms, cited by criterion 10.1                                         | `validate-repository.mjs`, Turborepo, `scaffold.mjs`    |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`                        | Definitions are data; the verbs this member composes                                          | Type Checker                                            |
| `apps/academorix/docs/src/adr/0021-tier-dependency-direction.md`                       | `tier:lib` depends on no service; `@stackra/*` never on `@figentra/*`                         | Turborepo `boundaries`                                  |
| `apps/academorix/docs/src/adr/0035-contract-packages.md`                               | `Indexer`, `CredentialSource`, `IndexerClock` declared in this member                         | Review; `port-declared-in-member` case                  |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`                 | `platform` archetype: `core/` plus ecosystem entry points                                     | `manifest.json` `archetype`; `scaffold.mjs`             |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md` Decision 5        | The root export binds nothing (criterion 6.8)                                                 | No repository gate; member-local test — Open Question 2 |
| `apps/academorix/docs/src/adr/0039-one-application-verb-and-its-options.md` Decision 6 | Diagnostics leave through a caller-supplied `onDiagnostic` callback, not a logger             | Review                                                  |
| `apps/academorix/docs/src/adr/0006-orm-direction.md`                                   | MikroORM over Encore's connection; raw SQL for extensions and indexes                         | Review; Open Question 5                                 |
| `apps/academorix/docs/src/adr/0053-connector-joins-the-os-family.md` Decisions 3, 7    | Outbound HTTP owned by `@stackra/http`; not reached by the Postgres Driver                    | Review                                                  |
| `.agents/rules/secrets.md`                                                  | No credential value in a file, test, fixture or log; no speculative secret-loading convention | Review; `credential-never-rendered` property test       |
| `.agents/rules/versions.md`                                                 | Catalog references only; no new catalog entry in this spec                                    | `validate-repository.mjs`                               |
| `.agents/rules/task-vocabulary.md`                                          | The seven task names                                                                          | Turborepo scheduling                                    |
| `.agents/rules/workspace-layout.md`                                         | Placement, scope `@stackra`, tag `tier:lib`, layer direction                                  | `scaffold.mjs`; `.oxlintrc.jsonc`                        |

Three rows depend on review for something a machine could check: criterion 6.8 (a root that binds), criterion 6.10 (a cast past the Port Type), and the ADR-0007 membership. Open Question 2 names the gates that should exist.

## Glossary

Every term from `requirements.md` is inherited unchanged. This design adds the following.

| Term                        | Definition                                                                                                                                                      |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Indexer`                   | The TypeScript name of the Indexer Port Type (Assumption 2).                                                                                                    |
| `INDEXER`                   | The Keyed Token, identity `"Indexer"`, resolving to `Indexer`.                                                                                                  |
| Indexer Guard               | `guardIndexer(driver, options)`: the wrapper every shipped Driver's factory applies, which validates input, normalises refusals and bounds readiness.           |
| Driver Refusal              | A Driver's rejection of one operation or one pair, carrying a reason string. Surfaced as a `DriverRefusalError`, or as a refused `WriteOutcome` inside a batch. |
| Write Outcome               | The per-pair result of a Write Batch: the pair's position and Document Identity, and either `written` or `refused` with a reason.                               |
| Prepare Result              | What preparing an Index reports: whether it was created, and the Index Field Names added.                                                                       |
| Shape Diff                  | The pure comparison of a held Index Shape against a declared one: conflicts (same Index Field Name, different Field Type) and additions.                        |
| Rebuild Session             | The object a Driver returns from `beginRebuild`: it accepts groups of pairs into a Shadow Index and ends in exactly one of `commit` or `abort`.                 |
| Shadow Index                | The Driver-private Index a Rebuild Session writes into. It is invisible to reads and becomes the live Index only at `commit`.                                   |
| Rebuild Snapshot Invariant  | Until `commit` returns, every read of the rebuilt Index Name returns the Documents held when `beginRebuild` was called, adjusted only by live writes.           |
| `IndexerService`            | The class-aware part of the Indexer Surface: it reads Index Metadata, projects Documents, and calls `Indexer`.                                                  |
| `IndexerSynchronisation`    | The Synchronisation Surface's class.                                                                                                                            |
| Synchronisation Failure Log | The in-process list of Synchronisation Failures that `drainFailures()` empties.                                                                                 |
| Indexed Class Registry      | The value provider `INDEXED_CLASSES` listing the classes a composition indexes, validated at Host construction.                                                 |
| `CredentialSource`          | The injected port that returns the value a Credential Reference names (criterion 8.2).                                                                          |
| `SqlClient`                 | The two-method port the Postgres Driver issues SQL through.                                                                                                     |
| `IndexerClock`              | The injected source of the current instant and of delays (criteria 11.3 and 11.4).                                                                              |
| Manual Clock                | The `IndexerClock` published at `./testing`, whose `advance` settles due delays synchronously.                                                                  |
| Driver Conformance Suite    | Published at `./testing` as `indexerConformanceCases(makeDriver)`, a framework-neutral list of named asynchronous checks.                                       |

## Architecture

The member lives at `packages/os/indexer`, scope `@stackra/indexer`, tag `tier:lib`, archetype `platform`. Placement passes ADR-0024's test (a second, unrelated product would need a maintained derived copy word for word), subject to ADR-0007's amendment (Open Question 1). Everything depends inward on `src/core`. Drivers depend on `core` and never on each other. The service and the synchronisation surface depend on `core` and `declaration` and never on a Driver.

```mermaid
graph TD
    CA["Consumer Author"] --> SVC["IndexerService<br/>src/service"]
    EVT["Source Change Event<br/>(from an orm member)"] --> SYN["IndexerSynchronisation<br/>src/synchronisation"]
    SYN --> SVC
    SYN --> LOG["SynchronisationFailureLog"]
    SVC --> DEC["declaration<br/>@Indexed · @IndexedField · projectDocument"]
    SVC --> TOK["INDEXER (Keyed Token)"]
    TOK -->|"key: memory (default)"| G1["guardIndexer"]
    TOK -->|"key: null"| G2["guardIndexer"]
    TOK -->|"key: postgres"| G3["guardIndexer"]
    G1 --> MEM["MemoryIndexer"]
    G2 --> NUL["NullIndexer"]
    G3 --> PG["PostgresIndexer"]
    PG --> SQL["SqlClient port"]
    SQL -.->|"./postgres adapter"| MO["@mikro-orm/postgresql<br/>(optional peer)"]
    G1 --> CLK["IndexerClock"]
    G2 --> CLK
    G3 --> CLK
    HOST["Host construction"] --> VAL["validateIndexedClasses"]
    HOST --> VC["verifyIndexerCredentials"]
    VC --> CS["CredentialSource"]
    subgraph "src/core"
      TOK
      G1
      G2
      G3
      CLK
      CS
    end
    subgraph "src/drivers"
      MEM
      NUL
      PG
    end
```

### Rebuild, and why it is a session

```mermaid
sequenceDiagram
    participant C as Consumer Author
    participant S as IndexerService
    participant R as RecordSource
    participant D as Indexer (guarded Driver)
    participant X as Rebuild Session
    C->>S: rebuild(Article, source, { batchSize: 500 })
    S->>S: assert Index Metadata; assert batchSize
    S->>D: beginRebuild("articles", shape)
    D-->>S: session (Shadow Index created, empty)
    loop until page.next is null
        S->>R: page(cursor, 500)
        R-->>S: ≤ 500 Source Records
        S->>S: projectDocument each
        S->>X: write(pairs)
        X-->>S: WriteOutcome[]
        alt any outcome refused
            S->>X: abort()
            X-->>S: Shadow Index discarded
            S-->>C: throws DriverRefusalError (live Index untouched — 4.4)
        end
    end
    S->>X: commit()
    Note over X: one atomic step: removed = |live ids \ shadow ids|, shadow becomes live
    X-->>S: { recorded, removed }
    S-->>C: RebuildReport { recorded, removed }
```

Reads issued between `beginRebuild` and `commit` go to the live Index, which is criterion 4.3. The `alt` branch is criterion 4.4. The removal count is computed inside the commit step, so it describes exactly the Documents the swap discarded, which is criterion 4.5.

### Synchronisation

```mermaid
sequenceDiagram
    participant O as orm member (out of scope)
    participant Y as IndexerSynchronisation
    participant S as IndexerService
    participant L as SynchronisationFailureLog
    O->>Y: handle(SourceChangeEvent)
    alt class excluded or carries no Index Metadata
        Y-->>O: void (nothing written, nothing recorded — 5.7, 5.9)
    else identity absent
        Y->>L: record({ class, reason: "no Document Identity" }) — 5.6
    else created / modified
        Y->>S: write(class, identity, values)
        S-->>Y: resolves, or throws DriverRefusalError
    else deleted
        Y->>S: remove(class, identity)
    end
    opt any throw
        Y->>L: record({ indexName, identity, class, reason }) — 5.4
        Y->>Y: onDiagnostic?.(failure)
    end
    Y-->>O: void — never throws
```

### Dependency direction

- `src/core` imports nothing else from this member. `src/declaration` imports `core` (for `FieldType` and the errors). `src/service` and `src/synchronisation` import `core` and `declaration`. `src/drivers/*` import `core` only. `src/testing` imports `core` and `drivers/memory`.
- **No file outside `src/drivers/postgres/mikro-orm-sql-client.ts` imports `@mikro-orm/*`**, and that file is reachable only through the `./postgres` entry point. The root, `./core` and `./testing` pull in no optional peer.
- Workspace dependencies: `@stackra/container`, `@stackra/contracts`, `@stackra/metadata`, all `tier:lib`, as ADR-0021 and Turborepo `boundaries` allow. This member never imports `@stackra/connector`, `@stackra/http` or any `@figentra/*`.

## Components

### 1. `Indexer`: the Port Type

**Responsibility:** the one contract every Driver satisfies and the Keyed Token resolves to.

**Location:** `src/core/indexer.interface.ts`. It lives in this package, per ADR-0035 and criterion 6.2, and is named for the capability, per ADR-0038 Amendment 1 and criterion 6.3. It is not `IIndexerDriver` (defect 3).

```typescript
/**
 * The capability: maintain a set of Documents under an Index Name.
 *
 * @remarks
 * Backend-neutral by construction: no member names a backend, a query language or a client
 * (criterion 6.10). No query operation exists — retrieval by relevance is the `search`
 * capability's (Assumption 4). Every operation is asynchronous so a process-backed Driver
 * satisfies the same contract as the Memory Driver.
 *
 * A Driver signals a refusal by throwing any `Error`; the Indexer Guard converts it into a
 * `DriverRefusalError` carrying the operation and the Driver's message (criterion 6.11).
 */
export interface Indexer {
  /**
   * Create the Index, add missing Field Mappings, or change nothing.
   * @returns what changed — criteria 2.1, 2.2, 2.4
   * @throws {ShapeConflictError} When a held Field Mapping's Field Type differs — criterion 2.3.
   */
  prepare(indexName: string, shape: IndexShape): Promise<PrepareResult>;

  /** The held Index Shape, or `null` where no Index is held under that name — criterion 2.8. */
  describe(indexName: string): Promise<IndexShape | null>;

  /** Remove the Index and every Document in it. Reports whether one was held — criterion 2.7. */
  drop(indexName: string): Promise<boolean>;

  /**
   * Apply each pair in order and answer for each — criteria 3.1, 3.2, 3.5, 3.6, 3.8.
   * A per-pair refusal is an outcome, not a throw.
   * @throws {IndexNotFoundError} When no Index is held under `indexName` — criterion 2.6.
   */
  write(indexName: string, batch: WriteBatch): Promise<readonly WriteOutcome[]>;

  /** Remove one Document. Reports whether one was held — criteria 3.3, 3.4. */
  remove(indexName: string, identity: string): Promise<boolean>;

  /** The held Document, or `null`. Needed to verify Requirements 3 and 4 (Assumption 4). */
  read(indexName: string, identity: string): Promise<Document | null>;

  /** The number of Documents held — criterion 3.10. */
  count(indexName: string): Promise<number>;

  /** The Document Identities held, in ascending code-unit order — criterion 7.2. */
  identities(indexName: string): Promise<readonly string[]>;

  /**
   * Open a Rebuild Session over a Shadow Index shaped by `shape`.
   * The live Index is unaffected until `commit` — criteria 4.3, 4.4.
   */
  beginRebuild(indexName: string, shape: IndexShape): Promise<RebuildSession>;

  /** The Readiness of this Indexer Instance — criterion 9.1. Never throws. */
  readiness(): Promise<Readiness>;
}

/** A Driver-owned transaction over a Shadow Index. Exactly one of `commit`/`abort` settles it. */
export interface RebuildSession {
  /** Write one group into the Shadow Index. Same outcome contract as `Indexer.write`. */
  write(batch: WriteBatch): Promise<readonly WriteOutcome[]>;
  /** Atomically make the Shadow Index live — criteria 4.1, 4.2, 4.5. */
  commit(): Promise<RebuildReport>;
  /** Discard the Shadow Index; the live Index is unchanged — criterion 4.4. Idempotent. */
  abort(): Promise<void>;
}

/** The Keyed Token. Identity `"Indexer"`. */
export const INDEXER: Token<Indexer> = defineToken<Indexer>("Indexer");
```

A single `write` is a batch of one at the service. The port has no separate `put`: a second method would be a second place where the per-pair contract could drift.

### 2. `guardIndexer`: the Indexer Guard

**Responsibility:** apply, in one place, every check the requirements put on the Indexer Surface regardless of Driver.

**Location:** `src/core/guard-indexer.ts`, with the validators beside it: `assert-index-name.ts`, `assert-document-identity.ts`, `assert-positive-integer.ts`.

```typescript
export interface GuardOptions {
  /** Criterion 9.5. Validated by `assertPositiveInteger` — criterion 9.6. */
  readonly readinessTimeoutMs: number;
  readonly clock: IndexerClock;
}

/**
 * Wrap a Driver so every published operation validates its input before the Driver is
 * called, and reports every Driver throw as a `DriverRefusalError`.
 *
 * @throws {InvalidDriverConfigError} When `readinessTimeoutMs` is not an integer > 0.
 */
export function guardIndexer(driver: Indexer, options: GuardOptions): Indexer;
```

**Behaviour:**

```
guarded.write(indexName, batch):
    assertIndexName(indexName, "write")
    for position, pair in batch:                      # criterion 3.9 — before any write
        assertDocumentIdentity(pair.identity, "write", position)
    if batch is empty: return []                      # criterion 3.7 — Driver not called
    try: outcomes = driver.write(indexName, batch)
    catch e: rethrow as-is if e is IndexerError, else throw DriverRefusalError("write", e.message)
    assert outcomes.length == batch.length and outcomes[i].position == i   # criterion 3.5
    return outcomes

guarded.readiness():                                  # criteria 9.2–9.5
    timer = clock.delay(readinessTimeoutMs)
    winner = race(driver.readiness() mapped to {kind: "settled", r},
                  driver.readiness() rejection mapped to {kind: "refused", reason},
                  timer.promise mapped to {kind: "timeout"})
    timer.cancel()
    settled  -> r
    refused  -> { ready: false, reason }
    timeout  -> { ready: false, reason: "readiness timed out after <n> ms", timeoutMs: n }
```

`readiness` never throws. Because the Manual Clock settles a due delay synchronously inside `advance`, criterion 11.4 holds without the test suspending. A Driver's `outcomes` array that disagrees with the batch in length or order is a Driver defect. The guard throws `DriverRefusalError` for it rather than passing a misaligned list to a caller.

### 3. Declaration: `@Indexed`, `@IndexedField`, `projectDocument`

**Responsibility:** record what becomes a Document and derive it (Requirement 1).

**Location:** `src/declaration/`.

```typescript
/** The Field Types the package publishes. Closed on purpose: the Index Shape is a contract. */
export type FieldType = "text" | "keyword" | "integer" | "number" | "boolean" | "date";

export interface IndexedOptions {
  /** The Index Name. Trimmed; blank rejected — criterion 1.10. */
  readonly name: string;
}

export interface IndexedFieldOptions {
  readonly type: FieldType;
  /** The Index Field Name; the property name where omitted. */
  readonly as?: string;
}

/** Index Metadata. Serializable — criterion 1.2. */
export interface IndexMetadata {
  readonly indexName: string;
}

/** One Field Declaration. Serializable — criterion 1.2. */
export interface FieldDeclaration {
  readonly property: string;
  readonly indexFieldName: string;
  readonly type: FieldType;
}

/**
 * Mark a class as indexed. Records metadata; returns the class unchanged — criterion 1.1.
 * @throws {InvalidIndexNameError} When `options.name` is blank, naming the class — criterion 1.10.
 */
export function Indexed(
  options: IndexedOptions,
): <C extends abstract new (...a: never[]) => unknown>(target: C) => void;

/** Mark a property as an Indexed Field — criteria 1.3, 1.4, 1.5. */
export function IndexedField(
  options: IndexedFieldOptions,
): (target: object, property: string) => void;

/** Read a class's own-or-inherited Index Metadata; `undefined` where none. */
export function readIndexMetadata(type: Function): IndexMetadata | undefined;

/** Read a class's Field Declarations, parent's first, in declaration order. Frozen. */
export function readFieldDeclarations(type: Function): readonly FieldDeclaration[];

/**
 * Derive a Document from a Source Record — criteria 1.6–1.9, 5.10.
 * Only declared properties are read; a property holding `undefined` is omitted; `false`,
 * `0` and `""` are written. A `Date` is written as its ISO-8601 string.
 */
export function projectDocument<T extends object>(
  record: T,
  declarations: readonly FieldDeclaration[],
): Document;

/** Type-level projection: the Document admits only declared Index Field Names — criterion 11.5. */
export type ProjectedDocument<T, K extends keyof T> = { readonly [P in K]?: DocumentValue };
```

**Behaviour.** The `@IndexedField` body is where defect 10 lives, so it is given exactly:

```
IndexedField(options)(prototype, property):
    type      = prototype.constructor
    inherited = getMetadata(FIELDS_KEY, type) ?? []        # parent's array, never mutated
    next      = freeze([...inherited, { property, indexFieldName: options.as ?? property, type: options.type }])
    defineMetadata(FIELDS_KEY, next, type)                 # own metadata on the child only
```

`projectDocument` iterates `declarations`, never `Object.keys(record)`, so an undeclared property is unreachable (defect 11). Presence is tested with `record[property] !== undefined`, never with truthiness (defect 12). The composition checks for criteria 1.11, 1.12 and 2.9 live in `validateIndexedClasses(classes)` (`src/declaration/validate-indexed-classes.ts`). It is bound as the factory of the `INDEXED_CLASSES_VALIDATED` token, which `IndexerService` injects, so a failure surfaces at Host construction, before any operation runs.

### 4. `IndexerService`: the class-aware Indexer Surface

**Location:** `src/service/indexer.service.ts`. Registered by `defineIndexerService()` with `inject: [INDEXER, INDEXED_CLASSES_VALIDATED]`.

```typescript
export interface RecordSource<T> {
  /** Up to `limit` Source Records after `cursor` (`null` = start). `next: null` ends the read. */
  page(
    cursor: string | null,
    limit: number,
  ): Promise<{ readonly records: readonly T[]; readonly next: string | null }>;
  /** The Document Identity of one Source Record. */
  identify(record: T): string;
}

export interface RebuildOptions {
  /** Rebuild Batch Size — criteria 4.6, 4.7. Default 500. */
  readonly batchSize?: number;
}

export class IndexerService {
  /** @throws {UndeclaredClassError} @throws {ShapeConflictError} @throws {DriverRefusalError} */
  prepare(type: Function): Promise<PrepareResult>;
  /** Whether the class's Index is held — criterion 2.8. */
  exists(type: Function): Promise<boolean>;
  /** Remove the class's Index — criterion 2.7. */
  drop(type: Function): Promise<boolean>;
  /** @throws {UndeclaredClassError} @throws {InvalidDocumentIdentityError} @throws {IndexNotFoundError} @throws {DriverRefusalError} */
  write<T extends object>(
    type: new (...a: never[]) => T,
    identity: string,
    record: T,
  ): Promise<void>;
  /** One outcome per pair, in order — criteria 3.5–3.8. */
  writeMany<T extends object>(
    type: new (...a: never[]) => T,
    pairs: readonly (readonly [string, T])[],
  ): Promise<readonly WriteOutcome[]>;
  remove(type: Function, identity: string): Promise<boolean>;
  count(type: Function): Promise<number>;
  /** @throws {InvalidRebuildBatchSizeError} @throws {DriverRefusalError} — Index unchanged on throw */
  rebuild<T extends object>(
    type: new (...a: never[]) => T,
    source: RecordSource<T>,
    options?: RebuildOptions,
  ): Promise<RebuildReport>;
  /** Delegates to `Indexer.readiness` — criterion 9.1. */
  readiness(): Promise<Readiness>;
}
```

Every method starts with `requireMetadata(type, operation)`, which throws `UndeclaredClassError` naming the class and the operation (criterion 2.5, defect 13). `write` calls `Indexer.write` with a batch of one. It converts a refused outcome into a thrown `DriverRefusalError`, because a single write has no list to report into (criterion 6.11). `rebuild` follows the sequence diagram above. The `RecordSource` is how 4.6 is observable: the service passes `batchSize` as `limit`, and a source returning more than `limit` records is refused with `DriverRefusalError("rebuild", "source returned N > limit")` before anything is written.

**Usage, the one non-obvious surface:**

```typescript
@Indexed({ name: "articles" })
class Article {
  @IndexedField({ type: "text" }) title!: string;
  @IndexedField({ type: "boolean", as: "is_published" }) published!: boolean;
  body!: string; // not declared: never reaches the Index (criterion 1.7)
}

const report = await indexer.rebuild(
  Article,
  {
    page: (cursor, limit) => articles.after(cursor, limit),
    identify: (a) => a.id,
  },
  { batchSize: 200 },
);
// report: { recorded: 1840, removed: 12 }
```

### 5. `IndexerSynchronisation`: the Synchronisation Surface

**Location:** `src/synchronisation/`. Registered by `defineIndexerSynchronisation()` with `inject: [IndexerService token, SYNCHRONISATION_OPTIONS (optional)]`. Its Token Identity is `"IndexerSynchronisation"`. The `IndexerService` dependency is non-optional, and `IndexerService` depends non-optionally on `INDEXER`. So a composition with no Indexer Instance fails Host construction with the container's unresolved-dependency error, naming the dependency chain rooted at `IndexerSynchronisation` (criterion 5.8, defect 8). Nothing is attached after bootstrap.

```typescript
export type SourceChangeKind = "created" | "modified" | "deleted";

/** Inert value. An orm member constructs it; this package never imports an ORM. */
export interface SourceChangeEvent<T extends object = object> {
  readonly kind: SourceChangeKind;
  readonly type: new (...a: never[]) => T;
  /** `undefined`/`null`/blank → a Synchronisation Failure — criterion 5.6. */
  readonly identity: string | null | undefined;
  readonly record: T;
}

export interface SynchronisationFailure {
  readonly indexName: string;
  readonly identity: string | null;
  readonly className: string;
  readonly reason: string;
  readonly code: IndexerErrorCode | "STACKRA_INDEXER_MISSING_IDENTITY";
}

export interface SynchronisationOptions {
  /** Classes whose events are ignored — criterion 5.9. */
  readonly exclude?: readonly Function[];
  /** ADR-0039 Decision 6: a copy of each failure as it is recorded. Never replaces the log. */
  readonly onDiagnostic?: (failure: SynchronisationFailure) => void;
}

export class IndexerSynchronisation {
  /** Never throws. Records a failure where the write/removal was refused — criterion 5.4. */
  handle(event: SourceChangeEvent): Promise<void>;
  /** Every failure recorded since the previous call, oldest first; empties the log — criterion 5.5. */
  drainFailures(): readonly SynchronisationFailure[];
}
```

`drainFailures` is synchronous and swaps the log array for a new one in one step. A failure recorded concurrently therefore appears in exactly one drain.

### 6. `MemoryIndexer`

**Location:** `src/drivers/memory/`. The directory is `drivers`, per criterion 6.6.

State: `Map<indexName, { shape: IndexShape; documents: Map<identity, Document> }>`, plus a running total of held Documents across Indexes. **Every operation body is free of `await`**, as in 014's `MemoryCache`, so each check-and-write is one synchronous critical section.

```
write(indexName, batch):
    index = indexes.get(indexName) or throw IndexNotFoundError(indexName)
    outcomes = []
    for position, (identity, document) in batch:        # in order — criterion 3.8
        if index.documents.has(identity):
            index.documents.set(identity, document)     # replace, evict nothing — 7.6
            outcomes.push(written(position, identity, replaced=true))
        else if total >= maximumDocumentCount:          # refuse, never evict — 7.5
            outcomes.push(refused(position, identity, capacityReason(maximumDocumentCount)))
        else:
            index.documents.set(identity, document); total += 1
            outcomes.push(written(position, identity, replaced=false))
    return outcomes

beginRebuild(indexName, shape):
    shadow = { shape, documents: new Map() }; register shadow as open for indexName
    return session where:
        write(batch): same loop against shadow, capacity counted as total - |live| + |shadow| (the post-swap total)
        commit(): removed = count of live ids not in shadow; indexes.set(indexName, shadow);
                  total += |shadow| - |live|; close; return { recorded: |shadow|, removed }
        abort(): close; drop shadow
    while open, live write/remove on indexName is also applied to the shadow (dual-write)
```

The default Maximum Document Count is **10 000** (Assumption 7 deferred the number). The Memory Driver is a test and development Driver, and 10 000 Documents of a few hundred bytes each is a few megabytes, which is bounded and predictable. The 1000 used in 014 would refuse a realistic fixture rebuild. Open Question 7 is where a composer disputes the figure.

```typescript
export interface MemoryIndexerConfig extends DriverConfig {
  /** Criteria 7.3, 7.4, 7.7. Default 10 000. */
  readonly maximumDocumentCount?: number;
  /** Criterion 9.5. Default 5 000. */
  readonly readinessTimeoutMs?: number;
}
```

### 7. `NullIndexer`

**Location:** `src/drivers/null/null-indexer.ts`. Each operation is one line:

- `prepare` returns `{ created: false, added: [] }` (7.9).
- `write` returns a `written` outcome per pair (7.8).
- `remove` returns `false` (7.11).
- `count` returns `0` (7.10).
- `describe` returns `null`, and `drop` returns `false`.
- `beginRebuild` returns a session whose `commit` reports `{ recorded: 0, removed: 0 }` (7.12).
- `readiness` returns ready.

`write` does **not** raise `IndexNotFoundError`. Open Question 8 records the reading.

### 8. `PostgresIndexer`

**Location:** `src/drivers/postgres/`. It is published at `./postgres` so its optional peer never reaches a consumer of the root.

```typescript
/** The only SQL surface the Driver uses. `?` positional bindings, matching MikroORM's `execute`. */
export interface SqlClient {
  query<R extends object = Record<string, unknown>>(
    sql: string,
    bindings?: readonly unknown[],
  ): Promise<readonly R[]>;
  /** Run `work` in one transaction; commit when it resolves, roll back when it throws. */
  transaction<T>(work: (tx: SqlClient) => Promise<T>): Promise<T>;
}
export const SQL_CLIENT: Token<SqlClient> = defineToken<SqlClient>("IndexerSqlClient");

/** Opens a `SqlClient` from a connection string obtained through `CredentialSource`. */
export interface SqlClientFactory {
  connect(connectionString: string): Promise<SqlClient & { close(): Promise<void> }>;
}
export const SQL_CLIENT_FACTORY: Token<SqlClientFactory> =
  defineToken<SqlClientFactory>("IndexerSqlClientFactory");

export interface PostgresIndexerConfig extends DriverConfig {
  /**
   * Optional. Absent → the Driver uses the injected `SQL_CLIENT` (Encore's connection, ADR-0006).
   * Present → resolved through `CredentialSource` and opened with `SQL_CLIENT_FACTORY`.
   * Typed as a Credential Reference; a string literal is a type error — criterion 8.3.
   */
  readonly connection?: CredentialReference;
  /** Schema holding the catalog and index tables. Default `"stackra_indexer"`. */
  readonly schema?: string;
  readonly readinessTimeoutMs?: number;
}

/** `./postgres` adapter over `@mikro-orm/postgresql` (optional peer). */
export function mikroOrmSqlClient(orm: MikroORM): SqlClient;
export const mikroOrmSqlClientFactory: ProviderDefinition<SqlClientFactory>;
```

**Behaviour.** The table names are **never derived from the Index Name**. A catalog row maps each Index Name to a generated `ix_<n>`, so an Index Name of any content is safe from injection and from the 63-byte identifier limit. Every identifier is emitted through `quoteIdentifier`, and every value through a binding.

```
prepare(indexName, shape):
    tx:
      row = SELECT table_name, shape FROM catalog WHERE index_name = ? FOR UPDATE
      if none: t = 'ix_' || nextval(seq); CREATE TABLE t (identity text PRIMARY KEY, document jsonb NOT NULL)
               create field indexes for shape; INSERT catalog row; return { created: true, added: [] }
      diff = diffShape(row.shape, shape)
      if diff.conflicts: throw ShapeConflictError(first conflict)          # 2.3, before any DDL
      for f in diff.additions: create field index for f
      UPDATE catalog SET shape = merged; return { created: false, added: names(diff.additions) }

create field index for (name, type):
    text    → GIN ((document->>name) gin_trgm_ops) and GIN (to_tsvector('simple', document->>name))
    keyword → GIN ((document->>name) gin_trgm_ops)
    others  → BTREE ((document->name))

write(indexName, batch):
    tx:
      t = table for indexName or throw IndexNotFoundError
      for position, pair in batch:
          SAVEPOINT p
          try  INSERT INTO t VALUES (?, ?::jsonb) ON CONFLICT (identity) DO UPDATE SET document = EXCLUDED.document
               RELEASE p; written
          catch ROLLBACK TO p; refused(reason = sanitised error message)
          (if a rebuild is open for indexName, the same statement also targets its shadow table)

beginRebuild(indexName, shape): CREATE TABLE s (LIKE t INCLUDING ALL) — a separate, uncommitted-to-readers table
commit():
    tx:
      removed = SELECT count(*) FROM t WHERE identity NOT IN (SELECT identity FROM s)
      recorded = SELECT count(*) FROM s
      ALTER TABLE t RENAME TO t_old; ALTER TABLE s RENAME TO t; DROP TABLE t_old
      UPDATE catalog SET shape = shape_of(s)
abort(): DROP TABLE IF EXISTS s

readiness():
    SELECT 1                                     → throws ⇒ not ready (9.3)
    SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm'
       absent ⇒ { ready: true, condition: "pg_trgm is not installed; trigram indexes are not created" } (9.4)
```

The error message the Driver reports as a refusal reason passes through `redactCredentials(message, knownValues)`, where the known values are those the Driver obtained through `CredentialSource`. A driver error that echoes a connection string therefore cannot carry the credential out (criterion 8.4). Without a `pg_trgm` extension, `prepare` still creates the table and skips only the trigram indexes. The degradation is exactly what the readiness condition reports.

### 9. Credentials: `CredentialReference`, `CredentialSource`, `verifyIndexerCredentials`

**Location:** `src/core/credential-reference.ts`, `src/core/credential-source.interface.ts`, `src/core/redact-credentials.ts`, `src/core/verify-credentials.ts`.

```typescript
/** Names a credential. Carries no value. A JSON value, so it fits a Driver Configuration — 8.1. */
export interface CredentialReference {
  readonly credential: string;
}
/** Build a Credential Reference. @throws {InvalidDriverConfigError} When `name` is blank. */
export function credential(name: string): CredentialReference;

/** Criterion 8.2. Structurally identical to `@stackra/connector`'s `SecretSource`. */
export interface CredentialSource {
  get(name: string): Promise<string | undefined>;
}
export const CREDENTIAL_SOURCE: Token<CredentialSource> =
  defineToken<CredentialSource>("IndexerCredentialSource");

/**
 * Host-time check over the Resolved Key Table of `INDEXER`: for every Key Entry whose Driver
 * Configuration holds a Credential Reference, ask the source; a missing or empty value throws
 * naming the reference and the Key — criterion 8.5. Values are discarded after the check.
 * @throws {CredentialUnavailableError}
 */
export function verifyIndexerCredentials(
  table: ResolvedKeyTable,
  source: CredentialSource,
): Promise<void>;
```

The check is bound as an `OnApplicationBootstrap` provider (from `@stackra/contracts` lifecycle) inside `indexerKeyed`'s module, and it depends on 013's `resolveKeyTables`. That makes it the second blocked file. This package ships **no** `CredentialSource` implementation. `.agents/rules/secrets.md` forbids a speculative loading convention, so the composition that records a reference binds a source, and the `./testing` `testCredentialSource(record)` serves tests (Open Question 4). **No Credential Reference appears in the package's own Key Table**, so a Host that never records one needs no source at all.

Criterion 8.4 holds by type: a Driver Configuration can hold a credential only as a `CredentialReference`, so rendering the configuration in a diagnostic (`InvalidDriverConfigError.config`) renders the reference. The resolved value is held only in the Postgres Driver's closure, and in the redaction set.

### 10. `indexerKeyed`: the Keyed Provider Definition (blocked)

**Location:** `src/core/indexer-keyed.ts`, published at `./core`, **not** at the root (criterion 6.8, ADR-0037 Decision 5).

```typescript
// BLOCKED: defineKeyed does not exist yet (spec 013).
export const indexerKeyed = defineKeyed(INDEXER, {
  keys: {
    memory: { driver: memoryIndexer, config: { maximumDocumentCount: 10_000 } },
    null: { driver: nullIndexer },
    postgres: { driver: postgresIndexer }, // no credential: Encore's connection via SQL_CLIENT
  },
  defaultKey: "memory",
});
export type IndexerKey = KeyOf<typeof indexerKeyed>; // "memory" | "null" | "postgres"
```

`postgresIndexer` is defined in `src/drivers/postgres/define-postgres-indexer.ts`, which imports nothing from `@mikro-orm/*`. `./core` can therefore reference it without pulling in the peer. A second module adds a Key with `contributeKeys(indexerKeyed, { typesense: { driver, config } })` (criterion 6.9). Every other file compiles against the container's current exports. The three `define*` Driver definitions use `defineFactory` today and switch to `defineDriver` when 013 lands.

**This is the payoff of ADR-0038, and it is worth stating as a measurable claim rather than a hope.** A Typesense, Meilisearch or OpenSearch Driver is Out of scope here with a revival trigger, and adding one later is a **Key Contribution** in the sense of spec 013 Requirement 5: the module that needs it declares one Key Entry naming that Driver and its Driver Configuration. The cost of that addition is bounded to three things that are all outside this member — a Driver package, its `DriverConfig` shape, and one `contributeKeys` call. It changes **no operation of `Indexer`, no published type of this package, and no call site**, because a Consumer Author holds `INDEXER` and never a Driver. The reference is the counter-example that makes the claim non-trivial: its two consumers reached `(this.driver as any).client` to get one backend's search client, so its Port Type could not be satisfied by a second backend at all. Criterion 6.10 is what obliges the neutrality to remain true here, and criterion 6.9 is the mechanism that makes extension cheap. Requirement 6's coverage is therefore the design's own regression test against re-earning defect 4.

### 11. `./testing`: Manual Clock, Driver Conformance Suite, test credential source

**Location:** `src/testing/`.

```typescript
export interface IndexerClock {
  now(): Date;
  /** A cancellable delay. `cancel` after settlement is a no-op. */
  delay(ms: number): { readonly promise: Promise<void>; cancel(): void };
}
export const INDEXER_CLOCK: Token<IndexerClock> = defineToken<IndexerClock>("IndexerClock"); // src/core

/** `advance(ms)` resolves every delay whose deadline is reached, synchronously, in deadline order. */
export function createManualClock(start?: Date): IndexerClock & { advance(ms: number): void };

export interface ConformanceCase {
  readonly name: string;
  run(): Promise<void>;
}
/** The Driver Conformance Suite. Framework-neutral; a test file maps each case to `it`. */
export function indexerConformanceCases(
  makeDriver: () => Promise<Indexer> | Indexer,
): readonly ConformanceCase[];

/** A `CredentialSource` over an in-memory record. Tests only; values are fixtures, never real. */
export function testCredentialSource(values: Readonly<Record<string, string>>): CredentialSource;
```

The suite covers Properties 9, 10, 12–19 and 27 against any Driver that holds Documents. `MemoryIndexer` runs it in the member's own tests. `PostgresIndexer` runs it only where an in-process Postgres is available (Open Question 9).

## Folder structure

```text
packages/os/indexer/
├── src/
│   ├── core/
│   │   ├── indexer.interface.ts               Indexer — the Port Type (6.2, 6.3)
│   │   ├── rebuild-session.interface.ts       RebuildSession
│   │   ├── indexer.token.ts                   INDEXER, identity "Indexer"
│   │   ├── index-shape.type.ts                IndexShape, FieldMapping
│   │   ├── field-type.type.ts                 FieldType
│   │   ├── document.type.ts                   Document, DocumentValue, WriteBatch, DocumentPair
│   │   ├── write-outcome.type.ts              WriteOutcome
│   │   ├── prepare-result.interface.ts        PrepareResult
│   │   ├── rebuild-report.interface.ts        RebuildReport
│   │   ├── readiness.type.ts                  Readiness
│   │   ├── diff-shape.ts                      Shape Diff (2.2, 2.3, 2.4; Assumption 11)
│   │   ├── guard-indexer.ts                   the Indexer Guard
│   │   ├── assert-index-name.ts               1.10 and the port boundary
│   │   ├── assert-document-identity.ts        3.9
│   │   ├── assert-positive-integer.ts         4.7, 7.7, 9.6
│   │   ├── indexer-clock.interface.ts         IndexerClock
│   │   ├── indexer-clock.token.ts             INDEXER_CLOCK, identity "IndexerClock"
│   │   ├── system-clock.ts                    production IndexerClock (setTimeout-backed delay)
│   │   ├── credential-reference.ts            CredentialReference, credential() (8.1, 8.3)
│   │   ├── credential-source.interface.ts     CredentialSource
│   │   ├── credential-source.token.ts         CREDENTIAL_SOURCE
│   │   ├── redact-credentials.ts              8.4
│   │   ├── verify-credentials.ts              ← BLOCKED on resolveKeyTables (spec 013) — 8.5
│   │   ├── indexer-keyed.ts                   ← BLOCKED on defineKeyed (spec 013) — Requirement 6
│   │   ├── index.ts                           ./core entry — includes indexerKeyed
│   │   └── __tests__/
│   │       ├── diff-shape.test.ts
│   │       ├── guard-indexer.test.ts
│   │       ├── guard-readiness.test.ts        9.2–9.5, 11.4 with the Manual Clock
│   │       ├── assertions.test.ts
│   │       ├── redact-credentials.test.ts
│   │       ├── verify-credentials.test.ts     blocked with 013
│   │       └── credential-reference.test-d.ts 8.3, 11.6
│   ├── declaration/
│   │   ├── indexed.decorator.ts               @Indexed (1.1, 1.10)
│   │   ├── indexed-field.decorator.ts         @IndexedField (1.3–1.5)
│   │   ├── metadata-keys.ts                   INDEX_METADATA_KEY, FIELDS_KEY
│   │   ├── read-index-metadata.ts
│   │   ├── read-field-declarations.ts
│   │   ├── project-document.ts                1.6–1.9
│   │   ├── projected-document.type.ts         ProjectedDocument (11.5)
│   │   ├── shape-of.ts                        Field Declarations → IndexShape
│   │   ├── validate-indexed-classes.ts        1.11, 1.12, 2.9
│   │   ├── indexed-classes.token.ts           INDEXED_CLASSES, INDEXED_CLASSES_VALIDATED
│   │   ├── index.ts
│   │   └── __tests__/
│   │       ├── indexed.test.ts
│   │       ├── indexed-field-inheritance.test.ts
│   │       ├── project-document.test.ts
│   │       ├── validate-indexed-classes.test.ts
│   │       └── projected-document.test-d.ts   11.5
│   ├── service/
│   │   ├── indexer.service.ts                 IndexerService
│   │   ├── record-source.interface.ts         RecordSource, RebuildOptions
│   │   ├── define-indexer-service.ts
│   │   ├── index.ts
│   │   └── __tests__/
│   │       ├── indexer-service.test.ts
│   │       └── rebuild.test.ts
│   ├── synchronisation/
│   │   ├── source-change-event.interface.ts
│   │   ├── synchronisation-failure.interface.ts
│   │   ├── synchronisation-options.interface.ts
│   │   ├── synchronisation-failure-log.ts
│   │   ├── indexer-synchronisation.ts
│   │   ├── define-indexer-synchronisation.ts  5.8 — non-optional dependency chain
│   │   ├── index.ts
│   │   └── __tests__/indexer-synchronisation.test.ts
│   ├── drivers/
│   │   ├── memory/
│   │   │   ├── memory-indexer.ts
│   │   │   ├── memory-indexer-config.interface.ts
│   │   │   ├── define-memory-indexer.ts       Provider Definition; applies guardIndexer
│   │   │   ├── index.ts
│   │   │   └── __tests__/
│   │   │       ├── memory-indexer.test.ts
│   │   │       ├── memory-capacity.test.ts
│   │   │       └── memory-conformance.test.ts runs indexerConformanceCases
│   │   ├── null/
│   │   │   ├── null-indexer.ts
│   │   │   ├── define-null-indexer.ts
│   │   │   ├── index.ts
│   │   │   └── __tests__/null-indexer.test.ts
│   │   └── postgres/
│   │       ├── postgres-indexer.ts            SQL over SqlClient only
│   │       ├── postgres-indexer-config.interface.ts
│   │       ├── sql-client.interface.ts        SqlClient, SqlClientFactory
│   │       ├── sql-client.token.ts            SQL_CLIENT, SQL_CLIENT_FACTORY
│   │       ├── quote-identifier.ts
│   │       ├── postgres-statements.ts         the DDL/DML text, one constant per statement
│   │       ├── define-postgres-indexer.ts     no @mikro-orm import — referenced from ./core
│   │       ├── mikro-orm-sql-client.ts        the only @mikro-orm/postgresql import
│   │       ├── index.ts                       ./postgres entry
│   │       └── __tests__/
│   │           ├── postgres-indexer.test.ts   against a recording fake SqlClient
│   │           └── quote-identifier.test.ts
│   ├── errors/
│   │   ├── indexer.error.ts                   abstract IndexerError
│   │   ├── indexer-composition.error.ts       abstract
│   │   ├── indexer-operation.error.ts         abstract
│   │   ├── invalid-index-name.error.ts
│   │   ├── missing-field-declarations.error.ts
│   │   ├── duplicate-index-field-name.error.ts
│   │   ├── duplicate-index-name.error.ts
│   │   ├── invalid-driver-config.error.ts
│   │   ├── credential-unavailable.error.ts
│   │   ├── undeclared-class.error.ts
│   │   ├── index-not-found.error.ts
│   │   ├── shape-conflict.error.ts
│   │   ├── invalid-document-identity.error.ts
│   │   ├── invalid-rebuild-batch-size.error.ts
│   │   ├── driver-refusal.error.ts
│   │   ├── capacity-exceeded.error.ts
│   │   ├── indexer-error-code.type.ts
│   │   ├── index.ts
│   │   └── __tests__/indexer-errors.test.ts   code uniqueness and prefix
│   ├── testing/
│   │   ├── create-manual-clock.ts
│   │   ├── indexer-conformance-cases.ts       the Driver Conformance Suite
│   │   ├── test-credential-source.ts
│   │   ├── index.ts                           ./testing entry
│   │   └── __tests__/create-manual-clock.test.ts
│   ├── index.ts                               "." — Port Type, token, types, errors, declaration, service,
│   │                                           synchronisation classes. Binds nothing (6.7, 6.8).
│   └── __tests__/
│       ├── surface.test.ts                    6.1–6.8
│       ├── no-cast-past-port.test.ts          6.10
│       ├── conformance.test.ts                Requirement 10
│       └── zero-secrets.test.ts               11.2 and secrets.md
├── AGENTS.md                                  records `drivers`, the search boundary, the PII note
├── README.md · CHANGELOG.md · LICENSE
├── manifest.json                              archetype "platform"
├── package.json                               exports ".", "./core", "./postgres", "./testing"
├── turbo.jsonc                                tags ["tier:lib"]
├── tsconfig.json
├── tsdown.config.ts                           library({ index, core, postgres, testing }) — FLAT keys
└── vitest.config.ts
```

**Entry keys are flat on purpose.** `@stackra/tsdown-config`'s `library(entries)`, combined with rolldown-plugin-dts 0.28.6 and TS7, gives the wrong name to a `.d.mts` when two entry keys end in the same path segment. So the keys are `index`, `core`, `postgres` and `testing`, each mapped to `./dist/<key>.mjs` and `./dist/<key>.d.mts` in `package.json#exports`. There is never a key like `drivers/postgres/index`. The `package.json` shape:

- `dependencies`: `@stackra/container`, `@stackra/contracts` and `@stackra/metadata`, all `workspace:*`, with no external runtime dependency (criterion 10.3).
- `peerDependencies`: `@mikro-orm/postgresql` as `catalog:`, with `peerDependenciesMeta` marking it optional.
- `devDependencies`: the same catalog entry, for types, and `fast-check` as `catalog:`, which already exists at `pnpm-workspace.yaml:130`.
- No package appears in both `dependencies` and `peerDependencies` (criterion 10.4), and no `@nestjs/*` appears anywhere (criterion 10.2).

**AGENTS.md PII note.** A Document is a copy of Source Record fields, so any PII those fields hold is duplicated into the Index. This package stores none of its own. Criterion 1.7 is the control: only declared fields are copied.

## Data Model

```typescript
/** A value a Document field may hold. JSON-only, so every Driver can store it verbatim. */
export type DocumentValue = string | number | boolean | null | readonly DocumentValue[];

/** One Document: Index Field Name → value. Only declared fields appear (1.6, 1.7). */
export type Document = { readonly [indexFieldName: string]: DocumentValue };

export interface DocumentPair {
  readonly identity: string;
  readonly document: Document;
}
export type WriteBatch = readonly DocumentPair[];

export interface FieldMapping {
  readonly name: string; // Index Field Name
  readonly type: FieldType;
}
/** Field Mappings in ascending `name` order, so equality is element-wise (Assumption 11). */
export interface IndexShape {
  readonly fields: readonly FieldMapping[];
}

export type WriteOutcome =
  | {
      readonly status: "written";
      readonly position: number;
      readonly identity: string;
      readonly replaced: boolean;
    }
  | {
      readonly status: "refused";
      readonly position: number;
      readonly identity: string;
      readonly reason: string;
    };

export interface PrepareResult {
  readonly created: boolean;
  /** Index Field Names added to an existing Index. Empty with `created: false` means no change. */
  readonly added: readonly string[];
}

export interface RebuildReport {
  readonly recorded: number;
  readonly removed: number;
}

export type Readiness =
  | { readonly ready: true; readonly condition: string | null }
  | { readonly ready: false; readonly reason: string; readonly timeoutMs?: number };
```

```mermaid
erDiagram
    INDEX_CATALOG ||--|| INDEX_TABLE : "maps index_name to"
    INDEX_CATALOG ||--o| SHADOW_TABLE : "has during a rebuild"
    INDEX_CATALOG {
        text index_name PK
        text table_name UK
        jsonb shape
        timestamptz created_at
    }
    INDEX_TABLE {
        text identity PK
        jsonb document
    }
    SHADOW_TABLE {
        text identity PK
        jsonb document
    }
```

| Field                                      | Type                  | Nullable                        | Meaning                                             | Mutable after write                                                          |
| ------------------------------------------ | --------------------- | ------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------- |
| `Document` (value)                         | `Document`            | no                              | The Document Projection of one Source Record        | No. A write replaces the whole Document (3.2); there is no field-level patch |
| `DocumentPair.identity`                    | `string`              | no                              | Document Identity, trimmed-non-blank                | No. It is the key                                                            |
| `IndexShape.fields`                        | `FieldMapping[]`      | no                              | What the Index stores per field                     | Append-only. `prepare` adds mappings (2.4) and refuses a type change (2.3)   |
| `WriteOutcome.position`                    | `number`              | no                              | Zero-based index into the Write Batch               | No                                                                           |
| `WriteOutcome.reason`                      | `string`              | no (refused arm)                | The Driver's refusal reason, credential-redacted    | No                                                                           |
| `SynchronisationFailure.*`                 | see §5                | `identity` yes                  | One failed Source Change Event                      | No. Drained, never edited                                                    |
| `INDEX_CATALOG.index_name`                 | `text`                | no                              | The Index Name as supplied                          | No                                                                           |
| `INDEX_CATALOG.table_name`                 | `text`                | no                              | The generated `ix_<n>`, never derived from the name | No. The rebuild swap renames tables _onto_ it                                |
| `INDEX_CATALOG.shape`                      | `jsonb`               | no                              | The `IndexShape` as last prepared                   | Yes, only by `prepare` additions and rebuild commit                          |
| `INDEX_TABLE.identity`                     | `text`                | no                              | Document Identity                                   | No                                                                           |
| `INDEX_TABLE.document`                     | `jsonb`               | no                              | The Document                                        | Replaced whole on upsert                                                     |
| `MemoryIndexerConfig.maximumDocumentCount` | `number`              | yes (default 10 000)            | Requirement 7's bound                               | No. Read at construction                                                     |
| `*.readinessTimeoutMs`                     | `number`              | yes (default 5 000)             | Readiness Timeout                                   | No. Read at construction                                                     |
| `PostgresIndexerConfig.connection`         | `CredentialReference` | yes                             | Names the connection-string credential              | No                                                                           |
| `PostgresIndexerConfig.schema`             | `string`              | yes (default `stackra_indexer`) | The Postgres schema holding catalog and tables      | No                                                                           |

### Migrations

This member adds no migration file. The Postgres Driver issues its DDL at `prepare` time, and inside `commit`, through the raw-SQL escape hatch that ADR-0006 approves for "database-specific indexes, extensions". Each statement is idempotent (`CREATE SCHEMA IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS` for the catalog, `CREATE INDEX IF NOT EXISTS`). Each runs inside a transaction that also updates the catalog, so a crash between statements leaves either the old catalog row or the new one, never a table without a row. An orphan `ix_<n>` or shadow table left by a crash mid-`beginRebuild` is harmless, because no catalog row references it. `prepare` removes orphan shadow tables for the same Index Name before opening a new session. Code running the previous version is safe during this, because `prepare` only adds. Whether the consuming service should own this DDL as its own migrations is Open Question 5.

## Correctness Properties

Property 1: Marking a class as indexed is inert

For every class and every valid `IndexedOptions`, applying `@Indexed` records Index Metadata readable by `readIndexMetadata`, and every own property descriptor of the class and of its prototype, the class's `name`, its prototype chain and the result of constructing it with the same arguments are identical to those of an unmarked copy of the same class.

**Validates: Requirements 1.1**

Property 2: Declarations survive a JSON round trip

For every class carrying Index Metadata and any sequence of Field Declarations, `JSON.parse(JSON.stringify(x))` is deep-equal to `x` for the Index Metadata and for the array `readFieldDeclarations` returns.

**Validates: Requirements 1.2**

Property 3: One marked property, one Field Declaration

For every class and every finite set of distinct properties marked on it, `readFieldDeclarations` returns exactly one Field Declaration per marked property, whose `property` equals that property's name and whose `indexFieldName` equals `as` where supplied and the property name otherwise.

**Validates: Requirements 1.3**

Property 4: Inheritance never leaks between classes

For every parent class carrying Field Declarations `P` and every set of subclasses each marking further properties, the parent's Field Declarations read after all subclasses are declared equal `P`, and each subclass's Field Declarations equal `P` followed by that subclass's own marked declarations in marking order, and contain no declaration marked on a sibling.

**Validates: Requirements 1.4, 1.5**

Property 5: A Document is exactly the declared projection

For every class with Field Declarations `F` and every Source Record carrying arbitrary additional properties, the Document `projectDocument` derives (whether called by `IndexerService` or by `IndexerSynchronisation`) has a key set equal to `{ f.indexFieldName | f ∈ F, record[f.property] !== undefined }`, and each such key's value equals the record's value for that property.

**Validates: Requirements 1.6, 1.7, 1.9, 5.10**

Property 6: Falsy values are values

For every Indexed Field and every value in `{ false, 0, -0, "" }` held by a Source Record, the derived Document holds that field with a value `Object.is`-equal to the supplied value, except that `-0` is written as `0`.

**Validates: Requirements 1.8**

Property 7: A blank name or identity is rejected before any effect

For every string that is empty or consists only of Unicode whitespace, `@Indexed` given it as the Index Name throws `InvalidIndexNameError` naming the class, and every Indexer Surface operation given it as a Document Identity at position `i` throws `InvalidDocumentIdentityError` naming the operation and `i`, with the Driver having recorded no call.

**Validates: Requirements 1.10, 3.9**

Property 8: Composition validation names every offender

For every Indexed Class Registry, `validateIndexedClasses` throws if and only if some class carries Index Metadata and no Field Declaration, some class records one Index Field Name on two properties, or two classes record one Index Name. The thrown error names the class, the class, Index Field Name and both properties, or the Index Name and both classes, respectively.

**Validates: Requirements 1.11, 1.12, 2.9**

Property 9: Prepare converges the held shape to the declared one

For every held Index Shape `H` (including none) and every declared Index Shape `D` with no Field Type conflict against `H`, preparing yields a held shape equal to `H ∪ D`; it reports `created: true` exactly when `H` was none, `added` equal to the Index Field Names in `D` absent from `H`, and `{ created: false, added: [] }` exactly when `D ⊆ H`.

**Validates: Requirements 2.1, 2.2, 2.4**

Property 10: A type conflict is named and changes nothing

For every held Index Shape and every declared Index Shape sharing an Index Field Name with a different Field Type, preparing throws `ShapeConflictError` carrying the Index Name, that Index Field Name, the held and the declared Field Type, and the held shape afterwards equals the held shape before.

**Validates: Requirements 2.3**

Property 11: An undeclared class is refused by every operation

For every class carrying no Index Metadata and every `IndexerService` operation, the operation throws `UndeclaredClassError` naming the class and the operation, and the Driver records no call.

**Validates: Requirements 2.5**

Property 12: No write reaches an absent Index

For every Index Name no Index is held under and every non-empty Write Batch, a write through a Driver that holds Documents throws `IndexNotFoundError` naming the Index Name, and no Index is held under that name afterwards.

**Validates: Requirements 2.6**

Property 13: Existence agrees with preparation and removal

For every sequence of `prepare` and `drop` operations on Index Names, `describe(name) !== null` holds exactly when the last operation on `name` was `prepare`.

**Validates: Requirements 2.7, 2.8**

Property 14: The last write under an identity is the held Document

For every prepared Index and every sequence of writes and removals, reading any Document Identity returns the Document of the last write under it if no removal of it followed, and `null` otherwise, until the Index is dropped.

**Validates: Requirements 3.1, 3.2, 7.1**

Property 15: A removal reports exactly what it removed

For every prepared Index and every Document Identity, `remove` returns `true` if and only if a Document was held under that identity immediately before, and a read of it immediately after returns `null`.

**Validates: Requirements 3.3, 3.4**

Property 16: A batch answers for every pair, in order

For every Write Batch of length `n`, including batches repeating an identity and batches in which the Driver refuses an arbitrary subset of pairs, the returned outcomes number `n`, outcome `i` carries position `i` and pair `i`'s identity, every refused outcome carries a non-empty reason, and the held state equals the state obtained by applying the non-refused pairs sequentially in batch order.

**Validates: Requirements 3.5, 3.6, 3.8**

Property 17: The count is the number of held identities

For every prepared Index and every operation sequence, `count` equals `identities().length`, and `identities()` equals the set of identities whose read returns non-`null`.

**Validates: Requirements 3.10, 7.2**

Property 18: A rebuild leaves exactly the source

For every held Index content `L` and every finite Source Record set `S` whose projections the Driver accepts, after a completed Rebuild the held identity set equals the identity set of `S`, each held Document equals the projection of its Source Record, and the report's `recorded` equals `|S|` and `removed` equals `|ids(L) \ ids(S)|`.

**Validates: Requirements 4.1, 4.2, 4.5**

Property 19: A rebuild is invisible until it commits, and leaves nothing when refused

For every held Index content `L`, every Source Record set, and every point at which a read is interleaved before `commit` or at which the Driver refuses a group or `commit`, every read of the Index before `commit` returns `L`, and after a refusal the held content equals `L` and the caller receives a `DriverRefusalError`.

**Validates: Requirements 4.3, 4.4**

Property 20: The source is read in groups of the batch size

For every Rebuild Batch Size `b > 0` and every Source Record set of size `m`, the Indexer Surface calls `RecordSource.page` with `limit = b` on every call, and makes exactly `max(1, ceil(m / b))` calls for a source that returns full pages until exhausted.

**Validates: Requirements 4.6**

Property 21: Count-valued settings must be positive integers

For every number that is not an integer greater than zero (zero, negatives, fractions, `NaN`, `±Infinity`), supplying it as a Rebuild Batch Size, a Maximum Document Count or a Readiness Timeout is rejected with an error naming the supplied value, before any Document is read, written or held, and every positive integer is accepted.

**Validates: Requirements 4.7, 7.7, 9.6**

Property 22: Each change kind maps to one effect

For every class carrying Index Metadata and not excluded, every Document Identity and every Source Record, a `created` or `modified` event leaves the Index holding the Document Projection under that identity, and a `deleted` event leaves no Document held under it.

**Validates: Requirements 5.1, 5.2, 5.3**

Property 23: Every unmet change is recorded, once

For every Source Change Event of an indexed, non-excluded class for which the Driver refuses the effect or the event carries no Document Identity, `handle` resolves without throwing and the next `drainFailures` contains exactly one Synchronisation Failure for that event, carrying the Index Name, the identity (or `null`), the class name and the reason.

**Validates: Requirements 5.4, 5.6**

Property 24: Draining partitions the failures

For every interleaving of `handle` and `drainFailures` calls, the concatenation of all drained lists equals the sequence of recorded failures in recording order, with no failure appearing in two drains.

**Validates: Requirements 5.5**

Property 25: Unindexed and excluded classes are ignored

For every Source Change Event whose class carries no Index Metadata or is listed in `exclude`, `handle` makes no Driver call and records no Synchronisation Failure.

**Validates: Requirements 5.7, 5.9**

Property 26: A contributed Key selects its own Driver

For every Key contributed to `indexerKeyed` from a second module with any Driver and Driver Configuration, resolving `INDEXER` under that Key yields an instance produced by that Driver's factory from that Driver Configuration.

**Validates: Requirements 6.9**

Property 27: A Driver refusal always reaches the caller

For every published operation that is not per-pair (`prepare`, `drop`, `remove`, `count`, `write` of one Document, `rebuild`) and every error a Driver throws, the caller receives a `DriverRefusalError` naming the operation and carrying the Driver's reason, or the Driver's own `IndexerError` unchanged, and never a resolved value.

**Validates: Requirements 6.11**

Property 28: The Memory Driver refuses at capacity and never evicts

For every Maximum Document Count `c` and every write sequence, the Memory Driver never holds more than `c` Documents, a write of an absent identity while holding `c` is refused with a reason naming `c`, a write of a held identity while holding `c` replaces it, and no write ever removes a Document other than the one it replaces.

**Validates: Requirements 7.5, 7.6**

Property 29: The Null Driver holds nothing, whatever it is asked

For every sequence of Null Driver operations, every write outcome is `written`, every `prepare` reports no change, every `count` is `0`, every `remove` is `false`, and every rebuild reports zero recorded and zero removed.

**Validates: Requirements 7.8, 7.9, 7.10, 7.11, 7.12**

Property 30: A credential value never leaves in a diagnostic

For every Driver Configuration holding Credential References, every credential value a `CredentialSource` returns, and every error or Synchronisation Failure the package produces, the rendered `message`, the serialised error fields and the reason contain the reference's name wherever the field is named and never contain the credential value as a substring.

**Validates: Requirements 8.4**

Property 31: A missing credential fails the Host with its Key

For every Resolved Key Table and every Credential Reference recorded in any Key Entry's Driver Configuration, `verifyIndexerCredentials` throws `CredentialUnavailableError` naming that reference and that Key exactly when the source returns `undefined` or the empty string for it, and resolves otherwise.

**Validates: Requirements 8.5**

Property 32: Readiness reflects the Driver's answer

For every Driver readiness outcome (resolve with no condition, resolve with a condition, reject with a reason) settling before the Readiness Timeout, the guarded readiness reports ready with `condition: null`, ready carrying that condition, or not ready carrying that reason, respectively.

**Validates: Requirements 9.2, 9.3, 9.4**

Property 33: An unsettled readiness times out on the injected clock

For every Readiness Timeout `t` and every Driver readiness that has not settled, advancing the Manual Clock by `t` settles the guarded readiness as not ready naming `t` within the same macrotask, without real time elapsing, and advancing by less than `t` leaves it unsettled.

**Validates: Requirements 9.5, 11.4**

### Requirement coverage

| Requirement | Criterion | Classification | Covered by                                                      |
| ----------- | --------- | -------------- | --------------------------------------------------------------- |
| 1           | 1.1       | Universal      | Property 1                                                      |
| 1           | 1.2       | Universal      | Property 2                                                      |
| 1           | 1.3       | Universal      | Property 3                                                      |
| 1           | 1.4       | Universal      | Property 4                                                      |
| 1           | 1.5       | Universal      | Property 4                                                      |
| 1           | 1.6       | Universal      | Property 5                                                      |
| 1           | 1.7       | Universal      | Property 5                                                      |
| 1           | 1.8       | Universal      | Property 6                                                      |
| 1           | 1.9       | Universal      | Property 5                                                      |
| 1           | 1.10      | Universal      | Property 7                                                      |
| 1           | 1.11      | Universal      | Property 8                                                      |
| 1           | 1.12      | Universal      | Property 8                                                      |
| 2           | 2.1       | Universal      | Property 9                                                      |
| 2           | 2.2       | Universal      | Property 9                                                      |
| 2           | 2.3       | Universal      | Property 10                                                     |
| 2           | 2.4       | Universal      | Property 9                                                      |
| 2           | 2.5       | Universal      | Property 11                                                     |
| 2           | 2.6       | Universal      | Property 12                                                     |
| 2           | 2.7       | Universal      | Property 13                                                     |
| 2           | 2.8       | Universal      | Property 13                                                     |
| 2           | 2.9       | Universal      | Property 8                                                      |
| 3           | 3.1       | Universal      | Property 14                                                     |
| 3           | 3.2       | Universal      | Property 14                                                     |
| 3           | 3.3       | Universal      | Property 15                                                     |
| 3           | 3.4       | Universal      | Property 15                                                     |
| 3           | 3.5       | Universal      | Property 16                                                     |
| 3           | 3.6       | Universal      | Property 16                                                     |
| 3           | 3.7       | Example        | Testing Strategy, case `empty-batch`                            |
| 3           | 3.8       | Universal      | Property 16                                                     |
| 3           | 3.9       | Universal      | Property 7                                                      |
| 3           | 3.10      | Universal      | Property 17                                                     |
| 4           | 4.1       | Universal      | Property 18                                                     |
| 4           | 4.2       | Universal      | Property 18                                                     |
| 4           | 4.3       | Universal      | Property 19                                                     |
| 4           | 4.4       | Universal      | Property 19                                                     |
| 4           | 4.5       | Universal      | Property 18                                                     |
| 4           | 4.6       | Universal      | Property 20                                                     |
| 4           | 4.7       | Universal      | Property 21                                                     |
| 4           | 4.8       | Example        | Testing Strategy, case `rebuild-from-empty-set`                 |
| 5           | 5.1       | Universal      | Property 22                                                     |
| 5           | 5.2       | Universal      | Property 22                                                     |
| 5           | 5.3       | Universal      | Property 22                                                     |
| 5           | 5.4       | Universal      | Property 23                                                     |
| 5           | 5.5       | Universal      | Property 24                                                     |
| 5           | 5.6       | Universal      | Property 23                                                     |
| 5           | 5.7       | Universal      | Property 25                                                     |
| 5           | 5.8       | Example        | Testing Strategy, case `synchronisation-without-indexer`        |
| 5           | 5.9       | Universal      | Property 25                                                     |
| 5           | 5.10      | Universal      | Property 5                                                      |
| 6           | 6.1       | Example        | Testing Strategy, case `one-keyed-definition`                   |
| 6           | 6.2       | Example        | Testing Strategy, case `port-declared-in-member`                |
| 6           | 6.3       | Example        | Testing Strategy, case `port-named-for-capability`              |
| 6           | 6.4       | Example        | Testing Strategy, case `key-table-holds-three-drivers`          |
| 6           | 6.5       | Example        | Testing Strategy, case `memory-is-default-key`                  |
| 6           | 6.6       | Example        | Testing Strategy, case `drivers-directory`                      |
| 6           | 6.7       | Example        | Testing Strategy, case `root-publishes-surface`                 |
| 6           | 6.8       | Example        | Testing Strategy, case `root-binds-nothing`                     |
| 6           | 6.9       | Universal      | Property 26                                                     |
| 6           | 6.10      | Example        | Testing Strategy, case `no-cast-past-port`                      |
| 6           | 6.11      | Universal      | Property 27                                                     |
| 7           | 7.1       | Universal      | Property 14                                                     |
| 7           | 7.2       | Universal      | Property 17                                                     |
| 7           | 7.3       | Example        | Testing Strategy, case `config-supplies-bound`                  |
| 7           | 7.4       | Example        | Testing Strategy, case `default-bound-is-10000`                 |
| 7           | 7.5       | Universal      | Property 28                                                     |
| 7           | 7.6       | Universal      | Property 28                                                     |
| 7           | 7.7       | Universal      | Property 21                                                     |
| 7           | 7.8       | Universal      | Property 29                                                     |
| 7           | 7.9       | Universal      | Property 29                                                     |
| 7           | 7.10      | Universal      | Property 29                                                     |
| 7           | 7.11      | Universal      | Property 29                                                     |
| 7           | 7.12      | Universal      | Property 29                                                     |
| 8           | 8.1       | Example        | Testing Strategy, case `credential-reference-is-json`           |
| 8           | 8.2       | Example        | Testing Strategy, case `credential-from-injected-source`        |
| 8           | 8.3       | Example        | Testing Strategy, case `literal-credential-is-type-error`       |
| 8           | 8.4       | Universal      | Property 30                                                     |
| 8           | 8.5       | Universal      | Property 31                                                     |
| 9           | 9.1       | Example        | Testing Strategy, case `port-declares-readiness`                |
| 9           | 9.2       | Universal      | Property 32                                                     |
| 9           | 9.3       | Universal      | Property 32                                                     |
| 9           | 9.4       | Universal      | Property 32                                                     |
| 9           | 9.5       | Universal      | Property 33                                                     |
| 9           | 9.6       | Universal      | Property 21                                                     |
| 10          | 10.1      | Example        | Testing Strategy, case `spec-014-requirement-10`                |
| 10          | 10.2      | Example        | Testing Strategy, case `no-nestjs-dependency`                   |
| 10          | 10.3      | Example        | Testing Strategy, case `no-external-runtime-dependency`         |
| 10          | 10.4      | Example        | Testing Strategy, case `no-dependency-also-peer`                |
| 11          | 11.1      | Example        | Testing Strategy, case `verify-green`                           |
| 11          | 11.2      | Example        | Testing Strategy, case `no-process-but-the-runner`              |
| 11          | 11.3      | Example        | Testing Strategy, case `clock-is-injected`                      |
| 11          | 11.4      | Universal      | Property 33                                                     |
| 11          | 11.5      | Example        | Testing Strategy, case `projection-admits-only-declared`        |
| 11          | 11.6      | Example        | Testing Strategy, case `credential-field-admits-only-reference` |

## Error Handling

Every error the package raises extends `IndexerError`, carries a stable `code` prefixed `STACKRA_INDEXER_`, and carries the identifiers its criterion names as public readonly fields. It follows the shape of `packages/os/container/src/errors/`. Two intermediate abstractions separate "the composition is wrong" (raised at declaration or Host construction, never retryable) from "this operation failed" (raised at call time).

### Error hierarchy

```mermaid
graph TD
    E[Error] --> IE["IndexerError (abstract)<br/>code: STACKRA_INDEXER_*"]
    IE --> CE["IndexerCompositionError (abstract)"]
    IE --> OE["IndexerOperationError (abstract)<br/>operation: string"]
    CE --> A["InvalidIndexNameError<br/>STACKRA_INDEXER_INVALID_INDEX_NAME"]
    CE --> B["MissingFieldDeclarationsError<br/>STACKRA_INDEXER_MISSING_FIELD_DECLARATIONS"]
    CE --> C["DuplicateIndexFieldNameError<br/>STACKRA_INDEXER_DUPLICATE_INDEX_FIELD_NAME"]
    CE --> D["DuplicateIndexNameError<br/>STACKRA_INDEXER_DUPLICATE_INDEX_NAME"]
    CE --> F["InvalidDriverConfigError<br/>STACKRA_INDEXER_INVALID_DRIVER_CONFIG"]
    CE --> G["CredentialUnavailableError<br/>STACKRA_INDEXER_CREDENTIAL_UNAVAILABLE"]
    OE --> H["UndeclaredClassError<br/>STACKRA_INDEXER_UNDECLARED_CLASS"]
    OE --> I["IndexNotFoundError<br/>STACKRA_INDEXER_INDEX_NOT_FOUND"]
    OE --> J["ShapeConflictError<br/>STACKRA_INDEXER_SHAPE_CONFLICT"]
    OE --> K["InvalidDocumentIdentityError<br/>STACKRA_INDEXER_INVALID_DOCUMENT_IDENTITY"]
    OE --> L["InvalidRebuildBatchSizeError<br/>STACKRA_INDEXER_INVALID_REBUILD_BATCH_SIZE"]
    OE --> M["DriverRefusalError<br/>STACKRA_INDEXER_DRIVER_REFUSAL"]
    M --> N["CapacityExceededError<br/>STACKRA_INDEXER_CAPACITY_EXCEEDED"]
```

```typescript
export abstract class IndexerError extends Error {
  abstract readonly code: `STACKRA_INDEXER_${string}`;
}
export abstract class IndexerCompositionError extends IndexerError {}
export abstract class IndexerOperationError extends IndexerError {
  abstract readonly operation: string;
}

export class ShapeConflictError extends IndexerOperationError {
  readonly code = "STACKRA_INDEXER_SHAPE_CONFLICT";
  readonly operation = "prepare";
  constructor(
    readonly indexName: string,
    readonly indexFieldName: string,
    readonly heldType: FieldType,
    readonly declaredType: FieldType,
  ) {
    super(
      `Index "${indexName}" holds field "${indexFieldName}" as ${heldType}; the declaration says ${declaredType}.`,
    );
  }
}

export class DriverRefusalError extends IndexerOperationError {
  readonly code: `STACKRA_INDEXER_${string}` = "STACKRA_INDEXER_DRIVER_REFUSAL";
  /** `reason` is already credential-redacted. */
  constructor(
    readonly operation: string,
    readonly reason: string,
  ) {
    super(`The selected Driver refused "${operation}": ${reason}`);
  }
}

export class CredentialUnavailableError extends IndexerCompositionError {
  readonly code = "STACKRA_INDEXER_CREDENTIAL_UNAVAILABLE";
  constructor(
    readonly reference: CredentialReference,
    readonly key: string,
  ) {
    super(`No value is held for credential "${reference.credential}", recorded by Key "${key}".`);
  }
}
```

| Failure                                                                   | Detection                                   | Response                                                       | Caller sees                                              | Retryable                                             |
| ------------------------------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------- |
| Blank Index Name at `@Indexed`                                            | decorator, at class evaluation              | throw                                                          | `InvalidIndexNameError` (class name)                     | No                                                    |
| Metadata without fields; duplicate Index Field Name; duplicate Index Name | `validateIndexedClasses`, Host construction | refuse construction                                            | the matching composition error                           | No                                                    |
| Operation on an undeclared class                                          | `requireMetadata`, before any Driver call   | throw                                                          | `UndeclaredClassError` (class, operation)                | No                                                    |
| Blank Document Identity in any position                                   | guard, before any Driver call               | throw; nothing written                                         | `InvalidDocumentIdentityError` (operation, position)     | No                                                    |
| Write to an absent Index                                                  | Driver, first statement                     | throw; nothing written                                         | `IndexNotFoundError` (Index Name)                        | After `prepare`                                       |
| Field Type conflict                                                       | `diffShape`, before any DDL                 | throw; shape unchanged                                         | `ShapeConflictError` (name, field, both types)           | No, needs a Rebuild into a new Index Name or a `drop` |
| One pair refused in a batch                                               | Driver, per pair (Postgres: savepoint)      | record refused outcome; continue                               | `WriteOutcome{status:"refused"}`                         | Caller's choice, per pair                             |
| Memory Driver full                                                        | `MemoryIndexer.write`                       | refused outcome, or `CapacityExceededError` for a single write | reason names the Maximum Document Count                  | After removals                                        |
| Driver throws on a non-batch operation                                    | guard                                       | wrap, redact                                                   | `DriverRefusalError` (operation, reason)                 | Caller's choice                                       |
| Rebuild group or commit refused                                           | service                                     | `session.abort()`, then throw                                  | `DriverRefusalError("rebuild", …)`; live Index unchanged | Yes, the whole Rebuild                                |
| Source returns more than `limit`                                          | service                                     | `abort`; throw                                                 | `DriverRefusalError("rebuild", …)`                       | No, a source defect                                   |
| Bad batch size / count / timeout                                          | `assertPositiveInteger`                     | throw before any effect                                        | the matching error naming the value                      | No                                                    |
| Readiness does not settle                                                 | guard, `IndexerClock.delay`                 | report not ready                                               | `{ ready: false, timeoutMs }`                            | Next probe                                            |
| Credential recorded but absent                                            | `verifyIndexerCredentials`, bootstrap       | refuse Host start                                              | `CredentialUnavailableError` (reference, Key)            | After a human sets the value                          |
| Sync effect refused, or no identity                                       | `IndexerSynchronisation.handle`             | record failure; `onDiagnostic` copy; never throw               | nothing at the call; failure via `drainFailures`         | By a later Rebuild                                    |

**Partial-failure ordering.** There is no distributed transaction. The Source Record store and the Index are separate, and the Index is always the one allowed to lag.

- **Batch write:** every identity is validated before the first Driver call, so a rejection writes nothing. After validation, each pair is independent: Postgres wraps each in a savepoint inside one transaction, and the Memory Driver applies pairs sequentially. Any prefix of applied pairs is exactly what the outcomes report.
- **Rebuild:** the steps run in this order: create the shadow, write groups to it, then commit (one atomic step), then drop the old. A crash before commit leaves the live Index as it was, plus an orphan shadow that the next `prepare` or `beginRebuild` removes. A crash after commit leaves the new Index live. Either way, the reconciliation is to run the Rebuild again.
- **Synchronisation:** the Source Record change has already committed when the event is handled (Assumption 10). A refused effect leaves the Index stale, and the Synchronisation Failure is the record from which an operator reconciles, by rewriting that Document or running a Rebuild.
- **Prepare:** conflict detection runs before any DDL, and additions and the catalog update share one transaction.

## Testing Strategy

All tests run under Vitest in the member's `test` task, with no process other than the runner (criterion 11.2). Property tests use `fast-check`, which is already in the catalog. Tests that are Driver-agnostic run against `MemoryIndexer` through `indexerConformanceCases`. Readiness and timeout tests use the Manual Clock. The Postgres Driver is unit-tested against a recording fake `SqlClient`, which asserts the statement text, the bindings and the transaction and savepoint structure. No test reads a credential or an environment variable.

### Property-based tests

| Property   | Generator / domain                                                                                               | Assertion                                                                                                              |
| ---------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 1          | generated classes with random methods/statics × valid Index Names                                                | descriptors, `name`, prototype chain and constructed instances equal an unmarked twin                                  |
| 2          | random Index Names × random Field Declaration lists                                                              | JSON round trip is deep-equal                                                                                          |
| 3          | random sets of property names, with/without `as`                                                                 | one declaration per property; `indexFieldName` rule holds                                                              |
| 4          | random class trees (depth ≤ 3, 1–4 siblings) marking random properties                                           | parent unchanged; child = parent ++ own; no sibling leakage                                                            |
| 5          | random declarations × records with random extra keys and `undefined` values; via service and via sync            | Document key set and values equal the recomputed projection                                                            |
| 6          | `{false, 0, -0, ""}` × every Field Type                                                                          | value written; `-0` normalised to `0`                                                                                  |
| 7          | blank-string grammar (empty, spaces, tabs, newlines, NBSP, U+2028) × every operation × random position           | named error; Driver spy recorded zero calls                                                                            |
| 8          | random registries seeded with 0–2 of each defect                                                                 | throws iff a defect is present; names every identifier                                                                 |
| 9, 10      | random held shapes × random declared shapes, with and without conflicts                                          | converged shape equals `H ∪ D`, and flags match; a conflict throws with all four fields and leaves the shape unchanged |
| 11         | classes without metadata × every service operation                                                               | `UndeclaredClassError`; zero Driver calls                                                                              |
| 12         | random unprepared names × random batches                                                                         | `IndexNotFoundError`; `describe` still `null`                                                                          |
| 13         | random `prepare`/`drop` sequences over a small name pool                                                         | `describe` non-null iff the last op was `prepare`                                                                      |
| 14, 15, 17 | random write/remove sequences over a small identity pool, against a `Map` model                                  | reads, `remove` returns, `count` and `identities` match the model                                                      |
| 16         | random batches with repeats × a refusal-injecting Driver wrapper refusing a random subset                        | length, positions, identities, reasons, and final state equal sequential application of the accepted pairs             |
| 18         | random live content × random source sets (with overlap, disjoint, empty)                                         | held set equals source ids; `recorded`/`removed` equal recomputation                                                   |
| 19         | random live content × a refusal injected at a random group or at commit × reads interleaved between groups       | pre-commit reads equal `L`; after refusal content equals `L`                                                           |
| 20         | random `b` × random source sizes via a counting `RecordSource`                                                   | every call has `limit = b`; call count equals `max(1, ceil(m/b))`                                                      |
| 21         | `0`, negatives, fractions, `NaN`, `±Infinity` × the three settings, plus positive integers as control            | named rejection before any effect; controls accepted                                                                   |
| 22         | random events of each kind over indexed classes                                                                  | held state after each event matches the kind                                                                           |
| 23, 24     | random event streams with injected refusals and missing identities × random drain points                         | one failure per unmet event, fields correct; drains partition the sequence                                             |
| 25         | events for unindexed and excluded classes                                                                        | zero Driver calls; zero failures                                                                                       |
| 26         | blocked on spec 013: random contributed Keys with recording Driver factories                                     | resolution under the Key uses that factory and configuration                                                           |
| 27         | a Driver wrapper throwing random `Error`s and random `IndexerError`s on each non-batch op                        | caller sees `DriverRefusalError(op, reason)` or the original `IndexerError`                                            |
| 28         | random `c ∈ [1, 20]` × random write streams                                                                      | never more than `c`; refusal names `c`; replacement at capacity; no eviction                                           |
| 29         | random operation sequences against `NullIndexer`                                                                 | every answer matches the null contract                                                                                 |
| 30         | random credential values (including values that appear in thrown Driver messages) × every error path             | the value never appears in `message`, in `JSON.stringify(error)` or in failure reasons                                 |
| 31         | blocked on spec 013: random Key Tables with random references × a `testCredentialSource` missing a random subset | throws iff a referenced value is missing or empty; names the reference and the Key                                     |
| 32         | a stub Driver readiness resolving (with/without condition) or rejecting                                          | the mapping holds                                                                                                      |
| 33         | random `t` × a never-settling Driver readiness × Manual Clock advances of `t - 1` and `t`                        | unsettled at `t - 1`; not ready naming `t` at `t`; no real timer used                                                  |

Properties 26 and 31 need `defineKeyed` and `resolveKeyTables`, so they are blocked with Requirement 6 and criterion 8.5 (Open Question 10). Every other property is testable against what the workspace publishes today.

### Example-level test cases

| Case                                     | Derived from     | Setup                                                                                                                                           | Expected                                                                                         |
| ---------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `empty-batch`                            | Requirement 3.7  | `writeMany(Article, [])` against a Driver spy                                                                                                   | `[]` returned; zero Driver calls; count unchanged                                                |
| `rebuild-from-empty-set`                 | Requirement 4.8  | Index holding 3 Documents; rebuild from a source returning no records                                                                           | count `0`; report `{ recorded: 0, removed: 3 }`                                                  |
| `synchronisation-without-indexer`        | Requirement 5.8  | compose `defineIndexerSynchronisation()` and `defineIndexerService()` with no `INDEXER`                                                         | Host construction fails; the error names `IndexerSynchronisation` in its dependency chain        |
| `one-keyed-definition`                   | Requirement 6.1  | read the `./core` exports for keyed definitions (blocked on 013)                                                                                | exactly one, token `"Indexer"`                                                                   |
| `port-declared-in-member`                | Requirement 6.2  | resolve the declaration file of `Indexer`                                                                                                       | under `packages/os/indexer/src/core/`                                                            |
| `port-named-for-capability`              | Requirement 6.3  | read the exported interface name                                                                                                                | `Indexer`                                                                                        |
| `key-table-holds-three-drivers`          | Requirement 6.4  | read `indexerKeyed.structure.keyed.entries` (blocked on 013)                                                                                    | Keys `memory`, `null`, `postgres`                                                                |
| `memory-is-default-key`                  | Requirement 6.5  | read `defaultKey` (blocked on 013)                                                                                                              | `"memory"`                                                                                       |
| `drivers-directory`                      | Requirement 6.6  | list `src/`                                                                                                                                     | `drivers/memory` and `drivers/null` exist                                                        |
| `root-publishes-surface`                 | Requirement 6.7  | import `src/index.ts`                                                                                                                           | `Indexer` type, `INDEXER`, published types, every error class present                            |
| `root-binds-nothing`                     | Requirement 6.8  | scan `src/index.ts`'s export list for any Provider Definition or keyed definition                                                               | none; `indexerKeyed` only at `./core`                                                            |
| `no-cast-past-port`                      | Requirement 6.10 | source scan of non-test `src/**` for `as any`, `as unknown as`, `@ts-ignore`, `@ts-expect-error`, plus `typecheck` over code typed as `Indexer` | zero matches; any property read not on `Indexer` fails `typecheck`, naming the file and property |
| `config-supplies-bound`                  | Requirement 7.3  | `maximumDocumentCount: 3`; write 4 distinct identities                                                                                          | 3 written; the 4th refused naming 3                                                              |
| `default-bound-is-10000`                 | Requirement 7.4  | construct with `{}`                                                                                                                             | effective bound 10 000                                                                           |
| `credential-reference-is-json`           | Requirement 8.1  | `credential("pg.url")`                                                                                                                          | deep-equals `{ credential: "pg.url" }` and round-trips JSON                                      |
| `credential-from-injected-source`        | Requirement 8.2  | Postgres Driver with `connection: credential("pg.url")`, a `testCredentialSource`, and a recording `SqlClientFactory`                           | `connect` receives the source's value; no `process.env` read                                     |
| `literal-credential-is-type-error`       | Requirement 8.3  | `.test-d.ts`: `connection: "postgres://…"`                                                                                                      | `@ts-expect-error` satisfied; the diagnostic names `connection`                                  |
| `port-declares-readiness`                | Requirement 9.1  | type-level: `Indexer["readiness"]`                                                                                                              | `() => Promise<Readiness>`                                                                       |
| `spec-014-requirement-10`                | Requirement 10.1 | the seven checks of 014's Requirement 10 table, reading "Indexer Package"                                                                       | each passes                                                                                      |
| `no-nestjs-dependency`                   | Requirement 10.2 | read the manifest's dependency maps                                                                                                             | no `@nestjs/` key                                                                                |
| `no-external-runtime-dependency`         | Requirement 10.3 | read `dependencies`                                                                                                                             | only `workspace:` entries                                                                        |
| `no-dependency-also-peer`                | Requirement 10.4 | intersect `dependencies` and `peerDependencies` keys                                                                                            | empty                                                                                            |
| `verify-green`                           | Requirement 11.1 | the repository's verify command                                                                                                                 | the member's `format:check`, `lint`, `typecheck`, `test`, `build` pass                           |
| `no-process-but-the-runner`              | Requirement 11.2 | run the member's `test` task with networking unavailable                                                                                        | completes green                                                                                  |
| `clock-is-injected`                      | Requirement 11.3 | read every Provider Definition's Injection List; scan `src/**` outside `system-clock.ts` for `Date.now`, `new Date()` and `setTimeout`          | `INDEXER_CLOCK` injected; zero matches                                                           |
| `projection-admits-only-declared`        | Requirement 11.5 | `.test-d.ts` reading an undeclared key from `ProjectedDocument<Article, "title">`                                                               | `@ts-expect-error` satisfied                                                                     |
| `credential-field-admits-only-reference` | Requirement 11.6 | `.test-d.ts` assigning a `string` and a `{ value: string }` to `PostgresIndexerConfig["connection"]`                                            | both are errors                                                                                  |

### Out of scope for automated testing

- **Criteria 6.1, 6.4, 6.5, 6.9 and 8.5 are testable only once spec 013 is implemented.** Their cases are written, but they are the final wave (Open Question 10).
- **Running the Driver Conformance Suite against a real Postgres.** The member's test task cannot start one (criterion 11.2), and an in-process Postgres needs a new catalog entry (Open Question 9). Until then, the Postgres Driver's correctness beyond statement shape rests on review.
- **Criterion 6.8 and 6.10 as repository gates.** The member-local cases above catch a regression in this member only (Open Question 2).

## Open Questions

| #   | Question                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Blocking?                                                                                                 | Assumed for now                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Resolved by                                                                                                   |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 1   | **ADR-0007 does not list `indexer`** (finding 20, Assumption 12). Creating `packages/os/indexer` needs an amendment.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | **Yes**, for the first task (scaffolding the member)                                                      | The design proceeds as if the amendment lands unchanged. `tasks.md` should gate task 1 on it.                                                                                                                                                                                                                                                                                                                                                                                                                        | `architecture-guardian`                                                                                       |
| 2   | **Criteria 6.8 and 6.10 name Workspace Quality Gates that do not exist.** No repository check refuses a root entry point that binds, or a cast past a Port Type.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | No                                                                                                        | Member-local tests `root-binds-nothing` and `no-cast-past-port` stand in. The gates should be a `validate-repository.mjs` rule over each `packages/os/*` root barrel, and an oxlint `typescript/no-explicit-any` plus `no-unsafe-type-assertion` over `packages/os/**/src` (non-test).                                                                                                                                                                                                                               | `release-operations` with `architecture-guardian`                                                             |
| 3   | **When a remote HTTP search-store Driver is added, is it a Connector over `HTTP_TRANSPORT` or a wrapped vendor SDK?** ADR-0053 Decision 3 (http owns the wire) and Decision 7 (wrap a sound vendor SDK) pull in opposite directions for clients with their own HTTP stack.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | No, not in scope                                                                                          | Prefer a Connector (spec 031) where the vendor client cannot take an injected transport. The Indexer Port is unaffected either way.                                                                                                                                                                                                                                                                                                                                                                                  | That Driver's own spec                                                                                        |
| 4   | **How does a credential value reach `CredentialSource` in production?** Encore `secret()` versus Infisical `/services/<name>`. `.agents/rules/secrets.md` forbids deciding speculatively.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | No, for this member. No shipped Key Entry records a reference                                             | Port only; `testCredentialSource` in tests. Should `CredentialReference` plus the source port move to `@stackra/contracts` so `connector` and `indexer` share one, given the connector's is symbol-branded and cannot be a Driver Configuration value?                                                                                                                                                                                                                                                               | First consumer's spec; `architecture-guardian` for the contracts question                                     |
| 5   | **Should the Postgres Driver's DDL be the consuming service's migrations instead of runtime DDL?** ADR-0006 says each service owns its schema, and runtime `CREATE TABLE` needs a DDL-capable role.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | No                                                                                                        | Runtime DDL, in a dedicated `schema`, through the raw-SQL escape hatch. An `emitMigration(shape)` helper could replace it without changing the Port.                                                                                                                                                                                                                                                                                                                                                                 | `architecture-guardian` against ADR-0006; the `orm` member's spec                                             |
| 6   | **The rebuild/live-write race.** A live write dual-written into the shadow can be overwritten by a rebuild page read before it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | No                                                                                                        | Accepted and documented. Mitigation, if needed: the shadow keeps a per-identity "written live after begin" set and skips older rebuild pairs for those identities.                                                                                                                                                                                                                                                                                                                                                   | Repository owner, on first report                                                                             |
| 7   | **Is 10 000 the right default Maximum Document Count, and 5 000 ms the right Readiness Timeout?**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | No                                                                                                        | Yes, both, because criteria 7.4 and 9.5 require a default and name no number.                                                                                                                                                                                                                                                                                                                                                                                                                                        | Repository owner                                                                                              |
| 8   | **Criteria 2.6 and 7.8 conflict under the Null Driver**: it holds no Index, so 2.6 would reject every write 7.8 says it accepts.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | No                                                                                                        | 7.8 wins for the Null Driver. 2.6 and the Driver Conformance Suite apply to Drivers that hold Documents, matching the Glossary's exclusion of the Null Driver from the suite. `requirements.md` could say so in 2.6.                                                                                                                                                                                                                                                                                                 | `spec-new` revision, if the owner wants the text to carry it                                                  |
| 9   | **Running the conformance suite against real Postgres without a process.** `@electric-sql/pglite` (in-process WASM Postgres with a `pg_trgm` extension; version not verified) would satisfy criterion 11.2, but it is a new catalog entry.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | No                                                                                                        | The Postgres Driver is tested against a recording fake `SqlClient` only.                                                                                                                                                                                                                                                                                                                                                                                                                                             | `dependency-steward`, per `.agents/rules/versions.md`                                                         |
| 10  | **`defineKeyed`, `defineDriver`, `contributeKeys` and `resolveKeyTables` do not exist** (spec 013 unimplemented).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | **Yes**, for `indexer-keyed.ts` and `verify-credentials.ts` only (Requirement 6's keyed criteria and 8.5) | Everything else ships first, with Drivers defined through `defineFactory`. When 013 lands, they switch to `defineDriver` and the two blocked files are written. If 013's Key Entry shape changes, only those files move.                                                                                                                                                                                                                                                                                             | Spec 013's implementation                                                                                     |
| 11  | **Does the Synchronisation Failure Log need a bound?** Criterion 5.5 requires every failure recorded since the last drain, so a bound would drop failures, but an undrained log grows without limit.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | No                                                                                                        | Unbounded. `onDiagnostic` offers a push channel for composers who never drain.                                                                                                                                                                                                                                                                                                                                                                                                                                       | Repository owner                                                                                              |
| 12  | **ADR-0038's reference table does not name `indexer`, and a second document records that table as wrong in both directions.** The ADR's Context table (`apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md:14-22`) enumerates fourteen reference packages across three groups and `indexer` is in none of them, although the reference tree has an `indexer` with a `drivers/` directory. Independently, `apps/academorix/docs/src/plans/os-package-roadmap.mdx:196-218` records the ADR's eight "manager + loader" packages as miscrediting `encryption`, `pubsub` and `session` with a manager none of them has, and as omitting six that do extend the base (`http`, `realtime`, `rate-limit`, `webhook`, `filesystem`, `redis`); the roadmap states at `:313-318` that amending the ADR is not its own to do. Two documents therefore disagree about the same table, and neither owns fixing it. | No                                                                                                        | The design works from the reference tree rather than from the ADR's table, exactly as the roadmap instructs. It assumes `indexer` is a further instance of the one shape the ADR decided about, and asserts nothing about the table's membership. Recording the disagreement here is what stops the next spec re-deriving it from scratch, which is what this design would otherwise have had to do.                                                                                                                 | `docs-governance`, to amend the ADR's table or to record the roadmap's correction as the canonical membership |
| 13  | **`requirements.md` cites criteria 6.12 and 6.13, and Requirement 6 records eleven criteria, so neither exists.** Both citations are in the Introduction (`requirements.md:156` — "criterion 6.12 gates it", for backend-neutrality; `:156` and `:162` — "criterion 6.13 is what keeps that reversible", for the no-call-site-change guarantee). This design does not edit `requirements.md`, so the defect is reported rather than fixed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | No                                                                                                        | The design reads the two citations as the criteria that actually carry those claims: **6.10** for the backend-neutrality gate (a published operation reading a property the Port Type does not declare) and **6.9** for the Key Contribution mechanism. The coverage table binds 6.10 to the `no-cast-past-port` case and 6.9 to Property 26 on that reading. If the owner intends two further criteria instead, Requirement 6 gains 6.12 and 6.13 and this design gains two coverage rows — and nothing else moves. | `spec-new` revision, at the owner's direction                                                                 |

## Self-check

- [x] `requirements.md` read in full, including Discovery and Assumptions 1–15; all 11 requirements and 93 criteria accounted for
- [x] every criterion appears exactly once in the coverage table (verified by script against `requirements.md`)
- [x] every universal criterion is bound to a Property; every example criterion to a named test case
- [x] every Property is universally quantified over a named domain and falsifiable
- [x] every Property carries `**Validates: Requirements …**` with numeric references only
- [x] Property numbering contiguous from 1 to 33
- [x] no Glossary term used before definition; no term contradicts `requirements.md`
- [x] every diagram is Mermaid
- [x] interfaces are real TypeScript; pseudocode is reserved for the guard, the Drivers' bodies and the decorator
- [x] research findings are inline; no separate research file was created
- [x] `requirements.md` not modified
