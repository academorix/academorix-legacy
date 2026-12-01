# Requirements Document

## Intake

**Problem:** Fourteen platform packages each need to answer "which implementation of this port should answer, given what the configuration says" — and the only shared artefact that answers it resolves by concatenating a string into a method name, constructs with `new` so the chosen implementation cannot take an injected dependency, and lives in a member whose charter forbids being imported by another package's core. Eleven of the fourteen inherit that artefact; the other three rebuilt the same resolution by hand rather than discovering they did not need it. Nothing in this repository lets a configured name select a provider, so each of the fourteen is blocked on either inheriting the artefact or writing a fifteenth answer.

The artefact does not survive its own documentation, either: `support/src/managers/multiple-instance-manager.ts` teaches its class with the worked example `class CacheManager extends MultipleInstanceManager<ICacheStore>`, and the cache package ships `export class CacheManager extends Manager<ICacheStore>` — the base class's own file picks the opposite class from the package it names. A distinction that its authors got wrong in the file defining it is not one an author should have to settle before writing a line, and collapsing it is this spec's Requirement 3.

**Risk class:** standard — one binding kind whose published surface specs 003, 004, 006 and 011 consume and fourteen future members inherit, plus an amendment to a set spec 002 deliberately closed. It is not critical: the members involved are private and unpublished, the binding kind touches no money, credentials, personal data or permissions, holds no persistent state, and loses no data when it is wrong. The near-miss is real and recorded here so it is not re-litigated — "load-bearing for fourteen consumers" is blast radius, and the critical class is about the kind of harm rather than the number of readers. Because the amendment surface is wide, this document is nonetheless written to critical-class discovery depth: each claim under **Current behaviour** carries a Sources row.

**Lifecycle path:** full spec, both review gates — and the design gate is the one that matters, because the configuration shape and the resolution surface are the two decisions fourteen packages inherit verbatim. Deciding them once at design costs one review; deciding them fourteen times costs fourteen, and the fourteen will disagree — the reference tree is the evidence, where fourteen packages produced eleven port spellings and six directory names for one concept.

## Discovery

**Current behaviour:** Nothing in the working tree resolves a named implementation from configuration, and the member that would own the capability is absent — `packages/os/` holds `contracts`, `metadata` and `testing` and no `container`. The artefact this spec replaces is reachable only in git history, at the parked commit `8646ab6`: `packages/os/support/src/managers/` holds two abstract classes, `Manager<TDriver>` exposing `driver(name?)` for one active implementation and `MultipleInstanceManager<TInstance>` exposing `instance(name?)`, `getInstanceConfig(name)` and a `driverKey` for N independently configured instances. Both hold a `Map` cache of resolved instances, both hold a `customCreators` registry populated by `extend(name, creator)` that takes priority over built-ins, both expose `forgetDriver`/`forgetInstance`/`forgetDrivers`, and both resolve by building a method name from the requested name — `` `create${Str.studly(name)}Driver` `` — and throwing `Driver [name] is not supported by [ClassName]` when the lookup misses. Because `create*Driver()` constructs with `new`, an implementation produced this way takes no injected dependency; the previous-generation codebase works around that with `logger/src/core/services/container-discovery.adapter.ts`, a class whose own comment says it exists to hand reporter instances to a manager that is not container-aware.

**The pattern reaches fourteen packages in that codebase, and the three that do not inherit the base class are the strongest evidence for replacing it.** Eleven extend one of the two classes: `Manager<T>` in `cache`, `filesystem`, `hashing`, `logger`, `queue`, `rate-limit` and `realtime`; `MultipleInstanceManager<T>` in `config`, `http`, `redis` and `webhook`. Three more solve the same problem without it — `encryption` with an `EncryptionFactory` holding its own `registry` Map and a `register()` method that is `extend()` renamed, `session` with a `switch (options.driver)` over hard-imported `MemorySessionDriver` and `NullSessionDriver`, and `pubsub` with a plain service taking one driver on a `IPUBSUB_DEFAULT_CONNECTION` token and pushing the selection to whatever binds it. Where the shared base did not fit, its authors rebuilt it rather than finding they did not need it.

**The two classes are not a distinction their own authors could hold.** `support/src/managers/multiple-instance-manager.ts` documents itself with `class CacheManager extends MultipleInstanceManager<ICacheStore>`, while `cache/src/core/services/cache-manager.service.ts` ships `export class CacheManager extends Manager<ICacheStore>` — the file defining the split names the wrong side of it for the package it uses as its example.

**The codebase names the set of implementations six different ways, and the port interfaces add more.** By implementation directory: `drivers/` in `filesystem`, `hashing`, `config`, `encryption`, `pubsub` and `session`; `connectors/` in `queue` and `http`; `backends/` in `rate-limit` and `redis`; `stores/` in `cache`; `reporters/` in `logger`; `destinations/` in `webhook`; and `realtime` has no such directory at all. `drivers` is the only one of the six used by more than two packages. The port type names diverge further still — `ICacheStore`, `IFilesystemDriver`, `IHasher`, `ILogChannel`, `IQueueConnection`, `IRateLimiterBackend`, `IRealtimeConnection`, `IConfigDriver`, `IHttpClient`, `IRedisClient`, `IWebhookDestination` — eleven spellings for one role.

Selection is already configuration-driven in the reference — `cache`'s store loader reads a `driver` field out of each store's options and calls `manager.extend(options.driver, () => store)`.

**Repository topology:** This spec's output lands in `packages/os/container`, published as `@stackra/container`, beside the definition functions spec 002 delivers and the resolver spec 003 delivers. That directory does not exist today. The consumers are the fourteen members that carry the pattern in the reference tree — `cache`, `filesystem`, `hashing`, `logger`, `queue`, `rate-limit`, `realtime`, `config`, `http`, `redis`, `webhook`, `encryption`, `pubsub`, `session` — of which `apps/academorix/docs/src/plans/os-package-roadmap.mdx` schedules `cache`, `queue`, `logger`, `config`, `session` and `realtime` across Waves 2 and 3 and names `rate-limit` and `webhooks` as spec 007's. None of the fourteen exists in this repository yet. Nothing lands in `packages/os/support`; that member is absent from the working tree and stays absent, which is the point of ADR-0038's third context argument.

**Dependencies:** `@stackra/contracts` at `packages/os/contracts` for `Token`, `defineToken` and `Scope` (spec 001, shipped). `@stackra/container`'s definition surface (spec 002, stage `design`) and its resolver (spec 003, stage `requirements`) — both absent from the tree. `@stackra/application`'s `Host` and module composition (spec 004, stage `requirements`). The interception surface (spec 006, stage `requirements`). The registry (spec 011, stage `requirements`). No external package is needed: `pnpm-workspace.yaml` declares a default catalog plus `build`, `docs`, `backend`, `frontend`, `mobile`, `ci`, `quality` and `release` catalogs, and this binding kind adds no entry to any of them.

