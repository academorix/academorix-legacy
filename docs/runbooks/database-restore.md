# Database backups, point-in-time recovery and restore test

Backlog 1.1 (launch plan §5: "Backups/PITR on; restore tested once on staging"). Names, settings and commands
only. A connection string, a database password or a dashboard export is never written here, in a PR or in chat.
Steps marked **You** need the Encore Cloud and AWS accounts; everything else is in the repo.

| Piece | Where it lives |
| --- | --- |
| The data | One RDS PostgreSQL instance or cluster per environment, provisioned by Encore Cloud (app `academorix-xt52`, AWS `me-central-1`). Encore gives each service its own database on it: 33 of them (`activity`, `people`, `safety`, `medical`, `finance` …; the list is every `SQLDatabase("…")` under `services/`) |
| Protection Encore provisions by default | Automated daily backups kept 7 days, point-in-time recovery (PITR), private subnets, multi-AZ (regional) availability (Encore docs: Managing Infrastructure → Disaster Recovery; AWS Infrastructure → Databases) |
| What a restore creates | **A new instance.** RDS never restores over the running one. Encore keeps pointing at the old instance until you change it (section C) |
| Compare tool | `pnpm ops:restore-check` (`tools/scripts/restore-check/compare.mjs`, read-only; its SQL is `restore-digest.sql`) |
| RLS rule | `tools/scripts/rls-audit/rls-verify.sql`, exempt list `global-tables.json`, last audit `docs/audits/rls-staging-2026-10-13.md` |
| Rollback of the code (not the data) | `docs/runbooks/incident.md` §4 — migrations are forward-only, so a data restore is the last resort there |

The backups cover **the databases only**. Files (the private `care-files` bucket and any other S3 bucket) are not
in them; see "Not covered" at the end.

## What a backup holds (treat it as production data)

Every restored copy contains every special-category store: medical profile and clinical notes
(`services/care/medical`), safeguarding cases (`services/care/safety`), incident reports, e-signatures, messages,
staff bank details and pay (`services/money/finance`), the audit log. Therefore:

- A restored instance is created inside the environment's own VPC, **not publicly accessible**, same encryption as
  the source, and deleted when the check is done (section B, step 9). Nobody downloads a dump to a laptop.
- Row contents are never copied into a PR, a ticket, a log or chat. Only counts, table names and timings are
  recorded.
- Access follows `docs/runbooks/integrations-and-secrets.md`: the people who can open the AWS account and the Encore
  dashboard. No new role is created for the test.
- Staging holds the demo world (fake people), but the check is run with the same care: production is the same
  procedure on real data.

## A. Turn it on and write the settings down (You)

Do staging first, then production. Encore's defaults are already "on"; this step is to **verify and record**, not
to assume.

1. Encore Cloud → `academorix-xt52` → Environments → the environment → **Infrastructure** → the database cluster.
   Note the instance identifier, the engine version and how many clusters there are (a restore is per instance, so
   one restore covers every database on it).
2. AWS console (`me-central-1`) → RDS → Databases → that instance → **Maintenance & backups**:
   - **Automated backups: enabled**, **backup retention period** = the value in the table below (Encore's default is
     7 days; RDS reads 0 as "backups off", which also switches PITR off).
   - **Latest restorable time** is shown and is within the last few minutes. That line is the proof that PITR is on.
   - A **backup window** outside the Gulf peak hours (training sessions run late afternoon and evening); record it.
   - **Deletion protection: on** and **Multi-AZ: yes** for production. Storage encrypted: yes.
3. Changes made in the AWS console are fine: Encore detects drift and keeps them (Encore docs: Infrastructure
   Configuration). If you prefer, change the retention from Encore's Infrastructure page instead, then deploy.
4. Before any production schema change that rewrites data, take a manual snapshot first and name it after the
   release (`pre-<release>`). Manual snapshots do not expire, so each one is listed and deleted by hand when its
   release is stable. They also hold personal data: keep that list in the table below.
5. Fill the table, in the same PR as the first restore record (section D):

| Setting | Staging | Production |
| --- | --- | --- |
| Instance identifier (not a secret) | | |
| Automated backups on, retention (days) | | |
| PITR latest restorable time visible (yes / no, date checked) | | |
| Backup window (UTC) | | |
| Deletion protection / Multi-AZ / encrypted | | |
| Cross-region snapshot copy (none unless the owner decided; see below) | | |
| Checked by, date | | |

