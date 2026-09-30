# Implementation Plan

## Overview

This plan builds `@stackra/queue` — the Queue Port Type, two Drivers (Memory and Null), the Worker Surface with a lease-based state machine, the Lease Token fence, injected Clock and Timer dependencies, and the keyed binding.

**The ordering is dictated by one blocked seam: `defineKeyed` (spec 013) does not exist.** Design Open Question 1 records this. So tasks 1–12 build against what `@stackra/container` publishes **today** — `defineToken`, `defineClass`, `defineFactory`, `Scope` — and the member reaches a passing `typecheck`, `test` and `build` at task 12 with 13 of 14 requirements complete. Tasks 13 and 14 are the blocked waves. Within that constraint, the order is: errors first, because every guard throws one; then value types and interfaces, because every operation carries them; then the pure guards and helpers (clock, timer, backoff, validators); then the Port Type; then the Memory Driver in two waves to keep review scope bounded; then the Null Driver; then the Worker Surface in two waves (loop and graceful stop); then the testing utilities; then the published surface and the member's own conformance; then the keyed binding which depends on `defineKeyed`.

**The lease is the spine.** A Lease Token names one delivery, minted fresh each time, and required by `acknowledge`, `retry` and `bury`. The fence means a late acknowledgement from an expired lease cannot delete a Job another Worker is running. Tasks 2 (Leased Job state), 5 (Lease Token and delivery), 6 (Lease expiry reclaim), and 8 (bury and re-enqueue) all involve the token; they are ordered so the state machine and the token exist before operations that take a token.

**Counts.** 85 leaf tasks, of which 18 are optional. 4 checkpoints. 12 waves, contiguous from 0. 123 of 123 criteria covered by at least one trailer.

## Tasks

- [ ] 1. Errors and the abstract base
  - [ ] 1.1 Write `src/errors/queue.error.ts`: abstract base extending `Error`, declaring `readonly code: string`, and implementing `name` getter; then write `src/errors/index.ts` as an explicit barrel naming each export and its module _Requirements: 1.8, 1.9, 3.6, 3.8, 3.9, 3.10, 4.11, 5.5, 6.7, 7.6, 8.6, 9.3, 9.9, 12.2, 12.4_
  - [ ] 1.2 Write error classes: `invalid-job-name.error.ts`, `invalid-queue-name.error.ts`, `invalid-delay-duration.error.ts`, `invalid-idempotency-key.error.ts`, `invalid-driver-config.error.ts`, `invalid-worker-config.error.ts`, `handler-timeout.error.ts`, `unroutable-job.error.ts`, `lease-lost.error.ts`, `queue-at-capacity.error.ts`, `unsupported-capability.error.ts`, `dead-job-evicted.error.ts`, `missing-broker-credential.error.ts` — each declaring `readonly code = "STACKRA_QUEUE_<REASON>"` and carrying the offending value as a public readonly field _Requirements: 1.8, 1.9, 3.6, 3.8, 3.9, 3.10, 4.11, 5.5, 6.7, 7.6, 8.6, 9.3, 9.9, 12.2_
  - [ ] 1.3* Write `src/errors/__tests__/queue-errors.test.ts`: each error carries its distinct `code`, exposes the offending value as a field, and builds a message naming both _Requirements: 1.8, 1.9, 3.6, 3.8, 3.9, 3.10, 4.11, 5.5, 6.7, 7.6, 8.6, 9.3, 9.9, 12.2_

- [ ] 2. Value types: Lease Token, Delivered Job, Dead Job, and Enqueue Result
  - [ ] 2.1 Write `src/core/lease-token.type.ts` as a branded string type `Lease Token`, `src/core/job-identity.type.ts` as a branded string type, and `src/core/delivered-job.interface.ts` carrying `jobIdentity`, `jobName`, `queueName`, `payload`, `attemptCount`, `leaseToken`, `leaseExpiryInstant` and `deliveryInstant` — `Attempt Count` is never negative, and `Lease Expiry Instant` is always greater than `Delivery Instant` _Requirements: 2.1, 2.6, 2.7, 2.8_
  - [ ] 2.2 Write `src/core/dead-job.interface.ts` carrying `jobIdentity`, `jobName`, `queueName`, `payload`, `attemptCount`, `cause` (the normalized error), and `recordedInstant`; and `src/core/dead-job-cause.interface.ts` carrying `name`, `message` and optional `stack` (all strings, no thrown value) _Requirements: 4.2_
  - [ ] 2.3 Write `src/core/enqueue-result.interface.ts` carrying `jobIdentity` and `enqueued: boolean` — `enqueued: false` means an Idempotency Key held a Job and this enqueue returned its identity; `enqueued: true` means a new Job was recorded _Requirements: 6.1, 6.2_
  - [ ] 2.4 Write `src/core/enqueue-options.interface.ts` carrying optional `queueName`, `delayDuration`, `idempotencyKey`, `maximumAttemptCount` and `driverOptions` (free-form `Record<string, unknown>`) — every field optional, all fields have default values recorded elsewhere _Requirements: 1.2, 1.3, 3.1, 5.1, 5.4, 6.1_
  - [ ] 2.5 Write `src/core/job-request.interface.ts` carrying `jobName`, `payload`, and optional `driverOptions`; used internally, not published _Requirements: 1.1_
  - [ ] 2.6 Write `src/core/driver-capability-report.interface.ts` carrying `driver` (TokenIdentity), and four readonly boolean flags: `supportsDelayedJobs`, `supportsPausedQueues`, `supportsIdempotencyKeys`, `supportsDeadJobs` — each flag records whether that Driver implements the corresponding behaviour _Requirements: 10.8_

