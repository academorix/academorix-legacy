# Durable workflows — design brief (2026-10-14, post-launch)

Status: library built (`packages/figentra/workflows`: builder with `.when`, `.parallel`, `.workflow` sub-workflows and hooks, timers, async steps, compensation, outbox, system runs, `startIn`); adopters and the console runs view are tracked in 14.15. Backlog 14.15 — **P1, first post-launch track** (13.2 messaging fallback is its first
workflow; no interim hand-rolled fallback). Not for launch week. Reference studied: Medusa v2 `workflows-sdk` +
`orchestration` + `workflow-engine-{inmemory,redis}` + `locking-postgres` (archive at
`~/Downloads/2026/archive/medusa-develop/packages/`).

## Problem

Encore gives us APIs, pub/sub, cron and Postgres, but no way to run a multi-step process that survives a crash,
retries one step, waits for an outside signal, or undoes earlier steps when a later one fails. Every service
hand-rolls it, and that is where this week's bugs were ("publish inside the transaction", notices sent before
commit). Hand-rolled today: scope-node provisioning + sweeper, enrolment → invoice → payment, Stripe webhook
follow-ups, onboarding runs. Coming: messaging fallback (13.2), journeys (12.14), OCR review (12.13).

## Package

`packages/figentra/workflows` (generic family; no product literals — workflows are defined in the services). A
library, **not** a service: each service keeps its runs in **its own** `SQLDatabase` (service-boundary rule), and
declares the Encore primitives literally in its own `jobs.ts` / `events.ts` (Encore's parser needs literals; the
library only supplies the handlers).

## Public API

### Steps

```ts
export const reserveSeat = createStep(
  "reserve-seat",
  async (input: { sessionId: Id; athleteId: Id }, { db, tx, attempt }) => {
    const hold = await seats.hold(tx, input);
    return new StepResponse({ holdId: hold.id }, /* compensateInput */ { holdId: hold.id });
  },
  async ({ holdId }, { tx }) => seats.release(tx, holdId), // compensation
  { maxRetries: 3, retryInterval: "30s", timeout: "2m" },
);
```

- `StepResponse(output, compensateInput = output)` — the two are separate (copy Medusa): compensation gets only
  what it needs, not the whole output.
- `StepResponse.permanentFailure(reason)` — no retries, start compensation. `StepResponse.skip()` — mark skipped.
- Step options: `maxRetries`, `retryInterval` (backoff: fixed | exponential), `timeout` (a deadline that marks the
  run failed and compensates; it does not kill running code — same as Medusa, stated plainly), `noCompensation`,
  `continueOnPermanentFailure`.
