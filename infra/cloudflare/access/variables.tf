variable "scope" {
  description = "Which account and which hosts: academorix-staging, academorix-production or figentra. Picks envs/<scope>.tfvars.json and envs/<scope>.gcs.tfbackend."
  type        = string
  validation {
    condition     = contains(["academorix-staging", "academorix-production", "figentra"], var.scope)
    error_message = "scope must be academorix-staging, academorix-production or figentra."
  }
}

variable "cloudflare_account_id" {
  description = "The scope's Cloudflare account id (not a secret). Passed as TF_VAR_cloudflare_account_id at plan and apply."
  type        = string
  validation {
    condition     = can(regex("^[0-9a-f]{32}$", var.cloudflare_account_id))
    error_message = "cloudflare_account_id is a 32-character hex Cloudflare account id."
  }
  # The Academorix scopes name their account in the var-file (account_id_guard, the id apps/*/wrangler.jsonc
  # deploys to), so Academorix applications can never be written into the Figentra account by mistake.
  validation {
    condition     = var.account_id_guard == null || var.cloudflare_account_id == var.account_id_guard
    error_message = "cloudflare_account_id is not this scope's account (account_id_guard in envs/<scope>.tfvars.json)."
  }
}

variable "account_id_guard" {
  description = "The account this scope must be applied to, when the repository knows it (the Academorix account of apps/*/wrangler.jsonc). null: no guard (the Figentra account's id is not in this repository)."
  type        = string
  default     = null
}

variable "staff_email_domains" {
  description = "The staff policy's include: every address of these email domains, signed in with the One-time PIN or the Cloudflare login (figentra scope: figentra.com only, CTO 2 Dec; the Academorix scopes: figentra.com and academorix.com, owner 26 Nov)."
  type        = list(string)
  validation {
    condition = length(var.staff_email_domains) >= 1 && alltrue([
      for d in var.staff_email_domains : contains(["figentra.com", "academorix.com"], d)
    ])
    error_message = "staff_email_domains lists only our own domains, figentra.com and academorix.com."
  }
}

variable "staff_policy_name" {
  description = "The staff policy's name, as it is (or will be) in the scope's account."
  type        = string
}

variable "staff_session_duration" {
  description = "The staff policy's session. null: each application's own session applies (Ops production keeps 8h, staging 24h)."
  type        = string
  default     = null
}

variable "admin_policy_name" {
  description = "The named-admins policy's name (figentra scope: \"Figentra ops admins (named, MFA, 1h)\")."
  type        = string
  default     = "Named admins (MFA, 1h)"
}

variable "bypass_policy_name" {
  description = "The bypass policy's name: everyone, no sign-in, for the machine paths of an otherwise protected host."
  type        = string
  default     = "Public paths (bypass)"
}

variable "named_admin_emails" {
  description = "The named admins of the admin policy (figentra scope: the owner and the CTO). Passed as TF_VAR_named_admin_emails at plan and apply, NEVER written in a file of this repository. Changing the list is a CTO decision."
  type        = list(string)
  default     = []
  sensitive   = true
}

variable "break_glass_policy_name" {
  description = "The break-glass policy's name (ACA-2981): the named break-glass addresses, One-time PIN, a reason at every sign-in."
  type        = string
  default     = "Ops break-glass (named, one-time PIN, 1h)"
}

variable "break_glass_emails" {
  description = <<-EOT
    The break-glass policy's named addresses (ACA-2981): one to three people from the Ops roster, each with a
    mailbox that is NOT on the @figentra.com mail service (so the One-time PIN still arrives when that service is
    down). Passed as TF_VAR_break_glass_emails at plan and apply, NEVER written in a file of this repository, e.g.
      TF_VAR_break_glass_emails='["<break-glass address 1>","<break-glass address 2>"]'
    Changing the list is a CTO decision (ops-access.md 6.2 and 6.4).
  EOT
  type        = list(string)
  default     = []
  sensitive   = true
  validation {
    condition     = length(var.break_glass_emails) <= 3
    error_message = "The break-glass list holds one to three addresses."
  }
}

