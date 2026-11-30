# Requirements Document

## Intake

**Normalized problem statement.** Work that must not run inside the request that asked for it has no shared way to be handed off, and the reference implementation's answer hands it off in a way that loses it: a job is removed from the queue before its handler runs, a handler that throws is re-enqueued as a brand-new job whose attempt count restarts at zero, and a job that exhausts its attempts is dropped with no record. A caller cannot tell a completed job from a failed one from a lost one. The capability is needed; the mechanics have to be re-derived.

**Risk class:** critical. Not because the Queue Package holds a credential — the two Drivers in scope hold none — but because its failure mode is **silent data loss**. A job is usually the second half of a transaction someone already committed: the invoice is written, the email is not sent, and nothing anywhere records that. Delivery guarantees, acknowledgement and dead-lettering are exactly the class the gates exist for, and the six defects in the table below are all in that class.

**Lifecycle path:** full spec, both review gates. `spec-design` and `spec-tasks` both run. No shortcut is taken for the size of the member.

## Discovery

### Current behaviour

Nothing in this repository queues anything. `packages/os/` holds `application`, `cache`, `console`, `container`, `contracts`, `ir`, `metadata`, `registry`, `schema` and `testing`. There is no `packages/os/queue`, no member provides a background-work capability and no member consumes one. Unlike spec 014's `packages/os/cache`, this member has **not** been scaffolded — this spec starts from an empty directory that does not yet exist.

The reference implementation at `/Users/akouta/Projects/old/!New Folder With Items/queue` is a working queue package from the previous-generation codebase, read in this session. Its shape:

- `QueueManager extends Manager<IQueueConnection>` (`src/core/services/queue-manager.service.ts:32`) resolves a named connection and caches it in `asyncConnections`.
- Its implementation directory is `src/core/connectors/`, holding `memory`, `sync`, `null`, `local-storage`, `indexeddb`, `broadcast-channel` and `qstash`; `bullmq` sits under `src/nestjs/connectors/`.
- `Worker` (`src/core/services/worker.service.ts`) is a poll loop: `pop()` a job, run a handler with a timeout, re-push on failure.
- `IQueueConnection` (`src/core/interfaces/queue-connection.interface.ts:17`) is the port — ten operations, `push`/`later`/`bulk`/`pop`/`size`/`remove`/`pause`/`resume`/`clear`/`close`.
- Four CLI commands, a React hook, a Nest module and an event-bus service surround it.

### Twelve defects found in the reference, each of which a criterion below closes

Each was read in the source, not inferred. This table is the reason this spec is not a transcription.

| #   | Defect                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Where                                                                                                                             | Closed by                    |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| 1   | **Delivery is at-most-once and presented as a queue.** `pop()` is `q.shift()` — the job leaves the array — and the worker runs the handler only afterwards. A process that dies mid-handler loses the job with no record anywhere. There is no acknowledgement, no lease, no visibility timeout.                                                                                                                                                          | `src/core/connectors/memory.connector.ts:72-76`, `src/core/services/worker.service.ts:104-107`                                    | Requirement 2                |
| 2   | **A retry resets the attempt count, so a failing job retries forever.** The worker computes `attemptsUsed = job.attempts + 1` and then re-pushes a _new_ job via `connection.push`, and every Driver hard-codes `attempts: 0` on push. Nothing ever increments `attempts`, so `attemptsUsed` is always `1`, `tries` is never reached, and the bounded-retry policy does not exist.                                                                        | `worker.service.ts:127-135`; `memory.connector.ts:38`; `sync.connector.ts:38`                                                     | Criteria 2.5, 3.2            |
| 3   | **An exhausted job is dropped silently — there is no dead-letter.** The retry branch has no `else`; the comment reads "max attempts exceeded — job is dead (dropped)". `MaxAttemptsExceededError` is declared and never thrown. `QUEUE_EVENTS.JOB_DEAD` is documented as "moved to DLQ" and nothing moves it. The worker's own docstring claims "Dead-letter routing on max attempts exceeded".                                                           | `worker.service.ts:137` and `:27`; `src/core/errors/max-attempts-exceeded.error.ts`; `src/core/constants/index.ts:41-42`          | Requirement 4                |
| 4   | **A Driver failure is swallowed by an empty catch.** `pop()` throwing is caught with `catch { }` and the loop waits and polls again. A broker that is down is indistinguishable from an empty queue, permanently.                                                                                                                                                                                                                                         | `worker.service.ts:112-114`                                                                                                       | Criterion 9.3                |
| 5   | **Delay is accepted and discarded.** `IJobOptions.delayMs` is published on the port; the memory Driver's `later()` comments "ignores delay (no timer) — job is immediately available", and the sync Driver drops `delayMs` from the options object entirely. A job scheduled for an hour's time runs now.                                                                                                                                                 | `src/core/interfaces/job-options.interface.ts:13-14`; `memory.connector.ts:50-58`; `sync.connector.ts:50-57`                      | Requirement 5, criterion 5.6 |
| 6   | **Deduplication is published and unimplemented, and its helper collides.** `IJobOptions.uniqueId` promises "only one job with this ID at a time"; only the BullMQ Driver reads it. `computeUniqueId` is a 32-bit non-cryptographic hash of `JSON.stringify`, so two different payloads can silently suppress each other's job.                                                                                                                            | `job-options.interface.ts:19-20`; `src/nestjs/connectors/bullmq.connector.ts:227-228`; `src/core/utils/job-helpers.util.ts:58-67` | Requirement 6                |
| 7   | **Pause is a no-op, so a paused queue keeps delivering.** The port publishes `pause`/`resume`; the memory and sync Drivers implement both as empty methods with the comment "no background processing to pause" — but the worker polls `pop()` regardless.                                                                                                                                                                                                | `queue-connection.interface.ts:43-47`; `memory.connector.ts:95-102`; `sync.connector.ts:93-100`                                   | Requirement 8                |
| 8   | **Every structure is unbounded.** `queues = new Map<string, IQueuedJob[]>()` has no maximum job count, no maximum queue-name count and no backpressure; `push` always succeeds. A producer outrunning its workers grows the process until it dies.                                                                                                                                                                                                        | `memory.connector.ts:27`, `:31-47`                                                                                                | Requirement 7                |
| 9   | **The poll loop recurses without bound and runs one handler at a time.** `poll()` calls `this.poll()` from inside itself without awaiting whenever a job was found, and there is no concurrency setting anywhere in `IWorkerOptions`.                                                                                                                                                                                                                     | `worker.service.ts:100-118`; `src/core/interfaces/queue-module-options.interface.ts:49-104`                                       | Requirement 9                |
| 10  | **`size()` does not measure what the port says it measures.** The port documents "Total jobs across all states (waiting + active + delayed)"; the memory Driver returns `array.length`, and those states do not exist in it.                                                                                                                                                                                                                              | `queue-connection.interface.ts:37-38`; `memory.connector.ts:79-81`                                                                | Criterion 1.8                |
| 11  | **The manager hard-codes two Drivers in a `switch` and documents seven.** `createConnection` switches on `'memory'` and `'sync'` and throws for anything else; the configuration comment and `QueueConnectionConfig`'s TSDoc both advertise `'null'`, `'local-storage'`, `'indexeddb'`, `'broadcast-channel'`, `'qstash'` and `'bullmq'` as built in. Five Driver files exist on disk and none of them is reachable. The Port Type is `IQueueConnection`. | `queue-manager.service.ts:135-145`; `queue-module-options.interface.ts:22-26`; `config/queue.config.ts:65-66`                     | Requirement 10               |
| 12  | **Two types the package is written against do not exist.** `JobHandler` is the declared type of the worker's `handler` parameter and is re-exported from three barrels; it is declared nowhere (the file's "Types" section is an empty comment block). `IDefaultJobOptions` is the declared type of `IQueueModuleOptions.defaultJobOptions` and is declared nowhere. The package does not type-check.                                                     | `worker.service.ts:12-14` and `:61`; `src/core/services/index.ts:9`; `queue-module-options.interface.ts:157`                      | Requirement 14               |

