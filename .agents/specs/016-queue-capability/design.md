# Design Document

## Overview

The Queue Package gives a caller one way to hand work to something that will run it later, and one way to know afterwards which of three things happened to it: it completed, it is still going to run, or it failed for the last time and was recorded. It is the second member built on the driver structure ADR-0038 decided — spec 014's `packages/os/cache` is the first — and the first whose failure mode is **losing** something rather than recomputing it.

Everything in this design follows from one decision `requirements.md` Assumption 2 already took: **delivery is at-least-once, under a lease**. A Job is not removed when it is handed out; it is marked as held until a Lease Expiry Instant, and it leaves the Queue Instance only on an acknowledgement, a burial or a purge. That single change turns the reference's `q.shift()`-then-run into a state machine with four states and five transitions, and it is what makes a process that dies mid-Handler cost a repeated attempt rather than a missing outcome.

The design has six parts:

1. **A Port Type, `Queue`** — seventeen asynchronous operations plus one data field, declared in this package. The data field is the Driver Capability Report; the operations divide into the enqueue side (Producer), the delivery side (Worker) and the dead-letter side (Composition Author).
2. **Two Drivers** — `MemoryQueue` (bounded, leased, dead-lettering) and `NullQueue` (holds nothing).
3. **A Lease Token per delivery** — a fence. Acknowledgement, retry and burial name the delivery, not the Job, so a Worker whose lease expired mid-Handler cannot delete, re-delay or bury a Job that a second Worker is now running. This is the mechanism the whole at-least-once model rests on and the one a wrong design gets wrong silently.
4. **A Worker Surface** — one bounded consumption loop: a concurrency ceiling, an injected Poll Interval, a Handler Timeout, exponential backoff, dead-lettering at exhaustion, a Driver Failure Handler, a Job Failure Handler, and a stop that waits.
5. **A Driver Capability Report per Driver** — this spec's own invention, because three of the reference's twelve defects are one Driver silently not honouring the port. A report is declared by the Driver, published by the package, read by the enqueue-side guards at call time and by the composition gate at startup.
6. **A Keyed Provider Definition** binding `QUEUE` to a Key Table of those two Drivers — the one part that cannot be written today.

**Approach:** a lease-based at-least-once queue whose Job state is a pure function of three recorded instants and the observation instant, with a per-delivery fence token, and whose capability gaps are declared data rather than silent no-ops.

**Key trade-off:** at-least-once buys crash-safety and pays for it with duplicate invocation — **every Handler must be idempotent**, and Requirement 6 gives the Producer the matching tool on the enqueue side. The alternative, exactly-once, requires the Handler's own effect to participate in the acknowledgement, which no queue package can provide over an arbitrary Driver. The second trade-off is smaller and deliberate: **nothing sweeps**. A lease does not expire on a timer; it expires when someone looks. A library that holds a `setInterval` is a library that stops a process exiting, and spec 014's design made the same choice for cache expiry for the same reason.

### Research summary

`requirements.md`'s `## Discovery` established what this repository does today and catalogued twelve defects in the reference with `file:line` citations. This section records what the design is built out of, what verification of Discovery turned up, and where Discovery stopped short. It does not restate the defect table.

**Discovery verified, and one correction.** The reference claims re-read in this session: `worker.service.ts:100-118` is the unbounded self-recursive poll with the empty `catch`; `processJob` computes `attemptsUsed = job.attempts + 1`, re-pushes through `connection.push` and has no `else` branch for exhaustion; `computeBackoff(attempt)` is `backoffMs * 2 ** (attempt - 1)` capped at `maxBackoffMs`; `IQueueConnection` is the ten-operation port; `IQueuedJob` carries `id`, `name`, `data`, `attempts`, `maxAttempts`, `queue`, `createdAt`. All confirmed. **One thing Discovery did not name and this design must close: `Worker.stop()` is synchronous and returns immediately**, with the comment "Already-running jobs complete naturally" — so the reference reports a Worker stopped while its Handlers are still running, and a deploy that exits the process severs them. That is a thirteenth defect of the same family as defect 1, and it is what criteria 9.7 and 9.8 close.

**Where Discovery stopped short.** It recorded that `delayMs`, `backoffMs` and `timeoutMs` are milliseconds, and did not record that the reference reaches for the host `setTimeout` in three places — the poll wait, the Handler Timeout race and nothing else, because it has no graceful stop. Criterion 14.3 requires each scheduled delay to come from an injected dependency, so this design declares a `Timer` port beside `Clock`. Discovery named neither.

**`@stackra/testing` ships the clock and does not ship the timer.** `createTestClock(start?: Date): TestClock` at `packages/os/testing/src/core/create-test-clock.ts` has `now()`, `advance(milliseconds)` and `set(instant)`. Its implementation moves an instant and nothing else — **and its TSDoc on `advance` says "firing anything scheduled in between", which is a claim the code does not support: `createTestClock` schedules nothing and fires nothing.** Criteria 14.4–14.6 are satisfied by the clock alone, because lease expiry, delayed readiness and backoff readiness are all evaluated at observation time rather than fired by a timer. Criteria 9.4, 9.8 and 3.6 are not: a Poll Interval, a Shutdown Grace Period and a Handler Timeout are real waits. This design therefore declares its own `Timer` port and its own test double, and Open Question 5 records both the wrong TSDoc and the case for promoting the double into `@stackra/testing`.

**The definition verbs, read at `packages/os/container/src/definition/`.** `defineFactory<T, const TInject>(token, { inject?, scope?, useFactory, dispose? })` is published today, with `defineClass` and `defineValue` beside it and `Scope` from `@stackra/contracts`. Both Drivers and the `Clock`/`Timer` bindings are expressible with `defineFactory` and `defineValue` now.

**`defineKeyed`, `defineDriver` and `contributeKeys` do not exist.** There is no `packages/os/container/src/keyed/`. Spec 013's design fixes their shape: `defineKeyed(token, { keys: { [key]: { driver, config? } }, defaultKey? })` producing a `KeyedProviderDefinition` whose `structure.keyed` holds `{ role, defaultKey, entries }`, each `KeyEntryStructure` being `{ driver: TokenIdentity, config: DriverConfig }`; `defineDriver(token, { config, inject?, useFactory })` prepends the Driver Configuration to the Injection List. This design writes its Key Table against exactly that shape, marks the one file that needs it `← BLOCKED`, and uses `defineFactory` for the two Driver Provider Definitions so that everything except Requirement 10 compiles today — the same ordering spec 014's design took, for the same reason.

**Driver mechanics shared with spec 014, cited rather than restated.** `.agents/specs/014-cache-capability/design.md` settled four things this member inherits and does not re-decide: the error-class shape (a concrete error extends a package-level abstract error, declares `readonly code = "STACKRA_<PACKAGE>_<REASON>"`, carries the offending value as a public readonly field); observation-time evaluation instead of a sweeping timer; the root entry point exporting a **subset** of `core` so that no binding is published (its Open Question 6); and the three repository gates that criteria of this shape name but that do not exist yet (its Open Question 3). Spec 013's `driver-vocabulary.mjs` check and its Requirement 7 vocabulary are likewise inherited whole. Where this design differs from 014 it says so: **every duration here is a count of milliseconds** (`requirements.md` Assumption 3), deliberately unlike 014's seconds, and this member needs neither `withPrefix` nor `withSingleFlight` — no criterion asks a Queue Instance to namespace a Queue Name, and de-duplication here is the Producer-supplied Idempotency Key of Requirement 6, not a compute-on-miss coalescer.

**Prior art the design follows and where it stops.** The lease is the visibility timeout every durable queue uses — SQS, Beanstalk's `reserve`/`delete`/`release`, Redis Streams' pending-entries list. The fence token is Kafka's producer epoch and Chubby's lock sequencer applied at delivery granularity, and it is the part hand-rolled in-memory queues almost always omit: without it, a late acknowledgement from an expired lease deletes a Job another Worker is running, which is defect 1 reintroduced one layer up. Exponential backoff **without jitter** is chosen because criterion 3.4 requires a Backoff Delay strictly greater for each higher Attempt Count — jitter breaks that ordering, so a jittered schedule is a Driver Configuration question for a later spec and is named in Open Question 7. The dead-letter store is a bounded FIFO in the same Queue Instance (`requirements.md` Assumption 4 leaves the placement to this document); a separate dead-letter Queue Instance remains possible behind the same four operations.

**The roadmap's dependency on spec 015 does not apply.** `apps/academorix/docs/src/plans/os-package-roadmap.mdx:225` lists spec 016's dependencies as **013** and 015, because it assumed a broker-backed Driver. `requirements.md` puts every broker Driver out of scope, so this member depends on spec 013 alone, and only for Requirement 10. Nothing here needs `redis`.

## Applicable standards

| Standard                                                                  | What it governs here                                                                                                           | Check                                                                                             |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md` | Driver resolution is a keyed binding, not a `Manager` base class; Amendment 1 names the Port Type for the capability — `Queue` | Spec 013's `driver-vocabulary.mjs`, scopes `port` and `set`                                       |
| `.agents/specs/013-keyed-provider-resolution/`                            | `defineKeyed`, `defineDriver`, the Key Table, the Key Entry shape, the word `drivers`                                          | Spec 013's own gates; criteria 10.1–10.5, 10.12                                                   |
| `.agents/specs/014-cache-capability/design.md`                            | The archetype this member is the second instance of: error shape, observation-time evaluation, root-exports-a-subset           | Review — this is a spec, not a gate                                                               |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`               | The `platform` archetype: `core/` plus ecosystem entry points; no empty directory                                              | `manifest.json` `archetype`; `pnpm scaffold`; criterion 13.3                                      |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`                 | Decision 5 — the root entry point binds nothing                                                                                | Criterion 10.11; **no repository gate exists** — Open Question 4                                  |
| `apps/academorix/docs/src/adr/0035-contract-packages.md`                             | The Port Type belongs to this package, not to `@stackra/contracts`                                                             | Review; criterion 10.6                                                                            |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                             | `queue` is a member of the family, described as "Background jobs" (line 73)                                                    | `validate-repository.mjs` member list                                                             |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                           | `__tests__/` inside the folder holding the code under test                                                                     | `validate-repository.mjs`                                                                         |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                        | The `exports` map and its subpaths — `.`, `./core`, `./drivers`, `./worker`                                                    | `package-steward` review; criterion 13.5                                                          |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`             | One exported symbol per file; the kind suffix                                                                                  | `STRUCT_MULTIPLE_EXPORTS`, `STRUCT_FILENAME_MISMATCH` — **scoped to three members, not this one** |
| `apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md`     | The module header every file carries, and the TSDoc on every published symbol                                                  | `validate-repository.mjs` header check                                                            |
| `.agents/rules/versions.md`                                               | Catalog references, never a literal version; no catalog entry is added by this spec                                            | `validate-repository.mjs`; criteria 13.2, 13.6                                                    |
| `.agents/rules/task-vocabulary.md`                                        | The seven task names                                                                                                           | Turborepo scheduling; criterion 13.1                                                              |
| `.agents/rules/workspace-layout.md`                                       | Placement at `packages/os/queue`, scope `@stackra`, tag `tier:lib`                                                             | Turborepo `boundaries` + `tags`; criterion 13.4                                                   |
| `.agents/rules/secrets.md`                                                | No Broker Credential value in any module, test, fixture, diagnostic or example                                                 | Criterion 12.4; **no repository gate exists** — Open Question 4                                   |

Three rows say a check does not exist, and Requirement 13's criteria 13.7 and 13.8 name two more. All five are Open Question 4 rather than review obligations, for the reason spec 014's design gives: this is the second member of an archetype fourteen more copy, and a rule enforced only by a reviewer's memory holds for three members and then stops.

## Glossary

Every term in `requirements.md`'s Glossary is inherited unchanged. This table adds only what this document introduces.

| Term                        | Definition                                                                                                                                                                                                                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Job Record                  | The Driver-internal record of one Job: its Job Identity, Job Name, payload, Queue Name, Attempt Count, Ready Instant, Lease Expiry Instant, Lease Token, Idempotency Key and per-Job ceiling.                                                                 |
| Lease Token                 | The string that names **one delivery** of one Job. Minted fresh on every delivery, carried on the Delivered Job, and required by `acknowledge`, `retry` and `bury`. The fence.                                                                                |
| Lease Loss                  | The outcome of an `acknowledge`, `retry` or `bury` whose Lease Token names no current lease — because the lease expired and the Job was delivered again. Reported, never silent.                                                                              |
| Delivered Job               | The value `reserve` returns: the Job's identity and payload, its Attempt Count, its Lease Token and its Lease Expiry Instant.                                                                                                                                 |
| Observation-Time Evaluation | The invariant that a Job's state is a pure function of its recorded instants and the instant of observation, never of a flag a timer mutated. Nothing sweeps; a lease expires when someone looks.                                                             |
| Reclaim                     | The step at the head of `reserve` that materialises Observation-Time Evaluation: every Job under the requested Queue Name whose Lease Expiry Instant has passed has its Attempt Count increased by one and its lease cleared, exactly once per expired lease. |
| Dead Job Cause              | The normalised record of a final failure — `name`, `message` and an optional `stack` string — held in place of the thrown value, so a Dead Job is loggable and retains no closure scope.                                                                      |
| Job Failure Report          | The single discriminated value the Job Failure Handler receives, whose arms are a recorded Job Failure, an error raised while recording, a Dead Job eviction, and a Lease Loss.                                                                               |
| Behaviour Map               | The declared table from each Driver Configuration field to the capability its presence requires, read by the composition gate of criterion 10.9.                                                                                                              |
| Capacity Total              | The number of Job Records a Driver holds across every Queue Name, in every state except Dead — what the Maximum Job Count bounds.                                                                                                                             |
| Timer                       | The injected source of a cancellable delay. Distinct from the Clock: the Clock answers what time it is, the Timer waits.                                                                                                                                      |

## Architecture

The member is one package, `packages/os/queue`, scope `@stackra/queue`, tag `tier:lib`, archetype `platform`. It holds four sibling subjects under `src/`: `core/` (the Port Type, the value types, the guards, the `Clock` and `Timer` ports, the Keyed Provider Definition), `drivers/` (the two Drivers), `worker/` (the consumption loop) and `errors/`. A Producer resolves the Keyed Token and calls the port; a Composition Author constructs a Worker over a resolved port.

```mermaid
graph TD
    P["Producer<br/>resolve(QUEUE)"] --> KB["Keyed binding QUEUE"]
    CA["Composition Author<br/>createWorker({ queue, handlers })"] --> W["Worker<br/>src/worker"]
    W --> KB
    KB -->|"key: memory<br/>(default)"| MEM["MemoryQueue<br/>bounded · leased · dead-lettering"]
    KB -->|"key: null"| NUL["NullQueue<br/>holds nothing"]
    MEM --> CLK["Clock"]
    W --> CLK
    W --> TMR["Timer"]
    MEM --> REP1["DriverCapabilityReport<br/>memory"]
    NUL --> REP2["DriverCapabilityReport<br/>null"]
    subgraph core ["src/core — port, value types, guards, ports, Key Table"]
      KB
      CLK
      TMR
    end
    subgraph drivers ["src/drivers"]
      MEM
      NUL
      REP1
      REP2
    end
    subgraph worker ["src/worker"]
      W
    end
```

Two placements are worth stating rather than assuming. **The capability guards live on the enqueue side, in `core/`, not in the Drivers** — criteria 5.6, 6.8 and 8.6 require the _Queue Surface_ to refuse an operation a Driver does not hold, and a guard written once beside the report cannot be forgotten by a Driver Author, which is precisely the failure the reference shows three times. **The Worker Surface is a sibling of `drivers/`, not a member of it** — a Worker is composed over whichever Driver answered and belongs to none of them, exactly as spec 014 placed its decorators in `core/` rather than in `drivers/`.

### Dependency direction

`worker/` imports `core/`. `drivers/` imports `core/`. `core/` imports neither. `errors/` imports nothing but `@stackra/contracts` types. No direction is reversed anywhere, and nothing in the member imports `@stackra/container`'s runtime — only its `define*` verbs, at the two Provider-Definition files and the one blocked module file. The member declares no external runtime dependency at all (criterion 14.7). The tier rule (`tier:lib` may depend on `tier:config` and other libs, never on `tier:service`) is enforced by Turborepo `boundaries` and `tags`, not by this design.

