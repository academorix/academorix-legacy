# HTTP conventions (Encore.ts)

Source: owner rule `~/.claude/rules/http-conventions.md`, ADR
[0019](../../docs/adr/0019-define-endpoint-and-registry.md). Those win if this copy drifts.

- One `api()` (or the repo's `defineEndpoint`) per operation; typed request and response interfaces;
  no `any`, no `Record<string, unknown>` at a boundary. Path/query/header params via Encore types.
- **`auth: true` is the default.** An unauthenticated exposed endpoint (health, signed webhooks via
  `api.raw` + signature check, public site content) carries a comment saying why.
- Verbs follow idempotency: `POST` creates; `PUT` for idempotent transitions (`/archive`); `PATCH`
  partial update; `DELETE` almost never (archive instead).
- Lists are cursor-paginated (`cursor`, `limit` ≤ 100); sort/filter by explicit allow-lists only.
- Ids at the boundary are public prefixed ids (`tea_01J…`), validated (`parseId`) before any query.
  Internal UUIDs never appear in URLs or responses.
- Errors: `APIError.notFound()/permissionDenied()/invalidArgument()/failedPrecondition()` with a stable
  message a person can act on; never a bare `Error`. Cross-tenant misses are `notFound`.
- **Writes carry an `Idempotency-Key`**; the service dedupes for 24 h per tenant (cache keyspace;
  ledger writes keep their own Postgres idempotency table). Money operations run in one transaction and
  emit an audit event. Money is integer minor units.
- Validation from TypeScript types plus `Min`, `MaxLen`, `IsEmail`…; business invariants in the
  service layer.
- Streaming for realtime; fan out through pub/sub.
- CORS lives only in `services/encore.app` (one gateway) — a service never sets CORS, and agents never
  stage `services/encore.app` (owner edits it).
- Regenerate the client after an API change; never hand-edit generated code.
