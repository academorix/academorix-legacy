import { SQLDatabase } from "encore.dev/storage/sqldb";

// settings' own `db` is not re-exported here: import it from `src/infra/database` (ACA-2958 C1,
// `academorix check encore-reexports`).

/**
 * tenancy's database, READ-ONLY, for scope-node ancestry (ltree `scopes.path`) — the one
 * cross-database read spec 049's design names (module-boundary rule: "product reading
 * tenancy.scopes for scope_path resolution"). Only `chain.ts` uses it, inside a transaction
 * that sets `app.tenant_id` from AuthData so tenancy's RLS still applies.
 */
export const tenancyDb = SQLDatabase.named("tenancy");
