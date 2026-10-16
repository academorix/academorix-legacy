# 0026 — System rows: tenant-less workflow runs under RLS, operator-only, fanned out per tenant

- Status: Accepted
- Date: 2026-10-16
- Deciders: REMAINING-TASKS 14.19 (with 14.15)
- Refines: `docs/plans/workflows.md` §"Runs without a tenant", the RLS migration template
  (`packages/figentra/db/src/rls.ts`), spec 046 (Operator Flag, criterion 5.3)

## Context

The durable-workflow engine (14.15) keeps its runs in each service's own database, in tenant-owned tables with
RLS `ENABLE` + `FORCE`. Some workflows have no tenant: scheduled sweeps, retention purges, platform jobs. The plan
said they run as system runs (`tenant_id NULL`), readable only by platform operators, "through the dedicated
bypass policy clause the migration template already decides", never by switching RLS off — but the template had
only two policies: the tenant policy (`app.tenant_id`) and the migration bypass (`app.bypass_rls`, which "only a
migration sets"). A `NULL` row matched neither, so a system run could not even be written.

Options considered:

1. **Reuse the migration bypass** for system runs. Rejected: it admits every row of every tenant, and application
   code would have to set it — the template's one promise is that it never does.
2. **Keep system runs in a separate global table** (code-enforced, like settings' `platform_values`). Rejected: two
   run tables, two engines' worth of queries, and a global table has no database-level guard at all.
3. **A third, narrow policy** that admits exactly the `NULL` rows under a dedicated setting. Chosen.

## Decision

1. **Template.** `tenantTableSql({ table, systemRows: true })` adds `<table>_system_rows`:
   `USING / WITH CHECK (tenant_id IS NULL AND current_setting('app.system_rows', true) = 'on')`. Opt-in per table;
   such a table's `tenant_id` is nullable. Every other tenant-owned table keeps `NOT NULL` and no such policy.
   `RLS_STATE_SQL` reports `has_system_policy`, so a service's `migrations.test.ts` can assert which tables carry
   it.
2. **Context.** `withSystem(orm, em => …)` (`@academorix/db`) opens a transaction with the confined role, sets
   `app.system_rows = 'on'` transaction-locally and no tenant, and points the ORM tenant filter at
   `tenant_id IS NULL`. Inside it a session sees system rows and no academy's; a tenant session never sees a
   system row (`NULL = x` is not true); neither can write a row into the other's side (WITH CHECK). The migration
   bypass stays migration-only.
3. **Operator-only.** Requests reach system rows only through `withSystemForOperator(orm, auth, …)`
   (`services/lib/system-access.ts`): the Operator Flag, outside any Impersonation Session, with a second factor
   on this sign-in (criterion 5.3). Any member — owner and admin included — gets `not_found` (a system run does not
   exist to them); an operator without the factor gets `permission_denied` with the factor message. Platform code
   with no request (a `CronJob` handler, the engine's tick) calls `withSystem` directly.
4. **Per-tenant child runs.** A system run never reads tenant data itself. A step that needs it calls
   `fanOutPerTenant(orm, tenantIds, fn)`: one `withTenant` transaction per distinct tenant (RLS, tenant filter,
   confined role — exactly as a request for that tenant), ids validated before anything runs, one tenant's
   failure rolled back alone, outcomes returned in input order. The engine inserts each child run inside that
   transaction (`tenant_id` = the tenant, `parent_run_id` = the system run, a deterministic child `runId` so a
   resumed fan-out never duplicates). The tenant list comes from the service's own records or the tenancy
   registry — never from a request.

## Consequences

- The engine (14.15) creates `workflow_runs`, `workflow_steps` and `workflow_outbox` with nullable `tenant_id` and
  `systemRows: true`, uses `withSystem` for system runs and `fanOutPerTenant` for child runs, and puts every
  operator endpoint on `withSystemForOperator`. Its isolation test adds: a system run is invisible to every tenant
  and to a member of any role; an operator without a second factor is refused.
- Code review rule: `withSystem` appears only in cron / tick handlers and behind `withSystemForOperator`; never in a
  handler that takes a tenant request.
- `services/lib/system-access.test.ts` proves the policy on a temporary table built with the real template, the
  settings `withSystem` / `fanOutPerTenant` set, and the operator check.