Two further observations that are scope decisions rather than defects: the QStash Driver reads its broker token from `QueueConnectionConfig`'s free-form `[key: string]: unknown` bag and degrades an absent token to `''`, sending `Authorization: Bearer ` to the broker (`src/core/connectors/qstash.connector.ts:35` and `:44`) — Requirement 12 closes the degradation for any future Driver; and all four CLI commands import `IInjectable` from `@nestjs/common` and have placeholder bodies that print success without doing anything (`src/core/commands/queue-failed.command.ts:7,28`, `queue-retry.command.ts:7,35`) — both the Nest import and the commands are out of scope below.

Defect 1 is the one worth naming twice. Everything else in this table is a bug; defect 1 is a category error. A structure that hands work out and forgets it is a work-distribution list, not a queue, and every guarantee a caller assumes from the word "queue" — that a crash redelivers, that a failure is visible, that a job either completes or is recorded — is absent from the reference by construction.

### Repository topology

- `packages/os/queue/` — this member, scope `@stackra/queue`, tag `tier:lib`, archetype `platform`. Does not exist yet; `pnpm scaffold packages/ts-platform queue --root=packages/os` is the creation route (`.agents/rules/workspace-layout.md`).
- `packages/os/container/` — publishes the definition verbs this member composes with.
- `packages/os/cache/` — the worked instance of this archetype; its `requirements.md` is spec 014.
- `.agents/specs/013-keyed-provider-resolution/` — owns `defineKeyed`, the Key Table and the vocabulary this document borrows.
- `apps/academorix/docs/src/plans/os-package-roadmap.mdx:226` — pairs `queue` and `scheduler`; the boundary is set in Out of scope below.

### Dependencies

- `@stackra/container` publishes `defineToken`, `defineValue`, `defineClass`, `defineFactory`, `defineProvider`, `Scope`, the decorators and the Awilix engine **today**.
- `defineKeyed` and `contributeKeys` **do not exist**: there is no `packages/os/container/src/keyed/`. Spec 013 is unimplemented. Assumption 1 records how this spec proceeds against that.
- Neither the Memory Driver nor the Null Driver requires an external runtime dependency, so **no catalog entry is added by this spec**. Any future Driver over a broker client library requires a `pnpm-workspace.yaml` catalog entry first (`.agents/rules/versions.md`); this spec invents no version.

### Ownership

- `package-steward` — the member's layout, barrels and export subpaths.
- `architecture-guardian` — the ADR-0035 placement in criterion 10.6, the ADR-0038 vocabulary in Requirement 10, and the `scheduler` boundary recorded in Out of scope.
- `test-engineer` — Requirement 14.
- `dependency-steward` — the catalog position recorded under Dependencies.
- The repository owner — the delivery-guarantee decision recorded as Assumption 2.

### Constraints

- ADR-0038 and its Amendment 1 — driver resolution is a keyed binding; the implementation set is `drivers`; the Port Type is named for the capability.
- Spec 013, Requirement 7 — the vocabulary criteria 7.1–7.7 fix, inherited unchanged.
- Spec 014 — the worked instance of this archetype. Its Requirements 6, 10 and 11 state the archetype, workspace and verification obligations generically; this document states only what a queue adds to them and cites rather than restates.
- ADR-0036 — the `platform` archetype: `core/` plus ecosystem entry points.
- ADR-0037 Decision 5 — the root export binds nothing.
- ADR-0035 — the Port Type belongs to this package, not to `@stackra/contracts`.
- `.agents/rules/not-built-yet.md` — no Nest layer.
- `.agents/rules/secrets.md` — a secret value is never written into a file, test, fixture, log or message.
- `.agents/rules/module-boundary.md`, `.agents/rules/versions.md`, `.agents/rules/task-vocabulary.md`, `.agents/rules/workspace-layout.md`.

### Sources

| Source                                                                       | Fact it established                                                                                                |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `ls packages/os/`                                                            | Ten members; no `queue` member, and no scaffolded starting point                                                   |
| `ls .agents/specs/`                                                          | Spec 014 is `cache-capability`; 015 and 016 do not exist yet                                                       |
| Reference `src/core/services/worker.service.ts`                              | The poll loop; the empty `catch`; the re-push retry; the dropped dead job; the undeclared `JobHandler`             |
| Reference `src/core/connectors/memory.connector.ts`                          | `shift()`-based delivery; `attempts: 0` on push; ignored delay; no-op pause; unbounded `Map`; `size()` as `length` |
| Reference `src/core/connectors/sync.connector.ts`                            | The same three defects, independently written                                                                      |
| Reference `src/core/connectors/null.connector.ts`                            | The Null Driver shape — returns an identity, holds nothing                                                         |
| Reference `src/core/connectors/qstash.connector.ts`                          | A broker credential read from a free-form config bag and defaulted to `''`                                         |
| Reference `src/core/services/queue-manager.service.ts`                       | `extends Manager<IQueueConnection>`; the two-case `switch`; `getDefaultDriver()` reads `config.default`            |
| Reference `src/core/interfaces/queue-connection.interface.ts`                | The ten port operations and `size()`'s documented meaning                                                          |
| Reference `src/core/interfaces/job-options.interface.ts`                     | `delayMs`, `tries`, `backoffMs`, `uniqueId`, `driverOptions`                                                       |
| Reference `src/core/interfaces/queue-module-options.interface.ts`            | `IWorkerOptions` has no concurrency setting; `IDefaultJobOptions` is undeclared; seven Drivers advertised          |
| Reference `src/core/utils/job-helpers.util.ts`                               | `computeUniqueId` is a 32-bit hash of `JSON.stringify`                                                             |
| Reference `src/core/commands/*.command.ts`                                   | Four commands, Nest-imported, placeholder bodies                                                                   |
| Reference `package.json`                                                     | Entry points `.`, `./react`, `./nestjs`; `@nestjs/*` peer dependencies                                             |
| `apps/academorix/docs/src/adr/0038-…md:225-253` (Amendment 1)                           | The Port Type is named for the capability; `driver` names one side's role only                                     |
| `.agents/specs/013-keyed-provider-resolution/requirements.md` §Requirement 7 | `drivers` is the required word; criteria 7.6–7.7 forbid a Port Type named for the implementation set               |
| `apps/academorix/docs/src/plans/os-package-roadmap.mdx:226`                             | `queue` and `scheduler` are "one execution model, two triggers"; `queue` is keyed                                  |
| `.agents/specs/014-cache-capability/requirements.md`                         | The archetype's worked criteria — Requirement 6 (keyed shape), 10 (workspace terms), 11 (verification)             |

