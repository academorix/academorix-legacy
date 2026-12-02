# Platform infrastructure (infra/platform) — owner runbook

Everything Academorix runs on AWS outside Encore: the support inbox (Chatwoot), the CRM (Twenty), error
tracking (GlitchTip), the security baseline, upload malware scanning, budgets, the Bedrock user, the
status page (Gatus), the Docker Hub pull-through cache and the CI build cache. Code: `infra/platform`
(AWS CDK). Pipeline: `.github/workflows/infra-platform.yml`. Decision record and costs:
`apps/academorix/docs/src/internal/adr/0044-platform-infrastructure-self-hosted-ops.md`.

**Paused until ACA-96 (ACA-2133).** The KS account has no GitHub OIDC provider or CI roles yet and AWS blocks
instance launches in me-central-1 for it, so `infra-platform.yml` runs only by hand (`workflow_dispatch`) and
its no-cloud `test` job on pull requests: the push and nightly triggers and the PR `diff` job are off. Restore
them in the workflow (its header says how) once §2 and §3 have run.

**Who does what.** Nobody deploys by hand. You run the one-time bootstrap (§2) and the OIDC subject change
(§3), create the Cloudflare tunnels and Access (§5), put secret values in Infisical and copy them to AWS
(§4), approve production deploys (§3), and do the first login of each app (§9). Agents never see, set or
read a value; they use names only.

Account **393764321955** (KS). Regions: **me-central-1** (UAE: everything with data), **eu-west-1** (status
page only, no personal data), **us-east-1** (budgets only, no data). Cost profile: **lean** (owner decision
2026-11-13, about US$350 a month; ADR 0044).

## Overview

| # | Step | Where | Time |
| --- | --- | --- | --- |
| 1 | Before you start: tools, region, things that may already exist | your Mac + AWS console | 10 min |
| 2 | Bootstrap (the only manual infra step) | your Mac | 10 min |
| 3 | OIDC subject, approvals and the first deploy | your Mac + GitHub | 10 min + approval |
| 4 | Fill the owner secrets (Infisical → AWS) | Infisical + your Mac | 20 min |
| 5 | Cloudflare tunnels, Access, rate limit; then the access-ready flag | Cloudflare + AWS console | 30 min |
| 6 | Encore upload buckets (automatic; how to pin) | nothing, unless the run says so | — |
| 7 | Scan user access key → Encore | AWS IAM + Infisical | 10 min per environment |
| 8 | Bedrock long-term API key | AWS IAM + Bedrock console + Infisical | 10 min |
| 9 | First login: Chatwoot, Twenty, GlitchTip (admin, MFA, SSO) | browser + your Mac | 30 min |
| 10 | CI cache values for Infisical / GitHub | AWS console + Infisical | 10 min |
| 11 | Every day after: approvals, drift issues, upgrades, rotation, profile | GitHub | — |

## 1. Before you start

