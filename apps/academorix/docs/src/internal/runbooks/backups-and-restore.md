# Backups and restore: production

**Amended 2 Dec 2026 (ACA-3078).** Production moves to AWS: the Encore environment `production-aws`, one
RDS PostgreSQL instance in the KS account, me-central-1 (the UAE). It starts empty: nothing is copied from
Google Cloud (owner, 2 Dec; [ADR 0088](../adr/0088-move-from-gcp-to-aws-ks-me-central-1.md), section 3).
Google Cloud is retired, with no rolls (owner, 1 Dec).

**For production today, use [rds-backups-and-restore.md](rds-backups-and-restore.md).** It has the backup
checks, the restore procedures and the RDS restore drill with its schedule.

| | Now: `production-aws` | Retired: `production-gcp` |
| --- | --- | --- |
| Database | one RDS PostgreSQL instance made by Encore, every service database on it | Cloud SQL `academorix-xt52-f43f4bee` |
| Region | me-central-1 (the UAE), KS account | me-central1 (Doha), project `academorix-prod` |
| Backups | RDS automated backups, 7 days or more, point-in-time restore | daily, 30 kept; point-in-time 7 days |
| Restore test | the RDS restore drill: on `staging-aws` before go-live, on `production-aws` within 7 days of the switch, then every quarter | never run; it will not run now |
| Runbook | [rds-backups-and-restore.md](rds-backups-and-restore.md) | this page, below |
| Commands | the CTO or Lukas, `ks-admin` profile; a production restore on the owner's word | none: do not run them |

**Everything below this line is the record of the retired `production-gcp`.** Do not run its commands. Its
leftovers (the Cloud SQL instance, backup `1796202091452`, the buckets) are listed in
[gcp-to-aws-cutover.md](gcp-to-aws-cutover.md) and are deleted only on the owner's word.

---

## Record: production-gcp on Cloud SQL (retired)

Draft for ACA-2193 (pilot gate). Written 24 Nov 2026 from `origin/main` at commit `5a3dbc29f6` and from read-only checks the owner ran on 24 Nov 2026. It replaces the Neon-era `apps/academorix/docs/src/internal/runbooks/backups-and-restore.md`, which no longer describes production.

**Three rules before anything else.**
1. Never restore over the live instance. Every restore here goes into a NEW instance.
2. Only the owner runs production commands. Agents hold no cloud credentials. Nobody restores by hand without the owner.
3. Every command carries `--project academorix-prod`. Staging is a different project. If the project or instance name is not the one in this file, stop.

| Thing | Value |
| --- | --- |
| Encore environment | `production-gcp` (retired 1 Dec 2026; production is `production-aws`) |
| Google Cloud project | `academorix-prod` |
| Cloud SQL instance (production) | `academorix-xt52-f43f4bee` |
| Region | `me-central1` (Doha) |
| Staging, do not confuse | own project, instance `academorix-xt52-fdeb0d0c`, EU backups, fictional data only |

### 1. What is backed up

| What | Where | How often | How long |
| --- | --- | --- | --- |
| Postgres (all service databases in the instance) | Cloud SQL automated backups, tier STANDARD, location `me-central1` | Daily, window starts 04:00 UTC | 30 backups, kept by count (one a day, so 30 days) |
| Postgres changes between backups | Point-in-time recovery (PITR), transaction logs | Continuous | 7 days |

Source: owner's check, 24 Nov. The repo declares one database per service (`services/**/db.ts`, for example `tenancy`, `people`, `medical`, `commerce`, `identity`).

Known item: two backups exist. One is 23 Nov 04:00Z in `me-central1`. The other is 22 Nov 18:12Z in `eu`, taken before the location was set. It predates any real data and rolls off with retention. If one daily backup is taken per day, the 30-backup limit removes it around 22 Dec (our arithmetic, not observed). Do not restore from it.

Not backed up here: see section 8.

### 2. How to check backups are healthy

Run both. They are read-only.

```
gcloud sql instances describe academorix-xt52-f43f4bee --project academorix-prod --format="yaml(region,settings.backupConfiguration)"
```
```
gcloud sql backups list --instance academorix-xt52-f43f4bee --project academorix-prod --format="table(id,windowStartTime,status,location)"
```

A good answer:
- Region `me-central1`. Backups enabled. Location `me-central1`. Start time 04:00. Point-in-time recovery enabled. Log retention 7 days. 30 backups retained.
- The newest backup has status `SUCCESSFUL`, location `me-central1`, and is under about 26 hours old (suggested threshold, ours).