## Introduction

The Queue Package gives a caller one way to hand work to something that will run it later, and one way to know afterwards that the work ran, is still going to run, or failed and was recorded. It is the second member built on the driver structure ADR-0038 decided, and the first whose failure mode is losing something rather than recomputing it.

**Users.**

- **Producer** — the engineer or agent whose code hands work to the Queue Surface.
- **Handler Author** — the engineer or agent who writes the code that runs a Job.
- **Composition Author** — declares which Driver answers, and supplies its Driver Configuration.
- **Driver Author** — writes a Driver for a broker this spec does not ship.
- **Reviewer** — checks this member against the archetype spec 014 established.

**Business outcome.** Work handed off stops being work abandoned: a Job either completes, is retried on a stated schedule, or is recorded as a Dead Job a person can inspect and re-enqueue — and which of the three happened is answerable without reading the process's logs.

**In scope.** Enqueue, delivery, acknowledgement and redelivery; at-least-once delivery under a lease; bounded retry with backoff; dead-lettering and re-enqueue; delayed Jobs; producer-supplied idempotency keys; bounded capacity and backpressure; pause and resume; the Worker Surface's concurrency, polling, Driver-error surfacing and graceful stop; the Memory Driver and the Null Driver; Driver selection through the keyed binding; the Driver Capability Report; the member's conformance to this repository's terms.

**Out of scope.**

- **Time-triggered execution — the `scheduler` boundary.** `os-package-roadmap.mdx:226` pairs `queue` and `scheduler` as "one execution model, two triggers", and the risk is that both specs claim the execution model and ship two retry policies, two lease models and two dead-letter stores. **This spec owns the execution model in full**: the lease, the Attempt Count, the Backoff Delay, the Dead Job and the Worker Surface are this package's, and no other member re-implements them. The `scheduler` spec owns **triggers only** — recurrence expressions, calendar arithmetic, next-fire computation, missed-fire policy and single-firing across replicas — and discharges a due trigger by enqueueing a Job through this package's Queue Surface. A scheduler that runs a handler itself is a finding against that spec, not this one. The Delay Duration in Requirement 5 is deliberately not a scheduler: it is a one-shot readiness instant recorded on a Job, with no recurrence and no calendar.
- **A `nestjs/` entry point and a BullMQ Driver.** `.agents/rules/not-built-yet.md` forbids a Nest layer outright; the reference's only broker-backed Driver lives exclusively there, so both leave together. Revive: never for the Nest layer; a BullMQ or Redis Driver returns as its own spec, over `@stackra/container` alone.
- **Any Driver over a broker or a browser store** — Redis, BullMQ, QStash, `localStorage`, IndexedDB, `BroadcastChannel`. Each needs an external dependency and a catalog entry, and Requirement 14 requires the suite to need no process but the test runner. Revive: one spec per Driver, once a consumer exists.
- **A `react/` entry point.** ADR-0037 Decision 5 admits the shape; no consumer in this repository needs to observe a Job from a component today.
- **CLI commands** (`queue:work`, `queue:failed`, `queue:retry`, `queue:flush`). A command is a console capability's shape and command registration belongs to the `console` member. Requirement 4 makes the Dead Jobs readable and re-enqueueable through the Queue Surface, so the commands become presentation over an existing API rather than the place the behaviour lives.
- **Queue lifecycle event emission** (`queue.job.dispatched`, `queue.job.failed`, …). It makes this member depend on an events capability that does not exist; the roadmap places `events` in a later spec. Requirement 3's Job Failure record and Requirement 4's Dead Job carry the same information as data in the meantime. Revive when the `events` member exists.
- **Job priorities, per-queue rate limiting, and progress reporting.** Each is a separate behaviour with no consumer in this repository, and each changes the delivery-order criterion 1.4 fixes. Revive when a consumer names one.
- **Setting or rotating any secret value.** No Driver in scope holds a credential, and Requirement 12 requires a future one to _declare_ its Broker Credential. Supplying the value is a human's job (`.agents/rules/secrets.md`).

**Measurable success.** Criteria **2.3**, **2.4** and **4.1** together are what "this worked" means — a Job leaves the Queue Instance only when it is acknowledged, an unacknowledged Job whose lease expires is delivered again, and a Job that exhausts its attempts is recorded as a Dead Job. Defects 1, 2 and 3 show the reference fails all three while appearing to work, and no amount of the rest matters if these do not hold. The second measure is criterion **7.2**: a Memory Driver holding its Maximum Job Count rejects a further enqueue with a diagnostic rather than growing.

## Glossary

