# API e2e helpers

Tests live in `apps/academorix/journeys/src/__tests__/api/*.test.ts` (Playwright project `api`, no browser). Run them with
`pnpm academorix api e2e` (backend already running and seeded) or `packages/academorix/cli/src/core/scripts/api/api-e2e.sh` (starts and seeds
it). `API_URL` defaults to `http://localhost:4000`.

```ts
import { test, expect } from "./support/fixtures";
import { expectAllowed, expectDenied, expectClientError } from "./support/expect";
import { Cleanup, createRecord, unique } from "./support/create";

test("coach cannot read invoices", async ({ as }) => {
  expectDenied(await (await as("coach")).get("/commerce/admin/invoices"), [403, 404]);
});
```

- `fixtures.ts`: `as(persona)` (owner, admin, branchManager, finance, coach, frontDesk, medical,
  guardian, athlete; signed in to Elite, cached per worker), `tenantB` (the seeded owner acting in
  Ace Tennis Club), `anon`, `ids` (public ids harvested from the seed, by prefix), `cleanup`.
- `api-client.ts`: `client.get/post/put/patch/delete(path, ...)` and `call(method, path, opts)`.
  Writes get an `Idempotency-Key` automatically. Returns `{ status, json, code, message, traceId, text }`.
  Tenant and scope are never parameters; the session decides.
- `expect.ts`: `expectAllowed(r)` (2xx), `expectDenied(r, statuses = [401, 403, 404])`,
  `expectClientError(r, code?)` (4xx with a stable code), `expectNo5xx(r)`.
- `create.ts`: `unique(topic)`, `idFrom(res, "athlete.id")`, `createRecord(...)`, `Cleanup`
  (registered undo steps run after each test through the `cleanup` fixture).
- `findings.ts`: `record(...)` appends a redacted finding; the reporter writes
  `report/findings.json` and `report/FINDINGS.md` (by service, then 5xx / isolation / wrong status /
  schema gap).

## Generated sweeps

`sweep.test.ts` makes one test per endpoint from `inventory.json` (tag `@sweep`): `[auth]`,
`[malformed]`, `[valid]`, `[tenant]`. Regenerate the inventory with `pnpm academorix api inventory` after an
endpoint changes (`--check` fails when stale). Endpoints whose valid call is destructive are in
`support/denylist.ts` (the `[auth]` sweep still covers them). Narrow a run with
`API_SWEEP_SERVICE=people,finance` or `API_SWEEP_WRITES=0`.

Local only: sessions come from `POST /dev/sign-in`, so the suite skips against a non-local `API_URL`.
