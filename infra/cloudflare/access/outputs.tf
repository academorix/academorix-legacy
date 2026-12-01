# AUD tags are not secrets: the Workers and the API check a token's `aud` against them. After an application is
# made (mode on), its tag goes where its README row says (Infisical CF_ACCESS_AUD_OPS, CF_ACCESS_AUD_OPS_ONLINE,
# /ci CF_ACCESS_AUD, services/platform/service-kit/env-config.ts CF_ACCESS_AUDIENCES). An adopted application keeps its tag.
output "access_audiences" {
  description = "The AUD tag of every managed application, by key."
  value = merge(
    { for k, a in cloudflare_zero_trust_access_application.app : k => a.aud },
    { for k, a in cloudflare_zero_trust_access_application.temporary : k => a.aud },
  )
}
