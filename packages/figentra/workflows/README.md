# @academorix/workflows

Durable workflows on Encore (BL 14.15, design: `docs/plans/workflows.md`). A **library**, not a service:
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
2. `events.ts`: a literal `workflow-tick` Topic; its Subscription calls `engine.tick()`.
3. `jobs.ts`: a literal CronJob every minute → an internal endpoint that calls `engine.tick()` —
   retries, timers, async-step timeouts, crashed-worker leases and outbox leftovers.
4. Operator / `workflows.view` endpoints call `engine.listRuns(scope, { states, updatedBefore })`,
   `getRun`, `cancel`. A tenant scope comes from `AuthData`; `"system"` only for platform operators.

## Branches

`.step(step, map, { when: ({ input }) => input.payNow })` is a pure predicate; when false the step is
recorded `skipped` (output `null`) and the run moves on. Hooks, `.parallel` and sub-workflows are still open.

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
