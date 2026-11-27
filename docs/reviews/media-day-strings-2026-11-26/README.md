# Media day: English, Arabic and Russian strings, and their tests (ACA-1133, MD-13)

Draft for review. Prepared by an agent for the CTO. The Media day screens are not built, so there are
no strings to review yet. This folder is the plan, the tools and the checks, ready for the day they are.

| | |
| --- | --- |
| **Who reviews** | Arabic: Qossai (native reader). Russian: a native Russian reader (name TO CONFIRM). The owner writes no wording. |
| **What we need back** | For each screen: the two sheets with OK / Fix on every row and a "change to" text on every Fix. |
| **By when** | TO SET (when the first Media day screen is ready for review) |
| **State** | Nothing is built; the owner lane stays "needs the owner" only for the privacy sign-off below. |

## What we know from the repo

- Media day is a console area with these screens (`docs/plans/console-revamp-map-2026-11-16.md`, row R1-87):
  `MediaDayMap`, `MediaDaySetup`, `MediaDayTeam` (team sets), `MediaDayReview`, `MediaDayApp` (the app page
  in Apps), and `MediaDayFamily` in the family phone app (not in the console lane).
- It has no service yet. It is "built and kept switched off until its privacy assessment is signed". No
  child's photo is processed outside the UAE (same map; PII table in `AGENTS.md`).
- The landing page already has a "Media day portraits" chip marked "Coming", in Arabic and Russian
  (`apps/web/lib/marketing/content/{ar,ru}/land/tours-run.ts`). Those two texts are the starting words below.
- TO CONFIRM: the exact behaviour of each screen. This draft invents none; it lists the kinds of string
  each screen needs and the checks they must pass.

## How the strings are made (the build lane's job, per screen)

1. In the same change as a screen, add the English keys, the Arabic draft and the Russian draft to
   `packages/figentra/i18n/locales/{en,ar,ru}.json`. The i18n check requires all three, so there is no
   per-key English fallback in the repo today. TO CONFIRM: the CTO's comment on ACA-1133 says "fall back per
   key to English and mark the language as drafted"; the code has a `beta` flag per language in
   `packages/figentra/i18n/src/core/define-locales.ts` but no per-key "drafted" marker. Decide before the
   first screen whether Media day needs one.
2. Key names: `console.mediaDay.<screen>.<what>` for the console and `mobile.mediaDay.<what>` for the phone,
   like the existing `console.athletes.rosters.*` and `mobile.walletPass.*`. TO CONFIRM with the CTO if the
   area name differs (the checks read these two prefixes; change `--prefix` or the default in `make.mjs`).
3. Words come from the glossary below and `docs/standards/arabic-glossary.md`. A sport's own terms
   (`terminology()` in `@academorix/domain`) win inside that sport's screens. No sport word in shared text.
4. No words in pictures (owner rule, 19 Nov): every word is a catalogue key, and RTL is checked
   (logical sides, `isolate` for numbers and Latin names; `packages/figentra/i18n/AGENTS.md`).
5. Run `node docs/reviews/media-day-strings-2026-11-26/make.mjs --check`, then without `--check` to write
   the two sheets. Send the sheets to the reviewers.

Each screen needs strings for these parts. Tick them in the screen's change:

| Part | Note |
| --- | --- |
| Title, subtitle, description | One term for Media day everywhere. |
| Empty state and "why" | Says what to do next. |
| Loading and error | The error says what to do. |
| Buttons and links | Verbs; one word for each action across screens. |
| Field labels, hints, validation | Numbers and dates go through the formatters, never typed in a string. |
| Plural messages | Russian needs one / few / many / other; Arabic needs one / two / few / many / other. |
| Accessible labels | Every pressable has one; colour is never the only signal. |
| Consent and privacy line | Photos of children are special-category data. Use the existing consent words (below). Never a child's full name or a photo detail in a notification. |
| "Switched off" state | The screens stay off until the privacy assessment is signed. Whether a "Coming" tile shows is the server catalogue's answer (console map, section 3). |

## Starting words (not reviewed for Media day)

From existing texts in the repo. They are `glossarySeed` in `hints.json`, and `make.mjs` prints a seed hint
on any row whose English contains the term.

| English | Arabic | Russian | Source |
| --- | --- | --- | --- |
| media day | يوم التصوير | день съёмки | the landing chip; not reviewed |
| portraits | صور | портреты | the landing chip |
| photos and video | الصور والفيديو | Фото и видео | `console.athletes.consent.photo` |
| photo consent | موافقة الصور | согласие на фото | `console.apps.streaming.how1`, `mobile.labels.documentType.photoConsent` |
| team | فريق | команда | `console.athletes.rosters.*` |
| roster | قائمة | состав | `console.athletes.rosters.*` |
| athlete | رياضي (not لاعب) | спортсмен | glossary; `console.athletes.rosters.*` |
| guardian | ولي الأمر | TO CONFIRM: опекун or родитель | glossary; the Russian catalogue uses both |
| front desk | مكتب الاستقبال | TO CONFIRM: ресепшен or стойка регистрации | wallet strings use both |

Reviewers: please decide the Russian rows marked TO CONFIRM, and say if "يوم التصوير" / "день съёмки" is the
right name for the product area. The answers should go into a Russian glossary (none exists in the repo)
and into `docs/standards/arabic-glossary.md`.

## The checks (tests)

`make.mjs --check` runs these on every key under the Media day prefixes, and exits 1 on a problem:

1. English, Arabic and Russian all have the key.
2. The same `{named values}` in all three.
3. Plural messages carry the categories each language needs.
4. Arabic glossary rows that can be checked by text: Academorix in Latin script, athlete is رياضي (not لاعب
   unless the key is listed in `hints.json` `allowPlayerWord`).
5. No Arabic letters in Russian, no Cyrillic in Arabic.
6. No text identical to English unless the key is listed in `hints.json` `sameAsEnglish`.
7. No key or text that looks like a picture or markup with words in it.

The same checks were run on the wallet keys (175 keys) to prove the script works. They found only the
two brand names "Apple Wallet" and "Google Wallet", which are Latin on purpose.

`media-day-strings.test.ts.txt` is a vitest template that runs `make.mjs --check --json`, so the test and
the script share one rule set. The build lane renames it to a real test file with the first screen and
removes its "no keys yet" escape in the same change. Rendering checks (RTL layout, long Russian words not
cut off, dark and light) belong to each screen's own test and the device checklist
(`docs/standards/device-checklist.md`).

## Files

| File | What it is |
| --- | --- |
| `make.mjs` | The sheet generator and the checker. `--check`, `--json`, `--prefix` are described in its header. |
| `hints.json` | Screens map, per-key notes, allowed exceptions, starting words. Edit this, not the sheets. |
| `sheet-ar.md`, `sheet-ru.md`, `media-day-strings.csv` | The sheets. Empty today (header and one line). Regenerated by `make.mjs`. |
| `media-day-strings.test.ts.txt` | The test template. |

## Before any of it ships

- The privacy assessment for Media day must be signed first. No document for it exists in `docs/policies`
  yet (TO CONFIRM: who writes it; the DPO signs). The strings do not change that gate.
- Arabic reviewer: the "possessives vowelled" column needs full vowels on words with attached pronouns
  (owner's rule, 10 Nov). The build lane or the agent fills `arVowelled` in `hints.json` for each such key.
