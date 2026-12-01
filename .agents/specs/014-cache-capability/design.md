# Design Document

## Overview

The Cache Package gives a caller one way to hold a Value under a Key for a bounded time, and one way to change where that Value is held without touching a call site. It is the first member built on the driver structure ADR-0038 decided, so its shape becomes the shape thirteen further members inherit — which is why this design names every file rather than describing a layout.

The design has six moving parts and one deliberately thin one:

1. **A Port Type, `Cache`** — eleven asynchronous operations, declared in this package.
2. **Two Drivers** — `MemoryCache` (bounded, LRU) and `NullCache` (holds nothing).
3. **Two decorators applied around whichever Driver answers** — `withPrefix` and `withSingleFlight`. These exist so that thirteen further members do not each reimplement Key prefixing and compute-on-miss de-duplication.
4. **A Keyed Provider Definition** binding `CACHE` to a Key Table of those two Drivers.
5. **A Tagged Cache View** — a Tag Namespace is a computed Key Prefix, so it reuses part 3 rather than reimplementing the surface.
6. **Two inert decorators and two interceptors** — `@Cacheable` and `@CacheEvict` record metadata; spec 006's interception applies it.

The thin part is the Cache Surface itself: it is the Port Type, not a facade class. The reference shipped a 23-operation `CacheService` wrapping an 11-operation `ICacheStore`, and `requirements.md` Assumption 6 cuts the eight aliases. What remains does not need a wrapper — a caller resolves `CACHE` and calls it.

### Research summary

`requirements.md`'s `## Discovery` established what exists and what the reference does; this section records what the design is built out of, and what discovery did not reach.

**The definition verbs, read at `packages/os/container/src/definition/`.** `defineFactory<T, const TInject>(token: Token<T>, options: FactoryOptions<T, TInject>)` takes `inject?`, `scope?`, `useFactory: (...args: unknown[]) => T` and `dispose?: (value: T) => void`. `defineClass` and `defineValue` sit beside it. `Scope` comes from `@stackra/contracts` with `DEFAULT`, `TRANSIENT`, `REQUEST`. This is enough to define both Drivers today.

**`defineKeyed` and a module verb do not exist.** No `src/keyed/`, no `src/module/` in the container. Confirmed by `find`. Requirement 6 is the only requirement that depends on them, which is why the folder structure below marks exactly one file as blocked.

**The error base class shape, read at `packages/os/container/src/errors/invalid-scope.error.ts`.** A concrete error extends a package-level abstract error, declares `readonly code = "STACKRA_<PACKAGE>_<REASON>"`, carries the offending value as a public readonly field, and builds a message naming both the value and what was expected. This design copies that shape exactly rather than inventing a second one.

**`@stackra/testing` already ships the clock this spec needs.** `createTestClock(start?: Date): TestClock` at `packages/os/testing/src/core/create-test-clock.ts`, with `now(): Date`, `advance(ms)` and `set(instant)`. Criterion 11.3 is therefore satisfied by an existing member rather than by a fixture written here. `TestClock` structurally satisfies the narrower `Clock` port this design declares, so a test passes `createTestClock()` where production passes `systemClock`.

**There is no production `Clock` port anywhere in the repository.** `packages/os/contracts/src/` has `container`, `di`, `diagnostics`, `discovery`, `lifecycle` and `token` — no time subject. The only occurrence of the word is a TSDoc example in `token.class.ts:39` which reads `defineToken<Clock>("Clock")`. This is Open Question 1, and it is not cosmetic: Token Identity is the description **string**, so two packages each declaring `defineToken<Clock>("Clock")` resolve to one binding by accident rather than by decision.

**Prior art the design follows and where it stops.** The single-flight decorator is the standard answer to cache stampede (Go's `singleflight`, Python's `aiocache` lock). The LRU structure is the textbook `Map` + recency list. Neither is novel and neither needs a dependency: JavaScript's `Map` preserves insertion order, so `map.keys().next().value` is the oldest key and `delete`-then-`set` promotes to newest — an LRU in two operations with no auxiliary list.

**Where discovery stopped short.** `requirements.md`'s Discovery did not establish whether the two decorators belong to this package or to a shared one, because it had not yet asked how prefixing composes with a Driver. This design answers it — they are this package's, and Open Question 2 records that the answer should be revisited when the second driver package needs them.

### Applicable standards

| Standard                                                                                                                                                                                                                                                                    | What it governs here                                                                                                              | Check                                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md`                                                                                                                                                                                                   | Driver resolution is a keyed binding, not a base class; Amendment 1 names the Port Type for the capability                        | Spec 013's `driver-vocabulary.mjs`, scope `port`                                                  |
| `.agents/specs/013-keyed-provider-resolution/`                                                                                                                                                                                                                              | `defineKeyed`, the Key Table, the word `drivers`                                                                                  | Spec 013's own gates                                                                              |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`                                                                                                                                                                                                                 | The `platform` archetype: `core/` plus ecosystem entry points; no empty directories                                               | `manifest.json` `archetype` field; `scaffold.mjs`                                                 |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`                                                                                                                                                                                                                   | Decision 5 — the root export binds nothing                                                                                        | Criterion 6.8; no check exists today — Open Question 3                                            |
| `apps/academorix/docs/src/adr/0035-contract-packages.md`                                                                                                                                                                                                                               | The Port Type belongs to the package that owns it                                                                                 | Review; criterion 6.3                                                                             |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                                                                                                                                                                                                                             | `__tests__/` inside the folder holding the code under test                                                                        | `validate-repository.mjs`                                                                         |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                                                                                                                                                                                                                          | The `exports` map and its subpaths                                                                                                | `package-steward` review                                                                          |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`                                                                                                                                                                                                               | One exported symbol per file; the kind suffix                                                                                     | `STRUCT_MULTIPLE_EXPORTS`, `STRUCT_FILENAME_MISMATCH` — **scoped to three members, not this one** |
| `.agents/rules/versions.md`                                                                                                                                                                                                                                                 | Catalog references, never a literal version                                                                                       | `validate-repository.mjs`                                                                         |
| `.agents/rules/task-vocabulary.md`                                                                                                                                                                                                                                          | The seven task names                                                                                                              | Turborepo scheduling                                                                              |
| `.agents/rules/workspace-layout.md` · ADR-0024                                                                                                                                                                                                                              | A `packages/os/*` member is admitted by "would a _different product_ need this verbatim?" — a product or brand literal answers no | Criterion 10.7; no check exists today — Open Question 3                                           |
| Two rows say a check does not exist. Both are raised in Open Question 3 rather than left as review obligations, because this member is the template thirteen more copy — a rule enforced only by a reviewer's memory is a rule that holds for three members and then stops. |

## Architecture

```mermaid
graph TD
    CA["Consumer Author<br/>resolve(CACHE)"] --> KB["Keyed binding<br/>CACHE"]
    KB -->|"key: memory<br/>(default)"| SF1["withSingleFlight"]
    KB -->|"key: null"| SF2["withSingleFlight"]
    SF1 --> PX1["withPrefix"]
    SF2 --> PX2["withPrefix"]
    PX1 --> MEM["MemoryCache<br/>bounded, LRU"]
    PX2 --> NUL["NullCache"]
    MEM --> CLK["Clock"]
    subgraph "src/core — the port, the guards, the decorators"
      SF1
      SF2
      PX1
      PX2
      CLK
    end
    subgraph "src/drivers"
      MEM
      NUL
    end
```

The ordering of the two decorators is a decision, not an accident. **`withSingleFlight` sits outside `withPrefix`**, so de-duplication is keyed on the Key the Consumer Author supplied rather than on the prefixed Key. Two Cache Instances with different Key Prefixes therefore de-duplicate independently, which is what criterion 9.3's isolation requires — the reverse order would let one Instance's in-flight computation satisfy the other's request.

### Expiry, and why it is read at read time

```mermaid
sequenceDiagram
    participant C as Consumer Author
    participant M as MemoryCache
    participant K as Clock
    C->>M: set("k", v, ttl=60)
    M->>K: now()
    K-->>M: T
    M->>M: record Entry{value: v, expiresAt: T+60s}, mark MRU
    Note over M: … 61 seconds of wall clock, or one clock.advance(61_000) …
    C->>M: get("k")
    M->>K: now()
    K-->>M: T+61s
    M->>M: expiresAt < now → delete the Entry
    M-->>C: {hit: false}
```

Nothing sweeps. An Entry occupies storage until it is read, replaced, evicted by the Maximum Entry Count, or the Cache Instance is emptied. This is the reference's behaviour and it is kept deliberately: a sweeping timer is a handle that must be disposed, and a `setInterval` in a library is how a process fails to exit. The cost is that an expired Entry the caller never reads again is held until eviction reclaims it — which is why Requirement 7's bound exists and why criterion 2.5 requires the read that observes expiry to release.

## Components

### 1. `Cache` — the Port Type

**Placement:** `src/core/cache.interface.ts`. In this package, not in `@stackra/contracts`, per ADR-0035 and criterion 6.3. Named for the capability, per ADR-0038 Amendment 1 and criterion 6.4 — not `ICacheStore`, not `CacheDriver`.

