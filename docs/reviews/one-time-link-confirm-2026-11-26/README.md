# One-time link confirm page: Arabic and Russian check (ACA-2232)

Draft for review. Prepared by an agent for the CTO. Nothing here is final wording.

| | |
| --- | --- |
| **Who reviews** | Arabic: Qossai, or the native reader he names. Russian: a native Russian reader (name TO CONFIRM). |
| **What we need back** | `sheet.md` (or `sheet.csv`) with OK / Fix on every row and a "change to" text on every Fix. Reviewers only mark changes. |
| **By when** | TO SET |
| **Not a gate** | A light follow-up. It does not block ACA-2199 (CTO ruling, 24 Nov). |

## Why this page exists

An emailed link used to act on a plain open, so a mail scanner could use it up. Since ACA-2199 the
three emailed links (sign-in, email verification, delete account) show a small page with one button.
Only the button acts. The page has English, Arabic and Russian text, picked from the browser's
`Accept-Language` (the first of en, ar or ru in the list; if none, English). The Arabic and Russian were
written by an agent, not by a native speaker.

People open this page from an email, on a phone, often once. The delete page asks for a permanent
action, so the words need to be clear.

## Files

| File | What it is |
| --- | --- |
| `sheet.md` | The sheet: 11 strings, English / Arabic / Russian side by side, the line in the code, OK / Fix, change to. |
| `sheet.csv` | The same, for a spreadsheet. |
| `make.mjs` | Regenerates both from `services/platform/identity/one-time-links.ts`. Run `node docs/reviews/one-time-link-confirm-2026-11-26/make.mjs` from the repo root. |
| `hints.json` | Hand-kept notes (screen context, questions, vowelled possessives). Edit this, not the sheet. |

## The strings

All 11 are in `services/platform/identity/one-time-links.ts`:

- `WORDS`: a title and a button for each of the three links (`magic-link`, `email-verification`, `delete-user`).
- `NOTE`: the one sentence above the button, the same on all three pages.
- `NOTICES`: two pages with no button, shown instead of the button page:
  `other-browser` (the link was opened in a different browser than the one that asked for it) and
  `spent` (the link was already used or has expired).

Not on the sheet, on purpose: the JSON `message` texts the same file sends to the app (for example
"this link works only in the browser where it was requested"). The app reads the `code` and shows its
own words from the app catalogue. They are never shown on this page.

## How to review

1. Read each row with its "screen / context": it says when a person sees it.
2. Write OK, or Fix and the new text in "change to". Keep the text short; the page is small.
3. Answer any "question" in the same cell.
4. Arabic: the column "AR possessives vowelled (proposal)" gives the fully vowelled form of words with an
   attached pronoun (بَرِيدِكَ, حِسَابِكَ, حِسَابِي), as the owner's rule asks. An agent wrote them.
   Qossai confirms or corrects. TO CONFIRM: masculine address (كَ) as the house choice, or neutral wording?
5. Arabic glossary (`docs/standards/arabic-glossary.md`): sign in = تسجيل الدخول. The page text must
   use it for the sign-in button.

## After the review

A text-only light-lane change (one read plus checks) edits the `WORDS`, `NOTE` and `NOTICES` constants.
It then runs the identity tests (`services/platform/identity/one-time-links.test.ts`, which pins the
`lang="ar" dir="rtl"` page). The page does not use the i18n catalogues, so the i18n check does not apply.
No code logic changes.