**Ownership:** `architecture-guardian` owns the placement of the binding kind and the amendment to ADR-0009's and ADR-0037's verb enumerations, and can block on either. `package-steward` owns `@stackra/container`'s export surface and the subpath shape the fourteen consumers import. `docs-governance` owns ADR-0038 and the stale roadmap row noted under **Constraints**. `test-engineer` owns whether the rejection criteria in Requirement 4 are proved at the level they claim. `dependency-steward` owns the catalog, and has nothing to do here by Requirement 10.

**Constraints:** ADR-0038 decides this binding kind and delegates exactly one open choice — the single word for the set of implementations — to this spec. ADR-0009 decisions 1, 4 and 5 fix the `define*` surface, the structural/implementation split and stable string token identities. ADR-0037 Decision 1 requires a new verb to name its family and owning member in the same change, Decision 2 fixes what belongs in the container at all, and Decision 5 fixes import-and-override as the contribution idiom and names the many-adapters-live-at-once case this binding kind serves. ADR-0036 fixes the platform archetype these members share. Spec 002 Requirement 1.6 closes the binding-kind set and Requirement 2 constrains what a structural half may hold. Spec 003 owns lifetimes, caching, child scopes and disposal; spec 004 Requirement 5 owns export-set enforcement and which module's registration wins; spec 006 owns interception; spec 011 Requirement 6 owns static validation of a provider's declared shape. `.agents/rules/versions.md`, `task-vocabulary.md` and `workspace-layout.md` fix catalog-only versions, the seven script names and the `packages/os/<name>` placement and tier tag.

**Three source documents disagree with the premises of this work, and none is worked around here.** `apps/academorix/docs/src/plans/os-package-roadmap.mdx` assigns spec number **013** to `logger`, `metrics`, `health`; that number is taken by this spec, which ADR-0038 names at `.agents/specs/013-keyed-provider-resolution/`, so the roadmap's numbering from 013 onward is stale. ADR-0038 calls `defineKeyed` "a ninth" verb, counting against ADR-0009's eight; ADR-0037's DI-verb family already lists nine including the proposed `defineInterceptor`, so against that table it is a tenth. And ADR-0038's Context says the reference uses **five** words for the set of implementations, counting only the eleven base-class packages' directories; counting the directories of all fourteen gives **six** — `destinations/` in `webhook` is the one the five-word list omits, `backends/` is two packages rather than one because `redis` uses it too, and `drivers/` is six packages rather than two because `filesystem`, `encryption`, `pubsub` and `session` use it as well. The correction strengthens ADR-0038 Decision 5 rather than weakening it, and it is what Assumption 2 below rests on. All three are recorded for `docs-governance` rather than silently reconciled.

**Sources:**

| Source                                                                                                 | What it established                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ls packages/os/`                                                                                      | `packages/os` holds `contracts`, `metadata`, `testing` and a `README.md` — `container` and `support` are both absent                                                                                                                                                                               |
| `node tools/spec/spec-status.mjs --json`                                                               | Specs root is `.agents/specs`; thirteen specs exist; `013-keyed-provider-resolution` is at stage `empty`; no other spec carries this slug                                                                                                                                                          |
| `git ls-tree -r --name-only 8646ab6 \| grep managers/`                                                 | `support/src/managers/` held `index.ts`, `manager.ts`, `multiple-instance-manager.ts` at the parked commit                                                                                                                                                                                         |
| `git show 8646ab6:packages/os/support/src/managers/manager.ts`                                         | `driver(name?)`, the `drivers` Map cache, `customCreators`, `extend`, `forgetDriver`, `forgetDrivers`, and the `create${studly}Driver` dispatch with its `Driver [x] is not supported by [Y]` message                                                                                              |
| `git show 8646ab6:packages/os/support/src/managers/multiple-instance-manager.ts`                       | `instance(name?)`, `getInstanceConfig(name)`, `setDefaultInstance`, the `driverKey` defaulting to `"driver"`, and `forgetInstance`                                                                                                                                                                 |
| `grep -rn "extends Manager<\|extends MultipleInstanceManager<" --include=*.ts` over the reference tree | Eleven packages extend the base: `cache`, `filesystem`, `hashing`, `logger`, `queue`, `rate-limit`, `realtime` extend `Manager<T>`; `config`, `http`, `redis`, `webhook` extend `MultipleInstanceManager<T>`                                                                                       |
| The same grep, port types only                                                                         | Eleven spellings for one role: `ICacheStore`, `IFilesystemDriver`, `IHasher`, `ILogChannel`, `IQueueConnection`, `IRateLimiterBackend`, `IRealtimeConnection`, `IConfigDriver`, `IHttpClient`, `IRedisClient`, `IWebhookDestination`                                                               |
| The same grep, two hits inside `support/src/managers/`                                                 | The base class's own worked example is `CacheManager extends MultipleInstanceManager<ICacheStore>`, and `cache/src/core/services/cache-manager.service.ts` ships `CacheManager extends Manager<ICacheStore>`                                                                                       |
| `encryption/src/services/encryption-factory.service.ts` in the reference tree                          | `EncryptionFactory` holds a private `registry` Map keyed by cipher name and a `register()` method — `extend()` rebuilt by hand, without the base class                                                                                                                                             |
| `session/src/core/services/session-manager.service.ts` in the reference tree                           | `SessionManager` resolves with `switch (options.driver)` over hard-imported `MemorySessionDriver` and `NullSessionDriver` — the same problem, hard-coded                                                                                                                                           |
| `pubsub/src/services/pubsub.service.ts` in the reference tree                                          | `PubSubService` injects one `IPubSubDriver` on the `IPUBSUB_DEFAULT_CONNECTION` token, pushing selection to whatever binds that token                                                                                                                                                              |
| `find … -maxdepth 3 -type d` per package over the reference tree                                       | Six words for the implementation set: `drivers/` in `filesystem`, `hashing`, `config`, `encryption`, `pubsub`, `session`; `connectors/` in `queue`, `http`; `backends/` in `rate-limit`, `redis`; `stores/` in `cache`; `reporters/` in `logger`; `destinations/` in `webhook`; none in `realtime` |
| `logger/src/core/services/container-discovery.adapter.ts` in the reference tree                        | The adapter exists and its own comment states it receives reporter instances from the module factory because the manager cannot reach the container                                                                                                                                                |
| `cache/src/core/services/cache-store-loader.service.ts` in the reference tree                          | Selection is configuration-driven today: a `driver` field per store, registered via `manager.extend(options.driver, () => store)`                                                                                                                                                                  |
| `apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md`                              | Accepted. Decisions 1–5: a fourth binding kind, one verb, `extend()` becomes module composition, keying and interception are different axes, the name `defineKeyed`, and the word choice delegated here                                                                                            |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`                                                   | Decisions 1, 4, 5: the `define*` surface and explicit `inject`, the structural/implementation split, stable string token identities                                                                                                                                                                |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`                                              | Decision 1 (three families; a new verb names its family and owning member), Decision 2 (replaceability), Decision 5 (import-and-override, and the named-registry case)                                                                                                                             |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`                                            | The platform archetype is **binding** today: `core/` plus ecosystem entry points, never `presentation/`                                                                                                                                                                                            |
| `.agents/specs/002-definition-primitives/requirements.md` R1, R2, R5                                   | 1.4 accepts a stated Binding Kind; 1.6 closes the set; 2.3–2.6 fix serializability, round-trip equality and uncalled implementations; 5.1 fixes definition-time inertness                                                                                                                          |
| `.agents/specs/003-container-runtime/requirements.md` R1, R3, R5, R8                                   | Later registration wins within one boundary; the three lifetimes; disposal order and use-after-disposal; boundary visibility and export sets                                                                                                                                                       |
| `.agents/specs/004-application-split/requirements.md` R4, R5                                           | The `Host` builds the module graph before any startup hook; 5.3 decides which module's registration wins for a requesting module                                                                                                                                                                   |
| `.agents/specs/006-provider-interception/requirements.md` Glossary, R3, R9                             | `Interception Surface`, `Match Predicate`, `Underlying Instance`, `Intercepted Instance`; an unmatched dependency resolves unchanged                                                                                                                                                               |
| `.agents/specs/011-ir-and-registry/requirements.md` R5, R6                                             | The registry reports an unreachable reference and a binding kind outside the published set, determined from structural halves alone (6.7)                                                                                                                                                          |
| `apps/academorix/docs/src/plans/os-package-roadmap.mdx` Part 2                                                    | The Wave 2/3 members that consume this, and the stale assignment of number 013 to `logger`, `metrics`, `health`                                                                                                                                                                                    |
| `grep -rn "driver" apps/academorix/docs/src/adr/*.md`                                                             | ADR-0012 uses "database driver" in this spec's sense; ADR-0028 uses "driver" in the ordinary English sense for a workflow's trigger                                                                                                                                                                |
| `grep -n catalog pnpm-workspace.yaml`; `.agents/rules/versions.md`                                     | A default catalog plus eight named catalogs; a literal version in a member is a failure                                                                                                                                                                                                            |
| `.agents/rules/task-vocabulary.md`, `.agents/rules/workspace-layout.md`                                | The seven script names; `packages/os/<name>` is `@stackra/*` with the library tier tag declared in a per-member `turbo.jsonc`                                                                                                                                                                      |

