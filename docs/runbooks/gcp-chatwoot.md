# Chatwoot on Google Cloud (plan, ACA-2119)

Status: **built, not applied.** The code is `infra/gcp-ops/chatwoot/`, one of the three app modules of the ops root
`infra/gcp-ops/` (GlitchTip, Chatwoot, Twenty; one Terraform root, one state per environment). CI plans it on pull requests and applies it from `main` once the owner has run the bootstrap (`docs/runbooks/gcp-infra.md` §13); production only after its approval and the owner's hold. Nothing is created yet. Production lives in the ops tools' own project `academorix-ops` in Doha
(`me-central1`); staging in `academorix-staging` (`europe-west1`, fake data only). The shared platform
(network, Cloud SQL, Memorystore, the Resend key) is described in `docs/runbooks/gcp-glitchtip.md` section 1.
Today Chatwoot runs on AWS (`infra/platform`, `docs/runbooks/ops-integrations-uae.md`).

`support.chat.provider` stays `none` (ADR 0055, CTO ruling 3). Nothing in this root changes it: turning the
in-app chat on is the separate step in `docs/runbooks/ops-integrations-uae.md` section 1, after a CTO yes.

## 1. What a plan creates (per environment)

Always (the data layer, also while Chatwoot does not serve):

| Resource | Notes |
| --- | --- |
| Database `chatwoot` and IAM user `academorix-chatwoot@<project>.iam` on the shared Cloud SQL | no password: the Cloud SQL Auth Proxy sidecar signs in with the runtime account (`--auto-iam-authn`, private IP) |
| Redis database index 1 on the shared Memorystore `academorix-ops` | Sidekiq queues, Action Cable, caches |
| Bucket `<project>-chatwoot-storage` | private, versioned, in the data region; Active Storage files, mounted at `/app/storage` (section 4) |
| Secrets (names only) | `chatwoot-secret-key-base`, `chatwoot-hmac-token`, `chatwoot-ar-encryption-primary-key`, `chatwoot-ar-encryption-deterministic-key`, `chatwoot-ar-encryption-key-derivation-salt`; plus read access to the shared `ops-resend-smtp-key`. Values are set in Infisical by the owner |

Only with `serve = { chatwoot = true }` (the owner's cost yes, the secret values set, and section 2 decided):

| Resource | Notes |
| --- | --- |
| Cloud Run service `academorix-chatwoot` (web) | `infra/gcp-modules/cloud-run-service`; Rails and Action Cable; runs `db:chatwoot_prepare` before it serves; 1 to 2 instances, 1 vCPU / 2 GiB plus the proxy sidecar; request timeout 3600 s for websockets; probes on `/api` |
| Cloud Run worker pool `academorix-chatwoot-worker` | `infra/gcp-modules/cloud-run-worker-pool`; Sidekiq, exactly one instance at all times (min instances 1, never zero), 1 vCPU / 2 GiB plus the proxy sidecar; no URL, no invoker: nothing can call it |
| Cloud Run job `academorix-chatwoot-retention` and Cloud Scheduler job of the same name | daily at 03:30 Asia/Dubai; section 5 |
| `roles/run.invoker` for `allUsers` on the web service | only when `chatwoot_public_access = true` (section 2) |

`chatwoot-hmac-token` is not read by Chatwoot: the HMAC token is made by Chatwoot (the website inbox's
identity validation) and its copy for the backend lives in Infisical `/services/backend`
(`ChatwootIdentityValidationToken`). The secret name is kept so the ops project holds a copy beside the app.

## 2. Decision for the CTO: public access

Agents use Chatwoot in a browser with no Google identity, so a usable Chatwoot must accept unauthenticated
calls (`roles/run.invoker` for `allUsers`, the module's separate `public_invoker` switch). The root variable
`chatwoot_public_access` has no value in the committed tfvars, and the root **refuses to serve Chatwoot while
it is unset** (a validation on the variable), so the decision is made before the first serve, not after.

Recommendation: **yes, with the order below.**

1. First serve with `chatwoot_public_access = false`. Nobody but the project's owners (who hold
   `run.routes.invoke` through `roles/owner`) can reach the service. The owner opens it through
   `gcloud run services proxy academorix-chatwoot --region <region> --project <project>` and creates the
   super admin on the installation screen. Chatwoot gives the first admin to whoever arrives first; this
   order means that is always the owner.
2. The owner turns on two-step sign-in for that account (section 3) and checks sign-up is closed.
3. Then `chatwoot_public_access = true`. From here Chatwoot's own sign-in (two-step, sign-up closed,
   Rack::Attack rate limits) is the gate, as on AWS behind Cloudflare.
4. Cloudflare in front of `support.academorix.com` with the same edge rate-limit rule as the AWS stack
   (`chatwoot-sign-in`, `docs/runbooks/infra-platform.md`) and, while no customer widget is on, Cloudflare
   Access on the whole host. The generated `*.run.app` address stays reachable and bypasses Cloudflare
   until the domain step closes it (the same window as GlitchTip, `docs/runbooks/gcp-glitchtip.md`
   section 2); Chatwoot's own sign-in covers that window.

## 3. Settings (CTO ruling 3)

Set as environment variables on web, worker and the retention job (`local.env` in `chatwoot/main.tf`):

