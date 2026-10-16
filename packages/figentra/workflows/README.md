# @academorix/workflows

Durable workflows for Encore services (backlog 14.15, [ADR 0026](../../../docs/adr/0026-durable-workflows.md),
design brief [`docs/plans/workflows.md`](../../../docs/plans/workflows.md)): steps persisted in the
service's own Postgres, retries with backoff, durable timers, async steps completed by a webhook or a
person, compensation in reverse order, a sweeper for lost workers and a transactional outbox (events are
published only after the transaction that made them true commits).

A library, not a service: each hosting service keeps its runs in its own `SQLDatabase` and declares its
Encore primitives literally (Encore's parser needs literals). The package never imports Encore.

## Use it in a service

1. Copy `workflowMigrationSql()` into the service's next numbered migration (`N_workflows.up.sql`) and
   assert it in a test with `assertWorkflowMigration` (`@academorix/workflows/testing`). Add
   `workflow_tenants` to the service's list of global-by-design tables in `migrations.test.ts`.
2. Define steps and workflows, then the engine, in the service's `workflows.ts`:

   ```ts
   const reserve = createStep("reserve", async (i: { sessionId: string }, ctx) => {
     const hold = await holdSeat(ctx.tx, i.sessionId);           // ctx.tx: this step's transaction
     await ctx.emit("seat-held", { holdId: hold.id });            // published after commit
     return new StepResponse({ holdId: hold.id }, { holdId: hold.id });
   }, async ({ holdId }, ctx) => releaseSeat(ctx.tx, holdId), { maxRetries: 3, retryInterval: "30s" });

   const awaitPayment = createAsyncStep<{ paidAt: string }>()("await-payment", (i: { invoiceId: string }) => i);

   export const enrol = defineWorkflow<{ sessionId: string; invoiceId: string }>("enrol", { title: "Enrolment" })
     .step(reserve, ({ input }) => ({ sessionId: input.sessionId }))
     .sleep("cooling-off", "10m")
     .when(({ input }) => input.invoiceId !== "", (b) => b.step(awaitPayment, ({ input }) => input))
     .returns((acc) => ({ holdId: acc.reserve.holdId }));

   export const engine = createWorkflowEngine({ service: "x", orm: getOrm, workflows: [enrol], publish });
   ```

3. Declare a one-minute `CronJob` calling `engine.tick()` and the four console endpoints
   (`services/lib/workflows.ts` holds their bodies; copy `services/platform/notifications/workflow-api.ts`).
4. Start runs with the tenant and actor from the session (`engine.start(wf, { tenantId, actor, input, key })`),
   or inside the caller's transaction (`{ em }`) followed by `engine.kick(tenantId, [runId])` after commit.
   Complete async steps with `engine.completeStep(tenantId, ref, output)` / `failStep(…)`.

## Public surface

| Export | What |
| --- | --- |
| `createStep`, `createAsyncStep`, `StepResponse` (`skip`, `completed`, `permanentFailure`), `PermanentFailure` | steps |
| `defineWorkflow` / `createWorkflow`, `WorkflowBuilder` | the typed builder: `.step`, `.sleep`, `.when`, `.returns`, `.build` |
| `createWorkflowEngine`, `WorkflowEngine` | `start`, `drive`, `kick`, `tick`, `sweep`, `purge`, `flush`, `stage`, `completeStep`, `failStep`, `retry`, `cancel`, `listRuns`, `getRun`, `findOpenRuns` |
| `WorkflowNotFoundError`, `WorkflowStateError`, `PayloadError` | errors a service maps to `not_found` / `failed_precondition` |
| `stageEvent`, `publishPending` | the outbox, for a transaction outside a workflow |
| `workflowMigrationSql`, `WORKFLOW_TABLES`, `WORKFLOW_GLOBAL_TABLES` | the migration template |
| contracts | `RunState`, `StepState`, `StepOptions`, `WorkflowRunSummary`, `WorkflowRunDetail`, `WORKFLOW_DEFAULTS`, … |
| `@academorix/workflows/testing` | `fakeClock`, `recordingPublisher`, `runWorkflowToEnd`, `assertCompensated`, `assertStepAttempts`, `assertStepState`, `assertPureMappers`, `assertWorkflowMigration` |

## Rules

- Inputs, outputs, compensate inputs and event payloads are JSON (money already integer minor units),
  at most 64 KB each — store a file ref for anything larger.
- Mapping functions, conditions and timer durations are pure and synchronous: they re-run whenever the
  accumulator is rebuilt.
- Workflow and step names are stored on runs: keep them stable across deploys.
- Run keys and workflow inputs are ids, dates and enums — never a name, a phone number, an address or
  special-category data. `facts` (the console summary) follows the same rule.

## Test

```bash
pnpm --filter @academorix/workflows test     # pure: builder, backoff, migration template, helpers
```

The engine's database behaviour is tested inside a hosting service with `encore test`
(`services/platform/notifications/workflows-engine.test.ts`).
