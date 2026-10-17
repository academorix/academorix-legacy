# RLS audit — 2026-10-13 (TASKLIST L.4 / BL 1.6)

Rule: every table in `public` with a `tenant_id` column has `relrowsecurity` **and**
`relforcerowsecurity` **and** a policy on `app.tenant_id`. Query: `tools/scripts/rls-audit/rls-verify.sql`
(catalog reads only). Tables that carry a `tenant_id` but are global by design (code-enforced access) are
listed in `tools/scripts/rls-audit/global-tables.json`; each list is pinned by that service's
`migrations.test.ts` (person_registry: `person-registry.test.ts`).

## Result

| Environment | How | Databases | Tables missing ENABLE / FORCE / policy |
| --- | --- | --- | --- |
| local (`encore run`, worktree on main `4684ad0f` + this branch) | `node tools/scripts/rls-audit/run.mjs` | 33 | **0** (23 global-by-design exempt) |
| staging (deployed `8b340e58`) | Encore Cloud MCP `db_query`, read-only, one call per database | 33 | **0** (the same 23 global-by-design tables, no others) |

Global-by-design tables seen on both (enabled = forced = false, no policy — expected):

| Database | Tables |
| --- | --- |
| calendar_sync | calendar_channels, calendar_oauth_states |
| commerce | known_tenants, provider_refs, stripe_events |
| development | known_tenants, share_tokens |
| documents, finance, marketing, messaging, notifications, safety | known_tenants |
| files | scan_queue |
| frontdesk | desk_tenants |
| people | sweep_schedule |
| person_registry | lookup_log |
| reports | schedule_index |
| scheduling | feed_tokens |
| support | impersonation_requests, impersonation_sessions |
| wearables | footbar_users, oauth_states |

Every service with a tenant-owned table already ships its isolation proof: `isolation.test.ts`, except `ai`, whose
`ai.test.ts` → `describe("isolation")` covers tenant B (own settings, none of A's usage) and RLS fail-closed (its only
routes are the singleton `GET`/`PUT /ai/settings`, so there is no list/get/delete to probe). No test was missing.

## Re-run

- Local: `cd services && encore run`, then `node tools/scripts/rls-audit/run.mjs` (exit 1 on any failure).
- Staging / prod: run `rls-verify.sql` through Encore Cloud `db_query` (app `academorix-xt52`) per database and
  compare against `global-tables.json`. Production: `docs/audits/rls-prod-2026-10-17.md`.
