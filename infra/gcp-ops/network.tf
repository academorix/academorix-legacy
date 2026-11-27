# One private network for the ops apps, apart from every app network (production lives in its own
# project, academorix-ops: no shared IAM, no shared network with the project that holds children's data).
# Cloud Run reaches Cloud SQL and Memorystore through Direct VPC egress on one subnet; both services sit on
# the private services range. No NAT and no public address: outbound internet (SMTP, Google APIs) leaves
# Cloud Run directly, because egress is PRIVATE_RANGES_ONLY.

resource "google_compute_network" "ops" {
  project                 = var.project
  name                    = "academorix-ops"
  auto_create_subnetworks = false
}

# Direct VPC egress takes addresses from this subnet: about two per instance, so a /24 serves every
# ops service with room for a rollout (two revisions side by side).
resource "google_compute_subnetwork" "run" {
  project                  = var.project
  region                   = var.region
  name                     = "academorix-ops-run"
  network                  = google_compute_network.ops.id
  ip_cidr_range            = "10.30.0.0/24"
  private_ip_google_access = true
}

resource "google_compute_global_address" "private_services" {
  project       = var.project
  name          = "academorix-ops-private-services"
  purpose       = "VPC_PEERING"
  address_type  = "INTERNAL"
  prefix_length = 20
  network       = google_compute_network.ops.id
}

resource "google_service_networking_connection" "private_services" {
  network                 = google_compute_network.ops.id
  service                 = "servicenetworking.googleapis.com"
  reserved_peering_ranges = [google_compute_global_address.private_services.name]
}
