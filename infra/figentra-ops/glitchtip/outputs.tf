output "uri" {
  description = "The Cloud Run address, or null while GlitchTip does not serve."
  value       = one(module.service[*].uri)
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