- [ ] 3. Clock, Timer and the injected dependencies
  - [ ] 3.1 Write `src/core/clock.interface.ts` declaring `now(): Date` only, `src/core/system-clock.ts` as the production Clock, and `src/core/clock.token.ts` declaring the `CLOCK` token — structurally compatible with `@stackra/testing`'s `TestClock` so a test passes `createTestClock()` with no adapter _Requirements: 14.2_
  - [ ] 3.2 Write `src/core/timer.interface.ts` declaring `delay(delayMs: number): Promise<void>` — the injected source of a cancellable delay distinct from the Clock, `src/core/system-timer.ts` as the production Timer using `setTimeout`, and `src/core/timer.token.ts` declaring the `TIMER` token _Requirements: 14.3_
  - [ ] 3.3* Write `src/core/__tests__/clock-and-timer.test-d.ts` in vitest typecheck mode: Clock and Timer satisfy their interfaces and are assignable from `TestClock` and `TestTimer` respectively _Requirements: 14.2, 14.3_

- [ ] 4. Guards and pure helpers
  - [ ] 4.1 Write `src/core/assert-job-name.ts`: reject a Job Name that is empty or whitespace-only with `InvalidJobNameError` naming the operation _Requirements: 1.8_
  - [ ] 4.2 Write `src/core/assert-queue-name.ts`: reject a Queue Name that is empty or whitespace-only with `InvalidQueueNameError` naming the supplied Queue Name _Requirements: 1.9_
  - [ ] 4.3 Write `src/core/default-queue-name.ts` exporting `"default"` and `isDefaultQueueName(name: string): boolean` _Requirements: 1.3_
  - [ ] 4.4 Write `src/core/assert-delay-duration.ts`: reject negative, `NaN`, `Infinity` and `-Infinity` with `InvalidDelayDurationError` naming the supplied value; admit zero and positive finite numbers _Requirements: 5.5_
  - [ ] 4.5 Write `src/core/assert-idempotency-key.ts`: reject empty or whitespace-only with `InvalidIdempotencyKeyError` naming the operation _Requirements: 6.7_
  - [ ] 4.6 Write `src/core/assert-positive-integer.ts`: reject zero, negative, non-integers, non-finite, non-numbers with `InvalidWorkerConfigError` or `InvalidDriverConfigError` naming the field and value; use by criteria 3.9, 4.11, 7.6, 9.9 _Requirements: 3.9, 3.10, 4.11, 7.6, 9.9_
  - [ ] 4.7 Write `src/core/assert-positive-duration.ts`: reject zero, negative, non-finite, non-numbers with `InvalidDriverConfigError` or `InvalidWorkerConfigError` naming the field and value; use by criteria 2.10, 3.10 _Requirements: 2.10, 3.10_
  - [ ] 4.8 Write `src/core/backoff-for.ts` computing a Backoff Delay given `attemptCount` and `(baseDelayMs, maxBackoffMs)` — exponential without jitter: `Math.min(baseDelayMs * (2 ** attemptCount), maxBackoffMs)`, strictly increasing until capped _Requirements: 3.3, 3.4, 3.5_
  - [ ] 4.9 Write `src/core/describe-driver-config.ts`: render a Driver Configuration for a diagnostic, redacting every field the Behaviour Map marks as a required Broker Credential _Requirements: 12.3_
  - [ ] 4.10* Write `src/core/__tests__/assert-guards.test.ts` and `src/core/__tests__/backoff-for.test.ts`: guards reject their whole rejected domain, admit control, and backoff is strictly increasing until capped _Requirements: 1.8, 1.9, 5.5, 6.7, 3.3, 3.4, 3.5_

