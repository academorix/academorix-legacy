# ACA-2981 item 6: the Turnstile widget the CTO made in the dashboard is adopted by an import block, so the
# first plan of each environment shows "1 to import" and no "to add": an apply without it would make a
# second widget with new keys.
#
# The id is `<account id>/<site key>`. The site key is PUBLIC (every page that shows the widget carries
# one), but no key of any kind is written in a .tf or .tfvars file here (the infra-cloudflare test refuses
# it): the CTO passes it at plan time, `-var turnstile_import_site_key=<site key>`, from the README's
# import table. Once the widget is in the environment's state, later plans leave the variable empty and
# the block imports nothing.
import {
  for_each = var.turnstile_import_site_key == "" ? toset([]) : toset([var.turnstile_import_site_key])
  to       = cloudflare_turnstile_widget.academorix
  id       = "${var.cloudflare_account_id}/${each.value}"
}
