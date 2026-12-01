# Design Document

## Overview

The Logger Package gives a caller one way to report what happened — at a Severity, with a Source Context, with Structured Context and an Error Value — and one way to change where those reports go without touching a call site. It is the **second** member built on the driver structure ADR-0038 decided, and the member ADR-0038 cites by path as its evidence. So this design has a second obligation beyond the capability: `container-discovery.adapter.ts` must not reappear in any form, and the design has to show why the keyed shape needs no file like it.

The whole design turns on one move. **A Driver Author writes a `LogWriter` — one `write`, one `drain` — and cannot produce a `Logger` except by calling `createLogger`.** Everything that must not be skippable lives inside `createLogger`, in straight-line order, with exactly one call to `writer.write` at the end of it:

```
assert the Severity     →  assert the Source Context  →  threshold check (suppress)
→  assemble the Log Record (Clock, Bound Context)      →  the Redaction Step
→  the Renderer, where a Key Entry records one         →  writer.write(…)
```

The reference put four of those steps in a **list** — an enrichment pipeline whose failure policy is "skip the failing element and carry on with its input" (`logger-manager.service.ts:285-287`). Redaction was an element of that list. That single structural choice is defect 4: a redaction step that throws sends the unredacted record to every sink. The design's answer is not a better `catch`; it is that masking is **not a stage in an extensible pipeline**. It is a precondition of the write, on the same code path as the write, in the same function, with no extension point and no per-element continuation — and its failure aborts the emission (criterion 5.4). The reference's other structural defect is the mirror image: the configured formatter was resolved, attached to the channel, documented in the dispatch comment, and then destructured as `_formatter` and never read (`:166-174`, `:245`, `:266`), so both shipped formatters were dead code. Here the Renderer is a parameter of `createLogger` and its output is the argument to the only `write` call there is; a Renderer that did not reach its Driver would require a second write call site, which criterion 4.8's check reads the source for.

The second cost this design pays deliberately: **emission is synchronous and Draining is asynchronous.** `Logger.log(...)` returns `void`; `LogWriter.write(...)` returns `void`; `drain()` returns a promise. A Driver whose sink is a network peer accepts into its Buffer synchronously and does its I/O in the Drain. The gain is that the ordering above is a straight line with nothing interleaved between the Redaction Step and the write — which is what makes "no declared-sensitive value reaches a Driver" a property over a single synchronous function rather than over an interleaving. The loss is that a Driver cannot report a per-record I/O failure at the moment of the record; it reports at the Drain (criterion 6.5). For a diagnostic-emission call site that is the right trade: `await logger.log(...)` in a `catch` block is how a report is lost at process exit, and a floating promise there is worse.

**Approach:** one Port Type `Logger`, one narrow `LogWriter` a Driver Author implements, one `createLogger` that composes the mandatory steps around it, two Drivers (Console and Null) in `drivers/`, one `defineKeyed` Key Table binding `LOGGER`, and a Redaction Step that masks by position and then sweeps by value over every string in the record.

**Key trade-off:** masking by value (criteria 5.6, 5.7, `requirements.md` Assumption 7) destroys legibility in the worst case — a Sensitive Field Path whose value is the number `1` replaces every `1` in the Message. The design accepts that and refuses the obvious mitigation (a minimum length, or a type filter), because every exception to a uniform sweep is a disclosure path chosen for readability, and because the uniform rule is the one that can be stated as a single falsifiable property (Property 18).

### Research summary

`requirements.md`'s `## Discovery` established what exists and catalogued fourteen defects in the reference at `file:line`. This section records what the design is built **out of**, what it verified, and three places discovery was incomplete or is now out of date.

**What was verified in the reference, not taken on trust.** `src/core/enrichers/redaction.enricher.ts` was read in full: the header's "Only operates on `entry.meta` — the message and context are never redacted" and the traversal guard `value !== null && typeof value === 'object' && !Array.isArray(value)` are both exactly as discovery records them, so an array element is copied verbatim and a path can never address one. `logger-manager.service.ts:266` reads `const { config: chConfig, reporters, formatter: _formatter } = resolvedChannel;` and no later line in `dispatch` mentions `_formatter`; the comment one screen above it names the formatter as a pipeline stage. `buffered-reporter.wrapper.ts` confirms both halves of defect 12: the flush timer is `unref()`ed in the constructor, and `drainBuffer()` is reached only from `write` at capacity, from the interval, and from a caller's `flush()` — nothing at exit. `drainBuffer` also empties the buffer **before** writing (`const entries = this.buffer; this.buffer = [];`), which is why a failing inner write loses those records; criterion 6.4 forces the same emptying here, and the design states the consequence rather than hiding it.

**The definition verbs published today**, read at `packages/os/container/src/index.ts`: `defineToken`, `defineValue`, `defineClass`, `defineFactory`, `defineProvider`, `Scope`, and the `ProviderDefinition` / `DefinitionStructure` / `InjectionRef` / `Resolved` types. No `defineKeyed`, no `defineDriver`, no `contributeKeys` — confirming discovery. **Exactly one file** in this design is blocked on them (the folder tree marks it `← BLOCKED`), because of the pre-013 shipping shape recorded two paragraphs below.

**`defineModule` exists**, at `packages/os/application/src/module/define-module.ts` with `ModuleOptions { name, imports?, providers?, exports?, global? }` beside it. Spec 014's design recorded a module verb as absent; it is not, so nothing in this member is blocked on one. Before spec 013 lands, the member publishes a plain provider list a composition hands to its own `defineModule`; after it, the same list plus the Key Table.

**Spec 013's Key Entry shape, read at `.agents/specs/013-keyed-provider-resolution/design.md:420-540`,** decides two things this design would otherwise have got wrong. First, `KeyEntryStructure.config` is asserted to be a JSON value (`assertJsonValue`, `UnserializableDriverConfigError`) — so **a function cannot live in a Key Entry's Driver Configuration.** That is why the Renderer and the Emission Failure Handler are reached by name and by Token rather than passed as values (Components 6 and 7). Second, `KeyEntryOptions.driver` is a Provider Definition and `ConfigOf<TDriver>` types the `config` from the driver's declared configuration type — which needs spec 013's second verb `defineDriver` (its own Open Question 2).

**The pre-013 shipping shape exists, and cache uses it.** `packages/os/cache/src/drivers/memory/define-memory-cache.ts` is `export const defineMemoryCache = (config: MemoryCacheConfig = {}) => defineFactory(CACHE, { scope: Scope.DEFAULT, inject: [CLOCK], useFactory: (clock) => new MemoryCache(clock as Clock, config) })` — the Driver Configuration is a closure parameter and the definition binds the **Port Type's own token** directly rather than a Keyed Token. So `define-console-logger.ts` and `define-null-logger.ts` are written today in exactly that shape and are **not** blocked; what `defineDriver` later adds is only that a Key Entry's `config` is typed from the driver instead of being passed at the definition call. One file, `logger-core.module.ts`, needs `defineKeyed` and `contributeKeys` and is the whole of the block.

**`driversOf` returns Token Identity strings, not instances** (`013 design:567`). It is therefore not a catalog of implementations, and cannot be the mechanism by which a Key Entry names a Renderer. Component 6 explains what is.

**Spec 014's member is built, not hypothetical.** `packages/os/cache/src/` holds `core/`, `drivers/memory/`, `drivers/null/`, `errors/`, `tags/`, `decorators/`, so this design copies a shape that exists rather than one that was described. Four concrete inheritances: the error base (`packages/os/cache/src/errors/cache.error.ts` — abstract class, `abstract readonly code: string`, `this.name = this.constructor.name`), the `Clock` port and its token (`core/clock.interface.ts`, `core/clock.token.ts`, identity `"Clock"`), the root barrel that publishes types, tokens and errors and deliberately **not** the keyed definition (`src/index.ts`, whose own comment records the departure from the template), and the `exports` map with `"."` and `"./core"` (`package.json`).

**`@stackra/testing` already ships what Requirement 11 needs.** `createTestClock(start?: Date): TestClock` at `packages/os/testing/src/core/create-test-clock.ts`, and `createAssertableProxy<T extends object>(target: Partial<T>, label: string): T` beside it — the second is how an instrumented `LogWriter` is built in a test without hand-writing a double. Criterion 11.3 is satisfied by an existing member.

**Which gates actually exist, read in `tools/scripts/validate-repository.mjs`.** `LITERAL_VERSION` and `CATALOG_*` are repository-wide (criterion 10.6 is genuinely enforced). `TASK_VOCABULARY` and `MISSING_TURBO_TAG` are repository-wide (criteria 10.1, 10.4). `doc-standard.mjs` has `ENFORCED_SCOPES = ["packages/os"]`, so ADR-0011's module header is enforced on this member from its first commit. But `STRUCT_SCOPE` is exactly `["packages/os/contracts", "packages/os/metadata", "packages/os/testing", "packages/os/container"]` — **this member is outside every `STRUCT_*` check**, as `packages/os/cache` is. That matters more here than it did for cache: this spec writes **eleven** criteria as "THE Workspace Quality Gate SHALL report a failure" (1.7, 4.8, 5.10, 7.7, 7.8, 7.10, 7.11, 9.6, 10.6, 10.7, 11.7), and today exactly two of them (10.6, 10.7 in part) have a check. Open Question 2 is where that lands; `requirements.md` Assumption 13 anticipated the count and invited the design to fold them, which Component 11 does.

**Where discovery was wrong or did not reach.**

1. **`apps/academorix/docs/src/adr/0050-observability.md` exists and is Proposed, dated 2026-09-25.** `requirements.md`'s Constraints section cites `os-package-roadmap.mdx:318-325` and treats the observability boundary as this spec's own decision; it names no ADR, because at the time it was written there was none to name. There is now. ADR-0050's Consequences read: "nothing may cite this ADR as settling observability, and a member that adds metrics emission or a shared logger interface ahead of this ADR being Accepted is doing so without a recorded decision behind it." Its option 3 — "a thin `packages/os/logger` … with metrics and health deferred separately" — is this member, minus the words "wrapping Encore's log capture". **This design does not cite ADR-0050 as authority, because a Proposed ADR is not one.** It records the collision as Open Question 1, blocking the member's landing rather than this document.
2. **Criterion 10.3's "manifest" has no per-member file today.** `manifest.json` exists only as a scaffold **template** file (`tools/scaffold/templates/packages/ts-platform/manifest.json`, which declares `"archetype": "platform"` and is validated by `tools/scaffold/scaffold.mjs`), and `packages/os/cache/` — built from that template — carries none. A criterion satisfied only by the template a member was copied from is not checkable per member. This design has the member carry its own `manifest.json`; Open Question 5 records the divergence from cache.
3. **Discovery did not ask what a Driver actually receives.** It records that `ILogChannel` composes `ILogReporter` and `ILogFormatter` from `@stackra/contracts`, and that the port is named for the implementation — but not what shape a record arrives in. The reference's `ILogReporter.write(entry)` is synchronous and its `flush?()` is not; this design keeps that split deliberately (Overview) and names the consequence in the error table.

**ADR-0052 Decision 7 leaves one question to this spec, and the answer is no.** Read at `apps/academorix/docs/src/adr/0052-pipeline-joins-the-os-family.md:168-179`, that decision names "`logger`'s chain, which changes the Passable's type between steps and … is out of spec 032's scope until the `logger` spec needs it", and states that a design choice foreclosing a named consumer must be visible as a choice. **This design does not use `@stackra/pipeline` and does not need it extended.** The premise of a logger chain no longer holds against these requirements: Requirement 5 makes redaction a mandatory, fail-closed, package-owned step, Requirement 9 turns interpolation and global context into Bound Context, and sampling is out of scope — so what remains between the threshold and the Driver is a **fixed sequence of package-owned steps** whose length, order and membership no Composition Author and no Consumer Author can change. That is a function, not a chain: there is no `next`, no Stage list, no array to compose, and Property 16's source read asserts the absence. The one type change, `LogRecord → RenderedRecord`, happens at the last step, which in spec 032's vocabulary is the Destination — already admitted there, so no type-changing Pipeline is required even if one were later wanted. The revival shape, recorded so it is not foreclosed: a Composition-Author-supplied enricher list would be a same-type `Pipeline<LogRecord, LogRecord>` run **after** the Redaction Step and before the Renderer, and because `Pipeline.run` returns `Promise<R>` unconditionally (`packages/os/pipeline/src/core/types/pipeline.interface.ts:33`), adopting one would make emission asynchronous — a consequence that belongs to the spec that revives enrichers, not to this one.

**Prior art, and where it stops.** Every mainstream structured logger (pino, winston, bunyan, `log/slog`) puts redaction in the serialiser or in a transform stream, and every one of them fails **open**: pino's `redact` omits a path it cannot reach, and a throwing serialiser yields a partial line. None of them inverts to suppression, because none of them treats a lost line as cheaper than a leaked one. Criterion 5.4 does, and that is the one place this design is deliberately unlike the field. The bounded-buffer-plus-drain shape, the per-instance bound context (`child()`), and severity-as-a-total-order are all conventional and are taken from the field without modification.

## Applicable Standards

