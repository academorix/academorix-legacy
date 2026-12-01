output "glitchtip_url" {
  description = "GlitchTip's *.run.app address, closed to the internet (LB-only ingress): people and SDKs use https://errors.figentra.com through the load balancer (apps/academorix/help/src/internal/runbooks/gcp-glitchtip.md); null until GlitchTip serves."
  value       = module.glitchtip.uri
}

output "chatwoot_url" {
  description = "Chatwoot's *.run.app address, closed to the internet (LB-only ingress): agents use https://desk.figentra.com through the load balancer (apps/academorix/help/src/internal/runbooks/gcp-chatwoot.md); null until Chatwoot serves."
  value       = module.chatwoot.uri
}

output "twenty_url" {
  description = "Twenty's *.run.app address, closed to the internet (LB-only ingress): staff use https://crm.figentra.com through the load balancer (apps/academorix/help/src/internal/runbooks/gcp-twenty.md); null until Twenty serves."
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

output "load_balancer_ip" {
  description = "The load balancer's address: the target of the proxied A records errors / desk / crm in the FIGENTRA Cloudflare account (apps/academorix/help/src/internal/runbooks/figentra-ops-cloudflare-access.md section 5); null until an app serves."
  value       = one(google_compute_global_address.lb[*].address)
}

output "certificate_dns_records" {
  description = "Per host, the DNS-only CNAME that lets Google issue and renew its managed certificate (FIGENTRA Cloudflare account, never proxied)."
  value = {
    for app, a in google_certificate_manager_dns_authorization.host : local.lb_hosts[app] => {
      name = a.dns_resource_record[0].name
      type = a.dns_resource_record[0].type
      data = a.dns_resource_record[0].data
    }
  }
}

output "run_ingress" {
  description = "The Cloud Run ingress of every ops service (LB only: *.run.app closed)."
  value       = var.run_ingress
}
