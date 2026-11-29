# Native-read review packs: Arabic, Russian and the twelve Beta languages

Draft for review. Prepared by an agent for the CTO (ACA-120, ACA-480, ACA-1385). Nothing here is sent to anyone.
No translation was written or changed by this work: every row is read from the real catalogs.

| | |
| --- | --- |
| **Who reviews** | **Arabic (ACA-120):** the Arabic reader (Qossai before Oryx, or an outside native speaker). **Russian (ACA-120, ACA-480):** an outside native Russian reader. **Twelve Beta languages (ACA-1385):** one outside native reader per language (hi, ur, bn, ml, fil, fa, zh-Hans, fr, es, pt-BR, de, tr). Names TO CONFIRM. Readers only read and mark. They do not edit files. |
| **What we need back** | The sheet CSV with **OK** or **Fix** on every row of the tiers they were given. A **Suggested text** on every Fix. For ACA-1385 and ACA-480 also: their name and the date they finished, so engineering can enter it in Ops (see `ops-record-spec.md`). |
| **By when** | TO SET (owner). ACA-1385 is decided for after the pilot starts and waits on the owner. |
| **Then** | Engineering runs `apply.mjs` on the returned sheet, opens the diff in a PR, and enters the reader's record in Ops. Only then is a language lifted from Beta. |

## The three issues

| Issue | Languages | What is in the pack | Lifts Beta? |
| --- | --- | --- | --- |
| ACA-120 (9.7) | ar, ru | App catalogs, emails, the sales deck, the website dictionary. Brand kit (985 strings) and films: **not in this repo**, see `extra/README.md`. | Arabic is already `beta: false` in the code lists (TO CONFIRM: on whose read). This pack is the written read. |
| ACA-480 (18.17) | ru | The Russian part of the ACA-120 pack, highest-risk wording first. | Yes: Russian is the one language of the first three that is still Beta (`beta: true`). |
| ACA-1385 (LANG-L10) | the twelve | Medical, safeguarding, consent and payment wording first (`priority.csv`), with the English source, the translation and a glossary. Plus the Ops record. | Yes, one language at a time. |

## What is in this folder

| File | What it is |
| --- | --- |
| `make.mjs`, `lib.mjs`, `risk.mjs`, `terms.json` | The generator. It reads the catalogs and writes the sheets. Same input gives the same output. |
| `apply.mjs` | Puts the reader's corrections back into the catalogs, emails, deck and website dictionaries. Dry run by default. |
| `shots.json` (optional, not committed until a capture exists) | Screenshot links from a capture run: `{ "shots": [ { "match": "<key, key prefix, or text in Where>", "lang": "ar", "url": "…" } ] }`. The longest match wins; `lang` is optional. |
| `sheets/<code>/tier1-…csv`, `tier2-…csv` | Arabic and Russian: tiers 1 and 2, all surfaces. |
| `sheets/<code>/priority.csv` | The twelve Beta languages: medical, safeguarding, consent and payment rows only. |
| `sheets/<code>/glossary.md` | One glossary per language: the decided words, how the catalog writes each term today, and a column for the reader's approved word. |
| `sheets/SUMMARY.md`, `sheets/SUMMARY-beta.md` | Row counts per tier and how many rows each machine flag marked. |
| `extra/` | Where the brand-kit and film strings go once they are in the repo. |
| `ops-record-spec.md` | The design of the Ops screen that records who read which language and when. |

## The sheet

One row per string. Columns, in order:

| Column | Meaning |
| --- | --- |
| Key | The id of the string. `land:…` is a website string, `deck:…` a sales-deck string, `email:…` an email string. Do not change it. |
| Tier, Risk | How careful to be. See "Tiers". |
| English | The source. |
| Current translation | What the product shows today. |
| Where it appears | The screen, email, deck slide or film, then the file. A mobile or console screen is named by its route (`mobile /consent`, `console /settings`). Blank for a key built at run time. |
| Screenshot link | Where to see the string in place. A deck row opens its slide on the live deck (`https://pitch.academorix.com/<ar or ru>/#<slide>`). An email row opens the template in the local email preview (`pnpm --filter @academorix/emails preview`, then `http://localhost:3300/preview/<template>`). A row matched in `shots.json`, or an extra row with a `shot`, links to that capture. Blank when nothing has been captured: nothing is invented. |
| Character limit | The most characters the translation should use, or blank when the text wraps freely. See "Character limits". |
| Glossary hint | The word the glossary or the catalog already uses for a term in this string. |
| Machine flags | What the script noticed. See "Flags". A flag is a question, not a verdict. |
| **Verdict (OK / Fix)** | The reader fills this: `OK` or `Fix`. |
| **Suggested text** | The reader fills this on every Fix: the full corrected text. |
| Reviewer note | Optional. |

