output "glitchtip_url" {
  description = "The Cloud Run address (the custom domain points here: docs/runbooks/gcp-glitchtip.md section 5); null until GlitchTip serves."
  value       = module.glitchtip.uri
}

output "chatwoot_url" {
  description = "Chatwoot's web service address (desk.figentra.com reaches it through the load balancer: docs/runbooks/gcp-chatwoot.md); null until Chatwoot serves."
  value       = module.chatwoot.uri
}

output "twenty_url" {
  description = "Twenty's server address (crm.figentra.com reaches it through the load balancer: docs/runbooks/gcp-twenty.md); null until Twenty serves."
  value       = module.twenty.uri
}

output "database_instance" {
  description = "The shared Cloud SQL instance."
  value       = google_sql_database_instance.ops.name
}

output "database_users" {
  description = "One IAM database user per app (no passwords)."
  value = {
    glitchtip = module.glitchtip.database_user
    chatwoot  = module.chatwoot.database_user
    twenty    = module.twenty.database_user
  }
}

output "redis_host" {
  description = "The shared Memorystore (private address; Chatwoot index 1, Twenty index 2); null while neither Chatwoot nor Twenty serves (cost lever 2: no Redis then)."
  value       = one(google_redis_instance.ops[*].host)
}

output "buckets" {
  value = {
    glitchtip = module.glitchtip.bucket
    chatwoot  = module.chatwoot.bucket
    twenty    = module.twenty.bucket
  }
}

output "secret_names" {
  description = "Every Secret Manager secret this root creates, by name: the owner sets each value in Infisical (synced here). Terraform never writes a value."
  value = sort(concat(
    values(module.glitchtip.secrets),
    values(module.chatwoot.secrets),
    values(module.twenty.secrets),
    [google_secret_manager_secret.smtp.secret_id],
  ))
}
