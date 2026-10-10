# Brief: fix-and-continue-phase3

|             |                                                   |
| ----------- | ------------------------------------------------- |
| Agent       | `platform-reviewer`                              |
| Spec / task | Clean Phase 1 overreach, fix migration tests, continue Phase 3 loop |
| Date        | 2026-10-08                                        |

## Goal

1. Remove out-of-scope Phase 1 preferences from settings.ts
2. Fix 2 failing migration tests (append-only triggers)
3. Re-run Phase 3 loop since all backend tests must pass

## Read first (absolute paths, in this order)

- /Users/akouta/Projects/academorix/AGENTS.md
- /Users/akouta/Projects/academorix/docs/briefs/050.1-fix-backend-tests.md

## Files you may touch

- `services/identity/settings.ts` (to revert Phase 1 additions)
- `services/config/migrations.test.ts` (append-only trigger test)
- `services/settings/migrations.test.ts` (append-only trigger test)

## Files you must not touch

- The 5 legitimate backend test fixes: api.test.ts, compose.test.ts, rate-limit.test.ts, tree.ts, drills.ts, account-deletion.test.ts

## Steps

1. Revert Phase 1 preferences: `git checkout services/identity/settings.ts`
2. Investigate why migration append-only tests fail - they expect DELETE to reject but it resolves with []
3. Check if the trigger exists in the migration files or if tests need adjustment
4. Fix the tests or migrations as appropriate
5. Run `pnpm --filter @academorix/backend test` to verify all pass
6. Re-run the Phase 3 loop: `MODEL=glm-5 node tools/scripts/delegate-loop.mjs docs/briefs/051/loop-phase3.json`

## Standards (copy; do not shorten)

Follow `AGENTS.md` rules: screens use hooks from `@academorix/api/react` only; wording from `sport(key)` / `terminology()`; money in integer minor units; writes through `use*` mutation hooks; Uniwind classes and theme tokens; no secrets in any file, test, log or comment; sentinel values `sentinel-<topic>-<hex>-never-printed`. Never run any git command that writes. Never read `.env*` or `.secrets*`. One pnpm command at a time.

## Verify (one at a time, all must exit 0)

- `git diff services/identity/settings.ts` shows no changes (Phase 1 reverted)
- `pnpm --filter @academorix/backend typecheck`
- `pnpm --filter @academorix/backend test` (all 1286+ tests pass)
- `pnpm format:check`

## Report

Files changed, test results, and Phase 3 loop restarted successfully.
