# Figentra Desk: Chatwoot on Google Cloud (plan, ACA-2119)

**Figentra Desk** is Chatwoot run as a Figentra company-wide service (owner decision 27 Nov) at
`https://desk.figentra.com`, in the project `figentra-ops`. The owner names the installation "Figentra Desk"
(Super Admin → Settings → installation name and brand) after the first serve. Inside it, Academorix has the
account "Academorix" with the website inbox **"Academorix Support"** (production) and a separate **test inbox**
for staging (its own website token, set in the staging backend's `support.chatwoot.websiteToken`). The apps'
base URL is `https://desk.figentra.com` (`CHATWOOT_PRODUCTION_ORIGIN` in `@academorix/api`).

Status: **built, not applied.** The code is `infra/figentra-ops/chatwoot/`, one of the three app modules of the ops root
`infra/figentra-ops/` (GlitchTip, Chatwoot, Twenty; one Terraform root, production only: no staging ops infra). CI plans it on pull requests and applies it from `main` once the owner has run the bootstrap (`apps/academorix/docs/src/internal/runbooks/gcp-infra.md` §13); production only after its approval, while the owner's apply switch `FIGENTRA_OPS_APPLY` is on. Nothing is created yet. Production lives in the ops tools' own project `figentra-ops` in Doha
(`me-central1`); there is no staging ops infra (owner decision 27 Nov). The shared platform
(network, Cloud SQL, Memorystore, the Resend key) is described in `apps/academorix/docs/src/internal/runbooks/gcp-glitchtip.md` section 1.
Today Chatwoot runs on AWS (`infra/platform`, `apps/academorix/docs/src/internal/runbooks/ops-integrations-uae.md`).

`support.chat.provider` stays `none` (ADR 0055, CTO ruling 3): its default in
`services/platform/support/src/modules/support_chat/support_chat.settings.ts` is `"none"`, it is an operator-only platform setting, and nothing in the
repository sets it to `chatwoot`, so no widget is live. Nothing in this root changes it: turning the in-app
chat on is the separate step in `apps/academorix/docs/src/internal/runbooks/ops-integrations-uae.md` section 1, after a CTO yes, and the
widget's Cloudflare Access Bypass comes first (section 2).

## 1. What a plan creates (production only)

Always (the data layer, also while Chatwoot does not serve):

| Resource | Notes |
| --- | --- |
| Database `chatwoot` and IAM user `figentra-chatwoot@<project>.iam` on the shared Cloud SQL | no password: the Cloud SQL Auth Proxy sidecar signs in with the runtime account (`--auto-iam-authn`, private IP) |
| Redis database index 1 on the shared Memorystore `figentra-ops` | Sidekiq queues, Action Cable, caches. Production over TLS (CTO ruling 3): `rediss://`, the peer verified, the instance's CA added to the system bundle through `SSL_CERT_FILE` by a start-up shim (`local.redis_tls_shim`) (`apps/academorix/docs/src/internal/runbooks/gcp-infra.md` §13.5) |
| Bucket `<project>-chatwoot-storage` | private, versioned, in the data region; Active Storage files, mounted at `/app/storage` (section 4) |
| Secrets (names only) | `chatwoot-secret-key-base`, `chatwoot-hmac-token`, `chatwoot-ar-encryption-primary-key`, `chatwoot-ar-encryption-deterministic-key`, `chatwoot-ar-encryption-key-derivation-salt`; plus read access to the shared `ops-resend-smtp-key`. Values are set in Infisical by the owner |

Only with `serve = { chatwoot = true }` (the owner's cost yes, the secret values set, and section 2 decided).
Serving Chatwoot also creates the shared Memorystore if Twenty does not serve yet (cost lever 2, CTO 27 Nov:
no Redis while neither serves).

**No staging Chatwoot** (owner decision 27 Nov: production only). The staging support widget, when it is
switched on, uses a **separate test inbox** on this instance (its own website inbox and website token, set in
the staging backend's `support.chatwoot.websiteToken`; section 2), never the production inbox.

| Resource | Notes |
| --- | --- |
| Cloud Run service `figentra-chatwoot` (web) | `infra/gcp-modules/cloud-run-service`; Rails and Action Cable; runs `db:chatwoot_prepare` before it serves; 1 to 2 instances, 1 vCPU / 2 GiB plus the proxy sidecar; request timeout 3600 s for websockets; probes on `/api` |
| Cloud Run worker pool `figentra-chatwoot-worker` | `infra/gcp-modules/cloud-run-worker-pool`; Sidekiq, exactly one instance at all times (min instances 1, never zero), 1 vCPU / 2 GiB plus the proxy sidecar; no URL, no invoker: nothing can call it |
| Cloud Run job `figentra-chatwoot-retention` and Cloud Scheduler job of the same name | daily at 03:30 Asia/Dubai; section 5 |
| `roles/run.invoker` for `allUsers` on the web service | only when `chatwoot_public_access = true`, which needs `chatwoot_behind_cloudflare_access = true` (section 2) |

`chatwoot-hmac-token` is not read by Chatwoot: the HMAC token is made by Chatwoot (the website inbox's
identity validation) and its copy for the backend lives in Infisical `/services/backend`
(`ChatwootIdentityValidationToken`). The secret name is kept so the ops project holds a copy beside the app.

## 2. Access (CTO, 27 Nov): the whole host behind Cloudflare Access

**Decided** (replaces ruling 1's "`chatwoot_public_access = true` for the widget and the API"). The whole of
`desk.figentra.com` (the only host: there is no staging host) sits behind a Cloudflare Access **Allow**
application for emails ending `@figentra.com` and `@academorix.com`. No widget is live today
(`support.chat.provider` is `none`), so nothing is bypassed. The exact application bodies, the DNS records
and the checks are in `apps/academorix/docs/src/internal/runbooks/figentra-ops-cloudflare-access.md`; Idris creates them through the Cloudflare
API after the first ops apply (agents never call Cloudflare; Access is not in code).

**Later, when the widget is switched on**: one **Bypass** application for exactly the paths Chatwoot v4.19.1
serves to the website widget (`/packs/js/sdk.js`, `/widget`, `/api/v1/widget/*`, `/cable`, `/vite/assets/*`,
`/rails/active_storage/*`, two images, the widget sound and the footer logo), each cited to the pinned
source in `figentra-ops-cloudflare-access.md` section 4. The dashboard (`/app`), `/auth`,
`/api/v1/accounts/*` and every other path stay behind the Allow application; `/super_admin`, `/installation`
and `/monitoring/sidekiq` stay behind the stricter super-admin application below. The Bypass is created before
`support.chat.provider` changes.

**The super admin (CTO, 27 Nov): through the same load balancer, behind its own Access application.**
`desk.figentra.com/super_admin` (and `/installation`, where the first super admin is made, and
`/monitoring/sidekiq`) sits in `Figentra Desk (super admin)`: **named admins only, session 1h, MFA
required**, a stricter policy than the host's staff policy (`figentra-ops-cloudflare-access.md` sections 1 to
3). There is no second ingress and no `gcloud run services proxy`; LB-only ingress closes that path anyway.

**The variables.** Agents' browsers have no Google identity, so reaching Chatwoot through Access still needs
`roles/run.invoker` for `allUsers` (`chatwoot_public_access = true`, the module's separate `public_invoker`
switch). Two validations in `variables.tf` hold the order:

- `serve.chatwoot` is refused while `chatwoot_public_access` is unset;
- `chatwoot_public_access = true` is refused unless `chatwoot_behind_cloudflare_access = true` (public
  **only** behind Access; `chatwoot_behind_cloudflare_access` has no default and is `false` in the tfvars).

The former `chatwoot_super_admin_made` validation is gone: it kept a public Chatwoot from serving until the
super admin had been made through the owner's proxy, and that proxy no longer exists. The first super admin is
now made behind the super-admin application, which is the guard.

`envs/production.tfvars` holds `chatwoot_public_access = false` and `chatwoot_behind_cloudflare_access = false`.
The order, each step done once and in this order:

1. Idris creates `Figentra Desk (agents)` and `Figentra Desk (super admin)` and the DNS records, including
   the certificate CNAMEs (`figentra-ops-cloudflare-access.md` sections 2, 3 and 5). The named admins' two
   addresses go into the admin policy. Check: an anonymous request to `https://desk.figentra.com/app` and to
   `https://desk.figentra.com/super_admin` is sent to the Access sign-in.
2. One tfvars pull request, applied by CI: `serve.chatwoot = true`, `chatwoot_behind_cloudflare_access =
   true` and `chatwoot_public_access = true`. Chatwoot serves through the load balancer, behind Access.
3. A named admin opens `https://desk.figentra.com/installation/onboarding` (through the super-admin
   application: MFA, one-hour session) and makes the super admin, then turns on two-step sign-in for that
   account (section 3) and checks that sign-up is closed (Super Admin → Settings → `ENABLE_ACCOUNT_SIGNUP` is
   `false`). Until this step is done the installation screen is open to a named admin only, because of the
   application, not because of the network.
   From here Access is the first gate and Chatwoot's own sign-in (sign-up closed, two-step, Rack::Attack, the
   `chatwoot-sign-in` edge rate limit, `apps/academorix/docs/src/internal/runbooks/infra-platform.md`) the second.

**Two-step stays a second signal.** Access does not replace Chatwoot's two-step sign-in: the daily
`chatwoot-access-check` line of the retention job (section 3, `without_two_step`) keeps counting agents
without it, and the policy is unchanged.

**What Access changes for agents.** The Chatwoot mobile app signs in with an API token, not a browser, so it
cannot pass Access; agents use the web dashboard (mobile push relay is off anyway, section 3).

The generated `*.run.app` address is **closed** (CTO, 27 Nov): ingress is `INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER`,
so `desk.figentra.com` through Cloudflare, Access and the load balancer (Cloud Armor: Cloudflare's ranges only)
is the only way in (`infra/figentra-ops/lb.tf`).

## 3. Settings (CTO ruling 3)

Set as environment variables on web, worker and the retention job (`local.env` in `chatwoot/main.tf`):

| Ruling | Setting | Notes |
| --- | --- | --- |
| Telemetry off | `DISABLE_TELEMETRY=true` | no instance metrics and no events to Chatwoot's hub. The daily version check still sends the install's id, version and host name (no metrics, no personal data): Chatwoot has no switch for it at v4.19.1 (`lib/chatwoot_hub.rb`). Stopping it needs an egress block on `hub.2.chatwoot.com`, an open question below |
| Hub push off | `ENABLE_PUSH_RELAY_SERVER=false` | no mobile push is relayed through Chatwoot's servers. Agents get mail and browser notifications only |
| Resend SMTP only | `SMTP_ADDRESS=smtp.resend.com`, port 587, STARTTLS, user `resend`, `SMTP_PASSWORD` from `ops-resend-smtp-key` | sender `Figentra Desk <desk@figentra.com>` (figentra.com verified in the Resend account of `ops-resend-smtp-key`; the "Academorix Support" inbox sets its own sender); no other mail provider is configured |
| Sign-up closed | `ENABLE_ACCOUNT_SIGNUP=false` | also Chatwoot's installation default (`.env.example` at v4.19.1). The variable only seeds the installation setting; a super admin can change it in Super Admin → Settings, so the daily check below reports it |
| Two-step sign-in, required for every agent (ruling 1) | `ACTIVE_RECORD_ENCRYPTION_*` from the three `chatwoot-ar-encryption-*` secrets | Chatwoot's MFA needs these keys. Chatwoot v4.19.1 has **no setting that forces two-step** (its self-hosted MFA guide covers opt-in only: Profile settings → Security), so it is required by policy and checked, below |
| Arabic and English | `DEFAULT_LOCALE=en` | English for pages before sign-in; each account's language and each agent's interface language can be Arabic or English (Chatwoot ships both) |
| Retention per privacy policy v1.0 | the retention job | section 5 |

Also on: `FORCE_SSL=true` (Cloud Run ends TLS and sends `X-Forwarded-Proto`), `ENABLE_RACK_ATTACK=true`.

**Two-step for every agent: the policy and its check.**

- Onboarding: the owner invites the agent; the agent's first task is Profile settings → Security → two-factor
  authentication. The owner confirms it before giving the agent an inbox. Super admins the same.
- Daily check: after the retention run, the job `figentra-chatwoot-retention` prints one more JSON line,
  `{"job":"chatwoot-access-check","account_signup":"false","users":N,"without_two_step":M}` (counts only,
  never a name: `local.retention_script`). It counts every user who belongs to an account or is a super admin
  and has `otp_required_for_login = false` (the `users` column at v4.19.1). In Cloud Logging, filter
  `jsonPayload.job="chatwoot-access-check"` or the text `chatwoot-access-check`.
- If `without_two_step` is above 0 or `account_signup` is not `false`: the owner finds the agent (Super Admin
  → Users), has two-step turned on the same day or suspends the agent, and closes sign-up again in Super Admin
  → Settings. The same check runs at the quarterly access review. A log-based alert on that line is a
  follow-up (no Monitoring alert exists yet, open question 9).
- Lost device: `rake mfa:reset[agent@example]` on a one-off run of the image (Chatwoot's MFA guide), then the
  agent sets two-step up again before working.

The three encryption keys are made once by the owner, 32 random characters each, for example
`LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 32`, one per secret. They
encrypt each agent's two-step secret: a lost key means every agent sets up two-step sign-in again, so they
are kept in Infisical like any production secret and never rotated casually.

## 4. Files: the bucket as a mounted folder

Chatwoot's Google Cloud Storage option needs a service-account key (`GCS_CREDENTIALS`; its
`config/storage.yml` at v4.19.1 has no keyless option). A key is a long-lived secret value, so instead the
private bucket is mounted at `/app/storage` (Cloud Storage FUSE, `implicit-dirs`) and Chatwoot uses its
`local` service. The runtime account reads and writes with its own identity; no key exists. Files are
served through Chatwoot (signed, expiring Rails links), never from a public bucket address.

## 5. Retention (privacy policy v1.0; CTO ruling 6, 27 Nov)

**What privacy policy v1.0 says, verbatim** (each list item without its bullet; `apps/academorix/docs/src/internal/policies/legal/v1.0/privacy.en.md` and `privacy.ar.md`, version 1.0,
effective 1 December 2026; the English prevails). Support data is controller data (section 3), not academy
records under the DPA, so the DPA's 30 + 90 days do not apply; `apps/academorix/docs/src/internal/policies/retention-windows.md` has no
support window either.

| Section | English | Arabic |
| --- | --- | --- |
| 3. Personal data we collect as controller | support data: your messages, call notes and anything you attach; | بيانات الدعم: رسائلك، وملاحظات المكالمات، وأي مرفقات ترسلها؛ |
| 5. How and why we use personal data | to answer demo, contact and support requests: steps you ask us to take before a contract, and legitimate interests; | للرد على طلبات العروض التوضيحية والتواصل والدعم: الخطوات التي تطلب منا اتخاذها قبل إبرام العقد، والمصالح المشروعة؛ |
| 11. How long we keep data | We keep personal data only as long as we need it: | لا نحتفظ بالبيانات الشخصية إلا للمدة التي نحتاج إليها: |
| 11 | account data: while the account is open, then deleted or anonymised within 90 days of closure, unless we need it for a legal reason; | بيانات الحساب: طوال مدة بقاء الحساب مفتوحاً، ثم تُحذف أو تُجهَّل خلال 90 يوماً من إغلاقه، ما لم نحتج إليها لسبب قانوني؛ |
| 11 | demo and contact requests: up to 24 months after our last contact, unless you become a customer; | طلبات العروض التوضيحية والتواصل: مدة أقصاها 24 شهراً بعد آخر تواصل بيننا، ما لم تصبح عميلاً؛ |
| 11 | Backups are overwritten on their normal cycle and are protected until then. | يُكتب فوق النسخ الاحتياطية وفق دورتها المعتادة، وتظل محمية حتى ذلك الحين. |

**No clause states how long support conversations are kept.** Section 11 has no line for support data; the
730 days come from the contact line ("demo and contact requests: up to 24 months after our last contact"),
read as covering support requests because section 5 names "demo, contact and support requests" together.
That reading is **owner and counsel to confirm** before Chatwoot serves in production, in particular:

1. whether the contact line covers support conversations at all, or v1.1 adds a support line of its own;
2. for a person who holds an account (academy staff, guardians), whether the account line applies instead
   ("deleted or anonymised within 90 days of closure"), which would mean deleting on account closure, not
   730 days after the last message;
3. what "unless you become a customer" means for a support conversation that started before the sign-up.

**The period is a setting, not code.** `chatwoot_retention_days` has no default and is written in each
`envs/*.tfvars` (730 today); the root's validation holds the only ceiling (the 24-month clause) and floor
(30 days); the module and the job carry no number of their own (`packages/academorix/cli/__tests__/ci/figentra-ops-chatwoot.test.mjs`).
Counsel's answer is one line in the tfvars and, if the ceiling moves, the policy first.

**What the job does with the setting**: a conversation is deleted with its messages and attachments
`chatwoot_retention_days` after its last activity; a contact with no conversation left and no activity for as
long is deleted too.

The job `figentra-chatwoot-retention` runs `rails runner` with the script in `local.retention_script`
(`chatwoot_retention_days` from the tfvars, 30 to 730 by the root's validation). It destroys through Chatwoot's
own models, so Sidekiq purges the files from the bucket; the bucket then drops a deleted object's old version
after 7 days. Cloud SQL backups (14 kept) and point-in-time recovery (7 days) roll over on their normal
cycle, as the policy says. Each run prints one JSON line with the counts to Cloud Logging.

## 6. Open questions (each needs an answer before an apply)

1. **Owner and counsel to confirm** (CTO ruling 6): no clause of privacy policy v1.0 names support
   conversations; is 730 days after the last activity (the contact line) the right period, and does an
   account's closure (deleted within 90 days) also delete its support conversations? The three questions and
   the verbatim clauses are in section 5; the answer is the `chatwoot_retention_days` line in the tfvars.
2. Cloud Run worker pools: confirm on the first serve that `me-central1` serves them at the GA launch stage; if
   the API asks for `launch_stage = "BETA"`, the module sets it.
3. Cloud Scheduler in `me-central1`: confirm it is offered there (otherwise the scheduler job runs in a
   nearby region and still starts the job in `me-central1`; no data moves).
4. The FUSE mount: confirm on the first serve that Chatwoot's user in the image can write `/app/storage`
   (otherwise `uid=`/`gid=` mount options), and that an upload, a download and a purge work end to end.
5. The version check to Chatwoot's hub (section 3): accept it (no personal data) or block it with an
   egress firewall rule (needs all egress through the VPC and Cloud NAT; a cost line).
6. First start: `db:chatwoot_prepare` must load the schema inside the 240 s startup window; confirm on the
   first serve. The user has no `cloudsqlsuperuser` (CTO ruling 4; there is no staging ops infra): `postgres` creates those four extensions and makes the user the owner of
   `chatwoot` in the SQL step of `apps/academorix/docs/src/internal/runbooks/gcp-infra.md` §13.6, and Chatwoot does not serve before
   `db_ownership_done = true`.
7. Rack::Attack counts by client IP: confirm on the first serve that Rails sees the caller's address (Cloud Run's
   `X-Forwarded-For`), not one shared front-end address, before relying on its per-IP limits.
8. The in-app chat pin (`pinnedChatwootOrigin` in `@academorix/api`, and the `support.chatwoot.baseUrl`
   validator in `services/platform/support/src/modules/support_chat/support_chat.settings.ts`) accepts exactly `https://desk.figentra.com`: staging
   uses the same host with its test inbox's token, so the old staging-host gap (G11 in
   `apps/academorix/docs/src/internal/runbooks/uae-environment-checklist.md`) no longer applies. Only relevant when
   `support.chat.provider` is turned on.
9. Alerting: no Monitoring alert exists on the services, the retention job or the daily access-check line
   (section 3). A log-based alert on `without_two_step > 0` or `account_signup != "false"` is the follow-up.

## 7. What the apply needs first

- The owner's bootstrap (`infra/gcp-bootstrap.sh --root figentra-ops`): the runtime account
  `figentra-chatwoot@<project>` with `roles/cloudsql.client` and `roles/cloudsql.instanceUser`, the
  `figentra-chatwoot` Artifact Registry repository, and for the deploy identity Cloud Run (services,
  worker pools, jobs), Cloud Scheduler (`cloudscheduler.googleapis.com`) and acting as the runtime account.
- The digest-pinned Chatwoot v4.19.1 and Cloud SQL Auth Proxy copies mirrored into the environment's registry.
- The secret values in Infisical (section 1 and 3) and the Resend key.
- The owner's cost yes for Chatwoot (`apps/academorix/docs/src/internal/runbooks/figentra-ops-cost.md` sections 5 and 7: about $188 a month in a
  working month, $281 at the ceiling, in production, plus Memorystore about $57 if Twenty does not serve yet;
  no staging line), then section 2's order.

## 8. Backup, restore, token rotation, upgrade

**Backup.** The shared Cloud SQL instance keeps 14 daily backups and 7 days of point-in-time recovery, in
the region (`infra/figentra-ops/database.tf`). The bucket `<project>-chatwoot-storage` is versioned: a deleted
or replaced file's old version is kept 7 days. Redis (index 1) holds Sidekiq queues, Action Cable and
caches only: losing it loses queued mails and notifications, never a conversation. Before a production
upgrade or a restore, the owner takes an on-demand Cloud SQL backup.

**Restore.** A Cloud SQL backup restores a whole instance, and the instance is shared with GlitchTip and
Twenty, so Chatwoot is restored on its own:

1. The owner pauses the Scheduler job `figentra-chatwoot-retention`, so the retention job does not run
   halfway through.
2. Clone the instance at the point in time wanted (a new, temporary instance), and `pg_dump` the
   `chatwoot` database from it.
3. Stop writes: Cloudflare Access on `desk.figentra.com` narrowed to the owner, and the worker pool
   held (both by the owner). `serve.chatwoot = false` does not work for this: the services carry deletion
   protection.
4. Drop and reload `chatwoot` on the shared instance from the dump (the owner, through the Cloud SQL Auth
   Proxy), keeping `figentra-chatwoot@<project>.iam` as the owner of its schema; the extensions
   `vector`, `pg_trgm`, `pgcrypto`, `pg_stat_statements` come back with the dump.
5. Files: restore the needed object versions in `<project>-chatwoot-storage` (within 7 days of the
   deletion). Attachments of restored conversations older than 7 days are gone; the conversation text is
   not.
6. Open again, resume the Scheduler job, delete the temporary instance. A restored conversation older than
   the retention window is deleted again by the next run, as the privacy policy says.

Practise it on a temporary restored instance first (there is no staging ops infra) and write down how long
each step took.

**Token rotation.** Each Secret Manager value is read as `latest` when an instance starts (the retention
job at each run), so a rotation is a new value in Infisical (synced to Secret Manager), then a new revision
of the web service and the worker pool through CI.

| Secret | What happens | How |
| --- | --- | --- |
| `chatwoot-secret-key-base` (`SECRET_KEY_BASE`) | every agent is signed out; signed file links already handed out stop working | rotate, new revisions, agents sign in again |
| `chatwoot-hmac-token` (website inbox identity validation) | the backend's `ChatwootIdentityValidationToken` must match it, or identified visitors fail validation | Chatwoot makes the token: reset it under Inbox → Configuration → Identity validation, then the same value in Infisical `/services/backend` and in `chatwoot-hmac-token`, then a backend deploy. Only matters while `support.chat.provider` is on; do it while it is `none` if possible |
| the three `chatwoot-ar-encryption-*` | they encrypt each agent's two-step secret; a new key cannot read the old ones | not rotated on a schedule. Only on a suspected leak: rotate all three, new revisions, then every agent sets up two-step sign-in again (the owner checks each agent, as at onboarding) |
| `ops-resend-smtp-key` (shared with GlitchTip and Twenty) | mail stops until every app has the new key | new key in Resend, the value in Infisical, new revisions of all three apps, then revoke the old key in Resend |
| an agent's API access token (inside Chatwoot, not in Secret Manager) | integrations using it stop | Profile settings → Access token → reset; at offboarding the owner deactivates the agent and resets the token |

**Upgrade.** Change Chatwoot's tag and digest in `infra/figentra-ops/images.json` in a pull request (the same pin
as the AWS stack, `infra/platform/src/constructs/images.ts`); the mirror copies it unchanged; the apply rolls
a new web revision first, which runs `db:chatwoot_prepare` (the migrations) before it serves, then the
worker pool (it `depends_on` the web module). Before the pull request:

- read Chatwoot's release notes for every version in between (some need a manual step, for example a
  reindex or a changed environment variable);
- check that `local.retention_script` still matches Chatwoot's models (`Conversation`, `Contact`), and run
  the retention job once by hand right after the upgrade;
- check after the upgrade that sign-up is still closed (Super Admin → Settings), that `DISABLE_TELEMETRY`
  and `ENABLE_PUSH_RELAY_SERVER` still exist under those names, and that two-step sign-in still works;
- an on-demand backup taken just before (there is no staging ops infra to try it on first).

Migrations only go forward: rolling back after one has run means a restore (above), not a revert of the pin.
