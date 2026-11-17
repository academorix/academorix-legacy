# UAE environments: the ordered checklist, ours and the owner's

Status: written 2026-11-17 from the repository as it stands that day. Names only; no secret value is written here, and
no step below asks an agent to see one. Nothing in this file deploys anything.

Goal, in the owner's rule: **all data stays in the UAE (AWS `me-central-1`)**.

- (a) **UAE staging**: Encore environment `staging-aws`, API `https://api.academorix.online`, Cloudflare zone
  `academorix.online`.
- (b) **UAE production**: Encore environment `prod-aws`, API `https://api.academorix.com` once it is moved, Cloudflare zone
  `academorix.com`.

This is a checklist over the runbooks that own the detail: `docs/runbooks/infra-platform.md` (AWS side, "§" below),
`docs/runbooks/review-loop.md` (Encore, DNS, cutover; "RL §"), `docs/runbooks/ci.md` (production approval),
`docs/runbooks/integrations-and-secrets.md`, `docs/runbooks/incident.md` §3 and `docs/runbooks/backups-and-restore.md`.
When this file and one of those disagree, that runbook wins; fix this file.

## How to read it

- **OURS**: a lane or the build lane can do it in the repository (a commit, a script, a test). Nothing here needs an
  account, a console or a value.
- **OWNER**: an account, console, DNS, secret or approval step only the owner does. The exact command or click path is
  given. Agents never hold the owner's admin credentials, never set a secret value and never write `/approve`.
- Each step ends with **Done when**, the check that proves it. A step is not done until its check passes.
- **unknown: <what> (ask the owner)** marks a fact this repository does not state. Nothing is guessed. All of them are
  collected in "Unknowns" at the end.
- Steps are numbered once, in the order they are done. Parts 1 to 3 are shared by both environments (once per account).
  Part 4 is staging, part 5 production, part 6 rollback.

## Fixed facts (all from the repository)

| Fact | Value | Source |
| --- | --- | --- |
| AWS account (KS) | `393764321955` | `infra/platform/src/config.ts` `DEFAULT_ACCOUNT`, `infra-platform.md` |
| Data region | `me-central-1` (UAE). `eu-west-1`: status page only. `us-east-1`: budgets only. Neither holds personal data | `infra-platform.md`, ADR 0044, ADR 0046 |
| Repository | `academorix/academorix-legacy` | `bootstrap.sh`, `config.ts` |
| OIDC subject prefix (GitHub's immutable form) | `repo:academorix@298895523/academorix-legacy@1394036842` | `config.ts` `DEFAULT_GITHUB_SUB_PREFIX` |
| Encore app | `academorix-xt52`. Environments `staging-aws` (type Development) and `prod-aws` (type Production) exist, **not deployed yet** as of `docs/HANDOVER.md` §5.1 | `HANDOVER.md`, ADR 0046 |
| Encore's own URLs | `https://staging-aws-academorix-xt52.encr.app`, `https://prod-aws-academorix-xt52.encr.app` | `backend.yml` HEALTH_URL, `review-loop.md` |
| Repository variables that switch the backend | `STAGING_ENCORE_ENV` (set to `staging-aws`), `PROD_ENCORE_ENV` (set to `prod-aws`; only `prod` or `prod-aws` are accepted) | `backend.yml`, `ci.md` |
| Approvers | repository variable `PRODUCTION_APPROVERS` (logins; each must be a repository admin) | `ci.md` "Production approval" |
| Secret flow | Infisical first (EU instance `https://eu.infisical.com`), then the repository's sync scripts. Never `encore secret set` or `wrangler secret put` by hand | `tools/scripts/secrets/*`, `integrations-and-secrets.md` |
| Cache node type of the ops apps (infra/platform) | `cache.t3.micro`: `cache.t4g.*` has no offering in `me-central-1` (read in the KS account on 2026-11-17). Another commit switches the default in `infra/platform/src/config.ts` tonight; this file does not change it | `config.ts` `cacheNodeType` |

Two different things are called "the database and the cache" below; keep them apart:

1. **The product backend's** (Encore): PostgreSQL databases and caches that Encore Cloud provisions inside the linked AWS
   account for each Encore environment. Sized and managed from the Encore dashboard, not from this repository.
2. **The ops apps'** (infra/platform, `AcademorixOpsData-<stage>`): RDS PostgreSQL and ElastiCache Valkey for Chatwoot,
   Twenty and GlitchTip. Defined in `infra/platform/src/ops-data-stack.ts`.

---

## Part 1. Account and region prerequisites (once per account)

### 1. [OWNER] Tools and admin credentials on the owner's Mac

- Install: `aws` CLI v2, the repository's `pnpm`, `gh` (signed in as a repository **admin**), `infisical` CLI (logged in
  to the EU instance), `encore` CLI (logged in), `jq`, and for the ops apps the Session Manager plugin
  (`brew install --cask session-manager-plugin`). Docker is needed once, for the image-cache check (`infra-platform.md` §4).
- Put admin credentials for the account in your shell. Never give them to an agent.
- **Done when:** `aws sts get-caller-identity --query Account --output text` prints `393764321955`, and
  `gh auth status` and `infisical user` / `infisical login` show you signed in.

### 2. [OWNER] Enable `me-central-1`

- AWS console, account menu (top right) -> **Account** -> **AWS Regions** -> Middle East (UAE) `me-central-1` ->
  **Enable** if it is not already enabled.
- **Done when:** `aws account get-region-opt-status --region-name me-central-1 --query RegionOptStatus --output text`
  prints `ENABLED` or `ENABLED_BY_DEFAULT`. (`bootstrap.sh` refuses to run otherwise.)

### 3. [OWNER] Read what `me-central-1` offers and allows in this account

The repository chose instance classes without a measured list for the UAE (the cache class already had to change).
Read the facts once, before anything is sized.

```bash
# RDS: the class the ops database uses (defaults db.t4g.small staging / db.t4g.medium production)
aws rds describe-orderable-db-instance-options --region me-central-1 --engine postgres \
  --db-instance-class db.t4g.small --query 'length(OrderableDBInstanceOptions)'
# ElastiCache: the class the ops cache uses
aws elasticache describe-reserved-cache-nodes-offerings --region me-central-1 \
  --cache-node-type cache.t3.micro --query 'length(ReservedCacheNodesOfferings)'
# Fargate quota (the ops apps and the CI cache run on ECS Fargate)
aws service-quotas list-service-quotas --service-code fargate --region me-central-1 \
  --query 'Quotas[].[QuotaName,Value]' --output table
```