| Term                             | Definition                                                                                                                                                                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Queue Package                    | The workspace member at `packages/os/queue`, published as `@stackra/queue`.                                                                                                                                                                      |
| Queue Port Type                  | The type the Queue Package's Keyed Token resolves to — the contract every Driver satisfies and every Producer programs against. Spec 013's Port Type, for this capability.                                                                       |
| Queue Surface                    | The part of the Queue Package's published surface through which a Producer enqueues, inspects and empties, and through which a Worker requests and acknowledges. The exact string used after `THE` for enqueue-side and delivery-side behaviour. |
| Worker Surface                   | The part of the Queue Package's published surface through which a Composition Author starts, configures and stops a Worker. The exact string used after `THE` for consumption-loop behaviour.                                                    |
| Queue Instance                   | The instance one Key of the Queue Package's Keyed Provider Definition selects, within one resolver. Spec 013's Keyed Instance, for this capability.                                                                                              |
| Job                              | One unit of work handed to the Queue Surface: a Job Name, a payload, and the recorded state below.                                                                                                                                               |
| Job Name                         | A non-empty string, after the removal of leading and trailing whitespace, identifying which Handler runs a Job.                                                                                                                                  |
| Job Identity                     | The string the Queue Surface returns for an enqueued Job and by which that Job is later named.                                                                                                                                                   |
| Job List                         | An ordered list of Jobs supplied to one enqueue operation.                                                                                                                                                                                       |
| Queue Name                       | A non-empty string naming one ordered group of Jobs within a Queue Instance.                                                                                                                                                                     |
| Default Queue Name               | The Queue Name the Queue Package records as the one an enqueue supplying no Queue Name uses.                                                                                                                                                     |
| Enqueue Instant                  | The instant at which the Queue Surface records a Job.                                                                                                                                                                                            |
| Ready Instant                    | The instant from which a Job may be delivered.                                                                                                                                                                                                   |
| Ready Job                        | A Job whose Ready Instant has passed and which is held by no Worker.                                                                                                                                                                             |
| Delayed Job                      | A Job whose Ready Instant has not passed.                                                                                                                                                                                                        |
| Leased Job                       | A Job the Queue Surface has delivered to a Worker and which that Worker has neither acknowledged nor allowed to pass its Lease Expiry Instant.                                                                                                   |
| Delivery Instant                 | The instant at which the Queue Surface delivers a Job to a Worker.                                                                                                                                                                               |
| Lease Duration                   | A count of milliseconds recorded in a Driver Configuration, after which a Leased Job that is not acknowledged becomes a Ready Job again.                                                                                                         |
| Lease Expiry Instant             | The instant computed from a Leased Job's Delivery Instant advanced by that Queue Instance's Lease Duration.                                                                                                                                      |
| Attempt Count                    | The number of times a Job has been delivered to a Worker.                                                                                                                                                                                        |
| Maximum Attempt Count            | The number of deliveries after which a Job that fails again becomes a Dead Job.                                                                                                                                                                  |
| Handler                          | The function a Handler Author supplies for one Job Name, invoked by a Worker with a delivered Job.                                                                                                                                               |
| Handler Timeout                  | A count of milliseconds after a Handler's invocation, at which a Handler that has not returned is treated as having failed.                                                                                                                      |
| Job Failure                      | The record the Worker Surface produces when a Handler raises an error or exceeds its Handler Timeout: the Job Identity, the Attempt Count and the error.                                                                                         |
| Job Failure Handler              | The function a Composition Author supplies, invoked with an error the Worker Surface raised while recording a Job Failure or a Dead Job.                                                                                                         |
| Driver Failure Handler           | The function a Composition Author supplies, invoked with an error the selected Driver raised while a Worker was requesting or returning a Job.                                                                                                   |
| Backoff Delay                    | The duration, computed from a Job's Attempt Count, by which a failed Job's next Ready Instant is advanced beyond the instant of that failure.                                                                                                    |
| Maximum Backoff Delay            | The duration a Backoff Delay does not exceed, however high the Attempt Count.                                                                                                                                                                    |
| Dead Job                         | A Job recorded by the Worker Surface after a failure at that Job's Maximum Attempt Count: its Job Identity, Job Name, payload, Attempt Count, the error of its final attempt, and its Recorded Instant.                                          |
| Recorded Instant                 | The instant at which the Worker Surface recorded a Dead Job.                                                                                                                                                                                     |
| Maximum Dead Job Count           | The number of Dead Jobs a Queue Instance holds before recording a further Dead Job removes one.                                                                                                                                                  |
| Delay Duration                   | A count of milliseconds supplied at enqueue time, by which a Job's Ready Instant is advanced beyond its Enqueue Instant.                                                                                                                         |
| Idempotency Key                  | A non-empty string, after the removal of leading and trailing whitespace, supplied by a Producer, under which a Queue Instance holds at most one unacknowledged Job.                                                                             |
| Maximum Job Count                | The number of Jobs a Driver holds before a further enqueue is rejected.                                                                                                                                                                          |
| Maximum Concurrent Handler Count | The number of Handlers one Worker runs at one time.                                                                                                                                                                                              |
| Poll Interval                    | The duration a Worker waits before requesting a Job again, after a request that returned no Job or raised an error.                                                                                                                              |
| Shutdown Grace Period            | The duration a stopping Worker waits for its running Handlers to return before reporting itself stopped.                                                                                                                                         |
| Worker                           | One running consumption loop over one Queue Name of one Queue Instance.                                                                                                                                                                          |
| Memory Driver                    | The Driver the Queue Package ships that holds Jobs in the memory of the process that enqueued them.                                                                                                                                              |
| Null Driver                      | The Driver the Queue Package ships that holds no Job.                                                                                                                                                                                            |
| Driver Capability Report         | The value the Queue Package publishes for each Driver, recording which of the Delay Duration, the paused Queue Name, the Idempotency Key and the Dead Job that Driver records.                                                                   |
| Broker Credential                | A value a Driver requires in order to reach a process outside the one it runs in, and which is supplied to that Driver's Driver Configuration by a human rather than recorded in this repository.                                                |
| Driver                           | Spec 013's term: the Provider Definition that produces the implementation a Key selects.                                                                                                                                                         |
| Driver Configuration             | Spec 013's term: the values one Key Entry records and supplies to that Key's Driver.                                                                                                                                                             |
| Key Entry                        | Spec 013's term: what one Key of a Key Table records — the Token Identity of that Key's Driver, and that Key's Driver Configuration.                                                                                                             |
| Key Table                        | Spec 013's term: the mapping from each Key of a Keyed Provider Definition to that Key's Key Entry.                                                                                                                                               |
| Default Key                      | Spec 013's term: the Key a Keyed Provider Definition records as the one a request supplying no Key selects.                                                                                                                                      |
| Keyed Token                      | Spec 013's term: the Token a Keyed Provider Definition is registered under.                                                                                                                                                                      |
| Keyed Provider Definition        | Spec 013's term: a Provider Definition whose Binding Kind is the keyed binding.                                                                                                                                                                  |
| Host                             | Spec 013's term: the composed application within which a Queue Instance is resolved.                                                                                                                                                             |
| Producer                         | The engineer or agent whose code hands work to the Queue Surface.                                                                                                                                                                                |
| Handler Author                   | The engineer or agent who writes a Handler.                                                                                                                                                                                                      |
| Composition Author               | The engineer or agent who declares which Driver answers and supplies its Driver Configuration.                                                                                                                                                   |
| Driver Author                    | The engineer or agent who writes a Driver the Queue Package does not ship.                                                                                                                                                                       |
| Workspace Quality Gate           | The repository's combined format-check, lint, type-check, test, build and validation step, run under the task names `.agents/rules/task-vocabulary.md` fixes.                                                                                    |
| Type Checker                     | The TypeScript compiler as configured for this workspace, running in the `typecheck` task or in a type-level test.                                                                                                                               |

## Requirements

### Requirement 1: A Job is accepted, identified and delivered in order

**User Story:** As a Producer, I want an enqueued Job to come back with an identity and to be delivered in the order I enqueued it, so that the handoff is something I can refer to afterwards rather than something I hope happened.

