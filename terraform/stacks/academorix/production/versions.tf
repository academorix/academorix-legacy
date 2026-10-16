# Figentra file contract:
# Purpose: the Terraform floor and the providers this root configures — the same pins as
#          the platform's stacks/_product/versions.tf, which is what the modules need, plus the three store providers only
#          this production root configures (the store modules in main.tf, MA-7).
# Scope: terraform/stacks/academorix/production
# Owner: release-operations
# Secrets: forbidden

terraform {
  required_version = ">= 1.10.0"

  required_providers {
    # MA-7 store providers, used by this root alone (store records are product-wide). Pins from
    # the platform's terraform/modules/README.md's pin table; adopt-only community providers (ADR-0008, ADR-0009 §3).
    apple = {
      source  = "AhmedOsman00/apple"
      version = "= 0.4.1"
    }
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
    expo = {
      source  = "elevenode/expo"
      version = "= 1.1.10"
    }
    googleplay = {
      source  = "Oliver-Binns/googleplay"
      version = "= 0.6.3"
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
