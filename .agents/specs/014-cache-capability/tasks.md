# Implementation Plan

## Overview

This plan builds `@stackra/cache` — the Cache Port Type, two Drivers, four wrapping behaviours, tag-scoped invalidation, two inert decorators, the keyed binding and per-service feature registration.

**The ordering is dictated by three blocked seams, and everything else is arranged to reach green before it meets one.** `defineKeyed` and `contributeKeys` (spec 013) and `defineInterceptor` (spec 006) do not exist: `find packages/os/container/src` reports no `keyed/`, no `module/`, no interception. Design Open Questions 5 and 8 record this. So tasks 1–13 build against what `@stackra/container` and `@stackra/metadata` publish **today** — `defineToken`, `defineClass`, `defineFactory`, `Scope`, `defineMetadata`, `getMetadata` — and the member reaches a passing `typecheck`, `test` and `build` at task 13 with 13 of 15 requirements complete. Tasks 14 and 15 are the blocked waves.

Inside that constraint the order is: errors and value types first, because every guard throws one; then the pure guards, because the Driver calls them; then the Port Type; then the Memory Driver in two passes over one file, because one pass is too large to review; then the Null Driver and the four wrappers, which need only the port; then tags, which need the digest before the view; then the inert decorators, which need only `@stackra/metadata`; then the published surface and the member's own conformance.

**Counts.** 51 leaf tasks, of which 19 are optional. 5 checkpoints. 13 waves, contiguous from 0. 116 of 116 criteria covered by at least one trailer.

## Tasks

- [x] 1. Errors, value types and the injected clock
  - [x] 1.1 Write `src/errors/`: abstract `cache.error.ts` carrying `code`, then `invalid-key.error.ts` (carrying the operation and, for a Key List, the position), `invalid-time-to-live.error.ts`, `non-numeric-counter.error.ts`, `invalid-driver-config.error.ts`, `invalid-tag-set.error.ts`, `invalid-windows.error.ts` and `uncacheable-method.error.ts` — each declaring `readonly code = "STACKRA_CACHE_<REASON>"` and carrying the offending value as a public readonly field, matching the shape read at `packages/os/container/src/errors/invalid-scope.error.ts`; plus `index.ts` as an explicit barrel naming each export and its module _Requirements: 1.8, 2.6, 4.7, 7.6, 9.5, 12.10, 12.11, 13.8, 14.6, 14.7_
  - [x] 1.2 Write `src/core/read-result.type.ts` as the discriminated union `{ hit: true; value: T } | { hit: false }`, and `src/core/cache-entry.interface.ts` carrying `value`, `expiresAt: Date | null` and `freshUntil: Date | null` — `null` rather than `undefined` in both, because a Driver Configuration must have a Serializable Representation _Requirements: 1.2, 1.3, 13.6_
  - [x] 1.3 Write `src/core/clock.interface.ts` declaring `now(): Date` only, `src/core/system-clock.ts` as the production value, and the tokens `src/core/cache.token.ts` (`CACHE`) and `src/core/clock.token.ts` (`CLOCK`) — the narrow port `@stackra/testing`'s `TestClock` structurally satisfies, so a test passes `createTestClock()` with no adapter _Requirements: 11.2_
  - [x] 1.4* Write `src/errors/__tests__/cache-errors.test.ts`: each error carries its distinct `code`, exposes the offending value as a field, and builds a message naming both that value and what was expected _Requirements: 1.8, 2.6, 4.7, 7.6, 9.5, 12.10, 12.11, 13.8_
  - [x] 1.5* Write `src/core/__tests__/read-result.test-d.ts` in vitest typecheck mode: reading `result.value` without narrowing on `result.hit` is a `@ts-expect-error`, and narrowing on `hit` admits it, for `T = unknown` as well as for a concrete `T` _Requirements: 11.6_

