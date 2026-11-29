output "url" {
  description = "Goes into GCP_SCANNER_BY_ENV_NAME (services/platform/files/src/modules/files/services/scan-gcp.ts) in a one-line follow-up."
  value       = module.service.uri
}
