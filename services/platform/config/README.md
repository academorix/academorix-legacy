# config

Remote configuration (spec 042). Owns **release policy**, **platform status** and
**feature-flag overrides** over the coded catalogue (`FLAG_CATALOGUE` in
`packages/academorix/api/src/core/flags.ts` — keys, types, per-environment defaults, overridability, plan
entitlement) and composes the two payloads every client reads first. Everything else in them is
read from the owning services through `~encore/clients`.

| Endpoint             | Method | Path                                | Notes                                                                                                                                                                       |
| -------------------- | ------ | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bootstrap`          | GET    | `/config/bootstrap`                 | **public** (pre-sign-in), `api.raw`. `platform`, `version`, optional `invite` / `workspace` hint. Release policy (all platforms), update decision, status, locales, global flags, hinted public branding. `Cache-Control: public, max-age=60` |
| `myConfig`           | GET    | `/me/config`                        | signed in, `api.raw`. Active academy from AuthData only: branding, modules, plan entitlements, payment config, locale, effective flags, onboarding summary. `private, no-store` |
| `healthDeep`         | GET    | `/health/deep`                      | **public**, `api.raw`. `{ ok, checks: { database, jobs }, checkedAt }`; 200 ok / 503 not. `database` = `SELECT 1` here; `jobs` = the notifications delivery cron's heartbeat (`jobsHeartbeat`) within 15 min (`unknown` if it never ran). In-memory cache 15 s; logic in `deep-health.ts` |
| `health`             | GET    | `/health`                           | **public** uptime probe for Better Stack (`apps/academorix/docs/src/internal/runbooks/incident.md`): `SELECT 1` on this database, `{ ok: true }` or a 5xx; reveals nothing else |
| `deployMigrations` | GET | `/internal/deploy/migrations` | **public path, token only** (ACA-2851), `api.raw`, `sensitive`. For the deploy-time migration-order guard: per database `{ name, state, versions, highest, dirty }` from `public.schema_migrations`, nothing else. `X-Deploy-Guard-Token` = secret `DeployGuardToken` (constant time); unset / missing / wrong = 404 before any read; 30 calls a minute per address; one audit log line per call, never a token (`deploy-guard.ts`, `deploy-migrations.ts`, `deploy-databases.ts`) |
| `recordDeployRoll` | POST | `/internal/deploy/rolls` | **public path, token only** (ACA-2851 r3), `api.raw`, `sensitive`. The roll ledger: a deploy path appends one record after a successful roll (`{ env, sha, writer, databases: [{ name, files: [{ file, sha256 }] }] }`). Taken only while this environment serves that sha; one record per Encore deploy id (runtime); the applied version per database is read here, never sent. Append-only (no route changes or removes a record; triggers + RLS ENABLE/FORCE). Same token rules as `deployMigrations` (404 before the body is read); 10 calls a minute per address; one audit line per call, never a token (`deploy-ledger.ts`, `deploy-ledger-store.ts`) |
| `recordDeployRetire` | POST | `/internal/deploy/retires` | **public path, token only** (ACA-2851 r4), `api.raw`, `sensitive`. The ledger's retire list: retires one record of this environment (`{ env, record, recordDigest, reason, issued, proposer: { name, signature }, approver: { name, signature } }`) so the migration-order guard ignores it. Two different people from `deploy-retire-approvers.ts`, each with an SSH signature over the exact retire (self-approval refused; one key is its canonical key material, the 32 bytes with the sign bit masked, so the same key under two type prefixes and names, or as A and -A, is one person, r5 / r7; only `ssh-ed25519` and `sk-ssh-ed25519@openssh.com` keys, every other type refused, r7); bound to an existing record with that digest; one retire per record; append-only (triggers + RLS ENABLE/FORCE). Same token rules (404 before the body is read); 5 calls a minute per address; one audit line per call, never a token (`deploy-retire.ts`, `deploy-retire-signature.ts`, runbook `apps/academorix/docs/src/internal/runbooks/ci.md` 8a) |
| `readDeployRolls` | GET | `/internal/deploy/rolls` | **public path, token only** (ACA-2851 r3), `api.raw`, `sensitive`. This environment's ledger records, oldest first (`?after=<id>&limit=<1..500>`), with the file trees they name; read by the migration-order guard as each database's applied set. A retired record is served under `retired` and a row this build cannot read under `unreadable` (id + digest), never as a record (r4). Same token rules; 60 calls a minute per address; one audit line per call |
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

**Carve flags without a copy-back fail closed** (ACA-3161, CTO 2 Dec; `CARVE_FLAGS_FAIL_CLOSED` in
`@academorix/api` flags.carves.ts: payroll, skill challenges, development match stats, video
allowance, AI video usage, approvals). `setFlagOverride` refuses turning one on at any layer
(`config_carve_has_no_copy_back`) and, once one was ever stored on (its history or the stored
global value), refuses an OFF write or a removal (`config_carve_off_after_on_refused`), so the old
service never quietly serves stale rows. `effectiveFlags` reads each one off whatever a default or
override says, with one warning per key naming the key only. A carve that copies back or fails
closed by itself (ACA-3095) is in `CARVE_FLAGS_WITH_ROLLBACK`; the api package's test fails when a
declared `carve.*.enabled` flag is in neither list. Encore tests that switch a carve flag lift the
rule for their file with `liftCarveGuardForTest` (tests and previews only).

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
