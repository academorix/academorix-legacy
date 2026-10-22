---
name: Academorix i18n (en / ar / ru)
description: Use whenever a user-facing string is added or changed in any app, email or PDF — catalogs in en, ar and ru, RTL, tenant wording.
---
1. Read `packages/figentra/i18n/AGENTS.md` (no hard-coded strings; tenant wording via
   `tenantLabelOverrides`; formatters for money/dates/numbers; logical sides for RTL).
2. Catalogs: `packages/figentra/i18n/locales/{en,ar,ru}.json` (flat files are the source of truth until
   the per-module split lands). Add **every** key to all three; `ru` is required by the i18n test.
   Arabic must be real Arabic, not English placeholders; keep ICU placeholders identical across locales.
3. Check: `pnpm --filter @academorix/i18n check` (and its `lint`, which runs the RTL check).
4. Never a level word ("Branch") or academy name in a string; use the tenant label helpers.
5. Merging catalogs from several PRs: union by key, never drop a key, keep files sorted the way they are.
