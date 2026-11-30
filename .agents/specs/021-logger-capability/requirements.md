# Requirements Document

## Intake

**Normalized problem statement.** Code that needs to report what it did has no shared way to do so. Every member that wants a diagnostic reaches for `console`, which cannot be filtered by severity, cannot be redirected without editing the call site, cannot carry structured context, and cannot be turned off in a test. The previous generation solved this with a `Manager` base class, and ADR-0038 removed that base class citing **this package's** workaround as its primary evidence — leaving the capability with a diagnosis and no replacement.

**Risk class:** critical. Not because a logger is large, but because of what passes through it. A logger receives whatever a caller hands it, including credentials, tokens and personal data, and its job is to write that somewhere durable — so a redaction step that fails open is a credential disclosure with no error message. `.agents/rules/secrets.md` makes "no secret value in a file, test, fixture, log line, or chat message" a repository rule, and this is the one member whose entire purpose is writing to log lines. The second critical property is the mirror of the first: a Log Record the caller emitted and that no Driver received is evidence destroyed, and the reference discards them from four separate empty `catch` blocks.

**Lifecycle path:** full spec, both review gates. `spec-design` and `spec-tasks` both run. A critical-class change takes no shortcut, and every claim under **Current behaviour** below carries a Sources row.

## Discovery

### Current behaviour

Nothing in this repository logs anything through a shared capability. `packages/os/` holds `application`, `cache`, `console`, `container`, `contracts`, `ir`, `metadata`, `registry`, `schema` and `testing`. There is no `logger` member, no directory at `packages/os/logger`, and no member that consumes a logging capability.

The reference implementation at `/Users/akouta/Projects/old/!New Folder With Items/logger` is a complete, working logging package from the previous-generation codebase. Its core layer was read in full for this document — the manager, the four services, the four reporters, the four enrichers, the two formatters, the interfaces and the root entry point. Its shape:

- `LoggerManager extends Manager<ILogChannel>` resolves a named _channel_ as a driver, overriding `createDriver(name)` to read `config.channels[name]` rather than dispatch on `create{Name}Driver()`.
- `Logger` is a context-bound facade delegating to the manager, reached either by injection or through a process-wide `LoggerManager.instance` static.
- Implementations live in a directory named `reporters/` — the exact word spec 013 criterion 7.4 rejects.
- An enrichment pipeline (interpolation, redaction, global context, sampling) runs between the severity filter and dispatch.
- `ContainerDiscoveryAdapter` exists to hand reporter instances to a manager that cannot ask the container for them.

### Fourteen defects found in the reference, each of which a requirement below closes

These are the reason this spec is not a transcription. Each was read in the source at the line cited, not inferred.

| #   | Defect                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Where                                                                       | Closed by                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- | -------------------------------------- |
| 1   | **A driver that cannot reach the container ships an adapter to fake it.** `ContainerDiscoveryAdapter` is an `@IInjectable()` class whose entire body is an array, an `addProvider()` that pushes to it and a `getProviders()` that returns it. Its own header says it "receives reporter instances directly from the module factory" — it discovers nothing. It exists because `Manager` constructs drivers with `new` and therefore cannot take an injected dependency. | `src/core/services/container-discovery.adapter.ts:29-52`                    | Requirement 7                          |
| 2   | **The renderer is resolved, attached, documented in the pipeline, and never applied.** `createDriver` resolves the configured formatter and stores it on the channel; `dispatch`'s own comment reads "level filter → enrichment → formatter → reporters"; the next line destructures it as `formatter: _formatter` and no later line reads it. Both shipped formatters are unreachable at dispatch.                                                                      | `logger-manager.service.ts:166-174`, `:245`, `:266`                         | Requirement 4                          |
| 3   | **A reporter name nothing registered is skipped in silence.** `if (reporter) { reporters.push(reporter); }` with no `else`. A channel configured with one reporter name that was never registered resolves to an empty reporter list, and every entry on that channel is discarded while the channel reports as healthy.                                                                                                                                                 | `logger-manager.service.ts:158-163`                                         | Requirements 3, 7                      |
| 4   | **A failing enricher passes its input on unchanged.** The pipeline's `catch {}` is empty and the loop continues with the pre-enricher entry. Redaction is an enricher. A redaction step that throws therefore sends the **unredacted** record to every reporter, which is the disclosure path this member exists to prevent.                                                                                                                                             | `logger-manager.service.ts:285-287`                                         | Requirement 5                          |
| 5   | **A failing reporter loses the record with no signal.** `catch { /* Fail-open — reporter errors must never crash the application */ }`. The buffered wrapper repeats the same empty catch per entry. A sink that is broken for an hour is indistinguishable from one that is working.                                                                                                                                                                                    | `logger-manager.service.ts:291-297`, `buffered-reporter.wrapper.ts:113-119` | Requirement 3                          |
| 6   | **Redaction covers one field, and not through arrays.** Its header states "Only operates on `entry.meta` — the message and the context are never redacted", and its recursion guard is `typeof value === 'object' && !Array.isArray(value)`, so an array element is copied verbatim. A token interpolated into the message, carried on an `Error`'s message or stack, or held in `users: [{ password }]` reaches the sink in the clear.                                  | `redaction.enricher.ts:18`, `:52-60`, `:109`                                | Requirement 5                          |
| 7   | **A process-wide mutable static.** `public static instance: LoggerManager \| null` is assigned in the constructor, so constructing a second manager silently repoints every facade in the process at it. This is the third independent instance of the pattern in one package family, after `cache`'s `CacheStoreLoader` and its `containerRef` module global.                                                                                                           | `logger-manager.service.ts:101`, `:110`                                     | Requirement 1                          |
| 8   | **The no-manager fallback bypasses the entire pipeline.** When no manager is injected and the static is unset, `emit` writes level, context and message through `console.log` — no severity filter, no structured context, no error, and no redaction step.                                                                                                                                                                                                              | `logger.service.ts:278-285`                                                 | Requirements 1, 5                      |
| 9   | **An unrecognised severity string becomes `info`.** `return map[normalized] ?? ILogLevel.INFO`. A record the caller marked with a misspelled severity is recorded as `info` and then suppressed by any threshold above it.                                                                                                                                                                                                                                               | `logger.service.ts:266`                                                     | Requirement 2                          |
| 10  | **Fan-out discards each target's own threshold.** A stack channel flattens `subChannel.reporters` into one list and keeps only the stack's own config, so a sub-channel configured at `info` receives `debug` records, and `formatter: undefined` discards each target's renderer too.                                                                                                                                                                                   | `logger-manager.service.ts:510-529`                                         | Out of scope, with the reason recorded |
| 11  | **On-demand channels accumulate for the life of the process.** `build()` mints `__ondemand_${++counter}` and registers a custom creator under it; nothing removes one. A per-request `build()` grows the creator map without bound.                                                                                                                                                                                                                                      | `logger-manager.service.ts:214`, `:237`                                     | Requirement 6                          |
| 12  | **Buffered records die with the process.** The flush timer is `unref()`ed so it cannot hold the process open, and nothing drains the buffer at exit unless a caller invokes `flush()`. Up to `bufferSize` records written since the last drain are lost on every clean exit.                                                                                                                                                                                             | `buffered-reporter.wrapper.ts:56-63`, `:84-98`                              | Requirement 6                          |
| 13  | **The core context store is one process-wide `Map`.** `protected data: Map<string, unknown> = new Map()`, shared by every caller; the header records that only the Nest subclass isolates per request. Two concurrent operations read and write one store, so one operation's identifiers appear in another's records, and nothing bounds or expires the `Map`.                                                                                                          | `context-repository.service.ts:8-14`, `:52`                                 | Requirement 9                          |
| 14  | **The root entry point exports every implementation and both ecosystem layers.** One `src/index.ts` re-exports the module, the manager, three reporters, four enrichers, two formatters, then the whole `./nestjs` surface and the whole `./react` surface. Every consumer of the root pulls all three.                                                                                                                                                                  | `src/index.ts:1-48`                                                         | Requirement 7                          |

