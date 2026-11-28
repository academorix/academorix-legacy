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
- Do not seed: an absent row is the built-in default, in every environment. The one exception is
  a decision the owner made for every academy, written as global overrides with their history
  rows and nothing else: migration 3 (`3_owner_all_on_2026_11_28.up.sql`, owner "all on now",
  28 Nov 2026, FIG-88; system actor = the nil user; idempotent). `migrations.test.ts` and
  `owner-all-on.test.ts` hold it to that.
- These tables move to 049 settings-framework; keep `layerFlags` the single resolution function.

## PII

| Data                                  | Table                                   | Class    | Notes                                                                  |
| ------------------------------------- | --------------------------------------- | -------- | ---------------------------------------------------------------------- |
| User ids on user-level overrides      | `flag_overrides_user`                   | internal | ids only; no name or contact                                           |
| Operator user ids, change reasons     | `*.updated_by`, `override_history`      | internal | reasons are operator-entered free text; may name an academy            |
| Academy name, slug, logo, brand colour | none (composed from tenancy per request) | public   | public by design (Requirement 3.6); no members, plan or contact details |

No person data is stored or served beyond ids; the bootstrap rate-limit counters (every request,
and hinted requests) keep only a salted hash of the caller's address for two minutes.
