# The load-balancer path (CTO, 27 Nov), planned with a mocked google provider: no cloud, no credentials.
# Run from infra/figentra-ops:  terraform init -backend=false && terraform test -test-directory=__tests__ -var-file=envs/production.tfvars
# (CI's test job does the same). Each run starts from the committed production tfvars.

mock_provider "google" {}

run "committed_tfvars_serve_nothing_and_build_no_load_balancer_yet" {
  command = plan

  assert {
    condition     = var.run_ingress == "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER" && var.load_balancer_enabled
    error_message = "the committed default is LB-only ingress with the load balancer on"
  }
  assert {
    condition     = length(google_compute_backend_service.app) == 0 && length(google_compute_global_forwarding_rule.https) == 0 && length(google_compute_security_policy.cloudflare_only) == 0
    error_message = "nothing serves, so no backend, forwarding rule or Cloud Armor policy is billed"
  }
  assert {
    condition     = toset(keys(google_certificate_manager_certificate.host)) == toset(["glitchtip", "chatwoot", "twenty"])
    error_message = "a Google-managed certificate per host exists from the start, so the CNAMEs can go in early"
  }
  assert {
    condition     = google_certificate_manager_dns_authorization.host["chatwoot"].domain == "desk.figentra.com" && google_certificate_manager_dns_authorization.host["glitchtip"].domain == "errors.figentra.com" && google_certificate_manager_dns_authorization.host["twenty"].domain == "crm.figentra.com"
    error_message = "the hosts are desk., errors. and crm.figentra.com"
  }
}

run "a_serving_app_is_reached_only_through_the_load_balancer_and_cloud_armor" {
  command = plan

  variables {
    serve             = { glitchtip = true }
    db_ownership_done = true
  }

  assert {
    condition     = keys(google_compute_backend_service.app) == ["glitchtip"] && keys(google_compute_region_network_endpoint_group.app) == ["glitchtip"]
    error_message = "exactly the serving app gets a serverless NEG and a backend service"
  }
  assert {
    condition     = google_compute_region_network_endpoint_group.app["glitchtip"].network_endpoint_type == "SERVERLESS" && google_compute_region_network_endpoint_group.app["glitchtip"].cloud_run[0].service == "figentra-glitchtip"
    error_message = "the NEG is serverless and points at the GlitchTip service"
  }
  assert {
    condition     = google_compute_backend_service.app["glitchtip"].load_balancing_scheme == "EXTERNAL_MANAGED"
    error_message = "the backend belongs to the global external Application Load Balancer"
  }
  assert {
    condition     = length(var.cloudflare_ip_ranges) == 22 && sort([for r in google_compute_security_policy.cloudflare_only[0].rule : r.action]) == tolist(["allow", "allow", "allow", "deny(403)"])
    error_message = "Cloud Armor: three allow rules for the 22 Cloudflare ranges (10 per rule) and one deny(403)"
  }
  assert {
    condition     = toset(flatten([for r in google_compute_security_policy.cloudflare_only[0].rule : r.match[0].config[0].src_ip_ranges])) == toset(concat(var.cloudflare_ip_ranges, ["*"]))
    error_message = "the allow rules admit exactly the Cloudflare list; everything else (*) is the deny rule"
  }
  assert {
    condition     = google_compute_global_forwarding_rule.https[0].port_range == "443" && google_compute_global_forwarding_rule.https[0].load_balancing_scheme == "EXTERNAL_MANAGED"
    error_message = "one HTTPS forwarding rule on 443"
  }
  assert {
    condition     = google_compute_ssl_policy.ops[0].min_tls_version == "TLS_1_2"
    error_message = "TLS 1.2 at least"
  }
  assert {
    condition     = length(google_compute_url_map.ops[0].host_rule) == 1 && one(google_compute_url_map.ops[0].host_rule).hosts == toset(["errors.figentra.com"])
    error_message = "one host rule, errors.figentra.com"
  }
  assert {
    condition     = length(terraform_data.lb_guard) == 1
    error_message = "the guard checks every serving app"
  }
}

run "refuses_a_serving_app_with_run_app_open" {
  command = plan

  variables {
    serve             = { glitchtip = true }
    db_ownership_done = true
    run_ingress       = "INGRESS_TRAFFIC_ALL"
  }

  expect_failures = [var.run_ingress]
}

run "refuses_a_public_switch_without_the_load_balancer" {
  command = plan

  # nothing serves, but public_ingestion = true is committed: still refused
  variables {
    load_balancer_enabled = false
  }

  expect_failures = [var.load_balancer_enabled]
}

run "refuses_a_serving_app_without_the_cloudflare_list" {
  command = plan

  variables {
    serve                = { twenty = true }
    db_ownership_done    = true
    cloudflare_ip_ranges = []
  }

  expect_failures = [var.cloudflare_ip_ranges]
}

run "refuses_an_open_range_in_the_cloudflare_list" {
  command = plan

  variables {
    cloudflare_ip_ranges = ["0.0.0.0/0"]
  }

  expect_failures = [var.cloudflare_ip_ranges]
}

run "with_nothing_public_and_nothing_serving_the_load_balancer_may_be_off" {
  command = plan

  variables {
    public_ingestion      = false
    load_balancer_enabled = false
    cloudflare_ip_ranges  = []
    run_ingress           = "INGRESS_TRAFFIC_INTERNAL_ONLY"
  }

  assert {
    condition     = length(google_certificate_manager_certificate.host) == 0 && length(google_certificate_manager_certificate_map.ops) == 0
    error_message = "the load balancer off makes no certificate either"
  }
}