```typescript
/**
 * The capability: hold a Value under a Key for a bounded time.
 *
 * @remarks
 * Every operation is asynchronous so that a Driver backed by a process
 * satisfies the same contract as one backed by memory. The Memory Driver
 * resolves already-settled promises; it does not await anything internally,
 * which is what makes criteria 4.3 and 4.6 hold for it.
 */
export interface Cache {
  /** Read one Key. @throws {InvalidKeyError} When the Key is blank. */
  get<T>(key: string): Promise<ReadResult<T>>;

  /** Read a Key List, one Read Result per position. @throws {InvalidKeyError} */
  getMany<T>(keys: readonly string[]): Promise<readonly ReadResult<T>[]>;

  /** Report whether an unexpired Entry is held. @throws {InvalidKeyError} */
  has(key: string): Promise<boolean>;

  /** Record an Entry. @throws {InvalidKeyError} @throws {InvalidTimeToLiveError} */
  set<T>(key: string, value: T, ttlSeconds?: number): Promise<void>;

  /** Record one Entry per pair. @throws {InvalidKeyError} @throws {InvalidTimeToLiveError} */
  setMany<T>(entries: Iterable<readonly [string, T]>, ttlSeconds?: number): Promise<void>;

  /** Store only where no unexpired Entry is held. Reports whether it stored. */
  add<T>(key: string, value: T, ttlSeconds?: number): Promise<boolean>;

  /** Return the held Value, or invoke `compute` once and store its result. */
  remember<T>(
    key: string,
    ttlSeconds: number | undefined,
    compute: () => T | Promise<T>,
  ): Promise<T>;

  /** Add `by` to the number held. @throws {NonNumericCounterError} */
  increment(key: string, by?: number): Promise<number>;

  /** Re-date an unexpired Entry. Reports whether one was extended. */
  touch(key: string, ttlSeconds: number): Promise<boolean>;

  /** Remove one Key. Reports whether an Entry was removed. */
  delete(key: string): Promise<boolean>;

  /** Remove every Entry this Cache Instance holds. */
  clear(): Promise<void>;
}
```

**`decrement` is absent.** Criterion 4.8 requires a negative `by` to apply and return the result, which makes `decrement(k, n)` exactly `increment(k, -n)`. Assumption 6 cut the reference's aliases; adding one back here would be the same defect with a different name.

### 2. `ReadResult` — the hit told apart from the stored absence

**Placement:** `src/core/read-result.type.ts`. This resolves `requirements.md` Assumption 4.

```typescript
/**
 * What a read reports: whether an Entry was held, and the Value where one was.
 *
 * @remarks
 * A discriminated union rather than `T | undefined`, because criteria 1.2 and
 * 1.3 require a stored `undefined` and an absent Entry to be different answers.
 * The reference returned `Promise<T | undefined>` for both, which is why its
 * `remember()` re-invokes a Compute Function returning `undefined` forever.
 */
export type ReadResult<T> = { readonly hit: true; readonly value: T } | { readonly hit: false };
```

Criterion 11.6's type-level assertion is `@ts-expect-error` on `result.value` where `result.hit` has not been narrowed — the union has no `value` on its miss arm, so reading it is a compile error rather than `undefined` at run time.

**Why not `T | typeof MISS` with a unique symbol.** A sentinel is one value rather than an object per read, so it allocates less. Rejected because it does not narrow: `if (r !== MISS)` narrows only when `T` excludes the symbol, which a generic `T` cannot promise. The union narrows on `r.hit` for every `T`, including `unknown`.

### 3. `Clock` — the injected instant

**Placement:** `src/core/clock.interface.ts`, with `systemClock` in `src/core/system-clock.ts` and the token in `src/core/cache.token.ts`.

```typescript
/** The source of the current instant. Injected so a test controls expiry. */
export interface Clock {
  now(): Date;
}
```

Narrower than `@stackra/testing`'s `TestClock`, and satisfied by it structurally — a test passes `createTestClock()` with no adapter. `systemClock` is `{ now: () => new Date() }`, bound as a value provider.

### 4. `MemoryCache` — the bounded Driver

**Placement:** `src/drivers/memory/`. The directory is named `drivers`, per criterion 6.6 and spec 013 criterion 7.5.

The LRU needs no auxiliary structure. A JavaScript `Map` preserves insertion order, so:

```
promote(key):                      # criteria 7.3, 7.4
    entry ← entries.get(key)
    entries.delete(key)            # drop from its current position
    entries.set(key, entry)        # re-insert as the newest

evictIfFull():                     # criterion 7.2
    while entries.size ≥ maximumEntryCount:
        oldest ← first key yielded by entries.keys()
        entries.delete(oldest)

set(key, value, ttlSeconds):
    assertKey(key); assertTimeToLive(ttlSeconds)
    if entries.has(key):           # criterion 7.5 — replacement evicts nothing
        entries.delete(key)
    else:
        evictIfFull()
    entries.set(key, { value, expiresAt: expiryFrom(clock.now(), ttlSeconds) })
```

**Every operation body above contains no `await`.** That is the mechanism behind criteria 4.3 and 4.6: `add` reads and writes within one synchronous block, so a second `add` for the same Key cannot interleave between the check and the store. The method is `async` because the port is; the critical section is not. The reference's `add()` awaited `has()` before awaiting `set()`, which is exactly where the second caller interleaves — and its own TSDoc offered that method as an invoice-processing lock.

**The Maximum Entry Count default is 1000.** The reference offers no precedent — it has no ceiling at all, which is defect 1. 1000 chosen because it is large enough that a cache doing its job rarely evicts, small enough that 1000 held Values is a bounded cost a composer can reason about, and a round number a reader recognises as a default rather than as a measurement. Criterion 7.7 requires a default to exist and names no number; this is that number and Open Question 4 is where a composer disputes it.

### 5. `NullCache` — the Driver that holds nothing

**Placement:** `src/drivers/null/null-cache.ts`. Every criterion of Requirement 8 is one line.

Criterion 8.3 is the one worth stating: a Conditional Write through the Null Driver reports that the Value **was** stored. A null cache means "caching is off", and a guard written as `if (await cache.add(lockKey, true, 60))` must therefore run its guarded work rather than skip it. Reporting `false` would make disabling the cache silently disable the work the guard protects.

### 6. `withPrefix` and `withSingleFlight` — the shared decorators

**Placement:** `src/core/with-prefix.ts` and `src/core/with-single-flight.ts`. In `core/` rather than in `drivers/`, because they wrap whichever Driver answered and belong to none of them.

`withPrefix(inner, prefix)` prepends the Key Prefix on the way in and reports Keys without it on the way out — criteria 9.1 and 9.2. Applied once by the keyed factory, so a Driver Author writes no prefix handling.

`withSingleFlight(inner)` holds a `Map<string, Promise<unknown>>` of in-flight `remember` computations. A second request for a Key already in flight awaits the same promise — criterion 3.4. The entry is deleted in a `finally`, so criterion 3.12's propagation leaves no poisoned entry.

### 7. The Keyed Provider Definition — **the one blocked file**

**Placement:** `src/core/cache-core.module.ts`.

```typescript
// BLOCKED: defineKeyed and the module verb do not exist yet (spec 013).
export const cacheKeyed = defineKeyed(CACHE, {
  keys: {
    memory: { driver: memoryCache, config: { maximumEntryCount: 1_000 } },
    null: { driver: nullCache },
  },
  defaultKey: "memory",
});
```

Every other file in this design compiles against what `@stackra/container` publishes today. This one does not, and Open Question 5 records how the task plan orders around it.

### 8. `TaggedCacheView` — a Tag Namespace is a computed Key Prefix

**Placement:** `src/tags/`. A sibling of `core/` and `drivers/`, because a Tag Set is neither the capability's own vocabulary nor an implementation of it.

The insight that collapses the reference's 25-method `TaggedCache` into one wrapper: **a Tag Namespace is a Key Prefix that is computed rather than configured.** Requirement 9's `withPrefix` already prepends a string and strips it on the way out; tags need the same operation with the string derived per call.

```typescript
/** A Tag Set's identity, derived from the Tag Versions its Tags currently hold. */
export interface TagNamespace {
  /** The digest prepended to each Key. Criterion 12.5. */
  readonly digest: string;
  /** The Tag Versions the digest was derived from, for the staleness check. */
  readonly versions: readonly string[];
}

/** Scope a Cache Instance by a Tag Set. */
export function taggedView(inner: Cache, tags: readonly string[]): TaggedCache;

/** Everything the Cache Surface publishes, plus one verb. */
export interface TaggedCache extends Cache {
  /** Invalidate every Entry recorded under this view's Tags. Criteria 12.3, 12.8. */
  invalidate(): Promise<void>;
}
```

Three defects are closed by construction rather than by care:

**The digest is `SHA-256`, hex, untruncated** — criterion 12.5. Available from `node:crypto` and from `crypto.subtle`; the design uses a small synchronous FNV-1a **only** where no digest is available, and Open Question 7 records that choice because it reintroduces a collision risk the criterion forbids. The reference's 32-bit hash truncated to eight hex characters reaches even odds of collision around 65 000 namespaces, and a collision either invalidates an unrelated Tag or resurrects Entries a rotation had already made unreachable.

**The namespace is re-derived on every operation, never cached on the view** — criterion 12.6. The reference cached it in `namespaceCache` on first use, so a rotation performed by another process or another view object was invisible and the view kept serving the old Entries. Re-deriving costs one bulk read of the Tag Version Keys, which is one `getMany` rather than N reads.

**Invalidation removes rather than orphans where it can** — criterion 12.8. `Cache` gains no enumeration operation; instead the Memory Driver publishes an optional `keys()` and `taggedView` uses it when present. A Driver without it falls back to Requirement 7's bound. The reference orphaned unconditionally and documented that as acceptable, which against an unbounded store is an unbounded leak.

