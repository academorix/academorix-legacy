`GET /attendance/registers?eventIds=` (BE-2, 2026-09-30): saved state, marked / present counts and
submitter of these sessions' registers, for the console's register review (the http adapter joins
scheduling's sessions). Only registers the caller may view are answered.

`POST /attendance/:eventId/marks` takes `recordedAt` (spec 058 E.31, the offline queue's tap time):
a mark that lost to a newer one or to a confirmed register is not applied; the sheet comes back
unchanged and `attendance-conflict-detected` v1 tells commerce's exceptions queue.
