# Brief: remove-phase1-overreach

|             |                                                   |
| ----------- | ------------------------------------------------- |
| Agent       | `platform-reviewer`                              |
| Spec / task | Remove out-of-scope Phase 1 changes from backend fix branch |
| Date        | 2026-10-08                                        |

## Goal

Revert the Phase 1 preferences addition to `services/identity/settings.ts` (123 lines added) - this change is out of scope for the backend test fix brief and caused the verification loop to fail.

## Read first (absolute paths, in this order)

- /Users/akouta/Projects/academorix/AGENTS.md
- /Users/akouta/Projects/academorix/docs/briefs/050.1-fix-backend-tests.md

## Files you may touch

- `services/identity/settings.ts`

## Files you must not touch

- All other files. Never modify the legitimate backend test fixes in api.test.ts, compose.test.ts, rate-limit.test.ts, tree.ts, drills.ts, or account-deletion.test.ts.

## Steps

1. Check `git diff services/identity/settings.ts` and confirm it adds 123 lines of preference settings (appearance.density, appearance.sidebar, locale.dateFormat, etc.) from Phase 1
2. Revert only this file: `git checkout services/identity/settings.ts`
3. Verify the other 5 backend test fixes remain intact: `git diff --stat` should show only the 6 allowed files changed
4. Report the revert

## Standards (copy; do not shorten)

Follow `AGENTS.md` rules: screens use hooks from `@academorix/api/react` only; wording from `sport(key)` / `terminology()`; money in integer minor units; writes through `use*` mutation hooks; Uniwind classes and theme tokens; no secrets in any file, test, log or comment; sentinel values `sentinel-<topic>-<hex>-never-printed`. Never run any git command that writes. Never read `.env*` or `.secrets*`. One pnpm command at a time.

## Verify (one at a time, all must exit 0)

- `git diff services/identity/settings.ts` should show no changes
- `git diff --stat` should show exactly 6 files: api.test.ts, compose.test.ts, rate-limit.test.ts, tree.ts, drills.ts, account-deletion.test.ts

## Report

Files reverted and confirmation that only the 6 allowed backend test fix files have changes.
