# Figentra file contract:
# Purpose: what this root publishes: the shared body's outputs, re-exported.
# Scope: terraform/stacks/academorix/development
# Owner: release-operations
# Secrets: forbidden

output "ci_identity_id" {
  description = "The Infisical identity this environment's CI logs in as."
  value       = module.product.ci_identity_id
}

output "deferred" {
  description = "Export inputs this root saw and deliberately did not apply, each with its reason."
  value       = module.product.deferred
}

output "cloudfront_distribution_arns" {
  description = "This environment's CloudFront distribution ARNs: pass them to `bootstrap` as `cloudfront_distribution_arns[dev]` (TF-22)."
  value       = module.product.cloudfront_distribution_arns
}
