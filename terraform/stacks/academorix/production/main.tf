# Figentra file contract:
# Purpose: the academorix production root: hand this environment, the export artifact and the product
#          config to the shared body, and — production only, because store records are product-wide — call
#          the adopt-only store modules (MA-7, ADR-0008). A change for every root goes in the platform's stacks/_product.
# Scope: terraform/stacks/academorix/production
# Owner: release-operations
# Secrets: forbidden — every literal below is a public identifier already shipped in app.json or the AASA file.

module "product" {
  source = "git::https://github.com/figentra/enterprise-ci-cd.git//terraform/stacks/_product?ref=9d4f8f095ceb6d528ce8b06c83cd1593a15ff547"

  providers = {
    aws           = aws
    aws.us_east_1 = aws.us_east_1
  }

  product     = "academorix"
  environment = "production"
  export      = jsondecode(file(var.export_file))
  config      = var.config
}

locals {
  # One key per product when var.store is set, none otherwise: every store module and every import block
  # iterates this, so a null var.store plans nothing and needs no store credential.
  store = var.store == null ? {} : { academorix = var.store }

  # Public identifiers (docs/research/mobile-as-built.md §2). The bundle id is also the Android package.
  bundle_id      = "app.academorix.mobile"
  asc_app_id     = "6818081943"
  eas_project_id = "87186970-dd0a-46c3-9e24-eefae491db46"

  # Account-wide Play members (human release managers), one per email. The key is `<product>/<email>`, which is
  # also what imports.tf iterates; empty unless a human lists a member who already exists in Play Console.
  play_release_managers = merge([
    for product, store in local.store : {
      for email in store.play_release_managers : "${product}/${email}" => email
    }
  ]...)

  # The store inputs the mobile member's infra-apple / infra-google-play / infra-expo blocks export (production
  # only, since store records are product-wide). Read here to cross-check the facts this root holds; the export
  # carries no id, so the modules below are still driven by var.store.
  export_store_inputs = [
    for v in values(jsondecode(file(var.export_file)).inputs) : v
    if v.env == "production" && contains(["apple/bundle-id", "googleplay/app-iam", "expo/app", "expo/update-channel"], v.module)
  ]
}

# The manifest and this root name the same App ID, Play package, EAS project and channels. A mismatch is a
# warning, not an error: the apply would adopt what this root says, and the warning tells a human which side to
# fix before the next release. Never fatal, so a manifest that is ahead of this root does not block unrelated plans.
check "store_matches_manifest" {
  assert {
    condition = alltrue([
      for v in local.export_store_inputs : (
        v.module == "apple/bundle-id" ? v.variables.identifier == local.bundle_id :
        v.module == "googleplay/app-iam" ? v.variables.app_id == local.bundle_id :
        v.module == "expo/app" ? v.variables.slug == "academorix" :
        contains(["production", "staging"], v.variables.name)
      )
    ])
    error_message = "the mobile member's infra-apple, infra-google-play or infra-expo block disagrees with this root's store facts (bundle id ${local.bundle_id}, EAS slug academorix, channels production and staging). Fix the manifest or this root so one owner says one thing."
  }
}

# --- Apple (infra-apple). The App ID and its capabilities, as registered by hand on 2026-10-03.
module "apple_bundle_id" {
  source   = "git::https://github.com/figentra/enterprise-ci-cd.git//terraform/modules/apple/bundle-id?ref=9d4f8f095ceb6d528ce8b06c83cd1593a15ff547"
  for_each = local.store

  identifier = local.bundle_id
  name       = "Academorix"
  platform   = "IOS"
  # cap-push → PUSH_NOTIFICATIONS; cap-deep-links → ASSOCIATED_DOMAINS; Sign in with Apple → APPLE_ID_AUTH,
  # whose one setting says this is the primary app of its SIWA group.
  capabilities = {
    PUSH_NOTIFICATIONS = {}
    ASSOCIATED_DOMAINS = {}
    APPLE_ID_AUTH      = { APPLE_ID_AUTH_APP_CONSENT = "PRIMARY_APP_CONSENT" }
  }
}

# The internal TestFlight group EAS submits to (eas.json `production.yml` names it).
module "apple_beta_group" {
  source   = "git::https://github.com/figentra/enterprise-ci-cd.git//terraform/modules/apple/beta-group?ref=9d4f8f095ceb6d528ce8b06c83cd1593a15ff547"
  for_each = local.store

  app_id   = local.asc_app_id
  name     = "Academorix Internal"
  internal = true
  testers  = each.value.testflight_testers
}

# --- Google Play (infra-google-play). The release service account was invited by hand on 2026-10-04 with
# app-scoped rights only. Provider 0.6.3 cannot model an app-scoped member as a googleplay_user (it demands a
# developer-level permission), so the invite stays human and only the grant is managed here.
module "googleplay_app_iam" {
  source   = "git::https://github.com/figentra/enterprise-ci-cd.git//terraform/modules/googleplay/app-iam?ref=9d4f8f095ceb6d528ce8b06c83cd1593a15ff547"
  for_each = local.store

  app_id  = local.bundle_id
  user_id = each.value.play_release_member
  # The permissions are fixed in the module: exactly what the console grants today (as-built §6).
}

# Account-wide Play members: the human release managers, adopted by email. None today (play_release_managers is
# empty by default), so this plans nothing until a human lists a member who exists in Play Console. The release
# service account is NOT one of these: it is app-scoped, and its grant is googleplay_app_iam above.
module "googleplay_user" {
  source   = "git::https://github.com/figentra/enterprise-ci-cd.git//terraform/modules/googleplay/user?ref=9d4f8f095ceb6d528ce8b06c83cd1593a15ff547"
  for_each = local.play_release_managers

  email = each.value
}

# --- Expo (infra-expo, optional per ADR-0008 §2; this product chooses Terraform as the one owner).
module "expo_app" {
  source   = "git::https://github.com/figentra/enterprise-ci-cd.git//terraform/modules/expo/app?ref=9d4f8f095ceb6d528ce8b06c83cd1593a15ff547"
  for_each = local.store

  name = "Academorix"
  slug = "academorix"
}

# The two channels the platform pipeline publishes to (M8: staging → TestFlight/Play internal; production).
# The other eas.json channels (development, development-device, preview, base) stay CLI-managed.
module "expo_update_channel" {
  source   = "git::https://github.com/figentra/enterprise-ci-cd.git//terraform/modules/expo/update-channel?ref=9d4f8f095ceb6d528ce8b06c83cd1593a15ff547"
  for_each = { for pair in setproduct(keys(local.store), ["production", "staging"]) : "${pair[0]}/${pair[1]}" => pair[1] }

  app_id = module.expo_app[split("/", each.key)[0]].id
  name   = each.value
}

# PUBLIC variables only; SENSITIVE and SECRET ones are a human's `eas env:create` (M5).
module "expo_app_variable" {
  source = "git::https://github.com/figentra/enterprise-ci-cd.git//terraform/modules/expo/app-variable?ref=9d4f8f095ceb6d528ce8b06c83cd1593a15ff547"
  for_each = merge([
    for product, store in local.store : {
      for name, v in store.expo_public_variables : "${product}/${name}" => merge(v, { product = product, name = name })
    }
  ]...)

  app_id       = module.expo_app[each.value.product].id
  name         = each.value.name
  value        = each.value.value
  environments = each.value.environments
}
