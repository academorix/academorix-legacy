# Mobile visual audit: Staff / front desk (row 4.24)

Tour: `.maestro/generated/(no tour yet; capture by hand)`. Screenshot folders: `docs/audits/screenshots/staff/before` and `.../after`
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

Today uses Screen onRefresh with a global active refetch; Incidents re-exports app/safety/incidents (QueryState); verify pickup uses QueryPending.

## Open

- Before/after screenshots need a simulator: run the Maestro tour on main and on this branch and drop the PNGs in the folders above.
