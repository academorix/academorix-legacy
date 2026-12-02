# scheduling

Resources, recurring series (RFC 5545 RRULE, DST-safe in the branch's time zone) and sessions;
the conflict engine (resources, coaches, busy blocks, staff leave, facilities' occupancy and
safety's ratio guard) run before every write inside the tenant advisory lock; RSVPs; ICS
calendar feeds; free / busy; the season calendar and breaks; and private (1:1) sessions booked
inside a coach's weekly availability. Attendance is a separate service. Agent notes and the PII
table: [`AGENTS.md`](./AGENTS.md).

| Endpoint               | Method | Path                                      | Auth     | Notes                                                                                     |
| ---------------------- | ------ | ----------------------------------------- | -------- | ----------------------------------------------------------------------------------------- |
| `scheduleBoard`        | GET    | `/schedule/board`                         | yes      | the week board for the active scope                                                       |
| `previewSessionMove`   | POST   | `/schedule/move/preview`                  | yes      | conflicts of a move, no write                                                             |
| `moveSession`          | POST   | `/schedule/move`                          | yes      | conflict check, then `session-changed`                                                    |
| `cancelSession`        | POST   | `/schedule/cancel`                        | yes      | one occurrence or the series from here                                                    |
| `previewSessionDraft`  | POST   | `/schedule/sessions/preview`              | yes      | expands the RRULE and reports conflicts                                                   |
| `createSessions`       | POST   | `/schedule/sessions`                      | yes      | creates a session or series; conflicts are `failed_precondition`; at least one coach (`scheduling_session_needs_a_coach`) |
| `assignSessionCoach`   | POST   | `/schedule/sessions/:eventId/coaches`     | yes      | ACA-2202: `events.manage` adds a (cover) coach, also after kick-off, until 30 min after the end; vetting gate; audited `session.coach_assigned` (ids only) |
| `events`               | GET    | `/events`                                 | yes      | the caller's sessions, matches and trials (families: their children's)                    |
| `event`                | GET    | `/events/:id`                             | yes      | one event with RSVPs                                                                      |
| `respondRsvp`          | POST   | `/events/:id/rsvp`                        | yes      | guardian / athlete answer                                                                 |
| `chaseRsvps`           | POST   | `/events/:id/chase`                       | yes      | coach nudges the families who haven't answered                                            |
| `resources`            | GET    | `/schedule/resources`                     | yes      | pitches, courts, rooms                                                                    |
| `saveResource`         | POST   | `/schedule/resources`                     | yes      | create / edit a resource                                                                  |
| `scheduleCalendar`     | GET    | `/schedule/calendar`                      | yes      | season, breaks, time zone                                                                 |
| `setScheduleCalendar`  | PUT    | `/schedule/calendar`                      | yes      | idempotent replace                                                                        |
| `setEventPicture` (ACA-706) | PUT | `/events/:id/picture` | yes | `events.manage`; the caller's own clean `event_picture` image upload (never SVG) or null to clear; attached to the session, the old one removed; `GET /events/:id` signs the derived copy only (`picture`), audited `session.picture_saved` with ids only |
| `setVenuePicture` (ACA-706) | PUT | `/schedule/resources/:id/picture` | yes | `facilities.manage` or `events.manage` at the venue; a `venue` resource only; the caller's own clean `venue_picture` image upload (never SVG) or null to clear; attached to the venue, the old one removed; `GET /events/:id` signs the derived copy only (`venuePicture`), audited `resource.picture_saved` with ids only |
| `freeBusy`             | GET    | `/schedule/free-busy`                     | yes      | busy windows for coaches / resources                                                      |
| `sessionBookingQuote` (spec 058 E.24) | GET | `/events/:id/bookings/quote` | yes | the funding source, units / price, units left after, the cancel deadline, and — when the academy allows the parent override — `options` to pick from (`prefer` on `bookSession`) |
| `bookSession` (guests, spec 058 E.21) | POST | `/events/:id/bookings` | yes | a child registered by people as a guest (`guest_visits`) books without a roster place until their visit ends, only when `booking.funding = entitlements`; commerce funds them by PAYG or a pack they bought, never an allowance |
| `privateSessions`      | GET    | `/private-sessions`                       | yes      | coaches' availability and bookings                                                        |
| `createPrivateBooking` | POST   | `/private-sessions/bookings`              | yes      | priced bookings place orders via `commerce.placeExternalOrder`; never charges here        |
| `cancelPrivateBooking` | PUT    | `/private-sessions/bookings/:id/cancel`   | yes      | calls `commerce.cancelExternalOrder`                                                      |
| `savePrivateCoach`     | PUT    | `/private-sessions/coaches/:staffId`      | yes      | weekly windows (branch-local) and hourly rate in minor units                              |
| `savePrivateAvailability` | PUT | `/private-sessions/coaches/:staffId/availability` | yes | weekly windows only: the coach himself or `facilities.book`; the rate is kept (spec 057 V.37) |
| `availabilityExceptions` | GET | `/private-sessions/coaches/:staffId/exceptions` | yes | a coach's days away (today on): the coach himself or `facilities.book` (spec 057 V.27) |
| `addAvailabilityException` | POST | `/private-sessions/coaches/:staffId/exceptions` | yes | whole local days away (leave / tournament / other) as a busy block (`provider = exception`): the planner warns, private booking refuses |
| `removeAvailabilityException` | DELETE | `/private-sessions/coaches/:staffId/exceptions/:id` | yes | available again |
| `requestPrivateSession` | POST  | `/private-sessions/requests`              | yes      | a family asks for its own athletes with 1–3 preferred times; no price, no order           |
| `proposePrivateSession` | PUT   | `/private-sessions/bookings/:id/propose`  | yes      | staff pick one preferred time; availability + clash checks; priced, still no order        |
| `acceptPrivateSession` | PUT    | `/private-sessions/bookings/:id/accept`   | yes      | the requester accepts: re-checked, booked, then orders via `commerce.placeExternalOrder`  |
| `calendarFeeds`        | GET    | `/calendar/feeds`                         | yes      | the caller's feeds (last 4 of the token only)                                             |
| `createCalendarFeed`   | POST   | `/calendar/feeds`                         | yes      | the token is shown once; only its hash is stored                                          |
| `revokeCalendarFeed`   | PUT    | `/calendar/feeds/:id/revoke`              | yes      | idempotent                                                                                |
| `calendarFeedIcs`      | GET    | `/feeds/:feedId/:file`                    | token    | public `api.raw` ICS download, authorised by the feed token in the URL                    |
| `sync*`, `*Info`, …    | POST   | `/internal/scheduling/*`                  | internal | read-model backfill, busy blocks, leave, occupancy, session info for other services       |
| `staffSessionWindows`, `familyCoaches` | POST | `/internal/scheduling/staff-session-windows`, `/internal/scheduling/family-coaches` | internal | ACA-1837, workforce's staff status: the scheduled sessions each asked-about login coaches in a window of at most 48 h (the person, the session id, its kind and times; never a team, venue, resource, roster or title; 200 people at most), and the logins of the coaches of the teams the CALLER's own family is on (their person links; ids only) |
| `siteSpaceOccupancy`   | POST   | `/internal/scheduling/site-space-occupancy` | internal, no caller | V18: an academy's spaces, session times + head counts and closed days over ≤ 32 days, keyed by the tenant id facilities passes; no title, team, coach or person |

**Events.** Publishes `session-changed` v1 after every write (notifications, calendar-sync and
academorix/reports subscribe), `trial-session-changed`, `session-booking-changed` (a seat booked /
cancelled; commerce applies the booking's locked cancel policy), `roster-changed`, `record-changed` and
`audit-recorded`. Subscribes to people (`team-changed`, `staff-changed`, `guardian-linked`,
`athlete-registered`, `enrollment-changed`), medical's `medical-status-changed` (eligibility),
competition's `fixture-changed` (becomes a `match` event), facilities'
`facility-occupancy-changed` and tenancy's `scope-changed`.

**Data.** One `SQLDatabase` (`scheduling`), MikroORM entities in `entities.ts`, migrations in
`migrations/`. Every tenant-owned table has RLS `ENABLE` + `FORCE`; queries run inside
`withTenant` / `withScope` (`isolation.test.ts`).

## Tests

```bash
cd services && encore test ./academorix/scheduling/...
```

## History import (backlog J2) — `history-import.ts`

`POST /schedule/sessions/history` loads a migrating academy's past sessions (CSV or JSON rows:
`external_id, team, kind, title, start, duration_minutes, location, status`). It is a separate door:
`POST /schedule/sessions` still refuses the past, and the demo writer (`demo-data.ts`) is unchanged.

- Owner only (role `owner` plus `events.manage` on each team; IAM has no sessions-import permission).
- Every session must be over, at most 10 years old and not after the calendar season's last day;
  at most 1000 rows; dry run; `external_id` (migration `14_history_import`) makes a re-run skip
  what is loaded.
- Silent: nothing is published on `session-changed` (which feeds family / coach notices, calendar
  sync, reports and commerce's unit release), no RSVP rows are created (so no reminder chases
  history), only the ids-only live refresh goes out. Audited once (`session.created`, source
  `history_import`, counts only).
- `importedSessions` (internal) lets attendance find an imported session by external id.
