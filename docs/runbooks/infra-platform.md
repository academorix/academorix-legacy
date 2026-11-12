# Platform infrastructure (infra/platform) — owner runbook

Everything Academorix runs on AWS outside Encore: the support inbox (Chatwoot), the CRM (Twenty), error
tracking (GlitchTip), the security baseline, upload malware scanning, budgets, the Bedrock user, the
status page (Gatus) and the CI build cache. Code: `infra/platform` (AWS CDK). Pipeline:
`.github/workflows/infra-platform.yml`. Decision record and costs: `docs/adr/0044-platform-infrastructure-self-hosted-ops.md`.

**Who does what.** Nobody deploys by hand. You do the one-time bootstrap (§2), create four Cloudflare
tunnels (§5), put secret values in Infisical and copy them to AWS (§4), approve production deploys in
GitHub (§3), and do the first login of each app (§9). Agents never see, set or read a value; they use names
only.

Account **393764321955** (KS). Regions: **me-central-1** (UAE: everything with data), **eu-west-1** (status
page only, no personal data), **us-east-1** (budgets only, no data).

## Overview

| # | Step | Where | Time |
| --- | --- | --- | --- |
| 1 | Before you start: tools, region, things that may already exist | your Mac + AWS console | 10 min |
| 2 | Bootstrap (the only manual infra step) | your Mac | 10 min |
| 3 | GitHub Environments and the first deploy | GitHub | 5 min + approval |
| 4 | Fill the owner secrets (Infisical → AWS) | Infisical + your Mac | 15 min |
| 5 | Cloudflare tunnels and DNS | Cloudflare Zero Trust | 20 min |
| 6 | Encore upload buckets (automatic; how to pin) | nothing, unless the run says so | — |
| 7 | Scan user access key → Encore | AWS IAM + Infisical | 10 min per environment |
| 8 | Bedrock long-term API key | AWS IAM + Infisical | 5 min |
| 9 | First login: Chatwoot, Twenty, GlitchTip (admin, MFA, SSO) | browser + your Mac | 30 min |
| 10 | CI cache values for Infisical `/ci` | AWS console + Infisical | 5 min |
| 11 | Every day after: approvals, drift issues, upgrades, rotation | GitHub | — |

## 1. Before you start

