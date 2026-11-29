terraform {
  required_version = ">= 1.17.1, < 2.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.10.0"
    }
  }
  # Per environment, the environment's own state bucket (made by the gcp-app bootstrap), prefix gcp-vision:
  #   staging:    academorix-staging-tfstate
  #   production: academorix-prod-tfstate
  #   terraform init -backend-config=envs/<env>.gcs.tfbackend
  backend "gcs" {}
}