### The lease state machine

Four states, and every transition is either an operation a caller invoked or a Reclaim materialising an instant that has passed. There is no timer and no background task.

```mermaid
stateDiagram-v2
    [*] --> Delayed: enqueue with a Delay Duration<br/>readyAt = now + delayMs
    [*] --> Ready: enqueue with no Delay Duration<br/>readyAt = now
    Delayed --> Ready: observation instant reaches readyAt<br/>(no state is written)
    Ready --> Leased: reserve<br/>lease = mint(id, deliveries)<br/>leaseExpiresAt = now + leaseDurationMs
    Leased --> Ready: Reclaim — leaseExpiresAt has passed<br/>attempts += 1 · lease cleared
    Leased --> Delayed: retry(lease, delayMs)<br/>attempts += 1 · readyAt = now + backoff · lease cleared
    Leased --> Acknowledged: acknowledge(lease)<br/>record removed · Idempotency Key released
    Leased --> Dead: bury(lease, cause)<br/>Dead Job written, then record removed
    Acknowledged --> [*]
    Dead --> Ready: retryDeadJob(id)<br/>a new Job Record · attempts = 0
    Dead --> [*]: removeDeadJob(id) · or eviction at the Maximum Dead Job Count
```

The state is never stored. It is computed, at the instant of observation, from three recorded fields:

| Observation at instant `t`              | State                   |
| --------------------------------------- | ----------------------- |
| `lease === null && readyAt > t`         | Delayed                 |
| `lease === null && readyAt <= t`        | Ready                   |
| `lease !== null && leaseExpiresAt > t`  | Leased                  |
| `lease !== null && leaseExpiresAt <= t` | Ready — pending Reclaim |

This is why criteria 14.4, 14.5 and 14.6 hold without a test suspending: advancing the injected Clock past a Lease Expiry Instant, a Ready Instant or a backoff instant changes the answer of the next observation, and no timer has to fire for it to. It is also why `count` is insensitive to Reclaim: a lease-expired Job is counted once either way, as Leased before and as Ready after, and criterion 1.7's total is unchanged.

### A lease that expires mid-Handler, and the fence that makes it safe

This is the sequence a wrong design loses Jobs in. Worker A reserves, its Handler runs long, the lease expires, Worker B reserves the same Job, and then Worker A finishes. Without a fence, A's acknowledgement deletes the Job that B is running, and B's later acknowledgement reports nothing — one delivery's work is thrown away and nothing records it.

```mermaid
sequenceDiagram
    participant A as Worker A
    participant Q as Queue Instance
    participant B as Worker B
    A->>Q: reserve("default")
    Q->>Q: lease = "j7:1" · leaseExpiresAt = T+60000 · attempts stays 0
    Q-->>A: DeliveredJob{ id: j7, lease: "j7:1", attempts: 0 }
    Note over A: Handler runs longer than the Lease Duration
    B->>Q: reserve("default")
    Q->>Q: Reclaim — "j7:1" expired: attempts 0 → 1 · lease cleared
    Q->>Q: lease = "j7:2" · leaseExpiresAt = T+120000
    Q-->>B: DeliveredJob{ id: j7, lease: "j7:2", attempts: 1 }
    A->>Q: acknowledge("j7:1")
    Q-->>A: false — the current lease is "j7:2"
    A->>A: Lease Loss reported to the Job Failure Handler
    B->>Q: acknowledge("j7:2")
    Q-->>B: true — record removed, Idempotency Key released
```

Four consequences, each of which a criterion or a Property pins down:

- **The Job Identity is stable and the Lease Token is not.** `j7` is what both deliveries carry (criterion 2.7) and what every diagnostic names; `j7:1` and `j7:2` are what the two deliveries are allowed to act on. The token is `<jobIdentity>:<deliveryOrdinal>` — deterministic, needing no randomness source, and readable in a log.
- **A stale token is exactly criterion 2.9's case.** "A Job Identity the Queue Instance holds no Leased Job for" includes a Job whose current lease is a different delivery, so `acknowledge` reports that no Job was acknowledged, and `retry` and `bury` do the same. A Worker whose Handler failed after losing its lease therefore cannot double-delay the Job or write a second Dead Job.
- **The redelivery is never a duplicate record.** Reclaim mutates the one Job Record in place; it does not copy it. That is the difference from the reference, which re-pushed a _new_ Job on failure and so reset the Attempt Count to zero for ever (defect 2).
- **Worker A's Handler ran, and the work may have happened twice.** Nothing in this design prevents that, because nothing can: at-least-once is the guarantee, and `requirements.md` Assumption 2 states the obligation it places on a Handler Author. A Lease Loss is reported rather than swallowed so the duplicate is visible; Open Question 2 records that `requirements.md` names no counter for it.

A Job whose process dies before it can report anything is redelivered with its Attempt Count increased, and is buried only when some delivery ends in a recorded failure (criterion 4.1 is about a Handler raising). A Handler that keeps crashing the process therefore keeps coming back; the Attempt Count on the Delivered Job is what a Handler Author reads to refuse it. This is a property of at-least-once, not a gap in the design, and no criterion asks for more.

### The Worker loop

```mermaid
sequenceDiagram
    participant W as Worker
    participant Q as Queue Instance
    participant H as Handler
    participant T as Timer
    loop while running
        alt in-flight = Maximum Concurrent Handler Count
            W->>W: await the first in-flight Handler to settle
        else capacity available
            W->>Q: reserve(queueName)
            alt a Job
                Q-->>W: DeliveredJob
                W->>H: invoke, raced against the Handler Timeout
                alt Handler returns
                    W->>Q: acknowledge(lease)
                else Handler raises, attempts < ceiling
                    W->>Q: retry(lease, { delayMs: backoff(attempts) })
                else Handler raises, attempts >= ceiling
                    W->>Q: bury(lease, cause)
                end
            else no Job
                Q-->>W: null
                W->>T: delay(pollIntervalMs)
            else reserve raises
                Q-->>W: error
                W->>W: Driver Failure Handler
                W->>T: delay(pollIntervalMs)
            end
        end
    end
```

The loop is a `while`, not a recursion: defect 9's `poll()` calls itself without awaiting whenever a Job was found, which grows the stack for as long as the queue is non-empty. In-flight Handlers are held in a `Set<Promise<void>>` and the ceiling is enforced by awaiting `Promise.race(inFlight)` — so a Worker at its ceiling requests nothing (criterion 9.2) without polling to discover that it is full.

## Components

### 1. `Queue` — the Port Type

**Responsibility:** the whole contract every Driver satisfies and every Producer, Worker and Composition Author programs against.

**Location:** `src/core/queue.interface.ts`. In this package, not in `@stackra/contracts`, per ADR-0035 and criterion 10.6. Named `Queue` for the capability, per ADR-0038 Amendment 1 and criterion 10.2 — not `IQueueConnection`, not `QueueDriver`, and nothing in the member names the implementation set "connectors" (criterion 10.12).

```typescript
/**
 * The capability: hand work to something that will run it later, and know
 * afterwards whether it ran, will run, or failed for the last time.
 *
 * @remarks
 * Delivery is **at-least-once under a lease**. `reserve` does not remove a Job;
 * it marks it held until a Lease Expiry Instant and mints a Lease Token naming
 * that delivery. `acknowledge`, `retry` and `bury` take the Lease Token rather
 * than the Job Identity, so a Worker whose lease expired mid-Handler cannot act
 * on a Job a second Worker now holds. Every Handler must therefore be idempotent.
 *
 * Every duration is a count of **milliseconds**.
 */
export interface Queue {
  /**
   * What this Driver records, and which Broker Credentials its Driver
   * Configuration must carry. Read by the enqueue-side guards at call time and
   * by the composition gate at startup — criteria 5.6, 6.8, 8.6, 10.7, 10.9.
   */
  readonly capabilities: DriverCapabilityReport;

  /**
   * Record one Job.
   *
   * @param name - the Job Name a Handler is registered under
   * @param payload - the Job's data, held unchanged until delivery
   * @param options - the Queue Name, Delay Duration, Idempotency Key and per-Job ceiling
   * @returns the Job Identity, and whether this call is what recorded it
   * @throws {InvalidJobNameError} When the Job Name is blank.
   * @throws {InvalidQueueNameError} When a supplied Queue Name is blank.
   * @throws {InvalidDelayDurationError} When a Delay Duration is negative or non-finite.
   * @throws {InvalidIdempotencyKeyError} When a supplied Idempotency Key is blank.
   * @throws {UnsupportedCapabilityError} When an option names a behaviour this Driver does not record.
   * @throws {QueueAtCapacityError} When the Driver already holds its Maximum Job Count.
   */
  enqueue<T>(name: string, payload: T, options?: EnqueueOptions): Promise<EnqueueResult>;

  /**
   * Record a Job List, one result per position, in the order supplied.
   *
   * @remarks
   * Every Job in the list is validated, and the Capacity Total checked against
   * the whole list, **before** the first Job Record is written — so a rejection
   * records nothing and a Producer never sees a half-applied batch.
   */
  enqueueMany(jobs: readonly JobRequest[]): Promise<readonly EnqueueResult[]>;

  /**
   * Deliver the Ready Job with the earliest Ready Instant under one Queue Name,
   * or report that none is available.
   *
   * @param queueName - defaults to the Default Queue Name
   * @returns the Delivered Job, or `null` where the Queue Name holds no Ready Job,
   *   is paused, or holds only Delayed and Leased Jobs
   */
  reserve(queueName?: string): Promise<DeliveredJob | null>;

  /**
   * Remove the Job one delivery holds and release its Idempotency Key.
   *
   * @param lease - the Lease Token the Delivered Job carried
   * @returns `true` where one Job was removed; `false` on a Lease Loss
   */
  acknowledge(lease: string): Promise<boolean>;

  /**
   * Return the Job one delivery holds as a Delayed Job, with its Attempt Count
   * increased by one and its Ready Instant advanced by `delayMs`.
   *
   * @returns `true` where the Job was returned; `false` on a Lease Loss
   */
  retry(lease: string, options: RetryOptions): Promise<boolean>;

  /**
   * Record the Job one delivery holds as a Dead Job and remove it from the queue.
   *
   * @remarks
   * The Dead Job is written **before** the Job Record is removed. A failure
   * between the two leaves the Job leased and the Dead Job recorded, so the
   * Job returns at its Lease Expiry Instant and may be recorded twice — the
   * prefix over-records rather than losing. The reverse order loses the Job.
   *
   * @returns `true` where the Job was recorded and removed; `false` on a Lease Loss
   * @throws {UnsupportedCapabilityError} When this Driver records no Dead Job.
   */
  bury(lease: string, cause: DeadJobCause): Promise<boolean>;

  /** The Ready, Leased and Delayed Jobs held under one Queue Name — criteria 1.7, 5.7. */
  count(queueName?: string): Promise<number>;

  /** Remove every Job held under one Queue Name and release the storage it occupied. */
  purge(queueName?: string): Promise<void>;

  /**
   * Stop delivery from one Queue Name. Enqueues and acknowledgements continue.
   *
   * @throws {UnsupportedCapabilityError} When this Driver records no paused Queue Name.
   */
  pause(queueName?: string): Promise<void>;

  /** Resume delivery from one Queue Name. Resuming a Queue Name that is not paused is not an error. */
  resume(queueName?: string): Promise<void>;

  /** Whether one Queue Name is paused — criteria 8.3, 8.7. */
  isPaused(queueName?: string): Promise<boolean>;

  /** Every Dead Job this Queue Instance holds, ordered by Recorded Instant, earliest first. */
  deadJobs(): Promise<readonly DeadJob[]>;

  /**
   * Record a fresh Job carrying a Dead Job's Job Name, payload and Queue Name,
   * with an Attempt Count of zero, and stop holding that Dead Job.
   *
   * @returns the new Job's result, or `null` where no Dead Job carries that Job Identity
   */
  retryDeadJob(jobIdentity: string): Promise<EnqueueResult | null>;

  /** Stop holding one Dead Job. Reports whether one was held. */
  removeDeadJob(jobIdentity: string): Promise<boolean>;

  /** Release everything this Queue Instance holds — criterion 7.8. */
  close(): Promise<void>;
}
```

**Why `retry` and `bury` are on the port at all.** Requirement 3 makes the _Worker Surface_ responsible for the retry decision and Requirement 4 for the burial, and both need a Driver operation to effect it. Splitting them (`retry` for the bounded case, `bury` for the exhausted one) rather than a single `fail(lease)` that decides internally keeps the policy — the Maximum Attempt Count, the Backoff Delay, the Handler Timeout — in one place a Composition Author configures, and keeps every Driver free of it. The reference put the policy in the Worker and the Attempt Count in the Driver, and the two never met (defect 2).

**What is deliberately absent.** No `push`/`later`/`bulk` triplet — `later` is `enqueue` with `delayMs`, and the reference's separate `later` is where two of its Drivers dropped the delay (defect 5). No `pop`: the name says the Job leaves, which is the category error defect 1 names. No `remove(jobId)`: nothing in Requirements 1–14 asks a Producer to cancel an enqueued Job, and a cancellation that races a delivery is a behaviour with its own criteria. No `size()` meaning something other than what it says (defect 10): `count` is defined by criterion 1.7 and the Memory Driver computes exactly that.

### 2. The value types

**Location:** `src/core/`, one symbol per file.

```typescript
/** What a Producer may say about one Job at enqueue time. */
export interface EnqueueOptions {
  /** Defaults to the Default Queue Name, `"default"`. */
  readonly queueName?: string;
  /** Milliseconds by which this Job's Ready Instant is advanced — criteria 5.1, 5.5, 5.6. */
  readonly delayMs?: number;
  /** The Producer's own key. Never derived from the payload — criteria 6.5, 6.6. */
  readonly idempotencyKey?: string;
  /** This Job's own ceiling. Where absent, the Worker's configured value applies. */
  readonly maximumAttemptCount?: number;
}

/** One position of a Job List. */
export interface JobRequest<T = unknown> {
  readonly name: string;
  readonly payload: T;
  readonly options?: EnqueueOptions;
}

/**
 * What an enqueue reports.
 *
 * @remarks
 * `enqueued` is `false` only in criterion 6.2's case: an Idempotency Key the
 * Queue Instance already holds an unacknowledged Job under, whose Job Identity
 * is returned instead. A discriminated result rather than a bare string, because
 * a Producer that cannot tell the two apart cannot tell a de-duplicated retry
 * from a fresh handoff.
 */
export interface EnqueueResult {
  readonly jobIdentity: string;
  readonly enqueued: boolean;
}

/** One delivery of one Job. */
export interface DeliveredJob<T = unknown> {
  /** Stable across every redelivery of this Job — criterion 2.7. */
  readonly jobIdentity: string;
  /** Fresh on every delivery. Required by `acknowledge`, `retry` and `bury`. */
  readonly lease: string;
  readonly name: string;
  readonly payload: T;
  readonly queueName: string;
  /** Deliveries of this Job that ended without an acknowledgement — criteria 2.5, 2.6, 3.2. */
  readonly attempts: number;
  /** This Job's own ceiling, or `null` where the Worker's configured value applies. */
  readonly maximumAttemptCount: number | null;
  readonly enqueuedAt: Date;
  /** This delivery's Lease Expiry Instant — criterion 2.8. */
  readonly leaseExpiresAt: Date;
}

/** A final failure, normalised so a Dead Job is loggable and retains no closure scope. */
export interface DeadJobCause {
  readonly name: string;
  readonly message: string;
  readonly stack?: string;
}

/** What a Dead Job records — criterion 4.2, plus the Queue Name a re-enqueue restores. */
export interface DeadJob<T = unknown> {
  readonly jobIdentity: string;
  readonly name: string;
  readonly payload: T;
  readonly queueName: string;
  readonly attempts: number;
  readonly cause: DeadJobCause;
  readonly recordedAt: Date;
}

/** What `retry` needs from the Worker Surface. */
export interface RetryOptions {
  /** The Backoff Delay for this Job's new Attempt Count — criterion 3.3. */
  readonly delayMs: number;
}
```

