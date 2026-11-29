# ACA-1381 (LANG-L06): academy sites and the editor, native read sheets

**Who reviews:** one native reader per language. Arabic and Russian first, then Hindi and Urdu, then the other ten (owner rule, 15 and 16 Nov; confirmed in the CTO comment of 26 Nov).
**What we need back:** each language's sheet with "OK / Fix" on every row and "change to" on every Fix. Also the glossary sheet of the language, done first.
**By when:** TO SET.

Read `docs/history/reviews/lang-native-read/README.md` first. It explains the columns, the flags and the rules for the reader.

## What is on the sheets

One sheet per language: `sheets/<code>.csv`, 532 rows each. Two parts, from the real sources.

| Part | Rows | Source | What it is |
| --- | --- | --- | --- |
| Site frame | 46 | `apps/sites/lib/labels.ts` (23 classic site) and `apps/sites/lib/v2-labels.ts` (23 redesigned site) | The words an academy site says itself: "Skip to content", "Main menu", "Open session", "Book". |
| Editor | 486 | App catalog keys `console.website.*`, `console.settings.website.*`, `console.onb.website.*`, `settings.item.website*`, `console.settings.domains.*` | The console website editor, the website settings and the domain settings. |

**Not on the sheets:** an academy's own content (page text, news, names, photos). That is the academy's own and is not translated by us.

## Where the translations come from

- **Arabic and Russian:** the frame from `labels.ts` and `v2-labels.ts` (the only languages the site code has today), the editor from `locales/ar.json` and `locales/ru.json`. Both are complete.
- **The twelve others, editor:** the language's own catalog `packages/figentra/i18n/locales/beta/<code>.json`.
- **The twelve others, frame:** the site code has no table for them. The sheet fills a word only when the landing dictionary has that exact English text. The `source` column says which. Otherwise it says `none yet` and the row is flagged `MISSING`.

## What is still to translate first (as generated on 26 Nov)

The reader does not read `MISSING` rows. An engineer or a translator fills them first, then the reader reads them.

| Language | Frame rows with no word | Editor rows with no word |
| --- | --- | --- |
| Arabic, Russian | 0 | 0 |
| Hindi, Urdu, French | 31 | 3 |
| Bengali, Malayalam, Filipino, Persian, Chinese (Simplified), Spanish, Portuguese (Brazil), German, Turkish | 31 | 486 |

Run `node --no-warnings docs/history/reviews/lang-l06-sites/make.mjs --lang bn` to see the current numbers. They change as catalogs change.

Other facts the reader should know:

- French has 20 rows marked `SAME`. Most are words that are spelled the same in French ("Menu", "Contact", "Page", "Pages", "Total", "Console"). The reader confirms them.
- `SiteLocale` in `packages/academorix/domain/src/site.ts` is `"en" | "ar" | "ru"` today, and the classic site frame has a table for those three only. The CTO decision (ACA-1381 comment, 26 Nov) says the engineer grows `SiteLocale` and builds the locale plumbing. These sheets do not wait for that. The reader's words go in once the plumbing exists.
- Every language ships labelled Beta until its reader signs it.

## Reading order inside a sheet

Frame first, then the editor, grouped by area (Editor > brand, Editor > publish, Settings > Domains and so on). The `where it shows` column names the file that uses the text, so the reader can open the screen and see it in place.

## After the read

```bash
node docs/history/reviews/lang-l06-sites/make.mjs --status                              # OK / Fix / open per language
node docs/history/reviews/lang-l06-sites/make.mjs --ingest returned-ar.csv --lang ar    # writes fixes/ar.json
```

Where the fixes go:

- Ids starting `console.`, `settings.` or `mobile.` go into the language's catalog file: `packages/figentra/i18n/locales/ar.json`, `ru.json`, or `beta/<code>.json`.
- Ids starting `sites.` go into `apps/sites/lib/labels.ts` (`sites.frame.*`) or `apps/sites/lib/v2-labels.ts` (`sites.v2.*`). For a language with no table yet, they go into the table the engineer adds with the locale plumbing.

## Open questions (TO CONFIRM)

- TO CONFIRM: does the owner want the redesigned-site frame (`v2-labels.ts`) read in all fourteen languages now, or only the classic frame? Both are on the sheet today.
- TO CONFIRM: right-to-left check. Arabic, Urdu and Persian also need a look at the real editor screen in a right-to-left layout. These sheets check the words, not the layout.
