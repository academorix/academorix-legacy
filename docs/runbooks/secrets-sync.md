# Secrets: Infisical first, then one sync

Infisical (eu.infisical.com) is the only place a secret value is typed: project **academorix-legacy** holds
every secret in the manifest, except the box 1 deploy identity's own secrets, which live in their own project,
**academorix-box-deploy** (see "Box 1" below).
Nobody sets a value by hand in Encore, Cloudflare, AWS, Expo, GitHub or on the box. Names only on this
page; no value is ever written in the repo, a log or a message.

`tools/scripts/secrets/manifest.yaml` says where each secret goes: its Infisical folder, and every
destination per environment (Encore `staging-gcp` / `production-gcp`, each Cloudflare Worker, AWS Secrets
Manager, Expo EAS, GitHub repository and environment secrets, the box, CI's run-time reads).

## Change or add a value

1. **Infisical.** Open the environment (`dev`, `staging` or `prod`) and the folder the manifest names
   (`/services/backend` for the API, `/apps/web` for the landing Worker, `/apps/mobile` for EAS, `/ci` for
   CI and the licence tokens, `/infra` for AWS). Add or edit the key. Save.
2. **Dry run.** From any checkout of the repo:

   ```bash
   bash tools/scripts/secrets/sync.sh prod                       # everything for prod
   bash tools/scripts/secrets/sync.sh prod --only HEROUI_AUTH_TOKEN
   bash tools/scripts/secrets/sync.sh staging --target worker     # encore | worker | aws | eas | github
   ```

   Nothing is written. Each line reads:

   | Word | Meaning |
   | --- | --- |
   | `would set` | the destination lacks it, is older than Infisical, or shows no time (Encore, Workers, EAS), so a match cannot be proved |
   | `unchanged` | the destination was updated after Infisical's value (GitHub, AWS show a time) |
   | `missing in Infisical` | the key is not in that folder: fix Infisical first |
   | `infisical error` | the folder could not be read; the header shows Infisical's own message |
   | `optional, unset` | allowed to be empty; the destination is left as it is |
   | `read at run time` | CI or box 1's deploy tool reads it from Infisical itself; nothing to copy |

3. **Apply.** The same command with `--apply`. For staging and prod it asks you to type the environment's
   name (`SECRETS_SYNC_CONFIRM=<env>` answers it, which makes the run unattended: set it only yourself). Works with
   macOS's own bash 3.2. It runs the per-target scripts in `tools/scripts/secrets/` (and `infra/platform/scripts/sync-secrets.sh`):
   each reads the value into memory and hands it to the target's CLI on stdin (eas-cli has no stdin, so
   the value is an argument to the local `eas` process for the moment it runs). An optional row that is not in
   Infisical (or is empty there) is left as it is and does not fail the run; any other name that could not be
   read, is empty, is too short or could not be written makes the run end with exit 1 after the rest are written.

   ```bash
   bash tools/scripts/secrets/sync.sh prod --apply
   ```

4. **Check.** With `--strict`, exit 0 means every destination was asked and has every name:

   ```bash
   node tools/scripts/secrets/doctor.mjs prod --strict
   ```

   `MISSING`, `STALE` (Infisical changed after the copy), `MISSING-IN-INFISICAL` and `ERROR` are gaps
   (exit 1). `NOT-CHECKED` means the target's CLI could not be asked (shown with the reason; sign in and run
   again); without `--strict` it does not fail the run, so exit 0 alone does not prove a target was asked. `UNMANAGED` lists names at a Worker or a GitHub scope that no manifest row puts
   there: delete them there, or add a row (a stray GitHub environment copy of a repository secret wins
   over the repository one).

5. **Deploy** as usual. Encore and Worker secrets reach running code at the next deploy; EAS values at the
   next build.

**A new `secret("…")` in the API:** run `node tools/scripts/secrets/manifest.mjs --write` and commit the
manifest (the Encore rows are generated). Add other destinations by hand. `manifest.test.mjs` and the
`secrets-doctor` workflow fail while any `secret("…")`, Worker secret binding, workflow `secrets.X` or
`sync-secrets.sh` entry has no row.

## What you need signed in