**`DeadJobCause` is a normalisation, and criterion 4.2 says "the error of the final attempt".** A thrown value is an arbitrary object that may hold a reference to the Handler's whole scope; a Dead Job outlives the attempt by design, so retaining the thrown value turns a bounded dead-letter store into an unbounded retainer. The reading taken: the Dead Job records the error's `name`, `message` and `stack`, which is what a person inspecting it reads, and Property 26 asserts all three survive.

### 3. `Clock` and `Timer` — the two injected dependencies

**Location:** `src/core/clock.interface.ts`, `src/core/system-clock.ts`, `src/core/timer.interface.ts`, `src/core/system-timer.ts`, with tokens in `src/core/queue.token.ts` and siblings.

```typescript
/** The source of the current instant — criterion 14.2. */
export interface Clock {
  now(): Date;
}

/** The source of a cancellable delay — criterion 14.3. */
export interface Timer {
  /**
   * Begin a delay.
   *
   * @param milliseconds - the duration to wait
   * @returns a handle whose `elapsed` settles when the delay ends
   */
  delay(milliseconds: number): Delay;
}

/** One pending delay. */
export interface Delay {
  /** Settles when the delay ends, or never if the delay is cancelled first. */
  readonly elapsed: Promise<void>;
  /** Clear the underlying timer, so a settled race leaves no handle holding the process open. */
  cancel(): void;
}
```

`Clock` is narrower than `@stackra/testing`'s `TestClock` and satisfied by it structurally, exactly as spec 014's `Clock` is — a test passes `createTestClock()` where production passes `systemClock`. Spec 014's Open Question 1 owns the question of who declares `Clock` and the Token Identity `"Clock"`; this member declares it locally and will re-export if `@stackra/contracts` later owns it. That question is **not** reopened here.

`Timer` is new, and it is the reason `cancel()` is on the handle: the Handler Timeout is a race between the Handler's promise and a delay, and a delay that is not cancelled when the Handler wins is a `setTimeout` keeping the event loop alive for up to the Handler Timeout after every successful Job. The reference cleared its timer in both branches, which is the one thing its timeout code got right.

### 4. `MemoryQueue` — the Driver that holds Jobs, bounded and leased

**Responsibility:** hold Job Records and Dead Jobs in the memory of the process that enqueued them, and implement every operation of the port honestly.

**Location:** `src/drivers/memory/`. The directory is named `drivers`, per criterion 10.5 and spec 013's criterion 7.5.

State: `Map<string, JobRecord>` keyed by Job Identity, a `Map<string, string>` from Idempotency Key to Job Identity, a `Set<string>` of paused Queue Names, an array of Dead Jobs in Recorded Instant order, and a counter of minted identities. No auxiliary index by Queue Name: a linear scan over the Job Records is what selects a delivery, and at the Maximum Job Count the scan is bounded by that number. An index is an optimisation this member has no measurement to justify, and a second structure is a second thing that can disagree with the first.

**Reserve, the one algorithm worth writing out.** Reclaim, then select, then lease — in that order, in one synchronous block.

```
reserve(queueName = DEFAULT):
    assertQueueName(queueName)
    if pausedQueueNames.has(queueName):          # criterion 8.1
        return null
    t ← clock.now()

    # Reclaim — materialises Observation-Time Evaluation, criteria 2.4, 2.5
    for each record in jobs.values() where record.queueName = queueName:
        if record.lease ≠ null and record.leaseExpiresAt ≤ t:
            record.attempts ← record.attempts + 1
            record.lease ← null
            record.leaseExpiresAt ← null

    # Select — criterion 1.4: the earliest Ready Instant, ties broken by mint order
    candidate ← null
    for each record in jobs.values() where record.queueName = queueName:
        if record.lease = null and record.readyAt ≤ t:
            if candidate = null or record.readyAt < candidate.readyAt
               or (record.readyAt = candidate.readyAt and record.ordinal < candidate.ordinal):
                candidate ← record
    if candidate = null:
        return null                               # criteria 1.5, 5.2

    # Lease — criteria 2.1, 2.8
    candidate.deliveries ← candidate.deliveries + 1
    candidate.lease ← candidate.jobIdentity + ":" + candidate.deliveries
    candidate.leaseExpiresAt ← t + leaseDurationMs
    return deliveredJobFrom(candidate)            # criteria 2.6, 2.7
```

**Reclaim increases the Attempt Count exactly once per expired lease**, because it clears the lease in the same step. A second `reserve` at a later instant finds `lease = null` and increases nothing. A `count` performs no Reclaim at all — it does not need to, since a lease-expired Job is counted whether it is classified Leased or Ready, so `count` stays a pure read.

**Every operation body contains no `await`.** That is the mechanism behind criterion 6.3: `enqueue` checks the Idempotency Key index and writes the Job Record within one synchronous block, so two enqueues carrying one Idempotency Key cannot interleave between the check and the write, and exactly one reports `enqueued: true`. The methods are `async` because the port is; the critical sections are not. Spec 014's design states the same mechanism for its conditional write and gives the reference's counter-example; it is not re-argued here.

**Ties in the Ready Instant are broken by mint order.** Criterion 1.4 names only the earliest Ready Instant, and every Job enqueued in one millisecond with no Delay Duration shares one. Falling back to the mint ordinal makes delivery first-in-first-out within an instant, which is what criterion 1.6's Job List and criterion 8.4's resume both read as "in order". An unspecified tiebreak would make Property 3 unfalsifiable.

**Capacity.** The Capacity Total is the number of Job Records held, across every Queue Name, in every state (criterion 7.4). A Dead Job is **not** in the Capacity Total — it left the queue (criterion 4.3) and is bounded separately by the Maximum Dead Job Count (criterion 4.9). `enqueue` compares the Capacity Total against the Maximum Job Count before minting anything; `enqueueMany` compares the total plus the whole list length, so a batch that would cross the ceiling rejects without recording a prefix.

**Defaults, all milliseconds.** `requirements.md` Assumption 5 defers every one of them to this document. Each is a number a Composition Author overrides in a Key Entry; none is a measurement.

| Setting                          | Default | Why this number                                                                                                                                                                                                                                         |
| -------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lease Duration                   | 60_000  | Twice the default Handler Timeout, so the default pairing cannot expire a lease under a Handler that is still inside its own budget. See Open Question 3.                                                                                               |
| Maximum Job Count                | 10_000  | The reference has no ceiling at all. Ten thousand held Jobs is a bounded process cost well above a healthy backlog, and an order of magnitude above spec 014's 1000 Entries because a burst of enqueues is normal where a burst of cache writes is not. |
| Maximum Dead Job Count           | 100     | A Dead Job is read by a person. A hundred is enough to see a pattern and small enough that the bound is not itself the leak it exists to prevent.                                                                                                       |
| Maximum Attempt Count            | 3       | The reference's `tries: 3`, carried across unchanged.                                                                                                                                                                                                   |
| Backoff base                     | 1_000   | The reference's `backoffMs: 1000`.                                                                                                                                                                                                                      |
| Maximum Backoff Delay            | 30_000  | The reference's `maxBackoffMs: 30000`.                                                                                                                                                                                                                  |
| Handler Timeout                  | 30_000  | The reference's `timeoutMs: 30000`.                                                                                                                                                                                                                     |
| Poll Interval                    | 500     | The reference's `pollIntervalMs: 500`.                                                                                                                                                                                                                  |
| Shutdown Grace Period            | 10_000  | No precedent — the reference has no graceful stop. Long enough for a Handler that is nearly done, shorter than the Handler Timeout so a stop cannot outlast one Job's budget.                                                                           |
| Maximum Concurrent Handler Count | 1       | No precedent — the reference has no concurrency at all. One is the only value that asks nothing of a Handler Author; parallelism is opted into.                                                                                                         |

### 5. `NullQueue` — the Driver that holds nothing

**Location:** `src/drivers/null/null-queue.ts`. Every criterion of Requirement 11 is one line.

The one worth stating: **the Null Driver's report records that it holds a Job under an Idempotency Key, and criterion 11.6 deliberately does not list that flag among the three it denies.** A Driver that holds nothing holds at most one unacknowledged Job under every key vacuously, so accepting the key is the honest answer and criterion 11.4 requires acceptance. Denying it would make criterion 6.8 fire and turn "caching the handoff off" into "every enqueue that carries an Idempotency Key now throws" — the same defect shape spec 014 avoided by having its Null Driver report that a conditional write _did_ store.

Its Delayed-Job, paused-Queue-Name and Dead-Job flags are `false`, so criteria 5.6, 8.6 and 11.5 hold: a Delay Duration and a `pause` are refused with a diagnostic naming the Driver, and `deadJobs()` is empty because nothing can be buried through a Driver that delivers nothing.

### 6. The Driver Capability Report and the guards that read it

**Responsibility:** make a capability gap a diagnostic at the call site and a failure at composition time, instead of a silently discarded option.

**Location:** `src/core/driver-capability-report.interface.ts`, `src/core/driver-capability-reports.ts` (the published aggregate, criterion 10.7), `src/core/behaviour-map.ts` (criterion 10.9), `src/core/assert-capability.ts` (criteria 5.6, 6.8, 8.6), `src/core/describe-driver-config.ts` (criterion 12.3).

```typescript
/**
 * What one Driver records, declared by that Driver and published by the package.
 *
 * @remarks
 * Criterion 10.8 fixes the four behaviour fields. `requiredCredentials` is a
 * fifth, carrying **field names only and never a value** — it is what the
 * composition gate of criterion 12.2 checks for presence and what
 * `describeDriverConfig` redacts for criterion 12.3.
 */
export interface DriverCapabilityReport {
  /** The Token Identity of the Driver this report describes. */
  readonly driver: string;
  /** Whether this Driver holds a Job whose Ready Instant has not passed — criterion 5.6. */
  readonly delayedJob: boolean;
  /** Whether this Driver holds a paused Queue Name — criterion 8.6. */
  readonly pausedQueueName: boolean;
  /** Whether this Driver holds at most one unacknowledged Job under an Idempotency Key — criterion 6.8. */
  readonly idempotencyKey: boolean;
  /** Whether this Driver holds a Dead Job — criteria 4.1, 11.5. */
  readonly deadJob: boolean;
  /** Driver Configuration field names this Driver requires as a Broker Credential. Names, never values. */
  readonly requiredCredentials: readonly string[];
}
```

```typescript
/** Every report the Queue Package publishes, by Driver Token Identity — criterion 10.7. */
export const driverCapabilityReports: Readonly<Record<string, DriverCapabilityReport>>;

/** Which capability a Driver Configuration field's presence requires — criterion 10.9. */
export const behaviourMap: Readonly<Record<string, keyof DriverCapabilityReport>>;
```

Three things make this honest rather than decorative:

- **One declaration, two readers.** A Driver declares its report once, beside itself; `driverCapabilityReports` aggregates by Driver Token Identity and the Driver exposes the same object as `queue.capabilities`. The guard and the report therefore cannot disagree. What _can_ disagree is the report and the Driver's behaviour — which is exactly what Property 57 generates against, driver by driver and flag by flag.
- **The aggregate is keyed by Driver Token Identity, not by Key.** Criterion 10.7 counts one report per Driver the Key Table records, and the Key Table is the one structure that cannot be written until `defineKeyed` exists. Keying the published aggregate by Token Identity lets Requirement 10's report half be built and tested today; the Key-to-report view is one `Object.fromEntries` in the blocked module file.
- **The Behaviour Map is data, so a future field is gated by adding a row.** Today it holds one entry — `maximumDeadJobCount → deadJob` — because that is the only Driver Configuration field in scope whose presence implies a capability. `leaseDurationMs` and `maximumJobCount` imply none: every Driver leases and every Driver has some ceiling. The Null Driver's Key Entry recording a `maximumDeadJobCount` is exactly the composition failure criterion 10.9 describes, and it is the failure a reviewer would otherwise never see.

### 7. The Worker Surface

**Responsibility:** one bounded consumption loop over one Queue Name of one Queue Instance, owning the retry policy, the dead-letter decision, the two failure handlers and the graceful stop.

**Location:** `src/worker/`, published at the `./worker` subpath.

```typescript
/** Run one Job. Registered under one Job Name. */
export type Handler<T = unknown> = (job: DeliveredJob<T>) => void | Promise<void>;

/** What the Worker Surface takes. Every duration is a count of milliseconds. */
export interface WorkerOptions {
  /** The resolved Queue Instance this Worker consumes from. */
  readonly queue: Queue;
  /** Defaults to the Default Queue Name. */
  readonly queueName?: string;
  /** One Handler per Job Name. A delivered Job Name absent here is criterion 3.8. */
  readonly handlers: Readonly<Record<string, Handler>>;
  /** Criteria 9.1, 9.2, 9.9. Defaults to 1. */
  readonly maximumConcurrentHandlerCount?: number;
  /** Criteria 9.3, 9.4. Defaults to 500. */
  readonly pollIntervalMs?: number;
  /** Criteria 3.1, 4.1, 3.9. Defaults to 3. Overridden per Job by `EnqueueOptions`. */
  readonly maximumAttemptCount?: number;
  /** Criteria 3.6, 3.10. Defaults to 30_000. */
  readonly handlerTimeoutMs?: number;
  /** Criterion 3.3. Defaults to 1_000. */
  readonly backoffMs?: number;
  /** Criterion 3.5. Defaults to 30_000. */
  readonly maximumBackoffMs?: number;
  /** Criteria 9.7, 9.8. Defaults to 10_000. */
  readonly shutdownGracePeriodMs?: number;
  /** The Job Failure Handler — criteria 4.8, 4.10, and this design's Lease Loss arm. */
  readonly onJobFailure?: (report: JobFailureReport) => void;
  /** The Driver Failure Handler — criterion 9.3. */
  readonly onDriverFailure?: (error: unknown) => void;
  readonly clock?: Clock;
  readonly timer?: Timer;
}

/** One running consumption loop. */
export interface Worker {
  /** Begin consuming. Starting a running Worker starts no second loop — criterion 9.10. */
  start(): void;
  /**
   * Stop consuming and wait.
   *
   * @remarks
   * Requests no further Job immediately (criterion 9.6), then settles once every
   * running Handler has returned (criterion 9.7) or the Shutdown Grace Period has
   * passed (criterion 9.8) — whichever is first. A Handler still running at the
   * grace period keeps its Job leased, so that Job is redelivered rather than lost.
   */
  stop(): Promise<void>;
  /** Whether a consumption loop is running — criteria 9.7, 9.10. */
  isRunning(): boolean;
  /** Criterion 9.11. */
  stats(): WorkerStats;
}

/** What a Worker reports about itself — criterion 9.11. */
export interface WorkerStats {
  /** Deliveries this Worker acknowledged, where the acknowledgement reported one Job removed. */
  readonly acknowledged: number;
  /** Job Failures this Worker recorded. */
  readonly failures: number;
  /** Handlers running at this instant. */
  readonly running: number;
}

/** The one value the Job Failure Handler receives. */
export type JobFailureReport =
  /** A Handler raised, or exceeded its Handler Timeout — criteria 3.6, 3.7, 3.8. */
  | { readonly kind: "job-failed"; readonly failure: JobFailure }
  /** Recording a Job Failure or a Dead Job raised — criterion 4.8. */
  | { readonly kind: "recording-failed"; readonly failure: JobFailure; readonly error: unknown }
  /** A Dead Job was removed to make room — criterion 4.10. */
  | {
      readonly kind: "dead-job-evicted";
      readonly jobIdentity: string;
      readonly error: DeadJobEvictedError;
    }
  /** An acknowledgement, retry or burial named a lease this Queue Instance no longer holds. */
  | { readonly kind: "lease-lost"; readonly jobIdentity: string; readonly error: LeaseLostError };

/** What the Worker Surface records when a delivery ends badly — criteria 3.6, 3.7. */
export interface JobFailure {
  readonly jobIdentity: string;
  readonly name: string;
  readonly queueName: string;
  /** The Attempt Count the Job was delivered with — criterion 3.7. */
  readonly attempts: number;
  readonly error: unknown;
  readonly failedAt: Date;
}

/**
 * Create a Worker. Validates its whole configuration before returning.
 *
 * @throws {InvalidWorkerConfigError} When the Maximum Concurrent Handler Count,
 *   the Maximum Attempt Count or the Handler Timeout is outside its domain —
 *   criteria 3.9, 3.10, 9.9.
 */
export function createWorker(options: WorkerOptions): Worker;
```

