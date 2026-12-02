# settings — agent notes

- No runtime UI (rule R7). The API returns values and their provenance only; what to render is
  the build-time Form Metadata. Adding or changing a key is a code change, `pnpm academorix gen settings`,
  EN + AR labels, and a deploy. Never add a "describe the form" endpoint or user-defined keys.
- Declarations stay in the owning service's `settings.ts` (data + pure validators). Import them
  only from `definitions.ts`; never import anything else from another service.
- Products register their settings there (PL-8j / ACA-1024): one `PRODUCT_DEFINITIONS` entry per
  file under the unit's product in `packages/academorix/cli/src/config/structure/product-units.json`; a key has one owning
  service and a prefix may be shared by services only when `SHARED_PREFIXES` in the test lists it with a reason (ACA-3034; README "Products register their settings and flags"). Module flags stay one entry in
  `MODULE_FLAGS`, declared here as `modules.<key>` by config. `product-registration.test.ts` holds it.
- Tenant, scope and user come from AuthData. A node selector (`node:<scp_…>`) is resolved
  through tenancy's scope tree under `app.tenant_id`; another academy's node is `not_found`.
- `tenancyDb` (`SQLDatabase.named("tenancy")`) is read-only and used only in `chain.ts`.
- A secret's plaintext never appears in a response, a log, a trace, an event or a history row.
  `secrets.test.ts` holds the sentinel; keep it green. `readSecret` answers only the declaring
  module.
- Writes: check order is fixed (Registry → scope → permission → plan gate → lock → stricter →
  type → rule) so a refusal changes nothing. Every write bumps the row `version` and takes a
  fresh `settings_seq`; a reset leaves a tombstone (`cleared = true`).
- Platform values are operator-only (`operator.ts`, spec 046's operator flag). Platform writes are not
  sent to the audit service (it is per tenant); `global_history` keeps them.

## PII

| Data | Table | Class | Notes |
| --- | --- | --- | --- |
| Values of `pii` keys (e.g. a future WPS employer id) | `scope_values.value` | pii | returned only with the key's edit / view permission; masked (`••••` + last 2) in history and audit; `logReads` keys audited as `record.viewed` |
| Tenant-provided credentials (`secret` keys) | `secret_values.ciphertext` | secret | AES-256-GCM under the academy data key; never returned; history / audit read "set" / "cleared" |
| Academy data keys | `tenant_data_keys.wrapped_key` | secret | sealed by `SettingsEnvelopeKey` |
| A person's own preferences (language, digits, …) | `user_values`, `scope_values` (user) | internal | owner-only (code); global table by design |
| Author of a change | `*.updated_by`, `*_history.actor` | internal | public user id (`usr_…`) |
| Change history | `value_history`, `global_history` | internal | append-only; kept 7 years (no purge job) |