- [ ] 5. The Port Type: Queue interface
  - [ ] 5.1 Write `src/core/queue.interface.ts` declaring `Queue` with `reserve(queueName?: string)`, `acknowledge(leaseToken)`, `retry(leaseToken, delayMs)`, `bury(leaseToken)`, `enqueue(jobRequest, options?)`, `enqueueMany(jobs)`, `deadJobs(queueName)`, `retryDeadJob(jobIdentity)`, `removeDeadJob(jobIdentity)`, `count(queueName)`, `purge(queueName)`, `pause(queueName)`, `resume(queueName)`, `isPaused(queueName)`, `close()`, plus `capabilities: DriverCapabilityReport` — every operation async except `capabilities`, every operation TSDoc-documented naming its errors, no `decrement` (criterion 4.8 makes it supplied as negative `attemptCount`), the name `Queue` not `IQueuePort` or `QueueDriver` _Requirements: 1.1, 1.2, 1.4, 1.5, 1.7, 1.10, 2.2, 2.3, 2.4, 2.9, 3.1, 3.8, 4.2, 4.4, 4.5, 4.6, 4.7, 5.2, 5.3, 6.1, 6.2, 6.4, 7.2, 8.1, 8.3, 8.4, 8.7, 9.1, 11.1, 11.2, 11.3, 11.4, 11.5_

- [ ] 6. Checkpoint: errors, types, guards and port typecheck, guards tests pass

- [ ] 7. The Memory Driver: part 1 — structure, enqueue and delivery
  - [ ] 7.1 Write `src/drivers/memory/memory-queue-config.interface.ts` declaring `leaseMs`, `maximumJobCount`, `maximumDeadJobCount`, `maximumAttemptCount`, `maximumBackoffMs`, `pollIntervalMs`, `shutdownGracePeriodMs`, `maxConcurrentHandlers` — all optional, all milliseconds, validation deferred to Driver construction; and `src/drivers/memory/job-record.interface.ts` carrying the full Job state (job identity, name, queue name, payload, attempt count, ready instant, lease token, lease expiry instant, idempotency key, delivery instant, mint ordinal) — never crosses the boundary _Requirements: 2.10, 4.11, 7.6, 9.9_
  - [ ] 7.2 Write `src/drivers/memory/assert-memory-queue-config.ts`: validate at Driver construction that every time duration is a finite number > 0, every count is an integer > 0, and construct default values matching `requirements.md` Assumption 5; raise `InvalidDriverConfigError` naming the field for any violation _Requirements: 2.10, 4.11, 7.6_
  - [ ] 7.3 Write `src/drivers/memory/memory-queue.ts` — construction taking `config` and `clock` injected; the `Map<string, JobRecord[]>` per queue name; the `Map<string, Set<LeaseToken>>` tracking current leases per job identity; the `Map<string, DeadJob[]>` holding dead jobs per queue (or global, per design choice); `enqueue` appending one JobRecord with Lease Token `null`, Ready Instant = Enqueue Instant + delay (or Enqueue Instant), mint ordinal incrementing, and Attempt Count = 0; `enqueueMany` accepting a Job List and returning one Job Identity per position in order _Requirements: 1.1, 1.2, 1.6_
  - [ ] 7.4 Write `reserve(queueName)` within `memory-queue.ts`: Reclaim step on every Job Record of that Queue Name whose Lease Expiry Instant has passed, advancing Attempt Count by one and clearing the Lease Token; then return the Ready Job with the minimum Ready Instant, or minimum mint ordinal if equal, delivered under a fresh Lease Token with Lease Expiry Instant = Delivery Instant + Lease Duration, and Lease Token that is current; return `undefined` if no Ready Job exists _Requirements: 1.4, 1.5, 1.7, 2.1, 2.4, 2.5, 2.6, 2.8_
  - [ ] 7.5* Write `src/drivers/memory/__tests__/memory-queue-enqueue.test.ts`: the round-trip over generated Job Names and payloads, the Job Identity uniqueness, the Queue Name defaulting, the Job List order, the absence of Ready Jobs, the count composition (Ready + Leased + Delayed), and blank-name and blank-queue-name rejection _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9_