Two further observations bear on requirements below and are not defects on their own. The severity filter runs **before** enrichment and therefore before any rendering — which is the correct order, arrived at by accident, since rendering never happens at all (defect 2); Requirement 2 states the order as a requirement so it survives defect 2 being fixed. And the Port Type is imported from another package: `ILogChannel` composes `ILogReporter`, `ILogChannelConfig` and `ILogFormatter` from `@stackra/contracts` (`log-channel.interface.ts:10`), the same ADR-0035 inversion spec 014 records as its defect 6.

**Defect 1 is the one worth naming twice.** ADR-0038 cites this exact file by path as the evidence for "a driver cannot take an injected dependency" (`apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md:59-62`). The file confirms the claim and is worse than the ADR describes: it is not a reduced discovery scan, it is a list with two methods, wearing a decorator, named for a capability it does not have. Requirement 7 removes the need for it rather than porting it.

### Repository topology

- `packages/os/logger/` — this member, scope `@stackra/logger`, tag `tier:lib`, archetype `platform`. It does not exist yet.
- `packages/os/container/` — publishes the definition verbs this member composes with.
- `packages/os/contracts/` — subject-grouped; holds `container`, `di`, `diagnostics`, `discovery`, `lifecycle`, `token`. No logging subject, and criterion 7.3 keeps it that way.
- `packages/os/cache/` — spec 014's member, the first instance of the structure this member is the second instance of.
- `apps/academorix/docs/src/plans/driver-packages.mdx` — the structure both inherit.

### Dependencies

- `@stackra/container` publishes `defineToken`, `defineValue`, `defineClass`, `defineFactory`, `defineProvider`, `Scope`, the decorators and the Awilix engine **today** (`packages/os/container/src/index.ts`).
- `defineKeyed` and `contributeKeys` **do not exist**: there is no `packages/os/container/src/keyed/`. Spec 013 owns them and is unimplemented. Assumption 1 records how this spec proceeds against that.
- No external runtime dependency is required by the Console Driver or the Null Driver, so no catalog entry is added. The reference's `consola` dependency is not carried over; `.agents/rules/versions.md` forbids inventing a catalog entry for a single speculative consumer.

### Ownership

- `package-steward` — the member's layout, barrels and export subpaths.
- `architecture-guardian` — the ADR-0035 placement in criterion 7.3, ADR-0037 Decision 5 in criterion 7.8, and the tier boundary.
- `test-engineer` — Requirement 11.
- `dependency-steward` — the "no external runtime dependency" claim in criterion 11.4.
- The repository owner — the scope decisions recorded in Out of scope below, including the observability boundary this spec now owns.

### Constraints

- **ADR-0038 and its Amendment 1** — driver resolution is a keyed binding; the implementation set is `drivers`; the Port Type is named for the capability. This package is the ADR's named evidence.
- **Spec 013** — owns `defineKeyed`, the Key Table, Key Contributions and criteria 7.1–7.7's vocabulary. Cited, not restated.
- **Spec 014** — the worked reference for a driver package. Its Requirements 6, 10 and 11 are the shape criteria 7.1–7.9, Requirement 10 and Requirement 11 here follow; this document states only what differs for logging.
- **ADR-0036** — the `platform` archetype: `core/` plus ecosystem entry points.
- **ADR-0037 Decision 5** — the root export binds nothing.
- **ADR-0035** — a type belongs to the package that owns it.
- **ADR-0007** — the `packages/os/*` member list.
- **`.agents/rules/secrets.md`** — no secret value in a file, test, fixture, log line or message. Requirement 5 and criterion 11.7.
- **`.agents/rules/versions.md`**, **`.agents/rules/task-vocabulary.md`**, **`.agents/rules/workspace-layout.md`**.
- **Spec 006 Requirement 8** — "the Container's own diagnostics carry no intercepted data". Criterion 5.9 applies the same rule to this member's own diagnostics, one layer out.

