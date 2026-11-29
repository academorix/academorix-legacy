# gcp/app-base

Terraform module (was infra/figentra-ops/app-base (used by twenty, glitchtip, chatwoot)).

## Inputs

- `project`
- `region`
- `environment`
- `app`
- `service_account_email`
- `sql_instance`
- `bucket_suffix`
- `object_life_days`
- `noncurrent_days`
- `secret_ids`
- `shared_secret_ids`

## Outputs

- `database`
- `database_user`
- `database_url`
- `bucket`
- `secrets`
- `readers_ready`

Rules: every resource keeps its name (a rename creates a new resource and loses data); plan and apply run through CI, never by hand; see `infra/README.md`.
