# GCP to AWS cutover: an empty start on AWS

Steps only, for the move decided in [ADR 0088](../adr/0088-move-from-gcp-to-aws-ks-me-central-1.md). Rewritten
2 Dec 2026 for ACA-3078, after two owner decisions:

- **AWS me-central-1 only; Google Cloud retired, no rolls** (owner, 1 Dec). Nothing is deployed to
  `staging-gcp` or `production-gcp` again, even if Google Cloud billing reopens.
- **An empty start** (owner, 2 Dec ~11:10Z, export option A). There are no real academies on production, so
  no data is carried from Google Cloud into `production-aws`: no database row, no file, no cache entry, no
  message.

So this page has no copy, no checksum, no write freeze and no replay. The earlier skeleton, with the copy
plan, is in this file's history on `development` at `a1fb875006`.

No secret value appears here or in any command output. Values go from Infisical to Encore by the sync
script. Agents in lanes never run `aws`, `gcloud` or `encore` writes against the KS account or the Google
projects. The CTO or Lukas runs the steps; production deploys go through the owner's GitHub Environment
approval; anything that deletes Google Cloud data waits for the owner's word.

The production environment is named `production-aws` (backend.yml, the UAE checklist). ADR 0088 calls it
`prod-aws` in its older text; it is the same environment.

Status: **ready for the staging rehearsal.** Each step gets its exact commands after phase 2.

## Phase 0. Before anything (owner and CTO)

1. Google Cloud data: nothing is kept or copied (owner, 2 Dec, export option A; ADR 0088, B1 closed). The
   leftovers are listed at the end of this page and are deleted only on the owner's word.
2. CloudFront verification case 179495047400871 resolved (B2).
3. me-central-1 quotas granted: Fargate vCPU, standard EC2, G and VT (B3).
4. Encore confirms me-central-1 support and node types (Q1).
5. The first-time AWS setup done: [uae-environment-checklist.md](uae-environment-checklist.md) steps 1 to 10.
6. Before phase 3: every cutover precondition that still applies is done (ADR 0088, section 4.1, as amended
   on 2 Dec): P1 safeguarding backlog alert, P3 image safety on Rekognition eu-west-1 behind the consent
   gate, fail-closed with the gate off, P4 vision store and jobs, P5 RDS backups runbook and drill, P6 cron
   title, P8 legal and consent versions, P9 hotfix #6, P10 the residency profile, P11 the production AI
   provider, P12 the release gate. P2 (write freeze) and P7 (stored URL scan) are withdrawn. FIG-92 tracks them.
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
9. **The 14-day notice under an empty start.** Step 8 was written for academies with data in Doha. With no
   real academy on production, the privacy lead records whether any notice is owed (ADR 0088, Q16). The new
   legal set and consent versions are still live before `production-aws` serves traffic, because they state
   where data is stored.

## Phase 1. Environments

1. Create `staging-aws` in Encore Cloud: KS account, IAM role with Encore's external ID, me-central-1,
   Fargate, RDS (checklist step 11b).
2. Right-size it (checklist step 11, "Right-size"). Its residency profile is the AWS one: me-central-1,
   shown as "United Arab Emirates" or "UAE", with no city (ADR 0088, ruling R5).
3. Sync its secrets from Infisical ([infisical.md](infisical.md)); check the names against ADR 0088,
   appendix A (classes a and c; class b is not set).
4. Deploy the current `development` commit with `backend.yml` `env=staging-aws`. Load seed and synthetic data
   only. No `staging-gcp` data is copied.