1. Tools on your Mac: `aws` CLI v2, `pnpm` (the repo's), `gh` (signed in as a repository admin),
   `infisical` CLI (logged in), and for §9 the AWS Session Manager plugin
   (`brew install --cask session-manager-plugin`).
2. Admin credentials for 393764321955 in your shell (`aws sts get-caller-identity` shows the account).
   Use them only for §2, §4, §5 (one SSM flag), §7–§9. Never give them to an agent.
3. **me-central-1 enabled:** AWS console → account menu → **Account** → **AWS Regions** →
   Middle East (UAE) shows *Enabled* (it is when Encore's `staging-aws` runs there).
4. **Remove manual leftovers** from the old instructions (REMAINING-TASKS 18.5, `services/platform/files/README.md`),
   or the first deploy stops with "already exists". In me-central-1:
   - S3 buckets `academorix-scan-staging-aws` / `academorix-scan-prod-aws`: if they exist, empty and delete them
     (they only ever hold one-day scan copies).
   - GuardDuty → Malware Protection for S3 → remove the protection for those two buckets.
   - IAM users `academorix-files-scanner-staging-aws` / `academorix-files-scanner-prod-aws` and `academorix-bedrock`:
     if they exist, delete their access keys and the users (§7 / §8 make new keys).
   - A GuardDuty detector, Access Analyzer, AWS Config recorder or multi-region CloudTrail that already exists
     can stay: §2 detects them and the security stack skips its own.

## 2. Bootstrap (once)

From the repository root, on `main` after this work has merged:

```bash
pnpm install
ALERT_EMAIL=<the address for infra alerts> bash infra/platform/scripts/bootstrap.sh
```

What it does:

1. Checks the account and region.
2. Creates two IAM policies and runs `cdk bootstrap` in me-central-1, eu-west-1 and us-east-1 with the first
   **instead of AdministratorAccess**:
   - **`academorix-cdk-execution`** (`infra/platform/bootstrap/cdk-execution-policy.json`), what CloudFormation
     may do. It may do what the stacks describe, except:
     - create or change access keys, console passwords, service-specific credentials, SSH keys or signing
       certificates;
     - create any IAM user other than `academorix-bedrock` and the two `academorix-files-scanner-*-aws`;
     - read a secret value outside our own `academorix/*` entries and the ECR pull-through credential
       (`ecr-pullthroughcache/docker-hub`). CloudFormation needs those values to resolve the database and cache
       logins, to create the pull-through rule, and whenever it updates a secret (even a description or a tag);
     - create a role or user, or put or attach a policy on one, **unless it carries the boundary below**; set
       another boundary or remove one;
     - **pass, re-trust or assume a role that isn't ours** (`Academorix*` / `academorix-*`; it may also assume
       the CDK deploy and file-publishing roles). This is what stops a deploy from handing an existing
       unbounded role (Encore's, for example) to a service, or re-trusting such a role to one of ours;
     - create a new version of, or delete, any customer-managed policy other than `academorix-bedrock-glm`
       (the one policy the stacks own), so it can't widen a policy attached to someone else's role;
     - edit, re-trust or delete the CDK bootstrap roles (`cdk-hnb659fds-*`);
     - change Organizations, account or billing settings (reads are allowed).
   - **`academorix-cdk-boundary`** (`infra/platform/bootstrap/permissions-boundary.json`), the permissions boundary
     on **every role and user the stacks create**, including the custom-resource Lambdas (`cdk.json`
     `@aws-cdk/core:permissionsBoundary`; a test checks every role and user in every template). It carries the
     same denies; its secret reads are limited to `academorix/*` (task execution roles need theirs).

   The script then **lists every existing role named `Academorix*` or `academorix-*` that doesn't carry the
   boundary**. Those names are passable, re-trustable and assumable under the two policies, so an unbounded
   one is a way round them: it belongs to another CDK app, which must adopt the boundary (below).

   **What the boundary does not do (stated plainly):**
   - Inside it, a reviewed and approved change can still give a task or Lambda role broad rights over this
     account's other resources (S3 objects, KMS keys, EC2, another app's Lambda code or ECS Exec …).
   - A role created by a deploy may **trust an outside account or identity provider**, and a bucket, key,
     secret or topic may get a **resource policy** that lets an outside principal in. The boundary limits
     what the role can do, not who can use it. **IAM Access Analyzer** (security stack) is the detective
     control: it reports every resource shared outside the account to the alert email.
   - A secret someone else names `academorix/…` would be readable by a role that is granted it.
   - AWS service-linked roles (made by ECS, RDS, GuardDuty …) sit outside any boundary by design.

   The controls on all of that are review of every PR, the `/approve` step before production, the
   IAM-change alarm (§11), Access Analyzer and the nightly drift issue.

   **Every CDK app in this account is under the same rules.** The CDK bootstrap roles are shared, so any other
   app deploying here (until 27 Nov 2026 the video worker, `infra/video-analysis`, ADR 0045: RETIRED 27 Nov,
   Vision runs on GCP; clean-up in `apps/academorix/docs/src/internal/runbooks/video-worker.md`) must set
   `"@aws-cdk/core:permissionsBoundary": { "name": "academorix-cdk-boundary" }` in its `cdk.json`, name its
   roles `Academorix*` / `academorix-*`, and trust GitHub with the immutable subject plus `job_workflow_ref` of
   its own workflow on `main` (§3). Without the boundary its role creation is refused after this bootstrap.
3. Stores the alert email in SSM (`/academorix/infra/alert-email`, read by CI).
4. Records account-wide services that already exist (`/academorix/infra/security/<flag>` = `false`) so the
   security stack doesn't create a second one.
5. Reuses an existing GitHub OIDC provider (the video worker's, whose stack is RETIRED 27 Nov 2026) and checks the OIDC subject (§3).
6. Deploys `AcademorixInfraCi` (the plan role and the two deploy roles). Review the IAM changes and answer `y`.

Running it again is safe. After the first production deploy, AWS sends "AWS Notification - Subscription
Confirmation" to the alert email: click **Confirm subscription**.

## 3. OIDC subject, approvals and the first deploy

**OIDC subject (once).** The deploy roles only trust jobs of `.github/workflows/infra-platform.yml` on
`main`; GitHub puts the workflow in the token's subject only after a repository setting that changes the
subject of **every** workflow in the repository. Do it in this order:

1. **Infisical first.** The Infisical machine identity behind `vars.INFISICAL_IDENTITY_ID` logs in with GitHub
   OIDC and is used by `.github/actions/vault-secrets` (CI, backend, frontends), `release.yml` and
   `desktop-release.yml`. <https://eu.infisical.com> → your organization → **Access Control** → **Identities** →
   that identity → **Authentication** → **OIDC Auth** → **Edit**. Look at **Subject** (and any *Claims*):
   - If it is an exact subject such as `repo:academorix@298895523/academorix-legacy@1394036842:ref:refs/heads/main`,
     change it to a pattern that also matches the new form, e.g.
     `repo:academorix@298895523/academorix-legacy@1394036842:*` (Infisical accepts `*` in the subject); or move the
     check to a bound claim (`repository` = `academorix/academorix-legacy`) and leave the subject as that pattern.
   - Save. A CI run that reads the vault must still pass afterwards.
2. **Any other AWS role trusting this repository** (the video worker's `academorix-video-ci-*`, ADR 0045, RETIRED
   27 Nov 2026 with `infra/video-analysis`, Vision runs on GCP; the owner's clean-up is in
   `apps/academorix/docs/src/internal/runbooks/video-worker.md`): its
   trust must use the immutable prefix and pin its own workflow, e.g.
   `repo:academorix@298895523/academorix-legacy@1394036842:environment:production:job_workflow_ref:academorix/academorix-legacy/.github/workflows/video-worker.yml@refs/heads/main`.
   A trust on the old form (`repo:academorix/academorix-legacy:environment:…`) matches nothing today, and an
   unpinned one would let any workflow file in the repository use the role. Ask for that change in the same
   sitting; every CDK app's CI roles in this account follow this rule.
3. **The repository setting:**

   ```bash
   gh api -X PUT repos/academorix/academorix-legacy/actions/oidc/customization/sub \
     -F use_default=false -F use_immutable_subject=true \
     -f 'include_claim_keys[]=repo' -f 'include_claim_keys[]=context' -f 'include_claim_keys[]=job_workflow_ref'
   gh api repos/academorix/academorix-legacy/actions/oidc/customization/sub   # check: the three keys are listed
   ```

   Subjects then read `repo:academorix@298895523/academorix-legacy@1394036842:environment:production:job_workflow_ref:academorix/academorix-legacy/.github/workflows/infra-platform.yml@refs/heads/main`,
   matched literally by the deploy roles. The plan role matches this form too (ACA-2148): only jobs of
   `infra-platform.yml` (a pull request of this repository, or `main`) can assume it, never another workflow that
   holds an OIDC token (ci.yml `verify` does, on our own runners). So PR diffs and drift need this setting first;
   each AWS job prints its claims ("OIDC subject" step), so a mismatch is visible at once. To undo: the same command with
   `-F use_default=true`.

**Approvals.** GitHub Environment *required reviewers* need GitHub Enterprise for this private repository, so
production waits on the `approve-production` job (the shared gate, `.github/workflows/approve-production.yml`;
`apps/academorix/docs/src/internal/runbooks/ci.md` "Production approval"). After staging deploys it opens an issue **"Approve production:
infra-platform `<sha>` …"** (label `production-approval`, assigned to you) with the commits since the last
approved deploy. Comment exactly `/approve` (or `/deny`); no answer in 24 hours is a no and nothing changes.
Only logins in the repository variable `PRODUCTION_APPROVERS` that are repository admins count; if the variable
is empty, production never deploys. One commit gets one approval issue: the nightly job doesn't queue another
deploy while one for the same commit is waiting.

**Optional repository variables** (**Settings** → **Secrets and variables** → **Actions** → **Variables**):
`OPS_APPS_STAGING=true` runs a staging copy of the ops apps (~US$200 a month); `INFRA_PROFILE=enterprise`
switches production to Multi-AZ and the other redundancy (~US$480 a month). Leave both unset at launch.
`INFRA_OPS_PRODUCTION=true` (or the `ops` input of *Run workflow*) adds the production ops apps (Chatwoot, Twenty,
GlitchTip: `AcademorixOpsData-production` and `AcademorixOpsApps-production`, about US$127 a month idle) to the
production deploy and to the nightly check; `INFRA_BEDROCK=true` (or the `bedrock` input) adds `AcademorixBedrockAccess`.
Both are left out by default, and a one-off input is not sticky: set the variable to keep the stack.

**First run** (the workflow does it on merge to `main`): `AcademorixUploadScan-staging`, then after approval
`AcademorixInfraCi` → `AcademorixSecurity` (owns the alerts topic) → `AcademorixBudgets` →
[`AcademorixBedrockAccess`, only with the `bedrock` switch] → `AcademorixRegistry` → `AcademorixUploadScan-production` →
[`AcademorixOpsData-production` → `AcademorixOpsApps-production`, only with the `ops` switch] → `AcademorixStatus` → `AcademorixCiCache`.
A failing stack doesn't stop the others; the run summary lists each result. If the ops switch is on, the apps, status page and CI cache
are created **with zero tasks** until §4 and §5 are done; the nightly job then queues a deploy for your
approval (or **Actions** → *infra-platform* → **Run workflow** → `deploy`).

## 4. Owner secrets (Infisical → AWS Secrets Manager)

The stacks create every secret. Most are generated by AWS and never leave it (database passwords, app keys,
the cache token, the CI cache tokens). These hold a random placeholder until you set them:

| Infisical (`prod`, path `/infra`) | AWS secret | Region | Value |
| --- | --- | --- | --- |
| `OPS_TUNNEL_TOKEN` | `academorix/ops/production/cloudflare-tunnel-token` | me-central-1 | token of tunnel `academorix-ops-production` (§5) |
| `OPS_SMTP_PASSWORD` | `academorix/ops/production/smtp-password` | me-central-1 | Resend API key, *Sending access*, domain academorix.com |
| `STATUS_TUNNEL_TOKEN` | `academorix/status/cloudflare-tunnel-token` | eu-west-1 | token of tunnel `academorix-status` |
| `STATUS_SMTP_PASSWORD` | `academorix/status/smtp-password` | eu-west-1 | a second Resend sending key (status alerts) |
| `STATUS_SLACK_WEBHOOK_URL` (optional) | `academorix/status/slack-webhook-url` | eu-west-1 | Slack incoming-webhook URL; leave unset to skip Slack |
| `CI_CACHE_TUNNEL_TOKEN` | `academorix/ci-cache/cloudflare-tunnel-token` | me-central-1 | token of tunnel `academorix-ci-cache` |
| `BETTERSTACK_CLOUDWATCH_URL` | `academorix/alerts/betterstack-cloudwatch-url` | me-central-1 | the SNS endpoint of Better Stack's **Amazon CloudWatch** integration (Better Stack → Integrations → Amazon CloudWatch → copy the HTTPS endpoint). Once set, the next deploy subscribes it to `academorix-infra-alerts` in place of the alert email (ACA-8, `apps/academorix/docs/src/internal/runbooks/incident.md` §1) |
| `DOCKERHUB_PULL_CREDENTIALS` | `ecr-pullthroughcache/docker-hub` | me-central-1 | `{"username":"<docker hub user>","accessToken":"<token>"}` |
| `OPS_STAGING_TUNNEL_TOKEN`, `OPS_STAGING_SMTP_PASSWORD` | `academorix/ops/staging/…` | me-central-1 | only with `OPS_APPS_STAGING=true` |

- **Resend key:** <https://resend.com/api-keys> → **Create API Key** → name `academorix-ops` → Permission
  **Sending access** → Domain `academorix.com` → Add → copy once into Infisical. Repeat for `academorix-status`.
  The SMTP user is `resend` (already in the stacks).
- **Docker Hub token:** <https://app.docker.com/settings/personal-access-tokens> → **Generate new token** →
  description `academorix-ecr-pull-through` → Access permissions **Public Repo Read-only** → Generate → put the
  JSON above in Infisical. Until the cache is verified (below), tasks pull straight from Docker Hub (same
  digests).

**Copy to AWS** (after the first production deploy created the entries):

```bash
bash infra/platform/scripts/sync-secrets.sh          # every name above that exists in Infisical
```

Values go Infisical → stdin → AWS; nothing is printed or written. Console alternative: AWS console → the
region → **Secrets Manager** → the secret → **Retrieve secret value** → **Edit** → **Plaintext** → paste →
**Save**. The pipeline sees only that a second version exists, never the value.

**Verify the image cache before the apps use it.** Once `DOCKERHUB_PULL_CREDENTIALS` is synced, the next
deploy of `AcademorixRegistry` creates the pull-through rule (it is never created against the placeholder).
The apps keep pulling from Docker Hub until you have pulled one image through the cache yourself:

```bash
aws ecr validate-pull-through-cache-rule --region me-central-1 --ecr-repository-prefix docker-hub \
  --query isValid                                   # true = ECR can sign in to Docker Hub
aws ecr get-login-password --region me-central-1 | docker login --username AWS --password-stdin \
  393764321955.dkr.ecr.me-central-1.amazonaws.com
docker pull 393764321955.dkr.ecr.me-central-1.amazonaws.com/docker-hub/library/busybox:1.37.0-musl
```

The pull must succeed, and AWS console → me-central-1 → **ECR** → **Private repositories** must now show
`docker-hub/library/busybox` with the tags `app` and `component` (that proves ECR could assume the repository
creation role). Then: **Systems Manager** → **Parameter Store** → **Create parameter** → name
`/academorix/infra/registry-verified` → *String* → value `true` → **Create**. The next deploy switches the
apps and the CI cache to the cache. If the pull fails, leave the flag unset (nothing changes for the apps) and
send the error.

## 5. Cloudflare tunnels, Access, rate limit; then the access-ready flag

**Tunnels.** Cloudflare dashboard → **Zero Trust** → **Networks** → **Tunnels** → **Create a tunnel** →
**Cloudflared** → name → **Save tunnel**. On the install screen copy only the token (the long string after
`--token`) into Infisical (§4); don't run the install command. **Next** → **Public hostnames** → add each row;
Cloudflare creates the proxied DNS records itself.

| Tunnel | Public hostname | Service |
| --- | --- | --- |
| `academorix-ops-production` | `support.academorix.com` | `HTTP` `chatwoot.ops-production.internal:3000` |
| | `crm.academorix.com` | `HTTP` `twenty.ops-production.internal:3000` |
| | `errors.academorix.com` | `HTTP` `glitchtip.ops-production.internal:8000` |
| `academorix-status` | `status.academorix.com` | `HTTP` `localhost:8080` |
| `academorix-ci-cache` | `turbo-cache.academorix.com` (read-only) | `HTTP` `localhost:3001` |
| | `turbo-cache-write.academorix.com` (read-write) | `HTTP` `localhost:3000` |
| `academorix-ops-staging` (only with `OPS_APPS_STAGING`) | `support-staging.` / `crm-staging.` / `errors-staging.academorix.com` | `HTTP` `chatwoot|twenty|glitchtip.ops-staging.internal:3000|3000|8000` |

**Access (required before the apps start).** Zero Trust → **Access** → **Applications** → **Add** →
**Self-hosted**, policy *Allow* → *Emails* (the team) or your identity provider:

- `crm.academorix.com`: the whole host, permanently (Twenty is internal).
- `support.academorix.com`: the whole host until §9 is done (the first visitor creates the admin), then narrow
  it to `/app/*` and `/super_admin/*` so the widget and email channel keep working.
- `errors.academorix.com`: everything **except** the SDK ingest paths (`/api/*/envelope/`, `/api/*/store/`,
  `/api/*/security/`), which apps call without a browser.
- `turbo-cache*.academorix.com`: no Access (the turbo client can't send Access headers); the tokens protect them.

**Rate limit.** Cloudflare dashboard → `academorix.com` → **Security** → **WAF** → **Rate limiting rules** →
**Create rule**: name `chatwoot-sign-in`, when *URI Path* equals `/auth/sign_in` and *Hostname* equals
`support.academorix.com` and *Request Method* equals `POST`, *Same characteristics* IP, **10 requests per
1 minute**, action **Block** for 10 minutes → Deploy. Chatwoot's own limits (5 tries per IP per 5 minutes, 10 per
email per 15 minutes) apply behind it. Add the same rule for `/super_admin/sign_in`.

**Then tell the pipeline Access is on** (the ops apps never start before this):

AWS console → me-central-1 → **Systems Manager** → **Parameter Store** → **Create parameter** → name
`/academorix/infra/production/access-ready` → *String* → value `true` → **Create**. (Staging:
`/academorix/infra/staging/access-ready`.) The next deploy starts the services.

## 6. Encore upload buckets (automatic)

Every diff and deploy finds Encore's upload buckets itself (`scripts/discover-encore-buckets.sh`): in
me-central-1, a bucket whose name contains `care-files` and whose name or tags say `staging-aws` / `production-aws`.
GuardDuty Malware Protection (tagging on) is switched on for it; threats email you through the alerts topic.

- *"no Encore … bucket for 'care-files' yet"* on **staging**: a warning; protected once Encore provisions it.
- The same on **production fails the run**: production never deploys with an unscanned upload bucket. Pin the
  names: AWS console → me-central-1 → **Systems Manager** → **Parameter Store** → **Create parameter** → name
  `/academorix/infra/production/encore-upload-buckets` → *String* → the bucket name (several: comma-separated)
  → **Create**. While Encore's `production-aws` doesn't exist yet, set the value to `none`; delete the parameter once
  it does, so discovery takes over.
- *"several buckets match"* (fails): pin the right one the same way.
- What is protected right now: Parameter Store → `/academorix/infra/<stage>/protected-upload-buckets`.

## 7. Scan user access key → Encore (per environment)

The files service copies uploads into `academorix-scan-<staging|prod>-aws` and reads GuardDuty's verdict with
the IAM user `academorix-files-scanner-<staging|prod>-aws` (made by the stack, no key; CloudFormation can't make
keys).

1. AWS console → **IAM** → **Users** → `academorix-files-scanner-staging-aws` → **Security credentials** →
   **Create access key** → *Application running outside AWS* → **Create** → copy both values once.
2. Infisical → environment `staging` → `/services/backend` → `ScanAwsAccessKeyId`, `ScanAwsSecretAccessKey`.
3. `pnpm academorix secrets sync-to-encore staging env=staging-aws ScanAwsAccessKeyId ScanAwsSecretAccessKey`
4. Check: in the staging console upload a file containing the EICAR test string → within about two minutes it
   shows "Failed the virus scan" and you get the alert email.
5. Production: the same with `academorix-files-scanner-prod-aws`, Infisical `prod`, `env=production-aws`.
6. Rotate every 90 days (IAM shows key age): create the second key, sync, check, delete the old key.

## 8. Bedrock long-term API key

What may go to GLM-5 (eu-north-1, outside the UAE) is set by the owner's AI processing exception (ADR 0044
§8): no personal data of UAE academies.

1. **Model access, once, as admin:** Bedrock console in **eu-north-1** → **Model catalog** → `zai.glm-5` →
   check *Inference*: if it lists on-demand use with the model id `zai.glm-5`, the stack's policy fits (ADR 0001
   used it this way). If it is offered only through an inference profile, stop and ask for a policy change:
   the explicit deny refuses any other resource. Third-party models are sold through AWS Marketplace: open the
   model's playground and send one prompt **as admin** to subscribe the account (the `academorix-bedrock` user
   is denied `aws-marketplace:*` on purpose).