| Target | Command used (names only) | Sign in |
| --- | --- | --- |
| Infisical | REST with `viewSecretValue=false`, or `infisical secrets` | `infisical login` (EU), or `INFISICAL_TOKEN` |
| Encore | `encore secret list` / `encore secret set` | `encore auth login`; `services/encore.app` linked |
| Workers | `wrangler secret list` / `wrangler secret put` | `CLOUDFLARE_API_TOKEN` or `wrangler login` |
| AWS | `aws secretsmanager describe-secret` / `put-secret-value` | a profile with `academorix/*` rights |
| EAS | `eas env:list` / `eas env:set` | `eas login` (project academorix) |
| GitHub | `gh secret list` / `gh secret set` | `gh auth login`, admin on `academorix/academorix-legacy` |

Every Infisical call names the project with `--projectId` (a worktree or a release copy has no
`.infisical.yaml`): set `INFISICAL_PROJECT_ID`, or run inside a checkout whose main checkout holds the file.
That id is academorix-legacy's; box 1's deploy identity has its own project and its own id (see "Box 1" below).

## Every day in CI

`.github/workflows/secrets-doctor.yml`: on pull requests it runs `manifest.mjs --check`; daily it runs the
doctor for **staging**: every row's Infisical presence plus the staging Workers. It logs in to Infisical with
GitHub OIDC (`vars.INFISICAL_IDENTITY_ID`); that identity needs read on `/services/backend`, `/apps/web`,
`/apps/mobile` and `/ci` in staging. The box deploy secrets (`/box/deploy`) are not in academorix-legacy any more:
they live in academorix-box-deploy, where the CI identity may at most see names (no read of values: values are not
even sent, `viewSecretValue=false`), and only if that is granted there (owner step 5 of "Box 1" below). Encore, EAS,
GitHub and AWS need credentials the job does not hold; they are covered by your own doctor run. The job runs on the
default branch only and with `--strict` (an expired Cloudflare token fails it). If the `staging` GitHub Environment
has required reviewers, each daily run waits for one:
allow this workflow, or give it an environment of its own with the same two Cloudflare secrets.

**Your settings for the CI identity (recommended before you wire it):** the job uses the shared OIDC identity
(`vars.INFISICAL_IDENTITY_ID`, also used by the vault action and desktop-release.yml). Any workflow on any branch
that declares `environment: staging` and `id-token: write` gets the same subject, so (1) set the `staging`
GitHub Environment's deployment branches to the default branch only, and (2) better, give this job its own
Infisical identity, names only (no read of values), bound to subject `environment:staging` and this
workflow's `job_workflow_ref`, and put its id in a variable of its own.

## Not covered yet

- EAS **file** variables (`GOOGLE_SERVICES_JSON`, `GOOGLE_SERVICE_INFO_PLIST`) and plaintext `EXPO_PUBLIC_*`
  build values: configuration, not secrets; still set in EAS.
- Workers of `dev`, `staging-aws` and `preview`, and Encore `staging-aws` / `prod-aws`: add rows when those
  environments carry secrets.
- Box 1's frontends deploy tool (`tools/box/academorix-deploy-frontends`, in git since ACA-2864; see
  `docs/runbooks/box-frontends-deploy.md`): no settings files any more. It reads `CLOUDFLARE_API_TOKEN`, the optional
  `CLOUDFLARE_ACCOUNT_ID`, `CF_ACCESS_AUD` and public build keys, and `SEED_KEY` / `SEED_API_URL` (staging `seed`)
  from Infisical `<env>:/box/deploy` at run time, with the same box deploy identity as the backend tool (below).
  Its `runtime` rows in `manifest.yaml` are not added yet (they would make the daily doctor report the names
  missing until the owner adds them; box-frontends-deploy.md lists the owner steps).

## Box 1: the deploy tool reads its Encore login from Infisical at run time

CTO ruling (Idris, 25 Nov 2026): yes, and production gets its own Encore login, separate from staging. Built on
branch `chore/secrets-sync-e2e-2026-11-25`; **installed only after the 25 Nov production release.**

**Its own Infisical project (CTO, 29 Nov 2026).** The box deploy identity does not use academorix-legacy. Its
secrets live in a project of their own, **academorix-box-deploy**, which holds only the folder `/box/deploy`, in
the `staging` and `prod` environments, with three secrets: `ENCORE_CLIENT_ID`, `ENCORE_CLIENT_SECRET` and
`DEPLOY_GUARD_TOKEN`. Why: the free plan has no custom roles, so the only way to let the box read these secrets
inside academorix-legacy is a built-in role such as Viewer, and that would expose prod. A separate project that
holds nothing else makes the built-in read role enough.