## Introduction

A port with several interchangeable implementations, one of which the configuration names, is the dominant shape of this repository's platform tier — fourteen members carry it in the previous-generation codebase, and the fifteenth will too. The question each of them has to answer is small and identical: given the string `"redis"` in a configuration file, hand me the implementation that string names, built the way that configuration says, and tell me clearly if there isn't one.

The previous generation answered it with inheritance, and paid for it three ways. A configured name became a method name by string concatenation, so a typo survived compilation and surfaced as a runtime message; the implementation it found was constructed with `new`, so it could take no injected dependency and the packages that needed one grew a side-channel to reach the container; and the whole arrangement was invisible to any reader that was not the running program, so no tool could answer "is this configured name registered?" before something asked for it. It also failed to cover its own ground: three of the fourteen packages declined the base class and rebuilt its registry, its dispatch and its cache by hand, which says the shape is real and the inheritance is not carrying it.

This spec replaces that with a fourth kind of container binding. A **Keyed Provider Definition** names a **Keyed Token**, a **Key Table** mapping each **Key** to the **Driver** that answers it and that Key's **Driver Configuration**, and a **Default Key**. The Key Table is structure, so it serializes, round-trips and can be read by a tool that never runs the program — which is what turns "the configured key names nothing" from a runtime string error into a startup failure, and then into a build-time diagnostic. Each Driver is an ordinary Provider Definition, so it gains the lifetime, injection, disposal and interception that specs 002 through 006 already build for every other binding; the container-discovery adapter the reference needed becomes the default behaviour rather than a workaround.

One verb covers both cases the reference split into two base classes, because they were never two things. Where the Key names the implementation directly — a logger channel — each Key's Driver Configuration is empty. Where two Keys name one implementation with different settings — a hot cache and a cold cache both on redis — the Key Table says so and the Container Runtime produces one instance per Key. An author does not choose a shape before knowing which case they have, which matters more than it sounds: the file that defines the two classes documents itself with the wrong one for the package it uses as its example, and the package it names ships the other.

The other deliverable here is a word. The reference used six for one concept across its implementation directories, and eleven more across its port interfaces; fourteen packages are about to inherit whichever this spec picks, in their directory names, their type names, their diagnostics and the sentences their authors write in review. Requirement 7 picks it, requires it and records why.

**Users:**

- **Definition Author** — the engineer or agent writing a Keyed Provider Definition in an `@stackra/*` platform package: the person who writes the Key Table.
- **Driver Author** — the engineer or agent writing one implementation that a Key selects, in the same package or in a package that contributes one.
- **Composition Author** — the engineer or agent declaring the modules that contribute Keys and constructing the Host from them.
- **Consumer Author** — the engineer or agent who resolves a Keyed Token and names a Key at a call site.
- **Definition Reader** — a tool that reads a Key Table without executing the program that declares it: the registry, the compiler, a dependency-graph page.
- **Reviewer** — `architecture-guardian` and `package-steward`, who must see from the definition alone which implementations a port can take and which module contributed each.

**Business outcome:** the fourteen platform packages waiting on this answer inherit one binding kind, one word and one failure story instead of a base class that cannot inject and cannot be validated — and a configured name that names nothing becomes a startup failure a tool can find earlier, rather than a string thrown on the first call.

**In scope:** the fourth binding kind and its addition to the published binding-kind set; the Key Table as structure, with its serialization and round-trip obligations; a Key's Driver as an ordinary Provider Definition of any binding kind; Key selection, the Default Key, laziness and per-Key instance identity, stated as they compose with the lifetimes spec 003 already fixes; per-Key Driver Configuration and the two-Keys-one-Driver case; the failure behaviour for an unregistered Key, an absent Default Key and a Key contributed twice, including which of those a reader can detect without running anything; Key contribution and override across modules; the lifecycle decision about discarding one instance; the single word for the set of implementations; the boundary with interception; and the publishing member's workspace integration.

**Out of scope:**

