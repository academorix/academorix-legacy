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
 *     migration sets (`SET LOCAL app.bypass_rls = 'on'`). Application code never sets it.
 *   - System rows (opt-in, `systemRows: true`): rows with `tenant_id NULL` that belong to no
 *     academy — a platform workflow run, a cron's own bookkeeping. A third permissive policy
 *     admits exactly those rows, and only while `app.system_rows = 'on'`, which `withSystem`
 *     (context.ts) sets transaction-locally. It is never the migration bypass: a system
 *     session sees no tenant's row (no `app.tenant_id`), and a tenant session sees no system
 *     row (`NULL = x` is never true). Tenant data reached from a system run goes through one
 *     `withTenant` per tenant (`fanOutPerTenant`). ADR 0027.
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
  /**
   * The table also holds system rows (`tenant_id NULL`, no academy): adds the
   * `<table>_system_rows` policy that admits them inside `withSystem` only. The table's
   * `tenant_id` column must then be nullable. Off by default — a tenant-owned table keeps
   * `tenant_id NOT NULL`.
   */
  systemRows?: boolean;
}

export const TENANT_SETTING = "app.tenant_id";

/** The transaction-local setting `withSystem` turns on; nothing else sets it. */
export const SYSTEM_SETTING = "app.system_rows";

export function tenantPolicyExpression(): string {
  return `tenant_id = NULLIF(current_setting('${TENANT_SETTING}', true), '')::uuid`;
}

/** System rows only, and only inside `withSystem`. */
export function systemRowsPolicyExpression(): string {
  return `tenant_id IS NULL AND current_setting('${SYSTEM_SETTING}', true) = 'on'`;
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
      `  USING (${systemRowsPolicyExpression()})`,
      `  WITH CHECK (${systemRowsPolicyExpression()});`,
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

/**
 * The transaction-local setting a tenant erasure (docs/policies/tenant-erasure.md) sets to the
 * tenant uuid it is erasing. Only `services/lib/tenant-erasure.ts` sets it, and only after
 * tenancy confirmed the academy's 30-day grace period is over.
 */
export const ERASING_TENANT_SETTING = "app.erasing_tenant";

export interface ErasableAppendOnlyOptions {
  /**
   * A further SQL condition on `OLD` a DELETE must meet even during an erasure (the audit log:
   * only events past their own retention). Trusted migration text, never user input.
   */
  deleteWhen?: string;
  /**
   * Columns an erasure may rewrite to anonymise a kept row (the ledger's account names and
   * memo). Every other column must stay identical, or the UPDATE raises.
   */
  anonymisable?: readonly string[];
}

/**
 * Replaces an append-only table's trigger function so it still refuses UPDATE / DELETE /
 * TRUNCATE — except a DELETE (or an anonymising UPDATE of `anonymisable` columns) of a row of
 * the tenant being erased, inside the transaction that set ERASING_TENANT_SETTING to that
 * tenant. The triggers created by `appendOnlySql` keep calling the same function name.
 */
export function erasableAppendOnlySql(table: string, opts: ErasableAppendOnlyOptions = {}): string {
  const t = ident(table);
  const erasing = `TG_LEVEL = 'ROW' AND OLD.tenant_id::text = current_setting('${ERASING_TENANT_SETTING}', true)`;
  const del = opts.deleteWhen ? `${erasing} AND (${opts.deleteWhen})` : erasing;
  const lines = [
    `CREATE OR REPLACE FUNCTION ${t}_append_only() RETURNS trigger LANGUAGE plpgsql AS $$`,
    `BEGIN`,
    `  IF TG_OP = 'DELETE' THEN`,
    `    IF ${del} THEN RETURN OLD; END IF;`,
  ];
  if (opts.anonymisable?.length) {
    const kept = `(to_jsonb(NEW) - ARRAY[${opts.anonymisable.map((c) => `'${ident(c)}'`).join(", ")}]::text[]) = (to_jsonb(OLD) - ARRAY[${opts.anonymisable.map((c) => `'${ident(c)}'`).join(", ")}]::text[])`;
    lines.push(
      `  ELSIF TG_OP = 'UPDATE' THEN`,
      `    IF ${erasing} AND ${kept} THEN RETURN NEW; END IF;`,
    );
  }
  lines.push(`  END IF;`, `  RAISE EXCEPTION '${t} is append-only';`, `END $$;`);
  return lines.join("\n");
}

/** The catalog query `migrations.test.ts` uses: RLS state of every table in the schema. */
export const RLS_STATE_SQL = `
SELECT c.relname AS table,
       c.relrowsecurity AS enabled,
       c.relforcerowsecurity AS forced,
       EXISTS (SELECT 1 FROM pg_policies p WHERE p.tablename = c.relname
               AND p.qual LIKE '%app.tenant_id%') AS has_policy,
       EXISTS (SELECT 1 FROM pg_policies p WHERE p.tablename = c.relname
               AND p.qual LIKE '%app.system_rows%') AS has_system_policy,
       EXISTS (SELECT 1 FROM information_schema.columns col
               WHERE col.table_name = c.relname AND col.column_name = 'tenant_id') AS has_tenant_id
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> 'schema_migrations'
ORDER BY c.relname`;
