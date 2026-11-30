# Arabic review pack: console, mobile and family pages (ACA-698)

One review pass of the Arabic screens, done before Oryx goes live. The pack is a draft for an outside
native reviewer: it sends nothing and writes nothing outside this folder.

## Amendment, 30 Nov 2026 (ACA-2872 r6 and r7, owner-approved)

`sheet-ar.csv` records the strings as they were when the sheet was made, and a reviewer may hold a
copy. Three of its rows quoted AI wording that has since changed: `console.assistant.notice.to` (r6, 30 Nov), `mobile.safety.consentKind.ai.description` and `mobile.safety.consentKind.ai.descriptionSelf` (r7, 30 Nov). The
live English, Arabic and Russian no longer name a model and no longer say "if Academorix switches to it"
(nothing else changed). The rows are left as they are, as history; the next run of `make.mjs` writes the
new text, and the new Arabic is in `docs/policies/ai-consent-texts.md` (A1 and "A2 and A2a,
model-neutral"), marked DRAFT for native read. A reviewer who marks one of those three rows reviews the
new text, not the row.

## What is here

| File | What it is |
| --- | --- |
| `sheet-ar.csv` | The sheet. Every Arabic string the console, the mobile app and the family-facing pages show, beside its English source, with the screen or route, the file, the maximum length and three flags: consent text, new since 19 Nov (or changed), machine-made. Two columns link RTL screenshots (desktop, 375 px). Generated: do not edit by hand. |
| `SUMMARY.md` | Row counts per surface and flag, and the list of key screens with their capture state. Generated. |
| `screens.json` | The key staging screens to capture in Arabic, right to left, at 1440 x 900 and 375 px, with the demo persona for each. Hand-kept. |
| `shots.json` | Optional, committed only once captures exist: `{ "shots": [ { "screen": "<Screen or route, as the sheet spells it>", "desktop": "<url>", "phone": "<url>" } ] }`. A capture links every row of its screen. |
| `make.mjs` | Writes `sheet-ar.csv` and `SUMMARY.md`. |
| `fix-rows.mjs` | Turns the reviewer's returned sheet into fix rows. |

## Regenerating the sheet

```bash
node docs/review-packs/arabic-screens/make.mjs            # write sheet-ar.csv and SUMMARY.md
node docs/review-packs/arabic-screens/make.mjs --check    # print the summary, write nothing
node docs/review-packs/arabic-screens/make.mjs --since 2026-11-19 --tracker /work/state/i18n-tracker
```

It reads the en and ar catalogs, the desktop menu strings, the family pages of the website, the academy
website labels and the routes of the console and the app; `--since` sets the baseline for "new" and
"changed" (the newest ancestor of HEAD committed before that date); `--tracker` reads the translation
tracker, so a string a person has reviewed or approved is not flagged machine-made. Same input gives the
same output. Rerun it after the catalogs change or after `shots.json` gains captures, and commit the
sheet and summary together. The flags and length limits are the ones of the ACA-120 pack
(`docs/reviews/language-review/risk.mjs`).

## Who reviews it, and how

The native Arabic reviewer (for example Qossai) reads the sheet with the screenshots beside it and fills
three columns, nothing else:

- **Mark (OK / Wording / RTL / Cut-off)**: OK, or one or more of Wording, RTL, Cut-off. Blank means not read.
- **Suggested text**: the full corrected Arabic, for every Wording mark.
- **Reviewer note**: what is wrong on screen, for an RTL or Cut-off mark.

The returned sheet is turned into fix rows:

```bash
node docs/review-packs/arabic-screens/fix-rows.mjs <returned-sheet.csv> [--out <dir>]
```

Every mark becomes one fix row (`fix-rows.csv`, `fix-rows.md`). Wording fixes with usable text also land
in `wording-for-apply.csv`, which `docs/reviews/language-review/apply.mjs ar <file>` writes back to the
catalogs (dry run first, then `--write`). A refused row (a Wording mark without text, changed
placeholders, Academorix in Arabic script) stays a fix row and is never applied. The tool never writes to
Linear.

## Privacy

The sheet holds product strings only. Screenshots are taken with the staging demo personas; no real
person, child or academy appears in the pack.
