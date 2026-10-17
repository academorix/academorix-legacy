# Backups, PITR and the restore drill

Backlog 1.1 (P0 launch blocker). Names only; no values. Owner steps are marked **You**.

Hosting today (`owner-decisions-2026-10-11.md`): Encore Cloud `euw1`, each environment's Postgres is a Neon
branch holding one database per `SQLDatabase` (34, listed by `node tools/scripts/restore-check.mjs` from
`services/**/db.ts`). `medical` is its own database like every other service; the drill covers it the same way.

## 1. Configure (once per environment)

| Step | Where | Target | Who |
| --- | --- | --- | --- |
| Confirm who controls the Neon project for `staging` and `prod` (Encore-managed vs our Neon account) | Encore Cloud dashboard → `academorix-xt52` → Infrastructure → Databases | written in the table in section 4 | You |
| Set the PITR / history-retention window | Neon console → project → Settings → Storage (or Encore Cloud database settings when Encore manages it) | prod **≥ 7 days**, staging ≥ 1 day | You |
| Daily logical backup kept outside the PITR window (optional until GA) | `pg_dump -Fc` per database to the private bucket, 30-day lifecycle | decide before GA | You (decision) |
| Object storage `care-files` | Encore-managed bucket; versioning is not ours to set until the AWS `me-central-1` move | note the gap in section 4 | You |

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
4. **You:** in the Neon console create a branch from `staging` **at `takenAt`** (Branches → New branch → "Past
   point in time"), name it `restore-drill-<date>`. Record the start time.
5. **You:** export that branch's URL as `RESTORE_CHECK_URL`, then:
   `node tools/scripts/restore-check.mjs verify /tmp/restore-snap.json`
   Expect `restore matches snapshot … 34 databases, … tables`. A mismatch on a table that was written between
   the snapshot and `takenAt` (seed jobs, cron) is expected; any other mismatch, a missing table or a migration
   difference fails the drill.
6. Record the elapsed time from step 4 to a passing step 5 (this is the measured RTO) in section 4.
7. **You:** delete the `restore-drill-<date>` branch and `/tmp/restore-snap.json`.

`RESTORE_CHECK_DBS=iam,medical` limits a run to named databases (use it if Encore names databases differently on
the branch).

## 3. Real restore (incident)

Last resort after a rollback (`incident.md` §3) cannot fix the data.

1. Declare the incident; stop writes if possible (Encore Cloud → env → scale down, or maintenance banner).
2. Pick the restore time just before the bad write (Encore traces / audit log give the timestamp).
3. Create a branch at that time (as in §2 step 4) and run `verify` against a snapshot if one exists, otherwise
   spot-check counts with the same script's `snapshot` on both branches.
4. Point the environment at the restored branch: in Neon, **restore** the environment branch from the new branch
   (Neon keeps the pre-restore state as a backup branch), or ask Encore support when Encore manages the project.
5. Writes made after the restore time are lost unless replayed: list them from the audit log and decide per case.
   Payments are reconciled against Stripe, which stays the source of truth for charges.

## 4. Record

| Environment | Neon project owner | PITR window | Last drill | RTO measured | Result |
| --- | --- | --- | --- | --- | --- |
| staging | _you fill_ | _you fill_ | — | — | — |
| prod | _you fill_ | _you fill_ | n/a (drill on staging) | — | — |
