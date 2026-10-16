# Figentra file contract:
# Purpose: the S3 backend of the academorix development root — partial; bucket, region and KMS key come from
#          `-backend-config` at init (terraform/bootstrap outputs), never from this file.
# Scope: terraform/stacks/academorix/development
# Owner: release-operations
# Secrets: forbidden

terraform {
  # ADR-0009 §6 as amended by ADR-0015 Decisions 6 and 8: the academorix account's own bucket, key
  # `<env>/terraform.tfstate`, S3-native locking and no DynamoDB table. `bucket`, `region` and `kms_key_id` are
  # the partial backend configuration scripts/ci-render.sh renders from terraform/bootstrap's outputs (a backend
  # block cannot interpolate a variable, HUM-O17), passed as `init -backend-config=<file>`. The key is this
  # environment's own KMS key (TF-15 point 8), so only this environment's roles can read its state.
  backend "s3" {
    key          = "development/terraform.tfstate"
    encrypt      = true
    use_lockfile = true
  }
}
