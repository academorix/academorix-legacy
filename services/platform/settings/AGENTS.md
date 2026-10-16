# settings — agent notes

- No runtime UI (rule R7). The API returns values and their provenance only; what to render is
  the build-time Form Metadata. Adding or changing a key is a code change, `pnpm settings:gen`,
  EN + AR labels, and a deploy. Never add a "describe the form" endpoint or user-defined keys.
- Declarations stay in the owning service's `settings.ts` (data + pure validators). Import them
  only from `definitions.ts`; never import anything else from another service.
- Tenant, scope and user come from AuthData. A node selector (`node:<scp_…>`) is resolved
  through tenancy's scope tree under `app.tenant_id`; another academy's node is `not_found`.
- `tenancyDb` (`SQLDatabase.named("tenancy")`) is read-only and used only in `chain.ts`.
- A secret's plaintext never appears in a response, a log, a trace, an event or a history row.
  `secrets.test.ts` holds the sentinel; keep it green. `readSecret` answers only the declaring
  module.
- Writes: check order is fixed (Registry → scope → permission → plan gate → lock → stricter →
  type → rule) so a refusal changes nothing. Every write bumps the row `version` and takes a
  fresh `settings_seq`; a reset leaves a tombstone (`cleared = true`).
- A module's former table moves here on its first read (`services/lib/module-settings.ts`): copy through
  `importLegacyOverrides` (never overwrites a different newer value), then delete the row. Secrets move
  through `writeTenantSecret` (`overwrite: false`). Equality checks compare key-sorted JSON (jsonb reorders keys).
- A module key whose old endpoint was permission-gated (commerce, finance, front desk, safety, settings pages) is `pii` with a
  `viewPermission`, so `GET /settings/effective` never widens who can read it; history and audit show it masked.
- Platform values are operator-only (`operator.ts`, spec 046's operator flag). Platform writes are not
  sent to the audit service (it is per tenant); `global_history` keeps them.

## PII

| Data | Table | Class | Notes |
| --- | --- | --- | --- |
| Values of `pii` keys (e.g. the WPS employer id, commerce / finance / safety policy, settings pages) | `scope_values.value` | pii | returned only with the key's edit / view permission; masked (`••••` + last 2) in history and audit; `logReads` keys audited as `record.viewed` |
| Tenant-provided credentials (`secret` keys) | `secret_values.ciphertext` | secret | AES-256-GCM under the academy data key; never returned; history / audit read "set" / "cleared" |
| Academy data keys | `tenant_data_keys.wrapped_key` | secret | sealed by `SettingsEnvelopeKey` |
| A person's own preferences (language, digits, …) | `user_values`, `scope_values` (user) | internal | owner-only (code); global table by design |
| Author of a change | `*.updated_by`, `*_history.actor` | internal | public user id (`usr_…`) |
| Change history | `value_history`, `global_history` | internal | append-only; kept 7 years (no purge job) |