variable "break_glass_session_duration" {
  description = "The break-glass policy's session (and its MFA session when break_glass_mfa is on): short, at most 1h."
  type        = string
  default     = "1h"
  validation {
    condition     = contains(["15m", "30m", "1h"], var.break_glass_session_duration)
    error_message = "break_glass_session_duration is 15m, 30m or 1h."
  }
}

variable "break_glass_mfa" {
  description = "off: the break-glass policy asks for the One-time PIN only. on: Access also asks for an enrolled authenticator (security key or TOTP), Cloudflare's independent MFA; switch on only after the account has it on (Zero Trust > Settings > Authentication) and every break-glass person has enrolled."
  type        = string
  default     = "off"
  validation {
    condition     = contains(["off", "on"], var.break_glass_mfa)
    error_message = "break_glass_mfa is off or on."
  }
}

variable "otp_idp_id" {
  description = "The id of the One-time PIN identity provider in the scope's account (Zero Trust > Integrations > Identity providers > One-time PIN). Not a secret. Needed only by a break-glass or otp_only application that is not off; passed as TF_VAR_otp_idp_id."
  type        = string
  default     = null
}

variable "zoho_idp_id" {
  description = "The id of a Zoho identity provider in the scope's account (Zero Trust > Integrations > Identity providers). Empty: the account has none (the Figentra account has the One-time PIN and the built-in Cloudflare provider only, CTO 2 Dec), so no application may be zoho_only. Not a secret. Needed only by an application with zoho_only = true that is not off; passed as TF_VAR_zoho_idp_id once an owner adds the provider."
  type        = string
  default     = ""
  nullable    = false
}