- **Done when:** the RDS count is greater than 0 (if it is 0, report it: `ops.<stage>.rdsInstanceType` must change in
  `config.ts`, which is step 4); the Fargate quota covers the ops apps (unknown: the vCPU the ops apps need and the quota
  the account has: ask the owner to read it).
- unknown: whether the account's default quotas in `me-central-1` (new UAE accounts start low) are enough for
  Encore's own compute and the ops apps together (ask the owner).

### 4. [OURS] Land the code the pipeline deploys

- `infra/platform`, `.github/workflows/infra-platform.yml` and the cache default `cache.t3.micro` are on `main`. The
  infra pipeline and `bootstrap.sh` run from `main` ("on `main` after this work has merged", `infra-platform.md` §2).
  If step 3 shows RDS `db.t4g.*` is not offered, change `rdsInstanceType` in `config.ts` first (same reason as the cache).
- The checks run once, at the end, by the check session: `pnpm --filter @academorix/infra-platform typecheck` and
  `pnpm --filter @academorix/infra-platform test`.
- **Done when:** `git log origin/main -- infra/platform/src/config.ts` shows the cache commit and the check session
  answered PASS for the lane. unknown: whether `infra/platform` is already on `main` (ask the owner).

### 5. [OWNER] Remove manual leftovers from the old instructions

`infra-platform.md` §1.4: in `me-central-1`, empty and delete the buckets `academorix-scan-staging-aws` and
`academorix-scan-prod-aws` if they exist; remove GuardDuty Malware Protection for them; delete IAM users
`academorix-files-scanner-staging-aws`, `academorix-files-scanner-prod-aws` and `academorix-bedrock` (and their access
keys) if they exist. An existing GuardDuty detector, Access Analyzer, AWS Config recorder or multi-region CloudTrail may
stay (step 6 detects them).

- **Done when:** the first deploy of the upload-scan stack does not stop with "already exists" (step 22 shows
  it). Check now: `aws s3api head-bucket --bucket academorix-scan-staging-aws` answers "Not Found" (404).

---

## Part 2. OIDC and roles (once per account)

The backend rollout (`backend.yml`) does **not** use AWS credentials: it calls Encore's API with an Encore OAuth client
(step 15). GitHub OIDC to AWS is used only by `infra-platform.yml`, and by the video worker's workflow.

### 6. [OWNER] Bootstrap the account (the one manual infra step)

From the repository root on `main`:

```bash
pnpm install
ALERT_EMAIL=<the address for infra alerts> bash infra/platform/scripts/bootstrap.sh
```

It checks the account and region; creates the IAM policies `academorix-cdk-execution` and `academorix-cdk-boundary`;
runs `cdk bootstrap` in `me-central-1`, `eu-west-1` and `us-east-1` with the bounded execution policy (never
AdministratorAccess); stores the alert email in SSM `/academorix/infra/alert-email`; records account-wide services that
already exist (`/academorix/infra/security/<flag>` = `false`); reuses an existing GitHub OIDC provider; and deploys
`AcademorixInfraCi` (the plan role `academorix-infra-plan` and the deploy roles `academorix-infra-deploy-staging` and
`academorix-infra-deploy-production`). Review the IAM changes and answer `y`. Safe to run again.

