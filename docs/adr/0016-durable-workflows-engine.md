# 0016 — Durable workflows: a Postgres-backed library per service, not a service

- Status: Proposed (accept with row 14.15); accepted as built (ADR 0054)
- See: accepted as built by ADR 0054, 2026-11-16
- Date: 2026-10-17
- Deciders: owner (to accept); drafted by Claude
- Design brief: [`docs/plans/workflows.md`](../plans/workflows.md) · rows 14.15, 14.18, 14.19, 14.20 · upstream offer 14.14

## Context

Encore gives us APIs, pub/sub, cron and Postgres but no way to run a multi-step process that survives a crash,
retries one step, waits for an outside signal (a webhook, a timer) or undoes earlier steps when a later one fails.
Each service hand-rolls it — scope-node provisioning + sweeper, enrolment → invoice → payment, Stripe webhook
follow-ups, onboarding runs, about 15 private outboxes (e.g. `GoalOutbox`) — and that glue is where the
"publish inside the transaction" and "notice sent before commit" bugs came from. Messaging fallback (13.2) and
journeys (12.14) need timers and async steps that nothing provides today.

## Decision

1. **A library, `packages/figentra/workflows`** (generic family, no product literals), modelled on Medusa v2's
   `workflows-sdk`: `createStep()` / `StepResponse` with a separate compensate input, a typed workflow builder (no
   Proxy DSL), named hooks, async steps completed by key, sub-workflows as steps.
2. **Runs live in each service's own `SQLDatabase`** (`workflow_runs`, `workflow_steps`, `workflow_outbox`, from a
   migration template the library ships). No shared `platform/workflows` service — the service-boundary rule
   holds and no service calls another to run its own steps.
3. **Postgres is the engine.** Steps are claimed with `FOR UPDATE SKIP LOCKED`; each step's writes, its step row
   and its `emit()` outbox rows commit in one transaction; events are published only after commit
   (at-least-once, subscribers dedupe by event id). Retries with backoff, then reverse-order compensation.
   No Redis, BullMQ or worker modes.
4. **Triggers are literal Encore primitives** in the service: a `workflow-tick` topic in `events.ts` and a
   one-minute `CronJob` in `jobs.ts` for retries, timers, timeouts, outbox leftovers and the **sweeper** that
   recovers steps from crashed instances. After encore-compose ships, `encore.workflows: true` generates both.
5. **Two-layer tenancy on every run.** Tenant and actor come from `currentAuth()` at `run()` and every step runs
   in `withTenant`; the tables are tenant-owned with RLS ENABLE + FORCE. Runs with no tenant are **system runs**
   (`tenant_id NULL`, operator-only, via the migration template's bypass clause, row 14.19) that fan out one child
   run per tenant.
6. **Idempotent start**: a caller-supplied `runId` (`wfr_` prefix) inserts with `ON CONFLICT DO NOTHING`.
7. **The engine's outbox replaces the hand-rolled ones**, service by service (14.18) — never both side by side.
8. Event payloads carry `version`; a v2 topic declares its v1 predecessor and dual-publishes until consumers move
   (14.20).

## Consequences

- One tested mechanism for retries, timers, compensation and post-commit publishing; the per-service outboxes are
  deleted as services move.
- Each service gets three more tables and a cron; a console runs view (operators + `workflows.view`) and a
  retention purge (30 days, failed 90) come with the engine.
- Inputs and outputs must be JSON-serialisable with a per-step size cap; large payloads are file refs.
- Test helpers (`runWorkflowToEnd` with a fake clock, `completeAsyncStep`, `assertCompensated`) plus a crash test
  and an isolation test ship with the library.
- First adopters, in order: messaging fallback (13.2), scope-node provisioning, enrolment → invoice → payment.

## Rejected

- A shared `platform/workflows` service holding every run (breaks the service boundary; every step becomes a
  cross-service call).
- Temporal / Inngest / Trigger.dev as a separate runtime (a second deployable and a second source of truth for
  run state beside each service's Postgres).
- Medusa's Redis lock, one-JSON-checkpoint run model and global composer state.

## Revival trigger

Revisit a shared engine if the console runs view needs cross-service queries the per-service model can't answer,
or if Encore ships durable workflows natively (14.14) — then adopt theirs behind the same `createStep` API.