Use the instance's own Backups page in the Cloud Console (SQL, then the instance, then Backups; menu names unverified). **Do not use the project-level "Backups" page.** On 24 Nov it said "No backups found" while backups existed.

**After every production deploy** (Encore Cloud manages the instance and a deploy could reset these settings):
- [ ] The deploy run finished green and the owner approved it (`apps/academorix/docs/src/internal/runbooks/ci.md`, "Production approval").
- [ ] Ran the `describe` command. All values above still match.
- [ ] Ran the `backups list` command. Newest backup is recent and `SUCCESSFUL`.
- [ ] Wrote the date and result in ACA-2193 (the caller posts it).
- [ ] Any value changed? Stop. Tell the owner. Do not deploy again until it is understood.

### 3. Targets

**Recovery point (how much data we can lose).** With PITR and 7 days of logs, you can restore to a chosen moment inside the last 7 days. You lose the writes after that moment. Restoring from a daily backup instead can lose up to a day. Cloud SQL normally keeps the log continuous, so the newest restorable moment should be close to "now". We have not measured that on this instance.

**Recovery time (how long until service is back).** `[to fill after the restore test: measured time]`. No restore has ever been tested on `production-gcp`. Do not promise a time until section 6 is done.

**Targets stated in the repo.** `apps/academorix/docs/src/internal/runbooks/backups-and-restore.md` (the old Neon version): RPO 5 minutes or less; RTO 4 hours or less; restore window for prod 7 days or more.
- Window: met (7 days).
- RPO 5 minutes: not shown. Plausible, not measured. Written for Neon, so the owner should confirm it still stands.
- RTO 4 hours: unknown. It has never been measured, so we cannot say it is met.
The same file quotes Encore's platform objectives (RTO 8 h, RPO 24 h). Those are Encore's, not a promise about our data.

### 4. Who can restore and who decides

- The owner decides to restore, and the owner runs every production command.
- Qossai is a second decider only when the breach procedure applies (DPA v2.2 section 7: notice to the Academy within 24 hours, update within 48 hours; `apps/academorix/docs/src/internal/runbooks/incident.md` step 4).
- Write the restore time, the reason and the decision in the incident issue.

### 5. Restore procedures

Pick the restore moment first: just before the bad write. Use UTC, form `2026-11-24T09:30:00Z`.

#### 5a. Point-in-time restore into a new instance (default)

1. Decide the moment and the new name, `academorix-restore-YYYYMMDD` (use the date; Google Cloud does not allow a deleted name to be reused straight away, unverified). Owner approves.
2. Create the clone:
```
gcloud sql instances clone academorix-xt52-f43f4bee academorix-restore-YYYYMMDD --project academorix-prod --point-in-time "2026-11-24T09:30:00Z"
```
(unverified: check `gcloud sql ... --help` before running)
3. Verify it exists, is running and is in Doha:
```
gcloud sql instances list --project academorix-prod --format="table(name,region,state)"
```
(unverified: check `gcloud sql ... --help` before running)
Expect the new name, `me-central1`, `RUNNABLE`. A region other than `me-central1` breaks DPA section 8: stop and delete it.
4. Check data (section 6, "What to check").
5. **Stop and ask.** The live instance has not been touched. To abandon, delete only the new instance (section 6, step 5).

#### 5b. Restore from a specific backup into a new instance

1. List backups (the section 2 command). Pick an `id` with status `SUCCESSFUL` and location `me-central1`.
2. Read the live instance's version and size, so the new one matches:
```
gcloud sql instances describe academorix-xt52-f43f4bee --project academorix-prod --format="value(databaseVersion,settings.tier)"
```
(unverified: check `gcloud sql ... --help` before running)
3. Create an EMPTY new instance in `me-central1`:
```
gcloud sql instances create academorix-restore-YYYYMMDD --project academorix-prod --region me-central1 --database-version <from step 2> --tier <from step 2>
```
(unverified: check `gcloud sql ... --help` before running)
4. Restore into the NEW instance. This overwrites the target, so the target must never be `academorix-xt52-f43f4bee`:
```
gcloud sql backups restore <BACKUP_ID> --restore-instance academorix-restore-YYYYMMDD --backup-instance academorix-xt52-f43f4bee --project academorix-prod
```
(unverified: check `gcloud sql ... --help` before running)
5. Verify as in 5a steps 3 and 4. **Stop and ask** the owner before anything else.

#### 5c. Switching the application to the restored instance

