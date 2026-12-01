# The site key is public (it ships in every page that renders the widget). The secret key is never an
# output: the owner copies it from the dashboard into Infisical and Encore (README.md, "Keys").
output "turnstile_site_key" {
  description = "The widget's public site key: the value of TurnstileSiteKey and VITE_TURNSTILE_SITE_KEY for this environment."
  value       = cloudflare_turnstile_widget.academorix.sitekey
}
