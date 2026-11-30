# Requirements Document

## Intake

**Normalized problem statement.** Code that must avoid recomputing or re-fetching a value has no shared way to hold it. Each consumer builds its own map with its own expiry rules, none can be moved to a shared backend without a rewrite, and the reference implementation's answer — a `Manager` base class — was removed by ADR-0038 without a replacement being specified for the package that used it most.

**Risk class:** standard. A new workspace member, a published API, and several interacting behaviours — expiry, conditional writes, counters, bulk reads and driver selection — that are used together and fail together. Not critical: the Cache Package holds no credential of its own and stores what a caller hands it. The one adjacent security question — whether one tenant's Entry can be read under another tenant's Key — is answered by Requirement 9 as an explicit criterion rather than left to the risk class.

**Lifecycle path:** full spec, both review gates. `spec-design` and `spec-tasks` both run.

## Discovery

### Current behaviour

Nothing in this repository caches anything. `packages/os/` contains `container`, `contracts`, `metadata` and `testing`; no member provides a caching capability and no member consumes one.

`packages/os/cache` **does exist as of this session** — scaffolded from `tools/scaffold/templates/packages/ts-platform` while establishing the driver-package structure, before this spec was requested. It contains the template's placeholder `createRegistry` and no cache behaviour whatsoever. It is a directory with the right manifest, not an implementation. This spec treats it as the empty starting point, and the deviation is recorded here rather than left for a reader to infer from a timestamp.

The reference implementation at `/Users/akouta/Projects/old/!New Folder With Items/New Folder With Items/cache` is a complete, working cache package from the previous-generation codebase. It was read in full for this document. Its shape:

- `CacheManager extends Manager<ICacheStore>` resolves a named store through `create{Name}Driver()` string dispatch, with `getDefaultDriver()` reading `config.default`.
- `CacheService` is a facade injecting `CACHE_MANAGER` and delegating to `manager.store()`. It publishes 23 operations.
- `CacheStoreLoader implements IOnModuleInit` scans DI providers for `@CacheStore` metadata and calls `manager.extend(driver, () => store)`.
- Three drivers: `memory` (a `Map`), `null` (no-op), `storage` (browser).
- `TaggedCache` namespaces keys by a tag set whose ids rotate on flush.

### Six defects found in the reference, each of which a criterion below closes

These are the reason this spec is not a transcription. Each was read in the source, not inferred.

| #   | Defect                                                                                                                                                                                                                                                                                                                           | Where                                             | Closed by                                                 |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | --------------------------------------------------------- |
| 1   | **The memory store is unbounded.** `private readonly store: Map<string, ICacheEntry>` with no maximum, no eviction and no size check. A long-lived process caching per-request keys grows until it dies.                                                                                                                         | `src/core/stores/memory.store.ts:44`              | Requirement 7                                             |
| 2   | **The conditional write is not atomic, and is documented as a lock anyway.** `add()` calls `has()` then `set()`; its own TSDoc says "This is NOT atomic across distributed stores" and its worked example is `cache.add('lock:invoice:123', true, 60)` guarding invoice processing. Two callers both observe `exists === false`. | `src/core/services/cache.service.ts`              | Criteria 4.3, 8.3                                         |
| 3   | **A miss and a stored `undefined` are indistinguishable.** Every read returns `Promise<T \| undefined>` and `remember()` branches on `existing !== undefined`, so a Compute Function that legitimately returns `undefined` is re-invoked on every request forever.                                                               | `memory.store.ts:55`, `cache.service.ts`          | Criteria 1.2, 1.3                                         |
| 4   | **Background refresh swallows every error.** `flexible()`'s `refreshInBackground` catches with an empty block, so a permanently failing refresh is indistinguishable from a working one until the value expires.                                                                                                                 | `cache.service.ts`                                | Criterion 3.3 (and `flexible` itself is out of scope)     |
| 5   | **The driver loader duck-types and fails silently.** `CacheStoreLoader` checks `typeof store.get !== 'function'` and `continue`s, so a store that does not satisfy the port is skipped with no diagnostic and the configured driver name resolves to nothing at first use.                                                       | `src/core/services/cache-store-loader.service.ts` | Requirement 6, via ADR-0038's startup-time key validation |
| 6   | **The Port Type lives in another package.** `import type { ICacheStore } from '@stackra/contracts'`.                                                                                                                                                                                                                             | `memory.store.ts:10`                              | Criterion 6.3, against ADR-0035                           |

Defect 5 is the one worth naming twice: `CacheStoreLoader` exists only because a `Manager` cannot reach the container, which is the same workaround ADR-0038 records `logger` shipping as `container-discovery.adapter.ts`. It is the artefact `defineKeyed` removes the need for, found independently in a second package.

### Repository topology

- `packages/os/cache/` — this member, scope `@stackra/cache`, tag `tier:lib`, archetype `platform`.
- `packages/os/container/` — publishes the definition verbs this member composes with.
- `packages/os/contracts/` — subject-grouped; contains `container`, `di`, `diagnostics`, `discovery`, `lifecycle`, `token`. No cache subject, and criterion 6.3 keeps it that way.
- `apps/academorix/docs/src/plans/driver-packages.mdx` — the structure this member is the first instance of.

### Dependencies

- `@stackra/container` publishes `defineToken`, `defineValue`, `defineClass`, `defineFactory`, `defineProvider`, the decorators, the Awilix engine and the structure helpers **today**.
- `defineKeyed` and a module verb **do not exist**: there is no `packages/os/container/src/keyed/` and no `.../src/module/`. Spec 013 is at stage `tasks`, unimplemented. This is the one hard blocker, and Assumption 1 records how this spec proceeds against it.
- No external runtime dependency is required by the Memory Driver or the Null Driver, so no catalog entry is added.

### Ownership

- `package-steward` — the member's layout, barrels and export subpaths.
- `architecture-guardian` — the ADR-0035 placement in criterion 6.3 and the tier boundary.
- `test-engineer` — Requirement 11.
- The repository owner — the scope decisions recorded in Out of scope below.

### Constraints

- ADR-0038 and its Amendment 1 — driver resolution is a keyed binding; the Port Type is named for the capability.
- Spec 013 — owns `defineKeyed`, the Key Table, and criteria 7.1–7.7's vocabulary.
- ADR-0036 — the `platform` archetype: `core/` plus ecosystem entry points.
- ADR-0037 Decision 5 — the root export binds nothing; a runtime adapter imports core rather than repeating it.
- ADR-0035 — a type belongs to the package that owns it; two packages importing one type is not a boundary.
- ADR-0007 — the `packages/os/*` member list.
- `.agents/rules/workspace-layout.md` and ADR-0024 — a `packages/os/*` member is a platform primitive, admitted by the test "would a _different product_ need this verbatim?". A hard-coded product or brand value answers that test no, which is what criterion 10.7 reports. (An earlier draft cited `.agents/rules/module-boundary.md`, which is not a file of this repository — see Amendment 2.)
- `.agents/rules/versions.md`, `.agents/rules/task-vocabulary.md`, `.agents/rules/workspace-layout.md`.

