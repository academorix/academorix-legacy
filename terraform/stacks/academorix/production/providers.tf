# Figentra file contract:
# Purpose: every provider block of this root. No credential appears here: each provider reads its
#          token from the environment terraform.yml builds through Infisical OIDC, and AWS from the role the job
#          assumed (this environment's plan role or its apply role).
# Scope: terraform/stacks/academorix/production
# Owner: release-operations
# Secrets: forbidden

provider "aws" {
  region = var.region

  # TF-15 point 3: the four mandatory tags on every resource, from the provider so that none can forget them.
  # `env` is load-bearing twice over: terraform/modules/aws/env-guardrails conditions this environment's role on
  # it (it cannot touch another environment's resources), and the organization's SCP lets only `*-prod-*`
  # roles near `env = prod`.
  default_tags {
    tags = {
      product    = "academorix"
      env        = "prod"
      owner      = try(var.config.owner, "platform")
      managed-by = "terraform"
      stack      = "terraform/stacks/academorix/production"
    }
  }
}

# TF-22: CloudFront reads its ACM certificate from us-east-1 and nowhere else, whatever region this root runs in (the
# `region` variable, HUM-O17). The one region literal in `terraform/` is a constraint of that service, not a default; the
# organization's allowed-regions SCP exempts ACM in this region alone (bootstrap/_org, `cloudfront_certificate_region`).
# Same default_tags as the provider above: the fence denies creating a certificate without the `env` request tag.
provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"

  default_tags {
    tags = {
      product    = "academorix"
      env        = "prod"
      owner      = try(var.config.owner, "platform")
      managed-by = "terraform"
      stack      = "terraform/stacks/academorix/production"
    }
  }
}

# CLOUDFLARE_API_TOKEN, from the environment.
provider "cloudflare" {}

# SENTRY_AUTH_TOKEN, from the environment.
provider "sentry" {}

provider "betteruptime" {
  # Required by the provider schema, so it is a variable; its value only ever comes from TF_VAR_ in CI.
  api_token = var.betteruptime_api_token
}

# --- Store providers (MA-7; the store modules in main.tf). None takes a credential in HCL, so no vendor
# token can reach state or a saved plan (constitution S8): each reads it from the environment
# terraform.yml builds, and is only configured when a store resource is planned (var.store non-null).

# APPLE_APP_STORE_CONNECT_API_KEY, _ISSUER_ID and _PRIVATE_KEY: the App Manager Team key (ADR-0008 §1),
# from Infisical `/ci` inside `infisical run`.
provider "apple" {}

# EXPO_TOKEN: the Expo robot user's token, from Infisical `/ci`. The account name is public (app.json `owner`).
provider "expo" {
  account_name = "academorix"
}

# GOOGLE_APPLICATION_CREDENTIALS: the workload-identity credential-config file the job writes — a
# short-lived token, never a downloaded service-account key. `developer_id` is an account id, not a secret.
provider "googleplay" {
  developer_id = try(var.store.google_play_developer_id, null)
}

provider "infisical" {
  host = "https://eu.infisical.com"

  auth = {
    oidc = {
      # The Terraform job's own identity (an id, not a secret); the JWT is INFISICAL_AUTH_JWT from the job.
      identity_id = var.infisical_terraform_identity_id
    }
  }
}
