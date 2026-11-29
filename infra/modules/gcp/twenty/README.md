# gcp/twenty

Terraform module (was infra/figentra-ops/twenty (single use, moved for one rule)).

## Inputs

- `project`
- `region`
- `environment`
- `serve`
- `public_url`
- `public_access`
- `setup_window`
- `logic_function_type`
- `image`
- `service_account_email`
- `cloud_sql`
- `vpc_egress`
- `redis_url`
- `redis_ca_pem`
- `smtp_secret_id`
- `ingress`

## Outputs

- `uri`
- `worker_pool`
- `database`
- `database_user`
- `bucket`
- `secrets`

Rules: every resource keeps its name (a rename creates a new resource and loses data); plan and apply run through CI, never by hand; see `infra/README.md`.
