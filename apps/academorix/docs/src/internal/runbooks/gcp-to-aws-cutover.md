# GCP to AWS cutover (skeleton)

Steps only, for the move decided in [ADR 0088](../adr/0088-move-from-gcp-to-aws-ks-me-central-1.md). No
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

## Phase 1. Environments

1. Create `staging-aws` in Encore Cloud: KS account, IAM role with Encore's external ID, me-central-1,
   Fargate, RDS (checklist step 11b).
2. Right-size it (checklist step 11, "Right-size").
3. Sync its secrets from Infisical (all names, [infisical.md](infisical.md)); check the list of names
   against `production-gcp`'s 124.
4. Deploy the current `development` commit with `backend.yml` `env=staging-aws`.
5. Create `prod-aws` the same way; size it (Multi-AZ per the owner's answer to Q10); sync its secrets with
   the **same** values as production-gcp for every encryption, hashing and signing key (ADR 0088, section 3).

## Phase 2. Rehearsal on `staging-aws`

1. Smoke: `/health`, sign-in, one write per service area, file upload and signed download, pub/sub canary,
   scheduler heartbeat, maintenance switch on and off.
2. The T3 trace check (ACA-2952).
3. Data rehearsal: inventory, `BYPASSRLS` migration role (Q4), data-only `pg_dump` / `pg_restore`, the
   per-table count and checksum script, `rclone copy` and `rclone check` for the three buckets.
4. Record timings per database and per bucket; set the production window from them.
5. Write the exact commands of phases 3 and 4 into this page.

## Phase 3. Production, before the window

1. Announce the window (status page, academies).
2. Deploy `prod-aws` at the commit running on production-gcp, with `PROD_ENCORE_ENV=prod-aws`, through the
   production approval.
3. Smoke `prod-aws` with no traffic (phase 2, step 1, read-only).
4. Check `schema_migrations`: same version, not dirty, for every database on both sides.

## Phase 4. Production, in the window

1. Write freeze: edge maintenance on (console, Ops, Oversight) and the API frozen for writes (Q9).
2. Pub/Sub backlogs at zero on GCP; crons idle.
3. Copy Postgres in the ADR's order, verify each database (counts, checksums, `schema_migrations`).
4. Copy and check the buckets.
5. Move the custom domain `api.academorix.com` to `prod-aws` in Encore; change the Cloudflare record only if
   Encore gives a new target.
6. Smoke on production, T3 trace check, Better Stack heartbeats green.
7. Decision point: go (maintenance off) or roll back (domain back to production-gcp, freeze lifted on GCP).

## Phase 5. After

1. GCP read-only for 7 days; nobody deletes anything.
2. Day 7: the owner says delete or keep. Only then: delete the Encore GCP environments (approve the
   infrastructure deletion in Encore), then the projects.
3. Retire `infra/gcp-*`, `infra-gcp*.yml`, the GCP runbooks; update `runway.yaml` and `services/runway.yaml`.
4. Postmortem-style note on FIG-88: timings, differences found, anything to change.