`.agents/rules/` holds exactly `README.md`, `concurrent-sessions.md`, `secrets.md`, `task-vocabulary.md`, `versions.md` and `workspace-layout.md`. No `not-built-yet.md` and no `module-boundary.md` exist in this repository; `apps/academorix/docs/src/plans/os-package-roadmap.mdx:318-325` records that those are operator-level rule sets governing a different repository, that three prohibitions sourced from them were removed from this repository's plan, and that each removed question is "now owned by the spec that must answer it". One of the three — whether this capability may grow into an observability service — is answered in Out of scope below as this spec's own decision.

### Sources

| Source                                                               | Fact it established                                                                                                |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `ls packages/os/`                                                    | Ten members; no `logger` member exists                                                                             |
| `packages/os/container/src/index.ts`                                 | The definition verbs published today                                                                               |
| `ls packages/os/container/src/keyed` → no such directory             | `defineKeyed` does not exist                                                                                       |
| `ls .agents/specs/`                                                  | Spec 013 and spec 014 exist; 021 does not                                                                          |
| `grep nest pnpm-workspace.yaml`                                      | No `@nestjs/*` catalog entry exists — the basis for the `nestjs/` exclusion below                                  |
| Reference `src/core/services/container-discovery.adapter.ts`         | Defect 1, in full — 53 lines, an array and two methods                                                             |
| Reference `src/core/services/logger-manager.service.ts`              | Defects 2, 3, 5, 7, 10, 11; the severity filter's position at `:269`                                               |
| Reference `src/core/services/logger.service.ts`                      | Defects 8 and 9; the record shape assembled at `:294-301`                                                          |
| Reference `src/core/enrichers/redaction.enricher.ts`                 | Defect 6 — meta-only redaction, and the array guard at `:109`                                                      |
| Reference `src/core/reporters/buffered-reporter.wrapper.ts`          | Defects 5 and 12                                                                                                   |
| Reference `src/core/services/context-repository.service.ts`          | Defect 13 — one process-wide `Map`, isolated only by the Nest subclass                                             |
| Reference `src/core/services/reporter-loader.service.ts:98-102`      | A duck-typed `isReporter` that skips a non-conforming provider with no diagnostic, and an `as any` cast at `:83`   |
| Reference `src/index.ts`                                             | Defect 14                                                                                                          |
| Reference `src/core/reporters/`, `src/core/interfaces/`              | The implementation directory is named `reporters/`; the port is `ILogReporter` from `@stackra/contracts`           |
| `apps/academorix/docs/src/adr/0038-…:59-62`                                     | ADR-0038 names `container-discovery.adapter.ts` by path as its evidence                                            |
| `apps/academorix/docs/src/adr/0038-…:236-248` (Amendment 1)                     | "The Port Type is named for the capability it describes"; `<Name>Driver` is rejected for both sides of a Key Table |
| `.agents/specs/013-keyed-provider-resolution/requirements.md` R5, R7 | Key Contributions; `drivers`; the Port Type naming gate                                                            |
| `.agents/specs/006-provider-interception/requirements.md` R8         | The precedent criterion 5.9 follows                                                                                |
| `apps/academorix/docs/src/plans/os-package-roadmap.mdx:318-325`                 | The two absent rule files, and that each removed prohibition is now the owning spec's question                     |

## Introduction

The Logger Package gives a caller one way to report what happened, at a severity, with structured context attached, and one way to change where those reports go without changing a call site. It is the second member built on the structure ADR-0038 decided, and the member ADR-0038 cites by name — so it is also the place where "a driver can take an injected dependency" stops being a claim in a decision record and becomes a file that no longer needs to exist.

**Users.**

- **Consumer Author** — writes the code that emits a Log Record.
- **Composition Author** — declares which Driver answers, its Driver Configuration, and the Severity Threshold.
- **Driver Author** — writes a Driver for a sink this spec does not ship.
- **Reviewer** — checks this member against the archetype and against the redaction requirement.

**Business outcome.** Code can report what it did without choosing a destination, a severity can be turned down in production without editing a call site, and a field a Composition Author has declared sensitive stops reaching the sink — including when the step that masks it fails.

**In scope.** Emitting a Log Record at a Severity with a Source Context, Structured Context and an Error Value; Severity Ordering and threshold suppression; rendering a Log Record for a Driver; masking declared-sensitive fields before any Driver receives a record; reporting a Driver failure rather than discarding it; bounded buffering with a drain at shutdown; context bound to a Logger Instance and inherited by a Child Logger; Driver selection through the keyed binding; the Console Driver and the Null Driver; the member's conformance to this repository's terms.

**Out of scope.** Each entry carries its reason and, where one exists, its revival trigger. Adding a Driver later is a Key Contribution (spec 013 Requirement 5): one Key Entry in a module, no change to the Logger Port Type and no change to a call site.

- **A remote-collector Driver** (an HTTP collector, a syslog peer, a hosted aggregator) — it needs an external dependency, a catalog entry and a network peer, and criterion 11.5 requires the test suite to need no process but the runner. **Revive** as its own spec when a deployed member has somewhere to send records.
- **A file Driver** — it needs a filesystem capability, and `packages/os/filesystem` does not exist. **Revive** with that member.
- **Querying, searching, aggregating, alerting on or dashboarding Log Records.** This is **this spec's decision**, not an inherited prohibition, and the reasoning is the asymmetry in their shapes: emitting is a synchronous, in-process, zero-dependency operation on one record, while querying is a stateful service with an index, a retention policy, a query language and an access-control model. A member that does both cannot satisfy criterion 11.4 or criterion 11.5, and the second capability would arrive with no consumer. **Revive** as a separate member when a deployed application needs to read records back; nothing in this spec forecloses one, because a collector reaches this package as one more Key Entry.
- **A `nestjs/` entry point** — `pnpm-workspace.yaml` declares no `@nestjs/*` catalog entry, and `.agents/rules/versions.md` forbids adding a literal version or inventing a catalog entry for a speculative consumer. The reference ships eleven directories of Nest integration; none is ported. **Revive** if a Nest consumer and its catalog entries both arrive.
- **A `react/` entry point** — ADR-0037 Decision 5 admits the shape, and no consumer in this repository needs it.
- **Fan-out of one Log Record to several Logger Instances** — defect 10 shows the reference's fan-out discarding each target's Severity Threshold and renderer, which means expressing fan-out correctly is its own set of criteria rather than a line in an existing one. **Revive** when a consumer needs two sinks at different Severity Thresholds.
- **Sampling** — it drops records by policy, which makes a dropped record indistinguishable from one never emitted, and choosing the policy needs a consumer with a measured volume problem. **Revive** when one exists.
- **An ambient request-scoped context store** — defect 13 is what the reference's core layer does instead; Requirement 9 binds context to a Logger Instance rather than to the process. **Revive** when this repository has a request-scoped runtime to bind to.
- **Commands (`log:tail`, `log:clear`)** — command registration belongs to `packages/os/console`, which owns that surface. **Revive** with a task in that member.
- **Publishing an event per Log Record** — it makes this member depend on a pub/sub capability; spec 035 (events, which absorbed the former pubsub spec 017) is unimplemented. **Revive** with it.
- **Setting or rotating any secret** — no Driver in scope holds a credential, and `.agents/rules/secrets.md` makes setting a value a human's job in every case.

