# Twenty on Google Cloud (plan, ACA-2122)

Status: **built, not applied.** The code is `infra/gcp-ops/twenty/`, one of the three app modules of the ops root
`infra/gcp-ops/` (GlitchTip, Chatwoot, Twenty; one Terraform root, one state per environment). CI plans it on pull requests and applies it from `main` once the owner has run the bootstrap (`docs/runbooks/gcp-infra.md` §13); production only after its approval and the owner's hold. Nothing is created yet. Production lives in the ops tools' own project `academorix-ops` in Doha
(`me-central1`); staging in its own project `academorix-ops-staging`, also `me-central1` (fake data only). The shared platform
(network, Cloud SQL, Memorystore, the Resend key) is described in `docs/runbooks/gcp-glitchtip.md` section 1.

Twenty is the **free self-hosted edition** only (CTO ruling 4; owner, 17 Nov: no payment to Twenty). No
`ENTERPRISE_KEY` exists anywhere, and Twenty's admin panel cannot set one (section 3).

When Twenty serves in `academorix-ops`, the Twenty evidence line in
`services/platform/website/provider-catalogue.ts` ("Self-hosted (crm.academorix.com, UAE)") changes to say
Doha (Head of Engineering, ACA-2125, 23 Nov; comment on ACA-2122).

## 1. What a plan creates (per environment)

Always (the data layer, also while Twenty does not serve):

| Resource | Notes |
| --- | --- |
| Database `twenty` and IAM user `academorix-twenty@<project>.iam` on the shared Cloud SQL | no password: the Cloud SQL Auth Proxy sidecar signs in with the runtime account (`--auto-iam-authn`, private IP); `PG_DATABASE_URL` points at the sidecar on `127.0.0.1:5432` with no password in it |
| Redis database index 2 on the shared Memorystore `academorix-ops` | BullMQ queues and the cache (`noeviction`, which BullMQ requires) |
| Bucket `<project>-twenty-storage` | private, versioned, in the data region; Twenty's files (attachments, avatars), mounted at Twenty's local storage folder (section 4) |
| Secrets (names only) | `twenty-app-secret` (`APP_SECRET`), `twenty-encryption-key` (`ENCRYPTION_KEY`); plus read access to the shared `ops-resend-smtp-key`. Values are set in Infisical by the owner |

Only with `serve = { twenty = true }` (the owner's cost yes, `docs/runbooks/gcp-ops-cost.md` section 6: about
$187 a month in a working month, $280 at the ceiling, in production; the secret values set; and section 2
decided):

| Resource | Notes |
| --- | --- |
| Cloud Run service `academorix-twenty` (server) | `infra/gcp-modules/cloud-run-service`; API and web app; its entrypoint runs the migrations, `upgrade` and the cron job registration before it serves; exactly one instance (min 1, max 1: those steps must never run twice at once), 1 vCPU / 2 GiB plus the proxy sidecar; probes on `/healthz` |
| Cloud Run worker pool `academorix-twenty-worker` | `infra/gcp-modules/cloud-run-worker-pool`; `yarn worker:prod`, exactly one instance at all times, 1 vCPU / 2 GiB plus the proxy sidecar; never migrates or registers cron jobs; no URL, no invoker |
| `roles/run.invoker` for `allUsers` on the server | only when `twenty_public_access = true` (section 2) |

## 2. Decision for the CTO: public access, and the first account

