# Brief: console-strings

|             |                        |
| ----------- | ---------------------- |
| Agent       | `build`                |
| Spec / task | docs/plans/glm-week.md |
| Date        | week of 2026-10-05     |

## Goal

Every user-visible string in the web console (`apps/console/src`) comes from the i18n catalog, with values in English, Arabic and Russian, and the catalog checker treats the whole console as a shell tree.

## Read first (absolute paths, in this order)

- {{WT}}/AGENTS.md
- {{WT}}/packages/i18n/check.config.json
- {{WT}}/packages/i18n/scripts/check.mjs
- {{WT}}/packages/i18n/locales/en.json
- {{WT}}/apps/console/src/components/auth/auth-frame.tsx

## Files you may touch

- {{WT}}/apps/console/src/
- {{WT}}/packages/i18n/locales/en.json
- {{WT}}/packages/i18n/locales/ar.json
- {{WT}}/packages/i18n/locales/ru.json
- {{WT}}/packages/i18n/check.config.json

## Files you must not touch

- `package.json` dependencies, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `tools/**`, `.agents/**` (except reading your brief), `.mcp.json`, `apps/web/next-env.d.ts`, `apps/mobile/uniwind-types.d.ts`, every file not listed above.

## Steps

1. In `packages/figentra/i18n/check.config.json` add `"apps/console/src"` to `shellDirs`.
2. Run `node packages/figentra/i18n/scripts/check.mjs > /tmp/console-literals.txt 2>&1; true` and read the list of hard-coded strings it reports under `apps/console/src`.
3. For each reported string: add a key under `console.<area>.<name>` (area = the folder under `src/components/` or `src/app/`), with the English text in `en.json`, natural Modern Standard Arabic (Gulf sports-academy tone) in `ar.json`, natural Russian in `ru.json`, and replace the literal with the console's existing translation hook (`useI18n()` → `t("console....")`; find it in `auth-frame.tsx`). Keep `{{placeholders}}` identical in all three files. Use the library's plural forms for counts.
4. Repeat step 2–3 until the checker reports 0 hard-coded strings in `apps/console/src`.
5. Do not change layout, styling or behaviour.

## Standards (copy; do not shorten)

Follow `AGENTS.md` rules: screens use hooks from `@academorix/api/react` only; wording from
`sport(key)` / `terminology()`; money in integer minor units; writes through `use*` mutation hooks; Uniwind
classes and theme tokens; no secrets in any file, test, log or comment; sentinel values
`sentinel-<topic>-<hex>-never-printed`. Never run any git command that writes. Never read `.env*` or
`.secrets*`. One pnpm command at a time. Every tenant query has an explicit `tenant_id` predicate as well as
running inside `withTenant` (Encore's build database role bypasses RLS). No `TODO`, no placeholder text, no
skipped tests: finish every step or report exactly which step failed and why.

## Verify (one at a time, all must exit 0)

node packages/figentra/i18n/scripts/check.mjs
pnpm --filter @academorix/i18n test
pnpm --filter @academorix/console typecheck
pnpm --filter @academorix/console test

## Report

Number of strings moved, keys added, and the checker's final output.