- **Lifetimes, instance caching, child scopes and disposal mechanics** — spec 003 Requirements 3, 4 and 5 own them. This spec states how keying composes with them and restates none of them.
- **Export-set enforcement and which module's registration wins in general** — spec 004 Requirement 5. Requirement 5 here decides only the Key-level case that rule does not cover.
- **Interception itself** — spec 006. Requirement 8 here fixes the boundary and requires that a keyed entry be interceptable; it specifies no matching, ordering or wrapping.
- **The intermediate representation and the registry's diagnostic vocabulary** — spec 011. Requirement 4 here names which conditions are determinable from structure so the registry can own them; it does not write the registry's criteria.
- **The fourteen consuming packages themselves** — `cache`, `filesystem`, `hashing`, `logger`, `queue`, `rate-limit`, `realtime`, `config`, `http`, `redis`, `webhook`, `encryption`, `pubsub` and `session` each get their own spec. This spec owns the binding kind they share and the word they share, not their ports.
- **Porting `Manager` or `MultipleInstanceManager`** — ADR-0038 rejects it as Alternative 1. The two classes are the behavioural reference for what must still be possible, not code to carry over.
- **A configuration-loading mechanism** — where a Key Table's values come from, and how a `config` member supplies them, is that member's spec. This spec fixes only that Driver Configuration is serializable structure recorded on the definition.
- **Amending ADR-0009's and ADR-0037's verb enumerations, and the stale roadmap numbering** — ADR-0038 records all three as consequences; performing the edits is `docs-governance` work and is not a criterion here.

**Measurable success:** criterion **1.4** holds — a Keyed Provider Definition's Structural Half, Key Table included, survives a serialize-and-read-back round trip as an equal value; criterion **4.1** holds — a Key whose Driver nothing visible declares fails Host construction with an error naming the Key, the Driver's Token Identity and the Key List; criterion **3.3** holds — two Keys naming one Driver with different Driver Configuration produce two distinct instances; and criterion **7.1** holds — one word names the set of implementations across the Container Package's published symbols and diagnostics. These four are the same statements as the criteria they name, not a second measure.

## Glossary

| Term                        | Definition                                                                                                                                                                                                                                                                                                                              |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keyed Definition Surface    | The part of the Container Package's published surface that creates a Keyed Provider Definition and validates it at creation. This is the exact string used after `THE` in the criteria below for definition-time behaviour.                                                                                                             |
| Container Runtime           | Spec 003's term, reused unchanged: the member that registers Provider Definitions, resolves instances from them, applies lifetimes, creates and disposes child scopes, and enforces resolution boundaries. Subject of the resolution-time criteria below.                                                                               |
| Host                        | Spec 004's term, reused unchanged: the running runtime constructed from an application declaration, which builds the module graph before invoking a startup lifecycle hook. Subject of the construction-time validation criteria below.                                                                                                 |
| Interception Surface        | Spec 006's term, reused unchanged: the part of the container's public surface through which an interceptor is created and attached to a composition declaration.                                                                                                                                                                        |
| Container Package           | The workspace member at `packages/os/container`, published as `@stackra/container`, which publishes the Keyed Definition Surface. Absent from the tree today; delivered by specs 002 and 003. Spec 002 calls this same member the _Definition Package_; the two names denote one member.                                                |
| Workspace Quality Gate      | The repository's combined format-check, lint, type-check, test, build and validation step, run under the task names `.agents/rules/task-vocabulary.md` fixes.                                                                                                                                                                           |
| Type Checker                | The TypeScript compiler as configured for this workspace, running in the `typecheck` task or in a type-level test.                                                                                                                                                                                                                      |
| Provider Definition         | Spec 002's term: the value a definition function returns — one binding, described — composed of a Structural Half and an Implementation Half. **Specs 004 and 011 spell this same value `Provider Descriptor`.** This document uses spec 002's spelling throughout; the conflict is recorded in Assumption 1 rather than resolved here. |
| Structural Half             | Spec 002's term: the fields of a Provider Definition that describe the binding, each of which has a Serializable Representation.                                                                                                                                                                                                        |
| Implementation Half         | Spec 002's term: the fields of a Provider Definition that build or tear down the bound thing — a factory function, a disposer, a class reference, a ready value. These stay in memory.                                                                                                                                                  |
| Binding Kind                | Spec 002's term: which of the published kinds a Provider Definition is.                                                                                                                                                                                                                                                                 |
| Published Binding-Kind Set  | The set of Binding Kinds spec 002 Requirement 1.6 closes, to which this spec adds the keyed binding as a fourth member.                                                                                                                                                                                                                 |
| Keyed Provider Definition   | A Provider Definition whose Binding Kind is the keyed binding: one that records a Keyed Token, a Key Table and a Default Key, and selects among its Drivers by Key rather than producing one implementation.                                                                                                                            |
| Keyed Token                 | The Token a Keyed Provider Definition is registered under, and the Token a Consumer Author names to reach the Keyed Provider Definition's Drivers.                                                                                                                                                                                      |
| Key                         | A non-empty string that selects one Key Entry from a Key Table.                                                                                                                                                                                                                                                                         |
| Key Table                   | The mapping from each Key of a Keyed Provider Definition to that Key's Key Entry. Recorded in the Structural Half.                                                                                                                                                                                                                      |
| Key Entry                   | What one Key records: the Token Identity of that Key's Driver, and that Key's Driver Configuration.                                                                                                                                                                                                                                     |
| Driver                      | The Provider Definition that produces the implementation a Key selects. A Driver is a role a Provider Definition plays within a Key Entry, not a separate kind of value: a Driver has a Token, a Binding Kind, an Injection List, a Scope and, where it declares one, a Disposer.                                                       |
| Port Type                   | The type a Keyed Token resolves to — the contract every Driver of that Keyed Token satisfies and every Consumer Author programs against. Named for the capability it describes, never for the role either side plays in a Key Table.                                                                                                    |
| Driver Configuration        | The values recorded on one Key Entry and supplied to that Key's Driver when the Container Runtime produces the instance for that Key. Recorded in the Structural Half, and composed only of values with a Serializable Representation. A Key Entry may record none.                                                                     |
| Default Key                 | The Key a Keyed Provider Definition records as the one a Keyed Resolution Request that supplies no Key selects.                                                                                                                                                                                                                         |
| Keyed Resolution Request    | A request for the instance that one named Key of one Keyed Provider Definition selects, or — where the request supplies no Key — the instance the Default Key selects.                                                                                                                                                                  |
| Keyed Instance              | The instance the Container Runtime produced for one Key of one Keyed Provider Definition within one resolver.                                                                                                                                                                                                                           |
| Key List                    | The Keys a Key Table records, named in ascending order by Key, as included in a diagnostic so that a reader learns which Keys were available at the moment one was refused.                                                                                                                                                             |
| Key Contribution            | The declaration, by one module, of one Key Entry for a Keyed Token that the same module or a module it imports declares. The operation that replaces the reference's `extend(name, creator)` method.                                                                                                                                    |
| Contributing Module         | A module declaration that carries a Key Contribution.                                                                                                                                                                                                                                                                                   |
| Token                       | Spec 002's term: the identity a binding is registered under, carrying a description string and, at the type level, the type it resolves to.                                                                                                                                                                                             |
| Token Identity              | Spec 002's term: the description string a Token was created with. Two Tokens created from equal description strings have equal Token Identity.                                                                                                                                                                                          |
| Injection List              | Spec 002's term: the ordered list of dependencies a Definition Author states for a binding, recorded in the Structural Half as Token Identity strings.                                                                                                                                                                                  |
| Scope                       | Spec 002's and spec 003's term: the lifetime a binding is resolved under, from the set the contracts package declares.                                                                                                                                                                                                                  |
| Child Scope                 | Spec 003's term: a resolver derived from a root resolver or from another Child Scope, carrying its own instance cache for request-lifetime definitions.                                                                                                                                                                                 |
| Disposal                    | Spec 003's term: the operation that invokes the disposers of the instances a resolver constructed and marks that resolver disposed.                                                                                                                                                                                                     |
| Serializable Representation | Spec 002's term: a form composed only of strings, numbers, booleans, null, arrays and plain objects.                                                                                                                                                                                                                                    |
| Definition Author           | The engineer or agent who writes a Keyed Provider Definition and its Key Table.                                                                                                                                                                                                                                                         |
| Driver Author               | The engineer or agent who writes the Provider Definition that one Key selects.                                                                                                                                                                                                                                                          |
| Composition Author          | The engineer or agent who declares the modules carrying Key Contributions and constructs the Host from them.                                                                                                                                                                                                                            |
| Consumer Author             | The engineer or agent who issues a Keyed Resolution Request at a call site.                                                                                                                                                                                                                                                             |
| Definition Reader           | Spec 002's term: a program that reads a Structural Half without executing the application the definition describes.                                                                                                                                                                                                                     |

