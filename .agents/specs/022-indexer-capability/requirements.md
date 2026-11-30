# Requirements Document

## Intake

**Normalized problem statement.** A record that lives in one store has to be findable through a second, derived copy, and nothing in this repository maintains such a copy. The reference implementation maintains one, but its copy drifts from its source without saying so: a rebuild leaves documents whose source records were deleted, a partial bulk write reports success, and every synchronisation failure becomes a line on standard error. Separately, that package has a `drivers/` directory and nothing that selects among its contents, so the backend it writes to is fixed at the one call that configures it.

**Risk class:** critical — because one Driver in scope reaches a remote store and therefore carries a credential. The skill's table makes credentials a critical-class trigger outright, and this is the one place this spec diverges from spec 014, which called itself standard on the explicit ground that "the Cache Package holds no credential of its own". That ground does not hold here: the Postgres Driver is in scope, so Requirement 8 governs a shape something actually uses rather than one nothing does. The divergence is recorded rather than inherited so that a reader does not read it as an inconsistency between two members of one family.

A second concern reinforces the class without being its cause. **Personal data:** a Document is a copy of a Source Record in a second store that outlives that record unless something removes it, so criterion 1.7 keeps an undeclared property out of the copy and criterion 4.2 removes a copy whose Source Record is gone.

Critical-class discovery depth is met below: every claim under Current behaviour carries a Sources row, and the defect table carries a file-and-line citation per row.

**Commands MUST be defined using defineConsoleCommand from @stackra/console.** Each capability publishes a Command Table (spec 030), and every CLI command the Indexer Package contributes uses that registration mechanism. A command outside that table cannot be invoked, which is the same constraint the keyed binding applies to drivers: there is one registration, and it is total.

**Lifecycle path:** full spec, both review gates. `spec-design` and `spec-tasks` both run.

## Discovery

### Current behaviour

Nothing in this repository indexes anything. `packages/os/` holds `application`, `cache`, `console`, `container`, `contracts`, `ir`, `metadata`, `registry`, `schema` and `testing`. There is no `indexer` member, no consumer of one, and — unlike `cache` — no scaffolded placeholder either.

The reference implementation at `/Users/akouta/Projects/old/!New Folder With Items/indexer` is a working Elasticsearch indexer from the previous-generation codebase, read in full for this document. Its shape:

- `IndexerService` wraps one driver with entity-aware operations: derive a document from a record, write it, remove it, reindex in bulk, ensure the index exists, search, aggregate.
- `EntityIndexer<T>` is the same surface pre-bound to one entity class, injected through `@InjectIndexer(Entity)`.
- `IndexQueryBuilder` is a 551-line fluent builder with roughly 30 query methods.
- `IndexerSubscriber` is a MikroORM `EventSubscriber` that writes and removes documents on `afterCreate`, `afterUpdate` and `afterDelete`.
- `@Indexed()` on a class and `@Searchable()` on a property record the index name and the field mapping through `reflect-metadata`.
- `drivers/` holds exactly one file: `elasticsearch.driver.ts`.

**How a Driver is chosen today: nothing chooses one.** There is no manager base class, no `MultipleInstanceManager`, no resolver, no `extend(name, creator)` and no discovery adapter anywhere in the package. Selection is a four-line static `switch` inside the Nest module — `IndexerModule.createDriver()` at `indexer.module.ts:120-129` — with one arm, `"elasticsearch"`, and a `default` that throws. The union it switches on, `IndexerDriverType` at `indexer-module-options.interface.ts:8`, declares `"elasticsearch" | "postgres"`; the `"postgres"` member has no arm, so configuring it produces `Unknown indexer driver: postgres` at Host construction. The choice is made once, at `forRoot`, and a second driver cannot be contributed at all.

This is worth stating plainly because it is the opposite of what a reader expects from a `drivers/` directory: the directory exists, the plural exists in the type, and the mechanism that would make either mean something does not. `indexer` is the one package in this family with drivers and nothing that selects among them.

The package also has no tests, no `README.md`, no `CHANGELOG.md`, no manifest and no test-runner configuration — only `package.json`, `tsconfig.json` and `src/`. Its sibling `search` has all five.

### Eighteen defects found in the reference, each of which a criterion below closes

Each was read in the source at the cited line, not inferred.

| #   | Defect                                                                                                                                                                                                                                                                              | Where                                                                                                         | Closed by                                               |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| 1   | **The root entry point does not resolve.** `export { IndexerModule } from "./module"` names a directory that does not exist; the file is at `src/indexer.module.ts`, and its own imports (`../constants/tokens.constant`) are written as though it sat one level deeper.            | `src/index.ts:23`, against `src/indexer.module.ts:11-25`                                                      | 10.1, via 014's build criterion                         |
| 2   | **Driver selection is a one-armed `switch` with no resolver**, and the declared `"postgres"` driver has no arm.                                                                                                                                                                     | `src/indexer.module.ts:120-129`, `src/interfaces/indexer-module-options.interface.ts:8`                       | Requirement 6                                           |
| 3   | **The Port Type is `I`-prefixed and role-named** — `IIndexerDriver`.                                                                                                                                                                                                                | `src/interfaces/indexer-driver.interface.ts:26`                                                               | 6.2, 6.3                                                |
| 4   | **The Port is cosmetic: two consumers cast past it to the Elasticsearch client.** `(this.driver as any).client?.search(...)`. The optional chain means a Driver without a `client` field returns an empty result rather than an error.                                              | `src/query-builder/index-query-builder.ts:523`, `:545`, `src/indicators/elasticsearch-health.indicator.ts:65` | 6.10, 9.1                                               |
| 5   | **A partial bulk write reports success.** The Elasticsearch bulk response's per-item error array is never inspected; the method returns `Promise<void>`.                                                                                                                            | `src/drivers/elasticsearch.driver.ts:70-79`                                                                   | 3.6                                                     |
| 6   | **A rebuild leaves tombstones.** `reindex()` bulk-writes the supplied records and removes nothing, so a Document whose Source Record was deleted stays in the Index for the life of that Index.                                                                                     | `src/services/indexer.service.ts:80-101`                                                                      | 4.2                                                     |
| 7   | **Every synchronisation failure becomes a `console.error`.** Three handlers, three identical `catch` blocks, no record kept and no signal to any caller.                                                                                                                            | `src/subscribers/indexer.subscriber.ts:101-106`, `:124-129`, `:143-148`                                       | 5.4, 5.5                                                |
| 8   | **Synchronisation disables itself when wiring is forgotten.** The service is attached after bootstrap by `setIndexerService()`; until then, and forever if the call is omitted, each handler returns at its first line.                                                             | `src/subscribers/indexer.subscriber.ts:87`, `:110`, `:133`, `:54-56`                                          | 5.8                                                     |
| 9   | **A Source Record with no `id` or `_id` is skipped with no record.**                                                                                                                                                                                                                | `src/subscribers/indexer.subscriber.ts:68-71`, used at `:93`                                                  | 5.6                                                     |
| 10  | **Field declarations leak between sibling subclasses.** `Reflect.getMetadata` walks the prototype chain and returns the parent's array; `existing.push(...)` then mutates that array in place, so a field declared on one subclass appears on the parent and on every sibling.      | `src/decorators/searchable.decorator.ts:29-39`                                                                | 1.4                                                     |
| 11  | **Every property of the Source Record reaches the Index.** After mapping the declared fields, the service copies every remaining key of the record into the document, so a property nobody marked as indexed is written to the second store.                                        | `src/services/indexer.service.ts:37-40`, and `src/entity-indexer/entity-indexer.ts:67-69`                     | 1.7                                                     |
| 12  | **A declared field holding `false`, `0` or `""` is overwritten by the raw property.** The guard is `if (!document[key])`, a falsy test where a presence test was meant.                                                                                                             | `src/services/indexer.service.ts:39`, `src/entity-indexer/entity-indexer.ts:68`, `:91`                        | 1.8                                                     |
| 13  | **An undecorated class produces a silent no-op.** Five service operations open with `if (!meta?.indexName) return;`, so indexing a class nobody marked succeeds and writes nothing; `search` returns `{ hits: [], total: 0 }`, which is indistinguishable from a real empty result. | `src/services/indexer.service.ts:30`, `:47`, `:57`, `:77`, `:87`, `:105`                                      | 2.5                                                     |
| 14  | **A mapping conflict surfaces as the backend's error.** `createIndex` calls `putMapping` on an existing index; a field whose declared type changed is refused by the backend, with no diagnostic naming the field or the Index.                                                     | `src/drivers/elasticsearch.driver.ts:27-46`                                                                   | 2.3                                                     |
| 15  | **Credentials travel as literals in module options.** `auth?: { username, password }                                                                                                                                                                                                | { apiKey }`, supplied to `IndexerModule.forRoot(...)` — that is, to a configuration file.                     | `src/interfaces/indexer-module-options.interface.ts:12` | Requirement 8 |
| 16  | **A backend client and an ORM are hard runtime dependencies.** `@elastic/elasticsearch` and `@mikro-orm/core` sit in `dependencies`, so every consumer installs an Elasticsearch client whether or not a Driver uses one; `@mikro-orm/core` is additionally declared as a peer.     | `package.json:22-36`                                                                                          | 10.3                                                    |
| 17  | **Every dependency version is a literal range.**                                                                                                                                                                                                                                    | `package.json:23-31`                                                                                          | 10.1, via 014's catalog criterion                       |
| 18  | **Removing a Document cannot be told from removing nothing.** The driver swallows a 404 and `remove()` returns `void`, so a caller cannot learn whether the Index held the Document Identity.                                                                                       | `src/drivers/elasticsearch.driver.ts:82-88`, `src/interfaces/indexer-driver.interface.ts:49`                  | 3.3, 3.4                                                |

