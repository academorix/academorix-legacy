# The Access applications (self-hosted), one per entry of access_applications that is not off.
#
# Deletion is refused (prevent_destroy) for every application that is not `temporary`: deleting one either opens
# its host to the internet or, where the Worker checks the token itself (Ops, the console's Dev tools), locks
# everyone out, and a new application gets a new AUD tag. Switching such an application back to off therefore
# stops the plan; to stop managing one without touching Cloudflare, the CTO runs
# `terraform state rm 'cloudflare_zero_trust_access_application.app["<key>"]'` (README.md, "Rollback").
#
# Cookie settings (apps/academorix/docs/src/internal/runbooks/ops-access.md, step 3.2): SameSite Lax, HttpOnly, the binding cookie on for
# allow applications; no automatic redirect to one provider; no CORS (each tool calls its own host).
#
# Login methods: zoho_only offers the Zoho provider only; otp_only offers the One-time PIN only (the break-glass
# applications, ACA-2981: they must work when the usual sign-in is what failed); with neither, allowed_idps stays
# unset: every login method of the account is offered (Figentra account: One-time PIN and Cloudflare).

locals {
  guarded_apps   = { for k, a in local.live_apps : k => a if !a.temporary }
  temporary_apps = { for k, a in local.live_apps : k => a if a.temporary }
}

resource "cloudflare_zero_trust_access_application" "app" {
  for_each                   = local.guarded_apps
  account_id                 = var.cloudflare_account_id
  name                       = each.value.name
  type                       = "self_hosted"
  domain                     = each.value.destinations[0]
  destinations               = [for d in each.value.destinations : { type = "public", uri = d }]
  session_duration           = each.value.session_duration
  app_launcher_visible       = each.value.launcher
  allowed_idps               = each.value.zoho_only ? [var.zoho_idp_id] : each.value.otp_only ? [var.otp_idp_id] : null
  auto_redirect_to_identity  = false
  http_only_cookie_attribute = true
  same_site_cookie_attribute = "lax"
  enable_binding_cookie      = each.value.policy != "bypass"
  policies                   = [{ id = local.policy_id[each.value.policy], precedence = 1 }]

  lifecycle {
    prevent_destroy = true
    # The code already trusts this application's AUD tag (expected_audiences): an adopted application that
    # carries another tag is the wrong one, and the plan stops before anything changes.
    postcondition {
      condition     = !contains(keys(var.expected_audiences), each.key) || self.aud == var.expected_audiences[each.key]
      error_message = "This application's AUD tag is not the one the code trusts (expected_audiences): adopt the application that tag belongs to."
    }
  }
}

resource "cloudflare_zero_trust_access_application" "temporary" {
  for_each                   = local.temporary_apps
  account_id                 = var.cloudflare_account_id
  name                       = each.value.name
  type                       = "self_hosted"
  domain                     = each.value.destinations[0]
  destinations               = [for d in each.value.destinations : { type = "public", uri = d }]
  session_duration           = each.value.session_duration
  app_launcher_visible       = each.value.launcher
  allowed_idps               = each.value.zoho_only ? [var.zoho_idp_id] : each.value.otp_only ? [var.otp_idp_id] : null
  auto_redirect_to_identity  = false
  http_only_cookie_attribute = true
  same_site_cookie_attribute = "lax"
  enable_binding_cookie      = each.value.policy != "bypass"
  policies                   = [{ id = local.policy_id[each.value.policy], precedence = 1 }]
}

# mode = "adopt": the application exists (made by hand); it is imported first, so it is never made twice and keeps
# its AUD tag. The id is the application's id from the dashboard, passed in adopt_ids.
import {
  for_each = { for k, a in local.guarded_apps : k => var.adopt_ids[k] if a.mode == "adopt" }
  to       = cloudflare_zero_trust_access_application.app[each.key]
  id       = "accounts/${var.cloudflare_account_id}/${each.value}"
}

import {
  for_each = { for k, a in local.temporary_apps : k => var.adopt_ids[k] if a.mode == "adopt" }
  to       = cloudflare_zero_trust_access_application.temporary[each.key]
  id       = "accounts/${var.cloudflare_account_id}/${each.value}"
}
