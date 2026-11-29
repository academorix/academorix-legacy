# gcp/glitchtip

Terraform module (was infra/figentra-ops/glitchtip (single use, moved for one rule)).

## Inputs

- `project`
- `region`
- `environment`
- `serve`
- `public_url`
- `image`
- `service_account_email`
- `public_ingestion`
- `event_life_days`
- `cloud_sql`
- `vpc_egress`
- `ingress`

## Outputs

- `uri`
- `database`
- `database_user`
- `bucket`
- `secrets`

Rules: every resource keeps its name (a rename creates a new resource and loses data); plan and apply run through CI, never by hand; see `infra/README.md`.
