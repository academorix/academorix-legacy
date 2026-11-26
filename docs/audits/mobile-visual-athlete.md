# Mobile visual audit: Athlete (row 4.24)

Tour: `apps/mobile/.maestro/generated/tour-athlete.yaml`. Screenshot folders: `docs/audits/screenshots/athlete/before` and `.../after`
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

Me tab refresh as above. Schedule (self-RSVP) uses ScheduleView with QueryState and refresh.

## Open

- Before/after screenshots need a simulator: run the Maestro tour on main and on this branch and drop the PNGs in the folders above.
