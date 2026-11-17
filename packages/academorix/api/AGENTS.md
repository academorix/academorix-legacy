# @academorix/api — agent rules

- Screens use the hooks in `./react` and never call `fetch` or import the fixture adapter.
  Tenant and scope are never request parameters; they come from the session.
- Writes go through the `use*` mutation hooks, which add the idempotency key and invalidate the
  affected queries.
- Import the Encore binding only through `./http`. Root code stays platform-neutral.
- Do not hand-edit `src/generated/`. Hooks, query keys and fixtures there come from
  `pnpm gen:hooks` (endpoint registry + `hooks.config.json`); a generated domain's file in
  `src/react/` only re-exports them. Never import `./fixtures` from app code.
- `AcademorixClient` is generated. Declare a method in its domain's `*Api` interface (or `CoreApi`),
  add its route, then run `pnpm --filter @academorix/api gen:contract`. Never list the parts by hand.
- A part with a table in `tools/scripts/data/contract-parts/<domain>.json` (policies, held invites,
  skills, stories, trial video, video, files, wearables, reports, development, documents,
  facilities, notifications, marketing, messaging, staff, studio, support, theming, onboarding, assistant, identity (`security.ts`), trials, verification, website, website content) is generated
  with its `src/http/routes-<domain>.ts` by `node tools/scripts/gen-contract-part.mjs <domain>`: edit the
  JSON, never those two files. The hand code beside them is `src/files-runtime.ts`,
  `src/wearables-extra.ts`, `src/reports-runtime.ts`, `src/development-runtime.ts`,
  `src/notifications-runtime.ts`, `src/support-runtime.ts`, `src/support-intercom.ts`,
  `src/theming-runtime.ts`, `src/assistant-runtime.ts`, `src/trials-runtime.ts`, `src/verification-runtime.ts`, `src/website-runtime.ts` and the route files `src/http/routes-wearables-custom.ts`,
  `routes-documents-custom.ts`, `routes-development-extras.ts`, `routes-marketing-custom.ts`,
  `routes-messaging-custom.ts`, `routes-staff-custom.ts`, `routes-studio-custom.ts`,
  `routes-assistant-custom.ts`, `routes-trials-custom.ts` and `routes-support-custom.ts` (Intercom: the catalogue leaves it out, delete with `support-intercom.ts`). `verification` has no generated route table (every answer is mapped or cast): its routes stay in `routes-verification.ts`.
- `@academorix/api/fixture-client` (`createFixtureClient`) is for tests and stories only, with fake data.
- Recorded responses in `src/http/__recorded__/` are fake data. Never replace them with real ones.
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