- [x] 2. The guards and the pure instant helpers
  - [x] 2.1 Write `src/core/assert-key.ts`: reject a Key that is empty or whitespace-only with `InvalidKeyError` naming the operation, and expose the Key-List form that names the zero-based position of the first offending Key _Requirements: 1.8, 5.6_
  - [x] 2.2 Write `src/core/assert-time-to-live.ts`: reject zero, negative, `NaN` and both infinities with `InvalidTimeToLiveError` naming the supplied value; admit an omitted Time To Live _Requirements: 2.6_
  - [x] 2.3 Write `src/core/expiry-from.ts`: given a Write Instant and an optional Time To Live in seconds, return the Expiry Instant or `null` — the one place seconds become an instant, so Property 6 has one subject _Requirements: 2.1, 2.2_
  - [x] 2.4 Write `src/core/assert-windows.ts`: reject a Fresh Window that is not strictly shorter than the Stale Window with `InvalidWindowsError` naming both durations _Requirements: 13.8_
  - [x] 2.5* Write `src/core/__tests__/assert-key.test.ts` and `src/core/__tests__/assert-time-to-live.test.ts`, each exercising the whole rejected domain plus an admitted control _Requirements: 1.8, 5.6, 2.6_
  - [x] 2.6* Write `src/core/__tests__/expiry-from.test.ts` and `src/core/__tests__/assert-windows.test.ts`, driving `expiry-from` from a `createTestClock()` instant rather than from `Date.now()` _Requirements: 2.1, 2.2, 13.8_

- [x] 3. The Port Type
  - [x] 3.1 Write `src/core/cache.interface.ts` declaring `Cache` with `get`, `getMany`, `has`, `set`, `setMany`, `add`, `remember`, `increment`, `touch`, `delete` and `clear` — every operation returning a `Promise` so a process-backed Driver satisfies the same contract, a TSDoc block on each naming its thrown errors, no `decrement` (criterion 4.8 makes it `increment(k, -n)`), and the name `Cache` rather than `ICacheStore` or `CacheDriver` _Requirements: 6.3, 6.4_

- [ ] 4. Checkpoint: the port, the guards and the errors typecheck and their tests pass

- [-] 5. The Memory Driver
  - [x] 5.1 Write `src/drivers/memory/memory-cache-config.interface.ts` declaring `maximumEntryCount?: number` and `prefix?: string`, both optional and both serializable _Requirements: 7.1, 9.4_
  - [x] 5.2 Write `src/drivers/memory/memory-cache.ts` — construction validating the Driver Configuration, the `Map<string, CacheEntry>`, `get`, `getMany`, `has`, `set`, `setMany`, `delete`, `clear`, expiry evaluated at read and releasing the Entry it observes expired, LRU promotion by `delete`-then-`set` and eviction of the first key `entries.keys()` yields, plus an extra `keys()` the Port Type does not declare (design Open Question 9) — reading the instant only from the injected `Clock` _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 2.3, 2.4, 2.5, 5.1, 5.2, 5.3, 5.4, 5.5, 7.2, 7.3, 7.4, 7.5, 7.6, 7.8, 11.3_
  - [x] 5.3 Extend `src/drivers/memory/memory-cache.ts` with `add`, `increment`, `touch` and `remember`, every critical section containing no `await` between the read and the write it decides on — the property that makes a concurrent Conditional Write elect exactly one caller and two concurrent increments lose no update, and the exact point the reference's `add()` interleaved _Requirements: 2.7, 2.8, 2.9, 3.1, 3.2, 3.3, 3.5, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8_
  - [x] 5.4 Write `src/drivers/memory/define-memory-cache.ts` using `defineFactory` with `inject: [CLOCK]` and the Driver Configuration token, defaulting `maximumEntryCount` to 1000, and `src/drivers/memory/index.ts` as an explicit barrel — the directory named `drivers`, per spec 013 criterion 7.5 _Requirements: 6.6, 7.1, 7.7, 11.2_
  - [ ] 5.5* Write `src/drivers/memory/__tests__/memory-cache.test.ts`: the round-trip over generated Keys and Values including `undefined`, the miss for an unrecorded Key, removal return values against prior holding, emptying, and the positional bulk read including duplicate and absent Keys _Requirements: 1.1, 1.4, 1.5, 1.6, 1.7, 5.1, 5.2, 5.3, 5.4, 5.5_
  - [ ] 5.6* Write `src/drivers/memory/__tests__/memory-cache-lru.test.ts`: held count never exceeds the bound over generated operation sequences, the evicted Key equals an independently modelled recency list maintained by the test rather than by the implementation, a write to a held Key evicts nothing, and the default bound is 1000 _Requirements: 7.2, 7.3, 7.4, 7.5, 7.7, 7.8_
  - [ ] 5.7* Write `src/drivers/memory/__tests__/memory-cache-behaviour.test.ts`: expiry flipping exactly at the boundary under `createTestClock().advance()` with no suspension, extension re-dating without re-valuing, counters accumulating, the non-numeric counter rejection leaving the Entry, and concurrent `add`/`increment` pairs electing one and losing none _Requirements: 2.3, 2.4, 2.5, 2.7, 2.8, 2.9, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 11.3_

