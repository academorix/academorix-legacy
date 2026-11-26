# Runway standard: the design (17 Nov 2026, lane `deploy-units`)

**DESIGN ONLY.** Input: `.claude/worktrees/RUNWAY-STANDARD.md` (the owner's goal, which replaces the earlier "step 6" proposal), the first
build of this lane (`docs/plans/deploy-units-2026-11-16.md` and the report beside it), and my conflict answers of 17 Nov (components in the
`infra-platform` file; region per component or stack). Nothing in this document changes a workflow, a deploy script or an existing
`runway.yaml`. No CI was started. The owner decides what is built (section 12).

## 0. One page for the owner

**What you asked for.** One root file for what the whole project needs; one file per unit for what that unit needs; one tool that CI calls
(`plan`, `check`, `build`, `deploy`); drivers for Encore, Wrangler, EAS and CDK, so Pulumi or Terraform can come later without touching a unit
file; thin workflows; names of secrets only, values in Infisical; staging and production only in the KS AWS account, builds and tests in the
Academorix or Figentra account.

**The design in six sentences.**

1. **Root `runway.yaml`** holds the policy as data: the accounts and which environment may use which, the regions and the data rules, the
   Infisical project and folders, the shared things (Chatwoot, Twenty, GlitchTip, status page, upload scanning) with their images pinned by
   tag and digest, and the bought services (Sanity, Cloudflare Stream and the like) that have no folder of their own.
2. **Unit `runway.yaml` (version 2)** says WHAT: kind, environments and how each looks, what it needs and who provides it, which CI stages it
   wants, secret names, health, owner. The commands, scripts and workflow names of version 1 move into a temporary `legacy:` block that the
   check keeps comparing with the real workflows until each unit is switched.
3. **The tool** is one package (`tools/runway`) that validates, plans (changed units, plus the units that depend on them, derived from the
   workspace instead of hand-written glob lists), checks, and runs drivers. A driver starts as an adapter around today's script or workflow
   step, so the first switch changes nothing on the wire.
4. **Workflows become thin**: `plan`, `check`, `verify` per unit, `deploy`. The unit names, path filters and deploy commands leave the
   workflows. The merge gates keep their names (`verify`, `encore tests`).
5. **The account rule is a check, not a habit.** Staging and production units must name the KS account; dev, preview, demo and CI must not.
   Today it already holds for the CDK apps (pinned to KS) and for Encore `staging-aws` / `prod-aws`; it does NOT hold for Encore Cloud's
   own `staging` and `prod` (the legacy path) or for the CI cache stack, which sits in KS.
6. **Order:** schema and root file first (files only), then the tool in report-only mode, then a shadow period, then each driver in
   dry-run to prove it produces the same commands as today, then one switch per pull request (frontends first, backend last), then
   retirement of `figentra.yaml`, the per-app scripts and the path lists. Every step leaves the real deploys as they are or reversible by
   reverting one pull request.

**Decision points for you** (each with my recommendation; full text in section 12):

| #   | Decision                                                         | Recommendation                                                                         |
| --- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 1   | Name of the tool and file; own reduced Runway or Stackra's later | keep `runway.yaml`; our own reduced tool; adopt Stackra's only as a later migration    |
| 2   | Which AWS accounts exist, and their aliases                      | `ks` (staging, production), `figentra` (build, test, demo); is there a third `academorix`? |
| 3   | When do Encore Cloud's `staging` and `prod` end                  | when `STAGING_ENCORE_ENV` / `PROD_ENCORE_ENV` are set; warning now, error after        |
| 4   | Does the KS rule also cover Cloudflare, Expo, Sanity             | no: AWS only now; one Cloudflare account for all environments stays a declared fact    |
| 5   | The CI cache stack (and registry) in KS                          | registry stays (deploy side); CI cache is a declared exception, moved later            |
| 6   | Coarse kinds (as in your note) instead of the nine of version 1  | yes, with a `runtime` field for vite / opennext / static                               |
| 7   | Desktop (Tauri) and Sanity: own drivers now?                     | no: `external` (a named workflow) until after the four main drivers                    |
| 8   | The tool lives in `tools/runway`; root file needs a layout entry | yes; two lines in `package.json` `stackra.layout.allow`                                |
| 9   | Image pins: root file or `images.ts`                             | check compares them first; `images.ts` reads the root file later                       |
| 10  | When the switches (not the files) may land                       | files, tool and shadow mode now; the switches after the Oryx launch                    |
| 11  | A Worker's data class (it proxies personal data, stores none)    | `none`, region `edge`, with a note; confirm you accept it                              |

I stop here and wait for your answers.

## 1. What changes and what does not

| Today (version 1, 13 files)                                               | After                                                                                         |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Describes each unit and what its workflows do                             | Describes what the unit needs; the tool decides how                                           |
| `build.command`, `checks`, `deploy.script`, `deploy.workflows`, `deploy.manual` | `ci.stages` (names); the rest moves to `legacy:` and then disappears with the old workflow |
| `paths.triggers` typed by hand (the full workspace closure)                | derived from workspace dependencies; the file keeps only `paths.extra` (deploy script, lockfile) |
| Policy (accounts, approval gate, environment to branch) lives in workflows | root file                                                                                      |
| Third-party tools are described nowhere; managed services nowhere          | components of the CDK unit; `managed:` in the root file                                        |
| Secret names listed per unit (86 for the backend, by hand)                 | Infisical path and sinks; Encore names derived from code (`secret("…")`)                       |
| `figentra.yaml` (read by nobody), per-app scripts, workflow path lists     | retired in section 11, step 6                                                                  |

Kept as they are: `approve-production.yml` (the single production gate, the owner's `/approve`), the gate check names, `changed-files.mjs`,
`encore-affected.mjs` (the Encore test selection and shard plan, wrapped by the Encore driver), the Infisical OIDC pattern, Encore's own
provisioning of the backend's database, cache and pub/sub (never duplicated in a unit file).

## 2. The root file (`runway.yaml` at the repository root, version 2)

A sketch, not final text. Values marked `<…>` are the owner's to supply (decision 2).

```yaml
version: 2
project: academorix

accounts: # alias -> where it is. Ids live ONLY here (today the KS id is written in ten files: the ADR, three
  ks: { provider: aws, id: <12 digits>, purpose: staging and production } # runbooks, both CDK configs, bootstrap.sh, a test and
  figentra: { provider: aws, id: <12 digits>, purpose: build, tests, demos } # infra-platform.yml's default)
  # academorix: { provider: aws, id: <…> }   # only if a third AWS account exists (decision 2)
  cloudflare: { provider: cloudflare, id-from: CLOUDFLARE_ACCOUNT_ID } # one account for every environment today
  expo: { provider: expo, owner: academorix }
  encore-cloud: { provider: encore, note: legacy staging/prod, ends with decision 3 }

environments: # the logical environments; a unit's environment inherits from here
  ci: { purpose: build and test, aws: [figentra], approval: none }
  dev: { branch: integrate/launch, aws: [figentra], approval: none }
  preview: { on: pull_request, aws: [figentra], approval: none }
  demo: { aws: [figentra], approval: none }
  staging: { branch: main, aws: [ks], approval: none }
  production: { branch: main, aws: [ks], approval: approve-production } # the gate workflow stays as it is

regions:
  default: me-central-1
  data: { personal: [me-central-1], special: [me-central-1], none: [any] }
  exceptions: # written, named, each with its reason; the check accepts only these
    - { id: ai-processing, regions: [<eu-north-1 for Bedrock>, <us for the Claude API>], data: personal, note: owner exception 2026-11-12 }
    - { id: status-page, regions: [eu-west-1], data: none, note: survives a UAE outage }
    - { id: budgets, regions: [us-east-1], data: none, note: AWS Budgets lives there }

infisical:
  domain: https://eu.infisical.com # the project lives on the EU instance
  project: { variable: INFISICAL_PROJECT_SLUG }
  environments: { dev: dev, preview: dev, staging: staging, production: prod }
  folders: { ci: /ci, web: /apps/web, infra: /infra } # names only; values are set by a human

drivers: # kind -> driver; swapping Pulumi for CDK later is a change of this block only
  encore-service-group: encore
  cloudflare-worker: wrangler
  expo-app: eas
  cdk-app: cdk
  container: cdk
  third-party-container: cdk
  external: none # sanity-studio, tauri-desktop: a named workflow until they get a driver (decision 7)

stages: # what a unit's `ci.stages` names mean: the package script each one runs
  lint: lint
  typecheck: typecheck
  test: test
  build: build
  format: format:check
  # e2e, preview, review-app, store-build: provided by the unit's driver

shared: # things every unit may lean on; declared once, with images pinned (the CDK unit builds them)
  chatwoot: { unit: infra-platform, component: chatwoot, host: support.academorix.com }
  twenty: { unit: infra-platform, component: twenty, host: crm.academorix.com }
  glitchtip: { unit: infra-platform, component: glitchtip, host: errors.academorix.com }
  status: { unit: infra-platform, component: status }
  upload-scan: { unit: infra-platform, component: upload-scan }

managed: # bought or hosted by someone else: no folder, nothing deployed, so no unit file
  sanity: { vendor: Sanity, region: <…>, data: none, secrets: [SANITY_AUTH_TOKEN], owner: landing, backup: vendor, cost: <…> }
  cloudflare-stream: { vendor: Cloudflare, data: special?, secrets: [CloudflareStream], owner: build-lane }
  # …Infisical, Stripe, GitHub, Expo: the same five facts each

approval: { gate: approve-production, variable: PRODUCTION_APPROVERS } # policy as data; the workflow stays
runner: { variable: CI_RUNNER, default: ubuntu-latest }
```

Notes on the root file:

- It is a new root entry: `package.json` `stackra.layout.allow` needs `"runway.yaml": "the deploy description of the whole project"` (decision 8).
- It carries no secret value. Account ids are not secrets (they are already in the repository); an `id-from` variable is allowed where the id is a repository variable.
- `managed:` answers "things bought": Sanity or an Esri account has no folder, so it is a fact of the project, not a unit. It still gets owner,
  region, data class, secret names, backup and a cost note, and the check refuses a managed service without them.

## 3. The unit file (version 2)

| Field                | Meaning                                                                                                                                        |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `version: 2`         |                                                                                                                                                |
| `unit`, `owner`      | as in version 1                                                                                                                                |
| `kind`               | coarse: `encore-service-group`, `cloudflare-worker`, `expo-app`, `cdk-app`, `container`, `third-party-container`, `external` (decision 6/7)     |
| `runtime`            | what the kind needs to know: `vite`, `opennext`, `static` (Workers); `docker-batch` (container); none for the others                            |
| `paths.own`          | folders that ARE the unit (as in version 1; R3 stays)                                                                                           |
| `paths.extra`        | files outside the workspace that must rebuild it (deploy config, lockfile when it installs from it); the dependency closure is derived         |
| `ci.stages`          | the stages it wants: `lint`, `typecheck`, `test`, `build`, `format`, `e2e`, `preview`, `review-app`, `store-build`; a stage the unit lists but the kind cannot do is a check error |
| `environments.<env>` | per environment: `region`, `data` (`personal` / `special` / `none`), `hosts`, `size` (driver-neutral words: small, standard), `approval`, `state` (`running` / `planned` / `legacy`), optional `account` (only to restate the root's alias; any other value is refused) |
| `needs[]`            | backing services: `{ kind: postgres / redis / object-storage / queue / pubsub, provided-by: encore / aws-managed / in-unit / root:<shared name> }`. A unit never declares what Encore provisions from code; the backend lists `provided-by: encore` for the record, nothing more |
| `uses[]`             | names from the root `shared:` and `managed:` blocks                                                                                             |
| `image`              | only for `third-party-container`: `{ name, tag, digest: sha256:…, upgrade: pr / manual / pinned }`                                              |
| `secrets`            | `{ folder: /ci, names: [...], sinks: { encore / worker / eas / aws-secretsmanager } }`: names only. Encore `secret("…")` names are derived from the code (the doctor script already does it); the unit lists only the extras |
| `variables[]`        | repository variable names the deploy reads (kept)                                                                                              |
| `health`             | `{ path, expect }` and, new, a `verify` stage the driver runs after a deploy                                                                    |
| `backup`             | `{ what, every, restore-tested }` required when any environment's `data` is not `none`                                                          |
| `cost`               | a one-line note, free text                                                                                                                     |
| `components`         | only in a unit that deploys several things in one app (`infra-platform`): see section 5                                                         |
| `legacy`             | version 1's `build`, `checks`, `deploy` block, kept verbatim while the real workflow still does the work; deleted when the unit is switched      |
| `notes`              | as in version 1                                                                                                                                 |

Kinds, version 1 to 2: `cloudflare-worker-vite|opennext|static` become `cloudflare-worker` with `runtime`; `encore-app` becomes
`encore-service-group`; `expo-app` stays; `cdk-infra` becomes `cdk-app`; `docker-batch-worker` becomes `container` (runtime `docker-batch`);
`sanity-studio` and `tauri-desktop` become `external` (decision 7).

A sketch of the console in version 2 (no command, no workflow, no script):

```yaml
version: 2
unit: console
kind: cloudflare-worker
runtime: vite
owner: { lane: console-revamp }
paths: { own: [apps/console], extra: [pnpm-lock.yaml] }
ci: { stages: [lint, typecheck, test, format, build, preview] }
environments:
  dev: { region: edge, data: none, hosts: [academorix-console-dev.academorix.workers.dev], approval: none }
  staging: { region: edge, data: none, hosts: [staging.console.academorix.com], approval: none, state: legacy } # until the .online cutover
  staging-aws: { region: edge, data: none, hosts: [app.academorix.online, auth.academorix.online], approval: none }
  production: { region: edge, data: none, hosts: [app.academorix.com, auth.academorix.com], approval: approve-production }
uses: [glitchtip]
secrets: { folder: /ci, names: [CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, VITE_GOOGLE_CLIENT_ID], sinks: { worker: [EDGE_WORKER_SHARED_SECRET] } }
health: { path: /, expect: 200 }
legacy: { … version 1's build, checks and deploy block … }
```

## 4. Drivers

A driver is a module with one interface; the tool never contains a vendor command outside a driver.

| Method                | Does                                                                                                      |
| --------------------- | --------------------------------------------------------------------------------------------------------- |
| `validate(unit, root)` | driver-specific rules (for Wrangler: names against `wrangler.jsonc`; for CDK: stacks against the app)      |
| `plan(unit, env, change)` | what would run, as data                                                                                |
| `explain(unit, env)`  | the exact commands, as text (the equivalence proof of section 11, step 4)                                  |
| `build`, `deploy`     | do it                                                                                                      |
| `verify`              | health after a deploy (new for frontends: none exists today)                                               |
| `rollback`            | what the driver offers (Wrangler rollback, Encore redeploy-previous, CDK none)                             |

| Driver     | First version (an adapter: changes nothing)                                                                                             | Later (absorbs the script)                                              |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `wrangler` | calls `tools/scripts/deploy-frontends.sh <env> <target>`; target and env come from the unit and the root; `staging-aws` chosen from the variable | the script's env table, `vault()` injection, `ensure_worker`, `smoke:cf` become driver code; `rollback-frontends.sh` becomes `rollback` |
| `encore`   | wraps `ci/scripts/encore-affected.mjs` (test selection, shards) and the rollout API call with `wait-for-revision.sh` and `provider-smoke.mjs`; Encore Cloud vs `*-aws` from the root | unchanged: the API call is already the interface                         |
| `eas`      | calls `eas build` / `eas submit` as `release.yml` does; the EAS workflows stay the EAS side                                              | the e2e gate of EAS `production.yml` is one `ci.stages` entry             |
| `cdk`      | calls `infra/platform/scripts/deploy-stacks.sh` and `ci-context.sh`; the account comes from the root (`-c account=`)                    | `images.ts` and stack account defaults read the root; stacks listed by component |
| (later) `pulumi`, `terraform` | none                                                                                                                  | a new driver plus one line in the root `drivers:` block                   |

Not yet covered, and honest about it: `sanity deploy` (studio) and the Tauri desktop pipeline (signing, notarisation, R2 publish) are
specific enough that I would not write drivers for them first; they are `external` (the unit names the workflow that does it, the tool only
plans and checks). `pitch` and `oversight` are Wrangler units that nobody deploys today: giving them a driver is a decision, not a side effect.

## 5. The CDK unit and its components (`infra-platform`)

One file, one app, one workflow (`infra-platform.yml`). Each tool the app runs is a `components` entry with its own region, data class,
image, needs, backup and secrets, so the file can say what is true per stack:

```yaml
components:
  chatwoot:
    kind: third-party-container
    stack: AcademorixOpsApps-<stage>
    environments:
      staging: { region: me-central-1, data: personal, state: planned, account: ks }
      production: { region: me-central-1, data: personal, state: planned, account: ks }
    image: { name: chatwoot/chatwoot, tag: v4.19.1, digest: sha256:<as in images.ts>, upgrade: pr }
    needs: [{ kind: postgres, provided-by: root:ops-data }, { kind: redis, provided-by: root:ops-data }, { kind: object-storage, provided-by: aws-managed }]
    backup: { what: database + attachments, every: continuous (PITR) + daily AWS Backup, restore-tested: never }
    secrets: { folder: aws-secretsmanager, names: [chatwoot/db-password, chatwoot/secret-key-base] }
  status: { kind: third-party-container, stack: AcademorixStatus, environments: { production: { region: eu-west-1, data: none, account: ks } }, … }
  budgets: { kind: managed-service, stack: AcademorixBudgets, environments: { production: { region: us-east-1, data: none, account: ks } } }
```

Facts the design is built on (all read from `infra/platform`, ADR 0044):

- 13 stacks in three regions: me-central-1 (personal data), eu-west-1 (status page, no data), us-east-1 (budgets, no data). One region per
  environment would be wrong for this unit, which is why region and data class sit on the component.
- Chatwoot, Twenty and GlitchTip run on Fargate behind a Cloudflare tunnel, images pinned by tag and digest in `src/constructs/images.ts`
  (chatwoot v4.19.1, twenty v2.57.1, glitchtip 6.2.6, cloudflared 2026.10.7). They are written but not running in staging until the repository
  variable `OPS_APPS_STAGING` is `true` and the owner has set the Cloudflare Access flag: hence `state: planned`.
- `images.ts` is today the pin. To avoid two truths, the check first COMPARES tag and digest between the root/unit file and `images.ts`;
  later `images.ts` reads a file generated from the unit (decision 9).
- Component secrets live in AWS Secrets Manager (generated by CloudFormation, or filled by the owner). The owner's rule is kept: Infisical (`/infra`, environment `prod`)
  first, then a HUMAN runs `infra/platform/scripts/sync-secrets.sh`; that is sink `aws-secretsmanager`, and the tool never runs it for an agent.

## 6. The tool

`tools/runway` (a plain Node package, no build step, with a README that says why it exists, as the repository standard asks of a `tools/` entry; `tools/` has no README today), ESM, `yaml` already in the
root. The scripts of this lane move in: `ci/scripts/runway-lib.mjs`, `check-runway.mjs`, `deploy-plan.mjs` stay as one-line wrappers so
`deploy-plan.yml` keeps working during the move.

| Command                              | Does                                                                                                               |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `runway validate`                    | schema (root and units), unique keys, folders owned                                                                 |
| `runway check [--rules …]`           | the rules of section 9                                                                                              |
| `runway plan --base --head [--env]`  | changed units plus dependents (derived from workspace dependencies and `paths.extra`), per environment, as JSON/text/markdown |
| `runway explain <unit> --env <env>`  | the exact commands the driver would run (never runs them)                                                           |
| `runway secrets-check --env <env>`   | names declared against names present in Infisical (online) or in code (offline); values never read or printed        |
| `runway build / deploy <unit> --env` | run the driver; refuses production without the approval proof the workflow passes; refuses an account outside the rule |

Dependency derivation fixes the one gap I named in the report (the check did not verify that a unit's triggers cover its workspace
dependency closure): the closure is computed, not typed.

## 7. Thin workflows

Target shape (names are proposals): a reusable `runway.yml` and four jobs.

```yaml
# .github/workflows/runway.yml (sketch)
on: { pull_request: { branches: [main, "integrate/**"] }, push: { branches: [main, "integrate/**"] }, workflow_dispatch: { inputs: { env: …, unit: … } } }
jobs:
  plan:     # runway plan --format json -> outputs: units, matrix (unit x env x driver)
  check:    # runway check; runway secrets-check (names only; skipped with a notice without the vault)
  verify:   # matrix over plan.units: runway ci <unit> (the stages the unit lists); reports as "verify"
  deploy:   # matrix over plan.units for the branch's environment; production only via dispatch + approve-production.yml
```

- Merge gates keep their names: the check called `verify` and the check called `encore tests` stay (the Encore driver reports the same
  check and shards), because the review policy in `AGENTS.md` names them.
- `approve-production.yml` stays the single production gate; the thin workflow calls it exactly as today and passes the plan's unit list as `what`.
- Seven workflows today carry unit names, path lists or deploy commands: `backend.yml`, `frontends.yml`, `previews.yml`, `release.yml` (its
  changesets `version` job stays), `desktop-release.yml`, `video-worker.yml`, `infra-platform.yml`. Test-only workflows (`e2e`, `api-e2e`,
  `mobile-e2e`, `desktop-e2e`) become a `ci.stages` entry (`e2e`) of their unit.
- Concurrency groups, runner variable, environments and secrets by name are read from the root file, not repeated.

## 8. Secrets: Infisical, names only

- A unit lists names and the Infisical folder; the root names the project, the instance (EU) and the environment mapping (`staging` to
  `staging`, `production` to `prod`, `dev` and `preview` to `dev`).
- Sinks say where the driver copies a name at deploy time: `worker` (`sync-to-worker.sh`), `encore` (`sync-to-encore.sh`), `eas`
  (`sync-to-eas.sh`), `aws-secretsmanager` (`sync-secrets.sh`). Those scripts stay; the drivers call them.
- `runway secrets-check` has two modes. Offline: every name used in code (`secret("…")` for Encore through the existing doctor, Worker names in
  `wrangler.jsonc` comments) is listed by a unit, and no unit lists a name used nowhere (this would have caught `SANITY_AUTH_TOKEN` against
  `SANITY_DEPLOY_TOKEN`). Online: each listed name exists in the Infisical environment, via the machine identity in CI or `box-secrets -- runway
  secrets-check` on the box. It prints names and "present / missing", never a value, and skips with a notice when the vault is not wired,
  like every deploy step does today.
- R10 (no secret-looking value in a file) stays; it gets one exemption: a `sha256:` image digest is not a secret.

## 9. The account and region rules, and what they say about today

| Rule | Severity                  | Statement                                                                                                                       |
| ---- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| A1   | error                     | an AWS-hosted `staging` or `production` environment (of a unit or component) resolves to account `ks`                            |
| A2   | error                     | `ci`, `dev`, `preview`, `demo` never resolve to `ks`                                                                              |
| A3   | error                     | an account id occurs only in the root file; until the CDK apps and `infra-platform.yml` read it, the check compares their copies (ten files today) |
| A4   | error                     | a non-AWS environment names the account alias the root gives its provider                                                        |
| A5   | warning, then error       | an environment marked `legacy` (Encore Cloud `staging` / `prod`) has an end condition; error after it                              |
| D1   | error                     | a component or environment with `data: personal` or `special` has a region in the root's list for that class, or an `exceptions` id |
| D2   | error                     | `data` is not `none` implies `backup` is declared                                                                                 |
| D3   | error                     | every `needs` has a provider; `provided-by: encore` only for the backend; nothing the backend gets from Encore is declared twice  |
| D4   | error                     | a `third-party-container` has `tag` and `digest`; `upgrade` is set; the digest matches `images.ts` (until `images.ts` reads it)       |
| S1   | error                     | secrets: offline name check (section 8)                                                                                           |
| S2   | error where vault wired   | online presence check                                                                                                              |
| M1   | error                     | a `managed:` entry without owner, region, data class, secret names, backup, cost                                                   |

R1 to R12 of version 1 stay for the `legacy:` block and move to the driver's `validate` as each unit is switched.

What these rules say about the repository **today** (read from files; nothing was run against AWS):

- CDK apps: every stack of `infra/platform` and `infra/video-analysis` is pinned to the KS account, staging and production alike, so A1 holds. `AcademorixCiCache` (the Turborepo cache) and
  the ECR pull-through cache are in KS: the first is a build resource and breaks A2's spirit (decision 5).
- Backend: Encore `staging-aws` and `prod-aws` are provisioned by Encore in KS (ADR 0044). Encore Cloud's `staging` and `prod`, still the default until the variables are set, are not: A5.
- Cloudflare, Expo, R2, Sanity: not AWS. One Cloudflare account serves every environment today (A4 records it; decision 4).
- Personal data: the personal-data components are me-central-1; `AcademorixStatus` (eu-west-1) and `AcademorixBudgets` (us-east-1) hold none: D1 holds through `exceptions`.
  Where Encore Cloud's own `staging` / `prod` run is not confirmed by any file as the UAE (only the `*-aws` environments are stated to be me-central-1), so D1 reports the same finding as A5.
- I could not confirm which AWS account (if any) is "academorix" as opposed to "figentra" (decision 2).

## 10. Conflicts with what the lane already built (from my 17 Nov answers, resolved here)

| Earlier point                                              | Resolution                                                                                          |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `build`, `paths.triggers`, `deploy.by`, `paths.own` required | `build` and `deploy` become `legacy`; triggers derived; `own` stays required for units, absent for `managed:` |
| `deploy.by` enum lacks "none"                              | not needed: bought services are `managed:` entries, not units                                        |
| R10 flags a 64-character digest                            | exemption for `sha256:` (section 8)                                                                  |
| R3 for managed accounts without a folder                   | they have no unit; the root file holds them                                                          |
| Ops tools inside `infra/platform`                          | `components` in the one file (section 5)                                                             |
| One region per environment too coarse                      | region and data class per component or stack                                                         |

Cost of the change to the 13 files: mechanical (a script can move the version 1 blocks under `legacy:` and rename kinds); the check, the collector
and their 54 tests need updating, not rewriting.

## 11. Order of work: every step leaves the real deploys working

| Step | What                                                                                                    | Why deploys are unaffected                                                    | Gate                                    |
| ---- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------- |
| 1    | Schema version 2, root file, the 13 units migrated (`legacy:` keeps version 1), components, `managed:`   | files and schema only; `check-runway` reads both versions                       | the lane's `check` session              |
| 2    | `tools/runway` package: validate, plan (derived dependents), check (A, D, S1, M rules), secrets-check offline | report-only; wrappers keep today's paths                                       | `check` session                         |
| 3    | Shadow mode: `deploy-plan.yml` compares the tool's plan with what the real workflows did on each push, and runs the online secrets check | still report-only, `continue-on-error`                                          | the owner reads a week or N pushes of results |
| 4    | Drivers in dry-run: `runway explain` for every unit and environment; a test asserts the printed command equals the one the legacy workflow or script runs | nothing runs; proves equivalence before any switch                            | `check` session                         |
| 5a   | Switch frontends: thin `plan` + matrix over `deploy-frontends.sh` (script unchanged)                     | the script and the environments are the same; the change is which units run     | HIGH RISK: owner's word + `ready-to-merge` |
| 5b   | Switch previews; then video worker and infra (CDK); then mobile (EAS); then backend last (Encore)        | one workflow per pull request; the previous workflow stays in git to revert to  | each HIGH RISK                          |
| 6    | Retire `figentra.yaml`, per-app deploy scripts the drivers absorbed, workflow path lists, `legacy:` blocks | only after the unit ran clean for an agreed number of deploys including one rollback rehearsal | `repo-tidy`, owner's word               |

Rollback at every step: revert the pull request; the old workflow is deleted only in step 6. The manual path (`deploy-frontends.sh`, `deploy-backend.sh`,
`rollback-*.sh`) stays valid throughout because the first drivers call those scripts. Steps 1 to 4 and the shadow period are the part that can be
done before launch without touching a deploy; step 5 touches the launch path (decision 10).

## 12. Decision points (full)

1. **Name.** Keep the file `runway.yaml` and call the tool `runway`, as the owner's note does; our version is a reduced, separate one (our own
   schema, version 2). `build-box/STANDARDIZATION.md` lists Stackra's `runway.yaml` among files not to copy, so say once, in the tool README,
   that this is not Stackra's Runway. Adopting Stackra's later is a migration of the unit files, not of the workflows.
2. **Accounts.** Confirm the aliases and supply the ids for the root file: `ks` (staging, production), `figentra` (build, test, demo). Is
   there a separate Academorix AWS account (your note says "academorix or figentra")? If not, `academorix` is dropped from the rule.
3. **Encore Cloud `staging` and `prod`.** They break the KS rule. Warning now; error from the date or condition you give (for example the day
   `STAGING_ENCORE_ENV=staging-aws` and `PROD_ENCORE_ENV=prod-aws` are set).
4. **Reach of the KS rule.** I read it as AWS only. Cloudflare Workers, Expo, Sanity and R2 have no KS equivalent; today one Cloudflare account serves
   every environment. Say if staging and production Workers should move to their own Cloudflare account later.
5. **CI cache stack and registry in KS.** `AcademorixCiCache` is a build resource in the staging/production account. Declare it an exception now (recommended) or move it to the Figentra account in a separate piece of work.
6. **Coarse kinds** with a `runtime` field (your note) instead of nine: yes, mapping in section 3.
7. **Desktop and Sanity** as `external` first. Your note names four drivers; those two do not fit them without writing two more.
8. **Where it lives.** `tools/runway` and a root `runway.yaml`; the second needs the `stackra.layout.allow` entry.
9. **Image pins.** The check compares tag and digest with `infra/platform/src/constructs/images.ts` first; making `images.ts` read the file is a later, separate change.
10. **Timing.** Steps 1 to 4 and shadow mode now (no deploy touched). The switches in step 5 after the Oryx launch, unless you say otherwise: the launch freeze lets launch-path bugs through but not new machinery.
11. **Workers and data class.** A Worker stores nothing but proxies personal data; I would give it `data: none`, `region: edge`, with a note. Confirm you accept that wording for the residency rule.

## 13. Risks

- **Two truths during the migration** (the `legacy:` block against the real workflow, `images.ts` against the file). Mitigated by checks that fail on disagreement, and by deleting each duplicate when its unit is switched.
- **A unit silently not redeploying** if the derived dependency graph misses an edge (a non-workspace file a build reads). `paths.extra` covers it, and shadow mode compares against what the real workflow did on every push before the first switch.
- **The thin workflow hides a check name** the review policy depends on. The gate names are listed in section 7 and tested in step 4.
- **Account ids in files**: not secrets, but ten copies today; A3 makes the root file the only one.
- **Scope**: this is a large piece of work. Steps 1 to 4 are about the size of the first build again; each switch in step 5 is small but high risk.