| Standard                                                                  | What it governs here                                                                                           | Check                                                                                                                                                                                                       |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md` | Driver resolution is a keyed binding; Amendment 1 names the Port Type for the capability                       | Spec 013's driver-vocabulary check, scope `port` — **does not exist yet** (OQ 2)                                                                                                                            |
| `.agents/specs/013-keyed-provider-resolution/`                            | `defineKeyed`, `defineDriver`, `contributeKeys`, the Key Table, the JSON-only `config`                         | Spec 013's own gates — unimplemented                                                                                                                                                                        |
| `.agents/specs/014-cache-capability/design.md`                            | The driver-package shape this member is the second instance of; the error and `Clock` shapes                   | Review; `packages/os/cache/src/` is the comparison                                                                                                                                                          |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`               | The `platform` archetype — `core/` plus ecosystem entry points                                                 | `tools/scaffold/scaffold.mjs` (template manifest); criterion 10.3 — OQ 5                                                                                                                                    |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`                 | Decision 5 — the root export binds nothing                                                                     | Criterion 7.8; no repository check — OQ 2                                                                                                                                                                   |
| `apps/academorix/docs/src/adr/0035-contract-packages.md`                             | `Logger` is declared in this member, not in `@stackra/contracts`                                               | Review; criterion 7.3                                                                                                                                                                                       |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                           | `__tests__/` inside the folder holding the code under test                                                     | Review — no check reads test placement today                                                                                                                                                                |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                        | The `exports` map: `"."` and `"./core"`                                                                        | `package-steward` review; criterion 10.5                                                                                                                                                                    |
| `apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md`     | Every module's header block                                                                                    | `tools/scripts/doc-standard.mjs` — `ENFORCED_SCOPES = ["packages/os"]`                                                                                                                                      |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`             | One exported symbol per file; the kind suffix                                                                  | `STRUCT_MULTIPLE_EXPORTS`, `STRUCT_FILENAME_MISMATCH` — **out of scope here**                                                                                                                               |
| `apps/academorix/docs/src/adr/0032-import-specifier-style.md`                        | Import specifier form                                                                                          | `tools/scripts/import-style.mjs`                                                                                                                                                                            |
| `apps/academorix/docs/src/adr/0052-pipeline-joins-the-os-family.md`                  | Decision 7 names `logger`'s chain as a future consumer of `@stackra/pipeline`; this design answers no, visibly | Review; the Research summary states the choice and Property 16 asserts no Stage list exists                                                                                                                 |
| `apps/academorix/docs/src/adr/0050-observability.md`                                 | Whether this member may exist at all                                                                           | **Proposed — not a rule.** Cited as a collision, not as authority. OQ 1                                                                                                                                     |
| `.agents/rules/secrets.md`                                                | No secret value in a file, test, fixture, log line or message                                                  | `gitleaks` — `pnpm secrets:scan`, `lefthook.yml` pre-commit (`gitleaks protect --staged`) and the CI `gitleaks detect` job. **Not part of `pnpm verify`**, and it does not see criterion 11.7 at all — OQ 2 |
| `.agents/rules/versions.md`                                               | Catalog references, never a literal version                                                                    | `LITERAL_VERSION`, `CATALOG_*` in `validate-repository.mjs` — repository-wide                                                                                                                               |
| `.agents/rules/task-vocabulary.md`                                        | The seven task names                                                                                           | `TASK_VOCABULARY` — repository-wide                                                                                                                                                                         |
| `.agents/rules/workspace-layout.md`                                       | `packages/os/logger`, scope `@stackra`, tag `tier:lib`                                                         | `MISSING_TURBO_TAG`; Turborepo `boundaries`                                                                                                                                                                 |

**Unenforced standards are a finding, not a footnote.** Of the eleven criteria this spec writes as gate failures, two are enforced today (10.6 by `LITERAL_VERSION`, and 5.10 in part by `gitleaks` — at pre-commit and in CI, not in `pnpm verify`), and nine have no check at all. That is not a footnote here: criterion 5.10 is "no credential-shaped value in a test or fixture" **in the one member whose purpose is writing to log lines**, and criterion 4.8 is the check that would have caught the reference's dead formatter on the day it was written. Open Question 2 names the check family, the codes, and the scope change each needs.

## Glossary

Inherits every term from `requirements.md`. This document adds only the names it introduces.

| Term                      | Definition                                                                                                                                                                                |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LogWriter`               | The narrow interface a Driver Author implements: an identity, a synchronous `write`, an asynchronous `drain`. It is not the Logger Port Type and never leaves a Driver.                   |
| `createLogger`            | The one function that turns a `LogWriter` into a Logger Instance. It holds the threshold check, the Redaction Step, the Renderer call and the only call to `LogWriter.write`.             |
| Emission Path             | The straight-line sequence inside `createLogger` from a call on the Logging Surface to `LogWriter.write`. Named so the error table can say where a failure sits.                          |
| Renderer Catalog          | A frozen record from Renderer name to Renderer, resolved from the resolver by Token. What a Key Entry's recorded Renderer name resolves against.                                          |
| Structural Pass           | The first half of the Redaction Step: it replaces the value at each Sensitive Field Path with the Mask and collects the primitive values it replaced.                                     |
| Value Sweep               | The second half of the Redaction Step: it replaces every occurrence of each collected value's string form with the Mask, in every string the Log Record holds.                            |
| Collected Sensitive Value | A primitive value the Structural Pass replaced, retained for the duration of one Redaction Step so the Value Sweep can find it elsewhere.                                                 |
| Maximum Traversal Depth   | The depth beyond which the Structural Pass replaces a subtree with the Mask rather than descending. 32.                                                                                   |
| Buffered Writer           | The `LogWriter` decorator that holds records up to a Maximum Buffer Count and Drains at that count. Applied only where the Maximum Buffer Count exceeds one.                              |
| Terminal Report           | The last resort when a supplied Emission Failure Handler itself raises: one attempt through the default handler, then the failure is dropped, because there is nowhere left to report it. |
| Credential Shape          | The patterns criterion 5.10's check matches a string literal against. Defined by the check, never by an example in this document.                                                         |

## Architecture

Three tiers, and the dependency direction is one-way down: a Driver depends on `core/`, `core/` depends on `redaction/`, and nothing depends on a Driver except the Key Table. There is **no registry of Drivers anywhere in the member** — the Key Table is data inside one `defineKeyed` call, and selecting a Key is the resolver's job, not this member's.

```mermaid
graph TD
    CA["Consumer Author<br/>resolve(LOGGER, key?)"] --> KB["Keyed binding — LOGGER<br/>defineKeyed"]
    KB -->|"key: console (default)"| DC["consoleLoggerDriver<br/>defineDriver"]
    KB -->|"key: null"| DN["nullLoggerDriver<br/>defineDriver"]
    DC --> CL1["createLogger"]
    DN --> CL2["createLogger"]
    CL1 --> BW["bufferedWriter<br/>only where count > 1"]
    BW --> CW["ConsoleLogWriter"]
    CL2 --> NW["NullLogWriter"]
    CL1 --> RED["Redaction Step"]
    CL1 --> REN["Renderer<br/>from the Renderer Catalog"]
    CL1 --> CLK["Clock"]
    CL1 --> EFH["Emission Failure Handler"]
    CW --> OS["OutputStream"]
    EFH --> DS["DiagnosticStream"]
    subgraph "src/core"
      CL1
      CL2
      BW
      REN
      CLK
      EFH
      OS
      DS
    end
    subgraph "src/redaction"
      RED
    end
    subgraph "src/drivers"
      CW
      NW
    end
```

### The Emission Path, with every failure it can take

```mermaid
sequenceDiagram
    participant C as Consumer Author
    participant L as Logging Surface
    participant K as Clock
    participant R as Redaction Step
    participant N as Renderer
    participant W as LogWriter
    participant H as Emission Failure Handler

    C->>L: log(severity, message, context?, error?)
    L->>L: assertSeverity · assertSourceContext
    Note over L: a program defect throws to the Consumer Author here, and only here
    L->>L: rank(severity) < rank(threshold) ?
    alt below the Severity Threshold
        L-->>C: return — silent, no Renderer, no Redaction Step, no Driver
    end
    L->>K: now()
    K-->>L: instant
    L->>L: assemble the Log Record (bound context, then supplied context)
    L->>R: redact(record, sensitivePaths, mask)
    alt the Redaction Step raises
        L->>H: { stage: "redact", error, severity, source, instant }
        L-->>C: return — NO Driver receives anything
    end
    R-->>L: masked record
    opt a Key Entry records a Renderer
        L->>N: render(masked record)
        alt the Renderer raises
            L->>H: { stage: "render", renderer, error, … }
            L-->>C: return — NO Driver receives anything
        end
        N-->>L: Rendered Record
    end
    L->>W: write(Rendered Record | masked record)
    alt the Driver raises
        L->>H: { stage: "write", driver, error, … }
    end
    L-->>C: return void
    Note over W: later — at capacity, or at disposal
    W->>W: drain() — batch out, write each, report each failure
```

Two orderings in that diagram are the design, not decoration. **The threshold check precedes the Clock read**, so a suppressed record costs one integer comparison and nothing else — the reference had this right by accident (`logger-manager.service.ts:269`, before an enrichment pipeline that never rendered anything), and criterion 2.4 makes it a requirement so it survives defect 2 being fixed. **The Redaction Step precedes the Renderer**, so a Renderer only ever sees masked values (criterion 4.3); reversing them would hand every sensitive value to arbitrary third-party rendering code, and no later masking could reach inside its output.

### A Logger Instance's lifecycle

```mermaid
stateDiagram-v2
    [*] --> Live: createLogger(writer, config, deps)
    Live --> Live: log(…) — at most one record enters the Buffer
    Live --> Live: child(context) — a new surface over the SAME writer
    Live --> Draining: dispose() or drain()
    Draining --> Live: drain resolved — the Buffer holds nothing
    Draining --> [*]: dispose resolved
    note right of Draining
        Draining is idempotent. A second drain finds an
        empty Buffer and resolves. A Child Logger's
        dispose drains the same Buffer, because the
        Buffer belongs to the Driver, not the surface.
    end note
```

### Dependency direction

- `src/drivers/**` may import from `src/core/**` and `src/errors/**`. It may not import from another Driver, and no Driver imports `src/redaction/**` — masking is not a Driver's concern and a Driver that could reach it could be tempted to re-run it.
- `src/core/**` may import from `src/redaction/**` and `src/errors/**`. It may **not** import from `src/drivers/**`, which is what criterion 11.6's type-level assertion tests: the Port Type names no Driver.
- `src/index.ts` imports from `core/` and `errors/` only, and exports no Provider Definition (criterion 7.8). The keyed definition and the module live behind `"./core"`, so a composition's choice is visible in its own import list — the same decision `packages/os/cache/src/index.ts` records in its own trailing comment.
- The member depends on `@stackra/contracts` and `@stackra/container` at `workspace:*`, and on nothing external (criterion 11.4).

### Why no discovery adapter exists

`container-discovery.adapter.ts` is a private array, an `addProvider()` that pushes into it and a `getProviders()` that returns it, wearing `@IInjectable()`. It exists because `Manager.createDriver()` used `new` and so could not take an injected dependency, which left the module factory hand-carrying reporter instances to the manager. Three things in this design remove the need for it rather than porting it:

1. **A Driver is a Provider Definition, referenced by Token Identity from a Key Entry** (spec 013). The resolver constructs it, with its Injection List, like any other provider. Nothing hands an instance to anything.
2. **There is no set of Drivers to discover.** The Key Table is the set, it is data in a `defineKeyed` call, and a second module adds to it with `contributeKeys` — import-and-override, not registration. Criterion 7.11's check exists to catch a regression toward a set read from outside the resolver.
3. **No published operation accepts a Driver instance** (criterion 7.10). The only way a Driver reaches a composition is a Key Entry, so there is no `addProvider`-shaped hole for an adapter to fill.

The same reasoning removes the reference's `reporter-loader.service.ts`, whose duck-typed `isReporter` skipped a non-conforming provider with no diagnostic and reached it through an `as any` cast: a Key Entry's driver is type-checked at the `defineKeyed` call site, and `InvalidDriverError` is raised at module evaluation.

## Components

### 1. `Logger` — the Port Type, and the Logging Surface

**Placement:** `src/core/logger.interface.ts`. Declared in this member per ADR-0035 and criterion 7.3. Named for the capability per ADR-0038 Amendment 1 and criterion 7.4 — not `ILogReporter`, not `LogDriver`, not `LogChannel`.

```typescript
/**
 * The capability: report what happened, at a Severity, with context attached.
 *
 * @remarks
 * This is both the type a Consumer Author holds and the type every Driver
 * produces — `requirements.md` Assumption 2. A Driver Author does not implement
 * it directly: the only supported way to produce one is `createLogger`, which is
 * what makes the threshold check, the Redaction Step and the failure reporting
 * unskippable for a Driver this member does not ship.
 *
 * Emission is synchronous. A Driver whose sink needs I/O buffers on `write` and
 * performs the I/O in `drain`.
 */
export interface Logger {
  /** The Source Context every Log Record this Logger Instance emits carries. Never blank. */
  readonly source: string;

  /**
   * Emit one Log Record.
   *
   * @param severity - a member of the Severity Set.
   * @param message - the human-readable text.
   * @param context - Structured Context for this emission; its keys win over the Bound Context's.
   * @param error - the raised value to record, where the emission reports a failure.
   * @throws {UnknownSeverityError} When `severity` is absent from the Severity Set.
   * @throws {BlankSourceContextError} When this Logger Instance's Source Context is blank.
   */
  log(severity: Severity, message: string, context?: StructuredContext, error?: unknown): void;

  /**
   * Create a Child Logger carrying this Logger Instance's Bound Context merged with `context`.
   *
   * @param context - the Structured Context to add; its keys win over the inherited ones.
   * @param source - the Child Logger's Source Context. Inherited where omitted.
   * @returns a new Logger Instance over the same Driver. This Logger Instance is unchanged.
   * @throws {BlankSourceContextError} When `source` is supplied and is blank.
   */
  child(context: StructuredContext, source?: string): Logger;

  /** Write every record this Logger Instance's Driver holds. Resolves when the writing has finished. */
  drain(): Promise<void>;

