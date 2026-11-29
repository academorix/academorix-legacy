# Native read sheets: how they work

**Who reviews:** one native reader per language (Arabic and Russian first, then Hindi and Urdu, then the other ten).
**What we need back:** the sheet with the "OK / Fix" column filled on every row, and the "change to" column filled on every Fix.
**By when:** TO SET (the owner sets it per language, in the order above).

This folder holds what the three read-sheet packs share. Each pack has its own folder:

| Pack | Issue | Folder | What the reader reads |
| --- | --- | --- | --- |
| Academy sites and the editor | ACA-1381 | `docs/history/reviews/lang-l06-sites/` | The words an academy site says itself, and the console website editor and its settings. |
| Landing dictionaries | ACA-1384 | `docs/history/reviews/lang-l09-landing/` | The public website text (about 12,500 English texts per language). |
| AI sentences, consent, eval texts | ACA-1425 | `docs/history/reviews/ai-native-read-2026-11-26/` | Arabic and Russian only. Last in the language order. |

## The fourteen languages

English is the source. The other fourteen, in reading order (owner rule, ACA-1381):

1. Arabic (`ar`), Russian (`ru`)
2. Hindi (`hi`), Urdu (`ur`)
3. Bengali (`bn`), Malayalam (`ml`), Filipino (`fil`), Persian (`fa`), Chinese Simplified (`zh-Hans`), French (`fr`), Spanish (`es`), Portuguese Brazil (`pt-BR`), German (`de`), Turkish (`tr`)

"The twelve" in the issue titles are the twelve Beta languages in steps 2 and 3. Every language except English and Arabic carries `beta: true` in `apps/web/lib/i18n/locale.ts` (`LOCALE_META`) today. A language stays labelled Beta until its reader signs it. TO CONFIRM: ACA-1384 asks for Arabic to be signed too. Arabic is not marked Beta in code today. Does the owner want it labelled Beta until the read?

## What a sheet looks like

One CSV per language. It opens in Excel, Numbers or Google Sheets (UTF-8 with a byte-order mark, so Arabic, Urdu and Hindi show correctly).

| Column | Meaning |
| --- | --- |
| `id` | The key. Do not change it. |
| `English` | The source text. |
| `current translation` | What the product says today. Empty means nothing is translated yet. |
| `flags` | Automatic hints (see below). A flag is a hint, not a verdict. |
| `where it shows` | The screen or the file that holds the text. |
| `glossary hint` | The agreed word for a brand or product term, if there is one. |
| `OK / Fix` | **Reader fills.** Type `OK` or `Fix`. |
| `change to` | **Reader fills** on every Fix: the text it should say. |
| `reader note` | Optional. Say why, or ask a question. |

Flags:

- `MISSING`: no translation yet. Not for the reader. It is translated first, then read.
- `SAME`: identical to the English. Fine for a name or a code. Otherwise untranslated.
- `PLACEHOLDER`: a `{name}` or `{{price:KEY}}` token differs from the English. Keep every token exactly.
- `TAGS`: markup or a link differs.
- `NUMBERS`: the digits differ from the English. Often fine (a number written as a word). Check it.
- `DIGITS`: non-Latin digits. The landing rule is Latin digits (1, 2, 3) only.

## Rules for the reader

- Read the meaning, then the style. Do not translate word for word.
- Brand and product names stay in Latin script (Academorix, Academorix AI, Stripe, Footbar). See the glossary.
- Keep every `{placeholder}` and every `{{price:KEY}}` exactly as it is.
- Amounts and plan names must match the English exactly.
- One word per concept. If the glossary has a word, use it. If you want a different word, mark Fix and say why in `reader note`. Do not change it only in the rows you notice.
- Arabic: Modern Standard Arabic. Add vowel marks where a word could be misread (passive verbs, possessive endings such as حصّتُكِ).
- Russian: lowercase «вы», neutral and polite.

## Glossary sheets

`docs/history/reviews/lang-native-read/glossary/<code>.csv`, one per language, three parts:

- BRAND: names that stay in Latin script.
- TERM: product words. For Arabic and Russian the approved word where a repo source gives one (`docs/standards/arabic-glossary.md`). For every language, what the app catalog already uses (the most common translation of that exact word).
- SPORT: the sport words from each sport's entry in `packages/academorix/domain/src/sports.ts`, with the Arabic and Russian overlay from `apps/web/lib/marketing/sport-terms.ts`.

The reader fills "agreed word" and "OK / Fix" **first**, before the big sheets. One agreed word per concept saves many Fix rows later.

Level words such as "Branch" are the academy's own labels (tenant labels) and are not fixed here.

## Returning a sheet and applying it

1. The reader sends the filled CSV back to the engineering lead.
2. `node docs/history/reviews/<pack>/make.mjs --ingest <returned.csv> --lang <code>` writes `fixes/<code>.json` (the 1425 pack writes `fixes.json`).
3. An engineer merges the fixes into the right file. Each pack's README says where.
4. `node docs/history/reviews/<pack>/make.mjs --status` counts OK, Fix and open rows.
5. When a language is fully read and its fixes are merged, the owner removes its Beta label (`apps/web/lib/i18n/locale.ts`). Nobody else does.

## Regenerating

Everything is generated from the real catalogs and dictionaries. Nothing is typed in by hand.

```bash
node --no-warnings docs/history/reviews/lang-native-read/make.mjs          # glossary sheets
node --no-warnings docs/history/reviews/lang-l06-sites/make.mjs            # ACA-1381 sheets
node --no-warnings docs/history/reviews/lang-l09-landing/make.mjs          # ACA-1384 sheets
node --no-warnings docs/history/reviews/ai-native-read-2026-11-26/make.mjs # ACA-1425 sheet
```

Plain Node 22.18 or newer. No install. Add `--lang ar,ru` to write fewer files.

Regenerating overwrites the sheets. Do it **before** a reader starts, never in the middle of a read. After a read, use `--ingest` on the returned copy.

## Shared files

- `lib.mjs`: language list, catalog and dictionary readers, CSV writer and reader, the flags, the glossary hints.
- `glossary.json`: the words behind the glossary sheets. Edit it, then run `make.mjs`.