- [ ] 8. The Memory Driver: part 2 — the Lease Token fence, acknowledgement and retry
  - [ ] 8.1 Write `acknowledge(leaseToken)` in `memory-queue.ts`: find the JobRecord whose current Lease Token matches; if found, remove it from the queue and return `true`; if not found (including expired, already acknowledged, buried), return `false` — the fence means a late acknowledgement cannot delete a Job another Worker is running _Requirements: 2.3, 2.9_
  - [ ] 8.2 Write `retry(leaseToken, delayDurationMs)` in `memory-queue.ts`: find the JobRecord whose current Lease Token matches; if found, clear the Lease Token, set Ready Instant = now + delayDurationMs, and return `true`; if not found, return `false`; later `reserve` makes it deliverable _Requirements: 3.1, 3.2, 3.3_
  - [ ] 8.3 Write `bury(leaseToken)` in `memory-queue.ts`: find the JobRecord whose current Lease Token matches; if found, move it to the Dead Job list with the Recorded Instant set to the current Clock instant, and return `true`; if not found, return `false`. The Dead Job list is bounded by `maximumDeadJobCount`; if at capacity, remove the Dead Job with the earliest Recorded Instant before adding the new one _Requirements: 4.1, 4.3, 4.8, 4.9, 4.10_
  - [ ] 8.4 Write `deadJobs(queueName)` in `memory-queue.ts`: return a copy of the Dead Job list for that Queue Name, ordered by Recorded Instant ascending _Requirements: 4.4_
  - [ ] 8.5 Write `retryDeadJob(jobIdentity)` in `memory-queue.ts`: find the Dead Job by identity, remove it from the Dead Job list, and record a new Job with the same Job Name and payload, Attempt Count = 0, no Lease Token, and return its Job Identity; return `null` if not found _Requirements: 4.5, 4.6_
  - [ ] 8.6 Write `removeDeadJob(jobIdentity)` in `memory-queue.ts`: find the Dead Job by identity and remove it, returning `true`; return `false` if not found _Requirements: 4.7_
  - [ ] 8.7* Write `src/drivers/memory/__tests__/memory-queue-lease.test.ts`: the fence — a delivery, its Lease Token on the Delivered Job and in the JobRecord, a second reserve before lease expiry misses it, a second reserve after lease expiry reclaims it with Attempt Count incremented; late acknowledgement from an expired lease is rejected _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.8, 2.9_
  - [ ] 8.8* Write `src/drivers/memory/__tests__/memory-queue-dead-jobs.test.ts`: a burial records the Dead Job, lists it, re-enqueues it with a fresh identity, removes it by identity, and the Dead Job list is bounded with FIFO eviction on overflow _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.9, 4.10_

- [ ] 9. The Memory Driver: part 3 — Idempotency Key, Delay Duration, capacity and pause
  - [ ] 9.1 Write `enqueue` extended with Idempotency Key handling: maintain a `Map<string, JobIdentity>` of held keys; on enqueue, if the key is supplied and held, return `{ jobIdentity: held, enqueued: false }`; if held and acknowledged/buried, release the key; if not held, record the Job and the key and return `{ jobIdentity, enqueued: true }` _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6_
  - [ ] 9.2 Write `enqueue` extended with Delay Duration: validate via `assert-delay-duration`; set Ready Instant = Enqueue Instant + Delay Duration; or raise `UnsupportedCapabilityError` if the Delay Duration is supplied but the Driver Capability Report records `supportsDelayedJobs: false` _Requirements: 5.1, 5.4, 5.5, 5.6_
  - [ ] 9.3 Write `enqueue` extended with capacity: before appending the Job Record, check if `capacityTotal >= maximumJobCount`; if true, raise `QueueAtCapacityError` naming the Queue Name and the ceiling, recording nothing _Requirements: 7.1, 7.2, 7.3, 7.4_
  - [ ] 9.4 Write `purge(queueName)` in `memory-queue.ts`: remove all Job Records under that Queue Name, release all Idempotency Keys held by them, return the count removed _Requirements: 1.10, 7.7_
  - [ ] 9.5 Write `pause(queueName)`, `resume(queueName)`, `isPaused(queueName)` in `memory-queue.ts`: maintain a `Set<string>` of paused queue names; `pause` and `resume` add/remove from it; `reserve` raises `UnsupportedCapabilityError` if paused and the Driver does not support it, else returns `undefined` if paused _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7_
  - [ ] 9.6 Write `close()` in `memory-queue.ts`: clear all Job Records, all Idempotency Keys, all Dead Jobs, and all paused-queue-name entries _Requirements: 7.8_
  - [ ] 9.7 Write `memory-queue-capabilities.ts` exporting the Driver Capability Report for Memory: `supportsDelayedJobs: true`, `supportsPausedQueues: true`, `supportsIdempotencyKeys: true`, `supportsDeadJobs: true` _Requirements: 10.7_
  - [ ] 9.8* Write `src/drivers/memory/__tests__/memory-queue-idempotency.test.ts`: one Idempotency Key holds one unacknowledged Job, two concurrent enqueues produce one Job, acknowledgement releases the key, and a blank key is rejected _Requirements: 6.1, 6.2, 6.3, 6.4, 6.7_
  - [ ] 9.9* Write `src/drivers/memory/__tests__/memory-queue-capacity.test.ts` and `src/drivers/memory/__tests__/memory-queue-pause.test.ts`: capacity is bounded per Job Record state, acknowledgement makes room, emptying and closing release storage, pausing stops delivery while accepting enqueues, and pause state is reported as set _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7_

