# Scheduling

Scheduling rules: recurring sessions expanded in the academy's wall-clock time with `rrule`
(`recurrence.ts`), IANA wall-clock helpers without a date library (`timezone.ts`), the resources a
session occupies and the season calendar (`resources.ts`), the conflict engine the console runs
while dragging and the API runs again before committing (`conflicts.ts`), coach availability from
free/busy only (`availability.ts`), private sessions with a coach (`private-sessions.ts`), seat
checks for bookings (`session-booking.ts`), and one-way ICS feeds (`calendar-feed.ts`). Pure; the
backend runs them with rows locked.