Defect 4 is the one worth naming twice. ADR-0038's whole argument is that fourteen packages reimplement driver resolution badly; `indexer` shows a second failure mode of the same pattern — a package that declares a port, ships one implementation, and then reaches past the port in two places. Its `"postgres"` driver type could never have been implemented, because the query builder and the health indicator both require a value the Elasticsearch client alone provides.

### Three findings about this repository's own records

| #   | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Evidence |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| 19  | **ADR-0038's table of fourteen driver-driven packages omits `indexer`, and the evidence disagrees with the ADR by one.** That count came from grepping the reference for `extends Manager` and `extends MultipleInstanceManager`; `indexer` extends neither and was therefore invisible to the grep, while having a `drivers/` directory and the same port-plus-named-implementations shape. `apps/academorix/docs/src/plans/driver-packages.mdx:160` already records it as "a fifteenth candidate … Confirm or reject before planning it." **This is not the only error in that table, and the others are independent evidence that the table is a grep artefact rather than a survey:** `apps/academorix/docs/src/plans/os-package-roadmap.mdx:317-322` records that the same table "credits `encryption`, `pubsub` and `session` with a manager none of them has, and omits six packages that do extend the base (`http`, `realtime`, `rate-limit`, `webhook`, `filesystem`, `redis`)". Three wrong in one direction, six plus `indexer` wrong in the other. This spec is the confirmation `driver-packages.mdx` asked for; amending the ADR is not this spec's to do, and is recorded here so the next reader works from the tree rather than the table. |
| 20  | **`indexer` is not an ADR-0007 `packages/os/*` member.** `apps/academorix/docs/src/plans/os-package-roadmap.mdx:326-330` states it directly: "it is not an ADR-0007 member and has no spec here." Creating `packages/os/indexer` therefore requires an ADR-0007 amendment, recorded as Assumption 12.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 21  | **Two rules cited in this spec's brief do not exist in this repository, and this document cites neither.** `ls .agents/rules/` returns `README.md`, `concurrent-sessions.md`, `secrets.md`, `task-vocabulary.md`, `versions.md` and `workspace-layout.md` — there is no `not-built-yet.md` and no `module-boundary.md`. `apps/academorix/docs/src/plans/os-package-roadmap.mdx:317-323` records why: both are operator-level global rule sets governing a different repository, and three prohibitions sourced from them were deliberately removed from this repository's plan on that basis. **Consequence for this document:** no criterion, Out-of-scope entry or Constraints row below cites either file, and the driver-scope decision that would have rested on one is re-derived from in-repository grounds instead — `.agents/rules/versions.md` on catalog entries, criterion 11.2 on processes, and the catalog entry at `pnpm-workspace.yaml:45`. Assumption 13 records the re-derivation. An unresolvable citation is worse than none, because it reads as though it had been checked.                                                                                                                                                |

### Repository topology

- `packages/os/indexer/` — this member, scope `@stackra/indexer`, tag `tier:lib`, archetype `platform`. Absent today; subject to finding 20.
- `packages/os/cache/` — the first member of this family, and the worked reference this spec cites rather than restates.
- `packages/os/container/` — publishes the definition verbs this member composes with.
- `packages/os/console/` — exists, so the `index:rebuild` and `index:status` commands have a home; spec 030 owns command registration, which is why Out of scope defers them rather than declaring them homeless.
- `apps/academorix/docs/src/plans/driver-packages.mdx` — the shared structure; `:160` is where this member's candidacy is recorded.

### Dependencies

- `@stackra/container` publishes `defineToken`, `defineValue`, `defineClass`, `defineFactory`, `defineProvider`, `Scope` and the decorators today. `packages/os/container/src/` holds `decorators`, `deferred`, `definition`, `engine`, `errors`, `identity`, `interception` and `structure`, and **no `keyed/` directory**: `defineKeyed` and `contributeKeys` do not exist. Spec 013 owns them and is unimplemented. Assumption 1 records the consequence.
- `packages/os/cache` is at stage `design`, unimplemented, so the archetype this member conforms to exists as two documents rather than as a member.
- The Memory Driver and the Null Driver require no external dependency, so neither adds a catalog entry.
- The Postgres Driver requires a database client, and **the catalog entry already exists**: `pnpm-workspace.yaml:45` pins `"@mikro-orm/postgresql": ^6.5.0`. This spec adds no catalog entry, which is part of why the Postgres Driver is the Driver in scope and the four search engines are not — each of those would add one, and `.agents/rules/versions.md` treats that as a deliberate act.
- `pnpm-workspace.yaml` declares **no `@nestjs/*` catalog entry**, which is the in-repository reason the `nestjs/` entry point is out of scope.
- Criterion 10.3 requires each Driver's dependency to be an optional peer dependency, so a consumer using only the Memory Driver or the Null Driver installs none of them.

### Ownership

- `package-steward` — the member's layout, barrels and export subpaths.
- `architecture-guardian` — the ADR-0007 amendment finding 20 names, the ADR-0035 placement in criterion 6.2, and the tier boundary.
- `spec-author` for spec 013 — the `defineKeyed` vocabulary Requirement 6 rests on.
- `test-engineer` — Requirement 11.
- The repository owner — the scope decisions recorded in Out of scope, and findings 19, 20 and 21.

### Constraints

