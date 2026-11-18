# Runway standard: what is implemented now, and the contract between the parts (17 Nov 2026)

Lane `deploy-units`. Owner, 17 Nov: implement everything that changes **no real deploy**; take my recommendation for each open point (recorded
in section 6 and in the hand-over as "defaulted, owner may override"); the switches (design section 11, step 5) wait until after the Oryx launch;
tests, e2e and CI are the last step, run once by the `check` lane.

Design: `docs/plans/runway-standard-design-2026-11-17.md`. First build: `docs/plans/deploy-units-2026-11-16.md`.

## 1. What this change adds (and what it does not touch)

Adds: the root `runway.yaml`; schema version 2 for units (`ci/schemas/runway.v2.schema.json`) and the root schema (`ci/schemas/runway.root.schema.json`);
all 13 unit files migrated to version 2 (version 1 facts kept in `legacy:`); `components` in the `infra-platform` file; the new rules (account,
region and data class, needs, image pins, managed services, derived triggers); `tools/runway` (entry point `runway`, `shadow`, `secrets-check`);
the collector understanding version 2. Does not touch: any existing workflow (`backend.yml`, `frontends.yml`, ...), any deploy script, any
`figentra.yaml`, anything under `services/` except `services/runway.yaml`. `deploy-plan.yml` (this lane's own report-only workflow) may gain steps.

## 2. File ownership while building (no two workers edit one file)

| Worker | Files                                                                                                                                       |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| A      | `apps/console`, `web`, `docs`, `operator`, `sites`, `mobile`, `pitch`, `studio`, `oversight` runway.yaml, `apps/console/src-tauri/runway.yaml` |
| B      | `services/runway.yaml`, `workers/video-analysis/runway.yaml`                                                                                 |
| C      | `infra/platform/runway.yaml`                                                                                                                 |
| D      | `tools/runway/src/derive.mjs`, `ci/scripts/deploy-plan.mjs` and its test, `ci/scripts/runway-derive.test.mjs`                                |
| E      | `tools/runway/src/rules.mjs`, `ci/scripts/check-runway.mjs` and its test, `ci/scripts/runway-rules.test.mjs`                                 |
| F1     | `tools/runway/src/shadow.mjs`, `ci/scripts/runway-shadow.test.mjs`, `.github/workflows/deploy-plan.yml`                                      |
| F2     | `tools/runway/src/secrets.mjs`, `ci/scripts/runway-secrets.test.mjs`                                                                         |
| G      | reconcile: may edit any of the above, after the others are done                                                                              |
| Lead   | `ci/scripts/runway-lib.mjs`, schemas, root `runway.yaml`, `tools/runway/bin`, `tools/runway/README.md`, `package.json` (one layout entry), this file |

## 3. The version 2 unit file, migrated from version 1

- `version: 2`; `kind` coarse: `cloudflare-worker-vite|opennext|static` -> `cloudflare-worker` + `runtime`; `encore-app` -> `encore-service-group`;
  `expo-app` stays; `cdk-infra` -> `cdk-app`; `docker-batch-worker` -> `container` + `runtime: docker-batch`; `sanity-studio` -> `external` + `runtime: sanity`;
  `tauri-desktop` -> `external` + `runtime: tauri`. (`third-party-container` is a component kind, not a unit kind.)
- Version 1's `build`, `checks`, `deploy` move verbatim into `legacy.build`, `legacy.checks`, `legacy.deploy`; its `paths.triggers` into `legacy.triggers`.
  `paths.own` stays. `paths.extra` keeps only the triggers that are NOT `<own folder>/**` and NOT a workspace package folder (lockfile, deploy
  script, workflow files, ci scripts, `apps/studio/schemaTypes/**`).
- `ci.stages` from what exists today: `typecheck`, `lint`, `test`, `format` where the package has the script; `build`; `preview` where `previews.yml` previews it
  (console, web, mobile; backend's preview is Encore's own and is not a stage); `e2e` where a workflow runs an e2e suite for it today (console `e2e.yml`, mobile
  `mobile-e2e.yml`, desktop `desktop-e2e.yml`, backend `api-e2e.yml` / `e2e.yml`); `store-build` for mobile.
- Every environment gets `region` and `data`, and an `account` wherever the provider is AWS (required there). Region: Cloudflare Workers `edge`, data `none`
  (decision 11); expo `none`; AWS stacks the stack's region. `state`: only `legacy` (Encore Cloud's `staging` / `production`, and the Workers' pre-cutover `staging` host map; `endsWhen` =
  the root file's `legacy.encore-cloud.endsWhen`) or `planned`. Staging holds test data only (`none`); production of the backend is `special`.
- Backend: `staging` and `production` are the Encore Cloud environments (`account: encore-cloud`, `state: legacy`, region left out because no file states it, data `none` / `special`);
  `staging-aws` and `production-aws` are the KS ones (`account: ks`, `region: me-central-1`, data `none` / `special`). `dev` and `preview`: Encore Cloud environments,
  `account: encore-cloud`. `needs`: postgres, redis, pubsub and object-storage, all `provided-by: encore`. `secrets.derived: [encore]` replaces the 86 hand-listed Encore names;
  `secrets.runtime` keeps only names that are not Encore `secret()`s. `backup`: what the Encore-managed database keeps (read ADR 0044 and `docs/runbooks`, never invent).
- Facts come from `docs/plans/deploy-units-2026-11-16.md`, the version 1 files themselves, and the files they point at. Anything unknown is left out with a `notes` line, never guessed.

### Components of `infra-platform` (worker C)

Names: `chatwoot`, `twenty`, `glitchtip`, `cloudflared` (kind `third-party-container`; `image` with name, tag and the full digest copied from
`infra/platform/src/constructs/images.ts`), `status` (Gatus: third-party-container, region eu-west-1, `exception: status-page`), `ops-data` (platform-stack: VPC, PostgreSQL,
Valkey, attachment buckets, secrets, AWS Backup; `data: personal`, region me-central-1, `backup` filled from the stack), `upload-scan`, `security`, `registry`, `ci-cache`
(platform-stack; note: a build resource that sits in the KS account, a declared exception), `budgets` (us-east-1, `exception: budgets`), `bedrock-access`, `ci-roles` (the `AcademorixInfraCi` OIDC roles). Each has `stack`,
`environments` (`staging` and `production` where the stack exists per stage; account-wide stacks only `production`), `account: ks`, `region`, `data`,
`state: planned` for the ops apps while `OPS_APPS_STAGING` and the Access flag keep them off, `needs` (chatwoot needs postgres `component:ops-data`, redis `component:ops-data`, object-storage `aws-managed`),
`secrets` (names of AWS Secrets Manager entries from `secretNames` in `config.ts`, sink `aws-secretsmanager`), `cost` where `config.ts` gives a budget. The unit's own
`environments` (staging, production) carry `account: ks` and `region: me-central-1`; its data class is the highest of its components.

## 4. The rules (tools/runway/src/rules.mjs and check-runway.mjs)

Existing R1 to R12 keep their meaning for version 1 files and, through `normalizeUnit` (a version 1 view of a version 2 file built from `legacy` and the
derived/own paths), for version 2 files. New:

| Id  | Severity                              | Statement                                                                                                                                                                       |
| --- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R0  | error                                 | the root file parses and validates against `runway.root.schema.json`; a tree with version 2 units but no root file is an error                                                    |
| R1  | error                                 | every unit validates against the schema of its `version` (1 or 2); a version 1 file is a warning "migrate to version 2" once the root file exists                                 |
| A1  | error                                 | an AWS-provider environment whose logical name is `staging` or `production` has `account` in the root's `environments.<logical>.aws`                                              |
| A2  | error                                 | an AWS-provider `dev`, `preview`, `demo` (or ci) environment names an account in the root's list for it, and never one that is also allowed for staging or production              |
| A3  | warning (error when the id is wrong)  | an account alias used by a unit that is not defined in the root; an AWS alias with no id (`status: owner-to-confirm`) is one summary warning; two aliases with the same id is an error; an id (a 12-digit number that equals a root account id) written in a unit file is a warning "ids live in the root file"; the copies in `infra/platform/src/config.ts`, `infra/video-analysis/src/config.ts` and `.github/workflows/infra-platform.yml` are compared with the root's `ks` id (mismatch is an error) |
| A4  | error                                 | an environment's `account`, if given, is an alias of the provider the kind implies (encore-service-group `*-aws` -> aws, otherwise encore; cloudflare-worker -> cloudflare; expo-app -> expo; cdk-app and container -> aws; external by runtime: sanity -> sanity, tauri -> cloudflare) |
| A5  | warning (error after `errorAfter`)    | an environment with `account: encore-cloud` or `state: legacy` on an Encore unit: "legacy path, ends when ..." (one finding per environment)                                       |
| A6  | error                                 | an AWS environment has no `account`                                                                                                                                              |
| D1  | error (warning when the region is unknown) | `data: personal|special` => `region` is in the root's list for that class, or the environment/component/managed entry cites an `exception` whose `regions` contain it and whose `data` matches; `edge`/`none` are allowed only for `data: none`; an unknown region is a warning |
| D2  | error                                 | `data` is not `none` => `backup` is declared (on the unit, or on the component when the unit has components)                                                                      |
| D3  | error                                 | every `needs[].provided-by` resolves: `root:<name>` exists in `shared` or `managed`; `component:<name>` exists in the same unit; `encore` only in an `encore-service-group` unit; `uses[]` names exist in `shared` or `managed`; `shared` entries point at an existing unit and component |
| D4  | error                                 | an `image` has tag and a full digest (schema), and for the four ops images the tag and digest equal the ones in `infra/platform/src/constructs/images.ts` (skipped when that file is absent) |
| M1  | error                                 | a `managed:` entry has vendor, data and owner (schema) and, when `data` is not `none`, a `backup`; an unknown region on personal data is a warning                                |
| T1  | warning                               | version 2: the derived trigger set (own folders, workspace dependency closure, `paths.extra`) differs from `legacy.triggers`: names what each side has that the other lacks        |
| S0  | error                                 | R10 stays (no secret-looking value), with a new exemption: a `sha256:` + 64 hex image digest is not a secret                                                                      |

`runCheck({ root })` returns `{ errors, warnings, runwayFiles }` as today; `check-runway.mjs` gains `--rules <ids>` (comma list; `R1,R2,R3` is `runway validate`).

## 5. Shadow mode, the plan and secrets

- **Derive** (`tools/runway/src/derive.mjs`): `workspacePackages(root)` (name -> dir, workspace dependencies, from the `pnpm-workspace.yaml` globs and each `package.json`),
  `deriveTriggers(root, doc)` -> `{ globs, packages, extra }`: the unit's own folders, every workspace package its own package(s) depend on (transitively), plus `paths.extra`.
- **Plan** (`deploy-plan.mjs`): version 2 units use the derived globs; the output adds `driver` (root `drivers` map), `account`, `region`, `data`, and the stages as
  `pnpm --filter <package> <script>` lines. It still plans `staging` / `production` for a ref and notes the `-aws` variant. A planned AWS environment whose account breaks A1/A2
  is printed `refused: account <alias> is not allowed for <env>`. Version 1 behaviour and the 54 existing cases keep working.
- **Shadow** (`tools/runway/src/shadow.mjs`): for a change, the units the real workflows would start (each unit's `legacy.deploy.workflows`: `on.push.paths` and
  `on.pull_request.paths` matched like GitHub does, last matching pattern wins, `!` excludes; a fan-out group starts together) against the units the plan reaches.
  Per unit: `same`, `plan-narrower` (the real workflow starts it, the plan does not: lists the files the workflow matched that no derived trigger matched, the candidates for a
  missing dependency), `plan-wider`. Text, markdown and json; always exit 0. `deploy-plan.yml` runs it after the plan and puts it in the job summary.
- **Secrets** (`tools/runway/src/secrets.mjs`): offline by default: names are well formed and unique per folder; every `sinks.encore` name is declared by an Encore `secret("...")` in
  `services/`; `secrets.derived: [encore]` units list no Encore name by hand; every `secrets.ci` name appears in a workflow or script of the unit (R6). `--online --env <env>`:
  reads the names present in the Infisical environment through the API with `INFISICAL_TOKEN` (set by `box-secrets` or the machine identity), keeps names only in memory, prints
  `present / missing`, never a value, never the token, never a response body; without the token or the project slug variable it prints a notice and exits 0.

## 6. Open points taken at my recommendation (defaulted; the owner may override)

| #   | Point                                                  | Taken                                                                                                                                   |
| --- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Name of tool and file                                  | file `runway.yaml`, tool `runway`, our own reduced one                                                                                   |
| 2   | Accounts                                               | `ks` (id from `infra/platform`), `figentra` and `academorix` for build and test, both ids missing in the repository (flagged `owner-to-confirm`; the owner must also confirm `academorix` is not the same account as `ks`) |
| 3   | End of Encore Cloud `staging` / `prod`                 | a warning (A5) until the root file's `errorAfter` date is set by the owner                                                              |
| 4   | Reach of the KS rule                                   | AWS only; one Cloudflare account for every environment stays a declared fact                                                             |
| 5   | CI cache stack (and registry) in KS                    | declared exception in the component's notes; moving it is separate work                                                                 |
| 6   | Kinds                                                  | coarse kinds plus `runtime`                                                                                                             |
| 7   | Desktop and Sanity                                     | `external` with `runtime: tauri` / `sanity`; no driver yet                                                                              |
| 8   | Where it lives                                         | `tools/runway` and a root `runway.yaml` (one `stackra.layout.allow` entry added)                                                         |
| 9   | Image pins                                             | the check compares with `images.ts` (D4); `images.ts` reading the file is later                                                          |
| 10  | When the switches land                                 | after the Oryx launch; nothing here switches a deploy                                                                                   |
| 11  | A Worker's data class                                  | `none`, region `edge`                                                                                                                   |

Also taken: the physical move of the three first-build scripts into `tools/runway/src` is deferred (a mechanical follow-up once the final check has passed; moving files without
running their tests would risk the report-only workflow that calls them).

## 7. Status at the end of the implementation (17 Nov 2026)

Implemented, none of it changes a real deploy: root `runway.yaml`; schemas for version 2 units and the root; all 13 unit files in version 2 (`legacy:` keeps version 1's facts);
13 components in the `infra-platform` file; `tools/runway` (`runway validate | check | plan | shadow | secrets-check`); rules R0, A1 to A6, D1 to D4, M1, T1; derived triggers
(workspace dependency closure); shadow comparison with the real workflows' path filters; offline secret-name check and an online one (names only, untested against the real
Infisical API); `deploy-plan.yml` gained two report-only steps (shadow, secret names). **Tests were written and never run**: the `check` lane runs them once, at the end
(`pnpm ci:scripts:test` picks up `runway-derive`, `runway-rules`, `runway-shadow`, `runway-secrets` and the extended first-build tests).

`runway check` on the real tree: **0 errors, 12 warnings**, each real or deliberate:

| Warning                                           | Why it stays                                                                                                                              |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| A3 (root): `figentra` and `academorix` have no id | the ids are not in the repository; the owner supplies them and confirms `academorix` is not the same account as `ks`                        |
| M1: `managed.cloudflare-stream` states no region  | for the owner and the community privacy assessment                                                                                        |
| A5 x2, D1 (backend `staging`, `production`)        | the Encore Cloud legacy path: ends with the two repository variables; the region is not stated by any file; the owner may set `errorAfter`  |
| R11 x3                                            | real drift in `figentra.yaml` (`SENTRY_AUTH_TOKEN` on console and web; backend health `/identity/status`): left for `repo-tidy` / the owner |
| T1 x4 (web, sites, studio, desktop)                | the derived trigger set is wider than version 1's hand-written list because shadow mode found missing build inputs (added to `paths.extra`) |

Shadow mode, first findings (the reason it exists):

- Missing dependencies found and added: `tools/scripts/source-aliases.mjs` (web, sites), the Sanity schema imports (studio), the console bundle-budget scripts and the console package
  closure (desktop). The version 1 lists had none of them.
- Backend: `backend.yml`'s push filter also matches `ci/scripts/**`, `apps/**`, `docs/**`, `tools/**`, `tests/**` because Encore tests read data there; the plan's backend triggers do
  not, so shadow reports the backend as `plan-narrower` for those changes. **Decision before the backend switch**: add those globs to `services/runway.yaml` `paths.extra`, or keep
  `backend.yml`'s own filter for the test stage.
- `infra-platform` and `video-analysis` are `plan-wider` on a lockfile change (their workflows do not react to it): the safe direction.

Deferred, mechanical: moving the first-build scripts into `tools/runway/src` with wrappers; the driver dry-runs (design section 11, step 4) and the switches (step 5, after the Oryx launch).

## 8. Update, 18 Nov: the owner's answers (they replace the "owner-to-confirm" and "errorAfter unset" rows above)

- **Accounts:** two, not three. `ks` (393764321955) holds staging and production; `academorix` (591473336656, its AWS account alias is "academorix") holds development, builds, tests and demos, and Figentra is the same account, so the
  `figentra` alias is gone from the root file and every environment that names a build account names `academorix`. Warning A3 (ids missing) no longer fires.
- **`legacy.encore-cloud.errorAfter` = 2026-11-29**, before the go or no-go on Mon 30 Nov and the Oryx import (provisional for Thu 3 Dec). From that date rule A5 is an error for the backend's Encore Cloud `staging` and `production`, so
  the cut-over to `staging-aws` and `prod-aws` must be done by then. The real-tree tests use a fixed date (a test must not go red by the calendar) and pin that the cut-off is live on 1 Dec and not on 28 Nov.
- **Production stays behind the owner's GitHub Environment approval** (AGENTS.md rule 9). The earlier ask for "no required reviewers" is withdrawn; its consequence (an approval per deploy job of a production matrix) is in `runway-switches-ready-2026-11-17.md` for the owner to judge.
- Still open with the owner: the Cloudflare Stream region, `DEV_ENCORE_ENV`, and the seven hand-deploy gaps (`/work/state/train/deploy-units-gaps.md`).