**The Job Failure Handler is one channel with four arms, and that is a reading of `requirements.md` rather than an addition to it.** The Glossary defines the Job Failure Handler as receiving "an error the Worker Surface raised while recording a Job Failure or a Dead Job", which criteria 4.8 and 4.10 invoke. Nothing in Requirement 3 says where a _successfully_ recorded Job Failure becomes readable, and criterion 9.11 counts them — so a Composition Author can know how many there were and not what they were. The `job-failed` arm closes that, the `lease-lost` arm gives this design's fourth outcome a home, and Open Question 2 records both as defect reports against `requirements.md` rather than silently widening a term.

**The retry decision, in the Worker, in one place.**

```
onHandlerOutcome(job, outcome):
    ceiling ← job.maximumAttemptCount ?? options.maximumAttemptCount
    if outcome = returned:
        if await queue.acknowledge(job.lease) is false:
            report lease-lost(job.jobIdentity); return          # the fence
        stats.acknowledged ← stats.acknowledged + 1             # criteria 9.5, 9.11
        return
    failure ← { job.jobIdentity, job.name, job.queueName, job.attempts, outcome.error, clock.now() }
    stats.failures ← stats.failures + 1
    report job-failed(failure)                                  # criteria 3.7, 9.11
    try:
        if job.attempts < ceiling:                              # criterion 3.1
            delay ← min(backoffMs × 2 ^ job.attempts, maximumBackoffMs)   # criteria 3.3, 3.4, 3.5
            if await queue.retry(job.lease, { delayMs: delay }) is false:
                report lease-lost(job.jobIdentity)
        else:                                                   # criterion 4.1
            if await queue.bury(job.lease, normalise(outcome.error)) is false:
                report lease-lost(job.jobIdentity)
    catch error:
        report recording-failed(failure, error)                 # criterion 4.8 — the lease is left to expire
```

**The Attempt Count is zero on a first delivery, and the ceiling counts retries.** Criterion 4.5 records a re-enqueued Dead Job with an Attempt Count of zero, criterion 2.6 delivers a Job carrying its recorded Attempt Count, and criteria 2.5 and 3.2 increase it only when a delivery ends without an acknowledgement. Together those fix the arithmetic: with a Maximum Attempt Count of 3, a permanently failing Job is delivered carrying 0, 1, 2 and 3, and the fourth delivery is the one criterion 4.1 buries — **four deliveries for a ceiling of three.** That off-by-one is the literal reading of criteria 3.1 and 4.1 and this design implements it as written; Open Question 1 records it, names the two criteria that would change if `Maximum Attempt Count` was meant to bound deliveries, and states that no other criterion moves.

**No jitter.** Criterion 3.4 requires the Backoff Delay for an Attempt Count to be strictly greater than the Backoff Delay for each lower one. `backoffMs × 2 ^ attempts` capped at `maximumBackoffMs` is strictly increasing up to the cap and then constant, which is what "up to the Maximum Backoff Delay" admits. A jittered schedule is not; Open Question 7 records that the thundering-herd argument for jitter is real and belongs to a Driver Configuration option and a criterion of its own.

**A Handler that raises and a Handler that times out take one path.** `withHandlerTimeout` races the Handler against `timer.delay(handlerTimeoutMs)` and cancels the delay on either outcome; the timeout arm rejects with a `HandlerTimeoutError` naming the Job Identity and the Handler Timeout (criterion 3.6). Nothing downstream distinguishes them, which is criterion 3.6's "treat that Job as a Job whose Handler raised an error". The timed-out Handler keeps running — a promise cannot be cancelled — and its Job is already being retried; this is the same duplicate-invocation window as a lost lease, and Assumption 2's idempotency obligation is what covers both.

**An unroutable Job Name is a failure, not a drop.** Criterion 3.8: a delivered Job Name with no registered Handler records a Job Failure carrying an `UnroutableJobError` and returns the Job as a Delayed Job — so a Worker deployed without a Handler does not consume the Job another Worker could run, and does not spin at zero backoff either, because the return goes through the ordinary backoff path.

### 8. The Keyed Provider Definition — **the one blocked file**

**Location:** `src/core/queue-core.module.ts`.

```typescript
// BLOCKED: defineKeyed does not exist (spec 013, no packages/os/container/src/keyed/).
export const queueKeyed = defineKeyed(QUEUE, {
  keys: {
    memory: {
      driver: memoryQueue,
      config: { leaseDurationMs: 60_000, maximumJobCount: 10_000, maximumDeadJobCount: 100 },
    },
    null: { driver: nullQueue },
  },
  defaultKey: "memory",
});
```

Everything else in this design compiles against what `@stackra/container` publishes today, because the two Driver Provider Definitions are written with `defineFactory` and take their Driver Configuration from a bound value token. When `defineDriver` lands they become `defineDriver(MEMORY_QUEUE, { config: driverConfig<MemoryQueueConfig>(), inject: [CLOCK], useFactory })` and the configuration stops being a separate binding — a two-line change per Driver, in a file this design already names. Open Question 6 records how the task plan orders around the block; criteria 2.10, 10.1, 10.3, 10.4, 10.9, 10.10 and 12.2 are the seven that wait on it.

## Folder structure

Every file this member adds. One exported symbol per file (ADR-0010), `__tests__/` beside the code under test (ADR-0034), a module header on every file (ADR-0011). Exactly one file is blocked.

```text
packages/os/queue/
├── src/
│   ├── core/
│   │   ├── queue.interface.ts                      Queue — the Port Type (10.2, 10.6)
│   │   ├── enqueue-options.interface.ts            EnqueueOptions
│   │   ├── job-request.interface.ts                JobRequest
│   │   ├── enqueue-result.interface.ts             EnqueueResult (6.1, 6.2)
│   │   ├── delivered-job.interface.ts              DeliveredJob (2.6, 2.7)
│   │   ├── dead-job.interface.ts                   DeadJob (4.2)
│   │   ├── dead-job-cause.interface.ts             DeadJobCause
│   │   ├── retry-options.interface.ts              RetryOptions
│   │   ├── driver-capability-report.interface.ts   DriverCapabilityReport (10.8)
│   │   ├── driver-capability-reports.ts            the published aggregate (10.7)
│   │   ├── behaviour-map.ts                        config field → capability (10.9)
│   │   ├── assert-capability.ts                    5.6, 6.8, 8.6
│   │   ├── describe-driver-config.ts               redaction (12.3)
│   │   ├── clock.interface.ts                      Clock (14.2)
│   │   ├── system-clock.ts                         the production Clock
│   │   ├── timer.interface.ts                      Timer, Delay (14.3)
│   │   ├── system-timer.ts                         the production Timer
│   │   ├── default-queue-name.ts                   "default" (1.3)
│   │   ├── assert-job-name.ts                      1.8
│   │   ├── assert-queue-name.ts                    1.9
│   │   ├── assert-delay-duration.ts                5.5
│   │   ├── assert-idempotency-key.ts               6.7
│   │   ├── assert-positive-integer.ts              shared by 3.9, 4.11, 7.6, 9.9
│   │   ├── assert-positive-duration.ts             shared by 2.10, 3.10
│   │   ├── backoff-for.ts                          3.3, 3.4, 3.5
│   │   ├── queue.token.ts                          QUEUE — the Keyed Token
│   │   ├── clock.token.ts                          CLOCK
│   │   ├── timer.token.ts                          TIMER
│   │   ├── queue-core.module.ts                    ← BLOCKED on defineKeyed (10.1, 10.3, 10.4, 10.9, 10.10, 12.2)
│   │   ├── index.ts                                ./core subpath — exports the module too
│   │   └── __tests__/
│   │       ├── assert-capability.test.ts
│   │       ├── assert-guards.test.ts               the six guard functions
│   │       ├── backoff-for.test.ts
│   │       ├── describe-driver-config.test.ts
│   │       ├── driver-capability-reports.test.ts   10.7
│   │       └── delivered-job.test-d.ts             14.10, vitest typecheck mode
│   ├── drivers/
│   │   ├── memory/
│   │   │   ├── memory-queue.ts                     createMemoryQueue — Requirements 1–8
│   │   │   ├── memory-queue-config.interface.ts    MemoryQueueConfig
│   │   │   ├── job-record.interface.ts             JobRecord — never crosses the boundary
│   │   │   ├── assert-memory-queue-config.ts       2.10, 4.11, 7.6 at Driver construction
│   │   │   ├── memory-queue-capabilities.ts        this Driver's report
│   │   │   ├── define-memory-queue.ts              defineFactory today, defineDriver later
│   │   │   ├── index.ts
│   │   │   └── __tests__/
│   │   │       ├── memory-queue-enqueue.test.ts    Requirement 1, Requirement 5
│   │   │       ├── memory-queue-lease.test.ts      Requirement 2 — the fence
│   │   │       ├── memory-queue-dead-jobs.test.ts  Requirement 4
│   │   │       ├── memory-queue-idempotency.test.ts Requirement 6
│   │   │       ├── memory-queue-capacity.test.ts   Requirement 7
│   │   │       └── memory-queue-pause.test.ts      Requirement 8
│   │   └── null/
│   │       ├── null-queue.ts                       Requirement 11
│   │       ├── null-queue-capabilities.ts          11.6
│   │       ├── define-null-queue.ts
│   │       ├── index.ts
│   │       └── __tests__/null-queue.test.ts
│   ├── worker/
│   │   ├── worker.interface.ts                     Worker
│   │   ├── worker-options.interface.ts             WorkerOptions
│   │   ├── worker-stats.interface.ts               WorkerStats (9.11)
│   │   ├── handler.type.ts                         Handler — declared, unlike the reference's (14.9)
│   │   ├── job-failure.interface.ts                JobFailure (3.7)
│   │   ├── job-failure-report.type.ts              JobFailureReport (4.8, 4.10)
│   │   ├── assert-worker-options.ts                3.9, 3.10, 9.9
│   │   ├── with-handler-timeout.ts                 3.6
│   │   ├── create-worker.ts                        the loop — Requirements 3, 4, 9
│   │   ├── index.ts                                ./worker subpath
│   │   └── __tests__/
│   │       ├── create-worker-retry.test.ts         Requirement 3
│   │       ├── create-worker-dead-letter.test.ts   Requirement 4
│   │       ├── create-worker-loop.test.ts          Requirement 9
│   │       ├── create-worker-shutdown.test.ts      9.6, 9.7, 9.8
│   │       └── with-handler-timeout.test.ts        3.6
│   ├── errors/
│   │   ├── queue.error.ts                          abstract base
│   │   ├── invalid-job-name.error.ts
│   │   ├── invalid-queue-name.error.ts
│   │   ├── invalid-delay-duration.error.ts
│   │   ├── invalid-idempotency-key.error.ts
│   │   ├── unsupported-capability.error.ts
│   │   ├── queue-at-capacity.error.ts
│   │   ├── invalid-driver-config.error.ts
│   │   ├── invalid-worker-config.error.ts
│   │   ├── handler-timeout.error.ts
│   │   ├── unroutable-job.error.ts
│   │   ├── lease-lost.error.ts
│   │   ├── dead-job-evicted.error.ts
│   │   ├── missing-broker-credential.error.ts      12.2
│   │   ├── index.ts
│   │   └── __tests__/queue-errors.test.ts          every code is unique and stable
│   ├── testing/
│   │   ├── create-test-timer.ts                    the controllable Timer (14.3) — see Open Question 5
│   │   ├── index.ts                                ./testing subpath
│   │   └── __tests__/create-test-timer.test.ts
│   ├── index.ts                                    "." — types, tokens, errors. Binds nothing (10.11).
│   └── __tests__/
│       ├── conformance.test.ts                     Requirement 11 + Property 57, both Drivers
│       └── surface.test.ts                         10.11, 10.12, 14.9
├── AGENTS.md                                       records `drivers`, milliseconds, and the fence
├── README.md · CHANGELOG.md · LICENSE
├── manifest.json · package.json · turbo.jsonc · tsconfig.json
├── tsdown.config.ts · vitest.config.ts
```

Three notes on the tree.

**Only `queue-core.module.ts` is blocked, and criterion 2.10 is split across the line.** `assert-memory-queue-config.ts` runs at Driver construction and rejects a non-finite or non-positive Lease Duration today; what waits on `defineKeyed` is only the path by which a _Key Entry_'s Driver Configuration reaches that function. The same split applies to criterion 12.2: `missing-broker-credential.error.ts` and the check are writable now, the composition-time invocation is not.

**`src/index.ts` re-exports a subset of `core`, not all of it.** `queueKeyed` is a binding and criterion 10.11 forbids the root publishing one, so the root exports the Port Type, the value types, `QUEUE`, `CLOCK`, `TIMER`, `Clock`, `Timer`, `DriverCapabilityReport`, `driverCapabilityReports` and the error classes — and not `queueKeyed`. A Composition Author reaches the module at `@stackra/queue/core`. This is spec 014's Open Question 6 and the same template finding; it is not re-raised here.

**`src/testing/` is a fifth subject and a deliberate one.** Criteria 14.4–14.6 need only the injected Clock, which `@stackra/testing` already ships. Criteria 3.6, 9.4 and 9.8 need a controllable `Timer`, which it does not. Publishing the double at `./testing` rather than hiding it in `__tests__/` is what lets a consumer of this package test its own Handlers deterministically; Open Question 5 asks whether it belongs in `@stackra/testing` instead, and the answer changes one import.

## Data model

Nothing here is persisted. The Job Record is the Memory Driver's internal shape and never crosses the package boundary; a Delivered Job and a Dead Job are what cross it.

```mermaid
erDiagram
    QUEUE_INSTANCE ||--o{ JOB_RECORD : holds
    QUEUE_INSTANCE ||--o{ DEAD_JOB : holds
    QUEUE_INSTANCE ||--o{ IDEMPOTENCY_ENTRY : indexes
    QUEUE_INSTANCE ||--o{ PAUSED_QUEUE_NAME : holds
    JOB_RECORD ||--o| IDEMPOTENCY_ENTRY : "keyed by"
    JOB_RECORD {
        string jobIdentity PK
        string name
        string queueName
        int attempts
        int deliveries
        date readyAt
        date leaseExpiresAt
        string lease
        int ordinal
    }
    DEAD_JOB {
        string jobIdentity PK
        string name
        string queueName
        int attempts
        date recordedAt
    }
    IDEMPOTENCY_ENTRY {
        string idempotencyKey PK
        string jobIdentity FK
    }
    PAUSED_QUEUE_NAME {
        string queueName PK
    }
```

```typescript
/** One Job inside the Memory Driver. Never crosses the package boundary. */
export interface JobRecord<T = unknown> {
  readonly jobIdentity: string;
  readonly name: string;
  readonly payload: T;
  readonly queueName: string;
  /** Mint order, the tiebreak when two Jobs share a Ready Instant. */
  readonly ordinal: number;
  readonly enqueuedAt: Date;
  readonly idempotencyKey: string | null;
  /** `null` where the Worker's configured ceiling applies. */
  readonly maximumAttemptCount: number | null;
  /** Deliveries that ended without an acknowledgement — criteria 2.5, 3.2. */
  attempts: number;
  /** Deliveries of this Job, ever. Mints the Lease Token; never decreases. */
  deliveries: number;
  /** The instant from which this Job may be delivered — criteria 5.1, 3.3. */
  readyAt: Date;
  /** The current delivery's token, or `null` where this Job is held by no Worker. */
  lease: string | null;
  /** The current delivery's Lease Expiry Instant, or `null` — criterion 2.8. */
  leaseExpiresAt: Date | null;
}

/** The Memory Driver's Driver Configuration. Every field is JSON-serialisable (spec 013). */
export interface MemoryQueueConfig {
  /** Criterion 2.10. Defaults to 60_000. */
  readonly leaseDurationMs?: number;
  /** Criteria 7.1, 7.6. Defaults to 10_000. */
  readonly maximumJobCount?: number;
  /** Criterion 4.11. Defaults to 100. */
  readonly maximumDeadJobCount?: number;
}
```

