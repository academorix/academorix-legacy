# Twelve more languages (Beta), translated 15 and 16 Nov 2026

Translated by the assistant on the owner's word ("translate 15 lang", 15 Nov; "ok on the 15 languages", 16 Nov), keyed
against `../en.json` of `build/integrate-2026-11-15`. Keys not in `en.json` were dropped; a missing key falls back to English.

| Code | Done | Note |
|---|---|---|
| hi, ur, fr | the whole catalogue (app, console, help, Ops, settings, marketing) | |
| es, zh-Hans, pt-BR, de, tr, bn, fil, fa, ml | the family-facing part (about 6,100 strings) | console and help deferred by the owner, 16 Nov |

Not wired: these files are inert until the build lane adds each code to the locale registry, `package.json` exports, plural
rules, fonts per script and `check.config.json`. Every language shows as Beta until a native reader has read it. The emails
(`packages/academorix/emails/src/i18n.ts`) are not translated. The whole language job is deferred by the owner (16 Nov) until
everything else is finished; these finished files are to be used as they are.
