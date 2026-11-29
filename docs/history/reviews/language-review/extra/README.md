# Extra strings: brand kit and films

Draft for review. Who reviews: the Arabic reader and the Russian reader (see `../README.md`).
What we need back: the same sheet columns as every other surface.
By when: TO SET.

## Why this folder exists

`make.mjs` reads three surfaces from this repo: the app catalogs, the emails and the sales decks (plus the
landing dictionaries). Two surfaces named in ACA-120 are **not in this repo**:

| Surface | Where it lives | State |
| --- | --- | --- |
| The 985 brand-kit strings | `brand-kits/academorix`, a separate repo (`docs/product/sales/README.md`) | TO CONFIRM: the repo is not on the build machine (`docs/runbooks/owner-checklist-2026-10-24.md`, line 35 asks the owner to restore it). The count of 985 comes from the backlog row 9.7, not from a file we could open. |
| Film and voice scripts (Arabic, Russian) | TO CONFIRM: no script file for a film was found in this repo | Ask the owner or the video lane for the files. |

Until those exist here, this folder is empty on purpose. Nothing is invented.

## How to add them

1. Put one JSON file per source in this folder, for example `brand-kit.json` or `film-founding-academies.json`.
2. Use this shape. `en` is required. Add `ar` and `ru` for the languages the source has.

```json
{
  "source": "brand-kit",
  "rows": [
    { "key": "cover.title", "en": "One system for the whole academy", "ar": "نظام واحد للأكاديمية كلها", "ru": "…", "where": "deck cover, slide 1", "limit": 40, "shot": "<link to the rendered page>" }
  ]
}
```

Optional fields: `limit` (the most characters the box holds; it fills the sheet's Character limit and the
`over-limit` flag), `shot` (a link to a render or frame; it fills the Screenshot link). A film or voice script
sets `"voice": true` on the file (or on a row): its Arabic rows are then checked for possessives with no vowel
marks (`vowels-possessive`), here and again in `apply.mjs`.

3. Run `node docs/history/reviews/language-review/make.mjs --lang ar,ru --surfaces extra`.
   The rows get the key `<source>:<key>`, tier 3 or higher (a risky word is moved up to tier 1 or 2 by the same
   rules as every other row), and the same machine flags and glossary hints.
4. After the review, `apply.mjs` writes the corrections back into the same JSON file. The designer or the
   video lane then rebuilds the kit or the film from it. The owner of the kit repo copies the JSON back (TO CONFIRM
   who owns that step).

## Rules for film and voice scripts

- Arabic voice scripts need every vowel marked, most of all on possessives, before anyone records
  (owner rule, recorded in the owner's notes). Tell the reader to mark vowels in "Suggested text".
- Keep a second column for "spoken length in seconds" if the film lane has timings (TO CONFIRM).
- Mark the script `"voice": true` so the sheet flags unmarked possessives (`vowels-possessive`).
