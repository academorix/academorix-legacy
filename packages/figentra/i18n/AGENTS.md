# @academorix/i18n — agent rules

- No hard-coded user-facing string in an app. Add the key to the catalogs and run
  `pnpm --filter @academorix/i18n check`.
- The core names no locale. The locale list and catalogs live in `definitions/` and `locales/`.
- Tenant wording (level names, the academy's labels) goes through `tenantLabelOverrides`. Do not
  hard-code a level word such as "Branch" anywhere.
- Money, dates and numbers use the formatters here, not `Intl` directly in a screen.
- Keep RTL support in the logical-side helpers (`logicalSide`, `isolate`). Do not hard-code left or right.
- Never import from `services/` or `apps/`.
- Russian is a full day-one language: a `ru` value equal to English fails `check` (brand names go in
  `allowIdentical`). Terms: docs/i18n/ru-glossary.md.
- Server text: English sentences services and shared validators emit (API errors, push copy,
  validator problems) live in `locales/<lang>/server.json` (`{p0}` = an interpolated value) and
  reach the UI through `localizeServerText` (ApiError, notifications delivery, `serverText()` in
  the apps). New ones: `pnpm --filter @academorix/i18n server-text --write`, then translate ar + ru.
- Per-module catalogs (backlog 11.10, in progress): `defineMessages(ns, …)` + `createMessageRegistry()` lazy-load `locales/<lang>/<namespace>.json`; `scripts/split-catalogs.mjs --write` does the split. Until consumers move, the flat `locales/<lang>.json` stays the source of truth.

## PII

none | — | —
