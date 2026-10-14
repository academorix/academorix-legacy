# Brief: account-deletion

|             |                        |
| ----------- | ---------------------- |
| Agent       | `build`                |
| Spec / task | docs/plans/glm-week.md |
| Date        | week of 2026-10-05     |

## Goal

A signed-in user can delete their own account from the mobile app (App Store guideline 5.1.1(v)): the backend endpoint `POST /identity/me/deletion` (auth: true, Idempotency-Key) revokes all sessions, disables sign-in, records `deletion_requested_at`, publishes `account-deletion-requested`, and a daily cron erases the account 30 days later; the mobile Settings screen has a "Delete account" row with a confirmation sheet.

## Read first (absolute paths, in this order)

- {{WT}}/AGENTS.md
- {{WT}}/services/platform/identity/me.ts
- {{WT}}/services/platform/identity/api.ts
- {{WT}}/services/platform/identity/better-auth.ts
- {{WT}}/services/platform/identity/events.ts
- {{WT}}/apps/mobile/app/settings.tsx
- {{WT}}/packages/api/src/client.ts

## Files you may touch

- {{WT}}/services/platform/identity/
- {{WT}}/packages/api/src/
- {{WT}}/packages/i18n/locales/en.json
- {{WT}}/packages/i18n/locales/ar.json
- {{WT}}/packages/i18n/locales/ru.json
- {{WT}}/apps/mobile/app/settings.tsx
- {{WT}}/apps/mobile/app/account-deletion.tsx
- {{WT}}/apps/mobile/components/settings/

## Files you must not touch

- `package.json` dependencies, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `tools/**`, `.agents/**` (except reading your brief), `.mcp.json`, `apps/web/next-env.d.ts`, `apps/mobile/uniwind-types.d.ts`, every file not listed above.

## Steps

1. Backend (services/platform/identity): new migration adding `deletion_requested_at timestamptz NULL` to the Better Auth `user` table; endpoint `POST /identity/me/deletion` (auth: true, takes the Idempotency-Key header like the other identity writes) that sets `deletion_requested_at = now()` for the caller (from `getAuthData()`, never from input), deletes all the caller's sessions, and publishes a new topic `account-deletion-requested` (`{ userId, requestedAt }`, declared in `services/platform/identity/events.ts` like the existing topics). A second call is a no-op 200.
2. Sign-in refuses a user with `deletion_requested_at` set: in the auth handler / Better Auth hook used for sign-in, answer `permissionDenied("account deleted")`.
3. Cron `erase-deleted-accounts` (daily, in `services/platform/identity`) that, for users whose `deletion_requested_at` is older than 30 days, replaces name with "Deleted user", email with `deleted+<userId>@invalid.academorix.com`, clears phone/image, deletes accounts/passkeys/2FA rows, and publishes `account-erased` (`{ userId }`). Records that other services keep for the academy (attendance, invoices) stay, linked to the anonymised user.
4. Tests in `services/platform/identity`: the endpoint sets the flag and revokes sessions; second call no-op; sign-in refused; the cron anonymises only users older than 30 days.
5. API client: add `requestAccountDeletion()` in `packages/academorix/api/src/client.ts` + the http route + a `useRequestAccountDeletion()` mutation hook next to the other identity hooks.
6. Mobile: in `apps/mobile/app/settings.tsx` add a destructive "Delete account" row at the bottom that opens `app/account-deletion.tsx` (formSheet): explains that sign-in stops now and data is erased after 30 days, the academy keeps attendance and payment records it must keep by law, requires typing DELETE, then calls the hook, signs out and returns to sign-in. All strings via `t()` with keys in en/ar/ru.

## Standards (copy; do not shorten)

Follow `AGENTS.md` rules: screens use hooks from `@academorix/api/react` only; wording from
`sport(key)` / `terminology()`; money in integer minor units; writes through `use*` mutation hooks; Uniwind
classes and theme tokens; no secrets in any file, test, log or comment; sentinel values
`sentinel-<topic>-<hex>-never-printed`. Never run any git command that writes. Never read `.env*` or
`.secrets*`. One pnpm command at a time. Every tenant query has an explicit `tenant_id` predicate as well as
running inside `withTenant` (Encore's build database role bypasses RLS). No `TODO`, no placeholder text, no
skipped tests: finish every step or report exactly which step failed and why.

## Verify (one at a time, all must exit 0)

cd services && encore gen wrappers && npx tsc --noEmit -p .
pnpm --filter @academorix/api typecheck
pnpm --filter @academorix/mobile typecheck
pnpm --filter @academorix/mobile test
node packages/figentra/i18n/scripts/check.mjs

## Report

Endpoint, topic names, migration file, cron schedule, test names, and the mobile screen path.