- [ ] 10. The Memory Driver: part 4 — factory and Null Driver
  - [ ] 10.1 Write `src/drivers/memory/define-memory-queue.ts` using `defineFactory` with `inject: [CLOCK]` and `MemoryQueueConfig` token, defaulting config via `assert-memory-queue-config`, and `src/drivers/memory/index.ts` as an explicit barrel — the directory named `drivers`, per spec 013 criterion 7.5 _Requirements: 10.3_
  - [ ] 10.2 Write `src/drivers/null/null-queue.ts`: a Queue that accepts every operation but holds nothing — `enqueue` returns a fresh Job Identity with `enqueued: true`, `reserve` always returns `undefined`, `count` always returns 0, `deadJobs` always returns `[]`, `acknowledge`/`retry`/`bury` always return `false`, `pause`/`resume` return `undefined`, `isPaused` always returns `false`, `purge` returns 0, `close` returns `undefined`, and `capabilities` reports all flags `false` _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5_
  - [ ] 10.3 Write `src/drivers/null/define-null-queue.ts` using `defineClass` with `Scope.DEFAULT`, and `src/drivers/null/index.ts` as an explicit barrel _Requirements: 10.3_
  - [ ] 10.4 Write `src/drivers/null/null-queue-capabilities.ts` exporting the Null Driver Capability Report: `supportsDelayedJobs: false`, `supportsPausedQueues: false`, `supportsIdempotencyKeys: false`, `supportsDeadJobs: false` _Requirements: 11.6, 12.5_
  - [ ] 10.5* Write `src/drivers/null/__tests__/null-queue.test.ts`: every operation is inert — all enqueues succeed, no reserve delivers, and lists are empty _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6_

- [ ] 11. The Driver Capability Report and the Behaviour Map
  - [ ] 11.1 Write `src/core/driver-capability-reports.ts`: publish the aggregate of all Capability Reports — one report per built-in Driver indexed by Driver Token Identity, plus a map from Driver identity string to report for runtime lookup _Requirements: 10.7_
  - [ ] 11.2 Write `src/core/behaviour-map.ts`: a table from each Driver Configuration field name to the capability flag its presence requires (e.g., `delayDuration` → `supportsDelayedJobs`), used by the composition gate _Requirements: 10.9_
  - [ ] 11.3 Write `src/core/assert-capability.ts`: given a Driver Capability Report, a Behaviour Map, and a Driver Configuration object, check that every field in the config maps to a `true` flag in the report; raise `UnsupportedCapabilityError` if any field maps to `false` _Requirements: 5.6, 6.8, 8.6_
  - [ ] 11.4* Write `src/core/__tests__/driver-capability-reports.test.ts` and `src/core/__tests__/assert-capability.test.ts`: every Capability Report is present, agrees with the Driver it describes, and the capability gate works _Requirements: 10.7, 10.8, 5.6, 6.8, 8.6_

- [ ] 12. Checkpoint: both Drivers pass against the injected Clock, Memory and Null are complete