## Requirements

### Requirement 1: A fourth binding kind whose key table is structure

**User Story:** As a Definition Reader, I want the set of implementations a port can take to be readable as data without running the program, so that a tool can report and validate the set instead of discovering it one failed call at a time.

#### Acceptance Criteria

1. WHEN a Definition Author supplies a Keyed Token, a Key Table and a Default Key, THE Keyed Definition Surface SHALL return a Provider Definition whose Binding Kind records the keyed binding.
2. THE Container Package SHALL include the keyed binding in the Published Binding-Kind Set.
3. THE Keyed Definition Surface SHALL record the Key Table of a Keyed Provider Definition in that Keyed Provider Definition's Structural Half.
4. WHEN a Definition Reader converts the Structural Half of a Keyed Provider Definition to a Serializable Representation and reads that representation back, THE Keyed Definition Surface SHALL report the read-back Structural Half as equal to the Structural Half the Serializable Representation was produced from.
5. THE Keyed Definition Surface SHALL record in each Key Entry the Token Identity of that Key Entry's Driver.
6. WHEN a Definition Author supplies a Key Entry whose Driver is a Provider Definition of any Binding Kind in the Published Binding-Kind Set other than the keyed binding, THE Keyed Definition Surface SHALL accept that Key Entry.
7. WHEN a Definition Author creates a Keyed Provider Definition, THE Keyed Definition Surface SHALL return that Keyed Provider Definition with the Implementation Half of each Driver uncalled.
8. IF a Key Table records a Key that is an empty string, THEN THE Keyed Definition Surface SHALL reject the Keyed Provider Definition with an error naming the Keyed Token's Token Identity.
9. IF a Key Table records no Key Entry, THEN THE Keyed Definition Surface SHALL reject the Keyed Provider Definition with an error naming the Keyed Token's Token Identity.
10. IF a Key Entry records as its Driver a value that is not a Provider Definition, THEN THE Keyed Definition Surface SHALL reject the Keyed Provider Definition with an error naming that Key.
11. IF a Key Entry records as its Driver a Provider Definition whose Binding Kind is the keyed binding, THEN THE Keyed Definition Surface SHALL reject the Keyed Provider Definition with an error naming that Key and stating that a Driver carries one implementation.

### Requirement 2: Selecting a driver by key, and only when asked

**User Story:** As a Consumer Author, I want naming a key to hand me that key's implementation and naming nothing to hand me the default, with the implementations I never name left unbuilt, so that configuring ten drivers does not cost ten connections.

#### Acceptance Criteria

1. WHEN a Keyed Resolution Request names a Key that the Key Table records, THE Container Runtime SHALL return the instance that Key Entry's Driver produces.
2. WHEN a Keyed Resolution Request supplies no Key, THE Container Runtime SHALL return the instance the Default Key's Key Entry selects.
3. WHEN a Host is constructed from a composition declaring a Keyed Provider Definition, THE Host SHALL leave the Implementation Half of each Driver in that Keyed Provider Definition's Key Table uncalled.
4. WHEN two Keyed Resolution Requests within one resolver name two distinct Keys of one Keyed Provider Definition, THE Container Runtime SHALL return a distinct instance for each of those two Keys.
5. WHERE a Key Entry's Driver declares the default lifetime, WHEN two Keyed Resolution Requests within one resolver name that Key, THE Container Runtime SHALL return one instance to both Keyed Resolution Requests.
6. WHERE a Key Entry's Driver declares the transient lifetime, WHEN two Keyed Resolution Requests within one resolver name that Key, THE Container Runtime SHALL return a distinct instance to each Keyed Resolution Request.
7. WHERE a Key Entry's Driver declares the request lifetime, WHEN two Child Scopes derived from one resolver each carry a Keyed Resolution Request naming that Key, THE Container Runtime SHALL return a distinct instance to each of those two Child Scopes.
8. WHEN a Key Entry names a Driver whose Provider Definition the module declaring the Keyed Provider Definition also declares, THE Host SHALL resolve that Key to that Driver's instance whether or not the declaring module lists that Driver's Token in its export set.
9. WHEN a Keyed Resolution Request names a Key whose instance the resolver has already produced, THE Container Runtime SHALL return that instance with the Implementation Half of that Key's Driver uncalled.

### Requirement 3: Configuration per key, so one driver serves two keys

**User Story:** As a Definition Author, I want a key to carry its own configuration and two keys to be able to name one driver, so that a hot cache and a cold cache can both run on redis without writing the redis driver twice or choosing a different base class than the logger did.

#### Acceptance Criteria