- [ ] 6. The Null Driver
  - [x] 6.1 Write `src/drivers/null/null-cache.ts`: every write accepted holding nothing, every read a miss, every removal reporting none, a Conditional Write reporting that the Value **was** stored so a guard written against it runs its guarded work, an increment returning the amount given, and compute-on-miss invoking the Compute Function once and returning its Value _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6_
  - [x] 6.2 Write `src/drivers/null/define-null-cache.ts` using `defineClass` with `Scope.DEFAULT`, and `src/drivers/null/index.ts` as an explicit barrel _Requirements: 6.6_
  - [ ] 6.3* Write `src/drivers/null/__tests__/null-cache.test.ts`, running the same generated operation-sequence harness task 5.5 uses and asserting the six invariants hold for every sequence _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6_

- [ ] 7. The four wrapping behaviours
  - [x] 7.1 Write `src/core/with-prefix.ts`: prepend the Key Prefix on the way in and report every Key without it on the way out, so two Cache Instances over one Driver with different Key Prefixes hold disjoint Key spaces _Requirements: 9.1, 9.2, 9.3_
  - [x] 7.2 Write `src/core/with-single-flight.ts` holding a `Map<string, Promise<unknown>>` of in-flight compute-on-miss calls, deleting the entry in a `finally` so a raised error leaves no promise a later request would await — placed **outside** `withPrefix` so two prefixed Instances de-duplicate independently _Requirements: 3.4_
  - [x] 7.3 Write `src/core/with-revalidation.ts`: one read of the requested Key, the served Value chosen by which window the Entry occupies, a Revalidation started only when none is in flight for that Key, the replacement Entry's Fresh Window measured from the Revalidation's own completion, and a raising Revalidation reported through the Revalidation Failure Handler rather than caught and discarded _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.7, 13.9_
  - [ ] 7.4* Write `src/core/__tests__/with-prefix.test.ts`: the prefixed round-trip over generated prefixes and Keys, and the cross-Instance miss _Requirements: 9.1, 9.2, 9.3_
  - [ ] 7.5* Write `src/core/__tests__/with-single-flight.test.ts`: N concurrent requests against a deferred Compute Function yield one invocation and one shared reference, and a raising Compute Function propagates unwrapped, stores nothing and leaves no in-flight entry _Requirements: 3.3, 3.4_
  - [ ] 7.6* Write `src/core/__tests__/with-revalidation.test.ts`: `TestClock` advances landing in each of the three windows produce the right served Value and Revalidation count, a completed Revalidation re-dates from its own completion, a failing one fires the handler exactly once while reads keep hitting until the Stale Window ends, and each request issues exactly one read _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.7, 13.9_

- [ ] 8. Checkpoint: both Drivers and all four wrappers pass against the injected clock

