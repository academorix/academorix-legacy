provider "google" {
  project = var.project
  region  = var.region
  default_labels = {
    managed-by = "terraform"
    root       = "figentra-ops"
  }
}
