# Landing heading structure (17 Nov 2026)

Checked by `apps/web/scripts/heading-structure.test.mjs` (AGENTS.md rule 17; static, reads the source with the TypeScript parser).

## What the test proves
- Section components are followed from the registry through the kit and helpers. 43 section types draw an h1; every one is a hero type (name has "Hero") or a listed page-opening type (download hub, resources hub, changelog, demo, status, certificate check).
- Every one of the 112 snapshot documents with sections has exactly one h1-drawing section and it is the first section that draws anything. `integrationsWords` draws nothing and may stand first.
- Inside a section, levels go down one at a time (no h2 to h4).
- The root shell has one `<main id="main">`, a skip link to `#main` before it; the only other `<main>` is the last-resort error screen, which replaces the whole page.
- Every `<img>` and `<Image>` has an `alt`; `<Photo>` takes the library's text unless it overrides. 14 pictures use an empty `alt` as decoration; they are listed by file in the test (`ALT_EMPTY`) with a reason, so a new one needs a look.

## Defects found
1. Fixed: the player card back drew the athlete's name as `<h4>` under the section's h2 (skipped h3). It is now `<h3>`; the two CSS selectors that keyed on `h4` (`styles/land/player-card.css`) were changed to `h3`.

## Listed, not fixed
None.

## Not provable statically (left to the browser pass)
- The h1 count of a rendered page when a route draws its own h1 around the sections (states, pay, share, facts).
- The accessible name of every button and link (needs the rendered text); `check-states` covers the states, not names.
