# The load-balancer path (CTO, 27 Nov), for all three tools:
#
#   Cloudflare (proxied DNS on figentra.com, Access) → global external HTTPS load balancer (this file) →
#   Cloud Armor: Cloudflare's published ranges only → serverless NEG → Cloud Run service with ingress
#   INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER, so the *.run.app address is closed to the internet.
#
# - Certificates: one Google-managed certificate per host (Certificate Manager), validated by a DNS
#   authorization (a CNAME the CTO adds in the FIGENTRA Cloudflare account, DNS only): it issues and renews
#   while the host itself stays proxied through Cloudflare, which a load-balancer-validated certificate
#   could not. Made as soon as the load balancer is enabled, so the CNAMEs can go in before an app serves.
# - The NEG, backend service and host rule of an app exist only while it serves; the address, URL map,
#   proxy, forwarding rule and Cloud Armor policy only while at least one app serves (nothing billed
#   before). A Host the URL map does not know is redirected to https://figentra.com, never to an app.
# - Cloud Armor's list is var.cloudflare_ip_ranges, copied from https://www.cloudflare.com/ips/ by hand
#   (never fetched at plan time), at most 10 ranges per rule; everything else is denied with 403.
# - variables.tf refuses any serving or public app unless run_ingress is LB-only, the load balancer is on
#   and the Cloudflare list is not empty; lb_guard below repeats it against the plan's own resources.

locals {
  lb_hosts = {
    glitchtip = trimprefix(var.glitchtip_public_url, "https://")
    chatwoot  = trimprefix(var.chatwoot_public_url, "https://")
    twenty    = trimprefix(var.twenty_public_url, "https://")
  }
  # The Cloud Run services the NEGs point at (the names each app module gives its public service).
  lb_services = {
    glitchtip = "figentra-glitchtip"
    chatwoot  = "figentra-chatwoot"
    twenty    = "figentra-twenty"
  }
  serving   = toset([for app, on in var.serve : app if on])
  lb_apps   = var.load_balancer_enabled ? local.serving : toset([])
  lb_on     = length(local.lb_apps) > 0
  lb_certs  = var.load_balancer_enabled ? local.lb_hosts : {}
  cf_chunks = chunklist(var.cloudflare_ip_ranges, 10) # Cloud Armor takes at most 10 ranges per rule
}

# --- certificates (Google-managed, DNS-authorized) ---------------------------------------------------

resource "google_certificate_manager_dns_authorization" "host" {
  for_each    = local.lb_certs
  project     = var.project
  name        = "${local.lb_services[each.key]}-dns-auth"
  description = "${each.value}: the CNAME in the FIGENTRA Cloudflare account (DNS only) lets Google issue and renew its certificate"
  domain      = each.value
  location    = "global"
  labels      = local.labels
}

resource "google_certificate_manager_certificate" "host" {
  for_each    = local.lb_certs
  project     = var.project
  name        = "${local.lb_services[each.key]}-cert"
  description = "Google-managed certificate for ${each.value}"
  scope       = "DEFAULT"
  labels      = local.labels
  managed {
    domains            = [each.value]
    dns_authorizations = [google_certificate_manager_dns_authorization.host[each.key].id]
  }
}

resource "google_certificate_manager_certificate_map" "ops" {
  count       = var.load_balancer_enabled ? 1 : 0
  project     = var.project
  name        = "figentra-ops"
  description = "The ops hosts' certificates (errors, desk, crm on figentra.com)"
  labels      = local.labels
}

resource "google_certificate_manager_certificate_map_entry" "host" {
  for_each     = local.lb_certs
  project      = var.project
  name         = "${local.lb_services[each.key]}-entry"
  map          = google_certificate_manager_certificate_map.ops[0].name
  certificates = [google_certificate_manager_certificate.host[each.key].id]
  hostname     = each.value
  labels       = local.labels
}

# --- Cloud Armor: Cloudflare only ----------------------------------------------------------------------

resource "google_compute_security_policy" "cloudflare_only" {
  count       = local.lb_on ? 1 : 0
  project     = var.project
  name        = "figentra-ops-cloudflare-only"
  description = "Admit Cloudflare's published ranges only (https://www.cloudflare.com/ips/); deny everything else"
  type        = "CLOUD_ARMOR"

  dynamic "rule" {
    for_each = local.cf_chunks
    content {
      action      = "allow"
      priority    = 1000 + rule.key
      description = "Cloudflare ranges, part ${rule.key + 1} of ${length(local.cf_chunks)}"
      match {
        versioned_expr = "SRC_IPS_V1"
        config {
          src_ip_ranges = rule.value
        }
      }
    }
  }

  rule {
    action      = "deny(403)"
    priority    = 2147483647
    description = "Everything that is not Cloudflare"
    match {
      versioned_expr = "SRC_IPS_V1"
      config {
        src_ip_ranges = ["*"]
      }
    }
  }
}

