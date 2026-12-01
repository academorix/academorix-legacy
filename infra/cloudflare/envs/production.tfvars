# Production: the console's sign-in and sign-up hosts, the landing and the Help Centre
# (apps/academorix/console, apps/academorix/landing and apps/academorix/docs wrangler.jsonc, top-level routes).
# The account id is not here: TF_VAR_cloudflare_account_id at plan and apply.
environment = "production"
turnstile_domains = [
  "app.academorix.com",
  "auth.academorix.com",
  "console.academorix.com",
  "academorix.com",
  "www.academorix.com",
  "apps.academorix.com",
  "help.academorix.com",
  "docs.academorix.com",
]