- [ ] 13. The Worker Surface: part 1 — loop, concurrency and error handling
  - [ ] 13.1 Write `src/worker/worker-options.interface.ts` declaring `queue` (the resolved Queue), `handlers` (a `Map<string, (job) => Promise<void>>`), `maximumAttemptCount`, `maximumConcurrentHandlers`, `handlerTimeoutMs`, `pollIntervalMs`, `shutdownGracePeriodMs`, `onJobFailure` (the Job Failure Handler), `onDriverError` (the Driver Failure Handler) _Requirements: 3.9, 3.10, 9.9_
  - [ ] 13.2 Write `src/worker/assert-worker-options.ts`: validate at Worker construction that `maximumAttemptCount`, `handlerTimeoutMs`, `maximumConcurrentHandlers` are integers > 0, `pollIntervalMs` and `shutdownGracePeriodMs` are finite > 0, and handlers is a non-empty Map; raise `InvalidWorkerConfigError` for any violation _Requirements: 3.9, 3.10, 9.9_
  - [ ] 13.3 Write `src/worker/handler.type.ts` as the type `(job: DeliveredJob) => Promise<void>` — declared, unlike the reference's omission — and `src/worker/job-failure.interface.ts` carrying `jobIdentity`, `jobName`, `queueName`, `attemptCount`, `error` and `leaseToken` _Requirements: 3.7, 14.9_
  - [ ] 13.4 Write `src/worker/job-failure-report.type.ts` as a discriminated union: `{ kind: 'failure'; failure: JobFailure } | { kind: 'error'; error: any } | { kind: 'eviction'; jobIdentity: string } | { kind: 'lease-loss'; leaseToken: string }` — one arm per kind of event the Job Failure Handler receives _Requirements: 4.8, 4.10_
  - [ ] 13.5 Write `src/worker/with-handler-timeout.ts`: given a Handler, a timeout in ms, and a Timer, return a wrapped handler that calls the original inside a race with `timer.delay(timeoutMs)` and throws `HandlerTimeoutError` if the delay wins _Requirements: 3.6_
  - [ ] 13.6 Write `src/worker/create-worker.ts` — the loop — starting a single consumption loop over the Queue; `isRunning()` reports whether the loop is live; `start()` starts it if not already running; `stop()` requests no further Job and waits up to `shutdownGracePeriodMs` for running Handlers to settle, then reports `isRunning()` as `false` _Requirements: 9.1, 9.2, 9.4, 9.5, 9.6, 9.7, 9.8, 9.10, 14.1, 14.4_
  - [ ] 13.7 Write the poll logic: `reserve` the Queue Name; if no Job, sleep Poll Interval then loop; if `reserve` raises, invoke `onDriverError` with the error and sleep Poll Interval then loop; if Job received, invoke the Handler with the Delivered Job within the timeout wrapping from task 13.5, record a Job Failure if the Handler raises or times out or the Job Name is unregistered (criterion 3.8), call `retry` if below ceiling or `bury` if at ceiling _Requirements: 3.1, 3.2, 3.6, 3.8, 9.1, 9.2, 9.3, 9.4, 9.5, 9.10_
  - [ ] 13.8 Write error handling and reporting: on Job Failure, invoke `onJobFailure` with the `JobFailureReport`; on Driver error raise, invoke `onDriverError`; on Burial error, invoke `onJobFailure` with an error report _Requirements: 3.7, 4.8, 4.10, 9.3_
  - [ ] 13.9* Write `src/worker/__tests__/create-worker-retry.test.ts`: a Handler that raises is retried with the Ready Instant advanced by the Backoff Delay, Attempt Count incremented, and the Job returned to the Queue _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_
  - [ ] 13.10* Write `src/worker/__tests__/create-worker-dead-letter.test.ts`: a Job at its Maximum Attempt Count that fails is buried, recorded as a Dead Job, and can be re-enqueued _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10_

- [ ] 14. The Worker Surface: part 2 — concurrency, stats and graceful stop
  - [ ] 14.1 Write the concurrency limit: maintain a `Set` of in-flight Handlers; before `reserve`, if `size >= maximumConcurrentHandlers`, wait for one to settle then re-check; when a Handler settles, call `acknowledge` (criterion 9.5) and remove it from the set _Requirements: 9.2_
  - [ ] 14.2 Write `stats()` returning `{ acknowledged, failures, running }` where `acknowledged` is the count of successful `acknowledge` calls, `failures` is the count of recorded Job Failures (excluding burial errors), and `running` is the current size of the in-flight set _Requirements: 9.11, 14.5, 14.6, 14.7, 14.8_
  - [ ] 14.3 Write graceful stop logic: set a `stopping` flag; request no further Job once it is set; when `shutdownGracePeriodMs` elapses, resolve the promise even if Handlers are running; for running Handlers that do not settle in time, do not acknowledge, letting the Lease Expiry Instant pass _Requirements: 9.6, 9.7, 9.8_
  - [ ] 14.4 Write `src/worker/worker.interface.ts` declaring `start()`, `stop()`, `isRunning()`, `stats()` returning `WorkerStats` _Requirements: 9.1, 9.6, 9.7, 9.8, 9.10, 9.11_
  - [ ] 14.5 Write `src/worker/worker-stats.interface.ts` carrying `acknowledged`, `failures`, `running` _Requirements: 9.11_
  - [ ] 14.6 Write `src/worker/index.ts` as an explicit barrel — the subpath `./worker` _Requirements: 9.1_
  - [ ] 14.7* Write `src/worker/__tests__/create-worker-loop.test.ts`: the loop runs until stopped, honors concurrency limits, surfaces Driver errors, paces empty polls, and acknowledges returning Handlers _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.10_
  - [ ] 14.8* Write `src/worker/__tests__/create-worker-shutdown.test.ts`: `stop()` waits for running Handlers up to the grace period, then reports stopped even if some are still running, without acknowledging them _Requirements: 9.6, 9.7, 9.8_
  - [ ] 14.9* Write `src/worker/__tests__/with-handler-timeout.test.ts`: a Handler that returns on time is invoked once, a Handler that times out raises `HandlerTimeoutError`, and the error is recorded in the Job Failure _Requirements: 3.6_