### Sources

| Source                                                        | Fact it established                                                                                               |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `ls packages/os/`                                             | Four members; no cache member before this session                                                                 |
| `pnpm scaffold packages/ts-platform cache --root=packages/os` | The 13 files now at `packages/os/cache`, placeholder content only                                                 |
| `find packages/os/container/src -name "*.ts"`                 | `keyed/` and `module/` are absent; `definition/`, `decorators/`, `engine/`, `structure/` are present              |
| `packages/os/container/src/index.ts`                          | `defineToken`, `Scope` and the definition verbs are published today                                               |
| Reference `src/core/stores/memory.store.ts`                   | The eleven port operations; the unbounded `Map`; no eviction; the port imported from `contracts`                  |
| Reference `src/core/services/cache.service.ts`                | The 23-operation facade; `add()`'s non-atomic check-then-set and its lock example; `flexible()`'s silent catch    |
| Reference `src/core/services/cache-manager.service.ts`        | `extends Manager<ICacheStore>`; `create{Memory,Null}Driver`; `getDefaultDriver()` reads `config.default`          |
| Reference `src/core/services/cache-store-loader.service.ts`   | The `extend()` + discovery workaround; the duck-type check and silent `continue`                                  |
| Reference `src/core/interfaces/cache-config.interface.ts`     | `ICacheStoreConfig` already carries a `driver` field beside `ttl` and `prefix` — the Key Entry shape, hand-rolled |
| Reference `src/core/constants/defaults.constant.ts`           | `DEFAULT_TTL = 3600`, `DEFAULT_PREFIX = ''`, `DEFAULT_STORE = 'memory'`                                           |
| `apps/academorix/docs/src/adr/0035-contract-packages.md:44`              | "If no, it belongs to the package that owns it. Two packages importing the same type is not" a boundary           |

## Introduction

The Cache Package gives a caller one way to hold a computed or fetched Value under a Key for a bounded time, and one way to swap where that Value is held without changing a call site. It is the first member built on the driver structure ADR-0038 decided, so its shape is the shape thirteen further members inherit.

**Users.**

- **Consumer Author** — writes the code that stores and reads Values.
- **Composition Author** — declares which Driver answers, and its configuration.
- **Driver Author** — writes a Driver for a backend this spec does not ship.
- **Reviewer** — checks this member against the archetype before the next thirteen copy it.

**Business outcome.** A repeated read stops costing what it cost the first time, and the decision about where cached Values live becomes a configuration change rather than a rewrite.

**In scope.** The read, write, removal, expiry, conditional-write, counter and bulk operations of the Cache Surface; compute-on-miss; **tag-scoped invalidation**; **stale-while-revalidate**; **method-level caching and eviction**; the Memory Driver and the Null Driver; driver selection through the keyed binding; key prefixing; the member's conformance to this repository's terms.

**Out of scope.**

- **A Redis Driver** — it needs an external dependency, a catalog entry and a running process, and Requirement 11 requires the suite to need no process but the runner. Revive as its own spec.
- **A browser `storage` Driver and a React entry point** — ADR-0037 Decision 5 admits both shapes, and neither has a consumer in this repository today.
- **CLI commands** (`cache:clear`, `cache:forget`, `cache:table`) — a command is a console capability's shape, and no console member exists. Revive with the `console` member, which owns command registration.
- **Cache event emission** (`cache.hit`, `cache.miss`, …) — it makes this member depend on an events capability that does not exist. Revive when one does.
- **Setting or rotating any secret** — no Driver in scope holds a credential.

**Measurable success.** Criteria 1.1, 1.2 and 1.3 together — a stored Value returns, a miss is reported as a miss, and a stored `undefined` is reported as a hit — are what "this worked" means, because defect 3 shows a cache that fails the third is a cache that recomputes forever while appearing to work. Criterion 7.2 is the second measure: a Memory Driver at its Maximum Entry Count accepts a new Entry without growing.

## Glossary