#### Acceptance Criteria

1. WHEN a Producer enqueues a Job, THE Queue Surface SHALL return a Job Identity that differs from the Job Identity of every other Job that Queue Instance holds.
2. WHEN a Producer enqueues a Job naming a Queue Name, THE Queue Surface SHALL record that Job as held under that Queue Name.
3. WHEN a Producer enqueues a Job naming no Queue Name, THE Queue Surface SHALL record that Job as held under the Default Queue Name.
4. WHEN a Worker requests a Job from a Queue Name that Queue Instance holds at least one Ready Job under, THE Queue Surface SHALL deliver the Ready Job with the earliest Ready Instant among the Ready Jobs held under that Queue Name.
5. WHEN a Worker requests a Job from a Queue Name that Queue Instance holds no Ready Job under, THE Queue Surface SHALL report that no Job is available.
6. WHEN a Producer enqueues a Job List, THE Queue Surface SHALL return one Job Identity for each Job in the Job List, in the order the Job List recorded.
7. WHEN a Producer asks how many Jobs a Queue Name holds, THE Queue Surface SHALL report a count composed of the Ready Jobs, the Leased Jobs and the Delayed Jobs held under that Queue Name.
8. IF a Producer enqueues a Job whose Job Name is empty or consists only of whitespace, THEN THE Queue Surface SHALL reject the operation with a diagnostic naming the operation.
9. IF a Producer enqueues a Job naming a Queue Name that is empty or consists only of whitespace, THEN THE Queue Surface SHALL reject the operation with a diagnostic naming the supplied Queue Name.
10. WHEN a Producer empties a Queue Name, THE Queue Surface SHALL report a count of zero for that Queue Name.

### Requirement 2: A Job leaves the Queue Instance only when it is acknowledged

**User Story:** As a Producer whose Job is the second half of a transaction someone already committed, I want a Worker that dies mid-Handler to lose nothing, so that a crash costs a repeated attempt rather than a missing outcome.

#### Acceptance Criteria

1. WHEN the Queue Surface delivers a Job to a Worker, THE Queue Surface SHALL record that Job as a Leased Job held under that Job's Queue Name.
2. WHILE a Job is a Leased Job whose Lease Expiry Instant has not passed, THE Queue Surface SHALL deliver that Job to no further Worker.
3. WHEN a Worker acknowledges a Leased Job, THE Queue Surface SHALL remove that Job from the Queue Instance and report that one Job was acknowledged.
4. WHEN a Leased Job's Lease Expiry Instant passes while that Job is unacknowledged, THE Queue Surface SHALL record that Job as a Ready Job under that Job's Queue Name.
5. WHEN the Queue Surface records an unacknowledged Leased Job as a Ready Job at its Lease Expiry Instant, THE Queue Surface SHALL increase that Job's Attempt Count by one.
6. WHEN the Queue Surface delivers a Job, THE Queue Surface SHALL deliver that Job carrying the Attempt Count recorded for that Job and the Job Identity recorded for that Job.
7. WHEN the Queue Surface delivers a Job whose Attempt Count is greater than zero, THE Queue Surface SHALL deliver that Job carrying the Job Identity that Job carried on its first delivery.
8. THE Queue Surface SHALL compute each Lease Expiry Instant from that Job's Delivery Instant advanced by the Lease Duration of that Job's Queue Instance.
9. IF a Worker acknowledges a Job Identity the Queue Instance holds no Leased Job for, THEN THE Queue Surface SHALL report that no Job was acknowledged.
10. IF a Key Entry records a Lease Duration that is not a finite number greater than zero, THEN THE Queue Package SHALL reject that Driver Configuration with a diagnostic naming the supplied Lease Duration.

### Requirement 3: A failed Handler produces a recorded failure and a delayed retry

**User Story:** As a Handler Author, I want a Handler that raises an error to produce a retry on a stated schedule and a record of what went wrong, so that a transient fault recovers and a permanent one is visible.

#### Acceptance Criteria

1. IF a Handler raises an error for a delivered Job whose Attempt Count is lower than that Job's Maximum Attempt Count, THEN THE Worker Surface SHALL return that Job to the Queue Instance as a Delayed Job carrying the Job Identity that Job was delivered with.
2. WHEN the Worker Surface returns a Job to the Queue Instance after a Handler raised an error, THE Worker Surface SHALL record that Job's Attempt Count as the delivered Attempt Count increased by one.
3. WHEN the Worker Surface returns a Job to the Queue Instance after a Handler raised an error, THE Worker Surface SHALL record that Job's Ready Instant as the instant of the failure advanced by the Backoff Delay for that Job's Attempt Count.
4. THE Worker Surface SHALL compute a Backoff Delay for an Attempt Count that is greater than the Backoff Delay for each lower Attempt Count, up to the Maximum Backoff Delay.
5. THE Worker Surface SHALL compute a Backoff Delay that does not exceed the Maximum Backoff Delay.
6. IF a Handler does not return within that Job's Handler Timeout, THEN THE Worker Surface SHALL treat that Job as a Job whose Handler raised an error and record a Job Failure naming that Job's Job Identity and that Handler Timeout.
7. WHEN the Worker Surface records a Job Failure, THE Worker Surface SHALL record with that Job Failure the error the Handler raised and the Attempt Count that Job was delivered with.
8. WHEN a Worker is delivered a Job whose Job Name that Worker has no registered Handler for, THE Worker Surface SHALL record a Job Failure naming that Job Name and return that Job to the Queue Instance as a Delayed Job.
9. IF a Composition Author supplies a Maximum Attempt Count that is not an integer greater than zero, THEN THE Worker Surface SHALL reject the configuration with a diagnostic naming the supplied Maximum Attempt Count.
10. IF a Composition Author supplies a Handler Timeout that is not a finite number greater than zero, THEN THE Worker Surface SHALL reject the configuration with a diagnostic naming the supplied Handler Timeout.

### Requirement 4: A Job that exhausts its attempts is recorded, inspectable and re-enqueueable

**User Story:** As a Composition Author, I want a Job that has failed for the last time to be somewhere I can read it, so that a failed Job is distinguishable from a completed one and from a lost one.

#### Acceptance Criteria

