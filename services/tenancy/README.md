# tenancy

Accounts, academies (tenants), business entities, each academy's scope levels and its scope
tree (`ltree`). Rules come from `@academorix/domain` (`checkScopePlacement`,
`previewScopeLevelChange`, `scopeLabelFromName`); this service maps them onto rows.

| Endpoint                  | Method | Path                                       | Auth     | Notes                                                       |
| ------------------------- | ------ | ------------------------------------------ | -------- | ----------------------------------------------------------- |
| `context`                 | GET    | `/tenancy/context`                         | yes      | `TenancySnapshot` for `TenantProvider`                      |
| `saveScopeNode`           | POST   | `/tenancy/scopes`                          | yes      | create / rename / move; `structure.edit`; `Idempotency-Key` |
| `setScopeLevels`          | POST   | `/tenancy/scope-levels`                    | yes      | `dryRun` preview or commit; `Idempotency-Key`               |
| `account`                 | GET    | `/account`                                 | yes      | `settings.tenant.view`                                      |
| `accountAcademies`        | GET    | `/account/academies`                       | yes      |                                                             |
| `businessEntities`        | GET    | `/account/entities`                        | yes      |                                                             |
| `createBusinessEntity`    | POST   | `/account/entities`                        | yes      | `settings.tenant.edit`; `Idempotency-Key`                   |
| `updateBusinessEntity`    | PATCH  | `/account/entities/:id`                    | yes      | `Idempotency-Key`                                           |
| `setBusinessEntityStatus` | PUT    | `/account/entities/:id/status`             | yes      | idempotent transition                                       |
| `resolveScope`            | POST   | `/internal/tenancy/resolve-scope`          | internal | node path for services that denormalise `scope_path`        |
| `tenantSummaries`         | POST   | `/internal/tenancy/tenant-summaries`       | internal |                                                             |
| `provisionTenant`         | POST   | `/internal/tenancy/provision`              | internal | account + tenant + levels + root node                       |
| `reconcileProvisioning`   | POST   | `/internal/tenancy/reconcile-provisioning` | internal | cron every 5 min                                            |
| `seed`                    | POST   | `/dev/seed`                                | none     | **local only** (not_found elsewhere)                        |

**Creating a node** inserts it `provisioning`, publishes `scope-changed` (`created`), activates
it, publishes `activated`. A crash between the two steps leaves it `provisioning`; the
reconcile cron activates nodes stuck for more than 2 minutes.

**Moving a node** rewrites every path under it in one statement and publishes `moved` with
`oldPath`; iam (and every future service with a `scope_path` column) rewrites its copies.

Events: `scope-changed` v1 (`events.ts`). Publishes `audit-recorded` v1 for every write.