### Tiers (read in this order)

| Tier | Risk | Why it comes first |
| --- | --- | --- |
| 1 | medical, safeguarding, consent | A mistake can hurt a child or void a consent. |
| 2 | payment, privacy, security, legal | A mistake can mislead a payer or hide a right. |
| 3 | family-facing app and shared wording | Seen by every parent and child. Not in the committed sheets: see "Make the rest". |
| 4 | console, Ops, help, marketing, settings | Staff-facing. Not in the committed sheets. |

A reader who stops after tier 1 has still read the worst wording.

### Character limits

Worked out by `charLimit` in `risk.mjs`, in this order:

| Row | Limit |
| --- | --- |
| An `extra/*.json` row with `limit` | That number (a film caption or a brand-kit field has a fixed box). |
| Email subject | 78 (what mail apps show before cutting). |
| Email preview line | 90. |
| Push notification title / body | 50 / 150. |
| Any other English of 60 characters or less with no placeholder | 1.5 × the English length + 4, at least 12. |
| Longer English, a placeholder, or text built in code | No limit: it wraps, or its length is only known at run time. |

### Flags

| Flag | Means |
| --- | --- |
| `untranslated` | The text is the same as the English (and is not on the allowed-identical list). |
| `placeholders` | A `{name}` or plural part differs from the English. This breaks the screen. `apply.mjs` refuses it. |
| `latin-words` | Latin letters in a non-Latin text, other than product names and acronyms. |
| `non-western-digits` | Digits that are not 0-9. The product uses 0-9 in every language. |
| `brand-in-arabic-script` | Academorix written in Arabic letters. It stays Latin. `apply.mjs` refuses it. |
| `latin-punctuation`, `latin-comma` | Arabic text with `?`, `;` or `,` instead of the Arabic marks. |
| `avoid:<term>` | A word the Arabic glossary rules out (for example لاعب for athlete outside a sport that says "player"). |
| `register-informal`, `register-formal` | Russian only. The string uses ты where most of the product uses вы, or the reverse. |
| `addresses-you` | The English says "you". Check gender and register. |
| `long` | Much longer than the English. It may not fit a button. |
| `over-limit` | Longer than the row's **Character limit**. Shorten it, or say in the note that the screen has room. |
| `gender-agreement` | Arabic and Russian. The English names one person through a placeholder (`{name}`, `{athlete}`, `{coach}` …), or, in Russian, speaks as "I", and the translation uses a word that fixes that person's gender (Russian согласен, присоединился, добавлен; Arabic هو، له، عنها …). The product does not know the person's gender: rewrite so it reads right for anyone, or write both forms (`согласен(а)`). |
| `vowels-possessive` | Arabic voice and film rows only (an `extra/*.json` source or row marked `voice`). A word with an attached possessive (ـك، ـكم، ـه، ـها، ـنا …) has no vowel marks. Mark every vowel in Suggested text before anyone records it (owner rule). |

## How a reader works (one page to send with the sheet)

1. Open the sheet in Excel or Numbers. It is UTF-8 with a mark, so Arabic, Cyrillic and Indic text show correctly.
2. Start with `glossary.md`. Write your approved word in the last column where the current word is wrong.
3. Go row by row. Read the English, then the translation, as a person who uses the app.
4. If it is right, write `OK`. If it is wrong or unnatural, write `Fix` and the full correct text in **Suggested text**.
5. Keep every `{placeholder}` exactly as it is. Keep Academorix, Figentra, Oversight, Footbar and PlayerCard in Latin letters.
6. Do not leave a row blank unless you did not get to it. Blank means "not read".
7. Arabic: modern standard Arabic, written first-hand, not word for word from English. Use the decided words in the glossary unless you see a real fault, and say why in the note.
8. Russian: the product speaks to the user with вы. Tell us if you disagree and why.
9. Send the file back with your name and the date you finished.

## Make the sheets (regenerate any time)

```bash
# Arabic and Russian, tiers 1 and 2, every surface this repo has
node docs/history/reviews/language-review/make.mjs

# The twelve Beta languages: medical, safeguarding, consent and payment rows
node docs/history/reviews/language-review/make.mjs --beta --risks medical,safeguarding,consent,payment

# The rest, later: tiers 3 and 4 (large: about 15,000 rows per tier per language)
node docs/history/reviews/language-review/make.mjs --lang ar,ru --tiers 3,4
node docs/history/reviews/language-review/make.mjs --beta --tiers 1,2,3,4

# One language, one surface; or list what would change without writing
node docs/history/reviews/language-review/make.mjs --lang fr --surfaces product,landing
node docs/history/reviews/language-review/make.mjs --check --lang ru
```