- ADR-0038 and its Amendment 1 — driver resolution is a keyed binding; the Port Type is named for the capability.
- Spec 013, criteria 7.1–7.7 — the word `drivers`, and the Port Type naming gate.
- Spec 013 Requirement 5 — the Key Contribution, which is how a Driver this spec does not ship is added later without a change to the Indexer Port Type.
- ADR-0006 — MikroORM over the connection Encore provides, and raw SQL as the approved escape hatch for "database-specific indexes, extensions" (`0006-orm-direction.md:33`). This is what makes a relational Driver an extension of infrastructure already present rather than a new external system.
- `.agents/rules/versions.md` — a catalog entry is a deliberate act, which is the ground on which the four search-engine Drivers are out of scope and the Postgres Driver is not.
- Spec 014 — the worked first member of this family. Requirements 6 and 10 of that document are cited by this one rather than repeated.
- ADR-0036 — the `platform` archetype.
- ADR-0037 Decision 5 — the root export binds nothing.
- ADR-0035 — a type belongs to the package that owns it.
- ADR-0007 — the `packages/os/*` member list, which does not yet include this member.
- ADR-0006 — MikroORM integration belongs to an `orm` member, which is why Requirement 5 takes an inert event rather than an ORM subscriber.
- `.agents/rules/secrets.md` — no secret value in a file, test, fixture, log or message; and no speculative in-repo secret-loading convention.
- `.agents/rules/versions.md`, `.agents/rules/task-vocabulary.md`, `.agents/rules/workspace-layout.md`.

### Sources

| Source                                                                                                  | Fact it established                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ls packages/os/`                                                                                       | Ten members; no `indexer`, and no scaffolded placeholder for one                                                                                                                                                                                                          |
| `find` over the reference package                                                                       | 25 files; `drivers/` holds one file; no manager, no resolver, no tests, no `README.md`, no manifest                                                                                                                                                                       |
| Reference `src/indexer.module.ts:120-129`                                                               | Driver selection is a static one-armed `switch`; nothing else in the package selects                                                                                                                                                                                      |
| Reference `src/interfaces/indexer-module-options.interface.ts:8`, `:12`                                 | `"elasticsearch"                                                                                                                                                                                                                                                          | "postgres"` declared with one implemented; credentials as literals in module options |
| Reference `src/interfaces/indexer-driver.interface.ts:26-65`                                            | The eleven port operations, and the `IIndexerDriver` name                                                                                                                                                                                                                 |
| Reference `src/services/indexer.service.ts:30-101`                                                      | The five silent `return`s; the undeclared-property copy; the falsy guard; the tombstone-leaving rebuild                                                                                                                                                                   |
| Reference `src/decorators/searchable.decorator.ts:29-39`                                                | The prototype-chain array mutation                                                                                                                                                                                                                                        |
| Reference `src/subscribers/indexer.subscriber.ts:54-148`                                                | The post-bootstrap wiring, the three `console.error` handlers, the silent missing-identity skip                                                                                                                                                                           |
| Reference `src/query-builder/index-query-builder.ts:523`, `:545`                                        | The query surface bypasses the port and calls the Elasticsearch client directly                                                                                                                                                                                           |
| Reference `src/drivers/elasticsearch.driver.ts:27-46`, `:70-88`                                         | The mapping-conflict path; the uninspected bulk response; the swallowed 404                                                                                                                                                                                               |
| Reference `package.json:22-36`                                                                          | Hard dependencies on a backend client and an ORM; literal version ranges                                                                                                                                                                                                  |
| Reference sibling `search/src/core/index.ts`, `search/src/core/interfaces/search-config.interface.ts:1` | `search` is 141 lines of stubs; `ISearchConfig` is an empty interface; the two commands' bodies are `// In production:` comments                                                                                                                                          |
| `packages/os/container/src/` and `src/index.ts`                                                         | No `keyed/` directory; `defineToken`, `Scope` and the definition verbs are what is published today                                                                                                                                                                        |
| `apps/academorix/docs/src/plans/driver-packages.mdx:160`                                                           | `indexer` is recorded as a fifteenth candidate, to be confirmed or rejected                                                                                                                                                                                               |
| `apps/academorix/docs/src/plans/os-package-roadmap.mdx:317-330`                                                    | `not-built-yet.md` and `module-boundary.md` govern a different repository and three prohibitions sourced from them were removed from this repository's plan; ADR-0038's reference table also miscredits three packages and omits six; `indexer` is not an ADR-0007 member |
| `ls .agents/rules/`                                                                                     | Six files, none of them `not-built-yet.md` or `module-boundary.md`                                                                                                                                                                                                        |
| `pnpm-workspace.yaml:45`, and a grep of that file for `nestjs`                                          | `"@mikro-orm/postgresql": ^6.5.0` is an existing catalog entry; there is no `@nestjs/*` catalog entry                                                                                                                                                                     |
| `apps/academorix/docs/src/adr/0006-orm-direction.md:22-33`                                                         | MikroORM runs over the connection Encore provides; raw SQL is the approved escape hatch for database-specific indexes and extensions                                                                                                                                      |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                                                           | The member list names neither `indexer` nor `search`, so the boundary between them is not pre-decided                                                                                                                                                                     |
| `apps/academorix/docs/src/adr/0038-…md`, Amendment 1                                                               | The Port Type is named for the capability; the fourteen-member table's provenance                                                                                                                                                                                         |
| `.agents/specs/014-cache-capability/requirements.md`                                                    | The archetype's Requirements 6 and 10, cited by this document's Requirements 6 and 10                                                                                                                                                                                     |

## Introduction

The Indexer Package gives a caller one way to keep a derived, queryable copy of a set of records, and one way to change where that copy lives without changing a call site. A Source Record is the authority; a Document is the copy; the Index is the set of Documents under one name. The package's job is to make the copy correct — to declare what of a Source Record becomes a Document, to shape the Index before Documents land in it, to write and remove Documents, to rebuild an Index so that it holds what the Source Records hold and nothing else, and to say so out loud when any of that fails.

It is the second member built on the structure ADR-0038 decided, after `cache`. What that structure fixes — the keyed binding, the word `drivers`, the capability-named Port Type, the root export that binds nothing, the workspace conformance terms — this document cites from spec 014 rather than restating, so that the two members cannot drift into two structures. What this document states is what is peculiar to keeping a derived copy correct.

Console commands for the Indexer Package are registered via defineConsoleCommand (spec 030), placing command family files in `src/core/commands/` with one file per family and `command-table.ts` as the frozen assembly. The reference's commands `index:rebuild` and `index:status` would be contributed that way, in a scope that defines the retention policy they rely on.

**Users.**

- **Definition Author** — marks a class as indexed and declares which of its properties become fields.
- **Consumer Author** — writes, removes and rebuilds at a call site.
- **Composition Author** — declares which Driver answers, and its configuration.
- **Driver Author** — writes a Driver for a backend this spec does not ship.
- **Reviewer** — checks this member against the archetype the `cache` member establishes.

**Business outcome.** A derived copy of a record set stops drifting from its source without anyone noticing, and the decision about where that copy lives becomes a configuration change rather than a rewrite.

**In scope.** Deriving a Document from a Source Record by declaration; the Index Shape and the operations that create, compare and remove an Index; writing, replacing and removing one Document; writing a Write Batch with a per-Document outcome; rebuilding an Index against a set of Source Records; automatic synchronisation from a Source Change Event with a recorded failure; readiness reporting through the Port Type; the Memory Driver, the Null Driver and the Postgres Driver; the Driver Conformance Suite; driver selection through the keyed binding; the Driver Configuration shape for a credential; the member's conformance to this repository's terms.

