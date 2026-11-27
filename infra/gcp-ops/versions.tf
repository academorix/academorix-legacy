terraform {
  required_version = ">= 1.17.1, < 2.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.10.0"
    }
  }
  # Per environment, a versioned bucket in that environment's own project:
  #   staging:    academorix-ops-staging-tfstate (the ops staging project's own bucket)
  #   production: academorix-ops-tfstate (the ops project's own bucket, never academorix-prod's)
  #   terraform init -backend-config=envs/<env>.gcs.tfbackend
  backend "gcs" {}
}
