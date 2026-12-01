output "scan_url" {
  description = "The scan service URL for GCP_SCANNER_BY_ENV_NAME (services/platform/files/src/modules/files/services/scan-gcp.service.ts)."
  value       = module.scan.url
}