| Field                 | Type             | Nullable | Meaning                                                                     | Mutable after write                                                       |
| --------------------- | ---------------- | -------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `jobIdentity`         | `string`         | no       | What every diagnostic and every redelivery names this Job by                | **No** — criterion 2.7 is exactly this immutability                       |
| `name`                | `string`         | no       | Which Handler runs it                                                       | No                                                                        |
| `payload`             | `T`              | no       | The Producer's data, delivered unchanged                                    | No — the Driver never rewrites a payload                                  |
| `queueName`           | `string`         | no       | Which ordered group it belongs to                                           | No — criteria 1.2, 1.3 fix it at enqueue                                  |
| `ordinal`             | `number`         | no       | Mint order, the Ready-Instant tiebreak                                      | No                                                                        |
| `enqueuedAt`          | `Date`           | no       | The Enqueue Instant — the base of criterion 5.1's arithmetic                | No                                                                        |
| `idempotencyKey`      | `string \| null` | yes      | The Producer's key, or none. Released on acknowledge, bury, purge and close | No — a key is never rewritten; the index entry is deleted instead         |
| `maximumAttemptCount` | `number \| null` | yes      | This Job's own ceiling, or the Worker's                                     | No                                                                        |
| `attempts`            | `number`         | no       | Deliveries that ended without an acknowledgement                            | **Yes** — +1 at Reclaim (2.5) and at `retry` (3.2). Never decreases.      |
| `deliveries`          | `number`         | no       | Deliveries ever, which mints the Lease Token                                | **Yes** — +1 per `reserve`. Never decreases, so a token is never reused.  |
| `readyAt`             | `Date`           | no       | The Ready Instant                                                           | **Yes** — advanced by `retry` (3.3). Set once at enqueue otherwise (5.1). |
| `lease`               | `string \| null` | yes      | The current delivery's fence token                                          | **Yes** — set by `reserve`, cleared by Reclaim and `retry`                |
| `leaseExpiresAt`      | `Date \| null`   | yes      | The current delivery's Lease Expiry Instant                                 | **Yes** — with `lease`, always together                                   |
| `DeadJob.recordedAt`  | `Date`           | no       | The Recorded Instant — criterion 4.4's ordering key                         | No                                                                        |
| `DeadJob.cause`       | `DeadJobCause`   | no       | The final attempt's failure, normalised                                     | No                                                                        |
| `MemoryQueueConfig.*` | `number`         | yes      | The three bounds                                                            | No — read once, validated once, at Driver construction                    |

**`lease` and `leaseExpiresAt` move together, always.** They are two fields rather than one because a Lease Token must be comparable without a date comparison, and `leaseExpiresAt` must be readable on the Delivered Job (criterion 2.8). An invariant no code may break: `(lease === null) === (leaseExpiresAt === null)`. A single assertion in the Memory Driver's test helper checks it after every operation of every generated sequence, which is cheaper than a type that makes it unrepresentable and does not distort the record's shape.

**No field is a `Date` in a Driver Configuration**, because spec 013 requires a Key Entry's `config` to have a Serializable Representation. Every duration is a number of milliseconds, which is also why `undefined` rather than `null` is the absent-value spelling in `MemoryQueueConfig` — the three fields are optional inputs with defaults, never recorded absences.

### Migrations

None. Nothing in this member persists anything: the Memory Driver holds its state in process memory and the Null Driver holds none. A future broker-backed Driver brings its own schema and its own spec.

## Error handling

### Error hierarchy

```mermaid
graph TD
    QE["QueueError (abstract)<br/>code: STACKRA_QUEUE_*"] --> IJN["InvalidJobNameError<br/>INVALID_JOB_NAME"]
    QE --> IQN["InvalidQueueNameError<br/>INVALID_QUEUE_NAME"]
    QE --> IDD["InvalidDelayDurationError<br/>INVALID_DELAY_DURATION"]
    QE --> IIK["InvalidIdempotencyKeyError<br/>INVALID_IDEMPOTENCY_KEY"]
    QE --> UC["UnsupportedCapabilityError<br/>UNSUPPORTED_CAPABILITY"]
    QE --> QAC["QueueAtCapacityError<br/>AT_CAPACITY"]
    QE --> IDC["InvalidDriverConfigError<br/>INVALID_DRIVER_CONFIG"]
    QE --> IWC["InvalidWorkerConfigError<br/>INVALID_WORKER_CONFIG"]
    QE --> HT["HandlerTimeoutError<br/>HANDLER_TIMEOUT"]
    QE --> UJ["UnroutableJobError<br/>UNROUTABLE_JOB"]
    QE --> LL["LeaseLostError<br/>LEASE_LOST"]
    QE --> DJE["DeadJobEvictedError<br/>DEAD_JOB_EVICTED"]
    QE --> MBC["MissingBrokerCredentialError<br/>MISSING_BROKER_CREDENTIAL"]
```

```typescript
/** Every error this package raises. A caller branches on `code`, never on a message. */
export abstract class QueueError extends Error {
  abstract readonly code: `STACKRA_QUEUE_${string}`;
}
```

The shape of a concrete error is spec 014's, which took it from `packages/os/container/src/errors/invalid-scope.error.ts`: a `readonly code`, the offending value as a public readonly field, and a message naming both the value and what was expected. It is not re-derived here.

| Failure                                                                        | Detected                                         | Response                                                             | Caller sees                                                                      | Retryable                                |
| ------------------------------------------------------------------------------ | ------------------------------------------------ | -------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------- |
| Blank Job Name                                                                 | `assertJobName`, before any record is written    | Throw                                                                | `InvalidJobNameError` naming the operation (1.8)                                 | No — a program defect                    |
| Blank Queue Name, on any operation that takes one                              | `assertQueueName`, before any effect             | Throw                                                                | `InvalidQueueNameError` naming the supplied value (1.9)                          | No                                       |
| Delay Duration negative or non-finite                                          | `assertDelayDuration`, before the record         | Throw                                                                | `InvalidDelayDurationError` naming the value (5.5)                               | No                                       |
| Blank Idempotency Key                                                          | `assertIdempotencyKey`, before the record        | Throw                                                                | `InvalidIdempotencyKeyError` naming the operation (6.7)                          | No                                       |
| Delay Duration, Idempotency Key or `pause` on an incapable Driver              | `assertCapability`, reading `queue.capabilities` | Throw before any effect                                              | `UnsupportedCapabilityError` naming the Driver and the behaviour (5.6, 6.8, 8.6) | No — the composition is wrong            |
| Capacity Total already at the Maximum Job Count                                | `enqueue`/`enqueueMany`, before minting          | Reject the whole operation, record nothing                           | `QueueAtCapacityError` naming the Queue Name and the ceiling (7.2)               | **Yes** — after an acknowledgement (7.3) |
| Lease Duration, Maximum Job Count or Maximum Dead Job Count outside its domain | Driver construction                              | Throw — the Driver is never constructed                              | `InvalidDriverConfigError` naming the field and the value (2.10, 4.11, 7.6)      | No — Host construction fails             |
| Maximum Attempt Count, Handler Timeout or concurrency outside its domain       | `createWorker`, before returning                 | Throw — no loop starts                                               | `InvalidWorkerConfigError` naming the field and the value (3.9, 3.10, 9.9)       | No                                       |
| Handler raises                                                                 | the Worker's outcome branch                      | Record a Job Failure; `retry` with backoff, or `bury` at the ceiling | the `job-failed` arm of the Job Failure Handler (3.1, 3.7, 4.1)                  | Yes — on the stated schedule             |
| Handler exceeds its Handler Timeout                                            | `withHandlerTimeout`'s race                      | Identical to a raise, with a `HandlerTimeoutError`                   | the same arm, carrying the Job Identity and the timeout (3.6)                    | Yes                                      |
| Delivered Job Name has no registered Handler                                   | the Worker, before invoking anything             | Record a Job Failure; return the Job as a Delayed Job                | `UnroutableJobError` naming the Job Name (3.8)                                   | Yes — the Job stays available            |
| `reserve` raises                                                               | the loop's `try`                                 | Invoke the Driver Failure Handler; wait the Poll Interval; continue  | the raised error, unwrapped (9.3)                                                | Yes — the loop survives                  |
| `acknowledge`, `retry` or `bury` reports `false`                               | the return value, not an exception               | Report a Lease Loss and take no further action on that Job           | the `lease-lost` arm, naming the Job Identity                                    | No — the surviving delivery owns it      |
| `bury` raises, or `retry` raises                                               | the outcome branch's `catch`                     | Report `recording-failed`; **leave the lease to expire** (4.8)       | the `recording-failed` arm                                                       | Yes — by redelivery at lease expiry      |
| A Dead Job is evicted at the Maximum Dead Job Count                            | `bury`, after the write                          | Remove the earliest Recorded Instant; report it                      | the `dead-job-evicted` arm naming the removed Job Identity (4.9, 4.10)           | No — the removed Dead Job is gone        |
| A Key Entry records no Broker Credential a Driver requires                     | composition, against `requiredCredentials`       | Refuse composition                                                   | `MissingBrokerCredentialError` naming the Key and the field (12.2)               | No                                       |
| A Key Entry names an unknown Driver identity                                   | Host construction                                | Spec 013's diagnostic, naming the identity and the Key List (10.10)  | spec 013's error                                                                 | No                                       |
| A Key Entry's config names a behaviour its Driver lacks                        | composition, against the Behaviour Map           | Refuse composition naming the Key and the behaviour (10.9)           | `UnsupportedCapabilityError`                                                     | No                                       |

**No diagnostic ever carries a Broker Credential value.** Every message that names a Driver Configuration is built through `describeDriverConfig(config, report.requiredCredentials)`, which replaces each named field's value with `[redacted]` (criterion 12.3). The two shipped Drivers declare `requiredCredentials: []` (criterion 12.5), so the function is exercised in this member by a test Driver that declares one and holds no value — which is also how criterion 12.4 is checked without a credential existing anywhere.

### Partial-failure ordering

There is no transaction anywhere in this member, and three orderings carry the whole of its safety. Each is chosen so that **any prefix over-delivers or over-records rather than losing**, because a duplicate is reconcilable by an idempotent Handler and a loss is reconcilable by nothing.

1. **A delivery: lease before hand-off.** `reserve` writes `lease`, `leaseExpiresAt` and `deliveries` **before** returning the Delivered Job. A crash between the write and the caller receiving it leaves the Job leased and unacknowledged, so it returns at its Lease Expiry Instant. The reference's order — remove, then hand off, then run — loses the Job at exactly that point, which is defect 1.

2. **A burial: dead-letter write before queue removal.** `bury` appends the Dead Job, evicts at the Maximum Dead Job Count if it must, and only then deletes the Job Record and releases its Idempotency Key. A failure after the append and before the delete leaves the Job leased **and** the Dead Job recorded: the Job returns at lease expiry, is delivered again, fails again, and is recorded a second time. Two Dead Jobs carrying one Job Identity is the observable cost, and the Job Identity is the key a person de-duplicates on. The reverse order — delete, then append — loses the Job whenever the append fails, which is defect 3 with a dead-letter store bolted on.

3. **A retry: one write, or none.** `retry` increases `attempts`, advances `readyAt` and clears the lease in one synchronous block. It cannot half-apply in the Memory Driver. For a Driver where it can, the ordering is: advance `readyAt` and `attempts` first, clear the lease last — so a failure between them leaves the Job leased with its new backoff already recorded, and the lease expiry returns it. The worst prefix delivers the Job **earlier** than its Backoff Delay intended (at lease expiry rather than at `readyAt`, whichever is later — and `reserve` honours `readyAt`, so in fact not even that). Nothing is lost and nothing is duplicated.

The Producer-side ordering is the fourth and simplest: **every validation precedes every write.** `enqueueMany` validates every Job Name, Queue Name, Delay Duration and Idempotency Key in the list, and checks the Capacity Total against the whole list length, before the first record is written — so a rejected batch records nothing (criterion 1.6 returns one identity per position or nothing at all).

## Correctness properties

Property 1: A Job Identity names one Job of one Queue Instance
For every sequence of enqueue operations applied to one Queue Instance, the Job Identity each enqueue returns differs from the Job Identity of every other Job that Queue Instance holds at that instant, including every Dead Job it holds.
**Validates: Requirements 1.1**

Property 2: An enqueue records the Queue Name it was given, or the default
For every Job Name, payload and enqueue option set, the Job Record the Queue Instance holds carries the Queue Name the options named where they named one, and the Default Queue Name where they named none; and a `count` of that Queue Name includes it while no other Queue Name's `count` does.
**Validates: Requirements 1.2, 1.3**

Property 3: A delivery is the earliest Ready Instant, and mint order breaks a tie
For every set of Jobs enqueued under one Queue Name with arbitrary Delay Durations, the Job that `reserve` delivers is a Ready Job whose Ready Instant is less than or equal to the Ready Instant of every other Ready Job held under that Queue Name at the observation instant, and where two Ready Jobs share the least Ready Instant it is the one with the lower mint ordinal.
**Validates: Requirements 1.4**

Property 4: An absence of Ready Jobs is reported, never fabricated
For every Queue Name and every observation instant at which that Queue Name holds no Ready Job — because it holds no Job, or only Delayed Jobs, or only Leased Jobs whose Lease Expiry Instants have not passed, or because it is paused — `reserve` reports that no Job is available and mutates no Job Record's Attempt Count except by a Reclaim of an expired lease.
**Validates: Requirements 1.5**

Property 5: A Job List yields one identity per position, in order
For every Job List of length N whose every position is valid, the enqueue returns exactly N results, the result at each position names the Job carrying that position's Job Name and payload, and the mint ordinals of the N Job Records are strictly increasing with position.
**Validates: Requirements 1.6**

Property 6: The count is the Ready, Leased and Delayed Jobs, and nothing else
For every sequence of enqueues, reserves, acknowledgements, retries, burials and Clock advances applied to one Queue Instance, the number `count(queueName)` reports equals the number of Job Records held under that Queue Name in any of the Ready, Leased and Delayed states at the observation instant, and is unchanged by whether an expired lease has yet been reclaimed, and excludes every Dead Job.
**Validates: Requirements 1.7, 5.7**

Property 7: A blank string is refused at the boundary, before any effect
For every operation of the Queue Surface that takes a Job Name, a Queue Name or an Idempotency Key, and for every blank value — the empty string and every string of only whitespace — the operation raises the error declared for that argument naming the offending argument, and the Queue Instance's held Job set, Dead Job list, Idempotency Key index and paused-Queue-Name set are identical before and after.
**Validates: Requirements 1.8, 1.9, 6.7**

Property 8: Emptying a Queue Name leaves that Queue Name holding nothing
For every Queue Instance state and every Queue Name, after `purge(queueName)` the `count` of that Queue Name is zero, no `reserve` of that Queue Name delivers a Job, every Idempotency Key held by a removed Job is available again, and the `count` of every other Queue Name is unchanged.
**Validates: Requirements 1.10**

Property 9: A delivery leases the Job it delivered
For every delivery, the Job Record named by the returned Job Identity carries a non-null Lease Token equal to the Delivered Job's Lease Token, a non-null Lease Expiry Instant equal to the Delivered Job's, and the Queue Name the Delivered Job reports; and its `deliveries` count is exactly one greater than before the delivery.
**Validates: Requirements 2.1**

Property 10: One unexpired lease admits one Worker
For every Job and every sequence of `reserve` calls on its Queue Name, no two `reserve` calls return that Job's Job Identity unless the observation instant of the later call is greater than or equal to the Lease Expiry Instant recorded by the earlier one; equivalently, at every instant at most one Lease Token of a Job is current and only that token is accepted by `acknowledge`, `retry` and `bury`.
**Validates: Requirements 2.2**

Property 11: An acknowledgement removes exactly the delivery it names
For every Lease Token, `acknowledge` reports `true` and removes the Job Record if and only if that token is the current Lease Token of a Job the Queue Instance holds at the observation instant, and otherwise reports `false` and changes nothing — including for a token of an expired lease, a token of a Job already acknowledged, a token of a Job already buried, and a string that was never a Lease Token.
**Validates: Requirements 2.3, 2.9**

Property 12: An unacknowledged lease that expires makes the Job available again
For every Job leased at instant D with Lease Duration L, and every observation instant t ≥ D + L at which the Job has not been acknowledged, retried or buried, the Job is a Ready Job: the next `reserve` of its Queue Name delivers it unless another Ready Job of that Queue Name has a strictly earlier Ready Instant or a lower ordinal at the same Ready Instant.
**Validates: Requirements 2.4**