**Measurable success.** Two criteria, named rather than restated. **Criterion 5.4** — where the Redaction Step fails, no Driver receives the Log Record — is the first, because defect 4 and defect 6 together are how a token reaches a sink with no error to find afterwards, and a redaction step that fails open is worse than none. **Criterion 3.2** — a Driver failure is reported to the Emission Failure Handler — is the second, because defect 5 is how a sink broken for an hour looks identical to one that is working.

## Glossary

| Term                      | Definition                                                                                                                                                                         |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Logger Package            | The workspace member at `packages/os/logger`, published as `@stackra/logger`.                                                                                                      |
| Logger Port Type          | The type the Logger Package's Keyed Token resolves to — the contract every Driver satisfies and every Consumer Author programs against. Spec 013's Port Type, for this capability. |
| Logging Surface           | The part of the Logger Package's published surface through which a Consumer Author emits a Log Record. The exact string used after `THE` for emission behaviour below.             |
| Logger Instance           | The instance one Key of the Logger Package's Keyed Provider Definition selects, within one resolver. Spec 013's Keyed Instance, for this capability.                               |
| Log Record                | One emission: its Severity, its Message, its Source Context, its Emission Instant, its Structured Context where one was supplied, and its Error Value where one was supplied.      |
| Severity                  | One member of the Severity Set, recorded on a Log Record, stating how serious the emission is.                                                                                     |
| Severity Set              | The closed, finite set of Severities the Logger Package publishes.                                                                                                                 |
| Severity Order            | The total order over the Severity Set, from least serious to most serious.                                                                                                         |
| Severity Threshold        | A Severity one Key Entry records, below which the Logging Surface suppresses a Log Record.                                                                                         |
| Message                   | The human-readable text a Consumer Author supplies with a Log Record.                                                                                                              |
| Source Context            | A string naming where a Log Record was emitted from, bound to a Logger Instance at the call site.                                                                                  |
| Structured Context        | The keyed values a Consumer Author, a Bound Context or a Child Logger attaches to a Log Record. Values may nest and may include lists.                                             |
| Error Value               | The raised value a Consumer Author attaches to a Log Record, carrying that value's name, message and call stack where it has them.                                                 |
| Emission Instant          | The instant the Logging Surface records on a Log Record, taken from the Clock.                                                                                                     |
| Clock                     | The injected dependency from which the Logger Package takes the current instant.                                                                                                   |
| Renderer                  | The role that turns a Log Record into a Rendered Record. One Key Entry records at most one Renderer.                                                                               |
| Rendered Record           | What a Renderer produces from a Log Record, and what the selected Driver receives in that Log Record's place.                                                                      |
| Sensitive Field Path      | A path expression one Key Entry records, naming a position within a Log Record whose value the Redaction Step replaces with the Mask.                                              |
| Mask                      | The value the Redaction Step writes in place of a value at a Sensitive Field Path.                                                                                                 |
| Redaction Step            | The step that replaces the value at each Sensitive Field Path of a Log Record with the Mask, before the selected Driver receives that Log Record.                                  |
| Emission Failure Handler  | The function a Composition Author supplies, invoked with the identity of the failing Driver and the error that Driver raised.                                                      |
| Bound Context             | The Structured Context a Logger Instance carries and attaches to each Log Record that Logger Instance emits.                                                                       |
| Child Logger              | A Logger Instance created from another Logger Instance, carrying that Logger Instance's Bound Context merged with further Structured Context.                                      |
| Buffer                    | The records a Driver holds after accepting them and before writing them to its sink.                                                                                               |
| Maximum Buffer Count      | The number of records a Buffer holds before the Driver holding that Buffer writes them.                                                                                            |
| Drain                     | The operation that writes every record a Buffer holds and reports when the writing has finished.                                                                                   |
| Console Driver            | The Driver the Logger Package ships that writes each record it receives to the standard output stream of the process that emitted that record.                                     |
| Null Driver               | The Driver the Logger Package ships that accepts each record it receives and writes it nowhere.                                                                                    |
| Driver                    | Spec 013's term: the Provider Definition that produces the implementation a Key selects.                                                                                           |
| Driver Configuration      | Spec 013's term: the values one Key Entry records and supplies to that Key's Driver.                                                                                               |
| Key Entry                 | Spec 013's term: what one Key of a Key Table records — the Token Identity of that Key's Driver, and that Key's Driver Configuration.                                               |
| Key Table                 | Spec 013's term: the mapping from each Key of a Keyed Provider Definition to that Key's Key Entry.                                                                                 |
| Default Key               | Spec 013's term: the Key a Keyed Provider Definition records as the one a request supplying no Key selects.                                                                        |
| Keyed Token               | Spec 013's term: the Token a Keyed Provider Definition is registered under.                                                                                                        |
| Keyed Provider Definition | Spec 013's term: a Provider Definition whose Binding Kind is the keyed binding.                                                                                                    |
| Key Contribution          | Spec 013's term: a Key Entry one module declares for a Keyed Token another module declares.                                                                                        |
| Consumer Author           | The engineer or agent who emits a Log Record at a call site.                                                                                                                       |
| Composition Author        | The engineer or agent who declares which Driver answers, its Driver Configuration, its Severity Threshold and its Sensitive Field Paths.                                           |
| Driver Author             | The engineer or agent who writes a Driver the Logger Package does not ship.                                                                                                        |
| Workspace Quality Gate    | The repository's combined format-check, lint, type-check, test, build and validation step, run under the task names `.agents/rules/task-vocabulary.md` fixes.                      |
| Type Checker              | The TypeScript compiler as configured for this workspace, running in the `typecheck` task or in a type-level test.                                                                 |

