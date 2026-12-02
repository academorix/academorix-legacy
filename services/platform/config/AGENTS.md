# config — agent notes

- The flag catalogue is code (`packages/academorix/api/src/core/flags.ts`), never a table: adding a flag is one
  entry there. The store holds overrides only and refuses a key the catalogue doesn't know
  (no runtime schema engine, R7).
- The active academy of `/me/config` comes from AuthData only. A hint (`invite`, `workspace`)
  only picks public branding before sign-in — never pass it on as a tenant.
- `flag_overrides_tenant` is tenant-owned: read / write it only inside `withTenant` (`store.ts`
  `inLayer`). The other tables are global by design (`migrations.test.ts` allow-list).
- Everything served passes `assertNoSecret` (sentinel.ts). Keep `DECLARED_SECRET_NAMES` in step
  with the tree (`sentinel.test.ts` fails otherwise). Never put a `secret()` value in a payload;
  the publishable key lives in `lib/env-config.ts`.
- Do not seed: an absent row is the built-in default, in every environment, and no config
  migration inserts data. There is exactly one exception, ruled by the CTO on 28 Nov 2026 and
  logged on FIG-88: `migrations/3_owner_all_on_2026_11_28.up.sql`, allow-listed by that exact file
  name in `migration-data-guard.ts` and allowed to INSERT only into `flag_overrides_global` and
  `override_history`. Why: it is an owner decision for every academy ("all on now", 28 Nov 2026),
  and a migration is an auditable path that reaches production only through the production
  approval click. It never overwrites a global override already stored (on or off, by anyone) and
  writes a history row (module key, value, reason, nil-user system actor) only for an override it
  created. `migrations.test.ts`, `migration-data-guard.test.ts` and `owner-all-on*.test.ts` hold it
  to that. Any future exception needs its own CTO ruling recorded on FIG-88 before it is added to
  the allow-list.
- These tables move to 049 settings-framework; keep `layerFlags` the single resolution function.
- `GET /internal/deploy/migrations` (ACA-2851, CTO 29 Nov 2026, FIG-88) is the deploy guard's only window on the
  databases, so no deploy path holds a database credential. `deploy-databases.ts` references every database by name
  for its two constant SELECTs over `public.schema_migrations` and for nothing else: never import it anywhere but
  `deploy-guard.ts`, never add a statement, never return more than versions, highest and dirty.
  `deploy-migrations.test.ts` fails on a new database not listed there, a second reader of `DeployGuardToken` or its
  header, or any other SQL. The token is read only through `configuredToken()` (readAppSecret) and compared in constant
  time; the audit line never carries it.
- The roll ledger (ACA-2851 r3, CTO 29 Nov 2026, FIG-88): `POST` / `GET /internal/deploy/rolls` in `deploy-guard.ts`
  (rules in `deploy-ledger.ts`, SQL only in `deploy-ledger-store.ts`, tables `deploy_rolls` / `deploy_roll_trees` from
  migration 4). Never add a route that changes or removes a record, never take an applied version or a deploy id from
  the caller, never relax the binding (own environment, own revision, one record per deploy). `app.deploy_ledger` is
  set only by the store, inside its own transaction; the tables are RLS ENABLE + FORCE and append-only for everyone.
  `deploy-ledger.test.ts` holds this; the guard side is `packages/academorix/cli/src/core/scripts/check/migration-order-lib.mjs` (`ledgerView`,
  `ledgerJudge`).
- The retire list (ACA-2851 r4, CTO 29 Nov 2026, FIG-88): `POST /internal/deploy/retires` in `deploy-guard.ts` (rules
  in `deploy-retire.ts`, SSH signature checks in `deploy-retire-signature.ts`, approvers' PUBLIC keys in
  `deploy-retire-approvers.ts`, SQL only in `deploy-ledger-store.ts`, table `deploy_roll_retires` from migration 5).
  Two different people sign every retire; never accept one name or one key twice (a key is its canonical key
  material, the 32 Ed25519 bytes with the sign bit masked, so A and -A are one key: never compare raw bytes, type
  prefix, application, comment or fingerprint, r5 / r7; verify signatures under the exact listed key only; accept
  only `ssh-ed25519` and `sk-ssh-ed25519@openssh.com`, refuse every other key type, r7), never add a route that
  changes or removes a retire, never put a private key, token or shared secret in the approver file (a change to it is
  a reviewed commit the owner and Qossai approve). A retire only takes proofs away on the guard side (`ledgerView`);
  keep it that way
  (`packages/academorix/cli/__tests__/ci/migration-retire.test.mjs`). Migrations 4 and 5 never change once applied. `deploy-retire.test.ts` holds
  the rules; runbook `apps/academorix/docs/src/internal/runbooks/ci.md` 8a holds the recovery path.
- Attestation flags (`ATTESTATIONS`, ACA-2587) are switched on only through `setFlagOverride` with
  `attestedVersion`; never write one into `flag_overrides_global` by hand or by migration (it reads
  off without a record). Bump `version` in attestations.ts when the statement or its document
  changes; that asks every operator to confirm again.

## PII

| Data                                  | Table                                   | Class    | Notes                                                                  |
| ------------------------------------- | --------------------------------------- | -------- | ---------------------------------------------------------------------- |
| User ids on user-level overrides      | `flag_overrides_user`                   | internal | ids only; no name or contact                                           |
| Operator user ids, change reasons     | `*.updated_by`, `override_history`      | internal | reasons are operator-entered free text; may name an academy            |
| Attestations (operator id, time, version) | `flag_attestations` (append-only)   | internal | ids, versions and times only; no reason, name or statement text (ACA-2587) |
| Academy name, slug, logo, brand colour | none (composed from tenancy per request) | public   | public by design (Requirement 3.6); no members, plan or contact details |
| Deploy roll ledger: commit shas, Encore deploy ids, migration file names, SHA-256 hashes, applied versions | `deploy_rolls`, `deploy_roll_trees` | internal | platform data, no person or academy; written / read only with DeployGuardToken; append-only |
| Ledger retires: record id + digest, a staff-typed reason, the two approvers' handles, SSH key fingerprints and signatures | `deploy_roll_retires` | internal | staff handles only (no email, no academy); written / read only with DeployGuardToken; append-only; signatures and fingerprints are public by design |

No person data is stored or served beyond ids; the bootstrap rate-limit counters (every request,
and hinted requests) keep only a salted hash of the caller's address for two minutes.
