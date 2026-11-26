output "uri" {
  value = google_cloud_run_v2_service.glitchtip.uri
}

output "database_instance" {
  value = google_sql_database_instance.glitchtip.name
}
