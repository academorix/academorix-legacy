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

output "runtime" {
  description = "What the server and worker services are built from (no secret values: names and addresses only)."
  value = {
    image        = var.image
    database_url = module.base.database_url
    redis_url    = var.redis_url
    bucket       = module.base.bucket
    cloud_sql    = var.cloud_sql
    vpc_egress   = var.vpc_egress
  }
}
