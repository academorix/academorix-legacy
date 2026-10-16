# `stacks/academorix/production` — the academorix production root

One of three roots for academorix (ADR-0015 Decision 5: one root per environment — the directory is the
selection). Everything it does is in [`stacks/_product`](https://github.com/figentra/enterprise-ci-cd/blob/9d4f8f095ceb6d528ce8b06c83cd1593a15ff547/terraform/stacks/_product/README.md) in the platform repo (pinned in `main.tf`); this root only adds the
backend, the providers and the environment name — plus, in this root only, the store records (below).

- **State:** `production/terraform.tfstate` in the academorix account's state bucket (region from `TERRAFORM_PRODUCTS`, default `me-central-1`), encrypted with this environment's own KMS key, S3-native lock; only this environment's plan and apply roles can open it (TF-15 point 8).
- **Plans with:** `academorix-prod-terraform-plan` (pull requests, the weekly drift job). **Applies with:**
  `academorix-prod-terraform-apply`, from a job bound to the `production` GitHub environment.
- **Reads:** `../export.json`, written by `figentra export --terraform academorix`.
- **Credentials:** none in a file. Cloudflare, Sentry and Better Stack tokens come from Infisical `/ci` at job
  start; Infisical itself by OIDC; AWS by the assumed role. See `.github/workflows/terraform.yml`. The store providers read
  `APPLE_APP_STORE_CONNECT_API_KEY` / `_ISSUER_ID` / `_PRIVATE_KEY`, `EXPO_TOKEN` and
  `GOOGLE_APPLICATION_CREDENTIALS` (a workload-identity config file) from the environment, never from HCL, so
  no vendor token reaches state or a saved plan (constitution S8).

## Store records (MA-7, ADR-0008)

Store records are product-wide, so — like ECR — only this root holds them. `main.tf` calls the adopt-only
modules `apple/bundle-id`, `apple/beta-group`, `googleplay/app-iam`, `googleplay/user` (one per human
release manager listed in `store.play_release_managers`, none by default), `expo/app`, `expo/update-channel`
(`production`, `staging`) and `expo/app-variable`; `imports.tf` adopts what already exists (the App ID, the
EAS project, the `production` channel and branch, and each capability whose id `var.store` carries). Every
resource but a TestFlight tester has `prevent_destroy`. With `store = null` (the default) nothing store-related
is planned and no store credential is needed. A `check "store_matches_manifest"` warns when the mobile
member's `infra-apple`, `infra-google-play` or `infra-expo` block (exported for production only) names a
different bundle id, package, EAS slug or channel than this root. Bootstrap order and the ids to collect:
[`docs/runbooks/store-bootstrap.md`](../../../../docs/runbooks/store-bootstrap.md).

## Inputs

| Name                              | Sensitive | Description                                              |
| --------------------------------- | --------- | -------------------------------------------------------- |
| `region`                          | no        | AWS region (HUM-O17); default `me-central-1`, set by CI. |
| `export_file`                     | no        | Path to the export artifact; CI passes `../export.json`. |
| `config`                          | no        | Product facts, typed in the platform's `stacks/_product/variables.tf`.   |
| `infisical_terraform_identity_id` | no        | The Terraform job's Infisical identity id.               |
| `betteruptime_api_token`          | **yes**   | From `TF_VAR_` only.                                     |
| `store`                           | no        | Store facts (MA-7); `null` plans no store resource.      |

## Outputs

| Name             | Description                                     |
| ---------------- | ----------------------------------------------- |
| `ci_identity_id` | This environment's Infisical CI identity.       |
| `deferred`       | Export inputs skipped on purpose, with reasons. |