**One verb, not two.** `invalidate()` replaces the reference's `TagSet.flush()` (delete the Tag ids) and `TaggedCache.flush()` (rotate them) — two methods with one name and inverted semantics, in one file pair.

### 9. `withRevalidation` — the age lives on the Entry

**Placement:** `src/core/with-revalidation.ts`, beside the other two decorators.

```typescript
/** Criterion 13.6 — the Fresh Window is a field, not a parallel meta Key. */
export interface CacheEntry<T = unknown> {
  readonly value: T;
  readonly expiresAt: Date | null;
  /** The instant this Entry leaves its Fresh Window. `null` where it has none. */
  readonly freshUntil: Date | null;
}
```

```
revalidating(key, freshSeconds, staleSeconds, compute, onFailure):
    assertWindows(freshSeconds, staleSeconds)     # criterion 13.8
    result ← inner.get(key)                       # criterion 13.9 — one read, not two
    if not result.hit:
        value ← await compute()                   # criterion 13.3
        inner.set(key, value, staleSeconds, freshSeconds)
        return value
    if clock.now() < entry.freshUntil:
        return result.value                       # criterion 13.1 — no Revalidation
    if key not in inFlight:                       # criterion 13.7
        inFlight[key] ← compute()
            .then(v => inner.set(key, v, staleSeconds, freshSeconds))
            .catch(onFailure)                     # criterion 13.5 — reported, not swallowed
            .finally(() => delete inFlight[key])
    return result.value                           # criterion 13.2 — stale served now
```

Two defects closed. **One read, not two** — criterion 13.9. The reference issued `many([key, metaKey])` and could observe the Value present with its timestamp evicted, or the reverse; both degraded to a synchronous recompute, so the parallel record bought two reads and two writes per operation and no correctness. **A failing Revalidation is reported** — criterion 13.5. The reference's empty `catch` made a permanently failing source indistinguishable from a working one until the Value expired.

### 10. `@Cacheable` and `@CacheEvict` — inert declarations, applied by interception

**Placement:** `src/decorators/`, with the interceptors in `src/interception/`.

This is the component whose architecture differs most from the reference, and the difference is the whole point.

```mermaid
graph LR
    D["@Cacheable(options)"] -->|"defineMetadata"| M["Cache Metadata<br/>on the class"]
    M -->|"read at Host construction"| I["cacheInterceptor<br/>defineInterceptor"]
    I -->|"wraps the resolved instance"| R["the Cached Method"]
    I --> C["CACHE<br/>resolved as a dependency"]
```

**The decorator records metadata and returns.** It reaches no container, holds no reference, and modifies no behaviour — criteria 14.1 and 14.2. `@stackra/metadata` publishes `defineMetadata` and `getMetadata` and is already built, so this half is implementable today.

**The behaviour is an interceptor**, created with spec 006's `defineInterceptor` and attached to the composition. It resolves `CACHE` as an ordinary dependency, which is exactly the capability ADR-0038 records the reference faking three separate ways: `CacheStoreLoader`'s discovery scan, `logger`'s `container-discovery.adapter.ts`, and `setCacheableContainer`'s module-level `let containerRef`.

Four defects close at once:

| Reference                                                                                                         | Here                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `let containerRef` at module scope, shared by every Host in the process                                           | no container reference at the decoration site at all — criteria 14.1, 14.2                                               |
| falls through uncached when the container is absent or `get()` throws                                             | the interceptor's dependency is declared, so an unresolvable `CACHE` fails Host construction — criterion 14.6            |
| `buildKey` uses `JSON.stringify(args)` with a `catch` falling back to `String(a)`, colliding on `[object Object]` | an argument list with no Serializable Representation and no Key Derivation fails Host construction — criteria 14.5, 14.7 |
| `@CacheEvict` swallows every eviction failure                                                                     | reported through the Invalidation Failure Handler — criterion 14.10                                                      |

Criterion 14.7 is the one that changes a developer's day: the reference discovered an unserialisable argument at the first call, as a silent key collision. Here the Host refuses to start and names the method.

### 11. Feature registration — two spellings, one Key Entry

**Placement:** `src/core/cache-module.ts`, beside the keyed definition it contributes to.

```typescript
export interface CacheModule extends ModuleDefinition {
  /** Declare Cache Instances for the importing module. Returns inert data. Criteria 15.1, 15.2. */
  forFeature(name: string, instances: KeyTableOptions): ModuleDefinition;
}
export const cacheModule: CacheModule;
```

**The Nest-shaped form**, recorded among a module's `imports`:

```typescript
export const identityModule = defineModule({
  name: "identity",
  imports: [
    cacheModule.forFeature("identity", {
      session: {
        driver: redisCache,
        config: { url: "redis://sessions:6379", prefix: "identity:session:" },
      },
      permissions: {
        driver: memoryCache,
        config: { maximumEntryCount: 500, prefix: "identity:perm:" },
      },
    }),
  ],
  providers: [IdentityService],
});
```

**The precise form**, recorded among a module's `providers`:

```typescript
export const identityModule = defineModule({
  name: "identity",
  imports: [cacheModule],
  providers: [
    contributeKeys(cacheKeyed, {
      session: {
        driver: redisCache,
        config: { url: "redis://sessions:6379", prefix: "identity:session:" },
      },
      permissions: {
        driver: memoryCache,
        config: { maximumEntryCount: 500, prefix: "identity:perm:" },
      },
    }),
    IdentityService,
  ],
});
```

`forFeature` is implemented **as** the second form — nothing else:

```typescript
forFeature(name, instances) {
  return defineModule({
    name: `cache:${name}`,
    imports: [cacheModule],
    providers: [contributeKeys(cacheKeyed, instances)],
  });
}
```

That is what makes criterion 15.5's equality hold by construction rather than by two implementations agreeing.

**What the two spellings actually cost, and where it lands.** The difference is where the declaration sits, and spec 013 criteria 5.3, 5.5 and 5.6 read the contributing module's _name_ out of that position:

| Spelling                                             | Module reported when a Key is overridden or collides   |
| ---------------------------------------------------- | ------------------------------------------------------ |
| `contributeKeys` in `providers`                      | `identity` — the service that wanted the instance      |
| `cacheModule.forFeature("identity", …)` in `imports` | `cache:identity` — the module `forFeature` synthesised |

The synthesised name carries the supplied string, so a reader can still trace it; but it is a second name that can disagree with the enclosing module's, and nothing makes them agree. `requirements.md` Assumption 16 records the exception; Open Question 10 records what would close it.

**The trap criterion 15.6 exists for.** A service that registers `session` and `permissions` and then injects `CACHE` with no key gets the **Default Key** — `memory`, the Cache Package's own — not one of its own two. This is the single most likely misreading of the Nest shape, because `forFeature` in TypeORM and `registerQueue` in BullMQ both make the registered thing the one you then inject. Here the Keyed Token is one token with N keys, so the key must be named at the injection site.

**Criterion 15.8 is why a contributed instance reuses the whole chain.** `withSingleFlight`, `withPrefix`, `withRevalidation` and `taggedView` wrap whichever Driver a Key Entry selected, and nothing in them reads where that Key Entry was declared. The reference could not offer this: `manager.extend` registered a driver **type** globally, so a per-service instance with its own prefix was not expressible and every consumer shared the manager's stores.

## Folder structure

```text
packages/os/cache/
├── src/
│   ├── core/
│   │   ├── cache.interface.ts                 Cache — the Port Type
│   │   ├── read-result.type.ts                ReadResult<T>
│   │   ├── cache-entry.interface.ts           { value, expiresAt } — shared by Drivers
│   │   ├── clock.interface.ts                 Clock
│   │   ├── system-clock.ts                    the production Clock
│   │   ├── cache.token.ts                     CACHE
│   │   ├── clock.token.ts                     CLOCK
│   │   ├── assert-key.ts                      criteria 1.8, 5.6
│   │   ├── assert-time-to-live.ts             criterion 2.6
│   │   ├── expiry-from.ts                     criteria 2.1, 2.2
│   │   ├── with-prefix.ts                     criteria 9.1, 9.2
│   │   ├── with-single-flight.ts              criterion 3.4
│   │   ├── with-revalidation.ts               Requirement 13
│   │   ├── assert-windows.ts                  criterion 13.8
│   │   ├── cache-core.module.ts               ← BLOCKED on defineKeyed
│   │   ├── index.ts                           ./core subpath — exports the module too
│   │   └── __tests__/
│   │       ├── with-prefix.test.ts
│   │       ├── with-single-flight.test.ts
│   │       ├── assert-key.test.ts
│   │       ├── assert-time-to-live.test.ts
│   │       └── read-result.test-d.ts          criterion 11.6, vitest typecheck mode
│   ├── drivers/
│   │   ├── memory/
│   │   │   ├── memory-cache.ts
│   │   │   ├── memory-cache-config.interface.ts
│   │   │   ├── define-memory-cache.ts          the Provider Definition
│   │   │   ├── index.ts
│   │   │   └── __tests__/
│   │   │       ├── memory-cache.test.ts
│   │   │       └── memory-cache-lru.test.ts
│   │   └── null/
│   │       ├── null-cache.ts
│   │       ├── define-null-cache.ts
│   │       ├── index.ts
│   │       └── __tests__/null-cache.test.ts
│   ├── errors/
│   │   ├── cache.error.ts                     abstract base
│   │   ├── invalid-key.error.ts
│   │   ├── invalid-time-to-live.error.ts
│   │   ├── non-numeric-counter.error.ts
│   │   ├── invalid-driver-config.error.ts
│   │   ├── index.ts
│   │   └── __tests__/cache-errors.test.ts
│   ├── tags/
│   │   ├── tag-namespace.interface.ts         TagNamespace
│   │   ├── derive-tag-namespace.ts            criteria 12.5, 12.6 — SHA-256, re-derived
│   │   ├── tagged-view.ts                     criteria 12.1, 12.2, 12.3, 12.4
│   │   ├── invalidate-tags.ts                 criteria 12.7, 12.8, 12.9
│   │   ├── assert-tag-set.ts                  criteria 12.10, 12.11
│   │   ├── index.ts
│   │   └── __tests__/
│   │       ├── derive-tag-namespace.test.ts
│   │       ├── tagged-view.test.ts
│   │       └── invalidate-tags.test.ts
│   ├── decorators/
│   │   ├── cacheable.ts                       criteria 14.1, 14.2
│   │   ├── cache-evict.ts                     criteria 14.1, 14.2
│   │   ├── cache-metadata-key.ts
│   │   ├── eviction-metadata-key.ts
│   │   ├── read-cache-metadata.ts
│   │   ├── derive-method-key.ts               criteria 14.5, 14.7
│   │   ├── index.ts
│   │   └── __tests__/
│   ├── interception/
│   │   ├── cache-interceptor.ts               ← BLOCKED on defineInterceptor (spec 006)
│   │   ├── evict-interceptor.ts               ← BLOCKED on defineInterceptor (spec 006)
│   │   ├── index.ts
│   │   └── __tests__/
│   ├── index.ts                               "." — types, token, errors. Binds nothing.
│   └── __tests__/
│       ├── conformance.test.ts                Requirement 10
│       └── surface.test.ts                    criteria 6.7, 6.8
├── AGENTS.md                                  records the word `drivers` and the cut operations
├── README.md · CHANGELOG.md · LICENSE
├── manifest.json · package.json · turbo.jsonc · tsconfig.json
├── tsdown.config.ts · vitest.config.ts
```

