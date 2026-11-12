# 0040 — Background jobs: resume from a checkpoint, duplicate refusal, exclusive locks

- Status: Accepted
- Date: 2026-11-12
- Backlog: V2 / V3 (on row 20.14, `services/lib/queued-jobs.ts`)

## Context

Row 20.14 made the large imports and exports queued background jobs: the request opens a job in
`platform/notifications`, stashes its input in the producing service's cache and publishes
`<service>-job-requested`; the service's own worker runs it as the member who started it. Three gaps
were left:

1. A worker that died (a deploy, a crash, an ack deadline) left the job "Running" until it went
   stale after 15 minutes and the member started again from the top.
2. Nothing stopped the same file from being imported twice at once (two tabs, a double click on a
   slow network, a colleague with the same CSV).
3. Two jobs that must not run together on the same scope (two athlete imports into one branch, two
   exports of one pay run) could interleave.

## Decision

One job system: everything below extends `background_jobs` and `lib/queued-jobs.ts`.

**Resume (V2).** A queued job records its `service`, an `attempts` counter and whether its input is
still kept (`resumable`). Its worker sends a heartbeat every minute (`JOB_HEARTBEAT_MS`) and saves a
checkpoint in the service's cache (`<job>.checkpoint`). A cron in notifications
(`notifications-background-jobs`, every minute) finds a queued job silent for three minutes
(`JOB_RESUME_AFTER_MS`), bumps its attempt and publishes `background-job-resume`; each producing
service subscribes and runs the next attempt as the stashed member, from the checkpoint. After five
attempts (`JOB_MAX_ATTEMPTS`) the job fails. An older attempt that wakes up is fenced: every update
carries its attempt and notifications ignores a stale one and answers the current attempt, so the
old worker stops. "Try again" on a failed job (`POST /notifications/jobs/:id/retry`, the starter
only, within a day while the input is kept) takes the same path.

Checkpoints per kind, as the code allows:

| Kind | Checkpoint |
| --- | --- |
| Per-row imports (athletes, guardians, teams, staff) | `RowRun`: every row up to a line is finished, with the counts and the first 30 problems; the row in flight when the worker died reads as a duplicate on the resume (each row is idempotent) and is counted once |
| One-transaction imports (opening balances) | none needed: one transaction behind a durable idempotency key, so a resume finds it posted or posts it |
| Exports (reports, ledger journal, pay-run bank file, marketing) | the stored file id: a resume finishes with it instead of storing another |

A job that ran inside the request has no worker to resume it and still fails after `JOB_STALE_MS`.

**Duplicate refusal (V3).** A producer passes a `dedupeKey`: a hash of the file (imports, academy
wide) or of the member and filters (exports: two people may export the same thing). While a job
with that key runs in the academy, a new one is refused with `job_already_running` (409) and, when
the running job is the caller's own, its id in `details` (`jobId`), so the console opens it in the
jobs centre.

**Exclusive locks (V3).** A producer passes a `lockKey` naming the scope it holds while it runs.
Same-kind jobs on the same scope then exclude each other: `job_scope_locked` (412), with the running
job's id when it is the caller's. Applied today: athlete imports per home scope; guardian, team,
staff and opening-balance imports per academy; a pay run's export per run.

Both keys are checked under transaction-scoped advisory locks (`pg_advisory_xact_lock` on
`bgj:<tenant>:<key>`, taken in a fixed order) and backed by partial unique indexes on running jobs.
A holder that can never finish (an in-request job past `JOB_STALE_MS`, a queued job out of
attempts) is closed as failed by the start that finds it, so a lock never outlives its work. Keys
never cross academies (RLS, and the tenant is in the advisory key).

## Not wired yet

Period and year-end close in finance must hold a lock that excludes posting jobs for the period.
That is after launch (the plan's money freeze): when it is built, the close job passes
`lockKey: "finance-close:<period>"` and every posting job for that period passes the same key. No
money flow uses the mechanism today beyond the pay-run export.

## Consequences

- The stashed input (an import's CSV) now stays in the producer's cache until the job is done, not
  until the worker claims it: deleted when the job finishes done, kept after a failure for "Try
  again", gone with the keyspace's 24-hour expiry either way (AGENTS.md PII row "Queued imports and
  exports").
- Each producing service adds one subscription (`<service>-job-resume`) that acts only on its own
  `service`.
- Every change of a job is announced on the live feed as `background_job` to its starter only, so
  the console's jobs centre follows without polling.