1. IF a Handler raises an error for a delivered Job whose Attempt Count has reached that Job's Maximum Attempt Count, THEN THE Worker Surface SHALL record that Job as a Dead Job.
2. WHEN the Worker Surface records a Dead Job, THE Worker Surface SHALL record with that Dead Job the Job Identity, the Job Name, the payload, the Attempt Count, the error of the final attempt and the Recorded Instant.
3. WHEN the Worker Surface records a Dead Job, THE Queue Surface SHALL report the count for that Job's Queue Name as reduced by one.
4. WHEN a Composition Author lists the Dead Jobs of a Queue Instance, THE Queue Surface SHALL report each Dead Job that Queue Instance holds, ordered by Recorded Instant.
5. WHEN a Composition Author re-enqueues a Dead Job, THE Queue Surface SHALL record a Job carrying that Dead Job's Job Name and payload with an Attempt Count of zero and return a Job Identity.
6. WHEN a Composition Author re-enqueues a Dead Job, THE Queue Surface SHALL report that Dead Job as no longer held among the Dead Jobs of that Queue Instance.
7. WHEN a Composition Author removes a Dead Job, THE Queue Surface SHALL report that Dead Job as no longer held among the Dead Jobs of that Queue Instance.
8. IF recording a Dead Job raises an error, THEN THE Worker Surface SHALL invoke the Job Failure Handler with that error and leave that Job's Lease Expiry Instant to pass unacknowledged.
9. WHILE a Queue Instance holds a number of Dead Jobs equal to the Maximum Dead Job Count, WHEN the Worker Surface records a further Dead Job, THE Queue Surface SHALL remove the Dead Job with the earliest Recorded Instant.
10. WHILE a Queue Instance holds a number of Dead Jobs equal to the Maximum Dead Job Count, WHEN the Worker Surface records a further Dead Job, THE Queue Surface SHALL invoke the Job Failure Handler with a diagnostic naming the Job Identity of the removed Dead Job.
11. IF a Composition Author supplies a Maximum Dead Job Count that is not an integer greater than zero, THEN THE Queue Package SHALL reject that Driver Configuration with a diagnostic naming the supplied Maximum Dead Job Count.

### Requirement 5: A Delay Duration is honoured or refused, and never discarded

**User Story:** As a Producer enqueueing a Job that must not run for an hour, I want the Job to be undeliverable for that hour or the enqueue to fail, so that a Driver unable to delay says so instead of running the Job now.

#### Acceptance Criteria

1. WHEN a Producer enqueues a Job supplying a Delay Duration, THE Queue Surface SHALL record that Job's Ready Instant as that Job's Enqueue Instant advanced by that Delay Duration.
2. WHILE the current instant precedes a Job's Ready Instant, THE Queue Surface SHALL deliver that Job to no Worker.
3. WHEN the current instant reaches a Delayed Job's Ready Instant, THE Queue Surface SHALL record that Job as a Ready Job.
4. WHEN a Producer enqueues a Job supplying no Delay Duration, THE Queue Surface SHALL record that Job's Ready Instant as that Job's Enqueue Instant.
5. IF a Producer supplies a Delay Duration that is negative or is not a finite number, THEN THE Queue Surface SHALL reject the operation with a diagnostic naming the supplied Delay Duration.
6. IF a Producer supplies a Delay Duration to a Queue Instance whose Driver Capability Report records that the Driver holds no Delayed Job, THEN THE Queue Surface SHALL reject the operation with a diagnostic naming that Driver.
7. WHEN a Producer asks how many Jobs a Queue Name holds, THE Queue Surface SHALL report the Delayed Jobs held under that Queue Name as included in that count.

### Requirement 6: An Idempotency Key is supplied, not derived, and admits one Job

**User Story:** As a Producer retrying an enqueue after an ambiguous failure, I want the second enqueue to return the first Job's identity rather than to create a second Job, so that a retried handoff does not double the work.

#### Acceptance Criteria

1. WHEN a Producer enqueues a Job supplying an Idempotency Key that the Queue Instance holds no unacknowledged Job under, THE Queue Surface SHALL record that Job and report that the Job was enqueued.
2. WHEN a Producer enqueues a Job supplying an Idempotency Key that the Queue Instance holds an unacknowledged Job under, THE Queue Surface SHALL record no further Job and return the Job Identity of the held Job.
3. WHILE two enqueue operations supplying one Idempotency Key are in flight on one Queue Instance, THE Queue Surface SHALL report that the Job was enqueued to exactly one of those two operations.
4. WHEN a Worker acknowledges a Job the Queue Instance holds under an Idempotency Key, THE Queue Surface SHALL record a subsequent Job supplying that Idempotency Key and report that the subsequent Job was enqueued.
5. WHEN a Producer enqueues a Job supplying no Idempotency Key, THE Queue Surface SHALL record that Job as a Job whose enqueue is independent of every other Job's payload.
6. THE Queue Surface SHALL take each Idempotency Key from the Producer that enqueues the Job.
7. IF a Producer supplies an Idempotency Key that is empty or consists only of whitespace, THEN THE Queue Surface SHALL reject the operation with a diagnostic naming the operation.
8. IF a Producer supplies an Idempotency Key to a Queue Instance whose Driver Capability Report records that the Driver holds no Idempotency Key, THEN THE Queue Surface SHALL reject the operation with a diagnostic naming that Driver.

### Requirement 7: A Queue Instance has a ceiling and refuses work above it

**User Story:** As a Composition Author running a long-lived process, I want a Producer that outruns its Workers to be told so, so that the failure is a rejected enqueue rather than an exhausted process.

#### Acceptance Criteria

1. THE Memory Driver SHALL take a Maximum Job Count from its Driver Configuration.
2. WHILE the Memory Driver holds a number of Jobs equal to its Maximum Job Count, IF a Producer enqueues a further Job, THEN THE Queue Surface SHALL reject the operation with a diagnostic naming that Job's Queue Name and the Maximum Job Count.
3. WHEN a Worker acknowledges a Job held by a Memory Driver that holds a number of Jobs equal to its Maximum Job Count, THE Queue Surface SHALL record a subsequent enqueue and return a Job Identity.
4. THE Memory Driver SHALL count the Ready Jobs, the Leased Jobs and the Delayed Jobs of every Queue Name toward its Maximum Job Count.
5. WHERE a Key Entry for the Memory Driver records no Maximum Job Count, THE Memory Driver SHALL take the Maximum Job Count the Queue Package records as its default.
6. IF a Composition Author supplies a Maximum Job Count that is not an integer greater than zero, THEN THE Memory Driver SHALL reject the Driver Configuration with a diagnostic naming the supplied Maximum Job Count.
7. WHEN a Producer empties a Queue Name of a Memory Driver, THE Memory Driver SHALL release the storage the removed Jobs occupied.
8. WHEN a Composition Author closes a Queue Instance backed by the Memory Driver, THE Memory Driver SHALL hold no Job under any Queue Name and release the storage those Jobs occupied.

### Requirement 8: A paused Queue Name delivers nothing and accepts everything

**User Story:** As a Composition Author draining a deployment, I want pausing a Queue Name to stop delivery while enqueues keep succeeding, so that pausing is a real operation rather than a method that returns.

#### Acceptance Criteria