- It lists every existing role named `Academorix*` / `academorix-*` without the boundary (for example the video
  worker's). Each must get the boundary in its own CDK app before it deploys again (`infra-platform.md` §2).
- Encore's cross-account role is not ours and carries no boundary on purpose; this account's CDK deploys cannot pass or
  assume it (the video worker needs its ARN: `video-worker.md` step 3).
- **Done when:** the script ends with `Done. CI now deploys everything else`; and
  `aws cloudformation describe-stacks --region me-central-1 --stack-name CDKToolkit --query 'Stacks[0].StackStatus' --output text`
  and the same for `AcademorixInfraCi` print `CREATE_COMPLETE` (or `UPDATE_COMPLETE`);
  `aws ssm get-parameter --region me-central-1 --name /academorix/infra/alert-email --query Parameter.Value --output text`
  prints the alert address.

### 7. [OWNER] The OIDC subject, in this order (`infra-platform.md` §3)

The repository setting changes the subject of **every** workflow, so the vault and the other AWS trusts move first.

1. **Infisical first.** `https://eu.infisical.com` -> your organization -> **Access Control** -> **Identities** -> the
   identity behind the repository variable `INFISICAL_IDENTITY_ID` -> **Authentication** -> **OIDC Auth** -> **Edit**.
   Make **Subject** accept the immutable form: `repo:academorix@298895523/academorix-legacy@1394036842:*` (or bind the
   claim `repository` = `academorix/academorix-legacy` and keep that pattern as the subject). Save.
2. **Any other AWS role trusting this repository** (the video worker's `academorix-video-ci-*`): its trust uses the
   immutable prefix and pins its own workflow, e.g.
   `repo:academorix@298895523/academorix-legacy@1394036842:environment:production:job_workflow_ref:academorix/academorix-legacy/.github/workflows/video-worker.yml@refs/heads/main`.
3. **The repository setting:**

   ```bash
   gh api -X PUT repos/academorix/academorix-legacy/actions/oidc/customization/sub \
     -F use_default=false -F use_immutable_subject=true \
     -f 'include_claim_keys[]=repo' -f 'include_claim_keys[]=context' -f 'include_claim_keys[]=job_workflow_ref'
   gh api repos/academorix/academorix-legacy/actions/oidc/customization/sub
   ```

- The deploy roles then match literally
  `repo:academorix@298895523/academorix-legacy@1394036842:environment:<staging|production>:job_workflow_ref:academorix/academorix-legacy/.github/workflows/infra-platform.yml@refs/heads/main`.
  The plan role accepts both forms.
- **Done when:** the second command lists `repo`, `context` and `job_workflow_ref`; a CI run that reads the vault still
  passes; and a run of `infra-platform` shows the "OIDC subject" step printing a `sub` that begins with
  `repo:academorix@298895523/academorix-legacy@1394036842:` and then "Configure AWS credentials" succeeds. To undo the
  setting: the same command with `-F use_default=true`.

### 8. [OWNER] Confirm the alert subscription

After the first production infra deploy, AWS sends "AWS Notification - Subscription Confirmation" to the alert email:
click **Confirm subscription**. (This step cannot be done before step 37.)

- **Done when:** SNS console -> `me-central-1` -> **Subscriptions** -> topic `academorix-infra-alerts` shows
  **Confirmed**.

---

## Part 3. Infisical paths and the sync (the rule, then the lists)

The rule (`integrations-and-secrets.md`, `.agents/rules/secrets.md`): **a human puts the value in Infisical, then runs the
repository's sync script.** Values flow Infisical -> stdin -> destination; nothing is printed or written. Never run
`encore secret set`, `wrangler secret put` or `aws secretsmanager put-secret-value` by hand for these names.

| Destination | Infisical environment and path | Script |
| --- | --- | --- |
| Encore `staging-aws` | `staging`, `/services/backend` | `bash tools/scripts/secrets/sync-to-encore.sh staging env=staging-aws [NAME...]` |
| Encore `prod-aws` | `prod`, `/services/backend` | `bash tools/scripts/secrets/sync-to-encore.sh prod env=prod-aws [NAME...]` |
| Cloudflare Workers (landing) | `staging` or `prod`, `/apps/web` | `bash tools/scripts/secrets/sync-to-worker.sh <infisical-env> [wrangler-env]` |
| Edge proof for the three Workers | `/services/backend` `EdgeWorkerSharedSecret` | `bash tools/scripts/secrets/sync-edge-secret.sh <staging\|prod>` (see step 11) |
| AWS Secrets Manager (infra apps) | `prod`, `/infra` | `bash infra/platform/scripts/sync-secrets.sh [NAME...]` |
| CI and deploys (GitHub, Cloudflare, Encore OAuth) | `staging` / `prod`, `/ci` | Infisical's native GitHub sync, and `INFISICAL_IDENTITY_ID` at runtime |

### 9. [OURS] List the secret names the backend declares, and check what is missing

- `node tools/scripts/secrets/doctor.mjs` lists every `secret("...")` name under `services/` with the files that declare
  it (reads source only; no vault, no value).
- Give the owner the exact list per environment: names, which provider each belongs to (`integrations-and-secrets.md`
  has one section per provider), and which are generated keys the owner makes with `openssl rand -base64 32`.
- **Done when:** the owner has the list, and `docs/runbooks/integrations-and-secrets.md` has a row for every declared
  name (a missing row is a commit for the lane).

### 10. [OWNER] Put the values in Infisical (`staging` first, `prod` later)

- Infisical -> project -> environment `staging` -> `/services/backend` -> every name from step 9 (an empty value
  means "provider off"; Encore refuses to provision while a declared secret is undefined, so empty names are synced too).
  Generated keys: one per environment, never reused between `staging` and `prod`.
- Staging uses test or sandbox provider keys only (Stripe test mode and so on, `integrations-and-secrets.md`).
- Production (part 5) repeats it in `prod` with live keys.
- **Done when:** `bash tools/scripts/secrets/check-secrets.sh staging` lists no `MISSING` or `WRONG` line (it prints
  `OK`, `EMPTY`, `WRONG <reason>` or `MISSING` per name; never a value). For production the same with `prod`, and
  `prod --live` adds one read-only call per provider.

### 11. [OURS] Make the Worker-secret scripts reach the `staging-aws` Workers

`sync-edge-secret.sh staging` sets `EDGE_WORKER_SHARED_SECRET` on the **old** staging Workers (wrangler env `staging`),
not on `staging-aws` (apps `web`, `sites`, `console` each have a `staging-aws` wrangler env). `sync-to-worker.sh` already
takes the wrangler env as its second argument. Add a `staging-aws` choice to `sync-edge-secret.sh` (Infisical env
`staging`, wrangler env `staging-aws`), with a test in the style of the existing scripts' tests.

- Owner's command afterwards (OWNER, run after step 28, when the Workers exist): `bash tools/scripts/secrets/sync-edge-secret.sh staging-aws`
  and `bash tools/scripts/secrets/sync-to-worker.sh staging staging-aws`.
- **Done when:** the script accepts `staging-aws`, `bash -n tools/scripts/secrets/sync-edge-secret.sh` passes, and its
  test is green in the end-of-workflow check. Until then the staging-aws Workers share one per-IP rate counter at the
  relaxed factor (the safe interim in `integrations-and-secrets.md`).

---

## Part 4. UAE staging (Encore `staging-aws`, `api.academorix.online`)

### 12. [OWNER] Confirm the Encore environment is on the UAE account

- Encore Cloud (`https://app.encore.dev`) -> app `academorix-xt52` -> **Environments** -> `staging-aws` ->
  **Infrastructure**.
- **Done when:** the page shows cloud AWS, account `393764321955`, region `me-central-1` (UAE). If the environment is not
  linked to the account, connect the AWS account in the app's cloud-provider settings and (re)create the environment
  there. unknown: the exact current labels of the Encore dashboard for connecting an AWS account and choosing the region
  (ask the owner; they were last used on 2026-11-12 when `staging-aws` and `prod-aws` were made).

### 13. [OWNER] Turn off Encore's own push-to-deploy for `staging-aws`

- Encore -> app -> **Settings** -> **Git** (or the environment's own settings): auto-deploy **off** for `staging-aws`.
  `backend.yml` is the only deploy path (`backend.yml` header).
- **Done when:** a push to a branch creates no rollout in the environment's **Deploys** list.

### 14. [OWNER] Database and cache of the Encore environment (read, size, decide)

Encore provisions the databases and caches in the account; this repository declares them in code
(`services/**/db.ts`, `services/coaching/**/cache.ts`) but not their size.

- Encore -> `staging-aws` -> **Infrastructure**: note the PostgreSQL instance(s) (class, storage, Multi-AZ, backup
  retention) and the cache cluster(s) (node class).
- **Done when:** those facts are written into `docs/runbooks/backups-and-restore.md` (step 47), and the cache node class
  Encore picked is one `me-central-1` offers (the same read as step 3).
- unknown: which instance classes, storage and backup retention Encore picks for `staging-aws` and `prod-aws`, and
  whether Encore's default cache class exists in `me-central-1` (ask the owner; read it from the dashboard).
- unknown: whether `care-files` versioning exists on the AWS environments (the old note says Encore Cloud buckets could
  not be versioned; "revisit with the AWS `me-central-1` move", `backups-and-restore.md` §1) (ask the owner).

### 15. [OWNER] Encore OAuth client and the GitHub Environment `staging`

- Encore -> **Settings** -> **OAuth Clients** -> make (or reuse) the client; it must be allowed to roll out `staging-aws`
  (`review-loop.md` §4.4: "at the cutover the Encore OAuth client must be allowed to deploy `staging-aws`").
- Put `ENCORE_CLIENT_ID` and `ENCORE_CLIENT_SECRET` in Infisical `staging`, `/ci` (they sync to the GitHub Environment
  `staging`; the deploy job reads them from that environment's secrets and skips with a notice if they are not set).
- **Done when:** a manual `backend` run for staging prints `rollout roll_... -> https://app.encore.dev/...` (step 27), not
  "ENCORE_CLIENT_ID / ENCORE_CLIENT_SECRET not set in this GitHub Environment".

### 16. [OWNER] Sync the staging backend secrets to Encore `staging-aws`

```bash
bash tools/scripts/secrets/sync-to-encore.sh staging env=staging-aws
```

(from the repository root; `env=<name>` targets one environment and outranks a per-type value). If it reports
`conflict <name>` (a value shared with another environment), split the group first as the message says.

- **Done when:** the last line reads `done: N set (M empty), 0 conflicts, 0 failed, 0 missing in Infisical staging:/services/backend`,
  and `node tools/scripts/secrets/doctor.mjs --type development --env staging-aws` reports no declared secret missing and
  no stored name that no code declares.

### 17. [OWNER] Cloudflare DNS for `academorix.online` (zone `965410cd2a1c61d2c14382a12d99e737`)

Cloudflare dashboard -> `academorix.online` -> **DNS** -> **Records** -> **Add record**. Exactly the table in
`review-loop.md` §4.1:

| Type | Name | Content | Proxy |
| --- | --- | --- | --- |
| `AAAA` | `@`, `www`, `app`, `auth`, `console`, `ops`, `*`, `help` | `100::` | Proxied |
| `AAAA` | `*.sites` | `100::` | Proxied (needs an Advanced Certificate for `*.sites.academorix.online`, step 18) |
| `CNAME` | `api` | the target Encore shows in step 19 | **DNS only** (grey) |

Also recommended (the domain sends no mail): `TXT @ "v=spf1 -all"` and `TXT _dmarc "v=DMARC1; p=reject"`.

- `api` must stay grey: a proxied `api` would be caught by the console's wildcard Worker route.
- **Done when:** `dig +short AAAA app.academorix.online` answers a Cloudflare address, and `dig +short CNAME api.academorix.online`
  answers Encore's target (after step 19).

### 18. [OWNER] Certificates for `academorix.online`

- Cloudflare dashboard -> `academorix.online` -> **SSL/TLS** -> **Overview**: mode **Full (strict)**.
- The free Universal SSL certificate covers `academorix.online` and `*.academorix.online` (`review-loop.md` §4.1; it is
  already active). **SSL/TLS** -> **Edge Certificates** -> **Order Advanced Certificate** for hosts
  `*.sites.academorix.online` only when staging needs academy websites (one wildcard level only).
- **Done when:** `curl -sI https://app.academorix.online` answers a valid certificate (no TLS error), and the Edge
  Certificates list shows the advanced certificate **Active** if it was ordered.

### 19. [OWNER] Attach `api.academorix.online` to Encore `staging-aws`

- Encore -> `staging-aws` -> **Settings** -> **Custom Domains** -> add `api.academorix.online`; copy the target Encore
  shows into the `api` CNAME of step 17 (DNS only).
- Order note: `review-loop.md` §4.7 wants `https://staging-aws-academorix-xt52.encr.app/health` to answer 200 first (it
  answered 500 on 2026-11-13). That needs the first rollout of step 27 first; see the decision there.
- **Done when:** `curl -fsS https://api.academorix.online/health` answers 200, and the JSON carries the deployed commit
  as `revision`.
- unknown: whether Encore needs the environment deployed before it accepts a custom domain, and how long its
  certificate takes to issue (ask the owner).
- unknown: `api.academorix.online` is DNS only, so Cloudflare's WAF and rate limits (`docs/runbooks/api-waf.md`,
  `tools/scripts/api-waf.mjs`, which lists only the `.com` API hosts) do not protect it. Accept for staging, or add the
  host (ask the owner).

### 20. [OWNER] Cloudflare API token and the Worker routes

- `CLOUDFLARE_API_TOKEN` (Infisical `staging`, `/ci`) needs **Zone -> Workers Routes -> Edit** and **Zone -> Zone ->
  Read** on `academorix.online`, and account **Workers Scripts -> Edit**, **Workers KV Storage -> Edit**, **D1 -> Edit**
  (`review-loop.md` §4.3). Add `CLOUDFLARE_ACCOUNT_ID` next to it.
- **Done when:** the first `frontends` run for staging-aws (step 28) deploys `academorix-<app>-staging-aws` with no
  authorisation error.

### 21. [OWNER] Providers that must know the `academorix.online` hosts

Add (keep the old entries until the old staging is retired), exactly the table in `review-loop.md` §4.5: Google Cloud
OAuth client "Academorix Sign-in (staging)" (JS origins `https://app.academorix.online`, `https://auth.academorix.online`;
redirect `https://api.academorix.online/auth/callback/google`), "Academorix Calendar (staging)", the Entra app
"Academorix Calendar", Apple Services ID `app.academorix.signin`, the Footbar app "Academorix Staging", Stripe test mode
(Connect redirect and webhooks), and the Resend, Twilio, WhatsApp and Didit webhooks (staging) - the same paths on
`https://api.academorix.online`.

- **Done when:** a Google sign-in and a Stripe test webhook on `app.academorix.online` succeed in the smoke run
  (step 29).

### 22. [OWNER] Infra stacks for staging and the shared account services

- `OPS_APPS_STAGING` stays unset at launch (a staging copy of the ops apps costs about US$200 a month). Staging infra is
  `AcademorixUploadScan-staging`; the shared stacks come with the production deploy (step 37).
- What this stack needs from Encore: the `care-files` bucket of `staging-aws` must exist. `scripts/discover-encore-buckets.sh`
  finds it (a name containing `care-files` that carries `staging-aws` in its name or tags). On staging a missing bucket is
  only a warning; GuardDuty protection is added once Encore has made it.
- **Done when:** `aws ssm get-parameter --region me-central-1 --name /academorix/infra/staging/protected-upload-buckets --query Parameter.Value --output text`
  lists the staging `care-files` bucket (after the first Encore rollout and one infra deploy).

### 23. [OWNER] The scan user's key to Encore `staging-aws` (`infra-platform.md` §7)

1. AWS console -> **IAM** -> **Users** -> `academorix-files-scanner-staging-aws` -> **Security credentials** ->
   **Create access key** -> *Application running outside AWS* -> copy both values once.
2. Infisical `staging` -> `/services/backend` -> `ScanAwsAccessKeyId`, `ScanAwsSecretAccessKey`.
3. `bash tools/scripts/secrets/sync-to-encore.sh staging env=staging-aws ScanAwsAccessKeyId ScanAwsSecretAccessKey`
- **Done when:** uploading a file that contains the EICAR test string in the staging console shows "Failed the virus
  scan" within about two minutes and the alert email arrives. Rotate every 90 days.

### 24. [OWNER] Bedrock key (only when AI runs in this environment)

`infra-platform.md` §8: Bedrock console in `eu-north-1` -> **Model catalog** -> `zai.glm-5` -> check on-demand
inference; send one prompt as admin to subscribe the account; IAM -> **Users** -> `academorix-bedrock` -> **Security
credentials** -> **API keys for Amazon Bedrock** -> **Generate API key** -> copy once into Infisical where the AI
integration reads it; detach `AmazonBedrockLimitedAccess` if the console attached it. The stack `AcademorixBedrockAccess`
needs `INFRA_BEDROCK=true` (step 36). Processing outside the UAE is allowed only under the owner's AI exception (no
personal data of UAE academies, ADR 0044 §8).

- **Done when:** the AI panel in the staging console answers (smoke checklist), and no call goes to a region other than
  `eu-north-1`. unknown: the name of the Infisical secret the AI integration reads for this key (ask the owner).

### 25. [OWNER] GitHub variables and environments for staging

GitHub -> `academorix/academorix-legacy` -> **Settings** -> **Secrets and variables** -> **Actions** -> **Variables**:

| Variable | Value | When |
| --- | --- | --- |
| `STAGING_ENCORE_ENV` | `staging-aws` | at the cutover only (step 27). Unset = `main` keeps deploying to the old `staging` |
| `SMOKE_PROVIDERS` | e.g. `google,apple` | optional: providers the post-deploy smoke expects enabled |
| `PRODUCTION_APPROVERS` | the owner's personal login (not an agent's) | before part 5, see step 36 |

**Settings** -> **Environments** -> `staging`: unchanged (no reviewers; secrets from Infisical `/ci` `staging`).

- **Done when:** `gh variable list` shows `STAGING_ENCORE_ENV` = `staging-aws` once step 27 is chosen.

### 26. [OURS] Keep the code's hosts and the file lists true

- `services/encore.app` CORS names the exact `academorix.online` hosts (`app`, `auth`, `console`, `ops`, `help`, `elite`,
  `ace`, apex and `www`); any other `<slug>.academorix.online` needs its own line (`review-loop.md` §5). Commit only when
  the owner names a host.
- The committed `services/encore.app` carries the app id `academorix-xt52`. A working copy with `"id": ""` (as a lane's
  checkout shows) is local only; **never commit it** (`sync-to-encore.sh` refuses to run on an empty id).
- `env-config.ts` and its test already map `staging-aws` and `prod-aws`. Its comment points at
  `docs/runbooks/aws-migration.md`, which does not exist: either create it as a pointer to this checklist or change the
  comment.
- **Done when:** the end-of-workflow check is green and the comment points at a real file.

### 27. [OWNER] First deploy to `staging-aws` (the dry run)

Encore has no dry-run flag; the rehearsal is the first rollout to the environment that carries no real data, with a way
back (step 43). The repository has one path: `backend.yml` (Encore rollout API, `skip_tests: true`).

1. **Plan the infra side first, read-only.** Open (or look at) a pull request that touches `infra/platform`: the
   workflow's `diff` job posts one sticky comment with the `cdk diff` of every stack, made with the read-only plan role.
   Or **Actions** -> `infra-platform` -> **Run workflow** -> `action=drift` (checks only).
2. **The Encore side.** Choose the order (review-loop §4.7 wants `.../health` healthy before the variable; the repository
   has no other way to roll out `staging-aws` than the variable):
   - Recommended: set the variable now (step 25), then
     `gh workflow run backend.yml --ref main -f env=staging -f skip-tests=true` (a commit that already passed the
     suite). The rollout targets `staging-aws`; its health URL is Encore's own
     `https://staging-aws-academorix-xt52.encr.app/health`; the provider smoke falls back to that URL while
     `api.academorix.online` does not answer yet. The old `staging` stops getting deploys until the variable is unset.
   - Or the Encore dashboard's own deploy of one commit to `staging-aws`, without the variable. unknown: the exact
     dashboard path for deploying a chosen commit by hand (ask the owner).
3. Follow it: `gh run watch` and the `rollout roll_...` line; the step polls `build`, `infra` and `deploy` up to 40
   minutes. If Encore says "not yet serving traffic", the workflow waits up to 10 minutes for `/health` to report the
   rolled-out commit (`tools/scripts/wait-for-revision.sh`).
- **Done when:** the run's deploy job is green, `curl -fsS https://staging-aws-academorix-xt52.encr.app/health` answers
  200 with `revision` equal to the commit, and Encore -> `staging-aws` -> **Deploys** shows it Completed.
- unknown: why the environment answered 500 on 2026-11-13, and whether anything else must be fixed first (ask the owner;
  read the environment's logs in the dashboard).

### 28. [OWNER] Deploy the Workers for `staging-aws`

With `STAGING_ENCORE_ENV=staging-aws`, the next push to `main` also runs `frontends.yml` and deploys
`academorix-<app>-staging-aws` (zone routes on `academorix.online`; no DNS is created by CI). By hand, if Actions are down:
`bash tools/scripts/deploy-frontends.sh staging-aws all` (and `sites`, which is its own target).

- **Done when:** `curl -sI https://app.academorix.online`, `https://academorix.online`, `https://ops.academorix.online` and
  `https://help.academorix.online` answer 200 or the app's redirect, from a Cloudflare edge in the UAE.

### 29. [OWNER] Seed the test data and run the smoke checks (staging)

```bash
bash tools/scripts/seed-env.sh staging-aws                 # the demo world, idempotent; SeedKey comes from Infisical
export SMOKE_WEB_URL=https://academorix.online SMOKE_CONSOLE_URL=https://app.academorix.online \
       SMOKE_API_URL=https://api.academorix.online
pnpm --filter @academorix/e2e smoke:staging                 # read-only; needs the SMOKE_USER_* / SMOKE_COACH_* names set in the shell
API_URL=https://api.academorix.online SMOKE_PROVIDERS=google,apple node tools/scripts/provider-smoke.mjs
API_URL=https://api.academorix.online node tools/scripts/edge-check.mjs
```

Then the human list in `docs/standards/release-smoke-checklist.md` (sign-up, invoice with a Stripe **test** payment,
medical status, safe pickup code, AI panel, Arabic RTL, realtime). Demo accounts: `docs/DEMO-ACCOUNTS.md`; the password
is `DemoAccountPassword` in Infisical (never in a file).

- **Done when:** `/health` 200 on `api.academorix.online`, the seed's coverage prints, the smoke run is green, the
  provider smoke lists no missing provider, and the checklist rows are ticked. unknown: whether `edge-check.mjs` accepts
  the `.online` host without a change (ask the owner; if not, a lane extends it: OURS).

### 30. [OWNER] Mobile staging

Infisical `staging`, `/apps/mobile`: `EXPO_PUBLIC_API_URL=https://api.academorix.online`,
`EXPO_PUBLIC_CONSOLE_URL=https://app.academorix.online`, `EXPO_PUBLIC_SITE_URL=https://academorix.online`; then
`bash tools/scripts/secrets/sync-to-eas.sh --split` (`review-loop.md` §4.6; all three, the app's defaults still name the
old staging).

- **Done when:** a new EAS `preview` build signs in against `api.academorix.online`.

### 31. [OWNER] Retire the old staging (last, and only when the owner says)

`review-loop.md` §4.7 step 7: the Encore Cloud environment `staging`, the `academorix-<app>-staging` Workers and their
`.com` hosts and DNS records. Desktop staging still names the old hosts (`apps/console/src-tauri/src/auth.rs`,
`links.rs`, `desktop-release.yml`): a lane moves them first (OURS, a follow-up listed in `review-loop.md` §5).

- **Done when:** nothing answers on the old staging hosts and the desktop staging build signs in on `academorix.online`.

---

## Part 5. UAE production (Encore `prod-aws`, AWS `me-central-1`)

Production changes only with the owner's `/approve`. Every step of part 5 assumes part 4 passed on the same commit
(`release-smoke-checklist.md`: "staging + prod on the same green commit").

### 32. [OWNER] Confirm `prod-aws` is on the UAE account; turn off push-to-deploy

Same as steps 12 and 13, for `prod-aws` (type Production): Encore -> **Environments** -> `prod-aws` -> **Infrastructure**.

- **Done when:** the page shows AWS `393764321955` `me-central-1`, and a push creates no rollout there.

### 33. [OWNER] Production secrets: Infisical `prod`, then the syncs

1. Infisical `prod` -> `/services/backend`: every name of step 9, with **live** keys (`check-secrets.sh prod` rejects a
   test key where a live key is required).
2. `bash tools/scripts/secrets/check-secrets.sh prod` then `bash tools/scripts/secrets/check-secrets.sh prod --live`.
3. `bash tools/scripts/secrets/sync-to-encore.sh prod env=prod-aws`.
4. Edge proof and the landing's Worker secrets for the production Workers:
   `bash tools/scripts/secrets/sync-edge-secret.sh prod` and `bash tools/scripts/secrets/sync-to-worker.sh prod`
   (needs `EdgeWorkerSharedSecret` set in Infisical `prod` first, 32 or more random characters, and synced to Encore
   `prod-aws` before the Workers, so both hold the same value).
5. Infra secrets, only for the stacks switched on (names in `infra-platform.md` §4): Infisical `prod`, `/infra`:
   `OPS_TUNNEL_TOKEN`, `OPS_SMTP_PASSWORD`, `STATUS_TUNNEL_TOKEN`, `STATUS_SMTP_PASSWORD`, optional
   `STATUS_SLACK_WEBHOOK_URL`, `CI_CACHE_TUNNEL_TOKEN`, `DOCKERHUB_PULL_CREDENTIALS`; then
   `bash infra/platform/scripts/sync-secrets.sh` after the entries exist (step 37). The stacks create the AWS secrets; the
   others (database passwords, app keys, cache token) are generated by AWS and never leave it.
- **Done when:** `check-secrets.sh prod` lists no `MISSING` / `WRONG`; the sync prints `0 conflicts, 0 failed, 0 missing`;
  `node tools/scripts/secrets/doctor.mjs --type production --env prod-aws` shows nothing missing.

### 34. [OWNER] Encore OAuth client and the GitHub Environment `production`

- The deploy job for `env=prod` runs in the GitHub Environment `production`, which needs `ENCORE_CLIENT_ID` and
  `ENCORE_CLIENT_SECRET` and must be allowed to roll out `prod-aws`.
- unknown: whether `production` holds the same Encore OAuth client as `staging` or its own, and which Infisical
  environment and path syncs it (the files name `/ci` `staging` for staging; ask the owner).
- **Done when:** the production run of step 38 prints a `rollout roll_...` line.

### 35. [OWNER] Cloudflare token for production and the production DNS

- The `prod` values of `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (Infisical `prod`, `/ci`) cover the
  `academorix.com` Workers routes, as today. Encore's `CloudflareApiToken` (secret) lets the tenancy service register
  academy custom domains with Cloudflare for SaaS on the `academorix.com` zone (ADR 0014 §7).
- The API host `api.academorix.com` is Cloudflare DNS + WAF in front of the Encore gateway today
  (`docs/runbooks/api-waf.md`, rules in `tools/scripts/api-waf.mjs`); the console, landing and ops Workers already call
  `https://api.academorix.com`, so **moving that one DNS record moves the whole product to `prod-aws`**: the Workers,
  the mobile builds and the provider callbacks need no change.
- Move, owner, at the end of part 5 (step 38): Encore -> `prod-aws` -> **Settings** -> **Custom Domains** -> add
  `api.academorix.com` (Encore shows the CNAME target); Cloudflare -> `academorix.com` -> **DNS** -> change the `api`
  CNAME to that target, with the proxy setting the WAF rules expect.
- **Done when:** `curl -fsS https://api.academorix.com/health` answers 200 with the `prod-aws` commit as `revision`,
  `API_URL=https://api.academorix.com node tools/scripts/edge-check.mjs` passes, and `api-waf.md`'s check still shows
  Cloudflare answering.
- unknown: whether `api.academorix.com` can be attached to `prod-aws` while the legacy Encore `prod` still holds it (a
  custom domain is normally one environment's), and the exact sequence that keeps downtime short (ask the owner).
- unknown: whether the Encore custom domain on `prod-aws` can sit behind Cloudflare's proxy (orange cloud) so the WAF
  keeps applying, or must be DNS only (ask the owner).
- unknown: whether any real academy data lives in the legacy `prod` (Encore Cloud, Ireland, Neon) that must be moved to
  `prod-aws` before the cutover; ADR 0046 asks it (open question 1) and `REMAINING-TASKS.md` 18.8 says `prod-aws` is the
  go-live target for real academy data (ask the owner). No migration tool for it is in the repository.

### 36. [OWNER] GitHub: approvers and environment protections (production)

1. Settings -> Secrets and variables -> Actions -> Variables -> **New repository variable** `PRODUCTION_APPROVERS` = your
   **personal** GitHub login (not a login an agent's `gh` can use). Settings -> **Collaborators and teams**: that login
   has **Admin**. Empty variable means production never deploys.
2. Settings -> **Environments** -> `production` -> **Deployment branches and tags** -> **Selected branches** -> `main`
   only. (Required reviewers need GitHub Enterprise; `approve-production` is the gate instead, `ci.md`.)
3. Settings -> Collaborators and teams: remove write access nobody needs. The approval is only as strong as the rules
   around it (`ci.md` "Keeping it a real gate").
4. Repository variables for the infra deploy (production, `infra-platform.md` §3): `INFRA_OPS_PRODUCTION=true` to
   include the ops apps (about US$127 a month idle), `INFRA_BEDROCK=true` to include `AcademorixBedrockAccess`;
   `INFRA_PROFILE=enterprise` only if Multi-AZ is wanted (about US$480 a month); leave it unset at launch. Optional
   `AWS_ACCOUNT_ID` (defaults to `393764321955`).
- **Done when:** `gh variable list` shows `PRODUCTION_APPROVERS`, and the production approval issue of the next production
  run is assigned to you.

### 37. [OWNER] Production infra: merge, approve, deploy

1. A merge to `main` touching `infra/platform` deploys staging stacks, then the `approve-production` job opens the issue
   **"Approve production: infra-platform `<sha>` ..."**; comment exactly `/approve` (or `/deny`). No answer in 24 hours
   is a no.
2. Production stacks, in the workflow's order: `AcademorixInfraCi` -> `AcademorixSecurity` (owns the alerts topic) ->
   `AcademorixBudgets` -> [`AcademorixBedrockAccess` with `INFRA_BEDROCK`] -> `AcademorixRegistry` ->
   `AcademorixUploadScan-production` -> [`AcademorixOpsData-production` -> `AcademorixOpsApps-production` with
   `INFRA_OPS_PRODUCTION`] -> `AcademorixStatus` -> `AcademorixCiCache`.
3. **The upload bucket guard.** Production discovery needs the Encore `care-files` bucket of `prod-aws`, and **fails the
   run** without it. Until `prod-aws` has deployed (step 38), pin AWS console -> `me-central-1` -> **Systems Manager** ->
   **Parameter Store** -> **Create parameter** `/academorix/infra/production/encore-upload-buckets` (String) = `none`;
   after step 38, delete the parameter so discovery takes over (or set it to the bucket name if discovery finds several).
- **Done when:** the run summary lists every stack Succeeded; `aws cloudformation list-stacks --region me-central-1 --query "StackSummaries[?starts_with(StackName,'Academorix') && StackStatus!='DELETE_COMPLETE'].[StackName,StackStatus]" --output table`
  shows them `CREATE_COMPLETE` / `UPDATE_COMPLETE`; the SNS subscription is confirmed (step 8).
- The ops apps then start only after their secrets are filled and Cloudflare Access is on: `infra-platform.md` §4 and §5
  (tunnels, Access, rate limit, the SSM flags `/academorix/infra/production/access-ready` and, after the image check,
  `/academorix/infra/registry-verified`), and §9 (first login). These are OWNER steps that keep their own section there;
  nothing starts a service before they are done.

### 38. [OWNER] First deploy to `prod-aws` (the production run, then the check)

1. Pick a commit that is on `main` and already green in staging (step 29).
2. Set the repository variable `PROD_ENCORE_ENV` = `prod-aws` (only `prod` and `prod-aws` are accepted; anything else
   stops the job).
3. Run: **Actions** -> `backend` -> **Run workflow** -> branch `main`, `env` = `prod`, `skip-tests` ticked, `sha` = the
   full 40-character commit; or from the terminal:
   `gh workflow run backend.yml --ref main -f env=prod -f sha=<full-sha> -f skip-tests=true`.
4. The `approve-production` job opens the issue "Approve production: backend -> Encore prod ..."; read the commits listed;
   comment exactly `/approve` as yourself. The deploy job starts within about a minute.
5. The job follows the rollout up to 40 minutes. Because `PROD_ENCORE_ENV` is `prod-aws`, its health URL is Encore's own
   `https://prod-aws-academorix-xt52.encr.app/health` (the workflow uses `api.academorix.com` only for the legacy `prod`).
- **Done when:** the job is green; `curl -fsS https://prod-aws-academorix-xt52.encr.app/health` answers 200 with `revision`
  equal to the commit; Encore -> `prod-aws` -> **Deploys** shows Completed. Then do step 37.3 (delete the pin) and step 35's
  DNS move.
- The provider smoke step in `backend.yml` runs for `staging` only; production's provider check is step 39.

### 39. [OWNER] Production smoke checks, then the go / no-go

```bash
curl -fsS https://api.academorix.com/health
API_URL=https://api.academorix.com SMOKE_PROVIDERS=google,apple node tools/scripts/provider-smoke.mjs
API_URL=https://api.academorix.com node tools/scripts/edge-check.mjs
pnpm --filter @academorix/e2e smoke:prod        # read-only; never runs the @mutating spec
```

Production is never seeded: `seed-env.sh` and the server refuse it.

- Human list: `docs/standards/release-smoke-checklist.md` ("Secrets present in prod (names), SMS + email + push verified
  in prod", "Rollback rehearsed (rollout id known); backups present") and the go / no-go table, signed by the owner.
- Record the previous rollout id and the Worker versions in the release notes **before** this deploy so the rollback
  target is known (`incident.md` §3).
- **Done when:** every command passes, the smoke checklist is ticked and the owner has written go in the release record.

### 40. [OWNER] Production backups and the restore drill (RDS)

`backups-and-restore.md` describes the old Neon branches. For `prod-aws`: Encore -> `prod-aws` -> **Infrastructure** ->
note the RDS backup retention and point-in-time restore window; ask AWS console -> RDS -> the instance -> **Maintenance &
backups** to confirm automated backups are on; run the restore drill once on staging (new instance, check, delete), then
quarterly.

- **Done when:** the retention (production target: 7 days or more, `backups-and-restore.md` §0 targets) and the drill time
  are written into `backups-and-restore.md` §4 (step 47).
- unknown: whether the Neon-era targets (RPO 5 minutes, RTO 4 hours, 7 days of history) are still the targets on RDS (ask
  the owner).

---

## Part 6. Rollback

### 41. [OWNER] Roll the backend back (staging or production)

```bash
bash tools/scripts/rollback-backend.sh staging <full-sha>
bash tools/scripts/rollback-backend.sh prod <full-sha>       # asks you to type "prod"; waits for /approve
```

The script starts `backend.yml` with `sha` (no test run; the commit must be on `main`) against the environment the
variables name (`STAGING_ENCORE_ENV`, `PROD_ENCORE_ENV`), so it already reaches `staging-aws` and `prod-aws`. Find the
previous good SHA in Encore -> the environment -> **Deploys**, or in the release notes.

- **Done when:** the run's rollout is `completed / success` and `/health` `revision` equals the SHA.
- If GitHub Actions cannot run: Encore dashboard -> `academorix-xt52` -> Environments -> the environment -> redeploy that
  SHA (`ci-fallback.md`).

### 42. [OURS] Let the Actions-down script reach the AWS environments

`tools/scripts/deploy-backend.sh` accepts `staging` or `prod` only and rolls out to those Encore names, never to
`staging-aws` / `prod-aws`. Add an environment override (the same rule as the workflow: `staging-aws` only for staging,
`prod-aws` only for prod, nothing else), with a test, so the fallback path is not a way back to the old environments.

- **Done when:** the script accepts the override, refuses any other name, and its test is green in the end-of-workflow check.

### 43. [OWNER] Switch staging back to the old environment

`unset` the repository variable `STAGING_ENCORE_ENV` (Settings -> Secrets and variables -> Actions -> Variables ->
delete). The next push to `main` deploys to Encore `staging` and the `academorix-<app>-staging` Workers again
(`review-loop.md` §4.7: "To go back before step 7: unset `STAGING_ENCORE_ENV`"). The DNS records on `academorix.online`
can stay. After the old staging is retired (step 31) this is no longer possible.

- **Done when:** `gh variable list` no longer shows `STAGING_ENCORE_ENV`, and a push to `main` rolls out to `staging`.

### 44. [OWNER] Move production back

- Rollback of the code: step 41. Rollback of the Workers: `bash tools/scripts/rollback-frontends.sh prod [console|web|all]`
  (asks you to type `prod`).
- Back to the legacy environment, only while it is still alive: set `PROD_ENCORE_ENV` back to `prod` (or delete it) and
  point `api.academorix.com` at the legacy target again (Cloudflare -> DNS -> `api`).
- unknown: how to return writes made on `prod-aws` after the DNS move, if the legacy `prod` is switched back (the two
  databases would diverge; ask the owner before any real data is on `prod-aws`).

### 45. [OWNER] Database and infra

- **Database:** migrations are forward-only; do not roll the backend back past a migration that already ran without
  checking backward compatibility. A point-in-time restore is the last resort (`backups-and-restore.md` §3; for RDS:
  AWS console -> RDS -> the instance -> **Actions** -> **Restore to point in time**, always to a **new** instance).
- **Infra stacks:** CloudFormation rolls a failed update back by itself. To undo an applied change: revert the pull
  request, merge, approve the production deploy. Production keeps its database and buckets on stack deletion
  (`protectData`). The ops apps: `infra-platform.md` §11 (restart, restore the ops database, upgrade by PR; a failing new
  version rolls back by itself).
- **Done when:** the restore or the revert is verified with the smoke checks of steps 29 / 39.

### 46. [OURS] Keep the runbooks true as the facts arrive

- `docs/runbooks/review-loop.md` §4.7 and this file must agree on the order (the variable and the first rollout, step 27).
- `docs/runbooks/infra-platform.md` is the owner of the AWS side: when step 3 changes an instance class, its text and
  `config.ts` change together, in one commit.
- **Done when:** a reader following either file in order meets no step the other file contradicts.

### 47. [OURS] Rewrite `backups-and-restore.md` for RDS

Sections 0 and 1 describe Neon branches (`staging-710782fb`, `prod-dd41902f`). Replace with the AWS reality after the owner
reads the facts in steps 14 and 40: instances, retention, restore path, the drill (the same `tools/scripts/restore-check.mjs`
snapshot and verify, pointed at a restored instance), and the `care-files` versioning decision.

- **Done when:** the file names the RDS retention, the restore command path and the drill date, and the owner agrees the
  targets.

---

## Unknowns (every one is also in its step; none is guessed)

1. unknown: whether `infra/platform` and `infra-platform.yml` are already on `main` (step 4) (ask the owner).
2. unknown: the vCPU the ops apps need and the Fargate and EC2 quotas the account has in `me-central-1` (step 3) (ask the owner).
3. unknown: whether `db.t4g.*` is offered for RDS PostgreSQL in `me-central-1` (step 3; the command there reads it) (ask the owner).
4. unknown: the current Encore dashboard labels for linking an AWS account and choosing the region (step 12) (ask the owner).
5. unknown: the instance classes, storage and backup retention Encore picks for the databases of `staging-aws` and
   `prod-aws`, and whether Encore's default cache class exists in `me-central-1` (step 14) (ask the owner).
6. unknown: whether `care-files` can be versioned on the AWS environments (step 14) (ask the owner).
7. unknown: whether Encore needs the environment deployed before accepting a custom domain, and how long its certificate
   takes (step 19) (ask the owner).
8. unknown: whether Cloudflare WAF and rate limits are wanted on `api.academorix.online`, which is DNS only (step 19) (ask the owner).
9. unknown: the dashboard path for deploying one commit to `staging-aws` by hand, without the repository variable (step 27) (ask the owner).
10. unknown: why `staging-aws` answered 500 on 2026-11-13 and whether it is fixed (step 27) (ask the owner).
11. unknown: the Infisical secret name the AI integration reads for the Bedrock key (step 24) (ask the owner).
12. unknown: whether `edge-check.mjs` works for the `.online` host unchanged (step 29) (ask the owner).
13. unknown: whether the `production` GitHub Environment holds the same Encore OAuth client as `staging`, and which
    Infisical path syncs it (step 34) (ask the owner).
14. unknown: whether `api.academorix.com` can move to `prod-aws` while the legacy `prod` holds it, and the sequence that
    keeps downtime short (step 35) (ask the owner).
15. unknown: whether the Encore custom domain on `prod-aws` can sit behind Cloudflare's proxy (step 35) (ask the owner).
16. unknown: whether real academy data lives in the legacy `prod` and must be moved (Neon, Ireland, to RDS, UAE) (step 35) (ask the owner).
17. unknown: whether the Neon-era backup targets (RPO 5 minutes, RTO 4 hours, 7 days) still apply on RDS (step 40) (ask the owner).
18. unknown: how to return writes made on `prod-aws` if production is switched back to the legacy environment (step 44) (ask the owner).