**The Indexer Port Type is backend-neutral, and that is a requirement rather than a preference.** No criterion below states a property of the Indexer Port Type in terms of a backend, and criterion 6.10 gates it. Which backend answers is a Key Entry — a scope decision this spec makes for Wave 0 and a later spec can extend without touching the Port Type or a call site. Criterion 6.9 is what keeps that reversible.

**Out of scope.**

- **Querying an Index by relevance** — the boundary between this member and a `search` member. **The Indexer Package owns the Index as a maintained artefact; retrieval by relevance is the `search` capability's.** ADR-0007's member list names neither `indexer` nor `search`, so nothing in this repository pre-decides where the line falls, and this spec draws it — from the two reference trees rather than from a rule. The evidence: the reference's query surface is not portable at all. `IndexQueryBuilder` bypasses the Port and calls `(this.driver as any).client.search(...)` at lines 523 and 545, so each of its roughly 30 methods is one backend's query language wearing a method name — and a Driver whose backend does not speak that language returns an empty result rather than an error, because the cast is followed by an optional chain. A query surface that is a renaming of one backend's DSL cannot be a Port Type; designing one that can is a spec's worth of work rather than a requirement of this one. The reference's own `search` package is not that work: it is 141 lines in which `ISearchConfig` is an empty interface and both command bodies are `// In production:` comments, so there is nothing there to defer to yet. That emptiness is itself the finding, and it is why this boundary is a decision recorded here rather than a reading taken off the reference.
- **Per-field analyzers, relevance boosts and scoring configuration** — these exist to serve retrieval by relevance and travel with it. The Index Shape in scope records a field's name and its type, which is what writing a Document requires.
- **A Typesense, Meilisearch, OpenSearch or Elasticsearch Driver — not shipped in this spec, and not forbidden.** This is **this spec's own scope decision**, on two in-repository grounds: each of the four requires a running process that criterion 11.2 keeps out of the test task, and each requires a new catalog entry, which `.agents/rules/versions.md` treats as a deliberate act rather than a detail. Neither ground is a property of the capability, which is why this is a boundary with a revival trigger rather than a prohibition. **Adding one later is a Key Contribution** in the sense of spec 013 Requirement 5: one Key Entry declared in the module that needs it, naming that Driver and its Driver Configuration. It changes no criterion of the Indexer Port Type, no published type, and no call site — criterion 6.10 is what obliges that to remain true, and criterion 6.9 is the mechanism. **Revival trigger:** a consumer whose Index needs retrieval characteristics the shipped Key Entries do not provide, at which point the work is that Driver's own spec plus a Key Entry, and no amendment here.
- **Porting the reference's Elasticsearch Driver** — this is the finding the brief asked to be raised rather than absorbed. The reference's one working Driver belongs to the family the bullet above defers, and it is additionally unportable on its own terms: two of its consumers cast past the Port to reach its client (defect 4). **Nothing of the reference's driver layer carries over**, and the three Drivers in scope are written from nothing.
- **A NestJS entry point** — two in-repository reasons. `pnpm-workspace.yaml` declares **no `@nestjs/*` catalog entry**, and `.agents/rules/versions.md` requires a catalog entry before a dependency, so a `nestjs/` subpath cannot be built here without first adding one. And the reference's entire composition shape (`IndexerModule.forRoot`, `registerAsync`, `forFeature`, `@InjectIndexer`) is the mechanism ADR-0038 replaces with `defineKeyed` plus module composition, so the subpath would publish the thing this member exists to stop using. Criterion 10.2 gates it.
- **A React entry point** — ADR-0037 Decision 5 admits the shape, and no consumer in this repository needs it.
- **Console commands (`index:rebuild`, `index:status`)** — `packages/os/console` exists, and spec 030 owns command registration. The capability is Requirement 4's; the command over it belongs to the spec that owns commands.
- **Binding the Source Change Event to an ORM's subscriber interface** — ADR-0006 gives MikroORM integration to an `orm` member. Requirement 5 takes an inert event so that the binding is that member's one file rather than this member's dependency.
- **Setting, rotating or reading any credential value** — a human's job under `.agents/rules/secrets.md`. The Postgres Driver is in scope and needs one, so Requirement 8 governs how a Driver Configuration **names** a credential; the value itself never enters this repository.

**Measurable success.** Three criteria, and the reason each is the measure rather than a restatement:

- **Criterion 1.7** — a property no Field Declaration names is absent from the derived Document. Defect 11 is the reference copying every remaining key into the second store, so this is the criterion that decides whether the copy is the one that was declared.
- **Criterion 4.2** — a rebuild removes each Document whose Document Identity no supplied Source Record carries. Defect 6 is a rebuild that only adds, so this is the criterion that decides whether "rebuild" means what the word means.
- **Criterion 5.4** — a refused synchronisation write is recorded as a Synchronisation Failure. Defect 7 is three `console.error` calls, so this is the criterion that decides whether drift is observable at all.

## Glossary