**`src/index.ts` re-exports a subset of `core`, not all of it.** The scaffolded template's comment says the root "re-exports `core` only", and its generated body re-exports everything core has. Criterion 6.8 forbids the root publishing a binding, and `cacheKeyed` is a binding — so the root exports the Port Type, `ReadResult`, `CACHE`, `Clock`, `CLOCK` and the errors, and **not** `cacheKeyed`. A composer reaches the module at `@stackra/cache/core`, where the choice is visible in their own manifest. This is a template finding, recorded in Open Question 6.

## Data model

```typescript
/** One Key's record inside a Driver. Never crosses the package boundary. */
export interface CacheEntry<T = unknown> {
  readonly value: T;
  /** `null` where the Entry carries no Expiry Instant — criterion 2.2. */
  readonly expiresAt: Date | null;
  /** The instant this Entry leaves its Fresh Window; `null` where it has none — criterion 13.6. */
  readonly freshUntil: Date | null;
}

/** The Memory Driver's Driver Configuration. */
export interface MemoryCacheConfig {
  /** Criterion 7.1. Defaults to 1000 where the Key Entry records none — criterion 7.7. */
  readonly maximumEntryCount?: number;
  /** Criterion 9.4. Prepended to each Key — criteria 9.1, 9.2. */
  readonly prefix?: string;
}
```

| Field                                 | Meaning                                | Mutable after write                                              |
| ------------------------------------- | -------------------------------------- | ---------------------------------------------------------------- |
| `CacheEntry.value`                    | The Value the Consumer Author stored   | No — a replacement records a new Entry                           |
| `CacheEntry.expiresAt`                | The Expiry Instant, or `null` for none | No — `touch` records a new Entry (criterion 2.9 keeps the Value) |
| `CacheEntry.freshUntil`               | The end of the Fresh Window, or `null` | No — a Revalidation records a new Entry (criterion 13.4)         |
| `MemoryCacheConfig.maximumEntryCount` | The bound of Requirement 7             | No — read once at Driver construction                            |
| `MemoryCacheConfig.prefix`            | The Key Prefix                         | No — read once at Driver construction                            |

`expiresAt` is `Date | null` rather than `Date | undefined` because the Key Entry's `config` must have a Serializable Representation under spec 013, and `undefined` has none in JSON.

## Error handling

```mermaid
graph TD
    CE["CacheError (abstract)"] --> IK["InvalidKeyError<br/>STACKRA_CACHE_INVALID_KEY"]
    CE --> IT["InvalidTimeToLiveError<br/>STACKRA_CACHE_INVALID_TTL"]
    CE --> NC["NonNumericCounterError<br/>STACKRA_CACHE_NON_NUMERIC_COUNTER"]
    CE --> IC["InvalidDriverConfigError<br/>STACKRA_CACHE_INVALID_DRIVER_CONFIG"]
    CE --> IG["InvalidTagSetError<br/>STACKRA_CACHE_INVALID_TAG_SET"]
    CE --> IW["InvalidWindowsError<br/>STACKRA_CACHE_INVALID_WINDOWS"]
    CE --> UM["UncacheableMethodError<br/>STACKRA_CACHE_UNCACHEABLE_METHOD"]
```

| Failure                                             | Detected                                    | Response                                                                                      | Caller sees                                          | Retries                              |
| --------------------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------ |
| Blank Key                                           | `assertKey`, before any read or write       | Throw                                                                                         | `InvalidKeyError` naming the operation               | No — a blank Key is a program defect |
| Blank Key in a Key List                             | `assertKey` over the list, before any read  | Throw naming the **position** (criterion 5.6)                                                 | `InvalidKeyError` with `position`                    | No                                   |
| Time To Live zero, negative or non-finite           | `assertTimeToLive`, before the write        | Throw                                                                                         | `InvalidTimeToLiveError` naming the value            | No                                   |
| Increment of a non-numeric Entry                    | `MemoryCache.increment`, after the read     | Throw; the held Entry is unchanged                                                            | `NonNumericCounterError` naming the Key              | No                                   |
| `maximumEntryCount` not a positive integer          | Driver construction                         | Throw                                                                                         | `InvalidDriverConfigError` naming the value          | No — Host construction fails         |
| `prefix` not a string                               | Driver construction                         | Throw                                                                                         | `InvalidDriverConfigError` naming the Key            | No                                   |
| Compute Function raises                             | `remember`, awaiting `compute()`            | Store nothing; delete the in-flight entry; rethrow                                            | The raised error, unwrapped                          | Caller's choice                      |
| Configured Key names no Key Entry                   | Host construction                           | Spec 013's diagnostic, naming the Key and the Key List                                        | Spec 013's error                                     | No                                   |
| Empty Tag Set, or a blank Tag                       | `assertTagSet`, before any read             | Throw naming the operation or the Tag's position                                              | `InvalidTagSetError`                                 | No                                   |
| Fresh Window not shorter than Stale Window          | `assertWindows`, before any read            | Throw naming both durations                                                                   | `InvalidWindowsError`                                | No                                   |
| A Revalidation's Compute Function raises            | `withRevalidation`, in the background chain | Invoke the Revalidation Failure Handler; leave the Entry readable until its Stale Window ends | nothing — the request already returned a stale Value | Next request past the Fresh Window   |
| Cache Metadata names an unbound Keyed Token         | Host construction, reading the metadata     | Refuse construction naming the Token and the class                                            | `UncacheableMethodError`                             | No                                   |
| Unserialisable argument list with no Key Derivation | Host construction                           | Refuse construction naming the method                                                         | `UncacheableMethodError`                             | No                                   |
| A method-level eviction raises                      | the evict interceptor                       | Invoke the Invalidation Failure Handler                                                       | the method's own return value, unaffected            | Caller's choice                      |

**Partial-failure ordering.** Two orderings matter, each chosen so any prefix leaves a reconcilable state.

- **`setMany`**: every Key and every Time To Live is validated **before** the first Entry is recorded. A rejection therefore records nothing, so the caller never sees a half-applied batch.
- **`remember` on a raising Compute Function**: the in-flight map entry is deleted in a `finally`, and the Entry is recorded only after `compute()` settles successfully. The two orderings together mean a raised error leaves neither a stored Entry nor a promise that a later request would await forever.

## Correctness properties

Property 1: A held Value returns unchanged, and an absent Key reports a miss
For every Key, every Value including `undefined`, and every Time To Live, a read issued before the Entry's Expiry Instant returns a Read Result reporting a hit whose Value is reference-equal to the Value stored; and a read of a Key no Entry was recorded for returns a Read Result reporting a miss.
**Validates: Requirements 1.1, 1.2, 1.3**

Property 2: Existence agrees with readability
For every Key and every sequence of operations, the boolean `has` reports equals the `hit` field of the Read Result a read of that same Key returns at that same instant.
**Validates: Requirements 1.4**

Property 3: A removal reports exactly what it removed
For every Key, a removal reports `true` if and only if the Cache Instance held an unexpired Entry for that Key immediately before the removal, and reports a miss for that Key immediately after.
**Validates: Requirements 1.5, 1.6**

Property 4: Emptying leaves no readable Entry
For every set of Keys recorded in one Cache Instance, a read of each of those Keys after that Cache Instance is emptied returns a Read Result reporting a miss.
**Validates: Requirements 1.7**

Property 5: Key validation is total across the surface
For every operation of the Cache Surface that takes a Key, and for every Key that is empty or consists only of whitespace, the operation raises `InvalidKeyError` and records no Entry; and where the operation takes a Key List, the raised error names the zero-based position of the first such Key in that Key List.
**Validates: Requirements 1.8, 5.6**