1. THE Keyed Definition Surface SHALL record each Key Entry's Driver Configuration in the Keyed Provider Definition's Structural Half.
2. WHEN the Container Runtime produces the instance for a Key, THE Container Runtime SHALL supply that Key Entry's Driver Configuration to that Key Entry's Driver.
3. WHEN two Key Entries of one Key Table record one Driver's Token Identity and record different Driver Configuration, THE Container Runtime SHALL produce a distinct instance for each of those two Keys.
4. WHERE a Key Entry records no Driver Configuration, THE Container Runtime SHALL produce the instance for that Key from that Key Entry's Driver with an empty Driver Configuration.
5. THE Keyed Definition Surface SHALL publish one form for creating a Keyed Provider Definition, applying both to a Keyed Provider Definition whose Key Entries each record a Driver Configuration and to one whose Key Entries record none.
6. IF a Key Entry records a Driver Configuration holding a value that has no Serializable Representation, THEN THE Keyed Definition Surface SHALL reject the Keyed Provider Definition with an error naming that Key and the field holding that value.
7. IF a Key Entry records a Driver Configuration whose type differs from the configuration type that Key Entry's Driver declares, THEN THE Keyed Definition Surface SHALL cause the Type Checker to report an error at that Key Entry.

### Requirement 4: A refused key names itself and the keys that were available

**User Story:** As a Composition Author who has mistyped a configured key, I want the failure to arrive when the host is built, to name the key I asked for and the keys that exist, and to be findable by a tool before that, so that a typo costs a diagnostic rather than a production call.

#### Acceptance Criteria

1. IF a Key Entry names a Driver's Token Identity that no Provider Definition visible to the module declaring the Keyed Provider Definition declares, THEN THE Host SHALL reject the Host construction with an error naming that Key, that Driver's Token Identity and the Key List.
2. IF a Keyed Provider Definition records a Default Key that its Key Table does not record, THEN THE Host SHALL reject the Host construction with an error naming that Default Key, the Keyed Token's Token Identity and the Key List.
3. THE Host SHALL report each failure named in criteria 4.1 and 4.2 before invoking a startup lifecycle hook.
4. IF a Keyed Resolution Request names a Key that the Key Table does not record, THEN THE Container Runtime SHALL reject that Keyed Resolution Request with an error naming that Key, the Keyed Token's Token Identity and the Key List.
5. IF a Keyed Provider Definition records no Default Key and a Keyed Resolution Request supplies no Key, THEN THE Container Runtime SHALL reject that Keyed Resolution Request with an error naming the Keyed Token's Token Identity and the Key List.
6. IF a Keyed Resolution Request names a Key literal that the requested Keyed Token's declared Key Table does not record, THEN THE Keyed Definition Surface SHALL cause the Type Checker to report an error at that Keyed Resolution Request.
7. WHEN the Container Runtime names a Key List in an error, THE Container Runtime SHALL name the Keys in ascending order by Key.
8. WHEN the Host names a Key List in an error, THE Host SHALL name the Keys in ascending order by Key.
9. THE Keyed Definition Surface SHALL make the conditions named in criteria 4.1 and 4.2 determinable from the Structural Halves of a composition's Provider Definitions alone.

### Requirement 5: Contributing a key is module composition, and two contributions are told apart

**User Story:** As a Driver Author in a package that extends another package's port, I want to contribute one key by importing the module that owns the port and adding to it, so that extension is the same operation as every other override rather than a method call on a manager instance.

#### Acceptance Criteria

1. WHEN a Contributing Module declares a Key Contribution for a Keyed Token that a module the Contributing Module imports declares, THE Host SHALL record that Key Entry in the Key Table the Keyed Token resolves to for the Contributing Module.
2. WHEN a Contributing Module declares a Key Contribution for a Key that a module the Contributing Module imports also records, THE Host SHALL resolve that Key to the Contributing Module's Key Entry for a Keyed Resolution Request originating from the Contributing Module.
3. WHEN the Host resolves a Key to a Contributing Module's Key Entry in place of an imported module's Key Entry, THE Host SHALL record the overridden Key Entry's Driver Token Identity and the overriding module's name in the composition the Host reports.
4. THE Keyed Definition Surface SHALL leave the Key Table of a created Keyed Provider Definition holding the Key Entries recorded at creation.
5. IF one module declares two Key Contributions for one Key of one Keyed Token, THEN THE Host SHALL reject the Host construction with an error naming that Key, that module's name and the Keyed Token's Token Identity.
6. IF two modules that neither import one another nor are reached from one another through a declared import each declare a Key Contribution for one Key of one Keyed Token, THEN THE Host SHALL reject the Host construction with an error naming that Key, both module names and the Keyed Token's Token Identity.
7. IF a module declares a Key Contribution for a Keyed Token that neither that module nor a module that module imports declares, THEN THE Host SHALL reject the Host construction with an error naming that module's name and the Keyed Token's Token Identity.

### Requirement 6: One record of a keyed instance, released by the resolver that made it

**User Story:** As a Composition Author, I want a keyed instance to be released by the same disposal that releases every other instance, so that there is one answer to "has this connection been closed" rather than a resolver's answer and a key table's answer.

#### Acceptance Criteria

1. THE Container Runtime SHALL record each Keyed Instance as an instance constructed by the resolver that produced that Keyed Instance.
2. WHEN a resolver that produced a Keyed Instance is disposed, THE Container Runtime SHALL invoke the disposer that Keyed Instance's Driver declares.
3. WHEN a Child Scope that produced a Keyed Instance is disposed, THE Container Runtime SHALL leave the Keyed Instances that the Child Scope's parent resolver produced undisposed.
4. IF a Keyed Resolution Request is issued against a disposed resolver, THEN THE Container Runtime SHALL reject that Keyed Resolution Request with an error naming the Keyed Token's Token Identity, the requested Key and the state of the resolver.
5. WHERE a Consumer Author requires an instance built after an earlier instance for the same Key was released, THE Container Runtime SHALL produce that instance from a Child Scope created after that release.
6. IF the Container Package publishes an operation that releases one Keyed Instance from a resolver that remains undisposed, THEN THE Workspace Quality Gate SHALL report a failure naming that operation.

### Requirement 7: One word for the set of implementations

**User Story:** As a Reviewer reading the fourth of fourteen platform packages, I want the set of interchangeable implementations to be called the same thing in each of them, so that one concept reads as one concept rather than as five that happen to work alike.

#### Acceptance Criteria

