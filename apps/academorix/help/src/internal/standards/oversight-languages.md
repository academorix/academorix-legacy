# Oversight languages

Oversight speaks the fifteen languages of the landing page and the console: en, ar, hi, ur, bn, ml,
fil, fa, ru, zh-Hans, fr, es, pt-BR, de, tr (`.claude/worktrees/LANGUAGES-15.md`). The code is built
for all of them; the words of thirteen are added by a translation run. This note is how a language
goes from "plumbed" to "offered", and how a new one (a sixteenth) is added.

## A language already in the list: add its words

1. Put the translated catalogue at `packages/figentra/i18n/assets/lang/<code>/oversight.json`, flat keys,
   the same shape as `en/oversight.json`. It may hold any part of English's keys. A key it lacks shows
   English.
2. `pnpm --filter @academorix/i18n oversight:coverage` regenerates
   `locales/oversight-coverage.json` (percent of English's keys per language). The language appears in
   the picker from 90%. `node packages/figentra/i18n/scripts/oversight-catalogs.mjs --missing <code>`
   lists what is still missing.
3. `pnpm --filter @academorix/i18n check` and `pnpm --filter @academorix/oversight-console lint` (`check-strings`)
   check the file: every key exists in English, the same named values (the authority's own words such
   as `{licence}` or `{Inspections}` may be left out or used, a word's form differs by language), valid
   ICU, plural categories the language really has (CLDR), the same `select` options.
4. A language is Beta in the picker until a native speaker has read it. To lift it, take the code off the
   Beta test in `info()` (`apps/oversight/console/src/functions/locales.function.ts`: `beta: code !== "en" && code !== "ar"`) and
   say who read it.
5. Never translate an authority's, academy's, office's or place's name, a person's name, a product name
   (Academorix, Oversight) or a currency code.

## A language that is not in the fifteen

1. `apps/oversight/console/src/functions/locales.function.ts`: add the code to `APP_LOCALES` with its entry in `LOCALE_INFO`
   (English name, own-script name, script, type family, plural categories, direction, whether it
   writes lower case in a sentence).
2. `apps/oversight/console/public/boot.js`: add the code to `LANGUAGES` (and to `RTL` when it runs right to
   left). `locales.test.ts` fails until the two lists match.
3. `packages/figentra/i18n/scripts/oversight-catalogs-lib.mjs`: add the code to `LANGUAGES`.
4. A new script needs a face: vendor its WOFF2 in `apps/oversight/console/public/fonts/files`, declare it in
   `public/fonts/kit-scripts.css`, name its source and licence in `public/fonts/README.md`, and give the
   language its stack, display weight and line height in `src/styles-languages.css`.
5. The authority's profile lists the code in `languages` (`packages/oversight/api`
   `fixture/authorities.ts`); report editions and the notice to academies follow that list.
6. Add the language's name to the catalogue as `oversight.language.<code>` in `en` and `ar`.

## Test it

- `VITE_OVERSIGHT_ALL_LOCALES=1 pnpm --filter @academorix/oversight-console dev` lists all fifteen and the two
  QA pseudo-locales (en-XA: accented and 35% longer; ar-XB: English laid out right to left). On a dev
  server only, `localStorage["academorix.oversight.allLocales"] = "1"` does the same.
- Check right to left (ar, ur, fa): mirrored icons, logical sides, numbers Latin. Check length with
  en-XA (and German or Malayalam once they exist): nothing cut, nothing scrolls sideways. Check Chinese
  for a script with no spaces.
