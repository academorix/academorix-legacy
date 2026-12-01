# @academorix/workflows

Durable workflows on Encore (BL 14.15, design: `cbc6fc6270:docs/plans/workflows.md`). A **library**, not a service:
each service keeps its runs in its own database and declares its Encore primitives literally.

```ts
const send = createStep("whatsapp", async (msg: Msg, ctx) => {
  const id = await whatsapp.send(msg);
  return new StepResponse(null, { id }); // output comes from completeStep(…)
}, undefined, { async: true, timeout: "10m" });

export const fallback = createWorkflow<Msg>("message-fallback")
  .step(send, ({ input }) => input)
  .step(sms, ({ input }) => input)
  .returns(() => null);

export const engine = createEngine({
  store: postgresStore(orm),
  workflows: [fallback],
  publish: (topic, payload, { eventId }) => topics[topic].publish({ ...payload, eventId }),
  poke: () => workflowTick.publish({}),
});

await engine.start(fallback, msg, { tenantID: auth.tenantID, actor: auth.userID }); // never from input
await engine.completeStep(stepKey(runId, "whatsapp"), { delivered: true });           // webhook
```

## Adopting it in a service

1. Paste `workflowTablesSql()` into the next `migrations/<n>_workflows.up.sql`; allow-list
   `WORKFLOW_GLOBAL_TABLES` (`workflow_queue`: ids and times only) in `migrations.test.ts`.
2. `events.ts`: a literal `<service>-workflow-tick` Topic (topic names are app-wide, so the
   service prefixes it; payload `{ version: 1, at }`, JSDoc `@internal-job`). Its Subscription
   (with the cron, in `jobs.ts`) calls `engine.tickUntilIdle()`; `poke` publishes to it.
3. `jobs.ts`: a literal `<service>-workflows` CronJob every minute → an internal endpoint that calls
   `engine.tickUntilIdle()` — retries, timers, async-step timeouts, crashed-worker leases and
   outbox leftovers. Add the cron to `services/platform/support/src/modules/ops_monitoring/functions/cron-catalogue.function.ts`.
4. The runs view: three literal endpoints (`GET /<service>/workflow-runs`, `GET …/:id`,
   `POST …/:id/cancel`) over `services/platform/service-kit/workflow-runs.ts` — tenant scope from `AuthData`
   (`workflows.view`, `workflows.manage` to cancel), `system=true` for platform operators only —
   then add the service to `WORKFLOW_SERVICES` in `@academorix/api` (the console's Settings →
   Background processes lists every service's stuck runs).

Adopters: `services/platform/notifications/src/modules/notifications/services/workflows.service.ts` (`message-fallback`, the reference) and
`services/platform/identity/tenancy/src/modules/tenancy/services/workflows.service.ts` (`provision-scope-node`).

## Branches, parallel steps, sub-workflows, hooks

- `.step(step, map, { when: ({ input }) => input.payNow })` is a pure predicate; when false the step
  is recorded `skipped` (output `null`) and the run moves on.
- `.parallel([a, b], (acc) => ({ a: …, b: … }))` queues the siblings at once, each with its own
  retries; the run moves on when all have settled. A sibling that fails for good compensates the
  run (its finished siblings included). Siblings settle under the run's row lock, one at a time.
- `.workflow("name", child, map)` runs `child` as one step (run id `<runId>:<name>`, same tenant and
  actor) and takes its result as the step's output. A failed child fails the step; compensating the
  step cancels an open child and reverts a finished one. Children register with their parent.
- `.hook("created", map, { validate })` is a named extension point: a no-op until another module
  calls `wf.hooks.created(invoke, compensate?)` at module load. Handlers run in registration order,
  each its own step (`created-1`, `created-2` …); registering after the first run throws.

## Starting inside your own transaction

`engine.startIn(em, wf, input, { tenantID, actor })` inserts the run in the transaction the caller
already holds (its own `withTenant`), so the run exists if and only if the caller's writes commit.
Call `engine.poke()` after the commit; the cron tick covers a missed poke. `engine.drive(runId)`
runs that one run's due work in the current request (a short run returns its result at once;
what it leaves — a timer, an async step, a retry — is the tick's).

## Guarantees

- A step's writes (`ctx.tx`), its step row, the next step's queue row and `ctx.emit()` events commit
  together. Events publish after commit, retried until sent (at-least-once; dedupe by `eventId`).
- Claims use `FOR UPDATE SKIP LOCKED` with a lease; a crashed worker's step is re-claimed when the
  lease expires, and its crash still counts as an attempt.
- Sync steps have no hard timeout (the code is not killed); `timeout` applies to async steps.
- Inputs, outputs, compensate inputs and events must be JSON and ≤ 64 KB.

## System runs (BL 14.19)

`engine.startSystem(wf, input)` stores `tenant_id NULL`; rows are visible only through
`withSystem` (the `systemRows` policy clause in `tenantTableSql`), never by turning RLS off. A
system step fans out with `ctx.startChild(child, input, tenantID)` — one idempotent child run per
tenant (`<runId>:<tenantID>`), each in its own `withTenant`.

## Tests

`@academorix/workflows/testing`: `memoryStore()`, `fakeClock()`, `drain(engine, mem, clock)`.

## Standalone outbox (BL 14.18)

A service that only needs "publish this event after the write commits" does not wrap the write in a
one-step workflow. `createOutbox({ getOrm, publish })` gives `emit(em, tenantId, topic, payload)`
(inside the write's own `withTenant`), `drain(tenantId)` / `drainSoon` (after commit) and
`drainAll(tenantIds)` (the service's one-minute CronJob). Rows live in `event_outbox` (RLS ENABLE +
FORCE; `outboxTableSql()` for a new service, `adoptLegacyOutboxSql()` to turn an old `outbox`
table in place). A drain publishes a tenant's rows in `seq` order under an advisory lock and stops
at the first failure, so order holds per tenant; delivery is at-least-once with a stable `eventId`.
