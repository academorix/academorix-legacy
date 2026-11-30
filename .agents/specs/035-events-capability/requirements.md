# Requirements Document — `@stackra/events` (spec 035)

> **Consolidated 2026-09-25 by the repository owner.** The former spec 017 (pubsub) is the
> **transport layer** of `packages/os/events` (`@stackra/events`), ADR-0007's existing `events`
> member, which owns "bus, publisher, subscriber, transport, serialisation, retry, idempotency".
> ADR-0055 records the decision. Requirements 1–14 below are the former spec 017, **unchanged in
> numbering**. Wherever they say "PubSub Package", read it as the Events Package's `./transport`
> entry point. The typed events layer (event definitions, declared handlers, delivery middleware
> on `@stackra/pipeline`, and the outbox) is added as Requirements 15 and above in Amendment 1.
> `017-pubsub-capability` is deleted, and its history is in git. Roadmap spec 019's `events`
> share is superseded by this spec.

## Intake

**Problem:** Two pieces of code that must learn about each other's work have no shared way to do it without one calling the other. The reference implementation's answer resolves its backend through a `private static` switch with a silent fallback, so a misspelled backend name produces a working in-process bus that never crosses a process boundary and reports no error — and ADR-0038 removed that whole shape without specifying its replacement for this package.

**Risk class:** standard. A new workspace member, a published API, and several interacting behaviours — delivery, subscription lifetime, handler failure, pattern matching, connection state and driver selection — that are used together and fail together. Not critical: the two Drivers in scope hold no credential and the PubSub Package reads none. The one credential-adjacent question — how a broker Driver Configuration names a credential without carrying its value — is answered by Requirement 12 as explicit criteria rather than left to the risk class.

**Lifecycle path:** full spec, both review gates. `spec-design` and `spec-tasks` both run.

## Discovery

### Current behaviour

Nothing in this repository publishes or subscribes to anything. `packages/os/` holds `application`, `cache`, `console`, `container`, `contracts`, `ir`, `metadata`, `registry`, `schema` and `testing`; no member provides a messaging capability and no member consumes one. There is no `packages/os/pubsub` directory.

**ADR-0007 does not list a `pubsub` member.** Its Wave 2 table gives `events` the charter "`EventDefinition`, bus, publisher, subscriber, **transport**, serialisation, retry, idempotency" — the word _transport_ is already assigned there. `apps/academorix/docs/src/plans/os-package-roadmap.mdx:216` records the same gap and says the mapping of the reference's `pubsub` onto `events` "is this plan's inference, not an ADR's ruling, and specs 019 and 020 should confirm it before building." This spec is that confirmation for the pub/sub half, and Assumption 2 records the placement question it deliberately leaves to design.

The reference implementation at `/Users/akouta/Projects/old/!New Folder With Items/pubsub` is a previous-generation package read in full for this document. Its shape: `drivers/` holding one `MemoryDriver`, a `PubSubService` facade over a single injected driver, a `SubscriberLoaderService` that scans provider prototypes for `@Subscribe` metadata, two console commands, and a Nest dynamic module.

#### What its hand-rolled resolution actually does

`PubSubModule.forRoot(options)` (`src/nest-pubsub.module.ts:40-76`) reads `options.connections`, a `Record<string, IPubSubConnectionOptions>`. For each named connection it registers a provider under the string token `` `${PUBSUB_CONNECTION_PREFIX}${name}` `` whose `useFactory` calls `PubSubModule.createDriver(config)`. It then aliases the default name with `useExisting`, and aliases the service token to that alias. `createDriver` (`:113-125`) is a `private static` method containing `switch (config.driver)` with three arms: `'memory'` returns `new MemoryDriver()`, `'redis'` returns `new MemoryDriver()` under the comment "For now, fallback to memory with a warning" — no warning is emitted — and `default:` returns `new MemoryDriver()`.

#### Where it diverges from the two base classes

| Property of `Manager` / `MultipleInstanceManager`                                  | What `pubsub` does instead                                                                    | Consequence                                                                                                                                                                |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `extend(name, creator)` — a registry taking priority over built-ins                | Nothing. `createDriver` is `private static` (`nest-pubsub.module.ts:113`)                     | A Driver Author cannot add a driver without editing the package's own module file. This is the base class's one genuinely useful affordance, and the hand-roll dropped it. |
| A resolved-instance cache, plus `forget` / `purge`                                 | Delegated to the DI container's provider singleton (`:44-49`)                                 | The one place the hand-roll is closer to right than the base class, and the one ADR-0038 generalises.                                                                      |
| `getDefaultDriver()` reading `config.default` by convention                        | `options.default ?? Object.keys(options.connections)[0] ?? 'default'` (`:41`)                 | The default silently depends on object key order when `default` is omitted.                                                                                                |
| String-concatenated dispatch that **throws** `Driver [name] is not supported`      | A `switch` whose `default:` returns `new MemoryDriver()` (`:122-124`)                         | ADR-0038 criticises the base class for a runtime string error no type checker sees. The hand-roll replaces that with no error at all — strictly worse.                     |
| `MultipleInstanceManager` shape — N named instances, each independently configured | The same shape (`connections: Record<string, …>`), rebuilt by hand with none of the machinery | Exactly ADR-0038's "the three that reimplement it are the strongest evidence".                                                                                             |

### Defects found in the reference, each closed by a criterion below

Each was read in the source, not inferred.

| #   | Defect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Where                                                                                                                                                              | Closed by                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| 1   | **Releasing one Subscription releases everyone's.** `unsubscribe(channel)` calls `this.handlers.delete(channel)`, dropping the whole `Set`. Two modules subscribed to one channel; one unsubscribes; both stop receiving.                                                                                                                                                                                                                                                                                                                                                                                    | `src/drivers/memory.driver.ts:124-126`                                                                                                                             | Requirement 2, criteria 2.2–2.3                            |
| 2   | **A raising handler is swallowed three times over.** `catch { /* swallow */ }` in the normal path and twice in the pattern path. A handler that throws is indistinguishable from one that ran.                                                                                                                                                                                                                                                                                                                                                                                                               | `memory.driver.ts:25`, `:74`, `:88`                                                                                                                                | Requirement 3                                              |
| 3   | **`psubscribe` rewrites the instance's own `publish` method.** It assigns `this.publish = async (…) => {…}`. Calling it twice reassigns again; the prototype method becomes unreachable; and a driver with zero pattern subscribers has observably different publish behaviour from one with a single pattern subscriber.                                                                                                                                                                                                                                                                                    | `memory.driver.ts:66-95`                                                                                                                                           | Criteria 4.5, 4.6                                          |
| 4   | **Driver resolution has a silent fallback.** A typo, or the configured value `'redis'`, both yield `new MemoryDriver()` — an in-process bus that never crosses a process boundary, reporting success.                                                                                                                                                                                                                                                                                                                                                                                                        | `nest-pubsub.module.ts:115-124`                                                                                                                                    | Criteria 7.10, 8.2, 8.3                                    |
| 5   | **Resolution has no extension point.** `private static createDriver` cannot be extended, unlike `Manager.extend`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `nest-pubsub.module.ts:113`                                                                                                                                        | Criterion 7.9                                              |
| 6   | **The package does not typecheck: six identifiers are imported or re-exported and never defined.** `IPUBSUB_DEFAULT_CONNECTION` against a `constants/index.ts` defining only `PUBSUB_CONNECTION_PREFIX` and `PUBSUB_SUBSCRIBE_METADATA`; `IPubSubConnectionOptions`, `IPubSubModuleAsyncOptions` and `PubSubDriverType` re-exported against a file defining only `IPubSubModuleOptions`; `IPubSubMessage` imported from `../interfaces`, which does not export it; `IPubSubDriver` used as a return type with no import at all. `config/pubsub.config.ts:1` imports `IdefineConfig`, which is not an export. | `nest-pubsub.module.ts:9`, `:114` · `constants/index.ts:8-11` · `interfaces/index.ts:6-11` · `memory.driver.ts:9` · `index.ts:40,48` · `config/pubsub.config.ts:1` | Criterion 14.8                                             |
| 7   | **The Port Type is `IPubSubDriver` and lives in another package.** Two violations at once: Amendment 1's `driver` suffix, and ADR-0035's ownership rule.                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `memory.driver.ts:10`, `services/pubsub.service.ts:10`, `services/subscriber-loader.service.ts:12`                                                                 | Criteria 7.3, 7.4                                          |
| 8   | **The publish timestamp is read from the wall clock inside the facade.** `timestamp: new Date()` is not injectable, so a test asserting envelope contents cannot control it.                                                                                                                                                                                                                                                                                                                                                                                                                                 | `services/pubsub.service.ts:50`                                                                                                                                    | Criteria 5.2, 14.2, 14.3                                   |
| 9   | **The subscriber loader reads a connection name and then ignores it.** The metadata type includes `connection?: string` (`:46`); the loader subscribes on the single injected default driver (`:57`). `@Subscribe('x', 'audit')` silently attaches to the wrong instance.                                                                                                                                                                                                                                                                                                                                    | `services/subscriber-loader.service.ts:46,57`                                                                                                                      | Criterion 7.10; decorator discovery itself is out of scope |
| 10  | **`isConnected()` is hard-coded `true` and `disconnect()` does not change it.** A closed driver reports itself open, and a publish after close succeeds into nothing.                                                                                                                                                                                                                                                                                                                                                                                                                                        | `memory.driver.ts:124-136`                                                                                                                                         | Requirement 6                                              |
| 11  | **The testing double does not satisfy the port it claims to mock.** Its `subscribe` returns `Promise<void>`; the driver's returns an unsubscribe function. A test using the double cannot exercise release at all.                                                                                                                                                                                                                                                                                                                                                                                           | `src/testing/index.ts:20` vs `memory.driver.ts:33-36`                                                                                                              | Criterion 14.7                                             |
| 12  | **The manifest of a framework-tier package declares two concrete business events.** `"publishes": ["order.created"], "subscribes": ["order.created"]`.                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `manifest.json:16-19`                                                                                                                                              | Criterion 13.7                                             |
| 13  | **Two console commands report success without doing anything.** The publish call is a comment; `spinner.stop('Published', 0)` and `output.success('Message published.')` run regardless. Their existence is why the manifest declares `"dependencies": ["console"]`.                                                                                                                                                                                                                                                                                                                                         | `src/commands/pubsub-publish.command.ts:28-31`, `pubsub-listen.command.ts:30-32`, `manifest.json:20`                                                               | Out of scope, with reason                                  |