2. AWS console → **IAM** → **Users** → `academorix-bedrock` → **Security credentials** → **API keys for
   Amazon Bedrock** → **Generate API key** → expiry as short as the integration allows → copy once into
   Infisical where the AI integration reads it.
3. If the console attaches `AmazonBedrockLimitedAccess` to the user, detach it: the stack's policy is all the
   user needs, and its explicit deny blocks anything else either way.

## 9. First login (right after the services start)

Find a task id: AWS console → me-central-1 → **ECS** → cluster `academorix-ops-production` → the service →
**Tasks**. ECS Exec needs your admin credentials and the Session Manager plugin.

**Chatwoot** (`https://support.academorix.com`, behind Access):
1. The first visit shows the installation screen: create the super admin with your email and a long unique
   password from your password manager.
2. Profile (bottom left) → **Profile settings** → **Security**: turn on two-factor authentication if your
   version offers it; Cloudflare Access is the second factor otherwise.
3. Settings → **Inboxes** → **Add inbox** → **Email** → *Other providers* → your support mailbox's IMAP and
   SMTP details. Outgoing app mail already goes through Resend.
4. Sign-up is off: invite agents from **Settings** → **Agents**. Then narrow Access on `support.` (§5).

**Twenty** (`https://crm.academorix.com`, behind Access permanently):
1. The first sign-up creates the workspace and its admin; use your email and a password-manager password.
2. **Settings** → **Profile** → turn on two-factor authentication if available; Access is the SSO layer.
3. Workspace creation is limited to server admins; invite the team from **Settings** → **Members**.

