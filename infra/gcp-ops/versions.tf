terraform {
  required_version = ">= 1.17.1, < 2.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.10.0"
    }
  }
  # Production only (owner decision 27 Nov: no staging ops infra): a versioned bucket in the ops project,
  # academorix-ops-tfstate (never academorix-prod's).
  #   terraform init -backend-config=envs/production.gcs.tfbackend
  backend "gcs" {}
}
