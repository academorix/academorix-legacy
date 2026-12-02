# Figentra CRM: Twenty on Google Cloud (plan, ACA-2122)

**Figentra CRM** is Twenty run as a Figentra company-wide service (owner decision 27 Nov) at
`https://crm.figentra.com`, in the project `figentra-ops`. Inside it, Academorix has its own workspace
**"Academorix"** (made by the owner in the setup window, section 2); other Figentra products get their own
workspaces later. Mail goes out as `Figentra CRM <crm@figentra.com>`.

Status: **built, not applied.** The code is `infra/figentra-ops/twenty/`, one of the three app modules of the ops root
`infra/figentra-ops/` (GlitchTip, Chatwoot, Twenty; one Terraform root, production only: no staging ops infra). CI plans it on pull requests and applies it from `main` once the owner has run the bootstrap (`apps/academorix/docs/src/internal/runbooks/gcp-infra.md` §13); production only after its approval, while the owner's apply switch `FIGENTRA_OPS_APPLY` is on. Nothing is created yet. Production lives in the ops tools' own project `figentra-ops` in Doha
(`me-central1`); there is no staging ops infra (owner decision 27 Nov). The shared platform
(network, Cloud SQL, Memorystore, the Resend key) is described in `apps/academorix/docs/src/internal/runbooks/gcp-glitchtip.md` section 1.

Twenty is the **free self-hosted edition** only (CTO ruling 4; owner, 17 Nov: no payment to Twenty). No
`ENTERPRISE_KEY` exists anywhere, and Twenty's admin panel cannot set one (section 3).

When Twenty serves in `figentra-ops`, the Twenty evidence line in
`services/sites/website/src/modules/providers/functions/provider-catalogue.function.ts` ("Self-hosted (Figentra CRM, crm.figentra.com, UAE)") changes to say
Doha (Head of Engineering, ACA-2125, 23 Nov; comment on ACA-2122).

## 1. What a plan creates (production only)

Always (the data layer, also while Twenty does not serve):