variable "access_applications" {
  description = <<-EOT
    The Access applications of the scope, by key. Each one:
      name              the application's name in the dashboard;
      mode              off   = declared, not managed (nothing is made; the host is as it is today),
                        adopt = it already exists (made by hand): imported first with its id from adopt_ids,
                                so the plan shows only in-place changes and its AUD tag stays the same,
                        on    = made by this root (a new application: a new AUD tag);
      policy            staff (allow: staff_email_domains), admins (allow: named_admin_emails, MFA, 1h),
                        bypass (everyone; only for machine paths of a protected host, never a whole tool) or
                        breakglass (allow: break_glass_emails with the One-time PIN, a reason at each sign-in;
                        an emergency application on a path of a host, ACA-2981);
      destinations      host or host/path (no scheme); a path covers its subpaths; `*` in the first label
                        matches any subdomain; the most specific application on a path wins;
      session_duration  e.g. "24h", "8h", "1h";
      launcher          shown in the App Launcher;
      zoho_only         offer only the Zoho identity provider (allowed_idps), never the one-time PIN; false (the
                        default) leaves allowed_idps unset unless otp_only, so every login method of the account
                        is offered (One-time PIN and the Cloudflare login); true needs zoho_idp_id;
      otp_only          offer only the One-time PIN (allowed_idps; every breakglass application);
      temporary         may be removed by switching it off (a setup window); every other application is
                        protected against deletion, because deleting one opens or locks out its host;
      needs             keys of applications that must not be off while this one is (the bypass of its
                        machine paths, the more specific application of a host it also covers).
  EOT
  type = map(object({
    name             = string
    mode             = string
    policy           = string
    destinations     = list(string)
    session_duration = string
    launcher         = optional(bool, true)
    zoho_only        = optional(bool, false)
    otp_only         = optional(bool, false)
    temporary        = optional(bool, false)
    needs            = optional(list(string), [])
  }))

  validation {
    condition     = alltrue([for k, a in var.access_applications : contains(["off", "adopt", "on"], a.mode)])
    error_message = "Each application's mode is off, adopt or on."
  }
  validation {
    condition     = alltrue([for k, a in var.access_applications : contains(["staff", "admins", "bypass", "breakglass"], a.policy)])
    error_message = "Each application's policy is staff, admins, bypass or breakglass."
  }
  validation {
    condition = alltrue(flatten([
      for k, a in var.access_applications : [
        length(a.destinations) >= 1,
        [for d in a.destinations : can(regex("^(\\*\\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(/[A-Za-z0-9._~*/-]*)?$", d))],
      ]
    ]))
    error_message = "Each destination is host or host/path: lower-case host (a leading *. allowed), no scheme, port or query."
  }
  validation {
    condition     = alltrue([for k, a in var.access_applications : a.policy != "bypass" || (!a.launcher && alltrue([for d in a.destinations : !startswith(d, "*.")]))])
    error_message = "A bypass application is never in the App Launcher and never covers a wildcard host."
  }
  validation {
    condition = alltrue(flatten([
      for k, a in var.access_applications : [
        for n in a.needs : a.mode == "off" || (contains(keys(var.access_applications), n) && try(var.access_applications[n].mode != "off", false))
      ]
    ]))
    error_message = "An application that is not off needs every application in its needs list to exist and not be off."
  }
  validation {
    condition     = alltrue([for k, a in var.access_applications : a.mode != "adopt" || contains(keys(var.adopt_ids), k)])
    error_message = "An application in mode adopt needs its existing id in adopt_ids (Zero Trust > Access > Applications > the application > its id), so it is imported, never made twice."
  }
  validation {
    condition     = alltrue([for k, a in var.access_applications : a.mode == "off" || a.policy != "admins" || length(var.named_admin_emails) >= 1])
    error_message = "An admins application that is not off needs TF_VAR_named_admin_emails."
  }
  validation {
    condition     = alltrue([for k, a in var.access_applications : a.mode == "off" || !a.zoho_only || var.zoho_idp_id != ""])
    error_message = "A zoho_only application that is not off needs TF_VAR_zoho_idp_id (the Figentra account has no Zoho identity provider yet)."
  }
  validation {
    condition     = alltrue([for k, a in var.access_applications : a.mode == "off" || a.policy != "admins" || a.zoho_only])
    error_message = "An admins application that is not off needs the Zoho identity provider (zoho_only): its policy requires MFA, which the One-time PIN never reports, so the named admins could not sign in."
  }
  validation {
    condition     = alltrue([for k, a in var.access_applications : !(a.zoho_only && a.otp_only)])
    error_message = "An application is zoho_only or otp_only, never both."
  }
  validation {
    condition     = alltrue([for k, a in var.access_applications : a.mode == "off" || !a.otp_only || var.otp_idp_id != null])
    error_message = "An otp_only application that is not off needs TF_VAR_otp_idp_id."
  }
  # A break-glass application is an emergency door: the One-time PIN only (it must work when the usual sign-in
  # failed), never in the App Launcher, a short session, and only a path of a named host (its own AUD tag, which
  # the Worker checks on that path alone), never a whole host or a wildcard.
  validation {
    condition = alltrue([
      for k, a in var.access_applications : a.policy != "breakglass" || (
        a.otp_only && !a.zoho_only && !a.launcher && contains(["15m", "30m", "1h"], a.session_duration) &&
        alltrue([for d in a.destinations : !startswith(d, "*.") && can(regex("^[^/]+/.+$", d))])
      )
    ])
    error_message = "A breakglass application is otp_only, never in the App Launcher, has a session of 15m, 30m or 1h, and covers only paths of named hosts (no wildcard, no whole host)."
  }
  validation {
    condition     = alltrue([for k, a in var.access_applications : a.mode == "off" || a.policy != "breakglass" || length(var.break_glass_emails) >= 1])
    error_message = "A breakglass application that is not off needs TF_VAR_break_glass_emails (one to three addresses)."
  }
}

variable "adopt_ids" {
  description = "Existing application ids, by application key, for mode adopt (not secrets; passed as TF_VAR_adopt_ids or a local, uncommitted var-file)."
  type        = map(string)
  default     = {}
}

variable "adopt_policy_ids" {
  description = "Existing reusable policy ids, by policy kind (staff, admins, bypass, breakglass), to import instead of making a second policy of the same kind."
  type        = map(string)
  default     = {}
  validation {
    condition     = alltrue([for k, v in var.adopt_policy_ids : contains(["staff", "admins", "bypass", "breakglass"], k)])
    error_message = "adopt_policy_ids keys are staff, admins, bypass or breakglass."
  }
}

variable "expected_audiences" {
  description = "AUD tags the code already trusts, by application key (services/platform/service-kit/env-config.ts CF_ACCESS_AUDIENCES). An adopted application must carry exactly this tag: the plan refuses one that does not, so the API and the Workers never lose it."
  type        = map(string)
  default     = {}
}
