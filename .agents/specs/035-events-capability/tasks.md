# Implementation Plan

## Overview

This plan builds `packages/os/events` (`@stackra/events`), one workspace member with two layers as ADR-0055 decides. The **transport** layer (Requirements 1–14, `./transport` entry point) places a Message on a named Channel, invokes a Subscription Handler when a Message arrives, and swaps what carries the Message between them. The **typed layer** (Requirements 15–25, `"."` entry point) gives an event a name, version and payload contract, validates before the Driver sees it, composes module-declared Event Handlers with injected dependencies, runs retry/idempotency/tracing as Pipeline stages, and holds events inside a Transaction Scope until commit.

The order is bottom-up: the transport's structural types and errors first (tasks 1–2), then the core PubSub surface and MessageCarrier interface (task 3), then the Memory and Null Drivers (tasks 4–5), then `createPubSub` and the Delivery Pipeline (task 6), then pattern matching and channel prefixing (tasks 7–8), then the Channel Descriptor and testing double (tasks 9–10), then the Keyed Provider Definition blocked on spec 013 (task 11), then a checkpoint before the typed layer begins. The typed layer follows: structural types and errors (task 13), Event Definition (task 14), validated publication (task 15), declared handlers (task 16), Delivery Stages (tasks 17–19), the Outbox (task 20), member conformance (task 21), and surface verification (task 22). Task 11 is blocked on spec 013; its file is written but tests are skipped until `defineKeyed` lands.

**Source documents:** `requirements.md`, `design.md` (both in this spec directory)

**Total leaf tasks:** 78 · **Optional leaf tasks:** 26 · **Waves:** 16

## Tasks

- [ ] 1. Publish the transport layer's structural interfaces and errors
  - [ ] 1.1 Create `src/common/events.error.ts` — the abstract root `EventsError` extending `Error`, with `abstract readonly code: string` prefix `STACKRA_EVENTS_`, and `src/common/index.ts` as an explicit barrel _Requirements: 13.3_
  - [ ] 1.2 Write the transport error classes in `src/transport/errors/`: abstract `PubSubError` extending `EventsError`, then `InvalidChannelNameError` (criterion 1.6), `InvalidPatternError` (4.9), `InvalidSubscriptionHandlerError` (2.7), `UnserializableMessageError` (5.6, 5.7), `ClosedPubSubInstanceError` (6.4, 6.5), `DeliveryDepthExceededError` (8.8), `InvalidDriverConfigError` (8.10, 10.6), `MissingIdentitySourceError`, plus `src/transport/errors/index.ts` as an explicit barrel _Requirements: 1.6, 2.7, 4.9, 5.6, 5.7, 6.4, 6.5, 8.8, 8.10, 10.6_
  - [ ] 1.3 Write the injected-dependency interfaces in `src/transport/core/`: `InstantSource`, `MessageIdentitySource`, `DeliveryFailureHandler`, plus implementations `system-instant-source.ts`, `random-message-identity-source.ts` using `crypto.randomUUID()` with no fallback, `rethrowing-delivery-failure-handler.ts` using `queueMicrotask`, and their tokens _Requirements: 3.1, 3.4, 3.6, 5.2, 5.3, 14.2_
  - [ ] 1.4* Write `src/transport/errors/__tests__/pubsub-errors.test.ts`: each transport error extends `PubSubError` and `EventsError`, every `code` is unique with `STACKRA_EVENTS_` prefix _Requirements: 1.6, 2.7, 4.9, 5.6, 5.7, 6.4, 6.5, 8.8, 8.10, 10.6_

- [ ] 2. Publish the Message Envelope and related types
  - [ ] 2.1 Write `src/transport/core/message-envelope.interface.ts`, `message-metadata.type.ts`, `serializable-value.type.ts`, `publish-acknowledgement.interface.ts` — all fields frozen, `publishedAt` as ISO-8601 string _Requirements: 5.1, 5.4, 5.5, 5.8_
  - [ ] 2.2 Write `src/transport/core/connection-state.type.ts`, `subscription-release.type.ts`, `subscription-handler.type.ts`, `handler-context.interface.ts` _Requirements: 2.4, 6.1, 6.8_
  - [ ] 2.3 Write `src/transport/core/assert-serializable.ts`: recursive walk rejecting functions, symbols, class instances with dotted path reporting _Requirements: 5.6, 5.7, 11.2, 15.2, 24.3_