**GlitchTip** (`https://errors.academorix.com`): registration is off, so make the admin with ECS Exec (the lean
profile runs one `glitchtip-web` task with the worker inside):

```bash
aws ecs execute-command --region me-central-1 --cluster academorix-ops-production \
  --task <glitchtip-web task id> --container glitchtip --interactive \
  --command "./manage.py createsuperuser"
```

Then sign in → avatar → **Profile** → **Two-factor authentication** → add a TOTP app (and a security key) →
save the recovery codes in your password manager. Create the organisation and projects (console, mobile,
landing); their DSNs replace the Sentry ones in a later PR (ADR 0044 §2).

## 10. CI cache values

Pull requests must never write to the cache (PR code could poison results that `main` replays), so there are
two servers and two tokens (ADR 0044 §11):

| Name | Value | Who gets it |
| --- | --- | --- |
| `TURBO_API` (reads) | `https://turbo-cache.academorix.com` (output `AcademorixCiCache.TurboApiRead`) | every job |
| `TURBO_TOKEN_READ` | Secrets Manager `academorix/ci-cache/turbo-token-read` → **Retrieve secret value** → copy | every job (Infisical `/ci`) |
| `TURBO_API_WRITE` | `https://turbo-cache-write.academorix.com` (output `TurboApiWrite`) | push jobs on `main` / `integrate/*` |
| `TURBO_TOKEN_WRITE` | Secrets Manager `academorix/ci-cache/turbo-token-write` → copy | push jobs on `main` / `integrate/*` **only** |
| `TURBO_TEAM` | `academorix` | every job |

