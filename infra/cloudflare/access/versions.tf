# infra/cloudflare/access: Cloudflare Access on every internal tool, as code (ACA-2952 wave f5; Linear document
# "Cloudflare-first: what runs on Cloudflare and what stays in Doha", 30 Nov 2026).
#
# Its own Terraform root, apart from infra/cloudflare (f1, Turnstile), so that each apply needs ONE token with ONE
# job: Account > Access: Apps and Policies > Edit, on one account (README.md, "Token scopes"). A plan of a root
# reads every resource it holds, so Access in the Turnstile root would need both permissions at once.
#
# Three scopes, each its own state and its own var-file (envs/<scope>.tfvars.json):
#   academorix-staging     the Academorix account: staging and staging-aws hosts (academorix.com, academorix.online)
#   academorix-production  the Academorix account: production hosts (production approval)
#   figentra               the Figentra account: the Figentra ops tools (desk., errors., crm.figentra.com)
#
# INERT UNTIL SWITCHED: every application ships with `mode = "off"`, and with every application off a plan makes
# nothing at all (no application, no policy). Box agents never apply this root: the CTO runs init, plan and apply.
terraform {
  required_version = ">= 1.17.1, < 2.0"
  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.0"
    }
  }
  # Per scope, a private, versioned state bucket under the prefix `cloudflare-access`:
  #   terraform init -backend-config=envs/<scope>.gcs.tfbackend
  # The state holds application and policy settings, AUD tags and, for the figentra scope, the named admins'
  # addresses of the admin policy; for academorix-production, once the break-glass application is not off, the
  # break-glass addresses (TF_VAR only, never in a file here). No secret: Access stores no key here.
  backend "gcs" {}
}
