# Printer proof of the brand colours (ACA-121)

Volt, the Academorix accent, is outside the CMYK gamut. This pack gets it, and the other brand colours, onto
paper before anything is printed: a one-page proof sheet for the printer, a draft email asking for a wet
proof on coated and uncoated stock, and a pick form, one line per colour. It is a draft for outside
reviewers: it sends nothing and writes nothing outside this folder.

## What is here

| File | What it is |
| --- | --- |
| `proof-sheet.pdf` | The sheet. A4, 3 mm bleed, one row per colour: our CMYK build, the Pantone candidates as spot inks (one plate each), the screen value. A process control strip at the foot. Generated. |
| `colours.json` | The input, hand-kept: each colour's token, CMYK build (coated) and Pantone candidates. Volt's are the decided ones, 802 C first, then 801 C and 375 C; the rest are marked "to confirm". |
| `colours.md` | The same colours as a table, with the screen hex and whether it is inside sRGB. Generated. |
| `pick-form.csv` | One line per colour for the reviewer: coated pick, uncoated pick, whether the CMYK build is good on each stock, a note. Generated blank. |
| `printer-email.md` | The draft email to the printer. |
| `make.mjs` | Writes the sheet, the table and a blank pick form. |
| `make.test.mjs` | Checks for `make.mjs` (`node --test`). |

The OKLCH value of each colour is read from `packages/academorix/brand/tokens.css`, so the screen hex on the
sheet follows the brand definition. The text is set in Barlow (OFL 1.1), taken from the invoice PDF fonts
(`services/money/commerce/pdf/font-data.ts`) and embedded in the PDF.

## Regenerating, and making it PDF/X-4

```bash
node docs/history/review-packs/printer-proof/make.mjs            # draft sheet, colours.md, blank pick form
node docs/history/review-packs/printer-proof/make.mjs --check    # print the colours, write nothing
node docs/history/review-packs/printer-proof/make.mjs --icc PSOcoated_v3.icc --condition FOGRA51 --condition-info "PSO Coated v3"
node --test docs/history/review-packs/printer-proof/make.test.mjs
```

PDF/X-4 needs the printer's CMYK output profile embedded as the output intent. No profile is kept in this
repository, so the committed sheet is a **draft**: it is PDF/X-4 in every other respect (PDF 1.6, trim and
bleed boxes, embedded fonts, CMYK and spot colour only, XMP metadata, `Trapped` false), and its header says
it is a draft. Once the printer names its print condition (question 4 of the email), get that profile (for
FOGRA51 the free ECI profile PSO Coated v3), run `make.mjs --icc` with it and send that file. Do not commit
the profile. `make.mjs` refuses an RGB or display profile.

Rerunning `make.mjs` leaves a filled-in `pick-form.csv` alone; `--force` overwrites it.

## Who reviews it, and how

1. **The printer** gets the email and the sheet, and returns wet proofs of the CMYK builds and the Pantone
   candidates on a coated and an uncoated stock, with their advice on Volt and their print condition.
2. **Qossai** compares the proofs under D50 light against the screen and fills in `pick-form.csv`: the
   Pantone pick for coated and for uncoated, Yes or No for each CMYK build on each stock, a note, his name
   and the date. Blank means not decided.
3. The picks then go into the brand definition (a separate change); this pack does not edit the brand.

A note for the printer and the reviewer: the Pantone guide lists 801 C as a fluorescent blue, not a green.
It stays on the sheet as decided, and the email asks the printer to confirm it.

## Privacy

The pack holds colour values and product text only. The email has placeholders for the printer contact and
the sender; no personal data is in the repository.
