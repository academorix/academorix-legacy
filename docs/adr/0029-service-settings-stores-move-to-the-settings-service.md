# 0029 — Service settings stores move into the Settings Service

- Status: Accepted
- Date: 2026-10-16
- Deciders: REMAINING-TASKS 2.8 (spec 049 task 9; engineering decision, no owner input needed)
- Refines: `services/platform/settings` (spec 049), `services/lib/module-settings.ts`

## Context

Before spec 049 every service kept its own academy settings: a one-row table per academy
(`commerce_settings`, `finance_settings`, `desk_settings`, `dev_settings`, `facility_settings`,
`calendar_settings`, `safety_settings`, `academy_defaults`), a per-member row (`calendar_prefs`,
`user_preferences`), a free-form page bag (`scope_settings`), a column (`tenants.theme`) and an
encrypted credential table (`provider_credentials`). Each had its own validation, history and
cache, and none of them reached the framework's history, audit, ETag, lock and stricter-only
rules. Comments marked `INTEGRATION(042/043/044/046/049)` stood in for the move.

Several of those markers were already stale (marketing, support, config and the security keys
had moved; 044 reads `security.*` through the settings client; 043's `tenant-updated` event
needs no subscriber because the config ETag hashes the composed payload).

## Decision

1. **One store.** Each module declares its fields as `<module>.*` keys in a Definitions File
   next to its code (`settings-definitions.ts`; listed in
   `services/platform/settings/definitions.ts`) and reads and writes them through
   `services/lib/module-settings.ts` (`createModuleSettings`). Modules: `commerce`, `finance`,
   `frontDesk`, `development`, `facilities`, `scheduling`, `safety`, `calendar`,
   `notifications`; spec 043's `branding.theme` and `appearance.mode|preset|textSize`; the
   settings pages' `pages.values`.
2. **One editor per key.** A module's own endpoint keeps its permission check, validation and
   audit, then writes through the settings service's system move
   (`importLegacyOverrides`, recorded as the saving member). The keys are `operatorOnly`, so
   the generic `PUT /settings/values` stays closed to academy members. User-scope keys
   (`appearance.*`, `calendar.overlayEnabled`) are written as the member through
   `PUT /settings/values`.
3. **Move on first read, never a bulk SQL copy.** Data lives in different databases, so the
   first read of an academy copies its legacy row into Setting Values and deletes it (the copy
   is idempotent: an equal value is left alone, so racing reads move it once; the delete is its
   own committed step so a rolled-back caller cannot bring the row back). Branding also has an
   hourly sweep (`tenancy-move-themes`) because summaries and the sign-in profile read it with no
   member behind the call, and a fallback to a column that still holds a theme until the sweep
   finds none.
4. **Secrets.** BYO SMS credentials are `secret` keys (`notifications.smsCredentials.<provider>`):
   sealed under the academy's data key, write-only, plaintext only to the declaring module
   through `readTenantSecret` (jobs and webhooks have no member) and written through
   `writeTenantSecret` (`overwrite: true` for the module's editor, `false` for the one-time move,
   which never replaces a newer secret). `ProviderCredentialKey` stays only to open rows saved
   before the move.
5. **Hot paths cache.** Notification defaults are read for every intent: a 30 s per-academy
   snapshot, dropped on this service's own write and on `settings-changed`.
6. **Free-form pages.** `GET|PATCH /settings/:key` keeps its contract (page names are the
   console's and stay free-form); the store is one `pages.values` map per academy and per scope
   node. The key's prefix must now be `tenant` or a scope id of the caller's academy.
7. **Left as they are, on purpose.** `notifications.preferences` (a per-academy, per-child
   delivery matrix) and `provider_configs` (the SMS channel's verification state machine) are
   operational records, not settings. `documents` has no settings store. `ai_settings` and
   `rpt_settings` were not part of this move.

## Consequences

- History, audit, versions and `settings-changed` now cover every listed store.
- The legacy tables stay until every environment reads empty; they are listed in
  `services/lib/seed/tenant-data.ts` `RETIRED_SETTINGS_TABLES` (left out of the demo coverage
  count, still purged). Dropping them is a later migration per service.
- A write is two steps across two databases (version check, then the move call); a write
  landing between them wins silently. Acceptable for settings pages edited by a few owners.
- Appearance serves its "saved at" time from a new internal `userValuesInternal`, so mobile's
  newest-wins sync keeps working.

## Revival trigger

Revisit when a module needs a transactional write across its own data and a setting, or when a
setting is read on a path where a cache and a cross-service call are not acceptable.