1. THE Container Package SHALL name the set of implementations a Key Table selects among "drivers" in each published type name, published operation name and diagnostic the Container Package produces for a Keyed Provider Definition.
2. WHEN the Container Runtime names a Key Entry's implementation in an error, THE Container Runtime SHALL name that implementation a driver.
3. THE Container Package SHALL record in its `AGENTS.md` the word required by criterion 7.1 and the reason that word was chosen.
4. IF a published symbol of the Container Package names the set a Key Table selects among "stores", "connectors", "reporters", "backends" or "destinations", THEN THE Workspace Quality Gate SHALL report a failure naming that symbol.
5. IF a workspace member declares a Keyed Provider Definition and names its set of Drivers with a word other than "drivers", THEN THE Workspace Quality Gate SHALL report a failure naming that member.
6. THE Container Package SHALL require a Keyed Token's Port Type to be named for the capability that Port Type describes.
7. IF a member that declares a Keyed Provider Definition names a Port Type "stores", "connectors", "reporters", "backends", "destinations" or "drivers", in the singular or the plural, THEN THE Workspace Quality Gate SHALL report a failure naming that Port Type.

### Requirement 8: Keying selects; interception wraps

**User Story:** As a Driver Author, I want a keyed implementation to be interceptable exactly like any other provider, so that logging or timing a driver is the interception I already know rather than a second mechanism inside the key table.

#### Acceptance Criteria

1. WHEN an interceptor attached to the composition matches the Provider Definition of the Driver a Key selects, THE Container Runtime SHALL return the value that interceptor produces to a Keyed Resolution Request naming that Key.
2. THE Keyed Definition Surface SHALL supply each Driver's Structural Half to the Interception Surface in the same form as the Structural Half of a Provider Definition of any other Binding Kind.
3. WHEN a Keyed Resolution Request names a Key whose Driver no attached interceptor matches, THE Container Runtime SHALL return the instance that Driver produces unchanged.
4. WHEN an interceptor matches the Provider Definition of a Driver that two Keys of one Key Table select, THE Container Runtime SHALL apply that interceptor to the instance produced for each of those two Keys.
5. IF the Container Package publishes, on the Keyed Definition Surface, an operation that wraps the instance a Key selects, THEN THE Workspace Quality Gate SHALL report a failure naming that operation.

### Requirement 9: The publishing member joins the workspace on this repository's terms

**User Story:** As a Reviewer, I want the keyed binding kind to arrive inside the member that already publishes the other three, shaped like every other member here, so that the checks this repository already runs apply to it without an exception being written for it.

#### Acceptance Criteria

1. THE Container Package SHALL publish the Keyed Definition Surface from the same entry point from which the Container Package publishes the definition functions for the other Binding Kinds in the Published Binding-Kind Set.
2. THE Container Package SHALL define scripts named `build`, `typecheck`, `lint`, `test`, `format`, `format:check` and `clean`.
3. THE Container Package SHALL reference each external dependency through a catalog entry declared in `pnpm-workspace.yaml`.
4. THE Container Package SHALL declare the library tier tag in its Turborepo member configuration.
5. THE Container Package SHALL present the source shape the repository's accepted platform archetype prescribes.
6. THE Container Package SHALL place each test file added by this spec in a `__tests__` directory inside the folder holding the code that test exercises.
7. IF the Container Package pins a literal version for an external dependency, THEN THE Workspace Quality Gate SHALL report a failure naming that dependency.
8. IF a top-level export added by this spec carries no documentation block, THEN THE Workspace Quality Gate SHALL report a failure naming that export.

## Non-Functional Requirements

### Requirement 10: Verification, determinism and dependency cost

**User Story:** As a Reviewer, I want the evidence that the keyed binding kind behaves as written to come from the command everything else here is checked with, and its diagnostics to read the same way twice, so that "it works" means the same thing here as elsewhere and an error message can be compared across two runs.

#### Acceptance Criteria

1. WHEN the repository's `verify` command runs, THE Workspace Quality Gate SHALL report the Container Package's `format:check`, `lint`, `typecheck`, `test` and `build` tasks as passing.
2. THE Container Package SHALL carry, for each rejection criterion in Requirements 1 through 6, at least one test asserting the stated rejection.
3. THE Container Package SHALL carry, for each criterion naming the Type Checker, at least one type-level test asserting the stated Type Checker outcome.
4. WHEN the Container Runtime produces an error for one condition twice from one Keyed Provider Definition, THE Container Runtime SHALL name the same Key List in the same order both times.
5. THE Container Package SHALL produce a Keyed Provider Definition using the external dependencies the Container Package already declares for the other Binding Kinds in the Published Binding-Kind Set.
6. IF a test of the keyed binding kind requires a running process other than the test runner, THEN THE Container Package SHALL report that test as a design finding rather than as a passing test.

## Assumptions

Recorded in place of questions, for correction in one pass:

1. **`Provider Definition` is this document's spelling, and the conflict is real.** Specs 002, 003 and 006 say `Provider Definition`; specs 004 and 011 say `Provider Descriptor` for the same value. The prompt for this spec directs spec 002's spelling and this document uses it throughout, including where it cites spec 004 Requirement 5 and spec 011 Requirement 6. Reconciling the two spellings across five specs is `docs-governance` work and is deliberately not attempted here — picking one silently in a sixth document is how a vocabulary reaches five spellings in the first place.
2. **The word is `drivers`, and the reasoning is recorded so it is not re-opened.** It is the plurality by a wide margin: six of the thirteen reference packages that have an implementation directory already name it `drivers/` (`filesystem`, `hashing`, `config`, `encryption`, `pubsub`, `session`), and no other candidate is used by more than two — `connectors` by two, `backends` by two, `stores`, `reporters` and `destinations` by one each. The base class being replaced says it in every identifier it has (`Manager<TDriver>`, `driverKey`, `create*Driver`), ADR-0012 already uses "database driver" in exactly this sense, and it is the word the surrounding industry uses for an interchangeable implementation selected by configuration. The three rejected alternatives were rejected on collision, which ADR-0036 records this repository having paid for four times: `adapter` collides with ADR-0009's Awilix Engine Adapter, ADR-0036's runtime-adapter entry points and ADR-0037 Decision 5's adapter module; `provider` collides fatally with `Provider Definition` and `defineProvider`; `implementation` collides with spec 002's `Implementation Half`. The one residual cost is that ADR-0028 uses "driver" in the ordinary English sense for whatever triggers a workflow — a prose usage with no directory, type or identifier behind it, judged cheaper than any of the three collisions above.

   ~~The choice binds two surfaces, not one. Requirement 7 covers the implementation directory and the Container Package's own symbols; the fourteen port interfaces (`ICacheStore`, `ILogChannel`, `IQueueConnection`, `IRealtimeConnection`, …) are each that package's domain noun and are deliberately left alone — a cache's port is a store, and renaming it to `ICacheDriver` would rename the thing rather than the role. What Requirement 7 fixes is the word for the **set** a Key Table selects among.~~

   **Superseded by Amendment 1 (2026-09-25).** The paragraph above is kept struck through rather than deleted, because it is the assumption the amendment answers and a reader comparing this document to ADR-0038 will look for it. Criteria 7.6 and 7.7 now bind the Port Type as a third surface: it is named for the **capability** — `Cache`, `Filesystem`, `RateLimiter`.

   **Half of the struck reasoning survived and is why `<Name>Driver` was rejected.** "Renaming it to `ICacheDriver` would rename the thing rather than the role" is correct, and it is the argument against the more uniform answer. What the paragraph got wrong is treating `ICacheStore` and `ICacheDriver` as the only two options: both name a _role_, differing only in which side's role they name, and the capability word names neither. A cache's port is not a store — a store is one way to be a cache, which is precisely what a Key Table selects among.

