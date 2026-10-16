# 0013 — Tenant erasure: a closing grace period, per-service handlers, erasable append-only tables

- Status: Accepted
- Date: 2026-10-16
- Deciders: the owner (policy, 2026-10-15); implementation by Claude (REMAINING-TASKS 2.6)
- Policy: [docs/policies/tenant-erasure.md](../policies/tenant-erasure.md)

## Context

Account deletion, the DSAR export and per-service retention purges existed, but nothing removed
a whole academy. The owner approved a policy on 2026-10-15: the owner (fresh second factor +
typed name) or a platform operator (reason, audited) closes the academy; a 30-day read-only,
cancellable grace period; then hard deletion of operational and personal data, anonymised
financial records kept for the statutory period, sealed safeguarding cases, the audit log until
its retention; retention periods as academy settings with platform floors; Figentra ID persons
survive; backups roll off.

Each Encore service owns its database, so no one service can delete another's rows. Several
tables are append-only by trigger (consents, signatures, the ledger, the audit log …) and refuse
any DELETE, by design.

## Decision

1. **Tenancy owns the lifecycle.** `tenants.status` gains `closing → erasing → erased`.
   `POST /tenancy/close` (owner) and the internal operator endpoints (called by
   `support/erasure.ts`, which checks the roster and audits) start `closing`; `planState` makes a
   closing academy read-only with its own refusal (`tenant_status: closing`) and an erasing one
   unreachable (the authHandler drops the tenant). An hourly sweep starts erasure after 30 days,
   snapshots the four `privacy.retention.*` settings (clamped to the floors), re-sends to silent
   services daily, sends `purge` when a kept-until date passes, and anonymises the registry row
   once every service reported (`tenant_erasure_steps`, global: ids, counts, table names, dates).
2. **One versioned event, one handler per service.** `tenancy.tenant-erasure-requested` v1 with
   `kind: requested | cancelled | due | purge`. Every service with a database mounts
   `tenantErasureHandler(plan, …)` from `services/lib/tenant-erasure.ts` in its own
   `tenant-erasure.ts`. The handler asks `tenancy.erasureClearance` before deleting anything, runs
   inside `withTenant` (RLS stays FORCE) with an explicit `tenant_id` predicate too, deletes every
   tenant-owned table except the plan's `keep` list (children before parents), forgets
   `known_tenants`, and reports. Plans add `prepare` (anonymise / seal), `keptUntil` and `purge`
   only where the policy keeps something: commerce, finance, files, tenancy (business entities),
   safety (sealed cases), messaging (messages under retention), audit.
3. **Erasable append-only tables.** `erasableAppendOnlySql` (@academorix/db) replaces an
   append-only trigger function so it still refuses UPDATE / DELETE / TRUNCATE, except a DELETE —
   or, for the ledger, an UPDATE of named anonymisable columns only — of a row whose tenant equals
   the transaction-local `app.erasing_tenant`. Only the erasure library sets that setting, and only
   after the clearance check. The audit log additionally refuses deletion before an event's own
   `retainUntil`.
4. **Fresh second factor = step-up on the session.** `POST /identity/me/step-up` verifies a TOTP
   code through Better Auth for the signed-in session (identity rate-limits: 5 per 15 minutes)
   and stamps `session.stepUpAt`; `stepUpFresh` answers whether it is under 10 minutes old.

## Consequences

- An academy can be closed and erased end to end without an engineer; operators see each
  service's report (and any table that refused) in the Operator Console.
- A new service with a database must add a `tenant-erasure.ts` and its name to
  `ERASURE_SERVICES`, or erasure never finishes (the academy stays `erasing`, visibly).
- A new append-only table that holds tenant data needs an `erasableAppendOnlySql` migration, or
  its service reports it as blocked.
- Step-up needs TOTP; an owner with only a passkey must add an authenticator app first.
- Backups are not rewritten; they roll off.

## Revival trigger

A regulator or customer contract that requires a different statutory period per country, or
erasure of backups on demand.
