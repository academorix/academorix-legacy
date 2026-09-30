---
paths:
  - "services/**"
---

# HTTP conventions (Encore.ts)

```ts
import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import { withScope } from "@figentra/tenancy";

interface ListTeamsRequest {
  cursor?: string;
  limit?: number;
  sport?: string;
}
interface ListTeamsResponse {
  items: Team[];
  nextCursor: string | null;
}

export const list = api(
  { expose: true, auth: true, method: "GET", path: "/teams" },
  async (req: ListTeamsRequest): Promise<ListTeamsResponse> => {
    const ctx = getAuthData()!;
    return withScope(ctx, (db) =>
      teams.list(db, { ...req, limit: Math.min(req.limit ?? 50, 100) }),
    );
  },
);
```

- **One `api()` per operation**, typed request and response interfaces, no `any`, no `Record<string, unknown>` at a boundary. Path/query/header params via Encore's `Query<>`, `Header<>`, path params.
- **`auth: true` is the default.** An `expose: true` endpoint without auth is a public surface — health, webhooks (`api.raw` + signature verification), public site content — and carries a comment saying so.
- **Verbs follow idempotency, not habit:** `POST` creates (a second call creates again); `PUT` for an idempotent state transition (`/archive`, `/activate` — a second call is a no-op 200); `PATCH` for partial updates; `DELETE` only where a row is truly removed, which here is almost never (archive instead).
- **Lists are cursor-paginated** (`cursor`, `limit` ≤ 100), sortable/filterable via explicit allow-lists — never by passing column names through.
- **Identifiers at the boundary are public prefixed ids** (`tea_01JQ…`); `parseId("team", input)` in the handler rejects a mismatched prefix before any query. Internal UUIDs never appear in URLs or responses.
- **Errors:** throw `APIError.notFound()/permissionDenied()/invalidArgument()/failedPrecondition()` with a stable message; never a bare `Error`. Cross-tenant misses are `notFound`, not `permissionDenied`.
- **Writes carry an `Idempotency-Key` header**; `packages/http` dedupes for 24h per tenant. The idempotency store is the shared cache keyspace `<service>-runtime` on the `figentra` cluster (ADR-0160) — best-effort under eviction, so ledger writes keep their own Postgres idempotency table in `payments`. Financial operations additionally run in one transaction and emit an audit event.
- **Validation** is Encore's boundary validation from the TypeScript types plus `Min`, `MaxLen`, `IsEmail` etc.; business invariants live in the service layer, not in the handler.
- **Streaming** (`api.streamIn/Out/InOut`) for realtime; fan out through pub/sub because a socket only knows its own instance.
- **Generated client:** `pnpm --filter @figentra/backend gen:client` regenerates `packages/os/api-client`; every frontend consumes it. Wire it into CI, never hand-edit it.
