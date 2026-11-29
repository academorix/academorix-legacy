# figentra/ops

Stack (was infra/figentra-ops). Environments: `envs/<env>.tfvars` and `envs/<env>.tfbackend`.

## Inputs

- `environment`
- `project`
- `region`
- `serve`
- `glitchtip_public_url`
- `public_ingestion`
- `chatwoot_public_url`
- `chatwoot_public_access`
- `chatwoot_behind_cloudflare_access`
- `chatwoot_retention_days`
- `twenty_public_url`
- `twenty_public_access`
- `twenty_behind_cloudflare_access`
- `twenty_setup_window`
- `twenty_logic_function_type`
- `db_tier`
- `db_high_availability`
- `redis_tier`
- `db_ownership_done`
- `redis_transit_encryption_mode`
- `cloud_sql_proxy_cpu`
- `cloud_sql_proxy_memory`
- `redis_memory_gb`
- `event_life_days`
- `run_ingress`
- `load_balancer_enabled`
- `cloudflare_ip_ranges`

## Outputs

- `glitchtip_url`
- `chatwoot_url`
- `twenty_url`
- `database_instance`
- `database_users`
- `redis_host`
- `buckets`
- `secret_names`
- `load_balancer_ip`
- `certificate_dns_records`
- `run_ingress`

Rules: every resource keeps its name (a rename creates a new resource and loses data); plan and apply run through CI, never by hand; see `infra/README.md`.
