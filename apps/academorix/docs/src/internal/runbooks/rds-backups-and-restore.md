# RDS backups and restore: production-aws and staging-aws

The backup and restore runbook for the Encore environments on AWS, in the KS account, region me-central-1
(the UAE). Written 2 Dec 2026 for ACA-3078, as precondition P5 of
[ADR 0088](../adr/0088-move-from-gcp-to-aws-ks-me-central-1.md). The Cloud SQL runbook for the retired
`production-gcp` is [backups-and-restore.md](backups-and-restore.md); that page now points here.

`production-aws` starts empty (owner, 2 Dec, ADR 0088 section 3). Nothing restored here comes from Google
Cloud.

**Four rules before anything else.**

1. Never restore over the live instance. Every restore goes into a NEW instance.
2. Never leave me-central-1. No snapshot is copied or shared to another region or account. A restore in any
   other region breaks the hosting promise and is deleted at once.
3. Agents in lanes never run these commands. The CTO or Lukas runs them with the `ks-admin` profile. A
   production restore, a switch of the app to a restored instance, and every delete of a production
   snapshot or instance run only on the owner's word.
4. Every command carries `--region me-central-1`. If the instance name is not the one you wrote down in
   section 1, stop.

All commands below are marked "(unverified)" until the first drill has run them. Check
`aws rds <command> help` before running one. No command here prints a password or a connection string.

## 1. What Encore makes

Encore creates one RDS PostgreSQL instance per environment. Every service database (one per `SQLDatabase`)
lives on it. Encore's AWS defaults, read 1 Dec 2026 ([AWS infrastructure](https://encore.dev/docs/platform/infrastructure/aws)):
7-day automated backups, encryption at rest, deletion protection, Multi-AZ. The right-size of the UAE
checklist (step 11) makes it `db.t4g.medium`, Multi-AZ off, until the owner answers Q10.

| Thing | Value |
| --- | --- |
| Encore environments | `production-aws` (real data), `staging-aws` (test and synthetic data only) |
| AWS account and region | KS, me-central-1 (the UAE) |
| Instance name | made by Encore; read it once per environment with the command below and write it here |
| `production-aws` instance | `[fill in at go-live]` |
| `staging-aws` instance | `[fill in at the first drill]` |

Find the instance (read-only):

```bash
AWS_PROFILE=ks-admin aws rds describe-db-instances --region me-central-1 \
  --query 'DBInstances[].[DBInstanceIdentifier,Engine,EngineVersion,DBInstanceClass,TagList[?Key==`encore-env`].Value|[0]]' \
  --output table
```