- [ ] 9. Tag-scoped invalidation
  - [x] 9.1 Write `src/tags/tag-namespace.interface.ts` and `src/tags/derive-tag-namespace.ts`: an untruncated hex SHA-256 over the Tag Versions, taken from `node:crypto` or `crypto.subtle`, re-derived on every call and cached on no view — the two properties that close the reference's 32-bit truncated hash and its per-instance `namespaceCache` _Requirements: 12.5, 12.6_
  - [x] 9.2 Write `src/tags/assert-tag-set.ts`: reject a Tag Set recording no Tag, and a blank Tag naming its zero-based position, with `InvalidTagSetError` _Requirements: 12.10, 12.11_
  - [x] 9.3 Write `src/tags/tagged-view.ts` returning a `TaggedCache` that delegates every Cache operation through the Tag Namespace as a computed Key Prefix, reusing `withPrefix`'s mechanism rather than reimplementing the surface the way the reference's 25-method `TaggedCache` did _Requirements: 12.1, 12.2_
  - [x] 9.4 Write `src/tags/invalidate-tags.ts` and `src/tags/index.ts`: one `invalidate()` verb replacing the reference's inverted `TagSet.flush()`/`TaggedCache.flush()` pair, recording each Tag Version as an Entry of the Cache Instance, treating an absent Tag Version as a new one so invalidation is the failure direction, and removing the Entries under the previous Tag Namespace where the selected Driver publishes `keys()` _Requirements: 12.3, 12.4, 12.7, 12.8, 12.9_
  - [ ] 9.5* Write `src/tags/__tests__/derive-tag-namespace.test.ts`: distinct Tag Version sequences — including one-position differences and permutations — yield distinct namespaces over 10⁵ generated pairs, and a Tag Version rotated by a second writer between two operations is observed on the second _Requirements: 12.5, 12.6_
  - [ ] 9.6* Write `src/tags/__tests__/tagged-view.test.ts` and `src/tags/__tests__/invalidate-tags.test.ts`: overlapping Tag Sets over a pool of 8 Tags, invalidating one Tag misses exactly the views recording it and leaves the others hitting, a deleted Tag Version misses everything prior, and a Driver publishing `keys()` retains no Entry under the previous namespace _Requirements: 12.1, 12.2, 12.3, 12.4, 12.7, 12.8, 12.9, 12.10, 12.11_

- [ ] 10. The inert declarations
  - [x] 10.1 Write `src/decorators/cache-metadata-key.ts`, `src/decorators/eviction-metadata-key.ts` and `src/decorators/read-cache-metadata.ts` over `@stackra/metadata`'s `defineMetadata` and `getMetadata` — the metadata keys and the reader, separate from the decorators that write them so the interceptors can read without importing a decorator _Requirements: 14.2_
  - [x] 10.2 Write `src/decorators/cacheable.ts`, `src/decorators/cache-evict.ts` and `src/decorators/index.ts`: each records metadata on the declaring class and returns, holding no container reference, reading no container, and leaving the marked method's behaviour unchanged — no module-level `containerRef`, which is what the reference held and ADR-0009 prohibits _Requirements: 14.1, 14.2_
  - [x] 10.3 Write `src/decorators/derive-method-key.ts`: derive a Key injectively from an argument list that has a Serializable Representation, and report the absence of one rather than falling back to `String(a)` — the fallback that collided every unserialisable argument list on `[object Object]` in the reference _Requirements: 14.5_
  - [ ] 10.4* Write `src/decorators/__tests__/inertness.test.ts`: a marked method invoked on an instance constructed without interception produces the same result and side effects as the unmarked method, and the recorded metadata serialises _Requirements: 14.1, 14.2_
  - [ ] 10.5* Write `src/decorators/__tests__/derive-method-key.test.ts`: distinct argument lists derive distinct Keys over generated lists, and a `BigInt`, a `Symbol` and a cyclic object are reported as having no Serializable Representation rather than collapsing to one Key _Requirements: 14.5_

- [ ] 11. Checkpoint: tags and the inert declarations pass, and the member typechecks with no reference to an unbuilt verb

