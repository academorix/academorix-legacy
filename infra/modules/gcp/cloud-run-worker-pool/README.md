# gcp/cloud-run-worker-pool

Terraform module (was infra/gcp-modules/cloud-run-worker-pool).

## Inputs

- `project`
- `region`
- `name`
- `image`
- `service_account_email`
- `instance_count`
- `command`
- `args`
- `env`
- `secret_env`
- `cpu`
- `memory`
- `vpc_egress`
- `cloud_sql_proxy`
- `gcs_volumes`
- `deletion_protection`
- `labels`

## Outputs

- `name`
- `id`

Rules: every resource keeps its name (a rename creates a new resource and loses data); plan and apply run through CI, never by hand; see `infra/README.md`.
