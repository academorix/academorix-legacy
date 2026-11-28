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