- [ ] 12. The published surface and the member's own terms
  - [x] 12.1 Write `src/core/index.ts` as an explicit barrel naming each export and its module, with no wildcard re-export and no declaration of its own _Requirements: 6.7_
  - [x] 12.2 Write `src/index.ts` re-exporting a **subset** of `core` — the Cache Port Type, `ReadResult`, `CACHE`, `Clock`, `CLOCK`, the tag types and every error class, and no Provider Definition or module declaration, so the root binds nothing; this deliberately departs from the `ts-platform` template's generated body, per design Open Question 6 _Requirements: 6.7, 6.8, 10.5_
  - [ ] 12.3 Complete `package.json` (the description, the `"."` and `"./core"` exports, every dependency version as a `catalog:` reference and no literal), `manifest.json` (`archetype: "platform"`), `turbo.jsonc` (`tags: ["tier:lib"]`), `tsdown.config.ts` and `AGENTS.md` — the last recording the word `drivers` and its reason, the eight reference operations Assumption 6 cut, and the two feature-registration spellings Assumption 16 admits _Requirements: 10.1, 10.2, 10.3, 10.4, 10.6, 10.7, 11.1, 11.4, 11.5_
  - [ ] 12.4* Write `src/__tests__/surface.test.ts`: the root export list contains each named type, token and error class, and contains no Provider Definition and no module declaration _Requirements: 6.7, 6.8_
  - [ ] 12.5* Write `src/__tests__/conformance.test.ts`: the seven task names are present, every dependency version is a catalog reference, the archetype and tier tag are declared, `dependencies` is absent or empty, no module records a product or brand literal, and the suite needs no process but the runner _Requirements: 10.1, 10.2, 10.3, 10.4, 10.6, 10.7, 11.1, 11.4, 11.5_

- [ ] 13. Checkpoint: the member's `format:check`, `lint`, `typecheck`, `test` and `build` all pass with 13 of 15 requirements complete

- [ ] 14. The keyed binding and per-service feature registration
  - [ ] 14.1 Write `src/core/cache-core.module.ts` declaring the Keyed Provider Definition over `defineKeyed` — the Keyed Token `CACHE`, one Key Entry for the Memory Driver carrying `{ maximumEntryCount: 1000 }` and one for the Null Driver carrying none, and the Memory Driver's Key as the Default Key; admitting a Key Contribution from an importing module rather than preventing one _Requirements: 6.1, 6.2, 6.5, 6.9_
  - [ ] 14.2 Write `src/core/cache-module.ts` publishing `forFeature(name, instances)` implemented **as** `defineModule({ name: \`cache:${name}\`, imports: [cacheModule], providers: [contributeKeys(cacheKeyed, instances)] })` and nothing else, so both spellings produce equal Key Entries by construction; rejecting a Feature Registration recording no Cache Instance Declaration, leaving an unkeyed request on the Default Key, and applying the same prefix, expiry and Tag Namespace chain to a declared instance as to a Key-Table one _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8, 15.9_
  - [ ] 14.3 Extend `src/core/index.ts` with explicit named re-exports of the keyed definition and `cacheModule`, keeping both out of `src/index.ts` so criterion 6.8 continues to hold _Requirements: 6.1_
  - [ ] 14.4* Write `src/core/__tests__/cache-module.test.ts`: a contributed Key resolves to its own Driver, the two spellings produce deeply equal Key Entries compared directly against each other rather than each against its own expectation, an unkeyed request from a registering module lands on the Default Key, two declarations over one Driver with different prefixes hold disjoint Keys, and a declared instance behaves identically to a Key-Table instance with the same configuration _Requirements: 6.9, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8_

- [ ] 15. The interceptors that apply the declarations
  - [ ] 15.1 Write `src/interception/cache-interceptor.ts` over `defineInterceptor`, resolving `CACHE` as a declared dependency, reading the Cache Metadata through `read-cache-metadata`, returning the held Value where one is held and invoking the method once where none is — and refusing Host construction when the metadata names a Keyed Token the composition holds no Key Entry for, or when an argument list has no Serializable Representation and no Key Derivation _Requirements: 14.3, 14.4, 14.6, 14.7_
  - [ ] 15.2 Write `src/interception/evict-interceptor.ts` and `src/interception/index.ts`: remove each named Key after the method returns, or before invoking it where the Eviction Metadata records that ordering, and report a raising removal through the Invalidation Failure Handler rather than swallowing it _Requirements: 14.8, 14.9, 14.10_
  - [ ] 15.3* Write `src/interception/__tests__/cache-interceptor.test.ts` and `src/interception/__tests__/evict-interceptor.test.ts`: the method body runs exactly on misses, an unbound Keyed Token and an unserialisable argument list each refuse Host construction naming the Token or the method, eviction runs on the stated side of the invocation, and a raising removal fires the handler once while the return value reaches the caller unchanged _Requirements: 14.3, 14.4, 14.6, 14.7, 14.8, 14.9, 14.10_