1. WHILE a Queue Name is paused, WHEN a Worker requests a Job from that Queue Name, THE Queue Surface SHALL report that no Job is available.
2. WHILE a Queue Name is paused, WHEN a Producer enqueues a Job under that Queue Name, THE Queue Surface SHALL record that Job and return a Job Identity.
3. WHEN a Composition Author pauses a Queue Name, THE Queue Surface SHALL report that Queue Name as paused.
4. WHEN a Composition Author resumes a paused Queue Name, THE Queue Surface SHALL deliver the Ready Jobs held under that Queue Name in Ready Instant order.
5. WHILE a Queue Name is paused, WHEN a Worker acknowledges a Leased Job held under that Queue Name, THE Queue Surface SHALL remove that Job from the Queue Instance.
6. IF a Composition Author pauses a Queue Name of a Queue Instance whose Driver Capability Report records that the Driver holds no paused Queue Name, THEN THE Queue Surface SHALL reject the operation with a diagnostic naming that Driver.
7. WHEN a Composition Author resumes a Queue Name that is not paused, THE Queue Surface SHALL report that Queue Name as not paused.

### Requirement 9: A Worker runs a bounded number of Handlers, surfaces Driver errors, and stops without abandoning work

**User Story:** As a Composition Author, I want a Worker whose concurrency I set, whose Driver errors I can see, and whose stop waits for the work in flight, so that a broker outage is visible and a deployment does not sever a running Handler.

#### Acceptance Criteria

1. THE Worker Surface SHALL take a Maximum Concurrent Handler Count from its configuration.
2. WHILE a Worker is running a number of Handlers equal to its Maximum Concurrent Handler Count, THE Worker Surface SHALL request no further Job for that Worker.
3. IF requesting a Job from the selected Driver raises an error, THEN THE Worker Surface SHALL invoke the Driver Failure Handler with that error and request a further Job after the Poll Interval.
4. WHEN a Worker requests a Job and the Queue Surface reports that no Job is available, THE Worker Surface SHALL request a further Job after the Poll Interval.
5. WHEN a Handler returns, THE Worker Surface SHALL acknowledge that Handler's Job.
6. WHEN a Composition Author stops a Worker, THE Worker Surface SHALL request no further Job for that Worker.
7. WHEN a Composition Author stops a Worker, THE Worker Surface SHALL report that Worker as stopped after each Handler that Worker is running has returned.
8. IF a Handler a stopping Worker is running has not returned within the Shutdown Grace Period, THEN THE Worker Surface SHALL report that Worker as stopped and leave that Job's Lease Expiry Instant to pass unacknowledged.
9. IF a Composition Author supplies a Maximum Concurrent Handler Count that is not an integer greater than zero, THEN THE Worker Surface SHALL reject the configuration with a diagnostic naming the supplied Maximum Concurrent Handler Count.
10. WHEN a Composition Author starts a Worker that is already running, THE Worker Surface SHALL report that Worker as running and start no further consumption loop.
11. THE Worker Surface SHALL report the number of Jobs a Worker has acknowledged and the number of Job Failures that Worker has recorded.

### Requirement 10: A Driver is selected by Key, declares what it can do, and the member's shape is the archetype's

**User Story:** As a Composition Author, I want to choose where Jobs are held by naming a Key in configuration and to be told at startup when that Driver cannot do what the configuration asks, so that a capability gap is a startup failure rather than a silently discarded Delay Duration.

The archetype obligations common to every driver package — publishing one Keyed Provider Definition, the `drivers` directory, the root entry point binding nothing, and Key contribution from a second module — are spec 014's Requirement 6 and spec 013's Requirement 7. They are inherited unchanged and are not restated here. The criteria below are the ones this member adds or fixes.

#### Acceptance Criteria

1. THE Queue Package SHALL publish one Keyed Provider Definition whose Keyed Token resolves to the Queue Port Type.
2. THE Queue Package SHALL name the Queue Port Type `Queue`.
3. THE Queue Package SHALL record one Key Entry for the Memory Driver and one Key Entry for the Null Driver in that Keyed Provider Definition's Key Table.
4. THE Queue Package SHALL record the Memory Driver's Key as the Default Key.
5. THE Queue Package SHALL place the Memory Driver and the Null Driver in a directory named `drivers`.
6. THE Queue Package SHALL declare the Queue Port Type within the Queue Package.
7. THE Queue Package SHALL publish one Driver Capability Report for each Driver the Queue Package's Key Table records.
8. THE Queue Package SHALL record in each Driver Capability Report whether that Driver holds a Delayed Job, a paused Queue Name, a Job under an Idempotency Key and a Dead Job.
9. IF a Key Entry's Driver Configuration records a value for a behaviour that Key Entry's Driver Capability Report records the Driver does not hold, THEN THE Host SHALL report a failure naming that Key and that behaviour.
10. IF a Key Entry names a Driver identity the Queue Package's Key Table records no Key Entry for and no module contributes a Key Entry for, THEN THE Host SHALL report a failure naming that Driver identity and the Keys the Key Table records.
11. IF the Queue Package's root entry point registers an implementation of the Queue Port Type, THEN THE Workspace Quality Gate SHALL report a failure naming that entry point.
12. IF a published symbol of the Queue Package names the set of implementations the Key Table selects among "connectors", THEN THE Workspace Quality Gate SHALL report a failure naming that symbol.

### Requirement 11: The Null Driver accepts every enqueue and holds nothing

**User Story:** As a Handler Author writing a test, I want a Driver that accepts every enqueue and delivers nothing, so that a code path that enqueues runs without a Worker and without being skipped.

#### Acceptance Criteria

1. WHEN a Producer enqueues a Job through the Null Driver, THE Null Driver SHALL return a Job Identity and hold no Job.
2. WHEN a Worker requests a Job through the Null Driver, THE Null Driver SHALL report that no Job is available.
3. WHEN a Producer asks how many Jobs a Queue Name of the Null Driver holds, THE Null Driver SHALL report a count of zero.
4. WHEN a Producer enqueues a Job supplying an Idempotency Key through the Null Driver, THE Null Driver SHALL return a Job Identity and report that the Job was enqueued.
5. WHEN a Composition Author lists the Dead Jobs of a Queue Instance backed by the Null Driver, THE Null Driver SHALL report an empty list.
6. THE Null Driver's Driver Capability Report SHALL record that the Null Driver holds no Dead Job, no Delayed Job and no paused Queue Name.

### Requirement 12: A Broker Credential is declared, never recorded, and never printed

**User Story:** As a Reviewer, I want a Driver that reaches a broker to declare the credential it needs and fail at startup without it, so that no credential value reaches this repository and no absent credential degrades into an unauthenticated request.

#### Acceptance Criteria

