-- The developer API's request log per academy API key (ACA-949): method, the route template
-- (`/people/athletes/:id`, every path value back to its name), the HTTP status, the time taken
-- and when. No body, query string, IP address or user agent: no personal data. Kept 90 days
-- (support-api-request-log-retention). Tenant-owned: RLS ENABLE + FORCE on app.tenant_id, with
-- the migration-bypass clause the retention sweep uses.
CREATE TABLE api_key_requests (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  key_id      uuid NOT NULL,                         -- identity's api_keys.id (apk_…)
  method      text NOT NULL,
  route       text NOT NULL,                         -- a template, never a raw path
  status      integer NOT NULL,
  latency_ms  integer NOT NULL,
  at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT api_key_requests_status_chk CHECK (status BETWEEN 100 AND 599),
  CONSTRAINT api_key_requests_latency_chk CHECK (latency_ms >= 0)
);
CREATE INDEX IF NOT EXISTS api_key_requests_key_idx ON api_key_requests (key_id, at DESC, id DESC);
CREATE INDEX IF NOT EXISTS api_key_requests_tenant_idx ON api_key_requests (tenant_id, at);
CREATE INDEX IF NOT EXISTS api_key_requests_at_idx ON api_key_requests (at);
ALTER TABLE api_key_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_key_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY api_key_requests_tenant_isolation ON api_key_requests
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY api_key_requests_migration_bypass ON api_key_requests
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
