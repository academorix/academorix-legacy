# Help centre visuals: what is planned, what exists, the first piece (ACA-2351)

Source: the owner's and Qossai's request (`/work/state/specs/ui/ACA-2351.md`). Design in the artifacts first (ACA-2324): drawn in `/work/state/squads/ui-landing-all-designs/help-visuals.html`, then built (26 Nov 2026).

## Planned screens and components

| Planned | State |
| --- | --- |
| Home: hero, nine section cards | live (`apps/docs/content/docs/index.mdx`) |
| Home: a visual on every section card | built (`GuideFrame`, placeholder drawings) |
| Home: popular guides, new guides | built: editor's lists in `apps/docs/lib/guides.ts` (`POPULAR`, `NEW`, 60 days) |
| Home: a short tour video | built as a placeholder beside the hero (`TOUR`); real clip waits for the owner's hosting choice |
| Section pages: a card grid with a visual per guide | built (`/<lang>/<section>`, linked from the home card, the menu and the breadcrumb) |
| Article: a lead visual, step-by-step screenshots, short clips | built as placeholders (lead frame or clip; every numbered list drawn as steps with a frame); captures use the sample academy only |
| Search results with a thumbnail | built (search dialog and `/search`) |

## Standard for visuals

- One frame: 16:9, one corner radius (`GuideFrame`); drawings and later screenshots are fitted inside it, never cropped or stretched (the cut-off and stretching faults of ACA-2290 and ACA-2303 must not return).
- No words drawn inside a picture; the text next to it carries the meaning (and is translated).
- Placeholders are the brand illustrations; a video placeholder adds a play mark and a spoken "Video coming soon".
- No real child, family or staff member in any screenshot; sample data only.

## Owner or writer decisions

1. The list of guides per section and who writes them (the note taker does not).
2. The editor's "popular" and "new" lists.
3. Where real clips are hosted.