- [ ] 15. Checkpoint: Worker Surface passes, Memory Driver + Worker covers Requirements 1–9, 11, 13; Requirements 10, 12 remain blocked

- [ ] 16. Testing utilities and surface
  - [ ] 16.1 Write `src/testing/create-test-timer.ts`: return a controllable Timer (required by Worker to be testable without real delays per Requirement 14.3) — the Timer holds a set of pending delays, `delay(ms)` returns a promise that settles only when `advance(ms)` is called with enough elapsed time, and there is no real `setTimeout` _Requirements: 14.3_
  - [ ] 16.2 Write `src/testing/index.ts` as an explicit barrel — the subpath `./testing` _Requirements: 14.3_
  - [ ] 16.3* Write `src/testing/__tests__/create-test-timer.test.ts`: advancing the timer settles pending delays, a delay that has not elapsed does not settle, and multiple delays are tracked independently _Requirements: 14.3_

- [ ] 17. The published surface: core and root
  - [ ] 17.1 Write `src/core/index.ts` as an explicit barrel naming each export and its module, exporting Queue, DeliveredJob, DeadJob, DeadJobCause, EnqueueOptions, EnqueueResult, JobRequest, LeaseToken, JobIdentity, DriverCapabilityReport, the tokens (QUEUE, CLOCK, TIMER), Clock, Timer, the errors, and **not** queueKeyed or any Provider Definition — criterion 10.11 forbids the root binding anything _Requirements: 10.6_
  - [ ] 17.2 Write `src/index.ts` re-exporting **a subset** of `core` — the types, tokens, errors, and DriverCapabilityReport — and re-exporting nothing but that, so the root entry point publishes no Provider Definition _Requirements: 10.6, 10.11_
  - [ ] 17.3* Write `src/__tests__/surface.test.ts`: the root export list contains each named type, token and error class, contains no Provider Definition and no module declaration; includes a type-level assertion that a Delivered Job carries an Attempt Count and Job Identity _Requirements: 10.11, 14.10_

- [ ] 18. Checkpoint: the member's `format:check`, `lint`, `typecheck`, `test` and `build` all pass with 13 of 14 requirements complete (R10 and R12 blocked on defineKeyed)

- [ ] 19. Member conformance: manifest, package.json, turbo and docs
  - [ ] 19.1 Complete `package.json` (the description, the `"."` and `"./core"` exports, the `"./worker"` and `"./testing"` export subpaths, every dependency version as a `catalog:` reference and no literal), `manifest.json` (`archetype: "platform"`), `turbo.jsonc` (`tags: ["tier:lib"]`), `tsdown.config.ts`, `vitest.config.ts` and `AGENTS.md` — the last recording the word `drivers` and its reason, the millisecond unit, and the Lease Token fence _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5_
  - [ ] 19.2* Write `src/__tests__/conformance.test.ts`: the seven task names are present, every dependency version is a catalog reference, the archetype and tier tag are declared, `dependencies` is absent or empty, no module records a product or brand literal, no error carries a credential value, no published symbol names the driver set "connectors", and the suite needs no process but the runner _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 12.4, 10.12_

- [ ] 20. BLOCKED: The keyed binding — requires `defineKeyed` from spec 013
  - [ ] 20.1 Write `src/core/queue-core.module.ts` — **blocked on spec 013's `defineKeyed`** — declaring the Keyed Provider Definition over the QUEUE token with one Key Entry for the Memory Driver carrying `config: { maximumJobCount: 10000, ... }` and one for the Null Driver carrying none, and the Memory Driver's Key as the Default Key; admitting a Key Contribution from an importing module rather than preventing one _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5_
  - [ ] 20.2 Write `src/core/index.ts` re-export — **blocked on task 20.1** — naming `queueKeyed` and exporting the Keyed Provider Definition, keeping it out of `src/index.ts` so criterion 10.11 continues to hold _Requirements: 10.1, 10.10, 12.1_

