# infra/cloudflare: the Academorix Cloudflare account as code (ACA-2952, Cloudflare-first; Linear document
# "Cloudflare-first: what runs on Cloudflare and what stays in Doha", 30 Nov 2026).
#
# Rule 5 of that document: every Cloudflare change is made as code, applied with a token scoped to ONE job.
# Wave f1 (this root's first file set) is Cloudflare Turnstile only; the later waves (rate limits and bot
# rules, Page Shield, Access) add their own files and name their own tokens. Nothing personal is stored on
# Cloudflare by anything here: a Turnstile widget holds a name, a host list and its two keys.
#
# Box agents never apply this root: the CTO runs plan and apply (README.md, "Apply").
terraform {
  required_version = ">= 1.17.1, < 2.0"
  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.0"
    }
  }
  # Per environment, the same private, versioned state bucket as infra/gcp-app, under its own prefix:
  #   terraform init -backend-config=envs/<env>.gcs.tfbackend
  # The state holds the widget's secret key (the provider stores it); the bucket is private to the
  # environment's project and no personal data is in it.
  backend "gcs" {}
}