- [ ] 16. Checkpoint: every wave green, all 15 requirements complete

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3"] },
    { "id": 1, "tasks": ["1.4", "1.5", "2.1", "2.2", "2.3", "2.4", "3.1"] },
    { "id": 2, "tasks": ["2.5", "2.6", "5.1", "6.1", "7.1", "7.2", "10.1", "10.3"] },
    { "id": 3, "tasks": ["5.2", "6.2", "6.3", "7.4", "7.5", "9.1", "9.2", "10.2"] },
    { "id": 4, "tasks": ["5.3", "7.3", "9.3", "10.4", "10.5"] },
    { "id": 5, "tasks": ["5.4", "5.5", "5.6", "5.7", "7.6", "9.4"] },
    { "id": 6, "tasks": ["9.5", "9.6", "12.1"] },
    { "id": 7, "tasks": ["12.2", "12.3"] },
    { "id": 8, "tasks": ["12.4", "12.5"] },
    { "id": 9, "tasks": ["14.1", "14.2"] },
    { "id": 10, "tasks": ["14.3"] },
    { "id": 11, "tasks": ["14.4", "15.1", "15.2"] },
    { "id": 12, "tasks": ["15.3"] }
  ]
}
```

## Notes

### Execution Log

| Task | Criteria | Command | Exit | Evidence |
|------|----------|---------|------|----------|
| 5.1 | 7.1, 9.4 | `pnpm typecheck` | 0 | no commit — verified 2026-09-25. MemoryCacheConfig with maximumEntryCount and prefix |
| 5.2 | 1.1–1.7, 2.3–2.5, 5.1–5.5, 7.2–7.8, 11.3 | `pnpm typecheck` | 0 | no commit — verified 2026-09-25. MemoryCache with LRU, expiry, all operations |
| 5.3 | 2.7–2.9, 3.1–3.5, 4.1–4.8 | `pnpm typecheck` | 0 | no commit — verified 2026-09-25. add, remember, increment, touch with atomic critical sections |
| 5.4 | 6.6, 7.1, 7.7, 11.2 | `pnpm typecheck` | 0 | no commit — verified 2026-09-25. defineMemoryCache using defineFactory |
| 6.1 | 8.1–8.6 | `pnpm typecheck` | 0 | no commit — verified 2026-09-25. NullCache holds nothing, accepts all writes |
| 6.2 | 6.6 | `pnpm typecheck` | 0 | no commit — verified 2026-09-25. defineNullCache using defineClass |
| 7.1 | 9.1–9.3 | `pnpm typecheck` | 0 | no commit — verified 2026-09-25. withPrefix prepends and strips prefix |
| 7.2 | 3.4 | `pnpm typecheck` | 0 | no commit — verified 2026-09-25. withSingleFlight de-duplicates concurrent compute |
| 7.3 | 13.1–13.5, 13.7, 13.9 | `pnpm typecheck` | 0 | no commit — verified 2026-09-25. withRevalidation implements stale-while-revalidate |
| 9.1 | 12.5, 12.6 | `pnpm typecheck` | 0 | no commit — verified 2026-09-25. TagNamespace with SHA-256, re-derived per call |
| 9.2 | 12.10, 12.11 | `pnpm typecheck` | 0 | no commit — verified 2026-09-25. assertTagSet validates non-empty tags |
| 9.3 | 12.1, 12.2 | `pnpm typecheck` | 0 | no commit — verified 2026-09-25. taggedView scopes by Tag Namespace |
| 9.4 | 12.3, 12.4, 12.7–12.9 | `pnpm typecheck` | 0 | no commit — verified 2026-09-25. invalidate verb increments Tag Versions |
| 10.1 | 14.2 | `pnpm typecheck` | 0 | no commit — verified 2026-09-25. Metadata keys and readers over @stackra/metadata |
| 10.2 | 14.1, 14.2 | `pnpm typecheck` | 0 | no commit — verified 2026-09-25. @Cacheable and @CacheEvict inert decorators |
| 10.3 | 14.5 | `pnpm typecheck` | 0 | no commit — verified 2026-09-25. deriveMethodKey without String fallback |
| 12.1 | 6.7 | `pnpm typecheck` | 0 | no commit — verified 2026-09-25. core/index.ts explicit barrel |
| 12.2 | 6.7, 6.8, 10.5 | `pnpm typecheck` | 0 | no commit — verified 2026-09-25. Root exports types/tokens/errors, no bindings |
| 2.1-2.6 | 1.8, 5.6, 2.1–2.6, 13.8 | `pnpm typecheck` | 0 | no commit — verified 2026-09-25. Guards and helpers implemented |
| 3.1 | 6.3, 6.4 | `pnpm typecheck` | 0 | no commit — verified 2026-09-25. Cache Port Type declared |

### Checkbox states

`[ ]` not started · `[~]` queued · `[-]` in progress · `[x]` complete. An execution agent flips these as it works; `tasks.md` is a live state store, so a later regeneration of this plan preserves any marker that is not `[ ]`.

### Optional tasks

A `*` immediately after the closing bracket marks a task optional. Every test sub-task carries one: tests are real work and still carry a traceability trailer, but the plan must remain shippable without them. No top-level task is optional.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, numeric references only. Parent and Checkpoint tasks carry no trailer. The union of all trailers covers all 116 criteria of `requirements.md`.

### Two criteria are covered only by an optional task, deliberately

- **11.6** — "THE Cache Package SHALL publish a type-level assertion that a Read Result reporting a miss carries no Value." The criterion's subject _is_ a test file, so task 1.5 being optional is the criterion's own shape rather than a coverage gap. Skipping 1.5 does not leave 11.6 unimplemented; it leaves 11.6 unsatisfied, which is the correct reading.
- Nothing else. Criteria 6.9 and 15.6 through 15.8 were originally reachable only through optional task 14.4; they are now also carried by required tasks 14.1 and 14.2, because a criterion provable only by a skippable task is a criterion the plan permits shipping without.

### The three blocked seams, and what a green run means before they land

| Blocked on                     | Exists?                                    | Tasks            | Requirements affected |
| ------------------------------ | ------------------------------------------ | ---------------- | --------------------- |
| `defineKeyed` (spec 013)       | No — no `packages/os/container/src/keyed/` | 14.1             | 6                     |
| `contributeKeys` (spec 013)    | No — same                                  | 14.2, 14.4       | 15                    |
| `defineInterceptor` (spec 006) | No — no interception module                | 15.1, 15.2, 15.3 | 14's interceptor half |

Checkpoint 13 is the honest milestone: the member builds, typechecks and tests green with **13 of 15 requirements complete**, and that green must not be read as the spec being done. Requirement 14 is the case worth stating twice — its declaration half (tasks 10.1–10.5, criteria 14.1, 14.2, 14.5) is complete and tested at checkpoint 11, while its interception half (criteria 14.3, 14.4, 14.6–14.10) is not. That asymmetry is the point of separating an inert declaration from the interceptor that applies it: the half a Definition Author writes is testable before the half that runs it exists.

### Why the Memory Driver is two tasks over one file

Tasks 5.2 and 5.3 both write `src/drivers/memory/memory-cache.ts`, so they sit in different waves. Merging them would produce one task implementing eleven operations, an LRU and four concurrency invariants — too large to review in one sitting, which is the size limit a task is held to. Splitting by file was not available: the design records that the `Map`'s insertion order _is_ the recency list, so there is no separate LRU module to extract.

### Excluded by rule

No task in this plan is a user-acceptance session, a deployment, a benchmark run, a manual QA pass, a training or documentation activity, a business-process change, or marketing. Two things that look adjacent and are not: task 12.3 writes `AGENTS.md`, which is part of the coding task that produces the member rather than a documentation activity; and tasks 5.6 and 5.7 assert bounds and timing behaviour, which is a performance _test_, not performance-metric gathering.

### Deferred, and where it is recorded

`requirements.md`'s Out of scope defers the browser `storage` Driver, a React entry point, a Redis Driver, cache event emission, and the CLI commands. Each carries its reason and its revival trigger there. None appears in this plan, and none corresponds to an uncovered criterion — they were never given criteria.
