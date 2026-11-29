# gcp/chatwoot

Terraform module (was infra/figentra-ops/chatwoot: CANCELLED product, deployed resources may exist: moved as is, never deleted here).

## Inputs

- `project`
- `region`
- `environment`
- `serve`
- `public_url`
- `public_access`
- `retention_days`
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
- `retention_job`
- `database`
- `database_user`
- `bucket`
- `secrets`

Rules: every resource keeps its name (a rename creates a new resource and loses data); plan and apply run through CI, never by hand; see `infra/README.md`.
