# Venue and the calendar: the one seam (proposal, 17 Nov 2026, lane venue-build)

Status: PROPOSAL for the owner of `services/academy/scheduling` and the product-boundaries map
(`.claude/worktrees/PRODUCT-BOUNDARIES.md`, section 6: Venue "needs nothing; Academorix reads Venue"). Nothing in this
file is built; no scheduling code is touched by it.

## What Venue (today `services/academy/facilities` and `@academorix/venue`) reaches into

| Call | From | What for | Notes |
| --- | --- | --- | --- |
| `scheduling.occupancy({from, to})` | `venues.ts` (`resourcesOf`), `venue-live.ts` | the resources under a venue, the sessions around a moment (each with team id, resource ids, roster size), the academy's time zone, closed days | internal endpoint already written as "Facilities' view of the calendar"; the slot carries the session's free-text `title` |
| `scheduling.teamsInfo({teamIds})` | `venue-live.ts` (`teamNamesOf`, added 17 Nov for the L2 rule) | a team's name for the line on a space | returns whole rosters and coach ids per team: far more than a name, called on every 5 s poll of an open page |
| `ai.generate` | `venue-draft-ai.ts` | the Assistant's venue draft | the kernel's AI engine; not a product crossing |
| kernel: audit, idempotency, authz, settings | all venue writes | | allowed (kernel) |

`@academorix/venue` (the package) imports no other workspace package.

## The change proposed

1. **`OccupancySlot` gains `teamName: string | null`** (scheduling already holds the team row when it builds the slot).
   Venue then drops `teamsInfo` entirely: one call per poll, no roster or coach ids leave scheduling for the venue.
2. **Venue stops receiving the free-text `title`.** Facilities' hire-clash screens that show it should read it from
   scheduling's own endpoints for the people allowed to see it; the venue's live wire must never carry it (rule L2,
   `venues-live.test.ts`). If another facilities screen still needs the title, keep it in the slot and mark it
   "not for the venue's live read" in the type's comment.
3. **Name the seam.** Put the reads Venue needs in one file, `services/lib/contracts/venue-calendar.ts` (a version
   constant, the request and answer types, `from`/`to`, resources under a venue, slots with `teamName`, `rosterSize`,
   `timeZone`, `closedDays`), following `lib/contracts/community.ts`. Scheduling implements it; facilities (later
   `services/venue`) is the only caller. When Venue moves to `services/venue` after the pilot starts, this file is the
   whole surface to keep stable.
4. **Check-in counts** (L1) now come from one internal read on the attendance side, `attendance.checkedInCountsFor`
   (counts of athletes marked present or late per event id, built 17 Nov). It belongs in the same contract file, so the
   venue's "13 of 14 in" has one named place to come from.

## What stays the same

Endpoint names, paths and wire shapes of everything the console and the apps call; permissions; the idempotency and
audit rules; tenant and scope from the session. The venue wire already carries counts and fixed words only.

## Order and agreement

Scheduling (and attendance) owners agree the two additions first; then one small change in each, then facilities switches
to the contract and deletes the `teamsInfo` call. Until then the current calls stay and are listed in
`services/academy/facilities/README.md` ("Crossings out of Venue").