Property 6: The Expiry Instant is a function of the Write Instant and the Time To Live
For every Write Instant reported by the injected Clock and every Time To Live of N seconds, the recorded Entry's Expiry Instant equals that Write Instant advanced by N seconds; and where no Time To Live was supplied, the recorded Entry's Expiry Instant is `null`.
**Validates: Requirements 2.1, 2.2**

Property 7: Readability follows the Expiry Instant and nothing else
For every Entry and every instant the injected Clock reports, a read of that Entry's Key reports a hit exactly when the Entry's Expiry Instant is `null` or lies at or after that instant.
**Validates: Requirements 2.3, 2.4**

Property 8: A read that observes expiry releases the Entry
For every Entry whose Expiry Instant has passed, the read that first reports a miss for that Entry's Key leaves the Cache Instance holding one fewer Entry than it held immediately before that read.
**Validates: Requirements 2.5**

Property 9: A Time To Live outside the admitted domain is refused
For every value that is zero, negative, `NaN`, or an infinity, an operation supplied that value as a Time To Live raises `InvalidTimeToLiveError` naming that value and records no Entry.
**Validates: Requirements 2.6**

Property 10: An extension re-dates an Entry without re-valuing it
For every Key, an extension reports `true` exactly when an unexpired Entry was held for that Key; where it reports `true` the Entry's Expiry Instant equals the extension instant advanced by the supplied Time To Live and a subsequent read reports a hit whose Value is reference-equal to the Value held before the extension; and where it reports `false` no Entry is recorded.
**Validates: Requirements 2.7, 2.8, 2.9**

Property 11: A Compute Function runs exactly on misses
For every sequence of compute-on-miss requests for one Key, the number of Compute Function invocations equals the number of those requests that observed a miss, counting a sequence de-duplicated under Property 13 as one; every invocation's returned Value, including `undefined`, is recorded as an Entry; and every request returns the Value that was recorded.
**Validates: Requirements 3.1, 3.2, 3.5**

Property 12: A raising Compute Function leaves nothing behind
For every Compute Function that raises, the compute-on-miss request propagates the raised error unwrapped, the Cache Instance holds no Entry for that Key afterwards, and a later compute-on-miss request for that Key invokes a Compute Function again.
**Validates: Requirements 3.3**

Property 13: Concurrent compute-on-miss requests for one Key share one computation
For every set of two or more compute-on-miss requests for one Key issued against one Cache Instance before the first request's Compute Function settles, exactly one Compute Function is invoked and every request in the set returns a Value reference-equal to that invocation's result.
**Validates: Requirements 3.4**

Property 14: A Conditional Write is decided by the Entry held at the instant it runs
For every Key, a Conditional Write reports that the Value was stored exactly when no unexpired Entry was held for that Key immediately before it ran; where it reports that no Value was stored, the Value and Expiry Instant held for that Key are unchanged.
**Validates: Requirements 4.1, 4.2**

Property 15: Concurrent Conditional Writes elect exactly one
For every set of two or more Conditional Writes for one Key issued against one Cache Instance with no intervening removal or expiry, exactly one reports that the Value was stored, and the Value subsequently held is the one that write supplied.
**Validates: Requirements 4.3**

Property 16: Counters accumulate over their history
For every Key and every sequence of increments by finite amounts, the value each increment returns equals the sum of the amounts applied since the Key last held no Entry, and the Entry subsequently held carries that same number.
**Validates: Requirements 4.4, 4.5, 4.8**

Property 17: Concurrent increments lose no update
For every pair of increments of one Key issued against one Cache Instance before either settles, the two returned values differ by the second increment's amount, and the Entry subsequently held carries the sum of both amounts.
**Validates: Requirements 4.6**

Property 18: A counter refuses a target it cannot add to
For every Key holding an Entry whose Value is not a finite number, an increment of that Key raises `NonNumericCounterError` naming that Key and leaves the held Entry unchanged.
**Validates: Requirements 4.7**

Property 19: A bulk read is positional and faithful
For every Key List, the returned sequence has the same length as the Key List and its element at each position is the Read Result a single read of the Key at that position would return at that instant, including where one Key occupies more than one position.
**Validates: Requirements 5.1, 5.2, 5.3**

Property 20: A bulk write is per-pair
For every set of Key and Value pairs and every Time To Live, a bulk write records one Entry per pair such that a subsequent read of each Key returns a hit whose Value is reference-equal to that pair's Value and whose Expiry Instant equals the write instant advanced by that Time To Live.
**Validates: Requirements 5.5**

Property 21: The root entry point binds nothing
For every symbol the Cache Package's `"."` entry point exports, that symbol is a type, a Token, an error class or a plain value, and none of them is a Provider Definition or a module declaration; where one is, the Workspace Quality Gate reports a failure naming that symbol.
**Validates: Requirements 6.8**

Property 22: A contributed Key Entry answers for its Key
For every module contributing a Key Entry for the Cache Package's Keyed Token, a Keyed Resolution Request naming that Key returns an instance produced by that Key Entry's Driver rather than by any Key Entry the Cache Package's own Key Table records.
**Validates: Requirements 6.9**

Property 23: The Memory Driver's held count never exceeds its bound
For every sequence of operations applied to one Memory Driver configured with a Maximum Entry Count of N, the number of Entries held after each operation is at most N; a write to a Key already held leaves that number unchanged; and the number is zero after the Cache Instance is emptied.
**Validates: Requirements 7.2, 7.5, 7.8**

Property 24: Eviction removes the least recently used Entry
For every sequence of reads and writes against a full Memory Driver, the Entry removed to make room for a new Key is the one whose Key was least recently read with a hit or written, and no other Entry is removed.
**Validates: Requirements 7.2, 7.3, 7.4**

Property 25: A Driver Configuration outside its admitted domain is refused at construction
For every Maximum Entry Count that is not an integer greater than zero, and for every Key Prefix that is not a string, constructing the Memory Driver with that Driver Configuration raises `InvalidDriverConfigError` naming the offending value, and produces no Cache Instance.
**Validates: Requirements 7.6, 9.5**

Property 26: The Null Driver holds nothing and refuses nothing
For every sequence of operations applied to the Null Driver: every write is accepted and no Entry is held; every read reports a miss; every Conditional Write reports that the Value was stored; every increment returns the amount it was given; every compute-on-miss request invokes its Compute Function exactly once and returns that Compute Function's result; and every removal reports that no Entry was removed.
**Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5, 8.6**

Property 27: A Key Prefix is applied and removed symmetrically
For every Key Prefix and every Key, the Key the wrapped Driver receives is the concatenation of that Key Prefix and that Key, and every Key the Cache Surface reports to a Consumer Author is free of that Key Prefix — so that a store followed by a read of the same Key returns a hit for every Key Prefix.
**Validates: Requirements 9.1, 9.2**

Property 28: Different Key Prefixes partition one Driver
For every pair of Cache Instances sharing one Driver and recording different Key Prefixes, and for every Key, a read issued to one Instance for a Key only the other Instance recorded an Entry for reports a miss.
**Validates: Requirements 9.3**

Property 29: Member non-conformance is reported by the gate
For every dependency the Cache Package's manifest records with a literal version string, and for every module within the Cache Package recording a product name, a brand name or a project identifier, the Workspace Quality Gate reports a failure naming that dependency or that module.
**Validates: Requirements 10.6, 10.7**

Property 30: Expiry is decided by the injected Clock alone
For every Entry and every advance of the injected Clock past that Entry's Expiry Instant, a read of that Entry's Key reports a miss without the reading test suspending on wall-clock time.
**Validates: Requirements 11.3**

Property 31: A Tagged Cache View round-trips within an unchanged Tag Namespace
For every Tag Set, every Key and every Value, a store through a Tagged Cache View followed by a read of that Key through a view over the same Tag Set returns a hit carrying a Value equal to the Value stored, for as long as no Tag in that Tag Set is invalidated; and the Key the wrapped Cache Instance receives is composed of that view's Tag Namespace and the supplied Key.
**Validates: Requirements 12.1, 12.2**

Property 32: Invalidating a Tag partitions the Entries exactly
For every set of Tagged Cache Views over overlapping Tag Sets and every Key recorded through each, invalidating one Tag causes a read through every view whose Tag Set records that Tag to report a miss, and a read through every view whose Tag Set records no invalidated Tag to report a hit for each of its unexpired Keys.
**Validates: Requirements 12.3, 12.4**

Property 33: A Tag Namespace is injective in its Tag Versions
For every pair of Tag Version sequences that are not equal, the derived Tag Namespaces are not equal.
**Validates: Requirements 12.5**

Property 34: A Tagged Cache View observes a Tag Version change made elsewhere
For every Tag Version change applied to a Cache Instance by any writer, the next operation issued through any Tagged Cache View over a Tag Set recording that Tag derives its Tag Namespace from the changed Tag Version.
**Validates: Requirements 12.6**

Property 35: A missing Tag Version fails toward invalidation
For every Tag whose Tag Version the Cache Instance no longer holds, the next operation records a new Tag Version for that Tag and a read of every Key recorded under a Tag Namespace the previous Tag Version contributed to reports a miss.
**Validates: Requirements 12.7, 12.9**

Property 36: Invalidation reclaims what it makes unreachable, where the Driver permits
For every Driver that reports the Keys it holds and every Tag Set recorded through a Tagged Cache View over it, invalidating a Tag of that Tag Set leaves the Driver holding no Entry whose Key carries a Tag Namespace the invalidated Tag's previous Tag Version contributed to.
**Validates: Requirements 12.8**

