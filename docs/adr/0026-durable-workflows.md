# 0026 — Durable workflows: a library engine on each service's own Postgres, with a transactional outbox

- Status: Accepted (what a voided / unpaid registration invoice should undo is an academy policy, not
  decided: REMAINING-TASKS 14.15 → Remaining)
- Date: 2026-10-16
- Deciders: REMAINING-TASKS 14.15 (with 13.2 messaging fallback as the first workflow)
- Design brief: [`docs/plans/workflows.md`](../plans/workflows.md) (Medusa v2 `workflows-sdk` studied)
- Refines: the service-boundary rule (`services/README.md`), the hand-rolled outboxes (`commerce/outbox.ts`,
  `verification/outbox.ts` …, consolidated later by 14.18), `AGENTS.md` PII table

## Context

Encore gives APIs, pub/sub, cron and Postgres, but no way to run a multi-step process that survives a crash,
retries one step, waits for an outside signal or undoes earlier steps when a later one fails. Services
hand-rolled it, and that is where the bugs were: events published inside (or before) the transaction that
made them true, a sweeper that activated a stuck scope node without ever announcing it, a WhatsApp message
that never got a receipt and so never fell back to SMS.

## Decision

1. **A library, not a service.** `packages/figentra/workflows` (`@academorix/workflows`) holds
   `createStep` / `createAsyncStep` / `StepResponse`, the typed builder `defineWorkflow()` (no Proxy DSL:
   `.step`, `.sleep`, `.when`, `.returns`), the Postgres engine and the outbox. Each hosting service keeps
   its runs in **its own** `SQLDatabase` and declares its Encore primitives literally (a one-minute
   `CronJob` → `engine.tick()`, four console endpoints whose bodies are `services/lib/workflows.ts`).
2. **Tables** (the service's migration is `workflowMigrationSql()` verbatim, checked by its test):
   `workflow_runs`, `workflow_steps` (one row per step reached — not a JSON checkpoint rewritten each time)
   and `workflow_outbox`, tenant-owned with RLS ENABLE + FORCE; `workflow_tenants` is global by design
   (tenant ids only, for the cron). Tenant and actor come from the starting session, never from input.
3. **One attempt = claim + work.** The claim is `SELECT … FOR UPDATE OF s, r SKIP LOCKED` → `running`
   with a lease (two instances never run the same attempt). The work transaction re-checks the claim,
   rebuilds the accumulator from stored outputs, runs the step in a SAVEPOINT — its writes and its
   `ctx.emit()` events — and records the outcome and the next step in the same commit. A failed attempt
   rolls back only the savepoint, so its error and retry time are always recorded.
4. **Transactional outbox.** Events are published only after the step (or any transaction calling
   `engine.stage`) commits, in order per tenant, at least once; a failed publish stops the batch so a later
   event never overtakes it, and the cron retries.
5. **Retries, timers, async steps, compensation.** Exponential (or fixed) backoff up to `maxRetries`, capped;
   step `timeout` is a deadline that fails the step (it does not kill running code). `.sleep(name, "10m")`
   is a row that wakes at `due_at` — no worker is held. An async step waits for `completeStep` /
   `failStep` (by key `workflow:wfr_…:step` or by run key); a completion that arrives before the step
   started waiting is kept and applied (`early`). A permanent failure compensates the finished steps in
   reverse order (an async step whose invoke ran counts as finished), each compensation retried;
   one that keeps failing leaves the run `failed` for a person. Cancel compensates and ends `cancelled`.
6. **Sweeper.** A step whose lease expired and whose row is no longer locked lost its worker: idempotent
   steps run again (without using a retry, capped at 10 recoveries), `idempotent: false` steps (a send, a
   charge) fail and compensate.
7. **Idempotent start.** A caller-supplied key (`provision:scp_…`) inserts with `ON CONFLICT DO NOTHING`;
   a duplicate start returns the first run. A start may join the caller's transaction (`em`), so the run
   exists exactly when the caller's write commits, then `engine.kick` drives it after the commit.
8. **The console view.** Settings → Background processes (`/settings/workflows`, `workflows.view`) lists
   runs per hosting service with a "Needs attention" view (failed, a step overdue 15 min, a lost worker),
   a run's step timeline, and retry / cancel (`workflows.manage`, audited as `workflow_run.retried` /
   `.cancelled`). The wire carries ids, step names, states, counts, times and each workflow's redacted
   `facts` — never a step's input or output. Finished runs are deleted after 30 days (failed: 90).

First adopters (this decision): `notifications.whatsapp-delivery` (a transactional WhatsApp the provider
accepted waits 10 minutes for its receipt; failed or no receipt → SMS → email on the same delivery),
`tenancy.provision-scope-node` (announce → activate → announce through the outbox; replaces the
`tenancy-reconcile-provisioning` sweeper, which now only adopts legacy nodes), `commerce.registration-billing`
(membership + first invoice → `invoice-issued-for-registration` through the outbox → wait for payment).

## Consequences

- No new infrastructure: Postgres and Encore cron only. Throughput is bounded by one tick per minute per
  service plus the inline drive after each start / completion; enough for academy-scale volumes.
- Workflow and step names are stored on every run: renaming one strands its open runs (they fail with
  "not defined"), so names are stable across deploys.
- Mappers and conditions are re-run whenever the accumulator is rebuilt, so they must be pure
  (`assertPureMappers` in `@academorix/workflows/testing`).
- Not in v1: parallel branches, hooks, sub-workflows, scheduled workflows, system (no-tenant) runs (14.19),
  outbox consolidation (14.18), an Operator Console cross-tenant view (operators use support access).
- A WhatsApp with no receipt for 10 minutes is also sent by SMS: in an environment whose Meta webhook is not
  configured every transactional WhatsApp falls back. That is the intended trade-off (13.2).
