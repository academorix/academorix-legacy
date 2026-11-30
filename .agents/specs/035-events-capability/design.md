# Design Document — `@stackra/events` (spec 035)

## Overview

`packages/os/events` (`@stackra/events`) is one workspace member with two layers, as ADR-0055 Decision 2 decides. The **transport** at `./transport` is the former pubsub. It places a Message on a named Channel, invokes a Subscription Handler when a Message arrives, and swaps what carries the Message between them without touching a call site. Requirements 1–14 describe it. The **typed layer** at `"."` builds on the transport. It gives an event a name, a version and a Payload Schema. It checks the payload before a Driver sees it, composes module-declared Event Handlers with their injected dependencies, runs retry, idempotency and tracing as stages of a `@stackra/pipeline` Pipeline, and holds events inside a Transaction Scope until that scope commits. Requirements 15–25 describe the typed layer.

The design has **two interfaces, one constructor, one delivery Pipeline, and a typed layer on top**:

1. **`PubSub`**: the Port Type, and the PubSub Surface. This is what a Consumer Author calls.
2. **`MessageCarrier`**: the Driver-facing half. This is what a Driver implements, and it does routing only.
3. **`createPubSub({ transport, delivery?, … })`**: converts a `MessageCarrier` into a `PubSub`. It is the one place that validates input, composes the Message Envelope, and absorbs and reports a Subscription Handler failure. It builds the **Delivery Pipeline** once, from the supplied stages, and the Pipeline is empty by default. Every delivery runs through it. This replaces the former design's `withEnvelope`, and the change is exactly one parameter.
4. **`withChannelPrefix`**, the **Memory** and **Null** Drivers, and the **Keyed Provider Definition**. These are unchanged from the former spec 017 design except for where they live.
5. **The typed layer**: `defineEvent` (inert, versioned data) and `createEvents({ pubsub })` (validated publication plus the Outbox). It also provides `defineEventHandler` (a DI verb modelled on spec 030's `defineConsoleCommand`), `collectEventHandlers` and `startEventHandlers` (module-declared handlers, with no scanning), and three shipped Delivery Stages: `createRetryStage`, `createIdempotencyStage` and `createTracingStage`.

**Approach:** keep one consumer-facing Port Type and one Driver-facing carrier so that every transport obligation lives in `createPubSub`. Make the delivery path a Pipeline that the transport owns and leaves empty by default. Build the typed layer entirely out of the transport's public vocabulary plus Delivery Stages plugged into that Pipeline, so that the dependency points one way only: typed → transport.

**Key trade-off:** retry is a Pipeline Stage that **wraps the Subscription Handler invocation carried in the Delivery**. It does not re-call `next`. `@stackra/pipeline` rejects a second `next` within one Run (`MultipleNextError`, spec 032 criterion on multiple Next), so a retry that re-ran the downstream stages is impossible, and the Pipeline Package is right to forbid it. The cost is that the Delivery carries an `invoke` function a stage may replace, so the Pipeline's Passable is not pure data. The gain is that tracing and idempotency, placed outside retry, see one delivery and not one per attempt. The retry loop is then one function with one exit, which is what makes criterion 19.2's "the error raised on that final attempt" checkable.

**The separation that makes `publish` honest** carries over from spec 017. `publish` returns a **Publish Acknowledgement** (`{ channel, messageId, acceptedAt }`) and no delivery count, because a broker Driver cannot know how many handlers eventually ran (Assumption 7). `MessageCarrier.accept` resolves to mean "accepted" and nothing more. The one Driver where "accepted" implies "delivered" is the Memory Driver: its `accept` awaits the fan-out, and that is what criterion 23.2 relies on.

### Research summary

`requirements.md`'s two `## Discovery` sections established what exists. This section records what the design is built from, what discovery got right, and what it did not reach.

**Definition verbs available today** (`packages/os/container/src/index.ts`): `defineToken` (re-exported from `@stackra/contracts`), `defineValue(token, value)`, `defineFactory(token, { inject, useFactory })`, `defineClass`, `defineProvider`, and the types `ProviderDefinition`, `InjectionRef` and `Resolved`. This is enough to write both Drivers' Provider Definitions and both halves of an Event Handler Declaration today.

**`defineKeyed`, `defineDriver`, `driverConfig` and `contributeKeys` do not exist.** There is no `keyed/` directory under `packages/os/container/src/`, which confirms Assumption 1. Spec 013's design fixes their shapes at `.agents/specs/013-keyed-provider-resolution/design.md:380-560`. A Key Entry is `{ driver, config? }`, where `driver` is a Provider Definition value. `resolveKeyed` throws `UnknownKeyError`, naming the Key, the Keyed Token and the Key List. One file in this design is blocked on them: `src/transport/keyed/pubsub-keyed.ts`.

**`@stackra/pipeline`, read at `packages/os/pipeline/src/core/types/`.** The package defines:

- `createPipeline<P, R>(stages: readonly StageDeclaration<P, R>[]): Pipeline<P, R>`
- `Pipeline.run(passable, destination, { signal?, cleanup?, onDiagnostic? }): Promise<R>`
- `StageFunction<P, R> = (passable, context: RunContext, next: Next<P, R>) => R | PromiseLike<R>`, where `RunContext` is `{ signal }`
- `LabelledStage = { label, stage }`
- `STAGE_LIMIT`, which is 256 stages

Errors a stage throws reach the caller as the same value; spec 032 calls this "identity-preserving". A Stage may call `next` zero times (a short-circuit) or once. A second call raises `MultipleNextError`. That rule drives this design's retry shape. The package's own dependencies are `@stackra/contracts` only (`packages/os/pipeline/package.json`), so depending on it adds nothing external (criterion 14.4). Its tsdown config still uses two `index.ts` sources, which is the collision ADR-0055 Decision 3 records. This member does not copy that.

**`@stackra/schema`, read at `packages/os/schema/src/`.** `defineSchema` returns an inert `SchemaDefinition` (`identity`, `fields`, `extends`). `./validation` exports `validate(schema, candidate, options?): ValidationReport`. The report is `{ outcome: "accepted", violations: [] }` or `{ outcome: "rejected", violations: [Violation, …] }`, and each `Violation` has `path: FieldPath` (`readonly (string | number)[]`), `kind` and `params`. That is exactly what criterion 16.3 needs in order to name each Payload Violation's path. **No type is inferred from a `SchemaDefinition`**, so the payload type is an explicit type parameter of `defineEvent` (Assumption A1).

**Declared handlers, read at `.agents/specs/030-console-commands/design.md:282-456`.** `defineConsoleCommand({ name, inject, handle: (...deps) => fn })` returns `{ structure, providers: [recordProvider, handlerProvider] }`, and a module spreads `providers`. `collectCommands(root)` walks the inert Module Graph depth-first and throws on a name contributed by two different modules. A single module listing a name twice is not a duplicate (spec 003's in-boundary last-wins). `defineEventHandler` and `collectEventHandlers` copy this shape exactly, so a reader who knows one knows both. ADR-0037 puts `defineConsoleCommand` in the DI family, because its implementation half holds a function. `defineEventHandler` is in the same family for the same reason. `defineEvent` holds no function and is a Definition verb (criterion 15.5).

**Lifecycle hooks, read at `packages/os/contracts/src/lifecycle/`.** The hooks are `OnApplicationBootstrap` and `OnApplicationShutdown`. `IApplication.select(moduleName): ModuleView` (`packages/os/application/src/context/application.interface.ts:64`) resolves a token in one module's boundary. Criterion 17.3's "resolved in the contributing module" relies on it.

**Error shape, read at `packages/os/cache/src/errors/cache.error.ts`.** The pattern is an abstract base that extends `Error`, sets `this.name = this.constructor.name`, and declares `abstract readonly code`. Each concrete error has a literal `code` and public readonly fields. This design copies that shape.

**`@stackra/testing` already ships the clock.** `createTestClock()` exposes `now()`, `advance(ms)` and `set(instant)` (`packages/os/testing/src/index.ts:11`), and it structurally satisfies `InstantSource`. Criteria 14.3 and 21.2 need no fixture of their own.

**Prior art for the pattern algorithm.** NATS, MQTT and AMQP each separate "match one segment" from "match a tail". Assumption 5 keeps only the first. The algorithm is a length test plus a positional loop, with no regular expression.

**Prior art for the typed layer.** Every mainstream typed-event system versions an event by making the version part of its identity, not a field consumers branch on: CloudEvents' `type` plus `dataschema`, AsyncAPI message names, and Encore's own one-`Topic`-per-type rule. Criterion 24.1 follows that practice, and the Event Channel Name is `<Event Name>.v<Event Version>`. The transactional-outbox pattern publishes after commit and discards on rollback. It is durable only when the outbox row is written in the same database transaction, which this repository cannot do yet (Assumption A2). The design therefore puts the Outbox's buffer behind a seam and keys it **per Transaction Scope**. That closes the reference's defect E5, where one list was shared by every transaction.

**Where discovery was right, checked in source this session.** Defects 1, 2, 3, 10 and 11 of the transport, and E1, E2, E3 and E5 of the reference `events`, are at the lines the two Discovery tables cite.

**Where discovery did not reach.**

- **A fourteenth transport defect.** The reference derives the Channel Name it hands a Pattern Subscription from the envelope's own `event` field (`memory.driver.ts:58`) but matches against the `channel` argument (`:82-84`). Criterion 4.4 closes this structurally: the envelope's `channel` is the single source, and the Routing Channel Name is a separate argument.
- **Two open questions from the former design are resolved by the repository as it stands today.** `packages/os/pipeline/manifest.json` is `{ "archetype": "platform" }`, which gives criterion 13.3 a file to land in. `tools/scripts/validate-repository.mjs` no longer cites `module-boundary.md`. Both have been removed from Open Questions.
- **Spec 012 has no topic slot.** ADR-0055 says the Compiler emits Encore wiring, but spec 012's design answered its own OQ 2 with "no in-code resource declaration" (`design.md:1934-1940`). Requirement 24 constrains only what this member records, and Open Question 12 routes the rest.

## Applicable Standards

| Standard                                                                  | What it governs here                                                                             | Check                                                                                                 |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0055-crypto-and-events-consolidation.md`               | One member with two layers; Pipeline-based delivery; the outbox; entry-file naming (Decision 3)  | Review; the entry-point test case `entry-points` (25.1)                                               |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                             | The `events` row, amended to include the former `pubsub`                                         | Review by `architecture-guardian`                                                                     |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`                 | `defineEvent` is a Definition verb; `defineEventHandler` is a DI verb; root exports bind nothing | Properties 27, 49; criterion 7.8                                                                      |
| `apps/academorix/docs/src/adr/0052-*.md` + `.agents/specs/032-pipeline/`             | `createPipeline`, single-`next` Stages, identity-preserving errors                               | Properties 58–61                                                                                      |
| `apps/academorix/docs/src/adr/0033-*.md`, `apps/academorix/docs/src/adr/0039-*.md`              | Encore owns production pub/sub; Encore-provisioned resources are not modelled at run time        | Property 71 (no Encore import); Open Question 12                                                      |
| `apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md` | Driver resolution is a keyed binding; the Port Type is named `PubSub`                            | Properties 27, 30                                                                                     |
| `.agents/specs/013-keyed-provider-resolution/`                            | `defineKeyed`, `contributeKeys`, the Key Entry shape, the word `drivers`                         | Spec 013's own gates                                                                                  |
| `.agents/specs/010-schema-definition/`                                    | `SchemaDefinition` and `validate`                                                                | Property 50                                                                                           |
| `.agents/specs/030-console-commands/design.md`                            | The declared-handler model this design copies                                                    | Review                                                                                                |
| `apps/academorix/docs/src/plans/driver-packages.mdx`                                 | `core/` + `drivers/<key>/`; the root binds nothing                                               | Review; Open Question 8                                                                               |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`               | The `platform` archetype                                                                         | `validate-repository.mjs`: `PRESENTATION_WITHOUT_LAYERS`, `UNKNOWN_SRC_LAYER`                         |
| `apps/academorix/docs/src/adr/0035-contract-packages.md`                             | `PubSub`, `MessageEnvelope`, `ChannelDescriptor`, `EventDefinition` belong to this package       | Review; criterion 7.3                                                                                 |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                           | `__tests__/` beside the code under test                                                          | `validate-repository.mjs`                                                                             |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                        | The `exports` map                                                                                | `package-steward` review                                                                              |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`             | One exported symbol per file; `KIND_SUFFIXES`                                                    | `STRUCT_*`. **`STRUCT_SCOPE` excludes this member**, so this is a review obligation (Open Question 9) |
| `apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md`     | The module header each file carries                                                              | `tools/scripts/doc-standard.mjs`                                                                      |
| `.agents/rules/versions.md`                                               | Catalog or `workspace:*` references only                                                         | `LITERAL_VERSION`, `CATALOG_ENTRY_MISSING`; Property 44                                               |
| `.agents/rules/task-vocabulary.md`                                        | The seven task names                                                                             | `TASK_VOCABULARY`                                                                                     |
| `.agents/rules/workspace-layout.md`                                       | `packages/os/<name>`, `@stackra`, `tier:lib`                                                     | `MISSING_TURBO_TAG`, `PLATFORM_IMPORTS_PRODUCT`                                                       |
| `.agents/rules/secrets.md`                                                | Requirement 12: a Driver Configuration names a credential and holds no value                     | Review; Property 43                                                                                   |

**Six criteria name a Workspace Quality Gate that does not exist.** They are 7.8, 7.11, 11.7 and 13.8 from spec 017, and 24.4 and 25.2 from Amendment 1. Member-local source-reading tests stand in for them (Properties 27, 30, 41, 45, 71 and 72). The two new ones can be expressed as a member-level oxlint `no-restricted-imports` override, and Open Question 9 names that override as the check that should exist.

## Glossary

This document uses every term defined in `requirements.md`, including Amendment 1's Glossary. The terms below are the names this document adds.

| Term                       | Definition                                                                                                                                                                        |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PubSub`                   | The Port Type, in code. `PUBSUB` resolves to it, and `createPubSub` returns it.                                                                                                   |
| `MessageCarrier`           | The Driver-facing interface. It accepts an already-composed Message Envelope on a routing Channel, observes a routing Channel or Pattern, reports a Connection State, and closes. |
| `createPubSub`             | The constructor from `MessageCarrier` to `PubSub`. It builds the Delivery Pipeline once. It validates, composes envelopes, and reports failures. It was formerly `withEnvelope`.  |
| Routing Channel Name       | The Channel Name a `MessageCarrier` sees: the Channel Prefix plus the Channel Name. It is never recorded on a Message Envelope.                                                   |
| Routing Pattern            | The Pattern a `MessageCarrier` sees: the Channel Prefix plus the Pattern.                                                                                                         |
| Segment Separator          | `.`, which is Open Question 1.                                                                                                                                                    |
| Wildcard Token             | `*`.                                                                                                                                                                              |
| `withChannelPrefix`        | The `MessageCarrier` → `MessageCarrier` decorator that rewrites routing arguments and nothing else.                                                                               |
| `EnvelopeDelivery`         | The function a carrier holds for one Subscription. **Invariant: its returned promise never rejects.** It runs the Delivery Pipeline and absorbs and reports any rejection.        |
| `Delivery`                 | The Delivery Pipeline's Passable: `{ envelope, subscription, attempt, invoke }`. `invoke` calls the Subscription Handler once.                                                    |
| Subscription Label         | The optional `label` in `SubscribeOptions`: a string naming one Subscription to Delivery Stages. The typed layer sets it to the Handler Name.                                     |
| Driver Traits              | The facts a Driver declares about itself: its reach, and whether it preserves per-Channel order.                                                                                  |
| Synchronous Delivery Depth | The Memory Driver's count of handlers that have been invoked and have not yet yielded. Criterion 8.8's bound applies to it.                                                       |
| Delivery Snapshot          | The list of `EnvelopeDelivery` functions a fan-out iterates, copied before the first invocation.                                                                                  |
| Per-Channel Delivery Chain | The Memory Driver's promise chain for one Routing Channel Name. It serialises top-level acceptances.                                                                              |
| Instant Source             | In code, `InstantSource` (`{ now(): Date }`), bound under `INSTANT_SOURCE`.                                                                                                       |
| Message Identity Source    | In code, `MessageIdentitySource` (`{ next(): string }`), bound under `MESSAGE_IDENTITY_SOURCE`.                                                                                   |
| Event Marker               | The reserved Message Metadata key `$event`, holding `{ name, version }`. The typed layer writes it on each Message it publishes, and the Tracing Stage reads it.                  |
| `Events`                   | The object `createEvents` returns: validated `publish` plus `outbox`.                                                                                                             |
| Handler Token              | `events.handler:<Event Channel Name>/<Handler Name>`: the token under which one declaration's handler factory is registered.                                                      |
| Handler Record Token       | `events.handler-record:<Event Channel Name>/<Handler Name>`: the token under which one declaration's inert structure is registered.                                               |
| Delay Source               | In code, `DelaySource` (`{ wait(ms, signal): Promise<void> }`). The Retry Stage waits between attempts through it.                                                                |
| Maximum Attempt Limit      | `MAX_ATTEMPT_LIMIT = 10`: the highest Attempt Limit criterion 19.4 admits.                                                                                                        |
| Scope Buffer               | The Outbox's list of Staged Publications for one Transaction Scope, held in a `WeakMap` keyed by that scope.                                                                      |

## Architecture

```mermaid
graph TD
    subgraph typed ["'.' — typed layer (src/definition, src/publishing, src/handlers, src/delivery, src/outbox)"]
      DE["defineEvent<br/>(Definition verb)"]
      CE["createEvents<br/>publish · outbox"]
      DEH["defineEventHandler<br/>(DI verb)"]
      CEH["collectEventHandlers /<br/>startEventHandlers"]
      RS["createRetryStage"]
      IS["createIdempotencyStage"]
      TS["createTracingStage"]
    end
    subgraph transport ["./transport — src/transport"]
      CP["createPubSub<br/>builds the Delivery Pipeline once"]
      WCP["withChannelPrefix"]
      MC["MessageCarrier"]
    end
    subgraph drivers ["./transport/memory · ./transport/null"]
      MEM["MemoryCarrier"]
      NUL["NullCarrier"]
    end
    KEY["./transport/keyed<br/>pubsubKeyed (blocked on spec 013)"]
    PIPE["@stackra/pipeline"]
    SCH["@stackra/schema/validation"]
    CE -->|"publish(channel, payload, {$event})"| CP
    CEH -->|"subscribe(channel, h, {label})"| CP
    CE --> SCH
    RS -.->|"stage declarations"| CP
    IS -.-> CP
    TS -.-> CP
    CP --> PIPE
    CP --> WCP --> MC
    MEM -.implements.-> MC
    NUL -.implements.-> MC
    KEY --> MEM
    KEY --> NUL
```

The typed layer imports the transport, and the transport imports nothing from the typed layer (criterion 25.2). Delivery Stages are plain `StageDeclaration<Delivery, void>` values handed to `createPubSub`. The transport knows the shape of a stage and does not know what the shipped stages mean.

**`createPubSub` is outside `withChannelPrefix`, and the order is a decision** carried over from spec 017. The envelope is composed from the Channel Name the Consumer Author supplied. The prefix rewrites only the routing argument that travels beside the envelope, so criterion 10.3 holds by construction.

### Publish and delivery through the Delivery Pipeline, with retry

```mermaid
sequenceDiagram
    participant C as Consumer Author
    participant EV as Events (typed)
    participant P as createPubSub
    participant M as MemoryCarrier
    participant DP as Delivery Pipeline
    participant R as Retry Stage
    participant H as Event Handler
    participant F as DeliveryFailureHandler
    C->>EV: publish(orderPlaced, payload)
    EV->>EV: validate(schema, payload) — rejected ⇒ InvalidEventPayloadError, no Message (16.3, 16.4)
    EV->>P: publish("order.placed.v1", payload, {$event})
    P->>P: assertOpen · assertChannelName · assertSerializable · id · instant
    P->>M: accept(routing, envelope)
    M->>DP: EnvelopeDelivery(envelope) ⇒ run(Delivery{attempt:1}, d => d.invoke(d))
    DP->>R: stage(delivery, ctx, next)
    R->>DP: next({...delivery, invoke: retrying})
    DP->>H: attempt 1
    H--xDP: raises E1
    DP->>H: attempt 2 (Retry Stage's loop)
    H--xDP: raises E2 (attempt == Attempt Limit)
    DP--xM: rejects with E2 (identity preserved)
    Note over M,F: absorbed inside the EnvelopeDelivery — never reaches the fan-out
    M->>F: (via createPubSub) E2, "order.placed.v1", messageId (18.4)
    M-->>P: accepted (after fan-out settles — 23.2)
    P-->>EV: PublishAcknowledgement
    EV-->>C: PublishAcknowledgement
```

### After-commit publication

```mermaid
sequenceDiagram
    participant C as Consumer Author
    participant O as Outbox
    participant T as TransactionScope
    participant EV as Events.publish (validated path)
    participant OF as OutboxFailureHandler
    C->>O: publish(scope, invoiceIssued, payload)
    O->>O: assert scope open (22.8) · validate (22.5)
    O->>O: buffer(scope).push(staged) — zero Messages (22.1)
    C->>T: commit
    T-->>O: onEnd("committed")
    loop each Staged Publication in order (22.2)
        O->>EV: publishValidated(staged)
        alt publication fails
            EV--xO: error
            O->>OF: error, Event Name (22.6)
            Note over O: continue with the next (22.7)
        end
    end
    Note over O,T: onEnd("rolled-back") ⇒ buffer(scope) discarded (22.3) · other scopes untouched (22.4)
```

### Connection State

```mermaid
stateDiagram-v2
    [*] --> Open: createPubSub
    Open --> Open: publish · subscribe · subscribePattern · release
    Open --> Closed: close()
    Closed --> Closed: close() again (6.7) · release (6.8)
    Closed --> [*]: Host disposal (6.6)
    note right of Closed
      publish ⇒ ClosedPubSubInstanceError (6.4)
      subscribe ⇒ ClosedPubSubInstanceError (6.5)
      the instance AbortSignal is aborted, so a Retry Stage wait ends
    end note
```

### Dependency direction

- `@stackra/events` depends on `@stackra/contracts`, `@stackra/container`, `@stackra/pipeline` and `@stackra/schema`, all as `workspace:*`, and on `@stackra/testing` as a dev dependency only. It has no external runtime dependency (criterion 14.4).
- **Inside the member:** `src/transport/**` imports only `src/transport/**` and `src/common/**` (criterion 25.2, Property 72). The typed layer (`src/definition`, `src/publishing`, `src/handlers`, `src/delivery`, `src/outbox`, `src/errors`) may import `src/transport/**` and `src/common/**`. `src/common/**` imports nothing in the member.
- `src/transport/drivers/**` imports `src/transport/core/**`, and never the other way. The Key Table in `src/transport/keyed/` imports each Driver's Provider Definition.
- **No module imports `encore.dev`** (criterion 24.4, Property 71). The Compiler, not this member, turns Event Definitions and Event Handler Declarations into Encore `Topic`s and `Subscription`s (Open Question 12).
- The `./transport` entry declares no dependency on the typed layer (criterion 11.8). Now that both layers are in one member, that statement is checked by the source-level import graph (Property 72), not by `package.json`.

## Components

### 1. `PubSub` — the Port Type

**Location:** `src/transport/core/pubsub.interface.ts`. Declared in this package, not in
`@stackra/contracts`, per ADR-0035 and criterion 7.3. Named for the capability per ADR-0038
Amendment 1 and criterion 7.4 — not `IPubSubDriver`, which was the reference's name and violated
both rules at once (defect 7).

```typescript
/**
 * The capability: place a Message on a named Channel, and be invoked when a Message
 * arrives on a named Channel.
 *
 * @remarks
 * Every operation that reaches a Driver is asynchronous, so a Driver backed by a broker
 * satisfies the same contract as one backed by a Map. `connectionState` is synchronous
 * because it reads a field the Driver already owns.
 *
 * A Subscription Release is synchronous and idempotent (criteria 2.4, 6.8): it removes one
 * record from one collection, which cannot fail and cannot need a round trip.
 *
 * `publish` reports **acceptance by the Driver**, never delivery to a Subscription Handler.
 * There is deliberately no delivery count on {@link PublishAcknowledgement}.
 */
export interface PubSub {
  /** What the selected Driver declares about itself — criteria 1.5, 8.2, 8.3, 9.6. */
  readonly traits: DriverTraits;

  /**
   * Place a Message on a Channel named by a Channel Descriptor.
   *
   * @throws {ClosedPubSubInstanceError} When this PubSub Instance's Connection State is closed.
   * @throws {InvalidChannelNameError} When the Channel Name is empty or only whitespace.
   * @throws {UnserializableMessageError} When the Message Payload or the Message Metadata holds a value with no Serializable Representation.
   */
  publish<TPayload, TName extends string>(
    channel: ChannelDescriptor<TPayload, TName>,
    payload: TPayload,
    metadata?: MessageMetadata,
  ): Promise<PublishAcknowledgement>;

  /**
   * Place a Message on a Channel named by a string.
   *
   * @throws {ClosedPubSubInstanceError} @throws {InvalidChannelNameError} @throws {UnserializableMessageError}
   */
  publish(
    channel: string,
    payload: unknown,
    metadata?: MessageMetadata,
  ): Promise<PublishAcknowledgement>;

  /**
   * Register a Subscription on a Channel named by a Channel Descriptor. The Message Envelope
   * the Subscription Handler receives is typed with that Channel Descriptor's Message
   * Payload type — criterion 11.4.
   *
   * @returns a Subscription Release that ends this one Subscription and no other.
   * @throws {ClosedPubSubInstanceError} @throws {InvalidChannelNameError}
   * @throws {InvalidSubscriptionHandlerError} When the Subscription Handler is not a function.
   */
  subscribe<TPayload, TName extends string>(
    channel: ChannelDescriptor<TPayload, TName>,
    handler: SubscriptionHandler<TPayload>,
    options?: SubscribeOptions,
  ): Promise<SubscriptionRelease>;

  /**
   * Register a Subscription on a Channel named by a string.
   *
   * @throws {ClosedPubSubInstanceError} @throws {InvalidChannelNameError} @throws {InvalidSubscriptionHandlerError}
   */
  subscribe(
    channel: string,
    handler: SubscriptionHandler<unknown>,
    options?: SubscribeOptions,
  ): Promise<SubscriptionRelease>;

  /**
   * Register a Pattern Subscription. A Wildcard Segment matches exactly one segment; the
   * Pattern and the Channel Name must record the same segment count — criteria 4.2, 4.3.
   *
   * @throws {ClosedPubSubInstanceError}
   * @throws {InvalidPatternError} When the Pattern is empty or only whitespace.
   * @throws {InvalidSubscriptionHandlerError}
   */
  subscribePattern(
    pattern: string,
    handler: SubscriptionHandler<unknown>,
    options?: SubscribeOptions,
  ): Promise<SubscriptionRelease>;

  /** Report this PubSub Instance's Connection State — criteria 6.1, 6.3. */
  connectionState(): ConnectionState;

  /**
   * Close this PubSub Instance: release every Subscription registered on it and report its
   * Connection State as closed. Closing a closed PubSub Instance is a no-op — criterion 6.7.
   */
  close(): Promise<void>;
}
```

**There is no `unsubscribe(channel)` operation.** The reference had one, and it was defect 1: it
deleted the whole `Set` of handlers for a Channel, so one module releasing its Subscription
silenced every other module on that Channel. A Subscription Release closing over one record is the
only release this design admits, and the absence of a channel-wide operation is why criterion 2.3
cannot regress.

**The six operations criterion 11.6 requires are exactly the six above** — place a Message,
register a Subscription, register a Pattern Subscription, release a Subscription (the returned
`SubscriptionRelease`), report a Connection State, close. There is no seventh, and in particular
nothing that registers a Listener for an Event Definition (criterion 11.7).

### 2. `MessageCarrier` — the Driver-facing half

**Location:** `src/transport/core/message-carrier.interface.ts`.

```typescript
/**
 * What a Driver implements: routing, and nothing else.
 *
 * @remarks
 * A Message Envelope arrives already composed — its Message Identity, Publish Instant and
 * Channel Name were fixed by {@link createPubSub} before the carrier saw it. A carrier
 * therefore performs no validation, reads no clock, and generates no identity, which is what
 * keeps criteria 5.1–5.8 true for every Driver rather than once per Driver.
 *
 * The Routing Channel Name is a **separate argument** from the envelope's own Channel Name.
 * The two differ by exactly the Channel Prefix, and the envelope never carries the prefix.
 */
export interface MessageCarrier {
  readonly traits: DriverTraits;

  /**
   * Accept one Message Envelope for delivery on a Routing Channel Name.
   *
   * @param routingChannel - the Channel Name this Driver routes on, prefix included
   * @param envelope - the composed Message Envelope, whose own `channel` excludes the prefix
   * @returns a promise that resolves when this Driver has accepted the Message. Resolution
   *   means **accepted**, never delivered.
   * @throws {DeliveryDepthExceededError} When the Memory Driver's Synchronous Delivery Depth has reached its Delivery Depth Limit.
   */
  accept(routingChannel: string, envelope: MessageEnvelope): Promise<void>;

  /** Observe one Routing Channel Name. @returns a release that removes exactly this record. */
  observe(routingChannel: string, deliver: EnvelopeDelivery): Promise<SubscriptionRelease>;

  /** Observe one Routing Pattern. @returns a release that removes exactly this record. */
  observePattern(routingPattern: string, deliver: EnvelopeDelivery): Promise<SubscriptionRelease>;

  /** Report this Driver's Connection State. */
  connectionState(): ConnectionState;

  /** Release every observation and every byte of storage those observations occupied. */
  close(): Promise<void>;
}

/**
 * The function a carrier holds for one Subscription.
 *
 * **Invariant, and the whole reason defect 2 cannot recur:** the returned promise never
 * rejects. {@link createPubSub} produces this function, and it awaits the Subscription
 * Handler, absorbs any error, and reports it to the Delivery Failure Handler. A carrier's
 * fan-out loop therefore needs no `catch` — and cannot have one that swallows.
 */
export type EnvelopeDelivery = (envelope: MessageEnvelope) => Promise<void>;
```

**`SubscribeOptions` is a parameter, not an operation.** `subscribe` and `subscribePattern` take an optional third argument, `{ label?: string }`. The label names the Subscription to Delivery Stages; for example, the Idempotency Stage keys on it. The six operations of criterion 11.6 are unchanged, and the label is the only thing the typed layer needs from the transport that the transport did not already publish.

```typescript
/** Options for one registration. Carries nothing a Driver sees. */
export interface SubscribeOptions {
  /**
   * The Subscription Label: a non-empty string naming this Subscription to Delivery Stages.
   * The typed layer sets it to the Handler Name. Two Subscriptions may share a label.
   */
  readonly label?: string;
}

/** What a Subscription Handler receives besides the Message Envelope. */
export interface HandlerContext {
  /** The Attempt Number: 1, unless a Delivery Stage invoked this handler again. */
  readonly attempt: number;
  /** Aborted when the PubSub Instance closes. */
  readonly signal: AbortSignal;
}

export type SubscriptionHandler<TPayload = unknown> = (
  envelope: MessageEnvelope<TPayload>,
  context: HandlerContext,
) => void | Promise<void>;
```

### 3. `createPubSub` and the Delivery Pipeline: the one place every obligation lives

**Location:** `src/transport/core/create-pub-sub.ts`, `src/transport/core/delivery.interface.ts` and `src/transport/core/delivery-stage.type.ts`. These live in `core/`, not `drivers/`, because they wrap whichever Driver answered and belong to none of them. `createPubSub` replaces the former `withEnvelope`. It takes the same obligations plus one parameter, `delivery`.

```typescript
import type { Pipeline, StageDeclaration } from "@stackra/pipeline";

/** The Delivery Pipeline's Passable: one Message on its way to one Subscription. */
export interface Delivery {
  /** The composed, frozen Message Envelope. Identical across every attempt. */
  readonly envelope: MessageEnvelope;
  /** Which Subscription this delivery is for. */
  readonly subscription: SubscriptionRef;
  /** The Attempt Number the next `invoke` call will report. 1 on entry. */
  readonly attempt: number;
  /**
   * Invoke the Subscription Handler once with `delivery.envelope` and `delivery.attempt`.
   * The Delivery Pipeline's Destination is `(d) => d.invoke(d)`. A Delivery Stage may pass
   * `next` a Delivery whose `invoke` wraps this one — the Retry Stage does — because
   * `@stackra/pipeline` admits one `next` per Stage per Run.
   */
  readonly invoke: (delivery: Delivery) => Promise<void>;
}

/** Identifies the Subscription a Delivery is for. Serializable. */
export interface SubscriptionRef {
  readonly kind: "channel" | "pattern";
  /** The Channel Name or Pattern the Consumer Author registered, without the Channel Prefix. */
  readonly target: string;
  /** The Subscription Label, where one was supplied. */
  readonly label?: string;
}

/** A Delivery Stage: any stage `@stackra/pipeline` accepts, over a Delivery. */
export type DeliveryStage = StageDeclaration<Delivery, void>;

export interface CreatePubSubOptions {
  /** The Driver-facing carrier. Required. */
  readonly transport: MessageCarrier;
  /**
   * Delivery Stages, outermost first. Compiled into one Pipeline, once, by `createPubSub`
   * (criterion 18.3). Absent or empty ⇒ the Delivery Pipeline has zero Stages (criterion 18.2).
   */
  readonly delivery?: readonly DeliveryStage[];
  /** Criteria 5.2, 14.2, 14.3. Defaults to `systemInstantSource`. */
  readonly instantSource?: InstantSource;
  /** Criterion 5.3. Defaults to `randomMessageIdentitySource()`. */
  readonly identitySource?: MessageIdentitySource;
  /** Criteria 3.1, 3.4, 3.6, 18.4. Defaults to `rethrowingDeliveryFailureHandler`. */
  readonly onDeliveryFailure?: DeliveryFailureHandler;
  /** Criteria 10.1–10.6. Applied with `withChannelPrefix` before the carrier sees a name. */
  readonly channelPrefix?: string;
  /** Named in the diagnostics of criteria 6.4 and 6.5. See Open Question 2. */
  readonly instanceKey?: string;
}

/**
 * Construct a PubSub Instance over one carrier.
 *
 * @remarks
 * Builds the Delivery Pipeline exactly once, here, with `createPipeline(options.delivery ?? [])`,
 * and holds it for the PubSub Instance's lifetime. Each delivery is one `pipeline.run`.
 *
 * @returns the PubSub Instance. Its Connection State is open.
 * @throws {InvalidDriverConfigError} When `channelPrefix` is not a string or records the Wildcard Token.
 * @throws {MissingIdentitySourceError} When no identity source is given and the runtime has no `crypto.randomUUID`.
 * @throws {InvalidStageError} (from `@stackra/pipeline`) When a Delivery Stage is not a stage.
 */
export function createPubSub(options: CreatePubSubOptions): PubSub;
```

**Behaviour.** The ordinary path validates, composes, and hands the Message off to the carrier. The delivery wrapper is what makes a failing handler both reportable and harmless.

```
createPubSub(options):
    carrier  ← withChannelPrefix(options.transport, options.channelPrefix ?? "")   # 10.1, 10.2
    pipeline ← createPipeline(options.delivery ?? [])                              # 18.3 — once
    closing  ← new AbortController()                                               # aborted by close()
    return { publish, subscribe, subscribePattern, connectionState, close, traits: carrier.traits }

publish(channel, payload, metadata?):
    name ← channelNameOf(channel)                        # a string, or descriptor.channel
    assertOpen(carrier, options.instanceKey)                                     # 6.4
    assertChannelName(name, "publish")                                           # 1.6
    assertSerializable(payload, name, "payload")                                 # 5.6
    assertSerializable(metadata, name, "metadata")                               # 5.7
    messageId   ← identitySource.next()                                          # 5.3
    publishedAt ← instantSource.now().toISOString()                              # 5.2, 14.3
    envelope ← freeze({ channel: name, payload, metadata?, publishedAt, messageId })   # 5.1, 5.4, 5.5
    await carrier.accept(name, envelope)                 # a rejection propagates — 1.7
    return { channel: name, messageId, acceptedAt: publishedAt }                 # 1.4, 3.8

deliveryFor(handler, ref):                               # produces an EnvelopeDelivery
    invoke ← async (d) => await handler(d.envelope, { attempt: d.attempt, signal: closing.signal })   # 3.5
    return async (envelope):
        try:
            await pipeline.run({ envelope, subscription: ref, attempt: 1, invoke },
                               (d) => d.invoke(d),                               # 18.1, 18.2
                               { signal: closing.signal })
        catch error:                                     # identical object — 18.4
            try: onDeliveryFailure(error, envelope.channel, envelope.messageId)  # 3.1, 3.6
            catch: pass                                  # 3.7 — the one absorption point
        # returns normally in every case — the EnvelopeDelivery invariant

subscribe(channel, handler, options?):
    name ← channelNameOf(channel)
    assertOpen(carrier, options.instanceKey)                                     # 6.5
    assertChannelName(name, "subscribe")                                         # 1.6
    assertSubscriptionHandler(handler, name)                                     # 2.7
    return await carrier.observe(name, deliveryFor(handler, { kind: "channel", target: name, label: options?.label }))   # 2.1, 2.5

close():
    if carrier.connectionState() = "closed": return                              # 6.7
    closing.abort()                                      # ends any Retry Stage wait
    await carrier.close()                                # 6.2, 6.3
```

**The empty Pipeline is the identity.** With zero Stages, `pipeline.run(d, dest)` calls `dest(d)`, which is `d.invoke(d)`, which is `handler(envelope, { attempt: 1, signal })`. The Subscription Handler receives the Message Envelope the Driver delivered, which is criterion 18.2. Spec 017's behaviour is unchanged for a composition that supplies no stages.

**Why the rejection is caught outside the Pipeline and not by a stage.** `@stackra/pipeline` preserves error identity from a Stage or the Destination to `run`'s caller. Catching at the `run` call site means the one `catch` in the transport sees exactly the object the handler, or the last Retry Stage attempt, raised. Nothing in between wraps it, so criterion 18.4's "identical object" is true by construction. A Delivery Stage that wants to report an error and continue must do so itself. None of the three shipped stages does.

**Why the Pipeline is built once.** A Pipeline is frozen and reusable across concurrent Runs (spec 032). Building one per delivery would re-validate every Stage on every Message and would allow two deliveries on one PubSub Instance to observe different stage lists. Property 59 asserts that the PubSub Instance calls `createPipeline` exactly once.

**Two `subscribe` calls with the same Subscription Handler produce two `EnvelopeDelivery` functions**, because `deliveryFor` allocates a new closure per call (criterion 2.5).

### 4. `withChannelPrefix` — the prefix touches routing and nothing else

**Location:** `src/transport/core/with-channel-prefix.ts`.

```typescript
/**
 * Prepend a Channel Prefix to every Routing Channel Name and every Routing Pattern this
 * carrier sees.
 *
 * @remarks
 * The Message Envelope is passed through untouched, which is criterion 10.3: the envelope's
 * `channel` never carried the prefix, so nothing strips it. Returning the carrier unchanged
 * where the prefix is the empty string keeps the zero-prefix case free of a wrapper.
 *
 * @throws {InvalidDriverConfigError} When the Channel Prefix is not a string, or records the
 *   Wildcard Token — see the note below and Open Question 11.
 */
export function withChannelPrefix(carrier: MessageCarrier, prefix: string): MessageCarrier;
```

**How a Wildcard Segment interacts with the Channel Prefix — the subtle part, stated as an
identity.** Let `p` be the Channel Prefix, `n` a Channel Name, `q` a Pattern, and `|s|` the
segment count of `s` under the Segment Separator. Prefixing is string concatenation applied to
**both** sides:

```
routing name    = p + n
routing pattern = p + q
```

Because the same `p` is prepended to both, `|p + n| - |p + q| = |n| - |q|` for every `p`. The
arity test at the heart of criterion 4.3 is therefore invariant under prefixing: a Pattern that
matched before prefixing matches after, and one that did not, still does not. This holds whether
`p` ends with the Segment Separator (`"t1."`, adding one segment to each side) or does not
(`"t1"`, fusing into each side's first segment) — the design does not need to require either form.

And because `p` is prepended to the Pattern as well, **the prefix's own segments are literal on
the Pattern side**. A Wildcard Segment can never match a segment contributed by the prefix, so
one PubSub Instance's Pattern Subscription cannot reach another Instance's Channels through the
prefix boundary. That is criterion 10.4, and it is the property that would fail if prefixing
applied to the Channel Name only.

**The one string that breaks the identity is a prefix containing the Wildcard Token.** `p = "*."`
makes the Pattern's first segment a wildcard, so `*.order.*` matches `t1.order.created` and the
isolation of criterion 10.4 is gone. This design rejects such a prefix at Driver construction
with `InvalidDriverConfigError`. Criterion 10.6 requires only that a non-string prefix be
rejected, so this is behaviour **beyond** the criterion — recorded in Open Question 11 rather than
smuggled in.

### 5. Channel segments and the matching algorithm

**Location:** `src/transport/core/channel-segments.ts` (the separator, the token, the split) and
`src/transport/core/matches-pattern.ts` (the test).

```typescript
/** The single character a Channel Name and a Pattern are split on. Open Question 1. */
export const CHANNEL_SEGMENT_SEPARATOR = ".";

/** The exact segment string that makes a Pattern segment a Wildcard Segment. */
export const WILDCARD_TOKEN = "*";

/** Split a Channel Name or a Pattern into its segments. */
export function splitChannel(value: string): readonly string[];

/**
 * Test one Pattern's segments against one Channel Name's segments.
 *
 * @param patternSegments - the Pattern's segments, split once at registration
 * @param channelSegments - the Channel Name's segments, split once per acceptance
 * @returns whether this Pattern matches this Channel Name
 */
export function matchesPattern(
  patternSegments: readonly string[],
  channelSegments: readonly string[],
): boolean;
```

The body, in pseudocode because the logic is the point and the syntax is not:

```
matchesPattern(patternSegments, channelSegments):
    if patternSegments.length ≠ channelSegments.length:
        return false                                          # 4.3 — arity is exact
    for i in 0 … patternSegments.length - 1:
        if patternSegments[i] = WILDCARD_TOKEN:
            continue                                          # 4.2 — matches any one segment
        if patternSegments[i] ≠ channelSegments[i]:
            return false
    return true                                               # 4.1 — all-literal Pattern
```

Three things about it are decisions rather than accidents.

**No regular expression, and no glob engine.** Compiling a Pattern to a regular expression means
escaping the Channel Name's metacharacters correctly, forever, in a security-relevant position —
a Channel Name containing `(` or `.` would otherwise change the meaning of a Pattern registered
by someone else. A positional comparison of split strings has no metacharacters and no escaping
to get wrong.

**The Pattern is split once, at registration; the Channel Name once, per acceptance.** The
reference split both inside the match, inside a loop over every pattern key, inside a `publish`
it had reassigned — so a fan-out over `k` Pattern Subscriptions split the same Pattern `k` times
and the same Channel Name `k` times. Splitting at the two points where the string first appears
makes the per-acceptance cost one split plus `k` array comparisons.

**Arity first.** The length test rejects the majority of non-matches in one comparison, and it is
also the criterion (4.3) most likely to be dropped by an implementation that reaches for a
regular expression, because `^a\..*$` happily matches `a.b.c`.

### 6. `MemoryCarrier` — the Driver that delivers inside one process

**Location:** `src/transport/drivers/memory/memory-carrier.ts`, with its Driver Configuration in
`memory-pubsub-config.interface.ts` and its Provider Definition in `define-memory-pubsub.ts`. The
directory is named `drivers`, per criterion 7.6 and spec 013 criterion 7.5.

Its state is three collections and two counters:

```
exact       : Map<routingChannel, Set<ExactRecord>>      # ExactRecord = { deliver }
patterns    : Set<PatternRecord>                          # PatternRecord = { segments, deliver }
chains      : Map<routingChannel, Promise<void>>          # the Per-Channel Delivery Chain
syncDepth   : integer                                     # the Synchronous Delivery Depth
state       : "open" | "closed"
```

```
observe(routingChannel, deliver):
    record ← { deliver }
    set ← exact.get(routingChannel) ?? new Set(); exact.set(routingChannel, set)
    set.add(record)                                                     # 2.5 — per record, never per handler
    return () =>                                                        # 2.2, 2.4, 4.8, 6.8
        set.delete(record)                                              # Set.delete is idempotent
        if set.size = 0: exact.delete(routingChannel)                   # 8.4 — release the storage

observePattern(routingPattern, deliver):
    record ← { segments: splitChannel(routingPattern), deliver }
    patterns.add(record)                                                # 4.5 — adding changes no existing record
    return () => patterns.delete(record)                                # 4.8

accept(routingChannel, envelope):
    if syncDepth ≥ config.deliveryDepthLimit:
        throw DeliveryDepthExceededError(envelope.channel, config.deliveryDepthLimit)   # 8.8
    if syncDepth > 0:
        return fanOut(routingChannel, envelope)       # nested: bypass the chain, see below
    previous ← chains.get(routingChannel) ?? resolved()
    next ← previous.then(() => fanOut(routingChannel, envelope))        # 1.5 — publication order
    chains.set(routingChannel, next)
    return next

fanOut(routingChannel, envelope):
    channelSegments ← splitChannel(routingChannel)      # split once, not once per pattern
    snapshot ← [...(exact.get(routingChannel) ?? ∅)]                    # the Delivery Snapshot
    for record in patterns:
        if matchesPattern(record.segments, channelSegments): snapshot.push(record)
    for record in snapshot:                             # 1.1, 1.2, 4.7 — each exactly once
        syncDepth ← syncDepth + 1
        promise ← record.deliver(envelope)              # never rejects, by the EnvelopeDelivery invariant
        syncDepth ← syncDepth - 1                       # decremented when the handler yields, not when it settles
        await promise                                   # 3.5
```

Four decisions in that body, each with the consequence it buys.

**The Delivery Snapshot is copied before the first invocation.** A Subscription Handler that
registers or releases during its own delivery changes the collections, and an iteration over a
live `Set` would pick that up mid-fan-out. Copying makes criterion 4.5 ("delivering to the first
Pattern Subscription as before that registration") and criterion 2.3's isolation properties of the
structure rather than properties of the ordering a test happened to use.

**`syncDepth` is decremented when the Subscription Handler yields control, not when its promise
settles.** So it counts exactly what a Delivery Depth Limit can protect against: a handler that
republishes onto its own Channel **synchronously**, which would otherwise recurse until the stack
is exhausted. It is exact for that case and has no false positives — a genuinely concurrent
fan-out across `k` Channels never reads as depth `k`, because each handler has already yielded.
What it does not catch is a handler that `await`s and then republishes: each republication returns
to the event loop, so the chain is unbounded in messages but bounded in stack, and no depth
counter without an async-context mechanism can see it. Open Question 10 names the mechanism that
could and the cost of adopting it.

**A nested acceptance bypasses the Per-Channel Delivery Chain.** It has to: a handler running
inside `fanOut` for channel `X` that publishes to `X` would otherwise `await` the chain entry
that contains its own still-running delivery, and deadlock. So `ordersPerChannel: true` describes
publications made **outside** a delivery, and the design says so rather than claiming an ordering
it does not keep.

**The Delivery Depth Limit defaults to 8.** The reference offers no precedent — it has no limit at
all, and no protection against a handler republishing onto its own Channel. 8 is deep enough that
a legitimate chain (a Message provokes a derived Message, which provokes an audit Message) is
never truncated, shallow enough that a runaway recursion fails in a bounded number of frames with
a diagnostic naming the Channel Name and the limit rather than a stack trace with no domain
information in it, and a power of two a reader recognises as a chosen default rather than a
measurement. Criterion 8.9 requires a default to exist and names no number; Open Question 4 is
where a Composition Author disputes this one.

**`close()` sets `state ← "closed"`, clears all three collections and releases every record** —
criteria 6.2, 6.3, 8.5. Two `MemoryCarrier` instances share no collection, which is criterion 8.6:
the state above is per-instance, and there is no module-level map anywhere in the file.

### 7. `NullCarrier` — the Driver that delivers nothing

**Location:** `src/transport/drivers/null/null-carrier.ts`. Every criterion of Requirement 9 is one line.

```typescript
/**
 * Accepts every Message and delivers none — criteria 9.1–9.6.
 *
 * @remarks
 * Criterion 9.2 is the one worth stating: registration through the Null Driver **succeeds** and
 * returns a Subscription Release. A null bus means "this Message goes nowhere", not "this code
 * path is broken", so a module whose startup registers Subscriptions must start cleanly against
 * it. Rejecting registration would make disabling delivery silently disable startup.
 */
export class NullCarrier implements MessageCarrier {
  readonly traits: DriverTraits = { reach: "no-process", ordersPerChannel: false };
}
```

`traits.reach` is `"no-process"` — criterion 9.6. `ordersPerChannel` is `false` rather than `true`
because a Driver that delivers nothing preserves no order; reporting `true` would make criterion
1.5's `WHERE` clause select a guarantee about deliveries that never happen.

### 8. `DriverTraits` — what makes selecting the in-process bus a visible choice

**Location:** `src/transport/core/driver-traits.interface.ts` and `src/transport/core/driver-reach.type.ts`.

```typescript
/** Whether a Driver delivers a Message beyond the publishing process — criterion 8.2. */
export type DriverReach =
  /** Delivered to Subscriptions in the publishing process only — criterion 8.3. */
  | "publishing-process"
  /** Delivered to Subscriptions in other processes. No shipped Driver records this. */
  | "beyond-publishing-process"
  /** Delivered to no Subscription — criterion 9.6. */
  | "no-process";

/** The facts a Driver declares about itself, readable through {@link PubSub.traits}. */
export interface DriverTraits {
  /** Criterion 8.2 — every Driver the PubSub Package ships records one. */
  readonly reach: DriverReach;
  /** Criterion 1.5's `WHERE` — whether this Driver delivers on one Channel in publication order. */
  readonly ordersPerChannel: boolean;
}
```

This is the field that answers the reference's decisive defect at the level of what a composition
can _see_. A Composition Author, a startup report or a test can read `pubsub.traits.reach` and
find `"publishing-process"`; the reference offered no way to tell an in-process bus from a broker,
which is precisely why a typo producing `new MemoryDriver()` went unnoticed.

### 9. `ChannelDescriptor` — the one value two members share

**Location:** `src/transport/core/channel-descriptor.interface.ts` and `src/transport/core/describe-channel.ts`. In
`core/`, because a Channel Descriptor is part of the capability's own vocabulary rather than an
ecosystem entry point.

````typescript
declare const PAYLOAD_BRAND: unique symbol;

/**
 * An inert value naming one Channel and, at the type level only, that Channel's Message
 * Payload type. The one value two workspace members share in order to agree on a Channel.
 *
 * @remarks
 * `channel` is the only field present at run time, so a Channel Descriptor has a Serializable
 * Representation (criterion 11.2) and importing one from a second member pulls in no code,
 * no Driver and no binding — which is what makes it shareable where importing a Topic object
 * from another member's module would not be.
 *
 * `TName` carries the Channel Name as a literal type, so the Type Checker's diagnostic for a
 * mismatched Message Payload prints `ChannelDescriptor<…, "order.created">` and therefore
 * names the Channel Descriptor — criterion 11.3.
 */
export interface ChannelDescriptor<TPayload, TName extends string = string> {
  readonly channel: TName;
  /** Type-level only; absent at run time. */
  readonly [PAYLOAD_BRAND]?: TPayload;
}

/**
 * Describe a Channel and the type of its Message Payload.
 *
 * @param channel - the Channel Name, non-empty after trimming
 * @returns a frozen Channel Descriptor
 * @throws {InvalidChannelNameError} When the Channel Name is empty or only whitespace.
 *
 * @example
 * ```ts
 * // packages/os/example-contract/src/channels.ts — shared by two members
 * export const invoiceIssued = describeChannel<{ id: string; minor: number }>("invoice.issued");
 *
 * // member A
 * await pubsub.publish(invoiceIssued, { id: "inv_1", minor: 2500 });
 * // member B — envelope.payload is { id: string; minor: number }, inferred, not asserted
 * await pubsub.subscribe(invoiceIssued, (envelope) => record(envelope.payload.minor));
 * ```
 */
export function describeChannel<TPayload, const TName extends string>(
  channel: TName,
): ChannelDescriptor<TPayload, TName>;
````

**This is the answer to the clause `requirements.md` carried over as Requirement 11's Channel
Descriptor criteria.** Two members agree on a Channel by importing an inert descriptor, not by one
importing the other's live bus object. Nothing is registered, nothing is constructed, and the
descriptor survives `JSON.parse(JSON.stringify(d))` unchanged.

### 10. The injected dependencies

**Location:** `src/transport/core/`, one file per symbol.

```typescript
/** The source of the current instant — criteria 5.2, 14.2, 14.3. */
export interface InstantSource {
  now(): Date;
}

/** The source of a Message Identity — criterion 5.3. */
export interface MessageIdentitySource {
  /** @returns a string distinct from every string this source has already returned. */
  next(): string;
}

/** Where a Subscription Handler's failure is reported — criteria 3.1, 3.4, 3.6. */
export type DeliveryFailureHandler = (error: unknown, channel: string, messageId: string) => void;
```

`InstantSource` is narrower than `@stackra/testing`'s `TestClock` and satisfied by it structurally,
so a test passes `createTestClock()` where production passes `systemInstantSource` — no adapter.
It is also, field for field, `packages/os/cache/src/core/clock.interface.ts`. Two members each
declaring the same one-method interface under a different Token Identity is Open Question 6, which
defers to spec 014's Open Question 1 rather than deciding it here.

**The default Message Identity Source uses `crypto.randomUUID()`.** `mise.toml` pins Node 24, where
it is a platform global rather than a dependency, so criterion 14.4 is untouched. A runtime with
no `crypto.randomUUID` is a **construction failure** naming the missing capability
(`MissingIdentitySourceError`), never a weaker identity derived from a counter and a timestamp — a
silent degradation in an identity is the same defect class as a silent degradation in a Driver.

**The default Delivery Failure Handler rethrows asynchronously.** `queueMicrotask(() => { throw
error })`, so a Subscription Handler's error surfaces on the runtime's own unhandled-error path.
`requirements.md` Assumption 8 records that no logging capability exists, and criterion 3.4 asks
only that a default exist and be invoked. A default that did nothing would be indistinguishable
from defect 2's swallow — which is the one outcome this member exists to prevent. A composition
that wants quieter behaviour supplies its own handler, which criterion 3.4 explicitly contemplates.
Open Question 5.

### 11. The Keyed Provider Definition — **the one blocked file**

**Location:** `src/transport/keyed/pubsub-keyed.ts`, published only at `./transport/keyed` (entry file `src/transport-keyed.ts`).

```typescript
// ← BLOCKED: defineKeyed, defineDriver and driverConfig do not exist yet (spec 013).
export const pubsubKeyed = defineKeyed(PUBSUB, {
  keys: {
    memory: { driver: memoryPubSub, config: { deliveryDepthLimit: 8 } },
    null: { driver: nullPubSub },
  },
  defaultKey: "memory", // criterion 7.5
});
```

**How the reference's decisive defect becomes unreachable.** The reference's `Manager` threw
`Driver [name] is not supported` on an unknown name while `createDriver`'s `default:` arm returned
`new MemoryDriver()` — so a typo, or the configured value `'redis'`, produced a working in-process
bus that crossed no boundary and reported nothing. Four structural facts, not one check, make that
outcome impossible here.

1. **There is no `switch`, so there is no `default:` arm.** Nothing in this package maps a string
   to a Driver. The Key Table maps a Key to a Key Entry, and a Key Entry's `driver` field is a
   **Provider Definition value** (spec 013's `KeyEntryOptions.driver: Driver<T, TConfig>`), so the
   only way to add a Driver is to hand the definition itself.
2. **A misspelled Key at a typed call site is a compile error.** `resolveKeyed`'s `TKeys` is the
   literal union of the Key Table's keys, so `resolveKeyed(resolver, pubsubKeyed, "memmory")` does
   not typecheck. ADR-0038's charge against the base class was a runtime string error no type
   checker sees; this is the type checker seeing it.
3. **A Key that arrives as configuration at run time raises.** Where the Key is a string the type
   checker cannot narrow, `resolveKeyed` looks it up in the Resolved Key Table and throws spec
   013's `UnknownKeyError` naming the Key, the Keyed Token and the Key List — criterion 7.10.
   There is no fallback arm to reach.
4. **The Default Key is a declared default, not a fallback.** `defaultKey: "memory"` is selected
   only by a request that supplies **no Key at all**. A request that supplies a Key the table does
   not record never resolves to the Memory Driver; it fails. This is the distinction the reference
   collapsed, and collapsing it is what turned a typo into a bus.

And where all four somehow held while the wrong Driver still answered, `pubsub.traits.reach`
reports `"publishing-process"` — so the in-process case is legible rather than silent
(criteria 8.2, 8.3).

**Extension needs no edit to this package.** `contributeKeys(pubsubKeyed, { redis: { driver:
redisPubSub, config: { … } } })` from a second module adds a Key — criterion 7.9. The reference's
`private static createDriver` could not be extended at all (defect 5); this file is never touched
by a Driver Author.

Every other file in this design compiles against what `@stackra/container` publishes today. Each
Driver's Provider Definition is written with `defineFactory`, exactly as
`packages/os/cache/src/drivers/memory/define-memory-cache.ts` does, and becomes `defineDriver`
when spec 013 lands — at which point the Driver Configuration arrives from the Driver
Configuration Frame instead of from a factory parameter.

### 12. The testing double

**Location:** `src/testing/create-recording-pubsub.ts`, published at the `./testing` subpath.

```typescript
export interface RecordingPubSub extends PubSub {
  /** Every Message accepted, in acceptance order. */
  accepted(): readonly MessageEnvelope[];
  /** Every Channel Name and Pattern currently observed. */
  observed(): readonly { readonly target: string; readonly kind: "channel" | "pattern" }[];
  /** Every failure reported to the Delivery Failure Handler. */
  failures(): readonly {
    readonly error: unknown;
    readonly channel: string;
    readonly messageId: string;
  }[];
}

/**
 * A PubSub Instance that satisfies the Port Type and records what passed through it.
 *
 * @remarks
 * Criterion 14.7. Built as `createPubSub({ transport: recordingCarrier(new MemoryCarrier(…)) })`, a recording
 * `MessageCarrier`, so it **is** the port rather than resembling it — the reference's double
 * declared `subscribe(): Promise<void>` against a port returning an unsubscribe function
 * (defect 11), which made release untestable through the double.
 */
export function createRecordingPubSub(options?: {
  readonly instantSource?: InstantSource;
  readonly deliver?: boolean;
}): RecordingPubSub;
```

`deliver` defaults to `true`, so the double behaves as the Memory Driver does; `deliver: false`
makes it behave as the Null Driver. Both paths go through the real `createPubSub`, so a test that
passes against the double is testing the same validation, envelope composition and failure
reporting that production uses.

### 13. `defineEvent`: an event as inert, versioned data

**Location:** `src/definition/`. The files are `define-event.ts`, `event-definition.interface.ts`, `event-channel-name.ts`, `assert-event-name.ts`, `assert-event-version.ts` and `payload-of.type.ts`. The component sits in the typed layer because it is the typed layer's vocabulary. The transport never sees an `EventDefinition` type (criterion 11.7).

````typescript
import type { SchemaDefinition } from "@stackra/schema";

declare const EVENT_PAYLOAD: unique symbol;

/**
 * An inert value naming one event, its version and its Payload Schema.
 *
 * @remarks
 * Every run-time field has a Serializable Representation (criterion 15.2), so a Compiler
 * reads it without executing a handler, and a second member imports it without importing
 * any code. `channel` is derived, never supplied (criterion 24.2). Because `channel` is a
 * string field, an `EventDefinition` is structurally a `ChannelDescriptor<TPayload>`. That
 * is the intended layering. Publishing one directly through the transport skips validation,
 * and `Events.publish` is the validating path.
 *
 * @typeParam TPayload - the Event Payload type. Declared explicitly, because `@stackra/schema`
 *   infers no type (Assumption A1).
 * @typeParam TName - the Event Name as a literal type, so a Type Checker diagnostic names the event (16.5).
 */
export interface EventDefinition<
  TPayload = unknown,
  TName extends string = string,
  TVersion extends number = number,
> {
  readonly kind: "event";
  readonly name: TName;
  readonly version: TVersion;
  readonly schema: SchemaDefinition;
  /** The Event Channel Name: `${name}.v${version}` — criteria 24.1, 24.2. */
  readonly channel: `${TName}.v${TVersion}`;
  /** Type-level only; absent at run time. */
  readonly [EVENT_PAYLOAD]?: TPayload;
}

/** The Event Payload type an Event Definition admits. */
export type PayloadOf<E> = E extends EventDefinition<infer P, string, number> ? P : never;

/**
 * Declare an event. A Definition verb (ADR-0037): the result is frozen, serializable data.
 *
 * @throws {InvalidEventNameError} Empty, only whitespace, an empty segment, or a Wildcard Token segment (15.3).
 * @throws {InvalidEventVersionError} Not an integer greater than zero (15.4).
 * @throws {FunctionValuedEventFieldError} A declaration field holds a function (15.5).
 *
 * @example
 * ```ts
 * export const invoiceIssued = defineEvent<{ id: string; minor: number }>()({
 *   name: "invoice.issued",
 *   version: 1,
 *   schema: invoiceIssuedSchema, // a SchemaDefinition from defineSchema
 * });
 * // invoiceIssued.channel === "invoice.issued.v1"
 * ```
 */
export function defineEvent<TPayload>(): <
  const TName extends string,
  const TVersion extends number,
>(declaration: {
  readonly name: TName;
  readonly version: TVersion;
  readonly schema: SchemaDefinition;
}) => EventDefinition<TPayload, TName, TVersion>;
````

**Why the call is curried.** TypeScript cannot infer `TName` and `TVersion` while `TPayload` is supplied explicitly in the same call, because it has no partial inference. `defineEvent<P>()({...})` lets the payload type be written and keeps the literal Event Name that criterion 16.5's diagnostic needs. The Event Author pays one extra pair of parentheses to get a type error that names the event.

```
defineEvent<P>()(declaration):
    for (field, value) in entries(declaration):
        if typeof value = "function": throw FunctionValuedEventFieldError(field)          # 15.5
    assertEventName(declaration.name)                                                    # 15.3
    assertEventVersion(declaration.name, declaration.version)                            # 15.4
    assertSerializable(declaration.schema, declaration.name, "schema")                   # 15.2 (reuses the transport's check)
    return deepFreeze({ kind: "event", name, version, schema, channel: eventChannelName(name, version) })

eventChannelName(name, version) = name + "." + "v" + decimal(version)                    # 24.2 — depends on nothing else

assertEventName(name):
    if typeof name ≠ "string" or trim(name) = "": throw InvalidEventNameError(name)
    for segment in split(name, CHANNEL_SEGMENT_SEPARATOR):
        if segment = "" or segment = WILDCARD_TOKEN: throw InvalidEventNameError(name)   # 15.3; Wildcard: Open Question 13
```

**Why the Event Channel Name is injective (criterion 24.1).** Its last segment is always `v<decimal>`, and an Event Name has no empty segment. So the Event Name is the channel with its last segment removed, and the Event Version is that last segment with its `v` removed. Two definitions that differ in either field therefore produce two different strings. Property 52 checks this by parsing the name back out.

### 14. `createEvents`: validated publication

**Location:** `src/publishing/`. The files are `create-events.ts`, `events.interface.ts`, `event-marker.ts` and `assert-payload.ts`.

```typescript
import type { PubSub, PublishAcknowledgement, MessageMetadata } from "../transport/core/index.js";

/** The typed layer's runtime, over one PubSub Instance. */
export interface Events {
  /**
   * Validate `payload` against `event.schema`, then publish one Message on `event.channel`.
   *
   * @returns the transport's Publish Acknowledgement (16.2).
   * @throws {InvalidEventPayloadError} The payload fails the Payload Schema; zero Messages published (16.3, 16.4).
   * @throws every error `PubSub.publish` throws, unchanged.
   */
  publish<E extends EventDefinition>(
    event: E,
    payload: PayloadOf<E>,
    metadata?: MessageMetadata,
  ): Promise<PublishAcknowledgement>;

  /** The Outbox bound to this runtime (component 18). */
  readonly outbox: Outbox;
}

export interface CreateEventsOptions {
  readonly pubsub: PubSub;
  /** Criterion 22.6. Defaults to the rethrowing handler, as for criterion 3.4. */
  readonly onOutboxFailure?: OutboxFailureHandler;
}

/** @returns an `Events` runtime. Registers nothing; binds nothing (ADR-0037 Decision 5). */
export function createEvents(options: CreateEventsOptions): Events;
```

```
publish(event, payload, metadata?):
    report ← validate(event.schema, payload)                                       # 16.1 — before the Driver
    if report.outcome = "rejected":
        throw InvalidEventPayloadError(event.name, event.version, report.violations.map(v ⇒ v.path))   # 16.3, 16.4
    return publishValidated(event, payload, metadata)

publishValidated(event, payload, metadata?):
    marked ← { ...metadata, $event: { name: event.name, version: event.version } }  # the Event Marker
    return pubsub.publish(event.channel, payload, marked)                            # 16.2
```

**The Event Marker overwrites a caller's `$event` key.** A Consumer Author who supplies `$event` in Message Metadata loses it, and this is recorded in the TSDoc. Because the key starts with `$`, a collision is a deliberate choice rather than an accident.

**Validation happens only on the publishing side.** A received Message is not validated again. The publisher and the Event Handler share one Event Definition object at build time, and a cross-process Driver, when one exists, is the place to decide whether an untrusted boundary needs receive-side validation (Open Question 14).

### 15. `defineEventHandler`, `collectEventHandlers`, `startEventHandlers`: module-declared handlers

**Location:** `src/handlers/`. The files are `define-event-handler.ts`, `event-handler-declaration.interface.ts`, `event-delivery.interface.ts`, `handler-tokens.ts`, `collect-event-handlers.ts`, `start-event-handlers.ts` and `define-event-handler-host.ts`. The component copies spec 030's `defineConsoleCommand` / `collectCommands` shape (Research summary).

```typescript
import type { InjectionRef, ProviderDefinition, Resolved } from "@stackra/container";
import type { ModuleDefinition, IApplication } from "@stackra/application";

/** What an Event Handler receives — the Glossary's Event Delivery. */
export interface EventDelivery<TPayload> {
  readonly event: { readonly name: string; readonly version: number };
  readonly payload: TPayload;
  readonly messageId: string;
  readonly publishedAt: string;
  readonly attempt: number;
  readonly signal: AbortSignal;
}

export type EventHandler<TPayload> = (delivery: EventDelivery<TPayload>) => void | Promise<void>;

/** The serializable half (criteria 17.1, 24.3). */
export interface EventHandlerStructure {
  readonly event: string;
  readonly version: number;
  readonly channel: string;
  readonly handler: string;
}

export interface EventHandlerDeclaration<TPayload = unknown> {
  readonly structure: EventHandlerStructure;
  /** [Handler Record Provider, Handler Factory Provider]. Spread into a module's `providers`. */
  readonly providers: readonly [
    ProviderDefinition<EventHandlerStructure>,
    ProviderDefinition<EventHandler<TPayload>>,
  ];
}

/**
 * Declare an Event Handler. A DI verb (ADR-0037): the structure is inert, and the handler
 * factory is resolved in the contributing module when the Host starts.
 *
 * @throws {InvalidHandlerNameError} `name` is empty or only whitespace.
 * @throws {InvalidSubscriptionHandlerError} `handle` is not a function.
 */
export function defineEventHandler<
  E extends EventDefinition,
  const TInject extends readonly InjectionRef[] = readonly [],
>(spec: {
  readonly event: E;
  readonly name: string;
  readonly inject?: TInject;
  readonly handle: (...deps: Resolved<TInject>) => EventHandler<PayloadOf<E>>;
}): EventHandlerDeclaration<PayloadOf<E>>;

/** One Handler Table entry: a declaration's structure and the module that contributed it. */
export interface HandlerTableEntry {
  readonly structure: EventHandlerStructure;
  readonly moduleName: string;
}
export type HandlerTable = ReadonlyMap<string, HandlerTableEntry>; // key: `${channel}/${handler}`

/** @throws {DuplicateEventHandlerError} Two modules contribute one channel/handler pair (17.5). */
export function collectEventHandlers(root: ModuleDefinition): HandlerTable;

/** A started Handler Table; `release()` invokes every Subscription Release (17.6). */
export interface HandlerRegistration {
  readonly count: number;
  release(): void;
}

/**
 * Subscribe one Subscription per Handler Table entry (17.2). Each entry's factory is resolved
 * with `application.select(entry.moduleName)`, so its dependencies are the contributing
 * module's (17.3).
 *
 * @throws the container's own resolution error, unchanged, when a listed dependency does not resolve.
 */
export function startEventHandlers(options: {
  readonly application: IApplication;
  readonly table: HandlerTable;
  readonly pubsub: PubSub;
}): Promise<HandlerRegistration>;

/**
 * A Provider Definition implementing `OnApplicationBootstrap` (collect and start) and
 * `OnApplicationShutdown` (release). A Composition Author adds it to the root module's
 * `providers`. It is exported from `"."` as a factory, so importing `"."` binds nothing.
 */
export function defineEventHandlerHost(options: {
  readonly root: ModuleDefinition;
  readonly pubsub: InjectionRef<PubSub>;
}): ProviderDefinition<unknown>;
```

**Worked example** (the one non-obvious surface):

```typescript
export const recordRevenue = defineEventHandler({
  event: invoiceIssued,
  name: "record-revenue",
  inject: [LedgerWriter],
  handle:
    (ledger) =>
    async ({ payload, messageId }) => {
      //                        payload: { id: string; minor: number }
      await ledger.credit(payload.id, payload.minor, { idempotencyKey: messageId });
    },
});

export const ledgerModule = defineModule({
  name: "ledger",
  providers: [LedgerWriterProvider, ...recordRevenue.providers],
});
```

```
defineEventHandler(spec):
    assert trim(spec.name) ≠ ""                  else InvalidHandlerNameError(spec.name)
    assert typeof spec.handle = "function"       else InvalidSubscriptionHandlerError(spec.event.channel)
    structure ← deepFreeze({ event: spec.event.name, version: spec.event.version,
                             channel: spec.event.channel, handler: spec.name })          # 17.1, 24.3
    record  ← defineValue(handlerRecordToken(structure), structure)
    factory ← defineFactory(handlerToken(structure), { inject: spec.inject ?? [], useFactory: spec.handle })
    return deepFreeze({ structure, providers: [record, factory] })

collectEventHandlers(root):                      # visits imports depth-first, once each; constructs nothing
    table ← new Map()
    for module in walk(root):
        for provider in module.providers where token starts "events.handler-record:":
            s ← provider value;  key ← s.channel + "/" + s.handler
            if table.has(key) and table.get(key).moduleName ≠ module.name:
                throw DuplicateEventHandlerError(s.handler, s.channel, table.get(key).moduleName, module.name)   # 17.5
            table.set(key, { structure: s, moduleName: module.name })
    return table

startEventHandlers({ application, table, pubsub }):
    releases ← []
    for entry in table.values():
        handle ← application.select(entry.moduleName).get(handlerToken(entry.structure))    # 17.3
        releases.push(await pubsub.subscribe(entry.structure.channel,
            (envelope, ctx) ⇒ handle(toEventDelivery(envelope, ctx)),                       # 17.4
            { label: entry.structure.handler }))                                            # 17.2
    return { count: releases.length, release: () ⇒ releases.forEach(r ⇒ r()) }              # 17.6
```

**A partial start is rolled back.** If resolving the k-th factory throws, `startEventHandlers` releases the k − 1 Subscriptions it has already registered before it rethrows. The Host's startup then fails without leaving k − 1 handlers attached to a bus nobody will shut down.

### 16. `createRetryStage`: bounded attempts

**Location:** `src/delivery/retry/`. The files are `create-retry-stage.ts`, `retry-stage-options.interface.ts`, `max-attempt-limit.ts`, `delay-source.interface.ts` and `timer-delay-source.ts`.

```typescript
export const MAX_ATTEMPT_LIMIT = 10;

export interface DelaySource {
  /** Resolves after `ms`, or immediately once `signal` aborts. Never rejects. */
  wait(ms: number, signal: AbortSignal): Promise<void>;
}

export interface RetryStageOptions {
  /** 1…MAX_ATTEMPT_LIMIT. 1 means "no retry" (criterion 19.4). */
  readonly attemptLimit: number;
  /** Milliseconds to wait before attempt `n + 1`. Defaults to `() => 0`. */
  readonly backoff?: (attempt: number) => number;
  /** Defaults to a `setTimeout`-backed source. Tests pass an immediate one (criterion 14.5). */
  readonly delaySource?: DelaySource;
}

/**
 * A Delivery Stage that re-invokes the Subscription Handler after it raises.
 *
 * @throws {InvalidAttemptLimitError} When `attemptLimit` is not an integer in 1…MAX_ATTEMPT_LIMIT (19.4).
 */
export function createRetryStage(options: RetryStageOptions): LabelledStage<Delivery, void>;
```

```
retryStage(d, ctx, next):
    return next({ ...d, invoke: async (inner) ⇒                       # one next, as the Pipeline requires
        for attempt in 1 … attemptLimit:
            try:
                return await d.invoke({ ...inner, attempt })         # 19.3 — success ends the loop
            catch error:
                if attempt = attemptLimit or ctx.signal.aborted:
                    throw error                                      # 19.2 — the final attempt's own error
                await delaySource.wait(backoff(attempt), ctx.signal) # 19.1 — then attempt + 1
    })
```

**The stage wraps `invoke`, so where it sits in the list does not change what it retries.** It retries the Subscription Handler only. Stages outside it see one delivery, and stages inside it see the Delivery with the wrapped `invoke`. The recommended order is `[tracing, idempotency, retry]`: one span per delivery, one idempotency check per delivery, and several attempts.

**Closing the PubSub Instance ends the retry.** `ctx.signal` is `createPubSub`'s `closing.signal`. An aborted signal ends a wait immediately, and the attempt in flight is the last one.

### 17. `createIdempotencyStage` and `createTracingStage`

**Location:** `src/delivery/idempotency/` holds `create-idempotency-stage.ts`, `idempotency-record-store.interface.ts`, `processed-record-key.interface.ts` and `create-memory-idempotency-record-store.ts`. `src/delivery/tracing/` holds `create-tracing-stage.ts`, `trace-recorder.interface.ts`, `delivery-span.interface.ts` and `read-event-marker.ts`.

```typescript
/** A Processed Record's key (criteria 20.1, 20.2). */
export interface ProcessedRecordKey {
  readonly messageId: string;
  readonly handler: string;
}

export interface IdempotencyRecordStore {
  has(key: ProcessedRecordKey): Promise<boolean>;
  record(key: ProcessedRecordKey): Promise<void>;
}

/** An in-process store, bounded by `capacity` (default 10 000; oldest evicted first). */
export function createMemoryIdempotencyRecordStore(options?: {
  readonly capacity?: number;
}): IdempotencyRecordStore;

/** @returns a Delivery Stage; a Delivery with no Subscription Label passes through unchanged. */
export function createIdempotencyStage(options: {
  readonly store: IdempotencyRecordStore;
}): LabelledStage<Delivery, void>;

export interface DeliverySpanStart {
  readonly event: string; // the Event Marker's name, or the Channel Name
  readonly version: number | null; // the Event Marker's version, or null
  readonly handler: string | null; // the Subscription Label
  readonly messageId: string;
  readonly startedAt: string; // ISO-8601, from the Instant Source
}
export interface DeliverySpanEnd extends DeliverySpanStart {
  readonly outcome: "succeeded" | "failed";
  readonly durationMs: number; // Instant Source difference (21.2)
}
export interface TraceRecorder {
  start(span: DeliverySpanStart): void;
  end(span: DeliverySpanEnd): void;
}

export function createTracingStage(options: {
  readonly recorder: TraceRecorder;
  readonly instantSource?: InstantSource;
}): LabelledStage<Delivery, void>;
```

```
idempotencyStage(d, ctx, next):
    label ← d.subscription.label
    if label is absent: return next(d)                       # nothing to key on — Open Question 15
    key ← { messageId: d.envelope.messageId, handler: label }
    if await store.has(key): return                          # 20.1 — short-circuit; next never called
    await next(d)                                            # a raise propagates; nothing recorded — 20.3
    await store.record(key)                                  # 20.2 — only after success

tracingStage(d, ctx, next):
    span ← spanOf(d, instant.now())
    try recorder.start(span) catch: pass                     # 21.1; 21.3
    try: await next(d); outcome ← "succeeded"
    catch error: outcome ← "failed"; failure ← error
    try recorder.end({ ...span, outcome, durationMs: instant.now() − span.startedAt }) catch: pass   # 21.2; 21.3
    if outcome = "failed": throw failure                     # the same object — 18.4 still holds
```

**The Tracing Stage absorbs a Trace Recorder error and nothing else.** This is the second of two absorption points in the member, and it is scoped to the recorder call alone. The delivery's own outcome is re-thrown as the same object. A recorder that throws therefore changes the trace and does not change the delivery (criterion 21.3).

**`has` then `record` is not atomic.** Two concurrent deliveries of one Message Identity to one handler can both pass `has`. With the Memory Driver this cannot happen, because one Message is delivered once per Subscription. A redelivering broker Driver would need a claim operation. Open Question 15 records this rather than adding a method no shipped Driver needs.

### 18. The Outbox: per-scope after-commit publication

**Location:** `src/outbox/`. The files are `outbox.interface.ts`, `create-outbox.ts`, `transaction-scope.interface.ts`, `staged-publication.interface.ts` and `outbox-failure-handler.type.ts`. `createEvents` constructs one Outbox per `Events`.

```typescript
/** A unit of work the composition supplies. Ends exactly once. */
export interface TransactionScope {
  /** `"open"` until the scope ends. */
  state(): "open" | "committed" | "rolled-back";
  /**
   * Register a listener invoked exactly once, with the outcome, when the scope ends.
   * The Outbox awaits the returned promise of its own listener; the scope need not.
   */
  onEnd(listener: (outcome: "committed" | "rolled-back") => void | Promise<void>): void;
}

export type OutboxFailureHandler = (error: unknown, eventName: string) => void;

export interface Outbox {
  /**
   * Stage one publication for `scope`. Publishes nothing now (22.1).
   *
   * @throws {OutboxScopeEndedError} `scope.state()` is not `"open"` (22.8).
   * @throws {InvalidEventPayloadError} The payload fails its Payload Schema; nothing staged (22.5).
   */
  publish<E extends EventDefinition>(
    scope: TransactionScope,
    event: E,
    payload: PayloadOf<E>,
    metadata?: MessageMetadata,
  ): void;
}
```

```
buffers ← new WeakMap<TransactionScope, StagedPublication[]>()     # one Scope Buffer per scope — 22.4

publish(scope, event, payload, metadata?):
    if scope.state() ≠ "open": throw OutboxScopeEndedError(event.name, scope.state())   # 22.8
    assertPayload(event, payload)                                    # 22.5 — throws before staging
    if not buffers.has(scope):
        buffers.set(scope, [])
        scope.onEnd(outcome ⇒ settle(scope, outcome))
    buffers.get(scope).push(freeze({ event, payload, metadata }))    # 22.1

settle(scope, outcome):
    staged ← buffers.get(scope); buffers.delete(scope)               # taken once; a second end is inert
    if outcome = "rolled-back": return                               # 22.3 — discarded
    for s in staged:                                                 # 22.2 — recorded order, sequential
        try: await events.publishValidated(s.event, s.payload, s.metadata)
        catch error:
            try onOutboxFailure(error, s.event.name) catch: pass     # 22.6
            continue                                                 # 22.7
```

**Why the scope is an explicit argument.** An ambient scope needs `AsyncLocalStorage`, which is Node-only (the same cost as Open Question 10). An explicit argument keeps the member isomorphic, and it makes criterion 22.4's independence structural: two scopes are two `WeakMap` keys. The reference's single shared array (defect E5) cannot be reproduced by this shape.

**A committed publication is validated once, at staging.** `publishValidated` skips re-validation, because the payload is frozen at staging and the Event Definition is inert. The same bytes cannot fail a second time.

### 19. Local in-process delivery

There is no new component. Requirement 23 holds because of three existing facts: `MemoryCarrier.accept` awaits its fan-out (component 6), each `EnvelopeDelivery` awaits its Pipeline Run (component 3), and `Events.publish` awaits `PubSub.publish` (component 14). The Publish Acknowledgement is therefore returned after every declared handler's delivery has settled, including all retries (criterion 23.2). The Memory Driver's reach, `"publishing-process"`, is criterion 23.1's "in the publishing process". Property 70 asserts both.

### 20. The entry points

**Location:** `src/*.ts`. Each entry is one file with a distinct basename, under a flat tsdown key (ADR-0055 Decision 3).

| Subpath                | tsdown key         | Source file               | Publishes                                                                                                                                                                                                                                 | Binds anything                                    |
| ---------------------- | ------------------ | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `"."`                  | `index`            | `src/index.ts`            | The typed layer: `defineEvent`, `createEvents`, `defineEventHandler`, `collectEventHandlers`, `startEventHandlers`, `defineEventHandlerHost`, the three stage factories, the memory idempotency store, their types, and every typed error | No                                                |
| `"./transport"`        | `transport`        | `src/transport.ts`        | `PubSub`, `MessageCarrier`, `createPubSub`, `withChannelPrefix`, `describeChannel`, `Delivery`, `DeliveryStage`, the tokens, the published types, every transport error                                                                   | No                                                |
| `"./transport/memory"` | `transport-memory` | `src/transport-memory.ts` | `MemoryCarrier`, `memoryPubSub` (Provider Definition), `MemoryPubSubConfig`                                                                                                                                                               | Exports a definition; registers nothing on import |
| `"./transport/null"`   | `transport-null`   | `src/transport-null.ts`   | `NullCarrier`, `nullPubSub`, `NullPubSubConfig`                                                                                                                                                                                           | As above                                          |
| `"./transport/keyed"`  | `transport-keyed`  | `src/transport-keyed.ts`  | `pubsubKeyed`: **blocked on spec 013**                                                                                                                                                                                                    | As above                                          |
| `"./testing"`          | `testing`          | `src/testing.ts`          | `createRecordingPubSub`, `createTestTransactionScope`, `immediateDelaySource`, `createRecordingTraceRecorder`                                                                                                                             | No                                                |

Each `exports` entry points at `./dist/<key>.mjs` and `./dist/<key>.d.mts`.

## Folder structure

```text
packages/os/events/
├── src/
│   ├── index.ts                                  "."                  → dist/index.{mjs,d.mts}      typed layer; binds nothing
│   ├── transport.ts                              "./transport"        → dist/transport.{mjs,d.mts}  PubSub surface; binds nothing
│   ├── transport-memory.ts                       "./transport/memory" → dist/transport-memory.*
│   ├── transport-null.ts                         "./transport/null"   → dist/transport-null.*
│   ├── transport-keyed.ts                        "./transport/keyed"  → dist/transport-keyed.*     ← BLOCKED on spec 013
│   ├── testing.ts                                "./testing"          → dist/testing.*
│   ├── common/                                   imports nothing in the member
│   │   ├── events.error.ts                       EventsError — abstract root, code `STACKRA_EVENTS_${string}`
│   │   └── index.ts
│   ├── transport/                                imports only transport/** and common/** (25.2)
│   │   ├── core/
│   │   │   ├── pubsub.interface.ts               PubSub — the Port Type (7.3, 7.4)
│   │   │   ├── pubsub.token.ts                   PUBSUB = defineToken<PubSub>("PubSub")
│   │   │   ├── message-carrier.interface.ts      MessageCarrier
│   │   │   ├── envelope-delivery.type.ts         the never-rejects invariant
│   │   │   ├── create-pub-sub.ts                 createPubSub — builds the Delivery Pipeline once (1.x–6.x, 18.x)
│   │   │   ├── create-pub-sub-options.interface.ts
│   │   │   ├── delivery.interface.ts             Delivery — the Passable (18.1)
│   │   │   ├── subscription-ref.interface.ts     SubscriptionRef
│   │   │   ├── delivery-stage.type.ts            DeliveryStage = StageDeclaration<Delivery, void>
│   │   │   ├── subscribe-options.interface.ts    SubscribeOptions — the Subscription Label
│   │   │   ├── handler-context.interface.ts      HandlerContext — attempt, signal
│   │   │   ├── message-envelope.interface.ts     MessageEnvelope<TPayload> (5.1)
│   │   │   ├── message-metadata.type.ts          MessageMetadata (5.5)
│   │   │   ├── serializable-value.type.ts        SerializableValue — Open Question 7
│   │   │   ├── publish-acknowledgement.interface.ts
│   │   │   ├── subscription-handler.type.ts      SubscriptionHandler<TPayload>
│   │   │   ├── subscription-release.type.ts
│   │   │   ├── connection-state.type.ts          (6.1)
│   │   │   ├── driver-traits.interface.ts        (1.5, 8.2)
│   │   │   ├── driver-reach.type.ts              (8.3, 9.6)
│   │   │   ├── channel-descriptor.interface.ts   (11.1, 11.2)
│   │   │   ├── describe-channel.ts               (11.1)
│   │   │   ├── channel-segments.ts               CHANNEL_SEGMENT_SEPARATOR · WILDCARD_TOKEN · splitChannel
│   │   │   ├── matches-pattern.ts                (4.1–4.3)
│   │   │   ├── assert-channel-name.ts            1.6
│   │   │   ├── assert-pattern.ts                 4.9
│   │   │   ├── assert-subscription-handler.ts    2.7
│   │   │   ├── assert-serializable.ts            5.4, 5.6, 5.7, 11.2 — reused by the typed layer (15.2, 24.3)
│   │   │   ├── assert-open.ts                    6.4, 6.5
│   │   │   ├── instant-source.interface.ts       (14.2)
│   │   │   ├── system-instant-source.ts
│   │   │   ├── instant-source.token.ts
│   │   │   ├── message-identity-source.interface.ts
│   │   │   ├── random-message-identity-source.ts crypto.randomUUID(); no fallback
│   │   │   ├── message-identity-source.token.ts
│   │   │   ├── delivery-failure-handler.type.ts  (3.1)
│   │   │   ├── rethrowing-delivery-failure-handler.ts   the default (3.4) — Open Question 5
│   │   │   ├── delivery-failure-handler.token.ts
│   │   │   ├── credential-reference.interface.ts (12.2)
│   │   │   ├── credential-resolver.interface.ts  (12.2, 12.3)
│   │   │   ├── credential-resolver.token.ts
│   │   │   ├── redact-driver-config.ts           12.4
│   │   │   ├── with-channel-prefix.ts            (10.1–10.4)
│   │   │   ├── index.ts                          internal barrel for transport.ts
│   │   │   └── __tests__/
│   │   │       ├── matches-pattern.test.ts                Property 13
│   │   │       ├── channel-segments.test.ts
│   │   │       ├── create-pub-sub.test.ts                 Properties 1, 2, 4–12, 14–23, 25
│   │   │       ├── create-pub-sub-delivery.test.ts        Properties 58, 59, 60
│   │   │       ├── with-channel-prefix.test.ts            Properties 33, 37
│   │   │       ├── describe-channel.test.ts               Properties 38, 39
│   │   │       ├── redact-driver-config.test.ts           Property 43
│   │   │       ├── assert-serializable.test.ts
│   │   │       └── channel-descriptor.test-d.ts           11.3, 11.4, 14.6
│   │   ├── drivers/
│   │   │   ├── memory/
│   │   │   │   ├── memory-carrier.ts             Properties 1, 3, 7, 15, 16, 24, 31, 33, 34
│   │   │   │   ├── memory-pubsub-config.interface.ts   (8.7, 8.9, 10.5)
│   │   │   │   ├── assert-memory-config.ts       8.10, 10.6
│   │   │   │   ├── define-memory-pubsub.ts       Provider Definition; defineFactory today
│   │   │   │   ├── index.ts
│   │   │   │   └── __tests__/
│   │   │   │       ├── memory-carrier.test.ts
│   │   │   │       ├── memory-carrier-ordering.test.ts   Property 3
│   │   │   │       ├── memory-carrier-depth.test.ts      Property 34
│   │   │   │       └── memory-carrier-isolation.test.ts  Property 33
│   │   │   └── null/
│   │   │       ├── null-carrier.ts               Property 36
│   │   │       ├── null-pubsub-config.interface.ts
│   │   │       ├── define-null-pubsub.ts
│   │   │       ├── index.ts
│   │   │       └── __tests__/null-carrier.test.ts
│   │   ├── keyed/
│   │   │   ├── pubsub-keyed.ts                   ← BLOCKED on defineKeyed (7.1, 7.2, 7.5, 7.9, 7.10)
│   │   │   └── index.ts
│   │   └── errors/
│   │       ├── pubsub.error.ts                   abstract PubSubError extends EventsError
│   │       ├── invalid-channel-name.error.ts     1.6
│   │       ├── invalid-pattern.error.ts          4.9
│   │       ├── invalid-subscription-handler.error.ts   2.7
│   │       ├── unserializable-message.error.ts   5.6, 5.7, 15.2
│   │       ├── closed-pubsub-instance.error.ts   6.4, 6.5
│   │       ├── delivery-depth-exceeded.error.ts  8.8
│   │       ├── invalid-driver-config.error.ts    8.10, 10.6
│   │       ├── missing-identity-source.error.ts
│   │       ├── index.ts
│   │       └── __tests__/pubsub-errors.test.ts
│   ├── definition/                               typed layer — may import transport/** and common/**
│   │   ├── define-event.ts                       15.1–15.5
│   │   ├── event-definition.interface.ts
│   │   ├── payload-of.type.ts
│   │   ├── event-channel-name.ts                 24.1, 24.2
│   │   ├── assert-event-name.ts                  15.3
│   │   ├── assert-event-version.ts               15.4
│   │   ├── index.ts
│   │   └── __tests__/
│   │       ├── define-event.test.ts              Properties 48, 49
│   │       ├── event-channel-name.test.ts        Property 52
│   │       └── define-event.test-d.ts            16.5
│   ├── publishing/
│   │   ├── create-events.ts                      16.1–16.4
│   │   ├── create-events-options.interface.ts
│   │   ├── events.interface.ts
│   │   ├── event-marker.ts                       `$event` — written here, read by the Tracing Stage
│   │   ├── assert-payload.ts                     validate() + InvalidEventPayloadError (16.3, 22.5)
│   │   ├── index.ts
│   │   └── __tests__/
│   │       ├── create-events.test.ts             Properties 50, 51
│   │       └── memory-local-delivery.test.ts     Property 70
│   ├── handlers/
│   │   ├── define-event-handler.ts               17.1, 24.3
│   │   ├── event-handler-declaration.interface.ts
│   │   ├── event-handler-structure.interface.ts
│   │   ├── event-handler.type.ts
│   │   ├── event-delivery.interface.ts
│   │   ├── handler-tokens.ts                     handlerToken · handlerRecordToken
│   │   ├── collect-event-handlers.ts             17.5
│   │   ├── start-event-handlers.ts               17.2, 17.3, 17.4, 17.6
│   │   ├── define-event-handler-host.ts          the lifecycle Provider Definition
│   │   ├── index.ts
│   │   └── __tests__/
│   │       ├── define-event-handler.test.ts      Property 53
│   │       ├── collect-event-handlers.test.ts    Property 57
│   │       ├── start-event-handlers.test.ts      Properties 54, 55, 56
│   │       └── event-handler.test-d.ts           25.3
│   ├── delivery/
│   │   ├── retry/
│   │   │   ├── create-retry-stage.ts             19.1–19.3
│   │   │   ├── retry-stage-options.interface.ts
│   │   │   ├── max-attempt-limit.ts              MAX_ATTEMPT_LIMIT = 10 (19.4)
│   │   │   ├── delay-source.interface.ts
│   │   │   ├── timer-delay-source.ts
│   │   │   ├── index.ts
│   │   │   └── __tests__/create-retry-stage.test.ts      Properties 61, 62
│   │   ├── idempotency/
│   │   │   ├── create-idempotency-stage.ts       20.1–20.3
│   │   │   ├── idempotency-record-store.interface.ts
│   │   │   ├── processed-record-key.interface.ts
│   │   │   ├── create-memory-idempotency-record-store.ts
│   │   │   ├── index.ts
│   │   │   └── __tests__/create-idempotency-stage.test.ts   Property 63
│   │   ├── tracing/
│   │   │   ├── create-tracing-stage.ts           21.1–21.3
│   │   │   ├── trace-recorder.interface.ts
│   │   │   ├── delivery-span.interface.ts        DeliverySpanStart · DeliverySpanEnd
│   │   │   ├── read-event-marker.ts
│   │   │   ├── index.ts
│   │   │   └── __tests__/create-tracing-stage.test.ts       Property 64
│   │   └── index.ts
│   ├── outbox/
│   │   ├── create-outbox.ts                      22.1–22.8
│   │   ├── outbox.interface.ts
│   │   ├── transaction-scope.interface.ts
│   │   ├── staged-publication.interface.ts
│   │   ├── outbox-failure-handler.type.ts
│   │   ├── index.ts
│   │   └── __tests__/create-outbox.test.ts       Properties 65–69
│   ├── errors/                                   typed-layer errors
│   │   ├── typed-events.error.ts                 abstract TypedEventsError extends EventsError
│   │   ├── invalid-event-name.error.ts           15.3
│   │   ├── invalid-event-version.error.ts        15.4
│   │   ├── function-valued-event-field.error.ts  15.5
│   │   ├── invalid-event-payload.error.ts        16.3, 22.5
│   │   ├── invalid-handler-name.error.ts
│   │   ├── duplicate-event-handler.error.ts      17.5
│   │   ├── invalid-attempt-limit.error.ts        19.4
│   │   ├── outbox-scope-ended.error.ts           22.8
│   │   ├── index.ts
│   │   └── __tests__/typed-errors.test.ts
│   ├── testing/
│   │   ├── create-recording-pubsub.ts            14.7
│   │   ├── recording-pubsub.interface.ts
│   │   ├── create-test-transaction-scope.ts      commit() / rollback() by call
│   │   ├── immediate-delay-source.ts
│   │   ├── create-recording-trace-recorder.ts
│   │   ├── index.ts
│   │   └── __tests__/create-recording-pubsub.test.ts    Property 46
│   └── __tests__/
│       ├── conformance.test.ts                   Requirement 13 · Properties 44, 45
│       ├── surface.test.ts                       7.7, 7.8, 11.6, 25.1 · Properties 27, 47
│       ├── vocabulary.test.ts                    7.11 · Property 30
│       ├── boundary.test.ts                      11.7, 11.8, 24.4, 25.2 · Properties 41, 71, 72
│       └── keyed.test.ts                         Properties 26, 28, 29 — skipped until spec 013 lands
├── AGENTS.md                                     records the word `drivers` and its reason (13.6); PII: none
├── README.md · CHANGELOG.md · LICENSE
├── manifest.json                                 { "archetype": "platform" } (13.3)
├── package.json                                  exports → ./dist/<key>.{mjs,d.mts}; deps workspace:* only
├── turbo.jsonc                                   tags: ["tier:lib"]
├── tsconfig.json
├── tsdown.config.ts                              library({ index, transport, "transport-memory", "transport-null", "transport-keyed", testing })
└── vitest.config.ts                              typecheck mode on for *.test-d.ts
```

**Why `transport-keyed` is a separate entry.** `pubsubKeyed` is a binding. Criterion 7.8 forbids the PubSub Package's root (`./transport`) from publishing an implementation of the Port Type, so a Composition Author reaches the Key Table at `./transport/keyed`, where the choice is visible in their own import. The Drivers are separate entries for the same reason. Each registers nothing on import, and importing `./transport` alone loads no carrier.

**Why `src/common/` exists at all.** It holds one file, the error root. The two layers need a shared ancestor for one hierarchy, and criterion 25.2 forbids the transport importing the typed layer. Putting the root in the transport would make the typed layer's errors descend from a transport class, which is the wrong direction for a reader branching on `instanceof`.

## Data Model

```mermaid
erDiagram
    EVENT_DEFINITION ||--|| CHANNEL_DESCRIPTOR : "is structurally a"
    EVENT_DEFINITION ||--o{ EVENT_HANDLER_STRUCTURE : "is handled by"
    EVENT_DEFINITION ||--o{ STAGED_PUBLICATION : "is staged as"
    TRANSACTION_SCOPE ||--o{ STAGED_PUBLICATION : "buffers"
    CHANNEL_DESCRIPTOR ||--o{ MESSAGE_ENVELOPE : "names the Channel of"
    MESSAGE_ENVELOPE ||--|| PUBLISH_ACKNOWLEDGEMENT : "shares messageId with"
    MESSAGE_ENVELOPE ||--o{ DELIVERY : "is carried by"
    DELIVERY ||--o| PROCESSED_RECORD : "records on success"
    EVENT_HANDLER_STRUCTURE ||--o{ PROCESSED_RECORD : "names handler of"
    MEMORY_PUBSUB_CONFIG ||--|| DRIVER_TRAITS : "declares"
    EVENT_DEFINITION {
        string kind
        string name
        int version
        json schema
        string channel
    }
    CHANNEL_DESCRIPTOR {
        string channel
    }
    EVENT_HANDLER_STRUCTURE {
        string event
        int version
        string channel
        string handler
    }
    STAGED_PUBLICATION {
        json payload
        json metadata
    }
    TRANSACTION_SCOPE {
        string state
    }
    MESSAGE_ENVELOPE {
        string channel
        json payload
        json metadata
        string publishedAt
        string messageId
    }
    PUBLISH_ACKNOWLEDGEMENT {
        string channel
        string messageId
        string acceptedAt
    }
    DELIVERY {
        json subscription
        int attempt
    }
    PROCESSED_RECORD {
        string messageId
        string handler
    }
    MEMORY_PUBSUB_CONFIG {
        int deliveryDepthLimit
        string channelPrefix
    }
    DRIVER_TRAITS {
        string reach
        boolean ordersPerChannel
    }
```

### Transport declarations

```typescript
/** What a Subscription Handler is invoked with — criterion 5.1. */
export interface MessageEnvelope<TPayload = unknown> {
  /** The Channel Name the Message was published on, **without** the Channel Prefix — 4.4, 10.3. */
  readonly channel: string;
  readonly payload: TPayload;
  /** Present only where a Consumer Author supplied Message Metadata — criterion 5.5. */
  readonly metadata?: MessageMetadata;
  /** ISO-8601, from the Instant Source — criteria 5.2, 5.4. */
  readonly publishedAt: string;
  /** Distinct per Message; identical across that Message's deliveries — criteria 5.3, 5.8. */
  readonly messageId: string;
}

/** A value with a Serializable Representation — spec 002's term. Open Question 7. */
export type SerializableValue =
  | string
  | number
  | boolean
  | null
  | readonly SerializableValue[]
  | { readonly [key: string]: SerializableValue };

export type MessageMetadata = { readonly [key: string]: SerializableValue };

/** The Driver's report that it accepted a Message. Never a delivery count — Assumption 7. */
export interface PublishAcknowledgement {
  /** The Channel Name the Consumer Author supplied, never the Routing Channel Name. */
  readonly channel: string;
  readonly messageId: string;
  readonly acceptedAt: string;
}

export type ConnectionState = "open" | "closed";
export type SubscriptionRelease = () => void;
// SubscriptionHandler, HandlerContext, SubscribeOptions, Delivery: component 3.

/** The Memory Driver's Driver Configuration. */
export interface MemoryPubSubConfig {
  /** Criterion 8.7. Defaults to 8 where the Key Entry records none — criterion 8.9. */
  readonly deliveryDepthLimit?: number;
  /** Criterion 10.5. Prepended to each Routing Channel Name and Routing Pattern — 10.1, 10.2. */
  readonly channelPrefix?: string;
}

/** The Null Driver's Driver Configuration. It reaches no process, so it routes nothing. */
export interface NullPubSubConfig {
  readonly channelPrefix?: string;
}

/** A name, resolved to a credential value by the composition — criteria 12.2, 12.4. */
export interface CredentialReference {
  /** The name only. This interface has no field that could hold a value. */
  readonly credential: string;
}

/** Resolves a Credential Reference. Supplied by the composition — criteria 12.2, 12.3. */
export interface CredentialResolver {
  resolve(reference: CredentialReference): Promise<string>;
}
```

| Field                                   | Type                   | Nullable | Meaning                                                             | Mutable after write                                                |
| --------------------------------------- | ---------------------- | -------- | ------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `MessageEnvelope.channel`               | `string`               | no       | The Channel the Consumer Author published on                        | No — the envelope is frozen before `accept`                        |
| `MessageEnvelope.payload`               | `TPayload`             | no       | The Message Payload                                                 | No — frozen; the same reference reaches every Subscription Handler |
| `MessageEnvelope.metadata`              | `MessageMetadata`      | yes      | What the Consumer Author supplied beside the Message Payload        | No                                                                 |
| `MessageEnvelope.publishedAt`           | `string` (ISO-8601)    | no       | When the PubSub Surface accepted the Message for publication        | No                                                                 |
| `MessageEnvelope.messageId`             | `string`               | no       | Distinguishes this Message from every other this Instance published | No — criterion 5.8 requires both handlers to see the same one      |
| `PublishAcknowledgement.channel`        | `string`               | no       | Echoes the supplied Channel Name, un-prefixed                       | No                                                                 |
| `PublishAcknowledgement.acceptedAt`     | `string` (ISO-8601)    | no       | Equal to the envelope's `publishedAt`                               | No                                                                 |
| `ChannelDescriptor.channel`             | `TName extends string` | no       | The Channel two members agree on                                    | No — frozen at `describeChannel`                                   |
| `MemoryPubSubConfig.deliveryDepthLimit` | `number`               | yes      | The bound of criterion 8.8                                          | No — validated and read once at Driver construction                |
| `MemoryPubSubConfig.channelPrefix`      | `string`               | yes      | The Channel Prefix                                                  | No — read once at Driver construction                              |
| `DriverTraits.reach`                    | `DriverReach`          | no       | Whether this Driver leaves the publishing process                   | No — a property of the Driver, not of its configuration            |
| `DriverTraits.ordersPerChannel`         | `boolean`              | no       | Whether criterion 1.5's guarantee applies to this Driver            | No                                                                 |
| `CredentialReference.credential`        | `string`               | no       | The **name** of a credential in the composition's own store         | No — and there is no field a value could occupy                    |

**`publishedAt` is a string, not a `Date`.** Criterion 5.4 admits only values with a Serializable
Representation, and spec 002's definition is strings, numbers, booleans, null, arrays and plain
objects — a `Date` is none of those. ISO-8601 round-trips losslessly to a `Date` at the call site
that wants one, and it is readable in a broker's payload without a codec. The reference put `new
Date()` straight into the envelope (defect 8), which made the envelope both unserializable and
untestable at once.

**`deliveryDepthLimit` and `channelPrefix` are optional with `undefined`, not `null`.** Spec 013
requires a Key Entry's `config` to have a Serializable Representation, and `undefined` has none in
JSON — but an **absent** property does, and spec 013's canonicalisation records `{}` where a Key
Entry recorded no configuration. So an omitted field is the representation of "not recorded", and
no field of either configuration is ever written as `undefined`.

### Typed-layer declarations

The interfaces are given in components 13–18. This table records their fields.

| Field                           | Type                             | Nullable | Meaning                                                                                 | Mutable after write                                        |
| ------------------------------- | -------------------------------- | -------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `EventDefinition.kind`          | `"event"`                        | no       | Tells an Event Definition apart from a bare Channel Descriptor when a Compiler reads it | No: deep-frozen by `defineEvent`                           |
| `EventDefinition.name`          | `TName extends string`           | no       | The Event Name                                                                          | No                                                         |
| `EventDefinition.version`       | `TVersion extends number`        | no       | The Event Version, an integer ≥ 1                                                       | No                                                         |
| `EventDefinition.schema`        | `SchemaDefinition`               | no       | The Payload Schema                                                                      | No: already inert, and deep-frozen again                   |
| `EventDefinition.channel`       | `` `${TName}.v${TVersion}` ``    | no       | The Event Channel Name, derived                                                         | No                                                         |
| `EventHandlerStructure.handler` | `string`                         | no       | The Handler Name                                                                        | No: frozen by `defineEventHandler`                         |
| `EventHandlerStructure.channel` | `string`                         | no       | Copied from the Event Definition so a Compiler needs only this one value                | No                                                         |
| `Delivery.attempt`              | `number`                         | no       | The Attempt Number `invoke` will report                                                 | Per Delivery object: stages pass new objects, never mutate |
| `Delivery.invoke`               | `(d: Delivery) => Promise<void>` | no       | Calls the Subscription Handler once                                                     | Replaced only by constructing a new Delivery (Retry Stage) |
| `ProcessedRecordKey.messageId`  | `string`                         | no       | The Message Identity                                                                    | No                                                         |
| `ProcessedRecordKey.handler`    | `string`                         | no       | The Subscription Label, which the typed layer sets to the Handler Name                  | No                                                         |
| `StagedPublication.payload`     | `PayloadOf<E>`                   | no       | Validated at staging (22.5)                                                             | No: frozen at staging                                      |
| `DeliverySpanEnd.durationMs`    | `number`                         | no       | The difference between Instant Source readings at end and start                         | No                                                         |

**The Event Marker sits inside Message Metadata**, as `$event: { name: string; version: number }`. It is a serializable value, so criteria 5.4 and 5.7 hold for every Message the typed layer publishes.

### Migrations

None. The member creates no schema, table or persisted artefact. The memory idempotency store and the Outbox's Scope Buffers are per-instance and in memory. A durable Outbox store and a durable Idempotency Record Store are Drivers for a later spec (Assumption A2, Open Question 15).

## Error Handling

### Error hierarchy

```mermaid
graph TD
    EE["EventsError (abstract)<br/>code: STACKRA_EVENTS_*<br/>src/common"] --> PE["PubSubError (abstract)<br/>transport"]
    EE --> TE["TypedEventsError (abstract)<br/>typed layer"]
    PE --> ICN["InvalidChannelNameError<br/>STACKRA_EVENTS_INVALID_CHANNEL_NAME"]
    PE --> IP["InvalidPatternError<br/>STACKRA_EVENTS_INVALID_PATTERN"]
    PE --> ISH["InvalidSubscriptionHandlerError<br/>STACKRA_EVENTS_INVALID_HANDLER"]
    PE --> UM["UnserializableMessageError<br/>STACKRA_EVENTS_UNSERIALIZABLE_MESSAGE"]
    PE --> CPI["ClosedPubSubInstanceError<br/>STACKRA_EVENTS_CLOSED_INSTANCE"]
    PE --> DDE["DeliveryDepthExceededError<br/>STACKRA_EVENTS_DELIVERY_DEPTH_EXCEEDED"]
    PE --> IDC["InvalidDriverConfigError<br/>STACKRA_EVENTS_INVALID_DRIVER_CONFIG"]
    PE --> MIS["MissingIdentitySourceError<br/>STACKRA_EVENTS_NO_IDENTITY_SOURCE"]
    TE --> IEN["InvalidEventNameError<br/>STACKRA_EVENTS_INVALID_EVENT_NAME"]
    TE --> IEV["InvalidEventVersionError<br/>STACKRA_EVENTS_INVALID_EVENT_VERSION"]
    TE --> FVF["FunctionValuedEventFieldError<br/>STACKRA_EVENTS_FUNCTION_VALUED_FIELD"]
    TE --> IEP["InvalidEventPayloadError<br/>STACKRA_EVENTS_INVALID_PAYLOAD"]
    TE --> IHN["InvalidHandlerNameError<br/>STACKRA_EVENTS_INVALID_HANDLER_NAME"]
    TE --> DEH["DuplicateEventHandlerError<br/>STACKRA_EVENTS_DUPLICATE_HANDLER"]
    TE --> IAL["InvalidAttemptLimitError<br/>STACKRA_EVENTS_INVALID_ATTEMPT_LIMIT"]
    TE --> OSE["OutboxScopeEndedError<br/>STACKRA_EVENTS_OUTBOX_SCOPE_ENDED"]
    UK["UnknownKeyError · KEYED_UNKNOWN_KEY<br/>spec 013, not this package"]
    PL["PipelineError family · STACKRA_PIPELINE_*<br/>@stackra/pipeline, not this package"]
```

```typescript
/** The root of every Events Package rejection. `src/common/events.error.ts`. */
export abstract class EventsError extends Error {
  abstract readonly code: `STACKRA_EVENTS_${string}`;
  constructor(message: string) {
    super(message);
    this.name = this.constructor.name;
  }
}

/** Criterion 16.3 / 22.5: names the event, the version, and every violation path. */
export class InvalidEventPayloadError extends TypedEventsError {
  readonly code = "STACKRA_EVENTS_INVALID_PAYLOAD" as const;
  constructor(
    readonly eventName: string,
    readonly eventVersion: number,
    /** One path per Payload Violation, in `validate`'s order. */
    readonly paths: readonly (readonly (string | number)[])[],
  ) {
    super(
      `Payload for event "${eventName}" v${eventVersion} fails its schema at ${paths
        .map((p) => (p.length === 0 ? "<root>" : p.join(".")))
        .join(", ")}`,
    );
  }
}

/** Criterion 17.5: names the Handler Name, the channel, and both modules, in visit order. */
export class DuplicateEventHandlerError extends TypedEventsError {
  readonly code = "STACKRA_EVENTS_DUPLICATE_HANDLER" as const;
  constructor(
    readonly handler: string,
    readonly channel: string,
    readonly firstModule: string,
    readonly secondModule: string,
  ) {
    super(
      `Event handler "${handler}" for ${channel} is declared by both "${firstModule}" and "${secondModule}"`,
    );
  }
}
```

**No error message contains an Event Payload value.** `InvalidEventPayloadError` names **paths**, never the values at them. A payload can carry personal data, and a diagnostic is the most copied string in any system. This follows the same principle as criterion 12.4 applied to payloads, and it is asserted in Property 50's generator.

### Decisions

| Failure                                                                                    | Detected                                                        | Response                                                      | Caller sees                                                                                                                                         | Retryable                                                          |
| ------------------------------------------------------------------------------------------ | --------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Channel Name empty or only whitespace                                                      | `assertChannelName`, before any side effect                     | Throw                                                         | `InvalidChannelNameError` naming the operation (1.6)                                                                                                | No — a program defect                                              |
| Pattern empty or only whitespace                                                           | `assertPattern`, before any side effect                         | Throw                                                         | `InvalidPatternError` naming the operation (4.9)                                                                                                    | No                                                                 |
| Subscription Handler is not a function                                                     | `assertSubscriptionHandler`, before registration                | Throw                                                         | `InvalidSubscriptionHandlerError` naming the Channel Name (2.7)                                                                                     | No                                                                 |
| Message Payload has no Serializable Representation                                         | `assertSerializable`, before the envelope is composed           | Throw; nothing is published                                   | `UnserializableMessageError` naming the Channel Name and the offending path (5.6)                                                                   | No                                                                 |
| Message Metadata has no Serializable Representation                                        | `assertSerializable`, before the envelope is composed           | Throw; nothing is published                                   | `UnserializableMessageError` naming the Channel Name (5.7)                                                                                          | No                                                                 |
| Publish on a closed PubSub Instance                                                        | `assertOpen`, first step of `publish`                           | Throw; the Driver is not called                               | `ClosedPubSubInstanceError` naming the Key (6.4)                                                                                                    | No — the Instance does not reopen                                  |
| Register on a closed PubSub Instance                                                       | `assertOpen`, first step of `subscribe`                         | Throw; the Driver is not called                               | `ClosedPubSubInstanceError` naming the Key (6.5)                                                                                                    | No                                                                 |
| Subscription Release invoked twice                                                         | `Set.delete` returning `false`                                  | Nothing; the Subscription is already released                 | nothing — no error (2.4)                                                                                                                            | n/a                                                                |
| Subscription Release invoked after close                                                   | the record's collection is already cleared                      | Nothing                                                       | nothing — no error (6.8)                                                                                                                            | n/a                                                                |
| Delivery Pipeline rejects (handler raise, rejected promise, final retry, or a stage raise) | the `catch` around `pipeline.run` inside the `EnvelopeDelivery` | Absorb; report; continue the fan-out; keep the Subscription   | nothing at the publisher; the Delivery Failure Handler receives the identical error, Channel Name, Message Identity (3.1, 3.2, 3.3, 3.6, 3.8, 18.4) | Caller's choice, in the handler                                    |
| Delivery Failure Handler itself raises                                                     | the inner `try` inside the `EnvelopeDelivery`                   | Absorb; continue the fan-out                                  | nothing (3.7)                                                                                                                                       | No — a reporter that fails twice is silent                         |
| Driver rejects the Message                                                                 | `carrier.accept` rejecting                                      | Propagate unwrapped; return no acknowledgement                | the Driver's own error (1.7)                                                                                                                        | Caller's choice                                                    |
| Synchronous Delivery Depth has reached the limit                                           | `MemoryCarrier.accept`, before the fan-out                      | Reject the nested publication; the outer fan-out continues    | `DeliveryDepthExceededError` naming the Channel Name and the limit (8.8)                                                                            | No — the recursion is the defect                                   |
| `deliveryDepthLimit` not an integer greater than zero                                      | `assertMemoryConfig`, at Driver construction                    | Throw; Host construction fails                                | `InvalidDriverConfigError` naming the supplied value (8.10)                                                                                         | No                                                                 |
| `channelPrefix` not a string                                                               | `assertMemoryConfig`, at Driver construction                    | Throw; Host construction fails                                | `InvalidDriverConfigError` naming the Key (10.6)                                                                                                    | No                                                                 |
| `channelPrefix` records the Wildcard Token                                                 | `assertMemoryConfig`, at Driver construction                    | Throw; Host construction fails                                | `InvalidDriverConfigError` naming the Key — beyond 10.6, Open Question 11                                                                           | No                                                                 |
| `crypto.randomUUID` absent from the runtime                                                | `randomMessageIdentitySource` construction                      | Throw; no weaker identity is substituted                      | `MissingIdentitySourceError` naming the missing capability                                                                                          | No — a build/runtime decision                                      |
| Keyed Resolution Request names an unrecorded Key                                           | spec 013's Resolved Key Table lookup, at resolution             | Reject the request; produce no instance                       | spec 013's `UnknownKeyError` naming the Key, the Keyed Token and the Key List (7.10)                                                                | No — the Key is wrong                                              |
| A diagnostic would name a Driver Configuration                                             | `redactDriverConfig`, before the message is built               | Replace each `CredentialReference` with its `credential` name | the name only; no resolved credential value (12.4)                                                                                                  | n/a                                                                |
| Event Name empty, whitespace-only, empty segment, or `*` segment                           | `assertEventName`, at `defineEvent`                             | Throw at module evaluation                                    | `InvalidEventNameError` naming the supplied Event Name (15.3)                                                                                       | No: an author error                                                |
| Event Version not an integer > 0                                                           | `assertEventVersion`, at `defineEvent`                          | Throw at module evaluation                                    | `InvalidEventVersionError` naming the Event Name and the supplied Event Version (15.4)                                                              | No                                                                 |
| A declaration field is a function                                                          | `defineEvent`'s first loop                                      | Throw at module evaluation                                    | `FunctionValuedEventFieldError` naming the field (15.5)                                                                                             | No                                                                 |
| Event Payload fails the Payload Schema                                                     | `validate`, inside `Events.publish`, before `pubsub.publish`    | Throw; zero Messages; no identity drawn                       | `InvalidEventPayloadError` naming Event Name, Event Version, each violation path (16.3, 16.4)                                                       | No: the payload is wrong                                           |
| Two modules declare one channel/handler pair                                               | `collectEventHandlers`, at Host bootstrap                       | Throw; Host startup fails; nothing subscribed                 | `DuplicateEventHandlerError` naming the Handler Name and both modules (17.5)                                                                        | No                                                                 |
| A handler factory's dependency does not resolve                                            | `application.select(m).get(token)` in `startEventHandlers`      | Release already-registered Subscriptions; rethrow             | the container's own resolution error, unchanged                                                                                                     | No                                                                 |
| Attempt Limit outside 1…10 or not an integer                                               | `createRetryStage`                                              | Throw at composition                                          | `InvalidAttemptLimitError` naming the supplied value (19.4)                                                                                         | No                                                                 |
| Event Handler raises below the Attempt Limit                                               | the Retry Stage's `catch`                                       | Wait `backoff(n)`; invoke again with attempt `n + 1`          | nothing yet (19.1)                                                                                                                                  | Yes: that is the stage's purpose                                   |
| Event Handler raises at the Attempt Limit                                                  | the Retry Stage's `catch`                                       | Rethrow the final attempt's error                             | the Delivery Failure Handler receives that identical error (19.2, 18.4)                                                                             | No further retries                                                 |
| Idempotency Record Store `has` or `record` raises                                          | the Idempotency Stage                                           | Propagate; for `has`, the handler is not invoked              | the Delivery Failure Handler receives the store's error                                                                                             | Via the Retry Stage, only when that stage sits outside idempotency |
| Trace Recorder raises                                                                      | the Tracing Stage's two local `try`s                            | Absorb the recorder error only                                | nothing; the delivery's outcome is unchanged (21.3)                                                                                                 | n/a                                                                |
| Outbox publish after the scope ended                                                       | `scope.state()` check, first step                               | Throw; nothing staged                                         | `OutboxScopeEndedError` naming the Event Name (22.8)                                                                                                | No                                                                 |
| Outbox payload fails the schema                                                            | `assertPayload`, before staging                                 | Throw; nothing staged                                         | `InvalidEventPayloadError` (22.5)                                                                                                                   | No                                                                 |
| A committed Staged Publication fails to publish                                            | `settle`'s per-item `catch`                                     | Report; continue with the next                                | the Outbox Failure Handler receives the error and the Event Name (22.6, 22.7)                                                                       | The composition's choice; not retried here                         |
| Outbox Failure Handler raises                                                              | `settle`'s inner `try`                                          | Absorb; continue                                              | nothing                                                                                                                                             | No                                                                 |
| A Delivery Stage is not a stage                                                            | `createPipeline`, inside `createPubSub`                         | Throw at composition                                          | `@stackra/pipeline`'s `InvalidStageError`, unchanged                                                                                                | No                                                                 |

**Partial-failure ordering.** There is no distributed transaction here and nothing to reconcile
after the fact, so the ordering is chosen so that any prefix of the side effects is a state a
caller can describe.

- **`publish`**: every validation — open, Channel Name, payload, metadata — runs **before** the
  Message Identity is drawn and before the Instant Source is read, and all of it before
  `carrier.accept`. A rejection therefore consumes no Message Identity, produces no envelope, and
  reaches no Driver. The observable prefix of a failed publish is empty.
- **A fan-out**: the Delivery Snapshot is taken before the first invocation, so a fan-out that is
  interrupted mid-way has delivered to a **prefix of a fixed list** rather than to a prefix of a
  list that changed underneath it. Since no `EnvelopeDelivery` rejects, the only interruption is
  process termination.
- **`close`**: the Connection State is set to closed **first**, then the collections are cleared.
  A publish racing a close therefore fails at `assertOpen` rather than succeeding into a
  half-cleared collection. The reverse order is the reference's `disconnect()`, which cleared the
  map and left `isConnected()` returning `true` (defect 10).
- **Registration**: the record is added to its collection **after** the `EnvelopeDelivery` closure
  exists, so a Subscription is never registered without the function that would serve it.

- **`Events.publish`**: validation runs before `PubSub.publish`, so a rejected payload draws no Message Identity, reads no instant, and reaches no Driver. The observable prefix of a failed typed publish is empty (criterion 16.4).
- **Handler start**: Subscriptions are registered one at a time. A failure at entry k releases entries 1 … k − 1 before rethrowing, so a failed startup leaves zero Subscriptions.
- **Idempotency**: `record` runs only after the handler returns. A process that ends between the handler's success and `record` redelivers and re-runs the handler. The stage therefore gives **at-least-once** handling with deduplication, never at-most-once. That is the safe direction for a ledger-style consumer that also keys its own write on `messageId`, as the worked example in component 15 does.
- **Outbox settle**: the Scope Buffer is removed from the `WeakMap` **before** the first publication. A second `onEnd` call, or a `publish` against the same scope after it ended, therefore finds no buffer and cannot publish twice. The publications then run sequentially in recorded order. Any prefix that fails leaves the rest still to publish, and each failure is reported by Event Name.

## Correctness Properties

Properties 1–47 are spec 017's, unchanged in number. Properties 10, 27, 41 and 47 are reworded for the consolidated member. Properties 48–72 are Amendment 1's.

Property 1: Fan-out equals registration

For every Channel Name, every Message Payload, and every set of `n ≥ 0` Subscriptions registered
on that Channel Name against one PubSub Instance, publishing one Message on that Channel Name
invokes each of those `n` Subscription Handlers exactly once with a Message Envelope whose Message
Payload is reference-equal to the published Message Payload, invokes no other Subscription
Handler, and returns a Publish Acknowledgement — including when `n` is zero and when no Pattern
Subscription is registered on that PubSub Instance.
**Validates: Requirements 1.1, 1.2, 1.3, 4.6**

Property 2: A Publish Acknowledgement follows Driver acceptance and nothing else

For every Message published on an open PubSub Instance, the PubSub Surface returns a Publish
Acknowledgement if and only if the selected Driver's acceptance resolved, and the returned Publish
Acknowledgement records the Channel Name the Consumer Author supplied and the Message Identity of
the Message Envelope the Driver accepted — irrespective of how many Subscription Handlers ran and
of whether any of them raised.
**Validates: Requirements 1.4, 3.8**

Property 3: Publication order is invocation order where the Driver declares it

For every Driver whose Driver Traits record that it delivers Messages on one Channel in
publication order, every Channel Name, and every sequence of Messages published on that Channel
Name from outside a delivery, each Subscription Handler registered on that Channel Name is invoked
for those Messages in the order the Messages were published.
**Validates: Requirements 1.5**

Property 4: Channel Name validation is total across the surface

For every operation of the PubSub Surface that takes a Channel Name, and for every Channel Name
that is empty or consists only of whitespace after the removal of leading and trailing
whitespace, the operation raises `InvalidChannelNameError` naming that operation, and the selected
Driver is not called.
**Validates: Requirements 1.6**

Property 5: A Driver rejection reaches the publisher unacknowledged

For every Message whose publication the selected Driver rejects, the PubSub Surface propagates the
raised error to the publishing Consumer Author unwrapped and returns no Publish Acknowledgement.
**Validates: Requirements 1.7**

Property 6: One registration yields one Subscription Release

For every sequence of registrations of Subscription Handlers on one Channel Name of one open
PubSub Instance, each registration returns a Subscription Release distinct from every other
Subscription Release that sequence returned, and publishing one Message on that Channel Name
invokes a Subscription Handler once per registration — including when the same Subscription
Handler function was registered more than once.
**Validates: Requirements 2.1, 2.5**

Property 7: A Subscription Release ends exactly one Subscription

For every set of Subscriptions registered on one Channel Name or one Pattern of one PubSub
Instance, and for every subset of those Subscriptions whose Subscription Releases are invoked, a
Message published afterwards invokes the Subscription Handler of each Subscription outside that
subset exactly once, invokes the Subscription Handler of no Subscription inside that subset, and
the PubSub Instance reports each Subscription outside that subset as registered.
**Validates: Requirements 2.2, 2.3, 2.6, 4.8**

Property 8: A Subscription Release is idempotent and survives close

For every Subscription Release and every number of times greater than one it is invoked, the
second and every later invocation releases nothing further and raises no error — including when
the PubSub Instance's Connection State is closed at the time of the invocation.
**Validates: Requirements 2.4, 6.8**

Property 9: A Subscription Handler that is not a function is refused before registration

For every value that is not a function, a registration supplying that value as a Subscription
Handler raises `InvalidSubscriptionHandlerError` naming the Channel Name, and a Message published
afterwards on that Channel Name invokes no Subscription Handler attributable to that registration.
**Validates: Requirements 2.7**

Property 10: Every Subscription Handler failure reaches the Delivery Failure Handler

For every Subscription Handler that raises an error synchronously and for every Subscription
Handler whose returned promise rejects, the Delivery Failure Handler is invoked exactly once for
that delivery with the raised error or the rejection reason, the Channel Name recorded on that
Message Envelope, and that Message Envelope's Message Identity.
**Validates: Requirements 3.1, 3.6**

Property 11: A failing Subscription Handler changes no other delivery and no registration

For every set of Subscriptions registered on one Channel Name and every subset of them whose
Subscription Handlers raise, publishing one Message on that Channel Name invokes every Subscription
Handler in the set exactly once, leaves every Subscription in the set registered, and does so
equally when the Delivery Failure Handler itself raises for every failure it is given.
**Validates: Requirements 3.2, 3.3, 3.7**

Property 12: A returned promise is awaited before the Subscription is reported delivered

For every Subscription Handler that returns a promise, the delivery to that Subscription is
reported as complete no earlier than the instant that promise settles, so that for every sequence
of Subscriptions on one Channel Name whose Subscription Handlers return promises settling in an
arbitrary order, each Subscription Handler is invoked only after the preceding Subscription
Handler's promise has settled.
**Validates: Requirements 3.5**

Property 13: Pattern matching is segment-wise and arity-exact

For every Pattern and every Channel Name, the Pattern matches the Channel Name if and only if the
Pattern's segment count equals the Channel Name's segment count and, at every position, the
Pattern's segment is the Wildcard Token or is equal to the Channel Name's segment at that position
— so a Pattern whose every segment is a literal matches exactly the Channel Name equal to it, and
a Pattern recording a Wildcard Segment matches no Channel Name of a different segment count.
**Validates: Requirements 4.1, 4.2, 4.3**

Property 14: The Message Envelope records the Channel the Message was published on

For every Message published on a Channel Name and every Subscription Handler the PubSub Surface
invokes for that Message — whether that Subscription Handler belongs to a Subscription or to a
Pattern Subscription — the Message Envelope it receives records that Channel Name, and records it
without any Channel Prefix.
**Validates: Requirements 4.4**

Property 15: Registering a Subscription changes no existing Subscription's delivery

For every PubSub Instance, every set of existing Subscriptions and Pattern Subscriptions, and
every further registration, the set of Subscription Handlers invoked for a Message published after
that registration equals the set invoked before it, plus the newly registered Subscription Handler
where the Message matches it.
**Validates: Requirements 4.5**

Property 16: A Message matching a Subscription and a Pattern Subscription reaches each once

For every Channel Name matched by both one Subscription and one Pattern Subscription of one
PubSub Instance, publishing one Message on that Channel Name invokes each of those two
Subscription Handlers exactly once.
**Validates: Requirements 4.7**

Property 17: A Pattern that is empty or only whitespace is refused

For every Pattern that is empty or consists only of whitespace after the removal of leading and
trailing whitespace, registering a Pattern Subscription with that Pattern raises
`InvalidPatternError` naming that operation, and the selected Driver is not called.
**Validates: Requirements 4.9**

Property 18: The Message Envelope is composed of exactly the recorded fields

For every Message published, the Message Envelope delivered to every Subscription Handler records
the Channel Name, the Message Payload, the Publish Instant and the Message Identity; records the
Message Metadata exactly when the Consumer Author supplied Message Metadata, equal to what was
supplied; and records no further field.
**Validates: Requirements 5.1, 5.5**

Property 19: The Publish Instant is the Instant Source's instant, read without waiting

For every instant an injected Instant Source reports and every Message published while it reports
that instant, the Message Envelope's Publish Instant and the Publish Acknowledgement's acceptance
instant both equal that instant, and the publication completes without the publishing code
suspending on a timer or a real-time delay.
**Validates: Requirements 5.2, 14.3**

Property 20: A Message Identity is unique per Message and shared across that Message's deliveries

For every sequence of Messages published on one PubSub Instance, the Message Identities recorded
on those Messages' Message Envelopes are pairwise unequal; and for every single Message delivered
to two or more Subscription Handlers, every one of those Subscription Handlers receives a Message
Envelope recording the same Message Identity.
**Validates: Requirements 5.3, 5.8**

Property 21: The Message Envelope holds only values with a Serializable Representation

For every Message Envelope the PubSub Surface composes, every value the Message Envelope records
is a string, a number, a boolean, null, an array of such values, or a plain object whose every
property value is such a value — so that the Message Envelope round-trips through a serialisation
and a deserialisation to a value deeply equal to itself.
**Validates: Requirements 5.4**

Property 22: An unserialisable Message Payload or Message Metadata is refused before publication

For every value with no Serializable Representation, publishing that value as a Message Payload or
supplying it as Message Metadata raises `UnserializableMessageError` naming the Channel Name, and
the selected Driver is not called, no Message Identity is consumed and no Message Envelope is
composed.
**Validates: Requirements 5.6, 5.7**

Property 23: Connection State agrees with what the PubSub Instance accepts

For every PubSub Instance and every instant in its lifetime, the PubSub Surface reports a
Connection State for that PubSub Instance; that Connection State is closed exactly when the
PubSub Instance has been closed at least once; and while it is closed every publication and every
registration raises `ClosedPubSubInstanceError` naming that PubSub Instance's Key.
**Validates: Requirements 6.1, 6.3, 6.4, 6.5**

Property 24: Closing, and releasing the last Subscription, release the storage they occupied

For every PubSub Instance selecting the Memory Driver and every set of Subscriptions registered on
it, closing that PubSub Instance releases every one of those Subscriptions and leaves the Memory
Driver holding no record for any Channel Name; and releasing the last Subscription registered on
one Channel Name leaves the Memory Driver holding no record for that Channel Name while leaving
every other Channel Name's records intact.
**Validates: Requirements 6.2, 8.4, 8.5**

Property 25: Closing is idempotent

For every PubSub Instance and every number of times greater than one that it is closed, the second
and every later close releases nothing further, leaves the Connection State closed, and raises no
error.
**Validates: Requirements 6.7**

Property 26: Host disposal closes every PubSub Instance the composition resolved

For every composition and every set of PubSub Instances that composition resolved, the disposal of
that composition leaves each of those PubSub Instances reporting a Connection State of closed.
**Validates: Requirements 6.6**

Property 27: The root entry point binds nothing

For every symbol the PubSub Package's root entry point (the Events Package's `./transport`) or the Events Package's `"."` entry point publishes, that symbol is a type, a Token,
an error class, an inert factory or a validation function, and none of them is a Provider
Definition that registers an implementation of the PubSub Port Type.
**Validates: Requirements 7.8**

Property 28: A contributed Key Entry selects that Key's Driver

For every Key Entry a second module contributes for the PubSub Package's Keyed Token, a Keyed
Resolution Request naming that Key resolves to an instance produced by that Key Entry's Driver
with that Key Entry's Driver Configuration, and a Keyed Resolution Request naming any other Key
resolves as it did before the contribution.
**Validates: Requirements 7.9**

Property 29: A Key the composition does not record is a failure naming the Key and the Keys

For every Key string a composition records no Key Entry for, a Keyed Resolution Request naming
that Key produces no PubSub Instance and reports a failure naming that Key and the Keys the
composition records — never an instance of any Driver, and in particular never the Default Key's
Driver.
**Validates: Requirements 7.10**

Property 30: The published vocabulary names the Driver set `drivers`

For every symbol the PubSub Package publishes and every directory of the PubSub Package that holds
its Drivers, no name denotes the set the Key Table selects among with a word other than `drivers`
— in particular with none of `store`, `connector`, `reporter`, `backend` or `destination` — and the
PubSub Port Type's own name records none of those words nor the word `driver`.
**Validates: Requirements 7.11**

Property 31: The Memory Driver delivers within the publishing process and nowhere else

For every Message published through the Memory Driver, every Subscription registered on that
Channel in the publishing process receives that Message, and the Memory Driver performs no
operation that could deliver that Message to a process other than the publishing process.
**Validates: Requirements 8.1**

Property 32: Every shipped Driver records a Driver Reach

For every Driver the PubSub Package ships, that Driver's Driver Traits record a Driver Reach drawn
from the declared Driver Reach set, and that Driver Reach is readable through the PubSub Surface
the Driver produces.
**Validates: Requirements 8.2**

Property 33: Two PubSub Instances over one Driver share no Subscription

For every pair of PubSub Instances resolved under two Keys naming one Driver — whether the two
Key Entries record no Channel Prefix or record two different Channel Prefixes — and for every
Channel Name, publishing a Message on one of the two PubSub Instances invokes no Subscription
Handler registered on the other.
**Validates: Requirements 8.6, 10.4**

Property 34: Nested delivery is bounded by the Delivery Depth Limit

For every Delivery Depth Limit `d` greater than zero and every chain of Subscription Handlers each
of which publishes a further Message before yielding control, the Memory Driver performs at most
`d` such deliveries and rejects the next publication with `DeliveryDepthExceededError` naming the
Channel Name and `d`; and the fan-out that was under way when the rejection occurred continues to
its remaining Subscription Handlers.
**Validates: Requirements 8.8**

Property 35: A Driver Configuration outside its admitted domain is refused at construction

For every value that is not an integer greater than zero supplied as a Delivery Depth Limit, and
for every value that is not a string supplied as a Channel Prefix, Driver construction raises
`InvalidDriverConfigError` naming the supplied value or the Key, and produces no PubSub Instance.
**Validates: Requirements 8.10, 10.6**

Property 36: The Null Driver accepts everything and delivers nothing

For every Channel Name, every Pattern, every Message Payload and every Subscription Handler, a
publication through the Null Driver returns a Publish Acknowledgement and invokes no Subscription
Handler; a registration and a Pattern registration each return a Subscription Release whose
invocation raises no error; and while the Null Driver has not been closed it reports a Connection
State of open.
**Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5**

Property 37: The Channel Prefix is applied to routing only, and preserves segment arity

For every Channel Prefix, every Channel Name and every Pattern, the selected Driver receives that
Channel Name and that Pattern each with the Channel Prefix prepended; every Message Envelope
records the Channel Name without the Channel Prefix; and the difference between the segment count
of the prefixed Pattern and that of the prefixed Channel Name equals the difference between the
segment count of the unprefixed Pattern and that of the unprefixed Channel Name, so that a Pattern
matches a Channel Name after prefixing exactly when it matches before.
**Validates: Requirements 10.1, 10.2, 10.3**

Property 38: A Channel Descriptor records a Channel Name and its Message Payload type

For every Channel Name and every Message Payload type, the Channel Descriptor the PubSub Package
produces from that Channel Name records that Channel Name at run time and that Message Payload
type at the type level, and the Channel Name it records is equal to the Channel Name supplied.
**Validates: Requirements 11.1**

Property 39: A Channel Descriptor is inert and has a Serializable Representation

For every Channel Descriptor, every value it records is a string, a number, a boolean, null, an
array of such values or a plain object of such values; it records no function, no Provider
Definition and no Driver; and it round-trips through a serialisation and a deserialisation to a
value deeply equal to itself.
**Validates: Requirements 11.2**

Property 40: One Channel Descriptor is the whole agreement between two members

For every Channel Descriptor referenced by two modules that import neither each other nor each
other's Drivers, and for every Message one of those modules publishes through that Channel
Descriptor against one PubSub Instance, the Subscription the other module registered through that
same Channel Descriptor against that same PubSub Instance receives that Message.
**Validates: Requirements 11.5**

Property 41: The published surface registers no Listener for an Event Definition

For every operation the PubSub Package publishes, that operation places a Message on a Channel,
registers a Subscription on a Channel, registers a Pattern Subscription, releases a Subscription,
reports a Connection State, or closes a PubSub Instance — and no published operation registers a
Listener for an Event Definition, and no published signature names an Event Definition, an Event Handler or a Listener type. (An Event Definition is structurally assignable to a Channel Descriptor, because the typed layer is built on the transport. That is the intended layering, and it registers no Listener.)
**Validates: Requirements 11.7**

Property 42: A Driver Configuration is the only inlet for a broker connection value

For every Driver and every broker connection value that Driver requires, that value reaches the
Driver from that Driver's Driver Configuration; and for every Credential Reference a Driver
Configuration records, the credential value is obtained by resolving that Credential Reference
through an injected dependency the composition supplies — so no module of the PubSub Package reads
a process environment, a file or any other ambient source for a connection value or a credential
value.
**Validates: Requirements 12.1, 12.2, 12.3**

Property 43: No diagnostic carries a resolved credential value

For every Driver Configuration and every diagnostic the PubSub Package produces that names that
Driver Configuration, the diagnostic records the name of each Credential Reference the Driver
Configuration holds and records no resolved credential value — so the diagnostic's text contains
no string returned by the injected credential resolution.
**Validates: Requirements 12.4**

Property 44: Every dependency version is a catalog reference

For every dependency the PubSub Package's manifest records, that dependency's version is a
workspace protocol reference or a catalog reference, and no dependency records a literal version
range.
**Validates: Requirements 13.7**

Property 45: No module records a product, brand, project or business Channel Name literal

For every module of the PubSub Package, that module records no product name, no brand name, no
project identifier and no Channel Name naming a business event — so every Channel Name and every
Pattern that appears in a non-test module of the PubSub Package is a parameter, never a literal.
**Validates: Requirements 13.8**

Property 46: The testing double satisfies the PubSub Port Type

For every operation of the PubSub Port Type, the testing double the PubSub Package publishes
declares that operation with the Port Type's parameter types and return type, and its behaviour
satisfies every property above that constrains the PubSub Surface for the Driver it stands in for.
**Validates: Requirements 14.7**

Property 47: Every identifier an entry point exports resolves

For every entry point the Events Package declares (`.`, `./transport`, `./transport/memory`, `./transport/null`, `./transport/keyed`, `./testing`) and every identifier that entry point exports,
the Type Checker resolves that identifier to a declaration within the PubSub Package or within a
package the Events Package's manifest records as a dependency.
**Validates: Requirements 14.8**

Property 48: An Event Definition records exactly its declaration and survives serialization

For every valid Event Name, every Event Version from 1 to 10⁶, and every Payload Schema produced by `defineSchema`, `defineEvent` returns a value whose `name`, `version` and `schema` equal the supplied ones, whose own run-time keys are exactly `kind`, `name`, `version`, `schema` and `channel`, and for which `JSON.parse(JSON.stringify(definition))` is deeply equal to the definition.
**Validates: Requirements 15.1, 15.2**

Property 49: A malformed event declaration is refused, naming what was wrong

For every Event Name drawn from the blank grammar, the empty-segment grammar (`"a..b"`, `".a"`, `"a."`) and the wildcard-segment grammar, `defineEvent` raises `InvalidEventNameError` naming that string. For every Event Version that is zero, negative, non-integer, `NaN`, infinite or not a number, it raises `InvalidEventVersionError` naming the Event Name and that value. For every declaration in which any one field is replaced by a function, it raises `FunctionValuedEventFieldError` naming that field. In each case no Event Definition is returned.
**Validates: Requirements 15.3, 15.4, 15.5**

Property 50: A payload that fails its Payload Schema produces zero Messages and a diagnostic naming every violation path

For every Event Definition and every candidate payload that `validate(definition.schema, payload)` rejects, `Events.publish` raises `InvalidEventPayloadError` whose `eventName` and `eventVersion` equal the definition's and whose `paths` equal the rejected report's violation paths in order. An instrumented `MessageCarrier` records zero `accept` calls, the Message Identity Source has not advanced, and the error message contains none of the payload's leaf values.
**Validates: Requirements 16.1, 16.3, 16.4**

Property 51: A payload that satisfies its Payload Schema produces exactly one Message on the Event Channel Name

For every Event Definition and every payload that `validate` accepts, `Events.publish` causes exactly one `accept` call, whose routing channel is the definition's `channel` (plus any Channel Prefix), whose envelope `payload` is that payload, and whose envelope `metadata.$event` equals `{ name, version }`. It returns the Publish Acknowledgement that `PubSub.publish` returned.
**Validates: Requirements 16.2**

Property 52: The Event Channel Name is an injective function of the Event Name and Event Version alone

For every pair of valid (Event Name, Event Version) declarations, the two derived Event Channel Names are equal exactly when both the names and the versions are equal. For every declaration, removing the last segment of the channel yields the Event Name and parsing that segment's digits after `v` yields the Event Version. Two declarations with equal name and version and different Payload Schemas derive the same channel.
**Validates: Requirements 24.1, 24.2**

Property 53: An Event Handler Declaration's structure is inert and names its event and handler

For every Event Definition and every non-blank Handler Name, `defineEventHandler` returns a declaration whose `structure` has the own keys `event`, `version`, `channel` and `handler`, equal respectively to the definition's name, version and channel and to the Handler Name. That structure round-trips through `JSON.stringify` and `JSON.parse` unchanged. The declaration's `providers` are one value provider under the Handler Record Token and one factory provider under the Handler Token, whose injection list equals the declared `inject`.
**Validates: Requirements 17.1, 24.3**

Property 54: Starting a Handler Table registers one Subscription per entry, and disposal releases all of them

For every Handler Table of n ≥ 0 entries collected from a fixture module graph, `startEventHandlers` registers exactly n Subscriptions, one on each entry's `channel` and labelled with that entry's Handler Name. After the Host disposes the composition, publishing on each of those channels invokes no Event Handler from that table. The same holds when the k-th factory fails to resolve: zero Subscriptions remain registered.
**Validates: Requirements 17.2, 17.6**

Property 55: A handler factory receives the dependencies of its own module

For every fixture composition in which two modules each bind a different value under one token and each declare an Event Handler injecting that token, each Event Handler observes the value its own contributing module binds and never the other module's value.
**Validates: Requirements 17.3**

Property 56: Each declared Event Handler is invoked once per Message with that Message's typed Event Delivery

For every Event Definition, every set of k ≥ 1 Event Handlers declared for it across modules, and every accepted payload published through `Events.publish` over the Memory Driver, each of the k handlers is invoked exactly once. Its Event Delivery's `payload` is reference-equal to the published payload, its `event` equals `{ name, version }`, its `messageId` equals the Publish Acknowledgement's, and its `attempt` is 1 when no Retry Stage is present.
**Validates: Requirements 17.4**

Property 57: One channel/handler pair declared by two modules is refused, naming both

For every module graph in which two distinct modules contribute Event Handler Declarations with an equal `channel` and an equal `handler`, `collectEventHandlers` raises `DuplicateEventHandlerError` naming that Handler Name and both module names in visit order. For every graph in which the equal pair is contributed twice by one module, or pairs differ in channel or handler, it returns a table with one entry per distinct pair.
**Validates: Requirements 17.5**

Property 58: Every delivery runs through the Delivery Pipeline once, and the empty Pipeline is the identity

For every list of 0–5 recording Delivery Stages supplied to `createPubSub`, and every Message delivered to every Subscription, each stage observes exactly one Run per (Message, Subscription) pair, in the declared order. With zero stages, each Subscription Handler receives an envelope reference-equal to the one the carrier delivered, together with `attempt = 1`.
**Validates: Requirements 18.1, 18.2**

Property 59: The Delivery Pipeline is composed once per PubSub Instance

For every PubSub Instance and every number m ≥ 0 of deliveries it performs, `createPipeline` is called exactly once for that instance, at `createPubSub`, and every delivery's Run uses that one Pipeline object.
**Validates: Requirements 18.3**

Property 60: A rejected delivery reaches the Delivery Failure Handler as the identical object

For every thrown value v, including non-`Error` values, `undefined` and frozen objects, raised by a Subscription Handler, by a Subscription Handler's rejected promise, by the final attempt under a Retry Stage, or by any Delivery Stage, the Delivery Failure Handler is invoked exactly once for that delivery with a first argument that is `Object.is`-equal to v, together with the envelope's Channel Name and Message Identity.
**Validates: Requirements 18.4**

Property 61: The Retry Stage makes exactly min(f + 1, L) attempts and surfaces the last attempt's error

For every Attempt Limit L in 1…10 and every handler that raises distinct errors e₁ … e_f on its first f attempts and then succeeds, the handler is invoked exactly min(f + 1, L) times with Attempt Numbers 1, 2, …, in order. When f < L, the delivery succeeds and the Delivery Failure Handler is not invoked. When f ≥ L, the delivery rejects with e_L by identity. The Delay Source receives exactly min(f, L − 1) waits.
**Validates: Requirements 19.1, 19.2, 19.3**

Property 62: An Attempt Limit outside 1 to the Maximum Attempt Limit is refused

For every value that is not an integer in 1…`MAX_ATTEMPT_LIMIT` (0, 11, negatives, fractions, `NaN`, infinities, strings), `createRetryStage` raises `InvalidAttemptLimitError` naming that value. For every integer in range, it returns a stage.
**Validates: Requirements 19.4**

Property 63: With the Idempotency Stage, a handler completes at most once per Message Identity and Handler Name

For every sequence of deliveries, including redeliveries of equal Message Identities to one or more labelled Subscriptions and handlers that raise on a random subset of attempts, the number of successful handler completions per (Message Identity, Handler Name) is at most one. A delivery whose pair already has a Processed Record invokes the handler zero times. A pair gains a Processed Record exactly when a handler for it has returned without raising. A raising handler leaves the pair without a record, so a later redelivery invokes the handler again.
**Validates: Requirements 20.1, 20.2, 20.3**

Property 64: The Tracing Stage reports one start and one end per delivery and changes no outcome

For every delivery through a Tracing Stage, the Trace Recorder receives exactly one `start` naming the Event Marker's name and version (or the Channel Name and `null`), the Subscription Label and the Message Identity. It then receives exactly one `end` whose `outcome` matches the delivery's and whose `durationMs` equals the Instant Source's advance across the delivery. For every recorder whose `start`, `end`, or both raise, the delivery settles with the same outcome and the same error object as it does with no Tracing Stage.
**Validates: Requirements 21.1, 21.2, 21.3**

Property 65: The Outbox publishes a scope's Staged Publications exactly when that scope commits, in recorded order

For every Transaction Scope, every sequence of s ≥ 0 valid Outbox publications made while it is open, and either outcome, zero Messages are accepted before the scope ends. If it commits, exactly s Messages are accepted, in the recorded order. If it rolls back, zero Messages are accepted, then and afterwards.
**Validates: Requirements 22.1, 22.2, 22.3**

Property 66: Transaction Scopes are independent

For every set of 2–5 concurrently open Transaction Scopes, every interleaving of Outbox publications across them, and every assignment of commit or rollback with every ending order, the Messages accepted are exactly the committed scopes' Staged Publications. Each scope's publications appear in that scope's recorded order, and a rolled-back scope removes none of another scope's.
**Validates: Requirements 22.4**

Property 67: The Outbox validates at staging

For every Event Definition and every payload `validate` rejects, `Outbox.publish` raises `InvalidEventPayloadError` naming each violation path, and the scope's Scope Buffer length is unchanged. If that scope later commits, the rejected payload is never published.
**Validates: Requirements 22.5**

Property 68: A post-commit publication failure is reported and does not stop the rest

For every committed scope with s Staged Publications and every subset F of them whose publication raises (by a fixture carrier), the Outbox Failure Handler is invoked exactly |F| times, each with the raised error by identity and that publication's Event Name. The s − |F| others are accepted in recorded order. An Outbox Failure Handler that itself raises changes neither count.
**Validates: Requirements 22.6, 22.7**

Property 69: The Outbox refuses a scope that is not open

For every Transaction Scope whose `state()` is `"committed"` or `"rolled-back"`, `Outbox.publish` raises `OutboxScopeEndedError` naming the Event Name, and no Message is accepted, then or later.
**Validates: Requirements 22.8**

Property 70: Over the Memory Driver, typed delivery is in-process and settles before the acknowledgement

For every Event Definition, every set of declared Event Handlers whose returned promises settle in any order under deferred control, and every Retry Stage configuration, the Publish Acknowledgement from `Events.publish` over the Memory Driver resolves only after every handler's final attempt has settled. Every handler runs in the test's own process. The Memory Driver's `traits.reach` is `"publishing-process"`.
**Validates: Requirements 23.1, 23.2**

Property 71: No module of the Events Package imports Encore

For every non-test module under `packages/os/events/src/`, no import specifier equals `encore.dev` or begins with `encore.dev/` or `~encore/`, and `package.json` declares no Encore dependency.
**Validates: Requirements 24.4**

Property 72: The transport imports nothing from the typed layer

For every module reachable through static imports from `src/transport.ts`, `src/transport-memory.ts`, `src/transport-null.ts` and `src/transport-keyed.ts`, the module's path lies under `src/transport/` or `src/common/`, or is an external package.
**Validates: Requirements 11.8, 25.2**

### Requirement coverage

| Requirement | Criterion | Classification | Covered by                                                  |
| ----------- | --------- | -------------- | ----------------------------------------------------------- |
| 1           | 1.1       | Universal      | Property 1                                                  |
| 1           | 1.2       | Universal      | Property 1                                                  |
| 1           | 1.3       | Universal      | Property 1                                                  |
| 1           | 1.4       | Universal      | Property 2                                                  |
| 1           | 1.5       | Universal      | Property 3                                                  |
| 1           | 1.6       | Universal      | Property 4                                                  |
| 1           | 1.7       | Universal      | Property 5                                                  |
| 2           | 2.1       | Universal      | Property 6                                                  |
| 2           | 2.2       | Universal      | Property 7                                                  |
| 2           | 2.3       | Universal      | Property 7                                                  |
| 2           | 2.4       | Universal      | Property 8                                                  |
| 2           | 2.5       | Universal      | Property 6                                                  |
| 2           | 2.6       | Universal      | Property 7                                                  |
| 2           | 2.7       | Universal      | Property 9                                                  |
| 3           | 3.1       | Universal      | Property 10                                                 |
| 3           | 3.2       | Universal      | Property 11                                                 |
| 3           | 3.3       | Universal      | Property 11                                                 |
| 3           | 3.4       | Example        | Testing Strategy, case `default-failure-handler`            |
| 3           | 3.5       | Universal      | Property 12                                                 |
| 3           | 3.6       | Universal      | Property 10                                                 |
| 3           | 3.7       | Universal      | Property 11                                                 |
| 3           | 3.8       | Universal      | Property 2                                                  |
| 4           | 4.1       | Universal      | Property 13                                                 |
| 4           | 4.2       | Universal      | Property 13                                                 |
| 4           | 4.3       | Universal      | Property 13                                                 |
| 4           | 4.4       | Universal      | Property 14                                                 |
| 4           | 4.5       | Universal      | Property 15                                                 |
| 4           | 4.6       | Universal      | Property 1                                                  |
| 4           | 4.7       | Universal      | Property 16                                                 |
| 4           | 4.8       | Universal      | Property 7                                                  |
| 4           | 4.9       | Universal      | Property 17                                                 |
| 5           | 5.1       | Universal      | Property 18                                                 |
| 5           | 5.2       | Universal      | Property 19                                                 |
| 5           | 5.3       | Universal      | Property 20                                                 |
| 5           | 5.4       | Universal      | Property 21                                                 |
| 5           | 5.5       | Universal      | Property 18                                                 |
| 5           | 5.6       | Universal      | Property 22                                                 |
| 5           | 5.7       | Universal      | Property 22                                                 |
| 5           | 5.8       | Universal      | Property 20                                                 |
| 6           | 6.1       | Universal      | Property 23                                                 |
| 6           | 6.2       | Universal      | Property 24                                                 |
| 6           | 6.3       | Universal      | Property 23                                                 |
| 6           | 6.4       | Universal      | Property 23                                                 |
| 6           | 6.5       | Universal      | Property 23                                                 |
| 6           | 6.6       | Universal      | Property 26                                                 |
| 6           | 6.7       | Universal      | Property 25                                                 |
| 6           | 6.8       | Universal      | Property 8                                                  |
| 7           | 7.1       | Example        | Testing Strategy, case `one-keyed-definition`               |
| 7           | 7.2       | Example        | Testing Strategy, case `key-table-holds-both-drivers`       |
| 7           | 7.3       | Example        | Testing Strategy, case `port-declared-in-member`            |
| 7           | 7.4       | Example        | Testing Strategy, case `port-named-for-capability`          |
| 7           | 7.5       | Example        | Testing Strategy, case `memory-is-default-key`              |
| 7           | 7.6       | Example        | Testing Strategy, case `drivers-directory`                  |
| 7           | 7.7       | Example        | Testing Strategy, case `root-publishes-surface`             |
| 7           | 7.8       | Universal      | Property 27                                                 |
| 7           | 7.9       | Universal      | Property 28                                                 |
| 7           | 7.10      | Universal      | Property 29                                                 |
| 7           | 7.11      | Universal      | Property 30                                                 |
| 8           | 8.1       | Universal      | Property 31                                                 |
| 8           | 8.2       | Universal      | Property 32                                                 |
| 8           | 8.3       | Example        | Testing Strategy, case `memory-reach-is-publishing-process` |
| 8           | 8.4       | Universal      | Property 24                                                 |
| 8           | 8.5       | Universal      | Property 24                                                 |
| 8           | 8.6       | Universal      | Property 33                                                 |
| 8           | 8.7       | Example        | Testing Strategy, case `depth-limit-from-config`            |
| 8           | 8.8       | Universal      | Property 34                                                 |
| 8           | 8.9       | Example        | Testing Strategy, case `default-depth-limit-is-8`           |
| 8           | 8.10      | Universal      | Property 35                                                 |
| 9           | 9.1       | Universal      | Property 36                                                 |
| 9           | 9.2       | Universal      | Property 36                                                 |
| 9           | 9.3       | Universal      | Property 36                                                 |
| 9           | 9.4       | Universal      | Property 36                                                 |
| 9           | 9.5       | Universal      | Property 36                                                 |
| 9           | 9.6       | Example        | Testing Strategy, case `null-reach-is-no-process`           |
| 10          | 10.1      | Universal      | Property 37                                                 |
| 10          | 10.2      | Universal      | Property 37                                                 |
| 10          | 10.3      | Universal      | Property 37                                                 |
| 10          | 10.4      | Universal      | Property 33                                                 |
| 10          | 10.5      | Example        | Testing Strategy, case `prefix-from-driver-config`          |
| 10          | 10.6      | Universal      | Property 35                                                 |
| 11          | 11.1      | Universal      | Property 38                                                 |
| 11          | 11.2      | Universal      | Property 39                                                 |
| 11          | 11.3      | Example        | Testing Strategy, case `wrong-payload-type-rejected`        |
| 11          | 11.4      | Example        | Testing Strategy, case `handler-envelope-payload-type`      |
| 11          | 11.5      | Universal      | Property 40                                                 |
| 11          | 11.6      | Example        | Testing Strategy, case `surface-operations`                 |
| 11          | 11.7      | Universal      | Property 41                                                 |
| 11          | 11.8      | Universal      | Property 72                                                 |
| 12          | 12.1      | Universal      | Property 42                                                 |
| 12          | 12.2      | Universal      | Property 42                                                 |
| 12          | 12.3      | Universal      | Property 42                                                 |
| 12          | 12.4      | Universal      | Property 43                                                 |
| 12          | 12.5      | Example        | Testing Strategy, case `memory-needs-no-credential`         |
| 12          | 12.6      | Example        | Testing Strategy, case `null-needs-no-credential`           |
| 13          | 13.1      | Example        | Testing Strategy, case `task-names`                         |
| 13          | 13.2      | Example        | Testing Strategy, case `catalog-references`                 |
| 13          | 13.3      | Example        | Testing Strategy, case `archetype-declared`                 |
| 13          | 13.4      | Example        | Testing Strategy, case `tier-tag`                           |
| 13          | 13.5      | Example        | Testing Strategy, case `root-entry-point`                   |
| 13          | 13.6      | Example        | Testing Strategy, case `agents-records-drivers`             |
| 13          | 13.7      | Universal      | Property 44                                                 |
| 13          | 13.8      | Universal      | Property 45                                                 |
| 14          | 14.1      | Example        | Testing Strategy, case `verify-green`                       |
| 14          | 14.2      | Example        | Testing Strategy, case `instant-source-is-injected`         |
| 14          | 14.3      | Universal      | Property 19                                                 |
| 14          | 14.4      | Example        | Testing Strategy, case `no-external-dependency`             |
| 14          | 14.5      | Example        | Testing Strategy, case `no-process-but-the-runner`          |
| 14          | 14.6      | Example        | Testing Strategy, case `type-level-assertion-published`     |
| 14          | 14.7      | Universal      | Property 46                                                 |
| 14          | 14.8      | Universal      | Property 47                                                 |
| 15          | 15.1      | Universal      | Property 48                                                 |
| 15          | 15.2      | Universal      | Property 48                                                 |
| 15          | 15.3      | Universal      | Property 49                                                 |
| 15          | 15.4      | Universal      | Property 49                                                 |
| 15          | 15.5      | Universal      | Property 49                                                 |
| 16          | 16.1      | Universal      | Property 50                                                 |
| 16          | 16.2      | Universal      | Property 51                                                 |
| 16          | 16.3      | Universal      | Property 50                                                 |
| 16          | 16.4      | Universal      | Property 50                                                 |
| 16          | 16.5      | Example        | Testing Strategy, case `event-payload-type-mismatch`        |
| 17          | 17.1      | Universal      | Property 53                                                 |
| 17          | 17.2      | Universal      | Property 54                                                 |
| 17          | 17.3      | Universal      | Property 55                                                 |
| 17          | 17.4      | Universal      | Property 56                                                 |
| 17          | 17.5      | Universal      | Property 57                                                 |
| 17          | 17.6      | Universal      | Property 54                                                 |
| 18          | 18.1      | Universal      | Property 58                                                 |
| 18          | 18.2      | Universal      | Property 58                                                 |
| 18          | 18.3      | Universal      | Property 59                                                 |
| 18          | 18.4      | Universal      | Property 60                                                 |
| 19          | 19.1      | Universal      | Property 61                                                 |
| 19          | 19.2      | Universal      | Property 61                                                 |
| 19          | 19.3      | Universal      | Property 61                                                 |
| 19          | 19.4      | Universal      | Property 62                                                 |
| 20          | 20.1      | Universal      | Property 63                                                 |
| 20          | 20.2      | Universal      | Property 63                                                 |
| 20          | 20.3      | Universal      | Property 63                                                 |
| 21          | 21.1      | Universal      | Property 64                                                 |
| 21          | 21.2      | Universal      | Property 64                                                 |
| 21          | 21.3      | Universal      | Property 64                                                 |
| 22          | 22.1      | Universal      | Property 65                                                 |
| 22          | 22.2      | Universal      | Property 65                                                 |
| 22          | 22.3      | Universal      | Property 65                                                 |
| 22          | 22.4      | Universal      | Property 66                                                 |
| 22          | 22.5      | Universal      | Property 67                                                 |
| 22          | 22.6      | Universal      | Property 68                                                 |
| 22          | 22.7      | Universal      | Property 68                                                 |
| 22          | 22.8      | Universal      | Property 69                                                 |
| 23          | 23.1      | Universal      | Property 70                                                 |
| 23          | 23.2      | Universal      | Property 70                                                 |
| 24          | 24.1      | Universal      | Property 52                                                 |
| 24          | 24.2      | Universal      | Property 52                                                 |
| 24          | 24.3      | Universal      | Property 53                                                 |
| 24          | 24.4      | Universal      | Property 71                                                 |
| 25          | 25.1      | Example        | Testing Strategy, case `entry-points`                       |
| 25          | 25.2      | Universal      | Property 72                                                 |
| 25          | 25.3      | Example        | Testing Strategy, case `handler-payload-type-assertion`     |

157 criteria, 157 rows. 125 universal, 32 example.

## Testing Strategy

Every test runs under `vitest run` with no process other than the test runner (criterion 14.5). Time comes from `createTestClock()` in `@stackra/testing`, so no test waits (criteria 14.3, 21.2). Retry waits go through `immediateDelaySource` from `./testing`, which records each requested wait and resolves at once. Message Identity comes from a counting `MessageIdentitySource` fixture, so uniqueness is asserted rather than sampled. Transaction Scopes come from `createTestTransactionScope()`, whose `commit()` and `rollback()` are ordinary calls. Generated properties use `fast-check` (`catalog:quality`, `^4.10.2` in `pnpm-workspace.yaml`, already used by `container`, `contracts`, `ir` and `compiler`), as a dev dependency only.

### Property-based tests

| Property | Generator / domain                                                                                                                                                | Assertion                                                                                                                                                    |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1        | random non-blank Channel Names × `n ∈ 0…5` Subscriptions × payloads from a `SerializableValue` grammar, with and without a Pattern Subscription registered        | invocation count per handler is exactly 1; the payload is reference-equal; an acknowledgement returns for every `n` including 0                              |
| 2        | random publications × Drivers that accept, and a fixture Driver that rejects × Subscription Handlers that raise and that do not                                   | an acknowledgement returns exactly when `accept` resolved; `channel` and `messageId` match the envelope the Driver received                                  |
| 3        | random sequences of 2–10 publications on one Channel × handlers whose promises settle in a shuffled order held open by deferred promises                          | per handler, the invocation order equals the publication order for every settle order                                                                        |
| 4        | the cross product of `publish` × `subscribe` × `subscribePattern` × a blank-name grammar (empty, spaces, tabs, newlines, `" "`)                                   | every operation raises `InvalidChannelNameError` or `InvalidPatternError` naming the operation; an instrumented carrier records no call                      |
| 5        | a fixture carrier whose `accept` rejects with random error values                                                                                                 | the same error value reaches the publisher by identity; no acknowledgement is produced                                                                       |
| 6        | random registration sequences on one Channel, including the same handler function 1–4 times                                                                       | releases are pairwise distinct by identity; invocation count equals registration count                                                                       |
| 7, 8     | random Subscription sets (exact and pattern) × random release subsets × random repeat counts per release, applied before and after `close`                        | only the complement is invoked; release is idempotent; no release ever throws                                                                                |
| 9        | non-function values: `undefined`, `null`, numbers, strings, objects, arrays, a `Symbol`                                                                           | every one raises `InvalidSubscriptionHandlerError` naming the Channel Name                                                                                   |
| 10, 11   | random Subscription sets × a random raising subset × handlers raising synchronously and by rejection × a Delivery Failure Handler that itself always raises       | the failure handler fires once per failure with (error, channel, messageId); every handler in the set is invoked once; every Subscription remains registered |
| 12       | 2–5 Subscriptions whose handlers return promises held open by deferred resolvers                                                                                  | handler `i+1` is not invoked before handler `i`'s promise has settled                                                                                        |
| 13       | random segment alphabets × random Patterns with 0–3 Wildcard Segments × random Channel Names, **including an independently modelled matcher**                     | the implementation and the model agree on every pair; no pair of unequal segment counts matches                                                              |
| 14       | random Channel Names × random Channel Prefixes × both exact and pattern Subscriptions                                                                             | the delivered envelope's `channel` equals the published Channel Name and contains no prefix                                                                  |
| 15       | random existing Subscription sets × a random further registration × random Messages                                                                               | the invoked set after equals the invoked set before, plus the new handler where it matches                                                                   |
| 16       | random Channel Names × a Pattern derived from each by replacing one segment with the Wildcard Token                                                               | exactly two invocations, one per handler                                                                                                                     |
| 17       | blank Pattern grammar, plus valid Patterns as a control                                                                                                           | the blanks raise naming the operation; the control registers                                                                                                 |
| 18, 21   | random payloads and metadata from a `SerializableValue` grammar, plus the absent-metadata case                                                                    | the envelope's key set is exactly the five (or four) expected; `JSON.parse(JSON.stringify(e))` is deeply equal to `e`                                        |
| 19       | random `TestClock` instants × random advances between publications                                                                                                | `publishedAt` equals the clock's instant at publication; the suite's wall-clock duration is bounded and no timer is scheduled                                |
| 20       | random publication counts on one Instance × fan-outs of 2–5 handlers                                                                                              | identities are pairwise unequal across Messages, and identical across one Message's deliveries                                                               |
| 22       | a grammar of unserialisable values: `undefined`, `BigInt`, `Symbol`, a function, a `Date`, a `Map`, a cyclic object — as payload and as metadata                  | every case raises `UnserializableMessageError` naming the Channel Name; the identity counter has not advanced; the carrier records no call                   |
| 23, 25   | random operation sequences interleaved with 0–3 `close` calls                                                                                                     | the reported state matches the model "closed iff closed at least once"; post-close operations raise naming the Key                                           |
| 24       | random Channel Name sets × random release orders × `close` at a random point                                                                                      | the Memory Driver's internal record count reaches zero and holds no key for a fully released Channel                                                         |
| 26       | a fixture composition resolving 1–4 PubSub Instances, then disposed                                                                                               | every resolved Instance reports closed — **blocked with Requirement 7; see Open Question 3**                                                                 |
| 27       | the root entry point's export list, read from source                                                                                                              | no exported value carries a `structure` field, i.e. no Provider Definition is published                                                                      |
| 28, 29   | random Key Tables × random contributions × random requested Keys, including Keys in no table                                                                      | a contributed Key resolves to its Driver; an unrecorded Key raises naming the Key and the Key List and yields no instance — **blocked, Open Question 3**     |
| 30       | the export list, the `src/` directory listing, and every error message template                                                                                   | no name matches `/\b(stores?\|connectors?\|reporters?\|backends?\|destinations?)\b/i`; the Port Type's name additionally matches no `/\bdrivers?\b/i`        |
| 31       | random Subscription sets against one `MemoryCarrier`                                                                                                              | every in-process Subscription receives the Message; the module imports nothing that could cross a process boundary                                           |
| 32       | the set of Drivers the package ships                                                                                                                              | each declares a `reach` in the `DriverReach` union and it is readable through `pubsub.traits`                                                                |
| 33       | pairs of Instances over one Driver — same prefix and two different prefixes — × random Channel Names and Subscription sets                                        | cross-Instance invocation count is zero for every pair                                                                                                       |
| 34       | random limits `d ∈ 1…16` × handler chains that republish synchronously to depth `d+3`, and control chains that republish after an `await`                         | exactly `d` nested deliveries occur; the next raises naming the Channel Name and `d`; the outer fan-out completes                                            |
| 35       | non-integers, `0`, negatives, `NaN`, `±Infinity` as limits; non-strings and prefixes containing `*` as prefixes; valid values as a control                        | every invalid value raises `InvalidDriverConfigError` naming the value or the Key; the control constructs                                                    |
| 36       | the Property 1 and Property 7 generators, re-run against the Null Driver                                                                                          | every publication acknowledges with zero invocations; every release is inert; the state is open until closed                                                 |
| 37       | random prefixes (with and without a trailing separator) × random Channel Names × random Patterns                                                                  | the carrier's routing argument is `prefix + value`; the envelope's `channel` has no prefix; the arity-difference identity holds                              |
| 38, 39   | random Channel Names × random payload types                                                                                                                       | the descriptor's `channel` equals the input; its own key set is exactly `["channel"]`; it round-trips through JSON                                           |
| 40       | a fixture pair of modules importing only a shared descriptor module, over one PubSub Instance                                                                     | the Message published by one reaches the Subscription registered by the other; neither module imports the other                                              |
| 41       | the published operation list, read from source                                                                                                                    | the list is exactly the six of criterion 11.6; no signature names an Event Definition or a Listener                                                          |
| 42       | a fixture broker-shaped Driver whose configuration records a Credential Reference × a stub `CredentialResolver`                                                   | every connection value the Driver used came from its configuration; the resolver was the only source of the credential                                       |
| 43       | random Driver Configurations carrying 1–3 Credential References × a resolver returning a marker string                                                            | every diagnostic names each reference's `credential`; no diagnostic text contains the marker                                                                 |
| 44       | every dependency in `package.json`                                                                                                                                | each version is `workspace:*`, `catalog:` or `catalog:<name>`                                                                                                |
| 45       | every non-test module under `src/`                                                                                                                                | no string literal matches a product or brand name, a project identifier, or a dotted business-event shape                                                    |
| 46       | the Property 1, 7, 10, 23 and 36 generators, re-run through `createRecordingPubSub` in both `deliver` modes                                                       | every property holds through the double, and the double's declared type is assignable to `PubSub`                                                            |
| 47       | every identifier each entry point exports                                                                                                                         | `tsc --noEmit` resolves each; the built `.d.ts` has no unresolved reference                                                                                  |
| 48       | valid Event Names from a segment grammar × versions 1…10⁶ × Payload Schemas from `defineSchema` fixtures                                                          | fields equal the input; own-key set is exactly five; JSON round-trip is deep-equal                                                                           |
| 49       | the blank, empty-segment and wildcard-segment name grammars; invalid-version grammar; each declaration field replaced in turn by a function                       | the right error class names the offending value or field; nothing is returned                                                                                |
| 50       | schema fixtures × payloads mutated at 1–3 random paths into violating values, with a marker string planted in each leaf                                           | error `paths` equal `validate`'s; carrier `accept` count 0; identity counter unchanged; message text contains no marker                                      |
| 51       | schema fixtures × conforming payloads × with and without caller metadata and a Channel Prefix                                                                     | one `accept`; routing channel is prefix + `channel`; `$event` equals `{ name, version }`; acknowledgement returned unchanged                                 |
| 52       | pairs of (name, version) drawn to collide on either field, both, or neither, including names ending in `.v1`                                                      | channels equal ⇔ both fields equal; last-segment parse recovers both; the schema does not affect the channel                                                 |
| 53       | Event Definitions × Handler Names × `inject` lists of 0–3 tokens                                                                                                  | structure keys and values as stated; JSON round-trip; the two providers' tokens and injection list                                                           |
| 54       | module graphs of 1–4 modules declaring 0–6 handlers; a variant whose k-th factory throws                                                                          | n Subscriptions with the right labels; after disposal, zero invocations; after the failed variant, zero Subscriptions registered                             |
| 55       | two modules binding different values under one token, each declaring a handler that records what it received                                                      | each handler recorded its own module's value                                                                                                                 |
| 56       | k ∈ 1…4 handlers across modules × random accepted payloads, Memory Driver                                                                                         | each invoked once; payload reference-equal; `event`, `messageId`, `attempt` as stated                                                                        |
| 57       | graphs with a cross-module duplicate, a same-module repeat, and near-miss pairs (same handler, different version)                                                 | only the cross-module duplicate throws, naming both modules in visit order                                                                                   |
| 58       | 0–5 recording stages × random Subscription sets × random publications                                                                                             | one Run per (Message, Subscription) per stage, in order; zero stages ⇒ envelope reference-equal and `attempt` 1                                              |
| 59       | a spy on `createPipeline` × m ∈ 0…20 deliveries                                                                                                                   | exactly one call, at construction; every Run's pipeline is that object                                                                                       |
| 60       | thrown values: `Error` subclasses, strings, `undefined`, `null`, frozen objects, symbols; raised by handler, by rejection, by final retry, by each stage position | the Delivery Failure Handler's first argument is `Object.is`-equal to the thrown value; called once per delivery                                             |
| 61       | L ∈ 1…10 × f ∈ 0…12 × `immediateDelaySource` recording waits                                                                                                      | invocation count min(f+1, L); attempts 1…; rejection `Object.is` e_L when f ≥ L; wait count min(f, L−1)                                                      |
| 62       | the invalid-limit grammar plus 1…10 as control                                                                                                                    | invalid ⇒ `InvalidAttemptLimitError` naming the value; control ⇒ stage returned                                                                              |
| 63       | random redelivery schedules over 1–3 labelled Subscriptions × handlers raising on a random attempt subset × the memory store                                      | completions per pair ≤ 1; skip iff record present; record iff success; raise ⇒ next redelivery re-invokes                                                    |
| 64       | deliveries with and without Event Marker × recorders that raise in start, end, both, neither × `TestClock` advances inside the handler                            | exactly one start and one end; fields as stated; `durationMs` equals the advance; outcome and error identity equal the no-tracing run                        |
| 65       | s ∈ 0…8 valid publications × commit or rollback × `createTestTransactionScope`                                                                                    | zero accepts before end; commit ⇒ s accepts in order; rollback ⇒ zero, then and after                                                                        |
| 66       | 2–5 scopes × random interleavings × random outcomes × random ending orders                                                                                        | accepted multiset equals committed scopes' staged sets; per-scope order preserved                                                                            |
| 67       | violating payloads staged into an open scope that then commits                                                                                                    | throws naming paths; buffer length unchanged; the payload is never accepted                                                                                  |
| 68       | s publications × random failing subset F via a fixture carrier × a failure handler that itself raises in half the cases                                           | handler calls = \|F\| with identical errors and Event Names; the rest accepted in order                                                                      |
| 69       | scopes already committed or rolled back                                                                                                                           | `OutboxScopeEndedError` naming the Event Name; zero accepts ever                                                                                             |
| 70       | declared handlers with deferred promises settled in shuffled order × Retry Stage off and on (L ∈ 1…3)                                                             | the acknowledgement promise is still pending until the last deferred settles; `traits.reach` is `"publishing-process"`                                       |
| 71       | every non-test module under `src/` and `package.json`                                                                                                             | no `encore.dev`, `encore.dev/*` or `~encore/*` specifier; no Encore dependency                                                                               |
| 72       | the static import graph from the four transport entry files                                                                                                       | every reached in-member module lies under `src/transport/` or `src/common/`                                                                                  |

**Property 13's independently modelled matcher is the one that has to be right.** Asserting
pattern matching against the implementation's own split would make the test agree with the code by
construction. The model is a plain nested loop written in the test file, and the generator
deliberately produces the three families the reference got wrong: equal-arity matches,
unequal-arity near-misses, and Channel Names containing regular-expression metacharacters.

**Six properties are not generated the same way.** 27, 30, 41, 44, 45 and 47 are source- and
manifest-reading tests rather than generated invariants — they read the export list, the directory
listing, `package.json` and the built declarations. 26, 28 and 29 need `defineKeyed` and the Host
and are blocked with Requirement 7; 42 needs a broker-shaped fixture Driver because neither
shipped Driver has a Credential Reference (criteria 12.5, 12.6), so the fixture is the only way to
exercise Property 42 at all, and that is a deliberate test-only Driver, not a shipped one.

**Property 60 is the one the reference's defects E1–E3 would fail.** Its generator deliberately throws values that are not `Error`s, including `undefined`. The reference's `emitAsync` turned a raised error into `undefined`, so a test that threw only `Error` subclasses could not tell "the error was delivered" apart from "an `undefined` was delivered".

**Property 66 is the one defect E5 would fail.** Its interleavings include the reference's failure case: scope A stages, scope B stages, B rolls back, A commits. A shared buffer loses A's events.

### Example-level test cases

| Case                                 | Derived from | Setup                                                                           | Expected                                                                                                                                                                     |
| ------------------------------------ | ------------ | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `default-failure-handler`            | 3.4          | construct with no Delivery Failure Handler; a handler raises                    | the package default is invoked; the error is observable on the runtime's unhandled path, not discarded                                                                       |
| `one-keyed-definition`               | 7.1          | read the member's exported keyed definitions                                    | exactly one, whose Keyed Token is `PUBSUB` and whose type parameter is `PubSub`                                                                                              |
| `key-table-holds-both-drivers`       | 7.2          | read the Key Table's entries                                                    | Keys `memory` and `null` are present, each naming its Driver's Token Identity                                                                                                |
| `port-declared-in-member`            | 7.3          | resolve `PubSub`'s declaration site                                             | a file under `packages/os/events/src`, not an import from another member                                                                                                     |
| `port-named-for-capability`          | 7.4          | read the Port Type's name                                                       | it is `PubSub` — not `IPubSubDriver`, not `PubSubDriver`                                                                                                                     |
| `memory-is-default-key`              | 7.5          | read the Default Key                                                            | `"memory"`                                                                                                                                                                   |
| `drivers-directory`                  | 7.6          | list `src/`                                                                     | a directory named `drivers` holds `memory/` and `null/`                                                                                                                      |
| `root-publishes-surface`             | 7.7          | read `src/transport.ts`'s export list                                           | the Port Type, `PUBSUB`, the published types and every error class are present; `pubsubKeyed` is absent                                                                      |
| `memory-reach-is-publishing-process` | 8.3          | read the Memory Driver's `traits.reach`                                         | `"publishing-process"`                                                                                                                                                       |
| `depth-limit-from-config`            | 8.7          | construct with `{ deliveryDepthLimit: 2 }`; a handler republishes thrice        | the third publication raises naming the Channel Name and `2`                                                                                                                 |
| `default-depth-limit-is-8`           | 8.9          | construct with no `deliveryDepthLimit`                                          | the effective limit is 8                                                                                                                                                     |
| `null-reach-is-no-process`           | 9.6          | read the Null Driver's `traits.reach`                                           | `"no-process"`                                                                                                                                                               |
| `prefix-from-driver-config`          | 10.5         | construct with `{ channelPrefix: "t1." }` over an instrumented carrier          | the carrier receives `t1.a.b` for `a.b`                                                                                                                                      |
| `wrong-payload-type-rejected`        | 11.3         | `.test-d.ts` publishing a `number` through a descriptor typed `{ id: string }`  | `@ts-expect-error` is satisfied, and the diagnostic text records the descriptor's `TName`                                                                                    |
| `handler-envelope-payload-type`      | 11.4         | `.test-d.ts` subscribing through a typed descriptor                             | `expectTypeOf(envelope.payload)` is the descriptor's Message Payload type, not `unknown`                                                                                     |
| `surface-operations`                 | 11.6         | read the Port Type's member list                                                | exactly the six operations of criterion 11.6                                                                                                                                 |
| `memory-needs-no-credential`         | 12.5         | read `MemoryPubSubConfig`                                                       | no field is a `CredentialReference`                                                                                                                                          |
| `null-needs-no-credential`           | 12.6         | read `NullPubSubConfig`                                                         | no field is a `CredentialReference`                                                                                                                                          |
| `task-names`                         | 13.1         | read `package.json` scripts                                                     | the seven names are present                                                                                                                                                  |
| `catalog-references`                 | 13.2         | read every dependency version                                                   | each is `workspace:*`, `catalog:` or `catalog:<name>`                                                                                                                        |
| `archetype-declared`                 | 13.3         | read the member's manifest                                                      | `archetype` is `"platform"` (`manifest.json`, as `packages/os/pipeline` ships it)                                                                                            |
| `tier-tag`                           | 13.4         | read `turbo.jsonc`                                                              | `tags` contains `tier:lib`                                                                                                                                                   |
| `root-entry-point`                   | 13.5         | read `package.json` exports                                                     | `"."` resolves to `dist/index.mjs` and `./transport` to `dist/transport.mjs`                                                                                                 |
| `agents-records-drivers`             | 13.6         | read `AGENTS.md`                                                                | it records the word `drivers` and the reason it was chosen                                                                                                                   |
| `verify-green`                       | 14.1         | run the repository's verify command                                             | the member's `format:check`, `lint`, `typecheck`, `test` and `build` pass                                                                                                    |
| `instant-source-is-injected`         | 14.2         | read every non-test module                                                      | no module calls `new Date()` or `Date.now()`; `createPubSub` takes an `InstantSource`                                                                                        |
| `no-external-dependency`             | 14.4         | read the manifest                                                               | every `dependencies` entry is a workspace member                                                                                                                             |
| `no-process-but-the-runner`          | 14.5         | run the member's test task                                                      | it completes with no broker, server, container or database                                                                                                                   |
| `type-level-assertion-published`     | 14.6         | read the member's test files                                                    | a `.test-d.ts` asserting the descriptor-to-envelope payload type exists and runs in vitest's typecheck mode                                                                  |
| `event-payload-type-mismatch`        | 16.5         | `.test-d.ts` publishing `{ id: 1 }` through a definition typed `{ id: string }` | `@ts-expect-error` is satisfied, and the diagnostic text records the definition's literal `TName`                                                                            |
| `entry-points`                       | 25.1         | read `package.json` `exports` and `tsdown.config.ts`                            | `"."` → `dist/index.{mjs,d.mts}` from `src/index.ts`; `./transport` → `dist/transport.*` from `src/transport.ts`; the six keys are flat and each source basename is distinct |
| `handler-payload-type-assertion`     | 25.3         | read the member's test files                                                    | `src/handlers/__tests__/event-handler.test-d.ts` exists, asserts `expectTypeOf(delivery.payload)` equals `PayloadOf<E>`, and runs in vitest typecheck mode                   |

### Out of scope for automated testing

- **Criteria 7.9 and 7.10, and criterion 6.6**, need `defineKeyed`, `contributeKeys` and spec 004's Host. Properties 26, 28 and 29 are written and blocked (Open Question 3).
- **Criteria 7.8, 7.11, 11.7, 13.8, 24.4 and 25.2 have no repository gate.** Properties 27, 30, 41, 45, 71 and 72 are member-local source-reading tests. They catch a regression in this member and stop at its boundary (Open Question 9).
- **Criterion 12.1's broker half** runs only against a test-only fixture Driver (Property 42).
- **The handler that `await`s and then republishes forever** is not caught (Open Question 10).
- **A process that ends between commit and publication** loses its Staged Publications. That is the documented limit of an in-memory Outbox (Assumption A2), and no test simulates it.
- **The Compiler's emission of Encore `Topic` and `Subscription`** is spec 012's concern. Properties 48, 52 and 53 show that the inputs it needs exist and are inert.

## Open Questions

Former spec 017 design Open Question 1 (whether this is its own member or the transport half of `events`) is **resolved by ADR-0055** and removed. Former Open Questions 13 (a gate citing a missing rule file) and 14 (no manifest file for the archetype) are **resolved by the repository as it stands**, and the Research summary records the evidence. The remaining transport questions are renumbered 1–11 in their original order, and the typed layer adds 12–16.

| #   | Question                                                                                                                                                                                                                                                                                           | Resolver                                           | Blocks                                                        | What the design assumes meanwhile                                                                                                                                                                                                                                                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Is the Segment Separator `.`?** Assumption 4 left it unnamed. `.` is the reference's, NATS's and AMQP's; MQTT uses `/`. The Event Channel Name's `.v<n>` suffix now also depends on it.                                                                                                          | The repository owner, with `architecture-guardian` | No                                                            | `CHANNEL_SEGMENT_SEPARATOR = "."`, `WILDCARD_TOKEN = "*"`; `eventChannelName` reads the constant, so a change is one file.                                                                                                                                                                                            |
| 2   | **Does a Driver learn its own Key?** Criteria 6.4 and 6.5 name the PubSub Instance's Key, and spec 013's Driver Configuration Frame has no Key parameter.                                                                                                                                          | Spec 013's implementation                          | No                                                            | `CreatePubSubOptions.instanceKey` is optional. Where it is absent, the diagnostic names the Keyed Token and the Channel Prefix.                                                                                                                                                                                       |
| 3   | **`defineKeyed`, `contributeKeys`, `defineDriver` and spec 004's Host do not exist**, so `src/transport/keyed/pubsub-keyed.ts` cannot be written and Properties 26, 28 and 29 cannot run.                                                                                                          | Spec 013, then spec 004                            | **Yes, for criteria 6.6, 7.9 and 7.10 only**                  | Every other file compiles today. The Drivers use `defineFactory`. `./transport/keyed` is the last wave.                                                                                                                                                                                                               |
| 4   | **Is 8 the right default Delivery Depth Limit?**                                                                                                                                                                                                                                                   | The repository owner                               | No                                                            | 8.                                                                                                                                                                                                                                                                                                                    |
| 5   | **Should the default Delivery Failure Handler, and the default Outbox Failure Handler, rethrow asynchronously?** A default that does nothing is defect 2 (and E1) under another name.                                                                                                              | The repository owner                               | No                                                            | Both rethrow via `queueMicrotask`.                                                                                                                                                                                                                                                                                    |
| 6   | **`InstantSource` here and `Clock` in `packages/os/cache` are one interface under two Token Identities.**                                                                                                                                                                                          | `architecture-guardian`; spec 014 OQ 1             | No                                                            | `INSTANT_SOURCE` is declared locally.                                                                                                                                                                                                                                                                                 |
| 7   | **`SerializableValue` is declared here and belongs to spec 002's vocabulary.** `@stackra/schema` also exports a `SerializableValue` (`src/core/serializable/serializable-value.type.ts`), which now makes three candidate homes.                                                                   | `architecture-guardian`, against ADR-0035          | No                                                            | Declared at `src/transport/core/serializable-value.type.ts`. The transport cannot import `@stackra/schema`'s copy without making the transport depend on the schema member, which it otherwise does not need.                                                                                                         |
| 8   | **`driver-packages.mdx` prescribes `<name>.port.ts`, which contradicts `KIND_SUFFIXES` and `packages/os/cache`.**                                                                                                                                                                                  | `package-steward`, with `docs-governance`          | No                                                            | `pubsub.interface.ts`.                                                                                                                                                                                                                                                                                                |
| 9   | **Six criteria name a Workspace Quality Gate that does not exist:** 7.8, 7.11, 11.7, 13.8, 24.4 and 25.2. The last two could be a member-level oxlint `no-restricted-imports` override (`encore.dev`; `src/transport/**` → the typed-layer directories). `STRUCT_SCOPE` also excludes this member. | `release-operations`, with `architecture-guardian` | No                                                            | Member-local source-reading tests (Properties 27, 30, 41, 45, 71 and 72).                                                                                                                                                                                                                                             |
| 10  | **Should the Delivery Depth Limit count true recursion?** That would need `AsyncLocalStorage`, which is Node-only.                                                                                                                                                                                 | `architecture-guardian`                            | No                                                            | Synchronous nesting, with the blind spot stated.                                                                                                                                                                                                                                                                      |
| 11  | **Rejecting a Channel Prefix containing the Wildcard Token goes beyond criterion 10.6.**                                                                                                                                                                                                           | Back to `spec-new`                                 | No                                                            | The design rejects it and tests the rejection (Property 35).                                                                                                                                                                                                                                                          |
| 12  | **Spec 012 emits no topic or subscription declaration.** ADR-0055 says the Compiler emits Encore wiring from Event Definitions. Spec 012's design answered its own OQ 2 with "no in-code resource declaration", because no template has the slot (`design.md:1934-1940`).                          | `architecture-guardian`, then a spec 012 amendment | **Yes, for the Encore production path. Not for this member.** | Requirement 24 is satisfied by what this member records. Until spec 012 gains a seventh template, a production Encore service has no generated `Topic` for an Event Definition, and a service author who needs one now declares it by hand in the service's `events.ts` using `definition.channel` as the topic name. |
| 13  | **Rejecting an Event Name segment equal to the Wildcard Token goes beyond criterion 15.3.** An Event Name of `a.*` would make the Event Channel Name a Pattern-shaped string, and a Pattern Subscription would then match more than the author intended.                                           | Back to `spec-new`                                 | No                                                            | Rejected with `InvalidEventNameError` and tested (Property 49's wildcard grammar). It is recorded here and was not added quietly.                                                                                                                                                                                     |
| 14  | **Should a received Message be validated against the Payload Schema before an Event Handler runs?** Criterion 16.1 requires validation only when publishing. With a cross-process Driver, a publisher running an older build could send a payload the current schema rejects.                      | The first broker Driver's spec                     | No                                                            | Validation on publish only. A Composition Author who wants validation on receipt can add a Delivery Stage that reads the Event Marker. None ships.                                                                                                                                                                    |
| 15  | **The Idempotency Stage has two gaps.** A Subscription with no label is not deduplicated, and `has`-then-`record` is not atomic under concurrent redelivery. The memory store is also bounded by capacity, so a very late redelivery past 10 000 records re-runs its handler.                      | The first redelivering Driver's spec               | No                                                            | An unlabelled Delivery passes through unchanged. The typed layer always labels. No claim operation is added until a Driver can redeliver concurrently. Capacity is 10 000.                                                                                                                                            |
| 16  | **What are the default backoff and the Maximum Attempt Limit?** Criterion 19.4 requires a maximum and names no number.                                                                                                                                                                             | The repository owner                               | No                                                            | `MAX_ATTEMPT_LIMIT = 10`; `backoff` defaults to `() => 0`. A Composition Author who wants exponential backoff supplies the function.                                                                                                                                                                                  |

## Self-check

- [x] `requirements.md` read in full. All 25 requirements and 157 criteria are accounted for: 110 from spec 017 and 47 from Amendment 1.
- [x] Every criterion appears exactly once in the coverage table (157 rows).
- [x] Every universal criterion is bound to a Property, and every example to a named test case.
- [x] Every Property is universally quantified over a named domain and is falsifiable.
- [x] Every Property carries a bold `Validates: Requirements` line with numeric refs only.
- [x] Property numbering is contiguous from 1 to 72. Properties 1–47 keep spec 017's numbers.
- [x] No Glossary term is used before it is defined, and no term contradicts `requirements.md`.
- [x] Every diagram is Mermaid: `graph TD`, `sequenceDiagram`, `stateDiagram-v2` or `erDiagram`.
- [x] Every published interface is real TypeScript with TSDoc. Pseudocode is used only for algorithm bodies.
- [x] Research findings are inline. No research, notes or findings file was created.
- [x] `requirements.md` was not modified by this skill. The defects found in it are Open Questions 11 and 13.
- [x] No secret value appears in any example, diagram, fixture or default.
