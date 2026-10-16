# `stacks/academorix/development` — the academorix development root

One of three roots for academorix (ADR-0015 Decision 5: one root per environment — the directory is the
selection). Everything it does is in [`stacks/_product`](https://github.com/figentra/enterprise-ci-cd/blob/9d4f8f095ceb6d528ce8b06c83cd1593a15ff547/terraform/stacks/_product/README.md) in the platform repo (pinned in `main.tf`); this root only adds the
backend, the providers and the environment name.

- **State:** `development/terraform.tfstate` in the academorix account's state bucket (region from `TERRAFORM_PRODUCTS`, default `me-central-1`), encrypted with this environment's own KMS key, S3-native lock; only this environment's plan and apply roles can open it (TF-15 point 8).
- **Plans with:** `academorix-dev-terraform-plan` (pull requests, the weekly drift job). **Applies with:**
  `academorix-dev-terraform-apply`, from a job bound to the `development` GitHub environment.
- **Reads:** `../export.json`, written by `figentra export --terraform academorix`.
- **Credentials:** none in a file. Cloudflare, Sentry and Better Stack tokens come from Infisical `/ci` at job
  start; Infisical itself by OIDC; AWS by the assumed role. See `.github/workflows/terraform.yml`.

## Inputs

| Name                              | Sensitive | Description                                              |
| --------------------------------- | --------- | -------------------------------------------------------- |
| `region`                          | no        | AWS region (HUM-O17); default `me-central-1`, set by CI. |
| `export_file`                     | no        | Path to the export artifact; CI passes `../export.json`. |
| `config`                          | no        | Product facts, typed in the platform's `stacks/_product/variables.tf`.   |
| `infisical_terraform_identity_id` | no        | The Terraform job's Infisical identity id.               |
| `betteruptime_api_token`          | **yes**   | From `TF_VAR_` only.                                     |

## Outputs

| Name             | Description                                     |
| ---------------- | ----------------------------------------------- |
| `ci_identity_id` | This environment's Infisical CI identity.       |
| `deferred`       | Export inputs skipped on purpose, with reasons. |