Property 37: A Tag Set outside the admitted domain is refused
For every Tag Set recording no Tag, and for every Tag that is empty or consists only of whitespace, the operation raises `InvalidTagSetError` and records no Entry; where a Tag is blank the raised error names that Tag's zero-based position in the Tag Set.
**Validates: Requirements 12.10, 12.11**

Property 38: A revalidating request serves according to which window the Entry occupies
For every Entry, every Fresh Window, every Stale Window and every instant the injected Clock reports, a revalidating request returns the held Value and starts no Revalidation while the instant precedes the Entry's Fresh Window end; returns the held Value and starts exactly one Revalidation while the instant lies between that end and the Stale Window's end; and invokes the Compute Function and returns its Value otherwise.
**Validates: Requirements 13.1, 13.2, 13.3**

Property 39: A completed Revalidation re-dates from its own completion
For every Revalidation whose Compute Function returns, the Entry subsequently held carries that returned Value and a Fresh Window end computed from the instant that Revalidation returned rather than from the instant the request was issued.
**Validates: Requirements 13.4, 13.6**

Property 40: A failing Revalidation is reported and costs no readability
For every Revalidation whose Compute Function raises, the Revalidation Failure Handler is invoked exactly once with that error, the requesting caller receives the held Value, and reads of that Key continue to report a hit until that Entry's Stale Window ends.
**Validates: Requirements 13.5**

Property 41: Concurrent revalidating requests start one Revalidation and read once each
For every set of revalidating requests for one Key issued against one Cache Instance before the first Revalidation settles, exactly one Revalidation is started and every request in the set returns the held Value; and each request issues exactly one read of the requested Key.
**Validates: Requirements 13.7, 13.9**

Property 42: Windows outside the admitted domain are refused
For every pair of durations where the Fresh Window is not shorter than the Stale Window, a revalidating request supplied that pair raises `InvalidWindowsError` naming both durations and records no Entry.
**Validates: Requirements 13.8**

Property 43: Marking a method changes nothing but metadata
For every class and every method marked as cached or as evicting, invoking that method on an instance constructed without the Interception Surface produces the same result and the same side effects as invoking the unmarked method; and the recorded metadata is composed only of values with a Serializable Representation and references to named functions.
**Validates: Requirements 14.1, 14.2**

Property 44: An intercepted Cached Method computes exactly on misses
For every Cached Method and every sequence of invocations, the number of times the underlying method body runs equals the number of invocations whose derived Key the Cache Surface held no Entry for; and every invocation returns the Value recorded under that derived Key.
**Validates: Requirements 14.3, 14.4**

Property 45: A derived Key is injective in the argument list
For every pair of argument lists that are not equal and for which a Serializable Representation exists, the derived Keys are not equal.
**Validates: Requirements 14.5**

Property 46: A marking that cannot work refuses to start
For every Cached Method whose Cache Metadata names a Keyed Token the composition records no Key Entry for, and for every Cached Method whose argument list has no Serializable Representation and whose Cache Metadata records no Key Derivation, Host construction reports a failure naming that Keyed Token or that method, and produces no Host.
**Validates: Requirements 14.6, 14.7**

Property 47: Eviction runs on the stated side of the invocation and reports its failures
For every method carrying Eviction Metadata, each named Key is removed after that method returns, or before it is invoked where the Eviction Metadata records that ordering; and where a removal raises, the Invalidation Failure Handler is invoked exactly once with that error while the method's own return value reaches the caller unchanged.
**Validates: Requirements 14.8, 14.9, 14.10**

Property 48: A Feature Registration is inert data
For every set of Cache Instance Declarations, the value the feature-registration operation returns is composed only of values with a Serializable Representation and references to Provider Definitions, and constructing it registers nothing, resolves nothing and mutates no Key Table.
**Validates: Requirements 15.1, 15.2**

Property 49: Both spellings declare the same instance
For every set of Cache Instance Declarations, the Key Entries the Host records from a Feature Registration among a module's imports are equal to the Key Entries it records from a Key Contribution of the same declarations among that module's providers, and a Keyed Resolution Request originating from that module resolves each declared Key to that declaration's Driver under either spelling.
**Validates: Requirements 15.3, 15.4, 15.5**

Property 50: An unkeyed request from a registering module still selects the Default Key
For every module recording a Feature Registration, a Keyed Resolution Request originating from that module and supplying no Key resolves to the Driver the Default Key names, and not to a Driver any of that Feature Registration's Cache Instance Declarations names.
**Validates: Requirements 15.6**

Property 51: Two Cache Instances over one Driver are separate stores
For every pair of Cache Instance Declarations naming one Driver with Driver Configurations recording different Key Prefixes, and for every Key, a read issued to one of the two Cache Instances for a Key only the other recorded an Entry for reports a miss.
**Validates: Requirements 15.7**

Property 52: A declared Cache Instance carries the full chain
For every Cache Instance a Feature Registration or a Key Contribution declares, and for every operation of the Cache Surface, that Cache Instance applies its Key Prefix, computes its Expiry Instants and derives its Tag Namespaces identically to a Cache Instance the Cache Package's own Key Table records with the same Driver Configuration; and a Feature Registration recording no Cache Instance Declaration raises naming the supplied name.
**Validates: Requirements 15.8, 15.9**

### Requirement coverage

| Requirement | Criterion | Classification | Covered by                                            |
| ----------- | --------- | -------------- | ----------------------------------------------------- |
| 1           | 1.1       | Universal      | Property 1                                            |
| 1           | 1.2       | Universal      | Property 1                                            |
| 1           | 1.3       | Universal      | Property 1                                            |
| 1           | 1.4       | Universal      | Property 2                                            |
| 1           | 1.5       | Universal      | Property 3                                            |
| 1           | 1.6       | Universal      | Property 3                                            |
| 1           | 1.7       | Universal      | Property 4                                            |
| 1           | 1.8       | Universal      | Property 5                                            |
| 2           | 2.1       | Universal      | Property 6                                            |
| 2           | 2.2       | Universal      | Property 6                                            |
| 2           | 2.3       | Universal      | Property 7                                            |
| 2           | 2.4       | Universal      | Property 7                                            |
| 2           | 2.5       | Universal      | Property 8                                            |
| 2           | 2.6       | Universal      | Property 9                                            |
| 2           | 2.7       | Universal      | Property 10                                           |
| 2           | 2.8       | Universal      | Property 10                                           |
| 2           | 2.9       | Universal      | Property 10                                           |
| 3           | 3.1       | Universal      | Property 11                                           |
| 3           | 3.2       | Universal      | Property 11                                           |
| 3           | 3.3       | Universal      | Property 12                                           |
| 3           | 3.4       | Universal      | Property 13                                           |
| 3           | 3.5       | Universal      | Property 11                                           |
| 4           | 4.1       | Universal      | Property 14                                           |
| 4           | 4.2       | Universal      | Property 14                                           |
| 4           | 4.3       | Universal      | Property 15                                           |
| 4           | 4.4       | Universal      | Property 16                                           |
| 4           | 4.5       | Universal      | Property 16                                           |
| 4           | 4.6       | Universal      | Property 17                                           |
| 4           | 4.7       | Universal      | Property 18                                           |
| 4           | 4.8       | Universal      | Property 16                                           |
| 5           | 5.1       | Universal      | Property 19                                           |
| 5           | 5.2       | Universal      | Property 19                                           |
| 5           | 5.3       | Universal      | Property 19                                           |
| 5           | 5.4       | Example        | Testing Strategy, case `empty-key-list`               |
| 5           | 5.5       | Universal      | Property 20                                           |
| 5           | 5.6       | Universal      | Property 5                                            |
| 6           | 6.1       | Example        | Testing Strategy, case `one-keyed-definition`         |
| 6           | 6.2       | Example        | Testing Strategy, case `key-table-holds-both-drivers` |
| 6           | 6.3       | Example        | Testing Strategy, case `port-declared-in-member`      |
| 6           | 6.4       | Example        | Testing Strategy, case `port-named-for-capability`    |
| 6           | 6.5       | Example        | Testing Strategy, case `memory-is-default-key`        |
| 6           | 6.6       | Example        | Testing Strategy, case `drivers-directory`            |
| 6           | 6.7       | Example        | Testing Strategy, case `root-publishes-surface`       |
| 6           | 6.8       | Universal      | Property 21                                           |
| 6           | 6.9       | Universal      | Property 22                                           |
| 7           | 7.1       | Example        | Testing Strategy, case `config-supplies-bound`        |
| 7           | 7.2       | Universal      | Properties 23, 24                                     |
| 7           | 7.3       | Universal      | Property 24                                           |
| 7           | 7.4       | Universal      | Property 24                                           |
| 7           | 7.5       | Universal      | Property 23                                           |
| 7           | 7.6       | Universal      | Property 25                                           |
| 7           | 7.7       | Example        | Testing Strategy, case `default-bound-is-1000`        |
| 7           | 7.8       | Universal      | Property 23                                           |
| 8           | 8.1       | Universal      | Property 26                                           |
| 8           | 8.2       | Universal      | Property 26                                           |
| 8           | 8.3       | Universal      | Property 26                                           |
| 8           | 8.4       | Universal      | Property 26                                           |
| 8           | 8.5       | Universal      | Property 26                                           |
| 8           | 8.6       | Universal      | Property 26                                           |
| 9           | 9.1       | Universal      | Property 27                                           |
| 9           | 9.2       | Universal      | Property 27                                           |
| 9           | 9.3       | Universal      | Property 28                                           |
| 9           | 9.4       | Example        | Testing Strategy, case `prefix-from-driver-config`    |
| 9           | 9.5       | Universal      | Property 25                                           |
| 10          | 10.1      | Example        | Testing Strategy, case `task-names`                   |
| 10          | 10.2      | Example        | Testing Strategy, case `catalog-references`           |
| 10          | 10.3      | Example        | Testing Strategy, case `archetype-declared`           |
| 10          | 10.4      | Example        | Testing Strategy, case `tier-tag`                     |
| 10          | 10.5      | Example        | Testing Strategy, case `root-entry-point`             |
| 10          | 10.6      | Universal      | Property 29                                           |
| 10          | 10.7      | Universal      | Property 29                                           |
| 11          | 11.1      | Example        | Testing Strategy, case `verify-green`                 |
| 11          | 11.2      | Example        | Testing Strategy, case `clock-is-injected`            |
| 11          | 11.3      | Universal      | Property 30                                           |
| 11          | 11.4      | Example        | Testing Strategy, case `no-external-dependency`       |
| 11          | 11.5      | Example        | Testing Strategy, case `no-process-but-the-runner`    |
| 11          | 11.6      | Example        | Testing Strategy, case `miss-arm-has-no-value`        |
| 12          | 12.1      | Universal      | Property 31                                           |
| 12          | 12.2      | Universal      | Property 31                                           |
| 12          | 12.3      | Universal      | Property 32                                           |
| 12          | 12.4      | Universal      | Property 32                                           |
| 12          | 12.5      | Universal      | Property 33                                           |
| 12          | 12.6      | Universal      | Property 34                                           |
| 12          | 12.7      | Universal      | Property 35                                           |
| 12          | 12.8      | Universal      | Property 36                                           |
| 12          | 12.9      | Universal      | Property 35                                           |
| 12          | 12.10     | Universal      | Property 37                                           |
| 12          | 12.11     | Universal      | Property 37                                           |
| 13          | 13.1      | Universal      | Property 38                                           |
| 13          | 13.2      | Universal      | Property 38                                           |
| 13          | 13.3      | Universal      | Property 38                                           |
| 13          | 13.4      | Universal      | Property 39                                           |
| 13          | 13.5      | Universal      | Property 40                                           |
| 13          | 13.6      | Universal      | Property 39                                           |
| 13          | 13.7      | Universal      | Property 41                                           |
| 13          | 13.8      | Universal      | Property 42                                           |
| 13          | 13.9      | Universal      | Property 41                                           |
| 14          | 14.1      | Universal      | Property 43                                           |
| 14          | 14.2      | Universal      | Property 43                                           |
| 14          | 14.3      | Universal      | Property 44                                           |
| 14          | 14.4      | Universal      | Property 44                                           |
| 14          | 14.5      | Universal      | Property 45                                           |
| 14          | 14.6      | Universal      | Property 46                                           |
| 14          | 14.7      | Universal      | Property 46                                           |
| 14          | 14.8      | Universal      | Property 47                                           |
| 14          | 14.9      | Universal      | Property 47                                           |
| 14          | 14.10     | Universal      | Property 47                                           |
| 15          | 15.1      | Universal      | Property 48                                           |
| 15          | 15.2      | Universal      | Property 48                                           |
| 15          | 15.3      | Universal      | Property 49                                           |
| 15          | 15.4      | Universal      | Property 49                                           |
| 15          | 15.5      | Universal      | Property 49                                           |
| 15          | 15.6      | Universal      | Property 50                                           |
| 15          | 15.7      | Universal      | Property 51                                           |
| 15          | 15.8      | Universal      | Property 52                                           |
| 15          | 15.9      | Universal      | Property 52                                           |