| Term                        | Definition                                                                                                                                                                                                                             |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Indexer Package             | The workspace member at `packages/os/indexer`, published as `@stackra/indexer`.                                                                                                                                                        |
| Indexer Port Type           | The type the Indexer Package's Keyed Token resolves to — the contract every Driver satisfies and every Consumer Author programs against. Spec 013's Port Type, for this capability.                                                    |
| Indexer Surface             | The part of the Indexer Package's published surface through which a Consumer Author writes, removes, rebuilds and reports on an Index. The exact string used after `THE` for operation behaviour below.                                |
| Indexer Declaration Surface | The part of the Indexer Package's published surface through which a Definition Author marks a class as indexed and marks a property as an Indexed Field. The exact string used after `THE` for declaration-time behaviour below.       |
| Synchronisation Surface     | The part of the Indexer Package's published surface that consumes a Source Change Event and writes or removes the corresponding Document. The exact string used after `THE` for synchronisation behaviour below.                       |
| Indexer Instance            | The instance one Key of the Indexer Package's Keyed Provider Definition selects, within one resolver. Spec 013's Keyed Instance, for this capability.                                                                                  |
| Source Record               | The record held in an authoritative store, from which one Document is derived. The Indexer Package reads a Source Record and never writes one.                                                                                         |
| Document                    | The derived copy of one Source Record held in an Index: an ordered set of fields, one per Field Declaration of that Source Record's class.                                                                                             |
| Document Identity           | A non-empty string, after the removal of leading and trailing whitespace, under which one Document is held in one Index.                                                                                                               |
| Index                       | The set of Documents one Index Name names, together with that Index's Index Shape.                                                                                                                                                     |
| Index Name                  | A non-empty string, after the removal of leading and trailing whitespace, naming one Index.                                                                                                                                            |
| Index Shape                 | The set of Field Mappings an Index records, which the selected Driver uses to store each Document's fields.                                                                                                                            |
| Field Mapping               | One field of an Index Shape: the Index Field Name and the Field Type under which one Field Declaration's values are stored.                                                                                                            |
| Index Metadata              | What marking a class as indexed records on that class: the Index Name, and the Index Shape options the Definition Author supplied.                                                                                                     |
| Field Declaration           | What marking a property as an Indexed Field records on the declaring class: the property's name, the Index Field Name where one was supplied, and the Field Type.                                                                      |
| Indexed Field               | A property carrying a Field Declaration.                                                                                                                                                                                               |
| Index Field Name            | The name under which one Field Declaration's values are written into a Document. Where a Field Declaration records none, the property's own name.                                                                                      |
| Field Type                  | The kind of value one Field Mapping stores, from the set the Indexer Package publishes.                                                                                                                                                |
| Document Projection         | The derivation of one Document from one Source Record, performed by applying that Source Record's class's Field Declarations.                                                                                                          |
| Write Batch                 | An ordered list of Document Identity and Document pairs supplied to one write operation.                                                                                                                                               |
| Rebuild                     | The operation that leaves an Index holding one Document per Source Record in a supplied set, and no other Document.                                                                                                                    |
| Rebuild Batch Size          | A count of Source Records a Rebuild reads in one group.                                                                                                                                                                                |
| Source Change Event         | The inert value the Synchronisation Surface consumes, recording the class of one Source Record, that Source Record's Document Identity, that Source Record's field values, and which of creation, modification or deletion occurred.   |
| Synchronisation Failure     | What the Synchronisation Surface records when a Source Change Event does not reach the Index: the Index Name, the Document Identity where one was present, the Source Record's class, and the reason the write or removal was refused. |
| Readiness                   | Whether the selected Driver accepts a readiness request from the Indexer Surface, and any condition the selected Driver reported short of refusal.                                                                                     |
| Readiness Timeout           | A count of milliseconds, recorded in a Driver Configuration, after which an unsettled readiness request is reported as a refusal.                                                                                                      |
| Memory Driver               | The Driver the Indexer Package ships that holds Documents in the memory of the process that wrote them.                                                                                                                                |
| Null Driver                 | The Driver the Indexer Package ships that holds no Document.                                                                                                                                                                           |
| Postgres Driver             | The Driver the Indexer Package ships that holds Documents in a PostgreSQL database, using that database's trigram and full-text indexing. A Driver's name, not a property of the Indexer Port Type — see the Quality Rules note below. |
| Driver Conformance Suite    | The set of behavioural checks the Indexer Package publishes, which a Driver that holds Documents satisfies to be usable behind the Indexer Port Type. The Null Driver is outside its subject, holding no Document by definition.       |
| Maximum Document Count      | The number of Documents the Memory Driver holds across its Indexes before a further write is refused.                                                                                                                                  |
| Credential Reference        | A value recorded in a Driver Configuration that names a credential without carrying that credential's value.                                                                                                                           |
| Driver                      | Spec 013's term: the Provider Definition that produces the implementation a Key selects.                                                                                                                                               |
| Driver Configuration        | Spec 013's term: the values one Key Entry records and supplies to that Key's Driver.                                                                                                                                                   |
| Key Entry                   | Spec 013's term: what one Key of a Key Table records — the Token Identity of that Key's Driver, and that Key's Driver Configuration.                                                                                                   |
| Key Table                   | Spec 013's term: the mapping from each Key of a Keyed Provider Definition to that Key's Key Entry.                                                                                                                                     |
| Default Key                 | Spec 013's term: the Key a Keyed Provider Definition records as the one a request supplying no Key selects.                                                                                                                            |
| Keyed Token                 | Spec 013's term: the Token a Keyed Provider Definition is registered under.                                                                                                                                                            |
| Keyed Provider Definition   | Spec 013's term: a Provider Definition whose Binding Kind is the keyed binding.                                                                                                                                                        |
| Serializable Representation | Spec 002's term: a form composed only of strings, numbers, booleans, null, arrays and plain objects.                                                                                                                                   |
| Host                        | Spec 004's term, reused unchanged: the running runtime constructed from an application declaration, which builds the module graph before invoking a startup lifecycle hook.                                                            |
| Definition Author           | The engineer or agent who marks a class as indexed and declares its Indexed Fields.                                                                                                                                                    |
| Consumer Author             | The engineer or agent who writes, removes and rebuilds at a call site.                                                                                                                                                                 |
| Composition Author          | The engineer or agent who declares which Driver answers and supplies its Driver Configuration.                                                                                                                                         |
| Driver Author               | The engineer or agent who writes a Driver the Indexer Package does not ship.                                                                                                                                                           |
| Workspace Quality Gate      | The repository's combined format-check, lint, type-check, test, build and validation step, run under the task names `.agents/rules/task-vocabulary.md` fixes.                                                                          |
| Type Checker                | The TypeScript compiler as configured for this workspace, running in the `typecheck` task or in a type-level test.                                                                                                                     |

## Requirements

### Requirement 1: A Document holds what was declared, and the declaration is inert

**User Story:** As a Definition Author, I want to say which properties of a class become fields of its Document, so that the copy held in a second store is the one I declared rather than whatever the record happened to carry.

#### Acceptance Criteria

1. WHEN a Definition Author marks a class as indexed, THE Indexer Declaration Surface SHALL record Index Metadata on that class and leave that class's behaviour unchanged.
2. THE Indexer Declaration Surface SHALL record Index Metadata and Field Declarations composed only of values with a Serializable Representation.
3. WHEN a Definition Author marks a property of a class as an Indexed Field, THE Indexer Declaration Surface SHALL record one Field Declaration for that property against that class.
4. WHEN a Definition Author marks a property of a class that inherits from a second class carrying Field Declarations, THE Indexer Declaration Surface SHALL report the Field Declarations of the second class unchanged.
5. WHEN a Definition Author marks a property of a class that inherits from a second class carrying Field Declarations, THE Indexer Declaration Surface SHALL report the inheriting class's Field Declarations as the Field Declarations of the second class followed by the newly marked Field Declaration.
6. WHEN the Indexer Surface performs a Document Projection, THE Indexer Surface SHALL write one field per Field Declaration of the Source Record's class, under that Field Declaration's Index Field Name.
7. WHEN the Indexer Surface performs a Document Projection on a Source Record carrying a property that no Field Declaration of that Source Record's class names, THE Indexer Surface SHALL omit that property from the derived Document.
8. WHEN the Indexer Surface performs a Document Projection on a Source Record whose Indexed Field holds `false`, zero or the empty string, THE Indexer Surface SHALL write that value into the derived Document.
9. WHEN the Indexer Surface performs a Document Projection on a Source Record carrying no value for an Indexed Field, THE Indexer Surface SHALL omit that field from the derived Document.
10. IF a Definition Author marks a class as indexed with an Index Name that is empty or consists only of whitespace, THEN THE Indexer Declaration Surface SHALL reject the declaration with a diagnostic naming that class.
11. IF a class carries Index Metadata and no Field Declaration, THEN THE Host SHALL report a failure naming that class.
12. IF two Field Declarations of one class record one Index Field Name, THEN THE Host SHALL report a failure naming that class, that Index Field Name and both properties.

### Requirement 2: An Index is shaped before a Document reaches it

**User Story:** As a Composition Author, I want an Index created with the shape its class declares, and a changed declaration reported against the field that changed, so that a mismatch is a named diagnostic rather than a backend's error message.

#### Acceptance Criteria

1. WHILE the selected Driver holds no Index for a class's Index Name, WHEN a Composition Author prepares that class's Index, THE Indexer Surface SHALL create an Index under that Index Name whose Index Shape carries one Field Mapping per Field Declaration of that class.
2. WHILE the selected Driver holds an Index whose Index Shape equals the Index Shape a class's Field Declarations describe, WHEN a Composition Author prepares that class's Index, THE Indexer Surface SHALL leave that Index unchanged and report that no change was made.
3. IF the selected Driver holds an Index whose Index Shape records a Field Mapping whose Field Type differs from the Field Type the corresponding Field Declaration describes, THEN THE Indexer Surface SHALL reject the preparation with a diagnostic naming the Index Name, the Index Field Name, the held Field Type and the declared Field Type.
4. WHILE the selected Driver holds an Index whose Index Shape records no Field Mapping for a Field Declaration of a class, WHEN a Composition Author prepares that class's Index, THE Indexer Surface SHALL add one Field Mapping for that Field Declaration and report the Index Field Name added.
5. IF a Consumer Author requests an operation of the Indexer Surface for a class carrying no Index Metadata, THEN THE Indexer Surface SHALL reject the operation with a diagnostic naming that class and the operation.
6. IF a Consumer Author writes a Document to an Index Name the selected Driver holds no Index for, THEN THE Indexer Surface SHALL reject the write with a diagnostic naming that Index Name.
7. WHEN a Composition Author removes an Index, THE Indexer Surface SHALL report that Index Name as held by no Index.
8. THE Indexer Surface SHALL report whether the selected Driver holds an Index for a supplied Index Name.
9. IF two classes carrying Index Metadata record one Index Name, THEN THE Host SHALL report a failure naming that Index Name and both classes.