Property 13: The Attempt Count increases by exactly one per delivery that ended without an acknowledgement, and never decreases
For every sequence of deliveries, lease expiries, retries and acknowledgements applied to one Job, the recorded Attempt Count after the sequence equals the number of deliveries in it that ended in a Reclaim of an expired lease or in a `retry`, it increases by exactly one at each such event, it is never decreased by any operation, and it is never increased by a `count`, a `deadJobs`, an `isPaused` or a repeated observation of the same expired lease.
**Validates: Requirements 2.5, 3.2**

Property 14: A Delivered Job carries the state recorded for it
For every delivery, the Delivered Job's Attempt Count equals the Job Record's Attempt Count at the instant of delivery, its Job Identity equals the Job Record's Job Identity, its payload is reference-equal to the payload the Producer enqueued, and its Job Name, Queue Name and Enqueue Instant equal the recorded ones.
**Validates: Requirements 2.6**

Property 15: A Job Identity survives every redelivery
For every Job and every sequence of deliveries of it, every delivery reports the Job Identity the first delivery reported, and no operation of the Queue Surface other than `retryDeadJob` — which records a new Job — causes a Job's payload to be delivered under a second Job Identity.
**Validates: Requirements 2.7**

Property 16: A Lease Expiry Instant is the Delivery Instant advanced by the Lease Duration
For every Queue Instance configured with Lease Duration L and every delivery observed at instant D, the Delivered Job's Lease Expiry Instant equals D + L exactly, for every L in the configured domain and every D the injected Clock reports.
**Validates: Requirements 2.8**

Property 17: A Driver Configuration outside its domain is refused at construction
For every Driver Configuration field of the Memory Driver that bounds something — the Lease Duration, the Maximum Job Count, the Maximum Dead Job Count — and every value outside that field's domain (zero, a negative, a non-integer where an integer is required, a non-finite number, a non-number), Driver construction raises an `InvalidDriverConfigError` naming that field and that value, and no Queue Instance is produced.
**Validates: Requirements 2.10, 4.11, 7.6**

Property 18: A failed Job below its ceiling comes back, as the same Job
For every delivered Job whose Attempt Count is strictly less than its ceiling and whose Handler raised, the Job Record is still held after the Worker's retry, carries the Job Identity it was delivered with, holds no lease, and is a Delayed Job at the instant of the failure.
**Validates: Requirements 3.1**

Property 19: A retry's Ready Instant is the failure instant advanced by the Backoff Delay
For every failure observed at instant F of a Job whose Attempt Count was A, the Job Record's Ready Instant after the retry equals F + backoff(A), where backoff is the Worker's configured schedule; and no `reserve` before that instant delivers the Job while every `reserve` at or after it may.
**Validates: Requirements 3.3**

