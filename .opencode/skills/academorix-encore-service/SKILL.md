---
name: Academorix Encore service
description: Use before adding or changing an Encore.ts service, endpoint, migration, topic or secret under services/ — the Academorix checklist on top of the generic encore-* skills.
---
1. Generic skills: `encore-service`, `encore-api`, `encore-database`, `encore-pubsub`, `encore-secret`,
   `encore-testing`, `multi-tenant-safety-checker`, `security-tenancy-isolation-test` (in `.agents/skills`).
   Live app: `encore-local` / `encore-mcp` MCP (disabled until `encore run` is up); deployed: `encore-cloud`.
2. Rules (always loaded, re-read the relevant one): `.opencode/rules/service-checklist.md`,
   `tenancy.md`, `http-conventions.md`, `module-boundary.md`, `secrets.md`, `not-built-yet.md`.
3. Non-negotiables: two-layer tenancy (`withTenant`/`withScope` + RLS ENABLE + FORCE), tenant from
   `AuthData` only, idempotency key on every write, public prefixed ids, `APIError.*` errors, cross-tenant
   miss = `notFound`, `secret("Name")` only (a human sets values).
4. Migrations: `<n>_<name>.up.sql`, next free number per service; a merge train renumbers collisions.
5. Settings keys: skill `academorix-settings-registry`. Strings: `academorix-i18n`.
6. Tests: `isolation.test.ts` for scoped tables. Run on ci-box only (`/ci-test backend:<service>`); the
   guard plugin redirects `encore test` on the Mac. Typecheck via `/Users/akouta/Projects/academorix/.agents/bin/heavy.sh`.
7. Update the service's `README.md` / `AGENTS.md` PII table when data changes.