| Term                         | Definition                                                                                                                                                                                    |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cache Package                | The workspace member at `packages/os/cache`, published as `@stackra/cache`.                                                                                                                   |
| Cache Port Type              | The type the Cache Package's Keyed Token resolves to — the contract every Driver satisfies and every Consumer Author programs against. Spec 013's Port Type, for this capability.             |
| Cache Surface                | The part of the Cache Package's published surface through which a Consumer Author stores, reads, removes and counts. The exact string used after `THE` for operation behaviour below.         |
| Cache Instance               | The instance one Key of the Cache Package's Keyed Provider Definition selects, within one resolver. Spec 013's Keyed Instance, for this capability.                                           |
| Entry                        | One Key, the Value held under that Key, and that Key's Expiry Instant where one was recorded.                                                                                                 |
| Key                          | A non-empty string, after the removal of leading and trailing whitespace, under which one Entry is held.                                                                                      |
| Key List                     | An ordered list of Keys supplied to one bulk operation.                                                                                                                                       |
| Value                        | The thing a Consumer Author stores. The Cache Surface places no constraint on a Value's type beyond what the selected Driver records.                                                         |
| Time To Live                 | A count of seconds, supplied at write time, after which an Entry stops being readable.                                                                                                        |
| Write Instant                | The instant at which the Cache Surface records an Entry.                                                                                                                                      |
| Expiry Instant               | The instant at which an Entry stops being readable, computed from the Write Instant and the Time To Live.                                                                                     |
| Read Result                  | What a read operation returns: whether the Cache Surface held an Entry for the Key, and the Value where one was held. Reporting a hit and reporting a miss are distinguishable outcomes.      |
| Conditional Write            | The operation that stores a Value under a Key only where the Cache Surface holds no Entry for that Key, and reports which happened.                                                           |
| Compute Function             | The function a Consumer Author supplies to the compute-on-miss operation, invoked to produce a Value the Cache Surface does not hold.                                                         |
| Maximum Entry Count          | The number of Entries the Memory Driver holds before storing a further Entry removes one.                                                                                                     |
| Least Recently Used Entry    | Among the Entries one Memory Driver holds, the Entry whose Key the Memory Driver last reported a hit for, or last stored, longest ago.                                                        |
| Key Prefix                   | A string a Key Entry records, prepended to each Key before the selected Driver sees that Key.                                                                                                 |
| Memory Driver                | The Driver the Cache Package ships that holds Entries in the memory of the process that stored them.                                                                                          |
| Null Driver                  | The Driver the Cache Package ships that holds no Entry.                                                                                                                                       |
| Driver                       | Spec 013's term: the Provider Definition that produces the implementation a Key selects.                                                                                                      |
| Driver Configuration         | Spec 013's term: the values one Key Entry records and supplies to that Key's Driver.                                                                                                          |
| Key Entry                    | Spec 013's term: what one Key of a Key Table records — the Token Identity of that Key's Driver, and that Key's Driver Configuration.                                                          |
| Key Table                    | Spec 013's term: the mapping from each Key of a Keyed Provider Definition to that Key's Key Entry.                                                                                            |
| Default Key                  | Spec 013's term: the Key a Keyed Provider Definition records as the one a request supplying no Key selects.                                                                                   |
| Keyed Token                  | Spec 013's term: the Token a Keyed Provider Definition is registered under.                                                                                                                   |
| Keyed Provider Definition    | Spec 013's term: a Provider Definition whose Binding Kind is the keyed binding.                                                                                                               |
| Consumer Author              | The engineer or agent who stores and reads Values at a call site.                                                                                                                             |
| Tag                          | A non-empty string naming a group an Entry belongs to. One Entry may belong to more than one group.                                                                                           |
| Tag Set                      | An ordered, non-empty collection of Tags a Tagged Cache View scopes its Keys by.                                                                                                              |
| Tag Version                  | A value the Cache Instance holds for one Tag, replaced when that Tag is invalidated.                                                                                                          |
| Tag Namespace                | The string derived from the Tag Versions of every Tag in a Tag Set, prepended to each Key a Tagged Cache View records.                                                                        |
| Tagged Cache View            | A view over one Cache Instance whose every operation records and reads Keys under that view's Tag Namespace.                                                                                  |
| Fresh Window                 | The duration after an Entry's Write Instant during which a revalidating request returns the held Value and starts no Revalidation.                                                            |
| Stale Window                 | The duration after an Entry's Fresh Window ends during which a revalidating request returns the held Value and starts one Revalidation.                                                       |
| Revalidation                 | The invocation of a Compute Function that a revalidating request starts without waiting for it, in order to replace a held Value that has left its Fresh Window.                              |
| Revalidation Failure Handler | The function a Composition Author supplies, invoked with the error a Revalidation's Compute Function raised.                                                                                  |
| Invalidation Failure Handler | The function a Composition Author supplies, invoked with the error a method-level eviction raised.                                                                                            |
| Cache Decorator Surface      | The part of the Cache Package's published surface through which a Definition Author marks a method as cached or as evicting. The exact string used after `THE` for decoration-time behaviour. |
| Cache Metadata               | What marking a method as cached records on the declaring class: the Keyed Token to read, the Time To Live, the Tag Set where one is named, and the Key Derivation where one is named.         |
| Eviction Metadata            | What marking a method as evicting records on the declaring class: the Keys or Tag Set to remove, and whether removal precedes invocation.                                                     |
| Cached Method                | A method carrying Cache Metadata.                                                                                                                                                             |
| Key Derivation               | A named function the Cache Metadata records, which produces a Key from a Cached Method's argument list.                                                                                       |
| Interception Surface         | Spec 006's term, reused unchanged: the part of the container's public surface through which an interceptor is created and attached to a composition declaration.                              |
| Feature Registration         | The value the Cache Package's feature-registration operation returns: a Module Declaration recording one Key Contribution per named Cache Instance, recorded among a module's imports.        |
| Cache Instance Declaration   | One named Cache Instance a Feature Registration or a Key Contribution declares — its Key, its Driver and its Driver Configuration.                                                            |
| Module Declaration           | Spec 004's term, reused unchanged: the inert value a module verb returns, recording a module's name, its imports and its providers.                                                           |
| Composition Author           | The engineer or agent who declares which Driver answers and supplies its Driver Configuration.                                                                                                |
| Driver Author                | The engineer or agent who writes a Driver the Cache Package does not ship.                                                                                                                    |
| Workspace Quality Gate       | The repository's combined format-check, lint, type-check, test, build and validation step, run under the task names `.agents/rules/task-vocabulary.md` fixes.                                 |
| Type Checker                 | The TypeScript compiler as configured for this workspace, running in the `typecheck` task or in a type-level test.                                                                            |

## Requirements

### Requirement 1: A stored Value returns, and a miss is told apart from a stored absence

**User Story:** As a Consumer Author, I want a read to tell me whether the Cache Surface held an Entry, so that a Value my code legitimately stores is not mistaken for the absence of one.

#### Acceptance Criteria

1. WHEN a Consumer Author stores a Value under a Key and requests that Key before that Entry's Expiry Instant, THE Cache Surface SHALL return a Read Result reporting a hit and carrying a Value equal to the Value stored.
2. WHEN a Consumer Author requests a Key the Cache Surface holds no Entry for, THE Cache Surface SHALL return a Read Result reporting a miss.
3. WHEN a Consumer Author stores the value `undefined` under a Key and requests that Key, THE Cache Surface SHALL return a Read Result reporting a hit.
4. WHEN a Consumer Author asks whether the Cache Surface holds an Entry for a Key, THE Cache Surface SHALL report the same outcome the Read Result for that Key reports.
5. WHEN a Consumer Author removes a Key the Cache Surface holds an Entry for, THE Cache Surface SHALL report that one Entry was removed.
6. WHEN a Consumer Author removes a Key the Cache Surface holds no Entry for, THE Cache Surface SHALL report that no Entry was removed.
7. WHEN a Consumer Author empties one Cache Instance, THE Cache Surface SHALL report a miss for each Key that Cache Instance held an Entry for.
8. IF a Consumer Author supplies a Key that is empty or consists only of whitespace, THEN THE Cache Surface SHALL reject the operation with a diagnostic naming the operation.

### Requirement 2: Expiry is recorded on the Entry and enforced at read time

**User Story:** As a Consumer Author, I want an Entry to stop being readable once its Time To Live has elapsed, so that a stale Value is not served indefinitely.

#### Acceptance Criteria

1. WHEN a Consumer Author stores a Value with a Time To Live of N seconds, THE Cache Surface SHALL record that Entry's Expiry Instant as the Write Instant advanced by N seconds.
2. WHEN a Consumer Author stores a Value supplying no Time To Live, THE Cache Surface SHALL record that Entry as carrying no Expiry Instant.
3. WHILE an Entry carries no Expiry Instant, THE Cache Surface SHALL report a hit for that Entry's Key.
4. WHEN the Cache Surface reads an Entry whose Expiry Instant has passed, THE Cache Surface SHALL report a miss for that Entry's Key.
5. WHEN the Cache Surface reports a miss for an Entry whose Expiry Instant has passed, THE Cache Surface SHALL release the storage that Entry occupied.
6. IF a Consumer Author supplies a Time To Live that is zero, negative, or not a finite number, THEN THE Cache Surface SHALL reject the operation with a diagnostic naming the supplied Time To Live.
7. WHEN a Consumer Author extends the Time To Live of a Key the Cache Surface holds an unexpired Entry for, THE Cache Surface SHALL record that Entry's Expiry Instant from the instant of the extension and report that one Entry was extended.
8. WHEN a Consumer Author extends the Time To Live of a Key the Cache Surface holds no unexpired Entry for, THE Cache Surface SHALL report that no Entry was extended.
9. WHEN a Consumer Author extends an Entry's Time To Live, THE Cache Surface SHALL report a hit carrying the same Value for that Entry's Key.

