/*
 * The migration template for tenant-owned tables. Encore applies plain SQL migrations
 * (`<n>_<name>.up.sql`); every tenant-owned table's migration ends with `tenantTableSql()`.
 * `migrations.test.ts` in each service asserts the result (RLS enabled AND forced, a policy
 * on app.tenant_id, GiST on every ltree column).
 *
 *   - ENABLE + FORCE: the migrator role owns the tables; FORCE keeps RLS on even for the owner.
 *     Nothing keeps it on for a SUPERUSER / BYPASSRLS role — rls-role.ts confines the ORM's
 *     sessions to `app_rls` when the platform connects with one.
 *   - The policy reads `current_setting('app.tenant_id', true)`; unset ⇒ NULL ⇒ zero rows.
 *   - Backfills: a second, permissive policy keyed on `app.bypass_rls = 'on'`, which only a
 *     migration sets (`SET LOCAL app.bypass_rls = 'on'`). Application code never sets it, with two
 *     exceptions: `athletes_owing_facts_tenants()` (people migration 18) and
 *     `people_tenants_of_user()` (people migration 19, member erasure) set it transaction-local
 *     inside the function, return tenant ids only, and turn it off before they return. The second
 *     pins `SET search_path = public, pg_temp` on the function.
 *   - System rows (`systemRows: true`, BL 14.19): rows with `tenant_id NULL` that belong to no
 *     tenant (system workflow runs). A third policy admits them only when the transaction set
 *     `app.system_run = 'on'` (withSystem). It never admits a tenant's row, and a tenant
 *     transaction never sees a system row (NULL never equals the tenant id).
 */

const IDENT = /^[a-z_][a-z0-9_]*$/;

function ident(name: string): string {
  if (!IDENT.test(name)) throw new Error(`rls: bad identifier "${name}"`);
  return name;
}

export interface TenantTableOptions {
  table: string;
  /** ltree columns that get a GiST index (`scope_path` for scoped tables, `path` for scope nodes). */
  ltreeColumns?: readonly string[];
  /** Skip the migration bypass policy (append-only tables like the audit log). */
  noBypass?: boolean;
  /** Allow `tenant_id NULL` rows, visible only inside withSystem (system workflow runs). */
  systemRows?: boolean;
}

export const TENANT_SETTING = "app.tenant_id";
export const SYSTEM_SETTING = "app.system_run";

export function tenantPolicyExpression(): string {
  return `tenant_id = NULLIF(current_setting('${TENANT_SETTING}', true), '')::uuid`;
}

export function tenantTableSql(opts: TenantTableOptions): string {
  const t = ident(opts.table);
  const lines = [
    `CREATE INDEX IF NOT EXISTS ${t}_tenant_idx ON ${t} (tenant_id);`,
    ...(opts.ltreeColumns ?? []).map(
      (c) => `CREATE INDEX IF NOT EXISTS ${t}_${ident(c)}_gist ON ${t} USING GIST (${c});`,
    ),
    `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;`,
    `ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;`,
    `CREATE POLICY ${t}_tenant_isolation ON ${t}`,
    `  USING (${tenantPolicyExpression()})`,
    `  WITH CHECK (${tenantPolicyExpression()});`,
  ];
  if (!opts.noBypass)
    lines.push(
      `CREATE POLICY ${t}_migration_bypass ON ${t}`,
      `  USING (current_setting('app.bypass_rls', true) = 'on')`,
      `  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');`,
    );
  if (opts.systemRows)
    lines.push(
      `CREATE POLICY ${t}_system_rows ON ${t}`,
      `  USING (tenant_id IS NULL AND current_setting('${SYSTEM_SETTING}', true) = 'on')`,
      `  WITH CHECK (tenant_id IS NULL AND current_setting('${SYSTEM_SETTING}', true) = 'on');`,
    );
  return lines.join("\n");
}

/** Makes a table append-only: UPDATE / DELETE / TRUNCATE raise, whoever the caller is. */
export function appendOnlySql(table: string): string {
  const t = ident(table);
  return [
    `CREATE OR REPLACE FUNCTION ${t}_append_only() RETURNS trigger LANGUAGE plpgsql AS $$`,
    `BEGIN RAISE EXCEPTION '${t} is append-only'; END $$;`,
    `CREATE TRIGGER ${t}_no_update BEFORE UPDATE OR DELETE ON ${t} FOR EACH ROW EXECUTE FUNCTION ${t}_append_only();`,
    `CREATE TRIGGER ${t}_no_truncate BEFORE TRUNCATE ON ${t} FOR EACH STATEMENT EXECUTE FUNCTION ${t}_append_only();`,
  ].join("\n");
}

/** The catalog query `migrations.test.ts` uses: RLS state of every table in the schema. */
export const RLS_STATE_SQL = `
SELECT c.relname AS table,
       c.relrowsecurity AS enabled,
       c.relforcerowsecurity AS forced,
       EXISTS (SELECT 1 FROM pg_policies p WHERE p.tablename = c.relname
               AND p.qual LIKE '%app.tenant_id%') AS has_policy,
       EXISTS (SELECT 1 FROM information_schema.columns col
               WHERE col.table_name = c.relname AND col.column_name = 'tenant_id') AS has_tenant_id
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> 'schema_migrations'
ORDER BY c.relname`;
