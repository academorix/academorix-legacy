# Figentra file contract:
# Purpose: the Terraform floor and the providers this root configures — the same pins as
#          the platform's stacks/_product/versions.tf, which is what the modules need.
# Scope: terraform/stacks/academorix/development
# Owner: release-operations
# Secrets: forbidden

terraform {
  required_version = ">= 1.10.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "= 6.68.0"
    }
    betteruptime = {
      source  = "BetterStackHQ/better-uptime"
      version = "= 0.22.4"
    }
    # cloudflare is patch-only (`~> 5.27.0`, ADR-0009 §1 as amended by HUM-O11); see the platform's terraform/README.md "The exact-pin rule".
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.27.0"
    }
    infisical = {
      source  = "Infisical/infisical"
      version = "= 0.20.3"
    }
    sentry = {
      source  = "jianyuan/sentry"
      version = "= 0.15.8"
    }
  }
}