Keep `TURBO_TOKEN_WRITE` where a pull-request job can't read it: an Infisical path (e.g. `/ci/cache-write`)
whose machine identity's OIDC subject is bound to `…:ref:refs/heads/main` / `…:ref:refs/heads/integrate/*`, or a
GitHub Environment secret with deployment branches limited to `main` and `integrate/*`. PR jobs use the read host
and token and `turbo … --cache=local:rw,remote:r`; a write to the read host is refused by the server whatever
token it carries. The `ci/affected-tests` branch wires these into `ci.yml`. Artifacts expire after 14 days.

## 11. Every day after

- **Releases:** every merge touching `infra/platform` deploys staging, then opens an approval issue; `/approve` deploys production.
- **Nightly** (05:23 UAE): drift detection on every stack. Drift opens (or comments on) an issue labelled
  `infra-drift`: someone changed a resource by hand. Undo it in the console, or ask for the change in code and
  approve the deploy. If `main` differs from what is deployed, the job queues a deploy for your approval; if
  `cdk diff` errors instead, the job fails and nothing is queued. The drift job's GitHub permissions: read the
  repository, an OIDC token for the read-only plan role, write issues (the drift issue) and actions (queue a
  deploy run). The plan role can't deploy, read objects, read secret values or describe Encore's task definitions.
