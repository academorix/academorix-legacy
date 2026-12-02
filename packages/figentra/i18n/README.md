# @academorix/i18n

Internationalisation for the Academorix apps. `defineLocales` takes a locale list and returns typed
keys. ICU messages are checked against those keys, and numbers, money, dates and relative times use
region-aware formatting (Hijri is optional). The package also has the RTL helpers, tenant label
overrides (the academy renames its levels, so the wording comes from the tenant), a pseudo-locale for
layout testing, React bindings for the web and native, and a check that finds catalog gaps and
hard-coded strings. The Academorix locale list and catalogs live in `src/core/definitions/` and the JSON
files; the core takes them as an argument and names no locale itself.

## Public surface

| Entry                         | What it gives                                                                                   |
| ----------------------------- | ----------------------------------------------------------------------------------------------- |
| `@academorix/i18n`            | `defineLocales`, `createI18n`, `createTranslator`, `createFormatters`, `pseudoLocalize`, RTL helpers (`isRtlLocale`, `logicalSide`, `isolate`), `scopeLabelKey`, `tenantLabelOverrides` |
| `@academorix/i18n/react`      | The i18n provider and hooks for React DOM                                                       |
| `@academorix/i18n/native`     | React Native direction and reload helpers                                                       |
| `@academorix/i18n/check`      | The catalog and hard-coded-string check (`check.config.json`)                                   |
| `@academorix/i18n/definitions`| The Academorix locale list (`defineLocales` applied) and the message key types                  |
| `@academorix/i18n/locales/*.json` | The `en`, `ar` and `ru` catalogs                                                            |

## Scripts

```bash
pnpm --filter @academorix/i18n check     # catalog and hard-coded-string check (scripts/check.mjs) + the Oversight catalogues
pnpm --filter @academorix/i18n oversight:coverage   # regenerate assets/lang/oversight-coverage.json
pnpm --filter @academorix/i18n review-pack   # native review packs: one CSV per non-native language + a README, in .generated/i18n-review (ACA-2753; git ignores it)
```

`assets/lang/<code>/oversight.json` is Oversight's own module catalogue in fifteen languages (`en` is the
source; any other language may hold part of it). `scripts/oversight-catalogs.mjs` checks each file that
exists (keys within English, same named values, valid ICU, plural categories the language has) and writes
the coverage manifest the app reads to decide which languages its picker offers. How to add a language:
`apps/academorix/docs/src/internal/standards/oversight-languages.md`.

## Test

```bash
pnpm --filter @academorix/i18n test
```