  /** Drain, then release the Driver. Idempotent. */
  dispose(): Promise<void>;
}
```

**There are no `info()` / `warn()` / `error()` aliases.** Five methods that are each `log(SEVERITY, …)` is the defect spec 014 cut when it dropped `decrement` — "criterion 4.8 requires a negative `by` to apply, which makes `decrement(k, n)` exactly `increment(k, -n)`" — and the reference's 23-operation facade over an 11-operation store is the same shape one size larger. Requirement 1 is satisfied by one verb. This is the design's most contestable ergonomic call and it is Open Question 6, because every logger a reader has used has the five.

### 2. `Severity`, `SEVERITY_ORDER` — the closed set and its total order

**Placement:** `src/core/severity.type.ts` and `src/core/severity-order.ts`. `requirements.md` Assumption 3 left the members to design.

```typescript
/** One member of the Severity Set. Criterion 2.1. */
export type Severity = "debug" | "info" | "warn" | "error" | "fatal";

/** The Severity Order, least serious first. Criterion 2.2. The index is the rank. */
export const SEVERITY_ORDER = ["debug", "info", "warn", "error", "fatal"] as const;

/** The rank of a Severity in the Severity Order. @throws {UnknownSeverityError} */
export function rankOf(severity: Severity): number;
```

Five members, and **no `silent`**. `requirements.md` Assumption 3 names the reference's mistake exactly: `silent` is not a seriousness, it is "emit nothing", which criterion 2.3 already expresses through the Severity Threshold. A composition that wants silence records the `null` Key, not a sixth Severity. `trace` is absent because no consumer in this repository needs a level below `debug`, and adding one later widens a union without breaking a call site; removing one would not.

The order is a frozen tuple and the rank is its index, so there is no second structure to keep in agreement with it — the reference kept a `LOG_LEVEL_PRIORITY` map beside the enum, which is two places one order can be written.

### 3. `LogRecord`, `StructuredContext`, `ErrorSnapshot` — what one emission is

**Placement:** `src/core/log-record.interface.ts`, `src/core/structured-context.type.ts`, `src/core/error-snapshot.interface.ts`.

```typescript
/** A value Structured Context may hold. Lists are admitted — criterion 5.2 depends on it. */
export type ContextValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly ContextValue[]
  | { readonly [key: string]: ContextValue };

/** The keyed values attached to a Log Record. */
export type StructuredContext = { readonly [key: string]: ContextValue };

/** What an Error Value is recorded as. Criterion 1.5. */
export interface ErrorSnapshot {
  /** The raised value's `name`, or `"NonError"` where the raised value is not an Error. */
  readonly name: string;
  /** The raised value's `message`, or its string form where it has none. */
  readonly message: string;
  /** The raised value's `stack`, or `null` where it has none. */
  readonly stack: string | null;
}

/** One emission. Frozen at assembly; every later step produces a new one. */
export interface LogRecord {
  readonly severity: Severity;
  readonly message: string;
  readonly source: string;
  /** Taken from the Clock — criteria 1.3, 11.2, 11.3. */
  readonly instant: Date;
  /** The Bound Context merged with the supplied Structured Context, supplied winning. */
  readonly context: StructuredContext;
  /** `null` where the emission carried no Error Value. */
  readonly error: ErrorSnapshot | null;
}
```

A raised value that is not an `Error` is snapshotted rather than dropped, because `throw "…"` happens and the string is usually the only evidence. Its string form goes through the Value Sweep like every other string, so snapshotting it is not a disclosure path.

### 4. `LogWriter` — what a Driver Author writes

**Placement:** `src/core/log-writer.interface.ts`.

```typescript
/**
 * The narrow contract a Driver Author implements. Not the Port Type.
 *
 * @remarks
 * A `LogWriter` receives a record that has already been filtered by Severity and
 * masked by the Redaction Step, and rendered where a Key Entry recorded a Renderer.
 * It applies no Severity Threshold of its own (criterion 8.4) and reads nothing
 * from module scope.
 */
export interface LogWriter {
  /**
   * The Token Identity of the Driver this writer belongs to. Supplied to the
   * Emission Failure Handler as the identity of a failing Driver — criterion 3.2.
   */
  readonly identity: string;

  /**
   * Accept one record. Synchronous: a writer whose sink needs I/O holds the record
   * and performs the I/O in `drain`.
   *
   * @param record - a Rendered Record where a Key Entry recorded a Renderer, otherwise the Log Record.
   */
  write(record: LogRecord | RenderedRecord): void;

  /** Write every record held. Resolves when the writing has finished — criteria 6.3, 6.4. */
  drain(): Promise<void>;
}
```

`write` takes the union because criterion 4.2 requires an unrendered Log Record to reach a Driver that has no Renderer, and criterion 4.1 requires the Rendered Record to reach it in the record's place when one is configured. A writer distinguishes them with `typeof record === "string"`.

### 5. `createLogger` — the one place the mandatory steps live

**Placement:** `src/core/create-logger.ts`. This is the single most important file in the member: it is the only module that calls `LogWriter.write`, and criterion 4.8's check is a source read asserting exactly that.

```typescript
/** Everything a Logger Instance needs. Assembled by a Driver's factory, never by a Consumer Author. */
export interface CreateLoggerOptions {
  /** The Driver's writer, already wrapped by `bufferedWriter` where the Maximum Buffer Count exceeds one. */
  readonly writer: LogWriter;
  /** The validated Driver Configuration. Validation happens before this call — criteria 2.8, 6.6. */
  readonly config: ResolvedLoggerConfig;
  readonly clock: Clock;
  /** Resolved from the Renderer Catalog by the name the Key Entry recorded. `null` where none was. */
  readonly renderer: Renderer | null;
  readonly onEmissionFailure: EmissionFailureHandler;
  /** This Logger Instance's Bound Context. `{}` for a Logger Instance a resolution produced. */
  readonly context?: StructuredContext;
}

/**
 * Produce a Logger Instance over one `LogWriter`.
 *
 * @throws {BlankSourceContextError} When the resolved Source Context is blank — criterion 1.8.
 */
export function createLogger(options: CreateLoggerOptions): Logger;
```

The body is the Emission Path, and its order is the whole safety argument:

```
log(severity, message, context, error):
    assertSeverity(severity)                              # 2.7 — throws to the caller
    assertSourceContext(this.source)                      # 1.8 — throws to the caller
    if rankOf(severity) < rankOf(config.level):           # 2.3, 2.6
        return                                            # 2.4, 2.5 — silent, and nothing else runs

    record ← freeze({                                     # 1.1, 1.2, 1.4, 1.5, 9.1, 9.2
        severity, message,
        source:  this.source,
        instant: clock.now(),                             # 1.3, 11.3
        context: { ...this.boundContext, ...context },     # 9.2 — supplied wins
        error:   error === undefined ? null : snapshot(error),
    })

    try:
        safe ← redact(record, config.sensitivePaths, config.mask)   # 5.1–5.3, 5.6, 5.7
    catch e:
        report({ stage: "redact", error: e, record })      # 5.5
        return                                            # 5.4 — NO Driver receives anything

    payload ← safe
    if renderer ≠ null:
        try:
            payload ← renderer.render(safe)               # 4.1, 4.3
        catch e:
            report({ stage: "render", renderer: config.renderer, error: e, record })   # 4.6
            return                                        # 4.7 — NO Driver receives anything

    try:
        writer.write(payload)                             # 4.1, 4.2 — the ONLY write call site
    catch e:
        report({ stage: "write", driver: writer.identity, error: e, record })          # 3.2
                                                          # 3.1 — the error does not leave here
```

Three statements about that body are the reasons it is shaped this way rather than as a pipeline.

**Masking cannot be an enricher, structurally and not by convention.** An enricher is an element of a collection, and a collection's failure policy is per-element: skip the failing one, continue with what you had. That policy is correct for an optional transform and catastrophic for a precondition — it is defect 4, verbatim, at `logger-manager.service.ts:285-287`. Here `redact` is a direct call with a `catch` whose body **returns**, in the same function as the write, with no list, no registration point, and no way for a composition to add, reorder or remove it. There is no `enrichers` array in the member. A Composition Author who wants an additional transform writes a Renderer, which sits **after** masking and therefore cannot undo it.

**`return` inside the `catch`, not `throw`.** Criterion 5.4 requires that no Driver receive the record; criterion 3.1 requires the emission not to raise into the Consumer Author. A `throw` here would satisfy 5.4 and break 3.1, and would make a masking bug crash the code it was diagnosing.

**The report happens before the return, and it carries no record content.** See Component 7.

`child(context, source)` returns `createLogger({ ...options, context: { ...this.boundContext, ...context } })` over the **same** `writer` — criteria 9.3, 9.4, 6.7. There is no registry of children, no back-pointer, and nothing added to the parent: the parent is a frozen closure and the child is a second one.

### 6. `Renderer`, `RenderedRecord` and the Renderer Catalog

**Placement:** `src/core/renderer.interface.ts`, `src/core/renderer-catalog.type.ts`, `src/core/renderers.token.ts`, `src/core/json-renderer.ts`.

```typescript
/** What a Renderer produces, and what the Driver receives in the Log Record's place. */
export type RenderedRecord = string;

/** Turn a Log Record into a Rendered Record. Receives a masked record — criterion 4.3. */
export interface Renderer {
  /** @throws Anything. A raising Renderer costs the record and is reported — criteria 4.6, 4.7. */
  render(record: LogRecord): RenderedRecord;
}

/** The Renderers a composition makes available, by name. A Key Entry records one of these names. */
export type RendererCatalog = { readonly [name: string]: Renderer };

/** The Token the Renderer Catalog is resolved under. The Logger Package binds `{ json: jsonRenderer }`. */
export const RENDERERS = defineToken<RendererCatalog>("Logger.Renderers");
```

**Why a catalog and not a function in the Key Entry.** Spec 013 asserts a Key Entry's `config` is a JSON value (`assertJsonValue`, `UnserializableDriverConfigError`), so a Renderer **cannot** be a value in Driver Configuration. Criteria 4.1 and 3.7 nevertheless say a Key Entry _records_ a Renderer and that one _named by_ a Key Entry can be absent at construction — which is only coherent if what the Key Entry records is a name. So `config.renderer` is a string, the catalog is an ordinary provider resolved from the resolver by the Driver's Injection List, and criterion 3.7 is a lookup at construction that raises `UnknownRendererError` naming the Key and the name. Two alternatives were rejected: a single `RENDERER` token (only one Renderer could exist per composition, so two Keys could not render differently — criterion 4.1 is per Key Entry), and reusing `defineKeyed` for Renderers (keyed resolution by a dynamic key needs a resolver handle inside a driver factory, which is the ambient-container shape this member exists to avoid).

**One shipped Renderer, not two.** `jsonRenderer` is `JSON.stringify` over a flattened record, and it is the interesting case as well as the useful one: `JSON.stringify` throws on a `BigInt` and on a cycle, which exercises criteria 4.6 and 4.7 against a real Renderer rather than a test double. The reference shipped `json.formatter.ts` **and** `pretty.formatter.ts` and reached neither; the "pretty" half of it is not a Renderer here at all — it is the Console Driver's own presentation of an unrendered record (criteria 8.2, 8.3), which is where it belongs, because it is how that one Driver writes rather than a rendering any Driver could take.

### 7. `EmissionFailure` and the default Emission Failure Handler

**Placement:** `src/core/emission-failure.interface.ts`, `src/core/emission-failure-handler.type.ts`, `src/core/emission-failure-handler.token.ts`, `src/core/default-emission-failure-handler.ts`.

```typescript
/** What a failure on the Emission Path reports. Criteria 3.2, 3.4, 4.6, 5.5, 6.5. */
export interface EmissionFailure {
  /** Where on the Emission Path the failure happened. */
  readonly stage: "redact" | "render" | "write" | "drain";
  /** Token Identity of the failing Driver. `null` for a failure before the write. */
  readonly driver: string | null;
  /** The name of the failing Renderer. `null` unless `stage` is `"render"`. */
  readonly renderer: string | null;
  /** The raised value, unwrapped — criteria 3.2, 5.5. */
  readonly error: unknown;
  /** The Severity, Source Context and Emission Instant of the record that failed — criterion 3.4. */
  readonly severity: Severity;
  readonly source: string;
  readonly instant: Date;
}

/** Invoked by the Logging Surface. May raise; a raise is contained — criterion 3.5. */
export type EmissionFailureHandler = (failure: EmissionFailure) => void;

/** The Token a composition rebinds to supply its own — criterion 3.3. */
export const EMISSION_FAILURE_HANDLER = defineToken<EmissionFailureHandler>(
  "Logger.EmissionFailureHandler",
);
```

**`EmissionFailure` carries no Message, no Structured Context and no Error Snapshot from the record.** Criterion 5.9 limits a diagnostic the Logger Package emits about a Driver, a Renderer or a Key Entry to the Key, the Token Identity and the Source Context; criterion 3.4 adds the Severity and the Emission Instant. The reference's failure path did the opposite: `EmergencyLogger.log(entry)` writes the whole entry — including, when the failure is in redaction, the **unmasked** one — to the console. That is the disclosure path this member exists to close, reached through the error handler rather than through the sink.

**The default handler writes to the Diagnostic Stream, not through the Logger.** Reporting a Driver failure through the Logger re-enters the Driver that just failed. So the default handler takes the `DiagnosticStream` port (standard error in production, a capturing writer in a test) and writes one line composed of `stage`, `driver`, `renderer`, `severity`, `source` and `instant` — and **not** the raised error, because the raised error may embed the record. A Composition Author who needs the error supplies a handler and receives it as an object; what they do with it is their decision and their risk. Open Question 4 records that this makes the default handler less useful for debugging than the obvious alternative, and why criterion 5.9 makes the obvious alternative unavailable.

**The Terminal Report.** Criterion 3.5 requires a raising handler not to raise into the Consumer Author, and there is nowhere left to report a reporting failure. The rule: a supplied handler that raises is reported **once** through the default handler; a default handler that raises is swallowed. That is the only empty `catch` in the member, it is at the outermost boundary of the failure path, and it is one rather than the reference's four.

### 8. The Redaction Step

**Placement:** `src/redaction/` — a sibling of `core/`, not a member of it, because it is the one part of the member whose failure mode is a disclosure and it earns its own directory, its own tests and its own review.

```typescript
/**
 * A path expression naming a position within a Log Record.
 *
 * @remarks
 * Segments separated by `.`. A segment is a literal key, `*` (exactly one key or
 * one list index), or `**` (zero or more segments). A literal `.` inside a key is
 * written `\.`. Paths are matched against `context` and against `error`; the
 * Message has no positions and is reached by the Value Sweep instead.
 *
 * `users.*.accessToken` reaches every element of a list. `**.accessToken` reaches
 * a key at any depth. A path matching nothing is not an error — a Key Entry is
 * written once for records of several shapes.
 */