- **Rotating a secret:** change it in Infisical → `sync-secrets.sh <NAME>` → **Run workflow** → `deploy`, tick
  **restart** → approve. Tasks read secrets only when they start; `restart` rolls them.
- **Upgrading an app:** a PR changes the version and digest in `infra/platform/src/constructs/images.ts`; read
  the app's release notes for migrations first. A failing new version rolls back by itself (circuit breaker).
- **Cost profile:** repository variable `INFRA_PROFILE=enterprise` adds Multi-AZ, a Valkey replica, a separate
  GlitchTip worker, larger workers, two tunnel connectors and Container Insights; single items are flags too
  (e.g. `ops.production.multiAz`). Remove the variable to go back to lean.
- **Alerts** reach the alert email: security alarms (root use, console login without MFA, IAM policy changes,
  trail and KMS changes), GuardDuty findings, malware found, AWS Config non-compliance (Encore's public
  `brand-assets` bucket is expected to show as public), database and cache alarms, budgets at 50/80/100%, and
  Gatus outages.
- **Restore the ops database:** RDS → `academorix-ops-production` → **Actions** → **Restore to point in time**
  (any second in the last 14 days) or AWS Backup → vault `academorix-ops-production` (daily for 35 days,
  monthly for a year) → restore to a new instance, then point the app at it in a PR.

