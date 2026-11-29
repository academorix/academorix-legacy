# gcp/upload-scan

Terraform module (was infra/gcp-app/scan).

## Inputs

- `project`
- `region`
- `environment`
- `care_files_bucket`
- `encore_service_account`
- `image`
- `min_instances`
- `max_instances`
- `cpu`
- `memory`
- `max_object_bytes`

## Outputs

- `url`

Rules: every resource keeps its name (a rename creates a new resource and loses data); plan and apply run through CI, never by hand; see `infra/README.md`.