- [ ] 3. Publish the PubSub Port Type and MessageCarrier interface
  - [ ] 3.1 Write `src/transport/core/pubsub.interface.ts`: `PubSub` with `traits`, `publish`, `subscribe`, `subscribePattern`, `connectionState`, `close` — no `unsubscribe(channel)` operation _Requirements: 1.1, 1.4, 1.6, 2.1, 2.2, 2.7, 4.8, 6.1, 6.3, 6.7, 11.6_
  - [ ] 3.2 Write `src/transport/core/pubsub.token.ts`: `PUBSUB = defineToken<PubSub>("PubSub")` _Requirements: 7.3, 7.4_
  - [ ] 3.3 Write `src/transport/core/message-carrier.interface.ts`: `MessageCarrier` with `accept`, `observe`, `observePattern`, `connectionState`, `close` — envelope arrives already composed _Requirements: 1.5, 8.2_
  - [ ] 3.4 Write `src/transport/core/envelope-delivery.type.ts` and `driver-traits.interface.ts` _Requirements: 3.1, 1.5, 8.2, 8.3, 9.6_
  - [ ] 3.5 Write `src/transport/core/subscribe-options.interface.ts` with optional `label` _Requirements: 17.2_
  - [ ] 3.6* Write `src/transport/core/__tests__/pubsub-interface.test-d.ts` for type-level assertions _Requirements: 11.3, 11.4_

- [ ] 4. Build the Memory Driver
  - [ ] 4.1 Write `src/transport/drivers/memory/memory-carrier.ts`: per-record subscription, delivery snapshot copy, depth limit, per-channel promise chains _Requirements: 2.2, 2.3, 2.4, 2.5, 4.5, 4.6, 6.2, 6.3, 8.4, 8.5, 8.6_
  - [ ] 4.2 Write `src/transport/drivers/memory/memory-pubsub-config.interface.ts` and `assert-memory-config.ts` _Requirements: 8.7, 8.9, 8.10, 10.5, 10.6_
  - [ ] 4.3 Write `src/transport/drivers/memory/define-memory-pubsub.ts` and barrel _Requirements: 7.2, 7.6_
  - [ ] 4.4* Write `src/transport/drivers/memory/__tests__/memory-carrier.test.ts` _Requirements: 1.1, 1.2, 1.3, 2.2, 2.3, 2.4, 2.6, 6.2, 6.3, 8.4, 8.5_
  - [ ] 4.5* Write `src/transport/drivers/memory/__tests__/memory-carrier-ordering.test.ts` _Requirements: 1.5_
  - [ ] 4.6* Write `src/transport/drivers/memory/__tests__/memory-carrier-depth.test.ts` and isolation test _Requirements: 8.6, 8.8, 8.9_

- [ ] 5. Build the Null Driver
  - [ ] 5.1 Write `src/transport/drivers/null/null-carrier.ts` and config _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 10.5_
  - [ ] 5.2 Write `src/transport/drivers/null/define-null-pubsub.ts` and barrel _Requirements: 7.2, 7.6_
  - [ ] 5.3* Write `src/transport/drivers/null/__tests__/null-carrier.test.ts` _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6_

