# @academorix/i18n — agent rules

- No hard-coded user-facing string in an app. Add the key to the catalogs and run
  `pnpm --filter @academorix/i18n check`.
- The core names no locale. The locale list and catalogs live in `src/core/definitions/` and `assets/lang/`.
- Tenant wording (level names, the academy's labels) goes through `tenantLabelOverrides`. Do not
  hard-code a level word such as "Branch" anywhere.
- Money, dates and numbers use the formatters here, not `Intl` directly in a screen.
- Keep RTL support in the logical-side helpers (`logicalSide`, `isolate`). Do not hard-code left or right.
- Never import from `services/` or `apps/`.
- Per-module catalogs (backlog 11.10, in progress): `defineMessages(ns, …)` + `createMessageRegistry()` lazy-load `assets/lang/<lang>/<namespace>.json`; `scripts/split-catalogs.mjs --write` does the split. Until consumers move, the flat `assets/lang/<lang>.json` stays the source of truth.

## PII

none | — | —
