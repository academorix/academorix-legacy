output "video_bucket" {
  description = "The match video bucket (empty while enable_video_store is off)."
  value       = var.enable_video_store ? google_storage_bucket.video[0].name : ""
}

output "eval_bucket" {
  description = "The evaluation bucket (empty while enable_eval_bucket is off)."
  value       = var.enable_eval_bucket ? google_storage_bucket.eval[0].name : ""
}

output "models_bucket" {
  description = "The detector weights bucket (empty while enable_models_bucket is off)."
  value       = var.enable_models_bucket ? google_storage_bucket.models[0].name : ""
}

output "worker_repository" {
  description = "Where the worker image is pushed (empty while enable_registry is off)."
  value       = var.enable_registry ? "${var.region}-docker.pkg.dev/${var.project}/${google_artifact_registry_repository.worker[0].repository_id}" : ""
}

output "worker_job" {
  description = "The Cloud Run job's full name, for the runner's configuration (empty while enable_worker_job is off)."
  value       = var.enable_worker_job ? google_cloud_run_v2_job.worker[0].id : ""
}

output "gpu_repository" {
  description = "Where the GPU worker image is pushed (empty while enable_gpu_registry is off)."
  value       = var.enable_gpu_registry ? "${var.gpu_region}-docker.pkg.dev/${var.project}/${google_artifact_registry_repository.gpu[0].repository_id}" : ""
}

output "gpu_jobs" {
  description = "The GPU jobs' full names by runner (eu, and us only while enable_gpu_us_fallback is on), for the runner's configuration."
  value       = { for k, j in google_cloud_run_v2_job.gpu : k => j.id }
}

output "callback_secret_name" {
  description = "The NAME of the Encore secret that signs the worker's callbacks. The owner sets its value per environment (encore secret set); it is never in this repository, a tfvars file, the state or a job."
  value       = local.callback_secret_name
}

output "weights" {
  description = "The detector weights the jobs are configured with: the register key, the object in the Doha models bucket and its SHA-256, which the worker checks before it reads any video."
  value = {
    register_key = var.detector_weights
    object       = var.weights_key == "" ? "" : "gs://${local.names.models}/${var.weights_key}"
    sha256       = var.weights_sha256
  }
}