## Requirements

### Requirement 1: A Log Record is emitted through a resolved Logger Instance and carries what the call site supplied

**User Story:** As a Consumer Author, I want the Logger Instance I emit through to be the one my composition gave me, and the record to carry everything I attached, so that a report is not quietly rewritten or rerouted by something the call site cannot see.

#### Acceptance Criteria

1. WHEN a Consumer Author emits a Message at a Severity through a Logger Instance, THE Logging Surface SHALL produce one Log Record carrying that Message and that Severity.
2. WHEN a Consumer Author emits a Log Record through a Logger Instance carrying a Source Context, THE Logging Surface SHALL record that Source Context on that Log Record.
3. WHEN a Consumer Author emits a Log Record, THE Logging Surface SHALL record that Log Record's Emission Instant from the Clock.
4. WHEN a Consumer Author supplies Structured Context with an emission, THE Logging Surface SHALL record each supplied key and value on the Log Record the selected Driver receives.
5. WHEN a Consumer Author supplies an Error Value with an emission, THE Logging Surface SHALL record that Error Value's name, message and call stack on the Log Record the selected Driver receives.
6. THE Logger Package SHALL produce each Logger Instance from a resolution of the Logger Package's Keyed Token.
7. IF a module of the Logger Package holds a mutable value at module scope that a Logger Instance reads when no Logger Instance was supplied, THEN THE Workspace Quality Gate SHALL report a failure naming that module.
8. IF a Consumer Author supplies a Source Context that is empty or consists only of whitespace, THEN THE Logging Surface SHALL reject the emission with a diagnostic naming the supplied Source Context.

### Requirement 2: Severity is a closed ordered set, and suppression precedes every later step

**User Story:** As a Composition Author, I want a Severity Threshold to decide what is emitted before anything is rendered or written, so that turning a threshold up costs no work and a misspelled Severity is a failure rather than a demotion.

#### Acceptance Criteria

1. THE Logger Package SHALL publish the Severity Set as a closed set of named Severities.
2. THE Logger Package SHALL publish the Severity Order over the Severity Set.
3. WHEN a Consumer Author emits a Log Record whose Severity precedes the selected Logger Instance's Severity Threshold in the Severity Order, THE Logging Surface SHALL suppress that Log Record.
4. WHEN the Logging Surface suppresses a Log Record, THE Logging Surface SHALL invoke no Renderer and no Redaction Step for that Log Record.
5. WHEN the Logging Surface suppresses a Log Record, THE Logging Surface SHALL pass that Log Record to no Driver.
6. WHEN a Consumer Author emits a Log Record whose Severity equals the selected Logger Instance's Severity Threshold, THE Logging Surface SHALL pass that Log Record to the selected Driver.
7. IF a Consumer Author supplies a Severity that is absent from the Severity Set, THEN THE Logging Surface SHALL reject the emission with a diagnostic naming the supplied Severity and the members of the Severity Set.
8. IF a Key Entry records a Severity Threshold that is absent from the Severity Set, THEN THE Logger Package SHALL reject the Driver Configuration with a diagnostic naming that Key and the supplied Severity Threshold.
9. WHERE a Key Entry records no Severity Threshold, THE Logger Package SHALL apply the Severity Threshold the Logger Package records as its default.

### Requirement 3: A Driver failure is reported, and the failure of one Driver leaves the others unaffected

**User Story:** As a Composition Author, I want a sink that has stopped accepting records to produce a signal, so that an outage in the place my records go is discoverable rather than being the absence of records nobody notices.

#### Acceptance Criteria

1. IF a Driver raises an error while receiving a Log Record, THEN THE Logging Surface SHALL complete the emission without raising that error to the Consumer Author.
2. IF a Driver raises an error while receiving a Log Record, THEN THE Logging Surface SHALL invoke the Emission Failure Handler with the identity of that Driver and the raised error.
3. WHERE a Composition Author supplies no Emission Failure Handler, THE Logger Package SHALL apply the Emission Failure Handler the Logger Package records as its default.
4. WHEN the Logging Surface invokes the Emission Failure Handler, THE Logging Surface SHALL supply the Severity, the Source Context and the Emission Instant of the Log Record that failed.
5. IF the Emission Failure Handler raises an error, THEN THE Logging Surface SHALL complete the emission without raising that error to the Consumer Author.
6. IF a Key Entry names a Driver that no Key Table records, THEN THE Logger Package SHALL reject the composition at construction with a diagnostic naming that Key and the Keys the Key Table records.
7. IF a Renderer named by a Key Entry is absent at construction, THEN THE Logger Package SHALL reject the composition at construction with a diagnostic naming that Key and that Renderer.

### Requirement 4: A declared Renderer is applied to every record its Driver receives

**User Story:** As a Composition Author, I want a Renderer I configure to be the one my records arrive in, so that configuring a rendering and getting the default is a failure rather than a silence.

#### Acceptance Criteria