### Requirement 3: Compute on miss, once per miss

**User Story:** As a Consumer Author, I want the Cache Surface to run my Compute Function only when it holds nothing, so that the common cache-aside pattern is one call rather than four.

#### Acceptance Criteria

1. WHEN a Consumer Author issues a compute-on-miss request for a Key the Cache Surface reports a hit for, THE Cache Surface SHALL return the held Value and invoke no Compute Function.
2. WHEN a Consumer Author issues a compute-on-miss request for a Key the Cache Surface reports a miss for, THE Cache Surface SHALL invoke the Compute Function once, store the returned Value under that Key with the supplied Time To Live, and return that Value.
3. IF a Compute Function raises an error, THEN THE Cache Surface SHALL store no Entry for that Key and propagate the raised error to the requesting Consumer Author.
4. WHILE one compute-on-miss request for a Key is awaiting its Compute Function on one Cache Instance, WHEN a second compute-on-miss request for that Key arrives at that Cache Instance, THE Cache Surface SHALL invoke no further Compute Function and return the awaited Value to both requests.
5. WHEN a Consumer Author issues a compute-on-miss request whose Compute Function returns `undefined`, THE Cache Surface SHALL store an Entry for that Key and report a hit for that Key on the next request.

### Requirement 4: A Conditional Write and a counter each settle in one operation

**User Story:** As a Consumer Author guarding work that runs once, I want a Conditional Write to tell exactly one of two concurrent callers that it stored the Value, so that a guard written against the Cache Surface holds.

#### Acceptance Criteria

1. WHEN a Consumer Author performs a Conditional Write for a Key the Cache Surface holds no unexpired Entry for, THE Cache Surface SHALL store the Value and report that the Value was stored.
2. WHEN a Consumer Author performs a Conditional Write for a Key the Cache Surface holds an unexpired Entry for, THE Cache Surface SHALL leave the held Entry unchanged and report that no Value was stored.
3. WHILE two Conditional Writes for one Key are in flight on one Cache Instance, THE Cache Surface SHALL report that the Value was stored to exactly one of the two.
4. WHEN a Consumer Author increments a Key the Cache Surface holds no unexpired Entry for, THE Cache Surface SHALL store the increment amount under that Key and return the increment amount.
5. WHEN a Consumer Author increments a Key the Cache Surface holds an Entry carrying a finite number for, THE Cache Surface SHALL store the sum of that number and the increment amount, and return that sum.
6. WHILE two increments of one Key are in flight on one Cache Instance, THE Cache Surface SHALL return two values differing by the second increment amount.
7. IF a Consumer Author increments a Key the Cache Surface holds an Entry carrying a Value that is not a finite number for, THEN THE Cache Surface SHALL reject the operation with a diagnostic naming the Key.
8. WHEN a Consumer Author increments a Key by a negative amount, THE Cache Surface SHALL apply the negative amount and return the resulting number.

### Requirement 5: A bulk operation answers for each Key it was asked about

**User Story:** As a Consumer Author reading twenty Keys, I want one call that returns twenty answers in the order I asked, so that a backend able to batch does so without changing my call site.

#### Acceptance Criteria

1. WHEN a Consumer Author requests a Key List, THE Cache Surface SHALL return one Read Result for each Key in the Key List, in the order the Key List recorded.
2. WHEN a Key List records a Key the Cache Surface holds no unexpired Entry for, THE Cache Surface SHALL return a Read Result reporting a miss at that Key's position.
3. WHEN a Key List records one Key more than once, THE Cache Surface SHALL return one Read Result for each occurrence of that Key.
4. WHEN a Consumer Author requests an empty Key List, THE Cache Surface SHALL return an empty result and read no Entry.
5. WHEN a Consumer Author stores a set of Key and Value pairs with a Time To Live, THE Cache Surface SHALL record one Entry per pair with that Time To Live.
6. IF a Key List records a Key that is empty or consists only of whitespace, THEN THE Cache Surface SHALL reject the operation with a diagnostic naming the position of that Key in the Key List.

### Requirement 6: A Driver is selected by Key, and the member's shape is the archetype's

**User Story:** As a Composition Author, I want to choose where cached Values live by naming a Key in configuration, so that moving from memory to a shared backend changes no call site.

#### Acceptance Criteria

1. THE Cache Package SHALL publish one Keyed Provider Definition whose Keyed Token resolves to the Cache Port Type.
2. THE Cache Package SHALL record one Key Entry for the Memory Driver and one Key Entry for the Null Driver in that Keyed Provider Definition's Key Table.
3. THE Cache Package SHALL declare the Cache Port Type within the Cache Package.
4. THE Cache Package SHALL name the Cache Port Type for the capability the Cache Port Type describes.
5. THE Cache Package SHALL record the Memory Driver's Key as the Default Key.
6. THE Cache Package SHALL place the Memory Driver and the Null Driver in a directory named `drivers`.
7. THE Cache Package's root entry point SHALL publish the Cache Port Type, the Keyed Token, the published types and the errors.
8. IF the Cache Package's root entry point registers an implementation of the Cache Port Type, THEN THE Workspace Quality Gate SHALL report a failure naming that entry point.
9. WHERE a Composition Author contributes a Key Entry for the Cache Package's Keyed Token from a second module, THE Cache Package SHALL select that Key Entry's Driver for that Key.

### Requirement 7: The Memory Driver holds a bounded number of Entries

**User Story:** As a Composition Author running a long-lived process, I want the Memory Driver to have a ceiling, so that caching per-request Keys does not end the process.

#### Acceptance Criteria

1. THE Memory Driver SHALL take a Maximum Entry Count from its Driver Configuration.
2. WHILE the Memory Driver holds a number of Entries equal to its Maximum Entry Count, WHEN a Consumer Author stores a Value under a Key the Memory Driver holds no Entry for, THE Memory Driver SHALL remove the Least Recently Used Entry and then record the new Entry.
3. WHEN the Memory Driver reports a hit for a Key, THE Memory Driver SHALL record that Key as the most recently used.
4. WHEN the Memory Driver records an Entry for a Key, THE Memory Driver SHALL record that Key as the most recently used.
5. WHILE the Memory Driver holds a number of Entries equal to its Maximum Entry Count, WHEN a Consumer Author stores a Value under a Key the Memory Driver holds an Entry for, THE Memory Driver SHALL replace that Entry and remove no other Entry.
6. IF a Composition Author supplies a Maximum Entry Count that is not an integer greater than zero, THEN THE Memory Driver SHALL reject the Driver Configuration with a diagnostic naming the supplied Maximum Entry Count.
7. WHERE a Key Entry for the Memory Driver records no Maximum Entry Count, THE Memory Driver SHALL take the Maximum Entry Count the Cache Package records as its default.
8. WHEN a Consumer Author empties one Memory Driver, THE Memory Driver SHALL hold no Entry and release the storage the removed Entries occupied.

