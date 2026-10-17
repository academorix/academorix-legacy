# attendance — agent notes

- Attendance sheets belong to a session; marks are per athlete.
- RSVP state machine: pending → confirmed/declined.
- Check-in methods: manual (coach), qr, nfc, self (adult athlete).
- Optimistic locking via version field; stale updates are `aborted`.
- Publish `attendance-submitted`, `rsvp-changed`, `checked-in` events.
- Spec 058 E.13: once a register is submitted, each athlete's mark is published once as
  `attendance-recorded` v1 (id = hash(event, athlete, revision), so offline replays map to the
  same id). A later status change bumps the mark's `revision` and publishes `attendance-corrected`
  v1 with `supersedesEventId` — `correctMark` (`attendance.correct`, reason mandatory, audited;
  the reason never leaves this service) or a coach's edit of a submitted, unconfirmed register.
  No outbox yet: publish happens after commit.
- Consumes `session-changed` from scheduling to create/update sheets.

## PII

| Data                     | Table               | Class    | Notes                                           |
| ------------------------ | -------------------- | -------- | ----------------------------------------------- |
| Athlete attendance marks | `attendance_marks`   | internal | coaches + guardians see their children's marks |
| Guardian user id (RSVP)  | `attendance_rsvps`   | internal | who responded                                   |
| Check-in codes (QR/NFC)  | `attendance_check_ins` | internal | one-time codes                                   |

## Tests

```bash
pnpm --filter @academorix/attendance test
```

Target: 25+ test cases (RSVP state machine, check-in, sheet submission).