Sources, all read only: `packages/figentra/i18n/locales/{en,ar,ru}.json` and `locales/beta/<code>.json`;
`packages/academorix/emails/src/emails/*.tsx` (Arabic and Russian only); `apps/pitch/deck/content/academorix-sales.{en,ar,ru}.json`
(Arabic and Russian only); `apps/web/public/i18n/<code>.json` (the website dictionaries, looked up by English text);
`extra/*.json`.

Counts today (rows): see `sheets/SUMMARY.md` and `sheets/SUMMARY-beta.md`. The committed sheets are about 18 MB in all.
The Arabic and Russian sheets carry the Screenshot link and Character limit columns; the Beta `priority.csv` sheets get
them the next time they are made (`apply.mjs` finds every column by its heading, so both shapes apply).
The Beta catalogs of bn, ml, fil, fa, zh-Hans, es, pt-BR, de and tr hold only the family-facing part (about 6,100 strings);
console and help were deferred by the owner on 16 Nov (`packages/figentra/i18n/locales/beta/README.md`). Their sheets
therefore have fewer product rows than hi, ur and fr, which hold the whole catalog.

## Apply the corrections

```bash
# 1. Dry run. Prints what would change, what needs a person, and what was refused. Writes nothing.
node docs/history/reviews/language-review/apply.mjs ru returned/ru-tier1.csv returned/ru-tier2.csv

# 2. Fix what it refused (a broken placeholder, a Fix with no text), then write.
node docs/history/reviews/language-review/apply.mjs ru returned/ru-tier1.csv returned/ru-tier2.csv --write

# 3. Print the record for Ops.
node docs/history/reviews/language-review/apply.mjs ru returned/ru-tier1.csv returned/ru-tier2.csv \
  --reader "<name from the reader>" --date <date the reader finished>
```

What it checks and writes is documented at the top of `apply.mjs`. In short: it stops a row whose placeholders differ
from the English or that writes the brand in Arabic script; it warns on odd digits, avoided words, a text over the
row's Character limit, a word that fixes a person's gender, and an Arabic voice line with unmarked possessives; it writes
catalog and website-dictionary fixes directly, fixes an email or deck string only when the old text is one exact literal,
and lists anything else under MANUAL. After `--write`, run:

```bash
pnpm --filter @academorix/i18n check     # same keys, valid ICU, plural forms, hosting claims
pnpm --filter @academorix/emails test    # the email templates still render
```

The diff goes back to the issue as a PR link. The reader's name is never written into the repo: it goes into Ops.

## Lift Beta, one language at a time

Do this only when the Ops record says the reader finished every row of the agreed tiers and no Fix is open.

1. Enter the record in Ops (`ops-record-spec.md`). Until that screen exists: put the record in a comment on the issue.
2. Change the `beta` flag, in the same PR as the corrections, in every list that carries it (the parity tests fail if one is missed):

| File | What to change |
| --- | --- |
| `apps/web/lib/i18n/locale.ts` | `LOCALE_META[<code>].beta` to `false` |
| `packages/academorix/api/src/website.ts` | `WEBSITE_LOCALES` entry (`beta`) |
| `services/platform/website/locales.ts` | `SITE_LOCALES` entry (`beta`) |
| `apps/studio/env.ts` | `LANGUAGES` entry: drop `beta: true` |
| `packages/figentra/i18n/definitions/index.ts` | Russian only: drop `beta: true` (the comment points at owner decision 2026-10-18, rows 11.22 and 18.17) |
| `apps/oversight/src/lib/locales.ts` | `info()` beta test, see `docs/standards/oversight-languages.md` step 4 |

3. Run the parity tests named in ADR 0068: `apps/web/scripts/locale-table.test.mjs`, `services/platform/website/locales.test.ts`,
   `apps/operator/src/lib/website/site-languages.test.ts`.
4. Note: `docs/standards/ui.md` says no picker shows a "Beta" tag any more (owner, 19 Nov). The flag still drives the
   "Beta: a native reader has not read this language yet" note in Ops, the Studio desk grouping, and the claim the site makes.

## TO CONFIRM (questions only the owner or the reviewers can answer)

- Who the Russian reader and the twelve other readers are, and how they are paid or thanked.
- What "approved" means for a lift. **Proposed:** tiers 1 and 2 fully marked, no open Fix, plus the website dictionary sample the reader was given. The owner decides (ADR 0068: "approved by the owner's native reader").
- Whether Arabic's `beta: false` rests on a recorded read. If not, ACA-120 is the first record to enter.
- Where the 985 brand-kit strings and the film scripts are (`extra/README.md`).
- Whether outside readers agree to their name being stored in Ops (see the PII note in `ops-record-spec.md`).
- Whether tiers 3 and 4 are read before the lift or after. **Proposed:** after; tier 1 and 2 gate the lift, tiers 3 and 4 are read in the following weeks.
