# scheduling — agent notes

- Resources, sessions and recurring series (RFC 5545 RRULE). Attendance is a separate service.
- Conflict engine runs before every write inside the tenant advisory lock; failures are
  `failed_precondition`.
- Calendar feeds carry revocable tokens (hash + last 4 stored; token shown once at creation).
- Publish `session-changed` after every write; attendance and notifications subscribe.
- Season calendar, breaks and the branch's time zone live here.

## PII

| Data                              | Table                 | Class    | Notes                                                 |
| --------------------------------- | --------------------- | -------- | ----------------------------------------------------- |
| Coach staff ids                   | `scheduling_sessions` | internal | sessions reference staff                              |
| Guardian user id in calendar feed | `scheduling_feeds`    | internal | who created the feed                                  |
| Feed token hashes (not tokens)    | `scheduling_feeds`    | internal | tokens shown once at creation, never stored in full |

## Tests

```bash
pnpm --filter @academorix/scheduling test
```

Target: 30+ test cases (conflict engine, recurrence expansion, series edits).
