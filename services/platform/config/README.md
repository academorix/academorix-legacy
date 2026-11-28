# config

Remote configuration (spec 042). Owns **release policy**, **platform status** and
**feature-flag overrides** over the coded catalogue (`FLAG_CATALOGUE` in
`packages/academorix/api/src/flags.ts` — keys, types, per-environment defaults, overridability, plan
entitlement) and composes the two payloads every client reads first. Everything else in them is
read from the owning services through `~encore/clients`.

| Endpoint             | Method | Path                                | Notes                                                                                                                                                                       |
| -------------------- | ------ | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bootstrap`          | GET    | `/config/bootstrap`                 | **public** (pre-sign-in), `api.raw`. `platform`, `version`, optional `invite` / `workspace` hint. Release policy (all platforms), update decision, status, locales, global flags, hinted public branding. `Cache-Control: public, max-age=60` |
| `myConfig`           | GET    | `/me/config`                        | signed in, `api.raw`. Active academy from AuthData only: branding, modules, plan entitlements, payment config, locale, effective flags, onboarding summary. `private, no-store` |
| `healthDeep`         | GET    | `/health/deep`                      | **public**, `api.raw`. `{ ok, checks: { database, jobs }, checkedAt }`; 200 ok / 503 not. `database` = `SELECT 1` here; `jobs` = the notifications delivery cron's heartbeat (`jobsHeartbeat`) within 15 min (`unknown` if it never ran). In-memory cache 15 s; logic in `deep-health.ts` |
| `health`             | GET    | `/health`                           | **public** uptime probe for Better Stack (`docs/runbooks/incident.md`): `SELECT 1` on this database, `{ ok: true }` or a 5xx; reveals nothing else |
| `setFlagOverride`    | POST   | `/internal/config/overrides`        | operator only; set / remove (`null`) one override at `global` / `tenant` / `user`; idempotent per operator                                                                 |
| `listFlagOverrides`  | POST   | `/internal/config/overrides/list`   | operator only                                                                                                                                                               |
| `listFlagAttestations` | POST | `/internal/config/attestations`     | operator only; every attestation flag (ACA-2587) with its statement, version, status (`current` · `legacy` · `stale` · `off`) and newest record (id, state, version, operator id, time) |
| `setReleasePolicy`   | POST   | `/internal/config/release-policy`   | operator only; `minimumVersion` (notice below), `forceUpdateBelow` (update before use), `updateUrl`                                                                         |
| `setPlatformStatus`  | POST   | `/internal/config/status`           | operator only; `operational` / `maintenance` + message + expected end                                                                                                       |

**Attestation flags** (ACA-2587; `ATTESTATIONS` in `@academorix/api` attestations.ts:
`video.privacy.assessmentSigned`, `ai.anthropic.globalAssessed`). Switching one on with
`setFlagOverride` needs `attestedVersion`, the version of the statement the operator confirmed
(missing: `config_attestation_version_required`; not the version in force:
`config_attestation_version_stale`). The write appends a `flag_attestations` row (operator,
time, version, the `override_history` row) in the same transaction; switching it off appends a
withdrawal. The flag reads on only while its newest row is `attested` at the version in force
(`effectiveFlags`), so changing the version in code asks for it again. An override switched on
before versioning (no row) is "legacy, attested before versioning": nobody is named, and it
holds only while the version is still `legacyCovers`.

Both read endpoints return a strong `ETag` (SHA-256 of the canonical JSON, `generatedAt`
excluded) and answer `If-None-Match` with an empty 304. CORS (`encore.app`) allows
`If-None-Match` and exposes `ETag`.

**Composition.** `compose.ts` calls `tenancy.academyProfile` (branding, locale, currency),
`tenancy.academyPlan` (plan, status, limits, usage) and `commerce.paymentConfig` (Connect state,
currencies, methods) with a 2 s deadline each; a failing owner makes only its sections
`unavailable` (`reason: timeout | error`). Modules = plan's modules ∩ effective flags;
capabilities likewise (`academyBranding` is on every plan — owner decision 2026-10-04 — and
becomes gated by listing `plans` in the catalogue). Onboarding is `unavailable / not_provided`
until spec 045's service exists; appearance is `null` until 043.

**Flags.** `layerFlags` (shared with the clients): catalogue default for the environment
(local / test = `development`) → global → tenant (only tenant-overridable keys) → user (only
user-overridable keys); a stored value of the wrong type is skipped. If the store can't be read,
the payload carries catalogue defaults with `flags.source: "defaults"`. Status and release policy
are never guessed: if they can't be read the bootstrap fails and clients keep their cache.

**Hints.** An invite token (`iam.inviteAcademy`, pending and unexpired only) wins over a
workspace slug (`tenancy.academyProfile`, active academies only). Any miss is `academy: null`
with the same 200. Over 60 hinted requests per address per minute (hashed counter, `cache.ts`)
→ the hint is ignored. Only id, slug, name, logos, theme input and powered-by leave.

**Secret Sentinel.** Every payload is scanned before it is served: a value starting `sk_`,
`rk_`, `whsec_`, or a key / value equal to a declared secret name, refuses the response (500)
and logs only the field path. The Stripe **publishable** key comes from `lib/env-config.ts`
(`stripePublishableKey`, public by design) — never from the secret manager.

**Operators.** The operator endpoints need `AuthData.operator` (spec 046, from the operator
roster), no Impersonation Session, and a second factor on this sign-in (`AuthData.secondFactor`,
criterion 5.3, `operatorFactorSatisfied` in `lib/support-access.ts`); anything less answers
`permission_denied`. Each override write appends `override_history` (append-only) in the same
transaction, publishes `flag-override-changed` v1 and, for a tenant override, records
`feature_flag.overridden` in that academy's audit log.

**No seed.** No migration inserts rows: an absent policy is `0.0.0` / `0.0.0`, an absent status
is `operational`. Production therefore carries no seeded configuration.

**Hand-over to 049 settings-framework.** These tables are transitional. 049's first "move"
copies `flag_overrides_*` into `scope_values` (`modules.<key>` / `capabilities.<key>` at
platform / tenant / user scope) and `release_policies` / `platform_status` into
`platform_values` (`platform.release.<platform>`, `platform.status`), flips config to read
effective values from the settings service, then drops these tables. `layerFlags` stays the
resolution order and `tenancy.tenants.flags` (unused) is dropped by that migration too.

Tests: `isolation.test.ts` (8), `migrations.test.ts` (5), `flags.test.ts` (6), `etag.test.ts`
(3), `sentinel.test.ts` (4), `hints.test.ts` (7), `compose.test.ts` (8), `api.test.ts` (8).
