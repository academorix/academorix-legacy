# Brief: server-ru

|             |                        |
| ----------- | ---------------------- |
| Agent       | `build`                |
| Spec / task | docs/plans/glm-week.md |
| Date        | week of 2026-10-05     |

## Goal

The backend, domain and API client accept and store `ru` wherever they accept `en | ar`, and every server-rendered text (emails via `@academorix/emails`, SMS STOP text, share pages, marketing consent, support notifications, date formatting) has Russian.

## Read first (absolute paths, in this order)

- {{WT}}/AGENTS.md
- {{WT}}/packages/emails/src/i18n.ts
- {{WT}}/packages/domain/src/marketing.ts
- {{WT}}/packages/domain/src/signup.ts
- {{WT}}/services/platform/identity/mailer.ts
- {{WT}}/services/platform/notifications/core.ts

## Files you may touch

- {{WT}}/services/platform/identity/mailer.ts
- {{WT}}/services/platform/identity/me.ts
- {{WT}}/services/platform/identity/signup.ts
- {{WT}}/services/platform/support/help.ts
- {{WT}}/services/platform/support/notify.ts
- {{WT}}/services/academy/people/views.ts
- {{WT}}/services/comms/marketing/api-campaigns.ts
- {{WT}}/services/platform/notifications/marketing-bridge.ts
- {{WT}}/services/platform/notifications/core.ts
- {{WT}}/packages/api/src/shares.ts
- {{WT}}/packages/api/src/config.ts
- {{WT}}/packages/api/src/signup.ts
- {{WT}}/packages/api/src/react/signup.tsx
- {{WT}}/packages/domain/src/marketing.ts
- {{WT}}/packages/domain/src/signup.ts
- {{WT}}/packages/domain/src/people.ts
- {{WT}}/packages/domain/src/development/shares.ts
- {{WT}}/services/platform/identity/migrations/
- {{WT}}/services/academy/people/migrations/
- {{WT}}/services/comms/marketing/migrations/

## Files you must not touch

- `package.json` dependencies, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `tools/**`, `.agents/**` (except reading your brief), `.mcp.json`, `apps/web/next-env.d.ts`, `apps/mobile/uniwind-types.d.ts`, every file not listed above.

## Steps

1. Prerequisite check: `grep -n '"ru"' packages/academorix/emails/src/i18n.ts` must print a line (the `emails-ru` run is merged). If it prints nothing, stop and report "emails-ru not merged".
2. Every type literal `"en" | "ar"` in the files you may touch becomes `"en" | "ar" | "ru"`; every array `["en", "ar"]` (`SIGNUP_LANGUAGES`, `MARKETING_LOCALES`, `CONFIG_LOCALES`) gains `"ru"`.
3. Every normaliser written as `x === "ar" ? "ar" : "en"` becomes a three-way choice: `ar*` → `ar`, `ru*` → `ru`, else `en` (use `emailLocale` from `@academorix/emails` where the target type is an email locale).
4. Every inline Arabic/English pair (e.g. `locale === "ar" ? "رُفضت البطاقة" : "The card was declined"` in `services/platform/notifications/core.ts`, the STOP text in `packages/academorix/domain/src/marketing.ts`) gets a Russian branch with natural Russian text. Date formatting `Intl.DateTimeFormat(locale === "ar" ? "ar" : "en-GB")` uses `"ru"` for Russian.
5. `packages/academorix/domain/src/development/shares.ts`: add `SPORT_NAME_RU` next to `SPORT_NAME_AR` with every key it has, and the share URL prefix `/ru` for Russian.
6. If a Postgres CHECK constraint restricts a locale/language column to ('en','ar') (search the three migrations folders you may touch with `grep -rn "'ar'"`), add a new numbered migration in that service that drops and recreates the constraint including 'ru'. Never edit an existing migration file.
7. Add or extend unit tests next to the changed domain files so `ru` is covered (normaliser returns `ru` for `ru-RU`; STOP text in Russian).

## Standards (copy; do not shorten)

Follow `AGENTS.md` rules: screens use hooks from `@academorix/api/react` only; wording from
`sport(key)` / `terminology()`; money in integer minor units; writes through `use*` mutation hooks; Uniwind
classes and theme tokens; no secrets in any file, test, log or comment; sentinel values
`sentinel-<topic>-<hex>-never-printed`. Never run any git command that writes. Never read `.env*` or
`.secrets*`. One pnpm command at a time. Every tenant query has an explicit `tenant_id` predicate as well as
running inside `withTenant` (Encore's build database role bypasses RLS). No `TODO`, no placeholder text, no
skipped tests: finish every step or report exactly which step failed and why.

## Verify (one at a time, all must exit 0)

pnpm --filter @academorix/domain test
pnpm --filter @academorix/api typecheck
cd services && encore gen wrappers && npx tsc --noEmit -p .

## Report

Every file changed, every migration added (name + constraint), and any place that still only knows en/ar.
