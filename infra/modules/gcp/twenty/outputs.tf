output "uri" {
  description = "The server's Cloud Run address, or null while Twenty does not serve."
  value       = one(module.server[*].uri)
}

output "worker_pool" {
  description = "The worker pool, or null while Twenty does not serve."
  value       = one(module.worker[*].name)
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