116 criteria, 116 rows. 95 universal, 21 example.

## Testing strategy

### Property generators and assertions

| Property   | Generator                                                                                                                   | Assertion                                                                                                               |
| ---------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 1          | random Keys from a non-blank string grammar × Values from a `JsonValue`-plus-`undefined` grammar × optional Time To Live    | a read before the Expiry Instant reports a hit with a reference-equal Value; a read of an unrecorded Key reports a miss |
| 2          | random operation sequences, sampling `has` and `get` at the same clock instant                                              | the two answers agree at every sample point                                                                             |
| 3, 4       | random Key sets with random removals and one emptying                                                                       | removal return values equal prior-holding; after emptying every Key reports a miss                                      |
| 5          | the cross product of every surface operation × a blank-Key grammar (empty, spaces, tabs, newlines)                          | every operation raises `InvalidKeyError`; the Key-List operations name the first offending position                     |
| 6, 7, 30   | random Time To Live values × random `TestClock` advances straddling the Expiry Instant                                      | the recorded Expiry Instant equals write + N; readability flips exactly at the boundary; no test suspends               |
| 8          | random Entry sets, each read once after expiry                                                                              | the held count decreases by exactly one per expired read                                                                |
| 9          | `0`, negatives, `NaN`, `±Infinity`, and random finite positives as a control                                                | the first four raise naming the value; the control records                                                              |
| 10         | random Entries × random extension instants, including extensions of absent and expired Keys                                 | reported boolean matches prior-holding; the Value survives; the Expiry Instant re-dates                                 |
| 11, 12     | random miss/hit sequences × Compute Functions that return, return `undefined`, or raise                                     | invocation count equals miss count; a raise stores nothing and rethrows unwrapped                                       |
| 13         | N concurrent `remember` calls for one Key against a Compute Function held open by a deferred promise                        | exactly one invocation; every caller receives the same reference                                                        |
| 14, 15     | N concurrent `add` calls for one Key                                                                                        | exactly one reports stored; the held Value is that caller's                                                             |
| 16, 17, 18 | random increment sequences × starting states (absent, numeric, non-numeric) × concurrent pairs                              | returned values track the running sum; the non-numeric case raises and leaves the Entry                                 |
| 19, 20     | random Key Lists including duplicates and absent Keys × random pair sets                                                    | positional equality against single-read results; one Entry per pair                                                     |
| 23, 24     | random operation sequences against Maximum Entry Counts of 1, 2 and random N, with an independently modelled recency list   | held count ≤ N after every operation; the evicted Key equals the model's least recently used                            |
| 25         | non-integers, zero, negatives, non-strings                                                                                  | construction raises naming the value                                                                                    |
| 26         | the same operation-sequence generator used for Property 1, applied to the Null Driver                                       | the six invariants hold for every sequence                                                                              |
| 27, 28     | random Key Prefixes × random Keys × two Instances over one Driver                                                           | round-trip holds per Instance; cross-Instance reads miss                                                                |
| 31, 32     | random Tag Sets of 1–4 Tags over a pool of 8, with overlapping views × random Keys                                          | round-trip holds within an unchanged namespace; invalidating one Tag misses exactly the views recording it              |
| 33         | random Tag Version sequences, including pairs differing in one position and pairs that are permutations                     | distinct sequences yield distinct namespaces; no collision over 10⁵ generated pairs                                     |
| 34         | a Tag Version rotated by a second writer between two operations of one view                                                 | the view's second operation derives the changed namespace                                                               |
| 35         | random Tag Sets with the Tag Version Entry deleted out of band                                                              | a new Tag Version is recorded and every prior Key misses                                                                |
| 36         | random Tag Sets against a Driver publishing `keys()`                                                                        | no Key carrying the previous namespace remains held                                                                     |
| 37         | empty Tag Sets, and Tag Sets with a blank Tag at a random position                                                          | raises naming the position                                                                                              |
| 38, 39     | random Fresh/Stale pairs × `TestClock` advances landing in each of the three windows                                        | the served Value and the Revalidation count match the window; a completed Revalidation re-dates from its own completion |
| 40         | Compute Functions that raise on the Revalidation but not the first call                                                     | the handler fires once; reads keep hitting until the Stale Window ends                                                  |
| 41         | N concurrent revalidating requests against a deferred Compute Function                                                      | one Revalidation; one read per request                                                                                  |
| 42         | pairs where fresh ≥ stale, plus valid pairs as a control                                                                    | the first raise naming both; the control records                                                                        |
| 43         | random classes with marked and unmarked methods, invoked without interception                                               | marked and unmarked behave identically; the metadata is serialisable                                                    |
| 44, 45     | random argument lists × random invocation sequences against an instrumented method body                                     | body-run count equals miss count; distinct argument lists derive distinct Keys                                          |
| 46         | Cache Metadata naming an unbound Token, and methods taking a `BigInt`, a `Symbol` or a cyclic object with no Key Derivation | Host construction refuses naming the Token or the method                                                                |
| 47         | random Eviction Metadata × both orderings × removals that raise                                                             | Keys removed on the stated side; the handler fires once; the return value is unchanged                                  |
| 48         | random Cache Instance Declaration sets                                                                                      | the returned value serialises; no Key Table is mutated and nothing resolves during construction                         |
| 49         | the same declaration sets, built both ways                                                                                  | the two Key Entry sets are deeply equal, and resolution agrees Key by Key — the direct comparison Assumption 16 obliges |
| 50         | modules recording 1–4 Feature Registrations, then an unkeyed request                                                        | resolution lands on the Default Key every time                                                                          |
| 51         | pairs of declarations over one Driver with different prefixes × random Keys                                                 | cross-instance reads miss                                                                                               |
| 52         | declared instances vs Key-Table instances with identical Driver Configuration, run against the whole surface generator      | identical prefix, expiry and Tag Namespace behaviour; an empty declaration set raises naming the supplied name          |

