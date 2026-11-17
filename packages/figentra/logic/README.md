# @academorix/logic

The shared logic without UI. Every app wrote small pieces of it for itself (the front-end sweep of
17 Nov 2026, piece 4); this package is the one home. Plain TypeScript in `./model`; `./react` and
`./native` adapters arrive only where a store or a hook is needed.

## Public surface

| Entry                     | What it gives                                                                                                  |
| ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `@academorix/logic`       | Everything in `./model`                                                                                        |
| `@academorix/logic/model` | `statusTone(kind, value)`, `statusTones(kind)`, `toWebTone`, `fromWebTone`, `STATUS_TONE_DRIFT`, `initialsOf`, `humanId`, `capitalise`, `firstNameOnly` |

## Status tones

`statusTone("invoice", "paid")` answers `success`. A tone is a meaning; the console maps it with
`toWebTone` (HeroUI `Chip` colour), the phone app's pill takes the word as it is. Words and icons
stay in each app. A status the table does not know answers `neutral`.

`STATUS_TONE_DRIFT` lists the nine statuses where the console and the phone app showed different
tones before the table existed (for example an issued invoice: accent against warning). The table
holds one value for each; an app adopts those entries only after the Build Box decides.

## Initials and words from ids

- `initialsOf(name, { max, mode, skipTitles })`: whole characters, upper-cased; `mode: "first"` takes
  the first words, `mode: "edges"` the first and the last word.
- `humanId("own_domain")` → "Own domain" (camelCase, `_`, `-` and `.` read as words; English only,
  always behind a catalog key).
- `firstNameOnly` is the domain's own function, re-exported.

## Adding to it

Read `AGENTS.md` first. Each piece comes with its own test; an app adopts a piece with the same
output as the copy it replaces.
