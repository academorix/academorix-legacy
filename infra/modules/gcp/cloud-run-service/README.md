# gcp/cloud-run-service

Terraform module (was infra/gcp-modules/cloud-run-service).

## Inputs

- `project`
- `region`
- `name`
- `image`
- `service_account_email`
- `invoker_members`
- `public_invoker`
- `secret_env`
- `vpc_egress`
- `cloud_sql_proxy`
- `gcs_volumes`
- `command`
- `args`
- `ingress`
- `env`
- `cpu`
- `memory`
- `cpu_idle`
- `min_instances`
- `max_instances`
- `concurrency`
- `timeout_seconds`
- `port`
- `health_path`
- `startup_failure_threshold`
- `deletion_protection`
- `labels`

## Outputs

- `uri`
- `name`

Rules: every resource keeps its name (a rename creates a new resource and loses data); plan and apply run through CI, never by hand; see `infra/README.md`.