**Retention is a promise to customers.** Tenant erasure does not rewrite backups; they roll off with the retention
period (`docs/policies/tenant-erasure.md`, ADR 0018). The production value in the table is therefore the number the
privacy notice and the data processing terms quote as the backup roll-off. If you raise retention, update those
documents in the same change; if a lawyer or DPO asks for a shorter or longer window, change the setting here, then
the documents. A copy of snapshots to another region puts personal data outside `me-central-1`: that is an owner
and DPO decision, not a default.

## B. Restore test on staging (You, with Claude on call)

Goal: prove that a backup can be turned back into working databases, and measure how long it takes. Staging is the
test bed; **do not touch production for this**. The live staging environment keeps running and is never
overwritten.

Before you start, tell whoever is testing on staging (QA, an E2E agent): reads continue, nothing is paused. If a
demo-world seed or reset is running (`docs/staging.md`, "Demo world"), wait for it to finish.

1. **Pick the restore point.** Open RDS → the staging instance → Maintenance & backups and read the **latest
   restorable time**. Choose a point at least 10 minutes in the past, after the last `seed-env.sh` / `reset-demo` run
   finished and when nobody was writing. Write the UTC time down. The check below expects the restored copy to equal
   the live databases as of that time; if people wrote to staging afterwards, those rows are the only expected
   differences (step 6).
2. **Start the restore.** RDS → the staging instance → Actions → **Restore to point in time** → "Custom date and
   time" = the point. DB instance identifier `<instance>-restore-<yyyymmdd>`. Same VPC, same DB subnet group, same
   security group as the source, **Public access: No**, same instance class (a smaller class is fine for a check and
   is faster to pay for). Leave Encore's deploy settings alone. Note the clock time you pressed the button.
3. **Wait for Available.** Note the time it turned Available. `Available time − button time` is the restore time to
   record. (Restoring only creates the instance; the first reads are slower while blocks are pulled from storage.)
4. **Reach both instances from inside the VPC**, never over the internet: an AWS CloudShell environment attached to
   the staging VPC, or a short-lived host with an SSM port-forward. Credentials: the restored instance has the **same
   users and passwords as the source**; take the database cluster's admin / master user from Encore → Infrastructure
   → cluster → USERS (or AWS Secrets Manager if the instance uses a managed secret). Build two URI templates in your
   shell, with `{db}` where the database name goes, and `export` them for this shell only:

   ```bash
   export RESTORE_SOURCE_URI='postgres://<user>:<password>@<source-host>:5432/{db}?sslmode=require'
   export RESTORE_TARGET_URI='postgres://<user>:<password>@<restored-host>:5432/{db}?sslmode=require'
   ```

   Never put these in a file, a script, shell history shared with others or this repo. Close the shell when done.
5. **Compare every database.** From a clean checkout of `main` (the check runs read-only, writes nothing):

   ```bash
   pnpm ops:restore-check                      # all 33 databases; exit 0 only if every one matches
   pnpm ops:restore-check people safety        # just these
   ```

   Per database it compares: the number of tables, the last applied migration version (and not dirty), the number of
   tenant tables that lack row-level security (**ENABLE + FORCE + a policy on `app.tenant_id`**, the count must be the
   same on both sides, and each side must equal the global-by-design list in
   `tools/scripts/rls-audit/global-tables.json`), and the exact row count of every table. It refuses to compare (exit
   2) when a role cannot see every row, because every tenant table is FORCE row security and any other role would
   count 0 rows there. The cluster's admin user normally has that right; if the script says it does not, ask Claude
   for the role to use.
6. **Differences.** A row-count difference is only acceptable when you knowingly restored to a point before later
   writes. Then re-run with `pnpm ops:restore-check -- --allow-row-drift` and read each `note`: it must be a table
   that people or jobs write to (notifications, audit, activity, sessions), and the target must have **fewer** rows
   than the source, never more. A schema, migration or RLS difference is always a failure: stop and tell Claude,
   do not "fix" the restored data.
7. **Smoke one tenant-scoped read.** Sign-in and reads are served by the live app, which still uses the source, so
   this step is a database check, not an app check: on the restored `people` database, run
   `tools/scripts/rls-audit/rls-verify.sql` and confirm the offending tables are exactly the `people` entry of
   `global-tables.json`. RLS policies and FORCE are catalog objects, so this is also the proof the restore did not
   drop them.
8. **Record it** (section D): restore point, button time, Available time, compare finish time, result per step,
   anything unexpected. Counts and names only.