### Requirement 8: The Null Driver holds nothing and refuses nothing

**User Story:** As a Consumer Author writing a test, I want a Driver that accepts every write and holds nothing, so that code paths exercising the Cache Surface run without a backend and without being skipped.

#### Acceptance Criteria

1. WHEN a Consumer Author stores a Value through the Null Driver, THE Null Driver SHALL accept the operation and hold no Entry.
2. WHEN a Consumer Author requests a Key through the Null Driver, THE Null Driver SHALL return a Read Result reporting a miss.
3. WHEN a Consumer Author performs a Conditional Write through the Null Driver, THE Null Driver SHALL report that the Value was stored.
4. WHEN a Consumer Author increments a Key through the Null Driver, THE Null Driver SHALL return the increment amount.
5. WHEN a Consumer Author issues a compute-on-miss request through the Null Driver, THE Null Driver SHALL invoke the Compute Function once and return the returned Value.
6. WHEN a Consumer Author removes a Key through the Null Driver, THE Null Driver SHALL report that no Entry was removed.

### Requirement 9: A Key reaches its Driver prefixed by configuration alone

**User Story:** As a Composition Author running two Cache Instances against one backend, I want each Instance's Keys kept apart by configuration, so that one Instance's Entry is not readable under the other's Key.

#### Acceptance Criteria

1. WHERE a Key Entry records a Key Prefix, THE Cache Surface SHALL prepend that Key Prefix to each Key before the selected Driver records or reads that Key.
2. WHERE a Key Entry records a Key Prefix, THE Cache Surface SHALL report each Key to the Consumer Author without that Key Prefix.
3. WHERE two Key Entries record different Key Prefixes and name one Driver, THE Cache Surface SHALL report a miss for a Key one of the two Cache Instances holds an Entry for and the other does not.
4. THE Cache Package SHALL take each Key Prefix from a Driver Configuration.
5. IF a Key Entry records a Key Prefix that is not a string, THEN THE Cache Package SHALL reject the Driver Configuration with a diagnostic naming that Key.

### Requirement 10: The member joins the workspace on this repository's terms

**User Story:** As a Reviewer, I want this member to be scheduled, versioned and shaped the way every other member is, so that the thirteen members copying it inherit a conforming shape.

#### Acceptance Criteria

1. THE Cache Package SHALL define the task names `build`, `typecheck`, `lint`, `test`, `format`, `format:check` and `clean` in its manifest.
2. THE Cache Package SHALL reference each JavaScript dependency version through a catalog entry.
3. THE Cache Package SHALL declare the `platform` archetype in its manifest.
4. THE Cache Package SHALL carry the `tier:lib` tag in its Turborepo member configuration.
5. THE Cache Package SHALL publish its capability from the `"."` entry point.
6. IF the Cache Package's manifest records a literal version string for a dependency, THEN THE Workspace Quality Gate SHALL report a failure naming that dependency.
7. IF a module within the Cache Package records a product name, a brand name or a project identifier, THEN THE Workspace Quality Gate SHALL report a failure naming that module.

### Requirement 12: A Tag Set invalidates a group in one operation

**User Story:** As a Consumer Author caching data that belongs to more than one group, I want to invalidate every Entry of one group without enumerating Keys, so that a permission change does not leave a stale answer readable.

#### Acceptance Criteria

1. WHEN a Consumer Author stores a Value through a Tagged Cache View, THE Cache Surface SHALL record that Entry under a Key composed of that view's Tag Namespace and the supplied Key.
2. WHILE the Tag Versions of a Tagged Cache View's Tag Set are unchanged since an Entry was recorded through that view, WHEN a Consumer Author requests that Entry's Key through that view, THE Cache Surface SHALL report a hit carrying a Value equal to the Value stored.
3. WHEN a Consumer Author invalidates one Tag, THE Cache Surface SHALL report a miss for each Key recorded through a Tagged Cache View whose Tag Set records that Tag.
4. WHEN a Consumer Author invalidates one Tag, THE Cache Surface SHALL report a hit for each unexpired Key recorded through a Tagged Cache View whose Tag Set records no Tag that invalidation named.
5. THE Cache Surface SHALL derive a Tag Namespace such that two Tag Version sequences that are not equal produce two Tag Namespaces that are not equal.
6. WHEN a Tag Version changes in the Cache Instance a Tagged Cache View reads from, THE Tagged Cache View SHALL derive its Tag Namespace from the changed Tag Version on that view's next operation.
7. WHEN the Cache Instance holds no Tag Version for a Tag, THE Cache Surface SHALL record a Tag Version for that Tag and report a miss for each Key recorded under a Tag Namespace that Tag's previous Tag Version contributed to.
8. WHERE the selected Driver reports the Keys that Driver holds, WHEN a Consumer Author invalidates one Tag, THE Cache Surface SHALL remove each Entry recorded under a Tag Namespace that Tag's previous Tag Version contributed to.
9. THE Cache Surface SHALL record each Tag Version as one Entry of the Cache Instance the Tagged Cache View reads from.
10. IF a Consumer Author supplies a Tag Set recording no Tag, THEN THE Cache Surface SHALL reject the operation with a diagnostic naming the operation.
11. IF a Consumer Author supplies a Tag that is empty or consists only of whitespace, THEN THE Cache Surface SHALL reject the operation with a diagnostic naming the position of that Tag in the Tag Set.

### Requirement 13: A stale Value is served while a fresh one is computed

**User Story:** As a Consumer Author reading a Value that is expensive to compute and tolerable when slightly old, I want a stale Value returned immediately while a fresh one is computed, so that a slow source does not become a slow response.

#### Acceptance Criteria

