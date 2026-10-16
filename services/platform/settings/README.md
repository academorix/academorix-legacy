# settings — the settings framework's store (spec 049)

One declaration, one store, one resolution rule and one audit trail for every setting.

- **Declarations** live in each owning service: `services/<svc>/settings.ts` with
  `defineSettings(module, { "<key>": spec })` from `@academorix/settings` (data and pure
  validators only — never an Encore primitive). `definitions.ts` lists them; `registry.ts`
  builds the Registry when the service starts and refuses to start on a duplicate key or an
  invalid definition.
- **Codegen** (build time only, rule R7): `pnpm --filter @academorix/backend settings:gen`
  writes `packages/academorix/api/src/generated/settings.ts` (key union, value types, Form Metadata,
  pages, i18n keys) and checks every label exists in the EN and AR catalogs;
  `settings:gen:check` fails on drift. The server sends values, never UI.
- **Resolution**: platform → plan (computed from tenancy's plan, never stored) → academy →
  scope-node ancestors (tenancy's `scopes` ltree, read-only through `SQLDatabase.named`) →
  user. Most specific wins; an `enforced` value of a `lockable` key locks every lower scope;
  a `stricterOnly` key never loosens (a less strict lower value is refused on write and
  clamped to the parent's on read); a plan-gated key the plan lacks resolves to its default.
- **Writes** (`PUT /settings/values`, `DELETE /settings/values` = reset to inherited):
  idempotent per (author, scope, key, `Idempotency-Key`), `expectedVersion` checked under a
  row lock, one history row, one audit event (`setting.changed` / `setting.reset`, values
  masked by sensitivity), one `settings-changed` event (never a value).
- **ETag**: `GET /settings/effective?scope=` returns `version` (the max change sequence in the
  chain — resets leave tombstones so they move it too) and `etag`; `If-None-Match` answers
  `notModified: true` with no entries.
- **Secrets** (`sensitivity: "secret"`): write-only. AES-256-GCM under a per-academy data key
  (`tenant_data_keys`), itself sealed by `SettingsEnvelopeKey`. Clients see
  `{ set, setAt, setBy }`; plaintext only through `POST /internal/settings/read-secret` to the
  module that declared the key.
- **pii**: returned only with the key's edit or view permission; `logReads` keys log a
  `record.viewed` audit event.

## Routes

| Route | Who |
| --- | --- |
| `GET /settings/effective?scope=tenant\|node:<scp_…>\|user\|platform` | any member (platform: operators) |
| `GET /settings/effective/:key?scope=` | same |
| `PUT /settings/values` `{ scope, key, value, enforced?, expectedVersion? }` | the key's permission at the scope; operators for platform / operator-only keys; own user |
| `DELETE /settings/values?scope=&key=` | same |
| `GET /settings/scopes` | the switcher: academy, nodes under the caller's grants, Me (+ platform for operators) |
| `GET /settings/history/:key?scope=` | `settings.tenant.view` |
| `POST /internal/settings/effective`, `/read-secret` | other services (AuthData of the request) |
| `POST /internal/settings/import-042`, `/compare-042` | the system move of 042's override tables and of every module store (spec 049 task 9: layers `global`, `tenant`, `node`, `user`); the modules below write through it as the saving member |
| `POST /internal/settings/tenant-module-values`, `/user-module-values` | a module's academy-scope values for a job with no member; a member's own user-scope values with their saved time |
| `POST /internal/settings/read-tenant-secret`, `/write-tenant-secret` | a secret's plaintext to, and a write from, the module that declared the key, for a job / webhook / the module's own editor; a move never overwrites |

Consumers read through `services/lib/settings-client.ts` (per-tenant cache, invalidated by
`settings-changed`, 10-minute stale fallback, then Registry defaults).

## Secrets and config (names only)

| Name | Kind | Purpose |
| --- | --- | --- |
| `SettingsEnvelopeKey` | secret | keyring `<kid>:<base64 32 bytes>[,…]` sealing each academy's data key; unset in local / test ⇒ the non-secret development key |

## Cross-spec points

- **042** `services/platform/config/settings.ts` declares `modules.<key>`, `platform.status` and
  `platform.release.policy`; `internal.ts`
  `importLegacyOverrides` / `compareLegacyOverrides` move 042's override tables.
- **046** `AuthData.operator` (set by the authHandler from the support roster, read in
  `operator.ts`) plus a second factor on this sign-in (`AuthData.secondFactor`, criterion 5.3,
  `operatorFactorSatisfied` in `lib/support-access.ts`); without both, platform-scope and
  operator-only reads and writes are refused.
- **044** reads `security.*` through the settings client; **043** declares `branding.theme`
  (tenancy) and `appearance.mode|preset|textSize` (identity).
- **Task 9** (ADR 0026): `commerce.*`, `finance.*`, `frontDesk.*`, `development.*`, `facilities.*`,
  `scheduling.*`, `safety.*`, `calendar.*`, `notifications.*` (defaults + BYO SMS credential
  secrets) and `pages.values` (the Settings pages' values, per academy and per node) replace
  each service's own table. The owning service reads and writes through
  `services/lib/module-settings.ts`; every such key is `operatorOnly` except the member's own
  `calendar.overlayEnabled` and `appearance.*`.

Tests: `encore test settings/` — no secret needed. Test-only keys (secret, pii, plan-gated,
node, per-tenant user) are added by `test-fixtures.ts` in `encore test` only.