1. WHERE a Key Entry records a Renderer, THE Logging Surface SHALL supply the Rendered Record that Renderer produced to that Key's Driver in place of the Log Record.
2. WHERE a Key Entry records no Renderer, THE Logging Surface SHALL supply the Log Record to that Key's Driver.
3. WHEN the Logging Surface invokes a Renderer, THE Logging Surface SHALL supply that Renderer a Log Record whose Sensitive Field Paths hold the Mask.
4. WHEN a Renderer produces a Rendered Record from a Log Record carrying Structured Context, THE Rendered Record SHALL carry each key and value of that Structured Context.
5. WHEN a Renderer produces a Rendered Record from a Log Record carrying an Error Value, THE Rendered Record SHALL carry that Error Value's name, message and call stack.
6. IF a Renderer raises an error while producing a Rendered Record, THEN THE Logging Surface SHALL invoke the Emission Failure Handler with the identity of that Renderer and the raised error.
7. IF a Renderer raises an error while producing a Rendered Record, THEN THE Logging Surface SHALL supply no record for that emission to that Key's Driver.
8. IF a published module of the Logger Package resolves a Renderer for a Key Entry and supplies no record that Renderer produced to that Key's Driver, THEN THE Workspace Quality Gate SHALL report a failure naming that module.

### Requirement 5: A declared-sensitive value is masked before any Driver receives the record, and a failed masking suppresses the record

**User Story:** As a Reviewer responsible for secret handling, I want a field a Composition Author declared sensitive to be masked wherever it sits in a record, and a masking failure to cost me a record rather than a credential, so that enabling logging is not a disclosure path.

#### Acceptance Criteria

1. WHERE a Key Entry records a Sensitive Field Path, THE Redaction Step SHALL replace the value at that Sensitive Field Path with the Mask before the selected Driver receives that Log Record.
2. WHERE a Key Entry records a Sensitive Field Path that resolves within a list held in Structured Context, THE Redaction Step SHALL replace the value at that Sensitive Field Path in each element of that list with the Mask.
3. WHERE a Key Entry records a Sensitive Field Path that resolves within a value nested at any depth in Structured Context, THE Redaction Step SHALL replace the value at that Sensitive Field Path with the Mask.
4. IF the Redaction Step raises an error while processing a Log Record, THEN THE Logging Surface SHALL supply no record for that emission to any Driver.
5. IF the Redaction Step raises an error while processing a Log Record, THEN THE Logging Surface SHALL invoke the Emission Failure Handler with the raised error and the Source Context of that Log Record.
6. WHERE a Key Entry records a Sensitive Field Path, THE Redaction Step SHALL replace each occurrence of the value at that Sensitive Field Path within the Message with the Mask.
7. WHERE a Key Entry records a Sensitive Field Path, THE Redaction Step SHALL replace each occurrence of the value at that Sensitive Field Path within the Error Value's message and call stack with the Mask.
8. WHERE a Key Entry records no Mask, THE Redaction Step SHALL apply the Mask the Logger Package records as its default.
9. WHEN the Logger Package emits a diagnostic of its own about a Driver, a Renderer or a Key Entry, THE Logger Package SHALL limit that diagnostic to the Key, the Token Identity and the Source Context.
10. IF a test, a fixture or an example within the Logger Package records a value that is a credential, a token or a key, THEN THE Workspace Quality Gate SHALL report a failure naming that file.

### Requirement 6: Every structure the Logger Package holds is bounded, and a Buffer is drained before the process ends

**User Story:** As a Composition Author running a long-lived process, I want emitting records to leave nothing accumulating and nothing pending, so that logging does not end the process and a clean shutdown does not lose the last records.

#### Acceptance Criteria

1. WHEN a Consumer Author emits a Log Record, THE Logging Surface SHALL add no entry to a structure the Logger Package holds for the life of the resolver.
2. WHERE a Key Entry records a Maximum Buffer Count, WHEN a Driver's Buffer holds a number of records equal to that Maximum Buffer Count, THE Driver SHALL Drain that Buffer.
3. WHEN a Composition Author disposes a Logger Instance, THE Logger Package SHALL Drain that Logger Instance's Driver's Buffer and report when the Drain has finished.
4. WHEN a Drain finishes, THE Driver SHALL hold no record in its Buffer.
5. IF a Driver raises an error while Draining, THEN THE Logger Package SHALL invoke the Emission Failure Handler with the identity of that Driver and the raised error.
6. IF a Key Entry records a Maximum Buffer Count that is not an integer greater than zero, THEN THE Logger Package SHALL reject the Driver Configuration with a diagnostic naming that Key and the supplied Maximum Buffer Count.
7. WHEN a Consumer Author creates a Child Logger, THE Logger Package SHALL add no entry to a structure the parent Logger Instance holds.

### Requirement 7: A Driver is selected by Key, and the member's shape is the archetype's

**User Story:** As a Composition Author, I want to choose where records go by naming a Key in configuration, so that changing the destination changes no call site and adding a destination changes no published type.

This requirement is spec 014 Requirement 6 applied to this capability; the shared mechanics are spec 013's and are cited rather than repeated.

#### Acceptance Criteria

1. THE Logger Package SHALL publish one Keyed Provider Definition whose Keyed Token resolves to the Logger Port Type.
2. THE Logger Package SHALL record one Key Entry for the Console Driver and one Key Entry for the Null Driver in that Keyed Provider Definition's Key Table.
3. THE Logger Package SHALL declare the Logger Port Type within the Logger Package.
4. THE Logger Package SHALL name the Logger Port Type for the capability the Logger Port Type describes.
5. THE Logger Package SHALL record the Console Driver's Key as the Default Key.
6. THE Logger Package SHALL place the Console Driver and the Null Driver in a directory named `drivers`.
7. IF a published symbol of the Logger Package names the set the Key Table selects among "reporters", "channels", "sinks", "transports" or "destinations", THEN THE Workspace Quality Gate SHALL report a failure naming that symbol.
8. IF the Logger Package's root entry point registers an implementation of the Logger Port Type, THEN THE Workspace Quality Gate SHALL report a failure naming that entry point.
9. WHERE a Composition Author contributes a Key Entry for the Logger Package's Keyed Token from a second module, THE Logger Package SHALL select that Key Entry's Driver for that Key.
10. IF a published operation of the Logger Package accepts a Driver instance from a caller in place of a Key Entry, THEN THE Workspace Quality Gate SHALL report a failure naming that operation.
11. IF a module of the Logger Package reads the set of available Drivers from a value supplied outside the resolver that produced the Logger Instance, THEN THE Workspace Quality Gate SHALL report a failure naming that module.

