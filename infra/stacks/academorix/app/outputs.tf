output "scan_url" {
  description = "The scan service URL for GCP_SCANNER_BY_ENV_NAME (services/platform/files/scan-gcp.ts)."
  value       = module.scan.url
}
