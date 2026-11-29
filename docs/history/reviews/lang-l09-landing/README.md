# ACA-1384 (LANG-L09): landing dictionaries, native read sheets

**Who reviews:** one native reader per language. Arabic and Russian first, then Hindi and Urdu, then the other ten (owner rule).
**What we need back:** each language's sheet with "OK / Fix" on every row and "change to" on every Fix. The language's glossary sheet is done first.
**By when:** TO SET. The reader starts only after the translation delta (below) is merged for that language.

Read `docs/history/reviews/lang-native-read/README.md` first. It explains the columns, the flags and the rules for the reader.

## What is on the sheets

The public website is translated by dictionaries. Each is a file `apps/web/public/i18n/<code>.json`: `{ "strings": { "<English text>": "<translation>" } }`. The English text is the key.

One sheet per language: `sheets/<code>.csv`, 12,461 rows each. The rows are the current English texts of the site, in six groups. The `part` column says which. Read in this order, because the first groups carry the most risk:

| Part | Rows | What it is | Reader note |
| --- | --- | --- | --- |
| 1 safety and trust | 1,036 | Safeguarding, trust and verification pages | Keep the meaning exact. A claim must stay as strong as the English, no stronger. |
| 2 legal | 459 | Terms, privacy, data processing, cookies | Counsel owns the meaning. The reader checks the language only. |
| 3 pricing and plans | 2,184 | Pricing, add-ons, founding offer | Money. Amounts and plan names match the English exactly. |
| 4 `<page name>` | 8,707 | Every other page, one part per page (home, modules, roles, sports and so on) | |
| 5 unplaced | 75 | Text no content file holds as one piece (built in code or joined) | |

Rows with no translation (`MISSING`) are at the end of the sheet.

## How "the current English" is decided

`apps/web/scripts/locale-parity.test.mjs` keeps the Arabic dictionary equal to the English the site renders. So the generator takes the Arabic key set as the current English. `gen-dictionary-assets.mjs --check` keeps `ar.json` and `ru.json` equal to their TypeScript in `apps/web/lib/marketing/content/{ar,ru}`.

Caveat: the parity test lets a versioned legal document go untranslated until its translation is final (`translationFinal`). So the Arabic key set can miss English that exists only in such a document, and can hold English the site no longer shows. The numbers below are a close estimate, not a proof.

The exact export is `apps/web/scripts/land-i18n-missing.mjs`. It needs `pnpm install` (it imports the workspace packages), which this draft did not run. TO CONFIRM: an engineer runs it once after `pnpm install` and checks that its missing list matches the numbers below.

## What is not ready to read yet (as generated on 26 Nov)

| Language | Dictionary entries | Current English with no translation | Entries for English that no longer exists |
| --- | --- | --- | --- |
| Arabic | 12,461 | 0 | 0 |
| Russian | 12,409 | 52 | 0 |
| The twelve others | about 10,590 each | 2,154 | about 283 each |

- **No translation:** the translation delta. It is translated and merged first (`land-i18n-missing.mjs` to export, `land-i18n-assemble.mjs` to merge). Then the sheet is regenerated and the reader starts. Reading a sheet with 2,154 gaps wastes the reader's time.
- **Dead entries:** `dead-keys.csv` lists every English text a dictionary holds that the current English no longer has: 284 distinct texts. Most are older wording of a text that now reads differently (the new wording is in the missing list). They are removed in the same change as the delta. TO CONFIRM: the engineer checks each against the exact export before deleting.
- **Russian, 52 texts:** Arabic has them, Russian does not. Find them with `--lang ru`: they are the `MISSING` rows.
- **Titles with an accent word:** Arabic and Russian carry 286 `marks` (the lime accent word of a title). The twelve do not (their `marks` are empty and the loader derives the mark). No sheet row for them. TO CONFIRM: does a reader need to see the derived marks on the real page? That is a screen check, not a sheet.

## Flags specific to this pack

- `NUMBERS` is common in Arabic and Russian: they often write a number as a word, or drop a "1". The reader checks that the meaning of each number is right.
- `SAME` is common in French, Filipino, German and Turkish. Many are names, codes or words spelled the same. The reader confirms them.
- Dictionaries must use Latin digits (1, 2, 3). The checker `land-i18n-missing.mjs --check` enforces it. A `DIGITS` flag is a real error.

## After the read

```bash
node docs/history/reviews/lang-l09-landing/make.mjs --status                             # OK / Fix / open per language
node docs/history/reviews/lang-l09-landing/make.mjs --ingest returned-hi.csv --lang hi   # writes fixes/hi.json
```

`fixes/<code>.json` is `{ "<English>": "<change to>" }`, the dictionary's own shape.

- For `ar` and `ru`: merge into the TypeScript under `apps/web/lib/marketing/content/<code>/`, then run `node apps/web/scripts/gen-dictionary-assets.mjs`.
- For the twelve: merge into `apps/web/public/i18n/<dict>.json` under `strings` (or feed the fixes through a run folder and `land-i18n-assemble.mjs`), then run `node --test apps/web/scripts/land-i18n-assemble.test.mjs`.

## The Sanity import (not part of the read)

The CTO decision (ACA-1384 comment, 26 Nov) is: bring the dictionaries to the current English, run the full Sanity import in the **staging** dataset, remove the dead keys. The production import is raised later as a separate "Owner step:" when the staging run is clean.

Facts from `docs/adr/0068-landing-languages.md`:

- `pnpm --filter @academorix/studio seed` writes one `landing-<code>-full.ndjson` per non-English language from the same dictionaries the site renders, then `landing-translation-metadata.ndjson` (imported last with `--replace`).
- The seed fails only on a broken placeholder or price token in a Beta language.
- The owner runs the imports.

The reader's fixes go into the dictionaries **before** the seed, so one import carries them.

## Size

The sheets are large: about 3 MB per language, 43 MB for fourteen. Regenerate rather than store copies. If the repository should not hold them, add `docs/history/reviews/lang-l09-landing/sheets/` to the ignore list and hand the readers their file directly: `node --no-warnings docs/history/reviews/lang-l09-landing/make.mjs --lang hi`.
