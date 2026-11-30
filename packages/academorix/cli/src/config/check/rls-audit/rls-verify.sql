-- RLS audit (TASKLIST L.4 / BL 1.6): every table in `public` with a `tenant_id` column must have
-- ROW LEVEL SECURITY enabled AND forced AND at least one policy on `app.tenant_id`.
-- Read-only (catalog reads only). Returns one row per offending table; zero rows = pass.
-- Same rule as RLS_STATE_SQL in packages/figentra/db/src/core/rls/rls.ts (each service's migrations.test.ts).
SELECT c.relname AS "table",
       c.relrowsecurity AS enabled,
       c.relforcerowsecurity AS forced,
       EXISTS (SELECT 1 FROM pg_policies p
               WHERE p.schemaname = n.nspname AND p.tablename = c.relname
                 AND (p.qual LIKE '%app.tenant_id%' OR p.with_check LIKE '%app.tenant_id%')) AS has_policy
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
  AND EXISTS (SELECT 1 FROM pg_attribute a
              WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)
  AND NOT (c.relrowsecurity AND c.relforcerowsecurity
           AND EXISTS (SELECT 1 FROM pg_policies p
                       WHERE p.schemaname = n.nspname AND p.tablename = c.relname
                         AND (p.qual LIKE '%app.tenant_id%' OR p.with_check LIKE '%app.tenant_id%')))
ORDER BY c.relname;