- [ ] 6. Build `createPubSub` and the Delivery Pipeline
  - [ ] 6.1 Write `src/transport/core/delivery.interface.ts` and `delivery-stage.type.ts` _Requirements: 18.1, 18.2, 18.3_
  - [ ] 6.2 Write `src/transport/core/create-pub-sub-options.interface.ts` and `create-pub-sub.ts` — builds Pipeline once, composes envelope before carrier sees it _Requirements: 1.4, 1.6, 1.7, 2.1, 2.7, 3.1, 3.4, 3.5, 3.6, 4.8, 5.1, 5.2, 5.3, 5.6, 5.7, 6.4, 6.5, 6.7, 6.8, 10.1, 10.2, 18.1, 18.2, 18.3, 18.4_
  - [ ] 6.3 Write assertion helpers in `src/transport/core/` _Requirements: 1.6, 2.7, 4.9, 6.4, 6.5_
  - [ ] 6.4 Write `src/transport/core/index.ts` barrel _Requirements: 7.7_
  - [ ] 6.5* Write `src/transport/core/__tests__/create-pub-sub.test.ts` _Requirements: 1.1, 1.2, 1.3, 1.4, 2.2, 2.3, 2.4, 2.6, 3.1, 3.2, 3.4, 3.6, 6.7, 6.8_
  - [ ] 6.6* Write Pipeline and rejection tests _Requirements: 18.1, 18.2, 18.3, 18.4, 1.6, 1.7, 2.7, 5.6, 5.7, 6.4, 6.5_

- [ ] 7. Build pattern matching and channel prefixing
  - [ ] 7.1 Write `src/transport/core/channel-segments.ts` and `matches-pattern.ts` — length test first, positional loop, no regex _Requirements: 4.1, 4.2, 4.3_
  - [ ] 7.2 Write `src/transport/core/with-channel-prefix.ts` — envelope unchanged, isolation by prefix _Requirements: 10.1, 10.2, 10.3, 10.4, 10.6_
  - [ ] 7.3* Write `src/transport/core/__tests__/matches-pattern.test.ts` and `with-channel-prefix.test.ts` _Requirements: 4.1, 4.2, 4.3, 10.1, 10.2, 10.3, 10.4, 10.6_

- [ ] 8. Build the Channel Descriptor and testing double
  - [ ] 8.1 Write `src/transport/core/channel-descriptor.interface.ts` and `describe-channel.ts` _Requirements: 11.1, 11.2_
  - [ ] 8.2 Write `src/testing/create-recording-pubsub.ts` and supporting utilities _Requirements: 14.7, 14.5, 21.1, 21.2, 22.1, 22.2, 22.3, 22.4_
  - [ ] 8.3 Write `src/transport/core/assert-serializable.test.ts` _Requirements: 5.6, 5.7, 11.2_
  - [ ] 8.4* Write descriptor and double tests _Requirements: 11.1, 11.2, 11.3, 11.4, 14.6, 14.7_

- [ ] 9. Build the Keyed Provider Definition (blocked on spec 013)
  - [ ] 9.1 Write `src/transport/keyed/pubsub-keyed.ts` — blocked until `defineKeyed` exists _Requirements: 7.1, 7.2, 7.5, 7.9, 7.10_
  - [ ] 9.2 Write `src/transport-keyed.ts` entry point _Requirements: 7.7, 7.8_

- [ ] 10. Write entry points and manifest
  - [ ] 10.1 Write `src/transport.ts` — transport barrel with no typed-layer imports _Requirements: 7.7, 25.2_
  - [ ] 10.2 Write `src/index.ts` — typed layer barrel _Requirements: 25.1_
  - [ ] 10.3 Write `package.json` with exports map and `turbo.jsonc` with `tier:lib` _Requirements: 13.1, 13.2, 13.4, 13.5_
  - [ ] 10.4 Write `AGENTS.md` recording the word `drivers` and reason _Requirements: 13.6_
  - [ ] 10.5 Write `manifest.json` with `platform` archetype _Requirements: 13.3_

- [ ] 11. Checkpoint: ensure all transport tests pass (except keyed, blocked)

- [ ] 12. Build the typed layer's structural interfaces and errors
  - [ ] 12.1 Write `src/errors/typed-events.error.ts` and typed error classes _Requirements: 15.3, 15.4, 15.5, 16.3, 17.5, 19.4, 22.5, 22.8_
  - [ ] 12.2* Write `src/errors/__tests__/typed-errors.test.ts` _Requirements: 15.3, 15.4, 15.5, 16.3, 17.5, 19.4, 22.5, 22.8_