Defect 4 is the one worth naming twice. ADR-0038's charge against the base class is that a bad driver name becomes a runtime string error invisible to a type checker; this package shows the failure mode one step further along, where a bad driver name is not an error at all. It is the concrete case for criterion 7.10.

### Repository topology

- `packages/os/pubsub/` — the member this spec is written against, scope `@stackra/pubsub`, tag `tier:lib`, archetype `platform`. It does not exist yet. ADR-0007 does not list it; see Assumption 2.
- `packages/os/cache/` — the first driver package, partially built: `src/core/` holds the Port Type, the Keyed Token and the errors; there is no `drivers/` directory yet. It is the worked precedent for this member's shape.
- `packages/os/container/` — publishes the definition verbs this member composes with.
- `packages/os/contracts/` — subject-grouped; holds `container`, `di`, `diagnostics`, `discovery`, `lifecycle`, `token`. No messaging subject, and criterion 7.3 keeps it that way.
- `apps/academorix/docs/src/plans/driver-packages.mdx` — the one structure every driver package takes, including the `drivers/<key>/` artifact-folder shape.

### Dependencies

- `@stackra/container` publishes `defineToken`, `defineValue`, `defineClass`, `defineFactory`, `defineProvider`, `Scope` and the decorators **today** (`packages/os/container/src/index.ts`).
- **`defineKeyed` and `contributeKeys` do not exist.** `packages/os/container/src/` holds `decorators`, `deferred`, `definition`, `engine`, `errors`, `identity`, `interception` and `structure` — no `keyed/`. The name appears only in two TSDoc comments (`src/index.ts:242`, `src/definition/binding-kind.type.ts:16`). Spec 013 owns both and is unimplemented. Assumption 1 records which requirements depend on it.
- `@stackra/contracts` — the `Token` identity this member's Keyed Token is built from.
- No catalog entry is added: neither Driver in scope needs an external runtime dependency. `pnpm-workspace.yaml` declares no `@nestjs/*`, Redis, NATS, Kafka, AMQP or MQTT entry.

### Ownership

- `package-steward` — the member's layout, barrels, entry points and manifest.
- `architecture-guardian` — the ADR-0007 membership question in Assumption 2, the ADR-0035 placement in criterion 7.3, and the `events` boundary in Requirement 11.
- `test-engineer` — Requirement 14.
- The repository owner — the scope decisions recorded in Out of scope below.

### Constraints