9. **Clean up.** Delete the restored instance (RDS → Actions → Delete; no final snapshot, it is a copy; remove
   deletion protection first if it carried over). Close the shell holding the URIs. Confirm in RDS that only the
   original instance is left. Nothing in Encore changes in this test: **do not** use "Failover cluster" (that is the
   real recovery, section C).

The test passes when every database matched (step 5), the RLS check agreed (step 7) and the record is written.
Then tell Claude: "restore tested, `<date>`, `<restore time>`, `<instance>`", and Claude ticks
`docs/LAUNCH-PLAN.md` §5 and removes backlog row 1.1 from `REMAINING-TASKS.md`.

## C. A real recovery (production; not run in the test)

Decide first with the owner whether a restore is the right tool: a bad deploy is a rollback (`incident.md` §4), a
bad data change by one tenant is usually repaired forward (a correcting migration or an admin fix) because a restore
rewinds **every** tenant to the same moment. A restore loses everything written after the restore point, for all
academies.

1. **Stop the damage and the writes.** Announce in the on-call channel; if needed put the console and API in a
   maintenance state (roll the backend to a revision that is read-only, or stop the rollout). Take a **manual
   snapshot of the damaged instance now**: it is the only way back if the restore point turns out wrong.
2. **Pick the point** just before the incident (the Encore Deploys list and the audit log give the time). Restore it
   to a **new instance** exactly like section B steps 2–3, in the production VPC.
3. **Compare, don't trust.** Run `pnpm ops:restore-check -- --allow-row-drift` with the damaged instance as source
   and the restored one as target. Target-fewer-rows is expected; a schema, migration or RLS difference is not.
4. **Write down what the restore will lose**, before the switch, from the damaged instance (counts and ids only):
   - **Erasures.** A tenant erased after the restore point comes back, because the tenancy database and every
     service database are rewound together. List the tenants whose erasure finished after the point (on the damaged
     instance: `tenants.status = 'erased'` and the dates in `tenant_erasure_steps`; ids and dates only). On the
     restored data those tenants are `closing` or `erasing` again, so tenancy's hourly sweep re-sends the erasure
     (ADR 0018) — but confirm each one reaches `erased` again before the environment takes traffic, and never let an
     erased academy's data be served.
   - **Payments.** Charges and refunds taken at Stripe after the point are not in the restored ledger. Reconcile
     `commerce` and `finance` against the Stripe dashboard and replay the missing webhook events (the
     `stripe_events` table de-duplicates by event id; confirm before replaying). Ledger rows stay integer minor units.
   - **Messages, consents and signatures** created after the point: the people affected must redo them; tell each
     academy which window is missing.
5. **Point Encore at the restored instance.** Encore Cloud → Environments → production → Infrastructure → the RDS
   instance → **Edit** → **Failover cluster** → enter the restored instance's identifier → save → deploy (production
   deploys with infrastructure changes need an Admin's approval; `docs/runbooks/ci-fallback.md` path A). Keep the
   old instance **stopped but not deleted** until the owner confirms the data is right; then follow section A step 4
   for its snapshot.
6. **Verify.** `bash tools/scripts/status-check.sh prod`; sign in; read a tenant's athletes list; run the RLS audit
   (`rls-verify.sql` per database, as in the 2026-10-13 audit) and confirm the same 33 databases and exempt list.
7. **Write the incident record**: restore point, what was lost, who approved, how long it took. Tell the affected
   academies and, where personal data was involved, follow `docs/runbooks/incident.md` and the breach duties in
   `docs/legal/`; the owner decides what is told to whom.

## D. Evidence record

One row per restore test or real recovery, added by whoever did it (counts and names only).

| Date (UTC) | Env | Restore point | Button → Available | Compare result | RLS check | By | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | |

## Not covered

- **Files.** The private `care-files` bucket (and any other S3 bucket Encore provisioned) holds the documents,
  photos and attachments. PITR does not restore them. Turn on S3 versioning for those buckets and decide the version
  expiry together with the retention above (owner and DPO decision, then Claude documents it here).
- **Redis / caches and Pub/Sub.** Caches are rebuilt by the app; queued messages not yet processed at the restore
  point are lost. After a real recovery, look at each service's workflow and outbox tables on the restored copy
  (ADR 0030) for steps that had started but not finished at the restore point.
- **Secrets** live in Encore's secret manager and Infisical, not in the database.
