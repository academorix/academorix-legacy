# Mobile visual audit: Staff / front desk (row 4.24)

Tour: `.maestro/generated/(no tour yet; capture by hand)`. Screenshot folders: `docs/history/audits/screenshots/staff/before` and `.../after`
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

## ACA-314 polish pass (27 Nov)

Code changes (branch `feat/tri1-mobile-polish-2026-11-26`):

- Today › academy: a day with no sessions is a designed compact empty (schedule pictogram).
- Front desk has the large title.
- Settings › Language opens a HeroUI Native bottom sheet (spring in, drag to dismiss, interruptible, title announced to VoiceOver) instead of React Native's Modal; "no matches" is a designed compact empty.
- Pushed list screens in the root stack now use the large title like Facilities, Wallet and Orders: Settings, Security, Tours, Documents, Safety, Enrolment, Sync conflicts.
- Every pushed large title uses the brand title face (`FONT.title`, the Arabic face in Arabic), not the system font, with no shadow line under it.

Haptics audit: every call goes through `lib/haptics` (one importer of expo-haptics, the member's `appearance.haptics` setting turns them off). Success / error / warning notifications fire on a confirmed write or its failure (check-toast-haptics pairs them with the toast); selection on a picker choice; light / medium impacts on opening a confirmation, a menu or a gesture step. No haptic on plain navigation was found.

Left for the simulator:

- Simulator screenshot pass (Mac only, not possible on the Linux build box): run the persona tour (staff: no tour yet, capture by hand)
  on the dev build before (development) and after
  (`feat/tri1-mobile-polish-2026-11-26`) in light and dark, English (LTR) and Arabic (RTL), and drop the
  PNGs in `docs/history/audits/screenshots/staff/before` and `.../after`; the store sets come from
  `apps/mobile/scripts/store-screenshots-all.sh`.
- Dynamic Type at the largest accessibility size: body text is capped at `BODY_MAX_FONT_SCALE` (2x)
  (app/_layout.tsx `textProps`) and the tight rows at 1.4; confirm on the simulator that no row clips.
