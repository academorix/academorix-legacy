variable "environment" {
  description = "staging or production: names the widget and picks envs/<env>.tfvars."
  type        = string
  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "environment must be staging or production."
  }
}

variable "cloudflare_account_id" {
  description = "The Academorix Cloudflare account's id (not a secret; never the Figentra account). Passed as TF_VAR_cloudflare_account_id at plan and apply."
  type        = string
  validation {
    condition     = can(regex("^[0-9a-f]{32}$", var.cloudflare_account_id))
    error_message = "cloudflare_account_id is the 32-character hex id of the Academorix account."
  }
}

variable "turnstile_domains" {
  description = "The hosts the Turnstile widget may run on: the console (sign-in, sign-up), the landing (help chat) and the Help Centre (Assistant). Cloudflare takes at most 10; a host also covers its subdomains, so an academy website (<slug>.academorix.com) is kept out by the server's own host check, not here."
  type        = list(string)
  validation {
    condition     = length(var.turnstile_domains) >= 1 && length(var.turnstile_domains) <= 10
    error_message = "A Turnstile widget takes 1 to 10 hostnames."
  }
  validation {
    condition = alltrue([
      for d in var.turnstile_domains : can(regex("^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$", d))
    ])
    error_message = "Each domain is a bare lower-case hostname: no scheme, path, port or wildcard."
  }
}

variable "turnstile_import_site_key" {
  description = "The PUBLIC site key of the dashboard-made widget to import (imports.tf), passed with -var at the first plan of an environment only (README.md, \"Import\"). Empty: nothing is imported."
  type        = string
  default     = ""
  validation {
    condition     = var.turnstile_import_site_key == "" || can(regex("^0x[0-9A-Za-z_-]{16,40}$", var.turnstile_import_site_key))
    error_message = "turnstile_import_site_key is empty or a Turnstile site key (0x…), never a secret key."
  }
}