| Resource | Notes |
| --- | --- |
| Database `twenty` and IAM user `figentra-twenty@<project>.iam` on the shared Cloud SQL | no password: the Cloud SQL Auth Proxy sidecar signs in with the runtime account (`--auto-iam-authn`, private IP); `PG_DATABASE_URL` points at the sidecar on `127.0.0.1:5432` with no password in it. Production (CTO ruling 4): the user owns `twenty` only and is not in `cloudsqlsuperuser` (the owner's SQL step, `apps/academorix/docs/src/internal/runbooks/gcp-infra.md` §13.6, before Twenty serves), so it cannot reach the GlitchTip or Chatwoot databases |
| Redis database index 2 on the shared Memorystore `figentra-ops` | BullMQ queues and the cache (`noeviction`, which BullMQ requires). Production over TLS (CTO ruling 3): `rediss://` (ioredis verifies the server), the instance's CA given to Node through `NODE_EXTRA_CA_CERTS` by a start-up shim (`local.redis_tls_shim`) (`apps/academorix/docs/src/internal/runbooks/gcp-infra.md` §13.5) |
| Bucket `<project>-twenty-storage` | private, versioned, in the data region; Twenty's files (attachments, avatars), mounted at Twenty's local storage folder (section 4) |
| Secrets (names only) | `twenty-app-secret` (`APP_SECRET`), `twenty-encryption-key` (`ENCRYPTION_KEY`); plus read access to the shared `ops-resend-smtp-key`. Values are set in Infisical by the owner |

Only with `serve = { twenty = true }` (the owner's cost yes, `apps/academorix/docs/src/internal/runbooks/figentra-ops-cost.md` section 6: about
$187 a month in a working month, $280 at the ceiling, in production, plus Memorystore about $57 if Chatwoot does
not serve yet (cost lever 2: no Redis while neither serves); the secret values set; and section 2 decided):

| Resource | Notes |
| --- | --- |
| Cloud Run service `figentra-twenty` (server) | `infra/gcp-modules/cloud-run-service`; API and web app; its entrypoint runs the migrations, `upgrade` and the cron job registration before it serves; exactly one instance (min 1, max 1: those steps must never run twice at once), 1 vCPU / 2 GiB plus the proxy sidecar; probes on `/healthz` |
| Cloud Run worker pool `figentra-twenty-worker` | `infra/gcp-modules/cloud-run-worker-pool`; `yarn worker:prod`, exactly one instance at all times, 1 vCPU / 2 GiB plus the proxy sidecar; never migrates or registers cron jobs; no URL, no invoker |
| `roles/run.invoker` for `allUsers` on the server | only when `twenty_public_access = true` (section 2) |

## 2. Access (CTO rulings, 27 Nov): public only behind Cloudflare Access; the first run through the same load balancer

Staff use Twenty in a browser with no Google identity, so a public Twenty means `roles/run.invoker` for
`allUsers` (the module's separate `public_invoker` switch). Sign-up is closed (`IS_SIGN_UP_DISABLED=true`,
workspace creation limited to server admins, one workspace). The first account, which becomes the server
admin and makes the one workspace, is made in a **setup window**: `twenty_setup_window = true` opens sign-up,
and nothing else changes (`SERVER_URL` is always the public address). There is no second ingress and no
`gcloud run services proxy` (CTO, 27 Nov; LB-only ingress closes that path anyway): the window is reached
through `crm.figentra.com`, behind its own Access application `Figentra CRM (setup)`, whose policy is **named
admins only, session 1h, MFA required**, stricter than the staff policy of the host
(`figentra-ops-cloudflare-access.md` sections 1 to 3).

**Sign-up is closed again once the first workspace exists.** `twenty_setup_window = false` sets
`IS_SIGN_UP_DISABLED=true` (the variable already exists in Twenty's configuration; section 3) and the setup
application is deleted. The committed default in `envs/production.tfvars` is `twenty_public_access = false`
and `twenty_setup_window = false`: sign-up is closed and nothing serves until `serve.twenty`. Three
validations in `variables.tf` hold the order:

- `twenty_setup_window` is refused unless `twenty_public_access = true` **and**
  `twenty_behind_cloudflare_access = true` (sign-up is never open on a Twenty that is not behind Access);
- `twenty_public_access = true` is refused unless `twenty_behind_cloudflare_access = true` (public **only**
  behind Access);
- `serve.twenty` is refused while `twenty_public_access` is unset.

The order (each step a tfvars pull request applied by CI; no hand applies):

1. Idris creates `Figentra CRM` (the whole host; policy **Allow**, *Emails ending in*
   `@figentra.com` and `@academorix.com`, the same identity provider as the Ops hosts,
   `apps/academorix/docs/src/internal/runbooks/ops-access.md`; there is no staging host), `Figentra CRM (setup)` and the DNS records, including the certificate CNAME, through the
   Cloudflare API (declared as code in `infra/cloudflare/access`, scope `figentra`, `crm` and `crm-setup`, both `off`
until the CTO adopts them there, ACA-2952 f5; the bodies and records are in
   `figentra-ops-cloudflare-access.md` sections 2, 3 and 5). Before the setup application, he confirms its
   route list against Twenty v2.57.1 (that section says how: the routes are named there, not read from the
   pinned source). Check: an anonymous request to `https://crm.figentra.com/` and to
   `https://crm.figentra.com/welcome` is sent to the Access sign-in.
2. One pull request: `serve.twenty = true`, `twenty_behind_cloudflare_access = true`,
   `twenty_public_access = true` and `twenty_setup_window = true`. Twenty serves through the load balancer,
   behind Access, with sign-up open.
3. A named admin opens `https://crm.figentra.com` (MFA, one-hour session), makes the first account and the
   workspace (name "Academorix"), and turns on two-step sign-in for it if the version offers it.
4. `twenty_setup_window = false` in the next pull request: sign-up closes again, now that the first
   workspace exists. Check from a browser with no session on Twenty: a sign-up attempt is refused ("sign-up
   disabled"), and `IS_SIGN_UP_DISABLED` is `true` in the service's environment (the plan shows it).
5. Idris **deletes** `Figentra CRM (setup)`. From here Access (staff policy, the whole host) is the first gate
   and Twenty's own sign-in (invitation only) the second.

The generated `*.run.app` address is **closed** (CTO, 27 Nov): ingress is `INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER`,
so `crm.figentra.com` through Cloudflare, Access and the load balancer (Cloud Armor: Cloudflare's ranges only)
is the only way in (`infra/figentra-ops/lb.tf`).

## 3. Settings (CTO ruling 4)

| Setting | Value | Why |
| --- | --- | --- |
| `IS_CONFIG_VARIABLES_IN_DB_ENABLED` | `false` | Terraform is the only place settings change: the admin panel shows them but cannot set a paid key, telemetry or an AI provider |
| `IS_MULTIWORKSPACE_ENABLED` | `false` | one workspace |
| `IS_SIGN_UP_DISABLED` | `true` (`false` only in the setup window, behind the admin-only Access application) | sign-up closed; closed again as soon as the first workspace exists |
| `IS_WORKSPACE_CREATION_LIMITED_TO_SERVER_ADMINS` | `true` | nobody else can make a workspace |
| `LOGIC_FUNCTION_TYPE` | `LOCAL` (`twenty_logic_function_type`) | see below |
| `CODE_INTERPRETER_TYPE` | `DISABLED` | the AI data-analysis sandbox; no AI provider is configured |
| `TELEMETRY_ENABLED` | `false` | no usage data to Twenty |
| `STORAGE_TYPE` | `local` | the bucket is mounted where local storage lives (section 4) |
| `EMAIL_DRIVER` and `EMAIL_SMTP_*` | `smtp`, `smtp.resend.com:587` (STARTTLS), user `resend` | Resend only; the key is the shared `ops-resend-smtp-key`; sender `Figentra CRM <crm@figentra.com>` |

Not set on purpose: `ENTERPRISE_KEY`, any AI provider key (`OPENAI_API_KEY` and the rest), Google or
Microsoft sign-in and mailbox or calendar sync (each would be a new outside processor; each needs a CTO yes
and a privacy review first), `SENTRY_DSN`.

**`LOGIC_FUNCTION_TYPE`.** The 17 Nov demo (Twenty on the demo box, made-up data; ACA-2122) found workflow
code steps off: outside development Twenty defaults to `DISABLED`, a server setting and not a paid feature.
Our tax pack's functions need them, so the ops root sets `LOCAL`. `LAMBDA` is refused by a validation (an
AWS account would be a new outside processor).

**CTO ruling 2 (27 Nov): `LOCAL` is accepted for now, because only staff write logic functions.** It is
recorded here as an open risk, to revisit **before any customer-written function** (or any person outside
staff who can edit a workflow).

| Risk register | |
| --- | --- |
| What | Twenty documents the `LOCAL` driver as running code "directly on the host in a Node.js process with no sandboxing". A code step runs on the worker (or the server, when tested from the editor) with that container's environment: `APP_SECRET`, `ENCRYPTION_KEY`, the SMTP key and the database through the proxy. Whoever can write a workflow can read those |
| Accepted by | CTO, 27 Nov (ruling 2), for staff-written functions only |
| Why acceptable now | sign-up closed, staff by invitation only (and behind Cloudflare Access once public, section 2), the CRM holds sales data and no children's data, and the ops project has no access to production |
| Revisit when | before the first function written by a customer, a partner or anyone outside staff; before anyone outside staff gets a role that can edit workflows; at each Twenty upgrade that changes the logic-function drivers |
| The way out | `twenty_logic_function_type = "DISABLED"` and Twenty's built-in webhooks for the tax pack instead (the other option the demo findings name), or a sandboxed driver once Twenty offers one that keeps the code in our project. `LAMBDA` stays refused (an AWS account would be a new outside processor) |
| Check | at the quarterly access review the owner lists who holds a role that can edit workflows (all staff, no one else) |

## 4. Files

Twenty's S3 driver would need a storage key (an HMAC key under Google Cloud's S3 interoperability). Instead
the private bucket is mounted with Cloud Storage FUSE at `/app/packages/twenty-server/.local-storage`
(Twenty's default `STORAGE_LOCAL_PATH`) on the server and the worker, using the runtime account's own
identity, with `uid=1000,gid=1000` because the image runs as uid 1000. No key exists.

## 5. Checks on the first serve (production; there is no staging ops infra)

There is no staging Twenty (owner decision 27 Nov: production only). The checks below run on the first
production serve, with the setup window open behind the admin-only Access application (section 2).

Check:

- worker pools are available in the region;
- the mount is writable by the image's user (upload an attachment, read it back after a restart);
- the first start (schemas, migrations, `upgrade`) fits the 240 s startup window;
- `IS_SIGN_UP_DISABLED` exists in the pinned version (v2.57.1) and refuses a sign-up without an invitation,
  while an invited member can still join;
- a workflow code step runs (`LOCAL`), and nothing calls an outside host apart from Resend (watch the
  egress in the logs; the web app may load company logos from Twenty's icon host in the browser).

## 6. Backup, restore, rotation, upgrade

**Backup.** The shared Cloud SQL instance keeps daily backups and point-in-time recovery in the region; the
bucket is versioned (old versions kept 7 days). Redis holds only queues and cache: losing it loses queued
jobs, not records.

**Restore.** A Cloud SQL backup restores a whole instance, and the instance is shared. So restore into a
new instance (clone at a point in time), `pg_dump` the `twenty` database from it, stop writes (Cloudflare
Access narrowed to the owner and the worker pool held, both by the owner; `serve.twenty` off would not work,
since the services carry deletion protection), drop and reload `twenty` on the shared instance, then open
again. Files: restore object versions in `<project>-twenty-storage`. Practise it on a temporary restored
instance first (there is no staging ops infra).

**Rotation.** Each value is read as `latest` when an instance starts, so a rotation is a new value in
Infisical (synced to Secret Manager) and then a new revision of the server and the worker.
- `APP_SECRET` (`twenty-app-secret`): everyone signs in again.
- `ENCRYPTION_KEY`: stored credentials are encrypted with it. Set the old value as
  `FALLBACK_ENCRYPTION_KEY` (a new secret name in this module, in the same pull request), the new value in
  `twenty-encryption-key`, apply; once Twenty has re-encrypted, remove the fallback in a second pull request.
- The Resend key: rotate `ops-resend-smtp-key` (shared with Chatwoot), then new revisions of both apps.

**Upgrade.** Change Twenty's tag and digest in `infra/figentra-ops/images.json` (the same pin as the AWS stack,
`infra/platform/src/constructs/images.ts`) in a pull request; the mirror copies it; the apply rolls a new
server revision, which runs the migrations and `upgrade` once (one instance), and the worker after it. Read
Twenty's upgrade notes first: some versions must be passed through one at a time. Take an on-demand
Cloud SQL backup before a production upgrade.