Property 23's independently modelled recency list is the one that has to be right: asserting eviction against the implementation's own notion of recency would make the test agree with the code by construction. The model is a plain array maintained by the test.

Properties 21, 22, 29, 43 and 46 are not generated the same way. 21 and 29 are source-reading tests over the export list and the manifest; 43 is a behavioural comparison rather than a generated invariant; 22 needs `defineKeyed` and is blocked with Requirement 6; 44, 46 and 47 need `defineInterceptor` and are blocked with the interception half of Requirement 14. Property 43 — the inertness of the decoration — is **not** blocked, which is the point of separating the declaration from the interceptor: the half a Definition Author writes is testable before the half that applies it exists.

### Example-level test cases

| Case                           | Derived from | Setup                                                          | Expected                                                                          |
| ------------------------------ | ------------ | -------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `empty-key-list`               | 5.4          | request an empty Key List against an instrumented Driver       | an empty sequence returns; the Driver records no read                             |
| `one-keyed-definition`         | 6.1          | read the member's exported keyed definitions                   | exactly one, whose Keyed Token is `CACHE`                                         |
| `key-table-holds-both-drivers` | 6.2          | read the Key Table                                             | Keys `memory` and `null` are present                                              |
| `port-declared-in-member`      | 6.3          | resolve `Cache`'s declaration site                             | it is a file under `packages/os/cache/src`, not an import from another member     |
| `port-named-for-capability`    | 6.4          | read the Port Type's name                                      | it is `Cache`                                                                     |
| `memory-is-default-key`        | 6.5          | read the Default Key                                           | `"memory"`                                                                        |
| `drivers-directory`            | 6.6          | list the member's `src/`                                       | a directory named `drivers` holds both Drivers                                    |
| `root-publishes-surface`       | 6.7          | read `src/index.ts`'s export list                              | `Cache`, `ReadResult`, `CACHE`, `Clock`, `CLOCK` and each error class are present |
| `config-supplies-bound`        | 7.1          | construct with `{ maximumEntryCount: 3 }`, record four Keys    | three Entries held                                                                |
| `default-bound-is-1000`        | 7.7          | construct with no `maximumEntryCount`                          | the effective bound is 1000                                                       |
| `prefix-from-driver-config`    | 9.4          | construct with `{ prefix: "a:" }` over an instrumented Driver  | the Driver receives `a:k` for `k`                                                 |
| `task-names`                   | 10.1         | read `package.json` scripts                                    | the seven names are present                                                       |
| `catalog-references`           | 10.2         | read every dependency version                                  | each is `catalog:` or `catalog:<name>`                                            |
| `archetype-declared`           | 10.3         | read `manifest.json`                                           | `archetype` is `"platform"`                                                       |
| `tier-tag`                     | 10.4         | read `turbo.jsonc`                                             | `tags` contains `tier:lib`                                                        |
| `root-entry-point`             | 10.5         | read `package.json` exports                                    | `"."` resolves to the built root                                                  |
| `verify-green`                 | 11.1         | run the repository's verify command                            | the member's six tasks pass                                                       |
| `clock-is-injected`            | 11.2         | read the Memory Driver's Injection List                        | it names `CLOCK`; no module calls `Date.now()`                                    |
| `no-external-dependency`       | 11.4         | read the manifest                                              | `dependencies` is absent or empty                                                 |
| `no-process-but-the-runner`    | 11.5         | run the member's test task                                     | it completes with no server, container or database                                |
| `miss-arm-has-no-value`        | 11.6         | `.test-d.ts` reading `result.value` without narrowing on `hit` | `@ts-expect-error` is satisfied                                                   |

### Out of scope for automated testing

- **Criterion 6.9** needs a second module contributing a Key Entry, which needs `defineKeyed`. Blocked with Requirement 6.
- **Criterion 10.7's check does not exist.** No gate reads a `@stackra/*` module for a product literal today. Open Question 3.
- **Criterion 6.8's check does not exist** as a gate; the `root-publishes-surface` case reads the export list, which catches an added binding but is a member-local test rather than a repository gate. Open Question 3.

## Open questions

| #   | Question                                                                                                                                                                                                                                                                                                                          | Resolver                                                | Blocks                                                    | What the design assumes meanwhile                                                                                                                                                                                                                                                                                                                                                                   |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Where does `Clock` live, and who owns the Token Identity `"Clock"`?** Token Identity is the description string, so two packages each writing `defineToken<Clock>("Clock")` resolve to one binding — by accident, with no type relating the two declarations. `rate-limit`, `session`, `scheduler` and `queue` all need a clock. | `architecture-guardian`, against ADR-0035               | No                                                        | `Cache` declares `Clock` and `CLOCK` locally with identity `"Clock"`. If `contracts` later owns it, this package re-exports and no call site changes.                                                                                                                                                                                                                                               |
| 2   | **Do `withPrefix` and `withSingleFlight` belong to this package or to a shared one?** Thirteen further driver packages need prefixing; fewer need single-flight.                                                                                                                                                                  | `package-steward`, when the second driver package lands | No                                                        | Both live in `src/core/`. Revisit at the second member rather than generalising from one.                                                                                                                                                                                                                                                                                                           |
| 3   | **Three criteria name a Workspace Quality Gate that does not exist** — 6.8 (a root that binds), 10.7 (a product literal in a `@stackra/*` module) and, partially, 6.6. This member is the template thirteen more copy, so an unenforced rule holds for three members and then stops.                                              | `release-operations` with `architecture-guardian`       | No                                                        | Member-local source-reading tests stand in. The gates are named here so the gap is a decision rather than an omission.                                                                                                                                                                                                                                                                              |
| 4   | **Is 1000 the right default Maximum Entry Count?** The reference offers no precedent because it has no bound.                                                                                                                                                                                                                     | The repository owner                                    | No                                                        | 1000. Criterion 7.7 requires a default to exist and names no number.                                                                                                                                                                                                                                                                                                                                |
| 5   | **`defineKeyed` does not exist**, so `cache-core.module.ts` cannot be written.                                                                                                                                                                                                                                                    | Spec 013's implementation                               | **Yes, for Requirement 6 only**                           | Requirements 1–5 and 7–11 are built and green first; Requirement 6 is the final wave. If spec 013's Key Entry shape moves, criterion 6.2 and the `config` shape move with it and nothing else does.                                                                                                                                                                                                 |
| 6   | **The `ts-platform` template's root entry point re-exports all of `core`**, which would publish `cacheKeyed` and fail criterion 6.8.                                                                                                                                                                                              | `package-steward`                                       | No                                                        | This member's root re-exports a subset. The template should learn the subset rule from this member, which is what makes it a template rather than a copy.                                                                                                                                                                                                                                           |
| 7   | **Which digest derives a Tag Namespace where no `crypto` is available?** Criterion 12.5 requires injectivity, and a 32-bit fallback cannot promise it. `node:crypto` and `crypto.subtle` cover Node and the browser; a runtime with neither would need a bundled digest, which is a dependency Requirement 11.4 forbids.          | `dependency-steward` with `architecture-guardian`       | No                                                        | SHA-256 from the platform. A runtime without it is a build failure rather than a silent fallback, because a truncated hash is defect 1 reintroduced.                                                                                                                                                                                                                                                |
| 8   | **`defineInterceptor` does not exist**, so `cache-interceptor.ts` and `evict-interceptor.ts` cannot be written. Spec 006 is at stage `tasks`, unimplemented.                                                                                                                                                                      | Spec 006's implementation                               | **Yes, for the interception half of Requirement 14 only** | The decorators (criteria 14.1, 14.2, 14.5) are built and tested first against `@stackra/metadata`, which is published today. The interceptors are the final wave, beside Requirement 6.                                                                                                                                                                                                             |
| 9   | **Does `Cache` gain an enumeration operation for criterion 12.8?** Adding `keys()` to the Port Type would force every Driver to implement it, including ones that cannot.                                                                                                                                                         | `package-steward`                                       | No                                                        | `keys()` is **not** on `Cache`. The Memory Driver publishes it as an extra, and `taggedView` uses it when present — which is what makes 12.8 an optional-feature criterion rather than a Port Type change.                                                                                                                                                                                          |
| 10  | **Nothing makes `forFeature`'s name agree with its enclosing module's name.** `cacheModule.forFeature("identity", …)` inside `defineModule({ name: "billing" })` is legal and produces `cache:identity` in every override diagnostic for a Key that billing owns.                                                                 | `package-steward`                                       | No                                                        | The mismatch is permitted. Closing it needs either a criterion requiring the two to match — which the repository owner considered and set aside in favour of publishing both spellings — or for `forFeature` to read the enclosing name, which inert data cannot do. Property 49's direct comparison is what keeps the two spellings from diverging in behaviour; it does not make the names agree. |

## Self-check

- [x] `requirements.md` read in full; all 15 requirements and 116 criteria accounted for
- [x] every criterion appears exactly once in the coverage table (116 rows, verified by diff against the requirements)
- [x] every universal criterion bound to a Property; every example to a named test case
- [x] every Property universally quantified over a named domain and falsifiable
- [x] every Property carries `**Validates: Requirements …**` with numeric refs only
- [x] Property numbering contiguous from 1 to 52
- [x] no Glossary term used before definition; no term contradicts `requirements.md`
- [x] every diagram is Mermaid
- [x] interfaces given as real TypeScript; pseudocode reserved for the LRU body
- [x] research findings inline; no separate research file created
- [x] `requirements.md` not modified
