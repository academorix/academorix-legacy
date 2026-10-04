# Brief: studio-ru

|             |                        |
| ----------- | ---------------------- |
| Agent       | `build`                |
| Spec / task | docs/plans/glm-week.md |
| Date        | week of 2026-10-05     |

## Goal

Sanity Studio offers Russian as a document language next to English and Arabic, and the Studio seed builds a Russian landing dataset file from the landing's Russian dictionaries.

## Read first (absolute paths, in this order)

- {{WT}}/AGENTS.md
- {{WT}}/apps/studio/env.ts
- {{WT}}/apps/studio/scripts/seed.ts
- {{WT}}/apps/web/lib/marketing/content/ru/index.ts

## Files you may touch

- {{WT}}/apps/studio/env.ts
- {{WT}}/apps/studio/scripts/seed.ts
- {{WT}}/apps/studio/schemas/
- {{WT}}/apps/studio/seed/

## Files you must not touch

- `package.json` dependencies, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `tools/**`, `.agents/**` (except reading your brief), `.mcp.json`, `apps/web/next-env.d.ts`, `apps/mobile/uniwind-types.d.ts`, every file not listed above.

## Steps

1. Prerequisite: `ls apps/web/lib/marketing/content/ru/index.ts` must exist (the `landing-ru` run is merged); otherwise stop and report.
2. `apps/studio/env.ts`: add `{ id: "ru", title: "Русский (Russian)" }` to the document languages; update the comment (RU renders left-to-right).
3. `apps/studio/scripts/seed.ts`: wherever it builds `landing-ar-full.ndjson` from the Arabic dictionaries, build `landing-ru-full.ndjson` the same way from `apps/web/lib/marketing/content/ru` (document ids `<type>-<slug>-ru`, `navigation-ru`, `siteSettings-ru`). Run the seed script to regenerate the file.
4. Any schema field that validates language ∈ {en, ar} accepts ru.

## Standards (copy; do not shorten)

Follow `AGENTS.md` rules: screens use hooks from `@academorix/api/react` only; wording from
`sport(key)` / `terminology()`; money in integer minor units; writes through `use*` mutation hooks; Uniwind
classes and theme tokens; no secrets in any file, test, log or comment; sentinel values
`sentinel-<topic>-<hex>-never-printed`. Never run any git command that writes. Never read `.env*` or
`.secrets*`. One pnpm command at a time. Every tenant query has an explicit `tenant_id` predicate as well as
running inside `withTenant` (Encore's build database role bypasses RLS). No `TODO`, no placeholder text, no
skipped tests: finish every step or report exactly which step failed and why.

## Verify (one at a time, all must exit 0)

pnpm --filter @academorix/studio typecheck
pnpm --filter @academorix/studio seed

## Report

Files changed, the ndjson file name and its document count. Do NOT import anything into Sanity.
