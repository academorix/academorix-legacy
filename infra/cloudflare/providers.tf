# The token is read from CLOUDFLARE_API_TOKEN in the environment of the one who applies, never from a
# file or a variable. Wave f1's token has ONE permission: Account > Turnstile > Edit, on the Academorix
# account only (README.md, "Token scopes"). It cannot touch DNS, Workers, WAF, Access or another account.
provider "cloudflare" {}