1. Tools on your Mac: `aws` CLI v2, `pnpm` (the repo's), `infisical` CLI (logged in), and for §9 the
   AWS Session Manager plugin (`brew install --cask session-manager-plugin`).
2. Admin credentials for 393764321955 in your shell (`aws sts get-caller-identity` shows the account).
   Use them only for §2, §4, §7–§9. Never give them to an agent.
3. **me-central-1 enabled:** AWS console → account menu → **Account** → **AWS Regions** →
   Middle East (UAE) shows *Enabled* (it is when Encore's `staging-aws` runs there).
4. **Remove manual leftovers** from the old instructions (REMAINING-TASKS 18.5, `services/platform/files/README.md`),
   or the first deploy stops with "already exists". In me-central-1:
   - S3 buckets `academorix-scan-staging-aws` / `academorix-scan-prod-aws`: if they exist, empty and delete them
     (they only ever hold one-day scan copies).
   - GuardDuty → Malware Protection for S3 → remove the protection for those two buckets.
   - IAM users `academorix-files-scanner-staging-aws` / `academorix-files-scanner-prod-aws` and `academorix-bedrock`:
     if they exist, delete their access keys and the users (§7 / §8 make new keys).
5. Cost: about US$470 a month with production defaults (ADR 0044 table).

## 2. Bootstrap (once)

From the repository root, on `main` after this work has merged:

```bash
pnpm install
ALERT_EMAIL=<the address for infra alerts> bash infra/platform/scripts/bootstrap.sh
```

It checks the account and region, runs `cdk bootstrap` in me-central-1, eu-west-1 and us-east-1, stores the
alert email in SSM (`/academorix/infra/alert-email`, read by CI), reuses an existing GitHub OIDC provider if
the video worker's stack made one, and deploys `AcademorixInfraCi` (the three GitHub roles). Review the IAM
changes it prints and answer `y`. Running it again is safe.

Then confirm the SNS subscription later: after the first production deploy, AWS sends "AWS Notification -
Subscription Confirmation" to the alert email; click **Confirm subscription** (alarms reach you only after).

## 3. GitHub Environments and the first deploy

1. GitHub → the repository → **Settings** → **Environments**. `staging` and `production` already exist for
   `backend.yml`; check **production** → *Deployment protection rules* → **Required reviewers** includes you,
   and *Deployment branches* is `main`. Nothing else to add: the workflow builds the role ARNs from the
   account id and reads everything else from AWS.
2. Optional repository variable (**Settings** → **Secrets and variables** → **Actions** → **Variables**):
   `OPS_APPS_STAGING=true` to run a staging copy of the ops apps (~US$230 a month). Leave it unset at launch.
3. Merging to `main` runs the workflow: staging deploys by itself; the production job waits. **Actions** →
   *infra-platform* → the run → **Review deployments** → tick `production` → **Approve and deploy**. This
   approval is the only human click in a release.
4. First run order (the workflow does it): `AcademorixUploadScan-staging`, then after approval
   `AcademorixInfraCi` → `AcademorixSecurity` (owns the alerts topic) → `AcademorixBudgets` →
   `AcademorixBedrockAccess` → `AcademorixUploadScan-production` → `AcademorixOpsData-production` →
   `AcademorixOpsApps-production` → `AcademorixStatus` → `AcademorixCiCache`.
5. On the first run the apps, status page and CI cache are created **with zero tasks**: their secrets still
   hold placeholders. After §4 and §5, the nightly job notices and queues a deploy (approve it), or start one
   now: **Actions** → *infra-platform* → **Run workflow** → action `deploy`.

## 4. Owner secrets (Infisical → AWS Secrets Manager)

The stacks create every secret. Most are generated by AWS and never leave it (database passwords, app keys,
the cache token, `TURBO_TOKEN`). These hold a random placeholder until you set them:

| Infisical (`prod`, path `/infra`) | AWS secret | Region | Value |
| --- | --- | --- | --- |
| `OPS_TUNNEL_TOKEN` | `academorix/ops/production/cloudflare-tunnel-token` | me-central-1 | token of tunnel `academorix-ops-production` (§5) |
| `OPS_SMTP_PASSWORD` | `academorix/ops/production/smtp-password` | me-central-1 | Resend API key, *Sending access*, domain academorix.com |
| `STATUS_TUNNEL_TOKEN` | `academorix/status/cloudflare-tunnel-token` | eu-west-1 | token of tunnel `academorix-status` |
| `STATUS_SMTP_PASSWORD` | `academorix/status/smtp-password` | eu-west-1 | a second Resend sending key (status alerts) |
| `STATUS_SLACK_WEBHOOK_URL` (optional) | `academorix/status/slack-webhook-url` | eu-west-1 | Slack incoming-webhook URL; leave unset to skip Slack |
| `CI_CACHE_TUNNEL_TOKEN` | `academorix/ci-cache/cloudflare-tunnel-token` | me-central-1 | token of tunnel `academorix-ci-cache` |
| `OPS_STAGING_TUNNEL_TOKEN`, `OPS_STAGING_SMTP_PASSWORD` | `academorix/ops/staging/…` | me-central-1 | only with `OPS_APPS_STAGING=true` |

**Resend key:** <https://resend.com/api-keys> → **Create API Key** → name `academorix-ops` → Permission
**Sending access** → Domain `academorix.com` → Add → copy once into Infisical. Repeat for `academorix-status`.
The SMTP user is `resend` (already in the stacks).

**Copy to AWS** (after the first production deploy created the entries):

```bash
bash infra/platform/scripts/sync-secrets.sh          # every name above that exists in Infisical
```

Values go Infisical → stdin → AWS; nothing is printed or written. Console alternative: AWS console → the
region → **Secrets Manager** → the secret → **Retrieve secret value** → **Edit** → **Plaintext** → paste →
**Save**. Either way the pipeline sees only that a second version exists, never the value, and starts the
services on its next run.

## 5. Cloudflare tunnels and DNS

Cloudflare dashboard → **Zero Trust** → **Networks** → **Tunnels** → **Create a tunnel** → **Cloudflared** →
name → **Save tunnel**. On the install screen copy only the token (the long string after `--token`) into
Infisical (§4); don't run the install command. **Next** → **Public hostnames** → add each row; Cloudflare
creates the proxied DNS records itself.

| Tunnel | Public hostname | Service |
| --- | --- | --- |
| `academorix-ops-production` | `support.academorix.com` | `HTTP` `chatwoot.ops-production.internal:3000` |
| | `crm.academorix.com` | `HTTP` `twenty.ops-production.internal:3000` |
| | `errors.academorix.com` | `HTTP` `glitchtip.ops-production.internal:8000` |
| `academorix-status` | `status.academorix.com` | `HTTP` `localhost:8080` |
| `academorix-ci-cache` | `turbo-cache.academorix.com` | `HTTP` `localhost:3000` |
| `academorix-ops-staging` (only with `OPS_APPS_STAGING`) | `support-staging.` / `crm-staging.` / `errors-staging.academorix.com` | `HTTP` `chatwoot|twenty|glitchtip.ops-staging.internal:3000|3000|8000` |

**Access (recommended):** Zero Trust → **Access** → **Applications** → **Add** → **Self-hosted**:

- `crm.academorix.com`: whole host, policy *Allow* → *Emails* (the team) or your identity provider. Twenty is
  internal; keep it behind Access permanently.
- `errors.academorix.com`: protect everything **except** the SDK ingest paths (`/api/*/envelope/`,
  `/api/*/store/`, `/api/*/security/`), which apps call without a browser.
- `support.academorix.com`: protect the whole host **until §9 is done** (the first visitor creates the admin),
  then narrow it to `/app/*` and `/super_admin/*` so the widget and email channel keep working.
- `turbo-cache.academorix.com`: no Access (the turbo client can't send Access headers); the bearer token
  protects it. Optional: **Security** → **WAF** → a rate-limiting rule on that host.

## 6. Encore upload buckets (automatic)

Every diff and deploy finds Encore's upload buckets itself (`scripts/discover-encore-buckets.sh`): in
me-central-1, a bucket whose name contains `care-files` and whose name or tags say `staging-aws` / `prod-aws`.
GuardDuty Malware Protection (tagging on) is switched on for it; threats email you through the alerts topic.

- *"no Encore … bucket for 'care-files' yet"* (a warning): Encore hasn't provisioned that environment yet.
  Nothing to do; the nightly run picks it up and queues a deploy.
- *"several buckets match"* (the run fails): tell the pipeline which one. AWS console → me-central-1 →
  **Systems Manager** → **Parameter Store** → **Create parameter** → name
  `/academorix/infra/production/encore-upload-buckets` (or `staging`) → *String* → value = the bucket name
  (several: comma-separated) → **Create**. Then re-run the workflow. Delete the parameter to go back to
  discovery.
- What is protected right now: Parameter Store → `/academorix/infra/<stage>/protected-upload-buckets`.

## 7. Scan user access key → Encore (per environment)

The files service copies uploads into `academorix-scan-<staging|prod>-aws` and reads GuardDuty's verdict with
the IAM user `academorix-files-scanner-<staging|prod>-aws` (made by the stack, no key).

1. AWS console → **IAM** → **Users** → `academorix-files-scanner-staging-aws` → **Security credentials** →
   **Create access key** → *Application running outside AWS* → **Create** → copy both values once.
2. Infisical → environment `staging` → `/services/backend` → `ScanAwsAccessKeyId`, `ScanAwsSecretAccessKey`.
3. `bash tools/scripts/secrets/sync-to-encore.sh staging env=staging-aws ScanAwsAccessKeyId ScanAwsSecretAccessKey`
4. Check: in the staging console upload a file containing the EICAR test string → within about two minutes it
   shows "Failed the virus scan" and you get the alert email.
5. Production: the same with `academorix-files-scanner-prod-aws`, Infisical `prod`, `env=prod-aws`.
6. Rotate every 90 days (IAM shows key age): create the second key, sync, check, delete the old key.

## 8. Bedrock long-term API key

1. AWS console → **IAM** → **Users** → `academorix-bedrock` → **Security credentials** → **API keys for
   Amazon Bedrock** → **Generate API key** → expiry as short as the integration allows → copy once into
   Infisical where the AI integration reads it.
2. If the console attaches `AmazonBedrockLimitedAccess` to the user, detach it: the stack's policy is all the
   user needs, and its explicit deny blocks anything else either way.
3. Model access: Bedrock console in **eu-north-1** → **Model access** → make sure `zai.glm-5` is granted.

## 9. First login (do it right after the services start)

Find a task id: AWS console → me-central-1 → **ECS** → cluster `academorix-ops-production` → the service →
**Tasks**. ECS Exec needs your admin credentials and the Session Manager plugin.

**Chatwoot** (`https://support.academorix.com`, behind Access for now):
1. The first visit shows the installation screen: create the super admin with your email and a long unique
   password from your password manager.
2. Profile (bottom left) → **Profile settings** → **Security**: turn on two-factor authentication if your
   version offers it; Cloudflare Access (§5) is the second factor otherwise.
3. Settings → **Inboxes** → **Add inbox** → **Email** → *Other providers* → your support mailbox's IMAP and
   SMTP details. Outgoing app mail already goes through Resend.
4. Sign-up is off (`ENABLE_ACCOUNT_SIGNUP=false`): invite agents from **Settings** → **Agents**.

**Twenty** (`https://crm.academorix.com`, behind Access permanently):
1. The first sign-up creates the workspace and its admin; use your email and a password-manager password.
2. **Settings** → **Profile** → turn on two-factor authentication if available; Access is the SSO layer.
3. Workspace creation is limited to server admins; invite the team from **Settings** → **Members**.

**GlitchTip** (`https://errors.academorix.com`): registration is off, so make the admin with ECS Exec:

```bash
aws ecs execute-command --region me-central-1 --cluster academorix-ops-production \
  --task <glitchtip-web task id> --container glitchtip --interactive \
  --command "./manage.py createsuperuser"
```

Then sign in → avatar → **Profile** → **Two-factor authentication** → add a TOTP app (and a security key) →
save the recovery codes in your password manager. Create the organisation and projects (console, mobile,
landing); their DSNs replace the Sentry ones in a later PR (ADR 0044 §2).

Afterwards narrow Access on `support.` as described in §5.

## 10. CI cache values for Infisical `/ci`

The branch `ci/affected-tests` wires `ci.yml` to the cache with three names:

| Infisical `/ci` | Value |
| --- | --- |
| `TURBO_API` | `https://turbo-cache.academorix.com` (stack output `AcademorixCiCache.TurboApi`) |
| `TURBO_TOKEN` | AWS console → me-central-1 → **Secrets Manager** → `academorix/ci-cache/turbo-token` → **Retrieve secret value** → copy into Infisical |
| `TURBO_TEAM` | `academorix` |

Artifacts expire after 14 days; nothing in the cache is personal data.

## 11. Every day after

- **Releases:** every merge touching `infra/platform` deploys staging, then waits for your production approval.
- **Nightly** (05:23 UAE): drift detection on every stack. Drift opens (or comments on) an issue labelled
  `infra-drift`: someone changed a resource by hand. Undo it in the console, or ask for the change in code and
  approve the deploy. If `main` differs from what is deployed (a new Encore bucket, a secret you filled), the
  job queues a deploy and you approve it.
- **Rotating a secret:** change it in Infisical → `sync-secrets.sh <NAME>` → **Run workflow** → action `deploy`,
  tick **restart** → approve. Tasks read secrets only when they start; `restart` rolls them.
- **Upgrading an app:** a PR changes the version and digest in `infra/platform/src/constructs/images.ts`; read
  the app's release notes for migrations first. A failing new version rolls back by itself (circuit breaker),
  and the status page shows it.
- **Alerts** reach the alert email: security alarms, GuardDuty findings, malware found, AWS Config
  non-compliance (Encore's public `brand-assets` bucket is expected to show as public), database and cache
  alarms, budgets at 50/80/100%, and Gatus outages.
- **Restore the ops database:** RDS → `academorix-ops-production` → **Actions** → **Restore to point in time**
  (any second in the last 14 days) or AWS Backup → vault `academorix-ops-production` (daily for 35 days,
  monthly for a year) → restore to a new instance, then point the app at it in a PR.

## Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| PR comment says the plan role isn't available | §2 not done yet |
| First production deploy: "already exists" | §1.4 leftovers |
| Services stay at 0 tasks | an owner secret is still a placeholder (§4); the run's context shows `ops.production.run=false` |
| A service deploy rolls back | the app failed its health check: ECS → the service → **Logs**, then fix in a PR |
| GuardDuty plan status not *Active* | GuardDuty → Malware Protection for S3 → the bucket shows the reason; usually bucket permissions after an Encore change |
| Budget for a component reads US$0 | the `component` tag isn't active for cost allocation yet (Billing → **Cost allocation tags**; the budgets stack activates it once AWS has seen it, up to a day) |