export type SensitiveFieldPath = string;

/** The Redaction Step: the Structural Pass, then the Value Sweep. */
export function redact(
  record: LogRecord,
  paths: readonly SensitiveFieldPath[],
  mask: string,
): LogRecord;
```

```
redact(record, paths, mask):
    matchers ← paths.map(compilePathMatcher)
    collected ← new Set<string>()                  # Collected Sensitive Values, string form

    # ── Structural Pass — criteria 5.1, 5.2, 5.3
    masked ← walk(record.context, path = "", depth = 0)
    maskedError ← record.error = null ? null : walk(record.error, path = "error", depth = 0)

    walk(value, path, depth):
        if depth > MAXIMUM_TRAVERSAL_DEPTH:  return mask      # fail closed, lose the subtree
        if value is an object already seen on this walk:  return mask      # cycle, fail closed
        if value is a list:
            return [ for each element at index i: decide(element, `${path}.${i}`, depth) ]
        if value is a plain object:
            return { for each own key k: k → decide(value[k], join(path, k), depth) }
        return value

    decide(value, path, depth):
        if any matcher matches path:
            if value is a primitive:  collected.add(String(value))
            return mask                                        # the position now holds the Mask
        return walk(value, path, depth + 1)

    # ── Value Sweep — criteria 5.6, 5.7
    # Every string the record holds, not only the Message: a value the caller placed
    # at a Sensitive Field Path AND interpolated into a sibling field is one value.
    sweep(text):  for v in collected (longest first):  text ← replaceAll(text, v, mask)

    return freeze({
        ...record,
        message: sweep(record.message),
        context: sweepEveryStringIn(masked),
        error:   maskedError = null ? null
                 : { name: maskedError.name,
                     message: sweep(maskedError.message),
                     stack:   maskedError.stack = null ? null : sweep(maskedError.stack) },
    })
```

Six statements about this, each closing something the reference got wrong or leaving a cost on the record.

**It reaches list elements.** `redaction.enricher.ts:109` guards recursion with `!Array.isArray(value)`, so `users: [{ accessToken }]` is copied verbatim and no path can ever address it. Here a list is a level like any other, its indices are addressable by `*`, and Property 17 is quantified over positions that include list elements at every depth.

**It reaches the Message and the call stack, by value.** The reference's header states the message and the context are never redacted. `requirements.md` Assumption 7 is explicit that by-value masking is weaker than structured masking — a value the caller interpolated but never placed at a Sensitive Field Path is not found — and strictly better than never masking the Message at all.

**The sweep covers every string in the record, not only the Message and the Error Value.** That exceeds criteria 5.6 and 5.7 and contradicts neither. The reason is that the alternative is an exception list, and every entry on an exception list is a place a value survives; one uniform rule is also the only version of this that states as one property ("no occurrence anywhere").

**Longest first.** Replacing in ascending length would let a short collected value fragment a longer one before the longer one is matched. Descending length makes the sweep independent of iteration order, which a property quantified over random value sets needs.

**The legibility cost is real and is not mitigated.** A Sensitive Field Path whose value is `1` or `true` replaces every occurrence of `1` or `true` in every string the record holds. Every mitigation considered — a minimum length, strings only, a word-boundary match — is a rule that lets some declared-sensitive value through for readability, in the member whose purpose is writing to log lines. Open Question 3 is where a composer disputes it.

**It fails closed twice without raising.** Depth beyond the Maximum Traversal Depth and a cycle both yield the Mask rather than an error, because losing a subtree beats losing the record. What does raise — a throwing getter, a `toString` that throws, a `Symbol.toPrimitive` that throws — takes criterion 5.4's path: the record is suppressed and the failure is reported.

### 9. `bufferedWriter` — the bound and the Drain

**Placement:** `src/core/buffered-writer.ts`.

```typescript
/**
 * Hold records up to `maximumBufferCount`, then Drain — criterion 6.2.
 *
 * @remarks
 * Applied by a Driver's factory, so the Buffer belongs to the Driver (criterion 6.2
 * names "a Driver's Buffer"). Not applied at all where the Maximum Buffer Count is
 * one, which is the default: the writer is then passed through and nothing is held.
 */
export function bufferedWriter(
  inner: LogWriter,
  maximumBufferCount: number,
  onEmissionFailure: EmissionFailureHandler,
): LogWriter;
```

```
write(record):
    buffer.push(record)
    if buffer.length ≥ maximumBufferCount:  drainNow()          # 6.2

drain():                                                         # 6.3, 6.4
    batch ← buffer.splice(0)                                     # the Buffer is empty from here
    for record in batch:
        try: inner.write(record)
        catch e: onEmissionFailure({ stage: "drain", driver: inner.identity, error: e, … })   # 6.5
    return inner.drain()
```

**Criterion 6.4 settles the retention question.** "WHEN a Drain finishes, THE Driver SHALL hold no record in its Buffer" means a record whose write raised cannot be put back — so a Drain failure loses those records and **reports** each one. The alternative, retaining them, is unbounded growth when a sink is broken for an hour, and a retry loop that re-triggers at every capacity check. A Driver that can usefully retry does so inside its own `write`; the wrapper does not decide that for it.

**No timer, and no exit handler.** The reference's `setInterval` is `unref()`ed so it cannot hold the process open, and nothing drains at exit — up to `bufferSize` records are lost on every clean exit (defect 12). The fix here is not a better timer: **a Drain happens at capacity and at disposal**, and disposal is the resolver's contract (spec 013's `dispose` on the driver definition, called by the resolver that constructed the instance). A library that registers a `process.on("exit")` handler has a module-scope mutable and an unreliable one; criterion 6.3 asks for disposal, which a composition already performs.

**The default Maximum Buffer Count is 1.** The reference's default of 100 means the first hundred records of every process are the ones most likely to be lost. With 1, nothing accumulates, criterion 6.1 holds literally for the default composition, and a Composition Author who wants batching asks for it. `requirements.md` Assumption 8 left the value to design; Open Question 3's table records it alongside the other three defaults.

### 10. The two Drivers

**Placement:** `src/drivers/console/` and `src/drivers/null/`. The directory is named `drivers` per criterion 7.6 and spec 013 criterion 7.5 — **not** `reporters/`, which is the reference's name and this member's largest single naming break from it (`requirements.md` Assumption 14).

```typescript
/** The writable stream a Driver writes to. Injected so a test reads no process output. */
export interface OutputStream {
  write(text: string): void;
}

/** The Console Driver's Driver Configuration. JSON-only, per spec 013. */
export interface ConsoleLoggerConfig extends LoggerDriverConfig {
  // Nothing today: criterion 8.1 fixes the stream, so there is nothing left to choose.
  // The type exists so `ConfigOf<typeof consoleLoggerDriver>` is this shape rather than
  // the open `DriverConfig`, and so a later value has a home that is already typed.
}

