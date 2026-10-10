# Brief: fix-migration-tests-parallel

|             |                                                   |
| ----------- | ------------------------------------------------- |
| Agent       | `service-builder`                                  |
| Spec / task | Fix 2 append-only migration tests quickly         |
| Date        | 2026-10-08                                        |

## Goal

The tests `config/migrations.test.ts` and `settings/migrations.test.ts` expect DELETE to reject but it resolves with []. Fix the issue - either the triggers are missing from migrations or the tests are wrong.

## Read first (absolute paths, in this order)

- /Users/akouta/Projects/academorix/services/config/migrations.test.ts
- /Users/akouta/Projects/academorix/services/settings/migrations.test.ts
- /Users/akouta/Projects/academorix/packages/db/src/rls.ts (appendOnlySql helper)

## Files you may touch

- `services/config/migrations.test.ts`
- `services/settings/migrations.test.ts`
- NO migration files (triggers should already exist)

## Files you must not touch

- All other files

## Steps

1. Read both test files - they try `DELETE FROM override_history` and `DELETE FROM global_settings_history`
2. Check if the trigger exists by reading the migration files (grep for "BEFORE DELETE" trigger)
3. If trigger exists: the test is using `withGlobal` which bypasses triggers - fix by using regular connection
4. If trigger missing: create it in a new migration file
5. Run ONLY these 2 tests: `pnpm --filter @academorix/backend test migrations.test.ts -- --reporter=verbose`
6. Report the fix

## Standards (copy; do not shorten)

Follow `AGENTS.md` rules: screens use hooks from `@academorix/api/react` only; wording from `sport(key)` / `terminology()`; money in integer minor units; writes through `use*` mutation hooks; Uniwind classes and theme tokens; no secrets in any file, test, log or comment; sentinel values `sentinel-<topic>-<hex>-never-printed`. Never run any git command that writes. Never read `.env*` or `.secrets*`. One pnpm command at a time.

## Verify (one at a time, all must exit 0)

- `pnpm --filter @academorix/backend test migrations.test.ts` (only these 2 tests, should be fast)

## Report

Root cause and fix applied. Test output showing both tests pass.