### Requirement 3: A write settles per Document, and a batch answers for each Document it was given

**User Story:** As a Consumer Author writing twenty Documents, I want to learn which of the twenty were written, so that a partial failure is a list of identities rather than a success.

#### Acceptance Criteria

1. WHEN a Consumer Author writes a Document under a Document Identity to an Index the selected Driver holds, THE Indexer Surface SHALL record that Document and report that Document Identity as held by that Index.
2. WHEN a Consumer Author writes a Document under a Document Identity that Index already holds a Document for, THE Indexer Surface SHALL replace the held Document with the supplied Document.
3. WHEN a Consumer Author removes a Document Identity that Index holds a Document for, THE Indexer Surface SHALL report that one Document was removed.
4. WHEN a Consumer Author removes a Document Identity that Index holds no Document for, THE Indexer Surface SHALL report that no Document was removed.
5. WHEN a Consumer Author writes a Write Batch, THE Indexer Surface SHALL return one outcome per pair in the Write Batch, in the order the Write Batch recorded.
6. IF the selected Driver refuses one pair of a Write Batch, THEN THE Indexer Surface SHALL report that pair's Document Identity and the reason the selected Driver gave, and report an outcome for each remaining pair of that Write Batch.
7. WHEN a Consumer Author writes a Write Batch recording no pair, THE Indexer Surface SHALL write no Document and return an empty outcome.
8. WHEN a Write Batch records one Document Identity more than once, THE Indexer Surface SHALL apply each pair in the order the Write Batch recorded and return one outcome per pair.
9. IF a Consumer Author supplies a Document Identity that is empty or consists only of whitespace, THEN THE Indexer Surface SHALL reject the operation with a diagnostic naming the operation and the position of that Document Identity.
10. WHEN a Consumer Author requests the number of Documents an Index holds, THE Indexer Surface SHALL report that number.

### Requirement 4: A Rebuild leaves the Index holding what the Source Records hold, and nothing else

**User Story:** As a Consumer Author repairing a drifted Index, I want a rebuild to remove the Documents whose Source Records are gone, so that "rebuild" restores the Index rather than topping it up.

#### Acceptance Criteria

1. WHEN a Consumer Author rebuilds an Index from a set of Source Records, THE Indexer Surface SHALL record one Document per Source Record in that set.
2. WHEN a Consumer Author rebuilds an Index from a set of Source Records, THE Indexer Surface SHALL remove each Document whose Document Identity no Source Record in that set carries.
3. WHILE a Rebuild of one Index is in progress, WHEN a Consumer Author reads that Index, THE Indexer Surface SHALL report the Documents that Index held at the instant that Rebuild started.
4. IF the selected Driver refuses a Rebuild before that Rebuild completes, THEN THE Indexer Surface SHALL report the refusal and leave that Index holding the Documents that Index held at the instant that Rebuild started.
5. WHEN a Rebuild completes, THE Indexer Surface SHALL report the number of Documents recorded and the number of Documents removed.
6. WHERE a Consumer Author supplies a Rebuild Batch Size, THE Indexer Surface SHALL read Source Records in groups of that Rebuild Batch Size.
7. IF a Consumer Author supplies a Rebuild Batch Size that is not an integer greater than zero, THEN THE Indexer Surface SHALL reject the Rebuild with a diagnostic naming the supplied Rebuild Batch Size.
8. WHEN a Consumer Author rebuilds an Index from a set recording no Source Record, THE Indexer Surface SHALL leave that Index holding no Document and report the number of Documents removed.

### Requirement 5: A change to a Source Record reaches the Index, and a failure to reach it is recorded

**User Story:** As a Consumer Author relying on an Index staying current, I want a failed synchronisation to be recorded where I can read it, so that a drifting Index is a fact I can query rather than a line somebody's terminal has scrolled past.

#### Acceptance Criteria

1. WHEN a Source Change Event reports the creation of a Source Record of a class carrying Index Metadata, THE Synchronisation Surface SHALL write one Document under that Source Change Event's Document Identity.
2. WHEN a Source Change Event reports the modification of a Source Record of a class carrying Index Metadata, THE Synchronisation Surface SHALL replace the Document held under that Source Change Event's Document Identity.
3. WHEN a Source Change Event reports the deletion of a Source Record of a class carrying Index Metadata, THE Synchronisation Surface SHALL remove the Document held under that Source Change Event's Document Identity.
4. IF the selected Driver refuses the write or the removal a Source Change Event required, THEN THE Synchronisation Surface SHALL record one Synchronisation Failure carrying the Index Name, the Document Identity, the Source Record's class and the reason the selected Driver gave.
5. WHEN a Consumer Author requests the recorded Synchronisation Failures, THE Synchronisation Surface SHALL report each Synchronisation Failure recorded since the previous such request.
6. IF a Source Change Event reports a Source Record of a class carrying Index Metadata and records no Document Identity, THEN THE Synchronisation Surface SHALL record one Synchronisation Failure naming that Source Record's class.
7. WHEN a Source Change Event reports a Source Record of a class carrying no Index Metadata, THE Synchronisation Surface SHALL write no Document and record no Synchronisation Failure.
8. IF a composition records the Synchronisation Surface and records no Indexer Instance, THEN THE Host SHALL report a failure naming the Synchronisation Surface.
9. WHERE a Composition Author excludes a class from synchronisation, WHEN a Source Change Event reports a Source Record of that class, THE Synchronisation Surface SHALL write no Document and record no Synchronisation Failure.
10. THE Synchronisation Surface SHALL derive each Document it writes by the Document Projection Requirement 1 describes.

### Requirement 6: A Driver is selected by Key, and no published operation reaches past the Port Type

**User Story:** As a Composition Author, I want to choose where the Index lives by naming a Key in configuration, so that a second Driver is a configuration change rather than a rewrite — and as a Reviewer, I want a published operation that needs one backend's client to be a gate failure rather than a discovery.

#### Acceptance Criteria

1. THE Indexer Package SHALL publish one Keyed Provider Definition whose Keyed Token resolves to the Indexer Port Type.
2. THE Indexer Package SHALL declare the Indexer Port Type within the Indexer Package.
3. THE Indexer Package SHALL name the Indexer Port Type for the capability the Indexer Port Type describes.
4. THE Indexer Package SHALL record one Key Entry for the Memory Driver, one Key Entry for the Null Driver and one Key Entry for the Postgres Driver in that Keyed Provider Definition's Key Table.
5. THE Indexer Package SHALL record the Memory Driver's Key as the Default Key.
6. THE Indexer Package SHALL place the Memory Driver and the Null Driver in a directory named `drivers`.
7. THE Indexer Package's root entry point SHALL publish the Indexer Port Type, the Keyed Token, the published types and the errors.
8. IF the Indexer Package's root entry point registers an implementation of the Indexer Port Type, THEN THE Workspace Quality Gate SHALL report a failure naming that entry point.
9. WHERE a Composition Author contributes a Key Entry for the Indexer Package's Keyed Token from a second module, THE Indexer Package SHALL select that Key Entry's Driver for that Key.
10. IF a published operation of the Indexer Package reads a property of a Driver that the Indexer Port Type does not declare, THEN THE Workspace Quality Gate SHALL report a failure naming that operation and that property.
11. IF a published operation of the Indexer Package receives a refusal from the selected Driver, THEN THE Indexer Surface SHALL report that refusal to the requesting Consumer Author.