### Requirement 8: The Console Driver and the Null Driver

**User Story:** As a Consumer Author, I want a Driver that writes where I can see it and a Driver that writes nowhere, so that development shows me records and a test exercises the emitting code path without producing output.

#### Acceptance Criteria

1. WHEN the Console Driver receives a record, THE Console Driver SHALL write that record to the standard output stream of the process that emitted that record.
2. WHEN the Console Driver receives a record carrying Structured Context, THE Console Driver SHALL write each key and value of that Structured Context.
3. WHEN the Console Driver receives a record carrying an Error Value, THE Console Driver SHALL write that Error Value's name, message and call stack.
4. THE Console Driver SHALL apply no Severity Threshold of its own to a record it receives.
5. WHEN the Null Driver receives a record, THE Null Driver SHALL accept that record and write it to no stream.
6. WHEN a Composition Author Drains the Null Driver's Buffer, THE Null Driver SHALL report that the Drain has finished.
7. THE Console Driver SHALL take each value it needs beyond the record from its Driver Configuration.

### Requirement 9: Context bound to a Logger Instance travels with that Logger Instance's records and no others

**User Story:** As a Consumer Author handling one unit of work, I want the identifiers I bind to reach every record that unit emits and no record another unit emits, so that a request identifier in a record names the request that produced it.

#### Acceptance Criteria

1. WHEN a Consumer Author emits a Log Record through a Logger Instance carrying a Bound Context, THE Logging Surface SHALL record each key and value of that Bound Context on that Log Record.
2. WHEN a Consumer Author supplies Structured Context that names a key the Bound Context also records, THE Logging Surface SHALL record the supplied value for that key on the Log Record.
3. WHEN a Consumer Author creates a Child Logger from a Logger Instance, THE Logger Package SHALL record the parent Logger Instance's Bound Context merged with the supplied Structured Context as the Child Logger's Bound Context.
4. WHEN a Consumer Author creates a Child Logger, THE Logger Package SHALL leave the parent Logger Instance's Bound Context unchanged.
5. WHEN a Consumer Author emits a Log Record through one Logger Instance, THE Logging Surface SHALL record no key of a second Logger Instance's Bound Context on that Log Record.
6. IF a module of the Logger Package holds a Bound Context that more than one Logger Instance reads, THEN THE Workspace Quality Gate SHALL report a failure naming that module.

### Requirement 10: The member joins the workspace on this repository's terms

**User Story:** As a Reviewer, I want this member scheduled, versioned and shaped the way every other member is, so that the second instance of the driver structure conforms as closely as the first.

These criteria are spec 014 Requirement 10 applied to this member; they are restated rather than cited because each one names this member as its subject and a gate cannot check a reference.

#### Acceptance Criteria

1. THE Logger Package SHALL define the task names `build`, `typecheck`, `lint`, `test`, `format`, `format:check` and `clean` in its manifest.
2. THE Logger Package SHALL reference each JavaScript dependency version through a catalog entry.
3. THE Logger Package SHALL declare the `platform` archetype in its manifest.
4. THE Logger Package SHALL carry the `tier:lib` tag in its Turborepo member configuration.
5. THE Logger Package SHALL publish its capability from the `"."` entry point.
6. IF the Logger Package's manifest records a literal version string for a dependency, THEN THE Workspace Quality Gate SHALL report a failure naming that dependency.
7. IF a module within the Logger Package records a product name, a brand name or a project identifier, THEN THE Workspace Quality Gate SHALL report a failure naming that module.

## Non-Functional Requirements

### Requirement 11: Verification, determinism and dependency cost

**User Story:** As a Reviewer, I want the suite to prove suppression, masking and failure reporting without waiting, without a sink and without reading a process's output, so that a green run means what it says.

#### Acceptance Criteria

1. WHEN a maintainer runs the repository's verify command, THE Workspace Quality Gate SHALL report the Logger Package's `format:check`, `lint`, `typecheck`, `test` and `build` tasks as passing.
2. THE Logger Package SHALL take the Emission Instant from an injected dependency.
3. WHEN a test supplies a fixed instant through the Clock, THE Logging Surface SHALL record that instant as the Emission Instant of each Log Record emitted while that instant is supplied.
4. THE Logger Package SHALL declare no external runtime dependency.
5. WHEN a maintainer runs the Logger Package's test task, THE Logger Package's tests SHALL complete without a process other than the test runner.
6. THE Logger Package SHALL publish a type-level assertion that the Logger Port Type names no Driver of the Logger Package.
7. IF a test of the Logger Package asserts on a masked value by comparing it to the unmasked value, THEN THE Workspace Quality Gate SHALL report a failure naming that test.

## Assumptions

Recorded in place of questions, for correction in one pass:

