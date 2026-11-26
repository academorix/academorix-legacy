terraform {
  required_version = ">= 1.17.1, < 2.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.10.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.7"
    }
  }
  # Per environment, a versioned bucket in that environment's own project (same bucket as gcp-app, its own prefix):
  #   terraform init -backend-config=envs/<env>.gcs.tfbackend
  backend "gcs" {}
}
