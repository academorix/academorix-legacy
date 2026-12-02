# GCP to AWS cutover (skeleton)

Steps only, for the move decided in [ADR 0088](../adr/0088-move-from-gcp-to-aws-ks-me-central-1.md): AWS in the
UAE (me-central-1) is the target and Google Cloud in Doha (me-central1) is kept ready (ADR 0088, section 0).
This page is the first switch, GCP Doha to AWS UAE. The general runbook for both directions,
`residency-switch.md` in this folder, is written by FIG-92 r1 and does not exist yet. No
secret value appears here or in any command output; values go from Infisical to Encore by the sync script.
Agents never run `aws`, `gcloud` or `encore` writes against the KS account or the Google projects: the owner
does, or approves them through the GitHub production approval.

Status: **skeleton.** Each step gets its exact commands after the `staging-aws` rehearsal (phase 2).

## Phase 0. Before anything (owner)

1. GCP data access decided (ADR 0088, B1): billing back on for the migration window, or written confirmation
   that nothing is kept.
2. CloudFront verification case 179495047400871 resolved (B2).
3. me-central-1 quotas granted: Fargate vCPU, standard EC2, G and VT (B3).
4. Encore confirms me-central-1 support and node types (Q1).
5. The first-time AWS setup done: [uae-environment-checklist.md](uae-environment-checklist.md) steps 1 to 10.
6. Before phase 3: every cutover precondition of ADR 0088, section 4.1, is done (P1 safeguarding backlog
   alert, P2 API write freeze, P3 image safety on Rekognition eu-west-1 behind the consent gate, fail-closed
   with the gate off, P4 vision store and jobs, P5 RDS backups runbook and drill, P6 cron title, P7 stored
   `storage.googleapis.com` URL scan, P8 legal and consent versions and the 14-day notice, P9 hotfix #6, P10
   the residency profile, P11 the production AI provider). FIG-92 tracks them.
7. **HARD STEP: hotfix #6 is merged on `main`** (consent given by an athlete's own login; CTO cutover rule,
   1 Dec ~15:25Z). Production does not restart, on AWS or on Google Cloud, before it (ADR 0088, P9).
7a. **HARD STEP: the production AI provider (ADR 0088, P11).** Before production serves traffic again, the CTO reads
   the production AI provider setting (ACA-2391: GLM-5 on Bedrock, set by a DB write on 26 Nov) and sets it to a route
   that matches legal v2.2 (eu-west-1, Ireland), or switches AI off, with the owner's word. No agent does this.