- `tools/box/academorix-deploy`: box 1's tool (in git since 25 Nov, byte for byte as installed, then this change).
  A rollout to `staging-gcp` reads the login from Infisical `staging:/box/deploy`, a rollout to `production-gcp`
  from `prod:/box/deploy`, both in academorix-box-deploy. It logs `LOGIN infisical <env>:/box/deploy` (names
  only). For one release a staging rollout without the identity falls back to the old
  `/etc/academorix-deploy/encore-staging.env` (logged `LOGIN old-key-file`); production never does and refuses
  instead.
- `tools/box/encore-login`: logs in with the box's own Infisical identity, reads `ENCORE_CLIENT_ID` and
  `ENCORE_CLIENT_SECRET` from `<env>:/box/deploy` in academorix-box-deploy, and runs the rollout with only those
  two in its environment (`tools/box/encore-login.test.mjs`, fake values). It never reads `DEPLOY_GUARD_TOKEN`:
  that third secret sits in the same folder for the deploy guard (ACA-2851), not for the Encore login.

### Owner steps (you create every login and type every value; no agent does)

1. **Encore** (app `academorix-xt52` → Settings → OAuth clients): create two clients, `academorix-box-deploy-staging`
   and `academorix-box-deploy-production`. If Encore lets a client be limited to environments, limit each to its
   own (`staging-gcp` / `production-gcp`).
2. **Infisical** (project academorix-box-deploy, not academorix-legacy): create folder `/box/deploy` in environment
   `staging` and in `prod`. In each, add `ENCORE_CLIENT_ID`, `ENCORE_CLIENT_SECRET` and `DEPLOY_GUARD_TOKEN`: the
   staging Encore client in `staging`, the production Encore client in `prod`.
3. **Infisical** → Access control → Machine identities: create `academorix-box-deploy` (Universal Auth) and add it
   to the project academorix-box-deploy only, with read on `/box/deploy` in `staging` and `prod`. Its read access
   is granted in academorix-box-deploy and nowhere else: it gets no access to academorix-legacy. Create one client
   secret for it.
4. **Box 1** (your sudo): create `/etc/academorix-deploy/infisical.env`, owner `academorix-deploy`, mode 0400, with
   `sudoedit` (never on a command line), holding `INFISICAL_UNIVERSAL_AUTH_CLIENT_ID`,
   `INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET` (step 3) and `INFISICAL_PROJECT_ID` (`<academorix-box-deploy project id>`,
   the id of that project, not academorix-legacy's).
5. Optional, for the daily CI check: let the CI identity (`vars.INFISICAL_IDENTITY_ID`) see names only (no read
   of values) on `staging:/box/deploy`, granted in academorix-box-deploy.

### Install, after the production release (build lane, with your word)

```bash
sudo cp /usr/local/bin/academorix-deploy /usr/local/lib/academorix-deploy/academorix-deploy.before-infisical
sudo install -m 0755 tools/box/encore-login /usr/local/lib/academorix-deploy/encore-login
sudo install -m 0755 tools/box/academorix-deploy /usr/local/bin/academorix-deploy
sudo -u academorix-deploy /usr/local/bin/academorix-deploy staging <main sha> --dry-run   # "login: infisical staging:/box/deploy"
# The login and the rollout run with PATH=/usr/local/bin:/usr/bin:/bin; the dry run stops before that, so check the
# three tools are there (three paths printed; a missing one would fail the rollout closed):
sudo -u academorix-deploy /usr/bin/env PATH=/usr/local/bin:/usr/bin:/bin sh -c 'command -v infisical curl jq'
```

Then the next real staging rollout must log `LOGIN infisical staging:/box/deploy` and end `rc=0`, and the next
production rollout `LOGIN infisical prod:/box/deploy`. `node tools/scripts/secrets/doctor.mjs prod` shows the three
`/box/deploy` names present (`read at run time`): `ENCORE_CLIENT_ID`, `ENCORE_CLIENT_SECRET` and
`DEPLOY_GUARD_TOKEN`. The manifest today has rows for the Encore pair only; the row for `DEPLOY_GUARD_TOKEN`, and
the move of these `/box/deploy` rows to academorix-box-deploy, come with the deploy guard (ACA-2851).

**After one good staging and one good production rollout:** delete `/etc/academorix-deploy/encore-staging.env`,
remove the one-release fallback from the tool (the `old-key-file` branch), and revoke the old client in Encore
only if no GitHub environment still uses it (it may be the one in `staging:/ci`). To roll back, put
`academorix-deploy.before-infisical` back.
