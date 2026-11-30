# Service checklist

Read `apps/academorix/docs/src/platform/standards/service-checklist.md` before building or reviewing any Encore service —
it is the one document that says what a complete service MUST have. The eight non-negotiables:

1. **Placement + one file per primitive.** Placement test passes (`module-boundary.md`); `encore.service.ts`,
   `db.ts`, `events.ts`, `jobs.ts`, `cache.ts` declare literal Encore primitives only — no identifiers, no spread.
2. **Two-layer tenant isolation, always.** `withTenant()`/`withScope()` in every query AND RLS `ENABLE` + `FORCE`
   on every tenant-owned table, via `scopedTable()`. Tenant/scope/actor come only from `AuthData`.
3. **Event-first.** Cross-service communication is a versioned event unless the caller needs an authoritative
   decision now — and then only via the closed allowed-synchronous-calls list (checklist §7).
4. **One gateway.** `services/encore.app` is the only gateway/CORS config; a service never sets CORS; `auth: true`
   is the default.
5. **Idempotency on every write** — service-wide `requireIdempotencyKey: true`, or the tag-scoped pattern when
   the service also has internal `~encore/clients` endpoints (checklist §4).
6. **Required files present and current**: `README.md`, `AGENTS.md` (with a PII table, even if "none"),
   `isolation.test.ts` once a scoped table exists, `services/inventory.json` regenerated.
7. **Secrets**: `secret("Name")` only, value set by a human — never in a file, test, log or chat.
8. **Definition of Done** = code + `pnpm verify` green + `encore test` green + docs current + reviewer sign-off
   (checklist §11).
