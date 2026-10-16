# Figentra file contract:
# Purpose: adopt the store records that already exist (MA-7, ADR-0008 §2) instead of creating them. Declarative
#          `import` blocks keyed on local.store, so they exist only when var.store is set. Ids are the public
#          ones in docs/research/mobile-as-built.md §2; once a plan shows no changes and the apply has written
#          state, these blocks are no-ops and may be deleted in a follow-up.
# Scope: terraform/stacks/academorix/production
# Owner: release-operations
# Secrets: forbidden — an import id here is a bundle id, a projectId, a channel name or a member's email.

# Apple: the App ID, by its identifier (the provider looks it up).
import {
  for_each = local.store
  to       = module.apple_bundle_id[each.key].apple_bundle_id.this
  id       = local.bundle_id
}

# Apple: each capability, `<bundle id resource id>/<capability id>`. Apple's ids are not public, so the
# runbook (docs/runbooks/store-bootstrap.md §1 step 4) reads them and passes them in var.store. A capability
# without an id here is planned as a create — run the bootstrap step before the first apply.
import {
  for_each = merge([
    for product, store in local.store : {
      for type, id in store.apple_capability_ids : "${product}/${type}" => { product = product, type = type, id = id }
    }
  ]...)
  to = module.apple_bundle_id[each.value.product].apple_bundle_id_capability.this[each.value.type]
  id = each.value.id
}

# Apple: the TestFlight group is NOT imported here — whether `Academorix Internal` exists is unconfirmed
# (as-built §4.3, §10). If it does, add `id = "${local.asc_app_id}/Academorix Internal"` before the first apply.

# Google Play: the release service account is app-scoped, so it is no googleplay_user, and googleplay_app_iam has
# no import in provider 0.6.3 — its create writes the same grant the console holds (modules/googleplay/app-iam).
# Human release managers ARE googleplay_users: each exists in Play Console before it is listed in
# var.store.play_release_managers, and is adopted by its email, which is the provider's import id.
import {
  for_each = local.play_release_managers
  to       = module.googleplay_user[each.key].googleplay_user.this
  id       = each.value
}

# Expo: the EAS project, by projectId.
import {
  for_each = local.store
  to       = module.expo_app[each.key].expo_app.this
  id       = local.eas_project_id
}

# Expo: the `production` channel and branch, created by the 2026-10-04 build (as-built §4.9). `staging` is
# not confirmed to exist; check `eas channel:list` and add its pair here if it does.
import {
  for_each = local.store
  to       = module.expo_update_channel["${each.key}/production"].expo_update_channel.this
  id       = "${local.eas_project_id}/production"
}

import {
  for_each = local.store
  to       = module.expo_update_channel["${each.key}/production"].expo_update_branch.this
  id       = "${local.eas_project_id}/production"
}