# --- per serving app: serverless NEG and backend service ------------------------------------------------

resource "google_compute_region_network_endpoint_group" "app" {
  for_each              = local.lb_apps
  project               = var.project
  region                = var.region
  name                  = "${local.lb_services[each.key]}-neg"
  network_endpoint_type = "SERVERLESS"
  cloud_run {
    service = local.lb_services[each.key]
  }
  depends_on = [module.glitchtip, module.chatwoot, module.twenty]
}

resource "google_compute_backend_service" "app" {
  for_each              = local.lb_apps
  project               = var.project
  name                  = "${local.lb_services[each.key]}-backend"
  description           = "${local.lb_hosts[each.key]} → Cloud Run ${local.lb_services[each.key]} (serverless NEG)"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  # The load balancer reaches Cloud Run over Google's network; TLS ends at the load balancer.
  protocol        = "HTTP"
  security_policy = google_compute_security_policy.cloudflare_only[0].id
  backend {
    group = google_compute_region_network_endpoint_group.app[each.key].id
  }
}

# --- the load balancer ---------------------------------------------------------------------------------

resource "google_compute_url_map" "ops" {
  count       = local.lb_on ? 1 : 0
  project     = var.project
  name        = "figentra-ops"
  description = "One host rule per serving ops app; any other Host goes to https://figentra.com"

  default_url_redirect {
    host_redirect          = "figentra.com"
    https_redirect         = true
    strip_query            = true
    redirect_response_code = "FOUND"
  }

  dynamic "host_rule" {
    for_each = local.lb_apps
    content {
      hosts        = [local.lb_hosts[host_rule.key]]
      path_matcher = host_rule.key
    }
  }

  dynamic "path_matcher" {
    for_each = local.lb_apps
    content {
      name            = path_matcher.key
      default_service = google_compute_backend_service.app[path_matcher.key].id
    }
  }
}

resource "google_compute_ssl_policy" "ops" {
  count           = local.lb_on ? 1 : 0
  project         = var.project
  name            = "figentra-ops-tls12"
  profile         = "MODERN"
  min_tls_version = "TLS_1_2"
}

resource "google_compute_target_https_proxy" "ops" {
  count           = local.lb_on ? 1 : 0
  project         = var.project
  name            = "figentra-ops"
  url_map         = google_compute_url_map.ops[0].id
  certificate_map = "//certificatemanager.googleapis.com/${google_certificate_manager_certificate_map.ops[0].id}"
  ssl_policy      = google_compute_ssl_policy.ops[0].id
}

resource "google_compute_global_address" "lb" {
  count        = local.lb_on ? 1 : 0
  project      = var.project
  name         = "figentra-ops-lb"
  address_type = "EXTERNAL"
  ip_version   = "IPV4"
}

resource "google_compute_global_forwarding_rule" "https" {
  count                 = local.lb_on ? 1 : 0
  project               = var.project
  name                  = "figentra-ops-https"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  ip_protocol           = "TCP"
  port_range            = "443"
  target                = google_compute_target_https_proxy.ops[0].id
  ip_address            = google_compute_global_address.lb[0].id
  labels                = local.labels
}

# --- the guard: no app serves without the whole path ----------------------------------------------------
# variables.tf already refuses it; this repeats the rule against the plan's own resources, so a later edit
# of the locals above cannot open a serving app to anything but the load balancer.
resource "terraform_data" "lb_guard" {
  for_each = local.serving
  input    = each.key
  lifecycle {
    precondition {
      condition = (
        var.run_ingress == "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER" &&
        contains(keys(google_compute_region_network_endpoint_group.app), each.key) &&
        contains(keys(google_compute_backend_service.app), each.key) &&
        length(google_compute_security_policy.cloudflare_only) == 1 &&
        length(google_compute_target_https_proxy.ops) == 1 &&
        contains(keys(google_certificate_manager_certificate.host), each.key)
      )
      error_message = "${each.key} serves only behind the load balancer: LB-only ingress, its serverless NEG and backend service, the Cloud Armor Cloudflare-only policy and its certificate (CTO 27 Nov)."
    }
  }
}