Not yet designed: needs Encore Cloud's supported path, to be confirmed. The repo does not document it. The old runbook said to open an urgent ticket with Encore support, but that was for Neon. Do not repoint anything by hand. Until this is designed, a restore proves the data exists; it does not bring the service back.

### 6. Restore test plan (pilot gate)

Not run, and it will not run: `production-gcp` is retired. The restore test for production is the RDS restore drill ([rds-backups-and-restore.md](rds-backups-and-restore.md), section 6).

Purpose: measure the recovery time and prove a restore works. Owner runs it. No real sign-in against the copy is needed.

1. Note the start time. Run 5a into `academorix-restore-test-YYYYMMDD`, same project and region, moment = about 1 hour ago.
2. When it is `RUNNABLE`, note the time.
3. What to check. Compare approximate row counts with the live instance for `tenants` (database `tenancy`), `athletes` (`people`), `cards` (`medical`), `ledger_transactions` (`commerce`) and `"user"` (`identity`). Table names are from each service's first migration; confirm they still exist. Do not use `count(*)`: tables use forced row-level security, so a plain count can return 0. `packages/academorix/cli/src/core/scripts/deploy/restore-check.script.mjs` reads counts from the catalogue after `ANALYZE` for this reason. It needs `psql` and a connection URL in `RESTORE_CHECK_URL` (never paste it into a file or chat); run with `RESTORE_CHECK_DBS=tenancy,people,medical,commerce,identity`. It was written for Neon and has not been run against Cloud SQL. How to connect to the scratch instance is to be confirmed. The restored counts should be equal to, or a little below, the live counts.
4. Note the time the check passed. Elapsed time from step 1 is the measured recovery time.
5. Delete the scratch instance. It holds a copy of real data once the pilot is live:
```
gcloud sql instances delete academorix-restore-test-YYYYMMDD --project academorix-prod
```
(unverified: check `gcloud sql ... --help` before running)
Read the name twice. It must not be `academorix-xt52-f43f4bee`.
6. Confirm with `gcloud sql instances list` that only the live instance remains.

Cost: a second instance is billed while it exists. Delete it the same day.

| Run date | Method (5a / 5b) | Moment restored | Start | Ready | Check passed | Measured time | Tables checked and result | Deleted at | Who |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | |

After the first run, fill the blank in section 3 and tell the owner whether RTO 4 hours holds.

### 7. What can go wrong

- **The `eu` backup.** Do not choose it. It exists only until retention removes it. If it is still listed in January, tell the owner.
- **Encore resets the settings.** Check after every deploy (section 2). If PITR or the location changes silently, restores shrink or backups leave Doha.
- **Wrong project.** Always `--project academorix-prod`. A restore into staging, or a restore that sends data outside `me-central1`, breaks DPA section 8 ("including backups, is hosted ... in Doha, Qatar (region me-central1)").
- **Staging and production confused.** The instance names differ only in the last 8 characters: `...-f43f4bee` is production, `...-fdeb0d0c` is staging. Read the full name aloud.
- **The empty console page.** The project-level "Backups" page shows "No backups found". Ignore it. Use the instance page and the `backups list` command.
- **Restoring over the live instance.** Never first. It destroys the evidence and the only good copy.
- **Deleting the instance.** Google Cloud normally removes automated backups with the instance (general behaviour, not checked here). Nobody deletes `academorix-xt52-f43f4bee`.
- **A promise we make.** DPA section 16 (Annex B) says "automated backups, kept in the same hosting region, with restores rehearsed". No restore has been rehearsed yet. Section 6 closes that gap.

### 8. What this runbook doesn't cover

- Object storage and files (`care-files`). The old runbook said the bucket was unversioned, so a deleted file was gone. Today's state is unchecked.
- Secrets and keys.
- The move to AWS UAE, an empty start: the RDS backups and restore are in [rds-backups-and-restore.md](rds-backups-and-restore.md) (the ops stack: `apps/academorix/docs/src/internal/adr/0044-platform-infrastructure-self-hosted-ops.md`).
- Switching the app to a restored instance (5c).
- Tenant erasure: backups roll off on their normal cycle, 30 days with 30 daily backups (`apps/academorix/docs/src/internal/policies/tenant-erasure.md`; DPA section 11).

### Unverified

- Every command marked "(unverified)" above.
- The Cloud Console menu names.
- That the new instance keeps backups and PITR settings by default (check it with the section 2 `describe` command on the new instance).
- That table names in step 3 of section 6 still exist after later migrations.
- That `restore-check.mjs` works against Cloud SQL.
- The "26 hours" and "22 Dec" figures: our reasoning.