1. WHEN a Consumer Author issues a revalidating request for a Key the Cache Surface holds an Entry within its Fresh Window for, THE Cache Surface SHALL return the held Value and start no Revalidation.
2. WHEN a Consumer Author issues a revalidating request for a Key the Cache Surface holds an Entry within its Stale Window for, THE Cache Surface SHALL return the held Value and start one Revalidation.
3. WHEN a Consumer Author issues a revalidating request for a Key the Cache Surface holds no Entry within its Stale Window for, THE Cache Surface SHALL invoke the Compute Function, record the returned Value, and return the returned Value.
4. WHEN a Revalidation's Compute Function returns a Value, THE Cache Surface SHALL record that Value under the requested Key with a Fresh Window measured from the instant that Revalidation returned.
5. IF a Revalidation's Compute Function raises an error, THEN THE Cache Surface SHALL invoke the Revalidation Failure Handler with that error and leave the held Entry readable until that Entry's Stale Window ends.
6. THE Cache Surface SHALL record an Entry's Fresh Window on that Entry.
7. WHILE one Revalidation for a Key is in flight on one Cache Instance, WHEN a second revalidating request for that Key arrives at that Cache Instance, THE Cache Surface SHALL start no further Revalidation and return the held Value.
8. IF a Consumer Author supplies a Fresh Window that is not shorter than the Stale Window, THEN THE Cache Surface SHALL reject the operation with a diagnostic naming both durations.
9. WHEN a Consumer Author issues a revalidating request, THE Cache Surface SHALL read one Entry for the requested Key.

### Requirement 14: A method is cached by declaration, and the declaration is inert

**User Story:** As a Definition Author, I want to mark a method as cached where it is declared, so that the caching is visible at the method rather than repeated at every call site — and I want a misconfigured marking to fail at startup rather than to silently stop caching.

#### Acceptance Criteria

1. WHEN a Definition Author marks a method as cached, THE Cache Decorator Surface SHALL record Cache Metadata on the declaring class and leave that method's behaviour unchanged.
2. THE Cache Decorator Surface SHALL record Cache Metadata composed only of values with a Serializable Representation and references to named functions.
3. WHEN the Interception Surface applies the cache interceptor to a Cached Method whose derived Key the Cache Surface holds an Entry for, THE Cache Surface SHALL return the held Value and invoke that Cached Method no times.
4. WHEN the Interception Surface applies the cache interceptor to a Cached Method whose derived Key the Cache Surface holds no Entry for, THE Cache Surface SHALL invoke that Cached Method once and record the returned Value under the derived Key.
5. WHEN the Cache Surface derives a Key from a Cached Method's argument list, THE Cache Surface SHALL derive two Keys that are not equal for two argument lists that are not equal.
6. IF Cache Metadata names a Keyed Token the composition records no Key Entry for, THEN THE Host SHALL report a failure naming that Keyed Token and the declaring class.
7. IF a Cached Method's argument list has no Serializable Representation and that method's Cache Metadata records no Key Derivation, THEN THE Host SHALL report a failure naming that method.
8. WHEN the Interception Surface applies the eviction interceptor to a method carrying Eviction Metadata, THE Cache Surface SHALL remove each Key that Eviction Metadata names after that method returns.
9. WHERE Eviction Metadata records that removal precedes invocation, THE Cache Surface SHALL remove each Key that Eviction Metadata names before invoking that method.
10. IF removing a Key that Eviction Metadata names raises an error, THEN THE Cache Surface SHALL invoke the Invalidation Failure Handler with that error.

### Requirement 15: A service declares its own Cache Instance, in either of two spellings

**User Story:** As a Composition Author for one service, I want to declare that service's own Cache Instance beside the service rather than in a central configuration, so that adding a cluster is a change to the module that needs it.

#### Acceptance Criteria

1. THE Cache Package SHALL publish a feature-registration operation that returns a Module Declaration recording one Key Contribution per Cache Instance Declaration supplied to that operation.
2. THE Cache Package SHALL return from the feature-registration operation a value composed only of values with a Serializable Representation and references to Provider Definitions.
3. WHEN a Composition Author records a Feature Registration among one module's imports, THE Host SHALL resolve each Cache Instance Declaration's Key to that Cache Instance Declaration's Key Entry for a Keyed Resolution Request originating from that module.
4. WHEN a Composition Author records a Key Contribution for the Cache Package's Keyed Token among one module's providers, THE Host SHALL resolve each declared Key to that Key Contribution's Key Entry for a Keyed Resolution Request originating from that module.
5. THE Cache Package SHALL record equal Key Entries for a Feature Registration and a Key Contribution that declare one Key, one Driver and one Driver Configuration.
6. WHEN a Consumer Author issues a Keyed Resolution Request supplying no Key from a module recording a Feature Registration, THE Host SHALL select the Default Key rather than a Key that Feature Registration declares.
7. WHERE a Feature Registration records two Cache Instance Declarations naming one Driver and different Driver Configurations, THE Cache Surface SHALL report a miss for a Key one of those two Cache Instances holds an Entry for and the other does not.
8. WHEN a Cache Instance Declaration declares a Cache Instance, THE Cache Surface SHALL apply that Cache Instance's Key Prefix, Expiry Instant and Tag Namespace behaviour as for a Cache Instance the Cache Package's own Key Table records.
9. IF a Feature Registration records no Cache Instance Declaration, THEN THE Cache Package SHALL reject that Feature Registration with a diagnostic naming the supplied name.

## Non-Functional Requirements

### Requirement 11: Verification, determinism and dependency cost

**User Story:** As a Reviewer, I want the suite to prove expiry and concurrency without waiting or starting anything, so that a green run means what it says.

#### Acceptance Criteria

1. WHEN a maintainer runs the repository's verify command, THE Workspace Quality Gate SHALL report the Cache Package's `format:check`, `lint`, `typecheck`, `test` and `build` tasks as passing.
2. THE Cache Package SHALL take the current instant from an injected dependency.
3. WHEN a test advances the injected instant past an Entry's Expiry Instant, THE Cache Surface SHALL report a miss for that Entry's Key without the test suspending.
4. THE Cache Package SHALL declare no external runtime dependency.
5. WHEN a maintainer runs the Cache Package's test task, THE Cache Package's tests SHALL complete without a process other than the test runner.
6. THE Cache Package SHALL publish a type-level assertion that a Read Result reporting a miss carries no Value.

## Assumptions

Recorded in place of questions, for correction in one pass:

