# AWS hosting: `staging-aws` trial, then the production cutover

Owner approval 2026-10-24. Moves the backend from Encore Cloud's managed hosting to the owner's own AWS
account, still deployed and operated by Encore Cloud. **Step 1 is a trial environment `staging-aws`;
production follows later, in a planned window.** Names only in this file: no secret value, key or
connection string is ever written here or in chat. Owner steps are marked **You**; everything else is
Claude (repo) or nobody (Encore does it).

Linear: "AWS hosting: staging-aws trial then prod cutover" (team Academorix). Related: `docs/staging.md`,
`docs/runbooks/backups-and-restore.md`, `docs/runbooks/api-waf.md`, `docs/runbooks/integrations-and-secrets.md`,
`docs/runbooks/incident.md`, ADR 0004 (malware scanning), ADR 0014 (host map).

## 1. Why

- **Production is one serverless App Run instance with 1 vCPU / 512 MiB that runs all 41 services**, and on
  Encore Cloud hosting that size is not configurable. Every service, cron (41), pub/sub subscriber (181
  subscriptions over 87 topics), the Live Board / presence rooms and every heavy job share that 512 MiB.
- **2026-10-24: production restarted three times while the App Review academy was being seeded** (the
  `review` mode of `POST /ops/seed-demo`). Each restart drops in-flight requests, stream connections and
  in-memory cache contents (on Encore Cloud the cache clusters are in-memory, per instance).
- Databases are on a Neon project that lives in **Encore's** Neon account (38 databases on branch
  `prod-dd41902f`): we have no console of our own, PITR retention is whatever Encore's plan allows, and the
  restore drill depends on Encore support (`backups-and-restore.md` section 1).
- In our own AWS account the same Encore app gets: a configurable task size and count behind a load
  balancer, a managed Postgres we own (PITR up to 35 days, snapshots, Multi-AZ), a real Redis, SQS/SNS, S3,
  CloudWatch, and everything billed and audited in our account. Code does not change: the Encore
  primitives (`SQLDatabase`, `Topic`, `CacheCluster`, `Bucket`, `CronJob`, `secret()`) are provisioned
  per environment.

What stays the same: the Encore app (`academorix-xt52`), the dashboard, rollouts through the Encore API
(`backend.yml`, `deploy-backend.sh`), `encore secret set`, traces, `encore db shell`. Preview environments
(`pr<n>`) stay on Encore Cloud hosting, branching their Neon database from `staging` as today.

## 2. Current facts (Encore Cloud MCP, 2026-10-24)