## 12. Backend logs to Better Stack (ACA-2954, off until you set it)

Encore's logs live on Encore's platform; this section copies a stage's error and warn lines into a Better
Stack logs source so log alerts (`logAlerts` in `infra/platform/config/betterstack.json`) can fire. It is
**off**: the stack `AcademorixLogForwarding-<stage>` exists only when all three values below are set.

```text
CloudWatch log groups of the Encore environment
  -> subscription filter (levels only, JSON lines, default error + warn)
  -> Amazon Data Firehose (HTTP endpoint = the Better Stack source, gzip)
  -> Better Stack logs source      (a batch it refuses: private bucket, 14 days)
```

| What | Where | Notes |
| --- | --- | --- |
| Better Stack source token | a Secrets Manager entry you create, name under `academorix/` (the deploy role reads only that prefix) | the stack reads it as a `{{resolve:secretsmanager:…}}` reference: never in a template, log or output. The name is config; **a new name needs the CTO's yes before it is created** |
| Source endpoint | SSM `/academorix/infra/<stage>/logs-betterstack/endpoint` | `https://<ingesting host>/aws-firehose` (public, no token in it) |
| Log groups | SSM `/academorix/infra/<stage>/logs-betterstack/groups` | comma separated; the groups Encore's AWS environment writes (ADR 0088 Q3: confirm them first, `aws logs describe-log-groups` read-only) |
| Token secret name | SSM `/academorix/infra/<stage>/logs-betterstack/secret` | the name, never the value |
| Levels (optional) | SSM `/academorix/infra/<stage>/logs-betterstack/levels` | default `error,warn`; `info` only after a privacy check |

