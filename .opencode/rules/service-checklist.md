# Service checklist (definition of done for an Encore service)

Source: owner rule `~/.claude/rules/service-checklist.md` (Basalt
`apps/docs/src/standards/service-checklist.mdx`), `services/README.md`, each `services/**/AGENTS.md`.

1. **Placement** passes (`module-boundary.md`); `encore.service.ts`, `db.ts`, `events.ts`, `jobs.ts`,
   `cache.ts` declare literal Encore primitives only.
2. **Two-layer tenant isolation** (`tenancy.md`).
3. **Event-first** across services unless the caller needs an authoritative answer now.
4. **One gateway** — no CORS in a service; `auth: true` default.
5. **Idempotency on every write.**
6. **Required files present and current:** `README.md`, `AGENTS.md` with a PII table (even "none"),
   an isolation test once a scoped table exists. Add new PII to the root `AGENTS.md` PII table.
7. **Secrets:** `secret("Name")` only, value set by a human.
8. **Migrations** are new numbered files; never edit an applied migration. In a merge train renumber
   collisions to the next free number per service.
9. **Settings keys** are declared in the owning service's `settings.ts`; then `pnpm settings:gen`
   (check: `pnpm settings:gen:check`).
10. **Done** = code + typecheck + lint green (via `heavy.sh` on the Mac) + `encore test` green
    **on ci-box** + docs current + reviewer sign-off.