| Thing | Today |
| --- | --- |
| Environments | `staging` (Encore Cloud, type development), `prod` (Encore Cloud, type production); both at `3090e6be` |
| AWS connection | `academorix` → AWS account 591473336656, role `EncoreAdministratorAccess`, no environments yet |
| Compute | `prod`: one App Run service, all 41 services, Encore Cloud `euw1` |
| SQL | Neon branch `prod-dd41902f`, 38 databases (Encore's Neon account) |
| Cache | two in-memory clusters: `academorix` (allkeys-lru, 61 keyspaces: idempotency, rate limits, presence / live / studio-sync logs, grants) and `academorix-strict` (noeviction: sign-up and ops-seed rate limits) |
| Pub/sub | 87 topics, 181 subscriptions (at-least-once, 30 s ack, 7-day retention, 100 retries) |
| Cron | 41 jobs |
| Buckets | `care-files` (private), `brand-assets` (public) |
| Secrets | 69 `secret()` names in code (section 5); `AuditHashPepper` is declared but set nowhere; `GA4MeasurementApiSecret` and `IntercomToken` are set in Encore but no longer declared (stale, do not copy) |

## 3. Target architecture

Encore provisions all of this when an environment is created on the AWS connection (Encore docs,
"AWS Infrastructure"): one VPC per environment over two availability zones with public, compute and storage
subnets; an Application Load Balancer; a NAT gateway; ECR; Secrets Manager for `secret()` values; IAM roles
per task; CloudWatch Logs.

| Layer | Recommendation | Why |
| --- | --- | --- |
| Compute | **ECS Fargate, single process** (all services in one task, as today). **Prod: 2 vCPU / 4 GB per task, min 2 tasks, max 4.** `staging-aws`: same task size, 1 task. | 8x today's memory, and two tasks so one restart no longer takes the API down. "Separate processes" (one Fargate service per Encore service) would mean 41 services with their own minimum size: far more cost for no need today. EKS adds a USD 73/month control plane and Kubernetes upkeep; not worth it. |
| Postgres | **Amazon RDS for PostgreSQL** in the environment (Encore's default). Prod: `db.m6g.large` (2 vCPU / 8 GB), **Multi-AZ**, gp3, 7-day backups to start (raise to 14–35). `staging-aws`: `db.t4g.medium`, single-AZ. | Same VPC as the tasks (sub-millisecond queries), data in eu-west-1 in our account, PITR + snapshots we control. Section 3.1 compares Neon honestly. |
| Cache | **ElastiCache for Redis** (Encore provisions it for both clusters). Encore starts at `cache.m6g.large`, Multi-AZ; ask for / pick the smallest node it allows: prod `cache.t4g.small` Multi-AZ, staging single node. | Cache data is tiny (keys with short TTLs). Unlike today, the cache is shared by both tasks, which multi-instance rate limits, idempotency and Live Board logs need. |
| Pub/sub | **SNS + SQS** (Encore: one SNS topic per topic, one SQS queue per subscription, dead-letter queues). | Nothing to choose. Cost is request-driven (long polling from every task): see 3.2. |
| Object storage | **S3**: `care-files` private (Block Public Access on; signed URLs only, as today), `brand-assets` public through CloudFront (Encore adds it). Turn **versioning on** for `care-files` once it is ours (closes the gap in `backups-and-restore.md`). | Same code; bucket names change (Encore makes them unique). |
| Malware scan | Unchanged: the scan-staging buckets `academorix-scan-staging` / `academorix-scan-prod` with GuardDuty Malware Protection for S3 (ADR 0004), same `ScanAws*` secrets. | ADR 0004's revival trigger ("the app moves to its own AWS account") lets GuardDuty attach to `care-files` directly later and drop the copy. Only once the scan buckets and the app are in the same account; a follow-up ADR, not part of this move. |
| Edge | Cloudflare stays in front of `api.academorix.com` (proxied, WAF rules from `api-waf.md`); origin = the Encore custom domain on the AWS environment. | Hostname unchanged → no client, webhook or OAuth change at the cutover. |
| Region | **eu-west-1 (Ireland)** for everything: tasks, RDS, ElastiCache, S3, SQS/SNS, Secrets Manager, logs. | Same region as today's Encore Cloud `euw1`, Bedrock (ADR 0007) and the scan buckets (ADR 0004). |

### 3.1 RDS vs keeping Neon

On an AWS environment Encore can also use a Neon database ("Neon database" in the Database section), but
only from a Neon account **we** connect (App Settings → Integrations → Neon). The current prod branch is in
Encore's Neon account, so it cannot be imported as-is; whether "Branch from Encore environment" works across
accounts is open question Q3.

| | RDS (recommended) | Neon (own account) |
| --- | --- | --- |
| Region / residency | eu-west-1, inside our VPC, our account | Neon's AWS regions in the EU are Frankfurt and London (eu-west-1 was not listed when checked; confirm in Neon's region list): data leaves the app's region, and Neon stays a sub-processor |
| Latency | sub-millisecond, private subnet | public internet from Ireland: ≈10–15 ms per round trip to London, more to Frankfurt; an endpoint with 20 sequential queries gains ≈0.2–0.3 s; traffic also pays NAT data processing |
| Backups | automated backups + PITR (1–35 days), manual snapshots, Multi-AZ failover | history retention per plan (1–30 days), branches |
| Branching | none (previews keep branching from Encore Cloud `staging`) | instant branches (preview data, drills) |
| Cost (prod) | `db.m6g.large` Multi-AZ ≈ USD 240–260/month + storage ≈ USD 10 | always-on 1–2 CU ≈ USD 100–250/month + storage; cheaper when idle (staging) |
| Ops | Encore manages roles, migrations, version upgrades (reboot) | Encore manages roles; Neon manages compute |
| Choice is final | the database type is chosen when the environment is created and cannot be changed (Encore docs) | same |

Verdict: **RDS** for `prod-aws` (latency, residency, backups under our control). `staging-aws` uses RDS
too, so the trial measures the real thing. Neon remains reasonable for cheap, mostly idle environments.

### 3.2 Monthly cost (eu-west-1, on-demand list prices, USD; check with the AWS Pricing Calculator)

| Item | `staging-aws` | `prod-aws` |
| --- | --- | --- |
| Fargate 2 vCPU / 4 GB (≈ 72 per task-month) | 1 task ≈ 72 | 2 tasks ≈ 145 (4 at peak ≈ 290) |
| Application Load Balancer (hours + LCUs) | ≈ 20–30 | ≈ 25–40 |
| NAT gateway (1 or 2 AZs, + 0.048/GB) | ≈ 35–75 | ≈ 35–75 |
| RDS | `db.t4g.medium` single-AZ ≈ 55–60 | `db.m6g.large` Multi-AZ ≈ 250–270 (Encore's default `db.m5.large` Multi-AZ ≈ 280–300) |
| ElastiCache | 1 small node ≈ 25 (default `cache.m6g.large` ≈ 120) | `cache.t4g.small` ×2 ≈ 50 (default `cache.m6g.large` ×2 ≈ 240) |
| SQS / SNS (181 queues long-polled per task) | ≈ 10–30 | ≈ 15–60 |
| Secrets Manager (≈ 0.40 per secret) | ≈ 25–30 | ≈ 25–30 |
| CloudWatch Logs + metrics | ≈ 10–20 | ≈ 15–40 |
| S3, CloudFront, ECR, GuardDuty scan | ≈ 5 | ≈ 5–15 |
| **Total** | **≈ 260–330 right-sized** (≈ 400–450 on Encore's defaults) | **≈ 570–700 right-sized** (≈ 850–950 on Encore's defaults) |

Encore Cloud's own plan fee is separate and not covered here (Q6). The 48-hour cost check (Phase A step 12)
replaces these estimates with real numbers before production is created.

## 4. Repository changes (this PR; inert until the environments exist)

| File | Change |
| --- | --- |
| `services/lib/env-config.ts` | AWS environments follow their type: `staging-aws` (development) → staging values, `prod-aws` (production) → production values. `staging-aws` is in `OWN_API_ORIGIN_ENVS`: its API origin is Encore's `apiBaseUrl` (its custom domain once attached, else `https://staging-aws-academorix-xt52.encr.app`), never `staging.api.academorix.com`, so it never mints emailed links or OAuth callbacks on staging's host. `prod-aws` keeps `https://api.academorix.com` (it takes that host over at the cutover). Tested in `env-config.test.ts`. |
| `.github/workflows/backend.yml` | `env` input accepts `staging-aws` and `prod-aws` (manual runs only; a push to `main` still deploys `staging`). `prod-aws` runs in the GitHub Environment `production` (approval), like `prod`. |
| `tools/scripts/deploy-backend.sh` | Accepts `staging-aws` / `prod-aws`; `prod-aws` asks for the typed commit like `prod`. |
| `tools/scripts/seed-env.sh` | Accepts `staging-aws` (SeedKey from Infisical `dev`, the `type:development` value). `prod-aws` is refused like `prod`; the code policy (`services/lib/seed/policy.ts`) refuses any production-typed environment anyway. |

No other code reads the environment name: providers switch on the environment **type** (`stripe.ts`,
`fatoora.ts`, `uae-pass.ts`, `notifications/core.ts`, `verification/api.ts`), the seed policy on type +
name, the console and landing builds on their own `VITE_API_URL` / `ACADEMORIX_API_URL`. CORS
(`services/encore.app`) lists caller origins, which do not change.

## 5. Secrets: the full list, and who needs a new value

Encore applies a secret to an environment through selectors: by **type** (`type:development`,
`type:production`) or by **environment** (`id:<env>`). A new environment automatically gets every value set
by its type, so only the values set for one environment by id need copying. Values come from Infisical
(`/services/backend`, the matching environment), never from chat or a file.

All 69 names declared in code (`grep -rhoE 'secret\(\s*"[A-Za-z0-9_]+"' services packages`):

AnthropicApiKey, AppleClientSecret, AppleSignInKeyId, AppleSignInPrivateKey, AppleTeamId,
AppleWalletCertificate, AppleWalletPassTypeId, AppleWalletPrivateKey, AppleWalletTeamId,
AppleWalletWwdrCertificate, AuditHashPepper, BedrockApiKey, BetterAuthApiKey, BetterAuthSecret,
CalendarTokenEncryptionKey, CloudflareApiToken, DemoAccountPassword, DiditApiKey, DiditKybWorkflowId,
DiditKycWorkflowId, DiditWebhookSecret, ExpoAccessToken, FootbarClientSecret, FootbarTokenEncryptionKey,
FootbarWebhookPathToken, Ga4MeasurementProtocolSecret, GoogleCalendarClientSecret, GoogleClientSecret,
GoogleWalletIssuerId, GoogleWalletPrivateKey, GoogleWalletServiceAccountEmail, IntercomIdentitySecret,
LeadUnsubscribeSigningKey, MetaConversionsApiToken, MicrosoftCalendarClientSecret, MicrosoftClientSecret,
OcrAwsAccessKeyId, OcrAwsSecretAccessKey, PickupCodePepper, ProviderCredentialKey, RecordQrSigningKey,
ResendApiKey, ResendWebhookSecret, ScanAwsAccessKeyId, ScanAwsSecretAccessKey, SeedKey, SentryDsn,
SettingsEnvelopeKey, ShortLinkSigningKey, SlackOpsWebhook, StripeBillingWebhookSecret,
StripeConnectClientId, StripeConnectWebhookSecret, StripeSecretKey, StripeWebhookSecret, TwilioAccountSid,
TwilioApiKeySecret, TwilioApiKeySid, TwilioAuthToken, TwilioVerifyServiceSid, UaePassClientId,
UaePassClientSecret, UnifonicAppSid, UnifonicWebhookSecret, WebhookSecretKeyring, WebPushVapidPrivateKey,
WhatsAppAccessToken, WhatsAppAppSecret, WhatsAppWebhookVerifyToken, ZatcaCredentialKey.

### 5.1 `staging-aws`

**List A — required (31): set only for the `staging` environment, no `type:development` value**, so
`staging-aws` has nothing until they are set (copy staging's value):

AnthropicApiKey, AppleSignInKeyId, AppleSignInPrivateKey, AppleTeamId, AppleWalletCertificate,
AppleWalletPassTypeId, AppleWalletPrivateKey, AppleWalletTeamId, AppleWalletWwdrCertificate, DiditApiKey,
DiditKycWorkflowId, DiditWebhookSecret, GoogleWalletIssuerId, GoogleWalletPrivateKey,
GoogleWalletServiceAccountEmail, LeadUnsubscribeSigningKey, ResendWebhookSecret, ScanAwsAccessKeyId,
ScanAwsSecretAccessKey, SentryDsn, ShortLinkSigningKey, SlackOpsWebhook, StripeBillingWebhookSecret,
TwilioApiKeySecret, TwilioApiKeySid, UaePassClientId, UaePassClientSecret, WebhookSecretKeyring,
WhatsAppAccessToken, WhatsAppAppSecret, WhatsAppWebhookVerifyToken.

**List B — only for the data-copy rehearsal and the staging swap (27):** set by `type:development` (so
`staging-aws` already has *a* value) **and** overridden for `staging`. A fresh, seeded `staging-aws` works
with the `type:development` value; a copy of **staging's data** needs staging's exact value, because these
encrypt, sign or hash stored data (sessions, calendar / Footbar tokens, settings envelopes, provider
credentials, pickup codes, QR and short links):

AppleClientSecret, BedrockApiKey, BetterAuthApiKey, BetterAuthSecret, CalendarTokenEncryptionKey,
DemoAccountPassword, ExpoAccessToken, FootbarClientSecret, FootbarTokenEncryptionKey,
FootbarWebhookPathToken, GoogleCalendarClientSecret, GoogleClientSecret, IntercomIdentitySecret,
PickupCodePepper, ProviderCredentialKey, RecordQrSigningKey, ResendApiKey, SeedKey, SettingsEnvelopeKey,
StripeConnectWebhookSecret, StripeSecretKey, StripeWebhookSecret, TwilioAccountSid, TwilioAuthToken,
UnifonicAppSid, UnifonicWebhookSecret, ZatcaCredentialKey.

Everything else (CloudflareApiToken, DiditKybWorkflowId, Ga4MeasurementProtocolSecret,
MetaConversionsApiToken, MicrosoftCalendarClientSecret, MicrosoftClientSecret, OcrAws*, StripeConnectClientId,
TwilioVerifyServiceSid, WebPushVapidPrivateKey) arrives through `type:development` with no override.

### 5.2 `prod-aws`

Every `type:production` value applies to `prod-aws` automatically and is **identical** to `prod`'s, so
sessions, encrypted columns and signed links survive the cutover. **List C — required (22): set only for the
`prod` environment** (copy prod's exact value; several sign or encrypt stored data):

AppleSignInKeyId, AppleSignInPrivateKey, AppleTeamId, AppleWalletCertificate, AppleWalletPassTypeId,
AppleWalletPrivateKey, AppleWalletTeamId, AppleWalletWwdrCertificate, DiditApiKey, DiditKycWorkflowId,
DiditWebhookSecret, GoogleWalletIssuerId, GoogleWalletPrivateKey, GoogleWalletServiceAccountEmail,
LeadUnsubscribeSigningKey, ShortLinkSigningKey, SlackOpsWebhook, TwilioApiKeySecret, TwilioApiKeySid,
UaePassClientId, UaePassClientSecret, WebhookSecretKeyring.

### 5.3 How to copy (**You**, in your own terminal)

One name at a time; the value goes from Infisical to Encore through a pipe and is never printed, put on a
command line or written to a file. Check `encore secret set --help` once: it reads the value from stdin
when not a terminal.

```bash
cd services   # the linked Encore app
for name in AnthropicApiKey AppleSignInKeyId ...; do      # list A (then B for the rehearsal)
  infisical secrets get "$name" --env=staging --path=/services/backend --plain --silent \
    | encore secret set --env staging-aws "$name" || echo "FAILED: $name"
done
```

For `prod-aws` use `--env=prod` in Infisical and `--env prod-aws` in Encore with list C. If Infisical
lacks a name, read it in Encore → Secrets for the source environment and enter it by hand at the prompt
(`encore secret set --env staging-aws <Name>`). Then **Encore → Secrets** must show every name in sections
5.1/5.2 as set for the new environment. Secret changes reach a running environment at its next deploy.

## 6. Phase A — `staging-aws` trial

Goal: prove that the app runs on Fargate + RDS + ElastiCache + SQS in eu-west-1, that 2 vCPU / 4 GB holds the
heaviest job, rehearse the data copy, and measure the real cost. Staging, previews and production are not
touched.

### Owner steps (Phase A)

1. **Create the environment.** app.encore.dev → `academorix-xt52` → Environments → **Create env**:
   name `staging-aws`; type **Development**; deploy trigger **Manual** (never branch push: CI owns rollouts);
   infrastructure approval **Manual**; cloud **AWS**, connection `academorix` (account 591473336656),
   region **eu-west-1**; compute **Fargate**; process allocation **Single process**; database
   **Amazon RDS Postgres**. Create.
2. **Approve the infrastructure plan** (Environments → `staging-aws` → the pending rollout). Encore
   provisions the VPC, ALB, NAT, ECR, RDS, ElastiCache, SNS/SQS, S3 buckets, Secrets Manager and IAM roles
   (expect 20–40 minutes; RDS is the slowest).
3. **Right-size it** (Environments → `staging-aws` → Infrastructure): RDS instance class `db.t4g.medium`,
   Multi-AZ off; cache the smallest node offered, one node; compute task **2 vCPU / 4 GB, 1 task** (if the
   page exposes min / max, 1 / 2). Note in the Linear issue anything the page does not let you change.
4. **AWS Budgets** (AWS console, account 591473336656 → Billing → Budgets): a monthly cost budget of USD 400
   with alerts at 80 % and 100 % to your email.
5. **Copy the secrets** of section 5.1 list A with `--env staging-aws` (section 5.3). Then check Encore →
   Secrets shows all 31 set for `staging-aws`.
6. **Custom domain.** Encore → `academorix-xt52` → Settings → Custom Domains → add
   `staging-aws.api.academorix.com` for `staging-aws`; in Cloudflare DNS (zone academorix.com) add the CNAME
   Encore shows, **DNS only** until Encore says the certificate is issued; add a **no-Worker route** for
   `staging-aws.api.academorix.com/*` so the console's `*/*` catch-all never takes it
   (memory note "Cloudflare route exclusions"). Then switch it to Proxied and copy the WAF rules from
   `api-waf.md`.
7. **First deploy.** GitHub → Actions → backend → Run workflow: env `staging-aws`, skip-tests ✓, sha = the
   last green `main` commit (or `bash tools/scripts/deploy-backend.sh staging-aws <sha>`). Approve the
   infrastructure change if Encore asks. Redeploy once after step 6 so `apiBaseUrl` carries the custom
   domain.
8. **Seed the demo world:** `SEED_API_URL=https://staging-aws.api.academorix.com bash tools/scripts/seed-env.sh staging-aws`.
   A `refused (404)` means the SeedKey in Infisical `dev` is not the `type:development` value in Encore:
   run step 5's loop for `SeedKey` too.
9. **Tell Claude "staging-aws is up"**: Claude runs the smoke and load checks (section 6.2) and reports.
10. **Optional, recommended before production: rehearse the data copy** staging → `staging-aws` with
    section 7.3 (copy list B first). It times the real procedure and proves the restore method. Afterwards
    reseed or leave the copy; `staging-aws` is disposable.
11. **48-hour cost check:** AWS Cost Explorer → last 2 days, daily, group by Service (and by the
    `encore-env` tag if Encore tags resources) → multiply by 15 and compare with section 3.2; write the
    number in the Linear issue.
12. **Decide:** go to Phase B, keep `staging-aws` as the new staging (section 6.3), or delete it
    (Environments → `staging-aws` → Delete, then **approve the infrastructure deletion**: Encore never
    destroys AWS resources on its own).

### 6.2 Smoke and load (Claude, after step 9)

- `API_URL=https://staging-aws.api.academorix.com node tools/scripts/provider-smoke.mjs` (sign-in providers
  enabled, API answers); the console flows in `docs/standards/release-smoke-checklist.md` against
  `staging-aws` through the API (sign-in with a demo account, schedule, attendance, a file upload reaching
  `clean` through the scan bucket, a notification email to the Resend test inbox).
- Pub/sub and cron: Encore → `staging-aws` → Pub/Sub shows deliveries on `file-derive`, `notifications-*`;
  Cron Jobs shows recent successful runs; SQS dead-letter queues stay empty.
- Two-task check (temporarily set 2 tasks): Live Board / presence room edits from two browsers converge
  (the room logs live in the shared Redis); rate limits count across tasks.
- **Load test — the heaviest jobs, against the 2 vCPU / 4 GB task, one task:**
  1. `seed-env.sh staging-aws --reset` (full wipe + demo world; the job that crashed prod), twice back to back;
  2. the App Review academy: `POST /ops/seed-demo` with `{"mode":"review"}` and the `X-Seed-Key` header;
  3. imports: `POST /people/athletes/import` and `POST /people/guardians/import` with a 2,000-row
     synthetic CSV while (1) runs;
  4. 50 concurrent readers on list endpoints during all of it (k6 or autocannon from ci-box, never the Mac).
  **Pass:** no task restart (ECS → service → Events, no "task stopped"), memory peak < 70 % (CloudWatch
  `MemoryUtilization`), CPU < 85 % sustained, p95 latency on read endpoints < 800 ms, zero 5xx outside
  deliberate 429s. **Fail:** raise the task to 4 vCPU / 8 GB and rerun; record the size that passes.

### 6.3 Optional: `staging-aws` becomes staging

If the trial passes and the owner wants a single staging: move the custom domain
`staging.api.academorix.com` from `staging` to `staging-aws` (Encore → Custom Domains), copy list B so the
copied data stays readable, copy the data (section 7.3), and Claude opens one PR that removes `staging-aws`
from `OWN_API_ORIGIN_ENVS` and makes `backend.yml` deploy `staging-aws` on push to `main`. The console and
landing staging builds need no change (same API host). Previews keep branching from the Encore Cloud
`staging` while it exists.

## 7. Phase B — production cutover

### 7.1 Before the window (days ahead)

1. **You:** create `prod-aws` exactly like Phase A step 1 but type **Production**, then approve, then size
   it: RDS `db.m6g.large` **Multi-AZ**, backup retention 14 days; cache `cache.t4g.small` Multi-AZ (or the
   smallest offered); Fargate **2 vCPU / 4 GB, min 2 / max 4** (or the size the load test proved). AWS Budget
   USD 900/month with alerts.
2. **You:** copy section 5.2 list C with `--env prod-aws` (values from Infisical `prod`).
3. **Claude** (GitHub Actions, env `prod-aws`, approval in `production`): deploy the **same commit prod
   runs**. Migrations create the empty schema in all 38 databases. Do not seed (refused anyway).
4. **Claude:** smoke the empty `prod-aws` on its encr.app URL (`/health`-style reads answer, crons run with
   nothing to do, no errors in logs).
5. **You:** in Encore → Custom Domains, prepare (do not move yet) — read how `api.academorix.com` is
   attached today and whether a domain can be moved between environments in one step (Q4). Confirm
   `api.academorix.com` is **Proxied** in Cloudflare (`api-waf.md` step 1): the maintenance gate below is a
   Cloudflare rule.
6. **You:** pick the window (low traffic: e.g. Friday 22:00–02:00 Gulf time) and, 72 h and 24 h before, post
   the banner: ops console → Announcements → **Operational** + message ("Scheduled maintenance <date
   time>, up to 2 hours; the apps will be unavailable") with the end time. Email academy owners if the
   pilot list warrants it.
7. **Claude:** freeze merges to `main` for backend paths from 24 h before the window; prod and prod-aws on
   the same commit.
8. **Go / no-go (24 h before):** Phase A passed; data-copy rehearsal done and timed under the window
   budget; list C set; `prod-aws` deployed and healthy; rollback steps read by whoever is on call.

### 7.2 In the window (order matters)

| # | Step | Who |
| --- | --- | --- |
| 1 | Ops console → Announcements → **Maintenance** (replaces every console with the notice). | You |
| 2 | **Close the gate:** Cloudflare → academorix.com → Security → WAF → custom rule "aws-cutover": `http.host eq "api.academorix.com" and ip.src ne <your IP>` → Block (or a 503 custom response). Mobile and console now get errors; webhooks fail and the providers retry (Stripe up to 3 days, Resend and Didit with backoff). | You |
| 3 | **Stop side effects on the old `prod`:** in Encore → Secrets, for each sender secret change its `type:production` selector to `prod-aws` only, or for the env-specific ones remove the `prod` value (it stays in Infisical): ResendApiKey, TwilioAccountSid, TwilioAuthToken, TwilioApiKeySid, TwilioApiKeySecret, UnifonicAppSid, WhatsAppAccessToken, ExpoAccessToken, WebPushVapidPrivateKey, StripeSecretKey, SlackOpsWebhook, MetaConversionsApiToken, Ga4MeasurementProtocolSecret. Then redeploy `prod` (same commit) so it starts without them: its crons can no longer email, text, push or charge from stale data. | You (secrets), Claude (redeploy) |
| 4 | Wait 5 minutes for in-flight pub/sub to drain (Encore → `prod` → Pub/Sub: no backlog). | Claude |
| 5 | **Snapshot** counts: `RESTORE_CHECK_URL=<prod, from your shell> node tools/scripts/restore-check.mjs snapshot > /tmp/cutover-snap.json` (names and numbers only). | You run, Claude reads |
| 6 | **Copy the data, per database** (section 7.3). | Claude with you (credentials stay in your shell) |
| 7 | **Verify** counts and migrations: `RESTORE_CHECK_URL=<prod-aws> node tools/scripts/restore-check.mjs verify /tmp/cutover-snap.json` for each database; must print no mismatch. | You run, Claude reads |
| 8 | **Move the hostname:** Encore → Custom Domains → `api.academorix.com` from `prod` to `prod-aws`; the Cloudflare CNAME target changes only if Encore says so. Then redeploy `prod-aws` (same commit) so `apiBaseUrl` is the custom domain. | You, Claude |
| 9 | **Verification checklist** (7.4) through the gate (your IP). | Claude + You |
| 10 | Go / no-go → **open the gate** (delete the WAF rule), ops console (now on `prod-aws`, whose copied platform status still says maintenance) → Announcements → **Operational**. | You |
| 11 | Watch for 2 h: 5xx rate, task memory, RDS CPU / connections, SQS dead-letter queues, Sentry, provider webhook dashboards (retries now succeed). | Claude |

### 7.3 Data copy, per database (rehearsed on `staging-aws` first)

Source: the Neon branch behind `prod` (through Encore: `encore db proxy --env prod` / `encore db conn-uri
<db> --env prod`). Target: the RDS behind `prod-aws`, reachable only through Encore's proxy (Emissary):
`encore db proxy --env prod-aws`. Use the database's **admin** role on both sides (check
`encore db proxy --help` / `encore db shell --help` for the role flag; the admin role owns the tables
because migrations run as it). Connection strings live in the operator's shell only.

The schema is already there (step 3 of 7.1, same commit), so copy **data only**:

1. Per database `<db>` (all 38: ai, iam, ocr, audit, files, forms, config, people, safety, studio, wallet,
   finance, medical, reports, support, tenancy, activity, commerce, identity, settings, webhooks, assistant,
   documents, frontdesk, marketing, messaging, structure, wearables, attendance, facilities, onboarding,
   scheduling, competition, development, verification, calendar_sync, notifications, person_registry):
   `pg_dump --format=custom --data-only --no-owner --no-privileges --exclude-table=schema_migrations <src>`
   (pg_dump 18 client, matching the server major).
2. On the target, as the table owner, in one session: for every table with `relforcerowsecurity`,
   `ALTER TABLE … NO FORCE ROW LEVEL SECURITY` (the owner then bypasses RLS, so tenant policies and the
   restrictive medical / safeguarding policies cannot filter or reject the load; `app.bypass_rls` alone is
   not enough because append-only tables such as the audit log have no bypass policy); and
   `ALTER TABLE … DISABLE TRIGGER USER` on tables with user triggers (`SELECT tgrelid::regclass, tgname FROM
   pg_trigger WHERE NOT tgisinternal`), so append-only guards and `updated_at` triggers neither block nor
   rewrite the copied rows.
3. `pg_restore --data-only --single-transaction --no-owner --no-privileges --exit-on-error -d <target>`.
   pg_dump orders tables by foreign keys; if a circular reference is reported, restore that database with
   `--disable-triggers` as the RDS master user instead (the master credentials are in our AWS Secrets
   Manager).
4. Re-enable: `ENABLE TRIGGER USER` and `FORCE ROW LEVEL SECURITY` on exactly the tables changed in step 2,
   then check `SELECT count(*) FROM pg_class WHERE relkind='r' AND relrowsecurity AND NOT relforcerowsecurity`
   equals the source's number (normally 0 outside global tables). **Never open the gate with FORCE off.**
5. Sequences come with the data dump (`setval`); spot-check one per database.
6. Order: `identity`, `iam`, `tenancy` first (sign-in works early for verification), then the rest in any
   order; parallel 4 at a time is fine. Medical, safety and messaging hold special-category data: the dump
   files stay on the operator's encrypted disk (or a ci-box tmpfs), are never uploaded anywhere else, and are
   shredded after the 7-day rollback period.

Objects in `care-files` (and `brand-assets`): copy bucket to bucket **before** the window
(`aws s3 sync` from the Encore Cloud bucket is not possible without its credentials; ask Encore support for
an export or a copy into our bucket, Q5), then a delta copy in the window. Until Q5 is answered, a file
uploaded before the cutover may be missing on `prod-aws`: this is a blocker for Phase B, not Phase A.

Cache: not copied (rebuilt; idempotency keys older than the window do not matter while the gate was
closed). Pub/sub: drained in step 4, nothing to copy.

### 7.4 Verification checklist (through the gate)

- [ ] `restore-check verify` clean for every database; FORCE RLS back on (7.3 step 4).
- [ ] Sign in on the console (password, Google, Apple), on iOS and Android (existing session survives: same
      `BetterAuthSecret`).
- [ ] An academy's dashboard, a schedule, an athlete with a medical card (coach in session window), a
      document download (`care-files` object present), a short link and a QR (same signing keys).
- [ ] Encore → `prod-aws` → Cron Jobs run; Pub/Sub delivers; no dead letters.
- [ ] Stripe: Dashboard → Developers → Webhooks: resend one recent event to each endpoint, 2xx.
- [ ] Resend, Didit, WhatsApp, Footbar: one test or replayed event each, 2xx.
- [ ] Outbound: one email (Resend), one push, one SMS to an owner device, from `prod-aws`.
- [ ] Ops console (`apps/operator`) reads health from `prod-aws`.
- [ ] CloudWatch: memory < 50 %, no task restarts; RDS CPU < 50 %.

### 7.5 Webhooks and OAuth: the hostname does not change

Because `api.academorix.com` moves with the cutover, **no provider needs repointing**. Check each one shows
exactly these (and not an `*.encr.app` URL) before the window:

| Provider | URL on `https://api.academorix.com` | Signing secret |
| --- | --- | --- |
| Stripe (payments) | `/webhooks/stripe` | StripeWebhookSecret |
| Stripe Connect | `/webhooks/stripe/connect` | StripeConnectWebhookSecret |
| Stripe Billing | `/webhooks/stripe/billing` | StripeBillingWebhookSecret |
| Resend | `/notifications/webhooks/resend` | ResendWebhookSecret |
| Didit | `/verification/webhooks/didit` | DiditWebhookSecret |
| Footbar | `/integrations/footbar/webhook/<path token>` + OAuth `/integrations/footbar/callback` | FootbarWebhookPathToken |
| WhatsApp (Meta) | `/notifications/webhooks/whatsapp` | WhatsAppAppSecret, WhatsAppWebhookVerifyToken |
| SMS (Twilio / Unifonic, BYO per academy) | `/notifications/webhooks/sms/<provider>/<tenantId>` | UnifonicWebhookSecret / Twilio auth |
| Google / Microsoft calendar OAuth | `/integrations/calendar/google/callback`, `/integrations/calendar/microsoft/callback` | — |
| Sign-in OAuth (Better Auth, base `/auth`) | `/auth/callback/google`, `/auth/callback/apple`, `/auth/callback/microsoft`, UAE PASS `/auth/oauth2/callback/uaepass` (confirm in the UAE PASS portal) | — |

For the `staging-aws` trial the host **does** differ (`staging-aws.api.academorix.com`): only add it to a
provider's allowed callbacks / webhook endpoints if that provider is part of the trial checks (Google sign-in
in GCP project academorix-staging, Footbar staging app, Stripe test-mode endpoint). Everything else is tested
on `staging` as today.

### 7.6 Rollback (keep the old `prod` warm for 7 days)

The old `prod` keeps running (without sender secrets, step 3) and its Neon branch keeps the pre-cutover data.

- **Before the gate opens** (any failed check in 7.4): move `api.academorix.com` back to `prod`, restore the
  sender secrets' `type:production` selector / `prod` values, redeploy `prod`, set Announcements →
  Operational on `prod`, open the gate. No data was written on `prod-aws`; nothing lost.
- **After the gate opened** (problem found later): close the gate again, copy the data **back** with 7.3
  (source `prod-aws`, target `prod`; snapshot / verify the same way), then as above. Every write since the
  cutover is kept. Decide within 7 days; afterwards the old environment is deleted.
- Day 7 (no rollback): **You** delete the Encore Cloud `prod` environment (and approve the deletion), shred
  the dump files, update `backups-and-restore.md` (RDS PITR replaces Neon history), `docs/staging.md` and the
  legal sub-processor / region text (Q7).

## 8. Risks

| Risk | Mitigation |
| --- | --- |
| Duplicate side effects from two production environments (crons in both send reminders, charge, push) | Sender secrets removed from the old `prod` and redeployed before the copy (7.2 step 3). `prod-aws` has an empty database until the window, so its crons have nothing to act on. |
| Copied data unreadable (sessions, encrypted tokens, signed links) | Same values: `type:production` secrets are shared; list C copied exactly; `restore-check` + 7.4 checks. |
| RLS left disabled after the load | 7.3 step 4 check is a go/no-go item; the rehearsal proves it. |
| `care-files` objects not copied (Encore Cloud bucket is Encore's) | Q5 with Encore support before Phase B; Phase B blocked until answered. |
| Cost above estimate (Encore defaults: `db.m5.large` Multi-AZ, `cache.m6g.large` Multi-AZ, NAT per AZ) | Right-size in step 3; 48 h cost check; AWS Budget alerts. |
| Multi-instance behaviour not seen before (two tasks: Live Board rooms, rate limits, in-process state) | Two-task check in 6.2; the cache becomes shared Redis, which the code already assumes (`presence/log`, `studio-sync/log` keyspaces). |
| Webhook retries after the gate opens (burst) | Providers retry with backoff; at-least-once handlers are idempotent (dedupe keys); watch 5xx for the first 2 h. |
| Window overrun (38 databases) | Rehearsal timing; parallel 4; identity / iam / tenancy first; the go / no-go names a hard stop time after which rollback starts. |
| Residency / legal text | eu-west-1 is today's region too, but the hosting provider changes (Encore Cloud → our AWS account) and Neon drops out as a sub-processor: legal text update (18.8). |

## 9. Open questions for the owner

- **Q1 — Sizing knobs.** Does the Encore dashboard let you set the Fargate task CPU / memory and min / max
  task count, the RDS class / Multi-AZ, and the ElastiCache node type for an AWS environment? (Encore's docs
  list the RDS settings as editable; compute and cache sizing are not documented.) Answer after Phase A step 3.
- **Q2 — Region.** Earlier decision 5 (`owner-decisions-2026-10-11.md`, REMAINING-TASKS 6.1) named AWS
  **me-central-1** for residency; this plan uses **eu-west-1** as approved on 2026-10-24. Confirm
  eu-west-1 is final (the database type and region cannot change after creation).
- **Q3 — Neon branching across accounts.** Should we ask Encore support whether `prod-aws` (Neon option)
  could "Branch from Encore environment `prod`"? Only relevant if you prefer Neon over RDS (3.1 recommends
  RDS).
- **Q4 — Custom domain move.** Ask Encore support how to move `api.academorix.com` from `prod` to
  `prod-aws` with the least downtime (does the certificate re-issue, how long).
- **Q5 — `care-files` export.** Ask Encore support for a copy of the Encore Cloud `care-files` (and
  `brand-assets`) objects into the `prod-aws` bucket (or temporary read credentials). Blocks Phase B.
- **Q6 — Encore plan.** Does the Encore Cloud plan price change with own-cloud environments (per-seat vs
  per-environment)? Not in the cost table.
- **Q7 — Legal text.** After the cutover the region text says AWS eu-west-1 in the Figentra/Academorix AWS
  account (not me-central-1, not Encore Cloud); Neon leaves the sub-processor list. Counsel row 18.8.
- **Q8 — Keep `staging-aws` after the trial?** As the new staging (6.3), as a pre-prod mirror (≈ USD 300/month),
  or deleted.
- **Q9 — Scan buckets' account.** Are `academorix-scan-*` in account 591473336656? If yes, a follow-up ADR
  can scan `care-files` in place (ADR 0004 revival trigger) and drop the copy.