1. WHERE a Driver requires a Broker Credential, THE Queue Package SHALL take that Broker Credential from that Driver's Driver Configuration at composition time.
2. IF a Key Entry names a Driver that requires a Broker Credential and records no Broker Credential, THEN THE Host SHALL report a failure naming that Key and that Broker Credential at composition time.
3. WHEN the Queue Surface produces a diagnostic naming a Driver Configuration, THE Queue Surface SHALL report each Broker Credential that Driver Configuration records as redacted.
4. IF a module, test or fixture of the Queue Package records a Broker Credential value, THEN THE Workspace Quality Gate SHALL report a failure naming that module, test or fixture.
5. THE Queue Package SHALL ship Drivers that require no Broker Credential.

### Requirement 13: The member joins the workspace on this repository's terms

**User Story:** As a Reviewer, I want this member scheduled, versioned and shaped the way every other member is, so that it reads as the second instance of the archetype rather than as a second archetype.

Spec 014's Requirement 10 states these obligations for the archetype; the criteria below are this member's instance of them, stated so that a task plan has something to point at.

#### Acceptance Criteria

1. THE Queue Package SHALL define the task names `build`, `typecheck`, `lint`, `test`, `format`, `format:check` and `clean` in its manifest.
2. THE Queue Package SHALL reference each JavaScript dependency version through a catalog entry.
3. THE Queue Package SHALL declare the `platform` archetype in its manifest.
4. THE Queue Package SHALL carry the `tier:lib` tag in its Turborepo member configuration.
5. THE Queue Package SHALL publish its capability from the `"."` entry point.
6. IF the Queue Package's manifest records a literal version string for a dependency, THEN THE Workspace Quality Gate SHALL report a failure naming that dependency.
7. IF the Queue Package's manifest records a dependency on a package whose name begins with `@nestjs/`, THEN THE Workspace Quality Gate SHALL report a failure naming that dependency.
8. IF a module within the Queue Package records a product name, a brand name or a project identifier, THEN THE Workspace Quality Gate SHALL report a failure naming that module.

## Non-Functional Requirements

### Requirement 14: Verification, determinism and dependency cost

**User Story:** As a Reviewer, I want the suite to prove lease expiry, backoff and delayed readiness without waiting and without starting a broker, so that a green run means what it says and finishes in seconds.

#### Acceptance Criteria

1. WHEN a maintainer runs the repository's verify command, THE Workspace Quality Gate SHALL report the Queue Package's `format:check`, `lint`, `typecheck`, `test` and `build` tasks as passing.
2. THE Queue Package SHALL take the current instant from an injected dependency.
3. THE Queue Package SHALL take each scheduled delay from an injected dependency.
4. WHEN a test advances the injected instant past a Leased Job's Lease Expiry Instant, THE Queue Surface SHALL record that Job as a Ready Job without the test suspending.
5. WHEN a test advances the injected instant past a Delayed Job's Ready Instant, THE Queue Surface SHALL record that Job as a Ready Job without the test suspending.
6. WHEN a test advances the injected instant past a failed Job's Backoff Delay, THE Queue Surface SHALL record that Job as a Ready Job without the test suspending.
7. THE Queue Package SHALL declare no external runtime dependency.
8. WHEN a maintainer runs the Queue Package's test task, THE Queue Package's tests SHALL complete without a process other than the test runner.
9. THE Type Checker SHALL report every published type of the Queue Package as declared within the Queue Package or imported from a declared dependency.
10. THE Queue Package SHALL publish a type-level assertion that a delivered Job carries an Attempt Count and a Job Identity.

## Assumptions

Recorded in place of questions, for correction in one pass:

1. **This spec is written against `defineKeyed` as spec 013 designs it, and `defineKeyed` does not exist yet.** There is no `packages/os/container/src/keyed/`. **Requirement 10 is the only requirement that depends on it**, together with criterion 12.2's composition-time failure and criterion 2.10's rejection of a Driver Configuration. Requirements 1 through 9, 11, 13 and 14 constrain the Queue Port Type, the two Drivers and the Worker Surface, which are ordinary TypeScript and buildable today. The practical consequence is that the task plan orders Requirement 10 last and the member reaches a green `typecheck` before Requirement 10 is implementable. If spec 013's Key Entry shape moves, criteria 10.3, 10.9 and 10.10 move with it and nothing else does.
2. **Delivery is at-least-once, under a lease, and this spec chose that rather than inheriting it.** The reference is at-most-once (defect 1). At-least-once means a Handler can be invoked twice for one Job — a crash after the work and before the acknowledgement is indistinguishable from a crash before the work — so **every Handler must be idempotent**, and Requirement 6 gives a Producer the matching tool on the enqueue side. Exactly-once was not chosen: it requires the Handler's own effect to participate in the acknowledgement, which is not something a queue package can provide over an arbitrary Driver. If at-most-once is wanted for a specific Queue Name, that is a Driver Configuration option and a further spec, not a change to Requirement 2.
3. **Every duration in this document is a count of milliseconds.** The reference uses `delayMs`, `backoffMs`, `maxBackoffMs`, `timeoutMs` and `pollIntervalMs` throughout, so milliseconds carries every existing configuration across unchanged. This differs deliberately from spec 014's Assumption 2, which fixes cache Time To Live in seconds for the same reason — each package keeps the unit its own reference used, and neither is silently rescaled.
4. **The Dead Jobs of a Queue Instance are held by that same Queue Instance, not by a separately configured destination.** Requirement 4 says what a Dead Job records and how it is listed, re-enqueued and bounded, and deliberately does not say where it lives; `design.md` chooses that. A separate dead-letter Queue Instance remains possible without changing a criterion.
5. **The default Maximum Job Count, Maximum Dead Job Count, Lease Duration, Maximum Attempt Count, Maximum Backoff Delay, Handler Timeout, Poll Interval, Shutdown Grace Period and Maximum Concurrent Handler Count are deferred to `design.md`.** Each criterion above requires a default to exist and names no number. The reference's values (`tries: 3`, `backoffMs: 1000`, `maxBackoffMs: 30000`, `timeoutMs: 30000`, `pollIntervalMs: 500`) are a starting point and not a decision; it has no precedent at all for a job ceiling, a lease or a concurrency limit.
6. **The Memory Driver is the Default Key** (criterion 10.4), matching the reference's `default: 'memory'` and spec 014's equivalent choice. The reference's `sync` Driver is not carried over: it is a second copy of the Memory Driver with the delay silently dropped, and the Null Driver covers the "do nothing" case it was reached for.
7. **The `scheduler` boundary in Out of scope is this spec's proposal, not a decision already recorded.** `os-package-roadmap.mdx:226` groups the two members and does not divide them. This document claims the whole execution model for `queue` and leaves triggers to `scheduler`; if the reviewer prefers the division elsewhere, the sentence to change is the first Out of scope entry, and no criterion moves.
8. **The Driver Capability Report (criteria 10.7–10.9) is new — the reference has nothing like it.** It exists because three of the twelve defects are one Driver silently not doing what the port promises. It is a report the Queue Package publishes about the Drivers it records, not a runtime negotiation with a broker.