(unverified: the tag key Encore puts on its resources is not confirmed; if it is not `encore-env`, match by
the VPC and the Encore console's Infrastructure page.)

## 2. How to check backups are healthy

Read-only. Run it after every production deploy (Encore owns the instance, and a deploy could change its
settings), once a month, and before every drill.

```bash
AWS_PROFILE=ks-admin aws rds describe-db-instances --region me-central-1 \
  --db-instance-identifier <instance> \
  --query 'DBInstances[0].[BackupRetentionPeriod,PreferredBackupWindow,LatestRestorableTime,DeletionProtection,StorageEncrypted,MultiAZ,AvailabilityZone]' \
  --output text
```

```bash
AWS_PROFILE=ks-admin aws rds describe-db-snapshots --region me-central-1 \
  --db-instance-identifier <instance> --snapshot-type automated \
  --query 'DBSnapshots[].[DBSnapshotIdentifier,SnapshotCreateTime,Status]' --output table
```

(unverified: check `aws rds describe-db-snapshots help` before running.)

A good answer:

- Retention 7 days or more. Deletion protection `True`. Encryption `True`. The zone starts with `mec1`
  (me-central-1).
- `LatestRestorableTime` is a few minutes old. That is how far back the newest point-in-time restore can
  reach.
- The newest automated snapshot is `available` and under about 26 hours old (our threshold).

After every production deploy:

- [ ] Ran both commands. All values above still hold.
- [ ] Wrote the date and the result on FIG-92 (or the issue that carries the deploy).
- [ ] Any value changed? Stop. Tell the CTO and the owner. No further deploy until it is understood.

## 3. Targets

- **Restore window:** 7 days of point-in-time restore (Encore's default). The owner may raise it (up to 35
  days on RDS); a longer window keeps erased data longer (section 8).
- **Recovery point (RPO):** RDS ships transaction logs every few minutes, so a restore can lose the last few
  minutes of writes. Target: 5 minutes or less. Shown by `LatestRestorableTime` in section 2.
- **Recovery time (RTO):** target 4 hours or less. `[to fill after the first drill: measured time]`. Do not
  promise a time until section 6 has run.

## 4. Who decides

- The owner decides a production restore. The CTO or Lukas runs it.
- Qossai is a second decider when the breach procedure applies (DPA section 7: notice to the academy within
  24 hours; [incident.md](incident.md) step 4).
- Write the restore time, the reason and the decision in the incident issue.

## 5. Restore procedures

Pick the moment first: just before the bad write, in UTC, for example `2026-12-10T09:30:00Z`. The new
instance is named `academorix-restore-YYYYMMDD` (a drill: `academorix-restore-drill-YYYYMMDD`).

The new instance must sit in the same VPC as the live one, so the app or the check can reach it, and must
not be public. Read the live instance's network and parameter settings first:

```bash
AWS_PROFILE=ks-admin aws rds describe-db-instances --region me-central-1 \
  --db-instance-identifier <instance> \
  --query 'DBInstances[0].[DBSubnetGroup.DBSubnetGroupName,VpcSecurityGroups[].VpcSecurityGroupId,DBParameterGroups[].DBParameterGroupName,DBInstanceClass]' \
  --output text
```

### 5a. Point-in-time restore into a new instance (default)

```bash
AWS_PROFILE=ks-admin aws rds restore-db-instance-to-point-in-time --region me-central-1 \
  --source-db-instance-identifier <instance> \
  --target-db-instance-identifier academorix-restore-YYYYMMDD \
  --restore-time 2026-12-10T09:30:00Z \
  --db-subnet-group-name <from above> --vpc-security-group-ids <from above> \
  --db-parameter-group-name <from above> --db-instance-class <from above> \
  --no-publicly-accessible --no-multi-az --deletion-protection
```

(unverified: check `aws rds restore-db-instance-to-point-in-time help` before running.)

Wait until it is `available`:

```bash
AWS_PROFILE=ks-admin aws rds wait db-instance-available --region me-central-1 \
  --db-instance-identifier academorix-restore-YYYYMMDD
```

Then check the data (section 6, step 4). **Stop and ask.** The live instance has not been touched.

### 5b. Restore from a snapshot into a new instance

Use it for a manual snapshot (taken before a risky change) or an automated one.

```bash
AWS_PROFILE=ks-admin aws rds restore-db-instance-from-db-snapshot --region me-central-1 \
  --db-snapshot-identifier <snapshot> \
  --db-instance-identifier academorix-restore-YYYYMMDD \
  --db-subnet-group-name <from above> --vpc-security-group-ids <from above> \
  --db-parameter-group-name <from above> --db-instance-class <from above> \
  --no-publicly-accessible --no-multi-az --deletion-protection
```

(unverified: check the help before running.) Wait and check as in 5a.

### 5c. A manual snapshot before a risky change

Before an engine upgrade, a class change, a large migration or anything else the CTO calls risky:

```bash
AWS_PROFILE=ks-admin aws rds create-db-snapshot --region me-central-1 \
  --db-instance-identifier <instance> \
  --db-snapshot-identifier academorix-manual-YYYYMMDD-<reason>
```

A manual snapshot is kept until someone deletes it. Delete it within 30 days (section 8), on the owner's
word for production.

### 5d. Switching the app to the restored instance

Not designed yet. Encore owns the database connection, so the supported path must come from Encore (Q1 of
ADR 0088). Do not repoint anything by hand. Until this is designed, a restore proves the data exists and lets
us copy rows back by hand; it does not bring the service back by itself.

## 6. The RDS restore drill (the restore test)

**Name:** the RDS restore drill. **Purpose:** prove a restore works and measure the recovery time.

**Schedule:**

| When | Where | Why |
| --- | --- | --- |
| Before `production-aws` serves traffic | `staging-aws` | P5 of ADR 0088: the cutover does not go ahead without one recorded drill |
| Within 7 days after the switch | `production-aws` | the first measured time on real infrastructure |
| Every quarter, in the first week of January, April, July and October | `production-aws` | restores stay rehearsed, as DPA Annex B promises |
| After a change to the instance class, the engine's major version, Multi-AZ or the backup settings | the environment changed | the change could break a restore |

The CTO owns the schedule and opens one issue per drill. A missed quarter is reported on FIG-88.

**Steps:**

1. Note the start time (UTC). Take the "before" snapshot of the live instance's counts with the restore check
   (`packages/academorix/cli/src/core/scripts/deploy/restore-check.script.mjs`). It reads row estimates from the
   catalogue after `ANALYZE`, so it sees counts through FORCE row-level security without reading a single row,
   and its output holds table names and numbers only:

   ```bash
   RESTORE_CHECK_URL=<live URL> node packages/academorix/cli/bin/academorix.mjs deploy restore-check snapshot > before.json
   ```

   The URL is given in the shell environment only, never in a file, a chat or an issue. How to reach the
   instance from inside the VPC is set at the first drill and written here.
2. Run 5a into `academorix-restore-drill-YYYYMMDD`, moment about 1 hour ago.
3. When it is `available`, note the time.
4. Check it:

   ```bash
   RESTORE_CHECK_URL=<restored URL> node packages/academorix/cli/bin/academorix.mjs deploy restore-check verify before.json
   ```

   It passes when every database and table is there, every database shows the same migration, and the counts
   match (exact for small tables, within 1% for large ones; a few writes after the restore moment can show up
   as small differences, which are noted, not failures).
5. Note the time the check passed. The time from step 1 is the measured recovery time.
6. Delete the drill instance the same day. It holds a copy of real data on production, and it is billed
   while it exists. Read the name twice: it must be the `academorix-restore-drill-...` one.

   ```bash
   AWS_PROFILE=ks-admin aws rds modify-db-instance --region me-central-1 \
     --db-instance-identifier academorix-restore-drill-YYYYMMDD --no-deletion-protection --apply-immediately
   AWS_PROFILE=ks-admin aws rds delete-db-instance --region me-central-1 \
     --db-instance-identifier academorix-restore-drill-YYYYMMDD --skip-final-snapshot --delete-automated-backups
   ```

   (unverified: check the help before running.)
7. Delete `before.json` from the machine it was written on. List the instances and confirm only the live one
   is left.

| Run date | Environment | Method | Moment restored | Start | Available | Check passed | Measured time | Result | Deleted at | Who |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | | |

After the first production drill, fill the recovery time in section 3 and tell the owner whether 4 hours
holds.

## 7. What can go wrong

- **Restoring over the live instance.** RDS cannot restore in place, which helps; never delete or rename the
  live instance to make room.
- **The wrong environment.** `staging-aws` and `production-aws` instances have Encore-made names. Read the
  full name from section 1 aloud before every command.
- **A public restored instance.** Always `--no-publicly-accessible`, and the live instance's security groups.
- **Default settings on the new instance.** Without the flags in 5a, a restore takes the default subnet group,
  security group and parameter group. Give them explicitly.
- **Deleting the live instance.** Deletion protection is on; never switch it off on the live instance. Deleting
  an instance can delete its automated backups too.
- **Encore resets the settings.** Check after every deploy (section 2).
- **A snapshot leaves the region.** Never `copy-db-snapshot` to another region and never share a snapshot with
  another account.

## 8. Retention and erasure

- Automated backups and point-in-time logs roll off after the retention period (7 days by default), so data
  erased in the database leaves the backups within that time.
- Manual snapshots and drill instances are kept until deleted. Delete them within 30 days, so they never keep
  erased data longer than the tenant-erasure promise
  ([tenant-erasure.md](../policies/tenant-erasure.md); DPA section 11).
- If the owner raises the retention above 30 days, the erasure texts are checked first.

## 9. What this runbook does not cover

- Object storage (`care-files`, `account-exports`, `brand-assets` in S3). Whether Encore turns on S3
  versioning is not confirmed; read it with `aws s3api get-bucket-versioning` (read-only) and record it here.
- Caches and Pub/Sub: rebuilt or redelivered, never backed up.
- Secrets: in Infisical, synced to Encore.
- The ops stack's database (`academorix-ops-production`): AWS Backup vault `academorix-ops-production`
  ([uae-environment-checklist.md](uae-environment-checklist.md)).
- Switching the app to a restored instance (5d).

## Unverified

- Every command marked "(unverified)".
- The tag key Encore puts on the instance (section 1).
- How the restore check reaches an instance inside Encore's VPC.
- Whether Encore's defaults on `production-aws` are exactly as section 1 says; section 2 checks them.
