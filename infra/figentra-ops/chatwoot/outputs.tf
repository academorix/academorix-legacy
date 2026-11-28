output "uri" {
  description = "The web service's Cloud Run address, or null while Chatwoot does not serve."
  value       = one(module.web[*].uri)
}

output "worker_pool" {
  description = "The Sidekiq worker pool, or null while Chatwoot does not serve."
  value       = one(module.worker[*].name)
}

output "retention_job" {
  description = "The daily retention job, or null while Chatwoot does not serve."
  value       = one(google_cloud_run_v2_job.retention[*].name)
}

output "database" {
  value = module.base.database
}

output "database_user" {
  value = module.base.database_user
}

output "bucket" {
  value = module.base.bucket
}

output "secrets" {
  value = module.base.secrets
}
