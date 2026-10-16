# Figentra file contract:
# Purpose: every input this root takes. Two are credentials-adjacent and are marked: their values
#          arrive only as TF_VAR_ in CI, never in a file.
# Scope: terraform/stacks/academorix/production
# Owner: release-operations
# Secrets: forbidden — `betteruptime_api_token` is a secret's NAME; its value comes from Infisical at job start.

variable "region" {
  description = "The AWS region this root provisions in (HUM-O17). terraform.yml sets it as TF_VAR_region from the product's TERRAFORM_PRODUCTS entry; the default is me-central-1."
  type        = string
  default     = "me-central-1"

  validation {
    condition     = can(regex("^[a-z]{2}(-[a-z]+)+-[0-9]$", var.region))
    error_message = "region must be an AWS region name, e.g. me-central-1. Which regions are allowed is policy.yaml `residency.allowed_regions` (checked by `figentra validate`) and the allowed-regions SCP (bootstrap/_org)."
  }
}

variable "export_file" {
  # No default: tflint evaluates a default through file(), and the artifact is absent until the first export.
  description = "Path to the export artifact: `../export.json` in CI (written by figentra export --terraform), the fixture in plan-fixture.sh."
  type        = string
}

variable "config" {
  description = "The product's non-secret facts for this environment; typed in the platform's stacks/_product/variables.tf. CI passes it as TF_VAR_config from a GitHub environment variable."
  type        = any
}

variable "infisical_terraform_identity_id" {
  description = "The Infisical identity the Terraform job logs in as (an id, not a credential)."
  type        = string
}

variable "betteruptime_api_token" {
  description = "Better Stack API token. Never set in a file: terraform.yml exports it as TF_VAR_betteruptime_api_token inside `infisical run`."
  type        = string
  sensitive   = true
}

variable "store" {
  description = <<-EOT
    The store facts the store modules in main.tf adopt (MA-7). null — the default — plans no store resource
    at all, which keeps this root plannable before the Apple/Google/Expo bootstrap is done. CI passes it as
    TF_VAR_store from a GitHub environment variable. No field is a credential:
    - google_play_developer_id: the 19-digit Play developer account id.
    - play_release_member: the release service account's email, as invited in Play Console.
    - play_release_managers: emails of human release managers who already exist in Play Console (account-wide
      members, adopted by googleplay/user; personal data, so never in a committed file). Empty by default.
    - testflight_testers: internal tester emails (personal data, so never in a committed file).
    - apple_capability_ids: capability type => Apple's capability id, for the import blocks in imports.tf.
    - expo_public_variables: PUBLIC EAS variables, name => { value, environments }.
  EOT
  type = object({
    google_play_developer_id = string
    play_release_member      = string
    play_release_managers    = optional(set(string), [])
    testflight_testers       = optional(set(string), [])
    apple_capability_ids     = optional(map(string), {})
    expo_public_variables = optional(map(object({
      value        = string
      environments = set(string)
    })), {})
  })
  default = null
}
