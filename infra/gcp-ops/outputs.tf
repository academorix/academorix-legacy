output "glitchtip_url" {
  description = "The Cloud Run address (the custom domain points here: runbook section 5)."
  value       = module.glitchtip.uri
}

output "glitchtip_database_instance" {
  value = module.glitchtip.database_instance
}