/** Compose the Console Driver's Logger Instance. Callable today; the definition around it is not. */
export function createConsoleLogger(
  config: ConsoleLoggerConfig,
  deps: {
    clock: Clock;
    out: OutputStream;
    renderers: RendererCatalog;
    onEmissionFailure: EmissionFailureHandler;
    identity: string;
  },
): Logger;
```

**The Console Driver.** `ConsoleLogWriter.write` writes a string straight through, and presents an unrendered `LogRecord` with `presentRecord` — one line carrying the Emission Instant, the Severity, the Source Context, the Message, then every key and value of the Structured Context and then the Error Snapshot's name, message and call stack (criteria 8.2, 8.3). It applies no threshold (criterion 8.4): the threshold ran in `createLogger` before it was reached, and a second one in the writer is the reference's fan-out defect in miniature. No colour, no `consola` — `requirements.md` Assumption 9, and criterion 11.4.

The output stream is an **injected dependency**, not a Driver Configuration value, because a stream has no Serializable Representation and because Requirement 11's story asks for a suite that proves this without reading a process's output. Criterion 8.7 says the Console Driver takes each value it needs beyond the record from its Driver Configuration; the reading this design proceeds on is that **every configurable value** comes from Driver Configuration and **every dependency** from the Injection List, and that the criterion's target is the reference's habit of reaching module scope. That reading is recorded in Open Question 7 rather than assumed silently.

**The Null Driver.** `NullLogWriter.write` returns; `drain` resolves (criteria 8.5, 8.6). It is not a no-op surface: a Log Record emitted through it still passes the threshold check and the **Redaction Step**, so a test that exercises the emitting path through the Null Driver exercises masking too. That is deliberate — a Null Driver that skipped the Emission Path would make the cheapest Driver the one whose behaviour differs most.

### 11. The gate criteria, folded into one check family

`requirements.md` Assumption 13 records that four gates for one member is a lot and invites design to fold them. There are in fact eleven, and nine have no check. Folding them: **one source-reading check family over a widened scope**, six codes, each a single pass over the member's modules.

| Code                       | Criteria   | What one pass reads                                                                                                     |
| -------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------- |
| `DRIVER_AMBIENT_MUTABLE`   | 1.7, 9.6   | a module-scope binding reassigned after initialisation; a `static` field assigned outside its constructor               |
| `DRIVER_RENDERER_UNUSED`   | 4.8        | every call to a `LogWriter`'s `write`: exactly one module, and its argument flows from the Renderer call                |
| `DRIVER_VOCABULARY`        | 7.7        | a published symbol naming the implementation set `reporters`/`channels`/`sinks`/`transports`/`destinations`             |
| `DRIVER_ROOT_BINDS`        | 7.8        | the root barrel's export list against the set of Provider Definitions and module declarations                           |
| `DRIVER_INSTANCE_ARGUMENT` | 7.10, 7.11 | a published operation whose parameter type is the Port Type or a `LogWriter`; a driver set read from outside a resolver |
| `SECRET_SHAPED_LITERAL`    | 5.10, 11.7 | a string literal in the member matching the Credential Shape; a positive matcher applied to a generated sensitive value |

Criterion 10.6 needs no new code: `LITERAL_VERSION` is repository-wide today, and 10.7's product-literal half is the one row `PLATFORM_IMPORTS_PRODUCT` does not cover. `SECRET_SHAPED_LITERAL` overlaps `gitleaks` deliberately and does not replace it: gitleaks matches credential **patterns** in a diff at pre-commit and in CI, while this code runs inside `pnpm verify` over the member's whole tree and additionally carries criterion 11.7, which no secret scanner can express. The scope change every code above needs is the same one: `packages/os/logger` — and `packages/os/cache`, which is outside `STRUCT_SCOPE` for the same reason and has the same criteria. Open Question 2 carries it.

## Folder structure

```text
packages/os/logger/
├── src/
│   ├── core/
│   │   ├── logger.interface.ts                  Logger — the Port Type, the Logging Surface
│   │   ├── logger.token.ts                      LOGGER — the Keyed Token
│   │   ├── log-record.interface.ts              LogRecord
│   │   ├── error-snapshot.interface.ts          ErrorSnapshot
│   │   ├── snapshot-error.ts                    criterion 1.5 — an Error, or any raised value
│   │   ├── structured-context.type.ts           StructuredContext, ContextValue
│   │   ├── severity.type.ts                     Severity — criterion 2.1
│   │   ├── severity-order.ts                    SEVERITY_ORDER, rankOf — criterion 2.2
│   │   ├── assert-severity.ts                   criterion 2.7
│   │   ├── assert-source-context.ts             criterion 1.8
│   │   ├── log-writer.interface.ts              LogWriter — what a Driver Author writes
│   │   ├── renderer.interface.ts                Renderer, RenderedRecord
│   │   ├── renderer-catalog.type.ts             RendererCatalog
│   │   ├── renderers.token.ts                   RENDERERS
│   │   ├── json-renderer.ts                     the one shipped Renderer
│   │   ├── emission-failure.interface.ts        EmissionFailure — criteria 3.4, 5.9
│   │   ├── emission-failure-handler.type.ts     EmissionFailureHandler
│   │   ├── emission-failure-handler.token.ts    EMISSION_FAILURE_HANDLER — criterion 3.3
│   │   ├── default-emission-failure-handler.ts  criteria 3.3, 5.9 — writes the permitted fields only
│   │   ├── logger-driver-config.interface.ts    LoggerDriverConfig — the JSON-only Key Entry config
│   │   ├── resolved-logger-config.interface.ts  ResolvedLoggerConfig — defaults applied
│   │   ├── logger-defaults.ts                   the four defaults — criteria 2.9, 3.3, 5.8, 6.2
│   │   ├── resolve-logger-config.ts             criteria 2.8, 2.9, 3.7, 5.8, 6.6 — validate, then default
│   │   ├── buffered-writer.ts                   criteria 6.2, 6.4, 6.5
│   │   ├── create-logger.ts                     the Emission Path — the ONLY LogWriter.write call site
│   │   ├── clock.interface.ts                   Clock — the shape cache declares; see OQ 8
│   │   ├── clock.token.ts                       CLOCK, identity "Clock" — OQ 8
│   │   ├── system-clock.ts                      the production Clock
│   │   ├── output-stream.interface.ts           OutputStream
│   │   ├── output-stream.token.ts               OUTPUT_STREAM
│   │   ├── diagnostic-stream.token.ts           DIAGNOSTIC_STREAM — the default handler's target
│   │   ├── standard-streams.ts                  the production OutputStream / DiagnosticStream
│   │   ├── logger-core.module.ts                ← BLOCKED · defineKeyed, contributeKeys (spec 013)
│   │   ├── index.ts                             "./core" — the keyed definition and the module live here
│   │   └── __tests__/
│   │       ├── create-logger-threshold.test.ts      Properties 5, 6
│   │       ├── create-logger-record.test.ts         Properties 1, 2, 4, 7
│   │       ├── create-logger-failure.test.ts        Properties 9, 10, 11, 15
│   │       ├── create-logger-renderer.test.ts       Properties 13, 14
│   │       ├── create-logger-context.test.ts        Properties 31, 32, 33
│   │       ├── buffered-writer.test.ts              Properties 21, 22, 23, 24
│   │       ├── resolve-logger-config.test.ts        Properties 8, 12
│   │       ├── severity-order.test.ts               cases severity-set-closed, severity-order-published
│   │       └── logger.test-d.ts                     criterion 11.6 — vitest typecheck mode
│   ├── redaction/
│   │   ├── sensitive-field-path.type.ts         SensitiveFieldPath — the path grammar
│   │   ├── compile-path-matcher.ts              `*`, `**`, `\.`
│   │   ├── mask-record.ts                       the Structural Pass — criteria 5.1, 5.2, 5.3
│   │   ├── sweep-masked-values.ts               the Value Sweep — criteria 5.6, 5.7
│   │   ├── redact.ts                            the Redaction Step — the two passes, in order
│   │   ├── index.ts
│   │   └── __tests__/
│   │       ├── mask-record.test.ts              Property 17
│   │       ├── sweep-masked-values.test.ts      Property 18
│   │       ├── redact-failure.test.ts           Property 19
│   │       └── redact-no-survivor.test.ts       Property 18 — the flagship generator
│   ├── drivers/
│   │   ├── console/
│   │   │   ├── console-log-writer.ts            criterion 8.1
│   │   │   ├── present-record.ts                criteria 8.2, 8.3 — the unrendered presentation
│   │   │   ├── console-logger-config.interface.ts
│   │   │   ├── create-console-logger.ts         callable today — no container needed
│   │   │   ├── define-console-logger.ts         defineFactory(LOGGER, …) today — cache's shape
│   │   │   ├── index.ts
│   │   │   └── __tests__/console-log-writer.test.ts     Property 29
│   │   └── null/
│   │       ├── null-log-writer.ts               criteria 8.5, 8.6
│   │       ├── create-null-logger.ts            callable today
│   │       ├── define-null-logger.ts            defineFactory(LOGGER, …) today — cache's shape
│   │       ├── index.ts
│   │       └── __tests__/null-log-writer.test.ts       Property 30
│   ├── errors/
│   │   ├── logger.error.ts                      abstract base — the shape cache's CacheError has
│   │   ├── unknown-severity.error.ts            criterion 2.7
│   │   ├── blank-source-context.error.ts        criterion 1.8
│   │   ├── invalid-driver-config.error.ts       criteria 2.8, 6.6
│   │   ├── unknown-renderer.error.ts            criterion 3.7
│   │   ├── index.ts
│   │   └── __tests__/logger-errors.test.ts
│   ├── index.ts                                 "." — types, tokens, errors. Binds nothing (7.8).
│   └── __tests__/
│       ├── conformance.test.ts                  Requirement 10 — Property 34 and five cases
│       ├── surface.test.ts                      Properties 25, 26, 28
│       ├── ambient-state.test.ts                Property 3
│       ├── renderer-reaches-driver.test.ts      Property 16 — criterion 4.8
│       ├── no-credential-fixture.test.ts        Property 20 — criteria 5.10, 11.7
│       └── keyed-composition.test.ts            ← BLOCKED · Properties 27 and case one-keyed-definition
├── AGENTS.md                                    records `drivers` (not `reporters`), and the cut aliases
├── README.md · CHANGELOG.md · LICENSE
├── manifest.json                                criterion 10.3 — `"archetype": "platform"`. See OQ 5.
├── package.json · turbo.jsonc · tsconfig.json
└── tsdown.config.ts · vitest.config.ts
```

**One file is blocked, and no more.** `logger-core.module.ts` needs `defineKeyed` and `contributeKeys`. Both `define-*-logger.ts` files ship today in the shape `packages/os/cache/src/drivers/memory/define-memory-cache.ts` already uses — `defineFactory(LOGGER, { inject, useFactory })` with the Driver Configuration as a closure parameter — and become Key Entry drivers when spec 013 lands, which changes where the configuration is written and nothing else. `requirements.md` Assumption 1 is exactly right about the consequence: Requirements 1, 3, 4, 9, 10 and 11 are buildable today, and criteria 2.8/2.9, 5.1–5.3/5.8 and 6.2/6.6/8.7 depend on the **shape** of a Key Entry's config and not on the verb — so `LoggerDriverConfig` and `resolve-logger-config.ts` are ordinary TypeScript over a plain object, written and tested first. The member reaches a green `typecheck`, `test` and `build` with one file absent, and Requirement 7's criteria 7.1, 7.2, 7.5 and 7.9 are the only ones that wait for it.

**The root barrel publishes no binding.** `Logger`, `LogWriter`, `LogRecord`, `ErrorSnapshot`, `StructuredContext`, `ContextValue`, `Severity`, `SEVERITY_ORDER`, `Renderer`, `RenderedRecord`, `RendererCatalog`, `EmissionFailure`, `EmissionFailureHandler`, `LoggerDriverConfig`, `SensitiveFieldPath`, `Clock`, `OutputStream`, the five tokens and the five error classes. Not `loggerKeyed`, not `loggerModule`, not a Driver — those are at `"./core"`, the same subset rule `packages/os/cache/src/index.ts` applies and the same departure from the `ts-platform` template's generated body (spec 014 Open Question 6, still open).

## Data Model

```mermaid
erDiagram
    LOG_RECORD ||--o| ERROR_SNAPSHOT : "records where one was supplied"
    LOG_RECORD ||--|| STRUCTURED_CONTEXT : "carries"
    KEY_ENTRY ||--|| LOGGER_DRIVER_CONFIG : "records"
    LOGGER_DRIVER_CONFIG ||--o{ SENSITIVE_FIELD_PATH : "names"
    LOGGER_INSTANCE ||--|| STRUCTURED_CONTEXT : "holds as Bound Context"
    LOGGER_INSTANCE ||--|| LOG_WRITER : "writes through"
    LOG_WRITER ||--o{ LOG_RECORD : "buffers up to Maximum Buffer Count"
    LOGGER_INSTANCE ||--o{ LOGGER_INSTANCE : "Child Logger of"
```

```typescript
/** What one Key Entry's `config` holds. Every field has a Serializable Representation. */
export interface LoggerDriverConfig {
  /** The Source Context a Logger Instance this Key produces starts with. Defaults to the Driver's Token Identity. */
  readonly source?: string;
  /** The Severity Threshold — criteria 2.3, 2.8, 2.9. */
  readonly level?: Severity;
  /** The Sensitive Field Paths — criteria 5.1, 5.2, 5.3. */
  readonly sensitivePaths?: readonly SensitiveFieldPath[];
  /** The Mask — criterion 5.8. */
  readonly mask?: string;
  /** The Maximum Buffer Count — criteria 6.2, 6.6. */
  readonly maximumBufferCount?: number;
  /** The name of a Renderer in the Renderer Catalog — criteria 4.1, 3.7. */
  readonly renderer?: string;
}

/** The same values with every default applied and every value validated. Frozen. */
export interface ResolvedLoggerConfig {
  readonly source: string;
  readonly level: Severity;
  readonly sensitivePaths: readonly SensitiveFieldPath[];
  readonly mask: string;
  readonly maximumBufferCount: number;
  readonly renderer: string | null;
}
```

| Field                                     | Type                              | Meaning                                                             | Mutable after write                                            |
| ----------------------------------------- | --------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------- |
| `LogRecord.severity`                      | `Severity`                        | How serious the emission is                                         | No — the record is frozen at assembly                          |
| `LogRecord.message`                       | `string`                          | The text the Consumer Author supplied                               | No — the Value Sweep produces a new record                     |
| `LogRecord.source`                        | `string`                          | Where the emission came from                                        | No — a Child Logger records its own                            |
| `LogRecord.instant`                       | `Date`                            | The Emission Instant, from the Clock                                | No — a `Date` a later step must not re-read                    |
| `LogRecord.context`                       | `StructuredContext`               | Bound Context merged with the supplied context, supplied winning    | No — the Structural Pass produces a new object                 |
| `LogRecord.error`                         | `ErrorSnapshot`                   | The raised value's name, message and call stack; `null` where none  | No                                                             |
| `ResolvedLoggerConfig.level`              | `Severity`                        | The Severity Threshold for this Key                                 | No — read once at Driver construction                          |
| `ResolvedLoggerConfig.sensitivePaths`     | `readonly string[]`               | The positions the Redaction Step masks                              | No — compiled to matchers once at Driver construction          |
| `ResolvedLoggerConfig.mask`               | `string`                          | What a masked position holds                                        | No                                                             |
| `ResolvedLoggerConfig.maximumBufferCount` | `number`                          | When a Buffer Drains                                                | No                                                             |
| `ResolvedLoggerConfig.renderer`           | `string \| null`                  | The Renderer Catalog name; `null` where the Key Entry recorded none | No — resolved to a `Renderer` once at Driver construction      |
| Buffer contents                           | `(LogRecord \| RenderedRecord)[]` | Records accepted and not yet written                                | Appended and emptied — the one mutable structure in the member |
| Bound Context                             | `StructuredContext`               | What a Logger Instance attaches to each record it emits             | No — `child()` produces a new one; criterion 9.4               |

**The four defaults, in one place** (`logger-defaults.ts`), because `requirements.md` Assumption 8 defers all four to design and a default scattered across four files is four defaults:

| Default                  | Value                                    | Why this one                                                                                                             |
| ------------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Severity Threshold       | `"info"`                                 | `debug` by default makes production noisy and makes turning a threshold **up** the common operation, which is backwards  |
| Mask                     | `"[REDACTED]"`                           | Reads as a deliberate replacement in a log line rather than as data. The reference's `***` reads as a value              |
| Maximum Buffer Count     | `1`                                      | Nothing accumulates, so criterion 6.1 holds literally and no record is pending at an unclean exit. Batching is asked for |
| Emission Failure Handler | writes one line to the Diagnostic Stream | Silence is defect 5. Writing **through the Logger** re-enters the Driver that just failed                                |

**No migrations.** The member holds no schema and no persisted state; the only durable effect it has is whatever a Driver's sink records.

## Correctness Properties

Property 1: A Log Record carries what the call site supplied
For every Severity in the Severity Set, every Message, every Structured Context and every raised value, the Log Record the selected Driver receives carries that Severity, that Message, the emitting Logger Instance's Source Context, each key and value of that Structured Context, and — where a raised value was supplied — that value's name, message and call stack.
**Validates: Requirements 1.1, 1.2, 1.4, 1.5**

Property 2: The Emission Instant is the injected Clock's, and nothing else's
For every instant the injected Clock reports and every emission issued while the Clock reports that instant, the Log Record's Emission Instant equals that instant; and for every module of the Logger Package, no module reads an instant from a source other than the injected Clock.
**Validates: Requirements 1.3, 11.3**

Property 3: The Logger Package holds no ambient state
For every module of the Logger Package, that module declares no module-scope binding that is reassigned after initialisation and no static class field assigned outside a constructor; and for every pair of Logger Instances neither of which is a Child Logger of the other, no object holding a Bound Context is reachable from both.
**Validates: Requirements 1.7, 9.6**

Property 4: Source Context validation is total across the surface
For every operation of the Logging Surface that accepts or resolves a Source Context, and for every Source Context that is empty or consists only of whitespace, that operation raises `BlankSourceContextError` naming the supplied Source Context and supplies no record to any Driver.
**Validates: Requirements 1.8**

Property 5: The Severity Threshold decides emission by the Severity Order alone
For every Severity in the Severity Set and every Severity Threshold in the Severity Set, the selected Driver receives a record for an emission at that Severity exactly when that Severity's rank in the Severity Order is greater than or equal to the Severity Threshold's rank.
**Validates: Requirements 2.3, 2.5, 2.6**

Property 6: Suppression precedes every later step
For every emission the Logging Surface suppresses, no Renderer is invoked and no Redaction Step is invoked for that emission.
**Validates: Requirements 2.4**

Property 7: A Severity outside the Severity Set is refused
For every value absent from the Severity Set, an emission supplied that value as its Severity raises `UnknownSeverityError` naming that value and each member of the Severity Set, and supplies no record to any Driver.
**Validates: Requirements 2.7**

Property 8: A Driver Configuration outside its admitted domain is refused at construction
For every Severity Threshold absent from the Severity Set and for every Maximum Buffer Count that is not an integer greater than zero, resolving a Driver Configuration recording that value raises `InvalidDriverConfigError` naming the Key and the offending value, and produces no Logger Instance.
**Validates: Requirements 2.8, 6.6**

Property 9: A Driver failure is contained and reported
For every Driver that raises while receiving a record, the emission returns without raising to the Consumer Author, and the Emission Failure Handler is invoked exactly once with that Driver's Token Identity and the raised value unwrapped.
**Validates: Requirements 3.1, 3.2**

Property 10: A failure report carries the record's identity and no part of its content
For every failure reported on the Emission Path, the reported value carries the Severity, the Source Context and the Emission Instant of the record that failed, and carries no Message, no key or value of that record's Structured Context and no part of that record's Error Snapshot; and for every diagnostic the Logger Package itself writes about a Driver, a Renderer or a Key Entry, that diagnostic is composed only of the Key, a Token Identity, a Renderer name and a Source Context.
**Validates: Requirements 3.4, 5.9**

Property 11: The failure path terminates
For every Emission Failure Handler that raises, the emission returns without raising to the Consumer Author, the raising handler is invoked no second time for that failure, and the failure is reported at most once more — through the default Emission Failure Handler — after which nothing is invoked.
**Validates: Requirements 3.5**

Property 12: A composition that cannot work is refused at construction
For every Key a Keyed Resolution Request names that the Key Table records no Key Entry for, and for every Renderer name a Key Entry records that the Renderer Catalog does not hold, construction raises naming that Key together with the Keys the Key Table records, or that Key together with that Renderer name, and produces no Logger Instance.
**Validates: Requirements 3.6, 3.7**

Property 13: A declared Renderer's output is what the Driver receives
For every Key Entry recording a Renderer and every emission that is not suppressed, the value the Key's Driver receives is the value that Renderer returned; and for every Key Entry recording no Renderer, the value the Key's Driver receives is the Log Record itself.
**Validates: Requirements 4.1, 4.2**

Property 14: A Rendered Record carries the record's context and error
For every Log Record carrying Structured Context and, where one was supplied, an Error Value, the Rendered Record a Renderer produces from it carries each key and value of that Structured Context and that Error Value's name, message and call stack.
**Validates: Requirements 4.4, 4.5**

Property 15: A Renderer failure costs the record and is reported
For every Renderer that raises while producing a Rendered Record, the Key's Driver receives no value for that emission, and the Emission Failure Handler is invoked exactly once with that Renderer's name and the raised value.
**Validates: Requirements 4.6, 4.7**

Property 16: There is one write call site, and rendering dominates it
For every module of the Logger Package, a call to a `LogWriter`'s write operation occurs in exactly one module; and on every path reaching that call, the Redaction Step has returned a value and, where the Key Entry records a Renderer, the argument to that call is the value that Renderer returned.
**Validates: Requirements 4.8**

Property 17: The Structural Pass masks exactly the declared positions, at any depth and in every list element
For every Log Record, every set of Sensitive Field Paths and every position within that Log Record's Structured Context or Error Snapshot — including a position nested at any depth up to the Maximum Traversal Depth and a position inside each element of a list at any depth — the value the Redaction Step produces at that position equals the Mask exactly when a Sensitive Field Path matches that position, and equals the original value otherwise.
**Validates: Requirements 5.1, 5.2, 5.3**

Property 18: No declared-sensitive value survives anywhere in what a Driver receives
For every Log Record, every set of Sensitive Field Paths, and every primitive value placed at a matched position — and for every additional occurrence of that value's string form in the Message, in the Error Snapshot's message, in the Error Snapshot's call stack, or in any other string the Log Record holds — the value every step after the Redaction Step observes, including the Renderer's input and the value the selected Driver receives, contains no occurrence of that string form.
**Validates: Requirements 4.3, 5.6, 5.7**

Property 19: A masking failure suppresses the record and is reported
For every Redaction Step that raises while processing a Log Record, no Driver receives any value for that emission, and the Emission Failure Handler is invoked exactly once with the raised value and that Log Record's Source Context.
**Validates: Requirements 5.4, 5.5**

Property 20: No file of the member records a credential-shaped value, and no test compares a masked value to its unmasked value
For every file within the Logger Package, that file contains no string literal matching the Credential Shape; and for every test of the Logger Package, no generated sensitive value appears as the expected operand of an equality or containment assertion applied to a masked value. Where either holds, the Workspace Quality Gate reports a failure naming that file.
**Validates: Requirements 5.10, 11.7**

Property 21: Emission and Child Logger creation accumulate nothing beyond a bounded Buffer
For every sequence of emissions and Child Logger creations issued against one Logger Instance, the only structure of the Logger Package whose size changes is that Logger Instance's Driver's Buffer, and no structure the parent Logger Instance holds changes size when a Child Logger is created.
**Validates: Requirements 6.1, 6.7**

Property 22: A Buffer is bounded by its Maximum Buffer Count and is empty after a Drain
For every Maximum Buffer Count of N greater than zero and every sequence of emissions, the number of records the Buffer holds after each emission is at most N, and the number of records it holds after any Drain finishes is zero.
**Validates: Requirements 6.2, 6.4**

Property 23: Disposal drains and reports when the draining has finished
For every Logger Instance and every set of records accepted and not yet written, disposing that Logger Instance causes each of those records to be written before the disposal reports completion, and a second disposal reports completion having written nothing further.
**Validates: Requirements 6.3**

Property 24: A Drain failure is reported per failing record
For every Drain in which a Driver raises for K of the records being written, the Emission Failure Handler is invoked exactly K times, each with that Driver's Token Identity and the value raised for that record, and every record for which the Driver did not raise is written.
**Validates: Requirements 6.5**

Property 25: The member's published vocabulary names the implementation set once, as `drivers`
For every symbol the Logger Package publishes, that symbol does not name the set the Key Table selects among "reporters", "channels", "sinks", "transports" or "destinations"; where one does, the Workspace Quality Gate reports a failure naming that symbol.
**Validates: Requirements 7.7**

Property 26: The root entry point binds nothing
For every symbol the Logger Package's `"."` entry point exports, that symbol is a type, a Token, an error class or a plain value, and none of them is a Provider Definition or a module declaration; where one is, the Workspace Quality Gate reports a failure naming that entry point.
**Validates: Requirements 7.8**

Property 27: A contributed Key Entry answers for its Key
For every module contributing a Key Entry for the Logger Package's Keyed Token, a Keyed Resolution Request naming that Key returns a Logger Instance produced by that Key Entry's Driver rather than by any Key Entry the Logger Package's own Key Table records.
**Validates: Requirements 7.9**

Property 28: A Driver is reachable only through a Key Entry
For every published operation of the Logger Package, no parameter of that operation accepts an implementation of the Logger Port Type or of `LogWriter` from a caller; and for every module of the Logger Package, the set of available Drivers is read from no value other than the Key Table of a Keyed Provider Definition resolved within the resolver that produced the Logger Instance. Where either holds otherwise, the Workspace Quality Gate reports a failure naming that operation or that module.
**Validates: Requirements 7.10, 7.11**

Property 29: The Console Driver writes every record it receives, whole, and filters nothing
For every record the Console Driver receives, that record's Severity, Source Context, Message, each key and value of its Structured Context and — where one is present — its Error Snapshot's name, message and call stack appear in what the Console Driver writes to the output stream; and for every Severity in the Severity Set, the Console Driver writes every record it receives at that Severity.
**Validates: Requirements 8.1, 8.2, 8.3, 8.4**

Property 30: The Null Driver accepts everything, holds nothing and Drains
For every sequence of records supplied to the Null Driver, every record is accepted, nothing is written to any stream, and every Drain reports completion.
**Validates: Requirements 8.5, 8.6**

Property 31: Bound Context travels with the record and yields to the call site
For every Logger Instance carrying a Bound Context and every Structured Context supplied with an emission, the Log Record's Structured Context holds each key of the Bound Context and each key of the supplied Structured Context, and for every key both record, holds the supplied value.
**Validates: Requirements 9.1, 9.2**

Property 32: A Child Logger inherits, and leaves its parent unchanged
For every Logger Instance and every Structured Context supplied to `child`, the Child Logger's Bound Context equals the parent's Bound Context overridden by that Structured Context key by key, and the parent's Bound Context after the call equals the parent's Bound Context before it.
**Validates: Requirements 9.3, 9.4**

Property 33: Bound Context does not cross Logger Instances
For every pair of Logger Instances neither of which is a Child Logger of the other, and for every emission through one of them, the Log Record's Structured Context holds no key that only the other's Bound Context records.
**Validates: Requirements 9.5**

Property 34: Member non-conformance is reported by the gate
For every dependency the Logger Package's manifest records with a literal version string, and for every module within the Logger Package recording a product name, a brand name or a project identifier, the Workspace Quality Gate reports a failure naming that dependency or that module.
**Validates: Requirements 10.6, 10.7**

### Requirement coverage

| Requirement | Criterion | Classification | Covered by                                            |
| ----------- | --------- | -------------- | ----------------------------------------------------- |
| 1           | 1.1       | Universal      | Property 1                                            |
| 1           | 1.2       | Universal      | Property 1                                            |
| 1           | 1.3       | Universal      | Property 2                                            |
| 1           | 1.4       | Universal      | Property 1                                            |
| 1           | 1.5       | Universal      | Property 1                                            |
| 1           | 1.6       | Example        | Testing Strategy, case `instance-from-resolution`     |
| 1           | 1.7       | Universal      | Property 3                                            |
| 1           | 1.8       | Universal      | Property 4                                            |
| 2           | 2.1       | Example        | Testing Strategy, case `severity-set-closed`          |
| 2           | 2.2       | Example        | Testing Strategy, case `severity-order-published`     |
| 2           | 2.3       | Universal      | Property 5                                            |
| 2           | 2.4       | Universal      | Property 6                                            |
| 2           | 2.5       | Universal      | Property 5                                            |
| 2           | 2.6       | Universal      | Property 5                                            |
| 2           | 2.7       | Universal      | Property 7                                            |
| 2           | 2.8       | Universal      | Property 8                                            |
| 2           | 2.9       | Example        | Testing Strategy, case `default-threshold-is-info`    |
| 3           | 3.1       | Universal      | Property 9                                            |
| 3           | 3.2       | Universal      | Property 9                                            |
| 3           | 3.3       | Example        | Testing Strategy, case `default-failure-handler`      |
| 3           | 3.4       | Universal      | Property 10                                           |
| 3           | 3.5       | Universal      | Property 11                                           |
| 3           | 3.6       | Universal      | Property 12                                           |
| 3           | 3.7       | Universal      | Property 12                                           |
| 4           | 4.1       | Universal      | Property 13                                           |
| 4           | 4.2       | Universal      | Property 13                                           |
| 4           | 4.3       | Universal      | Property 18                                           |
| 4           | 4.4       | Universal      | Property 14                                           |
| 4           | 4.5       | Universal      | Property 14                                           |
| 4           | 4.6       | Universal      | Property 15                                           |
| 4           | 4.7       | Universal      | Property 15                                           |
| 4           | 4.8       | Universal      | Property 16                                           |
| 5           | 5.1       | Universal      | Property 17                                           |
| 5           | 5.2       | Universal      | Property 17                                           |
| 5           | 5.3       | Universal      | Property 17                                           |
| 5           | 5.4       | Universal      | Property 19                                           |
| 5           | 5.5       | Universal      | Property 19                                           |
| 5           | 5.6       | Universal      | Property 18                                           |
| 5           | 5.7       | Universal      | Property 18                                           |
| 5           | 5.8       | Example        | Testing Strategy, case `default-mask`                 |
| 5           | 5.9       | Universal      | Property 10                                           |
| 5           | 5.10      | Universal      | Property 20                                           |
| 6           | 6.1       | Universal      | Property 21                                           |
| 6           | 6.2       | Universal      | Property 22                                           |
| 6           | 6.3       | Universal      | Property 23                                           |
| 6           | 6.4       | Universal      | Property 22                                           |
| 6           | 6.5       | Universal      | Property 24                                           |
| 6           | 6.6       | Universal      | Property 8                                            |
| 6           | 6.7       | Universal      | Property 21                                           |
| 7           | 7.1       | Example        | Testing Strategy, case `one-keyed-definition`         |
| 7           | 7.2       | Example        | Testing Strategy, case `key-table-holds-both-drivers` |
| 7           | 7.3       | Example        | Testing Strategy, case `port-declared-in-member`      |
| 7           | 7.4       | Example        | Testing Strategy, case `port-named-for-capability`    |
| 7           | 7.5       | Example        | Testing Strategy, case `console-is-default-key`       |
| 7           | 7.6       | Example        | Testing Strategy, case `drivers-directory`            |
| 7           | 7.7       | Universal      | Property 25                                           |
| 7           | 7.8       | Universal      | Property 26                                           |
| 7           | 7.9       | Universal      | Property 27                                           |
| 7           | 7.10      | Universal      | Property 28                                           |
| 7           | 7.11      | Universal      | Property 28                                           |
| 8           | 8.1       | Universal      | Property 29                                           |
| 8           | 8.2       | Universal      | Property 29                                           |
| 8           | 8.3       | Universal      | Property 29                                           |
| 8           | 8.4       | Universal      | Property 29                                           |
| 8           | 8.5       | Universal      | Property 30                                           |
| 8           | 8.6       | Universal      | Property 30                                           |
| 8           | 8.7       | Example        | Testing Strategy, case `console-values-from-config`   |
| 9           | 9.1       | Universal      | Property 31                                           |
| 9           | 9.2       | Universal      | Property 31                                           |
| 9           | 9.3       | Universal      | Property 32                                           |
| 9           | 9.4       | Universal      | Property 32                                           |
| 9           | 9.5       | Universal      | Property 33                                           |
| 9           | 9.6       | Universal      | Property 3                                            |
| 10          | 10.1      | Example        | Testing Strategy, case `task-names`                   |
| 10          | 10.2      | Example        | Testing Strategy, case `catalog-references`           |
| 10          | 10.3      | Example        | Testing Strategy, case `archetype-declared`           |
| 10          | 10.4      | Example        | Testing Strategy, case `tier-tag`                     |
| 10          | 10.5      | Example        | Testing Strategy, case `root-entry-point`             |
| 10          | 10.6      | Universal      | Property 34                                           |
| 10          | 10.7      | Universal      | Property 34                                           |
| 11          | 11.1      | Example        | Testing Strategy, case `verify-green`                 |
| 11          | 11.2      | Example        | Testing Strategy, case `clock-is-injected`            |
| 11          | 11.3      | Universal      | Property 2                                            |
| 11          | 11.4      | Example        | Testing Strategy, case `no-external-dependency`       |
| 11          | 11.5      | Example        | Testing Strategy, case `no-process-but-the-runner`    |
| 11          | 11.6      | Example        | Testing Strategy, case `port-names-no-driver`         |
| 11          | 11.7      | Universal      | Property 20                                           |

87 criteria, 87 rows. 64 universal, 23 example.

## Error Handling

The member draws one line through every failure it can have, and the line is **who the failure is a defect of**:

- **A program defect throws to the Consumer Author.** A Severity outside the set, a blank Source Context, a Driver Configuration outside its domain, a Renderer name nothing holds. The call site can fix all four, and failing loudly at the earliest of them is what stops the reference's defect 9 — an unrecognised severity string silently becoming `info`.
- **Suppression is silent.** A below-threshold record produces no report, no diagnostic and no trace. `requirements.md` Assumption 4 makes this structural: suppression is the threshold doing its job.
- **A sink failure is reported, never raised and never silent.** The Redaction Step, a Renderer, a Driver's write and a Driver's Drain all report through the Emission Failure Handler. The reference's four empty `catch` blocks are the whole reason Requirement 3 exists.

### Error hierarchy

```mermaid
graph TD
    LE["LoggerError (abstract)<br/>code: STACKRA_LOGGER_*"] --> US["UnknownSeverityError<br/>STACKRA_LOGGER_UNKNOWN_SEVERITY"]
    LE --> BS["BlankSourceContextError<br/>STACKRA_LOGGER_BLANK_SOURCE_CONTEXT"]
    LE --> ID["InvalidDriverConfigError<br/>STACKRA_LOGGER_INVALID_DRIVER_CONFIG"]
    LE --> UR["UnknownRendererError<br/>STACKRA_LOGGER_UNKNOWN_RENDERER"]
    EF["EmissionFailure — data, not an error<br/>stage · driver · renderer · error · severity · source · instant"]
```

```typescript
/** The base error for every Logger Package rejection. The shape `packages/os/cache` uses. */
export abstract class LoggerError extends Error {
  abstract readonly code: string;
  constructor(message: string) {
    super(message);
    this.name = this.constructor.name;
  }
}
```

`EmissionFailure` is deliberately **not** in the hierarchy. A reported failure is data handed to a handler, and making it an error class would invite `throw`ing it — which is exactly what criteria 3.1 and 3.5 forbid.

| Failure                                                          | Detected                                            | Response                                                                 | Caller sees                                               | Retries                                   |
| ---------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------- | ----------------------------------------- |
| Severity absent from the Severity Set                            | `assertSeverity`, first statement of `log`          | Throw; nothing is assembled                                              | `UnknownSeverityError` naming the value and the set       | No — a program defect                     |
| Source Context blank                                             | `assertSourceContext`, at construction and at `log` | Throw; nothing is assembled                                              | `BlankSourceContextError` naming the value                | No — a program defect                     |
| Severity below the Severity Threshold                            | rank comparison, before the Clock is read           | Return. No Renderer, no Redaction Step, no Driver, **no report**         | nothing                                                   | Not applicable — this is the design       |
| Severity Threshold absent from the Severity Set                  | `resolveLoggerConfig`, at Driver construction       | Throw; no Logger Instance is produced                                    | `InvalidDriverConfigError` naming the Key and the value   | No — Host construction fails              |
| Maximum Buffer Count not an integer above zero                   | `resolveLoggerConfig`, at Driver construction       | Throw; no Logger Instance is produced                                    | `InvalidDriverConfigError` naming the Key and the value   | No — Host construction fails              |
| Renderer name the Renderer Catalog does not hold                 | `resolveLoggerConfig`, at Driver construction       | Throw; no Logger Instance is produced                                    | `UnknownRendererError` naming the Key and the name        | No — Host construction fails              |
| Key with no Key Entry in the Key Table                           | spec 013, at Host construction                      | Spec 013's diagnostic naming the Key and the Key List                    | Spec 013's error                                          | No — Host construction fails              |
| Structured Context deeper than the Maximum Traversal Depth       | the Structural Pass                                 | Replace the subtree with the Mask; **do not raise**                      | nothing — the record is emitted, that subtree masked      | Not applicable                            |
| A cycle in Structured Context                                    | the Structural Pass's seen-set                      | Replace the repeated reference with the Mask; **do not raise**           | nothing                                                   | Not applicable                            |
| Redaction Step raises (a throwing getter, a throwing `toString`) | `createLogger`'s `try` around `redact`              | **Suppress the record.** Report `stage: "redact"`. Return                | nothing — no Driver received anything                     | No — the record is gone, by design        |
| Renderer raises                                                  | `createLogger`'s `try` around `render`              | Suppress the record. Report `stage: "render"` with the Renderer's name   | nothing                                                   | No                                        |
| Driver raises on `write`                                         | `createLogger`'s `try` around the one write call    | Report `stage: "write"` with the Driver's Token Identity. Complete       | nothing — criterion 3.1                                   | No — a Driver that retries does so itself |
| Driver raises on `drain` for a record                            | `bufferedWriter.drain`                              | Report `stage: "drain"` per failing record; write the rest; Buffer empty | nothing — or the disposal's promise, which still resolves | No — criterion 6.4 forbids retention      |
| A supplied Emission Failure Handler raises                       | the report wrapper                                  | Report that failure **once** through the default handler                 | nothing — criterion 3.5                                   | No                                        |
| The default Emission Failure Handler raises                      | the report wrapper                                  | Terminal Report: swallow. The one empty `catch` in the member            | nothing                                                   | No — there is nowhere left to report      |

**Partial-failure ordering.** Three orderings matter; each is chosen so that any prefix leaves a state a reader can reason about.

- **The Emission Path.** Every step before `writer.write` is pure: a validation, a comparison, a Clock read, two object constructions and a string transform. **Nothing durable happens before the last step**, so aborting at any earlier point leaves no partial record anywhere and needs no reconciliation — which is what makes suppression (criteria 5.4, 4.7) a safe response rather than a half-applied write. The only effect an aborted emission can have is at most one invocation of the Emission Failure Handler.
- **Validate before anything, at construction rather than at emission.** The Severity Threshold, the Maximum Buffer Count and the Renderer name are all checked in `resolveLoggerConfig` before a Logger Instance exists, so a misconfigured composition fails at Host construction and never emits one wrong record. The reference discovered a missing reporter at dispatch and skipped it in silence (defect 3).
- **The Drain.** The batch leaves the Buffer first, then each record is written, then each failure is reported. Criterion 6.4 requires the Buffer to be empty when the Drain finishes, so the reconciliation story is explicit and not pretended away: **records a Drain could not write are lost and reported**, one report per record. The reference lost them with no report at all, from the same `splice`-then-write ordering.

## Testing Strategy

Every Property has a generator and an assertion; every EXAMPLE criterion has a named case. `@stackra/testing` supplies two of the three fixtures the suite needs — `createTestClock()` for the Clock and `createAssertableProxy<LogWriter>()` for an instrumented writer — and the third, a capturing `OutputStream`, is four lines in the member's own test helpers.

### Property generators and assertions

| Property   | Generator / domain                                                                                                                                                                                                                    | Assertion                                                                                                                                                                                                                           |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1          | random Severities × Messages × Structured Contexts from a `ContextValue` grammar (nested objects, lists, `null`, `undefined`) × `Error` / non-`Error` / absent                                                                        | the record the instrumented writer received carries every supplied key, value, name, message and stack                                                                                                                              |
| 2          | random `TestClock` instants × N emissions per instant                                                                                                                                                                                 | every record's Emission Instant equals the reported instant; a source read finds no `Date.now`/`new Date()` outside `system-clock.ts`                                                                                               |
| 3          | every `.ts` file under `src/`                                                                                                                                                                                                         | no reassigned module-scope binding, no `static` assignment outside a constructor; two independent Logger Instances share no context object                                                                                          |
| 4          | a blank-string grammar (empty, spaces, tabs, newlines, U+00A0) × every surface point taking a Source Context                                                                                                                          | each raises `BlankSourceContextError`; the instrumented writer recorded nothing                                                                                                                                                     |
| 5, 6       | the cross product Severity × Severity Threshold (25 pairs) × random emissions                                                                                                                                                         | the writer received a record exactly on `rank ≥ threshold`; for every suppressed emission an instrumented Renderer and an instrumented `redact` recorded zero calls                                                                 |
| 7          | random strings and non-strings absent from the Severity Set                                                                                                                                                                           | `UnknownSeverityError` whose message names the value and all five members                                                                                                                                                           |
| 8          | Severity Thresholds outside the set; Maximum Buffer Counts of `0`, `-1`, `1.5`, `NaN`, `Infinity`, and valid N as a control                                                                                                           | the first two groups raise naming the Key and the value; the control constructs                                                                                                                                                     |
| 9          | writers raising on a random subset of a random emission sequence                                                                                                                                                                      | no emission raised; the handler fired once per failing write with that writer's identity and the same error reference                                                                                                               |
| 10         | random records × a failure injected at each of the four stages                                                                                                                                                                        | the reported value's own keys are exactly the seven declared; a deep scan finds no Message, context value or stack in it                                                                                                            |
| 11         | handlers that raise; then a default handler that also raises                                                                                                                                                                          | the emission returns; the raising handler is called once; the default is called at most once more; nothing escapes                                                                                                                  |
| 12         | Key Entries recording Renderer names absent from a random catalog; requests naming absent Keys                                                                                                                                        | construction raises naming the Key and the name, or the Key and the Key List; no instance is produced                                                                                                                               |
| 13, 14     | random Key Entries with and without a Renderer × an instrumented Renderer returning a tagged string                                                                                                                                   | with a Renderer the writer received exactly the tagged string; without one, the Log Record object; the rendered text contains every context key, value and error field                                                              |
| 15         | Renderers raising on a random subset of emissions, plus `jsonRenderer` over a `BigInt` and over a cycle                                                                                                                               | the writer received nothing for those emissions; the handler fired once with the Renderer's name                                                                                                                                    |
| 16         | every `.ts` file under `src/`                                                                                                                                                                                                         | exactly one module calls a `LogWriter`'s write; in it, the argument's assignment is dominated by the `redact` call and by the Renderer call                                                                                         |
| 17         | random records × random Sensitive Field Path sets over a path grammar (`a.b`, `a.*.c`, `**.c`, escaped `\.`) × a sensitive value planted at a **random position** — nested at depths 1–8, inside list elements, inside lists of lists | every matched position holds the Mask; every unmatched position holds its original value, compared structurally against an independently computed expectation                                                                       |
| 18         | the same generator, planting the value at a random position **and** interpolating its string form into the Message, the Error message, the Error stack and a random sibling string field                                              | a full recursive scan of the Renderer's input and of the value the writer received finds **zero** occurrences of the planted value's string form — the flagship assertion, and the one that would have failed against the reference |
| 19         | records whose context holds a throwing getter, a throwing `toString`, a throwing `Symbol.toPrimitive`, at random depths                                                                                                               | the writer recorded nothing; the handler fired once with the raised error and the record's Source Context                                                                                                                           |
| 20         | every file under `packages/os/logger/`                                                                                                                                                                                                | no literal matches the Credential Shape; no generated sensitive value appears as the expected operand of a positive matcher                                                                                                         |
| 21, 22     | random emission and `child` sequences × Maximum Buffer Counts of 1, 2 and random N, with the held count sampled after every operation                                                                                                 | the held count never exceeds N and is zero after each Drain; no other structure's size changed; the parent's context object is identical by reference and by value                                                                  |
| 23         | random numbers of accepted records × disposal × a second disposal                                                                                                                                                                     | every accepted record reached the inner writer before the promise resolved; the second disposal wrote nothing                                                                                                                       |
| 24         | inner writers raising for a random subset of a batch                                                                                                                                                                                  | exactly one report per failing record; every non-failing record written; the Buffer empty                                                                                                                                           |
| 25, 26, 28 | the member's export lists and every module's source                                                                                                                                                                                   | no forbidden word names the implementation set; the root exports no Provider Definition or module; no published parameter takes a `Logger` or a `LogWriter`; no driver set is read from outside a resolver                          |
| 27         | a second module contributing a Key Entry — **blocked** with Requirement 7                                                                                                                                                             | a request naming that Key resolves to the contributed Driver                                                                                                                                                                        |
| 29         | random records, rendered and unrendered, × every Severity × a capturing `OutputStream`                                                                                                                                                | each field appears in the captured text; the count written equals the count received for every Severity                                                                                                                             |
| 30         | the Property 1 generator applied to the Null Driver, plus Drains at random points                                                                                                                                                     | every record accepted; the capturing stream holds nothing; every Drain resolves                                                                                                                                                     |
| 31, 32, 33 | random Bound Contexts × random per-call contexts with deliberate key collisions × chains of `child` 1–5 deep × pairs of unrelated Logger Instances                                                                                    | supplied wins per key; the child's context equals the computed merge; the parent is unchanged; no key crosses instances                                                                                                             |
| 34         | the member's `package.json` and every module                                                                                                                                                                                          | every dependency is `catalog:` or `workspace:*`; no product name, brand name or project identifier appears                                                                                                                          |

**Property 18's generator is the instrument this spec exists for, so it is specified rather than described.** One case is: build a random `ContextValue` tree of depth up to 8 containing at least one list of objects; pick a random position in it; plant a generated random value (never a literal, per criterion 5.10) at that position; derive the Sensitive Field Path that addresses that position; interpolate the value's string form into the Message, into an `Error`'s message, into a synthetic stack, and into one unrelated string field elsewhere in the tree; emit; then scan every string reachable from the Renderer's input and from what the writer received. The assertion is absence, never comparison — asserting `expect(text).not.toContain(value)` is the only form criterion 11.7 admits, and the positive form is what Property 20's check forbids.

**Properties 3, 16, 20, 25, 26, 28 and 34 are source-reading tests, not generated ones.** They are the member-local stand-ins for checks that do not exist (Component 11, Open Question 2). They are weaker than a repository gate in exactly one way that matters: they hold for this member and stop at its boundary, so the thirteen further driver packages inherit the rule only by copying the test.

### Example-level test cases

| Case                           | Derived from | Setup                                                                 | Expected                                                                                                                                                                       |
| ------------------------------ | ------------ | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `instance-from-resolution`     | 1.6          | resolve `LOGGER` from a composition; read the member's exports        | every Logger Instance came from a resolution; no factory is published that produces one without one ← **blocked**                                                              |
| `severity-set-closed`          | 2.1          | read the published `Severity` type and `SEVERITY_ORDER`               | five members: `debug`, `info`, `warn`, `error`, `fatal`; no `silent`                                                                                                           |
| `severity-order-published`     | 2.2          | read `SEVERITY_ORDER` and `rankOf`                                    | the tuple is the order; `rankOf` is its index; the tuple is frozen                                                                                                             |
| `default-threshold-is-info`    | 2.9          | resolve a Driver Configuration recording no `level`                   | the effective Severity Threshold is `"info"`                                                                                                                                   |
| `default-failure-handler`      | 3.3          | construct with no `EMISSION_FAILURE_HANDLER` binding; fail a write    | one line on the Diagnostic Stream carrying stage, driver, severity, source and instant — and no record content                                                                 |
| `default-mask`                 | 5.8          | a Key Entry recording a Sensitive Field Path and no `mask`            | the masked position holds `"[REDACTED]"`                                                                                                                                       |
| `one-keyed-definition`         | 7.1          | read the member's exported keyed definitions                          | exactly one, whose Keyed Token is `LOGGER` ← **blocked**                                                                                                                       |
| `key-table-holds-both-drivers` | 7.2          | read the Key Table                                                    | Keys `console` and `null` are present ← **blocked**                                                                                                                            |
| `port-declared-in-member`      | 7.3          | resolve `Logger`'s declaration site                                   | a file under `packages/os/logger/src`, not an import from another member                                                                                                       |
| `port-named-for-capability`    | 7.4          | read the Port Type's name                                             | it is `Logger`                                                                                                                                                                 |
| `console-is-default-key`       | 7.5          | read the Default Key                                                  | `"console"` ← **blocked**                                                                                                                                                      |
| `drivers-directory`            | 7.6          | list the member's `src/`                                              | a directory named `drivers` holds both Drivers; no directory named `reporters`                                                                                                 |
| `console-values-from-config`   | 8.7          | read `ConsoleLogWriter`'s constructor and the driver's Injection List | every configurable value comes from `ConsoleLoggerConfig`; the stream and the Clock come from the Injection List; nothing is read from module scope or from `process` directly |
| `task-names`                   | 10.1         | read `package.json` scripts                                           | the seven names are present                                                                                                                                                    |
| `catalog-references`           | 10.2         | read every dependency version                                         | each is `catalog:`, `catalog:<name>` or `workspace:*`                                                                                                                          |
| `archetype-declared`           | 10.3         | read the member's `manifest.json`                                     | `archetype` is `"platform"` — see Open Question 5                                                                                                                              |
| `tier-tag`                     | 10.4         | read `turbo.jsonc`                                                    | `tags` contains `tier:lib`                                                                                                                                                     |
| `root-entry-point`             | 10.5         | read `package.json` exports                                           | `"."` resolves to the built root; `"./core"` is the second subpath                                                                                                             |
| `verify-green`                 | 11.1         | run the repository's verify command                                   | the member's `format:check`, `lint`, `typecheck`, `test` and `build` pass                                                                                                      |
| `clock-is-injected`            | 11.2         | read every Driver's Injection List and grep the member                | each names `CLOCK`; no module outside `system-clock.ts` constructs a `Date` from the ambient clock                                                                             |
| `no-external-dependency`       | 11.4         | read the manifest                                                     | `dependencies` holds only `workspace:*` entries                                                                                                                                |
| `no-process-but-the-runner`    | 11.5         | run the member's test task                                            | it completes with no server, container or database, and reads no process output — the capturing `OutputStream` is why                                                          |
| `port-names-no-driver`         | 11.6         | `logger.test-d.ts`                                                    | `Logger`'s declaration references no type declared under `src/drivers/`; a `@ts-expect-error` guards the reverse                                                               |

### Out of scope for automated testing

- **Criterion 7.9 and four cases are blocked**, all on `defineKeyed`: `keyed-composition.test.ts`, `instance-from-resolution`, `one-keyed-definition`, `key-table-holds-both-drivers`, `console-is-default-key`. They are the last wave, per `requirements.md` Assumption 1.
- **Nine of the eleven gate criteria have no repository check.** The member-local source-reading tests above stand in. Open Question 2.
- **Criterion 11.1 is the repository's own command**, not a test this member writes.

## Open Questions

| #   | Question                                                                                                                                                                                                                                                                                                                                                                                                         | Blocking?                                             | Assumed for now                                                                                                                                                                                                                                                                 | Resolved by                                             |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| 1   | **`apps/academorix/docs/src/adr/0050-observability.md` is Proposed and says a member adding a shared logger interface ahead of its acceptance "is doing so without a recorded decision behind it."** Its option 3 is this member. `requirements.md` names no ADR here because none existed when it was written.                                                                                                             | **Yes — for the member landing, not for this design** | The design proceeds and cites ADR-0050 as a collision, never as authority. Nothing here depends on which option is Accepted except whether the member exists; option 3 requires no change, option 2 cancels the spec.                                                           | `architecture-guardian`, moving ADR-0050 to Accepted    |
| 2   | **Nine of the eleven gate criteria have no check, and this member is outside `STRUCT_SCOPE`** (`["packages/os/contracts", "packages/os/metadata", "packages/os/testing", "packages/os/container"]`). Criterion 5.10 is partly covered by `gitleaks` at pre-commit and in CI — but not by `pnpm verify`, and gitleaks sees nothing of criterion 11.7; 4.8 is the check that would have caught the dead formatter. | No — the design can be built and tested locally       | The six codes in Component 11, run as member-local source-reading tests, plus the scope widening to `packages/os/logger` and `packages/os/cache`. Spec 014's Open Question 3 is the same finding one member earlier.                                                            | `release-operations` with `architecture-guardian`       |
| 3   | **Four defaults and one destructive rule.** Severity Threshold `"info"`, Mask `"[REDACTED]"`, Maximum Buffer Count `1`, a default handler that writes to the Diagnostic Stream — and the Value Sweep's refusal of a minimum length, which means a Sensitive Field Path holding `1` replaces every `1` in every string the record holds.                                                                          | No                                                    | All four as tabled in Data Model; the Value Sweep uniform, with no length floor and no type filter. Every mitigation is a rule that lets some declared-sensitive value through for readability.                                                                                 | The repository owner                                    |
| 4   | **The default Emission Failure Handler writes no part of the raised error**, because criterion 5.9 limits the Logger Package's own diagnostic to the Key, the Token Identity and the Source Context, and a raised error may embed the record. That makes the default handler nearly useless for debugging a Driver.                                                                                              | No                                                    | Strict compliance: stage, driver, renderer, severity, source, instant. A Composition Author who needs the error supplies a handler and receives it as an object. If 5.9 was meant to permit the error's `name`, say so.                                                         | `architecture-guardian` with the repository owner       |
| 5   | **Criterion 10.3's "manifest" has no per-member file.** `manifest.json` exists only as a scaffold template; `packages/os/cache/` carries none, so the criterion's cache-equivalent is satisfied only by the template it was copied from.                                                                                                                                                                         | No                                                    | This member carries its own `manifest.json` declaring `"archetype": "platform"`. That makes it inconsistent with cache until cache gains one, which is the cheaper of the two inconsistencies.                                                                                  | `package-steward`                                       |
| 6   | **`Logger` publishes one `log(severity, …)` and no `info()`/`warn()`/`error()` aliases**, on the precedent that cut `decrement` from `Cache` and the reference's 23-operation facade. Every logger a reader has used has the five.                                                                                                                                                                               | No                                                    | One verb. Adding the five later is additive and breaks no call site; removing them would not be.                                                                                                                                                                                | The repository owner                                    |
| 7   | **Criterion 8.7's reading.** "THE Console Driver SHALL take each value it needs beyond the record from its Driver Configuration" — the output stream is a value it needs, and a stream has no Serializable Representation, so it cannot be in a Key Entry's `config` (spec 013 asserts JSON).                                                                                                                    | No                                                    | Every **configurable value** from Driver Configuration; every **dependency** from the Injection List; nothing from module scope or from `process` directly. The criterion's target is the reference's habit of reaching module scope.                                           | `spec-author` on the next revision of `requirements.md` |
| 8   | **Who owns the Token Identity `"Clock"`?** `packages/os/cache/src/core/clock.token.ts` already declares `defineToken<Clock>("Clock")`, and Token Identity **is** the description string — so this member declaring its own resolves to the same binding by accident rather than by decision. Spec 014's Open Question 1 predicted the second member; this is it.                                                 | No                                                    | This member declares `Clock` and `CLOCK` locally with identity `"Clock"`, structurally identical to cache's. If `@stackra/contracts` takes ownership, both members re-export and no call site changes.                                                                          | `architecture-guardian`, against ADR-0035               |
| 9   | **Should `Logger` carry a brand so a Driver Author cannot hand-roll a surface that skips the Redaction Step?** The guarantee behind Properties 16–19 is "the only way to produce a `Logger` is `createLogger`", and today that is a convention plus a source-reading check, not a type.                                                                                                                          | No — both shipped Drivers go through `createLogger`   | No brand. A unique-symbol brand in a `.d.ts` is awkward and only advisory in TypeScript; criterion 4.8's check plus review carries it. Revisit at the first third-party Driver.                                                                                                 | `architecture-guardian`                                 |
| 10  | **Criterion 3.6's phrasing** — "IF a Key Entry names a Driver that no Key Table records" — reads oddly: a Key Entry names a Driver, while a Key Table records Keys. Both available readings (an unknown **Key** in a request; a Driver whose Provider Definition no module registers) land on spec 013's construction-time rejection.                                                                            | No                                                    | Both are spec 013's, not this member's, and this member mints no error for either. Where spec 013's diagnostic does not name the Key List that criterion 3.6 asks for, that is a spec 013 gap.                                                                                  | Spec 013's implementation                               |
| 11  | **Criterion 6.1 and criterion 6.2 are in tension as written.** 6.1 says an emission adds no entry to a structure held for the life of the resolver; 6.2 requires a Buffer that an emission adds to.                                                                                                                                                                                                              | No                                                    | 6.1 is read as forbidding **unbounded** accumulation — the reference's `__ondemand_${++counter}` creator map, defect 11 — and not the Buffer, which 6.2 bounds and a Drain empties. The default Maximum Buffer Count of 1 makes 6.1 hold literally for the default composition. | `spec-author` on the next revision of `requirements.md` |
| 12  | **`RenderedRecord` is `string`.** Both shipped Drivers write text, and a collector Driver wanting a structured rendered form is out of scope. Widening it later changes a published type.                                                                                                                                                                                                                        | No                                                    | `string`. The widening, when a collector arrives, is `RenderedRecord = string \| JsonValue` and affects `LogWriter.write`'s union — not the Logger Port Type and not a call site.                                                                                               | `package-steward`, at the first collector Driver        |
| 13  | **`defineKeyed` and `contributeKeys` do not exist**, so `logger-core.module.ts` cannot be written and criteria 7.1, 7.2, 7.5 and 7.9 cannot be exercised. `defineDriver` also does not exist, but it is a refinement rather than a blocker: cache's `define-memory-cache.ts` shows the pre-013 shape both Driver definitions ship in today.                                                                      | **Yes — for criteria 7.1, 7.2, 7.5 and 7.9 only**     | Requirements 1–6 and 8–11, and criteria 7.3, 7.4, 7.6, 7.7, 7.8, 7.10, 7.11, are built and green first; one file is the final wave. If spec 013's Key Entry shape moves, `LoggerDriverConfig` and `resolve-logger-config.ts` move with it and nothing else does.                | Spec 013's implementation                               |

## Self-check

- [x] `requirements.md` read in full; all 11 requirements and 87 criteria accounted for
- [x] every criterion appears exactly once in the coverage table (87 rows, one per criterion)
- [x] every universal criterion bound to a Property; every example to a named test case
- [x] every Property universally quantified over a named domain and falsifiable
- [x] every Property carries `**Validates: Requirements …**` with numeric refs only
- [x] Property numbering contiguous from 1 to 34
- [x] no Glossary term used before definition; no term contradicts `requirements.md`
- [x] every diagram is Mermaid (`graph TD`, `sequenceDiagram`, `stateDiagram-v2`, `erDiagram`)
- [x] published interfaces given as real TypeScript with TSDoc; pseudocode reserved for the Emission Path, the Redaction Step and the Buffered Writer
- [x] research findings inline; no separate research file created
- [x] no secret value, and no credential-shaped literal, appears anywhere in this document
- [x] `requirements.md` not modified
