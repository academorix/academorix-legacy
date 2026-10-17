# attendance — agent notes

- Attendance sheets belong to a session; marks are per athlete.
- RSVP state machine: pending → confirmed/declined.
- Check-in methods: manual (coach), qr, nfc, self (adult athlete).
- Optimistic locking via version field; stale updates are `aborted`.
- Publish `attendance-submitted`, `attendance-rejected` (send-back, 2.61), `consecutive-absence-detected` (unexcused streak at `attendance.absenceAlertAfter`, count + team only), `rsvp-changed`, `checked-in` events.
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