3. **Discarding one instance is spec 003's disposal, not this binding kind's job** (Requirement 6). The reference's `forgetDriver`/`purge` discard one entry from a private Map and let the next call rebuild it. Here a Keyed Instance is an instance a resolver constructed, so a second discard path would release something the resolver still lists as live, and two records of one instance's state is precisely the bug spec 003 Requirement 5 exists to prevent. The replacement for "give me a fresh one" is a Child Scope (criterion 6.5), which costs the caller one line and is the mechanism already specified. If a consuming package turns out to need per-Key eviction without a scope — a cache invalidating one store, say — that is a finding against this assumption and a reason to reopen Requirement 6.
4. **A Driver may not itself be a Keyed Provider Definition** (criterion 1.11). Nothing among the fourteen packages nests one key table inside another, and allowing it makes "the Keys that were available" ambiguous in exactly the diagnostic this spec exists to improve. Rejecting it is reversible; permitting it and then constraining it is not.
5. **Two unrelated modules contributing one Key is a rejection, not a last-wins** (criterion 5.6). Spec 003 Requirement 1.2 makes later registration win within one boundary and spec 004 Requirement 5.3 makes the imported module win for a requesting module — neither orders two modules with no import relationship, and ADR-0037 Decision 5 names this as the case the import-order rule cannot save. Rejecting is the only answer that does not depend on a declaration order no reader can see at the call site.
6. **A Driver stays private to the module that declares it** (criterion 2.8). A Key Table reaching a Driver the declaring module did not export is deliberate: the Keyed Token is the export, the Drivers behind it are internals. If a consuming package needs a Driver resolvable on its own Token as well, it exports that Token, and this criterion does not stop it.
7. **Criterion 7.5's gate is written before its first subject exists.** No workspace member declares a Keyed Provider Definition today, so the check that word-polices consuming members lands with the first one that does. It is stated as a criterion rather than left to review because ADR-0036 records what happens to a standard nothing checks — ADR-0019 mandated a layout that five packages then ignored.
8. **Driver Configuration is values, not a source.** This spec fixes that a Key Entry's configuration is serializable structure recorded on the definition; where those values come from — a `config` member, an environment read, a literal — is that member's spec. The consequence is that a Key Table whose values must be computed at run time does not fit this binding kind, and that is the shape ADR-0038's revival trigger names.
9. **`defineKeyed` is a DI verb in ADR-0037 Decision 1's family table**, owned by `@stackra/container`. ADR-0038 decides the verb and the member but does not name the family, and Decision 1 requires a new verb to name its family in the same change. Recorded as a gap in ADR-0038 for `docs-governance`, not fixed here.
10. **The spec-numbering conflict is left standing.** `apps/academorix/docs/src/plans/os-package-roadmap.mdx` assigns number 013 to `logger`, `metrics`, `health`; ADR-0038 assigns it to this spec, and the directory exists. A spec's number is permanent once a later document references it, and ADR-0038 already references this one — so the roadmap's table is what changes, by `docs-governance`.

## Amendments

### Amendment 1 — criteria 7.6 and 7.7, extending Requirement 7 to the Port Type

**Decided:** 2026-09-25, by the repository owner.

Requirement 7 fixed one word for **the set** of implementations and for the Container Package's
own published symbols and diagnostics. It did not reach the **Port Type** — the type a Keyed
Token resolves to. ADR-0038's Context counts eleven port-name spellings among the problem it
diagnoses (`ICacheStore`, `IFilesystemDriver`, `IHasher`, `ILogChannel`, `IQueueConnection`,
`IRateLimiterBackend`, `IRealtimeConnection`, `IConfigDriver`, `IHttpClient`, `IRedisClient`,
`IWebhookDestination`), so the ADR's diagnosis was broader than this requirement's remedy, and a
reader comparing the two could not tell whether the gap was a decision or an omission.

**What the criteria settle.** A Port Type is named for the **capability** — `Cache`,
`Filesystem`, `RateLimiter`. Not `ICacheStore`, and not `CacheDriver`.

**Why not `<Name>Driver`.** Both sides of a Key Table reference the Port Type: a Driver Author
implements it, and a Consumer Author programs against it. `driver` names the role one of those
two sides plays, so a Port Type carrying it tells a Consumer Author the wrong thing about what
it is holding. The capability word is the only one true from both sides.

**What stays domain-natural.** A concrete implementation's class name. `RedisCacheStore` is a
name, not a category, and forbidding it would rename fourteen packages' internals to no reader's
benefit. This is why criterion 7.7 is scoped to the Port Type rather than to every exported
symbol: the check this spec's task 8.2 builds applies the rejected-word pattern to directory
names and to `interface` and `type` declarations, and exempts `class` declarations.

**Why additive rather than a rewrite of 7.1.** Criteria 7.1 through 7.5 are cited by this spec's
design coverage table, by Property 21, and by tasks 3.5, 8.1, 8.2, 8.3, 8.4 and 8.5. Renumbering
would break every one of those references to state something the two new criteria state beside
them.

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

Two rules carry a stated exception, so a reviewer does not read the exception as a miss.

**Solution-free.** Criteria 7.1, 7.2, 7.4 and 7.5 require a specific word, and criterion 9.2 requires specific script names. In both cases the name _is_ the externally fixed contract the requirement exists to establish — fourteen packages inheriting one vocabulary, and a task vocabulary Turborepo schedules by exact name. Spec 002 criterion 8.1 sets the same precedent for the five `define*` names.

**Prefer positive statements.** Criteria 6.6 and 8.5 state a prohibition on the published surface as a gate failure rather than as a `SHALL NOT`, which is the rejection-behaviour form the rule asks for: the subject is the Workspace Quality Gate and the behaviour is a named report.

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
| Clause order     | WHEN a payout is requested, WHERE Connect is enabled, THE Ledger SHALL …                            | WHERE Connect is enabled, WHEN a payout is requested, THE Ledger SHALL …                                                                |
