`GET /attendance/registers?eventIds=` (BE-2, 2026-09-30): saved state, marked / present counts and
submitter of these sessions' registers, for the console's register review (the http adapter joins
scheduling's sessions). Only registers the caller may view are answered.

`POST /attendance/:eventId/marks` takes `recordedAt` (spec 058 E.31, the offline queue's tap time):
a mark that lost to a newer one or to a confirmed register is not applied; the sheet comes back
unchanged and `attendance-conflict-detected` v1 tells commerce's exceptions queue.

## History import (backlog J2) — `history-import.ts`

`POST /attendance/history` loads the marks of sessions the scheduling history import created
(`external_id, athlete, status, note`; athlete = public id or display id, on the session's team).
Owner only. Marks go to a CONFIRMED register and are born recorded (`recorded_status` = status,
revision 0): no `attendance-submitted` (no absence notice, no streak alert at import time) and no
`attendance-recorded` (commerce consumes no entitlement). The register's `created_at` is the
session start so a later live register's absence streak counts the history. Re-runs skip a mark
already there; a different status is an error (use the register's correction). Dry run, 5000-row
limit, one audit entry (`attendance_register.saved`, source `history_import`, counts only).