- [ ] 13. Build `defineEvent`
  - [ ] 13.1 Write `src/definition/event-definition.interface.ts`, `payload-of.type.ts`, `event-channel-name.ts` _Requirements: 15.1, 15.2, 24.1, 24.2, 16.5_
  - [ ] 13.2 Write `src/definition/assert-event-name.ts`, `assert-event-version.ts` _Requirements: 15.3, 15.4_
  - [ ] 13.3 Write `src/definition/define-event.ts` — curried, frozen, serializable _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5_
  - [ ] 13.4* Write `src/definition/__tests__/define-event.test.ts` and type tests _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 16.5, 24.1, 24.2_

- [ ] 14. Build `createEvents` (validated publication)
  - [ ] 14.1 Write `src/publishing/event-marker.ts`, `assert-payload.ts`, `events.interface.ts`, `create-events.ts` _Requirements: 16.1, 16.2, 16.3, 16.4, 21.1, 22.5_
  - [ ] 14.2* Write `src/publishing/__tests__/create-events.test.ts` _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5_

- [ ] 15. Build declared Event Handlers
  - [ ] 15.1 Write `src/handlers/event-delivery.interface.ts`, `event-handler-structure.interface.ts`, `event-handler-declaration.interface.ts`, `handler-tokens.ts` _Requirements: 17.1, 17.4, 24.3_
  - [ ] 15.2 Write `src/handlers/define-event-handler.ts` — DI verb, two providers, frozen structure _Requirements: 17.1_
  - [ ] 15.3 Write `src/handlers/collect-event-handlers.ts` and `start-event-handlers.ts` _Requirements: 17.2, 17.3, 17.4, 17.5, 17.6_
  - [ ] 15.4 Write `src/handlers/define-event-handler-host.ts` _Requirements: ADR-0037 Decision 5_
  - [ ] 15.5* Write handler tests _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 25.3_

- [ ] 16. Build Delivery Stages (retry, idempotency, tracing)
  - [ ] 16.1 Write `src/delivery/retry/` — `MAX_ATTEMPT_LIMIT`, `DelaySource`, `createRetryStage` _Requirements: 19.1, 19.2, 19.3, 19.4_
  - [ ] 16.2 Write `src/delivery/idempotency/` — `IdempotencyRecordStore`, `createIdempotencyStage` _Requirements: 20.1, 20.2, 20.3_
  - [ ] 16.3 Write `src/delivery/tracing/` — `TraceRecorder`, `DeliverySpan`, `createTracingStage` _Requirements: 21.1, 21.2, 21.3_
  - [ ] 16.4* Write stage tests _Requirements: 19.1, 19.2, 19.3, 19.4, 20.1, 20.2, 20.3, 21.1, 21.2, 21.3_

- [ ] 17. Build the Outbox
  - [ ] 17.1 Write `src/outbox/transaction-scope.interface.ts`, `staged-publication.interface.ts`, `outbox.interface.ts`, `create-outbox.ts` — per-scope WeakMap buffer _Requirements: 22.1, 22.2, 22.3, 22.4, 22.5, 22.6, 22.7, 22.8_
  - [ ] 17.2* Write `src/outbox/__tests__/create-outbox.test.ts` _Requirements: 22.1, 22.2, 22.3, 22.4, 22.5, 22.6, 22.7, 22.8_

- [ ] 18. Checkpoint: ensure all typed layer tests pass

- [ ] 19. Verify member conformance and surface
  - [ ] 19.1* Write `src/__tests__/conformance.test.ts` — task names, tier tag, archetype, catalog references _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5_
  - [ ] 19.2* Write `src/__tests__/surface.test.ts` — entry points, no binding at root _Requirements: 7.7, 7.8, 11.6, 25.1_
  - [ ] 19.3* Write `src/__tests__/boundary.test.ts` — transport imports nothing from typed layer, no Encore imports _Requirements: 11.7, 11.8, 24.4, 25.2_