Staff use Twenty in a browser with no Google identity, so a usable Twenty must accept unauthenticated calls
(`roles/run.invoker` for `allUsers`, the module's separate `public_invoker` switch). The root variable
`twenty_public_access` has no value in the committed tfvars, and the root **refuses to serve Twenty while it
is unset**.

Sign-up is closed (`IS_SIGN_UP_DISABLED=true`, workspace creation limited to server admins, one workspace).
The first account, which becomes the server admin and makes the one workspace, is made in a **setup window**
that only the owner can reach. `twenty_setup_window = true` opens sign-up and points `SERVER_URL` at the
owner's local proxy; the root refuses it unless `twenty_public_access = false`.

Recommendation: **yes to public access, with this order** (each step is a tfvars change in a pull request,
applied by CI; no hand applies):

1. `serve.twenty = true`, `twenty_public_access = false`, `twenty_setup_window = true`.
2. The owner runs `gcloud run services proxy academorix-twenty --region <region> --project <project>
   --port 8080`, opens `http://localhost:8080`, makes the first account and the workspace (name
   "Academorix"), and turns on two-step sign-in for it if the version offers it.
3. `twenty_setup_window` removed (false): sign-up closes, `SERVER_URL` is the public address again.
4. `twenty_public_access = true`. From here Twenty's own sign-in is the gate; staff join only by an
   invitation from the admin.
5. Cloudflare in front of `crm.academorix.com` and, since Twenty has no customer-facing part, Cloudflare
   Access on the whole host (`@academorix.com`, `@figentra.com`). The generated `*.run.app` address stays
   reachable and bypasses Cloudflare until the domain step closes it (the same window as GlitchTip,
   `docs/runbooks/gcp-glitchtip.md` section 2); Twenty's own sign-in covers that window.

## 3. Settings (CTO ruling 4)

| Setting | Value | Why |
| --- | --- | --- |
| `IS_CONFIG_VARIABLES_IN_DB_ENABLED` | `false` | Terraform is the only place settings change: the admin panel shows them but cannot set a paid key, telemetry or an AI provider |
| `IS_MULTIWORKSPACE_ENABLED` | `false` | one workspace |
| `IS_SIGN_UP_DISABLED` | `true` (`false` only in the setup window) | sign-up closed |
| `IS_WORKSPACE_CREATION_LIMITED_TO_SERVER_ADMINS` | `true` | nobody else can make a workspace |
| `LOGIC_FUNCTION_TYPE` | `LOCAL` (`twenty_logic_function_type`) | see below |
| `CODE_INTERPRETER_TYPE` | `DISABLED` | the AI data-analysis sandbox; no AI provider is configured |
| `TELEMETRY_ENABLED` | `false` | no usage data to Twenty |
| `STORAGE_TYPE` | `local` | the bucket is mounted where local storage lives (section 4) |
| `EMAIL_DRIVER` and `EMAIL_SMTP_*` | `smtp`, `smtp.resend.com:587` (STARTTLS), user `resend` | Resend only; the key is the shared `ops-resend-smtp-key`; sender `Academorix CRM <crm@academorix.com>` |

Not set on purpose: `ENTERPRISE_KEY`, any AI provider key (`OPENAI_API_KEY` and the rest), Google or
Microsoft sign-in and mailbox or calendar sync (each would be a new outside processor; each needs a CTO yes
and a privacy review first), `SENTRY_DSN`.

**`LOGIC_FUNCTION_TYPE`.** The 17 Nov demo (Twenty on the demo box, made-up data; ACA-2122) found workflow
code steps off: outside development Twenty defaults to `DISABLED`, a server setting and not a paid feature.
Our tax pack's functions need them, so the ops root sets `LOCAL`. `LAMBDA` is refused by a validation (an
AWS account would be a new outside processor).

Risk, for the CTO's eye: Twenty documents the `LOCAL` driver as running code "directly on the host in a
Node.js process with no sandboxing". A code step runs on the worker (or the server, when tested from the
editor) with that container's environment: `APP_SECRET`, `ENCRYPTION_KEY`, the SMTP key and the database
through the proxy. So whoever can write a workflow can read those. Guards: sign-up closed, staff by
invitation only, the CRM holds sales data and no children's data, and the project is the ops project with no
access to production. If that is not enough, set `twenty_logic_function_type = "DISABLED"` and use Twenty's
built-in webhooks for the tax pack instead (the other option the demo findings name).

## 4. Files

Twenty's S3 driver would need a storage key (an HMAC key under Google Cloud's S3 interoperability). Instead
the private bucket is mounted with Cloud Storage FUSE at `/app/packages/twenty-server/.local-storage`
(Twenty's default `STORAGE_LOCAL_PATH`) on the server and the worker, using the runtime account's own
identity, with `uid=1000,gid=1000` because the image runs as uid 1000. No key exists.

## 5. Check on staging before production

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
again. Files: restore object versions in `<project>-twenty-storage`. Practise it on staging first.

**Rotation.** Each value is read as `latest` when an instance starts, so a rotation is a new value in
Infisical (synced to Secret Manager) and then a new revision of the server and the worker.
- `APP_SECRET` (`twenty-app-secret`): everyone signs in again.
- `ENCRYPTION_KEY`: stored credentials are encrypted with it. Set the old value as
  `FALLBACK_ENCRYPTION_KEY` (a new secret name in this module, in the same pull request), the new value in
  `twenty-encryption-key`, apply; once Twenty has re-encrypted, remove the fallback in a second pull request.
- The Resend key: rotate `ops-resend-smtp-key` (shared with Chatwoot), then new revisions of both apps.

**Upgrade.** Change Twenty's tag and digest in `infra/gcp-ops/images.json` (the same pin as the AWS stack,
`infra/platform/src/constructs/images.ts`) in a pull request; the mirror copies it; the apply rolls a new
server revision, which runs the migrations and `upgrade` once (one instance), and the worker after it. Read
Twenty's upgrade notes first: some versions must be passed through one at a time. Take an on-demand
Cloud SQL backup before a production upgrade.
