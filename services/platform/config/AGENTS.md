# config — agent notes

- The flag catalogue is code (`packages/academorix/api/src/flags.ts`), never a table: adding a flag is one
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
  `deploy-ledger.test.ts` holds this; the guard side is `ci/scripts/migration-order-lib.mjs` (`ledgerView`,
  `ledgerJudge`).

## PII

| Data                                  | Table                                   | Class    | Notes                                                                  |
| ------------------------------------- | --------------------------------------- | -------- | ---------------------------------------------------------------------- |
| User ids on user-level overrides      | `flag_overrides_user`                   | internal | ids only; no name or contact                                           |
| Operator user ids, change reasons     | `*.updated_by`, `override_history`      | internal | reasons are operator-entered free text; may name an academy            |
| Academy name, slug, logo, brand colour | none (composed from tenancy per request) | public   | public by design (Requirement 3.6); no members, plan or contact details |
| Deploy roll ledger: commit shas, Encore deploy ids, migration file names, SHA-256 hashes, applied versions | `deploy_rolls`, `deploy_roll_trees` | internal | platform data, no person or academy; written / read only with DeployGuardToken; append-only |

No person data is stored or served beyond ids; the bootstrap rate-limit counters (every request,
and hinted requests) keep only a salted hash of the caller's address for two minutes.
