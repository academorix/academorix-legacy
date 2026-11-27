output "database" {
  value = google_sql_database.this.name
}

output "database_user" {
  description = "The PostgreSQL user name (the service account email without .gserviceaccount.com)."
  value       = google_sql_user.this.name
}

output "database_url" {
  description = "Through the Auth Proxy sidecar on 127.0.0.1:5432; no password (the proxy signs in with the service account). sslmode=disable is the local hop only: the proxy to Cloud SQL leg is TLS."
  value       = "postgres://${urlencode(google_sql_user.this.name)}@127.0.0.1:5432/${google_sql_database.this.name}?sslmode=disable"
}

output "bucket" {
  value = google_storage_bucket.this.name
}

output "secrets" {
  description = "Secret id by name; the values are set in Infisical by the owner."
  value       = { for k, s in google_secret_manager_secret.this : k => s.secret_id }
}

output "readers_ready" {
  description = "Depend on this before a service reads the bucket or the secrets."
  value = concat(
    [for m in google_secret_manager_secret_iam_member.runtime : m.id],
    [google_storage_bucket_iam_member.runtime.id, google_sql_user.this.id],
  )
}
