# The token is read from CLOUDFLARE_API_TOKEN in the environment of the one who applies, never from a file or a
# variable. It has ONE permission: Account > Access: Apps and Policies > Edit, on the one account of the scope
# (README.md, "Token scopes"). It cannot touch DNS, Workers, WAF, Turnstile, identity providers or another
# account. A Zoho identity provider's id (none in the Figentra account) is passed in as a variable, so the token never reads providers.
provider "cloudflare" {}