1. **This spec is written against `defineKeyed` as spec 013 designs it, and `defineKeyed` does not exist yet.** There is no `packages/os/container/src/keyed/`, and spec 013 is unimplemented. **Requirement 7 depends on it entirely.** Three further places depend on the Key Entry shape only: criteria 2.8 and 2.9 (the Severity Threshold is read from a Key Entry), criteria 5.1–5.3 and 5.8 (Sensitive Field Paths and the Mask are read from a Key Entry), and criteria 6.2, 6.6 and 8.7 (the Maximum Buffer Count and the Console Driver's configuration). **Requirements 1, 3, 4, 9, 10 and 11 depend on none of it** — they constrain the Logger Port Type, the Redaction Step, the failure path and the member's shape, all of which are ordinary TypeScript and buildable today. The practical consequence is that the task plan orders Requirement 7 last and the member reaches a green `typecheck` before Requirement 7 is implementable. If spec 013's Key Entry shape moves, the criteria named above move with it and nothing else does.
2. **The Logger Port Type is `Logger`.** ADR-0038 Amendment 1 and spec 013 criterion 7.6 require the capability word, and Amendment 1 rejects `<Name>Driver` explicitly. This records the resulting name so criterion 7.4 has one checkable answer rather than a rule to re-derive. The consequence worth stating: the published type a Consumer Author holds and the published type a Driver Author implements are the same type with the same name.
3. **The Severity Set's members are not enumerated here.** Requirement 2 requires the set to be closed and ordered and deliberately names no member, because naming them is design's job and because the reference's set (`debug`, `info`, `warn`, `error`, `fatal`, `silent`) mixes a Severity with a threshold sentinel — `silent` is not a seriousness, it is "emit nothing", which criterion 2.3 already expresses through the Severity Threshold.
4. **Suppression is silent and deliberate, and a Driver failure is not.** Criterion 2.5 discards a below-threshold record with no signal, which is the whole point of a threshold; criterion 3.2 reports a Driver failure, because a record the caller asked to emit and that no sink received is a different event. Conflating the two is defect 5.
5. **A Redaction Step failure suppresses the record rather than emitting it unmasked.** Criterion 5.4 is the single most consequential choice in this document and the direct inversion of defect 4. The cost is a lost record; the alternative cost is a disclosed credential with no error to find afterwards. If this trade is wrong for some Key, the correction is a configured choice per Key Entry, not a change to the default.
6. **A Sensitive Field Path is a path expression, and its syntax is design's choice.** Criteria 5.1 to 5.3 require that a path reach a value nested at any depth and a value inside a list, and deliberately name no syntax. The reference's dot-and-wildcard form failed the list case at `redaction.enricher.ts:109`, which is a defect in its traversal rather than in its syntax.
7. **Criteria 5.6 and 5.7 mask by value, not by position.** A Message and a call stack are unstructured text with no paths in them, so the only masking available is replacing occurrences of the value found at a Sensitive Field Path. This is weaker than structured masking — a token the caller interpolated but never placed at a Sensitive Field Path is not found — and it is strictly better than the reference, whose header states the Message is never redacted at all.
8. **The default Severity Threshold, the default Mask, the default Emission Failure Handler and the default Maximum Buffer Count are deferred to design.** Criteria 2.9, 5.8, 3.3 and 6.2 require each to exist and name no value. The reference offers a precedent for none of them.
9. **"No external runtime dependency" (criterion 11.4) drops `consola`.** The reference's Console reporter wraps it for colour and browser-shaped output. Criterion 8.1 requires writing to the standard output stream and says nothing about colour, and `.agents/rules/versions.md` forbids inventing a catalog entry for a single speculative consumer. If coloured development output is wanted, it is a Renderer, a catalog entry and a sentence in a later spec.
10. **The Emission Failure Handler is supplied by a Composition Author, not raised to the Consumer Author.** Criterion 3.1 keeps a Driver failure from reaching the emitting call site, because a call site that emitted a diagnostic cannot usefully handle the diagnostic failing. Criterion 3.2 is what makes the failure observable; the reference's four empty `catch` blocks are what make it not.
11. **The observability boundary in Out of scope is this spec's decision and is open to reversal.** It was passed to me as an inherited prohibition from `not-built-yet.md`; that file does not exist in this repository, `apps/academorix/docs/src/plans/os-package-roadmap.mdx:318-325` records why, and the question is now this spec's. I kept the boundary and gave it its own reasoning — the shapes differ in dependencies, state and lifetime, and criteria 11.4 and 11.5 are incompatible with an indexed query service in the same member. Reversing it means a new member, not a new requirement here.
12. **Fan-out is excluded rather than deferred silently.** Defect 10 is real and is evidence that fan-out needs criteria of its own; a reader who wants two sinks today composes two Logger Instances at the call site. If that is too coarse, fan-out is a requirement to add before design, not after.
13. **Criterion 1.7, criterion 7.10, criterion 7.11 and criterion 9.6 are written as gate failures rather than as prohibitions**, which means each one obliges a check to exist. Four gates for one member is a lot; each corresponds to a defect read in the reference (7, 1, 1 and 13 respectively) and design may reasonably fold them into one structural check over the member's modules.
14. **The reference's `reporters/` directory name is not carried over, and neither is `ILogReporter`.** Spec 013 criteria 7.4 and 7.5 make the directory `drivers`, and criterion 7.7 rejects a Port Type named for it. This is the largest single naming break from the reference, and criterion 7.7 here is what catches a partial port.

## Quality Rules Applied To This Document

| Rule                        | How it was applied                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------------ |
| Active voice                | Every criterion's subject is a Glossary term that acts.                                          |
| No vague terms              | No banned adjective appears; every bound is a count, a named outcome or a member of a named set. |
| No pronouns                 | Nouns are repeated rather than referenced.                                                       |
| Consistent terminology      | One name per concept, matching the Glossary, every time.                                         |
| Explicit conditions         | Triggers and states are stated, never implied by a requirement title.                            |
| Measurable criteria         | Each criterion names an outcome a test can assert without asking a question.                     |
| One thought per requirement | No criterion joins two independently testable behaviours.                                        |
| No escape clauses           | None appears.                                                                                    |
| No absolutes                | Bounded statements throughout; "each" quantifies over a named finite set.                        |
| Solution-free               | See the stated exception below.                                                                  |
| Prefer positive statements  | Prohibitions are written as rejection behaviours or as gate failures with a named subject.       |

One rule carries a stated exception, so a reviewer does not read the exception as a miss.

**Solution-free.** Criterion 7.6 requires the directory name `drivers`; criterion 7.7 names five rejected words; criteria 10.1 and 10.5 require specific task and entry-point names. In each case the name _is_ the externally fixed contract: spec 013 criterion 7.5 fixes `drivers` for fourteen members and criterion 7.4 fixes the rejected list, `.agents/rules/task-vocabulary.md` fixes the task names Turborepo schedules by, and ADR-0022 fixes the entry point. Spec 013's and spec 014's own Quality Rules sections set this precedent.

**A note on the Renderer.** "Renderer" and "Rendered Record" are roles defined in the Glossary, not an implementation. Requirement 4 states that a declared Renderer is applied and that a record reaches its Driver in the Renderer's output; it names no rendering format, no serialisation and no library. The word earns a criterion because defect 2 is a configured Renderer that was resolved and then discarded — a behaviour with no observable difference from having configured nothing.