1. **This spec is written against `defineKeyed` as spec 013 designs it, and `defineKeyed` does not exist yet.** Requirement 6 is the only requirement that depends on it; Requirements 1 through 5 and 7 through 11 constrain the Cache Port Type and the two Drivers, which are ordinary TypeScript and buildable today. The practical consequence is that this spec's task plan will order Requirement 6 last and that the member reaches a green `typecheck` before Requirement 6 is implementable. If spec 013's Key Entry shape moves, criterion 6.2 and Requirement 9 move with it and nothing else does.
2. **Time To Live is a count of seconds, matching the reference.** The reference's `DEFAULT_TTL = 3600` and every store signature use seconds. Milliseconds would read more naturally beside `Date.now()` and would have avoided the unit mixing in `flexible()`, but changing the unit makes every configuration from the previous generation silently wrong by a factor of a thousand — a defect with no error message. Seconds, stated once here.
3. **The default Maximum Entry Count is a decision this spec defers to design** (criterion 7.7 requires one to exist and names no number). The reference offers no precedent because it has no ceiling at all.
4. **A miss and a hit are distinguishable outcomes; how is design's choice.** Criteria 1.2 and 1.3 require the distinction and deliberately do not say whether it is a discriminated result object, a sentinel, or a two-value tuple. Naming the mechanism here would be the solution-free rule's exact violation.
5. **Concurrency in criteria 3.4, 4.3 and 4.6 means concurrency within one JavaScript event loop**, which is the only concurrency the Memory Driver can experience. A Driver backed by a shared process has a second concurrency to answer for, and that belongs to that Driver's own spec rather than to this one. Criterion 4.3 is therefore satisfiable by the Memory Driver and is a requirement a Redis Driver must satisfy again by its own means.
6. **`tags`, `flexible`, `pull`, `missing`, `put`, `putMany`, `forget` and `flush` are not in the Cache Surface.** The reference publishes 23 operations of which eight are aliases or compositions of the others; an alias published beside its target is a second name a reader must learn holds no second behaviour. The compositions a caller wants are one line at the call site.
7. **The Cache Port Type is `Cache`.** ADR-0038 Amendment 1 and spec 013 criterion 7.6 require the capability word; this records the resulting name so criterion 6.4 has one checkable answer rather than a rule to re-derive.
8. **Requirement 9's isolation is configuration-level, not tenant-level.** Criterion 9.3 gives two Cache Instances separate Key spaces. It does not make the Cache Package tenant-aware, and it must not: `.agents/rules/workspace-layout.md` and ADR-0024 admit a `packages/os/*` member only where a _different product_ would need it verbatim, and a tenant-aware cache fails that test. Criterion 10.7 reports it. A caller needing per-tenant isolation composes the tenant into the Key or into the Key Prefix it configures.
9. **A Tag Namespace is derived by a collision-resistant digest, not by a truncated non-cryptographic hash.** Criterion 12.5 states the requirement — distinct Tag Version sequences produce distinct Tag Namespaces — and deliberately names no algorithm. The reference used a 32-bit `simpleHash` truncated to eight hex characters, where a collision makes one Tag's invalidation silently invalidate another's, or resurrect entries a rotation had already made unreachable.
10. **A Tag Version's absence fails toward invalidation, not toward a stale read.** Criterion 12.7 makes a missing Tag Version produce a new one and therefore a miss for everything recorded under the old Tag Namespace. The alternative — treating an absent Tag Version as "unchanged" — would serve stale data exactly when the Cache Instance had lost its own bookkeeping.
11. **Criterion 12.8 is an optional-feature criterion because not every Driver can enumerate its Keys.** The Memory Driver can, so it removes the unreachable Entries rather than orphaning them. A Driver that cannot enumerate leaves them to Requirement 7's bound. The reference orphaned unconditionally and documented it as acceptable, which combined with an unbounded store is an unbounded leak.
12. **A Revalidation's failure is reported through a handler rather than raised to the requesting caller.** Criterion 13.5's request has already been answered with a stale Value by the time a Revalidation fails, so there is no caller left to raise to. A handler is what makes the failure observable; the reference's empty `catch` is what makes a permanently failing source indistinguishable from a working one.
13. **Marking a method as cached records metadata and nothing else.** Criteria 14.1 and 14.2 make the decoration inert; the behaviour is supplied by spec 006's Interception Surface reading that metadata. The reference held a module-level mutable `containerRef` set by `setCacheableContainer()`, which ADR-0009 prohibits and which made `@Cacheable` silently disable itself whenever the container was absent or resolution threw. An inert declaration plus an interceptor removes the ambient reference rather than guarding it.
14. **A misconfigured marking fails at Host construction.** Criteria 14.6 and 14.7 turn what the reference degraded silently into a startup failure naming the class. This is the same choice ADR-0038 records for an unregistered driver key, applied one level up.
15. **Requirement 11 keeps its number and its position under Non-Functional Requirements, so requirement numbers are not monotonic in document order.** The three added requirements take 12, 13 and 14 because `design.md` already carries 77 coverage rows and every Property's `Validates:` line keyed to the existing numbers. Renumbering would rewrite all of them to say what the added numbers already say.
16. **Requirement 15 publishes two spellings of one operation, and this is a stated exception to Assumption 6.** Assumption 6 cut eight of the reference's operations because "an alias published beside its target is a second name a reader must learn holds no second behaviour", and Requirement 15 then publishes exactly that: a feature-registration operation recorded among a module's imports, and spec 013's Key Contribution recorded among its providers, producing equal Key Entries by criterion 15.5.

    **Why the exception is taken rather than the rule bent.** The two spellings differ in _where the declaration sits_, not in what it does — imports versus providers — and that difference is load-bearing for diagnostics. Spec 013 criterion 5.3 records "the overriding module's name" when a contributed Key wins, and criteria 5.5 and 5.6 name the colliding modules when two contributions conflict. A Key Contribution among a service's own providers makes that name the service's. A Feature Registration among its imports is a module the Cache Package synthesises, so the same diagnostic names the synthesised module instead. The familiar spelling therefore costs diagnostic precision, and criterion 15.5 is what keeps the two from diverging into two behaviours.

    **What this obliges.** Criterion 15.5 is the criterion that makes this an alias rather than a fork: the moment the two forms can produce different Key Entries, Requirement 15 has two behaviours and Assumption 6's reasoning applies to it unchanged. The design owes a test that compares the two forms' output directly rather than testing each against its own expectation.

17. **A contributed Cache Instance is not second-class.** Criterion 15.8 requires a Cache Instance a service declared to carry the same Key Prefix, expiry and Tag Namespace behaviour as one the Cache Package's own Key Table records. The reference's `forFeature` could not offer this: it registered a driver type globally through `manager.extend` rather than an instance, so a per-service instance with its own prefix was not expressible at all and every consumer shared the manager's stores.

## Amendments

### Amendment 1 — Requirements 12, 13 and 14, against three under-justified exclusions

**Decided:** 2026-09-25, by the repository owner, after the reference implementation was read in full.

The first draft put tag-scoped invalidation and stale-while-revalidate out of scope, did not mention method-level caching at all, and covered per-service instance registration in a single criterion (6.9). All three exclusions were wrong, and they were wrong in three different ways worth distinguishing:

- **Tags** were excluded as "a second namespacing mechanism layered on the first". That is true and is the point: a Key Prefix gives one hierarchy, while an Entry belongs to `products` **and** `featured`. A prefix cannot express N groups per Entry, so there was no substitute for what the exclusion removed.
- **Stale-while-revalidate** was excluded because the reference keeps the Entry's age in a parallel meta Key. That is a criticism of an implementation offered as a reason to drop a capability — two different arguments. Criterion 13.6 fixes the implementation instead.
- **Method-level caching** appeared in neither the in-scope list, the out-of-scope list, nor the assumptions. That is an omission rather than a decision, and this amendment is where it stops being one.
- **Per-service instance registration** had criterion 6.9 and nothing else, which does not match its being the way every service reaches this capability. Requirement 15 gives it the criteria it needs, including the two spellings Assumption 16 records.

