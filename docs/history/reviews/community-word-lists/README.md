# Community word lists: native review (ACA-964, COM-6)

**Draft for native review.** Prepared 26 Nov 2026 from the code. Nothing has been sent.

| | |
|---|---|
| Who reviews | Three native speakers, one per language: English, Arabic (Gulf first), Russian. Each should know how children, teens and parents write in chats. Qossai sends the packs. |
| What we need back | Each reviewer returns their pack with the reviewer columns filled in: keep / remove / change per term, add / drop per proposal, new terms, and yes / no per test sentence. |
| By when | TO SET |
| Who applies the answers | Agents. They change `filter.ts` and `community.test.ts`, then re-run `make.mjs`. |
| What it unlocks | Decision CD-23: the community filter may go on for an academy writing in Arabic or Russian only after the owner's native read of these lists (`docs/specs/055-academy-community/decisions.md`, gate item 6; `docs/policies/dpia-academy-community.md`). |

No money is paid and no terms are accepted by us in this process (CTO note on ACA-964). The packs
hold no personal data: no list holds a person's or a child's name, and the test sentences are made
up.

## What to send

| Language | Send this file | Or these sheets |
|---|---|---|
| English | `pack-en.md` | `terms-en.csv`, `tests-en.csv` |
| Arabic | `pack-ar.md` | `terms-ar.csv`, `tests-ar.csv` |
| Russian | `pack-ru.md` | `terms-ru.csv`, `tests-ru.csv` |

Each pack explains the task in its first screen. The one-line instruction is:
"Mark each term keep, remove or change, and add anything missing, including common spellings,
dialect and transliteration."

## What is in each pack

1. **The list as it is in the code**, one row per term: term, English meaning (Arabic and Russian),
   category, proposed severity, what the code does today, known false-positive risk, and two
   reviewer columns. Arabic adds the drafter's reading with vowels where the meaning depends on
   them (marked TO CONFIRM), and every non-English term shows the normalised form the filter
   really compares.
2. **Proposed additions**: a few terms the drafter thinks are missing. Not in the code.
3. **20 test sentences** that check for false positives: names, place names, everyday words and
   normal sport or admin sentences. The script runs each one through the real filter and shows
   the result today.

## What the code does (facts, from `filter.ts`)

- Source: `COMMUNITY_BUILT_IN_TERMS` in `packages/academorix/domain/src/community/filter.ts`.
  Today: English 38 terms, Arabic 94, Russian 102.
- Every match has the same effect: the post or comment is **held for a moderator**. There is no
  severity in the code. The severity column is a proposal, for a later choice such as "high holds
  and alerts the safeguarding lead".
- Matching is on normalised text, whole word or whole phrase. Details are in each pack.
- Contact details (phone, email, link, @handle) are a separate check (`communityContactDetails`)
  and are not part of this review.

## What the test run found (26 Nov 2026)

Run `node docs/history/reviews/community-word-lists/make.mjs` to refresh these numbers.

| Language | Test sentences held today | Of those, clear false positives |
|---|---|---|
| English | 7 of 20 | 1: "Rain may retard the drying of the pitch" (`retard` as a verb) |
| Arabic | 9 of 20 | 2: the English name Nick written نيك; Persian "هیچ کس" ("nobody"), because the filter maps Persian ک to ك and کس is on the list |
| Russian | 8 of 20 | 0 |

The other held sentences use a list phrase in an innocent context ("our secret weapon", "what's
your number on the team shirt", "رقم هاتفك مطلوب في نموذج التسجيل", "наедине с мячом"). Holding them
may be the right trade for a children's community; the reviewers decide.

Points for the owner, not for the reviewers:

- **Persian text and كس.** If Persian-speaking families use the community, every "هیچ کس" (nobody)
  and "کسی" (someone, if a wildcard were added) is held. Options: drop كس from the built-in list and
  keep the longer forms (كسمك, كس امك, كس اختك), or skip the ک → ك mapping for this one term. TO
  CONFIRM with the Arabic reviewer.
- **نيك.** The same spelling is the name Nick. Options: keep it (a coach named Nick gets held
  posts), or keep only the verb forms with endings (انيك*, ينيك*, تنيك*).

## How to regenerate

```bash
node docs/history/reviews/community-word-lists/make.mjs
```

Needs Node 23.6 or later (it imports the TypeScript source directly). No installs, no network.
The glosses, vowel readings, categories, proposals and test sentences live in `make.mjs`; the terms
always come from the code. A term with no gloss shows "TO SET".