| Ruling | Setting | Notes |
| --- | --- | --- |
| Telemetry off | `DISABLE_TELEMETRY=true` | no instance metrics and no events to Chatwoot's hub. The daily version check still sends the install's id, version and host name (no metrics, no personal data): Chatwoot has no switch for it at v4.19.1 (`lib/chatwoot_hub.rb`). Stopping it needs an egress block on `hub.2.chatwoot.com`, an open question below |
| Hub push off | `ENABLE_PUSH_RELAY_SERVER=false` | no mobile push is relayed through Chatwoot's servers. Agents get mail and browser notifications only |
| Resend SMTP only | `SMTP_ADDRESS=smtp.resend.com`, port 587, STARTTLS, user `resend`, `SMTP_PASSWORD` from `ops-resend-smtp-key` | sender `Academorix Support <support@academorix.com>`; no other mail provider is configured |
| Sign-up closed | `ENABLE_ACCOUNT_SIGNUP=false` | also Chatwoot's installation default; check Super Admin → Settings after the first start (an admin can change it there) |
| Two-step sign-in | `ACTIVE_RECORD_ENCRYPTION_*` from the three `chatwoot-ar-encryption-*` secrets | Chatwoot's MFA needs these keys. Each agent turns it on in Profile settings → Two-factor authentication; Chatwoot has no switch that forces it, so the owner checks every agent at onboarding and at the quarterly access review |
| Arabic and English | `DEFAULT_LOCALE=en` | English for pages before sign-in; each account's language and each agent's interface language can be Arabic or English (Chatwoot ships both) |
| Retention per privacy policy v1.0 | the retention job | section 5 |

Also on: `FORCE_SSL=true` (Cloud Run ends TLS and sends `X-Forwarded-Proto`), `ENABLE_RACK_ATTACK=true`.

The three encryption keys are made once by the owner, 32 random characters each, for example
`LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 32`, one per secret, different per environment. They
encrypt each agent's two-step secret: a lost key means every agent sets up two-step sign-in again, so they
are kept in Infisical like any production secret and never rotated casually.

## 4. Files: the bucket as a mounted folder

Chatwoot's Google Cloud Storage option needs a service-account key (`GCS_CREDENTIALS`; its
`config/storage.yml` at v4.19.1 has no keyless option). A key is a long-lived secret value, so instead the
private bucket is mounted at `/app/storage` (Cloud Storage FUSE, `implicit-dirs`) and Chatwoot uses its
`local` service. The runtime account reads and writes with its own identity; no key exists. Files are
served through Chatwoot (signed, expiring Rails links), never from a public bucket address.

## 5. Retention (privacy policy v1.0)

`docs/legal/v1.0/privacy.en.md` section 4 lists support data as "your messages, call notes and anything you
attach"; section 11 keeps "demo and contact requests: up to 24 months after our last contact". Section 11
has no line of its own for support conversations, so this plan applies the contact line: **a conversation is
kept 730 days after its last activity**, then deleted with its messages and attachments. A contact with no
conversation left and no activity for 730 days is deleted too. Legal confirms this reading before the
production serve (open question 1).

The job `academorix-chatwoot-retention` runs `rails runner` with the script in `local.retention_script`
(`chatwoot_retention_days`, default 730, never above 730 and never below 30). It destroys through Chatwoot's
own models, so Sidekiq purges the files from the bucket; the bucket then drops a deleted object's old version
after 7 days. Cloud SQL backups (14 kept) and point-in-time recovery (7 days) roll over on their normal
cycle, as the policy says. Each run prints one JSON line with the counts to Cloud Logging.

## 6. Open questions (each needs an answer before an apply)

1. Legal: is 730 days after the last activity the right reading of privacy policy v1.0 for support
   conversations (section 5), and does an account's closure (deleted within 90 days) also delete its
   support conversations?
2. Cloud Run worker pools: confirm on staging that `me-central1` serves them at the GA launch stage; if
   the API asks for `launch_stage = "BETA"`, the module sets it.
3. Cloud Scheduler in `me-central1`: confirm it is offered there (otherwise the scheduler job runs in a
   nearby region and still starts the job in `me-central1`; no data moves).
4. The FUSE mount: confirm on staging that Chatwoot's user in the image can write `/app/storage`
   (otherwise `uid=`/`gid=` mount options), and that an upload, a download and a purge work end to end.
5. The version check to Chatwoot's hub (section 3): accept it (no personal data) or block it with an
   egress firewall rule (needs all egress through the VPC and Cloud NAT; a cost line).
6. First start: `db:chatwoot_prepare` must load the schema inside the 240 s startup window; confirm on
   staging (the extensions `vector`, `pg_trgm`, `pgcrypto`, `pg_stat_statements` are created by the
   migrations with the IAM user's `cloudsqlsuperuser`).
7. Rack::Attack counts by client IP: confirm on staging that Rails sees the caller's address (Cloud Run's
   `X-Forwarded-For`), not one shared front-end address, before relying on its per-IP limits.
8. The in-app chat pin (`services/platform/support/settings.ts`) accepts `support.academorix.com` but not
   `support-staging.academorix.com` (the known gap G11 in `docs/runbooks/uae-environment-checklist.md`);
   only relevant when `support.chat.provider` is turned on.

## 7. What the apply needs first

- The owner's bootstrap (`infra/gcp-bootstrap.sh --root gcp-ops`): the runtime account
  `academorix-chatwoot@<project>` with `roles/cloudsql.client` and `roles/cloudsql.instanceUser`, the
  `academorix-chatwoot` Artifact Registry repository, and for the deploy identity Cloud Run (services,
  worker pools, jobs), Cloud Scheduler (`cloudscheduler.googleapis.com`) and acting as the runtime account.
- The digest-pinned Chatwoot v4.19.1 and Cloud SQL Auth Proxy copies mirrored into the environment's registry.
- The secret values in Infisical (section 1 and 3) and the Resend key.
- The owner's cost yes for Chatwoot (`docs/runbooks/gcp-ops-cost.md`), then section 2's order.