- [ ] 21. BLOCKED: Driver Configuration validation at composition time — requires keyed binding
  - [ ] 21.1 Check composition-time Driver Configuration against Driver Capability Report — **blocked on task 20.1** — using the Behaviour Map to ensure every configured field matches a `true` capability flag; raise `UnsupportedCapabilityError` if any mismatch _Requirements: 10.9_
  - [ ] 21.2 Check for required Broker Credentials at composition time — **blocked on task 20.1** — ensuring every field a Broker Credential list marks is present and non-blank in the Driver Configuration; raise `MissingBrokerCredentialError` if absent _Requirements: 12.2_

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3"] },
    { "id": 1, "tasks": ["2.1", "2.2", "2.3", "2.4", "2.5", "2.6", "3.1", "3.2", "3.3"] },
    {
      "id": 2,
      "tasks": ["4.1", "4.2", "4.3", "4.4", "4.5", "4.6", "4.7", "4.8", "4.9", "4.10", "5.1"]
    },
    { "id": 3, "tasks": ["7.1", "7.2", "7.3", "7.4", "7.5"] },
    { "id": 4, "tasks": ["8.1", "8.2", "8.3", "8.4", "8.5", "8.6", "8.7", "8.8"] },
    { "id": 5, "tasks": ["9.1", "9.2", "9.3", "9.4", "9.5", "9.6", "9.7", "9.8", "9.9"] },
    { "id": 6, "tasks": ["10.1", "10.2", "10.3", "10.4", "10.5", "11.1", "11.2", "11.3", "11.4"] },
    {
      "id": 7,
      "tasks": ["13.1", "13.2", "13.3", "13.4", "13.5", "13.6", "13.7", "13.8", "13.9", "13.10"]
    },
    { "id": 8, "tasks": ["14.1", "14.2", "14.3", "14.4", "14.5", "14.6", "14.7", "14.8", "14.9"] },
    { "id": 9, "tasks": ["16.1", "16.2", "16.3", "17.1", "17.2", "17.3", "19.1", "19.2"] },
    { "id": 10, "tasks": ["20.1", "20.2"] },
    { "id": 11, "tasks": ["21.1", "21.2"] }
  ]
}
```

## Notes

### Execution Log

| Task | Criteria | Command | Exit | Evidence |
| ---- | -------- | ------- | ---- | -------- |

### Checkbox states

`[ ]` not started · `[~]` queued · `[-]` in progress · `[x]` complete. An execution agent flips these as it works; `tasks.md` is a live state store, so a later regeneration of this plan preserves any marker that is not `[ ]`.

### Optional tasks

A `*` immediately after the closing bracket marks a task optional. Every test sub-task carries one: tests are real work and still carry a traceability trailer, but the plan must remain shippable without them. No top-level task is optional.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, numeric references only. Parent and Checkpoint tasks carry no trailer. The union of all trailers covers all 123 criteria of `requirements.md`.

### The blocked seam and what a green run means before it lands

| Blocked on               | Exists?                                    | Tasks                  | Requirements affected |
| ------------------------ | ------------------------------------------ | ---------------------- | --------------------- |
| `defineKeyed` (spec 013) | No — no `packages/os/container/src/keyed/` | 20.1, 20.2, 21.1, 21.2 | 10, 12 (partially)    |

**Checkpoint 18 is the honest milestone:** the member builds, typechecks and tests green with **13 of 14 requirements complete**. Requirements 10 and 12 are blocked on spec 013's `defineKeyed`. Requirement 10 is the keyed binding itself (10.1, 10.3, 10.4, 10.9, 10.10, 10.12); Requirement 12's criterion 12.2 is composition-time credential validation. The other criteria of Requirement 12 (12.1, 12.3, 12.4) are composition-time checks but do not depend on `defineKeyed` directly, though they operate on the Driver Configuration passed through the keyed binding, so they are deferred to the blocked wave for simplicity. That asymmetry does not split the requirement; the five criteria at task 21 complete it.

### Why the Memory Driver is four tasks over two files

Tasks 7–9 all write `src/drivers/memory/memory-queue.ts`, totalling over 10 operations (enqueue, reserve with reclaim, acknowledge, retry, bury, deadJobs, retryDeadJob, removeDeadJob, enqueue idempotency and delay logic, pause/resume, purge, close), two internal state structures (the Job Record Map and the Lease Token tracking), and the Lease Token fence — too large to review in one sitting. The design's split is: task 7 (structure, enqueue, reserve without deadline support), task 8 (the Lease Token fence and acknowledgement/retry/bury), task 9 (Idempotency Key, Delay, capacity and pause). Task 10 is the factory.

### Why the Worker Surface is two tasks

Tasks 13–14 both work in `src/worker/create-worker.ts`, the poll loop. Task 13 covers the loop structure, error handling and the retry-or-bury decision; task 14 adds concurrency limits, stats and graceful stop. Merging them would produce one task implementing three concerns — too large to review, so they split by concern.

### Excluded by rule

No task in this plan is user-acceptance testing, a deployment, a benchmark run, a manual QA pass, a training or documentation activity, a business-process change, or marketing. The `AGENTS.md` written in task 19 is part of the coding task that produces the member, not a documentation activity.

### Deferred

`requirements.md`'s Out of scope defers every broker-backed Driver (Redis, QStash, BullMQ), a React entry point, a scheduler boundary implementation, a `nestjs/` entry point, and event emission. Each carries its reason and its revival trigger there. None appears in this plan, and none corresponds to an uncovered criterion — they were never given criteria.