**What this amendment does not import.** The capabilities are the reference's; the implementations are not. Nine defects were read in its source, and each is closed by a criterion above rather than reproduced:

| #   | Defect in the reference                                                                                                                                                    | Closed by                                      |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| 1   | `simpleHash` is a 32-bit hash truncated to eight hex characters; a Tag Namespace collision invalidates an unrelated Tag or resurrects rotated Entries                      | 12.5                                           |
| 2   | `TaggedCache.namespaceCache` is per-instance and never invalidated, so a rotation performed elsewhere is invisible and the view keeps serving old Entries                  | 12.6                                           |
| 3   | `TagSet.reset()` orphans Entries by design, with no eviction and `forever()` Tag Versions to reclaim them                                                                  | 12.8, and Requirement 7's bound                |
| 4   | `TagSet.flush()` deletes Tag ids while `TaggedCache.flush()` rotates them — one name, inverted semantics, one file pair                                                    | Requirement 12 publishes one invalidation verb |
| 5   | `TaggedCache` reimplements all 25 surface operations to prepend a prefix                                                                                                   | Requirement 9's prefix layer, reused           |
| 6   | `let containerRef` at module scope, set by `setCacheableContainer()` — a mutable ambient container shared by every Host in the process                                     | 14.1, 14.2                                     |
| 7   | `@Cacheable` falls through uncached when the container is absent or resolution throws, so a misconfigured application is slow rather than broken                           | 14.6, 14.7                                     |
| 8   | `buildKey` derives a Key from `JSON.stringify(args)` with a `catch` falling back to `String(a)`, so two argument lists that fail to serialise collide on `[object Object]` | 14.5, 14.7                                     |
| 9   | `@CacheEvict` swallows every eviction failure — "never break the method call" — leaving stale data with no signal                                                          | 14.10                                          |

Defect 6 is the one worth naming beside the others already in Discovery. It is the **third** form of the same workaround in one package family: `CacheStoreLoader`'s discovery scan, `logger`'s `container-discovery.adapter.ts`, and now a module-level global in a decorator. Three independent reinventions of "reach the container from somewhere that has no reference to it" is the strongest available evidence for ADR-0038's diagnosis, and it is why Requirement 14 makes the declaration inert rather than making the ambient reference safer.

**Risk class is unchanged at standard.** The added requirements broaden the surface without touching money, credentials, personal data or permissions. Criterion 12.3's correctness does bear on a permission change being observed, which Assumption 10 answers by failing toward invalidation.

### Amendment 2 — three citations of a rule file that is not in this repository

**Corrected:** 2026-09-25. **Re-applied the same day** after the first correction was lost — see the note at the end.

This document cited `.agents/rules/module-boundary.md` in its Constraints list and in Assumption 8, and `design.md` carried it as an Applicable Standards row. **That file does not exist here.** `.agents/rules/` holds `README.md`, `concurrent-sessions.md`, `secrets.md`, `task-vocabulary.md`, `versions.md` and `workspace-layout.md` — nothing else. The same is true of `not-built-yet.md`.

`apps/academorix/docs/src/plans/os-package-roadmap.mdx` (around line 318) records why, and had recorded it before this spec was written: both are operator-level global rule sets governing a **different repository**, and three prohibitions sourced from them — "no separate observability service", "no storage SDK", "no OpenFGA, SpiceDB or Cedar" — were deliberately **removed** from this repository's plan on that basis.

**The three citations now point at `.agents/rules/workspace-layout.md` and ADR-0024**, which carry the claim in-repo: a `packages/os/*` member is admitted by "would a _different product_ need this verbatim?", and a hard-coded product or brand value answers that no. Criterion 10.7 is unchanged — only its authority is, from a file that does not resolve to two that do.

**Why this is worth an amendment rather than a silent fix.** An unresolvable reference is worse than none: it reads as though it had been checked. `tools/scripts/doc-standard.mjs` has a `DOC_CONTRACT_UNRESOLVED` diagnostic for exactly this shape in source files — "A reference that does not resolve is worse than none — it reads as if it were checked" — and no equivalent check exists for a spec's Constraints section. That gap is how this survived a full three-document pass and eight agent briefs. The same defect was independently reported by the authors of specs 017, 018 and 019.

**A note on how this amendment was lost once.** The first correction was applied and verified, then vanished: `c4543c8` ("snapshot concurrent sessions' in-progress work") is the only commit touching this file, the amendment text appears in no commit, and the working tree matched that commit afterwards. An edit that is never staged is never a git object, so `git fsck` recovers nothing — precisely the loss `.agents/rules/concurrent-sessions.md` documents under "A precondition that lives in prose is not a precondition". It is recorded here because the content survived only in one session's context, and the next such loss will not.

## Quality Rules Applied To This Document

| Rule                        | How it was applied                                                                |
| --------------------------- | --------------------------------------------------------------------------------- |
| Active voice                | Every criterion's subject is a Glossary term that acts.                           |
| No vague terms              | No banned adjective appears; every bound is a count, a number or a named outcome. |
| No pronouns                 | Nouns are repeated rather than referenced.                                        |
| Consistent terminology      | One name per concept, matching the Glossary, every time.                          |
| Explicit conditions         | Triggers and states are stated, never implied by a requirement title.             |
| Measurable criteria         | Each criterion names an outcome a test can assert without asking a question.      |
| One thought per requirement | No criterion joins two independently testable behaviours.                         |
| No escape clauses           | None appears.                                                                     |
| No absolutes                | Bounded statements throughout; "each" quantifies over a named finite set.         |
| Solution-free               | See the stated exception below.                                                   |
| Prefer positive statements  | Prohibitions are written as rejection behaviours with a named subject and report. |

Two rules carry a stated exception, so a reviewer does not read the exception as a miss.

**Solution-free.** Criterion 6.6 requires the directory name `drivers` and criteria 10.1 and 10.5 require specific task and entry-point names. In each case the name _is_ the externally fixed contract: spec 013 criterion 7.5 fixes `drivers` for fourteen members, `.agents/rules/task-vocabulary.md` fixes the task names Turborepo schedules by, and ADR-0022 fixes the entry point. Spec 013's own Quality Rules section sets this precedent.

**One thought per requirement.** Criterion 2.5 states the release of storage separately from criterion 2.4's report of a miss, although one read performs both. They are separated because a Memory Driver that reports the miss and retains the Entry passes 2.4 and leaks, which is defect 1 in a smaller form.