### Requirement 7: The Memory Driver refuses rather than forgets, and the Null Driver holds nothing

**User Story:** As a Consumer Author writing a test, I want a Driver that needs no process, and I want it to tell me when it is full rather than to quietly drop the Document that would have made the Index wrong.

#### Acceptance Criteria

1. WHEN a Consumer Author writes a Document through the Memory Driver, THE Memory Driver SHALL hold that Document until that Document Identity is removed or that Document's Index is removed.
2. THE Memory Driver SHALL report the Document Identities one Index holds.
3. THE Memory Driver SHALL take a Maximum Document Count from its Driver Configuration.
4. WHERE a Key Entry for the Memory Driver records no Maximum Document Count, THE Memory Driver SHALL take the Maximum Document Count the Indexer Package records as its default.
5. WHILE the Memory Driver holds a number of Documents equal to its Maximum Document Count, IF a Consumer Author writes a Document under a Document Identity the Memory Driver holds no Document for, THEN THE Memory Driver SHALL refuse that write with a diagnostic naming the Maximum Document Count.
6. WHILE the Memory Driver holds a number of Documents equal to its Maximum Document Count, WHEN a Consumer Author writes a Document under a Document Identity the Memory Driver holds a Document for, THE Memory Driver SHALL replace that Document and remove no other Document.
7. IF a Composition Author supplies a Maximum Document Count that is not an integer greater than zero, THEN THE Memory Driver SHALL reject the Driver Configuration with a diagnostic naming the supplied Maximum Document Count.
8. WHEN a Consumer Author writes a Document through the Null Driver, THE Null Driver SHALL accept the write and hold no Document.
9. WHEN a Consumer Author prepares an Index through the Null Driver, THE Null Driver SHALL accept the preparation and report that no change was made.
10. WHEN a Consumer Author requests the number of Documents an Index holds through the Null Driver, THE Null Driver SHALL report zero.
11. WHEN a Consumer Author removes a Document Identity through the Null Driver, THE Null Driver SHALL report that no Document was removed.
12. WHEN a Consumer Author rebuilds an Index through the Null Driver, THE Null Driver SHALL report zero Documents recorded and zero Documents removed.

### Requirement 8: A Driver's credential is named in configuration, never carried by it

**User Story:** As a Reviewer, I want a Driver that reaches a remote Index to be unable to take a password as a configuration value, so that adding such a Driver later cannot put one in a file.

#### Acceptance Criteria

1. THE Indexer Package SHALL admit a credential of a Driver Configuration as a Credential Reference.
2. THE Indexer Package SHALL obtain the value a Credential Reference names through an injected dependency.
3. IF a Driver Configuration records a value for a credential field that is not a Credential Reference, THEN THE Type Checker SHALL report an error naming that field.
4. WHEN the Indexer Package reports a diagnostic naming a Driver Configuration, THE Indexer Package SHALL report each credential field as that field's Credential Reference.
5. IF a Credential Reference names a credential the Host holds no value for, THEN THE Host SHALL report a failure naming that Credential Reference and the Key whose Driver Configuration records it.

### Requirement 9: Readiness is reported through the Port Type

**User Story:** As a Composition Author wiring a readiness probe, I want the Index's readiness to come from the Port Type, so that the probe keeps working when the Driver changes.

#### Acceptance Criteria

1. THE Indexer Port Type SHALL declare one operation that reports the Readiness of an Indexer Instance.
2. WHEN a Consumer Author requests the Readiness of an Indexer Instance whose selected Driver accepts a readiness request, THE Indexer Surface SHALL report that Indexer Instance as ready.
3. IF the selected Driver refuses a readiness request, THEN THE Indexer Surface SHALL report that Indexer Instance as not ready and carry the reason the selected Driver gave.
4. WHERE the selected Driver reports a condition short of refusing a readiness request, THE Indexer Surface SHALL report that Indexer Instance as ready and carry that condition.
5. IF a readiness request has not settled when the Readiness Timeout elapses, THEN THE Indexer Surface SHALL report that Indexer Instance as not ready and name the Readiness Timeout.
6. IF a Driver Configuration records a Readiness Timeout that is not an integer greater than zero, THEN THE Indexer Package SHALL reject that Driver Configuration with a diagnostic naming the supplied Readiness Timeout.

### Requirement 10: The member joins the workspace on this repository's terms

**User Story:** As a Reviewer, I want this member held to the terms the first member of this family established, stated once rather than copied, so that the two cannot drift into two sets of terms.

#### Acceptance Criteria

1. THE Indexer Package SHALL satisfy each criterion of spec 014 Requirement 10, reading "Cache Package" as "Indexer Package".
2. IF the Indexer Package's manifest records a dependency on a NestJS package, THEN THE Workspace Quality Gate SHALL report a failure naming that dependency.
3. THE Indexer Package SHALL declare no external runtime dependency.
4. IF the Indexer Package's manifest records a dependency that the manifest also records as a peer dependency, THEN THE Workspace Quality Gate SHALL report a failure naming that dependency.

## Non-Functional Requirements

### Requirement 11: Verification, determinism and dependency cost

**User Story:** As a Reviewer, I want the suite to prove rebuild correctness and declaration isolation without starting anything, so that a green run means what it says.

#### Acceptance Criteria

1. WHEN a maintainer runs the repository's verify command, THE Workspace Quality Gate SHALL report the Indexer Package's `format:check`, `lint`, `typecheck`, `test` and `build` tasks as passing.
2. WHEN a maintainer runs the Indexer Package's test task, THE Indexer Package's tests SHALL complete without a process other than the test runner.
3. THE Indexer Package SHALL take the current instant from an injected dependency.
4. WHEN a test advances the injected instant past a Readiness Timeout, THE Indexer Surface SHALL report the Indexer Instance as not ready without the test suspending.
5. THE Indexer Package SHALL publish a type-level assertion that a Document Projection admits no property that no Field Declaration names.
6. THE Indexer Package SHALL publish a type-level assertion that a Driver Configuration admits no credential field carrying a value that is not a Credential Reference.

## Assumptions

Recorded in place of questions, for correction in one pass:

1. **This spec is written against `defineKeyed` and `contributeKeys` as spec 013 designs them, and neither exists.** `packages/os/container/src/` has no `keyed/` directory. The requirements that depend on them are **6 in its entirety, plus criteria 5.8, 7.3, 7.4, 7.7, 8.5 and 9.6**, each of which reads a Driver Configuration from a Key Entry. Requirements 1 through 5, 9 (other than 9.6), 10 and 11 constrain the declaration surface, the projection, the write and rebuild operations and the two Drivers, all of which are ordinary TypeScript and buildable today. The practical consequence is the same one spec 014 Assumption 1 records: the task plan orders Requirement 6 last, and the member reaches a green `typecheck` before Requirement 6 is implementable.
2. **The Indexer Port Type is `Indexer`.** ADR-0038 Amendment 1 and spec 013 criteria 7.6–7.7 require the capability word; this records the resulting name so criterion 6.3 has one checkable answer. Not `IIndexerDriver` (the reference's name, defect 3) and not `IndexerDriver`.
3. **No Elasticsearch, OpenSearch, Typesense or Meilisearch Driver is in Wave 0, and the decided direction is Postgres trigram and full-text search behind the query interface.** This comes from an operator-level global rule set, not from a rule of this repository — see finding 21 and Assumption 13. **The finding this raises:** the reference's one working Driver is of exactly the excluded family, so this member cannot port a Driver, and the Driver the direction points at is out of scope for needing a running process. Wave 0 therefore ships a Memory Driver and a Null Driver and no Driver that writes to a shared index. If a consumer needs a shared index before the Postgres Driver spec lands, that is the trigger to re-open the direction rather than to add an excluded Driver quietly.
4. **The boundary drawn against `search` is: this member maintains an Index; a `search` member retrieves from one.** The reason is in Out of scope and rests on the reference's query builder bypassing its own Port. The consequence worth stating separately is that **the Indexer Port Type declares no query operation at all** — not a reduced one — because a Port Type carrying one backend's query language is the defect, not the size of it. Reading a Document back by Document Identity, counting Documents and listing Document Identities are in scope, because Requirements 3 and 4 cannot be verified without them.
5. **A Document Identity is a string**, matching the reference, which coerces with `String(id)`. A composite identity is composed into a string by the caller; criterion 5.6 makes an absent identity a recorded failure rather than a silent skip, which is the behaviour the coercion hid.
6. **The Memory Driver refuses rather than evicts, and this is the deliberate contrast with spec 014 Requirement 7.** A cache that evicts its least recently used Entry is still a correct cache; an Index that evicts a Document is an Index that reports a Source Record as absent when it is present, which is indistinguishable from a deletion. Criterion 7.5 therefore refuses the write. If the ceiling turns out to be reached in practice, the answer is a Driver that does not hold Documents in one process's memory, not a quieter Memory Driver.
7. **The default Maximum Document Count is deferred to design.** Criterion 7.4 requires one to exist and names no number. The reference offers no precedent, having no ceiling.
8. **Criteria 4.3 and 4.4 describe atomicity within one JavaScript event loop**, which is the only concurrency the Memory Driver can experience. A Driver backed by a shared process has a second atomicity to answer for, by its own means, in its own spec — the same limit spec 014 Assumption 5 records.
9. **The Source Change Event is this package's own inert value, not an ORM's event.** Criterion 5.10 ties it to Requirement 1's projection and nothing else. Binding MikroORM's `EventSubscriber` to it is one file in an `orm` member, per ADR-0006, and is out of scope. The reference took the opposite route and made `@mikro-orm/core` a runtime dependency of every consumer, which is defect 16.
10. **A Synchronisation Failure is recorded and reportable, not raised.** By the time a Source Change Event is consumed, the transaction that changed the Source Record has committed, so there is no caller to raise to and raising would at best fail a request that already succeeded. Criterion 5.5's report is what makes drift observable; the reference's three `console.error` calls are what made it not.
11. **Index Shape equality in criteria 2.2 and 2.3 is over Index Field Names and Field Types only.** Analyzers, boosts and per-field relevance settings are out of scope with the query surface, so an Index carrying them is not reported as differing on their account.
12. **Creating `packages/os/indexer` requires amending ADR-0007**, which does not list this member (finding 20). This spec does not amend it; the amendment is `architecture-guardian`'s and is a precondition of the first task, not a criterion.
13. **Two rules this spec is held to are adopted here rather than inherited.** `not-built-yet.md` and `module-boundary.md` are not in `.agents/rules/` (finding 21). Assumption 3's driver exclusion and criterion 10.1's product-literal clause (via spec 014 criterion 10.7) are therefore this document's decisions, recorded so that a reader does not look for a repository rule that would carry them.
14. **Requirement 8 constrains a shape no Driver in scope uses, and that is the point.** `.agents/rules/secrets.md` forbids inventing an in-repo secret-loading convention speculatively, so criterion 8.2 names an injected dependency and names no mechanism. What Requirement 8 does now is fix the Driver Configuration's **type** so that the first remote Driver cannot be added by putting a password in a configuration file, which is exactly what the reference's `auth?: { username, password }` invited. If the design finds this cannot be expressed without naming a mechanism, the requirement reduces to criteria 8.1, 8.3 and 8.4 and criterion 8.2 moves to the Postgres Driver's spec.
15. **`Readiness` replaces the reference's health indicator, and the green/yellow/red mapping does not survive.** Criterion 9.4 admits "a condition short of refusal" without naming one, because `yellow` is one backend's vocabulary and the reference's indicator could only read it by casting past its own Port (defect 4).

## Amendments

### Amendment 1 — two dangling criterion references in the Introduction

**Corrected:** 2026-09-25, after this spec's design author reported them.

The Introduction cited **criterion 6.12** for the Port Type's backend-neutrality gate and **criterion 6.13** for what keeps a later backend addition reversible. Requirement 6 records eleven criteria, so neither existed. The references now read **6.10** and **6.9**, which are the criteria that actually carry those claims:

- **6.10** — "IF a published operation of the Indexer Package reads a property of a Driver that the Indexer Port Type does not declare, THEN THE Workspace Quality Gate SHALL report a failure" — the backend-neutrality gate.
- **6.9** — "WHERE a Composition Author contributes a Key Entry for the Indexer Package's Keyed Token from a second module, THE Indexer Package SHALL select that Key Entry's Driver" — the Key Contribution that makes adding a backend reversible without touching the Port Type.

The mistake occurs at **three sites**, not two — line 156 cites 6.12 and 6.13, and line 162 cites 6.13 again for the same gate. Almost certainly an off-by-two left when Requirement 6's criteria were renumbered after the Introduction prose was written. `design.md`'s coverage table already binds 6.10 and 6.9 on this reading, so the two documents now agree.

**Why it is recorded rather than silently fixed.** `spec-design` forbids its author from editing `requirements.md`, including renumbering — so a dangling reference discovered at design time has no route to correction except escalation, and a reader who finds the design citing 6.10 where the requirements said 6.12 cannot tell which was wrong. This is the same class as Amendment 2 in spec 014: a reference that does not resolve reads as though it had been checked.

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
| Solution-free               | See the two stated exceptions below.                                              |
| Prefer positive statements  | Prohibitions are written as rejection behaviours with a named subject and report. |

Three rules carry a stated exception, so a reviewer does not read an exception as a miss.

**Solution-free, first exception.** Criterion 6.6 requires the directory name `drivers`, and criteria 10.1 and 11.1 require specific task names. In each case the name _is_ the externally fixed contract: spec 013 criterion 7.5 fixes `drivers` for the whole family, and `.agents/rules/task-vocabulary.md` fixes the names Turborepo schedules by. Spec 013 and spec 014 both set this precedent.

**Solution-free, second exception.** Criterion 10.2 names NestJS. The prohibition is about one named external package, so the package's name is the contract; stating it as a property of "a framework that provides decorators and modules" would match this repository's own container and gate the wrong thing.

**One thought per requirement.** Criteria 1.4 and 1.5 split one act of marking an inherited property into two criteria — what happens to the parent's Field Declarations, and what the child's become. They are separated because an implementation that mutates the parent's array in place passes a combined criterion by producing the right child while corrupting the parent, which is defect 10 exactly.

**A criterion that cites rather than restates.** Criterion 10.1 discharges seven of spec 014's criteria by reference rather than repeating them. This is deliberate: those seven are the archetype's terms, not this member's, and two copies of them are two things to keep true. The cost is that criterion 10.1 is checkable only against a document rather than against itself, which is why criteria 10.2, 10.3 and 10.4 — the three terms peculiar to this member — are stated in full.
