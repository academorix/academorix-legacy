# @academorix/api — agent rules

- Screens use the hooks in `./react` and never call `fetch` or import the fixture adapter.
  Tenant and scope are never request parameters; they come from the session.
- Writes go through the `use*` mutation hooks, which add the idempotency key and invalidate the
  affected queries.
- A `src/react` hook that calls `useQuery` / `useMutation` itself is listed in
  `src/react/hand-written-hooks.registry.ts` with its group and reason (its test fails otherwise).
  Generate a hook when the generator covers it, and drop its entry in the same commit.
- Import the Encore binding only through `./http`. Root code stays platform-neutral.
- Do not hand-edit `src/generated/`. Everything there comes from `pnpm academorix gen api` (from the repo root: the
  Encore client, then the contract, then hooks, query keys, fixtures and the console's Refine map from
  the endpoint registry + `hooks.config.json`); `pnpm academorix gen api --check` names a stale stage. A generated
  domain's file in `src/react/` only re-exports them. Never import `./fixtures` from app code.
- `AcademorixClient` is generated. Declare a method in its domain's `*Api` interface (or `CoreApi`),
  add its route, then run `pnpm academorix gen api`. Never list the parts by hand.
- `@academorix/api/fixture-client` (`createFixtureClient`) is for tests and stories only, with fake data.
- Recorded responses in `src/core/http/__recorded__/` are fake data. Never replace them with real ones.
- The package holds no product literal beyond the Academorix operation contract. Shared
  behaviour takes a factory, not a constant.
- Never import from `services/` or `apps/`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Athlete, guardian and staff records (names, dates of birth, contact details) | in transit only: client types and responses; fake data in fixtures and recordings | The server decides who may read; the client never recomputes permissions |
| Special-category data: medical card, clinical notes, safeguarding cases | in transit only; fixtures (fake) | Medical reads are not cached (`gcTime: 0`); safeguarding is never shown to the family |
| Finance and bank details | in transit only; fixtures (fake) | Bank details arrive masked (last 4 only) |
| Idempotency keys (`newIdempotencyKey`) | request headers | Random, not personal |
