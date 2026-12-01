# Staging: the Google Cloud staging hosts and the staging-aws hosts on academorix.online
# (apps/academorix/console, apps/academorix/landing and apps/academorix/docs wrangler.jsonc, env.staging and env.staging-aws routes).
# The account id is not here: TF_VAR_cloudflare_account_id at plan and apply.
environment = "staging"
turnstile_domains = [
  "staging.console.academorix.com",
  "staging.academorix.com",
  "staging.help.academorix.com",
  "academorix.online",
  "www.academorix.online",
  "app.academorix.online",
  "auth.academorix.online",
  "console.academorix.online",
  "help.academorix.online",
]