- [ ] 20. Resolve `pnpm verify` diagnostics and final integration

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "2.1", "2.2", "2.3"] },
    { "id": 1, "tasks": ["3.1", "3.2", "3.3", "3.4", "3.5", "1.4", "3.6"] },
    { "id": 2, "tasks": ["4.1", "4.2", "4.3", "5.1", "5.2", "6.1", "6.2", "6.3", "7.1"] },
    { "id": 3, "tasks": ["4.4", "4.5", "4.6", "5.3", "6.4", "6.5", "6.6", "7.2", "7.3"] },
    { "id": 4, "tasks": ["8.1", "8.2", "8.3", "8.4", "9.1", "9.2"] },
    { "id": 5, "tasks": ["10.1", "10.2", "10.3", "10.4", "10.5"] },
    { "id": 6, "tasks": ["11"] },
    { "id": 7, "tasks": ["12.1", "12.2", "13.1", "13.2", "13.3"] },
    { "id": 8, "tasks": ["13.4", "14.1", "14.2", "15.1", "15.2", "15.3", "15.4"] },
    { "id": 9, "tasks": ["15.5", "16.1", "16.2", "16.3", "16.4", "17.1", "17.2"] },
    { "id": 10, "tasks": ["17.2", "18"] },
    { "id": 11, "tasks": ["19.1", "19.2", "19.3"] },
    { "id": 12, "tasks": ["20"] }
  ]
}
```

## Execution Log

| Task | Criteria | Command | Exit | Evidence |
| ---- | -------- | ------- | ---- | -------- |

`Evidence` is the commit sha on success. On a failure row it carries the one-line
diagnosis after `no commit — `, so a twice-failed task is distinguishable from one
nobody attempted — otherwise a resume replays the identical failure against a fresh
executor with no memory of the first.

## Notes

### Blocked task

Task 9.1 and 9.2 are blocked on spec 013 (`defineKeyed`, `contributeKeys`). The files
are written and ready for implementation once spec 013 lands. Criteria 7.1, 7.2, 7.5,
7.9, 7.10 cannot be verified until then. All other tasks build against `defineFactory`,
`defineValue`, and existing container verbs.

### One member, two layers

ADR-0055 consolidates the former `pubsub` into `events`. The transport entry (`./transport`)
is what Requirements 1–14 call the PubSub Package. The typed entry (`"."`) is the
Event Dispatch Capability. Criterion 25.2 requires one-way dependency: transport
imports nothing from typed layer.

### Defects this spec closes

The design establishes that defects 1–13 from the reference `pubsub` and E1–E6 from the
reference `events` are closed by construction: releasing one Subscription leaves others,
handler errors are reported not swallowed, Pattern subscriptions don't mutate publish,
Driver selection fails on unknown Key rather than silent in-process fallback, and the
Outbox is scoped per Transaction so rollback affects only that transaction.

### What is NOT in this plan

This plan contains coding tasks only. Out of scope:

- user acceptance testing, stakeholder demos
- deployment, release, environment provisioning
- broker Drivers (Redis, NATS, Kafka) — each needs its own spec when a consumer exists
- Encore topic/subscription emission — belongs to spec 012 compiler
- React hooks, Nest modules, decorator discovery — no consumer in this repository
- durable outbox — needs ORM member first (Assumption A2)

### Checkbox states

| Marker | Meaning                                               | Who sets it                                                   |
| ------ | ----------------------------------------------------- | ------------------------------------------------------------- |
| `[ ]`  | Not started                                           | initial state, written by `spec-tasks`                        |
| `[~]`  | Queued — selected for the current wave, not yet begun | the orchestrator (`spec-run`), before dispatching the wave    |
| `[-]`  | In progress                                           | the executing agent, on starting the task                     |
| `[x]`  | Completed                                             | the executing agent, after the task's own verification passes |

The file is the single source of truth for progress.

### Optional tasks

A `*` marks a task the plan can ship without: unit tests, property-based tests,
type-level tests. Optional tasks are still real work and carry a `_Requirements:_`
trailer. A top-level task is never optional.

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`. The union covers all criteria
in `requirements.md`. Criteria dependent on spec 013 are carried by task 9 and noted
as blocked.