- **Async steps** (`async: true`): the step stays `waiting` until `completeStep(key, output)` /
  `failStep(key, reason)` is called — by a webhook (Stripe `payment_intent.succeeded`), a pub/sub subscriber or a
  person (an approval). The key is `workflow:runId:step` (Medusa's idempotency-key shape).
- **Context** given to a step: `tx` (the step's transaction, already inside `withTenant` for the run's tenant),
  `db`, `run` (id, workflow, tenantId, actor), `attempt`, `emit()` (outbox), and the typed `deps` the workflow was
  defined with. No DI container, no `container.resolve` (Medusa's coupling we drop).

### Workflows — a typed builder, no Proxy DSL

Medusa's composer runs once at load and turns property access into hidden `transform`s through Proxies (no
`await`, `if` or loops allowed inside). We keep the **graph** (it gives ordering, parallelism, hooks, a picture of
the run) but drop the magic: an explicit builder whose mapping functions are plain, typed, pure functions.

```ts
export const enrolAthlete = createWorkflow("enrol-athlete", { input: EnrolInput })
  .step(reserveSeat, ({ input }) => ({ sessionId: input.sessionId, athleteId: input.athleteId }))
  .step(createInvoice, ({ input, reserveSeat }) => ({ athleteId: input.athleteId, holdId: reserveSeat.holdId }))
  .when(({ input }) => input.payNow)
    .step(collectPayment, ({ createInvoice }) => ({ invoiceId: createInvoice.id }))   // async: Stripe webhook
  .end()
  .parallel([sendConfirmation, notifyCoach], ({ input, createInvoice }) => ({ ... }))
  .hook("enrolmentCreated", ({ input, createInvoice }) => ({ athleteId: input.athleteId, invoiceId: createInvoice.id }))
  .returns(({ createInvoice }) => ({ invoiceId: createInvoice.id }));
```

- Each `.step()` result is added to the typed accumulator under the step's name — no `transform` calls.
- `.when(pred) … .end()` for branches, `.parallel([...])` for siblings, `.workflow(child, map)` for a sub-workflow
  run as one step (its compensation cancels the child — copy Medusa's `runAsStep`).
- Mapping functions must be pure and synchronous (enforced by a lint rule + a test that runs each mapper twice).
- Step names unique per workflow (validated at definition).

### Hooks (extension points)

A workflow exposes named hooks; another module registers handlers without editing the workflow:

```ts
enrolAthlete.hooks.enrolmentCreated(
  async ({ athleteId }, ctx) => new StepResponse(await crm.markConverted(ctx.tx, athleteId)),
  async (out, ctx) => crm.unmarkConverted(ctx.tx, out),        // optional compensation
);
```

- A hook is a named step that is a no-op until a handler is registered (Medusa's design).
- Unlike Medusa (one handler), allow **several handlers, run in registration order**, each its own step with its
  own compensation; an optional `resultValidator` (zod) for hooks whose result the workflow uses.
- Hooks may only be registered at module load (an error after the first run starts) — no runtime mutation.

### Running

```ts
const { result, runId } = await enrolAthlete.run({ input, runId?: "enrol:ath_…:ses_…", throwOnError: true });
await enrolAthlete.completeStep(key, output);  await enrolAthlete.failStep(key, reason);
await enrolAthlete.retryStep(runId, step);     await enrolAthlete.cancel(runId);   // runs compensation
```

- **Tenant and actor come from `currentAuth()`** at `run()` and are stored on the run; every step executes inside
  `withTenant` for that tenant with that actor (audit). Never from input (tenancy rule).
- **Idempotent start**: a caller-supplied `runId` is inserted with `ON CONFLICT DO NOTHING`; a duplicate start
  returns the existing run (and its result if finished). Generated ids are UUIDv7 with a `wfr_` public prefix.

## Engine (Postgres, Encore-native)

Tables (per service, created by a migration the library ships as a template; tenant-owned → `tenant_id`, RLS
ENABLE + FORCE):

| Table | Holds |
| --- | --- |
| `workflow_runs` | id, workflow, tenant_id, actor, state (`pending/running/waiting/compensating/done/failed/reverted/cancelled`), input, result, error, `version` (optimistic lock), timestamps, `retain_until` |
| `workflow_steps` | run_id, step, state, attempt, output, compensate_input, error, `due_at`, timestamps — one row per step (not Medusa's one big JSON checkpoint rewritten on every step) |
| `workflow_outbox` | run_id, topic, payload, `published_at` — events emitted by steps |

Execution:

1. `run()` inserts the run and the first steps as due, commits, then pokes the service's `workflow-tick` topic.
2. **Claim**: `SELECT … FROM workflow_steps WHERE state='due' AND due_at <= now() FOR UPDATE SKIP LOCKED LIMIT n` —
   several instances never run the same step twice (replaces Medusa's 2-second Redis lock).
3. Each step runs **in one transaction with its own state change**: the step's writes, its `workflow_steps` row
   and any `emit()` rows in `workflow_outbox` commit together or not at all.
4. After commit: mark the next steps due; publish outbox rows to Encore pub/sub; mark them published. A failed
   publish is retried by the tick (at-least-once; subscribers dedupe by event id).
5. Failure: retry with backoff (`due_at` in the future) until `maxRetries`, then compensate completed steps in
   reverse order, each compensation itself retried.
6. **Triggers**: the `workflow-tick` pub/sub topic for "now" work, and an Encore `CronJob` every minute per service
   for due retries, timers, timeouts and outbox leftovers.
7. **Sweeper** (Medusa has none for synchronous steps): a step `running` past its timeout + grace with no heartbeat
   is put back to `due` (if `idempotent`) or failed → compensate. This is what makes it durable across crashes.
8. **Scheduled workflows**: `createWorkflow(…, { schedule: "0 6 * * *" })` → the service's literal `CronJob` calls
   `startScheduled(name)`; concurrency `forbid` by default (skip if a run of that workflow is still open).
9. **Serialization**: inputs, outputs and compensate inputs must be JSON-serializable (checked at write; money is
   integer minor units already). A size cap per step output (e.g. 64 KB) — store large things as a file ref.

## Existing outboxes (consolidate, don't run beside)

About 15 service files already hand-roll an outbox (e.g. `GoalOutbox` in `services/coaching/development`). The
engine's `workflow_outbox` + `emit()` replaces them service by service; a service is migrated when its own outbox
table and publisher are deleted. Inventory them in step 1 of delivery.

## Runs without a tenant

Scheduled and platform workflows (cron sweeps, retention purges) have no tenant. They run as **system runs**:
`tenant_id NULL`, readable only by platform operators, through the dedicated bypass policy clause the migration
template already decides (tenancy rule), never by switching RLS off. A system run that touches tenant data fans
out one child run per tenant (each in its own `withTenant`).

## Primitives before and after compose

Until encore-compose ships, a service hand-declares the workflow tick topic (`events.ts`) and cron (`jobs.ts`)
with literal values. After, `encore.workflows: true` in its `figentra.yaml` generates both.

## Observability

- Lifecycle events (`run.started`, `step.succeeded`, `step.failed`, `run.compensated`, …) to subscribers and to
  Encore tracing (one span per step, linked to the run).
- Console (platform operators + a `workflows.view` permission per academy): list runs by workflow/state, a run's
  step timeline, retry a step, cancel a run. Special-category inputs are masked as in the audit log.
- Retention: finished runs deleted after `retain_until` (default 30 days; failed runs 90) by the cron.

## Testing helpers

- `runWorkflowToEnd(wf, input)` — drives the engine in-process until no step is due (Medusa's
  `waitWorkflowExecutions`), with a fake clock to jump over retry intervals and timers.
- `completeAsyncStep(key, output)` for async steps; works with provider fakes (14.16) for webhooks.
- `assertCompensated(runId, [steps])`, `assertStepAttempts(runId, step, n)`.
- Crash test: kill between commit and next step → the tick/sweeper finishes the run exactly once.
  **Built** on the Postgres store (`services/platform/tenancy/workflows.test.ts`: a dead request,
  dead workers after each claim, events lost before publish, a replayed start).
- Isolation test: tenant B can't list, read, retry or cancel tenant A's runs. **Built** for both
  adopters (`isolation.test.ts` in notifications and tenancy: runs view, B's own database
  context, system rows, unwrapped queries).

## What we copy, change, skip (from Medusa)

- **Copy**: `createStep` / `StepResponse` (`permanentFailure`, `skip`), separate compensate input, depth-ordered
  invoke + reverse compensation, async-step completion by key, hooks as named no-op steps, sub-workflow as a step,
  events released only when the step commits, `forbid` concurrency for cron, the run-row model.
- **Change**: Postgres claim with `SKIP LOCKED` instead of Redis/BullMQ; per-step rows instead of one JSON
  checkpoint; explicit typed deps instead of an Awilix container; a sweeper for crashed steps; a builder instead of
  the Proxy composer; tenant + actor on every run; several handlers per hook.
- **Skip**: Redis, BullMQ, worker modes, the Proxy/`transform` DSL, the `_v` checkpoint-merge machinery, global
  composer state, admin server-sent events (the console polls).

## First adopters (in order)

1. Messaging fallback (13.2): WhatsApp → wait 10 min for `delivered` (async step) → SMS → email.
   **Built** (`services/platform/notifications/workflows.ts`, `message-fallback`).
2. Scope-node provisioning: replaces the hand-written `provisioning` state + sweeper. **Built**
   (`services/platform/tenancy/workflows.ts`, `provision-scope-node`; the reconcile cron is gone).
3. Enrolment → invoice → payment (async step on the Stripe webhook), with compensation on payment failure.
   Open: needs the owner's call on what a failed or voided first payment undoes (the membership?
   the placement?) and how long the payment step waits before dunning owns it.
4. Journeys (12.14) and onboarding runs on top.

The console's Settings → Background processes (`/settings/workflows`) lists stuck runs (failed,
or running / compensating and not moved for 15 minutes) from every adopting service, with the
step timeline and cancel (`workflows.view` / `workflows.manage`; system runs for operators).

## Delivery

Open work: `REMAINING-TASKS.md` rows 14.15 (engine, adopter 1 = messaging fallback as the reference, console runs view,
adopters 2–3), 14.19 (system runs), 14.18 (outbox consolidation); the upstream offer to Encore is 14.14.

## Open questions

- One engine per service (current plan, keeps the boundary) vs a shared `platform/workflows` service holding all
  runs (simpler console, but every service would call it to run its own steps). Recommendation: per service.
- Do we need parallel async steps in v1? (Medusa's `_v` merge exists for that; per-step rows avoid most of it.)
