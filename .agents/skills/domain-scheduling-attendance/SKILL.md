---
name: domain-scheduling-attendance
description: Rules for academorix/scheduling — facilities, resources, schedules, sessions, classes, teams/groups, staff assignments, attendance (incl. offline capture and geofenced check-in). Attendance is a business record; changing a schedule never rewrites history. Use for any scheduling, session, RSVP, check-in or attendance work.
---
# Scheduling and attendance

Core concepts: facility · resource · schedule (a rule, not a timestamp) · session (an occurrence) · class · team/group · staff assignment · attendance (a business record per participant per session).

## Historical integrity
- Changing a schedule must decide explicitly what it affects: **future** occurrences only (default), **planned** existing sessions, or **historical** records (never silently). Model it as effective-dated close-and-open (`packages/transfers`), not an UPDATE of the rule.
- Attendance rows are append-mostly: corrections are new rows with a reason and actor; the original stays.
- Cancelling a session keeps its attendance history and marks the session, it does not delete.

## Offline and check-in (plan §15, §9)
- The coach app captures attendance into the mutation queue (idempotency key + client timestamp); replay is last-write-wins per field with a conflict record when two devices touched the same row.
- Geofenced check-in: the device sends coordinates once; the server decides (`packages/geo` distance to the facility, e.g. ≤ 200 m). Never trust a client "inside" flag.
- Session time is stored in UTC with the facility's timezone; display in the tenant's zone.

## Tests to write
Schedule change → future sessions regenerated, past untouched · attendance correction keeps the original · duplicate offline replay is a no-op · check-in outside the geofence is rejected with `failed_precondition`.
