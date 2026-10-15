# Brief: docs-hygiene

|             |                        |
| ----------- | ---------------------- |
| Agent       | `build`                |
| Spec / task | docs/plans/glm-week.md |
| Date        | week of 2026-10-05     |

## Goal

Repository docs and tooling stop contradicting the code: `SECRETS-NEEDED.txt` lists all 26 declared secrets, the stale comments named below are corrected, and tool scripts no longer reference deleted docs.

## Read first (absolute paths, in this order)

- {{WT}}/AGENTS.md
- {{WT}}/services/platform/config/sentinel.ts
- {{WT}}/SECRETS-NEEDED.txt
- {{WT}}/REMAINING-TASKS.md

## Files you may touch

- {{WT}}/SECRETS-NEEDED.txt
- {{WT}}/services/academy/front-desk/reception.ts
- {{WT}}/services/academy/structure/test-e2e.sh
- {{WT}}/services/platform/settings/operator.ts
- {{WT}}/services/platform/support/settings-stub.ts
- {{WT}}/packages/api/src/wearables.ts
- {{WT}}/packages/api/src/flags.ts
- {{WT}}/tests/e2e/journeys/05-trial-expiry.spec.ts
- {{WT}}/tools/scripts/verify-deployment.sh
- {{WT}}/tools/scripts/validate-production-env.sh

## Files you must not touch

- `package.json` dependencies, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `tools/**`, `.agents/**` (except reading your brief), `.mcp.json`, `apps/web/next-env.d.ts`, `apps/mobile/uniwind-types.d.ts`, every file not listed above. (this brief is the one exception that may touch the two tools/scripts files it names)

## Steps

1. `SECRETS-NEEDED.txt`: make its list equal to `DECLARED_SECRET_NAMES` in `services/platform/config/sentinel.ts` (names only, one per line, same format as the file already uses).
2. Fix only the stale COMMENTS (no code changes): `front-desk/reception.ts:38` (pickup IS available via `verifyPickup`), `structure/test-e2e.sh:132` (auth is implemented), `settings/operator.ts:4-7` (AuthData.operator is set in identity/auth.ts), `support/settings-stub.ts` header (services/platform/settings exists), `packages/academorix/api/src/wearables.ts:209` (webhook path is computed in services/coaching/wearables/integration.ts), `packages/academorix/api/src/flags.ts` staff note (GET /tenancy/staff exists).
3. `tests/e2e/journeys/05-trial-expiry.spec.ts`: remove the `test.fixme` gate; the `POST /dev/expire-trial` hook exists (services/platform/tenancy/plans.ts).
4. `tools/scripts/verify-deployment.sh` and `validate-production-env.sh`: replace references to the deleted `DEPLOYMENT.md`, `SECRETS.md`, `LAUNCH-CHECKLIST.md` with `docs/staging.md` and `REMAINING-TASKS.md`.

## Standards (copy; do not shorten)

Follow `AGENTS.md` rules: screens use hooks from `@academorix/api/react` only; wording from
`sport(key)` / `terminology()`; money in integer minor units; writes through `use*` mutation hooks; Uniwind
classes and theme tokens; no secrets in any file, test, log or comment; sentinel values
`sentinel-<topic>-<hex>-never-printed`. Never run any git command that writes. Never read `.env*` or
`.secrets*`. One pnpm command at a time. Every tenant query has an explicit `tenant_id` predicate as well as
running inside `withTenant` (Encore's build database role bypasses RLS). No `TODO`, no placeholder text, no
skipped tests: finish every step or report exactly which step failed and why.

## Verify (one at a time, all must exit 0)

node tools/scripts/secrets-doctor.mjs
pnpm exec oxfmt --check services/academy/front-desk services/platform/settings services/platform/support packages/academorix/api/src

## Report

Each file and line changed.
