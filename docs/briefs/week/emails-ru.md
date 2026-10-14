# Brief: emails-ru

|             |                                              |
| ----------- | -------------------------------------------- |
| Agent       | `build`                                      |
| Spec / task | Russian locale for transactional emails      |
| Date        | 2026-10-04                                   |

## Goal

Every email template in `packages/academorix/emails` ships Russian copy next to English and Arabic, and `emailLocale("ru-RU")` returns `"ru"`.

## Read first (absolute paths, in this order)

- {{WT}}/AGENTS.md
- {{WT}}/packages/emails/src/i18n.ts
- {{WT}}/packages/emails/src/components/layout.tsx
- {{WT}}/packages/emails/src/components/parts.tsx
- {{WT}}/packages/emails/src/emails/reset-password.tsx
- {{WT}}/packages/emails/src/emails.test.tsx

## Files you may touch

- {{WT}}/packages/emails/src/i18n.ts
- {{WT}}/packages/emails/src/components/layout.tsx
- {{WT}}/packages/emails/src/components/parts.tsx
- every file in {{WT}}/packages/emails/src/emails/ (the 20 `*.tsx` templates)
- {{WT}}/packages/emails/src/emails.test.tsx
- {{WT}}/packages/emails/src/report-digest.test.tsx

## Files you must not touch

- `package.json` dependencies, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `docs/**`, `tools/**`, `.agents/**`,
  `.mcp.json`, `services/**`, `apps/**`, every other package, every file not listed above.

## Steps

1. In `i18n.ts`: `export type EmailLocale = "en" | "ar" | "ru";`, `EMAIL_LOCALES = ["en", "ar", "ru"]`, and
   `emailLocale(tag)` returns `"ar"` for tags starting with `ar`, `"ru"` for tags starting with `ru`, else `"en"`.
   Update the doc comment to say English, Arabic and Russian. Add a `ru:` block to `frameCopy` (privacy URL
   `https://academorix.com/legal/privacy` — there is no Russian site yet).
2. Run `pnpm --filter @academorix/emails typecheck`. Every `bilingual({ en, ar })` table now fails to compile
   because `ru` is missing. For each failing table, in each file, add a `ru:` block with the same keys and the same
   function signatures as `en`, translated into natural, grammatical Russian for parents, coaches and academy staff.
   Keep the brand name "Academorix" in Latin letters. Keep every interpolated parameter (`${academy}`, `${name}`,
   amounts, dates) exactly as in English. Russian plurals: if an English string pluralises a count, use the correct
   Russian form for 1 / 2–4 / 5+ (write a small local helper inside that file if needed).
3. Russian is left-to-right: wherever a template or layout checks `locale === "ar"` for direction, leave it; make
   sure nothing treats "not English" as right-to-left.
4. In `emails.test.tsx`, wherever the tests loop over or list locales, include `"ru"`; add one assertion that
   `emailLocale("ru-RU") === "ru"` and that the reset-password email rendered with `locale: "ru"` contains a Cyrillic
   character and has no `dir="rtl"`.
5. Re-run step 2's typecheck until it passes, then the tests below.

## Standards (copy; do not shorten)

Follow `AGENTS.md` rules: screens use hooks from `@academorix/api/react` only; wording from
`sport(key)` / `terminology()`; money in integer minor units; writes through `use*` mutation hooks; Uniwind
classes and theme tokens; no secrets in any file, test, log or comment; sentinel values
`sentinel-<topic>-<hex>-never-printed`. Never run any git command that writes. Never read `.env*` or
`.secrets*`. One pnpm command at a time.

## Verify (one at a time, all must exit 0)

pnpm --filter @academorix/emails typecheck
pnpm --filter @academorix/emails test
pnpm exec oxfmt --check packages/academorix/emails/src

## Report

List every file changed, the number of `ru` blocks added, and anything you could not translate.