Property 20: The Backoff Delay is strictly increasing until it is capped, and never above the cap
For every base delay b greater than zero, every cap m greater than or equal to b, and every pair of Attempt Counts A < A', backoff(A) ≤ backoff(A') ≤ m, with strict inequality whenever backoff(A') is less than m; and backoff(A) ≤ m for every A including every A for which b × 2^A overflows the cap.
**Validates: Requirements 3.4, 3.5**

Property 21: A Handler that exceeds its budget is a Handler that failed
For every Handler Timeout T and every Handler that has not returned by T after its invocation, the Worker Surface takes the identical path it takes for a Handler that raised — a Job Failure is recorded, the retry-or-bury decision is made on the same Attempt Count, and the counters move identically — and the recorded error is a `HandlerTimeoutError` naming that Job's Job Identity and T.
**Validates: Requirements 3.6**

Property 22: A Job Failure records the delivery it describes
For every recorded Job Failure, its Job Identity, Job Name and Queue Name equal the Delivered Job's, its Attempt Count equals the Attempt Count the Job was delivered with — not the increased one — and its error is reference-equal to the value the Handler raised, or is the `HandlerTimeoutError` for a timeout and the `UnroutableJobError` for an unregistered Job Name.
**Validates: Requirements 3.7**

Property 23: A Job Name no Handler is registered for is recorded and returned, never consumed
For every delivered Job whose Job Name is absent from the Worker's Handler set, the Worker Surface records a Job Failure naming that Job Name, the Job Record is still held afterwards, it holds no lease, and its Ready Instant is the failure instant advanced by the Backoff Delay for its Attempt Count.
**Validates: Requirements 3.8**

Property 24: Worker configuration outside its domain is refused before a loop exists
For every Worker configuration field with a domain — the Maximum Attempt Count, the Handler Timeout, the Maximum Concurrent Handler Count — and every value outside it (zero, a negative, a non-integer where an integer is required, a non-finite number, a non-number), `createWorker` raises an `InvalidWorkerConfigError` naming that field and that value, and no Job is reserved.
**Validates: Requirements 3.9, 3.10, 9.9**

Property 25: A Job at its ceiling that fails is recorded dead exactly once
For every Job whose delivered Attempt Count has reached its ceiling and whose Handler raised, the Queue Instance holds exactly one more Dead Job than before, that Dead Job carries that Job's Job Identity, the Job Record is no longer held, and no second Dead Job carrying that Job Identity is produced by any later operation on that delivery's Lease Token.
**Validates: Requirements 4.1**

Property 26: A Dead Job records everything needed to understand and re-run it
For every Dead Job, its Job Identity, Job Name, payload, Queue Name and Attempt Count equal the buried Job's, its Recorded Instant equals the instant the injected Clock reported at burial, and its Dead Job Cause carries the final error's name and message and, where the raised value had one, its stack.
**Validates: Requirements 4.2**

Property 27: A Job is in exactly one place, and burial moves it
For every sequence of operations applied to one Queue Instance, every Job ever enqueued is, at every observation instant, either held as a Job Record, or held as a Dead Job, or removed — never two of those — and burying a Job reduces the `count` of its Queue Name by exactly one while increasing the Dead Job count by exactly one, except where the Maximum Dead Job Count forced an eviction.
**Validates: Requirements 4.3**

Property 28: The Dead Job list is ordered by Recorded Instant
For every sequence of burials, the list `deadJobs` reports is in non-decreasing Recorded Instant order, contains exactly the Dead Jobs the Queue Instance holds, and preserves burial order among Dead Jobs sharing a Recorded Instant.
**Validates: Requirements 4.4**

Property 29: Re-enqueueing a Dead Job produces a fresh Job and stops holding the Dead Job
For every Dead Job, `retryDeadJob` returns a result naming a Job Identity for a Job Record carrying that Dead Job's Job Name, payload and Queue Name with an Attempt Count of zero and no lease; that Dead Job is absent from `deadJobs` afterwards; and for a Job Identity no Dead Job carries, `retryDeadJob` reports that none was held and records no Job.
**Validates: Requirements 4.5, 4.6**

Property 30: Removing a Dead Job removes exactly it
For every Job Identity, `removeDeadJob` reports `true` if and only if a Dead Job carrying that Job Identity was held immediately before, that Dead Job is absent from `deadJobs` afterwards, every other Dead Job is still held in the same order, and no Job Record is affected.
**Validates: Requirements 4.7**

Property 31: A burial that raises leaves the Job recoverable
For every burial whose recording raises, the Worker Surface reports the raised error through the Job Failure Handler, the Job Record is still held, its lease is still the one that delivery held, and the Job becomes a Ready Job at that lease's Lease Expiry Instant — so no delivery of that Job is lost by a dead-letter store that refused the write.
**Validates: Requirements 4.8**

Property 32: The Dead Job list is bounded, and it is the earliest that goes
For every Maximum Dead Job Count N greater than zero and every sequence of burials, the number of Dead Jobs held never exceeds N, and each burial beyond N removes exactly the Dead Job with the earliest Recorded Instant among those held, leaving the remaining N − 1 in their relative order plus the new one.
**Validates: Requirements 4.9**

Property 33: An eviction from the Dead Job list is reported, never silent
For every burial that removed a Dead Job to make room, the Job Failure Handler is invoked exactly once for that burial with a diagnostic naming the Job Identity of the removed Dead Job, and a burial that removed nothing invokes it for no such reason.
**Validates: Requirements 4.10**

Property 34: A Ready Instant is the Enqueue Instant advanced by the Delay Duration, or the Enqueue Instant
For every Delay Duration d that is a finite number greater than or equal to zero and every Enqueue Instant E the injected Clock reports, the Job Record's Ready Instant equals E + d; and for every enqueue supplying no Delay Duration, it equals E exactly.
**Validates: Requirements 5.1, 5.4**

Property 35: A Delayed Job is invisible until its instant and available from it
For every Job with Ready Instant R, every `reserve` at an observation instant strictly before R reports that no Job is available on that Job's account, and the first `reserve` at an observation instant at or after R delivers it unless a Ready Job with a strictly earlier Ready Instant, or an equal Ready Instant and lower ordinal, is held under the same Queue Name.
**Validates: Requirements 5.2, 5.3**

Property 36: A Delay Duration outside its domain is refused before any record
For every supplied Delay Duration that is negative, `NaN`, `Infinity` or `-Infinity`, the enqueue raises an `InvalidDelayDurationError` naming that value and the Queue Instance holds no additional Job; and for every finite non-negative value the enqueue records a Job.
**Validates: Requirements 5.5**

Property 37: A behaviour a Driver does not record is refused, naming the Driver
For every Driver and every capability flag its Driver Capability Report records as `false`, the corresponding Queue Surface operation — an enqueue supplying a Delay Duration, an enqueue supplying an Idempotency Key, a `pause` — raises an `UnsupportedCapabilityError` naming that Driver and that behaviour before producing any effect, and no such operation silently succeeds or silently discards its argument.
**Validates: Requirements 5.6, 6.8, 8.6**

Property 38: One Idempotency Key admits one unacknowledged Job
For every Idempotency Key k and every sequence of enqueues supplying k, exactly one enqueue in each maximal run between two acknowledgements of k's Job reports `enqueued: true`, every other enqueue in that run reports `enqueued: false` and returns the Job Identity of the Job held under k, and the Queue Instance holds exactly one Job under k at every instant in the run.
**Validates: Requirements 6.1, 6.2**

Property 39: Two in-flight enqueues under one key produce one Job
For every pair of enqueue operations supplying one Idempotency Key and issued against one Queue Instance before either has settled, in either interleaving, exactly one reports `enqueued: true`, both return the same Job Identity, and the Queue Instance holds exactly one Job under that key.
**Validates: Requirements 6.3**

Property 40: An acknowledgement releases the key it held
For every Idempotency Key k whose Job is acknowledged, buried, purged or removed with the Queue Instance, a subsequent enqueue supplying k reports `enqueued: true` and returns a Job Identity differing from the released Job's; and for every k whose Job is merely retried or reclaimed, a subsequent enqueue supplying k reports `enqueued: false`.
**Validates: Requirements 6.4**

Property 41: An Idempotency Key is the Producer's, and nothing else
For every pair of enqueues supplying no Idempotency Key, including pairs whose Job Name and payload are deeply equal, both report `enqueued: true` and return distinct Job Identities, and the Queue Instance holds two Jobs; and no exported symbol of the Queue Package derives a key, a hash or a digest from a Job Name or a payload.
**Validates: Requirements 6.5, 6.6**

Property 42: The Capacity Total never exceeds the Maximum Job Count, and a refusal names the ceiling
For every Maximum Job Count N greater than zero and every sequence of enqueues, reserves, retries, Clock advances and lease expiries, the number of Job Records held across every Queue Name in every non-Dead state is at most N after every operation; an enqueue attempted at N raises a `QueueAtCapacityError` naming the Job's Queue Name and N and records nothing; and Jobs of every Queue Name and every state count toward N.
**Validates: Requirements 7.2, 7.4**

Property 43: An acknowledgement makes room
For every Queue Instance at its Maximum Job Count, after any operation that removes a Job Record — an acknowledgement, a burial, a Dead-Job re-enqueue's removal, a purge — the next enqueue of a valid Job reports `enqueued: true` and returns a Job Identity, and the Capacity Total is again at most the Maximum Job Count.
**Validates: Requirements 7.3**

Property 44: Emptying and closing leave no Job and no reference to one
For every Queue Instance state, after `purge(queueName)` the Driver holds no Job Record for that Queue Name and no Idempotency Key index entry for one; after `close()` it holds no Job Record under any Queue Name, no Idempotency Key index entry, and no paused Queue Name; and in both cases every internal structure reports a size consistent with what remains, so no removed Job's payload is reachable from the Queue Instance.
**Validates: Requirements 7.7, 7.8**

Property 45: Pausing stops delivery and nothing else
For every Queue Name and every sequence of operations while it is paused, `reserve` of that Queue Name reports that no Job is available at every observation instant; every valid enqueue under it reports `enqueued: true` and returns a Job Identity; every acknowledgement of a Leased Job held under it removes that Job and reports `true`; and the `count` of that Queue Name changes exactly as it would were the Queue Name not paused.
**Validates: Requirements 8.1, 8.2, 8.5**

Property 46: The paused state is reported as it was set
For every sequence of `pause` and `resume` calls over a set of Queue Names, `isPaused(queueName)` reports `true` if and only if the last such call naming that Queue Name was a `pause`, a `resume` of a Queue Name that is not paused reports it as not paused and raises nothing, and no Queue Name's paused state is changed by a call naming another Queue Name.
**Validates: Requirements 8.3, 8.7**

Property 47: Resuming restores delivery in Ready Instant order
For every set of Jobs enqueued under a paused Queue Name with arbitrary Delay Durations, the sequence of Jobs that successive `reserve` calls deliver after a `resume` is exactly the sequence they would have been delivered in had the Queue Name never been paused, at the same observation instants — Ready Instant order, mint ordinal breaking a tie.
**Validates: Requirements 8.4**

Property 48: A Worker never runs more Handlers than its ceiling
For every Maximum Concurrent Handler Count C greater than zero and every Job arrival pattern, the number of Handlers a Worker has invoked and not yet settled is at most C at every instant, and the number of `reserve` calls that Worker has issued and not yet settled is at most one while it holds C running Handlers — so a Worker at its ceiling requests no Job.
**Validates: Requirements 9.2**

Property 49: A Driver error is surfaced and the loop survives it
For every sequence of `reserve` outcomes including arbitrary raises, every raise invokes the Driver Failure Handler exactly once with the raised value unwrapped, the Worker requests a further Job after exactly one Poll Interval, and the Worker is still running afterwards — so a Driver that is down is never indistinguishable from an empty Queue Name.
**Validates: Requirements 9.3**

Property 50: An empty reserve is paced by the Poll Interval
For every Poll Interval P and every run in which `reserve` reports that no Job is available K times consecutively, the Worker issues exactly K + 1 reserves and the injected Timer is asked for exactly K delays of P, and the Worker issues no reserve between a report of no Job and the elapse of that delay.
**Validates: Requirements 9.4**

Property 51: A Handler that returns is acknowledged
For every Handler that returns without raising and within its Handler Timeout, the Worker Surface calls `acknowledge` exactly once with that delivery's Lease Token, and where that call reports `true` the acknowledged counter increases by exactly one and the Job Record is no longer held.
**Validates: Requirements 9.5**

Property 52: A stop requests nothing further and waits for what is running
For every Worker with any number of running Handlers, after `stop()` is called the Worker issues no further `reserve`, and the promise `stop()` returned settles no earlier than the instant every Handler running at the call has settled, provided that instant is within the Shutdown Grace Period; and `isRunning()` reports `false` once it has settled.
**Validates: Requirements 9.6, 9.7**

Property 53: A stop is bounded, and a Handler it outruns keeps its Job
For every Shutdown Grace Period G and every Handler that has not returned within G of a `stop()`, the promise `stop()` returned settles at G, `isRunning()` reports `false`, no acknowledgement is issued for that Handler's Job, and that Job becomes a Ready Job at its Lease Expiry Instant — so a deployment that stops a Worker loses no Job and waits no longer than G.
**Validates: Requirements 9.8**

Property 54: Starting a running Worker starts nothing
For every Worker and every number of `start()` calls in any order and at any instants, at most one consumption loop exists: the number of `reserve` calls in flight never exceeds the number a single loop would issue, `isRunning()` reports `true` after the first call and until a `stop()`, and no `start()` after the first has any observable effect.
**Validates: Requirements 9.10**

Property 55: A Worker's counters equal its history
For every run of a Worker over an arbitrary sequence of Jobs, outcomes and Clock advances, the acknowledged count it reports equals the number of acknowledgements it issued that reported one Job removed, the failure count equals the number of Job Failures it recorded, and the running count equals the number of Handlers it has invoked and not yet settled.
**Validates: Requirements 9.11**

Property 56: Every Driver the package records has exactly one report
For every Driver the Queue Package's Key Table records, the published aggregate holds exactly one Driver Capability Report whose `driver` field is that Driver's Token Identity, that report is the same object the resolved Queue Instance exposes as `capabilities`, and the aggregate holds no report for a Driver the Key Table does not record.
**Validates: Requirements 10.7**

Property 57: A report agrees with the Driver it describes
For every Driver the Queue Package ships and every one of the four behaviour flags its report records, the flag is `true` if and only if the Driver honours the corresponding behaviour under the whole generated operation sequence: a Delay Duration makes the Job undeliverable until its Ready Instant; a paused Queue Name delivers nothing while accepting enqueues; one Idempotency Key admits one unacknowledged Job; and a burial produces a Dead Job the Queue Instance lists — and where a flag is `false` the corresponding operation raises rather than silently discarding its argument.
**Validates: Requirements 10.8, 11.6**

Property 58: A Driver Configuration asking for what its Driver lacks fails composition
For every Key Entry whose Driver Configuration records a field the Behaviour Map maps to a capability that Key Entry's Driver's report records as `false`, composition reports a failure naming that Key and that behaviour, and no Queue Instance for that Key is produced; and for every Key Entry recording only fields whose required capabilities the Driver records, composition succeeds.
**Validates: Requirements 10.9**

Property 59: A Key naming an unknown Driver fails composition, naming what is known
For every Key Entry naming a Driver identity that neither the Queue Package's Key Table nor any contributing module declares, composition reports a failure naming that Driver identity and the Keys the Key Table records, and produces no Queue Instance for any Key.
**Validates: Requirements 10.10**

Property 60: The Null Driver accepts everything and holds nothing
For every sequence of enqueues, reserves, counts and Dead-Job listings applied to a Queue Instance backed by the Null Driver, every enqueue — with or without an Idempotency Key — returns a Job Identity and reports `enqueued: true`, every returned Job Identity is distinct, every `reserve` reports that no Job is available, every `count` reports zero, and `deadJobs` reports an empty list.
**Validates: Requirements 11.1, 11.2, 11.3, 11.4, 11.5**

Property 61: A Broker Credential comes from the Driver Configuration or composition fails
For every Driver whose report records a required Broker Credential field and every Key Entry for it, composition produces a Queue Instance if and only if that Key Entry's Driver Configuration records a non-blank string for every such field, the value is read only at composition time and only from that Driver Configuration, and otherwise composition reports a failure naming that Key and that field.
**Validates: Requirements 12.1, 12.2**

Property 62: No diagnostic carries a credential value
For every Driver Configuration and every diagnostic the Queue Package produces that names one, the rendered message contains the name of each field the report lists as a required Broker Credential and contains no substring of that field's value, for every value including values that also appear as another field's value.
**Validates: Requirements 12.3**

Property 63: Every time-dependent transition is observable by advancing the injected Clock alone
For every Job and every one of the three instants that make it available — a Lease Expiry Instant, a Delay Duration's Ready Instant, a Backoff Delay's Ready Instant — setting the injected Clock to any instant at or after it makes the next `reserve` treat the Job as a Ready Job, with no delay elapsing in real time, no timer firing, and no test suspending.
**Validates: Requirements 14.4, 14.5, 14.6**

### Requirement coverage

One row per acceptance criterion: 123 rows for the 14 requirements of `requirements.md`.

| Requirement | Criterion | Classification | Covered by                                                   |
| ----------- | --------- | -------------- | ------------------------------------------------------------ |
| 1           | 1.1       | Universal      | Property 1                                                   |
| 1           | 1.2       | Universal      | Property 2                                                   |
| 1           | 1.3       | Universal      | Property 2                                                   |
| 1           | 1.4       | Universal      | Property 3                                                   |
| 1           | 1.5       | Universal      | Property 4                                                   |
| 1           | 1.6       | Universal      | Property 5                                                   |
| 1           | 1.7       | Universal      | Property 6                                                   |
| 1           | 1.8       | Universal      | Property 7                                                   |
| 1           | 1.9       | Universal      | Property 7                                                   |
| 1           | 1.10      | Universal      | Property 8                                                   |
| 2           | 2.1       | Universal      | Property 9                                                   |
| 2           | 2.2       | Universal      | Property 10                                                  |
| 2           | 2.3       | Universal      | Property 11                                                  |
| 2           | 2.4       | Universal      | Property 12                                                  |
| 2           | 2.5       | Universal      | Property 13                                                  |
| 2           | 2.6       | Universal      | Property 14                                                  |
| 2           | 2.7       | Universal      | Property 15                                                  |
| 2           | 2.8       | Universal      | Property 16                                                  |
| 2           | 2.9       | Universal      | Property 11                                                  |
| 2           | 2.10      | Universal      | Property 17                                                  |
| 3           | 3.1       | Universal      | Property 18                                                  |
| 3           | 3.2       | Universal      | Property 13                                                  |
| 3           | 3.3       | Universal      | Property 19                                                  |
| 3           | 3.4       | Universal      | Property 20                                                  |
| 3           | 3.5       | Universal      | Property 20                                                  |
| 3           | 3.6       | Universal      | Property 21                                                  |
| 3           | 3.7       | Universal      | Property 22                                                  |
| 3           | 3.8       | Universal      | Property 23                                                  |
| 3           | 3.9       | Universal      | Property 24                                                  |
| 3           | 3.10      | Universal      | Property 24                                                  |
| 4           | 4.1       | Universal      | Property 25                                                  |
| 4           | 4.2       | Universal      | Property 26                                                  |
| 4           | 4.3       | Universal      | Property 27                                                  |
| 4           | 4.4       | Universal      | Property 28                                                  |
| 4           | 4.5       | Universal      | Property 29                                                  |
| 4           | 4.6       | Universal      | Property 29                                                  |
| 4           | 4.7       | Universal      | Property 30                                                  |
| 4           | 4.8       | Universal      | Property 31                                                  |
| 4           | 4.9       | Universal      | Property 32                                                  |
| 4           | 4.10      | Universal      | Property 33                                                  |
| 4           | 4.11      | Universal      | Property 17                                                  |
| 5           | 5.1       | Universal      | Property 34                                                  |
| 5           | 5.2       | Universal      | Property 35                                                  |
| 5           | 5.3       | Universal      | Property 35                                                  |
| 5           | 5.4       | Universal      | Property 34                                                  |
| 5           | 5.5       | Universal      | Property 36                                                  |
| 5           | 5.6       | Universal      | Property 37                                                  |
| 5           | 5.7       | Universal      | Property 6                                                   |
| 6           | 6.1       | Universal      | Property 38                                                  |
| 6           | 6.2       | Universal      | Property 38                                                  |
| 6           | 6.3       | Universal      | Property 39                                                  |
| 6           | 6.4       | Universal      | Property 40                                                  |
| 6           | 6.5       | Universal      | Property 41                                                  |
| 6           | 6.6       | Universal      | Property 41                                                  |
| 6           | 6.7       | Universal      | Property 7                                                   |
| 6           | 6.8       | Universal      | Property 37                                                  |
| 7           | 7.1       | Example        | Testing Strategy, case `config-supplies-ceiling`             |
| 7           | 7.2       | Universal      | Property 42                                                  |
| 7           | 7.3       | Universal      | Property 43                                                  |
| 7           | 7.4       | Universal      | Property 42                                                  |
| 7           | 7.5       | Example        | Testing Strategy, case `default-job-ceiling`                 |
| 7           | 7.6       | Universal      | Property 17                                                  |
| 7           | 7.7       | Universal      | Property 44                                                  |
| 7           | 7.8       | Universal      | Property 44                                                  |
| 8           | 8.1       | Universal      | Property 45                                                  |
| 8           | 8.2       | Universal      | Property 45                                                  |
| 8           | 8.3       | Universal      | Property 46                                                  |
| 8           | 8.4       | Universal      | Property 47                                                  |
| 8           | 8.5       | Universal      | Property 45                                                  |
| 8           | 8.6       | Universal      | Property 37                                                  |
| 8           | 8.7       | Universal      | Property 46                                                  |
| 9           | 9.1       | Example        | Testing Strategy, case `concurrency-from-config`             |
| 9           | 9.2       | Universal      | Property 48                                                  |
| 9           | 9.3       | Universal      | Property 49                                                  |
| 9           | 9.4       | Universal      | Property 50                                                  |
| 9           | 9.5       | Universal      | Property 51                                                  |
| 9           | 9.6       | Universal      | Property 52                                                  |
| 9           | 9.7       | Universal      | Property 52                                                  |
| 9           | 9.8       | Universal      | Property 53                                                  |
| 9           | 9.9       | Universal      | Property 24                                                  |
| 9           | 9.10      | Universal      | Property 54                                                  |
| 9           | 9.11      | Universal      | Property 55                                                  |
| 10          | 10.1      | Example        | Testing Strategy, case `one-keyed-definition`                |
| 10          | 10.2      | Example        | Testing Strategy, case `port-named-queue`                    |
| 10          | 10.3      | Example        | Testing Strategy, case `key-table-holds-both-drivers`        |
| 10          | 10.4      | Example        | Testing Strategy, case `memory-is-default-key`               |
| 10          | 10.5      | Example        | Testing Strategy, case `drivers-directory`                   |
| 10          | 10.6      | Example        | Testing Strategy, case `port-declared-in-member`             |
| 10          | 10.7      | Universal      | Property 56                                                  |
| 10          | 10.8      | Universal      | Property 57                                                  |
| 10          | 10.9      | Universal      | Property 58                                                  |
| 10          | 10.10     | Universal      | Property 59                                                  |
| 10          | 10.11     | Example        | Testing Strategy, case `root-binds-nothing`                  |
| 10          | 10.12     | Example        | Testing Strategy, case `no-connectors-symbol`                |
| 11          | 11.1      | Universal      | Property 60                                                  |
| 11          | 11.2      | Universal      | Property 60                                                  |
| 11          | 11.3      | Universal      | Property 60                                                  |
| 11          | 11.4      | Universal      | Property 60                                                  |
| 11          | 11.5      | Universal      | Property 60                                                  |
| 11          | 11.6      | Universal      | Property 57                                                  |
| 12          | 12.1      | Universal      | Property 61                                                  |
| 12          | 12.2      | Universal      | Property 61                                                  |
| 12          | 12.3      | Universal      | Property 62                                                  |
| 12          | 12.4      | Example        | Testing Strategy, case `no-credential-value-in-source`       |
| 12          | 12.5      | Example        | Testing Strategy, case `shipped-drivers-need-no-credential`  |
| 13          | 13.1      | Example        | Testing Strategy, case `task-names`                          |
| 13          | 13.2      | Example        | Testing Strategy, case `catalog-references`                  |
| 13          | 13.3      | Example        | Testing Strategy, case `archetype-declared`                  |
| 13          | 13.4      | Example        | Testing Strategy, case `tier-tag`                            |
| 13          | 13.5      | Example        | Testing Strategy, case `root-entry-point`                    |
| 13          | 13.6      | Example        | Testing Strategy, case `no-literal-version`                  |
| 13          | 13.7      | Example        | Testing Strategy, case `no-nestjs-dependency`                |
| 13          | 13.8      | Example        | Testing Strategy, case `no-product-literal`                  |
| 14          | 14.1      | Example        | Testing Strategy, case `verify-green`                        |
| 14          | 14.2      | Example        | Testing Strategy, case `clock-is-injected`                   |
| 14          | 14.3      | Example        | Testing Strategy, case `timer-is-injected`                   |
| 14          | 14.4      | Universal      | Property 63                                                  |
| 14          | 14.5      | Universal      | Property 63                                                  |
| 14          | 14.6      | Universal      | Property 63                                                  |
| 14          | 14.7      | Example        | Testing Strategy, case `no-external-dependency`              |
| 14          | 14.8      | Example        | Testing Strategy, case `no-process-but-the-runner`           |
| 14          | 14.9      | Example        | Testing Strategy, case `every-published-type-declared`       |
| 14          | 14.10     | Example        | Testing Strategy, case `delivered-job-carries-attempt-count` |

## Testing strategy

Three levels, and one shared generator. The **operation-sequence generator** produces a random sequence over the whole Queue Surface — enqueue with and without a Delay Duration, an Idempotency Key and a per-Job ceiling; `enqueueMany`; `reserve`; `acknowledge`, `retry` and `bury` with a current, a stale and a fabricated Lease Token; `count`; `purge`; `pause`/`resume`/`isPaused`; the three Dead-Job operations; and `clock.set` to an instant drawn from around the recorded Ready and Lease Expiry Instants. A **state model** maintained by the test — a plain array of records and a plain array of Dead Jobs, with the state function of the Architecture section applied at each observation — is what every invariant is asserted against. Asserting against the Driver's own notion of state would make the tests agree with the code by construction, which is spec 014's Property 23 lesson applied to a bigger state machine.

Every test runs against `createTestClock()` from `@stackra/testing` and `createTestTimer()` from this member's `./testing` subpath. No test suspends, and no test starts a process (criteria 14.4–14.6, 14.8).

### Property generators and assertions

| Property               | Generator / domain                                                                                                                                                       | Assertion                                                                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1, 2, 5                | random Job Names × payloads from a `JsonValue` grammar × option sets naming zero to three Queue Names × Job Lists of length 0–8                                          | identities are pairwise distinct across Jobs and Dead Jobs; the model's Queue Name per Job matches; list results are positional and mint-ordered                                                                 |
| 3, 4, 35, 47           | random Job sets with Delay Durations drawn from `{0, 1, 10, 10_000}` × Clock instants straddling each Ready Instant × a paused/unpaused flag                             | each `reserve` returns the model's minimum-`(readyAt, ordinal)` Ready Job, or `null` where the model has none; the pause flag changes only whether, never which                                                  |
| 6                      | the shared operation-sequence generator, sampling `count` after every operation                                                                                          | the reported count equals the model's Ready + Leased + Delayed for that Queue Name, before and after a Reclaim, and excludes Dead Jobs                                                                           |
| 7                      | the cross product of every operation taking a name × a blank-string grammar (empty, spaces, tabs, newlines, a non-breaking space)                                        | each raises the declared error naming the argument; a deep snapshot of all four internal structures is unchanged                                                                                                 |
| 8, 44                  | random Queue Instance states × a purge of a random Queue Name × a close                                                                                                  | the purged Queue Name counts zero and delivers nothing; sibling counts unchanged; after close every structure is empty and no removed payload is reachable from the instance                                     |
| 9, 10, 11, 15, 16      | random delivery sequences with the Clock advanced to just before and just after each Lease Expiry Instant × a token pool of current, stale, buried and fabricated tokens | a Job Identity is returned to two reserves only across an expiry boundary; a non-current token always reports `false` and changes nothing; the identity is constant; the expiry instant equals `D + L` exactly   |
| 12, 13, 63             | random lease/expiry/retry interleavings × repeated `count` and `deadJobs` observations between them                                                                      | the Attempt Count equals the model's count of unacknowledged delivery endings, increases only at Reclaim and `retry`, and is unmoved by any number of pure reads                                                 |
| 14                     | random payloads including objects, arrays and `undefined` inside an object                                                                                               | the Delivered Job's payload is reference-equal to the enqueued one; every other field equals the model's                                                                                                         |
| 17, 24                 | `0`, negatives, `NaN`, `±Infinity`, non-integers, strings and objects for each bounded field, with valid values as a control                                             | the invalid values raise naming the field and the value; the control constructs                                                                                                                                  |
| 18, 19, 20, 21, 22     | random failure sequences × base/cap pairs from `{(1, 1), (1_000, 30_000), (5, 5)}` × Attempt Counts 0–20 × Handlers that raise, return late, or never return             | the Ready Instant equals `F + min(b × 2^A, m)`; the sequence is non-decreasing and strictly increasing below the cap; a timeout takes the identical path; the failure record carries the delivered Attempt Count |
| 23                     | random Handler sets with a random Job Name removed from the set                                                                                                          | a Job Failure naming that Job Name is recorded, the Job is still held, unleased, and delayed by the ordinary backoff                                                                                             |
| 25, 26, 27, 28, 32, 33 | random ceilings 1–4 × always-failing Handlers × Maximum Dead Job Counts 1, 2 and random N                                                                                | exactly one Dead Job per exhausted Job; all six recorded fields match; held count never exceeds N and the earliest Recorded Instant is what goes; every eviction reports once                                    |
| 29, 30                 | random Dead Job sets × re-enqueues and removals in random order, including identities held by no Dead Job                                                                | a re-enqueue produces a Job with Attempt Count zero carrying the same name, payload and Queue Name, and drops the Dead Job; a removal drops exactly one; an unknown identity changes nothing                     |
| 31                     | a Driver whose Dead-Job write raises, injected behind the port                                                                                                           | the handler fires once with the raised value; the Job is still leased; it is delivered again at its Lease Expiry Instant                                                                                         |
| 34, 36                 | Delay Durations from `{0, 1, 999, 10_000}` plus negatives, `NaN` and both infinities                                                                                     | the Ready Instant equals `E + d`, or `E` where none was supplied; the invalid values raise naming the value and record nothing                                                                                   |
| 37, 57                 | the cross product of both shipped Drivers × the four capability flags × the operation each flag gates                                                                    | a `false` flag raises `UnsupportedCapabilityError` naming the Driver and the behaviour; a `true` flag makes the generated behavioural invariant hold                                                             |
| 38, 40, 41             | random key pools of size 1–4 × enqueue/acknowledge/bury/purge interleavings × pairs of deeply-equal payloads with no key                                                 | one `enqueued: true` per run between acknowledgements; the held identity is returned otherwise; equal payloads with no key always produce two Jobs                                                               |
| 39                     | N concurrent enqueues for one Idempotency Key, started before any settles, in every interleaving a shuffled scheduler produces                                           | exactly one reports `enqueued: true`; every caller receives the same Job Identity; one Job is held                                                                                                               |
| 42, 43                 | random enqueue/acknowledge sequences against Maximum Job Counts of 1, 2 and random N, across two to four Queue Names and every state                                     | the Capacity Total is at most N after every operation; the refusal names the Queue Name and N; a removal always admits the next enqueue                                                                          |
| 45, 46                 | random `pause`/`resume` sequences over a pool of three Queue Names × the shared operation-sequence generator                                                             | delivery is suppressed exactly for paused Queue Names; enqueues and acknowledgements are unaffected; `isPaused` tracks the last call naming that Queue Name                                                      |
| 48, 50, 54             | concurrency ceilings 1–4 × Job arrival patterns including empty runs of length 0–5 × repeated `start()` calls                                                            | in-flight Handlers never exceed the ceiling and no reserve is issued at the ceiling; exactly K delays of P for K empty reserves; a second `start` produces no second loop                                        |
| 49                     | random `reserve` outcome sequences over `{job, null, raise}`                                                                                                             | one Driver Failure Handler call per raise with the value unwrapped; the loop continues after exactly one Poll Interval                                                                                           |
| 51, 55                 | random outcome sequences over `{return, raise, timeout, lease-lost}`                                                                                                     | one acknowledgement per returning Handler; the two counters equal the model's tallies; the running count tracks in-flight                                                                                        |
| 52, 53                 | random in-flight sets of 0–4 Handlers held open by deferred promises × grace periods shorter and longer than the Handlers                                                | `stop()` settles after the last Handler or at the grace period, whichever is first; no reserve after the call; an outrun Handler's Job is redelivered at its Lease Expiry Instant                                |
| 56                     | the published aggregate read against both Drivers' declarations                                                                                                          | one report per Driver Token Identity, object-identical to the instance's `capabilities`, and no extra report                                                                                                     |
| 58, 59                 | Key Entry sets pairing each Driver with each Behaviour Map field, and Key Entries naming an undeclared Driver identity                                                   | composition fails naming the Key and the behaviour, or the identity and the Key List — **blocked with Requirement 10**                                                                                           |
| 60                     | the shared operation-sequence generator applied to the Null Driver                                                                                                       | the five invariants hold for every sequence, and every returned identity is distinct                                                                                                                             |
| 61, 62                 | a test Driver declaring one required credential field × Key Entries with the field absent, blank and present × diagnostics rendered from each                            | composition fails without it; every rendered message names the field and contains no substring of its value — **the composition half is blocked with Requirement 10**                                            |

### Example-level test cases

| Case                                  | Derived from | Setup                                                                  | Expected                                                                                               |
| ------------------------------------- | ------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `config-supplies-ceiling`             | 7.1          | construct with `{ maximumJobCount: 3 }`, enqueue four Jobs             | three Jobs held; the fourth enqueue raises naming `3`                                                  |
| `default-job-ceiling`                 | 7.5          | construct with no `maximumJobCount`                                    | the effective ceiling is 10_000                                                                        |
| `concurrency-from-config`             | 9.1          | `createWorker({ maximumConcurrentHandlerCount: 3 })` over a full queue | three Handlers run at once and a fourth does not start                                                 |
| `one-keyed-definition`                | 10.1         | read the member's exported keyed definitions                           | exactly one, whose Keyed Token is `QUEUE` — **blocked**                                                |
| `port-named-queue`                    | 10.2         | read the Port Type's name                                              | it is `Queue`                                                                                          |
| `key-table-holds-both-drivers`        | 10.3         | read the Key Table                                                     | Keys `memory` and `null` are present — **blocked**                                                     |
| `memory-is-default-key`               | 10.4         | read the Default Key                                                   | `"memory"` — **blocked**                                                                               |
| `drivers-directory`                   | 10.5         | list the member's `src/`                                               | a directory named `drivers` holds both Drivers                                                         |
| `port-declared-in-member`             | 10.6         | resolve `Queue`'s declaration site                                     | a file under `packages/os/queue/src`, not an import from another member                                |
| `root-binds-nothing`                  | 10.11        | read `src/index.ts`'s export list                                      | the Port Type, value types, tokens, reports and errors are present; no keyed definition is             |
| `no-connectors-symbol`                | 10.12        | read every exported symbol name and every directory name               | none matches `/connectors?/i`                                                                          |
| `no-credential-value-in-source`       | 12.4         | read every module, test and fixture of the member                      | no assignment of a credential-shaped value to any field the reports name                               |
| `shipped-drivers-need-no-credential`  | 12.5         | read both Drivers' reports                                             | `requiredCredentials` is empty for each                                                                |
| `task-names`                          | 13.1         | read `package.json` scripts                                            | the seven names are present                                                                            |
| `catalog-references`                  | 13.2         | read every dependency version                                          | each is `catalog:` or `catalog:<name>`                                                                 |
| `archetype-declared`                  | 13.3         | read `manifest.json`                                                   | `archetype` is `"platform"`                                                                            |
| `tier-tag`                            | 13.4         | read `turbo.jsonc`                                                     | `tags` contains `tier:lib`                                                                             |
| `root-entry-point`                    | 13.5         | read `package.json` exports                                            | `"."` resolves to the built root and publishes the capability                                          |
| `no-literal-version`                  | 13.6         | read every dependency version                                          | no literal version string                                                                              |
| `no-nestjs-dependency`                | 13.7         | read every dependency name                                             | none begins with `@nestjs/`                                                                            |
| `no-product-literal`                  | 13.8         | read every module                                                      | no product name, brand name or project identifier                                                      |
| `verify-green`                        | 14.1         | run the repository's verify command                                    | the member's five tasks pass                                                                           |
| `clock-is-injected`                   | 14.2         | read the Memory Driver's and the Worker's injection lists              | each names `CLOCK`; no module calls `Date.now()` or `new Date()` outside `systemClock`                 |
| `timer-is-injected`                   | 14.3         | read the Worker's injection list and every module's source             | the Worker names `TIMER`; no module calls `setTimeout` outside `systemTimer`                           |
| `no-external-dependency`              | 14.7         | read the manifest                                                      | `dependencies` is absent or empty                                                                      |
| `no-process-but-the-runner`           | 14.8         | run the member's test task                                             | it completes with no server, broker, container or database                                             |
| `every-published-type-declared`       | 14.9         | type-check the emitted declarations of every entry point               | no unresolved type reference — the defect that made the reference not compile                          |
| `delivered-job-carries-attempt-count` | 14.10        | `.test-d.ts` over `DeliveredJob` and `Handler`                         | `attempts: number` and `jobIdentity: string` are present; a Handler reading neither is a compile error |

### Out of scope for automated testing

- **Memory reclamation is not observable.** Property 44 asserts that the Driver holds no reference to a purged Job and that every internal structure is empty; whether the runtime has collected the payload is not something a test can assert without a heap probe. The checkable half is the half asserted.
- **Properties 58, 59 and the composition half of 61 need `defineKeyed`**, as do the four blocked example cases. They are the final wave, with Requirement 10 (Open Question 6).
- **Five criteria name a Workspace Quality Gate that does not exist** — 10.11, 10.12, 12.4, 13.7 and 13.8. Member-local source-reading cases stand in, and Open Question 4 names the gates that should exist. This is spec 014's Open Question 3, one member on.
- **Cross-process delivery is not a case.** The Memory Driver holds its state in one process by construction, so Properties 10 and 39 are exercised by interleaved in-process operations. A broker-backed Driver brings the multi-process case and its own spec.
- **Criterion 14.1 is a CI observation**, not a test the member can run against itself.

## Open questions

| #   | Question                                                                                                                                                                                                                                                                                                                                                                     | Resolver                                          | Blocks                           | What the design assumes meanwhile                                                                                                                                                                                                                                         |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Is a Maximum Attempt Count of 3 meant to be three deliveries or three retries?** Criterion 4.5 records a re-enqueued Job at zero, 2.6 delivers the recorded count, and 2.5 and 3.2 increase it only after a delivery ends badly — so the literal reading gives **four** deliveries for a ceiling of three. This is a defect report against `requirements.md`, not an edit. | The repository owner                              | No                               | The literal reading, implemented as written. Changing it changes criteria 3.1 and 4.1, or makes a first delivery carry 1; nothing else moves, and no Property but 13, 18 and 25 is touched.                                                                               |
| 2   | **Where is a recorded Job Failure readable, and does a Lease Loss count toward either Worker counter?** `requirements.md` defines two handlers and two counters and four outcomes. A Job Failure is "recorded" (3.7) and criterion 9.11 counts them, but nothing says where one is read; a Lease Loss is this design's fourth outcome and has no criterion at all.           | The repository owner with `architecture-guardian` | No                               | One Job Failure Handler taking a four-armed discriminated report. A Lease Loss counts toward neither counter, because criterion 9.11 names only acknowledgements and Job Failures.                                                                                        |
| 3   | **Must the Lease Duration exceed the Handler Timeout, and who checks it?** A Handler Timeout above the Lease Duration guarantees that every slow Handler loses its lease and every slow Job is delivered twice. No criterion relates the two, and the relation spans a Driver Configuration and a Worker configuration.                                                      | `architecture-guardian` with the repository owner | No                               | The defaults are paired 60_000 to 30_000, and `createWorker` does **not** refuse a bad pairing — refusing would be a criterion this spec does not have. The check that should exist is a startup warning naming both values.                                              |
| 4   | **Five criteria name a Workspace Quality Gate that does not exist**: 10.11 (a root that binds), 10.12 (a symbol naming the set "connectors"), 12.4 (a credential value in a module, test or fixture), 13.7 (an `@nestjs/*` dependency) and 13.8 (a product literal). This is the second member of an archetype fourteen more copy.                                           | `release-operations` with `architecture-guardian` | No                               | Member-local source-reading cases stand in, as they do in spec 014, whose Open Question 3 is the same question one member earlier. Naming them here keeps the gap a decision.                                                                                             |
| 5   | **Where does the controllable `Timer` live, and `createTestClock`'s TSDoc is wrong.** `packages/os/testing/src/core/test-clock.interface.ts` documents `advance` as "firing anything scheduled in between"; the implementation moves an instant and fires nothing. Three criteria of this member need a Timer that can be driven.                                            | `test-engineer` with `docs-governance`            | No                               | This member publishes `createTestTimer` at `@stackra/queue/testing`. Promoting it into `@stackra/testing` changes one import. The wrong TSDoc is reported here, not edited — a rule with a wrong claim is worse than no rule.                                             |
| 6   | **`defineKeyed` does not exist**, so `queue-core.module.ts` cannot be written and neither can the composition-time halves of criteria 2.10, 10.9, 10.10 and 12.2.                                                                                                                                                                                                            | Spec 013's implementation                         | **Yes, for Requirement 10 only** | Requirements 1–9, 11, 13 and 14 are built and green first, with the two Drivers defined through `defineFactory`; Requirement 10 is the final wave. If spec 013's Key Entry shape moves, criteria 10.3, 10.9 and 10.10 move with it and nothing else does.                 |
| 7   | **Should the Backoff Delay carry jitter?** Criterion 3.4 requires it to be strictly increasing with the Attempt Count, which a jittered schedule is not; but a thousand Jobs failing on one outage retry in lockstep, which is the reason jitter exists.                                                                                                                     | The repository owner                              | No                               | No jitter — criterion 3.4 as written. Jitter belongs to a Driver Configuration option and a criterion of its own, because a jittered schedule needs a different Property 20.                                                                                              |
| 8   | **Is the `scheduler` boundary right?** `requirements.md` Assumption 7 records that this spec's claim on the whole execution model — the lease, the Attempt Count, the Backoff Delay, the Dead Job and the Worker Surface — is a proposal, not a recorded decision; `os-package-roadmap.mdx:226` groups the two members without dividing them.                                | `architecture-guardian`                           | No                               | This spec owns the execution model in full and `scheduler` owns triggers only, discharging a due trigger by enqueueing through this package. Nothing in this design moves if the boundary moves; a `scheduler` that runs a Handler itself is a finding against that spec. |
| 9   | **Are the ten defaults right?** Every one of them is a choice this document made because `requirements.md` Assumption 5 deferred them, and six carry over from the reference while four — the Lease Duration, the Maximum Job Count, the Maximum Dead Job Count, the Shutdown Grace Period — have no precedent at all.                                                       | The repository owner                              | No                               | The table under the Memory Driver. Each is overridable per Key Entry or per Worker; each criterion requires a default to exist and names no number.                                                                                                                       |
| 10  | **Does a Producer ever need to cancel an enqueued Job?** The reference published `remove(jobId)`. No criterion in Requirements 1–14 asks for it, and a cancellation racing a delivery is a behaviour with criteria of its own.                                                                                                                                               | `package-steward`, when a consumer asks           | No                               | The port has no `remove`. `purge` empties a Queue Name and `removeDeadJob` drops a Dead Job; nothing removes one live Job by identity.                                                                                                                                    |
| 11  | **Who owns the Token Identities `"Clock"` and `"Timer"`?** Token Identity is the description string, so two packages each declaring `defineToken<Clock>("Clock")` resolve to one binding by accident. This member is the second to need a clock and the first to need a timer.                                                                                               | `architecture-guardian`, against ADR-0035         | No                               | Both are declared locally with those identities, exactly as spec 014 declared `Clock`. This is spec 014's Open Question 1 inherited, with `"Timer"` as its new half; if `@stackra/contracts` later owns either, this package re-exports and no call site changes.         |

## Self-check

- [x] `requirements.md` read in full; all 14 requirements and 123 criteria accounted for
- [x] every criterion appears exactly once in the coverage table (123 rows, verified by diff against the criterion list extracted from `requirements.md`)
- [x] every universal criterion bound to a Property; every example criterion to a named test case
- [x] every Property universally quantified over a named domain and falsifiable
- [x] every Property carries `**Validates: Requirements …**` with numeric refs only
- [x] Property numbering contiguous from 1 to 63
- [x] no Glossary term used before definition; no term contradicts `requirements.md`
- [x] every diagram is Mermaid — one `graph`, one `stateDiagram-v2`, two `sequenceDiagram`, one `erDiagram`, one error-hierarchy `graph`
- [x] every published interface given as real TypeScript with TSDoc; pseudocode reserved for `reserve` and the Worker's outcome branch
- [x] every duration in every declaration, default, diagram and example is a count of milliseconds (`requirements.md` Assumption 3)
- [x] no secret value appears in any declaration, diagram, fixture, default or example; `requiredCredentials` carries field names only
- [x] research findings inline; no separate research file created
- [x] `requirements.md` not modified