- ADR-0038 and its Amendment 1 — driver resolution is a keyed binding; the Port Type is named for the capability. This package is one of the three ADR-0038 calls "the strongest evidence".
- Spec 013 — owns `defineKeyed`, the Key Table and the vocabulary criteria 7.1–7.10 reuse; its criteria 7.1–7.7 fix the word `drivers` and the Port Type naming rule.
- ADR-0036 — the `platform` archetype: `core/` plus ecosystem entry points.
- ADR-0037 Decision 5 — the root export binds nothing; a runtime adapter imports core rather than repeating it; a framework integration registers nothing and has no module.
- ADR-0035 — a type belongs to the package that owns it.
- ADR-0007 — the `packages/os/*` member list, which gives `events` the transport charter and names no `pubsub` member.
- `.agents/rules/versions.md`, `.agents/rules/task-vocabulary.md`, `.agents/rules/workspace-layout.md`, `.agents/rules/secrets.md`.
- **`module-boundary.md` and `not-built-yet.md` are not rules of this repository.** `.agents/rules/` holds only `README`, `concurrent-sessions`, `secrets`, `task-vocabulary`, `versions` and `workspace-layout`; both named files exist solely as operator-level global rules governing a different repository, and `apps/academorix/docs/src/plans/os-package-roadmap.mdx:314-320` records that deliberately. Two of their clauses bear on this spec and are therefore carried here as this spec's own decisions rather than cited as binding: the `Topic`-import clause becomes Requirement 11's Channel Descriptor criteria, and the no-Nest-layer clause becomes an Out of scope entry with an in-repo reason. (Spec 014's Constraints section cites `.agents/rules/module-boundary.md` as though it were present; that citation is wrong and should be corrected when that spec is next revised.)

### Sources

| Source                                                                            | Fact it established                                                                                                                                                               |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ls packages/os/`                                                                 | Ten members; no `pubsub` and no `events` member exists                                                                                                                            |
| `apps/academorix/docs/src/adr/0007-*.md:70-83`                                               | `events` owns "bus, publisher, subscriber, transport, serialisation, retry, idempotency"; no `pubsub` row                                                                         |
| `apps/academorix/docs/src/adr/0038-*.md:21-24`                                               | `pubsub` is one of three hand-rolled cases, and "the strongest evidence" for the decision                                                                                         |
| `apps/academorix/docs/src/adr/0038-*.md:225-253`                                             | Amendment 1 — the Port Type is named for the capability, not `IPubSubDriver` and not `PubSubDriver`                                                                               |
| `.agents/specs/013-keyed-provider-resolution/requirements.md` Req. 7              | Criteria 7.1–7.7: the word `drivers`, and the Port Type naming gate                                                                                                               |
| `apps/academorix/docs/src/plans/driver-packages.mdx:100-135`                                 | The one file structure: `core/`, `drivers/<key>/`, root export binds nothing                                                                                                      |
| `apps/academorix/docs/src/plans/os-package-roadmap.mdx:206,216`                              | `pubsub` has `drivers/` and no manager; ADR-0007 lists it nowhere; its nearest member is `events`                                                                                 |
| `apps/academorix/docs/src/plans/os-package-roadmap.mdx:314-320`                              | `module-boundary.md` and `not-built-yet.md` govern a different repository                                                                                                         |
| `ls packages/os/container/src/` + `grep defineKeyed`                              | No `keyed/` directory; the verb exists only in two doc comments                                                                                                                   |
| `pnpm-workspace.yaml` catalogs                                                    | No `@nestjs/*`, Redis, NATS, Kafka, AMQP or MQTT entry                                                                                                                            |
| `packages/os/cache/package.json`, `turbo.jsonc`                                   | The conforming manifest shape and the `tier:lib` tag a driver package carries                                                                                                     |
| Reference `src/nest-pubsub.module.ts`                                             | The hand-rolled resolution, the silent `default:` fallback, the absent extension point                                                                                            |
| Reference `src/drivers/memory.driver.ts`                                          | The six port operations; the whole-channel `unsubscribe`; three swallowed catches; the `publish` monkey-patch; `isConnected()` hard-coded true                                    |
| Reference `src/services/pubsub.service.ts`                                        | The envelope shape (`event`, `data`, `metadata.timestamp`) and the non-injected `new Date()`                                                                                      |
| Reference `src/services/subscriber-loader.service.ts`                             | Prototype scanning for `@Subscribe`; `metadata.connection` read and then ignored                                                                                                  |
| Reference `src/testing/index.ts:20`                                               | The double's `subscribe` signature does not match the port's                                                                                                                      |
| Reference `manifest.json:16-20`                                                   | `order.created` in a framework-tier manifest; `dependencies: ["console"]`                                                                                                         |
| Reference `events/src/core/index.ts`                                              | `events` is `core/` plus framework entry points — an emitter, wildcard matching, `@OnEvent`, errors; no `drivers/`                                                                |
| Reference `events/src/core/interfaces/event-transport-options.interface.ts:25-51` | `IEventTransport.connect(emitter)` — a transport pushes an **external** source into the **local** emitter; named examples `websocket`, `broadcast-channel`, `sse`                 |
| Reference `pubsub/src/drivers/memory.driver.ts:4-7`                               | Its own header: "delivered synchronously within the same process … does NOT cross process boundaries" — the in-process case is the degenerate one for pub/sub, not the normal one |

## Introduction

The PubSub Package gives a caller one way to place a Message on a named Channel and one way to be invoked when a Message arrives on that Channel, and one way to change what carries the Message between them without changing a call site. It is the second member built on the driver structure ADR-0038 decided, and the first one whose reference implementation is a hand-roll rather than a base class — which is why its Discovery section is longer than its requirements.

The capability it is not is the one it is most often confused with. **Pub/sub ends where a Message leaves or enters a process; event dispatch begins where a typed Event Definition is handed to Listeners inside one process.** The evidence is in both reference packages and in ADR-0007. The reference `events` package is an in-process emitter — `EventEmitter`, wildcard listener matching, `@OnEvent` discovery — whose one outward-facing seam is `IEventTransport.connect(emitter)`, documented as an _external event source_ that pushes into the local emitter. The reference `pubsub` package has no emitter, no listener ordering, no `once`, and a Port Type that is a connection: publish, subscribe, pattern-subscribe, unsubscribe, disconnect, connection state. ADR-0007 gives `events` "bus, publisher, subscriber, transport, serialisation, retry, idempotency" — so the PubSub Package **is the transport that charter names**, and is not a second bus beside it. The dependency direction follows: an event-dispatch member may consume the PubSub Port Type; the PubSub Package declares nothing about an Event Definition, a Listener, retry or idempotency. Requirement 11 makes that checkable, and this document does not claim it both ways.

**Users.**

- **Consumer Author** — writes the code that publishes Messages and registers Subscriptions.
- **Composition Author** — declares which Driver answers, supplies its configuration, and closes it.
- **Driver Author** — writes a Driver for a broker this spec does not ship.
- **Reviewer** — checks this member against the archetype and against the `events` boundary.

**Business outcome.** Two pieces of code can learn about each other's work without one calling the other, and the decision about what carries the Message between them becomes a configuration change rather than a rewrite.

**In scope.** Publication and delivery on a Channel; Subscription registration and release; Pattern Subscriptions; the Message Envelope and its identity and instant; Subscription Handler failure reporting; Connection State and close; Channel Prefixing; the Channel Descriptor two members share; the Memory Driver and the Null Driver; driver selection through the keyed binding; how a Driver Configuration names a credential without carrying one; the member's conformance to this repository's terms.

**Out of scope.**

- **Any broker Driver — Redis, NATS, Kafka, AMQP, MQTT.** Each needs an external dependency, a catalog entry and a running process, and criterion 14.5 requires the suite to need no process but the test runner. Revive as its own spec when the first consumer names a broker.
- **The event-dispatch capability** — an Event Definition, ordered in-process Listeners, `once`, listener discovery by decorator, serialisation, delivery retry and idempotency. ADR-0007 assigns those to `events`; this package is the transport that charter names, and Requirement 11 gates the split. Reopening it here would produce two buses.
- **A `nestjs` entry point.** The reference's entire public surface is a Nest dynamic module. This repository declares no `@nestjs/*` catalog entry, its DI vocabulary is `@stackra/container`, and ADR-0037 Decision 5 admits only runtime adapters (which register) and framework integrations (which register nothing) — a second DI framework is neither.
- **Console commands (`pubsub:publish`, `pubsub:listen`).** The reference's two are stubs that report success without publishing anything (defect 13), and they are the sole reason its manifest declares a dependency on the console capability. `packages/os/console` exists; revive as its own spec once a real command has something to publish through.
- **A React entry point.** ADR-0037 Decision 5 admits one, and no consumer in this repository wants one today.
- **Dead-letter handling, consumer groups and delivery retry.** Each is either a broker's own semantics — and no broker Driver is in scope — or belongs to the retry/idempotency charter ADR-0007 gives `events`.
- **Decorator-driven subscriber discovery (`@Subscribe`).** The reference's loader is defect 9, and discovery is the container's concern, not this member's. Revive once a Composition Author has two instances to attach to.
- **Setting, rotating or reading any credential value.** `.agents/rules/secrets.md`: values live in the vault and are set by a human. Requirement 12 covers only how a Driver Configuration _names_ one.
- **Deciding whether this capability is a separate member or a directory inside `events`.** ADR-0007 lists no `pubsub` member. That is a placement question, and placement belongs to design; Assumption 2 routes it.

**Measurable success.** Criteria 2.3, 3.1 and 7.10 together are what "this worked" means, because they are the three defects that made the reference _appear_ to work: releasing one Subscription left the other alive, a raising handler was reported rather than swallowed, and an unrecognised Key failed at startup rather than silently becoming an in-process bus.

## Glossary

| Term                        | Definition                                                                                                                                                                                                                        |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PubSub Package              | The workspace member this spec defines, published as `@stackra/pubsub`.                                                                                                                                                           |
| PubSub Port Type            | The type the PubSub Package's Keyed Token resolves to — the contract each Driver satisfies and each Consumer Author programs against. Spec 013's Port Type, for this capability.                                                  |
| PubSub Surface              | The part of the PubSub Package's published surface through which a Consumer Author publishes a Message, registers a Subscription and releases a Subscription. The exact string used after `THE` for operation behaviour below.    |
| PubSub Instance             | The instance one Key of the PubSub Package's Keyed Provider Definition selects, within one resolver. Spec 013's Keyed Instance, for this capability.                                                                              |
| Channel                     | The named destination a Message is published to and a Subscription is registered on.                                                                                                                                              |
| Channel Name                | A non-empty string, after the removal of leading and trailing whitespace, naming one Channel. Composed of segments separated by a single separator character the PubSub Package records.                                          |
| Channel Prefix              | A string a Key Entry records, prepended to each Channel Name and each Pattern before the selected Driver sees it.                                                                                                                 |
| Channel Descriptor          | A value the PubSub Package produces from a Channel Name, carrying that Channel Name and, at the type level, the type of that Channel's Message Payload. The one value two workspace members share in order to agree on a Channel. |
| Message                     | One Message Payload published on one Channel.                                                                                                                                                                                     |
| Message Payload             | The thing a Consumer Author publishes.                                                                                                                                                                                            |
| Message Metadata            | Values a Consumer Author supplies beside the Message Payload, recorded on the Message Envelope.                                                                                                                                   |
| Message Envelope            | What a Subscription Handler is invoked with: the Channel Name, the Message Payload, the Message Metadata where any was supplied, the Publish Instant and the Message Identity.                                                    |
| Message Identity            | A string the PubSub Surface records on one Message Envelope, distinguishing that Message from each other Message the same PubSub Instance published.                                                                              |
| Publish Instant             | The instant, taken from the Instant Source, at which the PubSub Surface accepted a Message for publication.                                                                                                                       |
| Publish Acknowledgement     | The PubSub Surface's report that the selected Driver accepted a Message for delivery. Acceptance by the Driver, not delivery to a Subscription Handler.                                                                           |
| Subscription                | One Subscription Handler registered on one Channel of one PubSub Instance.                                                                                                                                                        |
| Subscription Handler        | The function a Consumer Author supplies, invoked with a Message Envelope when a Message arrives on the Channel the Subscription is registered on.                                                                                 |
| Subscription Release        | The value the PubSub Surface returns when a Subscription is registered, whose invocation ends that one Subscription.                                                                                                              |
| Pattern                     | A string matched against a Channel Name segment by segment, in which a segment may be a Wildcard Segment.                                                                                                                         |
| Wildcard Segment            | A segment of a Pattern that matches any single segment of a Channel Name.                                                                                                                                                         |
| Pattern Subscription        | One Subscription Handler registered against a Pattern rather than against one Channel Name.                                                                                                                                       |
| Delivery Failure Handler    | The function the PubSub Surface invokes with the error a Subscription Handler raised, the Channel Name and the Message Identity.                                                                                                  |
| Connection State            | Whether one PubSub Instance is open to publication and registration, or closed.                                                                                                                                                   |
| Delivery Depth Limit        | The number of nested deliveries the Memory Driver performs before rejecting a further publication raised from inside a Subscription Handler.                                                                                      |
| Driver Reach                | What the PubSub Package records for one Driver: whether that Driver delivers a Message beyond the publishing process.                                                                                                             |
| Credential Reference        | A name a Driver Configuration records, resolved to a credential value by an injected dependency the composition supplies. The Driver Configuration records the name; it does not record the value.                                |
| Instant Source              | The injected dependency the PubSub Package takes the current instant from.                                                                                                                                                        |
| Memory Driver               | The Driver the PubSub Package ships that delivers a Message to Subscriptions registered in the publishing process.                                                                                                                |
| Null Driver                 | The Driver the PubSub Package ships that accepts each publication and delivers no Message.                                                                                                                                        |
| Event Dispatch Capability   | The capability ADR-0007 assigns to the `events` member — an Event Definition, in-process Listeners, serialisation, retry and idempotency. Named here only so Requirement 11 can state the boundary.                               |
| Event Definition            | The Event Dispatch Capability's term for a declared, typed event dispatched to in-process Listeners.                                                                                                                              |
| Driver                      | Spec 013's term: the Provider Definition that produces the implementation a Key selects.                                                                                                                                          |
| Driver Configuration        | Spec 013's term: the values one Key Entry records and supplies to that Key's Driver.                                                                                                                                              |
| Key Entry                   | Spec 013's term: what one Key of a Key Table records — the Token Identity of that Key's Driver, and that Key's Driver Configuration.                                                                                              |
| Key Table                   | Spec 013's term: the mapping from each Key of a Keyed Provider Definition to that Key's Key Entry.                                                                                                                                |
| Default Key                 | Spec 013's term: the Key a Keyed Provider Definition records as the one a request supplying no Key selects.                                                                                                                       |
| Keyed Token                 | Spec 013's term: the Token a Keyed Provider Definition is registered under.                                                                                                                                                       |
| Keyed Provider Definition   | Spec 013's term: a Provider Definition whose Binding Kind is the keyed binding.                                                                                                                                                   |
| Keyed Resolution Request    | Spec 013's term: a request for the instance one named Key selects, or the Default Key's instance where the request supplies no Key.                                                                                               |
| Key Contribution            | Spec 013's term: the declaration, by one module, of one Key Entry for a Keyed Token.                                                                                                                                              |
| Host                        | Spec 004's term: the running runtime constructed from an application declaration, which builds the module graph before invoking a startup lifecycle hook.                                                                         |
| Serializable Representation | Spec 002's term: a form composed only of strings, numbers, booleans, null, arrays and plain objects.                                                                                                                              |
| Consumer Author             | The engineer or agent who publishes Messages and registers Subscriptions at a call site.                                                                                                                                          |
| Composition Author          | The engineer or agent who declares which Driver answers, supplies its Driver Configuration, and closes a PubSub Instance.                                                                                                         |
| Driver Author               | The engineer or agent who writes a Driver the PubSub Package does not ship.                                                                                                                                                       |
| Workspace Quality Gate      | The repository's combined format-check, lint, type-check, test, build and validation step, run under the task names `.agents/rules/task-vocabulary.md` fixes.                                                                     |
| Type Checker                | The TypeScript compiler as configured for this workspace, running in the `typecheck` task or in a type-level test.                                                                                                                |

## Requirements

### Requirement 1: A published Message reaches each Subscription on its Channel

**User Story:** As a Consumer Author, I want a Message I publish on a Channel to reach each Subscription registered on that Channel, so that a second piece of code can react to my work without my code calling it.

#### Acceptance Criteria

1. WHEN a Consumer Author publishes a Message on a Channel one Subscription is registered on, THE PubSub Surface SHALL invoke that Subscription's Subscription Handler once with a Message Envelope carrying a Message Payload equal to the published Message Payload.
2. WHEN a Consumer Author publishes a Message on a Channel two Subscriptions are registered on, THE PubSub Surface SHALL invoke each of those two Subscription Handlers once.
3. WHEN a Consumer Author publishes a Message on a Channel no Subscription is registered on, THE PubSub Surface SHALL return a Publish Acknowledgement and invoke no Subscription Handler.
4. WHEN a Consumer Author publishes a Message on a Channel, THE PubSub Surface SHALL return a Publish Acknowledgement after the selected Driver accepts that Message.
5. WHERE the PubSub Package records that the selected Driver delivers Messages on one Channel in publication order, WHEN a Consumer Author publishes two Messages on one Channel, THE PubSub Surface SHALL invoke each Subscription Handler registered on that Channel for those two Messages in the order the two Messages were published.
6. IF a Consumer Author supplies a Channel Name that is empty or consists only of whitespace, THEN THE PubSub Surface SHALL reject the operation with a diagnostic naming the operation.
7. IF the selected Driver rejects a Message, THEN THE PubSub Surface SHALL propagate the raised error to the publishing Consumer Author and return no Publish Acknowledgement.

### Requirement 2: A Subscription is released by its holder, and releasing one leaves the rest

**User Story:** As a Consumer Author, I want releasing my Subscription to end my Subscription and no one else's, so that two modules can listen to one Channel without one of them silencing the other.

#### Acceptance Criteria

1. WHEN a Consumer Author registers a Subscription on a Channel, THE PubSub Surface SHALL return a Subscription Release for that Subscription.
2. WHEN a Consumer Author invokes a Subscription Release, THE PubSub Surface SHALL invoke that Subscription's Subscription Handler no further times for Messages published after that invocation.
3. WHILE two Subscriptions are registered on one Channel, WHEN a Consumer Author invokes the Subscription Release of one of those two Subscriptions, THE PubSub Surface SHALL invoke the remaining Subscription's Subscription Handler once for each Message published on that Channel afterwards.
4. WHEN a Consumer Author invokes one Subscription Release twice, THE PubSub Surface SHALL release that Subscription once and raise no error.
5. WHEN a Consumer Author registers one Subscription Handler on one Channel twice, THE PubSub Surface SHALL return two Subscription Releases and invoke that Subscription Handler twice for each Message published on that Channel.
6. WHEN a Consumer Author invokes a Subscription Release for a Subscription registered on a Channel two Subscriptions are registered on, THE PubSub Surface SHALL report the remaining Subscription as registered.
7. IF a Consumer Author registers a Subscription supplying a Subscription Handler that is not a function, THEN THE PubSub Surface SHALL reject the operation with a diagnostic naming the Channel Name.

### Requirement 3: A Subscription Handler that raises is reported, and the Channel keeps working

**User Story:** As a Consumer Author, I want an error raised inside my Subscription Handler to reach someone, so that a permanently failing handler is distinguishable from a working one.

#### Acceptance Criteria

1. IF a Subscription Handler raises an error, THEN THE PubSub Surface SHALL invoke the Delivery Failure Handler with that error, the Channel Name and the Message Identity.
2. IF a Subscription Handler raises an error, THEN THE PubSub Surface SHALL invoke each remaining Subscription Handler registered on that Channel for that Message.
3. IF a Subscription Handler raises an error, THEN THE PubSub Surface SHALL report that Subscription as registered.
4. THE PubSub Package SHALL record a Delivery Failure Handler that the PubSub Surface invokes where a Composition Author supplies none.
5. WHEN a Subscription Handler returns a promise, THE PubSub Surface SHALL await that promise before reporting the Message as delivered to that Subscription.
6. IF a Subscription Handler's returned promise rejects, THEN THE PubSub Surface SHALL invoke the Delivery Failure Handler with the rejection reason, the Channel Name and the Message Identity.
7. IF the Delivery Failure Handler raises an error, THEN THE PubSub Surface SHALL invoke each remaining Subscription Handler registered on that Channel for that Message.
8. IF a Subscription Handler raises an error, THEN THE PubSub Surface SHALL return a Publish Acknowledgement to the publishing Consumer Author.

### Requirement 4: A Pattern Subscription matches a Channel Name segment by segment

**User Story:** As a Consumer Author, I want to register one Subscription Handler against a family of Channel Names, so that a new Channel in that family reaches my code without a second registration.

#### Acceptance Criteria

1. WHEN a Consumer Author registers a Pattern Subscription with a Pattern whose every segment is a literal, THE PubSub Surface SHALL invoke that Pattern Subscription's Subscription Handler for a Message published on the Channel whose Channel Name equals that Pattern.
2. WHEN a Consumer Author registers a Pattern Subscription with a Pattern recording a Wildcard Segment, THE PubSub Surface SHALL invoke that Pattern Subscription's Subscription Handler for a Message published on a Channel whose Channel Name records the same segment count and equal literal segments.
3. WHEN a Consumer Author registers a Pattern Subscription with a Pattern recording a Wildcard Segment, THE PubSub Surface SHALL invoke no Subscription Handler of that Pattern Subscription for a Message published on a Channel whose Channel Name records a different segment count.
4. WHEN the PubSub Surface invokes a Pattern Subscription's Subscription Handler, THE PubSub Surface SHALL supply a Message Envelope recording the Channel Name the Message was published on.
5. WHEN a Consumer Author registers a second Pattern Subscription, THE PubSub Surface SHALL deliver Messages to the first Pattern Subscription's Subscription Handler as before that registration.
6. WHILE no Pattern Subscription is registered on a PubSub Instance, WHEN a Consumer Author publishes a Message on a Channel, THE PubSub Surface SHALL invoke each Subscription Handler registered on that Channel once.
7. WHEN a Consumer Author publishes a Message matching both one Subscription and one Pattern Subscription, THE PubSub Surface SHALL invoke each of those two Subscription Handlers once.
8. WHEN a Consumer Author invokes the Subscription Release of a Pattern Subscription, THE PubSub Surface SHALL invoke that Pattern Subscription's Subscription Handler no further times for Messages published after that invocation.
9. IF a Consumer Author supplies a Pattern that is empty or consists only of whitespace, THEN THE PubSub Surface SHALL reject the operation with a diagnostic naming the operation.

### Requirement 5: The Message Envelope is what crosses the boundary

**User Story:** As a Consumer Author whose Subscription Handler runs in a different process from my publisher, I want one described envelope to arrive, so that what I receive does not depend on which Driver carried it.

#### Acceptance Criteria

1. THE PubSub Surface SHALL compose a Message Envelope from the Channel Name, the Message Payload, the Publish Instant and the Message Identity.
2. WHEN a Consumer Author publishes a Message, THE PubSub Surface SHALL record that Message's Publish Instant from the Instant Source.
3. WHEN a Consumer Author publishes two Messages on one PubSub Instance, THE PubSub Surface SHALL record two Message Identities that are not equal.
4. THE PubSub Surface SHALL compose a Message Envelope only from values with a Serializable Representation.
5. WHERE a Consumer Author supplies Message Metadata, THE PubSub Surface SHALL record that Message Metadata on the Message Envelope.
6. IF a Consumer Author publishes a Message Payload that has no Serializable Representation, THEN THE PubSub Surface SHALL reject the operation with a diagnostic naming the Channel Name.
7. IF a Consumer Author supplies Message Metadata that has no Serializable Representation, THEN THE PubSub Surface SHALL reject the operation with a diagnostic naming the Channel Name.
8. WHEN the PubSub Surface delivers a Message Envelope to two Subscription Handlers, THE PubSub Surface SHALL supply a Message Envelope recording one Message Identity to both Subscription Handlers.

### Requirement 6: Connection State is reported, and a closed PubSub Instance says so

**User Story:** As a Composition Author shutting an application down, I want a closed PubSub Instance to report itself closed and to refuse work, so that a publish after shutdown is an error rather than a silent discard.

#### Acceptance Criteria

1. THE PubSub Surface SHALL report a Connection State for the selected PubSub Instance.
2. WHEN a Composition Author closes a PubSub Instance, THE PubSub Surface SHALL release each Subscription registered on that PubSub Instance.
3. WHEN a Composition Author closes a PubSub Instance, THE PubSub Surface SHALL report that PubSub Instance's Connection State as closed.
4. IF a Consumer Author publishes a Message on a PubSub Instance whose Connection State is closed, THEN THE PubSub Surface SHALL reject the operation with a diagnostic naming that PubSub Instance's Key.
5. IF a Consumer Author registers a Subscription on a PubSub Instance whose Connection State is closed, THEN THE PubSub Surface SHALL reject the operation with a diagnostic naming that PubSub Instance's Key.
6. WHEN the Host disposes the composition, THE PubSub Surface SHALL close each PubSub Instance that composition resolved.
7. WHEN a Composition Author closes one PubSub Instance twice, THE PubSub Surface SHALL close that PubSub Instance once and raise no error.
8. WHILE a PubSub Instance's Connection State is closed, WHEN a Consumer Author invokes a Subscription Release returned by that PubSub Instance, THE PubSub Surface SHALL raise no error.

### Requirement 7: A Driver is selected by Key, and the member's shape is the archetype's

**User Story:** As a Composition Author, I want to choose what carries a Message by naming a Key in configuration, so that moving from an in-process bus to a broker changes no call site — and so that a Key nothing answers is a startup failure rather than a working bus that crosses no boundary.

#### Acceptance Criteria

1. THE PubSub Package SHALL publish one Keyed Provider Definition whose Keyed Token resolves to the PubSub Port Type.
2. THE PubSub Package SHALL record one Key Entry for the Memory Driver and one Key Entry for the Null Driver in that Keyed Provider Definition's Key Table.
3. THE PubSub Package SHALL declare the PubSub Port Type within the PubSub Package.
4. THE PubSub Package SHALL name the PubSub Port Type for the capability the PubSub Port Type describes.
5. THE PubSub Package SHALL record the Memory Driver's Key as the Default Key.
6. THE PubSub Package SHALL place the Memory Driver and the Null Driver in a directory named `drivers`.
7. THE PubSub Package's root entry point SHALL publish the PubSub Port Type, the Keyed Token, the published types and the errors.
8. IF the PubSub Package's root entry point registers an implementation of the PubSub Port Type, THEN THE Workspace Quality Gate SHALL report a failure naming that entry point.
9. WHERE a Composition Author contributes a Key Entry for the PubSub Package's Keyed Token from a second module, THE Host SHALL select that Key Entry's Driver for that Key.
10. IF a Keyed Resolution Request names a Key the composition records no Key Entry for, THEN THE Host SHALL report a failure naming that Key and the Keys the composition records.
11. IF a published symbol of the PubSub Package names the set the Key Table selects among with a word other than `drivers`, THEN THE Workspace Quality Gate SHALL report a failure naming that symbol.

### Requirement 8: The Memory Driver delivers inside one process, and says so

**User Story:** As a Composition Author, I want the in-process Driver to declare that it reaches one process, so that selecting it in production is a visible choice rather than a silent one.

#### Acceptance Criteria

1. WHEN a Consumer Author publishes a Message through the Memory Driver, THE Memory Driver SHALL deliver that Message to each Subscription registered on that Channel in the publishing process.
2. THE PubSub Package SHALL record a Driver Reach for each Driver the PubSub Package ships.
3. THE PubSub Package SHALL record the Memory Driver's Driver Reach as the publishing process.
4. WHEN a Consumer Author releases the last Subscription registered on a Channel through the Memory Driver, THE Memory Driver SHALL release the storage that Channel's Subscriptions occupied.
5. WHEN a Composition Author closes a Memory Driver, THE Memory Driver SHALL release the storage each Subscription occupied.
6. WHILE two PubSub Instances select the Memory Driver under two Keys, WHEN a Consumer Author publishes a Message on one of those two PubSub Instances, THE Memory Driver SHALL invoke no Subscription Handler registered on the other PubSub Instance.
7. THE Memory Driver SHALL take a Delivery Depth Limit from its Driver Configuration.
8. WHILE the count of nested deliveries equals the Delivery Depth Limit, IF a Subscription Handler publishes a further Message, THEN THE Memory Driver SHALL reject that publication with a diagnostic naming the Channel Name and the Delivery Depth Limit.
9. WHERE a Key Entry for the Memory Driver records no Delivery Depth Limit, THE Memory Driver SHALL take the Delivery Depth Limit the PubSub Package records as its default.
10. IF a Composition Author supplies a Delivery Depth Limit that is not an integer greater than zero, THEN THE Memory Driver SHALL reject the Driver Configuration with a diagnostic naming the supplied Delivery Depth Limit.

### Requirement 9: The Null Driver accepts each publication and delivers nothing

**User Story:** As a Consumer Author writing a test, I want a Driver that accepts each publication and delivers nothing, so that code paths exercising the PubSub Surface run without a broker and without being skipped.

#### Acceptance Criteria

1. WHEN a Consumer Author publishes a Message through the Null Driver, THE Null Driver SHALL return a Publish Acknowledgement and invoke no Subscription Handler.
2. WHEN a Consumer Author registers a Subscription through the Null Driver, THE Null Driver SHALL return a Subscription Release.
3. WHEN a Consumer Author registers a Pattern Subscription through the Null Driver, THE Null Driver SHALL return a Subscription Release and invoke no Subscription Handler.
4. WHEN a Consumer Author invokes a Subscription Release returned by the Null Driver, THE Null Driver SHALL raise no error.
5. WHILE a Composition Author has not closed the Null Driver, THE Null Driver SHALL report a Connection State of open.
6. THE PubSub Package SHALL record the Null Driver's Driver Reach as no process.

### Requirement 10: A Channel Name reaches its Driver namespaced by configuration alone

**User Story:** As a Composition Author running two PubSub Instances against one broker, I want each Instance's Channels kept apart by configuration, so that one Instance's Message is not delivered to the other's Subscriptions.

#### Acceptance Criteria

1. WHERE a Key Entry records a Channel Prefix, THE PubSub Surface SHALL prepend that Channel Prefix to each Channel Name before the selected Driver publishes on that Channel or registers a Subscription on that Channel.
2. WHERE a Key Entry records a Channel Prefix, THE PubSub Surface SHALL prepend that Channel Prefix to each Pattern before the selected Driver registers a Pattern Subscription.
3. WHERE a Key Entry records a Channel Prefix, THE PubSub Surface SHALL record each Message Envelope's Channel Name without that Channel Prefix.
4. WHERE two Key Entries record different Channel Prefixes and name one Driver, WHEN a Consumer Author publishes a Message on one of those two PubSub Instances, THE PubSub Surface SHALL invoke no Subscription Handler registered on the other PubSub Instance for that Channel Name.
5. THE PubSub Package SHALL take each Channel Prefix from a Driver Configuration.
6. IF a Key Entry records a Channel Prefix that is not a string, THEN THE PubSub Package SHALL reject the Driver Configuration with a diagnostic naming that Key.

### Requirement 11: Two members agree on a Channel without importing each other, and pub/sub stops where event dispatch begins

**User Story:** As a Reviewer, I want the one value two members share about a Channel to be an inert descriptor, and I want this member to carry no in-process dispatch, so that pub/sub and event dispatch remain one capability each rather than two halves of both.

#### Acceptance Criteria

1. THE PubSub Package SHALL publish a Channel Descriptor recording a Channel Name and, at the type level, the type of that Channel's Message Payload.
2. THE PubSub Package SHALL compose a Channel Descriptor only from values with a Serializable Representation.
3. IF a Consumer Author publishes through a Channel Descriptor a Message Payload whose type is not that Channel Descriptor's Message Payload type, THEN THE Type Checker SHALL report an error naming that Channel Descriptor.
4. WHEN a Consumer Author registers a Subscription through a Channel Descriptor, THE PubSub Package SHALL type that Subscription Handler's Message Envelope with that Channel Descriptor's Message Payload type.
5. WHEN two workspace members reference one Channel Descriptor against one PubSub Instance, THE PubSub Surface SHALL deliver a Message one of those two members publishes to a Subscription the other member registers.
6. THE PubSub Package SHALL publish operations that place a Message on a Channel, register a Subscription on a Channel, register a Pattern Subscription, release a Subscription, report a Connection State and close a PubSub Instance.
7. IF the PubSub Package publishes an operation that registers a Listener for an Event Definition, THEN THE Workspace Quality Gate SHALL report a failure naming that operation.
8. THE PubSub Package SHALL declare no dependency on a member of the Event Dispatch Capability.

### Requirement 12: A Driver Configuration names a credential; the PubSub Package holds none

**User Story:** As a Reviewer, I want a broker Driver's credentials to arrive by reference from the composition, so that no credential value can reach a file, a test, a fixture, a diagnostic or a log in this member.

#### Acceptance Criteria

1. THE PubSub Package SHALL take each broker connection value a Driver requires from that Driver's Driver Configuration.
2. WHERE a Driver Configuration records a Credential Reference, THE PubSub Package SHALL resolve that Credential Reference through an injected dependency the composition supplies.
3. THE PubSub Package SHALL obtain each credential value a Driver uses from an injected dependency.
4. IF the PubSub Package produces a diagnostic naming a Driver Configuration, THEN THE PubSub Package SHALL report each Credential Reference by name and report no resolved credential value.
5. THE Memory Driver SHALL require no Credential Reference.
6. THE Null Driver SHALL require no Credential Reference.

### Requirement 13: The member joins the workspace on this repository's terms

**User Story:** As a Reviewer, I want this member scheduled, versioned and shaped the way every other member is, so that the driver packages after it inherit a conforming shape.

#### Acceptance Criteria

1. THE PubSub Package SHALL define the task names `build`, `typecheck`, `lint`, `test`, `format`, `format:check` and `clean` in its manifest.
2. THE PubSub Package SHALL reference each JavaScript dependency version through a catalog entry.
3. THE PubSub Package SHALL declare the `platform` archetype in its manifest.
4. THE PubSub Package SHALL carry the `tier:lib` tag in its Turborepo member configuration.
5. THE PubSub Package SHALL publish its capability from the `"."` entry point.
6. THE PubSub Package SHALL record in its `AGENTS.md` the word `drivers` and the reason that word was chosen.
7. IF the PubSub Package's manifest records a literal version string for a dependency, THEN THE Workspace Quality Gate SHALL report a failure naming that dependency.
8. IF a module within the PubSub Package records a product name, a brand name, a project identifier or a business Channel Name, THEN THE Workspace Quality Gate SHALL report a failure naming that module.

## Non-Functional Requirements

### Requirement 14: Verification, determinism and dependency cost

**User Story:** As a Reviewer, I want the suite to prove delivery, release and failure reporting without starting a broker or waiting on a clock, so that a green run means what it says.

#### Acceptance Criteria

1. WHEN a maintainer runs the repository's verify command, THE Workspace Quality Gate SHALL report the PubSub Package's `format:check`, `lint`, `typecheck`, `test` and `build` tasks as passing.
2. THE PubSub Package SHALL take the current instant from an injected Instant Source.
3. WHEN a test advances the injected Instant Source and a Consumer Author publishes a Message, THE PubSub Surface SHALL record the advanced instant as that Message's Publish Instant without the test suspending.
4. THE PubSub Package SHALL declare no external runtime dependency.
5. WHEN a maintainer runs the PubSub Package's test task, THE PubSub Package's tests SHALL complete without a process other than the test runner.
6. THE PubSub Package SHALL publish a type-level assertion that a Subscription Handler registered through a Channel Descriptor receives that Channel Descriptor's Message Payload type.
7. THE PubSub Package SHALL publish a testing double that satisfies the PubSub Port Type.
8. WHEN a maintainer runs the PubSub Package's `typecheck` task, THE Type Checker SHALL resolve each identifier the PubSub Package's entry points export.

## Assumptions

Recorded in place of questions, for correction in one pass:

1. **This spec is written against `defineKeyed` and `contributeKeys` as spec 013 designs them, and neither exists.** `packages/os/container/src/` has no `keyed/` directory; the verb appears only in two TSDoc comments. Requirement 7 is the requirement that depends on it, and criteria 7.9, 7.10 and 7.11 are the individual criteria that cannot be implemented before spec 013 lands; criteria 10.1–10.6, 8.7–8.10 and 12.1–12.2 depend on the Key Entry / Driver Configuration shape spec 013 fixes. Requirements 1 through 6, 9, 11, 13 and 14 constrain the PubSub Port Type, the Message Envelope and the two Drivers, which are ordinary TypeScript and buildable today. The practical consequence is that the task plan orders Requirement 7 last.
2. **This spec assumes the capability is its own member at `packages/os/pubsub`, and ADR-0007 does not list one.** ADR-0007 gives `events` the word _transport_, and the roadmap records the `pubsub`→`events` mapping as an inference rather than a ruling. Requirement 11 settles the _behavioural_ boundary — pub/sub carries a Message between processes; event dispatch hands an Event Definition to in-process Listeners — which holds whichever way placement goes. Placement itself is design's, and `architecture-guardian` should answer it before task 1: either ADR-0007 gains a `pubsub` row, or this member becomes `events/`'s transport half under a `@stackra/events` scope with these criteria unchanged.
3. **This spec's number 017 collides with the roadmap's.** `apps/academorix/docs/src/plans/os-package-roadmap.mdx:229` assigns 017 to `orm` and folds pub/sub into spec 019. The number was fixed by the dispatching instruction and is treated as permanent per `spec-new` Step 2.5; the roadmap's spec ladder is the document that needs reconciling, not this directory name.
4. **A Channel Name's segment separator is a single character the PubSub Package records, and this spec names no character.** The reference splits on `.` (`memory.driver.ts:110-111`). Requirement 4 is written in terms of segments so the choice belongs to design.
5. **A Wildcard Segment matches exactly one segment, and no multi-segment wildcard is in scope.** The reference's `matchesGlob` requires equal segment counts (`memory.driver.ts:113`); criterion 4.3 makes that explicit rather than inheriting it silently. A trailing multi-segment wildcard is a common broker feature and is a candidate for its own criterion if a consumer needs one.
6. **The default Delivery Depth Limit is deferred to design** — criterion 8.9 requires one to exist and names no number. The reference offers no precedent, because it has no limit and no protection against a handler that republishes onto its own Channel.
7. **`publish` reports acceptance by the Driver, not delivery to a subscriber.** Criterion 1.4 says so deliberately: a broker Driver cannot know how many subscribers eventually ran, so a delivery count in the return value would be truthful for the Memory Driver and a lie for every other Driver.
8. **The Delivery Failure Handler is supplied by the Composition Author, with a package default (criterion 3.4).** No logging capability exists in this repository — ADR-0007's `logger` is unbuilt — so this spec does not require the default to log, only to exist and to be invoked.

## Amendments

### Amendment 1 — the typed events layer

**Recorded 2026-09-25, authorised by the repository owner under ADR-0055 Decision 2.** Requirements 1–14 above are unchanged in number and text. Where they say "PubSub Package" they mean the Events Package's `./transport` entry point, and Assumption 2 is resolved by ADR-0055: the member is `packages/os/events` (`@stackra/events`), not `packages/os/pubsub`. Requirement 11's boundary still holds, now **inside** one member: the transport entry point knows nothing about Event Definitions, and the typed layer is built on top of the transport. Requirements 15–25 below are the typed layer.

#### Intake (Amendment 1)

**Problem:** The transport moves an untyped Message between a publisher and a Subscription Handler. It does not say what a Message means, which version of that meaning a publisher sent, or whether the Message Payload matches that meaning. It gives a handler no way to receive the dependencies it needs without a global lookup, and it gives a publisher inside a database transaction no way to hold a Message back until that transaction commits. The reference `events` package answered each of these in a way that hid failures. Its synchronous `emit` swallows every listener error. `emitAsync` turns a raised error into an `undefined` result. The subscriber loader suppresses handler errors by default. Its after-commit buffer is one list shared by every transaction on the emitter.

**Risk class:** standard. The amendment adds a published API and several interacting behaviours: validation, handler composition, retry, idempotency and after-commit publication. Idempotency and the after-commit guarantee affect data integrity, but no money, credential or personal data passes through this member. The one silent-loss case that remains, a process ending between commit and publication, is out of scope below with its reason. It is not left to the risk class.

**Lifecycle path:** full spec, both review gates. The amendment is designed together with Requirements 1–14 in one `design.md`.

#### Discovery (Amendment 1)

**Current behaviour.** Nothing in this repository defines, publishes or handles a typed event. `packages/os/` has no `events` directory. `defineEvent` appears only in ADR-0037's verb table, as a **Definition verb** ("inert data a compiler or registry reads; never resolved"). ADR-0037's Consequences add that "a `defineEvent` that captured a handler function … is not conformant under this ADR".

**Defects in the reference `events` package**, each read in source at `/Users/akouta/Projects/old/!New Folder With Items/New Folder With Items/events/src/core/`:

| #   | Defect                                                                                                                                                                                                                                                                             | Where                                                  | Closed by           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------- |
| E1  | **Synchronous `emit` swallows every listener error.** It uses `catch { /* Listener errors are swallowed */ }`.                                                                                                                                                                     | `services/event-emitter.service.ts:190-210`            | Criteria 18.4, 19.2 |
| E2  | **`emitAsync` turns a raised error into `undefined`.** It uses `catch { results.push(undefined) }`, so a failed listener cannot be told apart from one that returned nothing.                                                                                                      | `services/event-emitter.service.ts:222-238`            | Criterion 18.4      |
| E3  | **Decorated handlers suppress errors by default.** `safeInvoke` reads `options?.suppressErrors ?? true` and returns `undefined`.                                                                                                                                                   | `services/event-subscribers-loader.service.ts:205-218` | Criterion 18.4      |
| E4  | **Handlers are found by scanning every provider's prototype** for `@OnEvent` metadata. The set of handlers is whatever the scan happened to reach.                                                                                                                                 | `services/event-subscribers-loader.service.ts`         | Criteria 17.1, 17.2 |
| E5  | **The after-commit buffer is one list per emitter, not one per transaction.** `emitAfterCommit` pushes onto a single `pendingTransactionalEvents` array. `discardPendingEvents` clears all of it, so rolling back one transaction discards events a concurrent transaction staged. | `services/event-emitter.service.ts:311`, `:338-365`    | Criteria 22.3, 22.4 |
| E6  | **Events have no version and no payload contract.** An event is a string or a symbol with `...args`, so a payload shape change is invisible to every consumer.                                                                                                                     | `services/event-emitter.service.ts:190`, `:338`        | Requirements 15, 16 |

**Repository topology.** `packages/os/pipeline` (`@stackra/pipeline`) exists and exports `createPipeline`, `extendPipeline`, `Pipeline<P, R>` with `run(passable, destination, { signal, cleanup, onDiagnostic })`, `StageFunction<P, R> = (passable, context, next)`, and `LabelledStage` (`packages/os/pipeline/src/core/types/`). `packages/os/schema` (`@stackra/schema`) exports `defineSchema`, the inert `SchemaDefinition`, and at `./validation` `validate(schema, candidate)`, which returns a `ValidationReport` whose violations each carry a `FieldPath`. `SchemaDefinition` has no payload-type inference. `packages/os/console`'s spec 030 design declares module-contributed handlers with `defineConsoleCommand({ inject, handle })`, which yields a serializable structure and a factory provider. That is the model Requirement 17 follows.

**Dependencies.** `@stackra/pipeline` and `@stackra/schema` are workspace members, referenced as `workspace:*`. No catalog entry is added.

**Ownership.** `architecture-guardian` owns the typed/transport boundary (criterion 25.2) and the Encore boundary (Requirement 24). `package-steward` owns the entry points (criterion 25.1). The spec 012 compiler's author owns the topic and subscription emission that Requirement 24 makes possible.

**Constraints.** ADR-0055 Decisions 2 and 3. ADR-0037 (`defineEvent` is a Definition verb). ADR-0052 (`pipeline`). ADR-0033 and ADR-0039 (Encore owns production pub/sub, and Encore-provisioned resources are not modelled at run time). Spec 012 Requirement 10 and its design's answer to OQ 2, which says a generated service artefact contains no topic declaration today (`.agents/specs/012-definition-compiler/design.md:1934-1940`). Assumption A3 below records this.

**Sources.**

| Source                                                                       | What it established                                                                                            |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0055-crypto-and-events-consolidation.md`                  | The member, the two layers, the Pipeline-based delivery, the outbox, and that the compiler emits Encore wiring |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md:94`, `:267`         | `defineEvent` is a Definition verb; a captured handler function is non-conformant                              |
| `packages/os/pipeline/src/core/types/*.ts`                                   | The `Pipeline`, `StageFunction`, `RunOptions` and `LabelledStage` shapes                                       |
| `packages/os/schema/src/validation/validate.ts`, `validation-report.type.ts` | `validate(schema, candidate)` and violation paths                                                              |
| `.agents/specs/030-console-commands/design.md:282-456`                       | The declared-handler model and duplicate rejection across modules                                              |
| `.agents/specs/012-definition-compiler/design.md:1934-1940`                  | No compiler template has a topic or subscription slot today                                                    |
| Reference `events/src/core/services/event-emitter.service.ts`                | Defects E1, E2, E5, E6                                                                                         |
| Reference `events/src/core/services/event-subscribers-loader.service.ts`     | Defects E3, E4                                                                                                 |

#### Introduction (Amendment 1)

The typed layer gives an event a name, a version and a payload contract, and it keeps that declaration inert so that a compiler can read it without running anything. A publisher hands the Typed Events Surface a payload for an Event Definition. The payload is checked against the contract before any Driver sees a Message. A module declares its Event Handlers the same way it declares any other provider, with the dependencies they need. Every delivery runs through one Delivery Pipeline, where retry, idempotency and tracing are ordinary stages. A handler error either succeeds on a later attempt or reaches the Delivery Failure Handler as the same error object. It is never turned into `undefined`. A publisher inside a transaction stages its events in an Outbox, which publishes them if that transaction commits and discards them if it rolls back.

**Users.**

- **Event Author**: declares an Event Definition.
- **Consumer Author**: the same role as in Requirements 1–14. Publishes through an Event Definition or through the Outbox.
- **Handler Author**: declares an Event Handler in a module.
- **Composition Author**: the same role as in Requirements 1–14. Chooses the Delivery Stages and supplies the Transaction Scope.
- **Reviewer**: the same role as in Requirements 1–14.

**Business outcome.** Changing an event's meaning requires a new version that consumers can see, and a handler failure or a rolled-back transaction can no longer cause events to be silently lost or silently published.

**In scope.** Event Definitions, validated publication, declared Event Handlers with injected dependencies, the Delivery Pipeline and its Retry, Idempotency and Tracing Stages, the Outbox, local in-process delivery over the Memory Driver, the information the Compiler reads to emit Encore wiring, and the new surface's conformance to this repository's terms.

**Out of scope (Amendment 1).**

- **React hooks (`useEvent`, `useEmit`).** ADR-0037 Decision 5 admits a React entry point, and no consumer in this repository wants one. A browser subscriber is a separate transport question.
- **A Nest module.** This repository has no `@nestjs/*` catalog entry, and Requirements 1–14 already exclude one for the same reason.
- **An `@OnEvent` decorator.** A decorator would be sugar over Requirement 17's declaration, and scanning providers for it is defect E4. It can be added later on top of `defineEventHandler`, once a Handler Author asks for it.
- **Redis, Kafka and other broker Drivers.** ADR-0055 places them behind the Driver seam, to be added when a consumer exists. Criterion 14.5 requires a test suite with no process other than the test runner.
- **`event:list` and `event:replay` console commands.** The reference's commands depend on a registry this amendment does not build. They can be added as `packages/os/console` commands once the Handler Table has a consumer.
- **A durable outbox, where a Staged Publication survives a process that ends between commit and publication.** A durable outbox needs a store written in the same database transaction, and this repository has no `orm` member. It can be added as an Outbox Store Driver when the `orm` spec lands. Assumption A2 records the gap.
- **Payload upcasting between Event Versions.** Two versions are two Event Definitions (criterion 24.1), and converting one into the other is a consumer's decision. It can be added once a consumer has two live versions.
- **Dead-letter storage.** A delivery whose retries are exhausted reaches the Delivery Failure Handler (criterion 18.4). Where the failure goes after that is the composition's choice.
- **Emitting Encore `Topic`/`Subscription` declarations.** That output belongs to the Compiler (spec 012). This amendment only requires that the declarations can be read (Requirement 24).

**Measurable success.** Criteria 18.4, 22.4 and 16.4 together define success. A handler error reaches the Delivery Failure Handler as the error object the handler raised, rolling back one Transaction Scope leaves another scope's Staged Publications intact, and a payload that violates its Payload Schema produces no Message.

#### Glossary (Amendment 1)

These terms add to the Glossary above. Where a term above is refined, the refinement is marked, and it does not contradict the term above.

| Term                       | Definition                                                                                                                                                                                                                                              |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Events Package             | The workspace member `packages/os/events`, published as `@stackra/events`. Its `./transport` entry point is what Requirements 1–14 call the PubSub Package.                                                                                             |
| Typed Events Surface       | The part of the Events Package's published surface through which an Event Author defines an Event Definition, a Consumer Author publishes through one, and a Handler Author declares an Event Handler. This is the exact string used after `THE` below. |
| Event Definition (refined) | An inert value recording one Event Name, one Event Version and one Payload Schema. The Typed Events Surface produces it. It carries no function.                                                                                                        |
| Event Name                 | A non-empty string naming what happened, made of segments separated by the Channel Name separator. It contains no empty segment.                                                                                                                        |
| Event Version              | An integer greater than zero. Together with the Event Name it identifies one Event Definition.                                                                                                                                                          |
| Payload Schema             | A Schema Definition (spec 010) describing the Event Payload that an Event Definition admits.                                                                                                                                                            |
| Event Payload              | The value a Consumer Author publishes through an Event Definition.                                                                                                                                                                                      |
| Payload Violation          | One reason an Event Payload fails its Payload Schema. It records the path to the offending value and the kind of failure.                                                                                                                               |
| Event Channel Name         | The Channel Name the Typed Events Surface derives from an Event Definition's Event Name and Event Version.                                                                                                                                              |
| Event Handler Declaration  | The value a module contributes to declare one Event Handler. Its structure records an Event Definition's Event Name and Event Version and a Handler Name. Its implementation holds a dependency list and a handler factory.                             |
| Handler Name               | A non-empty string naming one Event Handler Declaration among the declarations for one Event Definition.                                                                                                                                                |
| Event Handler              | The function a handler factory returns after receiving its injected dependencies. It is invoked with an Event Delivery.                                                                                                                                 |
| Event Delivery             | What an Event Handler receives: the Event Definition's Event Name and Event Version, the Event Payload, the Message Identity, the Publish Instant and the Attempt Number.                                                                               |
| Handler Table              | The set of Event Handler Declarations that the modules of one composition contribute.                                                                                                                                                                   |
| Delivery Pipeline          | The one `@stackra/pipeline` Pipeline that each delivery of a Message to a Subscription Handler runs through within one PubSub Instance.                                                                                                                 |
| Delivery Stage             | One stage of a Delivery Pipeline.                                                                                                                                                                                                                       |
| Retry Stage                | The Delivery Stage the Events Package ships that invokes a delivery again after the delivery raises an error.                                                                                                                                           |
| Attempt Number             | The 1-based count of invocations of one Event Handler for one Message.                                                                                                                                                                                  |
| Attempt Limit              | The highest Attempt Number the Retry Stage makes for one Message and one Event Handler.                                                                                                                                                                 |
| Idempotency Stage          | The Delivery Stage the Events Package ships that skips a delivery the Idempotency Record Store records as processed.                                                                                                                                    |
| Idempotency Record Store   | The injected dependency that records and reports Processed Records.                                                                                                                                                                                     |
| Processed Record           | The record that one Message Identity has been handled by one Handler Name.                                                                                                                                                                              |
| Tracing Stage              | The Delivery Stage the Events Package ships that reports each delivery's start and outcome to the Trace Recorder.                                                                                                                                       |
| Trace Recorder             | The injected dependency the Tracing Stage reports to.                                                                                                                                                                                                   |
| Transaction Scope          | A unit of work that the composition supplies and that ends exactly once, either by committing or by rolling back.                                                                                                                                       |
| Outbox                     | The part of the Typed Events Surface that holds Staged Publications for one Transaction Scope and publishes or discards them when that Transaction Scope ends.                                                                                          |
| Staged Publication         | One Event Definition and one validated Event Payload, held by the Outbox for one Transaction Scope.                                                                                                                                                     |
| Outbox Failure Handler     | The function the Outbox invokes with the error and the Event Name when a Staged Publication fails to publish after its Transaction Scope has committed.                                                                                                 |
| Compiler                   | Spec 012's Definition Compiler. It reads definitions at build time and emits artefacts.                                                                                                                                                                 |
| Event Author               | The engineer or agent who declares an Event Definition.                                                                                                                                                                                                 |
| Handler Author             | The engineer or agent who declares an Event Handler in a module.                                                                                                                                                                                        |

#### Requirements (Amendment 1)

### Requirement 15: An event is declared as inert, versioned data

**User Story:** As an Event Author, I want to declare an event's name, version and payload contract as plain data, so that a compiler can read the declaration and a consumer can see when the meaning changes.

#### Acceptance Criteria

1. WHEN an Event Author defines an event supplying an Event Name, an Event Version and a Payload Schema, THE Typed Events Surface SHALL return an Event Definition recording that Event Name, that Event Version and that Payload Schema.
2. THE Typed Events Surface SHALL compose each Event Definition only from values with a Serializable Representation.
3. IF an Event Author supplies an Event Name that is empty, consists only of whitespace, or records an empty segment, THEN THE Typed Events Surface SHALL reject the definition with a diagnostic naming the supplied Event Name.
4. IF an Event Author supplies an Event Version that is not an integer greater than zero, THEN THE Typed Events Surface SHALL reject the definition with a diagnostic naming the Event Name and the supplied Event Version.
5. IF an Event Author supplies a declaration field whose value is a function, THEN THE Typed Events Surface SHALL reject the definition with a diagnostic naming that field.

### Requirement 16: Publishing through an Event Definition validates the Event Payload first

**User Story:** As a Consumer Author, I want a payload that breaks its event's contract to be refused at the publisher, so that no subscriber anywhere receives a Message it cannot interpret.

#### Acceptance Criteria

1. WHEN a Consumer Author publishes an Event Payload through an Event Definition, THE Typed Events Surface SHALL validate that Event Payload against that Event Definition's Payload Schema before the selected Driver receives a Message.
2. WHEN a Consumer Author publishes an Event Payload that satisfies the Payload Schema, THE Typed Events Surface SHALL publish one Message on that Event Definition's Event Channel Name and return the Publish Acknowledgement.
3. IF an Event Payload fails its Payload Schema, THEN THE Typed Events Surface SHALL reject the publication with a diagnostic naming the Event Name, the Event Version and the path of each Payload Violation.
4. IF an Event Payload fails its Payload Schema, THEN THE Typed Events Surface SHALL publish zero Messages for that publication.
5. IF a Consumer Author publishes through an Event Definition an Event Payload whose type is not that Event Definition's payload type, THEN THE Type Checker SHALL report an error naming that Event Definition.

### Requirement 17: A module declares its Event Handlers, and each one receives its dependencies

**User Story:** As a Handler Author, I want to declare a handler in my module with the dependencies it needs, so that the set of handlers is exactly what modules declare and a handler never looks up a dependency itself.

#### Acceptance Criteria

1. WHEN a Handler Author declares an Event Handler supplying an Event Definition, a Handler Name, a dependency list and a handler factory, THE Typed Events Surface SHALL return an Event Handler Declaration recording that Event Name, that Event Version and that Handler Name.
2. WHEN the Host starts a composition, THE Typed Events Surface SHALL register one Subscription for each Event Handler Declaration in that composition's Handler Table.
3. WHEN the Typed Events Surface builds an Event Handler, THE Typed Events Surface SHALL invoke the handler factory with the dependencies the Event Handler Declaration lists, resolved in the contributing module.
4. WHEN a Message arrives on an Event Definition's Event Channel Name, THE Typed Events Surface SHALL invoke each Event Handler declared for that Event Definition once with an Event Delivery carrying the Event Payload.
5. IF two modules of one composition contribute Event Handler Declarations recording one Event Name, one Event Version and one Handler Name, THEN THE Typed Events Surface SHALL reject the composition with a diagnostic naming the Handler Name and both modules.
6. WHEN the Host disposes a composition, THE Typed Events Surface SHALL invoke the Subscription Release of each Subscription registered for that composition's Handler Table.

### Requirement 18: Every delivery runs through one Delivery Pipeline, and no error is swallowed

**User Story:** As a Composition Author, I want retry, idempotency and tracing to be stages of one pipeline that I choose, so that each delivery concern has a single place to live and a handler error reaches me unchanged.

#### Acceptance Criteria

1. WHEN a PubSub Instance delivers a Message to a Subscription Handler, THE PubSub Surface SHALL run that delivery through that PubSub Instance's Delivery Pipeline.
2. WHERE a Composition Author supplies no Delivery Stage, THE PubSub Surface SHALL invoke each Subscription Handler with the Message Envelope the selected Driver delivered.
3. WHEN a Composition Author constructs a PubSub Instance, THE PubSub Surface SHALL compose that PubSub Instance's Delivery Pipeline once for the lifetime of that PubSub Instance.
4. IF the Delivery Pipeline rejects a delivery, THEN THE PubSub Surface SHALL invoke the Delivery Failure Handler with the rejection reason as the identical object the Subscription Handler or Delivery Stage raised, the Channel Name and the Message Identity.

### Requirement 19: The Retry Stage makes a bounded number of attempts

**User Story:** As a Composition Author, I want a transient handler failure retried a bounded number of times, so that a brief outage heals itself and a permanent failure still ends.

#### Acceptance Criteria

1. WHERE the Delivery Pipeline includes the Retry Stage, IF an Event Handler raises an error on an Attempt Number below the Attempt Limit, THEN THE Retry Stage SHALL invoke that Event Handler again with the Attempt Number increased by one.
2. WHERE the Delivery Pipeline includes the Retry Stage, IF an Event Handler raises an error on the Attempt Number equal to the Attempt Limit, THEN THE Retry Stage SHALL reject the delivery with the error raised on that final attempt.
3. WHERE the Delivery Pipeline includes the Retry Stage, WHEN an Event Handler returns without raising, THE Retry Stage SHALL make zero further attempts for that Message and that Event Handler.
4. IF a Composition Author supplies an Attempt Limit that is not an integer from 1 to the maximum Attempt Limit the Events Package records, THEN THE Retry Stage SHALL reject the configuration with a diagnostic naming the supplied Attempt Limit.

### Requirement 20: The Idempotency Stage handles one Message once per Event Handler

**User Story:** As a Handler Author whose Driver can redeliver a Message, I want a Message my handler already processed to be skipped, so that redelivery does not repeat a side effect.

#### Acceptance Criteria

1. WHERE the Delivery Pipeline includes the Idempotency Stage, WHEN a Message reaches an Event Handler and the Idempotency Record Store holds a Processed Record for that Message Identity and that Handler Name, THE Idempotency Stage SHALL complete the delivery without invoking that Event Handler.
2. WHERE the Delivery Pipeline includes the Idempotency Stage, WHEN an Event Handler returns without raising, THE Idempotency Stage SHALL record a Processed Record for that Message Identity and that Handler Name.
3. WHERE the Delivery Pipeline includes the Idempotency Stage, IF an Event Handler raises an error, THEN THE Idempotency Stage SHALL leave the Idempotency Record Store holding no Processed Record for that Message Identity and that Handler Name.

### Requirement 21: The Tracing Stage reports each delivery and changes no outcome

**User Story:** As a Composition Author, I want each delivery's start, outcome and duration reported, so that a slow or failing handler can be identified without changing what the handler does.

#### Acceptance Criteria

1. WHERE the Delivery Pipeline includes the Tracing Stage, WHEN a delivery begins, THE Tracing Stage SHALL report a delivery start to the Trace Recorder naming the Event Name, the Event Version, the Handler Name and the Message Identity.
2. WHERE the Delivery Pipeline includes the Tracing Stage, WHEN a delivery ends, THE Tracing Stage SHALL report to the Trace Recorder the delivery's outcome and the elapsed duration measured with the Instant Source.
3. IF the Trace Recorder raises an error, THEN THE Tracing Stage SHALL settle the delivery with the outcome the delivery would have had with no Tracing Stage.

### Requirement 22: The Outbox publishes on commit and discards on rollback, one Transaction Scope at a time

**User Story:** As a Consumer Author writing inside a database transaction, I want my events published only if the transaction commits, so that no subscriber reacts to a change that was rolled back.

#### Acceptance Criteria

1. WHILE a Transaction Scope is open, WHEN a Consumer Author publishes an Event Payload through the Outbox, THE Outbox SHALL record a Staged Publication and publish zero Messages.
2. WHEN a Transaction Scope commits, THE Outbox SHALL publish each Staged Publication of that Transaction Scope in the order the Staged Publications were recorded.
3. WHEN a Transaction Scope rolls back, THE Outbox SHALL discard each Staged Publication of that Transaction Scope.
4. WHILE two Transaction Scopes are open, WHEN one of those two Transaction Scopes rolls back, THE Outbox SHALL retain each Staged Publication of the other Transaction Scope.
5. IF a Consumer Author publishes through the Outbox an Event Payload that fails its Payload Schema, THEN THE Outbox SHALL reject the publication with a diagnostic naming the path of each Payload Violation before recording a Staged Publication.
6. IF publishing a Staged Publication fails after its Transaction Scope has committed, THEN THE Outbox SHALL invoke the Outbox Failure Handler with the raised error and the Event Name.
7. IF publishing a Staged Publication fails after its Transaction Scope has committed, THEN THE Outbox SHALL publish each remaining Staged Publication of that Transaction Scope.
8. IF a Consumer Author publishes through the Outbox while no Transaction Scope is open, THEN THE Outbox SHALL reject the publication with a diagnostic naming the Event Name.

### Requirement 23: With the Memory Driver, events are delivered inside the publishing process

**User Story:** As a Consumer Author running one process, or a test, I want events handled locally without a broker, so that the typed layer can be used and tested with no infrastructure.

#### Acceptance Criteria

1. WHERE the composition selects the Memory Driver, WHEN a Consumer Author publishes an Event Payload through an Event Definition, THE Typed Events Surface SHALL invoke each Event Handler declared for that Event Definition in the publishing process.
2. WHERE the composition selects the Memory Driver, WHEN a Consumer Author publishes an Event Payload through an Event Definition, THE Typed Events Surface SHALL settle each declared Event Handler's delivery before returning the Publish Acknowledgement.

### Requirement 24: The Compiler can read everything Encore wiring needs, and nothing at run time models Encore

**User Story:** As the Compiler's author, I want the topic and subscription for each event to be derivable from inert declarations, so that Encore's `Topic` and `Subscription` are generated at build time instead of implemented as a runtime Driver.

#### Acceptance Criteria

1. WHEN two Event Definitions differ in Event Name or in Event Version, THE Typed Events Surface SHALL derive two different Event Channel Names.
2. THE Typed Events Surface SHALL derive each Event Channel Name from the Event Definition's Event Name and Event Version and from no other value.
3. THE Typed Events Surface SHALL compose each Event Handler Declaration's structure only from values with a Serializable Representation.
4. IF a module of the Events Package imports an Encore runtime module, THEN THE Workspace Quality Gate SHALL report a failure naming that module.

#### Non-Functional Requirements (Amendment 1)

### Requirement 25: The typed layer joins the member on this repository's terms

**User Story:** As a Reviewer, I want the typed layer and the transport published as separate entry points with a one-way dependency between them, so that the transport can still be used, and split out later, without the typed layer.

#### Acceptance Criteria

1. THE Events Package SHALL publish the Typed Events Surface from the `"."` entry point and the PubSub Surface from the `./transport` entry point.
2. IF a module reachable from the `./transport` entry point imports a module of the Typed Events Surface, THEN THE Workspace Quality Gate SHALL report a failure naming that module.
3. THE Events Package SHALL publish a type-level assertion that an Event Handler declared for an Event Definition receives that Event Definition's payload type.

#### Assumptions (Amendment 1)

1. **A1: The payload type is declared explicitly beside the Payload Schema.** `@stackra/schema`'s `SchemaDefinition` does not infer a TypeScript type, so criterion 16.5's payload type is a type parameter the Event Author supplies. A mismatch between that type and the Payload Schema is caught at run time by criterion 16.1, not by the Type Checker.
2. **A2: The Outbox holds Staged Publications in memory, for the lifetime of the Transaction Scope.** If the process ends between commit and publication, those Staged Publications are lost. A durable store is out of scope until an `orm` member exists, and the Outbox's store is a seam so that a durable store can be added as a Driver.
3. **A3: Spec 012 currently emits no topic or subscription declaration.** Its design answered its OQ 2 with "no". Requirement 24 therefore constrains only what the Events Package records. Whether the Compiler emits Encore wiring from those records needs a spec 012 amendment, and `architecture-guardian` owns that decision.
4. **A4: The Event Channel Name has the form `<Event Name>.v<Event Version>`.** Criteria 24.1 and 24.2 require a derivation that is injective and depends only on the name and version. The exact form is decided in the design.
5. **A5: The Retry Stage's maximum Attempt Limit is recorded by the Events Package** (criterion 19.4) and is fixed in the design. Waiting between attempts uses an injected delay source, so a test never waits on a real clock (criterion 14.5 still holds).
6. **A6: The Transaction Scope is a port, not a database integration.** The composition supplies something that reports commit or rollback exactly once. No ORM is named.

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
