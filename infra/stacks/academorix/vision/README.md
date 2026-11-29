# academorix/vision

Stack (was infra/gcp-vision). Environments: `envs/<env>.tfvars` and `envs/<env>.tfbackend`.

## Inputs

- `environment`
- `project`
- `region`
- `encore_service_account`
- `assessment_signed`
- `enable_video_store`
- `enable_eval_bucket`
- `enable_registry`
- `enable_models_bucket`
- `enable_worker_job`
- `gpu_transfer_assessed`
- `enable_gpu_registry`
- `enable_gpu_job`
- `enable_gpu_us_fallback`
- `upload_origins`
- `raw_retention_days`
- `derived_retention_days`
- `eval_retention_days`
- `kms_rotation_days`
- `kms_protection_level`
- `worker_image`
- `callback_url`
- `weights_key`
- `weights_sha256`
- `detector_weights`
- `task_timeout_hours`
- `max_retries`
- `cpu_scratch_gib`
- `gpu_region`
- `gpu_fallback_region`
- `gpu_worker_image`
- `gpu_task_timeout_hours`
- `gpu_scratch_gib`

## Outputs

- `video_bucket`
- `eval_bucket`
- `models_bucket`
- `worker_repository`
- `worker_job`
- `gpu_repository`
- `gpu_jobs`
- `callback_secret_name`
- `weights`

Rules: every resource keeps its name (a rename creates a new resource and loses data); plan and apply run through CI, never by hand; see `infra/README.md`.
