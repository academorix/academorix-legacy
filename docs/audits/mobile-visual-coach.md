# Mobile visual audit: Coach (row 4.24)

Tour: `apps/mobile/.maestro/generated/tour-coach.yaml`. Screenshot folders: `docs/audits/screenshots/coach/before` and `.../after`
(captured from a simulator run of the tour; not captured in this pass, see "Open").

## Checklist

| Area | Status | Notes |
| --- | --- | --- |
| Loading (skeleton) | done | QueryState / QueryPending / ListSkeleton |
| Empty | done | `Empty` with pictogram |
| Error + retry | done | QueryState error branch, announced to screen readers |
| Offline | done | QueryState offline branch plus the offline banner |
| Pull to refresh | done | `Screen` / `ListScreen` `onRefresh` |
| Press feedback + haptics | done | `PressableFeedback`, `lib/haptics` (lint: check-toast-haptics) |
| Large title / search bar | consistent | native stack headers, large titles per stack |
| Dark surface hierarchy | checked | background < surface < overlay tokens from `global.css` |

## Changes this pass

Me tab pull-to-refresh refetches all active queries. Session, roster and safety screens already use QueryState / QueryPending.

## Open

- Before/after screenshots need a simulator: run the Maestro tour on main and on this branch and drop the PNGs in the folders above.
