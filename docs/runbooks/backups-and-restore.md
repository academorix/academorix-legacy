# Backups, PITR and the restore drill

Backlog 1.1 (P0 launch blocker); owner decision 2026-10-18 "Verify PITR + test a restore". Names only; no
values. Owner steps are marked **You**.

## 0. What is backed up (checked 2026-10-18 with the Encore Cloud MCP, app `academorix-xt52`)

| Thing | staging | prod | Backup mechanism |
| --- | --- | --- | --- |
| Postgres | Neon branch `staging-710782fb`, 33 databases | Neon branch `prod-dd41902f`, 33 databases | Neon history retention (WAL): restore to any second inside the window |
| Object storage `care-files` | Encore bucket, private, **versioned: false** | same | **none**: an overwritten or deleted file is gone |
| Cache, pub/sub | Encore-managed | Encore-managed | not backed up; both are rebuildable (cache) or at-least-once and drained (pub/sub) |

- Both environments are `cloud_type: encore` (Encore Cloud hosting), so the Neon project lives in **Encore's**
  Neon account, not ours: there is no Neon console login for it today.
- `main` declares 38 databases (`services/**/db.ts`); the last deploys (14 Oct) have 33. `forms`, `ocr`,
  `verification`, `wallet` and `webhooks` appear on the next deploy. Until then `restore-check.mjs snapshot`
  prints `database … does not exist` for those five and exits 1; the snapshot file is still written and `verify`
  skips them. `medical` is its own database like every other service; the drill covers it the same way.
- Neon history retention defaults to **1 day** and can be raised to 30 days depending on the Neon plan
  (Encore docs, "Use Neon Postgres" → Neon project). The current value is not exposed through the MCP or SQL:
  read it in the dashboard (section 1).
- Encore's own disaster-recovery objectives for its platform are RTO 8 h / RPO 24 h (Encore docs, Security &
  Compliance). They are Encore's, not a promise about our data; ours are below.

### Targets

| | Target | How it is met |
| --- | --- | --- |
| RPO (data loss) | ≤ 5 minutes | Neon restores to a point in time from WAL; only writes after the chosen point are lost |
| RTO (time to restored service) | ≤ 4 hours | measured by the drill (section 2); revise after the first measured run |
| Restore window | prod ≥ 7 days, staging ≥ 1 day | Neon history retention (section 1) |
| Files | no target until versioning exists | gap, see section 1 |

## 1. Configure (once per environment)

| Step | Where | Target | Who |
| --- | --- | --- | --- |
| Read the history retention and note it in section 4 | app.encore.dev → `academorix-xt52` → Environments → `staging` / `prod` → Infrastructure → Neon project | — | You |
| Raise prod history retention | same page (edit Neon project). If the field is disabled or capped at 1 day, ask Encore support to set 7 days on `prod-dd41902f` (plan limits apply) | prod **7 days**, staging ≥ 1 day | You |
| Ask Encore support whether they can create a branch of `staging-710782fb` **at a past time** for the drill, and how long it takes | Encore support (dashboard chat or email) | answer recorded in section 4 | You |
| Daily logical backup kept outside the PITR window (optional until GA) | `pg_dump -Fc` per database to a private bucket, 30-day lifecycle | decide before GA | You (decision) |
| `care-files` versioning | not settable on Encore Cloud buckets; revisit with the AWS `me-central-1` move | gap accepted for the pilot, or decide otherwise | You (decision) |

The PITR window bounds how far back a restore can go. Tenant erasure (`docs/policies/tenant-erasure.md`) lets
backups roll off on their normal cycle, so a longer window also lengthens how long erased data survives: keep
prod at 7 days unless the DPA says otherwise.

## 2. Restore drill (staging, at least once before launch, then quarterly)

Nothing here touches the staging branch itself: the restore goes to a **new** branch, which is checked and then
deleted.

1. **You:** export the staging connection URL into your shell as `RESTORE_CHECK_URL` (from the Neon or Encore
   console; never paste it into a file or chat).
2. Snapshot the row counts and migration versions, and note the time:
   `node tools/scripts/restore-check.mjs snapshot > /tmp/restore-snap.json`
   The file holds only table names, numbers and `takenAt`. Count reads come from the catalog after `ANALYZE`,
   so FORCE RLS and the restrictive medical / safeguarding policies are respected; no row is read.
3. Wait at least 5 minutes, so the restore point is in the past and not "now".
4. **You:** get a branch of `staging-710782fb` **at `takenAt`**, named `restore-drill-<date>`, and record the
   start time. On Encore Cloud there is no Neon console of ours, so either use the dashboard if it offers a
   past-point branch / restore on the environment's Infrastructure page, or ask Encore support for it (that
   request's turnaround is part of the RTO). Fallback when neither works before launch: create a temporary
   environment `restore-drill` with Database → "Branch from Encore environment" → `staging`; this proves a
   branch copy restores and passes `verify`, but not that a past point can be chosen, so record it as
   "branch copy, PITR unverified".
5. **You:** export that branch's URL as `RESTORE_CHECK_URL`, then:
   `node tools/scripts/restore-check.mjs verify /tmp/restore-snap.json`
   Expect `restore matches snapshot … 33 databases, … tables` (more once the next deploy adds databases). A mismatch on a table that was written between
   the snapshot and `takenAt` (seed jobs, cron) is expected; any other mismatch, a missing table or a migration
   difference fails the drill.
6. Record the elapsed time from step 4 to a passing step 5 (this is the measured RTO) in section 4.
7. **You:** delete the `restore-drill-<date>` branch (or the `restore-drill` environment) and
   `/tmp/restore-snap.json`.

`RESTORE_CHECK_DBS=iam,medical` limits a run to named databases (use it if Encore names databases differently on
the branch).

## 3. Real restore (incident)

Last resort after a rollback (`incident.md` §3) cannot fix the data.

1. Declare the incident; stop writes if possible (Encore Cloud → env → scale down, or maintenance banner).
2. Pick the restore time just before the bad write (Encore traces / audit log give the timestamp).
3. Create a branch at that time (as in §2 step 4) and run `verify` against a snapshot if one exists, otherwise
   spot-check counts with the same script's `snapshot` on both branches.
4. Point the environment at the restored branch. The Neon project is Encore-managed, so open an urgent ticket
   with Encore support naming the environment, the branch (`prod-dd41902f`) and the exact UTC restore time;
   Neon's restore keeps the pre-restore state as a backup branch.
5. Writes made after the restore time are lost unless replayed: list them from the audit log and decide per case.
   Payments are reconciled against Stripe, which stays the source of truth for charges.

## 4. Record

| Environment | Neon branch (owner) | History retention | Last drill | Method | RTO measured | Result |
| --- | --- | --- | --- | --- | --- | --- |
| staging | `staging-710782fb` (Encore-managed) | _you fill_ | — | — | — | not run yet |
| prod | `prod-dd41902f` (Encore-managed) | _you fill_ (target 7 days) | n/a (drill on staging) | — | — | — |

Drill not run by an agent: creating a past-point branch needs the Encore dashboard or Encore support, which no
agent tool can do. Fill this table after the first run, and again each quarter.
