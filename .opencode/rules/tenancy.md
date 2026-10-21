# Tenancy and scope — two layers, always

Source: owner rule `~/.claude/rules/tenancy.md` (architecture plan §4, §6A), AGENTS.md rule 10,
ADR [0014](../../docs/adr/0014-domain-map-and-tenant-hosts.md). Those win if this copy drifts.

1. **Application layer.** Every query on a tenant-owned table runs inside the service's tenant/scope
   helper (`withTenant` / `withScope` pattern) which sets `app.tenant_id` from `AuthData` in a
   transaction. Never a bare query in a handler.
2. **Database layer.** Every tenant-owned table has `tenant_id uuid NOT NULL`, RLS **`ENABLE` and
   `FORCE`**, and a policy on `current_setting('app.tenant_id', true)`. A forgotten filter returns zero
   rows, never another tenant's data.

- Tenant, scope and actor come **only** from `getAuthData()` — never body, query or a client header.
  A tenant id sent by the client is a *hint* checked against memberships; anything else answers
  `not_found` (no existence leak). `X-Tenant-Hint` from the academy host is accepted only for a tenant
  the caller belongs to (ADR 0014). The active scope is a view filter honoured only inside the
  caller's grants (`resolveActiveScope`).
- Scope tree: `scope_id` + denormalised `scope_path ltree` with GiST. Scope predicate is the
  OR-expansion `(scope_path <@ $1 OR scope_path <@ $2 …)` — `<@ ANY($paths)` seq-scans. Empty grants ⇒ `false`.
- No fixed `organization_id` / `branch_id` / `team_id` columns.
- Cross-tenant access only in identity's person registry and audited platform-console endpoints.
- `medical` (`services/care/medical`) has its own database; nothing joins to it.
- **Tests:** every service with tenant-owned tables ships an isolation test: tenant B gets zero rows /
  404 on list, get, update, delete of tenant A's data, and a handler without the tenant helper returns
  zero rows (RLS fail-closed).
- Client side: read tenant and scope through `@academorix/tenancy` (`useTenant`, `useActiveScope`,
  `useScopeLabel`, `useCan`). Never hard-code an academy name, a level word ("Branch") or a scope id.
