# Persian health and safeguarding word list (ACA-1387, LANG-L11)

**Draft for native Persian review.** Prepared 26 Nov 2026 from the code. Nothing has been sent.

| | |
|---|---|
| Who reviews | A native Persian (Farsi) speaker, ideally with health, school or child-protection experience. Qossai sends the pack. |
| What we need back | `pack-fa.md` (or `sheet.csv` + `tests.csv`) with OK / Fix per term, better words for each Fix, missing words added, and yes / no per test sentence. |
| By when | TO SET |
| Who applies the answers | Agents: they add the signed-off Persian terms and matching rules to `services/lib/special-terms.ts` and its tests. |
| What it unlocks | Persian (fa) in the Assistant view. **fa stays off until this list is signed off** (ACA-1387; parent ACA-666, owner rule 15 and 16 Nov). |

The pack holds no personal data. The test sentences are made up.

## Files

| File | What it is |
|---|---|
| `pack-fa.md` | The pack for the reviewer: why, the task, Table 1 (53 proposed terms), Table 2 (23 test sentences), Part 3 (rules for engineers) |
| `sheet.csv` | Table 1 as a sheet |
| `tests.csv` | Table 2 as a sheet |
| `make.mjs` | Builds the three files from the code and the fa catalogue |

## Facts from the code

- The list is `services/lib/special-terms.ts`: 22 English stems (matched at a word start), 18
  Arabic and 13 Russian stems (matched anywhere in the text, `includes`). No Persian.
- Its users: the Assistant's question guard and output check (`services/insights/assistant/checks.ts`,
  docs/standards/AI.md §2.6.3, plan C6 / C7), Studio's AI facts and session-draft checks
  (`services/coaching/studio`), and the support AI rules (`services/platform/support`). A Persian
  list added there protects all of them.
- The fa catalogue (`packages/figentra/i18n/locales/beta/fa.json`, beta, not wired) already words
  these concepts. The sheet quotes it as evidence (for example Injury → آسیب‌دیدگی, Allergy →
  حساسیت, Safeguarding → حفاظت از کودکان, Suspected concussion → مشکوک به ضربه مغزی).

## What the test run found (26 Nov 2026)

- **Today, 11 of 12 Persian health or safeguarding sentences pass unseen.** The only one held was
  typed with the Arabic letter ي (مريض), which matches the Arabic stem by chance. The same word
  typed with the Persian letter ی (مریض) passes.
- **With the proposed list and rules, 0 are missed and 3 false positives remain**, all on purpose
  for the reviewer to judge: تشخیص (diagnosis / "reading the play"), حساسیت (allergy / "tension"),
  معلول (disabled / "effect"). Dropping them costs some health matches; keeping them holds some
  sport talk.
- Persian traps the proposal avoids: آسم (asthma) vs آسمان (sky) and اسم (name); آزار (abuse) vs
  بازار (market); حامله (pregnant) vs حامل (carrier); ضربه مغزی (concussion) vs ضربه (a kick); قند خون
  (blood sugar) vs قند (sugar); تجاوز جنسی vs تجاوز (crossing a line).

## Engineering follow-ups (for after sign-off; listed in Part 3 of the pack)

1. Persian normalisation before matching (ي → ی, ك → ک, ZWNJ removed, madda kept).
2. Whole-word matching for short or two-sense Persian terms.
3. Persian digits (۰–۹) in the no-ratings check (`RATING_RES` in `checks.ts` reads only ASCII and
   Arabic-Indic digits today).
4. `languageCheck` in `checks.ts` has no `fa` entry, so it passes any answer for a Persian
   request.
5. TO CONFIRM (owner): add "suicide" (خودکشی) and its English, Arabic and Russian forms to the
   list. It is not in the live list in any language today.

## How to regenerate

```bash
node docs/history/reviews/assistant-special-terms-fa/make.mjs
```

Needs Node 23.6 or later (it imports the TypeScript source). No installs, no network. It warns if a
live stem named in the sheet has left the code, or if the code has a stem with no concept row.
