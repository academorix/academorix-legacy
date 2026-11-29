# Wallet pass wording: Arabic and Russian review (ACA-1901, y-05)

Draft for review. Prepared by an agent for the CTO. Nothing here is final wording.

| | |
| --- | --- |
| **Who reviews** | Arabic: Qossai (native reader). Russian: a native Russian reader (name TO CONFIRM; Qossai or the CTO names one). |
| **What we need back** | The two sheets with the "OK / Fix" column filled in and a "change to" text on every Fix. Nothing else. Reviewers only mark changes; they do not rewrite the screens. |
| **By when** | TO SET |
| **Not a gate** | This is a follow-up. It does not block boarding (Linear ACA-1901). |

## What is in this folder

| File | What it is |
| --- | --- |
| `sheet-ar.md` | For Qossai. English, current Arabic, Arabic possessives fully vowelled (agent proposal), glossary hint, OK / Fix, change to. |
| `sheet-ru.md` | For the Russian reader. English, current Russian, hint, OK / Fix, change to. |
| `wallet-pass-wording.csv` | Every column of both sheets, plus where each string is in the code and character counts, for a spreadsheet. |
| `make.mjs` | Regenerates the three files above from the real catalogues. Run `node docs/reviews/wallet-pass-wording-2026-11-26/make.mjs` from the repo root. |
| `hints.json` | The hand-kept notes (screen context, vowelled possessives, questions). Edit this, not the sheets. |

The sheets hold 110 strings, read from `packages/figentra/i18n/locales/{en,ar,ru}.json` and from
`services/platform/wallet/domain.ts`:

- 63 `mobile.walletPass.*`: the pass card (front), its sheets, buttons, states and the privacy promise.
- 33 `mobile.walletTicket.*`: the trial and event ticket (front and back), because it sits in the same
  Wallet screens and shares the words "Wallet", "front desk" and "cancelled".
- 11 console strings (`console.brand.r148.pass.*`, `console.brand.r148.desk.*`): the pass preview in Brand.
- 3 labels printed on the real Apple / Google pass (`LABELS` in `domain.ts`: description, member, academy).

The pass card has a front only. The membership pass has no back side in the code; the "Front / Back"
switch exists only on tickets (`mobile.walletTicket.side.*`).

The child's first name, the academy name and the date are data, not words. They are not on the sheets.

## How to review

1. Open your sheet. Read each row with the "screen / context" column: it says where the family sees it.
2. Write OK, or write Fix and the new text in "change to". Keep every `{name}`, `{date}`, `{count}` and
   other `{...}` value in the text. Do not translate them.
3. The "limit" column is a fact from the code. "1 line, then cut off" means the screen shows one line
   and cuts the rest, so a longer text loses its end. "no line limit set in code" means the text wraps.
   Real lock-screen limits are set by Apple and Google (TO CONFIRM from their docs).
4. Read the "glossary / question" column. A question there is for you to answer, in the "change to" cell.
5. Send the file back. A text-only light-lane change then applies your fixes (one read plus checks).

## Arabic: vowels

The owner's rule: Arabic carries full vowels on any word with an attached pronoun, because speech tools
and readers guess the ending wrong (see the 10 Nov ruling on "أكاديميتك"). The Arabic sheet has a column
"possessives, fully vowelled (proposal)" for every string that has such a word, or a verb ending addressed
to the reader. The agent wrote these. Qossai confirms or corrects them. Two points to decide:

- The app addresses the reader as masculine (طِفْلِكَ). TO CONFIRM: is that the house choice for all
  strings, or should the text be neutral where it can be?
- Verbs addressed to the reader (اِسْأَلْ, أَزَلْتَ) have the same gender question.

The app screens show the catalogue text unvowelled, as is normal on screens. The vowelled forms are for
checking the reading, and for any recorded or spoken version. They are not applied to the catalogue
unless Qossai says so.

## Open questions the code cannot answer

1. **The "Wallet keeps it" line.** The ruling asks to shorten a "Wallet keeps it" line. No such line is
   in the catalogue on this branch, and a test forbids it (`apps/mobile/components/wallet/followups-g4.test.ts`:
   the "added" words must promise nothing about where Wallet keeps the pass). TO CONFIRM with the CTO which
   line the ruling meant. The nearest lines are `mobile.walletPass.added.body`,
   `mobile.walletPass.added.newPhone` and `mobile.walletPass.inApp.body` (the longest). Review those
   as they are; if the line is found elsewhere, add it to `hints.json` groups and re-run `make.mjs`.
2. **Length limits.** The code sets only `numberOfLines` on the pass card. Apple and Google limits for the
   real pass labels are TO CONFIRM.
3. **Russian glossary.** The repo has an Arabic glossary (`docs/standards/arabic-glossary.md`) and none
   for Russian. The term table below shows what the catalogue says today. The Russian reader decides
   each term; the answer should then be added to a Russian glossary.

## Terms used today (from the catalogues on this branch)

| English | Arabic now | Russian now | To decide |
| --- | --- | --- | --- |
| pass (membership) | بطاقة (glossary has no row) | карта / карта участника (one string says "пропуск") | RU: "карта" everywhere? |
| ticket | تذكرة | билет | none |
| Wallet (the phone app) | المحفظة (glossary), "Apple Wallet" in Latin | "Wallet" in Latin; the console says "кошелька" | RU: one term across phone and console |
| guardian | ولي الأمر (glossary) | "опекун" (about 223 strings in the Russian catalogue) and "родитель" (about 41) | RU: which word, and is "опекун" right for a parent? |
| front desk | مكتب الاستقبال | "ресепшен" on the pass sheet, "стойка регистрации" on the ticket | RU: one term |
| academy | الأكاديمية | академия | none |

## What the tests already pin

`apps/mobile/components/wallet/pass-wording.test.ts` checks, in all three languages: no text promises a
character or programme the server does not send, no text promises a gate reader, a gate scan or instant
removal, and the Apple "ready" body names no Wallet sheet. Fixes must keep those tests green. A fix that
adds one of the forbidden ideas will fail `pnpm --filter @academorix/mobile test`.

## Rules the fixes must follow

- The pass shows the child's first name only, never a surname, photo, date of birth or medical detail
  (owner decision, 18 Nov). Do not change the meaning of the `carries.*` lines.
- No words baked into pictures; every word stays a catalogue key (owner rule, 19 Nov).
- Arabic uses the glossary: wallet = المحفظة, guardian = ولي الأمر, check-in = تسجيل الحضور
  (not تسجيل الدخول), session = حصة.
- Wording is sport-agnostic. Do not add a sport word.

## After the review

The CTO's light lane applies the fixes to `packages/figentra/i18n/locales/ar.json` and `ru.json` (and the
three `LABELS` in `services/platform/wallet/domain.ts` if those change), runs
`pnpm --filter @academorix/i18n check`, and records who read the text. Until then the text stays as it is.
