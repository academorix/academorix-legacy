# Brief: mobile-testids

|             |                        |
| ----------- | ---------------------- |
| Agent       | `build`                |
| Spec / task | docs/plans/glm-week.md |
| Date        | week of 2026-10-05     |

## Goal

Every testID listed in `docs/specs/050-mobile-e2e/design.md` § "Missing testIDs (tasks 5.1–5.6)" exists in the mobile app on the element named in its "Where" column, and the six Maestro journeys under `apps/mobile/.maestro/journeys/` select those elements by id.

## Read first (absolute paths, in this order)

- {{WT}}/AGENTS.md
- {{WT}}/docs/specs/050-mobile-e2e/design.md
- {{WT}}/docs/specs/050-mobile-e2e/tasks.md
- {{WT}}/apps/mobile/.maestro/subflows/sign-in-persona.yaml

## Files you may touch

- {{WT}}/apps/mobile/app/
- {{WT}}/apps/mobile/components/
- {{WT}}/apps/mobile/.maestro/

## Files you must not touch

- `package.json` dependencies, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `tools/**`, `.agents/**` (except reading your brief), `.mcp.json`, `apps/web/next-env.d.ts`, `apps/mobile/uniwind-types.d.ts`, every file not listed above. docs/** except `docs/specs/050-mobile-e2e/tasks.md` checkboxes 5.1–5.6.

## Steps

1. Read the "Missing testIDs" table. For each row, open the file in its "Where" column and add `testID="<id>"` to that element (for HeroUI Native components pass `testID` through the prop the component documents; for lists, add it to the row with the item id suffix exactly as the table shows).
2. In every flow under `apps/mobile/.maestro/journeys/` and `subflows/`, replace `tapOn: "<text>"` selectors with `tapOn: { id: "<id>" }` wherever the table gives an id for that element.
3. Do not change any visible text, layout or behaviour.
4. Tick tasks 5.1–5.6 in `docs/specs/050-mobile-e2e/tasks.md` ONLY if every row of the table is done (this file is read-only for you otherwise).

## Standards (copy; do not shorten)

Follow `AGENTS.md` rules: screens use hooks from `@academorix/api/react` only; wording from
`sport(key)` / `terminology()`; money in integer minor units; writes through `use*` mutation hooks; Uniwind
classes and theme tokens; no secrets in any file, test, log or comment; sentinel values
`sentinel-<topic>-<hex>-never-printed`. Never run any git command that writes. Never read `.env*` or
`.secrets*`. One pnpm command at a time. Every tenant query has an explicit `tenant_id` predicate as well as
running inside `withTenant` (Encore's build database role bypasses RLS). No `TODO`, no placeholder text, no
skipped tests: finish every step or report exactly which step failed and why.

## Verify (one at a time, all must exit 0)

pnpm --filter @academorix/mobile typecheck
pnpm --filter @academorix/mobile test
maestro check-syntax apps/mobile/.maestro/journeys

## Report

The table with each id and the file:line where it was added; any row that could not be placed and why.
