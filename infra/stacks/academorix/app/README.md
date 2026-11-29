# academorix/app

Stack (was infra/gcp-app). Environments: `envs/<env>.tfvars` and `envs/<env>.tfbackend`.

## Inputs

- `environment`
- `project`
- `region`
- `care_files_bucket`
- `encore_service_account`
- `scan_image`
- `scan_min_instances`
- `scan_max_instances`

## Outputs

- `scan_url`

Rules: every resource keeps its name (a rename creates a new resource and loses data); plan and apply run through CI, never by hand; see `infra/README.md`.
