# Wave f1: one Cloudflare Turnstile widget per environment for our own public forms (ACA-2952).
#
# Who reads it (keys by NAME only; the owner places the values, the repository never holds one):
# - the server half, Encore secret `TurnstileSecretKey`: identity (sign-up, the web sign-in link; ACA-2430;
#   and wave 2: password sign-in and password reset, `identity.turnstile.passwordForms`) and the assistant's
#   public AI (`ai.publicHelp.turnstile`, services/academorix/assistant/src/modules/ai_consent/functions/public-turnstile.ts); the landing Worker
#   reads the same value as its own secret of the same name for the contact form (wave 2, `CONTACT_TURNSTILE`);
# - the public half, the site key: Encore secret `TurnstileSiteKey` (handed to the landing and the Help
#   Centre by the backend's status while the check is asked) and the console build's `VITE_TURNSTILE_SITE_KEY`
#   (the GitHub Environment secret of the same name).
#
# INERT UNTIL APPLIED: every server switch stays off (`security.turnstile.enforce`, `ai.publicHelp.turnstile`)
# until this widget exists and the owner has placed both keys; then the switches go on one environment at a
# time (README.md, "Switch on").
#
# Managed mode: Cloudflare shows a check only when it needs the person to act (the clients render it with
# `appearance: interaction-only`). Each form sends its own `action` (`signup`, `magic-link`, `public-help`,
# `docs-help`; wave 2: `password-sign-in`, `password-reset`, `password-reset-confirm`, `contact`) and the
# server refuses a token minted for another form or on another host. Wave 2 adds no host: the password forms
# run on the console hosts and the contact form on the landing hosts, both already listed.
resource "cloudflare_turnstile_widget" "academorix" {
  account_id     = var.cloudflare_account_id
  name           = "Academorix ${var.environment}: sign-in, sign-up and the public AI"
  domains        = sort(var.turnstile_domains)
  mode           = "managed"
  region         = "world"
  bot_fight_mode = false
}