5. Create `production-aws` the same way, empty. Size it (Multi-AZ per the owner's answer to Q10). Sync its
   secrets. No rows are carried over, so the encryption, hashing and signing keys need not match
   `production-gcp`; the owner decides whether they keep the old values or get new ones.
6. Check both databases' backup settings: [rds-backups-and-restore.md](rds-backups-and-restore.md), section 2.

## Phase 2. Rehearsal on `staging-aws`

1. Smoke: `/health`, sign-in, one write per service area, file upload and signed download, pub/sub canary,
   scheduler heartbeat, maintenance switch on and off.
2. Image safety (P3): with the consent gate on, a clean image passes and a held test image is held; with the
   gate off, every image is held. The data-location line says "United Arab Emirates" with no city (P10).
   Then the T3 trace check, both parts (ADR 0088, section 4.3).
3. The first RDS restore drill (P5): [rds-backups-and-restore.md](rds-backups-and-restore.md), section 6.
   Record its timings there.
4. The release gate (P12, owner 2 Dec ~10:45Z): one candidate commit passes, on `staging-aws`, the full
   Encore suite with 0 new reds against the known list, STARTUP-SMOKE on the exact sha, and a click-through
   of sign-in and the main flows (console, mobile, family). Note the candidate sha.
5. Write the exact commands of phases 3 and 4 into this page.

## Phase 3. Production, before traffic

1. Announce the date (status page). There is no academy data to move, so there is no freeze window.
2. Deploy `production-aws` at the release-gate candidate of phase 2, step 4, with
   `PROD_ENCORE_ENV=production-aws`, through the production approval. Never a commit that did not pass the
   gate.
3. Check that Encore made every database with its migrations: `schema_migrations` shows the deployed
   commit's version and `dirty = false` for every database. The tables hold only what the migrations insert.
4. Check backups: automated backups on, retention 7 days or more, point-in-time restore available
   ([rds-backups-and-restore.md](rds-backups-and-restore.md), section 2).
5. Smoke `production-aws` with no traffic (phase 2, step 1, read-mostly), then T3 (both parts).

## Phase 4. Production, the switch

1. Move the custom domain `api.academorix.com` to `production-aws` in Encore. Change the Cloudflare record
   only if Encore gives a new target (the owner's DNS token).
2. Phase 0, step 7a (and the steps after it): the production AI provider, at this point, by the CTO.
3. Smoke on production with a test academy, the T3 trace check, Better Stack heartbeats green (the
   safeguarding backlog heartbeat of P1 included). **E3 (monitoring):** the 9 production monitors of the Better
   Stack plan are paused (state `maintenance`) until now; set `PRODUCTION_MONITOR_STATE` to `active` in
   `monitoring.function.mjs`, run `pnpm academorix gen monitoring`, commit the plan, then
   `pnpm academorix monitoring apply --env production --yes --owner-approved` (ADR 0084 section 12.5).
4. Maintenance off. Sign-up is open: academies, staff and families create their accounts on AWS. Nobody's
   Google Cloud account carries over.
5. There is no rollback to Google Cloud. A problem after the switch is fixed forward on AWS, or restored from
   `production-aws`'s own backups ([rds-backups-and-restore.md](rds-backups-and-restore.md)).

## Phase 5. After

1. The first automated backup of `production-aws` is listed and `available` the next day
   ([rds-backups-and-restore.md](rds-backups-and-restore.md), section 2).
2. The production restore drill within 7 days of the switch, then on the schedule of
   [rds-backups-and-restore.md](rds-backups-and-restore.md), section 6.
3. Update `runway.yaml` and `services/runway.yaml`: AWS me-central-1 is the only home; Google Cloud is
   retired.
4. Postmortem-style note on FIG-88: timings, anything to change.

## Google Cloud leftovers (deleted only on the owner's word)

Nothing below is read, copied or kept warm. No agent deletes any of it. Each item goes only on the owner's
word, and the owner or the CTO records the date on FIG-88.

- The Cloud SQL backup `1796202091452` and the Cloud SQL instances of `academorix-prod` and
  `academorix-staging`, with their automated backups.
- The binding on the `account-exports` bucket, and the buckets `care-files`, `account-exports` and
  `brand-assets` in both projects. The public `brand-assets` bucket may be linked from emails already sent;
  how long it stays readable is the owner's answer to Q14.
- The data copies in Doha generally, backups included. The hosting texts promise deletion within 90 days of
  a move (DPA v1.0.1 section 8); with no real academy on production, the privacy lead confirms what that
  promise covers (Q16).
- The Encore environments `production-gcp` and `staging-gcp` (Encore deletes their infrastructure only when
  someone approves it).
- The Google Cloud KMS key ring `academorix-vision` (code only, never applied), the Workload Identity pools
  and providers (`github` / `academorix-legacy` per project, `academorix-vision`), the `infra/gcp-*` roots,
  the `infra-gcp*.yml` workflows and the GCP runbooks. ADR 0088, section 1.3, has the sources. The workflows
  are gate files: only the owner's CI trim (FIG-88) removes them.
- The figentra-ops project (Chatwoot, Twenty, GlitchTip), if it was ever applied (ADR 0088, Q11).