`scripts/ci-context.sh` turns those SSM values into `-c logs.betterStack.<stage>.…`. Before the first real
deploy: (1) the sub-processor list and the DPA name Better Stack for backend logs (today it is listed for the
status page only, and it sits outside the UAE); (2) the services' warn and error lines carry ids and counts
only (AGENTS.md "PII"): sample a day of them; (3) the stack's name is added to the deploy lists in
`infra-platform.yml` (staging and production jobs), which is a gate-file change for the CI trim to make.
Cost: component tag `log-forwarding`, budget US$20 a month (`config.ts`); Firehose bills per GB ingested and
the level filter keeps the volume small. Turn it off by deleting the SSM `groups` value and destroying the stack.

## Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| A job fails at "Configure AWS credentials" | §2 not done, or the OIDC subject doesn't match: compare the job's "OIDC subject" step with §3 |
| `approve-production` fails | `/deny`, no answer within 24 h, or `PRODUCTION_APPROVERS` empty / you're not an admin (§3); re-run the workflow to ask again |
| First production deploy: "already exists" | §1.4 leftovers |
| Services stay at 0 tasks | an owner secret is still a placeholder (§4) or `access-ready` isn't `true` (§5); the run's context shows `ops.production.run=false` |
| Production fails in discovery | §6: pin the bucket names, or `none` |
| A service deploy rolls back | the app failed its health check: ECS → the service → **Logs**, then fix in a PR |
| GuardDuty plan status not *Active* | GuardDuty → Malware Protection for S3 → the bucket shows the reason; usually bucket permissions after an Encore change |
| Budget for a component reads US$0 | the `component` tag isn't active for cost allocation yet (Billing → **Cost allocation tags**; the budgets stack activates it once AWS has seen it, up to a day) |
