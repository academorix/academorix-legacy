# The reusable Access policies (made once per account, shared by the applications). A policy is made only when an
# application that is not off uses it: with every application off, nothing is made.
#
#   staff   Allow: every address of staff_email_domains, whatever the login method (the Figentra account's identity
#           providers are the One-time PIN and the built-in Cloudflare login, so an address is proved by a one-time
#           code). The figentra scope lists figentra.com only (CTO, 2 Dec); the Academorix scopes figentra.com and
#           academorix.com (owner, 26 Nov).
#   admins  Allow: the named admins only (TF_VAR_named_admin_emails, never in a file), a second factor required
#           (`mfa`: passes only when the identity provider reports one), session 1h. Its applications offer the
#           Zoho provider only (zoho_only), never the one-time PIN (CTO, 28 Nov). The Figentra account has no Zoho
#           provider (CTO read it, 2 Dec 2026), so its two admins applications stay off until an owner adds one;
#           a validation refuses to switch an admins application on without it.
#   bypass  Everyone, no sign-in: only the machine paths of an otherwise protected host (an error SDK's ingest,
#           a public API the apps call, a vendor's webhooks), never a whole tool.
#   breakglass  Allow (ACA-2981): the named break-glass addresses only (TF_VAR_break_glass_emails, one to three
#           people from the Ops roster, never in a file), signed in with the One-time PIN (`login_method`, the
#           account's One-time PIN provider, TF_VAR_otp_idp_id), a reason asked at every sign-in and kept in the
#           Access log (purpose justification), session 1h. MFA-capable: with break_glass_mfa = "on" Access also
#           asks for an enrolled authenticator (security key or TOTP; Cloudflare's independent MFA, which the
#           account must have switched on first). Only the emergency applications (policy breakglass) use it.
#
# A policy that already exists (made by hand) is imported with its id from adopt_policy_ids, never made twice.

locals {
  live_apps   = { for k, a in var.access_applications : k => a if a.mode != "off" }
  used_policy = toset([for a in values(local.live_apps) : a.policy])
}

resource "cloudflare_zero_trust_access_policy" "staff" {
  for_each         = setintersection(local.used_policy, ["staff"])
  account_id       = var.cloudflare_account_id
  name             = var.staff_policy_name
  decision         = "allow"
  include          = [for d in var.staff_email_domains : { email_domain = { domain = d } }]
  session_duration = var.staff_session_duration
}

resource "cloudflare_zero_trust_access_policy" "admins" {
  for_each         = setintersection(local.used_policy, ["admins"])
  account_id       = var.cloudflare_account_id
  name             = var.admin_policy_name
  decision         = "allow"
  include          = [for e in var.named_admin_emails : { email = { email = e } }]
  require          = [{ auth_method = { auth_method = "mfa" } }]
  session_duration = "1h"
}

resource "cloudflare_zero_trust_access_policy" "bypass" {
  for_each   = setintersection(local.used_policy, ["bypass"])
  account_id = var.cloudflare_account_id
  name       = var.bypass_policy_name
  decision   = "bypass"
  include    = [{ everyone = {} }]
}

resource "cloudflare_zero_trust_access_policy" "breakglass" {
  for_each         = setintersection(local.used_policy, ["breakglass"])
  account_id       = var.cloudflare_account_id
  name             = var.break_glass_policy_name
  decision         = "allow"
  include          = [for e in var.break_glass_emails : { email = { email = e } }]
  require          = [{ login_method = { id = var.otp_idp_id } }]
  session_duration = var.break_glass_session_duration

  # Every sign-in states its reason (the break-glass Linear issue); Access keeps the answer with the sign-in in
  # its log (Zero Trust > Logs > Access), which the quarterly review checks (ops-access.md 6.4).
  purpose_justification_required = true
  purpose_justification_prompt   = "Break-glass: the ACA Linear issue for this emergency and why Ops is needed now. Kept in the Access log."

  # null = Access's own MFA setting is left alone (off). "on" = independent MFA on this policy.
  mfa_config = var.break_glass_mfa == "on" ? {
    allowed_authenticators = ["security_key", "totp"]
    session_duration       = var.break_glass_session_duration
  } : null
}

import {
  for_each = { for kind, id in var.adopt_policy_ids : kind => id if kind == "staff" && contains(local.used_policy, kind) }
  to       = cloudflare_zero_trust_access_policy.staff[each.key]
  id       = "accounts/${var.cloudflare_account_id}/${each.value}"
}

import {
  for_each = { for kind, id in var.adopt_policy_ids : kind => id if kind == "admins" && contains(local.used_policy, kind) }
  to       = cloudflare_zero_trust_access_policy.admins[each.key]
  id       = "accounts/${var.cloudflare_account_id}/${each.value}"
}

import {
  for_each = { for kind, id in var.adopt_policy_ids : kind => id if kind == "bypass" && contains(local.used_policy, kind) }
  to       = cloudflare_zero_trust_access_policy.bypass[each.key]
  id       = "accounts/${var.cloudflare_account_id}/${each.value}"
}

import {
  for_each = { for kind, id in var.adopt_policy_ids : kind => id if kind == "breakglass" && contains(local.used_policy, kind) }
  to       = cloudflare_zero_trust_access_policy.breakglass[each.key]
  id       = "accounts/${var.cloudflare_account_id}/${each.value}"
}

locals {
  policy_id = {
    staff      = try(cloudflare_zero_trust_access_policy.staff["staff"].id, null)
    admins     = try(cloudflare_zero_trust_access_policy.admins["admins"].id, null)
    bypass     = try(cloudflare_zero_trust_access_policy.bypass["bypass"].id, null)
    breakglass = try(cloudflare_zero_trust_access_policy.breakglass["breakglass"].id, null)
  }
}
