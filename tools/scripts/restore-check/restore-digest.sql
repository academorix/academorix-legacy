-- Restore digest (backlog 1.1): a read-only fingerprint of one database, run on the live source and on
-- the restored copy and compared by compare.mjs. Catalog reads and `count(*)` only; it writes nothing.
-- One row per fact: (check, subject, value).
--
--   role   sees_all_rows   'true' when the connected role is a superuser or has BYPASSRLS. Every tenant
--                          table is ENABLE + FORCE row security, so any other role counts 0 rows there.
--                          A digest taken without it proves nothing about the data.
--   schema public_tables   number of base tables in `public`.
--   rls    tenant_tables_without_enforced_rls
--                          tables with a tenant_id column that lack ENABLE, FORCE or an app.tenant_id
--                          policy (same rule as rls-verify.sql). Tables that are global by design show
--                          here on both sides; compare.mjs only checks the two sides agree.
--   migrations schema_migrations  last applied migration version and the dirty flag.
--   rows   <table>         exact row count of every public table.
WITH me AS (
  SELECT rolsuper OR rolbypassrls AS sees_all FROM pg_roles WHERE rolname = current_user
),
tbl AS (
  SELECT n.nspname AS nsp, c.relname AS rel, c.oid AS oid
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
)
SELECT 'role' AS "check", 'sees_all_rows' AS subject, sees_all::text AS value FROM me
UNION ALL
SELECT 'schema', 'public_tables', count(*)::text FROM tbl
UNION ALL
SELECT 'rls', 'tenant_tables_without_enforced_rls', count(*)::text
FROM tbl t
JOIN pg_class c ON c.oid = t.oid
WHERE EXISTS (SELECT 1 FROM pg_attribute a
              WHERE a.attrelid = t.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)
  AND NOT (c.relrowsecurity AND c.relforcerowsecurity
           AND EXISTS (SELECT 1 FROM pg_policies p
                       WHERE p.schemaname = t.nsp AND p.tablename = t.rel
                         AND (p.qual LIKE '%app.tenant_id%' OR p.with_check LIKE '%app.tenant_id%')))
UNION ALL
SELECT 'migrations', 'schema_migrations', version::text || ' dirty=' || dirty::text
FROM public.schema_migrations
UNION ALL
SELECT 'rows', rel,
       (xpath('/row/c/text()',
              query_to_xml(format('select count(*) as c from %I.%I', nsp, rel), false, true, '')))[1]::text
FROM tbl
ORDER BY 1, 2;