8. **HARD STEP: the legal and consent versions (ADR 0088, ruling R1, P8).** The storage words of the family
   consent, the privacy policy, the DPA and the trust page never follow the residency profile. Before the
   window: the UAE legal set and a new family consent version are approved and live, the academies have had
   at least 14 days' written notice, and the owner and the privacy lead have recorded re-consent or notice
   for the guardians. Switching the profile without a new version fails the build (r1's test).

## Phase 1. Environments

1. Create `staging-aws` in Encore Cloud: KS account, IAM role with Encore's external ID, me-central-1,
   Fargate, RDS (checklist step 11b).
2. Right-size it (checklist step 11, "Right-size"). Its residency profile is the AWS one: me-central-1,
   shown as "United Arab Emirates" or "UAE", with no city (ADR 0088, ruling R5).
3. Sync its secrets from Infisical ([infisical.md](infisical.md)); check the names against ADR 0088,
   appendix A (classes a and c; class b is not set).
4. Deploy the current `development` commit with `backend.yml` `env=staging-aws`.
5. Create `production-aws` the same way; size it (Multi-AZ per the owner's answer to Q10); sync its secrets with
   the **same** values as production-gcp for every encryption, hashing and signing key (ADR 0088, section 3).

## Phase 2. Rehearsal on `staging-aws`

1. Smoke: `/health`, sign-in, one write per service area, file upload and signed download, pub/sub canary,
   scheduler heartbeat, maintenance switch on and off.
2. The write freeze on and off (P2); image safety (P3): with the consent gate on, a clean image passes and
   a held test image is held; with the gate off, every image is held; the data-location line says "United
   Arab Emirates" with no city (P10); then the T3 trace check, both parts (ADR 0088, section 4.3).
3. Data rehearsal: inventory, `BYPASSRLS` migration role (Q4), data-only `pg_dump` / `pg_restore`, the
   per-table count and checksum script, `rclone copy` and `rclone check` for the three buckets, the replay
   journal (P2), the stored-URL rewrite (P7), an RDS restore drill (P5).
4. Record timings per database and per bucket; set the production window from them.
5. Write the exact commands of phases 3 and 4 into this page.

## Phase 3. Production, before the window

1. Announce the window (status page, academies); the 14-day written notice of phase 0, step 8, went out
   first.
2. Deploy production-gcp at a commit that carries the preconditions (write freeze flag OFF), then `production-aws`
   at the same commit, with `PROD_ENCORE_ENV=production-aws`, through the production approval.
3. Smoke `production-aws` with no traffic (phase 2, step 1, read-only), then T3 (both parts).
4. Check `schema_migrations`: same version, not dirty, for every database on both sides.

## Phase 4. Production, in the window

1. Write freeze: edge maintenance on (console, Ops, Oversight) and the API write freeze on for
   production-gcp (P2). Status page line: everyone signs in again after the move.
2. Pub/Sub backlogs at zero on GCP; crons paused except the safety crons.
3. Copy Postgres in the ADR's order, verify each database (counts, checksums, `schema_migrations`).
4. Copy and check the buckets; rewrite stored `storage.googleapis.com` URLs (P7).
5. Replay the write-ahead journal into `production-aws`; go on only at 0 pending.
6. Move the custom domain `api.academorix.com` to `production-aws` in Encore; change the Cloudflare record only if
   Encore gives a new target.
7. Smoke on production, T3 trace check, Better Stack heartbeats green. **E3 (monitoring):** the 9 production
   monitors of the Better Stack plan are paused (state `maintenance`) until now; set `PRODUCTION_MONITOR_STATE` to
   `active` in `monitoring.function.mjs`, run `pnpm academorix gen monitoring`, commit the plan, then
   `pnpm academorix monitoring apply --env production --yes --owner-approved` (ADR 0084 section 12.5).
8. Decision point: go (maintenance off) or roll back (domain back to production-gcp, freeze lifted on GCP).

## Phase 5. After

1. GCP read-only for 7 days; nobody deletes anything.
2. Google Cloud stays **ready** (ADR 0088, section 0): the Encore GCP environments, `infra/gcp-*`,
   `infra-gcp*.yml`, the GCP runbooks, the GCP residency profile and the Google Cloud KMS and Workload
   Identity items below stay. Warm or cold is the owner's answer to Q15.
3. The academies' data copies in Doha, backups included, are deleted within the 90 days the hosting texts
   promise (DPA v1.0.1 section 8, pilot agreement 6.9; ADR 0088, Q16), only on the owner's word and after
   his answer on the old public `brand-assets` bucket (Q14). Deleting the projects themselves happens only if
   the owner drops Google Cloud as the ready cloud.
4. Update `runway.yaml` and `services/runway.yaml`: AWS is the target, Google Cloud is kept ready.
5. Postmortem-style note on FIG-88: timings, differences found, anything to change.

## Google Cloud KMS keys and Workload Identity (ADR 0088, ruling R3)

From the FIG-92 r0 inventory, re-read on `development` on 1 Dec; ADR 0088, section 1.3, has the sources.
Application code uses no KMS key. Kept while Google Cloud is ready; removed only if the owner drops it.

- Cloud KMS key ring `academorix-vision` (me-central1) with keys `video`, `eval`, `models`
  (`infra/gcp-vision/main.tf`): code only, never applied.
- Workload Identity pool `github`, provider `academorix-legacy` (GitHub OIDC), one per project
  (academorix-staging, academorix-prod, figentra-ops), made by `infra/gcp-bootstrap.sh`, used by
  `infra-gcp.yml` (`GCP_STAGING_WIF_PROVIDER`, `GCP_PRODUCTION_WIF_PROVIDER`,
  `FIGENTRA_OPS_PRODUCTION_WIF_PROVIDER`).
- Workload Identity provider `academorix-vision` (GitHub OIDC), made by
  `infra/gcp-vision/scripts/bootstrap.sh`, used by `infra-gcp-vision.yml`
  (`GCP_VISION_STAGING_WIF_PROVIDER`, `GCP_VISION_PRODUCTION_WIF_PROVIDER`); the root is never applied.
