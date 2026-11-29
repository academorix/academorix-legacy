output "uri" {
  description = "The service URL (also the ID-token audience for callers)."
  value       = google_cloud_run_v2_service.this.uri
}

output "name" {
  value = google_cloud_run_v2_service.this.name
}
